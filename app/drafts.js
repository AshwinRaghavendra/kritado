// Drafts live in the app's local WebView profile and are excluded from workspace exports.
const key='daybook.drafts.v1', limit=900000;
export function loadDrafts() {
  try{
    const raw=localStorage.getItem(key);
    if(!raw||raw.length>limit)return new Map();
    const entries=JSON.parse(raw);
    return new Map(entries.filter(([id,draft])=>typeof id==='string'&&id.length<=120&&draft&&typeof draft.label==='string'));
  }catch{return new Map();}
}
export function writeDrafts(drafts) {
  const contents=JSON.stringify([...drafts]);
  if(contents.length>limit)throw new Error('Draft storage is full. Save or discard a draft before quitting.');
  if(drafts.size)localStorage.setItem(key,contents);
  else localStorage.removeItem(key);
}

export function readEditor(form) {
  const values={};
  for(const control of form.querySelectorAll('input, textarea, select')) {
    const field=control.name||control.id;
    if(!field||control.closest('#step-rows, #custom-fields'))continue;
    (values[field] ??= []).push(control.type==='checkbox'?control.checked:control.value);
  }
  const steps=[...form.querySelectorAll('.step-row')].map(row=>({
    text:row.querySelector('[type=text]').value,done:row.querySelector('[type=checkbox]').checked
  }));
  const fields=[...form.querySelectorAll('.custom-field')].map(row=>({
    name:row.querySelector('[name=fieldName]').value,value:row.querySelector('[name=fieldValue]').value
  }));
  return {values,steps,fields};
}

export function writeEditor(form, draft, updateSections) {
  const {values}=draft, positions={};
  for(const control of form.querySelectorAll('input, textarea, select')) {
    const field=control.name||control.id;
    if(!field||control.closest('#step-rows, #custom-fields'))continue;
    const index=positions[field]??0;
    positions[field]=index+1;
    const value=values[field]?.[index];
    if(control.type==='checkbox'&&typeof value==='boolean')control.checked=value;
    else if(typeof value==='string'){
      if(control.tagName!=='SELECT'||[...control.options].some(option=>option.value===value))control.value=value;
      if(field==='list'&&form.elements.section)updateSections(form);
    }
  }
}
