// ============================================================================
// MEETZA SECTION 1: HOME DISCOVERY ENGINE
// FILE: js/home.js
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  const { requireAuth, showToast, setButtonLoading, escapeHtml, timeAgo, avatarUrl, toggleTheme } = window.Meetza;
  const auth = await requireAuth({ requireProfile: true });
  if (!auth) return;

  const { sb, user, profile: myProfile } = auth;
  const cfg = window.MEETZA_CONFIG;

  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);

  // Track profiles passed or liked during this session to avoid repeats
  const seenProfileIds = new Set();
  let myInterestNames = new Set();
  let currentFilters = {
    country: 'All',
    gender: 'All',
    minAge: 18,
    maxAge: 60,
    maxDistKm: 5000,
    onlyOnline: false,
    sortRecent: false
  };
  let activeTargetProfile = null;
  let lastMatchedUserId = null;

  // Populate country filter
  const countrySelect = document.getElementById('filter-country');
  cfg.COUNTRIES.forEach((c) => countrySelect.add(new Option(c.name, c.name)));

  // Distance slider label
  const distSlider = document.getElementById('filter-distance');
  const distLabel = document.getElementById('dist-label');
  distSlider.addEventListener('input', () => {
    const val = Number(distSlider.value);
    distLabel.textContent = val >= 5000 ? 'Anywhere' : `${val} km`;
  });

  // Load my interests so we can prioritize matching interests
  const { data: myIntRows } = await sb
    .from('user_interests')
    .select('interests(name)')
    .eq('user_id', user.id);
  (myIntRows || []).forEach((r) => {
    if (r.interests?.name) myInterestNames.add(r.interests.name);
  });

  // Check for active admin announcements
  loadAnnouncements();

  // Check if URL asked to inspect a specific user profile (?view=UUID)
  const viewId = new URLSearchParams(window.location.search).get('view');
  if (viewId) {
    openFullProfileById(viewId);
  }

  // Initial feed load
  await loadDiscoveryFeed();

  // Quick Filter Pills
  document.querySelectorAll('.quick-pill').forEach((pill) => {
    pill.addEventListener('click', async () => {
      document.querySelectorAll('.quick-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');

      const mode = pill.dataset.quick;
      currentFilters.onlyOnline = mode === 'online';
      currentFilters.sortRecent = mode === 'recent';
      currentFilters.country = mode === 'uganda' ? 'Uganda' : 'All';
      currentFilters.maxDistKm = mode === 'nearby' ? 80 : 5000;

      if (mode === 'nearby') {
        ensureGpsForNearby();
      }
      await loadDiscoveryFeed(true);
    });
  });

  document.getElementById('btn-refresh-feed').addEventListener('click', () => {
    seenProfileIds.clear();
    loadDiscoveryFeed(true);
  });

  // Filters Modal
  const filtersModal = document.getElementById('filters-modal');
  document.getElementById('btn-open-filters').addEventListener('click', () => filtersModal.classList.add('open'));
  document.getElementById('close-filters-modal').addEventListener('click', () => filtersModal.classList.remove('open'));
  document.getElementById('btn-apply-filters').addEventListener('click', async () => {
    const minA = Math.max(18, Number(document.getElementById('filter-min-age').value) || 18);
    const maxA = Math.max(minA, Number(document.getElementById('filter-max-age').value) || 60);
    currentFilters.country = countrySelect.value;
    currentFilters.gender = document.getElementById('filter-gender').value;
    currentFilters.minAge = minA;
    currentFilters.maxAge = maxA;
    currentFilters.maxDistKm = Number(distSlider.value);
    filtersModal.classList.remove('open');
    await loadDiscoveryFeed(true);
  });

  // Chat Request Modal
  const chatReqModal = document.getElementById('chat-req-modal');
  document.getElementById('close-chat-req-modal').addEventListener('click', () => chatReqModal.classList.remove('open'));
  document.getElementById('btn-send-chat-req').addEventListener('click', sendChatRequest);

  // Report Modal
  const reportModal = document.getElementById('report-modal');
  document.getElementById('close-report-modal').addEventListener('click', () => reportModal.classList.remove('open'));
  document.getElementById('btn-submit-report').addEventListener('click', submitSafetyReport);

  // Match Overlay Buttons
  document.getElementById('btn-match-keep').addEventListener('click', () => {
    document.getElementById('match-overlay').classList.remove('open');
  });
  document.getElementById('btn-match-chat').addEventListener('click', async () => {
    if (!lastMatchedUserId) return;
    const { data: convId, error } = await sb.rpc('create_or_get_conversation', { other_user_id: lastMatchedUserId });
    if (error) return showToast(error.message, 'error');
    window.location.href = `./chats.html?conv=${encodeURIComponent(convId)}`;
  });

  // --------------------------------------------------------------------------
  // CORE DISCOVERY LOADER
  // --------------------------------------------------------------------------
  async function loadDiscoveryFeed(showSkeleton = false) {
    const feedEl = document.getElementById('discovery-feed');
    if (showSkeleton) {
      feedEl.innerHTML = `
        <div class="profile-card" style="padding:14px;">
          <div class="skeleton" style="width:100%; height:380px; margin-bottom:12px;"></div>
          <div class="skeleton" style="width:60%; height:22px; margin-bottom:8px;"></div>
          <div class="skeleton" style="width:85%; height:16px;"></div>
        </div>
      `;
    }

    try {
      const { data: profiles, error } = await sb.rpc('get_discovery_profiles', {
        filter_country: currentFilters.country,
        filter_gender: currentFilters.gender,
        min_age: currentFilters.minAge,
        max_age: currentFilters.maxAge,
        max_dist_km: currentFilters.maxDistKm,
        only_online: currentFilters.onlyOnline,
        limit_count: 30
      });

      if (error) throw error;

      // Also fetch users I already liked so we don't repeatedly show them at the top
      const { data: likedRows } = await sb.from('likes').select('liked_id').eq('liker_id', user.id);
      const alreadyLikedSet = new Set((likedRows || []).map((r) => r.liked_id));

      let filtered = (profiles || []).filter(
        (p) => !seenProfileIds.has(p.user_id) && !alreadyLikedSet.has(p.user_id)
      );

      // Score by shared interests or recently active
      if (currentFilters.sortRecent) {
        filtered.sort((a, b) => new Date(b.last_seen || 0) - new Date(a.last_seen || 0));
      } else {
        filtered.sort((a, b) => {
          const sharedA = (a.interests || []).filter((i) => myInterestNames.has(i)).length;
          const sharedB = (b.interests || []).filter((i) => myInterestNames.has(i)).length;
          return sharedB - sharedA;
        });
      }

      if (filtered.length === 0) {
        feedEl.innerHTML = `
          <div class="empty-state card">
            <div class="empty-icon">🌍</div>
            <h3>No more profiles match right now</h3>
            <p style="margin:8px 0 16px;">Try expanding your distance, changing country filters, or tapping refresh.</p>
            <button type="button" class="btn btn-primary btn-sm" onclick="location.reload()">Reset &amp; Refresh</button>
          </div>
        `;
        return;
      }

      feedEl.innerHTML = '';
      filtered.forEach((p) => feedEl.appendChild(buildProfileCard(p)));
    } catch (err) {
      console.error(err);
      feedEl.innerHTML = `<div class="empty-state card"><p>Unable to load profiles right now. Check your connection.</p></div>`;
    }
  }

  function buildProfileCard(p) {
    const card = document.createElement('article');
    card.className = 'profile-card';
    card.dataset.userId = p.user_id;

    const statusText = p.is_online
      ? '<span class="online-dot"></span> Online Now'
      : p.last_seen
      ? `Active ${escapeHtml(timeAgo(p.last_seen))}`
      : 'Meetza Member';

    const distText = p.distance_km !== null && p.distance_km !== undefined
      ? ` • ${p.distance_km === 0 ? 'Less than 1' : p.distance_km} km away`
      : '';

    const agePart = p.age ? `, ${p.age}` : '';
    const interestsHtml = (p.interests || [])
      .slice(0, 4)
      .map((i) => `<span class="profile-interest-chip">${escapeHtml(i)}</span>`)
      .join('');

    card.innerHTML = `
      <div class="profile-media-wrap">
        <img src="${escapeHtml(avatarUrl(p.primary_photo_url))}" alt="${escapeHtml(p.full_name)}" loading="lazy" />
        <div class="profile-gradient-overlay"></div>

        <div class="profile-top-badges">
          <span class="status-pill">${statusText}</span>
          <span class="status-pill">${escapeHtml(p.dating_intentions || 'Connecting')}</span>
        </div>

        <div class="profile-card-info">
          <div class="profile-name-row">
            <span>${escapeHtml(p.full_name)}${agePart}</span>
            ${p.is_verified ? '<span class="verified-badge" title="Verified Photo">✓</span>' : ''}
          </div>
          <div class="profile-meta-row">
            <span>📍 ${escapeHtml(p.location_city || 'Nearby')}, ${escapeHtml(p.country || '')}${distText}</span>
          </div>
          <p class="profile-bio-preview">${escapeHtml(p.bio || 'No bio added yet.')}</p>
          <div class="profile-interests-row">${interestsHtml}</div>
        </div>
      </div>

      <div class="card-actions-bar">
        <button type="button" class="action-circle-btn action-pass" data-action="pass">
          <span class="btn-ico">✕</span>
          <span>PASS</span>
        </button>
        <button type="button" class="action-circle-btn action-view" data-action="view">
          <span class="btn-ico">👁️</span>
          <span>PROFILE</span>
        </button>
        <button type="button" class="action-circle-btn action-chat" data-action="chat">
          <span class="btn-ico">💬</span>
          <span>CHAT</span>
        </button>
        <button type="button" class="action-circle-btn action-like" data-action="like">
          <span class="btn-ico">♥</span>
          <span>LIKE</span>
        </button>
      </div>
    `;

    card.querySelector('[data-action="pass"]').addEventListener('click', () => {
      seenProfileIds.add(p.user_id);
      card.style.opacity = '0';
      card.style.transform = 'translateX(-40px)';
      card.style.transition = 'all 0.25s ease';
      setTimeout(() => card.remove(), 250);
    });

    card.querySelector('[data-action="view"]').addEventListener('click', () => openFullProfileModal(p));
    card.querySelector('[data-action="chat"]').addEventListener('click', () => handleChatClick(p));
    card.querySelector('[data-action="like"]').addEventListener('click', (e) => handleLikeClick(p, card, e.currentTarget));

    return card;
  }

  // --------------------------------------------------------------------------
  // LIKE & MUTUAL MATCH SYSTEM
  // --------------------------------------------------------------------------
  async function handleLikeClick(p, cardEl, btnEl) {
    setButtonLoading(btnEl, true, '...');
    try {
      const { error } = await sb.from('likes').insert({
        liker_id: user.id,
        liked_id: p.user_id
      });
      if (error && !error.message.includes('duplicate')) throw error;

      seenProfileIds.add(p.user_id);

      // Check if mutual match occurred
      const u1 = user.id < p.user_id ? user.id : p.user_id;
      const u2 = user.id < p.user_id ? p.user_id : user.id;
      const { data: matchRow } = await sb
        .from('matches')
        .select('id')
        .eq('user1_id', u1)
        .eq('user2_id', u2)
        .maybeSingle();

      if (matchRow) {
        lastMatchedUserId = p.user_id;
        document.getElementById('match-subtitle').textContent = `You and ${p.full_name} liked each other!`;
        document.getElementById('match-me-img').src = avatarUrl(myProfile.primary_photo_url);
        document.getElementById('match-them-img').src = avatarUrl(p.primary_photo_url);
        document.getElementById('match-overlay').classList.add('open');
      } else {
        showToast(`You liked ${p.full_name}! 💖`, 'success');
      }

      if (cardEl) {
        cardEl.style.opacity = '0';
        setTimeout(() => cardEl.remove(), 250);
      }
    } catch (err) {
      showToast(err.message || 'Could not send like.', 'error');
      setButtonLoading(btnEl, false);
    }
  }

  // --------------------------------------------------------------------------
  // CHAT REQUEST OR OPEN EXISTING CHAT
  // --------------------------------------------------------------------------
  async function handleChatClick(p) {
    // Check if they already matched or already have a conversation
    const u1 = user.id < p.user_id ? user.id : p.user_id;
    const u2 = user.id < p.user_id ? p.user_id : user.id;

    const { data: existingConv } = await sb
      .from('conversations')
      .select('id')
      .eq('user1_id', u1)
      .eq('user2_id', u2)
      .maybeSingle();

    if (existingConv) {
      window.location.href = `./chats.html?conv=${encodeURIComponent(existingConv.id)}`;
      return;
    }

    const { data: matchRow } = await sb
      .from('matches')
      .select('id')
      .eq('user1_id', u1)
      .eq('user2_id', u2)
      .maybeSingle();

    if (matchRow) {
      const { data: convId } = await sb.rpc('create_or_get_conversation', { other_user_id: p.user_id });
      window.location.href = `./chats.html?conv=${encodeURIComponent(convId)}`;
      return;
    }

    activeTargetProfile = p;
    document.getElementById('chat-req-target-label').textContent = `Send a chat request to ${p.full_name}. Once accepted, you can message freely.`;
    chatReqModal.classList.add('open');
  }

  async function sendChatRequest() {
    if (!activeTargetProfile) return;
    const btn = document.getElementById('btn-send-chat-req');
    const msg = document.getElementById('chat-req-message').value.trim();

    setButtonLoading(btn, true, 'Sending...');
    try {
      const { error } = await sb.from('chat_requests').insert({
        sender_id: user.id,
        receiver_id: activeTargetProfile.user_id,
        initial_message: msg || 'Hi! I would love to chat with you on Meetza.'
      });

      if (error) {
        if (error.message.includes('duplicate')) {
          showToast('You already sent a chat request to this user.', 'info');
        } else {
          throw error;
        }
      } else {
        await sb.from('notifications').insert({
          user_id: activeTargetProfile.user_id,
          actor_id: user.id,
          type: 'chat_request',
          title: 'New Chat Request 💬',
          body: `${myProfile.full_name} wants to chat with you.`,
          reference_id: user.id
        });
        showToast('Chat request sent!', 'success');
      }
      chatReqModal.classList.remove('open');
    } catch (err) {
      showToast(err.message || 'Failed to send request.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  }

  // --------------------------------------------------------------------------
  // FULL PROFILE MODAL (+ RECORD PROFILE VIEW)
  // --------------------------------------------------------------------------
  async function openFullProfileById(targetUserId) {
    const { data: p } = await sb
      .from('profiles')
      .select('user_id, full_name, gender, date_of_birth, bio, dating_intentions, location_city, country, primary_photo_url, is_verified, is_online, last_seen')
      .eq('user_id', targetUserId)
      .maybeSingle();

    if (!p) return showToast('Profile unavailable.', 'warning');
    const age = window.Meetza.calculateAge(p.date_of_birth);
    const { data: intRows } = await sb.from('user_interests').select('interests(name)').eq('user_id', targetUserId);
    openFullProfileModal({
      ...p,
      age,
      distance_km: null,
      interests: (intRows || []).map((r) => r.interests?.name).filter(Boolean)
    });
  }

  async function openFullProfileModal(p) {
    activeTargetProfile = p;
    const modal = document.getElementById('profile-modal');
    const body = document.getElementById('profile-modal-body');
    body.innerHTML = `<div class="skeleton" style="height:260px;"></div>`;
    modal.classList.add('open');

    // Record view & notify target cleanly
    if (p.user_id !== user.id) {
      sb.from('profile_views').insert({ viewer_id: user.id, viewed_id: p.user_id }).then(() => {});
      sb.from('notifications').insert({
        user_id: p.user_id,
        actor_id: user.id,
        type: 'profile_view',
        title: 'Profile Visit 👀',
        body: 'Someone viewed your profile on Meetza.',
        reference_id: user.id
      }).then(() => {});
    }

    const [{ data: photos }, { count: likeCount }] = await Promise.all([
      sb.from('user_photos').select('photo_url').eq('user_id', p.user_id).order('sort_order'),
      sb.from('likes').select('*', { count: 'exact', head: true }).eq('liked_id', p.user_id)
    ]);

    const photoUrls = (photos && photos.length > 0)
      ? photos.map((x) => x.photo_url)
      : [avatarUrl(p.primary_photo_url)];

    body.innerHTML = `
      <div class="modal-header">
        <h3>${escapeHtml(p.full_name)}${p.age ? ', ' + p.age : ''} ${p.is_verified ? '<span class="verified-badge">✓</span>' : ''}</h3>
        <button type="button" class="icon-btn" id="close-profile-modal">✕</button>
      </div>
      <div class="modal-photo-strip">
        ${photoUrls.map((url) => `<img src="${escapeHtml(url)}" alt="Photo" />`).join('')}
      </div>
      <p style="font-size:0.86rem; color:var(--text-secondary); margin-bottom:8px;">
        📍 ${escapeHtml(p.location_city || '')}, ${escapeHtml(p.country || '')}
        ${p.distance_km !== null && p.distance_km !== undefined ? `• ${p.distance_km} km away` : ''}
      </p>
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
        <span class="pill-tag">💘 ${escapeHtml(p.dating_intentions || 'Connecting')}</span>
        <span class="pill-tag">♥ ${likeCount || 0} Likes</span>
        <span class="pill-tag">${p.is_online ? '🟢 Online' : '🕒 ' + escapeHtml(timeAgo(p.last_seen))}</span>
      </div>
      <p style="font-size:0.94rem; margin-bottom:14px; line-height:1.55;">${escapeHtml(p.bio || 'No biography yet.')}</p>
      <div class="chip-grid" style="margin-bottom:18px;">
        ${(p.interests || []).map((i) => `<span class="choice-chip selected">${escapeHtml(i)}</span>`).join('')}
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px;">
        <button type="button" class="btn btn-primary" id="modal-like-btn">♥ Like</button>
        <button type="button" class="btn btn-secondary" id="modal-chat-btn">💬 Chat</button>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <button type="button" class="btn btn-danger btn-sm" id="modal-report-btn">⚠ Report</button>
        <button type="button" class="btn btn-danger btn-sm" id="modal-block-btn">🚫 Block</button>
      </div>
    `;

    document.getElementById('close-profile-modal').addEventListener('click', () => modal.classList.remove('open'));
    document.getElementById('modal-like-btn').addEventListener('click', (e) => {
      handleLikeClick(p, document.querySelector(`.profile-card[data-user-id="${p.user_id}"]`), e.currentTarget);
      modal.classList.remove('open');
    });
    document.getElementById('modal-chat-btn').addEventListener('click', () => {
      modal.classList.remove('open');
      handleChatClick(p);
    });
    document.getElementById('modal-report-btn').addEventListener('click', () => {
      modal.classList.remove('open');
      reportModal.classList.add('open');
    });
    document.getElementById('modal-block-btn').addEventListener('click', () => blockUser(p));
  }

  async function blockUser(p) {
    if (!confirm(`Block ${p.full_name}? They will no longer be able to view or contact you.`)) return;
    const { error } = await sb.from('blocked_users').insert({ blocker_id: user.id, blocked_id: p.user_id });
    if (error) return showToast(error.message, 'error');
    document.getElementById('profile-modal').classList.remove('open');
    document.querySelector(`.profile-card[data-user-id="${p.user_id}"]`)?.remove();
    showToast(`${p.full_name} has been blocked.`, 'info');
  }

  async function submitSafetyReport() {
    if (!activeTargetProfile) return;
    const btn = document.getElementById('btn-submit-report');
    setButtonLoading(btn, true, 'Submitting...');
    try {
      const { error } = await sb.from('reports').insert({
        reporter_id: user.id,
        reported_user_id: activeTargetProfile.user_id,
        content_type: 'profile',
        reason: document.getElementById('report-reason').value,
        details: document.getElementById('report-details').value.trim()
      });
      if (error) throw error;
      reportModal.classList.remove('open');
      showToast('Report submitted. Thank you for keeping Meetza safe.', 'success');
    } catch (err) {
      showToast(err.message || 'Could not submit report.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  }

  function ensureGpsForNearby() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        await sb.from('user_locations').upsert({
          user_id: user.id,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude
        });
      },
      () => {},
      { enableHighAccuracy: false, timeout: 6000 }
    );
  }

  async function loadAnnouncements() {
    const { data } = await sb
      .from('announcements')
      .select('title, body')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1);

    if (data && data.length > 0) {
      const banner = document.getElementById('announcement-banner');
      banner.style.display = 'block';
      banner.innerHTML = `<strong>📢 ${escapeHtml(data[0].title)}:</strong> ${escapeHtml(data[0].body)}`;
    }
  }
});