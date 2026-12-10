import { getConfig } from './config.mjs';
import { getDbAdapter } from './db/index.mjs';
import {
  SESSION_COOKIE_NAME,
  parseCookies,
  verifySessionToken,
  getClientIp,
  hashIp,
} from './security.mjs';

export function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(payload));
}

export function sendError(res, statusCode, message, code = 'BAD_REQUEST', details = undefined) {
  sendJson(res, statusCode, {
    ok: false,
    error: message,
    code,
    ...(details ? { details } : {}),
  });
}

export async function readRawBody(req, maxBytes = 8 * 1024 * 1024) {
  if (req.body && typeof req.body === 'string') return Buffer.from(req.body);
  if (req.body && Buffer.isBuffer(req.body)) return req.body;
  if (req.body && typeof req.body === 'object') return Buffer.from(JSON.stringify(req.body));

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  const raw = await readRawBody(req);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw Object.assign(new Error('Invalid JSON payload.'), { statusCode: 400 });
  }
}

export function getQuery(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  return Object.fromEntries(url.searchParams.entries());
}

export async function getSessionContext(req) {
  const cookies = parseCookies(req);
  const bearer = req.headers?.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : null;
  const token = cookies[SESSION_COOKIE_NAME] || bearer;
  if (!token) return null;
  const claims = verifySessionToken(token);
  if (!claims || !claims.sub || !claims.sid) return null;

  const db = getDbAdapter();
  const session = await db.findOne('user_sessions', { id: claims.sid, user_id: claims.sub });
  if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
    return null;
  }

  const profile = await db.findOne('profiles', { id: claims.sub });
  if (!profile || !profile.is_active) return null;
  const roleRow = await db.findOne('user_roles', { user_id: profile.id });
  if (!roleRow || roleRow.role !== claims.role) return null;

  let teacher = null;
  let teacherPermissions = null;
  let student = null;
  if (roleRow.role === 'teacher') {
    teacher = await db.findOne('teachers', { user_id: profile.id });
    if (!teacher || teacher.status !== 'active') return null;
    teacherPermissions = (await db.findOne('teacher_permissions', { teacher_id: teacher.id })) || {
      teacher_id: teacher.id,
      can_edit_attendance: true,
      can_delete_own_homework: true,
      can_publish_exam_results: true,
      can_manage_class_links: true,
      can_approve_admissions: false,
      can_issue_certificates: false,
    };
  } else if (roleRow.role === 'student') {
    student = await db.findOne('students', { user_id: profile.id });
    if (!student || student.status !== 'active') return null;
  }

  await db.update('user_sessions', { id: session.id }, { last_seen_at: new Date().toISOString() }).catch(() => {});

  return {
    sessionId: session.id,
    userId: profile.id,
    email: profile.email,
    fullName: profile.full_name,
    role: roleRow.role,
    mustChangePassword: Boolean(profile.must_change_password),
    preferredLanguage: profile.preferred_language || 'en',
    profile,
    teacher,
    teacherPermissions,
    student,
    ipHash: hashIp(getClientIp(req)),
  };
}

export async function requireAuth(req, res, allowedRoles = null) {
  const ctx = await getSessionContext(req);
  if (!ctx) {
    sendError(res, 401, 'Authentication required. Please log in.', 'UNAUTHORIZED');
    return null;
  }
  if (Array.isArray(allowedRoles) && !allowedRoles.includes(ctx.role)) {
    sendError(res, 403, 'You do not have permission to access this resource.', 'FORBIDDEN');
    return null;
  }
  return ctx;
}

export async function writeAuditLog({ actorUserId = null, actorRole = 'public', action, entityType, entityId = null, details = {}, req = null }) {
  try {
    const db = getDbAdapter();
    await db.insert('audit_logs', {
      actor_user_id: actorUserId,
      actor_role: actorRole,
      action,
      entity_type: entityType,
      entity_id: entityId ? String(entityId) : null,
      details_json: details,
      ip_address: req ? hashIp(getClientIp(req)) : null,
    });
  } catch {
    // Non-fatal logging failure should not break primary operation
  }
}

export async function notifySuperAdmins({ title, message, category = 'General', linkUrl = '/dashboard/admin/index.html' }) {
  const db = getDbAdapter();
  const adminRoles = await db.findAll('user_roles', { role: 'super_admin' });
  for (const r of adminRoles) {
    await db.insert('notifications', {
      user_id: r.user_id,
      title,
      message,
      category,
      link_url: linkUrl,
      is_read: false,
    });
  }
}

export async function getTeacherBatchIds(teacherId) {
  const db = getDbAdapter();
  const direct = await db.findAll('batches', { teacher_id: teacherId });
  const assigned = await db.findAll('teacher_batch_assignments', { teacher_id: teacherId });
  return [...new Set([...direct.map((b) => b.id), ...assigned.map((a) => a.batch_id)])];
}

export function withHandler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      const status = err?.statusCode || 500;
      const cfg = getConfig();
      if (status >= 500 && cfg.appMode !== 'production') {
        console.error('[API Error]', err);
      }
      sendError(
        res,
        status,
        status >= 500 ? (err?.message || 'Internal server error.') : err.message,
        err?.code || (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR')
      );
    }
  };
}
