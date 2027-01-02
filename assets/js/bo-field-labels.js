/* Field titles the merchant sets in Frontend Display ("Payment ID Field", "Bank Code Field"), for every BO page
   that shows those fields.
   paymentId(fallback) / bankCode(fallback) -> the merchant's own title, or the fallback while the title is still
   the default (so Payment Method keeps DuitNow ID, BSB, IFSC... per currency until a title is set).
   load() refreshes from the server and never rejects; the last known title is kept per brand for the first paint.
   Static labels: add data-bo-field-label="paymentId" or "bankCode" to the element. */
(function(){
  'use strict';
  const KEY='bo_field_labels_';
  const FIELDS={paymentId:['paymentIdLabel','Payment ID'],bankCode:['bankCodeLabel','Bank Code']};
  let pending=null,pendingBrand=0;
  const brand=()=>window.BO_BRAND?window.BO_BRAND.activeId():(Number(localStorage.getItem('bo_active_brand_id')||1)||1);
  function read(){try{return JSON.parse(localStorage.getItem(KEY+brand())||'{}')||{};}catch(e){return {};}}
  function title(kind,fallback){
    const [key,standard]=FIELDS[kind],own=String(read()[key]||'').trim();
    return own&&own!==standard?own:(fallback||standard);
  }
  const paymentId=fallback=>title('paymentId',fallback),bankCode=fallback=>title('bankCode',fallback);
  function paint(){
    document.querySelectorAll('[data-bo-field-label]').forEach(el=>{
      if(!FIELDS[el.dataset.boFieldLabel])return;
      const text=title(el.dataset.boFieldLabel);
      if(el.dataset.boFieldTitle===text)return;
      el.dataset.boFieldTitle=text;el.textContent=text;
    });
  }
  function save(id,data){
    try{localStorage.setItem(KEY+id,JSON.stringify({paymentIdLabel:String(data.paymentIdLabel||'').trim(),bankCodeLabel:String(data.bankCodeLabel||'').trim()}));}catch(e){}
    paint();
  }
  async function get(path,id){
    const res=await fetch(String(API_CONFIG.BASE_URL||'').replace(/\/$/,'')+path+'?_labels='+Date.now(),{headers:{...(window.BO_AUTH?BO_AUTH.authHeader():{})},cache:'no-store'});
    const json=await res.json();
    // A title of another merchant must never be shown here.
    if(!res.ok||json.status==='error'||!json.data||Number(json.data.id)!==id)throw new Error('Field titles unavailable');
    return json.data;
  }
  function load(){
    const id=brand();
    if(pending&&pendingBrand===id)return pending;
    pendingBrand=id;
    const run=(async()=>{
      try{
        let data;
        // Staff without Frontend Display permission fall back to the setting the player site reads.
        try{data=await get('/admin/frontend/display-setting',id);}catch(e){data=await get('/frontend/display-setting',id);}
        save(id,data);
      }catch(e){}
    })().finally(()=>{if(pending===run)pending=null;});
    pending=run;
    return run;
  }
  window.BO_FIELD_LABELS={paymentId,bankCode,load,save,paint};
})();
