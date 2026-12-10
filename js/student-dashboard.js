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

async function loadTab(tab) {
  const mount = document.getElementById('dashboard-content');
  mount.innerHTML = '<div class="skeleton"></div>';
  try {
    switch (tab) {
      case 'overview': return await renderOverview(mount);
      case 'classes': return await renderClasses(mount);
      case 'attendance': return await renderAttendance(mount);
      case 'homework': return await renderHomework(mount);
      case 'academics': return await renderAcademics(mount);
      case 'fees': return await renderFees(mount);
      case 'notices': return await renderNotices(mount);
      case 'feedback': return await renderFeedback(mount);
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
  const data = await NQA_API.request('/api/student?resource=overview');
  overviewCache = data;
  const p = data.profile;
  const m = data.metrics;
  mount.innerHTML = `
    <div class="dashboard-grid">
      <article class="metric-card"><span>Student ID</span><strong>${esc(p.studentCode)}</strong></article>
      <article class="metric-card"><span>Attendance</span><strong>${m.attendancePercentage}%</strong></article>
      <article class="metric-card"><span>Upcoming Classes</span><strong>${m.upcomingClassesCount}</strong></article>
      <article class="metric-card"><span>Pending Homework</span><strong>${m.pendingHomeworkCount}</strong></article>
      <article class="metric-card"><span>Course Progress</span><strong>${m.courseProgressPercentage}%</strong></article>
      <article class="metric-card"><span>Fee Balance Due</span><strong>₹${Number(m.totalFeeDue)}</strong></article>
    </div>

    <div class="grid grid-2" style="align-items:start;margin-top:1rem;">
      <section class="dashboard-panel" style="margin-top:0;">
        <div class="dashboard-panel__header"><h2>My Academic Enrollment</h2></div>
        <table class="data-table">
          <tbody>
            <tr><th>Full Name</th><td>${esc(p.fullName)}</td></tr>
            <tr><th>Enrolled Course</th><td><strong>${esc(data.enrolledCourse?.name || 'Not Assigned')}</strong></td></tr>
            <tr><th>Assigned Batch</th><td>${esc(data.assignedBatch?.name || 'Not Assigned')}</td></tr>
            <tr><th>Assigned Teacher</th><td>${esc(data.assignedTeacher?.fullName || 'To Be Assigned')}</td></tr>
            <tr><th>Class Schedule (IST)</th><td>${data.assignedBatch ? `${esc(data.assignedBatch.classDays)} • ${esc(data.assignedBatch.startTime)}–${esc(data.assignedBatch.endTime)}` : '—'}</td></tr>
            <tr><th>Admission Status</th><td>${statusBadge(p.admissionStatus || 'Approved')} ${p.admissionCode ? `<small>(${esc(p.admissionCode)})</small>` : ''}</td></tr>
            <tr><th>ID Card Status</th><td>${statusBadge(p.idCardStatus || 'active')}</td></tr>
            <tr><th>Google Meet</th><td>${data.assignedBatch?.meetLink ? `<a href="${esc(data.assignedBatch.meetLink)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--primary">Join Batch Google Meet</a>` : 'Not configured yet'}</td></tr>
          </tbody>
        </table>
      </section>

      <section class="dashboard-panel" style="margin-top:0;">
        <div class="dashboard-panel__header">
          <h2>Digital Student ID Card</h2>
          <button type="button" class="btn btn--sm btn--outline no-print" onclick="window.print()">Print ID Card</button>
        </div>
        <div class="card card--arch" style="margin-bottom:1rem;background:linear-gradient(135deg,#fff,var(--color-ivory));">
          <div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:0.75rem;">
            <div class="nav__logo" aria-hidden="true">نور</div>
            <div>
              <strong style="color:var(--color-emerald);">Noor e Quraan Academy</strong>
              <div style="font-size:0.78rem;color:var(--color-slate);">Official Student Identity Card</div>
            </div>
          </div>
          <p style="margin:0.2rem 0;"><strong>Student ID:</strong> ${esc(p.studentCode)}</p>
          <p style="margin:0.2rem 0;"><strong>Name:</strong> ${esc(p.fullName)}</p>
          <p style="margin:0.2rem 0;"><strong>Course:</strong> ${esc(data.enrolledCourse?.name || 'Unassigned')}</p>
          <p style="margin:0.2rem 0;"><strong>Guardian:</strong> ${esc(p.guardianName || '—')}</p>
          <p style="margin:0.2rem 0;"><strong>Admission Date:</strong> ${esc(p.admissionDate)} • ${statusBadge(p.status)}</p>
          <p style="margin:0.6rem 0 0;font-size:0.76rem;color:var(--color-slate);border-top:1px solid var(--color-border);padding-top:0.5rem;">
            <span data-contact-address>${esc(NQA_CONTACT.get().address)}</span><br>
            Phone: <a href="${NQA_CONTACT.telHref()}" data-contact-phone data-contact-tel-btn>${esc(NQA_CONTACT.get().phone)}</a> • Email: <a href="${NQA_CONTACT.mailtoHref()}" data-contact-email data-contact-email-btn>${esc(NQA_CONTACT.get().email)}</a>
          </p>
        </div>
        <table class="data-table">
          <tbody>
            <tr><th>Email</th><td>${esc(p.email)}</td></tr>
            <tr><th>Phone</th><td>${esc(p.phone)}</td></tr>
          </tbody>
        </table>
      </section>
    </div>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Weekly Class Timetable (IST)</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Day</th><th>Class</th><th>Time (IST)</th><th>Join</th></tr></thead>
        <tbody>${(data.timetable || []).map((t) => `<tr>
          <td><strong>${esc(t.day_of_week)}</strong></td>
          <td>${esc(t.title)}</td>
          <td>${esc(t.start_time)}–${esc(t.end_time)}</td>
          <td>${t.meet_link ? `<a href="${esc(t.meet_link)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--outline">Meet</a>` : '—'}</td>
        </tr>`).join('') || '<tr><td colspan="4">Timetable follows your batch schedule above.</td></tr>'}</tbody>
      </table></div>
    </section>
    ${NQA_DASHBOARD.renderHelpSupportCard()}`;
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
          <td>${c.meet_link && c.status !== 'Cancelled' ? `<a href="${esc(c.meet_link)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--primary">Join Google Meet</a>` : '—'}</td>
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
      <thead><tr><th>Assignment</th><th>Due Date</th><th>Resource</th><th>Submission Status</th><th>Action</th></tr></thead>
      <tbody>${res.homework.map((h) => `<tr>
        <td><strong>${esc(h.title)}</strong><br><small>${esc(h.description)}</small></td>
        <td>${esc(h.due_date)}</td>
        <td>${h.attachmentUrl ? `<a href="${esc(h.attachmentUrl)}" class="btn btn--sm btn--outline">Download</a>` : '—'}</td>
        <td>${h.mySubmission ? `${statusBadge(h.mySubmission.status)}<br><small>${esc(h.mySubmission.feedback || '')} ${h.mySubmission.grade ? '(' + esc(h.mySubmission.grade) + ')' : ''}</small>` : statusBadge('Pending')}</td>
        <td><button type="button" class="btn btn--sm btn--primary" data-sub-hw="${h.id}">${h.mySubmission ? 'Update' : 'Submit'}</button></td>
      </tr>`).join('') || '<tr><td colspan="5">No homework assigned yet.</td></tr>'}</tbody>
    </table></div>
  </section>`;

  mount.querySelectorAll('[data-sub-hw]').forEach((btn) => btn.addEventListener('click', () => {
    const hw = res.homework.find((h) => h.id === btn.dataset.subHw);
    openModal(`Submit Homework — ${hw.title}`, `<form id="stu-hw-sub-form" class="grid" style="gap:0.85rem;">
      <div class="form-group"><label class="form-label">Your Notes / Answer</label><textarea name="submissionText" rows="4" class="form-control">${esc(hw.mySubmission?.submission_text || '')}</textarea></div>
      <div class="form-group"><label class="form-label">Upload File (Optional, max 5 MB)</label><input name="file" type="file" class="form-control"></div>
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

async function renderAcademics(mount) {
  const res = await NQA_API.request('/api/student?resource=academics');
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Course Progress</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Lesson / Surah</th><th>Completion</th><th>Teacher Remarks</th></tr></thead>
        <tbody>${res.progress.map((p) => `<tr>
          <td><strong>${esc(p.lesson_title)}</strong></td>
          <td><div class="progress-track"><div class="progress-fill" style="width:${p.completion_percentage}%"></div></div><small>${p.completion_percentage}%</small></td>
          <td>${esc(p.remarks || '—')}</td>
        </tr>`).join('') || '<tr><td colspan="3">No progress records yet.</td></tr>'}</tbody>
      </table></div>
    </section>

    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Examinations &amp; Results</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Exam</th><th>Date &amp; Duration</th><th>Status</th><th>Score / Result</th><th>Action</th></tr></thead>
        <tbody>${res.tests.map((t) => `<tr>
          <td><strong>${esc(t.title)}</strong><br><small>${esc(t.exam_type || 'mixed')} • Max ${t.max_marks}</small></td>
          <td>${esc(t.test_date)} ${esc(t.scheduled_time || '')}<br><small>${t.duration_minutes || 30} mins</small></td>
          <td>${statusBadge(t.status)}</td>
          <td><strong>${t.status === 'Published' && t.myResult ? `${t.myResult.obtained_marks} / ${t.max_marks}` : (t.myAttempt ? 'Submitted (Awaiting Publication)' : 'Not Attempted')}</strong><br><small>${t.status === 'Published' ? esc(t.myResult?.remarks || '') : ''}</small></td>
          <td>${!t.myAttempt && t.questions?.length ? `<button type="button" class="btn btn--sm btn--primary" data-attempt-exam="${t.id}">Attempt Exam</button>` : (t.myAttempt ? statusBadge(t.myAttempt.status) : '—')}</td>
        </tr>`).join('') || '<tr><td colspan="5">No examinations available.</td></tr>'}</tbody>
      </table></div>
    </section>

    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>My Approved Certificates (${(res.certificates || []).length})</h2>
      </div>
      ${(res.certificates || []).length ? res.certificates.map((cert) => `
      <div class="card card--arch" style="text-align:center;background:linear-gradient(180deg,#fff,var(--color-ivory));border:2px solid var(--color-gold-royal);margin-bottom:1rem;">
        <div class="nav__logo" style="margin:0 auto 0.65rem;" aria-hidden="true">نور</div>
        <h3 style="margin:0;font-size:1.35rem;">Noor e Quraan Academy</h3>
        <p style="margin:0.2rem 0 0.75rem;font-size:0.84rem;color:var(--color-slate);">Certificate ID: <strong>${esc(cert.certificate_code)}</strong></p>
        <p style="margin:0.35rem 0;">This certifies that <strong>${esc(overviewCache?.profile?.fullName || currentUser.fullName)}</strong> (Student ID: <strong>${esc(overviewCache?.profile?.studentCode || currentUser.code || '')}</strong>)</p>
        <p style="margin:0.35rem 0;">has earned <strong>${esc(cert.title)}</strong> (${esc(cert.courseName)}).</p>
        <p style="margin:0.35rem 0;font-size:0.82rem;">Issued on: ${esc(cert.issued_date)} ${cert.remarks ? '• ' + esc(cert.remarks) : ''}</p>
        <button type="button" class="btn btn--sm btn--outline no-print" onclick="window.print()" style="margin-top:0.5rem;">Download / Print Certificate</button>
      </div>`).join('') : '<div class="empty-state">No certificates issued yet. Approved certificates from administration will appear here.</div>'}
    </section>

    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Study Materials</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Title</th><th>Type</th><th>Download / Link</th></tr></thead>
        <tbody>${res.materials.map((m) => `<tr>
          <td><strong>${esc(m.title)}</strong><br><small>${esc(m.description || '')}</small></td>
          <td>${esc(m.material_type)}</td>
          <td>${m.downloadUrl ? `<a href="${esc(m.downloadUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--outline">Open / Download</a>` : '—'}</td>
        </tr>`).join('') || '<tr><td colspan="3">No study materials shared yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;

  mount.querySelectorAll('[data-attempt-exam]').forEach((btn) => btn.addEventListener('click', () => {
    const exam = res.tests.find((t) => t.id === btn.dataset.attemptExam);
    if (!exam) return;
    openModal(`Attempt Exam — ${exam.title} (${exam.duration_minutes || 30} mins)`, `<form id="stu-exam-attempt-form" class="grid" style="gap:1rem;">
      ${(exam.questions || []).map((qn, idx) => `<div class="card" style="padding:0.85rem;">
        <p style="margin:0 0 0.5rem;"><strong>Q${idx + 1} (${qn.marks} marks):</strong> ${esc(qn.question_text)}</p>
        ${qn.question_type === 'mcq'
          ? (qn.options_json || []).map((opt) => `<label class="form-check" style="margin:0.25rem 0;"><input type="radio" name="q_${qn.id}" value="${esc(opt)}" required><span>${esc(opt)}</span></label>`).join('')
          : `<textarea name="q_${qn.id}" rows="3" class="form-control" placeholder="Write your answer..." required></textarea>`}
      </div>`).join('')}
      <button type="submit" class="btn btn--primary">Submit Examination</button>
    </form>`);
    document.getElementById('stu-exam-attempt-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const answers = {};
      for (const qn of exam.questions || []) {
        answers[qn.id] = fd.get(`q_${qn.id}`) || '';
      }
      try {
        await NQA_API.request('/api/student?resource=academics', {
          method: 'POST',
          body: { testId: exam.id, answers },
        });
        closeModal();
        toast('Examination submitted!');
        await renderAcademics(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  }));
}

async function renderFeedback(mount) {
  const res = await NQA_API.request('/api/student?resource=feedback');
  mount.innerHTML = `
    <div class="grid grid-2" style="align-items:start;">
      <section class="dashboard-panel" style="margin-top:0;">
        <div class="dashboard-panel__header"><h2>Submit Feedback</h2></div>
        <form id="stu-feedback-form" class="grid" style="gap:0.75rem;">
          <div class="form-group"><label class="form-label">Category</label>
            <select name="category" class="form-control"><option>General</option><option>Class &amp; Teacher</option><option>Technical Support</option><option>Suggestion</option></select>
          </div>
          <div class="form-group"><label class="form-label">Subject*</label><input name="subject" class="form-control" required></div>
          <div class="form-group"><label class="form-label">Rating (1-5)</label><input name="rating" type="number" min="1" max="5" value="5" class="form-control"></div>
          <div class="form-group"><label class="form-label">Message*</label><textarea name="message" rows="3" class="form-control" required></textarea></div>
          <button type="submit" class="btn btn--primary">Submit Feedback</button>
        </form>
      </section>
      <section class="dashboard-panel" style="margin-top:0;">
        <div class="dashboard-panel__header"><h2>My Previous Feedback</h2></div>
        <div class="grid" style="gap:0.65rem;">
          ${(res.feedback || []).map((f) => `<article class="card">
            <div style="display:flex;justify-content:space-between;"><strong>${esc(f.subject)}</strong>${statusBadge(f.status)}</div>
            <p class="card__text" style="margin:0.3rem 0;">${esc(f.message)}</p>
            ${f.admin_response ? `<div class="notice-banner notice-banner--info" style="margin-top:0.4rem;"><strong>Admin Reply:</strong> ${esc(f.admin_response)}</div>` : ''}
          </article>`).join('') || '<div class="empty-state">No feedback submitted yet.</div>'}
        </div>
      </section>
    </div>
    ${NQA_DASHBOARD.renderHelpSupportCard()}`;
  document.getElementById('stu-feedback-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await NQA_API.request('/api/student?resource=feedback', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
      toast('Feedback submitted. Thank you!');
      await renderFeedback(mount);
    } catch (err) { toast(err.message, 'error'); }
  });
}

async function renderFees(mount) {
  const res = await NQA_API.request('/api/student?resource=fees');
  const f = res.feeSummary;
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
    </section>

    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h3>Payment History &amp; Receipts</h3></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Receipt #</th><th>Amount</th><th>Method</th><th>Status</th><th>Receipt</th></tr></thead>
        <tbody>${res.payments.map((p) => `<tr>
          <td><strong>${esc(p.receipt_code)}</strong></td>
          <td>₹${Number(p.amount)}</td>
          <td>${esc(p.payment_method)}</td>
          <td>${statusBadge(p.status)}</td>
          <td>${p.status === 'verified' ? `<button type="button" class="btn btn--sm btn--outline" data-stu-rcp="${p.id}">Download Receipt</button>` : '—'}</td>
        </tr>`).join('') || '<tr><td colspan="5">No payment history yet.</td></tr>'}</tbody>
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
          body: {
            paymentId: orderRes.paymentId,
            orderId: orderRes.order.orderId,
            simulateTestSuccess: true,
          },
        });
        toast(ver.message || 'Test Mode payment verified!');
        await renderFees(mount);
      } else {
        toast(`Order ${orderRes.order.orderId} created. Complete checkout in Razorpay.`);
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }));

  mount.querySelectorAll('[data-stu-rcp]').forEach((btn) =>
    btn.addEventListener('click', () => NQA_DASHBOARD.openReceiptModal(btn.dataset.stuRcp))
  );
}

async function renderNotices(mount) {
  const ov = overviewCache || (await NQA_API.request('/api/student?resource=overview'));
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
