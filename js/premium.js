// ============================================================================
// MEETZA SECTION 4: PREMIUM MEMBERSHIP, REFERRALS & CREATOR PROFILE
// FILE: js/premium.js
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  const { requireAuth, showToast, setButtonLoading, escapeHtml, timeAgo, avatarUrl, toggleTheme, checkPremiumStatus } = window.Meetza;
  const cfg = window.MEETZA_CONFIG;
  const auth = await requireAuth({ requireProfile: true });
  if (!auth) return;
  
  const { sb, user, profile: myProfile } = auth;
  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);
  
  // Tab switching
  document.querySelectorAll('[data-ptab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-ptab]').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.updates-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`panel-${btn.dataset.ptab}`).classList.add('active');
    });
  });
  
  renderBenefitsComparison();
  renderCreatorProfile();
  await loadSubscriptionAndReferrals();
  
  // Future payment chips (honest message — never fake payment success)
  document.querySelectorAll('.future-pay-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      showToast(
        `${btn.textContent.trim()} integration via Flutterwave/Pesapal is coming soon. Payment was NOT charged. Try the 7-day free trial or refer 5 friends!`,
        'info',
        5000
      );
    });
  });
  
  // Activate 7-Day Free Introductory Trial
  document.getElementById('btn-claim-trial').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setButtonLoading(btn, true, 'Activating Trial...');
    try {
      const { data, error } = await sb.rpc('activate_intro_trial');
      if (error) throw error;
      if (data?.success) {
        showToast(data.message, 'success');
        await loadSubscriptionAndReferrals();
      } else {
        showToast(data?.message || 'Trial unavailable.', 'warning');
        setButtonLoading(btn, false);
      }
    } catch (err) {
      showToast(err.message || 'Could not activate trial.', 'error');
      setButtonLoading(btn, false);
    }
  });
  
  // Boost Profile Visibility (24h)
  document.getElementById('btn-boost-profile').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setButtonLoading(btn, true, 'Boosting...');
    const boostUntil = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const { error } = await sb.from('profiles').update({ boost_expires_at: boostUntil }).eq('user_id', user.id);
    if (error) showToast(error.message, 'error');
    else showToast('Profile boosted for 24 hours! 🚀', 'success');
    setButtonLoading(btn, false);
  });
  
  // Referral Link Sharing
  const baseUrl = window.location.origin + window.location.pathname.replace('premium.html', 'index.html');
  const inviteUrl = `${baseUrl}?ref=${encodeURIComponent(myProfile.referral_code)}`;
  
  document.getElementById('btn-copy-ref-link').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      showToast('Invite link copied to clipboard!', 'success');
    } catch (_) {
      prompt('Copy your Meetza invite link:', inviteUrl);
    }
  });
  
  document.getElementById('btn-share-ref-wa').addEventListener('click', () => {
    const msg = `Join me on MEETZA — Meet people, make connections & find your person! Use my invite link: ${inviteUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  });
  
  async function loadSubscriptionAndReferrals() {
    const activeSub = await checkPremiumStatus(sb, user.id);
    const { data: allSubs } = await sb.from('subscriptions').select('id').eq('user_id', user.id);
    const statusBanner = document.getElementById('sub-status-banner');
    const trialBtn = document.getElementById('btn-claim-trial');
    const boostBtn = document.getElementById('btn-boost-profile');
    
    if (activeSub) {
      const expiresDate = new Date(activeSub.expires_at).toLocaleDateString();
      statusBanner.innerHTML = `✓ Active: <strong>${escapeHtml(activeSub.plan_name)}</strong> (Expires ${escapeHtml(expiresDate)})`;
      trialBtn.style.display = 'none';
      boostBtn.style.display = 'inline-flex';
      await loadVisitorHistory(true);
    } else {
      statusBanner.textContent = 'Current Plan: Free Member';
      boostBtn.style.display = 'none';
      // Eligible for 7-day introductory trial only if user has zero prior subscriptions
      trialBtn.style.display = !allSubs || allSubs.length === 0 ? 'inline-flex' : 'none';
      await loadVisitorHistory(false);
    }
    
    // Referral progress
    const { count: refCount } = await sb
      .from('referrals')
      .select('*', { count: 'exact', head: true })
      .eq('referrer_id', user.id)
      .eq('status', 'validated');
    
    const count = refCount || 0;
    const progress = Math.min(100, ((count % 5 === 0 && count > 0 ? 5 : count % 5) / 5) * 100);
    document.getElementById('referral-progress-fill').style.width = `${progress}%`;
    document.getElementById('referral-count-label').textContent = `${count} / 5 validated referrals`;
    document.getElementById('my-ref-code-badge').textContent = `Code: ${myProfile.referral_code}`;
  }
  
  async function loadVisitorHistory(isPremium) {
    const box = document.getElementById('visitor-history-list');
    if (!isPremium) {
      box.innerHTML = `<p>Upgrade to Meetza Premium or activate your 7-day free trial to see who visited your profile.</p>`;
      return;
    }
    
    const { data: views } = await sb
      .from('profile_views')
      .select('viewer_id, viewed_at')
      .eq('viewed_id', user.id)
      .order('viewed_at', { ascending: false })
      .limit(15);
    
    if (!views || views.length === 0) {
      box.innerHTML = `<p>No profile visitors recorded yet.</p>`;
      return;
    }
    
    const ids = Array.from(new Set(views.map((v) => v.viewer_id)));
    const { data: profs } = await sb.from('profiles').select('user_id, full_name, primary_photo_url').in('user_id', ids);
    const pMap = new Map((profs || []).map((p) => [p.user_id, p]));
    
    box.innerHTML = views.map((v) => {
      const p = pMap.get(v.viewer_id);
      if (!p) return '';
      return `
        <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 0; border-bottom:1px solid var(--border-color);">
          <div style="display:flex; align-items:center; gap:10px;">
            <img src="${escapeHtml(avatarUrl(p.primary_photo_url))}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;" alt="" />
            <div>
              <strong style="color:var(--text-primary);">${escapeHtml(p.full_name)}</strong>
              <div style="font-size:0.72rem;">${escapeHtml(timeAgo(v.viewed_at))}</div>
            </div>
          </div>
          <a href="./home.html?view=${encodeURIComponent(p.user_id)}" class="btn btn-secondary btn-sm">View</a>
        </div>
      `;
    }).join('');
  }
  
  function renderBenefitsComparison() {
    const items = [
      { label: 'Discovery & Nearby Search', free: '✓', prem: '✓' },
      { label: 'Daily Swipes & Likes', free: 'Limited', prem: 'Unlimited' },
      { label: 'See Who Likes Me', free: '✕', prem: '✓ Full List' },
      { label: 'Text, Photos, Videos & Voice Notes', free: 'Standard', prem: 'Unlimited' },
      { label: 'Voice & Video Calling (WebRTC)', free: 'Basic', prem: 'Priority' },
      { label: '24-Hour Statuses & Reactions', free: '✓', prem: '✓' },
      { label: 'Profile Boost & Priority Visibility', free: '✕', prem: '✓' },
      { label: 'Profile Visitor History', free: '✕', prem: '✓' }
    ];
    
    document.getElementById('benefits-list').innerHTML = items.map((i) => `
      <div class="benefit-row">
        <span>${escapeHtml(i.label)}</span>
        <div class="benefit-badges">
          <span style="color:var(--text-muted);">${escapeHtml(i.free)}</span>
          <span style="color:var(--pink);">${escapeHtml(i.prem)}</span>
        </div>
      </div>
    `).join('');
  }
  
  function renderCreatorProfile() {
    const c = cfg.CREATOR;
    document.getElementById('creator-photo').src = c.PHOTO_PATH || './assets/image2.jpg';
    document.getElementById('creator-name').textContent = c.NAME;
    document.getElementById('creator-bio').textContent = c.BIO;
    
    const waDigits = String(c.WHATSAPP_NUMBER || '').replace(/[^\d]/g, '');
    const waUrl = waDigits ?
      `https://wa.me/${waDigits}?text=${encodeURIComponent(c.WHATSAPP_DEFAULT_TEXT || 'Hello!')}` :
      '#';
    
    const waBtn = document.getElementById('btn-chat-creator');
    waBtn.href = waUrl;
    if (!waDigits || waDigits === '256700000000') {
      waBtn.addEventListener('click', (e) => {
        if (waDigits === '256700000000') {
          e.preventDefault();
          showToast('Add your real WhatsApp number inside js/config.js -> CREATOR.WHATSAPP_NUMBER.', 'info', 4000);
        }
      });
    }
    
    document.getElementById('link-facebook').href = c.FACEBOOK_URL || '#';
    document.getElementById('link-tiktok').href = c.TIKTOK_URL || '#';
    document.getElementById('link-instagram').href = c.INSTAGRAM_URL || '#';
    document.getElementById('link-email').href = c.EMAIL ? `mailto:${c.EMAIL}` : '#';
    document.getElementById('link-portfolio').href = c.PORTFOLIO_URL || '#';
  }
});