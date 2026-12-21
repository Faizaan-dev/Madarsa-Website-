const { esc, toast, statusBadge, openModal, closeModal } = NQA_DASHBOARD;

let currentUser = null;
let overviewCache = null;

document.addEventListener('DOMContentLoaded', async () => {
  NQA_LANGUAGE.init();
  const me = await NQA_DASHBOARD.guardRole('student', '../../login/student.html');
  if (!me) return;
  currentUser = me.user;
  document.body.style.visibility = 'visible';
  document.getElementById('dash-user-meta').textContent = `${currentUser.fullName} • ${currentUser.code || currentUser.email}`;

  NQA_DASHBOARD.bindShellControls((tab) => loadTab(tab));
  const initialHash = location.hash.replace('#', '') || 'overview';
  const btn = document.querySelector(`[data-tab="${initialHash}"]`);
  if (btn) {
    document.querySelectorAll('[data-tab]').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
  }
  await loadTab(initialHash);
});

async function getOverview() {
  if (!overviewCache) overviewCache = await NQA_API.request('/api/student?resource=overview');
  return overviewCache;
}

async function loadTab(tab) {
  const mount = document.getElementById('dashboard-content');
  mount.innerHTML = '<div class="skeleton"></div>';
  try {
    switch (tab) {
      case 'overview': return await renderOverview(mount);
      case 'profile': return await renderProfile(mount);
      case 'idcard': return await renderIdCard(mount);
      case 'admission': return await renderAdmissionStatus(mount);
      case 'courses': return await renderCourses(mount);
      case 'progress': return await renderProgress(mount);
      case 'timetable': return await renderTimetable(mount);
      case 'classes': return await renderClasses(mount);
      case 'attendance': return await renderAttendance(mount);
      case 'homework': return await renderHomework(mount);
      case 'exams': return await renderExams(mount, 'exams');
      case 'results': return await renderExams(mount, 'results');
      case 'fees': return await renderFees(mount, 'fees');
      case 'receipts': return await renderFees(mount, 'receipts');
      case 'certificates': return await renderCertificates(mount);
      case 'teachers': return await renderMyTeachers(mount);
      case 'feedback': return await renderFeedback(mount);
      case 'notices': return await renderNotices(mount);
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
  overviewCache = await NQA_API.request('/api/student?resource=overview');
  const data = overviewCache;
  const p = data.profile;
  const m = data.metrics;
  mount.innerHTML = `
    <div class="dashboard-grid">
      <article class="metric-card"><span>Course Progress</span><strong>${m.courseProgressPercentage}%</strong></article>
      <article class="metric-card"><span>Attendance</span><strong>${m.attendancePercentage}%</strong></article>
      <article class="metric-card"><span>Pending Homework</span><strong>${m.pendingHomeworkCount}</strong></article>
      <article class="metric-card"><span>Upcoming Exams</span><strong>${m.upcomingExamsCount || 0}</strong></article>
      <article class="metric-card"><span>Upcoming Classes</span><strong>${m.upcomingClassesCount}</strong></article>
      <article class="metric-card"><span>Outstanding Fees</span><strong>₹${Number(m.totalFeeDue)}</strong></article>
    </div>

    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Overall Course Completion</h2><span>${data.courseProgress.lessonsCompleted}/${data.courseProgress.totalLessons} Lessons</span></div>
      <div class="progress-track" style="height:14px;"><div class="progress-fill" style="width:${data.courseProgress.overallPercentage}%;transition:width 0.5s ease;"></div></div>
      <div style="display:flex;gap:1rem;flex-wrap:wrap;margin-top:0.75rem;font-size:0.84rem;color:var(--color-slate);">
        <span><strong>Homework:</strong> ${data.courseProgress.homeworkPercentage}%</span>
        <span><strong>Assessments:</strong> ${data.courseProgress.assessmentPercentage}%</span>
        <span><strong>Attendance:</strong> ${data.courseProgress.attendancePercentage}%</span>
        <span><strong>Certificate Eligibility:</strong> ${data.courseProgress.certificateEligible ? 'Eligible' : 'In Progress'}</span>
      </div>
    </section>

    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>My Academic Enrollment</h2></div>
      <table class="data-table">
        <tbody>
          <tr><th>Student ID</th><td><strong>${esc(p.studentCode)}</strong></td></tr>
          <tr><th>Enrolled Course</th><td><strong>${esc(data.enrolledCourse?.name || 'Not Assigned')}</strong></td></tr>
          <tr><th>Assigned Batch</th><td>${esc(data.assignedBatch?.name || 'Not Assigned')}</td></tr>
          <tr><th>Assigned Teacher</th><td>${esc(data.assignedTeacher?.fullName || 'To Be Assigned')}</td></tr>
          <tr><th>Class Schedule (IST)</th><td>${data.assignedBatch ? `${esc(data.assignedBatch.classDays)} • ${esc(data.assignedBatch.startTime)}–${esc(data.assignedBatch.endTime)}` : '—'}</td></tr>
          <tr><th>Online Class</th><td>${data.assignedBatch?.meetLink ? `<a href="${esc(data.assignedBatch.meetLink)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--primary">Join Online Class</a>` : 'Not configured yet'}</td></tr>
        </tbody>
      </table>
    </section>
    ${NQA_DASHBOARD.renderHelpSupportCard()}`;
}

async function renderProfile(mount) {
  const data = await getOverview();
  const p = data.profile;
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header"><h2>My Personal Profile</h2></div>
    <table class="data-table">
      <tbody>
        <tr><th>Student ID</th><td><strong>${esc(p.studentCode)}</strong></td></tr>
        <tr><th>Full Name</th><td>${esc(p.fullName)}</td></tr>
        <tr><th>Email</th><td>${esc(p.email)}</td></tr>
        <tr><th>Phone / WhatsApp</th><td>${esc(p.phone)} / ${esc(p.whatsapp || p.phone)}</td></tr>
        <tr><th>Parent / Guardian</th><td>${esc(p.guardianName || '—')}</td></tr>
        <tr><th>Address</th><td>${esc(p.address || '—')}</td></tr>
        <tr><th>Admission Date</th><td>${esc(p.admissionDate)}</td></tr>
        <tr><th>Account Status</th><td>${statusBadge(p.status)}</td></tr>
      </tbody>
    </table>
  </section>`;
}

async function renderIdCard(mount) {
  const data = await getOverview();
  const p = data.profile;
  const c = data.digitalIdCard || {};
  const contact = NQA_CONTACT.get();
  const verifyUrl = `${location.origin}/verify.html?type=id&code=${encodeURIComponent(p.studentCode)}${c.qrToken ? `&token=${encodeURIComponent(c.qrToken)}` : ''}`;
  const qrSvg = window.NQA_QR ? NQA_QR.renderSvg(verifyUrl, { sizePx: 108, label: 'Student ID Verification QR' }) : '';

  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header">
      <h2>Digital Student Identity Card</h2>
      <div class="no-print" style="display:flex;gap:0.5rem;">
        <a href="../../verify.html?type=id&code=${encodeURIComponent(p.studentCode)}" target="_blank" class="btn btn--sm btn--outline">Open QR Verify Page</a>
        <button type="button" class="btn btn--sm btn--primary" onclick="window.print()">Download / Print PDF</button>
      </div>
    </div>
    <div class="card" style="max-width:560px;margin:0 auto;border:2px solid var(--color-gold-royal);background:linear-gradient(155deg,#ffffff 65%,var(--color-ivory-warm));box-shadow:var(--shadow-md);">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid var(--color-gold-royal);padding-bottom:0.75rem;margin-bottom:0.85rem;">
        <div style="display:flex;align-items:center;gap:0.75rem;">
          <div class="nav__logo" aria-hidden="true">نور</div>
          <div>
            <strong style="color:var(--color-emerald);font-size:1.1rem;">Noor e Quraan Academy</strong>
            <div style="font-size:0.75rem;color:var(--color-slate);">Official Digital Student ID Card • ${esc(c.academicYear || '2026-2027')}</div>
          </div>
        </div>
        ${statusBadge(c.status || p.idCardStatus || 'active')}
      </div>
      <div style="display:grid;grid-template-columns:1fr auto;gap:1rem;align-items:center;">
        <div style="display:flex;gap:0.9rem;align-items:flex-start;">
          ${p.photoUrl
            ? `<img src="${esc(p.photoUrl)}" alt="${esc(p.fullName)}" style="width:76px;height:90px;object-fit:cover;border-radius:8px;border:2px solid var(--color-gold-royal);">`
            : `<div style="width:72px;height:86px;border-radius:8px;background:var(--color-emerald);color:var(--color-gold-light);display:grid;place-items:center;font-family:var(--font-heading);font-size:1.6rem;border:2px solid var(--color-gold-royal);">${esc((p.fullName || 'S').slice(0,2).toUpperCase())}</div>`}
          <div style="font-size:0.86rem;">
            <div style="font-size:1.05rem;font-weight:700;color:var(--color-emerald);">${esc(p.fullName)}</div>
            <div><strong>Student ID:</strong> ${esc(p.studentCode)}</div>
            <div><strong>Card Code:</strong> ${esc(c.cardCode || p.studentCode)}</div>
            <div><strong>Course:</strong> ${esc(data.enrolledCourse?.name || 'Unassigned')}</div>
            <div><strong>Batch:</strong> ${esc(data.assignedBatch?.name || 'Unassigned')}</div>
            <div><strong>Admission Date:</strong> ${esc(p.admissionDate)}</div>
          </div>
        </div>
        <div style="text-align:center;">
          ${qrSvg}
          <div style="font-size:0.65rem;color:var(--color-slate);margin-top:0.2rem;">Scan to Verify</div>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:0.9rem;padding-top:0.65rem;border-top:1px solid var(--color-border);font-size:0.75rem;color:var(--color-slate);">
        <div>
          <span data-contact-address>${esc(contact.address)}</span><br>
          Phone: <span data-contact-phone>${esc(contact.phone)}</span> • Email: <span data-contact-email>${esc(contact.email)}</span>
        </div>
        <div style="text-align:end;">
          <div style="font-family:var(--font-heading);font-style:italic;color:var(--color-emerald);font-size:0.95rem;">Seema Bi</div>
          <div>Founder &amp; Principal</div>
        </div>
      </div>
    </div>
  </section>`;
}

async function renderAdmissionStatus(mount) {
  const data = await getOverview();
  const p = data.profile;
  const tl = data.admissionTimeline || {};
  const steps = ['Pending', 'Under Review', p.admissionStatus === 'Rejected' ? 'Rejected' : 'Approved'];
  const curIdx = p.admissionStatus === 'Pending' ? 0 : p.admissionStatus === 'Under Review' ? 1 : 2;
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header"><h2>Admission Status &amp; Timeline</h2>${statusBadge(p.admissionStatus || 'Approved')}</div>
    <div class="stepper" style="grid-template-columns:repeat(3,1fr);">
      ${steps.map((s, idx) => `<div class="stepper__item ${idx <= curIdx ? 'is-active' : ''}">${idx + 1}. ${esc(s)}</div>`).join('')}
    </div>
    <table class="data-table">
      <tbody>
        <tr><th>Admission Reference</th><td><strong>${esc(p.admissionCode || 'Direct Admin Enrollment')}</strong></td></tr>
        <tr><th>Assigned Student ID</th><td><strong>${esc(p.studentCode)}</strong></td></tr>
        <tr><th>Submission Date</th><td>${esc(tl.submittedAt ? new Date(tl.submittedAt).toLocaleDateString('en-IN') : p.admissionDate)}</td></tr>
        <tr><th>Approval / Review Date</th><td>${esc(tl.reviewedAt ? new Date(tl.reviewedAt).toLocaleDateString('en-IN') : p.admissionDate)}</td></tr>
        ${tl.reviewNotes ? `<tr><th>Admin Remarks</th><td>${esc(tl.reviewNotes)}</td></tr>` : ''}
      </tbody>
    </table>
  </section>`;
}

async function renderCourses(mount) {
  const data = await getOverview();
  const c = data.enrolledCourse;
  const b = data.assignedBatch;
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header"><h2>My Enrolled Course &amp; Batch</h2></div>
    ${c ? `<article class="card card--arch">
      <span class="badge badge--gold">${esc(c.level)}</span>
      <h3 style="margin-top:0.5rem;">${esc(c.name)}</h3>
      <p class="card__text">Duration: ${esc(c.duration)} • Total Lessons: ${c.totalLessons}</p>
      <p class="card__text"><strong>Assigned Batch:</strong> ${esc(b?.name || 'Pending')} (${esc(b?.classDays || '—')} ${esc(b?.startTime || '')}–${esc(b?.endTime || '')} IST)</p>
    </article>` : '<div class="empty-state">No course assigned yet.</div>'}
  </section>`;
}

async function renderProgress(mount) {
  const [ov, acad] = await Promise.all([getOverview(), NQA_API.request('/api/student?resource=academics')]);
  const cp = ov.courseProgress;
  mount.innerHTML = `
    <div class="dashboard-grid">
      <article class="metric-card"><span>Overall Completion</span><strong>${cp.overallPercentage}%</strong></article>
      <article class="metric-card"><span>Lessons Completed</span><strong>${cp.lessonsCompleted} / ${cp.totalLessons}</strong></article>
      <article class="metric-card"><span>Remaining Lessons</span><strong>${cp.remainingLessons}</strong></article>
      <article class="metric-card"><span>Homework Rate</span><strong>${cp.homeworkPercentage}%</strong></article>
      <article class="metric-card"><span>Assessment Avg</span><strong>${cp.assessmentPercentage}%</strong></article>
      <article class="metric-card"><span>Attendance Rate</span><strong>${cp.attendancePercentage}%</strong></article>
    </div>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Lesson-by-Lesson Progress</h2>${cp.certificateEligible ? '<span class="badge badge--success">Certificate Eligible</span>' : '<span class="badge badge--warning">In Progress</span>'}</div>
      <div class="progress-track" style="height:14px;margin-bottom:1rem;"><div class="progress-fill" style="width:${cp.overallPercentage}%;"></div></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Lesson #</th><th>Lesson / Unit</th><th>Completion</th><th>Status</th><th>Teacher Remarks</th></tr></thead>
        <tbody>${(acad.progress || []).map((p) => `<tr>
          <td>#${p.lesson_number || 1}</td>
          <td><strong>${esc(p.lesson_title)}</strong></td>
          <td><div class="progress-track"><div class="progress-fill" style="width:${p.completion_percentage}%"></div></div><small>${p.completion_percentage}%</small></td>
          <td>${p.is_completed ? statusBadge('Completed') : statusBadge('In Progress')}</td>
          <td>${esc(p.remarks || '—')}</td>
        </tr>`).join('') || '<tr><td colspan="5">No lessons logged yet.</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h3>Study Materials</h3></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Title</th><th>Type</th><th>Open / Download</th></tr></thead>
        <tbody>${(acad.materials || []).map((m) => `<tr>
          <td><strong>${esc(m.title)}</strong><br><small>${esc(m.description || '')}</small></td>
          <td>${esc(m.material_type)}</td>
          <td>${m.downloadUrl ? `<a href="${esc(m.downloadUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--outline">Open / Download</a>` : '—'}</td>
        </tr>`).join('') || '<tr><td colspan="3">No study materials shared yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;
}

async function renderTimetable(mount) {
  const data = await getOverview();
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const todayDay = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'Asia/Kolkata' }).format(new Date());
  const tt = data.timetable || [];

  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header"><h2>Weekly Class Timetable (IST — Today is ${esc(todayDay)})</h2></div>
    <div class="dashboard-grid">
      ${days.map((day) => {
        const items = tt.filter((s) => s.day_of_week.toLowerCase() === day.toLowerCase());
        const isToday = day === todayDay;
        return `<article class="card" style="${isToday ? 'border:2px solid var(--color-gold-royal);background:var(--color-ivory);' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem;">
            <strong>${day}</strong>
            ${isToday ? '<span class="badge badge--gold">Today</span>' : ''}
          </div>
          ${items.length ? items.map((s) => `<div style="font-size:0.82rem;padding:0.45rem 0;border-top:1px solid var(--color-border);">
            <div><strong>${esc(s.subject || s.title)}</strong></div>
            <div style="color:var(--color-slate);">${esc(s.start_time)}–${esc(s.end_time)} (${esc(s.platform || 'Google Meet')})</div>
            ${s.meet_link ? `<a href="${esc(s.meet_link)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--primary" style="margin-top:0.35rem;">Join Class</a>` : ''}
          </div>`).join('') : '<div style="font-size:0.8rem;color:var(--color-slate);">No scheduled slot</div>'}
        </article>`;
      }).join('')}
    </div>
  </section>`;
}

async function renderClasses(mount) {
  const res = await NQA_API.request('/api/student?resource=classes');
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Today's &amp; Upcoming Live Classes (IST — Asia/Kolkata)</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Class Title</th><th>Teacher</th><th>Date &amp; Time</th><th>Status</th><th>Join Class</th></tr></thead>
        <tbody>${(res.upcomingClasses || []).map((c) => `<tr>
          <td><strong>${esc(c.title)}</strong></td>
          <td>${esc(c.teacherName)}</td>
          <td>${esc(c.session_date)} • ${esc(c.start_time)}–${esc(c.end_time)}</td>
          <td>${statusBadge(c.status)}</td>
          <td>${c.meet_link && c.status !== 'Cancelled' ? `<a href="${esc(c.meet_link)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--primary">Join Online Class</a>` : '—'}</td>
        </tr>`).join('') || '<tr><td colspan="5">No upcoming live classes scheduled.</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h3>Completed Classes &amp; Recordings</h3></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Recording Title</th><th>Recorded Date</th><th>Watch</th></tr></thead>
        <tbody>${(res.recordings || []).map((r) => `<tr>
          <td><strong>${esc(r.title)}</strong></td>
          <td>${esc(r.recorded_date)}</td>
          <td>${r.recording_url ? `<a href="${esc(r.recording_url)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--outline">Open Recording</a>` : '—'}</td>
        </tr>`).join('') || '<tr><td colspan="3">No lesson recordings available yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;
}

async function renderAttendance(mount, month = '') {
  const res = await NQA_API.request(`/api/student?resource=attendance${month ? '&month=' + encodeURIComponent(month) : ''}`);
  const s = res.summary;
  mount.innerHTML = `
    <div class="dashboard-grid">
      <article class="metric-card"><span>Attendance Rate</span><strong>${s.percentage}%</strong></article>
      <article class="metric-card"><span>Present / Late</span><strong>${s.present + s.late}</strong></article>
      <article class="metric-card"><span>Absent</span><strong>${s.absent}</strong></article>
      <article class="metric-card"><span>Total Sessions</span><strong>${s.total}</strong></article>
    </div>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>My Attendance History</h2>
        <div class="toolbar" style="margin:0;">
          <input type="month" id="stu-att-month" class="form-control" value="${esc(month)}">
          <button type="button" id="stu-att-filter" class="btn btn--sm btn--outline">Filter</button>
        </div>
      </div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Date</th><th>Status</th><th>Remarks</th></tr></thead>
        <tbody>${(res.records || []).map((r) => `<tr>
          <td>${esc(r.attendance_date)}</td><td>${statusBadge(r.status)}</td><td>${esc(r.remarks || '—')}</td>
        </tr>`).join('') || '<tr><td colspan="3">No attendance records for selected period.</td></tr>'}</tbody>
      </table></div>
    </section>`;

  document.getElementById('stu-att-filter')?.addEventListener('click', () => {
    renderAttendance(mount, document.getElementById('stu-att-month').value);
  });
}

async function renderHomework(mount) {
  const res = await NQA_API.request('/api/student?resource=homework');
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header"><h2>Homework &amp; Assignments (${res.homework.length})</h2></div>
    <div class="dashboard-table"><table class="data-table">
      <thead><tr><th>Assignment</th><th>Due Date</th><th>Materials</th><th>Status &amp; Feedback</th><th>Action</th></tr></thead>
      <tbody>${res.homework.map((h) => {
        const subStatus = h.mySubmission?.status || 'Pending';
        const canSubmit = !h.mySubmission || ['Submitted', 'Late', 'Resubmission Requested', 'Resubmission Required'].includes(subStatus);
        return `<tr>
          <td><strong>${esc(h.title)}</strong><br><small>${esc(h.description)}</small></td>
          <td>${esc(h.due_date)}</td>
          <td>${h.attachmentUrl ? `<a href="${esc(h.attachmentUrl)}" class="btn btn--sm btn--outline">Download</a>` : '—'}</td>
          <td>${statusBadge(subStatus)} ${h.mySubmission?.marks != null ? `<strong>(${h.mySubmission.marks} marks)</strong>` : ''}<br><small>${esc(h.mySubmission?.feedback || '')} ${h.mySubmission?.grade ? '(' + esc(h.mySubmission.grade) + ')' : ''}</small></td>
          <td>${canSubmit ? `<button type="button" class="btn btn--sm btn--primary" data-sub-hw="${h.id}">${h.mySubmission ? 'Resubmit / Update' : 'Submit'}</button>` : 'Graded'}</td>
        </tr>`;
      }).join('') || '<tr><td colspan="5">No homework assigned yet.</td></tr>'}</tbody>
    </table></div>
  </section>`;

  mount.querySelectorAll('[data-sub-hw]').forEach((btn) => btn.addEventListener('click', () => {
    const hw = res.homework.find((h) => h.id === btn.dataset.subHw);
    openModal(`Submit Homework — ${hw.title}`, `<form id="stu-hw-sub-form" class="grid" style="gap:0.85rem;">
      <div class="form-group"><label class="form-label">Your Written Answer / Notes</label><textarea name="submissionText" rows="4" class="form-control">${esc(hw.mySubmission?.submission_text || '')}</textarea></div>
      <div class="form-group"><label class="form-label">Upload File (PDF/Image/Doc, max 5 MB)</label><input name="file" type="file" class="form-control"></div>
      <button type="submit" class="btn btn--primary">Submit Assignment</button>
    </form>`);
    document.getElementById('stu-hw-sub-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const file = fd.get('file');
      try {
        const attachmentBase64 = file && file.size > 0 ? await NQA_DASHBOARD.readFileAsBase64(file) : null;
        await NQA_API.request('/api/student?resource=homework', {
          method: 'POST',
          body: {
            homeworkId: hw.id,
            submissionText: fd.get('submissionText'),
            attachmentName: file?.name || null,
            attachmentBase64,
          },
        });
        closeModal();
        toast('Homework submitted successfully.');
        await renderHomework(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  }));
}

async function renderExams(mount, mode) {
  const res = await NQA_API.request('/api/student?resource=academics');
  const tests = res.tests || [];
  if (mode === 'results') {
    const published = tests.filter((t) => t.status === 'Published');
    mount.innerHTML = `<section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Published Examination Results (${published.length})</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Exam</th><th>Date</th><th>Score</th><th>Percentage</th><th>Status</th><th>Teacher Feedback</th></tr></thead>
        <tbody>${published.map((t) => {
          const score = t.myResult ? Number(t.myResult.obtained_marks) : (t.myAttempt ? Number(t.myAttempt.total_score) : null);
          const pct = score != null && t.max_marks > 0 ? Math.round((score / t.max_marks) * 100) : null;
          const passed = score != null ? score >= Number(t.pass_marks || 0) : false;
          return `<tr>
            <td><strong>${esc(t.title)}</strong></td>
            <td>${esc(t.test_date)}</td>
            <td><strong>${score != null ? `${score} / ${t.max_marks}` : 'Not Attempted'}</strong></td>
            <td>${pct != null ? `${pct}%` : '—'}</td>
            <td>${score != null ? statusBadge(passed ? 'Passed' : 'Failed') : statusBadge('Pending')}</td>
            <td>${esc(t.myAttempt?.teacher_feedback || t.myResult?.remarks || '—')}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="6">No published examination results yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;
    return;
  }

  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header"><h2>Online Examinations</h2></div>
    <div class="dashboard-table"><table class="data-table">
      <thead><tr><th>Exam</th><th>Schedule &amp; Duration</th><th>Marks</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>${tests.map((t) => {
        const canAttempt = (!t.myAttempt || t.myAttempt.status === 'In Progress') && t.questions?.length;
        return `<tr>
          <td><strong>${esc(t.title)}</strong><br><small>${esc(t.exam_type || 'mixed')} • ${t.questions?.length || 0} questions</small></td>
          <td>${esc(t.test_date)} ${esc(t.scheduled_time || '')}<br><small>${t.duration_minutes || 30} mins</small></td>
          <td>Max ${t.max_marks} (Pass ${t.pass_marks})</td>
          <td>${statusBadge(t.myAttempt ? t.myAttempt.status : t.status)}</td>
          <td>${canAttempt ? `<button type="button" class="btn btn--sm btn--primary" data-attempt-exam="${t.id}">${t.myAttempt ? 'Resume Exam' : 'Start Exam'}</button>` : (t.myAttempt ? 'Submitted' : 'No Questions')}</td>
        </tr>`;
      }).join('') || '<tr><td colspan="5">No examinations scheduled.</td></tr>'}</tbody>
    </table></div>
  </section>`;

  mount.querySelectorAll('[data-attempt-exam]').forEach((btn) => btn.addEventListener('click', () => {
    const exam = tests.find((t) => t.id === btn.dataset.attemptExam);
    if (!exam) return;
    const savedAnswers = exam.myAttempt?.answers_json || {};
    let secondsLeft = Number(exam.duration_minutes || 30) * 60;

    openModal(`Online Exam — ${exam.title}`, `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:0.65rem;background:var(--color-ivory-warm);border-radius:8px;margin-bottom:0.85rem;">
        <span>Auto-saves every 15s • Auto-submits at 00:00</span>
        <strong id="exam-timer-display" style="color:var(--color-danger);font-size:1.1rem;">--:--</strong>
      </div>
      <form id="stu-exam-attempt-form" class="grid" style="gap:0.9rem;">
        ${(exam.questions || []).map((qn, idx) => `<div class="card" style="padding:0.85rem;">
          <p style="margin:0 0 0.5rem;"><strong>Q${idx + 1} (${qn.marks} marks • ${esc(qn.question_type)}):</strong> ${esc(qn.question_text)}</p>
          ${(qn.question_type === 'mcq' || qn.question_type === 'true_false')
            ? (qn.question_type === 'true_false' ? ['True', 'False'] : (qn.options_json || [])).map((opt) =>
                `<label class="form-check" style="margin:0.25rem 0;"><input type="radio" name="q_${qn.id}" value="${esc(opt)}" ${savedAnswers[qn.id] === opt ? 'checked' : ''}><span>${esc(opt)}</span></label>`
              ).join('')
            : qn.question_type === 'file_submission'
              ? `<input type="file" name="exam_file" class="form-control"><textarea name="q_${qn.id}" rows="2" class="form-control" placeholder="Optional notes..." style="margin-top:0.4rem;">${esc(savedAnswers[qn.id] || '')}</textarea>`
              : `<textarea name="q_${qn.id}" rows="${qn.question_type === 'long_written' ? 4 : 2}" class="form-control" placeholder="Write your answer...">${esc(savedAnswers[qn.id] || '')}</textarea>`}
        </div>`).join('')}
        <div style="display:flex;gap:0.65rem;flex-wrap:wrap;">
          <button type="button" id="btn-save-exam-draft" class="btn btn--outline">Save Draft</button>
          <button type="submit" class="btn btn--primary">Submit Final Examination</button>
        </div>
      </form>`);

    const formEl = document.getElementById('stu-exam-attempt-form');
    const timerEl = document.getElementById('exam-timer-display');
    const collectAnswers = () => {
      const fd = new FormData(formEl);
      const ans = {};
      for (const qn of exam.questions || []) ans[qn.id] = fd.get(`q_${qn.id}`) || '';
      return ans;
    };

    const submitFinal = async () => {
      clearInterval(timerInt);
      clearInterval(autoSaveInt);
      const fd = new FormData(formEl);
      const file = fd.get('exam_file');
      try {
        const attachmentBase64 = file && file.size > 0 ? await NQA_DASHBOARD.readFileAsBase64(file) : null;
        await NQA_API.request('/api/student?resource=academics', {
          method: 'POST',
          body: {
            action: 'submit-exam',
            testId: exam.id,
            answers: collectAnswers(),
            attachmentName: file?.name || null,
            attachmentBase64,
          },
        });
        closeModal();
        toast('Examination submitted!');
        await renderExams(mount, 'exams');
      } catch (err) { toast(err.message, 'error'); }
    };

    const saveDraft = async () => {
      if (!document.body.contains(formEl)) return;
      try {
        await NQA_API.request('/api/student?resource=academics', {
          method: 'POST',
          body: { action: 'save-draft', testId: exam.id, answers: collectAnswers() },
        });
      } catch { /* silent draft retry */ }
    };

    const updateTimer = () => {
      if (!document.body.contains(timerEl)) {
        clearInterval(timerInt);
        clearInterval(autoSaveInt);
        return;
      }
      const m = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
      const s = String(secondsLeft % 60).padStart(2, '0');
      timerEl.textContent = `${m}:${s}`;
      if (secondsLeft <= 0) submitFinal();
      secondsLeft -= 1;
    };
    updateTimer();
    const timerInt = setInterval(updateTimer, 1000);
    const autoSaveInt = setInterval(saveDraft, 15000);

    document.getElementById('btn-save-exam-draft')?.addEventListener('click', async () => {
      await saveDraft();
      toast('Draft answers saved.');
    });
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      await submitFinal();
    });
  }));
}

async function renderFees(mount, mode) {
  const res = await NQA_API.request('/api/student?resource=fees');
  const f = res.feeSummary;
  if (mode === 'receipts') {
    const verified = (res.payments || []).filter((p) => p.status === 'verified');
    mount.innerHTML = `<section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Downloadable Fee Receipts (${verified.length})</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Receipt #</th><th>Amount</th><th>Method</th><th>Transaction ID</th><th>Date</th><th>PDF Receipt</th></tr></thead>
        <tbody>${verified.map((p) => `<tr>
          <td><strong>${esc(p.receipt_code)}</strong></td>
          <td>₹${Number(p.amount)}</td>
          <td>${esc(p.payment_method)}</td>
          <td><code>${esc(p.gateway_payment_id || p.receipt_code)}</code></td>
          <td>${esc(new Date(p.verified_at || p.created_at).toLocaleDateString('en-IN'))}</td>
          <td><button type="button" class="btn btn--sm btn--primary" data-stu-rcp="${p.id}">View / Print PDF</button></td>
        </tr>`).join('') || '<tr><td colspan="6">No verified receipts yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;
    mount.querySelectorAll('[data-stu-rcp]').forEach((btn) =>
      btn.addEventListener('click', () => NQA_DASHBOARD.openReceiptModal(btn.dataset.stuRcp))
    );
    return;
  }

  mount.innerHTML = `
    <div class="dashboard-grid">
      <article class="metric-card"><span>Admission Fee</span><strong>₹${Number(f.admissionFee)}</strong></article>
      <article class="metric-card"><span>Monthly Fee</span><strong>₹${Number(f.monthlyFee)}</strong></article>
      <article class="metric-card"><span>Total Due</span><strong>₹${Number(f.totalDue)}</strong></article>
      <article class="metric-card"><span>Total Paid</span><strong>₹${Number(f.totalPaid)}</strong></article>
    </div>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>My Fee Invoices</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Invoice #</th><th>Type / Month</th><th>Net</th><th>Paid</th><th>Due Date</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>${res.invoices.map((i) => {
          const rem = Math.max(0, Number(i.net_amount) - Number(i.paid_amount));
          return `<tr>
            <td><strong>${esc(i.invoice_code)}</strong></td>
            <td>${esc(i.fee_type)} (${esc(i.billing_month || '')})</td>
            <td>₹${Number(i.net_amount)}</td>
            <td>₹${Number(i.paid_amount)}</td>
            <td>${esc(i.due_date)}</td>
            <td>${statusBadge(i.status)}</td>
            <td>${rem > 0 ? `<button type="button" class="btn btn--sm btn--gold" data-pay-inv="${i.id}">Pay Now (₹${rem})</button>` : 'Paid'}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="7">No invoices generated yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;

  mount.querySelectorAll('[data-pay-inv]').forEach((btn) => btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      const orderRes = await NQA_API.request('/api/payments?action=create-order', {
        method: 'POST',
        body: { invoiceId: btn.dataset.payInv },
      });
      if (orderRes.order.isSimulatedTestOrder) {
        const ver = await NQA_API.request('/api/payments?action=verify-payment', {
          method: 'POST',
          body: { paymentId: orderRes.paymentId, orderId: orderRes.order.orderId, simulateTestSuccess: true },
        });
        toast(ver.message || 'Test Mode payment verified!');
        await renderFees(mount, 'fees');
      } else {
        toast(`Order ${orderRes.order.orderId} created. Complete checkout in Razorpay.`);
      }
    } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
  }));
}

async function renderCertificates(mount) {
  const [ov, res] = await Promise.all([getOverview(), NQA_API.request('/api/student?resource=academics')]);
  const certs = res.certificates || [];
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header"><h2>My Approved Certificates (${certs.length})</h2></div>
    ${certs.length ? certs.map((cert) => {
      const verifyUrl = `${location.origin}/verify.html?type=certificate&code=${encodeURIComponent(cert.certificate_code)}${cert.qr_token ? `&token=${encodeURIComponent(cert.qr_token)}` : ''}`;
      const qrSvg = window.NQA_QR ? NQA_QR.renderSvg(verifyUrl, { sizePx: 92, label: 'Certificate QR' }) : '';
      return `<div class="card card--arch" style="text-align:center;background:linear-gradient(180deg,#fff,var(--color-ivory));border:3px double var(--color-gold-royal);margin-bottom:1.25rem;padding:1.75rem;">
        <div class="nav__logo" style="margin:0 auto 0.65rem;" aria-hidden="true">نور</div>
        <h3 style="margin:0;font-size:1.5rem;color:var(--color-emerald);">Noor e Quraan Academy</h3>
        <p style="margin:0.25rem 0 1rem;font-size:0.84rem;color:var(--color-slate);">Certificate No: <strong>${esc(cert.certificate_code)}</strong></p>
        <p style="margin:0.35rem 0;font-size:1.02rem;">This is to certify that <strong>${esc(ov.profile.fullName)}</strong> (Student ID: <strong>${esc(ov.profile.studentCode)}</strong>)</p>
        <p style="margin:0.35rem 0;font-size:1.05rem;">has successfully completed <strong>${esc(cert.courseName)}</strong> — <em>${esc(cert.title)}</em></p>
        <p style="margin:0.35rem 0;font-size:0.85rem;color:var(--color-slate);">Completion Date: ${esc(cert.completion_date || cert.issued_date)} ${cert.remarks ? '• ' + esc(cert.remarks) : ''}</p>
        <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:1.25rem;padding-top:0.85rem;border-top:1px solid var(--color-border);">
          <div style="text-align:start;">${qrSvg}<div style="font-size:0.68rem;color:var(--color-slate);">Verify Certificate</div></div>
          <div style="text-align:end;">
            <div style="font-family:var(--font-heading);font-style:italic;font-size:1.15rem;color:var(--color-emerald);">${esc(cert.head_signature_name || 'Seema Bi')}</div>
            <div style="font-size:0.78rem;color:var(--color-slate);">Founder &amp; Principal</div>
          </div>
        </div>
        <div class="no-print" style="margin-top:1rem;display:flex;justify-content:center;gap:0.5rem;">
          <a href="../../verify.html?type=certificate&code=${encodeURIComponent(cert.certificate_code)}" target="_blank" class="btn btn--sm btn--outline">Verify Link</a>
          <button type="button" class="btn btn--sm btn--primary" onclick="window.print()">Download / Print PDF</button>
        </div>
      </div>`;
    }).join('') : '<div class="empty-state">No certificates approved yet. Certificates become available after meeting course completion requirements and admin approval.</div>'}
  </section>`;
}

async function renderMyTeachers(mount) {
  const data = await getOverview();
  const list = data.assignedTeachers || [];
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header"><h2>My Assigned Teachers (${list.length})</h2></div>
    <div class="grid grid-3">
      ${list.map((t) => `<article class="card teacher-card">
        <div class="teacher-card__avatar">${esc(t.initials || 'NQ')}</div>
        <h3>${esc(t.fullName)}</h3>
        <span class="badge badge--emerald">${esc(t.roleTitle)}</span>
        <p class="card__text" style="margin-top:0.6rem;">
          <strong>Teacher ID:</strong> ${esc(t.teacherCode)}<br>
          <strong>Qualification:</strong> ${esc(t.qualification || 'Qualified Aalima')}<br>
          <strong>Experience:</strong> ${t.experienceYears || 0} yrs<br>
          <strong>Subjects:</strong> ${esc(t.subjects)}
        </p>
        ${t.bio ? `<p style="font-size:0.8rem;color:var(--color-slate);">${esc(t.bio)}</p>` : ''}
      </article>`).join('') || '<div class="empty-state">No teacher assigned to your batch yet.</div>'}
    </div>
  </section>`;
}

async function renderFeedback(mount) {
  const [ov, res] = await Promise.all([getOverview(), NQA_API.request('/api/student?resource=feedback')]);
  const teachers = ov.assignedTeachers || [];
  mount.innerHTML = `
    <div class="grid grid-2" style="align-items:start;">
      <section class="dashboard-panel" style="margin-top:0;">
        <div class="dashboard-panel__header"><h2>Submit Feedback</h2></div>
        <form id="stu-feedback-form" class="grid" style="gap:0.75rem;">
          <div class="form-group"><label class="form-label">Category</label>
            <select name="category" class="form-control">
              <option>Teaching Quality</option>
              <option>Course Content</option>
              <option>Class Experience</option>
              <option>Teacher Communication</option>
              <option>Academy Management</option>
              <option>Suggestions for Improvement</option>
            </select>
          </div>
          ${teachers.length ? `<div class="form-group"><label class="form-label">Teacher (Optional)</label>
            <select name="teacherId" class="form-control"><option value="">General / All</option>${teachers.map((t) => `<option value="${t.id}">${esc(t.fullName)}</option>`).join('')}</select>
          </div>` : ''}
          <div class="form-group"><label class="form-label">Subject*</label><input name="subject" class="form-control" required></div>
          <div class="form-group"><label class="form-label">Rating (1–5 Stars)</label>
            <select name="rating" class="form-control"><option value="5">★★★★★ (5)</option><option value="4">★★★★ (4)</option><option value="3">★★★ (3)</option><option value="2">★★ (2)</option><option value="1">★ (1)</option></select>
          </div>
          <div class="form-group"><label class="form-label">Message*</label><textarea name="message" rows="3" class="form-control" required></textarea></div>
          <label class="form-check"><input type="checkbox" name="isAnonymous" value="true"><span>Submit Anonymously (hide my name from teachers &amp; reviews)</span></label>
          <button type="submit" class="btn btn--primary">Submit Feedback</button>
        </form>
      </section>
      <section class="dashboard-panel" style="margin-top:0;">
        <div class="dashboard-panel__header"><h2>My Submitted Feedback</h2></div>
        <div class="grid" style="gap:0.65rem;">
          ${(res.feedback || []).map((f) => `<article class="card">
            <div style="display:flex;justify-content:space-between;"><strong>${esc(f.subject)}</strong>${statusBadge(f.status)}</div>
            <small>${esc(f.category)} • ${'★'.repeat(Number(f.rating || 5))} ${f.is_anonymous ? '• Anonymous' : ''}</small>
            <p class="card__text" style="margin:0.3rem 0;">${esc(f.message)}</p>
            ${f.admin_response ? `<div class="notice-banner notice-banner--info" style="margin-top:0.4rem;"><strong>Admin Reply:</strong> ${esc(f.admin_response)}</div>` : ''}
          </article>`).join('') || '<div class="empty-state">No feedback submitted yet.</div>'}
        </div>
      </section>
    </div>
    ${NQA_DASHBOARD.renderHelpSupportCard()}`;

  document.getElementById('stu-feedback-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target).entries());
    raw.isAnonymous = Boolean(e.target.isAnonymous?.checked);
    raw.rating = Number(raw.rating || 5);
    try {
      await NQA_API.request('/api/student?resource=feedback', { method: 'POST', body: raw });
      toast('Feedback submitted. Thank you!');
      await renderFeedback(mount);
    } catch (err) { toast(err.message, 'error'); }
  });
}

async function renderNotices(mount) {
  const ov = await getOverview();
  const notices = ov.announcements || [];
  mount.innerHTML = `<section class="dashboard-panel">
    <div class="dashboard-panel__header"><h2>Notices &amp; Announcements</h2></div>
    <div class="grid" style="gap:0.85rem;">
      ${notices.map((a) => `<article class="card">
        <div style="display:flex;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">
          <span class="badge badge--gold">${esc(a.category)}</span>
          <small style="color:var(--color-slate);">${esc(new Date(a.publish_date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }))}</small>
        </div>
        <h3 style="margin:0.5rem 0 0.25rem;">${esc(a.title)}</h3>
        <p class="card__text" style="margin:0;">${esc(a.content)}</p>
      </article>`).join('') || '<div class="empty-state">No announcements at this time.</div>'}
    </div>
  </section>`;
}
