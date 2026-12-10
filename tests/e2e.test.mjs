import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Readable } from 'node:stream';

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
      const res = {
        statusCode: 200,
        setHeader(name, value) {
          const lower = name.toLowerCase();
          if (lower === 'set-cookie') {
            if (Array.isArray(value)) setCookieHeaders.push(...value);
            else setCookieHeaders.push(value);
          } else {
            resHeaders.set(lower, value);
          }
        },
        getHeader(name) {
          return resHeaders.get(name.toLowerCase());
        },
        write(chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        },
        end(chunk) {
          if (chunk) this.write(chunk);
          if (!resolved) {
            resolved = true;
            resolve({
              status: this.statusCode,
              headers: resHeaders,
              setCookies: setCookieHeaders,
              rawText: Buffer.concat(chunks).toString('utf8'),
            });
          }
        },
      };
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
