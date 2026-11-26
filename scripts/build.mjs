import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, existsSync, cpSync, copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { installAndroidBrand } from './brand.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = join(root, '.build');
const brand = join(root,'app','kritado-mark.svg');
const { version } = JSON.parse(readFileSync(join(root,'package.json'), 'utf8'));
const [, , platform = 'all', ...flags] = process.argv;
const testing = flags.includes('--test');
const store = flags.includes('--store');
if(store && testing)throw Error('Store and test builds are separate build modes.');
const output=(testing&&process.env.KRITADO_TEST_OUTPUT)||(store&&process.env.KRITADO_STORE_OUTPUT)||join(root,'dist');

function run(file, args, cwd=root) {
  const result = spawnSync(file, args, { cwd, stdio:'inherit', windowsHide:true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Build step failed: ' + file);
}
function ensure(...paths) { for(const path of paths) mkdirSync(path,{recursive:true}); }
function sources(dir, suffix) {
  return readdirSync(dir, {withFileTypes:true}).flatMap(e => {
    const path = join(dir,e.name);
    return e.isDirectory() ? sources(path,suffix) : e.name.endsWith(suffix) ? [path] : [];
  });
}
function versioned(path, requested, label) {
  if (!existsSync(join(path,requested))) throw new Error('Install ' + label + ' ' + requested + ' in Android Studio.');
  return join(path,requested);
}

function installAppAssets(destination) {
  ensure(destination,join(destination,'fonts'));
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

function windows(stage) {
  if (process.platform !== 'win32') throw new Error('Build the Windows app on Windows.');
  const folder=testing?'Kritado-Windows-test':('Kritado-Windows-x64-'+version);
  const bin=join(stage,folder);
  const windowsDir=process.env.WINDIR||'C:/Windows';
  const tar=join(windowsDir,'System32','tar.exe');
  const deps=join(temp,'deps');
  const pkg=join(deps,'webview2.nupkg');
  ensure(bin,deps);
  if (!existsSync(pkg)) {
    const release='1.0.4314.35';
    run('curl.exe',['-fLsS','--retry','2','https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/'+release+'/microsoft.web.webview2.'+release+'.nupkg','-o',pkg+'.download']);
    copyFileSync(pkg+'.download',pkg);
  }
  if (createHash('sha256').update(readFileSync(pkg)).digest('hex') !== '90778deb1b77e36292828b4b5833c9255c27533f40e0ddd55891ae718944edc4') {
    throw new Error('The pinned WebView2 package failed its SHA-256 check.');
  }
  const inputs={
    'lib/net462/Microsoft.Web.WebView2.Core.dll':'Microsoft.Web.WebView2.Core.dll',
    'lib/net462/Microsoft.Web.WebView2.WinForms.dll':'Microsoft.Web.WebView2.WinForms.dll',
    'runtimes/win-x64/native/WebView2Loader.dll':'WebView2Loader.dll',
    'LICENSE.txt':'WebView2-LICENSE.txt'
  };
  for(const [entry,name] of Object.entries(inputs)) {
    const read=spawnSync(tar,['-xOf',pkg,entry],{cwd:root,windowsHide:true,maxBuffer:8*1024*1024});
    if(read.error)throw read.error;
    if(read.status!==0||!read.stdout.length)throw new Error('Cannot extract '+entry+' from WebView2.');
    writeFileSync(join(bin,name),read.stdout);
  }
  // The portable .NET Framework host ships the pinned x64 MSAL broker and its dependencies.
  const packages=JSON.parse(readFileSync(join(root,'scripts','windows-auth-packages.json'),'utf8'));
  for(const item of packages){
    const id=item.id.toLowerCase(),name=id+'.'+item.version+'.nupkg',archive=join(deps,name);
    if(!existsSync(archive)){
      run('curl.exe',['-fLsS','--retry','2','https://api.nuget.org/v3-flatcontainer/'+id+'/'+item.version+'/'+name,'-o',archive+'.download']);
      renameSync(archive+'.download',archive);
    }
    if(createHash('sha256').update(readFileSync(archive)).digest('hex')!==item.sha256)
      throw new Error('Invalid package checksum for '+item.id);
    for(const path of [...item.files,...item.notices]){
      const target=item.notices.includes(path)?join('licenses',item.id+'-'+path):
        path.startsWith('runtimes/')?path:path.split('/').pop();
      const read=spawnSync(tar,['-xOf',archive,path],{windowsHide:true,maxBuffer:32*1024*1024});
      if(read.status!==0||!read.stdout.length)throw new Error('Cannot extract '+path+' from '+name);
      ensure(join(bin,target,'..'));writeFileSync(join(bin,target),read.stdout);
    }
  }
  copyFileSync(join(root,'windows','Kritado.exe.config'),join(bin,'Kritado.exe.config'));
  installAppAssets(join(bin,'app'));
  const framework=join(windowsDir,'Microsoft.NET','Framework64','v4.0.30319');
  const branding=join(stage,'brand');
  ensure(branding);
  const icon=join(branding,'kritado.ico'), renderer=join(branding,'BrandIcon.exe');
  run(join(framework,'csc.exe'),['/nologo','/out:'+renderer,'/reference:System.Xml.Linq.dll','/reference:System.Xaml.dll',
    '/reference:'+join(framework,'WPF','WindowsBase.dll'),'/reference:'+join(framework,'WPF','PresentationCore.dll'),join(root,'scripts','BrandIcon.cs')]);
  if(store)ensure(join(bin,'Assets'));
  run(renderer,[brand,icon,...(store?[join(bin,'Assets')]:[])]);
  const sdk=process.env.WindowsSdkDir||join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Windows Kits','10');
  const newest=(folder,suffix)=>existsSync(folder)?readdirSync(folder).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))
    .map(entry=>join(folder,entry,suffix)).find(existsSync):null;
  const references=join(sdk,'References');
  const contracts=['Windows.Foundation.FoundationContract','Windows.Foundation.UniversalApiContract'].map(name=>{
    const versions=existsSync(references)?readdirSync(references).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true})):[];
    return versions.map(version=>newest(join(references,version,name),name+'.winmd')).find(Boolean);
  });
  const winmd=newest(join(sdk,'UnionMetadata'),'Windows.winmd');
  if(!winmd||contracts.some(ref=>!ref))throw new Error('Install the Windows 10 or 11 SDK with Windows Runtime metadata to build Kritado.');
  run(join(framework,'csc.exe'),[
    '/nologo','/target:winexe','/platform:x64','/optimize+', '/out:'+join(bin,'Kritado.exe'),
    '/win32icon:'+icon,
    ...(testing?['/define:TESTING']:[]),
    '/reference:'+winmd,...contracts.map(ref=>'/reference:'+ref),...['System.Runtime','System.Runtime.InteropServices.WindowsRuntime','System.Runtime.WindowsRuntime'].map(name=>'/reference:'+join(framework,name+'.dll')),
    ...['WindowsBase','PresentationCore','PresentationFramework'].map(name=>'/reference:'+join(framework,'WPF',name+'.dll')),
    '/reference:'+join(framework,'WPF','System.Speech.dll'),'/reference:Microsoft.CSharp.dll','/reference:System.Windows.Forms.dll','/reference:System.Security.dll','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll',
    '/reference:System.Net.Http.dll','/reference:'+join(bin,'Microsoft.Identity.Client.dll'),'/reference:'+join(bin,'Microsoft.Identity.Client.Broker.dll'),
    '/reference:'+join(bin,'Microsoft.Web.WebView2.Core.dll'),'/reference:'+join(bin,'Microsoft.Web.WebView2.WinForms.dll'),
    ...sources(join(root,'windows'),'.cs')
  ]);
  if(store){
    const fields=['KRITADO_STORE_NAME','KRITADO_STORE_PUBLISHER','KRITADO_STORE_PUBLISHER_DISPLAY_NAME'];
    const [identity,publisher,display]=fields.map(key=>{
      const value=process.env[key];
      if(!value?.trim())throw Error('Set '+key+' from the reserved Product identity in Partner Center.');
      return value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
    });
    const xml=readFileSync(join(root,'windows','AppxManifest.xml.in'),'utf8')
      .replace(/@(IDENTITY|PUBLISHER|DISPLAY|VERSION)@/g,(_,key)=>({IDENTITY:identity,PUBLISHER:publisher,DISPLAY:display,VERSION:version+'.0'}[key]));
    writeFileSync(join(bin,'AppxManifest.xml'),xml);
    const pack=newest(join(sdk,'bin'),join('x64','makeappx.exe'));
    if(!pack)throw Error('Install the Windows SDK MakeAppx tool.');
    const name='Kritado-Windows-x64-'+version+'.msix';
    run(pack,['pack','/o','/d',bin,'/p',join(stage,name)]);
    renameSync(join(stage,name),join(output,name));
    console.log('Windows Store package: '+join(output,name));
    return;
  }
  const zip=folder+'.zip';
  if(!testing)run(tar,['-a','-cf',join(stage,zip),'-C',stage,folder]);
  cpSync(bin,join(output,folder),{recursive:true});
  if(!testing)renameSync(join(stage,zip),join(output,zip));
  console.log('Windows app: '+join(output,folder,'Kritado.exe'));
}

function androidInputs(destination) {
  installAppAssets(join(destination,'assets','app'));
  const res=join(destination,'res');
  cpSync(join(root,'android','res'),res,{recursive:true});
  installAndroidBrand(brand,res);
  ensure(join(res,'font'));
  copyFileSync(join(root,'app','fonts','Atkinson.ttf'),join(res,'font','atkinson.ttf'));
  // The installed test application keeps its original identity and data.
  // Store builds retain the Java/R namespace while using the reserved Play ID.
  const storeManifest=readFileSync(join(root,'android','AndroidManifest.xml'),'utf8')
    .replace('package="app.kritado.planner"','package="com.ashwinraghavendra.kritado"')
    .replace(/android:name="\.(\w+)"/g,'android:name="app.kritado.planner.$1"')
    .replace('app.kritado.planner.share','com.ashwinraghavendra.kritado.share');
  writeFileSync(join(destination,'StoreManifest.xml'),storeManifest);
  writeFileSync(join(destination,'GradleManifest.xml'),storeManifest.replace(' package="com.ashwinraghavendra.kritado"',''));
}

function android(stage) {
  const win=process.platform==='win32';
  const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT||(win?join(homedir(),'AppData','Local','Android','Sdk'):join(homedir(),'Android','Sdk'));
  const java=process.env.JAVA_HOME||(win?'C:/Program Files/Android/Android Studio/jbr':'');
  const exe=name=>name+(win?'.exe':'');
  const j=name=>java?join(java,'bin',exe(name)):exe(name);
  const tools=versioned(join(sdk,'build-tools'),'36.0.0','Android build-tools');
  const jar=join(versioned(join(sdk,'platforms'),'android-36','Android platform'),'android.jar');
  const build=join(stage,'android');
  const android=join(root,'android');
  const gen=join(build,'gen'), classes=join(build,'classes'), dex=join(build,'dex'), assets=join(build,'assets');
  ensure(build,gen,classes,dex,assets,output);
  androidInputs(build);
  let manifest=store?join(build,'StoreManifest.xml'):join(android,'AndroidManifest.xml');
  if(testing){
    const appId='app.kritado.planner';
    const xml=readFileSync(manifest,'utf8')
      .replace('package="'+appId+'"','package="'+appId+'.test"')
      .replace(/android:name="\.(\w+)"/g,'android:name="'+appId+'.$1"')
      .replace('android:label="Kritado"','android:label="Kritado Test"')
      .replace(appId+'.share',appId+'.test.share');
    manifest=join(build,'TestManifest.xml');
    writeFileSync(manifest,xml);
  }
  const resources=join(build,'resources.zip');
  const resourceInput=join(build,'res');
  const linked=join(build,'linked.apk');
  run(join(tools,exe('aapt2')),['compile','--dir',resourceInput,'-o',resources]);
  run(join(tools,exe('aapt2')),['link','-o',linked,'-I',jar,'--manifest',manifest,'--java',gen,'--custom-package','app.kritado.planner',
    ...(testing?['--debug-mode']:[]),...(store?['--proto-format']:[]),resources]);
  run(j('javac'),['--release','8','-Xlint:-options','-encoding','UTF-8','-classpath',jar,'-d',classes,...sources(gen,'.java'),...sources(join(android,'src'),'.java')]);
  const classesJar=join(build,'classes.jar');
  run(j('jar'),['--create','--file',classesJar,'-C',classes,'.']);
  run(j('java'),['-cp',join(tools,'lib','d8.jar'),'com.android.tools.r8.D8','--lib',jar,'--min-api','26','--output',dex,classesJar]);
  if(store){
    const bundletool=join(temp,'deps','bundletool-all-1.18.3.jar');
    if(!existsSync(bundletool)){
      ensure(join(temp,'deps'));
      const download=join(stage,'bundletool.jar');
      run(win?'curl.exe':'curl',['-fLsS','--retry','2','https://github.com/google/bundletool/releases/download/1.18.3/bundletool-all-1.18.3.jar','-o',download]);
      if(!verifiedBundletool(download))throw Error('Downloaded bundletool failed its checksum.');
      copyFileSync(download,bundletool);
    }
    if(!verifiedBundletool(bundletool))throw Error('Cached bundletool failed its checksum.');
    const base=join(build,'base'),module=join(build,'base.zip');
    ensure(base,join(base,'manifest'),join(base,'dex'));
    run(j('jar'),['xf',linked],base);
    renameSync(join(base,'AndroidManifest.xml'),join(base,'manifest','AndroidManifest.xml'));
    copyFileSync(join(dex,'classes.dex'),join(base,'dex','classes.dex'));
    cpSync(assets,join(base,'assets'),{recursive:true});
    run(j('jar'),['cMf',module,'-C',base,'.']);
    const bundle='Kritado-Android-'+version, unsigned=join(stage,bundle+'-unsigned.aab');
    run(j('java'),['-jar',bundletool,'build-bundle','--modules='+module,'--output='+unsigned]);
    run(j('java'),['-jar',bundletool,'validate','--bundle='+unsigned]);
    copyFileSync(unsigned,join(output,bundle+'-unsigned.aab'));
    console.log('Validated unsigned Android bundle: '+join(output,bundle+'-unsigned.aab'));
    const key=process.env.KRITADO_UPLOAD_KEYSTORE, alias=process.env.KRITADO_UPLOAD_ALIAS;
    if(!key&&!alias)return;
    if(!key||!alias||alias.toLowerCase()==='androiddebugkey')throw Error('Supply the release upload keystore and its upload alias.');
    const signed=join(stage,bundle+'.aab');
    run(j('jarsigner'),['-keystore',key,'-signedjar',signed,unsigned,alias]);
    run(j('jarsigner'),['-verify',signed]);
    run(j('java'),['-jar',bundletool,'validate','--bundle='+signed]);
    renameSync(signed,join(output,bundle+'.aab'));
    return;
  }
  run(j('jar'),['-uf',linked,'-C',dex,'classes.dex','-C',build,'assets']);
  const aligned=join(build,'aligned.apk');
  run(join(tools,exe('zipalign')),['-f','4',linked,aligned]);
  // This local build uses an Android development signature. Use a separately managed distribution key for releases.
  const debugKey=join(temp,'kritado-development.keystore');
  if (!existsSync(debugKey)) run(j('keytool'),['-genkeypair','-alias','androiddebugkey','-keyalg','RSA','-keysize','2048','-validity','10000','-keystore',debugKey,
    '-storepass','android','-keypass','android','-dname','CN=Kritado Development,O=Local Build,C=US','-storetype','JKS','-noprompt']);
  const name=testing?'Kritado-Android-test.apk':'Kritado-Android-'+version+'.apk';
  const apk=join(stage,name);
  const sign=join(tools,'lib','apksigner.jar');
  run(j('java'),['-jar',sign,'sign','--ks',debugKey,'--ks-key-alias','androiddebugkey','--ks-pass','pass:android','--key-pass','pass:android','--out',apk,aligned]);
  run(j('java'),['-jar',sign,'verify',apk]);
  renameSync(apk,join(output,name));
  if(existsSync(apk+'.idsig'))renameSync(apk+'.idsig',join(output,name+'.idsig'));
  console.log('Android APK: '+join(output,name));
}
function verifiedBundletool(path){
  return createHash('sha256').update(readFileSync(path)).digest('hex')==='a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29';
}
if(platform==='android-inputs'){
  androidInputs(join(temp,'android-inputs'));
  process.exit(0);
}
if (!['windows','android','all'].includes(platform)) throw new Error('Use windows, android, or all.');
for (const file of sources(join(root,'app'),'.js')) run(process.execPath,['--check',file]);
ensure(temp,output);
const stage=mkdtempSync(join(temp,'package-'));
try{
  if(platform!=='android')windows(stage);
  if(platform!=='windows')android(stage);
}finally{
  // This invocation owns the directory returned by mkdtempSync.
  rmSync(stage,{recursive:true,force:true});
}
