(function(){
  'use strict';
  var STORAGE_KEY='bo_main_language';
  var DEFAULT_LANG='en';
  var supported={en:'English','zh-CN':'简体中文'};
  var originalText=new WeakMap(), originalAttrs=new WeakMap();
  var renderedText=new WeakMap(), renderedAttrs=new WeakMap();
  var busy=false, observer=null;
  var OBSERVER_OPTIONS={childList:true,subtree:true,characterData:true};
  function lang(){ try{return localStorage.getItem(STORAGE_KEY)||DEFAULT_LANG;}catch(e){return DEFAULT_LANG;} }
  function dict(){return (window.MAIN_I18N_TRANSLATIONS||{})[lang()]||{};}
  function translated(value){
    if(lang()===DEFAULT_LANG || !value) return value;
    var d=dict(), raw=String(value), trim=raw.trim();
    if(!trim) return value;
    var hit=d[trim];
    if(hit!=null) return raw.replace(trim,hit);
    /* Labels wrapped across lines in the HTML ("Item Name\n      (Optional)") never matched a
       key: collapse inner whitespace the way the dictionary keys were written. */
    var flat=trim.replace(/\s+/g,' ');
    if(flat!==trim){ hit=d[flat]; if(hit!=null) return raw.replace(trim,hit); trim=flat; }
    var m=trim.match(/^Showing\s+(\d+)\s+to\s+(\d+)\s+of\s+(\d+)\s+(?:results|entries)$/i);
    if(m) return '显示 '+m[1]+' 至 '+m[2]+'，共 '+m[3]+' 条记录';
    m=trim.match(/^Showing\s+(\d+)\s+(?:results|entries)$/i);
    if(m) return '显示 '+m[1]+' 条记录';
    m=trim.match(/^(\d+)\s*\/\s*page$/i); if(m) return m[1]+' / 页';
    m=trim.match(/^Page\s+(\d+)\s+of\s+(\d+)$/i); if(m) return '第 '+m[1]+' 页，共 '+m[2]+' 页';
    m=trim.match(/^(\d+)\s+(?:mins?|minutes?)\s+ago$/i); if(m) return m[1]+' 分钟前';
    m=trim.match(/^(\d+)\s+(?:hrs?|hours?)\s+ago$/i); if(m) return m[1]+' 小时前';
    m=trim.match(/^(\d+)\s+days?\s+ago$/i); if(m) return m[1]+' 天前';
    m=trim.match(/^Synced\s+(\d+)\s+(?:mins?|minutes?)\s+ago$/i); if(m) return m[1]+' 分钟前已同步';
    m=trim.match(/^Synced\s+(\d+)\s+(?:hrs?|hours?)\s+ago$/i); if(m) return m[1]+' 小时前已同步';
    m=trim.match(/^(Active|Enabled|Suspended|Pending|Approved|Rejected|All)\s*\((\d+)\)$/i);
    if(m){var labels={active:'启用',enabled:'启用',suspended:'已暂停',pending:'待处理',approved:'已批准',rejected:'已拒绝',all:'全部'};return labels[m[1].toLowerCase()]+' ('+m[2]+')';}
    m=trim.match(/^Showing\s+(\d+)\s+to\s+(\d+)\s+of\s+(\d+)\s+(administrators|merchants|providers)$/i);
    if(m){var nouns={administrators:'个管理员',merchants:'个商户',providers:'个供应商'};return '显示 '+m[1]+' 至 '+m[2]+'，共 '+m[3]+' '+nouns[m[4].toLowerCase()];}
    m=trim.match(/^Showing\s+(\d+)\s+to\s+(\d+)\s+of\s+(\d+)\s+records$/i);
    if(m) return '显示 '+m[1]+' 至 '+m[2]+'，共 '+m[3]+' 条记录';
    m=trim.match(/^All\s+(.+)$/i);
    if(m && d[m[1]]) return '所有'+d[m[1]];
    m=trim.match(/^Showing\s+(\d+)\s+of\s+(\d+)\s+(?:records|entries|results)$/i);
    if(m) return '显示 '+m[1]+' 条，共 '+m[2]+' 条记录';
    m=trim.match(/^([↑↓→])\s*(\S+)\s+vs\s+last\s+(\d+)\s+days?$/i);
    if(m) return m[1]+' '+m[2]+' 较前 '+m[3]+' 天';
    m=trim.match(/^([+\-−]?\d+(?:\.\d+)?%)\s+vs\s+last\s+(\d+)\s+days?$/i);
    if(m) return '较前 '+m[2]+' 天 '+m[1];
    m=trim.match(/^\+(\d+)\s+in\s+last\s+(\d+)\s+days?$/i); if(m) return '近 '+m[2]+' 天 +'+m[1];
    m=trim.match(/^(\d+)\s+active\s+now$/i); if(m) return '当前 '+m[1]+' 个活跃';
    m=trim.match(/^(\d+)\s+need\s+review$/i); if(m) return m[1]+' 项待审核';
    m=trim.match(/^(\d+)\s+ops$/i); if(m) return m[1]+' 次操作';
    m=trim.match(/^(\d+)\s+fail$/i); if(m) return m[1]+' 次失败';
    m=trim.match(/^(\d+)\s+admin\s+actions?\s+tracked$/i); if(m) return '已记录 '+m[1]+' 次管理员操作';
    m=trim.match(/^(\d+)\s+admin\s+actions?\s+·\s+(\d+)\s+failed\s+logins?$/i); if(m) return m[1]+' 次管理员操作 · '+m[2]+' 次登录失败';
    m=trim.match(/^Automatic sync enabled\s*•\s*Last updated today at\s+(\d{1,2}:\d{2})\s*([A-Z]{2,5})?$/);
    if(m) return '已开启自动同步 • 今天 '+m[1]+(m[2]?' '+m[2]:'')+' 更新';
    m=trim.match(/^\(Day\s+(\d+)\s*[–-]\s*(\d+)\s+plateau\)$/i);
    if(m) return '（第 '+m[1]+'–'+m[2]+' 天持平）';
    m=trim.match(/^Turnover & 消耗分数 · (\d+) providers? · ready for Excel$/);
    if(m) return '流水与消耗分数 · '+m[1]+' 个供应商 · 可导出 Excel';
    m=trim.match(/^(.+?)\s+-\s+Select end date$/);
    if(m && datesOnly(m[1])) return zhDates(m[1])+' - 请选择结束日期';
    /* Dates the pages print in English ("05 Dec 2026", "05 Dec 2026 – 05 Dec 2026", "Dec 2026",
       "(05 Dec–07 Dec)", a bare "Dec" in a month grid). Only a string that is nothing but dates
       and punctuation is rewritten, so a sentence that happens to contain a date is left to the
       dictionary. */
    if(datesOnly(trim)) return zhDates(trim);
    return value;
  }
  var MONTH_NO={Jan:1,Feb:2,Mar:3,Apr:4,May:5,Jun:6,Jul:7,Aug:8,Sep:9,Oct:10,Nov:11,Dec:12};
  var MON='(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
  var DATE_TOKEN=new RegExp('\\b(\\d{1,2})\\s+'+MON+'(?:\\s+(\\d{4}))?\\b|\\b'+MON+'(?:\\s+(\\d{4}))?\\b','g');
  /* A bare month ("Dec" in a month grid) reads 十二月, the style the dictionary already uses for
     the full names ("May" is shared by both and maps to 五月); with a day or a year it is digits. */
  var MONTH_CN=['','一月','二月','三月','四月','五月','六月','七月','八月','九月','十月','十一月','十二月'];
  function zhDates(s){
    return s.replace(DATE_TOKEN,function(all,d,m,y,m2,y2){
      if(m) return (y?y+'年':'')+MONTH_NO[m]+'月'+Number(d)+'日';
      return y2?y2+'年'+MONTH_NO[m2]+'月':MONTH_CN[MONTH_NO[m2]];
    });
  }
  function datesOnly(s){
    DATE_TOKEN.lastIndex=0;
    if(!DATE_TOKEN.test(s)) return false;
    DATE_TOKEN.lastIndex=0;
    return !/[A-Za-z]/.test(s.replace(DATE_TOKEN,''));
  }
  function skip(el){return !el || el.closest('[data-main-i18n-skip],script,style,code,pre,textarea,[contenteditable="true"]');}
  /* Loop guard. Another script that watches an element and writes its English text back whenever
     it changes (bo-account-chip.js watchRole did) bounces that element with our observer: both
     callbacks are microtasks, so the chain never yields and the whole tab hangs. That script may
     write with textContent=, which makes a NEW text node each time, so the count is kept per
     element (the text node's parent, or the element whose attribute we write), not per node.
     A real page writes one element a handful of times per task; a runaway chain writes it
     thousands of times. Past WRITE_LIMIT before the next task, the node is yielded: we keep the
     other script's text, stop writing, and the chain ends. The count resets on the next
     macrotask, which a runaway chain never reaches. A yielded node stays the other script's
     until the application writes a different value into it, so the settle/refresh passes do not
     restart the fight on every task. */
  var WRITE_LIMIT=50, writes=new Map(), writesReset=false;
  var yieldedText=new WeakSet(), yieldedAttrs=new WeakMap();
  function overLimit(el){
    var c=(writes.get(el)||0)+1; writes.set(el,c);
    if(!writesReset){writesReset=true;setTimeout(function(){writes.clear();writesReset=false;},0);}
    return c>WRITE_LIMIT;
  }
  function textNode(n){
    var p=n.parentElement;if(skip(p))return;
    var current=n.nodeValue;
    if(!originalText.has(n)) originalText.set(n,current);
    else if(yieldedText.has(n)){
      if(current===originalText.get(n)) return;
      yieldedText.delete(n); originalText.set(n,current);
    }
    else {
      var lastRendered=renderedText.get(n);
      /* Only adopt a changed value when it came from the application. A value that
         equals our own last render must never become the new source language text.
         This is what makes zh-CN -> English switch immediately without a reload. */
      if(lastRendered!==undefined && current!==lastRendered) originalText.set(n,current);
    }
    var base=originalText.get(n), next=lang()===DEFAULT_LANG?base:translated(base);
    if(current!==next){
      if(overLimit(p)){originalText.set(n,current);yieldedText.add(n);renderedText.set(n,current);return;}
      n.nodeValue=next;
    }
    renderedText.set(n,next);
  }
  var attrs=['placeholder','title','aria-label'];
  function element(el){
    /* A textarea's text is what the user typed and stays untouched (textNode skips it), but its
       own placeholder/title is UI copy - so the textarea itself is not a reason to skip here. */
    if(!el || el.closest('[data-main-i18n-skip],script,style,code,pre,[contenteditable="true"]'))return;
    attrs.forEach(function(a){
      if(!el.hasAttribute(a))return;
      var rec=originalAttrs.get(el)||{}, renderedRec=renderedAttrs.get(el)||{};
      var current=el.getAttribute(a);
      var gaveUp=yieldedAttrs.get(el);
      if(!(a in rec)) rec[a]=current;
      else if(gaveUp && gaveUp[a]){
        if(current===rec[a]) return;
        delete gaveUp[a]; rec[a]=current;
      }
      else if((a in renderedRec) && current!==renderedRec[a]) rec[a]=current;
      originalAttrs.set(el,rec);
      var next=lang()===DEFAULT_LANG?rec[a]:translated(rec[a]);
      if(current!==next){
        if(overLimit(el)){
          if(!gaveUp){gaveUp={};yieldedAttrs.set(el,gaveUp);}
          gaveUp[a]=true; rec[a]=current; renderedRec[a]=current; renderedAttrs.set(el,renderedRec); return;
        }
        el.setAttribute(a,next);
      }
      renderedRec[a]=next;
      renderedAttrs.set(el,renderedRec);
    });
  }
  /* Nothing to restore until the page has shown a translation once: an English-only session
     skips every walk. That matters on BO pages, whose 1-second notification polling and table
     redraws would otherwise cost a whole-body walk per mutation batch for no visible change. */
  var everTranslated=false;
  function idle(){ return lang()===DEFAULT_LANG && !everTranslated; }
  /* The English text an element was authored with, even while it shows Chinese. Same text as
     bo-ui-standard's visibleText() (icons, spinners and badges left out), so code that decides
     something from a label - button kind there - keeps working in either language. */
  function sourceText(el){
    if(!el) return '';
    var text='';
    (function each(node){
      for(var n=node.firstChild;n;n=n.nextSibling){
        if(n.nodeType===3){
          var r=renderedText.get(n);
          text+=(r!==undefined && n.nodeValue===r && originalText.has(n)) ? originalText.get(n) : n.nodeValue;
          continue;
        }
        if(n.nodeType!==1) continue;
        if(n.matches && n.matches('i,svg,img,.spinner,.badge')) continue;
        each(n);
      }
    })(el);
    return String(text||el.value||'').replace(/\s+/g,' ').trim();
  }
  function walk(root){
    if(!root || busy)return;
    if(idle()){ document.documentElement.lang='en'; return; }
    if(lang()!==DEFAULT_LANG) everTranslated=true;
    busy=true;
    /* Temporarily stop observing while we write translated text. Otherwise every
       translation write creates another observer batch; on pages whose controllers
       also repaint the shell this can become a translate/render feedback loop. */
    var reconnect=!!observer;
    if(reconnect) observer.disconnect();
    try{
      if(root.nodeType===3) textNode(root);
      else if(root.nodeType===1 || root.nodeType===9){
        if(root.nodeType===1) element(root);
        var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT),n;
        while((n=w.nextNode())) n.nodeType===3?textNode(n):element(n);
      }
      document.documentElement.lang=lang()==='zh-CN'?'zh-CN':'en';
    } finally {
      busy=false;
      if(reconnect && document.body) observer.observe(document.body,OBSERVER_OPTIONS);
    }
  }
  function closeMenus(except){document.querySelectorAll('.main-language-menu.is-open').forEach(function(x){if(x!==except)x.classList.remove('is-open');});}
  function mount(){
    /* A switcher that is in the page but was not built by this code is a clone (the BO
       topbar is cloned on SPA swaps): it looks right but has no listeners, so rebuild it.
       Expando properties are not copied by cloneNode, which is what makes this a reliable test. */
    var existing=document.getElementById('mainLanguageSwitcher');
    if(existing){ if(existing.__boI18nBound) return; existing.remove(); }
    /* [data-main-i18n-mount] is a header-less host (login.html's corner slot next to the theme toggle). */
    /* Last resort: the .report-actions block that holds the theme toggle, wherever the page put it
       (the Agent portal's .agent-modern-head, legacy-layout BO pages). */
    var themeBtn=document.getElementById('boThemeToggle');
    var actions=document.querySelector('.report-topbar .report-actions')||document.querySelector('[data-main-i18n-mount]')||(themeBtn&&themeBtn.closest('.report-actions')); if(!actions)return;
    var theme=actions.querySelector('#boThemeToggle,.bo-theme-btn');
    var wrap=document.createElement('div');wrap.id='mainLanguageSwitcher';wrap.className='main-language-switcher';wrap.setAttribute('data-main-i18n-skip','1');
    wrap.innerHTML='<button type="button" class="bo-theme-btn main-language-btn" aria-haspopup="true" aria-expanded="false" title="Change language" aria-label="Change language"><i class="bi bi-translate" aria-hidden="true"></i></button><div class="main-language-menu" role="menu"><button type="button" data-lang="en" role="menuitem">English</button><button type="button" data-lang="zh-CN" role="menuitem">简体中文</button></div>';
    if(theme && theme.nextSibling) actions.insertBefore(wrap,theme.nextSibling); else if(theme) actions.appendChild(wrap); else actions.insertBefore(wrap,actions.firstChild);
    var btn=wrap.querySelector('.main-language-btn'), menu=wrap.querySelector('.main-language-menu');
    function sync(){menu.querySelectorAll('[data-lang]').forEach(function(x){x.classList.toggle('active',x.dataset.lang===lang());});}
    btn.addEventListener('click',function(e){e.stopPropagation();var open=!menu.classList.contains('is-open');closeMenus(menu);menu.classList.toggle('is-open',open);btn.setAttribute('aria-expanded',open?'true':'false');});
    menu.addEventListener('click',function(e){var x=e.target.closest('[data-lang]');if(!x)return;try{localStorage.setItem(STORAGE_KEY,x.dataset.lang);}catch(err){} sync();menu.classList.remove('is-open');btn.setAttribute('aria-expanded','false');walk(document.body);});
    /* One slot, not one listener per entry: the router replaces the header on every swap, so
       mount() builds a new switcher and used to add another document click handler while the
       previous one (holding the previous switcher) stayed on `document` forever. Measured on
       the Main provider pages: +1 click handler per entry. The window slot also covers a fresh
       EXECUTION of this file, where this closure's variable would be a different one. */
    if(window.__boMainI18nOutsideClick) document.removeEventListener('click',window.__boMainI18nOutsideClick);
    window.__boMainI18nOutsideClick=function(){menu.classList.remove('is-open');btn.setAttribute('aria-expanded','false');};
    document.addEventListener('click',window.__boMainI18nOutsideClick); sync();
    wrap.__boI18nBound=true;
  }
  var refreshTimer=null;
  function settleRefresh(){
    clearTimeout(refreshTimer);
    refreshTimer=setTimeout(function(){ if(!busy){mount();walk(document.body);} },0);
  }
  function start(){
    mount();walk(document.body);
    /* The router replays DOMContentLoaded for the target page's own scripts, so start() runs on
       every entry into one of the 40 pages that load this file - and the previous observer kept
       observing document.body (which survives a swap) for the rest of the session. Disconnect it
       first; the window slot also covers a fresh execution of this file, whose module variable
       would otherwise be a new one. */
    if(window.__boMainI18nObserver){try{window.__boMainI18nObserver.disconnect();}catch(e){}}
    observer=new MutationObserver(function(ms){
      if(busy){settleRefresh();return;}
      if(idle()){mount();return;}
      ms.forEach(function(m){
        if(m.type==='characterData') textNode(m.target);
        m.addedNodes.forEach(function(n){if(n.nodeType===1||n.nodeType===3)walk(n);});
      });
      mount();
      /* BO tables/pagination can redraw their footer again at the end of the same
         render cycle. Re-run once after that cycle so English cannot win the race. */
      settleRefresh();
    });
    observer.observe(document.body,OBSERVER_OPTIONS);
    window.__boMainI18nObserver=observer;
    /* Some page controllers render after DOMContentLoaded without producing a stable
       footer until API/table initialization completes. These bounded passes cover
       initial load only; the MutationObserver handles subsequent redraws. */
    [50,150,350,750,1500,2500].forEach(function(delay){setTimeout(function(){mount();walk(document.body);},delay);});
    window.addEventListener('load',function(){walk(document.body);setTimeout(function(){walk(document.body);},100);},{once:true});
  }
  /* translate(): the text this runtime would paint for an English source string. A script that
     re-asserts its own label (bo-account-chip.js watchRole) must accept this as "already right",
     or the two observers rewrite the node back and forth in one microtask chain and the tab hangs. */
  window.MainI18n={setLanguage:function(v){if(!supported[v])return;try{localStorage.setItem(STORAGE_KEY,v);}catch(e){}walk(document.body);},getLanguage:lang,refresh:function(){walk(document.body);},translate:function(v){return lang()===DEFAULT_LANG?v:translated(v);},sourceText:sourceText};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
