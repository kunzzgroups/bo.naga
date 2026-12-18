(function(){
 'use strict';
 const root=document.querySelector('[data-member-workspace]');if(!root||root.dataset.bound==='1')return;root.dataset.bound='1';
 const $=id=>root.querySelector('#'+id), mode=root.dataset.memberWorkspace;
 if(mode==='engagement'){
   const allowed=window.BO_AUTH?.allowedMenus?.()||[],u=window.BO_AUTH?.user?.();
   for(const [file,name] of [['t1-missions.html','Mission List'],['t1-rewards.html','Reward List'],['t1-redemptions.html','Redemption List']]){
     if(!u?.rootAdmin&&String(u?.roleType).toUpperCase()!=='ROOT'&&!allowed.some(m=>String(m.url).split('?')[0].split('/').pop()===file))continue;
     const a=document.createElement('a');a.href=file;a.className='clean-btn';a.textContent=name;$('mwEngagementLinks').append(a);
   }
   if(!$('mwEngagementLinks').childElementCount)$('mwEngagementLinks').textContent='No assigned Task and Reward pages.';return;
 }
 const reset=mode==='reset', chosen=new Map();let brand=null,cursor=0,historyCursor=0,busy=false,pending=null;
 const route=reset?'reset-turnover':'announcements';
 function message(v,error=false){const e=$('mwStatus');e.textContent=v;e.hidden=!v;e.className='alert '+(error?'alert-danger':'alert-info');}
 async function api(path, method='GET', body){
   if(!root.isConnected)throw Error('Page changed');
   const expected=brand;
   const r=await fetch(String(API_CONFIG.BASE_URL).replace(/\/$/,'')+'/admin/member/'+path,{method,cache:'no-store',headers:{...BO_AUTH.authHeader(),...(expected?{'X-Brand-Id':String(expected)}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
   const j=await r.json();if(!r.ok||j.status!=='success')throw Error(j.message||'Request failed');
   if(!root.isConnected)throw Error('Page changed');
   if(j.data?.brandId!=null){const b=Number(j.data.brandId);if(!b||expected&&b!==expected)throw Error('Brand changed. Reload the page.');brand=b;$('mwBrand').textContent='Current brand #'+b;}
   return j.data;
 }
 function update(){const targeted=reset||$('mwAudience').value==='SELECTED';$('mwPicker').hidden=!targeted;$('mwSelected').textContent=chosen.size+' selected (maximum 100)';$('mwChips').replaceChildren();
   for(const [id,name] of chosen){const b=document.createElement('button');b.type='button';b.className='clean-btn';if(!reset)b.dataset.boUiSkip='1';b.textContent=name+' ×';b.disabled=busy;b.addEventListener('click',()=>{chosen.delete(id);const box=$('mwMembers').querySelector('[data-id="'+id+'"]');if(box)box.checked=false;update();});$('mwChips').append(b);}
   $('mwMembers').querySelectorAll('input').forEach(c=>c.disabled=busy);$('mwSend').disabled=busy||!brand||(targeted&&!chosen.size);$('mwClear').disabled=busy;$('mwFind').disabled=busy;$('mwMore').disabled=busy;if(!reset)$('mwAudience').disabled=busy;
   if(!reset)syncCompose(targeted);
 }
 function cell(tr,v){const d=document.createElement('td');d.textContent=String(v??'—');tr.append(d);return d;}
 /* Announcements picker (owner picked option C): each member is a card - initials, username, ID, tick; the whole card toggles its checkbox. */
 function tile(el,box,id,name){const u=String(name||'');el.className='mwa-tile';el.title=u+' · ID '+id;const av=document.createElement('span'),txt=document.createElement('span'),b=document.createElement('b'),sm=document.createElement('small'),tick=document.createElement('span');av.className='mwa-tile-av';av.textContent=/^\d/.test(u)?u.slice(-2):u.slice(0,2).toUpperCase();txt.className='mwa-tile-txt';b.textContent=u;sm.textContent='ID '+id;txt.append(b,sm);tick.className='mwa-tile-tick';tick.innerHTML='<i class="bi bi-check-lg"></i>';el.append(box,av,txt,tick);}
 async function loadMembers(replace){if(replace){cursor=0;$('mwMembers').replaceChildren();}const search=$('mwSearch').value.trim();const d=await api(route+(reset?'/members':'/recipients')+'?search='+encodeURIComponent(search)+'&before='+cursor);for(const row of d.items||[]){const id=String(row.id);if(!/^\d+$/.test(id))continue;const tr=document.createElement(reset?'tr':'label'),box=document.createElement('input');box.type='checkbox';box.dataset.id=id;box.checked=chosen.has(id);box.setAttribute('aria-label','Select '+row.username);if(reset){cell(tr,'').append(box);cell(tr,id);cell(tr,row.username);cell(tr,row.remainingTurnover);cell(tr,row.remainingRollover);}else tile(tr,box,id,row.username);box.addEventListener('change',()=>{if(box.checked){if(chosen.size>=100){box.checked=false;message('Maximum 100 members',true);return;}chosen.set(id,row.username);}else chosen.delete(id);update();});$('mwMembers').append(tr);cursor=id;}$('mwMore').hidden=(d.items||[]).length<50;}
 /* Inbox layout (owner picked option E): sent announcements on the left, the chosen one or the compose form on the right. */
 const sent=new Map();let viewing=null;
 function when(v){try{return window.BO_FORMAT?.dateTime?BO_FORMAT.dateTime(v):String(v||'');}catch(_){return String(v||'');}}
 function audienceText(row){return row.audience==='SELECTED'?(Number(row.recipientCount)||0)+' selected':'All members';}
 function pill(el,row){el.className='mwa-pill '+(row.audience==='SELECTED'?'is-selected':'is-all');el.replaceChildren();const i=document.createElement('i');i.className='bi '+(row.audience==='SELECTED'?'bi-person-check':'bi-people');const t=document.createElement('span');t.textContent=audienceText(row);el.append(i,t);}
 /* Tablet portrait (CSS, max-width 900px) shows the list OR the right pane: opening a card / New switches to the pane, Back returns. */
 function detail(on){root.querySelector('.mwa-inbox')?.classList.toggle('is-detail',!!on);}
 function showCompose(){viewing=null;if(!$('mwaView'))return;$('mwaView').hidden=true;$('mwForm').hidden=false;root.querySelectorAll('.mwa-item').forEach(x=>x.classList.remove('is-on'));}
 function showView(id){const row=sent.get(String(id));if(!row||!$('mwaView'))return showCompose();viewing=String(id);$('mwForm').hidden=true;$('mwaView').hidden=false;setEditing(false);
   $('mwaViewTitle').textContent=row.title||'';$('mwaViewTime').textContent='Sent '+when(row.createdAt);$('mwaViewMessage').textContent=row.message||'';pill($('mwaViewAudience'),row);
   $('mwaViewRecipients').textContent=row.audience==='SELECTED'?'Sent to '+(Number(row.recipientCount)||0)+' selected members.':'Sent to every member of this brand.';
   root.querySelectorAll('.mwa-item').forEach(x=>x.classList.toggle('is-on',x.dataset.id===viewing));}
 function applyFilter(){const f=$('mwaFilter');const q=(f?.value||'').trim().toLowerCase();let shown=0;root.querySelectorAll('.mwa-item').forEach(x=>{const r=sent.get(x.dataset.id);const hit=!q||String(r?.title||'').toLowerCase().includes(q)||String(r?.message||'').toLowerCase().includes(q);x.hidden=!hit;if(hit)shown++;});if($('mwaEmpty')){$('mwaEmpty').hidden=shown>0;$('mwaEmpty').querySelector('span').textContent=sent.size?'No announcements match this search.':'No announcements yet.';}}
 function syncCompose(targeted){const v=$('mwAudience').value;root.querySelectorAll('.mwa-seg [data-aud]').forEach(b=>{const on=b.dataset.aud===v;b.classList.toggle('is-on',on);b.setAttribute('aria-checked',on?'true':'false');b.disabled=busy;});
   if($('mwaTitleCount'))$('mwaTitleCount').textContent=$('mwTitle').value.length+' / 160';if($('mwaMessageCount'))$('mwaMessageCount').textContent=$('mwMessage').value.length+' / 4000';
   if($('mwaSummary'))$('mwaSummary').textContent=targeted?'Will be sent to '+chosen.size+' selected member'+(chosen.size===1?'':'s')+'.':'Will be sent to all members of this brand.';
   if($('mwaComposeBrand'))$('mwaComposeBrand').textContent=brand?'Current brand #'+brand:'';if($('mwaNew'))$('mwaNew').disabled=busy;['mwaEdit','mwaDelete','mwaEditCancel'].forEach(k=>{if($(k))$(k).disabled=busy;});if($('mwaEditSave'))editCounts();}
 /* Edit / delete a sent announcement. The backend endpoints may not exist yet: a 404 / 405 / 501 (or a non-JSON
    reply) is reported as "not available yet" instead of a raw error. */
 function setEditing(on){if(!$('mwaEditBox'))return;$('mwaEditBox').hidden=!on;$('mwaViewBody').hidden=on;$('mwaViewActions').hidden=on;if(on){const row=sent.get(viewing);$('mwaEditTitle').value=row?.title||'';$('mwaEditMessage').value=row?.message||'';editCounts();$('mwaEditTitle').focus();}}
 function editCounts(){$('mwaEditTitleCount').textContent=$('mwaEditTitle').value.length+' / 160';$('mwaEditMessageCount').textContent=$('mwaEditMessage').value.length+' / 4000';$('mwaEditSave').disabled=busy||!$('mwaEditTitle').value.trim()||!$('mwaEditMessage').value.trim();}
 async function change(path,method,body){
   if(!root.isConnected)throw Error('Page changed');
   const r=await fetch(String(API_CONFIG.BASE_URL).replace(/\/$/,'')+'/admin/member/'+path,{method,cache:'no-store',headers:{...BO_AUTH.authHeader(),...(brand?{'X-Brand-Id':String(brand)}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
   let j=null;try{j=await r.json();}catch(_){}
   if(!j)throw Error('Invalid server response. Reload before retrying.');
   if(r.status===404)throw Error('Announcement not found. Reload the list.');
   if(r.status===405||r.status===501)throw Error('Announcement API update required.');
   if(!r.ok||j.status!=='success')throw Error(j.message||'Request failed');
   if(!root.isConnected||Number(j.data?.brandId)!==brand)throw Error('Brand changed. Reload the page.');return j.data;}
 async function saveEdit(){const row=sent.get(viewing);if(!row)return;const title=$('mwaEditTitle').value.trim(),messageText=$('mwaEditMessage').value.trim();if(!title||!messageText)throw Error('Complete title and message');
   if(title===row.title&&messageText===row.message){setEditing(false);return;}
   await change('announcements/'+encodeURIComponent(row.id),'PUT',{brandId:brand,title,message:messageText});
   row.title=title;row.message=messageText;const item=root.querySelector('.mwa-item[data-id="'+viewing+'"]');if(item){item.querySelector('.mwa-item-title').textContent=title;item.querySelector('.mwa-item-text').textContent=messageText;}
   message('Announcement updated.');showView(viewing);}
 /* The house confirm dialog (bo-ui-standard.js), like every other BO page; the browser box only as a fallback. */
 function mwAsk(message,options){try{if(window.BO_DIALOG&&typeof BO_DIALOG.confirm==='function')return Promise.resolve(BO_DIALOG.confirm(message,options)).then(Boolean);}catch(e){}return Promise.resolve(window.confirm(message));}
 async function removeViewing(){const row=sent.get(viewing);if(!row)return;if(!(await mwAsk('Delete "'+row.title+'"? Members will no longer see it. This cannot be undone.',{title:'Delete Announcement',confirmText:'Delete',type:'danger'})))return;
   await change('announcements/'+encodeURIComponent(row.id),'DELETE',{brandId:brand});
   const item=root.querySelector('.mwa-item[data-id="'+viewing+'"]');const next=item?.nextElementSibling||item?.previousElementSibling;item?.remove();sent.delete(viewing);
   message('Announcement deleted.');applyFilter();if(next&&next.dataset.id)showView(next.dataset.id);else showCompose();}
 async function loadHistory(replace){if(reset)return;if(replace){historyCursor=0;sent.clear();$('mwHistory').replaceChildren();}const d=await api('announcements?before='+historyCursor);
   for(const row of d.items||[]){const id=String(row.id);sent.set(id,row);/* Card per announcement (owner picked list option D): audience pill + #id, title, two-line preview, sent time. */
     const b=document.createElement('button'),top=document.createElement('span'),p=document.createElement('span'),num=document.createElement('span'),title=document.createElement('b'),text=document.createElement('span'),meta=document.createElement('span'),clock=document.createElement('i'),t=document.createElement('span');
     b.type='button';b.className='mwa-item';b.dataset.boUiSkip='1';b.dataset.id=id;top.className='mwa-item-top';pill(p,row);num.className='mwa-item-id';num.textContent='#'+id;top.append(p,num);
     title.className='mwa-item-title';title.textContent=row.title||'';text.className='mwa-item-text';text.textContent=row.message||'';
     meta.className='mwa-item-meta';clock.className='bi bi-clock';t.textContent=when(row.createdAt);meta.append(clock,t);b.append(top,title,text,meta);
     b.addEventListener('click',()=>{showView(id);detail(true);});$('mwHistory').append(b);historyCursor=row.id;}
   $('mwOlder').hidden=(d.items||[]).length<50;applyFilter();if(viewing)showView(viewing);}
 async function run(fn){if(busy)return;busy=true;update();try{await fn();}catch(e){message(e.message,true);}finally{busy=false;update();}}
 $('mwFind').addEventListener('click',()=>run(()=>loadMembers(true)));$('mwMore').addEventListener('click',()=>run(()=>loadMembers(false)));$('mwClear').addEventListener('click',()=>{chosen.clear();$('mwMembers').querySelectorAll('input').forEach(c=>c.checked=false);update();});
 $('mwSearch').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();run(()=>loadMembers(true));}});
 $('mwAudience')?.addEventListener('change',()=>{chosen.clear();$('mwMembers').querySelectorAll('input').forEach(c=>c.checked=false);update();if($('mwAudience').value==='SELECTED')run(()=>loadMembers(true));});$('mwOlder')?.addEventListener('click',()=>run(()=>loadHistory(false)));
 root.querySelectorAll('.mwa-seg [data-aud]').forEach(b=>b.addEventListener('click',()=>{if(busy||$('mwAudience').value===b.dataset.aud)return;$('mwAudience').value=b.dataset.aud;$('mwAudience').dispatchEvent(new Event('change'));}));
 $('mwaNew')?.addEventListener('click',()=>{showCompose();detail(true);$('mwTitle').focus();});
 root.querySelectorAll('[data-mwa-back]').forEach(b=>b.addEventListener('click',()=>detail(false)));
 $('mwaEdit')?.addEventListener('click',()=>setEditing(true));$('mwaEditCancel')?.addEventListener('click',()=>setEditing(false));
 $('mwaEditTitle')?.addEventListener('input',editCounts);$('mwaEditMessage')?.addEventListener('input',editCounts);
 $('mwaEditSave')?.addEventListener('click',()=>run(saveEdit));$('mwaDelete')?.addEventListener('click',()=>run(removeViewing));$('mwaFilter')?.addEventListener('input',applyFilter);
 $('mwTitle')?.addEventListener('input',update);$('mwMessage')?.addEventListener('input',update);
 $('mwForm').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
   if(!brand)throw Error('Brand not loaded');const ids=[...chosen.keys()].sort();
   if(reset){const reason=$('mwReason').value.trim();if(!ids.length||!reason)throw Error('Select members and enter a reason');const includeRollover=!!$('mwIncludeRollover')?.checked;if(!(await mwAsk('Waive remaining turnover'+(includeRollover?' and rollover':' only')+' for '+ids.length+' selected members of brand #'+brand+'?',{title:'Reset Turnover',confirmText:'Reset'})))return;const d=await api(route,'POST',{brandId:brand,memberIds:ids,reason,includeRollover});chosen.clear();$('mwReason').value='';message(includeRollover&&d.changedRolloverClaims==null?'Turnover updated, but backend did not confirm rollover reset.':'Turnover reset: '+Number(d.changedTurnoverClaims??d.changedClaims??0)+' claim(s); rollover reset: '+Number(d.changedRolloverClaims||0)+' claim(s).',includeRollover&&d.changedRolloverClaims==null);await loadMembers(true);}
   else {const audience=$('mwAudience').value,memberIds=audience==='ALL'?[]:ids,title=$('mwTitle').value.trim(),messageText=$('mwMessage').value.trim();if(!title||!messageText||audience==='SELECTED'&&!ids.length)throw Error('Complete message and select recipients');const payload={brandId:brand,audience,memberIds,title,message:messageText};if(!(await mwAsk('Publish to '+(audience==='ALL'?'all members':ids.length+' selected members')+' of brand #'+brand+'?',{title:'Publish Announcement',confirmText:'Publish'})))return;const signature=JSON.stringify(payload);if(pending&&pending.signature!==signature&&!(await mwAsk('The previous request may have succeeded. Send this changed message as a new announcement?',{title:'Send Again',confirmText:'Send'})))return;if(!pending||pending.signature!==signature)pending={signature,key:crypto.randomUUID()};await api(route,'POST',{...payload,requestKey:pending.key});pending=null;chosen.clear();$('mwTitle').value='';$('mwMessage').value='';$('mwMembers').querySelectorAll('input').forEach(c=>c.checked=false);message('Announcement published.');await loadHistory(true);const first=root.querySelector('.mwa-item');if(first)showView(first.dataset.id);}
 });});
 update();run(async()=>{if(reset){await api(route+'/context');const requested=new URLSearchParams(location.search).get('memberId');if(requested&&/^\d+$/.test(requested))$('mwSearch').value=requested;await loadMembers(true);if(requested){const box=$('mwMembers').querySelector('[data-id="'+requested+'"]');if(box){box.checked=true;box.dispatchEvent(new Event('change'));}}}else{await loadHistory(true);const first=root.querySelector('.mwa-item');if(first&&$('mwaView'))showView(first.dataset.id);else showCompose();}});
})();
