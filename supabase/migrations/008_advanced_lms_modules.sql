-- ============================================================================
-- Noor e Quraan Academy LMS — PostgreSQL Migration 008: Advanced LMS Modules
-- Digital ID Cards, QR Verification Tokens, Certificates Eligibility,
-- 5-Type Online Exams with Auto-Save, Lesson Progress, Feedback & Timetable Conflicts
-- Non-destructive: preserves all existing student, teacher, and LMS data.
-- ============================================================================

INSERT INTO public.id_sequences (prefix, last_value) VALUES ('NQA-IDC', 0)
ON CONFLICT (prefix) DO NOTHING;

-- 1. Digital Student ID Cards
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

-- 2. Certificate QR & Duplicate Prevention
ALTER TABLE public.certificates ADD COLUMN IF NOT EXISTS qr_token TEXT UNIQUE;
ALTER TABLE public.certificates ADD COLUMN IF NOT EXISTS completion_date DATE;
ALTER TABLE public.certificates ADD COLUMN IF NOT EXISTS head_signature_name TEXT DEFAULT 'Seema Bi';

CREATE UNIQUE INDEX IF NOT EXISTS idx_cert_unique_issued
  ON public.certificates(student_id, course_id) WHERE status = 'issued';

-- 3. Course Lesson Targets & Student Lesson Completion
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS total_lessons INTEGER NOT NULL DEFAULT 10;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS min_progress_for_cert INTEGER NOT NULL DEFAULT 100;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS min_attendance_for_cert INTEGER NOT NULL DEFAULT 75;

ALTER TABLE public.student_progress ADD COLUMN IF NOT EXISTS is_completed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.student_progress ADD COLUMN IF NOT EXISTS lesson_number INTEGER DEFAULT 1;
ALTER TABLE public.student_progress ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

-- 4. Teacher Profile Extensions
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS experience_years INTEGER DEFAULT 0;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS subjects TEXT;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS profile_photo_path TEXT;

-- 5. Timetable Subject & Platform
ALTER TABLE public.class_schedules ADD COLUMN IF NOT EXISTS subject TEXT;
ALTER TABLE public.class_schedules ADD COLUMN IF NOT EXISTS platform TEXT NOT NULL DEFAULT 'Google Meet';

-- 6. Homework Submission Statuses
ALTER TABLE public.homework_submissions DROP CONSTRAINT IF EXISTS homework_submissions_status_check;
ALTER TABLE public.homework_submissions
  ADD CONSTRAINT homework_submissions_status_check
  CHECK (status IN (
    'Assigned', 'Pending', 'Submitted', 'Late', 'Late Submission',
    'Under Review', 'Reviewed', 'Graded', 'Resubmission Requested', 'Resubmission Required'
  ));

-- 7. Exam Window, 5 Question Types & Auto-Save Draft Attempts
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

-- 8. Student Feedback Enhancements (Anonymous + Teacher/Course Scoping)
ALTER TABLE public.student_feedback ADD COLUMN IF NOT EXISTS is_anonymous BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.student_feedback ADD COLUMN IF NOT EXISTS teacher_id UUID REFERENCES public.teachers(id) ON DELETE SET NULL;
ALTER TABLE public.student_feedback ADD COLUMN IF NOT EXISTS course_id UUID REFERENCES public.courses(id) ON DELETE SET NULL;
ALTER TABLE public.student_feedback ADD COLUMN IF NOT EXISTS batch_id UUID REFERENCES public.batches(id) ON DELETE SET NULL;

-- RLS on digital_id_cards
ALTER TABLE public.digital_id_cards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.digital_id_cards FROM anon;

DROP POLICY IF EXISTS digital_id_cards_select ON public.digital_id_cards;
CREATE POLICY digital_id_cards_select ON public.digital_id_cards FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND student_id = public.current_student_id()));

DROP POLICY IF EXISTS digital_id_cards_admin ON public.digital_id_cards;
CREATE POLICY digital_id_cards_admin ON public.digital_id_cards FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
