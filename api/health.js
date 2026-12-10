import { getConfig } from '../lib/config.mjs';
import { getDbAdapter } from '../lib/db/index.mjs';
import { sendJson, withHandler } from '../lib/http.mjs';

export default withHandler(async function handler(req, res) {
  const cfg = getConfig();
  const db = getDbAdapter();
  const courseCount = await db.count('courses', { is_archived: false });
  sendJson(res, 200, {
    ok: true,
    service: 'Noor e Quraan Academy LMS',
    appMode: cfg.appMode,
    dbDriver: db.driver,
    paymentMode: cfg.paymentMode,
    timezone: cfg.academyTimezone,
    coursesCount: courseCount,
    timestamp: new Date().toISOString(),
  });
});
