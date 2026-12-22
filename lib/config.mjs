import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

let envLoaded = false;

export function loadEnvFile() {
  if (envLoaded) return;
  envLoaded = true;
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

// Ephemeral fallback secret for local dev/demo if SESSION_SECRET is unset
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

export function getConfig() {
  const isPlaceholderVal = (v) => !v || /^(your[-_]|replace[-_]|paste[-_]|placeholder)|your-project-ref|your-supabase|your-sb-|replace_with|example\.supabase/i.test(v);
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
  const supabaseServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  const supabaseJwksUrl = (process.env.SUPABASE_JWKS_URL || '').trim();
  const hasRealSupabase =
    supabaseUrl.startsWith('https://') &&
    !isPlaceholderVal(supabaseUrl) &&
    supabaseAnonKey.length > 20 &&
    !isPlaceholderVal(supabaseAnonKey) &&
    supabaseServiceKey.length > 20 &&
    !isPlaceholderVal(supabaseServiceKey);

  const requestedDriver = (process.env.DB_DRIVER || '').toLowerCase();
  const dbDriver = requestedDriver === 'supabase' && hasRealSupabase ? 'supabase' : (requestedDriver === 'sqlite' || !hasRealSupabase ? 'sqlite' : 'supabase');

  const appMode = (process.env.APP_MODE || 'demo').toLowerCase() === 'production' ? 'production' : 'demo';

  const rzpKeyId = process.env.RAZORPAY_KEY_ID || '';
  const rzpSecret = process.env.RAZORPAY_KEY_SECRET || '';
  const hasRealRazorpay =
    rzpKeyId.startsWith('rzp_') &&
    !rzpKeyId.includes('replace_with') &&
    rzpSecret.length > 10 &&
    !rzpSecret.includes('replace_with');

  const paymentMode =
    appMode === 'production' && (process.env.PAYMENT_MODE || 'test').toLowerCase() === 'live' && hasRealRazorpay
      ? 'live'
      : 'test';

  const resendKey = process.env.RESEND_API_KEY || '';
  const hasRealResend =
    resendKey.startsWith('re_') && !resendKey.includes('replace_with') && appMode === 'production';

  const sessionSecret =
    process.env.SESSION_SECRET && !isPlaceholderVal(process.env.SESSION_SECRET)
      ? process.env.SESSION_SECRET
      : EPHEMERAL_DEV_SECRET;

  const isVercel = Boolean(process.env.VERCEL);
  const defaultSqlitePath = isVercel ? '/tmp/nqa-demo.sqlite' : './data/nqa-demo.sqlite';
  const defaultUploadsDir = isVercel ? '/tmp/nqa-uploads' : './data/uploads';

  return {
    appMode,
    dbDriver,
    hasRealSupabase,
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceKey,
    supabaseJwksUrl,
    supabaseStorageBucket: process.env.SUPABASE_STORAGE_BUCKET || 'nqa-protected-files',
    sqlitePath: path.resolve(process.cwd(), process.env.DEMO_SQLITE_PATH || defaultSqlitePath),
    uploadsDir: path.resolve(process.cwd(), process.env.DEMO_UPLOADS_DIR || defaultUploadsDir),
    sessionSecret,
    passwordPepper: process.env.PASSWORD_PEPPER || 'nqa-default-dev-pepper',
    paymentMode,
    hasRealRazorpay,
    razorpayKeyId: rzpKeyId,
    razorpayKeySecret: rzpSecret,
    razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
    hasRealResend,
    resendApiKey: resendKey,
    emailFrom: process.env.EMAIL_FROM || 'Noor e Quraan Academy <noreply@noorequraan.academy>',
    adminNotificationEmail: process.env.ADMIN_NOTIFICATION_EMAIL || 'itsseemu00786@gmail.com',
    academyTimezone: process.env.ACADEMY_TIMEZONE || 'Asia/Kolkata',
    academyPhone: process.env.ACADEMY_PHONE || '+91 8279-409447',
    academyWhatsapp: process.env.ACADEMY_WHATSAPP || '+91 8279-409447',
    academyEmail: process.env.ACADEMY_EMAIL || 'itsseemu00786@gmail.com',
    isProd: process.env.NODE_ENV === 'production',
    port: Number(process.env.PORT || 3000),
    baseUrl: process.env.APP_BASE_URL || 'http://localhost:3000',
  };
}
