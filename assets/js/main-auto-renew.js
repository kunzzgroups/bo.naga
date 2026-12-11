(() => {
  'use strict';

  /* Auto Renew (Main panel): every merchant's permission period, with the amount to renew.
     The list is built like the Merchant and Provider lists (main-merchant-detail.html /
     main-provider-detail.html): a .mad-panel with the status pills, search and actions in
     .mad-filter-bar, a .mad-table, and the .mad-footer with Show N / Showing x to y / pager.
     The one addition is the checkbox column, because several renewals can be accepted at once.

     Frontend only for now: rows come from SAMPLE_ROWS and Accept only updates this page.
     When the backend endpoint exists, replace fetchRenewals() and acceptRenewals() - nothing
     else needs to change. A row the backend reports as already paid for the coming cycle
     carries `renewed: true` and `paidAt`; it is listed under Renewed. */

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>'"]/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[c]));
  const money = (v) => Number(v || 0).toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const reportCurrency = () => String(
    window.BO_MAIN_CURRENCY?.code?.() || sessionStorage.getItem('bo_main_report_currency') || 'MYR'
  ).toUpperCase();
  const SOON_DAYS = 7;
  const PAGE = 10;
  const CYCLE_MONTHS = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 };
  const CYCLE_LABEL = { MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', YEARLY: 'Yearly' };

  function daysFromToday(n) {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return ymd(d);
  }
  const today = () => ymd(new Date());

  // Sample rows, dated relative to today so the page always shows every state.
  const SAMPLE_ROWS = [
    { id: 'M-1042', merchantName: 'Golden Star Gaming', owner: 'Jason Lim', expiryDate: daysFromToday(-6), cycle: 'MONTHLY', amount: 18600 },
    { id: 'M-1077', merchantName: 'Lucky Dragon Bet', owner: 'Ah Kow', expiryDate: daysFromToday(-2), cycle: 'MONTHLY', amount: 12000 },
    { id: 'M-1103', merchantName: 'Orchid Palace', owner: 'Mei Ling', expiryDate: daysFromToday(0), cycle: 'QUARTERLY', amount: 27500 },
    { id: 'M-1031', merchantName: 'Royal Ace Casino', owner: 'Daniel Tan', expiryDate: daysFromToday(2), cycle: 'QUARTERLY', amount: 9800 },
    { id: 'M-1090', merchantName: 'Sky Win Club', owner: 'Kelvin Ng', expiryDate: daysFromToday(4), cycle: 'MONTHLY', amount: 8200 },
    { id: 'M-1118', merchantName: 'Tiger Fortune', owner: 'Ravi K.', expiryDate: daysFromToday(6), cycle: 'YEARLY', amount: 96000 },
    { id: 'M-1066', merchantName: 'Blue Lotus 88', owner: 'Siti Aminah', expiryDate: daysFromToday(11), cycle: 'MONTHLY', amount: 7400 },
    { id: 'M-1005', merchantName: 'Orient Pearl', owner: 'Wong K. H.', expiryDate: daysFromToday(26), cycle: 'YEARLY', amount: 84000, renewed: true, paidAt: daysFromToday(-1) },
    { id: 'M-1012', merchantName: 'Jade Empire', owner: 'Lee Chong', expiryDate: daysFromToday(29), cycle: 'MONTHLY', amount: 11200, renewed: true, paidAt: daysFromToday(0) }
  ];

  const state = {
    rows: [],
    selected: new Set(),
    tab: 'due',
    query: '',
    page: 1,
    autoPageSize: null,
    sortKey: '',
    sortDir: 0
  };

  /* overdue | soon | upcoming | renewed */
  function rowStatus(row) {
    if (row.renewed) return 'renewed';
    if (row.expiryDate < today()) return 'overdue';
    if (row.expiryDate <= daysFromToday(SOON_DAYS)) return 'soon';
    return 'upcoming';
  }

  function daysLeft(row) {
    const a = new Date(row.expiryDate + 'T00:00:00');
    const b = new Date(today() + 'T00:00:00');
    return Math.round((a - b) / 86400000);
  }

  function dueLabel(row) {
    if (row.renewed) return 'Renewed';
    const n = daysLeft(row);
    if (n < 0) return `${-n} day${n === -1 ? '' : 's'} overdue`;
    if (n === 0) return 'Due today';
    return `Due in ${n} day${n === 1 ? '' : 's'}`;
  }

  function nextExpiry(row) {
    const d = new Date(row.expiryDate + 'T00:00:00');
    d.setMonth(d.getMonth() + (CYCLE_MONTHS[row.cycle] || 1));
    return ymd(d);
  }

  function initials(name) {
    return String(name || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  }

  function inTab(row, tab) {
    const s = rowStatus(row);
    if (tab === 'all') return true;
    if (tab === 'due') return s === 'overdue' || s === 'soon';
    return s === tab;
  }

  function matchesQuery(row) {
    const q = state.query;
    if (!q) return true;
    return `${row.merchantName} ${row.id} ${row.owner || ''}`.toLowerCase().includes(q);
  }

  /* Column sort (same control as the other Main lists; DESIGN.md "Every report table now sorts by
     column"): a head label is a <span role="button" data-mts-sort> with a CSS double triangle
     (main-table-sort.css). A click goes none -> ascending -> descending -> none; the whole filtered
     list is sorted before paging. Each key sorts what the cell shows: Status by days left (overdue
     first, renewed rows after every due one), Expiry / Renews To by the dates in those cells, Cycle
     by its length in months. Empty values go last; equal keys keep the list's own order. */
  const SORT = {
    merchant: (x) => String(x.merchantName || '').trim().toLowerCase() || null,
    status: (x) => (x.renewed ? 1e9 : daysLeft(x)),
    expiry: (x) => String(x.renewed ? x.paidAt || '' : x.expiryDate || '') || null,
    renewsTo: (x) => String(x.renewed ? x.expiryDate || '' : nextExpiry(x)) || null,
    cycle: (x) => (CYCLE_MONTHS[x.cycle] != null ? CYCLE_MONTHS[x.cycle] : null),
    amount: (x) => (x.amount == null || x.amount === '' ? null : Number(x.amount))
  };
  const sortEmpty = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v));
  function sortRows(list) {
    const get = SORT[state.sortKey];
    if (!get || !state.sortDir) return list;
    return list.map((x, i) => ({ x, i, v: get(x) })).sort((a, b) => {
      const ea = sortEmpty(a.v), eb = sortEmpty(b.v);
      if (ea || eb) return ea === eb ? a.i - b.i : (ea ? 1 : -1);
      const c = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : String(a.v).localeCompare(String(b.v), undefined, { numeric: true });
      return c ? c * state.sortDir : a.i - b.i;
    }).map((k) => k.x);
  }
  function syncSortHeads() {
    document.querySelectorAll('.main-auto-renew-page .mad-table thead [data-mts-sort]').forEach((btn) => {
      const th = btn.closest('th'), on = btn.dataset.mtsSort === state.sortKey && state.sortDir !== 0;
      if (!th) return;
      th.classList.toggle('is-sorted', on); th.classList.toggle('is-asc', on && state.sortDir === 1); th.classList.toggle('is-desc', on && state.sortDir === -1);
      th.setAttribute('aria-sort', on ? (state.sortDir === 1 ? 'ascending' : 'descending') : 'none');
    });
  }

  const filteredRows = () => sortRows(state.rows.filter((x) => inTab(x, state.tab) && matchesQuery(x)));
  const selectedRows = () => state.rows.filter((x) => state.selected.has(String(x.id)));
  const sum = (rows) => rows.reduce((a, x) => a + Number(x.amount || 0), 0);

  /* ---- Page size: the same "Show N" control as the Merchant list ------------------------ */
  function isAutoPageSize(v) {
    const s = String(v == null ? '-' : v).trim();
    return s === '' || s === '-' || /^auto$/i.test(s);
  }
  /* "-" fits as many rows as the panel shows without scrolling (Merchant list's rule:
     never add a row that would overflow). */
  function measureAutoPageSize() {
    const wrap = document.querySelector('.ar-workspace .mad-table-wrap');
    if (!wrap) return PAGE;
    const head = wrap.querySelector('thead');
    const sample = [...wrap.querySelectorAll('tbody tr[data-ar-id]')].find((tr) => tr.getBoundingClientRect().height > 0);
    const rowH = sample ? Math.max(36, Math.round(sample.getBoundingClientRect().height)) : 64;
    const avail = Math.max(0, Math.floor(wrap.clientHeight) - (head ? Math.ceil(head.getBoundingClientRect().height) : 0));
    return Math.max(3, Math.min(200, Math.floor(avail / rowH) || PAGE));
  }
  function resolvePageSize() {
    const raw = String($('arPageSize')?.value || PAGE).trim();
    if (/^all$/i.test(raw)) return 10000;
    if (isAutoPageSize(raw)) {
      if (state.autoPageSize == null) state.autoPageSize = measureAutoPageSize();
      return state.autoPageSize;
    }
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : PAGE;
  }

  /* Same pager as main-merchant-detail.js pageButtons(): Previous, first, current ±2, last, Next. */
  function pageButtons(current, total) {
    total = Math.max(1, Number(total) || 1);
    current = Math.max(1, Math.min(Number(current) || 1, total));
    const pages = [];
    const add = (n) => { if (n >= 1 && n <= total && !pages.includes(n)) pages.push(n); };
    add(1);
    for (let n = current - 2; n <= current + 2; n++) add(n);
    add(total);
    pages.sort((a, b) => a - b);
    let html = `<button type="button" class="smart-page nav-text" data-page="${Math.max(1, current - 1)}" ${current <= 1 ? 'disabled' : ''}>Previous</button>`;
    let prev = 0;
    pages.forEach((n) => {
      if (prev && n - prev > 1) html += '<span class="smart-page-ellipsis">…</span>';
      html += `<button type="button" class="smart-page ${n === current ? 'active' : ''}" data-page="${n}" ${n === current ? 'aria-current="page"' : ''}>${n}</button>`;
      prev = n;
    });
    html += `<button type="button" class="smart-page nav-text" data-page="${Math.min(total, current + 1)}" ${current >= total ? 'disabled' : ''}>Next</button>`;
    return html;
  }

  let statusTimer = 0;
  function setStatus(msg, type = '') {
    const el = $('arStatus');
    if (!el) return;
    clearTimeout(statusTimer);
    el.hidden = !msg;
    el.textContent = msg || '';
    el.className = 'ar-status-msg' + (type ? ' ' + type : '');
    if (msg) statusTimer = setTimeout(() => { el.hidden = true; }, 6000);
  }

  function renderCounts() {
    document.querySelectorAll('[data-ar-count]').forEach((el) => {
      el.textContent = String(state.rows.filter((x) => inTab(x, el.getAttribute('data-ar-count'))).length);
    });
    document.querySelectorAll('[data-ar-tab]').forEach((btn) => {
      const on = btn.getAttribute('data-ar-tab') === state.tab;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  function syncSelectionUi() {
    const pageOpen = [...($('arRows')?.querySelectorAll('[data-ar-select]:not(:disabled)') || [])];
    const onPage = pageOpen.filter((el) => state.selected.has(el.getAttribute('data-ar-select'))).length;
    const all = $('arSelectAll');
    if (all) {
      all.checked = pageOpen.length > 0 && onPage === pageOpen.length;
      all.indeterminate = onPage > 0 && onPage < pageOpen.length;
      all.disabled = !pageOpen.length;
    }
    const selected = selectedRows();
    const accept = $('arAcceptBtn');
    if (accept) {
      accept.disabled = selected.length === 0;
      accept.title = selected.length ? `Total ${reportCurrency()} ${money(sum(selected))}` : 'Select the merchants that have paid';
    }
    const label = $('arAcceptLabel');
    if (label) label.textContent = selected.length ? `Accept Selected (${selected.length})` : 'Accept Selected';
    if ($('arClearBtn')) $('arClearBtn').hidden = selected.length === 0;
    $('arRows')?.querySelectorAll('tr[data-ar-id]').forEach((tr) => {
      tr.classList.toggle('is-selected', state.selected.has(tr.getAttribute('data-ar-id')));
    });
  }

  function statusChip(row) {
    const s = rowStatus(row);
    /* Overdue gets its own class: the Merchant sheet tints the whole row's avatar red for
       `.is-suspended`, which means "suspended merchant", not "late payment". */
    const tone = { overdue: 'ar-is-overdue', soon: 'ar-is-soon', upcoming: 'ar-is-upcoming', renewed: 'is-active' }[s];
    return `<span class="mad-status-chip ${tone}"><i class="mad-status-dot" aria-hidden="true"></i><span class="mad-status-chip-label">${esc(dueLabel(row))}</span></span>`;
  }

  function renderRows() {
    const body = $('arRows');
    if (!body) return;
    renderCounts();

    const valid = new Set(state.rows.filter((x) => !x.renewed).map((x) => String(x.id)));
    [...state.selected].forEach((id) => { if (!valid.has(id)) state.selected.delete(id); });

    const rows = filteredRows();
    const size = resolvePageSize();
    const pages = Math.max(1, Math.ceil(rows.length / size));
    state.page = Math.max(1, Math.min(state.page, pages));
    const start = (state.page - 1) * size;
    const slice = rows.slice(start, start + size);

    if (!slice.length) {
      const msg = state.query ? 'No merchants match your search.'
        : state.tab === 'renewed' ? 'No renewals recorded yet.'
          : 'No merchant renewals due right now.';
      body.innerHTML = `<tr><td colspan="8" class="mad-empty">${esc(msg)}</td></tr>`;
    } else {
      body.innerHTML = slice.map((x) => {
        const id = String(x.id);
        const s = rowStatus(x);
        const checked = state.selected.has(id) ? ' checked' : '';
        const action = x.renewed
          ? `<span class="ar-paid-note">Paid ${esc(x.paidAt || '')}</span>`
          : `<button class="mad-merchant-icon-btn ar-accept-btn" data-ar-accept="${esc(id)}" type="button" data-tip="Accept payment" aria-label="Accept renewal for ${esc(x.merchantName)}"><i class="bi bi-check2-circle" aria-hidden="true"></i></button>`;
        return `<tr class="mad-row is-${s}" data-ar-id="${esc(id)}">`
          + `<td class="ar-check-col"><label class="ar-check"><input type="checkbox" class="ar-check-input" data-ar-select="${esc(id)}"${checked}${x.renewed ? ' disabled' : ''} aria-label="Select ${esc(x.merchantName)}"/><span class="ar-check-box" aria-hidden="true"></span></label></td>`
          + `<td data-label="Merchant"><div class="mad-user"><span class="mad-avatar">${esc(initials(x.merchantName))}</span><div class="mad-user-copy"><b>${esc(x.merchantName)}</b></div></div></td>`
          + `<td data-label="Status">${statusChip(x)}</td>`
          + `<td data-label="Expiry" class="ar-date">${esc(x.renewed ? x.paidAt || '-' : x.expiryDate)}</td>`
          + `<td data-label="Renews To" class="ar-date">${esc(x.renewed ? x.expiryDate : nextExpiry(x))}</td>`
          + `<td data-label="Cycle">${esc(CYCLE_LABEL[x.cycle] || x.cycle || '-')}</td>`
          + `<td data-label="Renew Amount"><span class="mad-money">${money(x.amount)}</span></td>`
          + `<td data-label="Actions"><div class="mad-merchant-actions">${action}</div></td>`
          + '</tr>';
      }).join('');
    }

    if ($('arTableInfo')) {
      $('arTableInfo').textContent = rows.length
        ? `Showing ${start + 1} to ${start + slice.length} of ${rows.length} merchants`
        : 'Showing 0 to 0 of 0 merchants';
    }
    if ($('arPager')) $('arPager').innerHTML = pageButtons(state.page, pages);
    syncSelectionUi();
  }

  /* Backend hook: return the renewal rows. Frontend only for now. */
  async function fetchRenewals() {
    return SAMPLE_ROWS.map((x) => ({ ...x }));
  }

  /* Backend hook: renew these rows. Frontend only for now. */
  async function acceptRenewals(rows) {
    return rows.map((x) => ({ id: x.id, newExpiryDate: nextExpiry(x), paidAt: today() }));
  }

  async function loadRenewals() {
    const body = $('arRows');
    if (body) body.innerHTML = '<tr><td colspan="8" class="mad-empty">Loading renewals...</td></tr>';
    setStatus('');
    try {
      const rows = await fetchRenewals();
      rows.sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)));
      state.rows = rows;
    } catch (e) {
      state.rows = [];
      renderCounts();
      if (body) body.innerHTML = `<tr><td colspan="8" class="mad-empty text-danger">${esc(e.message || 'Unable to load renewals')}</td></tr>`;
      syncSelectionUi();
      return;
    }
    renderRows();
    /* "-" measured before any row was painted used the 64px guess; measure once more from a real row. */
    if (isAutoPageSize($('arPageSize')?.value)) {
      requestAnimationFrame(() => {
        const fit = measureAutoPageSize();
        if (fit !== state.autoPageSize) { state.autoPageSize = fit; renderRows(); }
      });
    }
  }

  async function accept(ids) {
    const targets = state.rows.filter((x) => ids.includes(String(x.id)) && !x.renewed);
    if (!targets.length) return;
    const total = sum(targets);
    const label = targets.length === 1
      ? `Accept the renewal for ${targets[0].merchantName}? ${reportCurrency()} ${money(total)} has been paid and the permission moves to ${nextExpiry(targets[0])}.`
      : `Accept ${targets.length} renewals? Total paid: ${reportCurrency()} ${money(total)}.`;
    const ok = window.BO_DIALOG?.confirm
      ? await BO_DIALOG.confirm(label, { title: 'Accept Renewal', confirmText: 'Accept' })
      : window.confirm(label);
    if (!ok) return;

    try {
      const result = await acceptRenewals(targets);
      const byId = new Map((result || []).map((r) => [String(r.id), r]));
      targets.forEach((x) => {
        const r = byId.get(String(x.id)) || {};
        x.expiryDate = r.newExpiryDate || nextExpiry(x);
        x.paidAt = r.paidAt || today();
        x.renewed = true;
        state.selected.delete(String(x.id));
      });
      state.rows.sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)));
      renderRows();
      setStatus(`Accepted ${targets.length} renewal${targets.length > 1 ? 's' : ''} · ${reportCurrency()} ${money(total)}`, 'success');
    } catch (err) {
      setStatus(err.message || 'Unable to accept renewal.', 'error');
    }
  }

  $('arAcceptBtn')?.addEventListener('click', () => accept([...state.selected]));
  $('arClearBtn')?.addEventListener('click', () => {
    state.selected.clear();
    $('arRows')?.querySelectorAll('[data-ar-select]').forEach((el) => { el.checked = false; });
    syncSelectionUi();
  });
  $('arSelectAll')?.addEventListener('change', (e) => {
    const on = !!e.target.checked;
    $('arRows')?.querySelectorAll('[data-ar-select]:not(:disabled)').forEach((el) => {
      el.checked = on;
      const id = el.getAttribute('data-ar-select');
      if (on) state.selected.add(id);
      else state.selected.delete(id);
    });
    syncSelectionUi();
  });
  $('arRows')?.addEventListener('change', (e) => {
    const input = e.target.closest('[data-ar-select]');
    if (!input) return;
    const id = input.getAttribute('data-ar-select');
    if (input.checked) state.selected.add(id);
    else state.selected.delete(id);
    syncSelectionUi();
  });
  $('arRows')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ar-accept]');
    if (btn) accept([btn.getAttribute('data-ar-accept')]);
  });
  document.querySelector('.ar-workspace .mad-pills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ar-tab]');
    if (!btn) return;
    state.tab = btn.getAttribute('data-ar-tab');
    state.page = 1;
    renderRows();
  });
  {
    /* The table head is page content, so an SPA swap brings a fresh one: element listeners are enough. */
    const head = document.querySelector('.main-auto-renew-page .mad-table thead');
    const toggle = (key) => {
      if (state.sortKey !== key) { state.sortKey = key; state.sortDir = 1; }
      else { state.sortDir = state.sortDir === 1 ? -1 : (state.sortDir === -1 ? 0 : 1); if (!state.sortDir) state.sortKey = ''; }
      syncSortHeads();
      state.page = 1;
      renderRows();
    };
    if (head) {
      head.addEventListener('click', (e) => { const b = e.target.closest('[data-mts-sort]'); if (b) toggle(b.dataset.mtsSort); });
      head.addEventListener('keydown', (e) => { const b = e.target.closest('[data-mts-sort]'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(b.dataset.mtsSort); } });
      syncSortHeads();
    }
  }
  $('arSearch')?.addEventListener('input', (e) => {
    state.query = String(e.target.value || '').trim().toLowerCase();
    state.page = 1;
    renderRows();
  });
  $('arPageSize')?.addEventListener('change', () => {
    state.autoPageSize = null;
    state.page = 1;
    renderRows();
  });
  $('arPager')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-page]');
    if (!b || b.disabled) return;
    state.page = Number(b.getAttribute('data-page')) || 1;
    renderRows();
  });

  async function bootstrap() {
    BO_AUTH.requireLogin();
    try {
      if (window.BO_MAIN_CURRENCY?.ready) await window.BO_MAIN_CURRENCY.ready();
    } catch (_) {}
    await loadRenewals();
  }

  bootstrap();
})();
