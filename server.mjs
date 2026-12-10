import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getConfig } from './lib/config.mjs';

import healthHandler from './api/health.js';
import authHandler from './api/auth.js';
import publicHandler from './api/public.js';
import adminUsersHandler from './api/admin-users.js';
import adminAcademicsHandler from './api/admin-academics.js';
import teacherHandler from './api/teacher.js';
import studentHandler from './api/student.js';
import paymentsHandler from './api/payments.js';
import notificationsHandler from './api/notifications.js';
import filesHandler from './api/files.js';

const API_ROUTES = {
  '/api/health': healthHandler,
  '/api/auth': authHandler,
  '/api/public': publicHandler,
  '/api/admin-users': adminUsersHandler,
  '/api/admin-academics': adminAcademicsHandler,
  '/api/teacher': teacherHandler,
  '/api/student': studentHandler,
  '/api/payments': paymentsHandler,
  '/api/notifications': notificationsHandler,
  '/api/files': filesHandler,
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const ROOT_DIR = process.cwd();
const BLOCKED_PREFIXES = ['/lib', '/data', '/scripts', '/supabase', '/node_modules', '/tests', '/.git', '/.env', '/package'];

export async function handleHttpRequest(req, res) {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const pathname = decodeURIComponent(urlObj.pathname);

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (pathname.startsWith('/api/')) {
    const handler = API_ROUTES[pathname];
    if (!handler) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ ok: false, error: 'API route not found.' }));
    }
    return handler(req, res);
  }

  if (BLOCKED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p))) {
    res.statusCode = 403;
    return res.end('Forbidden');
  }

  let relPath = pathname === '/' ? '/index.html' : pathname;
  if (relPath.endsWith('/')) relPath += 'index.html';

  const absPath = path.resolve(ROOT_DIR, `.${relPath}`);
  if (!absPath.startsWith(ROOT_DIR) || !fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end('<h1>404 — Page Not Found</h1><p><a href="/index.html">Return to Noor e Quraan Academy</a></p>');
  }

  const ext = path.extname(absPath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  if (pathname.startsWith('/dashboard/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  fs.createReadStream(absPath).pipe(res);
}

export function createAppServer() {
  return http.createServer(handleHttpRequest);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cfg = getConfig();
  const server = createAppServer();
  server.listen(cfg.port, '127.0.0.1', () => {
    console.log(`Noor e Quraan Academy LMS running at http://127.0.0.1:${cfg.port} (mode=${cfg.appMode}, db=${cfg.dbDriver}, payment=${cfg.paymentMode})`);
  });
}
