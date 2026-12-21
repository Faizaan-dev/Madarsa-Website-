function escapeSafe(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

document.addEventListener('DOMContentLoaded', async () => {
  NQA_NAVIGATION.init();
  NQA_LANGUAGE.init();
  if (window.NQA_ANIMATIONS) NQA_ANIMATIONS.init();
  if (window.NQA_VALIDATION) NQA_VALIDATION.init();

  const bootstrap = await NQA_API.loadPublicBootstrap();
  applyDynamicPublicData(bootstrap);

  document.querySelectorAll('[data-course-filter]').forEach((btn) =>
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-course-filter]').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      renderCourses(btn.dataset.courseFilter);
    })
  );

  renderCourses('all');
  renderWhyUs();
  renderTeachers();
  renderEvents();
  renderGallery();
  if (window.NQA_GALLERY) NQA_GALLERY.init();
  initModalHelpers();
  initAdmission();
  initContactForms();
  initDonationForms(bootstrap?.donationSettings);
  initFeePage(bootstrap);
  renderCourseDetails();
  NQA_LANGUAGE.init();
});

function applyDynamicPublicData(bootstrap) {
  if (window.NQA_CONTACT) window.NQA_CONTACT.hydrateDOM();
  if (!bootstrap) return;
  if (bootstrap.stats) {
    const statMap = {
      students: bootstrap.stats.students,
      teachers: bootstrap.stats.teachers,
      courses: bootstrap.stats.courses,
      established: bootstrap.stats.established,
    };
    document.querySelectorAll('.stat-card__value[data-stat-key]').forEach((el) => {
      const k = el.dataset.statKey;
      if (statMap[k] !== undefined) el.textContent = String(statMap[k]);
    });
  }
  // Sync course dropdowns on index, admission, and contact pages
  const selects = document.querySelectorAll('#home-course-select, #adm-course, #contact-course, #home-contact-course');
  selects.forEach((sel) => {
    const current = sel.value;
    const courses = NQA_API.getCourses();
    if (!courses.length) return;
    const isAdm = sel.id === 'adm-course';
    const isContact = sel.id === 'contact-course' || sel.id === 'home-contact-course';
    const placeholder = isAdm ? '<option value="">Choose a course</option>' : isContact ? '<option value="">Select interested course (Optional)</option>' : '';
    sel.innerHTML =
      placeholder +
      courses.map((c) => `<option value="${escapeSafe(isContact ? c.name : (c.slug || c.id))}">${escapeSafe(c.name)}</option>`).join('');
    if (current) sel.value = current;
  });
}

function renderCourses(filter = 'all') {
  const mounts = document.querySelectorAll('#courses-grid-mount');
  mounts.forEach((mount) => {
    mount.innerHTML = NQA_API.getCourses()
      .filter((c) => filter === 'all' || c.category === filter)
      .map((c) => {
        const slug = c.slug || c.id;
        const feeBadge =
          c.feeDisplayMode === 'published' && Number(c.monthlyFee) > 0
            ? `<span class="badge badge--gold">₹${Number(c.monthlyFee)}/mo</span>`
            : `<span class="badge badge--gold">${escapeSafe(c.level)}</span>`;
        return `<article class="card course-card reveal is-visible">
          <div class="course-card__icon" aria-hidden="true">${escapeSafe(c.icon || '📖')}</div>
          <h3>${escapeSafe(c.name)}</h3>
          <p class="card__text">${escapeSafe(c.summary)}</p>
          <div class="course-card__meta">
            ${feeBadge}
            <span class="badge badge--emerald">${escapeSafe(c.mode || 'Online & Offline')}</span>
          </div>
          <a class="btn btn--outline btn--sm" href="course-details.html?course=${encodeURIComponent(slug)}">View Course Details</a>
        </article>`;
      })
      .join('');
  });
}

function renderWhyUs() {
  const mount = document.getElementById('why-us-grid-mount');
  if (!mount) return;
  const items = [
    ['م', 'Authentic Quranic Learning', 'Clear recitation, Tajweed, Hifz, and Islamic study with structured guidance.'],
    ['ر', 'Dedicated Faculty', 'Learning guided by Founder & Principal Seema Bi and experienced Aalima teachers.'],
    ['د', 'Online & Offline', 'Flexible learning options via Google Meet and at our Rampur campus.'],
    ['ح', 'Character Development', 'Instruction that supports discipline, respect, and moral character.'],
    ['ق', 'Structured Curriculum', 'Programs for beginners, intermediates, and advanced learners.'],
    ['ت', 'Supportive Environment', 'An attentive setting for boys, girls, children, and adults.'],
  ];
  mount.innerHTML = items
    .map(
      ([icon, title, text]) =>
        `<article class="card reveal is-visible"><div class="feature-card__icon" aria-hidden="true">${icon}</div><h3>${title}</h3><p class="card__text">${text}</p></article>`
    )
    .join('');
}

function renderTeachers() {
  const head = NQA_API.teachers?.head || { name: 'Seema Bi', role: 'Founder & Principal', initials: 'SB' };
  const headMount = document.getElementById('academy-head-mount');
  if (headMount) {
    headMount.innerHTML = `<article class="card teacher-card reveal is-visible" style="max-width:420px;margin:0 auto 2rem;">
      <div class="teacher-card__avatar">${escapeSafe(head.initials || 'SB')}</div>
      <h3>${escapeSafe(head.name)}</h3>
      <span class="badge badge--gold">${escapeSafe(head.role)}</span>
      <p class="card__text">${escapeSafe(head.bio || 'Guides academy educational direction, faculty coordination, and student character development.')}</p>
    </article>`;
  }

  const confirmed = NQA_API.teachers?.confirmed || [];
  document.querySelectorAll('#teachers-confirmed-mount').forEach((mount) => {
    mount.innerHTML = confirmed
      .map(
        (t) => `<article class="card teacher-card reveal is-visible">
          <div class="teacher-card__avatar">${escapeSafe(t.initials || 'NQ')}</div>
          <h3>${escapeSafe(t.name)}</h3>
          <span class="badge badge--emerald">${escapeSafe(t.role)}</span>
          ${t.qualification ? `<p class="card__text" style="margin-top:0.5rem;font-size:0.82rem;">${escapeSafe(t.qualification)}</p>` : ''}
        </article>`
      )
      .join('');
  });

  const pending = document.getElementById('teachers-pending-mount');
  if (pending) {
    const remaining = Math.max(0, 10 - confirmed.length);
    pending.innerHTML = Array.from({ length: remaining }, (_, i) => {
      const idx = confirmed.length + i + 1;
      return `<article class="card teacher-card reveal is-visible">
        <div class="teacher-card__avatar">—</div>
        <h3>Faculty Profile Pending</h3>
        <span class="badge badge--gold">Roster Slot ${String(idx).padStart(2, '0')}/10</span>
      </article>`;
    }).join('');
  }
}

function renderEvents() {
  const mount = document.getElementById('events-grid-mount');
  if (!mount) return;
  const items = NQA_API.events || [];
  if (!items.length) {
    mount.innerHTML = `<article class="card reveal is-visible" style="grid-column:1/-1;text-align:center;">
      <h3>No Public Notices Published Yet</h3>
      <p class="card__text">Official announcements, holiday updates, and admission notices published by the administration appear here automatically.</p>
    </article>`;
    return;
  }
  mount.innerHTML = items
    .map((e) => {
      const dateStr = e.publishDate ? new Date(e.publishDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : e.date || 'Academy Notice';
      return `<article class="card reveal is-visible">
        <span class="badge badge--gold">${escapeSafe(e.category || 'General')}</span>
        <h3 style="margin-top:0.65rem;">${escapeSafe(e.title)}</h3>
        <p class="card__text">${escapeSafe(e.content || e.text)}</p>
        <strong style="font-size:.78rem;color:var(--color-gold-dark)">${escapeSafe(dateStr)}</strong>
      </article>`;
    })
    .join('');
}

function renderGallery() {
  const mounts = document.querySelectorAll('#gallery-photo-grid');
  mounts.forEach((mount) => {
    mount.innerHTML = (NQA_API.gallery || [])
      .map(
        (g) => `<article class="card reveal is-visible" data-gallery-item data-category="${escapeSafe(g.category)}" data-image="${escapeSafe(g.imageUrl || 'assets/images/quran-hero-illustration.svg')}" data-title="${escapeSafe(g.title)}" data-caption="${escapeSafe(g.caption)}" tabindex="0" role="button" aria-label="Preview ${escapeSafe(g.title)}" style="text-align:center">
          <div style="height:170px;display:grid;place-items:center;background:linear-gradient(135deg,var(--color-emerald),var(--color-emerald-light));border-radius:10px;color:var(--color-gold-light);font-family:var(--font-arabic);font-size:3rem" aria-hidden="true">نور</div>
          <h3 style="font-size:1rem;margin-bottom:.25rem">${escapeSafe(g.title)}</h3>
          <p class="card__text" style="font-size:.78rem">${escapeSafe(g.caption)}</p>
        </article>`
      )
      .join('');
  });
  const videos = document.getElementById('gallery-video-grid');
  if (videos) {
    videos.innerHTML = ['Campus Introduction', 'Online Class Preview', 'Academy Event Highlights']
      .map(
        (t) => `<article class="card reveal is-visible"><div style="height:170px;border-radius:10px;background:var(--color-emerald);display:grid;place-items:center;color:white;font-size:2.25rem">▶</div><h3 style="margin-bottom:.25rem">${t}</h3><p class="card__text">Official academy media slot.</p></article>`
      )
      .join('');
  }
  document.querySelectorAll('#about-values-list').forEach((list) => {
    list.innerHTML = ['Authenticity', 'Sincerity', 'Respect', 'Discipline', 'Knowledge', 'Community Service']
      .map((v) => `<li>${v}</li>`)
      .join('');
  });
}

function initModalHelpers() {
  document.querySelectorAll('[data-close-modal]').forEach((btn) =>
    btn.addEventListener('click', () => {
      btn.closest('.modal')?.classList.remove('is-open');
      document.body.style.overflow = '';
    })
  );
  document.querySelectorAll('.modal').forEach((modal) =>
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.remove('is-open');
        document.body.style.overflow = '';
      }
    })
  );
}

function initAdmission() {
  const form = document.getElementById('admission-form');
  if (!form) return;
  const sections = [...form.querySelectorAll('[data-step-section]')];
  const steps = [...document.querySelectorAll('.stepper__item')];
  const prev = document.getElementById('adm-prev-btn');
  const next = document.getElementById('adm-next-btn');
  const preview = document.getElementById('adm-preview-btn');
  const confirmBtn = document.getElementById('adm-confirm-submit-btn');
  const resultBox = document.getElementById('admission-submit-result');
  let step = 0;

  const params = new URLSearchParams(location.search);
  const courseParam = params.get('course');
  if (courseParam && document.getElementById('adm-course')) {
    document.getElementById('adm-course').value = courseParam;
  }

  function show() {
    sections.forEach((s, i) => (s.hidden = i !== step));
    steps.forEach((s, i) => s.classList.toggle('is-active', i === step));
    prev.hidden = step === 0;
    next.hidden = step === sections.length - 1;
    preview.hidden = step !== sections.length - 1;
  }

  next?.addEventListener('click', () => {
    const fields = [...sections[step].querySelectorAll('input,select,textarea')];
    if (fields.every(NQA_VALIDATION.validateField)) {
      step = Math.min(step + 1, sections.length - 1);
      show();
    }
  });

  prev?.addEventListener('click', () => {
    step = Math.max(step - 1, 0);
    show();
  });

  preview?.addEventListener('click', () => {
    if (!NQA_VALIDATION.validateForm(form)) return;
    const data = new FormData(form);
    let html = '<dl>';
    data.forEach((v, k) => {
      if (k === 'consent' || k === 'websiteHoneypot') return;
      html += `<dt><strong>${escapeSafe(k)}</strong></dt><dd>${escapeSafe(v)}</dd>`;
    });
    html += '</dl>';
    document.getElementById('admission-preview-body').innerHTML = html;
    document.getElementById('admission-preview-modal')?.classList.add('is-open');
  });

  confirmBtn?.addEventListener('click', async () => {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Submitting...';
    try {
      const fd = new FormData(form);
      const payload = {
        fullName: fd.get('fullName'),
        dob: fd.get('dob'),
        gender: fd.get('gender'),
        guardianName: fd.get('guardianName'),
        phone: fd.get('phone'),
        whatsapp: fd.get('whatsapp'),
        email: fd.get('email'),
        address: fd.get('address'),
        city: fd.get('city'),
        state: fd.get('state'),
        country: fd.get('country'),
        courseSlug: fd.get('course'),
        preferredMode: fd.get('mode'),
        preferredTiming: fd.get('timing'),
        previousEducation: fd.get('previousEducation'),
        message: fd.get('message'),
        privacyConsent: Boolean(fd.get('consent')),
        websiteHoneypot: fd.get('websiteHoneypot') || '',
      };
      const res = await NQA_API.request('/api/public?action=admission', {
        method: 'POST',
        body: payload,
      });
      document.getElementById('admission-preview-modal')?.classList.remove('is-open');
      resultBox.hidden = false;
      resultBox.className = 'notice-banner notice-banner--info';
      resultBox.innerHTML = `<strong>Application Submitted Successfully!</strong><br>Reference Number: <strong>${escapeSafe(res.admissionCode)}</strong> (${escapeSafe(res.courseName)}). Our academy administration will review your application and contact you shortly.`;
      form.reset();
      step = 0;
      show();
      resultBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (err) {
      document.getElementById('admission-preview-modal')?.classList.remove('is-open');
      resultBox.hidden = false;
      resultBox.className = 'notice-banner';
      resultBox.style.borderColor = '#b42318';
      resultBox.textContent = `Submission failed: ${err.message}`;
    } finally {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Submit Application';
    }
  });

  show();

  const trackForm = document.getElementById('track-admission-form');
  const trackMount = document.getElementById('track-admission-result');
  trackForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = document.getElementById('track-adm-code')?.value.trim();
    const contact = document.getElementById('track-adm-contact')?.value.trim();
    if (!code || !contact) return;
    trackMount.innerHTML = '<div class="notice-banner">Checking application status...</div>';
    try {
      const res = await NQA_API.request(`/api/public?action=track-admission&admissionCode=${encodeURIComponent(code)}&contact=${encodeURIComponent(contact)}`);
      const a = res.admission;
      const steps = ['Pending', 'Under Review', a.status === 'Rejected' ? 'Rejected' : 'Approved'];
      const curIdx = a.status === 'Pending' ? 0 : a.status === 'Under Review' ? 1 : 2;
      trackMount.innerHTML = `<div class="notice-banner notice-banner--info">
        <strong>${escapeSafe(a.admissionCode)} — ${escapeSafe(a.fullName)}</strong> (${escapeSafe(a.courseName)})<br>
        Status: <strong>${escapeSafe(a.status)}</strong> ${a.studentCode ? `• Student ID: <strong>${escapeSafe(a.studentCode)}</strong>` : ''}<br>
        <small>Submitted: ${escapeSafe(new Date(a.submittedAt).toLocaleDateString('en-IN'))}${a.reviewedAt ? ` • Reviewed: ${escapeSafe(new Date(a.reviewedAt).toLocaleDateString('en-IN'))}` : ''}</small>
        ${a.reviewNotes ? `<div style="margin-top:0.35rem;"><strong>Note:</strong> ${escapeSafe(a.reviewNotes)}</div>` : ''}
        <div class="stepper" style="margin-top:0.75rem;margin-bottom:0;grid-template-columns:repeat(3,1fr);">
          ${steps.map((st, idx) => `<div class="stepper__item ${idx <= curIdx ? 'is-active' : ''}">${idx + 1}. ${escapeSafe(st)}</div>`).join('')}
        </div>
      </div>`;
    } catch (err) {
      trackMount.innerHTML = `<div class="notice-banner" style="border-color:#b42318;">${escapeSafe(err.message)}</div>`;
    }
  });
}

function initContactForms() {
  document.querySelectorAll('.js-contact-form').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!NQA_VALIDATION.validateForm(form)) return;
      const statusEl = form.querySelector('.js-contact-status');
      const btn = form.querySelector('button[type="submit"]');
      const fd = new FormData(form);
      btn.disabled = true;
      try {
        const res = await NQA_API.request('/api/public?action=contact', {
          method: 'POST',
          body: {
            name: fd.get('name'),
            phone: fd.get('phone'),
            email: fd.get('email') || '',
            interestedCourse: fd.get('interestedCourse') || '',
            subject: fd.get('subject') || 'Website Contact Enquiry',
            message: fd.get('message'),
            websiteHoneypot: fd.get('websiteHoneypot') || '',
          },
        });
        statusEl.hidden = false;
        statusEl.className = 'notice-banner notice-banner--info';
        statusEl.textContent = res.message;
        form.reset();
      } catch (err) {
        statusEl.hidden = false;
        statusEl.className = 'notice-banner';
        statusEl.style.borderColor = '#b42318';
        statusEl.textContent = `Unable to send message: ${err.message}`;
      } finally {
        btn.disabled = false;
      }
    });
  });
}

function initDonationForms(donationSettings) {
  const upiTextEl = document.getElementById('donation-upi-display');
  const upiNoticeEl = document.getElementById('donation-upi-note');
  if (upiTextEl && donationSettings) {
    if (donationSettings.upiId) {
      upiTextEl.innerHTML = `<strong>UPI ID:</strong> <code>${escapeSafe(donationSettings.upiId)}</code><br><span style="font-size:0.82rem;">Payee: ${escapeSafe(donationSettings.upiPayeeName || 'Noor e Quraan Academy')}</span>`;
      if (upiNoticeEl) upiNoticeEl.textContent = donationSettings.note || '';
    } else {
      upiTextEl.textContent = 'Direct UPI ID not configured yet by administration.';
    }
  }

  document.querySelectorAll('[data-amount-chip]').forEach((chip) =>
    chip.addEventListener('click', () => {
      const wrap = chip.closest('form');
      wrap?.querySelectorAll('[data-amount-chip]').forEach((c) => c.classList.remove('is-active'));
      chip.classList.add('is-active');
      const input = wrap?.querySelector('input[name="amount"]');
      if (input) input.value = chip.dataset.amountChip;
    })
  );

  document.querySelectorAll('.js-donation-form').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!NQA_VALIDATION.validateForm(form)) return;
      const statusEl = form.querySelector('.js-donation-status');
      const btn = form.querySelector('button[type="submit"]');
      const fd = new FormData(form);
      const method = fd.get('paymentMethod') || 'upi_qr';
      btn.disabled = true;

      try {
        const res = await NQA_API.request('/api/public?action=donation', {
          method: 'POST',
          body: {
            amount: Number(fd.get('amount')),
            purpose: fd.get('purpose') || 'general',
            donorName: fd.get('donorName'),
            donorPhone: fd.get('donorPhone'),
            donorEmail: fd.get('donorEmail') || '',
            paymentMethod: method,
            upiReference: fd.get('upiReference') || '',
          },
        });

        if (method === 'razorpay' && res.order) {
          if (res.order.isSimulatedTestOrder) {
            const verify = await NQA_API.request('/api/public?action=donation-verify', {
              method: 'POST',
              body: {
                donationId: res.donationId,
                orderId: res.order.orderId,
                simulateTestSuccess: true,
              },
            });
            statusEl.hidden = false;
            statusEl.className = 'notice-banner notice-banner--info';
            statusEl.innerHTML = `<strong>Test Mode Donation Verified!</strong><br>Donation Code: <strong>${escapeSafe(res.donationCode)}</strong> | Receipt: <strong>${escapeSafe(verify.receiptCode)}</strong> (Test Mode — no real charge).`;
          } else {
            statusEl.hidden = false;
            statusEl.textContent = `Order ${res.order.orderId} created. Complete checkout to verify receipt.`;
          }
        } else {
          statusEl.hidden = false;
          statusEl.className = 'notice-banner notice-banner--info';
          statusEl.textContent = res.message;
        }
        form.reset();
      } catch (err) {
        statusEl.hidden = false;
        statusEl.className = 'notice-banner';
        statusEl.style.borderColor = '#b42318';
        statusEl.textContent = `Donation request failed: ${err.message}`;
      } finally {
        btn.disabled = false;
      }
    });
  });
}

async function initFeePage(bootstrap) {
  const mount = document.getElementById('fees-structure-mount');
  if (!mount) return;
  const courses = bootstrap?.courses || NQA_API.getCourses();
  mount.innerHTML = `<table class="data-table" style="min-width:100%;">
    <thead><tr><th>Course</th><th>Mode</th><th>Admission Fee</th><th>Monthly Fee</th></tr></thead>
    <tbody>
      ${courses
        .map((c) => {
          const adm = c.feeDisplayMode === 'published' && c.admissionFee !== null ? `₹${Number(c.admissionFee)}` : 'Contact Academy';
          const mon = c.feeDisplayMode === 'published' && c.monthlyFee !== null ? `₹${Number(c.monthlyFee)}` : 'Contact Academy';
          return `<tr><td><strong>${escapeSafe(c.name)}</strong></td><td>${escapeSafe(c.mode || 'Online & Offline')}</td><td>${adm}</td><td>${mon}</td></tr>`;
        })
        .join('')}
    </tbody>
  </table>`;
}

function renderCourseDetails() {
  const mount = document.getElementById('course-details-mount');
  if (!mount) return;
  const id = new URLSearchParams(location.search).get('course');
  const course = NQA_API.getCourse(id) || NQA_API.getCourses()[0];
  if (!course) return;
  document.title = `${course.name} | Noor e Quraan Academy`;
  document.getElementById('course-banner-title')?.replaceChildren(document.createTextNode(course.name));
  const titleMain = document.getElementById('course-banner-title-main');
  if (titleMain) titleMain.textContent = course.name;
  const feeText =
    course.feeDisplayMode === 'published' && course.monthlyFee !== null
      ? `Admission: ₹${Number(course.admissionFee || 0)} • Monthly: ₹${Number(course.monthlyFee)}`
      : 'Contact Academy';

  mount.innerHTML = `<div class="grid grid-2" style="align-items:start">
    <article class="card card--arch reveal is-visible">
      <span class="badge badge--gold">${escapeSafe(course.level)}</span>
      <h2 style="margin-top:.75rem">${escapeSafe(course.name)}</h2>
      <p class="card__text">${escapeSafe(course.description || course.summary)}</p>
      <h3>Learning Approach</h3>
      <ul>
        <li>Guided lessons with a qualified academy teacher</li>
        <li>Clear practice, revision, and progress support</li>
        <li>Available through online Google Meet and offline Rampur classes</li>
      </ul>
      <div style="display:flex;gap:.75rem;flex-wrap:wrap;margin-top:1.25rem">
        <a class="btn btn--primary" href="admission.html?course=${encodeURIComponent(course.slug || course.id)}">Apply for Admission</a>
        <a class="btn btn--outline" href="contact.html">Ask About This Course</a>
      </div>
    </article>
    <aside class="grid" style="gap:1rem">
      <article class="card reveal is-visible">
        <h3>Course Information</h3>
        <div class="table-wrap">
          <table class="data-table">
            <tbody>
              <tr><th>Mode</th><td>${escapeSafe(course.mode || 'Online & Offline')}</td></tr>
              <tr><th>Level</th><td>${escapeSafe(course.level)}</td></tr>
              <tr><th>Duration</th><td>${escapeSafe(course.duration || 'To Be Announced')}</td></tr>
              <tr><th>Fees</th><td>${escapeSafe(feeText)}</td></tr>
              <tr><th>Eligibility</th><td>Boys, girls, children &amp; adults</td></tr>
            </tbody>
          </table>
        </div>
      </article>
      <article class="card reveal is-visible">
        <h3>Admissions &amp; Enquiries</h3>
        <p class="card__text">Confirm batch timings and seat availability directly with Noor e Quraan Academy via WhatsApp (<a href="${NQA_CONTACT.whatsappHref()}" target="_blank" rel="noopener noreferrer" data-contact-whatsapp data-contact-whatsapp-btn><strong>+91 8279-409447</strong></a>), phone (<a href="${NQA_CONTACT.telHref()}" data-contact-phone data-contact-tel-btn><strong>+91 8279-409447</strong></a>), or email (<a href="${NQA_CONTACT.mailtoHref()}" data-contact-email data-contact-email-btn><strong>itsseemu00786@gmail.com</strong></a>).</p>
      </article>
    </aside>
  </div>`;
  if (window.NQA_CONTACT) window.NQA_CONTACT.hydrateDOM();
}
