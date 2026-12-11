(function(){
  'use strict';

  /* One copy per document. The dispatcher loads this file on every entry into the All workspace and
     a swap can re-run the tag, and a second copy would put a second capture-phase delegation in
     front of the same table. */
  if(window.BO_MEMBER_TX_ALL_PAGE){ window.BO_MEMBER_TX_ALL_PAGE.reinit(); return; }

  const requestedTab=new URLSearchParams(location.search).get('tab');
  const state={type:['deposit','withdraw','all'].includes(requestedTab)?requestedTab:'deposit',page:1,totalPages:1,rows:[]};
  let reloadGeneration=0;
  let countGeneration=0;
  const $=id=>document.getElementById(id);
  const domPrefix=document.getElementById('depositBody')?'deposit':'withdraw';
  const id=name=>domPrefix+name;
  /* The All workspace is the only view this file owns: BO_TX_VIEW is written by the dispatcher on
     every entry, so as soon as the user leaves for Deposit or Withdraw this switcher goes quiet.
     Its capture-phase guards and its click delegation sit on `document` - a swap does not replace
     them - and an inert switcher that still vetoed events would block the module that owns the
     table now. */
  function ownsAll(){ return window.BO_TX_VIEW==='all'&&!document.getElementById('withdrawBody'); }
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=v=>Number(v||0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
  const date=v=>window.BO_FORMAT?.dateTime?window.BO_FORMAT.dateTime(v):(v?String(v).replace('T',' ').slice(0,19):'-');
  /* Date cell = DD/MM/YYYY with the time on hover (tip installed once by member-deposit.js /
     member-withdraw.js, both loaded in the All workspace) - same cell as the Deposit/Withdraw views. */
  function dtCell(v){
    const full=date(v);
    if(!full||full==='-') return '-';
    const m=String(full).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s+(.+)$/);
    if(!m) return `<span class="bo-tx-datetime">${esc(full)}</span>`;
    const tm=String(m[4]).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    const time=tm?`${String(tm[1]).padStart(2,'0')}:${tm[2]}:${tm[3]||'00'}`:String(m[4]).trim().slice(0,8);
    const day=`${String(m[3]).padStart(2,'0')}/${String(m[2]).padStart(2,'0')}/${m[1]}`;
    return `<span class="bo-tx-datetime" tabindex="0" data-tip="${esc(time)}">${esc(day)}</span>`;
  }
  const endpoint=k=>API_CONFIG.BASE_URL+API_CONFIG.ENDPOINTS[k];
  async function api(url){
    const res=await fetch(url,{headers:{...BO_AUTH.authHeader()}});
    const json=await res.json().catch(()=>({}));
    if(!res.ok||json.status==='error')throw new Error(json.message||'Request failed');
    return json;
  }
  function controls(){
    return {
      from:$(id('From'))?.value||'',to:$(id('To'))?.value||'',
      keyword:$(id('Keyword'))?.value.trim()||'',status:(()=>{const v=$(id('Status'))?.value||'';return v==='ALL'?'':v;})(),
      size:$(id('Size'))?.value||'-'
    };
  }
  /* Show entries = "-" means FIT: as many rows as the table area holds on THIS screen, so the
     table never needs a scrollbar. Same rule the Deposit / Withdraw modules use: floor(available
     height / row height), measured from a real row, never a row that would overflow. */
  let autoLocked=null,settleStreak=0,settleAt=0;
  const isAuto=v=>{const s=String(v==null?'-':v).trim();return s===''||s==='-'||/^auto$/i.test(s);};
  const scrollEl=()=>document.querySelector('.bo-tx-table-body');
  function fitFor(rowH){
    const sc=scrollEl();
    if(!sc)return 12;
    return Math.max(5,Math.min(200,Math.floor(Math.floor(sc.clientHeight)/Math.max(38,rowH))||12));
  }
  function sampleRowH(){
    const td=scrollEl()?.querySelector('tbody tr:not(.bo-table-fill) td');
    return td?Math.ceil(td.getBoundingClientRect().height):44;
  }
  function pageSize(){
    const raw=controls().size;
    if(isAuto(raw)){if(autoLocked==null)autoLocked=fitFor(sampleRowH());return autoLocked;}
    const n=Number(raw);
    return Number.isFinite(n)&&n>0?n:(String(raw).toLowerCase()==='all'?10000:20);
  }
  /* The first measurement may come from the "Loading..." row, whose height is not a data row's.
     After the rows are painted, re-fit from a real row; at most twice in a row so rows of uneven
     height cannot make the size flip-flop. */
  function settleAutoFit(){
    if(!isAuto(controls().size))return;
    const body=$(id('Body'));
    const trs=body?[...body.querySelectorAll('tr')].filter(r=>r.querySelectorAll('td').length>1):[];
    if(!trs.length)return;
    /* Row heights are fractional on scaled displays (46.4 / 46.8 at 125%): average them and round
       UP, and never keep a page that still overflows - one row fewer is the safe direction. */
    const avg=trs.reduce((s,r)=>s+r.getBoundingClientRect().height,0)/trs.length;
    let want=fitFor(Math.ceil(avg));
    const sc=scrollEl();
    if(sc&&sc.scrollHeight>sc.clientHeight+1)want=Math.max(5,Math.min(want,trs.length-1));
    if(want===autoLocked)return;
    const now=Date.now();
    settleStreak=now-settleAt<2000?settleStreak+1:1;
    settleAt=now;
    if(settleStreak>2)return;
    autoLocked=want;state.page=1;
    reload();
  }
  function publishPagerMeta(pagination){
    const card=document.querySelector('.table-card');
    if(!card)return;
    const total=Number(pagination?.totalElements);
    if(Number.isFinite(total)&&total>=0)card.dataset.boTotal=String(total);else delete card.dataset.boTotal;
    card.dataset.boPageSize=String(pageSize());
    card.dataset.boPage=String(state.page);
  }
  function pageButtons(){
    const out=[];const add=n=>{if(n>=1&&n<=state.totalPages&&!out.includes(n))out.push(n);};
    add(1);for(let n=state.page-2;n<=state.page+2;n++)add(n);add(state.totalPages);
    out.sort((a,b)=>a-b);
    let html='',prev=0;
    out.forEach(n=>{if(prev&&n-prev>1)html+='<span class="smart-page-ellipsis">…</span>';html+=`<button type="button" class="smart-page${n===state.page?' active':''}" data-tab-page="${n}"${n===state.page?' aria-current="page"':''}>${n}</button>`;prev=n;});
    return html;
  }
  function installCleanListeners(){
    // IMPORTANT: never clone/replace the real filter controls here.
    // bo-ui-standard/custom select keeps a live reference to the original
    // <select>. Replacing #depositStatus after a tab click left the visible
    // dropdown bound to the detached old select while this switcher read the
    // new clone (still PENDING). That is why Status=All worked before touching
    // a transaction tab, but snapped back to Pending after any tab click.
    //
    // Keep every existing DOM control intact and use capture-phase guards to
    // stop the page-specific Deposit handler only while All/Withdraw owns the
    // shared table.
    const bindOnce=(el,key,event,handler,opts)=>{
      if(!el||el.dataset[key]==='1')return;
      el.dataset[key]='1';
      el.addEventListener(event,handler,opts);
    };

    [id('From'),id('To')].forEach(controlId=>{
      bindOnce($(controlId),'boTxDateGuard','change',e=>{
        if(state.type==='deposit')return;
        e.stopImmediatePropagation();
        state.page=1;
        reload();
      },true);
    });

    bindOnce($(id('Status')),'boTxStatusGuard','change',e=>{
      if(state.type==='deposit')return;
      e.stopImmediatePropagation();
      state.page=1;
      reload();
    },true);

    bindOnce($(id('Size')),'boTxSizeGuard','change',e=>{
      if(state.type==='deposit')return;
      e.stopImmediatePropagation();
      state.page=1;
      reload();
    },true);

    let timer=0;
    bindOnce($(id('Keyword')),'boTxKeywordKeyGuard','keydown',e=>{
      if(state.type==='deposit')return;
      if(e.key==='Enter'){
        e.preventDefault();e.stopImmediatePropagation();clearTimeout(timer);
        state.page=1;reload();
      }
    },true);
    bindOnce($(id('Keyword')),'boTxKeywordInputGuard','input',e=>{
      if(state.type==='deposit')return;
      e.stopImmediatePropagation();clearTimeout(timer);
      timer=setTimeout(()=>{state.page=1;reload();},350);
    },true);

    bindOnce($(id('PrevBtn')),'boTxPrevGuard','click',e=>{
      if(state.type==='deposit')return;
      e.preventDefault();e.stopImmediatePropagation();
      if(state.page>1){state.page--;reload();}
    },true);
    bindOnce($(id('NextBtn')),'boTxNextGuard','click',e=>{
      if(state.type==='deposit')return;
      e.preventDefault();e.stopImmediatePropagation();
      if(state.page<state.totalPages){state.page++;reload();}
    },true);
    bindOnce($(id('Pager')),'boTxPagerGuard','click',e=>{
      if(state.type==='deposit')return;
      const b=e.target.closest('[data-tab-page]');
      if(!b)return;
      e.preventDefault();e.stopImmediatePropagation();
      state.page=Number(b.dataset.tabPage);reload();
    },true);
  }
  function setTableShape(){
    const withdraw=state.type==='withdraw';
    const withRemark=withdraw||state.type==='all';
    const cols=withRemark
      ? '<col class="bo-tx-col-date"/><col class="bo-tx-col-member"/><col class="bo-tx-col-amount"/><col class="bo-tx-col-bank"/><col class="bo-tx-col-ref"/><col class="bo-tx-col-remark"/><col class="bo-tx-col-status"/><col class="bo-tx-col-processed"/><col class="bo-tx-col-action"/>'
      : '<col class="bo-tx-col-date"/><col class="bo-tx-col-member"/><col class="bo-tx-col-amount"/><col class="bo-tx-col-method"/><col class="bo-tx-col-ref"/><col class="bo-tx-col-status"/><col class="bo-tx-col-processed"/><col class="bo-tx-col-action"/>';
    document.querySelectorAll('.bo-tx-head-table colgroup,.bo-tx-body-table colgroup').forEach(c=>c.innerHTML=cols);
    const head=document.querySelector('.bo-tx-head-table thead');
    if(head)head.innerHTML=withRemark
      ? '<tr><th>Date</th><th>Member</th><th>Amount</th><th>Bank</th><th>Reference</th><th>Remark</th><th>Status</th><th>Processed</th><th>Action</th></tr>'
      : '<tr><th>Date</th><th>Member</th><th>Amount</th><th>Bank</th><th>Reference</th><th>Status</th><th>Processed</th><th>Action</th></tr>';
    const body=$(id('Body'));if(body)body.innerHTML=`<tr><td colspan="${withRemark?9:8}">Loading...</td></tr>`;
  }
  function render(rows,pagination){
    const withdraw=state.type==='withdraw',withRemark=withdraw||state.type==='all',body=$(id('Body'));
    if(!body)return;
    state.rows=rows;state.totalPages=Math.max(1,Number(pagination?.totalPages)||1);
    if(!rows.length){body.innerHTML=`<tr><td colspan="${withRemark?9:8}">No ${state.type==='all'?'transaction':withdraw?'withdraw':'deposit'} request found.</td></tr>`;}
    else body.innerHTML=rows.map(r=>{
      const status=String(r.status||'-').toUpperCase(),pending=status==='PENDING';
      const actions=pending
        ? `<div class="bo-tx-seg" role="group"><button type="button" class="bo-tx-seg-btn is-approve" data-tab-approve="${esc(r.id)}" data-bo-ui-skip title="Approve"><i class="bi bi-check-lg" aria-hidden="true"></i><span>Approve</span></button><button type="button" class="bo-tx-seg-btn is-reject" data-tab-reject="${esc(r.id)}" data-bo-ui-skip title="Reject"><i class="bi bi-x-lg" aria-hidden="true"></i><span>Reject</span></button></div>`
        : '-';
      const common=`<td>${dtCell(r.createdAt||r.created_at)}</td><td>${esc(r.username||'-')}</td><td>${money(r.amount)}</td>`;
      const bank=withdraw?(r.bankName||'-'):(r.bankName||r.paymentMethodDisplayName||r.paymentMethodBankName||r.paymentMethod||'-');
      const cells=withRemark
        ? `${common}<td><b>${esc(bank)}</b></td><td>${esc(r.referenceNo||'-')}</td><td>${esc(r.remark||'-')}</td>`
        : `${common}<td><b>${esc(bank)}</b></td><td>${esc(r.referenceNo||'-')}</td>`;
      return `<tr>${cells}<td><span class="status-pill ${status==='APPROVED'?'active':status==='REJECTED'?'off':''}">${esc(r.status||'-')}</span></td><td>${dtCell(r.processedAt)}</td><td>${actions}</td></tr>`;
    }).join('');
    $(id('Pager')).innerHTML=pageButtons();
    $(id('PrevBtn')).disabled=state.page<=1;$(id('NextBtn')).disabled=state.page>=state.totalPages;
    publishPagerMeta(pagination);
  }
  async function refreshTabCounts(){
    const generation=++countGeneration;
    // Keep the three tab totals independent from whichever table currently owns
    // the shared controls.  After a tab switch the Deposit page listeners are
    // intentionally suppressed for All/Withdraw, so its old counter refresher
    // no longer runs.  Query both list endpoints directly using the current
    // date/status filters and update only the existing count spans.
    const c=controls();
    const params=new URLSearchParams({page:'1',size:'1'});
    if(c.status)params.set('status',c.status);
    if(c.from)params.set('dateFrom',c.from);
    if(c.to)params.set('dateTo',c.to);
    if(c.keyword)params.set('keyword',c.keyword);
    const count=async key=>{
      const json=await api(endpoint(key)+'?'+params);
      const data=json.data||{};
      const pg=json.pagination||data.pagination||data||{};
      const n=Number(pg.totalElements);
      if(Number.isFinite(n))return Math.max(0,n);
      const rows=Array.isArray(data)?data:(data.content||data.items||data.list||json.content||[]);
      return Array.isArray(rows)?rows.length:0;
    };
    try{
      const [depositTotal,withdrawTotal]=await Promise.all([
        count('MEMBER_DEPOSIT_LIST'),count('MEMBER_WITHDRAW_LIST')
      ]);
      if(generation!==countGeneration)return;
      const set=(elId,value)=>{const el=$(elId);if(el)el.textContent=String(value);};
      set('boTxCountDeposit',depositTotal);
      set('boTxCountWithdraw',withdrawTotal);
      set('boTxCountAll',depositTotal+withdrawTotal);
    }catch(_e){
      // A count failure must never break the transaction table itself.
    }
  }
  async function reload(){
    const generation=++reloadGeneration;
    const c=controls(),requestedSize=pageSize();
    const params=new URLSearchParams({page:String(state.type==='all'?1:state.page),size:String(state.type==='all'?10000:requestedSize)});
    if(c.keyword)params.set('keyword',c.keyword);if(c.status)params.set('status',c.status);
    if(c.from)params.set('dateFrom',c.from);if(c.to)params.set('dateTo',c.to);
    const body=$(id('Body'));if(body)body.innerHTML=`<tr><td colspan="${state.type==='withdraw'||state.type==='all'?9:8}">Loading...</td></tr>`;
    try{
      const keys=state.type==='all'?['MEMBER_DEPOSIT_LIST','MEMBER_WITHDRAW_LIST']:[state.type==='withdraw'?'MEMBER_WITHDRAW_LIST':'MEMBER_DEPOSIT_LIST'];
      const responses=await Promise.all(keys.map(key=>api(endpoint(key)+'?'+params).then(json=>({json,key}))));
      if(generation!==reloadGeneration)return;
      let rows=responses.flatMap(({json,key})=>{
        const data=json.data||{};
        const values=Array.isArray(data)?data:(data.content||data.items||data.list||json.content||[]);
        return values.map(row=>({...row,__transactionType:key==='MEMBER_WITHDRAW_LIST'?'withdraw':'deposit'}));
      });

      // Defensive client-side filter for the combined All tab. The list API has
      // occasionally returned rows outside the requested date/status window when
      // All is entered through normal tab navigation, even though the count request
      // for the same controls is already correct. A hard refresh then looks correct,
      // which made the table and tab totals appear to randomly disagree.
      //
      // Keep the server filters (they are still required for efficiency), but never
      // render a row that does not match the exact control snapshot used for this
      // request. This also makes date/status/search deterministic if a stale/cached
      // list response is ever received.
      if(state.type==='all'){
        const needle=String(c.keyword||'').trim().toLowerCase();
        const wantedStatus=String(c.status||'').trim().toUpperCase();
        rows=rows.filter(row=>{
          const created=String(row.createdAt||row.created_at||'');
          const day=created.length>=10?created.slice(0,10):'';
          if(c.from&&day&&day<c.from)return false;
          if(c.to&&day&&day>c.to)return false;
          if(wantedStatus&&String(row.status||'').toUpperCase()!==wantedStatus)return false;
          if(needle){
            const hay=[row.username,row.mobile,row.phone,row.bankName,row.paymentMethodDisplayName,row.paymentMethodBankName,row.paymentMethod,row.referenceNo,row.remark]
              .map(v=>String(v==null?'':v).toLowerCase()).join(' ');
            if(!hay.includes(needle))return false;
          }
          return true;
        });
      }
      rows.sort((a,b)=>String(b.createdAt||b.created_at||'').localeCompare(String(a.createdAt||a.created_at||'')));
      let pagination=responses[0]?.pagination||responses[0]?.data?.pagination||responses[0]?.data||{};
      if(state.type==='all'){
        const total=rows.length,totalPages=Math.max(1,Math.ceil(total/requestedSize)),start=(state.page-1)*requestedSize;
        rows=rows.slice(start,start+requestedSize);
        pagination={totalElements:total,totalPages,page:state.page,size:requestedSize};
      }
      render(rows,pagination);
      settleAutoFit();
      refreshTabCounts();
    }catch(e){if(generation!==reloadGeneration)return;if(body)body.innerHTML=`<tr><td colspan="${state.type==='withdraw'||state.type==='all'?9:8}" class="text-danger">${esc(e.message)}</td></tr>`;}
  }
  function switchTab(type){
    if(type===state.type)return;
    const current=controls();
    state.type=type;state.page=1;
    history.replaceState(null,'',`member-deposit.html?tab=${type}`);
    document.querySelectorAll('.bo-tx-tab[data-bo-tx-type]').forEach(a=>{
      const active=a.dataset.boTxType===type;a.classList.toggle('is-active',active);
      if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
    });
    setTableShape();installCleanListeners();
    showBankSummary();
    const from=$(id('From')),to=$(id('To')),keyword=$(id('Keyword')),status=$(id('Status'));
    if(from)from.value=current.from;if(to)to.value=current.to;if(keyword)keyword.value=current.keyword;
    if(status)status.value=current.status||'ALL';
    reload();
  }
  document.addEventListener('click',async e=>{
    if(!ownsAll())return;
    const approve=e.target.closest?.('[data-tab-approve]');
    const reject=e.target.closest?.('[data-tab-reject]');
    const btn=approve||reject;
    if(btn){
      e.preventDefault();e.stopImmediatePropagation();
      const actionType=approve?'approve':'reject';
      const rowId=approve?approve.dataset.tabApprove:reject.dataset.tabReject;
      const row=state.rows.find(r=>String(r.id)===String(rowId));
      if(!row)return;
      const fn=row.__transactionType==='withdraw'?window.BO_MEMBER_WITHDRAW_ACTION:window.BO_MEMBER_DEPOSIT_ACTION;
      if(typeof fn!=='function'){
        window.BO_DIALOG?.alert?.('Transaction action is still loading. Please try again.',{title:'Please Try Again'});
        return;
      }
      await fn(rowId,actionType,row);
      state.page=1;
      await reload();
      return;
    }
    const tab=e.target.closest?.('.bo-tx-tab[data-bo-tx-type]');
    if(!tab)return;
    const type=tab.dataset.boTxType;
    if(type==='all'){
      e.preventDefault();
      if(state.type!=='all')switchTab('all');
    }
    // Deposit and Withdraw deliberately use their normal href. This prevents
    // stale listeners / late requests from one tab overwriting another tab.
  },true);
  async function waitForDateRangeReady(){
    // Dashboard pinned pages run inside an iframe. On an iframe tab navigation the
    // dynamically appended transaction script can execute while bo-date-range is
    // still building the hidden From/To controls. The visible picker may already
    // say "Today" while the hidden values are still blank for a few frames. An All
    // request made in that gap is unfiltered and returns historical rows.
    //
    // Do not guess a date here: wait for the shared date-range component to finish
    // so the table, counters and right-side filters all use the exact same values.
    const from=$(id('From')),to=$(id('To'));
    if(!from||!to)return;
    const allowEmpty=from.dataset.rangeAllowEmpty==='1';
    if(allowEmpty)return;
    const started=Date.now();
    while((!from.value||!to.value) && Date.now()-started<1500){
      await new Promise(resolve=>requestAnimationFrame(()=>resolve()));
    }
    // This page's default range is Today. If a browser history/BFCache restore
    // brings the document back before bo-date-range has re-synchronised the
    // hidden inputs, never allow an unfiltered All request to escape.
    if(!from.value||!to.value){
      const now=new Date();
      const pad=n=>String(n).padStart(2,'0');
      const today=`${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
      if(!from.value)from.value=today;
      if(!to.value)to.value=today;
    }
  }
  async function init(){
    if(state.type!=='all')return;
    /* Re-entry: the dispatcher asks this copy to take the fresh frame instead of loading a second
       one, and the All view may have been left and entered again in the same document. */
    if(!ownsAll())return;
    setTableShape();
    installCleanListeners();
    showBankSummary();
    await waitForDateRangeReady();
    reload();
  }
  // A normal tab click can restore member-deposit.html from the browser's
  // back/forward cache. In that case the old table DOM is restored too, while
  // the header/tab counters may already refresh to the current filters. That
  // produced e.g. All (1) with old Aug/Sep rows until Ctrl+F5. Always rebuild
  // the All table from the current controls after a BFCache restore.
  let realtimeAllWithdrawSignature='';
  let realtimeAllTimer=0;
  document.addEventListener('bo:operation-counts',e=>{
    if(!ownsAll())return;
    if(state.type!=='all')return;
    const detail=e?.detail||{};
    const ids=Array.isArray(detail.withdrawIds)?detail.withdrawIds.map(String).sort():[];
    const signature=String(Number(detail.withdraw||0)||0)+'|'+ids.join(',');
    if(signature===realtimeAllWithdrawSignature)return;
    realtimeAllWithdrawSignature=signature;
    clearTimeout(realtimeAllTimer);
    realtimeAllTimer=setTimeout(()=>{state.page=1;reload();},120);
  });
  window.addEventListener('pagehide',()=>{clearTimeout(realtimeAllTimer);reloadGeneration++;countGeneration++;});
  window.addEventListener('pageshow',async e=>{
    if(!e.persisted||!ownsAll()||state.type!=='all')return;
    await waitForDateRangeReady();
    state.page=1;
    reload();
  });
  /* A different window height means a different number of rows fits: re-fit when Show entries is "-". */
  let fitResizeTimer=0;
  window.addEventListener('resize',()=>{
    clearTimeout(fitResizeTimer);
    fitResizeTimer=setTimeout(()=>{
      if(!ownsAll()||!isAuto(controls().size))return;
      const before=autoLocked;
      autoLocked=null;
      if(pageSize()!==before){state.page=1;settleStreak=0;reload();}
    },200);
  });
  window.BO_MEMBER_TX_ALL_PAGE={reinit:init};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
  /* Keep the shared bank summary visible on All without activating bank filtering. */
  function showBankSummary(){
    const host=document.getElementById('depositBankCards');
    if(!host)return;
    host.hidden=false;
    host.style.pointerEvents='none';
    const refresh=window.BO_MEMBER_DEPOSIT_PAGE?.renderBankSummary;
    if(typeof refresh==='function')refresh();
  }
  document.addEventListener('bo:deposit-module-ready',()=>{
    if(ownsAll())showBankSummary();
  });
})();
