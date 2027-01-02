/* Live Chat Profile: the avatar, name and the line under it at the top of the player's live chat page (chat.html).
   Opened from the button beside Refresh. Kept in the per-brand text store the player site already reads
   (refType frontend_notice), so the backend needs no new column: the avatar goes through /uploads/image and its URL
   is stored as text. An empty value = the site default. Both player languages get the same text, and only changed
   fields are written. The X-Brand-Id header comes from brand-context.js. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const dialog=$('livechatProfileDialog'),openBtn=$('livechatProfileBtn'),form=$('livechatProfileForm');
  if(!dialog||!openBtn||!form) return;
  const nameInput=$('livechatProfileName'),lineInput=$('livechatProfileLine'),fileInput=$('livechatProfileFile');
  const avatarBox=$('livechatProfileAvatar'),saveBtn=$('livechatProfileSave'),removeBtn=$('livechatProfileRemove');
  const status=$('livechatProfileStatus');
  const KEYS={name:'livechat_name',line:'livechat_subtitle',avatar:'livechat_avatar'};
  const LANGS=['en','zh'];
  let loaded=null,avatar='',picked=null,objectUrl='',seq=0,busy=false;

  const api=key=>String(API_CONFIG.BASE_URL||'').replace(/\/$/,'')+API_CONFIG.ENDPOINTS[key];
  const auth=()=>window.BO_AUTH?BO_AUTH.authHeader():{};
  function say(text,type){ status.textContent=text||'';status.dataset.type=type||''; }
  async function call(url,options){
    const r=await fetch(url,Object.assign({headers:auth(),cache:'no-store'},options));
    const j=await r.json().catch(()=>({}));
    if(!r.ok||j.status==='error') throw new Error(j.message||'Request failed ('+r.status+')');
    return j;
  }
  function dirty(){
    return !!loaded&&(!!picked||nameInput.value.trim()!==loaded.name||lineInput.value.trim()!==loaded.line||avatar!==loaded.avatar);
  }
  function sync(){
    $('livechatProfilePreviewName').textContent=nameInput.value.trim()||nameInput.placeholder;
    $('livechatProfilePreviewLine').textContent=lineInput.value.trim()||lineInput.placeholder;
    const off=busy||!loaded;
    [nameInput,lineInput,fileInput,$('livechatProfileUpload')].forEach(el=>{el.disabled=off;});
    removeBtn.disabled=off||!(picked||avatar);
    saveBtn.disabled=off||!dirty();
  }
  function paintAvatar(){
    if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl='';}
    const src=picked?(objectUrl=URL.createObjectURL(picked)):avatar;
    const node=document.createElement(src?'img':'span');
    if(src){node.alt='';node.onerror=()=>say('This image could not be loaded.','error');node.src=src;}
    else node.textContent='🔥';
    avatarBox.replaceChildren(node);
  }
  async function open(){
    const mine=++seq;
    loaded=null;picked=null;avatar='';nameInput.value='';lineInput.value='';fileInput.value='';
    paintAvatar();sync();say('Loading...');
    if(!dialog.open) dialog.showModal();
    try{
      const j=await call(api('TRANSLATION_GET')+'?refType=frontend_notice&refId=1');
      if(mine!==seq) return;
      const d=j.data||{},read=k=>String(d.en?.[k]||d.zh?.[k]||'').trim();
      loaded={name:read(KEYS.name),line:read(KEYS.line),avatar:read(KEYS.avatar)};
      nameInput.value=loaded.name;lineInput.value=loaded.line;avatar=loaded.avatar;
      say('');paintAvatar();sync();
    }catch(e){ if(mine===seq) say(e.message,'error'); } /* not loaded = Save stays off, nothing can be wiped */
  }
  async function save(e){
    e.preventDefault();
    if(busy||!dirty()) return;
    busy=true;sync();say('Saving...');
    try{
      if(picked){
        const fd=new FormData();fd.append('image',picked);
        const j=await call(api('UPLOAD_IMAGE'),{method:'POST',body:fd});
        const url=j?.data?.url||j?.url||j?.data?.imageUrl||j?.imageUrl;
        if(!url) throw new Error('Image upload failed');
        avatar=String(url);picked=null;fileInput.value='';
      }
      const next={name:nameInput.value.trim(),line:lineInput.value.trim(),avatar};
      for(const field of Object.keys(KEYS)){
        if(next[field]===loaded[field]) continue;
        for(const lang of LANGS){
          const fd=new FormData();
          fd.append('refType','frontend_notice');fd.append('refId','1');fd.append('langCode',lang);
          fd.append('fieldKey',KEYS[field]);fd.append('textValue',next[field]);
          await call(api('TRANSLATION_TEXT'),{method:'POST',body:fd});
        }
        loaded[field]=next[field];
      }
      say('Saved. Players see it the next time they open live chat.','success');
    }catch(err){ say(err.message,'error'); }
    finally{ busy=false;paintAvatar();sync(); }
  }
  openBtn.addEventListener('click',open);
  form.addEventListener('submit',save);
  form.addEventListener('input',e=>{ if(e.target!==fileInput){say('');sync();} });
  $('livechatProfileUpload').addEventListener('click',()=>fileInput.click());
  fileInput.addEventListener('change',()=>{
    const file=fileInput.files&&fileInput.files[0]; if(!file) return;
    const bad=!/^image\/(png|jpeg|webp|gif)$/.test(file.type)?'Use a PNG, JPG, WEBP or GIF image.':file.size>2*1024*1024?'The image is larger than 2 MB.':'';
    if(bad){fileInput.value='';say(bad,'error');return;}
    picked=file;say('');paintAvatar();sync();
  });
  removeBtn.addEventListener('click',()=>{ picked=null;avatar='';fileInput.value='';say('');paintAvatar();sync(); });
  dialog.querySelectorAll('[data-lcp-close]').forEach(b=>b.addEventListener('click',()=>{ if(!busy) dialog.close(); }));
  dialog.addEventListener('cancel',e=>{ if(busy) e.preventDefault(); });
})();
