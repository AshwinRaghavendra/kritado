import {copyFileSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {installAppAssets} from './app-assets.mjs';
import {buildSite} from './guide/site.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),out=join(root,'.build','trial');
installAppAssets(root,out);
for(const image of ['today.png','today-mobile.png','calendar-mobile.png'])copyFileSync(join(root,'docs','screenshots',image),join(out,image));
const page=readFileSync(join(out,'index.html'),'utf8')
  .replace('<title>Kritado</title>','<title>Kritado sample workspace</title><link rel="icon" href="kritado-mark.svg"><link rel="stylesheet" href="trial.css">')
  .replace('<header class="topbar">','<header class="topbar"><button type="button" class="quiet trial-exit" aria-haspopup="dialog">Demo help</button>')
  .replace('</body>',`<dialog id="sample-help" aria-labelledby="sample-title">
    <button type="button" class="quiet" aria-label="Close demo help">Close</button>
    <h2 id="sample-title"></h2><p></p>
    <a href="guide.html" target="_blank" rel="noopener">Open the illustrated guide in a new tab ↗</a>
    <p>Refreshing or leaving clears your changes. Use only fictional details.</p>
    <a href="index.html#explore">Exit sample and choose another example →</a>
  </dialog></body>`)
  .replace('type="module" src="app.js"','type="module" src="trial-start.js"');
writeFileSync(join(out,'sample.html'),page);
for(const [source,target] of [['tours.js','tours.js'],['native.js','native.js'],['start.js','trial-start.js'],['workspace.js','trial-workspace.js'],['style.css','trial.css']]){
  copyFileSync(join(root,'trial',source),join(out,target));
}
buildSite(root,out);
console.log('Static Kritado trial built in '+out);
