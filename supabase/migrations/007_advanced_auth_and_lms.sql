-- ============================================================================
-- Noor e Quraan Academy LMS — PostgreSQL Migration 007
-- Advanced Auth Sessions, Login Activity, Teacher Permissions, Exams, Certificates & Feedback
-- Non-destructive: preserves all existing student, teacher, and LMS data.
-- ============================================================================

INSERT INTO public.id_sequences (prefix, last_value) VALUES ('NQA-CERT', 0)
ON CONFLICT (prefix) DO NOTHING;

-- 1. Server-side Revocable User Sessions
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

-- 2. Login Activity Log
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

-- 3. Granular Teacher Permissions (Admin-Managed)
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

-- 4. Homework Resubmission Support
ALTER TABLE public.homework_submissions DROP CONSTRAINT IF EXISTS homework_submissions_status_check;
ALTER TABLE public.homework_submissions
  ADD CONSTRAINT homework_submissions_status_check
  CHECK (status IN ('Submitted', 'Reviewed', 'Late', 'Resubmission Requested'));

ALTER TABLE public.homework_submissions ADD COLUMN IF NOT EXISTS marks NUMERIC(6, 2);

-- 5. Examination Questions & Attempts (MCQ + Written)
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

-- 6. Digital Certificates & ID Card Status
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

-- 7. Student Feedback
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

-- Enable RLS on new tables
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_feedback ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_sessions FROM anon;
REVOKE ALL ON public.login_activity FROM anon;
REVOKE ALL ON public.teacher_permissions FROM anon;
REVOKE ALL ON public.exam_questions FROM anon;
REVOKE ALL ON public.exam_attempts FROM anon;
REVOKE ALL ON public.certificates FROM anon;
REVOKE ALL ON public.student_feedback FROM anon;

DROP POLICY IF EXISTS user_sessions_self ON public.user_sessions;
CREATE POLICY user_sessions_self ON public.user_sessions FOR SELECT TO authenticated
  USING ((user_id = auth.uid() AND public.is_active_user()) OR public.is_super_admin());

DROP POLICY IF EXISTS user_sessions_admin_all ON public.user_sessions;
CREATE POLICY user_sessions_admin_all ON public.user_sessions FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS login_activity_admin ON public.login_activity;
CREATE POLICY login_activity_admin ON public.login_activity FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (user_id = auth.uid() AND public.is_active_user()));

DROP POLICY IF EXISTS login_activity_admin_write ON public.login_activity;
CREATE POLICY login_activity_admin_write ON public.login_activity FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS teacher_permissions_select ON public.teacher_permissions;
CREATE POLICY teacher_permissions_select ON public.teacher_permissions FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND teacher_id = public.current_teacher_id()));

DROP POLICY IF EXISTS teacher_permissions_admin ON public.teacher_permissions;
CREATE POLICY teacher_permissions_admin ON public.teacher_permissions FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Admins and assigned teachers only; students read sanitized questions via server-side API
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
    AND evaluated_by IS NULL
    AND evaluated_at IS NULL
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

DROP POLICY IF EXISTS certificates_select ON public.certificates;
CREATE POLICY certificates_select ON public.certificates FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND student_id = public.current_student_id() AND status = 'issued')
  );

DROP POLICY IF EXISTS certificates_admin ON public.certificates;
CREATE POLICY certificates_admin ON public.certificates FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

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
