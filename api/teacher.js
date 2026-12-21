import { getDbAdapter } from '../lib/db/index.mjs';
import {
  getQuery,
  getTeacherBatchIds,
  readJsonBody,
  requireAuth,
  sendError,
  sendJson,
  withHandler,
  writeAuditLog,
} from '../lib/http.mjs';
import { validateUploadFile } from '../lib/security.mjs';
import {
  attendanceMarkSchema,
  classSessionSchema,
  homeworkCreateSchema,
  testCreateSchema,
  testMarksSchema,
} from '../lib/validation/schemas.mjs';

function todayKolkata() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export default withHandler(async function handler(req, res) {
  const ctx = await requireAuth(req, res, ['teacher']);
  if (!ctx) return;
  if (!ctx.teacher) return sendError(res, 403, 'Teacher profile not linked.', 'FORBIDDEN');

  const db = getDbAdapter();
  const q = getQuery(req);
  const resource = q.resource || 'overview';
  const teacherId = ctx.teacher.id;
  const perms = ctx.teacherPermissions || {
    can_edit_attendance: true,
    can_delete_own_homework: true,
    can_publish_exam_results: true,
    can_manage_class_links: true,
    can_approve_admissions: false,
    can_issue_certificates: false,
  };
  const assignedBatchIds = await getTeacherBatchIds(teacherId);

  const assertBatchAccess = (batchId) => {
    if (!batchId || !assignedBatchIds.includes(batchId)) {
      throw Object.assign(new Error('You are not assigned to this batch.'), { statusCode: 403, code: 'FORBIDDEN' });
    }
  };

  // --- OVERVIEW ---
  if (resource === 'overview' && req.method === 'GET') {
    const today = todayKolkata();
    const [batches, courses, enrollments, sessions, homework, tests] = await Promise.all([
      assignedBatchIds.length ? db.findAll('batches', { id: assignedBatchIds }) : [],
      db.findAll('courses'),
      assignedBatchIds.length ? db.findAll('enrollments', { batch_id: assignedBatchIds, status: 'active' }) : [],
      assignedBatchIds.length ? db.findAll('class_sessions', { batch_id: assignedBatchIds }, { orderBy: 'session_date', ascending: true }) : [],
      assignedBatchIds.length ? db.findAll('homework', { batch_id: assignedBatchIds }) : [],
      assignedBatchIds.length ? db.findAll('tests', { batch_id: assignedBatchIds }) : [],
    ]);
    const courseMap = Object.fromEntries(courses.map((c) => [c.id, c.name]));
    const uniqueStudents = new Set(enrollments.map((e) => e.student_id));
    const todaysSessions = sessions.filter((s) => s.session_date === today && s.status !== 'Cancelled');
    const assignedCourses = [...new Set(batches.map((b) => courseMap[b.course_id]).filter(Boolean))];

    return sendJson(res, 200, {
      ok: true,
      today,
      teacher: ctx.teacher,
      metrics: {
        assignedCoursesCount: assignedCourses.length,
        assignedBatchesCount: batches.length,
        assignedStudentsCount: uniqueStudents.size,
        todaysClassesCount: todaysSessions.length,
        activeHomeworkCount: homework.filter((h) => h.status === 'Active').length,
        testsCount: tests.length,
      },
      assignedCourses,
      batches: batches.map((b) => ({
        ...b,
        courseName: courseMap[b.course_id] || 'Unknown',
        enrolledCount: enrollments.filter((e) => e.batch_id === b.id).length,
      })),
      todaysSessions,
    });
  }

  // --- STUDENTS IN ASSIGNED BATCHES ---
  if (resource === 'students' && req.method === 'GET') {
    if (!assignedBatchIds.length) return sendJson(res, 200, { ok: true, students: [] });
    const [enrollments, students, batches, courses] = await Promise.all([
      db.findAll('enrollments', { batch_id: assignedBatchIds, status: 'active' }),
      db.findAll('students', { status: 'active' }),
      db.findAll('batches', { id: assignedBatchIds }),
      db.findAll('courses'),
    ]);
    const batchMap = Object.fromEntries(batches.map((b) => [b.id, b.name]));
    const courseMap = Object.fromEntries(courses.map((c) => [c.id, c.name]));
    const allowedIds = new Set(enrollments.map((e) => e.student_id));
    let list = students
      .filter((s) => allowedIds.has(s.id) || assignedBatchIds.includes(s.batch_id))
      .map((s) => ({
        id: s.id,
        student_code: s.student_code,
        full_name: s.full_name,
        batch_id: s.batch_id,
        batchName: batchMap[s.batch_id] || 'Unknown',
        course_id: s.course_id,
        courseName: courseMap[s.course_id] || 'Unknown',
        status: s.status,
      }));
    if (q.batchId) {
      assertBatchAccess(q.batchId);
      list = list.filter((s) => s.batch_id === q.batchId);
    }
    return sendJson(res, 200, { ok: true, students: list });
  }

  // --- LIVE CLASS SESSIONS & MEET LINKS ---
  if (resource === 'sessions') {
    if (req.method === 'GET') {
      const sessions = assignedBatchIds.length
        ? await db.findAll('class_sessions', { batch_id: assignedBatchIds }, { orderBy: 'session_date', ascending: false })
        : [];
      const batches = assignedBatchIds.length ? await db.findAll('batches', { id: assignedBatchIds }) : [];
      const batchMap = Object.fromEntries(batches.map((b) => [b.id, b.name]));
      return sendJson(res, 200, {
        ok: true,
        sessions: sessions.map((s) => ({ ...s, batchName: batchMap[s.batch_id] || 'Unknown' })),
      });
    }
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = classSessionSchema.safeParse(body);
      if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid class session.');
      assertBatchAccess(parsed.data.batchId);
      const batch = await db.findOne('batches', { id: parsed.data.batchId });
      const created = await db.insert('class_sessions', {
        batch_id: batch.id,
        course_id: batch.course_id,
        teacher_id: teacherId,
        title: parsed.data.title,
        session_date: parsed.data.sessionDate,
        start_time: parsed.data.startTime,
        end_time: parsed.data.endTime,
        timezone: 'Asia/Kolkata',
        meet_link: parsed.data.meetLink || batch.meet_link || null,
        status: parsed.data.status,
        notes: parsed.data.notes || null,
      });
      return sendJson(res, 201, { ok: true, session: created });
    }
    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      if (!body.id) return sendError(res, 400, 'Session ID is required.');
      const existing = await db.findOne('class_sessions', { id: body.id });
      if (!existing) return sendError(res, 404, 'Session not found.');
      assertBatchAccess(existing.batch_id);
      if (body.meetLink !== undefined && !perms.can_manage_class_links) {
        return sendError(res, 403, 'You do not have permission to update class Meet links.', 'FORBIDDEN');
      }

      const patch = {};
      for (const [k, col] of [
        ['title', 'title'], ['sessionDate', 'session_date'], ['startTime', 'start_time'],
        ['endTime', 'end_time'], ['meetLink', 'meet_link'], ['status', 'status'], ['notes', 'notes'],
      ]) {
        if (body[k] !== undefined) patch[col] = body[k];
      }
      const [updated] = await db.update('class_sessions', { id: body.id }, patch);
      return sendJson(res, 200, { ok: true, session: updated });
    }
  }

  // --- ATTENDANCE ---
  if (resource === 'attendance') {
    if (req.method === 'GET') {
      if (!assignedBatchIds.length) return sendJson(res, 200, { ok: true, attendance: [] });
      const [records, students, batches] = await Promise.all([
        db.findAll('attendance', { batch_id: assignedBatchIds }, { orderBy: 'attendance_date', ascending: false }),
        db.findAll('students'),
        db.findAll('batches', { id: assignedBatchIds }),
      ]);
      const stuMap = Object.fromEntries(students.map((s) => [s.id, s]));
      const batchMap = Object.fromEntries(batches.map((b) => [b.id, b.name]));
      let list = records.map((r) => ({
        ...r,
        studentCode: stuMap[r.student_id]?.student_code || '',
        studentName: stuMap[r.student_id]?.full_name || 'Unknown',
        batchName: batchMap[r.batch_id] || 'Unknown',
      }));
      if (q.batchId) {
        assertBatchAccess(q.batchId);
        list = list.filter((r) => r.batch_id === q.batchId);
      }
      if (q.date) list = list.filter((r) => r.attendance_date === q.date);
      if (q.format === 'csv') {
        const headers = ['Date', 'Batch', 'Student ID', 'Student Name', 'Status', 'Remarks'];
        const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [headers.join(','), ...list.map((r) => [r.attendance_date, r.batchName, r.studentCode, r.studentName, r.status, r.remarks].map(esc).join(','))].join('\n');
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="teacher-attendance-report.csv"');
        return res.end(csv);
      }
      return sendJson(res, 200, { ok: true, attendance: list });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = attendanceMarkSchema.safeParse(body);
      if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid attendance input.');
      const d = parsed.data;
      assertBatchAccess(d.batchId);

      const enrollments = await db.findAll('enrollments', { batch_id: d.batchId, status: 'active' });
      const batchStudents = await db.findAll('students', { batch_id: d.batchId, status: 'active' });
      const validStudentIds = new Set([...enrollments.map((e) => e.student_id), ...batchStudents.map((s) => s.id)]);

      const saved = [];
      for (const rec of d.records) {
        if (!validStudentIds.has(rec.studentId)) {
          return sendError(res, 403, 'Student does not belong to this assigned batch.', 'FORBIDDEN');
        }
        const existing = await db.findOne('attendance', {
          batch_id: d.batchId,
          student_id: rec.studentId,
          attendance_date: d.attendanceDate,
        });
        if (existing) {
          if (!perms.can_edit_attendance) {
            return sendError(res, 403, 'Attendance editing is disabled for your account by administration.', 'FORBIDDEN');
          }
          const [upd] = await db.update('attendance', { id: existing.id }, {
            status: rec.status,
            remarks: rec.remarks || null,
            class_session_id: d.classSessionId || existing.class_session_id || null,
            marked_by: ctx.userId,
          });
          saved.push(upd);
        } else {
          const ins = await db.insert('attendance', {
            class_session_id: d.classSessionId || null,
            batch_id: d.batchId,
            student_id: rec.studentId,
            attendance_date: d.attendanceDate,
            status: rec.status,
            remarks: rec.remarks || null,
            marked_by: ctx.userId,
          });
          saved.push(ins);
        }
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.role,
        action: 'attendance_marked',
        entityType: 'attendance',
        entityId: d.batchId,
        details: { date: d.attendanceDate, count: saved.length },
        req,
      });
      return sendJson(res, 200, { ok: true, count: saved.length, records: saved });
    }
  }

  // --- HOMEWORK & SUBMISSIONS ---
  if (resource === 'homework') {
    if (req.method === 'GET') {
      if (!assignedBatchIds.length) return sendJson(res, 200, { ok: true, homework: [], submissions: [] });
      const [hw, subs, batches, students] = await Promise.all([
        db.findAll('homework', { batch_id: assignedBatchIds }, { orderBy: 'created_at', ascending: false }),
        db.findAll('homework_submissions'),
        db.findAll('batches', { id: assignedBatchIds }),
        db.findAll('students'),
      ]);
      const batchMap = Object.fromEntries(batches.map((b) => [b.id, b.name]));
      const stuMap = Object.fromEntries(students.map((s) => [s.id, s]));
      const hwIds = new Set(hw.map((h) => h.id));
      const enrichedSubs = [];
      for (const s of subs) {
        if (!hwIds.has(s.homework_id)) continue;
        let downloadUrl = null;
        if (s.attachment_path) {
          downloadUrl = (await db.storageGetSignedUrl({ storagePath: s.attachment_path, userId: ctx.userId })).url;
        }
        enrichedSubs.push({
          ...s,
          studentName: stuMap[s.student_id]?.full_name || 'Unknown',
          studentCode: stuMap[s.student_id]?.student_code || '',
          downloadUrl,
        });
      }
      return sendJson(res, 200, {
        ok: true,
        homework: hw.map((h) => ({ ...h, batchName: batchMap[h.batch_id] || 'Unknown' })),
        submissions: enrichedSubs,
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = homeworkCreateSchema.safeParse(body);
      if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid homework data.');
      const d = parsed.data;
      assertBatchAccess(d.batchId);
      const batch = await db.findOne('batches', { id: d.batchId });

      let attachmentPath = null;
      let attachmentName = null;
      if (d.attachmentBase64 && d.attachmentName) {
        const buf = Buffer.from(d.attachmentBase64.replace(/^data:[^;]+;base64,/, ''), 'base64');
        const check = validateUploadFile(d.attachmentName, buf.length, 5);
        if (!check.ok) return sendError(res, 400, check.error);
        const saved = await db.storageSave({ folder: `homework/${batch.id}`, filename: check.safeFilename, buffer: buf });
        attachmentPath = saved.storagePath;
        attachmentName = check.safeFilename;
      }

      const hw = await db.insert('homework', {
        batch_id: batch.id,
        course_id: batch.course_id,
        teacher_id: teacherId,
        title: d.title,
        description: d.description,
        due_date: d.dueDate,
        attachment_path: attachmentPath,
        attachment_name: attachmentName,
        status: 'Active',
      });
      const batchStus = await db.findAll('students', { batch_id: batch.id, status: 'active' });
      for (const st of batchStus) {
        if (st.user_id) {
          await db.insert('notifications', {
            user_id: st.user_id,
            title: `New Homework: ${hw.title}`,
            message: `Due on ${hw.due_date}. Check Homework tab to view instructions and submit.`,
            category: 'Homework',
            is_read: false,
          });
        }
      }
      return sendJson(res, 201, { ok: true, homework: hw });
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      if (body.action === 'edit-homework') {
        const hw = await db.findOne('homework', { id: body.id });
        if (!hw) return sendError(res, 404, 'Homework not found.');
        assertBatchAccess(hw.batch_id);
        if (hw.teacher_id !== teacherId) {
          return sendError(res, 403, 'You can only edit homework you created.', 'FORBIDDEN');
        }
        const patch = {};
        if (body.title !== undefined) patch.title = String(body.title).trim();
        if (body.description !== undefined) patch.description = String(body.description).trim();
        if (body.dueDate !== undefined) patch.due_date = body.dueDate;
        if (body.status !== undefined) patch.status = body.status;
        const [updated] = await db.update('homework', { id: hw.id }, patch);
        return sendJson(res, 200, { ok: true, homework: updated });
      }

      const { submissionId, feedback, grade, marks, status } = body;
      if (!submissionId) return sendError(res, 400, 'Submission ID is required.');
      const sub = await db.findOne('homework_submissions', { id: submissionId });
      if (!sub) return sendError(res, 404, 'Submission not found.');
      const hw = await db.findOne('homework', { id: sub.homework_id });
      assertBatchAccess(hw?.batch_id);
      const allowedStatuses = new Set(['Under Review', 'Reviewed', 'Graded', 'Resubmission Requested', 'Resubmission Required']);
      const nextStatus = allowedStatuses.has(status) ? status : 'Graded';
      const [updated] = await db.update('homework_submissions', { id: submissionId }, {
        feedback: feedback || null,
        grade: grade || null,
        marks: marks !== undefined && marks !== '' ? Number(marks) : sub.marks ?? null,
        status: nextStatus,
        reviewed_by: ctx.userId,
        reviewed_at: new Date().toISOString(),
      });
      const subStu = await db.findOne('students', { id: sub.student_id });
      if (subStu?.user_id) {
        await db.insert('notifications', {
          user_id: subStu.user_id,
          title: `Homework ${nextStatus}: ${hw?.title || ''}`,
          message: feedback || `Your homework status is now ${nextStatus}.`,
          category: 'Homework',
          is_read: false,
        });
      }
      return sendJson(res, 200, { ok: true, submission: updated });
    }

    if (req.method === 'DELETE') {
      if (!perms.can_delete_own_homework) {
        return sendError(res, 403, 'Deleting homework is disabled for your account.', 'FORBIDDEN');
      }
      const id = q.id || (await readJsonBody(req)).id;
      const hw = await db.findOne('homework', { id });
      if (!hw) return sendError(res, 404, 'Homework not found.');
      assertBatchAccess(hw.batch_id);
      if (hw.teacher_id !== teacherId) {
        return sendError(res, 403, 'You can only delete homework you created.', 'FORBIDDEN');
      }
      await db.remove('homework', { id });
      return sendJson(res, 200, { ok: true });
    }
  }

  // --- TESTS, EXAM QUESTIONS & ATTEMPTS ---
  if (resource === 'tests') {
    if (req.method === 'GET') {
      if (!assignedBatchIds.length) return sendJson(res, 200, { ok: true, tests: [], results: [], questions: [], attempts: [] });
      const [tests, results, batches, students, questions, attempts] = await Promise.all([
        db.findAll('tests', { batch_id: assignedBatchIds }, { orderBy: 'test_date', ascending: false }),
        db.findAll('test_results'),
        db.findAll('batches', { id: assignedBatchIds }),
        db.findAll('students'),
        db.findAll('exam_questions', {}, { orderBy: 'sort_order', ascending: true }),
        db.findAll('exam_attempts', {}, { orderBy: 'submitted_at', ascending: false }),
      ]);
      const batchMap = Object.fromEntries(batches.map((b) => [b.id, b.name]));
      const stuMap = Object.fromEntries(students.map((s) => [s.id, s]));
      const testIds = new Set(tests.map((t) => t.id));
      const filteredResults = results
        .filter((r) => testIds.has(r.test_id))
        .map((r) => ({
          ...r,
          studentName: stuMap[r.student_id]?.full_name || 'Unknown',
          studentCode: stuMap[r.student_id]?.student_code || '',
        }));

      if (q.format === 'csv') {
        const testMap = Object.fromEntries(tests.map((t) => [t.id, t]));
        const headers = ['Test', 'Date', 'Student ID', 'Student Name', 'Obtained', 'Max Marks', 'Remarks'];
        const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [
          headers.join(','),
          ...filteredResults.map((r) => {
            const t = testMap[r.test_id];
            return [t?.title, t?.test_date, r.studentCode, r.studentName, r.obtained_marks, t?.max_marks, r.remarks].map(esc).join(',');
          }),
        ].join('\n');
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="teacher-academic-report.csv"');
        return res.end(csv);
      }

      return sendJson(res, 200, {
        ok: true,
        tests: tests.map((t) => ({ ...t, batchName: batchMap[t.batch_id] || 'Unknown' })),
        results: filteredResults,
        questions: questions.filter((qn) => testIds.has(qn.test_id)),
        attempts: attempts.filter((a) => testIds.has(a.test_id)).map((a) => ({
          ...a,
          studentName: stuMap[a.student_id]?.full_name || 'Unknown',
          studentCode: stuMap[a.student_id]?.student_code || '',
        })),
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      if (body.action === 'add-question') {
        const test = await db.findOne('tests', { id: body.testId });
        if (!test) return sendError(res, 404, 'Test not found.');
        assertBatchAccess(test.batch_id);
        const validTypes = new Set(['mcq', 'true_false', 'short_answer', 'long_written', 'written', 'file_submission']);
        const qType = validTypes.has(body.questionType) ? body.questionType : 'mcq';
        const isObjective = qType === 'mcq' || qType === 'true_false';
        const options = qType === 'true_false' ? ['True', 'False'] : (isObjective && Array.isArray(body.options) ? body.options : []);
        const qn = await db.insert('exam_questions', {
          test_id: test.id,
          question_text: String(body.questionText || '').trim(),
          question_type: qType,
          options_json: options,
          correct_option: isObjective ? String(body.correctOption || '') : null,
          marks: Number(body.marks || 1),
          sort_order: Number(body.sortOrder || 0),
        });
        return sendJson(res, 201, { ok: true, question: qn });
      }

      if (body.action === 'edit-test') {
        const test = await db.findOne('tests', { id: body.testId });
        if (!test) return sendError(res, 404, 'Test not found.');
        assertBatchAccess(test.batch_id);
        const patch = {};
        if (body.title !== undefined) patch.title = String(body.title).trim();
        if (body.testDate !== undefined) patch.test_date = body.testDate;
        if (body.scheduledTime !== undefined) patch.scheduled_time = body.scheduledTime;
        if (body.durationMinutes !== undefined) patch.duration_minutes = Number(body.durationMinutes || 30);
        if (body.maxMarks !== undefined) patch.max_marks = Number(body.maxMarks);
        if (body.passMarks !== undefined) patch.pass_marks = Number(body.passMarks);
        const [updated] = await db.update('tests', { id: test.id }, patch);
        return sendJson(res, 200, { ok: true, test: updated });
      }

      if (body.action === 'evaluate-attempt') {
        const attempt = await db.findOne('exam_attempts', { id: body.attemptId });
        if (!attempt) return sendError(res, 404, 'Attempt not found.');
        const test = await db.findOne('tests', { id: attempt.test_id });
        if (!test) return sendError(res, 404, 'Test not found.');
        assertBatchAccess(test.batch_id);
        const manualScore = Math.max(0, Number(body.manualScore || 0));
        const totalScore = Math.min(Number(test.max_marks), Number(attempt.auto_score || 0) + manualScore);
        const percentage = test.max_marks > 0 ? Number(((totalScore / Number(test.max_marks)) * 100).toFixed(2)) : 0;
        const passed = totalScore >= Number(test.pass_marks || 0);
        const [updated] = await db.update('exam_attempts', { id: attempt.id }, {
          manual_score: manualScore,
          total_score: totalScore,
          percentage,
          passed,
          teacher_feedback: body.remarks || null,
          status: 'Evaluated',
          evaluated_by: ctx.userId,
          evaluated_at: new Date().toISOString(),
        });
        // Sync to test_results
        const existingRes = await db.findOne('test_results', { test_id: test.id, student_id: attempt.student_id });
        if (existingRes) {
          await db.update('test_results', { id: existingRes.id }, { obtained_marks: totalScore, remarks: body.remarks || existingRes.remarks, entered_by: ctx.userId });
        } else {
          await db.insert('test_results', { test_id: test.id, student_id: attempt.student_id, obtained_marks: totalScore, remarks: body.remarks || null, entered_by: ctx.userId });
        }
        if (body.publish && perms.can_publish_exam_results) {
          await db.update('tests', { id: test.id }, { status: 'Published' });
          const attStu = await db.findOne('students', { id: attempt.student_id });
          if (attStu?.user_id) {
            await db.insert('notifications', {
              user_id: attStu.user_id,
              title: `Exam Result Published: ${test.title}`,
              message: `Score: ${totalScore}/${test.max_marks} (${percentage}%) — ${passed ? 'Passed' : 'Needs Improvement'}.`,
              category: 'Examination',
              is_read: false,
            });
          }
        }
        return sendJson(res, 200, { ok: true, attempt: updated });
      }

      if (body.action === 'publish-test') {
        if (!perms.can_publish_exam_results) {
          return sendError(res, 403, 'Publishing exam results is restricted by administrator.', 'FORBIDDEN');
        }
        const test = await db.findOne('tests', { id: body.testId });
        if (!test) return sendError(res, 404, 'Test not found.');
        assertBatchAccess(test.batch_id);
        const [updated] = await db.update('tests', { id: test.id }, { status: 'Published' });
        return sendJson(res, 200, { ok: true, test: updated });
      }

      if (body.action === 'enter-marks') {
        const parsed = testMarksSchema.safeParse(body);
        if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid test marks input.');
        const test = await db.findOne('tests', { id: parsed.data.testId });
        if (!test) return sendError(res, 404, 'Test not found.');
        assertBatchAccess(test.batch_id);
        if (!perms.can_publish_exam_results) {
          return sendError(res, 403, 'Publishing exam results is restricted by administrator.', 'FORBIDDEN');
        }

        for (const r of parsed.data.results) {
          if (r.obtainedMarks > test.max_marks) {
            return sendError(res, 400, `Obtained marks (${r.obtainedMarks}) cannot exceed maximum marks (${test.max_marks}).`);
          }
          const existing = await db.findOne('test_results', { test_id: test.id, student_id: r.studentId });
          if (existing) {
            await db.update('test_results', { id: existing.id }, {
              obtained_marks: r.obtainedMarks,
              remarks: r.remarks || null,
              entered_by: ctx.userId,
            });
          } else {
            await db.insert('test_results', {
              test_id: test.id,
              student_id: r.studentId,
              obtained_marks: r.obtainedMarks,
              remarks: r.remarks || null,
              entered_by: ctx.userId,
            });
          }
        }
        await db.update('tests', { id: test.id }, { status: 'Published' });
        return sendJson(res, 200, { ok: true, count: parsed.data.results.length });
      }

      const parsed = testCreateSchema.safeParse(body);
      if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid test input.');
      const d = parsed.data;
      assertBatchAccess(d.batchId);
      const batch = await db.findOne('batches', { id: d.batchId });
      const created = await db.insert('tests', {
        batch_id: batch.id,
        course_id: batch.course_id,
        teacher_id: teacherId,
        title: d.title,
        description: d.description || null,
        test_date: d.testDate,
        scheduled_time: body.scheduledTime || null,
        start_at: body.startAt || null,
        end_at: body.endAt || null,
        exam_type: ['mcq', 'written', 'mixed'].includes(body.examType) ? body.examType : 'mixed',
        duration_minutes: Number(body.durationMinutes || 30),
        max_marks: d.maxMarks,
        pass_marks: Math.min(d.passMarks, d.maxMarks),
        status: d.status === 'Published' && !perms.can_publish_exam_results ? 'Completed' : d.status,
      });
      const batchStus = await db.findAll('students', { batch_id: batch.id, status: 'active' });
      for (const st of batchStus) {
        if (st.user_id) {
          await db.insert('notifications', {
            user_id: st.user_id,
            title: `Upcoming Exam: ${created.title}`,
            message: `Scheduled on ${created.test_date} (${created.duration_minutes} mins, Max ${created.max_marks} marks).`,
            category: 'Examination',
            is_read: false,
          });
        }
      }
      return sendJson(res, 201, { ok: true, test: created });
    }
  }

  // --- STUDENT PROGRESS ---
  if (resource === 'progress') {
    if (req.method === 'GET') {
      if (!assignedBatchIds.length) return sendJson(res, 200, { ok: true, progress: [] });
      const [progress, students] = await Promise.all([
        db.findAll('student_progress', { batch_id: assignedBatchIds }, { orderBy: 'updated_at', ascending: false }),
        db.findAll('students'),
      ]);
      const stuMap = Object.fromEntries(students.map((s) => [s.id, s]));
      return sendJson(res, 200, {
        ok: true,
        progress: progress.map((p) => ({
          ...p,
          studentName: stuMap[p.student_id]?.full_name || 'Unknown',
          studentCode: stuMap[p.student_id]?.student_code || '',
        })),
      });
    }
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const { studentId, batchId, lessonTitle, lessonNumber, completionPercentage, isCompleted, remarks } = body;
      assertBatchAccess(batchId);
      const stu = await db.findOne('students', { id: studentId });
      if (!stu || stu.batch_id !== batchId) return sendError(res, 403, 'Student is not in this batch.');
      const pct = Math.max(0, Math.min(100, Number(completionPercentage ?? (isCompleted ? 100 : 0))));
      const completedFlag = Boolean(isCompleted ?? pct >= 100);
      const created = await db.insert('student_progress', {
        student_id: studentId,
        course_id: stu.course_id,
        batch_id: batchId,
        lesson_title: String(lessonTitle || 'Lesson Update').trim(),
        lesson_number: Number(lessonNumber || 1),
        completion_percentage: pct,
        is_completed: completedFlag,
        completed_at: completedFlag ? new Date().toISOString() : null,
        remarks: remarks || null,
        updated_by: ctx.userId,
      });
      return sendJson(res, 201, { ok: true, progress: created });
    }
  }

  // --- STUDY MATERIALS & RECORDINGS ---
  if (resource === 'materials') {
    if (req.method === 'GET') {
      const items = assignedBatchIds.length
        ? await db.findAll('study_materials', { batch_id: assignedBatchIds }, { orderBy: 'created_at', ascending: false })
        : [];
      return sendJson(res, 200, { ok: true, materials: items });
    }
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      assertBatchAccess(body.batchId);
      const batch = await db.findOne('batches', { id: body.batchId });
      let filePath = null;
      if (body.fileBase64 && body.fileName) {
        const buf = Buffer.from(body.fileBase64.replace(/^data:[^;]+;base64,/, ''), 'base64');
        const check = validateUploadFile(body.fileName, buf.length, 5);
        if (!check.ok) return sendError(res, 400, check.error);
        filePath = (await db.storageSave({ folder: `materials/${batch.id}`, filename: check.safeFilename, buffer: buf })).storagePath;
      }
      const created = await db.insert('study_materials', {
        course_id: batch.course_id,
        batch_id: batch.id,
        teacher_id: teacherId,
        title: String(body.title || '').trim(),
        description: body.description || null,
        material_type: body.materialType || 'PDF',
        file_path: filePath,
        external_url: body.externalUrl || null,
        is_published: true,
      });
      return sendJson(res, 201, { ok: true, material: created });
    }
  }

  if (resource === 'recordings') {
    if (req.method === 'GET') {
      const items = assignedBatchIds.length
        ? await db.findAll('class_recordings', { batch_id: assignedBatchIds }, { orderBy: 'recorded_date', ascending: false })
        : [];
      return sendJson(res, 200, { ok: true, recordings: items });
    }
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      assertBatchAccess(body.batchId);
      const batch = await db.findOne('batches', { id: body.batchId });
      const created = await db.insert('class_recordings', {
        class_session_id: body.classSessionId || null,
        batch_id: batch.id,
        course_id: batch.course_id,
        teacher_id: teacherId,
        title: String(body.title || '').trim(),
        recording_url: body.recordingUrl || null,
        recorded_date: body.recordedDate || todayKolkata(),
        duration_minutes: body.durationMinutes ? Number(body.durationMinutes) : null,
      });
      return sendJson(res, 201, { ok: true, recording: created });
    }
  }

  // --- BATCH ANNOUNCEMENTS ---
  if (resource === 'announcements') {
    if (req.method === 'GET') {
      const all = await db.findAll('announcements', { is_published: true }, { orderBy: 'publish_date', ascending: false });
      const visible = all.filter(
        (a) =>
          a.target_scope === 'all_teachers' ||
          a.target_scope === 'all_users' ||
          a.target_scope === 'public' ||
          (a.target_scope === 'batch' && assignedBatchIds.includes(a.target_batch_id))
      );
      return sendJson(res, 200, { ok: true, announcements: visible });
    }
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      assertBatchAccess(body.batchId);
      const created = await db.insert('announcements', {
        title: String(body.title || '').trim(),
        content: String(body.content || '').trim(),
        category: body.category || 'Class Update',
        target_scope: 'batch',
        target_batch_id: body.batchId,
        priority: body.priority || 'normal',
        is_published: true,
        created_by: ctx.userId,
      });
      const stus = await db.findAll('students', { batch_id: body.batchId, status: 'active' });
      for (const s of stus) {
        if (s.user_id) {
          await db.insert('notifications', {
            user_id: s.user_id,
            title: created.title,
            message: created.content.slice(0, 200),
            category: created.category,
            is_read: false,
          });
        }
      }
      return sendJson(res, 201, { ok: true, announcement: created });
    }
  }

  // --- WEEKLY TIMETABLE ---
  if (resource === 'timetable' && req.method === 'GET') {
    const schedules = assignedBatchIds.length
      ? await db.findAll('class_schedules', { batch_id: assignedBatchIds, is_active: true })
      : [];
    const batches = assignedBatchIds.length ? await db.findAll('batches', { id: assignedBatchIds }) : [];
    const bMap = Object.fromEntries(batches.map((b) => [b.id, b.name]));
    return sendJson(res, 200, {
      ok: true,
      timetable: schedules.map((s) => ({ ...s, batchName: bMap[s.batch_id] || 'Unknown' })),
    });
  }

  // --- TEACHER FEEDBACK (assigned batches/classes only, anonymous identity hidden) ---
  if (resource === 'feedback' && req.method === 'GET') {
    const [allFb, students] = await Promise.all([
      db.findAll('student_feedback', {}, { orderBy: 'created_at', ascending: false }),
      db.findAll('students'),
    ]);
    const stuMap = Object.fromEntries(students.map((s) => [s.id, s]));
    const visible = allFb.filter(
      (f) =>
        f.teacher_id === teacherId ||
        (f.batch_id && assignedBatchIds.includes(f.batch_id)) ||
        (stuMap[f.student_id] && assignedBatchIds.includes(stuMap[f.student_id].batch_id))
    );
    return sendJson(res, 200, {
      ok: true,
      feedback: visible.map((f) => ({
        id: f.id,
        category: f.category,
        subject: f.subject,
        message: f.message,
        rating: f.rating,
        is_anonymous: Boolean(f.is_anonymous),
        studentName: f.is_anonymous ? 'Anonymous Student' : (stuMap[f.student_id]?.full_name || 'Student'),
        status: f.status,
        created_at: f.created_at,
      })),
    });
  }

  // --- TEACHER PROFILE (permitted self fields only) ---
  if (resource === 'profile') {
    if (req.method === 'GET') {
      return sendJson(res, 200, { ok: true, teacher: ctx.teacher, permissions: perms });
    }
    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const patch = {};
      if (body.phone !== undefined) patch.phone = String(body.phone || '').trim() || null;
      if (body.whatsapp !== undefined) patch.whatsapp = String(body.whatsapp || '').trim() || null;
      if (body.qualification !== undefined) patch.qualification = String(body.qualification || '').trim() || null;
      if (body.experienceYears !== undefined) patch.experience_years = Math.max(0, Number(body.experienceYears || 0));
      if (body.subjects !== undefined) patch.subjects = String(body.subjects || '').trim() || null;
      if (body.bio !== undefined) patch.bio = String(body.bio || '').trim() || null;
      if (body.photoBase64 && body.photoName) {
        const buf = Buffer.from(body.photoBase64.replace(/^data:[^;]+;base64,/, ''), 'base64');
        const check = validateUploadFile(body.photoName, buf.length, 3);
        if (!check.ok) return sendError(res, 400, check.error);
        const saved = await db.storageSave({ folder: `photos/teachers/${teacherId}`, filename: check.safeFilename, buffer: buf });
        patch.profile_photo_path = saved.storagePath;
      }
      const [updated] = await db.update('teachers', { id: teacherId }, patch);
      return sendJson(res, 200, { ok: true, teacher: updated });
    }
  }

  return sendError(res, 400, 'Unknown teacher resource.');
});
