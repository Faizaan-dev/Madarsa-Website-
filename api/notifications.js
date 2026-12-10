import { getDbAdapter } from '../lib/db/index.mjs';
import { getQuery, readJsonBody, requireAuth, sendError, sendJson, withHandler } from '../lib/http.mjs';

export default withHandler(async function handler(req, res) {
  const ctx = await requireAuth(req, res);
  if (!ctx) return;

  const db = getDbAdapter();
  const q = getQuery(req);

  if (req.method === 'GET') {
    const items = await db.findAll('notifications', { user_id: ctx.userId }, { orderBy: 'created_at', ascending: false, limit: 50 });
    const unreadCount = items.filter((n) => !n.is_read).length;
    return sendJson(res, 200, { ok: true, unreadCount, notifications: items });
  }

  if (req.method === 'PATCH') {
    const body = await readJsonBody(req);
    const action = q.action || body.action || 'read';
    if (action === 'read-all') {
      await db.update('notifications', { user_id: ctx.userId, is_read: false }, { is_read: true, read_at: new Date().toISOString() });
      return sendJson(res, 200, { ok: true });
    }
    if (!body.id) return sendError(res, 400, 'Notification ID is required.');
    await db.update('notifications', { id: body.id, user_id: ctx.userId }, { is_read: true, read_at: new Date().toISOString() });
    return sendJson(res, 200, { ok: true });
  }

  return sendError(res, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
});
