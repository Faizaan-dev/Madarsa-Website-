import crypto from 'node:crypto';
import { getDbAdapter } from '../lib/db/index.mjs';
import { sendAcademyEmail } from '../lib/email.mjs';
import {
  getQuery,
  readJsonBody,
  requireAuth,
  sendError,
  sendJson,
  withHandler,
  writeAuditLog,
} from '../lib/http.mjs';
import { generateSecureTempPassword, validateUploadFile } from '../lib/security.mjs';
import { studentCreateSchema, teacherCreateSchema } from '../lib/validation/schemas.mjs';

async function ensureDigitalIdCard(db, { studentId, courseId, batchId, issuedBy }) {
  const existing = await db.findOne('digital_id_cards', { student_id: studentId });
  if (existing) return existing;
  const cardCode = await db.nextCode('NQA-IDC');
  const qrToken = crypto.randomBytes(12).toString('hex');
  return db.insert('digital_id_cards', {
    card_code: cardCode,
    student_id: studentId,
    course_id: courseId || null,
    batch_id: batchId || null,
    academic_year: '2026-2027',
    qr_token: qrToken,
    status: 'active',
    issued_by: issuedBy || null,
  });
}

function makeInitials(name) {
  return String(name || 'NQ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'NQ';
}

export default withHandler(async function handler(req, res) {
  const ctx = await requireAuth(req, res, ['super_admin']);
  if (!ctx) return;

  const db = getDbAdapter();
  const q = getQuery(req);
  const resource = q.resource || 'students';

  // --- STUDENTS ---
  if (resource === 'students') {
    if (req.method === 'GET') {
      const [students, courses, batches, profiles, invoices, attendance, idCards] = await Promise.all([
        db.findAll('students', {}, { orderBy: 'created_at', ascending: false }),
        db.findAll('courses'),
        db.findAll('batches'),
        db.findAll('profiles'),
        db.findAll('invoices'),
        db.findAll('attendance'),
        db.findAll('digital_id_cards'),
      ]);

      const courseMap = Object.fromEntries(courses.map((c) => [c.id, c]));
      const batchMap = Object.fromEntries(batches.map((b) => [b.id, b]));
      const profileMap = Object.fromEntries(profiles.map((p) => [p.id, p]));
      const cardMap = Object.fromEntries(idCards.map((c) => [c.student_id, c]));

      let list = students.map((s) => {
        const sInvs = invoices.filter((i) => i.student_id === s.id);
        const totalDue = sInvs.reduce((acc, i) => acc + Math.max(0, Number(i.net_amount) - Number(i.paid_amount)), 0);
        const sAtt = attendance.filter((a) => a.student_id === s.id);
        const attPresent = sAtt.filter((a) => a.status === 'Present' || a.status === 'Late').length;
        const attPct = sAtt.length ? Math.round((attPresent / sAtt.length) * 100) : null;

        return {
          ...s,
          courseName: courseMap[s.course_id]?.name || 'Unassigned',
          batchName: batchMap[s.batch_id]?.name || 'Unassigned',
          batchCode: batchMap[s.batch_id]?.batch_code || null,
          accountActive: profileMap[s.user_id]?.is_active ?? false,
          totalDue,
          attendancePercentage: attPct,
          idCard: cardMap[s.id] || null,
        };
      });

      if (q.status) list = list.filter((s) => s.status === q.status);
      if (q.courseId) list = list.filter((s) => s.course_id === q.courseId);
      if (q.batchId) list = list.filter((s) => s.batch_id === q.batchId);
      if (q.search) {
        const term = q.search.toLowerCase();
        list = list.filter(
          (s) =>
            s.full_name.toLowerCase().includes(term) ||
            s.student_code.toLowerCase().includes(term) ||
            (s.email || '').toLowerCase().includes(term) ||
            (s.phone || '').includes(term)
        );
      }

      if (q.format === 'csv') {
        const headers = ['Student ID', 'Full Name', 'Course', 'Batch', 'Phone', 'Email', 'Status', 'Total Due (INR)', 'Admission Date'];
        const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [
          headers.join(','),
          ...list.map((s) => [s.student_code, s.full_name, s.courseName, s.batchName, s.phone, s.email, s.status, s.totalDue, s.admission_date].map(esc).join(',')),
        ];
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="nqa-students.csv"');
        return res.end(lines.join('\n'));
      }

      return sendJson(res, 200, { ok: true, students: list });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = studentCreateSchema.safeParse(body);
      if (!parsed.success) {
        return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid student data.');
      }
      const d = parsed.data;
      const existing = await db.findOne('profiles', { email: d.email.toLowerCase() });
      if (existing) return sendError(res, 409, 'An account with this email already exists.');

      if (d.batchId) {
        const batch = await db.findOne('batches', { id: d.batchId });
        if (!batch) return sendError(res, 404, 'Selected batch not found.');
        const currentCount = await db.count('enrollments', { batch_id: d.batchId, status: 'active' });
        if (currentCount >= batch.max_capacity) {
          return sendError(res, 409, `Batch "${batch.name}" is at full capacity (${currentCount}/${batch.max_capacity}).`);
        }
      }

      const tempPassword = generateSecureTempPassword();
      const user = await db.authCreateUser({
        email: d.email,
        password: tempPassword,
        fullName: d.fullName,
        phone: d.phone,
        whatsapp: d.whatsapp || d.phone,
        role: 'student',
        mustChangePassword: true,
      });

      const studentCode = await db.nextCode('NQA-STU');
      const student = await db.insert('students', {
        user_id: user.userId,
        student_code: studentCode,
        full_name: d.fullName,
        dob: d.dob || null,
        gender: d.gender || null,
        guardian_name: d.guardianName || null,
        phone: d.phone,
        whatsapp: d.whatsapp || d.phone,
        email: d.email.toLowerCase(),
        address: d.address || null,
        city: d.city || null,
        state: d.state || null,
        country: d.country || 'India',
        course_id: d.courseId || null,
        batch_id: d.batchId || null,
        fee_discount: d.feeDiscount || 0,
        scholarship_amount: d.scholarshipAmount || 0,
        custom_monthly_fee: d.customMonthlyFee ?? null,
        status: 'active',
      });

      if (d.batchId && d.courseId) {
        await db.insert('enrollments', {
          student_id: student.id,
          batch_id: d.batchId,
          course_id: d.courseId,
          status: 'active',
        });
      }

      const idCard = await ensureDigitalIdCard(db, {
        studentId: student.id,
        courseId: d.courseId,
        batchId: d.batchId,
        issuedBy: ctx.userId,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.role,
        action: 'student_created',
        entityType: 'students',
        entityId: student.id,
        details: { studentCode, fullName: d.fullName },
        req,
      });

      return sendJson(res, 201, {
        ok: true,
        student,
        credentials: {
          studentCode,
          email: d.email.toLowerCase(),
          tempPassword,
          mustChangePassword: true,
        },
      });
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const { id, action } = body;
      if (!id) return sendError(res, 400, 'Student ID is required.');
      const student = await db.findOne('students', { id });
      if (!student) return sendError(res, 404, 'Student not found.');

      if (action === 'reset-password') {
        if (!student.user_id) return sendError(res, 400, 'Student has no linked login account.');
        const tempPassword = generateSecureTempPassword();
        await db.authSetPassword({ userId: student.user_id, newPassword: tempPassword, mustChangePassword: true });
        await db.update('user_sessions', { user_id: student.user_id, revoked_at: null }, { revoked_at: new Date().toISOString() });
        await writeAuditLog({
          actorUserId: ctx.userId,
          actorRole: ctx.role,
          action: 'student_password_reset',
          entityType: 'students',
          entityId: id,
          req,
        });
        return sendJson(res, 200, { ok: true, tempPassword, studentCode: student.student_code });
      }

      if (action === 'toggle-status') {
        const nextStatus = body.status || (student.status === 'active' ? 'inactive' : 'active');
        await db.update('students', { id }, { status: nextStatus });
        if (student.user_id) {
          await db.update('profiles', { id: student.user_id }, { is_active: nextStatus === 'active' });
          if (nextStatus !== 'active') {
            await db.update('user_sessions', { user_id: student.user_id, revoked_at: null }, { revoked_at: new Date().toISOString() });
          }
        }
        await writeAuditLog({
          actorUserId: ctx.userId,
          actorRole: ctx.role,
          action: 'student_status_changed',
          entityType: 'students',
          entityId: id,
          details: { nextStatus },
          req,
        });
        return sendJson(res, 200, { ok: true, status: nextStatus });
      }

      if (action === 'update-id-card') {
        const cardStatus = ['active', 'revoked', 'pending'].includes(body.idCardStatus) ? body.idCardStatus : 'active';
        const card = await ensureDigitalIdCard(db, {
          studentId: id,
          courseId: student.course_id,
          batchId: student.batch_id,
          issuedBy: ctx.userId,
        });
        await db.update('digital_id_cards', { id: card.id }, {
          status: cardStatus,
          academic_year: body.academicYear || card.academic_year,
          revoked_at: cardStatus === 'revoked' ? new Date().toISOString() : null,
        });
        const [updated] = await db.update('students', { id }, { id_card_status: cardStatus === 'revoked' ? 'suspended' : cardStatus });
        await writeAuditLog({
          actorUserId: ctx.userId,
          actorRole: ctx.role,
          action: 'student_id_card_updated',
          entityType: 'digital_id_cards',
          entityId: card.id,
          details: { idCardStatus: cardStatus },
          req,
        });
        return sendJson(res, 200, { ok: true, student: updated, cardStatus });
      }

      if (action === 'upload-photo' && body.photoBase64 && body.photoName) {
        const buf = Buffer.from(body.photoBase64.replace(/^data:[^;]+;base64,/, ''), 'base64');
        const check = validateUploadFile(body.photoName, buf.length, 3);
        if (!check.ok) return sendError(res, 400, check.error);
        const saved = await db.storageSave({ folder: `photos/students/${id}`, filename: check.safeFilename, buffer: buf });
        const [updated] = await db.update('students', { id }, { profile_photo_path: saved.storagePath });
        return sendJson(res, 200, { ok: true, student: updated });
      }

      if (action === 'transfer-batch') {
        const targetBatchId = body.batchId;
        if (!targetBatchId) return sendError(res, 400, 'Target batch ID is required.');
        const batch = await db.findOne('batches', { id: targetBatchId });
        if (!batch) return sendError(res, 404, 'Target batch not found.');
        const currentCount = await db.count('enrollments', { batch_id: targetBatchId, status: 'active' });
        if (currentCount >= batch.max_capacity) {
          return sendError(res, 409, `Target batch "${batch.name}" is full (${currentCount}/${batch.max_capacity}).`);
        }

        await db.update('enrollments', { student_id: id, status: 'active' }, { status: 'transferred' });
        await db.insert('enrollments', {
          student_id: id,
          batch_id: targetBatchId,
          course_id: batch.course_id,
          status: 'active',
        });
        const [updated] = await db.update('students', { id }, { batch_id: targetBatchId, course_id: batch.course_id });

        await writeAuditLog({
          actorUserId: ctx.userId,
          actorRole: ctx.role,
          action: 'student_batch_transferred',
          entityType: 'students',
          entityId: id,
          details: { fromBatch: student.batch_id, toBatch: targetBatchId },
          req,
        });
        return sendJson(res, 200, { ok: true, student: updated });
      }

      // Standard profile edit
      const patch = {};
      for (const [bodyKey, dbCol] of [
        ['fullName', 'full_name'],
        ['dob', 'dob'],
        ['gender', 'gender'],
        ['guardianName', 'guardian_name'],
        ['phone', 'phone'],
        ['whatsapp', 'whatsapp'],
        ['address', 'address'],
        ['city', 'city'],
        ['state', 'state'],
        ['country', 'country'],
        ['courseId', 'course_id'],
        ['feeDiscount', 'fee_discount'],
        ['scholarshipAmount', 'scholarship_amount'],
        ['customMonthlyFee', 'custom_monthly_fee'],
        ['status', 'status'],
      ]) {
        if (body[bodyKey] !== undefined) patch[dbCol] = body[bodyKey];
      }
      const [updated] = await db.update('students', { id }, patch);
      if (student.user_id && patch.full_name) {
        await db.update('profiles', { id: student.user_id }, { full_name: patch.full_name });
      }
      return sendJson(res, 200, { ok: true, student: updated });
    }

    if (req.method === 'DELETE') {
      const id = q.id || (await readJsonBody(req)).id;
      if (!id) return sendError(res, 400, 'Student ID is required.');
      const student = await db.findOne('students', { id });
      if (!student) return sendError(res, 404, 'Student not found.');

      // Soft-archive by default unless permanent=true
      if (q.permanent === 'true') {
        await db.remove('students', { id });
        if (student.user_id) await db.remove('profiles', { id: student.user_id });
      } else {
        await db.update('students', { id }, { status: 'archived' });
        await db.update('enrollments', { student_id: id, status: 'active' }, { status: 'dropped' });
        if (student.user_id) await db.update('profiles', { id: student.user_id }, { is_active: false });
      }
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.role,
        action: q.permanent === 'true' ? 'student_deleted' : 'student_archived',
        entityType: 'students',
        entityId: id,
        req,
      });
      return sendJson(res, 200, { ok: true });
    }
  }

  // --- TEACHERS ---
  if (resource === 'teachers') {
    if (req.method === 'GET') {
      const [teachers, batches, assignments, sessions, permsRows] = await Promise.all([
        db.findAll('teachers', {}, { orderBy: 'created_at', ascending: true }),
        db.findAll('batches'),
        db.findAll('teacher_batch_assignments'),
        db.findAll('class_sessions'),
        db.findAll('teacher_permissions'),
      ]);
      const permMap = Object.fromEntries(permsRows.map((p) => [p.teacher_id, p]));
      const enriched = teachers.map((t) => {
        const tBatches = batches.filter(
          (b) => b.teacher_id === t.id || assignments.some((a) => a.teacher_id === t.id && a.batch_id === b.id)
        );
        const tSessions = sessions.filter((s) => s.teacher_id === t.id);
        return {
          ...t,
          assignedBatches: tBatches.map((b) => ({ id: b.id, name: b.name, batch_code: b.batch_code })),
          sessionsCount: tSessions.length,
          permissions: permMap[t.id] || {
            can_edit_attendance: true,
            can_delete_own_homework: true,
            can_publish_exam_results: true,
            can_manage_class_links: true,
            can_approve_admissions: false,
            can_issue_certificates: false,
          },
        };
      });
      return sendJson(res, 200, { ok: true, teachers: enriched });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = teacherCreateSchema.safeParse(body);
      if (!parsed.success) {
        return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid teacher data.');
      }
      const d = parsed.data;
      const existing = await db.findOne('profiles', { email: d.email.toLowerCase() });
      if (existing) return sendError(res, 409, 'An account with this email already exists.');

      const tempPassword = generateSecureTempPassword();
      const user = await db.authCreateUser({
        email: d.email,
        password: tempPassword,
        fullName: d.fullName,
        phone: d.phone || null,
        whatsapp: d.whatsapp || d.phone || null,
        role: 'teacher',
        mustChangePassword: true,
      });

      const teacherCode = await db.nextCode('NQA-TCH');
      const teacher = await db.insert('teachers', {
        user_id: user.userId,
        teacher_code: teacherCode,
        full_name: d.fullName,
        role_title: d.roleTitle,
        initials: makeInitials(d.fullName),
        phone: d.phone || null,
        whatsapp: d.whatsapp || d.phone || null,
        email: d.email.toLowerCase(),
        qualification: d.qualification || null,
        experience_years: Number(body.experienceYears || 0),
        subjects: body.subjects || null,
        bio: d.bio || null,
        is_head: d.isHead,
        is_public: d.isPublic,
        status: 'active',
      });

      if (Array.isArray(d.batchIds)) {
        for (const bid of d.batchIds) {
          const b = await db.findOne('batches', { id: bid });
          if (b) {
            await db.insert('teacher_batch_assignments', {
              teacher_id: teacher.id,
              batch_id: b.id,
              course_id: b.course_id,
              is_primary: true,
            });
          }
        }
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.role,
        action: 'teacher_created',
        entityType: 'teachers',
        entityId: teacher.id,
        details: { teacherCode, fullName: d.fullName },
        req,
      });

      return sendJson(res, 201, {
        ok: true,
        teacher,
        credentials: {
          teacherCode,
          email: d.email.toLowerCase(),
          tempPassword,
          mustChangePassword: true,
        },
      });
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const { id, action } = body;
      if (!id) return sendError(res, 400, 'Teacher ID is required.');
      const teacher = await db.findOne('teachers', { id });
      if (!teacher) return sendError(res, 404, 'Teacher not found.');

      if (action === 'reset-password') {
        if (!teacher.user_id) return sendError(res, 400, 'Teacher has no linked login account.');
        const tempPassword = generateSecureTempPassword();
        await db.authSetPassword({ userId: teacher.user_id, newPassword: tempPassword, mustChangePassword: true });
        await db.update('user_sessions', { user_id: teacher.user_id, revoked_at: null }, { revoked_at: new Date().toISOString() });
        return sendJson(res, 200, { ok: true, tempPassword, teacherCode: teacher.teacher_code });
      }

      if (action === 'toggle-status') {
        const nextStatus = body.status || (teacher.status === 'active' ? 'inactive' : 'active');
        await db.update('teachers', { id }, { status: nextStatus });
        if (teacher.user_id) {
          await db.update('profiles', { id: teacher.user_id }, { is_active: nextStatus === 'active' });
          if (nextStatus !== 'active') {
            await db.update('user_sessions', { user_id: teacher.user_id, revoked_at: null }, { revoked_at: new Date().toISOString() });
          }
        }
        return sendJson(res, 200, { ok: true, status: nextStatus });
      }

      if (action === 'update-permissions') {
        const perms = await db.upsert('teacher_permissions', {
          teacher_id: id,
          can_edit_attendance: Boolean(body.can_edit_attendance ?? true),
          can_delete_own_homework: Boolean(body.can_delete_own_homework ?? true),
          can_publish_exam_results: Boolean(body.can_publish_exam_results ?? true),
          can_manage_class_links: Boolean(body.can_manage_class_links ?? true),
          can_approve_admissions: Boolean(body.can_approve_admissions ?? false),
          can_issue_certificates: Boolean(body.can_issue_certificates ?? false),
          updated_by: ctx.userId,
          updated_at: new Date().toISOString(),
        }, 'teacher_id');
        await writeAuditLog({
          actorUserId: ctx.userId,
          actorRole: ctx.role,
          action: 'teacher_permissions_updated',
          entityType: 'teacher_permissions',
          entityId: id,
          details: perms,
          req,
        });
        return sendJson(res, 200, { ok: true, permissions: perms });
      }

      if (action === 'assign-batches') {
        const batchIds = Array.isArray(body.batchIds) ? body.batchIds : [];
        await db.remove('teacher_batch_assignments', { teacher_id: id });
        for (const bid of batchIds) {
          const b = await db.findOne('batches', { id: bid });
          if (b) {
            await db.insert('teacher_batch_assignments', {
              teacher_id: id,
              batch_id: b.id,
              course_id: b.course_id,
              is_primary: true,
            });
          }
        }
        return sendJson(res, 200, { ok: true, batchIds });
      }

      const patch = {};
      for (const [k, col] of [
        ['fullName', 'full_name'],
        ['roleTitle', 'role_title'],
        ['phone', 'phone'],
        ['whatsapp', 'whatsapp'],
        ['qualification', 'qualification'],
        ['experienceYears', 'experience_years'],
        ['subjects', 'subjects'],
        ['bio', 'bio'],
        ['isPublic', 'is_public'],
        ['status', 'status'],
      ]) {
        if (body[k] !== undefined) patch[col] = body[k];
      }
      if (patch.full_name) patch.initials = makeInitials(patch.full_name);
      const [updated] = await db.update('teachers', { id }, patch);
      return sendJson(res, 200, { ok: true, teacher: updated });
    }
  }

  // --- ADMISSIONS ---
  if (resource === 'admissions') {
    if (req.method === 'GET') {
      const [admissions, courses] = await Promise.all([
        db.findAll('admissions', {}, { orderBy: 'created_at', ascending: false }),
        db.findAll('courses'),
      ]);
      const courseMap = Object.fromEntries(courses.map((c) => [c.id, c.name]));
      let list = admissions.map((a) => ({ ...a, courseName: courseMap[a.course_id] || 'Unknown' }));
      if (q.status) list = list.filter((a) => a.status === q.status);
      return sendJson(res, 200, { ok: true, admissions: list });
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const { id, action, batchId, reviewNotes } = body;
      if (!id) return sendError(res, 400, 'Admission ID is required.');
      const adm = await db.findOne('admissions', { id });
      if (!adm) return sendError(res, 404, 'Admission application not found.');

      if (action === 'approve') {
        if (adm.status === 'Approved' || adm.approved_student_id) {
          return sendError(res, 409, 'This admission has already been approved. Duplicate student creation prevented.', 'ALREADY_APPROVED');
        }
        if (batchId) {
          const batch = await db.findOne('batches', { id: batchId });
          if (!batch) return sendError(res, 404, 'Selected batch not found.');
          const cnt = await db.count('enrollments', { batch_id: batchId, status: 'active' });
          if (cnt >= batch.max_capacity) {
            return sendError(res, 409, `Batch "${batch.name}" is full (${cnt}/${batch.max_capacity}).`);
          }
        }

        const tempPassword = generateSecureTempPassword();
        const result = await db.approveAdmissionTx({
          admissionId: id,
          batchId: batchId || null,
          reviewerId: ctx.userId,
          reviewNotes: reviewNotes || null,
          tempPassword,
        });

        await ensureDigitalIdCard(db, {
          studentId: result.studentId,
          courseId: adm.course_id,
          batchId: batchId || null,
          issuedBy: ctx.userId,
        });

        await db.insert('notifications', {
          user_id: result.userId,
          title: `Admission Approved (${result.studentCode})`,
          message: `Welcome to Noor e Quraan Academy! Your Student ID is ${result.studentCode} and your Digital ID Card is ready.`,
          category: 'Admission',
          is_read: false,
        });

        await sendAcademyEmail({
          to: result.email,
          subject: `Noor e Quraan Academy — Admission Approved (${result.studentCode})`,
          text: `Assalamu Alaikum ${adm.full_name},\n\nYour admission (${result.admissionCode}) has been approved!\nStudent ID: ${result.studentCode}\nTemporary Password: ${tempPassword}\nPlease log in at Student Portal and change your password immediately.`,
          html: `<p>Assalamu Alaikum <strong>${adm.full_name}</strong>,</p><p>Your admission (<strong>${result.admissionCode}</strong>) has been approved!</p><ul><li><strong>Student ID:</strong> ${result.studentCode}</li><li><strong>Temporary Password:</strong> <code>${tempPassword}</code></li></ul><p>Please sign in at the Student Login page and change your password on first login.</p>`,
        });

        await writeAuditLog({
          actorUserId: ctx.userId,
          actorRole: ctx.role,
          action: 'admission_approved',
          entityType: 'admissions',
          entityId: id,
          details: { studentCode: result.studentCode, batchId },
          req,
        });

        return sendJson(res, 200, {
          ok: true,
          message: `Admission approved! Student ${result.studentCode} created.`,
          credentials: {
            studentId: result.studentId,
            studentCode: result.studentCode,
            email: result.email,
            tempPassword: result.tempPassword,
            mustChangePassword: true,
          },
        });
      }

      const nextStatus = action === 'reject' ? 'Rejected' : action === 'under-review' ? 'Under Review' : body.status;
      if (!['Pending', 'Under Review', 'Rejected'].includes(nextStatus)) {
        return sendError(res, 400, 'Invalid admission status transition.');
      }
      const [updated] = await db.update('admissions', { id }, {
        status: nextStatus,
        reviewed_by: ctx.userId,
        reviewed_at: new Date().toISOString(),
        review_notes: reviewNotes || null,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.role,
        action: `admission_${nextStatus.toLowerCase().replace(' ', '_')}`,
        entityType: 'admissions',
        entityId: id,
        req,
      });

      return sendJson(res, 200, { ok: true, admission: updated });
    }
  }

  return sendError(res, 400, 'Unknown admin-users resource.');
});
