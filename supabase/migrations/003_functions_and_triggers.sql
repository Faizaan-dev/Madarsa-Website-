-- ============================================================================
-- Noor e Quraan Academy LMS — PostgreSQL Migration 003: Functions & Triggers
-- ============================================================================

-- 1. Automatic updated_at timestamp trigger
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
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
CREATE OR REPLACE FUNCTION public.next_academy_code(p_prefix TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next INTEGER;
BEGIN
  INSERT INTO public.id_sequences(prefix, last_value)
  VALUES (p_prefix, 1)
  ON CONFLICT (prefix) DO UPDATE
    SET last_value = public.id_sequences.last_value + 1,
        updated_at = NOW()
  RETURNING last_value INTO v_next;

  RETURN p_prefix || '-' || LPAD(v_next::TEXT, 4, '0');
END;
$$;

-- 3. Server-side batch capacity enforcement on enrollments
CREATE OR REPLACE FUNCTION public.enforce_batch_capacity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_max INTEGER;
  v_count INTEGER;
BEGIN
  IF NEW.status <> 'active' THEN
    RETURN NEW;
  END IF;

  SELECT max_capacity INTO v_max
  FROM public.batches
  WHERE id = NEW.batch_id
  FOR UPDATE;

  IF v_max IS NULL THEN
    RAISE EXCEPTION 'Target batch does not exist';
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
  BEFORE INSERT OR UPDATE OF batch_id, status ON public.enrollments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_batch_capacity();

-- 4. Validate test obtained_marks <= test.max_marks
CREATE OR REPLACE FUNCTION public.validate_test_marks()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_max NUMERIC(6, 2);
BEGIN
  SELECT max_marks INTO v_max FROM public.tests WHERE id = NEW.test_id;
  IF v_max IS NULL THEN
    RAISE EXCEPTION 'Test not found';
  END IF;
  IF NEW.obtained_marks > v_max THEN
    RAISE EXCEPTION 'Obtained marks (%) cannot exceed max marks (%)', NEW.obtained_marks, v_max;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_test_marks ON public.test_results;
CREATE TRIGGER trg_validate_test_marks
  BEFORE INSERT OR UPDATE ON public.test_results
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_test_marks();

-- 5. Transactional Admission Approval Function (prevents duplicate student accounts)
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
SET search_path = public
AS $$
DECLARE
  v_adm public.admissions%ROWTYPE;
  v_course public.courses%ROWTYPE;
  v_student_id UUID;
  v_student_code TEXT;
  v_inv_adm_code TEXT;
  v_inv_mon_code TEXT;
  v_due_date DATE := (CURRENT_DATE + INTERVAL '10 days')::DATE;
BEGIN
  SELECT * INTO v_adm FROM public.admissions WHERE id = p_admission_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admission application not found';
  END IF;

  IF v_adm.status = 'Approved' OR v_adm.approved_student_id IS NOT NULL THEN
    RAISE EXCEPTION 'Admission has already been approved';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = v_adm.course_id;
  v_student_code := public.next_academy_code('NQA-STU');

  INSERT INTO public.students (
    user_id, student_code, full_name, dob, gender, guardian_name,
    phone, whatsapp, email, address, city, state, country,
    course_id, batch_id, admission_date, status
  ) VALUES (
    p_user_id, v_student_code, v_adm.full_name, v_adm.dob, v_adm.gender, v_adm.guardian_name,
    v_adm.phone, v_adm.whatsapp, v_adm.email, v_adm.address, v_adm.city, v_adm.state, v_adm.country,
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
