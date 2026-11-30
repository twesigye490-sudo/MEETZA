// ============================================================================
// MEETZA SECTION 2: REALTIME MESSAGING, VOICE NOTES, PIN LOCK & WEBRTC CALLS
// FILE: js/chats.js
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  const { requireAuth, showToast, setButtonLoading, escapeHtml, timeAgo, formatTime, compressImage, avatarUrl, toggleTheme, refreshNavBadges } = window.Meetza;
  const auth = await requireAuth({ requireProfile: true });
  if (!auth) return;

  const { sb, user } = auth;
  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);

  let currentFilterTab = 'all';
  let conversationsData = [];
  let pendingRequestsData = [];
  let activeConv = null;
  let activeMessages = [];
  let replyToMessage = null;
  let selectedMessage = null;
  let messageSubscription = null;
  let mediaRecorder = null;
  let audioChunks = [];
  let isRecording = false;
  let pinActionMode = null; // 'unlock' | 'set' | 'remove'
  let pinTargetConv = null;

  // WebRTC Call State
  let peerConn = null;
  let localStream = null;
  let callChannel = null;
  let isMuted = false;

  await loadConversationsAndRequests();

  // Check if navigated from Home or Updates with ?conv=UUID
  const urlConvId = new URLSearchParams(window.location.search).get('conv');
  if (urlConvId) {
    const found = conversationsData.find((c) => c.id === urlConvId);
    if (found) attemptOpenConversation(found);
  }

  // Search & Filter Tabs
  document.getElementById('chat-search-input').addEventListener('input', renderChatList);
  document.querySelectorAll('[data-chat-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-chat-tab]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilterTab = btn.dataset.chatTab;
      renderChatList();
    });
  });

  // Room Header & Composer Events
  document.getElementById('btn-close-room').addEventListener('click', closeChatRoom);
  document.getElementById('btn-send-msg').addEventListener('click', sendTextMessage);
  document.getElementById('chat-msg-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendTextMessage();
    }
  });
  document.getElementById('btn-cancel-reply').addEventListener('click', clearReply);

  // Media Attachment Upload (Photo / Video)
  const mediaInput = document.getElementById('chat-media-input');
  document.getElementById('btn-attach-media').addEventListener('click', () => mediaInput.click());
  mediaInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeConv) return;
    mediaInput.value = '';
    await sendMediaAttachment(file);
  });

  // Voice Note Recorder
  document.getElementById('btn-record-voice').addEventListener('click', toggleVoiceRecording);

  // Message Action Modal Events
  const msgActionModal = document.getElementById('msg-action-modal');
  document.getElementById('close-msg-action').addEventListener('click', () => msgActionModal.classList.remove('open'));
  document.querySelectorAll('#reaction-picker [data-emoji]').forEach((btn) => {
    btn.addEventListener('click', () => reactToSelectedMessage(btn.dataset.emoji));
  });
  document.getElementById('act-reply').addEventListener('click', () => {
    if (!selectedMessage) return;
    replyToMessage = selectedMessage;
    document.getElementById('reply-preview-text').textContent = selectedMessage.content || `[${selectedMessage.message_type}]`;
    document.getElementById('reply-preview-bar').classList.add('open');
    msgActionModal.classList.remove('open');
    document.getElementById('chat-msg-input').focus();
  });
  document.getElementById('act-edit').addEventListener('click', editSelectedMessage);
  document.getElementById('act-delete').addEventListener('click', deleteSelectedMessage);

  // Room Options Modal
  const roomOptionsModal = document.getElementById('room-options-modal');
  document.getElementById('btn-room-menu').addEventListener('click', () => roomOptionsModal.classList.add('open'));
  document.getElementById('close-room-options').addEventListener('click', () => roomOptionsModal.classList.remove('open'));
  document.getElementById('room-user-header').addEventListener('click', () => {
    if (activeConv) window.location.href = `./home.html?view=${encodeURIComponent(activeConv.peer.user_id)}`;
  });
  document.getElementById('opt-view-profile').addEventListener('click', () => {
    if (activeConv) window.location.href = `./home.html?view=${encodeURIComponent(activeConv.peer.user_id)}`;
  });
  document.getElementById('opt-toggle-fav').addEventListener('click', toggleFavouriteConv);
  document.getElementById('opt-toggle-pin').addEventListener('click', setupOrRemovePin);
  document.getElementById('opt-block-user').addEventListener('click', blockActivePeer);
  document.getElementById('opt-report-user').addEventListener('click', reportActivePeer);

  // PIN Modal
  document.getElementById('close-pin-modal').addEventListener('click', () => {
    document.getElementById('pin-modal').classList.remove('open');
  });
  document.getElementById('btn-confirm-pin').addEventListener('click', handlePinSubmit);

  // Calling Buttons
  document.getElementById('btn-voice-call').addEventListener('click', () => startCall(false));
  document.getElementById('btn-video-call').addEventListener('click', () => startCall(true));
  document.getElementById('btn-call-end').addEventListener('click', endCall);
  document.getElementById('btn-call-mute').addEventListener('click', () => {
    isMuted = !isMuted;
    if (localStream) localStream.getAudioTracks().forEach((t) => (t.enabled = !isMuted));
    document.getElementById('btn-call-mute').textContent = isMuted ? '🔇' : '🎙️';
  });

  // Realtime listener for incoming chat list updates
  sb.channel('user-chat-list-' + user.id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => loadConversationsAndRequests())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_requests', filter: `receiver_id=eq.${user.id}` }, () => loadConversationsAndRequests())
    .subscribe();

  // --------------------------------------------------------------------------
  // LOAD CONVERSATIONS & CHAT REQUESTS
  // --------------------------------------------------------------------------
  async function loadConversationsAndRequests() {
    try {
      const [{ data: convs, error }, { data: memberships }, { data: reqs }] = await Promise.all([
        sb.from('conversations').select('*').or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`).order('last_message_at', { ascending: false }),
        sb.from('conversation_members').select('*').eq('user_id', user.id),
        sb.from('chat_requests').select('*').eq('receiver_id', user.id).eq('status', 'pending').order('created_at', { ascending: false })
      ]);

      if (error) throw error;

      const memberMap = new Map((memberships || []).map((m) => [m.conversation_id, m]));
      const peerIds = [
        ...(convs || []).map((c) => (c.user1_id === user.id ? c.user2_id : c.user1_id)),
        ...(reqs || []).map((r) => r.sender_id)
      ];

      let profileMap = new Map();
      let settingsMap = new Map();
      if (peerIds.length > 0) {
        const [{ data: profs }, { data: settings }] = await Promise.all([
          sb.from('profiles').select('user_id, full_name, primary_photo_url, is_verified, is_online, last_seen').in('user_id', peerIds),
          sb.from('user_settings').select('user_id, show_online_status, show_last_seen').in('user_id', peerIds)
        ]);
        (profs || []).forEach((p) => profileMap.set(p.user_id, p));
        (settings || []).forEach((s) => settingsMap.set(s.user_id, s));
      }

      conversationsData = (convs || []).map((c) => {
        const peerId = c.user1_id === user.id ? c.user2_id : c.user1_id;
        const rawPeer = profileMap.get(peerId) || { user_id: peerId, full_name: 'Meetza User' };
        const peerSet = settingsMap.get(peerId) || { show_online_status: true, show_last_seen: true };
        return {
          ...c,
          member: memberMap.get(c.id) || { unread_count: 0, is_favourite: false, is_locked: false },
          peer: {
            ...rawPeer,
            is_online: peerSet.show_online_status ? rawPeer.is_online : false,
            last_seen: peerSet.show_last_seen ? rawPeer.last_seen : null
          }
        };
      });

      pendingRequestsData = (reqs || []).map((r) => ({
        ...r,
        sender: profileMap.get(r.sender_id) || { user_id: r.sender_id, full_name: 'Meetza User' }
      }));

      const reqLabel = document.getElementById('req-count-label');
      reqLabel.textContent = pendingRequestsData.length > 0 ? `(${pendingRequestsData.length})` : '';

      renderChatList();
      refreshNavBadges(sb, user.id);
    } catch (err) {
      console.error(err);
      showToast('Could not load conversations.', 'error');
    }
  }

  function renderChatList() {
    const container = document.getElementById('chat-list-container');
    const query = document.getElementById('chat-search-input').value.trim().toLowerCase();

    if (currentFilterTab === 'requests') {
      if (pendingRequestsData.length === 0) {
        container.innerHTML = `<div class="empty-state"><div class="empty-icon">💌</div><p>No pending chat requests right now.</p></div>`;
        return;
      }
      container.innerHTML = '';
      pendingRequestsData.forEach((req) => {
        const row = document.createElement('div');
        row.className = 'card';
        row.style.margin = '10px 14px';
        row.innerHTML = `
          <div style="display:flex; align-items:center; gap:12px; margin-bottom:10px;">
            <img src="${escapeHtml(avatarUrl(req.sender.primary_photo_url))}" style="width:48px;height:48px;border-radius:50%;object-fit:cover;" alt="" />
            <div>
              <strong>${escapeHtml(req.sender.full_name)}</strong>
              <div style="font-size:0.76rem; color:var(--text-muted);">${escapeHtml(timeAgo(req.created_at))}</div>
            </div>
          </div>
          <p style="font-size:0.88rem; color:var(--text-secondary); margin-bottom:12px;">"${escapeHtml(req.initial_message)}"</p>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <button type="button" class="btn btn-primary btn-sm" data-accept="${req.id}">✓ Accept</button>
            <button type="button" class="btn btn-secondary btn-sm" data-decline="${req.id}">✕ Decline</button>
          </div>
        `;
        row.querySelector('[data-accept]').addEventListener('click', () => respondToChatRequest(req, 'accepted'));
        row.querySelector('[data-decline]').addEventListener('click', () => respondToChatRequest(req, 'declined'));
        container.appendChild(row);
      });
      return;
    }

    let list = conversationsData.filter((c) => {
      if (query && !c.peer.full_name.toLowerCase().includes(query)) return false;
      if (currentFilterTab === 'unread' && (c.member.unread_count || 0) === 0) return false;
      if (currentFilterTab === 'favourites' && !c.member.is_favourite) return false;
      return true;
    });

    if (list.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">💬</div>
          <h3>No conversations yet</h3>
          <p style="margin-top:6px;">Discover people on Home and send a like or chat request!</p>
        </div>
      `;
      return;
    }

    container.innerHTML = '';
    list.forEach((conv) => {
      const row = document.createElement('div');
      row.className = 'chat-row';
      const unread = conv.member.unread_count || 0;
      row.innerHTML = `
        <div class="chat-avatar-wrap">
          <img src="${escapeHtml(avatarUrl(conv.peer.primary_photo_url))}" alt="" />
          ${conv.peer.is_online ? '<span class="online-dot"></span>' : ''}
        </div>
        <div class="chat-row-body">
          <div class="chat-row-top">
            <div class="chat-name">
              <span>${escapeHtml(conv.peer.full_name)}</span>
              ${conv.peer.is_verified ? '<span class="verified-badge">✓</span>' : ''}
              ${conv.member.is_favourite ? '<span style="color:var(--gold);">★</span>' : ''}
              ${conv.member.is_locked ? '<span>🔒</span>' : ''}
            </div>
            <span class="chat-time">${escapeHtml(timeAgo(conv.last_message_at))}</span>
          </div>
          <div class="chat-row-bottom">
            <span class="chat-preview">${conv.member.is_locked ? '🔒 Locked conversation' : escapeHtml(conv.last_message_preview || 'Say hello!')}</span>
            ${unread > 0 ? `<span class="unread-pill">${unread}</span>` : ''}
          </div>
        </div>
      `;
      row.addEventListener('click', () => attemptOpenConversation(conv));
      container.appendChild(row);
    });
  }

  async function respondToChatRequest(req, decision) {
    try {
      const { error } = await sb.from('chat_requests').update({ status: decision }).eq('id', req.id);
      if (error) throw error;

      if (decision === 'accepted') {
        const { data: convId } = await sb.rpc('create_or_get_conversation', { other_user_id: req.sender_id });
        await sb.from('notifications').insert({
          user_id: req.sender_id,
          actor_id: user.id,
          type: 'chat_accepted',
          title: 'Chat Request Accepted! 🎉',
          body: 'Your chat request was accepted. Start messaging now!',
          reference_id: convId
        });
        showToast('Request accepted! Opening chat...', 'success');
      } else {
        showToast('Chat request declined.', 'info');
      }
      await loadConversationsAndRequests();
    } catch (err) {
      showToast(err.message || 'Action failed.', 'error');
    }
  }

  // --------------------------------------------------------------------------
  // CHAT PIN LOCKING & ROOM OPENING
  // --------------------------------------------------------------------------
  async function hashPin(pin) {
    const data = new TextEncoder().encode(pin + user.id);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function attemptOpenConversation(conv) {
    if (conv.member.is_locked) {
      pinActionMode = 'unlock';
      pinTargetConv = conv;
      document.getElementById('pin-modal-title').textContent = 'Unlock Private Chat 🔒';
      document.getElementById('pin-modal-desc').textContent = `Enter your 4-digit PIN to open your chat with ${conv.peer.full_name}.`;
      document.getElementById('chat-pin-input').value = '';
      document.getElementById('pin-modal').classList.add('open');
      return;
    }
    openChatRoom(conv);
  }

  function setupOrRemovePin() {
    if (!activeConv) return;
    roomOptionsModal.classList.remove('open');
    pinTargetConv = activeConv;
    if (activeConv.member.is_locked) {
      pinActionMode = 'remove';
      document.getElementById('pin-modal-title').textContent = 'Remove Chat PIN';
      document.getElementById('pin-modal-desc').textContent = 'Enter your current 4-digit PIN to unlock this conversation.';
    } else {
      pinActionMode = 'set';
      document.getElementById('pin-modal-title').textContent = 'Lock Chat with PIN 🔒';
      document.getElementById('pin-modal-desc').textContent = 'Choose a 4-digit private PIN to protect this conversation.';
    }
    document.getElementById('chat-pin-input').value = '';
    document.getElementById('pin-modal').classList.add('open');
  }

  async function handlePinSubmit() {
    const pin = document.getElementById('chat-pin-input').value.trim();
    if (!/^\d{4}$/.test(pin)) return showToast('Enter a valid 4-digit numeric PIN.', 'warning');

    const hashed = await hashPin(pin);
    if (pinActionMode === 'unlock') {
      if (hashed !== pinTargetConv.member.pin_hash) {
        return showToast('Incorrect PIN.', 'error');
      }
      document.getElementById('pin-modal').classList.remove('open');
      openChatRoom(pinTargetConv);
    } else if (pinActionMode === 'set') {
      await sb.from('conversation_members')
        .update({ is_locked: true, pin_hash: hashed })
        .eq('conversation_id', pinTargetConv.id)
        .eq('user_id', user.id);
      pinTargetConv.member.is_locked = true;
      pinTargetConv.member.pin_hash = hashed;
      document.getElementById('pin-modal').classList.remove('open');
      showToast('Chat locked with your private PIN!', 'success');
      renderChatList();
    } else if (pinActionMode === 'remove') {
      if (hashed !== pinTargetConv.member.pin_hash) {
        return showToast('Incorrect current PIN.', 'error');
      }
      await sb.from('conversation_members')
        .update({ is_locked: false, pin_hash: null })
        .eq('conversation_id', pinTargetConv.id)
        .eq('user_id', user.id);
      pinTargetConv.member.is_locked = false;
      pinTargetConv.member.pin_hash = null;
      document.getElementById('pin-modal').classList.remove('open');
      showToast('Chat PIN removed.', 'info');
      renderChatList();
    }
  }

  // --------------------------------------------------------------------------
  // ACTIVE CHAT ROOM & REALTIME SUBSCRIPTION
  // --------------------------------------------------------------------------
  async function openChatRoom(conv) {
    activeConv = conv;
    document.getElementById('room-avatar').src = avatarUrl(conv.peer.primary_photo_url);
    document.getElementById('room-username').textContent = conv.peer.full_name;
    document.getElementById('room-status').textContent = conv.peer.is_online
      ? '🟢 Online'
      : conv.peer.last_seen
      ? `Last seen ${timeAgo(conv.peer.last_seen)}`
      : 'Tap for profile';

    document.getElementById('chat-room-view').classList.add('open');

    // Reset my unread count
    await sb
      .from('conversation_members')
      .update({ unread_count: 0, last_read_at: new Date().toISOString() })
      .eq('conversation_id', conv.id)
      .eq('user_id', user.id);

    conv.member.unread_count = 0;
    renderChatList();
    refreshNavBadges(sb, user.id);

    await fetchRoomMessages(conv.id);
    subscribeToRoom(conv.id);
    setupCallSignalingChannel(conv.id);
  }

  function closeChatRoom() {
    document.getElementById('chat-room-view').classList.remove('open');
    if (messageSubscription) {
      sb.removeChannel(messageSubscription);
      messageSubscription = null;
    }
    if (callChannel) {
      sb.removeChannel(callChannel);
      callChannel = null;
    }
    activeConv = null;
    clearReply();
  }

  async function fetchRoomMessages(convId) {
    const box = document.getElementById('room-messages');
    box.innerHTML = `<div class="skeleton" style="height:48px; width:65%; margin-bottom:10px;"></div>`;

    const { data: msgs, error } = await sb
      .from('messages')
      .select('*, message_attachments(*)')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: true });

    if (error) {
      box.innerHTML = `<p style="text-align:center;color:var(--danger);">Could not load messages.</p>`;
      return;
    }

    activeMessages = msgs || [];

    // Mark incoming messages as read
    const unreadIncomingIds = activeMessages
      .filter((m) => m.sender_id !== user.id && m.status !== 'read')
      .map((m) => m.id);

    if (unreadIncomingIds.length > 0) {
      await sb.from('messages').update({ status: 'read' }).in('id', unreadIncomingIds);
    }

    await renderRoomMessages();
  }

  async function renderRoomMessages() {
    const box = document.getElementById('room-messages');
    if (activeMessages.length === 0) {
      box.innerHTML = `<div class="empty-state"><p>Say hi to ${escapeHtml(activeConv.peer.full_name)}! 👋</p></div>`;
      return;
    }

    // Generate signed URLs for private chat attachments
    const signedUrlMap = new Map();
    for (const m of activeMessages) {
      const att = m.message_attachments?.[0];
      if (att?.storage_path) {
        const { data } = await sb.storage.from('chat-media').createSignedUrl(att.storage_path, 3600);
        if (data?.signedUrl) signedUrlMap.set(m.id, { url: data.signedUrl, type: att.media_type });
      }
    }

    const msgMap = new Map(activeMessages.map((m) => [m.id, m]));
    box.innerHTML = '';

    activeMessages.forEach((m) => {
      const mine = m.sender_id === user.id;
      const wrap = document.createElement('div');
      wrap.className = `msg-bubble-wrap ${mine ? 'mine' : 'theirs'}`;

      const bubble = document.createElement('div');
      bubble.className = 'msg-bubble';

      let html = '';
      if (m.reply_to_id && msgMap.has(m.reply_to_id)) {
        const quoted = msgMap.get(m.reply_to_id);
        html += `<div class="msg-reply-quote">${escapeHtml((quoted.content || '[' + quoted.message_type + ']').slice(0, 70))}</div>`;
      }

      const media = signedUrlMap.get(m.id);
      if (media && !m.is_deleted) {
        if (media.type === 'image') {
          html += `<img src="${escapeHtml(media.url)}" class="msg-media" alt="Photo" loading="lazy" />`;
        } else if (media.type === 'video') {
          html += `<video src="${escapeHtml(media.url)}" class="msg-media" controls playsinline></video>`;
        } else if (media.type === 'voice') {
          html += `<audio src="${escapeHtml(media.url)}" controls style="max-width:230px;"></audio>`;
        }
      }

      // Long message "Read more"
      const text = m.is_deleted ? '🚫 This message was deleted' : (m.content || '');
      if (text) {
        if (text.length > 260) {
          const shortTxt = escapeHtml(text.slice(0, 260)) + '...';
          const fullTxt = escapeHtml(text);
          html += `<div class="msg-text-body" data-short="${shortTxt}" data-full="${fullTxt}">${shortTxt} <span class="read-more-link">Read more</span></div>`;
        } else {
          html += `<div>${escapeHtml(text)}</div>`;
        }
      }

      const ticks = mine
        ? m.status === 'read'
          ? '<span class="receipt-read">✓✓</span>'
          : m.status === 'delivered'
          ? '<span>✓✓</span>'
          : '<span>✓</span>'
        : '';

      html += `
        <div class="msg-meta">
          ${m.is_edited && !m.is_deleted ? '<span>edited</span>' : ''}
          <span>${escapeHtml(formatTime(m.created_at))}</span>
          ${ticks}
        </div>
      `;

      bubble.innerHTML = html;

      // Read more toggle
      const readMoreEl = bubble.querySelector('.read-more-link');
      if (readMoreEl) {
        readMoreEl.addEventListener('click', (e) => {
          e.stopPropagation();
          const container = readMoreEl.parentElement;
          container.textContent = text;
        });
      }

      bubble.addEventListener('click', () => openMessageActionSheet(m));
      wrap.appendChild(bubble);

      // Reactions display
      const reactions = m.reactions ? Object.values(m.reactions) : [];
      if (reactions.length > 0 && !m.is_deleted) {
        const reactDiv = document.createElement('div');
        reactDiv.className = 'msg-reactions';
        reactDiv.textContent = reactions.join(' ');
        wrap.appendChild(reactDiv);
      }

      box.appendChild(wrap);
    });

    box.scrollTop = box.scrollHeight;
  }

  function subscribeToRoom(convId) {
    if (messageSubscription) sb.removeChannel(messageSubscription);
    messageSubscription = sb
      .channel('room-' + convId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` },
        async () => {
          await fetchRoomMessages(convId);
        }
      )
      .subscribe();
  }

  // --------------------------------------------------------------------------
  // SENDING TEXT, MEDIA & VOICE NOTES
  // --------------------------------------------------------------------------
  async function sendTextMessage() {
    if (!activeConv) return;
    const input = document.getElementById('chat-msg-input');
    const content = input.value.trim();
    if (!content) return;

    input.value = '';
    const replyId = replyToMessage ? replyToMessage.id : null;
    clearReply();

    const { error } = await sb.from('messages').insert({
      conversation_id: activeConv.id,
      sender_id: user.id,
      message_type: 'text',
      content,
      reply_to_id: replyId,
      status: activeConv.peer.is_online ? 'delivered' : 'sent'
    });

    if (error) showToast(error.message || 'Could not send message.', 'error');
  }

  async function sendMediaAttachment(file) {
    const btn = document.getElementById('btn-attach-media');
    btn.disabled = true;
    showToast('Uploading media...', 'info', 2000);

    try {
      const isVideo = file.type.startsWith('video/');
      const mediaType = isVideo ? 'video' : 'image';
      const uploadFile = isVideo ? file : await compressImage(file, 1200, 0.8);
      const ext = isVideo ? 'mp4' : 'jpg';
      const storagePath = `${activeConv.id}/${user.id}/${Date.now()}.${ext}`;

      const { error: upErr } = await sb.storage.from('chat-media').upload(storagePath, uploadFile);
      if (upErr) throw upErr;

      const { data: msgRow, error: msgErr } = await sb
        .from('messages')
        .insert({
          conversation_id: activeConv.id,
          sender_id: user.id,
          message_type: mediaType,
          content: '',
          reply_to_id: replyToMessage ? replyToMessage.id : null,
          status: activeConv.peer.is_online ? 'delivered' : 'sent'
        })
        .select()
        .single();

      if (msgErr) throw msgErr;

      await sb.from('message_attachments').insert({
        message_id: msgRow.id,
        storage_path: storagePath,
        media_type: mediaType,
        file_size_bytes: uploadFile.size
      });

      clearReply();
      await fetchRoomMessages(activeConv.id);
    } catch (err) {
      showToast(err.message || 'Media upload failed.', 'error');
    } finally {
      btn.disabled = false;
    }
  }

  async function toggleVoiceRecording() {
    if (!activeConv) return;
    const btn = document.getElementById('btn-record-voice');

    if (!isRecording) {
      if (!navigator.mediaDevices || !window.MediaRecorder) {
        return showToast('Voice recording is not supported in this browser.', 'warning');
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioChunks = [];
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) audioChunks.push(e.data); };
        mediaRecorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
          await uploadVoiceNote(blob);
        };
        mediaRecorder.start();
        isRecording = true;
        btn.textContent = '⏹️';
        btn.style.background = 'var(--danger)';
        showToast('Recording voice note... Tap stop when finished.', 'info', 2500);
      } catch (_) {
        showToast('Microphone permission denied.', 'error');
      }
    } else {
      mediaRecorder.stop();
      isRecording = false;
      btn.textContent = '🎤';
      btn.style.background = '';
    }
  }

  async function uploadVoiceNote(blob) {
    try {
      const storagePath = `${activeConv.id}/${user.id}/${Date.now()}_voice.webm`;
      const { error: upErr } = await sb.storage.from('chat-media').upload(storagePath, blob, { contentType: blob.type });
      if (upErr) throw upErr;

      const { data: msgRow, error: msgErr } = await sb
        .from('messages')
        .insert({
          conversation_id: activeConv.id,
          sender_id: user.id,
          message_type: 'voice',
          content: '',
          status: activeConv.peer.is_online ? 'delivered' : 'sent'
        })
        .select()
        .single();
      if (msgErr) throw msgErr;

      await sb.from('message_attachments').insert({
        message_id: msgRow.id,
        storage_path: storagePath,
        media_type: 'voice',
        file_size_bytes: blob.size
      });
      await fetchRoomMessages(activeConv.id);
    } catch (err) {
      showToast(err.message || 'Voice note upload failed.', 'error');
    }
  }

  // --------------------------------------------------------------------------
  // MESSAGE INFO, REACTIONS, EDIT & DELETE
  // --------------------------------------------------------------------------
  function openMessageActionSheet(m) {
    selectedMessage = m;
    const isMine = m.sender_id === user.id && !m.is_deleted;
    document.getElementById('act-edit').style.display = isMine && m.message_type === 'text' ? 'inline-flex' : 'none';
    document.getElementById('act-delete').style.display = isMine ? 'inline-flex' : 'none';

    const statusLabel = m.status === 'read' ? 'Read ✓✓ (Blue)' : m.status === 'delivered' ? 'Delivered ✓✓' : 'Sent ✓';
    document.getElementById('msg-info-box').innerHTML = `
      <strong>Message Info:</strong> ${statusLabel}<br/>
      <strong>Sent at:</strong> ${escapeHtml(new Date(m.created_at).toLocaleString())}
    `;
    msgActionModal.classList.add('open');
  }

  async function reactToSelectedMessage(emoji) {
    if (!selectedMessage) return;
    const reactions = { ...(selectedMessage.reactions || {}) };
    if (reactions[user.id] === emoji) delete reactions[user.id];
    else reactions[user.id] = emoji;

    await sb.from('messages').update({ reactions }).eq('id', selectedMessage.id);
    msgActionModal.classList.remove('open');
    await fetchRoomMessages(activeConv.id);
  }

  async function editSelectedMessage() {
    if (!selectedMessage) return;
    const updated = prompt('Edit your message:', selectedMessage.content);
    if (updated === null || updated.trim() === '') return;
    await sb.from('messages').update({ content: updated.trim(), is_edited: true }).eq('id', selectedMessage.id);
    msgActionModal.classList.remove('open');
    await fetchRoomMessages(activeConv.id);
  }

  async function deleteSelectedMessage() {
    if (!selectedMessage || !confirm('Delete this message?')) return;
    await sb.from('messages').update({ is_deleted: true, content: '' }).eq('id', selectedMessage.id);
    msgActionModal.classList.remove('open');
    await fetchRoomMessages(activeConv.id);
  }

  function clearReply() {
    replyToMessage = null;
    document.getElementById('reply-preview-bar').classList.remove('open');
  }

  // --------------------------------------------------------------------------
  // FAVOURITES, BLOCK & REPORT
  // --------------------------------------------------------------------------
  async function toggleFavouriteConv() {
    if (!activeConv) return;
    const next = !activeConv.member.is_favourite;
    await sb.from('conversation_members')
      .update({ is_favourite: next })
      .eq('conversation_id', activeConv.id)
      .eq('user_id', user.id);
    activeConv.member.is_favourite = next;
    roomOptionsModal.classList.remove('open');
    showToast(next ? 'Added to Favourites ★' : 'Removed from Favourites', 'info');
    renderChatList();
  }

  async function blockActivePeer() {
    if (!activeConv || !confirm(`Block ${activeConv.peer.full_name}?`)) return;
    await sb.from('blocked_users').insert({ blocker_id: user.id, blocked_id: activeConv.peer.user_id });
    roomOptionsModal.classList.remove('open');
    closeChatRoom();
    await loadConversationsAndRequests();
    showToast('User blocked.', 'info');
  }

  async function reportActivePeer() {
    if (!activeConv) return;
    const reason = prompt('Reason for reporting this user (e.g. harassment, spam):');
    if (!reason) return;
    await sb.from('reports').insert({
      reporter_id: user.id,
      reported_user_id: activeConv.peer.user_id,
      content_type: 'message',
      content_id: activeConv.id,
      reason: reason.trim()
    });
    roomOptionsModal.classList.remove('open');
    showToast('Report submitted to Meetza safety team.', 'success');
  }

  // --------------------------------------------------------------------------
  // WEBRTC PEER-TO-PEER VOICE & VIDEO CALLING (Free STUN + Realtime Signaling)
  // --------------------------------------------------------------------------
  function setupCallSignalingChannel(convId) {
    if (callChannel) sb.removeChannel(callChannel);
    callChannel = sb.channel('call-' + convId, { config: { broadcast: { self: false } } });

    callChannel.on('broadcast', { event: 'signal' }, async ({ payload }) => {
      if (payload.type === 'offer') {
        if (!confirm(`Incoming ${payload.video ? 'Video' : 'Voice'} Call from ${activeConv.peer.full_name}. Answer?`)) {
          callChannel.send({ type: 'broadcast', event: 'signal', payload: { type: 'hangup' } });
          return;
        }
        await openCallMedia(payload.video);
        await peerConn.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        const answer = await peerConn.createAnswer();
        await peerConn.setLocalDescription(answer);
        callChannel.send({ type: 'broadcast', event: 'signal', payload: { type: 'answer', sdp: answer } });
        document.getElementById('call-status-text').textContent = 'Connected';
      } else if (payload.type === 'answer' && peerConn) {
        await peerConn.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        document.getElementById('call-status-text').textContent = 'Connected';
      } else if (payload.type === 'ice' && peerConn && payload.candidate) {
        await peerConn.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } else if (payload.type === 'hangup') {
        cleanupCall();
        showToast('Call ended.', 'info');
      }
    }).subscribe();
  }

  async function startCall(withVideo) {
    if (!activeConv || !callChannel) return;
    try {
      await openCallMedia(withVideo);
      const offer = await peerConn.createOffer();
      await peerConn.setLocalDescription(offer);
      callChannel.send({ type: 'broadcast', event: 'signal', payload: { type: 'offer', video: withVideo, sdp: offer } });
      document.getElementById('call-status-text').textContent = 'Ringing...';
    } catch (err) {
      cleanupCall();
      showToast('Could not access camera/microphone: ' + err.message, 'error');
    }
  }

  async function openCallMedia(withVideo) {
    document.getElementById('call-overlay').classList.add('open');
    document.getElementById('call-type-badge').textContent = withVideo ? 'Video Call' : 'Voice Call';
    document.getElementById('call-peer-name').textContent = activeConv.peer.full_name;
    document.getElementById('call-video-grid').classList.toggle('active', withVideo);

    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: withVideo });
    document.getElementById('local-video').srcObject = localStream;

    peerConn = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    localStream.getTracks().forEach((track) => peerConn.addTrack(track, localStream));

    peerConn.ontrack = (e) => {
      document.getElementById('remote-video').srcObject = e.streams[0];
    };
    peerConn.onicecandidate = (e) => {
      if (e.candidate && callChannel) {
        callChannel.send({ type: 'broadcast', event: 'signal', payload: { type: 'ice', candidate: e.candidate } });
      }
    };
  }

  function endCall() {
    if (callChannel) callChannel.send({ type: 'broadcast', event: 'signal', payload: { type: 'hangup' } });
    cleanupCall();
  }

  function cleanupCall() {
    document.getElementById('call-overlay').classList.remove('open');
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }
    if (peerConn) {
      peerConn.close();
      peerConn = null;
    }
  }
});