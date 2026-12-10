import { getConfig } from '../config.mjs';
import { createSupabaseAdapter } from './supabase-adapter.mjs';

let cachedSupabase = null;
let cachedSqlitePromise = null;

async function loadSqliteAdapter() {
  if (!cachedSqlitePromise) {
    cachedSqlitePromise = import('./sqlite-adapter.mjs').then((m) => m.createSqliteAdapter());
  }
  return cachedSqlitePromise;
}

const LAZY_SQLITE_PROXY = {
  driver: 'sqlite',
  findAll: (...a) => loadSqliteAdapter().then((d) => d.findAll(...a)),
  findOne: (...a) => loadSqliteAdapter().then((d) => d.findOne(...a)),
  count: (...a) => loadSqliteAdapter().then((d) => d.count(...a)),
  insert: (...a) => loadSqliteAdapter().then((d) => d.insert(...a)),
  upsert: (...a) => loadSqliteAdapter().then((d) => d.upsert(...a)),
  update: (...a) => loadSqliteAdapter().then((d) => d.update(...a)),
  remove: (...a) => loadSqliteAdapter().then((d) => d.remove(...a)),
  nextCode: (...a) => loadSqliteAdapter().then((d) => d.nextCode(...a)),
  authCreateUser: (...a) => loadSqliteAdapter().then((d) => d.authCreateUser(...a)),
  authVerifyCredentials: (...a) => loadSqliteAdapter().then((d) => d.authVerifyCredentials(...a)),
  authSetPassword: (...a) => loadSqliteAdapter().then((d) => d.authSetPassword(...a)),
  authCreateResetToken: (...a) => loadSqliteAdapter().then((d) => d.authCreateResetToken(...a)),
  authConsumeResetToken: (...a) => loadSqliteAdapter().then((d) => d.authConsumeResetToken(...a)),
  approveAdmissionTx: (...a) => loadSqliteAdapter().then((d) => d.approveAdmissionTx(...a)),
  storageSave: (...a) => loadSqliteAdapter().then((d) => d.storageSave(...a)),
  storageGetSignedUrl: (...a) => loadSqliteAdapter().then((d) => d.storageGetSignedUrl(...a)),
  storageReadLocal: (...a) => loadSqliteAdapter().then((d) => d.storageReadLocal(...a)),
};

export function getDbAdapter() {
  const cfg = getConfig();
  if (cfg.dbDriver === 'supabase' && cfg.hasRealSupabase) {
    if (!cachedSupabase) cachedSupabase = createSupabaseAdapter();
    return cachedSupabase;
  }
  return LAZY_SQLITE_PROXY;
}
