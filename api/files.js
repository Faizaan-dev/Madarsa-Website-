import path from 'node:path';
import { getDbAdapter } from '../lib/db/index.mjs';
import { getQuery, getSessionContext, sendError, withHandler } from '../lib/http.mjs';
import { verifyDownloadToken } from '../lib/security.mjs';

const MIME_MAP = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.txt': 'text/plain; charset=utf-8',
};

export default withHandler(async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendError(res, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  }

  const q = getQuery(req);
  const token = q.token;
  if (!token) return sendError(res, 400, 'Missing download token.');

  const claims = verifyDownloadToken(token);
  if (!claims) return sendError(res, 403, 'Download link is invalid or expired.', 'INVALID_TOKEN');

  const ctx = await getSessionContext(req);
  if (!ctx || (ctx.userId !== claims.uid && ctx.role !== 'super_admin')) {
    return sendError(res, 403, 'You are not authorized to download this file.', 'FORBIDDEN');
  }

  const db = getDbAdapter();
  const fileData = await db.storageReadLocal({ storagePath: claims.fp });
  if (!fileData) {
    return sendError(res, 404, 'File not found.', 'NOT_FOUND');
  }

  const ext = path.extname(fileData.filename).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_MAP[ext] || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${fileData.filename.replace(/"/g, '')}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(fileData.buffer);
});
