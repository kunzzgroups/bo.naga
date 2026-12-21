document.addEventListener('DOMContentLoaded',function(){
  const $=id=>document.getElementById(id);const body=$('fundBody');if(!body)return;
  const fields=['id','brand_id','member_id','provider_code','reference_no','operation_type','status','phase','accounting_currency','amount','remote_amount','local_debit','local_credit','main_amount','bonus_amount','session_id','evidence_reference','reviewed_by','updated_at'];
  const endpoint=String(API_CONFIG.BASE_URL).replace(/\/$/,'')+'/admin/player-provider-session';
  let requestId=0,busy=false,root=false,rows=[],hasMore=false,pageStack=[null];
  const outcomes=new Map();
  function rememberOutcome(id,message){outcomes.set(String(id),message);if(outcomes.size>500)outcomes.delete(outcomes.keys().next().value);}
  const eligibleJournal=row=>row.journalRecoveryEligible===true||row.journalRecoveryEligible===1;
  function setControls(){
    $('fundRefresh').disabled=busy;for(const id of ['fundMember','fundReference','fundStatus'])$(id).disabled=busy;
    $('fundRecoverPage').hidden=!root;
    $('fundRecoverPage').disabled=busy||!root||!rows.some(eligibleJournal);
    $('fundPrevious').disabled=busy||pageStack.length===1;
    $('fundNext').disabled=busy||!hasMore;
    $('fundPage').textContent='Page '+pageStack.length;
    for(const el of body.querySelectorAll('button'))el.disabled=busy;
  }
  function evidencePanel(title,value){
    $('fundEvidenceTitle').textContent=title;
    $('fundEvidenceBody').textContent=JSON.stringify(value,null,2);
    $('fundEvidencePanel').hidden=false;
  }
  $('fundEvidenceClose').addEventListener('click',()=>{$('fundEvidencePanel').hidden=true;$('fundEvidenceBody').textContent='';});
  const verifyEligible=row=>row.journalVerifyEligible===true||row.journalVerifyEligible===1;
  async function verifyJournal(row){
    if(busy||!verifyEligible(row))return;
    let reference=null;if(!root){reference=window.prompt('Enter the exact original system order number: '+row.reference_no);if(reference!==String(row.reference_no))return;}
    busy=true;setControls();$('fundMessage').textContent='Verifying '+row.reference_no+' (no money request)...';
    try{
      const res=await fetch(endpoint+'/fund-integrity/verify/'+encodeURIComponent(row.id),{method:'POST',headers:{...BO_AUTH.authHeader(),'Content-Type':'application/json','X-Brand-Id':String(row.brand_id)},body:JSON.stringify(root?{}:{referenceNo:reference})});
      const json=await res.json();if(!res.ok||json.status!=='success')throw new Error(json.message||'Verification unavailable');
      evidencePanel('Verification · '+row.reference_no,json.data);
      $('fundMessage').textContent=row.reference_no+' · '+json.data.status+' · '+json.data.reason;
    }catch(e){$('fundMessage').textContent=e.message||'Verification failed';}
    finally{busy=false;setControls();}
  }
  async function historyJournal(row){
    if(busy)return;busy=true;setControls();
    try{
      const res=await fetch(endpoint+'/fund-integrity/history/'+encodeURIComponent(row.id),{headers:{...BO_AUTH.authHeader(),'X-Brand-Id':String(row.brand_id)},cache:'no-store'});
      const json=await res.json();if(!res.ok||json.status!=='success')throw new Error(json.message||'History unavailable');
      const history=(Array.isArray(json.data)?json.data:[]).map(item=>{let details=null;try{details=JSON.parse(item.response_payload);}catch(e){}return {id:item.id,type:item.tx_type,status:item.status,time:item.created_at,reason:item.remark,details};});
      evidencePanel('History · '+row.reference_no,history);
    }catch(e){$('fundMessage').textContent=e.message||'History failed';}
    finally{busy=false;setControls();}
  }
  async function recoverJournal(row,reference){
    const res=await fetch(endpoint+'/fund-integrity/recover/'+encodeURIComponent(row.id),{method:'POST',headers:{...BO_AUTH.authHeader(),'Content-Type':'application/json','X-Brand-Id':String(row.brand_id)},body:JSON.stringify(root?{}:{referenceNo:reference})});
    const json=await res.json();
    if(!res.ok||json.status!=='success'||!['RESOLVED','COMMITTED','NOT_SENT'].includes(json.data?.status))throw new Error(json.message||'Recovery not confirmed; original order retained.');
    return json.data;
  }
  async function runJournal(row){
    if(busy||!eligibleJournal(row))return;
    let reference=null;
    if(!root){reference=window.prompt('Enter the exact original system order number: '+row.reference_no);if(reference==null)return;if(reference!==String(row.reference_no)){window.alert('Order reference does not match.');return;}}
    busy=true;setControls();$('fundMessage').textContent='Recovering '+row.reference_no+'...';
    try{const result=await recoverJournal(row,reference);rememberOutcome(row.id,result.status+' · '+result.phase);}
    catch(e){rememberOutcome(row.id,e.message||'Recovery not confirmed. Check the original order.');window.alert(outcomes.get(String(row.id)));}
    finally{busy=false;await load();$('fundMessage').textContent=row.reference_no+' · '+(outcomes.get(String(row.id))||'Recovery complete');}
  }
  async function recoverPage(){
    if(busy||!root)return;
    const candidates=rows.filter(eligibleJournal);if(!candidates.length)return;
    if(!window.confirm('Recover '+candidates.length+' eligible orders on this page? Unproved orders remain protected.'))return;
    busy=true;setControls();let completed=0,review=0;
    try{for(let i=0;i<candidates.length;i++){
      const row=candidates[i];$('fundMessage').textContent='Recovering '+(i+1)+' / '+candidates.length+' · '+row.reference_no;
      try{const result=await recoverJournal(row,null);rememberOutcome(row.id,result.status+' · '+result.phase);completed++;}
      catch(e){rememberOutcome(row.id,e.message||'Recovery not confirmed');review++;}
    }}finally{busy=false;await load();window.alert('Recovery batch: '+completed+' completed, '+review+' retained for review. No unknown transfer was replayed.');}
  }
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
  function reversalEligible(row){return row.status==='REVIEW' && ['LAUNCH','DEPOSIT'].includes(row.operation_type) && ((row.phase==='DEPOSIT_DISPATCH'&&row.remote_amount==null)||(row.phase==='DEPOSIT_REMOTE_CONFIRMED'&&row.remote_amount!=null)) && row.local_debit!=null && row.local_credit!=null && Number(row.local_debit)===0 && Number(row.local_credit)===0 && Number(row.amount)>0;}
  async function resolveReversed(row,button,orphan=false){
    if(busy||!(orphan?orphanVerifyEligible(row):reversalEligible(row)))return;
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
      const res=await fetch(endpoint+(orphan?'/verified-orphan-reversal/':'/verified-deposit-reversed/')+encodeURIComponent(row.id),{method:'POST',headers:{...BO_AUTH.authHeader(),'Content-Type':'application/json','X-Brand-Id':String(row.brand_id)},body:JSON.stringify({confirmation:'FULL_EXTERNAL_REVERSAL_NO_PENDING_GAME',evidenceReference:evidence.trim(),referenceNo:exact,providerUsername:username.trim(),amount:amount.trim()})});
      const json=await res.json();if(!res.ok||json.status!=='success')throw new Error(json.message||'Verified reversal refused. Check original order, player, ledgers and remote balance.');
      window.alert('Verified external reversal resolved. No main or bonus wallet transfer was sent or posted.');
    }catch(e){window.alert(e.message||'Verified reversal failed; keep the fund under review.');}
    finally{busy=false;button.disabled=false;await load();}
  }
  function emergencyEligible(row){return row.status==='REVIEW' && row.operation_type==='LAUNCH' && row.phase==='DEPOSIT_REMOTE_CONFIRMED' && row.session_id==null && row.remote_amount!=null && Number(row.amount)>0 && Number(row.remote_amount)===Number(row.amount) && row.local_debit!=null && row.local_credit!=null && Number(row.local_debit)===0 && Number(row.local_credit)===0;}
  function orphanVerifyEligible(row){return emergencyEligible(row)||(row.status==='REVIEW' && row.operation_type==='LAUNCH' && row.phase==='LAUNCH_REVERSAL_DISPATCH' && row.session_id==null && row.remote_amount!=null && Number(row.amount)>0 && Number(row.remote_amount)===Number(row.amount) && row.local_debit!=null && row.local_credit!=null && Number(row.local_debit)===0 && Number(row.local_credit)===0);}
  function retainEligible(row){return root&&emergencyEligible(row)&&Number(row.main_amount)===Number(row.amount)&&row.bonus_amount!=null&&Number(row.bonus_amount)===0;}
  async function retainFunding(row){
    if(busy||!retainEligible(row))return;
    const amount=String(row.amount)+' '+String(row.accounting_currency);
    if(!window.confirm('Keep '+amount+' in '+row.provider_code+'? This posts the missing original MAIN WALLET debit of '+amount+' for order '+row.reference_no+' and releases the fund lock only after exact evidence passes. No new provider transfer or refund will be sent. This is not a free unlock.'))return;
    busy=true;setControls();$('fundMessage').textContent='Checking original paid funding '+row.reference_no+'...';
    try{
      const res=await fetch(endpoint+'/fund-integrity/retain/'+encodeURIComponent(row.id),{method:'POST',headers:{...BO_AUTH.authHeader(),'Content-Type':'application/json','X-Brand-Id':String(row.brand_id)},body:JSON.stringify({confirmation:'POST_ORIGINAL_CASH_DEBIT_KEEP_PROVIDER_FUNDS',referenceNo:String(row.reference_no)})});
      const json=await res.json();if(!res.ok||json.status!=='success'||json.data?.status!=='COMMITTED'||json.data?.phase!=='LAUNCH_FUNDED_RETAINED')throw new Error(json.message||'Retain refused; original fund protection remains.');
      rememberOutcome(row.id,json.data.alreadyRetained?'Already retained; no additional debit.':'LAUNCH_FUNDED_RETAINED · original cash debit posted once');
      window.alert(json.data.alreadyRetained?'Already retained. No additional debit.':'Original funding retained. Main wallet debit recorded once; no provider transfer or refund sent. Retry launch without another deposit or use normal verified return.');
    }catch(e){rememberOutcome(row.id,e.message||'Retain refused; original fund protection remains.');window.alert(outcomes.get(String(row.id)));}
    finally{busy=false;await load();$('fundMessage').textContent=row.reference_no+' · '+(outcomes.get(String(row.id))||'Retain check complete');}
  }
  function actionButton(text,handler,css='btn-outline-secondary'){
    const b=document.createElement('button');b.type='button';b.className='btn btn-sm '+css+' ms-1';b.textContent=text;b.addEventListener('click',()=>handler(b));return b;
  }
  async function load(){const current=++requestId;$('fundMessage').textContent='Loading...';$('fundRefresh').disabled=true;
    try{
      const q=new URLSearchParams({status:$('fundStatus').value,limit:'50'});
      if($('fundMember').value)q.set('memberId',$('fundMember').value);
      if($('fundReference').value.trim())q.set('referenceNo',$('fundReference').value.trim());
      const before=pageStack[pageStack.length-1];if(before!=null)q.set('beforeId',String(before));
      const res=await fetch(endpoint+'/fund-integrity?'+q,{headers:{...BO_AUTH.authHeader()},cache:'no-store'});
      const json=await res.json();if(current!==requestId)return;if(!res.ok||json.status!=='success')throw new Error(json.message||'Access denied or fund journal unavailable');
      root=json.root===true;rows=Array.isArray(json.data)?json.data:[];hasMore=json.hasMore===true;
      body.replaceChildren();
      for(const row of rows){
        const tr=document.createElement('tr');for(const key of fields){const td=document.createElement('td');td.textContent=row[key]==null?'—':String(row[key]);tr.append(td);}
        const action=document.createElement('td');
        if(verifyEligible(row))action.append(actionButton('Verify',()=>verifyJournal(row)));
        if(eligibleJournal(row))action.append(actionButton('Recover',()=>runJournal(row),'btn-outline-success'));
        if(retainEligible(row))action.append(actionButton('Retain funding',()=>retainFunding(row)));
        action.append(actionButton('History',()=>historyJournal(row)));
        // Legacy external attestations remain ROOT-only, explicitly separate from
        // automatic recovery. Never invent external proof from the system order.
        if(root){
          const more=document.createElement('details');more.className='d-inline-block ms-2';const summary=document.createElement('summary');summary.textContent='Manual evidence';more.append(summary);
          if(eligible(row))more.append(actionButton('Verified requeue',b=>requeue(row,b)));
          if(reversalEligible(row))more.append(actionButton('Verified external reversal',b=>resolveReversed(row,b)));
          if(orphanVerifyEligible(row))more.append(actionButton('Verified failed-launch reversal',b=>resolveReversed(row,b,true)));
          if(more.children.length>1)action.append(more);
        }
        const result=row.last_recovery_reason||outcomes.get(String(row.id));if(result){const msg=document.createElement('div');msg.className='small text-secondary mt-1';msg.textContent=result;action.append(msg);if(row.last_recovery_at){const time=document.createElement('div');time.className='small text-secondary';time.textContent='Last check: '+String(row.last_recovery_at);action.append(time);}}
        if(!action.children.length)action.textContent='—';tr.append(action);body.append(tr);
      }
      $('fundMessage').textContent=rows.length+' records on this page. '+(root?'ROOT direct recovery enabled.':'Exact order confirmation required.');
    }catch(e){if(current===requestId){rows=[];hasMore=false;root=false;body.replaceChildren();$('fundMessage').textContent=e.message||'Unable to load fund journal';}}
    finally{if(current===requestId)setControls();}
  }
  function reset(){if(busy)return;pageStack=[null];load();}
  $('fundRefresh').addEventListener('click',reset);$('fundStatus').addEventListener('change',reset);
  $('fundReference').addEventListener('keydown',e=>{if(e.key==='Enter')reset();});$('fundMember').addEventListener('keydown',e=>{if(e.key==='Enter')reset();});
  $('fundRecoverPage').addEventListener('click',recoverPage);
  $('fundPrevious').addEventListener('click',()=>{if(!busy&&pageStack.length>1){pageStack.pop();load();}});
  $('fundNext').addEventListener('click',()=>{if(!busy&&hasMore&&rows.length){pageStack.push(rows[rows.length-1].id);load();}});
  // Member Detail links here with ?memberId=... so the operator lands directly on the affected journal.
  try{
    const requestedMember=new URLSearchParams(location.search).get('memberId');
    if(requestedMember && /^\d+$/.test(requestedMember) && Number(requestedMember)>0) $('fundMember').value=requestedMember;
  }catch(e){}
  load();
});
