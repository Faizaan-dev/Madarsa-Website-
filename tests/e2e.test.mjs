import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Readable, Writable } from 'node:stream';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nqa-e2e-'));
process.env.APP_MODE = 'demo';
process.env.DB_DRIVER = 'sqlite';
process.env.DEMO_SQLITE_PATH = path.join(tmpDir, 'test-lms.sqlite');
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef0123456789abcdef';

const { handleHttpRequest } = await import('../server.mjs');
const { seedDemoDatabase } = await import('../scripts/seed-demo.mjs');
const { resetSqliteConnection } = await import('../lib/db/sqlite-adapter.mjs');

class CookieClient {
  constructor() {
    this.cookies = new Map();
  }
  async req(urlPath, { method = 'GET', body = undefined, headers = {} } = {}) {
    const cookieHeader = [...this.cookies.entries()].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ');
    const bodyStr = body !== undefined ? JSON.stringify(body) : '';
    const reqStream = Readable.from(bodyStr ? [Buffer.from(bodyStr)] : []);
    reqStream.url = urlPath;
    reqStream.method = method;
    reqStream.headers = {
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };
    reqStream.socket = { remoteAddress: '127.0.0.1' };

    const resHeaders = new Map();
    const setCookieHeaders = [];
    const chunks = [];
    let resolved = false;

    const resData = await new Promise((resolve, reject) => {
      const res = new Writable({
        write(chunk, _enc, cb) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          cb();
        },
        final(cb) {
          if (!resolved) {
            resolved = true;
            resolve({
              status: res.statusCode,
              headers: resHeaders,
              setCookies: setCookieHeaders,
              rawText: Buffer.concat(chunks).toString('utf8'),
            });
          }
          cb();
        },
      });
      res.statusCode = 200;
      res.setHeader = (name, value) => {
        const lower = name.toLowerCase();
        if (lower === 'set-cookie') {
          if (Array.isArray(value)) setCookieHeaders.push(...value);
          else setCookieHeaders.push(value);
        } else {
          resHeaders.set(lower, value);
        }
      };
      res.getHeader = (name) => resHeaders.get(name.toLowerCase());
      Promise.resolve(handleHttpRequest(reqStream, res)).catch(reject);
    });

    for (const sc of resData.setCookies) {
      const [pair] = sc.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const name = pair.slice(0, eq).trim();
        const val = decodeURIComponent(pair.slice(eq + 1).trim());
        if (val) this.cookies.set(name, val);
        else this.cookies.delete(name);
      }
    }
    const ct = resData.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? JSON.parse(resData.rawText) : resData.rawText;
    return { status: resData.status, data, headers: resData.headers };
  }
}

let seedSummary;

test.before(async () => {
  seedSummary = await seedDemoDatabase({ resetSqlite: true, writeCredentialsFile: false });
});

test.after(async () => {
  resetSqliteConnection();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('1. Health, Public Bootstrap & Seeded Demo Counts', async () => {
  const pub = new CookieClient();
  const health = await pub.req('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.coursesCount, 9);

  const boot = await pub.req('/api/public?action=bootstrap');
  assert.equal(boot.status, 200);
  assert.equal(boot.data.courses.length, 9);
  assert.equal(boot.data.teachers.confirmed.length, 5);
  assert.equal(boot.data.stats.students, 20);
});

test('2. Unauthorized & Cross-Role Dashboard/API Access Blocked', async () => {
  const anon = new CookieClient();
  const r1 = await anon.req('/api/admin-academics?resource=overview');
  assert.equal(r1.status, 401);

  const stu = new CookieClient();
  const loginStu = await stu.req('/api/auth?action=login', {
    method: 'POST',
    body: {
      identifier: seedSummary.studentsSample[0].studentCode,
      password: seedSummary.studentPassword,
      portalRole: 'student',
    },
  });
  assert.equal(loginStu.status, 200);

  // Student blocked from Admin & Teacher endpoints
  assert.equal((await stu.req('/api/admin-users?resource=students')).status, 403);
  assert.equal((await stu.req('/api/teacher?resource=overview')).status, 403);
});

test('3. Full End-to-End LMS Lifecycle (Admin -> Teacher -> Student -> Admission -> Fees -> Notices -> Contact -> Donation)', async () => {
  const admin = new CookieClient();
  const admLogin = await admin.req('/api/auth?action=login', {
    method: 'POST',
    body: {
      identifier: seedSummary.admin.email,
      password: seedSummary.admin.password,
      portalRole: 'super_admin',
    },
  });
  assert.equal(admLogin.status, 200);

  // Admin creates a new course
  const cRes = await admin.req('/api/admin-academics?resource=courses', {
    method: 'POST',
    body: {
      name: 'Qiraat Mastery',
      category: 'quran',
      level: 'Advanced',
      summary: 'Advanced Qiraat training.',
      duration: '1 Year',
      admissionFee: 600,
      monthlyFee: 1100,
      feeDisplayMode: 'published',
      isPublished: true,
    },
  });
  assert.equal(cRes.status, 201);
  const courseId = cRes.data.course.id;

  // Admin creates a new teacher
  const tRes = await admin.req('/api/admin-users?resource=teachers', {
    method: 'POST',
    body: {
      fullName: 'Aalima Maryam E2E',
      roleTitle: 'Qiraat Teacher',
      email: 'maryam.e2e@example.com',
      phone: '+91 9876500001',
    },
  });
  assert.equal(tRes.status, 201);
  const teacherId = tRes.data.teacher.id;
  const teacherCode = tRes.data.credentials.teacherCode;
  const teacherTempPass = tRes.data.credentials.tempPassword;

  // Admin creates a batch with capacity 2
  const bRes = await admin.req('/api/admin-academics?resource=batches', {
    method: 'POST',
    body: {
      name: 'Qiraat Morning Batch',
      courseId,
      teacherId,
      classDays: 'Mon-Fri',
      startTime: '09:00',
      endTime: '09:45',
      maxCapacity: 2,
      meetLink: 'https://meet.google.com/e2e-qiraat-room',
      status: 'active',
    },
  });
  assert.equal(bRes.status, 201);
  const batchId = bRes.data.batch.id;

  // Admin creates Student 1 in batch
  const s1Res = await admin.req('/api/admin-users?resource=students', {
    method: 'POST',
    body: {
      fullName: 'E2E Student One',
      email: 'e2e.stu1@example.com',
      phone: '+91 9876500002',
      courseId,
      batchId,
    },
  });
  assert.equal(s1Res.status, 201);
  const stu1Id = s1Res.data.student.id;
  const stu1Code = s1Res.data.credentials.studentCode;
  const stu1TempPass = s1Res.data.credentials.tempPassword;

  // Teacher logs in using Teacher ID & schedules class + marks attendance + homework + test marks
  const tch = new CookieClient();
  const tchLogin = await tch.req('/api/auth?action=login', {
    method: 'POST',
    body: { identifier: teacherCode, password: teacherTempPass, portalRole: 'teacher' },
  });
  assert.equal(tchLogin.status, 200);
  assert.equal(tchLogin.data.mustChangePassword, true);

  // First-login password change for teacher
  const tchChg = await tch.req('/api/auth?action=change-password', {
    method: 'POST',
    body: { newPassword: 'TeacherNewPassword#2026' },
  });
  assert.equal(tchChg.status, 200);

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const sessRes = await tch.req('/api/teacher?resource=sessions', {
    method: 'POST',
    body: {
      batchId,
      title: 'Qiraat Lesson 1',
      sessionDate: today,
      startTime: '09:00',
      endTime: '09:45',
      meetLink: 'https://meet.google.com/e2e-qiraat-room',
      status: 'Scheduled Time',
    },
  });
  assert.equal(sessRes.status, 201);

  const attRes = await tch.req('/api/teacher?resource=attendance', {
    method: 'POST',
    body: {
      batchId,
      attendanceDate: today,
      records: [{ studentId: stu1Id, status: 'Present', remarks: 'On time' }],
    },
  });
  assert.equal(attRes.status, 200);

  const hwRes = await tch.req('/api/teacher?resource=homework', {
    method: 'POST',
    body: {
      batchId,
      title: 'Surah Al-Fatiha Makharij',
      description: 'Practice recitation 10 times.',
      dueDate: today,
    },
  });
  assert.equal(hwRes.status, 201);
  const hwId = hwRes.data.homework.id;

  const tstRes = await tch.req('/api/teacher?resource=tests', {
    method: 'POST',
    body: { batchId, title: 'Qiraat Quiz 1', testDate: today, maxMarks: 25, passMarks: 10 },
  });
  assert.equal(tstRes.status, 201);
  const testId = tstRes.data.test.id;

  // Marks > maxMarks must be rejected
  const badMarks = await tch.req('/api/teacher?resource=tests', {
    method: 'POST',
    body: { action: 'enter-marks', testId, results: [{ studentId: stu1Id, obtainedMarks: 30 }] },
  });
  assert.equal(badMarks.status, 400);

  const goodMarks = await tch.req('/api/teacher?resource=tests', {
    method: 'POST',
    body: { action: 'enter-marks', testId, results: [{ studentId: stu1Id, obtainedMarks: 23, remarks: 'Excellent' }] },
  });
  assert.equal(goodMarks.status, 200);

  // Student 1 logs in, changes temporary password, views class, attendance, submits homework, sees test marks
  const stu1 = new CookieClient();
  const s1Login = await stu1.req('/api/auth?action=login', {
    method: 'POST',
    body: { identifier: stu1Code, password: stu1TempPass, portalRole: 'student' },
  });
  assert.equal(s1Login.status, 200);
  assert.equal(s1Login.data.mustChangePassword, true);
  assert.equal((await stu1.req('/api/auth?action=change-password', { method: 'POST', body: { newPassword: 'StudentNewPass#2026' } })).status, 200);

  const classes = await stu1.req('/api/student?resource=classes');
  assert.equal(classes.status, 200);
  assert.ok(classes.data.upcomingClasses.some((c) => c.meet_link === 'https://meet.google.com/e2e-qiraat-room'));

  const stuAtt = await stu1.req('/api/student?resource=attendance');
  assert.equal(stuAtt.data.summary.present, 1);

  const subRes = await stu1.req('/api/student?resource=homework', {
    method: 'POST',
    body: { homeworkId: hwId, submissionText: 'Completed recitation practice.' },
  });
  assert.equal(subRes.status, 201);

  const acadRes = await stu1.req('/api/student?resource=academics');
  assert.equal(acadRes.data.tests.find((t) => t.id === testId).myResult.obtained_marks, 23);

  // Public Admission -> Admin Approval -> Duplicate Prevention -> Batch Capacity Enforcement
  const pub = new CookieClient();
  const admSub = await pub.req('/api/public?action=admission', {
    method: 'POST',
    body: {
      fullName: 'Public Applicant Two',
      dob: '2014-01-15',
      gender: 'Female',
      guardianName: 'Father Two',
      phone: '+91 9812345678',
      whatsapp: '+91 9812345678',
      email: 'applicant2.e2e@example.com',
      address: 'Rampur UP',
      courseId,
      preferredMode: 'Online',
      preferredTiming: 'Morning (To Be Confirmed)',
      privacyConsent: true,
    },
  });
  assert.equal(admSub.status, 201);
  assert.match(admSub.data.admissionCode, /^NQA-ADM-\d{4}$/);

  const admsList = await admin.req('/api/admin-users?resource=admissions');
  const admRow = admsList.data.admissions.find((a) => a.admission_code === admSub.data.admissionCode);
  const appRes = await admin.req('/api/admin-users?resource=admissions', {
    method: 'PATCH',
    body: { id: admRow.id, action: 'approve', batchId },
  });
  assert.equal(appRes.status, 200);
  assert.match(appRes.data.credentials.studentCode, /^NQA-STU-\d{4}$/);

  // Repeated approval must fail
  const dupApprove = await admin.req('/api/admin-users?resource=admissions', {
    method: 'PATCH',
    body: { id: admRow.id, action: 'approve', batchId },
  });
  assert.equal(dupApprove.status, 409);

  // Batch capacity is now 2/2 -> 3rd student must be blocked
  const overCap = await admin.req('/api/admin-users?resource=students', {
    method: 'POST',
    body: {
      fullName: 'Over Capacity Student',
      email: 'overcap@example.com',
      phone: '+91 9800009999',
      courseId,
      batchId,
    },
  });
  assert.equal(overCap.status, 409);

  // Admin creates invoice -> Student pays in Test Mode -> Verified -> Receipt downloaded
  const invRes = await admin.req('/api/payments?action=create-invoice', {
    method: 'POST',
    body: { studentId: stu1Id, feeType: 'monthly', baseAmount: 1100, discountAmount: 100, dueDate: today },
  });
  assert.equal(invRes.status, 201);
  const invoiceId = invRes.data.invoice.id;

  const ordRes = await stu1.req('/api/payments?action=create-order', {
    method: 'POST',
    body: { invoiceId },
  });
  assert.equal(ordRes.status, 201);

  const verRes = await stu1.req('/api/payments?action=verify-payment', {
    method: 'POST',
    body: { paymentId: ordRes.data.paymentId, orderId: ordRes.data.order.orderId, simulateTestSuccess: true },
  });
  assert.equal(verRes.status, 200);
  assert.equal(verRes.data.invoice.status, 'Paid');

  const rcpRes = await stu1.req(`/api/payments?action=receipt&paymentId=${ordRes.data.paymentId}`);
  assert.equal(rcpRes.status, 200);
  assert.equal(rcpRes.data.receipt.amount, 1000);

  // Cross-student receipt access must be blocked (403)
  const otherStu = new CookieClient();
  await otherStu.req('/api/auth?action=login', {
    method: 'POST',
    body: { identifier: seedSummary.studentsSample[0].studentCode, password: seedSummary.studentPassword, portalRole: 'student' },
  });
  assert.equal((await otherStu.req(`/api/payments?action=receipt&paymentId=${ordRes.data.paymentId}`)).status, 403);

  // Batch-specific notice visibility isolation
  const noticeRes = await admin.req('/api/admin-academics?resource=announcements', {
    method: 'POST',
    body: {
      title: 'Qiraat Batch Only Notice',
      content: 'Extra revision tomorrow.',
      category: 'Class Update',
      targetScope: 'batch',
      targetBatchId: batchId,
    },
  });
  assert.equal(noticeRes.status, 201);
  const stu1Ov = await stu1.req('/api/student?resource=overview');
  assert.ok(stu1Ov.data.announcements.some((a) => a.title === 'Qiraat Batch Only Notice'));
  const otherOv = await otherStu.req('/api/student?resource=overview');
  assert.ok(!otherOv.data.announcements.some((a) => a.title === 'Qiraat Batch Only Notice'));

  // Contact form with interestedCourse -> Admin updates status & Contact Settings reflect publicly
  const cSub = await pub.req('/api/public?action=contact', {
    method: 'POST',
    body: {
      name: 'Parent Enquiry',
      phone: '+91 9811223344',
      email: 'parent.e2e@example.com',
      interestedCourse: 'Noorani Qaida',
      subject: 'Timing Question',
      message: 'What are morning hours?',
    },
  });
  assert.equal(cSub.status, 201);
  const msgs = await admin.req('/api/admin-academics?resource=messages');
  const savedMsg = msgs.data.messages.find((m) => m.id === cSub.data.id);
  assert.ok(savedMsg);
  assert.equal(savedMsg.interested_course, 'Noorani Qaida');

  // Admin Contact Settings update reflects on public bootstrap & receipts
  const bootBefore = await pub.req('/api/public?action=bootstrap');
  assert.equal(bootBefore.data.academyInfo.email, 'itsseemu00786@gmail.com');
  assert.equal(bootBefore.data.academyInfo.phoneNumber, '+91 8279-409447');

  const updSet = await admin.req('/api/admin-academics?resource=settings', {
    method: 'PATCH',
    body: {
      key: 'public_academy_info',
      value: {
        ...bootBefore.data.academyInfo,
        officeHours: 'Mon-Sat 8:00 AM - 8:00 PM IST',
      },
    },
  });
  assert.equal(updSet.status, 200);
  const bootAfter = await pub.req('/api/public?action=bootstrap');
  assert.equal(bootAfter.data.academyInfo.officeHours, 'Mon-Sat 8:00 AM - 8:00 PM IST');

  // Donation UPI QR pending -> Admin verifies
  const donSub = await pub.req('/api/public?action=donation', {
    method: 'POST',
    body: { amount: 500, purpose: 'general', donorName: 'Donor E2E', donorPhone: '+91 9876512345', paymentMethod: 'upi_qr', upiReference: 'UTR12345' },
  });
  assert.equal(donSub.status, 201);
  assert.equal(donSub.data.status, 'pending_verification');
  const donVer = await admin.req('/api/payments?action=verify-donation', {
    method: 'PATCH',
    body: { id: donSub.data.donationId, status: 'verified' },
  });
  assert.equal(donVer.status, 200);
  assert.equal(donVer.data.donation.status, 'verified');
});

test('4. Login Rate Limiting Enforced', async () => {
  const attacker = new CookieClient();
  let lastStatus = 0;
  for (let i = 0; i < 9; i++) {
    const res = await attacker.req('/api/auth?action=login', {
      method: 'POST',
      body: { identifier: 'ratelimit.test@example.com', password: 'wrongpassword' },
    });
    lastStatus = res.status;
  }
  assert.equal(lastStatus, 429);
});

test('5. Server-Side Sessions, Logout Invalidation, Role Spoofing Block, Back-Button Headers, Teacher Permissions, Exams, Certificates & Feedback', async () => {
  // Dashboard HTML responses include strict no-store cache headers to block back-button cached views
  const dashHtml = await new CookieClient().req('/dashboard/student/index.html');
  assert.equal(dashHtml.status, 200);
  assert.match(dashHtml.headers.get('cache-control') || '', /no-store/);

  // Student cannot spoof portalRole: 'super_admin'
  const spoof = new CookieClient();
  const spoofRes = await spoof.req('/api/auth?action=login', {
    method: 'POST',
    body: {
      identifier: seedSummary.studentsSample[0].studentCode,
      password: seedSummary.studentPassword,
      portalRole: 'super_admin',
    },
  });
  assert.equal(spoofRes.status, 403);

  // Student logs in with Remember Me, verifies session, logs out, and old session cookie is rejected (401)
  const stu = new CookieClient();
  const sLogin = await stu.req('/api/auth?action=login', {
    method: 'POST',
    body: {
      identifier: seedSummary.studentsSample[0].studentCode,
      password: seedSummary.studentPassword,
      rememberMe: true,
    },
  });
  assert.equal(sLogin.status, 200);
  const savedCookie = stu.cookies.get('nqa_session');
  assert.ok(savedCookie);

  const meBefore = await stu.req('/api/auth?action=me');
  assert.equal(meBefore.data.authenticated, true);

  const logoutRes = await stu.req('/api/auth?action=logout', { method: 'POST', body: {} });
  assert.equal(logoutRes.status, 200);

  // Replay captured pre-logout cookie — must be rejected because session row is revoked!
  const replay = new CookieClient();
  replay.cookies.set('nqa_session', savedCookie);
  const afterLogout = await replay.req('/api/student?resource=overview');
  assert.equal(afterLogout.status, 401);

  // Admin manages teacher permissions (disable can_delete_own_homework -> Teacher blocked 403)
  const admin = new CookieClient();
  await admin.req('/api/auth?action=login', {
    method: 'POST',
    body: { identifier: seedSummary.admin.email, password: seedSummary.admin.password },
  });
  const tchList = await admin.req('/api/admin-users?resource=teachers');
  const firstTch = tchList.data.teachers.find((t) => t.user_id);
  const permRes = await admin.req('/api/admin-users?resource=teachers', {
    method: 'PATCH',
    body: { id: firstTch.id, action: 'update-permissions', can_delete_own_homework: false, can_edit_attendance: true, can_publish_exam_results: true, can_manage_class_links: true },
  });
  assert.equal(permRes.status, 200);

  const tch = new CookieClient();
  await tch.req('/api/auth?action=login', {
    method: 'POST',
    body: { identifier: firstTch.teacher_code, password: seedSummary.teacherPassword },
  });
  const tchOv = await tch.req('/api/teacher?resource=overview');
  const batchId = tchOv.data.batches[0].id;
  const hwCreated = await tch.req('/api/teacher?resource=homework', {
    method: 'POST',
    body: { batchId, title: 'Temp HW', description: 'Check delete permission', dueDate: '2026-12-20' },
  });
  assert.equal(hwCreated.status, 201);
  const delBlocked = await tch.req(`/api/teacher?resource=homework&id=${hwCreated.data.homework.id}`, { method: 'DELETE' });
  assert.equal(delBlocked.status, 403);

  // Teacher creates MCQ + Written exam -> Student attempts -> Teacher evaluates -> Student views published result
  const examRes = await tch.req('/api/teacher?resource=tests', {
    method: 'POST',
    body: { batchId, title: 'Tajweed MCQ+Written Exam', testDate: '2026-12-20', examType: 'mixed', durationMinutes: 30, maxMarks: 10, passMarks: 4 },
  });
  assert.equal(examRes.status, 201);
  const examId = examRes.data.test.id;

  const q1 = await tch.req('/api/teacher?resource=tests', {
    method: 'POST',
    body: { action: 'add-question', testId: examId, questionType: 'mcq', questionText: 'How many letters in Arabic?', options: ['26', '28', '30'], correctOption: '28', marks: 5 },
  });
  const q2 = await tch.req('/api/teacher?resource=tests', {
    method: 'POST',
    body: { action: 'add-question', testId: examId, questionType: 'written', questionText: 'Define Idgham briefly.', marks: 5 },
  });
  assert.equal(q1.status, 201);
  assert.equal(q2.status, 201);

  // Student in same batch attempts exam
  const tchStus = await tch.req('/api/teacher?resource=students');
  const batchStu = tchStus.data.students[0];
  const stu2 = new CookieClient();
  await stu2.req('/api/auth?action=login', {
    method: 'POST',
    body: { identifier: batchStu.student_code, password: seedSummary.studentPassword },
  });
  const stuAcadBefore = await stu2.req('/api/student?resource=academics');
  const visibleExam = stuAcadBefore.data.tests.find((t) => t.id === examId);
  assert.equal(visibleExam.questions[0].correct_option, undefined); // Hidden before publication!

  const attemptRes = await stu2.req('/api/student?resource=academics', {
    method: 'POST',
    body: { testId: examId, answers: { [q1.data.question.id]: '28', [q2.data.question.id]: 'Merging two letters.' } },
  });
  assert.equal(attemptRes.status, 201);
  assert.equal(attemptRes.data.attempt.auto_score, 5);

  const evalRes = await tch.req('/api/teacher?resource=tests', {
    method: 'POST',
    body: { action: 'evaluate-attempt', attemptId: attemptRes.data.attempt.id, manualScore: 4, remarks: 'Well explained', publish: true },
  });
  assert.equal(evalRes.status, 200);
  assert.equal(evalRes.data.attempt.total_score, 9);

  // Student submits feedback & Admin issues then revokes certificate
  const fbRes = await stu2.req('/api/student?resource=feedback', {
    method: 'POST',
    body: { category: 'Class & Teacher', subject: 'Great class', message: 'Very clear Tajweed explanation', rating: 5 },
  });
  assert.equal(fbRes.status, 201);

  const certRes = await admin.req('/api/admin-academics?resource=certificates', {
    method: 'POST',
    body: { studentId: batchStu.id, title: 'Noorani Qaida Completion' },
  });
  assert.equal(certRes.status, 201);
  const acadWithCert = await stu2.req('/api/student?resource=academics');
  assert.ok(acadWithCert.data.certificates.some((c) => c.id === certRes.data.certificate.id));

  await admin.req('/api/admin-academics?resource=certificates', {
    method: 'PATCH',
    body: { id: certRes.data.certificate.id, status: 'revoked' },
  });
  const acadRevoked = await stu2.req('/api/student?resource=academics');
  assert.ok(!acadRevoked.data.certificates.some((c) => c.id === certRes.data.certificate.id));

  // Verify revoked certificate returns valid=false publicly
  const anonCheck = new CookieClient();
  const verifyRevoked = await anonCheck.req(
    `/api/public?action=verify&type=certificate&code=${encodeURIComponent(certRes.data.certificate.certificate_code)}`
  );
  assert.equal(verifyRevoked.status, 200);
  assert.equal(verifyRevoked.data.verification.valid, false);
});

test('6. Advanced LMS: QR ID & certificate verification, timetable conflicts, admission tracking, fee receipt details, exam draft auto-save & true_false auto-grade, anonymous feedback & teacher PII privacy', async () => {
  const admin = new CookieClient();
  await admin.req('/api/auth?action=login', {
    method: 'POST',
    body: { identifier: seedSummary.admin.email, password: seedSummary.admin.password },
  });

  // 1) Student overview includes Digital ID Card & sanitized assignedTeachers (no phone/email/whatsapp)
  const stusRes = await admin.req('/api/admin-users?resource=students');
  const activeStu = stusRes.data.students.find(
    (s) => s.status === 'active' && s.batch_id && s.user_id && s.email?.endsWith('.demo@noorequraan.academy') && s.student_code !== 'NQA-STU-0001'
  );
  assert.ok(activeStu);

  const stuClient = new CookieClient();
  const stuLogin = await stuClient.req('/api/auth?action=login', {
    method: 'POST',
    body: { identifier: activeStu.student_code, password: seedSummary.studentPassword },
  });
  assert.equal(stuLogin.status, 200);

  const ovRes = await stuClient.req('/api/student?resource=overview');
  assert.equal(ovRes.status, 200);
  assert.ok(ovRes.data.digitalIdCard?.cardCode || ovRes.data.profile?.studentCode);
  assert.ok(Array.isArray(ovRes.data.assignedTeachers));
  if (ovRes.data.assignedTeachers.length > 0) {
    assert.equal(ovRes.data.assignedTeachers[0].phone, undefined);
    assert.equal(ovRes.data.assignedTeachers[0].email, undefined);
    assert.equal(ovRes.data.assignedTeachers[0].whatsapp, undefined);
  }
  assert.ok(ovRes.data.courseProgress && typeof ovRes.data.courseProgress.overallPercentage === 'number');

  // 2) Public QR ID verification works without leaking student PII
  const anon = new CookieClient();
  const idVerify = await anon.req(
    `/api/public?action=verify&type=id&code=${encodeURIComponent(activeStu.student_code)}`
  );
  assert.equal(idVerify.status, 200);
  assert.equal(idVerify.data.verification.valid, true);
  assert.equal(idVerify.data.verification.email, undefined);
  assert.equal(idVerify.data.verification.phone, undefined);
  assert.equal(idVerify.data.verification.guardianName, undefined);
  assert.equal(idVerify.data.verification.address, undefined);

  // 3) Duplicate certificate prevention (409) & valid certificate QR verification
  const cert1 = await admin.req('/api/admin-academics?resource=certificates', {
    method: 'POST',
    body: { studentId: activeStu.id, title: 'Completion Honors', approveOverride: true },
  });
  assert.equal(cert1.status, 201);
  const certDup = await admin.req('/api/admin-academics?resource=certificates', {
    method: 'POST',
    body: { studentId: activeStu.id, title: 'Duplicate Attempt', approveOverride: true },
  });
  assert.equal(certDup.status, 409);

  const certVerify = await anon.req(
    `/api/public?action=verify&type=certificate&code=${encodeURIComponent(cert1.data.certificate.certificate_code)}`
  );
  assert.equal(certVerify.status, 200);
  assert.equal(certVerify.data.verification.valid, true);

  // 4) Weekly timetable conflict detection (409) & PATCH update
  const batchesRes = await admin.req('/api/admin-academics?resource=batches');
  const firstBatch = batchesRes.data.batches[0];
  const slot1 = await admin.req('/api/admin-academics?resource=timetable', {
    method: 'POST',
    body: {
      batchId: firstBatch.id,
      teacherId: firstBatch.teacher_id,
      dayOfWeek: 'Sunday',
      startTime: '19:00',
      endTime: '20:00',
      subject: 'Hifz Revision',
      platform: 'Zoom',
      meetLink: 'https://zoom.us/j/123456789',
    },
  });
  assert.equal(slot1.status, 201);

  const conflictSlot = await admin.req('/api/admin-academics?resource=timetable', {
    method: 'POST',
    body: {
      batchId: firstBatch.id,
      teacherId: firstBatch.teacher_id,
      dayOfWeek: 'Sunday',
      startTime: '19:30',
      endTime: '20:30',
      subject: 'Overlap Test',
    },
  });
  assert.equal(conflictSlot.status, 409);

  const patchSlot = await admin.req('/api/admin-academics?resource=timetable', {
    method: 'PATCH',
    body: { id: slot1.data.schedule.id, subject: 'Updated Hifz Revision' },
  });
  assert.equal(patchSlot.status, 200);
  assert.equal(patchSlot.data.schedule.subject, 'Updated Hifz Revision');

  // 5) Public admission status tracker enforces contact verification (403 mismatch, 200 match)
  const coursesRes = await anon.req('/api/public');
  const trackAdmSubmit = await anon.req('/api/public?action=admission', {
    method: 'POST',
    body: {
      fullName: 'Tracked Applicant',
      guardianName: 'Guardian Track',
      phone: '+91 9811223344',
      whatsapp: '+91 9811223344',
      email: 'tracker.test@example.com',
      address: 'Rampur UP',
      courseId: coursesRes.data.courses[0].id,
      preferredMode: 'Online',
      preferredTiming: 'Morning 7:00 AM',
      privacyConsent: true,
    },
  });
  assert.equal(trackAdmSubmit.status, 201);
  const admCode = trackAdmSubmit.data.admissionCode;

  const wrongTrack = await anon.req(
    `/api/public?action=track-admission&admissionCode=${encodeURIComponent(admCode)}&contact=wrong@example.com`
  );
  assert.equal(wrongTrack.status, 403);

  const okTrack = await anon.req(
    `/api/public?action=track-admission&admissionCode=${encodeURIComponent(admCode)}&contact=${encodeURIComponent('tracker.test@example.com')}`
  );
  assert.equal(okTrack.status, 200);
  assert.equal(okTrack.data.admission.status, 'Pending');

  // 6) Fee receipt returns complete breakdown (batchName, totalFeeAmount, remainingBalance, transactionId)
  const feesRes = await stuClient.req('/api/student?resource=fees');
  const verifiedPay = feesRes.data.payments.find((p) => p.status === 'verified');
  if (verifiedPay) {
    const rcpRes = await stuClient.req(`/api/payments?action=receipt&paymentId=${encodeURIComponent(verifiedPay.id)}`);
    assert.equal(rcpRes.status, 200);
    assert.ok('totalFeeAmount' in rcpRes.data.receipt);
    assert.ok('remainingBalance' in rcpRes.data.receipt);
    assert.ok('transactionId' in rcpRes.data.receipt);
    assert.ok('batchName' in rcpRes.data.receipt);
  }

  // 7) Teacher creates True/False exam -> Student saves draft -> Student submits & auto-grades True/False
  const tchList = await admin.req('/api/admin-users?resource=teachers');
  const assignedTch = tchList.data.teachers.find((t) => t.id === firstBatch.teacher_id) || tchList.data.teachers.find((t) => t.user_id);
  const stuSameBatch = stusRes.data.students.find(
    (s) => s.batch_id === firstBatch.id && s.status === 'active' && s.email?.endsWith('.demo@noorequraan.academy') && s.student_code !== 'NQA-STU-0001'
  );
  if (assignedTch && stuSameBatch) {
    const tchClient = new CookieClient();
    await tchClient.req('/api/auth?action=login', {
      method: 'POST',
      body: { identifier: assignedTch.teacher_code, password: seedSummary.teacherPassword },
    });
    const tfExam = await tchClient.req('/api/teacher?resource=tests', {
      method: 'POST',
      body: { batchId: firstBatch.id, title: 'True/False Auto-Grade Quiz', testDate: '2026-12-22', examType: 'mcq', durationMinutes: 15, maxMarks: 5, passMarks: 3 },
    });
    assert.equal(tfExam.status, 201);
    const tfQ = await tchClient.req('/api/teacher?resource=tests', {
      method: 'POST',
      body: { action: 'add-question', testId: tfExam.data.test.id, questionType: 'true_false', questionText: 'Madarsa timing is in Asia/Kolkata?', correctOption: 'True', marks: 5 },
    });
    assert.equal(tfQ.status, 201);

    const bStuClient = new CookieClient();
    await bStuClient.req('/api/auth?action=login', {
      method: 'POST',
      body: { identifier: stuSameBatch.student_code, password: seedSummary.studentPassword },
    });
    const draftRes = await bStuClient.req('/api/student?resource=academics', {
      method: 'POST',
      body: { action: 'save-draft', testId: tfExam.data.test.id, answers: { [tfQ.data.question.id]: 'True' } },
    });
    assert.equal(draftRes.status, 201);
    assert.equal(draftRes.data.draftSaved, true);

    const subExamRes = await bStuClient.req('/api/student?resource=academics', {
      method: 'POST',
      body: { testId: tfExam.data.test.id, answers: { [tfQ.data.question.id]: 'True' } },
    });
    assert.equal(subExamRes.status, 201);
    assert.equal(subExamRes.data.attempt.auto_score, 5);
    assert.equal(subExamRes.data.attempt.status, 'Evaluated');

    // 8) Anonymous student feedback hides identity from Teacher view
    const anonFb = await bStuClient.req('/api/student?resource=feedback', {
      method: 'POST',
      body: { category: 'Teaching Quality', subject: 'Helpful lessons', message: 'Anonymous praise', rating: 5, isAnonymous: true },
    });
    assert.equal(anonFb.status, 201);
    const tchFb = await tchClient.req('/api/teacher?resource=feedback');
    assert.equal(tchFb.status, 200);
    const matchFb = tchFb.data.feedback.find((f) => f.id === anonFb.data.feedback.id);
    assert.ok(matchFb);
    assert.equal(matchFb.studentName, 'Anonymous Student');
  }
});
