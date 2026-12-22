(function () {
/* Language & Translation — layout D: pick a content type, pick an item from its list, translate
   every field for every active language in one table and save the changes with one button.
   Same backend calls as before: LANGUAGE_LIST / LANGUAGE_SAVE / TRANSLATION_GET / _TEXT / _IMAGE.
   SPA: the whole file re-runs on every visit; all listeners hang on elements inside the page. */
function adminApi(pathKey){ return API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS[pathKey]; }
function esc(v){ return String(v ?? '').replace(/[&<>"']/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[s])); }
async function apiJson(url, opt){ const res = await fetch(url,opt); const json = await res.json().catch(()=>({})); if(!res.ok || json.status==='error') throw new Error(json.message || 'Request failed'); return json; }
function rows(json){ const d=json && json.data; if(Array.isArray(d)) return d; if(d && Array.isArray(d.data)) return d.data; if(d && Array.isArray(d.content)) return d.content; if(d && Array.isArray(d.list)) return d.list; if(d && Array.isArray(d.items)) return d.items; return []; }
const $ = id => document.getElementById(id);

const NOTICE_FIELDS = 'bank_first_setup_note,bank_pending_setup_note,bank_change_disabled,bank_registration_no_session,bank_required_error,bank_account_invalid,bank_saving,bank_saved,bank_save_failed,bank_load_failed,request_failed,game_access_revoked,game_session_closed,game_settlement_pending,game_wallet_refresh';
const TYPES = [
  {key:'slider', label:'Slider', ep:'SLIDER_LIST'},
  {key:'frontend_notice', label:'Frontend warnings / notices', single:'Frontend warnings / notices', fields:NOTICE_FIELDS, noSource:true},
  {key:'game_category', label:'Game Category', ep:'GAME_CATEGORY_LIST'},
  {key:'game_sub_category', label:'Game Sub Category', ep:'GAME_SUB_CATEGORY_LIST'},
  {key:'game', label:'Game', ep:'GAME_LIST'},
  {key:'bonus_category', label:'Bonus Title', ep:'BONUS_CATEGORY_TITLE_LIST', qs:'?page=1&size=300'},
  {key:'bonus_category_item', label:'Bonus Item', ep:'BONUS_CATEGORY_ITEM_LIST'},
  {key:'main_layout', label:'Main Layout', single:'Main layout', fields:'name,image,title,description', noSource:true}
];
/* Field keys shown as words staff understand. `where` says where members see it; `def` is the
   English text the member site shows when nothing is saved (copied from the naga frontend). */
const BANK_PAGE = 'Bank Detail page', GAME_PAGE = 'Game page, when a game closes';
const FIELD_META = {
  name:{label:'Name'}, title:{label:'Title'}, subtitle:{label:'Subtitle'}, description:{label:'Description'},
  content:{label:'Content'}, buttonText:{label:'Button text'}, image:{label:'Image'}, icon:{label:'Icon'},
  bank_first_setup_note:{label:'Bank details: just registered', where:BANK_PAGE, def:'Registration completed. Please fill in your bank details before continuing.'},
  bank_pending_setup_note:{label:'Bank details: registration not finished', where:BANK_PAGE, def:'Complete your bank details to finish registration.'},
  bank_change_disabled:{label:'Bank details: changes not allowed', where:BANK_PAGE, def:'Bank detail changes are disabled or unavailable. Please contact customer support.'},
  bank_registration_no_session:{label:'Registered but not signed in', where:BANK_PAGE, def:'Registration completed without a session. Please sign in.'},
  bank_required_error:{label:'Bank details: required fields missing', where:BANK_PAGE, def:'Bank name, account name and account number are required.'},
  bank_account_invalid:{label:'Bank details: invalid account number', where:BANK_PAGE, def:'Please enter a valid bank account number.'},
  bank_saving:{label:'Bank details: saving', where:BANK_PAGE, def:'Saving bank details...'},
  bank_saved:{label:'Bank details: saved', where:BANK_PAGE, def:'Bank details saved successfully.'},
  bank_save_failed:{label:'Bank details: save failed', where:BANK_PAGE, def:'Unable to save bank details.'},
  bank_load_failed:{label:'Bank details: load failed', where:BANK_PAGE, def:'Unable to load bank details.'},
  request_failed:{label:'General error', where:'Any page, when a request fails', def:'Request failed'},
  game_access_revoked:{label:'Game: access revoked', where:GAME_PAGE, def:'Game access revoked'},
  game_session_closed:{label:'Game: session closed', where:GAME_PAGE, def:'Game session closed'},
  game_settlement_pending:{label:'Game: settlement pending', where:GAME_PAGE, def:'Returning to lobby. Provider settlement is pending.'},
  game_wallet_refresh:{label:'Game: wallet refreshing', where:GAME_PAGE, def:'Returning to lobby. Your wallet will refresh.'}
};
const fieldLabel = f => (FIELD_META[f] && FIELD_META[f].label) || String(f).replace(/_/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());
const CANDIDATES = ['name','title','subtitle','description','content','buttonText','image','icon'];
const DEFAULT_FIELDS = 'name,image,title,description';
const MAX_ITEMS = 300;
const isImageField = f => /image|icon|logo|favicon|banner|background/i.test(f);
const isLongField = f => /description|content|note|terms|body/i.test(f);

const state = { languages:[], type:TYPES[0], items:[], item:null, fields:[], translations:{}, seq:0, busy:false };

function setBox(id,msg,type){ const el=$(id); if(!el) return; el.textContent=msg||''; el.className='upload-status '+(type||''); }
function itemId(it){ return it && (it.id ?? it.categoryId ?? it.subCategoryId ?? it.gameId ?? it.bonusCategoryTitleId); }
function itemLabel(it){ return String(it.name ?? it.title ?? it.titleEn ?? it.label ?? it.gameName ?? it.code ?? ('#'+itemId(it))); }
function itemImage(it){ return it.imageUrl || it.image || it.iconUrl || it.icon || ''; }
function sourceValue(it, f){ if(!it) return ''; return isImageField(f) ? (it[f+'Url'] || it[f] || '') : (it[f] ?? ''); }
function transValue(lang, f){ const d=state.translations[lang] || {}; return isImageField(f) ? (d[f+'Url'] || d[f] || '') : (d[f] ?? ''); }
function editLangs(){
  if(state.type.key==='frontend_notice') return [{code:'en',name:'English'},{code:'zh',name:'中文'}];
  return state.languages.filter(l=>Number(l.status ?? 1)===1 && String(l.code).toLowerCase()!=='en');
}
function dirtyCount(){
  const box=$('ltTable'); if(!box) return 0;
  let n=0;
  box.querySelectorAll('[data-lt-text]').forEach(i=>{ if(i.value!==i.dataset.orig) n++; });
  box.querySelectorAll('input[type="file"][data-lt-image]').forEach(i=>{ if(i.files && i.files[0]) n++; });
  return n;
}
function confirmDiscard(){ return !dirtyCount() || confirm((window.MainI18n&&MainI18n.translate)?MainI18n.translate('Discard unsaved changes?'):'Discard unsaved changes?'); }

/* ---------- languages ---------- */
async function loadLanguages(){
  const json = await apiJson(adminApi('LANGUAGE_LIST'));
  state.languages = rows(json);
  const count=$('ltLangCount'); if(count) count.textContent=String(state.languages.length);
  const body=$('languageList');
  if(body) body.innerHTML = state.languages.map(l=>{
    const on=Number(l.status ?? 1)===1;
    return `<tr><td class="lt-b">${esc(l.name)}</td><td><span class="lt-code">${esc(l.code)}</span></td><td>${esc(l.sortOrder ?? 0)}</td><td><span class="lt-pill ${on?'is-on':'is-off'}">${on?'Active':'Inactive'}</span></td><td class="lt-right"><button type="button" class="clean-btn" data-edit-lang="${esc(l.code)}">Edit</button></td></tr>`;
  }).join('') || '<tr><td colspan="5" class="lt-empty-cell">No language yet</td></tr>';
}
function resetLangForm(){
  const f=$('languageForm'); if(f) f.reset();
  const s=$('langSort'); if(s) s.value='0';
  const t=$('ltLangFormTitle'); if(t) t.textContent='Add language';
  setBox('languageStatus','','');
}
async function saveLanguage(e){
  e.preventDefault();
  const fd = new FormData();
  fd.append('code', $('langCode').value.trim());
  fd.append('name', $('langName').value.trim());
  fd.append('sortOrder', $('langSort').value || '0');
  fd.append('status', $('langStatus').value || '1');
  setBox('languageStatus','Saving...','');
  try{
    await apiJson(adminApi('LANGUAGE_SAVE'),{method:'POST',body:fd});
    await loadLanguages();
    resetLangForm();
    setBox('languageStatus','Language saved.','success');
    if(state.item) await loadTranslation();
  }catch(err){ setBox('languageStatus',err.message,'error'); }
}

/* ---------- types + items ---------- */
function renderTypes(){
  const box=$('ltTypes'); if(!box) return;
  box.innerHTML = TYPES.map(t=>`<button type="button" role="tab" data-bo-ui-skip="1" class="lt-type${t===state.type?' is-active':''}" aria-selected="${t===state.type}" data-lt-type="${esc(t.key)}">${esc(t.label)}</button>`).join('');
}
async function selectType(key){
  const t=TYPES.find(x=>x.key===key); if(!t || (t===state.type && state.items.length)) return;
  if(!confirmDiscard()) return;
  state.type=t; state.item=null; state.items=[]; state.translations={};
  renderTypes();
  const search=$('ltSearch'); if(search) search.value='';
  clearEditor('Loading...');
  const seq=++state.seq;
  try{
    if(t.single){ state.items=[{id:1, name:t.single, __single:true}]; }
    else{
      const json=await apiJson(adminApi(t.ep)+(t.qs||''));
      if(seq!==state.seq) return;
      state.items=rows(json).filter(it=>itemId(it)!=null);
    }
    renderItems();
    if(state.items.length) selectItem(String(itemId(state.items[0])), true);
    else clearEditor('');
  }catch(err){
    if(seq!==state.seq) return;
    state.items=[]; renderItems(err.message);
    clearEditor('');
  }
}
function renderItems(error){
  const box=$('ltItems'); if(!box) return;
  if(error){ box.innerHTML=`<div class="lt-items-empty is-error">${esc(error)}</div>`; return; }
  const q=String($('ltSearch')?.value||'').trim().toLowerCase();
  const list=state.items.filter(it=>!q || itemLabel(it).toLowerCase().includes(q) || String(itemId(it)).includes(q));
  if(!list.length){ box.innerHTML=`<div class="lt-items-empty">${state.items.length?'No match':'No items'}</div>`; return; }
  const shown=list.slice(0,MAX_ITEMS);
  const cur=state.item?String(itemId(state.item)):'';
  box.innerHTML=shown.map(it=>{
    const id=String(itemId(it)), img=itemImage(it);
    return `<button type="button" role="option" data-bo-ui-skip="1" class="lt-item${id===cur?' is-active':''}" aria-selected="${id===cur}" data-lt-item="${esc(id)}"><span class="lt-item-img">${img?`<img src="${esc(img)}" alt="" loading="lazy">`:'<i class="bi bi-file-earmark-text"></i>'}</span><span class="lt-item-text"><b>${esc(itemLabel(it))}</b><small>${it.__single?'Single entry':'#'+esc(id)}</small></span></button>`;
  }).join('') + (list.length>MAX_ITEMS?`<div class="lt-items-more">Showing ${MAX_ITEMS} of ${list.length}. Search to narrow down.</div>`:'');
}
function detectFields(it){
  if(state.type.fields) return state.type.fields.split(',');
  const found=CANDIDATES.filter(k=>{
    const v=isImageField(k)?(it[k+'Url']||it[k]):it[k];
    return v!=null && v!=='' && typeof v!=='object';
  });
  return found.length?found:DEFAULT_FIELDS.split(',');
}
function selectItem(id, skipConfirm){
  const it=state.items.find(x=>String(itemId(x))===String(id)); if(!it) return;
  if(!skipConfirm && state.item && String(itemId(state.item))===String(id)) return;
  if(!skipConfirm && !confirmDiscard()) return;
  state.item=it; state.fields=detectFields(it); state.translations={};
  const f=$('ltFields'); if(f) f.value=state.fields.join(',');
  renderItems();
  loadTranslation();
}

/* ---------- editor ---------- */
function clearEditor(msg){
  const head=$('ltEditorHead'); if(head) head.hidden=true;
  const adv=$('ltAdv'); if(adv) adv.hidden=true;
  const t=$('ltTable'); if(t) t.innerHTML = msg ? '' : '<div class="lt-placeholder"><i class="bi bi-translate"></i><b>Nothing to translate yet</b><span>Pick an item on the left.</span></div>';
  setBox('ltStatus',msg||'','');
}
async function loadTranslation(){
  const it=state.item; if(!it) return;
  const refType=state.type.key, refId=String(itemId(it));
  const seq=++state.seq;
  setBox('ltStatus','Loading...','');
  try{
    if(!state.languages.length) await loadLanguages();
    const qs=new URLSearchParams({refType, refId});
    const json=await apiJson(adminApi('TRANSLATION_GET')+'?'+qs.toString());
    if(seq!==state.seq) return;
    state.translations=json.data || {};
    // Keep fields that already hold a translation even if the item list does not expose them.
    if(!state.type.fields){
      const extra=new Set();
      Object.values(state.translations).forEach(d=>Object.keys(d||{}).forEach(k=>{ const key=k.replace(/Url$/,''); if(!state.fields.includes(key)) extra.add(key); }));
      if(extra.size){ state.fields=state.fields.concat([...extra]); const f=$('ltFields'); if(f) f.value=state.fields.join(','); }
    }
    renderEditor();
    setBox('ltStatus','','');
  }catch(err){ if(seq===state.seq) setBox('ltStatus',err.message,'error'); }
}
function renderEditor(){
  const it=state.item, t=state.type; if(!it) return;
  const langs=editLangs(), fields=state.fields, showSource=!t.noSource;
  const head=$('ltEditorHead'); if(head) head.hidden=false;
  const adv=$('ltAdv'); if(adv) adv.hidden=!!t.fields && t.key==='frontend_notice';
  const img=itemImage(it);
  const thumb=$('ltItemThumb'); if(thumb) thumb.innerHTML = img?`<img src="${esc(img)}" alt="">`:'<i class="bi bi-file-earmark-text"></i>';
  const name=$('ltItemName'); if(name) name.textContent=itemLabel(it);
  const sub=$('ltItemSub'); if(sub) sub.textContent=t.label+(it.__single?'':' #'+itemId(it))+' · '+fields.length+' fields';
  const fill=$('ltFill');
  if(fill) fill.innerHTML=langs.map(l=>{ const n=fields.filter(f=>String(transValue(l.code,f)).trim()!=='').length; const cls=n===fields.length?'is-on':(n?'is-part':'is-off'); return `<span class="lt-pill ${cls}">${esc(l.name)} ${n} / ${fields.length}</span>`; }).join('');
  const box=$('ltTable'); if(!box) return;
  if(!langs.length){ box.innerHTML='<div class="lt-placeholder"><i class="bi bi-translate"></i><b>No active extra language</b><span>Open Languages and add or turn on a language first.</span></div>'; return; }
  const th=`<tr><th class="lt-col-field">Field</th>${showSource?'<th>Source</th>':''}${langs.map(l=>`<th>${esc(l.name)} <span class="lt-code">${esc(l.code)}</span></th>`).join('')}</tr>`;
  const body=fields.map(f=>{
    const img=isImageField(f);
    const src=sourceValue(it,f);
    const srcCell=showSource?`<td class="lt-src">${img?(src?`<span class="lt-img"><img src="${esc(src)}" alt=""></span>`:'<span class="lt-muted">—</span>'):(src!==''?esc(src):'<span class="lt-muted">—</span>')}</td>`:'';
    const cells=langs.map(l=>{
      const v=transValue(l.code,f);
      if(img) return `<td><div class="lt-img-cell"><span class="lt-img${v?'':' is-empty'}" data-lt-preview="${esc(l.code)}|${esc(f)}">${v?`<img src="${esc(v)}" alt="">`:''}</span><label class="clean-btn lt-upload"><input type="file" accept="image/*" data-lt-image="1" data-lang="${esc(l.code)}" data-field="${esc(f)}" hidden>${v?'Replace':'Upload'}</label></div></td>`;
      const def=FIELD_META[f] && FIELD_META[f].def;
      const ph=def ? 'Default: '+def : (showSource && src!=='' && !img ? String(src) : 'Not translated');
      const attrs=`class="form-control" data-lt-text="1" data-lang="${esc(l.code)}" data-field="${esc(f)}" data-orig="${esc(v)}" placeholder="${esc(ph)}" aria-label="${esc(fieldLabel(f))} (${esc(l.name)})"${ph==='Not translated'?'':' data-main-i18n-skip="1"'}`;
      return `<td>${isLongField(f)||String(v).length>60||String(src).length>60||String(def||'').length>40?`<textarea ${attrs} rows="${String(def||src||'').length>80?3:2}">${esc(v)}</textarea>`:`<input ${attrs} value="${esc(v)}">`}</td>`;
    }).join('');
    const meta=FIELD_META[f]||{};
    return `<tr><td class="lt-col-field"><div class="lt-field-label">${esc(fieldLabel(f))}</div>${meta.where?`<div class="lt-field-where">${esc(meta.where)}</div>`:''}<div class="lt-field-key" data-main-i18n-skip="1">${esc(f)}</div></td>${srcCell}${cells}</tr>`;
  }).join('');
  box.innerHTML=`<div class="lt-table-wrap"><table><thead>${th}</thead><tbody>${body}</tbody></table></div>`;
  updateSaveBtn();
}
function updateSaveBtn(){
  const b=$('ltSaveAll'); if(!b) return;
  const n=dirtyCount();
  b.disabled=state.busy || !n;
  b.innerHTML=`<i class="bi bi-save"></i> ${n?'Save all ('+n+')':'Save all'}`;
}
function previewImage(input){
  const file=input.files && input.files[0];
  const p=$('ltTable')?.querySelector(`[data-lt-preview="${CSS.escape(input.dataset.lang+'|'+input.dataset.field)}"]`);
  if(!p || !file) return;
  if(!file.type || !file.type.startsWith('image/')){ input.value=''; setBox('ltStatus','Please choose image file only.','error'); return; }
  if(p.dataset.objectUrl) URL.revokeObjectURL(p.dataset.objectUrl);
  const url=URL.createObjectURL(file); p.dataset.objectUrl=url;
  p.classList.remove('is-empty'); p.classList.add('is-new');
  p.innerHTML=`<img src="${url}" alt="Preview">`;
}
async function saveAll(){
  const it=state.item, box=$('ltTable'); if(!it || !box || state.busy) return;
  const refType=state.type.key, refId=String(itemId(it));
  const jobs=[];
  box.querySelectorAll('[data-lt-text]').forEach(i=>{ if(i.value!==i.dataset.orig) jobs.push({kind:'text', lang:i.dataset.lang, field:i.dataset.field, value:i.value}); });
  box.querySelectorAll('input[type="file"][data-lt-image]').forEach(i=>{ if(i.files && i.files[0]) jobs.push({kind:'image', lang:i.dataset.lang, field:i.dataset.field, file:i.files[0]}); });
  if(!jobs.length){ setBox('ltStatus','Nothing changed.',''); return; }
  state.busy=true; updateSaveBtn();
  let done=0; const failed=[];
  for(const j of jobs){
    setBox('ltStatus',`Saving ${done+1} / ${jobs.length}...`,'');
    const fd=new FormData(); fd.append('refType',refType); fd.append('refId',refId); fd.append('langCode',j.lang); fd.append('fieldKey',j.field);
    if(j.kind==='text') fd.append('textValue',j.value); else fd.append('image',j.file);
    try{ await apiJson(adminApi(j.kind==='text'?'TRANSLATION_TEXT':'TRANSLATION_IMAGE'),{method:'POST',body:fd}); done++; }
    catch(err){ failed.push(j.field+' ('+j.lang+'): '+err.message); }
  }
  state.busy=false;
  await loadTranslation();
  if(failed.length) setBox('ltStatus',`Saved ${done} of ${jobs.length}. Failed: ${failed.join('; ')}`,'error');
  else setBox('ltStatus',`Saved ${done} change${done===1?'':'s'}.`,'success');
}

/* ---------- wiring ---------- */
function init(){
  const page=$('ltPage'); if(!page) return;
  renderTypes();
  loadLanguages().catch(e=>setBox('languageStatus',e.message,'error'));
  selectType(TYPES[0].key);

  $('ltTypes')?.addEventListener('click', e=>{ const b=e.target.closest('[data-lt-type]'); if(b) selectType(b.dataset.ltType); });
  $('ltItems')?.addEventListener('click', e=>{ const b=e.target.closest('[data-lt-item]'); if(b) selectItem(b.dataset.ltItem); });
  $('ltSearch')?.addEventListener('input', ()=>renderItems());
  $('ltSaveAll')?.addEventListener('click', ()=>saveAll());
  $('ltFieldsApply')?.addEventListener('click', ()=>{
    const f=String($('ltFields')?.value||'').split(',').map(x=>x.trim()).filter(Boolean);
    if(!f.length || !confirmDiscard()) return;
    state.fields=[...new Set(f)]; renderEditor();
  });
  const table=$('ltTable');
  table?.addEventListener('input', e=>{ if(e.target.closest('[data-lt-text]')) updateSaveBtn(); });
  table?.addEventListener('change', e=>{ const f=e.target.closest('input[type="file"][data-lt-image]'); if(f){ previewImage(f); updateSaveBtn(); } });

  const dlg=$('ltLangDialog');
  $('ltLangOpen')?.addEventListener('click', ()=>{ if(!dlg) return; resetLangForm(); if(typeof dlg.showModal==='function') dlg.showModal(); else dlg.setAttribute('open',''); });
  $('ltLangClose')?.addEventListener('click', ()=>{ if(dlg && dlg.open) dlg.close(); });
  dlg?.addEventListener('click', e=>{ if(e.target===dlg) dlg.close(); });
  $('refreshLangBtn')?.addEventListener('click', ()=>loadLanguages().catch(e=>setBox('languageStatus',e.message,'error')));
  $('ltLangReset')?.addEventListener('click', resetLangForm);
  $('languageForm')?.addEventListener('submit', saveLanguage);
  $('languageList')?.addEventListener('click', e=>{
    const b=e.target.closest('[data-edit-lang]'); if(!b) return;
    const l=state.languages.find(x=>x.code===b.dataset.editLang); if(!l) return;
    $('langCode').value=l.code; $('langName').value=l.name; $('langSort').value=l.sortOrder||0; $('langStatus').value=String(l.status??1);
    const t=$('ltLangFormTitle'); if(t) t.textContent='Edit language';
    setBox('languageStatus','','');
  });
}
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', init, {once:true}); else init();
})();
