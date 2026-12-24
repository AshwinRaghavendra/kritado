// The current form owns preference previews and the choice picker. Moving
// between pages must not discard edits or persist them before Save.
import {$,escape,icon,composing} from './ui.js';
import {setupSettingsHelp,explainSettingsChoice} from './settings-help.js';

export function settingsSection(key,title){
  return '<details class="settings-section" data-panel="'+key+'"><summary data-action="settings-panel"><span>'+title+'</span>'+
    (key==='appearance'?'<small id="settings-appearance-value"></small>':'')+'</summary>';
}
export const settingsTrail='<nav id="settings-path" aria-label="Settings location" hidden></nav>';
export function settingsNames(form){
  const section=form.querySelector('.settings-section[open]>summary>span');
  const detail=form.querySelector('.settings-detail-current>summary');
  return ['Settings',section?.textContent,detail?.textContent.trim()].filter(Boolean);
}
export function showSettingsTrail(ancestors){
  const path=$('settings-path');
  path.hidden=!ancestors.length;
  path.innerHTML=ancestors.map((name,level)=>'<button type="button" class="quiet" data-action="settings-back" data-level="'+level+'"'+
    (level===ancestors.length-1?' id="settings-back"':'')+' aria-label="Back to '+escape(name)+'">'+icon(level?'chevron-right':'chevron-left')+escape(name)+'</button>').join('');
}

export function backWithinSettings(){
  const choices=$('settings-choices');
  if(choices){
    const trigger=$(choices.dataset.trigger), form=$('settings-form');
    choices.remove();
    form.hidden=false;
    const names=settingsNames(form);
    $('sheet-title').textContent=names.pop();
    showSettingsTrail(names);
    $('sheet').scrollTop=Number(trigger.dataset.scroll)||0;
    trigger.focus({preventScroll:true});
    return true;
  }
  if($('settings-form')?.hasAttribute('data-detail')){showSettingsDetail(null);return true;}
  if($('settings-form')?.dataset.panel){showSettingsPanel(null);return true;}
  return false;
}
function setupSettingsChoices(form){
  for(const [index,select] of [...form.querySelectorAll('label>select')].entries()){
    const label=select.parentElement, title=label.firstChild.textContent.trim();
    const trigger=document.createElement('button'), name=document.createElement('span'), value=document.createElement('span');
    trigger.type='button';
    trigger.id='preference-'+(select.name||index);
    trigger.className='settings-choice-trigger';
    name.textContent=title;
    value.className='preference-value';
    const refresh=()=>{value.textContent=select.selectedOptions[0]?.textContent||'';};
    refresh();
    select.addEventListener('change',refresh);
    trigger.append(name,value);
    label.replaceWith(trigger,select);
    select.hidden=true;
    select.setAttribute('aria-label',title);
    trigger.onclick=()=>{
      const sheet=$('sheet'), choices=document.createElement('div');
      choices.id='settings-choices';
      choices.dataset.trigger=trigger.id;
      choices.setAttribute('role','group');
      choices.setAttribute('aria-labelledby','sheet-title');
      explainSettingsChoice(choices,trigger);
      const list=document.createElement('div');
      list.className='preference-options';
      choices.append(list);
      for(const option of select.options){
        const button=document.createElement('button');
        button.type='button';
        button.textContent=option.textContent;
        button.value=option.value;
        button.disabled=option.disabled;
        button.tabIndex=option.selected?0:-1;
        button.setAttribute('aria-pressed',String(option.selected));
        list.append(button);
      }
      showSettingsTrail(settingsNames(form));
      trigger.dataset.scroll=sheet.scrollTop;
      form.hidden=true;
      form.after(choices);
      $('sheet-title').textContent=title;
      sheet.scrollTop=0;
      choices.querySelector('[aria-pressed=true]')?.focus();
      choices.onclick=e=>{
        const button=e.target.closest('button');
        if(!button||button.disabled)return;
        select.value=button.value;
        select.dispatchEvent(new Event('change',{bubbles:true}));
        backWithinSettings();
      };
      let prefix='', typedAt=0;
      choices.onkeydown=e=>{
        const buttons=[...choices.querySelectorAll('button:enabled')], current=buttons.indexOf(e.target);
        if(current<0||composing(e)||e.altKey||e.ctrlKey||e.metaKey)return;
        let next;
        if(e.key==='ArrowDown')next=(current+1)%buttons.length;
        else if(e.key==='ArrowUp')next=(current+buttons.length-1)%buttons.length;
        else if(e.key==='Home')next=0;
        else if(e.key==='End')next=buttons.length-1;
        else if(e.key.length===1&&e.key!==' '){
          const now=performance.now(), key=e.key.toLocaleLowerCase();
          prefix=now-typedAt<700?prefix+key:key;
          typedAt=now;
          // Repeated initials cycle through choices sharing the same prefix.
          if([...prefix].every(letter=>letter===key))prefix=key;
          for(let step=prefix.length===1?1:0;step<=buttons.length;step++){
            const candidate=(current+step)%buttons.length;
            if(buttons[candidate].textContent.trim().toLocaleLowerCase().startsWith(prefix)){
              next=candidate;break;
            }
          }
          if(next===undefined)return;
        }
        else return;
        e.preventDefault();buttons[current].tabIndex=-1;buttons[next].tabIndex=0;buttons[next].focus();
      };
    };
  }
}
export function showSettingsPanel(section){
  const form=$('settings-form'), previous=form.querySelector('.settings-section[open]');
  if(form.hasAttribute('data-detail'))showSettingsDetail(null);
  if(!previous)form.dataset.indexScroll=$('sheet').scrollTop;
  if(previous)previous.open=false;
  if(section){
    section.open=true;
    form.dataset.panel=section.dataset.panel;
    $('sheet-title').textContent=section.querySelector('summary>span').textContent;
  }else{
    delete form.dataset.panel;
    $('sheet-title').textContent='Settings';
  }
  showSettingsTrail(section?['Settings']:[]);
  $('sheet').scrollTop=section?0:Number(form.dataset.indexScroll)||0;
  (section?$('sheet-title'):previous?.querySelector('summary'))?.focus({preventScroll:true});
}
export function showSettingsDetail(detail){
  const form=$('settings-form'), previous=form.querySelector('.settings-detail-current');
  if(previous){
    previous.open=false;
    previous.classList.remove('settings-detail-current');
    for(const el of form.querySelectorAll('.settings-detail-path'))el.classList.remove('settings-detail-path');
  }
  form.toggleAttribute('data-detail',!!detail);
  if(detail){
    detail.dataset.scroll=$('sheet').scrollTop;
    detail.open=true;
    detail.classList.add('settings-detail-current');
    for(let el=detail.parentElement;el&&!el.classList.contains('settings-section');el=el.parentElement)el.classList.add('settings-detail-path');
  }
  const names=settingsNames(form);
  $('sheet-title').textContent=names.pop();
  showSettingsTrail(names);
  $('sheet').scrollTop=detail?0:Number(previous?.dataset.scroll)||0;
  (detail?$('sheet-title'):previous?.querySelector('summary'))?.focus({preventScroll:true});
}

export function setupSettingsView(form,{installedApp,isWindows}){
  for(const detail of form.querySelectorAll('.notes-export'))detail.querySelector('summary').dataset.action='settings-detail';
  setupSettingsChoices(form);
  setupSettingsHelp(form);
  if(!installedApp){
    $('setting-note-ms-todo').textContent='Import a sample list without signing in to Microsoft.';
    $('setting-note-sync-open').textContent='Install Kritado to sync across devices.';
  }
  function updateWorkspaceControls(){
    const home=form.elements.home.value;
    for(const element of form.querySelectorAll('[data-both-settings]'))element.hidden=home!=='both'||isWindows;
    for(const element of form.querySelectorAll('[data-task-settings],[data-panel=reminders]'))element.hidden=home==='journal';
    for(const element of form.querySelectorAll('[data-journal-settings]'))element.hidden=home==='tasks';
    // The desktop Mac build has no widgets. Journal-only mode also
    // removes Reminders, so it must not leave a heading with no rows.
    $('device-group').hidden=!form.querySelector('[data-panel=widgets]')&&home==='journal';
    $('preference-backupInterval').hidden=!installedApp||home==='journal';
    form.querySelector('[data-panel=journal]').hidden=home==='tasks';
    form.querySelector('[data-panel=planning]>summary>span').textContent=home==='journal'?'Calendar':'Planning';
  }
  updateWorkspaceControls();
  form.elements.home.addEventListener('change',updateWorkspaceControls);
  const previews=form.elements.journalPreviews;
  const previewStatus=document.createElement('small');
  form.querySelector('[data-panel=journal]>summary').append(previewStatus);
  function updatePreviewStatus(){
    previewStatus.textContent=previews.checked?'Previews on':'Previews off';
  }
  previews.addEventListener('change',updatePreviewStatus);
  updatePreviewStatus();
  const snapshot=()=>{
    const fields=new URLSearchParams(new FormData(form));
    fields.sort();
    return fields.toString();
  };
  form.dataset.initialValues=snapshot();
  const showPendingChanges=()=>form.toggleAttribute('data-edited',snapshot()!==form.dataset.initialValues);
  form.addEventListener('input',showPendingChanges);
  form.addEventListener('change',showPendingChanges);
}
