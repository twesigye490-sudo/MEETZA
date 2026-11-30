// ============================================================================
// MEETZA PROTECTED ADMINISTRATOR DASHBOARD LOGIC
// FILE: js/admin.js
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  const { requireAuth, showToast, setButtonLoading, escapeHtml, timeAgo, avatarUrl, toggleTheme } = window.Meetza;
  const auth = await requireAuth({ requireProfile: true });
  if (!auth) return;

  const { sb, user } = auth;
  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);

  // Strict server-verified Admin Role check
  const { data: roleRow } = await sb
    .from('admin_roles')
    .select('role')
    .eq('user_id', user.id)
    .maybeSingle();

  if (!roleRow) {
    document.getElementById('admin-denied').style.display = 'block';
    return;
  }

  document.getElementById('admin-main').style.display = 'block';

  let allProfiles = [];

  // Tab switching
  document.querySelectorAll('[data-atab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-atab]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      ['users', 'reports', 'verifications', 'announcements'].forEach((t) => {
        document.getElementById(`atab-${t}`).style.display = btn.dataset.atab === t ? 'block' : 'none';
      });
    });
  });

  document.getElementById('admin-user-search').addEventListener('input', renderUsersList);
  document.getElementById('btn-post-announcement').addEventListener('click', postAnnouncement);

  await loadDashboardData();

  async function loadDashboardData() {
    const now = Date.now();
    const dayAgo = new Date(now - 24 * 60 * 60 * 1000).toISOString();
    const weekAgo = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();

    const [{ data: profiles }, { count: activePremCount }, { data: reports }, { data: announcements }] = await Promise.all([
      sb.from('profiles').select('*').order('created_at', { ascending: false }),
      sb.from('subscriptions').select('*', { count: 'exact', head: true }).in('status', ['trial', 'active']).gt('expires_at', new Date().toISOString()),
      sb.from('reports').select('*').order('created_at', { ascending: false }),
      sb.from('announcements').select('*').order('created_at', { ascending: false })
    ]);

    allProfiles = profiles || [];

    const active24h = allProfiles.filter((p) => p.is_online || (p.last_seen && p.last_seen >= dayAgo)).length;
    const new7d = allProfiles.filter((p) => p.created_at >= weekAgo).length;

    document.getElementById('stat-total-users').textContent = allProfiles.length;
    document.getElementById('stat-active-users').textContent = active24h;
    document.getElementById('stat-new-users').textContent = new7d;
    document.getElementById('stat-premium-users').textContent = activePremCount || 0;

    renderUsersList();
    renderReportsList(reports || []);
    await renderVerificationsList();
    renderAnnouncementsList(announcements || []);
  }

  function renderUsersList() {
    const query = document.getElementById('admin-user-search').value.trim().toLowerCase();
    const list = allProfiles.filter((p) => {
      if (!query) return true;
      return (
        (p.full_name || '').toLowerCase().includes(query) ||
        (p.location_city || '').toLowerCase().includes(query) ||
        (p.country || '').toLowerCase().includes(query)
      );
    });

    const box = document.getElementById('admin-users-list');
    box.innerHTML = '';

    list.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'admin-item-card';
      card.innerHTML = `
        <div style="display:flex; align-items:center; gap:10px;">
          <img src="${escapeHtml(avatarUrl(p.primary_photo_url))}" style="width:46px;height:46px;border-radius:50%;object-fit:cover;" alt="" />
          <div style="flex:1;">
            <strong>${escapeHtml(p.full_name)}</strong>
            ${p.is_verified ? '<span class="verified-badge">✓</span>' : ''}
            ${p.is_banned ? '<span class="pill-tag" style="color:var(--danger);">BANNED</span>' : ''}
            ${p.is_suspended ? '<span class="pill-tag" style="color:var(--warning);">SUSPENDED</span>' : ''}
            <div style="font-size:0.78rem; color:var(--text-muted);">
              ${escapeHtml(p.location_city)}, ${escapeHtml(p.country)} • Joined ${escapeHtml(timeAgo(p.created_at))}
            </div>
          </div>
        </div>
        <div class="admin-actions-row">
          <button type="button" class="btn btn-secondary btn-sm" data-grant-prem="${p.user_id}">👑 Grant 45d Premium</button>
          <button type="button" class="btn btn-secondary btn-sm" data-suspend="${p.user_id}">${p.is_suspended ? 'Unsuspend' : 'Suspend'}</button>
          <button type="button" class="btn btn-danger btn-sm" data-ban="${p.user_id}">${p.is_banned ? 'Unban' : 'Ban'}</button>
          <button type="button" class="btn btn-danger btn-sm" data-delete="${p.user_id}">🗑 Delete</button>
        </div>
      `;

      card.querySelector('[data-grant-prem]').addEventListener('click', async () => {
        const exp = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString();
        const { error } = await sb.from('subscriptions').insert({
          user_id: p.user_id,
          plan_name: 'Admin Granted Premium (45 Days)',
          amount_ugx: 15000,
          status: 'active',
          payment_method: 'admin_grant',
          expires_at: exp
        });
        if (error) return showToast(error.message, 'error');
        showToast(`Granted 45 days Premium to ${p.full_name}!`, 'success');
        loadDashboardData();
      });

      card.querySelector('[data-suspend]').addEventListener('click', async () => {
        await sb.from('profiles').update({ is_suspended: !p.is_suspended }).eq('user_id', p.user_id);
        showToast(p.is_suspended ? 'Account unsuspended.' : 'Account suspended.', 'info');
        loadDashboardData();
      });

      card.querySelector('[data-ban]').addEventListener('click', async () => {
        await sb.from('profiles').update({ is_banned: !p.is_banned }).eq('user_id', p.user_id);
        showToast(p.is_banned ? 'Account unbanned.' : 'Account permanently banned.', 'warning');
        loadDashboardData();
      });

      card.querySelector('[data-delete]').addEventListener('click', async () => {
        if (!confirm(`Delete ${p.full_name}'s profile permanently?`)) return;
        await sb.from('profiles').delete().eq('user_id', p.user_id);
        showToast('Profile deleted.', 'info');
        loadDashboardData();
      });

      box.appendChild(card);
    });
  }

  function renderReportsList(reports) {
    const pendingCount = reports.filter((r) => r.status === 'pending').length;
    document.getElementById('pending-reports-count').textContent = pendingCount;

    const pMap = new Map(allProfiles.map((p) => [p.user_id, p]));
    const box = document.getElementById('admin-reports-list');
    if (reports.length === 0) {
      box.innerHTML = `<div class="empty-state card"><p>No safety reports found.</p></div>`;
      return;
    }

    box.innerHTML = '';
    reports.forEach((r) => {
      const target = pMap.get(r.reported_user_id);
      const reporter = pMap.get(r.reporter_id);
      const card = document.createElement('div');
      card.className = 'admin-item-card';
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:6px;">
          <strong>${escapeHtml(r.reason)}</strong>
          <span class="pill-tag">${escapeHtml(r.status.toUpperCase())}</span>
        </div>
        <p style="font-size:0.82rem; color:var(--text-secondary);">
          Reported User: <strong>${escapeHtml(target?.full_name || r.reported_user_id)}</strong> •
          By: ${escapeHtml(reporter?.full_name || 'User')} • ${escapeHtml(timeAgo(r.created_at))}
        </p>
        ${r.details ? `<p style="font-size:0.82rem; margin-top:6px;">"${escapeHtml(r.details)}"</p>` : ''}
        <div class="admin-actions-row">
          <button type="button" class="btn btn-primary btn-sm" data-resolve="${r.id}">✓ Mark Resolved</button>
          <button type="button" class="btn btn-secondary btn-sm" data-dismiss="${r.id}">Dismiss</button>
          <button type="button" class="btn btn-danger btn-sm" data-ban-reported="${r.reported_user_id}">🚫 Ban Reported User</button>
        </div>
      `;

      card.querySelector('[data-resolve]').addEventListener('click', async () => {
        await sb.from('reports').update({ status: 'resolved', reviewed_by: user.id }).eq('id', r.id);
        loadDashboardData();
      });
      card.querySelector('[data-dismiss]').addEventListener('click', async () => {
        await sb.from('reports').update({ status: 'dismissed', reviewed_by: user.id }).eq('id', r.id);
        loadDashboardData();
      });
      card.querySelector('[data-ban-reported]').addEventListener('click', async () => {
        await sb.from('profiles').update({ is_banned: true, ban_reason: r.reason }).eq('user_id', r.reported_user_id);
        await sb.from('reports').update({ status: 'resolved', reviewed_by: user.id }).eq('id', r.id);
        showToast('Reported user banned.', 'warning');
        loadDashboardData();
      });

      box.appendChild(card);
    });
  }

  async function renderVerificationsList() {
    const pending = allProfiles.filter((p) => p.verification_status === 'pending');
    document.getElementById('pending-verify-count').textContent = pending.length;

    const box = document.getElementById('admin-verifications-list');
    if (pending.length === 0) {
      box.innerHTML = `<div class="empty-state card"><p>No pending photo verifications.</p></div>`;
      return;
    }

    box.innerHTML = '';
    for (const p of pending) {
      let signedSelfie = '';
      if (p.verification_photo_path) {
        const { data } = await sb.storage.from('verifications').createSignedUrl(p.verification_photo_path, 600);
        signedSelfie = data?.signedUrl || '';
      }

      const card = document.createElement('div');
      card.className = 'admin-item-card';
      card.innerHTML = `
        <strong>${escapeHtml(p.full_name)}</strong> (${escapeHtml(p.country)})
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin:10px 0;">
          <div>
            <small style="color:var(--text-muted);">Profile Photo</small>
            <img src="${escapeHtml(avatarUrl(p.primary_photo_url))}" style="width:100%;height:150px;object-fit:cover;border-radius:12px;" alt="Profile" />
          </div>
          <div>
            <small style="color:var(--text-muted);">Verification Selfie</small>
            <img src="${escapeHtml(signedSelfie || avatarUrl(''))}" style="width:100%;height:150px;object-fit:cover;border-radius:12px;" alt="Selfie" />
          </div>
        </div>
        <div class="admin-actions-row">
          <button type="button" class="btn btn-primary btn-sm" data-approve="${p.user_id}">✓ Approve Badge</button>
          <button type="button" class="btn btn-danger btn-sm" data-reject="${p.user_id}">✕ Reject</button>
        </div>
      `;

      card.querySelector('[data-approve]').addEventListener('click', async () => {
        await sb.from('profiles').update({ is_verified: true, verification_status: 'verified' }).eq('user_id', p.user_id);
        await sb.from('notifications').insert({
          user_id: p.user_id,
          actor_id: user.id,
          type: 'system',
          title: 'Photo Verified! ✓',
          body: 'Your Meetza verification badge is now live on your profile!'
        });
        showToast(`${p.full_name} verified!`, 'success');
        loadDashboardData();
      });

      card.querySelector('[data-reject]').addEventListener('click', async () => {
        await sb.from('profiles').update({ is_verified: false, verification_status: 'rejected' }).eq('user_id', p.user_id);
        showToast('Verification rejected.', 'info');
        loadDashboardData();
      });

      box.appendChild(card);
    }
  }

  async function postAnnouncement() {
    const title = document.getElementById('ann-title').value.trim();
    const body = document.getElementById('ann-body').value.trim();
    if (!title || !body) return showToast('Enter title and message.', 'warning');

    const btn = document.getElementById('btn-post-announcement');
    setButtonLoading(btn, true, 'Publishing...');
    const { error } = await sb.from('announcements').insert({ title, body, created_by: user.id, is_active: true });
    setButtonLoading(btn, false);
    if (error) return showToast(error.message, 'error');

    document.getElementById('ann-title').value = '';
    document.getElementById('ann-body').value = '';
    showToast('Announcement published!', 'success');
    loadDashboardData();
  }

  function renderAnnouncementsList(list) {
    const box = document.getElementById('admin-announcements-list');
    box.innerHTML = list.map((a) => `
      <div class="admin-item-card">
        <div style="display:flex; justify-content:space-between;">
          <strong>${escapeHtml(a.title)}</strong>
          <span class="pill-tag">${a.is_active ? 'LIVE' : 'INACTIVE'}</span>
        </div>
        <p style="font-size:0.84rem; color:var(--text-secondary); margin:6px 0;">${escapeHtml(a.body)}</p>
        <div class="admin-actions-row">
          <button type="button" class="btn btn-secondary btn-sm" data-toggle-ann="${a.id}" data-active="${a.is_active}">
            ${a.is_active ? 'Hide' : 'Activate'}
          </button>
          <button type="button" class="btn btn-danger btn-sm" data-del-ann="${a.id}">Delete</button>
        </div>
      </div>
    `).join('');

    box.querySelectorAll('[data-toggle-ann]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const currentlyActive = btn.dataset.active === 'true';
        await sb.from('announcements').update({ is_active: !currentlyActive }).eq('id', btn.dataset.toggleAnn);
        loadDashboardData();
      });
    });

    box.querySelectorAll('[data-del-ann]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await sb.from('announcements').delete().eq('id', btn.dataset.delAnn);
        loadDashboardData();
      });
    });
  }
});