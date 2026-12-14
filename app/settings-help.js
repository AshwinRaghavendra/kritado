function makeNote(control,definition,id){
  const note=document.createElement('p');
  note.className='setting-explanation';
  note.append(...Array.from(definition.childNodes,node=>node.cloneNode(true)));
  note.id=id;
  const descriptions=control.getAttribute('aria-describedby');
  control.setAttribute('aria-describedby',descriptions?descriptions+' '+id:id);
  return note;
}

// Use the same descriptions as the bundled settings reference. Only controls
// present in this build and workspace receive help.
export function setupSettingsHelp(form){
  const guide=document.getElementById('settings-guide').content;
  for(const term of guide.querySelectorAll('dt[data-for],dt[data-for-action],dt[data-for-id]')){
    const {for:name,forAction:action,forId:id}=term.dataset;
    const selector=name?'[name="'+name+'"]':action?'[data-action="'+action+'"]':'#'+id;
    let matches=[...form.querySelectorAll(selector)];
    if(matches[0]?.type==='radio')matches=[matches[0].closest('fieldset')];
    matches.forEach((el,index)=>{
      if(el.tagName==='BUTTON'&&el.hidden)return;
      const control=el.tagName==='SELECT'?el.previousElementSibling:el;
      const row=control.closest('label')||control;
      const note=makeNote(control,term.nextElementSibling,'setting-note-'+(name||action||id)+(index?'-'+index:''));
      row.after(note);
      if(el.tagName==='SELECT')control.dataset.explanation=note.id;
    });
  }
}

export function explainSettingsChoice(choices,trigger){
  const source=document.getElementById(trigger.dataset.explanation);
  if(!source)return;
  choices.prepend(makeNote(choices,source,'setting-picker-note'));
}

export function fillSettingsHints(container){
  for(const hint of container.querySelectorAll('[data-setting-hint]')){
    const term=document.getElementById('settings-guide').content.querySelector('dt[data-for-id="'+hint.dataset.settingHint+'"]');
    if(term)hint.textContent=term.nextElementSibling.textContent;
  }
}
