(function(){
  'use strict';

  const PAGE = 7;
  const tbody = document.getElementById('mpvTableBody');
  const searchInput = document.getElementById('mpvSearchInput');
  const typeFilter = document.getElementById('mpvTypeFilter');
  const envFilter = document.getElementById('mpvEnvFilter');
  const currencyFilter = document.getElementById('mpvCurrencyFilter');
  const resetBtn = document.getElementById('mpvResetBtn');
  const exportBtn = document.getElementById('mpvExportBtn');
  const pageNoEl = document.getElementById('mpvPager');
  const infoEl = document.getElementById('mpvTableInfo');
  const syncLabel = document.getElementById('mpvSyncLabel');
  const activeBadge = document.getElementById('mpvActiveBadge');
  const pageSizeEl = document.getElementById('mpvEntriesPageSize');
  const tableWrap = document.querySelector('.mad-table-wrap');

  let statusPill = 'active';
  let currentPage = 1;
  let allRows = [];
  let filtered = [];
  let syncedAt = Date.now();
  let loadError = false;
  let pageSize = PAGE;
  let autoPageSize = null;
  /* Measured with no data row to sample (only the Loading... placeholder): re-fit once from the painted rows. */
  let autoPageSizeProvisional = false;
  let resizeTimer = null;
  let sortKey = '', sortDir = 0;
/* Column sort (same control as the other Main lists; DESIGN.md "Every report table now sorts by
     column"): a head label is a <span role="button" data-mts-sort> with a CSS double triangle
     (main-table-sort.css). A click goes none -> ascending -> descending -> none. Empty values go last;
     equal keys keep the list's own order. */
  const mtsEmpty=v=>v===null||v===undefined||v===''||v==='—'||v==='-'||(typeof v==='number'&&!Number.isFinite(v));
  function mtsSort(list,get,dir){
    if(!get||!dir)return list;
    return list.map((x,i)=>({x,i,v:get(x)})).sort((a,b)=>{
      const ea=mtsEmpty(a.v),eb=mtsEmpty(b.v);
      if(ea||eb)return ea===eb?a.i-b.i:(ea?1:-1);
      const c=typeof a.v==='number'&&typeof b.v==='number'?a.v-b.v:String(a.v).localeCompare(String(b.v),undefined,{numeric:true});
      return c?c*dir:a.i-b.i;
    }).map(k=>k.x);
  }
  function mtsSyncHeads(head,key,dir){
    if(!head)return;
    head.querySelectorAll('[data-mts-sort]').forEach(btn=>{
      const th=btn.closest('th'),on=btn.dataset.mtsSort===key&&dir!==0;
      if(!th)return;
      th.classList.toggle('is-sorted',on);th.classList.toggle('is-asc',on&&dir===1);th.classList.toggle('is-desc',on&&dir===-1);
      th.setAttribute('aria-sort',on?(dir===1?'ascending':'descending'):'none');
    });
  }
  const mtsNext=(curKey,curDir,key)=>{if(curKey!==key)return[key,1];const d=curDir===1?-1:(curDir===-1?0:1);return[d?key:'',d];};
  const mtsText=h=>String(h??'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim();
  /* Binds click + Enter/Space on a table head; `listenFn` is the page's own (unbindable) listener. */
  function mtsBind(head,listenFn,onToggle){
    if(!head)return;
    listenFn(head,'click',e=>{const b=e.target.closest('[data-mts-sort]');if(b)onToggle(b.dataset.mtsSort);});
    listenFn(head,'keydown',e=>{const b=e.target.closest('[data-mts-sort]');if(b&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onToggle(b.dataset.mtsSort);}});
  }
  const SORT = {
    provider: r => String(r.name || '').trim().toLowerCase() || null,
    currency: r => String(r.currency || '').toUpperCase() || null,
    rate: r => { const v = parseFloat(String(r.providerRate ?? '').replace('%', '')); return Number.isFinite(v) ? v : null; },
    settlement: r => (r.settleNet == null ? null : r.settleNet),
    status: r => String(r.status || '').toLowerCase() || null,
    outstanding: r => (r.outstandingNum == null ? null : r.outstandingNum)
  };

  function isAutoPageSize(value){
    const v = String(value == null ? '-' : value).trim();
    return v === '' || v === '-' || /^auto$/i.test(v);
  }

  function measureAutoPageSize(){
    if(!tableWrap) return PAGE;
    const head = tableWrap.querySelector('thead');
    const sample = tableWrap.querySelector('tbody tr:not(.mad-empty):not(:has(> td.mad-empty))');
    /* Always verified once from the painted rows: the first measure can run before the panel
       and fonts settle (a data row measured early under-fit 8 rows as 7). */
    autoPageSizeProvisional = true;
    const rowHeight = sample ? Math.max(36, Math.round(sample.getBoundingClientRect().height)) : 52;
    const available = Math.max(0, Math.floor(tableWrap.clientHeight) - (head ? Math.ceil(head.getBoundingClientRect().height) : 0));
    return Math.max(3, Math.min(200, Math.floor(available / rowHeight) || PAGE));
  }

  function resolvePageSize(){
    const raw = String(pageSizeEl && pageSizeEl.value || '-').trim();
    if(/^all$/i.test(raw)) return 10000;
    if(isAutoPageSize(raw)){
      if(autoPageSize == null) autoPageSize = measureAutoPageSize();
      return autoPageSize;
    }
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : PAGE;
  }

  function resetEvenFill(){
    if(!tbody) return;
    const table = tbody.closest('table');
    if(table){
      table.classList.remove('bo-tx-evenfill');
      table.style.height = '';
    }
    if(tableWrap) tableWrap.removeAttribute('data-bo-autofit');
    [...tbody.querySelectorAll('tr')].forEach(tr => {
      tr.style.height = '';
      tr.querySelectorAll('td').forEach(td => { td.style.height = ''; td.style.minHeight = ''; });
    });
  }

  function evenFillRowHeights(){
    if(!tbody || !tableWrap) return;
    resetEvenFill();
    if(!pageSizeEl || !isAutoPageSize(pageSizeEl.value)) return;
    const table = tbody.closest('table');
    if(!table) return;
    const rows = [...tbody.querySelectorAll('tr')].filter(tr => !tr.querySelector('.mad-empty'));
    if(!rows.length) return;
    void table.offsetHeight;
    const head = tableWrap.querySelector('thead');
    const avail = Math.max(0, Math.floor(tableWrap.clientHeight) - (head ? Math.ceil(head.getBoundingClientRect().height) : 0));
    const availExact = Math.max(0, tableWrap.clientHeight - (head ? head.getBoundingClientRect().height : 0));
    const natural = rows.reduce((sum, tr) => sum + tr.getBoundingClientRect().height, 0);
    const rowH = Math.max(36, Math.round(natural / rows.length) || 52);
    if(autoPageSizeProvisional && autoPageSize != null){
      /* The first fit had no data row to sample; the fit depends only on the panel and row height, so
         this lands on the same number on the next pass and cannot loop (the flag is cleared first). */
      autoPageSizeProvisional = false;
      const fit = Math.max(3, Math.min(200, Math.floor((availExact + 0.5) / (natural / rows.length)) || autoPageSize));
      if(fit !== autoPageSize){ autoPageSize = fit; render(); return; }
    }
    if(natural > availExact + 0.5 && autoPageSize != null && autoPageSize > 3){
      autoPageSize = Math.max(3, autoPageSize - 1);
      render();
      return;
    }
    const gap = avail - natural;
    if(gap < 2 || gap >= rowH) return;
    const base = Math.floor(avail / rows.length);
    let rem = avail - (base * rows.length);
    if(base <= 0) return;
    rows.forEach(tr => {
      const h = base + (rem > 0 ? 1 : 0);
      if(rem > 0) rem -= 1;
      tr.style.height = h + 'px';
      tr.querySelectorAll('td').forEach(td => { td.style.height = h + 'px'; });
    });
    table.classList.add('bo-tx-evenfill');
    table.style.height = (avail + (head ? Math.ceil(head.getBoundingClientRect().height) : 0)) + 'px';
    tableWrap.setAttribute('data-bo-autofit', '');
    if(tableWrap.scrollHeight > tableWrap.clientHeight){
      const over = tableWrap.scrollHeight - tableWrap.clientHeight;
      const shrink = Math.ceil(over / rows.length) || 1;
      rows.forEach(tr => {
        const h = Math.max(rowH, (parseFloat(tr.style.height) || base) - shrink);
        tr.style.height = h + 'px';
        tr.querySelectorAll('td').forEach(td => { td.style.height = h + 'px'; });
      });
    }
  }

  function scheduleEvenFill(){
    requestAnimationFrame(() => requestAnimationFrame(evenFillRowHeights));
  }

  function esc(v){
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  function creatorInitials(name){
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if(parts.length >= 2) return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
    return (String(name || 'PR').substring(0, 2) || 'PR').toUpperCase();
  }

  function typeClass(type){
    if(type === 'aggregator') return 'is-aggregator';
    if(type === 'transfer') return 'is-transfer';
    return '';
  }

  function typeIcon(type){
    if(type === 'aggregator') return 'bi-diagram-3';
    if(type === 'transfer') return 'bi-arrow-left-right';
    return 'bi-lightning-charge';
  }

  function statusLabel(s){
    if(s === 'maintenance') return 'Maintenance';
    if(s === 'suspended') return 'Suspended';
    return 'Active';
  }

  function pageButtons(current, total){
    total = Math.max(1, Number(total) || 1);
    current = Math.max(1, Math.min(Number(current) || 1, total));
    const pages = [];
    const add = n => { if(n >= 1 && n <= total && !pages.includes(n)) pages.push(n); };
    add(1);
    for(let n = current - 2; n <= current + 2; n++) add(n);
    add(total);
    pages.sort((a, b) => a - b);
    let html = '';
    html += '<button type="button" class="smart-page nav-text" data-page="' + Math.max(1, current - 1) + '" ' + (current <= 1 ? 'disabled' : '') + '>Previous</button>';
    let prev = 0;
    pages.forEach(n => {
      if(prev && n - prev > 1) html += '<span class="smart-page-ellipsis">…</span>';
      html += '<button type="button" class="smart-page ' + (n === current ? 'active' : '') + '" data-page="' + n + '" ' + (n === current ? 'aria-current="page"' : '') + '>' + n + '</button>';
      prev = n;
    });
    html += '<button type="button" class="smart-page nav-text" data-page="' + Math.min(total, current + 1) + '" ' + (current >= total ? 'disabled' : '') + '>Next</button>';
    return html;
  }

  function updateSyncLabel(){
    if(!syncLabel) return;
    const mins = Math.max(0, Math.floor((Date.now() - syncedAt) / 60000));
    const text = mins < 1 ? 'Synced just now' : ('Synced ' + mins + ' min ago');
    syncLabel.innerHTML = '<i class="bi bi-arrow-repeat" aria-hidden="true"></i> ' + text;
  }

  function currencyCode(value){
    const code = String(value ?? '').trim().toUpperCase();
    return /^[A-Z]{3}$/.test(code) ? code : '';
  }

  function activeCurrencyCodes(value){
    return [...new Set((Array.isArray(value) ? value : []).map(currencyCode).filter(Boolean))].sort();
  }

  function matchesCurrency(row, code){
    if(!code) return true;
    // Active means executable currency support, not merely the catalog/settlement label.
    // For inactive catalog rows, retain filtering by configured currency for maintenance review.
    return row.status === 'active' ? row.activeCurrencies.includes(code) : row.configuredCurrency === code;
  }

  function syncCurrencyOptions(){
    if(!currencyFilter) return;
    const current = currencyFilter.value;
    const codes = new Set(['MYR', 'SGD']);
    allRows.forEach(row => {
      const base = row.configuredCurrency;
      if(base) codes.add(base);
      row.activeCurrencies.forEach(code => codes.add(code));
    });
    // Keep the existing first option (including any translation applied by main-i18n).
    while(currencyFilter.options.length > 1) currencyFilter.remove(1);
    [...codes].sort().forEach(code => currencyFilter.add(new Option(code, code)));
    currencyFilter.value = codes.has(current) ? current : '';
    currencyFilter.dispatchEvent(new Event('bo:select-sync', {bubbles:true}));
    sizeProviderFilterSelects();
  }

  function updateCounts(rows){
    const total = rows.length;
    const active = rows.filter(r => r.status === 'active').length;
    const maintenance = rows.filter(r => r.status === 'maintenance').length;
    const suspended = rows.filter(r => r.status === 'suspended').length;
    const set = (id, v) => { const el = document.getElementById(id); if(el) el.textContent = v; };
    set('mpvCountAll', total);
    set('mpvCountActive', active);
    set('mpvCountMaintenance', maintenance);
    set('mpvCountSuspended', suspended);
    if(activeBadge) activeBadge.textContent = active + ' Active';
  }

  function applyFilters(){
    if(loadError) return;
    const q = (searchInput && searchInput.value || '').trim().toLowerCase();
    const type = typeFilter && typeFilter.value || '';
    const env = envFilter && envFilter.value || '';
    const currency = currencyCode(currencyFilter && currencyFilter.value);
    const currencyRows = allRows.filter(row => matchesCurrency(row, currency));
    updateCounts(currencyRows);
    filtered = currencyRows.filter(row => {
      if(statusPill !== 'all' && row.status !== statusPill) return false;
      if(type && row.type !== type) return false;
      if(env && row.env !== env) return false;
      if(q){
        const hay = [row.name, row.id, row.typeLabel, row.desc].join(' ').toLowerCase();
        if(!hay.includes(q)) return false;
      }
      return true;
    });
    filtered = mtsSort(filtered, SORT[sortKey], sortDir);
    currentPage = 1;
    render();
  }

  function render(){
    if(!tbody || loadError) return;
    pageSize = resolvePageSize();
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);
    currentPage = Math.max(1, Math.min(currentPage, totalPages));
    const start = (currentPage - 1) * pageSize;
    const rows = filtered.slice(start, start + pageSize);
    if(pageNoEl) pageNoEl.innerHTML = pageButtons(currentPage, totalPages);
    if(infoEl){
      infoEl.textContent = total
        ? ('Showing ' + (start + 1) + ' to ' + (start + rows.length) + ' of ' + total + ' providers')
        : 'Showing 0 to 0 of 0 providers';
    }
    if(!rows.length){
      resetEvenFill();
      tbody.innerHTML = '<tr><td colspan="7" class="mad-empty">No providers found.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(row => {
      const markCls = row.mark ? (' is-' + row.mark) : '';
      const rate = row.providerRate != null && row.providerRate !== ''
        ? (String(row.providerRate).endsWith('%') ? row.providerRate : (row.providerRate + '%'))
        : '—';
      return '<tr>' +
        '<td><div class="mpv-name"><span class="mpv-mark' + markCls + '">' + esc(row.initials || creatorInitials(row.name)) + '</span>' +
          '<div class="mpv-name-copy"><b>' + esc(row.name) +
          (row.verified ? ' <i class="bi bi-patch-check-fill mpv-verified" title="Verified"></i>' : '') +
          '</b>' + (row.desc ? '<small>' + esc(row.desc) + '</small>' : '') + '</div></div></td>' +
        '<td>' + esc(row.currency || '—') + (row.activeCurrencies.length && (row.activeCurrencies.length !== 1 || row.activeCurrencies[0] !== currencyCode(row.currency)) ? '<small class="mpv-active-currencies">Active: ' + esc(row.activeCurrencies.join(' / ')) + '</small>' : '') + '</td>' +
        '<td>' + esc(rate) + '</td>' +
        '<td>' + esc(row.settlement || '—') + '</td>' +
        '<td><span class="mpv-status is-' + esc(row.status) + '"><i></i>' + esc(statusLabel(row.status)) + '</span></td>' +
        '<td>' + esc(row.outstanding || '—') + '</td>' +
        '<td><div class="mpv-actions">' +
          '<a class="mad-icon-btn" href="main-provider-create.html?mode=edit&providerCode=' + encodeURIComponent(row.id || '') + '" title="Edit Provider" aria-label="Edit Provider"><i class="bi bi-pencil"></i></a>' +
        '</div></td>' +
      '</tr>';
    }).join('');
    scheduleEvenFill();
  }

  document.querySelectorAll('[data-mpv-status]').forEach(btn => {
    btn.addEventListener('click', () => {
      statusPill = btn.getAttribute('data-mpv-status') || 'all';
      document.querySelectorAll('[data-mpv-status]').forEach(b => {
        b.classList.toggle('is-active', b === btn);
      });
      applyFilters();
    });
  });

  {
    /* The table head is page content (an SPA swap brings a fresh one), so element listeners are enough. */
    const head = tbody && tbody.closest('table') ? tbody.closest('table').querySelector('thead') : null;
    mtsBind(head, (t, ty, fn) => t.addEventListener(ty, fn), key => {
      [sortKey, sortDir] = mtsNext(sortKey, sortDir, key);
      mtsSyncHeads(head, sortKey, sortDir);
      applyFilters();
    });
    mtsSyncHeads(head, sortKey, sortDir);
  }
  let searchTimer = null;
  searchInput && searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyFilters, 180);
  });
  searchInput && searchInput.addEventListener('keydown', e => {
    if(e.key === 'Enter'){ e.preventDefault(); applyFilters(); }
  });
  typeFilter && typeFilter.addEventListener('change', applyFilters);
  envFilter && envFilter.addEventListener('change', applyFilters);
  currencyFilter && currencyFilter.addEventListener('change', applyFilters);
  resetBtn && resetBtn.addEventListener('click', () => {
    if(searchInput) searchInput.value = '';
    if(typeFilter) typeFilter.value = '';
    if(envFilter) envFilter.value = '';
    if(currencyFilter) currencyFilter.value = '';
    [typeFilter, envFilter, currencyFilter].filter(Boolean).forEach(select => select.dispatchEvent(new Event('bo:select-sync', {bubbles:true})));
    statusPill = 'active';
    document.querySelectorAll('[data-mpv-status]').forEach(b => {
      b.classList.toggle('is-active', b.getAttribute('data-mpv-status') === 'active');
    });
    applyFilters();
  });

  pageNoEl && pageNoEl.addEventListener('click', e => {
    const b = e.target.closest('[data-page]');
    if(!b || b.disabled) return;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const n = Number(b.dataset.page);
    if(n >= 1 && n <= totalPages && n !== currentPage){
      currentPage = n;
      render();
    }
  });

  pageSizeEl && pageSizeEl.addEventListener('change', () => {
    autoPageSize = null;
    currentPage = 1;
    render();
  });

  window.addEventListener('resize', () => {
    if(!pageSizeEl || !isAutoPageSize(pageSizeEl.value)) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      autoPageSize = null;
      render();
    }, 120);
  });

  // export only
  exportBtn && exportBtn.addEventListener('click', () => {
    if(loadError) return;
    const csv = [['Provider', 'Currency', 'Provider Rate', 'Settlement', 'Status', 'Outstanding']]
      .concat(filtered.map(r => {
        const rate = r.providerRate != null && r.providerRate !== ''
          ? (String(r.providerRate).endsWith('%') ? r.providerRate : (r.providerRate + '%'))
          : '';
        return [r.name, r.currency || '', rate, r.settlement || '', statusLabel(r.status), r.outstanding || ''];
      }));
    const blob = new Blob([csv.map(row => row.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'providers.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
  });

  const CATEGORY_LABELS = {
    SLOT: 'Slot', LIVE: 'Live', SPORTS: 'Sports',
    FISH: 'Fishing', LOTTERY: 'Lottery', ESPORTS: 'E-Sports'
  };

  function markColor(code){
    const colors = ['teal', 'violet', 'amber', 'rose', 'slate'];
    let h = 0;
    const s = String(code || '');
    for(let i = 0; i < s.length; i++) h = (h + s.charCodeAt(i) * (i + 1)) % colors.length;
    return colors[h];
  }

  function consumeCreatedProvider(){
    let raw;
    try{ raw = sessionStorage.getItem('mpv_last_created'); }catch(e){ return; }
    if(!raw) return;
    try{ sessionStorage.removeItem('mpv_last_created'); }catch(e){}
    let data;
    try{ data = JSON.parse(raw); }catch(e){ return; }
    const code = String(data.code || '').toUpperCase();
    const name = String(data.name || '').trim();
    if(!code || !name || allRows.some(r => String(r.id || '').toUpperCase() === code)) return;
    const category = String(data.category || '');
    const percent = Number(data.percent);
    const currency = currencyCode(data.currency);
    const remark = String(data.remark || '');
    const rateLabel = Number.isInteger(percent) ? String(percent) : String(percent).replace(/\.?0+$/, '');
    allRows.unshift({
      id: code,
      name,
      initials: creatorInitials(name),
      mark: markColor(code),
      desc: remark || (CATEGORY_LABELS[category] || category),
      currency,
      configuredCurrency: currency,
      // A local created-row hint is not authoritative evidence of an active currency.
      activeCurrencies: [],
      providerRate: rateLabel,
      settlement: 'Monthly',
      status: 'active',
      outstanding: currency + '0',
      category,
      remark
    });
    syncedAt = Date.now();
  }

  function measureLabelWidth(text, reference){
    const canvas = measureLabelWidth._c || (measureLabelWidth._c = document.createElement('canvas'));
    const ctx = canvas.getContext('2d');
    if(!ctx) return String(text || '').length * 7;
    const cs = getComputedStyle(reference || document.body);
    ctx.font = [cs.fontStyle, cs.fontVariant, cs.fontWeight, cs.fontSize, cs.fontFamily].filter(Boolean).join(' ');
    return Math.ceil(ctx.measureText(String(text || '').trim()).width);
  }

  function sizeFilterSelect(select){
    if(!select || !select.options || !select.options.length) return;
    const wrap = select.closest('.rounded-select-wrap');
    const btn = wrap && wrap.querySelector('.rounded-select-btn');
    const ref = btn || select;
    const labels = Array.from(select.options).map(o => String(o.textContent || o.label || '').trim()).filter(Boolean);
    if(!labels.length) return;
    const widest = Math.max.apply(null, labels.map(label => measureLabelWidth(label, ref)));
    /* left pad 14 + right pad/chevron ~38 + breathing room 8 */
    const width = Math.max(120, widest + 60);
    if(wrap){
      wrap.style.setProperty('width', width + 'px', 'important');
      wrap.style.setProperty('min-width', width + 'px', 'important');
      wrap.style.setProperty('max-width', width + 'px', 'important');
      wrap.style.setProperty('flex', '0 0 ' + width + 'px', 'important');
      if(btn){
        btn.style.setProperty('width', width + 'px', 'important');
        btn.style.setProperty('min-width', width + 'px', 'important');
      }
      const menu = wrap.querySelector('.rounded-select-menu');
      if(menu){
        menu.style.setProperty('min-width', width + 'px', 'important');
        menu.style.setProperty('width', 'max-content', 'important');
      }
    }else{
      select.style.setProperty('width', width + 'px', 'important');
      select.style.setProperty('min-width', width + 'px', 'important');
    }
  }

  function sizeProviderFilterSelects(){
    sizeFilterSelect(typeFilter);
    sizeFilterSelect(envFilter);
    sizeFilterSelect(currencyFilter);
  }

  if(window.BO_SEG_BOUNCE){
    window.BO_SEG_BOUNCE.mountAll();
  }

  async function api(path){
    const base=String((window.API_CONFIG&&window.API_CONFIG.BASE_URL)||'').replace(/\/$/,'');
    if(!base) throw Error('API base URL is not configured');
    const r=await fetch(base+path,{headers:{...BO_AUTH.authHeader(),'X-Brand-Id':'1'},cache:'no-store'});
    const j=await r.json().catch(()=>({}));
    if(!r.ok||j.status==='error') throw Error(j.message||'Request failed');
    return j.data??j;
  }
  function listOf(d){ return Array.isArray(d)?d:(d.rows||d.items||d.content||d.list||d.providers||[]); }
  function providerKey(x){ return String(x.code??x.providerCode??x.id??x.providerId??'').toUpperCase(); }
  function settlementKey(x){ return String(x.counterpartyKey??x.providerCode??x.providerId??'').toUpperCase(); }
  function currencyOf(x){ return String(x.currency??x.defaultCurrency??x.settlementCurrency??'MYR').toUpperCase(); }
  function providerStatus(x){
    const raw=String(x.status??(x.enabled===false?0:x.enabled)??1).toLowerCase();
    if(raw==='maintenance'||raw==='2') return 'maintenance';
    if(raw==='suspended'||raw==='disabled'||raw==='0'||raw==='false') return 'suspended';
    return 'active';
  }
  async function loadProviders(){
    if(tbody) tbody.innerHTML='<tr><td colspan="7" class="mad-empty">Loading providers...</td></tr>';
    try{
      const now=new Date(), month=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
      const from=month+'-01', to=new Date(now.getFullYear(),now.getMonth()+1,0).toISOString().slice(0,10);
      // MAIN/Boss provider overview must use MAIN reporting data. Do not fall back to
      // /admin/game-provider/list because that endpoint is protected by the separate
      // game_provider permission used by provider configuration screens.
      // Provider directory is the source of truth for the Provider tab. The settlement
      // report only contains providers that have report activity, so using it as the
      // directory incorrectly reduced the list (for example 15 instead of all 31).
      // All three reads are independent. They used to run one after another, so this
      // tab paid the sum of all API latencies. Run them concurrently and keep the same
      // fallback behavior for the optional report/settlement summaries.
      const [directoryRaw, providerReport, settlementSummary]=await Promise.all([
        api('/admin/main/provider-directory?includeCurrencySupport=true'),
        api('/admin/main/reports/provider-settlement?from='+encodeURIComponent(from)+'&to='+encodeURIComponent(to)).catch(()=>({providers:[]})),
        api('/admin/main/settlements/provider-summary').catch(()=>({providers:[]}))
      ]);
      const providersData=listOf(directoryRaw);
      if(providersData.some(x => !Array.isArray(x.activeCurrencies))) throw Error('Provider currency data unavailable. Update the API and reload.');
      const reportByProvider=new Map(listOf(providerReport&&providerReport.providers||[]).map(x=>[providerKey(x),x]));
      // Provider overview is a summary of the real settlement ledger, not a second
      // independent balance. Include open balances from every settlement month so an
      // August balance still appears in September until it is paid/waived/carried.
      const settlementByProvider=new Map();
      listOf(settlementSummary&&settlementSummary.providers||[]).forEach(x=>{
        const k=providerKey(x); if(!k)return;
        const a=settlementByProvider.get(k)||[]; a.push(x); settlementByProvider.set(k,a);
      });
      allRows=listOf(providersData).map(x=>{
        const key=providerKey(x), report=reportByProvider.get(key)||{}, related=settlementByProvider.get(key)||[];
        const cur=currencyOf(x)||currencyOf(report);
        const sameCurrency=related.filter(r=>currencyOf(r)===cur);
        const collect=sameCurrency.reduce((n,r)=>n+Number(r.collectOutstanding||0),0);
        const pay=sameCurrency.reduce((n,r)=>n+Number(r.payOutstanding||0),0);
        const net=collect-pay, outstanding=Math.abs(net);
        let settlement='—';
        if(collect>0||pay>0){
          if(net>0) settlement='To Collect '+cur+' '+outstanding.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
          else if(net<0) settlement='To Pay '+cur+' '+outstanding.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
          else settlement='Settled';
        }
        const rate=x.providerRate??x.rate??x.settlementRate??x.settlementCostPercent??x.costPercent??x.defaultChargePercent??report.upstreamCostPercent??'';
        return {settleNet:(collect>0||pay>0)?net:null,outstandingNum:outstanding,id:key||x.id,name:x.name||x.providerName||report.providerName||key||'Provider',initials:(key||x.name||'PR').slice(0,2),desc:x.description||((c=>CATEGORY_LABELS[String(c||'').toUpperCase()]||c)(x.category||x.providerType))||'',currency:cur,configuredCurrency:currencyCode(x.currency??x.defaultCurrency??x.settlementCurrency),activeCurrencies:activeCurrencyCodes(x.activeCurrencies),providerRate:rate,settlement,status:providerStatus(x),outstanding:cur+' '+outstanding.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}),type:String(x.type||x.providerType||'direct').toLowerCase(),typeLabel:x.type||x.providerType||'Direct',env:String(x.environment||x.env||'production').toLowerCase(),verified:true};
      });
      consumeCreatedProvider(); syncedAt=Date.now(); syncCurrencyOptions(); applyFilters(); updateSyncLabel();
    }catch(e){ loadError=true; allRows=[]; filtered=[]; updateCounts([]); if(tbody)tbody.innerHTML='<tr><td colspan="7" class="mad-empty text-danger">'+esc(e.message)+'</td></tr>'; if(infoEl)infoEl.textContent='Unable to load providers'; return false; }
    return true;
  }

  BO_AUTH.requireLogin();
  loadProviders().then(loaded => requestAnimationFrame(() => {
    if(loaded && pageSizeEl && isAutoPageSize(pageSizeEl.value)){
      autoPageSize = null;
      currentPage = 1;
      render();
    }
  }));
  updateSyncLabel();
  sizeProviderFilterSelects();
  requestAnimationFrame(sizeProviderFilterSelects);
  setTimeout(sizeProviderFilterSelects, 0);
  setTimeout(sizeProviderFilterSelects, 50);
  setTimeout(sizeProviderFilterSelects, 200);

  const filtersRoot = document.querySelector('.mad-filters');
  if(filtersRoot && typeof MutationObserver !== 'undefined'){
    const mo = new MutationObserver(function(){ sizeProviderFilterSelects(); });
    mo.observe(filtersRoot, { childList: true, subtree: true });
  }

  /* main-provider-report.js already stores this timer in a window slot and clears the previous
     one; this file did not, and it is page-private - so the router re-runs it on every entry and
     each entry left another 15s interval running against detached nodes for the rest of the
     session. Same one-slot shape as its sibling. */
  if(window.__boProviderDetailSyncTimer) clearInterval(window.__boProviderDetailSyncTimer);
  window.__boProviderDetailSyncTimer=setInterval(updateSyncLabel, 15000);
})();
