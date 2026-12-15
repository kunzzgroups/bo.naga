(function(){
  'use strict';

  if (window.__BO_OPERATION_GLOBAL_NOTIFICATION__) return;
  window.__BO_OPERATION_GLOBAL_NOTIFICATION__ = true;

  // Each wallet event uses the current admin/merchant sound preference.
  var KINDS = ['deposit','withdraw'];
  var POLL_INTERVAL_MS = 1000;
  var ADMIN_ID = String(window.BO_AUTH?.user?.()?.id || window.BO_AUTH?.user?.()?.adminId || '');
  var BRAND_ID = Number(localStorage.getItem('bo_active_brand_id') || 1) || 1;
  var LEADER_KEY = 'bo_operation_notification_leader_v1_b' + BRAND_ID;
  var LEADER_TTL_MS = 3500;
  var TAB_ID = 'bo-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  var wakeWorker = null;
  var REPEAT_INTERVAL_MS = 5000;
  var LOGIN_MARKER_KEY = 'bo_operation_login_marker';
  var STATE_KEY = 'bo_operation_notification_state_v5_b' + BRAND_ID;
  var PENDING_KEY = 'bo_operation_notification_pending_v5_b' + BRAND_ID;
  var SESSION_KEY = 'bo_operation_notification_session_v5_b' + BRAND_ID;
  var PLAY_LOCK_KEY = 'bo_operation_notification_play_lock_v5_b' + BRAND_ID;

  var audioMap = {};
  var queued = [];
  var lastPlayed = '';
  var lastPlayAt = {};
  var playing = false;
  var pollTimer = null;
  var repeatTimer = null;
  var busy = false;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // Respect the same database-driven menu assignments used by BO_AUTH.
  // A global header script must never grant notification audio by itself.
  function mayNotify(kind){
    if (!window.BO_AUTH || !BO_AUTH.token() || !ADMIN_ID || String(BO_AUTH.user()?.id||BO_AUTH.user()?.adminId||'')!==ADMIN_ID || Number(localStorage.getItem('bo_active_brand_id') || 1) !== BRAND_ID) return false;
    var user = BO_AUTH.user && BO_AUTH.user();
    var menus = BO_AUTH.allowedMenus && BO_AUTH.allowedMenus(user);
    if (!Array.isArray(menus)) return false;
    return menus.some(function(menu){
      var url = String(menu.url || '').split(/[?#]/)[0].split('/').pop().toLowerCase();
      return url === (kind === 'deposit' ? 'member-deposit.html' : 'member-withdraw.html');
    });
  }
  function mayNotifyWallet(){ return KINDS.some(mayNotify); }
  function enforceWalletPermission(){
    if (mayNotifyWallet()) return true;
    stopAudio('wallet');
    queued = [];
    releaseLeader();
    return false;
  }

  function init(){
    if (!window.BO_AUTH || !window.API_CONFIG || !BO_AUTH.token() || !mayNotifyWallet()) return;
    // SPA replay re-dispatches DOMContentLoaded; this leaks a Worker, a setInterval and
    // document/window listeners, so init once. Guard sits AFTER the session check above so
    // a first call that had no token yet does not burn the one attempt.
    if(window.__BO_OPERATION_INITED) return; window.__BO_OPERATION_INITED=1;
    installUnlock();
    bindHeaderAcknowledgement();
    check(true);
    startBackgroundPolling();
    repeatTimer = window.setInterval(repeatPendingSounds, REPEAT_INTERVAL_MS);
    window.addEventListener('storage', handleSharedNotificationState);
    try {
      if ('BroadcastChannel' in window) {
        window.__BO_NOTIFY_CHANNEL__ = new BroadcastChannel('bo-operation-notifications-b' + BRAND_ID);
        window.__BO_NOTIFY_CHANNEL__.onmessage = function(ev){ var m=ev&&ev.data;if(m&&m.type==='counts'&&m.counts){writeJson(STATE_KEY,m.counts);updateHeader(m.counts);} repeatPendingSounds(); };
      }
    } catch(e){}
    window.addEventListener('beforeunload', function(){
      stopAudio('wallet');
      if (pollTimer) clearInterval(pollTimer);
      if (wakeWorker) { try { wakeWorker.terminate(); } catch(e){} wakeWorker = null; }
      if (repeatTimer) clearInterval(repeatTimer);
      try { if (window.__BO_NOTIFY_CHANNEL__) window.__BO_NOTIFY_CHANNEL__.close(); } catch(e){}
      releaseLeader();
    });
  }



  function readLeader(){try{return JSON.parse(localStorage.getItem(LEADER_KEY)||'null');}catch(e){return null;}}
  function isLeader(){
    var now=Date.now(),x=readLeader();
    if(!x||x.owner===TAB_ID||now-Number(x.time||0)>LEADER_TTL_MS){
      try{localStorage.setItem(LEADER_KEY,JSON.stringify({owner:TAB_ID,time:now}));x=readLeader();}catch(e){}
    }
    return !!(x&&x.owner===TAB_ID);
  }
  function touchLeader(){if(isLeader())try{localStorage.setItem(LEADER_KEY,JSON.stringify({owner:TAB_ID,time:Date.now()}));}catch(e){} }
  function releaseLeader(){try{var x=readLeader();if(x&&x.owner===TAB_ID)localStorage.removeItem(LEADER_KEY);}catch(e){}}
  function leaderTick(){if(!enforceWalletPermission())return;if(!isLeader()){stopAudio('wallet');return;}touchLeader();check(false);}
  function startBackgroundPolling(){
    // Only one BO tab polls the API. Other tabs receive counts through BroadcastChannel/localStorage.
    // This prevents N open BO tabs from multiplying notification DB traffic N times.
    try{
      var code = "setInterval(function(){postMessage('tick')}," + POLL_INTERVAL_MS + ");";
      var blob = new Blob([code], {type:'application/javascript'});
      wakeWorker = new Worker(URL.createObjectURL(blob));
      wakeWorker.onmessage = leaderTick;
    }catch(e){wakeWorker=null;}
    if(!wakeWorker)pollTimer=window.setInterval(leaderTick,POLL_INTERVAL_MS);
  }

  function handleSharedNotificationState(e){
    if (!e || (e.key !== PENDING_KEY && e.key !== STATE_KEY)) return;
    // If another BO tab detects a new request, this tab can also attempt the sound.
    // This is especially useful when the detecting tab has no usable audio permission.
    repeatPendingSounds();
  }

  function broadcastRefresh(counts){
    try{if(window.__BO_NOTIFY_CHANNEL__)window.__BO_NOTIFY_CHANNEL__.postMessage({type:'counts',at:Date.now(),counts:counts});}catch(e){}
  }

  function todayKey(){
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }

  function endpoint(key){ return API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS[key]; }

  async function fetchJson(url){
    var res = await fetch(url, {headers: Object.assign({}, BO_AUTH.authHeader()), cache:'no-store'});
    var json = await res.json().catch(function(){ return {}; });
    if (!res.ok || json.status === 'error') throw new Error(json.message || 'Request failed');
    return json;
  }

  function normalizeIds(value){
    return Array.isArray(value) ? value.map(function(id){ return String(id); }).filter(Boolean) : [];
  }

  function hasNewRequestIds(nextIds, prevIds){
    if (!Array.isArray(nextIds) || !nextIds.length) return false;
    if (!Array.isArray(prevIds)) return false;
    var oldSet = new Set(prevIds.map(String));
    return nextIds.some(function(id){ return !oldSet.has(String(id)); });
  }

  async function getCounts(){
    var json = await fetchJson(endpoint('OPERATION_NOTIFICATION_SUMMARY') + '?_boNotifyTs=' + Date.now());
    var data = (json && json.data) || {};
    return {
      date: String(data.date || todayKey()),
      members: Number(data.members || data.newMembersToday || 0) || 0,
      deposit: Number(data.deposit || data.depositPendingCount || 0) || 0,
      withdraw: Number(data.withdraw || data.withdrawPendingCount || 0) || 0,
      depositIds: normalizeIds(data.depositIds || data.latestDepositIds),
      withdrawIds: normalizeIds(data.withdrawIds || data.latestWithdrawIds)
    };
  }

  function readJson(key, fallback){
    try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)); }
    catch(e){ return fallback; }
  }

  function writeJson(key, value){
    try { localStorage.setItem(key, JSON.stringify(value)); } catch(e){}
  }

  function currentLoginMarker(){
    return sessionStorage.getItem(LOGIN_MARKER_KEY) || localStorage.getItem(LOGIN_MARKER_KEY) || 'legacy-session';
  }

  function getPending(){
    var p = readJson(PENDING_KEY, {});
    return {deposit:!!p.deposit,withdraw:!!p.withdraw};
  }

  function setPending(kind, value){
    var p = getPending();
    p[kind] = !!value;
    writeJson(PENDING_KEY, p);
    if (!value){removeQueued(kind);delete lastPlayAt[kind];}
  }

  function isNewLoginSession(){
    return localStorage.getItem(SESSION_KEY) !== currentLoginMarker();
  }

  function markSessionInitialized(){
    try { localStorage.setItem(SESSION_KEY, currentLoginMarker()); } catch(e){}
  }

  async function check(initial){
    if (!enforceWalletPermission()) return;
    if (busy) return;
    busy = true;
    try{
      var next = await getCounts();
      if(!enforceWalletPermission())return;
      var prev = readJson(STATE_KEY, {});
      var newLogin = isNewLoginSession();

      KINDS.forEach(function(kind){
        if (!mayNotify(kind) || next[kind] <= 0){ setPending(kind,false); stopAudio(kind); return; }
        if (newLogin || (!initial && (hasNewRequestIds(next[kind+'Ids'],prev[kind+'Ids']) || next[kind]>Number(prev[kind]||0)))) setPending(kind,true);
      });
      if(newLogin) markSessionInitialized();

      writeJson(STATE_KEY, next);
      broadcastRefresh(next);
      updateHeader(next);
      repeatPendingSounds();
    }catch(e){
      console.warn('[Operation notification] counter check failed:', e && e.message ? e.message : e);
    }finally{
      busy = false;
    }
  }

  function updateHeader(counts){
    document.querySelectorAll('[data-header-new-members]').forEach(function(el){ el.textContent = counts.members.toLocaleString(); });
    document.querySelectorAll('[data-header-pending-deposit]').forEach(function(el){ el.textContent = counts.deposit.toLocaleString(); });
    document.querySelectorAll('[data-header-pending-withdraw]').forEach(function(el){ el.textContent = counts.withdraw.toLocaleString(); });
    // Publish the same realtime snapshot to an already-open transaction page.
    // Header notification and table data previously ran independently, so the
    // badge/sound could update while Withdraw stayed stale until manual refresh.
    try { document.dispatchEvent(new CustomEvent('bo:operation-counts', {detail:counts})); } catch(e){}
  }

  function bindHeaderAcknowledgement(){
    document.addEventListener('click', function(e){
      var link = e.target.closest && e.target.closest('[data-operation-notification-ack]');
      if (!link) return;
      var kind = link.getAttribute('data-operation-notification-ack');
      if (kind === 'wallet') {
        var href=String(link.getAttribute('href')||'');
        kind=href.indexOf('member-deposit.html')>=0?'deposit':href.indexOf('member-withdraw.html')>=0?'withdraw':'';
      }
      if (KINDS.indexOf(kind)>=0){setPending(kind,false);stopAudio(kind);}
    }, true);
  }

  function repeatPendingSounds(){
    if (!enforceWalletPermission()) return;
    // Exactly one BO tab is allowed to own notification audio. Counts are still
    // broadcast to every open tab, but background tabs must never replay the sound.
    if (!isLeader()) { stopAudio('wallet'); return; }
    var pending = getPending();
    KINDS.slice().sort(function(a,b){return a===lastPlayed?1:b===lastPlayed?-1:0;}).forEach(function(kind){if(pending[kind]&&mayNotify(kind))queueSound(kind);else stopAudio(kind);});
  }

  function getAudio(kind){
    var source=window.BO_NOTIFICATION_SOUNDS ? BO_NOTIFICATION_SOUNDS.source(kind) : null;
    if(audioMap[kind]&&audioMap[kind].source!==source){stopAudio(kind);delete audioMap[kind];}
    if(!source)return null;
    if(!audioMap[kind]){var player=new Audio(source);player.preload='auto';player.source=source;audioMap[kind]=player;}
    return audioMap[kind];
  }
  document.addEventListener('bo:notification-sounds-changed',function(){stopAudio('wallet');audioMap={};lastPlayAt={};});

  function installUnlock(){
    var unlock = function(){ unlockAudio(); };
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    document.addEventListener('touchstart', unlock, true);
    window.addEventListener('focus', function(){ unlockAudio(); if(isLeader())check(false);else{var c=readJson(STATE_KEY,null);if(c)updateHeader(c);} repeatPendingSounds(); });
    document.addEventListener('visibilitychange', function(){ if(!document.hidden){if(isLeader())check(false);else{var c=readJson(STATE_KEY,null);if(c)updateHeader(c);}} });
  }

  // Approval/rejection pages dispatch this after the backend action succeeds so the
  // notification state is reconciled immediately instead of waiting for the next interval.
  document.addEventListener('bo:wallet-request-updated', function(){
    stopAudio('wallet');
    window.setTimeout(function(){ check(false); }, 25);
  });

  window.BO_OPERATION_NOTIFICATION_CONTROL = {
    refresh: function(){ window.setTimeout(function(){ if(isLeader())check(false);else{var c=readJson(STATE_KEY,null);if(c)updateHeader(c);} }, 0); },
    stopWalletAudio: function(){ stopAudio('wallet'); }
  };

  function unlockAudio(){
    if (!enforceWalletPermission()) return;
    repeatPendingSounds();
  }

  function removeQueued(kind){
    queued = queued.filter(function(item){ return item !== kind; });
  }

  function stopAudio(kind){
    if(kind==='wallet'){KINDS.forEach(stopAudio);return;}
    removeQueued(kind);
    var player = audioMap[kind];
    if (player){
      try { player.pause(); player.currentTime = 0; } catch(e){}
    }
  }

  function queueSound(kind){
    if (!mayNotify(kind) || Date.now()-Number(lastPlayAt[kind]||0)<REPEAT_INTERVAL_MS || !getAudio(kind)) return;
    if (queued.indexOf(kind) === -1) queued.push(kind);
    if (isLeader()) flushQueue();
  }

  function claimPlay(kind){
    var now = Date.now();
    try{
      var lock = readJson(PLAY_LOCK_KEY, {});
      if (lock.kind === kind && lock.owner !== TAB_ID && now - Number(lock.time || 0) < REPEAT_INTERVAL_MS - 500) return false;
      writeJson(PLAY_LOCK_KEY, {kind:kind,time:now,owner:TAB_ID});
      // localStorage writes are synchronous, but another tab can race between the
      // read and write. Re-read and only play if this tab still owns the lock.
      lock = readJson(PLAY_LOCK_KEY, {});
      if (lock.kind !== kind || lock.owner !== TAB_ID) return false;
    }catch(e){}
    return true;
  }

  function releasePlayLock(kind){
    try{
      var lock = readJson(PLAY_LOCK_KEY, {});
      if (lock.kind === kind && lock.owner === TAB_ID) localStorage.removeItem(PLAY_LOCK_KEY);
    }catch(e){}
  }

  function flushQueue(){
    if (!queued.length || !isLeader() || playing) return;
    if(KINDS.some(function(k){var a=audioMap[k];return a&&!a.paused&&!a.ended;}))return;
    var kind = queued.shift();
    if (!getPending()[kind]||!mayNotify(kind)||Date.now()-Number(lastPlayAt[kind]||0)<REPEAT_INTERVAL_MS) return flushQueue();
    if (!isLeader() || !claimPlay(kind)) return;
    playing=true;
    play(kind).then(function(played){
      playing=false;if(played){lastPlayed=kind;lastPlayAt[kind]=Date.now();}
      // Do not let a background tab that Chrome blocked from autoplay silence all other BO tabs.
      if (!played) releasePlayLock(kind);
      if (queued.length) setTimeout(flushQueue, 350);
    });
  }

  function play(kind){
    if (!enforceWalletPermission()) return Promise.resolve(false);
    return new Promise(function(resolve){
      try{
        var player = getAudio(kind);
        if (!player || !isLeader() || !getPending()[kind] || !mayNotify(kind)) { resolve(false); return; }
        // Do not restart an audible notification while its previous playback is active.
        if (!player.paused && !player.ended) { resolve(true); return; }
        player.currentTime = 0;
        player.muted = false;
        var p = player.play();
        if (p && p.then) p.then(function(){ if(!mayNotify(kind)||!getPending()[kind]||!isLeader()){stopAudio(kind);resolve(false);return;} resolve(true); }).catch(function(){ resolve(false); });
        else resolve(true);
      }catch(e){ resolve(false); }
    });
  }
})();
