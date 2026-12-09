(() => {
  'use strict';

  /* Auto Renew (Main panel): merchants whose permission has expired or expires soon,
     with the amount to renew. Frontend only for now: rows come from SAMPLE_ROWS and
     Accept only updates this page. When the backend endpoint exists, replace
     fetchRenewals() and acceptRenewals() - nothing else needs to change. */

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
  const CYCLE_MONTHS = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 };
  const CYCLE_LABEL = { MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', YEARLY: 'Yearly' };

  function daysFromToday(n) {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return ymd(d);
  }

  // Sample rows, dated relative to today so the page always shows both states.
  const SAMPLE_ROWS = [
    { id: 'M-1042', merchantName: 'Golden Star Gaming', expiryDate: daysFromToday(-4), cycle: 'MONTHLY', amount: 18600 },
    { id: 'M-1077', merchantName: 'Lucky Dragon Bet', expiryDate: daysFromToday(-1), cycle: 'MONTHLY', amount: 12000 },
    { id: 'M-1031', merchantName: 'Royal Ace Casino', expiryDate: daysFromToday(2), cycle: 'QUARTERLY', amount: 9800 },
    { id: 'M-1090', merchantName: 'Sky Win Club', expiryDate: daysFromToday(5), cycle: 'MONTHLY', amount: 8200 }
  ];

  const state = {
    rows: [],
    selected: new Set()
  };

  function rowStatus(row) {
    const today = ymd(new Date());
    if (row.expiryDate < today) return 'Expired';
    if (row.expiryDate <= daysFromToday(SOON_DAYS)) return 'Expiring';
    return 'Active';
  }

  function nextExpiry(row) {
    const d = new Date(row.expiryDate + 'T00:00:00');
    d.setMonth(d.getMonth() + (CYCLE_MONTHS[row.cycle] || 1));
    return ymd(d);
  }

  function selectedRows() {
    return state.rows.filter((x) => state.selected.has(String(x.id)));
  }

  function setStatus(msg, type = '') {
    const el = $('arStatus');
    if (!el) return;
    el.hidden = !msg;
    el.textContent = msg || '';
    el.className = 'upload-status mprd-status-msg' + (type ? ' ' + type : '');
  }

  function syncSelectionUi() {
    const rows = state.rows;
    const selected = selectedRows();
    const total = selected.reduce((a, x) => a + Number(x.amount || 0), 0);
    const all = $('arSelectAll');
    if (all) {
      all.checked = rows.length > 0 && selected.length === rows.length;
      all.indeterminate = selected.length > 0 && selected.length < rows.length;
      all.disabled = !rows.length;
    }
    if ($('arAcceptBtn')) $('arAcceptBtn').disabled = selected.length === 0;
    if ($('arClearBtn')) $('arClearBtn').disabled = selected.length === 0;
    const hint = $('arFormHint');
    if (hint) {
      if (!rows.length) hint.textContent = 'No merchant renewals due right now.';
      else if (!selected.length) hint.textContent = 'Select the merchants that have paid, then Accept once.';
      else hint.textContent = `${selected.length} merchant${selected.length > 1 ? 's' : ''} selected · total ${reportCurrency()} ${money(total)}.`;
    }
  }

  function renderRows() {
    const body = $('arRows');
    if (!body) return;
    const rows = state.rows;
    const total = rows.reduce((a, x) => a + Number(x.amount || 0), 0);
    if ($('arExpiredCount')) $('arExpiredCount').textContent = String(rows.filter((x) => rowStatus(x) === 'Expired').length);
    if ($('arSoonCount')) $('arSoonCount').textContent = String(rows.filter((x) => rowStatus(x) === 'Expiring').length);
    if ($('arTotal')) $('arTotal').textContent = money(total);

    const valid = new Set(rows.map((x) => String(x.id)));
    [...state.selected].forEach((id) => { if (!valid.has(id)) state.selected.delete(id); });

    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="7" class="mad-empty">No merchant renewals due right now.</td></tr>';
      syncSelectionUi();
      return;
    }

    body.innerHTML = rows.map((x) => {
      const id = String(x.id);
      const st = rowStatus(x);
      const checked = state.selected.has(id) ? ' checked' : '';
      return `<tr data-ar-id="${esc(id)}">
        <td class="mprd-check-col">
          <label class="mad-row-check">
            <input type="checkbox" class="mad-row-check-input" data-ar-select="${esc(id)}"${checked} aria-label="Select ${esc(x.merchantName)}"/>
            <span class="mad-row-check-box" aria-hidden="true"></span>
          </label>
        </td>
        <td>${esc(x.expiryDate)}</td>
        <td><div class="mprd-merchant">${esc(x.merchantName)}<small>${esc(id)}</small></div></td>
        <td><span class="mprd-status ${st === 'Expired' ? 'is-open' : ''}">${esc(st)}</span></td>
        <td>${esc(CYCLE_LABEL[x.cycle] || x.cycle || '—')}</td>
        <td class="num mprd-balance">${money(x.amount)}</td>
        <td class="mprd-action-col">
          <button type="button" class="mprd-row-del ar-row-accept" data-ar-accept="${esc(id)}" title="Accept renewal" aria-label="Accept renewal for ${esc(x.merchantName)}">
            <i class="bi bi-check2-circle" aria-hidden="true"></i>
          </button>
        </td>
      </tr>`;
    }).join('');
    syncSelectionUi();
  }

  /* Backend hook: return the renewal rows. Frontend only for now. */
  async function fetchRenewals() {
    return SAMPLE_ROWS.map((x) => ({ ...x }));
  }

  /* Backend hook: renew these rows. Frontend only for now. */
  async function acceptRenewals(rows) {
    return rows.map((x) => ({ id: x.id, newExpiryDate: nextExpiry(x) }));
  }

  async function loadRenewals() {
    const body = $('arRows');
    if (body) body.innerHTML = '<tr><td colspan="7" class="mad-empty">Loading...</td></tr>';
    setStatus('');
    try {
      const rows = await fetchRenewals();
      rows.sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)));
      state.rows = rows;
    } catch (e) {
      state.rows = [];
      if (body) body.innerHTML = `<tr><td colspan="7" class="mad-empty text-danger">${esc(e.message || 'Unable to load renewals')}</td></tr>`;
      syncSelectionUi();
      return;
    }
    renderRows();
  }

  async function accept(ids) {
    const targets = state.rows.filter((x) => ids.includes(String(x.id)));
    if (!targets.length) return;
    const total = targets.reduce((a, x) => a + Number(x.amount || 0), 0);
    const label = targets.length === 1
      ? `Accept the renewal for ${targets[0].merchantName}? ${reportCurrency()} ${money(total)} has been paid and the permission moves to ${nextExpiry(targets[0])}.`
      : `Accept ${targets.length} renewals? Total paid: ${reportCurrency()} ${money(total)}.`;
    const ok = window.BO_DIALOG?.confirm
      ? await BO_DIALOG.confirm(label, { title: 'Accept Renewal', confirmText: 'Accept' })
      : window.confirm(label);
    if (!ok) return;

    try {
      await acceptRenewals(targets);
      const done = new Set(targets.map((x) => String(x.id)));
      state.rows = state.rows.filter((x) => !done.has(String(x.id)));
      done.forEach((id) => state.selected.delete(id));
      renderRows();
      setStatus(`Accepted ${targets.length} renewal${targets.length > 1 ? 's' : ''} · ${reportCurrency()} ${money(total)}.`, 'success');
    } catch (err) {
      setStatus(err.message || 'Unable to accept renewal.', 'error');
    }
  }

  $('arForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    accept([...state.selected]);
  });
  $('arClearBtn')?.addEventListener('click', () => {
    state.selected.clear();
    $('arRows')?.querySelectorAll('[data-ar-select]').forEach((el) => { el.checked = false; });
    syncSelectionUi();
  });
  $('arSelectAll')?.addEventListener('change', (e) => {
    const on = !!e.target.checked;
    state.selected.clear();
    if (on) state.rows.forEach((x) => state.selected.add(String(x.id)));
    $('arRows')?.querySelectorAll('[data-ar-select]').forEach((el) => { el.checked = on; });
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

  async function bootstrap() {
    BO_AUTH.requireLogin();
    try {
      if (window.BO_MAIN_CURRENCY?.ready) await window.BO_MAIN_CURRENCY.ready();
    } catch (_) {}
    await loadRenewals();
  }

  bootstrap();
})();
