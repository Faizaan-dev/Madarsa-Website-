document.addEventListener('DOMContentLoaded', async () => {
  const loginForm = document.getElementById('portal-login-form');
  const forgotForm = document.getElementById('forgot-password-form');
  const resetForm = document.getElementById('reset-password-form');
  const firstLoginModal = document.getElementById('first-login-modal');
  const firstLoginForm = document.getElementById('first-login-password-form');

  // Check existing session
  try {
    const me = await NQA_API.request('/api/auth?action=me');
    if (me?.authenticated && me.user) {
      const targetRole = loginForm?.dataset.portalRole;
      if (targetRole && me.user.role === targetRole && !me.user.mustChangePassword) {
        const map = {
          super_admin: '../dashboard/admin/index.html',
          teacher: '../dashboard/teacher/index.html',
          student: '../dashboard/student/index.html',
        };
        location.href = map[me.user.role];
        return;
      }
      if (me.user.mustChangePassword && firstLoginModal) {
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
    const portalRole = loginForm.dataset.portalRole;

    btn.disabled = true;
    status.hidden = true;
    try {
      const res = await NQA_API.request('/api/auth?action=login', {
        method: 'POST',
        body: { identifier, password, portalRole },
      });

      if (res.mustChangePassword && firstLoginModal) {
        firstLoginModal.dataset.redirectTo = res.redirectTo;
        firstLoginModal.classList.add('is-open');
        return;
      }

      location.href = res.redirectTo;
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
      location.href = dest;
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
