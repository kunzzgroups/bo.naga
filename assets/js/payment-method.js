(function () {
  const tr = s => (window.MainI18n && typeof window.MainI18n.translate === 'function') ? window.MainI18n.translate(s) : s;
  function endpoint(k) { return API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS[k]; }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function clean(v) { return v == null ? '' : String(v) }
  function uploadUrl(name) {
    if (!name) return '';
    if (/^https?:\/\//i.test(name)) return name;

    const base = (API_CONFIG.STATIC_UPLOAD_BASE_URL || 'https://static.titanx7.com').replace(/\/$/, '');
    const path = String(name).trim();

    // Backend may return full upload path like /uploads/payment/xxx.png or only filename.
    if (path.startsWith('/uploads/')) return base + path;
    if (path.startsWith('uploads/')) return base + '/' + path;

    // Payment method QR is saved under uploads/payment by backend.
    return base + '/uploads/payment/' + path;
  }
  async function api(url, opt) { const res = await fetch(url, opt || { headers: { ...BO_AUTH.authHeader() } }); const json = await res.json().catch(() => ({})); if (!res.ok || json.status === 'error') throw new Error(json.message || 'Request failed'); return json; }

  function syncMethodTypeUi() {
    const type = String(document.getElementById('pmType')?.value || 'ONLINE_BANKING').toUpperCase();
    const cash = type === 'CASH';
    const title = document.getElementById('pmAccountSectionTitle');
    const bankLabel = document.getElementById('pmBankNameLabel');
    const accountLabel = document.getElementById('pmAccountNameLabel');
    const noLabel = document.getElementById('pmAccountNoLabel');
    const bank = document.getElementById('pmBankName');
    const account = document.getElementById('pmAccountName');
    const no = document.getElementById('pmAccountNo');
    const bsb = document.getElementById('pmBsb');
    const payId = document.getElementById('pmPayId');
    if (title) title.textContent = cash ? '2. Cash Details' : '2. Account Details';
    if (bankLabel) bankLabel.innerHTML = cash ? 'Cash Location / Counter' : 'Bank Name <b>*</b>';
    if (accountLabel) accountLabel.innerHTML = cash ? 'Cash Account / Drawer Name' : 'Account Name <b>*</b>';
    if (noLabel) noLabel.innerHTML = cash ? 'Reference / Drawer No.' : 'Account Number <b>*</b>';
    if (bank) bank.placeholder = cash ? 'e.g. Main Cashier / Cash Counter 1' : 'e.g. Test Bank';
    if (account) account.placeholder = cash ? 'e.g. Main Cash Float' : 'e.g. Main Account';
    if (no) no.placeholder = cash ? 'e.g. CASH-01 (optional)' : 'e.g. 001234567';
    if (bsb) bsb.disabled = cash;
    if (payId) payId.placeholder = cash ? 'e.g. CASH001 (optional)' : 'Payment ID';
    window.BO_PAYMENT_METHOD_CURRENCY?.apply(document.getElementById('pmForm'));
  }
  async function load() { const body = document.getElementById('pmBody'); body.innerHTML = '<tr><td colspan="7">Loading...</td></tr>'; try { await window.BO_PAYMENT_METHOD_CURRENCY.verify(document.getElementById('pmForm')); const json = await api(endpoint('PAYMENT_METHOD_LIST')); await window.BO_PAYMENT_METHOD_CURRENCY.verify(document.getElementById('pmForm')); const rows = (json.data && json.data.content) || []; if (!rows.length) { body.innerHTML = '<tr><td colspan="7">No payment method found.</td></tr>'; return; } body.innerHTML = rows.map(r => {
      const details = [
        r.bankName ? esc(tr('Bank:')) + ' ' + esc(r.bankName) : '',
        r.accountName ? esc(tr('Name:')) + ' ' + esc(r.accountName) : '',
        r.accountNumber ? esc(tr('Acc:')) + ' ' + esc(r.accountNumber) : '',
        r.bankBsb ? `<span data-bo-field-label="bankCode">${esc(window.BO_FIELD_LABELS?.bankCode() || 'Bank Code')}</span>: ` + esc(r.bankBsb) : '',
        r.payId ? `<span data-bo-field-label="paymentId">${esc(window.BO_FIELD_LABELS?.paymentId() || 'Payment ID')}</span>: ` + esc(r.payId) : ''
      ].filter(Boolean).join('<br>');
      const qr = r.qrImage
        ? `<a class="bo-tx-link" target="_blank" rel="noopener" href="${esc(uploadUrl(r.qrImage))}">View</a>`
        : '-';
      const statusOn = Number(r.status) === 1;
      return `<tr>
        <td>${esc(r.sortOrder || 0)}</td>
        <td><b>${esc(r.methodType)}</b></td>
        <td><b>${esc(r.displayName)}</b><br><small class="bo-tx-sub">${esc(r.subtitle)}</small></td>
        <td>${details}</td>
        <td>${qr}</td>
        <td><span class="status-pill ${statusOn ? 'active' : 'off'}">${statusOn ? 'ACTIVE' : 'INACTIVE'}</span></td>
        <td><div class="bo-tx-actions">
          <button type="button" class="bo-tx-action-btn is-edit" title="Edit" aria-label="Edit" data-edit='${esc(JSON.stringify(r))}'><i class="bi bi-pencil" aria-hidden="true"></i></button>
          <button type="button" class="bo-tx-action-btn is-reject" title="Delete" aria-label="Delete" data-del="${esc(r.id)}"><i class="bi bi-trash" aria-hidden="true"></i></button>
        </div></td>
      </tr>`;
    }).join(''); } catch (e) { body.innerHTML = '<tr><td colspan="7" class="text-danger">' + esc(e.message) + '</td></tr>'; } }
  function setVal(id, v) { const el = document.getElementById(id); if (el) el.value = v == null ? '' : v; }
  function closeModal(){ document.getElementById('pmModal')?.classList.remove('show'); } function openModal(){ document.getElementById('pmModal')?.classList.add('show'); } function reset(close=true) { document.getElementById('pmForm').reset(); setVal('pmId', ''); setVal('pmSort', '0'); setVal('pmMin', '10'); setVal('pmMax', '0'); window.BO_PM_QR?.show(''); document.getElementById('pmFormTitle').textContent = 'Create Payment Method'; document.getElementById('pmSubmitBtn').textContent = 'Create Payment Method'; syncMethodTypeUi(); if(close) closeModal(); }
  function edit(r) { setVal('pmId', r.id); setVal('pmType', r.methodType); syncMethodTypeUi(); setVal('pmStatus', r.status); setVal('pmName', r.displayName); setVal('pmSubtitle', r.subtitle); setVal('pmBankName', r.bankName); setVal('pmAccountName', r.accountName); setVal('pmAccountNo', r.accountNumber); setVal('pmBsb', r.bankBsb); setVal('pmPayId', r.payId); setVal('pmSort', r.sortOrder); setVal('pmMin', r.minAmount); setVal('pmMax', r.maxAmount); setVal('pmVipTiers', r.visibleVipTiers); setVal('pmDailyLimit', r.dailyLimit); setVal('pmAutoRotate', r.autoRotateOnLimit); setVal('pmInstructions', r.instructions); window.BO_PM_QR?.show(r.qrImage); document.getElementById('pmFormTitle').textContent = tr('Edit Payment Method') + ' #' + r.id; document.getElementById('pmSubmitBtn').textContent = 'Save Changes'; window.BO_PAYMENT_METHOD_CURRENCY?.apply(document.getElementById('pmForm')); openModal(); }
  let saving=false; async function save(e) { e.preventDefault(); if(saving)return;saving=true;const submit=document.getElementById('pmSubmitBtn');if(submit)submit.disabled=true;try{await saveOnce();}finally{saving=false;if(submit)submit.disabled=false;} } async function saveOnce(){ const fd = new FormData(); try{await window.BO_PAYMENT_METHOD_CURRENCY.verify(document.getElementById('pmForm'));window.BO_PAYMENT_METHOD_CURRENCY.append(document.getElementById('pmForm'),fd);}catch(err){alert(err.message);return;} const pairs = { id: 'pmId', methodType: 'pmType', displayName: 'pmName', subtitle: 'pmSubtitle', bankName: 'pmBankName', accountName: 'pmAccountName', accountNumber: 'pmAccountNo', bankBsb: 'pmBsb', payId: 'pmPayId', instructions: 'pmInstructions', minAmount: 'pmMin', maxAmount: 'pmMax', sortOrder: 'pmSort', visibleVipTiers: 'pmVipTiers', dailyLimit: 'pmDailyLimit', autoRotateOnLimit: 'pmAutoRotate', status: 'pmStatus' }; Object.keys(pairs).forEach(k => { const v = k==='bankBsb'&&document.getElementById('pmType').value==='CASH'&&!document.getElementById('pmId').value?'':document.getElementById(pairs[k]).value; if (v !== '' || k !== 'id') fd.append(k, v); }); const file = document.getElementById('pmQr').files[0]; if (file) fd.append('qrImage', file); try { const json = await api(endpoint('PAYMENT_METHOD_SAVE'), { method: 'POST', headers: { ...BO_AUTH.authHeader() }, body: fd }); alert(json.message || 'Saved'); reset(true); load(); } catch (err) { alert(err.message || 'Save failed'); } }
  async function del(id) { if (!(await BO_DIALOG.confirm('Delete this payment method?', {title:'Delete Payment Method', confirmText:'Delete'}))) return; try { const json = await api(endpoint('PAYMENT_METHOD_DELETE') + '/' + encodeURIComponent(id), { method: 'POST', headers: { ...BO_AUTH.authHeader() } }); alert(json.message || 'Deleted'); load(); } catch (e) { alert(e.message || 'Delete failed'); } }
  /* Page-private file re-run on every entry; the delegated edit/delete handler stacked on the
     document each time (measured: payment-method.html +1 per entry at :73). Slot: replace. */
  if(window.__boPmClick) document.removeEventListener('click',window.__boPmClick);
  window.__boPmClick = e => { const table=document.getElementById('pmBody'); if(!table||!table.contains(e.target))return;const eb = e.target.closest('[data-edit]'); if (eb) { edit(JSON.parse(eb.dataset.edit)); } const db = e.target.closest('[data-del]'); if (db) del(db.dataset.del); };
  document.addEventListener('click', window.__boPmClick);
  document.addEventListener('DOMContentLoaded', () => { window.BO_PAYMENT_METHOD_CURRENCY.init(document.getElementById('pmForm')); document.getElementById('pmType')?.addEventListener('change', syncMethodTypeUi); syncMethodTypeUi(); document.getElementById('pmForm')?.addEventListener('submit', save); document.getElementById('pmReset')?.addEventListener('click', () => reset(true)); document.getElementById('pmRefresh')?.addEventListener('click', load); document.getElementById('pmOpenCreate')?.addEventListener('click', () => { reset(false); openModal(); }); document.querySelectorAll('[data-pm-close]').forEach(b => b.addEventListener('click', closeModal)); document.getElementById('pmModal')?.addEventListener('click', e => { if(e.target.id === 'pmModal') closeModal(); }); load(); });
})();
