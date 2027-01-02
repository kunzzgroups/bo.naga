/* QR / E-wallet image on the payment method forms (payment-method-create.html and the payment-method.html dialog).
   show(name) puts the stored image (or nothing) in the form and drops any file picked for another bank;
   picking or dropping a file previews it, and Undo goes back to the stored image. Saving is unchanged: the page
   reads #pmQr. */
(function(){
  'use strict';
  let objectUrl='';
  const $=id=>document.getElementById(id);
  function url(name){
    const path=String(name||'').trim();
    if(!path)return '';
    if(/^https?:\/\//i.test(path))return path;
    const base=String(API_CONFIG.STATIC_UPLOAD_BASE_URL||'https://static.titanx7.com').replace(/\/$/,'');
    if(path.startsWith('/uploads/'))return base+path;
    if(path.startsWith('uploads/'))return base+'/'+path;
    return base+'/uploads/payment/'+path;
  }
  function bind(){
    const input=$('pmQr'),zone=input?.closest('.pm-upload-zone');
    if(!input||!zone)return null;
    let box=$('pmQrPreview');
    if(box)return {input,zone,box};
    box=document.createElement('div');
    box.id='pmQrPreview';box.className='pm-qr-preview';box.hidden=true;
    box.innerHTML='<a class="pm-qr-thumb" target="_blank" rel="noopener" title="View full size"><img alt="QR / E-wallet Image"></a>'+
      '<div class="pm-qr-info"><b data-qr-title></b><span data-qr-file data-i18n-skip></span><span class="pm-qr-error" data-qr-error hidden>The image could not be loaded.</span>'+
      '<div class="pm-qr-actions"><button type="button" data-qr-replace data-bo-ui-skip="1"><i class="bi bi-arrow-repeat" aria-hidden="true"></i><span>Replace image</span></button>'+
      '<button type="button" data-qr-undo data-bo-ui-skip="1" hidden><i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i><span>Undo</span></button></div></div>';
    zone.after(box);
    const img=box.querySelector('img');
    img.addEventListener('error',()=>{if(img.getAttribute('src')){box.querySelector('[data-qr-error]').hidden=false;img.hidden=true;}});
    box.querySelector('[data-qr-replace]').addEventListener('click',()=>input.click());
    box.querySelector('[data-qr-undo]').addEventListener('click',()=>{input.value='';paint();});
    input.addEventListener('change',paint);
    for(const target of [zone,box]){
      target.addEventListener('dragover',e=>{e.preventDefault();target.classList.add('is-drop');});
      target.addEventListener('dragleave',()=>target.classList.remove('is-drop'));
      target.addEventListener('drop',e=>{
        e.preventDefault();target.classList.remove('is-drop');
        const file=[...(e.dataTransfer?.files||[])].find(f=>f.type.startsWith('image/'));
        if(!file)return;
        const data=new DataTransfer();data.items.add(file);input.files=data.files;paint();
      });
    }
    return {input,zone,box};
  }
  function paint(){
    const parts=bind();if(!parts)return;
    const {input,zone,box}=parts,file=input.files&&input.files[0],saved=box.dataset.saved||'';
    if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl='';}
    if(file)objectUrl=URL.createObjectURL(file);
    const src=file?objectUrl:url(saved),img=box.querySelector('img');
    zone.hidden=!!src;box.hidden=!src;
    box.querySelector('[data-qr-error]').hidden=true;img.hidden=false;
    if(src){img.src=src;box.querySelector('.pm-qr-thumb').href=src;}else{img.removeAttribute('src');}
    box.querySelector('[data-qr-title]').textContent=file?'New image (not saved yet)':'Current image';
    box.querySelector('[data-qr-file]').textContent=file?file.name:'';
    box.querySelector('[data-qr-undo]').hidden=!file;
  }
  function show(name){
    const parts=bind();if(!parts)return;
    parts.input.value='';parts.box.dataset.saved=String(name||'').trim();paint();
  }
  window.BO_PM_QR={show};
})();
