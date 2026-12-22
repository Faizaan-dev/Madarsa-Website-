-- ============================================================================
-- Noor e Quraan Academy LMS — PostgreSQL Migration 003: Functions & Triggers
-- Compatible with hardened Migration 002 RLS and Migrations 004–008
-- ============================================================================

-- 1. Automatic updated_at timestamp trigger (INVOKER + fixed search_path)
-- Coexists cleanly with Migration 002's trg_protect_profile_sensitive_fields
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

-- 2. Atomic sequential academy code generator (e.g. NQA-STU-0001)
-- Restricted strictly to service_role / SECURITY DEFINER server routines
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

-- 3. Server-side batch capacity enforcement on enrollments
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

-- 4. Validate test obtained_marks <= test.max_marks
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

-- 5. Transactional Admission Approval Function (validates batch/course consistency & prevents duplicate student accounts)
-- Restricted strictly to server-side service_role calls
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

  -- Generate applicable admission and monthly fee invoices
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

-- 6. Lock down RPC & Trigger Function Execution Permissions
REVOKE ALL ON FUNCTION public.touch_updated_at() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_batch_capacity() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.validate_test_marks() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.next_academy_code(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.approve_admission_tx(UUID, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.next_academy_code(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.approve_admission_tx(UUID, UUID, UUID, UUID, TEXT) TO service_role;
