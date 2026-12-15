(function(){
  'use strict';

  const STORAGE_KEY='bo_main_report_currency';
  const initialStored=(sessionStorage.getItem(STORAGE_KEY)||'').toUpperCase();
  const state={baseCurrency:'MYR',currency:initialStored,rates:[],ready:false};
  const nativeFetch=window.fetch.bind(window);
  let configPromise=null;

  function token(){return localStorage.getItem('bo_admin_token')||localStorage.getItem('admin_token')||'';}
  function pageIsMain(){
    const file=(location.pathname.split('/').pop()||'').toLowerCase();
    try{
      const u=window.BO_AUTH?.user?.()||JSON.parse(localStorage.getItem('bo_admin_user')||'{}');
      const t=String(u?.roleType||'').toUpperCase(), brand=Number(u?.brandId||u?.adminBrandId||0);
      if(brand<=0 && (typeof u?.mainPortalAccount==='boolean'?u.mainPortalAccount:(window.BO_AUTH?.isMainPortalAccount?.(u)||t==='MAIN')))return true;
      // Platform/root browsing a merchant page must still use the merchant form context.
      const platform=!!(u?.rootAdmin===true||Number(u?.rootAdmin)===1||t==='ROOT'||t==='MASTER'&&brand<=1);
      return platform&&(location.hostname.startsWith('main.')||file.startsWith('main-')||file.startsWith('main_'));
    }catch(e){return false;}
  }
  function hideMainOnlyControls(){
    document.querySelectorAll('.mre-currency-seg,.np-currency-seg,select.mre-currency-select').forEach(el=>{
      const wrap=el.closest('.mre-currency-group,.np-currency-group,.mpr-currency-filter,.mre-currency-filter,.mad-filter-field')||el;
      wrap.hidden=true;wrap.style.display='none';
      // Remove stale MAIN options rather than making them selectable on merchant pages.
      el.replaceChildren();
    });
  }
  function active(){return String(state.currency||state.baseCurrency||'MYR').toUpperCase();}
  function activeRates(){
    return state.rates.filter(x=>Number(x.status??1)===1 && String(x.currencyCode||'').trim());
  }
  function activeCodes(){return activeRates().map(x=>String(x.currencyCode||'').toUpperCase());}
  function chooseCurrency(requested){
    const codes=activeCodes();
    const req=String(requested||'').toUpperCase();
    if(req&&codes.includes(req))return req;
    const base=String(state.baseCurrency||'MYR').toUpperCase();
    if(codes.includes(base))return base;
    return codes[0]||base||'MYR';
  }
  function updateLabels(){
    if(!pageIsMain())return;
    document.querySelectorAll('.mre-cur-label,.currency-unit').forEach(el=>{
      if(el.classList.contains('mre-cur-label'))el.textContent='('+active()+')';
      else el.textContent=active();
    });
  }
  function renderCurrencySelects(){
    if(!pageIsMain()){hideMainOnlyControls();return;}
    const codes=activeCodes();
    const keep=active();
    document.querySelectorAll('select.mre-currency-select').forEach(sel=>{
      const wrap=sel.closest('.mpr-currency-filter,.mre-currency-filter,.mad-filter-field')||sel;
      if(wrap){
        wrap.hidden=codes.length<=1;
        wrap.style.display=codes.length<=1?'none':'';
      }
      sel.innerHTML=codes.map(code=>'<option value="'+code+'"'+(code===keep?' selected':'')+'>'+code+'</option>').join('');
      if(codes.includes(keep)) sel.value=keep;
      else if(codes[0]) sel.value=codes[0];
      if(window.BOSelectSync && typeof BOSelectSync.one==='function') BOSelectSync.one(sel);
      else sel.dispatchEvent(new Event('bo:select-sync',{bubbles:true}));
    });
  }
  function renderCurrencyGroups(){
    if(!pageIsMain()){hideMainOnlyControls();return;}
    const codes=activeCodes();
    document.querySelectorAll('.mre-currency-seg,.np-currency-seg').forEach(group=>{
      const wrapper=group.closest('.mre-currency-group,.np-currency-group')||group;
      if(wrapper){
        wrapper.hidden=codes.length<=1;
        wrapper.style.display=codes.length<=1?'none':'';
      }
      group.innerHTML='';
      codes.forEach(code=>{
        const b=document.createElement('button');
        b.type='button';
        b.className='mre-cur-btn'+(group.classList.contains('np-currency-seg')?' np-cur-btn':'');
        b.dataset.currency=code;
        b.textContent=code;
        const on=code===active();
        b.classList.toggle('is-active',on);
        b.setAttribute('aria-pressed',on?'true':'false');
        group.appendChild(b);
      });
    });
    renderCurrencySelects();
  }
  /** Toggle active state only — do not wipe buttons (preserves listeners, avoids chrome flash). */
  function syncCurrencyButtons(){
    if(!pageIsMain()){hideMainOnlyControls();return;}
    const cur=active();
    document.querySelectorAll('.mre-currency-seg [data-currency],.np-currency-seg [data-currency]').forEach(b=>{
      const on=String(b.dataset.currency||'').toUpperCase()===cur;
      b.classList.toggle('is-active',on);
      b.setAttribute('aria-pressed',on?'true':'false');
    });
    renderCurrencySelects();
  }
  function softCurrencyPage(){
    return !!(document.body&&document.body.classList.contains('main-dashboard-page'));
  }
  function applyConfig(data){
    state.baseCurrency=String((data&&data.baseCurrency)||'MYR').toUpperCase();
    state.nativeAccounting=!!(data&&data.nativeAccounting);
    state.rates=Array.isArray(data&&data.rates)?data.rates:[];
    const next=chooseCurrency(state.currency||initialStored);
    const changed=next!==String(state.currency||'').toUpperCase();
    state.currency=next;
    state.ready=true;
    sessionStorage.setItem(STORAGE_KEY,next);
    renderCurrencyGroups();
    updateLabels();
    window.dispatchEvent(new CustomEvent('bo:main-currency-ready',{detail:{...state,currency:next,corrected:changed}}));
    return state;
  }
  function ensureConfig(){
    if(state.ready)return Promise.resolve(state);
    if(configPromise)return configPromise;
    configPromise=(async()=>{
      try{
        if(!window.API_CONFIG)return applyConfig({baseCurrency:'MYR',rates:[{currencyCode:'MYR',status:1}]});
        const h={};const t=token();if(t)h.Authorization='Bearer '+t;
        const r=await nativeFetch(API_CONFIG.BASE_URL+'/admin/currency/public-options',{headers:h,cache:'no-store'});
        const j=await r.json().catch(()=>({}));
        const d=j&&j.data;
        if(!r.ok||!d)throw new Error((j&&j.message)||'Unable to load currency settings');
        return applyConfig(d);
      }catch(e){
        console.error('Currency settings load failed:',e);
        return applyConfig({baseCurrency:'MYR',rates:[{currencyCode:'MYR',status:1}]});
      }
    })();
    return configPromise;
  }
  function setCurrency(code,reload){
    if(!pageIsMain())return;
    const next=chooseCurrency(code);
    if(!next)return;
    const changed=next!==active();
    state.currency=next;
    sessionStorage.setItem(STORAGE_KEY,next);
    const hasBtns=!!document.querySelector('.mre-currency-seg [data-currency],.np-currency-seg [data-currency]');
    if(hasBtns)syncCurrencyButtons();
    else renderCurrencyGroups();
    updateLabels();
    window.dispatchEvent(new CustomEvent('bo:main-currency-change',{detail:{...state,currency:next}}));
    // Dashboard soft-updates chart data only — never full reload (sidebar/chrome stay put).
    if(reload&&changed&&!softCurrencyPage())location.reload();
  }

  window.fetch=function(input,init){
    let url='';
    try{url=typeof input==='string'?input:(input&&input.url)||'';}catch(e){}
    let u;
    try{u=new URL(url,location.href);}catch(e){return nativeFetch(input,init);}
    const nativeCreditRead = pageIsMain() && (u.pathname.endsWith('/auth/admin/list') || u.pathname.endsWith('/admin/merchants/credit-control/summary') || u.pathname.endsWith('/admin/merchants/credit-control/ledger'));
    if(!u.pathname.startsWith('/api/admin/main/')&&!nativeCreditRead)return nativeFetch(input,init);

    // MAIN financial requests must wait for the current enabled-currency configuration.
    // Always overwrite stale/hardcoded currency query parameters with the validated active currency.
    return ensureConfig().then(()=>{
      u.searchParams.set('currency',active());
      let out;
      if(typeof input==='string')out=u.toString();
      else out=new Request(u.toString(),input);
      const nextInit=init?Object.assign({},init):{};
      const method=String(nextInit.method||(input&&input.method)||'GET').toUpperCase();
      if(method!=='GET'&&method!=='HEAD'&&nextInit.body&&typeof nextInit.body==='string'){
        const headers=new Headers(nextInit.headers||(input&&input.headers)||{});
        const ct=String(headers.get('Content-Type')||'');
        if(ct.includes('application/json')||/^[\[{]/.test(nextInit.body.trim())){
          try{
            const b=JSON.parse(nextInit.body);
            if(b&&typeof b==='object'&&!Array.isArray(b)){
              // Preserve an explicitly selected native transaction currency (e.g. Merchant Profit).
              // Only inject the MAIN report currency when the request body did not define one.
              if(!b.currency)b.currency=active();
              nextInit.body=JSON.stringify(b);
            }
          }catch(e){}
        }
      }
      return nativeFetch(out,nextInit);
    });
  };

  window.BO_MAIN_CURRENCY={state,code:active,set:setCurrency,load:ensureConfig,ready:ensureConfig};

  /* This file is loaded by ~158 pages but the router only skips a script the page being left
     ALSO loads - so a hop from a page that does not (Main pages, legacy layouts) re-executes it,
     and these two document-level bindings stacked one more each time (measured: contact-sync.html
     +2 per entry, main-currency-runtime.js:175/181). One slot per binding: replace, never stack. */
  if(window.__boMainCurrencyClick) document.removeEventListener('click',window.__boMainCurrencyClick);
  window.__boMainCurrencyClick=e=>{
    const b=e.target.closest&&e.target.closest('.mre-currency-seg [data-currency],.np-currency-seg [data-currency]');
    if(!b)return;
    e.preventDefault();
    setCurrency(b.dataset.currency,true);
  };
  document.addEventListener('click',window.__boMainCurrencyClick);
  if(window.__boMainCurrencyChange) document.removeEventListener('change',window.__boMainCurrencyChange);
  window.__boMainCurrencyChange=e=>{
    const sel=e.target.closest&&e.target.closest('select.mre-currency-select');
    if(!sel)return;
    setCurrency(sel.value,true);
  };
  document.addEventListener('change',window.__boMainCurrencyChange);

  /* SPA swap (bo-spa.js): ~158 pages load this file, so the router owns it as a SHARED script and
     never runs it again on a hop - it is absent from BO_SPA's __boScriptTimes for a swap and
     present for a fresh load. The target page's CURRENCY row therefore kept its
     <span class="mre-cur-loading">…</span> skeleton: measured on
     main-win-lose-report.html -> main_provider_report.html and back, 3 buttons -> 0 buttons ->
     0 buttons, `skeleton: PRESENT` both times, `navlog phase:"ok"`, 0 JS errors - "切过去 currency
     要刷新才出来".

     The document outlives a swap even though the content frame does not, so one document-level
     listener registered on the first load is enough: re-render into whatever markup the router
     has just put in the document. Re-running this file instead (data-bo-spa-rerun) would stack a
     fresh window.fetch wrapper on every hop and re-register the click/change listeners below on
     a shared runtime - the reason the router skips it in the first place. */
  if(!window.__boMainCurrencySwapHook){
    window.__boMainCurrencySwapHook=1;
    document.addEventListener('bo:spa:content',()=>{
      if(!pageIsMain()){hideMainOnlyControls();return;}
      if(!state.ready){ensureConfig().then(()=>{renderCurrencyGroups();updateLabels();});return;}
      renderCurrencyGroups();
      updateLabels();
    });
  }

  // MAIN pages initialize immediately. Other pages initialize only for MAIN/ROOT account context.
  if(pageIsMain())ensureConfig();
  else document.addEventListener('DOMContentLoaded',()=>{if(pageIsMain())ensureConfig();else hideMainOnlyControls();});
})();
