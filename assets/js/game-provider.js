(function () {
/* This media-URL helper (added at column 0 by main's "Fixed game provider ui bugs", b4cc4b3a) lives
   inside the wrapper on purpose: at column 0 the file no longer *looked* wrapped to
   scripts/check-global-collisions.js, whose line scan then read the six column-0 `const`s below -
   which are genuinely inside this IIFE - as globals, and failed the guard for every commit in the
   repo (measured on origin/main itself). Inside, the file starts with `(function () {` and ends with
   `})();`, which is the shape that test wants; nothing else changes. */
function normalizeProviderMediaUrl(value) {
  if (typeof value !== 'string') return value;
  return value.replace(/^(https?:)?\/\/static\.titanxgaming\.com(?=[:/?#]|$)/i,
    (_, scheme) => (scheme || 'https:') + '//static.titanx7.com');
}
function adminApi(pathKey) { return API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS[pathKey]; }
/* i18n: messages assembled from pieces can't match the zh-CN dictionary whole, so the English
   template goes through MainI18n first and the values are filled in after. English mode is unchanged. */
const tr = s => (window.MainI18n && typeof window.MainI18n.translate === 'function') ? window.MainI18n.translate(s) : s;
const trf = (s, vals) => tr(s).replace(/\{(\w+)\}/g, (m, k) => (vals && Object.prototype.hasOwnProperty.call(vals, k)) ? String(vals[k]) : m);
function escapeHtml(value) { return String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;'); }
function statusPill(value) { const active = Number(value) === 1; return `<span class="slider-pill ${active ? 'active' : 'inactive'}"><i class="bi ${active ? 'bi-check-circle' : 'bi-pause-circle'}"></i>${active ? 'Active' : 'Inactive'}</span>`; }
async function fetchJson(url, options) { const res = await fetch(url, options); const json = await res.json().catch(() => ({})); if (!res.ok || json.status === 'error') throw new Error(json.message || 'Request failed'); return json; }

const PROVIDER_API = { list: adminApi('GAME_PROVIDER_LIST'), create: adminApi('GAME_PROVIDER_CREATE'), update: adminApi('GAME_PROVIDER_UPDATE'), delete: adminApi('GAME_PROVIDER_DELETE') };
const GAME_API_PROVIDER = { list: adminApi('GAME_LIST') };
const CATEGORY_API = { list: adminApi('GAME_CATEGORY_LIST') };
const WALLET_API = {
  createPlayer: adminApi('PROVIDER_WALLET_CREATE_PLAYER'),
  balance: adminApi('PROVIDER_WALLET_BALANCE'),
  deposit: adminApi('PROVIDER_WALLET_DEPOSIT'),
  withdraw: adminApi('PROVIDER_WALLET_WITHDRAW'),
  launchSport: adminApi('PROVIDER_WALLET_LAUNCH_SPORT'),
  apiPreview: adminApi('PROVIDER_WALLET_API_PREVIEW'),
  mainBalance: adminApi('MEMBER_WALLET_BALANCE'),
  mainAdjust: adminApi('MEMBER_WALLET_ADJUST'),
  pullLogDebug: adminApi('LIVE22_PULL_LOG_DEBUG')
};
const PROVIDER_GAME_API = { sync: adminApi('PROVIDER_GAME_SYNC'), sharedSync: API_CONFIG.BASE_URL + '/admin/provider-game/shared-sync', debug: adminApi('PROVIDER_GAME_DEBUG') };
const CALLBACK_API = { previewBase: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.PROVIDER_CALLBACK_PREVIEW, report: adminApi('WALLET_LEDGER_SUMMARY') };

(function(){
  const form = document.getElementById('providerForm');
  const list = document.getElementById('providerList');
  const isFormPage = !!form;
  const isListPage = !!list;
  if (!isFormPage && !isListPage) return;
  let tenantMode=false; let tenantContextLoaded=false;
  const integrationCatalogCode=new URLSearchParams(window.location.search).get("integration");
  let integrationReady=false;
  const empty = document.getElementById('providerEmpty'), statusBox = document.getElementById('providerStatusBox');
  const providerSearchInput = document.getElementById('providerSearchInput');
  const CREATE_PAGE = 'game-provider-create.html';
  const LIST_PAGE = 'game-provider.html';
  /* Where the operator was when they pressed Edit, so the list can come back to it (see
     rememberListPosition / restoreListPosition at the bottom of this file). */
  var pendingRestoreEarly = null;
  /* The last painted list, so a return can draw it synchronously instead of showing skeletons while the API
     answers again. Only the fields the list renders are kept (the whole provider objects are ~40 items). */
  const SNAP_KEY = 'bo_gp_list_snapshot_v4:' + (window.BO_BRAND ? BO_BRAND.activeId() + ':' + (BO_BRAND.isMaster()?'master':'tenant') : 'unknown');
  var snapshotPainted = false;
  function saveListSnapshot(){
    if(!isListPage || !rows.length) return;
    try{ sessionStorage.setItem(SNAP_KEY, JSON.stringify({ at: Date.now(), rows: rows, categories: categories })); }catch(e){}
  }
  function readListSnapshot(){
    try{
      var snap = JSON.parse(sessionStorage.getItem(SNAP_KEY) || 'null');
      if(!snap || !Array.isArray(snap.rows) || !snap.rows.length) return null;
      if(Date.now() - Number(snap.at || 0) > 10 * 60 * 1000) return null;
      return snap;
    }catch(e){ return null; }
  }
  var formPaintedFromSnapshot = false;
  /* Edit form: fill from the snapshot before the list request goes out. */
  function paintFormFromSnapshotIfEdit(){
    if(!isFormPage || !form) return false;
    var editId = new URLSearchParams(window.location.search).get('id');
    if(!editId) return false;
    var snap = readListSnapshot();
    if(!snap) return false;
    var item = snap.rows.find(function(r){ return String(r.id) === String(editId); });
    if(!item) return false;
    if(Array.isArray(snap.categories) && snap.categories.length) categories = snap.categories;
    renderCategoryOptions(item.categoryIds || '');
    edit(item);
    formPaintedFromSnapshot = true;
    /* the operator typing before the network answers must not be overwritten by the refresh below */
    form.addEventListener('input', function(){ formPaintedFromSnapshot = false; }, { once: true });
    return true;
  }

  /* Paints the snapshot before the first fetch when this load is a return from the edit form. */
  function paintFromSnapshotIfReturn(){
    if(!isListPage) return false;
    var saved = pendingRestoreEarly || readPendingReturn();
    if(!saved) return false;
    var snap = readListSnapshot();
    if(!snap) return false;
    rows = snap.rows;
    if(Array.isArray(snap.categories) && snap.categories.length) categories = snap.categories;
    snapshotPainted = true;
    render();
    return true;
  }
  /* Any visit: the provider list takes ~1.3 s (681 KB) on live, so the last list this tab drew is shown at once
     (dimmed, buttons held) while load() fetches the live one. */
  function paintFromSnapshotAny(){
    if(!isListPage || rows.length) return false;
    var snap = readListSnapshot();
    if(!snap) return false;
    rows = snap.rows;
    if(Array.isArray(snap.categories) && snap.categories.length) categories = snap.categories;
    render();
    if(window.BO_SWR && list) BO_SWR.stale(list, true);
    return true;
  }
  const RETURN_KEY = 'bo_gp_list_return';
  /* A return to this list is positioned by us, not by the browser's own restore - the two would otherwise
     both run and the second one is visible as a jump. */
  try{
    if(isListPage && sessionStorage.getItem(RETURN_KEY)){
      pendingRestoreEarly = JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
      if('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    }
  }catch(e){}
  function rememberListPosition(id){
    try{
      sessionStorage.setItem(RETURN_KEY, JSON.stringify({ id: String(id || ''), y: Math.round(window.scrollY || 0) }));
    }catch(e){}
  }
  /* The list is the page the form was opened from -> go back, so the browser restores that entry with its
     scroll position instead of loading the list again from the top. A direct visit to the form has no list
     entry behind it, and then the plain navigation is still the right move. */
  function backToListAndRefresh(){
    var ref = '';
    try{ ref = String(document.referrer || ''); }catch(e){}
    var fromList = /\/game-provider\.html(?:[?#]|$)/.test(ref);
    if(fromList && window.history.length > 1){
      try{ window.history.back(); return; }catch(e){}
    }
    window.location.href = LIST_PAGE + '?saved=1';
  }

  /* Coming back from the edit form through the back/forward cache: the document is the one that was left, so
     it still shows the pre-edit data but its scroll offset is exactly where the operator was. Refresh the
     rows in place (no navigation, no scroll change) and ring the card that was just edited. */
  var editedCardId = '';
  function ringEditedCard(){
    if(!isListPage || !editedCardId) return;
    var card = list.querySelector('.provider-card[data-provider-id="' + String(editedCardId).replace(/"/g, '\\"') + '"]');
    editedCardId = '';
    if(!card) return;
    card.classList.add('is-returned');
    setTimeout(function(){ card.classList.remove('is-returned'); }, 2600);
  }
  if(window.__boGpPageshow) window.removeEventListener('pageshow', window.__boGpPageshow);
  window.__boGpPageshow = function(e){
    if(!isListPage || !e.persisted) return;
    var y = window.scrollY || 0;
    try{
      var saved = JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
      if(saved && saved.id) editedCardId = String(saved.id);
    }catch(err){}
    /* Refresh the rows behind the operator's back: if the answer is the same as what is on screen, nothing is
       re-rendered (no blink) - only the edited card is ringed. */
    Promise.resolve(fetchProviderData()).then(function(fresh){
      var same = JSON.stringify(fresh.rows) === JSON.stringify(rows);
      if(!same){
        rows = fresh.rows;
        categories = fresh.categories;
        render();
      }
      window.scrollTo({ top: y, left: 0, behavior: 'instant' });
      requestAnimationFrame(function(){ window.scrollTo({ top: y, left: 0, behavior: 'instant' }); });
      ringEditedCard();
    }).catch(function(){
      window.scrollTo({ top: y, left: 0, behavior: 'instant' });
      ringEditedCard();
    });
  };
  window.addEventListener('pageshow', window.__boGpPageshow);

  var pendingRestore = null;
  function readPendingReturn(){
    if(!isListPage) return null;
    try{ return JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null'); }catch(e){ return null; }
  }
  /* Positions the page before anything is shown (the document is hidden by `gp-restoring`), and puts it exactly
     where the operator left it - the saved offset is re-applied at the final layout (window load), because an
     earlier attempt is clamped by a shorter document while the rows are still skeletons. */
  function restoreListPosition(){
    /* a swap keeps this document (and its shell) alive, so only the content frame is hidden */
    var reveal = function(){
      document.documentElement.classList.remove('gp-restoring');
      document.documentElement.classList.remove('gp-restoring-frame');
    };
    var saved = pendingRestore || pendingRestoreEarly || readPendingReturn();
    if(!saved){ reveal(); return; }
    try{ sessionStorage.removeItem(RETURN_KEY); }catch(e){}
    var targetY = Math.max(0, Number(saved.y || 0));
    var place = function(){
      try{ window.scrollTo({ top: targetY, left: 0, behavior: 'instant' }); }
      catch(e){ window.scrollTo(0, targetY); }
    };
    place();
    requestAnimationFrame(place);
    var ringed = false;
    var finish = function(){
      place();
      requestAnimationFrame(function(){
        place();
        if(!ringed && saved.id){
          var card = list.querySelector('.provider-card[data-provider-id="' + String(saved.id).replace(/"/g, '\\"') + '"]');
          if(card){
            ringed = true;
            card.classList.add('is-returned');
            setTimeout(function(){ card.classList.remove('is-returned'); }, 2600);
          }
        }
        reveal();
      });
    };
    if(document.readyState === 'complete') setTimeout(finish, 60);
    else window.addEventListener('load', finish, { once: true });
    /* nothing may leave the document hidden, whatever happens above */
    /* show the page fast: a blank screen reads as "back did not switch" (owner), so the cap is short and
       positions once more before it lifts the curtain */
    setTimeout(function(){ place(); reveal(); }, 320);
  }
  function editPageUrl(id){ return CREATE_PAGE + (id ? ('?id=' + encodeURIComponent(id)) : ''); }
  const ids = ['providerId','providerCode','providerName','providerType','providerCategoryIds','providerImageUrl','providerBrandImageUrl','walletMode','settlementCostPercent','settlementCostBasis','integrationType','httpMethod','currency','apiBaseUrl','operatorId','secretKey','keyEnvironment','boLoginUrl','boUsername','boPassword','providerVariables','apiActionConfigs','signatureType','signatureOutputCase','signatureTemplate','ukeyLength','ukeyPrefix','ukeyStaticValue','createPlayerPath','balancePath','depositPath','withdrawPath','launchPath','gameListPath','createPlayerRequestTemplate','balanceRequestTemplate','depositRequestTemplate','withdrawRequestTemplate','launchRequestTemplate','gameListRequestTemplate','responseBalancePath','responseLaunchUrlPath','responseGameListPath','responseGameCodePath','responseGameNamePath','responseGameImagePath','gameImageApiUrlTemplate','gameImageRemoteApiUrlTemplate','gameImageRemoteApiHttpMethod','gameImageRemoteApiRequestTemplate','gameImageRemoteApiResponsePath','gameImageFallbackUrlTemplate','frontendGameFallbackImageUrl','responseGameCategoryPath','responseSuccessPath','responseSuccessValue','responseErrorMessagePath','callbackMemberPath','callbackGameCodePath','callbackBetIdPath','callbackTxIdPath','callbackBetAmountPath','callbackWinAmountPath','callbackValidBetAmountPath','callbackRoundIdPath','callbackStatusPath','callbackEventTypePath','callbackSignaturePath','callbackSuccessResponse','callbackDuplicateResponse','sortOrder','providerStatus'];
  const el = Object.fromEntries(ids.map(id => [id, document.getElementById(id)]));
  const title = document.getElementById('providerFormTitle'), saveBtn = document.getElementById('saveProviderBtn'), resetBtn = document.getElementById('resetProviderBtn');
  const toggleApiDebugToolsBtn = document.getElementById('toggleApiDebugToolsBtn');
  const apiDebugToolsModal = document.getElementById('apiDebugToolsModal');
  const closeApiDebugToolsBtn = document.getElementById('closeApiDebugToolsBtn');
  const walletFlow = document.getElementById('walletFlow');
  const gameOpenMode=document.getElementById('gameOpenMode');
  function readGameMode(configs){return String(configs?.LAUNCH?.gameOpenMode||configs?.LAUNCH?.game_open_mode||'SHELL').toUpperCase()==='DIRECT'?'DIRECT':'SHELL';}
  function setGameMode(configs,mode){
    if(mode==='DIRECT'){if(configs.LAUNCH!=null&&(typeof configs.LAUNCH!=='object'||Array.isArray(configs.LAUNCH)))throw new Error('LAUNCH config must be an object');configs.LAUNCH=Object.assign({},configs.LAUNCH,{gameOpenMode:'DIRECT'});delete configs.LAUNCH.game_open_mode;}
    else if(configs.LAUNCH&&typeof configs.LAUNCH==='object'&&!Array.isArray(configs.LAUNCH)){delete configs.LAUNCH.gameOpenMode;delete configs.LAUNCH.game_open_mode;}
    return configs;
  }
  const withdrawNegativeAmount = document.getElementById('withdrawNegativeAmount');
  const pullLogTimingEnabled = document.getElementById('pullLogTimingEnabled');
  const pullLogWindowValue = document.getElementById('pullLogWindowValue');
  const pullLogWindowUnit = document.getElementById('pullLogWindowUnit');
  const pullLogEndDelaySeconds = document.getElementById('pullLogEndDelaySeconds');
  const pullLogTimezone = document.getElementById('pullLogTimezone');
  const pullLogDateTimeFormat = document.getElementById('pullLogDateTimeFormat');
  const walletProviderCode = document.getElementById('walletProviderCode'), walletStatusBox = document.getElementById('walletStatusBox'), walletResult = document.getElementById('walletResult');
  let rows = [];
  let categories = [];
  const walletRequestsInFlight = new Set();
  function lockWalletInputs(){
    const fields=[walletProviderCode,debugCurrencySelect,document.getElementById('walletMemberId'),document.getElementById('walletAmount'),document.getElementById('walletGameCode')].filter(Boolean).map(el=>[el,el.disabled]);
    fields.forEach(([el])=>{el.disabled=true;});
    return ()=>fields.forEach(([el,disabled])=>{el.disabled=disabled;});
  }
  const walletButtonState = new Map();
  function setWalletActionBusy(action, busy){
    if(busy){
      document.querySelectorAll('[data-wallet-action]').forEach(btn=>{
        if(!walletButtonState.has(btn))walletButtonState.set(btn,btn.disabled);
        btn.disabled=true;
      });
    }else{
      walletButtonState.forEach((disabled,btn)=>{btn.disabled=disabled;});
      walletButtonState.clear();
    }
  }
  function setStatus(message, type){ const cls = 'upload-status' + (type ? ' ' + type : ''); if(statusBox){ statusBox.textContent = message || ''; statusBox.className = cls; } const top=document.getElementById('providerStatusBoxTop'); if(top){ top.textContent=message||''; top.className=cls; } }
  function setBusy(busy){ if(!saveBtn) return; saveBtn.disabled = busy; saveBtn.innerHTML = busy ? '<i class="bi bi-hourglass-split"></i> Saving...' : '<i class="bi bi-check2"></i> Save Provider'; }
  function prettyJsonText(value){
    if(value === undefined || value === null || value === '') return '';
    try{
      const parsed = typeof value === 'string' ? JSON.parse(value) : value;
      if(parsed && typeof parsed === 'object') return JSON.stringify(parsed, null, 2);
    } catch(_){}
    return String(value);
  }
  function parseActionConfigs(){
    const raw = (el.apiActionConfigs && el.apiActionConfigs.value || '').trim();
    if(!raw) return {};
    const parsed = JSON.parse(raw);
    if(!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error('API Action Configs must be a JSON object.');
    return parsed;
  }
  function syncWalletFlowToJson(){
    if(!walletFlow || !el.apiActionConfigs) return;
    const configs = parseActionConfigs();
    const value = String(walletFlow.value || 'TRANSFER_BEFORE_LAUNCH').trim().toUpperCase();
    if(gameOpenMode)setGameMode(configs,gameOpenMode.value);
    if(value === 'TRANSFER_BEFORE_LAUNCH') delete configs.walletFlow;
    else configs.walletFlow = value;
    el.apiActionConfigs.value = Object.keys(configs).length ? JSON.stringify(configs, null, 2) : '';
  }
  const logoutFlagKeys=['logoutBeforeExitBalance','logout_before_exit_balance','providerLogoutBeforeSettlement','provider_logout_before_settlement'];
  function logoutFlag(config){return ['true','1','yes','y','on','enabled'].includes(String(logoutFlagKeys.map(k=>config[k]).find(v=>v!==undefined&&v!==null)??'').toLowerCase());}
  function writeLogoutFlag(config,on){for(const key of logoutFlagKeys)delete config[key];config.logoutBeforeExitBalance=on;return config;}
  function confirmLogoutFlag(){return window.confirm('Only enable after testing this exact provider and currency: LOGOUT must terminate play, and live balance must be safe to settle. Confirm verification?');}
  const kickLogoutVerified=document.getElementById('kickLogoutVerified');
  function syncKickFlagFromJson(){if(!kickLogoutVerified)return;try{kickLogoutVerified.value=logoutFlag(parseActionConfigs())?'1':'0';}catch(_){kickLogoutVerified.value='0';}}
  kickLogoutVerified?.addEventListener('change',()=>{
    if(el.apiActionConfigs?.disabled||el.apiActionConfigs?.readOnly){syncKickFlagFromJson();return;}
    try{
      const config=parseActionConfigs(),on=kickLogoutVerified.value==='1';
      if(on&&(!actionConfigured({apiBaseUrl:el.apiBaseUrl?.value},config,'LOGOUT')||!confirmLogoutFlag())) {
        syncKickFlagFromJson();setStatus('Configure and verify the dedicated LOGOUT API before enabling remote Kick + settlement.','error');return;
      }
      el.apiActionConfigs.value=JSON.stringify(writeLogoutFlag(config,on),null,2);
    }catch(e){syncKickFlagFromJson();setStatus(e.message,'error');}
  });
  function syncWalletFlowFromJson(){
    syncKickFlagFromJson();
    if(!walletFlow) return;
    try{
      const configs = parseActionConfigs();
      const raw = String(configs.walletFlow || configs.wallet_flow || 'TRANSFER_BEFORE_LAUNCH').trim().toUpperCase().replaceAll('-', '_').replaceAll(' ', '_');
      walletFlow.value = ['TRANSFER_BEFORE_LAUNCH','TRANSFER_AFTER_LAUNCH','NO_TRANSFER'].includes(raw) ? raw : 'TRANSFER_BEFORE_LAUNCH';
      if(gameOpenMode)gameOpenMode.value=readGameMode(configs);
    } catch(_){ walletFlow.value = 'TRANSFER_BEFORE_LAUNCH'; }
  }
  function syncWithdrawNegativeToJson(){
    if(!withdrawNegativeAmount || !el.apiActionConfigs) return;
    const configs = parseActionConfigs();
    if(withdrawNegativeAmount.checked){
      configs.WITHDRAW = (configs.WITHDRAW && typeof configs.WITHDRAW === 'object' && !Array.isArray(configs.WITHDRAW)) ? configs.WITHDRAW : {};
      configs.WITHDRAW.negativeAmount = true;
    } else if(configs.WITHDRAW && typeof configs.WITHDRAW === 'object' && !Array.isArray(configs.WITHDRAW)){
      delete configs.WITHDRAW.negativeAmount;
    }
    el.apiActionConfigs.value = Object.keys(configs).length ? JSON.stringify(configs, null, 2) : '';
  }
  function syncWithdrawNegativeFromJson(){
    if(!withdrawNegativeAmount) return;
    try{
      const configs = parseActionConfigs();
      const value = configs.WITHDRAW && configs.WITHDRAW.negativeAmount;
      withdrawNegativeAmount.checked = value === true || value === 1 || String(value || '').toLowerCase() === 'true';
    } catch(_){ withdrawNegativeAmount.checked = false; }
  }
  function syncPullLogTimingToJson(){
    if(!pullLogTimingEnabled || !el.apiActionConfigs) return;
    const configs = parseActionConfigs();
    if(pullLogTimingEnabled.checked){
      configs.PULL_LOG = (configs.PULL_LOG && typeof configs.PULL_LOG === 'object' && !Array.isArray(configs.PULL_LOG)) ? configs.PULL_LOG : {};
      delete configs.PULL_LOG.pullWindowMinutes;
      delete configs.PULL_LOG.pullWindowSeconds;
      const value = Math.max(0, Number(pullLogWindowValue?.value || 0));
      if((pullLogWindowUnit?.value || 'minutes') === 'seconds') configs.PULL_LOG.pullWindowSeconds = value;
      else configs.PULL_LOG.pullWindowMinutes = value;
      const delay = Math.max(0, Number(pullLogEndDelaySeconds?.value || 0));
      if(delay > 0) configs.PULL_LOG.pullEndDelaySeconds = delay;
      else delete configs.PULL_LOG.pullEndDelaySeconds;
      configs.PULL_LOG.pullTimezone = (pullLogTimezone?.value || 'Asia/Kuala_Lumpur').trim();
      configs.PULL_LOG.pullDateTimeFormat = (pullLogDateTimeFormat?.value || 'yyyy-MM-dd HH:mm:ss').trim();
    } else if(configs.PULL_LOG && typeof configs.PULL_LOG === 'object' && !Array.isArray(configs.PULL_LOG)){
      ['pullWindowMinutes','pullWindowSeconds','pullEndDelaySeconds','pullTimezone','pullDateTimeFormat'].forEach(key => delete configs.PULL_LOG[key]);
    }
    el.apiActionConfigs.value = Object.keys(configs).length ? JSON.stringify(configs, null, 2) : '';
  }
  function syncPullLogTimingFromJson(){
    if(!pullLogTimingEnabled) return;
    try{
      const configs = parseActionConfigs();
      const cfg = configs.PULL_LOG && typeof configs.PULL_LOG === 'object' && !Array.isArray(configs.PULL_LOG) ? configs.PULL_LOG : {};
      const hasSeconds = cfg.pullWindowSeconds !== undefined && cfg.pullWindowSeconds !== null && cfg.pullWindowSeconds !== '';
      const hasMinutes = cfg.pullWindowMinutes !== undefined && cfg.pullWindowMinutes !== null && cfg.pullWindowMinutes !== '';
      const enabled = hasSeconds || hasMinutes || cfg.pullTimezone || cfg.pullDateTimeFormat || cfg.pullEndDelaySeconds;
      pullLogTimingEnabled.checked = !!enabled;
      if(hasSeconds){ pullLogWindowUnit.value='seconds'; pullLogWindowValue.value=String(cfg.pullWindowSeconds); }
      else { pullLogWindowUnit.value='minutes'; pullLogWindowValue.value=String(hasMinutes ? cfg.pullWindowMinutes : 15); }
      pullLogEndDelaySeconds.value=String(cfg.pullEndDelaySeconds ?? 0);
      pullLogTimezone.value=cfg.pullTimezone || 'Asia/Kuala_Lumpur';
      pullLogDateTimeFormat.value=cfg.pullDateTimeFormat || 'yyyy-MM-dd HH:mm:ss';
    }catch(_){
      pullLogTimingEnabled.checked=false;
    }
  }
  function reset(){ if(!form) return; hidePlatformIntegrations(); configureExistingCatalog(null); form.querySelectorAll('input,select,textarea').forEach(node=>node.disabled=false); form.reset(); el.providerId.value=''; el.currency.value=''; el.currency.placeholder='e.g. SGD, USD or MYR'; el.sortOrder.value='0'; el.providerStatus.value='1'; el.integrationType.value='GENERIC_API'; el.httpMethod.value='POST'; el.signatureType.value='MD5'; el.signatureOutputCase.value='LOWER'; el.ukeyLength.value='8'; el.ukeyPrefix.value=''; el.ukeyStaticValue.value=''; if(el.keyEnvironment) el.keyEnvironment.value='STAGING'; if(el.boLoginUrl) el.boLoginUrl.value=''; if(el.boUsername) el.boUsername.value=''; if(el.boPassword) el.boPassword.value=''; if(el.providerVariables) el.providerVariables.value=''; if(el.apiActionConfigs) el.apiActionConfigs.value=''; if(walletFlow) walletFlow.value='TRANSFER_BEFORE_LAUNCH'; if(withdrawNegativeAmount) withdrawNegativeAmount.checked=false; if(pullLogTimingEnabled) pullLogTimingEnabled.checked=false; if(pullLogWindowValue) pullLogWindowValue.value='15'; if(pullLogWindowUnit) pullLogWindowUnit.value='minutes'; if(pullLogEndDelaySeconds) pullLogEndDelaySeconds.value='0'; if(pullLogTimezone) pullLogTimezone.value='Asia/Kuala_Lumpur'; if(pullLogDateTimeFormat) pullLogDateTimeFormat.value='yyyy-MM-dd HH:mm:ss'; if(el.gameImageApiUrlTemplate) el.gameImageApiUrlTemplate.value=''; if(el.gameImageRemoteApiUrlTemplate) el.gameImageRemoteApiUrlTemplate.value=''; if(el.gameImageRemoteApiHttpMethod) el.gameImageRemoteApiHttpMethod.value='GET'; if(el.gameImageRemoteApiRequestTemplate) el.gameImageRemoteApiRequestTemplate.value=''; if(el.gameImageRemoteApiResponsePath) el.gameImageRemoteApiResponsePath.value=''; if(el.gameImageFallbackUrlTemplate) el.gameImageFallbackUrlTemplate.value=''; if(el.frontendGameFallbackImageUrl) el.frontendGameFallbackImageUrl.value=''; renderCategoryOptions(''); setCategoryMsDisabled(false); if(title) title.textContent='Create Provider'; el.providerCode.disabled=false; setStatus('', ''); window.scrollTo({top:0, behavior:'smooth'}); }
  function payload(){
    syncWalletFlowToJson();
    syncWithdrawNegativeToJson();
    syncPullLogTimingToJson();
    const data = {};
    if (el.providerId.value) data.id = Number(el.providerId.value);
    data.code = el.providerCode.value.trim().toUpperCase();
    data.name = el.providerName.value.trim();
    data.providerType = 'OTHER';
    data.categoryIds = Array.from(el.providerCategoryIds?.selectedOptions || []).map(option => option.value).join(',');
    data.providerImageUrl = normalizeProviderMediaUrl(el.providerImageUrl.value.trim());
    data.providerBrandImageUrl = normalizeProviderMediaUrl(el.providerBrandImageUrl.value.trim());
    data.walletMode = el.walletMode.value;
    data.currency = el.currency.value.trim().toUpperCase() || (el.providerId.value ? 'MYR' : '');
    ['apiBaseUrl','operatorId','secretKey','keyEnvironment','boLoginUrl','boUsername','boPassword','providerVariables','apiActionConfigs','integrationType','httpMethod','signatureType','signatureOutputCase','signatureTemplate','ukeyLength','ukeyPrefix','ukeyStaticValue','createPlayerPath','balancePath','depositPath','withdrawPath','launchPath','gameListPath','createPlayerRequestTemplate','balanceRequestTemplate','depositRequestTemplate','withdrawRequestTemplate','launchRequestTemplate','gameListRequestTemplate','responseBalancePath','responseLaunchUrlPath','responseGameListPath','responseGameCodePath','responseGameNamePath','responseGameImagePath','gameImageApiUrlTemplate','gameImageRemoteApiUrlTemplate','gameImageRemoteApiHttpMethod','gameImageRemoteApiRequestTemplate','gameImageRemoteApiResponsePath','gameImageFallbackUrlTemplate','frontendGameFallbackImageUrl','responseGameCategoryPath','responseSuccessPath','responseSuccessValue','responseErrorMessagePath','callbackMemberPath','callbackGameCodePath','callbackBetIdPath','callbackTxIdPath','callbackBetAmountPath','callbackWinAmountPath','callbackValidBetAmountPath','callbackRoundIdPath','callbackStatusPath','callbackEventTypePath','callbackSignaturePath','callbackSuccessResponse','callbackDuplicateResponse','sortOrder'].forEach(k => {
      let value = el[k].value || '';
      if (k === 'ukeyLength' || k === 'sortOrder') value = value === '' ? null : Number(value);
      data[k] = k === 'frontendGameFallbackImageUrl' ? normalizeProviderMediaUrl(value) : value;
    });
    data.status = Number(el.providerStatus.value || '1');
    return data;
  }
  function selectedCategoryIds(){ return Array.from(el.providerCategoryIds?.selectedOptions || []).map(option => String(option.value)); }
  function categoryMsParts(){
    const root = document.querySelector('[data-gpc-ms="providerCategoryIds"]');
    if(!root) return null;
    const menu = document.getElementById('providerCategoryMenu') || root.querySelector('.gpc-ms-menu');
    return {
      root,
      trigger: root.querySelector('.gpc-ms-trigger'),
      value: root.querySelector('.gpc-ms-value'),
      menu
    };
  }
  function syncCategoryMsLabel(){
    const parts = categoryMsParts();
    if(!parts || !parts.value) return;
    const selected = Array.from(el.providerCategoryIds?.selectedOptions || []);
    if(!selected.length){
      parts.value.textContent = 'Select categories…';
      parts.value.classList.add('is-placeholder');
      return;
    }
    parts.value.classList.remove('is-placeholder');
    if(selected.length <= 2){
      parts.value.textContent = selected.map(o => o.textContent).join(', ');
      return;
    }
    parts.value.textContent = selected.length + ' categories selected';
  }
  function closeCategoryMs(){
    const parts = categoryMsParts();
    if(!parts || !parts.menu) return;
    parts.menu.hidden = true;
    parts.trigger?.setAttribute('aria-expanded', 'false');
    parts.root?.classList.remove('is-open', 'is-dropup');
    parts.menu.style.top = '';
    parts.menu.style.left = '';
    parts.menu.style.width = '';
    parts.menu.style.maxHeight = '';
  }
  function positionCategoryMsMenu(){
    const parts = categoryMsParts();
    if(!parts || !parts.menu || !parts.trigger || parts.menu.hidden) return;
    const rect = parts.trigger.getBoundingClientRect();
    const gap = 6;
    const maxH = 240;
    const spaceBelow = window.innerHeight - rect.bottom - gap - 12;
    const spaceAbove = rect.top - gap - 12;
    const openUp = spaceBelow < 140 && spaceAbove > spaceBelow;
    const available = Math.max(120, openUp ? spaceAbove : spaceBelow);
    const height = Math.min(maxH, available);
    parts.menu.style.left = Math.round(rect.left) + 'px';
    parts.menu.style.width = Math.round(rect.width) + 'px';
    parts.menu.style.maxHeight = Math.round(height) + 'px';
    if(openUp){
      parts.menu.style.top = Math.round(rect.top - gap - height) + 'px';
      parts.root.classList.add('is-dropup');
    } else {
      parts.menu.style.top = Math.round(rect.bottom + gap) + 'px';
      parts.root.classList.remove('is-dropup');
    }
  }
  function openCategoryMs(){
    const parts = categoryMsParts();
    if(!parts || !parts.menu || !parts.trigger || parts.trigger.disabled) return;
    parts.menu.hidden = false;
    parts.trigger.setAttribute('aria-expanded', 'true');
    parts.root.classList.add('is-open');
    positionCategoryMsMenu();
  }
  function renderCategoryMsMenu(){
    const parts = categoryMsParts();
    if(!parts || !parts.menu || !el.providerCategoryIds) return;
    const options = Array.from(el.providerCategoryIds.options || []);
    if(!options.length){
      parts.menu.innerHTML = '<div class="gpc-ms-empty">No categories loaded</div>';
      return;
    }
    parts.menu.innerHTML = options.map(option => {
      const id = 'gpcCatOpt_' + String(option.value).replace(/[^\w-]/g, '_');
      return '<label class="gpc-ms-option' + (option.selected ? ' is-on' : '') + '" for="' + id + '" role="option" aria-selected="' + (option.selected ? 'true' : 'false') + '">'
        + '<input type="checkbox" id="' + id + '" value="' + escapeHtml(option.value) + '"' + (option.selected ? ' checked' : '') + (option.disabled ? ' disabled' : '') + ' />'
        + '<span>' + escapeHtml(option.textContent || option.value) + '</span>'
        + '<i class="gpc-ms-check" aria-hidden="true">✓</i>'
        + '</label>';
    }).join('');
  }
  function renderCategoryOptions(selectedValue){
    if(!el.providerCategoryIds) return;
    const selected = String(selectedValue || '').split(/[,|]/).map(v => v.trim()).filter(Boolean);
    el.providerCategoryIds.innerHTML = categories.map(category => `<option value="${escapeHtml(category.id)}">${escapeHtml(category.name || ('Category #' + category.id))}</option>`).join('');
    Array.from(el.providerCategoryIds.options).forEach(option => { option.selected = selected.includes(String(option.value)); });
    renderCategoryMsMenu();
    syncCategoryMsLabel();
  }
  function bindCategoryMs(){
    const parts = categoryMsParts();
    if(!parts || !parts.menu || !parts.trigger || parts.root.dataset.bound === '1') return;
    parts.root.dataset.bound = '1';
    // Escape overflow clipping from .mac-workspace / .mac-section
    if(parts.menu.parentElement !== document.body){
      document.body.appendChild(parts.menu);
    }
    parts.trigger.addEventListener('click', function(e){
      e.preventDefault();
      e.stopPropagation();
      if(parts.trigger.disabled) return;
      const menu = document.getElementById('providerCategoryMenu') || parts.menu;
      if(menu.hidden) openCategoryMs();
      else closeCategoryMs();
    });
    parts.menu.addEventListener('click', function(e){ e.stopPropagation(); });
    parts.menu.addEventListener('change', function(e){
      const input = e.target;
      if(!input || input.type !== 'checkbox' || !el.providerCategoryIds) return;
      const option = Array.from(el.providerCategoryIds.options).find(o => String(o.value) === String(input.value));
      if(option) option.selected = !!input.checked;
      input.closest('.gpc-ms-option')?.classList.toggle('is-on', !!input.checked);
      input.closest('.gpc-ms-option')?.setAttribute('aria-selected', input.checked ? 'true' : 'false');
      syncCategoryMsLabel();
      el.providerCategoryIds.dispatchEvent(new Event('change', { bubbles: true }));
    });
    /* Per-entry init of a page-private file: the handler closes over THIS entry's `parts`, and
       the document outlives the frame - a plain addEventListener stacked one more per entry
       (measured: game-provider-create.html +3, game-provider.html +1 at :292/:298/:758). Slot
       replace keeps the newest closure. */
    if(window.__boGpCatClick) document.removeEventListener('click',window.__boGpCatClick);
    window.__boGpCatClick=function(e){
      const menu = document.getElementById('providerCategoryMenu') || parts.menu;
      if(!menu || menu.hidden) return;
      if(parts.root.contains(e.target) || menu.contains(e.target)) return;
      closeCategoryMs();
    };
    document.addEventListener('click', window.__boGpCatClick);
    if(window.__boGpCatEsc) document.removeEventListener('keydown',window.__boGpCatEsc);
    window.__boGpCatEsc=function(e){
      if(e.key === 'Escape') closeCategoryMs();
    };
    document.addEventListener('keydown', window.__boGpCatEsc);
    if(window.__boGpCatResize) window.removeEventListener('resize',window.__boGpCatResize);
    window.__boGpCatResize=function(){ if(!(document.getElementById('providerCategoryMenu') || parts.menu).hidden) positionCategoryMsMenu(); };
    window.addEventListener('resize', window.__boGpCatResize);
    window.addEventListener('scroll', function(){
      const menu = document.getElementById('providerCategoryMenu') || parts.menu;
      if(menu && !menu.hidden) positionCategoryMsMenu();
    }, true);
  }
  if(isFormPage) bindCategoryMs();

  function providerField(item, camel, snake, fallback=''){
    if(!item || typeof item !== 'object') return fallback;
    const value = item[camel] ?? (snake ? item[snake] : undefined);
    return value === undefined || value === null || value === '' ? fallback : value;
  }
  function setSelectValue(select, value, fallback){
    if(!select) return;
    const wanted = String(value ?? '').trim().toUpperCase();
    const match = Array.from(select.options).find(option => String(option.value || option.textContent || '').trim().toUpperCase() === wanted);
    select.value = match ? match.value : fallback;
    // Some browsers/custom select renderers update one frame late after the modal/form is reset.
    requestAnimationFrame(() => {
      if(match && select.value !== match.value) select.value = match.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  function setCategoryMsDisabled(disabled){
    const parts = categoryMsParts();
    if(!parts) return;
    parts.trigger.disabled = !!disabled;
    if(disabled) closeCategoryMs();
  }
  function edit(item){ if(!form) return; el.providerId.value=item.id||''; el.providerCode.value=item.code||''; el.providerName.value=item.name||''; renderCategoryOptions(item.categoryIds || item.category_ids || ''); el.providerImageUrl.value=normalizeProviderMediaUrl(item.providerImageUrl||''); el.providerBrandImageUrl.value=normalizeProviderMediaUrl(item.providerBrandImageUrl||item.provider_brand_image_url||''); setSelectValue(el.walletMode, providerField(item,'walletMode','wallet_mode','TRANSFER'), 'TRANSFER'); if(el.settlementCostPercent) el.settlementCostPercent.value=providerField(item,'settlementCostPercent','settlement_cost_percent','0'); setSelectValue(el.settlementCostBasis, providerField(item,'settlementCostBasis','settlement_cost_basis','HOUSE_WIN'), 'HOUSE_WIN'); el.currency.value=providerField(item,'currency','currency','MYR'); setSelectValue(el.integrationType, providerField(item,'integrationType','integration_type','GENERIC_API'), 'GENERIC_API'); setSelectValue(el.httpMethod, providerField(item,'httpMethod','http_method','POST'), 'POST'); el.apiBaseUrl.value=item.apiBaseUrl||''; el.operatorId.value=item.operatorId||''; el.secretKey.value=item.secretKey||''; if(el.keyEnvironment) el.keyEnvironment.value=providerField(item,'keyEnvironment','key_environment','STAGING'); if(el.boLoginUrl) el.boLoginUrl.value=providerField(item,'boLoginUrl','bo_login_url',''); if(el.boUsername) el.boUsername.value=providerField(item,'boUsername','bo_username',''); if(el.boPassword){ el.boPassword.value=providerField(item,'boPassword','bo_password',''); el.boPassword.type='password'; } if(el.providerVariables) el.providerVariables.value=prettyJsonText(item.providerVariables ?? item.provider_variables ?? ''); if(el.apiActionConfigs) el.apiActionConfigs.value=prettyJsonText(item.apiActionConfigs ?? item.api_action_configs ?? ''); syncWalletFlowFromJson(); syncWithdrawNegativeFromJson(); syncPullLogTimingFromJson(); el.signatureType.value=item.signatureType||'MD5'; el.signatureOutputCase.value=item.signatureOutputCase||'LOWER'; el.signatureTemplate.value=item.signatureTemplate||''; el.ukeyLength.value=item.ukeyLength||8; el.ukeyPrefix.value=item.ukeyPrefix||''; el.ukeyStaticValue.value=item.ukeyStaticValue||''; el.createPlayerPath.value=item.createPlayerPath||''; el.balancePath.value=item.balancePath||''; el.depositPath.value=item.depositPath||''; el.withdrawPath.value=item.withdrawPath||''; el.launchPath.value=item.launchPath||''; el.gameListPath.value=item.gameListPath||''; el.createPlayerRequestTemplate.value=item.createPlayerRequestTemplate||''; el.balanceRequestTemplate.value=item.balanceRequestTemplate||''; el.depositRequestTemplate.value=item.depositRequestTemplate||''; el.withdrawRequestTemplate.value=item.withdrawRequestTemplate||''; el.launchRequestTemplate.value=item.launchRequestTemplate||''; el.gameListRequestTemplate.value=item.gameListRequestTemplate||''; el.responseBalancePath.value=item.responseBalancePath||''; el.responseLaunchUrlPath.value=item.responseLaunchUrlPath||''; el.responseGameListPath.value=item.responseGameListPath||''; el.responseGameCodePath.value=item.responseGameCodePath||''; el.responseGameNamePath.value=item.responseGameNamePath||''; ['responseGameImagePath','gameImageApiUrlTemplate','gameImageRemoteApiUrlTemplate','gameImageRemoteApiHttpMethod','gameImageRemoteApiRequestTemplate','gameImageRemoteApiResponsePath','gameImageFallbackUrlTemplate','frontendGameFallbackImageUrl','responseGameCategoryPath','responseSuccessPath','responseSuccessValue','responseErrorMessagePath','callbackMemberPath','callbackGameCodePath','callbackBetIdPath','callbackTxIdPath','callbackBetAmountPath','callbackWinAmountPath','callbackValidBetAmountPath','callbackRoundIdPath','callbackStatusPath','callbackEventTypePath','callbackSignaturePath','callbackSuccessResponse','callbackDuplicateResponse'].forEach(k=>{ if(el[k]) el[k].value=k==='frontendGameFallbackImageUrl' ? normalizeProviderMediaUrl(item[k]||'') : item[k]||''; }); if(el.gameImageRemoteApiHttpMethod && !el.gameImageRemoteApiHttpMethod.value) el.gameImageRemoteApiHttpMethod.value='GET'; el.sortOrder.value=item.sortOrder??0; el.providerStatus.value=String(item.status??1); el.providerCode.disabled=true; if(title) title.textContent='Edit Provider #' + item.id; if(isFormPage) document.title = 'Edit Provider #' + item.id;
    if(tenantMode){
      const editable=new Set(['providerImageUrl','providerBrandImageUrl','frontendGameFallbackImageUrl','providerCategoryIds']);
      form.querySelectorAll('input,select,textarea').forEach(node=>{ if(node.id && node.id!=='providerId') node.disabled=!editable.has(node.id); });
      setCategoryMsDisabled(false);
      saveBtn.disabled=false;
      setStatus('Brand presentation mode: edit provider categories and images for this brand only.', 'success');
    } else {
      form.querySelectorAll('input,select,textarea').forEach(node=>node.disabled=false);
      el.providerCode.disabled=true;
      setCategoryMsDisabled(false);
      if(saveBtn) saveBtn.disabled=false;
      setStatus('Editing provider. Games using this Provider Code will group under this provider.', 'success');
    }
    window.scrollTo({top:0, behavior:'smooth'}); }
  async function editFresh(id, button){
    if(isListPage && !isFormPage){
      rememberListPosition(id);
      window.location.href = editPageUrl(id);
      return;
    }
    const originalHtml = button ? button.innerHTML : '';
    if(button){ button.disabled = true; button.innerHTML = '<i class="bi bi-hourglass-split"></i> Loading...'; }
    try{
      const providerJson = await fetchJson(PROVIDER_API.list + (PROVIDER_API.list.includes('?') ? '&' : '?') + '_ts=' + Date.now(), { cache: 'no-store' });
      rows = providerJson.data || providerJson || [];
      const item = rows.find(x => String(x.id) === String(id));
      if(!item) throw new Error('Provider not found. Please refresh and try again.');
      edit(item);
      if(isListPage) render();
    }catch(err){
      setStatus(err.message || 'Unable to load latest provider data.', 'error');
    }finally{
      if(button){ button.disabled = false; button.innerHTML = originalHtml; }
    }
  }

  function providerOptions(){ if(!walletProviderCode) return; const opts = [...rows].sort((a,b)=>String(a.code||'').localeCompare(String(b.code||''),'en',{sensitivity:'base',numeric:true})||Number(a.id)-Number(b.id)).map(x => `<option value="${escapeHtml(x.code)}" data-provider-id="${escapeHtml(x.id)}">${escapeHtml(x.code)} - ${escapeHtml(x.name)}</option>`).join('') || '<option value="">No provider</option>'; const open=!!apiDebugToolsModal?.classList.contains('show'); const previous=open?walletProviderCode.value:''; if(!debugProfileRunning&&!walletRequestsInFlight.size){walletProviderCode.innerHTML = opts; if(open&&Array.from(walletProviderCode.options).some(o=>o.value===previous))walletProviderCode.value=previous;if(open)refreshDebugCurrencies();} const cb=document.getElementById('callbackProviderCode'); if(cb) cb.innerHTML=opts; }
  function maskCredential(value){
    const text = String(value || '');
    if(!text) return '-';
    if(text.length <= 4) return '••••';
    return text.slice(0, 2) + '••••••' + text.slice(-2);
  }
  function providerActionConfigObject(item){
    const raw = item?.apiActionConfigs ?? item?.api_action_configs ?? '';
    if(!raw) return { config:{}, invalid:false };
    if(typeof raw === 'object' && !Array.isArray(raw)) return { config:raw, invalid:false };
    try{
      const parsed = JSON.parse(String(raw));
      return { config:(parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {}, invalid:false };
    }catch(_){
      return { config:{}, invalid:true };
    }
  }
  function actionConfigured(item, configs, name){
    const cfg = configs && (configs[name]??configs[name.toLowerCase()]);
    if(name==='LOGOUT'){
      if(!cfg||typeof cfg!=='object'||Array.isArray(cfg))return false;
      if(['false','0','no','disabled','skip','off'].includes(String(cfg.enabled??cfg.isEnabled??cfg.active??cfg.isActive??'true').toLowerCase()))return false;
      const path=String(cfg.path??cfg.apiPath??cfg.api_path??'').trim();
      const base=String(cfg.baseUrl??cfg.apiBaseUrl??cfg.apiUrl??item?.apiBaseUrl??'').trim();
      const template=cfg.requestTemplate??cfg.request_template??cfg.payloadTemplate;
      const rpc=(template!=null&&String(typeof template==='object'?JSON.stringify(template):template).trim()!==''&&String(typeof template==='object'?JSON.stringify(template):template).trim()!=='{}')||!!String(cfg.functionName??cfg.function_name??cfg.FunctionName??'').trim();
      return !!(path&&(/^https?:\/\//i.test(path)||base)||!path&&base&&rpc);
    }
    if(cfg && typeof cfg === 'object' && !Array.isArray(cfg)){
      if(cfg.enabled === false || cfg.enabled === 0 || String(cfg.enabled ?? '').toLowerCase() === 'false') return false;
      // An explicit action object counts as configured when it has an endpoint/template/mapping,
      // or when enabled=true is intentionally used by a provider.
      if(cfg.enabled === true || cfg.enabled === 1 || String(cfg.enabled ?? '').toLowerCase() === 'true') return true;
      if(Object.keys(cfg).some(k => !['enabled'].includes(k))) return true;
    }
    if(cfg === false) return false;
    const legacy = {
      GAME_LIST: item?.gameListPath ?? item?.game_list_path,
      CREATE_PLAYER: item?.createPlayerPath ?? item?.create_player_path,
      BALANCE: item?.balancePath ?? item?.balance_path,
      DEPOSIT: item?.depositPath ?? item?.deposit_path,
      WITHDRAW: item?.withdrawPath ?? item?.withdraw_path,
      LAUNCH: item?.launchPath ?? item?.launch_path
    };
    return !!String(legacy[name] ?? '').trim();
  }
  function providerCapabilityHtml(item){
    const parsed = providerActionConfigObject(item);
    const configs = parsed.config;
    const standard = ['GAME_LIST','CREATE_PLAYER','LAUNCH','LOGOUT','BALANCE','DEPOSIT','WITHDRAW','PULL_LOG'];
    const topLevelKeys = new Set([
      'WALLETFLOW','WALLET_FLOW','AUTOSETTLESTALEENABLED','AUTOSETTLESTALESECONDS',
      'FORCEPROVIDERBALANCEONEXIT','SETTLEMENTBALANCEREQUIRED','LOGOUTBEFOREEXITBALANCE'
    ]);
    const extras = Object.keys(configs || {})
      .filter(key => {
        const upper = String(key).toUpperCase();
        return !standard.includes(upper) && !topLevelKeys.has(upper)
          && configs[key] && typeof configs[key] === 'object' && !Array.isArray(configs[key]);
      })
      .map(key => String(key).toUpperCase())
      .sort();
    const names = [...standard, ...extras];
    const onCount = names.reduce((n, name) => n + (actionConfigured(item, configs, name) ? 1 : 0), 0);
    const missing = names.filter(name => !actionConfigured(item, configs, name));
    const badges = names.map(name => {
      const on = actionConfigured(item, configs, name);
      return `<span class="provider-api-capability ${on ? 'is-on' : 'is-off'}" title="${escapeHtml(name)} ${on ? 'configured/enabled' : 'missing or disabled'}"><i class="bi ${on ? 'bi-check' : 'bi-dash'}" aria-hidden="true"></i>${escapeHtml(name)}</span>`;
    }).join('');
    const verifiedFlag=['logoutBeforeExitBalance','logout_before_exit_balance','providerLogoutBeforeSettlement','provider_logout_before_settlement'].map(k=>configs[k]).find(v=>v!==undefined&&v!==null);
    const kickDeclared=actionConfigured(item,configs,'LOGOUT')&&['true','1','yes','y','on','enabled'].includes(String(verifiedFlag??'').toLowerCase());
    const kickBadge='<span class="provider-api-capability '+(kickDeclared?'is-on':'is-off')+'" title="Configuration only; actual remote logout still must be verified">'+(kickDeclared?'KICK CONFIGURED':'KICK NOT VERIFIED')+'</span>';
    const invalid = parsed.invalid
      ? '<span class="provider-api-capability is-invalid"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i>INVALID JSON</span>'
      : '';
    return { onCount, total: names.length, missing, invalid: parsed.invalid, body: `${badges}${kickBadge}${invalid}` };
  }
  function render(){
    if(!list) return;
    const q = String(providerSearchInput && providerSearchInput.value || '').trim().toLowerCase();
    const visible = !q ? rows : rows.filter(item => {
      const hay = [item.code, item.name, item.walletMode, item.integrationType, item.currency, item.apiBaseUrl, item.keyEnvironment || item.key_environment]
        .map(v => String(v || '').toLowerCase()).join(' ');
      return hay.includes(q);
    });
    list.innerHTML='';
    if(empty) empty.hidden = visible.length > 0;
    providerOptions();
    visible.forEach(item => {
      const linkedGameCount = Number(item.gameCount ?? item.game_count ?? 0);
      const isActive = Number(item.status) === 1;
      const env = String(item.keyEnvironment || item.key_environment || 'STAGING').toUpperCase() === 'LIVE' ? 'LIVE' : 'STAGING';
      const boUrl = item.boLoginUrl || item.bo_login_url || '';
      const boUsername = item.boUsername || item.bo_username || '';
      const boPassword = item.boPassword || item.bo_password || '';
      const categoryNames = (item.categoryIds || item.category_ids || '').split(',')
        .map(id => (categories.find(c => String(c.id) === String(id)) || {}).name)
        .filter(Boolean)
        .join(', ') || 'No category';
      const apiUrl = String(item.apiBaseUrl || '').trim();
      const caps = providerCapabilityHtml(item);
      const sortVal = item.sortOrder ?? 0;
      const metaLine = [
        categoryNames,
        item.walletMode || 'TRANSFER',
        item.integrationType || 'GENERIC_API',
        item.currency || 'MYR',
        `${linkedGameCount} games`,
        `Sort ${sortVal}`
      ].map(t => `<span>${escapeHtml(String(t))}</span>`).join('<span class="provider-meta-sep" aria-hidden="true">·</span>');
      const actionsHtml = tenantMode
        ? `<button class="clean-btn provider-edit-btn" type="button" data-edit-id="${escapeHtml(item.id)}"><i class="bi bi-image" aria-hidden="true"></i><span>Brand</span></button>${item.canManageIntegration && item.merchantIntegration && !item.merchantIntegration.configured ? `<a class="clean-btn provider-edit-btn" href="game-provider-create.html?integration=${encodeURIComponent(item.code)}">Integration</a>` : item.merchantIntegration?.configured ? `<span class="provider-env-pill">${escapeHtml(item.merchantIntegration.currency)} ${escapeHtml(tr('Integration'))}</span>` : ""}`
        : `<button class="clean-btn provider-edit-btn" type="button" data-edit-id="${escapeHtml(item.id)}"><i class="bi bi-pencil" aria-hidden="true"></i><span>Edit</span></button><button class="clean-btn provider-icon-btn provider-delete-btn" type="button" data-delete-id="${escapeHtml(item.id)}" title="Delete" aria-label="Delete"><i class="bi bi-trash" aria-hidden="true"></i></button>`;
      const codeLabel = String(item.code || '').trim();
      const nameLabel = String(item.name || '').trim();
      const showCodeEyebrow = codeLabel && codeLabel.toUpperCase() !== nameLabel.toUpperCase();
      const readyPct = caps.total ? Math.round((caps.onCount / caps.total) * 100) : 0;
      const missingHint = caps.invalid
        ? 'Invalid JSON'
        : (caps.missing && caps.missing.length
          ? `${caps.missing.slice(0, 2).join(', ')}${caps.missing.length > 2 ? ` +${caps.missing.length - 2}` : ''} missing`
          : 'All ready');
      const card=document.createElement('div');
      card.className='manage-card provider-card is-vault-first is-fold-collapsed';
      card.innerHTML=`<header class="provider-card-head"><div class="manage-thumb game-thumb">${item.providerImageUrl ? `<img src="${escapeHtml(normalizeProviderMediaUrl(item.providerImageUrl))}" alt="${escapeHtml(item.name || item.code)}">` : `<i class="bi bi-hdd-network" aria-hidden="true"></i>`}</div><div class="provider-card-identity">${showCodeEyebrow ? `<p class="provider-card-code">${escapeHtml(codeLabel)}</p>` : ''}<div class="provider-title-row"><h3 class="provider-card-label">${escapeHtml(nameLabel || codeLabel)}</h3><span class="provider-status ${isActive ? 'is-on' : 'is-off'}"><i class="provider-status-dot" aria-hidden="true"></i>${isActive ? 'Active' : 'Inactive'}</span><span class="provider-env-pill ${env === 'LIVE' ? 'is-live' : 'is-staging'}">${env === 'LIVE' ? 'Live Key' : 'Staging'}</span></div></div><div class="slider-card-actions">${actionsHtml}</div></header><section class="provider-ready" aria-label="API readiness"><div class="provider-ready-top"><span class="provider-ready-count">${caps.onCount}/${caps.total} ready</span><span class="provider-ready-hint ${caps.onCount === caps.total && !caps.invalid ? 'is-complete' : 'is-gap'}">${escapeHtml(missingHint)}</span></div><div class="provider-ready-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${readyPct}"><span class="provider-ready-fill" style="width:${readyPct}%"></span></div></section><button type="button" class="provider-fold-toggle" data-provider-fold aria-expanded="false"><span class="provider-fold-icon" aria-hidden="true"><i class="bi bi-shield-lock"></i></span><span class="provider-fold-label">BO Login</span><span class="provider-fold-status ${(boUrl || boUsername || boPassword) ? 'is-set' : 'is-empty'}">${(boUrl || boUsername || boPassword) ? 'On file' : 'Empty'}</span><i class="bi bi-chevron-down provider-fold-chevron" aria-hidden="true"></i></button><div class="provider-fold-panel" data-provider-fold-panel hidden><section class="provider-vault"><div class="provider-cred-row"><div class="provider-cred-field"><span class="provider-k">URL</span><div class="provider-cred-well">${boUrl ? `<a href="${escapeHtml(boUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(boUrl)}">${escapeHtml(boUrl)}</a>` : '<span class="provider-empty">—</span>'}${boUrl ? `<button type="button" class="provider-well-btn" data-copy-text="${escapeHtml(boUrl)}" title="Copy URL" aria-label="Copy URL"><i class="bi bi-copy" aria-hidden="true"></i></button>` : ''}</div></div><div class="provider-cred-field"><span class="provider-k">Username</span><div class="provider-cred-well"><code>${escapeHtml(boUsername || '—')}</code>${boUsername ? `<button type="button" class="provider-well-btn" data-copy-text="${escapeHtml(boUsername)}" title="Copy username" aria-label="Copy username"><i class="bi bi-copy" aria-hidden="true"></i></button>` : ''}</div></div><div class="provider-cred-field"><span class="provider-k">Password</span><div class="provider-cred-well provider-cred-password"><code data-provider-password-id="${escapeHtml(item.id)}">${escapeHtml(maskCredential(boPassword))}</code>${boPassword ? `<button type="button" class="provider-well-btn provider-reveal-btn" data-reveal-password-id="${escapeHtml(item.id)}" title="Reveal"><i class="bi bi-eye" aria-hidden="true"></i><span>Reveal</span></button><button type="button" class="provider-well-btn" data-copy-password-id="${escapeHtml(item.id)}" title="Copy"><i class="bi bi-copy" aria-hidden="true"></i><span>Copy</span></button>` : ''}</div></div></div></section><footer class="provider-card-foot"><p class="provider-meta-line">${metaLine}</p>${apiUrl ? `<button type="button" class="provider-endpoint-btn" data-copy-text="${escapeHtml(apiUrl)}" title="Copy API URL">${escapeHtml(apiUrl)}</button>` : ''}</footer></div>`;
      card.dataset.providerId = String(item.id == null ? '' : item.id);
      list.appendChild(card);
    });
    restoreListPosition();
  }
  async function ensureTenantContext(){if(tenantContextLoaded)return;tenantContextLoaded=true;try{const j=window.BO_BRAND?await BO_BRAND.context():null;tenantMode=!!(j&&j.data&&!j.data.master);}catch(e){tenantContextLoaded=false;throw e;}if(tenantMode){if(title) title.textContent='Add New Provider';if(resetBtn) resetBtn.textContent='Clear Form';}}
  /* Until the first response the list is a handful of skeleton cards instead of a blank panel. render() replaces them. */
  function showLoadingState(){
    if(!list || !isListPage || rows.length) return;
    if(empty) empty.hidden = true;
    let html = '';
    for(let i = 0; i < 3; i++){
      html += '<div class="manage-card provider-card" aria-hidden="true"><header class="provider-card-head"><div class="manage-thumb game-thumb bo-sk"></div><div class="provider-card-identity"><span class="bo-sk bo-sk-line bo-sk-w40"></span><span class="bo-sk bo-sk-line bo-sk-w60"></span></div><div class="slider-card-actions"><span class="bo-sk bo-sk-btn"></span><span class="bo-sk bo-sk-btn"></span></div></header><span class="bo-sk bo-sk-line bo-sk-w80"></span></div>';
    }
    list.innerHTML = html;
  }
  /* The same two requests as load(), without touching the DOM - a bfcache return compares its answer with what
     is already on screen and leaves the panel alone when nothing changed. */
  async function fetchProviderData(){
    await ensureTenantContext();
    const [providerJson, categoryJson] = await Promise.all([
      fetchJson(PROVIDER_API.list + (PROVIDER_API.list.includes('?') ? '&' : '?') + '_ts=' + Date.now(), { cache: 'no-store' }),
      fetchJson(CATEGORY_API.list)
    ]);
    return {
      rows: providerJson.data || providerJson || [],
      categories: categoryJson.data || categoryJson || []
    };
  }

  async function load(){
    var keepY = snapshotPainted ? (window.scrollY || 0) : -1;
    showLoadingState();
    setStatus('Loading...', '');
    try{
      var fresh = await fetchProviderData();
      rows = fresh.rows;
      categories = fresh.categories;
      if(form && el.providerCategoryIds){
        renderCategoryOptions(el.providerId.value ? (rows.find(r => String(r.id) === String(el.providerId.value)) || {}).categoryIds : '');
      }
      if(isListPage) render();
      providerOptions();
      if(isFormPage){
        const params = new URLSearchParams(window.location.search);
        const editId = params.get('id');
        if(integrationCatalogCode){
          const item=rows.find(x=>String(x.code).toUpperCase()===integrationCatalogCode.toUpperCase());
          if(!tenantMode || !item?.canManageIntegration || !item.merchantIntegration || item.merchantIntegration.configured) throw new Error("Merchant Brand Master and an unconfigured assigned provider are required.");
          reset();
          el.providerCode.value=item.code; el.providerName.value=item.name;
          el.currency.value=item.merchantIntegration.merchantCurrency;
          el.providerVariables.value=JSON.stringify({currency:el.currency.value},null,2);
          renderCategoryOptions(item.categoryIds || "");
          el.providerCode.disabled=true; el.providerName.disabled=true; el.currency.disabled=true;
          if(resetBtn) resetBtn.hidden=true;
          if(title) title.textContent=tr("Create Merchant Integration")+" — "+item.code;
          integrationReady=true;
          if(saveBtn) saveBtn.disabled=false;
          setStatus("Enter independent credentials and action config. Shared games are retained.", "");
        } else if(editId){
          const item = rows.find(x => String(x.id) === String(editId));
          if(item){ edit(item); configureExistingCatalog(item); await configurePlatformIntegrations(item); }
          else {configureExistingCatalog(null);setStatus('Provider #' + editId + ' not found.', 'error');}
        } else {
          if(saveBtn) saveBtn.disabled=false;
          setStatus('', '');
        }
      } else {
        setStatus('Latest provider and category data loaded.', 'success');
      }
    }catch(err){ setStatus(err.message || 'Failed to load.', 'error'); if(isListPage) render(); }
    if(window.BO_SWR && list) BO_SWR.stale(list, false);
    /* the refresh above re-renders; a snapshot-painted page must not move under the operator */
    if(isListPage && keepY >= 0){
      var restore = function(){
        try{ window.scrollTo({ top: keepY, left: 0, behavior: 'instant' }); }catch(e){ window.scrollTo(0, keepY); }
      };
      restore();
      requestAnimationFrame(restore);
    }
    snapshotPainted = false;
    saveListSnapshot();
  }

  // Currency tabs: separate draft form. No activation or runtime routing in this candidate.
  let platformPanelEpoch=0, currencyTabActive=false, currencyHidden=[];
  function restoreCurrencyMaster(){
    for(const [node,hidden,display] of currencyHidden){node.hidden=hidden;node.style.display=display;}
    currencyHidden=[];currencyTabActive=false;
  }
  function hidePlatformIntegrations(){
    platformPanelEpoch++;restoreCurrencyMaster();
    document.getElementById('platformIntegrationSection')?.remove();
  }
  async function configurePlatformIntegrations(item){
    hidePlatformIntegrations();
    if(!isFormPage || integrationCatalogCode || !item || item.ownerBrandId!=null || Number(item.status)!==1) return;
    if(tenantMode && !item.canManageIntegration) return;
    const epoch=platformPanelEpoch, section=document.createElement('section');
    section.id='platformIntegrationSection';section.className='mac-section';
    section.innerHTML='<header class="mac-section-head mac-section-head-rich"><span class="mac-section-icon" aria-hidden="true"><i class="bi bi-layers"></i></span><div class="mac-section-copy"><h3>Currency Configuration</h3><p>Shared catalog · independent currency configuration</p></div></header><div class="gpc-fields"><p data-ct="message" class="upload-status" role="status">Loading currency options…</p><div data-ct="tabs" role="group" aria-label="Currency configuration"></div><div data-ct="editor" hidden></div></div>';
    const first=form.querySelector('section.mac-section');if(!first)return;first.after(section);
    const q=k=>section.querySelector('[data-ct="'+k+'"]');
    const message=(text,error=false)=>{q('message').textContent=text;q('message').className='upload-status '+(error?'error':'');};
    const endpoint=PROVIDER_API.list.replace(/\/list(?:\?.*)?$/, '/currency-profiles');
    if(endpoint===PROVIDER_API.list){message('Currency profile endpoint unavailable.',true);return;}
    const url=endpoint+'?providerId='+encodeURIComponent(item.id);
    const current=()=>platformPanelEpoch===epoch&&section.isConnected&&String(el.providerId.value)===String(item.id);
    const configFields=['apiBaseUrl','httpMethod','keyEnvironment','apiActionConfigs'];
    const kind=k=>k.toUpperCase().replace(/[^A-Z0-9]/g,'');
    const parseObject=raw=>{const v=JSON.parse(raw);if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('Expected a JSON object.');return v;};
    const configText=(obj,k)=>typeof obj[k]==='object'&&obj[k]!==null?JSON.stringify(obj[k],null,2):String(obj[k]??'');
    let selected='',pending=false,changed=false,seq=0;
    try{
      const response=await fetchJson(url,{cache:'no-store'});if(!current())return;
      const d=response.data;if(!d||d.version!==3)throw new Error('Currency tabs backend not installed. Original Provider settings are unchanged.');
      if(d.tenant){
        message(trf('Merchant currency: {currency}',{currency:d.merchantCurrency})+' · '+tr(d.launchReady?'Integration ready':'No verified currency integration'));
        if(d.profileReadable){
          const own=(await fetchJson(endpoint+'/detail?providerId='+encodeURIComponent(item.id)+'&currencyCode='+encodeURIComponent(d.merchantCurrency),{cache:'no-store'})).data;
          if(!current())return;
          const editor=q('editor');editor.hidden=false;
          for(const [label,key] of [['Currency','currency'],['API Base URL','apiBaseUrl'],['Operator ID','operatorId'],['Secret Key','secretKey'],['BO Login URL','boLoginUrl'],['BO Username','boUsername'],['BO Password','boPassword'],['Dynamic Provider Variables','providerVariables'],['API Action Config','apiActionConfigs']]){
            const wrap=document.createElement('div');wrap.className='field';const l=document.createElement('label');l.textContent=label;const input=document.createElement(key==='providerVariables'||key==='apiActionConfigs'?'textarea':'input');input.readOnly=true;input.value=configText(own,key);input.autocomplete='off';if(key==='secretKey'||key==='boPassword'){input.type='password';const reveal=document.createElement('button');reveal.type='button';reveal.className='mad-btn mad-btn-ghost';reveal.textContent='Reveal';reveal.onclick=()=>{input.type=input.type==='password'?'text':'password';reveal.textContent=input.type==='password'?'Reveal':'Hide';};wrap.append(l,input,reveal);}else wrap.append(l,input);editor.append(wrap);
          }
        }return;
      }
      if(!d.enabled){message('Currency drafts require an active platform catalog. Original settings are unchanged.');return;}
      const executionSupported=d.executionSupported!==false;const autoAllocation=d.autoAllocation===true;
      function activationMessage(reason){return tr(activationMessageText(reason));}
      function activationMessageText(reason){
        switch(reason){
          case 'NATIVE_ACCOUNTING_DISABLED':return 'Native currency accounting is disabled on the API server. Automatic activation requires the native-accounting cutover and metadata preflight; then reopen this tab and save again.';
          case 'ADAPTER_UNSUPPORTED':return 'This provider adapter does not support independent currency execution yet.';
          case 'UPSTREAM_ACCOUNT_CONFLICT':return 'The upstream credentials are already in use; verify currency isolation before automatic allocation.';
          case 'CATALOG_UNAVAILABLE':return 'The MAIN provider catalog is unavailable.';
          case 'SAVE_TO_ACTIVATE':return 'Configuration saved previously. Save again to validate and activate automatically.';
          case 'NOT_CONFIGURED':return 'Enter the currency configuration and save to activate automatically.';
          default:return 'Activation prerequisites not confirmed. Reload and review the API response.';
        }
      }
      if(!Array.isArray(d.currencies)||!Array.isArray(d.variableKeys))throw new Error('Unexpected currency configuration response.');
      const keys=d.variableKeys;
      if(keys.some(k=>typeof k!=='string'||!k.match(/^[A-Za-z_][A-Za-z0-9_.-]{0,119}$/))||new Set(keys).size!==keys.length)throw new Error('Unsupported variable names.');
      const base=String(d.masterCurrency||item.currency).toUpperCase(), catalogOnly=d.catalogOnly===true, templateTab=catalogOnly?'CATALOG':base;selected=templateTab;
      const entries=[{currency:templateTab,state:'ORIGINAL'},...d.currencies.filter(x=>typeof x.currency==='string'&&/^[A-Z]{3}$/.test(x.currency)&&(catalogOnly||x.currency!==base))];
      const tabs=q('tabs');tabs.style.display='flex';tabs.style.gap='8px';tabs.style.flexWrap='wrap';
      function paintTabs(){for(const entry of entries){const button=tabs.querySelector('[data-currency="'+entry.currency+'"]');button.className='mad-btn '+(entry.currency===selected?'mad-btn-navy':'mad-btn-ghost');button.setAttribute('aria-pressed',String(entry.currency===selected));button.disabled=pending;button.textContent=(entry.currency==='CATALOG'?tr('Catalog template'):entry.currency)+(entry.state==='DRAFT'?' · '+tr('Draft'):entry.state==='ORIGINAL'?'':' · '+tr(entry.state.toLowerCase()));}}
      for(const entry of entries){const btn=document.createElement('button');btn.type='button';btn.dataset.currency=entry.currency;tabs.append(btn);btn.onclick=()=>select(entry);}
      paintTabs();message(!autoAllocation?activationMessage(d.autoAllocationBlocker):catalogOnly?trf('Catalog template ({base}) is for game sync only. Save the {base} currency profile; no MYR configuration is needed.',{base}):trf('Original {base} configuration is unchanged. Saved supported currency configurations automatically apply to merchants assigned this provider in MAIN.',{base}));
      async function select(entry){
        if(pending||!current()||entry.currency===selected)return;
        if(changed&&!(await BO_DIALOG.confirm('Discard unsaved currency configuration edits?',{title:'Switch currency',confirmText:'Discard'})))return;
        if(!current()||pending)return;
        changed=false;selected=entry.currency;const serial=++seq;paintTabs();q('editor').replaceChildren();q('editor').hidden=true;restoreCurrencyMaster();
        if(selected===templateTab){message(catalogOnly?'Catalog template for game sync. Select a currency tab for player execution.':trf('Original {base} configuration. Save Provider works as before.',{base}));return;}
        currencyTabActive=true;
        for(const node of [...form.querySelectorAll(':scope > section.mac-section, :scope > footer.mac-footer-actions')]){if(node===first||node===section)continue;currencyHidden.push([node,node.hidden,node.style.display]);node.hidden=true;node.style.display='none';}
        message('Loading '+selected+' configuration…');
        const currency=selected;
        let saved=null;
        if(entry.state!=='UNCONFIGURED'){
          try{saved=(await fetchJson(endpoint+'/detail?providerId='+encodeURIComponent(item.id)+'&currencyCode='+encodeURIComponent(currency),{cache:'no-store'})).data;}catch(e){if(current()&&seq===serial)message(e.message||'Failed to load currency draft.',true);return;}
        }
        if(!current()||seq!==serial)return;
        const editor=q('editor');editor.hidden=false;
        const controls={};
        function group(title){const h=document.createElement('h4');h.className='gpc-subhead';h.textContent=title;editor.append(h);const grid=document.createElement('div');grid.className='gpc-grid gpc-grid-2';editor.append(grid);return grid;}
        function field(parent,key,label,value='',type='text'){
          const wrap=document.createElement('div');wrap.className='field';const l=document.createElement('label');l.textContent=label;const input=document.createElement(type==='textarea'?'textarea':'input');input.id='ct-'+key;input.dataset.ctField=key;l.htmlFor=input.id;if(type!=='textarea')input.type=type;else{input.rows=key==='apiActionConfigs'?12:5;input.spellcheck=false;}input.autocomplete=type==='password'?'new-password':'off';input.value=value;wrap.append(l,input);parent.append(wrap);controls[key]=input;input.addEventListener('input',()=>{changed=true;});return input;
        }
        const details=saved||item;
        const initialTemplate=catalogOnly&&currency===base&&!saved?item:null;
        const credentials=group('2. Integration & Credentials');
        field(credentials,'currency','Currency',currency).readOnly=true;field(credentials,'integrationType','Integration Type',String(details.integrationType||'GENERIC_API')).readOnly=true;
        for(const k of ['apiBaseUrl','httpMethod'])field(credentials,k,k==='apiBaseUrl'?'API Base URL':'HTTP Method',configText(details,k));
        field(credentials,'operatorId','Operator ID (if required by API)',saved?.operatorId||initialTemplate?.operatorId||'');field(credentials,'secretKey','Secret Key (if required by API)',saved?.secretKey||initialTemplate?.secretKey||'','password');
        const bo=group('3. Provider BO Access');field(bo,'keyEnvironment','Key Environment',configText(details,'keyEnvironment'));field(bo,'boLoginUrl','Provider BO Login URL',saved?.boLoginUrl||item.boLoginUrl||'');field(bo,'boUsername','Provider BO Username',saved?.boUsername||initialTemplate?.boUsername||'');field(bo,'boPassword','Provider BO Password',saved?.boPassword||initialTemplate?.boPassword||'','password');
        const vars=group('4. Dynamic Variables');const skeleton=Object.fromEntries(keys.map(k=>[k,kind(k)==='CURRENCY'?currency:'']));
        field(vars,'providerVariables','Dynamic Provider Variables',saved?configText(saved,'providerVariables'):initialTemplate?(configText(initialTemplate,'providerVariables')||'{}'):JSON.stringify(skeleton,null,2),'textarea');
        let currentKeys=keys;try{currentKeys=Object.keys(parseObject(controls.providerVariables.value));}catch(e){}
        field(vars,'operatorVariableKey','Operator variable (optional)',(currentKeys.find(k=>kind(k)==='OPERATORID')||''));field(vars,'secretVariableKey','Secret variable (optional)',(currentKeys.find(k=>kind(k)==='SECRETKEY')||''));
        function syncMappedCredentials(){let values;try{values=parseObject(controls.providerVariables.value);}catch(e){values={};}
          for(const [field,keyField] of [['operatorId','operatorVariableKey'],['secretKey','secretVariableKey']]){const key=controls[keyField].value.trim();controls[field].readOnly=!!key;if(key&&Object.prototype.hasOwnProperty.call(values,key))controls[field].value=String(values[key]??'');}}
        for(const name of ['providerVariables','operatorVariableKey','secretVariableKey'])controls[name].addEventListener('input',syncMappedCredentials);
        syncMappedCredentials();
        const actions=group('5. API Action Config');field(actions,'apiActionConfigs','API Action Config',(()=>{const raw=configText(details,'apiActionConfigs')||(!executionSupported?'{}':'');try{return JSON.stringify(parseObject(raw),null,2);}catch(e){return raw;}})(),'textarea');
        // Legacy columns are deliberately not submitted by the new currency editor.
        // The server keeps existing draft values or copies the catalog's legacy defaults on creation.
        const modeWrap=document.createElement('div');modeWrap.className='field';
        const modeLabel=document.createElement('label');modeLabel.textContent='Game Open Mode (LAUNCH)';
        const modeSelect=document.createElement('select');
        for(const [value,label] of [['SHELL','Game Shell (default)'],['DIRECT','Direct Game (no iframe)']]){const o=document.createElement('option');o.value=value;o.textContent=label;modeSelect.append(o);}
        controls.gameOpenMode=modeSelect;modeWrap.append(modeLabel,modeSelect);actions.append(modeWrap);
        function syncCurrencyMode(){try{modeSelect.value=readGameMode(parseObject(controls.apiActionConfigs.value));}catch(e){}}
        syncCurrencyMode();controls.apiActionConfigs.addEventListener('input',syncCurrencyMode);
        modeSelect.addEventListener('change',()=>{try{controls.apiActionConfigs.value=JSON.stringify(setGameMode(parseObject(controls.apiActionConfigs.value),modeSelect.value),null,2);controls.apiActionConfigs.dispatchEvent(new Event('input',{bubbles:true}));}catch(e){message(e.message,true);}});
        const actionHelp=document.createElement('p');actionHelp.className='text-secondary';
        actionHelp.textContent='API Action Config is the action configuration source. Remote Kick + settlement requires a dedicated LOGOUT endpoint and verified logoutBeforeExitBalance=true. Without it, Kick requests site exit and keeps the wallet locked. Optional BALANCE terminal proof: kickFallbackTerminalVerified=true (top-level), BALANCE.kickTerminalPath and kickTerminalValues (string array). Verify with the provider that this state permanently terminates the old play token and all pending bets; never use balance=0 as proof. Use actual provider documentation and a test account before enabling; HTTP 200 alone is not success. Never copy CREATE_PLAYER as LOGOUT.';

        const kickWrap=document.createElement('div');kickWrap.className='field';
        const kickLabel=document.createElement('label');kickLabel.textContent='Verified LOGOUT before Settlement';
        const kickSelect=document.createElement('select');kickSelect.add(new Option('Not verified','0'));kickSelect.add(new Option('Verified (remote Kick + settlement)','1'));
        kickWrap.append(kickLabel,kickSelect);actions.append(kickWrap);
        function syncModalKick(){try{kickSelect.value=logoutFlag(parseObject(controls.apiActionConfigs.value))?'1':'0';}catch(_){kickSelect.value='0';}}
        syncModalKick();controls.apiActionConfigs.addEventListener('input',syncModalKick);
        kickSelect.addEventListener('change',()=>{try{
          const cfg=parseObject(controls.apiActionConfigs.value),on=kickSelect.value==='1';
          if(on&&(!actionConfigured({apiBaseUrl:controls.apiBaseUrl.value},cfg,'LOGOUT')||!confirmLogoutFlag())){syncModalKick();message('Configure and verify the dedicated LOGOUT API before enabling remote Kick + settlement.',true);return;}
          controls.apiActionConfigs.value=JSON.stringify(writeLogoutFlag(cfg,on),null,2);
        }catch(e){syncModalKick();message(e.message,true);}});
        actions.after(actionHelp);
        const note=document.createElement('p');note.className='text-secondary';note.textContent=entry.state==='ACTIVE'?'Edit the active currency configuration and save. MAIN provider allocation and merchant currency determine access. Provider identity and wallet history are retained.':autoAllocation?'Save the configuration; supported native currency profiles automatically apply to merchants assigned this provider in MAIN.':activationMessage(entry.activationReason||d.autoAllocationBlocker);editor.append(note);
        const save=document.createElement('button');save.type='button';save.className='mad-btn mad-btn-navy';save.dataset.ct='save';save.textContent='Save '+currency+(entry.state==='ACTIVE'?' Configuration':' Draft');editor.append(save);
        function renderActivation(){
          save.textContent='Save '+currency+(autoAllocation||entry.state==='ACTIVE'?' Configuration':' Draft');
        }
        if(!entry.canEdit){
          for(const input of Object.values(controls))input.disabled=true;kickSelect.disabled=true;save.disabled=true;
          message(currency+' configuration is read only for this role or unavailable currency.');return;
        }
        renderActivation();
        save.onclick=async()=>{
          if(!current()||pending||seq!==serial)return;
          let values,actionConfig;try{values=parseObject(controls.providerVariables.value);actionConfig=parseObject(controls.apiActionConfigs.value);}catch(e){message('Variables and API Action Config must be JSON objects.',true);return;}
          if(executionSupported&&((entry.state!=='ACTIVE'&&keys.some(k=>!Object.prototype.hasOwnProperty.call(values,k)))||Object.values(values).some(v=>!['string','number','boolean'].includes(typeof v)||!String(v).trim()))){message('Fill every existing Provider Variable.',true);return;}
          if(Object.keys(values).some(k=>kind(k)==='CURRENCY'&&String(values[k]).toUpperCase()!==currency)){message('Provider Variables currency does not match this tab.',true);return;}
          const opKey=controls.operatorVariableKey.value.trim(),secretKey=controls.secretVariableKey.value.trim();
          const op=opKey?String(values[opKey]??''):controls.operatorId.value,secret=secretKey?String(values[secretKey]??''):controls.secretKey.value;
          // Server validates the authentication actually used by the configured actions.
          if((opKey&&secretKey&&opKey===secretKey)||(opKey&&!Object.prototype.hasOwnProperty.call(values,opKey))||(secretKey&&!Object.prototype.hasOwnProperty.call(values,secretKey))){message('Choose valid, distinct credential variable mappings.',true);return;}
          const configuration={};for(const k of configFields)configuration[k]=controls[k].value;
          configuration.apiActionConfigs=JSON.stringify(actionConfig);
          const body={currency,operatorId:op,secretKey:secret,operatorVariableKey:opKey,secretVariableKey:secretKey,providerVariables:controls.providerVariables.value,boLoginUrl:controls.boLoginUrl.value,boUsername:controls.boUsername.value,boPassword:controls.boPassword.value,configuration};
          pending=true;paintTabs();save.disabled=true;
          try{
            const active=entry.state==='ACTIVE';
            if(!(await BO_DIALOG.confirm(active?trf('Update {currency} active configuration? Verify upstream account and settle any outstanding funds before changing credentials or endpoint.',{currency}):autoAllocation?trf('Save {currency} configuration? Eligible configurations automatically apply to allocated merchants.',{currency}):trf('Save {currency} configuration as an inactive draft?',{currency}),{title:active?'Save currency configuration':'Save currency draft',confirmText:active||autoAllocation?'Save Configuration':'Save Draft'})))return;
            if(!current()||seq!==serial)return;
            const result=await fetchJson(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
            if(!current()||seq!==serial)return;
            const data=result.data;
            if(!data||!['ACTIVE','DRAFT'].includes(data.state)||(active&&data.state!=='ACTIVE'))throw new Error('Configuration save not confirmed. Reload before retrying.');
            const reason=data.activationReason||(data.accountConflict?'UPSTREAM_ACCOUNT_CONFLICT':d.autoAllocationBlocker);
            if(data.state==='DRAFT'&&autoAllocation&&!['UPSTREAM_ACCOUNT_CONFLICT','NATIVE_ACCOUNTING_DISABLED','ADAPTER_UNSUPPORTED','CATALOG_UNAVAILABLE'].includes(reason))throw new Error('Configuration save not confirmed. Reload before retrying.');
            entry.state=data.state;entry.accountConflict=data.accountConflict===true;entry.activationReason=reason;entry.canActivate=false;changed=false;
            message(entry.state==='ACTIVE'?trf('{currency} configuration saved.',{currency})+' '+tr(data.autoAllocated?'Automatically assigned by MAIN provider allocation and merchant currency.':'Active configuration retained.'):trf('{currency} configuration saved as Draft.',{currency})+' '+activationMessage(reason));renderActivation();
          }catch(e){if(current()&&seq===serial)message(e.message||'Configuration save failed.',true);}
          finally{if(current()&&seq===serial){pending=false;paintTabs();save.disabled=false;}}
        };
        message(currency+' · '+tr(saved?'Saved configuration':'New configuration')+(entry.state==='ACTIVE'?' · '+tr('Active'):' · '+activationMessage(entry.activationReason||(entry.accountConflict?'UPSTREAM_ACCOUNT_CONFLICT':d.autoAllocationBlocker))));
      }
    }catch(e){if(current())message(e.message||'Unable to load currency profiles.',true);}
  }

  function configureExistingCatalog(item){
    const section=document.getElementById("existingCatalogLinkSection"), select=document.getElementById("existingCatalogTarget"), button=document.getElementById("linkExistingCatalogBtn");
    if(!section||!select||!button) return;
    section.hidden=true; section.style.display="none"; button.disabled=true; select.disabled=true; button.onclick=null; select.onchange=null;
    select.replaceChildren(new Option("Independent Game List (no change)",""));
    if(!tenantMode || !item?.canLinkExistingCatalog || integrationCatalogCode) return;
    const approved=new Set(Array.isArray(item.existingCatalogTargets)?item.existingCatalogTargets:[]);
    const targets=rows.filter(x=>x.canBeLinkCatalog && approved.has(x.code) && String(x.id)!==String(item.id) && !x.merchantIntegration?.configured);
    targets.forEach(x=>select.add(new Option(`${x.name||x.code} — ${x.code}`,x.code)));
    section.hidden=false; section.style.display="";
    select.disabled=false;
    select.onchange=()=>{button.disabled=!targets.some(x=>x.code===select.value);};
    button.onclick=async()=>{
      const target=targets.find(x=>x.code===select.value);
      if(!target || button.disabled) return;
      if(!window.confirm(`Link ${item.code} to ${target.code}? Existing credentials and game records will be retained; the old allocation will be disabled. Only an unused staging provider may be linked.`)) return;
      button.disabled=true; select.disabled=true; setBusy(true);
      try{
        const endpoint=PROVIDER_API.list.replace(/\/list(?:\?.*)?$/, "/link-existing-catalog");
        if(endpoint===PROVIDER_API.list) throw new Error("Catalog link endpoint unavailable");
        const query=new URLSearchParams({sourceId:String(item.id),catalogCode:target.code});
        const json=await fetchJson(endpoint+"?"+query.toString(),{method:"POST"});
        setStatus(json.message||"Shared catalog linked.","success");
        backToListAndRefresh();
      }catch(err){setStatus(err.message||"Shared catalog link failed.","error");select.disabled=false;button.disabled=false;setBusy(false);}
    };
  }

  async function save(e){
    e.preventDefault();
    if(currencyTabActive){setStatus("Use the independent currency draft save button.","error");return;}
    if(integrationCatalogCode){
      if(!tenantMode || !integrationReady){setStatus("Integration context unavailable.","error");return;}
      setBusy(true);
      try{
        const endpoint=PROVIDER_API.list.replace(/\/list(?:\?.*)?$/, "/merchant-integration");
        if(endpoint===PROVIDER_API.list) throw new Error("Integration endpoint unavailable");
        const json=await fetchJson(endpoint+"?catalogCode="+encodeURIComponent(integrationCatalogCode),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload())});
        setStatus(json.message||"Integration created.","success");
        backToListAndRefresh();
      }catch(err){setStatus(err.message||"Integration creation failed.","error");}finally{setBusy(false);}
      return;
    }
    if(tenantMode && el.providerId.value){
      setBusy(true);
      try{
        const json=await fetchJson(adminApi('GAME_PROVIDER_BRAND_PRESENTATION'),{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
            code:el.providerCode.value.trim().toUpperCase(),
            categoryIds:selectedCategoryIds().join(','),
            providerImageUrl:normalizeProviderMediaUrl(el.providerImageUrl.value.trim()),
            providerBrandImageUrl:normalizeProviderMediaUrl(el.providerBrandImageUrl.value.trim()),
            frontendGameFallbackImageUrl:normalizeProviderMediaUrl(el.frontendGameFallbackImageUrl.value.trim())
          })
        });
        setStatus(json.message||'Brand provider presentation saved.','success');
        if(isFormPage){ backToListAndRefresh(); return; }
        reset(); await load();
      }catch(err){setStatus(err.message||'Save failed.','error');}finally{setBusy(false);}
      return;
    }
    if(!el.providerCode.value.trim() || !el.providerName.value.trim()){
      setStatus('Provider code and name are required.', 'error');
      return;
    }
    if(!el.providerId.value && !/^[A-Za-z]{3}$/.test(el.currency.value.trim())){setStatus('Enter the actual first provider currency registered in MAIN (e.g. SGD, USD or MYR).','error');return;}
    if(!selectedCategoryIds().length){
      setStatus('Please select at least one Provider Category.', 'error');
      return;
    }
    setBusy(true);
    try{
      const json = await fetchJson(el.providerId.value ? PROVIDER_API.update : PROVIDER_API.create, {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload())
      });
      setStatus(json.message || 'Saved.', 'success');
      if(isFormPage){ backToListAndRefresh(); return; }
      reset();
      await load();
    }catch(err){
      setStatus(err.message || 'Save failed.', 'error');
    }finally{
      setBusy(false);
    }
  }

  async function remove(id){ if(tenantMode){setStatus('Provider configuration is managed by master admin.', 'error');return;}
    if(!(await BO_DIALOG.confirm('Delete this provider? Games will not be deleted, but provider will become inactive.', {title:'Delete Provider', confirmText:'Delete'}))) return;
    const data = new FormData();
    data.append('id', id);
    try{
      const json = await fetchJson(PROVIDER_API.delete, {method:'POST', body:data});
      setStatus(json.message || 'Deleted.', 'success');
      await load();
    }catch(err){
      setStatus(err.message || 'Delete failed.', 'error');
    }
  }

  function formatProviderDebug(data){
    const d = data || {};
    const arrayPaths = (d.availablePaths || []).filter(x => x.isArray).map(x => x.path + ' (' + (x.size ?? '-') + ')');
    const objectPaths = (d.availablePaths || []).filter(x => x.type === 'object').map(x => x.path);
    return JSON.stringify({
      providerCode: d.providerCode,
      httpStatus: d.httpStatus,
      url: d.url,
      configuredGameListPath: d.configuredGameListPath,
      configuredPathType: d.configuredPathType,
      configuredPathIsArray: d.configuredPathIsArray,
      configuredPathIsObject: d.configuredPathIsObject,
      normalizedGameRows: d.normalizedGameRows,
      suggestedArrayPaths: arrayPaths,
      suggestedObjectPaths: objectPaths,
      requestPayload: d.requestPayload,
      responseBody: (() => { try { return JSON.parse(d.responseBody); } catch(e) { return d.responseBody; } })(),
      availablePaths: d.availablePaths,
      context: d.context,
      hint: d.hint
    }, null, 2);
  }

  async function syncSharedGames(providerCode){
    if(!providerCode){setStatus('Please select an allocated provider first.', 'error');return;}
    if(!(await BO_DIALOG.confirm(trf('Check existing shared games for {code}? No game or provider configuration will be modified.',{code:providerCode}), {title:'Sync Shared Games',confirmText:'Sync'}))) return;
    try{
      setStatus('Checking shared game catalog...', '');
      const body=new FormData(); body.append('providerCode',providerCode);
      const json=await fetchJson(PROVIDER_GAME_API.sharedSync,{method:'POST',body});
      const d=json.data || {};
      if(d.mode!=='SHARED_CATALOG') throw new Error('Unexpected shared catalog response');
      const count=Number(d.sharedGames || 0);
      const note=trf('Merchant currency: {merchant}; configured provider currency: {provider}. Credentials and launch are unchanged.',{merchant:d.merchantCurrency || '-',provider:d.providerCurrency || '-'});
      setStatus(trf('Shared games: {count}. No duplicate games created.',{count})+' '+note,count>0?'success':'error');
      if(walletResult) walletResult.textContent=JSON.stringify(d,null,2);
    }catch(err){setStatus(err.message || 'Shared game catalog check failed.', 'error');}
  }
  async function syncGames(){ const providerCode = walletProviderCode?.value || (rows[0] && rows[0].code);
    // Re-read authenticated context for this operation. Do not fall back to master sync when context is unknown.
    try{
      const ctx=window.BO_BRAND ? await BO_BRAND.context(true) : null;
      if(!ctx || !ctx.data || typeof ctx.data.master!=='boolean') throw new Error('Unable to verify branding context. Please log in again.');
      if(!ctx.data.master){await syncSharedGames(providerCode);return;}
    }catch(err){setStatus(err.message || 'Unable to verify branding context.', 'error');return;}
     if(!providerCode){ setStatus('Please create/select provider first.', 'error'); return; } if(!(await BO_DIALOG.confirm(trf('Sync games from provider {code}?',{code:providerCode}), {title:'Sync Provider Games', confirmText:'Sync'}))) return; try{ setStatus('Syncing provider games...', ''); const data=new FormData(); data.append('providerCode', providerCode); const json=await fetchJson(PROVIDER_GAME_API.sync, {method:'POST', body:data}); setStatus(trf('Game sync completed. Inserted: {inserted}, Updated: {updated}. Images — provider: {provider}, generated URL: {generated}, separate image API: {remote}, image API failures: {failures}, fallback: {fallback}, missing: {missing}. Path: {path}',{inserted:json.data.inserted,updated:json.data.updated,provider:json.data.imagesFromProvider||0,generated:json.data.imagesFromImageApiTemplate||0,remote:json.data.imagesFromRemoteApi||0,failures:json.data.remoteImageApiFailures||0,fallback:json.data.imagesFromFallbackTemplate||0,missing:json.data.imagesMissing||0,path:json.data.gameListPath || '-'}), 'success'); if(window.walletResult) walletResult.textContent=JSON.stringify(json.data, null, 2); await load(); }catch(err){ setStatus(err.message || 'Game sync failed.', 'error'); if(window.walletResult) walletResult.textContent=tr('Sync error:')+'\n' + (err.message || tr('Game sync failed')) + '\n\n' + tr('Open Provider Transactions page and filter Tx Type = GAME_LIST to inspect request/response.'); } }
  async function debugGames(){ const providerCode = walletProviderCode.value || (rows[0] && rows[0].code); if(!providerCode){ setStatus('Please create/select provider first.', 'error'); return; } try{ setStatus('Debugging provider game list...', ''); const data=new FormData(); data.append('providerCode', providerCode); const json=await fetchJson(PROVIDER_GAME_API.debug, {method:'POST', body:data}); setStatus('Debug completed. Check result box below and Provider Transactions page.', (json.data.configuredPathIsArray || json.data.normalizedGameRows > 0) ? 'success' : 'error'); if(window.walletResult) walletResult.textContent=formatProviderDebug(json.data); }catch(err){ setStatus(err.message || 'Debug failed.', 'error'); if(window.walletResult) walletResult.textContent=tr('Debug error:')+'\n' + (err.message || tr('Debug failed')) + '\n\n' + trf('A FAILED GAME_LIST record is now saved automatically. Open Provider Transactions and filter Provider Code = {code} and Tx Type = GAME_LIST.',{code:providerCode}); } }
  function walletStatus(message, type){
    if(!walletStatusBox) return;
    walletStatusBox.textContent = message || '';
    walletStatusBox.className = 'upload-status' + (type ? ' ' + type : '');
  }

  // Add the currency selector only to the existing API Debug modal. Original provider
  // actions, sync and callback dropdowns still use their original endpoints.
  let debugCurrencySelect=null, debugCurrencyLoading=false, debugCurrencyGeneration=0, debugCurrencyProviderId=0;
  let debugProfileRunning=false;
  function initDebugCurrencyField(){
    if(debugCurrencySelect||!walletProviderCode||!apiDebugToolsModal)return;
    const field=document.createElement('div');field.className='field';
    const label=document.createElement('label');label.htmlFor='walletCurrency';label.textContent='Currency';
    const select=document.createElement('select');select.id='walletCurrency';select.setAttribute('aria-label','Currency');
    field.append(label,select);
    const grid=walletProviderCode.closest('.slider-two-col')||walletProviderCode.closest('.field');
    if(!grid)return;grid.insertAdjacentElement('afterend',field);debugCurrencySelect=select;
    walletProviderCode.addEventListener('change',()=>{if(!debugProfileRunning&&!walletRequestsInFlight.size)refreshDebugCurrencies();});
  }
  async function refreshDebugCurrencies(){
    initDebugCurrencyField();if(!debugCurrencySelect||debugProfileRunning)return;
    const generation=++debugCurrencyGeneration;
    const current=()=>generation===debugCurrencyGeneration;
    const id=Number(walletProviderCode.selectedOptions?.[0]?.dataset?.providerId||0);
    const item=rows.find(x=>Number(x.id)===id);
    const prior=debugCurrencyProviderId===id?debugCurrencySelect.value:'';debugCurrencyProviderId=id;
    const base=String(item?.currency||'').trim().toUpperCase();
    const label=String(item?.code||'Provider');
    let knownCatalogOnly=false;try{const raw=item?.apiActionConfigs;knownCatalogOnly=(typeof raw==='string'?JSON.parse(raw):raw)?.nagaCurrencyCatalogOnlyV1===true;}catch(_){}
    debugCurrencySelect.replaceChildren();if(!knownCatalogOnly)debugCurrencySelect.add(new Option(base?base+' · '+tr('original'):tr('Original provider configuration'),'original')); 
    debugCurrencySelect.disabled=true;debugCurrencyLoading=true;
    // Never leave a previous provider's result/status visible while loading another one.
    walletStatus(trf('Loading currency configurations for {label}…',{label}),'');
    if(walletResult)walletResult.textContent='';
    try{
      if(!item){debugCurrencySelect.selectedIndex=-1;walletStatus('Select a provider first.','error');return;}
      await ensureTenantContext();if(!current())return;
      if(tenantMode){walletStatus('Independent currency diagnostics require Platform Master Admin. Original debug remains available.','');return;}
      if(item.ownerBrandId!=null||Number(item.status)!==1){
        debugCurrencySelect.selectedIndex=-1;
        walletStatus(label+': '+tr('currency profiles require an active platform catalog. Select an active catalog to load its currencies. Original debug requires an explicit selection.'),'error');return;
      }
      const endpoint=PROVIDER_API.list.replace(/\/list(?:\?.*)?$/, '/currency-profiles');
      if(endpoint===PROVIDER_API.list)throw new Error('Currency profile endpoint is not configured.');
      const headers=(window.BO_AUTH&&BO_AUTH.authHeader)?BO_AUTH.authHeader():{};
      const response=await fetch(endpoint+'?providerId='+encodeURIComponent(id),{cache:'no-store',headers});
      const result=await response.json().catch(()=>null);
      if(!current())return;
      if(!response.ok||result?.status==='error'){
        // Do not expose arbitrary response bodies which may contain secrets.
        const code=Number(response.status)||0;
        const reason=code===401?'Session authentication required.':code===403?'Platform Master Admin with Game Provider access required.':code===404?'Currency profile endpoint not found; check the deployed backend version.':code===400?'Provider is not eligible for this currency query.':code>=500?'Backend rejected the currency query; inspect server logs.':'Currency profile API returned an error.';
        throw new Error((code?'HTTP '+code+' · ':'')+tr(reason));
      }
      const data=result?.data;
      if(!data||data.version!==3||data.tenant||!Array.isArray(data.currencies))throw new Error('Unexpected currency profile response; verify the platform session and backend version.');
      const actualBase=String(data.masterCurrency||base).trim().toUpperCase();
      if(!actualBase||actualBase!==base)throw new Error('Provider currency response does not match the selected catalog. Reload the provider list.');
      if(data.catalogCode&&String(data.catalogCode).toUpperCase()!==label.toUpperCase())throw new Error('Currency profile response does not match the selected catalog.');
      let active=0;
      const catalogOnly=data.catalogOnly===true;if(catalogOnly)debugCurrencySelect.replaceChildren();
      const seen=new Set(catalogOnly?[]:[base]);
      for(const row of data.currencies){
        const c=String(row.currency||'').toUpperCase();if(!/^[A-Z]{3}$/.test(c)||seen.has(c))continue;
        seen.add(c);
        const option=new Option(c+' · '+tr(String(row.state||'UNCONFIGURED').toLowerCase()),c);
        option.disabled=row.state!=='ACTIVE';if(!option.disabled)active++;debugCurrencySelect.add(option);
      }
      if(catalogOnly&&!Array.from(debugCurrencySelect.options).some(o=>!o.disabled))debugCurrencySelect.selectedIndex=-1;
      if(prior&&Array.from(debugCurrencySelect.options).some(o=>o.value===prior&&!o.disabled))debugCurrencySelect.value=prior;
      else if(prior&&prior!=='original') {debugCurrencySelect.selectedIndex=-1;walletStatus(label+': '+tr('previous currency is no longer active. Select a currency explicitly.'),'error');return;}
      walletStatus(label+': '+(active?trf(active===1?'{n} active additional currency configuration. Select the currency matching the test member.':'{n} active additional currency configurations. Select the currency matching the test member.',{n:active}):tr(catalogOnly?'no active currency configurations. Activate a currency before testing.':'no active additional currency configurations. Original debug remains available.')),'');
    }catch(err){if(current()){
      // A failed refresh must never silently route a requested SGD test to MYR.
      debugCurrencySelect.selectedIndex=-1;
      walletStatus(label+': '+tr(err instanceof TypeError?'Unable to reach the currency profile API.':err.message||'Currency profile query failed.')+' '+tr('Select original explicitly or reopen Debug Tools to retry.'),'error');
    }}finally{if(current()){
      debugCurrencySelect.disabled=false;debugCurrencyLoading=false;
      if(window.BOSelectSync?.one)window.BOSelectSync.one(debugCurrencySelect);
      else debugCurrencySelect.dispatchEvent(new Event('bo:select-sync'));
    }}
  }
  async function runProfileDebug(action,input,selected){
    const operations={'main-balance':'MAIN_BALANCE','create-player':'CREATE_PLAYER','balance':'BALANCE','api-preview':'PREVIEW','launch-sport':'LAUNCH','deposit':'DEPOSIT','withdraw':'WITHDRAW','pull-log-debug':'PULL_LOG'};
    if(!Object.prototype.hasOwnProperty.call(operations,action)){walletStatus('Unsupported currency diagnostic action.','error');return;}
    if(action!=='pull-log-debug'&&(!Number.isSafeInteger(input.memberId)||input.memberId<1)){walletStatus('Please enter a valid test Member ID.','error');return;}
    const manual=action==='deposit'||action==='withdraw';
    const usesAmount=manual||action==='launch-sport'||action==='api-preview';
    if(usesAmount&&input.amount!==null&&(!Number.isFinite(input.amount)||input.amount<0)){walletStatus(trf('Enter a valid amount in {currency}.',{currency:selected}),'error');return;}
    if(manual&&!(input.amount>0)){walletStatus(trf('Enter a transfer amount greater than 0 {currency}.',{currency:selected}),'error');return;}
    if(debugProfileRunning)return;
    debugProfileRunning=true;
    const unlockInputs=lockWalletInputs();
    setWalletActionBusy(action,true);walletStatus(trf('Checking {currency} configuration…',{currency:selected}),'');if(walletResult)walletResult.textContent='';
    try{
      const endpoint=PROVIDER_API.list.replace(/\/list(?:\?.*)?$/, '/currency-profiles');
      if(endpoint===PROVIDER_API.list)throw new Error('Currency diagnostic endpoint unavailable');
      if(action==='create-player'&&!(await BO_DIALOG.confirm(trf('Create/verify this test player using the selected {currency} upstream account? No wallet transfer will be made.',{currency:selected}),{title:'Create test player',confirmText:'Create Player'}))){walletStatus('Cancelled.','');return;}
      if(action==='launch-sport'&&!(await BO_DIALOG.confirm(trf('Launch for authorized test member #{member} in {currency}? Transfer: {amount} {currency} (no automatic full-wallet transfer). A tracked player session will be opened. Close it normally after testing.',{member:input.memberId,currency:selected,amount:input.amount||0}),{title:'Test game launch',confirmText:'Launch / Test URL'}))){walletStatus('Cancelled.','');return;}
      if(manual&&!(await BO_DIALOG.confirm(trf(action==='deposit'?'Transfer to provider: {amount} {currency} for authorized test member #{member}? This is a real wallet operation.':'Transfer back to main wallet: {amount} {currency} for authorized test member #{member}? This is a real wallet operation.',{amount:input.amount,currency:selected,member:input.memberId}),{title:'Confirm test wallet transfer',confirmText:'Confirm transfer'}))){walletStatus('Cancelled.','');return;}
      if(action==='pull-log-debug'&&!(await BO_DIALOG.confirm(trf('Run the configured {currency} Pull Log? New records will be imported using the normal cursor and deduplication flow.',{currency:selected}),{title:'Test Pull Log',confirmText:'Run Pull Log'}))){walletStatus('Cancelled.','');return;}
      const headers={...((window.BO_AUTH&&BO_AUTH.authHeader)?BO_AUTH.authHeader():{}),'Content-Type':'application/json'};
      const body={memberId:action==='pull-log-debug'?null:input.memberId,currencyCode:selected,operation:operations[action],action:action==='api-preview'?input.action:operations[action],gameCode:input.gameCode,amount:usesAmount?input.amount:null};
      const json=await fetchJson(endpoint+'/debug?providerId='+encodeURIComponent(input.providerId),{method:'POST',headers,body:JSON.stringify(body)});
      const result=json.data;if(!result||result.currency!==selected)throw new Error('Currency diagnostic response did not match selected currency');
      if(action==='launch-sport'){
        const url=result.launchUrl;
        if(result.success!==true||result.mode!=='LAUNCH_TEST'||!result.sessionId||typeof url!=='string'||!/^https:\/\//i.test(url)||/[\r\n]/.test(url))throw new Error('Debug launch did not return a valid HTTPS URL and tracked session.');
        const parsed=new URL(url);if(parsed.protocol!=='https:'||!parsed.hostname||parsed.username||parsed.password)throw new Error('Invalid launch URL.');
        const {launchUrl,...safe}=result;
        if(walletResult){walletResult.textContent=JSON.stringify(safe,null,2)+'\n';const link=document.createElement('a');link.textContent='Open test game (if popup was blocked)';link.href=url;link.target='_blank';link.rel='noopener noreferrer';walletResult.appendChild(link);}
        walletStatus(trf('Launch succeeded. Session #{session} opened; transferred {amount} {currency}. Close through the normal player/session flow after testing.',{session:result.sessionId,amount:result.transferAmount??'0',currency:selected}),'success');
        window.open(url,'_blank','noopener,noreferrer');
      }else{
        walletStatus(result.success===false?(action==='balance'?'Provider balance probe failed; inspect diagnostic below.':'Currency diagnostic failed or skipped; inspect result below.'):result.mode==='PREVIEW_ONLY'?'Preview prepared. No upstream request was sent.':'Currency diagnostic completed.',result.success===false?'error':'success');
        if(walletResult)walletResult.textContent=JSON.stringify(result,null,2);
      }
    }catch(err){walletStatus(err.message||'Currency diagnostic failed.','error');if(walletResult)walletResult.textContent=tr('Error:')+' '+(err.message||tr('Currency diagnostic failed.'));}
    finally{debugProfileRunning=false;unlockInputs();setWalletActionBusy(action,false);}
  }

  function walletInputs(){
    const memberId = Number(document.getElementById('walletMemberId')?.value || 0);
    const providerCode = (walletProviderCode?.value || '').trim();
    const providerId = Number(walletProviderCode?.selectedOptions?.[0]?.dataset?.providerId || 0);
    const amountRaw = (document.getElementById('walletAmount')?.value || '').trim();
    const gameCode = (document.getElementById('walletGameCode')?.value || '').trim();
    const previewAction = (document.getElementById('previewAction')?.value || 'CREATE_PLAYER').trim();
    return {
      memberId,
      providerCode,
      providerId,
      amount: amountRaw === '' ? null : Number(amountRaw),
      gameCode,
      action: previewAction
    };
  }

  async function wallet(action){
    const input = walletInputs();
    if(debugProfileRunning||walletRequestsInFlight.size)return;
    if(debugCurrencyLoading){walletStatus('Wait for currency configurations to load.','error');return;}
    if(debugCurrencySelect){
      if(debugCurrencySelect.selectedIndex<0){walletStatus('Select a currency first.','error');return;}
      const chosen=debugCurrencySelect.value;
      if(chosen!=='original'){
        if(debugCurrencyProviderId!==input.providerId||debugCurrencySelect.selectedOptions[0]?.disabled){walletStatus('Select an active currency configuration.','error');return;}
        if(walletRequestsInFlight.size){walletStatus('Another diagnostic is still running.','error');return;}
        await runProfileDebug(action,input,chosen);return;
      }
    }
    if(action !== 'pull-log-debug' && (!input.memberId || input.memberId < 1)){
      walletStatus('Please enter a valid Member ID.', 'error');
      return;
    }
    if(action !== 'main-balance' && !input.providerCode){
      walletStatus('Please select a provider.', 'error');
      return;
    }
    if((action === 'deposit' || action === 'withdraw') && (!(input.amount > 0) || !Number.isFinite(input.amount))){
      walletStatus('Please enter a transfer amount greater than 0.', 'error');
      return;
    }

    const labels = {
      'main-balance':'Checking main wallet...',
      'create-player':'Creating provider player...',
      'balance':'Checking provider balance...',
      'deposit':'Transferring to provider...',
      'withdraw':'Transferring back to main wallet...',
      'launch-sport':'Requesting launch URL...',
      'api-preview':'Generating API payload preview...',
      'pull-log-debug':'Running pull log / bet log debug...'
    };
    if(walletRequestsInFlight.has(action)) return;
    walletRequestsInFlight.add(action);
    const unlockInputs=lockWalletInputs();
    setWalletActionBusy(action, true);
    const startedAt = performance.now();
    walletStatus(labels[action] || 'Processing...', '');
    if(walletResult) walletResult.textContent = '';

    try{
      let url;
      let options = {};
      const authHeaders = (window.BO_AUTH && BO_AUTH.authHeader) ? BO_AUTH.authHeader() : {};

      if(action === 'main-balance'){
        url = WALLET_API.mainBalance + '?memberId=' + encodeURIComponent(input.memberId);
        options = {headers: authHeaders};
      } else if(action === 'balance'){
        url = WALLET_API.balance
          + '?memberId=' + encodeURIComponent(input.memberId)
          + '&providerCode=' + encodeURIComponent(input.providerCode);
        options = {method:'GET', headers: authHeaders};
      } else if(action === 'pull-log-debug'){
        url = WALLET_API.pullLogDebug + '?providerCode=' + encodeURIComponent(input.providerCode);
        options = {method:'POST', headers: authHeaders};
      } else {
        const endpointMap = {
          'create-player': WALLET_API.createPlayer,
          'deposit': WALLET_API.deposit,
          'withdraw': WALLET_API.withdraw,
          'launch-sport': WALLET_API.launchSport,
          'api-preview': WALLET_API.apiPreview
        };
        url = endpointMap[action];
        if(!url) throw new Error(tr('Unsupported debug action:') + ' ' + action);

        const data = new FormData();
        data.append('memberId', String(input.memberId));
        data.append('providerCode', input.providerCode.trim());
        if(input.gameCode) data.append('gameCode', input.gameCode);
        if(input.amount !== null && Number.isFinite(input.amount)) data.append('amount', String(input.amount));
        // Money operations use the backend transaction sequence (T/L namespace),
        // exactly as currency-profile diagnostics do. No automatic retries.
        if(action!=='deposit'&&action!=='withdraw')data.append('externalTxId', 'BO-' + Date.now());
        if(action === 'api-preview'){
          url += '?action=' + encodeURIComponent(input.action || 'CREATE_PLAYER');
        }
        options = {method:'POST', headers: authHeaders, body:data};
      }

      // Send the debug request immediately. Do not add a BO-side AbortController/timer
      // around provider diagnostics; the backend/provider client owns its network timeout.
      const json = await fetchJson(url, options);
      const data = Object.prototype.hasOwnProperty.call(json, 'data') ? json.data : json;
      if((action==='deposit'||action==='withdraw')&&(json.status!=='success'||!data||data.beforeBalance==null||data.afterBalance==null))
        throw new Error('Transfer result not confirmed. Check wallet and fund operation records before any further transfer.');
      const elapsedSeconds = ((performance.now() - startedAt) / 1000).toFixed(1);
      walletStatus((json.message || 'Request completed successfully.') + ' (' + elapsedSeconds + 's)', 'success');
      if(walletResult) walletResult.textContent = typeof data === 'string' ? data : JSON.stringify(data, null, 2);

      if(action === 'launch-sport'){
        const launchUrl = data && (data.launchUrl || data.url || data.gameUrl);
        if(launchUrl && /^https?:\/\//i.test(launchUrl)) window.open(launchUrl, '_blank', 'noopener');
      }
    }catch(err){
      const elapsedSeconds = ((performance.now() - startedAt) / 1000).toFixed(1);
      const message = err.message || 'Request failed.';
      walletStatus(tr(message) + ' (' + elapsedSeconds + 's)', 'error');
      if(walletResult) walletResult.textContent = tr('Error:') + '\n' + tr(message);
    } finally {
      walletRequestsInFlight.delete(action);
      unlockInputs();
      setWalletActionBusy(action, false);
    }
  }


  async function callbackPreview(){ const code=document.getElementById('callbackProviderCode').value; const raw=document.getElementById('callbackSample').value || '{}'; const box=document.getElementById('callbackResult'); try{ const json=await fetchJson(CALLBACK_API.previewBase + '/' + encodeURIComponent(code), {method:'POST', headers:{'Content-Type':'application/json'}, body:raw}); box.textContent=JSON.stringify(json.data,null,2); }catch(err){ box.textContent=err.message || 'Callback preview failed'; } }
  async function ledgerSummary(){ const code=document.getElementById('callbackProviderCode').value; const from=document.getElementById('reportFrom').value; const to=document.getElementById('reportTo').value; const box=document.getElementById('callbackResult'); let url=CALLBACK_API.report + '?providerCode=' + encodeURIComponent(code); if(from) url += '&from=' + encodeURIComponent(from); if(to) url += '&to=' + encodeURIComponent(to); try{ const json=await fetchJson(url); box.textContent=JSON.stringify(json.data,null,2); }catch(err){ box.textContent=err.message || 'Report failed'; } }

  function openApiDebugTools(){
    if(!apiDebugToolsModal) return;
    if(!debugProfileRunning&&!walletRequestsInFlight.size)refreshDebugCurrencies();
    apiDebugToolsModal.hidden = false;
    apiDebugToolsModal.setAttribute('aria-hidden', 'false');
    apiDebugToolsModal.classList.add('show');
    if(toggleApiDebugToolsBtn){
      toggleApiDebugToolsBtn.setAttribute('aria-expanded', 'true');
      toggleApiDebugToolsBtn.classList.add('is-active');
    }
    document.body.classList.add('modal-open');
    const firstField = document.getElementById('walletMemberId');
    if(firstField) setTimeout(() => firstField.focus(), 40);
  }
  function closeApiDebugTools(){
    if(!apiDebugToolsModal) return;
    apiDebugToolsModal.classList.remove('show');
    apiDebugToolsModal.setAttribute('aria-hidden', 'true');
    apiDebugToolsModal.hidden = true;
    if(toggleApiDebugToolsBtn){
      toggleApiDebugToolsBtn.setAttribute('aria-expanded', 'false');
      toggleApiDebugToolsBtn.classList.remove('is-active');
      toggleApiDebugToolsBtn.focus();
    }
    document.body.classList.remove('modal-open');
  }
  function toggleApiDebugTools(){
    if(!apiDebugToolsModal) return;
    if(apiDebugToolsModal.classList.contains('show')) closeApiDebugTools();
    else openApiDebugTools();
  }
  function formatActionConfig(){
    if(!el.apiActionConfigs) return;
    try{ el.apiActionConfigs.value = JSON.stringify(JSON.parse(el.apiActionConfigs.value || '{}'), null, 2); syncWalletFlowFromJson(); syncWithdrawNegativeFromJson(); syncPullLogTimingFromJson(); setStatus('API Action Configs JSON formatted.', 'success'); }
    catch(err){ setStatus(tr('API Action Configs JSON invalid:') + ' ' + err.message, 'error'); }
  }

  if(form) form.addEventListener('submit', save);
  const toggleBoPasswordBtn=document.getElementById('toggleBoPasswordBtn'); if(toggleBoPasswordBtn && el.boPassword) toggleBoPasswordBtn.addEventListener('click', ()=>{ const show=el.boPassword.type==='password'; el.boPassword.type=show?'text':'password'; toggleBoPasswordBtn.innerHTML=show?'<i class="bi bi-eye-slash"></i>':'<i class="bi bi-eye"></i>'; });
  if(el.apiActionConfigs) el.apiActionConfigs.addEventListener('input', () => { syncWalletFlowFromJson(); syncWithdrawNegativeFromJson(); syncPullLogTimingFromJson(); }); if(gameOpenMode)gameOpenMode.addEventListener('change',()=>{try{syncWalletFlowToJson();}catch(err){setStatus(err.message,'error');}}); if(walletFlow) walletFlow.addEventListener('change', () => { try{ syncWalletFlowToJson(); }catch(err){ setStatus(tr('API Action Configs JSON invalid:') + ' ' + err.message, 'error'); } }); if(withdrawNegativeAmount) withdrawNegativeAmount.addEventListener('change', () => { try{ syncWithdrawNegativeToJson(); }catch(err){ setStatus(tr('API Action Configs JSON invalid:') + ' ' + err.message, 'error'); } });
  if(pullLogTimingEnabled) pullLogTimingEnabled.addEventListener('change', syncPullLogTimingToJson); [pullLogWindowValue,pullLogWindowUnit,pullLogEndDelaySeconds,pullLogTimezone,pullLogDateTimeFormat].filter(Boolean).forEach(node => node.addEventListener('change', () => { if(pullLogTimingEnabled?.checked) syncPullLogTimingToJson(); })); const formatActionBtn=document.getElementById('formatActionConfigBtn'); if(formatActionBtn) formatActionBtn.addEventListener('click', formatActionConfig); if(resetBtn) resetBtn.addEventListener('click', reset); if(toggleApiDebugToolsBtn) toggleApiDebugToolsBtn.addEventListener('click', openApiDebugTools); if(closeApiDebugToolsBtn) closeApiDebugToolsBtn.addEventListener('click', closeApiDebugTools); if(apiDebugToolsModal){ apiDebugToolsModal.addEventListener('click', e => { if(e.target === apiDebugToolsModal) closeApiDebugTools(); }); } if(window.__boGpDebugEsc) document.removeEventListener('keydown',window.__boGpDebugEsc); window.__boGpDebugEsc=e => { if(e.key === 'Escape' && apiDebugToolsModal && apiDebugToolsModal.classList.contains('show')) closeApiDebugTools(); }; document.addEventListener('keydown', window.__boGpDebugEsc); if(providerSearchInput){ providerSearchInput.addEventListener('input', render); providerSearchInput.addEventListener('search', render); } if(list) list.addEventListener('click', async e => {
    const foldBtn=e.target.closest('[data-provider-fold]');
    if(foldBtn){
      const card=foldBtn.closest('.provider-card');
      const panel=card && card.querySelector('[data-provider-fold-panel]');
      const open=foldBtn.getAttribute('aria-expanded')!=='false';
      foldBtn.setAttribute('aria-expanded', open ? 'false' : 'true');
      if(card) card.classList.toggle('is-fold-collapsed', open);
      if(panel) panel.hidden=open;
      return;
    }
    const eb=e.target.closest('[data-edit-id]'), db=e.target.closest('[data-delete-id]'), rb=e.target.closest('[data-reveal-password-id]'), cb=e.target.closest('[data-copy-password-id]'), ct=e.target.closest('[data-copy-text]');
    if(eb){ editFresh(eb.dataset.editId, eb); }
    if(db) remove(db.dataset.deleteId);
    if(rb){
      const item=rows.find(x=>String(x.id)===String(rb.dataset.revealPasswordId));
      const target=list.querySelector('[data-provider-password-id="'+CSS.escape(String(rb.dataset.revealPasswordId))+'"]');
      if(item && target){
        const currentlyRevealed=rb.dataset.revealed==='1';
        target.textContent=currentlyRevealed ? maskCredential(item.boPassword || item.bo_password || '') : (item.boPassword || item.bo_password || '-');
        rb.dataset.revealed=currentlyRevealed?'0':'1';
        rb.innerHTML=currentlyRevealed?'<i class="bi bi-eye" aria-hidden="true"></i><span>Reveal</span>':'<i class="bi bi-eye-slash" aria-hidden="true"></i><span>Hide</span>';
      }
    }
    if(cb){
      const item=rows.find(x=>String(x.id)===String(cb.dataset.copyPasswordId));
      const password=item && (item.boPassword || item.bo_password || '');
      if(password){
        try{ await navigator.clipboard.writeText(password); setStatus('Provider BO password copied.', 'success'); }
        catch(_){ setStatus('Unable to copy password. Use Reveal and copy manually.', 'error'); }
      }
    }
    if(ct){
      const value = ct.getAttribute('data-copy-text') || '';
      if(value){
        try{ await navigator.clipboard.writeText(value); setStatus('Copied.', 'success'); }
        catch(_){ setStatus('Unable to copy.', 'error'); }
      }
    }
  }); document.querySelectorAll('[data-wallet-action]').forEach(btn => btn.addEventListener('click', () => wallet(btn.dataset.walletAction))); const syncBtn=document.getElementById('syncSelectedProviderBtn'); if(syncBtn) syncBtn.addEventListener('click', syncGames); const debugBtn=document.getElementById('debugSelectedProviderBtn'); if(debugBtn) debugBtn.addEventListener('click', debugGames); const cbBtn=document.getElementById('callbackPreviewBtn'); if(cbBtn) cbBtn.addEventListener('click', callbackPreview); const reportBtn=document.getElementById('ledgerSummaryBtn'); if(reportBtn) reportBtn.addEventListener('click', ledgerSummary); if(form) reset();
  // Never allow a stale edit snapshot to submit provider configuration before scoped data loads.
  if(form && saveBtn) saveBtn.disabled=true;
  ensureTenantContext().then(()=>{paintFromSnapshotIfReturn()||paintFromSnapshotAny();return load();}).catch(e=>setStatus(e.message||"Unable to verify brand context.","error"));
})();

(function(){
  function api(pathKey){ return API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS[pathKey]; }
  function esc(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function initPlayerLaunch(){
    const btn = document.getElementById('playerLaunchTestBtn');
    if(!btn) return;
    btn.addEventListener('click', async function(){
      const result = document.getElementById('playerLaunchResult');
      const token = (document.getElementById('playerLaunchToken')?.value || '').trim();
      let body = {};
      try { body = JSON.parse(document.getElementById('playerLaunchBody')?.value || '{}'); }
      catch(e){ result.textContent = tr('Invalid JSON body:') + ' ' + e.message; return; }
      if(!token){ result.textContent = 'Please paste member JWT token. This API is for frontend player, not admin token.'; return; }
      result.textContent = 'Launching...';
      try{
        const res = await fetch(api('PLAYER_PROVIDER_LAUNCH'), {
          method:'POST',
          headers:{'Content-Type':'application/json', 'Authorization':'Bearer ' + token},
          body: JSON.stringify(body)
        });
        const json = await res.json().catch(()=>({}));
        result.textContent = JSON.stringify(json, null, 2);
      }catch(err){ result.textContent = err.message || 'Launch test failed'; }
    });
  }
  /* A swap-in runs this file while the document is already complete, so DOMContentLoaded never fires. */
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPlayerLaunch, { once: true });
  else initPlayerLaunch();
})();
})();
