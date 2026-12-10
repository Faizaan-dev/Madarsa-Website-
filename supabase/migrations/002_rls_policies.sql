-- ============================================================================
-- Noor e Quraan Academy LMS — PostgreSQL Migration 002: Row Level Security
-- ============================================================================

-- Helper functions for RLS evaluation
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = auth.uid()
      AND ur.role = 'super_admin'
      AND p.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.current_teacher_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.id FROM public.teachers t
  JOIN public.profiles p ON p.id = t.user_id
  WHERE t.user_id = auth.uid()
    AND t.status = 'active'
    AND p.is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_student_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id FROM public.students s
  JOIN public.profiles p ON p.id = s.user_id
  WHERE s.user_id = auth.uid()
    AND s.status = 'active'
    AND p.is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.teacher_owns_batch(target_batch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.batches b
    WHERE b.id = target_batch_id
      AND b.teacher_id = public.current_teacher_id()
  ) OR EXISTS (
    SELECT 1 FROM public.teacher_batch_assignments tba
    WHERE tba.batch_id = target_batch_id
      AND tba.teacher_id = public.current_teacher_id()
  );
$$;

CREATE OR REPLACE FUNCTION public.student_in_batch(target_batch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = public.current_student_id()
      AND s.batch_id = target_batch_id
  ) OR EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.student_id = public.current_student_id()
      AND e.batch_id = target_batch_id
      AND e.status = 'active'
  );
$$;

-- Enable RLS on all tables
ALTER TABLE public.id_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_batch_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_structures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles
CREATE POLICY profiles_select ON public.profiles FOR SELECT
  USING (id = auth.uid() OR public.is_super_admin());
CREATE POLICY profiles_update_self ON public.profiles FOR UPDATE
  USING (id = auth.uid() OR public.is_super_admin())
  WITH CHECK (id = auth.uid() OR public.is_super_admin());

-- User roles (admin only; users can read own role)
CREATE POLICY user_roles_select ON public.user_roles FOR SELECT
  USING (user_id = auth.uid() OR public.is_super_admin());
CREATE POLICY user_roles_admin_all ON public.user_roles FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Courses (public can read published non-archived courses; admin full)
CREATE POLICY courses_public_read ON public.courses FOR SELECT
  USING ((is_published = TRUE AND is_archived = FALSE) OR public.is_super_admin() OR auth.uid() IS NOT NULL);
CREATE POLICY courses_admin_write ON public.courses FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Teachers (public can read active public teachers; teacher reads self; admin full)
CREATE POLICY teachers_select ON public.teachers FOR SELECT
  USING ((is_public = TRUE AND status = 'active') OR user_id = auth.uid() OR public.is_super_admin());
CREATE POLICY teachers_admin_write ON public.teachers FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Batches
CREATE POLICY batches_select ON public.batches FOR SELECT
  USING (public.is_super_admin() OR public.teacher_owns_batch(id) OR public.student_in_batch(id));
CREATE POLICY batches_admin_write ON public.batches FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Students (strictly scoped: self, assigned teacher, or admin)
CREATE POLICY students_select ON public.students FOR SELECT
  USING (
    public.is_super_admin()
    OR user_id = auth.uid()
    OR public.teacher_owns_batch(batch_id)
  );
CREATE POLICY students_admin_write ON public.students FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Enrollments
CREATE POLICY enrollments_select ON public.enrollments FOR SELECT
  USING (
    public.is_super_admin()
    OR student_id = public.current_student_id()
    OR public.teacher_owns_batch(batch_id)
  );
CREATE POLICY enrollments_admin_write ON public.enrollments FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Teacher batch assignments
CREATE POLICY tba_select ON public.teacher_batch_assignments FOR SELECT
  USING (public.is_super_admin() OR teacher_id = public.current_teacher_id());
CREATE POLICY tba_admin_write ON public.teacher_batch_assignments FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Admissions (no public read! server-side insert or admin)
CREATE POLICY admissions_admin_all ON public.admissions FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Class Schedules & Sessions
CREATE POLICY class_schedules_select ON public.class_schedules FOR SELECT
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id) OR public.student_in_batch(batch_id));
CREATE POLICY class_schedules_write ON public.class_schedules FOR ALL
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id))
  WITH CHECK (public.is_super_admin() OR public.teacher_owns_batch(batch_id));

CREATE POLICY class_sessions_select ON public.class_sessions FOR SELECT
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id) OR public.student_in_batch(batch_id));
CREATE POLICY class_sessions_write ON public.class_sessions FOR ALL
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id))
  WITH CHECK (public.is_super_admin() OR public.teacher_owns_batch(batch_id));

-- Attendance
CREATE POLICY attendance_select ON public.attendance FOR SELECT
  USING (
    public.is_super_admin()
    OR student_id = public.current_student_id()
    OR public.teacher_owns_batch(batch_id)
  );
CREATE POLICY attendance_write ON public.attendance FOR ALL
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id))
  WITH CHECK (public.is_super_admin() OR public.teacher_owns_batch(batch_id));

-- Homework & Submissions
CREATE POLICY homework_select ON public.homework FOR SELECT
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id) OR public.student_in_batch(batch_id));
CREATE POLICY homework_write ON public.homework FOR ALL
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id))
  WITH CHECK (public.is_super_admin() OR public.teacher_owns_batch(batch_id));

CREATE POLICY hw_sub_select ON public.homework_submissions FOR SELECT
  USING (
    public.is_super_admin()
    OR student_id = public.current_student_id()
    OR EXISTS (
      SELECT 1 FROM public.homework h
      WHERE h.id = homework_id AND public.teacher_owns_batch(h.batch_id)
    )
  );
CREATE POLICY hw_sub_student_insert ON public.homework_submissions FOR INSERT
  WITH CHECK (
    student_id = public.current_student_id()
    AND EXISTS (
      SELECT 1 FROM public.homework h
      WHERE h.id = homework_id AND public.student_in_batch(h.batch_id)
    )
  );
CREATE POLICY hw_sub_teacher_admin_update ON public.homework_submissions FOR UPDATE
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.homework h
      WHERE h.id = homework_id AND public.teacher_owns_batch(h.batch_id)
    )
  );

-- Tests & Test Results
CREATE POLICY tests_select ON public.tests FOR SELECT
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id) OR public.student_in_batch(batch_id));
CREATE POLICY tests_write ON public.tests FOR ALL
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id))
  WITH CHECK (public.is_super_admin() OR public.teacher_owns_batch(batch_id));

CREATE POLICY test_results_select ON public.test_results FOR SELECT
  USING (
    public.is_super_admin()
    OR student_id = public.current_student_id()
    OR EXISTS (
      SELECT 1 FROM public.tests t
      WHERE t.id = test_id AND public.teacher_owns_batch(t.batch_id)
    )
  );
CREATE POLICY test_results_write ON public.test_results FOR ALL
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.tests t
      WHERE t.id = test_id AND public.teacher_owns_batch(t.batch_id)
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.tests t
      WHERE t.id = test_id AND public.teacher_owns_batch(t.batch_id)
    )
  );

-- Student Progress
CREATE POLICY student_progress_select ON public.student_progress FOR SELECT
  USING (public.is_super_admin() OR student_id = public.current_student_id() OR public.teacher_owns_batch(batch_id));
CREATE POLICY student_progress_write ON public.student_progress FOR ALL
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id))
  WITH CHECK (public.is_super_admin() OR public.teacher_owns_batch(batch_id));

-- Study Materials & Class Recordings
CREATE POLICY study_materials_select ON public.study_materials FOR SELECT
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id) OR (is_published = TRUE AND public.student_in_batch(batch_id)));
CREATE POLICY study_materials_write ON public.study_materials FOR ALL
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id))
  WITH CHECK (public.is_super_admin() OR public.teacher_owns_batch(batch_id));

CREATE POLICY class_recordings_select ON public.class_recordings FOR SELECT
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id) OR public.student_in_batch(batch_id));
CREATE POLICY class_recordings_write ON public.class_recordings FOR ALL
  USING (public.is_super_admin() OR public.teacher_owns_batch(batch_id))
  WITH CHECK (public.is_super_admin() OR public.teacher_owns_batch(batch_id));

-- Financial Tables (strictly student own read-only + admin; teachers excluded!)
CREATE POLICY fee_structures_select ON public.fee_structures FOR SELECT
  USING (public.is_super_admin() OR public.current_student_id() IS NOT NULL);
CREATE POLICY fee_structures_admin_write ON public.fee_structures FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY invoices_select ON public.invoices FOR SELECT
  USING (public.is_super_admin() OR student_id = public.current_student_id());
CREATE POLICY invoices_admin_write ON public.invoices FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY payments_select ON public.payments FOR SELECT
  USING (public.is_super_admin() OR student_id = public.current_student_id());
CREATE POLICY payments_admin_write ON public.payments FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY donations_admin_all ON public.donations FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Announcements & Notifications
CREATE POLICY announcements_select ON public.announcements FOR SELECT
  USING (
    public.is_super_admin()
    OR (
      is_published = TRUE
      AND (expires_at IS NULL OR expires_at > NOW())
      AND (
        target_scope = 'public'
        OR (target_scope = 'all_users' AND auth.uid() IS NOT NULL)
        OR (target_scope = 'all_students' AND public.current_student_id() IS NOT NULL)
        OR (target_scope = 'all_teachers' AND public.current_teacher_id() IS NOT NULL)
        OR (target_scope = 'batch' AND (public.student_in_batch(target_batch_id) OR public.teacher_owns_batch(target_batch_id)))
        OR (target_scope = 'student' AND target_student_id = public.current_student_id())
        OR (target_scope = 'course' AND EXISTS (
          SELECT 1 FROM public.students s WHERE s.id = public.current_student_id() AND s.course_id = target_course_id
        ))
      )
    )
  );
CREATE POLICY announcements_write ON public.announcements FOR ALL
  USING (
    public.is_super_admin()
    OR (target_scope = 'batch' AND public.teacher_owns_batch(target_batch_id))
  )
  WITH CHECK (
    public.is_super_admin()
    OR (target_scope = 'batch' AND public.teacher_owns_batch(target_batch_id))
  );

CREATE POLICY notifications_select ON public.notifications FOR SELECT
  USING (user_id = auth.uid() OR public.is_super_admin());
CREATE POLICY notifications_update_self ON public.notifications FOR UPDATE
  USING (user_id = auth.uid() OR public.is_super_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_super_admin());

-- Contact Messages & Website Settings & Audit Logs
CREATE POLICY contact_messages_admin_all ON public.contact_messages FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY website_settings_public_read ON public.website_settings FOR SELECT
  USING (key IN ('public_academy_info', 'public_gallery', 'public_donation_settings', 'public_admissions_config') OR public.is_super_admin());
CREATE POLICY website_settings_admin_write ON public.website_settings FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY audit_logs_admin_read ON public.audit_logs FOR SELECT
  USING (public.is_super_admin());
