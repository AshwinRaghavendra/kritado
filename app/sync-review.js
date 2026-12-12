function review(title,description,items,choices){
  if(document.hidden||document.getElementById('sync-review'))return null;
  const prompt=document.createElement('dialog');
  prompt.id='sync-review';
  prompt.setAttribute('aria-labelledby','sync-review-title');
  prompt.innerHTML='<div class="sheet-body"><h2 id="sync-review-title"></h2><p></p><ul></ul><div class="form-actions"></div></div>';
  prompt.querySelector('h2').textContent=title;
  prompt.querySelector('p').textContent=description;
  const list=prompt.querySelector('ul');
  list.hidden=!items.length;
  for(const item of items){
    const li=document.createElement('li');li.textContent=item;list.append(li);
  }
  return new Promise(resolve=>{
    let choice=null;
    for(const [label,value] of [...choices,['Pause sync',null]]){
      const button=document.createElement('button');
      button.type='button';button.className=value===null?'quiet':'outline';button.textContent=label;
      button.onclick=()=>{choice=value;prompt.close();};
      prompt.querySelector('.form-actions').append(button);
    }
    prompt.onclose=()=>{prompt.remove();resolve(choice);};
    document.body.append(prompt);prompt.showModal();
    prompt.querySelector('button.quiet').focus();
  });
}

export function chooseWorkspace(counts){
  return review('Choose a Google Drive workspace','These copies contain separate records. Kritado will sync with the one you select and keep the others intact.',
    [],counts.map((count,i)=>['Workspace '+(i+1)+' · '+count+' cloud files',i]));
}

export function resolveConflicts({count,deleted,preview=[]}){
  const detail=count+' matching record'+(count===1?' differs':'s differ')+'. '+(deleted?deleted+' deleted in the cloud. ':'');
  return review('Which edits should stay?',detail+'Your choice replaces all conflicting versions on the other side. Pause to save a protected backup first.',
    [...preview,...(count>preview.length?['And '+(count-preview.length)+' more']:[])],
    [['Keep this device’s versions','local'],['Use cloud versions'+(deleted?' and deletions':''),'cloud']]);
}
