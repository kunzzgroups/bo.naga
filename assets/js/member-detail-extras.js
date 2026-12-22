/* Member Detail - "Bonus Release" (Money group) and "VIP" (Account group).
   Both reuse endpoints the BO already calls: /admin/operations/bulk-bonus with this one member id (the same payload the
   Promo Adjustment page sends), and the VIP experience / reward log + adjust endpoints of the VIP module. A tab is
   shown only to an admin who already holds the matching module's menu, so nothing new is opened up by living here. */
(function(){
  'use strict';
  const by = id => document.getElementById(id);
  const tr = s => (window.MainI18n && typeof window.MainI18n.translate === 'function') ? window.MainI18n.translate(s) : s;
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = v => Number(v || 0).toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2});
  const when = v => String(v || '-').replace('T', ' ').replace(/\.\d+.*$/, '').replace(/Z$/, '');
  const memberIdOf = m => m ? (m.id ?? m.memberId ?? m.userId ?? '') : '';

  function menuAccess(){
    const u = (window.BO_AUTH && BO_AUTH.user && BO_AUTH.user()) || {}, menus = Array.isArray(u.menus) ? u.menus : [];
    return {
      root: u.rootAdmin === true || Number(u.rootAdmin) === 1 || String(u.roleType || '').toUpperCase() === 'ROOT',
      any: menus.length > 0,
      files: menus.map(m => String((m && m.url) || '').split('/').pop().split('?')[0].toLowerCase()),
      keys: menus.map(m => String((m && (m.menuKey || m.key)) || '').toLowerCase())
    };
  }
  // Set once the points API itself answers 401/403: the menu check passed but the server still says no.
  let pointsDenied = false, pointsProbed = '';
  /* Follow the menus the sidebar is built from. ROOT gets every page anyway, but a brand that doesn't have the
     module (no menu row) shouldn't show its tab either; ROOT only bypasses when the account has no menu list at all. */
  function holds(files,keys=[]){ const x = menuAccess(); return (x.root && !x.any) || keys.some(k => x.keys.includes(k)) || files.some(f => x.files.includes(f)); }
  function allowed(tab){
    if(tab === 'bonus') return holds(['bulk-bonus-adjustment.html'],['bulk_bonus_adjustment']);
    if(tab === 'points') return !pointsDenied && holds(['t1-points-report.html'],['t1_points_report']);
    if(tab === 'vip') return holds(['vip-management.html'],['vip_management']);
    if(tab === 'fund') return holds(['provider-fund-integrity.html']);
    return false;
  }
  const canAdjustExp = () => allowed('vip');
  function applyAccess(){
    ['bonus','points','vip'].forEach(tab => {
      const btn = document.querySelector('[data-wallet-tab="' + tab + '"]');
      if(btn) btn.hidden = !allowed(tab);
    });
  }

  async function call(url, options){
    const o = options || {};
    const res = await fetch(url, {...o, headers:{...BO_AUTH.authHeader(), ...(o.headers || {})}, cache:'no-store'});
    const json = await res.json().catch(() => ({}));
    if(!res.ok || json.status === 'error') throw new Error(json.message || ('Request failed (HTTP ' + res.status + ')'));
    return json;
  }
  const rowsOf = json => { const d = json && json.data; return Array.isArray(d) ? d : (d && Array.isArray(d.content) ? d.content : []); };
  function say(id, text, kind){ const el = by(id); if(!el) return; el.textContent = text || ''; el.className = 'upload-status' + (kind ? ' ' + kind : ''); }
  function tableMessage(id, cols, text){ const b = by(id); if(b) b.innerHTML = '<tr><td colspan="' + cols + '">' + esc(text) + '</td></tr>'; }
  async function confirmed(text, title, confirmText){
    if(window.BO_DIALOG && BO_DIALOG.confirm) return !!(await BO_DIALOG.confirm(text, {title, confirmText}));
    return window.confirm(text);
  }

  let member = null;
  const isCurrent = id => String(memberIdOf(member)) === String(id) && !!by('memberBonusHistory');

  /* ---------------- Bonus Release ---------------- */
  let promotions = [], bonusBusy = false;
  function liveNow(p){
    if(Number(p.status) !== 1) return false;
    const now = Date.now(), t = v => v ? Date.parse(v) : null;
    return !(t(p.startAt) && now < t(p.startAt)) && !(t(p.endAt) && now > t(p.endAt)) &&
      !(t(p.claimStartAt) && now < t(p.claimStartAt)) && !(t(p.claimEndAt) && now > t(p.claimEndAt));
  }
  const selectedPromotion = () => promotions.find(p => String(p.id) === String(by('memberBonusPromotion')?.value || ''));
  function promotionHelp(){
    const help = by('memberBonusPromotionHelp'); if(!help) return;
    const p = selectedPromotion();
    if(!p){ help.textContent = 'Applies that promotion’s turnover / rollover / withdraw rules.'; return; }
    const max = Number(p.maxWithdraw || 0);
    help.textContent = String(p.freeCreditWallet || 'MAIN_WALLET').replaceAll('_', ' ') + ' · ' + tr('turnover') + ' ' + Number(p.turnover || 0) +
      'x / ' + tr('rollover') + ' ' + Number(p.rollover || 0) + 'x' + (max > 0 ? ' · ' + tr('max withdraw') + ' ' + money(max) : '');
  }
  async function loadPromotions(){
    const sel = by('memberBonusPromotion'); if(!sel) return;
    const keep = sel.value;
    try{
      promotions = rowsOf(await call(API_CONFIG.BASE_URL + '/admin/promotion/list')).filter(liveNow);
      sel.innerHTML = '<option value="">' + (promotions.length ? '-- Select promotion bonus --' : 'No active promotion') + '</option>' +
        promotions.map(p => '<option value="' + Number(p.id) + '">' + esc(p.name || 'Promotion') + '</option>').join('');
      if(promotions.some(p => String(p.id) === keep)) sel.value = keep;
    }catch(e){ promotions = []; sel.innerHTML = '<option value="">Unable to load promotions</option>'; say('memberBonusStatus', e.message, 'error'); }
    promotionHelp();
  }
  /* Recent Bonus Records (owner picked option A): day with the time in the cream hover tip, a readable type pill
     with the remark / operator under it, balance before -> after, reference with a copy button, All / Credit / Debit. */
  let bonusRows = [], bonusFilter = 'all';
  const bonusLabel = r => {
    const t = String(r.ledgerType || r.type || '').toUpperCase();
    if(Number(r.amount) < 0) return 'Bonus debit';
    if(t === 'PROMOTION_BONUS') return 'Promotion bonus';
    if(t.includes('REBATE')) return 'Rebate bonus';
    return t ? t.replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase()) : 'Bonus entry';
  };
  function drawBonusRows(){
    const body = by('memberBonusHistory'); if(!body) return;
    const rows = bonusRows.filter(r => bonusFilter === 'all' || (bonusFilter === 'debit' ? Number(r.amount) < 0 : Number(r.amount) >= 0));
    if(!bonusRows.length){ tableMessage('memberBonusHistory', 5, 'No bonus record in the latest 100 ledger entries.'); return; }
    if(!rows.length){ tableMessage('memberBonusHistory', 5, bonusFilter === 'debit' ? 'No bonus debit in these records.' : 'No bonus credit in these records.'); return; }
    body.innerHTML = rows.map(r => {
      const full = when(r.createdAt || r.created_at), m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/.exec(full);
      const day = m ? m[3] + '/' + m[2] + '/' + m[1] : full, time = m ? m[4] : '';
      const amt = Number(r.amount || 0), neg = amt < 0;
      const after = r.afterBalance, before = r.beforeBalance != null ? r.beforeBalance : (after != null ? Number(after) - amt : null);
      const who = r.createdBy || r.adjustedBy || r.approvedBy || '';
      const note = [r.remark || r.reason || '', who].filter(Boolean).join(' · ');
      const ref = r.referenceNo || r.externalTxId || '';
      return '<tr><td><span class="md-bonus-when"' + (time ? ' data-bonus-tip="' + esc(time) + '" tabindex="0"' : '') + '>' + esc(day) + '</span></td>' +
        '<td><span class="md-bonus-pill ' + (neg ? 'is-debit' : 'is-credit') + '"><i class="bi ' + (neg ? 'bi-dash-circle' : 'bi-gift') + '" aria-hidden="true"></i>' + esc(tr(bonusLabel(r))) + '</span>' +
        (note ? '<span class="md-bonus-note" title="' + esc(note) + '">' + esc(note) + '</span>' : '') + '</td>' +
        '<td class="md-bonus-amt ' + (neg ? 'is-debit' : 'is-credit') + '">' + (amt > 0 ? '+' : neg ? '−' : '') + money(Math.abs(amt)) + '</td>' +
        '<td class="md-bonus-bal">' + (before != null ? money(before) + '<span class="md-bonus-arrow">→</span>' : '') + (after != null ? money(after) : '-') + '</td>' +
        '<td>' + (ref ? '<span class="md-bonus-ref" title="' + esc(ref) + '">' + esc(ref) + '</span><button type="button" class="md-bonus-copy" data-bo-ui-skip data-bonus-copy="' + esc(ref) + '" aria-label="' + esc(tr('Copy reference')) + '"><i class="bi bi-copy" aria-hidden="true"></i></button>' : '-') + '</td></tr>';
    }).join('');
  }
  function bonusTip(el){
    let tip = document.getElementById('umTimeTip');
    if(!tip){ tip = document.createElement('div'); tip.id = 'umTimeTip'; tip.className = 'um-time-tip'; tip.setAttribute('role','tooltip'); document.body.appendChild(tip); }
    if(!el){ tip.classList.remove('is-on'); return; }
    tip.textContent = el.getAttribute('data-bonus-tip') || ''; tip.classList.add('is-on');
    const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
    let top = r.top - t.height - 8; if(top < 8) top = r.bottom + 8;
    tip.style.left = Math.round(Math.max(8, Math.min(r.left + r.width / 2 - t.width / 2, innerWidth - t.width - 8))) + 'px';
    tip.style.top = Math.round(top) + 'px';
  }
  /* document-level, one window slot (SPA re-runs this script) */
  if(window.__mdBonusUi){ ['click','mouseover','mouseout','focusin','focusout'].forEach(t => document.removeEventListener(t, window.__mdBonusUi)); }
  window.__mdBonusUi = e => {
    const t = e.target;
    if(e.type === 'click'){
      const f = t.closest && t.closest('[data-bonus-filter]');
      if(f){ bonusFilter = f.getAttribute('data-bonus-filter'); document.querySelectorAll('[data-bonus-filter]').forEach(b => b.classList.toggle('is-on', b === f)); drawBonusRows(); return; }
      const c = t.closest && t.closest('[data-bonus-copy]');
      if(c){ const v = c.getAttribute('data-bonus-copy'); (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => { c.classList.add('is-done'); setTimeout(() => c.classList.remove('is-done'), 1200); }).catch(() => {}); }
      return;
    }
    const w = t.closest && t.closest('[data-bonus-tip]');
    if(e.type === 'mouseover' || e.type === 'focusin'){ if(w) bonusTip(w); }
    else if(w && !(e.relatedTarget && w.contains(e.relatedTarget))) bonusTip(null);
  };
  ['click','mouseover','mouseout','focusin','focusout'].forEach(t => document.addEventListener(t, window.__mdBonusUi));

  async function loadBonusHistory(){
    const id = memberIdOf(member); if(!id) return;
    tableMessage('memberBonusHistory', 5, 'Loading bonus records...');
    try{
      const q = new URLSearchParams({memberId:String(id), page:'1', size:'100'});
      const all = rowsOf(await call(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.WALLET_LEDGER_LIST + '?' + q));
      if(!isCurrent(id)) return;
      const rows = all.filter(r => /BONUS/i.test(String(r.ledgerType || r.type || '') + ' ' + String(r.referenceNo || '')))
        .sort((a, b) => String(b.createdAt || b.created_at || '').localeCompare(String(a.createdAt || a.created_at || ''))).slice(0, 10);
      bonusRows = rows;
      drawBonusRows();
    }catch(e){ if(isCurrent(id)) tableMessage('memberBonusHistory', 5, e.message); }
  }
  async function releaseBonus(){
    if(bonusBusy) return;
    const id = memberIdOf(member); if(!id){ say('memberBonusStatus', 'Member is still loading.', 'error'); return; }
    const p = selectedPromotion(), type = by('memberBonusType').value, amount = Number(by('memberBonusAmount').value);
    const reasonCode = by('memberBonusReason').value.trim(), remark = by('memberBonusRemark').value.trim();
    if(!p) return say('memberBonusStatus', 'Please select a promotion bonus.', 'error');
    if(!(Number.isFinite(amount) && amount > 0)) return say('memberBonusStatus', 'Enter an amount greater than 0.', 'error');
    if(!remark) return say('memberBonusStatus', 'Please add a remark for the audit record.', 'error');
    bonusBusy = true; const btn = by('memberBonusSubmit'); btn.disabled = true;
    try{
      const name = member.username || ('#' + id);
      const ok = await confirmed((type === 'DEBIT' ? 'Debit ' : 'Release ') + money(amount) + ' bonus ' + (type === 'DEBIT' ? 'from ' : 'to ') + name + ' (ID ' + id + ')\nPromotion: ' + (p.name || p.id) + '\nRemark: ' + remark,
        type === 'DEBIT' ? 'Confirm Bonus Debit' : 'Confirm Bonus Release', 'Confirm');
      if(!ok || !isCurrent(id)) return;
      say('memberBonusStatus', 'Processing...', '');
      const json = await call(API_CONFIG.BASE_URL + '/admin/operations/bulk-bonus', {method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({memberIds:[Number(id)], promotionId:Number(p.id), amount:type === 'DEBIT' ? -amount : amount, reasonCode:reasonCode || 'BONUS_ADJUSTMENT', remark, referenceNo:'BO-BONUS-' + Date.now()})});
      /* The call succeeding does not mean this member was credited: the batch endpoint reports each member's own result. */
      const row = ((json.data && json.data.results) || []).find(r => String(r.memberId) === String(id));
      if(row && row.status !== 'SUCCESS'){ say('memberBonusStatus', 'Not applied (' + row.status + '): ' + (row.message || 'see server record'), 'error'); }
      else{
        say('memberBonusStatus', row ? tr('Done. Balance') + ' ' + money(row.beforeBalance ?? row.before) + ' → ' + money(row.afterBalance ?? row.after) : (json.message || 'Submitted.'), 'success');
        by('memberBonusAmount').value = ''; by('memberBonusRemark').value = '';
      }
      await loadBonusHistory();
    }catch(e){ say('memberBonusStatus', e.message + ' - check the records below before retrying.', 'error'); await loadBonusHistory(); }
    finally{ bonusBusy = false; btn.disabled = false; }
  }

  /* ---------------- VIP ---------------- */
  let expBusy = false;
  /* The log endpoints filter by keyword (username); the rows are then matched on the member id, so a username that is a
     prefix of another one cannot leak the other member's records in. */
  async function memberLogs(endpoint){
    const id = memberIdOf(member);
    const q = new URLSearchParams({page:'1', size:'100'});
    if(member.username) q.set('keyword', member.username);
    return rowsOf(await call(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS[endpoint] + '?' + q)).filter(r => String(r.memberId) === String(id));
  }
  function paintVipHead(){
    const level = member.vipLevelName || (member.vipLevel != null && member.vipLevel !== '' ? 'VIP ' + member.vipLevel : '-');
    if(by('memberVipLevel')) by('memberVipLevel').textContent = level;
  }
  async function loadExp(){
    const id = memberIdOf(member); if(!id) return;
    tableMessage('memberVipExp', 5, 'Loading EXP records...');
    try{
      const rows = await memberLogs('VIP_EXP_LOGS');
      if(!isCurrent(id)) return;
      const latest = rows.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
      if(by('memberVipExpBalance')) by('memberVipExpBalance').textContent = latest ? Number(latest.balanceAfter || 0).toLocaleString() : '-';
      if(!rows.length){ tableMessage('memberVipExp', 5, 'No EXP record for this member.'); return; }
      rows.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      by('memberVipExp').innerHTML = rows.slice(0, 10).map(r => { const c = Number(r.experienceChange || 0); return '<tr><td>' + esc(when(r.createdAt)) + '</td><td><span class="status-pill">' + esc(r.sourceType || '-') +
        '</span></td><td><b class="' + (c < 0 ? 'text-danger' : 'text-success') + '">' + (c >= 0 ? '+' : '') + c.toLocaleString() + '</b></td><td>' + Number(r.balanceAfter || 0).toLocaleString() +
        '</td><td><small>' + esc(r.remark || r.referenceId || '-') + '</small></td></tr>'; }).join('');
    }catch(e){ if(isCurrent(id)) tableMessage('memberVipExp', 5, e.message); }
  }
  async function loadRewards(){
    const id = memberIdOf(member); if(!id) return;
    tableMessage('memberVipRewards', 5, 'Loading reward records...');
    try{
      const rows = await memberLogs('VIP_REWARD_LOGS');
      if(!isCurrent(id)) return;
      if(!rows.length){ tableMessage('memberVipRewards', 5, 'No VIP reward record for this member.'); return; }
      rows.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      by('memberVipRewards').innerHTML = rows.slice(0, 10).map(r => '<tr><td>' + esc(when(r.createdAt)) + '</td><td><span class="status-pill">' + esc(r.rewardType || '-') + '</span></td><td>' + esc(r.periodKey || '-') +
        '</td><td><b>' + money(r.rewardAmount) + '</b></td><td>' + esc(r.status || '-') + '</td></tr>').join('');
    }catch(e){ if(isCurrent(id)) tableMessage('memberVipRewards', 5, e.message); }
  }
  async function adjustExp(){
    if(expBusy) return;
    const id = memberIdOf(member); if(!id){ say('memberVipStatus', 'Member is still loading.', 'error'); return; }
    const amount = Number(by('memberVipAmount').value), reason = by('memberVipReason').value.trim();
    if(!(Number.isFinite(amount) && amount !== 0)) return say('memberVipStatus', 'Enter an EXP amount (use a minus sign to deduct).', 'error');
    if(!reason) return say('memberVipStatus', 'Please enter a reason.', 'error');
    expBusy = true; const btn = by('memberVipSubmit'); btn.disabled = true;
    try{
      const ok = await confirmed((amount > 0 ? 'Add ' : 'Deduct ') + Math.abs(amount).toLocaleString() + ' VIP EXP ' + (amount > 0 ? 'to ' : 'from ') + (member.username || ('#' + id)) + ' (ID ' + id + ')\nReason: ' + reason, 'Confirm EXP Adjustment', 'Confirm');
      if(!ok || !isCurrent(id)) return;
      say('memberVipStatus', 'Processing...', '');
      const json = await call(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.VIP_EXP_ADJUST, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({memberId:Number(id), amount, reason})});
      say('memberVipStatus', json.message || 'VIP EXP adjusted.', 'success');
      by('memberVipAmount').value = ''; by('memberVipReason').value = '';
      await loadExp();
    }catch(e){ say('memberVipStatus', e.message, 'error'); }
    finally{ expBusy = false; btn.disabled = false; }
  }

  function activate(tab, current){
    applyAccess();
    if(!allowed(tab)) return;
    member = current || null;
    if(!member) return;
    if(tab === 'bonus'){
      by('memberBonusSubmit').onclick = releaseBonus;
      by('memberBonusPromotion').onchange = promotionHelp;
      document.querySelectorAll('[data-bonus-type]').forEach(btn => {
        btn.onclick = () => {
          const type = btn.getAttribute('data-bonus-type') === 'DEBIT' ? 'DEBIT' : 'CREDIT';
          if(by('memberBonusType')) by('memberBonusType').value = type;
          document.querySelectorAll('[data-bonus-type]').forEach(b => {
            const on = b.getAttribute('data-bonus-type') === type;
            b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
          });
        };
      });
      loadPromotions(); loadBonusHistory();
    }else{
      const panel = by('memberVipAdjust'); if(panel) panel.hidden = !canAdjustExp();
      by('memberVipSubmit').onclick = adjustExp;
      paintVipHead(); loadExp(); loadRewards();
    }
  }

  /* Points & History: ask the points API once per member; if it refuses (401/403) hide the tab and leave it if open. */
  async function probe(id){
    if(!id || pointsDenied || pointsProbed === String(id) || !allowed('points')) return;
    pointsProbed = String(id);
    try{
      const res = await fetch(API_CONFIG.BASE_URL + '/admin/t1-points/member/' + encodeURIComponent(id), {headers:{...BO_AUTH.authHeader()}, cache:'no-store'});
      if(res.status !== 401 && res.status !== 403) return;
    }catch(e){ return; }
    pointsDenied = true;
    applyAccess();
    const btn = document.querySelector('[data-wallet-tab="points"]');
    if(btn && btn.classList.contains('active')) document.querySelector('[data-wallet-tab="main"]')?.click();
  }

  applyAccess();
  window.MemberDetailExtras = {activate, allowed, probe};
})();
