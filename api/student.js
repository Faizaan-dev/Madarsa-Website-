import { getDbAdapter } from '../lib/db/index.mjs';
import {
  getQuery,
  readJsonBody,
  requireAuth,
  sendError,
  sendJson,
  withHandler,
} from '../lib/http.mjs';
import { validateUploadFile } from '../lib/security.mjs';
import { homeworkSubmitSchema } from '../lib/validation/schemas.mjs';

function todayKolkata() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export default withHandler(async function handler(req, res) {
  const ctx = await requireAuth(req, res, ['student']);
  if (!ctx) return;
  if (!ctx.student) return sendError(res, 403, 'Student profile not linked.', 'FORBIDDEN');

  const db = getDbAdapter();
  const q = getQuery(req);
  const resource = q.resource || 'overview';
  const student = ctx.student;

  const activeEnrollments = await db.findAll('enrollments', { student_id: student.id, status: 'active' });
  const batchIds = [...new Set([student.batch_id, ...activeEnrollments.map((e) => e.batch_id)].filter(Boolean))];

  // --- OVERVIEW / PROFILE ---
  if (resource === 'overview' && req.method === 'GET') {
    const today = todayKolkata();
    const [course, batch, sessions, schedules, attendance, homework, submissions, tests, testResults, progress, invoices, announcements, admission, idCard, tbaRows, allTeachers] =
      await Promise.all([
        student.course_id ? db.findOne('courses', { id: student.course_id }) : null,
        student.batch_id ? db.findOne('batches', { id: student.batch_id }) : null,
        batchIds.length ? db.findAll('class_sessions', { batch_id: batchIds }, { orderBy: 'session_date', ascending: true }) : [],
        batchIds.length ? db.findAll('class_schedules', { batch_id: batchIds, is_active: true }) : [],
        db.findAll('attendance', { student_id: student.id }, { orderBy: 'attendance_date', ascending: false }),
        batchIds.length ? db.findAll('homework', { batch_id: batchIds }, { orderBy: 'due_date', ascending: false }) : [],
        db.findAll('homework_submissions', { student_id: student.id }),
        batchIds.length ? db.findAll('tests', { batch_id: batchIds }) : [],
        db.findAll('test_results', { student_id: student.id }),
        db.findAll('student_progress', { student_id: student.id }, { orderBy: 'updated_at', ascending: false }),
        db.findAll('invoices', { student_id: student.id }, { orderBy: 'due_date', ascending: false }),
        db.findAll('announcements', { is_published: true }, { orderBy: 'publish_date', ascending: false }),
        db.findOne('admissions', { approved_student_id: student.id }),
        db.findOne('digital_id_cards', { student_id: student.id }),
        batchIds.length ? db.findAll('teacher_batch_assignments', { batch_id: batchIds }) : [],
        db.findAll('teachers', { status: 'active' }),
      ]);

    const assignedTeacherIds = new Set([batch?.teacher_id, ...tbaRows.map((a) => a.teacher_id)].filter(Boolean));
    // Strictly exclude private teacher phone, whatsapp, and email from student view!
    const assignedTeachers = allTeachers
      .filter((t) => assignedTeacherIds.has(t.id))
      .map((t) => ({
        id: t.id,
        teacherCode: t.teacher_code,
        fullName: t.full_name,
        roleTitle: t.role_title,
        initials: t.initials,
        qualification: t.qualification,
        experienceYears: t.experience_years || 0,
        subjects: t.subjects || (course?.name || 'Quran & Islamic Studies'),
        bio: t.bio,
      }));
    const teacher = assignedTeachers[0] || null;

    const presentCount = attendance.filter((a) => a.status === 'Present' || a.status === 'Late').length;
    const attendancePct = attendance.length ? Math.round((presentCount / attendance.length) * 100) : 100;

    const totalDue = invoices.reduce((sum, i) => sum + Math.max(0, Number(i.net_amount) - Number(i.paid_amount)), 0);
    const upcomingClasses = sessions.filter((s) => s.session_date >= today && s.status !== 'Cancelled');
    const submittedIds = new Set(submissions.map((s) => s.homework_id));
    const pendingHomework = homework.filter((h) => h.status === 'Active' && !submittedIds.has(h.id)).length;
    const hwCompletedPct = homework.length ? Math.round((submittedIds.size / homework.length) * 100) : 100;

    const nowIso = new Date().toISOString();
    const visibleAnnouncements = announcements.filter(
      (a) =>
        (!a.expires_at || a.expires_at > nowIso) &&
        (a.target_scope === 'all_students' ||
          a.target_scope === 'all_users' ||
          a.target_scope === 'public' ||
          (a.target_scope === 'course' && a.target_course_id === student.course_id) ||
          (a.target_scope === 'batch' && batchIds.includes(a.target_batch_id)) ||
          (a.target_scope === 'student' && a.target_student_id === student.id))
    );

    const totalLessons = Number(course?.total_lessons || 10);
    const lessonsCompleted = progress.filter((p) => p.is_completed || Number(p.completion_percentage) >= 100).length;
    const avgProgress = progress.length
      ? Math.round(progress.reduce((s, p) => s + Number(p.completion_percentage || 0), 0) / progress.length)
      : 0;
    const testMap = Object.fromEntries(tests.map((t) => [t.id, t]));
    const assessmentPct = testResults.length
      ? Math.round(
          testResults.reduce((s, r) => {
            const max = Number(testMap[r.test_id]?.max_marks || 100);
            return s + (max > 0 ? (Number(r.obtained_marks) / max) * 100 : 0);
          }, 0) / testResults.length
        )
      : 0;
    const certEligible =
      avgProgress >= Number(course?.min_progress_for_cert ?? 100) &&
      attendancePct >= Number(course?.min_attendance_for_cert ?? 75);

    let photoUrl = null;
    if (student.profile_photo_path) {
      photoUrl = (await db.storageGetSignedUrl({ storagePath: student.profile_photo_path, userId: ctx.userId })).url;
    }

    return sendJson(res, 200, {
      ok: true,
      today,
      profile: {
        id: student.id,
        studentCode: student.student_code,
        fullName: student.full_name,
        email: student.email,
        phone: student.phone,
        whatsapp: student.whatsapp,
        guardianName: student.guardian_name,
        address: student.address,
        photoUrl,
        admissionDate: student.admission_date,
        admissionStatus: admission?.status || 'Approved',
        admissionCode: admission?.admission_code || null,
        admissionTimeline: admission
          ? {
              submittedAt: admission.created_at,
              reviewedAt: admission.reviewed_at,
              reviewNotes: admission.review_notes,
            }
          : null,
        idCardStatus: idCard?.status || student.id_card_status || 'active',
        status: student.status,
      },
      digitalIdCard: idCard
        ? {
            cardCode: idCard.card_code,
            qrToken: idCard.qr_token,
            academicYear: idCard.academic_year,
            status: idCard.status,
            issuedAt: idCard.issued_at,
          }
        : {
            cardCode: student.student_code,
            qrToken: null,
            academicYear: '2026-2027',
            status: student.id_card_status || 'active',
            issuedAt: student.admission_date,
          },
      enrolledCourse: course ? { id: course.id, name: course.name, level: course.level, duration: course.duration, totalLessons } : null,
      assignedBatch: batch
        ? {
            id: batch.id,
            batchCode: batch.batch_code,
            name: batch.name,
            classDays: batch.class_days,
            startTime: batch.start_time,
            endTime: batch.end_time,
            timezone: batch.timezone,
            meetLink: batch.meet_link,
          }
        : null,
      assignedTeacher: teacher,
      assignedTeachers,
      timetable: schedules,
      courseProgress: {
        overallPercentage: avgProgress,
        lessonsCompleted,
        totalLessons,
        remainingLessons: Math.max(0, totalLessons - lessonsCompleted),
        homeworkPercentage: hwCompletedPct,
        assessmentPercentage: assessmentPct,
        attendancePercentage: attendancePct,
        certificateEligible: certEligible,
      },
      metrics: {
        attendancePercentage: attendancePct,
        upcomingClassesCount: upcomingClasses.length,
        pendingHomeworkCount: pendingHomework,
        upcomingExamsCount: tests.filter((t) => t.test_date >= today && t.status !== 'Published').length,
        totalFeeDue: totalDue,
        courseProgressPercentage: avgProgress,
        testCount: testResults.length,
        unreadAnnouncements: visibleAnnouncements.length,
      },
      announcements: visibleAnnouncements.slice(0, 8),
    });
  }

  // --- LIVE CLASSES & RECORDINGS ---
  if (resource === 'classes' && req.method === 'GET') {
    const today = todayKolkata();
    const [sessions, recordings, teachers] = await Promise.all([
      batchIds.length ? db.findAll('class_sessions', { batch_id: batchIds }, { orderBy: 'session_date', ascending: true }) : [],
      batchIds.length ? db.findAll('class_recordings', { batch_id: batchIds }, { orderBy: 'recorded_date', ascending: false }) : [],
      db.findAll('teachers'),
    ]);
    const tMap = Object.fromEntries(teachers.map((t) => [t.id, t.full_name]));
    const enrichedSessions = sessions.map((s) => ({ ...s, teacherName: tMap[s.teacher_id] || 'Academy Teacher' }));
    return sendJson(res, 200, {
      ok: true,
      today,
      todaysClasses: enrichedSessions.filter((s) => s.session_date === today),
      upcomingClasses: enrichedSessions.filter((s) => s.session_date >= today && s.status !== 'Completed' && s.status !== 'Cancelled'),
      completedClasses: enrichedSessions.filter((s) => s.status === 'Completed' || s.session_date < today),
      recordings,
    });
  }

  // --- ATTENDANCE (Self only) ---
  if (resource === 'attendance' && req.method === 'GET') {
    let records = await db.findAll('attendance', { student_id: student.id }, { orderBy: 'attendance_date', ascending: false });
    if (q.month) {
      records = records.filter((r) => String(r.attendance_date).startsWith(q.month));
    }
    const present = records.filter((r) => r.status === 'Present').length;
    const late = records.filter((r) => r.status === 'Late').length;
    const absent = records.filter((r) => r.status === 'Absent').length;
    const excused = records.filter((r) => r.status === 'Excused').length;
    const pct = records.length ? Math.round(((present + late) / records.length) * 100) : 100;
    return sendJson(res, 200, {
      ok: true,
      summary: { total: records.length, present, late, absent, excused, percentage: pct },
      records,
    });
  }

  // --- HOMEWORK & SUBMISSIONS ---
  if (resource === 'homework') {
    if (req.method === 'GET') {
      const [hwList, subs] = await Promise.all([
        batchIds.length ? db.findAll('homework', { batch_id: batchIds }, { orderBy: 'due_date', ascending: false }) : [],
        db.findAll('homework_submissions', { student_id: student.id }),
      ]);
      const subMap = Object.fromEntries(subs.map((s) => [s.homework_id, s]));
      const items = [];
      for (const h of hwList) {
        let attachmentUrl = null;
        if (h.attachment_path) {
          attachmentUrl = (await db.storageGetSignedUrl({ storagePath: h.attachment_path, userId: ctx.userId })).url;
        }
        items.push({
          ...h,
          attachmentUrl,
          mySubmission: subMap[h.id] || null,
        });
      }
      return sendJson(res, 200, { ok: true, homework: items });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = homeworkSubmitSchema.safeParse(body);
      if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid submission.');
      const d = parsed.data;
      const hw = await db.findOne('homework', { id: d.homeworkId });
      if (!hw || !batchIds.includes(hw.batch_id)) {
        return sendError(res, 403, 'You can only submit homework for your assigned batch.', 'FORBIDDEN');
      }

      let attachmentPath = null;
      let attachmentName = null;
      if (d.attachmentBase64 && d.attachmentName) {
        const buf = Buffer.from(d.attachmentBase64.replace(/^data:[^;]+;base64,/, ''), 'base64');
        const check = validateUploadFile(d.attachmentName, buf.length, 5);
        if (!check.ok) return sendError(res, 400, check.error);
        const saved = await db.storageSave({ folder: `submissions/${student.id}`, filename: check.safeFilename, buffer: buf });
        attachmentPath = saved.storagePath;
        attachmentName = check.safeFilename;
      }

      const isLate = todayKolkata() > hw.due_date;
      const existing = await db.findOne('homework_submissions', { homework_id: hw.id, student_id: student.id });
      if (existing) {
        const [updated] = await db.update('homework_submissions', { id: existing.id }, {
          submission_text: d.submissionText || existing.submission_text,
          attachment_path: attachmentPath || existing.attachment_path,
          attachment_name: attachmentName || existing.attachment_name,
          submitted_at: new Date().toISOString(),
          status: isLate ? 'Late' : 'Submitted',
        });
        return sendJson(res, 200, { ok: true, submission: updated });
      }

      const created = await db.insert('homework_submissions', {
        homework_id: hw.id,
        student_id: student.id,
        submission_text: d.submissionText || null,
        attachment_path: attachmentPath,
        attachment_name: attachmentName,
        status: isLate ? 'Late' : 'Submitted',
      });
      return sendJson(res, 201, { ok: true, submission: created });
    }
  }

  // --- TESTS, EXAMS, CERTIFICATES, PROGRESS, MATERIALS ---
  if (resource === 'academics') {
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const test = await db.findOne('tests', { id: body.testId });
      if (!test || !batchIds.includes(test.batch_id)) {
        return sendError(res, 403, 'You can only attempt examinations assigned to your batch.', 'FORBIDDEN');
      }
      const existingAttempt = await db.findOne('exam_attempts', { test_id: test.id, student_id: student.id });
      if (existingAttempt && existingAttempt.status !== 'In Progress') {
        return sendError(res, 409, 'You have already submitted this examination.');
      }

      const answers = body.answers && typeof body.answers === 'object' ? body.answers : {};
      let attachmentPath = existingAttempt?.attachment_path || null;
      let attachmentName = existingAttempt?.attachment_name || null;
      if (body.attachmentBase64 && body.attachmentName) {
        const buf = Buffer.from(body.attachmentBase64.replace(/^data:[^;]+;base64,/, ''), 'base64');
        const check = validateUploadFile(body.attachmentName, buf.length, 5);
        if (!check.ok) return sendError(res, 400, check.error);
        const saved = await db.storageSave({ folder: `exams/${student.id}`, filename: check.safeFilename, buffer: buf });
        attachmentPath = saved.storagePath;
        attachmentName = check.safeFilename;
      }

      if (body.action === 'save-draft') {
        if (existingAttempt) {
          const [upd] = await db.update('exam_attempts', { id: existingAttempt.id }, {
            answers_json: answers,
            attachment_path: attachmentPath,
            attachment_name: attachmentName,
            last_saved_at: new Date().toISOString(),
          });
          return sendJson(res, 200, { ok: true, attempt: upd, draftSaved: true });
        }
        const draft = await db.insert('exam_attempts', {
          test_id: test.id,
          student_id: student.id,
          answers_json: answers,
          auto_score: 0,
          manual_score: 0,
          total_score: 0,
          percentage: 0,
          passed: false,
          attachment_path: attachmentPath,
          attachment_name: attachmentName,
          status: 'In Progress',
        });
        return sendJson(res, 201, { ok: true, attempt: draft, draftSaved: true });
      }

      const questions = await db.findAll('exam_questions', { test_id: test.id }, { orderBy: 'sort_order', ascending: true });
      let autoScore = 0;
      let hasWritten = false;
      for (const qn of questions) {
        if (qn.question_type === 'mcq' || qn.question_type === 'true_false') {
          if (String(answers[qn.id] || '').trim().toLowerCase() === String(qn.correct_option || '').trim().toLowerCase()) {
            autoScore += Number(qn.marks || 0);
          }
        } else {
          hasWritten = true;
        }
      }
      const percentage = test.max_marks > 0 ? Number(((autoScore / Number(test.max_marks)) * 100).toFixed(2)) : 0;
      const passed = !hasWritten && autoScore >= Number(test.pass_marks || 0);
      const finalStatus = hasWritten ? 'Submitted' : 'Evaluated';

      let attempt;
      if (existingAttempt) {
        [attempt] = await db.update('exam_attempts', { id: existingAttempt.id }, {
          answers_json: answers,
          auto_score: autoScore,
          total_score: autoScore,
          percentage,
          passed,
          attachment_path: attachmentPath,
          attachment_name: attachmentName,
          status: finalStatus,
          submitted_at: new Date().toISOString(),
        });
      } else {
        attempt = await db.insert('exam_attempts', {
          test_id: test.id,
          student_id: student.id,
          answers_json: answers,
          auto_score: autoScore,
          manual_score: 0,
          total_score: autoScore,
          percentage,
          passed,
          attachment_path: attachmentPath,
          attachment_name: attachmentName,
          status: finalStatus,
        });
      }

      // Sync objective-only exam score to test_results
      if (!hasWritten) {
        const existingRes = await db.findOne('test_results', { test_id: test.id, student_id: student.id });
        if (!existingRes) {
          await db.insert('test_results', {
            test_id: test.id,
            student_id: student.id,
            obtained_marks: autoScore,
            remarks: passed ? 'Passed (Auto-Graded)' : 'Auto-Graded',
          });
        }
      }
      return sendJson(res, 201, { ok: true, attempt });
    }

    if (req.method === 'GET') {
      const [tests, myResults, progress, materials, questions, attempts, certs, courses] = await Promise.all([
        batchIds.length ? db.findAll('tests', { batch_id: batchIds }, { orderBy: 'test_date', ascending: false }) : [],
        db.findAll('test_results', { student_id: student.id }),
        db.findAll('student_progress', { student_id: student.id }, { orderBy: 'updated_at', ascending: false }),
        batchIds.length ? db.findAll('study_materials', { batch_id: batchIds, is_published: true }, { orderBy: 'created_at', ascending: false }) : [],
        db.findAll('exam_questions', {}, { orderBy: 'sort_order', ascending: true }),
        db.findAll('exam_attempts', { student_id: student.id }),
        db.findAll('certificates', { student_id: student.id, status: 'issued' }, { orderBy: 'issued_date', ascending: false }),
        db.findAll('courses'),
      ]);
      const resMap = Object.fromEntries(myResults.map((r) => [r.test_id, r]));
      const attMap = Object.fromEntries(attempts.map((a) => [a.test_id, a]));
      const cMap = Object.fromEntries(courses.map((c) => [c.id, c.name]));
      const enrichedMaterials = [];
      for (const m of materials) {
        let downloadUrl = m.external_url || null;
        if (m.file_path) {
          downloadUrl = (await db.storageGetSignedUrl({ storagePath: m.file_path, userId: ctx.userId })).url;
        }
        enrichedMaterials.push({ ...m, downloadUrl });
      }
      return sendJson(res, 200, {
        ok: true,
        tests: tests.map((t) => ({
          ...t,
          // Show marks/results only after publication
          myResult: t.status === 'Published' ? (resMap[t.id] || null) : null,
          myAttempt: attMap[t.id] || null,
          // Never expose correct_option until test is Published!
          questions: questions
            .filter((qn) => qn.test_id === t.id)
            .map((qn) => ({
              id: qn.id,
              question_text: qn.question_text,
              question_type: qn.question_type,
              options_json: qn.options_json,
              marks: qn.marks,
              ...(t.status === 'Published' ? { correct_option: qn.correct_option } : {}),
            })),
        })),
        progress,
        materials: enrichedMaterials,
        certificates: certs.map((c) => ({ ...c, courseName: cMap[c.course_id] || 'Islamic Studies' })),
      });
    }
  }

  // --- STUDENT FEEDBACK ---
  if (resource === 'feedback') {
    if (req.method === 'GET') {
      const items = await db.findAll('student_feedback', { student_id: student.id }, { orderBy: 'created_at', ascending: false });
      return sendJson(res, 200, { ok: true, feedback: items });
    }
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const subject = String(body.subject || '').trim();
      const message = String(body.message || '').trim();
      if (!subject || !message) return sendError(res, 400, 'Subject and message are required.');
      const created = await db.insert('student_feedback', {
        student_id: student.id,
        teacher_id: body.teacherId || null,
        course_id: body.courseId || student.course_id || null,
        batch_id: student.batch_id || null,
        category: String(body.category || 'General').trim(),
        subject,
        message,
        rating: body.rating ? Math.max(1, Math.min(5, Number(body.rating))) : null,
        is_anonymous: Boolean(body.isAnonymous),
        status: 'New',
      });
      return sendJson(res, 201, { ok: true, feedback: created });
    }
  }

  // --- FEES & RECEIPTS (Self only) ---
  if (resource === 'fees' && req.method === 'GET') {
    const [course, invoices, payments] = await Promise.all([
      student.course_id ? db.findOne('courses', { id: student.course_id }) : null,
      db.findAll('invoices', { student_id: student.id }, { orderBy: 'due_date', ascending: false }),
      db.findAll('payments', { student_id: student.id }, { orderBy: 'created_at', ascending: false }),
    ]);
    const totalDue = invoices.reduce((sum, i) => sum + Math.max(0, Number(i.net_amount) - Number(i.paid_amount)), 0);
    const totalPaid = payments.filter((p) => p.status === 'verified').reduce((sum, p) => sum + Number(p.amount), 0);
    return sendJson(res, 200, {
      ok: true,
      feeSummary: {
        admissionFee: course?.admission_fee || 0,
        monthlyFee: student.custom_monthly_fee ?? course?.monthly_fee ?? 0,
        discount: student.fee_discount || 0,
        scholarship: student.scholarship_amount || 0,
        totalDue,
        totalPaid,
      },
      invoices,
      payments,
    });
  }

  return sendError(res, 400, 'Unknown student resource.');
});
