(function(){
  /* A swap re-runs this file against a fresh frame, so the window/document bindings below were
     added again on each entry: N entries meant N click/resize handlers and N online-presence
     timers polling every 5s. Release the previous run's bindings first; the handlers then
     always close over the frame on screen. */
  if(window.__boMmUnbind) window.__boMmUnbind();
  const mmTr = s => (window.MainI18n && typeof window.MainI18n.translate === 'function') ? window.MainI18n.translate(s) : s;
  const unbinds=[];
  const listen=(target,type,fn,opt)=>{ target.addEventListener(type,fn,opt); unbinds.push(()=>target.removeEventListener(type,fn,opt)); };
  window.__boMmUnbind=()=>{ unbinds.forEach(fn=>fn()); unbinds.length=0; };

  let allMembers = [];
  let tableUsername=false;
  /* Turnover column = withdrawal progress (owner's Option C): the member's promotion claims from Promotion Log's
     endpoint, keyed by member id. Loaded beside the member list, never cached, and an empty map if it fails (the
     column then reads "No promotion"). */
  let memberClaims = new Map();
  let memberClaimsState = "loading";
  let selectedWalletMember = null;
  let selectedWalletBalance = 0;
  let walletBankOptions = [];
  const bulkSelectedMemberIds = new Set();
  let memberTurnoverSelectMode=false;
  const MEMBER_WALLET_API = {
    balance: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.MEMBER_WALLET_BALANCE,
    adjust: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.MEMBER_WALLET_ADJUST,
    bankOptions: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.MEMBER_WALLET_BANK_OPTIONS,
    bulkAdjust: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.MEMBER_WALLET_BULK_ADJUST,
    providerAccounts: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.MEMBER_WALLET_PROVIDER_ACCOUNTS,
    ledgerList: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.WALLET_LEDGER_LIST,
    betList: API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.PROVIDER_BET_REPORT_LIST,
    bulkBonus: API_CONFIG.BASE_URL + (API_CONFIG.ENDPOINTS.MEMBER_BULK_BONUS_ADJUST || '/admin/operations/bulk-bonus')
  };
  const MONEY_KEYS = {
    turnover: ['totalBet','turnover','totalTurnover','validBetAmount'],
    deposit: ['deposit','totalDeposit','depositAmount','total_deposit'],
    withdraw: ['withdraw','totalWithdraw','withdrawAmount','total_withdraw'],
    winLoss: ['winLoss','win_loss','totalWinLoss','profitLoss'],
    bonus: ['bonus','totalBonus','bonusAmount'],
    manual: ['manual','manualAdjust','manualAmount'],
    commission: ['commission','totalCommission','commissionAmount']
  };
  const MEMBER_TABLE_COLUMNS = [
    {key:'select', label:'', always:true},
    {key:'no', label:'#'},
    {key:'registerDate', label:'Register Date'},
    {key:'name', label:'Name', always:true},
    {key:'mobile', label:'Mobile'},
    {key:'mainWallet', label:'Main Wallet', always:true},
    {key:'turnover', label:'Turnover'},
    {key:'rollover', label:'Rollover'},
    {key:'status', label:'Status', always:true},
    {key:'webStatus', label:'Web Status'},
    {key:'vipLevel', label:'VIP Level'},
    {key:'lastLogin', label:'Last Login', extra:true},
    {key:'kycStatus', label:'KYC Status'},
    {key:'remark', label:'Remark', always:true},
    {key:'action', label:'Action', always:true},
    {key:'registerSource', label:'Register Domain + IP', extra:true},
    {key:'referCode', label:'Refer Code', extra:true},
    {key:'bankAccount', label:'Bank Account', extra:true},
    {key:'bank', label:'Bank'},
    {key:'referrer', label:'Referrer', extra:true},
    {key:'topReferrer', label:'Top Referrer', extra:true},
    {key:'deposit', label:'Deposit'},
    {key:'withdraw', label:'Withdraw'},
    {key:'winLoss', label:'Win/Loss'},
    {key:'bonus', label:'Bonus'},
    {key:'manual', label:'Manual', extra:true},
    {key:'commission', label:'Commission', extra:true},
    {key:'lastDeposit', label:'Last Deposit', extra:true},
    {key:'lastLoginSource', label:'Last Login IP + Domain', extra:true}
  ];
  const MAX_VISIBLE_MEMBER_COLUMNS = 13;
  /* Default View: Register Date · Name · Mobile · Main Wallet · Turnover · Rollover · Status · Web Status · VIP · Last Login · Remark · Action.
     KYC Status left the default set (owner: "这个可以不要，然后再Turnover 右边添加一个Rollover"); the Columns menu still offers it. */
  const DEFAULT_MEMBER_COLUMNS = ['select','registerDate','name','mobile','mainWallet','turnover','rollover','status','webStatus','vipLevel','lastLogin','remark','action'];
  const UNSORTABLE_COLS = new Set(['select','action']);
  /* Every width shows the full default set (owner: "我要做如果小屏幕展示不完可以变成左右拖动的"): a narrow
     window no longer drops columns - the table keeps its column widths and the frame scrolls sideways (swipe,
     trackpad, shift+wheel or a mouse drag on the rows, bindMemberTableDrag); the whole table moves together.
     Columns can still be hidden from the Columns menu. */
  function defaultMemberColumns(){ return DEFAULT_MEMBER_COLUMNS.slice(); }
  let visibleMemberColumns = new Set(defaultMemberColumns());
  let memberCurrentPage = 1;
  let memberPageSize = 12;
  let memberFilteredRows = [];
  let lockedAutoSize = null;
  let memberSortKey = 'registerDate';
  let memberSortDir = 'desc';

  function tableBodyScroll(){
    return document.querySelector('.table-card > .table-wrap') || document.querySelector('.table-wrap');
  }
  function measureAutoPageSize(){
    const scroll=tableBodyScroll();
    if(!scroll) return 12;
    const head=scroll.querySelector('thead');
    const headH=head?Math.ceil(head.getBoundingClientRect().height):44;
    const avail=Math.max(0,Math.floor(scroll.clientHeight)-headH);
    /* Measure a VISIBLE cell of a real member row. The first <td> of every row is the tick column, display:none
       outside the Inactive filter - its height read 0, the 38px floor won, and "-" asked for 16 rows where 11 fit
       (the rest fell under the footer). Placeholder rows (Loading / empty, colspan) are skipped too; with no
       member row yet, assume the 36px action pill + padding (~57px, the Member Wallet figure). */
    const sample=[...scroll.querySelectorAll('tbody tr:not(.bo-table-fill) td:not([colspan])')].find(td=>td.getBoundingClientRect().height>0);
    const rowH=sample?Math.max(48,Math.round(sample.getBoundingClientRect().height)):57;
    /* floor only: the old Math.max(5, ...) is a promise to overflow - on a 1024-wide iPad the body has room for
       3 rows, not 5 (measured: 288px of rows inside a 213px scroller, so the last row was cut in half). */
    return Math.max(1,Math.min(200,Math.floor(avail/rowH)||12));
  }
  function autoFitPageSize(){
    if(lockedAutoSize!=null) return lockedAutoSize;
    lockedAutoSize=measureAutoPageSize();
    return lockedAutoSize;
  }
  function clearLockedAutoSize(){ lockedAutoSize=null; }
  function isAutoPageSize(raw){
    const v=String(raw??'-').trim();
    return v===''||v==='-'||/^auto$/i.test(v);
  }
  function resolvePageSize(raw){
    const v=String(raw??document.getElementById('memberPageSize')?.value??'-').trim();
    if(isAutoPageSize(v)) return autoFitPageSize();
    if(/^all$/i.test(v)) return 10000;
    const n=Number(v);
    return Number.isFinite(n)&&n>0?n:autoFitPageSize();
  }
  function syncMemberPageSize(){
    memberPageSize=resolvePageSize(document.getElementById('memberPageSize')?.value);
  }
  function isPlaceholderRow(tr){
    const cells=tr?.querySelectorAll('td');
    if(!cells||cells.length<=1) return true;
    const text=(tr.textContent||'').replace(/\s+/g,' ').trim().toLowerCase();
    return !text||text==='loading members...'||text.startsWith('no member')||text.startsWith('load member failed');
  }
  function resetEvenFill(){
    const body=document.querySelector('.user-main-table tbody');
    const table=body?.closest('table');
    if(!body||!table) return;
    table.classList.remove('bo-tx-evenfill');
    table.style.height='';
    body.querySelectorAll('tr.bo-table-fill').forEach(r=>r.remove());
    [...body.querySelectorAll('tr')].forEach(tr=>{
      tr.style.height='';
      tr.querySelectorAll('td').forEach(td=>{td.style.height='';td.style.minHeight='';});
    });
  }
  function evenFillRowHeights(){
    const body=document.querySelector('.user-main-table tbody');
    const scroll=tableBodyScroll();
    const table=body?.closest('table');
    if(!body||!scroll||!table) return;
    resetEvenFill();
    if(!isAutoPageSize(document.getElementById('memberPageSize')?.value)) return;
    const rows=[...body.querySelectorAll('tr')].filter(tr=>!isPlaceholderRow(tr));
    if(!rows.length) return;
    void table.offsetHeight;
    const head=table.querySelector('thead');
    const headH=head?Math.ceil(head.getBoundingClientRect().height):0;
    const avail=Math.max(0, Math.floor(scroll.clientHeight)-headH);
    const natural=rows.reduce((sum,tr)=>sum+Math.ceil(tr.getBoundingClientRect().height),0);
    const rowH=Math.max(38, Math.round(natural/rows.length)||44);
    const gap=avail-natural;
    /* Stretch only when leftover is a seam (not enough for one more full row). */
    if(gap<2||gap>=rowH) return;
    const base=Math.floor(avail/rows.length);
    let rem=avail-(base*rows.length);
    if(base<=0) return;
    rows.forEach(tr=>{
      const h=base+(rem>0?1:0);
      if(rem>0) rem-=1;
      tr.style.height=h+'px';
      tr.querySelectorAll('td').forEach(td=>{td.style.height=h+'px';});
    });
    table.classList.add('bo-tx-evenfill');
    table.style.height=(avail+headH)+'px';
    if(scroll.scrollHeight>scroll.clientHeight){
      const over=scroll.scrollHeight-scroll.clientHeight;
      const shrink=Math.ceil(over/rows.length)||1;
      rows.forEach(tr=>{
        const h=Math.max(rowH, (parseFloat(tr.style.height)||base)-shrink);
        tr.style.height=h+'px';
        tr.querySelectorAll('td').forEach(td=>{td.style.height=h+'px';});
      });
      table.style.height=Math.max(0, avail+headH-over)+'px';
    }
  }
  function scheduleEvenFill(){
    requestAnimationFrame(()=>requestAnimationFrame(evenFillRowHeights));
  }
  function bindEvenFillObserver(){
    const scroll=tableBodyScroll();
    if(!scroll||scroll._boEvenFillObs) return;
    /* The first "-" measure can run before the card has its final height (KPI row / toolbar still settling), so it
       asked for 8 rows where 9 fit. When the scroller's height changes, the auto row count is measured again. */
    let lastH=Math.floor(scroll.clientHeight);
    scroll._boEvenFillObs=new ResizeObserver(()=>{
      clearTimeout(scroll._boEvenFillTimer);
      scroll._boEvenFillTimer=setTimeout(()=>{
        const h=Math.floor(scroll.clientHeight);
        if(h!==lastH && isAutoPageSize(document.getElementById('memberPageSize')?.value)){
          lastH=h;
          const prev=lockedAutoSize;
          clearLockedAutoSize();
          const next=autoFitPageSize();
          if(next!==prev){ memberPageSize=next; memberCurrentPage=1; applySearch(false); return; }
        }
        lastH=h;
        evenFillRowHeights();
      },32);
    });
    scroll._boEvenFillObs.observe(scroll);
    return scroll._boEvenFillObs;
  }

  function memberPageButtons(current,total){
    total=Math.max(1,Number(total)||1); current=Math.max(1,Math.min(Number(current)||1,total));
    const pages=[]; const add=n=>{if(n>=1&&n<=total&&!pages.includes(n))pages.push(n);};
    add(1); for(let n=current-2;n<=current+2;n++) add(n); add(total); pages.sort((a,b)=>a-b);
    let html='<div class="smart-pagination" role="navigation" aria-label="Member table pagination">';
    html+='<button type="button" class="smart-page first" data-member-page="1" '+(current<=1?'disabled':'')+' title="First page"><i class="bi bi-chevron-bar-left"></i></button>';
    /* Previous / Next were missing (owner: "只有跳转去第一页和最后一页的按钮没有下一页和上一页的按钮"): the locked footer
       anatomy is First · Previous · numbers · Next · Last, as on the other listing pages. */
    html+='<button type="button" class="smart-page prev" data-member-page="'+(current-1)+'" '+(current<=1?'disabled':'')+' title="Previous page" aria-label="Previous page"><i class="bi bi-chevron-left"></i></button>';
    let prev=0; pages.forEach(n=>{if(prev&&n-prev>1)html+='<span class="smart-page-ellipsis">…</span>'; html+='<button type="button" class="smart-page '+(n===current?'active':'')+'" data-member-page="'+n+'" '+(n===current?'aria-current="page"':'')+'>'+n+'</button>'; prev=n;});
    html+='<button type="button" class="smart-page next" data-member-page="'+(current+1)+'" '+(current>=total?'disabled':'')+' title="Next page" aria-label="Next page"><i class="bi bi-chevron-right"></i></button>';
    html+='<button type="button" class="smart-page last" data-member-page="'+total+'" '+(current>=total?'disabled':'')+' title="Last page"><i class="bi bi-chevron-bar-right"></i></button></div>';
    return html;
  }


  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  async function api(url,opt){const r=await fetch(url,opt||{});const j=await r.json().catch(()=>({}));if(!r.ok||j.status==='error')throw new Error(j.message||'Request failed');return j;}
  function val(id){const el=document.getElementById(id); return el ? String(el.value||'').trim().toLowerCase() : '';}
  function first(m, keys, fallback='-'){
    for(const k of keys){ if(m && m[k] !== undefined && m[k] !== null && String(m[k]).trim() !== '') return m[k]; }
    return fallback;
  }
  /* Name column: the member's name on one line. Most members never fill in a name (it came back empty or "-")
     and their username is the mobile number, so a missing name falls back to the username in a quieter style
     instead of an empty cell. The full name + username stay in the title for hover. */
  function memberDisplayName(m){
    if(tableUsername)return {text:String(first(m,['username'],'-')),isName:false};
    const name=String(first(m,['fullName','name','displayName'],'')).trim();
    if(name && name!=='-') return {text:name, isName:true};
    return {text:String(first(m,['username'],'-')), isName:false};
  }
  function memberNameCell(m){
    const d=memberDisplayName(m), user=String(first(m,['username'],''));
    const tip=d.isName && user ? d.text+' · '+user : d.text;
    return `<span class="member-name${d.isName?'':' is-fallback'}" title="${esc(tip)}" data-main-i18n-skip>${esc(d.text)}</span>`;
  }
  function num(v){
    if(v === undefined || v === null || v === '') return 0;
    const n = Number(String(v).replace(/,/g,''));
    return Number.isFinite(n) ? n : 0;
  }
  function money(v){ return num(v).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}); }
  function dt(v){ return window.BO_FORMAT && window.BO_FORMAT.dateTime ? window.BO_FORMAT.dateTime(v) : (v ? String(v).replace('T',' ').slice(0,19) : '-'); }
  function dtParts(v){
    const full=dt(v);
    if(!full||full==='-') return {full:'-',day:'-',time:''};
    const m=String(full).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s+(.+)$/);
    if(m){
      const raw=String(m[4]).trim();
      const tm=raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      const time=tm
        ? `${String(tm[1]).padStart(2,'0')}:${tm[2]}:${tm[3]||'00'}`
        : raw.slice(0,8);
      const day=`${String(m[3]).padStart(2,'0')}/${String(m[2]).padStart(2,'0')}/${m[1]}`;
      return {full,day,time};
    }
    return {full,day:full,time:''};
  }
  function dtCell(v){
    const p=dtParts(v);
    if(p.full==='-') return '<span class="mad-muted">-</span>';
    if(!p.time) return `<span class="bo-tx-datetime">${esc(p.day)}</span>`;
    return `<span class="bo-tx-datetime" tabindex="0" data-tip="${esc(p.time)}">${esc(p.day)}</span>`;
  }
  function ensureTimeTip(){
    let tip=document.getElementById('umTimeTip');
    if(tip) return tip;
    tip=document.createElement('div');
    tip.id='umTimeTip';
    tip.className='um-time-tip';
    tip.setAttribute('role','tooltip');
    tip.setAttribute('aria-hidden','true');
    document.body.appendChild(tip);
    return tip;
  }
  function placeTimeTip(el){
    const tip=ensureTimeTip();
    const text=el.getAttribute('data-tip')||'';
    if(!text){ hideTimeTip(); return; }
    tip.textContent=text;
    tip.classList.add('is-on');
    tip.classList.remove('is-below');
    const r=el.getBoundingClientRect();
    const tr=tip.getBoundingClientRect();
    let top=r.top-tr.height-8;
    let below=false;
    if(top<8){
      below=true;
      top=r.bottom+8;
    }
    tip.classList.toggle('is-below', below);
    const left=Math.max(8,Math.min(r.left+r.width/2-tr.width/2, window.innerWidth-tr.width-8));
    tip.style.left=Math.round(left)+'px';
    tip.style.top=Math.round(top)+'px';
  }
  function hideTimeTip(){
    const tip=document.getElementById('umTimeTip');
    if(tip) tip.classList.remove('is-on','is-below');
  }
  function bindTimeTips(){
    const body=document.querySelector('.user-main-table tbody');
    if(!body||body.dataset.tipBound==='1') return;
    body.dataset.tipBound='1';
    body.addEventListener('mouseover',e=>{
      const el=e.target.closest?.('.bo-tx-datetime[data-tip],.um-tp[data-tip]');
      if(el) placeTimeTip(el);
    });
    body.addEventListener('mouseout',e=>{
      const el=e.target.closest?.('.bo-tx-datetime[data-tip],.um-tp[data-tip]');
      if(!el) return;
      const next=e.relatedTarget;
      if(next&&el.contains(next)) return;
      hideTimeTip();
    });
    body.addEventListener('focusin',e=>{
      const el=e.target.closest?.('.bo-tx-datetime[data-tip],.um-tp[data-tip]');
      if(el) placeTimeTip(el);
    });
    body.addEventListener('focusout',e=>{
      const el=e.target.closest?.('.bo-tx-datetime[data-tip],.um-tp[data-tip]');
      if(!el) return;
      const next=e.relatedTarget;
      if(next&&el.contains(next)) return;
      hideTimeTip();
    });
    listen(window,'scroll',hideTimeTip,true);
    listen(window,'resize',hideTimeTip);
  }
  function signedAmount(type, amount){
    const n = num(amount);
    if(type === 'WITHDRAW') return -Math.abs(n);
    if(type === 'ADJUSTMENT') return n;
    return Math.abs(n);
  }
  function walletStatus(msg, type){ const el=document.getElementById('walletModalStatus'); if(el){ el.textContent=msg||''; el.className='upload-status' + (type ? ' ' + type : ''); } }
  function walletResult(data){ const el=document.getElementById('walletModalResult'); if(el) el.textContent = data ? JSON.stringify(data, null, 2) : ''; }
  function setWalletTab(name){
    document.querySelectorAll('[data-wallet-tab]').forEach(btn=>btn.classList.toggle('active', btn.dataset.walletTab === name));
    document.querySelectorAll('[data-wallet-pane]').forEach(pane=>pane.classList.toggle('active', pane.dataset.walletPane === name));
    if(name === 'provider') loadWalletProviderAccounts().catch(err=>renderProviderError(err.message));
    if(name === 'ledger') loadWalletLedgerPreview().catch(err=>renderLedgerError(err.message));
    if(name === 'bet') loadWalletBetPreview().catch(err=>renderBetError(err.message));
    if(name === 'insight') loadGameInsight().catch(err=>renderInsightError(err.message));
  }
  function memberIdOfSelected(){ return selectedWalletMember ? first(selectedWalletMember,['id','memberId','userId'], '') : ''; }
  function infoGrid(items){ return '<div class="wallet-balance-box">' + items.map(([k,v])=>`<div class="mini-box"><span>${esc(k)}</span><b style="font-size:15px">${esc(v || '-')}</b></div>`).join('') + '</div>'; }
  function renderMemberInfo(member){
    const profile = document.getElementById('walletProfileInfo');
    const bank = document.getElementById('walletBankInfo');
    if(profile) profile.innerHTML = infoGrid([
      ['Username', first(member,['username'], '-')], ['Full Name', first(member,['fullName','name','displayName'], '-')],
      ['Mobile', first(member,['mobile','phone','mobileNo'], '-')], ['Status', memberStatus(member)],
      ['Referrer', first(member,['referrerName','referrerFullName','referrerUsername','agentName','referrer'], '-')], ['Top Referrer', first(member,['topReferrer','topAgent','upline'], '-')],
      ['Register Date', dt(first(member,['createdAt','registerDate','created_at'], ''))], ['Last Login', dt(first(member,['lastLoginAt','lastLogin','last_login_at'], ''))],
      ['Last Deposit', dt(first(member,['lastDepositAt','lastDeposit','last_deposit_at'], ''))], ['Admin Remark', first(member,['adminRemark'], '-') ]
    ]);
    fillAdminRemark(member);
    if(bank) bank.innerHTML = infoGrid([
      ['Bank', first(member,['bank','bankName'], '-')], ['Bank Account', first(member,['bankAccount','bankAccountNumber','bankAccountNo','accountNo'], '-')],
      ['Account Name', first(member,['bankAccountName','accountName','fullName','name'], '-')], ['Bank Code', first(member,['bankBsb'], '-')],
      ['Payment ID', first(member,['payId'], '-')], ['Show Bank Code', Number(first(member,['showBankBsb'],1))===1?'Yes':'No'], ['Show Payment ID', Number(first(member,['showPayId'],1))===1?'Yes':'No']
    ]);
  }
  function fillAdminRemark(member){
    const input=document.getElementById('memberAdminRemark'); if(input) input.value=String(first(member,['adminRemark'],'')||'');
    const meta=document.getElementById('memberAdminRemarkMeta'); if(meta){const by=String(first(member,['adminRemarkUpdatedBy'],'')||'');const at=String(first(member,['adminRemarkUpdatedAt'],'')||'');meta.textContent=(by||at)?('Last updated'+(by?' by '+by:'')+(at?' · '+dt(at):'')):'No remark yet.';}
    securityStatus('memberAdminRemarkStatus','','');
  }
  async function saveMemberAdminRemark(){
    const memberId=memberIdOfSelected(); if(!memberId)return; const remark=String(document.getElementById('memberAdminRemark')?.value||'').trim(); if(remark.length>500){securityStatus('memberAdminRemarkStatus','Remark maximum 500 characters.','error');return;}
    try{securityStatus('memberAdminRemarkStatus','Saving...','');const json=await api(API_CONFIG.BASE_URL+'/admin/member/remark/'+encodeURIComponent(memberId),{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify({remark})});const d=json.data||{};[selectedWalletMember,allMembers.find(m=>String(memberKey(m))===String(memberId))].filter(Boolean).forEach(x=>{x.adminRemark=d.adminRemark||'';x.adminRemarkUpdatedBy=d.adminRemarkUpdatedBy||'';x.adminRemarkUpdatedAt=d.adminRemarkUpdatedAt||'';});fillAdminRemark(selectedWalletMember||d);applySearch(false);securityStatus('memberAdminRemarkStatus',json.message||'Remark saved.','success');}catch(err){securityStatus('memberAdminRemarkStatus',err.message||'Save remark failed.','error');}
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
  }
  function bankStatus(msg,type){ const el=document.getElementById('bankProfileStatus'); if(el){ el.textContent=msg||''; el.className='upload-status' + (type ? ' ' + type : ''); } }
  function securityStatus(id,msg,type){ const el=document.getElementById(id); if(el){ el.textContent=msg||''; el.className='upload-status' + (type ? ' ' + type : ''); } }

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
      await loadMembers();
      const latest = allMembers.find(m => String(first(m,['id','memberId','userId'], '')) === String(memberId));
      if(latest){ selectedWalletMember = latest; renderMemberInfo(latest); fillBankEdit(latest); }
    }catch(err){ bankStatus(err.message || 'Save failed', 'error'); }
  }
  function renderProviderError(message){ const body=document.getElementById('walletProviderBody'); if(body) body.innerHTML = '<tr><td colspan="7" class="text-danger">'+esc(message || 'Load provider accounts failed')+'</td></tr>'; }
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
    if(!rows.length){ body.innerHTML = '<tr><td colspan="7">No provider account found.</td></tr>'; return; }
    body.innerHTML = rows.map(r=>`<tr>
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
  function renderWalletBankOptions(){
    const type=document.getElementById('walletAdjustType')?.value||'DEPOSIT';
    const amount=Math.abs(Number(document.getElementById('walletAdjustAmount')?.value||0));
    const field=document.getElementById('walletBankField'), select=document.getElementById('walletPaymentMethodId');
    const label=document.getElementById('walletBankLabel'), hint=document.getElementById('walletBankHint');
    if(!field||!select)return;
    if(type==='ADJUSTMENT'){ field.hidden=true; select.value=''; return; }
    field.hidden=false;
    if(label)label.textContent=type==='DEPOSIT'?'Casino Receiving Bank':'Casino Funding Bank';
    const current=select.value;
    select.innerHTML='<option value="">-- Select casino bank / payment method --</option>'+walletBankOptions.map(b=>{
      const usage=num(b.usage);
      const insufficient=type==='WITHDRAW' && (usage<=0 || (amount>0 && usage<amount));
      const status=type==='WITHDRAW'?' · '+mmTr('Usage MYR')+' '+money(usage)+(insufficient?' · '+mmTr('INSUFFICIENT'):''):'';
      return '<option value="'+esc(b.id)+'" '+(insufficient?'disabled':'')+'>'+esc(walletBankText(b)+status)+'</option>';
    }).join('');
    if([...select.options].some(o=>o.value===current&&!o.disabled)) select.value=current;
    if(hint) hint.textContent=type==='DEPOSIT'
      ? 'This manual topup adds to the selected bank usage.'
      : 'This manual withdrawal deducts from the selected bank usage. Banks with 0.00 or insufficient usage are disabled.';
  }
  async function loadWalletBankOptions(){
    const json=await api(MEMBER_WALLET_API.bankOptions,{headers:{...BO_AUTH.authHeader()}});
    walletBankOptions=Array.isArray(json.data)?json.data:[];
    renderWalletBankOptions();
  }

  function updateWalletPreview(){
    const type = document.getElementById('walletAdjustType')?.value || 'DEPOSIT';
    const amount = document.getElementById('walletAdjustAmount')?.value || 0;
    const next = selectedWalletBalance + signedAmount(type, amount);
    const el=document.getElementById('walletNewBalance'); if(el) el.textContent = '$' + money(next);
  }
  async function loadMemberWallet(memberId){
    const json = await api(MEMBER_WALLET_API.balance + '?memberId=' + encodeURIComponent(memberId), {headers:{...BO_AUTH.authHeader()}});
    const balance = num(json && json.data && json.data.balance);
    selectedWalletBalance = balance;
    const bal=document.getElementById('walletCurrentBalance'); if(bal) bal.textContent = '$' + money(balance);
    updateWalletPreview();
    walletResult(json.data);
  }
  function openWalletModal(member){
    const id = first(member,['id','memberId','userId'], '');
    if(!id) return;
    window.location.href = 'member-detail.html?memberId=' + encodeURIComponent(id);
  }
  function closeWalletModal(){ /* Member detail is a standalone page now. */ }
  async function submitWalletAdjust(){
    if(!selectedWalletMember) return;
    const memberId = first(selectedWalletMember,['id','memberId','userId'], '');
    const type = document.getElementById('walletAdjustType').value;
    const amount = document.getElementById('walletAdjustAmount').value;
    const remark = document.getElementById('walletAdjustRemark').value;
    const paymentMethodId = document.getElementById('walletPaymentMethodId')?.value || '';
    const amountNumber = Number(amount);
    if(!amount || !Number.isFinite(amountNumber) || (type !== 'ADJUSTMENT' && amountNumber <= 0) || (type === 'ADJUSTMENT' && amountNumber === 0)){ walletStatus(type === 'ADJUSTMENT' ? 'Please enter positive or negative adjustment amount.' : 'Please enter amount greater than 0.', 'error'); return; }
    if(type !== 'ADJUSTMENT' && !paymentMethodId){ walletStatus(type==='DEPOSIT'?'Please select the casino receiving bank.':'Please select a casino funding bank with enough Bank Usage.','error'); return; }
    try{
      walletStatus('Processing main wallet...', '');
      const json = await api(MEMBER_WALLET_API.adjust, {method:'POST', headers:{'Content-Type':'application/json', ...BO_AUTH.authHeader()}, body: JSON.stringify({memberId:Number(memberId), type, amount:Number(amount), paymentMethodId:type==='ADJUSTMENT'?null:Number(paymentMethodId), externalTxId:'BO-MEMBER-' + Date.now(), remark})});
      walletStatus(json.message || 'Main wallet updated.', 'success');
      walletResult(json.data);
      await loadMemberWallet(memberId);
      await loadWalletBankOptions();
      await loadMembers();
    }catch(err){ walletStatus(err.message || 'Wallet adjustment failed', 'error'); }
  }

  /* Row actions: one joined pill, the Transaction pages' Approve | Reject control (member-approval-actions.css
     .bo-tx-seg), styled for this page in member-row-actions.css: View | Lock (Unlock), plus a Login As icon segment
     for admins allowed to use it. Active/Inactive is the status pill itself (memberStatusCell); Delete is the
     toolbar's bulk button. Same data-* hooks as before, so the click handlers are unchanged. data-bo-ui-skip keeps
     bo-ui-standard.js from repainting the buttons by their text. */
  /* Progress of one member towards withdrawal, per requirement: kind 'turnover' (Turnover column) or 'rollover'
     (Rollover column, right of it - owner: "再Turnover 右边添加一个Rollover"). Of the running (ACTIVE) claims the
     one furthest from its requirement is shown (+N for the others still short); "Need X" = required - current.
     Every running claim past the requirement reads "Reached"; no running claim (none, or only completed / reset /
     forfeited ones) reads "No promotion". */
  function claimProgress(m, kind){
    if(memberClaimsState!=='ready')return {state:memberClaimsState,p:-1,left:0,promo:'',more:0};
    const id=String(first(m,['id','memberId','userId'],''));
    const claims=memberClaims.get(id)||[];
    const cur=kind==='rollover'?'currentRollover':'currentTurnover', req=kind==='rollover'?'requiredRollover':'requiredTurnover';
    const pct=(c,r)=>{const q=num(r);return q>0?Math.min(100,num(c)/q*100):100;};
    const name=c=>String(c.promotionName||(c.promotionId?'Promotion #'+c.promotionId:'')||'');
    const active=claims.filter(c=>['ACTIVE','PENDING_COMPLETION','READY_TO_COMPLETE'].includes(String(c.status||'').toUpperCase()))
      .map(c=>({c, p:pct(c[cur],c[req]), left:Math.max(0,num(c[req])-num(c[cur]))})).sort((a,b)=>a.p-b.p);
    if(active.length && active[0].p<100){
      const w=active[0];
      return {state:'run',p:w.p,left:w.left,promo:name(w.c),current:num(w.c[cur]),required:num(w.c[req]),more:active.filter(x=>x.p<100).length-1};
    }
    /* A finished claim (COMPLETED - also what a turnover Reset leaves) no longer counts: owner "Reset 了之后要变成 No promotion". */
    if(active.length){
      const c=active[0].c;
      return {state:'done',p:100,left:0,promo:name(c),current:num(c[cur]),required:num(c[req]),more:0,claimStatus:String(c.status||'')};
    }
    return {state:'none', p:-1, left:0, promo:'', more:0};
  }
  function claimProgressCell(m, kind){
    const g=claimProgress(m, kind);
    const rc=kind==='rollover'?' is-roll':'';
    if(g.state==='loading'||g.state==='error')return `<span class="small">${esc(mmTr(g.state==='loading'?'Loading…':'Unavailable'))}</span>`;
    if(g.state==='none') return `<div class="um-tp"><span class="um-tp-ring is-none"><b>—</b></span><div class="um-tp-txt"><small>${esc(mmTr('No promotion'))}</small></div></div>`;
    if(g.state==='done') return `<div class="um-tp" data-tip="${esc(g.promo)}"><span class="um-tp-ring is-done"><i class="bi bi-check-lg" aria-hidden="true"></i></span><div class="um-tp-txt"><b class="is-ok">${esc(mmTr('Reached'))}</b><small>${money(g.current)} / ${money(g.required)}</small><small>${esc(g.claimStatus||'')} · ${esc(g.promo)}</small></div></div>`;
    const p=Math.floor(g.p);
    return `<div class="um-tp" data-tip="${esc(g.promo)}"><span class="um-tp-ring${rc}" style="--p:${g.p.toFixed(1)}" role="img" aria-label="${p}%"><b>${p}%</b></span><div class="um-tp-txt"><b class="is-left${rc}"><span>${esc(mmTr('Need'))}</span> ${money(g.left)}</b><small>${money(g.current)} / ${money(g.required)}</small><small>${esc(g.promo)}${g.more>0?` <span class="um-tp-more">+${g.more}</span>`:''}</small></div></div>`;
  }
  function claimProgressText(m, kind){
    const g=claimProgress(m, kind);
    if(g.state==='loading'||g.state==='error')return g.state==='loading'?'Loading…':'Unavailable';
    if(g.state==='none') return 'No promotion';
    if(g.state==='done') return 'Reached · '+money(g.current)+' / '+money(g.required)+(g.promo?' · '+g.promo:'');
    return money(g.current)+' / '+money(g.required)+' · Need '+money(g.left)+' ('+Math.floor(g.p)+'%)'+(g.promo?' · '+g.promo:'');
  }
  async function loadMemberClaims(){
    try{
      memberClaimsState='loading';
      const j=await api(API_CONFIG.BASE_URL+'/admin/member/turnover-summary',{headers:{...BO_AUTH.authHeader()}});
      const rows=Array.isArray(j.data)?j.data:(j.data&&Array.isArray(j.data.content)?j.data.content:[]);
      const map=new Map();
      rows.forEach(r=>{const k=String(r.memberId==null?'':r.memberId); if(!k) return; if(!map.has(k)) map.set(k,[]); map.get(k).push(r);});
      memberClaims=map;memberClaimsState='ready';
    }catch(err){memberClaims=new Map();memberClaimsState='error';console.warn('Promotion claims unavailable:',err.message||err);}
  }

  function canOpenTurnoverReset(){const u=window.BO_AUTH?.user?.();return !!(u?.rootAdmin||String(u?.roleType).toUpperCase()==='ROOT'||window.BO_AUTH?.allowedMenus?.().some(m=>String(m.url).split('?')[0].split('/').pop()==='member-turnover-reset.html'));}
  function memberActionSeg(id, locked, inactive){
    /* short = the word shown in the pill (owner's Option A: every action labelled); label = tooltip + accessible name. */
    const btn=(cls,attrs,icon,label,short)=>`<button type="button" class="um-act-btn ${cls}" ${attrs} data-bo-ui-skip title="${esc(mmTr(label))}" aria-label="${esc(mmTr(label))}"><i class="bi ${icon}" aria-hidden="true"></i><span>${esc(mmTr(short||label))}</span></button>`;
    return `<div class="um-act-seg" role="group">`
      + btn('is-view', `data-member-wallet="${esc(id)}"`, 'bi-eye', 'View')
      + btn(locked?'is-unlock':'is-lock', `data-member-lock="${esc(id)}" data-lock="${locked?0:1}"`, locked?'bi-unlock':'bi-lock', locked?'Unlock':'Lock')
      + (canOpenTurnoverReset()?btn('is-reset-to', `data-member-reset-turnover="${esc(id)}"`, 'bi-arrow-counterclockwise', 'Reset Turnover & Rollover', 'Reset'):'')
      + btn('is-kick', `data-member-kick-game="${esc(id)}"`, 'bi-controller', 'Kick Game', 'Kick')
      + (inactive ? btn('is-delete', `data-member-status="${esc(id)}" data-status="2"`, 'bi-trash', 'Delete') : '')
      + (!locked&&!inactive&&window.BO_LOGIN_AS?.allowed("member_login_as") ? btn('is-login-as', `data-login-as-member="${esc(id)}"`, 'bi-box-arrow-in-right', 'Login As Member') : '')
      + `</div>`;
  }
  /* The STATUS cell is the Active / Inactive switch (owner: click the pill to make the member inactive). LOCKED
     (and DELETED) stay plain text - Lock has its own button. */
  function memberStatusCell(m, id){
    const status=memberStatus(m);
    if(status!=='ACTIVE' && status!=='INACTIVE') return `<small class="status-pill off">${esc(status)}</small>`;
    const toInactive=status==='ACTIVE';
    const label=mmTr(toInactive?'Click to set inactive':'Click to set active');
    return `<button type="button" class="status-pill um-status-toggle ${toInactive?'':'off'}" data-member-status="${esc(id)}" data-status="${toInactive?0:1}" data-bo-ui-skip title="${esc(label)}" aria-label="${esc(status+' - '+label)}">${esc(status)}<i class="bi bi-arrow-left-right" aria-hidden="true"></i></button>`;
  }
  /* The account switch, separate from Lock: status 0 = INACTIVE. The backend's member login / refresh / me all
     refuse a member whose status is 0 (checked in the deployed AuthController), and the account comes back with
     status 1. Lock is the other switch (locked = 1); the row's status pill shows LOCKED first, so the real status
     is read here, not from memberStatus(). */
  function memberIsInactive(m){
    const raw = first(m,['status','accountStatus'],1);
    return Number(raw) === 0 || String(raw).toLowerCase()==='inactive';
  }
  /* "Delete" (owner's pick: hide, keep the records): status 2. The backend has no member-delete endpoint; its update
     stores the status it is sent, and member login only admits status 1, so a deleted member cannot log in. Every
     deposit, withdrawal, wallet and bet record stays. This page leaves status-2 members out of the list and the
     user counts (Total Deposit still counts their money - it was real). Offered only for an Inactive member. */
  function memberIsDeleted(m){
    const raw = first(m,['status','accountStatus'],1);
    return Number(raw) === 2 || String(raw).toLowerCase()==='deleted';
  }
  async function setMemberStatus(id, status){
    const member=allMembers.find(m=>String(first(m,['id','memberId','userId'],''))===String(id));
    const username=first(member,['username'],'this member');
    const target=Number(status);
    const off=target===0;
    const copy = target===2
      ? {msg:`${mmTr('Delete')} ${username}? ${mmTr('The member is removed from this list and cannot log in. Their deposits, withdrawals, wallet and bet records are kept.')}`, title:'Confirm Delete', ok:'Delete'}
      : {msg:`${mmTr(off?'Set Inactive':'Set Active')} ${username}? ${off?mmTr('The member will be unable to log in until set active again.'):mmTr('The member will be able to log in again.')}`, title:off?'Confirm Inactive':'Confirm Active', ok:off?'Set Inactive':'Set Active'};
    const confirmed = window.BO_DIALOG && BO_DIALOG.confirm
      ? await BO_DIALOG.confirm(copy.msg, {title: copy.title, confirmText: copy.ok})
      : false;
    if(!confirmed) return;
    try{ await api(BO_AUTH.memberUpdateUrl(id),{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify({status:target===2?2:(off?0:1)})}); loadMembers(); }
    catch(err){ alert(err.message || 'Update failed'); }
  }
  function memberStatus(m){
    if(memberIsDeleted(m)) return 'DELETED';
    if(Number(first(m,['locked','isLocked'],0)) === 1 || first(m,['lockStatus'], '').toString().toLowerCase()==='locked') return 'LOCKED';
    const raw = first(m,['status','accountStatus'],1);
    if(Number(raw) === 0 || String(raw).toLowerCase()==='inactive') return 'INACTIVE';
    return 'ACTIVE';
  }
  function metric(id, value){ const el=document.getElementById(id); if(el) el.textContent = value; }
  let onlinePresenceTimer = null;
  async function loadOnlinePresence(){
    try{
      const json=await api(API_CONFIG.BASE_URL+(API_CONFIG.ENDPOINTS.MEMBER_ONLINE||'/admin/member/online'),{headers:BO_AUTH.authHeader(),cache:'no-store'});
      const d=json.data||{}, rows=Array.isArray(d.content)?d.content:[], count=Number(d.count!=null?d.count:rows.length)||0;
      metric('metricOnlineToday',count.toLocaleString());
      const onlineIds=new Set(rows.map(r=>String(r.memberId))); allMembers.forEach(m=>m.online=onlineIds.has(String(first(m,['id','memberId','userId'],''))));
      syncWebStatusLights();
    }catch(e){ /* keep the last visible count when presence endpoint is temporarily unavailable */ }
  }
  function syncWebStatusLights(){
    document.querySelectorAll('[data-web-status]').forEach(el=>{
      const id=String(el.getAttribute('data-web-status')||'');
      const on=!!allMembers.find(m=>String(first(m,['id','memberId','userId'],''))===id && m.online===true);
      const label=on?'Online':'Offline';
      el.classList.toggle('is-online', on);
      el.classList.toggle('is-offline', !on);
      el.title=label;
      el.setAttribute('aria-label', label);
      const text=el.querySelector('.member-web-status-label');
      if(text) text.textContent=label;
    });
  }
  function webStatusCell(m){
    const id=first(m,['id','memberId','userId'],'');
    const on=m && m.online===true;
    const label=on?'Online':'Offline';
    return `<span class="member-web-status ${on?'is-online':'is-offline'}" data-web-status="${esc(id)}" title="${label}" aria-label="${label}"><i class="member-web-status-dot" aria-hidden="true"></i><span class="member-web-status-label">${label}</span></span>`;
  }
  function startOnlinePresence(){
    /* The page's own search field is the sentinel: once a swap removes it the timer stops
       itself instead of polling a page that is no longer on screen. */
    const alive=()=>!!document.getElementById('memberSearchQ');
    if(onlinePresenceTimer)clearInterval(onlinePresenceTimer);
    if(!alive())return;
    loadOnlinePresence();
    onlinePresenceTimer=setInterval(()=>{ if(!alive()){ clearInterval(onlinePresenceTimer); onlinePresenceTimer=null; return; } loadOnlinePresence(); },5000);
    unbinds.push(()=>{ if(onlinePresenceTimer){ clearInterval(onlinePresenceTimer); onlinePresenceTimer=null; } });
    listen(document,'visibilitychange',()=>{ if(!document.hidden&&alive())loadOnlinePresence(); });
    listen(window,'focus',()=>{ if(alive())loadOnlinePresence(); });
  }

  function updateStats(rows){
    const total = rows.filter(m=>!memberIsDeleted(m)).length;
    const active = rows.filter(m=>memberStatus(m)==='ACTIVE').length;
    const onlineToday = rows.filter(m=>m && m.online === true).length;
    const totalDeposit = rows.reduce((s,m)=>s+num(first(m,MONEY_KEYS.deposit,0)),0);
    metric('metricTotalUsers', total.toLocaleString());
    metric('metricActiveUsers', active.toLocaleString());
    metric('metricTotalDeposit', money(totalDeposit));
    metric('metricOnlineToday', onlineToday.toLocaleString());
  }
  function todayStr(){ const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }

  function memberMatches(m){
    if(memberIsDeleted(m)) return false;
    const q = val('memberSearchQ');
    const status = val('memberSearchStatus');
    const lock = val('memberSearchLock');
    const from = val('memberFrom');
    const to = val('memberTo');
    // Search only the member's own name, username and mobile, not referral or bank metadata.
    const searchText = String(q || '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
    const identityFields = [
      first(m,['username'], ''),
      first(m,['fullName','name','displayName'], ''),
      first(m,['mobile','phone','mobileNo'], '')
    ].map(v => String(v ?? '').toLocaleLowerCase().replace(/\s+/g, ' ').trim());
    const rowStatus = memberStatus(m).toLowerCase();
    const rowLock = rowStatus === 'locked' ? 'locked' : 'normal';
    if(searchText && !identityFields.some(field => field.includes(searchText))) return false;
    if(status && rowStatus !== status) return false;
    if(lock && rowLock !== lock) return false;
    if(from || to){
      const reg = String(first(m,['createdAt','registerDate','created_at'], '')).slice(0,10);
      if(!reg) return false;
      if(from && reg < from) return false;
      if(to && reg > to) return false;
    }
    return true;
  }

  /* Tick boxes + Delete only where deleting makes sense (owner): status filter All or Inactive. */
  /* Delete (and the tick column) only under the Inactive filter: only inactive members can be deleted. */
  function memberDeleteMode(){ return !memberTurnoverSelectMode && val('memberSearchStatus')==='inactive'; }
  function memberSelectable(m){return memberTurnoverSelectMode || memberIsInactive(m);}
  function isColVisible(key){ return key==='select' ? (visibleMemberColumns.has(key) && (memberDeleteMode()||memberTurnoverSelectMode)) : visibleMemberColumns.has(key); }
  function cell(key, html, cls=''){ return isColVisible(key) ? `<td data-col="${esc(key)}"${cls ? ' class="'+cls+'"' : ''}>${html}</td>` : ''; }
  function renderTableHead(){
    const head = document.querySelector('.user-main-table thead tr');
    const table = document.querySelector('.user-main-table');
    if(!head) return;
    const count = visibleColCount();
    if(table){
      table.dataset.visibleCols = String(count);
      table.classList.toggle('many-columns', false);
      table.classList.add('member-max-12');
    }
    head.innerHTML = MEMBER_TABLE_COLUMNS.filter(c=>isColVisible(c.key)).map(c=>{
      if(c.key==='select') return `<th data-col="select" class="member-select-col"><input type="checkbox" id="memberSelectPage" title="Select current page"></th>`;
      if(UNSORTABLE_COLS.has(c.key)) return `<th data-col="${c.key}">${esc(c.label)}</th>`;
      return `<th class="um-sortable" data-col="${c.key}" data-sort="${c.key}" aria-sort="none" scope="col"><button type="button" class="um-sort-btn"><span class="um-sort-ico" aria-hidden="true"></span>${esc(c.label)}</button></th>`;
    }).join('');
    syncSortHeaders();
  }
  function isSortableCol(key){ return key && !UNSORTABLE_COLS.has(key); }
  function sortRaw(m, key){
    if(key==='no') return num(first(m,['id','memberId','userId'],0));
    if(key==='registerDate'){ const t=new Date(first(m,['createdAt','registerDate','created_at'],'')).getTime(); return Number.isFinite(t)?t:0; }
    if(key==='name') return memberDisplayName(m).text.toLocaleLowerCase();
    if(key==='mobile') return String(first(m,['mobile','phone','mobileNo'],'')).toLocaleLowerCase();
    if(key==='mainWallet') return num(first(m,['mainWalletBalance','mainBalance','balance'],0));
    if(key==='turnover'||key==='rollover'){ const g=claimProgress(m,key); return g.state==='none'?-1:g.p; }
    if(key==='status') return memberStatus(m).toLocaleLowerCase();
    if(key==='webStatus') return m && m.online===true ? 1 : 0;
    if(key==='vipLevel') return num(first(m,['vipLevel'],0));
    if(key==='lastLogin'){ const t=new Date(first(m,['lastLoginAt','lastLogin','last_login_at'],'')).getTime(); return Number.isFinite(t)?t:0; }
    if(key==='kycStatus') return String(first(m,['kycStatus'],'UNVERIFIED')).toLocaleLowerCase();
    if(key==='remark') return String(first(m,['adminRemark'],'')).toLocaleLowerCase();
    if(key==='registerSource') return [first(m,['registrationDomain','registerDomain'],''),first(m,['registrationIp','registerIp'],'')].filter(Boolean).join(' ').toLocaleLowerCase();
    if(key==='referCode') return String(first(m,['referrerCode','referralCode','referCode'],'')).toLocaleLowerCase();
    if(key==='bankAccount') return String(first(m,['bankAccount','bankAccountNumber','bankAccountNo','accountNo'],'')).toLocaleLowerCase();
    if(key==='bank') return String(first(m,['bank','bankName'],'')).toLocaleLowerCase();
    if(key==='referrer') return String(first(m,['referrerName','referrerFullName','referrerUsername','agentName','referrer'],'')).toLocaleLowerCase();
    if(key==='topReferrer') return String(first(m,['topReferrer','topAgent','upline'],'')).toLocaleLowerCase();
    if(key==='deposit') return num(first(m,MONEY_KEYS.deposit,0));
    if(key==='withdraw') return num(first(m,MONEY_KEYS.withdraw,0));
    if(key==='winLoss') return num(first(m,MONEY_KEYS.winLoss,0));
    if(key==='bonus') return num(first(m,MONEY_KEYS.bonus,0));
    if(key==='manual') return num(first(m,MONEY_KEYS.manual,0));
    if(key==='commission') return num(first(m,MONEY_KEYS.commission,0));
    if(key==='lastDeposit'){ const t=new Date(first(m,['lastDepositAt','lastDeposit','last_deposit_at'],'')).getTime(); return Number.isFinite(t)?t:0; }
    if(key==='lastLoginSource') return [first(m,['lastLoginDomain'],''),first(m,['lastLoginIp'],'')].filter(Boolean).join(' ').toLocaleLowerCase();
    return '';
  }
  function compareMembers(a,b,key,dir){
    const av=sortRaw(a,key);
    const bv=sortRaw(b,key);
    let cmp=0;
    if(typeof av==='string' || typeof bv==='string'){
      cmp=String(av).localeCompare(String(bv),undefined,{numeric:true,sensitivity:'base'});
    }else{
      cmp=av===bv?0:(av<bv?-1:1);
    }
    if(cmp===0){
      const ida=num(first(a,['id','memberId','userId'],0));
      const idb=num(first(b,['id','memberId','userId'],0));
      cmp=ida===idb?String(first(a,['username'],'')).localeCompare(String(first(b,['username'],''))):(ida<idb?-1:1);
    }
    return dir==='desc'?-cmp:cmp;
  }
  function syncSortHeaders(){
    document.querySelectorAll('.user-main-table th.um-sortable').forEach(th=>{
      const key=th.getAttribute('data-sort');
      const active=key && key===memberSortKey;
      th.setAttribute('aria-sort', active?(memberSortDir==='asc'?'ascending':'descending'):'none');
      th.classList.toggle('is-sorted', active);
      th.classList.toggle('is-asc', active && memberSortDir==='asc');
      th.classList.toggle('is-desc', active && memberSortDir==='desc');
    });
  }
  function setMemberSort(key){
    if(!isSortableCol(key)) return;
    if(memberSortKey===key) memberSortDir=memberSortDir==='asc'?'desc':'asc';
    else { memberSortKey=key; memberSortDir='asc'; }
    applySearch();
  }
  function bindSortHeaders(){
    const table=document.querySelector('.user-main-table');
    if(!table || table._umSortBound) return;
    table._umSortBound=true;
    table.addEventListener('click',e=>{
      if(e.target.closest('input,button.icon-action,.um-act-seg,[data-member-wallet],[data-member-lock],[data-member-reset-turnover],[data-member-kick-game]')) return;
      const th=e.target.closest('th.um-sortable[data-sort]');
      if(!th||!table.contains(th)) return;
      e.preventDefault();
      setMemberSort(th.getAttribute('data-sort'));
    });
  }
  function visibleColCount(){ return MEMBER_TABLE_COLUMNS.filter(c=>isColVisible(c.key)).length || 1; }
  function visibleMemberColumnCount(){ return MEMBER_TABLE_COLUMNS.filter(c=>isColVisible(c.key)).length; }
  function showColumnLimitNotice(){
    const el=document.getElementById('memberColumnLimitNotice');
    if(!el) return;
    el.textContent = `Maximum ${MAX_VISIBLE_MEMBER_COLUMNS} columns only. Untick one column first.`;
    el.hidden = false;
    clearTimeout(showColumnLimitNotice._timer);
    showColumnLimitNotice._timer = setTimeout(()=>{ el.hidden = true; }, 2200);
  }
  function buildColumnsMenu(){
    const menu=document.getElementById('memberColumnsMenu'); if(!menu) return;
    const count = visibleMemberColumnCount();
    const limitReached = count >= MAX_VISIBLE_MEMBER_COLUMNS;
    menu.innerHTML = '<div class="column-menu-title">Show / Hide Columns</div><div class="column-limit-text">'+esc(mmTr('Showing {count}/{max} columns').replace('{count}',count).replace('{max}',MAX_VISIBLE_MEMBER_COLUMNS))+'</div><div class="column-limit-notice" id="memberColumnLimitNotice" hidden></div>' + MEMBER_TABLE_COLUMNS.filter(c=>!c.always).map(c=>{
      const checked = isColVisible(c.key);
      const disabled = !checked && limitReached;
      return `<label class="${disabled?'is-disabled':''}"><input type="checkbox" data-member-col="${c.key}" ${checked?'checked':''} ${disabled?'disabled':''}> <span>${esc(c.label)}</span></label>`;
    }).join('') + '<button type="button" class="column-default-btn" id="memberColumnsDefaultBtn">Default View</button>';
    document.getElementById('memberColumnsDefaultBtn')?.addEventListener('click', function(){ visibleMemberColumns = new Set(defaultMemberColumns()); buildColumnsMenu(); applySearch(); });
  }
  function bindColumnTools(){
    buildColumnsMenu();
    const btn=document.getElementById('memberColumnsBtn');
    const menu=document.getElementById('memberColumnsMenu');
    btn?.addEventListener('click', (e)=>{ e.stopPropagation(); if(menu) menu.hidden = !menu.hidden; });
    menu?.addEventListener('click', e=>e.stopPropagation());
    menu?.addEventListener('change', e=>{
      const input=e.target.closest('[data-member-col]'); if(!input) return;
      const key = input.dataset.memberCol;
      if(input.checked){
        if(visibleMemberColumnCount() >= MAX_VISIBLE_MEMBER_COLUMNS){
          input.checked = false;
          showColumnLimitNotice();
          buildColumnsMenu();
          return;
        }
        visibleMemberColumns.add(key);
      } else {
        visibleMemberColumns.delete(key);
      }
      buildColumnsMenu();
      applySearch();
    });
    listen(document,'click', ()=>{ if(menu) menu.hidden = true; });
  }
  function currentFilteredMembers(){ return allMembers.filter(memberMatches); }
  function downloadCsv(filename, rows){
    // Export only data columns. UI checkbox/action columns are never useful in CSV.
    // Keep full name and login username distinct from mobile in the table and export.
    const visible = MEMBER_TABLE_COLUMNS.filter(c=>isColVisible(c.key) && !['select','action'].includes(c.key));
    const exportCols=[];
    visible.forEach(c=>{
      if(c.key==='name'){
        if(!tableUsername)exportCols.push({label:'Name', value:(m)=>first(m,['fullName','name','displayName'],'')});
        exportCols.push({label:'Username', value:(m)=>first(m,['username'],'-')});
        return;
      }
      exportCols.push({label:c.label,key:c.key});
    });
    const valueFor = (m,key,idx)=>{
      if(key==='no') return idx+1;
      if(key==='registerDate') return dt(first(m,['createdAt','registerDate','created_at'], ''));
      if(key==='registerSource') return [first(m,['registrationDomain','registerDomain'],''),first(m,['registrationIp','registerIp'],'')].filter(Boolean).join(' / ');
      if(key==='referCode') return first(m,['referralCode','referCode','referrerCode'],'-');
      if(key==='remark') return first(m,['adminRemark'], '');
      if(key==='mobile') return first(m,['mobile','phone','mobileNo'], '-');
      if(key==='bankAccount') return first(m,['bankAccount','bankAccountNumber','bankAccountNo','accountNo'], '-');
      if(key==='bank') return first(m,['bank','bankName'], '-');
      if(key==='referrer') return first(m,['referrerName','referrerFullName','referrerUsername','agentName','referrer'], '-');
      if(key==='topReferrer') return first(m,['topReferrer','topAgent','upline'], '-');
      if(key==='mainWallet') return money(first(m,['mainWalletBalance','mainBalance','balance'],0));
      if(key==='turnover'||key==='rollover') return claimProgressText(m,key);
      if(key==='deposit') return money(first(m,MONEY_KEYS.deposit,0));
      if(key==='withdraw') return money(first(m,MONEY_KEYS.withdraw,0));
      if(key==='winLoss') return money(first(m,MONEY_KEYS.winLoss,0));
      if(key==='bonus') return money(first(m,MONEY_KEYS.bonus,0));
      if(key==='manual') return money(first(m,MONEY_KEYS.manual,0));
      if(key==='commission') return money(first(m,MONEY_KEYS.commission,0));
      if(key==='lastDeposit') return dt(first(m,['lastDepositAt','lastDeposit','last_deposit_at'], ''));
      if(key==='lastLogin') return dt(first(m,['lastLoginAt','lastLogin','last_login_at'], ''));
      if(key==='lastLoginSource') return [first(m,['lastLoginDomain'],''),first(m,['lastLoginIp'],'')].filter(Boolean).join(' / ');
      if(key==='vipLevel') return first(m,['vipLevelName'], 'VIP '+first(m,['vipLevel'],0));
      if(key==='kycStatus') return first(m,['kycStatus'],'UNVERIFIED');
      if(key==='status') return memberStatus(m);
      if(key==='webStatus') return m && m.online===true ? 'Online' : 'Offline';
      return '';
    };
    const headers=exportCols.map(c=>c.label);
    const body=rows.map((m,i)=>exportCols.map(c=>c.value?c.value(m,i):valueFor(m,c.key,i)));
    const csv = [headers, ...body].map(r=>r.map(v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"').join(',')).join('\n');
    const blob = new Blob(['\ufeff'+csv], {type:'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 500);
  }
  function bindExportTool(){
    document.getElementById('memberExportBtn')?.addEventListener('click', ()=>{
      downloadCsv('member-list-' + todayStr() + '.csv', currentFilteredMembers());
    });
  }

  function renderMembers(rows){
    const table=document.querySelector('.user-main-table tbody');
    const cards=document.querySelector('.member-card-list');
    if(!table) return;
    /* The tiles are painted from the unfiltered member list (loadMembers -> updateStats(allMembers))
       and never from this page's slice. Owner's rule: the cards show everything and must not move
       with the date range or the "Show N entries" page size. Summing `rows` here meant every page
       step, size change and filter wrote a partial total into "Total Users / All registered users"
       (measured before: the tiles were the slice's counts while the caption promised all). */
    renderTableHead();
    syncMemberDeleteUi();
    if(!rows.length){
      table.innerHTML='<tr><td colspan="'+visibleColCount()+'">No member found.</td></tr>';
      if(cards) cards.innerHTML='<div class="member-card"><h3>No member found</h3><div class="meta">Try another search filter.</div></div>';
      resetEvenFill();
      return;
    }
    table.innerHTML=rows.map((m, idx)=>{
      const status = memberStatus(m);
      const locked = status === 'LOCKED';
      const id = first(m,['id','memberId','userId'], '');
      return `<tr>
        ${cell('select', memberSelectable(m)
          ? `<input class="member-row-select" type="checkbox" data-member-select="${esc(id)}" ${bulkSelectedMemberIds.has(String(id))?'checked':''} aria-label="${esc(mmTr(memberTurnoverSelectMode?'Select for turnover reset':'Select for delete'))}">`
          : '', 'member-select-col')}
        ${cell('no', ((memberCurrentPage-1)*memberPageSize)+idx+1, 'col-no')}
        ${cell('registerDate', dtCell(first(m,['createdAt','registerDate','created_at'], '')))}
        ${cell('name', memberNameCell(m), 'member-name-cell')}
        ${cell('mobile', esc(first(m,['mobile','phone','mobileNo'], '-')))}
        ${cell('mainWallet', money(first(m,['mainWalletBalance','mainBalance','balance'],0)), 'money-strong')}
        ${cell('turnover', claimProgressCell(m,'turnover'), 'um-turnover')}
        ${cell('rollover', claimProgressCell(m,'rollover'), 'um-turnover')}
        ${cell('status', memberStatusCell(m, id))}
        ${cell('webStatus', webStatusCell(m), 'member-web-status-cell')}
        ${cell('vipLevel', esc(first(m,['vipLevelName'], 'VIP '+first(m,['vipLevel'],0))))}
        ${cell('lastLogin', dtCell(first(m,['lastLoginAt','lastLogin','last_login_at'], '')))}
        ${cell('kycStatus', esc(first(m,['kycStatus'],'UNVERIFIED')))}
        ${cell('remark', first(m,['adminRemark'],'') ? `<span class="member-remark-pill" title="${esc(first(m,['adminRemark'],''))}"><i class="bi bi-chat-left-text-fill"></i><span>${esc(first(m,['adminRemark'],''))}</span></span>` : '<span class="member-remark-empty">—</span>', 'member-remark-cell')}
        ${cell('action', memberActionSeg(id, locked, memberIsInactive(m)))}
        ${cell('registerSource', `<b>${esc(first(m,['registrationDomain','registerDomain'],'-'))}</b><br><small>${esc(first(m,['registrationIp','registerIp'],'-'))}</small>`)}
        ${cell('referCode', esc(first(m,['referrerCode','referralCode'],'-')))}
        ${cell('bankAccount', esc(first(m,['bankAccount','bankAccountNumber','bankAccountNo','accountNo'], '-')))}
        ${cell('bank', esc(first(m,['bank','bankName'], '-')))}
        ${cell('referrer', esc(first(m,['referrerName','referrerFullName','referrerUsername','agentName','referrer'], '-')))}
        ${cell('topReferrer', esc(first(m,['topReferrer','topAgent','upline'], '-')))}
        ${cell('deposit', money(first(m,MONEY_KEYS.deposit,0)), 'money-strong')}
        ${cell('withdraw', money(first(m,MONEY_KEYS.withdraw,0)), 'money-strong')}
        ${cell('winLoss', money(first(m,MONEY_KEYS.winLoss,0)), 'money-strong')}
        ${cell('bonus', money(first(m,MONEY_KEYS.bonus,0)), 'money-strong')}
        ${cell('manual', money(first(m,MONEY_KEYS.manual,0)), 'money-strong')}
        ${cell('commission', money(first(m,MONEY_KEYS.commission,0)), 'money-strong')}
        ${cell('lastDeposit', esc(dt(first(m,['lastDepositAt','lastDeposit','last_deposit_at'], ''))))}
        ${cell('lastLoginSource', `<b>${esc(first(m,['lastLoginDomain'],'-'))}</b><br><small>${esc(first(m,['lastLoginIp'],'-'))}</small>`)}
      </tr>`;
    }).join('');
    if(cards){
      cards.innerHTML = rows.map(m=>{
        const status = memberStatus(m);
        const locked = status === 'LOCKED';
        const id = first(m,['id','memberId','userId'], '');
        return `<div class="member-card">
          <div class="member-card-head"><label>${(memberDeleteMode()||memberTurnoverSelectMode)&&memberSelectable(m)?`<input class="member-row-select" type="checkbox" data-member-select="${esc(id)}" ${bulkSelectedMemberIds.has(String(id))?'checked':''}> `:''}<h3 style="display:inline">${esc(first(m,['fullName','name','displayName'], '-'))}</h3></label><span class="status-pill ${locked?'off':''}">${esc(status)}</span></div>
          <div class="meta">${esc(mmTr('Username'))}: ${esc(first(m,['username'], '-'))} • ${esc(mmTr('Mobile'))}: ${esc(first(m,['mobile','phone','mobileNo'], '-'))}</div>
          ${first(m,['adminRemark'],'') ? `<div class="member-card-remark"><i class="bi bi-chat-left-text-fill me-1"></i>${esc(first(m,['adminRemark'],''))}</div>` : ''}
          <div class="meta">${esc(mmTr('Registered'))}: ${esc(dtParts(first(m,['createdAt','registerDate','created_at'], '')).day)}</div>
          <div class="member-grid">
            <span>Bank</span><b>${esc(first(m,['bank','bankName'], '-'))}</b>
            <span>Main Wallet</span><b>${money(first(m,['mainWalletBalance','mainBalance','balance'],0))}</b>
            <span>Turnover</span><b>${esc(claimProgressText(m,'turnover'))}</b>
            <span>Rollover</span><b>${esc(claimProgressText(m,'rollover'))}</b>
            <span>Deposit</span><b>${money(first(m,MONEY_KEYS.deposit,0))}</b>
            <span>Withdraw</span><b>${money(first(m,MONEY_KEYS.withdraw,0))}</b>
            <span>Win/Loss</span><b>${money(first(m,MONEY_KEYS.winLoss,0))}</b>
            <span>Bonus</span><b>${money(first(m,MONEY_KEYS.bonus,0))}</b>
            <span>Commission</span><b>${money(first(m,MONEY_KEYS.commission,0))}</b><span>VIP / KYC / Risk</span><b>${esc(first(m,['vipLevelName'],'VIP '+first(m,['vipLevel'],0)))} · ${esc(first(m,['kycStatus'],'UNVERIFIED'))} · ${esc(first(m,['riskStatus'],'NORMAL'))}</b>
          </div>
          <div class="d-grid gap-2 mt-3">
            <button class="clean-btn primary w-100" data-member-wallet="${esc(id)}">View Details</button>
            <button class="clean-btn w-100" data-member-lock="${esc(id)}" data-lock="${locked?0:1}">${locked?'Unlock':'Lock'} Member</button>
            ${canOpenTurnoverReset()?`<button class="clean-btn w-100" data-member-reset-turnover="${esc(id)}">Reset Turnover & Rollover</button>`:""}
            <button class="clean-btn w-100" data-member-kick-game="${esc(id)}">Kick Game</button>
            <button class="clean-btn w-100" data-member-status="${esc(id)}" data-status="${memberIsInactive(m)?1:0}">${memberIsInactive(m)?'Set Active':'Set Inactive'}</button>
            ${memberIsInactive(m)?`<button class="clean-btn danger w-100" data-member-status="${esc(id)}" data-status="2">Delete</button>`:''}
            ${!locked&&window.BO_LOGIN_AS?.allowed("member_login_as")?`<button class="icon-action" type="button" title="Login As Member" aria-label="Login As Member" data-login-as-member="${esc(id)}"><i class="bi bi-box-arrow-in-right"></i></button>`:""}
          </div>
        </div>`;
      }).join('');
    }
  }

  function applySearch(resetPage=true){
    memberFilteredRows = allMembers.filter(memberMatches);
    if(isSortableCol(memberSortKey)){
      memberFilteredRows.sort((a,b)=>compareMembers(a,b,memberSortKey,memberSortDir));
    }
    if(resetPage) memberCurrentPage = 1;
    const total = memberFilteredRows.length;
    const totalPages = Math.max(1, Math.ceil(total / memberPageSize));
    memberCurrentPage = Math.max(1, Math.min(memberCurrentPage, totalPages));
    const start = (memberCurrentPage - 1) * memberPageSize;
    const rows = memberFilteredRows.slice(start, start + memberPageSize);
    renderMembers(rows);
    const info=document.getElementById('memberPageInfo');
    if(info) info.textContent = total ? `Showing ${start+1} to ${start+rows.length} of ${total} entries` : 'Showing 0 to 0 of 0 entries';
    const pager=document.getElementById('memberPager');
    if(pager) pager.innerHTML = memberPageButtons(memberCurrentPage,totalPages);
    updateBulkSelectionUi();
    scheduleEvenFill();
  }


  function memberKey(m){
    return String(first(m, ['id','memberId','userId'], '') || '');
    updateBulkSelectionUi();
  }

  function normalizePageRows(data){
    if(Array.isArray(data)) return data;
    if(data && Array.isArray(data.content)) return data.content;
    if(data && data.data && Array.isArray(data.data.content)) return data.data.content;
    if(data && Array.isArray(data.data)) return data.data;
    return [];
  }

  function walletMapFromRows(rows, map = new Map()){
    (Array.isArray(rows) ? rows : []).forEach(r => {
      const key = String(first(r, ['memberId','id','userId'], '') || '');
      if(key) map.set(key, r);
    });
    return map;
  }
  /* Merged with the wallet summary, newest registration first (id breaks ties). */
  function buildMemberRows(members, walletMap){
    return mergeMemberRuntimeData(members, walletMap).sort((a, b) => {
      const dateValue = row => {
        const raw = first(row, ['createdAt','registerDate','created_at'], '');
        const time = raw ? new Date(raw).getTime() : 0;
        return Number.isFinite(time) ? time : 0;
      };
      const byDate = dateValue(b) - dateValue(a);
      if (byDate !== 0) return byDate;
      return num(first(b, ['id','memberId','userId'], 0)) - num(first(a, ['id','memberId','userId'], 0));
    });
  }

  async function loadWalletSummaryMap(){
    const map = new Map();
    if(!API_CONFIG.ENDPOINTS.MEMBER_WALLET_LIST) return map;
    try{
      const params = new URLSearchParams({page:'1', size:'10000'});
      const json = await api(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.MEMBER_WALLET_LIST + '?' + params.toString(), {headers:{...BO_AUTH.authHeader()}});
      walletMapFromRows(normalizePageRows(json.data || json), map);
    }catch(err){
      console.warn('Member wallet summary load skipped:', err.message || err);
    }
    return map;
  }

  function mergeMemberRuntimeData(members, walletMap){
    return members.map(m => {
      const key = memberKey(m);
      const w = walletMap.get(key);
      if(!w) return m;
      return Object.assign({}, m, {
        mainWalletBalance: first(w, ['mainWalletBalance','mainBalance','balance'], first(m,['mainWalletBalance','mainBalance','balance'], 0)),
        totalBet: first(w, ['totalBet'], first(m, MONEY_KEYS.turnover, 0)),
        deposit: first(w, ['totalDeposit','deposit'], first(m, MONEY_KEYS.deposit, 0)),
        totalDeposit: first(w, ['totalDeposit','deposit'], first(m, MONEY_KEYS.deposit, 0)),
        withdraw: first(w, ['totalWithdraw','withdraw'], first(m, MONEY_KEYS.withdraw, 0)),
        totalWithdraw: first(w, ['totalWithdraw','withdraw'], first(m, MONEY_KEYS.withdraw, 0)),
        winLoss: first(w, ['winLoss','totalWinLoss','profitLoss'], first(m, MONEY_KEYS.winLoss, 0)),
        totalWinLoss: first(w, ['winLoss','totalWinLoss','profitLoss'], first(m, MONEY_KEYS.winLoss, 0)),
        bonus: first(w, ['totalBonus','bonus'], first(m, MONEY_KEYS.bonus, 0)),
        totalBonus: first(w, ['totalBonus','bonus'], first(m, MONEY_KEYS.bonus, 0)),
        manual: first(w, ['manualAdjust','manual','totalManual'], first(m, MONEY_KEYS.manual, 0)),
        manualAdjust: first(w, ['manualAdjust','manual','totalManual'], first(m, MONEY_KEYS.manual, 0)),
        commission: first(w, ['totalCommission','commission'], first(m, MONEY_KEYS.commission, 0)),
        totalCommission: first(w, ['totalCommission','commission'], first(m, MONEY_KEYS.commission, 0)),
        providerWalletBalance: first(w, ['providerWalletBalance'], first(m,['providerWalletBalance'],0)),
        totalBet: first(w, ['totalBet'], first(m,['totalBet'],0)),
        totalWin: first(w, ['totalWin'], first(m,['totalWin'],0)),
        totalLose: first(w, ['totalLose'], first(m,['totalLose'],0))
      });
    });
  }

  /* Instant first paint: the member list takes ~3 s on live, so the last list this session loaded is kept
     (one localStorage entry, bound to this login token / brand / API base and removed by BO_AUTH.logout) and
     drawn at once; the fresh list replaces it when it arrives, keeping the page the admin is on. */
  const MEMBER_CACHE_KEY='bo_member_list_cache';
  function memberCacheScope(){ return BO_AUTH.cacheScope(); }
  function readMemberCache(){
    try{
      const c=JSON.parse(localStorage.getItem(MEMBER_CACHE_KEY)||'null');
      if(!c) return null;
      if(c.scope!==memberCacheScope()){ localStorage.removeItem(MEMBER_CACHE_KEY); return null; }
      if(Array.isArray(c.rows)) return c.rows;
      /* Saved by auth.js's background prefetch: the raw list + wallet summary, merged here like a live load. */
      if(c.raw && Array.isArray(c.raw.members)) return buildMemberRows(c.raw.members, walletMapFromRows(c.raw.wallets ? normalizePageRows(c.raw.wallets) : []));
      return null;
    }catch(e){ return null; }
  }
  function writeMemberCache(rows){
    try{ localStorage.setItem(MEMBER_CACHE_KEY, JSON.stringify({scope:memberCacheScope(), at:Date.now(), rows})); }
    catch(e){ try{ localStorage.removeItem(MEMBER_CACHE_KEY); }catch(_){} } /* too big for storage: just load normally */
  }

  /* Page size "-" = as many rows as fit: measured once the rows are laid out. */
  function fitMemberRowsToScreen(){
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(!isAutoPageSize(document.getElementById('memberPageSize')?.value)) return;
      const prev=memberPageSize;
      /* Measure natural rows: a stretched (even-filled) row would read taller and keep a too-small count. */
      resetEvenFill();
      clearLockedAutoSize();
      syncMemberPageSize();
      if(memberPageSize!==prev) applySearch(false);
      else scheduleEvenFill();
    }));
  }

  async function loadMembers(){
    const table=document.querySelector('.user-main-table tbody'); if(!table) return;
    try{
      const ctx=(await BO_BRAND.context(true)).data;
      if(!table.isConnected)return;
      tableUsername=ctx.tableUsername===true;
      MEMBER_TABLE_COLUMNS.find(c=>c.key==='name').label=tableUsername?'Username':'Name';
      renderTableHead();buildColumnsMenu();
    }catch(e){console.warn('Member column settings unavailable',e);}
    const cached = allMembers.length ? null : readMemberCache();
    const showedCache = !!(cached && cached.length);
    if(showedCache){
      allMembers = cached;
      updateStats(allMembers);
      applySearch();
      fitMemberRowsToScreen();
    } else {
      table.innerHTML='<tr><td colspan="'+visibleColCount()+'">Loading members...</td></tr>';
    }
    // The wallet summary does not depend on the member list, so ask for both at once instead of one
    // after the other (the member list alone takes ~3 s on live). loadWalletSummaryMap never rejects.
    const walletMapPromise = loadWalletSummaryMap();
    /* Claims paint the Turnover column when they land; the member list does not wait for them. */
    loadMemberClaims().then(()=>{ if(allMembers.length) applySearch(false); });
    try{
      const res = await api(BO_AUTH.memberListUrl(),{headers:{...BO_AUTH.authHeader()}});
      const members = Array.isArray(res.data) ? res.data : (res.data && Array.isArray(res.data.content) ? res.data.content : []);
      const walletMap = await walletMapPromise;
      allMembers = buildMemberRows(members, walletMap);
      writeMemberCache(allMembers);
      updateStats(allMembers);
      applySearch(!showedCache);
      /* Fit again after the live list too: the cached draw runs before the card has its final height (it asked
         for 8 rows where 9 fit at 1917x1000). fitMemberRowsToScreen measures unstretched rows, so this is safe. */
      fitMemberRowsToScreen();
      const requestedMemberId = new URLSearchParams(location.search).get('memberId');
      if(requestedMemberId){
        window.location.replace('member-detail.html?memberId=' + encodeURIComponent(requestedMemberId));
        return;
      }
    } catch(e){
      if(showedCache){ console.warn('Member list refresh failed; showing the last loaded list:', e.message||e); return; }
      allMembers=[]; updateStats([]);
      table.innerHTML='<tr><td colspan="'+visibleColCount()+'" class="text-danger">'+esc(e.message||'Load member failed')+'</td></tr>';
    }
  }


  function bindMemberPagination(){
    const size=document.getElementById('memberPageSize');
    if(size){
      syncMemberPageSize();
      size.addEventListener('change',()=>{
        clearLockedAutoSize();
        syncMemberPageSize();
        if(!isAutoPageSize(size.value)) resetEvenFill();
        memberCurrentPage=1;
        applySearch(false);
      });
    }
    document.getElementById('memberPager')?.addEventListener('click',e=>{const b=e.target.closest('[data-member-page]'); if(!b||b.disabled)return; memberCurrentPage=Number(b.dataset.memberPage)||1; applySearch(false);});
    const evenFillObs=bindEvenFillObserver();
    if(evenFillObs) unbinds.push(()=>evenFillObs.disconnect());
    let resizeTimer=0;
    bindMemberTableDrag();
    listen(window,'resize',()=>{
      if(!isAutoPageSize(document.getElementById('memberPageSize')?.value)) return;
      clearTimeout(resizeTimer);
      resizeTimer=setTimeout(()=>{
        const prev=lockedAutoSize;
        clearLockedAutoSize();
        const next=autoFitPageSize();
        if(next!==prev){ memberPageSize=next; memberCurrentPage=1; applySearch(false); }
        else scheduleEvenFill();
      },180);
    });
  }

  /* Mouse drag-to-scroll on the member table: a press on a row (not a button, link, input or the sort heading)
     that moves more than 4px pans the frame; the click that ends a drag is swallowed so it does not open
     anything. Touch and trackpads scroll natively. Same pattern as wallet-ledger.js. */
  function bindMemberTableDrag(){
    const wrap=document.querySelector('.user-main-table')?.closest('.table-wrap');
    if(!wrap) return;
    const interactive='a,button,input,select,textarea,label,[role="button"],.um-sort-btn';
    let down=false, moved=false, startX=0, startLeft=0, pid=null, raf=0, nextLeft=0, suppressUntil=0;
    const canScroll=()=>wrap.scrollWidth>wrap.clientWidth+1;
    const syncState=()=>{
      wrap.classList.toggle('um-can-hscroll', canScroll());
      wrap.classList.toggle('um-at-start', wrap.scrollLeft<=1);
      wrap.classList.toggle('um-at-end', wrap.scrollLeft+wrap.clientWidth>=wrap.scrollWidth-1);
    };
    listen(wrap,'pointerdown',e=>{
      if(e.pointerType==='touch' || (e.button!=null && e.button!==0) || !canScroll()) return;
      if(e.target.closest(interactive) || e.target.closest('thead')) return;
      down=true; moved=false; startX=e.clientX; startLeft=wrap.scrollLeft; pid=e.pointerId;
    });
    listen(wrap,'pointermove',e=>{
      if(!down) return;
      const dx=e.clientX-startX;
      if(!moved){
        if(Math.abs(dx)<=4) return;
        moved=true;
        try{ wrap.setPointerCapture(pid); }catch(_){}
        try{ window.getSelection()?.removeAllRanges(); }catch(_){}
        wrap.classList.add('is-hdrag');
      }
      nextLeft=startLeft-dx;
      if(!raf) raf=requestAnimationFrame(()=>{ raf=0; wrap.scrollLeft=nextLeft; });
      e.preventDefault();
    });
    const up=()=>{ if(!down) return; down=false; if(moved) suppressUntil=performance.now()+300; moved=false; wrap.classList.remove('is-hdrag'); };
    ['pointerup','pointercancel','lostpointercapture'].forEach(t=>listen(wrap,t,up));
    listen(wrap,'click',e=>{ if(performance.now()>suppressUntil) return; suppressUntil=0; e.preventDefault(); e.stopPropagation(); },true);
    listen(wrap,'scroll',syncState,{passive:true});
    listen(window,'resize',syncState);
    const ro=typeof ResizeObserver==='function' ? new ResizeObserver(syncState) : null;
    if(ro){ ro.observe(wrap); const t=wrap.querySelector('table'); if(t) ro.observe(t); unbinds.push(()=>ro.disconnect()); }
    syncState();
  }

  function initRoundedMemberSelects(){
    const ids=['memberSearchStatus','memberSearchLock'];
    ids.forEach(id=>{
      const select=document.getElementById(id);
      if(!select || select.dataset.roundedReady==='1') return;
      select.dataset.roundedReady='1';
      select.classList.add('rounded-native-hidden');
      const wrap=document.createElement('div');
      wrap.className='rounded-select-wrap';
      const btn=document.createElement('button');
      btn.type='button';
      btn.className='rounded-select-btn';
      btn.innerHTML='<span></span><i class="bi bi-chevron-down"></i>';
      const menu=document.createElement('div');
      menu.className='rounded-select-menu';
      function currentText(){return select.options[select.selectedIndex]?.text || 'All';}
      function sync(){btn.querySelector('span').textContent=currentText();}
      Array.from(select.options).forEach(opt=>{
        const item=document.createElement('button');
        item.type='button';
        item.className='rounded-select-option';
        item.dataset.value=opt.value;
        item.textContent=opt.text;
        item.addEventListener('click',()=>{
          select.value=opt.value;
          sync();
          menu.classList.remove('show');
          btn.classList.remove('open');
          select.dispatchEvent(new Event('change',{bubbles:true}));
        });
        menu.appendChild(item);
      });
      btn.addEventListener('click',e=>{
        e.stopPropagation();
        document.querySelectorAll('.rounded-select-menu.show').forEach(m=>{ if(m!==menu)m.classList.remove('show'); });
        document.querySelectorAll('.rounded-select-btn.open').forEach(b=>{ if(b!==btn)b.classList.remove('open'); });
        menu.classList.toggle('show');
        btn.classList.toggle('open', menu.classList.contains('show'));
      });
      select.addEventListener('change',sync);
      select.parentNode.insertBefore(wrap, select.nextSibling);
      wrap.appendChild(btn);
      wrap.appendChild(menu);
      sync();
    });
    if(!window.__roundedSelectCloseBound){
      window.__roundedSelectCloseBound=true;
      document.addEventListener('click',()=>{
        document.querySelectorAll('.rounded-select-menu.show').forEach(m=>m.classList.remove('show'));
        document.querySelectorAll('.rounded-select-btn.open').forEach(b=>b.classList.remove('open'));
      });
    }
  }
  function refreshRoundedMemberSelects(){
    document.querySelectorAll('.rounded-native-hidden').forEach(select=>select.dispatchEvent(new Event('change',{bubbles:false})));
  }


  function selectedBulkMembers(){
    return allMembers.filter(m=>bulkSelectedMemberIds.has(String(first(m,['id','memberId','userId'],''))));
  }
  /* Toolbar Delete (left of Create User): shown under the Inactive filter, counts the ticked members, disabled at 0. */
  function syncMemberDeleteUi(){
    const btn=document.getElementById('memberDeleteBtn');
    if(!memberDeleteMode() && !memberTurnoverSelectMode && bulkSelectedMemberIds.size) bulkSelectedMemberIds.clear();
    if(!btn) return;
    btn.hidden=!memberDeleteMode();
    btn.disabled=!memberDeleteMode()||bulkSelectedMemberIds.size===0;
    const n=document.getElementById('memberDeleteCount'); if(n) n.textContent=String(bulkSelectedMemberIds.size);
  }
  async function deleteSelectedMembers(){
    if(!memberDeleteMode())return;
    const targets=allMembers.filter(m=>bulkSelectedMemberIds.has(String(first(m,['id','memberId','userId'],''))) && memberIsInactive(m));
    if(!targets.length) return;
    const names=targets.slice(0,5).map(m=>first(m,['username'],'')).filter(Boolean).join(', ')+(targets.length>5?' …':'');
    const confirmed = window.BO_DIALOG && BO_DIALOG.confirm
      ? await BO_DIALOG.confirm(`${mmTr('Delete')} ${targets.length} ${mmTr(targets.length===1?'member':'members')}? (${names}) ${mmTr('They are removed from this list and cannot log in. Their deposits, withdrawals, wallet and bet records are kept.')}`, {title:'Confirm Delete', confirmText:'Delete'})
      : false;
    if(!confirmed) return;
    const btn=document.getElementById('memberDeleteBtn'); if(btn) btn.disabled=true;
    const failed=[];
    for(const m of targets){
      const id=first(m,['id','memberId','userId'],'');
      try{ await api(BO_AUTH.memberUpdateUrl(id),{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify({status:2})}); bulkSelectedMemberIds.delete(String(id)); }
      catch(err){ failed.push(first(m,['username'],id)+': '+(err.message||'failed')); }
    }
    if(failed.length) alert(mmTr('Some members were not deleted:')+'\n'+failed.join('\n'));
    syncMemberDeleteUi();
    loadMembers();
  }
  function updateBulkSelectionUi(){
    syncMemberDeleteUi();
    const count=bulkSelectedMemberIds.size;
    const reset=document.getElementById('memberTurnoverResetBtn');if(reset){reset.hidden=!memberTurnoverSelectMode;reset.disabled=count===0||count>100;}
    const select=document.getElementById('memberTurnoverSelectBtn');if(select)select.textContent=memberTurnoverSelectMode?'Cancel Turnover Selection':'Select Turnover Reset';
    const resetCount=document.getElementById('memberTurnoverCount');if(resetCount)resetCount.textContent=String(count);
    const btn=document.getElementById('bulkWalletAdjustBtn'); if(btn) btn.disabled=memberTurnoverSelectMode||count===0;
    const bonusBtn=document.getElementById('bulkBonusAdjustBtn'); if(bonusBtn) bonusBtn.disabled=memberTurnoverSelectMode||count===0;
    const badge=document.getElementById('bulkSelectedBadge'); if(badge) badge.textContent=String(count);
    document.querySelectorAll('[data-member-select]').forEach(el=>{el.checked=bulkSelectedMemberIds.has(String(el.dataset.memberSelect));});
    const pageBox=document.getElementById('memberSelectPage');
    const visibleIds=memberFilteredRows.slice((memberCurrentPage-1)*memberPageSize, memberCurrentPage*memberPageSize).filter(memberSelectable).map(m=>String(first(m,['id','memberId','userId'],''))).filter(Boolean);
    /* No tickable (inactive) row on this page: drop the whole select column so the other columns spread evenly. */
    const umTable=document.querySelector('.user-main-table');
    if(umTable) umTable.classList.toggle('um-no-select', !umTable.querySelector('tbody [data-member-select]'));
    if(pageBox){const selected=visibleIds.filter(id=>bulkSelectedMemberIds.has(id)).length;pageBox.checked=visibleIds.length>0&&selected===visibleIds.length;pageBox.indeterminate=selected>0&&selected<visibleIds.length;}
  }
  function bulkStatus(msg,type){const el=document.getElementById('bulkWalletStatus');if(el){el.textContent=msg||'';el.className='upload-status'+(type?' '+type:'');}}
  function updateBulkPreview(){
    const members=selectedBulkMembers(); const amount=Math.max(0,num(document.getElementById('bulkAdjustmentAmount')?.value));
    const type=document.getElementById('bulkAdjustmentType')?.value||'CREDIT';
    const count=document.getElementById('bulkMemberCount');if(count)count.textContent=String(members.length);
    const total=document.getElementById('bulkTotalAmount');if(total)total.textContent=(type==='DEBIT'?'-':'')+money(amount*members.length);
    const list=document.getElementById('bulkSelectedList');if(list)list.innerHTML=members.map(m=>{const id=String(first(m,['id','memberId','userId'],''));return `<span class="bulk-member-chip"><b>${esc(first(m,['username'],'-'))}</b><small>${money(first(m,['mainWalletBalance','mainBalance','balance'],0))}</small><button type="button" data-bulk-remove="${esc(id)}"><i class="bi bi-x"></i></button></span>`;}).join('');
  }
  function openBulkWalletModal(){
    if(!bulkSelectedMemberIds.size)return;
    document.getElementById('bulkAdjustmentAmount').value=''; document.getElementById('bulkAdjustmentRemark').value=''; document.getElementById('bulkReferenceNo').value='';
    document.getElementById('bulkWalletResult').hidden=true; bulkStatus('',''); updateBulkPreview();
    document.getElementById('bulkWalletModal').hidden=false; document.body.classList.add('bulk-modal-open');
  }
  function closeBulkWalletModal(){document.getElementById('bulkWalletModal').hidden=true;document.body.classList.remove('bulk-modal-open');}
  async function submitBulkWalletAdjustment(){
    const members=selectedBulkMembers(); const amount=num(document.getElementById('bulkAdjustmentAmount').value); const remark=String(document.getElementById('bulkAdjustmentRemark').value||'').trim();
    if(!members.length){bulkStatus('Please select at least one member.','error');return;} if(amount<=0){bulkStatus('Please enter an amount greater than 0.','error');return;} if(!remark){bulkStatus('Remark is required for audit purposes.','error');return;}
    const type=document.getElementById('bulkAdjustmentType').value; const total=amount*members.length;
    if(!(await BO_DIALOG.confirm(`${type==='CREDIT'?'Credit':'Debit'} ${money(amount)} for ${members.length} member(s)? Total: ${money(total)}`, {title:'Confirm Bulk Wallet Adjustment', confirmText:'Confirm Adjustment'})))return;
    const submit=document.getElementById('bulkWalletSubmit');submit.disabled=true;bulkStatus('Processing bulk adjustment...','');
    try{
      const payload={memberIds:members.map(m=>Number(first(m,['id','memberId','userId'],0))).filter(Boolean),adjustmentType:type,amount,reasonCode:document.getElementById('bulkAdjustmentReason').value,insufficientPolicy:document.getElementById('bulkInsufficientPolicy').value,referenceNo:String(document.getElementById('bulkReferenceNo').value||'').trim(),remark};
      const json=await api(MEMBER_WALLET_API.bulkAdjust,{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify(payload)});
      const d=json.data||{}; bulkStatus(json.message||'Bulk adjustment completed.','success');
      const result=document.getElementById('bulkWalletResult');result.hidden=false;result.innerHTML=`<b>Batch: ${esc(d.batchNo||'-')}</b><br>Success: ${esc(d.successCount||0)} &nbsp; Skipped: ${esc(d.skippedCount||0)} &nbsp; Total adjusted: ${money(d.totalAdjusted||0)}`;
      bulkSelectedMemberIds.clear(); updateBulkSelectionUi(); await loadMembers();
    }catch(err){bulkStatus(err.message||'Bulk adjustment failed.','error');}finally{submit.disabled=false;}
  }
  async function submitBulkBonusAdjustment(){
    const members=selectedBulkMembers();
    if(!members.length){
      if(window.BO_DIALOG?.alert) await BO_DIALOG.alert('Please select at least one member.', {title:'Bulk Bonus Adjustment'});
      else alert('Please select at least one member.');
      return;
    }
    const raw=await BO_DIALOG.prompt('Bonus amount per member. Positive = credit, negative = debit','',{title:'Bulk Bonus Adjustment',inputLabel:'Amount per member',inputType:'number',step:'0.01',confirmText:'Continue'});
    if(raw===null)return;
    const amount=Number(raw);
    if(!Number.isFinite(amount)||amount===0){
      if(window.BO_DIALOG?.alert) await BO_DIALOG.alert('Amount cannot be zero.', {title:'Bulk Bonus Adjustment'});
      else alert('Amount cannot be zero.');
      return;
    }
    const remark=String((await BO_DIALOG.prompt('Enter a remark or reason for audit purposes.','Bulk bonus adjustment',{title:'Bulk Bonus Adjustment',inputLabel:'Remark / reason',confirmText:'Continue'}))||'').trim();
    if(!remark){
      if(window.BO_DIALOG?.alert) await BO_DIALOG.alert('Remark is required for audit purposes.', {title:'Bulk Bonus Adjustment'});
      else alert('Remark is required for audit purposes.');
      return;
    }
    const memberIds=members.map(m=>Number(first(m,['id','memberId','userId'],0))).filter(Boolean);
    const confirmed=await BO_DIALOG.confirm(`${amount>0?'Credit':'Debit'} ${money(Math.abs(amount))} bonus for ${memberIds.length} member(s)?`, {title:'Confirm Bulk Bonus Adjustment',confirmText:'Confirm'});
    if(!confirmed)return;
    const button=document.getElementById('bulkBonusAdjustBtn');
    if(button)button.disabled=true;
    try{
      const json=await api(MEMBER_WALLET_API.bulkBonus,{
        method:'POST',
        headers:{'Content-Type':'application/json',...BO_AUTH.authHeader(),'X-Admin-Username':localStorage.getItem('admin_username')||'Admin'},
        body:JSON.stringify({memberIds,amount,reasonCode:'BONUS_ADJUSTMENT',remark})
      });
      if(window.BO_DIALOG?.alert) await BO_DIALOG.alert(json.message||'Bulk bonus adjustment completed.', {title:'Completed'});
      else alert(json.message||'Bulk bonus adjustment completed.');
      bulkSelectedMemberIds.clear();
      updateBulkSelectionUi();
      await loadMembers();
    }catch(err){
      if(window.BO_DIALOG?.alert) await BO_DIALOG.alert(err.message||'Bulk bonus adjustment failed.', {title:'Failed'});
      else alert(err.message||'Bulk bonus adjustment failed.');
    }finally{
      updateBulkSelectionUi();
    }
  }

  let turnoverResetBusy=false;
  async function resetTurnover(ids){
    if(turnoverResetBusy||!ids.length||ids.length>100)return;
    turnoverResetBusy=true;
    try{
      // Obtain scoped brand before confirmation. The server rejects a changed brand at submission.
      const h=await api(API_CONFIG.BASE_URL+'/admin/member/reset-turnover/context',{headers:{...BO_AUTH.authHeader()},cache:'no-store'});
      const brandId=h.data?.brandId;if(!brandId)throw new Error('Brand unavailable');
      const resetAsk='Reset remaining promotion turnover and rollover for '+ids.length+' member(s). Actual bet history and balances will be kept. Enter reason (required):';
      const reason=window.BO_DIALOG?.prompt?await BO_DIALOG.prompt(resetAsk,'',{title:'Reset Turnover',confirmText:'Next',inputLabel:'Reason',placeholder:'Why is this reset needed?'}):window.prompt(resetAsk,'');
      if(reason===null)return;
      if(!reason.trim()||reason.length>500)throw new Error('Reason (1-500 characters) is required');
      const confirmed=window.BO_DIALOG?.confirm?await BO_DIALOG.confirm('Reset turnover and rollover for '+ids.length+' member(s) in brand #'+brandId+'?',{title:'Confirm Reset',confirmText:'Reset'}):window.confirm('Confirm turnover and rollover reset?');
      if(!confirmed)return;
      const j=await api(API_CONFIG.BASE_URL+'/admin/member/reset-turnover',{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify({brandId,memberIds:ids,reason:reason.trim(),includeRollover:true})});
      /* Confirm both counters; older API replies remain distinguishable. */
      const rolled=j.data?.changedRolloverClaims;
      const message='Turnover requirements waived for '+Number(j.data?.changedTurnoverClaims??j.data?.changedClaims??0)+' claim(s). '+(rolled==null?'Rollover was not changed - the backend has not added rollover reset yet.':'Rollover cleared for '+Number(rolled||0)+' claim(s).');
      if(window.BO_DIALOG?.alert)await BO_DIALOG.alert(message,{title:'Reset'});else alert(message);
      bulkSelectedMemberIds.clear();memberTurnoverSelectMode=false;await loadMembers();
    }catch(e){if(window.BO_DIALOG?.alert)await BO_DIALOG.alert(e.message,{title:'Turnover Reset Failed',type:'error'});else alert(e.message);}
    finally{turnoverResetBusy=false;updateBulkSelectionUi();}
  }
  function bindBulkWalletTools(){
    document.getElementById('memberTurnoverSelectBtn')?.addEventListener('click',()=>{memberTurnoverSelectMode=!memberTurnoverSelectMode;bulkSelectedMemberIds.clear();applySearch(false);});
    document.getElementById('memberTurnoverResetBtn')?.addEventListener('click',()=>{if(memberTurnoverSelectMode)resetTurnover(Array.from(bulkSelectedMemberIds));});
    document.getElementById('bulkWalletAdjustBtn')?.addEventListener('click',openBulkWalletModal);
    document.getElementById('bulkBonusAdjustBtn')?.addEventListener('click',submitBulkBonusAdjustment);
    document.getElementById('bulkWalletClose')?.addEventListener('click',closeBulkWalletModal);document.getElementById('bulkWalletCancel')?.addEventListener('click',closeBulkWalletModal);
    document.getElementById('bulkWalletModal')?.addEventListener('click',e=>{if(e.target.id==='bulkWalletModal')closeBulkWalletModal();});
    document.getElementById('bulkWalletSubmit')?.addEventListener('click',submitBulkWalletAdjustment);
    document.getElementById('bulkAdjustmentAmount')?.addEventListener('input',updateBulkPreview);document.getElementById('bulkAdjustmentType')?.addEventListener('change',updateBulkPreview);
    listen(document,'change',e=>{
      if(e.target.id==='memberSelectPage'){
        const shouldSelect=Boolean(e.target.checked);
        const ids=memberFilteredRows.slice((memberCurrentPage-1)*memberPageSize,memberCurrentPage*memberPageSize).filter(memberSelectable).map(m=>String(first(m,['id','memberId','userId'],''))).filter(Boolean);
        ids.forEach(id=>shouldSelect?bulkSelectedMemberIds.add(id):bulkSelectedMemberIds.delete(id));
        document.querySelectorAll('[data-member-select]').forEach(el=>{if(ids.includes(String(el.dataset.memberSelect)))el.checked=shouldSelect;});
        updateBulkSelectionUi();
        return;
      }
      const row=e.target.closest('[data-member-select]');
      if(row){
        const id=String(row.dataset.memberSelect);
        row.checked?bulkSelectedMemberIds.add(id):bulkSelectedMemberIds.delete(id);
        updateBulkSelectionUi();
      }
    });
    listen(document,'click',e=>{const rm=e.target.closest('[data-bulk-remove]');if(!rm)return;bulkSelectedMemberIds.delete(String(rm.dataset.bulkRemove));updateBulkSelectionUi();updateBulkPreview();});
  }

  function createMemberStatus(message,type){
    const el=document.getElementById('createMemberStatus');
    if(!el) return;
    el.textContent=message||'';
    el.className='create-member-status'+(type?' '+type:'');
  }
  function openCreateMemberModal(){
    const modal=document.getElementById('createMemberModal');
    if(!modal) return;
    document.getElementById('createMemberForm')?.reset();
    createMemberStatus('','');
    modal.hidden=false;
    document.body.classList.add('wallet-modal-open');
    setTimeout(()=>document.getElementById('createMemberUsername')?.focus(),0);
  }
  function closeCreateMemberModal(){
    const modal=document.getElementById('createMemberModal');
    if(modal) modal.hidden=true;
    document.body.classList.remove('wallet-modal-open');
  }
  async function submitCreateMember(event){
    event.preventDefault();
    const username=String(document.getElementById('createMemberUsername')?.value||'').trim();
    const mobile=String(document.getElementById('createMemberMobile')?.value||'').trim();
    const fullName=String(document.getElementById('createMemberFullName')?.value||'').trim();
    const referrerCode=String(document.getElementById('createMemberReferrer')?.value||'').trim();
    const password=String(document.getElementById('createMemberPassword')?.value||'');
    const confirm=String(document.getElementById('createMemberConfirmPassword')?.value||'');
    if(!username){ createMemberStatus('Username is required.','error'); return; }
    if(password.length<6){ createMemberStatus('Password minimum 6 characters.','error'); return; }
    if(password!==confirm){ createMemberStatus('Confirm password does not match.','error'); return; }
    const submit=document.getElementById('createMemberSubmit');
    if(submit) submit.disabled=true;
    createMemberStatus('Creating user...','');
    try{
      const payload={username,mobile:mobile||null,password,fullName,referrerCode,status:1,locked:0};
      const json=await api(BO_AUTH.memberCreateUrl(),{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify(payload)});
      createMemberStatus(json.message||'Member created successfully.','success');
      await loadMembers();
      setTimeout(closeCreateMemberModal,500);
    }catch(err){ createMemberStatus(err.message||'Create member failed.','error'); }
    finally{ if(submit) submit.disabled=false; }
  }
  function bindCreateMember(){
    document.getElementById('memberCreateBtn')?.addEventListener('click',openCreateMemberModal);
    document.getElementById('createMemberClose')?.addEventListener('click',closeCreateMemberModal);
    document.getElementById('createMemberCancel')?.addEventListener('click',closeCreateMemberModal);
    document.getElementById('createMemberForm')?.addEventListener('submit',submitCreateMember);
    document.getElementById('createMemberModal')?.addEventListener('click',e=>{if(e.target.id==='createMemberModal') closeCreateMemberModal();});
  }

  function bindSearch(){
    document.getElementById('memberSearchQ')?.addEventListener('input', applySearch);
    ['memberSearchStatus','memberSearchLock','memberFrom','memberTo'].forEach(id=>{ const el=document.getElementById(id); if(el) el.addEventListener('change', applySearch); });
    const resetSearch=function(){
      ['memberSearchQ','memberSearchStatus','memberSearchLock','memberFrom','memberTo'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
      const rangeText=document.querySelector('.user-search-grid .bo-range-text');
      if(rangeText) rangeText.textContent='Select date range';
      document.querySelector('.user-search-grid .bo-range-field')?.classList.remove('bo-range-all-time');
      document.querySelectorAll('.user-search-grid .bo-range-presets [data-preset]').forEach(b=>{ b.classList.remove('active'); b.removeAttribute('aria-current'); });
      refreshRoundedMemberSelects();
      applySearch();
    };
    document.getElementById('memberResetBtn')?.addEventListener('click', resetSearch);
    document.getElementById('memberFilterResetBtn')?.addEventListener('click', resetSearch);
  }

  /* Status pill (Active <-> Inactive) and the mobile cards' Set Active / Set Inactive / Delete buttons. */
  listen(document,'click',e=>{
    const st=e.target.closest('[data-member-status]');
    if(st){ e.preventDefault(); e.stopPropagation(); setMemberStatus(st.dataset.memberStatus, st.dataset.status); }
  });
  document.getElementById('memberDeleteBtn')?.addEventListener('click', deleteSelectedMembers);

  /* Kick Game uses the server settlement result; never treat pending as complete. */
  const kickBusy=new Set();
  async function memberRowAction(id, path, opts){
    const expectedBrand=Number(window.BO_BRAND?.activeId?.());
    const operationKey=expectedBrand+":"+id;
    if(!expectedBrand||kickBusy.has(operationKey))return;
    const member = allMembers.find(m => String(first(m,['id','memberId','userId'],'')) === String(id));
    const username = first(member,['username'], 'this member');
    const ok = window.BO_DIALOG && BO_DIALOG.confirm
      ? await BO_DIALOG.confirm(mmTr(opts.question).replace('{member}', username), {title:opts.title, confirmText:opts.confirmText})
      : window.confirm(mmTr(opts.question).replace('{member}', username));
    if(!ok || kickBusy.has(operationKey)) return;
    kickBusy.add(operationKey);
    try{
      if(expectedBrand!==Number(window.BO_BRAND?.activeId?.()))throw Error("Brand changed. Reload the page.");
      const r = await fetch(API_CONFIG.BASE_URL+path+encodeURIComponent(id), {method:'POST', headers:{'Content-Type':'application/json',...BO_AUTH.authHeader(),'X-Brand-Id':String(expectedBrand)}, body:JSON.stringify({brandId:expectedBrand})});
      const j = await r.json().catch(()=>({}));
      if(r.status===404 || r.status===405) throw new Error(mmTr('This action is not available yet. The backend has not added it.'));
      if(!r.ok || j.status!=='success' || j.success===false) throw new Error(j.message || mmTr('Request failed'));
      if(window.BO_DIALOG && BO_DIALOG.alert) BO_DIALOG.alert(j.message || mmTr(opts.done), {title:opts.title, type:j.data?.outcome==='LOCAL_KICK_REQUESTED'?'warning':'success'});
      else alert(j.message || mmTr(opts.done));
      if(opts.reload) loadMembers();
    }catch(err){
      if(window.BO_DIALOG && BO_DIALOG.alert) BO_DIALOG.alert(err.message || 'Request failed', {title:opts.title, type:'error'});
      else alert(err.message || 'Request failed');
    }finally{kickBusy.delete(operationKey);}
  }
  listen(document,'click',e=>{
    const rt=e.target.closest('[data-member-reset-turnover]');
    /* Row Reset (owner: "按这个reset，turnover … 的数据会重置"): waive this member's turnover right here through the Turnover Reset API (reason + confirm), instead of opening that page. */
    if(rt){ e.preventDefault(); e.stopPropagation(); if(canOpenTurnoverReset()) resetTurnover([String(rt.dataset.memberResetTurnover)]); return; }
    const kg=e.target.closest('[data-member-kick-game]');
    if(kg){ e.preventDefault(); e.stopPropagation(); memberRowAction(kg.dataset.memberKickGame, '/admin/member/kick-game/', {title:'Kick Game', confirmText:'Kick Game', question:'Request game exit for {member}? If provider logout is unavailable, site access is revoked and wallet settlement waits for verified provider termination.', done:'Game session closed.',reload:true}); }
  });

  listen(document,'click',async e=>{
    const loginAs=e.target.closest('[data-login-as-member]');

    if(loginAs){window.BO_LOGIN_AS?.begin('member',loginAs.dataset.loginAsMember);return;}
    const wb=e.target.closest('[data-member-wallet]');
    if(wb){
      const member = allMembers.find(m => String(first(m,['id','memberId','userId'], '')) === String(wb.dataset.memberWallet));
      if(member) openWalletModal(member);
      return;
    }
    const b=e.target.closest('[data-member-lock]'); if(!b)return;
    if(!b.dataset.memberLock) return alert('Missing member ID');
    const member = allMembers.find(m => String(first(m,['id','memberId','userId'],'')) === String(b.dataset.memberLock));
    const willLock = Number(b.dataset.lock) === 1;
    const username = first(member,['username'], 'this member');
    const confirmed = window.BO_DIALOG && BO_DIALOG.confirm
      ? await BO_DIALOG.confirm(`${mmTr(willLock?'Lock':'Unlock')} ${username}? ${willLock?mmTr('The member will be unable to log in until unlocked.'):''}`, {title: willLock?'Confirm Member Lock':'Confirm Member Unlock', confirmText: willLock?'Lock Member':'Unlock Member'})
      : false;
    if(!confirmed) return;
    try{ await api(BO_AUTH.memberUpdateUrl(b.dataset.memberLock),{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify({locked:Number(b.dataset.lock)})}); loadMembers(); }
    catch(err){ alert(err.message || 'Update failed'); }
  });
  document.addEventListener('DOMContentLoaded',()=>{
    initRoundedMemberSelects(); bindSearch(); bindColumnTools(); bindExportTool(); bindMemberPagination(); bindBulkWalletTools(); bindCreateMember(); bindTimeTips(); bindSortHeaders(); startOnlinePresence(); loadMembers();
  });
})();

