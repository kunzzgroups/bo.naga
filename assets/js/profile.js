(function(){
  const form = document.getElementById('profileForm');
  const statusEl = document.getElementById('profileStatus');
  if (!form && !statusEl && !document.getElementById('profileUsername')) return;
  function setStatus(message, type){
    if (!statusEl) return;
    statusEl.textContent = message || '';
    statusEl.className = 'upload-status mb-3 ' + (type || '');
  }
  let loaded = { username: '', displayName: '' };
  function fill(user){
    user = user || {};
    loaded = { username: user.username || '', displayName: user.displayName || '' };
    const username = document.getElementById('profileUsername');
    const displayName = document.getElementById('profileDisplayName');
    const adminId = document.getElementById('profileAdminId');
    const adminStatus = document.getElementById('profileAdminStatus');
    if (username) username.value = user.username || '';
    if (displayName) displayName.value = user.displayName || '';
    if (adminId) adminId.textContent = user.id || '-';
    if (adminStatus) adminStatus.textContent = Number(user.status) === 1 ? 'Active' : 'Inactive';
  }
  BO_AUTH.refreshMe().then(user => fill(user || BO_AUTH.user()));
  /* Once per form ELEMENT (the router re-runs this file on every entry - profile.html and
     main-profile.html share it - and each entry brings a fresh form; an unguarded listener
     would stack and save the profile twice per submit). */
  async function saveProfile(){
    setStatus('Saving profile...', '');
    try{
      const res = await fetch(BO_AUTH.profileUpdateUrl(), {
        method:'POST', headers:{'Content-Type':'application/json', ...BO_AUTH.authHeader()},
        body: JSON.stringify({ username: document.getElementById('profileUsername')?.value.trim() || '', displayName: document.getElementById('profileDisplayName')?.value.trim() || '' })
      });
      const json = await res.json().catch(() => ({}));
      if(!res.ok || json.status === 'error') throw new Error(json.message || 'Update profile failed');
      BO_AUTH.saveUser(json.data || {}); fill(json.data || {}); setStatus(json.message || 'Profile updated successfully', 'success');
      return true;
    }catch(err){ setStatus(err.message || 'Update profile failed', 'error'); return false; }
  }
  function profileDirty(){
    const u = document.getElementById('profileUsername'), d = document.getElementById('profileDisplayName');
    return !!u && ((u.value.trim() !== loaded.username) || ((d ? d.value.trim() : '') !== loaded.displayName));
  }
  window.BO_PROFILE = { save: saveProfile, dirty: profileDirty, reset: function(){ fill(loaded); setStatus('', ''); } };
  if (form && form.dataset.profileSubmitBound !== '1') {
    form.dataset.profileSubmitBound = '1';
    form.addEventListener('submit', function(e){ e.preventDefault(); if (profileDirty()) saveProfile(); });
  }

  /* Account Settings bottom bar (owner: one Save + Cancel at the bottom like other pages, no Save inside each card).
     Save only sends what changed: the profile if a name changed, the password if any password field is filled,
     the sounds if a dropdown changed. Cancel puts every field back to what was loaded. Bound once per element:
     this file re-runs on every SPA entry and each entry brings fresh nodes. */
  const bar = document.getElementById('acsSaveBar');
  if (bar && bar.dataset.bound !== '1') {
    bar.dataset.bound = '1';
    const saveBtn = document.getElementById('acsSave'), cancelBtn = document.getElementById('acsCancel'), barStatus = document.getElementById('acsSaveStatus');
    const sounds = document.getElementById('boNotificationSoundSettings');
    let soundDirty = false, busy = false;
    sounds?.addEventListener('change', function(e){ if (e.target.closest('[data-sound-fields]')) soundDirty = true; });
    const say = function(msg, type){ if (barStatus){ barStatus.textContent = msg || ''; barStatus.className = 'upload-status ' + (type || ''); } };
    saveBtn?.addEventListener('click', async function(){
      if (busy) return;
      const pw = window.BO_CHANGE_PASSWORD, doProfile = profileDirty(), doPw = !!(pw && pw.filled()), doSounds = soundDirty;
      if (!doProfile && !doPw && !doSounds){ say('No changes to save.', ''); return; }
      busy = true; saveBtn.disabled = true; cancelBtn && (cancelBtn.disabled = true); say('Saving...', '');
      let ok = true;
      try{
        if (doProfile) ok = (await saveProfile()) && ok;
        if (doPw) ok = (await pw.save()) && ok;
        if (doSounds){ const b = sounds && sounds.querySelector('[data-sound-save]'); if (b && !b.disabled){ b.click(); soundDirty = false; } else ok = false; }
      } finally { busy = false; saveBtn.disabled = false; cancelBtn && (cancelBtn.disabled = false); }
      say(ok ? 'Changes saved.' : 'Some changes were not saved. See the message in that section.', ok ? 'success' : 'error');
    });
    cancelBtn?.addEventListener('click', function(){
      if (busy) return;
      window.BO_PROFILE.reset();
      window.BO_CHANGE_PASSWORD?.reset();
      soundDirty = false;
      const up = document.getElementById('boSoundUpload'); if (up) up.value = '';
      document.dispatchEvent(new Event('bo:notification-sounds-changed'));
      say('', '');
    });
  }
})();
