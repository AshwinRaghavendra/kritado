function versionReview(label,rows,expanded,sections){
  const group=document.createElement('details'),heading=document.createElement('summary');
  const count=sections?rows.length+' section'+(rows.length===1?'':'s'):rows.filter(r=>r.done).length+' of '+rows.length+' done';
  heading.textContent='Version '+label+' · '+(rows.length?count:'Empty');
  group.open=expanded;
  group.append(heading);
  for(const row of rows){
    const line=document.createElement('p');
    line.textContent=sections?row.name:(row.done?'✓ ':'○ ')+row.text;
    if(!sections)line.setAttribute('aria-label',(row.done?'Complete. ':'Open. ')+row.text);
    group.append(line);
  }
  return group;
}
function review(title,description,items,choices,versions,sections=false){
  if(document.hidden||document.getElementById('sync-review'))return null;
  const prompt=document.createElement('dialog');
  prompt.id='sync-review';
  prompt.setAttribute('aria-labelledby','sync-review-title');
  prompt.innerHTML='<div class="sheet-body"><h2 id="sync-review-title"></h2><p></p><ul></ul><div class="form-actions"></div></div>';
  prompt.querySelector('h2').textContent=title;
  prompt.querySelector('p').textContent=description;
  const list=prompt.querySelector('ul');
  list.hidden=!items.length;
  if(versions){
    const {local,cloud}=versions,expanded=local.length+cloud.length<=12;
    list.before(versionReview('A',local,expanded,sections),versionReview('B',cloud,expanded,sections));
  }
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

export function resolveConflicts({count,deleted,preview=[],checklist,sections,localOnly}){
  if(localOnly){
    return review('Add items from this device?',count+' item'+(count===1?' is':'s are')+' missing from this cloud workspace. Adding them could bring back items you deleted on another device. Pause to check or make a backup first.',
      [...preview,...(count>preview.length?['And '+(count-preview.length)+' more']:[])],[['Add to workspace','local']]);
  }
  if(sections){
    return review('Choose list sections','Two devices changed the sections in “'+sections.title+'”. Choose one version to keep on both. Tasks from omitted sections will appear under No section.',
      [],[['Keep A','local'],['Keep B','cloud']],sections,true);
  }
  if(checklist){
    return review('Choose a checklist','The steps in “'+checklist.title+'” changed on two devices. Choose one version to keep on both. Other task details stay intact.',
      [],[['Keep A','local'],['Keep B','cloud']],checklist);
  }
  const detail=count+' matching record'+(count===1?' differs':'s differ')+'. '+(deleted?deleted+' deleted in the cloud. ':'');
  return review('Which edits should stay?',detail+'Your choice applies to conflicts only. Items found on just one side will still sync, including Trash. Pause to save a protected backup first.',
    [...preview,...(count>preview.length?['And '+(count-preview.length)+' more']:[])],
    [['Keep this device’s versions','local'],['Use cloud versions'+(deleted?' and deletions':''),'cloud']]);
}
