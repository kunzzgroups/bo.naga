(function(){
  'use strict';
  const states=new WeakMap();
  const profiles={MYR:{code:'',id:'DuitNow ID',bank:'e.g. Maybank / CIMB',wallet:'e.g. Touch n Go eWallet'},SGD:{code:'',id:'PayNow ID',bank:'e.g. DBS / OCBC / UOB',wallet:'e.g. GrabPay'},AUD:{code:'BSB',id:'PayID',bank:'e.g. Commonwealth Bank',wallet:'E-wallet provider'},INR:{code:'IFSC',id:'UPI ID',bank:'e.g. Bank name',wallet:'E-wallet provider'},USD:{code:'Routing Number',id:'Payment ID'},EUR:{code:'IBAN / SWIFT',id:'Payment ID'},GBP:{code:'Sort Code',id:'Payment ID'},JPY:{code:'Bank / Branch Code',id:'Payment ID'},HKD:{code:'Bank / Branch Code',id:'FPS ID'},THB:{code:'',id:'PromptPay ID'},IDR:{code:'Bank Code',id:'Payment ID'},PHP:{code:'',id:'Payment ID'},VND:{code:'',id:'Payment ID'}};
  const fields=[['pmMin','Min Amount'],['pmMax','Max Amount'],['pmDailyLimit','Daily Deposit Threshold']];
  const field=(form,id)=>form.querySelector('#'+id);
  function label(el,text){const l=el?.closest('.field')?.querySelector('label');if(l){const required=l.querySelector('b');l.textContent=text;if(required){l.append(' ',required);}}}
  function show(el,visible){const wrapper=el?.closest('.field');if(wrapper){wrapper.hidden=!visible;wrapper.style.display=visible?'':'none';}if(el)el.disabled=!visible;}
  function apply(form){
    const s=states.get(form);if(!s?.context)return;
    const {currency,decimalPlaces}=s.context,p=profiles[currency]||{code:'Bank / routing code',id:'Payment ID'};
    const type=String(field(form,'pmType')?.value||'').toUpperCase(),cash=type==='CASH',wallet=type==='EWALLET';
    const code=field(form,'pmBsb'),pay=field(form,'pmPayId'),bank=field(form,'pmBankName'),no=field(form,'pmAccountNo');
    // Never erase an entered or legacy routing code when changing method type.
    // The merchant's own titles (Frontend Display) win over the currency's usual names.
    const codeTitle=window.BO_FIELD_LABELS?.bankCode(p.code||'Existing Bank Code')||p.code||'Existing Bank Code';
    if(code){label(code,codeTitle);code.placeholder=codeTitle;show(code,!cash&&!wallet&&Boolean(p.code));}
    const payTitle=window.BO_FIELD_LABELS?.paymentId(p.id)||p.id;
    if(pay){label(pay,cash?'Cash Reference':payTitle);pay.placeholder=cash?'Optional cash reference':payTitle;show(pay,true);}
    if(bank){label(bank,cash?'Cash Location / Counter':wallet?'E-wallet Provider':'Bank Name');bank.placeholder=cash?'e.g. Main Cashier':wallet?(p.wallet||'E-wallet provider'):(p.bank||'Bank name');}
    if(no){label(no,cash?'Reference / Drawer No.':wallet?'Wallet Account / Number':'Account Number');no.placeholder=cash?'e.g. CASH-01 (optional)':wallet?'Wallet account or mobile number':'Account number';}
    for(const [id,title] of fields){const el=field(form,id);if(!el)continue;label(el,title+' ('+currency+')');el.step=decimalPlaces===0?'1':'0.'+'0'.repeat(decimalPlaces-1)+'1';el.min='0';el.placeholder=currency+' '+(0).toFixed(decimalPlaces);}
    /* Owner: no "Merchant currency: MYR · 2 decimal place(s)" line; the badge only shows problems. */
    s.badge.textContent='';s.badge.hidden=true;
    form.dataset.currency=currency;form.removeAttribute('aria-busy');
  }
  async function fetchContext(){
    const res=await fetch(API_CONFIG.BASE_URL+'/admin/payment-method/context',{headers:{...BO_AUTH.authHeader()},cache:'no-store'});
    const json=await res.json(),c=json.data,places=Number(c?.decimalPlaces);
    if(!res.ok||json.status!=='success'||!c||!Number.isSafeInteger(Number(c.brandId))||Number(c.brandId)<=0||!(/^[A-Z0-9]{3,12}$/).test(String(c.currency))||c.decimalPlaces==null||!Number.isInteger(places)||places<0||places>4)throw new Error('Merchant currency unavailable');
    return {brandId:Number(c.brandId),currency:c.currency,decimalPlaces:places};
  }
  function same(a,b){return !!a&&!!b&&a.brandId===b.brandId&&a.currency===b.currency&&a.decimalPlaces===b.decimalPlaces;}
  async function init(form){
    if(!form)return;
    if(states.has(form))return states.get(form).pending;
    const badge=document.createElement('div');badge.className='small text-muted mb-2';badge.dataset.pmCurrencyContext='1';badge.textContent='';badge.hidden=true;form.prepend(badge);
    const s={context:null,pending:null,badge};states.set(form,s);form.setAttribute('aria-busy','true');show(field(form,'pmBsb'),false);show(field(form,'pmPayId'),false);
    s.pending=(async()=>{try{const c=await fetchContext();if(!form.isConnected)return;s.context=c;apply(form);window.BO_FIELD_LABELS?.load().then(()=>{if(form.isConnected)apply(form);});}catch(e){badge.textContent='Merchant currency unavailable. Reload before saving.';badge.hidden=false;s.context=null;form.removeAttribute('aria-busy');}})();
    return s.pending;
  }
  async function verify(form){
    const s=states.get(form);await s?.pending;
    if(!s?.context||!form.isConnected)throw new Error('Merchant currency unavailable. Reload before saving.');
    let fresh;try{fresh=await fetchContext();}catch(e){throw new Error('Unable to verify merchant currency. Try again.');}
    if(!form.isConnected||states.get(form)!==s)throw new Error('Payment form is no longer active.');
    if(!same(s.context,fresh)){s.context=null;s.badge.textContent='Merchant or currency changed. Reload before continuing.';s.badge.hidden=false;throw new Error(s.badge.textContent);}
  }
  function units(raw,places){
    const v=String(raw??'').trim();if(!v)return 0n;
    if(!/^\d+(?:\.\d+)?$/.test(v))throw new Error('Enter a non-negative decimal amount.');
    const [whole,fraction='']=v.split('.');if(fraction.slice(places).replace(/0/g,''))throw new Error('Amount exceeds currency decimal precision.');
    return BigInt(whole)*10n**BigInt(places)+BigInt((fraction.slice(0,places).padEnd(places,'0'))||'0');
  }
  function append(form,fd){
    const c=states.get(form)?.context;
    if(!c)throw new Error('Merchant currency unavailable. Reload before saving.');
    const amounts=fields.map(([id],i)=>{const el=field(form,id);if(!el||el.validity?.badInput||(i<2&&!el.value.trim()))throw new Error('Enter valid minimum and maximum amounts.');return units(el.value,c.decimalPlaces);});
    if(amounts[1]>0n&&amounts[1]<amounts[0])throw new Error('Max amount must be zero (unlimited) or at least min amount.');
    fd.append('expectedBrandId',String(c.brandId));fd.append('expectedCurrency',c.currency);fd.append('expectedDecimalPlaces',String(c.decimalPlaces));
  }
  window.BO_PAYMENT_METHOD_CURRENCY={init,apply,verify,append};
})();
