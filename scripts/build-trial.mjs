import {copyFileSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {installAppAssets} from './app-assets.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),out=join(root,'.build','trial');
installAppAssets(root,out);
for(const image of ['today.png','today-mobile.png'])copyFileSync(join(root,'docs','screenshots',image),join(out,image));
const page=readFileSync(join(out,'index.html'),'utf8')
  .replace('<title>Kritado</title>','<title>Kritado sample workspace</title><link rel="icon" href="kritado-mark.svg"><link rel="stylesheet" href="trial.css">')
  .replace('<header class="topbar">','<header class="topbar"><a href="./" class="trial-exit" aria-label="Exit sample workspace and discard changes">Exit sample</a>')
  .replace('type="module" src="app.js"','type="module" src="trial-start.js"');
writeFileSync(join(out,'sample.html'),page);
for(const [source,target] of [['index.html','index.html'],['native.js','native.js'],['start.js','trial-start.js'],['workspace.js','trial-workspace.js'],['style.css','trial.css']]){
  copyFileSync(join(root,'trial',source),join(out,target));
}
console.log('Static Kritado trial built in '+out);
