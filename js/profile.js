// ============================================================================
// MEETZA PROFILE MANAGER, PHOTO VERIFICATION & PRIVACY CONTROLS
// FILE: js/profile.js
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  const { requireAuth, showToast, setButtonLoading, escapeHtml, calculateAge, compressImage, avatarUrl, toggleTheme } = window.Meetza;
  const cfg = window.MEETZA_CONFIG;
  const auth = await requireAuth({ requireProfile: true });
  if (!auth) return;

  const { sb, user, profile: myProfile } = auth;

  document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
    const nextTheme = toggleTheme();
    sb.from('user_settings').update({ theme: nextTheme }).eq('user_id', user.id).then(() => {});
  });

  let myPhotos = [];
  let myInterestIds = new Set();

  // Populate summary header
  const age = calculateAge(myProfile.date_of_birth);
  document.getElementById('my-avatar-preview').src = avatarUrl(myProfile.primary_photo_url);
  document.getElementById('my-name-heading').innerHTML = `${escapeHtml(myProfile.full_name)}${age ? ', ' + age : ''} ${myProfile.is_verified ? '<span class="verified-badge">✓</span>' : ''}`;
  document.getElementById('my-sub-heading').textContent = `${myProfile.location_city}, ${myProfile.country} • ${myProfile.dating_intentions}`;

  updateVerificationUI(myProfile.verification_status, myProfile.is_verified);

  // Check if user is an authorized Admin (only shows link if present in admin_roles)
  const { data: adminRow } = await sb.from('admin_roles').select('role').eq('user_id', user.id).maybeSingle();
  if (adminRow) {
    document.getElementById('admin-link-wrap').style.display = 'block';
  }

  // Populate Edit Form fields
  const countrySel = document.getElementById('edit-country');
  cfg.COUNTRIES.forEach((c) => countrySel.add(new Option(c.name, c.name)));
  document.getElementById('edit-name').value = myProfile.full_name || '';
  countrySel.value = myProfile.country || 'Uganda';
  document.getElementById('edit-city').value = myProfile.location_city || '';
  document.getElementById('edit-intentions').value = myProfile.dating_intentions || 'Dating';
  document.getElementById('edit-bio').value = myProfile.bio || '';

  const prefs = new Set(myProfile.gender_preferences || []);
  document.querySelectorAll('#edit-gender-prefs .choice-chip').forEach((chip) => {
    if (prefs.has(chip.dataset.val)) chip.classList.add('selected');
    chip.addEventListener('click', () => chip.classList.toggle('selected'));
  });

  await Promise.all([loadMyPhotos(), loadInterests(), loadPrivacySettings(), loadBlockedUsers()]);

  // Gallery Photo Upload
  const photoInput = document.getElementById('profile-photo-input');
  document.getElementById('btn-add-gallery-photo').addEventListener('click', () => {
    if (myPhotos.length >= cfg.MAX_PHOTOS) {
      return showToast(`Maximum ${cfg.MAX_PHOTOS} photos allowed. Remove one first.`, 'warning');
    }
    photoInput.click();
  });

  photoInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    photoInput.value = '';
    const btn = document.getElementById('btn-add-gallery-photo');
    setButtonLoading(btn, true, 'Uploading...');
    try {
      const compressed = await compressImage(file, 1200, 0.82);
      const path = `${user.id}/${Date.now()}.jpg`;
      const { error: upErr } = await sb.storage.from('avatars').upload(path, compressed, { contentType: 'image/jpeg' });
      if (upErr) throw upErr;

      const { data: pubData } = sb.storage.from('avatars').getPublicUrl(path);
      const isFirst = myPhotos.length === 0;

      await sb.from('user_photos').insert({
        user_id: user.id,
        photo_url: pubData.publicUrl,
        storage_path: path,
        is_primary: isFirst,
        sort_order: myPhotos.length
      });

      if (isFirst) {
        await sb.from('profiles').update({ primary_photo_url: pubData.publicUrl }).eq('user_id', user.id);
        document.getElementById('my-avatar-preview').src = pubData.publicUrl;
      }
      showToast('Photo uploaded!', 'success');
      await loadMyPhotos();
    } catch (err) {
      showToast(err.message || 'Upload failed.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Photo Verification Selfie Upload
  const verifyInput = document.getElementById('verify-selfie-input');
  document.getElementById('btn-submit-verification').addEventListener('click', () => verifyInput.click());
  verifyInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    verifyInput.value = '';
    const btn = document.getElementById('btn-submit-verification');
    setButtonLoading(btn, true, 'Submitting Selfie...');
    try {
      const compressed = await compressImage(file, 1000, 0.8);
      const path = `${user.id}/verify_${Date.now()}.jpg`;
      const { error: upErr } = await sb.storage.from('verifications').upload(path, compressed, { contentType: 'image/jpeg' });
      if (upErr) throw upErr;

      await sb.from('profiles').update({
        verification_status: 'pending',
        verification_photo_path: path
      }).eq('user_id', user.id);

      updateVerificationUI('pending', false);
      showToast('Verification selfie submitted for admin review!', 'success');
    } catch (err) {
      showToast(err.message || 'Verification upload failed.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Save Profile Changes
  document.getElementById('edit-profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btn-save-profile');
    const selectedPrefs = Array.from(document.querySelectorAll('#edit-gender-prefs .choice-chip.selected')).map((el) => el.dataset.val);
    if (selectedPrefs.length === 0) return showToast('Select at least one gender preference.', 'warning');

    setButtonLoading(btn, true, 'Saving...');
    try {
      const countryName = countrySel.value;
      const countryObj = cfg.COUNTRIES.find((c) => c.name === countryName) || { continent: 'Africa' };

      const { error } = await sb.from('profiles').update({
        full_name: document.getElementById('edit-name').value.trim(),
        country: countryName,
        continent: countryObj.continent,
        location_city: document.getElementById('edit-city').value.trim(),
        dating_intentions: document.getElementById('edit-intentions').value,
        gender_preferences: selectedPrefs,
        bio: document.getElementById('edit-bio').value.trim()
      }).eq('user_id', user.id);

      if (error) throw error;

      // Update interests
      await sb.from('user_interests').delete().eq('user_id', user.id);
      const rows = Array.from(myInterestIds).map((id) => ({ user_id: user.id, interest_id: Number(id) }));
      if (rows.length > 0) await sb.from('user_interests').insert(rows);

      showToast('Profile saved successfully!', 'success');
    } catch (err) {
      showToast(err.message || 'Save failed.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Save Privacy Settings
  document.getElementById('btn-save-privacy').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setButtonLoading(btn, true, 'Saving...');
    const { error } = await sb.from('user_settings').upsert({
      user_id: user.id,
      show_online_status: document.getElementById('set-online').checked,
      show_last_seen: document.getElementById('set-last-seen').checked,
      show_distance: document.getElementById('set-distance').checked,
      show_age: document.getElementById('set-age').checked,
      discoverable: document.getElementById('set-discoverable').checked
    });
    if (error) showToast(error.message, 'error');
    else showToast('Privacy settings updated!', 'success');
    setButtonLoading(btn, false);
  });

  // Logout
  document.getElementById('btn-logout').addEventListener('click', async () => {
    await sb.from('profiles').update({ is_online: false, last_seen: new Date().toISOString() }).eq('user_id', user.id);
    await sb.auth.signOut();
    window.location.href = './login.html';
  });

  // Account Deletion
  document.getElementById('btn-delete-account').addEventListener('click', async () => {
    const confirmText = prompt('Type DELETE to permanently remove your Meetza profile, photos, chats, and data:');
    if (confirmText !== 'DELETE') return;
    try {
      const paths = myPhotos.map((p) => p.storage_path).filter(Boolean);
      if (paths.length > 0) await sb.storage.from('avatars').remove(paths);
      await sb.from('profiles').delete().eq('user_id', user.id);
      await sb.auth.signOut();
      alert('Your Meetza profile and data have been removed.');
      window.location.href = './index.html';
    } catch (err) {
      showToast(err.message || 'Could not delete account.', 'error');
    }
  });

  // Helper Loaders
  async function loadMyPhotos() {
    const { data } = await sb.from('user_photos').select('*').eq('user_id', user.id).order('sort_order');
    myPhotos = data || [];
    const grid = document.getElementById('my-photos-grid');
    grid.innerHTML = '';

    for (let i = 0; i < cfg.MAX_PHOTOS; i++) {
      const slot = document.createElement('div');
      slot.className = 'photo-slot';
      const photo = myPhotos[i];
      if (photo) {
        slot.innerHTML = `
          <img src="${escapeHtml(photo.photo_url)}" alt="Photo" />
          ${photo.is_primary ? '<span class="primary-tag">Primary</span>' : ''}
          <button type="button" class="remove-photo-btn">✕</button>
        `;
        slot.addEventListener('click', async (ev) => {
          if (ev.target.classList.contains('remove-photo-btn')) {
            if (myPhotos.length <= 1) return showToast('Keep at least 1 profile photo.', 'warning');
            await sb.from('user_photos').delete().eq('id', photo.id);
            if (photo.storage_path) await sb.storage.from('avatars').remove([photo.storage_path]);
            await loadMyPhotos();
            if (photo.is_primary && myPhotos.length > 0) {
              await setPrimaryPhoto(myPhotos[0]);
            }
          } else {
            await setPrimaryPhoto(photo);
          }
        });
      } else {
        slot.innerHTML = `<span style="font-size:1.4rem; opacity:0.5;">+</span>`;
        slot.addEventListener('click', () => document.getElementById('btn-add-gallery-photo').click());
      }
      grid.appendChild(slot);
    }
  }

  async function setPrimaryPhoto(photo) {
    await sb.from('user_photos').update({ is_primary: false }).eq('user_id', user.id);
    await sb.from('user_photos').update({ is_primary: true }).eq('id', photo.id);
    await sb.from('profiles').update({ primary_photo_url: photo.photo_url }).eq('user_id', user.id);
    document.getElementById('my-avatar-preview').src = photo.photo_url;
    showToast('Primary photo updated!', 'success');
    await loadMyPhotos();
  }

  async function loadInterests() {
    const [{ data: allInts }, { data: mine }] = await Promise.all([
      sb.from('interests').select('*').order('id'),
      sb.from('user_interests').select('interest_id').eq('user_id', user.id)
    ]);
    myInterestIds = new Set((mine || []).map((r) => r.interest_id));
    const box = document.getElementById('edit-interests-chips');
    box.innerHTML = '';
    (allInts || []).forEach((item) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `choice-chip ${myInterestIds.has(item.id) ? 'selected' : ''}`;
      chip.textContent = `${item.icon || '✨'} ${item.name}`;
      chip.addEventListener('click', () => {
        if (myInterestIds.has(item.id)) {
          myInterestIds.delete(item.id);
          chip.classList.remove('selected');
        } else {
          myInterestIds.add(item.id);
          chip.classList.add('selected');
        }
      });
      box.appendChild(chip);
    });
  }

  async function loadPrivacySettings() {
    const { data } = await sb.from('user_settings').select('*').eq('user_id', user.id).maybeSingle();
    if (!data) return;
    document.getElementById('set-online').checked = data.show_online_status;
    document.getElementById('set-last-seen').checked = data.show_last_seen;
    document.getElementById('set-distance').checked = data.show_distance;
    document.getElementById('set-age').checked = data.show_age;
    document.getElementById('set-discoverable').checked = data.discoverable;
  }

  async function loadBlockedUsers() {
    const box = document.getElementById('blocked-users-list');
    const { data: blocks } = await sb.from('blocked_users').select('id, blocked_id').eq('blocker_id', user.id);
    if (!blocks || blocks.length === 0) {
      box.textContent = 'You have not blocked anyone.';
      return;
    }
    const ids = blocks.map((b) => b.blocked_id);
    const { data: profs } = await sb.from('profiles').select('user_id, full_name').in('user_id', ids);
    const pMap = new Map((profs || []).map((p) => [p.user_id, p.full_name]));

    box.innerHTML = blocks.map((b) => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid var(--border-color);">
        <span>${escapeHtml(pMap.get(b.blocked_id) || 'Blocked User')}</span>
        <button type="button" class="btn btn-secondary btn-sm" data-unblock="${b.id}">Unblock</button>
      </div>
    `).join('');

    box.querySelectorAll('[data-unblock]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await sb.from('blocked_users').delete().eq('id', btn.dataset.unblock);
        showToast('User unblocked.', 'info');
        await loadBlockedUsers();
      });
    });
  }

  function updateVerificationUI(status, isVerified) {
    const pill = document.getElementById('verification-status-pill');
    const btn = document.getElementById('btn-submit-verification');
    if (isVerified || status === 'verified') {
      pill.textContent = '✓ Photo Verified';
      pill.style.color = 'var(--success)';
      btn.style.display = 'none';
      document.getElementById('verify-desc').textContent = 'Your profile is verified with an authentic selfie badge!';
    } else if (status === 'pending') {
      pill.textContent = '⏳ Verification Under Review';
      btn.textContent = '↻ Replace Verification Selfie';
    } else if (status === 'rejected') {
      pill.textContent = '✕ Verification Rejected (Retry)';
      pill.style.color = 'var(--danger)';
    } else {
      pill.textContent = 'Unverified Profile';
    }
  }
});