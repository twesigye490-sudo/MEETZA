// ============================================================================
// MEETZA AUTHENTICATION LOGIC (Email, Google OAuth, Phone OTP UI, Reset)
// FILE: js/auth.js
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  const { initSupabase, showToast, setButtonLoading, toggleTheme } = window.Meetza;
  const sb = initSupabase();
  
  const themeBtn = document.getElementById('theme-toggle-btn');
  if (themeBtn) themeBtn.addEventListener('click', toggleTheme);
  
  // Redirect if already signed in
  if (sb) {
    const { data: { session } } = await sb.auth.getSession();
    if (session && session.user) {
      await routeAfterAuth(sb, session.user);
      return;
    }
  }
  
  // Tab switching (Email vs Phone)
  const tabEmail = document.getElementById('tab-email');
  const tabPhone = document.getElementById('tab-phone');
  const emailForm = document.getElementById('email-login-form');
  const phoneForm = document.getElementById('phone-login-form');
  
  tabEmail.addEventListener('click', () => {
    tabEmail.classList.add('active');
    tabPhone.classList.remove('active');
    emailForm.style.display = 'block';
    phoneForm.style.display = 'none';
  });
  
  tabPhone.addEventListener('click', () => {
    tabPhone.classList.add('active');
    tabEmail.classList.remove('active');
    phoneForm.style.display = 'block';
    emailForm.style.display = 'none';
  });
  
  // 1. Email + Password Login
  emailForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!sb) return showToast('Configure Supabase in js/config.js first.', 'error');
    
    const btn = document.getElementById('btn-login-email');
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    
    setButtonLoading(btn, true, 'Signing in...');
    try {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      showToast('Welcome back to Meetza!', 'success');
      await routeAfterAuth(sb, data.user);
    } catch (err) {
      showToast(err.message || 'Login failed. Check your credentials.', 'error');
      setButtonLoading(btn, false);
    }
  });
  
  // 2. Google OAuth Login
  document.getElementById('btn-google-login').addEventListener('click', async () => {
    if (!sb) return showToast('Configure Supabase in js/config.js first.', 'error');
    
    const redirectTo = window.location.origin + window.location.pathname.replace('login.html', 'home.html');
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo }
    });
    if (error) showToast(error.message, 'error');
  });
  
  // 3. Phone OTP Login
  const btnSendOtp = document.getElementById('btn-send-otp');
  const btnVerifyOtp = document.getElementById('btn-verify-otp');
  
  btnSendOtp.addEventListener('click', async () => {
    if (!sb) return showToast('Configure Supabase in js/config.js first.', 'error');
    const phone = document.getElementById('login-phone').value.trim();
    if (!phone.startsWith('+')) {
      return showToast('Include your country code, e.g. +256700000000', 'warning');
    }
    
    setButtonLoading(btnSendOtp, true, 'Sending SMS...');
    try {
      const { error } = await sb.auth.signInWithOtp({ phone });
      if (error) throw error;
      document.getElementById('phone-otp-group').style.display = 'block';
      btnVerifyOtp.style.display = 'inline-flex';
      showToast('SMS code sent! Check your phone.', 'success');
    } catch (err) {
      showToast('Phone SMS is not active yet: ' + (err.message || 'Use Email or Google.'), 'error', 5000);
    } finally {
      setButtonLoading(btnSendOtp, false);
    }
  });
  
  btnVerifyOtp.addEventListener('click', async () => {
    if (!sb) return;
    const phone = document.getElementById('login-phone').value.trim();
    const token = document.getElementById('login-otp').value.trim();
    
    setButtonLoading(btnVerifyOtp, true, 'Verifying...');
    try {
      const { data, error } = await sb.auth.verifyOtp({ phone, token, type: 'sms' });
      if (error) throw error;
      await routeAfterAuth(sb, data.user);
    } catch (err) {
      showToast(err.message || 'Invalid code.', 'error');
      setButtonLoading(btnVerifyOtp, false);
    }
  });
  
  // 4. Forgot Password Modal
  const forgotModal = document.getElementById('forgot-modal');
  document.getElementById('btn-forgot-password').addEventListener('click', () => {
    forgotModal.classList.add('open');
  });
  document.getElementById('close-forgot-modal').addEventListener('click', () => {
    forgotModal.classList.remove('open');
  });
  
  document.getElementById('forgot-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!sb) return;
    const btn = document.getElementById('btn-send-reset');
    const email = document.getElementById('reset-email').value.trim();
    
    setButtonLoading(btn, true, 'Sending...');
    try {
      const { error } = await sb.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + window.location.pathname
      });
      if (error) throw error;
      showToast('Password reset link sent to your email.', 'success');
      forgotModal.classList.remove('open');
    } catch (err) {
      showToast(err.message || 'Could not send reset email.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  });
});

async function routeAfterAuth(sb, user) {
  const { data: profile } = await sb
    .from('profiles')
    .select('user_id, is_banned')
    .eq('user_id', user.id)
    .maybeSingle();
  
  if (!profile) {
    window.location.href = './signup.html?complete=1';
    return;
  }
  if (profile.is_banned) {
    await sb.auth.signOut();
    window.Meetza.showToast('This account has been banned.', 'error');
    return;
  }
  window.location.href = './home.html';
}