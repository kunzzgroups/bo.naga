/* Main panel: SMS Credit Approval (main-sms-credit.html).

   One panel, two queues switched by the pills: Pending Requests (merchant top-ups waiting for
   Main to approve or reject) and Unresolved Reservations (sends whose Anchor provider result is not
   settled). The API calls are the ones sms-credit.js made for this page, unchanged:
     GET  /admin/sms-credit/pending          -> [{id, brand_id, units, payment_reference, created_at}]
     GET  /admin/sms-credit/unresolved       -> [{id, brand_id, state, provider_reference, updated_at}]
     POST /admin/sms-credit/review/{id}      {decision: APPROVE|REJECT, note}
     POST /admin/sms-credit/reconcile/{id}   {decision: ACCEPTED|REJECTED, note}
   sms-credit.js still serves the merchant-side page (sms-credit.html, data-mode="overview").
   Merchant names come from /admin/merchants (the list the Merchants page uses); a brand the list
   does not know shows as "Brand #id". Every decision needs a note, as before. */
(function(){
'use strict';
const page=document.getElementById('smsCreditPage');
if(!page)return;
if(window.__boMscUnbind)window.__boMscUnbind();
const unbinds=[];
const listen=(target,type,fn,opt)=>{if(!target)return;target.addEventListener(type,fn,opt);unbinds.push(()=>target.removeEventListener(type,fn,opt));};
window.__boMscUnbind=()=>{unbinds.forEach(fn=>fn());unbinds.length=0;};

/* Chinese wording for this page. Kept here rather than in main-i18n-translations.js so a change to
   this page does not re-pin that file on every page; main-i18n.js reads the dictionary live, and its
   observer translates what this script paints. */
(function(){const T=window.MAIN_I18N_TRANSLATIONS=window.MAIN_I18N_TRANSLATIONS||{};const zh=T['zh-CN']=T['zh-CN']||{};const add={
  "SMS Credit Approval": "短信点数审批",
  "Pending Requests": "待审核申请",
  "Units Awaiting": "待审核点数",
  "Unresolved": "未解决",
  "Unresolved Reservations": "未解决预留",
  "Search request / reference...": "搜索申请编号 / 参考号...",
  "Units": "点数",
  "State": "状态",
  "Provider Reference": "供应商参考号",
  "Approve SMS Credit": "批准短信点数",
  "Reject SMS Credit": "拒绝短信点数",
  "Confirm Charged": "确认已扣费",
  "Confirm Rejected": "确认未发送",
  "Confirm charged": "确认已扣费",
  "Confirm rejected": "确认未发送",
  "Review Note": "审核备注",
  "Provider Evidence": "供应商证据",
  "Review completed.": "审核完成。",
  "Reservation reconciled.": "预留已处理。",
  "No SMS credit requests waiting for review.": "没有待审核的短信点数申请。",
  "No unresolved SMS reservations.": "没有未解决的短信预留。",
  "Payment Ref.": "付款参考号",
  "Provider Ref.": "供应商参考号",
  "Verify the payment independently before approving. Approved units go straight into the merchant's balance.": "批准前请独立核实这笔付款。批准后点数会直接进入商户余额。",
  "Reconcile only after verifying the actual Anchor provider result. Never release an unknown send without evidence.": "请先在 Anchor 供应商确认真实结果再处理。没有证据，不要释放未知的发送。",
  "Verify the payment independently first. Approved units go straight into the merchant’s balance.": "请先独立核实这笔付款。批准后点数会直接进入商户余额。",
  "The request will be closed; the merchant has to submit a new one.": "申请会被关闭，商户需要重新提交。",
  "Choose this only if the Anchor provider shows the message was sent.": "只有在 Anchor 供应商显示已发送时才选这个。",
  "Choose this only if the Anchor provider shows the message was not sent.": "只有在 Anchor 供应商显示未发送时才选这个。",
  "Top-up requests waiting for review": "等待审核的充值申请",
  "SMS units in those requests": "这些申请里的短信点数",
  "Reservations whose provider result is not settled": "供应商结果尚未确定的预留"
};for(const k in add)if(!(k in zh))zh[k]=add[k];try{window.MainI18n&&MainI18n.refresh&&MainI18n.refresh();}catch(e){}})();
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const base=()=>String((window.API_CONFIG&&API_CONFIG.BASE_URL)||'').replace(/\/$/,'');
const authHeader=()=>(window.BO_AUTH&&BO_AUTH.authHeader)?BO_AUTH.authHeader():{};

const state={view:'requests',requests:[],reservations:[],merchants:new Map(),q:'',merchant:'',page:1,sortKey:'',sortDir:0,busy:false,ready:false,selected:null};

async function request(path,body){
  const response=await fetch(base()+'/admin/sms-credit'+path,{method:body?'POST':'GET',headers:{...authHeader(),...(body?{'Content-Type':'application/json'}:{})},cache:'no-store',...(body?{body:JSON.stringify(body)}:{})});
  const json=await response.json();
  if(!response.ok||json.status!=='success')throw new Error(json.message||'Request failed');
  return json.data;
}
async function loadMerchants(){
  try{
    const r=await fetch(base()+'/admin/merchants',{headers:authHeader(),cache:'no-store'});
    const j=await r.json();
    const rows=Array.isArray(j.data)?j.data:(Array.isArray(j)?j:[]);
    state.merchants=new Map(rows.map(b=>[String(b.id),{name:String(b.name||b.code||''),code:String(b.code||'')}]));
  }catch(e){state.merchants=new Map();}
}

/* ---------- formatting ---------- */
const merchantName=id=>{const m=state.merchants.get(String(id));return m&&m.name?m.name:''};
function merchantCell(id){
  if(id==null||id==='')return '<span class="msc-dim">—</span>';
  const name=merchantName(id);
  return name?`<div class="msc-merchant"><b>${esc(name)}</b><small>Brand #${esc(id)}</small></div>`:`<div class="msc-merchant"><b>Brand #${esc(id)}</b></div>`;
}
const pad=n=>String(n).padStart(2,'0');
function parseTime(v){if(!v)return null;const d=new Date(v);return isNaN(d.getTime())?null:d;}
function stamp(v){const d=parseTime(v);if(!d)return v?esc(v):'<span class="msc-dim">—</span>';return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;}
/* How long a request has waited. Over two days is flagged: someone should have looked at it. */
function age(v){
  const d=parseTime(v);if(!d)return '';
  const mins=Math.max(0,Math.round((Date.now()-d.getTime())/60000));
  const txt=mins<60?`${mins} min ago`:(mins<1440?`${Math.floor(mins/60)} hr ago`:`${Math.floor(mins/1440)} day${mins>=2880?'s':''} waiting`);
  return `<small class="msc-age${mins>=2880?' is-old':''}">${txt}</small>`;
}
const units=v=>{const n=Number(v);return Number.isFinite(n)?n.toLocaleString('en-MY'):esc(v??'—');};
function statePill(v){
  const s=String(v||'').trim();
  if(!s)return '<span class="msc-dim">—</span>';
  const cls=/unknown|fail|error/i.test(s)?'is-bad':(/pend|reserv|wait|process/i.test(s)?'is-warn':'is-neutral');
  return `<span class="msc-pill ${cls}">${esc(s)}</span>`;
}
function refCell(v){
  const s=String(v??'').trim();
  if(!s)return '<span class="msc-dim">—</span>';
  return `<span class="msc-ref" title="${esc(s)}">${esc(s)}</span><button type="button" class="msc-copy" data-msc-copy="${esc(s)}" aria-label="Copy reference" title="Copy"><i class="bi bi-copy" aria-hidden="true"></i></button>`;
}

/* ---------- filter, sort, page ---------- */
const SORT={
  requests:{id:x=>String(x.id??''),merchant:x=>(merchantName(x.brand_id)||('brand #'+(x.brand_id??''))).toLowerCase(),units:x=>x.units==null||x.units===''?null:Number(x.units),ref:x=>String(x.payment_reference??'').toLowerCase()||null,created:x=>{const d=parseTime(x.created_at);return d?d.getTime():null}},
  reservations:{id:x=>String(x.id??''),merchant:x=>(merchantName(x.brand_id)||('brand #'+(x.brand_id??''))).toLowerCase(),state:x=>String(x.state??'').toLowerCase()||null,ref:x=>String(x.provider_reference??'').toLowerCase()||null,updated:x=>{const d=parseTime(x.updated_at);return d?d.getTime():null}}
};
const isEmpty=v=>v===null||v===undefined||v===''||(typeof v==='number'&&!Number.isFinite(v));
function sorted(list){
  const get=(SORT[state.view]||{})[state.sortKey];
  if(!get||!state.sortDir)return list;
  return list.map((x,i)=>({x,i,v:get(x)})).sort((a,b)=>{
    const ea=isEmpty(a.v),eb=isEmpty(b.v);
    if(ea||eb)return ea===eb?a.i-b.i:(ea?1:-1);
    const c=typeof a.v==='number'&&typeof b.v==='number'?a.v-b.v:String(a.v).localeCompare(String(b.v),undefined,{numeric:true});
    return c?c*state.sortDir:a.i-b.i;
  }).map(k=>k.x);
}
function filtered(){
  const list=state.view==='requests'?state.requests:state.reservations;
  const q=state.q.trim().toLowerCase();
  return list.filter(x=>{
    if(state.merchant&&String(x.brand_id)!==state.merchant)return false;
    if(!q)return true;
    return [x.id,x.brand_id,merchantName(x.brand_id),x.payment_reference,x.provider_reference,x.state].map(v=>String(v??'').toLowerCase()).join(' ').includes(q);
  });
}
function pageButtons(current,total){
  total=Math.max(1,Number(total)||1);current=Math.max(1,Math.min(Number(current)||1,total));
  const pages=[],add=n=>{if(n>=1&&n<=total&&!pages.includes(n))pages.push(n);};
  add(1);for(let n=current-2;n<=current+2;n++)add(n);add(total);pages.sort((a,b)=>a-b);
  let html=`<button type="button" class="smart-page nav-text" data-page="${Math.max(1,current-1)}" ${current<=1?'disabled':''}>Previous</button>`,prev=0;
  pages.forEach(n=>{if(prev&&n-prev>1)html+='<span class="smart-page-ellipsis">…</span>';html+=`<button type="button" class="smart-page ${n===current?'active':''}" data-page="${n}" ${n===current?'aria-current="page"':''}>${n}</button>`;prev=n;});
  return html+`<button type="button" class="smart-page nav-text" data-page="${Math.min(total,current+1)}" ${current>=total?'disabled':''}>Next</button>`;
}

/* ---------- render ---------- */
function setText(id,v){const el=$(id);if(el)el.textContent=v;}
function renderCounts(){
  setText('mscCountRequests',String(state.requests.length));
  setText('mscCountReservations',String(state.reservations.length));
  setText('mscKpiRequests',String(state.requests.length));
  setText('mscKpiUnits',state.requests.reduce((s,x)=>s+(Number(x.units)||0),0).toLocaleString('en-MY'));
  setText('mscKpiReservations',String(state.reservations.length));
  const c=$('mscCountReservations');if(c)c.classList.toggle('is-hot',state.reservations.length>0);
}
function rowHtml(x){
  const dis=state.busy||!state.ready?' disabled':'';
  const id=esc(x.id);
  if(state.view==='requests'){
    return `<tr><td><span class="msc-id" title="${id}">${id}</span></td><td>${merchantCell(x.brand_id)}</td><td class="mre-num msc-units">${units(x.units)}</td><td>${refCell(x.payment_reference)}</td><td>${stamp(x.created_at)}${age(x.created_at)}</td>`+
      `<td class="msc-action-cell"><div class="mad-actions msc-actions"><button type="button" class="mad-icon-btn msc-ok" data-msc-review="APPROVE" data-id="${id}" data-tip="Approve" aria-label="Approve ${id}"${dis}><i class="bi bi-check-lg" aria-hidden="true"></i></button><button type="button" class="mad-icon-btn is-danger msc-no" data-msc-review="REJECT" data-id="${id}" data-tip="Reject" aria-label="Reject ${id}"${dis}><i class="bi bi-x-lg" aria-hidden="true"></i></button></div></td></tr>`;
  }
  return `<tr><td><span class="msc-id" title="${id}">${id}</span></td><td>${merchantCell(x.brand_id)}</td><td>${statePill(x.state)}</td><td>${refCell(x.provider_reference)}</td><td>${stamp(x.updated_at)}</td>`+
    `<td class="msc-action-cell"><div class="mad-actions msc-actions"><button type="button" class="mad-icon-btn msc-ok" data-msc-review="ACCEPTED" data-id="${id}" data-tip="Confirm charged" aria-label="Confirm charged ${id}"${dis}><i class="bi bi-check-lg" aria-hidden="true"></i></button><button type="button" class="mad-icon-btn is-danger msc-no" data-msc-review="REJECTED" data-id="${id}" data-tip="Confirm rejected" aria-label="Confirm rejected ${id}"${dis}><i class="bi bi-x-lg" aria-hidden="true"></i></button></div></td></tr>`;
}
function tbody(){return $(state.view==='requests'?'creditRequests':'creditUnresolved');}
function render(){
  renderCounts();
  const body=tbody();if(!body)return;
  if(!state.ready){return;}
  const all=sorted(filtered());
  const raw=$('mscPageSize')?.value;
  const size=window.boMad?boMad.resolve(raw,body):(raw==='All'?Math.max(1,all.length):(Number(raw)||10));
  const pages=Math.max(1,Math.ceil(all.length/size));
  state.page=Math.min(Math.max(1,state.page),pages);
  const start=(state.page-1)*size,slice=all.slice(start,start+size);
  const empty=state.view==='requests'?'No SMS credit requests waiting for review.':'No unresolved SMS reservations.';
  const none=(state.view==='requests'?state.requests:state.reservations).length?'No records match the current filters.':empty;
  body.innerHTML=slice.length?slice.map(rowHtml).join(''):`<tr><td colspan="6" class="mad-empty">${none}</td></tr>`;
  setText('mscShowing',all.length?`Showing ${start+1} to ${start+slice.length} of ${all.length} entries`:'Showing 0 to 0 of 0 entries');
  const pager=$('mscPager');if(pager)pager.innerHTML=all.length?pageButtons(state.page,pages):'';
  window.boMad&&boMad.settle&&boMad.settle(body,render);
}
function message(text,isError){
  const el=$('creditStatus');if(!el)return;
  el.textContent=text||'';el.hidden=!text;el.classList.toggle('is-error',!!isError);
}
function fillMerchantFilter(){
  const sel=$('mscMerchant');if(!sel)return;
  const ids=[...new Set([...state.requests,...state.reservations].map(x=>String(x.brand_id??'')).filter(Boolean))];
  const old=sel.value;
  const opts=ids.map(id=>({id,label:merchantName(id)||('Brand #'+id)})).sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true}));
  sel.innerHTML='<option value="">All Merchants</option>'+opts.map(o=>`<option value="${esc(o.id)}">${esc(o.label)}</option>`).join('');
  sel.value=ids.includes(old)?old:'';state.merchant=sel.value;
}

/* ---------- load ---------- */
async function load(){
  if(state.busy)return;
  state.busy=true;state.ready=false;message('');
  const btn=$('creditRefresh');if(btn)btn.disabled=true;
  ['creditRequests','creditUnresolved'].forEach(id=>{const b=$(id);if(b)b.innerHTML='<tr><td colspan="6" class="mad-empty">Loading...</td></tr>';});
  try{
    const [pending,unresolved]=await Promise.all([request('/pending'),request('/unresolved'),state.merchants.size?null:loadMerchants()]);
    if(!Array.isArray(pending))throw new Error('Invalid review response');
    if(!Array.isArray(unresolved))throw new Error('Invalid reservation response');
    state.requests=pending;state.reservations=unresolved;state.ready=true;
    fillMerchantFilter();
  }catch(e){
    state.requests=[];state.reservations=[];
    ['creditRequests','creditUnresolved'].forEach(id=>{const b=$(id);if(b)b.innerHTML=`<tr><td colspan="6" class="mad-empty text-danger">${esc(e.message)}</td></tr>`;});
    setText('mscShowing','Showing 0 to 0 of 0 entries');const p=$('mscPager');if(p)p.innerHTML='';
    renderCounts();
  }finally{
    state.busy=false;if(btn)btn.disabled=false;
    if(state.ready)render();
  }
}

/* ---------- view, sort, filters ---------- */
function setView(view){
  state.view=view;state.page=1;state.sortKey='';state.sortDir=0;
  page.querySelectorAll('[data-msc-view]').forEach(b=>{const on=b.dataset.mscView===view;b.classList.toggle('is-active',on);b.setAttribute('aria-pressed',on?'true':'false');});
  page.querySelectorAll('[data-msc-for]').forEach(el=>{el.hidden=el.dataset.mscFor!==view;});
  syncSortHeads();render();
}
function syncSortHeads(){
  page.querySelectorAll('.msc-table thead [data-msc-sort]').forEach(btn=>{
    const th=btn.closest('th'),inView=btn.closest('[data-msc-for]')?.dataset.mscFor===state.view;
    const on=inView&&btn.dataset.mscSort===state.sortKey&&state.sortDir!==0;
    th.classList.toggle('is-sorted',on);th.classList.toggle('is-asc',on&&state.sortDir===1);th.classList.toggle('is-desc',on&&state.sortDir===-1);
    th.setAttribute('aria-sort',on?(state.sortDir===1?'ascending':'descending'):'none');
  });
}
function toggleSort(key){
  if(state.sortKey!==key){state.sortKey=key;state.sortDir=1;}
  else{state.sortDir=state.sortDir===1?-1:(state.sortDir===-1?0:1);if(!state.sortDir)state.sortKey='';}
  state.page=1;syncSortHeads();render();
}
listen(page,'click',e=>{
  const v=e.target.closest('[data-msc-view]');if(v){setView(v.dataset.mscView);return;}
  const s=e.target.closest('[data-msc-sort]');if(s){toggleSort(s.dataset.mscSort);return;}
  const p=e.target.closest('#mscPager [data-page]');if(p&&!p.disabled){state.page=Number(p.dataset.page)||1;render();return;}
  const c=e.target.closest('[data-msc-copy]');if(c){navigator.clipboard?.writeText(c.dataset.mscCopy).then(()=>{c.classList.add('is-done');setTimeout(()=>c.classList.remove('is-done'),1200);}).catch(()=>{});return;}
  const r=e.target.closest('[data-msc-review]');if(r&&!r.disabled)openReview(r.dataset.mscReview,r.dataset.id);
});
listen(page,'keydown',e=>{const s=e.target.closest('[data-msc-sort]');if(s&&(e.key==='Enter'||e.key===' ')){e.preventDefault();toggleSort(s.dataset.mscSort);}});
listen($('mscSearch'),'input',()=>{state.q=$('mscSearch').value||'';state.page=1;render();});
listen($('mscMerchant'),'change',()=>{state.merchant=$('mscMerchant').value||'';state.page=1;render();});
listen($('mscPageSize'),'change',()=>{state.page=1;render();});
listen($('creditRefresh'),'click',load);

/* ---------- review dialog ---------- */
const dialog=$('creditReview'),form=$('creditReviewForm');
const COPY={
  APPROVE:{title:'Approve SMS Credit',ok:'Approve',label:'Review Note',warn:'Verify the payment independently first. Approved units go straight into the merchant’s balance.',danger:false},
  REJECT:{title:'Reject SMS Credit',ok:'Reject',label:'Review Note',warn:'The request will be closed; the merchant has to submit a new one.',danger:true},
  ACCEPTED:{title:'Confirm Charged',ok:'Confirm Charged',label:'Provider Evidence',warn:'Choose this only if the Anchor provider shows the message was sent.',danger:false},
  REJECTED:{title:'Confirm Rejected',ok:'Confirm Rejected',label:'Provider Evidence',warn:'Choose this only if the Anchor provider shows the message was not sent.',danger:true}
};
function openReview(decision,id){
  if(state.busy||!state.ready||!dialog||!form)return;
  const reconcile=decision==='ACCEPTED'||decision==='REJECTED';
  const entry=(reconcile?state.reservations:state.requests).find(x=>String(x.id)===String(id));
  if(!entry)return;
  state.selected={entry,decision,reconcile};
  const c=COPY[decision];
  setText('creditReviewTitle',c.title);
  const ok=$('creditConfirm');if(ok){ok.textContent=c.ok;ok.classList.toggle('mad-btn-primary',!c.danger);ok.classList.toggle('mad-btn-danger',c.danger);}
  setText('creditNoteLabel',c.label);
  const warn=$('creditReviewWarn');if(warn)warn.querySelector('span').textContent=c.warn;
  const name=merchantName(entry.brand_id);
  const pairs=reconcile
    ?[['Merchant',(name?name+' ':'')+'(Brand #'+entry.brand_id+')'],['Reference',entry.id],['State',entry.state||'—'],['Provider Ref.',entry.provider_reference||'—']]
    :[['Merchant',(name?name+' ':'')+'(Brand #'+entry.brand_id+')'],['Units',Number.isFinite(Number(entry.units))?Number(entry.units).toLocaleString('en-MY'):entry.units],['Payment Ref.',entry.payment_reference||'—'],['Request',entry.id]];
  const info=$('creditReviewInfo');if(info)info.innerHTML=pairs.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  form.reset();
  const er=$('creditReviewError');if(er){er.textContent='';er.hidden=true;}
  dialog.showModal();
  form.elements.note?.focus();
}
function closeReview(){if(state.busy)return;state.selected=null;dialog?.close();}
listen($('creditCancel'),'click',closeReview);
listen($('creditClose'),'click',closeReview);
listen(dialog,'cancel',e=>{if(state.busy)e.preventDefault();else state.selected=null;});
listen(form,'submit',async e=>{
  e.preventDefault();
  if(state.busy||!state.ready||!state.selected||!form.reportValidity())return;
  const item=state.selected,note=form.elements.note.value.trim();
  if(!note){form.elements.note.focus();return;}
  state.busy=true;
  const ok=$('creditConfirm');if(ok)ok.disabled=true;
  try{
    await request((item.reconcile?'/reconcile/':'/review/')+encodeURIComponent(item.entry.id),{decision:item.decision,note});
    state.selected=null;dialog.close();
    state.busy=false;
    await load();
    message(item.reconcile?'Reservation reconciled.':'Review completed.');
  }catch(err){
    state.busy=false;
    const er=$('creditReviewError');if(er){er.textContent=err.message;er.hidden=false;}
  }finally{
    if(ok)ok.disabled=false;
  }
});

load();
})();
