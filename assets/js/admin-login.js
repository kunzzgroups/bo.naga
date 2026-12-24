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
  // Six one-digit boxes (3 + 3) feeding one hidden #mainMfaCode, which the submit handler reads.
  // Typing moves forward, Backspace moves back, and pasting a whole code fills every box.
  function codeBoxes(hidden){
    const row=el('div','auth-mfa-otp');row.setAttribute('role','group');row.setAttribute('aria-label','Authentication Code');
    const boxes=[];
    function sync(){hidden.value=boxes.map(b=>b.value).join('');}
    function fill(from,digits){
      let i=from;
      for(const d of digits){if(i>=boxes.length)break;boxes[i].value=d;i++;}
      sync();boxes[Math.min(i,boxes.length-1)].focus();
    }
    for(let i=0;i<6;i++){
      if(i===3)row.appendChild(el('span','auth-mfa-otp-sep'));
      const box=document.createElement('input');
      box.className='auth-mfa-digit';box.type='text';box.inputMode='numeric';box.maxLength=1;
      box.autocomplete=i===0?'one-time-code':'off';box.setAttribute('aria-label','Digit '+(i+1));
      if(i===0)box.id='mainMfaDigit1';
      box.addEventListener('input',function(){
        const digits=box.value.replace(/[^0-9]/g,'');
        if(digits.length>1){box.value='';fill(i,digits);return;}
        box.value=digits;sync();
        if(digits&&boxes[i+1])boxes[i+1].focus();
      });
      box.addEventListener('keydown',function(e){
        if(e.key==='Backspace'&&!box.value&&boxes[i-1]){boxes[i-1].value='';sync();boxes[i-1].focus();e.preventDefault();}
        else if(e.key==='ArrowLeft'&&boxes[i-1]){boxes[i-1].focus();e.preventDefault();}
        else if(e.key==='ArrowRight'&&boxes[i+1]){boxes[i+1].focus();e.preventDefault();}
      });
      box.addEventListener('paste',function(e){
        const text=((e.clipboardData||window.clipboardData)?.getData('text')||'').replace(/[^0-9]/g,'');
        if(!text)return;e.preventDefault();fill(i,text);
      });
      box.addEventListener('focus',function(){box.select();});
      boxes.push(box);row.appendChild(box);
    }
    return {row,first:boxes[0]};
  }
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
      ?'Add this account to the app, then enter the code it shows.'
      :'Enter the 6-digit code from Google Authenticator.'));
    head.appendChild(copy);mfaPanel.appendChild(head);

    if(json.enrollment){
      // Two ways to add the account, one shown at a time: Scan QR code (default) | Enter key.
      const seg=el('div','auth-mfa-seg');seg.setAttribute('role','tablist');
      const panes={};const tabs={};
      function show(name){
        Object.keys(tabs).forEach(function(k){
          const on=k===name;tabs[k].classList.toggle('is-active',on);tabs[k].setAttribute('aria-selected',on?'true':'false');
          panes[k].hidden=!on;
        });
      }
      [['scan','Scan QR code'],['key','Enter key']].forEach(function(pair){
        const tab=el('button','auth-mfa-tab',pair[1]);tab.type='button';tab.setAttribute('role','tab');
        tab.addEventListener('click',function(){show(pair[0]);});
        tabs[pair[0]]=tab;seg.appendChild(tab);
      });
      mfaPanel.appendChild(seg);

      const scan=el('div','auth-mfa-pane');scan.setAttribute('role','tabpanel');
      const frame=el('div','auth-mfa-qr');
      const canvas=document.createElement('canvas');frame.appendChild(canvas);scan.appendChild(frame);
      const uri='otpauth://totp/'+encodeURIComponent('TitanX7 Main:'+account)+'?secret='+encodeURIComponent(json.setupKey)+'&issuer='+encodeURIComponent('TitanX7 Main')+'&algorithm=SHA1&digits=6&period=30';
      let qrOk=!!(window.NagaQRCode&&typeof window.NagaQRCode.toCanvas==='function');
      if(qrOk)window.NagaQRCode.toCanvas(canvas,uri,{width:172,margin:1},function(err){if(err){frame.hidden=true;show('key');}});
      else frame.hidden=true;
      panes.scan=scan;mfaPanel.appendChild(scan);

      const keyPane=el('div','auth-mfa-pane auth-mfa-pane-key');keyPane.setAttribute('role','tabpanel');
      const steps=el('ol','auth-mfa-steps');
      steps.appendChild(el('li',null,'In the app, tap + and choose "Enter a setup key".'));
      steps.appendChild(el('li',null,'Account: TitanX7 Main · Type: Time based'));
      keyPane.appendChild(steps);
      // Two even rows of four groups, so the 32-character key never breaks mid-way.
      const keyText=el('code','auth-mfa-key-value');
      [json.setupKey.slice(0,16),json.setupKey.slice(16)].forEach(function(half){keyText.appendChild(el('span',null,half.replace(/(.{4})(?=.)/g,'$1 ')));});
      keyPane.appendChild(keyText);
      const copyBtn=el('button','auth-mfa-copy-btn');copyBtn.type='button';
      copyBtn.appendChild(icon('auth-mfa-copy-icon',['M9 9h10v10H9z','M5 15V5h10']));
      const copyLabel=el('span',null,'Copy key');copyBtn.appendChild(copyLabel);
      copyBtn.addEventListener('click',function(){
        const done=function(){copyLabel.textContent='Copied';copyBtn.classList.add('is-copied');setTimeout(function(){copyLabel.textContent='Copy key';copyBtn.classList.remove('is-copied');},1600);};
        if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(json.setupKey).then(done,function(){});
      });
      keyPane.appendChild(copyBtn);
      panes.key=keyPane;mfaPanel.appendChild(keyPane);
      show(qrOk?'scan':'key');
    }

    const label=el('label','auth-mfa-label','Authentication Code');label.htmlFor='mainMfaDigit1';mfaPanel.appendChild(label);
    const code=document.createElement('input');code.type='hidden';code.id='mainMfaCode';mfaPanel.appendChild(code);
    const boxes=codeBoxes(code);mfaPanel.appendChild(boxes.row);
    form.insertBefore(mfaPanel,status);

    // Back sits under the primary action as a quiet text link, not between the field and the CTA.
    mfaBack=el('button','auth-mfa-back');mfaBack.type='button';
    mfaBack.appendChild(icon('auth-mfa-back-icon',['M19 12H5','m11 6-6 6 6 6']));
    mfaBack.appendChild(el('span',null,'Back to sign in'));
    mfaBack.addEventListener('click',()=>{resetMfa();setStatus('','');});
    btn.insertAdjacentElement('afterend',mfaBack);

    if(buttonLabel)buttonLabel.textContent='Verify & Sign in';
    setStatus('','');boxes.first.focus();
  }

  if(form){
    form.addEventListener('submit', async function(e){
      e.preventDefault();
      if(btn.disabled)return;
      btn.disabled = true;
      setStatus('Logging in...', '');
      try{
        const verifying=!!mfa;
        const account=usernameField.value.trim();
        if(verifying&&!/^[0-9]{6}$/.test(document.getElementById('mainMfaCode').value))throw new Error('Please enter the 6-digit code.');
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
        const mainPortal = ['main.titanx7.com','www.main.titanx7.com','main.titanx7.site','www.main.titanx7.site'].includes(host);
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

        const previousToken=BO_AUTH.token();
        const meRes=await fetch(BO_AUTH.adminMeUrl(),{headers:{Authorization:'Bearer '+json.token},cache:'no-store'});
        const identity=await meRes.json().catch(()=>({}));
        const user=identity.data;
        if(!meRes.ok||identity.status!=='success'||!user?.id||Number(user.id)!==Number(loginUser.id)||
           Number(user.brandId||0)!==Number(loginUser.brandId||0)||BO_AUTH.isMainPortalAccount(user)!==isMain)
          throw Error('Session verification failed. Check merchant and role assignment or retry sign-in.');
        if(previousToken!==BO_AUTH.token())throw Error('Account changed in another tab. Please refresh.');
        BO_AUTH.save({...json,data:user});
        try {
          const loginMarker = Date.now() + '-' + Math.random().toString(36).slice(2);
          sessionStorage.setItem('bo_operation_login_marker', loginMarker);
          localStorage.setItem('bo_operation_login_marker', loginMarker);
          sessionStorage.removeItem('bo_operation_login_played');
        } catch(ignore){}
        // Make the just-authenticated tenant brand authoritative before the landing page
        // starts loading. This prevents a previous BO session's active brand from being
        // observed by early page scripts during the first paint/refresh.
        try{
          const role=String(user.roleType||'').toUpperCase();
          const platform=!!(user.rootAdmin||user.masterAdmin||role==='ROOT'||role==='MASTER'||role==='MAIN');
          const brandId=Number(user.brandId||user.adminBrandId||0);
          if(Number.isFinite(brandId)&&brandId>0&&!(role==='ROOT'&&Number(user.id)===1)){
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
