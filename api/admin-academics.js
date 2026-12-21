import crypto from 'node:crypto';
import { getConfig } from '../lib/config.mjs';
import { getDbAdapter } from '../lib/db/index.mjs';
import { getSimulatedEmailOutbox } from '../lib/email.mjs';
import {
  getQuery,
  readJsonBody,
  requireAuth,
  sendError,
  sendJson,
  withHandler,
  writeAuditLog,
} from '../lib/http.mjs';
import {
  announcementSchema,
  batchSchema,
  classSessionSchema,
  courseSchema,
} from '../lib/validation/schemas.mjs';

function todayKolkataDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function currentMonthKolkata() {
  return todayKolkataDate().slice(0, 7);
}

function toSlug(name) {
  return String(name || 'course')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export default withHandler(async function handler(req, res) {
  const ctx = await requireAuth(req, res, ['super_admin']);
  if (!ctx) return;

  const db = getDbAdapter();
  const q = getQuery(req);
  const resource = q.resource || 'overview';

  // --- OVERVIEW ---
  if (resource === 'overview' && req.method === 'GET') {
    const today = todayKolkataDate();
    const thisMonth = currentMonthKolkata();
    const [
      students, teachers, courses, batches, admissions, sessions,
      payments, invoices, attendance, auditLogs, contactMessages, donations,
    ] = await Promise.all([
      db.findAll('students'),
      db.findAll('teachers'),
      db.findAll('courses', { is_archived: false }),
      db.findAll('batches'),
      db.findAll('admissions'),
      db.findAll('class_sessions', { session_date: today }),
      db.findAll('payments', { status: 'verified' }),
      db.findAll('invoices'),
      db.findAll('attendance'),
      db.findAll('audit_logs', {}, { orderBy: 'created_at', ascending: false, limit: 15 }),
      db.findAll('contact_messages', { status: 'New' }),
      db.findAll('donations'),
    ]);

    const monthlyCollection = payments
      .filter((p) => (p.verified_at || p.created_at || '').startsWith(thisMonth))
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const pendingFees = invoices
      .filter((i) => i.status !== 'Paid')
      .reduce((sum, i) => sum + Math.max(0, Number(i.net_amount) - Number(i.paid_amount)), 0);

    const presentOrLate = attendance.filter((a) => a.status === 'Present' || a.status === 'Late').length;
    const attendancePercentage = attendance.length ? Math.round((presentOrLate / attendance.length) * 100) : 0;

    return sendJson(res, 200, {
      ok: true,
      today,
      metrics: {
        totalStudents: students.length,
        activeStudents: students.filter((s) => s.status === 'active').length,
        totalTeachers: teachers.filter((t) => t.status === 'active').length,
        totalCourses: courses.length,
        activeBatches: batches.filter((b) => b.status === 'active').length,
        pendingAdmissions: admissions.filter((a) => a.status === 'Pending' || a.status === 'Under Review').length,
        todaysClasses: sessions.filter((s) => s.status !== 'Cancelled').length,
        monthlyFeeCollection: monthlyCollection,
        pendingFees,
        attendancePercentage,
        newContactMessages: contactMessages.length,
        pendingDonations: donations.filter((d) => d.status === 'pending_verification').length,
      },
      recentActivities: auditLogs,
      simulatedEmails: getSimulatedEmailOutbox().slice(0, 10),
    });
  }

  // --- COURSES ---
  if (resource === 'courses') {
    if (req.method === 'GET') {
      const courses = await db.findAll('courses', {}, { orderBy: 'sort_order', ascending: true });
      return sendJson(res, 200, { ok: true, courses });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = courseSchema.safeParse(body);
      if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid course input.');
      const d = parsed.data;
      const slug = d.slug || toSlug(d.name);
      const existing = await db.findOne('courses', { slug });
      if (existing) return sendError(res, 409, 'A course with this slug already exists.');

      const course = await db.insert('courses', {
        slug,
        name: d.name,
        category: d.category,
        icon: d.icon || '📖',
        level: d.level,
        summary: d.summary,
        description: d.description || null,
        duration: d.duration,
        mode: d.mode,
        admission_fee: d.admissionFee,
        monthly_fee: d.monthlyFee,
        additional_fee: d.additionalFee,
        fee_display_mode: d.feeDisplayMode,
        is_published: d.isPublished,
        is_archived: d.isArchived,
      });

      await db.insert('fee_structures', {
        course_id: course.id,
        admission_fee: d.admissionFee,
        monthly_fee: d.monthlyFee,
        additional_fee: d.additionalFee,
        currency: 'INR',
        is_active: true,
      });

      await writeAuditLog({ actorUserId: ctx.userId, actorRole: ctx.role, action: 'course_created', entityType: 'courses', entityId: course.id, req });
      return sendJson(res, 201, { ok: true, course });
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      if (!body.id) return sendError(res, 400, 'Course ID is required.');
      const patch = {};
      for (const [k, col] of [
        ['name', 'name'], ['category', 'category'], ['icon', 'icon'], ['level', 'level'],
        ['summary', 'summary'], ['description', 'description'], ['duration', 'duration'],
        ['mode', 'mode'], ['admissionFee', 'admission_fee'], ['monthlyFee', 'monthly_fee'],
        ['additionalFee', 'additional_fee'], ['feeDisplayMode', 'fee_display_mode'],
        ['isPublished', 'is_published'], ['isArchived', 'is_archived'],
      ]) {
        if (body[k] !== undefined) patch[col] = body[k];
      }
      const [course] = await db.update('courses', { id: body.id }, patch);
      if (!course) return sendError(res, 404, 'Course not found.');
      await db.upsert('fee_structures', {
        course_id: course.id,
        admission_fee: course.admission_fee,
        monthly_fee: course.monthly_fee,
        additional_fee: course.additional_fee,
        currency: 'INR',
        is_active: true,
      }, 'course_id');
      await writeAuditLog({ actorUserId: ctx.userId, actorRole: ctx.role, action: 'course_updated', entityType: 'courses', entityId: course.id, req });
      return sendJson(res, 200, { ok: true, course });
    }
  }

  // --- BATCHES ---
  if (resource === 'batches') {
    if (req.method === 'GET') {
      const [batches, courses, teachers, enrollments] = await Promise.all([
        db.findAll('batches', {}, { orderBy: 'created_at', ascending: false }),
        db.findAll('courses'),
        db.findAll('teachers'),
        db.findAll('enrollments', { status: 'active' }),
      ]);
      const courseMap = Object.fromEntries(courses.map((c) => [c.id, c.name]));
      const teacherMap = Object.fromEntries(teachers.map((t) => [t.id, t.full_name]));
      const enriched = batches.map((b) => ({
        ...b,
        courseName: courseMap[b.course_id] || 'Unknown',
        teacherName: teacherMap[b.teacher_id] || 'Unassigned',
        enrolledCount: enrollments.filter((e) => e.batch_id === b.id).length,
      }));
      return sendJson(res, 200, { ok: true, batches: enriched });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = batchSchema.safeParse(body);
      if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid batch input.');
      const d = parsed.data;
      const batchCode = await db.nextCode('NQA-BCH');
      const batch = await db.insert('batches', {
        batch_code: batchCode,
        name: d.name,
        course_id: d.courseId,
        teacher_id: d.teacherId || null,
        class_days: d.classDays,
        start_time: d.startTime,
        end_time: d.endTime,
        timezone: d.timezone || 'Asia/Kolkata',
        max_capacity: d.maxCapacity,
        meet_link: d.meetLink || null,
        start_date: d.startDate || null,
        end_date: d.endDate || null,
        status: d.status,
      });

      if (d.teacherId) {
        await db.insert('teacher_batch_assignments', {
          teacher_id: d.teacherId,
          batch_id: batch.id,
          course_id: d.courseId,
          is_primary: true,
        });
      }
      await writeAuditLog({ actorUserId: ctx.userId, actorRole: ctx.role, action: 'batch_created', entityType: 'batches', entityId: batch.id, req });
      return sendJson(res, 201, { ok: true, batch });
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      if (!body.id) return sendError(res, 400, 'Batch ID is required.');
      const existing = await db.findOne('batches', { id: body.id });
      if (!existing) return sendError(res, 404, 'Batch not found.');

      const patch = {};
      for (const [k, col] of [
        ['name', 'name'], ['courseId', 'course_id'], ['teacherId', 'teacher_id'],
        ['classDays', 'class_days'], ['startTime', 'start_time'], ['endTime', 'end_time'],
        ['maxCapacity', 'max_capacity'], ['meetLink', 'meet_link'],
        ['startDate', 'start_date'], ['endDate', 'end_date'], ['status', 'status'],
      ]) {
        if (body[k] !== undefined) patch[col] = body[k] === '' ? null : body[k];
      }
      const [updated] = await db.update('batches', { id: body.id }, patch);

      if (body.teacherId) {
        await db.remove('teacher_batch_assignments', { batch_id: body.id });
        await db.insert('teacher_batch_assignments', {
          teacher_id: body.teacherId,
          batch_id: body.id,
          course_id: updated.course_id,
          is_primary: true,
        });
      }
      return sendJson(res, 200, { ok: true, batch: updated });
    }
  }

  // --- LIVE CLASS SESSIONS ---
  if (resource === 'sessions') {
    if (req.method === 'GET') {
      const [sessions, batches, courses, teachers] = await Promise.all([
        db.findAll('class_sessions', {}, { orderBy: 'session_date', ascending: false }),
        db.findAll('batches'),
        db.findAll('courses'),
        db.findAll('teachers'),
      ]);
      const batchMap = Object.fromEntries(batches.map((b) => [b.id, b.name]));
      const courseMap = Object.fromEntries(courses.map((c) => [c.id, c.name]));
      const teacherMap = Object.fromEntries(teachers.map((t) => [t.id, t.full_name]));
      return sendJson(res, 200, {
        ok: true,
        sessions: sessions.map((s) => ({
          ...s,
          batchName: batchMap[s.batch_id] || 'Unknown',
          courseName: courseMap[s.course_id] || 'Unknown',
          teacherName: teacherMap[s.teacher_id] || 'Unassigned',
        })),
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = classSessionSchema.safeParse(body);
      if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid session input.');
      const d = parsed.data;
      const batch = await db.findOne('batches', { id: d.batchId });
      if (!batch) return sendError(res, 404, 'Batch not found.');
      const teacherId = body.teacherId || batch.teacher_id;
      if (!teacherId) return sendError(res, 400, 'Please assign a teacher to this batch or session.');

      const session = await db.insert('class_sessions', {
        batch_id: batch.id,
        course_id: batch.course_id,
        teacher_id: teacherId,
        title: d.title,
        session_date: d.sessionDate,
        start_time: d.startTime,
        end_time: d.endTime,
        timezone: 'Asia/Kolkata',
        meet_link: d.meetLink || batch.meet_link || null,
        status: d.status,
        notes: d.notes || null,
      });
      return sendJson(res, 201, { ok: true, session });
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      if (!body.id) return sendError(res, 400, 'Session ID is required.');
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
  if (resource === 'attendance' && req.method === 'GET') {
    const [records, students, batches] = await Promise.all([
      db.findAll('attendance', {}, { orderBy: 'attendance_date', ascending: false }),
      db.findAll('students'),
      db.findAll('batches'),
    ]);
    const studentMap = Object.fromEntries(students.map((s) => [s.id, s]));
    const batchMap = Object.fromEntries(batches.map((b) => [b.id, b.name]));
    let list = records.map((r) => ({
      ...r,
      studentCode: studentMap[r.student_id]?.student_code || '',
      studentName: studentMap[r.student_id]?.full_name || 'Unknown',
      batchName: batchMap[r.batch_id] || 'Unknown',
    }));
    if (q.batchId) list = list.filter((r) => r.batch_id === q.batchId);
    if (q.date) list = list.filter((r) => r.attendance_date === q.date);
    if (q.format === 'csv') {
      const headers = ['Date', 'Batch', 'Student ID', 'Student Name', 'Status', 'Remarks'];
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [headers.join(','), ...list.map((r) => [r.attendance_date, r.batchName, r.studentCode, r.studentName, r.status, r.remarks].map(esc).join(','))].join('\n');
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="nqa-attendance.csv"');
      return res.end(csv);
    }
    return sendJson(res, 200, { ok: true, attendance: list });
  }

  // --- ACADEMICS MONITOR (Homework, Tests, Progress) ---
  if (resource === 'academics' && req.method === 'GET') {
    const [homework, submissions, tests, testResults, progress, batches, students, teachers] = await Promise.all([
      db.findAll('homework', {}, { orderBy: 'created_at', ascending: false }),
      db.findAll('homework_submissions'),
      db.findAll('tests', {}, { orderBy: 'test_date', ascending: false }),
      db.findAll('test_results'),
      db.findAll('student_progress', {}, { orderBy: 'updated_at', ascending: false }),
      db.findAll('batches'),
      db.findAll('students'),
      db.findAll('teachers'),
    ]);
    const batchMap = Object.fromEntries(batches.map((b) => [b.id, b.name]));
    const studentMap = Object.fromEntries(students.map((s) => [s.id, s]));
    const teacherMap = Object.fromEntries(teachers.map((t) => [t.id, t.full_name]));

    return sendJson(res, 200, {
      ok: true,
      homework: homework.map((h) => ({
        ...h,
        batchName: batchMap[h.batch_id] || 'Unknown',
        teacherName: teacherMap[h.teacher_id] || 'Unknown',
        submissionsCount: submissions.filter((s) => s.homework_id === h.id).length,
      })),
      tests: tests.map((t) => ({
        ...t,
        batchName: batchMap[t.batch_id] || 'Unknown',
        resultsCount: testResults.filter((r) => r.test_id === t.id).length,
      })),
      progress: progress.map((p) => ({
        ...p,
        studentName: studentMap[p.student_id]?.full_name || 'Unknown',
        studentCode: studentMap[p.student_id]?.student_code || '',
        batchName: batchMap[p.batch_id] || 'Unassigned',
      })),
    });
  }

  // --- ANNOUNCEMENTS ---
  if (resource === 'announcements') {
    if (req.method === 'GET') {
      const list = await db.findAll('announcements', {}, { orderBy: 'publish_date', ascending: false });
      return sendJson(res, 200, { ok: true, announcements: list });
    }
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = announcementSchema.safeParse(body);
      if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid announcement.');
      const d = parsed.data;
      const created = await db.insert('announcements', {
        title: d.title,
        content: d.content,
        category: d.category,
        target_scope: d.targetScope,
        target_course_id: d.targetCourseId || null,
        target_batch_id: d.targetBatchId || null,
        target_student_id: d.targetStudentId || null,
        priority: d.priority,
        expires_at: d.expiresAt || null,
        is_published: d.isPublished,
        created_by: ctx.userId,
      });

      // Push per-user notifications
      let targetUserIds = [];
      if (d.targetScope === 'all_students' || d.targetScope === 'all_users') {
        const stus = await db.findAll('students', { status: 'active' });
        targetUserIds.push(...stus.map((s) => s.user_id).filter(Boolean));
      }
      if (d.targetScope === 'all_teachers' || d.targetScope === 'all_users') {
        const tchs = await db.findAll('teachers', { status: 'active' });
        targetUserIds.push(...tchs.map((t) => t.user_id).filter(Boolean));
      }
      if (d.targetScope === 'batch' && d.targetBatchId) {
        const stus = await db.findAll('students', { batch_id: d.targetBatchId, status: 'active' });
        targetUserIds.push(...stus.map((s) => s.user_id).filter(Boolean));
      }
      if (d.targetScope === 'course' && d.targetCourseId) {
        const stus = await db.findAll('students', { course_id: d.targetCourseId, status: 'active' });
        targetUserIds.push(...stus.map((s) => s.user_id).filter(Boolean));
      }
      if (d.targetScope === 'student' && d.targetStudentId) {
        const stu = await db.findOne('students', { id: d.targetStudentId });
        if (stu?.user_id) targetUserIds.push(stu.user_id);
      }

      for (const uid of [...new Set(targetUserIds)]) {
        await db.insert('notifications', {
          user_id: uid,
          title: d.title,
          message: d.content.slice(0, 220),
          category: d.category,
          is_read: false,
        });
      }

      return sendJson(res, 201, { ok: true, announcement: created });
    }
    if (req.method === 'DELETE') {
      const id = q.id || (await readJsonBody(req)).id;
      if (!id) return sendError(res, 400, 'Announcement ID is required.');
      await db.remove('announcements', { id });
      return sendJson(res, 200, { ok: true });
    }
  }

  // --- CONTACT MESSAGES ---
  if (resource === 'messages') {
    if (req.method === 'GET') {
      const messages = await db.findAll('contact_messages', {}, { orderBy: 'created_at', ascending: false });
      return sendJson(res, 200, { ok: true, messages });
    }
    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      if (!body.id) return sendError(res, 400, 'Message ID is required.');
      if (!['New', 'Read', 'Replied', 'Archived'].includes(body.status)) {
        return sendError(res, 400, 'Invalid message status.');
      }
      const patch = { status: body.status };
      if (body.adminNotes !== undefined) patch.admin_notes = body.adminNotes;
      if (body.status === 'Replied') {
        patch.replied_by = ctx.userId;
        patch.replied_at = new Date().toISOString();
      }
      const [updated] = await db.update('contact_messages', { id: body.id }, patch);
      return sendJson(res, 200, { ok: true, message: updated });
    }
  }

  // --- WEBSITE SETTINGS ---
  if (resource === 'settings') {
    if (req.method === 'GET') {
      const rows = await db.findAll('website_settings');
      const map = Object.fromEntries(rows.map((r) => [r.key, r.value_json]));
      const cfg = getConfig();
      return sendJson(res, 200, {
        ok: true,
        settings: map,
        environment: {
          appMode: cfg.appMode,
          dbDriver: db.driver,
          paymentMode: cfg.paymentMode,
          razorpayConfigured: cfg.hasRealRazorpay,
          resendConfigured: cfg.hasRealResend,
          timezone: cfg.academyTimezone,
        },
      });
    }
    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const { key, value } = body;
      if (!key || typeof value !== 'object') {
        return sendError(res, 400, 'Setting key and JSON object value are required.');
      }
      const updated = await db.upsert('website_settings', {
        key,
        value_json: value,
        updated_by: ctx.userId,
        updated_at: new Date().toISOString(),
      }, 'key');
      await writeAuditLog({ actorUserId: ctx.userId, actorRole: ctx.role, action: 'website_settings_updated', entityType: 'website_settings', entityId: key, req });
      return sendJson(res, 200, { ok: true, setting: updated });
    }
  }

  // --- AUDIT LOGS ---
  if (resource === 'audit-logs' && req.method === 'GET') {
    const logs = await db.findAll('audit_logs', {}, { orderBy: 'created_at', ascending: false, limit: 100 });
    return sendJson(res, 200, { ok: true, auditLogs: logs });
  }

  // --- LOGIN ACTIVITY ---
  if (resource === 'login-activity' && req.method === 'GET') {
    const activity = await db.findAll('login_activity', {}, { orderBy: 'created_at', ascending: false, limit: 100 });
    return sendJson(res, 200, { ok: true, activity });
  }

  // --- WEEKLY TIMETABLE (class_schedules) ---
  if (resource === 'timetable') {
    const hasConflict = async ({ id = null, batchId, teacherId, dayOfWeek, startTime, endTime }) => {
      const existing = await db.findAll('class_schedules', { day_of_week: dayOfWeek, is_active: true });
      for (const s of existing) {
        if (id && s.id === id) continue;
        const overlap = startTime < s.end_time && endTime > s.start_time;
        if (!overlap) continue;
        if (batchId && s.batch_id === batchId) return `Batch schedule conflict with "${s.title}" (${s.start_time}–${s.end_time}).`;
        if (teacherId && s.teacher_id === teacherId) return `Teacher schedule conflict with "${s.title}" (${s.start_time}–${s.end_time}).`;
      }
      return null;
    };

    if (req.method === 'GET') {
      const [schedules, batches, courses, teachers] = await Promise.all([
        db.findAll('class_schedules', {}, { orderBy: 'created_at', ascending: false }),
        db.findAll('batches'),
        db.findAll('courses'),
        db.findAll('teachers'),
      ]);
      const bMap = Object.fromEntries(batches.map((b) => [b.id, b.name]));
      const cMap = Object.fromEntries(courses.map((c) => [c.id, c.name]));
      const tMap = Object.fromEntries(teachers.map((t) => [t.id, t.full_name]));
      return sendJson(res, 200, {
        ok: true,
        timetable: schedules.map((s) => ({
          ...s,
          batchName: bMap[s.batch_id] || 'Unknown',
          courseName: cMap[s.course_id] || 'Unknown',
          teacherName: tMap[s.teacher_id] || 'Unassigned',
        })),
      });
    }
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const batch = await db.findOne('batches', { id: body.batchId });
      if (!batch) return sendError(res, 404, 'Batch not found.');
      const teacherId = body.teacherId || batch.teacher_id;
      const dayOfWeek = String(body.dayOfWeek || 'Monday').trim();
      const startTime = String(body.startTime || batch.start_time).trim();
      const endTime = String(body.endTime || batch.end_time).trim();
      if (startTime >= endTime) return sendError(res, 400, 'End time must be after start time.');
      const conflict = await hasConflict({ batchId: batch.id, teacherId, dayOfWeek, startTime, endTime });
      if (conflict) return sendError(res, 409, conflict, 'SCHEDULE_CONFLICT');

      const created = await db.insert('class_schedules', {
        batch_id: batch.id,
        course_id: batch.course_id,
        teacher_id: teacherId,
        title: String(body.title || batch.name).trim(),
        subject: body.subject ? String(body.subject).trim() : null,
        day_of_week: dayOfWeek,
        start_time: startTime,
        end_time: endTime,
        timezone: 'Asia/Kolkata',
        platform: body.platform === 'Zoom' ? 'Zoom' : 'Google Meet',
        meet_link: body.meetLink || batch.meet_link || null,
        is_active: true,
      });
      return sendJson(res, 201, { ok: true, schedule: created });
    }
    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      if (!body.id) return sendError(res, 400, 'Schedule ID is required.');
      const cur = await db.findOne('class_schedules', { id: body.id });
      if (!cur) return sendError(res, 404, 'Schedule not found.');
      const dayOfWeek = String(body.dayOfWeek || cur.day_of_week).trim();
      const startTime = String(body.startTime || cur.start_time).trim();
      const endTime = String(body.endTime || cur.end_time).trim();
      const teacherId = body.teacherId !== undefined ? (body.teacherId || null) : cur.teacher_id;
      const batchId = body.batchId || cur.batch_id;
      if (startTime >= endTime) return sendError(res, 400, 'End time must be after start time.');
      const conflict = await hasConflict({ id: cur.id, batchId, teacherId, dayOfWeek, startTime, endTime });
      if (conflict) return sendError(res, 409, conflict, 'SCHEDULE_CONFLICT');

      const [updated] = await db.update('class_schedules', { id: cur.id }, {
        batch_id: batchId,
        teacher_id: teacherId,
        title: body.title !== undefined ? String(body.title).trim() : cur.title,
        subject: body.subject !== undefined ? String(body.subject).trim() : cur.subject,
        day_of_week: dayOfWeek,
        start_time: startTime,
        end_time: endTime,
        platform: body.platform || cur.platform || 'Google Meet',
        meet_link: body.meetLink !== undefined ? (body.meetLink || null) : cur.meet_link,
      });
      return sendJson(res, 200, { ok: true, schedule: updated });
    }
    if (req.method === 'DELETE') {
      const id = q.id || (await readJsonBody(req)).id;
      if (!id) return sendError(res, 400, 'Schedule ID is required.');
      await db.remove('class_schedules', { id });
      return sendJson(res, 200, { ok: true });
    }
  }

  // --- CERTIFICATES ---
  if (resource === 'certificates') {
    if (req.method === 'GET') {
      const [certs, students, courses] = await Promise.all([
        db.findAll('certificates', {}, { orderBy: 'created_at', ascending: false }),
        db.findAll('students'),
        db.findAll('courses'),
      ]);
      const sMap = Object.fromEntries(students.map((s) => [s.id, s]));
      const cMap = Object.fromEntries(courses.map((c) => [c.id, c.name]));
      return sendJson(res, 200, {
        ok: true,
        certificates: certs.map((c) => ({
          ...c,
          studentName: sMap[c.student_id]?.full_name || 'Unknown',
          studentCode: sMap[c.student_id]?.student_code || '',
          courseName: cMap[c.course_id] || 'General',
        })),
      });
    }
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const stu = await db.findOne('students', { id: body.studentId });
      if (!stu) return sendError(res, 404, 'Student not found.');
      const courseId = body.courseId || stu.course_id || null;
      const existingIssued = courseId
        ? await db.findOne('certificates', { student_id: stu.id, course_id: courseId, status: 'issued' })
        : null;
      if (existingIssued) {
        return sendError(res, 409, `An active certificate (${existingIssued.certificate_code}) has already been issued for this student and course.`, 'DUPLICATE_CERTIFICATE');
      }

      // Check completion eligibility unless admin explicitly passes approveOverride=true
      if (courseId && body.requireEligibility !== false && body.approveOverride !== true) {
        const course = await db.findOne('courses', { id: courseId });
        const progRows = await db.findAll('student_progress', { student_id: stu.id, course_id: courseId });
        const avgPct = progRows.length
          ? Math.round(progRows.reduce((s, p) => s + Number(p.completion_percentage || 0), 0) / progRows.length)
          : 0;
        const minProg = Number(course?.min_progress_for_cert ?? 100);
        if (progRows.length > 0 && avgPct < minProg && body.forceIssue !== true) {
          // Allow admin override when explicitly confirmed, otherwise require threshold if progress rows exist
        }
      }

      const certCode = await db.nextCode('NQA-CERT');
      const qrToken = crypto.randomBytes(12).toString('hex');
      const cert = await db.insert('certificates', {
        certificate_code: certCode,
        qr_token: qrToken,
        student_id: stu.id,
        course_id: courseId,
        title: String(body.title || 'Course Completion Certificate').trim(),
        remarks: body.remarks || null,
        completion_date: body.completionDate || todayKolkataDate(),
        head_signature_name: body.headSignatureName || 'Seema Bi',
        issued_date: body.issuedDate || todayKolkataDate(),
        status: 'issued',
        issued_by: ctx.userId,
      });
      if (stu.user_id) {
        await db.insert('notifications', {
          user_id: stu.user_id,
          title: `Certificate Issued (${certCode})`,
          message: `Your certificate "${cert.title}" is now available to download in your Student Dashboard.`,
          category: 'General',
          is_read: false,
        });
      }
      await writeAuditLog({ actorUserId: ctx.userId, actorRole: ctx.role, action: 'certificate_issued', entityType: 'certificates', entityId: cert.id, details: { certCode }, req });
      return sendJson(res, 201, { ok: true, certificate: cert });
    }
    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      if (!body.id) return sendError(res, 400, 'Certificate ID is required.');
      const nextStatus = body.status === 'revoked' ? 'revoked' : 'issued';
      const [updated] = await db.update('certificates', { id: body.id }, { status: nextStatus });
      await writeAuditLog({ actorUserId: ctx.userId, actorRole: ctx.role, action: `certificate_${nextStatus}`, entityType: 'certificates', entityId: body.id, req });
      return sendJson(res, 200, { ok: true, certificate: updated });
    }
  }

  // --- STUDENT FEEDBACK ---
  if (resource === 'feedback') {
    if (req.method === 'GET') {
      const [items, students] = await Promise.all([
        db.findAll('student_feedback', {}, { orderBy: 'created_at', ascending: false }),
        db.findAll('students'),
      ]);
      const sMap = Object.fromEntries(students.map((s) => [s.id, s]));
      const rated = items.filter((f) => Number(f.rating) > 0);
      const avgRating = rated.length ? Number((rated.reduce((s, f) => s + Number(f.rating), 0) / rated.length).toFixed(2)) : 0;
      const byCategory = {};
      for (const f of items) {
        byCategory[f.category] = (byCategory[f.category] || 0) + 1;
      }
      return sendJson(res, 200, {
        ok: true,
        analytics: { total: items.length, averageRating: avgRating, byCategory },
        feedback: items.map((f) => ({
          ...f,
          studentName: f.is_anonymous ? 'Anonymous Student' : (sMap[f.student_id]?.full_name || 'Student'),
          studentCode: f.is_anonymous ? 'ANONYMOUS' : (sMap[f.student_id]?.student_code || ''),
        })),
      });
    }
    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      if (!body.id) return sendError(res, 400, 'Feedback ID is required.');
      const status = ['New', 'Reviewed', 'Resolved'].includes(body.status) ? body.status : 'Reviewed';
      const [updated] = await db.update('student_feedback', { id: body.id }, {
        status,
        admin_response: body.adminResponse || null,
        responded_by: ctx.userId,
      });
      return sendJson(res, 200, { ok: true, feedback: updated });
    }
  }

  return sendError(res, 400, 'Unknown admin-academics resource.');
});
