(function(){
  'use strict';
  if(window.BO_NOTIFICATION_SOUNDS) return;
  const kinds=['deposit','withdraw','livechat'];
  const defaults={deposit:'original',withdraw:'original',livechat:'original'};
  const intervalDefaults={deposit:5,withdraw:5,livechat:8};
  function numeric(v){return v===null||v===undefined||String(v).trim()===''?NaN:Number(v);}
  function isRate(v){const n=numeric(v);return Number.isFinite(n)&&n>=0.5&&n<=2&&Math.abs(n*100-Math.round(n*100))<1e-8;}
  function isInterval(v){const n=numeric(v);return Number.isInteger(n)&&n>=1&&n<=3600;}
  function validInterval(v,k){return isInterval(v)?Number(v):intervalDefaults[k];}
  function validRate(v){return isRate(v)?Number(v):1;}
  const builtins={original:'assets/audio/livechat_sound.mp3',wallet:'assets/audio/notify-withdraw.wav',member:'assets/audio/notify-livechat.wav',chime:'assets/audio/notify-deposit.wav'};
  const signal='bo_notification_sound_revision_v2';
  const MAX=2*1024*1024, LIMIT=12;
  let current=null, loaded=false, data={files:[],prefs:{...defaults},revision:0}, urls=new Map(), generation=0, pending=null, preview=null;
  function scope(){
    try{
      const a=window.BO_AUTH,u=a?.user?.();
      if(!a?.token?.()||!Number(u?.id||u?.adminId))return null;
      const tenant=Number(u.brandId||u.adminBrandId||0);
      const brand=window.BO_BRAND?.isMaster?.()?Number(window.BO_BRAND.activeId()):tenant;
      return Number.isSafeInteger(brand)&&brand>0?String(u.id||u.adminId)+':'+brand:null;
    }catch(e){return null;}
  }
  function open(){return new Promise((resolve,reject)=>{const r=indexedDB.open('bo_notification_audio_v2',1);r.onupgradeneeded=()=>r.result.createObjectStore('scopes');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('Audio storage blocked. Close other BO tabs.'));});}
  async function access(key,value,expected){const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('scopes',value===undefined?'readonly':'readwrite');const store=tx.objectStore('scopes');let result,conflict=false;const r=store.get(key);r.onsuccess=()=>{result=r.result;if(value!==undefined){if(Number(result?.revision||0)!==expected){conflict=true;tx.abort();return;}store.put({...value,revision:expected+1},key);}};tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(conflict?new Error('Settings changed in another tab. Reload and try again.'):tx.error||new Error('Audio storage failed.'));});}finally{db.close();}}
  function notify(){document.dispatchEvent(new CustomEvent('bo:notification-sounds-changed'));}
  function stopPreview(){if(preview){preview.pause();preview=null;}}
  function install(value){
    stopPreview();for(const url of urls.values())URL.revokeObjectURL(url);urls.clear();
    const files=Array.isArray(value?.files)?value.files.filter(f=>typeof f.id==='string'&&f.blob instanceof Blob).slice(0,LIMIT):[];
    const prefs={...defaults};for(const f of files)urls.set(f.id,URL.createObjectURL(f.blob));
    for(const k of kinds){const v=value?.prefs?.[k];if(v==='silent'||Object.hasOwn(builtins,v)||urls.has(v))prefs[k]=v;}
    data={files,prefs,rates:Object.fromEntries(kinds.map(k=>[k,validRate(value?.rates?.[k])])),intervals:Object.fromEntries(kinds.map(k=>[k,validInterval(value?.intervals?.[k],k)])),revision:Number(value?.revision||0)};loaded=true;notify();
  }
  function refresh(force=false){
    const key=scope();if(!force&&key===current&&(loaded||pending))return pending||Promise.resolve();
    current=key;loaded=false;const gen=++generation;stopPreview();for(const url of urls.values())URL.revokeObjectURL(url);urls.clear();notify();
    pending=(async()=>{try{const v=key?await access(key):null;if(gen===generation&&scope()===key)install(v);}catch(e){if(gen===generation){loaded=false;notify();}throw e;}finally{if(gen===generation)pending=null;}})();
    pending.catch(()=>{});return pending;
  }
  function source(kind){if(scope()!==current){refresh().catch(()=>{});return null;}if(!current||!loaded)return null;const v=data.prefs[kind];return builtins[v]||urls.get(v)||null;}
  function rate(kind){return scope()===current&&loaded?validRate(data.rates?.[kind]):1;}
  function interval(kind){return scope()===current&&loaded?validInterval(data.intervals?.[kind],kind):intervalDefaults[kind];}
  function repeatMs(kind){return interval(kind)*1000;}
  // One timestamp per admin, merchant and channel, shared by all BO tabs.
  function claim(kind){
    const key=scope();if(!key||key!==current||!loaded||!kinds.includes(kind))return null;
    const storageKey='bo_notification_play_v3:'+key+':'+kind, now=Date.now();
    const token={key:storageKey,time:now,id:String(now)+':'+Math.random()};
    try{
      const prev=JSON.parse(localStorage.getItem(storageKey)||'null');
      if(prev&&now>=prev.time&&now-prev.time<repeatMs(kind))return null;
      localStorage.setItem(storageKey,JSON.stringify(token));
      if(JSON.parse(localStorage.getItem(storageKey)||'null')?.id!==token.id)return null;
    }catch(e){return null;}
    return token;
  }
  function release(token){
    if(!token)return;
    try{if(JSON.parse(localStorage.getItem(token.key)||'null')?.id===token.id)localStorage.removeItem(token.key);}catch(e){}
  }
  function reset(kind){
    const key=scope();if(!key||key!==current||!kinds.includes(kind))return;
    try{localStorage.removeItem('bo_notification_play_v3:'+key+':'+kind);}catch(e){}
  }
  function choices(){return [{id:'original',name:'Original notification'},{id:'wallet',name:'Withdrawal — low tone'},{id:'member',name:'Live Chat — double beep'},{id:'chime',name:'Deposit — rising chime'},{id:'silent',name:'Silent (no audio)'},...data.files.map(f=>({id:f.id,name:f.name}))];}
  function validate(file){return new Promise(async(resolve,reject)=>{
    try{
      if(!file||file.size<12||file.size>MAX||! /\.(mp3|wav)$/i.test(file.name))throw new Error('Choose an MP3 or WAV file up to 2 MB.');
      const b=new Uint8Array(await file.slice(0,12).arrayBuffer());const wav=String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WAVE';const mp3=String.fromCharCode(...b.slice(0,3))==='ID3'||(b[0]===255&&(b[1]&224)===224);
      if(/\.wav$/i.test(file.name)?!wav:!mp3)throw new Error('File content does not match the selected audio format.');
      const blob=new Blob([file],{type:wav?'audio/wav':'audio/mpeg'}),url=URL.createObjectURL(blob),a=new Audio();let done=false;
      const finish=err=>{if(done)return;done=true;clearTimeout(timer);a.removeAttribute('src');a.load();URL.revokeObjectURL(url);err?reject(err):resolve(blob);};
      const timer=setTimeout(()=>finish(new Error('Unable to decode audio.')),8000);
      a.preload='metadata';a.onloadedmetadata=()=>finish(Number.isFinite(a.duration)&&a.duration>0&&a.duration<=30?null:new Error('Audio duration must be 30 seconds or less.'));a.onerror=()=>finish(new Error('Unsupported or damaged audio file.'));a.src=url;
    }catch(e){reject(e);}
  });}
  async function save(value,key,revision=data.revision){if(!key||scope()!==key||current!==key||!loaded)throw new Error('Admin or merchant changed; reload settings.');if(data.revision!==revision)throw new Error('Settings changed in another tab. Reload and try again.');await access(key,value,revision);try{localStorage.setItem(signal,String(Date.now())+Math.random());}catch(e){}if(scope()===key)await refresh(true);}
  function mount(){
    const root=document.getElementById('boNotificationSoundSettings');if(!root||root.dataset.bound)return;root.dataset.bound='1';
    const status=root.querySelector('[data-sound-status]'), fields=root.querySelector('[data-sound-fields]'), library=root.querySelector('[data-sound-library]'), upload=root.querySelector('input[type=file]');let key=null,busy=false;
    const say=s=>status.textContent=s;
    function render(){if(!root.isConnected||busy)return;stopPreview();key=current;fields.replaceChildren();library.replaceChildren();root.querySelectorAll('button,input').forEach(el=>el.disabled=!loaded||!current);if(!loaded||!current){say('Sound settings unavailable. Reload or enable browser storage.');return;}
      for(const k of kinds){const row=document.createElement('div');row.className='admin-field mb-3';const label=document.createElement('label');label.textContent={deposit:'Deposit',withdraw:'Withdrawal',livechat:'Live Chat'}[k];label.htmlFor='bo-sound-'+k;const select=document.createElement('select');select.id=label.htmlFor;select.name=k;select.className='form-select';for(const c of choices()){const o=document.createElement('option');o.value=c.id;o.textContent=c.name;select.append(o);}select.value=data.prefs[k];const numberField=(name,caption,min,max,step,value)=>{const wrapper=document.createElement('div');wrapper.className='acs-sound-number';const l=document.createElement('label');l.textContent=caption;l.htmlFor='bo-sound-'+name+'-'+k;const input=document.createElement('input');input.id=l.htmlFor;input.name=name+'-'+k;input.type='number';input.className='form-control';input.min=String(min);input.max=String(max);input.step=String(step);input.required=true;input.value=String(value);wrapper.append(l,input);return wrapper;};const speed=numberField('rate','Speed (×)',0.5,2,0.01,rate(k));const timing=numberField('interval','Repeat (sec)',1,3600,1,interval(k));const button=document.createElement('button');button.type='button';button.className='clean-btn mt-2';button.dataset.preview=k;button.textContent='Preview';row.append(label,select,speed,timing,button);fields.append(row);}
      for(const f of data.files){const row=document.createElement('div');row.className='d-flex align-items-center gap-2 mb-2';const name=document.createElement('span');name.textContent=f.name;name.style.overflowWrap='anywhere';const del=document.createElement('button');del.type='button';del.className='clean-btn';del.dataset.remove=f.id;del.textContent='Remove';row.append(name,del);library.append(row);}
      say('Admin / Merchant '+key+' · '+data.files.length+'/'+LIMIT+' custom sounds.');
    }
    function draft(){const p={...data.prefs};for(const k of kinds){const el=fields.querySelector('[name='+k+']');if(el)p[k]=el.value;}return p;}
    function draftNumbers(name,validator){const result={};for(const k of kinds){const el=fields.querySelector('[name='+name+'-'+k+']');if(!el||!validator(el.value)){el?.reportValidity();throw new Error(name==='rate'?'Speed must be 0.50–2.00 (up to two decimals).':'Repeat interval must be a whole number of seconds (1–3600).');}result[k]=Number(el.value);}return result;}
    function settings(){return {prefs:draft(),rates:draftNumbers('rate',isRate),intervals:draftNumbers('interval',isInterval)};}
    function checkedSettings(){try{return settings();}catch(e){say(e.message);return null;}}
    async function run(fn){if(busy)return false;busy=true;root.querySelectorAll('button,input,select').forEach(e=>e.disabled=true);try{await fn();busy=false;render();say('Saved on this browser.');return true;}catch(e){busy=false;if(e.message?.includes('another tab'))await refresh(true).catch(()=>{});render();say(e.message||'Unable to save.');return false;}}
    root.saveSoundSettings=()=>{const draft=checkedSettings();return draft?run(()=>save({files:data.files,...draft},key)):Promise.resolve(false);};
    root.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||busy||key!==scope())return;
      if(b.dataset.preview){const k=b.dataset.preview,field=fields.querySelector('[name=rate-'+k+']');if(!field||!isRate(field.value)){field?.reportValidity();say('Speed must be 0.50–2.00 (up to two decimals).');return;}stopPreview();const v=draft()[k],s=builtins[v]||urls.get(v);if(!s){say('Silent — no sound.');return;}const a=preview=new Audio(s);a.playbackRate=Number(field.value);a.play().then(()=>say('Playing preview.')).catch(()=>say('Browser blocked playback or audio is unavailable.'));}
      if(b.hasAttribute('data-sound-save'))root.saveSoundSettings();
      if(b.hasAttribute('data-sound-upload')){const draft=checkedSettings();if(!draft)return;const file=upload.files[0],target=key,revision=data.revision;run(async()=>{if(data.files.length>=LIMIT)throw new Error('Remove a sound before uploading another.');const blob=await validate(file);if(scope()!==target||current!==target)throw new Error('Merchant changed.');const id='custom-'+crypto.randomUUID();await save({files:[...data.files,{id,name:file.name.slice(0,120),blob}],...draft},target,revision);upload.value='';});}
      if(b.dataset.remove){const draft=checkedSettings();if(!draft)return;const id=b.dataset.remove;for(const k of kinds)if(draft.prefs[k]===id)draft.prefs[k]='original';run(()=>save({files:data.files.filter(f=>f.id!==id),...draft},key));}
    });
    document.addEventListener('bo:notification-sounds-changed',render);document.addEventListener('bo:spa:before',function cleanup(){stopPreview();document.removeEventListener('bo:notification-sounds-changed',render);document.removeEventListener('bo:spa:before',cleanup);},{once:true});
    render();refresh().catch(e=>say(e.message));
  }
  window.BO_NOTIFICATION_SOUNDS={source,rate,interval,repeatMs,claim,release,reset,refresh,scope};
  document.addEventListener('DOMContentLoaded',()=>{refresh().catch(()=>{});mount();});document.addEventListener('bo:spa:content-mounted',mount);
  window.addEventListener('storage',e=>{if(e.key===signal||e.key===null||/^(bo_active_brand_id|bo_admin_user|bo_admin_token|admin_token)$/.test(e.key||''))refresh(true).catch(()=>{});});
  window.addEventListener('bo:brand-context',()=>refresh().catch(()=>{}));
  refresh().catch(()=>{});mount();
})();
