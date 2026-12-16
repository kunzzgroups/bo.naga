(function(){
  const form = document.getElementById('changePasswordForm');
  const statusEl = document.getElementById('changePasswordStatus');
  function setStatus(message, type){ statusEl.textContent = message || ''; statusEl.className = 'upload-status mb-3 ' + (type || ''); }
  /* Bound once per form ELEMENT, not once per script run: the router re-runs this file on
     every entry (the page carries data-bo-spa-rerun, because main-profile.html loads the same
     file), and the form it binds is a fresh clone each time - while an unguarded
     addEventListener would stack a second handler and POST the change twice per submit. */
  const val = id => (document.getElementById(id) || {}).value || '';
  async function changePassword(){
    if(!val('currentPassword') || !val('newPassword') || !val('confirmPassword')){ setStatus('Fill in all three password fields.', 'error'); return false; }
    if(val('newPassword').length < 8){ setStatus('New password must be at least 8 characters.', 'error'); return false; }
    const newPassword = document.getElementById('newPassword').value;
    const confirmPassword = document.getElementById('confirmPassword').value;
    if(newPassword !== confirmPassword){ setStatus('Confirm password does not match.', 'error'); return false; }
    setStatus('Changing password...', '');
    try{
      const res = await fetch(BO_AUTH.changePasswordUrl(), {
        method:'POST', headers:{'Content-Type':'application/json', ...BO_AUTH.authHeader()},
        body: JSON.stringify({ currentPassword: document.getElementById('currentPassword').value, newPassword })
      });
      const json = await res.json().catch(() => ({}));
      if(!res.ok || json.status === 'error') throw new Error(json.message || 'Change password failed');
      form.reset(); setStatus(json.message || 'Password changed successfully', 'success');
      return true;
    }catch(err){ setStatus(err.message || 'Change password failed', 'error'); return false; }
  }
  window.BO_CHANGE_PASSWORD = {
    save: changePassword,
    filled: function(){ return !!(val('currentPassword') || val('newPassword') || val('confirmPassword')); },
    reset: function(){ if (form) form.reset(); setStatus('', ''); }
  };
  if (form && form.dataset.cpSubmitBound !== '1') {
    form.dataset.cpSubmitBound = '1';
    form.addEventListener('submit', function(e){ e.preventDefault(); changePassword(); });
  }
})();
