// Only local page rasters reach the WebView. Documents never become WebView content.
export function openPdf(native,id,reuse){
  const session=reuse?crypto.randomUUID():undefined;
  return {
    page:(page,edge)=>native('pdfPage',{id,page,edge,session}),
    close:()=>session&&native('pdfClose',{session}).catch(()=>{})
  };
}
export function showJournalViewer({file,entryId,photo,editing,saved,dialog,sheetHeader,escape,native,pdfSessions}){
  const pdf=file.mime==='application/pdf';
  dialog(sheetHeader(file.name)+'<section class="journal-viewer"><div class="reader-tools">'+
    (pdf?'<button type="button" class="quiet" data-turn="-1" aria-label="Previous page">‹</button><span class="reader-status" role="status"></span><button type="button" class="quiet" data-turn="1" aria-label="Next page">›</button>':'')+
    '<button type="button" class="quiet" data-zoom aria-label="Zoom in">Zoom in</button></div>'+
    '<div class="reader-scroll" tabindex="0" aria-label="Attachment preview"><img alt="'+escape(file.name)+'" hidden></div>'+
    '<footer class="form-actions">'+(editing?'<button type="button" class="quiet danger" data-action="journal-remove-file" data-id="'+escape(file.id)+'" data-entry="'+escape(entryId)+'">Remove attachment</button>':'')+
    (saved?'<button type="button" class="outline" data-action="attachment-save" data-id="'+escape(file.id)+'">Save original</button>':'')+'</footer></section>');
  const viewer=document.querySelector('#sheet .journal-viewer'),img=viewer.querySelector('img'),scroll=viewer.querySelector('.reader-scroll');
  let page=0,count=0,zoom=false,request=0;
  const reader=pdf&&openPdf(native,file.id,pdfSessions);
  if(reader&&pdfSessions){
    const sheet=viewer.closest('dialog');
    // Opening another sheet replaces the contents without closing the dialog.
    const release=()=>{
      if(viewer.isConnected&&sheet.open)return;
      request++;
      observer.disconnect();
      sheet.removeEventListener('close',release);
      void reader.close();
    };
    const observer=new MutationObserver(release);
    observer.observe(viewer.parentElement,{childList:true});
    sheet.addEventListener('close',release);
  }
  const turns=[...viewer.querySelectorAll('[data-turn]')],status=viewer.querySelector('.reader-status');
  async function show(){
    const seq=++request;
    const zoomButton=viewer.querySelector('[data-zoom]');
    zoomButton.textContent=zoom?'Fit page':'Zoom in';zoomButton.setAttribute('aria-label',zoomButton.textContent);
    scroll.classList.toggle('zoomed',zoom);
    if(!pdf){img.src=photo;img.hidden=false;return;}
    turns.forEach(b=>b.disabled=true);status.textContent='Opening page…';
    try{
      const value=await reader.page(page,zoom?1600:1000);
      if(!viewer.isConnected||!viewer.closest('dialog').open||seq!==request)return;
      count=value.pages;img.src='data:image/jpeg;base64,'+value.image;img.hidden=false;
      status.textContent='Page '+(page+1)+' of '+count;
      turns[0].disabled=page===0;turns[1].disabled=page+1>=count;
      scroll.scrollTo(0,0);
    }catch{
      if(seq!==request)return;
      img.hidden=true;status.textContent='Preview unavailable. The PDF may still be syncing, or it may be locked or damaged.';
      if(count){turns[0].disabled=page===0;turns[1].disabled=page+1>=count;}
    }
  }
  viewer.querySelector('[data-zoom]').onclick=()=>{zoom=!zoom;void show();};
  turns.forEach(b=>b.onclick=()=>{page+=Number(b.dataset.turn);void show();});
  void show();
}
