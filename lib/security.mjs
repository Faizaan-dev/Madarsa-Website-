import crypto from 'node:crypto';
import path from 'node:path';
import { getConfig } from './config.mjs';

export const SESSION_COOKIE_NAME = 'nqa_session';

export function hashPassword(password) {
  const cfg = getConfig();
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(`${password}:${cfg.passwordPepper}`, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const cfg = getConfig();
  const actualBuf = crypto.scryptSync(`${password}:${cfg.passwordPepper}`, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function generateSecureTempPassword(length = 12) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function signSessionToken(payload, ttlSeconds = 60 * 60 * 12) {
  const cfg = getConfig();
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', cfg.sessionSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const cfg = getConfig();
  const expectedSig = crypto.createHmac('sha256', cfg.sessionSecret).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    cookies[k] = decodeURIComponent(v);
  }
  return cookies;
}

export function setSessionCookie(res, token, ttlSeconds = 60 * 60 * 12) {
  const cfg = getConfig();
  const flags = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${ttlSeconds}`,
  ];
  if (cfg.isProd) flags.push('Secure');
  res.setHeader('Set-Cookie', flags.join('; '));
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function signDownloadToken(filePath, userId, ttlSeconds = 300) {
  return signSessionToken({ fp: filePath, uid: userId, type: 'file' }, ttlSeconds);
}

export function verifyDownloadToken(token) {
  const data = verifySessionToken(token);
  if (!data || data.type !== 'file' || !data.fp) return null;
  return data;
}

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.doc', '.docx', '.mp3', '.m4a', '.txt']);

export function validateUploadFile(filename, sizeBytes, maxMb = 5) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return { ok: false, error: `Unsupported file type (${ext || 'unknown'}). Allowed: PDF, PNG, JPG, WEBP, DOC, DOCX, MP3, M4A, TXT.` };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  if (sizeBytes > maxMb * 1024 * 1024) {
    return { ok: false, error: `File exceeds maximum allowed size of ${maxMb} MB.` };
  }
  const safeBase = path.basename(filename, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'file';
  return { ok: true, ext, safeFilename: `${safeBase}${ext}` };
}

export function getClientIp(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '127.0.0.1';
}

export function hashIp(ip) {
  const cfg = getConfig();
  return crypto.createHmac('sha256', cfg.sessionSecret).update(String(ip || '')).digest('hex').slice(0, 24);
}

// In-memory sliding-window rate limiter (also complemented by DB rate-limit tracking for login)
const rateBuckets = new Map();

export function checkMemoryRateLimit(key, maxAttempts = 10, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const entry = rateBuckets.get(key) || [];
  const recent = entry.filter((ts) => now - ts < windowMs);
  if (recent.length >= maxAttempts) {
    const retryAfterSec = Math.ceil((windowMs - (now - recent[0])) / 1000);
    rateBuckets.set(key, recent);
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  return { allowed: true, remaining: maxAttempts - recent.length, retryAfterSec: 0 };
}

export function clearMemoryRateLimit(key) {
  rateBuckets.delete(key);
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
