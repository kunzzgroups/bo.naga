(function(){
  const tr = s => (window.MainI18n && typeof window.MainI18n.translate === 'function') ? window.MainI18n.translate(s) : s;
  const inboxList = document.getElementById('livechatInboxList');
  const searchInput = document.getElementById('livechatSearch');
  const refreshBtn = document.getElementById('livechatRefreshBtn');
  const roomHead = document.getElementById('livechatRoomHead');
  /* One pane at a time below 992 (see the master-detail block in livechat-executive.css): the shell carries which
     pane is on screen, and the thread offers a Back button to return to the inbox. Above that width both panes
     are laid out side by side and the attribute changes nothing. */
  const lcShell = () => document.querySelector('.livechat-admin-shell');
  function setLcPane(pane){ const el = lcShell(); if(el) el.setAttribute('data-lc-pane', pane); }
  const lcBackMarkup = '<button type="button" class="livechat-room-back" data-lc-back="1" aria-label="Back to conversations"><i class="bi bi-arrow-left" aria-hidden="true"></i><span>Back</span></button>';
  if(!window.__lcPaneBound){
    window.__lcPaneBound = 1;
    document.addEventListener('click', (e) => { if(e.target.closest && e.target.closest('[data-lc-back]')) setLcPane('inbox'); });
  }
  const messagesEl = document.getElementById('livechatMessages');
  const form = document.getElementById('livechatForm');
  const input = document.getElementById('livechatInput');
  const attachBtn = document.getElementById('livechatAttachBtn');
  const fileInput = document.getElementById('livechatFileInput');
  const attachPreview = document.getElementById('livechatAttachPreview');
  const templatePanel = document.getElementById('livechatTemplatePanel');
  const editState = document.getElementById('livechatEditState');
  const editCancel = document.getElementById('livechatEditCancel');

  let db = null;
  let storage = null;
  let conversations = [];
  let selectedId = '';
  let unsubscribeConversations = null;
  let unsubscribeMessages = null;
  let conversationSnapshotSeq = 0;
  let messageListenerSeq = 0;
  let pendingFiles = [];
  let editingMessageId = '';
  let editingOriginalText = '';
  let lastUnreadTotal = Number(localStorage.getItem('bo_livechat_last_unread_total') || '0');
  let inboxMenuEl = null;
  let originalTitle = document.title;
  let templateMessages = [];
  let unsubscribeTemplates = null;
  let activeBrandId = Number(localStorage.getItem('bo_active_brand_id') || 1) || 1;
  let activeBrandDomains = [];
  let notificationAudio = null;
  let notificationAudioUnlocked = false;
  let notificationSoundQueued = false;
  const DEFAULT_TEMPLATES = [
    {title:'Greeting', message:'Hi dear, how can I help you?'},
    {title:'Need Screenshot', message:'Please provide your username and issue screenshot.'},
    {title:'Deposit Delay', message:'Deposit usually takes a few minutes to update. Please wait a while and refresh.'},
    {title:'Withdrawal Processing', message:'Withdrawal is processing. We will update you once completed.'},
    {title:'Checking', message:'Thank you dear. We will check and reply shortly.'}
  ];

  /* Leaving Live Chat by an SPA swap (rail, module tabs, the member link in the room header) keeps this document, so the
     Firestore listeners kept running on the next page: the conversation snapshot kept rewriting document.title to
     "(N) ..." and playing the new-message sound there, and every re-entry stacked one more set (each run's
     unsubscribe* lives in its own closure). One release per document: the previous run is released on re-entry, and
     bo:spa:before (fired once the swap is committed, after the permission check) releases this one on the way out. */
  let disposed = false;
  if(typeof window.__boLivechatDispose === 'function') window.__boLivechatDispose();
  function disposeLivechat(){
    disposed = true;
    conversationSnapshotSeq++; messageListenerSeq++;
    if(unsubscribeConversations){ try{ unsubscribeConversations(); }catch(e){} unsubscribeConversations = null; }
    if(unsubscribeMessages){ try{ unsubscribeMessages(); }catch(e){} unsubscribeMessages = null; }
    if(unsubscribeTemplates){ try{ unsubscribeTemplates(); }catch(e){} unsubscribeTemplates = null; }
    /* The document-level slots below would otherwise keep acting on the detached Live Chat nodes (digit keys 1-9
       still matched the template hotkey on the next page while a room had been open). */
    if(window.__boLivechatHotkey){ document.removeEventListener('keydown', window.__boLivechatHotkey); window.__boLivechatHotkey = null; }
    if(window.__boLivechatMsgClose){ document.removeEventListener('click', window.__boLivechatMsgClose); window.__boLivechatMsgClose = null; }
    if(window.__boLivechatEsc){ document.removeEventListener('keydown', window.__boLivechatEsc); window.__boLivechatEsc = null; }
    if(window.__boLivechatLeave){ document.removeEventListener('bo:spa:before', window.__boLivechatLeave); window.__boLivechatLeave = null; }
    if(window.__boLivechatDispose === disposeLivechat) window.__boLivechatDispose = null;
  }
  window.__boLivechatDispose = disposeLivechat;
  window.__boLivechatLeave = disposeLivechat;
  document.addEventListener('bo:spa:before', window.__boLivechatLeave);

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  async function init(){
    bindEvents();
    installNotificationSoundUnlock();
    setComposerVisible(false);
    requestBrowserNotificationPermission();
    if(!initFirebase()){
      renderTemplates(getLocalTemplates());
      renderInboxMessage('Firebase not configured. Update assets/js/firebase-config.js first.');
      return;
    }
    await resolveActiveBrand();
    if(disposed) return; /* left (or re-entered) while the brand context was loading: subscribing now would leak */
    try{ lastUnreadTotal = Number(localStorage.getItem('bo_livechat_last_unread_total_brand_' + String(activeBrandId || 0)) || 0); }catch(e){ lastUnreadTotal = 0; }
    listenTemplates();
    listenConversations();
  }

  async function resolveActiveBrand(){
    activeBrandId = Number(localStorage.getItem('bo_active_brand_id') || 1) || 1;
    activeBrandDomains = [];
    try{
      if(window.BO_BRAND && typeof window.BO_BRAND.context === 'function'){
        const payload = await window.BO_BRAND.context(false);
        const data = payload && payload.data ? payload.data : {};
        if(!data.master && Number(data.adminBrandId || 0) > 0){
          activeBrandId = Number(data.adminBrandId);
        }else if(data.master && Number(data.activeBrandId || 0) > 0 && !localStorage.getItem('bo_active_brand_id')){
          activeBrandId = Number(data.activeBrandId);
        }
        const brands = Array.isArray(data.brands) ? data.brands : [];
        const brand = brands.find(function(b){ return Number(b.id) === activeBrandId; });
        if(brand){
          const domains = [brand.primaryDomain].concat(String(brand.domainAliases || '').split(/[\s,;]+/));
          activeBrandDomains = domains.map(function(v){ return String(v || '').trim().toLowerCase().replace(/^https?:\/\//,'').replace(/\/.*$/,''); }).filter(Boolean);
        }
      }
    }catch(error){ console.warn('[BO livechat] brand context unavailable:', error && error.message ? error.message : error); }
    if(activeBrandId === 1 && activeBrandDomains.indexOf('titanx7.com') === -1) activeBrandDomains.push('titanx7.com','www.titanx7.com');
  }

  function belongsToActiveBrand(conversation){
    const id = Number(conversation && conversation.brandId || 0);
    if(id > 0) return id === activeBrandId;
    const domain = String(conversation && conversation.brandDomain || '').trim().toLowerCase().replace(/^https?:\/\//,'').replace(/\/.*$/,'');
    if(domain) return activeBrandDomains.indexOf(domain) !== -1;
    // Conversations created before multi-branding belong to the original TitanX tenant only.
    return activeBrandId === 1;
  }

  function initFirebase(){
    if(!window.firebase || !window.NAGA_FIREBASE_CONFIG || window.NAGA_FIREBASE_CONFIG.apiKey === 'YOUR_FIREBASE_API_KEY') return false;
    if(!firebase.apps.length) firebase.initializeApp(window.NAGA_FIREBASE_CONFIG);
    db = firebase.firestore();
    storage = firebase.storage();
    return true;
  }

  function bindEvents(){
    if(searchInput) searchInput.addEventListener('input', renderInbox);
    if(refreshBtn) refreshBtn.addEventListener('click', listenConversations);

    /* Document-level bindings of a file the router re-runs on every entry: the document
       outlives the frame, so a plain addEventListener left three more listeners behind each
       time (measured: livechat.html +5 per entry, this block plus installNotificationSoundUnlock
       below). One slot per binding - replace, never stack. */
    if(window.__boLivechatHotkey) document.removeEventListener('keydown',window.__boLivechatHotkey);
    window.__boLivechatHotkey=handleTemplateHotkey;
    document.addEventListener('keydown',window.__boLivechatHotkey);
    if(editCancel) editCancel.addEventListener('click', cancelEditing);
    if(window.__boLivechatMsgClose) document.removeEventListener('click',window.__boLivechatMsgClose);
    window.__boLivechatMsgClose=function(e){
      if(!e.target.closest('.livechat-msg-actions')) document.querySelectorAll('.livechat-msg-menu.show').forEach(function(m){m.classList.remove('show');});
      if(!e.target.closest('.livechat-inbox-menu,.livechat-inbox-pin')) hideInboxMenu();
    };
    document.addEventListener('click',window.__boLivechatMsgClose);
    if(window.__boLivechatEsc) document.removeEventListener('keydown',window.__boLivechatEsc);
    window.__boLivechatEsc=function(e){
      if(e.key === 'Escape') hideInboxMenu();
    };
    document.addEventListener('keydown',window.__boLivechatEsc);

    if(attachBtn && fileInput){
      attachBtn.addEventListener('click', function(){ fileInput.click(); });
      fileInput.addEventListener('change', function(){
        pendingFiles = pendingFiles.concat(Array.from(fileInput.files || []));
        fileInput.value = '';
        renderAttachPreview();
      });
    }
    if(input){
      input.addEventListener('paste', handlePasteFiles);
      input.addEventListener('keydown', function(e){
        if(e.key === 'Enter' && !e.shiftKey){
          e.preventDefault();
          sendReply();
        }
      });
    }
    if(form){
      form.addEventListener('submit', function(e){
        e.preventDefault();
        sendReply();
      });
    }
  }


  function setComposerVisible(show){
    if(!form) return;
    form.style.display = show ? '' : 'none';
    if(!show){
      if(input) input.value = '';
      pendingFiles = [];
      renderAttachPreview();
    }
  }

  /* ?conv=<id> reopens that conversation: it is what the member page's Back button (and the browser's) returns to. */
  let resumeId = new URLSearchParams(location.search).get('conv') || '';
  function rememberRoom(id){
    try{ const u = new URL(location.href); if(id) u.searchParams.set('conv', id); else u.searchParams.delete('conv'); history.replaceState(history.state, '', u.toString()); }catch(e){}
  }
  function memberHref(mid, convId){ return 'member-detail.html?memberId=' + encodeURIComponent(mid) + '&from=livechat&conv=' + encodeURIComponent(convId); }

  function listenConversations(){
    if(!db) return;
    if(unsubscribeConversations) unsubscribeConversations();
    renderInboxMessage('Loading conversations...');
    unsubscribeConversations = db.collection('conversations').orderBy('updatedAt','desc').limit(100)
      .onSnapshot(async function(snapshot){
        const snapshotSeq = ++conversationSnapshotSeq;
        const incomingConversations = [];
        snapshot.forEach(function(doc){
          const conversation = Object.assign({id: doc.id}, doc.data() || {});
          if(belongsToActiveBrand(conversation)) incomingConversations.push(conversation);
        });

        // A blank/placeholder lastMessage does not always mean the chat is empty
        // (for example, older attachment conversations). Verify the messages
        // subcollection before hiding those conversation rows. Work on a local
        // snapshot so a slower older Firestore callback cannot overwrite a newer one.
        await Promise.all(incomingConversations.map(async function(conversation){
          if(hasDisplayableLastMessage(conversation)){
            conversation._hasActualMessage = true;
            return;
          }
          try{
            const messageSnapshot = await db.collection('conversations').doc(conversation.id)
              .collection('messages').limit(1).get();
            conversation._hasActualMessage = !messageSnapshot.empty;
          }catch(error){
            // Keep the conversation visible when verification fails so an
            // existing chat is never hidden because of a temporary read error.
            conversation._hasActualMessage = true;
          }
        }));

        if(snapshotSeq !== conversationSnapshotSeq) return;
        conversations = incomingConversations;
        renderInbox();
        if(resumeId){
          const wanted = resumeId; resumeId = '';
          if(!selectedId && conversations.some(c => c.id === wanted)) selectConversation(wanted);
        }
        handleUnreadNotification();
        // Do not clear the currently opened room merely because a conversation
        // is temporarily absent from the top-100 inbox snapshot. Its message
        // listener remains the source of truth for the selected room.
      }, function(error){
        renderInboxMessage(tr('Unable to load conversations.') + ' ' +(error && error.message ? error.message : ''));
      });
  }


  function hasDisplayableLastMessage(conversation){
    const lastMessage = String(conversation && conversation.lastMessage || '').trim();
    if(!lastMessage) return false;

    const normalized = lastMessage.toLowerCase();
    return normalized !== 'no message' &&
      normalized !== 'no message yet' &&
      normalized !== 'no message yet.' &&
      normalized !== 'new chat opened';
  }

  function hasActualConversationMessage(conversation){
    return hasDisplayableLastMessage(conversation) || conversation._hasActualMessage === true;
  }

  const PIN_STORE = 'bo_livechat_pinned';
  function readPins(){
    try{
      const merged = {};
      Object.keys(localStorage).forEach(function(k){
        if(k !== PIN_STORE && k.indexOf('bo_livechat_pinned_') !== 0) return;
        try{
          const raw = JSON.parse(localStorage.getItem(k) || '{}');
          if(raw && typeof raw === 'object' && !Array.isArray(raw)) Object.assign(merged, raw);
        }catch(e){}
      });
      return merged;
    }catch(e){ return {}; }
  }
  function writePins(map){
    try{ localStorage.setItem(PIN_STORE, JSON.stringify(map || {})); }catch(e){}
  }
  function isPinned(id){
    return !!readPins()[id];
  }
  function togglePin(id){
    if(!id) return;
    const map = readPins();
    if(map[id]) delete map[id];
    else map[id] = Date.now();
    writePins(map);
    hideInboxMenu();
    renderInbox();
  }
  function hideInboxMenu(){
    if(inboxMenuEl) inboxMenuEl.classList.remove('show');
  }
  function ensureInboxMenu(){
    if(inboxMenuEl) return inboxMenuEl;
    inboxMenuEl = document.createElement('div');
    inboxMenuEl.className = 'livechat-inbox-menu';
    inboxMenuEl.setAttribute('role', 'menu');
    document.body.appendChild(inboxMenuEl);
    inboxMenuEl.addEventListener('click', function(e){
      const btn = e.target.closest('[data-inbox-action]');
      if(!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const id = inboxMenuEl.getAttribute('data-id');
      if(btn.getAttribute('data-inbox-action') === 'pin') togglePin(id);
    });
    return inboxMenuEl;
  }
  function showInboxMenu(x, y, id, pinned){
    const menu = ensureInboxMenu();
    menu.setAttribute('data-id', id);
    menu.innerHTML = pinned
      ? '<button type="button" role="menuitem" data-inbox-action="pin"><i class="bi bi-pin-angle"></i> Unpin</button>'
      : '<button type="button" role="menuitem" data-inbox-action="pin"><i class="bi bi-pin-angle-fill"></i> Pin to top</button>';
    menu.classList.add('show');
    const pad = 8;
    const w = 172;
    const left = Math.min(Math.max(pad, x), window.innerWidth - w - pad);
    menu.style.left = left + 'px';
    menu.style.top = Math.max(pad, y) + 'px';
    requestAnimationFrame(function(){
      const rect = menu.getBoundingClientRect();
      if(rect.bottom > window.innerHeight - pad){
        menu.style.top = Math.max(pad, y - rect.height) + 'px';
      }
    });
  }

  function renderInbox(){
    if(!inboxList) return;
    const q = (searchInput && searchInput.value || '').trim().toLowerCase();
    const pins = readPins();
    const list = conversations.filter(function(c){
      if(!hasActualConversationMessage(c)) return false;
      const hay = [c.memberName, c.memberUsername, c.conversationId, c.lastMessage].join(' ').toLowerCase();
      return !q || hay.indexOf(q) >= 0;
    }).slice().sort(function(a, b){
      const ap = pins[a.id] ? 1 : 0;
      const bp = pins[b.id] ? 1 : 0;
      return bp - ap;
    });
    const totalEl = document.getElementById('livechatInboxTotal');
    if(totalEl) totalEl.textContent = list.length ? String(list.length) : '';
    if(!list.length){
      inboxList.innerHTML = emptyMarkup('No conversations found', 'Try another name or refresh the inbox.');
      return;
    }
    const GROUP_LABEL = { pinned: 'Pinned', today: 'Today', yesterday: 'Yesterday', earlier: 'Earlier' };
    let lastBucket = '';
    inboxList.innerHTML = list.map(function(c){
      const isActive = c.id === selectedId;
      const pinned = !!pins[c.id];
      const active = isActive ? ' active' : '';
      const unread = Number(c.adminUnreadCount || 0);
      const name = c.memberName || 'Member';
      const user = String(c.memberUsername || '').trim();
      const showUser = user && user.toLowerCase() !== String(name).toLowerCase();
      const preview = String(c.lastMessage || '').replace(/\s+/g, ' ').trim() || 'No message';
      const placeholder = !hasDisplayableLastMessage(c);
      let previewHtml = '';
      if(showUser) previewHtml += '<small>' + esc(user) + '</small>';
      if(!placeholder) previewHtml += '<em>' + esc(preview) + '</em>';
      else if(!showUser) previewHtml += '<em class="is-placeholder">' + esc(preview) + '</em>';
      const bucket = pinned ? 'pinned' : dayBucket(c.updatedAt);
      let group = '';
      if(bucket !== lastBucket){
        lastBucket = bucket;
        group = '<div class="livechat-inbox-group' + (bucket === 'pinned' ? ' is-pinned' : '') + '">' +
          (bucket === 'pinned' ? '<i class="bi bi-pin-angle-fill" aria-hidden="true"></i>' : '') +
          esc(GROUP_LABEL[bucket] || 'Earlier') + '</div>';
      }
      return group +
        '<div class="livechat-inbox-row' + (pinned ? ' is-pinned' : '') + (isActive ? ' is-active' : '') + '">' +
          '<button type="button" class="livechat-inbox-item' + active + (unread ? ' unread' : '') + '" data-id="' + esc(c.id) + '" aria-pressed="' + (isActive ? 'true' : 'false') + '"' + (isActive ? ' aria-current="true"' : '') + '>' +
            '<span class="avatar" aria-hidden="true">' + esc(initials(name || user || 'M')) + (unread ? '<span class="livechat-inbox-pip"></span>' : '') + '</span>' +
            '<span class="copy">' +
              '<span class="livechat-inbox-name"><b>' + esc(name) + '</b></span>' +
              '<span class="livechat-inbox-preview">' + previewHtml + '</span>' +
            '</span>' +
            '<span class="livechat-inbox-meta">' +
              (isActive ? '<span class="livechat-inbox-open">Open</span>' : (unread ? '<span class="unread-count">' + unread + '</span>' : '')) +
              '<span class="livechat-inbox-time">' + esc(formatTime(c.updatedAt)) + '</span>' +
            '</span>' +
          '</button>' +
          '<button type="button" class="livechat-inbox-pin' + (pinned ? ' is-on' : '') + '" data-pin-id="' + esc(c.id) + '" aria-pressed="' + (pinned ? 'true' : 'false') + '" aria-label="' + (pinned ? 'Unpin conversation' : 'Pin conversation to top') + '" title="' + (pinned ? 'Unpin' : 'Pin to top') + '"><i class="bi ' + (pinned ? 'bi-pin-angle-fill' : 'bi-pin-angle') + '"></i></button>' +
        '</div>';
    }).join('');
    inboxList.querySelectorAll('.livechat-inbox-item[data-id]').forEach(function(btn){
      btn.addEventListener('click', function(){ selectConversation(btn.getAttribute('data-id')); });
      btn.addEventListener('contextmenu', function(e){
        e.preventDefault();
        const id = btn.getAttribute('data-id');
        showInboxMenu(e.clientX, e.clientY, id, isPinned(id));
      });
    });
    inboxList.querySelectorAll('[data-pin-id]').forEach(function(btn){
      btn.addEventListener('click', function(e){
        e.preventDefault();
        e.stopPropagation();
        togglePin(btn.getAttribute('data-pin-id'));
      });
    });
  }

  function renderInboxMessage(text){
    if(inboxList) inboxList.innerHTML = emptyMarkup(text);
  }

  async function loadMemberCasinoStats(username, conversationId){
    let box=document.getElementById('livechatMemberCasinoStats');
    if(!box){box=document.createElement('div');box.id='livechatMemberCasinoStats';box.className='livechat-member-stats';roomHead.appendChild(box);}
    box.textContent='Loading VIP and wallet summary...';
    try{
      const configBase=String((window.API_CONFIG&&window.API_CONFIG.BASE_URL)||window.API_BASE_URL||'').replace(/\/$/,'');
      const memberListPath=String((window.API_CONFIG&&window.API_CONFIG.ENDPOINTS&&window.API_CONFIG.ENDPOINTS.MEMBER_LIST)||'/admin/member/list');
      const memberListUrl=configBase + (memberListPath.startsWith('/') ? memberListPath : '/' + memberListPath);
      const headers=(window.BO_AUTH&&typeof window.BO_AUTH.authHeader==='function')
        ? window.BO_AUTH.authHeader()
        : {Authorization:'Bearer '+(localStorage.getItem('bo_admin_token')||localStorage.getItem('admin_token')||localStorage.getItem('token')||'')};
      const r=await fetch(memberListUrl,{headers:headers});
      const j=await r.json().catch(function(){return {};});
      if(!r.ok) throw new Error(j.message||('Member API error '+r.status));
      const list=Array.isArray(j.data)?j.data:(j.data&&Array.isArray(j.data.content)?j.data.content:[]);const key=String(username||'').toLowerCase();const m=list.find(x=>String(x.username||'').toLowerCase()===key);
      if(conversationId && selectedId !== conversationId) return;
      if(!m){box.textContent='Member summary unavailable';return;}
      /* The conversation only carries the member's username; the member list answered with the id, so the name in the header can now open that member's info page. */
      const link=document.getElementById('livechatMemberLink');const mid=m.id!=null?m.id:m.memberId;
      if(link&&mid!=null&&mid!==''&&!link.getAttribute('href'))link.setAttribute('href',memberHref(mid,conversationId));
      const money=v=>Number(v||0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
      box.innerHTML='<span>VIP <b>'+esc(m.vipLevel||0)+'</b></span><span>Total Deposit <b>'+money(m.totalDeposit)+'</b></span><span>Total Withdrawal <b>'+money(m.totalWithdraw)+'</b></span><span>Total Bonus <b>'+money(m.totalBonus)+'</b></span>';
    }catch(e){if(!conversationId || selectedId === conversationId) box.textContent='Member summary unavailable';}
  }

  function conversationPlatformLabel(conv){
    const source=String((conv&&conv.source)||'').toUpperCase();
    const channel=String((conv&&conv.channel)||'').toUpperCase();
    if(source==='SOCIAL' && channel) return channel.charAt(0)+channel.slice(1).toLowerCase();
    return 'Website';
  }

  function selectConversation(id){
    cancelEditing();
    selectedId = id;
    rememberRoom(id);
    setLcPane('room');
    const listenerSeq = ++messageListenerSeq;
    setComposerVisible(true);
    renderInbox();
    const conv = conversations.find(c => c.id === id) || {id:id};
    roomHead.innerHTML = lcBackMarkup + '<div class="livechat-room-id"><div class="livechat-room-avatar">' + esc(initials(conv.memberName || 'M')) + '</div><div class="livechat-room-id-copy"><h2><a class="livechat-member-link" id="livechatMemberLink" data-bo-spa-link title="Open member info"' + (conv.memberId ? ' href="' + esc(memberHref(conv.memberId, id)) + '"' : '') + '>' + esc(conv.memberName || 'Member') + '<i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></a></h2><p>' + esc(conv.memberUsername || conv.id) + ' · ' + esc(conversationPlatformLabel(conv)) + '</p></div></div>';
    loadMemberCasinoStats(conv.memberUsername || conv.id, id);
    markConversationRead(id);
    if(unsubscribeMessages){ unsubscribeMessages(); unsubscribeMessages = null; }
    messagesEl.innerHTML = emptyMarkup('Loading messages', '', true);
    unsubscribeMessages = db.collection('conversations').doc(id).collection('messages').orderBy('createdAt','asc')
      .onSnapshot(function(snapshot){
        // Firestore can still deliver a queued callback from the previous room
        // after unsubscribe(). Never let that stale callback replace/clear the
        // room the admin has just selected.
        if(selectedId !== id || listenerSeq !== messageListenerSeq) return;
        messagesEl.dataset.followLatest = 'false';
        messagesEl.innerHTML = '';
        if(snapshot.empty){
          // Keep the room selected. An initial cache snapshot may be empty even
          // though the server snapshot that follows contains the real messages.
          // Previously clearRoom() unsubscribed here, so the real data never had
          // a chance to render and the UI jumped back to "Select a conversation".
          messagesEl.innerHTML = emptyMarkup('Loading conversation messages', '', true);
          return;
        }
        let lastDay = '';
        snapshot.forEach(function(doc){
          const data = doc.data();
          const stamp = formatDayStamp(data.createdAt);
          if(stamp && stamp !== lastDay){
            lastDay = stamp;
            const sep = document.createElement('div');
            sep.className = 'livechat-msg-day';
            sep.innerHTML = '<span>' + esc(stamp) + '</span>';
            messagesEl.appendChild(sep);
          }
          renderMessage(doc.id, data);
        });
        const lastMsg = messagesEl.querySelector('.livechat-msg:last-of-type');
        if(lastMsg && lastMsg.offsetHeight > messagesEl.clientHeight - 48){
          messagesEl.dataset.followLatest = 'false';
          lastMsg.scrollIntoView({block:'start', inline:'nearest'});
        }else{
          messagesEl.dataset.followLatest = 'true';
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
      }, function(error){
        if(selectedId !== id || listenerSeq !== messageListenerSeq) return;
        messagesEl.innerHTML = emptyMarkup('Unable to load messages', error.message || '', true);
      });
  }

  function clearRoom(){
    cancelEditing();
    selectedId = '';
    rememberRoom('');
    ++messageListenerSeq;
    if(unsubscribeMessages){ unsubscribeMessages(); unsubscribeMessages = null; }
    roomHead.innerHTML = '<div class="livechat-room-id"><div class="livechat-room-avatar">?</div><div class="livechat-room-id-copy"><h2>Select a conversation</h2><p>Choose a member from the inbox to start reply.</p></div></div>';
    messagesEl.innerHTML = emptyMarkup('Select a conversation', 'Choose a member from the inbox to start reply.', true);
    setComposerVisible(false);
  }

  function renderMessage(messageId, msg){
    const isAdmin = msg.senderType === 'admin';
    const senderName = msg.senderName || (isAdmin ? 'Admin' : 'Member');
    const letter = String(senderName).trim().charAt(0).toUpperCase() || '?';
    const wrap = document.createElement('div');
    wrap.className = 'livechat-msg ' + (isAdmin ? 'admin' : 'member');
    wrap.dataset.messageId = messageId;
    const avatar = '<div class="livechat-msg-avatar" aria-hidden="true">' + esc(letter) + '</div>';
    let actionsHtml = '';
    if(isAdmin && !msg.recalled){
      const hasFiles = Array.isArray(msg.attachments) && msg.attachments.length > 0;
      const hasText = !!String(msg.text || '').trim();
      let actionButtons = '';
      if(hasFiles){
        actionButtons += '<button type="button" data-msg-action="recall"><i class="bi bi-arrow-counterclockwise"></i> Recall</button>'+
          '<button type="button" data-msg-action="delete"><i class="bi bi-trash3"></i> Delete</button>';
      }else if(hasText){
        actionButtons += '<button type="button" data-msg-action="edit"><i class="bi bi-pencil"></i> Edit</button>'+
          '<button type="button" data-msg-action="recall"><i class="bi bi-arrow-counterclockwise"></i> Recall</button>'+
          '<button type="button" data-msg-action="delete"><i class="bi bi-trash3"></i> Delete</button>';
      }
      if(actionButtons){
        actionsHtml = '<div class="livechat-msg-actions"><button type="button" class="livechat-msg-menu-btn" aria-label="Message actions"><i class="bi bi-three-dots-vertical"></i></button>'+
          '<div class="livechat-msg-menu">'+actionButtons+'</div></div>';
      }
    }
    let html = isAdmin ? actionsHtml : avatar;
    html += '<div class="bubble"><div class="name">' + esc(senderName) + '</div>';
    if(msg.recalled){
      html += '<div class="livechat-recalled"><i class="bi bi-arrow-counterclockwise"></i> Message recalled</div>';
    }else if(msg.text){
      html += '<div class="text">' + formatText(msg.text) + '</div>';
    }
    const files = msg.recalled ? [] : (Array.isArray(msg.attachments) ? msg.attachments : []);
    if(files.length){
      html += '<div class="files">';
      files.forEach(function(file){
        const name = esc(file.name || 'attachment'); const url = esc(file.url || '#'); const type = String(file.type || '');
        if(type.indexOf('image/') === 0) html += '<a href="' + url + '" target="_blank" class="img-file"><img src="' + url + '" alt="' + name + '"><span>' + name + '</span></a>';
        else html += '<a href="' + url + '" target="_blank" class="doc-file"><i class="bi bi-file-earmark"></i><span>' + name + '<small>' + formatFileSize(file.size || 0) + '</small></span></a>';
      });
      html += '</div>';
    }
    html += '<div class="msg-time">' + esc(formatClock(msg.createdAt)) + (msg.editedAt && !msg.recalled ? ' · ' + tr('Edited') : '') + '</div></div>';
    if(isAdmin) html += avatar;
    wrap.innerHTML = html;
    messagesEl.appendChild(wrap);
    const menuBtn=wrap.querySelector('.livechat-msg-menu-btn');
    if(menuBtn) menuBtn.addEventListener('click',function(e){e.stopPropagation(); const menu=wrap.querySelector('.livechat-msg-menu'); document.querySelectorAll('.livechat-msg-menu.show').forEach(function(m){if(m!==menu)m.classList.remove('show');}); menu.classList.toggle('show');});
    wrap.querySelectorAll('[data-msg-action]').forEach(function(btn){btn.addEventListener('click',function(){handleMessageAction(btn.dataset.msgAction,messageId,msg);});});
  }

  function handleMessageAction(action, messageId, msg){
    document.querySelectorAll('.livechat-msg-menu.show').forEach(function(m){m.classList.remove('show');});
    if(action==='edit') startEditing(messageId,msg.text||'');
    if(action==='recall') recallMessage(messageId,msg);
    if(action==='delete') deleteMessage(messageId,msg);
  }
  function startEditing(messageId,text){
    editingMessageId=messageId; editingOriginalText=text; input.value=text; pendingFiles=[]; renderAttachPreview();
    if(editState) editState.classList.add('show'); input.focus(); input.setSelectionRange(input.value.length,input.value.length);
  }
  function cancelEditing(){editingMessageId='';editingOriginalText='';if(editState)editState.classList.remove('show');if(input)input.value='';}
  async function recallMessage(messageId,msg){
    if(!(await BO_DIALOG.confirm('Recall this message?', {title:'Recall Message'}))) return;
    try{
      const selectedConversation = conversations.find(function(c){ return c.id === selectedId; }) || {};
      if(String(selectedConversation.source || '').toUpperCase() === 'SOCIAL'){
        const socialChannel=String(selectedConversation.channel || '').toUpperCase();
        const externalConversationId=String(selectedConversation.externalConversationId || '');
        const externalMessageId=String(msg.externalMessageId || '');
        if(!socialChannel || !externalConversationId || !externalMessageId) throw new Error('This social message cannot be recalled because its external message ID is unavailable.');
        const configBase=String((window.API_CONFIG&&window.API_CONFIG.BASE_URL)||window.API_BASE_URL||'').replace(/\/$/,'');
        const headers=Object.assign({'Content-Type':'application/json'},(window.BO_AUTH&&typeof window.BO_AUTH.authHeader==='function')?window.BO_AUTH.authHeader():{});
        const response=await fetch(configBase+'/integrations/social/recall',{method:'POST',headers:headers,body:JSON.stringify({brandId:Number(selectedConversation.brandId||activeBrandId||1),channel:socialChannel,conversationId:externalConversationId,messageId:externalMessageId})});
        const payload=await response.json().catch(function(){return {};});
        if(!response.ok || payload.status==='error') throw new Error(payload.message||('Social recall failed HTTP '+response.status));
      }
      await db.collection('conversations').doc(selectedId).collection('messages').doc(messageId).update({recalled:true,originalText:msg.text||'',text:'',attachments:[],recalledAt:firebase.firestore.FieldValue.serverTimestamp()});
      if(editingMessageId===messageId) cancelEditing();
    }catch(e){BO_DIALOG.alert(e.message||'Recall failed.',{title:'Recall Failed',type:'error'});}
  }
  async function deleteMessage(messageId){
    if(!(await BO_DIALOG.confirm('Delete this message permanently?', {title:'Delete Message', confirmText:'Delete'}))) return;
    try{await db.collection('conversations').doc(selectedId).collection('messages').doc(messageId).delete();if(editingMessageId===messageId)cancelEditing();}
    catch(e){BO_DIALOG.alert(e.message||'Delete failed.',{title:'Delete Failed',type:'error'});}
  }

  async function sendReply(){
    if(!selectedId){ BO_DIALOG.alert('Please select a conversation first.',{title:'Select Conversation'}); return; }
    const text = (input.value || '').trim();
    if(editingMessageId){
      if(!text) return;
      try{
        await db.collection('conversations').doc(selectedId).collection('messages').doc(editingMessageId).update({text:text,editedAt:firebase.firestore.FieldValue.serverTimestamp()});
        cancelEditing();
      }catch(e){BO_DIALOG.alert(e.message||'Edit failed.',{title:'Edit Failed',type:'error'});}
      return;
    }
    if(!text && !pendingFiles.length) return;
    const files = pendingFiles.slice();
    input.value = '';
    pendingFiles = [];
    renderAttachPreview();
    try{
      const attachments = await uploadFiles(files);
      const selectedConversation = conversations.find(function(c){ return c.id === selectedId; }) || {};
      if(String(selectedConversation.source || '').toUpperCase() === 'SOCIAL'){
        if(attachments.length) throw new Error('External social-channel attachments are not enabled yet. Please send text only.');
        const socialChannel=String(selectedConversation.channel || '').toUpperCase();
        const externalConversationId=String(selectedConversation.externalConversationId || '');
        if(!socialChannel || !externalConversationId) throw new Error('Social conversation routing data is missing.');
        const configBase=String((window.API_CONFIG&&window.API_CONFIG.BASE_URL)||window.API_BASE_URL||'').replace(/\/$/,'');
        const headers=Object.assign({'Content-Type':'application/json'},(window.BO_AUTH&&typeof window.BO_AUTH.authHeader==='function')?window.BO_AUTH.authHeader():{});
        const response=await fetch(configBase+'/integrations/social/send',{method:'POST',headers:headers,body:JSON.stringify({brandId:Number(selectedConversation.brandId||activeBrandId||1),channel:socialChannel,conversationId:externalConversationId,content:text})});
        const payload=await response.json().catch(function(){return {};});
        if(!response.ok || payload.status==='error') throw new Error(payload.message||('Social reply failed HTTP '+response.status));
        var socialExternalMessageId=String((payload.data&&payload.data.message_id)||'');
      }
      const admin = (window.BO_AUTH && window.BO_AUTH.user && window.BO_AUTH.user()) || {};
      const now = firebase.firestore.FieldValue.serverTimestamp();
      await db.collection('conversations').doc(selectedId).collection('messages').add({
        senderType: 'admin',
        senderName: admin.displayName || admin.username || 'Admin',
        text: text,
        attachments: attachments,
        createdAt: now,
        source: String(selectedConversation.source || '').toUpperCase() === 'SOCIAL' ? 'SOCIAL' : 'WEBSITE',
        channel: String(selectedConversation.source || '').toUpperCase() === 'SOCIAL' ? String(selectedConversation.channel || '').toUpperCase() : 'WEBSITE',
        externalMessageId: typeof socialExternalMessageId === 'string' ? socialExternalMessageId : ''
      });
      await db.collection('conversations').doc(selectedId).set({
        lastMessage: text || (attachments.length ? '[Attachment]' : ''),
        lastSenderType: 'admin',
        status: 'open',
        updatedAt: now,
        memberUnreadCount: firebase.firestore.FieldValue.increment(1)
      }, {merge:true});
    }catch(e){
      BO_DIALOG.alert(e.message || 'Send failed.',{title:'Send Failed',type:'error'});
    }
  }

  async function uploadFiles(files){
    const result = [];
    for(const file of files){
      const safeName = safeFileName(file.name || 'attachment');
      const path = 'livechat/' + selectedId + '/' + Date.now() + '-' + safeName;
      const snap = await storage.ref(path).put(file);
      const url = await snap.ref.getDownloadURL();
      result.push({name:file.name || safeName, size:file.size || 0, type:file.type || 'application/octet-stream', url:url, path:path});
    }
    return result;
  }

  function handlePasteFiles(e){
    const clipboard = e.clipboardData || window.clipboardData;
    if(!clipboard) return;
    const files = [];
    if(clipboard.files && clipboard.files.length) files.push.apply(files, Array.from(clipboard.files));
    if(files.length){
      e.preventDefault();
      pendingFiles = pendingFiles.concat(files);
      renderAttachPreview();
    }
  }

  function renderAttachPreview(){
    if(!attachPreview) return;
    if(!pendingFiles.length){ attachPreview.innerHTML = ''; attachPreview.classList.remove('show'); return; }
    attachPreview.classList.add('show');
    attachPreview.innerHTML = pendingFiles.map(function(file, idx){
      return '<span class="attach-chip">' + esc(file.name || 'attachment') + '<button type="button" data-remove="' + idx + '">&times;</button></span>';
    }).join('');
    attachPreview.querySelectorAll('[data-remove]').forEach(function(btn){
      btn.addEventListener('click', function(){ pendingFiles.splice(Number(btn.dataset.remove),1); renderAttachPreview(); });
    });
  }


  function getLocalTemplates(){
    try{
      const saved = JSON.parse(localStorage.getItem('bo_livechat_templates') || 'null');
      if(Array.isArray(saved) && saved.length){
        return saved.map(function(item, idx){
          if(typeof item === 'string') return {id:'local-' + idx, title:item.slice(0,40), message:item};
          return {id:item.id || ('local-' + idx), title:item.title || ('Template ' + (idx+1)), message:item.message || item.text || ''};
        }).filter(function(x){ return x.message; });
      }
    }catch(e){}
    return DEFAULT_TEMPLATES.slice();
  }

  function listenTemplates(){
    if(!templatePanel) return;

    // If Firebase is not configured, use local/default templates only as a fallback.
    // If Firebase is configured, always use livechat_templates collection as the source of truth.
    if(!db){
      renderTemplates(getLocalTemplates(), true);
      return;
    }

    if(unsubscribeTemplates) unsubscribeTemplates();
    templatePanel.innerHTML = '<span class="livechat-template-hint">Loading templates...</span>';

    // Do not use where/orderBy here. Firestore composite indexes are not needed.
    // We load templates then filter/sort in JavaScript, same as livechat-template.js.
    unsubscribeTemplates = db.collection('livechat_templates')
      .onSnapshot(function(snapshot){
        templateMessages = [];

        snapshot.forEach(function(doc){
          const data = doc.data() || {};
          const status = Number(data.status == null ? 1 : data.status);
          const message = data.message || data.text || '';

          if(status === 1 && message){
            templateMessages.push({
              id: doc.id,
              title: data.title || 'Template',
              message: message,
              sortOrder: Number(data.sortOrder || 0),
              createdAt: data.createdAt
            });
          }
        });

        templateMessages.sort(function(a,b){
          const sortA = Number(a.sortOrder || 0);
          const sortB = Number(b.sortOrder || 0);
          if(sortA !== sortB) return sortA - sortB;

          const timeA = a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : 0;
          const timeB = b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : 0;
          return timeB - timeA;
        });

        renderTemplates(templateMessages, false);
      }, function(error){
        templatePanel.innerHTML = '<span class="livechat-template-hint error">Unable to load templates: ' + esc(error && error.message ? error.message : '') + '</span>';
      });
  }

  // function renderTemplates(list, allowFallback){
  //   if(!templatePanel) return;

  //   list = Array.isArray(list) ? list.filter(function(item){ return item && (item.message || item.text); }) : [];

  //   if(!list.length && allowFallback){
  //     list = getLocalTemplates();
  //   }

  //   if(!list.length){
  //     templatePanel.innerHTML = '<span class="livechat-template-hint">No active template. Add one in Template Messages.</span>';
  //     return;
  //   }

  //   templatePanel.innerHTML = list.map(function(item, idx){
  //     const title = item.title || item.message || 'Template';
  //     const msg = item.message || item.text || '';
  //     return '<button type="button" class="template-chip" title="' + esc(msg) + '" data-template-index="' + idx + '">' + esc(title) + '</button>';
  //   }).join('');

  //   templatePanel.querySelectorAll('[data-template-index]').forEach(function(btn){
  //     btn.addEventListener('click', function(){
  //       const item = list[Number(btn.dataset.templateIndex)] || {};
  //       const text = item.message || item.text || '';
  //       if(!input) return;
  //       input.value = text;
  //       input.focus();
  //     });
  //   });
  // }
  function renderTemplates(list, allowFallback){
    if(!templatePanel) return;

    list = Array.isArray(list) ? list.filter(function(item){ return item && (item.message || item.text); }) : [];

    if(!list.length && allowFallback){
      list = getLocalTemplates();
    }

    if(!list.length){
      templatePanel.innerHTML = '<span class="livechat-template-hint">No active template. Add one in Template Messages.</span>';
      return;
    }

    templatePanel.innerHTML = list.map(function(item, idx){
      const title = item.title || item.message || 'Template';
      const msg = item.message || item.text || '';
      const hotkey = idx < 9 ? (idx + 1) : '';
      return '<button type="button" class="template-chip" title="' + esc(msg) + '" data-template-index="' + idx + '">' +
        (hotkey ? '<span class="template-hotkey">' + hotkey + '</span>' : '') +
        esc(title) +
      '</button>';
    }).join('');

    templatePanel.querySelectorAll('[data-template-index]').forEach(function(btn){
      btn.addEventListener('click', function(){
        applyTemplateByIndex(Number(btn.dataset.templateIndex), list);
      });
    });
  }

  function handleTemplateHotkey(e){
    if(!templatePanel || !input) return;
    if(!selectedId) return;
    if(e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;

    const key = e.key;
    if(!/^[1-9]$/.test(key)) return;

    const target = e.target;

    // If user is typing in another field, don't trigger template
    if (
      target &&
      target !== input &&
      (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      )
    ) {
      return;
    }

    // If cursor is in message box and already has content,
    // treat 1/2/3 as normal typing
    if (
      document.activeElement === input &&
      input.value.trim() !== ''
    ) {
      return;
    }

    const buttons = templatePanel.querySelectorAll('[data-template-index]');
    const btn = buttons[Number(key) - 1];

    if(!btn) return;

    e.preventDefault();
    btn.click();
  }

  function applyTemplateByIndex(index, list){
    const item = list[Number(index)] || {};
    const text = item.message || item.text || '';
    if(!input || !text) return;

    input.value = text;
    input.focus();
  }

  async function markConversationRead(id){
    if(!db || !id) return;
    try{
      await db.collection('conversations').doc(id).set({
        adminUnreadCount: 0,
        adminReadAt: firebase.firestore.FieldValue.serverTimestamp()
      }, {merge:true});
    }catch(e){}
  }

  function getUnreadTotal(){
    return conversations.reduce(function(sum, c){ return sum + Number(c.adminUnreadCount || 0); }, 0);
  }

  function handleUnreadNotification(){
    const total = getUnreadTotal();
    document.title = total ? '(' + total + ') ' + originalTitle : originalTitle;
    const badge = document.querySelector('[data-livechat-unread-total]');
    if(badge){
      badge.textContent = total;
      badge.style.display = total ? 'inline-flex' : 'none';
    }
    if(total > lastUnreadTotal && !window.__BO_LIVECHAT_GLOBAL_NOTIFICATION__){
      const latest = conversations.find(function(c){ return Number(c.adminUnreadCount || 0) > 0 && c.lastSenderType === 'member'; });
      if(latest) notifyIncoming(latest);
    }
    lastUnreadTotal = total;
    localStorage.setItem('bo_livechat_last_unread_total_brand_' + String(activeBrandId || 0), String(total));
  }

  function requestBrowserNotificationPermission(){
    if('Notification' in window && Notification.permission === 'default'){
      setTimeout(function(){ Notification.requestPermission().catch(function(){}); }, 1200);
    }
  }

  function installNotificationSoundUnlock(){
    // The global listener owns all audio (including on the chat page).
    if(window.__BO_LIVECHAT_GLOBAL_NOTIFICATION__)return;
    /* The unlock handlers remove themselves on the first interaction, but a page entered and
       left without one kept them - and this file re-runs on every entry, so pointerdown /
       keydown / touchstart accumulated (measured on livechat.html). One slot: the previous
       triple is removed before the new one is armed. */
    if(window.__boLivechatUnlock){
      document.removeEventListener('pointerdown', window.__boLivechatUnlock, true);
      document.removeEventListener('keydown', window.__boLivechatUnlock, true);
      document.removeEventListener('touchstart', window.__boLivechatUnlock, true);
    }
    const unlock = function(){
      unlockNotificationSound();
      document.removeEventListener('pointerdown', unlock, true);
      document.removeEventListener('keydown', unlock, true);
      document.removeEventListener('touchstart', unlock, true);
      window.__boLivechatUnlock = null;
    };
    window.__boLivechatUnlock = unlock;
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    document.addEventListener('touchstart', unlock, true);
  }

  function getNotificationAudio(){
    const source=window.BO_NOTIFICATION_SOUNDS?.source('livechat');
    if(notificationAudio&&notificationAudio.source!==source){notificationAudio.pause();notificationAudio=null;}
    if(!source)return null;
    if(!notificationAudio){notificationAudio=new Audio(source);notificationAudio.source=source;notificationAudio.preload='auto';}notificationAudio.playbackRate=window.BO_NOTIFICATION_SOUNDS?.rate('livechat')||1;
    return notificationAudio;
  }

  function unlockNotificationSound(){
    try{
      const audio = getNotificationAudio();
      if(!audio)return;
      const previousMuted = audio.muted;
      audio.muted = true;
      const started = audio.play();
      if(started && typeof started.then === 'function'){
        started.then(function(){
          audio.pause();
          audio.currentTime = 0;
          audio.muted = previousMuted;
          notificationAudioUnlocked = true;
          if(notificationSoundQueued){
            notificationSoundQueued = false;
            playIncomingMessageSound();
          }
        }).catch(function(){
          audio.muted = previousMuted;
        });
      }
    }catch(e){}
  }

  function playIncomingMessageSound(){
    try{
      const audio = getNotificationAudio();
      if(!audio)return;
      if(!audio.paused&&!audio.ended)return;
      const claim=window.BO_NOTIFICATION_SOUNDS?.claim('livechat');if(!claim)return;
      audio.currentTime = 0;
      audio.muted = false;
      const played = audio.play();
      if(played && typeof played.catch === 'function'){
        played.then(function(){
          notificationAudioUnlocked = true;
          notificationSoundQueued = false;
        }).catch(function(){
          window.BO_NOTIFICATION_SOUNDS?.release(claim);
          notificationSoundQueued = true;
        });
      }
    }catch(e){}
  }

  function notifyIncoming(c){
    if(window.__BO_LIVECHAT_GLOBAL_NOTIFICATION__)return;
    playIncomingMessageSound();
    try{
      if('Notification' in window && Notification.permission === 'granted'){
        const notification = new Notification('New live chat message', {
          body: (c.memberName || c.memberUsername || 'Member') + ': ' + (c.lastMessage || 'New message'),
          tag: 'livechat-' + c.id,
          renotify: true,
          silent: true
        });
        notification.onclick = function(){
          try{ window.focus(); }catch(e){}
          if(c && c.id) selectConversation(c.id);
          notification.close();
        };
      }
    }catch(e){}
  }

  function safeFileName(name){ return String(name || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_'); }
  function initials(name){ return (String(name || 'M').trim().charAt(0) || 'M').toUpperCase(); }
  function formatText(str){ return esc(str); }
  function formatFileSize(bytes){ if(!bytes) return '0 KB'; if(bytes < 1024*1024) return Math.max(1, Math.round(bytes/1024)) + ' KB'; return (bytes/1024/1024).toFixed(1) + ' MB'; }
  function dayDiffFromNow(ts){
    const d = ts && ts.toDate ? ts.toDate() : null;
    if(!d) return null;
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startThat = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((startToday - startThat) / 86400000);
  }
  function dayBucket(ts){
    const dayDiff = dayDiffFromNow(ts);
    if(dayDiff === 0) return 'today';
    if(dayDiff === 1) return 'yesterday';
    return 'earlier';
  }
  function formatDayStamp(ts){
    const dayDiff = dayDiffFromNow(ts);
    if(dayDiff === null) return '';
    if(dayDiff === 0) return 'Today';
    if(dayDiff === 1) return 'Yesterday';
    try{
      const d = ts && ts.toDate ? ts.toDate() : null;
      if(!d) return '';
      return d.toLocaleDateString([], {weekday:'short', month:'short', day:'numeric'});
    }catch(e){ return ''; }
  }
  function formatClock(ts){
    try{
      const d = ts && ts.toDate ? ts.toDate() : null;
      if(!d) return '';
      return d.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
    }catch(e){ return ''; }
  }
  function formatTime(ts){
    try{
      const d = ts && ts.toDate ? ts.toDate() : null;
      if(!d) return '';
      const dayDiff = dayDiffFromNow(ts);
      if(dayDiff === 0) return d.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
      if(dayDiff === 1) return d.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
      if(dayDiff > 1 && dayDiff < 7) return d.toLocaleDateString([], {weekday:'short'});
      return d.toLocaleDateString([], {month:'short', day:'numeric'});
    }catch(e){ return ''; }
  }
  function emptyMarkup(title, hint, isBig){
    return '<div class="livechat-empty' + (isBig ? ' big' : '') + '">' +
      '<span class="livechat-empty-icon"><i class="bi bi-chat-dots"></i></span>' +
      (title ? '<strong>' + esc(title) + '</strong>' : '') +
      (hint ? '<span>' + esc(hint) + '</span>' : '') +
      '</div>';
  }
  function esc(value){ return String(value == null ? '' : value).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]; }); }
})();

// Keep reply composer visible and provide a one-click jump to the newest message.
(function(){
  function initScrollHelper(){
    const thread=document.querySelector('.livechat-room-thread');
    const box=document.getElementById('livechatMessages');
    if(!thread||!box||thread.querySelector('.livechat-scroll-bottom')) return;
    const btn=document.createElement('button');
    btn.type='button';btn.className='livechat-scroll-bottom';btn.title='Scroll to latest message';btn.setAttribute('aria-label','Scroll to latest message');
    btn.innerHTML='<i class="bi bi-arrow-down"></i>';
    thread.appendChild(btn);
    const nearBottom=()=>box.scrollHeight-box.scrollTop-box.clientHeight<90;
    const update=()=>btn.classList.toggle('show',!nearBottom()&&box.scrollHeight>box.clientHeight+40);
    btn.addEventListener('click',()=>box.scrollTo({top:box.scrollHeight,behavior:'smooth'}));
    box.addEventListener('scroll',update,{passive:true});
    new MutationObserver(function(){
      const shouldFollow=box.dataset.followLatest!=='false';
      if(shouldFollow||nearBottom()) requestAnimationFrame(()=>box.scrollTo({top:box.scrollHeight,behavior:'smooth'}));
      requestAnimationFrame(update);
    }).observe(box,{childList:true,subtree:true});
    box.addEventListener('wheel',()=>{box.dataset.followLatest=nearBottom()?'true':'false'},{passive:true});
    box.addEventListener('touchmove',()=>{box.dataset.followLatest=nearBottom()?'true':'false'},{passive:true});
    btn.addEventListener('click',()=>{box.dataset.followLatest='true'});
    update();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initScrollHelper);else initScrollHelper();
})();
