import { createClient } from '@supabase/supabase-js';
import { getConfig } from '../config.mjs';

let cachedServiceClient = null;
let cachedAnonClient = null;

function getServiceClient() {
  const cfg = getConfig();
  if (!cachedServiceClient) {
    cachedServiceClient = createClient(cfg.supabaseUrl, cfg.supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return cachedServiceClient;
}

function getAnonClient() {
  const cfg = getConfig();
  if (!cachedAnonClient) {
    cachedAnonClient = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return cachedAnonClient;
}

function applyFilters(query, filters = {}) {
  let q = query;
  for (const [col, val] of Object.entries(filters)) {
    if (val === null) {
      q = q.is(col, null);
    } else if (Array.isArray(val)) {
      q = q.in(col, val.length ? val : ['00000000-0000-0000-0000-000000000000']);
    } else if (typeof val === 'object' && val !== null && ('gte' in val || 'lte' in val || 'neq' in val)) {
      if (val.gte !== undefined) q = q.gte(col, val.gte);
      if (val.lte !== undefined) q = q.lte(col, val.lte);
      if (val.neq !== undefined) q = q.neq(col, val.neq);
    } else {
      q = q.eq(col, val);
    }
  }
  return q;
}

export function createSupabaseAdapter() {
  return {
    driver: 'supabase',

    async findAll(table, filters = {}, options = {}) {
      const sb = getServiceClient();
      let q = sb.from(table).select('*');
      q = applyFilters(q, filters);
      if (options.orderBy) {
        q = q.order(options.orderBy, { ascending: options.ascending !== false });
      }
      if (Number.isInteger(options.limit) && options.limit > 0) {
        const from = Number.isInteger(options.offset) ? options.offset : 0;
        q = q.range(from, from + options.limit - 1);
      }
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return data || [];
    },

    async findOne(table, filters = {}) {
      const rows = await this.findAll(table, filters, { limit: 1 });
      return rows[0] || null;
    },

    async count(table, filters = {}) {
      const sb = getServiceClient();
      let q = sb.from(table).select('*', { count: 'exact', head: true });
      q = applyFilters(q, filters);
      const { count, error } = await q;
      if (error) throw new Error(error.message);
      return count || 0;
    },

    async insert(table, record) {
      const sb = getServiceClient();
      const { data, error } = await sb.from(table).insert(record).select('*').single();
      if (error) throw new Error(error.message);
      return data;
    },

    async upsert(table, record, conflictCol) {
      const sb = getServiceClient();
      const { data, error } = await sb
        .from(table)
        .upsert(record, { onConflict: conflictCol })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return data;
    },

    async update(table, filters, patch) {
      const sb = getServiceClient();
      let q = sb.from(table).update(patch);
      q = applyFilters(q, filters);
      const { data, error } = await q.select('*');
      if (error) throw new Error(error.message);
      return data || [];
    },

    async remove(table, filters) {
      const sb = getServiceClient();
      let q = sb.from(table).delete();
      q = applyFilters(q, filters);
      const { data, error } = await q.select('*');
      if (error) throw new Error(error.message);
      return { deleted: (data || []).length };
    },

    async nextCode(prefix) {
      const sb = getServiceClient();
      const { data, error } = await sb.rpc('next_academy_code', { p_prefix: prefix });
      if (error) throw new Error(error.message);
      return data;
    },

    async authCreateUser({ email, password, fullName, phone = null, whatsapp = null, role, mustChangePassword = true }) {
      const sb = getServiceClient();
      const normalizedEmail = String(email).trim().toLowerCase();
      const { data, error } = await sb.auth.admin.createUser({
        email: normalizedEmail,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, role },
      });
      if (error) throw new Error(error.message);
      const userId = data.user.id;

      await sb.from('profiles').insert({
        id: userId,
        email: normalizedEmail,
        full_name: fullName.trim(),
        phone,
        whatsapp,
        is_active: true,
        must_change_password: mustChangePassword,
      });
      await sb.from('user_roles').insert({ user_id: userId, role });
      return { userId, email: normalizedEmail, role };
    },

    async authVerifyCredentials({ identifier, password, expectedRole = null }) {
      const sb = getServiceClient();
      const anon = getAnonClient();
      const raw = String(identifier || '').trim();
      const upper = raw.toUpperCase();
      let email = raw.toLowerCase();

      if (upper.startsWith('NQA-STU-')) {
        const { data: stu } = await sb.from('students').select('user_id, email').ilike('student_code', upper).maybeSingle();
        if (!stu?.user_id) return { ok: false, error: 'Invalid credentials.', code: 'INVALID_CREDENTIALS' };
        const { data: prof } = await sb.from('profiles').select('email').eq('id', stu.user_id).maybeSingle();
        email = prof?.email || stu.email;
      } else if (upper.startsWith('NQA-TCH-')) {
        const { data: tch } = await sb.from('teachers').select('user_id, email').ilike('teacher_code', upper).maybeSingle();
        if (!tch?.user_id) return { ok: false, error: 'Invalid credentials.', code: 'INVALID_CREDENTIALS' };
        const { data: prof } = await sb.from('profiles').select('email').eq('id', tch.user_id).maybeSingle();
        email = prof?.email || tch.email;
      }

      if (!email) return { ok: false, error: 'Invalid credentials.', code: 'INVALID_CREDENTIALS' };

      const { data: authData, error: authErr } = await anon.auth.signInWithPassword({ email, password });
      if (authErr || !authData?.user) {
        return { ok: false, error: 'Invalid credentials.', code: 'INVALID_CREDENTIALS' };
      }

      const userId = authData.user.id;
      const { data: profile } = await sb.from('profiles').select('*').eq('id', userId).maybeSingle();
      if (!profile || !profile.is_active) {
        return { ok: false, error: 'This account has been deactivated by administration.', code: 'ACCOUNT_INACTIVE' };
      }

      const { data: roleRow } = await sb.from('user_roles').select('role').eq('user_id', userId).maybeSingle();
      const role = roleRow?.role;
      if (!role || (expectedRole && role !== expectedRole)) {
        return { ok: false, error: expectedRole ? `This account does not have ${expectedRole.replace('_', ' ')} access.` : 'Role not assigned.', code: 'ROLE_MISMATCH' };
      }

      await sb.from('profiles').update({ last_login_at: new Date().toISOString() }).eq('id', userId);
      return { ok: true, user: profile, role };
    },

    async authSetPassword({ userId, newPassword, mustChangePassword = false }) {
      const sb = getServiceClient();
      const { error } = await sb.auth.admin.updateUserById(userId, { password: newPassword });
      if (error) throw new Error(error.message);
      await sb.from('profiles').update({ must_change_password: mustChangePassword }).eq('id', userId);
      return { ok: true };
    },

    async authCreateResetToken({ email }) {
      const sb = getServiceClient();
      const cfg = getConfig();
      const { data, error } = await sb.auth.admin.generateLink({
        type: 'recovery',
        email: String(email).trim().toLowerCase(),
        options: { redirectTo: `${cfg.baseUrl}/login/reset-password.html` },
      });
      if (error || !data?.user) return { found: false };
      const { data: profile } = await sb.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
      return { found: true, user: profile, actionLink: data.properties?.action_link };
    },

    async authConsumeResetToken() {
      return { ok: false, error: 'In Supabase mode, use the Supabase recovery link sent to your email.' };
    },

    async approveAdmissionTx({ admissionId, batchId, reviewerId, reviewNotes, tempPassword }) {
      const sb = getServiceClient();
      const adm = await this.findOne('admissions', { id: admissionId });
      if (!adm) throw new Error('Admission application not found.');
      if (adm.status === 'Approved' || adm.approved_student_id) {
        throw new Error('This admission has already been approved.');
      }

      const created = await this.authCreateUser({
        email: adm.email,
        password: tempPassword,
        fullName: adm.full_name,
        phone: adm.phone,
        whatsapp: adm.whatsapp,
        role: 'student',
        mustChangePassword: true,
      });

      const { data, error } = await sb.rpc('approve_admission_tx', {
        p_admission_id: admissionId,
        p_user_id: created.userId,
        p_batch_id: batchId || null,
        p_reviewer_id: reviewerId,
        p_review_notes: reviewNotes || null,
      });

      if (error) {
        await sb.auth.admin.deleteUser(created.userId);
        throw new Error(error.message);
      }

      return {
        studentId: data.student_id,
        userId: created.userId,
        studentCode: data.student_code,
        admissionCode: data.admission_code,
        email: adm.email.toLowerCase(),
        tempPassword,
      };
    },

    async storageSave({ folder, filename, buffer, contentType = 'application/octet-stream' }) {
      const sb = getServiceClient();
      const cfg = getConfig();
      const storagePath = `${folder}/${Date.now()}-${filename}`;
      const { error } = await sb.storage
        .from(cfg.supabaseStorageBucket)
        .upload(storagePath, buffer, { contentType, upsert: false });
      if (error) throw new Error(error.message);
      return { storagePath };
    },

    async storageGetSignedUrl({ storagePath, expiresSec = 300 }) {
      const sb = getServiceClient();
      const cfg = getConfig();
      const { data, error } = await sb.storage
        .from(cfg.supabaseStorageBucket)
        .createSignedUrl(storagePath, expiresSec);
      if (error) throw new Error(error.message);
      return { url: data.signedUrl };
    },

    async storageReadLocal() {
      return null;
    },
  };
}
