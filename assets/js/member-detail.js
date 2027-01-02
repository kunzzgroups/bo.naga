(function(){
  const tr = s => (window.MainI18n && typeof window.MainI18n.translate === 'function') ? window.MainI18n.translate(s) : s;
  let selectedWalletMember = null;
  let selectedWalletBalance = 0;
  let walletBankOptions = [];
  let walletBalanceLoading = false;
  let walletAdjustmentPending = false;
  const MEMBER_WALLET_API = {
    balance: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.MEMBER_WALLET_BALANCE,
    adjust: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.MEMBER_WALLET_ADJUST,
    bankOptions: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.MEMBER_WALLET_BANK_OPTIONS,
    providerAccounts: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.MEMBER_WALLET_PROVIDER_ACCOUNTS,
    ledgerList: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.WALLET_LEDGER_LIST,
    betList: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.PROVIDER_BET_REPORT_LIST
  };

  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  async function api(url,opt){const r=await fetch(url,opt||{});const j=await r.json().catch(()=>({}));if(!r.ok||j.status==='error')throw new Error(j.message||'Request failed');return j;}
  function first(m, keys, fallback='-'){
    for(const k of keys){ if(m && m[k] !== undefined && m[k] !== null && String(m[k]).trim() !== '') return m[k]; }
    return fallback;
  }
  function num(v){
    if(v === undefined || v === null || v === '') return 0;
    const n = Number(String(v).replace(/,/g,''));
    return Number.isFinite(n) ? n : 0;
  }
  function money(v){ return num(v).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}); }
  function dt(v){ return window.BO_FORMAT && window.BO_FORMAT.dateTime ? window.BO_FORMAT.dateTime(v) : (v ? String(v).replace('T',' ').slice(0,19) : '-'); }
  function memberStatus(m){
    if(Number(first(m,['locked','isLocked'],0)) === 1 || first(m,['lockStatus'], '').toString().toLowerCase()==='locked') return 'LOCKED';
    const raw = first(m,['status','accountStatus'],1);
    if(Number(raw) === 0 || String(raw).toLowerCase()==='inactive') return 'INACTIVE';
    return 'ACTIVE';
  }
  function signedAmount(type, amount){
    const n = num(amount);
    if(type === 'WITHDRAW') return -Math.abs(n);
    if(type === 'ADJUSTMENT') return n;
    return Math.abs(n);
  }
  function walletStatus(msg, type){ const el=document.getElementById('walletModalStatus'); if(el){ el.textContent=msg||''; el.className='upload-status' + (type ? ' ' + type : ''); } }
  function walletResult(data){
    const el=document.getElementById('walletModalResult');
    if(el) el.textContent = data ? JSON.stringify(data, null, 2) : '';
    const details=document.getElementById('walletTechDetails');
    if(details) details.hidden = !data;
  }
  /* Wallet Summary card: the totals the balance endpoint already returns under data.mainWallet. */
  function renderWalletSummary(data){
    const w = data && data.mainWallet && typeof data.mainWallet === 'object' ? data.mainWallet : null;
    const set = (id, text) => { const el = document.getElementById(id); if(el) el.textContent = text; };
    const amt = key => (w && w[key] != null && w[key] !== '') ? '$' + money(w[key]) : '—';
    set('walletSumBonus', amt('bonusBalance'));
    set('walletSumAdjust', amt('totalAdjustment'));
    set('walletSumDeposit', amt('totalDeposit'));
    set('walletSumWithdraw', amt('totalWithdraw'));
    set('walletSumTransferIn', amt('totalTransferIn'));
    set('walletSumTransferOut', amt('totalTransferOut'));
    set('walletSumId', w && w.id != null ? String(w.id) : '—');
    set('walletSumCreated', w && w.createdAt ? dt(w.createdAt) : '—');
    set('walletSumUpdated', w && w.updatedAt ? dt(w.updatedAt) : '—');
    const guard=data && data.providerFundGuard && typeof data.providerFundGuard==='object' ? data.providerFundGuard : null;
    const hint=document.getElementById('walletProviderGuardHint');
    if(hint){
      const reserve=num(guard?.reserve), available=num(guard?.availableForManualDebit);
      const guarded=!!guard && (guard.processing || reserve>0);
      hint.hidden=!guarded;
      hint.textContent=guard?.processing
        ? 'A provider fund transfer is still processing. Negative wallet operations stay protected until that live transfer finishes; topups and positive adjustments remain available.'
        : reserve>0 ? 'Provider reconciliation reserve: $'+money(reserve)+' · Manual debit available: $'+money(available)+'. Only the reserved exposure is protected; the rest of the main wallet remains operable.' : '';
      const action=document.getElementById('walletProviderGuardAction'), link=document.getElementById('walletProviderGuardLink');
      const canRecover=guarded && !!window.MemberDetailExtras?.allowed('fund');
      if(action) action.hidden=!canRecover;
      if(link && canRecover){
        const id=memberIdOfSelected();
        link.href='provider-fund-integrity.html'+(id ? '?memberId='+encodeURIComponent(id) : '');
      }
    }
  }
  function setWalletType(value){
    const type = value === 'WITHDRAW' || value === 'ADJUSTMENT' ? value : 'DEPOSIT';
    const input = document.getElementById('walletAdjustType');
    if(input){ input.value = type; input.dispatchEvent(new Event('change')); }
    document.querySelectorAll('[data-wallet-type]').forEach(btn => {
      const on = btn.getAttribute('data-wallet-type') === type;
      btn.classList.toggle('is-on', on); btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }
  function memberIdOfSelected(){ return selectedWalletMember ? first(selectedWalletMember,['id','memberId','userId'], '') : ''; }
  function securityStatus(id,msg,type){ const el=document.getElementById(id); if(el){ el.textContent=msg||''; el.className='upload-status' + (type ? ' ' + type : ''); } }
  function bankStatus(msg,type){ const el=document.getElementById('bankProfileStatus'); if(el){ el.textContent=msg||''; el.className='upload-status' + (type ? ' ' + type : ''); } }

  function setWalletTab(name){
    const oldTab = document.querySelector('[data-wallet-tab].active')?.dataset?.walletTab || 'main';
    /* Bank Info joined Member Info (owner's Option E): old ?tab=bank links land on the merged page. */
    if(name === 'remark' || name === 'password' || name === 'transactionPassword' || name === 'bank') name = 'profile';
    if((name === 'bonus' || name === 'points' || name === 'vip') && !window.MemberDetailExtras?.allowed(name)) name = 'main';
    if(name === 'points') window.T1MemberPoints?.activate(memberIdOfSelected());
    if(name === 'main' && oldTab !== 'main' && memberIdOfSelected()) void loadMemberWallet(memberIdOfSelected(),true).catch(()=>{});
    document.querySelectorAll('[data-wallet-tab]').forEach(btn=>btn.classList.toggle('active', btn.dataset.walletTab === name));
    document.querySelectorAll('[data-wallet-pane]').forEach(pane=>pane.classList.toggle('active', pane.dataset.walletPane === name));
    const stage = document.querySelector('.md-stage');
    if(stage) stage.dataset.mdTab = name;
    const footer = document.getElementById('mdStageFooter');
    if(footer) footer.hidden = name !== 'profile';
    if(name === 'bonus' || name === 'vip') window.MemberDetailExtras?.activate(name, selectedWalletMember);
    if(name === 'provider') loadWalletProviderAccounts().catch(err=>renderProviderError(err.message));
    if(name === 'ledger') loadWalletLedgerPreview().catch(err=>renderLedgerError(err.message));
    if(name === 'bet') loadWalletBetPreview().catch(err=>renderBetError(err.message));
    if(name === 'insight') loadGameInsight().catch(err=>renderInsightError(err.message));
    try{
      const url = new URL(location.href);
      url.searchParams.set('tab', name);
      history.replaceState(null, '', url.toString());
    }catch(e){}
  }

  function infoGrid(items){
    return '<dl class="md-profile-sheet">' + items.map(([k,v])=>
      `<div class="md-profile-field"><dt>${esc(k)}</dt><dd>${esc(v || '-')}</dd></div>`
    ).join('') + '</dl>';
  }
  function renderMemberInfo(member){
    const profile = document.getElementById('walletProfileInfo');
    const bank = document.getElementById('walletBankInfo');
    /* Identity card (Option E): status / VIP / online badges, then the profile facts as label - value rows. */
    const badges=document.getElementById('memberIdBadges');
    if(badges){
      const st=String(memberStatus(member)||'').toUpperCase();
      const vip=first(member,['vipLevelName'],'') || (first(member,['vipLevel'],'')!=='' ? 'VIP '+first(member,['vipLevel'],'') : '');
      const on=!!first(member,['online','isOnline'],false) && String(first(member,['online','isOnline'],''))!=='0';
      badges.innerHTML=`<span class="mda-badge ${st==='ACTIVE'?'is-ok':'is-warn'}">${esc(st||'-')}</span>`
        + (vip?`<span class="mda-badge"><i class="bi bi-gem" aria-hidden="true"></i>${esc(vip)}</span>`:'')
        + `<span class="mda-badge ${on?'is-ok':''}"><i class="bi bi-circle-fill mda-dot" aria-hidden="true"></i>${on?'Online':'Offline'}</span>`;
    }
    if(profile) profile.innerHTML = '<dl class="mda-list">' + [
      ['Username', first(member,['username'], '-')], ['Full Name', first(member,['fullName','name','displayName'], '-')],
      ['Mobile', first(member,['mobile','phone','mobileNo'], '-')],
      ['Referrer', first(member,['referrerName','referrerFullName','referrerUsername','agentName','referrer'], '-')], ['Top Referrer', first(member,['topReferrer','topAgent','upline'], '-')],
      ['Register Date', dt(first(member,['createdAt','registerDate','created_at'], ''))], ['Last Login', dt(first(member,['lastLoginAt','lastLogin','last_login_at'], ''))],
      ['Last Deposit', dt(first(member,['lastDepositAt','lastDeposit','last_deposit_at'], ''))]
    ].map(([k,v])=>`<div><dt>${esc(k)}</dt><dd class="${(v||'-')==='-'?'is-empty':''}">${esc(v||'-')}</dd></div>`).join('') + '</dl>';
    fillAdminRemark(member);
    renderBankPreview();
  }
  function fillAdminRemark(member){
    const input=document.getElementById('memberAdminRemark'); if(input) input.value=String(first(member,['adminRemark'],'')||'');
    const meta=document.getElementById('memberAdminRemarkMeta'); if(meta){const by=String(first(member,['adminRemarkUpdatedBy'],'')||'');const at=String(first(member,['adminRemarkUpdatedAt'],'')||'');meta.textContent=(by||at)?('Last updated'+(by?' by '+by:'')+(at?' · '+dt(at):'')):'No remark yet.';}
    securityStatus('memberAdminRemarkStatus','','');
  }
  async function saveMemberAdminRemark(){
    const memberId=memberIdOfSelected(); if(!memberId)return;
    const remark=String(document.getElementById('memberAdminRemark')?.value||'').trim();
    if(remark.length>500){securityStatus('memberAdminRemarkStatus','Remark maximum 500 characters.','error');return;}
    try{
      securityStatus('memberAdminRemarkStatus','Saving...','');
      const json=await api(API_CONFIG.BASE_URL+'/admin/member/remark/'+encodeURIComponent(memberId),{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify({remark})});
      const d=json.data||{};
      if(selectedWalletMember){
        selectedWalletMember.adminRemark=d.adminRemark||'';
        selectedWalletMember.adminRemarkUpdatedBy=d.adminRemarkUpdatedBy||'';
        selectedWalletMember.adminRemarkUpdatedAt=d.adminRemarkUpdatedAt||'';
      }
      fillAdminRemark(selectedWalletMember||d);
      securityStatus('memberAdminRemarkStatus',json.message||'Remark saved.','success');
    }catch(err){ securityStatus('memberAdminRemarkStatus',err.message||'Save remark failed.','error'); }
  }
  /* Bank Info (Option B). The preview mirrors the form as typed: what the player would see, with the fields whose
     "Show to player" switch is off left out. The switches drive the two hidden selects the save reads. */
  function bankFormSnapshot(){
    return ['editBankName','editBankAccountName','editBankAccountNumber','editBankBsb','editPayId','editShowBankBsb','editShowPayId']
      .map(id=>String(document.getElementById(id)?.value||'')).join('\u0001');
  }
  let bankSnapshot='';
  function syncBankSwitches(){
    document.querySelectorAll('#memberBankForm [data-mdb-show]').forEach(b=>{
      const on=String(document.getElementById(b.dataset.mdbShow)?.value||'1')==='1';
      b.classList.toggle('is-on',on); b.setAttribute('aria-checked',on?'true':'false');
    });
  }
  function renderBankPreview(){
    const box=document.getElementById('walletBankInfo'); if(!box) return;
    const v=id=>String(document.getElementById(id)?.value||'').trim();
    const on=id=>String(document.getElementById(id)?.value||'1')==='1';
    const row=(label,val)=>`<div class="mdb-row"><span>${esc(label)}</span><b>${val?esc(val):'<em>—</em>'}</b></div>`;
    box.innerHTML=`<div class="mdb-ph-t">My Bank Account</div><div class="mdb-ph-bank"><i class="bi bi-bank2" aria-hidden="true"></i><span>${esc(v('editBankName')||'—')}</span></div>`
      + row('Account Name',v('editBankAccountName')) + row('Account Number',v('editBankAccountNumber'))
      + (on('editShowBankBsb')?row(window.BO_FIELD_LABELS?.bankCode()||'Bank Code',v('editBankBsb')):'') + (on('editShowPayId')?row(window.BO_FIELD_LABELS?.paymentId()||'Payment ID',v('editPayId')):'');
    const sum=document.getElementById('mdaBankSummary');
    if(sum){ const parts=[v('editBankName'),v('editBankAccountNumber')].filter(Boolean); sum.textContent=parts.length?parts.join(' · '):tr('Not set'); }
  }
  function refreshBankDirty(){
    const dirty=bankFormSnapshot()!==bankSnapshot;
    const btn=document.getElementById('saveBankProfileBtn'); if(btn) btn.disabled=!dirty;
    const note=document.getElementById('bankProfileDirty'); if(note) note.hidden=!dirty;
  }
  function bindBankInfo(){
    const form=document.getElementById('memberBankForm'); if(!form) return;
    window.BO_FIELD_LABELS?.paint();
    window.BO_FIELD_LABELS?.load().then(()=>{ if(form.isConnected) renderBankPreview(); });
    form.addEventListener('input',()=>{ renderBankPreview(); refreshBankDirty(); });
    form.addEventListener('click',e=>{
      const sw=e.target.closest('[data-mdb-show]');
      if(sw){ const sel=document.getElementById(sw.dataset.mdbShow); if(sel){ sel.value=sel.value==='1'?'0':'1'; } syncBankSwitches(); renderBankPreview(); refreshBankDirty(); return; }
      const cp=e.target.closest('[data-mdb-copy]');
      if(cp){
        const val=String(document.getElementById(cp.dataset.mdbCopy)?.value||'').trim(); if(!val) return;
        const done=()=>{ const i=cp.querySelector('i'); if(i){ i.className='bi bi-check2'; setTimeout(()=>{ i.className='bi bi-copy'; },1200); } };
        if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(val).then(done,()=>{}); 
      }
    });
  }
  function fillBankEdit(member){
    const set=(id,v)=>{ const el=document.getElementById(id); if(el) el.value = v == null ? '' : v; };
    set('editBankName', first(member,['bankName','bank'], ''));
    set('editBankAccountName', first(member,['bankAccountName','accountName','fullName','name'], ''));
    set('editBankAccountNumber', first(member,['bankAccountNumber','bankAccount','bankAccountNo','accountNo'], ''));
    set('editBankBsb', first(member,['bankBsb'], ''));
    set('editPayId', first(member,['payId'], ''));
    set('editShowBankBsb', Number(first(member,['showBankBsb'],1))===1 ? '1' : '0');
    set('editShowPayId', Number(first(member,['showPayId'],1))===1 ? '1' : '0');
    syncBankSwitches(); renderBankPreview();
    bankSnapshot=bankFormSnapshot(); refreshBankDirty();
  }

  function renderInsightRows(targetId, rows, frequent){
    const body=document.getElementById(targetId); if(!body) return;
    if(!Array.isArray(rows)||!rows.length){body.innerHTML='<tr><td colspan="6">No settled game records found.</td></tr>';return;}
    body.innerHTML=rows.map((r,i)=>`<tr><td>${i+1}</td><td>${esc(r.providerCode||'-')}</td><td>${esc(r.gameCode||'-')}</td>${frequent?`<td>${num(r.playCount)}</td><td>${money(r.totalTurnover)}</td>`:`<td>${money(r.totalTurnover)}</td><td>${num(r.playCount)}</td>`}<td>${dt(r.lastPlayedAt)}</td></tr>`).join('');
  }
  function renderInsightError(message){['walletTopTurnoverBody','walletFrequentGamesBody'].forEach(id=>{const b=document.getElementById(id);if(b)b.innerHTML='<tr><td colspan="6">'+esc(message||'Unable to load game insight')+'</td></tr>';});}
  async function loadGameInsight(){
    const memberId=memberIdOfSelected(); if(!memberId)return;
    const json=await api(API_CONFIG.BASE_URL+API_CONFIG.ENDPOINTS.MEMBER_GAME_INSIGHT+'/'+encodeURIComponent(memberId)+'?limit=10',{headers:BO_AUTH.authHeader()});
    const data=json.data||{}; renderInsightRows('walletTopTurnoverBody',data.highestTurnover||[],false); renderInsightRows('walletFrequentGamesBody',data.frequentGames||[],true);
  }
  async function resetMemberPassword(){
    const memberId=memberIdOfSelected(); if(!memberId) return;
    const password=document.getElementById('memberNewPassword')?.value || '';
    const confirmPassword=document.getElementById('memberConfirmPassword')?.value || '';
    if(password.length<8 || password.length>20){ securityStatus('memberPasswordStatus','Password must be 8 - 20 characters.','error'); return; }
    if(password!==confirmPassword){ securityStatus('memberPasswordStatus','Confirm password does not match.','error'); return; }
    try{
      securityStatus('memberPasswordStatus','Resetting password...','');
      const json=await api(API_CONFIG.BASE_URL+'/admin/member/reset-password/'+encodeURIComponent(memberId),{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify({password,confirmPassword})});
      securityStatus('memberPasswordStatus',json.message||'Login password reset successfully.','success');
      document.getElementById('memberNewPassword').value=''; document.getElementById('memberConfirmPassword').value='';
    }catch(err){ securityStatus('memberPasswordStatus',err.message||'Password reset failed.','error'); }
  }
  async function resetMemberTransactionPassword(){
    const memberId=memberIdOfSelected(); if(!memberId) return;
    const password=document.getElementById('memberNewTransactionPassword')?.value || '';
    const confirmPassword=document.getElementById('memberConfirmTransactionPassword')?.value || '';
    if(password.length<6 || password.length>20){ securityStatus('memberTransactionPasswordStatus','Transaction password must be 6 - 20 characters.','error'); return; }
    if(password!==confirmPassword){ securityStatus('memberTransactionPasswordStatus','Confirm password does not match.','error'); return; }
    try{
      securityStatus('memberTransactionPasswordStatus','Resetting transaction password...','');
      const json=await api(API_CONFIG.BASE_URL+'/admin/member/reset-transaction-password/'+encodeURIComponent(memberId),{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify({password,confirmPassword})});
      securityStatus('memberTransactionPasswordStatus',json.message||'Transaction password reset successfully.','success');
      document.getElementById('memberNewTransactionPassword').value=''; document.getElementById('memberConfirmTransactionPassword').value='';
      if(selectedWalletMember) selectedWalletMember.hasTransactionPassword=true;
    }catch(err){ securityStatus('memberTransactionPasswordStatus',err.message||'Transaction password reset failed.','error'); }
  }
  async function saveBankProfile(){
    if(!selectedWalletMember) return;
    const memberId = memberIdOfSelected();
    const payload = {
      bankName: document.getElementById('editBankName')?.value || '',
      bankAccountName: document.getElementById('editBankAccountName')?.value || '',
      bankAccountNumber: document.getElementById('editBankAccountNumber')?.value || '',
      bankBsb: document.getElementById('editBankBsb')?.value || '',
      payId: document.getElementById('editPayId')?.value || '',
      showBankBsb: Number(document.getElementById('editShowBankBsb')?.value || 0),
      showPayId: Number(document.getElementById('editShowPayId')?.value || 0)
    };
    try{
      bankStatus('Saving...', '');
      const json = await api(BO_AUTH.memberUpdateUrl(memberId), {method:'POST', headers:{'Content-Type':'application/json', ...BO_AUTH.authHeader()}, body: JSON.stringify(payload)});
      bankStatus(json.message || 'Saved.', 'success');
      Object.assign(selectedWalletMember, payload);
      renderMemberInfo(selectedWalletMember);
      fillBankEdit(selectedWalletMember);
    }catch(err){ bankStatus(err.message || 'Save failed', 'error'); }
  }

  function renderProviderError(message){ providerRows=[];providerPage=1;renderProviderFooter(0,0,0,1,1);const body=document.getElementById('walletProviderBody'); if(body) body.innerHTML = '<tr><td colspan="7" class="text-danger">'+esc(message || 'Load provider accounts failed')+'</td></tr>'; }
  function renderLedgerError(message){ const body=document.getElementById('walletLedgerPreviewBody'); if(body) body.innerHTML = '<tr><td colspan="7" class="text-danger">'+esc(message || 'Load ledger failed')+'</td></tr>'; }
  function renderBetError(message){ const body=document.getElementById('walletBetPreviewBody'); if(body) body.innerHTML = '<tr><td colspan="8" class="text-danger">'+esc(message || 'Load bet records failed')+'</td></tr>'; }
  async function loadWalletProviderAccounts(){
    const body=document.getElementById('walletProviderBody'); if(!body) return;
    const memberId = memberIdOfSelected(); if(!memberId) return;
    body.innerHTML = '<tr><td colspan="7">Loading provider accounts...</td></tr>';
    const json = await api(MEMBER_WALLET_API.providerAccounts + '?memberId=' + encodeURIComponent(memberId), {headers:{...BO_AUTH.authHeader()},cache:'no-store'});
    if(String(memberIdOfSelected())!==String(memberId)) return;
    const raw = json.data || {};
    const rows = Array.isArray(raw.accounts) ? raw.accounts : Array.isArray(raw) ? raw : Array.isArray(raw.content) ? raw.content : null;
    if(!rows) throw new Error('Invalid provider accounts response');
    providerRows = rows; providerPage = 1;
    renderProviderPage();
  }
  /* Provider Accounts footer: Show N / Showing a to b of c / pager. "-" and "All" show every row. */
  let providerRows = [], providerPage = 1;
  function providerPageSize(){
    const v = document.getElementById('walletProviderPageSize')?.value || '-';
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : Infinity;
  }
  function renderProviderFooter(total, start, end, page, pages){
    const info = document.getElementById('walletProviderInfo');
    if(info) info.textContent = 'Showing ' + (total ? start + 1 : 0) + ' to ' + end + ' of ' + total + ' entries';
    const pager = document.getElementById('walletProviderPager');
    if(!pager) return;
    const nums = [];
    for(let n = Math.max(1, page - 2); n <= Math.min(pages, page + 2); n++) nums.push(n);
    if(nums[0] !== 1) nums.unshift(1);
    if(nums[nums.length - 1] !== pages) nums.push(pages);
    let html = '<button type="button" class="md-page-btn" data-bo-ui-skip data-provider-page="' + (page - 1) + '" ' + (page <= 1 ? 'disabled' : '') + ' aria-label="Previous page"><i class="bi bi-chevron-left" aria-hidden="true"></i></button>';
    let prev = 0;
    nums.forEach(n => {
      if(prev && n - prev > 1) html += '<span class="md-page-gap">…</span>';
      html += '<button type="button" class="md-page-btn' + (n === page ? ' is-on' : '') + '" data-bo-ui-skip data-provider-page="' + n + '"' + (n === page ? ' aria-current="page"' : '') + '>' + n + '</button>';
      prev = n;
    });
    html += '<button type="button" class="md-page-btn" data-bo-ui-skip data-provider-page="' + (page + 1) + '" ' + (page >= pages ? 'disabled' : '') + ' aria-label="Next page"><i class="bi bi-chevron-right" aria-hidden="true"></i></button>';
    pager.innerHTML = html;
  }
  function renderProviderPage(){
    const body = document.getElementById('walletProviderBody'); if(!body) return;
    const total = providerRows.length, size = providerPageSize();
    const pages = size === Infinity ? 1 : Math.max(1, Math.ceil(total / size));
    providerPage = Math.min(Math.max(1, providerPage), pages);
    const start = size === Infinity ? 0 : (providerPage - 1) * size;
    const end = size === Infinity ? total : Math.min(total, start + size);
    renderProviderFooter(total, start, end, providerPage, pages);
    if(!total){ body.innerHTML = '<tr><td colspan="7">No provider account found.</td></tr>'; return; }
    body.innerHTML = providerRows.slice(start, end).map(r=>`<tr>
      <td><b>${esc(first(r,['providerCode','provider','code'], '-'))}</b></td>
      <td>${esc(first(r,['providerUsername','providerPlayerId','accountId','username','playerId'], '-'))}${r.providerPlayerId&&r.providerUsername&&String(r.providerPlayerId)!==String(r.providerUsername)?'<br><small>Player ID: '+esc(r.providerPlayerId)+'</small>':''}</td>
      <td>${money(first(r,['balance','providerBalance','walletBalance'],0))}</td>
      <td>${money(first(r,['totalBet'],0))}</td>
      <td>${money(first(r,['totalWin'],0))}</td>
      <td>${money(first(r,['totalLose'],0))}</td>
      <td><span class="status-pill">${esc(first(r,['status'], '-'))}</span></td>
    </tr>`).join('');
  }
  async function loadWalletLedgerPreview(){
    const body=document.getElementById('walletLedgerPreviewBody'); if(!body) return;
    const memberId = memberIdOfSelected(); if(!memberId) return;
    const link=document.getElementById('walletOpenLedgerPage'); if(link) link.href = 'wallet-ledger.html?memberId=' + encodeURIComponent(memberId);
    body.innerHTML = '<tr><td colspan="7">Loading latest ledger...</td></tr>';
    const params = new URLSearchParams({memberId:String(memberId), page:'1', size:'10'});
    const json = await api(MEMBER_WALLET_API.ledgerList + '?' + params.toString(), {headers:{...BO_AUTH.authHeader()}});
    const data = json.data || {};
    const rows = Array.isArray(data.content) ? data.content : (Array.isArray(data) ? data : []);
    if(!rows.length){ body.innerHTML = '<tr><td colspan="7">No ledger record found.</td></tr>'; return; }
    body.innerHTML = rows.map(r=>`<tr>
      <td>${esc(dt(first(r,['createdAt','created_at'], '')))}</td>
      <td><span class="status-pill">${esc(first(r,['ledgerType','type'], '-'))}</span></td>
      <td>${esc(first(r,['providerCode'], '-'))}</td>
      <td><b class="${num(first(r,['amount'],0)) < 0 ? 'text-danger' : 'text-success'}">${money(first(r,['amount'],0))}</b></td>
      <td>${money(first(r,['beforeBalance'],0))}</td>
      <td>${money(first(r,['afterBalance'],0))}</td>
      <td><small>${esc(first(r,['referenceNo','externalTxId'], '-'))}</small></td>
    </tr>`).join('');
  }
  async function loadWalletBetPreview(){
    const body=document.getElementById('walletBetPreviewBody'); if(!body) return;
    const memberId = memberIdOfSelected(); if(!memberId) return;
    const link=document.getElementById('walletOpenBetPage'); if(link) link.href = 'provider-bet-report.html?memberId=' + encodeURIComponent(memberId);
    body.innerHTML = '<tr><td colspan="8">Loading latest bet records...</td></tr>';
    const params = new URLSearchParams({memberId:String(memberId), page:'1', size:'10'});
    const json = await api(MEMBER_WALLET_API.betList + '?' + params.toString(), {headers:{...BO_AUTH.authHeader()}});
    const data = json.data || {};
    const rows = Array.isArray(data.content) ? data.content : (Array.isArray(data.items) ? data.items : (Array.isArray(data) ? data : []));
    if(!rows.length){ body.innerHTML = '<tr><td colspan="8">No bet record found.</td></tr>'; return; }
    body.innerHTML = rows.map(r=>{
      const bet = first(r,['betAmount','transferAmount','amount'],0);
      const win = first(r,['winAmount','transferBackAmount','payoutAmount'],0);
      const net = first(r,['netAmount','winLoss'], num(win)-num(bet));
      return `<tr>
      <td>${esc(dt(first(r,['createdAt','startedAt','betTime','created_at'], '')))}</td>
      <td>${esc(first(r,['providerCode','provider'], '-'))}</td>
      <td>${esc(first(r,['gameName','gameCode','gameId'], '-'))}</td>
      <td><small>${esc(first(r,['betId','txId','roundId','transactionId','id'], '-'))}</small></td>
      <td>${money(bet)}</td>
      <td>${money(first(r,['validBetAmount','validAmount','turnover','transferAmount'],0))}</td>
      <td>${money(win)}</td>
      <td><b class="${num(net) < 0 ? 'text-danger' : 'text-success'}">${money(net)}</b></td>
    </tr>`;
    }).join('');
  }

  function walletBankText(b){
    const name=first(b,['bankName','displayName'],'Bank');
    const display=first(b,['displayName'],'');
    const acct=first(b,['accountNumber'],'');
    return [name, display && display!==name ? display : '', acct].filter(Boolean).join(' · ');
  }
  /* Turnover / Rollover on a manual Adjust (owner: "Amount 下方要添加 Turnover 和 rollover 的输入框"). Both are
     multipliers of the amount (3 = 3x), like a promotion's. The wallet API only applies them once the backend ships
     WALLET_ADJUST_TURNOVER_API.md; until /admin/member-wallet/adjust/capabilities says {wagering:true} the two
     inputs stay disabled with a note, and nothing extra is sent. */
  let walletWagerSupported = null, walletWagerProbe = null;
  function wagerValue(id){ const v=String(document.getElementById(id)?.value||'').trim(); return v===''?0:Number(v); }
  function probeWalletWager(){
    if(walletWagerSupported===true) return Promise.resolve(true);
    if(walletWagerProbe) return walletWagerProbe;
    walletWagerProbe=(async()=>{
      try{
        const res=await fetch(API_CONFIG.BASE_URL+'/admin/member-wallet/adjust/capabilities',{headers:{...BO_AUTH.authHeader()},cache:'no-store'});
        const json=await res.json().catch(()=>({}));
        walletWagerSupported = !!(res.ok && json.status!=='error' && json.data && json.data.wagering===true);
      }catch(e){ walletWagerSupported=false; }
      walletWagerProbe=null; renderWalletWager(); return walletWagerSupported;
    })();
    return walletWagerProbe;
  }
  function renderWalletWager(){
    const box=document.getElementById('walletWagerField'); if(!box) return;
    const type=document.getElementById('walletAdjustType')?.value||'DEPOSIT';
    box.hidden = type!=='ADJUSTMENT';
    if(box.hidden) return;
    if(walletWagerSupported===null) void probeWalletWager();
    const off = walletWagerSupported!==true;
    ['walletTurnoverX','walletRolloverX'].forEach(id=>{ const el=document.getElementById(id); if(el){ el.disabled=off; if(off) el.value=''; } });
    const hint=document.getElementById('walletWagerHint'); if(!hint) return;
    if(off){
      hint.textContent = walletWagerSupported===false ? tr('The server does not support turnover / rollover on adjustments yet.') : '';
      hint.hidden = walletWagerSupported!==false; hint.classList.toggle('is-off', true); return;
    }
    hint.classList.remove('is-off');
    const amount=Number(document.getElementById('walletAdjustAmount')?.value||0), t=wagerValue('walletTurnoverX'), r=wagerValue('walletRolloverX');
    if(!(amount>0) || !(t>0 || r>0)){ hint.hidden=true; hint.textContent=''; return; }
    hint.textContent = tr('Required turnover')+' '+money(amount*(t>0?t:0))+' · '+tr('Required rollover')+' '+money(amount*(r>0?r:0));
    hint.hidden=false;
  }
  function renderWalletBankOptions(){
    const type=document.getElementById('walletAdjustType')?.value||'DEPOSIT';
    const amount=Math.abs(Number(document.getElementById('walletAdjustAmount')?.value||0));
    const field=document.getElementById('walletBankField'), select=document.getElementById('walletPaymentMethodId');
    const label=document.getElementById('walletBankLabel'), hint=document.getElementById('walletBankHint');
    if(!field||!select)return;
    if(type==='ADJUSTMENT'){ field.hidden=true; select.value=''; return; }
    field.hidden=false;
    if(label)label.textContent=type==='DEPOSIT'?'Receiving bank':'Funding bank';
    const current=select.value;
    select.innerHTML='<option value="">Select bank / payment method</option>'+walletBankOptions.map(b=>{
      const usage=num(b.usage);
      const insufficient=type==='WITHDRAW' && (usage<=0 || (amount>0 && usage<amount));
      const status=type==='WITHDRAW'?' · '+tr('Usage')+' MYR '+money(usage)+(insufficient?' · '+tr('INSUFFICIENT'):''):'';
      return '<option value="'+esc(b.id)+'" '+(insufficient?'disabled':'')+'>'+esc(walletBankText(b)+status)+'</option>';
    }).join('');
    if([...select.options].some(o=>o.value===current&&!o.disabled)) select.value=current;
    if(hint) hint.textContent=type==='DEPOSIT'
      ? 'Counts toward bank usage for this topup.'
      : 'Deducts from bank usage. Zero / insufficient banks are disabled.';
  }
  /* The bank menu is drawn by the shared rounded-select in reports.js, which rebuilds an item only when
     its textContent stops matching the <option>. So each item is re-laid out as spans whose combined text
     is exactly the option text (the " · " separators stay, hidden by CSS): name / account on line one,
     usage and an INSUFFICIENT pill on line two. Only this field's menu, and only its direct children are
     observed, so decorating an item never retriggers the observer. Window slot: SPA re-entry. */
  function decorateWalletBankMenu(){
    const menu=document.querySelector('#walletBankField .rounded-select-menu');
    if(!menu)return;
    const usageWord=tr('Usage'),badWord=tr('INSUFFICIENT');
    menu.querySelectorAll('.rounded-select-option').forEach(item=>{
      if(!item.dataset.value||item.querySelector('.rbo-name'))return;
      const parts=String(item.textContent||'').split(' · ');
      if(parts.length<2)return;
      const html=parts.map((t,i)=>{
        const cls=i===0?'rbo-name':t===badWord?'rbo-bad':t.indexOf(usageWord+' ')===0?'rbo-usage':'rbo-acct';
        return (i?'<span class="rbo-sep"> · </span>':'')+(cls==='rbo-usage'?'<span class="rbo-br"></span>':'')+'<span class="'+cls+'">'+esc(t)+'</span>';
      }).join('');
      item.innerHTML=html;
      item.classList.add('rbo-item');
    });
  }
  function watchWalletBankMenu(tries=0){
    const menu=document.querySelector('#walletBankField .rounded-select-menu');
    window.__mdWalletBankMenuObs?.disconnect();
    if(!menu){ if(tries<20) setTimeout(()=>watchWalletBankMenu(tries+1),150); return; }
    const obs=new MutationObserver(()=>decorateWalletBankMenu());
    obs.observe(menu,{childList:true});
    window.__mdWalletBankMenuObs=obs;
    decorateWalletBankMenu();
  }
  async function loadWalletBankOptions(){
    const json=await api(MEMBER_WALLET_API.bankOptions,{headers:{...BO_AUTH.authHeader()}});
    walletBankOptions=Array.isArray(json.data)?json.data:[];
    renderWalletBankOptions();
    queueMicrotask(()=>setTimeout(watchWalletBankMenu,0));
  }
  function updateWalletPreview(){
    const type = document.getElementById('walletAdjustType')?.value || 'DEPOSIT';
    const amount = document.getElementById('walletAdjustAmount')?.value || 0;
    const delta = signedAmount(type, amount);
    const rawNext = selectedWalletBalance + delta;
    // BO displays wallet money to 2dp. Hidden provider/accounting dust must not render as -0.00
    // when the operator enters the full visible balance (e.g. 118.5996 shown as 118.60).
    const next = Math.abs(rawNext) < 0.005 ? 0 : rawNext;
    const el=document.getElementById('walletNewBalance'); if(el) el.textContent = '$' + money(next);
    const chip=document.getElementById('walletBalanceDelta');
    if(chip){
      const hasAmount = String(document.getElementById('walletAdjustAmount')?.value || '').trim() !== '' && Number.isFinite(Number(amount)) && Number(amount) !== 0;
      chip.classList.remove('is-zero','is-up','is-down');
      if(!hasAmount || delta === 0){
        chip.classList.add('is-zero');
        chip.textContent = 'No change';
      }else if(delta > 0){
        chip.classList.add('is-up');
        chip.textContent = '+' + money(delta);
      }else{
        chip.classList.add('is-down');
        chip.textContent = money(delta);
      }
    }
  }
  async function loadMemberWallet(memberId, quiet=false){
    if(walletBalanceLoading || walletAdjustmentPending) return;
    walletBalanceLoading = true;
    try {
      const json = await api(MEMBER_WALLET_API.balance + '?memberId=' + encodeURIComponent(memberId), {headers:{...BO_AUTH.authHeader()}});
      if(String(memberIdOfSelected()) !== String(memberId)) return;
      const balance = num(json && json.data && json.data.balance);
      if(selectedWalletBalance !== balance || !quiet){
        selectedWalletBalance = balance;
        const bal=document.getElementById('walletCurrentBalance'); if(bal) bal.textContent = '$' + money(balance);
        updateWalletPreview();
      }
      renderWalletSummary(json && json.data);
      if(!quiet) walletResult(json.data);
    } finally {walletBalanceLoading = false;}
  }
  async function submitWalletAdjust(){
    if(!selectedWalletMember) return;
    const memberId = first(selectedWalletMember,['id','memberId','userId'], '');
    const type = document.getElementById('walletAdjustType').value;
    const amount = document.getElementById('walletAdjustAmount').value;
    const remark = document.getElementById('walletAdjustRemark').value;
    const paymentMethodId = document.getElementById('walletPaymentMethodId')?.value || '';
    const amountNumber = Number(amount);
    if(!amount || !Number.isFinite(amountNumber) || (type !== 'ADJUSTMENT' && amountNumber <= 0) || (type === 'ADJUSTMENT' && amountNumber === 0)){ walletStatus(type === 'ADJUSTMENT' ? 'Please enter positive or negative adjustment amount.' : 'Please enter amount greater than 0.', 'error'); return; }
    const turnoverX = type==='ADJUSTMENT' && walletWagerSupported===true ? wagerValue('walletTurnoverX') : 0;
    const rolloverX = type==='ADJUSTMENT' && walletWagerSupported===true ? wagerValue('walletRolloverX') : 0;
    if([turnoverX,rolloverX].some(v=>Math.abs(v*10000-Math.round(v*10000))>1e-7)){walletStatus('Use up to four decimal places.','error');return;}
    if(!Number.isFinite(turnoverX) || !Number.isFinite(rolloverX) || turnoverX<0 || rolloverX<0 || turnoverX>1000 || rolloverX>1000){ walletStatus('Turnover and rollover must be between 0 and 1000 (times the amount).','error'); return; }
    if((turnoverX>0 || rolloverX>0) && amountNumber<=0){ walletStatus('Turnover / rollover only apply when the adjustment adds money (positive amount).','error'); return; }
    if(type !== 'ADJUSTMENT' && !paymentMethodId){ walletStatus(type==='DEPOSIT'?'Please select the casino receiving bank.':'Please select a casino funding bank with enough Bank Usage.','error'); return; }
    if(walletAdjustmentPending) return;
    walletAdjustmentPending = true;
    try{
      walletStatus('Processing main wallet...', '');
      const json = await api(MEMBER_WALLET_API.adjust, {method:'POST', headers:{'Content-Type':'application/json', ...BO_AUTH.authHeader()}, body: JSON.stringify({memberId:Number(memberId), type, amount:Number(amount), paymentMethodId:type==='ADJUSTMENT'?null:Number(paymentMethodId), externalTxId:'BO-MEMBER-' + Date.now(), remark, ...((turnoverX>0||rolloverX>0)?{turnoverMultiplier:turnoverX, rolloverMultiplier:rolloverX}:{})})});
      walletStatus(json.message || 'Main wallet updated.', 'success');
      window.BO_AUTH?.loadHeaderCredit?.();
      walletResult(json.data);
      document.getElementById('walletAdjustAmount').value = '';
      document.getElementById('walletAdjustRemark').value = '';
      ['walletTurnoverX','walletRolloverX'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; }); renderWalletWager();
      await loadMemberWallet(memberId);
      await loadWalletBankOptions().catch(()=>{});
    }catch(err){ walletStatus(err.message || 'Wallet adjustment failed', 'error'); }
    finally {walletAdjustmentPending = false; await loadMemberWallet(memberId, true).catch(()=>{}); }
  }

  function bindMember(member, tab){
    selectedWalletMember = member;
    selectedWalletBalance = 0;
    const id = first(member,['id','memberId','userId'], '');
    window.MemberDetailExtras?.probe?.(id);
    const username = first(member,['username'], '-');
    const status = memberStatus(member);
    document.title = (username || tr('Member')) + ' · ' + tr('Member Detail');
    const avatar=document.getElementById('walletMemberAvatar');
    if(avatar) avatar.textContent = String(username || 'M').slice(0,1).toUpperCase();
    const nameEl=document.getElementById('walletMemberName');
    if(nameEl) nameEl.textContent = username;
    const infoEl=document.getElementById('walletMemberInfo');
    if(infoEl) infoEl.textContent = 'ID ' + id + ' · ' + first(member,['mobile','phone','mobileNo'], '-');
    const statusEl=document.getElementById('memberDetailStatus');
    if(statusEl){
      statusEl.textContent = status;
      statusEl.dataset.status = status.toLowerCase();
    }
    ['memberNewPassword','memberConfirmPassword','memberNewTransactionPassword','memberConfirmTransactionPassword'].forEach(fid=>{ const el=document.getElementById(fid); if(el) el.value=''; });
    securityStatus('memberPasswordStatus','',''); securityStatus('memberTransactionPasswordStatus','','');
    const amountEl=document.getElementById('walletAdjustAmount'); if(amountEl) amountEl.value='';
    const remarkEl=document.getElementById('walletAdjustRemark'); if(remarkEl) remarkEl.value='';
    ['walletTurnoverX','walletRolloverX'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
    const bankSelect=document.getElementById('walletPaymentMethodId'); if(bankSelect) bankSelect.value='';
    loadWalletBankOptions().catch(err=>walletStatus(err.message || 'Load casino banks failed','error'));
    walletStatus('', ''); walletResult(null); renderWalletSummary(null);
    renderMemberInfo(member);
    fillBankEdit(member);
    bankStatus('', '');
    setWalletTab(tab || 'main');
    loadMemberWallet(id).catch(err=>walletStatus(err.message || 'Load wallet failed', 'error'));
  }

  function showError(message){
    const shell = document.getElementById('memberDetailShell');
    if(shell) shell.innerHTML = '<div class="member-detail-error">'+esc(message)+'<div class="mt-3"><a class="md-btn md-btn-ghost" href="index.html"><i class="bi bi-arrow-left"></i> Back to User Management</a></div></div>';
  }

  async function boot(){
    const params = new URLSearchParams(location.search);
    const memberId = String(params.get('memberId') || '').trim();
    const tab = String(params.get('tab') || 'main').trim() || 'main';
    if(!memberId){
      showError('Missing memberId. Open this page from User Management.');
      return;
    }
    /* Show the member at once (owner: "我要资料马上展示出来"): User Management keeps the whole list in
       localStorage.bo_member_list_cache (auth.js also prefetches it on other pages), so the page paints from that
       row first; the live list (~3 s on production) then only refreshes what changed, without resetting the tab or
       anything being typed. With no cached row it waits for the live list as before. */
    const cached = cachedMemberRow(memberId);
    if(cached) bindMember(cached, tab);
    try{
      const res = await api(BO_AUTH.memberListUrl(),{headers:{...BO_AUTH.authHeader()}});
      const members = Array.isArray(res.data) ? res.data : (res.data && Array.isArray(res.data.content) ? res.data.content : []);
      const member = members.find(m => String(first(m,['id','memberId','userId'],'')) === String(memberId));
      if(!member){
        if(!cached) showError('Member not found (ID: ' + memberId + ').');
        return;
      }
      if(cached && selectedWalletMember && String(first(selectedWalletMember,['id','memberId','userId'],''))===String(memberId)) refreshBoundMember(member);
      else bindMember(member, tab);
    }catch(err){
      if(!cached) showError(err.message || 'Failed to load member.');
      else console.warn('Member refresh failed; showing the cached row:', err.message||err);
    }
  }
  function cachedMemberRow(memberId){
    try{
      const c=JSON.parse(localStorage.getItem('bo_member_list_cache')||'null');
      if(!c || (BO_AUTH.cacheScope && c.scope!==BO_AUTH.cacheScope())) return null;
      const list=Array.isArray(c.rows) ? c.rows : (c.raw && Array.isArray(c.raw.members) ? c.raw.members : []);
      return list.find(m => String(first(m,['id','memberId','userId'],'')) === String(memberId)) || null;
    }catch(e){ return null; }
  }
  /* Live row after a cached paint: keep the wallet figures already loaded, update header / profile / bank, and
     leave alone a bank form or remark the operator has started editing. */
  function refreshBoundMember(member){
    const remark=document.getElementById('memberAdminRemark');
    const typed=remark && remark.value!==String(first(selectedWalletMember||{},['adminRemark'],'')||'') ? remark.value : null;
    const merged=Object.assign({}, selectedWalletMember||{}, member);
    selectedWalletMember=merged;
    const username=first(merged,['username'],'-'), status=memberStatus(merged);
    const nameEl=document.getElementById('walletMemberName'); if(nameEl) nameEl.textContent=username;
    const infoEl=document.getElementById('walletMemberInfo'); if(infoEl) infoEl.textContent='ID '+first(merged,['id','memberId','userId'],'')+' · '+first(merged,['mobile','phone','mobileNo'],'-');
    const statusEl=document.getElementById('memberDetailStatus'); if(statusEl){ statusEl.textContent=status; statusEl.dataset.status=status.toLowerCase(); }
    const bankEdited=bankFormSnapshot()!==bankSnapshot;
    renderMemberInfo(merged);
    if(typed!=null && remark) remark.value=typed;
    if(!bankEdited) fillBankEdit(merged);
  }

  function activeWalletTab(){
    return document.querySelector('[data-wallet-tab].active')?.dataset?.walletTab || 'main';
  }
  function refreshActiveWalletTab(){
    const tab=activeWalletTab();
    const memberId=selectedWalletMember ? first(selectedWalletMember,['id','memberId','userId'], '') : '';
    if(tab==='points') return window.T1MemberPoints?.refresh(memberId);
    if(tab==='bonus'||tab==='vip') return window.MemberDetailExtras?.activate(tab, selectedWalletMember);
    if(tab==='provider') return loadWalletProviderAccounts().catch(err=>renderProviderError(err.message));
    if(tab==='insight') return loadGameInsight().catch(err=>renderInsightError(err.message));
    if(tab==='ledger') return loadWalletLedgerPreview().catch(err=>renderLedgerError(err.message));
    if(tab==='bet') return loadWalletBetPreview().catch(err=>renderBetError(err.message));
    if(!memberId) return;
    return loadMemberWallet(memberId).catch(err=>walletStatus(err.message || 'Load wallet failed', 'error'));
  }

  /* Opened from a Live Chat room: Back returns to that room instead of User Management. */
  function bindChatReturn(){
    const params = new URLSearchParams(location.search);
    const back = document.getElementById('memberDetailBack');
    if(!back || params.get('from') !== 'livechat') return;
    const conv = params.get('conv') || '';
    back.setAttribute('href', 'livechat.html' + (conv ? '?conv=' + encodeURIComponent(conv) : ''));
    back.setAttribute('data-bo-spa-link', '');
    back.innerHTML = '<i class="bi bi-arrow-left"></i> Back to Chat';
  }

  document.addEventListener('DOMContentLoaded',()=>{
    bindChatReturn();
    document.getElementById('walletRefreshBtn')?.addEventListener('click', ()=>{ refreshActiveWalletTab(); });
    // Near real-time display: BO credit events can originate in another browser.
    // Poll only a visible Main Wallet tab. Never mutate wallet amounts via polling.
    window.setInterval(() => {
      if(document.visibilityState !== 'visible' || !selectedWalletMember || activeWalletTab() !== 'main') return;
      const id=memberIdOfSelected(); if(id) void loadMemberWallet(id,true).catch(()=>{});
    },6000);
    document.addEventListener('visibilitychange',()=>{
      if(document.visibilityState==='visible' && activeWalletTab()==='main' && memberIdOfSelected())
        void loadMemberWallet(memberIdOfSelected(),true).catch(()=>{});
    });
    window.addEventListener('focus',()=>{
      if(activeWalletTab()==='main' && memberIdOfSelected())void loadMemberWallet(memberIdOfSelected(),true).catch(()=>{});
    });
    document.getElementById('walletSubmitBtn')?.addEventListener('click', submitWalletAdjust);
    document.getElementById('walletAdjustType')?.addEventListener('change', ()=>{ updateWalletPreview(); renderWalletBankOptions(); renderWalletWager(); });
    renderProviderFooter(0, 0, 0, 1, 1);
    document.getElementById('walletProviderPageSize')?.addEventListener('change', ()=>{ providerPage = 1; renderProviderPage(); });
    document.getElementById('walletProviderPager')?.addEventListener('click', e=>{ const b=e.target.closest('[data-provider-page]'); if(!b||b.disabled) return; providerPage=Number(b.getAttribute('data-provider-page'))||1; renderProviderPage(); });
    document.querySelectorAll('[data-wallet-type]').forEach(btn=>btn.addEventListener('click', ()=>setWalletType(btn.getAttribute('data-wallet-type'))));
    document.getElementById('walletAdjustAmount')?.addEventListener('input', ()=>{ updateWalletPreview(); renderWalletBankOptions(); renderWalletWager(); });
    ['walletTurnoverX','walletRolloverX'].forEach(id=>document.getElementById(id)?.addEventListener('input', renderWalletWager));
    document.querySelectorAll('[data-wallet-tab]').forEach(btn=>btn.addEventListener('click', ()=>setWalletTab(btn.dataset.walletTab)));
    document.getElementById('saveBankProfileBtn')?.addEventListener('click', saveBankProfile);
    bindBankInfo();
    document.getElementById('saveMemberAdminRemarkBtn')?.addEventListener('click', saveMemberAdminRemark);
    document.getElementById('resetMemberPasswordBtn')?.addEventListener('click', resetMemberPassword);
    document.getElementById('resetMemberTransactionPasswordBtn')?.addEventListener('click', resetMemberTransactionPassword);
    boot();
  });
})();
