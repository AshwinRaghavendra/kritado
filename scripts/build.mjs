import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, cpSync, copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = join(root, '.build');
const output = join(root, 'dist');
const { version } = JSON.parse(readFileSync(join(root,'package.json'), 'utf8'));
const [, , platform = 'all', ...flags] = process.argv;
const testing = flags.includes('--test');

function run(file, args) {
  const result = spawnSync(file, args, { cwd:root, stdio:'inherit', windowsHide:true });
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

function windows() {
  if (process.platform !== 'win32') throw new Error('Build the Windows app on Windows.');
  const bin=join(output,testing?'Kritado-Windows-test':('Kritado-Windows-x64-'+version));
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
  cpSync(join(root,'app'),join(bin,'app'),{recursive:true});
  const framework=join(windowsDir,'Microsoft.NET','Framework64','v4.0.30319');
  const icon=join(root,'windows','daybook.ico');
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
    ...(existsSync(icon)?['/win32icon:'+icon]:[]),
    ...(testing?['/define:TESTING']:[]),
    '/reference:'+winmd,...contracts.map(ref=>'/reference:'+ref),...['System.Runtime','System.Runtime.InteropServices.WindowsRuntime','System.Runtime.WindowsRuntime'].map(name=>'/reference:'+join(framework,name+'.dll')),
    ...['WindowsBase','PresentationCore','PresentationFramework'].map(name=>'/reference:'+join(framework,'WPF',name+'.dll')),
    '/reference:'+join(framework,'WPF','System.Speech.dll'),'/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll',
    '/reference:'+join(bin,'Microsoft.Web.WebView2.Core.dll'),'/reference:'+join(bin,'Microsoft.Web.WebView2.WinForms.dll'),
    ...sources(join(root,'windows'),'.cs')
  ]);
  if (!testing) run(tar,['-cf',join(output,'Kritado-Windows-x64-'+version+'.zip'),'-a','-C',output,'Kritado-Windows-x64-'+version]);
  console.log('Windows app: '+join(bin,'Kritado.exe'));
}

function android() {
  const win=process.platform==='win32';
  const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT||(win?join(homedir(),'AppData','Local','Android','Sdk'):join(homedir(),'Android','Sdk'));
  const java=process.env.JAVA_HOME||(win?'C:/Program Files/Android/Android Studio/jbr':'');
  const exe=name=>name+(win?'.exe':'');
  const j=name=>java?join(java,'bin',exe(name)):exe(name);
  const tools=versioned(join(sdk,'build-tools'),'36.0.0','Android build-tools');
  const jar=join(versioned(join(sdk,'platforms'),'android-36','Android platform'),'android.jar');
  const build=join(temp,'android',version);
  const android=join(root,'android');
  const gen=join(build,'gen'), classes=join(build,'classes'), dex=join(build,'dex'), assets=join(build,'assets');
  ensure(build,gen,classes,dex,assets,output);
  cpSync(join(root,'app'),join(assets,'app'),{recursive:true});
  let manifest=join(android,'AndroidManifest.xml');
  if(testing){
    const appId='app.daybook.planner';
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
  cpSync(join(android,'res'),resourceInput,{recursive:true});
  ensure(join(resourceInput,'font'));
  copyFileSync(join(root,'app','fonts','Atkinson.ttf'),join(resourceInput,'font','atkinson.ttf'));
  run(join(tools,exe('aapt2')),['compile','--dir',resourceInput,'-o',resources]);
  run(join(tools,exe('aapt2')),['link','-o',linked,'-I',jar,'--manifest',manifest,'--java',gen,'--custom-package','app.daybook.planner',
    ...(testing?['--debug-mode']:[]),resources]);
  run(j('javac'),['--release','8','-Xlint:-options','-encoding','UTF-8','-classpath',jar,'-d',classes,...sources(gen,'.java'),...sources(join(android,'src'),'.java')]);
  const classesJar=join(build,'classes.jar');
  run(j('jar'),['--create','--file',classesJar,'-C',classes,'.']);
  run(j('java'),['-cp',join(tools,'lib','d8.jar'),'com.android.tools.r8.D8','--lib',jar,'--min-api','26','--output',dex,classesJar]);
  run(j('jar'),['-uf',linked,'-C',dex,'classes.dex','-C',build,'assets']);
  const aligned=join(build,'aligned.apk');
  run(join(tools,exe('zipalign')),['-f','4',linked,aligned]);
  // This local build uses an Android development signature. Use a separately managed distribution key for releases.
  const debugKey=join(temp,'daybook-development.keystore');
  if (!existsSync(debugKey)) run(j('keytool'),['-genkeypair','-alias','androiddebugkey','-keyalg','RSA','-keysize','2048','-validity','10000','-keystore',debugKey,
    '-storepass','android','-keypass','android','-dname','CN=Kritado Development,O=Local Build,C=US','-storetype','JKS','-noprompt']);
  const apk=join(output,testing?'Kritado-Android-test.apk':'Kritado-Android-'+version+'.apk');
  const sign=join(tools,'lib','apksigner.jar');
  run(j('java'),['-jar',sign,'sign','--ks',debugKey,'--ks-key-alias','androiddebugkey','--ks-pass','pass:android','--key-pass','pass:android','--out',apk,aligned]);
  run(j('java'),['-jar',sign,'verify',apk]);
  console.log('Android APK: '+apk);
}
if (!['windows','android','all'].includes(platform)) throw new Error('Use windows, android, or all.');
for (const file of sources(join(root,'app'),'.js')) run(process.execPath,['--check',file]);
if(platform!=='android')windows();
if(platform!=='windows')android();
