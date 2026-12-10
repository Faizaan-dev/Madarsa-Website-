import { getConfig } from '../config.mjs';
import { createSqliteAdapter } from './sqlite-adapter.mjs';
import { createSupabaseAdapter } from './supabase-adapter.mjs';

export function getDbAdapter() {
  const cfg = getConfig();
  if (cfg.dbDriver === 'supabase' && cfg.hasRealSupabase) {
    return createSupabaseAdapter();
  }
  return createSqliteAdapter();
}
