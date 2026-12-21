window.NQA_DASHBOARD = (() => {
  function esc(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(msg, type = 'success') {
    let container = document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = `toast toast--${type}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 4500);
  }

  async function guardRole(expectedRole, loginPath) {
    try {
      const me = await NQA_API.request('/api/auth?action=me');
      if (!me?.authenticated || !me.user || me.user.role !== expectedRole) {
        document.body.style.visibility = 'hidden';
        location.replace(loginPath);
        return null;
      }
      if (me.user.mustChangePassword) {
        document.body.style.visibility = 'hidden';
        location.replace(loginPath);
        return null;
      }
      if (!window.__nqaPageshowBound) {
        window.__nqaPageshowBound = true;
        window.addEventListener('pageshow', (event) => {
          if (event.persisted) {
            document.body.style.visibility = 'hidden';
            guardRole(expectedRole, loginPath).then((res) => {
              if (res) document.body.style.visibility = 'visible';
            });
          }
        });
      }
      return me;
    } catch {
      document.body.style.visibility = 'hidden';
      location.replace(loginPath);
      return null;
    }
  }

  function statusBadge(status) {
    const s = String(status || '').toLowerCase();
    if (['active', 'paid', 'verified', 'present', 'approved', 'published', 'completed', 'reviewed'].includes(s)) {
      return `<span class="badge badge--success">${esc(status)}</span>`;
    }
    if (['pending', 'pending_verification', 'under review', 'partially paid', 'late', 'upcoming', 'scheduled time', 'submitted'].includes(s)) {
      return `<span class="badge badge--warning">${esc(status)}</span>`;
    }
    if (['inactive', 'archived', 'rejected', 'absent', 'overdue', 'failed', 'cancelled'].includes(s)) {
      return `<span class="badge badge--danger">${esc(status)}</span>`;
    }
    return `<span class="badge badge--gold">${esc(status)}</span>`;
  }

  function openModal(title, bodyHtml) {
    let modal = document.getElementById('dash-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'dash-modal';
      modal.className = 'modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.innerHTML = `<div class="modal__panel">
        <div class="modal__header" style="margin-bottom:0.85rem;">
          <h2 id="dash-modal-title" style="margin:0;font-size:1.25rem;font-family:var(--font-heading);color:var(--color-emerald);"></h2>
          <button type="button" class="modal__close" id="dash-modal-close" aria-label="Close">&times;</button>
        </div>
        <div id="dash-modal-body"></div>
      </div>`;
      document.body.appendChild(modal);
      modal.querySelector('#dash-modal-close').addEventListener('click', () => closeModal());
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
      });
    }
    modal.querySelector('#dash-modal-title').textContent = title;
    modal.querySelector('#dash-modal-body').innerHTML = bodyHtml;
    modal.classList.add('is-open');
    return modal;
  }

  function closeModal() {
    document.getElementById('dash-modal')?.classList.remove('is-open');
  }

  async function refreshNotifications() {
    try {
      const data = await NQA_API.request('/api/notifications');
      const countEl = document.getElementById('dash-notif-count');
      const listEl = document.getElementById('dash-notif-list');
      if (countEl) {
        countEl.textContent = String(data.unreadCount || 0);
        countEl.hidden = !data.unreadCount;
      }
      if (listEl) {
        if (!data.notifications?.length) {
          listEl.innerHTML = '<p style="font-size:0.82rem;color:var(--color-slate);margin:0;">No notifications yet.</p>';
        } else {
          listEl.innerHTML = data.notifications
            .slice(0, 15)
            .map(
              (n) => `<div class="notif-item ${n.is_read ? '' : 'is-unread'}">
                <div style="display:flex;justify-content:space-between;gap:0.5rem;">
                  <strong>${esc(n.title)}</strong>
                  <span class="badge badge--gold">${esc(n.category)}</span>
                </div>
                <p style="margin:0.25rem 0;color:var(--color-slate);">${esc(n.message)}</p>
              </div>`
            )
            .join('');
        }
      }
    } catch {
      // Ignore notification fetch error
    }
  }

  function bindShellControls(onTabSelect) {
    const sidebar = document.getElementById('dashboard-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const toggle = document.querySelector('.dashboard-menu-toggle');

    const closeDrawer = () => {
      sidebar?.classList.remove('is-open');
      backdrop?.classList.remove('is-open');
      toggle?.setAttribute('aria-expanded', 'false');
    };

    toggle?.addEventListener('click', () => {
      const open = sidebar?.classList.toggle('is-open');
      backdrop?.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(Boolean(open)));
    });
    backdrop?.addEventListener('click', closeDrawer);

    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll('[data-tab]').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        closeDrawer();
        onTabSelect(tab);
      });
    });

    document.getElementById('dash-logout-btn')?.addEventListener('click', async () => {
      try {
        await NQA_API.request('/api/auth?action=logout', { method: 'POST', body: {} });
      } finally {
        document.body.style.visibility = 'hidden';
        location.replace('../../login/index.html');
      }
    });

    document.getElementById('dash-lang-select')?.addEventListener('change', (e) => {
      NQA_LANGUAGE.apply(e.target.value);
    });
    const langSel = document.getElementById('dash-lang-select');
    if (langSel) langSel.value = localStorage.getItem('nqa-language') || 'en';

    const bellBtn = document.getElementById('dash-notif-btn');
    const bellDropdown = document.getElementById('dash-notif-dropdown');
    bellBtn?.addEventListener('click', async () => {
      const hidden = bellDropdown.hidden;
      bellDropdown.hidden = !hidden;
      if (hidden) await refreshNotifications();
    });

    document.getElementById('dash-notif-markall')?.addEventListener('click', async () => {
      await NQA_API.request('/api/notifications?action=read-all', { method: 'PATCH', body: { action: 'read-all' } });
      await refreshNotifications();
      toast('All notifications marked read.');
    });

    refreshNotifications();
    if (window.NQA_API?.loadPublicBootstrap) {
      window.NQA_API.loadPublicBootstrap().then(() => {
        if (window.NQA_CONTACT) window.NQA_CONTACT.hydrateDOM();
      });
    }
    if (!document.getElementById('floating-whatsapp-btn') && window.NQA_CONTACT) {
      const c = window.NQA_CONTACT.get();
      const a = document.createElement('a');
      a.id = 'floating-whatsapp-btn';
      a.className = 'floating-whatsapp no-print';
      a.href = window.NQA_CONTACT.whatsappHref();
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.setAttribute('aria-label', `Chat on WhatsApp ${c.whatsapp}`);
      a.innerHTML = `${window.NQA_CONTACT.icons.whatsapp}<span>WhatsApp</span>`;
      document.body.appendChild(a);
    }
  }

  function renderAccountSettingsPanel(user) {
    return `<section class="dashboard-panel">
      <div class="dashboard-panel__header"><h2>Account Settings &amp; Security</h2></div>
      <div class="grid grid-2" style="align-items:start;">
        <div>
          <table class="data-table">
            <tbody>
              <tr><th>Full Name</th><td>${esc(user.fullName)}</td></tr>
              <tr><th>Email</th><td>${esc(user.email)}</td></tr>
              <tr><th>Role</th><td>${esc(user.role)}</td></tr>
              ${user.code ? `<tr><th>Academy ID</th><td><strong>${esc(user.code)}</strong></td></tr>` : ''}
            </tbody>
          </table>
        </div>
        <form id="account-change-password-form" class="grid" style="gap:0.75rem;">
          <h3 style="margin:0;">Change Password</h3>
          <div class="form-group">
            <label class="form-label">Current Password</label>
            <input name="currentPassword" type="password" class="form-control" required>
          </div>
          <div class="form-group">
            <label class="form-label">New Password (min 8 characters)</label>
            <input name="newPassword" type="password" class="form-control" minlength="8" required>
          </div>
          <div class="form-group">
            <label class="form-label">Confirm New Password</label>
            <input name="confirmPassword" type="password" class="form-control" minlength="8" required>
          </div>
          <button type="submit" class="btn btn--primary">Update Password</button>
        </form>
      </div>
    </section>`;
  }

  function bindAccountSettingsForm() {
    const form = document.getElementById('account-change-password-form');
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const currentPassword = fd.get('currentPassword');
      const newPassword = fd.get('newPassword');
      const confirmPassword = fd.get('confirmPassword');
      if (newPassword !== confirmPassword) {
        return toast('New passwords do not match.', 'error');
      }
      try {
        const res = await NQA_API.request('/api/auth?action=change-password', {
          method: 'POST',
          body: { currentPassword, newPassword },
        });
        toast(res.message || 'Password updated.');
        form.reset();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  function renderHelpSupportCard() {
    const c = window.NQA_CONTACT.get();
    const icons = window.NQA_CONTACT.icons;
    return `<section class="dashboard-panel">
      <div class="dashboard-panel__header"><h3>Help &amp; Academy Support</h3></div>
      <p style="font-size:0.88rem;color:var(--color-slate);margin-top:0;">Need assistance with classes, schedules, or records? Contact Noor e Quraan Academy administration:</p>
      <div style="display:flex;flex-wrap:wrap;gap:0.65rem;align-items:center;">
        <a href="${window.NQA_CONTACT.telHref()}" data-contact-tel-btn class="btn btn--sm btn--primary" style="gap:0.4rem;">${icons.phone} <span data-contact-phone>${esc(c.phone)}</span></a>
        <a href="${window.NQA_CONTACT.whatsappHref()}" target="_blank" rel="noopener noreferrer" data-contact-whatsapp-btn class="btn btn--sm btn--gold" style="gap:0.4rem;">${icons.whatsapp} <span>WhatsApp</span></a>
        <a href="${window.NQA_CONTACT.mailtoHref()}" data-contact-email-btn class="btn btn--sm btn--outline" style="gap:0.4rem;">${icons.email} <span data-contact-email>${esc(c.email)}</span></a>
      </div>
      <p style="font-size:0.8rem;color:var(--color-slate);margin:0.65rem 0 0;">
        <strong>Address:</strong> <span data-contact-address>${esc(c.address)}</span><br>
        <strong>Office Hours:</strong> <span data-contact-hours>${esc(c.officeHours)}</span>
      </p>
    </section>`;
  }

  async function openReceiptModal(paymentId) {
    try {
      const data = await NQA_API.request(`/api/payments?action=receipt&paymentId=${encodeURIComponent(paymentId)}`);
      const r = data.receipt;
      const c = window.NQA_CONTACT.get();
      openModal(
        `Fee Receipt — ${r.receiptCode}`,
        `<div id="printable-receipt">
          <div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:0.85rem;padding:0.75rem;background:var(--color-ivory);border-radius:10px;border:1px solid var(--color-gold-light);">
            <div class="nav__logo" aria-hidden="true">نور</div>
            <div>
              <strong style="color:var(--color-emerald);font-size:1.05rem;">${esc(r.academyName || c.academyName)}</strong><br>
              <small>${esc(r.academyAddress || c.address)}</small><br>
              <small>Phone: ${esc(r.academyPhone || c.phone)} • Email: ${esc(r.academyEmail || c.email)}</small>
            </div>
          </div>
          <table class="data-table">
            <tbody>
              <tr><th>Receipt Number</th><td><strong>${esc(r.receiptCode)}</strong></td></tr>
              <tr><th>Student Name &amp; ID</th><td>${esc(r.studentName)} (<strong>${esc(r.studentCode)}</strong>)</td></tr>
              <tr><th>Course &amp; Batch</th><td>${esc(r.courseName || '—')} ${r.batchName ? `• ${esc(r.batchName)}` : ''}</td></tr>
              <tr><th>Invoice &amp; Fee Type</th><td>${esc(r.invoiceCode)} (${esc(r.feeType)})</td></tr>
              <tr><th>Total Fee Amount</th><td>₹${Number(r.totalFeeAmount ?? r.amount).toFixed(2)} ${esc(r.currency)}</td></tr>
              <tr><th>Paid Amount</th><td><strong>₹${Number(r.amount).toFixed(2)} ${esc(r.currency)}</strong></td></tr>
              <tr><th>Remaining Balance</th><td>₹${Number(r.remainingBalance ?? 0).toFixed(2)} ${esc(r.currency)}</td></tr>
              <tr><th>Payment Method</th><td>${esc(r.paymentMethod)}</td></tr>
              <tr><th>Transaction ID</th><td><code>${esc(r.transactionId || r.receiptCode)}</code></td></tr>
              <tr><th>Payment Status</th><td>${statusBadge(r.status)}</td></tr>
              <tr><th>Payment Date</th><td>${esc(new Date(r.verifiedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))}</td></tr>
            </tbody>
          </table>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:0.75rem;margin-top:1rem;" class="no-print">
          <button type="button" class="btn btn--primary" onclick="window.print()">Download / Print PDF Receipt</button>
        </div>`
      );
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      if (!file) return resolve(null);
      if (file.size > 5 * 1024 * 1024) return reject(new Error('File exceeds 5 MB limit.'));
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read file.'));
      reader.readAsDataURL(file);
    });
  }

  return {
    esc,
    toast,
    guardRole,
    statusBadge,
    openModal,
    closeModal,
    bindShellControls,
    renderAccountSettingsPanel,
    bindAccountSettingsForm,
    renderHelpSupportCard,
    openReceiptModal,
    readFileAsBase64,
  };
})();
