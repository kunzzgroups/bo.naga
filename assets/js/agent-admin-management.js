(function(){'use strict';
const $=id=>document.getElementById(id), esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])), money=v=>Number(v||0).toLocaleString('en-MY',{minimumFractionDigits:2,maximumFractionDigits:2}), whole=v=>Number(v||0).toLocaleString('en-US');
const API=window.API_CONFIG?.BASE_URL||'';
function apiUrl(path){
  const base=String(API||'').replace(/\/+$/,'');
  let p=String(path||'');
  // API_CONFIG.BASE_URL already ends with /api in BO. Older Agent Management
  // calls were also prefixed with /api, producing /api/api/... and a 404.
  if(/\/api$/i.test(base) && /^\/api\//i.test(p)) p=p.replace(/^\/api/i,'');
  if(p && !p.startsWith('/')) p='/'+p;
  return base+p;
}
async function req(path,opt={}){const r=await fetch(apiUrl(path),{...opt,headers:{...(opt.headers||{}),...BO_AUTH.authHeader(),...(opt.body?{'Content-Type':'application/json'}:{})}}),j=await r.json().catch(()=>({}));if(!r.ok||j.status==='error')throw Error(j.message||'Request failed');return j.data;}
function d(v){
  const s=String(v||'').trim();
  if(/^\d{2}\/\d{2}\/\d{4}/.test(s)){const [day,month,year]=s.slice(0,10).split('/');return year+'-'+month+'-'+day}
  return s.slice(0,10)
}
function dt(v){return String(v||'').replace('T',' ').slice(0,19)||'-'}
function range(from,to){return [$(from)?.value||'',$(to)?.value||''];}
function inRange(v,from,to){const x=d(v);return(!from||x>=from)&&(!to||x<=to)}
function metric(icon,label,value,small){return `<div class="metric agent-admin-metric"><div class="bo-summary-icon"><i class="bi ${icon}"></i></div><span>${esc(label)}</span><strong>${esc(value)}</strong>${small?`<div class="bo-summary-note">${esc(small)}</div>`:''}</div>`}
function status(s){s=String(s||'').toUpperCase();const active=['ACTIVE','APPROVED','PAID'].includes(s);return `<span class="status-pill agent-status-pill ${active?'active':(s==='SUSPENDED'||s==='REJECTED'?'off':'')}">${esc(s||'-')}</span>`}
function moneyCell(v){const n=Number(v||0);return `<span class="${n<0?'money-negative':'money-positive'}">RM ${money(n)}</span>`}
const AGENT_ADMIN_AUTO_SIZE={};
const AGENT_ADMIN_AUTOFIT_BUSY={};
function isAutoPageSize(raw){const v=String(raw??'-').trim();return v===''||v==='-'||/^auto$/i.test(v);}
function syncAutofitAttr(bodyId,selectId){
  const body=$(bodyId);
  const wrap=body?.closest('.table-wrap');
  const auto=isAutoPageSize($(selectId)?.value);
  wrap?.toggleAttribute('data-bo-autofit',!!auto);
  if(!auto){
    const table=body?.closest('table');
    if(table){table.classList.remove('bo-tx-evenfill');table.style.height='';}
    if(body)[...body.querySelectorAll('tr')].forEach(tr=>{tr.style.height='';tr.querySelectorAll('td').forEach(td=>{td.style.height=''});});
  }
}
function measureAutoPageSize(bodyId){
  const body=$(bodyId);
  const wrap=body?.closest('.table-wrap');
  if(!wrap) return 10;
  const table=wrap.querySelector('table');
  const head=table?.querySelector('thead');
  const headH=head?Math.ceil(head.getBoundingClientRect().height):44;
  const avail=Math.max(0,Math.floor(wrap.clientHeight)-headH);
  const sampleRows=[...wrap.querySelectorAll('tbody tr')].filter(tr=>!tr.querySelector('.table-empty'));
  const sample=sampleRows[0];
  const rowH=sample?Math.max(38,Math.round(sample.getBoundingClientRect().height)):48;
  /* Floor only — never add a row that overflow:hidden would clip (VIP Log recipe). The floor is 1, not 5: with a 5-row
     floor a 162px box (tablet landscape, filters stacked) was handed five 60px rows and showed one and a half. */
  return Math.max(1,Math.min(200,Math.floor(avail/rowH)||10));
}
function autoFitPageSize(bodyId){
  if(AGENT_ADMIN_AUTO_SIZE[bodyId]!=null) return AGENT_ADMIN_AUTO_SIZE[bodyId];
  AGENT_ADMIN_AUTO_SIZE[bodyId]=measureAutoPageSize(bodyId);
  return AGENT_ADMIN_AUTO_SIZE[bodyId];
}
function clearLockedAutoSize(bodyId){
  delete AGENT_ADMIN_AUTO_SIZE[bodyId];
  delete AGENT_ADMIN_AUTOFIT_BUSY[bodyId];
  delete $(bodyId)?.dataset.boAutofitSettled;
}
function pageSizeOf(selectId,bodyId){
  const raw=$(selectId)?.value||'-';
  if(/^all$/i.test(raw))return Infinity;
  if(isAutoPageSize(raw))return autoFitPageSize(bodyId);
  const n=Number(raw);
  return Number.isFinite(n)&&n>0?n:autoFitPageSize(bodyId);
}
/* Show "-" = autofit: grow/shrink until rows exactly fill the wrap with no
   scrollbar (VIP EXP Log / Member Management recipe). data-bo-autofit on the
   wrap forces overflow-y:hidden so a 1px rounding seam never paints a bar. */
function evenFillTableRows(bodyId,selectId,render){
  const body=$(bodyId);
  if(!body) return;
  const wrap=body.closest('.table-wrap');
  const table=body.closest('table');
  if(!wrap||!table) return;
  syncAutofitAttr(bodyId,selectId);
  table.classList.remove('bo-tx-evenfill');
  table.style.height='';
  [...body.querySelectorAll('tr')].forEach(tr=>{
    tr.style.height='';
    tr.querySelectorAll('td').forEach(td=>{td.style.height=''});
  });
  if(!isAutoPageSize($(selectId)?.value)) return;
  if(AGENT_ADMIN_AUTOFIT_BUSY[bodyId]) return;
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(!isAutoPageSize($(selectId)?.value)) return;
    const rows=[...body.querySelectorAll('tr')].filter(tr=>!tr.querySelector('.table-empty'));
    if(!rows.length) return;
    void wrap.offsetHeight;
    const head=table.querySelector('thead');
    const headH=head?Math.ceil(head.getBoundingClientRect().height):0;
    const avail=Math.max(0,Math.floor(wrap.clientHeight)-headH);
    const natural=rows.reduce((sum,tr)=>sum+Math.ceil(tr.getBoundingClientRect().height),0);
    const rowH=Math.max(38,Math.round(natural/rows.length)||48);
    const overflow=wrap.scrollHeight>wrap.clientHeight+1||natural>avail+1;
    let target=Math.max(1,Math.min(200,Math.floor(avail/rowH)||rows.length));
    if(overflow) target=Math.max(1,Math.min(target,rows.length-1));
    if(target!==rows.length&&render&&!body.dataset.boAutofitSettled){
      AGENT_ADMIN_AUTO_SIZE[bodyId]=target;
      AGENT_ADMIN_AUTOFIT_BUSY[bodyId]=true;
      Promise.resolve(render(true)).finally(()=>{
        AGENT_ADMIN_AUTOFIT_BUSY[bodyId]=false;
        requestAnimationFrame(()=>{
          if(wrap.scrollHeight>wrap.clientHeight+1&&AGENT_ADMIN_AUTO_SIZE[bodyId]>1){
            AGENT_ADMIN_AUTO_SIZE[bodyId]=Math.max(1,AGENT_ADMIN_AUTO_SIZE[bodyId]-1);
            AGENT_ADMIN_AUTOFIT_BUSY[bodyId]=true;
            Promise.resolve(render(true)).finally(()=>{AGENT_ADMIN_AUTOFIT_BUSY[bodyId]=false;evenFillTableRows(bodyId,selectId,render);});
            return;
          }
          body.dataset.boAutofitSettled='1';
          evenFillTableRows(bodyId,selectId,render);
        });
      });
      return;
    }
    if(overflow&&AGENT_ADMIN_AUTO_SIZE[bodyId]>1&&render&&!body.dataset.boAutofitSettled){
      AGENT_ADMIN_AUTO_SIZE[bodyId]=Math.max(1,(AGENT_ADMIN_AUTO_SIZE[bodyId]||rows.length)-1);
      AGENT_ADMIN_AUTOFIT_BUSY[bodyId]=true;
      Promise.resolve(render(true)).finally(()=>{AGENT_ADMIN_AUTOFIT_BUSY[bodyId]=false;evenFillTableRows(bodyId,selectId,render);});
      return;
    }
    body.dataset.boAutofitSettled='1';
    const gap=avail-natural;
    if(gap<2||gap>=rowH) return;
    const base=Math.floor(avail/rows.length);
    let rem=avail-(base*rows.length);
    if(base<=0) return;
    rows.forEach(tr=>{
      const h=base+(rem>0?1:0);
      if(rem>0)rem-=1;
      tr.style.height=h+'px';
      tr.querySelectorAll('td').forEach(td=>{td.style.height=h+'px'});
    });
    table.classList.add('bo-tx-evenfill');
    table.style.height=(avail+headH)+'px';
    if(wrap.scrollHeight>wrap.clientHeight){
      const over=wrap.scrollHeight-wrap.clientHeight;
      const shrink=Math.ceil(over/rows.length)||1;
      rows.forEach(tr=>{
        const h=Math.max(rowH,(parseFloat(tr.style.height)||base)-shrink);
        tr.style.height=h+'px';
        tr.querySelectorAll('td').forEach(td=>{td.style.height=h+'px'});
      });
      table.style.height=Math.max(0,avail+headH-over)+'px';
    }
  }));
}
function bindAutoFitPageSize(selectId,bodyId,render){
  syncAutofitAttr(bodyId,selectId);
  $(selectId)?.addEventListener('change',()=>syncAutofitAttr(bodyId,selectId));
  let resizeTimer=0;
  window.addEventListener('resize',()=>{
    if(!isAutoPageSize($(selectId)?.value)) return;
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(()=>{
      const prev=AGENT_ADMIN_AUTO_SIZE[bodyId];
      clearLockedAutoSize(bodyId);
      const next=autoFitPageSize(bodyId);
      if(next!==prev) render(true);
      else evenFillTableRows(bodyId,selectId,render);
    },180);
  });
}
function pageButtons(current,total,dataAttr,label){
  total=Math.max(1,Number(total)||1); current=Math.max(1,Math.min(Number(current)||1,total));
  const pages=[]; const add=n=>{if(n>=1&&n<=total&&!pages.includes(n))pages.push(n);};
  add(1); for(let n=current-2;n<=current+2;n++) add(n); add(total); pages.sort((a,b)=>a-b);
  let html=`<div class="smart-pagination" role="navigation" aria-label="${esc(label||'Table')} pagination">`;
  html+=`<button type="button" class="smart-page first" data-${dataAttr}="1" ${current<=1?'disabled':''} title="First page"><i class="bi bi-chevron-bar-left"></i></button>`;
  html+=`<button type="button" class="smart-page prev" data-${dataAttr}="${Math.max(1,current-1)}" ${current<=1?'disabled':''} title="Previous page"><i class="bi bi-chevron-left"></i></button>`;
  let prev=0; pages.forEach(n=>{if(prev&&n-prev>1)html+='<span class="smart-page-ellipsis">…</span>'; html+=`<button type="button" class="smart-page ${n===current?'active':''}" data-${dataAttr}="${n}" ${n===current?'aria-current="page"':''}>${n}</button>`; prev=n;});
  html+=`<button type="button" class="smart-page next" data-${dataAttr}="${Math.min(total,current+1)}" ${current>=total?'disabled':''} title="Next page"><i class="bi bi-chevron-right"></i></button>`;
  html+=`<button type="button" class="smart-page last" data-${dataAttr}="${total}" ${current>=total?'disabled':''} title="Last page"><i class="bi bi-chevron-bar-right"></i></button></div>`;
  return html;
}
function currentRoutePage(){return location.pathname.split('/').pop()||''}
async function loadAgents(){return await req('/api/admin/brand-agent/list')||[]}

function stabilizeAgentAdminDropdowns(){
  const closeCard=card=>{
    if(!card)return;
    card.classList.remove('agent-admin-select-open');
    card.style.removeProperty('--agent-admin-menu-space');
  };
  const openWrap=wrap=>{
    if(window.innerWidth<=1100||!wrap)return;
    const card=wrap.closest('.filter-card');
    if(!card)return;
    document.querySelectorAll('.filter-card.agent-admin-select-open').forEach(x=>{if(x!==card)closeCard(x)});
    requestAnimationFrame(()=>{
      const menu=wrap.querySelector('.rounded-select-menu');
      const menuHeight=Math.max(96,Math.min(260,menu?.scrollHeight||menu?.getBoundingClientRect?.().height||112));
      card.style.setProperty('--agent-admin-menu-space',(menuHeight+18)+'px');
      card.classList.add('agent-admin-select-open');
    });
  };

  // Reports.js converts native <select> controls to the approved rounded dropdown.
  // Bind both forms so async-created/rebuilt dropdowns behave exactly like Agent Performance.
  document.querySelectorAll('.filter-card select').forEach(sel=>{
    if(sel.dataset.agentAdminMenuBound==='1')return;
    sel.dataset.agentAdminMenuBound='1';
    const card=sel.closest('.filter-card');
    const openNative=()=>{if(window.innerWidth>1100){card?.style.setProperty('--agent-admin-menu-space','130px');card?.classList.add('agent-admin-select-open')}};
    const closeNative=()=>setTimeout(()=>closeCard(card),100);
    sel.addEventListener('mousedown',openNative);
    sel.addEventListener('keydown',e=>{if(['Enter',' ','ArrowDown','ArrowUp'].includes(e.key))openNative()});
    sel.addEventListener('change',closeNative);
    sel.addEventListener('blur',closeNative);
  });

  if(document.documentElement.dataset.agentAdminRoundedBound!=='1'){
    document.documentElement.dataset.agentAdminRoundedBound='1';
    document.addEventListener('click',e=>{
      const btn=e.target.closest('.filter-card .rounded-select-btn');
      if(btn){
        const wrap=btn.closest('.rounded-select-wrap');
        setTimeout(()=>{
          const menu=wrap?.querySelector('.rounded-select-menu');
          if(menu?.classList.contains('show'))openWrap(wrap);else closeCard(wrap?.closest('.filter-card'));
        },0);
        return;
      }
      if(e.target.closest('.filter-card .rounded-select-option')){
        const card=e.target.closest('.filter-card');
        setTimeout(()=>closeCard(card),0);
        return;
      }
      document.querySelectorAll('.filter-card.agent-admin-select-open').forEach(closeCard);
    });
    document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('.filter-card.agent-admin-select-open').forEach(closeCard)});
  }
}

function agentPageActive(runToken,page){return window.__boAgentAdminRunToken===runToken&&currentRoutePage()===page;}

async function agentsPage(runToken){
  let rows=await loadAgents();
  const isActive=()=>agentPageActive(runToken,'agent-management.html');
  if(!isActive())return;
  let currentPage=1;
  const render=(resetPage)=>{
    if(!isActive())return;
    if(resetPage)currentPage=1;
    const q=($('adminAgentSearch')?.value||'').toLowerCase(),st=$('adminAgentStatus')?.value||'', [from,to]=range('adminAgentFrom','adminAgentTo');
    const base=rows.filter(a=>(!q||[a.code,a.name,a.loginUsername].some(v=>String(v||'').toLowerCase().includes(q)))&&inRange(a.createdAt,from,to));
    const activeCount=base.filter(a=>Number(a.status)===1).length;
    const suspendedCount=base.filter(a=>Number(a.status)!==1).length;
    document.querySelector('[data-agent-status-count="1"]')?.replaceChildren(document.createTextNode(`(${activeCount})`));
    document.querySelector('[data-agent-status-count="0"]')?.replaceChildren(document.createTextNode(`(${suspendedCount})`));
    document.querySelector('[data-agent-status-count="all"]')?.replaceChildren(document.createTextNode(`(${base.length})`));
    const all=base.filter(a=>!st||String(a.status)===st);
    /* Tiles read the RAW set (every agent, all time), never the keyword/date-range filtered `all`:
       the owner's rule is that the cards show everything and must not move when the date range or the
       "Show N entries" size changes - only the table follows those. The captions that promised a
       period say "All time" now. */
    const active=rows.filter(a=>Number(a.status)===1).length,pending=rows.reduce((n,a)=>n+(Number(a.pendingSettlement||0)>0?1:0),0),suspended=rows.filter(a=>Number(a.status)!==1).length;
    $('agentAdminMetrics').innerHTML=metric('bi-people','Total Agents',whole(rows.length),'All time')+metric('bi-person-check','Active Agents',whole(active),'Selected period')+metric('bi-hourglass-split','Pending Review',whole(pending),'Settlement pending')+metric('bi-person-x','Suspended',whole(suspended),'Current status');
    const total=all.length,size=pageSizeOf('adminAgentsPageSize','adminAgentsRows'),totalPages=Math.max(1,Math.ceil(total/(Number.isFinite(size)?size:Math.max(total,1))));
    if(currentPage>totalPages)currentPage=totalPages;
    const start=Number.isFinite(size)?(currentPage-1)*size:0;
    const pageRows=Number.isFinite(size)?all.slice(start,start+size):all;
    /* Owner's Option B (name cell: ID capsule then name, cream capsule C3): active / total players with a bar, a pending-settlement chip when one is
       owed. Active players come from activePlayerCount (what Agent Detail reads); the column used to repeat
       memberCount. Without that field the cell shows the total alone, never a made-up ratio. */
    const alMoney=v=>{const n=Number(v||0);return n?`<b class="${n<0?'money-negative':''}">${money(n)}</b>`:`<span class="al-zero">${money(0)}</span>`;};
    const alPlayers=a=>{const total=Number(a.memberCount||0),raw=a.activePlayerCount??a.activeMemberCount??a.activePlayers;if(raw==null||raw==='')return `<b>${whole(total)}</b> <span class="al-mute">players</span>`;const act=Number(raw||0),pct=total>0?Math.max(0,Math.min(100,act/total*100)):0;return `<div><b>${whole(act)}</b> <span class="al-mute">/ ${whole(total)} active</span></div><div class="al-track" aria-hidden="true"><span style="width:${pct.toFixed(1)}%"></span></div>`;};
    const alPending=v=>{const n=Number(v||0);return n>0?`<span class="al-pend"><i class="bi bi-hourglass-split" aria-hidden="true"></i>RM ${money(n)}</span>`:'<span class="al-zero">—</span>';};
    $('adminAgentsRows').innerHTML=pageRows.map(a=>`<tr><td class="agent-name-cell"><div class="al-who"><span class="al-id">${esc(a.code||('AGT'+a.id))}</span><span class="al-nm" title="${esc(a.name||'')}">${esc(a.name||'-')}</span></div></td><td class="al-players">${alPlayers(a)}</td><td class="nowrap al-r">${alMoney(a.totalBetMtd)}</td><td class="nowrap al-r al-com">${alMoney(a.commissionMtd)}</td><td class="nowrap">${alPending(a.pendingSettlement)}</td><td>${status(Number(a.status)===1?'Active':'Suspended')}</td><td class="nowrap">${esc(d(a.createdAt)||'-')}</td><td class="al-c"><a class="al-view-btn" data-bo-ui-skip title="View Details" href="agent-detail.html?id=${encodeURIComponent(a.id)}"><i class="bi bi-eye" aria-hidden="true"></i><span>View</span></a></td></tr>`).join('')||'<tr><td colspan="8" class="table-empty">No agents found.</td></tr>';
    const from2=total?start+1:0,to2=total?Math.min(start+pageRows.length,total):0;
    $('adminAgentsShowing').textContent=`Showing ${from2} to ${to2} of ${total} entries`;
    $('adminAgentsPager').innerHTML=pageButtons(currentPage,totalPages,'agent-page','Agent table');
    evenFillTableRows('adminAgentsRows','adminAgentsPageSize',render);
  };
  if(!isActive()||!$('adminAgentsPager'))return;
  $('adminAgentsPager').addEventListener('click',e=>{const b=e.target.closest('[data-agent-page]');if(!b||b.disabled)return;currentPage=Number(b.dataset.agentPage)||1;render(false);});
  $('adminAgentsPageSize')?.addEventListener('change',()=>{clearLockedAutoSize('adminAgentsRows');render(true);});
  bindAutoFitPageSize('adminAgentsPageSize','adminAgentsRows',render);
  ['adminAgentFrom','adminAgentTo','adminAgentStatus'].forEach(id=>$(id)?.addEventListener('change',()=>render(true)));
  $('adminAgentSearch')?.addEventListener('input',()=>render(true));
  document.querySelectorAll('[data-agent-status]').forEach(tab=>tab.addEventListener('click',()=>{
    const value=tab.dataset.agentStatus??'';
    const select=$('adminAgentStatus');
    if(select) {
      select.value=value;
      select.dispatchEvent(new Event('change',{bubbles:true}));
    }
    document.querySelectorAll('[data-agent-status]').forEach(x=>{
      const active=x===tab;
      x.classList.toggle('is-active',active);
      x.setAttribute('aria-pressed',String(active));
    });
  }));
  const agentStatusTrack=document.querySelector('.agent-status-tabs');
  if(agentStatusTrack&&window.BO_SEG_BOUNCE){
    window.BO_SEG_BOUNCE.mount(agentStatusTrack,{button:':scope > .bo-tx-tab',anim:'bounce'});
  }
  render(true);
}

async function commissionPage(runToken){
  const agents=await loadAgents();
  const isActive=()=>agentPageActive(runToken,'agent-commission-admin.html');
  if(!isActive())return;
  let currentPage=1;
  async function render(resetPage){
    if(!isActive())return;
    if(resetPage)currentPage=1;
    const q=($('agentCommissionSearch')?.value||'').toLowerCase(),[from,to]=range('agentCommissionFrom','agentCommissionTo');
    const list=agents.filter(a=>!q||[a.code,a.name].some(v=>String(v||'').toLowerCase().includes(q)));
    const startDate=from||new Date().toISOString().slice(0,10),endDate=to&&to>=startDate?to:startDate;
    const dates=[];let cursor=new Date(startDate+'T00:00:00Z'),lastDate=new Date(endDate+'T00:00:00Z');
    while(cursor<=lastDate&&dates.length<366){dates.push(cursor.toISOString().slice(0,10));cursor.setUTCDate(cursor.getUTCDate()+1);}
    const reports=await Promise.all(list.map(async a=>{
      const daily=await Promise.all(dates.map(day=>req('/api/admin/brand-agent/'+a.id+'/report?date='+encodeURIComponent(day)).catch(()=>({}))));
      const r=daily.reduce((sum,item)=>{
        ['totalTurnover','customerLoss','availableCommission'].forEach(key=>{sum[key]=(Number(sum[key])||0)+(Number(item?.[key])||0);});
        return sum;
      },{});
      return {a,r};
    }));
    if(!isActive())return;
    let totalBet=0,pl=0,com=0;
    reports.forEach(x=>{totalBet+=Number(x.r.totalTurnover||0);pl+=Number(x.r.customerLoss||0);com+=Number(x.r.availableCommission||0)});
    $('agentCommissionMetrics').innerHTML=metric('bi-cash-stack','Total Bet','RM '+money(totalBet),'Selected KPI cycles')+metric('bi-graph-up-arrow','Customer P/L','RM '+money(pl),'Loss + / Win -')+metric('bi-percent','Commission','RM '+money(com),'Available commission')+metric('bi-people','Agents',whole(reports.length),'Selected agents');
    const size=pageSizeOf('agentCommissionPageSize','agentCommissionRows'),total=reports.length,totalPages=Math.max(1,Math.ceil(total/(Number.isFinite(size)?size:Math.max(total,1))));
    if(currentPage>totalPages)currentPage=totalPages;
    const start=Number.isFinite(size)?(currentPage-1)*size:0;
    const pageReports=Number.isFinite(size)?reports.slice(start,start+size):reports;
    $('agentCommissionRows').innerHTML=pageReports.map(({a,r})=>
      '<tr><td><b>'+esc(a.code)+'</b><small class="d-block">'+esc(a.name)+'</small></td><td class="nowrap">'+whole(a.memberCount)+'</td><td class="nowrap">RM '+money(r.totalTurnover)+'</td><td class="nowrap '+(Number(r.customerLoss||0)>=0?'money-positive':'money-negative')+'">RM '+money(r.customerLoss)+'</td><td class="nowrap">'+money(a.commissionPercent)+'%</td><td class="nowrap">RM '+money(r.availableCommission)+'</td><td class="nowrap">RM '+money(a.walletBalance)+'</td></tr>'
    ).join('')||'<tr><td colspan="7" class="table-empty">No commission records.</td></tr>';
    const from2=total?start+1:0,to2=total?Math.min(start+pageReports.length,total):0;
    $('agentCommissionShowing').textContent='Showing '+from2+' to '+to2+' of '+total+' entries';
    $('agentCommissionPager').innerHTML=pageButtons(currentPage,totalPages,'commission-page','Commission table');
    evenFillTableRows('agentCommissionRows','agentCommissionPageSize',render);
  }
  $('agentCommissionSearch')?.addEventListener('input',()=>render(true));
  $('agentCommissionFrom')?.addEventListener('change',()=>render(true));
  $('agentCommissionTo')?.addEventListener('change',()=>render(true));
  $('agentCommissionPageSize')?.addEventListener('change',()=>{clearLockedAutoSize('agentCommissionRows');render(true);});
  $('agentCommissionPager')?.addEventListener('click',e=>{const b=e.target.closest('[data-commission-page]');if(!b||b.disabled)return;currentPage=Number(b.dataset.commissionPage)||1;render(false);});
  bindAutoFitPageSize('agentCommissionPageSize','agentCommissionRows',render);
  await render(true);
}
/* One row's action cell. The settlement queue has two steps and they used to live on two pages:
   PENDING -> Approve / Reject was the Agent Settlement tab, APPROVED -> Mark Paid was the
   Withdraw / Payout tab. That tab was deleted on the grounds that both screens read the same rows
   (they do - `settlementData()`), but only the rows were carried over, so the mark-paid step had no
   button on the screen that kept the table: an APPROVED row's Action cell rendered empty and the
   status could not leave APPROVED. Both steps are here now, and PAID / REJECTED are final.
   The paid step states itself in words (owner: "action显示paid"): it was a bare cash icon beside two
   other icons, so nothing on the row said which step it was. The Paid status tab is gone with it -
   a PAID row is final and reachable through `All`, so the queue no longer offers it as a filter. */
function settlementActionButtons(x){
  /* Owner's Option A: one labelled segment, the same family as the Edit | Delete pills. */
  const st=String(x.settlementStatus||'').toUpperCase();
  if(st==='PENDING')return `<span class="co-act-seg"><button type="button" class="co-act-btn is-approve" data-bo-ui-skip data-settle-approve="${x.id}"><i class="bi bi-check-lg" aria-hidden="true"></i>Approve</button><button type="button" class="co-act-btn is-reject" data-bo-ui-skip data-settle-reject="${x.id}"><i class="bi bi-x-lg" aria-hidden="true"></i>Reject</button></span>`;
  if(st==='APPROVED')return `<span class="co-act-seg"><button type="button" class="co-act-btn is-pay" data-bo-ui-skip data-settle-pay="${x.id}"><i class="bi bi-cash-stack" aria-hidden="true"></i>Mark Paid</button></span>`;
  return '';
}
/* Head of the cashout table (owner's Option A): Request / Period Result (RM) / Payout Details groups, Status and
   (Cashout only) Action spanning both rows. Rebuilt when Cashout <-> History switches in place. */
function cashoutHead(open){
  const cols=open?['8%','15%','10%','10%','10%','9%','11%','10%','9%','204px']:['9%','17%','11%','11%','11%','10%','12%','10%','9%'];
  return '<colgroup>'+cols.map(w=>'<col style="width:'+w+'">').join('')+'</colgroup><thead><tr class="co-grp"><th colspan="2">Request</th><th colspan="3">Period Result (RM)</th><th colspan="3">Payout Details</th><th rowspan="2" class="co-mid">Status</th>'+(open?'<th rowspan="2" class="co-mid co-c">Action</th>':'')+'</tr><tr class="co-cols"><th>Date</th><th>Agent</th><th>Settle Period</th><th class="co-r">Total Bet</th><th class="co-r">Customer P/L</th><th class="co-r">Requested</th><th>Bank</th><th>Reference</th></tr></thead>';
}
const CO_ST={PENDING:'is-pending',APPROVED:'is-approved',PAID:'is-paid',REJECTED:'is-rejected'};
function cashoutRow(x,open){
  const st=String(x.settlementStatus||'').toUpperCase(),label=st?st.charAt(0)+st.slice(1).toLowerCase():'-';
  const when=String(dt(x.createdAt)||'');const sp=when.indexOf(' ');
  const pl=Number(x.houseWin||0);
  const bank=x.bankName?`<b>${esc(x.bankName)}</b>${x.bankAccountNumber?'<small class="d-block">**** '+esc(String(x.bankAccountNumber).slice(-4))+'</small>':''}`:'<span class="co-mute">Registered payout account</span>';
  return `<tr><td><b class="co-num">${esc(sp>0?when.slice(0,sp):when||'-')}</b>${sp>0?'<small class="d-block">'+esc(when.slice(sp+1))+'</small>':''}</td>`+
    `<td><div class="co-who"><span class="co-id">${esc(x.agentCode||('AGT'+(x.agentId||'')))}</span><b class="co-nm" title="${esc(x.agentName||'')}">${esc(x.agentName||'-')}</b></div></td>`+
    `<td class="co-num">${esc(x.periodFrom||x.settlementMonth||'-')}${x.periodTo?'<small class="d-block">→ '+esc(x.periodTo)+'</small>':''}</td>`+
    `<td class="co-r co-num">${money(x.totalTurnover)}</td>`+
    `<td class="co-r co-num ${pl>=0?'co-pos':'co-neg'}">${pl>0?'+':''}${money(pl)}</td>`+
    `<td class="co-r co-num"><span class="co-amt">${money(x.requestedAmount)}</span></td>`+
    `<td>${bank}</td>`+
    `<td>${x.paymentReference?'<span class="co-ref">'+esc(x.paymentReference)+'</span>':'<span class="co-mute">—</span>'}</td>`+
    `<td><span class="co-st ${CO_ST[st]||''}"><i class="bi bi-circle-fill" aria-hidden="true"></i>${esc(label)}</span></td>`+
    (open?`<td class="co-c">${settlementActionButtons(x)}</td>`:'')+'</tr>';
}
async function settlementData(){return await req('/api/admin/brand-agent/settlements')||[]}
/* Agent Cashout (agent-payout-admin.html) and Agent Cashout History (agent-settlement-admin.html) share this
   function and the element ids. Owner: the two tabs are two screens - Cashout is the work queue (PENDING ->
   Approve / Reject, APPROVED -> Paid), History is what is finished (PAID, REJECTED and anything else), read-only.
   A row moves from one page to the other when its last step is done. */
const CASHOUT_OPEN={PENDING:1,APPROVED:1};
const CASHOUT_PAGES={
  'agent-payout-admin.html':{open:true,title:'Agent Cashout',icon:'bi-cash-coin',pillsLabel:'Cashout status',pills:[['PENDING','Pending'],['APPROVED','Approved'],['','All']]},
  'agent-settlement-admin.html':{open:false,title:'Agent Cashout History',icon:'bi-clock-history',pillsLabel:'Cashout history status',pills:[['PAID','Paid'],['REJECTED','Rejected'],['','All']]}
};
async function settlementPage(runToken,page){
  page=CASHOUT_PAGES[page]?page:'agent-settlement-admin.html';
  let open=CASHOUT_PAGES[page].open;
  let rows=await settlementData();
  const isActive=()=>agentPageActive(runToken,page);
  if(!isActive())return;
  let currentPage=1;
  const stOf=x=>String(x.settlementStatus||'').toUpperCase();
  const render=resetPage=>{
    if(!isActive())return;
    if(resetPage)currentPage=1;
    const q=($('agentSettlementAdminSearch')?.value||'').toLowerCase(),st=$('agentSettlementAdminStatus')?.value||'',[from,to]=range('agentSettlementAdminFrom','agentSettlementAdminTo');
    const mine=rows.filter(x=>!!CASHOUT_OPEN[stOf(x)]===open);
    const base=mine.filter(x=>(!q||[x.id,x.agentCode,x.agentName].some(v=>String(v||'').toLowerCase().includes(q)))&&inRange(x.createdAt,from,to));
    document.querySelectorAll('[data-status-count]').forEach(el=>{const s=el.dataset.statusCount;el.replaceChildren(document.createTextNode('('+(s==='all'?base.length:base.filter(x=>stOf(x)===s).length)+')'))});
    const filtered=base.filter(x=>!st||stOf(x)===st);
    /* Tiles: all time (raw rows), not the filtered/paged view - see agentsPage above. */
    const cnt=st=>rows.filter(x=>stOf(x)===st).length,amt=st=>rows.filter(x=>stOf(x)===st).reduce((a,x)=>a+Number(x.requestedAmount||0),0);
    $('agentSettlementMetrics').innerHTML=open
      ?metric('bi-people','Pending Count',whole(cnt('PENDING')),'Overview total')+metric('bi-cash-stack','Pending Amount','RM '+money(amt('PENDING')),'Overview total')+metric('bi-check2-circle','Awaiting Payment',whole(cnt('APPROVED')),'Overview total')+metric('bi-wallet2','To Pay','RM '+money(amt('APPROVED')),'Overview total')
      :metric('bi-check2-circle','Paid',whole(cnt('PAID')),'All time')+metric('bi-wallet2','Paid Amount','RM '+money(amt('PAID')),'All time')+metric('bi-x-circle','Rejected',whole(cnt('REJECTED')),'All time')+metric('bi-cash-stack','Rejected Amount','RM '+money(amt('REJECTED')),'All time');
    const size=pageSizeOf('agentSettlementAdminPageSize','agentSettlementAdminRows'),total=filtered.length,totalPages=Math.max(1,Math.ceil(total/(Number.isFinite(size)?size:Math.max(total,1))));
    if(currentPage>totalPages)currentPage=totalPages;
    const start=Number.isFinite(size)?(currentPage-1)*size:0,pageRows=Number.isFinite(size)?filtered.slice(start,start+size):filtered;
    const tbl=$('agentSettlementAdminRows')?.closest('table');
    if(tbl&&tbl.dataset.coHead!==String(open)){tbl.querySelectorAll(':scope > colgroup, :scope > thead').forEach(n=>n.remove());tbl.insertAdjacentHTML('afterbegin',cashoutHead(open));tbl.dataset.coHead=String(open);}
    $('agentSettlementAdminRows').innerHTML=pageRows.map(x=>cashoutRow(x,open)).join('')||(open?'<tr><td colspan="10" class="table-empty">No cashout requests to process.</td></tr>':'<tr><td colspan="9" class="table-empty">No cashout history yet.</td></tr>');
    $('agentSettlementAdminShowing').textContent='Showing '+(total?start+1:0)+' to '+(total?Math.min(start+pageRows.length,total):0)+' of '+total+' entries';
    $('agentSettlementAdminPager').innerHTML=pageButtons(currentPage,totalPages,'settlement-page','Settlement table');
    evenFillTableRows('agentSettlementAdminRows','agentSettlementAdminPageSize',render);
  };
  ['agentSettlementAdminSearch','agentSettlementAdminFrom','agentSettlementAdminTo','agentSettlementAdminStatus'].forEach(id=>$(id)?.addEventListener(id==='agentSettlementAdminSearch'?'input':'change',()=>render(true)));
  $('agentSettlementAdminPageSize')?.addEventListener('change',()=>{clearLockedAutoSize('agentSettlementAdminRows');render(true);});
  $('agentSettlementAdminPager')?.addEventListener('click',e=>{const b=e.target.closest('[data-settlement-page]');if(!b||b.disabled)return;currentPage=Number(b.dataset.settlementPage)||1;render(false);});
  bindAutoFitPageSize('agentSettlementAdminPageSize','agentSettlementAdminRows',render);
  const settlementStatusTrack=document.querySelector('.agent-status-tabs');
  /* Delegated on the track, so the pills rebuilt by a Cashout <-> History switch need no rebinding. */
  if(settlementStatusTrack)settlementStatusTrack.onclick=e=>{const tab=e.target.closest('[data-status-pill]');if(!tab)return;const value=tab.dataset.statusPill??'';const select=$('agentSettlementAdminStatus');if(select){select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));}settlementStatusTrack.querySelectorAll('[data-status-pill]').forEach(x=>{const on=x===tab;x.classList.toggle('is-active',on);x.setAttribute('aria-pressed',String(on));});};
  if(settlementStatusTrack&&window.BO_SEG_BOUNCE){window.BO_SEG_BOUNCE.mount(settlementStatusTrack,{button:':scope > .bo-tx-tab',anim:'bounce'});}
  $('agentSettlementAdminRows').onclick=async e=>{const ap=e.target.closest('[data-settle-approve]'),rj=e.target.closest('[data-settle-reject]'),pay=e.target.closest('[data-settle-pay]');if(ap){await req('/api/admin/brand-agent/settlement/'+ap.dataset.settleApprove+'/approve',{method:'POST',body:'{}'});rows=await settlementData();render(true)}if(rj){const reason=await BO_DIALOG.prompt('Enter rejection reason','',{title:'Reject Settlement',inputLabel:'Reason'});if(reason){await req('/api/admin/brand-agent/settlement/'+rj.dataset.settleReject+'/reject',{method:'POST',body:JSON.stringify({reason})});rows=await settlementData();render(true)}}if(pay){const ref=await BO_DIALOG.prompt('Enter payment reference','',{title:'Mark Settlement Paid',inputLabel:'Payment reference'});if(ref==null)return;await req('/api/admin/brand-agent/settlement/'+pay.dataset.settlePay+'/pay',{method:'POST',body:JSON.stringify({paymentReference:ref})});rows=await settlementData();render(true)}};

  /* Owner: the two tabs share the cards, filters and table, so switching between them must not look like a page
     load. A router swap replaced the whole content and showed zeros and an empty table until the data came back.
     Between these two tabs the page stays: the address changes (pushState, so Back still works through the
     router), and only the title, active tab, status pills, Action column, tiles and rows change, from the rows
     already held; the list is then re-read in the background. */
  const switchTo=next=>{
    const cfg=CASHOUT_PAGES[next];if(!cfg||next===page)return;
    page=next;open=cfg.open;
    try{history.pushState(history.state,'',next+location.hash);}catch(_){location.href=next;return;}
    document.title=cfg.title;
    const host=document.querySelector('.report-topbar[data-bo-topbar]');
    if(host){host.setAttribute('data-bo-title',cfg.title);host.setAttribute('data-bo-icon',cfg.icon);const h1=host.querySelector('.user-title-wrap h1');if(h1)h1.textContent=cfg.title;const ic=host.querySelector('.user-title-icon i');if(ic)ic.className='bi '+cfg.icon;}
    document.querySelectorAll('.bo-module-tabs a.bo-module-tab').forEach(a=>{const on=(a.getAttribute('href')||'').split(/[?#]/)[0].split('/').pop()===next;a.classList.toggle('is-active',on);a.setAttribute('aria-selected',on?'true':'false');if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
    if(settlementStatusTrack){
      settlementStatusTrack.setAttribute('aria-label',cfg.pillsLabel);
      settlementStatusTrack.querySelectorAll(':scope > [data-status-pill]').forEach(b=>b.remove());
      const thumb=settlementStatusTrack.firstChild;
      cfg.pills.forEach(([v,t],i)=>{const b=document.createElement('button');b.type='button';b.className='bo-tx-tab'+(i?'':' is-active');b.dataset.statusPill=v;b.setAttribute('aria-pressed',i?'false':'true');b.innerHTML=esc(t)+' <span class="bo-tx-tab-count" data-status-count="'+(v||'all')+'">(0)</span>';settlementStatusTrack.insertBefore(b,null);});
      void thumb;
    }
    const sel=$('agentSettlementAdminStatus');
    if(sel){sel.innerHTML=cfg.pills.map(([v,t])=>'<option value="'+v+'">'+esc(t)+'</option>').join('');sel.value=cfg.pills[0][0];}
    render(true);
    const token=window.__boAgentAdminRunToken;
    settlementData().then(fresh=>{if(window.__boAgentAdminRunToken!==token||!isActive())return;rows=fresh;render(false);});
  };
  if(window.__boCashoutSwitch)document.removeEventListener('click',window.__boCashoutSwitch,true);
  window.__boCashoutSwitch=e=>{
    if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    if(e.target.closest&&e.target.closest('[data-bo-pin-tab],[data-bo-pin-menu]'))return;
    const a=e.target.closest&&e.target.closest('.bo-module-tabs a[href]');if(!a)return;
    const next=(a.getAttribute('href')||'').split(/[?#]/)[0].split('/').pop();
    if(!CASHOUT_PAGES[next]||!CASHOUT_PAGES[currentRoutePage()]||!isActive())return;
    e.preventDefault();e.stopPropagation();
    switchTo(next);
  };
  document.addEventListener('click',window.__boCashoutSwitch,true);
  render(true);
}

async function claimPage(runToken){
  let rows=await req('/api/admin/brand-agent/ad-claims')||[];
  const isActive=()=>agentPageActive(runToken,'agent-reimbursement-admin.html');
  if(!isActive())return;
  let currentPage=1;
  const claimDate=x=>x.createdAt||x.created_at||x.submittedAt||x.submitted_at||x.claimDate||x.claim_date||x.date;
  const render=resetPage=>{
    if(!isActive())return;
    if(resetPage)currentPage=1;
    const q=($('agentClaimSearch')?.value||'').toLowerCase(),st=$('agentClaimStatus')?.value||'', [from,to]=range('agentClaimFrom','agentClaimTo');
    const base=rows.filter(x=>(!q||[x.id,x.agentCode,x.agentName].some(v=>String(v||'').toLowerCase().includes(q)))&&inRange(claimDate(x),from,to));
    const clStOf=x=>String(x.status||'').toUpperCase();
    ['PENDING','APPROVED','REJECTED'].forEach(s=>{document.querySelector('[data-status-count="'+s+'"]')?.replaceChildren(document.createTextNode('('+base.filter(x=>clStOf(x)===s).length+')'))});
    document.querySelector('[data-status-count="all"]')?.replaceChildren(document.createTextNode('('+base.length+')'));
    const filtered=base.filter(x=>!st||clStOf(x)===st);
    const clPending=filtered.filter(x=>clStOf(x)==='PENDING');
    /* Tiles: all time (raw rows), not the filtered/paged view - see agentsPage above. */
    const tile=rows;
    $('agentClaimMetrics').innerHTML=metric('bi-people','Pending Count',whole(tile.filter(x=>clStOf(x)==='PENDING').length),'Overview total')+metric('bi-cash-stack','Pending Amount','RM '+money(tile.filter(x=>clStOf(x)==='PENDING').reduce((a,x)=>a+Number(x.amount||0),0)),'Overview total')+metric('bi-check2-circle','Approved',whole(tile.filter(x=>clStOf(x)==='APPROVED').length),'All time')+metric('bi-x-octagon','Rejected',whole(tile.filter(x=>clStOf(x)==='REJECTED').length),'All time');
    const size=pageSizeOf('agentClaimPageSize','agentClaimRows'),total=filtered.length,totalPages=Math.max(1,Math.ceil(total/(Number.isFinite(size)?size:Math.max(total,1))));
    if(currentPage>totalPages)currentPage=totalPages;
    const start=Number.isFinite(size)?(currentPage-1)*size:0;
    const pageRows=Number.isFinite(size)?filtered.slice(start,start+size):filtered;
    $('agentClaimRows').innerHTML=pageRows.map(x=>'<tr><td class="nowrap">'+esc(dt(claimDate(x))).replace(' ',' <br>')+'</td><td><b>'+esc(x.agentName||'-')+'</b><small class="d-block">ID: '+esc(x.agentId)+' · '+esc(x.agentCode||'')+'</small></td><td><span class="badge text-bg-light">Ad Claim</span></td><td class="nowrap"><b>'+money(x.amount)+'</b></td><td>AD-'+esc(x.id)+'</td><td>'+status(x.status)+'</td><td>'+(x.proofImageUrl?'<a class="agent-proof-link" href="'+esc(x.proofImageUrl)+'" target="_blank"><i class="bi bi-image"></i> View proof</a>':'-')+'</td><td><div class="agent-approval-actions">'+(String(x.status).toUpperCase()==='PENDING'?'<button class="approve-btn" data-claim-approve="'+x.id+'"><i class="bi bi-check-lg"></i></button><button class="reject-btn" data-claim-reject="'+x.id+'"><i class="bi bi-x-lg"></i></button>':'')+'</div></td></tr>').join('')||'<tr><td colspan="8" class="table-empty">No reimbursement / ad claim requests.</td></tr>';
    const from2=total?start+1:0,to2=total?Math.min(start+pageRows.length,total):0;
    $('agentClaimShowing').textContent='Showing '+from2+' to '+to2+' of '+total+' entries';
    $('agentClaimPager').innerHTML=pageButtons(currentPage,totalPages,'claim-page','Claim table');
    evenFillTableRows('agentClaimRows','agentClaimPageSize',render);
  };
  $('agentClaimSearch')?.addEventListener('input',()=>render(true));
  $('agentClaimFrom')?.addEventListener('change',()=>render(true));
  $('agentClaimTo')?.addEventListener('change',()=>render(true));
  $('agentClaimStatus')?.addEventListener('change',()=>render(true));
  $('agentClaimPageSize')?.addEventListener('change',()=>{clearLockedAutoSize('agentClaimRows');render(true);});
  $('agentClaimPager')?.addEventListener('click',e=>{const b=e.target.closest('[data-claim-page]');if(!b||b.disabled)return;currentPage=Number(b.dataset.claimPage)||1;render(false);});
  bindAutoFitPageSize('agentClaimPageSize','agentClaimRows',render);
  document.querySelectorAll('[data-status-pill]').forEach(tab=>tab.addEventListener('click',()=>{const value=tab.dataset.statusPill??'';const select=$('agentClaimStatus');if(select){select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));}document.querySelectorAll('[data-status-pill]').forEach(x=>{const on=x===tab;x.classList.toggle('is-active',on);x.setAttribute('aria-pressed',String(on));});}));
  const claimStatusTrack=document.querySelector('.agent-status-tabs');
  if(claimStatusTrack&&window.BO_SEG_BOUNCE){window.BO_SEG_BOUNCE.mount(claimStatusTrack,{button:':scope > .bo-tx-tab',anim:'bounce'});}
  $('agentClaimRows').onclick=async e=>{
    const ap=e.target.closest('[data-claim-approve]'),rj=e.target.closest('[data-claim-reject]');
    if(ap){await req('/api/admin/brand-agent/ad-claim/'+ap.dataset.claimApprove+'/approve',{method:'POST',body:'{}'});rows=await req('/api/admin/brand-agent/ad-claims')||[];render(true);}
    if(rj){const reason=await BO_DIALOG.prompt('Enter rejection reason','',{title:'Reject Ad Claim',inputLabel:'Reason'});if(reason){await req('/api/admin/brand-agent/ad-claim/'+rj.dataset.claimReject+'/reject',{method:'POST',body:JSON.stringify({reason})});rows=await req('/api/admin/brand-agent/ad-claims')||[];render(true);}}
  };
  render(true);
}
async function promotionPage(runToken){
  const isActive=()=>agentPageActive(runToken,'agent-promotion-admin.html');
  if(!isActive())return;
  let currentPage=1,rows=[];
  const render=async resetPage=>{
    if(!isActive())return;
    if(resetPage)currentPage=1;
    const [from,to]=range('agentPromotionFrom','agentPromotionTo'),q=($('agentPromotionSearch')?.value||'').toLowerCase();
    try{rows=await req('/api/admin/operations/promotion-report?from='+encodeURIComponent(from)+'&to='+encodeURIComponent(to))||[]}catch(e){rows=[];}
    if(!isActive())return;
    const filtered=rows.filter(x=>!q||[x.name,x.promotionCode].some(v=>String(v||'').toLowerCase().includes(q)));
    const size=pageSizeOf('agentPromotionPageSize','agentPromotionRows'),total=filtered.length,totalPages=Math.max(1,Math.ceil(total/(Number.isFinite(size)?size:Math.max(total,1))));
    if(currentPage>totalPages)currentPage=totalPages;
    const start=Number.isFinite(size)?(currentPage-1)*size:0,pageRows=Number.isFinite(size)?filtered.slice(start,start+size):filtered;
    $('agentPromotionRows').innerHTML=pageRows.map(x=>'<tr><td><b>'+esc(x.name||'-')+'</b><small class="d-block">'+esc(x.promotionCode||'')+'</small></td><td class="nowrap">'+whole(x.claimCount)+'</td><td class="nowrap">'+whole(x.uniqueClaimers)+'</td><td class="nowrap">RM '+money(x.payoutAmount)+'</td><td class="nowrap">'+whole(x.repeatedClaimCount)+'</td></tr>').join('')||'<tr><td colspan="5" class="table-empty">No promotion activity.</td></tr>';
    $('agentPromotionShowing').textContent='Showing '+(total?start+1:0)+' to '+(total?Math.min(start+pageRows.length,total):0)+' of '+total+' entries';
    $('agentPromotionPager').innerHTML=pageButtons(currentPage,totalPages,'promotion-page','Promotion table');
    evenFillTableRows('agentPromotionRows','agentPromotionPageSize',render);
  };
  ['agentPromotionFrom','agentPromotionTo'].forEach(id=>$(id)?.addEventListener('change',()=>render(true)));
  $('agentPromotionSearch')?.addEventListener('input',()=>render(true));
  $('agentPromotionPageSize')?.addEventListener('change',()=>{clearLockedAutoSize('agentPromotionRows');render(true);});
  $('agentPromotionPager')?.addEventListener('click',e=>{const b=e.target.closest('[data-promotion-page]');if(!b||b.disabled)return;currentPage=Number(b.dataset.promotionPage)||1;render(false);});
  bindAutoFitPageSize('agentPromotionPageSize','agentPromotionRows',render);
  await render(true);
}

const AGENT_ADMIN_PAGES={'agent-management.html':1,'agent-commission-admin.html':1,'agent-settlement-admin.html':1,'agent-payout-admin.html':1,'agent-reimbursement-admin.html':1,'agent-promotion-admin.html':1};
async function init(){
  const requestedPage=currentRoutePage();
  const runToken=(window.__boAgentAdminRunToken||0)+1;
  window.__boAgentAdminRunToken=runToken;
  /* Shared by six pages, so a swap between two of them keeps the already-executed copy and runs
     only its registered listeners - and the listener below fires on EVERY swap, including into
     pages that are not ours. Leave before any DOM work when the document that just arrived is
     not one of the six. */
  if(!AGENT_ADMIN_PAGES[requestedPage])return;
  BO_AUTH.requireLogin();await BO_AUTH.refreshMe();
  /* refreshMe() is asynchronous. A fast SPA tab/page switch can complete before it returns;
     in that case this is an old page boot and must not touch the newly mounted page. */
  if(currentRoutePage()!==requestedPage||window.__boAgentAdminRunToken!==runToken)return;
  stabilizeAgentAdminDropdowns();const p=requestedPage;try{if(p==='agent-management.html')await agentsPage(runToken);else if(p==='agent-commission-admin.html')await commissionPage(runToken);else if(p==='agent-settlement-admin.html'||p==='agent-payout-admin.html')await settlementPage(runToken,p);else if(p==='agent-reimbursement-admin.html')await claimPage(runToken);else if(p==='agent-promotion-admin.html')await promotionPage(runToken);}catch(e){console.error(e);window.BO_DIALOG?.alert?.(e.message,{title:'Agent Management',type:'error'});}finally{if(agentPageActive(runToken,requestedPage))stabilizeAgentAdminDropdowns();}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
/* Every entry, not only the first. Measured from promotion.html -> Agents -> its tabs: the FIRST
   tab rendered, and every later one showed no cards and no rows until a reload. This file had
   first run during that first swap - readyState was already complete, so it registered no
   DOMContentLoaded listener - and the next swaps skipped it as "shared on both pages" with
   nothing in the registry to replay. `bo:spa:content` fires once per swap after the target's
   scripts, so init() runs for every entry; one slot per document and a fresh execution of this
   file replaces the previous closure's listener instead of stacking another one. */
if(window.__boAgentAdminSpaBound)document.removeEventListener('bo:spa:content',window.__boAgentAdminSpaBound);
window.__boAgentAdminSpaBound=init;
document.addEventListener('bo:spa:content',window.__boAgentAdminSpaBound);
})();
