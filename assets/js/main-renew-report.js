(() => {
  'use strict';

  /* Renew Report (Main panel): every Auto Renew renewal that was submitted - who submitted it, when,
     for which merchant, for which period and how much.
     The list is built like the Admin and Merchant lists (main-admin-detail.html /
     main-merchant-detail.html): a .mad-panel with the pills, filters and actions in .mad-filter-bar,
     a .mad-table, and the .mad-footer with Show N / Showing x to y / pager.

     Frontend only for now, like Auto Renew itself: rows come from SAMPLE_ROWS. When the backend
     endpoint exists, replace fetchRenewLog() - nothing else needs to change. It is asked for one
     date range (`from` and `to` inclusive, yyyy-mm-dd) and returns rows of:
       { id, submittedAt: 'yyyy-mm-ddThh:mm:ss', submittedBy, merchantId, merchantName, cycle,
         periodFrom: 'yyyy-mm-dd', periodTo: 'yyyy-mm-dd', amount, currency,
         deletedBy?, deletedAt? }
     Deleting goes through deleteRenewLog(ids), the second backend hook. A deleted record stays in the
     report with who deleted it and when (Delete By); it no longer counts toward the total and cannot
     be selected or deleted again. */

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
  const PAGE = 10;
  const COLS = 9;
  const CYCLES = ['MONTHLY', 'QUARTERLY', 'YEARLY'];
  const CYCLE_LABEL = { MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', YEARLY: 'Yearly' };
  const CYCLE_MONTHS = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 };
  /* Fixed month names: a locale format gives "Sept" and does not translate. */
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const tr = (s) => (window.MainI18n?.translate ? window.MainI18n.translate(s) : s);

  function dayLabel(v) {
    const [y, m, d] = String(v || '').slice(0, 10).split('-').map(Number);
    if (!y) return '-';
    /* Chinese gets a short numeric date: the dictionary's "2026年12月13日" makes the period column wrap.
       Date cells carry data-main-i18n-skip so main-i18n leaves this text alone. */
    return window.MainI18n?.getLanguage?.() === 'zh-CN' ? `${y}/${pad2(m)}/${pad2(d)}` : `${pad2(d)} ${MON[m - 1]} ${y}`;
  }
  function timeLabel(v) {
    const t = String(v || '').slice(11, 16);
    return t || '';
  }

  /* Sample rows, dated relative to now so Today always has entries. */
  function sampleRows() {
    const at = (daysAgo, hh, mm) => {
      const d = new Date();
      d.setDate(d.getDate() - daysAgo);
      return `${ymd(d)}T${pad2(hh)}:${pad2(mm)}:00`;
    };
    const period = (submittedAt, cycle) => {
      const from = new Date(submittedAt.slice(0, 10) + 'T00:00:00');
      from.setDate(from.getDate() + 3);
      const to = new Date(from);
      to.setMonth(to.getMonth() + (CYCLE_MONTHS[cycle] || 1));
      to.setDate(to.getDate() - 1);
      return { periodFrom: ymd(from), periodTo: ymd(to) };
    };
    const raw = [
      ['R-2061', at(0, 15, 42), 'jieke', 'M-1103', 'Orchid Palace', 'QUARTERLY', 27500],
      ['R-2060', at(0, 11, 8), 'jieke', 'M-1031', 'Royal Ace Casino', 'QUARTERLY', 9800],
      ['R-2059', at(0, 9, 26), 'finance.amy', 'M-1077', 'Lucky Dragon Bet', 'MONTHLY', 12000],
      ['R-2058', at(1, 17, 3), 'finance.amy', 'M-1012', 'Jade Empire', 'MONTHLY', 11200],
      ['R-2057', at(1, 10, 51), 'jieke', 'M-1005', 'Orient Pearl', 'YEARLY', 84000],
      ['R-2056', at(3, 14, 20), 'ops.kelvin', 'M-1090', 'Sky Win Club', 'MONTHLY', 8200],
      ['R-2055', at(6, 16, 45), 'finance.amy', 'M-1066', 'Blue Lotus 88', 'MONTHLY', 7400],
      ['R-2054', at(9, 12, 12), 'jieke', 'M-1118', 'Tiger Fortune', 'YEARLY', 96000],
      ['R-2053', at(15, 9, 58), 'ops.kelvin', 'M-1042', 'Golden Star Gaming', 'MONTHLY', 18600, 'finance.amy', at(14, 11, 20)],
      ['R-2052', at(33, 13, 30), 'finance.amy', 'M-1077', 'Lucky Dragon Bet', 'MONTHLY', 12000],
      ['R-2051', at(41, 10, 5), 'jieke', 'M-1103', 'Orchid Palace', 'QUARTERLY', 27500],
      ['R-2050', at(46, 15, 17), 'ops.kelvin', 'M-1042', 'Golden Star Gaming', 'MONTHLY', 18600]
    ];
    return raw.map(([id, submittedAt, submittedBy, merchantId, merchantName, cycle, amount, deletedBy, deletedAt]) => ({
      id, submittedAt, submittedBy, merchantId, merchantName, cycle, amount, currency: 'MYR',
      deletedBy: removed.get(id)?.deletedBy || deletedBy || '',
      deletedAt: removed.get(id)?.deletedAt || deletedAt || '',
      ...period(submittedAt, cycle)
    }));
  }

  /* Backend hook: the renewals submitted between from and to (inclusive). Frontend only for now. */
  async function fetchRenewLog(from, to) {
    return sampleRows().filter((x) => {
      const day = x.submittedAt.slice(0, 10);
      return (!from || day >= from) && (!to || day <= to);
    });
  }

  /* Backend hook: delete these records; returns who deleted them and when. Frontend only for now -
     the deletes are remembered for this page visit only. */
  const removed = new Map();
  function currentAdmin() {
    try {
      const u = JSON.parse(localStorage.getItem('bo_admin_user') || '{}');
      return u.username || u.displayName || 'admin';
    } catch (_) { return 'admin'; }
  }
  async function deleteRenewLog(ids) {
    const d = new Date();
    const stamp = { deletedBy: currentAdmin(), deletedAt: `${ymd(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:00` };
    ids.forEach((id) => removed.set(id, stamp));
    return stamp;
  }

  const state = {
    selected: new Set(),
    rows: [],
    query: '',
    page: 1,
    autoPageSize: null,
    loadSeq: 0
  };

  function matchesQuery(row) {
    const q = state.query;
    if (!q) return true;
    return `${row.merchantName} ${row.merchantId} ${row.submittedBy} ${row.deletedBy || ''} ${row.id}`.toLowerCase().includes(q);
  }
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
    date: (x) => String(x.submittedAt || '') || null,
    merchant: (x) => String(x.merchantName || '').trim().toLowerCase() || null,
    cycle: (x) => CYCLE_MONTHS[x.cycle] ?? null,
    period: (x) => String(x.periodFrom || '') || null,
    amount: (x) => (x.amount == null || x.amount === '' ? null : Number(x.amount)),
    submitBy: (x) => String(x.submittedBy || '').trim().toLowerCase() || null,
    deleteBy: (x) => String(x.deletedBy || '').trim().toLowerCase() || null
  };
  const filteredRows = () => mtsSort(state.rows.filter(matchesQuery), SORT[sortKey], sortDir);
  const isDeleted = (row) => !!row.deletedBy;
  const sum = (rows) => rows.filter((x) => !isDeleted(x)).reduce((a, x) => a + Number(x.amount || 0), 0);

  /* ---- Page size: the same "Show N" control as the Merchant list ------------------------ */
  function isAutoPageSize(v) {
    const s = String(v == null ? '-' : v).trim();
    return s === '' || s === '-' || /^auto$/i.test(s);
  }
  function measureAutoPageSize() {
    const wrap = document.querySelector('.rr-workspace .mad-table-wrap');
    if (!wrap) return PAGE;
    const head = wrap.querySelector('thead');
    const sample = [...wrap.querySelectorAll('tbody tr[data-rr-id]')].find((tr) => tr.getBoundingClientRect().height > 0);
    const rowH = sample ? Math.max(36, Math.round(sample.getBoundingClientRect().height)) : 64;
    const avail = Math.max(0, Math.floor(wrap.clientHeight) - (head ? Math.ceil(head.getBoundingClientRect().height) : 0));
    return Math.max(3, Math.min(200, Math.floor(avail / rowH) || PAGE));
  }
  function resolvePageSize() {
    const raw = String($('rrPageSize')?.value || PAGE).trim();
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

  function renderRows() {
    const body = $('rrRows');
    if (!body) return;
    const rows = filteredRows();
    const size = resolvePageSize();
    const pages = Math.max(1, Math.ceil(rows.length / size));
    state.page = Math.max(1, Math.min(state.page, pages));
    const start = (state.page - 1) * size;
    const slice = rows.slice(start, start + size);

    if (!slice.length) {
      const msg = state.query ? 'No renewals match your search.' : 'No renewals submitted in this period.';
      body.innerHTML = `<tr><td colspan="${COLS}" class="mad-empty">${esc(msg)}</td></tr>`;
    } else {
      const person = (name) => `<div class="rr-name" data-main-i18n-skip><b>${esc(name)}</b></div>`;
      body.innerHTML = slice.map((x) => {
        const gone = isDeleted(x);
        const sel = !gone && state.selected.has(x.id);
        return `<tr class="mad-row${sel ? ' is-selected' : ''}${gone ? ' rr-is-deleted' : ''}" data-rr-id="${esc(x.id)}">`
        + `<td class="rr-check-col"><label class="rr-check"><input type="checkbox" class="rr-check-input" data-rr-pick="${esc(x.id)}" aria-label="Select ${esc(x.merchantName)}"${sel ? ' checked' : ''}${gone ? ' disabled' : ''}/><span class="rr-check-box" aria-hidden="true"></span></label></td>`
        + `<td data-label="Date" class="rr-when" data-main-i18n-skip><b class="rr-day" tabindex="0" data-tip="${esc(dayLabel(x.submittedAt))} ${esc(timeLabel(x.submittedAt))}" aria-label="${esc(dayLabel(x.submittedAt))} ${esc(timeLabel(x.submittedAt))}">${esc(dayLabel(x.submittedAt))}</b></td>`
        + `<td data-label="Merchant"><div class="rr-name" data-main-i18n-skip><b>${esc(x.merchantName || '-')}</b></div></td>`
        + `<td data-label="Cycle">${esc(CYCLE_LABEL[x.cycle] || x.cycle || '-')}</td>`
        + `<td data-label="Period" class="rr-period nowrap" data-main-i18n-skip>${esc(dayLabel(x.periodFrom))} <span class="rr-arrow" aria-hidden="true">→</span> ${esc(dayLabel(x.periodTo))}</td>`
        + `<td data-label="Amount"><span class="mad-money">${esc(x.currency || 'MYR')} ${money(x.amount)}</span></td>`
        + `<td data-label="Submit By">${person(x.submittedBy || '-')}</td>`
        + `<td data-label="Delete By">${gone
            ? `<div class="rr-deleted-by" data-main-i18n-skip><b>${esc(x.deletedBy)}</b><div class="mad-user-meta">${esc(dayLabel(x.deletedAt))} ${esc(timeLabel(x.deletedAt))}</div></div>`
            : '<span class="rr-none">-</span>'}</td>`
        + `<td data-label="Action"><div class="mad-merchant-actions">${gone
            ? '<span class="rr-deleted-tag">Deleted</span>'
            : `<button class="mad-merchant-icon-btn is-danger" data-rr-delete="${esc(x.id)}" type="button" data-tip="Delete" aria-label="Delete renewal"><i class="bi bi-trash3" aria-hidden="true"></i></button>`}</div></td>`
        + '</tr>';
      }).join('');
    }

    if ($('rrTableInfo')) {
      /* Written in the chosen language here: main-i18n matches whole strings, and this line carries numbers. */
      const zh = window.MainI18n?.getLanguage?.() === 'zh-CN';
      const a = rows.length ? start + 1 : 0;
      const b = start + slice.length;
      const total = rows.length ? ` · ${tr('Total')} MYR ${money(sum(rows))}` : '';
      $('rrTableInfo').textContent = zh
        ? `显示 ${a} 至 ${b}，共 ${rows.length} 笔续费${total}`
        : `Showing ${a} to ${b} of ${rows.length} renewals${total}`;
    }
    if ($('rrPager')) $('rrPager').innerHTML = pageButtons(state.page, pages);
    renderSelection(slice);
  }

  /* The select-all box covers the rows on this page; the Delete button counts every selected row. */
  function renderSelection(slice) {
    /* a row hidden by the search is dropped from the selection, so Delete never
       removes something the user cannot see */
    const visible = new Set(filteredRows().filter((x) => !isDeleted(x)).map((x) => x.id));
    [...state.selected].forEach((id) => { if (!visible.has(id)) state.selected.delete(id); });
    const ids = (slice || []).filter((x) => !isDeleted(x)).map((x) => x.id);
    const picked = ids.filter((id) => state.selected.has(id)).length;
    const all = $('rrSelectAll');
    if (all) {
      all.disabled = !ids.length;
      all.checked = !!ids.length && picked === ids.length;
      all.indeterminate = picked > 0 && picked < ids.length;
    }
    const n = state.selected.size;
    if ($('rrDeleteBtn')) $('rrDeleteBtn').disabled = !n;
    if ($('rrDeleteLabel')) {
      const zh = window.MainI18n?.getLanguage?.() === 'zh-CN';
      $('rrDeleteLabel').textContent = n
        ? (zh ? `删除所选（${n}）` : `Delete Selected (${n})`)
        : tr('Delete Selected');
    }
  }
  function pageSlice() {
    const rows = filteredRows();
    const size = resolvePageSize();
    const start = (state.page - 1) * size;
    return rows.slice(start, start + size);
  }

  async function removeRows(ids) {
    ids = ids.slice();
    if (!ids.length) return;
    const pick = state.rows.filter((x) => ids.includes(x.id) && !isDeleted(x));
    if (!pick.length) return;
    ids = pick.map((x) => x.id);
    const zh = window.MainI18n?.getLanguage?.() === 'zh-CN';
    const label = pick.length === 1
      ? (zh ? `删除 ${pick[0].merchantName} 的这笔续费（${pick[0].currency || 'MYR'} ${money(pick[0].amount)}）？此操作无法撤销。`
            : `Delete the renewal of ${pick[0].merchantName} (${pick[0].currency || 'MYR'} ${money(pick[0].amount)})? This cannot be undone.`)
      : (zh ? `删除所选的 ${pick.length} 笔续费？此操作无法撤销。`
            : `Delete the ${pick.length} selected renewals? This cannot be undone.`);
    const ok = window.BO_DIALOG?.confirm
      ? await window.BO_DIALOG.confirm(label, { title: 'Delete Renewal', confirmText: 'Delete', type: 'danger' })
      : window.confirm(label);
    if (!ok) return;
    let stamp;
    try {
      stamp = await deleteRenewLog(ids);
    } catch (e) {
      const msg = e.message || 'Unable to delete';
      if (window.BO_DIALOG?.alert) window.BO_DIALOG.alert(msg); else window.alert(msg);
      return;
    }
    const gone = new Set(ids);
    state.rows.forEach((x) => { if (gone.has(x.id)) Object.assign(x, stamp); });
    ids.forEach((id) => state.selected.delete(id));
    renderRows();
  }

  async function loadLog() {
    const body = $('rrRows');
    const seq = ++state.loadSeq;
    if (body) body.innerHTML = `<tr><td colspan="${COLS}" class="mad-empty">Loading renewals...</td></tr>`;
    const from = $('rrFrom')?.value || '';
    const to = $('rrTo')?.value || '';
    let rows;
    try {
      rows = await fetchRenewLog(from, to);
    } catch (e) {
      if (seq !== state.loadSeq) return;
      state.rows = [];
      if (body) body.innerHTML = `<tr><td colspan="${COLS}" class="mad-empty text-danger">${esc(e.message || 'Unable to load renewals')}</td></tr>`;
      return;
    }
    if (seq !== state.loadSeq) return;
    state.selected.clear();
    state.rows = (rows || []).slice().sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));
    state.page = 1;
    renderRows();
    /* "-" measured before any row was painted used the 64px guess; measure once more from a real row. */
    if (isAutoPageSize($('rrPageSize')?.value)) {
      requestAnimationFrame(() => {
        const fit = measureAutoPageSize();
        if (fit !== state.autoPageSize) { state.autoPageSize = fit; renderRows(); }
      });
    }
  }

  function exportCsv() {
    const rows = filteredRows();
    const cell = (v) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [['Date', 'Merchant ID', 'Merchant', 'Cycle', 'Period From', 'Period To', 'Currency', 'Amount', 'Submit By', 'Delete By', 'Deleted At'].join(',')];
    rows.forEach((x) => lines.push([
      x.submittedAt.replace('T', ' '), x.merchantId, x.merchantName, CYCLE_LABEL[x.cycle] || x.cycle,
      x.periodFrom, x.periodTo, x.currency || 'MYR', Number(x.amount || 0).toFixed(2),
      x.submittedBy, x.deletedBy || '', (x.deletedAt || '').replace('T', ' ')
    ].map(cell).join(',')));
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `renew-report_${$('rrFrom')?.value || 'all'}_${$('rrTo')?.value || 'all'}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  {
    const head = $('rrRows')?.closest('table')?.querySelector('thead');
    mtsBind(head, (t, ty, fn) => t.addEventListener(ty, fn), (key) => {
      [sortKey, sortDir] = mtsNext(sortKey, sortDir, key);
      mtsSyncHeads(head, sortKey, sortDir);
      state.page = 1;
      renderRows();
    });
    mtsSyncHeads(head, sortKey, sortDir);
  }
  $('rrSearch')?.addEventListener('input', (e) => {
    state.query = String(e.target.value || '').trim().toLowerCase();
    state.page = 1;
    renderRows();
  });
  $('rrPageSize')?.addEventListener('change', () => {
    state.autoPageSize = null;
    state.page = 1;
    renderRows();
  });
  $('rrPager')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-page]');
    if (!b || b.disabled) return;
    state.page = Number(b.getAttribute('data-page')) || 1;
    renderRows();
  });
  $('rrExportBtn')?.addEventListener('click', exportCsv);
  $('rrDeleteBtn')?.addEventListener('click', () => removeRows([...state.selected]));
  $('rrSelectAll')?.addEventListener('change', (e) => {
    const on = e.target.checked;
    pageSlice().filter((x) => !isDeleted(x)).forEach((x) => { if (on) state.selected.add(x.id); else state.selected.delete(x.id); });
    renderRows();
  });
  $('rrRows')?.addEventListener('change', (e) => {
    const box = e.target.closest('[data-rr-pick]');
    if (!box) return;
    const id = box.getAttribute('data-rr-pick');
    if (box.checked) state.selected.add(id); else state.selected.delete(id);
    box.closest('tr')?.classList.toggle('is-selected', box.checked);
    renderSelection(pageSlice());
  });
  $('rrRows')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rr-delete]');
    if (btn) removeRows([btn.getAttribute('data-rr-delete')]);
  });

  async function bootstrap() {
    BO_AUTH.requireLogin();
    try {
      if (window.BO_MAIN_CURRENCY?.ready) await window.BO_MAIN_CURRENCY.ready();
    } catch (_) {}
    /* Today by default, like every date filter in the panel. */
    window.MAIN_DATE_RANGE?.init({ prefix: 'rr', defaultPreset: 'today', onChange: () => loadLog() });
    await loadLog();
  }

  bootstrap();
})();
