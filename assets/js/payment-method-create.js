(function () {
  'use strict';
  const endpoint = (k) => API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS[k];
  const $ = (id) => document.getElementById(id);
  function setVal(id, v) { const el = $(id); if (el) el.value = v == null ? '' : v; }
  function qs() { try { return new URLSearchParams(location.search); } catch (_) { return new URLSearchParams(); } }
  function backHref() {
    const from = qs().get('from');
    if (from === 'config') return 'payment-method.html';
    return 'bank-deposit-usage.html';
  }
  async function api(url, opt) {
    const res = await fetch(url, opt || { headers: { ...BO_AUTH.authHeader() } });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.status === 'error') throw new Error(json.message || 'Request failed');
    return json;
  }
  function syncMethodTypeUi() {
    const type = String($('pmType')?.value || 'ONLINE_BANKING').toUpperCase();
    const cash = type === 'CASH';
    const title = $('pmBasicSectionTitle');
    const bankLabel = $('pmBankNameLabel');
    const accountLabel = $('pmAccountNameLabel');
    const noLabel = $('pmAccountNoLabel');
    const bank = $('pmBankName');
    const account = $('pmAccountName');
    const no = $('pmAccountNo');
    const bsb = $('pmBsb');
    const payId = $('pmPayId');
    if (title) title.textContent = cash ? '1. Method & Cash' : '1. Method & Account';
    if (bankLabel) bankLabel.innerHTML = cash ? 'Cash Location / Counter' : 'Bank Name <b>*</b>';
    if (accountLabel) accountLabel.innerHTML = cash ? 'Cash Account / Drawer Name' : 'Account Name <b>*</b>';
    if (noLabel) noLabel.innerHTML = cash ? 'Reference / Drawer No.' : 'Account Number <b>*</b>';
    if (bank) bank.placeholder = cash ? 'e.g. Main Cashier / Cash Counter 1' : 'e.g. Test Bank';
    if (account) account.placeholder = cash ? 'e.g. Main Cash Float' : 'e.g. Main Account';
    if (no) no.placeholder = cash ? 'e.g. CASH-01 (optional)' : 'e.g. 001234567';
    if (bsb) bsb.disabled = cash;
    if (payId) payId.placeholder = cash ? 'e.g. CASH001 (optional)' : 'Payment ID';
    window.BO_PAYMENT_METHOD_CURRENCY?.apply($('pmForm'));
  }
  function showVal(r){
    const raw=r&& (r.visible??r.showOnDeposit??r.isShow??r.clientVisible??r.display??r.showStatus);
    if(raw==null||raw===''){
      try{
        const o=JSON.parse(sessionStorage.getItem('bo_pm_visible_overrides')||'{}')||{};
        if(r&&r.id!=null&&Object.prototype.hasOwnProperty.call(o,String(r.id)))return Number(o[String(r.id)])===0?'0':'1';
      }catch(_){}
      return '1';
    }
    if(typeof raw==='boolean')return raw?'1':'0';
    const s=String(raw).trim().toLowerCase();
    if(s==='false'||s==='no'||s==='off')return '0';
    return Number(raw)===0?'0':'1';
  }
  /* Deposit Section: which part of the member deposit page this bank sits in (Payment Gateway or Manual Deposit).
     Sent as depositChannel; the backend keeps it once it has the field (see PAYMENT_CHANNEL_API.md). */
  function setChannel(v){
    const val=String(v||'').toUpperCase()==='GATEWAY'?'GATEWAY':'MANUAL';
    setVal('pmChannel',val);
    document.querySelectorAll('[data-pm-channel]').forEach(b=>{const on=b.dataset.pmChannel===val;b.classList.toggle('is-on',on);b.setAttribute('aria-checked',on?'true':'false');});
  }
  document.querySelectorAll('[data-pm-channel]').forEach(b=>b.addEventListener('click',()=>setChannel(b.dataset.pmChannel)));
  setChannel('MANUAL');
  function fill(r) {
    setVal('pmId', r.id);
    setVal('pmType', r.methodType);
    syncMethodTypeUi();
    setVal('pmStatus', r.status);
    setVal('pmVisible', showVal(r));
    setChannel(r.depositChannel);
    setVal('pmName', r.displayName);
    setVal('pmSubtitle', r.subtitle);
    setVal('pmBankName', r.bankName);
    setVal('pmAccountName', r.accountName);
    setVal('pmAccountNo', r.accountNumber);
    setVal('pmBsb', r.bankBsb);
    setVal('pmPayId', r.payId);
    setVal('pmSort', r.sortOrder);
    setVal('pmMin', r.minAmount);
    setVal('pmMax', r.maxAmount);
    setVal('pmVipTiers', r.visibleVipTiers);
    setVal('pmDailyLimit', r.dailyLimit);
    setVal('pmAutoRotate', r.autoRotateOnLimit);
    setVal('pmInstructions', r.instructions);
    window.BO_PM_QR?.show(r.qrImage);
    window.BO_PAYMENT_METHOD_CURRENCY?.apply($('pmForm'));
  }
  function setMode(edit) {
    const title = $('pmPageTitle');
    const submit = $('pmSubmitBtn');
    if (title) title.textContent = edit ? 'Edit Payment Method' : 'Create Payment Method';
    if (submit) submit.innerHTML = edit
      ? '<i class="bi bi-check-lg" aria-hidden="true"></i> Save Changes'
      : '<i class="bi bi-check-lg" aria-hidden="true"></i> Create Payment Method';
    document.title = edit ? 'Edit Payment Method' : 'Create Payment Method';
  }
  async function loadEdit(id) {
    setMode(true);
    await window.BO_PAYMENT_METHOD_CURRENCY.verify($('pmForm'));
    const json = await api(endpoint('PAYMENT_METHOD_LIST'));
    const rows = (json.data && json.data.content) || [];
    const row = rows.find((r) => String(r.id) === String(id));
    if (!row) throw new Error('Payment method not found');
    await window.BO_PAYMENT_METHOD_CURRENCY.verify($('pmForm'));
    fill(row);
  }
  let saving=false,ready=false;
  async function save(e) {
    e.preventDefault();
    if(saving)return;if(!ready){alert('Wait for the payment form to load.');return;}saving=true;
    try { await saveOnce(); } finally { saving=false; }
  }
  async function saveOnce() {
    const fd = new FormData();
    try{await window.BO_PAYMENT_METHOD_CURRENCY.verify($('pmForm'));window.BO_PAYMENT_METHOD_CURRENCY.append($('pmForm'),fd);}catch(err){alert(err.message);return;}
    const pairs = {
      id: 'pmId', methodType: 'pmType', displayName: 'pmName', subtitle: 'pmSubtitle',
      bankName: 'pmBankName', accountName: 'pmAccountName', accountNumber: 'pmAccountNo',
      bankBsb: 'pmBsb', payId: 'pmPayId', instructions: 'pmInstructions',
      minAmount: 'pmMin', maxAmount: 'pmMax', sortOrder: 'pmSort',
      visibleVipTiers: 'pmVipTiers', dailyLimit: 'pmDailyLimit',
      autoRotateOnLimit: 'pmAutoRotate', status: 'pmStatus', visible: 'pmVisible',
      depositChannel: 'pmChannel'
    };
    Object.keys(pairs).forEach((k) => {
      const v = k==='bankBsb' && $('pmType')?.value==='CASH' && !$('pmId')?.value ? '' : $(pairs[k])?.value;
      if (v !== '' || k !== 'id') fd.append(k, v == null ? '' : v);
    });
    const file = $('pmQr')?.files?.[0];
    if (file) fd.append('qrImage', file);
    const vis = String($('pmVisible')?.value ?? '1') === '0' ? 0 : 1;
    fd.append('showOnDeposit', String(vis));
    fd.append('isShow', String(vis));
    const idVal = $('pmId')?.value;
    if (idVal) {
      try {
        const o = JSON.parse(sessionStorage.getItem('bo_pm_visible_overrides') || '{}') || {};
        o[String(idVal)] = vis;
        sessionStorage.setItem('bo_pm_visible_overrides', JSON.stringify(o));
      } catch (_) {}
    }
    const submit = $('pmSubmitBtn');
    if (submit) submit.disabled = true;
    try {
      const json = await api(endpoint('PAYMENT_METHOD_SAVE'), {
        method: 'POST',
        headers: { ...BO_AUTH.authHeader() },
        body: fd
      });
      if(json.data?.depositChannel!==fd.get('depositChannel')){
        alert('Bank saved but deposit section was not confirmed. Check API version and re-open the existing bank before editing.');
      }else alert(json.message || 'Saved');
      location.href = backHref();
    } catch (err) {
      alert(err.message || 'Save failed');
      if (submit) submit.disabled = false;
    }
  }
  document.addEventListener('DOMContentLoaded', async () => {
    BO_AUTH.requireLogin();
    const form=$('pmForm'),submit=$('pmSubmitBtn');if(!form)return;
    ready=false;if(submit)submit.disabled=true;form.addEventListener('submit',save);
    await window.BO_PAYMENT_METHOD_CURRENCY.init(form);if(!form.isConnected)return;
    BO_AUTH.renderProfile && BO_AUTH.renderProfile();
    BO_AUTH.renderSidebar && BO_AUTH.renderSidebar();
    const back = backHref();
    const backLink = $('pmBackLink');
    const cancel = $('pmCancelBtn');
    if (backLink) backLink.href = back;
    if (cancel) cancel.href = back;
    $('pmType')?.addEventListener('change', syncMethodTypeUi);
    syncMethodTypeUi();
    const id = qs().get('id');
    if (id) {
      try { await loadEdit(id); }
      catch (err) {
        alert(err.message || 'Failed to load payment method');
        location.href = back;return;
      }
    } else {
      setMode(false);
      setVal('pmSort', '0');
      setVal('pmMin', '10');
      setVal('pmMax', '0');
      setVal('pmVisible', '1');
      setVal('pmStatus', '1');
      setChannel('MANUAL');
      window.BO_PM_QR?.show('');
    }
    if(form.isConnected){ready=true;if(submit)submit.disabled=false;}
  });
})();
