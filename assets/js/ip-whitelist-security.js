(function(){
/* IP Whitelist Security - option E: protection bar + rule cards in one framed panel.
   API calls are unchanged (GET base, POST /entry, POST /entry/{id}/status, DELETE /entry/{id}, POST /setting).
   The status pills, search and the "is my IP covered" check run in the page: rules are a short list. */
const tr=s=>(window.MainI18n&&typeof window.MainI18n.translate==='function')?window.MainI18n.translate(s):s;
const base=API_CONFIG.BASE_URL+'/admin/security/ip-whitelist';let data={enabled:false,currentIp:'',entries:[]};
let filter='active';
const $=id=>document.getElementById(id);
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(url,opt){const r=await fetch(url,opt||{}),j=await r.json().catch(()=>({}));if(!r.ok||j.status==='error')throw new Error(j.message||'Request failed');return j;}
const alertBox=(m,t='info')=>window.BO_DIALOG?.alert?BO_DIALOG.alert(m,{type:t}):Promise.resolve();
const confirmBox=m=>window.BO_DIALOG?.confirm?BO_DIALOG.confirm(m,{type:'warning'}):Promise.resolve(false);
const dt=v=>window.BO_FORMAT?.dateTime?BO_FORMAT.dateTime(v):(v?String(v).replace('T',' ').slice(0,19):'-');

/* IPv4 exact / CIDR match; anything else (IPv6) compares exactly. */
function ip4(v){const p=String(v||'').trim().split('.');if(p.length!==4)return null;let n=0;for(const x of p){if(!/^\d{1,3}$/.test(x)||+x>255)return null;n=n*256+(+x);}return n;}
function covers(rule,ip){
  rule=String(rule||'').trim();ip=String(ip||'').trim();if(!rule||!ip)return false;
  if(rule===ip)return true;
  const m=rule.match(/^([\d.]+)\/(\d{1,2})$/);if(!m)return false;
  const net=ip4(m[1]),me=ip4(ip),bits=+m[2];if(net==null||me==null||bits>32)return false;
  if(bits===0)return true;const size=Math.pow(2,32-bits);
  return Math.floor(net/size)===Math.floor(me/size);
}
const isOn=x=>Number(x.status)===1;

function card(x){
  const on=isOn(x),cur=covers(x.ipRule,data.currentIp);
  return `<article class="ipwx-card${on?'':' is-off'}" data-ipw-card>
    <div class="ipwx-card-top"><span class="ipwx-rule">${esc(x.ipRule||'-')}</span>
      <span class="ipwx-card-actions">
        <button type="button" class="clean-btn ipwx-icon-btn" data-ipw-toggle="${esc(x.id)}" data-active="${on?0:1}" title="${on?'Disable':'Enable'}" aria-label="${on?'Disable':'Enable'}"><i class="bi ${on?'bi-pause':'bi-play'}"></i></button>
        <button type="button" class="clean-btn ipwx-icon-btn danger" data-ipw-delete="${esc(x.id)}" title="Delete" aria-label="Delete"><i class="bi bi-trash"></i></button>
      </span></div>
    <div class="ipwx-card-meta"><span class="ipw-status ${on?'on':'off'}"><i class="bi ${on?'bi-check-circle-fill':'bi-pause-circle'}"></i>${on?'Active':'Disabled'}</span>
      <b class="ipwx-label">${esc(x.label||'-')}</b>${cur?'<span class="ipw-current">CURRENT</span>':''}
      <span class="ipwx-updated"><span>Updated</span> ${esc(dt(x.updatedAt))}</span></div>
  </article>`;
}

function render(){
  const entries=Array.isArray(data.entries)?data.entries:[],active=entries.filter(isOn);
  $('ipwCurrentIp').textContent=data.currentIp||'-';
  $('ipwCount').textContent=active.length;
  const st=$('ipwState');st.textContent=data.enabled?'Enabled':'Disabled';st.classList.toggle('is-on',!!data.enabled);
  $('ipwStateHint').textContent=data.enabled?'Only whitelisted IPs can log in':'Anyone can reach BO login';
  $('ipwEnabled').checked=!!data.enabled;$('ipwSwitchText').textContent=data.enabled?'Enabled':'Disabled';
  const badge=$('ipwBadge');if(badge)badge.textContent=entries.length+' '+(entries.length===1?'rule':'rules');
  const match=$('ipwMatch');
  if(match){
    const ok=!!data.currentIp&&active.some(x=>covers(x.ipRule,data.currentIp));
    match.hidden=!data.currentIp;match.className='ipwx-match '+(ok?'is-ok':'is-warn');
    match.textContent=ok?'In whitelist':'Not in whitelist';
  }
  $('ipwCntActive').textContent=active.length;$('ipwCntOff').textContent=entries.length-active.length;$('ipwCntAll').textContent=entries.length;
  const q=String($('ipwSearch')?.value||'').trim().toLowerCase();
  const shown=entries.filter(x=>(filter==='all'||(filter==='active')===isOn(x))&&(!q||String(x.ipRule||'').toLowerCase().includes(q)||String(x.label||'').toLowerCase().includes(q)));
  const grid=$('ipwRows'),add=$('ipwAddCard');
  grid.innerHTML=shown.length?shown.map(card).join(''):`<div class="ipwx-empty">${entries.length?'No rules match this filter.':'No IP rules configured. Protection stays disabled until you enable it.'}</div>`;
  if(add)grid.appendChild(add);
}
function setControls(enabled){['ipwAdd','ipwAddCurrent','ipwEnabled','ipwRule','ipwLabel','ipwAddOpen'].forEach(id=>{const el=$(id);if(el)el.disabled=!enabled;});}
async function load(){setControls(false);try{const j=await api(base,{headers:BO_AUTH.authHeader()});data=j.data||{};render();setControls(true);}catch(e){$('ipwRows').innerHTML='<div class="ipwx-empty text-danger">'+esc(e.message)+'</div>';const add=$('ipwAddCard');if(add)$('ipwRows').appendChild(add);}}

function openAdd(ip,label){const f=$('ipwAddForm'),o=$('ipwAddOpen');if(!f)return;f.hidden=false;if(o)o.hidden=true;$('ipwAddCard').classList.add('is-open');if(ip!=null)$('ipwRule').value=ip;if(label!=null)$('ipwLabel').value=label;$('ipwRule').focus();}
function closeAdd(){const f=$('ipwAddForm'),o=$('ipwAddOpen');if(!f)return;f.hidden=true;if(o)o.hidden=false;$('ipwAddCard').classList.remove('is-open');$('ipwRule').value='';$('ipwLabel').value='';}

$('ipwAddOpen').onclick=()=>openAdd();
$('ipwAddCancel').onclick=closeAdd;
$('ipwAdd').onclick=async()=>{const ipRule=$('ipwRule').value.trim(),label=$('ipwLabel').value.trim();if(!ipRule)return alertBox('Please enter an IP address or CIDR rule.','warning');try{await api(base+'/entry',{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify({ipRule,label})});closeAdd();await load();}catch(e){await alertBox(e.message,'error');}};
$('ipwAddCurrent').onclick=()=>openAdd(data.currentIp||'','Current admin IP');
$('ipwRefresh').onclick=load;
$('ipwSearch').addEventListener('input',render);
$('ipwPills').addEventListener('click',e=>{const b=e.target.closest('[data-ipw-status]');if(!b)return;filter=b.dataset.ipwStatus;$('ipwPills').querySelectorAll('[data-ipw-status]').forEach(x=>{const on=x===b;x.classList.toggle('is-active',on);x.setAttribute('aria-pressed',on?'true':'false');});render();});
$('ipwEnabled').addEventListener('change',async e=>{const enabled=e.target.checked,ok=await confirmBox(enabled?'Enable BO IP whitelist now? Only active whitelisted IPs will be able to log in.':'Disable BO IP whitelist? BO login will be available from any IP.');if(!ok){e.target.checked=!enabled;return;}try{await api(base+'/setting',{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify({enabled})});await load();}catch(err){e.target.checked=!enabled;await alertBox(err.message,'error');}});
$('ipwRows').addEventListener('click',async e=>{const t=e.target.closest('[data-ipw-toggle]'),d=e.target.closest('[data-ipw-delete]');try{if(t){await api(base+'/entry/'+t.dataset.ipwToggle+'/status',{method:'POST',headers:{'Content-Type':'application/json',...BO_AUTH.authHeader()},body:JSON.stringify({active:t.dataset.active==='1'})});await load();}if(d){if(!(await confirmBox('Remove this IP whitelist rule?')))return;await api(base+'/entry/'+d.dataset.ipwDelete,{method:'DELETE',headers:BO_AUTH.authHeader()});await load();}}catch(err){await alertBox(err.message,'error');}});
// The authenticated API is the authority for whitelist permissions.
load();
})();
