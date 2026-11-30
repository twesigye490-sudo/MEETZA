// ============================================================================
// MEETZA 18+ MULTI-STEP REGISTRATION & GALLERY PHOTO UPLOADER
// FILE: js/signup.js
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  const { initSupabase, showToast, setButtonLoading, compressImage, toggleTheme, escapeHtml } = window.Meetza;
  const cfg = window.MEETZA_CONFIG;
  const sb = initSupabase();

  document.getElementById('theme-toggle-btn')?.addEventListener('click', toggleTheme);

  let currentStep = 1;
  let authMethod = 'email';
  let oauthCompleteMode = false;
  let existingUser = null;
  let detectedCoords = null;
  let selectedPhotos = []; // { file, previewUrl, isPrimary }
  let dbInterests = [];
  let selectedInterestIds = new Set();

  // Fallback interests if DB hasn't been reached yet
  const FALLBACK_INTERESTS = [
    { id: 1, name: 'Education', icon: '🎓' },
    { id: 2, name: 'Business', icon: '💼' },
    { id: 3, name: 'Music', icon: '🎵' },
    { id: 4, name: 'Sports', icon: '⚽' },
    { id: 5, name: 'Religion and values', icon: '🙏' },
    { id: 6, name: 'Travel', icon: '✈️' },
    { id: 7, name: 'Fitness', icon: '💪' },
    { id: 8, name: 'Technology', icon: '💻' },
    { id: 9, name: 'Movies', icon: '🎬' },
    { id: 10, name: 'Fashion', icon: '👗' },
    { id: 11, name: 'Food', icon: '🍲' },
    { id: 12, name: 'Photography', icon: '📸' },
    { id: 13, name: 'Gaming', icon: '🎮' },
    { id: 14, name: 'Adventure', icon: '🌍' }
  ];

  // Check URL params for referral or OAuth completion
  const params = new URLSearchParams(window.location.search);
  const urlRef = params.get('ref') || localStorage.getItem('meetza_ref_code') || '';
  if (urlRef) {
    document.getElementById('reg-referral').value = urlRef.toUpperCase();
  }

  if (sb) {
    const { data: { session } } = await sb.auth.getSession();
    if (session && session.user) {
      const { data: prof } = await sb
        .from('profiles')
        .select('user_id')
        .eq('user_id', session.user.id)
        .maybeSingle();

      if (prof) {
        window.location.href = './home.html';
        return;
      }
      // User already authenticated via Google or verified email -> jump to Step 2
      oauthCompleteMode = true;
      existingUser = session.user;
      if (session.user.user_metadata?.full_name) {
        document.getElementById('reg-name').value = session.user.user_metadata.full_name;
      }
      goToStep(2);
    }
  }

  // Populate 3 independent Date of Birth selectors (Day, Month, Year)
  populateDobSelectors();
  populateCountries();
  await loadInterests();
  restoreSavedDraft();
  renderPhotoGrid();

  // Auth method tabs
  const tabEmail = document.getElementById('reg-tab-email');
  const tabPhone = document.getElementById('reg-tab-phone');
  tabEmail.addEventListener('click', () => {
    authMethod = 'email';
    tabEmail.classList.add('active');
    tabPhone.classList.remove('active');
    document.getElementById('reg-email-fields').style.display = 'block';
    document.getElementById('reg-phone-fields').style.display = 'none';
  });
  tabPhone.addEventListener('click', () => {
    authMethod = 'phone';
    tabPhone.classList.add('active');
    tabEmail.classList.remove('active');
    document.getElementById('reg-email-fields').style.display = 'none';
    document.getElementById('reg-phone-fields').style.display = 'block';
  });

  // Google Sign Up
  document.getElementById('btn-google-signup').addEventListener('click', async () => {
    if (!sb) return showToast('Configure Supabase in js/config.js first.', 'error');
    const redirectTo = window.location.origin + window.location.pathname + '?complete=1';
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
    if (error) showToast(error.message, 'error');
  });

  // Step 1 -> Step 2
  document.getElementById('btn-step1-next').addEventListener('click', () => {
    if (authMethod === 'phone') {
      return showToast('Phone SMS registration requires an SMS provider in Supabase. Please use Email or Google for free registration.', 'warning', 5000);
    }
    const email = document.getElementById('reg-email').value.trim();
    const pass = document.getElementById('reg-password').value;
    if (!email || !email.includes('@')) {
      return showToast('Please enter a valid email address.', 'warning');
    }
    if (pass.length < 6) {
      return showToast('Password must be at least 6 characters long.', 'warning');
    }
    goToStep(2);
  });

  // Step 2 Back & Next (Strict 18+ Validation)
  document.getElementById('btn-step2-back').addEventListener('click', () => {
    if (oauthCompleteMode) return (window.location.href = './login.html');
    goToStep(1);
  });

  document.getElementById('btn-step2-next').addEventListener('click', () => {
    const name = document.getElementById('reg-name').value.trim();
    const gender = document.getElementById('reg-gender').value;
    const city = document.getElementById('reg-city').value.trim();
    const dobResult = validateDob();

    if (name.length < 2) return showToast('Please enter your full name.', 'warning');
    if (!gender) return showToast('Please select your gender.', 'warning');
    if (!dobResult.valid) return showToast(dobResult.message, 'error');
    if (city.length < 2) return showToast('Please enter your city or town.', 'warning');

    goToStep(3);
  });

  // Optional GPS Detection
  document.getElementById('btn-detect-gps').addEventListener('click', () => {
    const statusEl = document.getElementById('gps-status');
    if (!navigator.geolocation) {
      return showToast('Geolocation is not supported on this browser.', 'warning');
    }
    statusEl.textContent = 'Requesting location permission...';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        detectedCoords = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude
        };
        statusEl.textContent = '✓ Approximate location added privately.';
        statusEl.style.color = 'var(--success)';
        showToast('Location saved privately for nearby discovery!', 'success');
      },
      () => {
        statusEl.textContent = 'Location permission skipped. You can still discover by city & country.';
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  });

  // Gender Preferences Chips
  document.querySelectorAll('#gender-pref-chips .choice-chip').forEach((chip) => {
    chip.addEventListener('click', () => chip.classList.toggle('selected'));
  });

  // Step 3 Back & Next
  document.getElementById('btn-step3-back').addEventListener('click', () => goToStep(2));
  document.getElementById('btn-step3-next').addEventListener('click', () => {
    const prefs = getSelectedGenderPrefs();
    if (prefs.length === 0) return showToast('Select at least one gender preference.', 'warning');
    if (selectedInterestIds.size === 0) return showToast('Select at least one interest.', 'warning');
    goToStep(4);
  });

  // Step 4 Back & Gallery Photos
  document.getElementById('btn-step4-back').addEventListener('click', () => goToStep(3));

  const fileInput = document.getElementById('gallery-file-input');
  document.getElementById('btn-pick-photos').addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    for (const file of files) {
      if (selectedPhotos.length >= cfg.MAX_PHOTOS) {
        showToast(`Maximum ${cfg.MAX_PHOTOS} photos allowed.`, 'warning');
        break;
      }
      if (!file.type.startsWith('image/')) continue;
      const compressed = await compressImage(file, 1200, 0.82);
      const previewUrl = URL.createObjectURL(compressed);
      selectedPhotos.push({
        file: compressed,
        previewUrl,
        isPrimary: selectedPhotos.length === 0
      });
    }
    fileInput.value = '';
    renderPhotoGrid();
  });

  // Complete Registration Submission
  document.getElementById('btn-finish-signup').addEventListener('click', async () => {
    if (!sb) return showToast('Configure Supabase in js/config.js first.', 'error');
    if (selectedPhotos.length === 0) {
      return showToast('Please upload at least 1 profile photo from your gallery.', 'warning');
    }
    if (!document.getElementById('reg-terms-check').checked) {
      return showToast('Please confirm you are 18+ and accept the Terms & Privacy Policy.', 'warning');
    }

    const dobResult = validateDob();
    if (!dobResult.valid) return showToast(dobResult.message, 'error');

    const btn = document.getElementById('btn-finish-signup');
    setButtonLoading(btn, true, 'Creating Profile...');

    try {
      let user = existingUser;

      // 1. Create Supabase Auth account if not already authenticated via Google
      if (!user) {
        const email = document.getElementById('reg-email').value.trim();
        const password = document.getElementById('reg-password').value;

        const { data: signUpData, error: signUpErr } = await sb.auth.signUp({ email, password });
        if (signUpErr) throw signUpErr;

        if (!signUpData.session) {
          // Email confirmation is ON in Supabase; save draft so user finishes smoothly after confirming
          saveDraftToLocalStorage();
          showToast('Account created! Please check your email and click the confirmation link, then log in to finish uploading your photos.', 'info', 7000);
          setTimeout(() => { window.location.href = './login.html'; }, 3500);
          return;
        }
        user = signUpData.user;
      }

      // 2. Upload up to 6 photos to Supabase Storage ('avatars' bucket)
      setButtonLoading(btn, true, 'Uploading Photos...');
      const uploadedPhotoRows = [];
      let primaryUrl = '';

      for (let i = 0; i < selectedPhotos.length; i++) {
        const item = selectedPhotos[i];
        const storagePath = `${user.id}/${Date.now()}_${i}.jpg`;
        const { error: upErr } = await sb.storage
          .from('avatars')
          .upload(storagePath, item.file, { contentType: 'image/jpeg', upsert: false });

        if (upErr) throw upErr;

        const { data: pubData } = sb.storage.from('avatars').getPublicUrl(storagePath);
        const publicUrl = pubData.publicUrl;
        if (item.isPrimary) primaryUrl = publicUrl;

        uploadedPhotoRows.push({
          user_id: user.id,
          photo_url: publicUrl,
          storage_path: storagePath,
          is_primary: item.isPrimary,
          sort_order: i
        });
      }

      if (!primaryUrl && uploadedPhotoRows.length > 0) {
        primaryUrl = uploadedPhotoRows[0].photo_url;
        uploadedPhotoRows[0].is_primary = true;
      }

      // 3. Insert Profile row
      setButtonLoading(btn, true, 'Saving Profile...');
      const countryName = document.getElementById('reg-country').value;
      const countryObj = cfg.COUNTRIES.find((c) => c.name === countryName) || { continent: 'Africa' };
      const generatedRefCode = 'MTZ' + user.id.replace(/-/g, '').substring(0, 5).toUpperCase();

      const { error: profErr } = await sb.from('profiles').insert({
        user_id: user.id,
        full_name: document.getElementById('reg-name').value.trim(),
        gender: document.getElementById('reg-gender').value,
        date_of_birth: dobResult.isoDate,
        bio: document.getElementById('reg-bio').value.trim(),
        dating_intentions: document.getElementById('reg-intentions').value,
        gender_preferences: getSelectedGenderPrefs(),
        location_city: document.getElementById('reg-city').value.trim(),
        country: countryName,
        continent: countryObj.continent,
        primary_photo_url: primaryUrl,
        referral_code: generatedRefCode
      });

      if (profErr) throw profErr;

      // 4. Insert user_photos, user_interests, optional location, and referral code
      if (uploadedPhotoRows.length > 0) {
        await sb.from('user_photos').insert(uploadedPhotoRows);
      }

      const interestRows = Array.from(selectedInterestIds).map((id) => ({
        user_id: user.id,
        interest_id: Number(id)
      }));
      if (interestRows.length > 0) {
        await sb.from('user_interests').insert(interestRows);
      }

      if (detectedCoords) {
        await sb.from('user_locations').upsert({
          user_id: user.id,
          latitude: detectedCoords.latitude,
          longitude: detectedCoords.longitude
        });
      }

      const refInput = document.getElementById('reg-referral').value.trim();
      if (refInput) {
        await sb.rpc('apply_referral_code', { ref_code: refInput });
        localStorage.removeItem('meetza_ref_code');
      }

      localStorage.removeItem('meetza_signup_draft');
      showToast('Welcome to MEETZA! Your profile is ready.', 'success');
      window.location.href = './home.html';
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Registration failed. Please try again.', 'error', 5000);
      setButtonLoading(btn, false);
    }
  });

  // Helper Functions
  function goToStep(step) {
    currentStep = step;
    document.querySelectorAll('.signup-step').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.step) === step);
    });
    document.querySelectorAll('#step-progress .step-bar').forEach((bar, idx) => {
      bar.classList.toggle('active', idx < step);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function populateDobSelectors() {
    const daySel = document.getElementById('dob-day');
    const monthSel = document.getElementById('dob-month');
    const yearSel = document.getElementById('dob-year');

    for (let d = 1; d <= 31; d++) {
      daySel.add(new Option(String(d).padStart(2, '0'), d));
    }

    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    months.forEach((m, i) => monthSel.add(new Option(m, i + 1)));

    const currentYear = new Date().getFullYear();
    for (let y = currentYear - 18; y >= 1935; y--) {
      yearSel.add(new Option(y, y));
    }

    // Add younger years up to currentYear - 10 so if someone tries underage, validator explicitly blocks them
    for (let y = currentYear - 10; y > currentYear - 18; y--) {
      yearSel.insertBefore(new Option(y, y), yearSel.options[1]);
    }

    [daySel, monthSel, yearSel].forEach((sel) => sel.addEventListener('change', validateDob));
  }

  function validateDob() {
    const d = Number(document.getElementById('dob-day').value);
    const m = Number(document.getElementById('dob-month').value);
    const y = Number(document.getElementById('dob-year').value);
    const feedback = document.getElementById('age-feedback');

    if (!d || !m || !y) {
      feedback.textContent = 'Select Day, Month, and Year. Strictly 18+ only.';
      feedback.style.color = 'var(--text-secondary)';
      return { valid: false, message: 'Please complete your Date of Birth.' };
    }

    // Verify real calendar date (prevents Feb 30, Apr 31, etc.)
    const dateObj = new Date(y, m - 1, d);
    if (dateObj.getFullYear() !== y || dateObj.getMonth() !== m - 1 || dateObj.getDate() !== d) {
      feedback.textContent = '✕ Invalid calendar date. Check the day for that month.';
      feedback.style.color = 'var(--danger)';
      return { valid: false, message: 'Please select a valid calendar date.' };
    }

    const today = new Date();
    let age = today.getFullYear() - y;
    const monthDiff = today.getMonth() + 1 - m;
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < d)) {
      age--;
    }

    if (age < cfg.MIN_AGE) {
      feedback.textContent = `✕ You are ${age} years old. MEETZA is strictly for users aged 18+.`;
      feedback.style.color = 'var(--danger)';
      return { valid: false, message: 'Underage users (under 18) cannot create an account on MEETZA.' };
    }

    feedback.textContent = `✓ Age verified: ${age} years old.`;
    feedback.style.color = 'var(--success)';
    const isoDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return { valid: true, age, isoDate };
  }

  function populateCountries() {
    const sel = document.getElementById('reg-country');
    cfg.COUNTRIES.forEach((c) => {
      sel.add(new Option(c.name, c.name));
    });
    sel.value = 'Uganda';
  }

  async function loadInterests() {
    if (sb) {
      const { data } = await sb.from('interests').select('*').order('id');
      if (data && data.length > 0) dbInterests = data;
    }
    if (dbInterests.length === 0) dbInterests = FALLBACK_INTERESTS;

    const container = document.getElementById('interests-chips');
    container.innerHTML = '';
    dbInterests.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-chip';
      btn.textContent = `${item.icon || '✨'} ${item.name}`;
      btn.addEventListener('click', () => {
        if (selectedInterestIds.has(item.id)) {
          selectedInterestIds.delete(item.id);
          btn.classList.remove('selected');
        } else {
          selectedInterestIds.add(item.id);
          btn.classList.add('selected');
        }
      });
      container.appendChild(btn);
    });
  }

  function getSelectedGenderPrefs() {
    return Array.from(document.querySelectorAll('#gender-pref-chips .choice-chip.selected'))
      .map((el) => el.dataset.val);
  }

  function renderPhotoGrid() {
    const grid = document.getElementById('photo-upload-grid');
    grid.innerHTML = '';

    for (let i = 0; i < cfg.MAX_PHOTOS; i++) {
      const slot = document.createElement('div');
      slot.className = 'photo-slot';
      const photo = selectedPhotos[i];

      if (photo) {
        slot.innerHTML = `
          <img src="${photo.previewUrl}" alt="Photo ${i + 1}" />
          ${photo.isPrimary ? '<span class="primary-tag">Primary</span>' : ''}
          <button type="button" class="remove-photo-btn" title="Remove photo">✕</button>
        `;
        slot.addEventListener('click', (e) => {
          if (e.target.classList.contains('remove-photo-btn')) {
            selectedPhotos.splice(i, 1);
            if (selectedPhotos.length > 0 && !selectedPhotos.some((p) => p.isPrimary)) {
              selectedPhotos[0].isPrimary = true;
            }
            renderPhotoGrid();
          } else {
            selectedPhotos.forEach((p, idx) => (p.isPrimary = idx === i));
            renderPhotoGrid();
            showToast('Primary photo updated!', 'info', 1800);
          }
        });
      } else {
        slot.innerHTML = `<span style="font-size:1.5rem;opacity:0.65;">+</span><span style="font-size:0.7rem;color:var(--text-muted);">${i === 0 ? 'Primary' : 'Photo ' + (i + 1)}</span>`;
        slot.addEventListener('click', () => document.getElementById('gallery-file-input').click());
      }
      grid.appendChild(slot);
    }
  }

  function saveDraftToLocalStorage() {
    const draft = {
      name: document.getElementById('reg-name').value,
      gender: document.getElementById('reg-gender').value,
      day: document.getElementById('dob-day').value,
      month: document.getElementById('dob-month').value,
      year: document.getElementById('dob-year').value,
      country: document.getElementById('reg-country').value,
      city: document.getElementById('reg-city').value,
      intentions: document.getElementById('reg-intentions').value,
      bio: document.getElementById('reg-bio').value
    };
    localStorage.setItem('meetza_signup_draft', JSON.stringify(draft));
  }

  function restoreSavedDraft() {
    try {
      const raw = localStorage.getItem('meetza_signup_draft');
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d.name) document.getElementById('reg-name').value = d.name;
      if (d.gender) document.getElementById('reg-gender').value = d.gender;
      if (d.day) document.getElementById('dob-day').value = d.day;
      if (d.month) document.getElementById('dob-month').value = d.month;
      if (d.year) document.getElementById('dob-year').value = d.year;
      if (d.country) document.getElementById('reg-country').value = d.country;
      if (d.city) document.getElementById('reg-city').value = d.city;
      if (d.intentions) document.getElementById('reg-intentions').value = d.intentions;
      if (d.bio) document.getElementById('reg-bio').value = d.bio;
      validateDob();
    } catch (_) {}
  }
});