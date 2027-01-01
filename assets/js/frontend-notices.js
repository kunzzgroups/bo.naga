(function(){'use strict';
const DATA=[
 ['Bank Detail','bank_first_setup_note','Registration completed. Please fill in your bank details before continuing.'],
 ['Bank Detail','bank_pending_setup_note','Complete your bank details to finish registration.'],
 ['Bank Detail','bank_change_disabled','Bank detail changes are disabled or unavailable. Please contact customer support.'],
 ['Bank Detail','bank_registration_no_session','Registration completed without a session. Please sign in.'],
 ['Bank Detail','bank_required_error','Bank name, account name and account number are required.'],
 ['Bank Detail','bank_account_invalid','Please enter a valid bank account number.'],
 ['Bank Detail','bank_saving','Saving bank details...'],['Bank Detail','bank_saved','Bank details saved successfully.'],
 ['Bank Detail','bank_save_failed','Unable to save bank details.'],['Bank Detail','bank_load_failed','Unable to load bank details.'],
 ['General','request_failed','Request failed'],
 ['Game Session','game_access_revoked','Game access revoked'],
 ['Game Session','game_session_closed','Game session closed'],
 ['Game Session','game_settlement_pending','Returning to lobby. Provider settlement is pending.'],
 ['Game Session','game_wallet_refresh','Returning to lobby. Your wallet will refresh.']
];
const api=()=>String(window.API_CONFIG?.BASE_URL||'').replace(/\/$/,'')+'/admin/language';
const $=id=>document.getElementById(id);
const safe=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const headers=()=>({'Authorization':'Bearer '+(window.BO_AUTH?.token?.()||localStorage.getItem('bo_admin_token')||''),'Cache-Control':'no-store'});
let old={};let draft={};let busy=false;
async function req(url,opts){const res=await fetch(url,{cache:'no-store',headers:headers(),...opts});const j=await res.json().catch(()=>({}));if(!res.ok||j.status==='error')throw Error(j.message||'Request failed');return j.data||{};}
function status(msg,err=false){$('noticeStatus').textContent=msg||'';$('noticeStatus').style.color=err?'#eb6464':'';}
function render(){const f=($('noticeFilter')?.value||'').trim().toLowerCase();$('noticeFields').innerHTML=DATA.filter(r=>r.join(' ').toLowerCase().includes(f)).map(([group,key,def])=>`<article class="notice-row"><div class="notice-label">${safe(group)} · ${safe(key)}</div><p class="notice-note">Default: ${safe(def)}</p><div class="row g-2">${['en','zh'].map(lang=>`<div class="col-12 col-md-6"><label class="form-label">${lang==='en'?'English':'中文'}</label><textarea class="form-control notice-field" data-key="${safe(key)}" data-lang="${lang}" maxlength="1000" placeholder="${safe(def)}">${safe(Object.prototype.hasOwnProperty.call(draft[lang]||{},key)?draft[lang][key]:(old[lang]?.[key]||''))}</textarea></div>`).join('')}</div></article>`).join('');}
async function load(){status('Loading...');busy=true;try{old=await req(api()+'/translation?'+new URLSearchParams({refType:'frontend_notice',refId:1}));draft={};render();status('');}catch(e){status(e.message,true);}finally{busy=false;}}
async function save(){if(busy)return;const fields=Object.entries(draft).flatMap(([lang,values])=>Object.entries(values).filter(([key,text])=>text!==(old[lang]?.[key]||'')).map(([key,text])=>({dataset:{lang,key},value:text})));if(!fields.length)return status('No changes.');busy=true;$('noticeSave').disabled=true;let count=0;try{for(const el of fields){const q=new URLSearchParams({refType:'frontend_notice',refId:'1',langCode:el.dataset.lang,fieldKey:el.dataset.key,textValue:el.value});await req(api()+'/translation/text',{method:'POST',headers:{...headers(),'Content-Type':'application/x-www-form-urlencoded'},body:q.toString()});count++;}await load();status('Saved '+count+' messages. Player sites receive the text on their next translation refresh.');}catch(e){status('Saved '+count+' messages; error: '+e.message,true);}finally{busy=false;$('noticeSave').disabled=false;}}
document.querySelector('#noticeFields')?.addEventListener('input',e=>{const el=e.target;if(!el.matches('textarea[data-key][data-lang]'))return;const lang=el.dataset.lang;(draft[lang]||(draft[lang]={}))[el.dataset.key]=el.value;});$('noticeSave')?.addEventListener('click',save);$('noticeReload')?.addEventListener('click',()=>{if(Object.entries(draft).some(([lang,values])=>Object.entries(values).some(([key,text])=>text!==(old[lang]?.[key]||'')))&&!confirm('Discard unsaved changes?'))return;load();});$('noticeFilter')?.addEventListener('input',render);
// On Language & Translation the editor sits in its own tab: switch between the two panels.
const bar=document.querySelector('.lt-modes');
if(bar){const show=mode=>{bar.querySelectorAll('[data-lt-mode]').forEach(b=>{const on=b.dataset.ltMode===mode;b.classList.toggle('is-active',on);b.setAttribute('aria-selected',String(on));});const t=$('ltPage'),n=$('ltNoticesPage');if(t)t.hidden=mode==='notices';if(n)n.hidden=mode!=='notices';};
  bar.addEventListener('click',e=>{const b=e.target.closest('[data-lt-mode]');if(b)show(b.dataset.ltMode);});
  if(/[?&]tab=notices\b/.test(location.search))show('notices');}
load();
})();