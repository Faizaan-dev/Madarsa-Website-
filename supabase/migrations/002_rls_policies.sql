-- ============================================================================
-- Noor e Quraan Academy LMS — PostgreSQL Migration 002: Hardened Row Level Security
-- ============================================================================

-- 1. Security Helper Functions (STRICT search_path + locked EXECUTE permissions)
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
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
SET search_path = public, pg_temp
AS $$
  SELECT t.id FROM public.teachers t
  JOIN public.profiles p ON p.id = t.user_id
  JOIN public.user_roles ur ON ur.user_id = p.id AND ur.role = 'teacher'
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
SET search_path = public, pg_temp
AS $$
  SELECT s.id FROM public.students s
  JOIN public.profiles p ON p.id = s.user_id
  JOIN public.user_roles ur ON ur.user_id = p.id AND ur.role = 'student'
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
SET search_path = public, pg_temp
AS $$
  SELECT target_batch_id IS NOT NULL
    AND public.current_teacher_id() IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.batches b
        WHERE b.id = target_batch_id
          AND b.teacher_id = public.current_teacher_id()
      ) OR EXISTS (
        SELECT 1 FROM public.teacher_batch_assignments tba
        WHERE tba.batch_id = target_batch_id
          AND tba.teacher_id = public.current_teacher_id()
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.student_in_batch(target_batch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT target_batch_id IS NOT NULL
    AND public.current_student_id() IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.students s
        WHERE s.id = public.current_student_id()
          AND s.batch_id = target_batch_id
          AND s.status = 'active'
      ) OR EXISTS (
        SELECT 1 FROM public.enrollments e
        WHERE e.student_id = public.current_student_id()
          AND e.batch_id = target_batch_id
          AND e.status = 'active'
      )
    );
$$;

-- Restricted: returns TRUE only when caller is super_admin or owns target_batch_id
CREATE OR REPLACE FUNCTION public.student_belongs_to_batch(target_student_id UUID, target_batch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT target_student_id IS NOT NULL
    AND target_batch_id IS NOT NULL
    AND (public.is_super_admin() OR public.teacher_owns_batch(target_batch_id))
    AND (
      EXISTS (
        SELECT 1 FROM public.students s
        WHERE s.id = target_student_id
          AND s.batch_id = target_batch_id
          AND s.status = 'active'
      ) OR EXISTS (
        SELECT 1 FROM public.enrollments e
        WHERE e.student_id = target_student_id
          AND e.batch_id = target_batch_id
          AND e.status = 'active'
      )
    );
$$;

-- Invoker-based triggers so current_user identifies the actual caller accurately
CREATE OR REPLACE FUNCTION public.protect_profile_sensitive_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('postgres', 'supabase_admin', 'service_role')
     OR COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '') = 'service_role'
     OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.full_name IS DISTINCT FROM OLD.full_name
     OR NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
     OR NEW.last_login_at IS DISTINCT FROM OLD.last_login_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Modifying protected profile fields is not permitted.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_sensitive_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_sensitive_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_sensitive_fields();

CREATE OR REPLACE FUNCTION public.protect_notification_immutable_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('postgres', 'supabase_admin', 'service_role')
     OR COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '') = 'service_role'
     OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.message IS DISTINCT FROM OLD.message
     OR NEW.category IS DISTINCT FROM OLD.category
     OR NEW.link_url IS DISTINCT FROM OLD.link_url
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Users may only update notification read status.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_notification_immutable_fields ON public.notifications;
CREATE TRIGGER trg_protect_notification_immutable_fields
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_notification_immutable_fields();

-- Lock down SECURITY DEFINER & trigger function execution permissions
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_teacher_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_student_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.teacher_owns_batch(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.student_in_batch(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.student_belongs_to_batch(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.protect_profile_sensitive_fields() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.protect_notification_immutable_fields() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_teacher_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_student_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.teacher_owns_batch(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.student_in_batch(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.student_belongs_to_batch(UUID, UUID) TO authenticated, service_role;

-- 2. Enable RLS & Table Privilege Hygiene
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

REVOKE ALL ON public.id_sequences FROM anon, authenticated;
REVOKE ALL ON public.profiles FROM anon;
REVOKE ALL ON public.user_roles FROM anon;
REVOKE ALL ON public.teachers FROM anon;
REVOKE ALL ON public.batches FROM anon;
REVOKE ALL ON public.students FROM anon;
REVOKE ALL ON public.enrollments FROM anon;
REVOKE ALL ON public.teacher_batch_assignments FROM anon;
REVOKE ALL ON public.admissions FROM anon;
REVOKE ALL ON public.class_schedules FROM anon;
REVOKE ALL ON public.class_sessions FROM anon;
REVOKE ALL ON public.attendance FROM anon;
REVOKE ALL ON public.homework FROM anon;
REVOKE ALL ON public.homework_submissions FROM anon;
REVOKE ALL ON public.tests FROM anon;
REVOKE ALL ON public.test_results FROM anon;
REVOKE ALL ON public.student_progress FROM anon;
REVOKE ALL ON public.study_materials FROM anon;
REVOKE ALL ON public.class_recordings FROM anon;
REVOKE ALL ON public.fee_structures FROM anon;
REVOKE ALL ON public.invoices FROM anon;
REVOKE ALL ON public.payments FROM anon;
REVOKE ALL ON public.donations FROM anon;
REVOKE ALL ON public.notifications FROM anon;
REVOKE ALL ON public.contact_messages FROM anon;
REVOKE ALL ON public.audit_logs FROM anon;

REVOKE ALL ON public.courses FROM anon;
REVOKE ALL ON public.announcements FROM anon;
REVOKE ALL ON public.website_settings FROM anon;
GRANT SELECT ON public.courses TO anon;
GRANT SELECT ON public.announcements TO anon;
GRANT SELECT ON public.website_settings TO anon;

-- Safe Public Teacher Directory View (exposes only approved public fields; never phone/whatsapp/email/user_id)
CREATE OR REPLACE VIEW public.public_teachers
WITH (security_barrier = true) AS
SELECT
  id,
  teacher_code,
  full_name,
  role_title,
  initials,
  qualification,
  bio,
  is_head
FROM public.teachers
WHERE is_public = TRUE AND status = 'active';

REVOKE ALL ON public.public_teachers FROM PUBLIC;
GRANT SELECT ON public.public_teachers TO anon, authenticated, service_role;

-- 3. Policies

-- ID Sequences (Admin / service_role only)
DROP POLICY IF EXISTS id_sequences_admin_all ON public.id_sequences;
CREATE POLICY id_sequences_admin_all ON public.id_sequences FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Profiles (Active self or Admin; sensitive fields guarded by BEFORE UPDATE invoker trigger)
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
  USING ((id = auth.uid() AND is_active = TRUE) OR public.is_super_admin());

DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self ON public.profiles FOR UPDATE TO authenticated
  USING ((id = auth.uid() AND is_active = TRUE) OR public.is_super_admin())
  WITH CHECK ((id = auth.uid() AND is_active = TRUE) OR public.is_super_admin());

DROP POLICY IF EXISTS profiles_admin_insert ON public.profiles;
CREATE POLICY profiles_admin_insert ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS profiles_admin_delete ON public.profiles;
CREATE POLICY profiles_admin_delete ON public.profiles FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- User roles (Admin full; active user reads own role only)
DROP POLICY IF EXISTS user_roles_select ON public.user_roles;
CREATE POLICY user_roles_select ON public.user_roles FOR SELECT TO authenticated
  USING ((user_id = auth.uid() AND public.is_active_user()) OR public.is_super_admin());

DROP POLICY IF EXISTS user_roles_admin_all ON public.user_roles;
CREATE POLICY user_roles_admin_all ON public.user_roles FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Courses (Separate pure-SQL anon policy with zero helper function calls; strict auth policy)
DROP POLICY IF EXISTS courses_public_read ON public.courses;
DROP POLICY IF EXISTS courses_anon_read ON public.courses;
CREATE POLICY courses_anon_read ON public.courses FOR SELECT TO anon
  USING (is_published = TRUE AND is_archived = FALSE);

DROP POLICY IF EXISTS courses_auth_read ON public.courses;
CREATE POLICY courses_auth_read ON public.courses FOR SELECT TO authenticated
  USING (
    (is_published = TRUE AND is_archived = FALSE)
    OR public.is_super_admin()
    OR (
      public.is_active_user()
      AND is_archived = FALSE
      AND (
        EXISTS (
          SELECT 1 FROM public.batches b
          WHERE b.course_id = public.courses.id AND public.teacher_owns_batch(b.id)
        )
        OR EXISTS (
          SELECT 1 FROM public.students s
          WHERE s.id = public.current_student_id() AND s.course_id = public.courses.id
        )
      )
    )
  );

DROP POLICY IF EXISTS courses_admin_write ON public.courses;
CREATE POLICY courses_admin_write ON public.courses FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Teachers (Direct table blocked for anon/students to protect private contact columns; use public_teachers view)
DROP POLICY IF EXISTS teachers_select ON public.teachers;
CREATE POLICY teachers_select ON public.teachers FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (user_id = auth.uid() AND status = 'active' AND public.is_active_user())
  );

DROP POLICY IF EXISTS teachers_admin_write ON public.teachers;
CREATE POLICY teachers_admin_write ON public.teachers FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Batches
DROP POLICY IF EXISTS batches_select ON public.batches;
CREATE POLICY batches_select ON public.batches FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND (public.teacher_owns_batch(id) OR public.student_in_batch(id)))
  );

DROP POLICY IF EXISTS batches_admin_write ON public.batches;
CREATE POLICY batches_admin_write ON public.batches FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Students (Active self, assigned active teacher in batch/enrollment, or Admin)
DROP POLICY IF EXISTS students_select ON public.students;
CREATE POLICY students_select ON public.students FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (user_id = auth.uid() AND status = 'active' AND public.is_active_user())
    OR (
      public.is_active_user()
      AND status = 'active'
      AND (
        public.teacher_owns_batch(batch_id)
        OR EXISTS (
          SELECT 1 FROM public.enrollments e
          WHERE e.student_id = public.students.id
            AND e.status = 'active'
            AND public.teacher_owns_batch(e.batch_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS students_admin_write ON public.students;
CREATE POLICY students_admin_write ON public.students FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Enrollments
DROP POLICY IF EXISTS enrollments_select ON public.enrollments;
CREATE POLICY enrollments_select ON public.enrollments FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND (student_id = public.current_student_id() OR public.teacher_owns_batch(batch_id)))
  );

DROP POLICY IF EXISTS enrollments_admin_write ON public.enrollments;
CREATE POLICY enrollments_admin_write ON public.enrollments FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Teacher batch assignments
DROP POLICY IF EXISTS tba_select ON public.teacher_batch_assignments;
CREATE POLICY tba_select ON public.teacher_batch_assignments FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND teacher_id = public.current_teacher_id()));

DROP POLICY IF EXISTS tba_admin_write ON public.teacher_batch_assignments;
CREATE POLICY tba_admin_write ON public.teacher_batch_assignments FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Admissions (Admin / server-side only; no public read)
DROP POLICY IF EXISTS admissions_admin_all ON public.admissions;
CREATE POLICY admissions_admin_all ON public.admissions FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Class Schedules & Sessions
DROP POLICY IF EXISTS class_schedules_select ON public.class_schedules;
CREATE POLICY class_schedules_select ON public.class_schedules FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND (public.teacher_owns_batch(batch_id) OR (is_active = TRUE AND public.student_in_batch(batch_id))))
  );

DROP POLICY IF EXISTS class_schedules_write ON public.class_schedules;
CREATE POLICY class_schedules_write ON public.class_schedules FOR ALL TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)))
  WITH CHECK (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)));

DROP POLICY IF EXISTS class_sessions_select ON public.class_sessions;
CREATE POLICY class_sessions_select ON public.class_sessions FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND (public.teacher_owns_batch(batch_id) OR public.student_in_batch(batch_id)))
  );

DROP POLICY IF EXISTS class_sessions_write ON public.class_sessions;
CREATE POLICY class_sessions_write ON public.class_sessions FOR ALL TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)))
  WITH CHECK (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)));

-- Attendance (Teachers restricted strictly to students enrolled in their assigned batches)
DROP POLICY IF EXISTS attendance_select ON public.attendance;
CREATE POLICY attendance_select ON public.attendance FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND student_id = public.current_student_id())
    OR (public.is_active_user() AND public.teacher_owns_batch(batch_id) AND public.student_belongs_to_batch(student_id, batch_id))
  );

DROP POLICY IF EXISTS attendance_write ON public.attendance;
CREATE POLICY attendance_write ON public.attendance FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND public.teacher_owns_batch(batch_id) AND public.student_belongs_to_batch(student_id, batch_id))
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.is_active_user() AND public.teacher_owns_batch(batch_id) AND public.student_belongs_to_batch(student_id, batch_id))
  );

-- Homework & Submissions
DROP POLICY IF EXISTS homework_select ON public.homework;
CREATE POLICY homework_select ON public.homework FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND (public.teacher_owns_batch(batch_id) OR (status <> 'Archived' AND public.student_in_batch(batch_id))))
  );

DROP POLICY IF EXISTS homework_write ON public.homework;
CREATE POLICY homework_write ON public.homework FOR ALL TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)))
  WITH CHECK (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)));

DROP POLICY IF EXISTS hw_sub_select ON public.homework_submissions;
CREATE POLICY hw_sub_select ON public.homework_submissions FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND student_id = public.current_student_id())
    OR (
      public.is_active_user()
      AND EXISTS (
        SELECT 1 FROM public.homework h
        WHERE h.id = homework_id
          AND public.teacher_owns_batch(h.batch_id)
          AND public.student_belongs_to_batch(public.homework_submissions.student_id, h.batch_id)
      )
    )
  );

DROP POLICY IF EXISTS hw_sub_student_insert ON public.homework_submissions;
CREATE POLICY hw_sub_student_insert ON public.homework_submissions FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_user()
    AND student_id = public.current_student_id()
    AND status IN ('Submitted', 'Late')
    AND feedback IS NULL
    AND grade IS NULL
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.homework h
      WHERE h.id = homework_id
        AND h.status = 'Active'
        AND public.student_in_batch(h.batch_id)
    )
  );

DROP POLICY IF EXISTS hw_sub_teacher_admin_update ON public.homework_submissions;
CREATE POLICY hw_sub_teacher_admin_update ON public.homework_submissions FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.is_active_user()
      AND EXISTS (
        SELECT 1 FROM public.homework h
        WHERE h.id = homework_id
          AND public.teacher_owns_batch(h.batch_id)
          AND public.student_belongs_to_batch(public.homework_submissions.student_id, h.batch_id)
      )
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      public.is_active_user()
      AND EXISTS (
        SELECT 1 FROM public.homework h
        WHERE h.id = homework_id
          AND public.teacher_owns_batch(h.batch_id)
          AND public.student_belongs_to_batch(public.homework_submissions.student_id, h.batch_id)
      )
    )
  );

-- Tests & Test Results (Teachers restricted to students in their assigned test batch)
DROP POLICY IF EXISTS tests_select ON public.tests;
CREATE POLICY tests_select ON public.tests FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND (public.teacher_owns_batch(batch_id) OR public.student_in_batch(batch_id)))
  );

DROP POLICY IF EXISTS tests_write ON public.tests;
CREATE POLICY tests_write ON public.tests FOR ALL TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)))
  WITH CHECK (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)));

DROP POLICY IF EXISTS test_results_select ON public.test_results;
CREATE POLICY test_results_select ON public.test_results FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND student_id = public.current_student_id())
    OR (
      public.is_active_user()
      AND EXISTS (
        SELECT 1 FROM public.tests t
        WHERE t.id = test_id
          AND public.teacher_owns_batch(t.batch_id)
          AND public.student_belongs_to_batch(public.test_results.student_id, t.batch_id)
      )
    )
  );

DROP POLICY IF EXISTS test_results_write ON public.test_results;
CREATE POLICY test_results_write ON public.test_results FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.is_active_user()
      AND EXISTS (
        SELECT 1 FROM public.tests t
        WHERE t.id = test_id
          AND public.teacher_owns_batch(t.batch_id)
          AND public.student_belongs_to_batch(public.test_results.student_id, t.batch_id)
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
          AND public.student_belongs_to_batch(public.test_results.student_id, t.batch_id)
      )
    )
  );

-- Student Progress (Teachers restricted to students in their assigned batches)
DROP POLICY IF EXISTS student_progress_select ON public.student_progress;
CREATE POLICY student_progress_select ON public.student_progress FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND student_id = public.current_student_id())
    OR (public.is_active_user() AND public.teacher_owns_batch(batch_id) AND public.student_belongs_to_batch(student_id, batch_id))
  );

DROP POLICY IF EXISTS student_progress_write ON public.student_progress;
CREATE POLICY student_progress_write ON public.student_progress FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND public.teacher_owns_batch(batch_id) AND public.student_belongs_to_batch(student_id, batch_id))
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.is_active_user() AND public.teacher_owns_batch(batch_id) AND public.student_belongs_to_batch(student_id, batch_id))
  );

-- Study Materials & Class Recordings
DROP POLICY IF EXISTS study_materials_select ON public.study_materials;
CREATE POLICY study_materials_select ON public.study_materials FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND public.teacher_owns_batch(batch_id))
    OR (
      public.is_active_user()
      AND is_published = TRUE
      AND (
        public.student_in_batch(batch_id)
        OR (
          batch_id IS NULL
          AND EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id = public.current_student_id() AND s.course_id = public.study_materials.course_id
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS study_materials_write ON public.study_materials;
CREATE POLICY study_materials_write ON public.study_materials FOR ALL TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)))
  WITH CHECK (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)));

DROP POLICY IF EXISTS class_recordings_select ON public.class_recordings;
CREATE POLICY class_recordings_select ON public.class_recordings FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND (public.teacher_owns_batch(batch_id) OR public.student_in_batch(batch_id)))
  );

DROP POLICY IF EXISTS class_recordings_write ON public.class_recordings;
CREATE POLICY class_recordings_write ON public.class_recordings FOR ALL TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)))
  WITH CHECK (public.is_super_admin() OR (public.is_active_user() AND public.teacher_owns_batch(batch_id)));

-- Financial Tables (Active student own read-only + Admin; teachers strictly excluded)
DROP POLICY IF EXISTS fee_structures_select ON public.fee_structures;
CREATE POLICY fee_structures_select ON public.fee_structures FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND public.current_student_id() IS NOT NULL));

DROP POLICY IF EXISTS fee_structures_admin_write ON public.fee_structures;
CREATE POLICY fee_structures_admin_write ON public.fee_structures FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS invoices_select ON public.invoices;
CREATE POLICY invoices_select ON public.invoices FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND student_id = public.current_student_id()));

DROP POLICY IF EXISTS invoices_admin_write ON public.invoices;
CREATE POLICY invoices_admin_write ON public.invoices FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS payments_select ON public.payments;
CREATE POLICY payments_select ON public.payments FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.is_active_user() AND student_id = public.current_student_id()));

DROP POLICY IF EXISTS payments_admin_write ON public.payments;
CREATE POLICY payments_admin_write ON public.payments FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS donations_admin_all ON public.donations;
CREATE POLICY donations_admin_all ON public.donations FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Announcements (Separate pure-SQL anon policy with zero helper calls + scoped auth policy)
DROP POLICY IF EXISTS announcements_select ON public.announcements;
DROP POLICY IF EXISTS announcements_anon_read ON public.announcements;
CREATE POLICY announcements_anon_read ON public.announcements FOR SELECT TO anon
  USING (
    is_published = TRUE
    AND target_scope = 'public'
    AND (expires_at IS NULL OR expires_at > NOW())
  );

DROP POLICY IF EXISTS announcements_auth_read ON public.announcements;
CREATE POLICY announcements_auth_read ON public.announcements FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (
      is_published = TRUE
      AND (expires_at IS NULL OR expires_at > NOW())
      AND (
        target_scope = 'public'
        OR (target_scope = 'all_users' AND public.is_active_user())
        OR (target_scope = 'all_students' AND public.is_active_user() AND public.current_student_id() IS NOT NULL)
        OR (target_scope = 'all_teachers' AND public.is_active_user() AND public.current_teacher_id() IS NOT NULL)
        OR (target_scope = 'batch' AND public.is_active_user() AND (public.student_in_batch(target_batch_id) OR public.teacher_owns_batch(target_batch_id)))
        OR (target_scope = 'student' AND public.is_active_user() AND target_student_id = public.current_student_id())
        OR (target_scope = 'course' AND public.is_active_user() AND EXISTS (
          SELECT 1 FROM public.students s WHERE s.id = public.current_student_id() AND s.course_id = public.announcements.target_course_id
        ))
      )
    )
  );

DROP POLICY IF EXISTS announcements_write ON public.announcements;
CREATE POLICY announcements_write ON public.announcements FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_active_user() AND target_scope = 'batch' AND public.teacher_owns_batch(target_batch_id))
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.is_active_user() AND target_scope = 'batch' AND public.teacher_owns_batch(target_batch_id))
  );

-- Notifications (Ordinary active users may only update is_read and read_at via invoker trigger)
DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications FOR SELECT TO authenticated
  USING ((user_id = auth.uid() AND public.is_active_user()) OR public.is_super_admin());

DROP POLICY IF EXISTS notifications_update_self ON public.notifications;
CREATE POLICY notifications_update_self ON public.notifications FOR UPDATE TO authenticated
  USING ((user_id = auth.uid() AND public.is_active_user()) OR public.is_super_admin())
  WITH CHECK ((user_id = auth.uid() AND public.is_active_user()) OR public.is_super_admin());

DROP POLICY IF EXISTS notifications_admin_insert ON public.notifications;
CREATE POLICY notifications_admin_insert ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS notifications_admin_delete ON public.notifications;
CREATE POLICY notifications_admin_delete ON public.notifications FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- Contact Messages, Website Settings & Audit Logs
DROP POLICY IF EXISTS contact_messages_admin_all ON public.contact_messages;
CREATE POLICY contact_messages_admin_all ON public.contact_messages FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS website_settings_public_read ON public.website_settings;
DROP POLICY IF EXISTS website_settings_anon_read ON public.website_settings;
CREATE POLICY website_settings_anon_read ON public.website_settings FOR SELECT TO anon
  USING (key IN ('public_academy_info', 'public_gallery', 'public_donation_settings', 'public_admissions_config'));

DROP POLICY IF EXISTS website_settings_auth_read ON public.website_settings;
CREATE POLICY website_settings_auth_read ON public.website_settings FOR SELECT TO authenticated
  USING (
    key IN ('public_academy_info', 'public_gallery', 'public_donation_settings', 'public_admissions_config')
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS website_settings_admin_write ON public.website_settings;
CREATE POLICY website_settings_admin_write ON public.website_settings FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS audit_logs_admin_read ON public.audit_logs;
CREATE POLICY audit_logs_admin_read ON public.audit_logs FOR SELECT TO authenticated
  USING (public.is_super_admin());
