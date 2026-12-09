document.addEventListener('DOMContentLoaded',function(){
  const $=id=>document.getElementById(id);const body=$('fundBody');if(!body)return;
  const fields=['id','brand_id','member_id','provider_code','reference_no','operation_type','status','phase','accounting_currency','amount','remote_amount','local_debit','local_credit','main_amount','bonus_amount','session_id','evidence_reference','reviewed_by','updated_at'];
  const endpoint=String(API_CONFIG.BASE_URL).replace(/\/$/,'')+'/admin/player-provider-session';
  let requestId=0,busy=false;
  function eligible(row){return row.status==='REVIEW' && row.operation_type==='WITHDRAW' && ['WITHDRAW_DISPATCH','CONFIRMED_NO_DEBIT','NOT_DISPATCHED'].includes(row.phase) && row.remote_amount==null && Number(row.session_id)>0 && Number(row.local_credit||0)===0;}
  async function requeue(row,button){
    if(busy||!eligible(row))return;
    const evidence=window.prompt('Enter independent provider confirmation reference (ticket/order evidence; 3–120 characters). Do not enter a password or token.');
    if(evidence==null)return;
    if(!/^[A-Za-z0-9_.:/-]{3,120}$/.test(evidence.trim())){window.alert('Invalid confirmation reference.');return;}
    const exact=window.prompt('Only proceed if the provider has independently confirmed that order '+row.reference_no+' did NOT debit funds, no game is pending, and no local return was credited. Type the exact original reference to attest.');
    if(exact!==String(row.reference_no))return;
    busy=true;button.disabled=true;$('fundMessage').textContent='Submitting verified requeue...';
    try{
      const res=await fetch(endpoint+'/verified-requeue/'+encodeURIComponent(row.session_id),{method:'POST',headers:{...BO_AUTH.authHeader(),'Content-Type':'application/json','X-Brand-Id':String(row.brand_id)},body:JSON.stringify({confirmation:'NO_DEBIT_NO_PENDING_GAME',evidenceReference:evidence.trim(),referenceNo:exact})});
      const json=await res.json();if(!res.ok||json.status!=='success')throw new Error(json.message||'Verified requeue refused. Check the order, session age and ledger.');
      window.alert('Verified session queued. No balance was manually credited. Refresh and verify the new withdrawal and ledger.');
    }catch(e){window.alert(e.message||'Verified requeue failed');}
    finally{busy=false;button.disabled=false;await load();}
  }
  function depositEligible(row){return row.status==='REVIEW' && ['LAUNCH','DEPOSIT'].includes(row.operation_type) && row.phase==='DEPOSIT_DISPATCH' && row.remote_amount==null && row.local_debit!=null && row.local_credit!=null && Number(row.local_debit)===0 && Number(row.local_credit)===0;}
  async function resolveNoCredit(row,button){
    if(busy||!depositEligible(row))return;
    const evidence=window.prompt('Enter independent provider confirmation ticket/order reference proving that this exact deposit was finally rejected and NOT credited. Do not enter credentials.');
    if(evidence==null)return;
    if(!/^[A-Za-z0-9_.:/-]{3,120}$/.test(evidence.trim())){window.alert('Invalid confirmation reference.');return;}
    const exact=window.prompt('Only proceed if the provider independently confirms NO CREDIT and NO pending transaction/game for '+row.reference_no+' (brand '+row.brand_id+', member '+row.member_id+', provider '+row.provider_code+'). A zero balance or HTTP 200 alone is NOT evidence. Type the exact original reference to attest.');
    if(exact!==String(row.reference_no))return;
    busy=true;button.disabled=true;$('fundMessage').textContent='Checking verified deposit rejection...';
    try{
      const res=await fetch(endpoint+'/verified-no-credit/'+encodeURIComponent(row.id),{method:'POST',headers:{...BO_AUTH.authHeader(),'Content-Type':'application/json','X-Brand-Id':String(row.brand_id)},body:JSON.stringify({confirmation:'NO_CREDIT_NO_PENDING_GAME',evidenceReference:evidence.trim(),referenceNo:exact})});
      const json=await res.json();if(!res.ok||json.status!=='success')throw new Error(json.message||'Verified resolution refused. Reconcile original order, session and ledgers.');
      window.alert('Verified rejected deposit resolved. No balance was credited or debited.');
    }catch(e){window.alert(e.message||'Verified deposit resolution failed');}
    finally{busy=false;button.disabled=false;await load();}
  }
  function reversalEligible(row){return row.status==='REVIEW' && ['LAUNCH','DEPOSIT'].includes(row.operation_type) && ((row.phase==='DEPOSIT_DISPATCH'&&row.remote_amount==null)||(row.phase==='DEPOSIT_REMOTE_CONFIRMED'&&row.remote_amount!=null)) && row.local_debit!=null && row.local_credit!=null && Number(row.local_debit)===0 && Number(row.local_credit)===0 && Number(row.amount)>0;}
  async function resolveReversed(row,button){
    if(busy||!reversalEligible(row))return;
    const evidence=window.prompt('Only after the provider has independently confirmed FINAL FULL REVERSAL of the original deposit, no pending transaction/game, and no remaining funds. Enter the distinct provider-issued reversal reference/ticket (not the original order or credentials). This does not send a withdrawal.');
    if(evidence==null)return;
    if(!/^[A-Za-z0-9_.:/-]{3,120}$/.test(evidence.trim())||evidence.trim().toLowerCase()===String(row.reference_no).toLowerCase()){window.alert('A distinct independent reversal reference is required.');return;}
    const username=window.prompt('Type the exact original provider player username confirmed by the provider (brand '+row.brand_id+', member '+row.member_id+', provider '+row.provider_code+').');
    if(username==null||!username.trim()||username.length>80)return;
    const amount=window.prompt('Type the full reversed amount confirmed by the provider in the order accounting currency '+row.accounting_currency+'. Original amount: '+row.amount+'. Partial reversals are not supported.');
    if(amount==null)return;
    if(!/^[0-9]{1,14}(?:\.[0-9]{1,4})?$/.test(amount.trim())){window.alert('Invalid reversal amount.');return;}
    const exact=window.prompt('Attest that the exact original deposit '+row.reference_no+' was fully reversed by the provider, no pending transaction/game remains, and no local debit or return was posted. Type the original reference to continue with a fresh read-only provider balance check.');
    if(exact!==String(row.reference_no))return;
    busy=true;button.disabled=true;$('fundMessage').textContent='Verifying original order and fresh remote balance...';
    try{
      const res=await fetch(endpoint+'/verified-deposit-reversed/'+encodeURIComponent(row.id),{method:'POST',headers:{...BO_AUTH.authHeader(),'Content-Type':'application/json','X-Brand-Id':String(row.brand_id)},body:JSON.stringify({confirmation:'FULL_EXTERNAL_REVERSAL_NO_PENDING_GAME',evidenceReference:evidence.trim(),referenceNo:exact,providerUsername:username.trim(),amount:amount.trim()})});
      const json=await res.json();if(!res.ok||json.status!=='success')throw new Error(json.message||'Verified reversal refused. Check original order, player, ledgers and remote balance.');
      window.alert('Verified external reversal resolved. No main or bonus wallet transfer was sent or posted.');
    }catch(e){window.alert(e.message||'Verified reversal failed; keep the fund under review.');}
    finally{busy=false;button.disabled=false;await load();}
  }
  async function load(){const current=++requestId;$('fundMessage').textContent='Loading...';$('fundRefresh').disabled=true;
    try{const q=new URLSearchParams({status:$('fundStatus').value,limit:'500'});if($('fundMember').value)q.set('memberId',$('fundMember').value);
      const res=await fetch(endpoint+'/fund-integrity?'+q,{headers:{...BO_AUTH.authHeader()},cache:'no-store'});
      const json=await res.json();if(current!==requestId)return;if(!res.ok||json.status!=='success')throw new Error('Access denied or fund journal unavailable');
      body.replaceChildren();for(const row of json.data||[]){const tr=document.createElement('tr');for(const key of fields){const td=document.createElement('td');td.textContent=row[key]==null?'—':String(row[key]);tr.append(td);}
        const action=document.createElement('td');if(eligible(row)){const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline-secondary';b.textContent='Verified requeue';b.addEventListener('click',()=>requeue(row,b));action.append(b);}else{if(depositEligible(row)){const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline-secondary';b.textContent='Verified no credit';b.addEventListener('click',()=>resolveNoCredit(row,b));action.append(b);}if(reversalEligible(row)){const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline-secondary ms-1';b.textContent='Verified external reversal';b.addEventListener('click',()=>resolveReversed(row,b));action.append(b);}if(!depositEligible(row)&&!reversalEligible(row))action.textContent='—';}tr.append(action);body.append(tr);}
      $('fundMessage').textContent=(json.data||[]).length+' records (maximum 500; filter by member for targeted review).';
    }catch(e){if(current===requestId){body.replaceChildren();$('fundMessage').textContent=e.message||'Unable to load fund journal';}}
    finally{if(current===requestId)$('fundRefresh').disabled=false;}
  }
  $('fundRefresh').addEventListener('click',load);$('fundStatus').addEventListener('change',load);load();
});
