(()=>{'use strict';
/* A swap re-runs this file against a fresh frame; the bindings both IIFEs below put on
   window/document are recorded here so the next run releases them before adding its own. */
if(window.__boMpaUnbind) window.__boMpaUnbind();
window.__boMpaUnbinds=[];
window.__boMpaUnbind=()=>{ window.__boMpaUnbinds.forEach(fn=>fn()); window.__boMpaUnbinds.length=0; };
const unbinds=window.__boMpaUnbinds;
const listen=(target,type,fn,opt)=>{ target.addEventListener(type,fn,opt); unbinds.push(()=>target.removeEventListener(type,fn,opt)); };
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let page=0,totalPages=0,pageSize=20,autoPageSize=null,resizeTimer=null;
/* Sorting: this list is paged by the server (page/size), so sorting one page would only reorder
   those rows. While a column sort is on, every record for the current filter is fetched once
   (500 a request, as the security log does), sorted here and paged here; Refresh or a new filter
   fetches again. With no sort the page goes back to asking the server one page at a time. */
let sortKey='',sortDir=0,sortCache=null,sortCacheKey='';
/* Column sort (same control as the other Main lists; DESIGN.md "Every report table now sorts by
   column"): a head label is a <span role="button" data-mts-sort> with a CSS double triangle
   (main-table-sort.css). A click goes none -> ascending -> descending -> none. Empty values go last;
   equal keys keep the list's own order. */
const mtsEmpty=v=>v===null||v===undefined||v===''||v==='—'||v==='-'||(typeof v==='number'&&!Number.isFinite(v));
function mtsSort(list,get,dir){
  if(!get||!dir)return list;
  return list.map((x,i)=>({x,i,v:get(x)})).sort((a,b)=>{
    const ea=mtsEmpty(a.v),eb=mtsEmpty(b.v);
    if(ea||eb)return ea===eb?a.i-b.i:(ea?1:-1);
    const c=typeof a.v==='number'&&typeof b.v==='number'?a.v-b.v:String(a.v).localeCompare(String(b.v),undefined,{numeric:true});
    return c?c*dir:a.i-b.i;
  }).map(k=>k.x);
}
function mtsSyncHeads(head,key,dir){
  if(!head)return;
  head.querySelectorAll('[data-mts-sort]').forEach(btn=>{
    const th=btn.closest('th'),on=btn.dataset.mtsSort===key&&dir!==0;
    if(!th)return;
    th.classList.toggle('is-sorted',on);th.classList.toggle('is-asc',on&&dir===1);th.classList.toggle('is-desc',on&&dir===-1);
    th.setAttribute('aria-sort',on?(dir===1?'ascending':'descending'):'none');
  });
}
const mtsNext=(curKey,curDir,key)=>{if(curKey!==key)return[key,1];const d=curDir===1?-1:(curDir===-1?0:1);return[d?key:'',d];};
const mtsText=h=>String(h??'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim();
/* Binds click + Enter/Space on a table head; `listenFn` is the page's own (unbindable) listener. */
function mtsBind(head,listenFn,onToggle){
  if(!head)return;
  listenFn(head,'click',e=>{const b=e.target.closest('[data-mts-sort]');if(b)onToggle(b.dataset.mtsSort);});
  listenFn(head,'keydown',e=>{const b=e.target.closest('[data-mts-sort]');if(b&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onToggle(b.dataset.mtsSort);}});
}
const SORT={
  time:x=>{const t=Date.parse(x.createdAt||'');return Number.isFinite(t)?t:null},
  target:x=>mtsText(providerTarget(x)).toLowerCase()||null,
  action:x=>String(x.action||'').toLowerCase()||null,
  actor:x=>String(x.actor||'SYSTEM').toLowerCase(),
  details:x=>mtsText(detail(x)).toLowerCase()||null,
  ip:x=>String(x.ipAddress||'')||null,
  status:x=>mtsText(status(x)).toLowerCase()||null
};
/* Measured with no data row to sample (only the Loading... placeholder): re-fit once from the painted rows. */
let autoPageSizeProvisional = false;
const PAGE=20;
const pageSizeEl=$('mpaEntriesPageSize');
const tableWrap=document.querySelector('.mad-table-wrap');
const tbody=$('mpaRows');

function isAutoPageSize(value){
  const v=String(value??'-').trim();
  return v===''||v==='-'||/^auto$/i.test(v);
}
function measureAutoPageSize(){
  if(!tableWrap) return PAGE;
  const head=tableWrap.querySelector('thead');
  const sample = tableWrap.querySelector('tbody tr:not(.mad-empty):not(:has(> td.mad-empty))');
  /* Always verified once from the painted rows: the first measure can run before the panel
     and fonts settle (a data row measured early under-fit 8 rows as 7). */
  autoPageSizeProvisional = true;
  const rowHeight=sample?Math.max(36,Math.round(sample.getBoundingClientRect().height)):48;
  const available=Math.max(0,Math.floor(tableWrap.clientHeight)-(head?Math.ceil(head.getBoundingClientRect().height):0));
  return Math.max(3, Math.min(200,Math.floor(available/rowHeight)||PAGE));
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
function resetEvenFill(){
  if(!tbody) return;
  const table=tbody.closest('table');
  if(table){ table.classList.remove('bo-tx-evenfill'); table.style.height=''; }
  if(tableWrap) tableWrap.removeAttribute('data-bo-autofit');
  [...tbody.querySelectorAll('tr')].forEach(tr=>{
    tr.style.height='';
    tr.querySelectorAll('td').forEach(td=>{td.style.height='';td.style.minHeight='';});
  });
}
function evenFillRowHeights(){
  if(!tbody||!tableWrap) return;
  resetEvenFill();
  if(!pageSizeEl||!isAutoPageSize(pageSizeEl.value)) return;
  const table=tbody.closest('table');
  if(!table) return;
  const rows=[...tbody.querySelectorAll('tr')].filter(tr=>!tr.querySelector('.mad-empty'));
  if(!rows.length) return;
  void table.offsetHeight;
  const head=tableWrap.querySelector('thead');
  const avail=Math.max(0,Math.floor(tableWrap.clientHeight)-(head?Math.ceil(head.getBoundingClientRect().height):0));
  const availExact=Math.max(0,tableWrap.clientHeight-(head?head.getBoundingClientRect().height:0));
  const natural=rows.reduce((sum,tr)=>sum + tr.getBoundingClientRect().height,0);
  const rowH=Math.max(36,Math.round(natural/rows.length)||48);
  if(autoPageSizeProvisional && autoPageSize != null){
    /* The first fit had no data row to sample; the fit depends only on the panel and row height, so
       this lands on the same number on the next pass and cannot loop (the flag is cleared first). */
    autoPageSizeProvisional = false;
    const fit = Math.max(3, Math.min(200, Math.floor((availExact + 0.5) / (natural / rows.length)) || autoPageSize));
    if(fit !== autoPageSize){ autoPageSize = fit; load(); return; }
  }
  if(natural > availExact + 0.5 &&autoPageSize!=null&&autoPageSize > 3){
    autoPageSize=Math.max(3, autoPageSize - 1);
    load();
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
function scheduleEvenFill(){requestAnimationFrame(()=>requestAnimationFrame(evenFillRowHeights))}

async function api(path){const base=String(API_CONFIG.BASE_URL||'').replace(/\/$/,'');const r=await fetch(base+path,{headers:{...BO_AUTH.authHeader(),'X-Brand-Id':'1'},cache:'no-store'});const j=await r.json().catch(()=>({}));if(!r.ok||j.status==='error')throw Error(j.message||'Request failed');return j.data??j}
function dt(v){return window.BO_FORMAT?.dateTime?BO_FORMAT.dateTime(v):(v?String(v).replace('T',' ').slice(0,19):'-')}

/* Time visible, date in the hover tip — the presentation the Security & Audit log uses.
   Both halves come from BO_FORMAT, which is what applies the bo_timezone setting; parsing
   the raw value here would ignore it. Splitting its output keeps the two in step. */
function dtParts(v){const f=String(dt(v)),i=f.indexOf(' ');return i>0?{date:f.slice(0,i),time:f.slice(i+1)}:{date:'',time:f}}
function whenCell(v){const p=dtParts(v);if(!p.date)return '<span class="mad-time">'+esc(p.time)+'</span>';return '<span class="mad-time mad-time-tip" data-date="'+esc(p.date)+'" tabindex="0">'+esc(p.time)+'</span>'}
function parseAfter(x){try{return JSON.parse(x.afterJson||'{}')}catch(e){return {}}}
function ctx(x){const a=parseAfter(x);return a.businessContext||{}}
function fields(x){return ctx(x).fields||{}}
/* The cells below return HTML in which every fixed label is its own text node, so main-i18n's
   exact-match dictionary can translate it; values stay as they are (codes, amounts, months). */
function providerTarget(x){const a=parseAfter(x),f=fields(x),c=ctx(x),name=a.providerName||a.providerCode||f.providerName||f.providerCode||f.counterpartyName||f.counterpartyKey||c.providerCode||c.providerName;if(name)return esc(name);
  /* A currency-profile change carries no provider: name the profile instead of the bare 'Provider' fallback. */
  if(/CURRENCY_PROFILE/.test(String(x.action||'')))return '<span>Currency Profile</span>'+(a.currency?' · '+esc(a.currency):'');
  return '<span>Provider</span>'}
/* data-i18n-code: the backend owns this code list, so main-i18n falls back to a word-by-word
   rendering for a code its dictionary does not know (PROVIDER UPDATED -> 供应商已更新). */
function action(x){return '<span data-i18n-code>'+esc(String(x.action||'UPDATE').replaceAll('_',' '))+'</span>'}
function status(x){const a=parseAfter(x),ok=a.success!==false&&Number(a.httpStatus||200)<400;return `<span class="settlement-status ${ok?'success':'danger'}">${ok?'Success':'Failed'}</span>`}
/* Basis labels as the provider form shows them (main-provider-create: <option value="HOUSE_WIN">House Win / GGR).
   Status: the provider list treats 1 as Active and anything else as Inactive (main-provider-detail). */
const BASIS_LABEL={HOUSE_WIN:'House Win / GGR',TURNOVER:'Turnover'};
function part(label,value){return '<span class="mpa-detail-part"><span>'+esc(label)+'</span>: '+value+'</span>'}
function word(t){return '<span>'+esc(t)+'</span>'}
function detail(x){const a=parseAfter(x),parts=[];if(a.settlementCostPercent!=null)parts.push(part('Provider rate',esc(a.settlementCostPercent+'%')));if(a.settlementCostBasis){const b=String(a.settlementCostBasis).toUpperCase();parts.push(part('Basis',BASIS_LABEL[b]?word(BASIS_LABEL[b]):esc(a.settlementCostBasis)));}if(a.currency)parts.push(part('Currency',esc(a.currency)));if(a.status!=null&&a.status!=='')parts.push(part('Status',word(Number(a.status)===1?'Active':'Inactive')));const e=a.extra||{};if(e.direction)parts.push(word(e.direction==='PAY'?'Pay to provider':'Collect from provider'));if(e.amount!=null)parts.push(part('Amount',esc(e.amount)));if(e.month)parts.push(part('Month',esc(e.month)));if(e.paymentDate)parts.push(part('Payment',esc(e.paymentDate)));if(e.toMonth)parts.push(part('Carried to',esc(e.toMonth)));if(a.balance!=null)parts.push(part('Balance',esc(a.balance)));return parts.length?parts.join(' · '):esc(x.detail||'-')}
/* Same ladder the sibling Providers list paints in .mad-pager .smart-page (main-provider-detail.js):
   first and last page always present, a -2/+2 window around the current one, gap collapsed to an
   ellipsis. Kept identical on purpose so the two tabs of this family read as one control. */
function pageButtons(total){total=Math.max(1,Number(total)||1);const cur=page+1,pages=[],add=n=>{if(n>=1&&n<=total&&!pages.includes(n))pages.push(n)};add(1);for(let n=cur-2;n<=cur+2;n++)add(n);add(total);pages.sort((a,b)=>a-b);let html='<button type="button" class="smart-page nav-text" data-page="'+Math.max(1,cur-1)+'" '+(cur<=1?'disabled':'')+'>Previous</button>',prev=0;pages.forEach(n=>{if(prev&&n-prev>1)html+='<span class="smart-page-ellipsis">…</span>';html+='<button type="button" class="smart-page'+(n===cur?' active':'')+'" data-page="'+n+'"'+(n===cur?' aria-current="page"':'')+'>'+n+'</button>';prev=n});html+='<button type="button" class="smart-page nav-text" data-page="'+Math.min(total,cur+1)+'" '+(cur>=total?'disabled':'')+'>Next</button>';return html}
function pager(){const box=$('mpaPager');if(!box)return;box.innerHTML=totalPages>1?pageButtons(totalPages):''}
async function load(){
  const body=$('mpaRows');
  pageSize=resolvePageSize();
  const size=pageSize;
  body.innerHTML='<tr><td colspan="7" class="mad-empty">Loading activity...</td></tr>';
  try{
    const q=new URLSearchParams({page:String(page),size:String(size)});
    if($('mpaActor')?.value.trim())q.set('actor',$('mpaActor').value.trim());
    if($('reportDateFrom')?.value)q.set('from',$('reportDateFrom').value);
    if($('reportDateTo')?.value)q.set('to',$('reportDateTo').value);
    let d,a;
    if(sortKey&&sortDir){
      const key=[q.get('actor')||'',q.get('from')||'',q.get('to')||''].join('|');
      if(!sortCache||sortCacheKey!==key){
        const all=[];let p=0,tp=1;
        do{const qa=new URLSearchParams(q);qa.set('page',String(p));qa.set('size','500');const r=await api('/admin/main/provider-activity?'+qa);all.push(...(r.content||[]));tp=Number(r.totalPages||1);p++;}while(p<tp);
        sortCache=all;sortCacheKey=key;
      }
      const sorted=mtsSort(sortCache,SORT[sortKey],sortDir);
      const tp=Math.max(1,Math.ceil(sorted.length/size));if(page>=tp)page=tp-1;
      d={totalPages:tp,totalElements:sorted.length};a=sorted.slice(page*size,page*size+size);
    }else{
      d=await api('/admin/main/provider-activity?'+q);a=d.content||[];
    }
    totalPages=Number(d.totalPages||0);
    if(!a.length){
      resetEvenFill();
      body.innerHTML='<tr><td colspan="7" class="mad-empty">No provider business activity found.</td></tr>';
    }else{
      body.innerHTML=a.map(x=>`<tr><td class="mad-time-cell">${whenCell(x.createdAt)}</td><td><b>${providerTarget(x)}</b></td><td>${action(x)}</td><td><b>${esc(x.actor||'SYSTEM')}</b></td><td>${detail(x)}</td><td>${esc(x.ipAddress||'-')}</td><td>${status(x)}</td></tr>`).join('');
      scheduleEvenFill();
    }
    const total=Number(d.totalElements||0),from=total?page*size+1:0,to=Math.min(total,(page+1)*size);
    $('mpaInfo').textContent=`Showing ${from} to ${to} of ${total} entries`;
    pager();
  }catch(e){
    resetEvenFill();
    body.innerHTML=`<tr><td colspan="7" class="mad-empty text-danger">${esc(e.message)}</td></tr>`;
    $('mpaInfo').textContent='Showing 0 to 0 of 0 entries';
    $('mpaPager').innerHTML='';
  }
}
/* ---------------------------------------------------------------------------
   Date-range picker — the fifth copy of the family calendar (the settlement ledger,
   security, profit and the merchant report each carry one; a shared driver is the
   eventual cleanup). The class contract is identical to its siblings so one stylesheet
   serves them all: This Month by default, `in-range` / `selected` / `is-start` /
   `is-end` / `is-preview`, and the panel stays open after the first click so a range
   can be completed. Replaces this page's two native input[type=date] fields.
   --------------------------------------------------------------------------- */
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const pickerState={view:new Date(),mode:'days',yearPageStart:new Date().getFullYear()-5,hover:''};
function p2(n){return String(n).padStart(2,'0')}
function ymd(d){return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())}
function dmy(v){if(!v)return '';const a=String(v).split('-');return a.length===3?`${a[2]} ${MONTHS[Number(a[1])-1]} ${a[0]}`:v}
function startOfWeek(d){const x=new Date(d.getFullYear(),d.getMonth(),d.getDate());x.setDate(x.getDate()-x.getDay());return x}
function endOfWeek(d){const x=startOfWeek(d);x.setDate(x.getDate()+6);return x}
function updateDateLabel(){
  const f=$('reportDateFrom').value,t=$('reportDateTo').value;
  if($('reportDateLabel')) $('reportDateLabel').textContent=f&&t?`${dmy(f)} - ${dmy(t)}`:f?`${dmy(f)} - Select end date`:'Select date range';
}
function markPreset(key){document.querySelectorAll('[data-report-preset]').forEach(b=>b.classList.toggle('active',b.dataset.reportPreset===key))}
function presetRange(key){
  const now=new Date(),today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  let a=new Date(today),b=new Date(today);
  if(key==='yesterday'){a.setDate(a.getDate()-1);b=new Date(a)}
  if(key==='thisWeek'){a=startOfWeek(today);b=endOfWeek(today)}
  if(key==='lastWeek'){a=startOfWeek(today);a.setDate(a.getDate()-7);b=new Date(a);b.setDate(b.getDate()+6)}
  if(key==='thisMonth'){a=new Date(today.getFullYear(),today.getMonth(),1);b=new Date(today)}
  if(key==='lastMonth'){a=new Date(today.getFullYear(),today.getMonth()-1,1);b=new Date(today.getFullYear(),today.getMonth(),0)}
  if(key==='thisYear'){a=new Date(today.getFullYear(),0,1);b=new Date(today.getFullYear(),11,31)}
  if(key==='lastYear'){a=new Date(today.getFullYear()-1,0,1);b=new Date(today.getFullYear()-1,11,31)}
  return [ymd(a),ymd(b)];
}
function renderCalendar(){
  const monthBtn=$('reportCalMonth'),yearBtn=$('reportCalYear'),monthGrid=$('reportCalMonthGrid'),yearGrid=$('reportCalYearGrid'),dayView=$('reportCalDayView'),days=$('reportCalDays');
  if(!monthBtn||!yearBtn||!monthGrid||!yearGrid||!dayView||!days) return;
  monthBtn.innerHTML=MONTHS[pickerState.view.getMonth()]+' <i class="bi bi-chevron-down"></i>';
  yearBtn.innerHTML=pickerState.view.getFullYear()+' <i class="bi bi-chevron-down"></i>';
  monthGrid.innerHTML=MONTHS.map((m,i)=>`<button type="button" data-report-month="${i}" class="${i===pickerState.view.getMonth()?'active':''}">${m}</button>`).join('');
  yearGrid.innerHTML=Array.from({length:12},(_,i)=>pickerState.yearPageStart+i).map(y=>`<button type="button" data-report-year="${y}" class="${y===pickerState.view.getFullYear()?'active':''}">${y}</button>`).join('');
  monthGrid.classList.toggle('show',pickerState.mode==='months');
  yearGrid.classList.toggle('show',pickerState.mode==='years');
  dayView.classList.toggle('hide',pickerState.mode!=='days');
  const y=pickerState.view.getFullYear(),m=pickerState.view.getMonth(),first=new Date(y,m,1),last=new Date(y,m+1,0),start=first.getDay(),total=last.getDate(),from=$('reportDateFrom').value,to=$('reportDateTo').value;
  let html='',prevLast=new Date(y,m,0).getDate();
  for(let i=0;i<start;i++) html+=`<button type="button" class="muted" disabled>${prevLast-start+i+1}</button>`;
  // While only the start is picked, the hovered day previews the far end so the range reads
  // as one continuous strip before anything is committed. Hovering before the start is
  // deliberately ignored: a click there restarts the range, so the preview must not promise
  // something the click will not do.
  const hover=(!to&&from&&pickerState.hover&&pickerState.hover>=from)?pickerState.hover:'';
  const bandEnd=to||hover||'',hasBand=!!(from&&bandEnd);
  for(let d=1;d<=total;d++){
    const val=ymd(new Date(y,m,d));
    const inBand=!!(hasBand&&val>=from&&val<=bandEnd);
    // The anchor is marked as soon as it is picked, band or no band - otherwise the first
    // click looks like it did nothing.
    const isStart=!!(from&&val===from),isEnd=!!(bandEnd&&val===bandEnd);
    const isPreview=!!(hover&&val===hover);
    html+=`<button type="button" data-report-day="${val}" class="${inBand?'in-range':''} ${isStart||isEnd?'selected':''} ${isStart?'is-start':''} ${isEnd?'is-end':''} ${isPreview?'is-preview':''}">${d}</button>`;
  }
  for(let i=1;i<=42-(start+total);i++) html+=`<button type="button" class="muted" disabled>${i}</button>`;
  days.innerHTML=html;
}
function setRange(a,b,preset){
  $('reportDateFrom').value=a||'';
  $('reportDateTo').value=b||'';
  updateDateLabel();
  markPreset(preset||'');
  renderCalendar();
}
function onRangeApplied(){page=0;load()}
function setupDatePicker(){
  if(!$('reportDateTrigger')) return;
  const [a,b]=presetRange('today');
  pickerState.view=new Date(a+'T00:00:00');
  setRange(a,b,'today');
  $('reportDateTrigger').addEventListener('click',e=>{e.stopPropagation();$('reportRangePicker').classList.toggle('show');pickerState.mode='days';pickerState.hover='';renderCalendar();});
  listen(document,'click',e=>{if(!e.target.closest('.ref-range-wrap')) $('reportRangePicker')?.classList.remove('show');});
  document.querySelectorAll('[data-report-preset]').forEach(btn=>btn.addEventListener('click',e=>{
    e.stopPropagation();
    const key=btn.dataset.reportPreset,[aa,bb]=presetRange(key);
    pickerState.view=new Date(aa+'T00:00:00');
    setRange(aa,bb,key);
    $('reportRangePicker').classList.remove('show');
    onRangeApplied();
  }));
  $('reportCalPrev').onclick=()=>{if(pickerState.mode==='years') pickerState.yearPageStart-=12; else pickerState.view=new Date(pickerState.view.getFullYear(),pickerState.view.getMonth()-1,1);renderCalendar();};
  $('reportCalNext').onclick=()=>{if(pickerState.mode==='years') pickerState.yearPageStart+=12; else pickerState.view=new Date(pickerState.view.getFullYear(),pickerState.view.getMonth()+1,1);renderCalendar();};
  $('reportCalMonth').onclick=()=>{pickerState.mode=pickerState.mode==='months'?'days':'months';renderCalendar();};
  $('reportCalYear').onclick=()=>{pickerState.mode=pickerState.mode==='years'?'days':'years';renderCalendar();};
  $('reportCalMonthGrid').onclick=e=>{const b=e.target.closest('[data-report-month]');if(!b)return;pickerState.view=new Date(pickerState.view.getFullYear(),Number(b.dataset.reportMonth),1);pickerState.mode='days';renderCalendar();};
  $('reportCalYearGrid').onclick=e=>{const b=e.target.closest('[data-report-year]');if(!b)return;pickerState.view=new Date(Number(b.dataset.reportYear),pickerState.view.getMonth(),1);pickerState.mode='days';renderCalendar();};
  $('reportCalDays').addEventListener('mouseover',e=>{
    const b=e.target.closest('[data-report-day]');
    const v=b?b.dataset.reportDay:'';
    if(pickerState.hover===v) return;
    pickerState.hover=v;
    if($('reportDateFrom').value&&!$('reportDateTo').value) renderCalendar();
  });
  $('reportCalDays').addEventListener('mouseleave',()=>{
    if(!pickerState.hover) return;
    pickerState.hover='';
    if($('reportDateFrom').value&&!$('reportDateTo').value) renderCalendar();
  });
  $('reportCalDays').addEventListener('click',e=>{
    e.stopPropagation();
    const b=e.target.closest('[data-report-day]');
    if(!b) return;
    const val=b.dataset.reportDay,f=$('reportDateFrom'),t=$('reportDateTo');
    if(!f.value||(f.value&&t.value)||val<f.value){
      f.value=val;t.value='';pickerState.hover='';markPreset('');updateDateLabel();renderCalendar();
      return; // stays open for the second click
    }
    t.value=val;pickerState.hover='';markPreset('');updateDateLabel();renderCalendar();
    $('reportRangePicker').classList.remove('show');
    onRangeApplied();
  });
}

BO_AUTH.requireLogin();setupDatePicker();
load().then(()=>requestAnimationFrame(()=>{
  if(pageSizeEl&&isAutoPageSize(pageSizeEl.value)){
    autoPageSize=null;
    page=0;
    load();
  }
}));
{
  const head=$('mpaRows')?.closest('table')?.querySelector('thead');
  mtsBind(head,listen,key=>{[sortKey,sortDir]=mtsNext(sortKey,sortDir,key);mtsSyncHeads(head,sortKey,sortDir);page=0;load();});
  mtsSyncHeads(head,sortKey,sortDir);
}
$('mpaRefresh')?.addEventListener('click',()=>{sortCache=null;page=0;load()});
$('mpaActor')?.addEventListener('change',()=>{sortCache=null;page=0;load()});
$('mpaPager')?.addEventListener('click',e=>{const b=e.target.closest('[data-page]');if(!b||b.disabled)return;const p=Number(b.dataset.page)-1;if(!Number.isFinite(p)||p===page)return;page=p;load()});
pageSizeEl?.addEventListener('change',()=>{autoPageSize=null;page=0;load()});
listen(window,'resize',()=>{
  if(!pageSizeEl||!isAutoPageSize(pageSizeEl.value)) return;
  clearTimeout(resizeTimer);
  resizeTimer=setTimeout(()=>{autoPageSize=null;page=0;load()},120);
});
})();


/* Float tip for the Date & Time column. The cell's own ::after tip is unusable here for the
   same reason as on the Security log: the table sits inside clipping ancestors, so a tip drawn
   above the first row is cut. A fixed-position element escapes the clip and paints over
   everything, and it flips below the cell when there is no room above. Same runtime as
   main-admin-security.js / main-merchant-security.js — the repo already carries several copies
   of the date picker for the same reason, and a shared driver is the eventual cleanup. */
(function(){
  'use strict';
  /* Both IIFEs in this file share one registry per run; see the note at the top of the file. */
  var unbinds=(window.__boMpaUnbinds=window.__boMpaUnbinds||[]);
  var listen=function(target,type,fn,opt){ target.addEventListener(type,fn,opt); unbinds.push(function(){target.removeEventListener(type,fn,opt);}); };
  var tip = null, host = null;
  function box(){
    if(!tip || !tip.isConnected){
      tip = document.createElement('div');
      tip.className = 'mad-float-tip';
      tip.setAttribute('aria-hidden', 'true');
      document.body.appendChild(tip);
    }
    return tip;
  }
  function hide(){ host = null; if(tip){ tip.classList.remove('is-on'); tip.classList.remove('is-below'); } }
  function place(target){
    var text = target.getAttribute('data-date');
    if(!text){ hide(); return; }
    host = target;
    var t = box();
    t.textContent = text;
    t.classList.add('is-on');
    var r = target.getBoundingClientRect();
    var tr = t.getBoundingClientRect();
    var above = r.top - tr.height - 10;
    var below = above < 8;
    t.classList.toggle('is-below', below);
    var left = Math.max(8, Math.min(r.left, window.innerWidth - tr.width - 8));
    t.style.left = Math.round(left) + 'px';
    t.style.top = Math.round(below ? r.bottom + 10 : above) + 'px';
  }
  listen(document,'mouseover', function(e){
    var el = e.target && e.target.closest ? e.target.closest('.mad-time-tip') : null;
    if(el){ if(el !== host) place(el); return; }
    if(host) hide();
  });
  listen(document,'focusin', function(e){
    var el = e.target && e.target.closest ? e.target.closest('.mad-time-tip') : null;
    if(el) place(el);
  });
  listen(document,'focusout', hide);
  listen(window,'scroll', hide, true);
  listen(window,'resize', hide);
})();
