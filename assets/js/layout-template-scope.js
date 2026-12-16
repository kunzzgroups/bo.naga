/* Layout editor catalog: template identity is not a tenant id or a storage key. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.NAGA_LAYOUT_SCOPE=api;})(typeof window==='object'?window:globalThis,function(){
 'use strict';
 const legacy={
  home:['All legacy HTML pages','Global CSS; not React'],
  'frontend-header':['All legacy pages','Shared top header (.top-header)'],
  'frontend-sidebar':['All legacy pages','Side menu (#mobileSideMenu)'],
  'frontend-announcements':['All legacy pages with the shared shell','Notification bell / announcement dialog'],
  'home-check-in':['/index.html','Home: independently select desktop/mobile location, floating button, popup or hidden'],
  'promotion-check-in':['/bonus.html','Promotion page above promotion list; optional saved layout'],
  'home-referral-panel':['/index.html','Home left referral card'],
  'home-before-referral':['/index.html','Home left column above referral / live transactions'],
  'home-before-social-media':['/index.html','Before social links in home referral card'],
  'home-after-social-media':['/index.html','Home left column after referral / social links'],
  'home-after-account-status':['/index.html','Home account status area'],
  'home-header':['Legacy pages with home-header slot','Header / partnership content'],
  'home-mobile-before-category':['/index.html','Mobile home above game categories'],
  'home-right-balance':['/index.html','Right wallet / deposit / withdrawal'],
  'topup-reward-preview':['/index.html','Top-up Reward preview (subject to display settings)'],
  'live-transaction':['/index.html','Desktop left / mobile above categories'],
  'login-page':['/login.html','Login form'],
  'register-page':['/register.html','Registration form']
 };
 const react={
  't1-react-global':['/api/t1/react-style','React CSS API (consumer must support this endpoint)'],
  'react-ranking-content':['/api/public/page-customize/react-ranking-content','React ranking introduction / terms API'],
  't31-react-settings':['/','T31 content, images, visibility and links (Brand ID 28 only)']
 };
 const numbers=[...Array.from({length:26},(_,i)=>i+1),31];
 const templates=numbers.map(n=>({id:'t'+n,label:'Template '+n+' (T'+n+')',kind:n<=20?'legacy':n===31?'t31':'react',reference:'https://'+(n===1?'titanx7.com':'t'+n+'.titanx7.com')+(n<=20?'/index.html':'/')}));
 templates.push({id:'t1-react',label:'T1 React (separate keys)',kind:'react',reference:''},{id:'legacy-custom',label:'Other legacy merchant',kind:'legacy',reference:''},{id:'unverified',label:'Unverified deployment / custom path',kind:'unknown',reference:''});
 const byId=id=>templates.find(t=>t.id===id);
 function host(raw){try{const s=String(raw||'').trim();const u=new URL(s.includes('://')?s:'https://'+s);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.hostname.toLowerCase().replace(/^www\./,''):'';}catch(_){return '';}}
 function templateIds(b){
  const code=String(b.code||'').trim().toLowerCase();const domain=host(b.primaryDomain);const path=String(b.frontendRoot||'').replace(/\/+$/,'');
  const codeId=/^t(?:[1-9]|1[0-9]|2[0-6]|31)$/.test(code)?code:'';
  const domainId=domain==='titanx7.com'?'t1':(domain.match(/^(t(?:[2-9]|1[0-9]|2[0-6]|31))\.titanx7\.com$/)||[])[1];
  // Domain changes retain the merchant code. A conflicting known template is not silently resolved.
  if(codeId&&domainId&&codeId!==domainId)return ['unverified'];
  const id=codeId||domainId;
  if(id==='t31')return Number(b.id)===28?['t31']:['unverified'];
  if(id&&byId(id)?.kind==='react')return [id];
  if(id==='t1')return ['t1','t1-react']; // separate API keys, never copies legacy CSS into React
  if(id)return [id];
  if(path==='/var/www/titanxgaming')return ['legacy-custom'];
  return ['unverified'];
 }
 function normalizeBrands(rows){const seen=new Set();return (Array.isArray(rows)?rows:[]).filter(b=>{const id=Number(b?.id);if(!Number.isSafeInteger(id)||id<=0||seen.has(id))return false;seen.add(id);return true;}).map(b=>({...b,id:String(b.id),templateIds:templateIds(b)}));}
 // The server context supplies the authorized brands and assigned merchant. MASTER is
 // not a selector role: the merchant screen must not inherit a prior root selection.
 function editorScope(context,user,mainPage){
  const role=String(user?.roleType||'').toUpperCase();
  const root=role==='ROOT'||user?.rootAdmin===true||user?.rootAdmin===1;
  const selectable=context?.master===true&&(root||role==='MAIN');
  if(mainPage&&!selectable)throw new Error('MAIN / ROOT layout permission required.');
  const brands=normalizeBrands(context?.brands);
  if(selectable){
   if(!brands.length)throw new Error('No authorized merchant.');
   const brand=mainPage?null:brands.find(b=>b.id===String(context.activeBrandId||''))||null;
   return {selectable,brands,brand,template:brand?.templateIds[0]||''};
  }
  // Do not use local storage or a platform active brand to guess a merchant assignment.
  const assigned=String(context?.adminBrandId||'');
  const brand=brands.find(b=>b.id===assigned);
  if(!brand)throw new Error('No assigned merchant. Contact MAIN / ROOT to verify your brand assignment.');
  return {selectable:false,brands:[brand],brand,template:brand.templateIds[0]||''};
 }
 function matchingBrands(rows,id){return rows.filter(b=>b.templateIds.includes(id));}
 function keys(id){const kind=byId(id)?.kind;return kind==='legacy'?Object.keys(legacy):kind==='react'?['t1-react-global','react-ranking-content']:kind==='t31'?['t31-react-settings','react-ranking-content']:[];}
 function placement(id,key){return keys(id).includes(key)?(legacy[key]||react[key]):null;}
 function canEdit(b,id,key){return !!b&&Number(b.status)===1&&b.templateIds.includes(id)&&keys(id).includes(key)&&(key!=='t31-react-settings'||b.id==='28');}
 function publicPage(b,id,key){const p=placement(id,key),h=host(b?.primaryDomain);if(!p||!h)return '';return 'https://'+h+(p[0].startsWith('/')&&!p[0].startsWith('/api/')?p[0]:(byId(id)?.kind==='legacy'?'/index.html':'/'));}
 return Object.freeze({templates,byId,normalizeBrands,editorScope,matchingBrands,keys,placement,canEdit,publicPage});
});
