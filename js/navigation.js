window.NQA_NAVIGATION = (() => {
  function getRoot() {
    const inLogin = location.pathname.includes('/login/');
    const inDashboard = location.pathname.includes('/dashboard/');
    if (inDashboard) return '../../';
    if (inLogin) return '../';
    return './';
  }

  function mountHeader() {
    const mount = document.getElementById('site-header-mount');
    if (!mount) return;
    const root = getRoot();
    const page = document.body.dataset.page || '';
    const c = window.NQA_CONTACT.get();
    const icons = window.NQA_CONTACT.icons;
    const link = (file, label, key) =>
      `<li><a class="nav__link ${page === key ? 'is-active' : ''}" href="${root}${file}" data-i18n="nav.${key}">${label}</a></li>`;

    mount.innerHTML = `
      <a class="skip-link" href="#main-content">Skip to main content</a>
      <div class="topbar">
        <div class="container">
          <span style="display:flex;align-items:center;gap:0.85rem;flex-wrap:wrap;">
            <span>${c.academyName}</span>
            <a href="${NQA_CONTACT.telHref()}" data-contact-tel-btn style="display:inline-flex;align-items:center;gap:0.35rem;color:var(--color-gold-light);font-weight:600;">${icons.phone} <span data-contact-phone>${c.phone}</span></a>
            <a href="${NQA_CONTACT.mailtoHref()}" data-contact-email-btn style="display:inline-flex;align-items:center;gap:0.35rem;color:rgba(255,255,255,.92);">${icons.email} <span data-contact-email>${c.email}</span></a>
          </span>
          <div class="topbar__links">
            <a href="${root}login/student.html" data-i18n="nav.studentLogin">Student Login</a>
            <a href="${root}login/teacher.html" data-i18n="nav.teacherLogin">Teacher Login</a>
            <a href="${root}login/admin.html" data-i18n="nav.adminLogin">Admin Login</a>
          </div>
        </div>
      </div>
      <header class="site-header">
        <div class="container nav">
          <a class="nav__brand" href="${root}index.html" aria-label="Noor e Quraan Academy home">
            <div class="nav__logo" aria-hidden="true">نور</div>
            <div class="nav__text">
              <strong>Noor e Quraan Academy</strong>
              <span>Enlightening Hearts Through Quranic Education</span>
            </div>
          </a>
          <nav aria-label="Primary navigation">
            <button class="nav__toggle" type="button" aria-expanded="false" aria-controls="primary-menu" aria-label="Open navigation">☰</button>
            <ul id="primary-menu" class="nav__menu">
              ${link('index.html', 'Home', 'home')}
              ${link('about.html', 'About', 'about')}
              ${link('courses.html', 'Courses', 'courses')}
              ${link('teachers.html', 'Teachers', 'teachers')}
              ${link('gallery.html', 'Gallery', 'gallery')}
              ${link('events.html', 'Events', 'events')}
              ${link('fees.html', 'Fees', 'fees')}
              ${link('donation.html', 'Donate', 'donation')}
              ${link('admission.html', 'Admissions', 'admission')}
              ${link('contact.html', 'Contact', 'contact')}
            </ul>
          </nav>
          <div class="nav__language-wrap">
            <div class="nav__portals">
              <button class="nav__language-toggle" id="portals-toggle-btn" type="button" aria-expanded="false" data-i18n="nav.portals">Portals ▾</button>
              <div class="portals-menu" id="portals-menu" aria-label="Portal login links">
                <a href="${root}login/index.html">Unified Portal Login</a>
                <a href="${root}login/student.html" data-i18n="nav.studentLogin">Student Login</a>
                <a href="${root}login/teacher.html" data-i18n="nav.teacherLogin">Teacher Login</a>
                <a href="${root}login/admin.html" data-i18n="nav.adminLogin">Admin Login</a>
              </div>
            </div>
            <button class="nav__language-toggle" type="button" aria-expanded="false"><span data-language-label>English</span> ▾</button>
            <div class="language-menu" aria-label="Language selector">
              <button type="button" data-lang="en">English</button>
              <button type="button" data-lang="ur">اردو</button>
              <button type="button" data-lang="ar">العربية</button>
            </div>
          </div>
        </div>
      </header>`;
    mountFooter();
    mountWhatsAppWidget();
  }

  function mountFooter() {
    const mount = document.getElementById('site-footer-mount');
    if (!mount) return;
    const root = getRoot();
    const c = window.NQA_CONTACT.get();
    const icons = window.NQA_CONTACT.icons;
    mount.innerHTML = `
      <footer class="footer">
        <div class="container">
          <div class="footer__grid">
            <div>
              <h3>Noor e Quraan Academy</h3>
              <p>Quranic and Islamic education for boys, girls, children, and adults — online and offline.</p>
              <p style="margin-top:0.5rem;font-size:0.84rem;display:flex;align-items:flex-start;gap:0.4rem;">
                <span>${icons.location}</span>
                <span data-contact-address>${c.address}</span>
              </p>
              <p style="margin-top:0.35rem;font-size:0.84rem;">
                <a href="${NQA_CONTACT.telHref()}" data-contact-tel-btn style="color:var(--color-gold-light);display:inline-flex;align-items:center;gap:0.35rem;">${icons.phone} <span data-contact-phone>${c.phone}</span></a>
              </p>
              <p style="margin-top:0.3rem;font-size:0.84rem;">
                <a href="${NQA_CONTACT.mailtoHref()}" data-contact-email-btn style="color:var(--color-gold-light);display:inline-flex;align-items:center;gap:0.35rem;">${icons.email} <span data-contact-email>${c.email}</span></a>
              </p>
              <p style="margin-top:0.3rem;font-size:0.84rem;">
                <a href="${NQA_CONTACT.whatsappHref()}" target="_blank" rel="noopener noreferrer" data-contact-whatsapp-btn style="color:#7ee8b7;display:inline-flex;align-items:center;gap:0.35rem;">${icons.whatsapp} <span>WhatsApp:</span> <span data-contact-whatsapp>${c.whatsapp}</span></a>
              </p>
            </div>
            <div>
              <h3>Academy</h3>
              <ul>
                <li><a href="${root}about.html">About Us</a></li>
                <li><a href="${root}teachers.html">Our Teachers</a></li>
                <li><a href="${root}gallery.html">Gallery</a></li>
                <li><a href="${root}events.html">Events &amp; Notices</a></li>
              </ul>
            </div>
            <div>
              <h3>Learning &amp; Portals</h3>
              <ul>
                <li><a href="${root}courses.html">Courses</a></li>
                <li><a href="${root}admission.html">Online Admission</a></li>
                <li><a href="${root}login/student.html">Student Login</a></li>
                <li><a href="${root}login/teacher.html">Teacher Login</a></li>
                <li><a href="${root}login/admin.html">Admin Login</a></li>
              </ul>
            </div>
            <div>
              <h3>Information</h3>
              <ul>
                <li><a href="${root}fees.html">Fees &amp; Payments</a></li>
                <li><a href="${root}donation.html">Support &amp; Donate</a></li>
                <li><a href="${root}contact.html">Contact Us</a></li>
                <li><a href="${root}privacy.html">Privacy Policy</a></li>
                <li><a href="${root}terms.html">Terms &amp; Conditions</a></li>
              </ul>
            </div>
          </div>
          <div class="footer__bottom">© ${new Date().getFullYear()} Noor e Quraan Academy. All rights reserved.</div>
        </div>
      </footer>`;
  }

  function mountWhatsAppWidget() {
    if (document.getElementById('floating-whatsapp-btn')) return;
    const c = window.NQA_CONTACT.get();
    const a = document.createElement('a');
    a.id = 'floating-whatsapp-btn';
    a.className = 'floating-whatsapp no-print';
    a.href = NQA_CONTACT.whatsappHref();
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute('aria-label', `Chat on WhatsApp ${c.whatsapp}`);
    a.innerHTML = `${window.NQA_CONTACT.icons.whatsapp}<span>WhatsApp</span>`;
    document.body.appendChild(a);
  }

  function init() {
    mountHeader();
    const toggle = document.querySelector('.nav__toggle');
    const menu = document.querySelector('.nav__menu');
    toggle?.addEventListener('click', () => {
      const open = menu.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
    });

    const langToggle = document.querySelector('.nav__language-wrap > button.nav__language-toggle');
    const langMenu = document.querySelector('.language-menu');
    langToggle?.addEventListener('click', () => {
      const open = langMenu.classList.toggle('is-open');
      langToggle.setAttribute('aria-expanded', String(open));
      document.getElementById('portals-menu')?.classList.remove('is-open');
    });

    const portalsBtn = document.getElementById('portals-toggle-btn');
    const portalsMenu = document.getElementById('portals-menu');
    portalsBtn?.addEventListener('click', () => {
      const open = portalsMenu.classList.toggle('is-open');
      portalsBtn.setAttribute('aria-expanded', String(open));
      langMenu?.classList.remove('is-open');
    });

    document.querySelectorAll('[data-lang]').forEach((btn) =>
      btn.addEventListener('click', () => {
        NQA_LANGUAGE.apply(btn.dataset.lang);
        langMenu?.classList.remove('is-open');
        langToggle?.setAttribute('aria-expanded', 'false');
      })
    );
  }

  return { init, mountHeader, mountFooter, mountWhatsAppWidget };
})();
