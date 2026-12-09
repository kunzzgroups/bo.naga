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
  let mfaBack = null;
  const usernameField = document.getElementById('adminUsername');
  const passwordField = document.getElementById('adminPassword');
  const buttonLabel = btn && btn.querySelector('span');
  const originalLabel = buttonLabel && buttonLabel.textContent;
  function resetMfa(){
    mfa = null;
    if(mfaPanel) {mfaPanel.remove();mfaPanel=null;}
    if(mfaBack) {mfaBack.remove();mfaBack=null;}
    for(const input of [usernameField,passwordField]) {
      input.disabled=false;input.closest('.auth-field').hidden=false;
    }
    passwordField.value='';
    if(buttonLabel)buttonLabel.textContent=originalLabel;
  }
  // Small DOM helpers for the verification step: every node is built with textContent,
  // never innerHTML, because the setup key and account come from the server / the user.
  const SVG_NS='http://www.w3.org/2000/svg';
  function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
  function icon(cls,paths){
    const svg=document.createElementNS(SVG_NS,'svg');
    svg.setAttribute('class',cls);svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');
    svg.setAttribute('stroke-width','1.8');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');
    paths.forEach(function(d){const p=document.createElementNS(SVG_NS,'path');p.setAttribute('d',d);svg.appendChild(p);});
    return svg;
  }
  const SHIELD=['M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z','m8.8 12 2.2 2.2 4.4-4.4'];
  function renderMfa(json,account){
    if(typeof json.ticket!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(json.ticket))throw new Error('Invalid verification response');
    if(json.enrollment&&(typeof json.setupKey!=='string'||!/^[A-Z2-7]{32}$/.test(json.setupKey)))throw new Error('Invalid enrollment response');
    mfa={ticket:json.ticket};
    for(const input of [usernameField,passwordField]) {
      input.disabled=true;input.closest('.auth-field').hidden=true;
    }
    passwordField.value='';
    mfaPanel=el('div','auth-field auth-mfa');

    const head=el('div','auth-mfa-head');
    const badge=el('span','auth-mfa-badge');badge.appendChild(icon('auth-mfa-badge-icon',SHIELD));head.appendChild(badge);
    const copy=el('div','auth-mfa-copy');
    copy.appendChild(el('p','auth-mfa-title',json.enrollment?'Set up Google Authenticator':'Google Authenticator'));
    copy.appendChild(el('p','auth-mfa-help',json.enrollment
      ?'Scan this QR code in Google Authenticator, or enter the setup key manually.'
      :'Enter the 6-digit code from Google Authenticator.'));
    head.appendChild(copy);mfaPanel.appendChild(head);

    if(json.enrollment){
      const setup=el('div','auth-mfa-setup');
      const frame=el('div','auth-mfa-qr');
      const canvas=document.createElement('canvas');frame.appendChild(canvas);setup.appendChild(frame);
      const uri='otpauth://totp/'+encodeURIComponent('TitanX7 Main:'+account)+'?secret='+encodeURIComponent(json.setupKey)+'&issuer='+encodeURIComponent('TitanX7 Main')+'&algorithm=SHA1&digits=6&period=30';
      if(window.NagaQRCode&&typeof window.NagaQRCode.toCanvas==='function')window.NagaQRCode.toCanvas(canvas,uri,{width:168,margin:1},function(err){if(err)frame.hidden=true;});
      else frame.hidden=true;

      const keyBox=el('div','auth-mfa-key');
      keyBox.appendChild(el('span','auth-mfa-key-label','Setup key'));
      const keyRow=el('div','auth-mfa-key-row');
      // Groups of four are what authenticator apps show; the copy button copies the raw key.
      // Two even rows of four groups, so the 32-character key never breaks mid-way.
      const keyText=el('code','auth-mfa-key-value');
      [json.setupKey.slice(0,16),json.setupKey.slice(16)].forEach(function(half){keyText.appendChild(el('span',null,half.replace(/(.{4})(?=.)/g,'$1 ')));});
      keyRow.appendChild(keyText);
      const copyBtn=el('button','auth-mfa-copy-btn');copyBtn.type='button';
      copyBtn.setAttribute('aria-label','Copy setup key');
      copyBtn.appendChild(icon('auth-mfa-copy-icon',['M9 9h10v10H9z','M5 15V5h10']));
      const copyLabel=el('span',null,'Copy');copyBtn.appendChild(copyLabel);
      copyBtn.addEventListener('click',function(){
        const done=function(){copyLabel.textContent='Copied';copyBtn.classList.add('is-copied');setTimeout(function(){copyLabel.textContent='Copy';copyBtn.classList.remove('is-copied');},1600);};
        if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(json.setupKey).then(done,function(){});
      });
      keyRow.appendChild(copyBtn);keyBox.appendChild(keyRow);setup.appendChild(keyBox);
      mfaPanel.appendChild(setup);
    }

    const label=el('label',null,'Authentication Code');label.htmlFor='mainMfaCode';mfaPanel.appendChild(label);
    const wrap=el('div','auth-input-wrap');
    wrap.appendChild(icon('auth-input-icon',['M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z','M8 10V7a4 4 0 0 1 8 0v3','M12 14v3']));
    const code=document.createElement('input');code.id='mainMfaCode';code.className='form-control auth-mfa-code';code.type='text';code.inputMode='numeric';code.autocomplete='one-time-code';code.maxLength=6;code.pattern='[0-9]{6}';code.required=true;code.placeholder='6-digit code';
    code.addEventListener('input',()=>{code.value=code.value.replace(/[^0-9]/g,'').slice(0,6);});wrap.appendChild(code);mfaPanel.appendChild(wrap);
    form.insertBefore(mfaPanel,status);

    // Back sits under the primary action as a quiet text link, not between the field and the CTA.
    mfaBack=el('button','auth-mfa-back');mfaBack.type='button';
    mfaBack.appendChild(icon('auth-mfa-back-icon',['M19 12H5','m11 6-6 6 6 6']));
    mfaBack.appendChild(el('span',null,'Back to sign in'));
    mfaBack.addEventListener('click',()=>{resetMfa();setStatus('','');});
    btn.insertAdjacentElement('afterend',mfaBack);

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
