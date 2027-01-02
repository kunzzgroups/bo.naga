(function(){
  /* One copy per document - and with it one set of document-level handlers. This file is loaded
     through the dispatcher on every entry into member-deposit.html, and the router re-runs a page's
     scripts on a swap, so a second copy can arrive in the same document; a second click delegation
     would handle one bank-chip click twice (select, then unselect again). The copy that is already
     live keeps the state, and every later copy hands it the fresh frame instead. */
  if(window.BO_MEMBER_DEPOSIT_PAGE){ window.BO_MEMBER_DEPOSIT_PAGE.reinit(); return; }

  let page=1,totalPages=1,currentRows=[];
  /* The one selected bank (id) and the directory the chips/strip read: id -> {id,name,
     label,balance,balanceKnown,pending,flow}. `flow` is the selected bank's total under the
     table's current filters, filled in by load(). */
  let selectedBankId=null,bankIndex=null;
  /* Clicking the tab of the view you are already on. The router leaves a link whose URL equals the
     current one to the browser - there is nothing to swap - so without this a `data-bo-spa-link`
     tab would throw the page away and reload it. One slot, because both modules can live in the
     same document (the All workspace loads them together). */
  if(!window.__boTxSameTabGuard){
    window.__boTxSameTabGuard=1;
    document.addEventListener('click',e=>{
      const a=e.target.closest?.('.bo-tx-tab[data-bo-tx-type]');
      if(a&&a.href===location.href) e.preventDefault();
    });
  }

  /* Which view owns the shared table right now: member-transaction-page.js writes BO_TX_VIEW on
     every entry, because all three views share one document after a swap and this file stays
     loaded when its view is left. A module that no longer owns the view must stay inert - its
     click delegation and its 60s-ish realtime refresh live on `document`, which a swap does not
     replace. The table body is the second half of the test: it sits inside the frame, so it is
     only there while this page is the one on screen. */
  function ownsView(){return window.BO_TX_VIEW==='deposit'&&!!document.getElementById('depositBody');}
  /* Only page numbers — pagination-standardizer already wraps ‹ #depositPager ›. */
  function pageButtons(current,total){
    total=Math.max(1,Number(total)||1);
    current=Math.max(1,Math.min(Number(current)||1,total));
    const pages=[];
    const add=n=>{if(n>=1&&n<=total&&!pages.includes(n))pages.push(n);};
    add(1);
    for(let n=current-2;n<=current+2;n++) add(n);
    add(total);
    pages.sort((a,b)=>a-b);
    let html='',prev=0;
    pages.forEach(n=>{
      if(prev&&n-prev>1) html+='<span class="smart-page-ellipsis">…</span>';
      html+='<button type="button" class="smart-page'+(n===current?' active':'')+'" data-page="'+n+'"'+(n===current?' aria-current="page"':'')+'>'+n+'</button>';
      prev=n;
    });
    return html;
  }
  function endpoint(k){return API_CONFIG.BASE_URL+API_CONFIG.ENDPOINTS[k];}
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function num(v){const n=Number(v||0);return Number.isFinite(n)?n:0;}
  function money(v){return num(v).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});}
  function dt(v){return window.BO_FORMAT?.dateTime?window.BO_FORMAT.dateTime(v):(v?String(v).replace('T',' ').slice(0,19):'-');}
  /* Date cell = DD/MM/YYYY; the time (HH:MM:SS) is a cream pill tip on hover - the same cell the
     Member listing and Wallet Ledger use. The tip is one document-level delegation, installed
     once per document by whichever of deposit / withdraw / all-switcher loads first. */
  function dtParts(v){
    const full=dt(v);
    if(!full||full==='-') return {full:'-',day:'-',time:''};
    const m=String(full).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s+(.+)$/);
    if(m){
      const tm=String(m[4]).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      const time=tm?`${String(tm[1]).padStart(2,'0')}:${tm[2]}:${tm[3]||'00'}`:String(m[4]).trim().slice(0,8);
      return {full,day:`${String(m[3]).padStart(2,'0')}/${String(m[2]).padStart(2,'0')}/${m[1]}`,time};
    }
    return {full,day:full,time:''};
  }
  function dtCell(v){
    const p=dtParts(v);
    if(p.full==='-') return '-';
    if(!p.time) return `<span class="bo-tx-datetime">${esc(p.day)}</span>`;
    return `<span class="bo-tx-datetime" tabindex="0" data-tip="${esc(p.time)}">${esc(p.day)}</span>`;
  }
  (function installTimeTip(){
    if(window.__boTxTimeTip) return; window.__boTxTimeTip=true;
    const SEL='.bo-tx-datetime[data-tip]';
    function tipEl(){
      let t=document.getElementById('boTxTimeTip');
      if(t) return t;
      t=document.createElement('div'); t.id='boTxTimeTip'; t.className='bo-tx-time-tip';
      t.setAttribute('role','tooltip'); t.setAttribute('aria-hidden','true');
      document.body.appendChild(t); return t;
    }
    function hide(){ const t=document.getElementById('boTxTimeTip'); if(t) t.classList.remove('is-on','is-below'); }
    function show(el){
      const t=tipEl(); t.textContent=el.getAttribute('data-tip')||''; if(!t.textContent){ hide(); return; }
      t.classList.add('is-on'); t.classList.remove('is-below');
      const r=el.getBoundingClientRect(), tr=t.getBoundingClientRect();
      let top=r.top-tr.height-8, below=false;
      if(top<8){ below=true; top=r.bottom+8; }
      t.classList.toggle('is-below',below);
      t.style.left=Math.round(Math.max(8,Math.min(r.left+r.width/2-tr.width/2,window.innerWidth-tr.width-8)))+'px';
      t.style.top=Math.round(top)+'px';
    }
    const find=e=>e.target.closest&&e.target.closest(SEL);
    const leave=e=>{ const el=find(e); if(el&&!(e.relatedTarget&&el.contains(e.relatedTarget))) hide(); };
    document.addEventListener('mouseover',e=>{ const el=find(e); if(el) show(el); });
    document.addEventListener('mouseout',leave);
    document.addEventListener('focusin',e=>{ const el=find(e); if(el) show(el); });
    document.addEventListener('focusout',leave);
    document.addEventListener('keydown',e=>{ if(e.key==='Escape') hide(); });
    document.addEventListener('bo:spa:before',hide);
    window.addEventListener('scroll',hide,true);
    window.addEventListener('resize',hide);
  })();
  async function api(url,opt){const res=await fetch(url,opt||{headers:{...BO_AUTH.authHeader()}});const json=await res.json().catch(()=>({}));if(!res.ok||json.status==='error')throw new Error(json.message||'Request failed');return json;}

  let paymentMethodsCache=null;
  async function paymentMethods(force){
    if(paymentMethodsCache&&!force)return paymentMethodsCache;
    const json=await api(endpoint('PAYMENT_METHOD_LIST'));
    const d=json.data||{};
    paymentMethodsCache=Array.isArray(d)?d:(d.content||d.items||d.list||[]);
    return paymentMethodsCache;
  }
  function bankLabel(m){return [m.displayName,m.bankName,m.accountNumber].filter(Boolean).join(' · ')||('Bank #'+m.id);}
  function depositProofUrl(row){
    if(!row?.proofImage)return '';
    const raw=String(row.proofImage).trim();
    if(!raw)return '';
    if(/^https?:\/\//i.test(raw))return raw;
    const base=String(API_CONFIG.STATIC_UPLOAD_BASE_URL||'').replace(/\/api\/?$/,'').replace(/\/$/,'');
    if(raw.startsWith('/uploads/'))return base+raw;
    if(raw.startsWith('uploads/'))return base+'/'+raw;
    return base+'/uploads/deposit-proof/'+raw.replace(/^\/+/, '');
  }
  const proofBlobCache=new Map();
  function loadProofBlob(id){
    const key=String(id);
    if(proofBlobCache.has(key))return proofBlobCache.get(key);
    const base=String(API_CONFIG.BASE_URL||'').replace(/\/$/,'');
    const p=fetch(base+'/admin/member-deposit/proof/'+encodeURIComponent(id),{headers:{...BO_AUTH.authHeader()},cache:'no-store'})
      .then(res=>{if(!res.ok)throw new Error('proof '+res.status);return res.blob();})
      .then(b=>b&&b.size&&/^image\//.test(b.type||'image/')?URL.createObjectURL(b):'')
      .catch(()=>{proofBlobCache.delete(key);return '';});
    proofBlobCache.set(key,p);
    return p;
  }
  function openProofPreview(url){
    if(!url)return;
    const old=document.getElementById('depositProofPreviewPopup');if(old)old.remove();
    const wrap=document.createElement('div');wrap.id='depositProofPreviewPopup';
    wrap.innerHTML=`<div class="deposit-proof-preview-backdrop" data-proof-close><div class="deposit-proof-preview-dialog" role="dialog" aria-modal="true" aria-label="Deposit proof preview" onclick="event.stopPropagation()"><div class="deposit-proof-preview-head"><strong>Deposit Proof</strong><button type="button" data-proof-close>&times;</button></div><div class="deposit-proof-preview-body"><img src="${esc(url)}" alt="Deposit proof image"></div></div></div><style>#depositProofPreviewPopup .deposit-proof-preview-backdrop{position:fixed;inset:0;z-index:100500;background:rgba(15,23,42,.72);display:flex;align-items:center;justify-content:center;padding:24px}.deposit-proof-preview-dialog{width:min(900px,96vw);max-height:92vh;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 28px 80px rgba(0,0,0,.35)}.deposit-proof-preview-head{height:56px;padding:0 18px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #e5e7eb}.deposit-proof-preview-head strong{font-size:16px}.deposit-proof-preview-head button{border:0;background:transparent;font-size:28px;line-height:1;color:#475569}.deposit-proof-preview-body{padding:16px;background:#f8fafc;display:flex;align-items:center;justify-content:center;max-height:calc(92vh - 56px);overflow:auto}.deposit-proof-preview-body img{display:block;max-width:100%;max-height:calc(92vh - 90px);object-fit:contain;border-radius:10px;box-shadow:0 4px 20px rgba(15,23,42,.12)}</style>`;
    document.body.appendChild(wrap);
    const onKey=e=>{if(e.key==='Escape')closeProof();};
    const closeProof=()=>{document.removeEventListener('keydown',onKey);wrap.remove();};
    wrap.querySelectorAll('[data-proof-close]').forEach(el=>el.addEventListener('click',closeProof));
    wrap.__boProofClose=closeProof;
    document.addEventListener('keydown',onKey);
  }
  function norm(v){return String(v==null?'':v).trim().toLowerCase().replace(/\s+/g,' ');}
  function resolvePlayerBank(row,methods){
    if(!row||!Array.isArray(methods))return null;
    // Primary source of truth: the exact payment-method ID submitted by Naga.
    const id=row.paymentMethodId;
    if(id!=null&&id!==''){
      const byId=methods.find(m=>String(m.id)===String(id));
      if(byId)return byId;
    }
    // Backward-compatible fallback for older rows that stored a bank/display value instead of an ID.
    const rawCandidates=[row.paymentMethodDisplayName,row.paymentMethodBankName,row.paymentMethodAccountName,row.paymentMethodAccountNumber,row.paymentMethodPayId,row.paymentMethod].map(norm).filter(Boolean);
    if(!rawCandidates.length)return null;
    const exact=methods.filter(m=>rawCandidates.some(raw=>[m.displayName,m.bankName,m.accountName,m.accountNumber,m.payId].some(v=>norm(v)===raw)));
    if(exact.length===1)return exact[0];
    // A generic method type is safe only when exactly one configured bank uses that type.
    const byType=methods.filter(m=>rawCandidates.some(raw=>norm(m.methodType)===raw));
    if(byType.length===1)return byType[0];
    return null;
  }
  /* The player's name for the confirmation popup. The deposit row may carry it; otherwise the member list is
     read once (the same source Member Detail uses) and the name is filled in when it arrives. */
  function rowMemberName(row){
    return String(row?.fullName||row?.memberFullName||row?.memberName||row?.realName||row?.name||'').trim();
  }
  let memberNamesPromise=null;
  function memberNameById(memberId){
    if(memberId==null||memberId==='')return Promise.resolve('');
    if(!memberNamesPromise){
      memberNamesPromise=api(BO_AUTH.memberListUrl(),{headers:{...BO_AUTH.authHeader()}}).then(res=>{
        const d=res?.data;const list=Array.isArray(d)?d:(d?.content||d?.items||d?.list||[]);
        const map=new Map();
        list.forEach(m=>{const id=m?.id??m?.memberId??m?.userId;const n=String(m?.fullName||m?.name||m?.displayName||'').trim();const b=String(m?.bankAccountName||'').trim();if(id!=null&&(n||b))map.set(String(id),{name:n,bankAccountName:b});});
        return map;
      }).catch(()=>{memberNamesPromise=null;return new Map();});
    }
    return memberNamesPromise.then(map=>map.get(String(memberId))||{name:'',bankAccountName:''});
  }
  function initialsOf(text){
    const words=String(text||'').trim().split(/\s+/).filter(Boolean);
    if(!words.length)return '?';
    return (words.length>1?words[0][0]+words[1][0]:words[0].slice(0,2)).toUpperCase();
  }
  /* Final Deposit Confirmation (owner's pick: layout 2 of _deposit-confirm-options.html). Left: what the player
     sent - name, member, amount, the bank they chose, reference, proof. Right: what the admin decides - the bank
     that really received the money and a remark. Styles: member-approval-actions.css (.dap-*). */
  function approvalPopup(options){
    return new Promise(resolve=>{
      const old=document.getElementById('bankApprovalPopup'); if(old)old.remove();
      const row=options.row||{};
      const name=rowMemberName(row);
      const detail=options.detailSource||{};
      const details=[['Bank / Display Name',detail.displayName],['Bank Name',detail.bankName],['Account Name',detail.accountName],['Account Number',detail.accountNumber],[window.BO_FIELD_LABELS?.paymentId()||'Payment ID',detail.payId],['Method Type',detail.methodType]].filter(x=>x[1]);
      if(!details.length)details.push(['Player Selected',options.playerSelectedText||'-']);
      if(row.referenceNo)details.push(['Reference',row.referenceNo]);
      const proofUrl=depositProofUrl(row);
      const rowBankName=String(row.memberBankAccountName||row.bankAccountName||'').trim();
      const wrap=document.createElement('div');wrap.id='bankApprovalPopup';wrap.className='dap';
      wrap.innerHTML=`<div class="dap-backdrop"><div class="dap-dialog" role="dialog" aria-modal="true" aria-labelledby="dapTitle">`+
        `<div class="dap-head"><span class="dap-ico" aria-hidden="true"><i class="bi bi-wallet2"></i></span><div class="dap-titles"><h3 id="dapTitle">Final Deposit Confirmation</h3><small>Confirm the bank that actually received this money.</small></div><button type="button" class="dap-x" data-close aria-label="Close" data-bo-ui-skip><i class="bi bi-x-lg" aria-hidden="true"></i></button></div>`+
        `<div class="dap-split">`+
          `<section class="dap-left" aria-label="Deposit request">`+
            `<div class="dap-member"><span class="dap-avatar" data-dap-avatar aria-hidden="true">${esc(initialsOf(name||row.username))}</span><div class="dap-who"><span class="dap-pill"><i class="bi bi-person" aria-hidden="true"></i> Player</span><b class="dap-name${name?'':' is-pending'}" data-dap-name>${esc(name||'-')}</b><span class="dap-sub">${esc(row.username||'-')} · #${esc(row.memberId??'-')}</span><span class="dap-bankname" data-dap-bankname${rowBankName?'':' hidden'}><i class="bi bi-person-vcard" aria-hidden="true"></i><span>Bank account name</span><b data-dap-bankname-value>${esc(rowBankName)}</b></span></div></div>`+
            `<div class="dap-amount"><span>Amount</span><b>${money(row.amount)}</b></div>`+
            `<h4 class="dap-cap">Player selected bank</h4>`+
            `<dl class="dap-dl">${details.map(x=>`<dt>${esc(x[0])}</dt><dd>${esc(x[1])}</dd>`).join('')}</dl>`+
            `<h4 class="dap-cap">Proof</h4>`+(proofUrl?`<button type="button" class="dap-proof" data-proof-preview="${esc(proofUrl)}" data-bo-ui-skip title="Click to view deposit proof"><img src="${esc(proofUrl)}" alt="Deposit proof" loading="lazy"><span>Payment proof</span><em><i class="bi bi-arrows-fullscreen" aria-hidden="true"></i> View</em></button>`:`<div class="dap-proof is-empty"><span class="dap-proof-empty" aria-hidden="true"><i class="bi bi-image"></i></span><span>No proof uploaded</span></div>`)+
          `</section>`+
          `<section class="dap-right" aria-label="Approval">`+
            `<label class="dap-label" for="dapBank">${esc(options.bankLabel||'Actual Receiving Bank')}</label><select id="dapBank" class="form-select" data-bank><option value="">-- Select bank / payment method --</option>${options.methods.map(m=>`<option value="${esc(m.id)}" ${String(m.id)===String(options.defaultBankId||'')?'selected':''}>${esc(bankLabel(m))}${Number(m.status)===1?'':' [INACTIVE]'}</option>`).join('')}</select>`+
            `<label class="dap-label" for="dapRemark">Admin Remark</label><textarea id="dapRemark" class="form-control" rows="3" data-remark placeholder="Optional admin remark"></textarea>`+
            (options.warning?`<div class="dap-hint"><i class="bi bi-info-circle" aria-hidden="true"></i><span>${esc(options.warning)}</span></div>`:'')+
            `<div class="dap-foot"><button class="clean-btn" type="button" data-close>Cancel</button><button class="btn-primary-clean" type="button" data-confirm>${esc(options.confirmText||'Confirm')}</button></div>`+
          `</section>`+
        `</div></div></div>`;
      document.body.appendChild(wrap);
      if(row.memberId!=null&&(!name||!rowBankName)){
        memberNameById(row.memberId).then(info=>{
          if(!wrap.isConnected)return;
          const n=info&&info.name;
          if(!name&&n){const el=wrap.querySelector('[data-dap-name]');if(el){el.textContent=n;el.classList.remove('is-pending');}const av=wrap.querySelector('[data-dap-avatar]');if(av)av.textContent=initialsOf(n);}
          const b=info&&info.bankAccountName;
          if(!rowBankName&&b){const box=wrap.querySelector('[data-dap-bankname]');const v=wrap.querySelector('[data-dap-bankname-value]');if(box&&v){v.textContent=b;box.hidden=false;}}
        });
      }
      // Proof files are private (the static host refuses /uploads/deposit-proof/): load them through the
      // signed-in admin endpoint and show a blob URL instead of the bare file link.
      if(proofUrl&&row.id!=null){
        const btn=wrap.querySelector('[data-proof-preview]');
        loadProofBlob(row.id).then(blobUrl=>{
          if(!blobUrl||!btn||!wrap.isConnected)return;
          btn.dataset.proofPreview=blobUrl;const img=btn.querySelector('img');if(img)img.src=blobUrl;
        });
      }
      const onKey=e=>{if(e.key==='Escape')finish(null);};
      const finish=v=>{document.removeEventListener('keydown',onKey);if(window.__boDepositApprovalCancel===cancel)window.__boDepositApprovalCancel=null;wrap.remove();resolve(v);};const cancel=()=>finish(null);window.__boDepositApprovalCancel=cancel;
      document.addEventListener('keydown',onKey);
      wrap.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>finish(null));
      wrap.querySelector('[data-confirm]').onclick=()=>{const bankId=wrap.querySelector('[data-bank]').value;if(!bankId){BO_DIALOG.alert('Please select a bank/payment method.',{title:'Bank Required',type:'error'});return;}finish({paymentMethodId:Number(bankId),adminRemark:wrap.querySelector('[data-remark]').value.trim()});};
    });
  }
  function tableBodyScroll(root){
    return root?.querySelector?.('.bo-tx-table-body')
      || document.getElementById('depositTableScroll')
      || document.querySelector('.table-card .bo-tx-table-body')
      || document.querySelector('.table-card .table-wrap')
      || document.querySelector('.table-wrap');
  }
  let lockedAutoSize=null;
  function naturalRowHeight(scroll){
    const sample=scroll?.querySelector('tbody tr:not(.bo-table-fill) td:nth-child(2)') /* a one-cell Loading / empty row is far taller than a data row: never size the page from it */;
    return sample?Math.max(38, Math.round(sample.getBoundingClientRect().height)):44;
  }
  function measureAutoPageSize(){
    const scroll=tableBodyScroll();
    if(!scroll) return 12;
    const avail=Math.max(0, Math.floor(scroll.clientHeight));
    const rowH=naturalRowHeight(scroll);
    /* Floor only — never add a row that would overflow and create a scrollbar. */
    return avail>0?Math.max(1,Math.min(200,Math.floor(avail/rowH))):12;
  }
  function autoFitPageSize(){
    if(lockedAutoSize!=null) return lockedAutoSize;
    lockedAutoSize=measureAutoPageSize();
    return lockedAutoSize;
  }
  function clearLockedAutoSize(){ lockedAutoSize=null; }
  /* Show entries "-" must fit the screen with no scrollbar. The size is locked from a measurement
     taken BEFORE the rows exist (the "Loading..." row, and a table area the bank strip and footer
     may still resize), so after the rows are painted re-fit from the real rows: average the
     fractional row heights (46.4 / 46.8 at 125% scaling), round UP, and never keep a page that still
     overflows. At most twice in a row so uneven rows cannot flip-flop. Returns true when it
     re-loaded. */
  let settleStreak=0,settleAt=0;
  function settleAutoFit(){
    if(!isAutoPageSize(document.getElementById('depositSize')?.value)) return false;
    const body=document.getElementById('depositBody');
    const scroll=tableBodyScroll(body?.closest('.table-wrap'));
    if(!body||!scroll) return false;
    const rows=[...body.querySelectorAll('tr')].filter(tr=>!isPlaceholderRow(tr)&&!tr.classList.contains('bo-table-fill'));
    if(!rows.length) return false;
    const avg=rows.reduce((s,r)=>s+r.getBoundingClientRect().height,0)/rows.length;
    let want=Math.max(1,Math.min(200,Math.floor(Math.floor(scroll.clientHeight)/Math.max(38,Math.ceil(avg)))||12));
    if(scroll.scrollHeight>scroll.clientHeight+1) want=Math.max(1,Math.min(want,rows.length-1));
    if(want===lockedAutoSize) return false;
    const now=Date.now();
    settleStreak=now-settleAt<2000?settleStreak+1:1;
    settleAt=now;
    if(settleStreak>6)return false;
    lockedAutoSize=want; page=1; load();
    return true;
  }
  function isAutoPageSize(raw){
    const v=String(raw??'-').trim();
    return v===''||v==='-'||/^auto$/i.test(v);
  }
  function resolvePageSize(raw){
    const v=String(raw??'-').trim();
    if(isAutoPageSize(v)) return autoFitPageSize();
    if(/^all$/i.test(v)) return 10000;
    const n=Number(v);
    return Number.isFinite(n)&&n>0?n:autoFitPageSize();
  }
  function isPlaceholderRow(tr){
    const cells=tr.querySelectorAll('td');
    if(cells.length<=1) return true;
    const text=(tr.textContent||'').replace(/\s+/g,' ').trim().toLowerCase();
    return !text||text==='loading...'||text.startsWith('no deposit');
  }
  function resetEvenFill(body,table){
    table.classList.remove('bo-tx-evenfill');
    table.style.height='';
    body.querySelectorAll('tr.bo-table-fill').forEach(r=>r.remove());
    [...body.querySelectorAll('tr')].forEach(tr=>{
      tr.style.height='';
      tr.querySelectorAll('td').forEach(td=>{td.style.height='';td.style.minHeight='';});
    });
  }
  function evenFillRowHeights(){
    const body=document.getElementById('depositBody');
    const scroll=tableBodyScroll(body?.closest('.table-wrap'));
    const table=body?.closest('table');
    if(!body||!scroll||!table) return;
    resetEvenFill(body,table);
    if(!isAutoPageSize(document.getElementById('depositSize')?.value)) return;
    const rows=[...body.querySelectorAll('tr')].filter(tr=>!isPlaceholderRow(tr));
    if(!rows.length) return;
    void table.offsetHeight;
    const avail=Math.max(0, Math.floor(scroll.clientHeight));
    const natural=rows.reduce((sum,tr)=>sum+Math.ceil(tr.getBoundingClientRect().height),0);
    const rowH=Math.max(38, Math.round(natural/rows.length)||44);
    const gap=avail-natural;
    /* Never reload / reset page here — that broke Show "-" pagination.
       Stretch only when leftover is a seam (not enough for one more full row). */
    if(gap<2||gap>=rowH) return;
    const base=Math.floor(avail/rows.length);
    let rem=avail-(base*rows.length);
    if(base<=0) return;
    rows.forEach(tr=>{
      const h=base+(rem>0?1:0);
      if(rem>0) rem-=1;
      tr.style.height=h+'px';
      tr.querySelectorAll('td').forEach(td=>{td.style.height=h+'px';});
    });
    table.classList.add('bo-tx-evenfill');
    table.style.height=avail+'px';
    if(scroll.scrollHeight>scroll.clientHeight){
      const over=scroll.scrollHeight-scroll.clientHeight;
      const shrink=Math.ceil(over/rows.length)||1;
      rows.forEach(tr=>{
        const h=Math.max(rowH, (parseFloat(tr.style.height)||base)-shrink);
        tr.style.height=h+'px';
        tr.querySelectorAll('td').forEach(td=>{td.style.height=h+'px';});
      });
      table.style.height=Math.max(0, avail-over)+'px';
    }
  }
  function scheduleEvenFill(){
    requestAnimationFrame(()=>requestAnimationFrame(evenFillRowHeights));
  }
  function bindEvenFillObserver(){
    const scroll=tableBodyScroll();
    if(!scroll||scroll._boEvenFillObs) return;
    scroll._boEvenFillObs=new ResizeObserver(()=>{
      clearTimeout(scroll._boEvenFillTimer);
      scroll._boEvenFillTimer=setTimeout(evenFillRowHeights,32);
    });
    scroll._boEvenFillObs.observe(scroll);
  }
  function publishPagerMeta(pagination,pageSize){
    const card=document.querySelector('.table-card');
    if(!card) return;
    const total=Number(pagination?.totalElements);
    if(Number.isFinite(total)&&total>=0) card.dataset.boTotal=String(total);
    else delete card.dataset.boTotal;
    const size=Number(pageSize);
    if(Number.isFinite(size)&&size>0) card.dataset.boPageSize=String(size);
    else delete card.dataset.boPageSize;
    card.dataset.boPage=String(page);
  }
  function q(){
    const params=new URLSearchParams();
    const kw=document.getElementById('depositKeyword')?.value.trim();
    const st=document.getElementById('depositStatus')?.value.trim();
    const statusFilter=st==='ALL'?'':st;
    const from=document.getElementById('depositFrom')?.value;
    const to=document.getElementById('depositTo')?.value;
    const sz=resolvePageSize(document.getElementById('depositSize')?.value);
    if(kw)params.set('keyword',kw); if(statusFilter)params.set('status',statusFilter); if(from)params.set('dateFrom',from); if(to)params.set('dateTo',to);
    params.set('page',page); params.set('size',String(sz)); return params.toString();
  }
  function paymentKeys(m){return [m.id,m.displayName,m.bankName,m.accountName,m.accountNumber,m.payId].map(norm).filter(Boolean);}
  function matchDepositBank(row,methods){
    const finalId=String(row?.approvedPaymentMethodId??row?.paymentMethodId??'').trim();
    if(finalId){const exact=methods.find(m=>String(m.id)===finalId);if(exact)return exact;}
    const candidates=[row?.approvedPaymentMethod,row?.paymentMethod,row?.paymentMethodDisplayName,row?.paymentMethodBankName,row?.paymentMethodAccountName,row?.paymentMethodAccountNumber,row?.paymentMethodPayId,row?.paymentMethodName,row?.methodName,row?.bankName].map(norm).filter(Boolean);
    for(const c of candidates){const exact=methods.find(m=>paymentKeys(m).includes(c));if(exact)return exact;}
    for(const c of candidates){const byType=methods.filter(m=>norm(m.methodType)===c);if(byType.length===1)return byType[0];}
    return null;
  }
  async function loadApprovedDeposits(allTime){
    let all=[],p=1,guard=0;
    /* allTime: the bank strip is a page-level summary - all time, unaffected by the date range or the
       page size (owner's rule: 带有卡片的 total 显示所有). The table keeps its own filters. */
    const from=allTime?'':(document.getElementById('depositFrom')?.value||'');
    const to=allTime?'':(document.getElementById('depositTo')?.value||'');
    while(guard++<500){
      const params=new URLSearchParams({page:String(p),size:'100'});
      if(from)params.set('dateFrom',from);
      if(to)params.set('dateTo',to);
      const json=await api(endpoint('MEMBER_DEPOSIT_LIST')+'?'+params);
      const d=json.data||{};
      const rows=d.content||d.items||d.list||[];
      all.push(...rows.filter(r=>String(r?.status||'').toUpperCase()!=='REJECTED'));
      const pg=json.pagination||d.pagination||d;
      const totalPages=Number(pg.totalPages||1)||1;
      if(p>=totalPages||!rows.length)break;
      p++;
    }
    return all;
  }
  /* Every row the table's current filters select — for the one case that must see more than
     one page: a bank is selected, and the table then shows only that bank's rows. The list
     endpoint has no bank parameter, so the bank is applied here with the same
     matchDepositBank() the chips use, which is what keeps the strip's Deposit and the rows
     below it in agreement. BANK_BALANCE_API.md asks for the server-side parameter that
     would retire this. */
  async function loadBankRows(allTime){
    const all=[];
    const kw=allTime?'':(document.getElementById('depositKeyword')?.value.trim());
    const status=allTime?'':(document.getElementById('depositStatus')?.value.trim());
    const from=allTime?'':(document.getElementById('depositFrom')?.value||'');
    const to=allTime?'':(document.getElementById('depositTo')?.value||'');
    let p=1,guard=0;
    while(guard++<500){
      const params=new URLSearchParams({page:String(p),size:'100'});
      if(kw)params.set('keyword',kw);
      if(status&&status!=='ALL')params.set('status',status);
      if(from)params.set('dateFrom',from);
      if(to)params.set('dateTo',to);
      const json=await api(endpoint('MEMBER_DEPOSIT_LIST')+'?'+params);
      const d=json.data||{};
      const rows=d.content||d.items||d.list||[];
      all.push(...rows);
      const pg=json.pagination||d.pagination||d;
      const totalPages=Number(pg.totalPages||1)||1;
      if(p>=totalPages||!rows.length)break;
      p++;
    }
    return all;
  }
  /* Today's approved withdrawals, for the Withdraw row of each bank card. Today is the browser's
     own day (the date pickers' "today"); only APPROVED rows count, because a pending or rejected
     request has not left the bank. The bank is the withdrawal's funding bank, matched exactly as
     member-withdraw.js matchWithdrawBank() does, so this figure agrees with the Withdraw view. */
  function todayIso(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  async function loadTodayWithdrawals(){
    const day=todayIso(),all=[];
    let p=1,guard=0;
    while(guard++<500){
      const params=new URLSearchParams({page:String(p),size:'100',status:'APPROVED',dateFrom:day,dateTo:day});
      const json=await api(endpoint('MEMBER_WITHDRAW_LIST')+'?'+params);
      const d=json.data||{};
      const rows=d.content||d.items||d.list||[];
      all.push(...rows.filter(r=>String(r?.status||'').toUpperCase()==='APPROVED'));
      const pg=json.pagination||d.pagination||d;
      const totalPages=Number(pg.totalPages||1)||1;
      if(p>=totalPages||!rows.length)break;
      p++;
    }
    return all;
  }
  function matchWithdrawBank(row,methods){
    const id=String(row?.fundingPaymentMethodId??row?.paymentMethodId??'').trim();
    if(id){const exact=methods.find(m=>String(m.id)===id);if(exact)return exact;}
    const candidates=[row?.fundingPaymentMethod,row?.paymentMethod,row?.paymentMethodDisplayName,row?.paymentMethodBankName,row?.bankName].map(norm).filter(Boolean);
    for(const c of candidates){const hit=methods.find(m=>paymentKeys(m).includes(c));if(hit)return hit;}
    return null;
  }
  /* A card per bank, every bank complete without a click. `flow` is this bank's total under the
     table's current filters, so the figures beside the panel agree with the rows below it. */
  async function renderBankCards(){
    if(!ownsView() && window.BO_TX_VIEW!=='all') return;
    const host=document.getElementById('depositBankCards');
    if(!host)return;
    if(ownsView()){host.hidden=false;host.style.pointerEvents='';}
    // The grid's layout is keyed on this class rather than on the markup, so a page whose HTML
    // was cached before the matrix existed still gets it instead of the old 220px card grid.
    host.classList.add('bo-bank-chips');
    try{
      // Fresh payment methods: `bankUsage` moves with every approved deposit/withdrawal, so a
      // cached balance would print a stale number right after an approval.
      // A failed withdrawal fetch must not blank the deposit figures: the row prints n/a instead.
      const [methods,dated,filtered,withdrawn]=await Promise.all([
        paymentMethods(true),loadApprovedDeposits(true),loadBankRows(true),loadTodayWithdrawals().catch(()=>null)
      ]);
      if(!methods.length){
        bankIndex=null;
        host.innerHTML='<span class="bo-bank-chip is-empty">No payment methods</span>';
        return;
      }
      // `dated` counts every pending request and `filtered` sums every bank's total - both unfiltered
      // and all time, because the strip is a page-level summary (owner's rule). It used to follow the
      // date range and the table's filters so the figures would agree with the rows below; the ruling
      // puts the page total above the row detail instead.
      const previous=bankIndex;
      bankIndex=new Map(methods.map(function(m){
        const name=String(m.bankName||m.displayName||('Bank #'+m.id)).trim();
        const usage=num(m.bankUsage);
        return [String(m.id),{id:m.id,name:name,label:window.BO_BANK_SELECTOR.detailLabel(m,name),
          balance:usage,
          // A missing or zero usage figure is reported as not available rather than as a real
          // 0.00: the field is what the withdrawal flow deducts from, and 0 there already means
          // "this bank cannot fund anything".
          balanceKnown:usage>0,pending:0,flow:0,withdraw:0,withdrawKnown:withdrawn!=null}];
      }));
      (withdrawn||[]).forEach(function(r){
        const m=matchWithdrawBank(r,methods);
        const entry=m&&bankIndex.get(String(m.id));
        if(entry) entry.withdraw+=Math.abs(num(r.amount));
      });
      dated.forEach(function(r){
        const m=matchDepositBank(r,methods);
        if(!m)return;
        const entry=bankIndex.get(String(m.id));
        if(entry&&String(r?.status||'').toUpperCase()==='PENDING') entry.pending+=1;
      });
      filtered.forEach(function(r){
        const m=matchDepositBank(r,methods);
        if(!m)return;
        const entry=bankIndex.get(String(m.id));
        if(entry) entry.flow+=num(r.amount);
      });
      paintBankCards(host);
    }catch(e){
      bankIndex=null;
      host.innerHTML='<span class="bo-bank-chip is-empty">'+esc(e.message||'Failed to load')+'</span>';
    }
  }

  /* The three slots of one bank's card. Balance is the bank's own usage figure and Start is
     derived from it and the flow the table is showing; a figure that cannot be known prints `n/a`
     with the reason in its tooltip. */
  function bankColumns(){
    const cols=[];
    if(!bankIndex) return cols;
    bankIndex.forEach(function(bank){
      const hasBalance=bank.balanceKnown;
      const derived=hasBalance?bank.balance-num(bank.flow):null;
      const hasStart=derived!=null&&derived>=0;
      cols.push({
        id:bank.id,name:bank.name,count:bank.pending,selected:String(bank.id)===String(selectedBankId),
        aria:[bank.name,num(bank.pending)>0?', '+num(bank.pending)+' pending':''].join(''),
        start:{value:derived,known:hasStart,text:'n/a',
          title:hasStart?'Balance minus the deposit in this range':'Not derivable: this range holds more pending deposits than the bank balance, and pending money is not in the bank yet'},
        flow:{value:num(bank.flow),known:true,title:'Deposits in the range shown above'},
        withdraw:{value:num(bank.withdraw),known:bank.withdrawKnown,text:'n/a',
          title:bank.withdrawKnown?'Approved withdrawals paid from this bank today':'Today\'s withdrawals could not be loaded'},
        balance:{value:bank.balance,known:hasBalance,text:'n/a',title:'Bank usage from the payment method list'}
      });
    });
    return cols;
  }

  function paintBankCards(host){
    const el=host||document.getElementById('depositBankCards');
    if(!el||!window.BO_BANK_SELECTOR) return;
    el.innerHTML=window.BO_BANK_SELECTOR.bankCardsHtml(bankColumns(),money);
  }

  /* One selected bank at a time; clicking the selected column clears it. Selection decides which
     rows the table shows, and the column keeps its tint while the figures stay visible for every
     bank. Repainted in place rather than rebuilt: rebuilding would throw away the button the
     admin just clicked, and with it the keyboard focus. */
  function paintChipSelection(){
    const host=document.getElementById('depositBankCards');
    if(!host)return;
    const current=selectedBankId==null?'':String(selectedBankId);
    Array.prototype.forEach.call(host.querySelectorAll('.bo-bank-chip[data-bank-id]'),function(btn){
      const on=String(btn.dataset.bankId)===current;
      btn.classList.toggle('is-selected',on);
      btn.setAttribute('aria-pressed',on?'true':'false');
      const col=btn.closest('.bo-bank-matrix-head');
      const cells=col?[col]:([]);
      // the three figure cells of the same column: they follow the head cell in the grid
      let next=col?col.nextElementSibling:null;
      for(let i=0;i<3&&next;i++){ cells.push(next); next=next.nextElementSibling; }
      cells.forEach(function(cell){ cell.classList.toggle('is-selected',on); });
    });
  }
  function selectBank(id){
    selectedBankId=(id==null||String(id)===String(selectedBankId))?null:String(id);
    page=1;
    paintChipSelection();
    load();
  }
  function formatMethodLabel(row,methods){
    const bank=(Array.isArray(methods)?(matchDepositBank(row,methods)||resolvePlayerBank(row,methods)):null);
    const name=String(
      bank?.bankName||bank?.displayName||
      row?.approvedPaymentMethod||row?.paymentMethodBankName||row?.paymentMethodDisplayName||row?.paymentMethod||
      '-'
    ).trim()||'-';
    const account=String(
      bank?.accountNumber||
      row?.approvedPaymentMethodAccountNumber||
      row?.paymentMethodAccountNumber||
      ''
    ).trim();
    if(name==='-') return '-';
    return account?`${name} (${account})`:name;
  }
  function render(rows,pagination,methods){
    currentRows=rows; const body=document.getElementById('depositBody'); if(!body)return;
    if(!rows.length) body.innerHTML='<tr><td colspan="8">No deposit request found.</td></tr>';
    else body.innerHTML=rows.map(r=>{
      const pending=String(r.status||'').toUpperCase()==='PENDING';
      const methodLabel=formatMethodLabel(r,methods);
      return `<tr><td>${dtCell(r.createdAt)}</td><td>${esc(r.username||'-')}</td><td>${money(r.amount)}</td><td><b>${esc(methodLabel)}</b></td><td>${esc(r.referenceNo||'-')}</td><td><span class="status-pill ${r.status==='APPROVED'?'active':r.status==='REJECTED'?'off':''}">${esc(r.status||'-')}</span></td><td>${dtCell(r.processedAt)}</td><td>${pending?`<div class="bo-tx-seg" role="group"><button type="button" class="bo-tx-seg-btn is-approve" data-approve="${esc(r.id)}" data-bo-ui-skip title="Approve"><i class="bi bi-check-lg" aria-hidden="true"></i><span>Approve</span></button><button type="button" class="bo-tx-seg-btn is-reject" data-reject="${esc(r.id)}" data-bo-ui-skip title="Reject"><i class="bi bi-x-lg" aria-hidden="true"></i><span>Reject</span></button></div>`:'-'}</td></tr>`;
    }).join('');
    totalPages=Number(pagination?.totalPages)||1;
    const pageSize=resolvePageSize(document.getElementById('depositSize')?.value);
    publishPagerMeta(pagination,pageSize);
    document.getElementById('depositPager').innerHTML=pageButtons(page,totalPages);
    document.getElementById('depositPrevBtn').disabled=page<=1; document.getElementById('depositNextBtn').disabled=page>=totalPages;
    if(settleAutoFit()) return;
    scheduleEvenFill();
  }

  /* Only the newest load may paint. Selecting a bank reads every page of the current
     filters while a plain filter change reads one, so responses can arrive out of order and
     an older, unfiltered one would otherwise overwrite the bank-filtered table. */
  let loadToken=0;
  async function load(){
    if(!ownsView()) return;
    const token=++loadToken;
    const body=document.getElementById('depositBody'); if(body)body.innerHTML='<tr><td colspan="8">Loading...</td></tr>';
    try{
      if(selectedBankId!=null){
        // A bank is selected: the table shows that bank only, so the list is read for the
        // current filters and narrowed here (see loadBankRows). The same filters feed the
        // matrix's Deposit column, so the figures and the rows always agree.
        const [rows,methods]=await Promise.all([loadBankRows(),paymentMethods().catch(()=>[])]);
        if(token!==loadToken) return;
        const mine=rows.filter(r=>{const m=matchDepositBank(r,methods);return !!m&&String(m.id)===String(selectedBankId);});
        const size=resolvePageSize(document.getElementById('depositSize')?.value);
        const pages=Math.max(1,Math.ceil(mine.length/size));
        if(page>pages) page=pages;
        render(mine.slice((page-1)*size,((page-1)*size)+size),{totalElements:mine.length,totalPages:pages},methods);
        return;
      }
      const [json,methods]=await Promise.all([api(endpoint('MEMBER_DEPOSIT_LIST')+'?'+q()),paymentMethods().catch(()=>[])]);
      if(token!==loadToken) return;
      const data=json.data||{};
      // The list endpoint has existed in both ApiResponse shapes in production:
      // pagination may be top-level and rows may be data.content, data.items/list,
      // or data itself. Keep the transaction page compatible with all of them so
      // the tab count and visible rows can never disagree only because of shape.
      const rows=Array.isArray(data)?data:(data.content||data.items||data.list||json.content||json.items||json.list||[]);
      const pagination=json.pagination||data.pagination||((data&&typeof data==='object')?data:{});
      render(Array.isArray(rows)?rows:[],pagination,methods);
    }
    catch(e){if(token!==loadToken) return; if(body)body.innerHTML='<tr><td colspan="8" class="text-danger">'+esc(e.message)+'</td></tr>';}
  }
  async function action(id,type){
    const row=currentRows.find(x=>String(x.id)===String(id));
    if(type==='reject'){
      const remark=await BO_DIALOG.prompt('Enter an admin remark for this deposit request.','',{title:'Admin Remark',inputLabel:'Admin remark',confirmText:'Continue'});if(remark===null)return;
      if(!(await BO_DIALOG.confirm('Confirm reject deposit request?',{title:'Confirm Deposit Rejection'})))return;
      try{const json=await api(endpoint('MEMBER_DEPOSIT_REJECT')+'/'+encodeURIComponent(id),{method:'POST',headers:{'Content-Type':'application/json','X-Admin-Username':String(BO_AUTH.user()?.username||'ADMIN'),...BO_AUTH.authHeader()},body:JSON.stringify({adminRemark:remark})});BO_DIALOG.alert(json.message||'Done',{title:'Deposit Updated'});await load();await renderBankCards();document.dispatchEvent(new CustomEvent('bo:wallet-request-updated',{detail:{type:'deposit',action:type,id:String(id)}}));}catch(e){BO_DIALOG.alert(e.message||'Action failed',{title:'Deposit Action Failed',type:'error'});}return;
    }
    try{
      const methods=await paymentMethods();
      const playerBank=resolvePlayerBank(row,methods);
      const playerSelectedText=playerBank?bankLabel(playerBank):(row?.paymentMethodDisplayName||row?.paymentMethod||'-');
      const detailSource=playerBank||{displayName:row?.paymentMethodDisplayName,bankName:row?.paymentMethodBankName,accountName:row?.paymentMethodAccountName,accountNumber:row?.paymentMethodAccountNumber,payId:row?.paymentMethodPayId,methodType:row?.paymentMethodMethodType};
      const picked=await approvalPopup({title:'Final Deposit Confirmation',subtitle:'Confirm the bank that actually received this money.',methods,defaultBankId:playerBank?.id,bankLabel:'Actual Receiving Bank',confirmText:'Approve Deposit',warning:playerBank?'Player-selected bank is preselected automatically. Change it only when the money was actually received by another bank.':'This older/ambiguous request does not contain a unique bank ID. Please select the actual receiving bank before approval.',row,detailSource,playerSelectedText});
      if(!picked)return;
      if(!(await BO_DIALOG.confirm(`Approve ${money(row?.amount)} and assign it to the selected receiving bank?`,{title:'Confirm Deposit Approval'})))return;
      const json=await api(endpoint('MEMBER_DEPOSIT_APPROVE')+'/'+encodeURIComponent(id),{method:'POST',headers:{'Content-Type':'application/json','X-Admin-Username':String(BO_AUTH.user()?.username||'ADMIN'),...BO_AUTH.authHeader()},body:JSON.stringify({adminRemark:picked.adminRemark,paymentMethodId:picked.paymentMethodId})});BO_DIALOG.alert(json.message||'Done',{title:'Deposit Updated'});await load();await renderBankCards();document.dispatchEvent(new CustomEvent('bo:wallet-request-updated',{detail:{type:'deposit',action:type,id:String(id)}}));
    }catch(e){BO_DIALOG.alert(e.message||'Action failed',{title:'Deposit Action Failed',type:'error'});}
  }
  document.addEventListener('click',e=>{if(!ownsView())return;const chip=e.target.closest?.('[data-bank-id]');if(chip){e.preventDefault();selectBank(chip.dataset.bankId);return;}const proof=e.target.closest?.('[data-proof-preview]');if(proof){e.preventDefault();e.stopPropagation();openProofPreview(proof.dataset.proofPreview);return;}const a=e.target.closest?.('[data-approve]'); const r=e.target.closest?.('[data-reject]'); if(a)action(a.dataset.approve,'approve'); if(r)action(r.dataset.reject,'reject');});
  async function refreshTxTabCounts(){
    const from=document.getElementById('depositFrom')?.value||'';
    const to=document.getElementById('depositTo')?.value||'';
    const status=document.getElementById('depositStatus')?.value||'';
    const statusFilter=status==='ALL'?'':status;
    async function count(key){
      const params=new URLSearchParams({page:'1',size:'1'});
      if(from)params.set('dateFrom',from); if(to)params.set('dateTo',to); if(statusFilter)params.set('status',statusFilter);
      const json=await api(endpoint(key)+'?'+params);
      const d=json.data||{}; const pg=json.pagination||d.pagination||d;
      const n=Number(pg.totalElements);
      if(Number.isFinite(n))return Math.max(0,n);
      const rows=d.content||d.items||d.list||[]; return rows.length;
    }
    try{
      const [d,w]=await Promise.all([count('MEMBER_DEPOSIT_LIST'),count('MEMBER_WITHDRAW_LIST')]);
      const set=(id,v)=>{const el=document.getElementById(id);if(el)el.textContent=String(v);};
      set('boTxCountDeposit',d);set('boTxCountWithdraw',w);set('boTxCountAll',d+w);
    }catch(_e){}
  }
  function syncTxTypeTabs(defaultType){
    const params=new URLSearchParams(location.search);
    const type=params.get('tab')==='all'?'all':defaultType;
    document.querySelectorAll('.bo-tx-tab[data-bo-tx-type]').forEach(a=>{
      const on=a.getAttribute('data-bo-tx-type')===type;
      a.classList.toggle('is-active',on);
      if(on) a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    });
    const read=sel=>{
      const el=document.querySelector(sel);
      const n=Number(String(el?.textContent||'').replace(/[^\d.-]/g,''));
      return Number.isFinite(n)?Math.max(0,Math.round(n)):0;
    };
    refreshTxTabCounts();
    const track=document.querySelector('.bo-tx-tabs');
    if(track&&window.BO_SEG_BOUNCE) window.BO_SEG_BOUNCE.mount(track,{button:':scope > .bo-tx-tab',anim:'bounce'});
  }

  const initDepositPage=()=>{
    /* The dispatcher has already written BO_TX_VIEW for the view it asked for; this fallback only
       matters if the file is ever loaded without one, and it never overrides the All workspace -
       which keeps the deposit ids but hands the table to the switcher. */
    if(window.BO_TX_VIEW!=='all') window.BO_TX_VIEW='deposit';
    syncTxTypeTabs('deposit');
    let keywordTimer=0;
    const runSearch=()=>{page=1;clearLockedAutoSize();load();renderBankCards();refreshTxTabCounts();};
    document.getElementById('depositKeyword')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();clearTimeout(keywordTimer);runSearch();}});
    document.getElementById('depositKeyword')?.addEventListener('input',()=>{clearTimeout(keywordTimer);keywordTimer=setTimeout(runSearch,350);});
    document.getElementById('depositStatus')?.addEventListener('change',runSearch);
    document.getElementById('depositSize')?.addEventListener('change',()=>{clearLockedAutoSize();runSearch();});
    ['depositFrom','depositTo'].forEach(id=>document.getElementById(id)?.addEventListener('change',runSearch));
    document.getElementById('depositPrevBtn')?.addEventListener('click',()=>{if(page>1){page--;load();}}); document.getElementById('depositNextBtn')?.addEventListener('click',()=>{if(page<totalPages){page++;load();}});
    document.getElementById('depositPager')?.addEventListener('click',e=>{const b=e.target.closest('[data-page]');if(!b)return;const n=Number(b.dataset.page);if(n>=1&&n<=totalPages&&n!==page){page=n;load();}});
    bindEvenFillObserver();
    const tableBodyScroll=document.getElementById('depositTableScroll');
    const tableHead=tableBodyScroll?.closest('.table-wrap')?.querySelector('.bo-tx-table-head');
    if(tableBodyScroll&&tableHead){
      tableBodyScroll.addEventListener('scroll',()=>{tableHead.scrollLeft=tableBodyScroll.scrollLeft;},{passive:true});
    }
    requestAnimationFrame(()=>requestAnimationFrame(async ()=>{
      try{await renderBankCards();}catch(e){}
      clearLockedAutoSize();
      load();
    }));
    let resizeTimer=0;
    /* `resize` is on window and window outlives the frame, so a per-entry listener would leave one
       more behind on every entry into this view (SPA.md section 4, rule 2). One slot, rebound to
       the newest closure so it always reads the control that is on screen. */
    const onResize=()=>{
        if(!isAutoPageSize(document.getElementById('depositSize')?.value)) return;
      clearTimeout(resizeTimer);
      resizeTimer=setTimeout(()=>{
        const prev=lockedAutoSize;
        clearLockedAutoSize();
        const next=autoFitPageSize();
        if(next!==prev){page=1;load();}
        else evenFillRowHeights();
      },180);
    };
    if(window.__boTxDepositResize) window.removeEventListener('resize',window.__boTxDepositResize);
    window.__boTxDepositResize=onResize;
    window.addEventListener('resize',onResize);
  };
  /* Reached by the dispatcher and by the router instead of a second copy of this file - see the
     guard at the top. */
  /* SPA: the frame is replaced as a cut, so transient overlays this page put on `body` must
     close themselves before the swap - otherwise they outlive the page that owns them. */
  if(window.__boDepositSpaCleanup) document.removeEventListener('bo:spa:before',window.__boDepositSpaCleanup);
  window.__boDepositSpaCleanup=function(){
    if(window.__boDepositApprovalCancel){try{window.__boDepositApprovalCancel();}catch(e){}}
    const pp=document.getElementById('depositProofPreviewPopup');
    if(pp){ if(pp.__boProofClose) try{pp.__boProofClose();}catch(e){} else pp.remove(); }
  };
  document.addEventListener('bo:spa:before',window.__boDepositSpaCleanup);
  window.BO_MEMBER_DEPOSIT_PAGE={reinit:initDepositPage,renderBankSummary:renderBankCards};
  document.dispatchEvent(new Event('bo:deposit-module-ready'));
  window.BO_FIELD_LABELS?.load();
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',initDepositPage,{once:true});
  else initDepositPage();
})();
