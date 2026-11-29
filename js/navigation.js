window.NQA_NAVIGATION=(()=>{
  function mountHeader(){
    const mount=document.getElementById('site-header-mount'); if(!mount)return;
    const inLogin=location.pathname.includes('/login/');
    const inDashboard=location.pathname.includes('/dashboard/');
    const root=inLogin||inDashboard?'../':'./';
    const page=document.body.dataset.page||'';
    const link=(file,label,key)=>`<li><a class="nav__link ${page===key?'is-active':''}" href="${root}${file}" data-i18n="nav.${key}">${label}</a></li>`;
    mount.innerHTML=`<a class="skip-link" href="#main-content">Skip to main content</a><div class="topbar"><div class="container"><span>Noor e Quraan Academy • Rampur, Uttar Pradesh</span><div class="topbar__links"><a href="${root}admission.html">Admissions</a><a href="${root}contact.html">Contact</a></div></div></div><header class="site-header"><div class="container nav"><a class="nav__brand" href="${root}index.html" aria-label="Noor e Quraan Academy home"><div class="nav__logo" aria-hidden="true">نور</div><div class="nav__text"><strong>Noor e Quraan Academy</strong><span>Enlightening Hearts Through Quranic Education</span></div></a><nav aria-label="Primary navigation"><button class="nav__toggle" type="button" aria-expanded="false" aria-controls="primary-menu" aria-label="Open navigation">☰</button><ul id="primary-menu" class="nav__menu">${link('index.html','Home','home')}${link('about.html','About','about')}${link('courses.html','Courses','courses')}${link('teachers.html','Teachers','teachers')}${link('gallery.html','Gallery','gallery')}${link('events.html','Events','events')}${link('fees.html','Fees','fees')}${link('donation.html','Donate','donation')}${link('admission.html','Admissions','admission')}${link('contact.html','Contact','contact')}</ul></nav><div class="nav__language-wrap"><button class="nav__language-toggle" type="button" aria-expanded="false"><span data-language-label>English</span> ▾</button><div class="language-menu" aria-label="Language selector"><button type="button" data-lang="en">English</button><button type="button" data-lang="ur">اردو</button><button type="button" data-lang="ar">العربية</button></div></div></div></header>`;
    mountFooter();
  }
  function mountFooter(){
    const mount=document.getElementById('site-footer-mount'); if(!mount)return;
    const inLogin=location.pathname.includes('/login/'),inDashboard=location.pathname.includes('/dashboard/');
    const root=inLogin||inDashboard?'../':'./';
    mount.innerHTML=`<footer class="footer"><div class="container"><div class="footer__grid"><div><h3>Noor e Quraan Academy</h3><p>Quranic and Islamic education for boys, girls, children, and adults through online and offline learning in Rampur.</p></div><div><h3>Academy</h3><ul><li><a href="${root}about.html">About Us</a></li><li><a href="${root}teachers.html">Our Teachers</a></li><li><a href="${root}gallery.html">Gallery</a></li><li><a href="${root}events.html">Events</a></li></ul></div><div><h3>Learning</h3><ul><li><a href="${root}courses.html">Courses</a></li><li><a href="${root}admission.html">Admissions</a></li><li><a href="${root}fees.html">Fee Preview</a></li><li><a href="${root}donation.html">Support</a></li></ul></div><div><h3>Information</h3><ul><li><a href="${root}contact.html">Contact</a></li><li><a href="${root}privacy.html">Privacy Policy</a></li><li><a href="${root}terms.html">Terms &amp; Conditions</a></li></ul></div></div><div class="footer__bottom">© ${new Date().getFullYear()} Noor e Quraan Academy. All rights reserved.</div></div></footer>`;
  }
  function init(){
    mountHeader();
    const toggle=document.querySelector('.nav__toggle'),menu=document.querySelector('.nav__menu');
    toggle?.addEventListener('click',()=>{const open=menu.classList.toggle('is-open');toggle.setAttribute('aria-expanded',String(open))});
    const langToggle=document.querySelector('.nav__language-toggle'),langMenu=document.querySelector('.language-menu');
    langToggle?.addEventListener('click',()=>{const open=langMenu.classList.toggle('is-open');langToggle.setAttribute('aria-expanded',String(open))});
    document.querySelectorAll('[data-lang]').forEach(btn=>btn.addEventListener('click',()=>{NQA_LANGUAGE.apply(btn.dataset.lang);langMenu.classList.remove('is-open');langToggle.setAttribute('aria-expanded','false')}));
  }
  return {init,mountHeader,mountFooter};
})();
