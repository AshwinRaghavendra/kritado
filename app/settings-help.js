function makeNote(control,definition,id){
  const note=document.createElement('p');
  note.className='setting-explanation';
  note.append(...Array.from(definition.childNodes,node=>node.cloneNode(true)));
  note.id=id;
  note.hidden=true;
  control.dataset.explanation=id;
  return note;
}

function setNoteVisible(control,note,visible){
  note.hidden=!visible;
  const descriptions=new Set((control.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));
  if(visible)descriptions.add(note.id);else descriptions.delete(note.id);
  if(descriptions.size)control.setAttribute('aria-describedby',[...descriptions].join(' '));
  else control.removeAttribute('aria-describedby');
}

// Use the same descriptions as the bundled settings reference. Only controls
// present in this build and workspace receive help.
export function setupSettingsHelp(form){
  const guide=document.getElementById('settings-guide').content;
  const toggle=document.createElement('button');
  toggle.type='button';
  toggle.className='quiet';
  toggle.id='settings-explain';
  toggle.textContent='Show explanations';
  toggle.setAttribute('aria-pressed','false');
  form.before(toggle);
  for(const term of guide.querySelectorAll('dt[data-for],dt[data-for-action],dt[data-for-id]')){
    const {for:name,forAction:action,forId:id}=term.dataset;
    const selector=name?'[name="'+name+'"]':action?'[data-action="'+action+'"]':'#'+id;
    let matches=[...form.querySelectorAll(selector)];
    if(matches[0]?.type==='radio')matches=[matches[0].closest('fieldset')];
    matches.forEach((el,index)=>{
      const control=el.tagName==='SELECT'?el.previousElementSibling:el;
      const row=control.closest('label')||control;
      const note=makeNote(control,term.nextElementSibling,'setting-note-'+(name||action||id)+(index?'-'+index:''));
      row.after(note);
    });
  }
  toggle.onclick=()=>{
    const visible=toggle.getAttribute('aria-pressed')==='false';
    toggle.setAttribute('aria-pressed',String(visible));
    toggle.textContent=visible?'Hide explanations':'Show explanations';
    for(const control of form.parentElement.querySelectorAll('[data-explanation]')){
      setNoteVisible(control,document.getElementById(control.dataset.explanation),visible);
    }
  };
}

export function explainSettingsChoice(choices,trigger){
  const source=document.getElementById(trigger.dataset.explanation);
  if(!source)return;
  const note=makeNote(choices,source,'setting-picker-note');
  choices.prepend(note);
  setNoteVisible(choices,note,!source.hidden);
}

export function fillSettingsHints(container){
  for(const hint of container.querySelectorAll('[data-setting-hint]')){
    const term=document.getElementById('settings-guide').content.querySelector('dt[data-for-id="'+hint.dataset.settingHint+'"]');
    if(term)hint.textContent=term.nextElementSibling.textContent;
  }
}
