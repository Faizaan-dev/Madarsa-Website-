-- ============================================================================
-- Noor e Quraan Academy LMS — Non-Destructive PostgreSQL RLS & Trigger Test
-- Runs inside BEGIN ... ROLLBACK so ZERO test rows remain in your database.
-- Prerequisite: supabase/patch_authenticated_privileges.sql applied if needed.
-- Paste into Supabase SQL Editor and click Run.
-- Expected result: "Success. No rows returned" (any failed check raises ERROR).
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_admin_uid UUID := gen_random_uuid();
  v_tch1_uid  UUID := gen_random_uuid();
  v_tch2_uid  UUID := gen_random_uuid();
  v_stu1_uid  UUID := gen_random_uuid();
  v_stu2_uid  UUID := gen_random_uuid();
  v_inact_uid UUID := gen_random_uuid();
  v_adm_stu_uid UUID := gen_random_uuid();

  v_crs1_id UUID;
  v_crs2_id UUID;
  v_tch1_id UUID;
  v_tch2_id UUID;
  v_batch1_id UUID;
  v_batch2_id UUID;
  v_stu1_id UUID;
  v_stu2_id UUID;
  v_test1_id UUID;
  v_hw1_id UUID;
  v_notif1_id UUID;
  v_adm_id UUID;

  v_cnt INTEGER;
  v_bool BOOLEAN;
  v_tx JSONB;
  v_code TEXT;
  v_err BOOLEAN;
BEGIN
  -- 0. Locate seeded courses
  SELECT id INTO v_crs1_id FROM public.courses WHERE slug = 'noorani-qaida';
  SELECT id INTO v_crs2_id FROM public.courses WHERE slug = 'tajweed';
  IF v_crs1_id IS NULL OR v_crs2_id IS NULL THEN
    RAISE EXCEPTION 'Seeded courses not found. Ensure 004_seed_core_data ran.';
  END IF;

  -- 1. Insert temporary test identities (rolled back at end)
  INSERT INTO public.profiles (id, email, full_name, is_active) VALUES
    (v_admin_uid,   'rls.admin@example.invalid',  'Test Admin', TRUE),
    (v_tch1_uid,    'rls.tch1@example.invalid',   'Test Teacher 1', TRUE),
    (v_tch2_uid,    'rls.tch2@example.invalid',   'Test Teacher 2', TRUE),
    (v_stu1_uid,    'rls.stu1@example.invalid',   'Test Student 1', TRUE),
    (v_stu2_uid,    'rls.stu2@example.invalid',   'Test Student 2', TRUE),
    (v_inact_uid,   'rls.inact@example.invalid',  'Inactive Student', FALSE),
    (v_adm_stu_uid, 'rls.admstu@example.invalid', 'Admitted Applicant', TRUE);

  INSERT INTO public.user_roles (user_id, role) VALUES
    (v_admin_uid,   'super_admin'),
    (v_tch1_uid,    'teacher'),
    (v_tch2_uid,    'teacher'),
    (v_stu1_uid,    'student'),
    (v_stu2_uid,    'student'),
    (v_inact_uid,   'student'),
    (v_adm_stu_uid, 'student');

  INSERT INTO public.teachers (user_id, teacher_code, full_name, phone, email, is_public, status)
  VALUES (v_tch1_uid, 'NQA-RLS-TCH-1', 'Test Teacher 1', '+919000000001', 'rls.tch1@example.invalid', TRUE, 'active')
  RETURNING id INTO v_tch1_id;

  INSERT INTO public.teachers (user_id, teacher_code, full_name, phone, email, is_public, status)
  VALUES (v_tch2_uid, 'NQA-RLS-TCH-2', 'Test Teacher 2', '+919000000002', 'rls.tch2@example.invalid', FALSE, 'active')
  RETURNING id INTO v_tch2_id;

  INSERT INTO public.batches (batch_code, name, course_id, teacher_id, start_time, end_time, status)
  VALUES ('NQA-RLS-B1', 'RLS Batch 1', v_crs1_id, v_tch1_id, '08:00', '09:00', 'active')
  RETURNING id INTO v_batch1_id;

  INSERT INTO public.batches (batch_code, name, course_id, teacher_id, start_time, end_time, status)
  VALUES ('NQA-RLS-B2', 'RLS Batch 2', v_crs2_id, v_tch2_id, '09:00', '10:00', 'active')
  RETURNING id INTO v_batch2_id;

  INSERT INTO public.students (user_id, student_code, full_name, phone, email, course_id, batch_id, status)
  VALUES (v_stu1_uid, 'NQA-RLS-STU-1', 'Test Student 1', '+919111111111', 'rls.stu1@example.invalid', v_crs1_id, v_batch1_id, 'active')
  RETURNING id INTO v_stu1_id;

  INSERT INTO public.students (user_id, student_code, full_name, phone, email, course_id, batch_id, status)
  VALUES (v_stu2_uid, 'NQA-RLS-STU-2', 'Test Student 2', '+919222222222', 'rls.stu2@example.invalid', v_crs2_id, v_batch2_id, 'active')
  RETURNING id INTO v_stu2_id;

  INSERT INTO public.students (user_id, student_code, full_name, phone, email, course_id, batch_id, status)
  VALUES (v_inact_uid, 'NQA-RLS-STU-3', 'Inactive Student', '+919333333333', 'rls.inact@example.invalid', v_crs1_id, v_batch1_id, 'active');

  INSERT INTO public.enrollments (student_id, batch_id, course_id, status) VALUES
    (v_stu1_id, v_batch1_id, v_crs1_id, 'active'),
    (v_stu2_id, v_batch2_id, v_crs2_id, 'active');

  INSERT INTO public.tests (batch_id, course_id, teacher_id, title, test_date, max_marks, pass_marks, status)
  VALUES (v_batch1_id, v_crs1_id, v_tch1_id, 'Published RLS Quiz', CURRENT_DATE, 10, 5, 'Published')
  RETURNING id INTO v_test1_id;

  INSERT INTO public.exam_questions (test_id, question_text, question_type, options_json, correct_option, marks)
  VALUES (v_test1_id, 'Secret Answer Question', 'mcq', '["A","B"]'::jsonb, 'A', 10);

  INSERT INTO public.homework (batch_id, course_id, teacher_id, title, description, due_date, status)
  VALUES (v_batch1_id, v_crs1_id, v_tch1_id, 'RLS HW 1', 'Practice', CURRENT_DATE + 1, 'Active')
  RETURNING id INTO v_hw1_id;

  INSERT INTO public.notifications (user_id, title, message, is_read)
  VALUES (v_stu1_uid, 'Original Notice', 'Read me', FALSE)
  RETURNING id INTO v_notif1_id;

  INSERT INTO public.admissions (admission_code, full_name, phone, whatsapp, email, address, course_id, preferred_timing, privacy_consent, status)
  VALUES ('NQA-RLS-ADM-1', 'Applicant Test', '+919444444444', '+919444444444', 'rls.admstu@example.invalid', 'Rampur UP', v_crs1_id, 'Morning', TRUE, 'Pending')
  RETURNING id INTO v_adm_id;

  -- --------------------------------------------------------------------------
  -- TEST A: ANON ROLE (public catalog works; private tables denied 42501)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', 'anon', true);
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  SET LOCAL ROLE anon;

  SELECT COUNT(*) INTO v_cnt FROM public.courses;
  IF v_cnt < 9 THEN RAISE EXCEPTION 'ANON check failed: published courses unreadable'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.website_settings;
  IF v_cnt < 1 THEN RAISE EXCEPTION 'ANON check failed: public website_settings unreadable'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.public_teachers WHERE teacher_code = 'NQA-RLS-TCH-1';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'ANON check failed: public_teachers view missing public teacher'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.public_teachers WHERE teacher_code = 'NQA-RLS-TCH-2';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'ANON check failed: non-public teacher leaked in public_teachers'; END IF;

  v_err := FALSE;
  BEGIN
    PERFORM COUNT(*) FROM public.teachers;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := TRUE;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'ANON check failed: direct SELECT on public.teachers was allowed'; END IF;

  v_err := FALSE;
  BEGIN
    PERFORM COUNT(*) FROM public.exam_questions;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := TRUE;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'ANON check failed: direct SELECT on public.exam_questions was allowed'; END IF;

  v_err := FALSE;
  BEGIN
    PERFORM COUNT(*) FROM public.profiles;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := TRUE;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'ANON check failed: direct SELECT on public.profiles was allowed'; END IF;

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- TEST B: INACTIVE USER (profiles.is_active = FALSE -> 0 protected rows)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_inact_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_inact_uid::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  IF public.is_active_user() THEN RAISE EXCEPTION 'INACTIVE check failed: is_active_user() returned TRUE'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.profiles WHERE id = v_inact_uid;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'INACTIVE check failed: inactive user read own profile'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.students;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'INACTIVE check failed: inactive user read student rows'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.batches;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'INACTIVE check failed: inactive user read batches'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.notifications;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'INACTIVE check failed: inactive user read notifications'; END IF;

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- TEST C: STUDENT 1 (Batch 1)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_stu1_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_stu1_uid::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  -- Sees own student row only
  SELECT COUNT(*) INTO v_cnt FROM public.students;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'STUDENT check failed: saw % student rows instead of 1', v_cnt; END IF;

  -- Cannot read exam_questions directly (even for Published exam!)
  SELECT COUNT(*) INTO v_cnt FROM public.exam_questions;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'STUDENT check failed: student read exam_questions directly!'; END IF;

  -- Cannot read teachers table directly
  SELECT COUNT(*) INTO v_cnt FROM public.teachers;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'STUDENT check failed: student read private teachers table directly!'; END IF;

  -- student_belongs_to_batch returns FALSE for students probing another student
  v_bool := public.student_belongs_to_batch(v_stu2_id, v_batch2_id);
  IF v_bool THEN RAISE EXCEPTION 'STUDENT check failed: student_belongs_to_batch leaked membership!'; END IF;

  -- Cannot modify sensitive profile fields; CAN update preferred_language
  v_err := FALSE;
  BEGIN
    UPDATE public.profiles SET is_active = FALSE WHERE id = v_stu1_uid;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := TRUE;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'STUDENT check failed: modified profiles.is_active!'; END IF;

  UPDATE public.profiles SET preferred_language = 'ur' WHERE id = v_stu1_uid;

  -- Cannot modify notification title; CAN mark notification read
  v_err := FALSE;
  BEGIN
    UPDATE public.notifications SET title = 'Hacked Title' WHERE id = v_notif1_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := TRUE;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'STUDENT check failed: modified notification title!'; END IF;

  UPDATE public.notifications SET is_read = TRUE, read_at = NOW() WHERE id = v_notif1_id;

  -- Cannot insert self-graded homework submission; legitimate submission succeeds
  v_err := FALSE;
  BEGIN
    INSERT INTO public.homework_submissions (homework_id, student_id, submission_text, grade, status)
    VALUES (v_hw1_id, v_stu1_id, 'Ans', 'A+', 'Submitted');
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := TRUE;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'STUDENT check failed: inserted self-graded homework submission!'; END IF;

  INSERT INTO public.homework_submissions (homework_id, student_id, submission_text, status)
  VALUES (v_hw1_id, v_stu1_id, 'Legit Answer', 'Submitted');

  -- Cannot insert self-scored exam attempt; legitimate In Progress attempt succeeds
  v_err := FALSE;
  BEGIN
    INSERT INTO public.exam_attempts (test_id, student_id, auto_score, status)
    VALUES (v_test1_id, v_stu1_id, 10, 'Submitted');
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := TRUE;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'STUDENT check failed: inserted self-scored exam attempt!'; END IF;

  INSERT INTO public.exam_attempts (test_id, student_id, answers_json, status)
  VALUES (v_test1_id, v_stu1_id, '{}'::jsonb, 'In Progress');

  -- Cannot invoke next_academy_code RPC directly
  v_err := FALSE;
  BEGIN
    PERFORM public.next_academy_code('NQA-STU');
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := TRUE;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'STUDENT check failed: executed restricted next_academy_code RPC!'; END IF;

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- TEST D: TEACHER 1 (Owns Batch 1, not Batch 2)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_tch1_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_tch1_uid::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_cnt FROM public.exam_questions WHERE test_id = v_test1_id;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'TEACHER check failed: assigned teacher could not read own batch exam_questions'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.students WHERE id = v_stu2_id;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'TEACHER check failed: read unassigned student!'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.invoices;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'TEACHER check failed: teacher read invoices!'; END IF;

  -- Cannot mark attendance for Student 2 inside Batch 1; CAN mark for Student 1
  v_err := FALSE;
  BEGIN
    INSERT INTO public.attendance (batch_id, student_id, attendance_date, status)
    VALUES (v_batch1_id, v_stu2_id, CURRENT_DATE, 'Present');
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := TRUE;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'TEACHER check failed: marked attendance for unassigned student!'; END IF;

  INSERT INTO public.attendance (batch_id, student_id, attendance_date, status)
  VALUES (v_batch1_id, v_stu1_id, CURRENT_DATE, 'Present');

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- TEST E: SUPER ADMIN & approve_admission_tx BATCH/COURSE VALIDATION
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_cnt FROM public.students;
  IF v_cnt < 3 THEN RAISE EXCEPTION 'ADMIN check failed: super_admin could not read students'; END IF;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- Mismatched batch (Batch 2 belongs to Tajweed, admission is Noorani Qaida) MUST fail
  v_err := FALSE;
  BEGIN
    PERFORM public.approve_admission_tx(v_adm_id, v_adm_stu_uid, v_batch2_id, v_admin_uid, 'Mismatch test');
  EXCEPTION WHEN OTHERS THEN
    v_err := TRUE;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'ADMISSION TX check failed: mismatched course/batch was allowed!'; END IF;

  -- Valid batch MUST succeed and generate NQA-STU code
  v_tx := public.approve_admission_tx(v_adm_id, v_adm_stu_uid, v_batch1_id, v_admin_uid, 'Approved test');
  v_code := v_tx ->> 'student_code';
  IF v_code IS NULL OR v_code NOT LIKE 'NQA-STU-%' THEN
    RAISE EXCEPTION 'ADMISSION TX check failed: invalid generated student_code %', COALESCE(v_code, '<null>');
  END IF;
END;
$$;

ROLLBACK;
