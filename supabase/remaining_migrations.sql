-- ============================================================================
-- Noor e Quraan Academy LMS — Combined Migrations 003 through 008
-- Prerequisite: Migrations 001 (29 tables) and 002 (hardened RLS) already applied.
-- Wrapped in a single atomic transaction (BEGIN ... COMMIT).
-- Non-destructive: preserves all existing data and security policies.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- MIGRATION 003: Functions & Triggers (Hardened & Course/Batch Validated)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'profiles','courses','teachers','batches','students','enrollments',
    'admissions','class_schedules','class_sessions','attendance','homework',
    'tests','test_results','student_progress','study_materials',
    'class_recordings','fee_structures','invoices','payments','donations',
    'announcements','contact_messages'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_%I ON public.%I', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_touch_%I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at()', tbl, tbl);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.next_academy_code(p_prefix TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prefix TEXT := UPPER(BTRIM(COALESCE(p_prefix, '')));
  v_next INTEGER;
BEGIN
  IF v_prefix = '' OR v_prefix !~ '^[A-Z0-9-]+$' THEN
    RAISE EXCEPTION 'Invalid sequence prefix: %', COALESCE(p_prefix, '<null>');
  END IF;

  INSERT INTO public.id_sequences(prefix, last_value)
  VALUES (v_prefix, 1)
  ON CONFLICT (prefix) DO UPDATE
    SET last_value = public.id_sequences.last_value + 1,
        updated_at = NOW()
  RETURNING last_value INTO v_next;

  RETURN v_prefix || '-' || LPAD(v_next::TEXT, 4, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_batch_capacity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_max INTEGER;
  v_count INTEGER;
  v_batch_course_id UUID;
BEGIN
  IF NEW.status <> 'active' THEN
    RETURN NEW;
  END IF;

  SELECT max_capacity, course_id INTO v_max, v_batch_course_id
  FROM public.batches
  WHERE id = NEW.batch_id
  FOR UPDATE;

  IF v_max IS NULL THEN
    RAISE EXCEPTION 'Target batch does not exist';
  END IF;

  IF v_batch_course_id IS DISTINCT FROM NEW.course_id THEN
    RAISE EXCEPTION 'Enrollment course (%) does not match batch course (%)', NEW.course_id, v_batch_course_id;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM public.enrollments
  WHERE batch_id = NEW.batch_id
    AND status = 'active'
    AND id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);

  IF v_count >= v_max THEN
    RAISE EXCEPTION 'Batch capacity exceeded (% / % students)', v_count, v_max;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_batch_capacity ON public.enrollments;
CREATE TRIGGER trg_enforce_batch_capacity
  BEFORE INSERT OR UPDATE OF batch_id, course_id, status ON public.enrollments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_batch_capacity();

CREATE OR REPLACE FUNCTION public.validate_test_marks()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_max NUMERIC(6, 2);
BEGIN
  SELECT max_marks INTO v_max FROM public.tests WHERE id = NEW.test_id;
  IF v_max IS NULL THEN
    RAISE EXCEPTION 'Test not found';
  END IF;
  IF NEW.obtained_marks < 0 OR NEW.obtained_marks > v_max THEN
    RAISE EXCEPTION 'Obtained marks (%) must be between 0 and max marks (%)', NEW.obtained_marks, v_max;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_test_marks ON public.test_results;
CREATE TRIGGER trg_validate_test_marks
  BEFORE INSERT OR UPDATE ON public.test_results
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_test_marks();

CREATE OR REPLACE FUNCTION public.approve_admission_tx(
  p_admission_id UUID,
  p_user_id UUID,
  p_batch_id UUID,
  p_reviewer_id UUID,
  p_review_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_adm public.admissions%ROWTYPE;
  v_course public.courses%ROWTYPE;
  v_batch public.batches%ROWTYPE;
  v_student_id UUID;
  v_student_code TEXT;
  v_inv_adm_code TEXT;
  v_inv_mon_code TEXT;
  v_due_date DATE := (CURRENT_DATE + INTERVAL '10 days')::DATE;
BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '') NOT IN ('', 'service_role')
     AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Unauthorized admission approval call' USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated user ID is required for admission approval';
  END IF;

  SELECT * INTO v_adm FROM public.admissions WHERE id = p_admission_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admission application not found';
  END IF;

  IF v_adm.status = 'Approved' OR v_adm.approved_student_id IS NOT NULL THEN
    RAISE EXCEPTION 'Admission has already been approved';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = v_adm.course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admitted course does not exist';
  END IF;

  IF p_batch_id IS NOT NULL THEN
    SELECT * INTO v_batch FROM public.batches WHERE id = p_batch_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Assigned batch does not exist';
    END IF;
    IF v_batch.course_id IS DISTINCT FROM v_adm.course_id THEN
      RAISE EXCEPTION 'Assigned batch (%) does not belong to admitted course (%)', p_batch_id, v_adm.course_id;
    END IF;
    IF v_batch.status NOT IN ('active', 'upcoming') THEN
      RAISE EXCEPTION 'Assigned batch status (%) is not open for enrollment', v_batch.status;
    END IF;
  END IF;

  v_student_code := public.next_academy_code('NQA-STU');

  INSERT INTO public.students (
    user_id, student_code, full_name, dob, gender, guardian_name,
    phone, whatsapp, email, address, city, state, country,
    course_id, batch_id, admission_date, status
  ) VALUES (
    p_user_id, v_student_code, v_adm.full_name, v_adm.dob, v_adm.gender, v_adm.guardian_name,
    v_adm.phone, v_adm.whatsapp, LOWER(BTRIM(v_adm.email)), v_adm.address, v_adm.city, v_adm.state, v_adm.country,
    v_adm.course_id, p_batch_id, CURRENT_DATE, 'active'
  ) RETURNING id INTO v_student_id;

  IF p_batch_id IS NOT NULL THEN
    INSERT INTO public.enrollments (student_id, batch_id, course_id, status)
    VALUES (v_student_id, p_batch_id, v_adm.course_id, 'active');
  END IF;

  IF v_course.admission_fee > 0 THEN
    v_inv_adm_code := public.next_academy_code('NQA-INV');
    INSERT INTO public.invoices (
      invoice_code, student_id, course_id, batch_id, fee_type, billing_month,
      base_amount, net_amount, paid_amount, due_date, status, created_by
    ) VALUES (
      v_inv_adm_code, v_student_id, v_adm.course_id, p_batch_id, 'admission', TO_CHAR(CURRENT_DATE, 'YYYY-MM'),
      v_course.admission_fee, v_course.admission_fee, 0, v_due_date, 'Pending', p_reviewer_id
    );
  END IF;

  IF v_course.monthly_fee > 0 THEN
    v_inv_mon_code := public.next_academy_code('NQA-INV');
    INSERT INTO public.invoices (
      invoice_code, student_id, course_id, batch_id, fee_type, billing_month,
      base_amount, net_amount, paid_amount, due_date, status, created_by
    ) VALUES (
      v_inv_mon_code, v_student_id, v_adm.course_id, p_batch_id, 'monthly', TO_CHAR(CURRENT_DATE, 'YYYY-MM'),
      v_course.monthly_fee, v_course.monthly_fee, 0, v_due_date, 'Pending', p_reviewer_id
    );
  END IF;

  UPDATE public.admissions
  SET status = 'Approved',
      reviewed_by = p_reviewer_id,
      reviewed_at = NOW(),
      review_notes = p_review_notes,
      approved_student_id = v_student_id
  WHERE id = p_admission_id;

  RETURN jsonb_build_object(
    'student_id', v_student_id,
    'student_code', v_student_code,
    'admission_code', v_adm.admission_code
  );
END;
$$;

REVOKE ALL ON FUNCTION public.touch_updated_at() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_batch_capacity() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.validate_test_marks() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.next_academy_code(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.approve_admission_tx(UUID, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.next_academy_code(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.approve_admission_tx(UUID, UUID, UUID, UUID, TEXT) TO service_role;

-- ----------------------------------------------------------------------------
-- MIGRATION 004: Core Academy Seed (9 Courses, Fee Structures, Website Settings)
-- ----------------------------------------------------------------------------

INSERT INTO public.courses (slug, name, category, icon, level, summary, description, duration, mode, admission_fee, monthly_fee, fee_display_mode, is_published, sort_order) VALUES
  ('noorani-qaida', 'Noorani Qaida', 'quran', 'ا', 'Beginner', 'Build a clear foundation in Arabic letters, pronunciation, joining, and basic Quranic reading.', 'Structured alphabet recognition, Makharij foundations, Harakaat, Tanween, Madd, and fluent word joining for children and adult beginners.', '3–6 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 1),
  ('nazra-quran', 'Nazra Quran', 'quran', 'ق', 'Beginner to Intermediate', 'Develop fluent, accurate recitation of the Holy Quran with guided reading practice.', 'Complete guided reading of the Holy Quran from Juz 1 to Juz 30 with daily fluency checks and tajweed application.', '12–18 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 2),
  ('hifz-ul-quran', 'Hifz-ul-Quran', 'quran', 'ح', 'Guided Program', 'Structured memorization of the Holy Quran with revision and retention support.', 'Daily Sabaq, Sabqi, and Manzil revision system under experienced Huffaz and Aalimaat supervision.', '2–4 Years', 'Online & Offline', 0, 0, 'contact', TRUE, 3),
  ('tajweed', 'Tajweed', 'quran', 'ت', 'All Levels', 'Learn pronunciation rules and improve Quran recitation with correct articulation.', 'In-depth study of Makharij, Sifaat, Noon & Meem Sakinah, Idgham, Ikhfa, and Madd rules with live recitation correction.', '6 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 4),
  ('tafseer-ul-quran', 'Tafseer-ul-Quran', 'studies', 'ف', 'Intermediate', 'Study selected meanings and contextual understanding of Quranic passages.', 'Word-by-word translation, classical commentary insights, and practical life lessons from the Holy Quran.', '12 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 5),
  ('aalima-course', 'Aalima Course', 'studies', 'ع', 'Advanced', 'A structured program of Islamic knowledge for students seeking advanced study.', 'Comprehensive Islamic scholarship track covering Arabic grammar (Nahw & Sarf), Fiqh, Usool, Hadith, and Tafseer.', 'Multi-Year Program', 'Online & Offline', 0, 0, 'contact', TRUE, 6),
  ('muballigha-course', 'Muballigha Course', 'studies', 'م', 'Advanced', 'Islamic learning and presentation guidance for women and girls.', 'Practical Dawah methodology, Islamic etiquette, public speaking, and community guidance for women and girls.', '1 Year', 'Online & Offline', 0, 0, 'contact', TRUE, 7),
  ('40-hadith-course', '40 Hadith Course', 'studies', '٤٠', 'Intermediate', 'Study selected foundational Hadith with meanings and practical guidance.', 'Memorization, chain overview, commentary, and daily moral implementation of 40 foundational Prophetic narrations.', '3 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 8),
  ('deeniyat-islamic-studies', 'Deeniyat and Islamic Studies', 'studies', 'د', 'Beginner', 'Foundational knowledge of faith, worship, character, and daily Islamic practice.', 'Aqeedah, Salah, Wudu, daily Duas, Seerah, and Islamic manners designed for children, boys, girls, and adults.', '6–12 Months', 'Online & Offline', 0, 0, 'contact', TRUE, 9)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.fee_structures (course_id, admission_fee, monthly_fee, additional_fee, currency, is_active)
SELECT id, admission_fee, monthly_fee, additional_fee, 'INR', TRUE
FROM public.courses
ON CONFLICT (course_id) DO NOTHING;

INSERT INTO public.website_settings (key, value_json) VALUES
  ('public_academy_info', '{
    "academyName": "Noor e Quraan Academy",
    "tagline": "Enlightening Hearts Through Quranic Education",
    "established": 2024,
    "principalName": "Seema Bi",
    "principalRole": "Founder & Principal",
    "address": "Bismillah Colony, Near Metro Hospital, Rampur, Uttar Pradesh, India.",
    "whatsappNumber": "+91 8279-409447",
    "whatsappLink": "https://wa.me/918279409447",
    "whatsappDefaultMessage": "Assalamu Alaikum! I would like to know more about Noor e Quraan Academy, available courses and the admission process. Please guide me. JazakAllah Khair.",
    "phoneNumber": "+91 8279-409447",
    "email": "itsseemu00786@gmail.com",
    "officeHours": "Monday – Saturday, 9:00 AM – 7:00 PM (IST)",
    "eligibility": "Boys, girls, children and adults",
    "languages": ["English", "Urdu", "Arabic"],
    "aboutSummary": "Noor e Quraan Academy is an Islamic educational institution established in 2024 in Rampur, Uttar Pradesh, India. Under the guidance of Founder and Principal Seema Bi, the academy offers structured online and offline Quranic and Islamic education.",
    "socialLinks": {
      "whatsapp": "https://wa.me/918279409447",
      "youtube": "",
      "instagram": "",
      "facebook": ""
    }
  }'::jsonb),
  ('public_admissions_config', '{
    "admissionsOpen": true,
    "academicSession": "2026-2027",
    "noticeText": "Admissions are open for online and offline batches. Timings are confirmed with academy administration."
  }'::jsonb),
  ('public_donation_settings', '{
    "upiId": "",
    "upiPayeeName": "Noor e Quraan Academy",
    "qrImageUrl": "",
    "razorpayEnabled": false,
    "note": "Direct UPI QR donations are marked pending verification until confirmed by academy administration."
  }'::jsonb),
  ('public_gallery', '[
    {"id":"gal-1","category":"campus","title":"Academy Campus","caption":"Bismillah Colony, Rampur Campus","imageUrl":"assets/images/quran-hero-illustration.svg"},
    {"id":"gal-2","category":"classes","title":"Classroom Learning","caption":"Structured Tajweed & Nazra learning","imageUrl":"assets/images/quran-hero-illustration.svg"},
    {"id":"gal-3","category":"online","title":"Online Learning","caption":"Interactive Google Meet live classes","imageUrl":"assets/images/quran-hero-illustration.svg"},
    {"id":"gal-4","category":"academics","title":"Academic Session","caption":"Guided Islamic studies for children and adults","imageUrl":"assets/images/quran-hero-illustration.svg"},
    {"id":"gal-5","category":"events","title":"Academy Gathering","caption":"Quranic recitation & character development","imageUrl":"assets/images/quran-hero-illustration.svg"},
    {"id":"gal-6","category":"campus","title":"Learning Environment","caption":"Disciplined and supportive Islamic atmosphere","imageUrl":"assets/images/quran-hero-illustration.svg"}
  ]'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- MIGRATION 005: Official Academy Email Sync
-- ----------------------------------------------------------------------------

UPDATE public.website_settings
SET value_json = jsonb_set(value_json, '{email}', to_jsonb('itsseemu00786@gmail.com'::text))
WHERE key = 'public_academy_info'
  AND value_json->>'email' = 'contact@noorequraan.academy';

-- ----------------------------------------------------------------------------
-- MIGRATION 006: Contact Upgrades
-- ----------------------------------------------------------------------------

ALTER TABLE public.contact_messages
  ADD COLUMN IF NOT EXISTS interested_course TEXT;

UPDATE public.website_settings
SET value_json = value_json
  || jsonb_build_object(
    'phoneNumber', '+91 8279-409447',
    'whatsappNumber', '+91 8279-409447',
    'whatsappLink', 'https://wa.me/918279409447',
    'whatsappDefaultMessage', 'Assalamu Alaikum! I would like to know more about Noor e Quraan Academy, available courses and the admission process. Please guide me. JazakAllah Khair.',
    'email', 'itsseemu00786@gmail.com',
    'address', 'Bismillah Colony, Near Metro Hospital, Rampur, Uttar Pradesh, India.',
    'officeHours', 'Monday – Saturday, 9:00 AM – 7:00 PM (IST)'
  )
WHERE key = 'public_academy_info';

-- ----------------------------------------------------------------------------
-- MIGRATION 007: Advanced Auth Sessions, Permissions, Exams, Certificates & Feedback
-- ----------------------------------------------------------------------------

INSERT INTO public.id_sequences (prefix, last_value) VALUES ('NQA-CERT', 0)
ON CONFLICT (prefix) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'teacher', 'student')),
  remember_me BOOLEAN NOT NULL DEFAULT FALSE,
  ip_hash TEXT,
  user_agent TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON public.user_sessions(user_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS public.login_activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  identifier TEXT NOT NULL,
  role TEXT,
  success BOOLEAN NOT NULL,
  failure_reason TEXT,
  ip_hash TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_login_activity_user ON public.login_activity(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.teacher_permissions (
  teacher_id UUID PRIMARY KEY REFERENCES public.teachers(id) ON DELETE CASCADE,
  can_edit_attendance BOOLEAN NOT NULL DEFAULT TRUE,
  can_delete_own_homework BOOLEAN NOT NULL DEFAULT TRUE,
  can_publish_exam_results BOOLEAN NOT NULL DEFAULT TRUE,
  can_manage_class_links BOOLEAN NOT NULL DEFAULT TRUE,
  can_approve_admissions BOOLEAN NOT NULL DEFAULT FALSE,
  can_issue_certificates BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.homework_submissions DROP CONSTRAINT IF EXISTS homework_submissions_status_check;
ALTER TABLE public.homework_submissions
  ADD CONSTRAINT homework_submissions_status_check
  CHECK (status IN ('Submitted', 'Reviewed', 'Late', 'Resubmission Requested'));

ALTER TABLE public.homework_submissions ADD COLUMN IF NOT EXISTS marks NUMERIC(6, 2);

ALTER TABLE public.tests ADD COLUMN IF NOT EXISTS exam_type TEXT NOT NULL DEFAULT 'mixed' CHECK (exam_type IN ('mcq', 'written', 'mixed'));
ALTER TABLE public.tests ADD COLUMN IF NOT EXISTS duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK (duration_minutes > 0);
ALTER TABLE public.tests ADD COLUMN IF NOT EXISTS scheduled_time TEXT;

CREATE TABLE IF NOT EXISTS public.exam_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id UUID NOT NULL REFERENCES public.tests(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL,
  question_type TEXT NOT NULL CHECK (question_type IN ('mcq', 'written')),
  options_json JSONB DEFAULT '[]'::jsonb,
  correct_option TEXT,
  marks NUMERIC(6, 2) NOT NULL DEFAULT 1 CHECK (marks > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.exam_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id UUID NOT NULL REFERENCES public.tests(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  answers_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  auto_score NUMERIC(6, 2) NOT NULL DEFAULT 0,
  manual_score NUMERIC(6, 2) NOT NULL DEFAULT 0,
  total_score NUMERIC(6, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('In Progress', 'Submitted', 'Evaluated')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  evaluated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  evaluated_at TIMESTAMPTZ,
  UNIQUE (test_id, student_id)
);

ALTER TABLE public.students ADD COLUMN IF NOT EXISTS id_card_status TEXT NOT NULL DEFAULT 'active' CHECK (id_card_status IN ('active', 'suspended', 'pending'));

CREATE TABLE IF NOT EXISTS public.certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_code TEXT UNIQUE NOT NULL,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  course_id UUID REFERENCES public.courses(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  remarks TEXT,
  issued_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'revoked')),
  issued_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.student_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'General',
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  rating INTEGER CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5)),
  status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'Reviewed', 'Resolved')),
  admin_response TEXT,
  responded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- MIGRATION 008: Advanced LMS Modules (ID Cards, QR, 5-Type Exams, Progress, Feedback)
-- ----------------------------------------------------------------------------

INSERT INTO public.id_sequences (prefix, last_value) VALUES ('NQA-IDC', 0)
ON CONFLICT (prefix) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.digital_id_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_code TEXT UNIQUE NOT NULL,
  student_id UUID UNIQUE NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  course_id UUID REFERENCES public.courses(id) ON DELETE SET NULL,
  batch_id UUID REFERENCES public.batches(id) ON DELETE SET NULL,
  academic_year TEXT NOT NULL DEFAULT '2026-2027',
  qr_token TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'revoked')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  issued_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.certificates ADD COLUMN IF NOT EXISTS qr_token TEXT UNIQUE;
ALTER TABLE public.certificates ADD COLUMN IF NOT EXISTS completion_date DATE;
ALTER TABLE public.certificates ADD COLUMN IF NOT EXISTS head_signature_name TEXT DEFAULT 'Seema Bi';

CREATE UNIQUE INDEX IF NOT EXISTS idx_cert_unique_issued
  ON public.certificates(student_id, course_id) WHERE status = 'issued';

ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS total_lessons INTEGER NOT NULL DEFAULT 10;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS min_progress_for_cert INTEGER NOT NULL DEFAULT 100;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS min_attendance_for_cert INTEGER NOT NULL DEFAULT 75;

ALTER TABLE public.student_progress ADD COLUMN IF NOT EXISTS is_completed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.student_progress ADD COLUMN IF NOT EXISTS lesson_number INTEGER DEFAULT 1;
ALTER TABLE public.student_progress ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS experience_years INTEGER DEFAULT 0;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS subjects TEXT;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS profile_photo_path TEXT;

ALTER TABLE public.class_schedules ADD COLUMN IF NOT EXISTS subject TEXT;
ALTER TABLE public.class_schedules ADD COLUMN IF NOT EXISTS platform TEXT NOT NULL DEFAULT 'Google Meet';

ALTER TABLE public.homework_submissions DROP CONSTRAINT IF EXISTS homework_submissions_status_check;
ALTER TABLE public.homework_submissions
  ADD CONSTRAINT homework_submissions_status_check
  CHECK (status IN (
    'Assigned', 'Pending', 'Submitted', 'Late', 'Late Submission',
    'Under Review', 'Reviewed', 'Graded', 'Resubmission Requested', 'Resubmission Required'
  ));

ALTER TABLE public.tests ADD COLUMN IF NOT EXISTS start_at TIMESTAMPTZ;
ALTER TABLE public.tests ADD COLUMN IF NOT EXISTS end_at TIMESTAMPTZ;

ALTER TABLE public.exam_questions DROP CONSTRAINT IF EXISTS exam_questions_question_type_check;
ALTER TABLE public.exam_questions
  ADD CONSTRAINT exam_questions_question_type_check
  CHECK (question_type IN ('mcq', 'true_false', 'short_answer', 'long_written', 'written', 'file_submission'));

ALTER TABLE public.exam_attempts ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.exam_attempts ADD COLUMN IF NOT EXISTS last_saved_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.exam_attempts ADD COLUMN IF NOT EXISTS attachment_path TEXT;
ALTER TABLE public.exam_attempts ADD COLUMN IF NOT EXISTS attachment_name TEXT;
ALTER TABLE public.exam_attempts ADD COLUMN IF NOT EXISTS teacher_feedback TEXT;
ALTER TABLE public.exam_attempts ADD COLUMN IF NOT EXISTS percentage NUMERIC(5, 2) DEFAULT 0;
ALTER TABLE public.exam_attempts ADD COLUMN IF NOT EXISTS passed BOOLEAN DEFAULT FALSE;

ALTER TABLE public.student_feedback ADD COLUMN IF NOT EXISTS is_anonymous BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.student_feedback ADD COLUMN IF NOT EXISTS teacher_id UUID REFERENCES public.teachers(id) ON DELETE SET NULL;
ALTER TABLE public.student_feedback ADD COLUMN IF NOT EXISTS course_id UUID REFERENCES public.courses(id) ON DELETE SET NULL;
ALTER TABLE public.student_feedback ADD COLUMN IF NOT EXISTS batch_id UUID REFERENCES public.batches(id) ON DELETE SET NULL;

-- Attach updated_at triggers to new timestamped tables from 007 & 008
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['teacher_permissions', 'certificates', 'student_feedback', 'digital_id_cards']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_%I ON public.%I', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_touch_%I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at()', tbl, tbl);
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- HARDENED RLS & PRIVILEGES FOR ALL TABLES ADDED IN 007 & 008
-- ----------------------------------------------------------------------------

ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.digital_id_cards ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_sessions FROM anon;
REVOKE ALL ON public.login_activity FROM anon;
REVOKE ALL ON public.teacher_permissions FROM anon;
REVOKE ALL ON public.exam_questions FROM anon;
REVOKE ALL ON public.exam_attempts FROM anon;
REVOKE ALL ON public.certificates FROM anon;
REVOKE ALL ON public.student_feedback FROM anon;
REVOKE ALL ON public.digital_id_cards FROM anon;

-- User Sessions
DROP POLICY IF EXISTS user_sessions_self ON public.user_sessions;
CREATE POLICY user_sessions_self ON public.user_sessions FOR SELECT TO authenticated
  USING ((user_id = auth.uid() AND public.is_active_user()) OR public.is_super_admin());

DROP POLICY IF EXISTS user_sessions_admin_all ON public.user_sessions;
CREATE POLICY user_sessions_admin_all ON public.user_sessions FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Login Activity
DROP POLICY IF EXISTS login_activity_admin ON public.login_activity;
CREATE POLICY login_activity_admin ON public.login_activity FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (user_id = auth.uid() AND public.is_active_user()));

DROP POLICY IF EXISTS login_activity_admin_write ON public.login_activity;
CREATE POLICY login_activity_admin_write ON public.login_activity FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Teacher Permissions
DROP POLICY IF EXISTS teacher_permissions_select ON public.teacher_permissions;
CREATE POLICY teacher_permissions_select ON public.teacher_permissions FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND teacher_id = public.current_teacher_id()));

DROP POLICY IF EXISTS teacher_permissions_admin ON public.teacher_permissions;
CREATE POLICY teacher_permissions_admin ON public.teacher_permissions FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Exam Questions (Admins and assigned teachers only; students access sanitized questions via server-side API which strips correct_option)
DROP POLICY IF EXISTS exam_questions_select ON public.exam_questions;
CREATE POLICY exam_questions_select ON public.exam_questions FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.is_active_user()
      AND EXISTS (
        SELECT 1 FROM public.tests t
        WHERE t.id = test_id AND public.teacher_owns_batch(t.batch_id)
      )
    )
  );

DROP POLICY IF EXISTS exam_questions_write ON public.exam_questions;
CREATE POLICY exam_questions_write ON public.exam_questions FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.is_active_user()
      AND EXISTS (SELECT 1 FROM public.tests t WHERE t.id = test_id AND public.teacher_owns_batch(t.batch_id))
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      public.is_active_user()
      AND EXISTS (SELECT 1 FROM public.tests t WHERE t.id = test_id AND public.teacher_owns_batch(t.batch_id))
    )
  );

-- Exam Attempts (Students cannot self-grade or submit for another batch; teachers restricted to assigned batch)
DROP POLICY IF EXISTS exam_attempts_select ON public.exam_attempts;
CREATE POLICY exam_attempts_select ON public.exam_attempts FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND student_id = public.current_student_id())
    OR (
      public.is_active_user()
      AND EXISTS (
        SELECT 1 FROM public.tests t
        WHERE t.id = test_id
          AND public.teacher_owns_batch(t.batch_id)
          AND public.student_belongs_to_batch(public.exam_attempts.student_id, t.batch_id)
      )
    )
  );

DROP POLICY IF EXISTS exam_attempts_insert ON public.exam_attempts;
CREATE POLICY exam_attempts_insert ON public.exam_attempts FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_user()
    AND student_id = public.current_student_id()
    AND status IN ('In Progress', 'Submitted')
    AND auto_score = 0
    AND manual_score = 0
    AND total_score = 0
    AND percentage = 0
    AND passed = FALSE
    AND evaluated_by IS NULL
    AND evaluated_at IS NULL
    AND teacher_feedback IS NULL
    AND EXISTS (
      SELECT 1 FROM public.tests t
      WHERE t.id = test_id AND public.student_in_batch(t.batch_id)
    )
  );

DROP POLICY IF EXISTS exam_attempts_teacher_admin_update ON public.exam_attempts;
CREATE POLICY exam_attempts_teacher_admin_update ON public.exam_attempts FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.is_active_user()
      AND EXISTS (
        SELECT 1 FROM public.tests t
        WHERE t.id = test_id
          AND public.teacher_owns_batch(t.batch_id)
          AND public.student_belongs_to_batch(public.exam_attempts.student_id, t.batch_id)
      )
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      public.is_active_user()
      AND EXISTS (
        SELECT 1 FROM public.tests t
        WHERE t.id = test_id
          AND public.teacher_owns_batch(t.batch_id)
          AND public.student_belongs_to_batch(public.exam_attempts.student_id, t.batch_id)
      )
    )
  );

-- Certificates
DROP POLICY IF EXISTS certificates_select ON public.certificates;
CREATE POLICY certificates_select ON public.certificates FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND student_id = public.current_student_id() AND status = 'issued')
  );

DROP POLICY IF EXISTS certificates_admin ON public.certificates;
CREATE POLICY certificates_admin ON public.certificates FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Student Feedback (Active students submit with status='New' and cannot forge admin_response)
DROP POLICY IF EXISTS student_feedback_select ON public.student_feedback;
CREATE POLICY student_feedback_select ON public.student_feedback FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND student_id = public.current_student_id()));

DROP POLICY IF EXISTS student_feedback_insert ON public.student_feedback;
CREATE POLICY student_feedback_insert ON public.student_feedback FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_user()
    AND student_id = public.current_student_id()
    AND status = 'New'
    AND admin_response IS NULL
    AND responded_by IS NULL
  );

DROP POLICY IF EXISTS student_feedback_admin ON public.student_feedback;
CREATE POLICY student_feedback_admin ON public.student_feedback FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Digital Student ID Cards
DROP POLICY IF EXISTS digital_id_cards_select ON public.digital_id_cards;
CREATE POLICY digital_id_cards_select ON public.digital_id_cards FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND student_id = public.current_student_id()));

DROP POLICY IF EXISTS digital_id_cards_admin ON public.digital_id_cards;
CREATE POLICY digital_id_cards_admin ON public.digital_id_cards FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

COMMIT;
