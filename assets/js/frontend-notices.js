(function(){'use strict';
// [group heading, key, label staff understand, English default] - same words as the translation tab.
const DATA=[
 ['Bank details page','bank_first_setup_note','Just registered','Registration completed. Please fill in your bank details before continuing.'],
 ['Bank details page','bank_pending_setup_note','Registration not finished','Complete your bank details to finish registration.'],
 ['Bank details page','bank_change_disabled','Changes not allowed','Bank detail changes are disabled or unavailable. Please contact customer support.'],
 ['Bank details page','bank_registration_no_session','Registered but not signed in','Registration completed without a session. Please sign in.'],
 ['Bank details page','bank_required_error','Required fields missing','Bank name, account name and account number are required.'],
 ['Bank details page','bank_account_invalid','Invalid account number','Please enter a valid bank account number.'],
 ['Bank details page','bank_saving','Saving','Saving bank details...'],
 ['Bank details page','bank_saved','Saved','Bank details saved successfully.'],
 ['Bank details page','bank_save_failed','Save failed','Unable to save bank details.'],
 ['Bank details page','bank_load_failed','Load failed','Unable to load bank details.'],
 ['All pages','request_failed','General error','Request failed'],
 ['Game page, when a game closes','game_access_revoked','Access revoked','Game access revoked'],
 ['Game page, when a game closes','game_session_closed','Session closed','Game session closed'],
 ['Game page, when a game closes','game_settlement_pending','Settlement pending','Returning to lobby. Provider settlement is pending.'],
 ['Game page, when a game closes','game_wallet_refresh','Wallet refreshing','Returning to lobby. Your wallet will refresh.']
];
const LANGS=[['en','English'],['zh','中文']];
const api=()=>String(window.API_CONFIG?.BASE_URL||'').replace(/\/$/,'')+'/admin/language';
const $=id=>document.getElementById(id);
const safe=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const headers=()=>({'Authorization':'Bearer '+(window.BO_AUTH?.token?.()||localStorage.getItem('bo_admin_token')||''),'Cache-Control':'no-store'});
let old={};let draft={};let busy=false;
async function req(url,opts){const res=await fetch(url,{cache:'no-store',headers:headers(),...opts});const j=await res.json().catch(()=>({}));if(!res.ok||j.status==='error')throw Error(j.message||'Request failed');return j.data||{};}
function status(msg,err=false){const el=$('noticeStatus');if(!el)return;el.textContent=msg||'';el.className='upload-status'+(err?' error':'');}
function valueOf(lang,key){return Object.prototype.hasOwnProperty.call(draft[lang]||{},key)?draft[lang][key]:(old[lang]?.[key]||'');}
function dirtyCount(){return Object.entries(draft).reduce((n,[lang,values])=>n+Object.entries(values).filter(([key,text])=>text!==(old[lang]?.[key]||'')).length,0);}
function updateHead(){
  const fill=$('noticeFill');
  if(fill)fill.innerHTML=LANGS.map(([code,name])=>{const n=DATA.filter(r=>String(valueOf(code,r[1])).trim()!=='').length;const cls=n===DATA.length?'is-on':(n?'is-part':'is-off');return `<span class="lt-pill ${cls}">${safe(name)} ${n} / ${DATA.length}</span>`;}).join('');
  const b=$('noticeSave');if(b){const n=dirtyCount();b.disabled=busy||!n;b.innerHTML=`<i class="bi bi-save" aria-hidden="true"></i> ${n?'Save all ('+n+')':'Save all'}`;}
}
function render(){
  const box=$('noticeFields');if(!box)return;
  const f=($('noticeFilter')?.value||'').trim().toLowerCase();
  const rows=DATA.filter(r=>r.join(' ').toLowerCase().includes(f));
  const cols=1+LANGS.length;let group='';
  const body=rows.map(([g,key,label,def])=>{
    const gRow=g!==group?`<tr class="lt-group-row"><td colspan="${cols}">${safe(g)}</td></tr>`:'';group=g;
    const cells=LANGS.map(([code,name])=>{const v=valueOf(code,key);const attrs=`class="form-control" data-key="${safe(key)}" data-lang="${code}" maxlength="1000" placeholder="${safe('Default: '+def)}" aria-label="${safe(label+' ('+name+')')}" data-main-i18n-skip="1"`;
      return `<td>${def.length>70||String(v).length>70?`<textarea ${attrs} rows="2">${safe(v)}</textarea>`:`<input ${attrs} value="${safe(v)}">`}</td>`;}).join('');
    return gRow+`<tr><td class="lt-col-field" title="${safe(key)}"><div class="lt-field-label">${safe(label)}</div></td>${cells}</tr>`;
  }).join('');
  box.innerHTML=`<div class="lt-table-wrap"><table><thead><tr><th class="lt-col-field">Field</th>${LANGS.map(([code,name])=>`<th>${safe(name)} <span class="lt-code">${code}</span></th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
  updateHead();
}
async function load(){status('');busy=true;try{old=await req(api()+'/translation?'+new URLSearchParams({refType:'frontend_notice',refId:1}));draft={};render();status('');}catch(e){status(e.message,true);}finally{busy=false;}}
async function save(){if(busy)return;const fields=Object.entries(draft).flatMap(([lang,values])=>Object.entries(values).filter(([key,text])=>text!==(old[lang]?.[key]||'')).map(([key,text])=>({dataset:{lang,key},value:text})));if(!fields.length)return status('Nothing changed.');busy=true;updateHead();let count=0;try{for(const el of fields){const q=new URLSearchParams({refType:'frontend_notice',refId:'1',langCode:el.dataset.lang,fieldKey:el.dataset.key,textValue:el.value});await req(api()+'/translation/text',{method:'POST',headers:{...headers(),'Content-Type':'application/x-www-form-urlencoded'},body:q.toString()});count++;}await load();status('Saved '+count+' messages. Player sites receive the text on their next translation refresh.');}catch(e){status('Saved '+count+' messages; error: '+e.message,true);}finally{busy=false;updateHead();}}
document.querySelector('#noticeFields')?.addEventListener('input',e=>{const el=e.target;if(!el.matches('[data-key][data-lang]'))return;const lang=el.dataset.lang;(draft[lang]||(draft[lang]={}))[el.dataset.key]=el.value;updateHead();});$('noticeSave')?.addEventListener('click',save);$('noticeReload')?.addEventListener('click',()=>{if(Object.entries(draft).some(([lang,values])=>Object.entries(values).some(([key,text])=>text!==(old[lang]?.[key]||'')))&&!confirm('Discard unsaved changes?'))return;load();});$('noticeFilter')?.addEventListener('input',render);
// On Language & Translation the editor sits in its own tab: switch between the two panels.
const bar=document.querySelector('.lt-modes');
if(bar){const show=mode=>{bar.querySelectorAll('[data-lt-mode]').forEach(b=>{const on=b.dataset.ltMode===mode;b.classList.toggle('is-active',on);b.setAttribute('aria-selected',String(on));});const t=$('ltPage'),n=$('ltNoticesPage');if(t)t.hidden=mode==='notices';if(n)n.hidden=mode!=='notices';};
  bar.addEventListener('click',e=>{const b=e.target.closest('[data-lt-mode]');if(b)show(b.dataset.ltMode);});
  if(/[?&]tab=notices\b/.test(location.search))show('notices');}
load();
})();