export const SQLITE_SCHEMA_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS id_sequences (
  prefix TEXT PRIMARY KEY,
  last_value INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  whatsapp TEXT,
  avatar_url TEXT,
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'ur', 'ar')),
  is_active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS auth_credentials (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_roles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'teacher', 'student')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, role)
);

CREATE TABLE IF NOT EXISTS courses (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('quran', 'studies')),
  icon TEXT NOT NULL DEFAULT '📖',
  level TEXT NOT NULL DEFAULT 'All Levels',
  summary TEXT NOT NULL,
  description TEXT,
  duration TEXT NOT NULL DEFAULT 'To Be Announced',
  mode TEXT NOT NULL DEFAULT 'Online & Offline',
  total_lessons INTEGER NOT NULL DEFAULT 10,
  min_progress_for_cert INTEGER NOT NULL DEFAULT 100,
  min_attendance_for_cert INTEGER NOT NULL DEFAULT 75,
  admission_fee REAL NOT NULL DEFAULT 0 CHECK (admission_fee >= 0),
  monthly_fee REAL NOT NULL DEFAULT 0 CHECK (monthly_fee >= 0),
  additional_fee REAL NOT NULL DEFAULT 0 CHECK (additional_fee >= 0),
  fee_display_mode TEXT NOT NULL DEFAULT 'contact' CHECK (fee_display_mode IN ('contact', 'published')),
  is_published INTEGER NOT NULL DEFAULT 1,
  is_archived INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS teachers (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE REFERENCES profiles(id) ON DELETE SET NULL,
  teacher_code TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role_title TEXT NOT NULL DEFAULT 'Quran & Islamic Studies Teacher',
  initials TEXT NOT NULL DEFAULT 'NQ',
  phone TEXT,
  whatsapp TEXT,
  email TEXT UNIQUE,
  qualification TEXT,
  experience_years INTEGER DEFAULT 0,
  subjects TEXT,
  bio TEXT,
  profile_photo_path TEXT,
  is_head INTEGER NOT NULL DEFAULT 0,
  is_public INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  batch_code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  teacher_id TEXT REFERENCES teachers(id) ON DELETE SET NULL,
  class_days TEXT NOT NULL DEFAULT 'Mon-Fri',
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  max_capacity INTEGER NOT NULL DEFAULT 25 CHECK (max_capacity >= 1 AND max_capacity <= 100),
  meet_link TEXT,
  start_date TEXT,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'upcoming', 'completed', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE REFERENCES profiles(id) ON DELETE SET NULL,
  student_code TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  dob TEXT,
  gender TEXT CHECK (gender IN ('Male', 'Female')),
  guardian_name TEXT,
  phone TEXT NOT NULL,
  whatsapp TEXT,
  email TEXT UNIQUE,
  address TEXT,
  city TEXT,
  state TEXT,
  country TEXT DEFAULT 'India',
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
  admission_date TEXT NOT NULL DEFAULT (date('now')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  fee_discount REAL NOT NULL DEFAULT 0 CHECK (fee_discount >= 0),
  scholarship_amount REAL NOT NULL DEFAULT 0 CHECK (scholarship_amount >= 0),
  custom_monthly_fee REAL CHECK (custom_monthly_fee IS NULL OR custom_monthly_fee >= 0),
  id_card_status TEXT NOT NULL DEFAULT 'active' CHECK (id_card_status IN ('active', 'suspended', 'pending')),
  profile_photo_path TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS enrollments (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  enrolled_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'transferred', 'completed', 'dropped')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_enrollments_active_unique
  ON enrollments(student_id, batch_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS teacher_batch_assignments (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  is_primary INTEGER NOT NULL DEFAULT 1,
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (teacher_id, batch_id)
);

CREATE TABLE IF NOT EXISTS admissions (
  id TEXT PRIMARY KEY,
  admission_code TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  dob TEXT,
  gender TEXT CHECK (gender IN ('Male', 'Female')),
  guardian_name TEXT,
  phone TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  email TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT,
  state TEXT,
  country TEXT DEFAULT 'India',
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  preferred_mode TEXT NOT NULL DEFAULT 'Online',
  preferred_timing TEXT NOT NULL,
  previous_education TEXT,
  message TEXT,
  privacy_consent INTEGER NOT NULL CHECK (privacy_consent = 1),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Under Review', 'Approved', 'Rejected')),
  reviewed_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  review_notes TEXT,
  approved_student_id TEXT UNIQUE REFERENCES students(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS class_schedules (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subject TEXT,
  day_of_week TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  platform TEXT NOT NULL DEFAULT 'Google Meet',
  meet_link TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS class_sessions (
  id TEXT PRIMARY KEY,
  schedule_id TEXT REFERENCES class_schedules(id) ON DELETE SET NULL,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  session_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  meet_link TEXT,
  status TEXT NOT NULL DEFAULT 'Upcoming' CHECK (status IN ('Upcoming', 'Scheduled Time', 'Completed', 'Cancelled')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  class_session_id TEXT REFERENCES class_sessions(id) ON DELETE SET NULL,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  attendance_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Present', 'Absent', 'Late', 'Excused')),
  remarks TEXT,
  marked_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (batch_id, student_id, attendance_date)
);

CREATE TABLE IF NOT EXISTS homework (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  due_date TEXT NOT NULL,
  attachment_path TEXT,
  attachment_name TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Closed', 'Archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS homework_submissions (
  id TEXT PRIMARY KEY,
  homework_id TEXT NOT NULL REFERENCES homework(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  submission_text TEXT,
  attachment_path TEXT,
  attachment_name TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Assigned', 'Pending', 'Submitted', 'Late', 'Late Submission', 'Under Review', 'Reviewed', 'Graded', 'Resubmission Requested', 'Resubmission Required')),
  feedback TEXT,
  grade TEXT,
  marks REAL,
  reviewed_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  UNIQUE (homework_id, student_id)
);

CREATE TABLE IF NOT EXISTS tests (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  test_date TEXT NOT NULL,
  scheduled_time TEXT,
  start_at TEXT,
  end_at TEXT,
  exam_type TEXT NOT NULL DEFAULT 'mixed' CHECK (exam_type IN ('mcq', 'written', 'mixed')),
  duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK (duration_minutes > 0),
  max_marks REAL NOT NULL CHECK (max_marks > 0),
  pass_marks REAL NOT NULL DEFAULT 0 CHECK (pass_marks >= 0),
  status TEXT NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled', 'Completed', 'Published')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS test_results (
  id TEXT PRIMARY KEY,
  test_id TEXT NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  obtained_marks REAL NOT NULL CHECK (obtained_marks >= 0),
  remarks TEXT,
  entered_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (test_id, student_id)
);

CREATE TABLE IF NOT EXISTS student_progress (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
  lesson_title TEXT NOT NULL,
  lesson_number INTEGER DEFAULT 1,
  completion_percentage INTEGER NOT NULL DEFAULT 0 CHECK (completion_percentage BETWEEN 0 AND 100),
  is_completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  remarks TEXT,
  updated_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS study_materials (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  batch_id TEXT REFERENCES batches(id) ON DELETE CASCADE,
  teacher_id TEXT REFERENCES teachers(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  material_type TEXT NOT NULL DEFAULT 'PDF' CHECK (material_type IN ('PDF', 'Document', 'Audio', 'Video', 'Link')),
  file_path TEXT,
  external_url TEXT,
  is_published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS class_recordings (
  id TEXT PRIMARY KEY,
  class_session_id TEXT REFERENCES class_sessions(id) ON DELETE SET NULL,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  teacher_id TEXT REFERENCES teachers(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  recording_url TEXT,
  file_path TEXT,
  recorded_date TEXT NOT NULL DEFAULT (date('now')),
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fee_structures (
  id TEXT PRIMARY KEY,
  course_id TEXT UNIQUE NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  admission_fee REAL NOT NULL DEFAULT 0 CHECK (admission_fee >= 0),
  monthly_fee REAL NOT NULL DEFAULT 0 CHECK (monthly_fee >= 0),
  additional_fee REAL NOT NULL DEFAULT 0 CHECK (additional_fee >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  effective_from TEXT NOT NULL DEFAULT (date('now')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  invoice_code TEXT UNIQUE NOT NULL,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
  fee_type TEXT NOT NULL CHECK (fee_type IN ('admission', 'monthly', 'additional', 'custom')),
  billing_month TEXT,
  base_amount REAL NOT NULL CHECK (base_amount >= 0),
  discount_amount REAL NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  scholarship_amount REAL NOT NULL DEFAULT 0 CHECK (scholarship_amount >= 0),
  net_amount REAL NOT NULL CHECK (net_amount >= 0),
  paid_amount REAL NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Paid', 'Pending', 'Partially Paid', 'Overdue')),
  notes TEXT,
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  receipt_code TEXT UNIQUE NOT NULL,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  amount REAL NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  payment_method TEXT NOT NULL CHECK (payment_method IN ('razorpay', 'upi', 'cash', 'bank_transfer', 'offline')),
  gateway_order_id TEXT UNIQUE,
  gateway_payment_id TEXT UNIQUE,
  gateway_signature TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'failed', 'refunded')),
  verified_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  verified_at TEXT,
  failure_reason TEXT,
  refund_status TEXT CHECK (refund_status IS NULL OR refund_status IN ('none', 'requested', 'processed')),
  metadata_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS donations (
  id TEXT PRIMARY KEY,
  donation_code TEXT UNIQUE NOT NULL,
  receipt_code TEXT UNIQUE,
  donor_name TEXT,
  donor_phone TEXT,
  donor_email TEXT,
  purpose TEXT NOT NULL DEFAULT 'general',
  amount REAL NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  payment_method TEXT NOT NULL CHECK (payment_method IN ('razorpay', 'upi_qr', 'offline')),
  gateway_order_id TEXT UNIQUE,
  gateway_payment_id TEXT UNIQUE,
  upi_reference TEXT,
  status TEXT NOT NULL DEFAULT 'pending_verification' CHECK (status IN ('pending_verification', 'verified', 'failed', 'refunded')),
  verified_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  verified_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('General', 'Holiday', 'Admission', 'Class Update', 'Examination', 'Homework', 'Fee Reminder', 'Important Notice')),
  target_scope TEXT NOT NULL CHECK (target_scope IN ('all_students', 'all_teachers', 'all_users', 'course', 'batch', 'student', 'public')),
  target_course_id TEXT REFERENCES courses(id) ON DELETE CASCADE,
  target_batch_id TEXT REFERENCES batches(id) ON DELETE CASCADE,
  target_student_id TEXT REFERENCES students(id) ON DELETE CASCADE,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'high', 'urgent')),
  publish_date TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT,
  is_published INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  link_url TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  interested_course TEXT,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'Read', 'Replied', 'Archived')),
  ip_hash TEXT,
  admin_notes TEXT,
  replied_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  replied_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS website_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details_json TEXT DEFAULT '{}',
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'teacher', 'student')),
  remember_me INTEGER NOT NULL DEFAULT 0,
  ip_hash TEXT,
  user_agent TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS login_activity (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  identifier TEXT NOT NULL,
  role TEXT,
  success INTEGER NOT NULL,
  failure_reason TEXT,
  ip_hash TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS teacher_permissions (
  teacher_id TEXT PRIMARY KEY REFERENCES teachers(id) ON DELETE CASCADE,
  can_edit_attendance INTEGER NOT NULL DEFAULT 1,
  can_delete_own_homework INTEGER NOT NULL DEFAULT 1,
  can_publish_exam_results INTEGER NOT NULL DEFAULT 1,
  can_manage_class_links INTEGER NOT NULL DEFAULT 1,
  can_approve_admissions INTEGER NOT NULL DEFAULT 0,
  can_issue_certificates INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS exam_questions (
  id TEXT PRIMARY KEY,
  test_id TEXT NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL,
  question_type TEXT NOT NULL CHECK (question_type IN ('mcq', 'true_false', 'short_answer', 'long_written', 'written', 'file_submission')),
  options_json TEXT DEFAULT '[]',
  correct_option TEXT,
  marks REAL NOT NULL DEFAULT 1 CHECK (marks > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS exam_attempts (
  id TEXT PRIMARY KEY,
  test_id TEXT NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  answers_json TEXT NOT NULL DEFAULT '{}',
  auto_score REAL NOT NULL DEFAULT 0,
  manual_score REAL NOT NULL DEFAULT 0,
  total_score REAL NOT NULL DEFAULT 0,
  percentage REAL NOT NULL DEFAULT 0,
  passed INTEGER NOT NULL DEFAULT 0,
  attachment_path TEXT,
  attachment_name TEXT,
  teacher_feedback TEXT,
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('In Progress', 'Submitted', 'Evaluated')),
  started_at TEXT DEFAULT (datetime('now')),
  last_saved_at TEXT DEFAULT (datetime('now')),
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  evaluated_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  evaluated_at TEXT,
  UNIQUE (test_id, student_id)
);

CREATE TABLE IF NOT EXISTS digital_id_cards (
  id TEXT PRIMARY KEY,
  card_code TEXT UNIQUE NOT NULL,
  student_id TEXT UNIQUE NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
  academic_year TEXT NOT NULL DEFAULT '2026-2027',
  qr_token TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'revoked')),
  issued_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  issued_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS certificates (
  id TEXT PRIMARY KEY,
  certificate_code TEXT UNIQUE NOT NULL,
  qr_token TEXT UNIQUE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  remarks TEXT,
  completion_date TEXT,
  head_signature_name TEXT DEFAULT 'Seema Bi',
  issued_date TEXT NOT NULL DEFAULT (date('now')),
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'revoked')),
  issued_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cert_unique_issued
  ON certificates(student_id, course_id) WHERE status = 'issued';

CREATE TABLE IF NOT EXISTS student_feedback (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  teacher_id TEXT REFERENCES teachers(id) ON DELETE SET NULL,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
  category TEXT NOT NULL DEFAULT 'General',
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  rating INTEGER CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5)),
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'Reviewed', 'Resolved')),
  admin_response TEXT,
  responded_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Server-side capacity trigger
CREATE TRIGGER IF NOT EXISTS trg_sqlite_batch_capacity_ins
BEFORE INSERT ON enrollments
WHEN NEW.status = 'active'
BEGIN
  SELECT RAISE(ABORT, 'Batch capacity exceeded')
  WHERE (
    SELECT COUNT(*) FROM enrollments WHERE batch_id = NEW.batch_id AND status = 'active'
  ) >= (SELECT max_capacity FROM batches WHERE id = NEW.batch_id);
END;

CREATE TRIGGER IF NOT EXISTS trg_sqlite_batch_capacity_upd
BEFORE UPDATE OF batch_id, status ON enrollments
WHEN NEW.status = 'active'
BEGIN
  SELECT RAISE(ABORT, 'Batch capacity exceeded')
  WHERE (
    SELECT COUNT(*) FROM enrollments WHERE batch_id = NEW.batch_id AND status = 'active' AND id != NEW.id
  ) >= (SELECT max_capacity FROM batches WHERE id = NEW.batch_id);
END;

-- Server-side test marks <= max_marks trigger
CREATE TRIGGER IF NOT EXISTS trg_sqlite_test_marks_ins
BEFORE INSERT ON test_results
BEGIN
  SELECT RAISE(ABORT, 'Obtained marks cannot exceed max marks')
  WHERE NEW.obtained_marks > (SELECT max_marks FROM tests WHERE id = NEW.test_id);
END;

CREATE TRIGGER IF NOT EXISTS trg_sqlite_test_marks_upd
BEFORE UPDATE OF obtained_marks, test_id ON test_results
BEGIN
  SELECT RAISE(ABORT, 'Obtained marks cannot exceed max marks')
  WHERE NEW.obtained_marks > (SELECT max_marks FROM tests WHERE id = NEW.test_id);
END;
`;
