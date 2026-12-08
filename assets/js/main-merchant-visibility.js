(function(){
  'use strict';

  function currentUser(){
    try {
      if (window.BO_AUTH && typeof BO_AUTH.user === 'function') return BO_AUTH.user() || {};
      return JSON.parse(localStorage.getItem('bo_admin_user') || '{}') || {};
    } catch (e) { return {}; }
  }

  function isMainPortalOwner(user){
    var roleType = String((user && user.roleType) || '').toUpperCase();
    return !!(user && user.rootAdmin === true) || roleType === 'ROOT' || roleType === 'MAIN';
  }

  function pageName(){
    return (location.pathname || '').split('/').pop().toLowerCase();
  }

  function fileOf(url){
    return String(url || '').split('/').pop().split('?')[0].split('#')[0].trim().toLowerCase();
  }

  /* The pages the account's role grants (Roles & Permissions is the source of truth, via /me's
     user.menus), as a set of file names. */
  function permittedFiles(user){
    var menus = [];
    try {
      menus = (window.BO_AUTH && typeof BO_AUTH.allowedMenus === 'function') ? BO_AUTH.allowedMenus(user) : (user.menus || []);
    } catch (e) { menus = user.menus || []; }
    var files = {};
    (menus || []).forEach(function(m){
      if (m && (m.status === undefined || Number(m.status) === 1)) files[fileOf(m.url || m.href)] = 1;
    });
    return files;
  }

  function apply(){
    var user = currentUser();
    if (isMainPortalOwner(user)) return; // MAIN/ROOT keep the full Merchant portal.

    // Delegated admins (Customer Support/Leader/custom roles) see Merchant Roles & Permissions
    // and Security & Audit only when their role is granted that menu. This used to remove both
    // for every non-MAIN/ROOT account, so a role ticked for them still could not see the tabs.
    // Create Role is a drill-down of Roles & Permissions and follows its grant.
    var files = permittedFiles(user);
    var gate = {
      'main-merchant-roles.html': 'main-merchant-roles.html',
      'main-merchant-role-create.html': 'main-merchant-roles.html',
      'main-merchant-security.html': 'main-merchant-security.html'
    };
    Object.keys(gate).forEach(function(page){
      if (files[gate[page]]) return;
      document.querySelectorAll('a[href="' + page + '"], a[href^="' + page + '?"]').forEach(function(el){
        el.remove();
      });
    });

    var current = pageName();
    if (gate[current] && !files[gate[current]]) {
      location.replace('main-merchant-detail.html');
    }
  }

  /* SPA: this file is shared by every merchant page, so the router does not re-run it on a
     swap and an old {once:true} boot is no longer replayed (once means once). Its work is
     per-content, though - re-apply it on the hook the router fires after the frame has been
     replaced, with a window slot so a fresh execution of this file never stacks a second
     listener. */
  if (!window.__boMmvSpaBound) {
    window.__boMmvSpaBound = 1;
    document.addEventListener('bo:spa:content', apply);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply, {once:true});
  else apply();
})();
