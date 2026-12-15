(function(){
  function pageButtons(current,total){
    // The house ladder (access-control-listing.js -> boAc.pageButtons): First,
    // "Previous page", numbered rungs, "Next page", Last — the same anatomy every
    // other listing renders, from one implementation instead of a copy per page.
    if (window.boAc && boAc.pageButtons) return boAc.pageButtons(current, total);
    return '<button type="button" class="smart-page" data-page="' + current + '" aria-current="page">' + current + '</button>';
  }

  const tbody = document.getElementById('adminTableBody');
  const mobileCards = document.getElementById('adminMobileCards');
  const editModal = document.getElementById('adminEditModal');
  const editForm = document.getElementById('editAdminForm');
  const searchInput = document.getElementById('adminSearchInput');
  const cancelBtn = document.getElementById('cancelCreateAdminBtn');
  const exportBtn = document.getElementById('exportAdminBtn');
  const pageSizeEl = document.getElementById('adminPageSize');
  const prevBtn = document.getElementById('adminPrevPage');
  const nextBtn = document.getElementById('adminNextPage');
  const pageNoEl = document.getElementById('adminPager');
  const infoEl = document.getElementById('adminTableInfo');
  const countBadge = document.getElementById('adminCountBadge');
  const tr = s => (window.MainI18n && typeof window.MainI18n.translate === 'function') ? window.MainI18n.translate(s) : s;
  const selectAll = document.getElementById('adminSelectAll');
  let editingId = null;
  let roleMap = {};
  let allAdmins = [];
  let filteredAdmins = [];
  let currentPage = 1;

  /* The status filter is a pill group now (Active / Disabled / All) instead of the
     strip's Status select. `statusTerm` is the whole of that control's state, and its
     values are the ones the shared pill recipe already speaks — `active` /
     `suspended` / `all` — so the dots, the cream frame and the dark-theme colours all
     come from `bo-charcoal-shell.css` rather than from a second copy here. */
  let statusTerm = 'active';

  function statusPills(){
    return document.querySelectorAll('.ac-status-pills [data-mad-status]');
  }

  /* A row is `active` or `suspended` (the table calls the second one Disabled). One
     vocabulary for the attribute on both sides, so filtering is a string compare. */
  function rowStatus(row){
    return Number(row.status == null ? 1 : row.status) === 1 ? 'active' : 'suspended';
  }

  function syncStatusPills(){
    statusPills().forEach(function(btn){
      const on = btn.getAttribute('data-mad-status') === statusTerm;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function wireStatusPills(){
    const buttons = statusPills();
    if(!buttons.length) return;
    buttons.forEach(function(btn){
      btn.addEventListener('click', function(){
        statusTerm = btn.getAttribute('data-mad-status') || 'all';
        syncStatusPills();
        applyFilters();
      });
    });
    syncStatusPills();
  }

  // Defensive initial state: neither Create nor Edit modal may open by itself.
  [document.getElementById('adminCreateModal'), editModal].forEach(function(modal){
    if(modal){ modal.classList.remove('show'); modal.setAttribute('aria-hidden','true'); }
  });
  document.body.classList.remove('modal-open');

  function setStatus(el, message, type){
    if(!el) return;
    el.textContent = message || '';
    el.className = 'upload-status mb-3 ' + (type || '');
  }

  function dt(value){
    if(!value) return '-';
    try{
      const d = new Date(value);
      if(isNaN(d.getTime())) return String(value).replace('T',' ').replace(/\.\d+.*$/,'');
      const pad = n => String(n).padStart(2,'0');
      return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
    }catch(e){ return String(value || '-'); }
  }

  /* The date in the cell, the time on hover (`boAc.dtCell`, the member listing's own pattern).
     This used to stack the two with a `<br>`, which made every row two lines tall for a column
     that only needs the day. Falls back to the plain stamp if the shared helper is absent. */
  function dateCell(value){
    return (window.boAc && boAc.dtCell) ? boAc.dtCell(dt(value)) : dt(value);
  }

  function esc(value){
    return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  function initials(row){
    const name = String(row.displayName || row.username || 'A').trim();
    return (name.substring(0,2) || 'AD').toUpperCase();
  }

  /* Owner picked list option A: role pills coloured by kind, last login as "Today 14:22" / "6 days ago" with a
     recency dot, created date with its creator underneath, labelled Edit | Delete. Words sit in their own spans
     so main-i18n can translate them. */
  function roleKind(name){
    const n = String(name||'').toLowerCase();
    return n.includes('super') ? 'su' : n.includes('master') ? 'ma' : n.includes('design') ? 'de' : (n.includes('main') || n.includes('owner')) ? 'mc' : 'cu';
  }
  /* Last Login / Created show the day; the time is on hover (dateCell -> boAc.dtCell, the listing pattern).
     Last Login keeps its recency dot: green today, amber within 7 days, grey older or never. */
  function loginCell(value){
    if(!value) return '<span class="adl-day"><span class="adl-dot is-old"></span><span>Never</span></span>';
    const d = new Date(value);
    const days = isNaN(d.getTime()) ? 99 : Math.floor((new Date(new Date().toDateString()) - new Date(d.toDateString())) / 864e5);
    return '<span class="adl-day"><span class="adl-dot '+(days <= 0 ? 'is-today' : days < 7 ? 'is-week' : 'is-old')+'"></span>'+dayCell(value)+'</span>';
  }
  /* Day in the cell, time in the hover tip. Written here rather than through boAc.dtCell: on a page swap this
     script renders before access-control-listing.js has defined boAc, and the cell fell back to the full stamp.
     The tip itself (.bo-tx-datetime[data-tip]) is bound at document level by that script. */
  function dayCell(value){
    if(!value) return '<span class="adl-muted">-</span>';
    const full = dt(value), m = String(full).match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}(?::\d{2})?)/);
    return m ? '<span class="bo-tx-datetime" tabindex="0" data-tip="'+esc(m[2])+'">'+esc(m[1])+'</span>' : esc(full);
  }
  function createdBy(row){
    const by = row.createdByName || row.createdByUsername || row.createdBy || row.creator;
    return by && String(by).trim() !== '-' ? '<span class="adl-by">'+esc(by)+'</span>' : '<span class="adl-muted">-</span>';
  }
  function roleName(row){
    return roleMap[String(row.roleId)] || row.roleName || row.role || (Number(row.roleId) === 1 ? 'Super Admin' : 'Admin');
  }

  async function apiJson(url, options){
    const res = await fetch(url, options || {});
    const json = await res.json().catch(() => ({}));
    if(!res.ok || json.status === 'error') throw new Error(json.message || 'Request failed');
    return json;
  }

  async function loadRoles(brandId){
    try{
      const current=BO_AUTH.user()||{};
      const headers={...BO_AUTH.authHeader()};
      if(brandId) headers['X-Brand-Id']=String(brandId);
      const json = await apiJson(BO_AUTH.roleListUrl(), {headers});
      let rows = Array.isArray(json.data) ? json.data : [];
      if(Number(current.brandId||current.adminBrandId||0)>0&&String(current.roleType||'').toUpperCase()!=='ROOT'&&!(String(current.roleType||'').toUpperCase()==='MASTER'&&Number(current.brandId)===1)){
        rows=rows.filter(r=>r.assignable===true&&Number(r.status)===1);
      }else if(current.rootAdmin){
        rows = brandId ? rows.filter(r=>Number(r.brandId)===Number(brandId) && !['MASTER','ROOT'].includes(String(r.roleType||'').toUpperCase())) : rows.filter(r=>r.brandId==null && String(r.roleType||'').toUpperCase()==='MASTER');
      }else{
        rows = rows.filter(r=>!['MASTER','ROOT'].includes(String(r.roleType||'CUSTOM').toUpperCase()));
      }
      roleMap = Object.assign(roleMap, Object.fromEntries(rows.map(r=>[String(r.id),r.name||r.code])));
      const html = rows.map(r => '<option value="'+esc(r.id)+'">'+esc(r.name || r.code)+(r.roleType==='BRAND_OWNER'?' (Owner)':'')+'</option>').join('') || '<option value="">No role available for this selection</option>';
      ['newAdminRole','editAdminRole'].forEach(id => { const el=document.getElementById(id); if(el) el.innerHTML = html; });
      const pg = document.getElementById('newAdminPermissionGroup'); if(pg) pg.innerHTML = '<option value="">Select permission group (optional)</option>' + html;
      return rows;
    }catch(e){
      ['newAdminRole','editAdminRole'].forEach(id => { const el=document.getElementById(id); if(el) el.innerHTML = '<option value="">Unable to load roles</option>'; });
      return [];
    }
  }

  function updateStats(rows){
    const total = rows.length;
    const active = rows.filter(r => Number(r.status) === 1).length;
    const disabled = total - active;
    const today = new Date().toISOString().slice(0,10);
    const loginToday = rows.filter(r => String(r.lastLoginAt || r.lastLogin || '').slice(0,10) === today).length;
    const set = (id,val) => { const el=document.getElementById(id); if(el) el.textContent = val; };
    set('adminStatTotal', total);
    set('adminStatActive', active);
    set('adminStatDisabled', disabled);
    set('adminStatLoginToday', loginToday);
    /* The pills count the whole roster, not the current view — the same numbers the
       metric cards above them carry, so the two can never disagree. */
    set('adminCountAll', total);
    set('adminCountActive', active);
    set('adminCountDisabled', disabled);
  }

  /* Column sort over the WHOLE list (report-table-sort.js only reorders the rows on screen, and reads the
     Admin cell's text, which starts with the avatar initials - it sorted t2 / admin / spin by "T2 / SU / SP").
     Text compares case-insensitively with digit runs as numbers (admin2 before admin10); numbers come
     before letters: ascending 0..9 then a..z, descending z..a then 9..0. Empty values go last. */
  let sortState = null; /* { col, dir } */
  const SORT_KEYS = {
    1: row => row.displayName || row.username,
    2: row => roleName(row),
    3: row => rowStatus(row),
    4: row => row.lastLoginAt || row.lastLogin || row.loginAt,
    5: row => row.createdAt || row.created_at,
    6: row => row.createdByName || row.createdByUsername || row.createdBy || row.creator
  };
  function charRank(ch){ return /[0-9]/.test(ch) ? 2 : (/[a-z]/i.test(ch) || ch.toLowerCase() !== ch.toUpperCase() ? 3 : 1); }
  function compareText(a, b){
    a = String(a).toLowerCase(); b = String(b).toLowerCase();
    let i = 0, j = 0;
    while(i < a.length && j < b.length){
      const ca = a[i], cb = b[j];
      if(/[0-9]/.test(ca) && /[0-9]/.test(cb)){
        let ei = i, ej = j;
        while(ei < a.length && /[0-9]/.test(a[ei])) ei++;
        while(ej < b.length && /[0-9]/.test(b[ej])) ej++;
        const na = Number(a.slice(i, ei)), nb = Number(b.slice(j, ej));
        if(na !== nb) return na < nb ? -1 : 1;
        i = ei; j = ej; continue;
      }
      const ra = charRank(ca), rb = charRank(cb);
      if(ra !== rb) return ra < rb ? -1 : 1;
      if(ca !== cb) return ca.localeCompare(cb);
      i++; j++;
    }
    return (a.length - i) - (b.length - j);
  }
  function sortAdmins(list){
    if(!sortState || !SORT_KEYS[sortState.col]) return list;
    const key = SORT_KEYS[sortState.col], dir = sortState.dir === 'desc' ? -1 : 1;
    const blank = v => v == null || String(v).trim() === '' || String(v).trim() === '-';
    return list.slice().sort((x, y) => {
      const a = key(x), b = key(y);
      if(blank(a) || blank(b)) return blank(a) === blank(b) ? 0 : (blank(a) ? 1 : -1);
      return compareText(a, b) * dir;
    });
  }
  function syncSortHead(){
    document.querySelectorAll('#adminTableBody')[0]?.closest('table')?.querySelectorAll('thead th').forEach((th, i) => {
      const on = !!sortState && sortState.col === i;
      th.classList.toggle('is-sorted', on);
      th.classList.toggle('is-asc', on && sortState.dir === 'asc');
      th.classList.toggle('is-desc', on && sortState.dir === 'desc');
      if(th.hasAttribute('aria-sort') || on) th.setAttribute('aria-sort', on ? (sortState.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    });
  }
  function onSortHead(e){
    if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    const th = e.target.closest && e.target.closest('th');
    if(!th) return;
    /* This page owns its sort: keep the shared report sorter (bound on the <table>) from re-sorting the page on screen. */
    e.stopPropagation();
    const col = th.cellIndex;
    if(!SORT_KEYS[col]) return;
    e.preventDefault();
    sortState = sortState && sortState.col === col ? { col, dir: sortState.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: 'asc' };
    filteredAdmins = sortAdmins(filteredAdmins);
    currentPage = 1;
    syncSortHead();
    renderAdmins();
  }
  /* Small screens: the table keeps 1240px (admin-user-list.css) and its frame slides sideways. Touch and
     trackpads scroll natively; a mouse press on a row (not a button, link, checkbox or the heading) that moves
     more than 4px pans it, and the click that ends a drag is swallowed. Bound once per frame element (a page
     swap brings a new one). Same pattern as User Management (member-management.js bindMemberTableDrag). */
  (function bindAdminTableDrag(){
    const wrap = tbody && tbody.closest('.table-wrap');
    if(!wrap || wrap.dataset.adlDrag === '1') return;
    wrap.dataset.adlDrag = '1';
    const interactive = 'a,button,input,select,textarea,label,[role="button"]';
    let down=false, moved=false, startX=0, startLeft=0, pid=null, suppressUntil=0;
    const can = () => wrap.scrollWidth > wrap.clientWidth + 1;
    const sync = () => wrap.classList.toggle('adl-can-hscroll', can());
    wrap.addEventListener('pointerdown', e => {
      if(e.pointerType === 'touch' || (e.button != null && e.button !== 0) || !can()) return;
      if(e.target.closest(interactive) || e.target.closest('thead')) return;
      down=true; moved=false; startX=e.clientX; startLeft=wrap.scrollLeft; pid=e.pointerId;
    });
    wrap.addEventListener('pointermove', e => {
      if(!down) return;
      const dx = e.clientX - startX;
      if(!moved){
        if(Math.abs(dx) <= 4) return;
        moved = true;
        try{ wrap.setPointerCapture(pid); }catch(_){}
        try{ window.getSelection()?.removeAllRanges(); }catch(_){}
        wrap.classList.add('is-hdrag');
      }
      wrap.scrollLeft = startLeft - dx;
      e.preventDefault();
    });
    const up = () => { if(!down) return; down=false; if(moved) suppressUntil = performance.now() + 300; moved=false; wrap.classList.remove('is-hdrag'); };
    ['pointerup','pointercancel','lostpointercapture'].forEach(t => wrap.addEventListener(t, up));
    wrap.addEventListener('click', e => { if(performance.now() > suppressUntil) return; suppressUntil=0; e.preventDefault(); e.stopPropagation(); }, true);
    if(typeof ResizeObserver === 'function'){ const ro = new ResizeObserver(sync); ro.observe(wrap); const t = wrap.querySelector('table'); if(t) ro.observe(t); }
    sync();
  })();
  const adminHead = tbody && tbody.closest('table') && tbody.closest('table').querySelector('thead');
  if(adminHead){ adminHead.addEventListener('click', onSortHead); adminHead.addEventListener('keydown', onSortHead); }

  function applyFilters(){
    const q = (searchInput && searchInput.value || '').trim().toLowerCase();
    const status = statusTerm;
    filteredAdmins = allAdmins.filter(row => {
      const hay = [row.username, row.displayName, roleName(row)].join(' ').toLowerCase();
      if(q && !hay.includes(q)) return false;
      if(status !== 'all' && rowStatus(row) !== status) return false;
      return true;
    });
    filteredAdmins = sortAdmins(filteredAdmins);
    currentPage = 1;
    renderAdmins();
  }

  /* `-` (fit) rounds down to whole rows, which leaves a seam under the last row (up to one row tall).
     Share that seam across the shown rows, the way User Management does (member-management.js
     evenFillRowHeights). The stretch is cleared before every render, so fitRows() always measures
     natural rows. */
  function resetAdminFill(){
    if(!tbody) return;
    tbody.querySelectorAll('tr').forEach(tr => {
      if(!tr.style.height) return;
      tr.style.height = '';
      tr.querySelectorAll('td').forEach(td => { td.style.height = ''; });
    });
  }
  function fillAdminRows(){
    resetAdminFill();
    const wrap = tbody && tbody.closest('.table-wrap');
    if(!wrap || !window.boAc || String(pageSizeEl && pageSizeEl.value) !== boAc.FIT) return;
    const rows = [...tbody.querySelectorAll('tr')].filter(tr => tr.cells.length > 1 && tr.getClientRects().length);
    if(!rows.length) return;
    const head = wrap.querySelector('thead');
    const avail = Math.floor(wrap.clientHeight) - (head ? Math.ceil(head.getBoundingClientRect().height) : 0);
    const natural = rows.reduce((sum, tr) => sum + tr.getBoundingClientRect().height, 0);
    const gap = Math.floor(avail - natural);
    /* Only a seam: a gap of a whole row means the page is short of rows (the last page), not short of height. */
    if(gap < 2 || gap >= natural / rows.length) return;
    let rem = gap;
    rows.forEach((tr, i) => {
      const add = Math.floor(gap / rows.length) + (i < gap % rows.length ? 1 : 0);
      rem -= add;
      const h = tr.getBoundingClientRect().height + add;
      tr.style.height = h + 'px';
      tr.querySelectorAll('td').forEach(td => { td.style.height = h + 'px'; });
    });
    if(wrap.scrollHeight > wrap.clientHeight) resetAdminFill(); /* never trade the seam for a scrollbar */
  }

  function renderAdmins(){
    if(!tbody) return;
    resetAdminFill();
    // `-` (the default) fits the panel; `All` shows every row (boAc, see
    // access-control-listing.js — the app-wide page-size contract).
    const rawSize = pageSizeEl && pageSizeEl.value;
    const pageSize = window.boAc ? boAc.resolve(rawSize, document.querySelector('.table-card'))
                                 : (Number(rawSize) > 0 ? Number(rawSize) : 10);
    const total = filteredAdmins.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    // `-` means "fit the panel": the count needs a painted row to measure, so the
    // first render after the rows arrive re-runs once with the measured fit.
    if (window.boAc && String(rawSize) === boAc.FIT && !renderAdmins._refit && total) {
      const fitted = boAc.resolve(rawSize, document.querySelector('.table-card'));
      if (fitted !== pageSize) { renderAdmins._refit = true; renderAdmins(); renderAdmins._refit = false; return; }
    }
    currentPage = Math.max(1, Math.min(currentPage, totalPages));
    const start = (currentPage - 1) * pageSize;
    const rows = filteredAdmins.slice(start, start + pageSize);
    if(countBadge) countBadge.textContent = total + ' ' + tr(total === 1 ? 'Account' : 'Accounts');
    if(pageNoEl) pageNoEl.innerHTML = pageButtons(currentPage, totalPages);
    if(infoEl) infoEl.textContent = total ? ('Showing '+(start+1)+' to '+(start+rows.length)+' of '+total+' entries') : 'Showing 0 to 0 of 0 entries';
    if(prevBtn) prevBtn.disabled = currentPage <= 1;
    if(nextBtn) nextBtn.disabled = currentPage >= totalPages;
    if(!rows.length){
      tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4">No admin found.</td></tr>';
      if(mobileCards) mobileCards.innerHTML = '';
      return;
    }
    const currentId = Number((BO_AUTH.user() || {}).id);
    tbody.innerHTML = rows.map(row => {
      const active = Number(row.status) === 1;
      const current = Number(row.id) === currentId;
      const viewer = BO_AUTH.user() || {};
      const viewerRoot = viewer.rootAdmin === true || Number(viewer.rootAdmin) === 1 || String(viewer.roleType||'').toUpperCase() === 'ROOT' || (Number(viewer.id)===1 && viewer.brandId==null);
      const protectedRoot = (Number(row.id) === 1 && !viewerRoot)||row.canEditAdmin===false;
      const role = roleName(row), kind = roleKind(role);
      return '<tr class="'+(current?'adl-me':'')+'">'+
        '<td class="admin-check-col"><input type="checkbox" class="admin-row-check" value="'+esc(row.id)+'"></td>'+
        '<td><div class="admin-cell-user adl-who"><span class="admin-avatar'+(kind==='su'?' is-su':'')+'">'+esc(initials(row))+'</span><div class="adl-name"><b>'+esc(row.displayName || row.username || '-')+'</b>'+(current?'<span class="adl-you">You</span>':'')+(row.displayName && row.displayName !== row.username ? '<small>'+esc(row.username)+'</small>' : '')+'</div></div></td>'+
        '<td><span class="adl-role is-'+kind+'">'+(kind==='su'?'<i class="bi bi-star-fill" aria-hidden="true"></i>':'')+'<span>'+esc(role)+'</span></span></td>'+
        '<td><span class="admin-status-pill '+(active?'active':'disabled')+'"><i></i>'+(active?'Active':'Disabled')+'</span></td>'+
        '<td>'+loginCell(row.lastLoginAt || row.lastLogin || row.loginAt)+'</td>'+
        '<td>'+dayCell(row.createdAt || row.created_at)+'</td>'+
        '<td>'+createdBy(row)+'</td>'+
        '<td><div class="user-row-actions admin-actions">'+(protectedRoot?'<span class="adl-protected" title="Account protected or outside your delegated authority"><i class="bi bi-lock-fill" aria-hidden="true"></i><span>Protected</span></span>':'<span class="adl-acts"><a class="adl-act admin-edit-btn" data-bo-ui-skip title="Edit" href="admin-user-create.html?id='+esc(row.id)+'"><i class="bi bi-pencil" aria-hidden="true"></i><span>Edit</span></a><button class="adl-act is-del admin-delete-btn" data-bo-ui-skip title="Delete" type="button" data-id="'+esc(row.id)+'"><i class="bi bi-trash3" aria-hidden="true"></i><span>Delete</span></button></span>')+'</div></td>'+
      '</tr>';
    }).join('');
    if(mobileCards){
      mobileCards.innerHTML = rows.map(row => { const viewer=BO_AUTH.user()||{}; const viewerRoot=viewer.rootAdmin===true||Number(viewer.rootAdmin)===1||String(viewer.roleType||'').toUpperCase()==='ROOT'||(Number(viewer.id)===1&&viewer.brandId==null); const protectedRoot=(Number(row.id)===1&&!viewerRoot)||row.canEditAdmin===false; return '<div class="member-card admin-mobile-card"><div class="member-card-head"><h3>'+esc(row.username)+'</h3><span class="admin-status-pill '+(Number(row.status)===1?'active':'disabled')+'"><i></i>'+(Number(row.status)===1?'Active':'Disabled')+'</span></div><div class="member-grid"><span>Display Name</span><b>'+esc(row.displayName || '-')+'</b><span>Role</span><b>'+esc(roleName(row))+'</b><span>Created</span><b>'+esc(dt(row.createdAt || row.created_at))+'</b><span>Created By</span><b>'+esc(row.createdByName || row.createdByUsername || row.createdBy || row.creator || '-')+'</b></div><div class="admin-mobile-actions">'+(protectedRoot?'<span class="status-pill active">Protected</span>':'<a class="clean-btn primary admin-edit-btn" href="admin-user-create.html?id='+esc(row.id)+'">Edit</a>' + '<button class="clean-btn danger admin-delete-btn" data-id="'+esc(row.id)+'">Delete</button>')+'</div></div>'; }).join('');
    }
  // settled after the paint: `-` is verified on real rows, not the placeholder
  // one post-paint verification pass so `-` is exact (see access-control-listing.js)
  if (window.boAc && boAc.settle) boAc.settle(document.querySelector('.table-card'), renderAdmins);
  /* After settle's frame: settle may still drop a row; the fill measures the final page. */
  requestAnimationFrame(() => requestAnimationFrame(fillAdminRows));
  }

  async function loadBrandOptions(){
    const newSel=document.getElementById('newAdminBrand'), editSel=document.getElementById('editAdminBrand');
    if(!newSel&&!editSel)return;
    const user=BO_AUTH.user()||{};
    if((Number(user.brandId||user.adminBrandId||0)>0&&String(user.roleType||'').toUpperCase()!=='ROOT'&&!(String(user.roleType||'').toUpperCase()==='MASTER'&&Number(user.brandId)===1))||!user.masterAdmin){
      const bid=user.brandId||''; const label='Current Branding'+(bid?' (#'+bid+')':'');
      const html='<option value="'+esc(bid)+'">'+esc(label)+'</option>';
      if(newSel){newSel.innerHTML=html;newSel.disabled=true;} if(editSel){editSel.innerHTML=html;editSel.disabled=true;}
      await loadRoles(bid); return;
    }
    try{
      const r=await fetch(API_CONFIG.BASE_URL+(API_CONFIG.ENDPOINTS.BRAND_LIST||'/admin/brands'),{headers:{...BO_AUTH.authHeader()}});const j=await r.json();const rows=Array.isArray(j.data)?j.data:[];
      const html=(user.rootAdmin?'<option value="">Platform Master Account</option>':'<option value="">Select Branding</option>')+rows.map(x=>'<option value="'+x.id+'">'+esc(x.name||x.code)+' (#'+x.id+')</option>').join('');
      if(newSel)newSel.innerHTML=html;if(editSel)editSel.innerHTML=html;
      const active=(window.BO_BRAND&&BO_BRAND.activeId?BO_BRAND.activeId():1); if(newSel&&rows.some(x=>Number(x.id)===Number(active))&&!user.rootAdmin)newSel.value=String(active);
      await loadRoles(newSel&&newSel.value?Number(newSel.value):(user.rootAdmin?null:active));
    }catch(e){}
  }

  async function loadAdmins(){
    if(!tbody) return;
    tbody.innerHTML = '<tr><td colspan="8">Loading admin accounts...</td></tr>';
    try{
      const json = await apiJson(BO_AUTH.adminListUrl(), {headers: {...BO_AUTH.authHeader()}});
      allAdmins = Array.isArray(json.data) ? json.data : [];
      updateStats(allAdmins);
      filteredAdmins = sortAdmins(allAdmins.slice());
      renderAdmins();
    }catch(err){
      tbody.innerHTML = '<tr><td colspan="8" class="text-danger">'+esc(err.message || 'Load admin failed')+'</td></tr>';
    }
  }

  /* Create Admin moved to its own page (admin-user-create.html). The modal, its
     submit handler and its open/close wiring moved with it; this page edits only. */

  /* Edit Admin moved to its own page (admin-user-create.html?id=N): the modal,
     its prefill and its submit handler all went with it. */
  /* Delegated, and therefore registered at file scope - but this file is page-private, so the
     router runs it again on every entry and each run added another copy of the handler to a
     document that outlives the frame (measured: admin-user.js:264 +1 listener per entry). One
     slot on window, the pattern SPA.md gives for document-level bindings: replace, not stack. */
  if(window.__boAdminDeleteClick) document.removeEventListener('click',window.__boAdminDeleteClick);
  window.__boAdminDeleteClick=function(e){
    const del = e.target.closest && e.target.closest('.admin-delete-btn');
    if(del){
      const id=Number(del.dataset.id||0);
      const currentId=Number((BO_AUTH.user()||{}).id||0);
      if(!id){ BO_DIALOG.alert('Missing admin ID'); return; }
      const viewer=BO_AUTH.user()||{}; const viewerRoot=viewer.rootAdmin===true||Number(viewer.rootAdmin)===1||String(viewer.roleType||'').toUpperCase()==='ROOT'||(Number(viewer.id)===1&&viewer.brandId==null);
      if(id===1&&!viewerRoot){ BO_DIALOG.alert('Root admin account is protected.'); return; }
      if(id===currentId){ BO_DIALOG.alert('You cannot delete the admin account currently logged in.'); return; }
      (async()=>{
        if(!(await BO_DIALOG.confirm('Delete this administrator account?', {title:'Delete Administrator',confirmText:'Delete'}))) return;
        try{ const json=await apiJson(BO_AUTH.adminDeleteUrl(id),{method:'POST',headers:{...BO_AUTH.authHeader()}}); await BO_DIALOG.alert(json.message||'Admin deleted successfully'); await loadAdmins(); }
        catch(err){ await BO_DIALOG.alert(err.message||'Delete admin failed'); }
      })();
      return;
    }
    const toggle = e.target.closest && e.target.closest('[data-toggle-password]');
    if(toggle){ const id = toggle.getAttribute('data-toggle-password'); const input = document.getElementById(id); if(input){ input.type = input.type === 'password' ? 'text' : 'password'; } }
  };
  document.addEventListener('click',window.__boAdminDeleteClick);

  /* The edit form lives on admin-user-create.html?id=N now. */

  // No Reset / Search in the strip any more: the field drives the filter. Text
  // waits out a 400ms debounce (the report family's value). Enter still commits
  // immediately. The Role select went with its own dead option list - the pills
  // and the search field are this page's controls (see admin-user.html).
  (function wireLiveFilters(){
    let t = 0;
    const soon = () => { clearTimeout(t); t = setTimeout(applyFilters, 400); };
    if (searchInput) {
      searchInput.addEventListener('input', soon);
      searchInput.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(t); applyFilters(); } });
    }
  })();
  wireStatusPills();
  searchInput && searchInput.addEventListener('keydown', e => { if(e.key === 'Enter') applyFilters(); });
  cancelBtn && cancelBtn.addEventListener('click', closeCreateAdmin);
  pageSizeEl && pageSizeEl.addEventListener('change', () => { currentPage = 1; renderAdmins(); });
  prevBtn && prevBtn.addEventListener('click', () => { currentPage--; renderAdmins(); });
  nextBtn && nextBtn.addEventListener('click', () => { currentPage++; renderAdmins(); });
  pageNoEl && pageNoEl.addEventListener('click', e => { const b=e.target.closest('[data-page],[data-ac-page]'); if(!b)return; if(b.disabled)return; const n=Number(b.dataset.page||b.dataset.acPage); /* renderAdmins clamps to the real page count; the size here may be `-` (fit) or `All`, not a number. */ if(n>=1&&n!==currentPage){currentPage=n;renderAdmins();} });
  selectAll && selectAll.addEventListener('change', () => document.querySelectorAll('.admin-row-check').forEach(cb => cb.checked = selectAll.checked));
  const remark = document.getElementById('newAdminRemark');
  remark && remark.addEventListener('input', () => { const rc=document.getElementById('adminRemarkCount'); if(rc) rc.textContent = remark.value.length; });
  exportBtn && exportBtn.addEventListener('click', () => {
    const csv = [['Username','Display Name','Role','Status','Last Login','Created']].concat(filteredAdmins.map(r => [r.username||'', r.displayName||'', roleName(r), Number(r.status)===1?'Active':'Disabled', dt(r.lastLoginAt||r.lastLogin), dt(r.createdAt||r.created_at)]));
    const blob = new Blob([csv.map(row => row.map(v => '"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\n')], {type:'text/csv;charset=utf-8;'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'admin-accounts.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 500);
  });

  const newBrandEl=document.getElementById('newAdminBrand');
  const editBrandEl=document.getElementById('editAdminBrand');
  newBrandEl && newBrandEl.addEventListener('change',()=>{ loadRoles(newBrandEl.value?Number(newBrandEl.value):null); });
  editBrandEl && editBrandEl.addEventListener('change',()=>{ loadRoles(editBrandEl.value?Number(editBrandEl.value):null); });
  /* The panel's height changes with the window: re-fit the row count and the seam. One observer per
     page run (SPA re-runs this file), and its first callback - fired by observe() itself - is skipped. */
  if(window.__boAdminFillObs){ window.__boAdminFillObs.disconnect(); window.__boAdminFillObs = null; }
  const adminWrap = tbody && tbody.closest('.table-wrap');
  if(adminWrap && window.ResizeObserver){
    let primed = false, lastH = 0, timer = 0;
    window.__boAdminFillObs = new ResizeObserver(() => {
      const h = Math.round(adminWrap.clientHeight);
      if(!primed){ primed = true; lastH = h; return; }
      if(h === lastH) return;
      lastH = h;
      clearTimeout(timer);
      timer = setTimeout(() => { const card = document.querySelector('.table-card'); if(card) card.__boAcCap = 0; renderAdmins(); }, 60);
    });
    window.__boAdminFillObs.observe(adminWrap);
  }
  (async function(){ await loadBrandOptions(); await loadAdmins(); })();
})();
