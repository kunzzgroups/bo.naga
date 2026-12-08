(function(){
  const form = document.getElementById('adminLoginForm');
  const btn = document.getElementById('adminLoginBtn');
  const status = document.getElementById('adminLoginStatus');

  function setStatus(message, type){
    status.textContent = message || '';
    status.className = 'upload-status mb-3 ' + (type || '');
  }

  let mfa = null;
  let mfaPanel = null;
  const usernameField = document.getElementById('adminUsername');
  const passwordField = document.getElementById('adminPassword');
  const buttonLabel = btn && btn.querySelector('span');
  const originalLabel = buttonLabel && buttonLabel.textContent;
  function resetMfa(){
    mfa = null;
    if(mfaPanel) {mfaPanel.remove();mfaPanel=null;}
    for(const input of [usernameField,passwordField]) {
      input.disabled=false;input.closest('.auth-field').hidden=false;
    }
    passwordField.value='';
    if(buttonLabel)buttonLabel.textContent=originalLabel;
  }
  function renderMfa(json,account){
    if(typeof json.ticket!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(json.ticket))throw new Error('Invalid verification response');
    if(json.enrollment&&(typeof json.setupKey!=='string'||!/^[A-Z2-7]{32}$/.test(json.setupKey)))throw new Error('Invalid enrollment response');
    mfa={ticket:json.ticket};
    for(const input of [usernameField,passwordField]) {
      input.disabled=true;input.closest('.auth-field').hidden=true;
    }
    passwordField.value='';
    mfaPanel=document.createElement('div');mfaPanel.className='auth-field';
    const heading=document.createElement('p');heading.className='fw-semibold';
    heading.textContent=json.enrollment?'Set up Google Authenticator':'Google Authenticator';mfaPanel.appendChild(heading);
    if(json.enrollment){
      const help=document.createElement('p');help.textContent='Scan this QR code in Google Authenticator, or enter the setup key manually.';mfaPanel.appendChild(help);
      const canvas=document.createElement('canvas');canvas.className='d-block mx-auto mb-2';mfaPanel.appendChild(canvas);
      const key=document.createElement('code');key.className='d-block text-break mb-3';key.textContent=json.setupKey;mfaPanel.appendChild(key);
      const uri='otpauth://totp/'+encodeURIComponent('TitanX7 Main:'+account)+'?secret='+encodeURIComponent(json.setupKey)+'&issuer='+encodeURIComponent('TitanX7 Main')+'&algorithm=SHA1&digits=6&period=30';
      if(window.NagaQRCode&&typeof window.NagaQRCode.toCanvas==='function')window.NagaQRCode.toCanvas(canvas,uri,{width:190,margin:2},function(err){if(err)canvas.hidden=true;});
      else canvas.hidden=true;
    }
    const label=document.createElement('label');label.htmlFor='mainMfaCode';label.textContent='Authentication Code';mfaPanel.appendChild(label);
    const code=document.createElement('input');code.id='mainMfaCode';code.className='form-control';code.type='text';code.inputMode='numeric';code.autocomplete='one-time-code';code.maxLength=6;code.pattern='[0-9]{6}';code.required=true;
    code.addEventListener('input',()=>{code.value=code.value.replace(/[^0-9]/g,'').slice(0,6);});mfaPanel.appendChild(code);
    const cancel=document.createElement('button');cancel.type='button';cancel.className='btn btn-link p-0 mt-2';cancel.textContent='Back to sign in';cancel.addEventListener('click',()=>{resetMfa();setStatus('','');});mfaPanel.appendChild(cancel);
    form.insertBefore(mfaPanel,status);
    if(buttonLabel)buttonLabel.textContent='Verify & Sign in';
    setStatus('','');code.focus();
  }

  if(form){
    form.addEventListener('submit', async function(e){
      e.preventDefault();
      btn.disabled = true;
      setStatus('Logging in...', '');
      try{
        const verifying=!!mfa;
        const account=usernameField.value.trim();
        const loginUrl=BO_AUTH.loginUrl();
        const verifyUrl=loginUrl.replace(/\/login$/, '/mfa/verify');
        if(verifying&&verifyUrl===loginUrl)throw new Error('Invalid verification endpoint');
        const res = await fetch(verifying?verifyUrl:loginUrl, {
          method:'POST',cache:'no-store',
          headers:verifying?{'Content-Type':'application/json','Authorization':'','X-Admin-Audit-Context':''}:{'Content-Type':'application/json'},
          body:JSON.stringify(verifying?{ticket:mfa.ticket,code:document.getElementById('mainMfaCode').value}:{username:account,password:passwordField.value})
        });
        const json = await res.json().catch(() => ({}));
        if(res.ok&&!verifying&&json.status==='mfa_required'){renderMfa(json,account);return;}
        if(!res.ok||json.status!=='success'||typeof json.token!=='string'||!json.token)throw new Error(json.message||'Login failed');
        if(verifying)resetMfa();
        // Validate the authenticated account against the portal BEFORE saving the
        // session or navigating. The page guard remains as a second line of defense,
        // but a wrong-portal login must behave like a failed login on this screen
        // instead of briefly entering the BO and then bouncing back to login.
        const loginUser = json.data || {};
        const host = String(window.location.hostname || '').toLowerCase();
        const roleType = String(loginUser.roleType || '').toUpperCase();
        const isMain = BO_AUTH.isMainPortalAccount(loginUser);
        const mainPortal = host === 'main.titanx7.com' || host === 'www.main.titanx7.com';
        const boPortal = host === 'bo.titanx7.com';
        if ((mainPortal && !isMain) || (boPortal && isMain)) {
          // Do not persist a token issued for an account that belongs to the other portal.
          try {
            localStorage.removeItem(BO_AUTH.tokenKey);
            localStorage.removeItem(BO_AUTH.userKey);
            sessionStorage.removeItem('bo_login_return_to');
          } catch(ignore) {}
          throw new Error('Invalid password');
        }

        BO_AUTH.save(json);
        try {
          const loginMarker = Date.now() + '-' + Math.random().toString(36).slice(2);
          sessionStorage.setItem('bo_operation_login_marker', loginMarker);
          localStorage.setItem('bo_operation_login_marker', loginMarker);
          sessionStorage.removeItem('bo_operation_login_played');
        } catch(ignore){}
        let user = json.data || {};
        try{
          const meRes = await fetch(BO_AUTH.adminMeUrl(), {headers: {...BO_AUTH.authHeader()}});
          const meJson = await meRes.json().catch(() => ({}));
          if(meRes.ok && meJson.status !== 'error' && meJson.data){
            user = meJson.data;
            BO_AUTH.saveUser(user);
          }
        }catch(ignore){}
        // Make the just-authenticated tenant brand authoritative before the landing page
        // starts loading. This prevents a previous BO session's active brand from being
        // observed by early page scripts during the first paint/refresh.
        try{
          const role=String(user.roleType||'').toUpperCase();
          const platform=!!(user.rootAdmin||user.masterAdmin||role==='ROOT'||role==='MASTER'||role==='MAIN');
          const brandId=Number(user.brandId||user.adminBrandId||0);
          if(!platform&&Number.isFinite(brandId)&&brandId>0){
            localStorage.setItem('bo_active_brand_id',String(brandId));
          }else if(platform){
            // A fresh platform-account login must never inherit another session's tenant.
            // Root/Master/Main can switch brand later from the authorized control page,
            // but the original TitanX account always starts on default brand 1.
            localStorage.setItem('bo_active_brand_id','1');
          }
          sessionStorage.removeItem('bo_brand_context_cache_v3');
          sessionStorage.removeItem('bo_online_users_cache');
          if(window.BO_BRAND&&BO_BRAND.invalidate)BO_BRAND.invalidate();
        }catch(ignore){}
        // If the user arrived at login from a protected BO URL, return to that
        // exact local page after successful authentication instead of always losing
        // the destination and jumping to the role's first menu. The destination page
        // still calls BO_AUTH.enforcePageAccess(), so ROOT-managed permissions remain
        // authoritative and an unassigned page will still be redirected safely.
        let destination='';
        try{
          destination=String(sessionStorage.getItem('bo_login_return_to')||'').trim();
          sessionStorage.removeItem('bo_login_return_to');
          if(!destination || /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(destination) || /(?:^|\/)login\.html(?:[?#]|$)/i.test(destination)) destination='';
        }catch(ignore){ destination=''; }
        window.location.replace(destination || BO_AUTH.landingPage(user));
      }catch(err){
        setStatus(err.message || 'Login failed', 'error');
      }finally{
        btn.disabled = false;
      }
    });
  }
})();
