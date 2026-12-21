const { esc, toast, statusBadge, openModal, closeModal } = NQA_DASHBOARD;

let currentUser = null;
let activeTab = 'overview';
let cache = { courses: [], batches: [], teachers: [], students: [] };

document.addEventListener('DOMContentLoaded', async () => {
  NQA_LANGUAGE.init();
  const me = await NQA_DASHBOARD.guardRole('super_admin', '../../login/admin.html');
  if (!me) return;
  currentUser = me.user;
  document.body.style.visibility = 'visible';
  document.getElementById('dash-user-meta').textContent = `${currentUser.fullName} • ${currentUser.email}`;
  const modeBadge = document.getElementById('dash-mode-badge');
  if (modeBadge) {
    modeBadge.textContent = me.appMode === 'production' ? 'Production Mode' : 'Demo Database Mode';
    modeBadge.className = me.appMode === 'production' ? 'badge badge--emerald' : 'badge badge--gold';
  }

  NQA_DASHBOARD.bindShellControls((tab) => loadTab(tab));
  const initialHash = location.hash.replace('#', '');
  if (initialHash) {
    const btn = document.querySelector(`[data-tab="${initialHash}"]`);
    if (btn) {
      document.querySelectorAll('[data-tab]').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      activeTab = initialHash;
    }
  }
  await preloadLookups();
  await loadTab(activeTab);
});

async function preloadLookups() {
  try {
    const [cRes, bRes, tRes, sRes] = await Promise.all([
      NQA_API.request('/api/admin-academics?resource=courses'),
      NQA_API.request('/api/admin-academics?resource=batches'),
      NQA_API.request('/api/admin-users?resource=teachers'),
      NQA_API.request('/api/admin-users?resource=students'),
    ]);
    cache.courses = cRes.courses || [];
    cache.batches = bRes.batches || [];
    cache.teachers = tRes.teachers || [];
    cache.students = sRes.students || [];
  } catch {
    // Will retry per tab
  }
}

async function loadTab(tab) {
  activeTab = tab;
  const mount = document.getElementById('dashboard-content');
  mount.innerHTML = '<div class="skeleton"></div>';
  try {
    switch (tab) {
      case 'overview': return await renderOverview(mount);
      case 'students': return await renderStudents(mount);
      case 'teachers': return await renderTeachers(mount);
      case 'courses': return await renderCourses(mount);
      case 'batches': return await renderBatches(mount);
      case 'admissions': return await renderAdmissions(mount);
      case 'sessions': return await renderSessions(mount);
      case 'attendance': return await renderAttendance(mount);
      case 'homework': return await renderAcademicsTab(mount, 'homework');
      case 'tests': return await renderAcademicsTab(mount, 'tests');
      case 'progress': return await renderAcademicsTab(mount, 'progress');
      case 'certificates': return await renderCertificates(mount);
      case 'fees': return await renderFees(mount);
      case 'donations': return await renderDonations(mount);
      case 'notices': return await renderNotices(mount);
      case 'messages': return await renderMessages(mount);
      case 'feedback': return await renderFeedbackAdmin(mount);
      case 'reports': return await renderReports(mount);
      case 'settings': return await renderSettings(mount);
      case 'account':
        mount.innerHTML = NQA_DASHBOARD.renderAccountSettingsPanel(currentUser);
        NQA_DASHBOARD.bindAccountSettingsForm();
        return;
      default: return await renderOverview(mount);
    }
  } catch (err) {
    mount.innerHTML = `<div class="notice-banner" style="border-color:#b42318;">Error loading ${esc(tab)}: ${esc(err.message)}</div>`;
  }
}

async function renderOverview(mount) {
  const data = await NQA_API.request('/api/admin-academics?resource=overview');
  const m = data.metrics;
  mount.innerHTML = `
    <div class="dashboard-grid">
      <article class="metric-card"><span>Total Students</span><strong>${m.totalStudents}</strong></article>
      <article class="metric-card"><span>Active Students</span><strong>${m.activeStudents}</strong></article>
      <article class="metric-card"><span>Active Teachers</span><strong>${m.totalTeachers}</strong></article>
      <article class="metric-card"><span>Total Courses</span><strong>${m.totalCourses}</strong></article>
      <article class="metric-card"><span>Active Batches</span><strong>${m.activeBatches}</strong></article>
      <article class="metric-card"><span>Pending Admissions</span><strong>${m.pendingAdmissions}</strong></article>
      <article class="metric-card"><span>Today's Classes (${esc(data.today)})</span><strong>${m.todaysClasses}</strong></article>
      <article class="metric-card"><span>Monthly Fee Collection</span><strong>₹${Number(m.monthlyFeeCollection).toLocaleString('en-IN')}</strong></article>
      <article class="metric-card"><span>Pending Fees</span><strong>₹${Number(m.pendingFees).toLocaleString('en-IN')}</strong></article>
      <article class="metric-card"><span>Overall Attendance</span><strong>${m.attendancePercentage}%</strong></article>
      <article class="metric-card"><span>New Contact Messages</span><strong>${m.newContactMessages}</strong></article>
      <article class="metric-card"><span>Pending UPI Donations</span><strong>${m.pendingDonations}</strong></article>
    </div>

    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Recent Administrative &amp; Security Activities</h2>
      </div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Time (IST)</th><th>Role</th><th>Action</th><th>Entity</th></tr></thead>
          <tbody>
            ${(data.recentActivities || []).length
              ? data.recentActivities.map((a) => `<tr>
                  <td>${esc(new Date(a.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))}</td>
                  <td>${esc(a.actor_role)}</td>
                  <td><strong>${esc(a.action)}</strong></td>
                  <td>${esc(a.entity_type)}</td>
                </tr>`).join('')
              : '<tr><td colspan="4">No audit activities recorded yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>`;
}

// --- STUDENTS ---
async function renderStudents(mount, query = '') {
  const res = await NQA_API.request(`/api/admin-users?resource=students${query ? '&search=' + encodeURIComponent(query) : ''}`);
  cache.students = res.students || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Student Management (${cache.students.length})</h2>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          <a href="/api/admin-users?resource=students&format=csv" class="btn btn--sm btn--outline">Export CSV</a>
          <button type="button" id="btn-add-student" class="btn btn--sm btn--primary">+ Add Student</button>
        </div>
      </div>
      <div class="toolbar">
        <input type="search" id="stu-search-input" class="form-control" value="${esc(query)}" placeholder="Search name, ID, email, phone...">
        <button type="button" id="stu-search-btn" class="btn btn--sm btn--outline">Search</button>
      </div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Student ID</th><th>Name</th><th>Course &amp; Batch</th><th>Contact</th><th>Due</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${cache.students.length ? cache.students.map((s) => `<tr>
              <td><strong>${esc(s.student_code)}</strong></td>
              <td>${esc(s.full_name)}<br><small style="color:var(--color-slate);">${esc(s.email)}</small></td>
              <td>${esc(s.courseName)}<br><small>${esc(s.batchName)}</small></td>
              <td>${esc(s.phone)}</td>
              <td>₹${Number(s.totalDue || 0)}</td>
              <td>${statusBadge(s.status)}</td>
              <td style="display:flex;gap:0.35rem;flex-wrap:wrap;">
                <button type="button" class="btn btn--sm btn--outline" data-stu-transfer="${s.id}">Transfer</button>
                <button type="button" class="btn btn--sm btn--outline" data-stu-reset="${s.id}">Reset Pass</button>
                <button type="button" class="btn btn--sm btn--outline" data-stu-toggle="${s.id}">${s.status === 'active' ? 'Deactivate' : 'Activate'}</button>
              </td>
            </tr>`).join('') : '<tr><td colspan="7">No students found.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>`;

  document.getElementById('stu-search-btn')?.addEventListener('click', () => {
    renderStudents(mount, document.getElementById('stu-search-input').value.trim());
  });

  document.getElementById('btn-add-student')?.addEventListener('click', () => {
    openModal('Add New Student', `
      <form id="modal-add-student" class="form-grid">
        <div class="form-group"><label class="form-label">Full Name*</label><input name="fullName" class="form-control" required></div>
        <div class="form-group"><label class="form-label">Email*</label><input name="email" type="email" class="form-control" required></div>
        <div class="form-group"><label class="form-label">Phone*</label><input name="phone" class="form-control" required></div>
        <div class="form-group"><label class="form-label">Guardian Name</label><input name="guardianName" class="form-control"></div>
        <div class="form-group"><label class="form-label">Course</label>
          <select name="courseId" class="form-control">
            <option value="">Select course</option>
            ${cache.courses.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Batch</label>
          <select name="batchId" class="form-control">
            <option value="">Unassigned</option>
            ${cache.batches.map((b) => `<option value="${b.id}">${esc(b.name)} (${b.enrolledCount}/${b.max_capacity})</option>`).join('')}
          </select>
        </div>
        <div class="form-group form-group--full"><button type="submit" class="btn btn--primary">Create Student &amp; Account</button></div>
      </form>
    `);
    document.getElementById('modal-add-student').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await NQA_API.request('/api/admin-users?resource=students', {
          method: 'POST',
          body: Object.fromEntries(fd.entries()),
        });
        closeModal();
        openModal('Student Account Created', `
          <div class="notice-banner notice-banner--info">Share these temporary login credentials securely with the student. Password change is enforced on first login.</div>
          <p><strong>Student ID:</strong> ${esc(res.credentials.studentCode)}</p>
          <p><strong>Email:</strong> ${esc(res.credentials.email)}</p>
          <p><strong>Temporary Password:</strong> <code>${esc(res.credentials.tempPassword)}</code></p>
        `);
        await preloadLookups();
        await renderStudents(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });

  mount.querySelectorAll('[data-stu-transfer]').forEach((btn) => btn.addEventListener('click', () => {
    const id = btn.dataset.stuTransfer;
    openModal('Transfer Student Batch', `
      <form id="modal-transfer-form" class="grid" style="gap:0.85rem;">
        <div class="form-group">
          <label class="form-label">Select Target Batch</label>
          <select name="batchId" class="form-control" required>
            ${cache.batches.map((b) => `<option value="${b.id}">${esc(b.name)} (${b.enrolledCount}/${b.max_capacity})</option>`).join('')}
          </select>
        </div>
        <button type="submit" class="btn btn--primary">Confirm Transfer</button>
      </form>
    `);
    document.getElementById('modal-transfer-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await NQA_API.request('/api/admin-users?resource=students', {
          method: 'PATCH',
          body: { id, action: 'transfer-batch', batchId: new FormData(e.target).get('batchId') },
        });
        closeModal();
        toast('Student transferred successfully.');
        await preloadLookups();
        await renderStudents(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  }));

  mount.querySelectorAll('[data-stu-reset]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      const res = await NQA_API.request('/api/admin-users?resource=students', {
        method: 'PATCH',
        body: { id: btn.dataset.stuReset, action: 'reset-password' },
      });
      openModal('Password Reset', `<p>Student ID: <strong>${esc(res.studentCode)}</strong></p><p>New Temporary Password: <code>${esc(res.tempPassword)}</code></p>`);
    } catch (err) { toast(err.message, 'error'); }
  }));

  mount.querySelectorAll('[data-stu-toggle]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      await NQA_API.request('/api/admin-users?resource=students', {
        method: 'PATCH',
        body: { id: btn.dataset.stuToggle, action: 'toggle-status' },
      });
      toast('Student account status updated.');
      await renderStudents(mount, query);
    } catch (err) { toast(err.message, 'error'); }
  }));
}

// --- TEACHERS ---
async function renderTeachers(mount) {
  const res = await NQA_API.request('/api/admin-users?resource=teachers');
  cache.teachers = res.teachers || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Faculty &amp; Teacher Management (${cache.teachers.length})</h2>
        <button type="button" id="btn-add-teacher" class="btn btn--sm btn--primary">+ Add Teacher</button>
      </div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Teacher ID</th><th>Name</th><th>Role</th><th>Assigned Batches</th><th>Sessions</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${cache.teachers.map((t) => `<tr>
              <td><strong>${esc(t.teacher_code)}</strong></td>
              <td>${esc(t.full_name)}<br><small style="color:var(--color-slate);">${esc(t.email || '—')}</small></td>
              <td>${esc(t.role_title)}</td>
              <td>${(t.assignedBatches || []).map((b) => `<span class="badge badge--gold">${esc(b.name)}</span>`).join(' ') || 'None'}</td>
              <td>${t.sessionsCount || 0}</td>
              <td>${statusBadge(t.status)}</td>
              <td style="display:flex;gap:0.35rem;flex-wrap:wrap;">
                ${t.user_id ? `<button type="button" class="btn btn--sm btn--primary" data-tch-perms="${t.id}">Permissions</button>
                <button type="button" class="btn btn--sm btn--outline" data-tch-reset="${t.id}">Reset Pass</button>` : ''}
                <button type="button" class="btn btn--sm btn--outline" data-tch-toggle="${t.id}">${t.status === 'active' ? 'Deactivate' : 'Activate'}</button>
              </td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>`;

  document.getElementById('btn-add-teacher')?.addEventListener('click', () => {
    openModal('Add New Teacher', `
      <form id="modal-add-teacher" class="form-grid">
        <div class="form-group"><label class="form-label">Full Name*</label><input name="fullName" class="form-control" required></div>
        <div class="form-group"><label class="form-label">Email*</label><input name="email" type="email" class="form-control" required></div>
        <div class="form-group"><label class="form-label">Role Title*</label><input name="roleTitle" class="form-control" value="Quran & Islamic Studies Teacher" required></div>
        <div class="form-group"><label class="form-label">Phone</label><input name="phone" class="form-control"></div>
        <div class="form-group form-group--full"><label class="form-label">Qualification</label><input name="qualification" class="form-control"></div>
        <div class="form-group form-group--full"><button type="submit" class="btn btn--primary">Create Teacher Account</button></div>
      </form>
    `);
    document.getElementById('modal-add-teacher').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await NQA_API.request('/api/admin-users?resource=teachers', {
          method: 'POST',
          body: Object.fromEntries(new FormData(e.target).entries()),
        });
        closeModal();
        openModal('Teacher Created', `
          <p><strong>Teacher ID:</strong> ${esc(res.credentials.teacherCode)}</p>
          <p><strong>Email:</strong> ${esc(res.credentials.email)}</p>
          <p><strong>Temporary Password:</strong> <code>${esc(res.credentials.tempPassword)}</code></p>
        `);
        await preloadLookups();
        await renderTeachers(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });

  mount.querySelectorAll('[data-tch-reset]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      const res = await NQA_API.request('/api/admin-users?resource=teachers', {
        method: 'PATCH',
        body: { id: btn.dataset.tchReset, action: 'reset-password' },
      });
      openModal('Teacher Password Reset', `<p>Teacher ID: <strong>${esc(res.teacherCode)}</strong></p><p>New Password: <code>${esc(res.tempPassword)}</code></p>`);
    } catch (err) { toast(err.message, 'error'); }
  }));

  mount.querySelectorAll('[data-tch-toggle]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      await NQA_API.request('/api/admin-users?resource=teachers', {
        method: 'PATCH',
        body: { id: btn.dataset.tchToggle, action: 'toggle-status' },
      });
      toast('Teacher status updated.');
      await renderTeachers(mount);
    } catch (err) { toast(err.message, 'error'); }
  }));

  mount.querySelectorAll('[data-tch-perms]').forEach((btn) => btn.addEventListener('click', () => {
    const tch = cache.teachers.find((t) => t.id === btn.dataset.tchPerms);
    const p = tch?.permissions || {};
    const chk = (name, label, val) => `<label class="form-check"><input type="checkbox" name="${name}" ${val ? 'checked' : ''}><span>${label}</span></label>`;
    openModal(`Permissions — ${tch.full_name}`, `<form id="modal-tch-perms" class="grid" style="gap:0.65rem;">
      ${chk('can_edit_attendance', 'Can edit attendance records', p.can_edit_attendance !== false)}
      ${chk('can_delete_own_homework', 'Can delete own homework', p.can_delete_own_homework !== false)}
      ${chk('can_publish_exam_results', 'Can publish examination results', p.can_publish_exam_results !== false)}
      ${chk('can_manage_class_links', 'Can manage Google Meet links', p.can_manage_class_links !== false)}
      ${chk('can_approve_admissions', 'Can approve admissions', Boolean(p.can_approve_admissions))}
      ${chk('can_issue_certificates', 'Can issue certificates', Boolean(p.can_issue_certificates))}
      <button type="submit" class="btn btn--primary" style="margin-top:0.5rem;">Save Permissions</button>
    </form>`);
    document.getElementById('modal-tch-perms').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await NQA_API.request('/api/admin-users?resource=teachers', {
          method: 'PATCH',
          body: {
            id: tch.id,
            action: 'update-permissions',
            can_edit_attendance: f.can_edit_attendance.checked,
            can_delete_own_homework: f.can_delete_own_homework.checked,
            can_publish_exam_results: f.can_publish_exam_results.checked,
            can_manage_class_links: f.can_manage_class_links.checked,
            can_approve_admissions: f.can_approve_admissions.checked,
            can_issue_certificates: f.can_issue_certificates.checked,
          },
        });
        closeModal();
        toast('Teacher permissions updated.');
        await renderTeachers(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  }));
}

// --- COURSES ---
async function renderCourses(mount) {
  const res = await NQA_API.request('/api/admin-academics?resource=courses');
  cache.courses = res.courses || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Course &amp; Fee Structure Management (${cache.courses.length})</h2>
        <button type="button" id="btn-add-course" class="btn btn--sm btn--primary">+ Add Course</button>
      </div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Course</th><th>Category</th><th>Duration</th><th>Admission Fee</th><th>Monthly Fee</th><th>Public Fees</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${cache.courses.map((c) => `<tr>
              <td><strong>${esc(c.name)}</strong><br><small>${esc(c.level)}</small></td>
              <td>${esc(c.category)}</td>
              <td>${esc(c.duration)}</td>
              <td>₹${Number(c.admission_fee || 0)}</td>
              <td>₹${Number(c.monthly_fee || 0)}</td>
              <td>${esc(c.fee_display_mode)}</td>
              <td>${c.is_archived ? statusBadge('Archived') : (c.is_published ? statusBadge('Published') : statusBadge('Draft'))}</td>
              <td><button type="button" class="btn btn--sm btn--outline" data-edit-course="${c.id}">Edit</button></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>`;

  const openCourseModal = (existing = null) => {
    openModal(existing ? `Edit ${existing.name}` : 'Create Course', `
      <form id="modal-course-form" class="form-grid">
        <div class="form-group"><label class="form-label">Course Name*</label><input name="name" class="form-control" value="${esc(existing?.name || '')}" required></div>
        <div class="form-group"><label class="form-label">Category</label>
          <select name="category" class="form-control">
            <option value="quran" ${existing?.category === 'quran' ? 'selected' : ''}>Quran</option>
            <option value="studies" ${existing?.category === 'studies' ? 'selected' : ''}>Islamic Studies</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label">Level*</label><input name="level" class="form-control" value="${esc(existing?.level || 'Beginner')}" required></div>
        <div class="form-group"><label class="form-label">Duration*</label><input name="duration" class="form-control" value="${esc(existing?.duration || '6 Months')}" required></div>
        <div class="form-group"><label class="form-label">Admission Fee (INR)</label><input name="admissionFee" type="number" min="0" class="form-control" value="${existing?.admission_fee ?? 0}"></div>
        <div class="form-group"><label class="form-label">Monthly Fee (INR)</label><input name="monthlyFee" type="number" min="0" class="form-control" value="${existing?.monthly_fee ?? 0}"></div>
        <div class="form-group"><label class="form-label">Public Fee Display</label>
          <select name="feeDisplayMode" class="form-control">
            <option value="published" ${existing?.fee_display_mode === 'published' ? 'selected' : ''}>Published on Website</option>
            <option value="contact" ${existing?.fee_display_mode === 'contact' ? 'selected' : ''}>Show "Contact Academy"</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label">Published on Website</label>
          <select name="isPublished" class="form-control">
            <option value="true" ${existing?.is_published !== false ? 'selected' : ''}>Yes</option>
            <option value="false" ${existing?.is_published === false ? 'selected' : ''}>No</option>
          </select>
        </div>
        <div class="form-group form-group--full"><label class="form-label">Summary*</label><textarea name="summary" rows="2" class="form-control" required>${esc(existing?.summary || '')}</textarea></div>
        <div class="form-group form-group--full"><button type="submit" class="btn btn--primary">Save Course</button></div>
      </form>
    `);
    document.getElementById('modal-course-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = Object.fromEntries(new FormData(e.target).entries());
      raw.isPublished = raw.isPublished === 'true';
      raw.admissionFee = Number(raw.admissionFee || 0);
      raw.monthlyFee = Number(raw.monthlyFee || 0);
      if (existing) raw.id = existing.id;
      try {
        await NQA_API.request('/api/admin-academics?resource=courses', {
          method: existing ? 'PATCH' : 'POST',
          body: raw,
        });
        closeModal();
        toast('Course saved.');
        await preloadLookups();
        await renderCourses(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  };

  document.getElementById('btn-add-course')?.addEventListener('click', () => openCourseModal(null));
  mount.querySelectorAll('[data-edit-course]').forEach((btn) =>
    btn.addEventListener('click', () => openCourseModal(cache.courses.find((c) => c.id === btn.dataset.editCourse)))
  );
}

// --- BATCHES ---
async function renderBatches(mount) {
  const res = await NQA_API.request('/api/admin-academics?resource=batches');
  cache.batches = res.batches || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Batch Management (${cache.batches.length})</h2>
        <button type="button" id="btn-add-batch" class="btn btn--sm btn--primary">+ Create Batch</button>
      </div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Batch Code</th><th>Name</th><th>Course</th><th>Teacher</th><th>Timing (IST)</th><th>Capacity</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${cache.batches.map((b) => `<tr>
              <td><strong>${esc(b.batch_code)}</strong></td>
              <td>${esc(b.name)}</td>
              <td>${esc(b.courseName)}</td>
              <td>${esc(b.teacherName)}</td>
              <td>${esc(b.class_days)} • ${esc(b.start_time)}–${esc(b.end_time)}</td>
              <td><strong>${b.enrolledCount}/${b.max_capacity}</strong></td>
              <td>${statusBadge(b.status)}</td>
              <td><button type="button" class="btn btn--sm btn--outline" data-edit-batch="${b.id}">Edit</button></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>`;

  const openBatchModal = (existing = null) => {
    openModal(existing ? `Edit ${existing.name}` : 'Create New Batch', `
      <form id="modal-batch-form" class="form-grid">
        <div class="form-group"><label class="form-label">Batch Name*</label><input name="name" class="form-control" value="${esc(existing?.name || '')}" required></div>
        <div class="form-group"><label class="form-label">Course*</label>
          <select name="courseId" class="form-control" required>
            ${cache.courses.map((c) => `<option value="${c.id}" ${existing?.course_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Assigned Teacher</label>
          <select name="teacherId" class="form-control">
            <option value="">Unassigned</option>
            ${cache.teachers.filter((t) => t.status === 'active').map((t) => `<option value="${t.id}" ${existing?.teacher_id === t.id ? 'selected' : ''}>${esc(t.full_name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Max Capacity (20-30 default)</label><input name="maxCapacity" type="number" min="1" max="100" class="form-control" value="${existing?.max_capacity ?? 25}" required></div>
        <div class="form-group"><label class="form-label">Class Days</label><input name="classDays" class="form-control" value="${esc(existing?.class_days || 'Mon-Fri')}" required></div>
        <div class="form-group"><label class="form-label">Start Time (IST)</label><input name="startTime" class="form-control" value="${esc(existing?.start_time || '16:00')}" required></div>
        <div class="form-group"><label class="form-label">End Time (IST)</label><input name="endTime" class="form-control" value="${esc(existing?.end_time || '16:45')}" required></div>
        <div class="form-group"><label class="form-label">Status</label>
          <select name="status" class="form-control">
            ${['active', 'upcoming', 'completed', 'archived'].map((st) => `<option value="${st}" ${existing?.status === st ? 'selected' : ''}>${st}</option>`).join('')}
          </select>
        </div>
        <div class="form-group form-group--full"><label class="form-label">Google Meet Link (Private to Batch)</label><input name="meetLink" type="url" class="form-control" value="${esc(existing?.meet_link || '')}" placeholder="https://meet.google.com/..."></div>
        <div class="form-group form-group--full"><button type="submit" class="btn btn--primary">Save Batch</button></div>
      </form>
    `);
    document.getElementById('modal-batch-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = Object.fromEntries(new FormData(e.target).entries());
      raw.maxCapacity = Number(raw.maxCapacity || 25);
      if (existing) raw.id = existing.id;
      try {
        await NQA_API.request('/api/admin-academics?resource=batches', {
          method: existing ? 'PATCH' : 'POST',
          body: raw,
        });
        closeModal();
        toast('Batch saved.');
        await preloadLookups();
        await renderBatches(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  };

  document.getElementById('btn-add-batch')?.addEventListener('click', () => openBatchModal(null));
  mount.querySelectorAll('[data-edit-batch]').forEach((btn) =>
    btn.addEventListener('click', () => openBatchModal(cache.batches.find((b) => b.id === btn.dataset.editBatch)))
  );
}

// --- ADMISSIONS ---
async function renderAdmissions(mount) {
  const res = await NQA_API.request('/api/admin-users?resource=admissions');
  const list = res.admissions || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Online Admissions (${list.length})</h2></div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Ref #</th><th>Applicant</th><th>Course &amp; Mode</th><th>Contact</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${list.length ? list.map((a) => `<tr>
              <td><strong>${esc(a.admission_code)}</strong></td>
              <td>${esc(a.full_name)}<br><small>${esc(a.email)}</small></td>
              <td>${esc(a.courseName)}<br><small>${esc(a.preferred_mode)} • ${esc(a.preferred_timing)}</small></td>
              <td>${esc(a.phone)}</td>
              <td>${statusBadge(a.status)}</td>
              <td style="display:flex;gap:0.35rem;flex-wrap:wrap;">
                ${a.status !== 'Approved' ? `
                  <button type="button" class="btn btn--sm btn--primary" data-adm-approve="${a.id}">Approve</button>
                  <button type="button" class="btn btn--sm btn--outline" data-adm-review="${a.id}">Review</button>
                  <button type="button" class="btn btn--sm btn--outline" data-adm-reject="${a.id}">Reject</button>
                ` : '<span style="font-size:0.78rem;color:var(--color-success);">Student Created</span>'}
              </td>
            </tr>`).join('') : '<tr><td colspan="6">No admissions found.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>`;

  mount.querySelectorAll('[data-adm-approve]').forEach((btn) => btn.addEventListener('click', () => {
    const adm = list.find((a) => a.id === btn.dataset.admApprove);
    openModal(`Approve ${adm.admission_code}`, `
      <form id="modal-approve-adm" class="grid" style="gap:0.85rem;">
        <p>Applicant: <strong>${esc(adm.full_name)}</strong> (${esc(adm.courseName)})</p>
        <div class="form-group">
          <label class="form-label">Assign Batch</label>
          <select name="batchId" class="form-control">
            <option value="">Assign later</option>
            ${cache.batches.map((b) => `<option value="${b.id}">${esc(b.name)} (${b.enrolledCount}/${b.max_capacity})</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Review Notes</label><input name="reviewNotes" class="form-control"></div>
        <button type="submit" class="btn btn--primary">Approve &amp; Create Student Account</button>
      </form>
    `);
    document.getElementById('modal-approve-adm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const out = await NQA_API.request('/api/admin-users?resource=admissions', {
          method: 'PATCH',
          body: { id: adm.id, action: 'approve', batchId: fd.get('batchId') || null, reviewNotes: fd.get('reviewNotes') },
        });
        closeModal();
        openModal('Admission Approved!', `
          <div class="notice-banner notice-banner--info">${esc(out.message)}</div>
          <p><strong>Student ID:</strong> ${esc(out.credentials.studentCode)}</p>
          <p><strong>Email:</strong> ${esc(out.credentials.email)}</p>
          <p><strong>Temporary Password:</strong> <code>${esc(out.credentials.tempPassword)}</code></p>
        `);
        await preloadLookups();
        await renderAdmissions(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  }));

  mount.querySelectorAll('[data-adm-review], [data-adm-reject]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const id = btn.dataset.admReview || btn.dataset.admReject;
      const action = btn.dataset.admReview ? 'under-review' : 'reject';
      try {
        await NQA_API.request('/api/admin-users?resource=admissions', { method: 'PATCH', body: { id, action } });
        toast('Admission status updated.');
        await renderAdmissions(mount);
      } catch (err) { toast(err.message, 'error'); }
    })
  );
}

// --- LIVE CLASSES & WEEKLY TIMETABLE ---
async function renderSessions(mount) {
  const [res, ttRes] = await Promise.all([
    NQA_API.request('/api/admin-academics?resource=sessions'),
    NQA_API.request('/api/admin-academics?resource=timetable'),
  ]);
  const sessions = res.sessions || [];
  const timetable = ttRes.timetable || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Live Class Schedules &amp; Google Meet (${sessions.length})</h2>
        <button type="button" id="btn-add-session" class="btn btn--sm btn--primary">+ Schedule Class</button>
      </div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Title</th><th>Batch</th><th>Teacher</th><th>Date &amp; Time (IST)</th><th>Status</th><th>Meet Link</th></tr></thead>
          <tbody>
            ${sessions.map((s) => `<tr>
              <td><strong>${esc(s.title)}</strong></td>
              <td>${esc(s.batchName)}</td>
              <td>${esc(s.teacherName)}</td>
              <td>${esc(s.session_date)} • ${esc(s.start_time)}–${esc(s.end_time)}</td>
              <td>${statusBadge(s.status)}</td>
              <td>${s.meet_link ? `<a href="${esc(s.meet_link)}" target="_blank" rel="noopener noreferrer" class="btn btn--sm btn--outline">Open Meet</a>` : '—'}</td>
            </tr>`).join('') || '<tr><td colspan="6">No sessions scheduled.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h3>Weekly Timetable (${timetable.length})</h3>
        <button type="button" id="btn-add-timetable" class="btn btn--sm btn--outline">+ Add Timetable Slot</button>
      </div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Day</th><th>Batch</th><th>Subject / Class</th><th>Time (IST)</th><th>Platform</th><th>Actions</th></tr></thead>
          <tbody>
            ${timetable.map((t) => `<tr>
              <td><strong>${esc(t.day_of_week)}</strong></td>
              <td>${esc(t.batchName)}</td>
              <td>${esc(t.subject || t.title)}</td>
              <td>${esc(t.start_time)}–${esc(t.end_time)}</td>
              <td>${esc(t.platform || 'Google Meet')}</td>
              <td style="display:flex;gap:0.35rem;flex-wrap:wrap;">
                <button type="button" class="btn btn--sm btn--outline" data-edit-tt="${t.id}">Edit</button>
                <button type="button" class="btn btn--sm btn--outline" data-del-tt="${t.id}">Remove</button>
              </td>
            </tr>`).join('') || '<tr><td colspan="6">No weekly timetable slots configured yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>`;

  const openTimetableModal = (existing = null) => {
    openModal(existing ? 'Edit Weekly Timetable Slot' : 'Add Weekly Timetable Slot', `<form id="modal-add-tt" class="form-grid">
      <div class="form-group"><label class="form-label">Batch*</label>
        <select name="batchId" class="form-control" required>${cache.batches.map((b) => `<option value="${b.id}" ${existing?.batch_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
      </div>
      <div class="form-group"><label class="form-label">Day of Week*</label>
        <select name="dayOfWeek" class="form-control">${['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map((d) => `<option ${existing?.day_of_week === d ? 'selected' : ''}>${d}</option>`).join('')}</select>
      </div>
      <div class="form-group"><label class="form-label">Start Time*</label><input name="startTime" class="form-control" value="${esc(existing?.start_time || '16:00')}" required></div>
      <div class="form-group"><label class="form-label">End Time*</label><input name="endTime" class="form-control" value="${esc(existing?.end_time || '16:45')}" required></div>
      <div class="form-group"><label class="form-label">Subject</label><input name="subject" class="form-control" value="${esc(existing?.subject || '')}" placeholder="e.g., Tajweed Rules"></div>
      <div class="form-group"><label class="form-label">Platform</label>
        <select name="platform" class="form-control"><option ${existing?.platform === 'Google Meet' ? 'selected' : ''}>Google Meet</option><option ${existing?.platform === 'Zoom' ? 'selected' : ''}>Zoom</option></select>
      </div>
      <div class="form-group form-group--full"><label class="form-label">Class Title</label><input name="title" class="form-control" value="${esc(existing?.title || '')}" placeholder="e.g., Tajweed & Recitation"></div>
      <div class="form-group form-group--full"><label class="form-label">Online Meeting Link</label><input name="meetLink" type="url" class="form-control" value="${esc(existing?.meet_link || '')}" placeholder="https://meet.google.com/... or https://zoom.us/..."></div>
      <div class="form-group form-group--full"><button type="submit" class="btn btn--primary">Save Slot</button></div>
    </form>`);
    document.getElementById('modal-add-tt').addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = Object.fromEntries(new FormData(e.target).entries());
      if (existing) raw.id = existing.id;
      try {
        await NQA_API.request('/api/admin-academics?resource=timetable', { method: existing ? 'PATCH' : 'POST', body: raw });
        closeModal();
        toast(existing ? 'Timetable slot updated.' : 'Timetable slot added.');
        await renderSessions(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  };

  document.getElementById('btn-add-timetable')?.addEventListener('click', () => openTimetableModal(null));
  mount.querySelectorAll('[data-edit-tt]').forEach((btn) => btn.addEventListener('click', () => {
    openTimetableModal(timetable.find((t) => t.id === btn.dataset.editTt));
  }));

  mount.querySelectorAll('[data-del-tt]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      await NQA_API.request(`/api/admin-academics?resource=timetable&id=${btn.dataset.delTt}`, { method: 'DELETE' });
      toast('Timetable slot removed.');
      await renderSessions(mount);
    } catch (err) { toast(err.message, 'error'); }
  }));

  document.getElementById('btn-add-session')?.addEventListener('click', () => {
    openModal('Schedule Live Class', `
      <form id="modal-add-session" class="form-grid">
        <div class="form-group form-group--full"><label class="form-label">Class Title*</label><input name="title" class="form-control" required></div>
        <div class="form-group"><label class="form-label">Batch*</label>
          <select name="batchId" class="form-control" required>
            ${cache.batches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Date*</label><input name="sessionDate" type="date" class="form-control" value="${new Date().toISOString().slice(0, 10)}" required></div>
        <div class="form-group"><label class="form-label">Start Time*</label><input name="startTime" class="form-control" value="16:00" required></div>
        <div class="form-group"><label class="form-label">End Time*</label><input name="endTime" class="form-control" value="16:45" required></div>
        <div class="form-group form-group--full"><label class="form-label">Google Meet Link</label><input name="meetLink" type="url" class="form-control" placeholder="https://meet.google.com/..."></div>
        <div class="form-group form-group--full"><button type="submit" class="btn btn--primary">Create Schedule</button></div>
      </form>
    `);
    document.getElementById('modal-add-session').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await NQA_API.request('/api/admin-academics?resource=sessions', {
          method: 'POST',
          body: Object.fromEntries(new FormData(e.target).entries()),
        });
        closeModal();
        toast('Live class scheduled.');
        await renderSessions(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });
}

// --- ATTENDANCE ---
async function renderAttendance(mount) {
  const res = await NQA_API.request('/api/admin-academics?resource=attendance');
  const rows = res.attendance || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Attendance Records (${rows.length})</h2>
        <a href="/api/admin-academics?resource=attendance&format=csv" class="btn btn--sm btn--outline">Download CSV Report</a>
      </div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Date</th><th>Student ID</th><th>Student Name</th><th>Batch</th><th>Status</th><th>Remarks</th></tr></thead>
          <tbody>
            ${rows.slice(0, 100).map((r) => `<tr>
              <td>${esc(r.attendance_date)}</td>
              <td>${esc(r.studentCode)}</td>
              <td>${esc(r.studentName)}</td>
              <td>${esc(r.batchName)}</td>
              <td>${statusBadge(r.status)}</td>
              <td>${esc(r.remarks || '—')}</td>
            </tr>`).join('') || '<tr><td colspan="6">No attendance records yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>`;
}

// --- HOMEWORK / TESTS / PROGRESS MONITOR ---
async function renderAcademicsTab(mount, mode) {
  const res = await NQA_API.request('/api/admin-academics?resource=academics');
  if (mode === 'homework') {
    mount.innerHTML = `<section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Homework Monitor (${res.homework.length})</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Title</th><th>Batch</th><th>Teacher</th><th>Due Date</th><th>Submissions</th><th>Status</th></tr></thead>
        <tbody>${res.homework.map((h) => `<tr><td><strong>${esc(h.title)}</strong></td><td>${esc(h.batchName)}</td><td>${esc(h.teacherName)}</td><td>${esc(h.due_date)}</td><td>${h.submissionsCount}</td><td>${statusBadge(h.status)}</td></tr>`).join('') || '<tr><td colspan="6">No homework found.</td></tr>'}</tbody>
      </table></div>
    </section>`;
  } else if (mode === 'tests') {
    mount.innerHTML = `<section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Tests &amp; Results Monitor (${res.tests.length})</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Test Title</th><th>Batch</th><th>Date</th><th>Max Marks</th><th>Results Entered</th><th>Status</th></tr></thead>
        <tbody>${res.tests.map((t) => `<tr><td><strong>${esc(t.title)}</strong></td><td>${esc(t.batchName)}</td><td>${esc(t.test_date)}</td><td>${t.max_marks}</td><td>${t.resultsCount}</td><td>${statusBadge(t.status)}</td></tr>`).join('') || '<tr><td colspan="6">No tests found.</td></tr>'}</tbody>
      </table></div>
    </section>`;
  } else {
    mount.innerHTML = `<section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Student Academic Progress</h2></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Student</th><th>Batch</th><th>Lesson / Unit</th><th>Completion</th><th>Remarks</th></tr></thead>
        <tbody>${res.progress.map((p) => `<tr>
          <td><strong>${esc(p.studentName)}</strong><br><small>${esc(p.studentCode)}</small></td>
          <td>${esc(p.batchName)}</td>
          <td>${esc(p.lesson_title)}</td>
          <td><div class="progress-track"><div class="progress-fill" style="width:${p.completion_percentage}%"></div></div><small>${p.completion_percentage}%</small></td>
          <td>${esc(p.remarks || '—')}</td>
        </tr>`).join('') || '<tr><td colspan="5">No progress records yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;
  }
}

// --- FEES & PAYMENTS ---
async function renderFees(mount) {
  const res = await NQA_API.request('/api/payments?action=overview');
  const invs = res.invoices || [];
  const pays = res.payments || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Fees &amp; Invoices (${invs.length}) — Payment Mode: ${esc(res.paymentMode.toUpperCase())}</h2>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          <a href="/api/payments?action=overview&format=csv" class="btn btn--sm btn--outline">Export CSV</a>
          <button type="button" id="btn-gen-monthly" class="btn btn--sm btn--outline">Generate Monthly Invoices</button>
          <button type="button" id="btn-create-invoice" class="btn btn--sm btn--primary">+ Create Invoice</button>
        </div>
      </div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Invoice #</th><th>Student</th><th>Type / Month</th><th>Net</th><th>Paid</th><th>Due Date</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${invs.map((i) => `<tr>
              <td><strong>${esc(i.invoice_code)}</strong></td>
              <td>${esc(i.studentName)}<br><small>${esc(i.studentCode)}</small></td>
              <td>${esc(i.fee_type)} (${esc(i.billing_month || '')})</td>
              <td>₹${Number(i.net_amount)}</td>
              <td>₹${Number(i.paid_amount)}</td>
              <td>${esc(i.due_date)}</td>
              <td>${statusBadge(i.status)}</td>
              <td style="display:flex;gap:0.35rem;flex-wrap:wrap;">
                ${i.status !== 'Paid' ? `<button type="button" class="btn btn--sm btn--primary" data-pay-offline="${i.id}">Record Payment</button>
                <button type="button" class="btn btn--sm btn--outline" data-remind-inv="${i.id}">Remind</button>` : ''}
              </td>
            </tr>`).join('') || '<tr><td colspan="8">No invoices yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h3>Verified &amp; Recent Payment Transactions</h3></div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Receipt #</th><th>Student</th><th>Amount</th><th>Method</th><th>Status</th><th>Receipt</th></tr></thead>
          <tbody>
            ${pays.map((p) => `<tr>
              <td><strong>${esc(p.receipt_code)}</strong></td>
              <td>${esc(p.studentName)} (${esc(p.studentCode)})</td>
              <td>₹${Number(p.amount)}</td>
              <td>${esc(p.payment_method)}</td>
              <td>${statusBadge(p.status)}</td>
              <td>${p.status === 'verified' ? `<button type="button" class="btn btn--sm btn--outline" data-view-rcp="${p.id}">View Receipt</button>` : '—'}</td>
            </tr>`).join('') || '<tr><td colspan="6">No payments yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>`;

  document.getElementById('btn-gen-monthly')?.addEventListener('click', async () => {
    try {
      const out = await NQA_API.request('/api/payments?action=generate-monthly', { method: 'POST', body: {} });
      toast(`Generated ${out.createdCount} monthly invoices for ${out.billingMonth}.`);
      await renderFees(mount);
    } catch (err) { toast(err.message, 'error'); }
  });

  document.getElementById('btn-create-invoice')?.addEventListener('click', () => {
    openModal('Create Student Invoice', `
      <form id="modal-invoice-form" class="form-grid">
        <div class="form-group form-group--full"><label class="form-label">Student*</label>
          <select name="studentId" class="form-control" required>
            ${cache.students.map((s) => `<option value="${s.id}">${esc(s.student_code)} — ${esc(s.full_name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Fee Type</label>
          <select name="feeType" class="form-control">
            <option value="monthly">Monthly</option><option value="admission">Admission</option>
            <option value="additional">Additional</option><option value="custom">Custom</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label">Base Amount (INR)*</label><input name="baseAmount" type="number" min="0" class="form-control" required></div>
        <div class="form-group"><label class="form-label">Discount (INR)</label><input name="discountAmount" type="number" min="0" value="0" class="form-control"></div>
        <div class="form-group"><label class="form-label">Scholarship (INR)</label><input name="scholarshipAmount" type="number" min="0" value="0" class="form-control"></div>
        <div class="form-group form-group--full"><label class="form-label">Due Date*</label><input name="dueDate" type="date" class="form-control" value="${new Date().toISOString().slice(0, 10)}" required></div>
        <div class="form-group form-group--full"><button type="submit" class="btn btn--primary">Create Invoice</button></div>
      </form>
    `);
    document.getElementById('modal-invoice-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await NQA_API.request('/api/payments?action=create-invoice', {
          method: 'POST',
          body: Object.fromEntries(new FormData(e.target).entries()),
        });
        closeModal();
        toast('Invoice created.');
        await renderFees(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });

  mount.querySelectorAll('[data-pay-offline]').forEach((btn) => btn.addEventListener('click', () => {
    const inv = invs.find((i) => i.id === btn.dataset.payOffline);
    const remaining = Math.max(0, Number(inv.net_amount) - Number(inv.paid_amount));
    openModal(`Record Payment — ${inv.invoice_code}`, `
      <form id="modal-offline-pay" class="grid" style="gap:0.85rem;">
        <div class="form-group"><label class="form-label">Amount (INR, max ₹${remaining})</label><input name="amount" type="number" min="1" max="${remaining}" value="${remaining}" class="form-control" required></div>
        <div class="form-group"><label class="form-label">Method</label>
          <select name="paymentMethod" class="form-control">
            <option value="cash">Cash</option><option value="upi">Direct UPI</option><option value="bank_transfer">Bank Transfer</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label">Reference Note</label><input name="reference" class="form-control"></div>
        <button type="submit" class="btn btn--primary">Save Verified Payment</button>
      </form>
    `);
    document.getElementById('modal-offline-pay').addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = Object.fromEntries(new FormData(e.target).entries());
      raw.invoiceId = inv.id;
      try {
        await NQA_API.request('/api/payments?action=record-offline', { method: 'POST', body: raw });
        closeModal();
        toast('Payment recorded and receipt issued.');
        await renderFees(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  }));

  mount.querySelectorAll('[data-remind-inv]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      await NQA_API.request('/api/payments?action=send-reminder', { method: 'POST', body: { invoiceId: btn.dataset.remindInv } });
      toast('Fee reminder sent.');
    } catch (err) { toast(err.message, 'error'); }
  }));

  mount.querySelectorAll('[data-view-rcp]').forEach((btn) =>
    btn.addEventListener('click', () => NQA_DASHBOARD.openReceiptModal(btn.dataset.viewRcp))
  );
}

// --- DONATIONS ---
async function renderDonations(mount) {
  const res = await NQA_API.request('/api/payments?action=overview');
  const donations = res.donations || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Donations Management (${donations.length})</h2></div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Code</th><th>Donor</th><th>Purpose</th><th>Amount</th><th>Method / Ref</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${donations.map((d) => `<tr>
              <td><strong>${esc(d.donation_code)}</strong><br><small>${esc(d.receipt_code || '')}</small></td>
              <td>${esc(d.donor_name || 'Well-wisher')}<br><small>${esc(d.donor_phone || '')}</small></td>
              <td>${esc(d.purpose)}</td>
              <td><strong>₹${Number(d.amount)}</strong></td>
              <td>${esc(d.payment_method)}<br><small>${esc(d.upi_reference || d.gateway_payment_id || '')}</small></td>
              <td>${statusBadge(d.status)}</td>
              <td>
                ${d.status === 'pending_verification' ? `
                  <button type="button" class="btn btn--sm btn--primary" data-don-verify="${d.id}">Verify</button>
                  <button type="button" class="btn btn--sm btn--outline" data-don-reject="${d.id}">Reject</button>
                ` : '—'}
              </td>
            </tr>`).join('') || '<tr><td colspan="7">No donations yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>`;

  mount.querySelectorAll('[data-don-verify], [data-don-reject]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const id = btn.dataset.donVerify || btn.dataset.donReject;
      const status = btn.dataset.donVerify ? 'verified' : 'failed';
      try {
        await NQA_API.request('/api/payments?action=verify-donation', { method: 'PATCH', body: { id, status } });
        toast(`Donation marked ${status}.`);
        await renderDonations(mount);
      } catch (err) { toast(err.message, 'error'); }
    })
  );
}

// --- NOTICES ---
async function renderNotices(mount) {
  const res = await NQA_API.request('/api/admin-academics?resource=announcements');
  const list = res.announcements || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Notices &amp; Announcements (${list.length})</h2>
        <button type="button" id="btn-add-notice" class="btn btn--sm btn--primary">+ Publish Notice</button>
      </div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Title</th><th>Category</th><th>Audience</th><th>Priority</th><th>Action</th></tr></thead>
          <tbody>
            ${list.map((a) => `<tr>
              <td><strong>${esc(a.title)}</strong><br><small>${esc(a.content.slice(0, 90))}</small></td>
              <td><span class="badge badge--gold">${esc(a.category)}</span></td>
              <td>${esc(a.target_scope)}</td>
              <td>${statusBadge(a.priority)}</td>
              <td><button type="button" class="btn btn--sm btn--outline" data-del-notice="${a.id}">Delete</button></td>
            </tr>`).join('') || '<tr><td colspan="5">No notices published.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>`;

  document.getElementById('btn-add-notice')?.addEventListener('click', () => {
    openModal('Publish Announcement', `
      <form id="modal-notice-form" class="form-grid">
        <div class="form-group form-group--full"><label class="form-label">Title*</label><input name="title" class="form-control" required></div>
        <div class="form-group"><label class="form-label">Category</label>
          <select name="category" class="form-control">
            ${['General', 'Holiday', 'Admission', 'Class Update', 'Examination', 'Homework', 'Fee Reminder', 'Important Notice'].map((c) => `<option>${c}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Target Audience</label>
          <select name="targetScope" class="form-control">
            <option value="all_students">All Students</option>
            <option value="all_teachers">All Teachers</option>
            <option value="all_users">All Students &amp; Teachers</option>
            <option value="public">Public Website + Portals</option>
            <option value="batch">Specific Batch</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label">Batch (if Specific Batch)</label>
          <select name="targetBatchId" class="form-control">
            <option value="">None</option>
            ${cache.batches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Priority</label>
          <select name="priority" class="form-control"><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select>
        </div>
        <div class="form-group form-group--full"><label class="form-label">Content*</label><textarea name="content" rows="3" class="form-control" required></textarea></div>
        <div class="form-group form-group--full"><button type="submit" class="btn btn--primary">Publish Announcement</button></div>
      </form>
    `);
    document.getElementById('modal-notice-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await NQA_API.request('/api/admin-academics?resource=announcements', {
          method: 'POST',
          body: Object.fromEntries(new FormData(e.target).entries()),
        });
        closeModal();
        toast('Announcement published.');
        await renderNotices(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });

  mount.querySelectorAll('[data-del-notice]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      await NQA_API.request(`/api/admin-academics?resource=announcements&id=${btn.dataset.delNotice}`, { method: 'DELETE' });
      toast('Announcement deleted.');
      await renderNotices(mount);
    } catch (err) { toast(err.message, 'error'); }
  }));
}

// --- CONTACT MESSAGES ---
async function renderMessages(mount) {
  const res = await NQA_API.request('/api/admin-academics?resource=messages');
  const msgs = res.messages || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Contact Form Messages (${msgs.length})</h2></div>
      <div class="dashboard-table">
        <table class="data-table">
          <thead><tr><th>Sender</th><th>Subject &amp; Message</th><th>Status</th><th>Update Status</th></tr></thead>
          <tbody>
            ${msgs.map((m) => `<tr>
              <td><strong>${esc(m.name)}</strong><br><small>${esc(m.phone)} • ${esc(m.email || '')}</small></td>
              <td><strong>${esc(m.subject)}</strong>${m.interested_course ? ` <span class="badge badge--emerald">${esc(m.interested_course)}</span>` : ''}<p style="margin:0.25rem 0 0;font-size:0.82rem;">${esc(m.message)}</p></td>
              <td>${statusBadge(m.status)}</td>
              <td>
                <select class="form-control" style="min-height:36px;padding:0.25rem 0.5rem;" data-msg-status="${m.id}">
                  ${['New', 'Read', 'Replied', 'Archived'].map((s) => `<option ${m.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                </select>
              </td>
            </tr>`).join('') || '<tr><td colspan="4">No contact messages yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>`;

  mount.querySelectorAll('[data-msg-status]').forEach((sel) =>
    sel.addEventListener('change', async () => {
      try {
        await NQA_API.request('/api/admin-academics?resource=messages', {
          method: 'PATCH',
          body: { id: sel.dataset.msgStatus, status: sel.value },
        });
        toast(`Message marked ${sel.value}.`);
        await renderMessages(mount);
      } catch (err) { toast(err.message, 'error'); }
    })
  );
}

// --- REPORTS & AUDIT / LOGIN LOGS ---
async function renderReports(mount) {
  const [logsRes, loginRes] = await Promise.all([
    NQA_API.request('/api/admin-academics?resource=audit-logs'),
    NQA_API.request('/api/admin-academics?resource=login-activity'),
  ]);
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Reports &amp; Exports</h2></div>
      <div class="dashboard-grid">
        <article class="card"><h3>Student Directory Report</h3><p class="card__text">Download complete active &amp; archived student records with batch and fee balances.</p><a href="/api/admin-users?resource=students&format=csv" class="btn btn--primary btn--sm">Download Students CSV</a></article>
        <article class="card"><h3>Attendance Report</h3><p class="card__text">Export batch-wise and student-wise daily attendance records.</p><a href="/api/admin-academics?resource=attendance&format=csv" class="btn btn--primary btn--sm">Download Attendance CSV</a></article>
        <article class="card"><h3>Financial &amp; Fee Report</h3><p class="card__text">Export all student invoices, discounts, paid amounts, and due statuses.</p><a href="/api/payments?action=overview&format=csv" class="btn btn--primary btn--sm">Download Financial CSV</a></article>
      </div>
    </section>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h3>Login Activity (${(loginRes.activity || []).length})</h3></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Time (IST)</th><th>Identifier</th><th>Role</th><th>Result</th><th>Note</th></tr></thead>
        <tbody>${(loginRes.activity || []).slice(0, 30).map((l) => `<tr>
          <td>${esc(new Date(l.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))}</td>
          <td>${esc(l.identifier)}</td><td>${esc(l.role || '—')}</td>
          <td>${l.success ? statusBadge('Success') : statusBadge('Failed')}</td>
          <td>${esc(l.failure_reason || '—')}</td>
        </tr>`).join('') || '<tr><td colspan="5">No login activity recorded yet.</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h3>Security Audit Logs (${(logsRes.auditLogs || []).length})</h3></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Time (IST)</th><th>Role</th><th>Action</th><th>Entity</th></tr></thead>
        <tbody>${(logsRes.auditLogs || []).slice(0, 30).map((a) => `<tr>
          <td>${esc(new Date(a.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))}</td>
          <td>${esc(a.actor_role)}</td><td><strong>${esc(a.action)}</strong></td><td>${esc(a.entity_type)}</td>
        </tr>`).join('') || '<tr><td colspan="4">No audit logs recorded.</td></tr>'}</tbody>
      </table></div>
    </section>`;
}

// --- CERTIFICATES & DIGITAL ID CARDS ---
async function renderCertificates(mount) {
  const res = await NQA_API.request('/api/admin-academics?resource=certificates');
  const certs = res.certificates || [];
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header">
        <h2>Certificates (${certs.length})</h2>
        <button type="button" id="btn-issue-cert" class="btn btn--sm btn--primary">+ Issue Certificate</button>
      </div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Cert Code</th><th>Student</th><th>Title &amp; Course</th><th>Issued Date</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>${certs.map((c) => `<tr>
          <td><strong>${esc(c.certificate_code)}</strong></td>
          <td>${esc(c.studentName)}<br><small>${esc(c.studentCode)}</small></td>
          <td><strong>${esc(c.title)}</strong><br><small>${esc(c.courseName)}</small></td>
          <td>${esc(c.issued_date)}</td>
          <td>${statusBadge(c.status)}</td>
          <td><button type="button" class="btn btn--sm btn--outline" data-cert-toggle="${c.id}" data-next="${c.status === 'issued' ? 'revoked' : 'issued'}">${c.status === 'issued' ? 'Revoke' : 'Reissue'}</button></td>
        </tr>`).join('') || '<tr><td colspan="6">No certificates issued yet.</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h3>Student Digital ID Cards</h3></div>
      <div class="dashboard-table"><table class="data-table">
        <thead><tr><th>Student ID</th><th>Card Code</th><th>Name</th><th>Course</th><th>Status</th><th>Update &amp; Verify</th></tr></thead>
        <tbody>${cache.students.slice(0, 50).map((s) => {
          const cardSt = s.idCard?.status || s.id_card_status || 'active';
          return `<tr>
            <td><strong>${esc(s.student_code)}</strong></td>
            <td>${esc(s.idCard?.card_code || 'Auto')}</td>
            <td>${esc(s.full_name)}</td>
            <td>${esc(s.courseName)}</td>
            <td>${statusBadge(cardSt)}</td>
            <td style="display:flex;gap:0.35rem;align-items:center;flex-wrap:wrap;">
              <select class="form-control" style="min-height:36px;padding:0.25rem;width:auto;" data-idcard-status="${s.id}">
                ${['active', 'pending', 'revoked'].map((st) => `<option ${cardSt === st ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
              <a href="../../verify.html?type=id&code=${encodeURIComponent(s.student_code)}" target="_blank" class="btn btn--sm btn--outline">Verify QR</a>
            </td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>`;

  document.getElementById('btn-issue-cert')?.addEventListener('click', () => {
    openModal('Issue Digital Certificate', `<form id="modal-cert-form" class="grid" style="gap:0.85rem;">
      <div class="form-group"><label class="form-label">Student*</label>
        <select name="studentId" class="form-control" required>${cache.students.map((s) => `<option value="${s.id}">${esc(s.student_code)} — ${esc(s.full_name)}</option>`).join('')}</select>
      </div>
      <div class="form-group"><label class="form-label">Certificate Title*</label><input name="title" class="form-control" value="Course Completion Certificate" required></div>
      <div class="form-group"><label class="form-label">Remarks</label><input name="remarks" class="form-control" placeholder="Completed with distinction"></div>
      <button type="submit" class="btn btn--primary">Issue Certificate</button>
    </form>`);
    document.getElementById('modal-cert-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await NQA_API.request('/api/admin-academics?resource=certificates', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
        closeModal();
        toast('Certificate issued.');
        await renderCertificates(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  });

  mount.querySelectorAll('[data-cert-toggle]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      await NQA_API.request('/api/admin-academics?resource=certificates', { method: 'PATCH', body: { id: btn.dataset.certToggle, status: btn.dataset.next } });
      toast('Certificate status updated.');
      await renderCertificates(mount);
    } catch (err) { toast(err.message, 'error'); }
  }));

  mount.querySelectorAll('[data-idcard-status]').forEach((sel) => sel.addEventListener('change', async () => {
    try {
      await NQA_API.request('/api/admin-users?resource=students', { method: 'PATCH', body: { id: sel.dataset.idcardStatus, action: 'update-id-card', idCardStatus: sel.value } });
      toast('Digital ID card status updated.');
      await preloadLookups();
    } catch (err) { toast(err.message, 'error'); }
  }));
}

// --- STUDENT FEEDBACK ---
async function renderFeedbackAdmin(mount) {
  const res = await NQA_API.request('/api/admin-academics?resource=feedback');
  const list = res.feedback || [];
  const an = res.analytics || { total: list.length, averageRating: 0 };
  mount.innerHTML = `
    <div class="dashboard-grid">
      <article class="metric-card"><span>Total Feedback</span><strong>${an.total}</strong></article>
      <article class="metric-card"><span>Average Rating</span><strong>${an.averageRating || '—'} ★</strong></article>
      <article class="metric-card"><span>Pending Review</span><strong>${list.filter((f) => f.status === 'New').length}</strong></article>
    </div>
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Student Feedback (${list.length})</h2></div>
    <div class="dashboard-table"><table class="data-table">
      <thead><tr><th>Student</th><th>Subject &amp; Message</th><th>Rating</th><th>Status</th><th>Respond</th></tr></thead>
      <tbody>${list.map((f) => `<tr>
        <td><strong>${esc(f.studentName)}</strong><br><small>${esc(f.studentCode)}</small></td>
        <td><strong>${esc(f.subject)}</strong> (${esc(f.category)})<p style="margin:0.25rem 0 0;font-size:0.82rem;">${esc(f.message)}</p></td>
        <td>${f.rating ? `${f.rating}/5` : '—'}</td>
        <td>${statusBadge(f.status)}</td>
        <td><button type="button" class="btn btn--sm btn--primary" data-fb-reply="${f.id}">Respond</button></td>
      </tr>`).join('') || '<tr><td colspan="5">No student feedback submitted yet.</td></tr>'}</tbody>
    </table></div>
  </section>`;

  mount.querySelectorAll('[data-fb-reply]').forEach((btn) => btn.addEventListener('click', () => {
    openModal('Respond to Feedback', `<form id="modal-fb-form" class="grid" style="gap:0.85rem;">
      <div class="form-group"><label class="form-label">Status</label><select name="status" class="form-control"><option>Reviewed</option><option>Resolved</option></select></div>
      <div class="form-group"><label class="form-label">Response</label><textarea name="adminResponse" rows="3" class="form-control" required></textarea></div>
      <button type="submit" class="btn btn--primary">Save Response</button>
    </form>`);
    document.getElementById('modal-fb-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = Object.fromEntries(new FormData(e.target).entries());
      raw.id = btn.dataset.fbReply;
      try {
        await NQA_API.request('/api/admin-academics?resource=feedback', { method: 'PATCH', body: raw });
        closeModal();
        toast('Feedback response saved.');
        await renderFeedbackAdmin(mount);
      } catch (err) { toast(err.message, 'error'); }
    });
  }));
}

// --- WEBSITE SETTINGS ---
async function renderSettings(mount) {
  const res = await NQA_API.request('/api/admin-academics?resource=settings');
  const info = res.settings?.public_academy_info || {};
  const don = res.settings?.public_donation_settings || {};
  mount.innerHTML = `
    <section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Website Settings &amp; Public Content</h2></div>
      <div class="notice-banner notice-banner--info" style="margin-bottom:1rem;">
        Environment: <strong>${esc(res.environment.appMode)}</strong> | DB: <strong>${esc(res.environment.dbDriver)}</strong> | Payment Mode: <strong>${esc(res.environment.paymentMode)}</strong> | Timezone: <strong>${esc(res.environment.timezone)}</strong>
      </div>
      <div class="grid grid-2" style="align-items:start;">
        <form id="settings-info-form" class="card grid" style="gap:0.75rem;">
          <h3>Contact Information Settings</h3>
          <div class="form-group"><label class="form-label">Academy Name</label><input name="academyName" class="form-control" value="${esc(info.academyName || 'Noor e Quraan Academy')}"></div>
          <div class="form-group"><label class="form-label">Founder &amp; Principal</label><input name="principalName" class="form-control" value="${esc(info.principalName || 'Seema Bi')}"></div>
          <div class="form-group"><label class="form-label">Academy Phone Number</label><input name="phoneNumber" class="form-control" value="${esc(info.phoneNumber || '+91 8279-409447')}" required></div>
          <div class="form-group"><label class="form-label">WhatsApp Number</label><input name="whatsappNumber" class="form-control" value="${esc(info.whatsappNumber || '+91 8279-409447')}" required></div>
          <div class="form-group"><label class="form-label">Official Email Address</label><input name="email" type="email" class="form-control" value="${esc(info.email || 'itsseemu00786@gmail.com')}" required></div>
          <div class="form-group"><label class="form-label">Academy Address</label><textarea name="address" rows="2" class="form-control" required>${esc(info.address || 'Bismillah Colony, Near Metro Hospital, Rampur, Uttar Pradesh, India.')}</textarea></div>
          <div class="form-group"><label class="form-label">Office Hours</label><input name="officeHours" class="form-control" value="${esc(info.officeHours || 'Monday – Saturday, 9:00 AM – 7:00 PM (IST)')}"></div>
          <div class="form-group"><label class="form-label">Default WhatsApp Message</label><textarea name="whatsappDefaultMessage" rows="2" class="form-control">${esc(info.whatsappDefaultMessage || window.NQA_CONFIG.whatsappDefaultMessage)}</textarea></div>
          <button type="submit" class="btn btn--primary">Save Contact Settings</button>
        </form>
        <form id="settings-donation-form" class="card grid" style="gap:0.75rem;">
          <h3>Donation &amp; UPI Settings</h3>
          <div class="form-group"><label class="form-label">Official Academy UPI ID</label><input name="upiId" class="form-control" value="${esc(don.upiId || '')}" placeholder="e.g., noorequraan@upi"></div>
          <div class="form-group"><label class="form-label">Payee Display Name</label><input name="upiPayeeName" class="form-control" value="${esc(don.upiPayeeName || 'Noor e Quraan Academy')}"></div>
          <div class="form-group"><label class="form-label">Donor Verification Note</label><textarea name="note" rows="2" class="form-control">${esc(don.note || '')}</textarea></div>
          <button type="submit" class="btn btn--gold">Save Donation Settings</button>
        </form>
      </div>
    </section>`;

  document.getElementById('settings-info-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target).entries());
    const merged = { ...info, ...raw, whatsappLink: `https://wa.me/${raw.whatsappNumber.replace(/\D/g, '')}` };
    try {
      await NQA_API.request('/api/admin-academics?resource=settings', { method: 'PATCH', body: { key: 'public_academy_info', value: merged } });
      if (NQA_API.bootstrapData) NQA_API.bootstrapData.academyInfo = merged;
      if (window.NQA_CONTACT) window.NQA_CONTACT.hydrateDOM();
      toast('Contact settings updated across the website.');
    } catch (err) { toast(err.message, 'error'); }
  });

  document.getElementById('settings-donation-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target).entries());
    const merged = { ...don, ...raw };
    try {
      await NQA_API.request('/api/admin-academics?resource=settings', { method: 'PATCH', body: { key: 'public_donation_settings', value: merged } });
      toast('Donation UPI settings updated.');
    } catch (err) { toast(err.message, 'error'); }
  });
}
