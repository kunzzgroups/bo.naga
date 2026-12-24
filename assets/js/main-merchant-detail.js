(function(){'use strict';
 /* A swap re-runs this file against a fresh frame, so the document/window bindings below were
    added again on each entry: N entries meant N resize / password-toggle / Escape handlers.
    Release the previous run's bindings first; they close over the frame on screen. */
 if(window.__boMmdUnbind) window.__boMmdUnbind();
 const unbinds=[];
 const listen=(target,type,fn,opt)=>{ target.addEventListener(type,fn,opt); unbinds.push(()=>target.removeEventListener(type,fn,opt)); };
 window.__boMmdUnbind=()=>{ unbinds.forEach(fn=>fn()); unbinds.length=0; };
 const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),money=v=>Number(v||0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
 const body=$('madTableBody'),search=$('madSearchInput'),roleFilter=$('madRoleFilter'),currencyFilter=$('madCurrencyFilter'),editWorkspace=$('madEditWorkspace'),listWorkspace=$('madListWorkspace'),form=$('madEditForm');
 if(!body||!listWorkspace||!editWorkspace||!form||!$('madCountAll'))return;
 const listCurrent=()=>body.isConnected&&document.getElementById('madTableBody')===body;
 const tableWrap=document.querySelector('.mad-table-wrap');
 const pageSizeEl=$('madEntriesPageSize');
 const pageTitle=document.querySelector('.report-topbar h1');
 const pageLead=document.querySelector('.report-topbar .user-title-wrap p');
 const PAGE_TITLE_LIST='Merchants';
 const PAGE_LEAD_LIST='Manage merchants (existing Brand records), domains, credit, access, and account status.';
 const PAGE_TITLE_EDIT='Edit Merchant';
 const PAGE_LEAD_EDIT='Update brand tenant details, credit policy, and provider pricing.';
 function setPageChrome(editing){
  if(pageTitle) pageTitle.textContent=editing?PAGE_TITLE_EDIT:PAGE_TITLE_LIST;
  if(pageLead) pageLead.textContent=editing?PAGE_LEAD_EDIT:PAGE_LEAD_LIST;
 }
 const selectAllInput=$('madSelectAll'),selectAllWrap=$('madSelectAllWrap'),bulkDeleteBtn=$('madBulkDeleteBtn'),resetBtn=$('madResetBtn');
 let rows=[],filtered=[],page=1,status='active',editing=null,editingMaster=null,detail=null;
 let sortKey='',sortDir=0; /* column sort, see sortMerchants() */
 let editingFeatureAccess={socialPluginEnabled:0,leaderboardEnabled:1,vipEnabled:1};
 let platformProviders=[];
 let pricingReady=false;
 let initialPricingSnapshot="";
 let initialMerchantSnapshot="", existingMasterCandidates=[], originalMaster=null, merchantSaving=false, merchantOpening=false, masterEditable=false;
 const initialSelectedCodes=new Set();
 let currencyOptions=[];
 let nativeAccounting=null;
 const selectedCodes=new Set();
 const overrideByCode=new Map();
 const enabledCurrencies=new Set(['MYR']);
 const listFilterCurrencies=new Set();
 const currencyListStorageKey='bo.merchant.currency.list.v1';
 function saveListCurrencySelection(){
  try{localStorage.setItem(currencyListStorageKey,JSON.stringify([...listFilterCurrencies]));}catch(e){}
 }
 function restoreListCurrencySelection(){
  try{
   const saved=JSON.parse(localStorage.getItem(currencyListStorageKey)||'null');
   if(Array.isArray(saved)) saved.forEach(code=>{const normalized=normalizeCurrencyCode(code);if(normalized)listFilterCurrencies.add(normalized);});
  }catch(e){}
 }
 restoreListCurrencySelection();
 let currencyModalContext='edit';
 const currencyModalDraft=new Set(['MYR']);
 const currencyModalSelected=new Set();
 const currencyModalPending=new Set();
 const currencyModalDiscarded=new Set();
 let currencyModalBusy=false;
 let providerSearch='';
 const selectedMerchantIds=new Set();
 const PAGE=10;
 let pageSize=10;
 let autoPageSize=null;
 /* True while autoPageSize was measured without a real row to sample (the body still held the
    "Loading merchants..." placeholder). evenFillRowHeights() then re-fits it ONCE from the rows it
    actually painted. Without this, the placeholder (one 116px cell) was taken as the row height and
    a panel that holds 8 rows got 4 - on every SPA entry, and cached until a resize. */
 let autoPageSizeProvisional=false;
 function isAutoPageSize(value){
  const v=String(value==null?'-':value).trim();
  return v===''||v==='-'||/^auto$/i.test(v);
 }
 /* A data row, never a placeholder: the loading/empty row marks its CELL `.mad-empty`, not the row. */
 function sampleDataRow(){
  return tableWrap?[...tableWrap.querySelectorAll('tbody tr.mad-row')].find(tr=>tr.getBoundingClientRect().height>0)||null:null;
 }
 function measureAutoPageSize(){
  if(!tableWrap) return PAGE;
  const head=tableWrap.querySelector('thead');
  const sample=sampleDataRow();
  /* Always verified once from the painted rows: the first measure can run before the panel
     and fonts settle (a data row measured early under-fit 8 rows as 7). */
  autoPageSizeProvisional = true;
  const rowHeight=sample?Math.max(36,Math.round(sample.getBoundingClientRect().height)):44;
  const available=Math.max(0,Math.floor(tableWrap.clientHeight)-(head?Math.ceil(head.getBoundingClientRect().height):0));
  /* Floor only — never add a row that would overflow and clip. Leftover seam
     (< one row height) is stretched evenly by evenFillRowHeights(). */
  return Math.max(3, Math.min(200,Math.floor(available/rowHeight)||PAGE));
 }
 function resetEvenFill(){
  if(!body) return;
  const table=body.closest('table');
  if(table){
   table.classList.remove('bo-tx-evenfill');
   table.style.height='';
  }
  tableWrap?.removeAttribute('data-bo-autofit');
  [...body.querySelectorAll('tr')].forEach(tr=>{
   tr.style.height='';
   tr.querySelectorAll('td').forEach(td=>{td.style.height='';td.style.minHeight='';});
  });
 }
 /* Show `-`: stretch leftover seam across painted rows when gap < one full row height. */
 function evenFillRowHeights(){
  if(!listCurrent()||!tableWrap) return;
  resetEvenFill();
  if(!pageSizeEl||!isAutoPageSize(pageSizeEl.value)) return;
  const table=body.closest('table');
  if(!table) return;
  const rows=[...body.querySelectorAll('tr.mad-row')];
  if(!rows.length) return;
  void table.offsetHeight;
  const head=tableWrap.querySelector('thead');
  const avail=Math.max(0,Math.floor(tableWrap.clientHeight)-(head?Math.ceil(head.getBoundingClientRect().height):0));
  const availExact=Math.max(0,tableWrap.clientHeight-(head?head.getBoundingClientRect().height:0));
  const natural=rows.reduce((sum,tr)=>sum + tr.getBoundingClientRect().height,0);
  const rowH=Math.max(36,Math.round(natural/rows.length)||44);
  if(autoPageSizeProvisional&&autoPageSize!=null){
   /* One re-fit from the painted rows' average height. The fit depends only on the panel height
      and the row height, not on how many rows were painted, so the second pass lands on the same
      number and this cannot loop (the flag is cleared first). */
   autoPageSizeProvisional=false;
   const fit=Math.max(3,Math.min(200,Math.floor((availExact + 0.5) / (natural / rows.length))||PAGE));
   if(fit!==autoPageSize){autoPageSize=fit;render();return;}
  }
  if(natural > availExact + 0.5 &&autoPageSize!=null&&autoPageSize > 3){
   autoPageSize=Math.max(3, autoPageSize - 1);
   render();
   return;
  }
  const gap=avail-natural;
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
  table.style.height=(avail+(head?Math.ceil(head.getBoundingClientRect().height):0))+'px';
  tableWrap.setAttribute('data-bo-autofit','');
  if(tableWrap.scrollHeight>tableWrap.clientHeight){
   const over=tableWrap.scrollHeight-tableWrap.clientHeight;
   const shrink=Math.ceil(over/rows.length)||1;
   rows.forEach(tr=>{
    const h=Math.max(rowH,(parseFloat(tr.style.height)||base)-shrink);
    tr.style.height=h+'px';
    tr.querySelectorAll('td').forEach(td=>{td.style.height=h+'px';});
   });
  }
 }
 function scheduleEvenFill(){
  requestAnimationFrame(()=>requestAnimationFrame(evenFillRowHeights));
 }
 function resolvePageSize(){
  const raw=String(pageSizeEl&&pageSizeEl.value||'-').trim();
  if(/^all$/i.test(raw)) return 10000;
  if(isAutoPageSize(raw)){
   if(autoPageSize==null) autoPageSize=measureAutoPageSize();
   return autoPageSize;
  }
  const n=Number(raw);
  return Number.isFinite(n)&&n>0?n:PAGE;
 }
 function pageButtons(current, total){
  total=Math.max(1, Number(total)||1);
  current=Math.max(1, Math.min(Number(current)||1, total));
  const pages=[];
  const add=n=>{ if(n>=1 && n<=total && !pages.includes(n)) pages.push(n); };
  add(1);
  for(let n=current-2;n<=current+2;n++) add(n);
  add(total);
  pages.sort((a,b)=>a-b);
  let html='';
  html+='<button type="button" class="smart-page nav-text" data-page="'+Math.max(1,current-1)+'" '+(current<=1?'disabled':'')+'>Previous</button>';
  let prev=0;
  pages.forEach(n=>{
   if(prev && n-prev>1) html+='<span class="smart-page-ellipsis">…</span>';
   html+='<button type="button" class="smart-page '+(n===current?'active':'')+'" data-page="'+n+'" '+(n===current?'aria-current="page"':'')+'>'+n+'</button>';
   prev=n;
  });
  html+='<button type="button" class="smart-page nav-text" data-page="'+Math.min(total,current+1)+'" '+(current>=total?'disabled':'')+'>Next</button>';
  return html;
 }
 async function api(path,opt={}){const r=await fetch(API_CONFIG.BASE_URL+path,opt),j=await r.json().catch(()=>({}));if(!r.ok||j.status==='error')throw Error(j.message||'Request failed');return j.data}
 const hdr=()=>({'Content-Type':'application/json',...BO_AUTH.authHeader()}),active=b=>Number(b.status)===1,dt=v=>v?new Date(v).toLocaleString():'-';
 function parseDate(value){
  if(!value) return null;
  try{const d=new Date(value);return isNaN(d.getTime())?null:d;}catch(e){return null;}
 }
 function timeOnly(value){
  const d=parseDate(value); if(!d) return '-';
  const pad=n=>String(n).padStart(2,'0');
  return pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
 }
 function dateMmDdYyyy(value){
  const d=parseDate(value); if(!d) return '';
  const pad=n=>String(n).padStart(2,'0');
  return pad(d.getMonth()+1)+'/'+pad(d.getDate())+'/'+d.getFullYear();
 }
 function timeWithDateTip(value){
  if(!value) return '<span class="mad-muted">-</span>';
  const t=timeOnly(value);
  if(t==='-') return '<span class="mad-muted">-</span>';
  const date=dateMmDdYyyy(value);
  if(!date) return '<span class="mad-time">'+esc(t)+'</span>';
  return '<span class="mad-time mad-time-tip" data-date="'+esc(date)+'" tabindex="0">'+esc(t)+'</span>';
 }
 function firstNonEmpty(){
  for(let i=0;i<arguments.length;i++){
   const v=arguments[i];
   if(v==null) continue;
   const s=String(v).trim();
   if(s) return s;
  }
  return '';
 }
 function auditDateParts(value){
  const d=parseDate(value);
  if(!d) return {date:'—', time:'—', empty:true};
  const pad=n=>String(n).padStart(2,'0');
  const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return {
   date: pad(d.getDate())+' '+months[d.getMonth()]+' '+d.getFullYear(),
   time: pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds()),
   empty:false
  };
 }
 function setAuditText(id, text, empty){
  const el=$(id);
  if(!el) return;
  el.textContent=text||'—';
  el.classList.toggle('is-empty', !!empty || !text || text==='—');
 }
 function setAuditDateTime(dateId, timeId, value){
  const parts=auditDateParts(value);
  setAuditText(dateId, parts.date, parts.empty);
  setAuditText(timeId, parts.time, parts.empty);
 }
 function hydrateAuditMeta(b, m){
  const brand=b||{};
  const master=m||{};
  setAuditDateTime(
   'madAuditCreatedDate',
   'madAuditCreatedTime',
   firstNonEmpty(brand.createdAt, brand.createTime, brand.created_at, master.createdAt)
  );
  setAuditText(
   'madAuditCreatedBy',
   firstNonEmpty(brand.createdByName, brand.createdByUsername, brand.createdBy, master.createdByName, master.createdByUsername, 'Legacy / Migration'),
   false
  );
  setAuditDateTime(
   'madAuditUpdatedDate',
   'madAuditUpdatedTime',
   firstNonEmpty(brand.updatedAt, brand.updateTime, brand.updated_at, brand.lastUpdatedAt, master.updatedAt)
  );
  setAuditText(
   'madAuditUpdatedBy',
   firstNonEmpty(brand.updatedByName, brand.updatedByUsername, brand.updatedBy, brand.lastUpdatedByName, brand.lastUpdatedBy, master.updatedByName, master.updatedByUsername, '—'),
   !firstNonEmpty(brand.updatedByName, brand.updatedByUsername, brand.updatedBy, brand.lastUpdatedByName, brand.lastUpdatedBy, master.updatedByName, master.updatedByUsername)
  );
  setAuditDateTime(
   'madAuditLoginDate',
   'madAuditLoginTime',
   firstNonEmpty(brand.masterLastLoginAt, brand.lastLoginAt, master.lastLoginAt, master.lastLogin)
  );
  setAuditDateTime(
   'madAuditLogoutDate',
   'madAuditLogoutTime',
   firstNonEmpty(brand.masterLastLogoutAt, brand.lastLogoutAt, master.lastLogoutAt, master.lastLogout)
  );
 }
 function statusSelect(b){
  const on=active(b);
  const next=on?0:1;
  const editable=b.canEditMerchant===true;
  return `<button type="button" class="mad-status-chip ${on?'is-active':'is-suspended'}" ${editable?`data-merchant-status-toggle="${esc(b.id)}" data-next-status="${next}"`:'disabled'} title="${editable?(on?'Click to Suspend':'Click to Activate'):'Merchant Management permission required'}" aria-label="${editable?(on?'Active, click to Suspend':'Suspended, click to Activate'):(on?'Active':'Suspended')}">
    <i class="mad-status-dot" aria-hidden="true"></i>
    <span class="mad-status-chip-label">${on?'Active':'Suspended'}</span>
  </button>`;
 }
 function roleName(b){
  const nested=b.masterAccount||b.master||null;
  return b.masterRoleName || b.roleName || nested?.roleName || nested?.role || b.masterRole || b.role || b.masterRoleType || b.roleType || nested?.roleType || 'No role assigned';
 }
 function roleTone(name){
  const n=String(name||'').toLowerCase();
  if(n.includes('regional')) return 'is-regional';
  if(n.includes('super')||n.includes('root')||n.includes('master')||n.includes('owner')) return 'is-super';
  if(n.includes('partner')) return 'is-partner';
  if(n.includes('risk')) return 'is-risk';
  if(n.includes('tech')) return 'is-tech';
  if(n.includes('merchant')||n.includes('brand')||n.includes('sub')) return 'is-merchant';
  return '';
 }
 // Avatar initials come from the company name, not the code: the code is already printed
 // right next to the tile, so repeating it made the avatar carry no information.
 function avatarInitials(b){
  const name=String(b.name||'').trim();
  if(name){
   const parts=name.split(/[\s\-_]+/).filter(Boolean);
   if(parts.length>=2) return (parts[0][0]+parts[1][0]).toUpperCase();
   return name.slice(0,2).toUpperCase();
  }
  return String(b.code||'M').slice(0,2).toUpperCase();
 }
 async function updateMerchantStatus(id, nextStatus, chipEl){
  const row=rows.find(x=>Number(x.id)===Number(id));
  if(!row||row.canEditMerchant!==true) return;
  const prev=String(row.status??1);
  if(String(nextStatus)===prev) return;
  if(chipEl){ chipEl.disabled=true; chipEl.classList.add('is-saving'); }
  try{
   const result=await api('/admin/merchants/'+encodeURIComponent(id)+'/status',{
    method:'POST',headers:hdr(),body:JSON.stringify({status:Number(nextStatus)})
   });
   if(Number(result?.id)!==Number(id)||Number(result?.status)!==Number(nextStatus))throw new Error('Merchant status response mismatch. Reload to verify.');
   row.status=Number(nextStatus);
   if(Number(nextStatus)===1) selectedMerchantIds.delete(String(id));
   apply();
  }catch(e){
   if(window.BO_DIALOG?.alert) BO_DIALOG.alert(e.message,{title:'Unable to Update Status',type:'error'});
   else alert(e.message);
  }finally{
   if(chipEl){ chipEl.disabled=false; chipEl.classList.remove('is-saving'); }
  }
 }
 function selectableIdsOnPage(){
  return [...(body?.querySelectorAll('[data-merchant-select]')||[])].map(el=>String(el.getAttribute('data-merchant-select')));
 }
 function syncSelectionUi(){
  const showSelect=status==='suspended'||status==='all';
  const isActiveView=status==='active';
  document.body.classList.toggle('mad-view-active', isActiveView);
  document.body.classList.toggle('mad-view-suspended', status==='suspended');
  document.body.classList.toggle('mad-view-all', status==='all');
  if(resetBtn) resetBtn.hidden=isActiveView;
  if(selectAllWrap) selectAllWrap.hidden=!showSelect;
  if(bulkDeleteBtn){
   bulkDeleteBtn.hidden=!showSelect;
   bulkDeleteBtn.disabled=!showSelect||selectedMerchantIds.size===0;
  }
  if(!showSelect){
   if(selectAllInput){
    selectAllInput.checked=false;
    selectAllInput.indeterminate=false;
   }
   return;
  }
  const ids=selectableIdsOnPage();
  const selectedOnPage=ids.filter(id=>selectedMerchantIds.has(id));
  if(selectAllInput){
   selectAllInput.checked=ids.length>0&&selectedOnPage.length===ids.length;
   selectAllInput.indeterminate=selectedOnPage.length>0&&selectedOnPage.length<ids.length;
  }
 }
 function clearMerchantSelection(){
  selectedMerchantIds.clear();
  syncSelectionUi();
 }
 function apply(){
  const q=(search?.value||'').trim().toLowerCase();
  const role=(roleFilter?.value||'').trim();
  const cur=(currencyFilter?.value||'').trim();
  filtered=rows.filter(b=>{
   if(!(status==='all'||(status==='active'&&active(b))||(status==='suspended'&&!active(b)))) return false;
   if(cur && String(b.currency||'MYR')!==cur) return false;
   if(role && roleName(b)!==role) return false;
   if(q && ![b.code,b.name,b.primaryDomain,b.createdByName,b.masterUsername,roleName(b)].join(' ').toLowerCase().includes(q)) return false;
   return true;
  });
  sortMerchants();
  page=1;
  render();
 }
 /* Column sort, same as the Admin list (main-admin-detail.js; DESIGN.md "Every report table now sorts by
    column"): a head label is a <span role="button" data-mad-sort> with a CSS double triangle; a click goes
    none -> ascending -> descending -> none. The whole filtered list is sorted before paging, so the order
    holds across pages, the pills, the filters and search. Empty values always go last; equal keys keep
    the list's own order. */
 const sortText=v=>{const t=String(v==null?'':v).trim();return t==='-'?'':t.toLowerCase();};
 const sortTime=v=>{const t=v?Date.parse(v):NaN;return Number.isFinite(t)?t:null;};
 const sortNum=v=>{if(v==null||v==='')return null;const n=Number(v);return Number.isFinite(n)?n:null;};
 const SORT_VALUE={
  merchant:b=>sortText(b.code),
  company:b=>sortText(b.name),
  role:b=>sortText(roleName(b)),
  currency:b=>sortText(b.currency||'MYR'),
  credit:b=>sortNum(b.creditBalance),
  lastActive:b=>sortTime(b.lastActiveAt||b.masterLastLoginAt||b.updatedAt),
  status:b=>(active(b)?1:0),
  createdBy:b=>sortText(b.createdByName||b.createdByUsername||'Legacy / Migration'),
  lastLogin:b=>sortTime(b.masterLastLoginAt),
  lastLogout:b=>sortTime(b.masterLastLogoutAt)
 };
 function sortMerchants(){
  const get=SORT_VALUE[sortKey];
  if(!get||!sortDir)return;
  const empty=v=>v===null||v==='';
  filtered=filtered.map((b,i)=>({b,i,v:get(b)})).sort((x,y)=>{
   if(empty(x.v)||empty(y.v))return empty(x.v)===empty(y.v)?x.i-y.i:(empty(x.v)?1:-1);
   const c=typeof x.v==='number'&&typeof y.v==='number'?x.v-y.v:String(x.v).localeCompare(String(y.v),undefined,{numeric:true});
   return c?c*sortDir:x.i-y.i;
  }).map(k=>k.b);
 }
 function syncSortHeads(){
  document.querySelectorAll('.mad-table thead [data-mad-sort]').forEach(btn=>{
   const th=btn.closest('th'),on=btn.dataset.madSort===sortKey&&sortDir!==0;
   if(!th)return;
   th.classList.toggle('is-sorted',on);th.classList.toggle('is-asc',on&&sortDir===1);th.classList.toggle('is-desc',on&&sortDir===-1);
   th.setAttribute('aria-sort',on?(sortDir===1?'ascending':'descending'):'none');
  });
 }
 function toggleSort(key){
  if(sortKey!==key){sortKey=key;sortDir=1;}else sortDir=sortDir===1?-1:(sortDir===-1?0:1);
  if(!sortDir)sortKey='';
  syncSortHeads();
  apply();
 }
 {
  const head=document.querySelector('.mad-table thead');
  if(head){
   listen(head,'click',e=>{const btn=e.target.closest('[data-mad-sort]');if(btn)toggleSort(btn.dataset.madSort);});
   listen(head,'keydown',e=>{const btn=e.target.closest('[data-mad-sort]');if(btn&&(e.key==='Enter'||e.key===' ')){e.preventDefault();toggleSort(btn.dataset.madSort);}});
   syncSortHeads();
  }
 }
 function syncFilterOptions(){
  const roles=[...new Set(rows.map(roleName).filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b)));
  ensureListCurrencyPool();
  const currencies=[...new Set([
   ...[...listFilterCurrencies],
   ...rows.map(x=>normalizeCurrencyCode(x.currency||'MYR')).filter(Boolean)
  ])].sort((a,b)=>a.localeCompare(b));
  const keepRole=roleFilter?.value||'';
  const keepCur=currencyFilter?.value||'';
  if(roleFilter){
   roleFilter.innerHTML='<option value="">All Roles</option>'+roles.map(r=>`<option value="${esc(r)}">${esc(r)}</option>`).join('');
   if(keepRole && roles.includes(keepRole)) roleFilter.value=keepRole;
  }
  if(currencyFilter){
   currencyFilter.innerHTML='<option value="">All Currencies</option>'+currencies.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
   if(keepCur && currencies.includes(keepCur)) currencyFilter.value=keepCur;
   else if(keepCur && !currencies.includes(keepCur)) currencyFilter.value='';
   if(window.BOSelectSync?.one) window.BOSelectSync.one(currencyFilter);
  }
 }
 function ensureListCurrencyPool(){
  if(listFilterCurrencies.size){mergeSharedCurrencyCatalog();return;}
  activeCurrencyRows().forEach(row=>listFilterCurrencies.add(normalizeCurrencyCode(row.currencyCode)));
  rows.forEach(x=>{
   const code=normalizeCurrencyCode(x.currency||'MYR');
   if(code) listFilterCurrencies.add(code);
  });
  if(!listFilterCurrencies.size) listFilterCurrencies.add('MYR');
 }
 const deploymentCache=new Map(), deploymentPending=new Set();let deploymentQueue=[],deploymentWorkers=0;
 function canViewDeployment(){const u=window.BO_AUTH?.user?.()||{},rt=String(u.roleType||u.role||'').toUpperCase();return u.rootAdmin===true||Number(u.rootAdmin)===1||rt==='ROOT'||(u.brandId==null&&['MAIN','MASTER'].includes(rt));}
 function deploymentHref(id){return 'main-merchant-create.html?deployment='+encodeURIComponent(String(id));}
 function deploymentLabel(id){const value=deploymentCache.get(String(id));return value==='NO_JOB'?'No deployment record':value?'Deployment: '+value:'Deployment Details';}
 function deploymentLink(b){if(!canViewDeployment())return '';const id=String(b.id);return `<a class="small text-muted d-inline-flex align-items-center gap-1" href="${esc(deploymentHref(id))}" data-merchant-deployment="${esc(id)}" title="View deployment log and retry"><i class="bi bi-terminal" aria-hidden="true"></i><span>${esc(deploymentLabel(id))}</span></a>`;}
 function queueDeploymentStatuses(visible){
  if(!canViewDeployment())return;
  deploymentQueue=visible.slice(0,20).map(b=>String(b.id)).filter(id=>!deploymentCache.has(id)&&!deploymentPending.has(id));
  async function consume(){
   deploymentWorkers++;
   try{while(deploymentQueue.length&&listCurrent()){
    const id=deploymentQueue.shift();if(deploymentPending.has(id)||deploymentCache.has(id))continue;deploymentPending.add(id);
    try{const j=await api('/admin/merchants/provision/'+encodeURIComponent(id),{headers:BO_AUTH.authHeader(),cache:'no-store'});if(String(j?.brand_id)===id&&['QUEUED','RUNNING','FAILED','COMPLETE'].includes(j.state))deploymentCache.set(id,j.state);else deploymentCache.set(id,'');}
    catch(e){deploymentCache.set(id,e.message==='Provisioning job not found'?'NO_JOB':'');}
    finally{deploymentPending.delete(id);}
    if(!listCurrent())return;
    for(const a of body.querySelectorAll('[data-merchant-deployment]'))if(a.dataset.merchantDeployment===id)a.querySelector('span').textContent=deploymentLabel(id);
   }}finally{deploymentWorkers--;}
  }
  while(deploymentQueue.length&&deploymentWorkers<3)consume();
 }
 function render(){
  if(!listCurrent())return;
  const all=rows.length,act=rows.filter(active).length;
  $('madCountAll').textContent=all;
  $('madCountActive').textContent=act;
  $('madCountSuspended').textContent=all-act;
  pageSize=resolvePageSize();
  const pages=Math.max(1,Math.ceil(filtered.length/pageSize));page=Math.max(1,Math.min(page,pages));const st=(page-1)*pageSize,s=filtered.slice(st,st+pageSize);
  const showSelectCol=status==='suspended'||status==='all';
  body.innerHTML=s.length?s.map(b=>{
   const canDelete=!active(b);
   const idStr=String(b.id);
   const checked=canDelete&&selectedMerchantIds.has(idStr)?' checked':'';
        const selectHtml = '';   /* The selection column is gone: the other Main-panel lists have none either
           (owner: "要去除 因为其他页面都没有"). Per-row delete in the Actions column is untouched. */
   const deleteBtn=canDelete
     ?`<button class="mad-merchant-icon-btn is-danger" data-delete="${esc(b.id)}" type="button" data-tip="Delete" aria-label="Delete merchant"><i class="bi bi-trash3" aria-hidden="true"></i></button>`
     :'';
   const playerResetBtn=isResetMain()?`<button class="mad-merchant-icon-btn mad-player-reset-btn" data-player-reset="${esc(b.id)}" type="button" data-tip="Clear this Merchant's player data" aria-label="Clear player data for ${esc(b.code)}"><i class="bi bi-eraser" aria-hidden="true"></i></button>`:'';
   const loginAsBtn=active(b)&&window.BO_LOGIN_AS?.allowed("main_merchant_login_as")?`<button class="mad-merchant-icon-btn" data-login-as-merchant="${esc(b.id)}" type="button" data-tip="Login As Merchant" aria-label="Login As Merchant"><i class="bi bi-box-arrow-in-right" aria-hidden="true"></i></button>`:"";
   const rn=roleName(b);
   const creditBtn=`<button class="mad-merchant-icon-btn mad-merchant-credit-btn" data-credit="${esc(b.id)}" type="button" data-tip="Add / reclaim credit" aria-label="Add or reclaim credit"><i class="bi bi-plus-lg" aria-hidden="true"></i></button>`;
   const resetPassBtn=`<button class="mad-merchant-icon-btn mad-merchant-key-btn" data-reset-pass="${esc(b.id)}" type="button" data-tip="Reset password" aria-label="Reset password"><i class="bi bi-key" aria-hidden="true"></i></button>`;
   const editBtn=b.canEditMerchant===true?`<button class="mad-merchant-icon-btn" data-view="${esc(b.id)}" type="button" data-tip="Edit" aria-label="View / Edit Merchant"><i class="bi bi-pencil" aria-hidden="true"></i></button>`:'';
   return `<tr class="mad-row${canDelete?' is-suspended-row':''}">`+
     `<td data-label="Merchant"><div class="mad-user">${selectHtml}<span class="mad-avatar">${esc(avatarInitials(b))}</span><div class="mad-user-copy"><b data-report-merchant-provider="${esc(String(b.id))}">${esc(b.code||'-')}</b></div></div></td>`+
     `<td data-label="Company"><b>${esc(b.name||'-')}</b></td>`+
     `<td data-label="Role"><span class="mad-role ${roleTone(rn)}">${esc(rn)}</span></td>`+
     `<td data-label="Currency">${esc(b.currency||'MYR')}</td>`+
     `<td data-label="Credit Balance"><span class="mad-money">${money(b.creditBalance)}</span></td>`+
     `<td data-label="Last Active">${timeWithDateTip(b.lastActiveAt||b.masterLastLoginAt||b.updatedAt)}</td>`+
     `<td data-label="Status">${statusSelect(b)}</td>`+
     `<td data-label="Created By">${esc(b.createdByName||b.createdByUsername||'Legacy / Migration')}</td>`+
     `<td data-label="Last Login">${timeWithDateTip(b.masterLastLoginAt)}</td>`+
     `<td data-label="Last Logout">${timeWithDateTip(b.masterLastLogoutAt)}</td>`+
     `<td data-label="Actions"><div class="mad-merchant-actions${playerResetBtn?' has-player-reset':''}${playerResetBtn&&deleteBtn?' has-five-actions':''}${loginAsBtn?' has-login-as':''}">${creditBtn}${resetPassBtn}${editBtn}${playerResetBtn}${deleteBtn}${loginAsBtn}</div></td>`+
   `</tr>`;
  }).join(''):'<tr><td colspan="11" class="mad-empty">No merchants found.</td></tr>';
  if(!s.length) resetEvenFill();
  else scheduleEvenFill();
  $('madTableInfo').textContent=filtered.length?`Showing ${st+1} to ${st+s.length} of ${filtered.length} merchants`:'Showing 0 to 0 of 0 merchants';
  $('madPager').innerHTML=pageButtons(page, pages);
  syncSelectionUi();
  /* The row no longer shows the merchant ID, domain or deployment status (owner: "这些小小的字我不要"), so the
     per-row deployment status requests are not made either. deploymentLink() / queueDeploymentStatuses() stay
     for when the line comes back; the deployment log itself is still at main-merchant-create.html?deployment=<id>. */
 }
 async function deleteMerchantsByIds(ids){
  const list=[...new Set((ids||[]).map(String).filter(Boolean))];
  if(!list.length){
   if(window.BO_DIALOG?.alert) await BO_DIALOG.alert('No merchants selected.');
   return;
  }
  const targets=list.filter(id=>{
   const row=rows.find(x=>String(x.id)===String(id));
   return row&&!active(row);
  });
  if(!targets.length){
   if(window.BO_DIALOG?.alert) await BO_DIALOG.alert('Selected merchants cannot be deleted. Suspend them first.',{title:'Cannot Delete',type:'error'});
   return;
  }
  const label=targets.length===1
   ?('Delete merchant "'+(rows.find(x=>String(x.id)===targets[0])?.code||('#'+targets[0]))+'"? This cannot be undone.')
   :('Delete '+targets.length+' merchants? This cannot be undone.');
  const ok=window.BO_DIALOG?.confirm
   ?await BO_DIALOG.confirm(label,{title:'Delete Merchant',confirmText:'Delete',type:'danger'})
   :confirm(label);
  if(!ok) return;
  const errors=[];
  for(const id of targets){
   try{
    await api('/admin/merchants/'+encodeURIComponent(id)+'/delete',{method:'POST',headers:BO_AUTH.authHeader()});
    selectedMerchantIds.delete(String(id));
   }catch(e){
    errors.push((e&&e.message)||('Failed to delete #'+id));
   }
  }
  await load();
  if(errors.length){
   if(window.BO_DIALOG?.alert) await BO_DIALOG.alert(errors[0],{title:'Delete incomplete',type:'error'});
  }else if(window.BO_DIALOG?.alert){
   await BO_DIALOG.alert(targets.length===1?'Merchant deleted successfully':(targets.length+' merchants deleted successfully'));
  }
 }
 function setStatus(id,val,type){
  const el=$(id); if(!el) return;
  el.textContent=val||'';
  el.className='upload-status mb-3'+(type?' '+type:'');
 }
 let creditOpenSeq=0;
 let creditFocusTimer=0;
 let creditAction='ADD';
 let creditBalances={player:0,provider:0,byProvider:{}};
 function currentWalletBalance(){
  const wallet=$('madCreditWallet')?.value||'';
  if(!wallet) return Number(creditBalances.player)||0;
  if(wallet==='__WHOLE_PROVIDER__') return Number(creditBalances.provider)||0;
  const per=creditBalances.byProvider[String(wallet).toUpperCase()];
  if(per!=null) return Number(per)||0;
  return Number(creditBalances.provider)||0;
 }
 function syncCreditMode(){
  const deduct=creditAction==='DEDUCT';
  const modal=$('madCreditModal');
  if(modal) modal.classList.toggle('is-reclaim', deduct);
  document.querySelectorAll('[data-credit-action]').forEach(btn=>{
   const on=btn.getAttribute('data-credit-action')===creditAction;
   btn.classList.toggle('is-active', on);
   btn.setAttribute('aria-checked', on?'true':'false');
  });
  const title=$('madCreditTitle');
  if(title) title.textContent=deduct?'Reclaim Credit':'Add Credit';
  const lead=$('madCreditLead');
  const name=$('madCreditWallet')?.value?'Provider Credit':'Player Credit';
  setText('madWalletLabel',name);
  setText('madCreditBalance',money(currentWalletBalance()));
  if(lead) lead.textContent=(deduct?'Reclaim ':'Top up ')+name+'.';
  const icon=modal?.querySelector('.mad-modal-icon i');
  if(icon) icon.className=deduct?'bi bi-dash-lg':'bi bi-plus-lg';
  const remark=$('madCreditRemark');
  if(remark) remark.placeholder=deduct?'Optional reclaim remark':'Optional top-up remark';
  const submit=$('madCreditSubmit');
  if(submit){
   submit.innerHTML=deduct
     ?'<i class="bi bi-dash-circle" aria-hidden="true"></i> Confirm Reclaim'
     :'<i class="bi bi-plus-circle" aria-hidden="true"></i> Confirm Top Up';
  }
 }
 function showCreditModal(modal){
  if(!modal) return;
  modal.hidden=false;
  modal.removeAttribute('hidden');
  modal.classList.add('show');
  modal.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
 }
 function closeCredit(){
  creditOpenSeq++;
  if(creditFocusTimer){ clearTimeout(creditFocusTimer); creditFocusTimer=0; }
  const modal=$('madCreditModal');
  if(!modal) return;
  const active=document.activeElement;
  if(active && modal.contains(active) && typeof active.blur==='function'){
   try{ active.blur(); }catch(e){}
  }
  modal.classList.remove('show');
  modal.setAttribute('aria-hidden','true');
  modal.hidden=true;
  modal.setAttribute('hidden','');
  if(!document.querySelector('.modal-clean.show')) document.body.classList.remove('modal-open');
 }
 async function openCredit(id){
  const row=rows.find(x=>Number(x.id)===Number(id));
  if(!row){
   if(window.BO_DIALOG?.alert) BO_DIALOG.alert('Merchant not found');
   return;
  }
  const modal=$('madCreditModal');
  if(!modal) return;
  const seq=++creditOpenSeq;
  if(creditFocusTimer){ clearTimeout(creditFocusTimer); creditFocusTimer=0; }
  const idEl=$('madCreditId'), nameEl=$('madCreditName'), subEl=$('madCreditSub');
  const avatarEl=$('madCreditAvatar'), balEl=$('madCreditBalance');
  if(idEl) idEl.value=String(row.id);
  if(nameEl) nameEl.textContent=row.code||row.name||('#'+row.id);
  if(subEl) subEl.textContent=(row.name||row.code||'')+(row.currency?' · '+row.currency:'');
  if(avatarEl) avatarEl.textContent=String(row.code||'M').slice(0,2).toUpperCase();
  if(balEl) balEl.textContent=money(row.creditBalance);
  if($('madCreditAmount')) $('madCreditAmount').value='';
  if($('madCreditRemark')) $('madCreditRemark').value='';
  setStatus('madCreditStatus','');
  creditAction='ADD';
  creditBalances={player:Number(row.creditBalance||0),provider:Number(row.providerCreditBalance||0),byProvider:{}};
  const wallet=$('madCreditWallet');
  if(wallet){wallet.value='';window.BOSelectSync?.one?.(wallet);}
  syncCreditMode();
  showCreditModal(modal);
  try{
   const d=await api('/admin/merchants/'+encodeURIComponent(id),{headers:BO_AUTH.authHeader()});
   if(seq!==creditOpenSeq) return;
   const b=d?.brand||d||row;
   const ps=d?.providers||[];
   const byProvider={};
   ps.forEach(p=>{
    const code=String(p.providerCode||'').toUpperCase();
    if(code) byProvider[code]=Number(p.creditBalance||0);
   });
   creditBalances={player:Number(b.creditBalance||0),provider:Number(b.providerCreditBalance||0),byProvider};
   syncCreditMode();
  }catch(e){
   if(seq!==creditOpenSeq) return;
   setStatus('madCreditStatus',e.message||'Unable to load credit details.','error');
  }
  if(seq!==creditOpenSeq) return;
  creditFocusTimer=setTimeout(()=>$('madCreditAmount')?.focus(),40);
 }
 function generatePassword(len){
  const upper='ABCDEFGHJKLMNPQRSTUVWXYZ', lower='abcdefghijkmnopqrstuvwxyz', digits='23456789', symbols='!@#$%^&*';
  const all=upper+lower+digits+symbols;
  const picks=[
   upper[Math.floor(Math.random()*upper.length)],
   lower[Math.floor(Math.random()*lower.length)],
   digits[Math.floor(Math.random()*digits.length)],
   symbols[Math.floor(Math.random()*symbols.length)]
  ];
  while(picks.length<len) picks.push(all[Math.floor(Math.random()*all.length)]);
  for(let i=picks.length-1;i>0;i--){
   const j=Math.floor(Math.random()*(i+1));
   const t=picks[i]; picks[i]=picks[j]; picks[j]=t;
  }
  return picks.join('');
 }
 let resetPassMerchantId=null;
 let resetPassMaster=null;
 let resetPassLastFocus=null;
 async function openResetPassword(id){
  const row=rows.find(x=>Number(x.id)===Number(id));
  if(!row){
   if(window.BO_DIALOG?.alert) BO_DIALOG.alert('Merchant not found');
   return;
  }
  const modal=$('madResetPasswordModal');
  if(!modal) return;
  resetPassLastFocus=document.activeElement;
  resetPassMerchantId=String(id);
  resetPassMaster=null;
  const a=$('madResetNewPassword'), b=$('madResetConfirmPassword');
  if(a){ a.value=''; a.type='password'; }
  if(b){ b.value=''; b.type='password'; }
  modal.querySelectorAll('[data-toggle-password]').forEach(eye=>{
   eye.setAttribute('aria-pressed','false');
   eye.setAttribute('aria-label','Show password');
   const icon=eye.querySelector('i');
   if(icon) icon.className='bi bi-eye';
  });
  setStatus('madResetPassStatus','');
  const sub=$('madResetPassSub');
  if(sub) sub.textContent='Loading merchant master account...';
  modal.classList.add('show');
  modal.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
  try{
   const d=await api('/admin/merchants/'+encodeURIComponent(id),{headers:BO_AUTH.authHeader()});
   const m=d?.masterAccount||await api('/admin/merchants/'+encodeURIComponent(id)+'/master-account',{headers:BO_AUTH.authHeader()}).catch(()=>null);
   const username=m?.username||d?.brand?.masterUsername||row.masterUsername||'';
   if(!username){
    setStatus('madResetPassStatus','This merchant has no master account yet.','error');
    if(sub) sub.textContent='Set a new password for the merchant master login.';
    return;
   }
   resetPassMaster={
    username,
    displayName:m?.displayName||m?.name||row.name||username,
    status:m?.status==null?1:Number(m.status),
    roleId:m?.roleId!=null?Number(m.roleId):null,
    roleType:m?.roleType||m?.role||null
   };
   if(sub) sub.textContent='Set a new password for '+username+(row.code?' · '+row.code:'')+'.';
   setTimeout(()=>a?.focus(),30);
  }catch(e){
   setStatus('madResetPassStatus',e.message||'Unable to load master account.','error');
   if(sub) sub.textContent='Set a new password for the merchant master login.';
  }
 }
 function closeResetPassword(){
  const modal=$('madResetPasswordModal');
  if(modal){
   modal.classList.remove('show');
   modal.setAttribute('aria-hidden','true');
  }
  resetPassMerchantId=null;
  resetPassMaster=null;
  if(!document.querySelector('.modal-clean.show')) document.body.classList.remove('modal-open');
  const restore=resetPassLastFocus;
  resetPassLastFocus=null;
  if(restore&&typeof restore.focus==='function'){
   setTimeout(()=>{ try{ restore.focus(); }catch(e){} },0);
  }
 }
 async function applyResetPassword(){
  if(!resetPassMerchantId){ setStatus('madResetPassStatus','Missing merchant.','error'); return; }
  if(!resetPassMaster?.username){ setStatus('madResetPassStatus','This merchant has no master account yet.','error'); return; }
  const pass=($('madResetNewPassword')?.value||'');
  const confirm=($('madResetConfirmPassword')?.value||'');
  if(!pass){ setStatus('madResetPassStatus','Please enter a new password.','error'); return; }
  if(pass.length<8){ setStatus('madResetPassStatus','Password must be at least 8 characters.','error'); return; }
  if(pass!==confirm){ setStatus('madResetPassStatus','Confirm password does not match.','error'); return; }
  const applyBtn=$('madResetPassApply');
  try{
   if(applyBtn) applyBtn.disabled=true;
   setStatus('madResetPassStatus','Updating password...');
   await api('/admin/merchants/'+encodeURIComponent(resetPassMerchantId)+'/master-account/reset-password',{
    method:'POST',
    headers:hdr(),
    body:JSON.stringify({password:pass,confirmPassword:confirm})
   });
   closeResetPassword();
   if(window.BO_DIALOG?.alert) await BO_DIALOG.alert('Password updated successfully');
  }catch(err){
   setStatus('madResetPassStatus',err.message||'Update password failed.','error');
  }finally{
   if(applyBtn) applyBtn.disabled=false;
  }
 }
 function setText(id,val){const el=$(id);if(el) el.textContent=val;}
 async function submitCredit(e){
  e.preventDefault();
  if($('madCreditSubmit')?.disabled)return;
  const id=$('madCreditId')?.value;
  const amount=Number($('madCreditAmount')?.value||0);
  const providerCode=$('madCreditWallet')?.value||'';
  const remark=($('madCreditRemark')?.value||'').trim();
  const action=creditAction==='DEDUCT'?'DEDUCT':'ADD';
  if(!id){ setStatus('madCreditStatus','Merchant missing.','error'); return; }
  if(!(amount>0)){ setStatus('madCreditStatus','Amount must be greater than 0.','error'); return; }
  if(action==='DEDUCT'){
   const avail=currentWalletBalance();
   if(amount>avail){
    setStatus('madCreditStatus','Reclaim amount cannot exceed the selected balance ('+money(avail)+').','error');
    return;
   }
  }
  const btn=$('madCreditSubmit');
  try{
   if(btn) btn.disabled=true;
   const seq=creditOpenSeq;
   setStatus('madCreditStatus',action==='DEDUCT'?'Processing reclaim...':'Processing top up...');
   if(action==='DEDUCT'){
    await api('/admin/merchants/'+encodeURIComponent(id)+'/credit/adjust',{
     method:'POST',
     headers:hdr(),
     body:JSON.stringify({amount,action:'DEDUCT',providerCode,remark:remark||'Merchant credit reclaim'})
    });
    setStatus('madCreditStatus','Credit reclaimed successfully.','success');
   }else{
   await api('/admin/merchants/'+encodeURIComponent(id)+'/topup',{
    method:'POST',
    headers:hdr(),
    body:JSON.stringify({amount,providerCode,remark:remark||'Merchant credit top up'})
   });
   setStatus('madCreditStatus','Top up completed successfully.','success');
   }
   const loaded=await load();
   if(creditOpenSeq===seq){
     if($('madCreditAmount'))$('madCreditAmount').value='';
     if(!loaded){setStatus('madCreditStatus','Transaction posted. Reload the list to verify the balance.','success');return;}
     setTimeout(()=>{if(creditOpenSeq===seq)closeCredit();},450);
   }
  }catch(err){
   setStatus('madCreditStatus',err.message||(action==='DEDUCT'?'Reclaim failed.':'Top up failed.'),'error');
  }finally{
   if(btn) btn.disabled=false;
  }
 }
 async function load(){try{const incoming=await api('/admin/merchants',{headers:BO_AUTH.authHeader(),cache:'no-store'});if(!listCurrent())return false;rows=incoming||[];deploymentCache.clear();syncFilterOptions();const u=new URL(location.href),created=u.searchParams.get('created');if(created){const row=rows.find(b=>String(b.id)===created);if(row&&search){search.value=row.code||row.primaryDomain||'';if(roleFilter)roleFilter.value='';if(currencyFilter)currencyFilter.value='';}u.searchParams.delete('created');history.replaceState(history.state,'',u.href);}apply();const sync=$('madSyncLabel');if(sync)sync.innerHTML='<i class="bi bi-arrow-repeat"></i> Synced just now'}catch(e){if(!listCurrent())return false;rows=[];body.innerHTML=`<tr><td colspan="11" class="mad-empty text-danger">${esc(e.message)}</td></tr>`;syncSelectionUi();return false;}return true;}

 function primaryCurrency(){
  return String($('madEditCurrency')?.value||'').trim().toUpperCase();
 }
 function normalizeCurrencyCode(raw){
  return String(raw||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
 }
 function activeCurrencyRows(){
  const rows=currencyOptions;
  return rows.filter(x=>!x._local && Number(x.status)===1 && Number.isFinite(Number(x.rateFromBase)) && Number(x.rateFromBase)>0);
 }
 function currencyRowByCode(code){
  const key=normalizeCurrencyCode(code);
  return activeCurrencyRows().find(x=>String(x.currencyCode||'').toUpperCase()===key)||null;
 }
 function ensureCurrencyOption(code, displayName){
  const key=normalizeCurrencyCode(code);
  if(!key) return '';
  const name=String(displayName||'').trim();
  const existing=currencyOptions.find(x=>String(x.currencyCode||'').toUpperCase()===key);
  if(existing){
   if(name && !String(existing.displayName||'').trim()) existing.displayName=name;
   return key;
  }
  currencyOptions.push({currencyCode:key,displayName:name||key,rateFromBase:null,decimalPlaces:2,status:1,_local:true});
  return key;
 }

 const sharedCurrencyKey='bo.merchant.currency.list.v1';
 function sharedCurrencyCodes(){
  try{const raw=JSON.parse(localStorage.getItem(sharedCurrencyKey)||'null');return Array.isArray(raw)?[...new Set(raw.map(normalizeCurrencyCode).filter(Boolean))]:null;}catch(e){return null;}
 }
 function saveSharedCurrencyCodes(codes){
  try{localStorage.setItem(sharedCurrencyKey,JSON.stringify([...new Set([...codes].map(normalizeCurrencyCode).filter(Boolean))]));}catch(e){}
 }
 function mergeSharedCurrencyCatalog(){
  const shared=sharedCurrencyCodes();
  if(shared) shared.forEach(code=>ensureCurrencyOption(code,code));
 }
 function syncEnabledWithPrimary(){
  const primary=primaryCurrency();
  if(primary) enabledCurrencies.add(primary);
 }
 function enabledCurrencyPayload(){
  if(nativeAccounting===null) throw new Error("Currency configuration unavailable. Reload before saving.");
  if(nativeAccounting){
   const primary=primaryCurrency();
   if(!primary || primary!==normalizeCurrencyCode(editing?.currency)) throw new Error("Native accounting currency is immutable; create a separate merchant for another currency");
   return [primary];
  }
  syncEnabledWithPrimary();
  return [...enabledCurrencies].filter(Boolean);
 }
 function setCurrencyModalStatus(msg, kind){
  const el=$('madCurrencyModalStatus');
  if(!el) return;
  el.textContent=msg||'';
  el.className='upload-status mb-0'+(kind?(' '+kind):'');
 }
 function currencyModalItemHtml(code, side){
  const selected=currencyModalSelected.has(code+'|'+side);
  // Only the left (Added) pane carries a discard control: Apply never commits that pane, so a
  // staged code can be dropped outright. The right pane IS the committed list.
  const remove=side==='added'
   ?'<span class="mac-currency-pane-item-remove" role="button" tabindex="0" data-mad-currency-remove="'+esc(code)+'" aria-label="Discard '+esc(code)+'" title="Discard '+esc(code)+'">&times;</span>'
   :'';
  return '<button type="button" class="mac-currency-pane-item'+(selected?' is-selected':'')+'" role="listitem" data-mad-currency-side="'+side+'" data-mad-currency-code="'+esc(code)+'" aria-pressed="'+(selected?'true':'false')+'"><span class="mac-currency-pane-item-code">'+esc(code)+'</span>'+remove+'</button>';
 }
 function renderCurrencyDualLists(){
  const addedList=$('madCurrencyAddedList');
  const availableList=$('madCurrencyAvailableList');
  const addedCount=$('madCurrencyAddedCount');
  const availableCount=$('madCurrencyAvailableCount');
  if(!addedList || !availableList) return;
  // currencyModalDraft = Available (dropdown source). Added = catalog leftovers / typed staging.
  const available=[...currencyModalDraft].filter(Boolean).sort((a,b)=>a.localeCompare(b));
  const availablePool=new Set();
  activeCurrencyRows().forEach(x=>{
   const code=String(x.currencyCode||'').toUpperCase();
   if(code) availablePool.add(code);
  });
  currencyModalPending.forEach(code=>availablePool.add(code));
  const added=[...availablePool].filter(code=>!currencyModalDraft.has(code)&&!currencyModalDiscarded.has(code)).sort((a,b)=>a.localeCompare(b));
  addedList.innerHTML=added.length?added.map(code=>currencyModalItemHtml(code,'added')).join(''):'<div class="mac-currency-modal-empty">No currencies added yet.</div>';
  availableList.innerHTML=available.length?available.map(code=>currencyModalItemHtml(code,'available')).join(''):'<div class="mac-currency-modal-empty">No currencies in Available.</div>';
  if(addedCount) addedCount.textContent=String(added.length);
  if(availableCount) availableCount.textContent=String(available.length);
  const canToAdded=[...currencyModalSelected].some(key=>key.endsWith('|available'));
  const canToAvailable=[...currencyModalSelected].some(key=>key.endsWith('|added'));
  const moveLeftBtn=$('madCurrencyMoveLeft');
  const moveRightBtn=$('madCurrencyMoveRight');
  if(moveLeftBtn) moveLeftBtn.disabled=!canToAdded;
  if(moveRightBtn) moveRightBtn.disabled=!canToAvailable;
 }
 function toggleCurrencyModalSelection(code, side){
  if(currencyModalBusy) return;
  const key=code+'|'+side;
  if(currencyModalSelected.has(key)) currencyModalSelected.delete(key);
  else{
   [...currencyModalSelected].forEach(k=>{ if(!k.endsWith('|'+side)) currencyModalSelected.delete(k); });
   currencyModalSelected.add(key);
  }
  renderCurrencyDualLists();
 }
 function discardStagedCurrency(code){
  if(currencyModalBusy) return;
  const key=normalizeCurrencyCode(code);
  if(!key) return;
  // Discard only this modal's draft item. Never delete a server-configured currency.
  currencyModalPending.delete(key);
  currencyModalDiscarded.add(key);
  currencyModalSelected.delete(key+'|added');
  setCurrencyModalStatus(key+' discarded.', 'success');
  renderCurrencyDualLists();
 }
 function moveSelectedToAdded(){
  if(currencyModalBusy) return;
  const codes=[...currencyModalSelected].filter(key=>key.endsWith('|available')).map(key=>key.split('|')[0]).filter(Boolean);
  if(!codes.length){ setCurrencyModalStatus('Select a currency on the right (Available) to move to Added.', 'error'); return; }
  codes.forEach(code=>{ ensureCurrencyOption(code, currencyRowByCode(code)?.displayName || code); currencyModalDraft.delete(code); });
  currencyModalSelected.clear(); setCurrencyModalStatus(''); renderCurrencyDualLists();
 }
 function moveSelectedToAvailable(){
  if(currencyModalBusy) return;
  const codes=[...currencyModalSelected].filter(key=>key.endsWith('|added')).map(key=>key.split('|')[0]).filter(Boolean);
  if(!codes.length){ setCurrencyModalStatus('Select a currency on the left (Added) to move to Available.', 'error'); return; }
  codes.forEach(code=>{ ensureCurrencyOption(code, currencyRowByCode(code)?.displayName || code); currencyModalDraft.add(code); });
  currencyModalSelected.clear(); setCurrencyModalStatus(''); renderCurrencyDualLists();
 }
 function addTypedCurrencyToDraft(){
  if(currencyModalBusy) return;
  const input=$('madCurrencyModalCode');
  const typedCode=String(input?.value||'').trim().toUpperCase();
  if(!typedCode){ setCurrencyModalStatus('Enter a currency to add.', 'error'); input?.focus(); return; }
  if(!/^[A-Z]{3}$/.test(typedCode)){ setCurrencyModalStatus('Enter a three-letter currency code (e.g. SGD).', 'error'); input?.focus(); return; }
  const alreadyAvailable=currencyModalDraft.has(typedCode);
  const alreadyAdded=!alreadyAvailable && !currencyModalDiscarded.has(typedCode) && (currencyModalPending.has(typedCode)||!!currencyRowByCode(typedCode));
  if(alreadyAdded){ setCurrencyModalStatus(typedCode+' is already in Added. Move it to Available for the dropdown.', 'error'); input?.focus(); return; }
  currencyModalDiscarded.delete(typedCode);
  if(!currencyRowByCode(typedCode)) currencyModalPending.add(typedCode);
  // Newly typed codes appear in Added; move them right before applying.
  currencyModalDraft.delete(typedCode);
  currencyModalSelected.clear();
  currencyModalSelected.add(typedCode+'|added');
  if(input) input.value='';
  setCurrencyModalStatus(
    alreadyAvailable
      ? typedCode+' moved to Added. Move to Available, then Apply for the dropdown.'
      : typedCode+' added to Added. Move to Available, then Apply for the dropdown.',
    'success'
  );
  renderCurrencyDualLists();
  input?.focus();
 }
 async function openCurrencyModal(context){
  if(currencyModalBusy) return;
  await loadCurrencies();
  const modal=$('madCurrencyModal');
  if(!modal) return;
  currencyModalContext=context==='list'?'list':'edit';
  const lead=$('madCurrencyModalLead');
  if(lead){
   lead.textContent='Type Add → Added. Move to Available for the Primary Currency dropdown. Apply writes Available into the dropdown.';
  }
  currencyModalDraft.clear();
  currencyModalPending.clear();
  currencyModalDiscarded.clear();
  if(currencyModalContext==='list'){
   ensureListCurrencyPool();
   listFilterCurrencies.forEach(code=>{if(currencyRowByCode(code)) currencyModalDraft.add(code);});
  }else{
   syncEnabledWithPrimary();
   // Match Add Merchant: use the shared currency dropdown catalog, while retaining
   // currencies already configured on this merchant to avoid accidental data loss.
   enabledCurrencies.forEach(code=>currencyModalDraft.add(code));
  }
  currencyModalSelected.clear();
  const codeInput=$('madCurrencyModalCode');
  if(codeInput) codeInput.value='';
  setCurrencyModalStatus('');
  renderCurrencyDualLists();
  modal.hidden=false;
  modal.classList.add('show');
  modal.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
  codeInput?.focus();
 }
 function closeCurrencyModal(){
  if(currencyModalBusy) return;
  currencyModalPending.clear();
  currencyModalDiscarded.clear();
  const modal=$('madCurrencyModal');
  if(!modal) return;
  modal.classList.remove('show');
  modal.setAttribute('aria-hidden','true');
  modal.hidden=true;
  document.body.classList.remove('modal-open');
  currencyModalSelected.clear();
  setCurrencyModalStatus('');
  currencyModalContext='edit';
 }
 async function validateConfiguredCurrencies(codes){
  const d=await api('/public/currency/options',{headers:BO_AUTH.authHeader(),cache:'no-store'});
  const configured=new Set((Array.isArray(d.rates)?d.rates:[]).filter(row=>Number(row.status)===1 && Number.isFinite(Number(row.rateFromBase)) && Number(row.rateFromBase)>0).map(row=>normalizeCurrencyCode(row.currencyCode)));
  const missing=[...new Set([...codes].map(normalizeCurrencyCode))].filter(code=>!configured.has(code));
  if(missing.length) throw new Error('Currency is not configured on the server: '+missing.join(', ')+'. Then retry.');
  return d;
 }
 async function confirmCurrencyModal(){
  const button=$('madCurrencyModalConfirm');
  if(currencyModalBusy||button?.disabled) return;
  currencyModalBusy=true;
  if(button) button.disabled=true;
  try{
   if(currencyModalContext==='edit' && !currencyModalDraft.has(primaryCurrency())) throw new Error('Keep the current primary currency enabled.');
   const newCodes=[...currencyModalDraft].filter(code=>currencyModalPending.has(code)&&!currencyRowByCode(code));
   if(newCodes.length){
    setCurrencyModalStatus('Saving currencies...');
    const result=await api('/admin/currency/register',{method:'POST',headers:hdr(),body:JSON.stringify({currencyCodes:newCodes})});
    if(!Array.isArray(result?.rates)) throw new Error('Currency registration was not confirmed. Retry Apply.');
    currencyOptions=result.rates.slice();
   }
   const verified=await validateConfiguredCurrencies(currencyModalDraft);
   currencyOptions=verified.rates.slice();
   window.__currencyBase=String(verified.baseCurrency||'MYR').toUpperCase();
  }catch(e){setCurrencyModalStatus(e.message,'error');return;}
  finally{currencyModalBusy=false;if(button) button.disabled=false;}
  if(!$('madCurrencyModal')?.classList.contains('show')) return;
  if(currencyModalContext==='list'){
   listFilterCurrencies.clear();
   currencyModalDraft.forEach(code=>{
    const key=normalizeCurrencyCode(code);
    if(!key) return;
    ensureCurrencyOption(key, currencyRowByCode(key)?.displayName || key);
    listFilterCurrencies.add(key);
   });
   if(!listFilterCurrencies.size) listFilterCurrencies.add('MYR');
   saveListCurrencySelection();
   saveSharedCurrencyCodes(listFilterCurrencies);
   renderCurrencyOptions(primaryCurrency());
   syncFilterOptions();
   apply();
   closeCurrencyModal();
   return;
  }
  // Primary Currency dropdown = Available list only.
  enabledCurrencies.clear();
  currencyModalDraft.forEach(code=>{
   const key=normalizeCurrencyCode(code);
   if(!key) return;
   ensureCurrencyOption(key, currencyRowByCode(key)?.displayName || key);
   enabledCurrencies.add(key);
  });
  renderCurrencyOptions(primaryCurrency());
  closeCurrencyModal();
 }
 function renderCurrencyOptions(preferredCode){
  const sel=$('madEditCurrency');
  if(!sel) return;
  // Globally registered currencies are selectable, but only this merchant's explicitly enabled
  // currencies (plus the selected primary) are included in the save payload.
  [...enabledCurrencies].forEach(code=>{ if(!code) enabledCurrencies.delete(code); });
  [...enabledCurrencies].forEach(code=>{ ensureCurrencyOption(code, currencyRowByCode(code)?.displayName || code); });
  const current=normalizeCurrencyCode(preferredCode||primaryCurrency());
  const ordered=[...new Set([...enabledCurrencies,...activeCurrencyRows().map(row=>normalizeCurrencyCode(row.currencyCode))])].filter(Boolean).sort((a,b)=>a.localeCompare(b));
  if(!ordered.length){
   sel.innerHTML='<option value="">Select currency</option>';
   sel.value='';
   syncCurrencyUnits();
   if(window.BOSelectSync?.one) window.BOSelectSync.one(sel);
   return;
  }
  const preferred=ordered.includes(current)?current:ordered[0];
  sel.innerHTML=ordered.map(code=>'<option value="'+esc(code)+'"'+(code===preferred?' selected':'')+'>'+esc(code)+'</option>').join('');
  if(preferred) sel.value=preferred;
  if(nativeAccounting===true&&editing){sel.disabled=true;sel.title="Native accounting: existing merchant currency cannot be changed. Use Provider currency to browse.";}else{sel.disabled=false;sel.removeAttribute("title");}
  syncCurrencyUnits();
  if(window.BOSelectSync?.one) window.BOSelectSync.one(sel);
  syncProviderCurrencyFilter(true);
 }
 async function loadCurrencies(){
  try{
   const d=await api('/public/currency/options',{headers:BO_AUTH.authHeader(),cache:'no-store'});
   if(!listCurrent())return;
   if(typeof d.nativeAccounting!=='boolean') throw new Error('Currency accounting mode unavailable');
   nativeAccounting=d.nativeAccounting;
   window.__currencyBase=String(d.baseCurrency||'MYR').toUpperCase();
   const localOnly=currencyOptions.filter(x=>x&&x._local);
   currencyOptions=Array.isArray(d.rates)?d.rates.slice():[];
   localOnly.forEach(row=>{
    const code=String(row.currencyCode||'').toUpperCase();
    if(code && !currencyOptions.some(x=>String(x.currencyCode||'').toUpperCase()===code)) currencyOptions.push(row);
   });
   const configured=activeCurrencyRows().map(row=>normalizeCurrencyCode(row.currencyCode));
   const wasFiltered=listFilterCurrencies.size>0;
   [...listFilterCurrencies].forEach(code=>{if(!configured.includes(code)) listFilterCurrencies.delete(code);});
   if(!listFilterCurrencies.size||!wasFiltered) configured.forEach(code=>listFilterCurrencies.add(code));
   if(!enabledCurrencies.size) enabledCurrencies.add(String(d.baseCurrency||'MYR').toUpperCase());
   renderCurrencyOptions();
   syncFilterOptions();
  }catch(e){
   if(!listCurrent())return;
   if(!enabledCurrencies.size) enabledCurrencies.add('MYR');
   renderCurrencyOptions();
  }
 }
 function syncCurrencyUnits(){
  const cur=primaryCurrency()||'—';
  if($('madEditThresholdUnit')) $('madEditThresholdUnit').textContent=cur;
  if($('madEditThresholdLabel')) $('madEditThresholdLabel').textContent='('+cur+')';
  // Billing is charged in MYR only, whatever the merchant's own currency.
  if($('madBillingFeeUnit')) $('madBillingFeeUnit').textContent='MYR';
 }
 function hydrateEnabledCurrencies(b){
  enabledCurrencies.clear();
  const list=Array.isArray(b?.enabledCurrencies)?b.enabledCurrencies:(Array.isArray(b?.currencies)?b.currencies:null);
  if(!list) throw new Error('Merchant enabled currencies could not be loaded; editing stopped to protect existing settings.');
  list.forEach(item=>{
   const code=normalizeCurrencyCode(typeof item==='string'?item:(item?.currencyCode||item?.code||item?.currency));
   if(code){ ensureCurrencyOption(code, currencyRowByCode(code)?.displayName||code); enabledCurrencies.add(code); }
  });
  const primary=normalizeCurrencyCode(b?.currency||'MYR')||'MYR';
  ensureCurrencyOption(primary, currencyRowByCode(primary)?.displayName||primary);
  enabledCurrencies.add(primary);
  renderCurrencyOptions(primary);
 }
 function providerCode(p){ return String(p.code||'').toUpperCase(); }
 function markupRaw(){ return String($('madProviderMarkup')?.value??'').trim(); }
 function markupValue(){ return Number(markupRaw()||0); }
 function appliedMarkupValue(){ const raw=markupRaw(); return (raw===''||raw==='0')?'':raw; }
 function applyMarkupToSelected(){
  const synced=appliedMarkupValue();
  selectableProviders().filter(p=>selectedCodes.has(providerCode(p))).map(providerCode).forEach(code=>{
   if(synced==='') overrideByCode.delete(code);
   else overrideByCode.set(code, synced);
  });
 }
 function providerSupports(p,c){return Array.isArray(p.activeCurrencies)&&p.activeCurrencies.includes(c);}
 function providerFilterCurrency(){return String($('madProviderCurrencyFilter')?.value||primaryCurrency()).toUpperCase();}
 function syncProviderCurrencyFilter(reset=false){
  const sel=$('madProviderCurrencyFilter');if(!sel)return;
  const primary=primaryCurrency();const keep=reset?'':sel.value;
  const units=[...new Set(['MYR','SGD',primary,...platformProviders.flatMap(p=>p.activeCurrencies||[])])].filter(Boolean).sort();
  sel.innerHTML='<option value="">Primary currency ('+esc(primary||'—')+')</option>'+units.map(c=>'<option value="'+esc(c)+'">'+esc(c)+'</option>').join('');
  sel.value=units.includes(keep)?keep:'';
  if(window.BOSelectSync?.one) window.BOSelectSync.one(sel);
  renderCatalog();renderSelected();
 }
 function selectableProviders(){return platformProviders.filter(p=>providerSupports(p,primaryCurrency()));}
 function filteredProviders(){
  const q=providerSearch.trim().toLowerCase(), c=providerFilterCurrency();
  return platformProviders.filter(p=>providerSupports(p,c)&&(!q||providerCode(p).toLowerCase().includes(q)||String(p.name||'').toLowerCase().includes(q)));
 }
 function syncOverrideInputsFromDom(){
  document.querySelectorAll('#madProviderSelectedBody [data-provider-override]').forEach(inp=>{
   const code=String(inp.getAttribute('data-provider-override')||'').toUpperCase();
   if(!code) return;
   const raw=String(inp.value||'').trim();
   if(raw==='') overrideByCode.delete(code);
   else overrideByCode.set(code, raw);
  });
 }
 function updateProviderCounts(){
  const catalogCount=$('madProviderCatalogCount');
  const selectedCount=$('madProviderSelectedCount');
  if(catalogCount) catalogCount.textContent=String(filteredProviders().length);
  if(selectedCount) selectedCount.textContent=String(selectableProviders().filter(p=>selectedCodes.has(providerCode(p))).length);
 }
 function renderCatalog(){
  const out=$('madProviderCatalogList');
  if(!out) return;
  if(out.querySelector('.mac-provider-empty.is-error') && !platformProviders.length) return;
  const rows=filteredProviders();
  if(!rows.length){
   out.innerHTML='<div class="mac-provider-empty">'+(platformProviders.length?'No providers match your search.':'No platform providers configured.')+'</div>';
   updateProviderCounts();
   return;
  }
  out.innerHTML=rows.map(p=>{
   const code=providerCode(p);
   const checked=selectedCodes.has(code);
    const selectable=providerSupports(p,primaryCurrency());
   const name=String(p.name||'').trim();
   const showName=name && name.toUpperCase()!==code;
   return '<button type="button" class="mac-provider-chip'+(checked?' is-selected':'')+'" data-provider-pick="'+esc(code)+'" '+(selectable?'':'disabled title="Choose this currency as Primary Currency to assign"')+' role="listitem" aria-pressed="'+(checked?'true':'false')+'"><b>'+esc(code)+'</b>'+(showName?'<small>'+esc(name)+'</small>':'')+'</button>';
  }).join('');
  updateProviderCounts();
 }
 function renderSelected(){
  const out=$('madProviderSelectedBody');
  if(!out) return;
  const selected=selectableProviders().filter(p=>selectedCodes.has(providerCode(p)));
  if(!selected.length){
   out.innerHTML='<div class="mac-provider-empty">Select providers on the left to configure pricing.</div>';
   updateProviderCounts();
   return;
  }
  out.innerHTML=selected.map(p=>{
   const code=providerCode(p);
   const base=Number(p.settlementCostPercent||0);
   const basis=String(p.settlementCostBasis||'HOUSE_WIN').toUpperCase();
   const ov=overrideByCode.has(code)?overrideByCode.get(code):'';
   const add=String(ov||'').trim()!==''?Number(ov):0;
   const eff=base+Number(add||0);
   const basisLabel=basis==='TURNOVER'?'TO':'GGR';
   return '<article class="mac-provider-selected-card" data-provider-row="'+esc(code)+'" data-base="'+base+'" data-basis="'+esc(basis)+'">'+
    '<div class="mac-provider-selected-title"><b>'+esc(code)+'</b><span class="mac-provider-base-tag" title="Provider base '+base.toFixed(4)+'% · '+(basis==='TURNOVER'?'Turnover':'House Win / GGR')+'">Base '+base.toFixed(2)+'% · '+esc(basisLabel)+'</span></div>'+
    '<div class="mac-provider-selected-fields">'+
    '<label class="mac-provider-override-wrap"><span class="mac-provider-field-label">Override</span><span class="mac-provider-override-control"><input type="number" min="0" max="100" step="0.0001" data-provider-override="'+esc(code)+'" value="'+esc(ov||'')+'" placeholder="—"><span class="mac-provider-override-unit">%</span></span></label>'+
    '<div class="mac-provider-eff-wrap"><span class="mac-provider-field-label">Effective</span><b class="mac-provider-eff" data-provider-effective="'+esc(code)+'">'+eff.toFixed(4)+'%</b></div>'+
    '</div></article>';
  }).join('');
  updateProviderCounts();
 }
 function recalcSelectedEffective(){
  document.querySelectorAll('#madProviderSelectedBody [data-provider-row]').forEach(r=>{
   const code=r.dataset.providerRow;
   const base=Number(r.dataset.base||0);
   const inp=r.querySelector('[data-provider-override]');
   const ovRaw=String(inp?.value||'').trim();
   const add=ovRaw!==''?Number(ovRaw):0;
   const eff=r.querySelector('[data-provider-effective]');
   if(eff) eff.textContent=(base+Number(add||0)).toFixed(4)+'%';
   if(code){
    if(ovRaw==='') overrideByCode.delete(code);
    else overrideByCode.set(code, ovRaw);
   }
  });
 }
 function setProviderSelected(code, on){
  const key=String(code||'').toUpperCase();
  if(!key||!selectableProviders().some(p=>providerCode(p)===key)) return;
  if(on) selectedCodes.add(key);
  else selectedCodes.delete(key);
  renderCatalog();
  renderSelected();
 }
 function selectedProviderPayload(){
  syncOverrideInputsFromDom();
  return selectableProviders()
   .filter(p=>selectedCodes.has(providerCode(p)))
   .map(p=>{
    const code=providerCode(p);
    const ov=overrideByCode.has(code)?overrideByCode.get(code):'';
    return {providerCode:code,defaultChargePercent:Number(ov||0),chargeBasis:String(p.settlementCostBasis||'HOUSE_WIN')};
   });
 }
 function hydrateProviders(d){
  pricingReady=false;
  const list=d?.platformProviders;
  if(!Array.isArray(list)||list.some(p=>!Array.isArray(p.activeCurrencies)))throw new Error("Provider currency catalog unavailable. Reload before saving.");
  platformProviders=(list||[])
   .filter(p=>Number(p.status??1)===1)
   .map(p=>({
    code:p.code,
    name:p.name,
    activeCurrencies:Array.isArray(p.activeCurrencies)?p.activeCurrencies.map(c=>String(c).toUpperCase()):[],
    settlementCostPercent:p.settlementCostPercent??p.settlement_cost_percent??0,
    settlementCostBasis:p.settlementCostBasis||p.settlement_cost_basis||'HOUSE_WIN'
   }))
   .sort((a,b)=>String(a.code||'').localeCompare(String(b.code||'')));
  selectedCodes.clear();
  initialSelectedCodes.clear();
  overrideByCode.clear();
  const assigned=new Map((d.providers||[]).map(x=>[String(x.providerCode||'').toUpperCase(),x]));

  platformProviders.forEach(p=>{
   const code=providerCode(p);
   const bp=assigned.get(code);
   const checked=!!bp && Number(bp.enabled??1)===1 && String(bp.ownership||'PLATFORM').toUpperCase()==='PLATFORM';
   if(!checked) return;
   selectedCodes.add(code);initialSelectedCodes.add(code);
   if(bp.chargeBasis) p.settlementCostBasis=bp.chargeBasis;
   if(bp.defaultChargePercent!=null) overrideByCode.set(code,String(bp.defaultChargePercent));
  });
  if($('madProviderSearch')) $('madProviderSearch').value='';
  providerSearch='';
  pricingReady=true;
  syncProviderCurrencyFilter(true);
  initialPricingSnapshot=JSON.stringify(providerPricingPayload());
 }

 function providerPricingPayload(){return {providerMarkupPercent:markupValue(),pricingCurrency:primaryCurrency(),pricingCatalogCodes:selectableProviders().map(providerCode),pricingRemovedCodes:selectableProviders().map(providerCode).filter(code=>initialSelectedCodes.has(code)&&!selectedCodes.has(code)),providers:selectedProviderPayload()};}
 function merchantEditPayload(){
  return {id:+$('madEditId').value,code:$('madEditCode').value,name:$('madEditName').value.trim(),primaryDomain:$('madEditDomain').value.trim(),currency:($('madEditCurrency').value||'').trim()||'MYR',enabledCurrencies:[...enabledCurrencies].filter(Boolean).sort(),frontendRoot:$('madEditFrontendRoot').value.trim(),creditMode:$('madEditCreditMode').value,status:+$('madEditStatus').value,domainAliases:($('madEditAliases')?.value||'').trim(),lowCreditThreshold:Number($('madEditThreshold')?.value||0),providerMarkupPercent:Number($('madProviderMarkup').value||0)};
 }
 function featurePayload(){return {socialPluginEnabled:$('madFeatureSocialPlugin')?.value==='1'?1:0,leaderboardEnabled:$('madFeatureLeaderboard')?.value==='1'?1:0,vipEnabled:$('madFeatureVip')?.value==='1'?1:0};}
 function configureMasterAccount(m,b){
  if(!m||(!(Number(m.id)>0&&m.username)&&m.exists!==false))throw new Error('Master account information unavailable. Reload before editing.');
  originalMaster=m?.id?m:null;editingMaster=originalMaster;
  existingMasterCandidates=masterEditable&&Array.isArray(m?.existingAccounts)?m.existingAccounts.filter(x=>x&&x.id&&x.username):[];
  const select=$('madExistingMaster'),username=$('madViewMaster'),hint=$('madMasterAccountHint');
  const choose=masterEditable&&!originalMaster&&existingMasterCandidates.length>0;
  if(select){select.hidden=!choose;select.disabled=!choose;select.innerHTML='<option value="">Select an existing account or create new</option>'+existingMasterCandidates.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.username+(Number(x.status)===0?' (inactive)':''))+'</option>').join('');}
  username.value=originalMaster?.username||'';username.readOnly=!masterEditable||!!originalMaster;
  username.placeholder=originalMaster||!masterEditable?'':'Enter username only to create a new account';
  if(hint)hint.textContent=originalMaster?'Existing account: change role without entering a password.':choose?'Select an existing account to assign owner access without resetting credentials.':'No master account exists. Credentials are required only to create one.';
 }
 function applyMasterAccountPermission(reason=''){
  const username=$('madViewMaster'),select=$('madExistingMaster'),hint=$('madMasterAccountHint');
  if(username){username.readOnly=!masterEditable||!!editingMaster; if(!masterEditable)username.placeholder='';}
  if(select){select.hidden=!masterEditable||!!originalMaster||!existingMasterCandidates.length;select.disabled=select.hidden;}
  ['madEditMasterRole','madEditMasterPassword','madEditMasterPasswordConfirm','madEditGeneratePassword'].forEach(id=>{const el=$(id);if(el)el.disabled=!masterEditable;});
  document.querySelectorAll('#madEditWorkspace [data-toggle-password]').forEach(btn=>{btn.disabled=!masterEditable;});
  if(!masterEditable&&hint)hint.textContent=reason||'Merchant master account changes require Roles & Permissions access.';
  if(window.BOSelectSync?.one&&$('madEditMasterRole'))window.BOSelectSync.one($('madEditMasterRole'));
 }
 $('madExistingMaster')?.addEventListener('change',()=>{
  if(!masterEditable||originalMaster)return;
  const selected=existingMasterCandidates.find(x=>String(x.id)===$('madExistingMaster').value)||null;
  editingMaster=selected;
  $('madViewMaster').value=selected?.username||'';$('madViewMaster').readOnly=!!selected;
  $('madEditMasterPassword').value='';$('madEditMasterPasswordConfirm').value='';
 });
 async function saveProviderPricing(id){const payload=providerPricingPayload();if(JSON.stringify(payload)===initialPricingSnapshot)return;await api('/admin/merchants/'+id+'/provider-pricing',{method:'POST',headers:hdr(),body:JSON.stringify(payload)});}
 async function loadFeatureAccess(id){
  const defaults={socialPluginEnabled:0,leaderboardEnabled:1,vipEnabled:1};
  const d=await api('/admin/merchants/'+encodeURIComponent(id)+'/features',{headers:hdr()});
  editingFeatureAccess=Object.assign({},defaults,d||{});
  if($('madFeatureSocialPlugin')) $('madFeatureSocialPlugin').value=Number(editingFeatureAccess.socialPluginEnabled)===1?'1':'0';
  if($('madFeatureLeaderboard')) $('madFeatureLeaderboard').value=Number(editingFeatureAccess.leaderboardEnabled)===1?'1':'0';
  if($('madFeatureVip')) $('madFeatureVip').value=Number(editingFeatureAccess.vipEnabled)===1?'1':'0';
 }
 async function saveFeatureAccess(id){
  const payload=featurePayload();
  if(Object.keys(payload).every(k=>Number(editingFeatureAccess[k])===payload[k]))return;
  const d=await api('/admin/merchants/'+encodeURIComponent(id)+'/features',{method:'POST',headers:hdr(),body:JSON.stringify(payload)});
  editingFeatureAccess=Object.assign({},payload,d||{});
 }
 /* Billing Cycle: the merchant's recurring fee. It has its own endpoint, like Feature Access,
    so a server without it leaves the merchant save untouched:
    GET/POST /admin/merchants/{id}/billing  {billingStartDate:'YYYY-MM-DD'|null, billingCycle:'MONTHLY'|'FIRST_OF_MONTH'|'QUARTERLY'|'YEARLY', billingFee:number|null}.
    Monthly: every due date is counted from the start date itself and clamped to the month's last day:
    a 31 Jan start bills 28 Feb, then 31 Mar (adding a month to the previous due date would drift).
    1st Of Month: due on the 1st of every month, from the first 1st on or after the start date.
    Quarterly / Yearly: every 3 / 12 months from the start date, clamped the same way. */
 const BILLING_CYCLES=['MONTHLY','FIRST_OF_MONTH','QUARTERLY','YEARLY'];
 // Months between due dates. Quarterly / Yearly count from the start date like Monthly (31 Jan → 30 Apr → 31 Jul).
 const BILLING_STEP={MONTHLY:1,FIRST_OF_MONTH:1,QUARTERLY:3,YEARLY:12};
 // Which default price (Merchants list → Monthly Price) a merchant on each cycle pays when its fee is empty.
 const BILLING_DEFAULT_KEY={MONTHLY:'price',FIRST_OF_MONTH:'price',QUARTERLY:'quarterlyPrice',YEARLY:'yearlyPrice'};
 let billingSupported=false, initialBillingSnapshot='';
 const billingTr=s=>(window.MainI18n&&typeof window.MainI18n.translate==='function')?window.MainI18n.translate(s):s;
 function billingDue(start,cycle){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(start||''));if(!m)return null;
  let y=+m[1],mo=+m[2]-1,day=+m[3];
  // 1st Of Month: bills on the 1st; a start that is not the 1st first bills on the next month's 1st.
  if(cycle==='FIRST_OF_MONTH'){if(day!==1)mo++;day=1;}
  const step=BILLING_STEP[cycle]||1;
  const now=new Date(),today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  const at=k=>{const t=mo+k*step,yy=y+Math.floor(t/12),mm=((t%12)+12)%12;return new Date(yy,mm,Math.min(day,new Date(yy,mm+1,0).getDate()));};
  let k=0,d=at(0);while(d<today&&k<2400){k++;d=at(k);}
  const p=n=>String(n).padStart(2,'0');
  return {date:d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate()),days:Math.round((d-today)/86400000)};
 }
 function renderBilling(){
  const next=$('madBillingNext'),left=$('madBillingLeft');if(!next)return;
  const due=billingDue($('madBillingStart')?.value,$('madBillingCycle')?.value);
  next.value=due?due.date:'';
  if(left){left.hidden=!due;left.textContent=!due?'':due.days===0?billingTr('Due today'):due.days===1?billingTr('In 1 day'):billingTr('In {n} days').replace('{n}',due.days);}
 }
 // An empty Fee per Cycle is sent as null: the merchant pays the default Monthly Price.
 function billingPayload(){const fee=String($('madBillingFee')?.value??'').trim();return {billingStartDate:$('madBillingStart')?.value||null,billingCycle:$('madBillingCycle')?.value||'MONTHLY',billingFee:fee===''?null:Number(fee)};}
 function validateBilling(){
  if(!billingSupported){if(JSON.stringify(billingPayload())!==initialBillingSnapshot)throw new Error('Billing cycle cannot be saved yet because the server does not support it. Undo the billing change to save the rest.');return;}
  const fee=billingPayload().billingFee;
  if(fee!==null&&(!Number.isFinite(fee)||fee<0))throw new Error('Fee per Cycle must be a valid non-negative amount.');
 }
 async function loadBilling(id){
  let d=null;
  try{d=await api('/admin/merchants/'+encodeURIComponent(id)+'/billing',{headers:hdr(),cache:'no-store'});billingSupported=true;}catch(e){billingSupported=false;}
  d=d||{};
  const start=$('madBillingStart'),cycle=$('madBillingCycle'),fee=$('madBillingFee'),note=$('madBillingNote');
  if(start)billingDate.set(/^\d{4}-\d{2}-\d{2}/.test(String(d.billingStartDate||''))?String(d.billingStartDate).slice(0,10):'',true);
  if(cycle){cycle.value=BILLING_CYCLES.includes(d.billingCycle)?d.billingCycle:'MONTHLY';if(window.BOSelectSync?.one)window.BOSelectSync.one(cycle);}
  if(fee){const n=d.billingFee==null||d.billingFee===''?NaN:Number(d.billingFee);fee.value=Number.isFinite(n)?String(n):'';}
  if(note){note.hidden=billingSupported;note.textContent=billingSupported?'':'Billing is not available on the server yet, so these fields cannot be saved.';}
  renderBilling();
  initialBillingSnapshot=JSON.stringify(billingPayload());
 }
 async function saveBilling(id){
  if(!billingSupported)return;
  const payload=billingPayload();if(JSON.stringify(payload)===initialBillingSnapshot)return;
  await api('/admin/merchants/'+encodeURIComponent(id)+'/billing',{method:'POST',headers:hdr(),body:JSON.stringify(payload)});
  initialBillingSnapshot=JSON.stringify(payload);
 }
 /* Billing Start Date: the project's own single-date calendar (same markup and behaviour as
    Merchant Settlement's Payment Date), not the browser's native date picker. The value lives
    in the hidden #madBillingStart input as YYYY-MM-DD; '' means "not billed yet". Today is filled amber
    while nothing is chosen; clicking the chosen day again clears the date. */
 function setupBillingDate(onChange){
  const input=$('madBillingStart'),trigger=$('madBillingStartTrigger'),pop=$('madBillingStartPicker'),label=$('madBillingStartLabel');
  if(!input||!trigger||!pop)return {set(){}};
  const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const pad=n=>String(n).padStart(2,'0'),ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  const st={view:new Date(),mode:'days',yearStart:new Date().getFullYear()-5};
  function set(v,silent){
   input.value=/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))?String(v):'';
   const a=input.value.split('-');
   if(label)label.textContent=input.value?a[2]+' '+billingTr(MONTHS[+a[1]-1])+' '+a[0]:billingTr('Select date');
   trigger.classList.toggle('is-empty',!input.value);
   if(!silent)onChange();
  }
  function close(){pop.classList.remove('show');trigger.setAttribute('aria-expanded','false');}
  function render(){
   const y=st.view.getFullYear(),m=st.view.getMonth();
   $('madBillingCalMonth').innerHTML=billingTr(MONTHS[m])+' <i class="bi bi-chevron-down"></i>';
   $('madBillingCalYear').innerHTML=y+' <i class="bi bi-chevron-down"></i>';
   $('madBillingCalMonthGrid').innerHTML=MONTHS.map((n,i)=>'<button type="button" data-billing-month="'+i+'" class="'+(i===m?'active':'')+'">'+billingTr(n)+'</button>').join('');
   $('madBillingCalYearGrid').innerHTML=Array.from({length:12},(_,i)=>st.yearStart+i).map(v=>'<button type="button" data-billing-year="'+v+'" class="'+(v===y?'active':'')+'">'+v+'</button>').join('');
   $('madBillingCalMonthGrid').classList.toggle('show',st.mode==='months');
   $('madBillingCalYearGrid').classList.toggle('show',st.mode==='years');
   $('madBillingCalDayView').classList.toggle('hide',st.mode!=='days');
   const start=new Date(y,m,1).getDay(),total=new Date(y,m+1,0).getDate(),prevLast=new Date(y,m,0).getDate();
   const now=ymd(new Date());
   $('madBillingCalDays').classList.toggle('has-selection',!!input.value);
   let html='';
   for(let i=0;i<start;i++)html+='<button type="button" class="muted" disabled>'+(prevLast-start+i+1)+'</button>';
   for(let d=1;d<=total;d++){const v=ymd(new Date(y,m,d)),on=v===input.value;html+='<button type="button" data-billing-day="'+v+'" class="'+[on?'selected':'',v===now?'is-today':''].join(' ').trim()+'" aria-pressed="'+on+'"'+(v===now?' aria-current="date"':'')+'>'+d+'</button>';}
   for(let i=1;i<=42-(start+total);i++)html+='<button type="button" class="muted" disabled>'+i+'</button>';
   $('madBillingCalDays').innerHTML=html;
  }
  trigger.addEventListener('click',e=>{
   e.preventDefault();e.stopPropagation();
   if(pop.classList.contains('show')){close();return;}
   const d=input.value?new Date(input.value+'T00:00:00'):new Date();
   st.view=new Date(d.getFullYear(),d.getMonth(),1);st.mode='days';st.yearStart=d.getFullYear()-5;
   render();pop.classList.add('show');trigger.setAttribute('aria-expanded','true');
  });
  pop.addEventListener('keydown',e=>{if(e.key==='Escape'){close();trigger.focus();}});
  pop.addEventListener('click',e=>{
   e.stopPropagation();
   const b=e.target.closest('button');if(!b||b.disabled)return;
   const step=b.id==='madBillingCalPrev'?-1:b.id==='madBillingCalNext'?1:0;
   if(step){if(st.mode==='years')st.yearStart+=12*step;else st.view=new Date(st.view.getFullYear(),st.view.getMonth()+step,1);render();return;}
   if(b.id==='madBillingCalMonth'){st.mode=st.mode==='months'?'days':'months';render();return;}
   if(b.id==='madBillingCalYear'){st.mode=st.mode==='years'?'days':'years';render();return;}
   if(b.dataset.billingMonth!=null){st.view=new Date(st.view.getFullYear(),+b.dataset.billingMonth,1);st.mode='days';render();return;}
   if(b.dataset.billingYear!=null){st.view=new Date(+b.dataset.billingYear,st.view.getMonth(),1);st.mode='days';render();return;}
   if(b.dataset.billingDay){set(b.dataset.billingDay===input.value?'':b.dataset.billingDay);close();}
  });
  listen(document,'click',e=>{if(!e.target.closest('.mac-billing-date'))close();});
  set(input.value,true);
  return {set};
 }
 const billingDate=setupBillingDate(renderBilling);
 $('madBillingCycle')?.addEventListener('change',()=>{renderBilling();renderMonthlyPriceCap();});

 /* Monthly Price (list toolbar → modal): the default fee every merchant pays, one per billing
    cycle (month / quarter / year), always in MYR (the only currency billed). A merchant whose Fee per
    Cycle is empty pays the default for its cycle (Monthly and 1st Of Month both pay the monthly one);
    one with its own fee is listed under Custom Prices and can be put back on the default.
    A new price applies on save: a merchant who has not paid yet pays the new price, a merchant who
    has already paid pays it from the next payment.
    GET  /admin/merchants/monthly-price → {price, quarterlyPrice, yearlyPrice,
                                           overrides:[{merchantId,code,name,cycle,fee}],
                                           history:[{changedAt,changedBy,cycle,oldPrice,newPrice}]}
         (price is the monthly one; a missing cycle means MONTHLY)
    POST /admin/merchants/monthly-price {price, quarterlyPrice, yearlyPrice} → the same shape
    POST /admin/merchants/{id}/monthly-price/reset → that merchant pays the default again.
    Without the endpoint the modal still opens, says so, and cannot save. */
 const MP_PATH='/admin/merchants/monthly-price';
 let mp=null,mpSupported=false,mpBusy=false;
 // Fixed "10 Sep 2026" form: the browser's en-GB short month gives "Sept", which the Chinese date translation does not match.
 const MP_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 const mpDay=v=>{const d=parseDate(v);return d?String(d.getDate()).padStart(2,'0')+' '+MP_MON[d.getMonth()]+' '+d.getFullYear():'-';};
 const MP_FIELDS=[{key:'price',input:'madMonthlyPriceInput'},{key:'quarterlyPrice',input:'madQuarterlyPriceInput'},{key:'yearlyPrice',input:'madYearlyPriceInput'}];
 const MP_UNIT={MONTHLY:'/ month',FIRST_OF_MONTH:'/ month',QUARTERLY:'/ quarter',YEARLY:'/ year'};
 const MP_CYCLE_NAME={MONTHLY:'Monthly',FIRST_OF_MONTH:'1st Of Month',QUARTERLY:'Quarterly',YEARLY:'Yearly'};
 const mpCycle=c=>MP_UNIT[String(c||'').toUpperCase()]?String(c).toUpperCase():'MONTHLY';
 const mpNum=v=>v!=null&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
 const mpPriceText=(key='price')=>{const n=mpNum(mp?.[key]);return n==null?'':'MYR '+money(n);};
 function mpStatus(msg,type){const el=$('madMonthlyPriceStatus');if(!el)return;el.textContent=msg?billingTr(msg):'';el.className='mad-mp-status'+(type?' is-'+type:'');}
 function renderMonthlyPriceCap(){
  const t=mpPriceText(),cap=$('madMonthlyPriceCap');
  if(cap){cap.hidden=!t;cap.textContent=t;}
  // The edit form's Fee per Cycle shows the default for the cycle chosen there.
  // The grey hint is the default amount alone: the field is ~110px wide at common screen sizes and
  // "Default (54,000.00)" did not fit (the MYR box beside it already shows the currency). The hover
  // text says what an empty fee means.
  const fee=$('madBillingFee'),dn=mpNum(mp?.[BILLING_DEFAULT_KEY[$('madBillingCycle')?.value]||'price']),d=dn==null?'':money(dn);
  if(fee){fee.placeholder=d||billingTr('Default price');fee.title=d?billingTr('Leave empty to use the default price: {price}').replace('{price}','MYR '+d):billingTr('Leave empty to use the default price');}
 }
 function renderMonthlyPriceCustom(){
  const list=$('madMonthlyPriceCustomList'),count=$('madMonthlyPriceCustomCount');if(!list)return;
  const custom=Array.isArray(mp?.overrides)?mp.overrides:[];
  if(count)count.textContent=String(custom.length);
  list.innerHTML=custom.length?custom.map(o=>{
   const code=o.code||o.name||('#'+o.merchantId),name=o.name&&o.name!==code?o.name:'';
   return `<div class="mad-mp-row"><span class="mad-mp-who"><b>${esc(code)}</b>${name?`<small>${esc(name)}</small>`:''}</span><span class="mad-mp-amt">MYR ${esc(money(o.fee))} <small>${esc(billingTr(MP_UNIT[mpCycle(o.cycle)]))}</small></span><button type="button" class="mad-mp-reset" data-mad-mp-reset="${esc(o.merchantId)}">${esc(billingTr('Use Default'))}</button></div>`;
  }).join(''):`<p class="mad-mp-empty">${esc(billingTr(mpSupported?'Every merchant pays the default price.':'Not available yet.'))}</p>`;
 }
 function renderMonthlyPriceModal(){
  MP_FIELDS.forEach(f=>{const input=$(f.input),n=mpNum(mp?.[f.key]);if(input)input.value=n==null?'':n.toFixed(2);});
  renderMonthlyPriceCustom();
  const hist=$('madMonthlyPriceHistory');
  if(hist){
   const rowsH=Array.isArray(mp?.history)?mp.history:[];
   hist.innerHTML=rowsH.length?rowsH.map(h=>`<li><span class="mad-mp-when"><b>${esc(mpDay(h.changedAt))} <span class="mad-mp-cyc">${esc(billingTr(MP_CYCLE_NAME[mpCycle(h.cycle)]))}</span></b><small>${esc(h.changedBy||'-')}</small></span><span class="mad-mp-change">${h.oldPrice==null||h.oldPrice===''?esc(billingTr('First set'))+' ':'MYR '+esc(money(h.oldPrice))+' → '}<b>MYR ${esc(money(h.newPrice))}</b></span></li>`).join(''):`<li class="mad-mp-empty">${esc(billingTr(mpSupported?'No changes yet.':'Not available yet.'))}</li>`;
  }
  const note=$('madMonthlyPriceNote');
  if(note){note.hidden=mpSupported;note.textContent=mpSupported?'':billingTr('Monthly Price is not available on the server yet, so it cannot be saved.');}
  const save=$('madMonthlyPriceSave');if(save)save.disabled=!mpSupported||mpBusy;
 }
 async function loadMonthlyPrice(){
  try{mp=(await api(MP_PATH,{headers:hdr(),cache:'no-store'}))||{};mpSupported=true;}catch(e){mp=null;mpSupported=false;}
  renderMonthlyPriceCap();
 }
 async function openMonthlyPrice(){
  const box=$('madMonthlyPriceModal');if(!box||!box.hidden)return;
  box.hidden=false;box.classList.add('show');box.setAttribute('aria-hidden','false');document.body.classList.add('modal-open');
  renderMonthlyPriceModal();mpStatus('Loading...');
  await loadMonthlyPrice();
  if(box.hidden)return;
  mpStatus('');renderMonthlyPriceModal();$('madMonthlyPriceInput')?.focus();
 }
 function closeMonthlyPrice(){
  const box=$('madMonthlyPriceModal');if(mpBusy||!box||box.hidden)return;
  box.classList.remove('show');box.setAttribute('aria-hidden','true');box.hidden=true;
  document.body.classList.remove('modal-open');mpStatus('');
  $('madMonthlyPriceBtn')?.focus();
 }
 async function saveMonthlyPrice(){
  if(mpBusy||!mpSupported)return;
  // All three are required: every cycle needs a default for merchants without their own fee.
  const body={};
  for(const f of MP_FIELDS){
   const raw=String($(f.input)?.value??'').trim(),n=Number(raw);
   if(raw===''||!Number.isFinite(n)||n<0){mpStatus('Enter a valid non-negative price.','error');$(f.input)?.focus();return;}
   body[f.key]=Math.round(n*100)/100;
  }
  mpBusy=true;const save=$('madMonthlyPriceSave');if(save)save.disabled=true;mpStatus('Saving...');
  try{
   const d=await api(MP_PATH,{method:'POST',headers:hdr(),body:JSON.stringify(body)});
   mp=d&&typeof d==='object'?d:Object.assign({},mp,body);
   renderMonthlyPriceCap();mpBusy=false;closeMonthlyPrice();
  }catch(e){mpStatus(e.message,'error');}
  finally{mpBusy=false;if(save)save.disabled=!mpSupported;}
 }
 async function resetMonthlyPriceCustom(btn){
  const id=btn.getAttribute('data-mad-mp-reset');if(!id||mpBusy||!mpSupported)return;
  // Two clicks: the first turns the button into "Confirm", so one stray click does not drop a price.
  if(btn.dataset.armed!=='1'){btn.dataset.armed='1';btn.classList.add('is-armed');btn.textContent=billingTr('Confirm');return;}
  mpBusy=true;btn.disabled=true;
  try{
   await api('/admin/merchants/'+encodeURIComponent(id)+'/monthly-price/reset',{method:'POST',headers:hdr()});
   if(mp)mp.overrides=(mp.overrides||[]).filter(o=>String(o.merchantId)!==String(id));
   mpStatus('Merchant now pays the default price.','success');
  }catch(e){mpStatus(e.message,'error');}
  finally{mpBusy=false;renderMonthlyPriceCustom();}
 }
 $('madMonthlyPriceBtn')?.addEventListener('click',openMonthlyPrice);
 $('madMonthlyPriceSave')?.addEventListener('click',saveMonthlyPrice);
 MP_FIELDS.forEach(f=>$(f.input)?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();saveMonthlyPrice();}}));
 $('madMonthlyPriceModal')?.addEventListener('click',e=>{
  const reset=e.target.closest('[data-mad-mp-reset]');if(reset){resetMonthlyPriceCustom(reset);return;}
  // Close on the X / Cancel, or a click on the dimmed area outside the panel.
  if(e.target===e.currentTarget||e.target.closest('[data-mad-mp-close]'))closeMonthlyPrice();
 });
 loadMonthlyPrice();
 async function open(id){if(merchantOpening||merchantSaving)return;merchantOpening=true;try{const d=await api('/admin/merchants/'+id,{headers:BO_AUTH.authHeader()}),b=d.brand||d;if(!listCurrent())return;if(!b||Number(b.id)!==Number(id))throw new Error('Merchant identity mismatch');if(d.canEditMerchant!==true)throw new Error('Merchant Management permission required');masterEditable=d.canManageMasterAccount===true;detail=d;editing=b;const deployLink=$('madEditDeploymentLink');if(deployLink){deployLink.hidden=!canViewDeployment();deployLink.href=deploymentHref(id);}await loadFeatureAccess(id);await loadBilling(id);const m=d.masterAccount;if(!listCurrent())return;$('madEditId').value=b.id;$('madEditCode').value=b.code||'';$('madEditName').value=b.name||'';$('madEditDomain').value=b.primaryDomain||'';$('madEditAliases').value=b.domainAliases||'';hydrateEnabledCurrencies({...b,enabledCurrencies:d.enabledCurrencies??b.enabledCurrencies??d.currencyContext?.enabledCurrencies});$('madEditFrontendRoot').value=b.frontendRoot||'';$('madEditCreditMode').value=b.creditMode||'WHOLE';$('madEditStatus').value=String(b.status??1);const thr=Number(b.lowCreditThreshold||0);if($('madEditThreshold'))$('madEditThreshold').value=Number.isFinite(thr)?thr:0;configureMasterAccount(m,b);const masterRoleError=await loadEditMasterRoles(editingMaster,b,rows.find(r=>r&&Number(r.id)===Number(id))||null);if(!listCurrent())return;$('madViewCreatedBy').value=b.createdByName||b.createdByUsername||m?.createdByName||'Legacy / Migration';hydrateAuditMeta(b,m);if($('madViewCreditBalance'))$('madViewCreditBalance').value=money(b.creditBalance);const passA=$('madEditMasterPassword'),passB=$('madEditMasterPasswordConfirm');if(passA){passA.type='password';passA.value='';}if(passB){passB.type='password';passB.value='';}document.querySelectorAll('#madEditWorkspace [data-toggle-password]').forEach(btn=>{const icon=btn.querySelector('i');if(icon)icon.className='bi bi-eye-slash';btn.setAttribute('aria-pressed','false');btn.setAttribute('aria-label',btn.getAttribute('data-toggle-password')==='madEditMasterPasswordConfirm'?'Show confirm password':'Show password');});applyMasterAccountPermission(masterRoleError);$('madProviderMarkup').value=Number(b.providerMarkupPercent||0);hydrateProviders(d);initialMerchantSnapshot=JSON.stringify(merchantEditPayload());$('madEditFormStatus').textContent='';if(listWorkspace){listWorkspace.hidden=true;listWorkspace.setAttribute('aria-hidden','true');}if(editWorkspace){editWorkspace.hidden=false;editWorkspace.setAttribute('aria-hidden','false');}document.body.classList.add('mad-editing');setPageChrome(true);window.scrollTo({top:0,behavior:'smooth'});}catch(e){if(window.BO_DIALOG?.alert)BO_DIALOG.alert(e.message,{title:'Unable to Load Merchant',type:'error'});else alert(e.message)}finally{merchantOpening=false;}}
 function close(){if(merchantSaving)return;if(editWorkspace){editWorkspace.hidden=true;editWorkspace.setAttribute('aria-hidden','true');}if(listWorkspace){listWorkspace.hidden=false;listWorkspace.setAttribute('aria-hidden','false');}document.body.classList.remove('mad-editing');editingMaster=null;originalMaster=null;existingMasterCandidates=[];masterEditable=false;initialMerchantSnapshot="";editing=null;pricingReady=false;setPageChrome(false);}
 // Merchant master roles are reusable platform role templates (one role can serve many brands;
 // tenant isolation still comes from admin_user.brand_id), so this mirrors the create form's
 // selector and never offers ROOT/MASTER/MAIN executive roles.
 async function loadEditMasterRoles(master, brand, row){
  const sel=$('madEditMasterRole');
  if(!sel) return;
  // A role is identified by its persisted ID, never by a display name or a shared role type.
  const currentId=master&&master.roleId!=null?String(master.roleId):'';
  const currentType=String((master&&(master.roleType||master.role))||'').toUpperCase();
  let use=[], roleError='';
  if(masterEditable){
   try{
    const catalog=await api('/admin/merchants/'+encodeURIComponent(brand.id)+'/master-roles',{headers:BO_AUTH.authHeader(),cache:'no-store'});
    if(!Array.isArray(catalog))throw new Error('Role catalog unavailable');
    use=catalog.filter(r=>{
     const type=String(r.roleType||r.type||'').toUpperCase();
     return (r.brandId==null||r.brandId==='')&&Number(r.status)===1&&type==='BRAND_OWNER';
    });
   }catch(e){
    masterEditable=false;
    roleError='Merchant master roles could not be loaded. Merchant details can still be edited; reload before changing the master account.';
   }
  }
  const items=use.map(r=>{
   const id=r.id!=null&&r.id!==''?String(r.id):'';
   return {id,type:String(r.roleType||r.type||'BRAND_OWNER').toUpperCase(),label:String(r.name||r.code||'Brand Owner')};
  });
  let match=items.find(o=>o.id&&o.id===currentId)||null;
  if(!match&&currentId){
   items.unshift({id:currentId,type:currentType||'BRAND_OWNER',label:String(master?.roleName||brand?.masterRoleName||row?.masterRoleName||currentId)+' (current)'});
   match=items[0];
  }
  if(!match){items.unshift({id:'',type:'',label:'Select role'});match=items[0];}
  sel.innerHTML=items.map(o=>'<option value="'+esc(o.id)+'" data-role-type="'+esc(o.type)+'"'+
   (o===match?' selected':'')+'>'+esc(o.label)+'</option>').join('');
  if(window.BOSelectSync?.one)window.BOSelectSync.one(sel);
  return roleError;
 }

 document.querySelectorAll('[data-mad-status]').forEach(btn=>{
  btn.addEventListener('click',()=>{
   status=btn.getAttribute('data-mad-status')||'all';
   document.querySelectorAll('[data-mad-status]').forEach(b=>{
    const on=b===btn;
    b.classList.toggle('is-active',on);
    b.setAttribute('aria-pressed',on?'true':'false');
   });
   if(status!=='suspended'&&status!=='all') clearMerchantSelection();
   apply();
  });
 });
 search?.addEventListener('input',apply);
 roleFilter?.addEventListener('change',apply);
 currencyFilter?.addEventListener('change',apply);
 resetBtn?.addEventListener('click',()=>{
  if(search) search.value='';
  if(roleFilter) roleFilter.value='';
  if(currencyFilter) currencyFilter.value='';
  status='active';
  document.querySelectorAll('[data-mad-status]').forEach(b=>{
   const on=b.getAttribute('data-mad-status')==='active';
   b.classList.toggle('is-active',on);
   b.setAttribute('aria-pressed',on?'true':'false');
  });
  clearMerchantSelection();
  apply();
 });
 $('madPager')?.addEventListener('click',e=>{const b=e.target.closest('[data-page]');if(b && !b.disabled){page=+b.dataset.page;render()}});
 pageSizeEl?.addEventListener('change',()=>{
  autoPageSize=null;
  page=1;
  render();
 });
 listen(window,'resize',()=>{
  if(!listCurrent()||!pageSizeEl||!isAutoPageSize(pageSizeEl.value)) return;
  autoPageSize=null;
  render();
 });
 body?.addEventListener('change',e=>{
  const input=e.target.closest&&e.target.closest('[data-merchant-select]');
  if(!input) return;
  const id=String(input.getAttribute('data-merchant-select')||'');
  if(!id) return;
  if(input.checked) selectedMerchantIds.add(id);
  else selectedMerchantIds.delete(id);
  syncSelectionUi();
 });
 selectAllInput?.addEventListener('change',()=>{
  const ids=selectableIdsOnPage();
  if(selectAllInput.checked) ids.forEach(id=>selectedMerchantIds.add(id));
  else ids.forEach(id=>selectedMerchantIds.delete(id));
  body.querySelectorAll('[data-merchant-select]').forEach(el=>{ el.checked=selectAllInput.checked; });
  syncSelectionUi();
 });
 bulkDeleteBtn?.addEventListener('click',()=>deleteMerchantsByIds([...selectedMerchantIds]));
 body?.addEventListener('click',e=>{
  const merchantLink=e.target.closest('[data-report-merchant-provider]');
  if(merchantLink){
   const u=new URL('main_provider_report.html',location.href);
   u.searchParams.set('merchant',merchantLink.getAttribute('data-report-merchant-provider'));
   location.href=u.toString();
   return;
  }
  const loginAs=e.target.closest('[data-login-as-merchant]');
  if(loginAs){window.BO_LOGIN_AS?.begin('merchant',loginAs.dataset.loginAsMerchant);return;}
  const playerReset=e.target.closest('[data-player-reset]');
  if(playerReset){ const merchant=rows.find(r=>String(r.id)===playerReset.dataset.playerReset); if(merchant) openPlayerReset(merchant); return; }
  const viewBtn=e.target.closest('[data-view]');
  if(viewBtn){ open(viewBtn.dataset.view); return; }

  const creditBtn=e.target.closest('[data-credit]');
  if(creditBtn){ openCredit(creditBtn.dataset.credit); return; }

  const resetBtnEl=e.target.closest('[data-reset-pass]');
  if(resetBtnEl){ openResetPassword(resetBtnEl.dataset.resetPass); return; }

  const deleteBtn=e.target.closest('[data-delete]');
  if(deleteBtn){ deleteMerchantsByIds([deleteBtn.dataset.delete]); return; }

  const chipBtn=e.target.closest('[data-merchant-status-toggle]');
  if(chipBtn){
   if(chipBtn.disabled||chipBtn.classList.contains('is-saving')) return;
   updateMerchantStatus(chipBtn.getAttribute('data-merchant-status-toggle'), chipBtn.getAttribute('data-next-status'), chipBtn);
  }
 });
 document.querySelectorAll('[data-mad-close-edit]').forEach(b=>b.onclick=close);
 document.querySelectorAll('[data-mad-close-credit]').forEach(b=>b.onclick=closeCredit);
 document.querySelectorAll('[data-mad-close-pass]').forEach(b=>b.addEventListener('click',closeResetPassword));
 $('madCreditModal')?.addEventListener('click',e=>{ if(e.target===$('madCreditModal')) closeCredit(); });
 $('madResetPasswordModal')?.addEventListener('click',e=>{ if(e.target===$('madResetPasswordModal')) closeResetPassword(); });
 $('madCreditForm')?.addEventListener('click',e=>{
  const btn=e.target.closest('[data-credit-action]');
  if(!btn) return;
  const next=String(btn.getAttribute('data-credit-action')||'').toUpperCase();
  if(next!=='ADD' && next!=='DEDUCT') return;
  if(creditAction===next) return;
  creditAction=next;
  setStatus('madCreditStatus','');
  syncCreditMode();
 });
 $('madCreditWallet')?.addEventListener('change',syncCreditMode);
 $('madCreditForm')?.addEventListener('submit',submitCredit);
 $('madEditGeneratePassword')?.addEventListener('click',()=>{
  if(!masterEditable)return;
  const pwd=generatePassword(14);
  const a=$('madEditMasterPassword'), b=$('madEditMasterPasswordConfirm');
  if(a){ a.type='text'; a.value=pwd; }
  if(b){ b.type='text'; b.value=pwd; }
  document.querySelectorAll('[data-toggle-password="madEditMasterPassword"], [data-toggle-password="madEditMasterPasswordConfirm"]').forEach(btn=>{
   const eye=btn.querySelector('i');
   if(eye) eye.className='bi bi-eye';
   btn.setAttribute('aria-pressed','true');
   btn.setAttribute('aria-label', btn.getAttribute('data-toggle-password')==='madEditMasterPasswordConfirm'?'Hide confirm password':'Hide password');
  });
  if($('madEditFormStatus')) $('madEditFormStatus').textContent='Strong password generated. Copy it before saving.';
 });
 $('madResetGeneratePassword')?.addEventListener('click',()=>{
  const pwd=generatePassword(14);
  const a=$('madResetNewPassword'), b=$('madResetConfirmPassword');
  if(a){ a.type='text'; a.value=pwd; }
  if(b){ b.type='text'; b.value=pwd; }
  document.querySelectorAll('[data-toggle-password="madResetNewPassword"], [data-toggle-password="madResetConfirmPassword"]').forEach(btn=>{
   const eye=btn.querySelector('i');
   if(eye) eye.className='bi bi-eye';
   btn.setAttribute('aria-pressed','true');
   btn.setAttribute('aria-label','Hide password');
  });
  setStatus('madResetPassStatus','Strong password generated. Copy it before applying.','success');
 });
 $('madResetPassApply')?.addEventListener('click',applyResetPassword);
 listen(document,'click',e=>{
  // This document-level listener outlives an SPA swap away from this page. Without the page guard, opening
  // Create Merchant from the list let it flip the password type as well, so one click toggled twice and the
  // password never showed.
  if(!listCurrent()) return;
  const toggle=e.target.closest&&e.target.closest('[data-toggle-password]');
  if(!toggle) return;
  const id=toggle.getAttribute('data-toggle-password');
  const input=$(id);
  if(!input) return;
  const revealing=input.type==='password';
  input.type=revealing?'text':'password';
  const visible=input.type==='text';
  toggle.setAttribute('aria-pressed',visible?'true':'false');
  const isConfirm=/confirm/i.test(id||'');
  toggle.setAttribute('aria-label', visible
   ? (isConfirm?'Hide confirm password':'Hide password')
   : (isConfirm?'Show confirm password':'Show password'));
  const icon=toggle.querySelector('i');
  // Open eye = password visible; closed eye = password hidden.
  if(icon) icon.className=visible?'bi bi-eye':'bi bi-eye-slash';
 });
 listen(document,'keydown',e=>{
  if(e.key!=='Escape') return;
  if($('madMonthlyPriceModal')&&!$('madMonthlyPriceModal').hidden){ closeMonthlyPrice(); return; }
  if($('madCurrencyModal')?.classList.contains('show')){ closeCurrencyModal(); return; }
  if($('madResetPasswordModal')?.classList.contains('show')) closeResetPassword();
 });
 form?.addEventListener('submit',async e=>{
  e.preventDefault();if(merchantSaving||merchantOpening)return;merchantSaving=true;let completed=false;
  const st=$('madEditFormStatus');
  const saveButton=form.querySelector('[type="submit"]');if(saveButton)saveButton.disabled=true;
  try{
   const pass=masterEditable?($('madEditMasterPassword')?.value||''):'', confirm=masterEditable?($('madEditMasterPasswordConfirm')?.value||''):'';
   const masterUser=masterEditable?String($('madViewMaster')?.value||'').trim():'', chosenRole=masterEditable?($('madEditMasterRole')?.value||''):'';
   if(!editing||!initialMerchantSnapshot||!pricingReady)throw new Error('Merchant information unavailable. Reload before saving.');
   if(masterEditable&&editingMaster?.id&&!chosenRole&&(pass||confirm||!originalMaster))throw new Error('Select a valid merchant role.');
   if(!editingMaster?.id&&(masterUser||chosenRole||pass||confirm)){
    if(!masterUser)throw new Error('No existing master account selected. Select an existing account, or create a new account with credentials.');
    if(!chosenRole||pass.length<8)throw new Error('New master account requires a role and password of at least 8 characters.');
   }
   if(pass||confirm){if(pass.length<8)throw new Error('Merchant Master password must be at least 8 characters');if(pass!==confirm)throw new Error('Confirm password does not match');}
   validateBilling();
   const payload=merchantEditPayload(), id=payload.id;
   if(Number(editing.id)!==id)throw new Error('Merchant identity changed. Reload before saving.');
   const merchantChanged=JSON.stringify(payload)!==initialMerchantSnapshot;
   const pricingChanged=JSON.stringify(providerPricingPayload())!==initialPricingSnapshot;
   const accountChanged=masterEditable&&(editingMaster?.id?!!(pass||(!originalMaster&&chosenRole)||(chosenRole&&String(editingMaster.roleId??'')!==String(chosenRole))):!!masterUser);
   // Only validate/write currency or pricing when those values are actually edited.
   if(merchantChanged||pricingChanged){
    st.textContent='Checking configured currency rates...';
    const currencies=enabledCurrencyPayload();await validateConfiguredCurrencies(currencies);
    if(merchantChanged){payload.enabledCurrencies=currencies;st.textContent='Saving merchant...';await api('/admin/merchants/save',{method:'POST',headers:hdr(),body:JSON.stringify(payload)});initialMerchantSnapshot=JSON.stringify(merchantEditPayload());}
    if(pricingChanged){await saveProviderPricing(id);initialPricingSnapshot=JSON.stringify(providerPricingPayload());}
   }
   await saveFeatureAccess(id);
   await saveBilling(id);
   if(accountChanged){
    st.textContent='Saving merchant master role...';
    let account;
    if(editingMaster?.id){
     account={id:editingMaster.id,roleId:Number(chosenRole||editingMaster.roleId)};
     if(pass)account.password=pass;
    }else{
     account={displayName:masterUser,username:masterUser,password:pass,status:1,roleId:Number(chosenRole),roleType:'BRAND_OWNER'};
    }
    const result=await api('/admin/merchants/'+encodeURIComponent(id)+'/master-account',{method:'POST',headers:hdr(),body:JSON.stringify(account)});
    if(editingMaster?.id&&Number(result?.id)!==Number(editingMaster.id))throw new Error('Master account response mismatch. Reload to verify.');
   }
   if(!await load())throw new Error('Merchant saved, but listing refresh failed. Reload the page to verify.');
   if(accountChanged&&chosenRole){const saved=rows.find(r=>Number(r.id)===id);if(!saved||String(saved.masterRoleId)!==String(chosenRole))throw new Error('Merchant saved, but role verification failed. Reload to confirm the master account.');}
   st.textContent='Merchant updated successfully.';completed=true;setTimeout(()=>{merchantSaving=false;if(saveButton)saveButton.disabled=false;if(listCurrent())close();},450);
  }catch(x){st.textContent=x.message;}
  finally{if(!completed){merchantSaving=false;if(saveButton)saveButton.disabled=false;}}
 });
 $('madEditCurrency')?.addEventListener('change',()=>{
  syncEnabledWithPrimary();
  syncCurrencyUnits();
  if(window.BOSelectSync?.one) window.BOSelectSync.one($('madEditCurrency'));
  syncProviderCurrencyFilter(true);
 });
 $('madProviderCurrencyFilter')?.addEventListener('change',()=>renderCatalog());
 $('madEditCurrencyAdd')?.addEventListener('click', e=>{ e.preventDefault(); e.stopPropagation(); openCurrencyModal('edit'); });
 $('madAddCurrencyBtn')?.addEventListener('click', e=>{ e.preventDefault(); e.stopPropagation(); openCurrencyModal('list'); });
 $('madCurrencyModalConfirm')?.addEventListener('click', ()=>confirmCurrencyModal());
 // Delegated handlers so Add still works if the button node is restyled/replaced.
 $('madCurrencyModal')?.addEventListener('click', e=>{
  if(e.target===$('madCurrencyModal')){ closeCurrencyModal(); return; }
  const addBtn=e.target.closest&&e.target.closest('#madCurrencyModalAddBtn');
  if(addBtn){ e.preventDefault(); e.stopPropagation(); addTypedCurrencyToDraft(); }
 });
 $('madCurrencyModalCode')?.addEventListener('input', e=>{
  setCurrencyModalStatus('');
  const code=String(e.target.value||'').toUpperCase();
  if(e.target.value!==code) e.target.value=code;
 });
 $('madCurrencyModalCode')?.addEventListener('keydown', e=>{
  if(e.key==='Enter'){ e.preventDefault(); addTypedCurrencyToDraft(); }
 });
 $('madCurrencyMoveLeft')?.addEventListener('click', ()=>moveSelectedToAdded());
 $('madCurrencyMoveRight')?.addEventListener('click', ()=>moveSelectedToAvailable());
 $('madCurrencyDual')?.addEventListener('click', e=>{
  const remove=e.target.closest&&e.target.closest('[data-mad-currency-remove]');
  if(remove){ e.preventDefault(); e.stopPropagation(); discardStagedCurrency(remove.getAttribute('data-mad-currency-remove')); return; }
  const item=e.target.closest&&e.target.closest('[data-mad-currency-code]');
  if(!item) return;
  const code=normalizeCurrencyCode(item.getAttribute('data-mad-currency-code'));
  const side=String(item.getAttribute('data-mad-currency-side')||'');
  if(!code || (side!=='added' && side!=='available')) return;
  if(e.detail>=2){
   currencyModalSelected.clear();
   currencyModalSelected.add(code+'|'+side);
   if(side==='available') moveSelectedToAdded();
   else moveSelectedToAvailable();
   return;
  }
  toggleCurrencyModalSelection(code, side);
 });
 // The discard control is a span[role=button] inside the item button, so Enter/Space needs
 // handling here — the parent button would otherwise absorb the key as a selection.
 $('madCurrencyDual')?.addEventListener('keydown', e=>{
  if(e.key!=='Enter' && e.key!==' ') return;
  const remove=e.target.closest&&e.target.closest('[data-mad-currency-remove]');
  if(!remove) return;
  e.preventDefault(); e.stopPropagation();
  discardStagedCurrency(remove.getAttribute('data-mad-currency-remove'));
 });
 document.querySelectorAll('[data-mad-currency-close]').forEach(btn=>btn.addEventListener('click', ()=>closeCurrencyModal()));
 $('madProviderSearch')?.addEventListener('input', e=>{ providerSearch=e.target.value||''; renderCatalog(); });
 $('madProviderSelectAll')?.addEventListener('click', ()=>{ filteredProviders().filter(p=>providerSupports(p,primaryCurrency())).forEach(p=>selectedCodes.add(providerCode(p))); renderCatalog(); renderSelected(); });
 $('madProviderClearAll')?.addEventListener('click', ()=>{
  filteredProviders().filter(p=>providerSupports(p,primaryCurrency())).forEach(p=>selectedCodes.delete(providerCode(p)));
  renderCatalog();
  renderSelected();
 });
 $('madProviderCatalogList')?.addEventListener('click', e=>{
  const chip=e.target.closest&&e.target.closest('[data-provider-pick]');
  if(!chip) return;
  const code=String(chip.getAttribute('data-provider-pick')||'').toUpperCase();
  setProviderSelected(code, !selectedCodes.has(code));
 });
 $('madProviderSelectedBody')?.addEventListener('input', e=>{
  if(!e.target.closest||!e.target.closest('[data-provider-override]')) return;
  recalcSelectedEffective();
 });
 $('madProviderApplyMarkup')?.addEventListener('click', ()=>{
  applyMarkupToSelected();
  renderSelected();
 });
 $('madExportBtn')?.addEventListener('click',()=>{const csv=[['Merchant','Company','Domain','Role','Currency','Credit Balance','Status','Created By','Last Login','Last Logout'],...filtered.map(b=>[b.code,b.name,b.primaryDomain,roleName(b),b.currency,b.creditBalance,active(b)?'Active':'Suspended',b.createdByName||b.createdByUsername||'Legacy / Migration',b.masterLastLoginAt,b.masterLastLogoutAt])].map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='merchants.csv';a.click();URL.revokeObjectURL(a.href)});
 // Topbar account chip: deliberately no local copy here. The merchant family renders it
 // from assets/js/bo-account-chip.js; this page opts in with class="bo-account-chip" on <body>.

 // Single-merchant reset; the selected row is immutable for the lifetime of the modal.
 function isResetMain(){
  const u=window.BO_AUTH?.user()||{}, role=String(u.roleType||'').toUpperCase();
  return (role==='MAIN'||u.mainAdmin===true||Number(u.mainAdmin)===1)&&role!=='ROOT'&&u.rootAdmin!==true&&Number(u.rootAdmin)!==1&&u.brandId==null;
 }
 const resetEl=id=>$('merchantPlayerReset'+id);
 const playerResetDialog=resetEl('Dialog'),playerResetExecute=resetEl('Execute'),playerResetClose=resetEl('Close');
 const playerResetSummary=resetEl('Summary'),playerResetCounts=resetEl('Counts'),playerResetFields=resetEl('Fields'),playerResetPhrase=resetEl('Phrase'),playerResetPassword=resetEl('Password'),playerResetBackup=resetEl('Backup'),playerResetIsolated=resetEl('Isolated');
 let resetTarget=null,resetToken='',resetBusy=false,resetExpires=0;
 function resetPhrase(){return resetTarget?'CLEAR MERCHANT '+resetTarget.id:'';}
 function updatePlayerReset(){
  playerResetExecute.disabled=resetBusy||!resetTarget||!resetToken||Date.now()>=resetExpires||playerResetPhrase.value!==resetPhrase()||!playerResetPassword.value||!playerResetBackup.checked||!playerResetIsolated.checked;
  playerResetClose.disabled=resetBusy;
 }
 function clearPlayerReset(){resetToken='';resetExpires=0;playerResetPhrase.value='';playerResetPassword.value='';playerResetBackup.checked=false;playerResetIsolated.checked=false;playerResetFields.hidden=true;updatePlayerReset();}
 function resetActive(){return playerResetDialog.isConnected&&playerResetDialog.open;}
 async function resetRequest(target,path,payload){
  if(!isResetMain()||!target||target!==resetTarget)throw new Error('MAIN and selected Merchant required.');
  const headers=Object.assign({},BO_AUTH.authHeader(),{'Cache-Control':'no-cache'});
  const options={headers,cache:'no-store'};
  if(payload!==undefined){options.method='POST';headers['Content-Type']='application/json';options.body=JSON.stringify(payload);}
  const response=await fetch(API_CONFIG.BASE_URL+'/admin/main/player-data-reset/merchant/'+encodeURIComponent(target.id)+'/'+path,options);
  const result=await response.json().catch(()=>({}));
  if(response.status===401||response.status===403)throw new Error('MAIN Security & Audit permission required.');
  if(response.status===404||response.status===405)throw new Error('Merchant reset API not available. Deploy the scoped backend patch; do not use the old global API.');
  if(!response.ok||result.status!=='success'||!result.data)throw new Error(result.message||('Reset rejected (HTTP '+response.status+').'));
  if(String(result.data.brandId)!==target.id||String(result.data.brandCode)!==target.code)throw new Error('Merchant identity mismatch. Reset stopped. Reload the list.');
  return result.data;
 }
 async function openPlayerReset(merchant){
  if(!playerResetDialog||!isResetMain()||resetBusy||playerResetDialog.open)return;
  const id=String(merchant.id??''),code=String(merchant.code??'');
  if(!/^[1-9][0-9]*$/.test(id)||!code)return;
  resetTarget=Object.freeze({id,code});const target=resetTarget;
  clearPlayerReset();playerResetCounts.textContent='';
  resetEl('Target').textContent='Merchant: '+code+' (#'+id+')';
  resetEl('PhraseLabel').textContent='Type '+resetPhrase();
  playerResetSummary.textContent='Checking Merchant reset and sandbox maintenance status…';
  playerResetDialog.showModal();resetBusy=true;updatePlayerReset();
  try{
   const status=await resetRequest(target,'status');if(!resetActive())return;
   if(status.enabled!==true||status.ready!==true){playerResetSummary.textContent='Reset not ready. Enable only on an isolated sandbox with exact database approval and stopped schedulers.';return;}
   const started=Date.now(),data=await resetRequest(target,'preview',{});if(!resetActive())return;
   const items=Object.entries(data.counts||{}),blocked=Object.entries(data.blockers||{}).filter(([,n])=>Number(n)!==0);
   playerResetCounts.textContent=items.map(([k,n])=>k+': '+n).join('\n')+(blocked.length?'\n\nBLOCKED:\n'+blocked.map(([k,n])=>k+': '+n).join('\n'):'');
   playerResetSummary.textContent=target.code+' (#'+id+') | Database: '+data.database+' | Rows to clear: '+items.reduce((a,[,n])=>a+Number(n),0);
   if(data.allowed!==true||blocked.length||typeof data.token!=='string'||!data.token){playerResetSummary.textContent+=' | Reset blocked. Resolve all conditions before retrying.';return;}
   resetToken=data.token;resetExpires=started+300000;playerResetFields.hidden=false;
  }catch(e){if(resetActive())playerResetSummary.textContent=e.message;}
  finally{resetBusy=false;updatePlayerReset();}
 }
 if(playerResetDialog&&playerResetExecute&&playerResetClose){
  [playerResetPhrase,playerResetPassword,playerResetBackup,playerResetIsolated].forEach(x=>{x.addEventListener('input',updatePlayerReset);x.addEventListener('change',updatePlayerReset);});
  playerResetClose.addEventListener('click',()=>{if(!resetBusy)playerResetDialog.close();});
  playerResetDialog.addEventListener('cancel',e=>{if(resetBusy)e.preventDefault();});
  playerResetDialog.addEventListener('close',()=>{if(playerResetDialog.open)return;clearPlayerReset();resetTarget=null;});
  playerResetExecute.addEventListener('click',async()=>{
   updatePlayerReset();if(resetBusy||playerResetExecute.disabled||!resetActive()||!isResetMain())return;
   const target=resetTarget,payload={token:resetToken,confirmation:playerResetPhrase.value,password:playerResetPassword.value,backupVerified:playerResetBackup.checked,isolatedAndReconciled:playerResetIsolated.checked};
   resetToken='';playerResetPassword.value='';resetBusy=true;updatePlayerReset();playerResetSummary.textContent='Clearing only '+target.code+' (#'+target.id+') in one sandbox transaction…';
   try{
    const data=await resetRequest(target,'execute',payload);
    if(resetActive()){playerResetSummary.textContent='Reset completed for '+target.code+' (#'+target.id+'). '+data.totalDeleted+' rows cleared. Other Merchant data retained.';playerResetCounts.textContent=Object.entries(data.deleted||{}).map(([k,n])=>k+': '+n).join('\n');}
   }catch(e){if(resetActive())playerResetSummary.textContent='Reset not confirmed: '+e.message+' Verify database state before previewing again. No automatic retry.';}
   finally{payload.password='';resetBusy=false;clearPlayerReset();}
  });
 }
 document.body.classList.add('mad-view-active');
 loadCurrencies();
 load();
})();

