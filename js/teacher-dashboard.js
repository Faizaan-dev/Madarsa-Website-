const { esc, toast, statusBadge, openModal, closeModal } = NQA_DASHBOARD;

let currentUser = null;
let teacherBatches = [];
let assignedStudents = [];

document.addEventListener('DOMContentLoaded', async () => {
  NQA_LANGUAGE.init();
  const me = await NQA_DASHBOARD.guardRole('teacher', '../../login/teacher.html');
  if (!me) return;
  currentUser = me.user;
  document.body.style.visibility = 'visible';
  document.getElementById('dash-user-meta').textContent = `${currentUser.fullName} • ${currentUser.code || currentUser.email}`;

  NQA_DASHBOARD.bindShellControls((tab) => loadTab(tab));
  await loadOverviewLookups();
  await loadTab('overview');
});

async function loadOverviewLookups() {
  const [ov, stus] = await Promise.all([
    NQA_API.request('/api/teacher?resource=overview'),
    NQA_API.request('/api/teacher?resource=students'),
  ]);
  teacherBatches = ov.batches || [];
  assignedStudents = stus.students || [];
  return ov;
}

async function loadTab(tab) {
  const mount = document.getElementById('dashboard-content');
  mount.innerHTML = '<div class="skeleton"></div>';
  try {
    switch (tab) {
      case 'overview': return await renderOverview(mount);
      case 'students': return renderStudents(mount);
      case 'sessions': return await renderSessions(mount);
      case 'attendance': return await renderAttendance(mount);
      case 'homework': return await renderHomework(mount);
      case 'tests': return await renderTests(mount);
      case 'progress': return await renderProgress(mount);
      case 'materials': return await renderMaterials(mount);
      case 'announcements': return await renderAnnouncements(mount);
      case 'account':
        mount.innerHTML = NQA_DASHBOARD.renderAccountSettingsPanel(currentUser);
        NQA_DASHBOARD.bindAccountSettingsForm();
        return;
      default: return await renderOverview(mount);
    }
  } catch (err) {
    mount.innerHTML = `<div class="notice-banner" style="border-color:#b42318;">${esc(err.message)}</div>`;
  }
}

async function renderOverview(mount) {
  const ov = await loadOverviewLookups();
  const m = ov.metrics;
  mount.innerHTML = `
    <div class="dashboard-grid">
      <article class="metric-card"><span>Assigned Courses</span><strong>${m.assignedCoursesCount}</strong></article>
      <article class="metric-card"><span>Assigned Batches</span><strong>${m.assignedBatchesCount}</strong></article>
      <article class="metric-card"><span>Assigned Students</span><strong>${m.assignedStudentsCount}</strong></article>
      <article class="metric-card"><span>Today's Classes (${esc(ov.today)})</span><strong>${m.todaysClassesCount}</strong></article>
      <article class="metric-card"><span>Active Homework</span><strong>${m.activeHomeworkCount}</strong></article>
      <article class="metric-card"><span>Tests Created</span><strong>${m.testsCount}</strong></article>
    </div>

    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>My Assigned Batches (Asia/Kolkata)</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Batch Code</th><th>Batch Name</th><th>Course</th><th>Schedule</th><th>Enrolled</th><th>Meet Link</th></tr></thead>
        <tbody>${teacherBatches.map((b) => `<tr>
          <td><strong>${esc(b.batch_code)}</strong></td>
          <td>${esc(b.name)}</td>
          <td>${esc(b.courseName)}</td>
          <td>${esc(b.class_days)} • ${esc(b.start_time)}–${esc(b.end_time)}</td>
          <td>${b.enrolledCount}/${b.max_capacity}</td>
          <td>${b.meet_link ? `<a href="${esc(b.meet_link)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--primary">Open Meet</a>` : '—'}</td>
        </tr>`).join('') || '<tr><td colspan="6">No batches assigned yet.</td></tr>'}</tbody>
      </table></div>
    </section>

    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Today's Scheduled Classes</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Title</th><th>Time (IST)</th><th>Status</th><th>Join</th></tr></thead>
        <tbody>${(ov.todaysSessions || []).map((s) => `<tr>
          <td><strong>${esc(s.title)}</strong></td>
          <td>${esc(s.start_time)}–${esc(s.end_time)}</td>
          <td>${statusBadge(s.status)}</td>
          <td>${s.meet_link ? `<a href="${esc(s.meet_link)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--gold">Start / Join Meet</a>` : '—'}</td>
        </tr>`).join('') || '<tr><td colspan="4">No classes scheduled for today.</td></tr>'}</tbody>
      </table></div>
    </section>

    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h3>Digital Faculty ID Card</h3></div>
      <div class="card card--arch" style="max-width:460px;">
        <div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:0.75rem;">
          <div class="nav__logo" aria-hidden="true">نور</div>
          <div>
            <strong>Noor e Quraan Academy</strong>
            <div style="font-size:0.78rem;color:var(--color-slate);">Faculty Identity Card</div>
          </div>
        </div>
        <p style="margin:0.25rem 0;"><strong>Name:</strong> ${esc(ov.teacher.full_name)}</p>
        <p style="margin:0.25rem 0;"><strong>Faculty ID:</strong> ${esc(ov.teacher.teacher_code)}</p>
        <p style="margin:0.25rem 0;"><strong>Designation:</strong> ${esc(ov.teacher.role_title)}</p>
        <p style="margin:0.5rem 0 0;font-size:0.78rem;color:var(--color-slate);">
          <span data-contact-address>${esc(NQA_CONTACT.get().address)}</span><br>
          Phone: <span data-contact-phone>${esc(NQA_CONTACT.get().phone)}</span> • Email: <span data-contact-email>${esc(NQA_CONTACT.get().email)}</span>
        </p>
      </div>
    </section>
    ${NQA_DASHBOARD.renderHelpSupportCard()}`;
}

function renderStudents(mount) {
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header"><h2>My Assigned Students (${assignedStudents.length})</h2></div>
    <div class="dashboard-table"><table class="data-table">
      <thead><tr><th>Student ID</th><th>Full Name</th><th>Course</th><th>Batch</th><th>Status</th></tr></thead>
      <tbody>${assignedStudents.map((s) => `<tr>
        <td><strong>${esc(s.student_code)}</strong></td>
        <td>${esc(s.full_name)}</td>
        <td>${esc(s.courseName)}</td>
        <td>${esc(s.batchName)}</td>
        <td>${statusBadge(s.status)}</td>
      </tr>`).join('') || '<tr><td colspan="5">No students in assigned batches.</td></tr>'}</tbody>
    </table></div>
  </section>`;
}

async function renderSessions(mount) {
  const res = await NQA_API.request('/api/teacher?resource=sessions');
  const sessions = res.sessions || [];
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header">
      <h2>Live Classes &amp; Google Meet Links (${sessions.length})</h2>
      <button type="button" id="btn-tch-add-session" class="btn btn--sm btn--primary">+ Schedule Class</button>
    </div>
    <div class="dashboard-table"><table class="data-table">
      <thead><tr><th>Title</th><th>Batch</th><th>Date &amp; Time (IST)</th><th>Status</th><th>Meet Link</th><th>Actions</th></tr></thead>
      <tbody>${sessions.map((s) => `<tr>
        <td><strong>${esc(s.title)}</strong></td>
        <td>${esc(s.batchName)}</td>
        <td>${esc(s.session_date)} • ${esc(s.start_time)}–${esc(s.end_time)}</td>
        <td>${statusBadge(s.status)}</td>
        <td>${s.meet_link ? `<a href="${esc(s.meet_link)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--outline">Meet</a>` : '—'}</td>
        <td style="display:flex;gap:0.35rem;flex-wrap:wrap;">
          <button type="button" class="btn btn--sm btn--outline" data-sess-status="${s.id}" data-next="Completed">Complete</button>
          <button type="button" class="btn btn--sm btn--outline" data-sess-status="${s.id}" data-next="Cancelled">Cancel</button>
        </td>
      </tr>`).join('') || '<tr><td colspan="6">No classes scheduled.</td></tr>'}</tbody>
    </table></div>
  </section>`;

  document.getElementById('btn-tch-add-session')?.addEventListener('click', () => {
    openModal('Schedule Live Class', `<form id="tch-sess-form" class="form-grid">
      <div class="form-group form-group--full"><label class="form-label">Class Title*</label><input name="title" class="form-control" required></div>
      <div class="form-group"><label class="form-label">Batch*</label>
        <select name="batchId" class="form-control" required>${teacherBatches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select>
      </div>
      <div class="form-group"><label class="form-label">Date*</label><input name="sessionDate" type="date" class="form-control" value="${new Date().toISOString().slice(0, 10)}" required></div>
      <div class="form-group"><label class="form-label">Start Time*</label><input name="startTime" class="form-control" value="17:00" required></div>
      <div class="form-group"><label class="form-label">End Time*</label><input name="endTime" class="form-control" value="17:45" required></div>
      <div class="form-group form-group--full"><label class="form-label">Google Meet Link</label><input name="meetLink" type="url" class="form-control" placeholder="https://meet.google.com/..."></div>
      <div class="form-group form-group--full"><button type="submit" class="btn btn--primary">Save Class Schedule</button></div>
    </form>`);
    document.getElementById('tch-sess-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await NQA_API.request('/api/teacher?resource=sessions', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
        closeModal();
        toast('Class scheduled.');
        await renderSessions(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });

  mount.querySelectorAll('[data-sess-status]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      await NQA_API.request('/api/teacher?resource=sessions', {
        method: 'PATCH',
        body: { id: btn.dataset.sessStatus, status: btn.dataset.next },
      });
      toast(`Class marked ${btn.dataset.next}.`);
      await renderSessions(mount);
    } catch (err) { toast(err.message, 'error'); }
  }));
}

async function renderAttendance(mount) {
  const res = await NQA_API.request('/api/teacher?resource=attendance');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const firstBatchId = teacherBatches[0]?.id || '';

  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Mark Daily Attendance</h2>
        <a href="/api/teacher?resource=attendance&format=csv" class="btn btn--sm btn--outline">Download CSV Report</a>
      </div>
      <div class="toolbar">
        <select id="att-batch-sel" class="form-control">
          ${teacherBatches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}
        </select>
        <input id="att-date-inp" type="date" class="form-control" value="${today}">
      </div>
      <form id="tch-att-form">
        <div class="dashboard-table" id="att-roster-mount"></div>
        <div style="margin-top:1rem;"><button type="submit" class="btn btn--primary">Save Attendance</button></div>
      </form>
    </section>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h3>Recent Attendance History (${res.attendance.length})</h3></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Date</th><th>Student</th><th>Batch</th><th>Status</th><th>Remarks</th></tr></thead>
        <tbody>${res.attendance.slice(0, 60).map((r) => `<tr>
          <td>${esc(r.attendance_date)}</td><td>${esc(r.studentName)} (${esc(r.studentCode)})</td>
          <td>${esc(r.batchName)}</td><td>${statusBadge(r.status)}</td><td>${esc(r.remarks || '—')}</td>
        </tr>`).join('') || '<tr><td colspan="5">No attendance recorded yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;

  const renderRoster = (bid) => {
    const list = assignedStudents.filter((s) => s.batch_id === bid);
    document.getElementById('att-roster-mount').innerHTML = `<table class="data-table">
      <thead><tr><th>Student ID</th><th>Name</th><th>Status</th><th>Remarks</th></tr></thead>
      <tbody>${list.map((s) => `<tr data-att-row="${s.id}">
        <td>${esc(s.student_code)}</td>
        <td><strong>${esc(s.full_name)}</strong></td>
        <td><select class="form-control att-status-sel" style="min-height:36px;">
          <option>Present</option><option>Absent</option><option>Late</option><option>Excused</option>
        </select></td>
        <td><input type="text" class="form-control att-rem-inp" style="min-height:36px;" placeholder="Optional note"></td>
      </tr>`).join('') || '<tr><td colspan="4">No students in this batch.</td></tr>'}</tbody>
    </table>`;
  };
  if (firstBatchId) renderRoster(firstBatchId);
  document.getElementById('att-batch-sel')?.addEventListener('change', (e) => renderRoster(e.target.value));

  document.getElementById('tch-att-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const batchId = document.getElementById('att-batch-sel')?.value;
    const attendanceDate = document.getElementById('att-date-inp')?.value;
    const records = [...document.querySelectorAll('[data-att-row]')].map((tr) => ({
      studentId: tr.dataset.attRow,
      status: tr.querySelector('.att-status-sel').value,
      remarks: tr.querySelector('.att-rem-inp').value,
    }));
    if (!records.length) return toast('No students in selected batch.', 'error');
    try {
      const out = await NQA_API.request('/api/teacher?resource=attendance', {
        method: 'POST',
        body: { batchId, attendanceDate, records },
      });
      toast(`Saved attendance for ${out.count} students.`);
      await renderAttendance(mount);
    } catch (err) { toast(err.message, 'error'); }
  });
}

async function renderHomework(mount) {
  const res = await NQA_API.request('/api/teacher?resource=homework');
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Homework Assignments (${res.homework.length})</h2>
        <button type="button" id="btn-tch-add-hw" class="btn btn--sm btn--primary">+ Upload Homework</button>
      </div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Title</th><th>Batch</th><th>Due Date</th><th>Status</th></tr></thead>
        <tbody>${res.homework.map((h) => `<tr><td><strong>${esc(h.title)}</strong><br><small>${esc(h.description)}</small></td><td>${esc(h.batchName)}</td><td>${esc(h.due_date)}</td><td>${statusBadge(h.status)}</td></tr>`).join('') || '<tr><td colspan="4">No homework assigned.</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h3>Student Submissions (${res.submissions.length})</h3></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Student</th><th>Submission</th><th>Attachment</th><th>Status &amp; Feedback</th><th>Action</th></tr></thead>
        <tbody>${res.submissions.map((s) => `<tr>
          <td><strong>${esc(s.studentName)}</strong><br><small>${esc(s.studentCode)}</small></td>
          <td>${esc(s.submission_text || '—')}</td>
          <td>${s.downloadUrl ? `<a href="${esc(s.downloadUrl)}" class="btn btn--sm btn--outline">Download</a>` : '—'}</td>
          <td>${statusBadge(s.status)}<br><small>${esc(s.feedback || '')}</small></td>
          <td><button type="button" class="btn btn--sm btn--primary" data-review-sub="${s.id}">Feedback</button></td>
        </tr>`).join('') || '<tr><td colspan="5">No submissions yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;

  document.getElementById('btn-tch-add-hw')?.addEventListener('click', () => {
    openModal('Assign Homework', `<form id="tch-hw-form" class="grid" style="gap:0.85rem;">
      <div class="form-group"><label class="form-label">Batch*</label>
        <select name="batchId" class="form-control" required>${teacherBatches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select>
      </div>
      <div class="form-group"><label class="form-label">Title*</label><input name="title" class="form-control" required></div>
      <div class="form-group"><label class="form-label">Due Date*</label><input name="dueDate" type="date" class="form-control" value="${new Date().toISOString().slice(0, 10)}" required></div>
      <div class="form-group"><label class="form-label">Instructions*</label><textarea name="description" rows="3" class="form-control" required></textarea></div>
      <div class="form-group"><label class="form-label">Attachment (Optional, max 5 MB)</label><input name="file" type="file" class="form-control"></div>
      <button type="submit" class="btn btn--primary">Publish Homework</button>
    </form>`);
    document.getElementById('tch-hw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const file = fd.get('file');
      try {
        const attachmentBase64 = file && file.size > 0 ? await NQA_DASHBOARD.readFileAsBase64(file) : null;
        await NQA_API.request('/api/teacher?resource=homework', {
          method: 'POST',
          body: {
            batchId: fd.get('batchId'),
            title: fd.get('title'),
            dueDate: fd.get('dueDate'),
            description: fd.get('description'),
            attachmentName: file?.name || null,
            attachmentBase64,
          },
        });
        closeModal();
        toast('Homework published.');
        await renderHomework(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });

  mount.querySelectorAll('[data-review-sub]').forEach((btn) => btn.addEventListener('click', () => {
    openModal('Review Submission', `<form id="tch-sub-review" class="grid" style="gap:0.85rem;">
      <div class="form-group"><label class="form-label">Grade (e.g. A, Excellent)</label><input name="grade" class="form-control"></div>
      <div class="form-group"><label class="form-label">Teacher Feedback*</label><textarea name="feedback" rows="3" class="form-control" required></textarea></div>
      <button type="submit" class="btn btn--primary">Save Feedback</button>
    </form>`);
    document.getElementById('tch-sub-review').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await NQA_API.request('/api/teacher?resource=homework', {
          method: 'PATCH',
          body: { submissionId: btn.dataset.reviewSub, grade: fd.get('grade'), feedback: fd.get('feedback') },
        });
        closeModal();
        toast('Feedback saved.');
        await renderHomework(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  }));
}

async function renderTests(mount) {
  const res = await NQA_API.request('/api/teacher?resource=tests');
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header">
      <h2>Tests &amp; Marks (${res.tests.length})</h2>
      <div style="display:flex;gap:0.5rem;">
        <a href="/api/teacher?resource=tests&format=csv" class="btn btn--sm btn--outline">Download Academic CSV</a>
        <button type="button" id="btn-tch-add-test" class="btn btn--sm btn--primary">+ Create Test</button>
      </div>
    </div>
    <div class="dashboard-table"><table class="data-table">
      <thead><tr><th>Test Title</th><th>Batch</th><th>Date</th><th>Max Marks</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>${res.tests.map((t) => `<tr>
        <td><strong>${esc(t.title)}</strong></td><td>${esc(t.batchName)}</td><td>${esc(t.test_date)}</td>
        <td>${t.max_marks}</td><td>${statusBadge(t.status)}</td>
        <td><button type="button" class="btn btn--sm btn--primary" data-enter-marks="${t.id}">Enter Marks</button></td>
      </tr>`).join('') || '<tr><td colspan="6">No tests created.</td></tr>'}</tbody>
    </table></div>
  </section>`;

  document.getElementById('btn-tch-add-test')?.addEventListener('click', () => {
    openModal('Create Test', `<form id="tch-test-form" class="form-grid">
      <div class="form-group form-group--full"><label class="form-label">Test Title*</label><input name="title" class="form-control" required></div>
      <div class="form-group"><label class="form-label">Batch*</label>
        <select name="batchId" class="form-control" required>${teacherBatches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select>
      </div>
      <div class="form-group"><label class="form-label">Test Date*</label><input name="testDate" type="date" class="form-control" value="${new Date().toISOString().slice(0, 10)}" required></div>
      <div class="form-group"><label class="form-label">Max Marks*</label><input name="maxMarks" type="number" min="1" value="50" class="form-control" required></div>
      <div class="form-group"><label class="form-label">Pass Marks</label><input name="passMarks" type="number" min="0" value="20" class="form-control"></div>
      <div class="form-group form-group--full"><button type="submit" class="btn btn--primary">Create Test</button></div>
    </form>`);
    document.getElementById('tch-test-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await NQA_API.request('/api/teacher?resource=tests', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
        closeModal();
        toast('Test created.');
        await renderTests(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });

  mount.querySelectorAll('[data-enter-marks]').forEach((btn) => btn.addEventListener('click', () => {
    const test = res.tests.find((t) => t.id === btn.dataset.enterMarks);
    const batchStudents = assignedStudents.filter((s) => s.batch_id === test.batch_id);
    openModal(`Enter Marks — ${test.title} (Max ${test.max_marks})`, `<form id="tch-marks-form">
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Student</th><th>Obtained Marks</th><th>Remarks</th></tr></thead>
        <tbody>${batchStudents.map((s) => `<tr data-mark-row="${s.id}">
          <td>${esc(s.full_name)}<br><small>${esc(s.student_code)}</small></td>
          <td><input type="number" min="0" max="${test.max_marks}" step="0.5" class="form-control mark-val" value="0" required></td>
          <td><input type="text" class="form-control mark-rem" placeholder="Optional"></td>
        </tr>`).join('')}</tbody>
      </table></div>
      <div style="margin-top:1rem;"><button type="submit" class="btn btn--primary">Save &amp; Publish Marks</button></div>
    </form>`);
    document.getElementById('tch-marks-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const results = [...document.querySelectorAll('[data-mark-row]')].map((tr) => ({
        studentId: tr.dataset.markRow,
        obtainedMarks: Number(tr.querySelector('.mark-val').value),
        remarks: tr.querySelector('.mark-rem').value,
      }));
      try {
        await NQA_API.request('/api/teacher?resource=tests', {
          method: 'POST',
          body: { action: 'enter-marks', testId: test.id, results },
        });
        closeModal();
        toast('Test marks published.');
        await renderTests(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  }));
}

async function renderProgress(mount) {
  const res = await NQA_API.request('/api/teacher?resource=progress');
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header">
      <h2>Student Progress Tracking</h2>
      <button type="button" id="btn-tch-prog" class="btn btn--sm btn--primary">+ Update Progress</button>
    </div>
    <div class="dashboard-table"><table class="data-table">
      <thead><tr><th>Student</th><th>Lesson / Unit</th><th>Completion</th><th>Remarks</th></tr></thead>
      <tbody>${res.progress.map((p) => `<tr>
        <td><strong>${esc(p.studentName)}</strong> (${esc(p.studentCode)})</td>
        <td>${esc(p.lesson_title)}</td>
        <td><div class="progress-track"><div class="progress-fill" style="width:${p.completion_percentage}%"></div></div><small>${p.completion_percentage}%</small></td>
        <td>${esc(p.remarks || '—')}</td>
      </tr>`).join('') || '<tr><td colspan="4">No progress records yet.</td></tr>'}</tbody>
    </table></div>
  </section>`;

  document.getElementById('btn-tch-prog')?.addEventListener('click', () => {
    openModal('Update Student Progress', `<form id="tch-prog-form" class="grid" style="gap:0.85rem;">
      <div class="form-group"><label class="form-label">Student*</label>
        <select name="studentId" class="form-control" required>${assignedStudents.map((s) => `<option value="${s.id}" data-batch="${s.batch_id}">${esc(s.student_code)} — ${esc(s.full_name)}</option>`).join('')}</select>
      </div>
      <div class="form-group"><label class="form-label">Lesson / Surah / Unit*</label><input name="lessonTitle" class="form-control" required></div>
      <div class="form-group"><label class="form-label">Completion % (0–100)*</label><input name="completionPercentage" type="number" min="0" max="100" value="50" class="form-control" required></div>
      <div class="form-group"><label class="form-label">Remarks</label><input name="remarks" class="form-control"></div>
      <button type="submit" class="btn btn--primary">Save Progress</button>
    </form>`);
    document.getElementById('tch-prog-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const sel = e.target.querySelector('[name="studentId"]');
      const batchId = sel.options[sel.selectedIndex]?.dataset?.batch;
      const raw = Object.fromEntries(new FormData(e.target).entries());
      raw.batchId = batchId;
      try {
        await NQA_API.request('/api/teacher?resource=progress', { method: 'POST', body: raw });
        closeModal();
        toast('Progress updated.');
        await renderProgress(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });
}

async function renderMaterials(mount) {
  const [mats, recs] = await Promise.all([
    NQA_API.request('/api/teacher?resource=materials'),
    NQA_API.request('/api/teacher?resource=recordings'),
  ]);
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Study Materials (${mats.materials.length})</h2>
        <button type="button" id="btn-tch-mat" class="btn btn--sm btn--primary">+ Add Material</button>
      </div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Title</th><th>Type</th><th>Link / File</th></tr></thead>
        <tbody>${mats.materials.map((m) => `<tr><td><strong>${esc(m.title)}</strong></td><td>${esc(m.material_type)}</td><td>${m.external_url ? `<a href="${esc(m.external_url)}" target="_blank" rel="noopener noreferrer">Open Link</a>` : (m.file_path ? 'Uploaded File' : '—')}</td></tr>`).join('') || '<tr><td colspan="3">No materials yet.</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Lesson Recordings (${recs.recordings.length})</h2>
        <button type="button" id="btn-tch-rec" class="btn btn--sm btn--primary">+ Add Recording</button>
      </div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Title</th><th>Recorded Date</th><th>Link</th></tr></thead>
        <tbody>${recs.recordings.map((r) => `<tr><td><strong>${esc(r.title)}</strong></td><td>${esc(r.recorded_date)}</td><td>${r.recording_url ? `<a href="${esc(r.recording_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--outline">Watch</a>` : '—'}</td></tr>`).join('') || '<tr><td colspan="3">No recordings yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;

  document.getElementById('btn-tch-mat')?.addEventListener('click', () => {
    openModal('Upload Study Material', `<form id="tch-mat-form" class="grid" style="gap:0.85rem;">
      <div class="form-group"><label class="form-label">Batch*</label><select name="batchId" class="form-control" required>${teacherBatches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Title*</label><input name="title" class="form-control" required></div>
      <div class="form-group"><label class="form-label">Material Type</label><select name="materialType" class="form-control"><option>PDF</option><option>Document</option><option>Audio</option><option>Link</option></select></div>
      <div class="form-group"><label class="form-label">External URL (Optional)</label><input name="externalUrl" type="url" class="form-control"></div>
      <div class="form-group"><label class="form-label">Upload File (Optional, max 5 MB)</label><input name="file" type="file" class="form-control"></div>
      <button type="submit" class="btn btn--primary">Upload Material</button>
    </form>`);
    document.getElementById('tch-mat-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const file = fd.get('file');
      try {
        const fileBase64 = file && file.size > 0 ? await NQA_DASHBOARD.readFileAsBase64(file) : null;
        await NQA_API.request('/api/teacher?resource=materials', {
          method: 'POST',
          body: { batchId: fd.get('batchId'), title: fd.get('title'), materialType: fd.get('materialType'), externalUrl: fd.get('externalUrl'), fileName: file?.name, fileBase64 },
        });
        closeModal();
        toast('Study material added.');
        await renderMaterials(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });

  document.getElementById('btn-tch-rec')?.addEventListener('click', () => {
    openModal('Add Lesson Recording', `<form id="tch-rec-form" class="grid" style="gap:0.85rem;">
      <div class="form-group"><label class="form-label">Batch*</label><select name="batchId" class="form-control" required>${teacherBatches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Title*</label><input name="title" class="form-control" required></div>
      <div class="form-group"><label class="form-label">Recording URL*</label><input name="recordingUrl" type="url" class="form-control" required></div>
      <div class="form-group"><label class="form-label">Recorded Date</label><input name="recordedDate" type="date" class="form-control" value="${new Date().toISOString().slice(0, 10)}"></div>
      <button type="submit" class="btn btn--primary">Save Recording</button>
    </form>`);
    document.getElementById('tch-rec-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await NQA_API.request('/api/teacher?resource=recordings', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
        closeModal();
        toast('Recording saved.');
        await renderMaterials(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });
}

async function renderAnnouncements(mount) {
  const res = await NQA_API.request('/api/teacher?resource=announcements');
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header">
      <h2>Batch Announcements</h2>
      <button type="button" id="btn-tch-ann" class="btn btn--sm btn--primary">+ Post Batch Notice</button>
    </div>
    <div class="dashboard-table"><table class="data-table">
      <thead><tr><th>Title</th><th>Category</th><th>Message</th></tr></thead>
      <tbody>${res.announcements.map((a) => `<tr><td><strong>${esc(a.title)}</strong></td><td><span class="badge badge--gold">${esc(a.category)}</span></td><td>${esc(a.content)}</td></tr>`).join('') || '<tr><td colspan="3">No announcements.</td></tr>'}</tbody>
    </table></div>
  </section>`;

  document.getElementById('btn-tch-ann')?.addEventListener('click', () => {
    openModal('Publish Batch Announcement', `<form id="tch-ann-form" class="grid" style="gap:0.85rem;">
      <div class="form-group"><label class="form-label">Assigned Batch*</label><select name="batchId" class="form-control" required>${teacherBatches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Category</label><select name="category" class="form-control"><option>Class Update</option><option>Homework</option><option>Examination</option><option>General</option></select></div>
      <div class="form-group"><label class="form-label">Title*</label><input name="title" class="form-control" required></div>
      <div class="form-group"><label class="form-label">Message*</label><textarea name="content" rows="3" class="form-control" required></textarea></div>
      <button type="submit" class="btn btn--primary">Publish to Batch</button>
    </form>`);
    document.getElementById('tch-ann-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await NQA_API.request('/api/teacher?resource=announcements', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
        closeModal();
        toast('Batch notice published.');
        await renderAnnouncements(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });
}
