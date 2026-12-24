import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

export function installAppAssets(root, destination) {
  mkdirSync(join(destination,'fonts'),{recursive:true});
  const assets=['index.html','nakshatra.css','nakshatra-border.svg','nakshatra-corner.svg',
    'fonts/CormorantGaramond-Italic.ttf','fonts/CormorantGaramond-OFL.txt','fonts/TiroSanskrit.ttf','fonts/TiroSanskrit-OFL.txt','kritado-mark.svg','Lucide-LICENSE.txt','fonts/UbuntuSans.ttf','fonts/UbuntuSans-LICENCE.txt','fonts/NOTICE.txt',
    'fonts/Atkinson.ttf','fonts/Atkinson-OFL.txt','fonts/NotoSerif.ttf','fonts/NotoSerif-OFL.txt',
    'fonts/Shobhika.otf','fonts/Shobhika-OFL.txt','fonts/NotoSerifKannada.ttf','fonts/NotoSerifKannada-OFL.txt',
    'fonts/NotoSerifTelugu.ttf','fonts/NotoSerifTelugu-OFL.txt',
    'app.js','list-order.js','ms-todo.js','ms-todo-panel.js','agenda.js','record-time.js','model.js','planning.js','semantic.js','planning-panel.js','native.js','phase1.js','drafts.js','handoff.js','journal.js','journal-format.js','journal-media.js','sharing.js','shared-copy.js','share-media.js','journal-media-editor.js','journal-viewer.js','sync-crypto.js',
    'sync.js','sync-pack.js','sync-files.js','file-parts.js','file-backup.js','voice-player.js','icloud.js','onedrive.js','google-drive.js','sync-ui.js','sync-review.js','sync-config.js','workspace.js','task-editor.js','android-backup.js','backup.js','ui.js','welcome.js','calendar-handoff.js','windows-zones.js','activity.js','books.js','inbox-review.js','follow-ups.js','item-restore.js','feature-guide.js','settings-help.js','guide-tasks.js','guide-journal.js','guide-platform.js'];
  assets.push('capture-source.js','smart-capture.js','capture-review.js','calendar-view.js');
  assets.push('rich-editor.js','emoticons.js');
  assets.push('list-notes.js','book-navigation.js','task-drag.js','agenda-view.js');
  assets.push('settings-view.js','overlays.js','search-view.js');
  assets.push('assistant.js','assistant-ui.js','feedback.js','sync-edits.js');
  writeFileSync(join(destination,'assistant-schema.js'),'export default '+readFileSync(join(root,'assistant','tools.json'),'utf8')+';\n');
  for(const asset of assets)copyFileSync(join(root,'app',asset),join(destination,asset));
  // All native hosts accept app.css. Keep feature styles separate in source
  // without expanding the mobile asset allowlists for every new control.
  const styles=['app.css','settings.css','search.css','list-notes.css','books.css','groups.css','task-drag.css'];
  writeFileSync(join(destination,'app.css'),styles.map(name=>readFileSync(join(root,'app',name),'utf8')).join('\n'));
  copyFileSync(join(root,'LICENSE'),join(destination,'Kritado-LICENSE.txt'));
  copyFileSync(join(root,'NOTICE'),join(destination,'Kritado-NOTICE.txt'));
  copyFileSync(join(root,'BRAND.md'),join(destination,'Kritado-BRAND.txt'));
  // Generate a data module so both locked-down WebViews can load weights on demand
  // without permitting fetch, opening network access or depending on an OS runtime.
  const modelDir=join(root,'models','potion');
  const model=readFileSync(join(modelDir,'model.safetensors'));
  if(createHash('sha256').update(model).digest('hex')!=='f95ffde02ad06f63ae38eb9d400038cd5ccaf8411ec3cb650c6025113f96cbb8')
    throw Error('Unexpected Potion model weights.');
  const weights=model.subarray(8+Number(model.readBigUInt64LE(0)));
  const tokens=JSON.parse(readFileSync(join(modelDir,'vocab.json'),'utf8'));
  if(weights.length!==tokens.length*64*4)throw Error('Potion vocabulary and weights do not match.');
  writeFileSync(join(destination,'potion.js'),"import {createEncoder} from './semantic.js';\n"+
    "const raw=atob('"+weights.toString('base64')+"');\nconst bytes=new Uint8Array(raw.length);\n"+
    "for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);\n"+
    "export const encode=createEncoder("+JSON.stringify(tokens)+",new Float32Array(bytes.buffer));\n");
  copyFileSync(join(modelDir,'LICENSE.txt'),join(destination,'Potion-LICENSE.txt'));
  const index=join(destination,'index.html');
  let markup=readFileSync(index,'utf8');
  const iconMarker='<!-- kritado-ui-icons -->';
  if(!markup.includes(iconMarker))throw new Error('Missing UI icon placeholder');
  markup=markup.replace(iconMarker,()=>readFileSync(join(root,'app','ui-icons.svg'),'utf8').trim());
  for(const [id,file] of [['privacy-policy','privacy/index.html'],['settings-guide','settings-guide.html']]){
    const page=readFileSync(join(root,'docs',file),'utf8');
    const content=/<main>\s*([\s\S]+?)\s*<\/main>/i.exec(page)?.[1];
    if(!content||/<(?:script|iframe|form|object|template)\b/i.test(content))throw new Error('Expected static offline content in '+file);
    const placeholder='<template id="'+id+'"></template>';
    if(!markup.includes(placeholder))throw new Error('Missing offline template '+id);
    markup=markup.replace(placeholder,()=>'<template id="'+id+'">\n'+content+'\n</template>');
  }
  writeFileSync(index,markup);
}
