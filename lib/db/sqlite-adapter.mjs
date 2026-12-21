import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { getConfig } from '../config.mjs';
import { hashPassword, verifyPassword, signDownloadToken } from '../security.mjs';
import { SQLITE_SCHEMA_SQL } from './sqlite-schema.mjs';

const ALLOWED_TABLES = new Set([
  'id_sequences', 'profiles', 'auth_credentials', 'password_reset_tokens', 'user_roles',
  'user_sessions', 'login_activity', 'teacher_permissions', 'digital_id_cards',
  'courses', 'teachers', 'batches', 'students', 'enrollments', 'teacher_batch_assignments',
  'admissions', 'class_schedules', 'class_sessions', 'attendance', 'homework',
  'homework_submissions', 'tests', 'test_results', 'exam_questions', 'exam_attempts',
  'student_progress', 'study_materials', 'class_recordings', 'certificates', 'student_feedback',
  'fee_structures', 'invoices', 'payments', 'donations',
  'announcements', 'notifications', 'contact_messages', 'website_settings', 'audit_logs',
]);

const BOOLEAN_COLS = new Set([
  'is_active', 'must_change_password', 'is_published', 'is_archived',
  'is_head', 'is_public', 'is_primary', 'privacy_consent', 'is_read',
  'remember_me', 'success', 'can_edit_attendance', 'can_delete_own_homework',
  'can_publish_exam_results', 'can_manage_class_links', 'can_approve_admissions',
  'can_issue_certificates', 'is_completed', 'is_anonymous', 'passed',
]);

const JSON_COLS = new Set(['value_json', 'details_json', 'metadata_json', 'options_json', 'answers_json']);

function assertIdentifier(name) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) {
    throw new Error(`Invalid SQL identifier: ${name}`);
  }
  return name;
}

function assertTable(table) {
  if (!ALLOWED_TABLES.has(table)) {
    throw new Error(`Unknown table: ${table}`);
  }
  return table;
}

function toDbValue(col, val) {
  if (val === undefined) return null;
  if (val === null) return null;
  if (BOOLEAN_COLS.has(col)) return val ? 1 : 0;
  if (JSON_COLS.has(col) && typeof val !== 'string') return JSON.stringify(val);
  return val;
}

function fromDbRow(row) {
  if (!row) return null;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (BOOLEAN_COLS.has(k) && (v === 0 || v === 1)) {
      out[k] = v === 1;
    } else if (JSON_COLS.has(k) && typeof v === 'string') {
      try {
        out[k] = JSON.parse(v);
      } catch {
        out[k] = v;
      }
    } else {
      out[k] = v;
    }
  }
  return out;
}

function buildWhere(filters = {}) {
  const clauses = [];
  const params = [];
  for (const [key, val] of Object.entries(filters)) {
    const col = assertIdentifier(key);
    if (val === null) {
      clauses.push(`${col} IS NULL`);
    } else if (Array.isArray(val)) {
      if (val.length === 0) {
        clauses.push('1 = 0');
      } else {
        clauses.push(`${col} IN (${val.map(() => '?').join(', ')})`);
        params.push(...val.map((v) => toDbValue(col, v)));
      }
    } else if (typeof val === 'object' && val !== null && ('gte' in val || 'lte' in val || 'neq' in val)) {
      if (val.gte !== undefined) {
        clauses.push(`${col} >= ?`);
        params.push(toDbValue(col, val.gte));
      }
      if (val.lte !== undefined) {
        clauses.push(`${col} <= ?`);
        params.push(toDbValue(col, val.lte));
      }
      if (val.neq !== undefined) {
        clauses.push(`${col} != ?`);
        params.push(toDbValue(col, val.neq));
      }
    } else {
      clauses.push(`${col} = ?`);
      params.push(toDbValue(col, val));
    }
  }
  return {
    sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

let cachedDb = null;
let cachedPath = null;

export function resetSqliteConnection() {
  if (cachedDb) {
    try { cachedDb.close(); } catch { /* ignore */ }
  }
  cachedDb = null;
  cachedPath = null;
}

function getDb() {
  const cfg = getConfig();
  if (cachedDb && cachedPath === cfg.sqlitePath) return cachedDb;
  const dir = path.dirname(cfg.sqlitePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(cfg.sqlitePath);
  db.exec(SQLITE_SCHEMA_SQL);
  seedCoreIfNeeded(db);
  cachedDb = db;
  cachedPath = cfg.sqlitePath;
  return db;
}

function seedCoreIfNeeded(db) {
  const prefixes = ['NQA-STU', 'NQA-TCH', 'NQA-ADM', 'NQA-BCH', 'NQA-INV', 'NQA-RCP', 'NQA-DON', 'NQA-CERT', 'NQA-IDC'];
  const seqStmt = db.prepare('INSERT OR IGNORE INTO id_sequences (prefix, last_value) VALUES (?, 0)');
  for (const p of prefixes) seqStmt.run(p);

  const courseCount = db.prepare('SELECT COUNT(*) AS cnt FROM courses').get().cnt;
  if (courseCount === 0) {
    const coreCourses = [
      ['noorani-qaida', 'Noorani Qaida', 'quran', 'ا', 'Beginner', 'Build a clear foundation in Arabic letters, pronunciation, joining, and basic Quranic reading.', 'Structured alphabet recognition, Makharij foundations, Harakaat, Tanween, Madd, and fluent word joining for children and adult beginners.', '3–6 Months', 1],
      ['nazra-quran', 'Nazra Quran', 'quran', 'ق', 'Beginner to Intermediate', 'Develop fluent, accurate recitation of the Holy Quran with guided reading practice.', 'Complete guided reading of the Holy Quran from Juz 1 to Juz 30 with daily fluency checks and tajweed application.', '12–18 Months', 2],
      ['hifz-ul-quran', 'Hifz-ul-Quran', 'quran', 'ح', 'Guided Program', 'Structured memorization of the Holy Quran with revision and retention support.', 'Daily Sabaq, Sabqi, and Manzil revision system under experienced Huffaz and Aalimaat supervision.', '2–4 Years', 3],
      ['tajweed', 'Tajweed', 'quran', 'ت', 'All Levels', 'Learn pronunciation rules and improve Quran recitation with correct articulation.', 'In-depth study of Makharij, Sifaat, Noon & Meem Sakinah, Idgham, Ikhfa, and Madd rules with live recitation correction.', '6 Months', 4],
      ['tafseer-ul-quran', 'Tafseer-ul-Quran', 'studies', 'ف', 'Intermediate', 'Study selected meanings and contextual understanding of Quranic passages.', 'Word-by-word translation, classical commentary insights, and practical life lessons from the Holy Quran.', '12 Months', 5],
      ['aalima-course', 'Aalima Course', 'studies', 'ع', 'Advanced', 'A structured program of Islamic knowledge for students seeking advanced study.', 'Comprehensive Islamic scholarship track covering Arabic grammar (Nahw & Sarf), Fiqh, Usool, Hadith, and Tafseer.', 'Multi-Year Program', 6],
      ['muballigha-course', 'Muballigha Course', 'studies', 'م', 'Advanced', 'Islamic learning and presentation guidance for women and girls.', 'Practical Dawah methodology, Islamic etiquette, public speaking, and community guidance for women and girls.', '1 Year', 7],
      ['40-hadith-course', '40 Hadith Course', 'studies', '٤٠', 'Intermediate', 'Study selected foundational Hadith with meanings and practical guidance.', 'Memorization, chain overview, commentary, and daily moral implementation of 40 foundational Prophetic narrations.', '3 Months', 8],
      ['deeniyat-islamic-studies', 'Deeniyat and Islamic Studies', 'studies', 'د', 'Beginner', 'Foundational knowledge of faith, worship, character, and daily Islamic practice.', 'Aqeedah, Salah, Wudu, daily Duas, Seerah, and Islamic manners designed for children, boys, girls, and adults.', '6–12 Months', 9],
    ];
    const insCourse = db.prepare(`
      INSERT INTO courses (id, slug, name, category, icon, level, summary, description, duration, mode, admission_fee, monthly_fee, additional_fee, fee_display_mode, is_published, is_archived, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Online & Offline', 0, 0, 0, 'contact', 1, 0, ?)
    `);
    const insFee = db.prepare(`
      INSERT INTO fee_structures (id, course_id, admission_fee, monthly_fee, additional_fee, currency, is_active)
      VALUES (?, ?, 0, 0, 0, 'INR', 1)
    `);
    for (const [slug, name, category, icon, level, summary, desc, duration, order] of coreCourses) {
      const id = crypto.randomUUID();
      insCourse.run(id, slug, name, category, icon, level, summary, desc, duration, order);
      insFee.run(crypto.randomUUID(), id);
    }
  }

  const settingsCount = db.prepare('SELECT COUNT(*) AS cnt FROM website_settings').get().cnt;
  if (settingsCount === 0) {
    const insSet = db.prepare('INSERT OR IGNORE INTO website_settings (key, value_json) VALUES (?, ?)');
    insSet.run('public_academy_info', JSON.stringify({
      academyName: 'Noor e Quraan Academy',
      tagline: 'Enlightening Hearts Through Quranic Education',
      established: 2024,
      principalName: 'Seema Bi',
      principalRole: 'Founder & Principal',
      address: 'Bismillah Colony, Near Metro Hospital, Rampur, Uttar Pradesh, India.',
      whatsappNumber: '+91 8279-409447',
      whatsappLink: 'https://wa.me/918279409447',
      whatsappDefaultMessage: 'Assalamu Alaikum! I would like to know more about Noor e Quraan Academy, available courses and the admission process. Please guide me. JazakAllah Khair.',
      phoneNumber: '+91 8279-409447',
      email: 'itsseemu00786@gmail.com',
      officeHours: 'Monday – Saturday, 9:00 AM – 7:00 PM (IST)',
      eligibility: 'Boys, girls, children and adults',
      languages: ['English', 'Urdu', 'Arabic'],
      aboutSummary: 'Noor e Quraan Academy is an Islamic educational institution established in 2024 in Rampur, Uttar Pradesh, India. Under the guidance of Founder and Principal Seema Bi, the academy provides Quranic and Islamic education online and offline.',
      socialLinks: { whatsapp: 'https://wa.me/918279409447', youtube: '', instagram: '', facebook: '' },
    }));
    insSet.run('public_admissions_config', JSON.stringify({
      admissionsOpen: true,
      academicSession: '2026-2027',
      noticeText: 'Admissions are open for online and offline batches. Contact +91 8279-409447 for batch confirmation.',
    }));
    insSet.run('public_donation_settings', JSON.stringify({
      upiId: '',
      upiPayeeName: 'Noor e Quraan Academy',
      qrImageUrl: '',
      razorpayEnabled: false,
      note: 'Direct UPI QR donations remain pending verification until confirmed by academy administration.',
    }));
    insSet.run('public_gallery', JSON.stringify([
      { id: 'gal-1', category: 'campus', title: 'Academy Campus', caption: 'Bismillah Colony, Rampur Campus', imageUrl: 'assets/images/quran-hero-illustration.svg' },
      { id: 'gal-2', category: 'classes', title: 'Classroom Learning', caption: 'Structured Tajweed & Nazra learning', imageUrl: 'assets/images/quran-hero-illustration.svg' },
      { id: 'gal-3', category: 'online', title: 'Online Learning', caption: 'Interactive Google Meet live classes', imageUrl: 'assets/images/quran-hero-illustration.svg' },
      { id: 'gal-4', category: 'academics', title: 'Academic Session', caption: 'Guided Islamic studies for children and adults', imageUrl: 'assets/images/quran-hero-illustration.svg' },
      { id: 'gal-5', category: 'events', title: 'Academy Gathering', caption: 'Quranic recitation & character development', imageUrl: 'assets/images/quran-hero-illustration.svg' },
      { id: 'gal-6', category: 'campus', title: 'Learning Environment', caption: 'Disciplined and supportive Islamic atmosphere', imageUrl: 'assets/images/quran-hero-illustration.svg' },
    ]));
  }
  const cols = db.prepare("PRAGMA table_info('contact_messages')").all();
  if (!cols.some((c) => c.name === 'interested_course')) {
    db.exec('ALTER TABLE contact_messages ADD COLUMN interested_course TEXT');
  }
  const stuCols = db.prepare("PRAGMA table_info('students')").all();
  if (!stuCols.some((c) => c.name === 'id_card_status')) {
    db.exec("ALTER TABLE students ADD COLUMN id_card_status TEXT NOT NULL DEFAULT 'active'");
  }
  const testCols = db.prepare("PRAGMA table_info('tests')").all();
  if (!testCols.some((c) => c.name === 'exam_type')) {
    db.exec("ALTER TABLE tests ADD COLUMN exam_type TEXT NOT NULL DEFAULT 'mixed'");
    db.exec('ALTER TABLE tests ADD COLUMN duration_minutes INTEGER NOT NULL DEFAULT 30');
    db.exec('ALTER TABLE tests ADD COLUMN scheduled_time TEXT');
  }
  const hwSubCols = db.prepare("PRAGMA table_info('homework_submissions')").all();
  if (!hwSubCols.some((c) => c.name === 'marks')) {
    db.exec('ALTER TABLE homework_submissions ADD COLUMN marks REAL');
  }
  const certCols = db.prepare("PRAGMA table_info('certificates')").all();
  if (!certCols.some((c) => c.name === 'qr_token')) {
    db.exec('ALTER TABLE certificates ADD COLUMN qr_token TEXT');
    db.exec('ALTER TABLE certificates ADD COLUMN completion_date TEXT');
    db.exec("ALTER TABLE certificates ADD COLUMN head_signature_name TEXT DEFAULT 'Seema Bi'");
  }
  const fbCols = db.prepare("PRAGMA table_info('student_feedback')").all();
  if (!fbCols.some((c) => c.name === 'is_anonymous')) {
    db.exec('ALTER TABLE student_feedback ADD COLUMN is_anonymous INTEGER NOT NULL DEFAULT 0');
    db.exec('ALTER TABLE student_feedback ADD COLUMN teacher_id TEXT');
    db.exec('ALTER TABLE student_feedback ADD COLUMN course_id TEXT');
    db.exec('ALTER TABLE student_feedback ADD COLUMN batch_id TEXT');
  }
  const attmpCols = db.prepare("PRAGMA table_info('exam_attempts')").all();
  if (!attmpCols.some((c) => c.name === 'percentage')) {
    db.exec('ALTER TABLE exam_attempts ADD COLUMN percentage REAL NOT NULL DEFAULT 0');
    db.exec('ALTER TABLE exam_attempts ADD COLUMN passed INTEGER NOT NULL DEFAULT 0');
    db.exec('ALTER TABLE exam_attempts ADD COLUMN attachment_path TEXT');
    db.exec('ALTER TABLE exam_attempts ADD COLUMN attachment_name TEXT');
    db.exec('ALTER TABLE exam_attempts ADD COLUMN teacher_feedback TEXT');
    db.exec('ALTER TABLE exam_attempts ADD COLUMN started_at TEXT');
    db.exec('ALTER TABLE exam_attempts ADD COLUMN last_saved_at TEXT');
  }
  const schedCols = db.prepare("PRAGMA table_info('class_schedules')").all();
  if (!schedCols.some((c) => c.name === 'subject')) {
    db.exec('ALTER TABLE class_schedules ADD COLUMN subject TEXT');
    db.exec("ALTER TABLE class_schedules ADD COLUMN platform TEXT NOT NULL DEFAULT 'Google Meet'");
  }
  const progCols = db.prepare("PRAGMA table_info('student_progress')").all();
  if (!progCols.some((c) => c.name === 'is_completed')) {
    db.exec('ALTER TABLE student_progress ADD COLUMN is_completed INTEGER NOT NULL DEFAULT 0');
    db.exec('ALTER TABLE student_progress ADD COLUMN lesson_number INTEGER DEFAULT 1');
    db.exec('ALTER TABLE student_progress ADD COLUMN completed_at TEXT');
  }
  const courseCols = db.prepare("PRAGMA table_info('courses')").all();
  if (!courseCols.some((c) => c.name === 'total_lessons')) {
    db.exec('ALTER TABLE courses ADD COLUMN total_lessons INTEGER NOT NULL DEFAULT 10');
    db.exec('ALTER TABLE courses ADD COLUMN min_progress_for_cert INTEGER NOT NULL DEFAULT 100');
    db.exec('ALTER TABLE courses ADD COLUMN min_attendance_for_cert INTEGER NOT NULL DEFAULT 75');
  }
  const tchCols = db.prepare("PRAGMA table_info('teachers')").all();
  if (!tchCols.some((c) => c.name === 'experience_years')) {
    db.exec('ALTER TABLE teachers ADD COLUMN experience_years INTEGER DEFAULT 0');
    db.exec('ALTER TABLE teachers ADD COLUMN subjects TEXT');
    db.exec('ALTER TABLE teachers ADD COLUMN profile_photo_path TEXT');
  }
  db.prepare(`
    UPDATE website_settings
    SET value_json = json_set(value_json, '$.email', ?)
    WHERE key = 'public_academy_info' AND json_extract(value_json, '$.email') = ?
  `).run('itsseemu00786@gmail.com', 'contact@noorequraan.academy');
}

export function createSqliteAdapter() {
  return {
    driver: 'sqlite',

    async findAll(table, filters = {}, options = {}) {
      const db = getDb();
      const tbl = assertTable(table);
      const { sql: whereSql, params } = buildWhere(filters);
      let orderSql = '';
      if (options.orderBy) {
        const col = assertIdentifier(options.orderBy);
        orderSql = `ORDER BY ${col} ${options.ascending === false ? 'DESC' : 'ASC'}`;
      }
      let limitSql = '';
      if (Number.isInteger(options.limit) && options.limit > 0) {
        limitSql = `LIMIT ${options.limit}`;
        if (Number.isInteger(options.offset) && options.offset >= 0) {
          limitSql += ` OFFSET ${options.offset}`;
        }
      }
      const rows = db.prepare(`SELECT * FROM ${tbl} ${whereSql} ${orderSql} ${limitSql}`).all(...params);
      return rows.map(fromDbRow);
    },

    async findOne(table, filters = {}) {
      const rows = await this.findAll(table, filters, { limit: 1 });
      return rows[0] || null;
    },

    async count(table, filters = {}) {
      const db = getDb();
      const tbl = assertTable(table);
      const { sql: whereSql, params } = buildWhere(filters);
      return db.prepare(`SELECT COUNT(*) AS cnt FROM ${tbl} ${whereSql}`).get(...params).cnt;
    },

    async insert(table, record) {
      const db = getDb();
      const tbl = assertTable(table);
      const row = { ...record };
      if (!row.id && !['website_settings', 'id_sequences', 'auth_credentials', 'teacher_permissions'].includes(tbl)) {
        row.id = crypto.randomUUID();
      }
      const cols = Object.keys(row).map(assertIdentifier);
      const placeholders = cols.map(() => '?').join(', ');
      const values = cols.map((c) => toDbValue(c, row[c]));
      db.prepare(`INSERT INTO ${tbl} (${cols.join(', ')}) VALUES (${placeholders})`).run(...values);
      if (row.id) {
        return await this.findOne(tbl, { id: row.id });
      }
      if (tbl === 'website_settings') {
        return await this.findOne(tbl, { key: row.key });
      }
      return fromDbRow(row);
    },

    async upsert(table, record, conflictCol) {
      const db = getDb();
      const tbl = assertTable(table);
      const cCol = assertIdentifier(conflictCol);
      const row = { ...record };
      if (!row.id && !['website_settings', 'id_sequences', 'auth_credentials', 'teacher_permissions'].includes(tbl)) {
        row.id = crypto.randomUUID();
      }
      const cols = Object.keys(row).map(assertIdentifier);
      const placeholders = cols.map(() => '?').join(', ');
      const updates = cols.filter((c) => c !== cCol && c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ');
      const values = cols.map((c) => toDbValue(c, row[c]));
      db.prepare(`
        INSERT INTO ${tbl} (${cols.join(', ')}) VALUES (${placeholders})
        ON CONFLICT (${cCol}) DO UPDATE SET ${updates}
      `).run(...values);
      return await this.findOne(tbl, { [cCol]: row[cCol] });
    },

    async update(table, filters, patch) {
      const db = getDb();
      const tbl = assertTable(table);
      const patchEntries = Object.entries(patch).filter(([, v]) => v !== undefined);
      if (patchEntries.length === 0) return [];
      const setSql = patchEntries.map(([k]) => `${assertIdentifier(k)} = ?`).join(', ');
      const setVals = patchEntries.map(([k, v]) => toDbValue(k, v));
      const { sql: whereSql, params } = buildWhere(filters);
      const skipUpdatedAt = new Set([
        'website_settings', 'auth_credentials', 'password_reset_tokens', 'homework_submissions',
        'teacher_batch_assignments', 'notifications', 'user_roles', 'audit_logs',
        'user_sessions', 'login_activity', 'exam_questions', 'exam_attempts',
      ]);
      db.prepare(`UPDATE ${tbl} SET ${setSql}${!skipUpdatedAt.has(tbl) ? ", updated_at = datetime('now')" : ''} ${whereSql}`).run(...setVals, ...params);
      return await this.findAll(tbl, filters);
    },

    async remove(table, filters) {
      const db = getDb();
      const tbl = assertTable(table);
      const { sql: whereSql, params } = buildWhere(filters);
      if (!whereSql) throw new Error('Delete requires at least one filter');
      const res = db.prepare(`DELETE FROM ${tbl} ${whereSql}`).run(...params);
      return { deleted: res.changes };
    },

    async nextCode(prefix) {
      const db = getDb();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`
          INSERT INTO id_sequences (prefix, last_value, updated_at) VALUES (?, 1, datetime('now'))
          ON CONFLICT (prefix) DO UPDATE SET last_value = last_value + 1, updated_at = datetime('now')
        `).run(prefix);
        const row = db.prepare('SELECT last_value FROM id_sequences WHERE prefix = ?').get(prefix);
        db.exec('COMMIT');
        return `${prefix}-${String(row.last_value).padStart(4, '0')}`;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },

    async authCreateUser({ email, password, fullName, phone = null, whatsapp = null, role, mustChangePassword = true }) {
      const db = getDb();
      const normalizedEmail = String(email).trim().toLowerCase();
      const userId = crypto.randomUUID();
      const passHash = hashPassword(password);
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`
          INSERT INTO profiles (id, email, full_name, phone, whatsapp, is_active, must_change_password)
          VALUES (?, ?, ?, ?, ?, 1, ?)
        `).run(userId, normalizedEmail, fullName.trim(), phone, whatsapp, mustChangePassword ? 1 : 0);
        db.prepare(`INSERT INTO auth_credentials (user_id, password_hash) VALUES (?, ?)`).run(userId, passHash);
        db.prepare(`INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)`).run(crypto.randomUUID(), userId, role);
        db.exec('COMMIT');
        return { userId, email: normalizedEmail, role };
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },

    async authVerifyCredentials({ identifier, password, expectedRole = null }) {
      const db = getDb();
      const raw = String(identifier || '').trim();
      const upper = raw.toUpperCase();
      let profile = null;

      if (upper.startsWith('NQA-STU-')) {
        const stu = db.prepare('SELECT user_id FROM students WHERE UPPER(student_code) = ?').get(upper);
        if (stu?.user_id) profile = db.prepare('SELECT * FROM profiles WHERE id = ?').get(stu.user_id);
      } else if (upper.startsWith('NQA-TCH-')) {
        const tch = db.prepare('SELECT user_id FROM teachers WHERE UPPER(teacher_code) = ?').get(upper);
        if (tch?.user_id) profile = db.prepare('SELECT * FROM profiles WHERE id = ?').get(tch.user_id);
      } else {
        profile = db.prepare('SELECT * FROM profiles WHERE LOWER(email) = ?').get(raw.toLowerCase());
      }

      if (!profile) {
        return { ok: false, error: 'Invalid credentials.', code: 'INVALID_CREDENTIALS' };
      }
      if (!profile.is_active) {
        return { ok: false, error: 'This account has been deactivated by administration.', code: 'ACCOUNT_INACTIVE' };
      }

      const cred = db.prepare('SELECT * FROM auth_credentials WHERE user_id = ?').get(profile.id);
      if (!cred) {
        return { ok: false, error: 'Invalid credentials.', code: 'INVALID_CREDENTIALS' };
      }

      // Check account-level lockout
      if (cred.locked_until && new Date(cred.locked_until).getTime() > Date.now()) {
        return { ok: false, error: 'Too many failed login attempts. Please try again later.', code: 'RATE_LIMITED' };
      }

      if (!verifyPassword(password, cred.password_hash)) {
        const nextFails = (cred.failed_attempts || 0) + 1;
        const lockedUntil = nextFails >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
        db.prepare(`UPDATE auth_credentials SET failed_attempts = ?, locked_until = ?, updated_at = datetime('now') WHERE user_id = ?`).run(nextFails, lockedUntil, profile.id);
        return { ok: false, error: 'Invalid credentials.', code: 'INVALID_CREDENTIALS' };
      }

      const roleRow = db.prepare('SELECT role FROM user_roles WHERE user_id = ?').get(profile.id);
      const role = roleRow?.role;
      if (!role || (expectedRole && role !== expectedRole)) {
        return { ok: false, error: expectedRole ? `This account does not have ${expectedRole.replace('_', ' ')} access.` : 'Role not assigned.', code: 'ROLE_MISMATCH' };
      }

      db.prepare(`UPDATE auth_credentials SET failed_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE user_id = ?`).run(profile.id);
      db.prepare(`UPDATE profiles SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(profile.id);

      return {
        ok: true,
        user: fromDbRow(profile),
        role,
      };
    },

    async authSetPassword({ userId, newPassword, mustChangePassword = false }) {
      const db = getDb();
      const passHash = hashPassword(newPassword);
      db.prepare(`UPDATE auth_credentials SET password_hash = ?, failed_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE user_id = ?`).run(passHash, userId);
      db.prepare(`UPDATE profiles SET must_change_password = ?, updated_at = datetime('now') WHERE id = ?`).run(mustChangePassword ? 1 : 0, userId);
      return { ok: true };
    },

    async authCreateResetToken({ email }) {
      const db = getDb();
      const profile = db.prepare('SELECT * FROM profiles WHERE LOWER(email) = ?').get(String(email).trim().toLowerCase());
      if (!profile || !profile.is_active) return { found: false };
      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      db.prepare(`INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)`).run(crypto.randomUUID(), profile.id, tokenHash, expiresAt);
      return { found: true, user: fromDbRow(profile), rawToken, expiresAt };
    },

    async authConsumeResetToken({ token, newPassword }) {
      const db = getDb();
      const tokenHash = crypto.createHash('sha256').update(String(token || '')).digest('hex');
      const row = db.prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL').get(tokenHash);
      if (!row || new Date(row.expires_at).getTime() < Date.now()) {
        return { ok: false, error: 'Reset link is invalid or expired.' };
      }
      await this.authSetPassword({ userId: row.user_id, newPassword, mustChangePassword: false });
      db.prepare(`UPDATE password_reset_tokens SET used_at = datetime('now') WHERE id = ?`).run(row.id);
      return { ok: true, userId: row.user_id };
    },

    async approveAdmissionTx({ admissionId, batchId, reviewerId, reviewNotes, tempPassword }) {
      const db = getDb();
      const adm = db.prepare('SELECT * FROM admissions WHERE id = ?').get(admissionId);
      if (!adm) throw new Error('Admission application not found.');
      if (adm.status === 'Approved' || adm.approved_student_id) {
        throw new Error('This admission has already been approved.');
      }

      const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(adm.course_id);
      if (!course) throw new Error('Selected course not found.');

      const existingProfile = db.prepare('SELECT id FROM profiles WHERE LOWER(email) = ?').get(adm.email.toLowerCase());
      if (existingProfile) {
        throw new Error('A user account with this applicant email already exists.');
      }

      const userId = crypto.randomUUID();
      const studentId = crypto.randomUUID();
      const passHash = hashPassword(tempPassword);
      const studentCode = await this.nextCode('NQA-STU');
      const admInvCode = course.admission_fee > 0 ? await this.nextCode('NQA-INV') : null;
      const monInvCode = course.monthly_fee > 0 ? await this.nextCode('NQA-INV') : null;
      const dueDate = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
      const billingMonth = new Date().toISOString().slice(0, 7);

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`
          INSERT INTO profiles (id, email, full_name, phone, whatsapp, is_active, must_change_password)
          VALUES (?, ?, ?, ?, ?, 1, 1)
        `).run(userId, adm.email.toLowerCase(), adm.full_name, adm.phone, adm.whatsapp);
        db.prepare(`INSERT INTO auth_credentials (user_id, password_hash) VALUES (?, ?)`).run(userId, passHash);
        db.prepare(`INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, 'student')`).run(crypto.randomUUID(), userId);

        db.prepare(`
          INSERT INTO students (
            id, user_id, student_code, full_name, dob, gender, guardian_name,
            phone, whatsapp, email, address, city, state, country,
            course_id, batch_id, admission_date, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, date('now'), 'active')
        `).run(
          studentId, userId, studentCode, adm.full_name, adm.dob, adm.gender, adm.guardian_name,
          adm.phone, adm.whatsapp, adm.email.toLowerCase(), adm.address, adm.city, adm.state, adm.country || 'India',
          adm.course_id, batchId || null
        );

        if (batchId) {
          db.prepare(`
            INSERT INTO enrollments (id, student_id, batch_id, course_id, status)
            VALUES (?, ?, ?, ?, 'active')
          `).run(crypto.randomUUID(), studentId, batchId, adm.course_id);
        }

        if (admInvCode) {
          db.prepare(`
            INSERT INTO invoices (id, invoice_code, student_id, course_id, batch_id, fee_type, billing_month, base_amount, net_amount, paid_amount, due_date, status, created_by)
            VALUES (?, ?, ?, ?, ?, 'admission', ?, ?, ?, 0, ?, 'Pending', ?)
          `).run(crypto.randomUUID(), admInvCode, studentId, adm.course_id, batchId || null, billingMonth, course.admission_fee, course.admission_fee, dueDate, reviewerId);
        }
        if (monInvCode) {
          db.prepare(`
            INSERT INTO invoices (id, invoice_code, student_id, course_id, batch_id, fee_type, billing_month, base_amount, net_amount, paid_amount, due_date, status, created_by)
            VALUES (?, ?, ?, ?, ?, 'monthly', ?, ?, ?, 0, ?, 'Pending', ?)
          `).run(crypto.randomUUID(), monInvCode, studentId, adm.course_id, batchId || null, billingMonth, course.monthly_fee, course.monthly_fee, dueDate, reviewerId);
        }

        db.prepare(`
          UPDATE admissions
          SET status = 'Approved', reviewed_by = ?, reviewed_at = datetime('now'), review_notes = ?, approved_student_id = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(reviewerId, reviewNotes || null, studentId, admissionId);

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      return {
        studentId,
        userId,
        studentCode,
        admissionCode: adm.admission_code,
        email: adm.email.toLowerCase(),
        tempPassword,
      };
    },

    async storageSave({ folder, filename, buffer }) {
      const cfg = getConfig();
      const safeFolder = String(folder || 'general').replace(/[^a-zA-Z0-9/_-]/g, '');
      const storagePath = `${safeFolder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${filename}`;
      const absPath = path.resolve(cfg.uploadsDir, storagePath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, buffer);
      return { storagePath };
    },

    async storageGetSignedUrl({ storagePath, userId, expiresSec = 300 }) {
      const token = signDownloadToken(storagePath, userId, expiresSec);
      return { url: `/api/files?token=${encodeURIComponent(token)}` };
    },

    async storageReadLocal({ storagePath }) {
      const cfg = getConfig();
      const normalized = path.normalize(String(storagePath || '')).replace(/^(\.\.[/\\])+/, '');
      const absPath = path.resolve(cfg.uploadsDir, normalized);
      if (!absPath.startsWith(cfg.uploadsDir) || !fs.existsSync(absPath)) {
        return null;
      }
      return { buffer: fs.readFileSync(absPath), filename: path.basename(absPath) };
    },
  };
}
