(function(){'use strict';const mrTr=s=>(window.MainI18n&&typeof window.MainI18n.translate==='function')?window.MainI18n.translate(s):s;const base=window.API_BASE||'', $=id=>document.getElementById(id);let page=0,last=0,current=[],selected=new Set(),allMatching=false,loadSeq=0,lastTotal=0;const selAmt=new Map();const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const money=v=>Number(v||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:4});
function headers(json){const h=Object.assign({},window.BO_AUTH&&BO_AUTH.authHeader?BO_AUTH.authHeader():{});const u=window.BO_AUTH&&BO_AUTH.user?BO_AUTH.user():{};if(u&&u.username)h['X-Admin-Username']=u.username;if(json)h['Content-Type']='application/json';return h;}
async function request(url,opt){opt=opt||{};opt.headers=Object.assign(headers(!!opt.body),opt.headers||{});const r=await fetch(url,opt),j=await r.json().catch(()=>({}));if(!r.ok||j.status==='error')throw Error(j.message||'Request failed');return j.data;}
function today(){if(window.BO_FORMAT?.today)return BO_FORMAT.today();const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}function modal(id,on){const e=$(id);e.classList.toggle('show',on);e.setAttribute('aria-hidden',on?'false':'true');}
function status(v){const x=String(v||'').toUpperCase(),cls=x==='CREDITED'?'is-credited':x==='PENDING_APPROVAL'?'is-pending':x==='AVAILABLE'?'is-available':'is-locked';return '<span class="mra-st '+cls+'"><i class="bi bi-circle-fill" aria-hidden="true"></i>'+esc(x.replaceAll('_',' '))+'</span>';}
/* Show entries "-" = FIT, the rebate-management recipe: as many rows as this screen's table area shows, so the
   list never needs a scrollbar. The scroller here is .standard-table-wrap with the thead inside it (measured
   547px of room at 1560x890, header 40), so the room for rows is the wrap minus that header. The list is
   server-paged, so the count is discovered in two steps - ask with the remembered size, measure the rows that
   come back, then ask once for the count that fits. Bound like the other page: asking twice for the same count
   is refused, and at most four corrections run inside two seconds. */
const fitBody=$('rows');
const fitWrap=fitBody?fitBody.closest('.standard-table-wrap'):null;
const fitState={lock:null,last:null,n:0,t:0};
const isAutoSize=()=>{const v=String($('pageSize').value??'-').trim();return v===''||v==='-'||/^auto$/i.test(v);};
function fitRows(){return [...fitBody.querySelectorAll('tr')].filter(r=>r.querySelectorAll('td').length>2);}
function fitRoom(){if(!fitWrap)return 0;const head=fitWrap.querySelector('thead');const foot=fitWrap.querySelector('tfoot:not([hidden])');return Math.max(0,fitWrap.clientHeight-(head?head.getBoundingClientRect().height:0)-(foot?foot.getBoundingClientRect().height:0));}
function fitWant(){
  const rows=fitRows(),room=fitRoom();if(!rows.length||!room)return null;
  const rowH=rows.reduce((s,x)=>s+x.getBoundingClientRect().height,0)/rows.length;
  let want=Math.max(1,Math.min(200,Math.floor(room/Math.max(30,rowH))));
  if(fitWrap.scrollHeight>fitWrap.clientHeight+1)want=Math.max(1,Math.min(want,rows.length-1));
  return want;
}
function settleFit(requested,painted){
  if(!isAutoSize()){fitState.lock=null;fitState.last=null;return;}
  const room=fitWant();if(room==null)return;
  const want=Math.max(1,painted<requested?Math.min(room,painted):room);   /* last page: cannot grow past what exists */
  if(want===painted){fitState.lock=want;return;}                           /* already exactly right: no extra request */
  if(want===fitState.lock)return;
  const now=Date.now();fitState.n=now-fitState.t<2000?fitState.n+1:1;fitState.t=now;
  if(fitState.n>4||fitState.last===want)return;
  fitState.last=want;fitState.lock=want;load();
}
function bindFit(){
  if(window.__boMraFit){try{window.__boMraFit.stop();}catch(e){}window.__boMraFit=null;}
  let t=0;
  const kick=()=>{if(!isAutoSize()||fitState.lock==null)return;const w=fitWant();if(w==null||w===fitState.lock||w===fitRows().length)return;fitState.last=null;fitState.lock=w;load();};
  const later=()=>{clearTimeout(t);t=setTimeout(kick,180);};
  let ro=null;
  if(fitWrap&&window.ResizeObserver){ro=new ResizeObserver(later);ro.observe(fitWrap);}
  window.addEventListener('resize',later);
  window.__boMraFit={stop(){clearTimeout(t);if(ro)ro.disconnect();window.removeEventListener('resize',later);}};
}
function resolvePageSize(raw){const v=String(raw??'20').trim();if(v==='-'||v==='')return fitState.lock||20;if(/^all$/i.test(v))return 10000;const n=Number(v);return Number.isFinite(n)&&n>0?n:20;}
function updateSelection(){const n=allMatching?Number($('sumMembers').textContent.replace(/,/g,''))||0:selected.size;$('sumSelected').textContent=n.toLocaleString('en-US');const hint=$('selectionHint');if(hint)hint.textContent=allMatching?'All matching results selected':n+' '+mrTr('member(s) selected');$('selectAllResults').checked=allMatching;$('headerCheck').checked=current.filter(x=>x.approvable).length>0&&current.filter(x=>x.approvable).every(x=>selected.has(x.memberId)||allMatching);paintSelBar(n);}
/* Option C: the selection bar (in the toolbar beside Approve Selected, so the table keeps its height for the "-" page size)
   and the Page Total row. The header checkbox ticks the page; "Select all matching" in the bar is the old "Select all matching results". */
function repaintChecks(){document.querySelectorAll('#rows .row-check').forEach(c=>{const on=allMatching||selected.has(Number(c.dataset.id));c.checked=on;const tr=c.closest('tr');if(tr)tr.classList.toggle('is-sel',on);});}
function paintSelBar(n){const bar=$('mraSelBar');if(!bar)return;const show=allMatching||n>0;bar.hidden=!show;if(!show)return;
  let sum=0;selected.forEach(id=>{sum+=selAmt.get(id)||0;});
  const approvable=current.filter(x=>x.approvable),pageAll=approvable.length>0&&approvable.every(x=>selected.has(x.memberId));
  $('mraSelText').innerHTML=allMatching?'<span>All matching selected</span> <b>'+n.toLocaleString('en-US')+'</b>':'<b>'+n.toLocaleString('en-US')+'</b> <span>selected</span> <em>·</em> <span>Rebate total</span> <b class="mra-amt">'+money(sum)+'</b>';
  const all=$('mraSelAll');if(all){const can=!allMatching&&pageAll&&lastTotal>approvable.length;all.hidden=!can;if(can)all.innerHTML='<span>Select all matching</span> <b>'+lastTotal.toLocaleString('en-US')+'</b>';}}
function paintTotals(){const f=$('mraTotals');if(!f)return;if(!current.length){f.hidden=true;return;}const t=k=>current.reduce((a,x)=>a+Number(x[k]||0),0);
  f.hidden=false;f.innerHTML='<tr><td></td><td>Page Total</td><td class="mra-num">'+money(t('liveValidTurnover'))+'</td><td class="mra-num">'+money(t('slotValidTurnover'))+'</td><td class="mra-num">'+money(t('soccerValidTurnover'))+'</td><td class="mra-num">'+money(t('totalValidTurnover'))+'</td><td class="mra-num mra-amt">'+money(t('totalRebateAmount'))+'</td><td></td><td></td></tr>';}

function syncRange(){const f=$('manualFrom'),t=$('manualTo');if(f&&t){const from=f.value||today(),to=t.value||from;f.value=from;t.value=to;$('dateFilter').value=to;return{from,to};}const d=$('dateFilter').value||today();return{from:d,to:d};}
/* Only the newest request may write: a filter change fires load() while an earlier request is
   still in flight, and a slow response used to overwrite the row set a newer filter asked for. */
/* The summary strip is a page-level total: all time, unaffected by the date range or the "Show N
   entries" size (owner's rule). Same endpoint, same search/status filters, no date bounds. */
async function loadAllTimeTotals(){
  const q=new URLSearchParams({page:1,size:'10000'});
  if($('searchFilter')?.value.trim())q.set('search',$('searchFilter').value.trim());
  if($('statusFilter')?.value)q.set('status',$('statusFilter').value);
  try{
    const d=await (await fetch(base+'/api/admin/rebate/manual-approval?'+q,{headers:{'Content-Type':'application/json',...(window.BO_AUTH?BO_AUTH.authHeader():{})}})).json();
    const data=d&&d.data?d.data:(d||{});
    const rows=Array.isArray(data.content)?data.content:[];
    $('sumMembers').textContent=Number(data.totalElements||rows.length||0).toLocaleString('en-US');
    $('sumRebate').textContent=money(rows.reduce((a,x)=>a+Number(x.totalRebateAmount||0),0));
    $('sumDate').textContent='All time';
  }catch(e){/* leave the strip rather than show a partial total */}
}
async function load(){const seq=++loadSeq;const range=syncRange();const size=resolvePageSize($('pageSize').value),q=new URLSearchParams({date:range.to,dateFrom:range.from,dateTo:range.to,page,size});if($('searchFilter').value.trim())q.set('search',$('searchFilter').value.trim());if($('statusFilter').value)q.set('status',$('statusFilter').value);$('rows').innerHTML='<tr><td colspan="9" class="table-empty">Loading...</td></tr>';try{const d=await request(base+'/api/admin/rebate/manual-approval?'+q)||{};if(seq!==loadSeq)return;current=d.content||[];last=Math.max(0,(d.totalPages||0)-1);lastTotal=Number(d.totalElements||0);current.forEach(x=>selAmt.set(x.memberId,Number(x.totalRebateAmount||0)));paintTotals();$('rows').innerHTML=current.length?current.map(x=>'<tr class="'+((selected.has(x.memberId)||allMatching)&&x.approvable?'is-sel':'')+(x.approvable?'':' is-off')+'"><td class="mra-check">'+(x.approvable?'<input class="row-check" type="checkbox" data-id="'+x.memberId+'" aria-label="Select '+esc(x.username)+'" '+(selected.has(x.memberId)||allMatching?'checked':'')+'>':'<i class="bi bi-lock-fill mra-lock" title="Not approvable" aria-label="Not approvable"></i>')+'</td><td><span class="table-primary">'+esc(x.username)+'</span> <small>#'+esc(x.memberId)+'</small></td><td class="mra-num">'+money(x.liveValidTurnover)+'</td><td class="mra-num">'+money(x.slotValidTurnover)+'</td><td class="mra-num">'+money(x.soccerValidTurnover)+'</td><td class="mra-num"><b>'+money(x.totalValidTurnover)+'</b></td><td class="mra-num mra-amt">'+money(x.totalRebateAmount)+'</td><td>'+status(x.status)+'</td><td class="mra-act"><button type="button" class="mra-view-btn" data-detail="'+x.memberId+'" data-bo-ui-skip title="View"><i class="bi bi-eye" aria-hidden="true"></i><span>View</span></button></td></tr>').join(''):'<tr><td colspan="9" class="table-empty">No rebate records found.</td></tr>';const from=d.numberOfElements?d.number*size+1:0,to=d.number*size+(d.numberOfElements||0);$('showing').textContent='Showing '+from+' to '+to+' of '+(d.totalElements||0)+' entries';/* Tiles: loadAllTimeTotals() paints them from an all-time call (see below). */renderPager(d.number||0,d.totalPages||0);updateSelection();settleFit(size,current.length);}catch(e){if(seq!==loadSeq)return;$('rows').innerHTML='<tr><td colspan="9" class="table-empty">'+esc(e.message)+'</td></tr>';if(window.BO_DIALOG)BO_DIALOG.alert(e.message,{title:'Unable to Load',type:'error'});}}
function renderPager(cur,total){
  const pages=Math.max(1,Number(total)||0);
  const page=Math.max(0,Math.min(Number(cur)||0,Math.max(0,pages-1)));
  const empty=!total;
  const btn=(label,target,disabled,active,icon)=>'<button type="button" class="page-btn'+(active?' active':'')+'" data-page="'+target+'" '+(disabled?'disabled':'')+' aria-label="'+label+'"'+(active?' aria-current="page"':'')+'>'+(icon?'<i class="bi '+icon+'"></i>':label)+'</button>';
  let h=btn('First',0,page<=0||empty,false,'bi-chevron-bar-left')+btn('Previous',page-1,page<=0||empty,false,'bi-chevron-left');
  if(empty){h+=btn('1',0,true,true);}
  else{const lo=Math.max(0,page-2),hi=Math.min(pages-1,page+2);for(let i=lo;i<=hi;i++)h+=btn(String(i+1),i,false,i===page);}
  h+=btn('Next',page+1,page>=pages-1||empty,false,'bi-chevron-right')+btn('Last',pages-1,page>=pages-1||empty,false,'bi-chevron-bar-right');
  $('pager').innerHTML=h;
}
$('rows').onclick=e=>{const c=e.target.closest('.row-check');if(c){const id=Number(c.dataset.id);if(c.checked)selected.add(id);else selected.delete(id);if(allMatching){allMatching=false;current.filter(x=>x.approvable&&x.memberId!==id).forEach(x=>selected.add(x.memberId));}repaintChecks();updateSelection();return;}const b=e.target.closest('[data-detail]');if(!b)return;const range=syncRange();const row=current.find(x=>String(x.memberId)===String(b.dataset.detail));const q=new URLSearchParams({memberId:String(b.dataset.detail),dateFrom:range.from,dateTo:range.to,date:range.to});if(row&&row.username)q.set('username',row.username);location.href='manual-rebate-detail.html?'+q.toString();};
$('headerCheck').onchange=e=>{current.filter(x=>x.approvable).forEach(x=>e.target.checked?selected.add(x.memberId):selected.delete(x.memberId));allMatching=false;$('selectPage').checked=e.target.checked;repaintChecks();updateSelection();};if($('mraSelAll'))$('mraSelAll').onclick=()=>{$('selectAllResults').checked=true;$('selectAllResults').dispatchEvent(new Event('change'));};if($('mraSelDrop'))$('mraSelDrop').onclick=()=>{allMatching=false;selected.clear();$('selectPage').checked=false;$('selectAllResults').checked=false;repaintChecks();updateSelection();};$('selectPage').onchange=e=>{$('headerCheck').checked=e.target.checked;$('headerCheck').dispatchEvent(new Event('change'));};$('selectAllResults').onchange=e=>{allMatching=e.target.checked;if(allMatching)selected.clear();repaintChecks();updateSelection();};
$('approveBtn').onclick=()=>{const n=allMatching?Number($('sumMembers').textContent.replace(/,/g,'')):selected.size;if(!n)return BO_DIALOG.alert('Please tick at least one pending member.',{type:'error'});const range=syncRange();$('approveSummary').innerHTML='<p><b>Settlement Period:</b> '+esc(range.from)+(range.from===range.to?'':' - '+esc(range.to))+'</p><p><b>Selected Members:</b> '+Number(n).toLocaleString('en-US')+'</p><p>This will credit the calculated rebate into each member main wallet and create wallet ledger, batch, item and admin audit records.</p>';$('approveRemark').value='';modal('approveModal',true);};
$('confirmApprove').onclick=async()=>{const remark=$('approveRemark').value.trim();if(!remark)return BO_DIALOG.alert('Remark is required for admin audit.',{type:'error'});const range=syncRange();const body={settlementDate:range.to,settlementDateFrom:range.from,settlementDateTo:range.to,memberIds:Array.from(selected),approveAllMatching:allMatching,search:$('searchFilter').value.trim(),status:$('statusFilter').value,remark};try{$('confirmApprove').disabled=true;const out=await request(base+'/api/admin/rebate/manual-approval/approve',{method:'POST',body:JSON.stringify(body)});modal('approveModal',false);selected.clear();allMatching=false;await load();const successCount=Number(out.successCount||0),failedCount=Number(out.failedCount||0);const resultType=failedCount===0&&successCount>0?'success':successCount>0?'warning':'error';const resultIcon=resultType==='success'?'bi-check-circle':resultType==='warning'?'bi-exclamation-triangle':'bi-x-circle';BO_DIALOG.alert(mrTr('Batch')+' '+(out.referenceNo||'#'+out.id)+' '+mrTr('completed. Success:')+' '+successCount+mrTr(', Failed:')+' '+failedCount+'.',{title:'Manual Rebate Completed',type:resultType,icon:resultIcon});}catch(e){BO_DIALOG.alert(e.message,{type:'error'});}finally{$('confirmApprove').disabled=false;}};
$('closeApprove').onclick=$('cancelApprove').onclick=()=>modal('approveModal',false);
function applyFilters(){page=0;selected.clear();allMatching=false;load();}
$('statusFilter').onchange=applyFilters;
$('searchFilter').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();applyFilters();}};
let searchTimer=0;
$('searchFilter').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(applyFilters,350);};
$('manualFrom').addEventListener('change',applyFilters);
$('manualTo').addEventListener('change',applyFilters);
$('pageSize').onchange=()=>{page=0;load();};
$('pager').onclick=e=>{const b=e.target.closest('[data-page]');if(!b||b.disabled)return;page=Number(b.dataset.page);if(page>=0&&page<=last)load();};
const y=today();
try{
  const sp=new URLSearchParams(location.search||'');
  const from=String(sp.get('dateFrom')||sp.get('from')||'').trim();
  const to=String(sp.get('dateTo')||sp.get('date')||sp.get('to')||'').trim();
  if($('manualFrom'))$('manualFrom').value=from||y;
  if($('manualTo'))$('manualTo').value=to||from||y;
}catch(e){
  if($('manualFrom'))$('manualFrom').value=y;
  if($('manualTo'))$('manualTo').value=y;
}
$('dateFilter').value=$('manualTo')?$('manualTo').value:y;
bindFit();
load();
loadAllTimeTotals();})();
