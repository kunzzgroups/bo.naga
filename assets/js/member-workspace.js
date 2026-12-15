(function(){
  'use strict';
  const $=id=>document.getElementById(id), button=$('memberWorkspaceBtn');
  if(!button||button.dataset.bound==='1')return;
  button.dataset.bound='1';
  const panel=$('memberWorkspacePanel'), form=$('memberAnnouncementForm'), status=$('memberWorkspaceStatus'), check=$('memberBankRequired'), save=$('memberBankSave'), send=$('memberAnnouncementSend'), history=$('memberAnnouncementHistory'), more=$('memberAnnouncementMore');
  let brand=null, cursor=0, pending=null;
  const root='/admin/member/';
  async function api(path, method='GET', body){
    const r=await fetch(API_CONFIG.BASE_URL+root+path,{method,cache:'no-store',headers:{...BO_AUTH.authHeader(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const j=await r.json();if(!r.ok||j.status!=='success')throw new Error(j.message||'Request failed');return j.data;
  }
  function message(s,error=false){status.textContent=s;status.className='upload-status '+(error?'error':'success');}
  function append(row){
    const item=document.createElement('div');item.className='border-top py-2';const title=document.createElement('b'), body=document.createElement('div'), date=document.createElement('small');
    title.textContent=row.title;body.textContent=row.message;body.style.whiteSpace='pre-wrap';body.style.overflowWrap='anywhere';date.textContent=String(row.createdAt||'');item.append(title,body,date);history.append(item);
  }
  async function load(reset){
    if(reset){cursor=0;history.replaceChildren();}
    const rows=await api('announcements?before='+cursor);
    rows.forEach(append);if(rows.length)cursor=rows[rows.length-1].id;more.hidden=rows.length<50;
  }
  async function policy(){const d=await api('bank-registration-policy');if(!button.isConnected)return;if(brand!==null && brand!==d.brandId){pending=null;form.reset();history.replaceChildren();}brand=d.brandId;check.checked=d.required===true;check.disabled=false;save.disabled=false;button.hidden=false;}
  button.addEventListener('click',async()=>{panel.hidden=false;try{await policy();await load(true);}catch(e){message(e.message,true);}});
  $('memberWorkspaceClose').addEventListener('click',()=>{panel.hidden=true;});
  save.addEventListener('click',async()=>{
    if(check.checked&&!confirm('Enable required bank setup for this brand? All registration clients must support it.'))return;
    save.disabled=true;
    try{const d=await api('bank-registration-policy','PUT',{required:check.checked,brandId:brand});if(d.brandId!==brand)throw new Error('Brand changed. Reload.');check.checked=d.required;message('Registration policy saved.');}catch(e){message(e.message,true);}finally{save.disabled=false;}
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();if(send.disabled)return;
    const title=$('memberAnnouncementTitle').value.trim(), messageText=$('memberAnnouncementText').value.trim();if(!title||!messageText)return;
    if(!confirm('Publish this announcement to all members of the current brand?'))return;
    if(!pending||pending.title!==title||pending.message!==messageText)pending={title,message:messageText,brandId:brand,requestKey:crypto.randomUUID()};
    send.disabled=true;
    try{await api('announcements','POST',pending);pending=null;form.reset();message('Announcement published.');await load(true);}catch(err){message(err.message,true);}finally{send.disabled=false;}
  });
  more.addEventListener('click',async()=>{more.disabled=true;try{await load(false);}catch(e){message(e.message,true);}finally{more.disabled=false;}});
  policy().catch(()=>{button.hidden=true;});
})();
