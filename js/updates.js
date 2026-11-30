// ============================================================================
// MEETZA SECTION 3: UPDATES (STATUSES, MY LIKES, WHO LIKES ME, NOTIFICATIONS)
// FILE: js/updates.js
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  const { requireAuth, showToast, setButtonLoading, escapeHtml, timeAgo, compressImage, avatarUrl, toggleTheme, checkPremiumStatus, refreshNavBadges } = window.Meetza;
  const auth = await requireAuth({ requireProfile: true });
  if (!auth) return;

  const { sb, user, profile: myProfile } = auth;
  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);
  document.getElementById('my-status-avatar').src = avatarUrl(myProfile.primary_photo_url);

  let groupedStatuses = []; // [{ userId, profile, items: [...], hasUnseen }]
  let activeGroup = null;
  let activeSlideIndex = 0;

  // Tab Switching
  document.querySelectorAll('.updates-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.updates-tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.updates-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.utab;
      document.getElementById(`panel-${tab}`).classList.add('active');

      if (tab === 'status') loadStatuses();
      if (tab === 'mylikes') loadMyLikes();
      if (tab === 'wholikesme') loadWhoLikesMe();
      if (tab === 'notifications') loadNotifications();
    });
  });

  // Modals for posting statuses
  const mediaModal = document.getElementById('media-status-modal');
  const textModal = document.getElementById('text-status-modal');
  document.getElementById('btn-new-media-status').addEventListener('click', () => mediaModal.classList.add('open'));
  document.getElementById('close-media-status-modal').addEventListener('click', () => mediaModal.classList.remove('open'));
  document.getElementById('btn-new-text-status').addEventListener('click', () => textModal.classList.add('open'));
  document.getElementById('close-text-status-modal').addEventListener('click', () => textModal.classList.remove('open'));

  document.getElementById('btn-publish-media-status').addEventListener('click', publishMediaStatus);
  document.getElementById('btn-publish-text-status').addEventListener('click', publishTextStatus);

  // Viewer Controls
  document.getElementById('btn-close-viewer').addEventListener('click', closeStatusViewer);
  document.getElementById('btn-delete-status').addEventListener('click', deleteCurrentStatus);
  document.getElementById('btn-status-viewers').addEventListener('click', openStatusViewersList);
  document.getElementById('close-viewers-modal').addEventListener('click', () => {
    document.getElementById('viewers-list-modal').classList.remove('open');
  });

  document.querySelectorAll('.status-react-btn').forEach((btn) => {
    btn.addEventListener('click', () => reactToStatus(btn.dataset.emoji));
  });
  document.getElementById('btn-send-status-reply').addEventListener('click', replyToStatus);

  document.getElementById('btn-mark-all-read').addEventListener('click', markAllNotificationsRead);

  // Load initial Statuses + notification count
  await Promise.all([loadStatuses(), loadNotifications(true)]);

  // ==========================================================================
  // A. WHATSAPP-STYLE 24-HOUR STATUSES
  // ==========================================================================
  async function loadStatuses() {
    const listEl = document.getElementById('statuses-list');

    try {
      const nowIso = new Date().toISOString();
      const [{ data: statuses, error }, { data: myViews }, { data: convs }] = await Promise.all([
        sb.from('statuses').select('*').gt('expires_at', nowIso).order('created_at', { ascending: true }),
        sb.from('status_views').select('status_id').eq('viewer_id', user.id),
        sb.from('conversations').select('user1_id, user2_id').or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`)
      ]);

      if (error) throw error;

      const viewedSet = new Set((myViews || []).map((v) => v.status_id));
      const chattedUserIds = new Set(
        (convs || []).map((c) => (c.user1_id === user.id ? c.user2_id : c.user1_id))
      );

      const userIds = Array.from(new Set((statuses || []).map((s) => s.user_id)));
      let profileMap = new Map();
      if (userIds.length > 0) {
        const { data: profs } = await sb
          .from('profiles')
          .select('user_id, full_name, primary_photo_url, is_verified')
          .in('user_id', userIds);
        (profs || []).forEach((p) => profileMap.set(p.user_id, p));
      }

      const myItems = [];
      const groupMap = new Map();

      (statuses || []).forEach((s) => {
        if (s.user_id === user.id) {
          myItems.push(s);
          return;
        }
        // Default Updates feed prioritizes people user has chatted with (or 'all'/'matches' allowed by RLS)
        if (!chattedUserIds.has(s.user_id) && s.audience === 'contacts') return;

        if (!groupMap.has(s.user_id)) {
          groupMap.set(s.user_id, {
            userId: s.user_id,
            profile: profileMap.get(s.user_id) || { user_id: s.user_id, full_name: 'Meetza User' },
            items: [],
            hasUnseen: false
          });
        }
        const g = groupMap.get(s.user_id);
        g.items.push(s);
        if (!viewedSet.has(s.id)) g.hasUnseen = true;
      });

      // Configure "My Status" ring
      const myRing = document.getElementById('my-status-ring');
      const mySub = document.getElementById('my-status-sub');
      if (myItems.length > 0) {
        myRing.className = 'status-ring-wrap unseen';
        mySub.textContent = `${myItems.length} active update(s) • Tap to view`;
        myRing.onclick = () => openStatusViewer({ userId: user.id, profile: myProfile, items: myItems });
      } else {
        myRing.className = 'status-ring-wrap';
        mySub.textContent = 'Share a 24-hour photo, video, or text update';
        myRing.onclick = () => mediaModal.classList.add('open');
      }

      groupedStatuses = Array.from(groupMap.values()).sort((a, b) => Number(b.hasUnseen) - Number(a.hasUnseen));

      if (groupedStatuses.length === 0) {
        listEl.innerHTML = `
          <div class="empty-state card">
            <div class="empty-icon">📸</div>
            <p>No status updates from your contacts right now. Post your own or start chatting on Home!</p>
          </div>
        `;
        return;
      }

      listEl.innerHTML = '';
      groupedStatuses.forEach((g) => {
        const latest = g.items[g.items.length - 1];
        const row = document.createElement('div');
        row.className = 'status-row';
        row.innerHTML = `
          <div class="status-ring-wrap ${g.hasUnseen ? 'unseen' : 'seen'}">
            <img src="${escapeHtml(avatarUrl(g.profile.primary_photo_url))}" alt="" />
          </div>
          <div style="flex:1;">
            <div style="font-weight:700;">${escapeHtml(g.profile.full_name)} ${g.profile.is_verified ? '<span class="verified-badge">✓</span>' : ''}</div>
            <div style="font-size:0.78rem; color:var(--text-muted);">${g.items.length} update(s) • ${escapeHtml(timeAgo(latest.created_at))}</div>
          </div>
        `;
        row.addEventListener('click', () => openStatusViewer(g));
        listEl.appendChild(row);
      });
    } catch (err) {
      console.error(err);
      listEl.innerHTML = `<p style="color:var(--danger);">Could not load statuses.</p>`;
    }
  }

  async function publishMediaStatus() {
    const fileInput = document.getElementById('status-media-input');
    const file = fileInput.files?.[0];
    if (!file) return showToast('Please choose a photo or video from your gallery.', 'warning');

    const btn = document.getElementById('btn-publish-media-status');
    setButtonLoading(btn, true, 'Uploading...');
    try {
      const isVideo = file.type.startsWith('video/');
      const uploadFile = isVideo ? file : await compressImage(file, 1200, 0.82);
      const ext = isVideo ? 'mp4' : 'jpg';
      const storagePath = `${user.id}/${Date.now()}.${ext}`;

      const { error: upErr } = await sb.storage.from('statuses').upload(storagePath, uploadFile);
      if (upErr) throw upErr;

      const { data: pubData } = sb.storage.from('statuses').getPublicUrl(storagePath);

      const { error } = await sb.from('statuses').insert({
        user_id: user.id,
        status_type: isVideo ? 'video' : 'image',
        media_url: pubData.publicUrl,
        storage_path: storagePath,
        text_content: document.getElementById('media-status-caption').value.trim(),
        audience: document.getElementById('media-status-audience').value
      });
      if (error) throw error;

      fileInput.value = '';
      document.getElementById('media-status-caption').value = '';
      mediaModal.classList.remove('open');
      showToast('Status shared for 24 hours!', 'success');
      await loadStatuses();
    } catch (err) {
      showToast(err.message || 'Status upload failed.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  }

  async function publishTextStatus() {
    const text = document.getElementById('text-status-body').value.trim();
    if (!text) return showToast('Write something for your text status.', 'warning');

    const btn = document.getElementById('btn-publish-text-status');
    setButtonLoading(btn, true, 'Posting...');
    try {
      const { error } = await sb.from('statuses').insert({
        user_id: user.id,
        status_type: 'text',
        text_content: text,
        background_color: document.getElementById('text-status-color').value,
        audience: document.getElementById('text-status-audience').value
      });
      if (error) throw error;

      document.getElementById('text-status-body').value = '';
      textModal.classList.remove('open');
      showToast('Text status shared!', 'success');
      await loadStatuses();
    } catch (err) {
      showToast(err.message || 'Could not post status.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  }

  function openStatusViewer(group) {
    activeGroup = group;
    activeSlideIndex = 0;
    document.getElementById('status-viewer').classList.add('open');
    renderStatusSlide();
  }

  async function renderStatusSlide() {
    if (!activeGroup || activeSlideIndex >= activeGroup.items.length) {
      closeStatusViewer();
      return;
    }

    const slide = activeGroup.items[activeSlideIndex];
    const isOwner = activeGroup.userId === user.id;

    // Progress bars
    const bars = document.getElementById('status-progress-bars');
    bars.innerHTML = activeGroup.items
      .map((_, i) => `<div class="status-progress-track"><div class="status-progress-fill" style="width:${i <= activeSlideIndex ? '100%' : '0%'};"></div></div>`)
      .join('');

    document.getElementById('viewer-avatar').src = avatarUrl(activeGroup.profile.primary_photo_url);
    document.getElementById('viewer-name').textContent = isOwner ? 'My Status' : activeGroup.profile.full_name;
    document.getElementById('viewer-time').textContent = timeAgo(slide.created_at);

    document.getElementById('btn-delete-status').style.display = isOwner ? 'inline-flex' : 'none';
    document.getElementById('status-reply-controls').style.display = isOwner ? 'none' : 'flex';

    const viewersBtn = document.getElementById('btn-status-viewers');
    if (isOwner) {
      viewersBtn.style.display = 'inline-flex';
      const { count } = await sb.from('status_views').select('*', { count: 'exact', head: true }).eq('status_id', slide.id);
      viewersBtn.textContent = `👁️ ${count || 0}`;
    } else {
      viewersBtn.style.display = 'none';
      // Record view
      sb.from('status_views').insert({ status_id: slide.id, viewer_id: user.id }).then(() => {});
    }

    const stage = document.getElementById('status-viewer-stage');
    const captionEl = document.getElementById('viewer-caption');

    if (slide.status_type === 'text') {
      stage.innerHTML = `<div class="status-text-canvas" style="background:${escapeHtml(slide.background_color || '#6b0f2b')};">${escapeHtml(slide.text_content)}</div>`;
      captionEl.textContent = '';
    } else if (slide.status_type === 'video') {
      stage.innerHTML = `<video src="${escapeHtml(slide.media_url)}" controls autoplay playsinline></video>`;
      captionEl.textContent = slide.text_content || '';
    } else {
      stage.innerHTML = `<img src="${escapeHtml(slide.media_url)}" alt="Status" />`;
      captionEl.textContent = slide.text_content || '';
    }

    // Tap stage to advance to next slide
    stage.onclick = () => {
      activeSlideIndex++;
      renderStatusSlide();
    };
  }

  function closeStatusViewer() {
    document.getElementById('status-viewer').classList.remove('open');
    document.getElementById('status-viewer-stage').innerHTML = '';
    loadStatuses();
  }

  async function deleteCurrentStatus() {
    if (!activeGroup) return;
    const slide = activeGroup.items[activeSlideIndex];
    if (!confirm('Delete this status update?')) return;
    await sb.from('statuses').delete().eq('id', slide.id);
    if (slide.storage_path) {
      await sb.storage.from('statuses').remove([slide.storage_path]);
    }
    showToast('Status deleted.', 'info');
    closeStatusViewer();
  }

  async function openStatusViewersList() {
    if (!activeGroup) return;
    const slide = activeGroup.items[activeSlideIndex];
    const modal = document.getElementById('viewers-list-modal');
    const body = document.getElementById('viewers-list-body');
    body.innerHTML = 'Loading viewers...';
    modal.classList.add('open');

    const { data: views } = await sb.from('status_views').select('viewer_id, viewed_at').eq('status_id', slide.id).order('viewed_at', { ascending: false });
    if (!views || views.length === 0) {
      body.innerHTML = '<p style="color:var(--text-muted);">No viewers yet.</p>';
      return;
    }

    const ids = views.map((v) => v.viewer_id);
    const { data: profs } = await sb.from('profiles').select('user_id, full_name, primary_photo_url').in('user_id', ids);
    const pMap = new Map((profs || []).map((p) => [p.user_id, p]));

    body.innerHTML = views.map((v) => {
      const p = pMap.get(v.viewer_id) || { full_name: 'Member' };
      return `
        <div style="display:flex; align-items:center; gap:10px; padding:8px 0; border-bottom:1px solid var(--border-color);">
          <img src="${escapeHtml(avatarUrl(p.primary_photo_url))}" style="width:40px;height:40px;border-radius:50%;object-fit:cover;" alt="" />
          <div>
            <strong>${escapeHtml(p.full_name)}</strong>
            <div style="font-size:0.75rem; color:var(--text-muted);">${escapeHtml(timeAgo(v.viewed_at))}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  async function reactToStatus(emoji) {
    if (!activeGroup) return;
    const slide = activeGroup.items[activeSlideIndex];
    await sb.from('status_reactions').upsert(
      { status_id: slide.id, user_id: user.id, emoji },
      { onConflict: 'status_id,user_id' }
    );
    await sb.from('notifications').insert({
      user_id: activeGroup.userId,
      actor_id: user.id,
      type: 'status_like',
      title: `Status Reaction ${emoji}`,
      body: `${myProfile.full_name} reacted ${emoji} to your status.`,
      reference_id: slide.id
    });
    showToast(`Reacted ${emoji}`, 'success', 1500);
  }

  async function replyToStatus() {
    if (!activeGroup) return;
    const input = document.getElementById('status-reply-input');
    const text = input.value.trim();
    if (!text) return;

    const slide = activeGroup.items[activeSlideIndex];
    input.value = '';
    try {
      const { data: convId, error } = await sb.rpc('create_or_get_conversation', { other_user_id: activeGroup.userId });
      if (error) throw error;

      await sb.from('messages').insert({
        conversation_id: convId,
        sender_id: user.id,
        message_type: 'status_reply',
        content: `[Status Reply]: ${text}`
      });

      await sb.from('notifications').insert({
        user_id: activeGroup.userId,
        actor_id: user.id,
        type: 'status_reply',
        title: 'Status Reply 💬',
        body: `${myProfile.full_name} replied to your status: "${text.slice(0, 60)}"`,
        reference_id: convId
      });
      showToast('Reply sent to chat!', 'success');
    } catch (err) {
      showToast(err.message || 'Could not send reply.', 'error');
    }
  }

  // ==========================================================================
  // B. MY LIKES
  // ==========================================================================
  async function loadMyLikes() {
    const container = document.getElementById('my-likes-container');
    container.innerHTML = `<div class="skeleton" style="height:200px;"></div><div class="skeleton" style="height:200px;"></div>`;

    const [{ data: myLikes }, { data: myMatches }] = await Promise.all([
      sb.from('likes').select('id, liked_id, created_at').eq('liker_id', user.id).order('created_at', { ascending: false }),
      sb.from('matches').select('user1_id, user2_id').or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`)
    ]);

    if (!myLikes || myLikes.length === 0) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="empty-icon">💘</div><p>You haven't liked anyone yet. Explore profiles on Home!</p></div>`;
      return;
    }

    const matchSet = new Set((myMatches || []).map((m) => (m.user1_id === user.id ? m.user2_id : m.user1_id)));
    const ids = myLikes.map((l) => l.liked_id);
    const { data: profs } = await sb.from('profiles').select('user_id, full_name, date_of_birth, location_city, primary_photo_url').in('user_id', ids);
    const pMap = new Map((profs || []).map((p) => [p.user_id, p]));

    container.innerHTML = '';
    myLikes.forEach((like) => {
      const p = pMap.get(like.liked_id);
      if (!p) return;
      const isMutual = matchSet.has(p.user_id);
      const age = window.Meetza.calculateAge(p.date_of_birth);

      const card = document.createElement('div');
      card.className = 'mini-profile-card';
      card.innerHTML = `
        <img src="${escapeHtml(avatarUrl(p.primary_photo_url))}" alt="" />
        <div class="mini-profile-body">
          <div style="font-weight:700; font-size:0.9rem;">${escapeHtml(p.full_name)}${age ? ', ' + age : ''}</div>
          <div style="font-size:0.74rem; color:var(--text-muted); margin-bottom:8px;">
            ${isMutual ? '💖 Mutual Match!' : escapeHtml(p.location_city || 'Meetza')}
          </div>
          <div style="display:flex; gap:6px;">
            <a href="./home.html?view=${encodeURIComponent(p.user_id)}" class="btn btn-secondary btn-sm" style="flex:1;">View</a>
            <button type="button" class="btn btn-danger btn-sm" data-unlike="${like.id}">✕</button>
          </div>
        </div>
      `;
      card.querySelector('[data-unlike]').addEventListener('click', async () => {
        await sb.from('likes').delete().eq('id', like.id);
        card.remove();
        showToast('Like removed.', 'info');
      });
      container.appendChild(card);
    });
  }

  // ==========================================================================
  // C. WHO LIKES ME (PREMIUM RESTRICTED)
  // ==========================================================================
  async function loadWhoLikesMe() {
    const banner = document.getElementById('who-likes-me-banner');
    const container = document.getElementById('who-likes-me-container');
    container.innerHTML = `<div class="skeleton" style="height:200px;"></div><div class="skeleton" style="height:200px;"></div>`;

    const activePrem = await checkPremiumStatus(sb, user.id);

    if (!activePrem) {
      banner.style.display = 'block';
      banner.innerHTML = `
        <h3 style="margin-bottom:6px;">See Who Likes You 👑</h3>
        <p style="font-size:0.86rem; color:var(--text-secondary); margin-bottom:12px;">
          Upgrade to Meetza Premium (UGX 15,000 for 45 days) or activate your 7-Day Free Trial to reveal everyone who liked your profile!
        </p>
        <a href="./premium.html" class="btn btn-primary btn-full btn-sm">Unlock Who Likes Me →</a>
      `;
      // Show anonymized teaser placeholders (zero private data exposed)
      container.innerHTML = [1, 2].map(() => `
        <div class="mini-profile-card blurred">
          <img src="${window.Meetza.DEFAULT_AVATAR}" alt="Hidden admirer" />
          <div class="mini-profile-body">
            <div style="font-weight:700;">Secret Admirer</div>
            <div style="font-size:0.74rem; color:var(--text-muted);">Premium Required</div>
          </div>
        </div>
      `).join('');
      return;
    }

    banner.style.display = 'none';
    const { data: likers, error } = await sb.rpc('get_who_likes_me');
    if (error) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><p>${escapeHtml(error.message)}</p></div>`;
      return;
    }

    if (!likers || likers.length === 0) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="empty-icon">✨</div><p>No likes received yet. Keep updating your profile &amp; photos!</p></div>`;
      return;
    }

    container.innerHTML = '';
    likers.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'mini-profile-card';
      card.innerHTML = `
        <img src="${escapeHtml(avatarUrl(p.primary_photo_url))}" alt="" />
        <div class="mini-profile-body">
          <div style="font-weight:700; font-size:0.9rem;">${escapeHtml(p.full_name)}, ${p.age}</div>
          <div style="font-size:0.74rem; color:var(--text-muted); margin-bottom:8px;">${escapeHtml(p.location_city || '')} • ${escapeHtml(timeAgo(p.liked_at))}</div>
          <a href="./home.html?view=${encodeURIComponent(p.liker_id)}" class="btn btn-primary btn-sm btn-full">View Profile</a>
        </div>
      `;
      container.appendChild(card);
    });
  }

  // ==========================================================================
  // D. NOTIFICATIONS CENTER
  // ==========================================================================
  async function loadNotifications(countOnly = false) {
    const { data: notifs, error } = await sb
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(40);

    if (error) return;

    const unreadCount = (notifs || []).filter((n) => !n.is_read).length;
    document.getElementById('notif-tab-count').textContent = unreadCount > 0 ? `(${unreadCount})` : '';
    refreshNavBadges(sb, user.id);

    if (countOnly) return;

    const list = document.getElementById('notifications-list');
    if (!notifs || notifs.length === 0) {
      list.innerHTML = `<div class="empty-state"><div class="empty-icon">🔔</div><p>You're all caught up! No notifications yet.</p></div>`;
      return;
    }

    list.innerHTML = '';
    notifs.forEach((n) => {
      const item = document.createElement('div');
      item.className = `notif-item ${n.is_read ? '' : 'unread'}`;
      item.innerHTML = `
        <div style="font-size:1.3rem;">${n.type.includes('like') ? '💖' : n.type.includes('match') ? '🎉' : n.type.includes('chat') || n.type.includes('message') ? '💬' : '🔔'}</div>
        <div style="flex:1;">
          <div style="font-weight:700; font-size:0.9rem;">${escapeHtml(n.title)}</div>
          <div style="font-size:0.82rem; color:var(--text-secondary);">${escapeHtml(n.body)}</div>
          <div style="font-size:0.72rem; color:var(--text-muted); margin-top:4px;">${escapeHtml(timeAgo(n.created_at))}</div>
        </div>
      `;
      item.addEventListener('click', async () => {
        if (!n.is_read) {
          await sb.from('notifications').update({ is_read: true }).eq('id', n.id);
          item.classList.remove('unread');
          refreshNavBadges(sb, user.id);
        }
        if (n.type === 'new_message' || n.type === 'chat_accepted' || n.type === 'status_reply') {
          window.location.href = n.reference_id ? `./chats.html?conv=${encodeURIComponent(n.reference_id)}` : './chats.html';
        } else if (n.type === 'chat_request') {
          window.location.href = './chats.html';
        } else if (n.type === 'mutual_match' && n.reference_id) {
          window.location.href = `./home.html?view=${encodeURIComponent(n.reference_id)}`;
        }
      });
      list.appendChild(item);
    });
  }

  async function markAllNotificationsRead() {
    await sb.from('notifications').update({ is_read: true }).eq('user_id', user.id).eq('is_read', false);
    showToast('All notifications marked as read.', 'success');
    await loadNotifications();
  }
});