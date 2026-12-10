import { getConfig } from '../lib/config.mjs';
import { getDbAdapter } from '../lib/db/index.mjs';
import { sendAcademyEmail } from '../lib/email.mjs';
import {
  getQuery,
  getSessionContext,
  readJsonBody,
  requireAuth,
  sendError,
  sendJson,
  withHandler,
  writeAuditLog,
} from '../lib/http.mjs';
import {
  checkMemoryRateLimit,
  clearMemoryRateLimit,
  clearSessionCookie,
  getClientIp,
  hashIp,
  setSessionCookie,
  signSessionToken,
} from '../lib/security.mjs';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
} from '../lib/validation/schemas.mjs';

export default withHandler(async function handler(req, res) {
  const q = getQuery(req);
  const action = q.action || '';
  const db = getDbAdapter();
  const cfg = getConfig();

  if (req.method === 'GET' && action === 'me') {
    const ctx = await getSessionContext(req);
    if (!ctx) return sendJson(res, 200, { ok: true, authenticated: false, user: null });

    let code = null;
    if (ctx.student) code = ctx.student.student_code;
    if (ctx.teacher) code = ctx.teacher.teacher_code;

    return sendJson(res, 200, {
      ok: true,
      authenticated: true,
      appMode: cfg.appMode,
      user: {
        id: ctx.userId,
        email: ctx.email,
        fullName: ctx.fullName,
        role: ctx.role,
        code,
        mustChangePassword: ctx.mustChangePassword,
        preferredLanguage: ctx.preferredLanguage,
      },
    });
  }

  if (req.method !== 'POST') {
    return sendError(res, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  }

  const body = await readJsonBody(req);
  const postAction = action || body.action || '';

  if (postAction === 'login') {
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid login input.');
    }

    const ipKey = `login:${hashIp(getClientIp(req))}:${parsed.data.identifier.toLowerCase()}`;
    const rl = checkMemoryRateLimit(ipKey, 8, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return sendError(res, 429, `Too many login attempts. Please retry in ${rl.retryAfterSec} seconds.`, 'RATE_LIMITED');
    }

    const result = await db.authVerifyCredentials({
      identifier: parsed.data.identifier,
      password: parsed.data.password,
      expectedRole: parsed.data.portalRole || null,
    });

    if (!result.ok) {
      await writeAuditLog({
        actorRole: 'anonymous',
        action: 'login_failed',
        entityType: 'auth',
        details: { identifier: parsed.data.identifier, reason: result.code },
        req,
      });
      const status = result.code === 'RATE_LIMITED' ? 429 : result.code === 'ROLE_MISMATCH' || result.code === 'ACCOUNT_INACTIVE' ? 403 : 401;
      return sendError(res, status, result.error, result.code);
    }

    clearMemoryRateLimit(ipKey);
    const token = signSessionToken({ sub: result.user.id, role: result.role });
    setSessionCookie(res, token);

    await writeAuditLog({
      actorUserId: result.user.id,
      actorRole: result.role,
      action: 'login_success',
      entityType: 'auth',
      entityId: result.user.id,
      req,
    });

    const redirectMap = {
      super_admin: '/dashboard/admin/index.html',
      teacher: '/dashboard/teacher/index.html',
      student: '/dashboard/student/index.html',
    };

    return sendJson(res, 200, {
      ok: true,
      role: result.role,
      mustChangePassword: Boolean(result.user.must_change_password),
      redirectTo: redirectMap[result.role],
      user: {
        id: result.user.id,
        email: result.user.email,
        fullName: result.user.full_name,
        role: result.role,
      },
    });
  }

  if (postAction === 'logout') {
    const ctx = await getSessionContext(req);
    clearSessionCookie(res);
    if (ctx) {
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.role,
        action: 'logout',
        entityType: 'auth',
        entityId: ctx.userId,
        req,
      });
    }
    return sendJson(res, 200, { ok: true });
  }

  if (postAction === 'change-password') {
    const ctx = await requireAuth(req, res);
    if (!ctx) return;

    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) {
      return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid password input.');
    }

    if (!ctx.mustChangePassword) {
      if (!parsed.data.currentPassword) {
        return sendError(res, 400, 'Current password is required.');
      }
      const check = await db.authVerifyCredentials({
        identifier: ctx.email,
        password: parsed.data.currentPassword,
      });
      if (!check.ok) {
        return sendError(res, 400, 'Current password is incorrect.');
      }
    }

    await db.authSetPassword({
      userId: ctx.userId,
      newPassword: parsed.data.newPassword,
      mustChangePassword: false,
    });

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorRole: ctx.role,
      action: 'password_changed',
      entityType: 'auth',
      entityId: ctx.userId,
      req,
    });

    return sendJson(res, 200, { ok: true, message: 'Password updated successfully.' });
  }

  if (postAction === 'forgot-password') {
    const parsed = forgotPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return sendError(res, 400, parsed.error.issues[0]?.message || 'Enter a valid email address.');
    }

    const rl = checkMemoryRateLimit(`forgot:${hashIp(getClientIp(req))}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      return sendError(res, 429, 'Too many password reset requests. Please try again later.', 'RATE_LIMITED');
    }

    const resetInfo = await db.authCreateResetToken({ email: parsed.data.email });
    if (resetInfo.found) {
      const resetLink = resetInfo.actionLink || `${cfg.baseUrl}/login/reset-password.html?token=${encodeURIComponent(resetInfo.rawToken)}`;
      await sendAcademyEmail({
        to: resetInfo.user.email,
        subject: 'Noor e Quraan Academy — Password Reset Instructions',
        text: `Assalamu Alaikum ${resetInfo.user.full_name},\n\nUse the link below to reset your password:\n${resetLink}\n\nThis link expires in 1 hour.`,
        html: `<p>Assalamu Alaikum ${resetInfo.user.full_name},</p><p>Click the link below to reset your password (expires in 1 hour):</p><p><a href="${resetLink}">${resetLink}</a></p>`,
      });
    }

    return sendJson(res, 200, {
      ok: true,
      message: 'If an active account matches that email, password reset instructions have been sent.',
    });
  }

  if (postAction === 'reset-password') {
    const parsed = resetPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid reset request.');
    }

    const resConsume = await db.authConsumeResetToken({
      token: parsed.data.token,
      newPassword: parsed.data.newPassword,
    });
    if (!resConsume.ok) {
      return sendError(res, 400, resConsume.error);
    }

    await writeAuditLog({
      actorUserId: resConsume.userId,
      actorRole: 'user',
      action: 'password_reset_completed',
      entityType: 'auth',
      entityId: resConsume.userId,
      req,
    });

    return sendJson(res, 200, { ok: true, message: 'Password has been reset. You can now sign in.' });
  }

  return sendError(res, 400, 'Unknown auth action.');
});
