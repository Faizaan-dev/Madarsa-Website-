document.addEventListener('DOMContentLoaded', async () => {
  const loginForm = document.getElementById('portal-login-form');
  const forgotForm = document.getElementById('forgot-password-form');
  const resetForm = document.getElementById('reset-password-form');
  const firstLoginModal = document.getElementById('first-login-modal');
  const firstLoginForm = document.getElementById('first-login-password-form');

  // Show / Hide password toggles
  document.querySelectorAll('.js-toggle-password').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');
      const input = document.getElementById(targetId);
      if (!input) return;
      const isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';
      btn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
      btn.setAttribute('aria-pressed', String(isHidden));
      btn.textContent = isHidden ? 'Hide' : 'Show';
    });
  });

  // Unified login role tabs (UI helper only — backend strictly enforces actual DB role)
  document.querySelectorAll('[data-login-role]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const role = tabBtn.getAttribute('data-login-role');
      document.querySelectorAll('[data-login-role]').forEach((b) => {
        b.classList.remove('is-active', 'btn--primary', 'btn--gold');
        b.classList.add('btn--outline');
        b.setAttribute('aria-selected', 'false');
      });
      tabBtn.classList.remove('btn--outline');
      tabBtn.classList.add('is-active', role === 'super_admin' ? 'btn--gold' : 'btn--primary');
      tabBtn.setAttribute('aria-selected', 'true');

      if (loginForm) {
        loginForm.dataset.portalRole = role;
        const label = document.getElementById('login-identifier-label');
        const inp = loginForm.querySelector('[name="identifier"]');
        const badge = document.getElementById('login-role-badge');
        const submitBtn = document.getElementById('login-submit-btn');
        if (role === 'student') {
          if (badge) badge.textContent = 'Student Portal';
          if (label) label.innerHTML = 'Student ID or Email<span class="required-mark">*</span>';
          if (inp) inp.placeholder = 'e.g., NQA-STU-0001 or email';
          if (submitBtn) submitBtn.textContent = 'Sign In as Student';
        } else if (role === 'teacher') {
          if (badge) badge.textContent = 'Teacher Portal';
          if (label) label.innerHTML = 'Teacher ID or Email<span class="required-mark">*</span>';
          if (inp) inp.placeholder = 'e.g., NQA-TCH-0001 or email';
          if (submitBtn) submitBtn.textContent = 'Sign In as Teacher';
        } else {
          if (badge) badge.textContent = 'Admin Dashboard';
          if (label) label.innerHTML = 'Administrator Email<span class="required-mark">*</span>';
          if (inp) inp.placeholder = 'Enter administrator email';
          if (submitBtn) submitBtn.textContent = 'Sign In as Admin';
        }
      }
    });
  });

  // Check existing session
  try {
    const me = await NQA_API.request('/api/auth?action=me');
    if (me?.authenticated && me.user) {
      const map = {
        super_admin: '../dashboard/admin/index.html',
        teacher: '../dashboard/teacher/index.html',
        student: '../dashboard/student/index.html',
      };
      const targetRole = loginForm?.dataset.portalRole;
      const isUnified = loginForm?.dataset.unified === 'true';
      if ((isUnified || !targetRole || me.user.role === targetRole) && !me.user.mustChangePassword) {
        location.replace(map[me.user.role]);
        return;
      }
      if (me.user.mustChangePassword && firstLoginModal) {
        firstLoginModal.dataset.redirectTo = map[me.user.role];
        firstLoginModal.classList.add('is-open');
      }
    }
  } catch {
    // Ignore when unauthenticated
  }

  loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!NQA_VALIDATION.validateForm(loginForm)) return;
    const status = document.getElementById('login-status');
    const btn = loginForm.querySelector('button[type="submit"]');
    const identifier = loginForm.querySelector('[name="identifier"]').value.trim();
    const password = loginForm.querySelector('[name="password"]').value;
    const rememberMe = Boolean(loginForm.querySelector('[name="rememberMe"]')?.checked);
    const portalRole = loginForm.dataset.portalRole || undefined;

    btn.disabled = true;
    status.hidden = true;
    try {
      const res = await NQA_API.request('/api/auth?action=login', {
        method: 'POST',
        body: { identifier, password, portalRole, rememberMe },
      });

      if (res.mustChangePassword && firstLoginModal) {
        firstLoginModal.dataset.redirectTo = res.redirectTo;
        firstLoginModal.classList.add('is-open');
        return;
      }

      location.replace(res.redirectTo);
    } catch (err) {
      status.hidden = false;
      status.className = 'notice-banner';
      status.style.borderColor = '#b42318';
      status.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  firstLoginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p1 = firstLoginForm.querySelector('[name="newPassword"]').value;
    const p2 = firstLoginForm.querySelector('[name="confirmPassword"]').value;
    const errEl = document.getElementById('first-login-status');
    if (p1.length < 8) {
      errEl.hidden = false;
      errEl.textContent = 'New password must be at least 8 characters.';
      return;
    }
    if (p1 !== p2) {
      errEl.hidden = false;
      errEl.textContent = 'Passwords do not match.';
      return;
    }
    try {
      await NQA_API.request('/api/auth?action=change-password', {
        method: 'POST',
        body: { newPassword: p1 },
      });
      const dest = firstLoginModal.dataset.redirectTo || '../index.html';
      location.replace(dest);
    } catch (err) {
      errEl.hidden = false;
      errEl.textContent = err.message;
    }
  });

  forgotForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!NQA_VALIDATION.validateForm(forgotForm)) return;
    const status = document.getElementById('forgot-status');
    const btn = forgotForm.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const res = await NQA_API.request('/api/auth?action=forgot-password', {
        method: 'POST',
        body: { email: forgotForm.querySelector('[name="email"]').value.trim() },
      });
      status.hidden = false;
      status.className = 'notice-banner notice-banner--info';
      status.textContent = res.message;
      forgotForm.reset();
    } catch (err) {
      status.hidden = false;
      status.className = 'notice-banner';
      status.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  if (resetForm) {
    const token = new URLSearchParams(location.search).get('token') || '';
    const tokenInput = resetForm.querySelector('[name="token"]');
    if (tokenInput && token) tokenInput.value = token;

    resetForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const status = document.getElementById('reset-status');
      const p1 = resetForm.querySelector('[name="newPassword"]').value;
      const p2 = resetForm.querySelector('[name="confirmPassword"]').value;
      const tok = resetForm.querySelector('[name="token"]').value.trim();
      if (p1.length < 8 || p1 !== p2) {
        status.hidden = false;
        status.textContent = 'Passwords must match and be at least 8 characters.';
        return;
      }
      try {
        const res = await NQA_API.request('/api/auth?action=reset-password', {
          method: 'POST',
          body: { token: tok, newPassword: p1 },
        });
        status.hidden = false;
        status.className = 'notice-banner notice-banner--info';
        status.textContent = res.message;
        resetForm.reset();
      } catch (err) {
        status.hidden = false;
        status.className = 'notice-banner';
        status.textContent = err.message;
      }
    });
  }
});
