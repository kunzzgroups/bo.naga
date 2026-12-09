document.addEventListener('DOMContentLoaded',function(){
  const $=id=>document.getElementById(id);const body=$('fundBody');if(!body)return;
  const fields=['id','brand_id','member_id','provider_code','reference_no','operation_type','status','phase','accounting_currency','amount','remote_amount','local_debit','local_credit','main_amount','bonus_amount','session_id','updated_at'];
  let requestId=0;
  async function load(){const current=++requestId;$('fundMessage').textContent='Loading...';$('fundRefresh').disabled=true;
    try{const q=new URLSearchParams({status:$('fundStatus').value,limit:'500'});if($('fundMember').value)q.set('memberId',$('fundMember').value);
      const res=await fetch(String(API_CONFIG.BASE_URL).replace(/\/$/,'')+'/admin/player-provider-session/fund-integrity?'+q,{headers:{...BO_AUTH.authHeader()},cache:'no-store'});
      const json=await res.json();if(current!==requestId)return;if(!res.ok||json.status!=='success')throw new Error('Access denied or fund journal unavailable');
      body.replaceChildren();for(const row of json.data||[]){const tr=document.createElement('tr');for(const key of fields){const td=document.createElement('td');td.textContent=row[key]==null?'—':String(row[key]);tr.append(td);}body.append(tr);}
      $('fundMessage').textContent=(json.data||[]).length+' records (maximum 500; filter by member for targeted review).';
    }catch(e){if(current===requestId){body.replaceChildren();$('fundMessage').textContent=e.message||'Unable to load fund journal';}}
    finally{if(current===requestId)$('fundRefresh').disabled=false;}
  }
  $('fundRefresh').addEventListener('click',load);$('fundStatus').addEventListener('change',load);load();
});
