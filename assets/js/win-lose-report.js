(function(){
/* A swap re-runs this file and the router replays its DOMContentLoaded block, so the resize
   handler below was added once more per entry. Release the previous run's bindings first. */
if(window.__boWlrUnbind) window.__boWlrUnbind();
const unbinds=[];
const listen=(target,type,fn,opt)=>{ target.addEventListener(type,fn,opt); unbinds.push(()=>target.removeEventListener(type,fn,opt)); };
window.__boWlrUnbind=()=>{ unbinds.forEach(fn=>fn()); unbinds.length=0; };
let page=1,totalPages=1,totalElements=0,pageSize=20,pageSizeLock=null,autoRefined=false,providers=[],vipLevels=[];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>Number(v||0)||0, money=v=>num(v).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
async function api(url){const r=await fetch(url,{headers:BO_AUTH.authHeader()});const j=await r.json().catch(()=>({}));if(!r.ok||j.status==='error')throw new Error(j.message||'Request failed');return j;}
function today(){if(window.BO_FORMAT?.today)return BO_FORMAT.today();const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())}
/* Page-size resolution — the LISTING standard, not this page's own reading of it.
   The house semantics (assets/js/pagination-standardizer.js → resolvePageSize, which is
   what the ~130 non-report listings run, and the same shape casino-report.js /
   player-game-ranking.js already implement for the rest of the family) are:
     `-` / blank / `auto`  →  FIT the rows to the panel
     `All`                 →  everything
     a number              →  that number, defaulting to the fit if unparsable
   This page read `-` as a hard 20, so with the control on its house default the panel
   was over-filled and scrolled behind the pinned head — owner: "默认show - entries 的话
   可是仍然能scroll". `pageSizeLock` keeps one fit per session so the size cannot drift
   between loads; it is measured from the BODY scroller, subtracting the head only when
   the head is still inside it (report-table-split.js lifts it out at ≥992px). */
function isAutoPageSize(){const el=document.getElementById('wlPageSize');const v=String(el?el.value:'-').trim();return v===''||v==='-'||/^auto$/i.test(v)}
function measureAutoPageSize(){
  const wrap=document.querySelector('.table-card .table-wrap');
  if(!wrap)return null;
  const head=wrap.querySelector('thead');
  const headH=head?Math.ceil(head.getBoundingClientRect().height):0;
  const cell=wrap.querySelector('tbody tr td');
  if(!cell)return null;
  const rowH=Math.max(34,Math.round(cell.getBoundingClientRect().height))||41;
  return Math.max(5,Math.min(200,Math.floor((Math.floor(wrap.clientHeight)-headH)/rowH)||20));
}
function currentPageSize(){
  const raw=String(wlPageSize?.value??'-').trim();
  if(/^all$/i.test(raw))return 10000;
  if(isAutoPageSize()){
    if(pageSizeLock==null){const m=measureAutoPageSize();if(m==null)return 20;pageSizeLock=m;}
    return pageSizeLock;
  }
  const n=Number(raw);
  return Number.isFinite(n)&&n>0?n:20;
}
function providerCategories(p){return String(p.categoryIds||p.providerType||'').split(',').map(x=>x.trim().toUpperCase());}
function fillProviders(){const cat=document.getElementById('wlCategory').value;const el=document.getElementById('wlProvider');const list=!cat?providers:providers.filter(p=>providerCategories(p).includes(cat)||String(p.providerType||'').toUpperCase().includes(cat));el.innerHTML='<option value="">All game providers under the category</option>'+list.map(p=>`<option value="${esc(p.code)}">${esc(p.name||p.code)}</option>`).join('');}
async function initOptions(){const vip=document.getElementById('wlVip');try{const v=await api(API_CONFIG.BASE_URL+API_CONFIG.ENDPOINTS.VIP_LEVEL_LIST);vipLevels=(Array.isArray(v.data)?v.data:[]).filter(x=>Number(x.enabled)!==0).sort((a,b)=>Number(a.sortOrder||0)-Number(b.sortOrder||0));vip.innerHTML='<option value="">All VIP Tiers</option>'+vipLevels.map(x=>`<option value="${esc(x.sortOrder)}">VIP ${esc(x.sortOrder)} - ${esc(x.name||x.levelKey||'')}</option>`).join('');}catch(e){vip.innerHTML='<option value="">All VIP Tiers</option>';}{const pu=API_CONFIG.BASE_URL+API_CONFIG.ENDPOINTS.GAME_PROVIDER_LIST+'#wl-names',slim=l=>l.map(p=>({code:p.code,name:p.name,categoryIds:p.categoryIds,providerType:p.providerType})),saved=window.BO_SWR&&BO_SWR.read(pu);if(saved&&!providers.length){providers=saved;fillProviders();}try{const j=await api(API_CONFIG.BASE_URL+API_CONFIG.ENDPOINTS.GAME_PROVIDER_LIST);const list=Array.isArray(j.data)?j.data:(j.data?.content||[]);const sel=document.getElementById('wlProvider')?.value||'';providers=list;if(window.BO_SWR)BO_SWR.write(pu,slim(list));fillProviders();const el=document.getElementById('wlProvider');if(el&&sel&&[...el.options].some(o=>o.value===sel))el.value=sel;}catch(e){}}}
/* Owner's Option A ("清爽账本"): the same six columns, each cell made legible - username link, VIP as a tier-coloured
   capsule with its name beside it, amounts right-aligned, Valid Bet with its share of Total Bet under it, Win/Lose as a
   signed pill (>=0 green, <0 red - the rule the old status-pill used), and a Page Total row (this page's rows only: the
   endpoint is server-paginated). Cells whose text would sort wrongly carry data-sort-value for report-table-sort.js. */
function wlVipCell(level){const n=Number(level||0),x=vipLevels.find(v=>Number(v.sortOrder||0)===n),nm=x?(x.name||x.levelKey||''):'';return `<span class="wl-vip wl-v${n<=0?0:((n-1)%4)+1}"><i class="bi ${n<=0?'bi-person':(n>=4?'bi-gem':'bi-award')}" aria-hidden="true"></i>VIP ${n}</span>${nm?`<span class="wl-vipn">${esc(nm)}</span>`:''}`;}
function wlPill(v){const n=num(v);return n?`<span class="wl-pill ${n>0?'is-pos':'is-neg'}">${n>0?'+':''}${money(n)}</span>`:`<span class="wl-zero">${money(0)}</span>`;}
function wlRow(r,no){const tb=num(r.total_bet||r.totalBet),vb=num(r.valid_bet||r.validBet),wl=num(r.win_lose||r.winLose),lvl=Number(r.vip_tier??r.vipTier??0)||0,p=tb>0?Math.min(100,vb/tb*100):0;
  return `<tr><td class="wl-rk">${no}</td><td><a class="wl-user" href="member-detail.html?memberId=${encodeURIComponent(r.member_id||r.memberId)}">${esc(r.username)}</a></td><td data-sort-value="${lvl}">${wlVipCell(lvl)}</td><td data-sort-value="${tb}">${tb?`<b>${money(tb)}</b>`:`<span class="wl-zero">${money(0)}</span>`}</td><td data-sort-value="${vb}">${vb?`<b>${money(vb)}</b>`:`<span class="wl-zero">${money(0)}</span>`}${tb>0?`<div class="wl-pct">${p.toFixed(1)}%<span class="wl-mini"><i style="width:${p.toFixed(1)}%"></i></span></div>`:''}</td><td data-sort-value="${wl}">${wlPill(wl)}</td></tr>`;}
function wlTotalsRow(rows){const f=document.getElementById('wlTotals');if(!f)return;if(!rows.length){f.hidden=true;f.innerHTML='';return;}
  const s=k=>rows.reduce((a,r)=>a+num(r[k]||r[k.replace(/_(\w)/g,(m,c)=>c.toUpperCase())]),0);
  f.innerHTML=`<tr><td colspan="3"><span>Page Total</span> · ${rows.length.toLocaleString()} <span>members</span></td><td>${money(s('total_bet'))}</td><td>${money(s('valid_bet'))}</td><td>${wlPill(s('win_lose'))}</td></tr>`;f.hidden=false;}
function vipLabel(level){const n=Number(level||0),x=vipLevels.find(v=>Number(v.sortOrder||0)===n);return x?`VIP ${n} - ${x.name||x.levelKey||''}`:`VIP ${n}`;}
function params(pg,sz){const q=new URLSearchParams({fromDate:wlFrom.value,toDate:wlTo.value,page:pg==null?page:pg,size:sz==null?pageSize:sz});if(wlCategory.value)q.set('category',wlCategory.value);if(wlProvider.value)q.set('providerCode',wlProvider.value);if(wlVip.value!=='')q.set('vipTier',wlVip.value);return q}
/* The locked ladder anatomy, identical to the other ten report pages and to the
   listings: First · Previous · numbered window (±2 around current, always 1 and the
   last, gaps > 1 collapsed to an ellipsis) · Next · Last, every rung on the family's
   `.smart-page` chrome (36px, 8px radius, amber active). This page used to emit
   classless `‹` / `›` buttons, which missed the rung geometry entirely — the family
   stylesheet sizes `.smart-page`, not `.pagination-clean button`. */
function renderPages(){const w=document.getElementById('wlPager');if(!w)return;const total=Math.max(1,Number(totalPages)||1);const current=Math.max(1,Math.min(Number(page)||1,total));const pages=[];const add=n=>{if(n>=1&&n<=total&&!pages.includes(n))pages.push(n)};add(1);for(let n=current-2;n<=current+2;n++)add(n);add(total);pages.sort((a,b)=>a-b);let html='';html+=`<button type="button" class="smart-page first" data-page="1" ${current<=1?'disabled':''} title="First page" aria-label="First page"><i class="bi bi-chevron-bar-left" aria-hidden="true"></i></button>`;html+=`<button type="button" class="smart-page nav-text" data-page="${current-1}" ${current<=1?'disabled':''} title="Previous page" aria-label="Previous page"><i class="bi bi-chevron-left" aria-hidden="true"></i></button>`;let prev=0;pages.forEach(n=>{if(prev&&n-prev>1)html+='<span class="smart-page-ellipsis" aria-hidden="true">&hellip;</span>';html+=`<button type="button" class="smart-page${n===current?' active':''}" data-page="${n}" ${n===current?'aria-current="page"':''}>${n}</button>`;prev=n});html+=`<button type="button" class="smart-page nav-text" data-page="${current+1}" ${current>=total?'disabled':''} title="Next page" aria-label="Next page"><i class="bi bi-chevron-right" aria-hidden="true"></i></button>`;html+=`<button type="button" class="smart-page last" data-page="${total}" ${current>=total?'disabled':''} title="Last page" aria-label="Last page"><i class="bi bi-chevron-bar-right" aria-hidden="true"></i></button>`;w.innerHTML=html}
function renderInfo(rowCount){const info=document.getElementById('wlPageInfo');if(!info)return;const from=totalElements&&rowCount?Math.min((page-1)*pageSize+1,totalElements):0;const to=totalElements?Math.min((page-1)*pageSize+rowCount,totalElements):0;info.textContent=`Showing ${from} to ${to} of ${totalElements} entries`}
let wlLoadSeq=0;
/* The tiles are the page's own summary and must read ALL TIME: the owner's rule is that they do not
   move with the date range or the "Show N entries" size - only the table follows those. Same endpoint,
   same non-range filters, but no fromDate/toDate, and page/size 1 so the response stays tiny (the
   summary is the server's aggregate over the whole filtered set, not over the returned page). */
async function loadAllTimeTotals(){
  const q=new URLSearchParams({page:1,size:1});
  if(wlCategory.value)q.set('category',wlCategory.value);
  if(wlProvider.value)q.set('providerCode',wlProvider.value);
  if(wlVip.value!=='')q.set('vipTier',wlVip.value);
  try{
    const j=await api(API_CONFIG.BASE_URL+API_CONFIG.ENDPOINTS.WIN_LOSE_REPORT_LIST+'?'+q);
    const d=j.data||{}, sum=d.summary||{}, pg=d.pagination||{};
    document.getElementById('wlTotalBet').textContent=money(sum.total_bet||sum.totalBet);
    document.getElementById('wlValidBet').textContent=money(sum.valid_bet||sum.validBet);
    document.getElementById('wlWinLose').textContent=money(sum.win_lose||sum.winLose);
    document.getElementById('wlMembers').textContent=Number(pg.totalElements||0).toLocaleString();
  }catch(e){/* leave the tiles rather than show a partial total */}
}
async function load(){const loadSeq=++wlLoadSeq;pageSize=currentPageSize();/* A stale rung must not ask for a page the report no longer has (see the All block below). */page=Math.min(Math.max(1,page||1),Math.max(1,totalPages));try{const j=await api(API_CONFIG.BASE_URL+API_CONFIG.ENDPOINTS.WIN_LOSE_REPORT_LIST+'?'+params());if(loadSeq!==wlLoadSeq)return;const d=j.data||{}, rows=d.content||[];let pg=d.pagination||{};const sum=d.summary||{};
/* "All" asks for size 10000, but the endpoint caps size: it answers with the cap and still reports
   the real total, so All used to read "Showing 1 to 100 of 370" with the server's page count printed
   as four rungs - and asking for "page 3 of a 10000-row page" printed "Showing 20001 to 370 of 370".
   Keep asking for the next page in the size the endpoint actually served until the total is in hand. */
const wanted=Math.min(pageSize,Number(pg.totalElements||rows.length)||rows.length);
if(page===1&&rows.length&&rows.length<wanted){const chunk=rows.length;for(let np=2;rows.length<wanted;np++){const j2=await api(API_CONFIG.BASE_URL+API_CONFIG.ENDPOINTS.WIN_LOSE_REPORT_LIST+'?'+params(np,chunk));if(loadSeq!==wlLoadSeq)return;const more=((j2&&j2.data&&j2.data.content)||[]);if(!more.length)break;rows.push(...more);}
/* Every row is in hand, so the report IS one page: leaving the server's totalPages kept rungs under
   a list that was already complete. */
pg=Object.assign({},pg,{totalPages:Math.max(1,Math.ceil(Number(pg.totalElements||rows.length)/Math.max(1,rows.length)))});pageSize=rows.length;}
/* Tiles are painted by loadAllTimeTotals, never from this ranged response. */wlBody.innerHTML=rows.length?rows.map((r,i)=>wlRow(r,(page-1)*pageSize+i+1)).join(''):'<tr><td colspan="6">No records found.</td></tr>';wlTotalsRow(rows);totalPages=Number(pg.totalPages)||1;totalElements=Number(pg.totalElements||0);renderPages();renderInfo(rows.length);
/* One refinement per session, the casino pages' pattern: the fit resolved before the
   request was measured from the placeholder row, so it is re-measured from real rows
   once they exist and the page is reloaded only if the two disagree. */
if(!autoRefined&&isAutoPageSize()){autoRefined=true;const fitted=measureAutoPageSize();if(fitted!=null&&fitted!==pageSize){pageSizeLock=fitted;page=1;return load();}}
}catch(e){if(loadSeq!==wlLoadSeq)return;totalPages=1;totalElements=0;wlBody.innerHTML=`<tr><td colspan="6" class="text-danger">${esc(e.message)}</td></tr>`;wlTotalsRow([]);renderPages();renderInfo(0)}}
document.addEventListener('DOMContentLoaded',async()=>{wlFrom.value=wlTo.value=today();await initOptions();
// Every filter applies itself. The Search button is gone by owner request
// ("通常选中那些选项就自动输出数据了"), so the selects, the VIP tier and the
// date range each reload on change. The range picker commits by dispatching
// `change` on wlFrom *and* wlTo in the same task, so the reload is deferred one
// tick and collapsed — otherwise one date pick would fire two identical requests.
let queued=0;
// Collapse rapid preset/filter clicks into one request.  This also prevents the
// same control being clicked several times from making the listing visually jump.
const reload=()=>{clearTimeout(queued);queued=setTimeout(()=>{page=1;load()},120)};
wlCategory.addEventListener('change',()=>{fillProviders();reload();loadAllTimeTotals()});wlProvider.addEventListener('change',()=>{reload();loadAllTimeTotals()});wlVip.addEventListener('change',()=>{reload();loadAllTimeTotals()});wlFrom.addEventListener('change',reload);wlTo.addEventListener('change',reload);wlPager.addEventListener('click',e=>{const b=e.target.closest('[data-page]');if(!b||b.disabled)return;const n=Number(b.dataset.page);if(n>=1&&n<=totalPages&&n!==page){page=n;load()}});wlPageSize.addEventListener('change',()=>{pageSizeLock=null;autoRefined=false;page=1;load()});load();loadAllTimeTotals();
/* In auto mode the fit follows the panel: the family's other pages re-fit on resize
   (casino-report.js, player-game-ranking.js), so a window resize that changes how many
   rows fit re-requests that many instead of leaving the panel short or over-filled. */
let fitT=0;listen(window,'resize',()=>{if(!isAutoPageSize())return;clearTimeout(fitT);fitT=setTimeout(()=>{const prev=pageSizeLock;pageSizeLock=null;const next=currentPageSize();if(next!==prev){autoRefined=true;page=1;load()}else pageSizeLock=prev},250)});});
})();