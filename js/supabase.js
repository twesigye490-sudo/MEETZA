// ============================================================================
// MEETZA CORE ENGINE: SUPABASE CLIENT, AUTH GUARDS, THEME, TOASTS & HELPERS
// FILE: js/supabase.js
// ============================================================================

(function () {
  const cfg = window.MEETZA_CONFIG;
  let sbClient = null;

function initSupabase() {
  if (sbClient) return sbClient;
  
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    showToast('Supabase internet library failed to load. Check data/ad-blocker.', 'error', 6000);
    return null;
  }
  
  if (!cfg || !cfg.SUPABASE_URL || cfg.SUPABASE_URL.includes('YOUR_SUPABASE')) {
    showToast('js/config.js on GitHub still has placeholder URL or is cached.', 'error', 6000);
    return null;
  }
  
  if (!cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_ANON_KEY.includes('YOUR_SUPABASE')) {
    showToast('js/config.js on GitHub still has placeholder Key.', 'error', 6000);
    return null;
  }
  
  sbClient = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });
  return sbClient;
}

  // XSS Protection: Always sanitize user-generated text before inserting into HTML
  function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Toast Notification System
  function showToast(message, type = 'info', duration = 3600) {
    let container = document.getElementById('meetza-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'meetza-toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }

    const icons = {
      success: '✓',
      error: '✕',
      warning: '⚠',
      info: '✦'
    };

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
      <span class="toast-icon">${icons[type] || icons.info}</span>
      <span class="toast-msg">${escapeHtml(message)}</span>
    `;

    container.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));

    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  // Button Loading State Helper
  function setButtonLoading(btn, isLoading, loadingText = 'Processing...') {
    if (!btn) return;
    if (isLoading) {
      if (!btn.dataset.originalHtml) {
        btn.dataset.originalHtml = btn.innerHTML;
      }
      btn.disabled = true;
      btn.classList.add('is-loading');
      btn.innerHTML = `<span class="btn-spinner"></span><span>${escapeHtml(loadingText)}</span>`;
    } else {
      btn.disabled = false;
      btn.classList.remove('is-loading');
      if (btn.dataset.originalHtml) {
        btn.innerHTML = btn.dataset.originalHtml;
      }
    }
  }

  // Theme Management (Dark / Light)
  function applyTheme(theme) {
    const selected = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', selected);
    localStorage.setItem('meetza_theme', selected);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', selected === 'light' ? '#ffffff' : '#6b0f2b');
    }
  }

  function initTheme() {
    const saved = localStorage.getItem('meetza_theme') || 'dark';
    applyTheme(saved);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    const next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    return next;
  }

  // Format relative timestamps nicely (e.g., "2m ago", "Yesterday")
  function timeAgo(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
    if (seconds < 60) return 'Just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'Yesterday';
    if (days < 7) return `${days}d ago`;
    return date.toLocaleDateString();
  }

  function formatTime(isoString) {
    if (!isoString) return '';
    return new Date(isoString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function calculateAge(dobString) {
    if (!dobString) return null;
    const dob = new Date(dobString);
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const m = today.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) {
      age--;
    }
    return age;
  }

  // Client-side Image Compression for fast uploads on Android & free-tier savings
  async function compressImage(file, maxDimension = 1200, quality = 0.8) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        resolve(file);
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.onload = (e) => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file.'));
        img.onload = () => {
          let width = img.width;
          let height = img.height;
          if (width > height && width > maxDimension) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else if (height > maxDimension) {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          canvas.toBlob(
            (blob) => {
              if (!blob) {
                resolve(file);
                return;
              }
              const compressed = new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), {
                type: 'image/jpeg',
                lastModified: Date.now()
              });
              resolve(compressed);
            },
            'image/jpeg',
            quality
          );
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // Require authenticated user + active (non-banned) profile
  async function requireAuth(options = { requireProfile: true }) {
    const sb = initSupabase();
    if (!sb) {
      showToast('Supabase is not configured yet. Edit js/config.js first.', 'error', 6000);
      return null;
    }

    const { data: { session }, error } = await sb.auth.getSession();
    if (error || !session || !session.user) {
      window.location.href = './login.html';
      return null;
    }

    const user = session.user;
    if (!options.requireProfile) {
      return { sb, user, profile: null };
    }

    const { data: profile, error: profErr } = await sb
      .from('profiles')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (profErr) {
      console.error('Profile fetch error:', profErr);
    }

    if (!profile) {
      // User authenticated via Google/Email but has not completed profile setup yet
      window.location.href = './signup.html?complete=1';
      return null;
    }

    if (profile.is_banned) {
      await sb.auth.signOut();
      alert('Your Meetza account has been permanently banned for violating community safety guidelines.');
      window.location.href = './login.html';
      return null;
    }

    if (profile.is_suspended) {
      showToast('Your account is currently suspended. Contact support.', 'warning', 6000);
    }

    // Update online status heartbeat (respecting visibility)
    updatePresence(sb, user.id, true);
    window.addEventListener('beforeunload', () => updatePresence(sb, user.id, false));

    // Refresh nav unread badges in background
    refreshNavBadges(sb, user.id);

    return { sb, user, profile };
  }

  async function updatePresence(sb, userId, isOnline) {
    try {
      await sb
        .from('profiles')
        .update({ is_online: isOnline, last_seen: new Date().toISOString() })
        .eq('user_id', userId);
    } catch (_) {
      // Ignore silent presence failure
    }
  }

  // Check if current user has active Premium or 7-Day Trial
  async function checkPremiumStatus(sb, userId) {
    const { data } = await sb
      .from('subscriptions')
      .select('*')
      .eq('user_id', userId)
      .in('status', ['trial', 'active'])
      .gt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: false })
      .limit(1);

    return data && data.length > 0 ? data[0] : null;
  }

  // Refresh unread message & notification badges in bottom navigation
  async function refreshNavBadges(sb, userId) {
    try {
      const [{ data: members }, { count: notifCount }] = await Promise.all([
        sb.from('conversation_members').select('unread_count').eq('user_id', userId),
        sb
          .from('notifications')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('is_read', false)
      ]);

      const totalUnreadMsgs = (members || []).reduce((sum, m) => sum + (m.unread_count || 0), 0);

      const chatBadge = document.getElementById('nav-chat-badge');
      if (chatBadge) {
        chatBadge.textContent = totalUnreadMsgs > 99 ? '99+' : totalUnreadMsgs;
        chatBadge.style.display = totalUnreadMsgs > 0 ? 'flex' : 'none';
      }

      const updatesBadge = document.getElementById('nav-updates-badge');
      if (updatesBadge) {
        updatesBadge.textContent = notifCount > 99 ? '99+' : notifCount;
        updatesBadge.style.display = notifCount > 0 ? 'flex' : 'none';
      }
    } catch (_) {
      // Silent fail
    }
  }

  // Graceful fallback avatar SVG Data URI
  const DEFAULT_AVATAR =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#6b0f2b"/>
            <stop offset="100%" stop-color="#ff4d88"/>
          </linearGradient>
        </defs>
        <rect width="200" height="200" fill="url(#g)"/>
        <circle cx="100" cy="76" r="34" fill="rgba(255,255,255,0.85)"/>
        <path d="M40 175c0-33 27-55 60-55s60 22 60 55" fill="rgba(255,255,255,0.85)"/>
      </svg>`
    );

  function avatarUrl(url) {
    return url && url.trim() !== '' ? url : DEFAULT_AVATAR;
  }

  // Register PWA Service Worker
  function registerSW() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }

  initTheme();
  registerSW();

  window.Meetza = {
    initSupabase,
    escapeHtml,
    showToast,
    setButtonLoading,
    applyTheme,
    toggleTheme,
    timeAgo,
    formatTime,
    calculateAge,
    compressImage,
    requireAuth,
    checkPremiumStatus,
    refreshNavBadges,
    avatarUrl,
    DEFAULT_AVATAR
  };
})();