import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

// Only app-owned widget controls need native assets. Their geometry comes from
// the same bundled Lucide symbols as the task and journal interface.
function widgetPaths(source,name){
  const body=source.match(new RegExp('<symbol id="ki-'+name+'" viewBox="0 0 24 24">([\\s\\S]*?)</symbol>'))?.[1];
  if(!body)throw Error('Missing widget symbol: '+name);
  return body.trim().split(/\s*\/>\s*/).filter(Boolean).map(shape=>{
    const path=shape.match(/^<path d="([^"]+)"$/);
    if(path)return path[1];
    const circle=shape.match(/^<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"$/);
    if(!circle)throw Error('Unsupported widget shape in '+name);
    const [cx,cy,r]=circle.slice(1).map(Number);
    return 'M'+(cx-r)+' '+cy+'a'+r+' '+r+' 0 1 0 '+(2*r)+' 0a'+r+' '+r+' 0 1 0 '+(-2*r)+' 0Z';
  });
}

export function installAndroidWidgetIcons(root,res){
  const source=readFileSync(join(root,'app','ui-icons.svg'),'utf8');
  const dir=join(res,'drawable');
  mkdirSync(dir,{recursive:true});
  for(const name of ['plus','square-pen','settings','circle','circle-check','arrow-up-right','sun']){
    const paths=widgetPaths(source,name).map(d=>'  <path android:pathData="'+d+'" android:strokeColor="#FF000000" android:strokeWidth="1.8" android:strokeLineCap="round" android:strokeLineJoin="round"/>');
    const xml='<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="20dp" android:height="20dp" android:viewportWidth="24" android:viewportHeight="24">\n'+paths.join('\n')+'\n</vector>\n';
    writeFileSync(join(dir,'widget_'+name.replaceAll('-','_')+'.xml'),xml);
  }
}

export function installIOSWidgetIcons(root,catalog){
  const source=readFileSync(join(root,'app','ui-icons.svg'),'utf8');
  const info={author:'xcode',version:1};
  mkdirSync(catalog,{recursive:true});
  writeFileSync(join(catalog,'Contents.json'),JSON.stringify({info}));
  for(const name of ['plus','square-pen','sticky-note','list-checks']){
    const filename=name+'.svg',dir=join(catalog,name+'.imageset');
    mkdirSync(dir,{recursive:true});
    const paths=widgetPaths(source,name).map(d=>'<path d="'+d+'"/>');
    writeFileSync(join(dir,filename),'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+paths.join('')+'</svg>');
    writeFileSync(join(dir,'Contents.json'),JSON.stringify({images:[{idiom:'universal',filename}],info,properties:{'preserves-vector-representation':true,'template-rendering-intent':'template'}}));
  }
}
