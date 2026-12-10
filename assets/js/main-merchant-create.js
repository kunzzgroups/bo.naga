(function(){
 'use strict';
 const $=id=>document.getElementById(id), status=$('merchantCreateStatus');
 const form=$('merchantBrandForm');
 if(!form||!status||form.dataset.provisionBound==='1')return;
 form.dataset.provisionBound='1';
 const deploymentView=new URLSearchParams(location.search).get('deployment');
 const viewOnly=deploymentView!==null;
 const currentPage=()=>form.isConnected&&document.getElementById('merchantBrandForm')===form;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 async function api(path,opt={}){const r=await fetch(API_CONFIG.BASE_URL+path,{cache:'no-store',...opt});const j=await r.json().catch(()=>({}));if(!r.ok||j.status==='error'){const error=new Error(j.message||('Request failed (HTTP '+r.status+')'));error.data=j.data;throw error;}return j.data;}
 const hdr=()=>({'Content-Type':'application/json',...BO_AUTH.authHeader()});

 let platformProviders=[];
 let pricingReady=false;
 let currencyOptions=[];
 let nativeAccounting=null;
 const selectedCodes=new Set();
 const overrideByCode=new Map();
 const enabledCurrencies=new Set(['MYR']);
 const currencyModalDraft=new Set(['MYR']);
 const currencyModalSelected=new Set();
 let providerSearch='';

 function setStatus(msg, kind){
  if(!status) return;
  status.textContent=msg||'';
  status.className='upload-status mb-3'+(kind?(' '+kind):'');
 }

 function primaryCurrency(){
  return String($('merchantCurrency')?.value||'').trim().toUpperCase();
 }
 function normalizeCurrencyCode(raw){
  return String(raw||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
 }
 function activeCurrencyRows(){
  const rows=currencyOptions.length?currencyOptions:[{currencyCode:'MYR',displayName:'Malaysian Ringgit',rateFromBase:1,status:1}];
  return rows.filter(x=>Number(x.status??1)===1);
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
  currencyOptions.push({
   currencyCode:key,
   displayName:name||key,
   rateFromBase:1,
   decimalPlaces:2,
   status:1,
   _local:true
  });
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
  const primary=primaryCurrency();
  if(nativeAccounting===null) throw new Error("Currency configuration unavailable. Reload the page before creating a merchant.");
  if(!primary) throw new Error("Select a primary currency.");
  if(nativeAccounting){
   if(!currencyOptions.some(r=>!r._local && Number(r.status)===1 && normalizeCurrencyCode(r.currencyCode)===primary)) throw new Error("Select an active configured currency.");
   return [primary];
  }
  syncEnabledWithPrimary();
  return [...enabledCurrencies].filter(Boolean);
 }
 function setCurrencyModalStatus(msg, kind){
  const el=$('merchantCurrencyModalStatus');
  if(!el) return;
  el.textContent=msg||'';
  el.className='upload-status mb-0'+(kind?(' '+kind):'');
 }
 function currencyModalItemHtml(code, side){
  const selected=currencyModalSelected.has(code+'|'+side);
  // Only the left (Added) pane carries a discard control: Apply never commits that pane, so a
  // staged code can be dropped outright. The right pane IS the committed list.
  const remove=side==='added'
   ?`<span class="mac-currency-pane-item-remove" role="button" tabindex="0" data-mac-currency-remove="${esc(code)}" aria-label="Discard ${esc(code)}" title="Discard ${esc(code)}">&times;</span>`
   :'';
  return `<button type="button" class="mac-currency-pane-item${selected?' is-selected':''}" role="listitem" data-mac-currency-side="${side}" data-mac-currency-code="${esc(code)}" aria-pressed="${selected?'true':'false'}">
    <span class="mac-currency-pane-item-code">${esc(code)}</span>${remove}
  </button>`;
 }
 function renderCurrencyDualLists(){
  const addedList=$('merchantCurrencyAddedList');
  const availableList=$('merchantCurrencyAvailableList');
  const addedCount=$('merchantCurrencyAddedCount');
  const availableCount=$('merchantCurrencyAvailableCount');
  if(!addedList || !availableList) return;
  // currencyModalDraft = Available (dropdown source). Added = catalog leftovers / typed staging.
  const available=[...currencyModalDraft].filter(Boolean).sort((a,b)=>a.localeCompare(b));
  const availablePool=new Set();
  activeCurrencyRows().forEach(x=>{
   const code=String(x.currencyCode||'').toUpperCase();
   if(code) availablePool.add(code);
  });
  const added=[...availablePool].filter(code=>!currencyModalDraft.has(code)).sort((a,b)=>a.localeCompare(b));
  addedList.innerHTML=added.length?added.map(code=>currencyModalItemHtml(code,'added')).join(''):'<div class="mac-currency-modal-empty">No currencies added yet.</div>';
  availableList.innerHTML=available.length?available.map(code=>currencyModalItemHtml(code,'available')).join(''):'<div class="mac-currency-modal-empty">No currencies in Available.</div>';
  if(addedCount) addedCount.textContent=String(added.length);
  if(availableCount) availableCount.textContent=String(available.length);
  const canToAdded=[...currencyModalSelected].some(key=>key.endsWith('|available'));
  const canToAvailable=[...currencyModalSelected].some(key=>key.endsWith('|added'));
  const moveLeftBtn=$('merchantCurrencyMoveLeft');
  const moveRightBtn=$('merchantCurrencyMoveRight');
  if(moveLeftBtn) moveLeftBtn.disabled=!canToAdded;
  if(moveRightBtn) moveRightBtn.disabled=!canToAvailable;
 }
 function toggleCurrencyModalSelection(code, side){
  const key=code+'|'+side;
  if(currencyModalSelected.has(key)) currencyModalSelected.delete(key);
  else{
   // Keep selection within one side for clearer transfer actions.
   [...currencyModalSelected].forEach(k=>{ if(!k.endsWith('|'+side)) currencyModalSelected.delete(k); });
   currencyModalSelected.add(key);
  }
  renderCurrencyDualLists();
 }
 function discardStagedCurrency(code){
  const key=normalizeCurrencyCode(code);
  if(!key) return;
  // The left pane is derived (activeCurrencyRows − draft), so dropping the catalog entry is the
  // only lever that removes it. Apply commits the right pane alone, so nothing committed changes.
  const i=currencyOptions.findIndex(x=>String(x.currencyCode||'').toUpperCase()===key);
  if(i>=0) currencyOptions.splice(i,1);
  currencyModalSelected.delete(key+'|added');
  setCurrencyModalStatus(key+' discarded.', 'success');
  renderCurrencyDualLists();
 }
 function moveSelectedToAdded(){
  const codes=[...currencyModalSelected].filter(key=>key.endsWith('|available')).map(key=>key.split('|')[0]).filter(Boolean);
  if(!codes.length){ setCurrencyModalStatus('Select a currency on the right (Available) to move to Added.', 'error'); return; }
  codes.forEach(code=>{ ensureCurrencyOption(code, currencyRowByCode(code)?.displayName || code); currencyModalDraft.delete(code); });
  currencyModalSelected.clear(); setCurrencyModalStatus(''); renderCurrencyDualLists();
 }
 function moveSelectedToAvailable(){
  const codes=[...currencyModalSelected].filter(key=>key.endsWith('|added')).map(key=>key.split('|')[0]).filter(Boolean);
  if(!codes.length){ setCurrencyModalStatus('Select a currency on the left (Added) to move to Available.', 'error'); return; }
  codes.forEach(code=>{ ensureCurrencyOption(code, currencyRowByCode(code)?.displayName || code); currencyModalDraft.add(code); });
  currencyModalSelected.clear(); setCurrencyModalStatus(''); renderCurrencyDualLists();
 }
 function addTypedCurrencyToDraft(){
  const input=$('merchantCurrencyModalCode');
  const typedCode=normalizeCurrencyCode(input?.value);
  if(!typedCode){ setCurrencyModalStatus('Enter a currency to add.', 'error'); input?.focus(); return; }
  if(typedCode.length<3){ setCurrencyModalStatus('Currency must be at least 3 characters (e.g. THB).', 'error'); input?.focus(); return; }
  const alreadyAvailable=currencyModalDraft.has(typedCode);
  const alreadyAdded=!alreadyAvailable && activeCurrencyRows().some(x=>String(x.currencyCode||'').toUpperCase()===typedCode);
  if(alreadyAdded){ setCurrencyModalStatus(typedCode+' is already in Added. Move it to Available for the dropdown.', 'error'); input?.focus(); return; }
  ensureCurrencyOption(typedCode, currencyRowByCode(typedCode)?.displayName || typedCode);
  // Typed Add always lands in Added (left). Move right to Available to include in dropdown.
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
 function openCurrencyModal(){
  const modal=$('merchantCurrencyModal');
  if(!modal) return;
  syncEnabledWithPrimary();
  currencyModalDraft.clear();
  enabledCurrencies.forEach(code=>currencyModalDraft.add(code));
  currencyModalSelected.clear();
  const codeInput=$('merchantCurrencyModalCode');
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
  const modal=$('merchantCurrencyModal');
  if(!modal) return;
  modal.classList.remove('show');
  modal.setAttribute('aria-hidden','true');
  modal.hidden=true;
  document.body.classList.remove('modal-open');
  currencyModalSelected.clear();
  setCurrencyModalStatus('');
 }
 function confirmCurrencyModal(){
  // Primary Currency dropdown = Available list only.
  enabledCurrencies.clear();
  currencyModalDraft.forEach(code=>{
   const key=normalizeCurrencyCode(code);
   if(!key) return;
   ensureCurrencyOption(key, currencyRowByCode(key)?.displayName || key);
   enabledCurrencies.add(key);
  });
  saveSharedCurrencyCodes(enabledCurrencies);
  renderCurrencyOptions();
  closeCurrencyModal();
 }

 function renderCurrencyOptions(){
  const sel=$('merchantCurrency');
  if(!sel)return;
  const byCode=new Map(activeCurrencyRows().map(x=>[String(x.currencyCode||'').toUpperCase(),x]));
  [...enabledCurrencies].forEach(code=>{ if(!code) enabledCurrencies.delete(code); });
  [...enabledCurrencies].forEach(code=>{
   if(!byCode.has(code)) ensureCurrencyOption(code, code);
  });
  const current=primaryCurrency();
  const ordered=[...enabledCurrencies].filter(Boolean).sort((a,b)=>a.localeCompare(b));
  if(!ordered.length){
   sel.innerHTML='<option value="">Select currency</option>';
   sel.value='';
   syncCurrencyUnits();
   if(window.BOSelectSync?.one) window.BOSelectSync.one(sel);
   return;
  }
  const preferred=ordered.includes(current)?current:ordered[0];
  sel.innerHTML=ordered.map(code=>`<option value="${esc(code)}"${code===preferred?' selected':''}>${esc(code)}</option>`).join('');
  if(preferred) sel.value=preferred;
  syncCurrencyUnits();
  if(window.BOSelectSync?.one) window.BOSelectSync.one(sel);
  syncProviderCurrencyFilter(true);
 }
 async function loadCurrencies(){
  try{const d=await api('/public/currency/options',{headers:BO_AUTH.authHeader()});if(!currentPage())return;window.__currencyBase=String(d.baseCurrency||'MYR').toUpperCase();
    if(typeof d.nativeAccounting!=='boolean') throw new Error('Currency accounting mode unavailable');
    nativeAccounting=d.nativeAccounting;
    const localOnly=currencyOptions.filter(x=>x&&x._local);
    currencyOptions=Array.isArray(d.rates)?d.rates.slice():[];
    localOnly.forEach(row=>{
     const code=String(row.currencyCode||'').toUpperCase();
     if(code && !currencyOptions.some(x=>String(x.currencyCode||'').toUpperCase()===code)) currencyOptions.push(row);
    });
    const base=String(d.baseCurrency||'MYR').toUpperCase();
    if(!enabledCurrencies.size) enabledCurrencies.add(base);
    if([...enabledCurrencies].every(c=>!activeCurrencyRows().some(r=>String(r.currencyCode||'').toUpperCase()===c))){
      enabledCurrencies.clear();
      enabledCurrencies.add(base);
    }
    if(nativeAccounting){
      enabledCurrencies.clear();
      currencyOptions.filter(r=>!r._local&&Number(r.status)===1).forEach(r=>enabledCurrencies.add(normalizeCurrencyCode(r.currencyCode)));
      const add=$('merchantCurrencyAdd');
      if(add){add.disabled=true;add.title='Configure currencies in Currency Management';}
      renderCurrencyOptions();
      return;
    }
    mergeSharedCurrencyCatalog();
    const shared=sharedCurrencyCodes();
    if(shared&&shared.length){enabledCurrencies.clear();shared.forEach(code=>enabledCurrencies.add(code));}
    renderCurrencyOptions();
  }
  catch(e){if(!currentPage())return;nativeAccounting=null;currencyOptions=[{currencyCode:'MYR',displayName:'Malaysian Ringgit',rateFromBase:1,status:1}];enabledCurrencies.clear();enabledCurrencies.add('MYR');mergeSharedCurrencyCatalog();const shared=sharedCurrencyCodes();if(shared&&shared.length){enabledCurrencies.clear();shared.forEach(code=>enabledCurrencies.add(code));}renderCurrencyOptions();}
 }
 /* Billing Cycle (same rule as the Edit Merchant page). Monthly: every due date is counted from the
    start date itself and clamped to the month's last day, so a 31 Jan start bills 28 Feb, then 31 Mar.
    1st Of Month: due on the 1st of every month, from the first 1st on or after the start date.
    Quarterly / Yearly: every 3 / 12 months from the start date, clamped the same way.
    Saved after the merchant exists, through POST /admin/merchants/{id}/billing; a server without
    that endpoint still creates the merchant and says the billing cycle was not saved. */
 const BILLING_CYCLES=['MONTHLY','FIRST_OF_MONTH','QUARTERLY','YEARLY'];
 // Months between due dates. Quarterly / Yearly count from the start date like Monthly (31 Jan → 30 Apr → 31 Jul).
 const BILLING_STEP={MONTHLY:1,FIRST_OF_MONTH:1,QUARTERLY:3,YEARLY:12};
 // Which default price (Merchants list → Monthly Price) a merchant on each cycle pays when its fee is empty.
 const BILLING_DEFAULT_KEY={MONTHLY:'price',FIRST_OF_MONTH:'price',QUARTERLY:'quarterlyPrice',YEARLY:'yearlyPrice'};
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
  const next=$('merchantBillingNext'),left=$('merchantBillingLeft');if(!next)return;
  const due=billingDue($('merchantBillingStart')?.value,$('merchantBillingCycle')?.value);
  next.value=due?due.date:'';
  if(left){left.hidden=!due;left.textContent=!due?'':due.days===0?billingTr('Due today'):due.days===1?billingTr('In 1 day'):billingTr('In {n} days').replace('{n}',due.days);}
 }
 // An empty Fee per Cycle is sent as null: the merchant pays the default Monthly Price.
 function billingPayload(){const fee=String($('merchantBillingFee')?.value??'').trim();return {billingStartDate:$('merchantBillingStart')?.value||null,billingCycle:$('merchantBillingCycle')?.value||'MONTHLY',billingFee:fee===''?null:Number(fee)};}

 /* Billing Start Date: the project's own single-date calendar (same markup and behaviour as
    Merchant Settlement's Payment Date), not the browser's native date picker. The value lives
    in the hidden #merchantBillingStart input as YYYY-MM-DD; '' means "not billed yet". Today is filled amber
    while nothing is chosen; clicking the chosen day again clears the date. */
 function setupBillingDate(onChange){
  const input=$('merchantBillingStart'),trigger=$('merchantBillingStartTrigger'),pop=$('merchantBillingStartPicker'),label=$('merchantBillingStartLabel');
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
   $('merchantBillingCalMonth').innerHTML=billingTr(MONTHS[m])+' <i class="bi bi-chevron-down"></i>';
   $('merchantBillingCalYear').innerHTML=y+' <i class="bi bi-chevron-down"></i>';
   $('merchantBillingCalMonthGrid').innerHTML=MONTHS.map((n,i)=>'<button type="button" data-billing-month="'+i+'" class="'+(i===m?'active':'')+'">'+billingTr(n)+'</button>').join('');
   $('merchantBillingCalYearGrid').innerHTML=Array.from({length:12},(_,i)=>st.yearStart+i).map(v=>'<button type="button" data-billing-year="'+v+'" class="'+(v===y?'active':'')+'">'+v+'</button>').join('');
   $('merchantBillingCalMonthGrid').classList.toggle('show',st.mode==='months');
   $('merchantBillingCalYearGrid').classList.toggle('show',st.mode==='years');
   $('merchantBillingCalDayView').classList.toggle('hide',st.mode!=='days');
   const start=new Date(y,m,1).getDay(),total=new Date(y,m+1,0).getDate(),prevLast=new Date(y,m,0).getDate();
   const now=ymd(new Date());
   $('merchantBillingCalDays').classList.toggle('has-selection',!!input.value);
   let html='';
   for(let i=0;i<start;i++)html+='<button type="button" class="muted" disabled>'+(prevLast-start+i+1)+'</button>';
   for(let d=1;d<=total;d++){const v=ymd(new Date(y,m,d)),on=v===input.value;html+='<button type="button" data-billing-day="'+v+'" class="'+[on?'selected':'',v===now?'is-today':''].join(' ').trim()+'" aria-pressed="'+on+'"'+(v===now?' aria-current="date"':'')+'>'+d+'</button>';}
   for(let i=1;i<=42-(start+total);i++)html+='<button type="button" class="muted" disabled>'+i+'</button>';
   $('merchantBillingCalDays').innerHTML=html;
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
   const step=b.id==='merchantBillingCalPrev'?-1:b.id==='merchantBillingCalNext'?1:0;
   if(step){if(st.mode==='years')st.yearStart+=12*step;else st.view=new Date(st.view.getFullYear(),st.view.getMonth()+step,1);render();return;}
   if(b.id==='merchantBillingCalMonth'){st.mode=st.mode==='months'?'days':'months';render();return;}
   if(b.id==='merchantBillingCalYear'){st.mode=st.mode==='years'?'days':'years';render();return;}
   if(b.dataset.billingMonth!=null){st.view=new Date(st.view.getFullYear(),+b.dataset.billingMonth,1);st.mode='days';render();return;}
   if(b.dataset.billingYear!=null){st.view=new Date(+b.dataset.billingYear,st.view.getMonth(),1);st.mode='days';render();return;}
   if(b.dataset.billingDay){set(b.dataset.billingDay===input.value?'':b.dataset.billingDay);close();}
  });
  if(window.__boMmcBillingOutside)document.removeEventListener('click',window.__boMmcBillingOutside);
  window.__boMmcBillingOutside=e=>{if(!e.target.closest('.mac-billing-date'))close();};
  document.addEventListener('click',window.__boMmcBillingOutside);
  set(input.value,true);
  return {set};
 }
 setupBillingDate(renderBilling);
 // Show the default Monthly Price (Merchants list → Monthly Price) as the fee placeholder; an
 // empty fee pays it. A server without that endpoint leaves the plain "Default price" hint.
 // The placeholder follows the chosen cycle: Quarterly shows the quarterly default, and so on.
 let billingDefaults=null;
 function renderBillingFeeDefault(){
  const fee=$('merchantBillingFee');if(!fee)return;
  const v=billingDefaults?.[BILLING_DEFAULT_KEY[$('merchantBillingCycle')?.value]||'price'],n=Number(v);
  // Amount alone (a "Default (...)" hint did not fit the field); the hover text explains it.
  const d=v!=null&&v!==''&&Number.isFinite(n)?n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}):'';
  fee.placeholder=d||billingTr('Default price');
  fee.title=d?billingTr('Leave empty to use the default price: {price}').replace('{price}','MYR '+d):billingTr('Leave empty to use the default price');
 }
 api('/admin/merchants/monthly-price',{headers:hdr()}).then(d=>{billingDefaults=d&&typeof d==='object'?d:null;renderBillingFeeDefault();}).catch(()=>{});
 $('merchantBillingCycle')?.addEventListener('change',()=>{renderBilling();renderBillingFeeDefault();});
 renderBilling();
 function syncCurrencyUnits(){
  const cur=primaryCurrency()||'—';
  const thrUnit=$('merchantThresholdUnit'), thrLabel=$('merchantThresholdLabel');
  if(thrUnit) thrUnit.textContent=cur;
  if(thrLabel) thrLabel.textContent='('+cur+')';
  const creditUnit=$('merchantCreditUnit'), creditLabel=$('merchantCreditLabel');
  if(creditUnit) creditUnit.textContent=cur;
  if(creditLabel) creditLabel.textContent='('+cur+')';
  // Billing is charged in MYR only, whatever the merchant's own currency.
  const feeUnit=$('merchantBillingFeeUnit');
  if(feeUnit) feeUnit.textContent='MYR';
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

 function providerCode(p){
  return String(p.code||'').toUpperCase();
 }

 function markupRaw(){
  return String($('merchantMarkup')?.value??'').trim();
 }

 function markupValue(){
  return Number(markupRaw()||0);
 }

 function appliedMarkupValue(){
  const raw=markupRaw();
  return (raw===''||raw==='0')?'':raw;
 }

 function applyMarkupToSelected(){
  const synced=appliedMarkupValue();
  selectableProviders().filter(p=>selectedCodes.has(providerCode(p))).map(providerCode).forEach(code=>{
    if(synced==='') overrideByCode.delete(code);
    else overrideByCode.set(code, synced);
  });
 }

 function providerSupports(p,c){return Array.isArray(p.activeCurrencies)&&p.activeCurrencies.includes(c);}
 function providerFilterCurrency(){return String($('merchantProviderCurrencyFilter')?.value||primaryCurrency()).toUpperCase();}
 function syncProviderCurrencyFilter(reset=false){
  const sel=$('merchantProviderCurrencyFilter');if(!sel)return;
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
  document.querySelectorAll('#merchantProviderSelectedBody [data-provider-override]').forEach(inp=>{
    const code=String(inp.getAttribute('data-provider-override')||'').toUpperCase();
    if(!code) return;
    const raw=String(inp.value||'').trim();
    if(raw==='') overrideByCode.delete(code);
    else overrideByCode.set(code, raw);
  });
 }

 function updateCounts(){
  const catalogCount=$('merchantProviderCatalogCount');
  const selectedCount=$('merchantProviderSelectedCount');
  if(catalogCount) catalogCount.textContent=String(filteredProviders().length);
  if(selectedCount) selectedCount.textContent=String(selectableProviders().filter(p=>selectedCodes.has(providerCode(p))).length);
 }

 function renderCatalog(){
  const out=$('merchantProviderCatalogList');
  if(!out) return;
  if(out.querySelector('.mac-provider-empty.is-error') && !platformProviders.length) return;
  const rows=filteredProviders();
  if(!rows.length){
    out.innerHTML='<div class="mac-provider-empty">'+(platformProviders.length?'No providers match your search.':'No platform providers configured.')+'</div>';
    updateCounts();
    return;
  }
  out.innerHTML=rows.map(p=>{
    const code=providerCode(p);
    const checked=selectedCodes.has(code);
    const selectable=providerSupports(p,primaryCurrency());
    const name=String(p.name||'').trim();
    const showName=name && name.toUpperCase()!==code;
    return `<button type="button" class="mac-provider-chip${checked?' is-selected':''}" data-provider-pick="${esc(code)}" ${selectable?'':'disabled title="Choose this currency as Primary Currency to assign"'} role="listitem" aria-pressed="${checked?'true':'false'}">`+
      `<b>${esc(code)}</b>${showName?`<small>${esc(name)}</small>`:''}`+
      `</button>`;
  }).join('');
  updateCounts();
 }

 function renderSelected(){
  const out=$('merchantProviderSelectedBody');
  if(!out) return;
  const selected=selectableProviders().filter(p=>selectedCodes.has(providerCode(p)));
  if(!selected.length){
    out.innerHTML='<div class="mac-provider-empty">Select providers on the left to configure pricing.</div>';
    updateCounts();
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
    return `<article class="mac-provider-selected-card" data-provider-row="${esc(code)}" data-base="${base}" data-basis="${esc(basis)}">`+
      `<div class="mac-provider-selected-title"><b>${esc(code)}</b><span class="mac-provider-base-tag" title="Provider base ${base.toFixed(4)}% · ${basis==='TURNOVER'?'Turnover':'House Win / GGR'}">Base ${base.toFixed(2)}% · ${esc(basisLabel)}</span></div>`+
      `<div class="mac-provider-selected-fields">`+
      `<label class="mac-provider-override-wrap"><span class="mac-provider-field-label">Override</span><span class="mac-provider-override-control"><input type="number" min="0" max="100" step="0.0001" data-provider-override="${esc(code)}" value="${esc(ov||'')}" placeholder="—"><span class="mac-provider-override-unit">%</span></span></label>`+
      `<div class="mac-provider-eff-wrap"><span class="mac-provider-field-label">Effective</span><b class="mac-provider-eff" data-provider-effective="${esc(code)}">${eff.toFixed(4)}%</b></div>`+
      `</div></article>`;
  }).join('');
  updateCounts();
 }

 function recalcSelectedEffective(){
  document.querySelectorAll('#merchantProviderSelectedBody [data-provider-row]').forEach(r=>{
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
      return {
        providerCode:code,
        defaultChargePercent:Number(ov||0),
        chargeBasis:String(p.settlementCostBasis||'HOUSE_WIN')
      };
    });
 }

 async function loadPlatformProviders(){
  const out=$('merchantProviderCatalogList');
  try{
    const data=await api('/admin/merchants/provider-pricing-catalog',{headers:BO_AUTH.authHeader()});
    if(!currentPage())return;
    const list=Array.isArray(data)?data:(data?.content||data?.list||data?.rows);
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
    pricingReady=true;
    syncProviderCurrencyFilter(true);
  }catch(e){
    if(out) out.innerHTML=`<div class="mac-provider-empty is-error">${esc(e.message||'Unable to load providers')}</div>`;
  }
 }

 $('merchantCurrency')?.addEventListener('change', ()=>{
  syncEnabledWithPrimary();
  syncCurrencyUnits();
  if(window.BOSelectSync?.one) window.BOSelectSync.one($('merchantCurrency'));
  syncProviderCurrencyFilter(true);
 });
 $('merchantProviderCurrencyFilter')?.addEventListener('change',()=>renderCatalog());

 $('merchantCurrencyAdd')?.addEventListener('click', e=>{
  e.preventDefault();
  e.stopPropagation();
  openCurrencyModal();
 });

 $('merchantCurrencyModalConfirm')?.addEventListener('click', ()=>confirmCurrencyModal());
 $('merchantCurrencyModalAddBtn')?.addEventListener('click', ()=>addTypedCurrencyToDraft());

 $('merchantCurrencyModalCode')?.addEventListener('input', e=>{
  setCurrencyModalStatus('');
  const code=normalizeCurrencyCode(e.target.value);
  if(e.target.value!==code) e.target.value=code;
 });

 $('merchantCurrencyModalCode')?.addEventListener('keydown', e=>{
  if(e.key==='Enter'){
   e.preventDefault();
   addTypedCurrencyToDraft();
  }
 });

 $('merchantCurrencyMoveLeft')?.addEventListener('click', ()=>moveSelectedToAdded());
 $('merchantCurrencyMoveRight')?.addEventListener('click', ()=>moveSelectedToAvailable());

 $('merchantCurrencyDual')?.addEventListener('click', e=>{
  const remove=e.target.closest&&e.target.closest('[data-mac-currency-remove]');
  if(remove){ e.preventDefault(); e.stopPropagation(); discardStagedCurrency(remove.getAttribute('data-mac-currency-remove')); return; }
  const item=e.target.closest&&e.target.closest('[data-mac-currency-code]');
  if(!item) return;
  const code=normalizeCurrencyCode(item.getAttribute('data-mac-currency-code'));
  const side=String(item.getAttribute('data-mac-currency-side')||'');
  if(!code || (side!=='added' && side!=='available')) return;
  // Double-click / second click with modifier moves immediately; single click selects.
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
 $('merchantCurrencyDual')?.addEventListener('keydown', e=>{
  if(e.key!=='Enter' && e.key!==' ') return;
  const remove=e.target.closest&&e.target.closest('[data-mac-currency-remove]');
  if(!remove) return;
  e.preventDefault(); e.stopPropagation();
  discardStagedCurrency(remove.getAttribute('data-mac-currency-remove'));
 });

 document.querySelectorAll('[data-mac-currency-close]').forEach(btn=>{
  btn.addEventListener('click', ()=>closeCurrencyModal());
 });

 $('merchantCurrencyModal')?.addEventListener('click', e=>{
  if(e.target===$('merchantCurrencyModal')) closeCurrencyModal();
 });

 document.addEventListener('keydown', e=>{
  if(!currentPage()||e.key!=='Escape') return;
  const modal=$('merchantCurrencyModal');
  if(modal?.classList.contains('show')) closeCurrencyModal();
 });

 $('merchantGeneratePassword')?.addEventListener('click', ()=>{
  const pwd=generatePassword(14);
  const input=$('merchantMasterPassword');
  const confirm=$('merchantMasterPasswordConfirm');
  if(!input) return;
  input.type='text';
  input.value=pwd;
  if(confirm){
    confirm.type='text';
    confirm.value=pwd;
  }
  document.querySelectorAll('[data-toggle-password="merchantMasterPassword"], [data-toggle-password="merchantMasterPasswordConfirm"]').forEach(btn=>{
    const eye=btn.querySelector('i');
    if(eye) eye.className='bi bi-eye';
    btn.setAttribute('aria-pressed','true');
    btn.setAttribute('aria-label', btn.getAttribute('data-toggle-password')==='merchantMasterPasswordConfirm'?'Hide confirm password':'Hide password');
  });
  setStatus('Strong password generated. Copy it before leaving this page.', 'success');
 });

 document.addEventListener('click', e=>{
  if(!currentPage())return;
  const toggle=e.target.closest&&e.target.closest('[data-toggle-password]');
  if(!toggle||!form.contains(toggle)) return;
  const id=toggle.getAttribute('data-toggle-password');
  const input=$(id);
  if(!input) return;
  const revealing=input.type==='password';
  input.type=revealing?'text':'password';
  const visible=input.type==='text';
  toggle.setAttribute('aria-pressed', visible?'true':'false');
  const isConfirm=/confirm/i.test(id||'');
  toggle.setAttribute('aria-label', visible
    ? (isConfirm?'Hide confirm password':'Hide password')
    : (isConfirm?'Show confirm password':'Show password'));
  const icon=toggle.querySelector('i');
  // Open eye = password visible; closed eye = password hidden.
  if(icon) icon.className=visible?'bi bi-eye':'bi bi-eye-slash';
 });

 $('merchantProviderSearch')?.addEventListener('input', e=>{
  providerSearch=e.target.value||'';
  renderCatalog();
 });

 $('merchantProviderSelectAll')?.addEventListener('click', ()=>{
  filteredProviders().filter(p=>providerSupports(p,primaryCurrency())).forEach(p=>selectedCodes.add(providerCode(p)));
  renderCatalog();
  renderSelected();
 });

 $('merchantProviderClearAll')?.addEventListener('click', ()=>{
  filteredProviders().filter(p=>providerSupports(p,primaryCurrency())).forEach(p=>selectedCodes.delete(providerCode(p)));
  renderCatalog();
  renderSelected();
 });

 $('merchantProviderCatalogList')?.addEventListener('click', e=>{
  const btn=e.target.closest&&e.target.closest('[data-provider-pick]');
  if(!btn) return;
  const code=btn.getAttribute('data-provider-pick');
  setProviderSelected(code, !selectedCodes.has(String(code||'').toUpperCase()));
 });

 $('merchantProviderSelectedBody')?.addEventListener('input', e=>{
  const inp=e.target.closest&&e.target.closest('[data-provider-override]');
  if(!inp) return;
  recalcSelectedEffective();
 });

 $('merchantProviderApplyMarkup')?.addEventListener('click', ()=>{
  applyMarkupToSelected();
  renderSelected();
 });

 if(!viewOnly){syncCurrencyUnits();loadCurrencies();loadPlatformProviders();loadMasterRoles();}

 async function loadMasterRoles(){
  const sel=$('merchantMasterRole');
  if(!sel) return;
  const fallback=()=>{
    sel.innerHTML='<option value="" data-role-type="BRAND_OWNER" selected>Brand Owner</option>';
  };
  try{
    const primary=BO_AUTH.roleListAllUrl?BO_AUTH.roleListAllUrl():BO_AUTH.roleListUrl();
    let rows=[];
    try{
      const j=await fetch(primary,{headers:BO_AUTH.authHeader(),cache:'no-store'}).then(r=>r.json());
      if(j&&j.status!=='error') rows=Array.isArray(j.data)?j.data:[];
    }catch(_){
      const j=await fetch(BO_AUTH.roleListUrl(),{headers:BO_AUTH.authHeader(),cache:'no-store'}).then(r=>r.json());
      if(j&&j.status!=='error') rows=Array.isArray(j.data)?j.data:[];
    }
    // Merchant master roles are reusable platform role templates. One role can be
    // assigned to many merchant brands; tenant isolation still comes from admin_user.brand_id.
    // Never show ROOT/MASTER/MAIN executive roles in this merchant-owner selector.
    const use=rows.filter(r=>{
      const type=String(r.roleType||r.type||'CUSTOM').toUpperCase();
      const global=r.brandId==null||r.brandId==='';
      return global && Number(r.status==null?1:r.status)===1 && type==='BRAND_OWNER';
    });
    if(!use.length){
      sel.innerHTML='<option value="" selected>No Brand Owner role configured</option>';
      return;
    }
    sel.innerHTML=use.map((r,i)=>{
      const id=r.id!=null&&r.id!==''?String(r.id):'';
      const label=esc(r.name||r.code||'Brand Owner');
      const type=esc(String(r.roleType||r.type||'BRAND_OWNER').toUpperCase());
      return `<option value="${esc(id)}" data-role-type="${type}"${i===0?' selected':''}>${label}</option>`;
    }).join('');
  }catch(e){
    fallback();
  }
 }

 let cloneSources=[], activeJobId=null, submitting=false, pollToken=0;
 let latestJob=null, retryPending=null, returnAfterSuccess=!viewOnly, redirectTimer=null, uncertain=false;
 const submitButton=$('merchantCreateSubmit');
 const dnsButton=$('merchantVerifyDns'), findButton=$('merchantFindJob'), retryButton=$('merchantRetryDeploy'), refreshButton=$('merchantRefreshDeploy'), done=$('merchantDeploymentDone');
 const panel=$('merchantDeploymentPanel'), domainInput=$('merchantDomain');
 function canRetry(job){
  if(!job)return false;
  if(['FAILED','QUEUED'].includes(job.state))return true;
  const updated=Date.parse(job.updated_at||'');
  return job.state==='RUNNING'&&Number.isFinite(updated)&&Date.now()-updated>=15*60*1000;
 }
 function updateControls(){
  if(submitButton){submitButton.disabled=submitting||activeJobId!==null||viewOnly||uncertain;submitButton.hidden=viewOnly||activeJobId!==null;}
  if(domainInput)domainInput.readOnly=activeJobId!==null||viewOnly||uncertain||submitting;
  if(dnsButton)dnsButton.disabled=submitting||activeJobId!==null||uncertain;
  if(findButton)findButton.disabled=submitting;
  if(retryButton){retryButton.hidden=!canRetry(latestJob)||retryPending!==null;retryButton.disabled=submitting||retryPending!==null||retryButton.hidden;}
  if(refreshButton){refreshButton.hidden=activeJobId===null&&!viewOnly;refreshButton.disabled=submitting;}
  if(done){done.hidden=activeJobId===null&&!viewOnly;done.href=activeJobId&&latestJob?.state==='COMPLETE'?'main-merchant-detail.html?created='+encodeURIComponent(activeJobId):'main-merchant-detail.html';}
 }
 function setBusy(value){submitting=value;updateControls();}
 function logPanel(stage,lines){
  if(!currentPage())return;
  if(panel)panel.hidden=false;
  if($('merchantDeploymentStage'))$('merchantDeploymentStage').textContent=stage;
  const log=$('merchantDeploymentLog');if(log){log.textContent=lines||'';log.scrollTop=log.scrollHeight;}
 }
 function revealPanel(){if(currentPage())panel?.scrollIntoView({block:'start',behavior:'smooth'});}
 function returnToList(id){if(!currentPage())return;const href=new URL('main-merchant-detail.html',location.href);if(id)href.searchParams.set('created',id);location.replace(href.href);}
 function scheduleReturn(){if(redirectTimer!==null)return;const id=activeJobId;redirectTimer=setTimeout(()=>{if(currentPage()&&activeJobId===id&&latestJob?.state==='COMPLETE')returnToList(id);},3000);}
 function domainValue(){return String($('merchantDomain')?.value||'').trim().toLowerCase();}
 function syncAliases(){const h=domainValue();if($('merchantAliases'))$('merchantAliases').value=h?'www.'+h+',bo.'+h:'';}
 $('merchantDomain')?.addEventListener('input',syncAliases);syncAliases();
 function renderCloneSources(){const select=$('merchantCloneSource');if(!select)return;const selected=select.value;const rows=cloneSources.filter(r=>Number(r.status)===1&&String(r.currency||'').toUpperCase()===primaryCurrency());select.innerHTML='<option value="">None — New Branding</option>'+rows.map(r=>`<option value="${esc(r.id)}">${esc(r.code)} — ${esc(r.name)} (${esc(r.currency)})</option>`).join('');if(rows.some(r=>String(r.id)===selected))select.value=selected;if(window.BOSelectSync?.one)BOSelectSync.one(select);}
 async function loadCloneSources(){try{const rows=await api('/admin/merchants',{headers:BO_AUTH.authHeader()});if(!currentPage())return;cloneSources=Array.isArray(rows)?rows:[];renderCloneSources();}catch(e){if(!currentPage())return;const select=$('merchantCloneSource');if(select){select.innerHTML='<option value="">None — New Branding (clone list unavailable)</option>';}}}
 $('merchantCurrency')?.addEventListener('change',renderCloneSources);if(!viewOnly)loadCloneSources();
 function renderDns(data){if(!data||!Array.isArray(data.checks))return;
  const lines=data.checks.map(c=>{
   const prefix=c.pass?'[PASS]':'[FAIL]';const ttl=c.negativeCacheTtl==null?'':' | NXDOMAIN TTL '+c.negativeCacheTtl+'s | SOA '+(c.soaSerial||'—');
   return `${prefix} ${c.host} ${c.type} @${c.resolver} ${c.status||''}${ttl}${c.pass?'':' | '+(c.reason||'')+' | EXIT='+c.exitCode+'\n'+(c.output||'')}`;
  });
  for(const c of data.authoritativeChecks||[]){lines.push(`${c.pass?'[PASS]':'[FAIL]'} AUTHORITATIVE ${c.host} ${c.type||''} @${c.resolver||''} ${c.reason||''}${c.pass?'':'\n'+(c.output||'')}`);}
  logPanel(`DNS verification ${data.passed}/${data.total} — ${data.pass?'PASS':'BLOCKED'}`,lines.join('\n')+(data.pass?'':'\nMERCHANT_CREATION_BLOCKED — no database changes.'));
 }
 async function verifyDns(){if(submitting||activeJobId!==null||uncertain)return;setBusy(true);try{syncAliases();setStatus('Checking DNS...');const data=await api('/admin/merchants/provision/verify',{method:'POST',headers:hdr(),body:JSON.stringify({primaryDomain:domainValue(),domainAliases:$('merchantAliases').value})});if(!currentPage())return;renderDns(data);revealPanel();setStatus(data.pass?'DNS verification passed.':'DNS verification failed. Merchant creation blocked.',data.pass?'success':'error');}catch(e){if(currentPage())setStatus(e.message,'error');}finally{setBusy(false);}}
 dnsButton?.addEventListener('click',verifyDns);
 function showJob(job){
  if(!currentPage())return false;
  const id=String(job?.brand_id??'');
  if(!/^[1-9]\d*$/.test(id)||!['QUEUED','RUNNING','FAILED','COMPLETE'].includes(String(job?.state)))throw new Error('Invalid deployment status response. Use Refresh Status.');
  if(activeJobId!==null&&id!==activeJobId)throw new Error('Deployment job identity mismatch.');
  activeJobId=id;latestJob=job;uncertain=false;
  if(job.domain&&domainInput){domainInput.value=job.domain;syncAliases();}
  const state=String(job.state),attempt=Number(job.attempt||0);
  // launch() schedules asynchronously; its first response can still be FAILED from the previous attempt.
  if(retryPending!==null&&attempt>retryPending.attempt)retryPending=null;
  const awaiting=retryPending!==null&&state!=='COMPLETE';
  if(state==='COMPLETE')retryPending=null;
  logPanel(`Merchant #${id} — ${state} / ${job.stage||''} — Attempt ${attempt}${awaiting?' — Retry requested':''}`,(job.clone_summary?'[INFO] Branding summary: '+job.clone_summary+'\n':'')+(job.log||''));
  updateControls();
  if(state==='COMPLETE'){
   try{window.BO_BRAND?.invalidate?.();}catch(e){console.warn('Brand cache refresh failed',e);}
   setStatus(returnAfterSuccess?'Merchant created and HTTPS deployment verified. Returning to Merchants in 3 seconds…':'Merchant created and HTTPS deployment verified.','success');
   if(returnAfterSuccess)scheduleReturn();return false;
  }
  if(awaiting){
   if(Date.now()-retryPending.started>=60000){retryPending=null;updateControls();setStatus('Retry acknowledgement not confirmed. Refresh Status before retrying.','error');return false;}
   setStatus('Retry requested. Checking for the next deployment attempt…');return true;
  }
  if(state==='FAILED'){setStatus('Merchant initialized; deployment failed. Review the log and retry the same Merchant.','error');return false;}
  setStatus('Merchant initialized; deployment '+state.toLowerCase()+'.');return true;
 }
 async function pollJob(id){const token=++pollToken;let errors=0;while(token===pollToken&&currentPage()&&activeJobId===String(id)){
  try{const job=await api('/admin/merchants/provision/'+encodeURIComponent(id),{headers:BO_AUTH.authHeader()});if(token!==pollToken||!currentPage())return;errors=0;if(!showJob(job))return;}
  catch(e){if(token!==pollToken||!currentPage())return;if(++errors>=3){retryPending=null;updateControls();setStatus('Unable to read deployment status: '+e.message+'. Use Refresh Status to reconnect.','error');return;}setStatus('Deployment status temporarily unavailable. Reconnecting…');}
  await new Promise(resolve=>setTimeout(resolve,2000));
 }}
 async function refreshJob(){if(submitting||!activeJobId)return;++pollToken;setBusy(true);try{const job=await api('/admin/merchants/provision/'+encodeURIComponent(activeJobId),{headers:BO_AUTH.authHeader()});if(!currentPage())return;if(showJob(job))pollJob(activeJobId);}catch(e){if(currentPage())setStatus(e.message,'error');}finally{setBusy(false);}}
 async function findJob(){if(submitting)return;if(activeJobId!==null)return refreshJob();if(!domainValue())return setStatus('Enter the Primary Domain first.','error');setBusy(true);try{const result=await api('/admin/merchants/provision/job?domain='+encodeURIComponent(domainValue()),{headers:BO_AUTH.authHeader()});if(!currentPage())return;if(result?.found===false){uncertain=false;setStatus('No existing deployment job for this domain.');return;}if(result?.found!==true||!result.job)throw new Error('Invalid deployment lookup response.');returnAfterSuccess=result.job.state!=='COMPLETE';if(showJob(result.job))pollJob(activeJobId);revealPanel();}catch(e){if(currentPage())setStatus(e.message,'error');}finally{setBusy(false);}}
 findButton?.addEventListener('click',findJob);
 refreshButton?.addEventListener('click',()=>viewOnly&&!latestJob?openDeployment():refreshJob());
 retryButton?.addEventListener('click',async()=>{
  if(submitting||!activeJobId||retryPending!==null||!canRetry(latestJob))return;
  ++pollToken;retryPending={attempt:Number(latestJob.attempt||0),started:Date.now()};returnAfterSuccess=true;setBusy(true);
  try{const job=await api('/admin/merchants/provision/'+encodeURIComponent(activeJobId)+'/retry',{method:'POST',headers:hdr()});if(!currentPage())return;if(showJob(job))pollJob(activeJobId);}
  catch(e){if(currentPage()){setStatus('Retry request not confirmed: '+e.message+'. Checking the current job…','error');pollJob(activeJobId);}}
  finally{setBusy(false);}
 });
 async function openDeployment(){
  if(submitting)return;
  if(!/^[1-9]\d*$/.test(deploymentView||'')){setStatus('Invalid merchant deployment ID.','error');return;}
  activeJobId=deploymentView;setBusy(true);try{const job=await api('/admin/merchants/provision/'+encodeURIComponent(deploymentView),{headers:BO_AUTH.authHeader()});if(!currentPage())return;if(showJob(job))pollJob(activeJobId);}
  catch(e){if(currentPage()){logPanel('Merchant #'+deploymentView+' — Deployment details unavailable','');setStatus(e.message,'error');}}
  finally{setBusy(false);}
 }
 if(viewOnly){
  const title=document.querySelector('.report-topbar h1');if(title)title.textContent='Merchant Deployment';
  for(const section of form.querySelectorAll(':scope > .mac-section'))if(section!==panel)section.hidden=true;
  logPanel('Loading merchant deployment…','');updateControls();openDeployment();
 }
 form?.addEventListener('submit',async e=>{
  e.preventDefault();if(!currentPage()||viewOnly||submitting||activeJobId!=null||uncertain)return;setBusy(true);
  let requestSent=false;
  try{
   if(!pricingReady)throw new Error('Provider currency catalog unavailable. Reload before saving.');
   syncAliases();if(!$('merchantCode').value.trim()||!$('merchantName').value.trim()||!domainValue())throw new Error('Merchant code, name and domain are required.');
   const username=($('merchantMasterUsername')?.value||'').trim(),password=$('merchantMasterPassword')?.value||'',confirmPassword=$('merchantMasterPasswordConfirm')?.value||'';
   const roleSel=$('merchantMasterRole'),roleId=roleSel?.value||'',roleType=(roleSel?.selectedOptions?.[0]?.getAttribute('data-role-type')||'BRAND_OWNER').toUpperCase();
   let master=null;if(username||password||confirmPassword){if(!roleId)throw new Error('Select an active merchant role.');if(!username)throw new Error('Login ID / Username is required for the master account');if(password.length<8)throw new Error('Merchant Master password must be at least 8 characters');if(password!==confirmPassword)throw new Error('Confirm password does not match');master={displayName:$('merchantMasterName').value.trim()||username,username,password,status:1,roleId:Number(roleId),roleType};}
   const initialCredit=Number($('merchantCredit')?.value||0);if(!Number.isFinite(initialCredit)||initialCredit<0)throw new Error('Initial credit must be a valid non-negative amount.');
   const billing=billingPayload();if(billing.billingFee!==null&&(!Number.isFinite(billing.billingFee)||billing.billingFee<0))throw new Error('Fee per Cycle must be a valid non-negative amount.');
   const brand={code:$('merchantCode').value.trim(),name:$('merchantName').value.trim(),primaryDomain:domainValue(),domainAliases:$('merchantAliases').value,frontendRoot:$('merchantRoot').value,currency:primaryCurrency(),enabledCurrencies:enabledCurrencyPayload(),creditMode:$('merchantCreditMode').value,lowCreditThreshold:$('merchantThreshold').value||0,providerMarkupPercent:$('merchantMarkup').value||0,status:1};
   const providerPricing={providerMarkupPercent:markupValue(),pricingCurrency:primaryCurrency(),pricingCatalogCodes:selectableProviders().map(providerCode),pricingRemovedCodes:[],providers:selectedProviderPayload()};
   const cloneSource=$('merchantCloneSource')?.value;
   setStatus('Verifying DNS and initializing merchant in one transaction...');
   requestSent=true;returnAfterSuccess=true;
   const out=await api('/admin/merchants/provision',{method:'POST',headers:hdr(),body:JSON.stringify({brand,providerPricing,masterAccount:master,initialCredit,cloneFromBrandId:cloneSource?Number(cloneSource):null})});
   if(!currentPage())return;
   if(!out?.brandId||!out.job||String(out.brandId)!==String(out.job.brand_id))throw new Error('Invalid provisioning response. Use Find Deployment before retrying.');
   $('merchantMasterPassword').value='';$('merchantMasterPasswordConfirm').value='';
   if(showJob(out.job))pollJob(out.brandId);revealPanel();if(out.deploymentWarning&&out.job.state!=='COMPLETE')setStatus(out.deploymentWarning+' — use Resume / Retry Deployment.','error');
   if(billing.billingStartDate){try{await api('/admin/merchants/'+encodeURIComponent(out.brandId)+'/billing',{method:'POST',headers:hdr(),body:JSON.stringify(billing)});}catch(x){if(currentPage())setStatus('Merchant created, but the billing cycle was not saved. Set it again from Edit Merchant.','error');}}
  }catch(x){if(!currentPage())return;if(x.data?.checks){renderDns(x.data);revealPanel();}if(requestSent&&!x.data?.checks&&activeJobId===null){uncertain=true;setStatus(x.message+' — use Find Deployment before retrying.','error');}else setStatus(x.message,'error');}
  finally{setBusy(false);}
 });
 updateControls();
})();
