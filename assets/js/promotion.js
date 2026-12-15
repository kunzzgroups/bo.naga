(function(){
  const i18nText=s=>(window.MainI18n&&typeof window.MainI18n.translate==='function')?window.MainI18n.translate(s):s;
  const isEditPage=document.body.classList.contains('promotion-edit-page');
  const form=document.getElementById('promoForm');
  const list=document.getElementById('promoList');
  if(!form && !list)return;
  const $=id=>document.getElementById(id);
  const box=$('promoStatusBox');
  const searchInput=$('promoSearchInput'), categoryFilter=$('promoCategoryFilter'), statusFilter=$('promoStatusFilter'), sortFilter=$('promoSortFilter');
  const showingText=$('promoShowingText');
  let rows=[];
  let promoPage=0;
  let lockedAutoSize=null;
  let categoryTitles=[];
  let selectedPromoImage=null;
  let detailHtmlMode=false;
  let vipLevels=[];
  let promoProviders=[];
  let promoGames=[];
  let promoLegacyAllowedTokens=[];
  let promotionGameConfigReady=Promise.resolve();

  function editPageUrl(id){
    // Use .html for Live Server (5500). Put id in the hash so serve cleanUrls
    // redirects (promotion-edit.html → /promotion-edit) do not drop the param.
    return id!=null && id!=='' ? ('promotion-edit.html#id='+encodeURIComponent(id)) : 'promotion-edit.html';
  }
  function syncEditChrome(title){
    if($('promoFormTitle')) $('promoFormTitle').textContent=title;
    document.title=title+' · Backoffice';
  }
  function queryEditId(){
    try{
      const fromQuery=new URLSearchParams(location.search).get('id');
      if(fromQuery) return fromQuery;
      const hash=String(location.hash||'').replace(/^#/, '');
      if(!hash) return null;
      if(/^id=/i.test(hash)) return decodeURIComponent(hash.slice(3));
      const params=new URLSearchParams(hash);
      if(params.get('id')) return params.get('id');
      if(/^\d+$/.test(hash)) return hash;
      return null;
    }catch(e){ return null; }
  }

  /* Show N: `-` = auto-fit rows into the list viewport — no page/list scroll. */
  function promoListScroll(){
    return $('promoListScroll')||document.querySelector('.promotion-tx-body')||list;
  }
  function isAutoPageSize(raw){
    const v=String(raw??'-').trim();
    return v===''||v==='-'||/^auto$/i.test(v);
  }
  function measureAutoPageSize(){
    const scroll=promoListScroll();
    if(!scroll) return 8;
    const avail=Math.max(0,Math.floor(scroll.clientHeight));
    const sample=scroll.querySelector('tbody tr.promotion-data-row')||scroll.querySelector('tbody tr');
    const rowH=sample?Math.max(48,Math.round(sample.getBoundingClientRect().height)):56;
    return Math.max(3,Math.min(200,Math.floor(avail/rowH)||8));
  }
  function autoFitPageSize(){
    if(lockedAutoSize!=null) return lockedAutoSize;
    lockedAutoSize=measureAutoPageSize();
    return lockedAutoSize;
  }
  function clearLockedAutoSize(){ lockedAutoSize=null; }
  function resolvePageSize(raw){
    const v=String(raw??$('promoPageSize')?.value??'-').trim();
    if(isAutoPageSize(v)) return autoFitPageSize();
    if(/^all$/i.test(v)) return 10000;
    const n=Number(v);
    return Number.isFinite(n)&&n>0?n:autoFitPageSize();
  }
  function syncAutofitMode(){
    const auto=isAutoPageSize($('promoPageSize')?.value);
    const card=document.querySelector('.manage-list-card.promotion-modern-page');
    const scroll=promoListScroll();
    if(card) card.toggleAttribute('data-bo-autofit', auto);
    if(scroll) scroll.toggleAttribute('data-bo-autofit', auto);
  }
  let autofitReloading=false;
  function shrinkAutofitIfOverflow(){
    if(autofitReloading) return;
    if(!isAutoPageSize($('promoPageSize')?.value)) return;
    const scroll=promoListScroll();
    if(!scroll) return;
    if(scroll.scrollHeight<=scroll.clientHeight+1) return;
    if(lockedAutoSize==null||lockedAutoSize<=3) return;
    lockedAutoSize=Math.max(3,lockedAutoSize-1);
    autofitReloading=true;
    promoPage=0;
    try{ render(); } finally { autofitReloading=false; }
  }

  function selectedVipTierCsv(){
    const el=$('promoClaimableVipTiers');
    if(!el)return '';
    return [...el.selectedOptions].map(o=>o.value).filter(Boolean).join(',');
  }
  function setSelectedVipTiers(csv){
    const el=$('promoClaimableVipTiers');
    if(!el)return;
    const values=new Set(String(csv||'').split(',').map(v=>v.trim()).filter(Boolean));
    [...el.options].forEach(o=>{o.selected=o.value?values.has(o.value):values.size===0;});
    syncPromoVipChips();
  }
  function syncPromoVipChips(){
    const el=$('promoClaimableVipTiers');
    const host=$('promoVipChips');
    if(!el||!host)return;
    const selected=new Set([...el.selectedOptions].map(o=>o.value));
    const allOn=selected.has('')||[...el.selectedOptions].every(o=>!o.value);
    host.querySelectorAll('.promo-vip-chip').forEach(btn=>{
      const v=btn.getAttribute('data-value')??'';
      const on=v===''?allOn&&![...el.options].some(o=>o.value&&o.selected):selected.has(v);
      btn.classList.toggle('is-on',on);
      btn.setAttribute('aria-pressed',on?'true':'false');
    });
  }
  function ensurePromoVipPicker(){
    const el=$('promoClaimableVipTiers');
    const host=$('promoVipChips');
    if(!el||!host||host.dataset.bound==='1')return;
    host.dataset.bound='1';
    host.addEventListener('click',function(e){
      const btn=e.target.closest('.promo-vip-chip');
      if(!btn||!host.contains(btn))return;
      const value=btn.getAttribute('data-value')??'';
      if(value===''){
        [...el.options].forEach(o=>{o.selected=!o.value;});
      }else{
        const opt=[...el.options].find(o=>o.value===value);
        if(!opt)return;
        opt.selected=!opt.selected;
        const any=[...el.options].some(o=>o.value&&o.selected);
        const allOpt=[...el.options].find(o=>!o.value);
        if(allOpt) allOpt.selected=!any;
      }
      syncPromoVipChips();
      el.dispatchEvent(new Event('change',{bubbles:true}));
    });
  }
  function renderPromotionVipOptions(selected){
    const el=$('promoClaimableVipTiers');
    const host=$('promoVipChips');
    if(!el)return;
    ensurePromoVipPicker();
    const ordered=[...vipLevels].filter(x=>Number(x.enabled??1)===1).sort((a,b)=>Number(a.sortOrder||0)-Number(b.sortOrder||0));
    el.innerHTML='<option value="">All VIP Levels</option>'+ordered.map(x=>`<option value="${esc(x.sortOrder)}">VIP ${esc(x.sortOrder)} - ${esc(x.name||x.levelKey||'')}</option>`).join('');
    if(host){
      host.innerHTML=
        '<button type="button" class="promo-vip-chip is-all" data-value="" aria-pressed="false"><span class="promo-vip-chip-check" aria-hidden="true"></span><span class="promo-vip-chip-text">All VIP Levels</span></button>'+
        ordered.map(x=>`<button type="button" class="promo-vip-chip" data-value="${esc(x.sortOrder)}" aria-pressed="false"><span class="promo-vip-chip-check" aria-hidden="true"></span><span class="promo-vip-chip-text"><b>VIP ${esc(x.sortOrder)}</b><small>${esc(x.name||x.levelKey||'')}</small></span></button>`).join('');
    }
    setSelectedVipTiers(selected);
  }
  async function loadPromotionVipLevels(){
    try{
      const r=await fetch(promoApi('VIP_LEVEL_LIST'),{headers:window.BO_AUTH?BO_AUTH.authHeader():{}});
      const j=await r.json();
      vipLevels=Array.isArray(j.data)?j.data:[];
    }catch(_){vipLevels=[];}
    renderPromotionVipOptions('');
  }

  function promoApi(k){ return API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS[k]; }
  function val(id){const el=$(id); const v=el?el.value:''; return v===''?null:v;}
  function num(id){const v=val(id);return v===null?null:Number(v);}
  function set(m,t){if(!box)return;box.textContent=m||'';box.className='upload-status '+(t||'');}
  function esc(v){return String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');}
  function money(v){return v==null||v===''?'-':Number(v).toFixed(2)}
  function syncPromoFileLabel(file){
    const pick=document.querySelector('#promoForm .promo-file-pick');
    const label=pick&&pick.querySelector('[data-promo-file-label]');
    if(!pick||!label) return;
    if(file&&file.name){
      label.textContent=file.name;
      pick.classList.add('has-file');
    }else{
      label.textContent='Choose image';
      pick.classList.remove('has-file');
    }
  }
  function showImagePreview(src){ const img=$('promoImagePreview'), cur=$('promoImageCurrent'); if(img&&src){img.src=src;img.hidden=false;} if(cur)cur.textContent=src?'Current/selected image preview':''; }
  function clearImagePreview(){ selectedPromoImage=null; const input=$('promoImage'); if(input) input.value=''; syncPromoFileLabel(null); const img=$('promoImagePreview'); if(img){img.src='';img.hidden=true;} const cur=$('promoImageCurrent'); if(cur)cur.textContent=''; }
  function categoryName(id){ const f=categoryTitles.find(x=>String(x.id)===String(id)); return f?f.name:''; }
  function firstDefined(obj, keys){
    for(const key of keys){
      const value=obj && obj[key];
      if(value!==undefined && value!==null && value!=='') return value;
    }
    return null;
  }
  function normalizePromotion(raw){
    const x=Object.assign({},raw||{});
    x.id=firstDefined(x,['id','promotionId','promotion_id']);
    x.bonusCategoryTitleId=firstDefined(x,['bonusCategoryTitleId','bonus_category_title_id','categoryTitleId']);
    x.bonusCategoryTitleName=firstDefined(x,['bonusCategoryTitleName','bonus_category_title_name','categoryTitleName']);
    x.desktopColumns=firstDefined(x,['desktopColumns','desktop_columns']);
    x.mobileColumns=firstDefined(x,['mobileColumns','mobile_columns']);
    x.desktopSpan=firstDefined(x,['desktopSpan','desktop_span']);
    x.mobileSpan=firstDefined(x,['mobileSpan','mobile_span']);
    x.singleLeft=firstDefined(x,['singleLeft','single_left']);
    return x;
  }
  function ensureCategoryOption(x){
    const sel=$('promoBonusCategoryTitleId');
    if(!sel)return;
    const id=x.bonusCategoryTitleId;
    if(id===null||id===undefined||id==='') return;
    const wanted=String(id);
    if(![...sel.options].some(o=>o.value===wanted)){
      const option=document.createElement('option');
      option.value=wanted;
      option.textContent=x.bonusCategoryTitleName || ('Category #'+wanted);
      sel.appendChild(option);
    }
    sel.value=wanted;
    notifySelect(sel);
  }
  async function loadCategoryTitles(){ try{ const j=await req(promoApi('BONUS_CATEGORY_TITLE_LIST')+'?page=1&size=300'); categoryTitles=Array.isArray(j.data)?j.data:[]; const options=categoryTitles.map(x=>`<option value="${esc(x.id)}">${esc(x.name||('Title #'+x.id))}</option>`).join(''); const sel=$('promoBonusCategoryTitleId'); if(sel) sel.innerHTML='<option value="">Select bonus category title</option>'+options; if(categoryFilter) categoryFilter.innerHTML='<option value="">All Categories</option>'+options; }catch(e){ console.warn('Load bonus category title failed',e); } }

  function promoGameProviderCode(item){
    return String(item?.code ?? item?.providerCode ?? item?.provider_code ?? '').trim().toUpperCase();
  }
  function promoGameProviderName(item){
    return String(item?.name ?? item?.displayName ?? item?.providerName ?? item?.provider_name ?? promoGameProviderCode(item) ?? '').trim();
  }
  function promoGameCode(item){
    return String(item?.gameCode ?? item?.game_code ?? item?.code ?? item?.externalGameId ?? item?.external_game_id ?? item?.id ?? '').trim();
  }
  function promoGameName(item){
    return String(item?.name ?? item?.gameName ?? item?.game_name ?? ('Game '+promoGameCode(item))).trim();
  }
  function splitAllowedGameTokens(value){
    if(Array.isArray(value)) return value.map(v=>String(v).trim()).filter(Boolean);
    return String(value||'').split(/[\n,|;]+/).map(v=>v.trim()).filter(Boolean);
  }
  function selectedPromotionProviderCodes(){
    const root=$('promoGameAccessConfig');
    if(!root)return [];
    return [...root.querySelectorAll('.promo-provider-choice input:checked')].map(x=>String(x.value||'').toUpperCase());
  }
  function promoGameAssignmentRow(game, assigned){
    const token=promoGameCode(game);
    return `<div class="category-provider-game-row ${assigned?'is-assigned':''}" data-game-token="${esc(token)}" data-search="${esc((promoGameName(game)+' '+token).toLowerCase())}">
      <div class="category-provider-game-info"><b>${esc(promoGameName(game))}</b><small>${esc(token)}</small></div>
      <button type="button" class="category-provider-game-action ${assigned?'remove':'add'}" aria-label="${assigned?'Remove game':'Add game'}"><i class="bi ${assigned?'bi-dash-lg':'bi-plus-lg'}"></i></button>
    </div>`;
  }
  function currentPromoProviderRules(){
    const root=$('promoGameAccessConfig');
    const map=new Map();
    root?.querySelectorAll('.promo-provider-rule').forEach(card=>{
      const providerCode=String(card.dataset.providerCode||'').toUpperCase();
      const mode=card.querySelector('input[type="radio"]:checked')?.value||'ALL';
      const gameTokens=[...card.querySelectorAll('.category-provider-game-row.is-assigned')].map(row=>row.dataset.gameToken).filter(Boolean);
      map.set(providerCode,{providerCode,mode,gameTokens});
    });
    return map;
  }
  function refreshPromoAssignmentCard(card){
    if(!card)return;
    const availableList=card.querySelector('.available-list');
    const assignedList=card.querySelector('.assigned-list');
    const allRows=[...card.querySelectorAll('.category-provider-game-row')];
    const availableRows=allRows.filter(row=>!row.classList.contains('is-assigned'));
    const assignedRows=allRows.filter(row=>row.classList.contains('is-assigned'));
    availableRows.forEach(row=>availableList.appendChild(row));
    assignedRows.forEach(row=>assignedList.appendChild(row));
    const ac=card.querySelector('.available-count'), sc=card.querySelector('.assigned-count');
    if(ac)ac.textContent=availableRows.length;
    if(sc)sc.textContent=assignedRows.length;
    availableList.querySelector('.category-provider-empty')?.remove();
    assignedList.querySelector('.category-provider-empty')?.remove();
    if(!availableRows.length)availableList.insertAdjacentHTML('beforeend','<div class="category-provider-empty">No available games.</div>');
    if(!assignedRows.length)assignedList.insertAdjacentHTML('beforeend','<div class="category-provider-empty">No assigned games.</div>');
  }
  function rebuildPromoProviderCards(existingRules=new Map()){
    const root=$('promoGameAccessConfig');
    const rulesBox=root?.querySelector('.promo-provider-rules');
    if(!rulesBox)return;
    const codes=selectedPromotionProviderCodes();
    rulesBox.innerHTML=codes.map(code=>{
      const provider=promoProviders.find(p=>promoGameProviderCode(p)===code)||{code,name:code};
      const games=promoGames.filter(g=>promoGameProviderCode(g)===code);
      const existing=existingRules.get(code)||{mode:'ALL',gameTokens:[]};
      const selected=new Set((existing.gameTokens||[]).map(String));
      const mode=String(existing.mode||'ALL').toUpperCase()==='SELECTED'?'SELECTED':'ALL';
      const available=games.filter(g=>!selected.has(promoGameCode(g))).map(g=>promoGameAssignmentRow(g,false)).join('');
      const assigned=games.filter(g=>selected.has(promoGameCode(g))).map(g=>promoGameAssignmentRow(g,true)).join('');
      return `<section class="category-provider-rule promo-provider-rule" data-provider-code="${esc(code)}">
        <div class="category-provider-rule-head">
          <div class="category-provider-rule-title"><span class="category-provider-rule-icon"><i class="bi bi-controller"></i></span><div><b>${esc(promoGameProviderName(provider)||code)}</b><small>${games.length} game(s) available</small></div></div>
          <div class="promo-provider-rule-actions">
            <div class="category-provider-mode-switch promo-provider-mode" role="radiogroup" aria-label="Allowed games mode">
              <label class="promo-provider-mode-opt"><input type="radio" name="promoProviderMode_${esc(code)}" value="ALL" ${mode!=='SELECTED'?'checked':''}><span><i class="bi bi-collection-play"></i> All Games</span></label>
              <label class="promo-provider-mode-opt"><input type="radio" name="promoProviderMode_${esc(code)}" value="SELECTED" ${mode==='SELECTED'?'checked':''}><span><i class="bi bi-check2-square"></i> Selected Games</span></label>
            </div>
            <button type="button" class="promo-provider-rule-remove" data-unpick="${esc(code)}" title="Remove ${esc(promoGameProviderName(provider)||code)}" aria-label="Remove ${esc(promoGameProviderName(provider)||code)}"><i class="bi bi-x-lg" aria-hidden="true"></i></button>
          </div>
        </div>
        <div class="category-provider-assignment" ${mode==='SELECTED'?'':'hidden'}>
          <div class="category-provider-assignment-note"><i class="bi bi-info-circle"></i><span>Assigning allowed games to: <b>${esc(promoGameProviderName(provider)||code)}</b></span></div>
          <div class="category-provider-assignment-grid">
            <div class="category-provider-game-column"><div class="category-provider-column-head"><div><b>Available Games</b><small class="available-count">${games.length-selected.size}</small></div><input class="category-provider-game-search" data-side="available" type="search" placeholder="Search games..."></div><div class="category-provider-game-list available-list">${available||'<div class="category-provider-empty">No available games.</div>'}</div></div>
            <div class="category-provider-game-column"><div class="category-provider-column-head"><div><b>Assigned Games</b><small class="assigned-count">${selected.size}</small></div><input class="category-provider-game-search" data-side="assigned" type="search" placeholder="Search games..."></div><div class="category-provider-game-list assigned-list">${assigned||'<div class="category-provider-empty">No assigned games.</div>'}</div></div>
          </div>
        </div>
      </section>`;
    }).join('')||'<div class="category-provider-empty-state promo-provider-empty-state"><i class="bi bi-controller"></i><b>No provider restriction</b><small>This promotion is allowed for all games and providers.</small></div>';
  }
  function syncAllowedGamesField(){
    const field=$('promoAllowedGames');
    if(!field)return '';
    const tokens=[];
    currentPromoProviderRules().forEach(rule=>{
      if(rule.mode==='SELECTED') tokens.push(...rule.gameTokens);
      else tokens.push(rule.providerCode);
    });
    tokens.push(...promoLegacyAllowedTokens);
    const unique=[...new Set(tokens.map(v=>String(v).trim()).filter(Boolean))];
    field.value=unique.join(',');
    updatePromoAllowedSummary();
    return field.value;
  }
  function updatePromoProviderCount(){
    const root=$('promoGameAccessConfig');
    const countEl=root?.querySelector('#promoProviderCount');
    if(!root)return;
    const codes=selectedPromotionProviderCodes();
    const n=codes.length;
    if(countEl){
      countEl.textContent=n?`${n} in roster`:'Open to all';
      countEl.classList.toggle('has-selection',n>0);
    }
  }
  function updatePromoAllowedSummary(){
    const root=$('promoGameAccessConfig');
    const summary=root?.querySelector('.promo-game-access-summary');
    if(!summary)return;
    const rules=[...currentPromoProviderRules().values()];
    const allProviders=rules.filter(r=>r.mode!=='SELECTED').length;
    const selectedGames=rules.reduce((n,r)=>n+(r.mode==='SELECTED'?r.gameTokens.length:0),0);
    let text=!rules.length&&!promoLegacyAllowedTokens.length?'All games/providers allowed':`${allProviders} provider(s) all games · ${selectedGames} individually selected game(s)`;
    if(promoLegacyAllowedTokens.length) text+=` · ${promoLegacyAllowedTokens.length} legacy rule(s) preserved`;
    summary.innerHTML=`<i class="bi bi-shield-check"></i><span>${esc(text)}</span>`;
    updatePromoProviderCount();
  }
  function filterPromoProviderChoices(query){
    const root=$('promoGameAccessConfig');
    const q=String(query||'').trim().toLowerCase();
    root?.querySelectorAll('.promo-provider-choice').forEach(label=>{
      const hay=String(label.getAttribute('data-search')||'').toLowerCase();
      label.hidden=!!q&&!hay.includes(q);
    });
  }
  function applyAllowedGamesToSelector(value){
    const root=$('promoGameAccessConfig');
    if(!root||!promoProviders.length)return;
    const tokens=splitAllowedGameTokens(value);
    const providerCodes=new Set(promoProviders.map(p=>promoGameProviderCode(p)));
    const gameByToken=new Map();
    promoGames.forEach(g=>{
      const token=promoGameCode(g);
      if(token)gameByToken.set(token.toUpperCase(),g);
    });
    const rules=new Map();
    promoLegacyAllowedTokens=[];
    tokens.forEach(raw=>{
      const key=String(raw).toUpperCase();
      if(providerCodes.has(key)){
        rules.set(key,{providerCode:key,mode:'ALL',gameTokens:[]});
      }else if(gameByToken.has(key)){
        const game=gameByToken.get(key), code=promoGameProviderCode(game);
        if(!code){promoLegacyAllowedTokens.push(raw);return;}
        const existing=rules.get(code);
        if(existing?.mode==='ALL')return;
        const rule=existing||{providerCode:code,mode:'SELECTED',gameTokens:[]};
        rule.mode='SELECTED';
        if(!rule.gameTokens.includes(promoGameCode(game)))rule.gameTokens.push(promoGameCode(game));
        rules.set(code,rule);
      }else promoLegacyAllowedTokens.push(raw);
    });
    root.querySelectorAll('.promo-provider-choice input').forEach(input=>{
      input.checked=rules.has(String(input.value).toUpperCase());
      input.closest('.promo-provider-choice')?.classList.toggle('is-selected',input.checked);
    });
    rebuildPromoProviderCards(rules);
    updatePromoAllowedSummary();
  }
  function renderPromoGameAccessShell(){
    const root=$('promoGameAccessConfig');
    if(!root)return;
    const gameCountByProvider=new Map();
    promoGames.forEach(g=>{
      const code=promoGameProviderCode(g);
      if(!code)return;
      gameCountByProvider.set(code,(gameCountByProvider.get(code)||0)+1);
    });
    const choices=promoProviders.map(p=>{
      const code=promoGameProviderCode(p);
      const name=promoGameProviderName(p)||code;
      const n=gameCountByProvider.get(code)||0;
      return `<label class="category-provider-choice promo-provider-choice" role="button" data-search="${esc((name+' '+code).toLowerCase())}"><input type="checkbox" value="${esc(code)}"><span class="promo-provider-check" aria-hidden="true"></span><span class="promo-provider-choice-text"><span class="category-provider-choice-name">${esc(name)}</span><small class="promo-provider-choice-meta">${n} games</small></span></label>`;
    }).join('')||'<small class="promo-provider-empty">No active provider available.</small>';
    root.innerHTML=`<section class="promo-provider-block">
        <div class="promo-provider-toolbar">
          <div class="promo-game-access-section-title"><b>Select Provider</b><small>Pick providers to restrict this promotion. Leave empty to allow every provider.</small></div>
          <div class="promo-provider-tools">
            <label class="promo-provider-search"><i class="bi bi-search" aria-hidden="true"></i><input id="promoProviderSearch" type="search" placeholder="Search providers..." autocomplete="off" spellcheck="false"></label>
            <span class="promo-provider-count" id="promoProviderCount">Open to all</span>
          </div>
        </div>
        <div class="promo-game-access-summary"><i class="bi bi-shield-check"></i><span>All games/providers allowed</span></div>
        <div class="promo-provider-catalog">
          <div class="promo-provider-catalog-label">Catalog</div>
          <div class="category-provider-selector promo-provider-selector">${choices}</div>
        </div>
      </section>
      <div class="promo-provider-rules-wrap">
        <div class="promo-provider-rules-label">Access rules</div>
        <div class="category-provider-rules promo-provider-rules"></div>
      </div>`;
    rebuildPromoProviderCards(new Map());
    updatePromoProviderCount();
  }
  async function loadPromotionGameConfig(){
    const root=$('promoGameAccessConfig');
    try{
      const [providersJson,gamesJson]=await Promise.all([req(promoApi('GAME_PROVIDER_LIST')+'?_='+Date.now()),req(promoApi('GAME_LIST')+'?_='+Date.now())]);
      promoProviders=(Array.isArray(providersJson.data)?providersJson.data:[]).filter(x=>Number(x.status??1)===1);
      promoGames=Array.isArray(gamesJson.data)?gamesJson.data:[];
      renderPromoGameAccessShell();
      applyAllowedGamesToSelector($('promoAllowedGames')?.value||'');
    }catch(err){
      if(root)root.innerHTML=`<div class="promo-game-access-error"><i class="bi bi-exclamation-triangle"></i><span>Unable to load provider/game list: ${esc(err.message||'Request failed')}</span></div>`;
    }
  }
  function resetPromoGameAccess(){
    promoLegacyAllowedTokens=[];
    if($('promoAllowedGames'))$('promoAllowedGames').value='';
    const root=$('promoGameAccessConfig');
    root?.querySelectorAll('.promo-provider-choice input').forEach(input=>{input.checked=false;input.closest('.promo-provider-choice')?.classList.remove('is-selected');});
    rebuildPromoProviderCards(new Map());
    updatePromoAllowedSummary();
  }

  function initDetailEditor(){
    const textarea=$('promoDetailText');
    const editor=$('promoDetailEditor');
    const toolbar=$('promoDetailToolbar');
    if(!textarea||!editor||!toolbar)return;

    function syncToTextarea(){
      textarea.value = detailHtmlMode ? editor.textContent : editor.innerHTML;
    }
    function setEditorContent(html){
      textarea.value = html || '';
      if(detailHtmlMode){ editor.textContent = html || ''; }
      else { editor.innerHTML = html || ''; }
    }
    function exec(cmd,value=null){
      if(detailHtmlMode && cmd!=='toggleHtml') return;
      editor.focus();
      document.execCommand(cmd,false,value);
      syncToTextarea();
    }

    toolbar.addEventListener('click',e=>{
      const btn=e.target.closest('[data-cmd]');
      if(!btn)return;
      e.preventDefault();
      const cmd=btn.dataset.cmd;
      if(cmd==='formatBlock') exec('formatBlock',btn.dataset.value||'P');
      else if(cmd==='insertCheck') exec('insertHTML','<p>✅ Type requirement here</p>');
      else if(cmd==='insertCross') exec('insertHTML','<p>❌ Type restriction here</p>');
      else if(cmd==='insertHr') exec('insertHTML','<hr>');
      else if(cmd==='clear') exec('removeFormat');
      else if(cmd==='toggleHtml'){
        detailHtmlMode=!detailHtmlMode;
        btn.classList.toggle('active',detailHtmlMode);
        btn.textContent=detailHtmlMode?'Preview Mode':'HTML Mode';
        if(detailHtmlMode){ editor.textContent=textarea.value||editor.innerHTML; editor.classList.add('html-mode'); }
        else { editor.innerHTML=editor.textContent||textarea.value; editor.classList.remove('html-mode'); }
        syncToTextarea();
      } else exec(cmd);
    });
    editor.addEventListener('input',syncToTextarea);
    textarea._setEditorContent=setEditorContent;
    textarea._syncEditor=syncToTextarea;
    setEditorContent(textarea.value||'');
  }

  function syncEditor(){ const t=$('promoDetailText'); if(t&&t._syncEditor)t._syncEditor(); }
  function setDetailEditorContent(html){ const t=$('promoDetailText'); if(t&&t._setEditorContent)t._setEditorContent(html||''); else if(t)t.value=html||''; }

  function togglePolicyField(name,show){ document.querySelectorAll(`[data-policy-field="${name}"]`).forEach(el=>el.classList.toggle('policy-hidden',!show)); }
  function updatePolicyVisibility(){
    const deadline=val('promoCompletionDeadlineMode');
    togglePolicyField('completion-days',deadline==='DAYS_AFTER_CLAIM');
    togglePolicyField('completion-fixed',deadline==='FIXED_DATE');
    const policy=val('promoRebatePolicy');
    const conditional=policy==='CONDITIONAL';
    togglePolicyField('rebate-condition',conditional);
    const cond=val('promoRebateStartCondition');
    const balance=conditional && (cond==='ELIGIBLE_BALANCE_BELOW'||cond==='BALANCE_BELOW_AND_NEW_DEPOSIT');
    togglePolicyField('eligible-balance-type',balance);
    togglePolicyField('eligible-balance-threshold',balance);
    const wr=val('promoWithdrawalRestriction');
    togglePolicyField('max-withdraw',wr!=='NONE'&&wr!=='MANUAL_REVIEW'&&wr!=='FIXED_AMOUNT');
    togglePolicyField('excess-action',wr!=='NONE'&&wr!=='FIXED_AMOUNT');
  }
  function validatePolicy(){
    const displayStart=val('promoStartAt'),displayEnd=val('promoEndAt');
    if(displayStart&&displayEnd&&new Date(displayEnd)<=new Date(displayStart)) throw new Error('Display End must be later than Display Start');
    const start=val('promoClaimStartAt'),end=val('promoClaimEndAt');
    if(start&&end&&new Date(end)<=new Date(start)) throw new Error('Claim End must be later than Claim Start');
    const deadline=val('promoCompletionDeadlineMode');
    if(deadline==='DAYS_AFTER_CLAIM'&&num('promoCompletionDays')<=0) throw new Error('Completion Days must be greater than 0');
    if(deadline==='FIXED_DATE'&&!val('promoCompletionFixedAt')) throw new Error('Fixed Completion Date is required');
    if(val('promoRebatePolicy')==='CONDITIONAL'){
      const cond=val('promoRebateStartCondition');
      if((cond==='ELIGIBLE_BALANCE_BELOW'||cond==='BALANCE_BELOW_AND_NEW_DEPOSIT')&&num('promoEligibleBalanceThreshold')===null) throw new Error('Eligible Balance Threshold is required');
    }
    const wr=val('promoWithdrawalRestriction');
    if(wr==='FIXED_AMOUNT'&&!(num('promoWithdrawAmount')>0)) throw new Error('Fixed Withdraw Amount must be greater than 0');
    if(num('promoWithdrawAmount')>0&&!['NONE','FIXED_AMOUNT'].includes(wr)) throw new Error('Fixed Withdraw Amount cannot be combined with another restriction');
    if(wr!=='NONE'&&wr!=='MANUAL_REVIEW'&&wr!=='FIXED_AMOUNT'&&(num('promoMaxWithdraw')===null||num('promoMaxWithdraw')<=0)) throw new Error('Max Withdraw / Multiplier Value must be greater than 0');
  }


  // reports.js replaces native selects with a rounded visual button. Setting
  // select.value alone updates the hidden native select but not that visual button.
  // Always emit change/input so the visible label mirrors the exact DB value.
  function notifySelect(el){
    if(!el)return;
    el.dispatchEvent(new Event('input',{bubbles:true}));
    el.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function setSelectExact(id, value, fallback){
    const el=$(id);
    if(!el)return;
    const isEditing=Number($('promoId')?.value||0)>0;
    if(isEditing && (value===null||value===undefined||value==='')){
      throw new Error('Latest API data is missing '+id+'; edit was stopped to avoid showing a false default');
    }
    const wanted=String(value ?? fallback);
    const exists=[...el.options].some(o=>o.value===wanted);
    if(!exists && isEditing) throw new Error('Unsupported database value for '+id+': '+wanted);
    el.value=exists?wanted:String(fallback);
    notifySelect(el);
  }
  function refreshVisibleSelects(root){
    (root||form).querySelectorAll('select').forEach(notifySelect);
    // One more frame handles a select wrapper created just after the DB response.
    requestAnimationFrame(()=> (root||form).querySelectorAll('select').forEach(notifySelect));
  }

  // Section values are loaded from the selected promotion record exactly as returned
  // by the database. We no longer derive/overwrite edit values from another row.
  function applyCategorySectionLayoutForNewItem(){
    const categoryId=val('promoBonusCategoryTitleId');
    if(!categoryId || num('promoId')!==null)return;
    const source=rows.find(x=>String(x.bonusCategoryTitleId)===String(categoryId));
    if(!source)return;
    setSelectExact('promoDesktopColumns', source.desktopColumns, 2);
    setSelectExact('promoMobileColumns', source.mobileColumns, 1);
    setSelectExact('promoSingleLeft', source.singleLeft, 0);
  }

  async function ensurePromoRowsForLayout(){
    if(rows.length) return;
    try{
      const j=await req(promoApi('PROMOTION_LIST')+'?_='+Date.now());
      rows=(Array.isArray(j.data)?j.data:[]).map(normalizePromotion);
    }catch(_){}
  }

  function clampSpanSelects(){
    const dc=Number(val('promoDesktopColumns')||2), mc=Number(val('promoMobileColumns')||1);
    const ds=$('promoDesktopSpan'), ms=$('promoMobileSpan');
    if(ds && Number(ds.value)>dc) ds.value=String(dc);
    if(ms && Number(ms.value)>mc) ms.value=String(mc);
  }

  function payload(){
    syncEditor();
    syncAllowedGamesField();
    const fd=new FormData();
    const id=num('promoId'); if(id!=null) fd.append('id',id);
    const name=val('promoItemName') || val('promoName');
    const fields={
      name:name,
      promotionCode:val('promoCode'),
      bonusCategoryTitleId:num('promoBonusCategoryTitleId'),
      linkUrl:val('promoLinkUrl'),
      desktopColumns:num('promoDesktopColumns'),
      mobileColumns:num('promoMobileColumns'),
      desktopSpan:num('promoDesktopSpan'),
      mobileSpan:num('promoMobileSpan'),
      singleLeft:num('promoSingleLeft'),
      bonusType:val('promoBonusType'),claimCondition:val('promoClaimCondition'),bonusPercentage:num('promoPercentage'),bonusFixedAmount:num('promoFixed'),bonusRandomMin:num('promoRandomMin'),bonusRandomMax:num('promoRandomMax'),maxPayout:num('promoMaxPayout'),minTopupAmount:num('promoMinTopup'),maxTopupAmount:num('promoMaxTopup'),minTimesOfTopup:num('promoMinTimes'),claimLimit:num('promoClaimLimit'),claimReset:val('promoClaimReset'),rollover:num('promoRollover'),turnover:num('promoTurnover'),withdrawAmount:num('promoWithdrawAmount'),maxWithdraw:(val('promoWithdrawalRestriction')==='FIXED_AMOUNT'||num('promoWithdrawAmount')>0)?null:num('promoMaxWithdraw'),description:val('promoDescription'),detailText:val('promoDetailText'),displayAmount:num('promoDisplayAmount'),freeCreditWallet:val('promoWallet'),allowedGames:val('promoAllowedGames'),displayOrder:num('promoDisplayOrder'),status:num('promoStatus'),startAt:val('promoStartAt'),endAt:val('promoEndAt'),claimStartAt:val('promoClaimStartAt'),claimEndAt:val('promoClaimEndAt'),completionDeadlineMode:val('promoCompletionDeadlineMode'),completionDays:num('promoCompletionDays'),completionFixedAt:val('promoCompletionFixedAt'),rebatePolicy:val('promoRebatePolicy'),rebateStartCondition:val('promoRebateStartCondition'),eligibleBalanceType:val('promoEligibleBalanceType'),eligibleBalanceThreshold:num('promoEligibleBalanceThreshold'),newDepositRequired:num('promoNewDepositRequired'),canClaimRebate:val('promoCanClaimRebate'),completionMode:val('promoCompletionMode'),rewardClaimMode:val('promoRewardClaimMode'),walletConsumptionPriority:val('promoWalletConsumptionPriority'),winAllocationRule:val('promoWinAllocationRule'),withdrawalRestriction:val('promoWithdrawalRestriction'),excessBalanceAction:val('promoExcessBalanceAction'),claimableVipTiers:selectedVipTierCsv(),eligibleForDailyRebate:num('promoEligibleForDailyRebate')
    };
    Object.entries(fields).forEach(([k,v])=>{ if(v!==null && v!==undefined) fd.append(k,v); });
    if(selectedPromoImage) fd.append('image', selectedPromoImage);
    return fd;
  }

  function reset(){
    if(!form) return;
    form.reset();
    resetPromoGameAccess();
    $('promoId').value='';
    if($('promoCode')) $('promoCode').value='';
    if($('promoBonusCategoryTitleId')) $('promoBonusCategoryTitleId').value='';
    clearImagePreview();
    $('promoClaimLimit').value='1';
    $('promoDisplayOrder').value='0';
    if($('promoRebatePolicy')) $('promoRebatePolicy').value='DISABLED';
    if($('promoEligibleForDailyRebate')) $('promoEligibleForDailyRebate').value='1';
    renderPromotionVipOptions('');
    if($('promoStartAt')) $('promoStartAt').value='';
    if($('promoEndAt')) $('promoEndAt').value='';
    if($('promoClaimStartAt')) $('promoClaimStartAt').value='';
    if($('promoClaimEndAt')) $('promoClaimEndAt').value='';
    if($('promoCompletionFixedAt')) $('promoCompletionFixedAt').value='';
    if($('promoCompletionDeadlineMode')) $('promoCompletionDeadlineMode').value='NO_EXPIRY';
    if($('promoWithdrawalRestriction')) $('promoWithdrawalRestriction').value='NONE';
    updatePolicyVisibility();
    setDetailEditorContent('');
    syncEditChrome('Create Promotion','Configure display, bonus rules, and claim policy.',false);
    refreshVisibleSelects(form);
    if(typeof syncDatetimeFields==='function') syncDatetimeFields();
    set('','');
    if(!isEditPage) window.scrollTo({top:0,behavior:'smooth'});
  }

  function fill(raw){
    const x=normalizePromotion(raw);
    $('promoId').value=x.id||'';
    $('promoName').value=x.name||'';
    if($('promoCode')) $('promoCode').value=x.promotionCode||'';
    if($('promoItemName')) $('promoItemName').value=x.name||'';
    ensureCategoryOption(x);
    if($('promoLinkUrl')) $('promoLinkUrl').value=x.linkUrl||'';
    setSelectExact('promoDesktopColumns', x.desktopColumns, 2);
    setSelectExact('promoMobileColumns', x.mobileColumns, 1);
    setSelectExact('promoDesktopSpan', x.desktopSpan, 1);
    setSelectExact('promoMobileSpan', x.mobileSpan, 1);
    setSelectExact('promoSingleLeft', x.singleLeft, 0);
    // Do not call category-derived layout here: edit must mirror this DB row exactly.
    clampSpanSelects();
    clearImagePreview();
    if(x.bonusImageUrl) showImagePreview(x.bonusImageUrl);
    $('promoBonusType').value=x.bonusType||'FIXED';
    renderPromotionVipOptions(x.claimableVipTiers||'');
    if($('promoEligibleForDailyRebate')) $('promoEligibleForDailyRebate').value=String(x.eligibleForDailyRebate??1);
    $('promoClaimCondition').value=x.claimCondition||'MANUAL';
    $('promoPercentage').value=x.bonusPercentage??'';
    $('promoFixed').value=x.bonusFixedAmount??'';
    $('promoRandomMin').value=x.bonusRandomMin??'';
    $('promoRandomMax').value=x.bonusRandomMax??'';
    $('promoMaxPayout').value=x.maxPayout??'';
    $('promoMinTopup').value=x.minTopupAmount??'';
    $('promoMaxTopup').value=x.maxTopupAmount??'';
    $('promoMinTimes').value=x.minTimesOfTopup??'';
    $('promoClaimLimit').value=x.claimLimit??1;
    $('promoClaimReset').value=x.claimReset||'NONE';
    $('promoRollover').value=x.rollover??'';
    $('promoTurnover').value=x.turnover??'';
    if($('promoWithdrawAmount')) $('promoWithdrawAmount').value=x.withdrawAmount??'';
    $('promoMaxWithdraw').value=x.maxWithdraw??'';
    $('promoDescription').value=x.description||'';
    setDetailEditorContent(x.detailText||'');
    $('promoDisplayAmount').value=String(x.displayAmount??1);
    $('promoWallet').value=x.freeCreditWallet||'MAIN_WALLET';
    $('promoAllowedGames').value=x.allowedGames||'';
    promotionGameConfigReady.then(()=>applyAllowedGamesToSelector(x.allowedGames||''));
    $('promoDisplayOrder').value=x.displayOrder??0;
    $('promoStatus').value=String(x.status??1);
    const dt=v=>v?String(v).slice(0,16):''; $('promoStartAt').value=dt(x.startAt); $('promoEndAt').value=dt(x.endAt); $('promoClaimStartAt').value=dt(x.claimStartAt); $('promoClaimEndAt').value=dt(x.claimEndAt); $('promoCompletionDeadlineMode').value=x.completionDeadlineMode||'NO_EXPIRY'; $('promoCompletionDays').value=x.completionDays??''; $('promoCompletionFixedAt').value=dt(x.completionFixedAt); $('promoRebatePolicy').value=x.rebatePolicy||'DISABLED'; $('promoRebateStartCondition').value=x.rebateStartCondition||'PROMOTION_COMPLETED'; $('promoEligibleBalanceType').value=x.eligibleBalanceType||'MAIN_PLUS_BONUS'; $('promoEligibleBalanceThreshold').value=x.eligibleBalanceThreshold??''; $('promoNewDepositRequired').value=String(x.newDepositRequired??0); $('promoCanClaimRebate').value=x.canClaimRebate||'AFTER_PROMOTION_COMPLETED'; $('promoCompletionMode').value=x.completionMode||'AUTO_COMPLETE'; $('promoRewardClaimMode').value=x.rewardClaimMode||'NO_ADDITIONAL_CLAIM'; $('promoWalletConsumptionPriority').value=x.walletConsumptionPriority||'BONUS_FIRST'; $('promoWinAllocationRule').value=x.winAllocationRule||'RETURN_TO_STAKE_SOURCE'; $('promoWithdrawalRestriction').value=x.withdrawalRestriction||'NONE'; $('promoExcessBalanceAction').value=x.excessBalanceAction||'KEEP_LOCKED';
    updatePolicyVisibility();
    syncEditChrome(i18nText('Edit Promotion #')+x.id,'Update rules, placement, and claim policy for this bonus.',true);
    if(form) refreshVisibleSelects(form);
    if(typeof syncDatetimeFields==='function') syncDatetimeFields();
    set(isEditPage?'':'Editing promotion. Save to update.', isEditPage?'':'success');
    if(!isEditPage) window.scrollTo({top:0,behavior:'smooth'});
  }

  function filteredRows(){
    const q=(searchInput?.value||'').trim().toLowerCase();
    const cat=categoryFilter?.value||'';
    const status=statusFilter?.value||'';
    const mode=sortFilter?.value||'orderAsc';
    const result=rows.filter(x=>{
      const name=String(x.name||'').toLowerCase();
      const cname=String(x.bonusCategoryTitleName||categoryName(x.bonusCategoryTitleId)||'').toLowerCase();
      return (!q || name.includes(q) || cname.includes(q)) && (!cat || String(x.bonusCategoryTitleId)===cat) && (!status || String(x.status)===status);
    });
    result.sort((a,b)=>{
      if(mode==='orderDesc') return Number(b.displayOrder||0)-Number(a.displayOrder||0);
      if(mode==='nameAsc') return String(a.name||'').localeCompare(String(b.name||''));
      if(mode==='nameDesc') return String(b.name||'').localeCompare(String(a.name||''));
      return Number(a.displayOrder||0)-Number(b.displayOrder||0);
    });
    return result;
  }

  function render(){
    if(!list) return;
    const filtered=filteredRows();
    syncAutofitMode();
    const pageSize=resolvePageSize($('promoPageSize')?.value);
    const pages=Math.ceil(filtered.length/pageSize); if(pages===0)promoPage=0; else promoPage=Math.min(promoPage,pages-1);
    const start=promoPage*pageSize, visible=filtered.slice(start,start+pageSize);
    if(showingText) showingText.textContent=`Showing ${filtered.length?start+1:0} to ${Math.min(start+pageSize,filtered.length)} of ${filtered.length} entries`;
    if(!filtered.length){
      list.innerHTML='<tr><td colspan="4">No promotion found.</td></tr>';
    }else{
      list.innerHTML='';
      visible.forEach(x=>{
        const tr=document.createElement('tr'); tr.className='promotion-data-row';
        const category=x.bonusCategoryTitleName||categoryName(x.bonusCategoryTitleId)||'Uncategorized';
        const code=x.promotionCode||('PROMO-'+x.id);
        const desc=(x.description||x.detailText||x.ruleText||'').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim();
        const rebateOn=!/DISABLED|NONE|^$/i.test(String(x.rebatePolicy||'DISABLED'));
        tr.title=desc||'';
        tr.innerHTML=`
          <td class="promotion-main-cell">
            <div class="promotion-main-inner">
              <div class="promotion-thumb">${x.bonusImageUrl?`<img src="${esc(x.bonusImageUrl)}" alt="">`:'<i class="bi bi-image" aria-hidden="true"></i>'}</div>
              <div class="promotion-copy">
                <b class="promo-title">${esc(x.name||'Untitled promotion')}</b>
                <div class="promo-meta">
                  <span class="promo-code">${esc(code)}</span>
                  <span class="promo-cat">${esc(category)}</span>
                  <span class="promo-order">Order ${esc(x.displayOrder??0)}</span>
                </div>
              </div>
            </div>
          </td>
          <td class="promotion-detail-cell">
            <span class="promo-chip">${esc(x.claimCondition||'MANUAL')}</span>
            <span class="promo-chip">${esc(x.bonusType||'FIXED')}</span>
            <span class="promo-rebate${rebateOn?' is-on':''}">${rebateOn?'Rebate on':'Rebate off'}</span>
          </td>
          <td class="promotion-status-cell"><span class="slider-pill ${Number(x.status)===1?'active':'inactive'}"><i class="bi ${Number(x.status)===1?'bi-check-circle':'bi-pause-circle'}" aria-hidden="true"></i>${Number(x.status)===1?'Active':'Inactive'}</span></td>
          <td class="promotion-action-cell"><a class="icon-action-btn edit edit-btn is-edit" href="${editPageUrl(x.id)}" title="Edit" aria-label="Edit"><i class="bi bi-pencil-square"></i></a><button class="icon-action-btn delete btn-delete is-reject" title="Delete" aria-label="Delete" data-del="${x.id}" type="button"><i class="bi bi-trash"></i></button></td>`;
        list.appendChild(tr);
      });
    }
    const pager=$('promoPager'); if(pager){let h=`<button class="page-btn" ${promoPage<=0?'disabled':''} data-p="${promoPage-1}"><i class="bi bi-chevron-left"></i></button>`;for(let i=Math.max(0,promoPage-2);i<=Math.min(pages-1,promoPage+2);i++)h+=`<button class="page-btn ${i===promoPage?'active':''}" data-p="${i}">${i+1}</button>`;h+=`<button class="page-btn" ${promoPage>=pages-1||!pages?'disabled':''} data-p="${promoPage+1}"><i class="bi bi-chevron-right"></i></button>`;pager.innerHTML=h;}
    if(isAutoPageSize($('promoPageSize')?.value)){
      requestAnimationFrame(()=>{
        shrinkAutofitIfOverflow();
      });
    }
  }

  async function req(url,opt){opt=opt||{};const u=window.BO_AUTH&&BO_AUTH.user?BO_AUTH.user():{};const actor=u.username||u.displayName||localStorage.getItem('adminUsername')||localStorage.getItem('admin_username')||'ADMIN';opt.headers=Object.assign({},window.BO_AUTH&&BO_AUTH.authHeader?BO_AUTH.authHeader():{}, {'X-Admin-Username':actor,'Cache-Control':'no-cache','Pragma':'no-cache'},opt.headers||{});opt.cache=opt.cache||'no-store';const r=await fetch(url,opt);const j=await r.json().catch(()=>({}));if(!r.ok||j.status==='error')throw new Error(j.message||'Request failed');return j;}
  async function load(){
    if(!list) return;
    set('Loading...','');
    const j=await req(promoApi('PROMOTION_LIST')+'?_='+Date.now());
    rows=(Array.isArray(j.data)?j.data:[]).map(normalizePromotion);
    clearLockedAutoSize();
    render();
    if(isAutoPageSize($('promoPageSize')?.value)){
      requestAnimationFrame(()=>{
        clearLockedAutoSize();
        render();
      });
    }
    set('','');
  }

  async function loadEditDetail(id){
    set('Loading promotion...','');
    const detailUrl=promoApi('PROMOTION_DETAIL').replace('{id}',id);
    const detailResponse=await req(detailUrl+(detailUrl.includes('?')?'&':'?')+'_='+Date.now());
    const fresh=normalizePromotion(detailResponse.data||{});
    if(String(fresh.id)!==String(id)) throw new Error('Promotion detail response does not match the selected ID');
    const required=['bonusCategoryTitleId','desktopColumns','mobileColumns','desktopSpan','mobileSpan'];
    const missing=required.filter(k=>fresh[k]===null||fresh[k]===undefined||fresh[k]==='');
    if(missing.length) throw new Error('Exact promotion detail is missing database fields: '+missing.join(', '));
    fill(fresh);
    set('','');
  }

  if(form){
    form.addEventListener('submit',async e=>{
      e.preventDefault();
      try{
        if(!val('promoName'))throw new Error('Name is required');
        validatePolicy();
        set('Saving...','');
        await req(promoApi('PROMOTION_SAVE_FORM'),{method:'POST',body:payload()});
        if(isEditPage){
          set('Saved successfully. Returning to list...','success');
          setTimeout(()=>{ location.href='promotion.html'; },450);
          return;
        }
        set('Saved successfully','success');
        reset();
        load();
      }catch(err){set(err.message,'error');}
    });
  }
  $('promoResetBtn')&&(($('promoResetBtn').onclick=reset));
  $('promoRefreshBtn')&&(($('promoRefreshBtn').onclick=load));
  const applyFilters=()=>{promoPage=0;render();};
  searchInput?.addEventListener('input',applyFilters);
  categoryFilter?.addEventListener('change',applyFilters);
  statusFilter?.addEventListener('change',applyFilters);
  sortFilter?.addEventListener('change',applyFilters);
  list?.addEventListener('click',async e=>{
    const db=e.target.closest('[data-del]');
    if(db&&await BO_DIALOG.confirm('Delete this promotion?', {title:'Delete Promotion', confirmText:'Delete'})){await req(promoApi('PROMOTION_DELETE'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:Number(db.dataset.del)})});load();}
  });

  $('promoGameAccessConfig')?.addEventListener('change',e=>{
    const providerInput=e.target.closest('.promo-provider-choice input');
    if(providerInput){
      const existing=currentPromoProviderRules();
      providerInput.closest('.promo-provider-choice')?.classList.toggle('is-selected',providerInput.checked);
      rebuildPromoProviderCards(existing);
      syncAllowedGamesField();
      updatePromoProviderCount();
      return;
    }
    const modeInput=e.target.closest('.promo-provider-rule input[type="radio"]');
    if(modeInput){
      const card=modeInput.closest('.promo-provider-rule');
      const assignment=card?.querySelector('.category-provider-assignment');
      if(assignment)assignment.hidden=modeInput.value!=='SELECTED';
      syncAllowedGamesField();
      /* Focus/scrollIntoView on the radio can scroll .promo-edit-workspace
         even when overflow is hidden — that shoves #promoForm off-screen (blank page). */
      const workspace=document.querySelector('.promo-edit-workspace');
      if(workspace) workspace.scrollTop=0;
      if(modeInput.value==='SELECTED'&&assignment){
        requestAnimationFrame(function(){
          const form=$('promoForm');
          const ws=document.querySelector('.promo-edit-workspace');
          if(ws) ws.scrollTop=0;
          if(!form)return;
          const formRect=form.getBoundingClientRect();
          const head=card?.querySelector('.category-provider-rule-head')||assignment;
          const targetRect=head.getBoundingClientRect();
          if(targetRect.top<formRect.top+12||targetRect.top>formRect.bottom-120){
            const next=form.scrollTop+(targetRect.top-formRect.top)-16;
            form.scrollTo({top:Math.max(0,next),behavior:'smooth'});
          }
          requestAnimationFrame(function(){ if(ws) ws.scrollTop=0; });
        });
      }
    }
  });
  $('promoGameAccessConfig')?.addEventListener('input',e=>{
    if(e.target&&e.target.id==='promoProviderSearch'){
      filterPromoProviderChoices(e.target.value);
    }
  });
  $('promoGameAccessConfig')?.addEventListener('click',e=>{
    const unpick=e.target.closest?.('[data-unpick]');
    if(unpick){
      const code=String(unpick.getAttribute('data-unpick')||'').toUpperCase();
      const input=rootInputForProvider(code);
      if(input){
        input.checked=false;
        input.dispatchEvent(new Event('change',{bubbles:true}));
      }
      return;
    }
    const btn=e.target.closest('.category-provider-game-action');
    if(!btn)return;
    const row=btn.closest('.category-provider-game-row'), card=btn.closest('.promo-provider-rule');
    if(!row||!card)return;
    row.classList.toggle('is-assigned');
    const assigned=row.classList.contains('is-assigned');
    btn.classList.toggle('add',!assigned);btn.classList.toggle('remove',assigned);
    btn.innerHTML=`<i class="bi ${assigned?'bi-dash-lg':'bi-plus-lg'}"></i>`;
    btn.setAttribute('aria-label',assigned?'Remove game':'Add game');
    refreshPromoAssignmentCard(card);
    syncAllowedGamesField();
  });

  function rootInputForProvider(code){
    const root=$('promoGameAccessConfig');
    if(!root||!code)return null;
    return [...root.querySelectorAll('.promo-provider-choice input')].find(inp=>String(inp.value||'').toUpperCase()===code)||null;
  }
  $('promoGameAccessConfig')?.addEventListener('input',e=>{
    const input=e.target.closest('.category-provider-game-search');
    if(!input)return;
    const card=input.closest('.promo-provider-rule');
    const side=input.dataset.side;
    const list=card?.querySelector(side==='assigned'?'.assigned-list':'.available-list');
    const q=input.value.trim().toLowerCase();
    list?.querySelectorAll('.category-provider-game-row').forEach(row=>{row.hidden=!!q&&!String(row.dataset.search||'').includes(q);});
  });

  $('promoPageSize')?.addEventListener('change',()=>{
    clearLockedAutoSize();
    promoPage=0;
    render();
  });
  $('promoPager')?.addEventListener('click',e=>{const b=e.target.closest('[data-p]');if(!b||b.disabled)return;promoPage=Number(b.dataset.p);render();});
  let autofitResizeTimer=null;
  window.addEventListener('resize',()=>{
    if(!isAutoPageSize($('promoPageSize')?.value)) return;
    clearTimeout(autofitResizeTimer);
    autofitResizeTimer=setTimeout(()=>{
      clearLockedAutoSize();
      promoPage=0;
      render();
    },120);
  });
  const promoImageInput=$('promoImage');
  if(promoImageInput){ promoImageInput.addEventListener('change',()=>{ const f=promoImageInput.files&&promoImageInput.files[0]; selectedPromoImage=f||null; syncPromoFileLabel(f||null); if(f) showImagePreview(URL.createObjectURL(f)); }); }
  $('promoBonusCategoryTitleId')?.addEventListener('change',()=>{ ensurePromoRowsForLayout().then(()=>{ applyCategorySectionLayoutForNewItem(); clampSpanSelects(); }); });
  $('promoDesktopColumns')?.addEventListener('change',clampSpanSelects);
  $('promoMobileColumns')?.addEventListener('change',clampSpanSelects);
  ['promoCompletionDeadlineMode','promoRebatePolicy','promoRebateStartCondition','promoWithdrawalRestriction'].forEach(id=>$(id)?.addEventListener('change',updatePolicyVisibility));
  if(form){
    updatePolicyVisibility();
    initDetailEditor();
    promotionGameConfigReady=loadPromotionGameConfig();
  }
  /* —— MD form datetime popover (.rebate-dt-*) —— */
  const promoDtIds=['promoStartAt','promoEndAt','promoClaimStartAt','promoClaimEndAt','promoCompletionFixedAt'];
  function fmtDatetimeLocal(v){
    const raw=String(v||'').trim();
    if(!raw) return '';
    const [datePart,timePart='']=raw.split('T');
    const bits=datePart.split('-');
    if(bits.length!==3) return raw.replace('T',' ');
    return bits[2]+'/'+bits[1]+'/'+bits[0]+(timePart?' '+timePart.slice(0,5):'');
  }
  function syncDatetimeField(id){
    const inputEl=$(id); if(!inputEl) return;
    const shell=inputEl.closest('.rebate-dt-shell');
    const text=shell&&shell.querySelector('.rebate-dt-text');
    if(!text) return;
    const label=fmtDatetimeLocal(inputEl.value);
    if(label){ text.textContent=label; text.classList.remove('is-empty'); }
    else{ text.textContent='Select date & time'; text.classList.add('is-empty'); }
  }
  function syncDatetimeFields(){ promoDtIds.forEach(syncDatetimeField); }
  function closeAllDatetimePops(except){
    document.querySelectorAll('#promoForm .rebate-dt-pop.show').forEach(pop=>{
      if(except&&pop===except) return;
      pop.classList.remove('show');
      pop.style.top=''; pop.style.left=''; pop.style.bottom='';
    });
    document.querySelectorAll('#promoForm .rebate-dt-shell.is-open').forEach(shell=>{
      if(except&&shell.contains(except)) return;
      shell.classList.remove('is-open');
    });
  }
  function parseDatetimeLocal(v){
    const raw=String(v||'').trim();
    if(!raw) return null;
    const d=new Date(raw.includes('T')?raw:raw+'T00:00');
    return isNaN(d.getTime())?null:d;
  }
  function toDatetimeLocal(d){
    if(!d||isNaN(d.getTime())) return '';
    const pad=n=>String(n).padStart(2,'0');
    return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes());
  }
  function ensureDatetimePop(shell,inputEl){
    let pop=shell.querySelector('.rebate-dt-pop');
    if(pop&&pop.dataset.dtV!=='5'){ pop.remove(); pop=null; }
    if(pop) return pop;
    pop=document.createElement('div');
    pop.className='rebate-dt-pop';
    pop.dataset.dtV='5';
    pop.innerHTML=[
      '<div class="rebate-dt-summary">',
      '<span class="rebate-dt-summary-text" data-summary>—</span>',
      '<button type="button" class="rebate-dt-summary-clear" data-clear aria-label="Clear">Clear</button>',
      '</div>',
      '<div class="rebate-dt-body">',
      '<div class="rebate-dt-cal">',
      '<div class="rebate-dt-cal-head">',
      '<button type="button" class="rebate-dt-nav" data-nav="-1" aria-label="Previous month"><i class="bi bi-chevron-left"></i></button>',
      '<button type="button" class="rebate-dt-month" data-month-label></button>',
      '<button type="button" class="rebate-dt-nav" data-nav="1" aria-label="Next month"><i class="bi bi-chevron-right"></i></button>',
      '</div>',
      '<div class="rebate-dt-week"><span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span></div>',
      '<div class="rebate-dt-days" data-days></div>',
      '</div>',
      '<div class="rebate-dt-time">',
      '<div class="rebate-dt-step" data-step="hour">',
      '<span class="rebate-dt-step-label">Hour</span>',
      '<button type="button" class="rebate-dt-step-btn" data-hour-up aria-label="Hour up"><i class="bi bi-chevron-up"></i></button>',
      '<button type="button" class="rebate-dt-step-val" data-hour-val title="Click to pick">00</button>',
      '<button type="button" class="rebate-dt-step-btn" data-hour-down aria-label="Hour down"><i class="bi bi-chevron-down"></i></button>',
      '</div>',
      '<div class="rebate-dt-time-colon" aria-hidden="true">:</div>',
      '<div class="rebate-dt-step" data-step="min">',
      '<span class="rebate-dt-step-label">Min</span>',
      '<button type="button" class="rebate-dt-step-btn" data-min-up aria-label="Minute up"><i class="bi bi-chevron-up"></i></button>',
      '<button type="button" class="rebate-dt-step-val" data-min-val title="Click to pick">00</button>',
      '<button type="button" class="rebate-dt-step-btn" data-min-down aria-label="Minute down"><i class="bi bi-chevron-down"></i></button>',
      '</div>',
      '</div>',
      '<div class="rebate-dt-pick" data-pick hidden>',
      '<div class="rebate-dt-pick-bar">',
      '<button type="button" class="rebate-dt-pick-back" data-pick-back aria-label="Back"><i class="bi bi-chevron-left"></i></button>',
      '<span class="rebate-dt-pick-title" data-pick-title>Hour</span>',
      '</div>',
      '<div class="rebate-dt-pick-quick" data-pick-quick hidden></div>',
      '<div class="rebate-dt-pick-grid" data-pick-grid></div>',
      '</div>',
      '</div>',
      '<div class="rebate-dt-foot">',
      '<button type="button" class="rebate-dt-foot-ghost" data-today>Today</button>',
      '<button type="button" class="rebate-dt-foot-primary" data-done>Done</button>',
      '</div>'
    ].join('');
    shell.appendChild(pop);
    const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const pad=n=>String(n).padStart(2,'0');
    let view=new Date();
    let pickKind=null;
    const pickEl=pop.querySelector('[data-pick]');
    const pickGrid=pop.querySelector('[data-pick-grid]');
    const pickQuick=pop.querySelector('[data-pick-quick]');
    const pickTitle=pop.querySelector('[data-pick-title]');
    function selected(){ return parseDatetimeLocal(inputEl.value)||null; }
    function baseDate(){
      const sel=selected();
      if(sel) return new Date(sel);
      const n=new Date(); n.setSeconds(0,0); return n;
    }
    function commit(d){
      inputEl.value=toDatetimeLocal(d);
      inputEl.dispatchEvent(new Event('input',{bubbles:true}));
      inputEl.dispatchEvent(new Event('change',{bubbles:true}));
      syncDatetimeField(inputEl.id);
      render();
    }
    function nudge(kind,delta){
      const d=baseDate();
      if(kind==='hour') d.setHours((d.getHours()+delta+24)%24);
      else d.setMinutes((d.getMinutes()+delta+60)%60);
      commit(d);
    }
    function closePick(){ pickKind=null; pickEl.hidden=true; pop.classList.remove('is-picking'); }
    function openPick(kind){
      pickKind=kind;
      const cur=baseDate();
      const active=kind==='hour'?cur.getHours():cur.getMinutes();
      pickTitle.textContent=kind==='hour'?'Hour':'Minute';
      pickQuick.hidden=kind!=='min';
      pickQuick.innerHTML='';
      if(kind==='min'){
        [0,15,30,45].forEach(m=>{
          const b=document.createElement('button');
          b.type='button';
          b.className='rebate-dt-pick-chip'+(m===active?' is-selected':'');
          b.textContent=':'+pad(m);
          b.addEventListener('click',e=>{ e.preventDefault();e.stopPropagation(); const d=baseDate(); d.setMinutes(m,0,0); commit(d); closePick(); });
          pickQuick.appendChild(b);
        });
      }
      pickGrid.className='rebate-dt-pick-grid'+(kind==='hour'?' is-hour':' is-min');
      pickGrid.innerHTML='';
      const count=kind==='hour'?24:60;
      for(let i=0;i<count;i++){
        const b=document.createElement('button');
        b.type='button';
        b.className='rebate-dt-pick-opt'+(i===active?' is-selected':'');
        b.textContent=pad(i);
        b.addEventListener('click',e=>{
          e.preventDefault();e.stopPropagation();
          const d=baseDate();
          if(kind==='hour') d.setHours(i); else d.setMinutes(i,0,0);
          commit(d); closePick();
        });
        pickGrid.appendChild(b);
      }
      pickEl.hidden=false;
      pop.classList.add('is-picking');
      const selBtn=pickGrid.querySelector('.is-selected');
      if(selBtn) requestAnimationFrame(()=>selBtn.scrollIntoView({block:'nearest'}));
    }
    function placePop(){
      pop.classList.remove('is-up');
      pop.style.bottom='auto';
      const shellRect=shell.getBoundingClientRect();
      const popW=Math.min(348, window.innerWidth-36);
      const popH=300;
      let left=Math.min(Math.max(12, shellRect.left), window.innerWidth-popW-12);
      const spaceBelow=window.innerHeight-shellRect.bottom-12;
      if(spaceBelow<popH && shellRect.top>popH+12){
        pop.classList.add('is-up');
        pop.style.top='auto';
        pop.style.bottom=(window.innerHeight-shellRect.top+6)+'px';
      }else{
        pop.style.top=(shellRect.bottom+6)+'px';
        pop.style.bottom='auto';
      }
      pop.style.left=left+'px';
      pop.style.width=popW+'px';
    }
    function render(){
      const sel=selected();
      const focus=sel?new Date(sel):view;
      if(!pop.dataset.viewLocked) view=new Date(focus.getFullYear(),focus.getMonth(),1);
      pop.querySelector('[data-month-label]').textContent=MONTHS[view.getMonth()]+' '+view.getFullYear();
      const summary=pop.querySelector('[data-summary]');
      if(sel){
        summary.textContent=sel.getDate()+' '+MONTHS[sel.getMonth()]+' '+sel.getFullYear()+' · '+pad(sel.getHours())+':'+pad(sel.getMinutes());
        summary.classList.remove('is-empty');
      }else{
        summary.textContent='Pick a date & time';
        summary.classList.add('is-empty');
      }
      const days=pop.querySelector('[data-days]');
      days.innerHTML='';
      const first=new Date(view.getFullYear(),view.getMonth(),1);
      const offset=first.getDay();
      const daysInMonth=new Date(view.getFullYear(),view.getMonth()+1,0).getDate();
      const cellCount=Math.ceil((offset+daysInMonth)/7)*7;
      const selKey=sel?sel.getFullYear()+'-'+pad(sel.getMonth()+1)+'-'+pad(sel.getDate()):'';
      const now=new Date();
      const todayKey=now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());
      for(let i=0;i<cellCount;i++){
        const d=new Date(view.getFullYear(),view.getMonth(),i-offset+1);
        const key=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
        const btn=document.createElement('button');
        btn.type='button';
        btn.textContent=String(d.getDate());
        btn.className='rebate-dt-day'
          +(d.getMonth()!==view.getMonth()?' is-muted':'')
          +(key===selKey?' is-selected':'')
          +(key===todayKey?' is-today':'');
        btn.addEventListener('click',e=>{
          e.preventDefault();e.stopPropagation();
          const base=baseDate();
          const next=new Date(d.getFullYear(),d.getMonth(),d.getDate(),base.getHours(),base.getMinutes(),0,0);
          pop.dataset.viewLocked='1';
          view=new Date(d.getFullYear(),d.getMonth(),1);
          commit(next);
        });
        days.appendChild(btn);
      }
      const hour=sel?sel.getHours():baseDate().getHours();
      const minute=sel?sel.getMinutes():baseDate().getMinutes();
      pop.querySelector('[data-hour-val]').textContent=pad(hour);
      pop.querySelector('[data-min-val]').textContent=pad(minute);
    }
    if(!pop.dataset.wired){
      pop.dataset.wired='1';
      pop.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',e=>{
        e.preventDefault();e.stopPropagation();
        pop.dataset.viewLocked='1';
        view=new Date(view.getFullYear(),view.getMonth()+Number(b.dataset.nav),1);
        render();
      }));
      pop.querySelector('[data-clear]').addEventListener('click',e=>{
        e.preventDefault();e.stopPropagation();
        inputEl.value='';
        inputEl.dispatchEvent(new Event('input',{bubbles:true}));
        inputEl.dispatchEvent(new Event('change',{bubbles:true}));
        syncDatetimeField(inputEl.id);
        delete pop.dataset.viewLocked;
        closePick(); closeAllDatetimePops();
      });
      pop.querySelector('[data-today]').addEventListener('click',e=>{ e.preventDefault();e.stopPropagation(); delete pop.dataset.viewLocked; closePick(); commit(new Date()); });
      pop.querySelector('[data-done]').addEventListener('click',e=>{ e.preventDefault();e.stopPropagation(); if(!selected()) commit(baseDate()); closePick(); closeAllDatetimePops(); });
      pop.querySelector('[data-hour-up]').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();nudge('hour',1);});
      pop.querySelector('[data-hour-down]').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();nudge('hour',-1);});
      pop.querySelector('[data-min-up]').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();nudge('min',1);});
      pop.querySelector('[data-min-down]').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();nudge('min',-1);});
      pop.querySelector('[data-hour-val]').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();openPick('hour');});
      pop.querySelector('[data-min-val]').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();openPick('min');});
      pop.querySelector('[data-pick-back]').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();closePick();});
      pop.addEventListener('click',e=>e.stopPropagation());
      pop._closePick=closePick;
    }
    pop._render=render;
    pop._place=placePop;
    return pop;
  }
  function openDatetimePop(inputEl){
    const shell=inputEl.closest('.rebate-dt-shell');
    if(!shell) return;
    const pop=ensureDatetimePop(shell,inputEl);
    const opening=!pop.classList.contains('show');
    closeAllDatetimePops(opening?pop:null);
    if(!opening){ pop.classList.remove('show'); shell.classList.remove('is-open'); if(pop._closePick) pop._closePick(); return; }
    delete pop.dataset.viewLocked;
    if(pop._closePick) pop._closePick();
    pop._render();
    pop.classList.add('show');
    shell.classList.add('is-open');
    pop._place();
  }
  function wireDatetimeFields(){
    if(!form) return;
    document.querySelectorAll('#promoForm .rebate-dt-trigger').forEach(btn=>{
      if(btn.dataset.dtWired==='1') return;
      btn.dataset.dtWired='1';
      btn.addEventListener('click',e=>{
        e.preventDefault(); e.stopPropagation();
        const inputEl=$(btn.getAttribute('data-dt-for'));
        if(!inputEl) return;
        openDatetimePop(inputEl);
      });
    });
    promoDtIds.forEach(id=>{
      const inputEl=$(id); if(!inputEl||inputEl.dataset.dtWired==='1') return;
      inputEl.dataset.dtWired='1';
      inputEl.addEventListener('input',()=>syncDatetimeField(id));
      inputEl.addEventListener('change',()=>syncDatetimeField(id));
    });
    if(!document.documentElement.dataset.promoDtDocWired){
      document.documentElement.dataset.promoDtDocWired='1';
      document.addEventListener('click',e=>{
        if(e.target.closest('#promoForm .rebate-dt-shell')) return;
        closeAllDatetimePops();
      });
      document.addEventListener('keydown',e=>{
        if(e.key!=='Escape') return;
        const openPop=document.querySelector('#promoForm .rebate-dt-pop.show');
        if(openPop&&openPop.classList.contains('is-picking')&&openPop._closePick){ openPop._closePick(); return; }
        closeAllDatetimePops();
      });
      window.addEventListener('resize',()=>{
        document.querySelectorAll('#promoForm .rebate-dt-pop.show').forEach(pop=>{ if(pop._place) pop._place(); });
      },{passive:true});
      form.addEventListener('scroll',()=>{
        document.querySelectorAll('#promoForm .rebate-dt-pop.show').forEach(pop=>{ if(pop._place) pop._place(); });
      },{passive:true});
    }
    syncDatetimeFields();
  }
  /* Workspace must never scroll — focus/scrollIntoView on Selected Games radios
     was shifting it and leaving a blank cream viewport (form off-screen). */
  if(isEditPage){
    const workspace=document.querySelector('.promo-edit-workspace');
    if(workspace){
      const lockWs=()=>{ if(workspace.scrollTop) workspace.scrollTop=0; };
      lockWs();
      workspace.addEventListener('scroll',lockWs,{passive:true});
    }
    wireDatetimeFields();
  }
  loadCategoryTitles().then(async ()=>{
    if(isEditPage){
      const id=queryEditId();
      if(id){
        try{ await loadEditDetail(id); }
        catch(e){ set(e.message||'Unable to load promotion','error'); }
      }else{
        reset();
      }
      return;
    }
    await load();
  }).catch(e=>set(e.message,'error'));
  loadPromotionVipLevels();
})();
