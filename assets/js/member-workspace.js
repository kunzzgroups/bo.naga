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
   for(const [id,name] of chosen){const b=document.createElement('button');b.type='button';b.className='clean-btn';b.textContent=name+' ×';b.disabled=busy;b.addEventListener('click',()=>{chosen.delete(id);const box=$('mwMembers').querySelector('[data-id="'+id+'"]');if(box)box.checked=false;update();});$('mwChips').append(b);}
   $('mwMembers').querySelectorAll('input').forEach(c=>c.disabled=busy);$('mwSend').disabled=busy||!brand||(targeted&&!chosen.size);$('mwClear').disabled=busy;$('mwFind').disabled=busy;$('mwMore').disabled=busy;if(!reset)$('mwAudience').disabled=busy;
 }
 function cell(tr,v){const d=document.createElement('td');d.textContent=String(v??'—');tr.append(d);return d;}
 async function loadMembers(replace){if(replace){cursor=0;$('mwMembers').replaceChildren();}const search=$('mwSearch').value.trim();const d=await api(route+(reset?'/members':'/recipients')+'?search='+encodeURIComponent(search)+'&before='+cursor);for(const row of d.items||[]){const id=String(row.id);if(!/^\d+$/.test(id))continue;const tr=document.createElement('tr'),box=document.createElement('input');box.type='checkbox';box.dataset.id=id;box.checked=chosen.has(id);box.setAttribute('aria-label','Select '+row.username);cell(tr,'').append(box);cell(tr,id);cell(tr,row.username);if(reset){cell(tr,row.remainingTurnover);cell(tr,row.remainingRollover);}box.addEventListener('change',()=>{if(box.checked){if(chosen.size>=100){box.checked=false;message('Maximum 100 members',true);return;}chosen.set(id,row.username);}else chosen.delete(id);update();});$('mwMembers').append(tr);cursor=id;}$('mwMore').hidden=(d.items||[]).length<50;}
 async function loadHistory(replace){if(reset)return;if(replace){historyCursor=0;$('mwHistory').replaceChildren();}const d=await api('announcements?before='+historyCursor);for(const row of d.items||[]){const div=document.createElement('div'),title=document.createElement('b'),text=document.createElement('p'),meta=document.createElement('small');div.className='border-top py-3';title.textContent=row.title;text.textContent=row.message;text.style.whiteSpace='pre-wrap';text.style.overflowWrap='anywhere';meta.textContent=String(row.createdAt||'')+' · '+(row.audience==='SELECTED'?row.recipientCount+' selected members':'All members');div.append(title,text,meta);$('mwHistory').append(div);historyCursor=row.id;}$('mwOlder').hidden=(d.items||[]).length<50;}
 async function run(fn){if(busy)return;busy=true;update();try{await fn();}catch(e){message(e.message,true);}finally{busy=false;update();}}
 $('mwFind').addEventListener('click',()=>run(()=>loadMembers(true)));$('mwMore').addEventListener('click',()=>run(()=>loadMembers(false)));$('mwClear').addEventListener('click',()=>{chosen.clear();$('mwMembers').querySelectorAll('input').forEach(c=>c.checked=false);update();});
 $('mwSearch').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();run(()=>loadMembers(true));}});
 $('mwAudience')?.addEventListener('change',()=>{chosen.clear();$('mwMembers').querySelectorAll('input').forEach(c=>c.checked=false);update();if($('mwAudience').value==='SELECTED')run(()=>loadMembers(true));});$('mwOlder')?.addEventListener('click',()=>run(()=>loadHistory(false)));
 $('mwForm').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
   if(!brand)throw Error('Brand not loaded');const ids=[...chosen.keys()].sort();
   if(reset){const reason=$('mwReason').value.trim();if(!ids.length||!reason)throw Error('Select members and enter a reason');if(!confirm('Waive remaining turnover for '+ids.length+' selected members of brand #'+brand+'? Rollover is retained.'))return;const d=await api(route,'POST',{brandId:brand,memberIds:ids,reason});chosen.clear();$('mwReason').value='';message('Updated '+Number(d.changedClaims||0)+' claim(s).');await loadMembers(true);}
   else {const audience=$('mwAudience').value,memberIds=audience==='ALL'?[]:ids,title=$('mwTitle').value.trim(),messageText=$('mwMessage').value.trim();if(!title||!messageText||audience==='SELECTED'&&!ids.length)throw Error('Complete message and select recipients');const payload={brandId:brand,audience,memberIds,title,message:messageText};if(!confirm('Publish to '+(audience==='ALL'?'all members':ids.length+' selected members')+' of brand #'+brand+'?'))return;const signature=JSON.stringify(payload);if(pending&&pending.signature!==signature&&!confirm('The previous request may have succeeded. Send this changed message as a new announcement?'))return;if(!pending||pending.signature!==signature)pending={signature,key:crypto.randomUUID()};await api(route,'POST',{...payload,requestKey:pending.key});pending=null;chosen.clear();$('mwTitle').value='';$('mwMessage').value='';$('mwMembers').querySelectorAll('input').forEach(c=>c.checked=false);message('Announcement published.');await loadHistory(true);}
 });});
 update();run(async()=>{if(reset){await api(route+'/context');const requested=new URLSearchParams(location.search).get('memberId');if(requested&&/^\d+$/.test(requested))$('mwSearch').value=requested;await loadMembers(true);if(requested){const box=$('mwMembers').querySelector('[data-id="'+requested+'"]');if(box){box.checked=true;box.dispatchEvent(new Event('change'));}}}else await loadHistory(true);});
})();
