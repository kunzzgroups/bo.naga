(function(){
  'use strict';
  const states=new WeakMap();
  const profiles={MYR:{code:'',id:'DuitNow ID'},SGD:{code:'',id:'PayNow ID'},AUD:{code:'BSB',id:'PayID'},INR:{code:'IFSC',id:'UPI ID'},USD:{code:'Routing Number',id:'Payment ID'},EUR:{code:'IBAN / SWIFT',id:'Payment ID'},GBP:{code:'Sort Code',id:'Payment ID'}};
  const field=id=>document.getElementById(id);
  function apply(form){
    const s=states.get(form);if(!s||!s.context)return;
    const currency=s.context.currency,p=profiles[currency]||{code:'Bank / routing code',id:'Payment ID'};
    const cash=String(field('pmType')?.value||'').toUpperCase()==='CASH';
    const code=field('pmBsb'),pay=field('pmPayId');
    const set=(el,label,placeholder,show)=>{if(!el)return;const wrapper=el.closest('.field');if(wrapper){wrapper.hidden=!show;wrapper.style.display=show?'':'none';const title=wrapper.querySelector('label');if(title)title.textContent=label;}el.placeholder=placeholder;el.disabled=!show;};
    // Existing legacy values remain visible/editable; never silently delete bank routing data.
    set(code,p.code||'Existing Bank Code',p.code||'Existing bank code',!cash&&Boolean(p.code||code?.value));
    set(pay,cash?'Payment ID':p.id,cash?'Optional cash reference':p.id,true);
    const badge=form.querySelector('[data-pm-currency-context]');if(badge)badge.textContent='Merchant currency: '+currency;
  }
  async function init(form){
    if(!form)return;
    if(states.has(form))return states.get(form).pending;
    const state={context:null,pending:null};states.set(form,state);
    const badge=document.createElement('div');badge.className='small text-muted mb-2';badge.dataset.pmCurrencyContext='1';badge.textContent='Loading merchant currency…';form.prepend(badge);
    state.pending=(async()=>{try{
      const res=await fetch(API_CONFIG.BASE_URL+'/admin/payment-method/context',{headers:{...BO_AUTH.authHeader()},cache:'no-store'});
      const json=await res.json();const c=json.data;
      if(!res.ok||json.status!=='success'||!c||!Number.isSafeInteger(Number(c.brandId))||Number(c.brandId)<=0||!(/^[A-Z0-9]{3,12}$/).test(String(c.currency)))throw new Error('Merchant currency unavailable');
      if(!form.isConnected)return;
      state.context={brandId:Number(c.brandId),currency:c.currency};apply(form);
    }catch(e){badge.textContent='Merchant currency unavailable. Reload before saving.';state.context=null;}})();
    return state.pending;
  }
  function append(form,fd){
    const c=states.get(form)?.context;
    if(!c)throw new Error('Merchant currency unavailable. Reload before saving.');
    fd.append('expectedBrandId',String(c.brandId));fd.append('expectedCurrency',c.currency);
  }
  window.BO_PAYMENT_METHOD_CURRENCY={init,apply,append};
})();
