import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

export function installAppAssets(root, destination) {
  mkdirSync(join(destination,'fonts'),{recursive:true});
  const assets=['index.html','app.css','kritado-mark.svg','fonts/Atkinson.ttf','fonts/Atkinson-OFL.txt',
    'app.js','model.js','planning.js','semantic.js','planning-panel.js','native.js','phase1.js','drafts.js','handoff.js','journal.js','journal-format.js',
    'sync.js','sync-files.js','onedrive.js','sync-ui.js','sync-config.js','workspace.js','backup.js','ui.js','welcome.js','calendar-handoff.js'];
  for(const asset of assets)copyFileSync(join(root,'app',asset),join(destination,asset));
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
  const page=readFileSync(join(root,'docs','privacy','index.html'),'utf8');
  const policy=/<main>\s*([\s\S]+?)\s*<\/main>/i.exec(page)?.[1];
  if(!policy||/<(?:script|iframe|form|object|template)\b/i.test(policy))throw new Error('The offline privacy policy needs a static main section.');
  const index=join(destination,'index.html');
  const markup=readFileSync(index,'utf8');
  const placeholder='<template id="privacy-policy"></template>';
  if(!markup.includes(placeholder))throw new Error('The app needs its offline privacy policy template.');
  writeFileSync(index,markup.replace(placeholder,()=>'<template id="privacy-policy">\n'+policy+'\n</template>'));
}
