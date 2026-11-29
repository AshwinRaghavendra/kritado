// This WebView cache is used by Android and by older Windows builds. Drafts stay out of workspace exports.
const key='kritado.drafts.v1', limit=900000;
export function parseDrafts(raw) {
  if(!raw||raw.length>limit)return new Map();
  const entries=JSON.parse(raw);
  if(!Array.isArray(entries))return new Map();
  return new Map(entries.filter(entry=>Array.isArray(entry)&&typeof entry[0]==='string'&&
    entry[0].length<=120&&entry[1]&&typeof entry[1].label==='string'));
}

export function removeRetiredTaskFields(drafts) {
  let changed=false;
  for(const [key,draft] of drafts){
    const values=draft.snapshot?.values;
    if(!key.startsWith('task:')||!values)continue;
    for(const field of ['latitude','longitude','radius']){
      if(Object.hasOwn(values,field)){delete values[field];changed=true;}
    }
  }
  return changed;
}

export function loadDrafts() {
  try{return parseDrafts(localStorage.getItem(key));}catch{return new Map();}
}

export function encodeDrafts(drafts) {
  const contents=JSON.stringify([...drafts]);
  if(contents.length>limit)throw new Error('Draft storage is full. Save or discard a draft before quitting.');
  return contents;
}

export function writeDrafts(drafts) {
  if(drafts.size)localStorage.setItem(key,encodeDrafts(drafts));
  else clearLocalDrafts();
}

export function clearLocalDrafts() {
  localStorage.removeItem(key);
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
  // An untouched fixed-instant plan is projected again where the draft reopens.
  if(form.dataset.importedStart&&form.elements.planned.value===form.elements.planned.defaultValue&&
    form.elements.plannedTime.value===form.elements.plannedTime.defaultValue){
    delete values.planned;delete values.plannedTime;
  }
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
