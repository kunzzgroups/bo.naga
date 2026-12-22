(function(){
'use strict';
if(window.BO_LOGIN_AS)return;
let busy=false;
function allowed(key){try{const u=BO_AUTH.user()||{};const rt=String(u.roleType||u.role||'').toUpperCase();if(u.rootAdmin===true||Number(u.rootAdmin)===1||rt==='ROOT')return true;return (u.menus||[]).some(m=>m.menuKey===key&&Number(m.status)===1);}catch(e){return false;}}
async function call(path,body){
  const res=await fetch(String(API_CONFIG.BASE_URL).replace(/\/$/,'')+'/admin/login-as'+path,{method:body?'POST':'GET',headers:{...BO_AUTH.authHeader(),...(body?{'Content-Type':'application/json'}:{})},cache:'no-store',...(body?{body:JSON.stringify(body)}:{})});
  const json=await res.json().catch(()=>({}));if(!res.ok||json.status!=='success')throw new Error(json.message||'Login As unavailable');return json.data;
}
async function begin(kind,id){
  if(busy||!/^\d+$/.test(String(id))||!allowed(kind==='merchant'?'main_merchant_login_as':'member_login_as'))return;
  busy=true;
  // Open synchronously from the icon click; never write normal portal storage.
  const popup=window.open('about:blank','_blank');
  if(!popup){busy=false;await BO_DIALOG.alert('Allow pop-ups for this page and try again.');return;}
  try{popup.opener=null;popup.document.title='Login As';popup.document.body.textContent='Preparing isolated support session…';}catch(e){}
  let navigated=false;
  try{
    const cap=await call('/capability');if(cap[kind]!==true)throw new Error('Login As is not enabled for this portal or brand.');
    let subjectId=null;
    if(kind==='merchant'){
      const accounts=await call('/merchant/'+encodeURIComponent(id)+'/accounts');
      if(!Array.isArray(accounts)||!accounts.length)throw new Error('No eligible active Merchant account.');
      if(accounts.length===1){subjectId=Number(accounts[0].id);}
      else {
        const options=accounts.map(a=>String(a.id)+' — '+String(a.username)+' ('+String(a.roleName||'')+')').join('\n');
        const selected=await BO_DIALOG.prompt('Select the account ID shown below:\n'+options,String(accounts[0].id),{title:'Login As Merchant',inputLabel:'Account ID',confirmText:'Continue'});
        if(selected===null)return;
        if(!accounts.some(a=>String(a.id)===String(selected).trim()))throw new Error('Select a valid account ID.');
        subjectId=Number(selected);
      }
    }
    const reason=await BO_DIALOG.prompt(kind==='member'?'Start a read-only Member support session. No withdrawal, betting, or account changes are permitted.':'Start a separate Merchant session using the selected account’s permissions. Security changes and nested delegation are restricted.','',{title:kind==='member'?'Login As Member':'Login As Merchant',inputLabel:'Support reason (required)',confirmText:'Open Support Session'});
    if(reason===null)return;
    const note=String(reason).trim();if(note.length<5||note.length>500)throw new Error('Enter a support reason of 5–500 characters.');
    const data=await call('/'+kind+'/'+encodeURIComponent(id),{subjectId,reason:note});
    const url=new URL(data.url);
    if(url.protocol!=='https:'||url.username||url.password||url.port||url.pathname!=='/login-as.html'||!/^#[A-Za-z0-9_-]{48}$/.test(url.hash)||!url.hostname.startsWith(String(data.sessionId)+'.')||url.origin===location.origin)throw new Error('Invalid isolated support URL');
    popup.location.replace(url.href);navigated=true;
  }catch(e){await BO_DIALOG.alert(e.message||'Login As failed.',{title:'Login As',type:'error'});}
  finally{if(!navigated)try{popup.close();}catch(e){}busy=false;}
}
window.BO_LOGIN_AS=Object.freeze({allowed,begin});
})();
