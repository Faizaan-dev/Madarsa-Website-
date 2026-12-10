import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { getConfig } from '../lib/config.mjs';
import { getDbAdapter } from '../lib/db/index.mjs';
import { resetSqliteConnection } from '../lib/db/sqlite-adapter.mjs';
import { generateSecureTempPassword } from '../lib/security.mjs';

const FICTIONAL_STUDENTS = [
  ['Amina Khatoon', 'Female', '2014-05-12', 'Abdul Rahman'],
  ['Zaid Ahmad', 'Male', '2015-08-20', 'Tariq Ahmad'],
  ['Fatima Zahra', 'Female', '2013-11-03', 'Salman Ali'],
  ['Hamza Siddiqui', 'Male', '2016-02-17', 'Imran Siddiqui'],
  ['Mariyam Bi', 'Female', '2012-07-29', 'Yusuf Khan'],
  ['Bilal Raza', 'Male', '2014-09-14', 'Rashid Raza'],
  ['Ayesha Parveen', 'Female', '2011-04-06', 'Nadeem Akhtar'],
  ['Umar Farooq', 'Male', '2015-12-01', 'Farooq Ansari'],
  ['Sanaullah Khan', 'Male', '2013-03-22', 'Javed Khan'],
  ['Hafsa Ansari', 'Female', '2014-10-18', 'Rizwan Ansari'],
  ['Ibrahim Qureshi', 'Male', '2016-06-09', 'Aslam Qureshi'],
  ['Zainab Fatima', 'Female', '2012-01-25', 'Shakir Husain'],
  ['Saad Malik', 'Male', '2015-04-11', 'Faisal Malik'],
  ['Ruqayya Begum', 'Female', '2006-09-07', 'Self / Adult Learner'],
  ['Yusuf Mansoori', 'Male', '2014-08-30', 'Kamran Mansoori'],
  ['Khadija Noor', 'Female', '2013-06-15', 'Arif Noor'],
  ['Anas Usmani', 'Male', '2015-01-19', 'Khalid Usmani'],
  ['Sumayya Sheikh', 'Female', '2004-03-10', 'Self / Adult Learner'],
  ['Rayyan Mirza', 'Male', '2016-11-23', 'Danish Mirza'],
  ['Bushra Shaikh', 'Female', '2012-12-14', 'Iqbal Shaikh'],
];

const DEMO_TEACHERS = [
  { name: 'Aalima Shaishta', role: 'Quran & Noorani Qaida Teacher', initials: 'AS', slug: 'noorani-qaida', qual: 'Aalima Fazila, Tajweed Certified' },
  { name: 'Aalima Aqsa', role: 'Nazra Quran & Tajweed Teacher', initials: 'AA', slug: 'nazra-quran', qual: 'Aalima & Qaria' },
  { name: 'Aalima Sarwari', role: 'Hifz-ul-Quran Teacher', initials: 'AS', slug: 'hifz-ul-quran', qual: 'Hafiza & Aalima' },
  { name: 'Aalima Naznin', role: 'Tajweed & Tafseer Teacher', initials: 'AN', slug: 'tajweed', qual: 'Aalima Fazila' },
  { name: 'Aalima Hayat', role: 'Deeniyat & Islamic Studies Teacher', initials: 'AH', slug: 'deeniyat-islamic-studies', qual: 'Aalima & Muballigha' },
];

export async function seedDemoDatabase({ resetSqlite = true, writeCredentialsFile = true } = {}) {
  const cfg = getConfig();
  if (resetSqlite && cfg.dbDriver === 'sqlite') {
    resetSqliteConnection();
    for (const ext of ['', '-wal', '-shm']) {
      const f = `${cfg.sqlitePath}${ext}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }

  const db = getDbAdapter();

  // Check if demo admin already exists
  const existingAdmin = await db.findOne('profiles', { email: 'admin.demo@noorequraan.academy' });
  if (existingAdmin) {
    return { alreadySeeded: true };
  }

  const adminPassword = generateSecureTempPassword(12);
  const teacherPassword = generateSecureTempPassword(12);
  const studentPassword = generateSecureTempPassword(12);

  // 1. Demo Admin (Seema Bi — Principal Demo Account)
  const adminAuth = await db.authCreateUser({
    email: 'admin.demo@noorequraan.academy',
    password: adminPassword,
    fullName: 'Seema Bi (Demo Admin)',
    phone: '+91 8279409447',
    whatsapp: '+91 8279409447',
    role: 'super_admin',
    mustChangePassword: false,
  });

  // Insert Academy Head teacher profile (non-login or public display)
  await db.insert('teachers', {
    user_id: null,
    teacher_code: 'NQA-TCH-0000',
    full_name: 'Seema Bi',
    role_title: 'Founder & Principal',
    initials: 'SB',
    phone: '+91 8279409447',
    whatsapp: '+91 8279409447',
    email: 'principal@noorequraan.academy',
    qualification: 'Founder & Principal, Noor e Quraan Academy',
    bio: 'Guides academy educational direction, faculty coordination, and student character development.',
    is_head: true,
    is_public: true,
    status: 'active',
  });

  // Update courses with realistic demo fee structure (editable in admin!)
  const courses = await db.findAll('courses', {}, { orderBy: 'sort_order', ascending: true });
  const courseBySlug = Object.fromEntries(courses.map((c) => [c.slug, c]));
  const demoFees = {
    'noorani-qaida': [500, 800],
    'nazra-quran': [500, 1000],
    'hifz-ul-quran': [1000, 1500],
    'tajweed': [500, 1000],
    'tafseer-ul-quran': [500, 1200],
    'aalima-course': [1000, 1500],
    'muballigha-course': [800, 1200],
    '40-hadith-course': [400, 700],
    'deeniyat-islamic-studies': [500, 800],
  };
  for (const c of courses) {
    const [admFee, monFee] = demoFees[c.slug] || [500, 900];
    await db.update('courses', { id: c.id }, {
      admission_fee: admFee,
      monthly_fee: monFee,
      fee_display_mode: 'published',
    });
    await db.upsert('fee_structures', {
      course_id: c.id,
      admission_fee: admFee,
      monthly_fee: monFee,
      additional_fee: 0,
      currency: 'INR',
      is_active: true,
    }, 'course_id');
  }

  // 2. 5 Demo Teachers + 5 Sample Batches
  const createdTeachers = [];
  const createdBatches = [];
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const billingMonth = today.slice(0, 7);

  for (let i = 0; i < DEMO_TEACHERS.length; i++) {
    const t = DEMO_TEACHERS[i];
    const tEmail = `teacher${i + 1}.demo@noorequraan.academy`;
    const auth = await db.authCreateUser({
      email: tEmail,
      password: teacherPassword,
      fullName: t.name,
      phone: `+91 980000010${i}`,
      role: 'teacher',
      mustChangePassword: false,
    });
    const tCode = await db.nextCode('NQA-TCH');
    const teacher = await db.insert('teachers', {
      user_id: auth.userId,
      teacher_code: tCode,
      full_name: t.name,
      role_title: t.role,
      initials: t.initials,
      phone: `+91 980000010${i}`,
      email: tEmail,
      qualification: t.qual,
      is_head: false,
      is_public: true,
      status: 'active',
    });
    createdTeachers.push({ ...teacher, email: tEmail });

    const course = courseBySlug[t.slug] || courses[i];
    const bCode = await db.nextCode('NQA-BCH');
    const times = [
      ['08:00', '08:45'],
      ['10:00', '10:45'],
      ['15:00', '15:45'],
      ['17:00', '17:45'],
      ['19:30', '20:15'],
    ][i];
    const batch = await db.insert('batches', {
      batch_code: bCode,
      name: `${course.name} — Demo Batch ${i + 1}`,
      course_id: course.id,
      teacher_id: teacher.id,
      class_days: 'Mon-Fri',
      start_time: times[0],
      end_time: times[1],
      timezone: 'Asia/Kolkata',
      max_capacity: 25,
      meet_link: `https://meet.google.com/demo-nqa-${i + 1}0${i + 1}`,
      start_date: '2026-01-01',
      status: 'active',
    });
    await db.insert('teacher_batch_assignments', {
      teacher_id: teacher.id,
      batch_id: batch.id,
      course_id: course.id,
      is_primary: true,
    });
    createdBatches.push(batch);

    // Class sessions (today, tomorrow, yesterday completed)
    await db.insert('class_sessions', {
      batch_id: batch.id,
      course_id: course.id,
      teacher_id: teacher.id,
      title: `${course.name} Live Session (Today)`,
      session_date: today,
      start_time: times[0],
      end_time: times[1],
      timezone: 'Asia/Kolkata',
      meet_link: batch.meet_link,
      status: 'Scheduled Time',
      notes: 'Demo scheduled class session (Asia/Kolkata).',
    });
    await db.insert('class_sessions', {
      batch_id: batch.id,
      course_id: course.id,
      teacher_id: teacher.id,
      title: `${course.name} Revision Session`,
      session_date: tomorrow,
      start_time: times[0],
      end_time: times[1],
      timezone: 'Asia/Kolkata',
      meet_link: batch.meet_link,
      status: 'Upcoming',
    });
    const completedSess = await db.insert('class_sessions', {
      batch_id: batch.id,
      course_id: course.id,
      teacher_id: teacher.id,
      title: `${course.name} Previous Lesson`,
      session_date: yesterday,
      start_time: times[0],
      end_time: times[1],
      timezone: 'Asia/Kolkata',
      meet_link: batch.meet_link,
      status: 'Completed',
    });
    await db.insert('class_recordings', {
      class_session_id: completedSess.id,
      batch_id: batch.id,
      course_id: course.id,
      teacher_id: teacher.id,
      title: `${course.name} Recording (Demo)`,
      recording_url: 'https://drive.google.com/file/d/demo-recording-placeholder',
      recorded_date: yesterday,
      duration_minutes: 45,
    });
    await db.insert('study_materials', {
      course_id: course.id,
      batch_id: batch.id,
      teacher_id: teacher.id,
      title: `${course.name} — Lesson Guide (Demo)`,
      description: 'Sample study notes and practice sheet for demo batch.',
      material_type: 'Link',
      external_url: 'https://noorequraan.academy/demo-guide',
      is_published: true,
    });
  }

  // 3. 20 Fictional Demo Students distributed across the 5 batches
  const createdStudents = [];
  for (let i = 0; i < FICTIONAL_STUDENTS.length; i++) {
    const [fullName, gender, dob, guardianName] = FICTIONAL_STUDENTS[i];
    const batch = createdBatches[i % createdBatches.length];
    const sEmail = `student${i + 1}.demo@noorequraan.academy`;
    const auth = await db.authCreateUser({
      email: sEmail,
      password: studentPassword,
      fullName: `${fullName} (Demo)`,
      phone: `+91 9700000${String(100 + i)}`,
      role: 'student',
      mustChangePassword: false,
    });
    const sCode = await db.nextCode('NQA-STU');
    const student = await db.insert('students', {
      user_id: auth.userId,
      student_code: sCode,
      full_name: `${fullName} (Demo)`,
      dob,
      gender,
      guardian_name: guardianName,
      phone: `+91 9700000${String(100 + i)}`,
      whatsapp: `+91 9700000${String(100 + i)}`,
      email: sEmail,
      address: 'Demo Address, Rampur',
      city: 'Rampur',
      state: 'Uttar Pradesh',
      country: 'India',
      course_id: batch.course_id,
      batch_id: batch.id,
      admission_date: '2026-01-05',
      status: 'active',
    });
    await db.insert('enrollments', {
      student_id: student.id,
      batch_id: batch.id,
      course_id: batch.course_id,
      status: 'active',
    });
    createdStudents.push(student);

    // Sample Attendance (2 days)
    await db.insert('attendance', {
      batch_id: batch.id,
      student_id: student.id,
      attendance_date: yesterday,
      status: i % 5 === 0 ? 'Late' : 'Present',
      marked_by: adminAuth.userId,
    });
    await db.insert('attendance', {
      batch_id: batch.id,
      student_id: student.id,
      attendance_date: today,
      status: i % 7 === 0 ? 'Absent' : 'Present',
      marked_by: adminAuth.userId,
    });

    // Sample Progress
    await db.insert('student_progress', {
      student_id: student.id,
      course_id: batch.course_id,
      batch_id: batch.id,
      lesson_title: 'Unit 2 — Tajweed & Articulation Practice (Demo)',
      completion_percentage: 45 + ((i * 7) % 45),
      remarks: 'Consistent progress in daily recitation.',
      updated_by: adminAuth.userId,
    });

    // Sample Invoice + Payment (half paid, half pending)
    const course = courses.find((c) => c.id === batch.course_id);
    const feeAmt = Number(course?.monthly_fee || 800);
    const invCode = await db.nextCode('NQA-INV');
    const isPaid = i % 2 === 0;
    const inv = await db.insert('invoices', {
      invoice_code: invCode,
      student_id: student.id,
      course_id: batch.course_id,
      batch_id: batch.id,
      fee_type: 'monthly',
      billing_month: billingMonth,
      base_amount: feeAmt,
      net_amount: feeAmt,
      paid_amount: isPaid ? feeAmt : 0,
      due_date: `${billingMonth}-15`,
      status: isPaid ? 'Paid' : 'Pending',
      created_by: adminAuth.userId,
    });
    if (isPaid) {
      const rcpCode = await db.nextCode('NQA-RCP');
      await db.insert('payments', {
        receipt_code: rcpCode,
        invoice_id: inv.id,
        student_id: student.id,
        amount: feeAmt,
        currency: 'INR',
        payment_method: 'upi',
        status: 'verified',
        verified_by: adminAuth.userId,
        verified_at: new Date().toISOString(),
      });
    }
  }

  // 4. Sample Homework, Submissions, Tests & Results per batch
  for (let i = 0; i < createdBatches.length; i++) {
    const b = createdBatches[i];
    const t = createdTeachers[i];
    const hw = await db.insert('homework', {
      batch_id: b.id,
      course_id: b.course_id,
      teacher_id: t.id,
      title: `Weekly Practice Assignment ${i + 1} (Demo)`,
      description: 'Practice lesson recitation 5 times and submit your written notes.',
      due_date: tomorrow,
      status: 'Active',
    });

    const batchStudents = createdStudents.filter((s) => s.batch_id === b.id);
    if (batchStudents[0]) {
      await db.insert('homework_submissions', {
        homework_id: hw.id,
        student_id: batchStudents[0].id,
        submission_text: 'Completed recitation practice and revised Makharij notes.',
        status: 'Reviewed',
        feedback: 'MashaAllah, very good effort!',
        grade: 'A',
        reviewed_by: adminAuth.userId,
        reviewed_at: new Date().toISOString(),
      });
    }

    const test = await db.insert('tests', {
      batch_id: b.id,
      course_id: b.course_id,
      teacher_id: t.id,
      title: `Monthly Assessment ${i + 1} (Demo)`,
      description: 'Oral recitation & foundational quiz.',
      test_date: yesterday,
      max_marks: 50,
      pass_marks: 20,
      status: 'Published',
    });
    for (let j = 0; j < batchStudents.length; j++) {
      await db.insert('test_results', {
        test_id: test.id,
        student_id: batchStudents[j].id,
        obtained_marks: 38 + ((j * 3) % 12),
        remarks: 'Good recitation accuracy',
        entered_by: adminAuth.userId,
      });
    }
  }

  // 5. Sample Announcements
  await db.insert('announcements', {
    title: 'Welcome to Demo Academic Session 2026',
    content: 'All demo students and teachers can explore schedules, attendance, homework, tests, and fee receipts safely in Demo Mode.',
    category: 'General',
    target_scope: 'public',
    priority: 'normal',
    is_published: true,
    created_by: adminAuth.userId,
  });
  await db.insert('announcements', {
    title: 'Ramadan & Weekend Revision Schedule (Demo Notice)',
    content: 'Please join Google Meet 5 minutes before the scheduled Asia/Kolkata batch timing.',
    category: 'Class Update',
    target_scope: 'all_students',
    priority: 'high',
    is_published: true,
    created_by: adminAuth.userId,
  });

  // 6. Sample Pending Admission, Contact Message, and Donation
  const admCode = await db.nextCode('NQA-ADM');
  await db.insert('admissions', {
    admission_code: admCode,
    full_name: 'Tariq Mahmood (Demo Applicant)',
    dob: '2015-05-10',
    gender: 'Male',
    guardian_name: 'Salim Mahmood',
    phone: '+91 9811112233',
    whatsapp: '+91 9811112233',
    email: 'tariq.applicant.demo@example.com',
    address: 'Civil Lines, Rampur',
    city: 'Rampur',
    state: 'Uttar Pradesh',
    country: 'India',
    course_id: courses[0].id,
    preferred_mode: 'Online',
    preferred_timing: 'Evening (To Be Confirmed)',
    previous_education: 'Beginner',
    privacy_consent: true,
    status: 'Pending',
  });

  await db.insert('contact_messages', {
    name: 'Imran Khan (Demo Enquiry)',
    phone: '+91 9822223344',
    email: 'imran.demo@example.com',
    subject: 'Evening Nazra Batch Enquiry',
    message: 'Assalamu Alaikum, please share evening batch availability for my son.',
    status: 'New',
  });

  const donCode = await db.nextCode('NQA-DON');
  await db.insert('donations', {
    donation_code: donCode,
    donor_name: 'Well-wisher (Demo)',
    donor_phone: '+91 9833334455',
    purpose: 'student-aid',
    amount: 1000,
    currency: 'INR',
    payment_method: 'upi_qr',
    upi_reference: 'DEMO-UPI-REF-001',
    status: 'pending_verification',
  });

  const summary = {
    alreadySeeded: false,
    admin: {
      email: 'admin.demo@noorequraan.academy',
      password: adminPassword,
      role: 'super_admin',
    },
    teachers: createdTeachers.map((t) => ({
      teacherCode: t.teacher_code,
      email: t.email,
      name: t.full_name,
      password: teacherPassword,
    })),
    studentsSample: createdStudents.slice(0, 5).map((s) => ({
      studentCode: s.student_code,
      email: s.email,
      name: s.full_name,
      password: studentPassword,
    })),
    totalStudentsSeeded: createdStudents.length,
    studentPassword,
    teacherPassword,
  };

  if (writeCredentialsFile) {
    const outDir = path.resolve(process.cwd(), 'data');
    fs.mkdirSync(outDir, { recursive: true });
    const text = [
      'NOOR E QURAAN ACADEMY — ISOLATED DEMO CREDENTIALS',
      `Generated at: ${new Date().toISOString()}`,
      'NOTE: Demo Mode only. Regenerate or remove before production.',
      '',
      '--- SUPER ADMIN ---',
      `Email: ${summary.admin.email}`,
      `Password: ${summary.admin.password}`,
      '',
      '--- TEACHERS (5 Demo Teachers, same demo password) ---',
      ...summary.teachers.map((t) => `${t.teacherCode} | ${t.email} | ${t.name} | Password: ${t.password}`),
      '',
      '--- STUDENTS (20 Demo Students, NQA-STU-0001 .. NQA-STU-0020) ---',
      `Password for all 20 demo students: ${summary.studentPassword}`,
      ...createdStudents.map((s) => `${s.student_code} | ${s.email} | ${s.full_name}`),
    ].join('\n');
    fs.writeFileSync(path.join(outDir, 'DEMO_CREDENTIALS.txt'), text, 'utf8');
  }

  return summary;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedDemoDatabase({ resetSqlite: true, writeCredentialsFile: true })
    .then((res) => {
      console.log('Demo seed completed:', JSON.stringify({
        admin: res.admin,
        teachersCount: res.teachers?.length,
        teacherSample: res.teachers?.[0],
        totalStudentsSeeded: res.totalStudentsSeeded,
        studentSample: res.studentsSample?.[0],
        credentialsSavedTo: 'data/DEMO_CREDENTIALS.txt',
      }, null, 2));
    })
    .catch((err) => {
      console.error('Demo seed failed:', err);
      process.exit(1);
    });
}
