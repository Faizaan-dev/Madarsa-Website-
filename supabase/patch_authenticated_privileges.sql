BEGIN;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Sequence table: strictly server-side / service_role only
REVOKE ALL ON public.id_sequences FROM PUBLIC, anon, authenticated;

-- Re-affirm anon strict least privilege (only 3 public catalog/config tables + safe teacher directory view)
REVOKE ALL ON
  public.profiles, public.user_roles, public.teachers, public.batches, public.students,
  public.enrollments, public.teacher_batch_assignments, public.admissions,
  public.class_schedules, public.class_sessions, public.attendance,
  public.homework, public.homework_submissions, public.tests, public.test_results,
  public.student_progress, public.study_materials, public.class_recordings,
  public.fee_structures, public.invoices, public.payments, public.donations,
  public.notifications, public.contact_messages, public.audit_logs,
  public.user_sessions, public.login_activity, public.teacher_permissions,
  public.exam_questions, public.exam_attempts, public.certificates,
  public.student_feedback, public.digital_id_cards,
  public.courses, public.announcements, public.website_settings
FROM PUBLIC, anon;

GRANT SELECT ON public.courses, public.announcements, public.website_settings TO anon;
GRANT SELECT ON public.public_teachers TO anon, authenticated, service_role;

-- authenticated: tables with FOR ALL / SELECT+INSERT+UPDATE+DELETE policies
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.profiles,
  public.user_roles,
  public.courses,
  public.teachers,
  public.batches,
  public.students,
  public.enrollments,
  public.teacher_batch_assignments,
  public.admissions,
  public.class_schedules,
  public.class_sessions,
  public.attendance,
  public.homework,
  public.tests,
  public.test_results,
  public.student_progress,
  public.study_materials,
  public.class_recordings,
  public.fee_structures,
  public.invoices,
  public.payments,
  public.donations,
  public.announcements,
  public.notifications,
  public.contact_messages,
  public.website_settings,
  public.user_sessions,
  public.login_activity,
  public.teacher_permissions,
  public.exam_questions,
  public.certificates,
  public.student_feedback,
  public.digital_id_cards
TO authenticated;

-- authenticated: tables with SELECT + INSERT + UPDATE policies only (no DELETE policy)
REVOKE ALL ON public.homework_submissions, public.exam_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.homework_submissions, public.exam_attempts TO authenticated;

-- authenticated: read-only table (audit_logs_admin_read is FOR SELECT only)
REVOKE ALL ON public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;

-- Ensure backend service_role retains full server-side access across all tables and sequences
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

COMMIT;
