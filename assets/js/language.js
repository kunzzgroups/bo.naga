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

const NOTICE_FIELDS = 'bank_first_setup_note,bank_pending_setup_note,bank_change_disabled,bank_registration_no_session,bank_required_error,bank_account_invalid,bank_saving,bank_saved,bank_save_failed,bank_load_failed,select_bank,bank_account_name_placeholder,bank_account_number_placeholder,bank_bsb_placeholder,pay_id_placeholder,request_failed,game_access_revoked,game_session_closed,game_settlement_pending,game_wallet_refresh';
const TYPES = [
  {key:'slider', hidden:true, label:'Slider', ep:'SLIDER_LIST'},
  {key:'frontend_notice', label:'Frontend warnings / notices', single:'Frontend warnings / notices', fields:NOTICE_FIELDS, noSource:true},
  {key:'game_category', hidden:true, label:'Game Category', ep:'GAME_CATEGORY_LIST'},
  {key:'game_sub_category', hidden:true, label:'Game Sub Category', ep:'GAME_SUB_CATEGORY_LIST'},
  {key:'game', hidden:true, label:'Game', ep:'GAME_LIST'},
  {key:'bonus_category', hidden:true, label:'Bonus Title', ep:'BONUS_CATEGORY_TITLE_LIST', qs:'?page=1&size=300'},
  {key:'bonus_category_item', hidden:true, label:'Bonus Item', ep:'BONUS_CATEGORY_ITEM_LIST'},
  {key:'main_layout', hidden:true, label:'Main Layout', single:'Main layout', fields:'name,image,title,description', noSource:true}
];
/* Field keys shown as words staff understand; `group` puts a heading row above them; `def` is the
   English text the member site shows when nothing is saved (copied from the naga frontend). */
const FIELD_META = {
  name:{label:'Name'}, title:{label:'Title'}, subtitle:{label:'Subtitle'}, description:{label:'Description'},
  content:{label:'Content'}, buttonText:{label:'Button text'}, image:{label:'Image'}, icon:{label:'Icon'},
  bank_first_setup_note:{group:'Bank details page', label:'Just registered', def:'Registration completed. Please fill in your bank details before continuing.'},
  bank_pending_setup_note:{group:'Bank details page', label:'Registration not finished', def:'Complete your bank details to finish registration.'},
  bank_change_disabled:{group:'Bank details page', label:'Changes not allowed', def:'Bank detail changes are disabled or unavailable. Please contact customer support.'},
  bank_registration_no_session:{group:'Bank details page', label:'Registered but not signed in', def:'Registration completed without a session. Please sign in.'},
  bank_required_error:{group:'Bank details page', label:'Required fields missing', def:'Bank name, account name and account number are required.'},
  bank_account_invalid:{group:'Bank details page', label:'Invalid account number', def:'Please enter a valid bank account number.'},
  bank_saving:{group:'Bank details page', label:'Saving', def:'Saving bank details...'},
  bank_saved:{group:'Bank details page', label:'Saved', def:'Bank details saved successfully.'},
  bank_save_failed:{group:'Bank details page', label:'Save failed', def:'Unable to save bank details.'},
  bank_load_failed:{group:'Bank details page', label:'Load failed', def:'Unable to load bank details.'},
  select_bank:{group:'Bank details page', label:'Bank name box hint', def:'Select bank'},
  bank_account_name_placeholder:{group:'Bank details page', label:'Account name box hint', def:'Account holder name'},
  bank_account_number_placeholder:{group:'Bank details page', label:'Account number box hint', def:'Bank account number'},
  bank_bsb_placeholder:{group:'Bank details page', label:'Bank code box hint', def:'BSB / SWIFT / IBAN / Routing / IFSC'},
  pay_id_placeholder:{group:'Bank details page', label:'Payment ID box hint', def:'PayID / DuitNow / UPI / email / mobile'},
  request_failed:{group:'All pages', label:'General error', def:'Request failed'},
  game_access_revoked:{group:'Game page, when a game closes', label:'Access revoked', def:'Game access revoked'},
  game_session_closed:{group:'Game page, when a game closes', label:'Session closed', def:'Game session closed'},
  game_settlement_pending:{group:'Game page, when a game closes', label:'Settlement pending', def:'Returning to lobby. Provider settlement is pending.'},
  game_wallet_refresh:{group:'Game page, when a game closes', label:'Wallet refreshing', def:'Returning to lobby. Your wallet will refresh.'}
};
const fieldLabel = f => (FIELD_META[f] && FIELD_META[f].label) || String(f).replace(/_/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());
const CANDIDATES = ['name','title','subtitle','description','content','buttonText','image','icon'];
const DEFAULT_FIELDS = 'name,image,title,description';
const MAX_ITEMS = 300;
const isImageField = f => /image|icon|logo|favicon|banner|background/i.test(f);
const isLongField = f => /description|content|note|terms|body/i.test(f);

// Types marked hidden aren't in use yet: drop `hidden:true` to show one again.
const SHOWN = TYPES.filter(t=>!t.hidden);
const state = { languages:[], type:SHOWN[0], items:[], item:null, fields:[], translations:{}, seq:0, busy:false };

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

/* ---------- languages (dialog: one card per language, "Add language" first) ----------
   Every action saves at once through LANGUAGE_SAVE (an upsert by code): the switch turns a language
   on/off, the pencil renames it, dragging a card rewrites sortOrder (0,1,2... in card order).
   English is the source language: its switch is locked on. A code can't change once created. */
const lang = { adding:false, editing:'', busy:false, drag:'' };
const isSource = l => String(l.code).toLowerCase()==='en';
const langOn = l => Number(l.status ?? 1)===1;
function sortLangs(list){ return list.slice().sort((a,b)=>(Number(a.sortOrder)||0)-(Number(b.sortOrder)||0) || String(a.code).localeCompare(String(b.code))); }
async function loadLanguages(){
  const json = await apiJson(adminApi('LANGUAGE_LIST'));
  state.languages = sortLangs(rows(json));
  const count=$('ltLangCount'); if(count) count.textContent=String(state.languages.length);
  renderLangCards();
}
function renderLangCards(){
  const box=$('languageList'); if(!box) return;
  const add = lang.adding
    ? `<form class="lt-lc lt-lc-form" id="ltLangAddForm" role="listitem"><div class="lt-lc-top"><b>Add language</b></div><input class="form-control" name="code" placeholder="Code (e.g. th)" aria-label="Code" maxlength="10" required autocomplete="off"><input class="form-control" name="name" placeholder="Name (e.g. Thai)" aria-label="Name" maxlength="60" required autocomplete="off"><div class="lt-lc-actions"><button type="button" class="clean-btn" data-lt-lang-cancel>Cancel</button><button type="submit" class="clean-btn primary">Add</button></div></form>`
    : `<button type="button" class="lt-lc lt-lc-add" data-bo-ui-skip="1" data-lt-lang-add role="listitem"><i class="bi bi-plus-lg"></i><span>Add language</span></button>`;
  const cards = state.languages.map((l,i)=>{
    const on=langOn(l), src=isSource(l), code=esc(l.code), editing=lang.editing===l.code;
    const name = editing
      ? `<form class="lt-lc-rename" data-lt-lang-rename="${code}"><input class="form-control" name="name" value="${esc(l.name)}" aria-label="Name" maxlength="60" required autocomplete="off"><div class="lt-lc-actions"><button type="button" class="clean-btn" data-lt-lang-cancel>Cancel</button><button type="submit" class="clean-btn primary">Save</button></div></form>`
      : `<div class="lt-lc-name">${esc(l.name)}</div>`;
    return `<div class="lt-lc${on?'':' is-off'}" role="listitem" draggable="${editing?'false':'true'}" data-lang-code="${code}">
      <div class="lt-lc-top"><span class="lt-lc-grip" title="Drag to reorder" aria-hidden="true"><i class="bi bi-grip-vertical"></i></span>${src?'<span class="lt-lc-src">Source</span>':`<span class="lt-lc-pos">#${i+1}</span>`}</div>
      <div class="lt-lc-code" data-main-i18n-skip="1">${code}</div>
      ${name}
      ${editing?'':`<div class="lt-lc-bottom"><button type="button" role="switch" data-bo-ui-skip="1" class="lt-sw${on?' is-on':''}" aria-checked="${on}" aria-label="Active" data-lt-lang-toggle="${code}"${src?' disabled title="English is the source language and stays on."':''}></button><span class="lt-lc-state">${on?'Active':'Inactive'}</span><button type="button" class="lt-lc-edit" data-bo-ui-skip="1" data-lt-lang-edit="${code}" title="Edit name" aria-label="Edit name"><i class="bi bi-pencil"></i></button></div>`}
    </div>`;
  }).join('');
  box.innerHTML = add + cards;
  box.querySelector('#ltLangAddForm input[name="code"], .lt-lc-rename input')?.focus();
}
async function postLanguage(l){
  const fd=new FormData();
  fd.append('code', String(l.code).trim());
  fd.append('name', String(l.name).trim());
  fd.append('sortOrder', String(Number(l.sortOrder)||0));
  fd.append('status', langOn(l)?'1':'0');
  await apiJson(adminApi('LANGUAGE_SAVE'),{method:'POST',body:fd});
}
async function langAction(msg, fn){
  if(lang.busy) return;
  lang.busy=true; setBox('languageStatus','Saving...','');
  try{ await fn(); await loadLanguages(); setBox('languageStatus',msg,'success'); afterLanguagesChanged(); }
  catch(err){ setBox('languageStatus',err.message,'error'); try{ await loadLanguages(); }catch(e){} }
  finally{ lang.busy=false; }
}
function afterLanguagesChanged(){
  // The translation table's columns follow the active languages; leave it alone while it holds unsaved edits.
  if(state.item && !dirtyCount()) renderEditor();
}
function addLanguage(form){
  const code=String(form.code.value||'').trim().toLowerCase(), name=String(form.name.value||'').trim();
  if(!code || !name){ setBox('languageStatus','Code and name are required.','error'); return; }
  if(state.languages.some(l=>String(l.code).toLowerCase()===code)){ setBox('languageStatus','This language code already exists.','error'); return; }
  const next=state.languages.reduce((m,l)=>Math.max(m,Number(l.sortOrder)||0),-1)+1;
  langAction('Language saved.', async()=>{ await postLanguage({code,name,sortOrder:next,status:1}); lang.adding=false; });
}
function toggleLanguage(code){
  const l=state.languages.find(x=>x.code===code); if(!l || isSource(l)) return;
  langAction('Language saved.', ()=>postLanguage(Object.assign({},l,{status:langOn(l)?0:1})));
}
function renameLanguage(form){
  const code=form.dataset.ltLangRename, name=String(form.name.value||'').trim();
  const l=state.languages.find(x=>x.code===code); if(!l) return;
  if(!name){ setBox('languageStatus','Code and name are required.','error'); return; }
  if(name===l.name){ lang.editing=''; renderLangCards(); return; }
  langAction('Language saved.', async()=>{ await postLanguage(Object.assign({},l,{name})); lang.editing=''; });
}
function saveOrder(){
  const box=$('languageList'); if(!box) return;
  const codes=[...box.querySelectorAll('[data-lang-code]')].map(el=>el.dataset.langCode);
  const changed=codes.map((c,i)=>({l:state.languages.find(x=>x.code===c), i})).filter(x=>x.l && (Number(x.l.sortOrder)||0)!==x.i);
  if(!changed.length) return;
  langAction('Order saved.', async()=>{ for(const x of changed) await postLanguage(Object.assign({},x.l,{sortOrder:x.i})); });
}
function bindLanguageCards(){
  const box=$('languageList'); if(!box) return;
  box.addEventListener('click', e=>{
    if(lang.busy) return;
    if(e.target.closest('[data-lt-lang-add]')){ lang.adding=true; lang.editing=''; setBox('languageStatus','',''); renderLangCards(); return; }
    if(e.target.closest('[data-lt-lang-cancel]')){ lang.adding=false; lang.editing=''; setBox('languageStatus','',''); renderLangCards(); return; }
    const t=e.target.closest('[data-lt-lang-toggle]'); if(t){ toggleLanguage(t.dataset.ltLangToggle); return; }
    const ed=e.target.closest('[data-lt-lang-edit]'); if(ed){ lang.editing=ed.dataset.ltLangEdit; lang.adding=false; setBox('languageStatus','',''); renderLangCards(); }
  });
  box.addEventListener('submit', e=>{
    e.preventDefault(); if(lang.busy) return;
    if(e.target.id==='ltLangAddForm') addLanguage(e.target);
    else if(e.target.matches('[data-lt-lang-rename]')) renameLanguage(e.target);
  });
  box.addEventListener('keydown', e=>{ if(e.key==='Escape' && (lang.adding||lang.editing)){ e.preventDefault(); e.stopPropagation(); lang.adding=false; lang.editing=''; renderLangCards(); } });
  box.addEventListener('dragstart', e=>{
    const card=e.target.closest('[data-lang-code]'); if(!card || lang.busy || lang.editing){ e.preventDefault(); return; }
    lang.drag=card.dataset.langCode; card.classList.add('is-dragging');
    if(e.dataTransfer){ e.dataTransfer.effectAllowed='move'; try{ e.dataTransfer.setData('text/plain', lang.drag); }catch(err){} }
  });
  box.addEventListener('dragover', e=>{
    if(!lang.drag) return;
    const over=e.target.closest('[data-lang-code]'); e.preventDefault();
    const dragged=box.querySelector(`[data-lang-code="${CSS.escape(lang.drag)}"]`);
    if(!over || !dragged || over===dragged) return;
    const r=over.getBoundingClientRect();
    const after = (e.clientY>r.bottom) || (e.clientY>=r.top && e.clientX>r.left+r.width/2);
    over.parentNode.insertBefore(dragged, after?over.nextSibling:over);
  });
  box.addEventListener('drop', e=>{ if(lang.drag) e.preventDefault(); });
  box.addEventListener('dragend', ()=>{
    if(!lang.drag) return;
    box.querySelector('.is-dragging')?.classList.remove('is-dragging');
    lang.drag=''; saveOrder();
  });
}

/* ---------- types + items ---------- */
function renderTypes(){
  const box=$('ltTypes'); if(!box) return;
  box.hidden = SHOWN.length<2; // one type only: no tab row to pick from
  box.innerHTML = SHOWN.map(t=>`<button type="button" role="tab" data-bo-ui-skip="1" class="lt-type${t===state.type?' is-active':''}" aria-selected="${t===state.type}" data-lt-type="${esc(t.key)}">${esc(t.label)}</button>`).join('');
}
async function selectType(key){
  const t=SHOWN.find(x=>x.key===key); if(!t || (t===state.type && state.items.length)) return;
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
  const sub=$('ltItemSub'); if(sub){ sub.hidden=!!it.__single; sub.textContent=it.__single?'':t.label+' #'+itemId(it)+' · '+fields.length+' fields'; }
  const fill=$('ltFill');
  if(fill) fill.innerHTML=langs.map(l=>{ const n=fields.filter(f=>String(transValue(l.code,f)).trim()!=='').length; const cls=n===fields.length?'is-on':(n?'is-part':'is-off'); return `<span class="lt-pill ${cls}">${esc(l.name)} ${n} / ${fields.length}</span>`; }).join('');
  const box=$('ltTable'); if(!box) return;
  if(!langs.length){ box.innerHTML='<div class="lt-placeholder"><i class="bi bi-translate"></i><b>No active extra language</b><span>Open Languages and add or turn on a language first.</span></div>'; return; }
  const th=`<tr><th class="lt-col-field">Field</th>${showSource?'<th>Source</th>':''}${langs.map(l=>`<th>${esc(l.name)} <span class="lt-code">${esc(l.code)}</span></th>`).join('')}</tr>`;
  const cols=1+(showSource?1:0)+langs.length; let group='';
  const body=fields.map(f=>{
    const g=(FIELD_META[f] && FIELD_META[f].group)||''; const gRow=g && g!==group ? `<tr class="lt-group-row"><td colspan="${cols}">${esc(g)}</td></tr>` : ''; group=g||group;
    const img=isImageField(f);
    const src=sourceValue(it,f);
    const srcCell=showSource?`<td class="lt-src">${img?(src?`<span class="lt-img"><img src="${esc(src)}" alt=""></span>`:'<span class="lt-muted">—</span>'):(src!==''?esc(src):'<span class="lt-muted">—</span>')}</td>`:'';
    const cells=langs.map(l=>{
      const v=transValue(l.code,f);
      if(img) return `<td><div class="lt-img-cell"><span class="lt-img${v?'':' is-empty'}" data-lt-preview="${esc(l.code)}|${esc(f)}">${v?`<img src="${esc(v)}" alt="">`:''}</span><label class="clean-btn lt-upload"><input type="file" accept="image/*" data-lt-image="1" data-lang="${esc(l.code)}" data-field="${esc(f)}" hidden>${v?'Replace':'Upload'}</label></div></td>`;
      const def=FIELD_META[f] && FIELD_META[f].def;
      const ph=def ? 'Default: '+def : (showSource && src!=='' && !img ? String(src) : 'Not translated');
      const attrs=`class="form-control" data-lt-text="1" data-lang="${esc(l.code)}" data-field="${esc(f)}" data-orig="${esc(v)}" placeholder="${esc(ph)}" aria-label="${esc(fieldLabel(f))} (${esc(l.name)})"${ph==='Not translated'?'':' data-main-i18n-skip="1"'}`;
      const long=(!def && isLongField(f)) || String(v).length>70 || String(src).length>70 || String(def||'').length>70;
      return `<td>${long?`<textarea ${attrs} rows="${String(v||def||src||'').length>160?3:2}">${esc(v)}</textarea>`:`<input ${attrs} value="${esc(v)}">`}</td>`;
    }).join('');
    return gRow+`<tr><td class="lt-col-field" title="${esc(f)}"><div class="lt-field-label">${esc(fieldLabel(f))}</div></td>${srcCell}${cells}</tr>`;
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
  // One single-entry type only (today: frontend notices): no type row, no item list, the editor takes the width
  // and the Languages button moves next to Save all.
  const compact = SHOWN.length===1 && !!SHOWN[0].single;
  page.classList.toggle('is-compact', compact);
  if(compact){ const lb=$('ltLangOpen'), sv=$('ltSaveAll'); if(lb && sv && sv.parentNode) sv.parentNode.insertBefore(lb, sv); }
  renderTypes();
  loadLanguages().catch(e=>setBox('languageStatus',e.message,'error'));
  selectType(SHOWN[0].key);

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
  $('ltLangOpen')?.addEventListener('click', ()=>{ if(!dlg) return; lang.adding=false; lang.editing=''; setBox('languageStatus','',''); renderLangCards(); if(typeof dlg.showModal==='function') dlg.showModal(); else dlg.setAttribute('open',''); loadLanguages().catch(e=>setBox('languageStatus',e.message,'error')); });
  $('ltLangClose')?.addEventListener('click', ()=>{ if(dlg && dlg.open) dlg.close(); });
  dlg?.addEventListener('click', e=>{ if(e.target===dlg) dlg.close(); });
  $('refreshLangBtn')?.addEventListener('click', ()=>loadLanguages().catch(e=>setBox('languageStatus',e.message,'error')));
  bindLanguageCards();
}
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', init, {once:true}); else init();
})();
