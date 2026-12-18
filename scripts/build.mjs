import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, existsSync, cpSync, copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter,join,relative,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {androidSdk, javaHome} from './android-tools.mjs';
import { createHash } from 'node:crypto';
import { installAndroidBrand } from './brand.mjs';
import { installAndroidWidgetIcons } from './widget-icons.mjs';
import { installAppAssets } from './app-assets.mjs';
import { version, buildNumber, webView2Version } from './version.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = join(root, '.build');
const brand = join(root,'app','kritado-mark.svg');
const [, , platform = 'all', ...flags] = process.argv;
const testing = flags.includes('--test');
const store = flags.includes('--store');
const layout = flags.includes('--layout');
if(store && platform!=='android')throw Error('Use windows --layout for unpackaged Windows distribution files.');
if(layout && platform!=='windows')throw Error('--layout requires the Windows target.');
if((store||layout) && testing)throw Error('Distribution inputs require a release build.');
const output=(testing&&process.env.KRITADO_TEST_OUTPUT)||process.env.KRITADO_BUILD_OUTPUT||join(root,'dist');

function run(file, args, cwd=root, env=process.env) {
  const result = spawnSync(file, args, { cwd, env, stdio:'inherit', windowsHide:true });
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

function windows(stage) {
  if (process.platform !== 'win32') throw new Error('Build the Windows app on Windows.');
  const windowsVersion=version.split('.').map(Number).concat(0).join('.');
  const folder=testing?'Kritado-Windows-test':('Kritado-Windows-x64-'+version);
  const bin=join(stage,folder);
  const windowsDir=process.env.WINDIR||'C:/Windows';
  const tar=join(windowsDir,'System32','tar.exe');
  const deps=join(temp,'deps');
  const pkg=join(deps,'webview2.nupkg');
  ensure(bin,deps);
  if (!existsSync(pkg)) {
    const release=webView2Version;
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
  const webAssets=join(bin,'app');
  installAppAssets(root,webAssets);
  const webManifest=join(stage,'web-assets.txt');
  const served=sources(webAssets,'').filter(file=>/\.(?:html|css|js|svg|ttf)$/.test(file)).sort();
  writeFileSync(webManifest,served.map(file=>{
    const name=relative(webAssets,file).split(sep).join('/'),bytes=readFileSync(file);
    return [name,bytes.length,createHash('sha256').update(bytes).digest('base64')].join('\t');
  }).join('\n'));
  const framework=join(windowsDir,'Microsoft.NET','Framework64','v4.0.30319');
  const branding=join(stage,'brand');
  ensure(branding);
  const icon=join(branding,'kritado.ico'), renderer=join(branding,'BrandIcon.exe');
  run(join(framework,'csc.exe'),['/nologo','/out:'+renderer,'/reference:System.Xml.Linq.dll','/reference:System.Xaml.dll',
    '/reference:'+join(framework,'WPF','WindowsBase.dll'),'/reference:'+join(framework,'WPF','PresentationCore.dll'),join(root,'scripts','BrandIcon.cs')]);
  if(layout)ensure(join(bin,'Assets'));
  run(renderer,[brand,icon,...(layout?[join(bin,'Assets')]:[])]);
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
  const googleResources=[];
  const returnPage=join(stage,'google-sign-in.html');
  writeFileSync(returnPage,readFileSync(join(root,'windows','google-sign-in.html'),'utf8').replace('@MARK@',()=>readFileSync(brand,'utf8')));
  googleResources.push('/resource:'+returnPage+',kritado.google-return');
  if(process.env.KRITADO_GOOGLE_DESKTOP_CONFIG){
    const client=JSON.parse(readFileSync(process.env.KRITADO_GOOGLE_DESKTOP_CONFIG,'utf8')).installed;
    if(!client||!/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(client.client_id)||typeof client.client_secret!=='string'||!client.client_secret)throw Error('Expected a Google installed desktop client configuration.');
    const resource=join(stage,'google-desktop.json');
    writeFileSync(resource,JSON.stringify({client_id:client.client_id,client_secret:client.client_secret}));
    googleResources.push('/resource:'+resource+',kritado.google-desktop');
  }
  const versionInfo=join(stage,'AssemblyInfo.cs');
  writeFileSync(versionInfo,'[assembly: System.Reflection.AssemblyFileVersion("'+windowsVersion+'")]\n'+
    '[assembly: System.Reflection.AssemblyInformationalVersion("'+version+'")]\n');
  run(join(framework,'csc.exe'),[
    '/nologo','/target:winexe','/platform:x64','/optimize+', '/out:'+join(bin,'Kritado.exe'),
    '/win32icon:'+icon,'/resource:'+webManifest+',kritado.web-assets',
    ...googleResources,'/reference:System.Web.dll',...(testing?['/define:TESTING']:[]),
    '/reference:'+winmd,...contracts.map(ref=>'/reference:'+ref),...['System.Runtime','System.Runtime.InteropServices.WindowsRuntime','System.Runtime.WindowsRuntime'].map(name=>'/reference:'+join(framework,name+'.dll')),
    ...['WindowsBase','PresentationCore','PresentationFramework'].map(name=>'/reference:'+join(framework,'WPF',name+'.dll')),
    '/reference:'+join(framework,'WPF','System.Speech.dll'),'/reference:Microsoft.CSharp.dll','/reference:System.Windows.Forms.dll','/reference:System.Security.dll','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll',
    '/reference:System.Net.Http.dll','/reference:'+join(bin,'Microsoft.Identity.Client.dll'),'/reference:'+join(bin,'Microsoft.Identity.Client.Broker.dll'),
    '/reference:'+join(bin,'Microsoft.Web.WebView2.Core.dll'),'/reference:'+join(bin,'Microsoft.Web.WebView2.WinForms.dll'),
    versionInfo,...sources(join(root,'windows'),'.cs')
  ]);
  if(layout||(testing&&flags.includes('--assistant'))){
    const project=join(root,'assistant','Kritado.Assistant.csproj');
    const options=testing?['-p:KritadoTesting=true']:[];
    run('dotnet',['restore',project,'--locked-mode',...options]);
    run('dotnet',['publish',project,'--no-restore','-c','Release','-o',join(bin,'assistant'),...options]);
  }
  if(layout){
    cpSync(bin,join(output,folder),{recursive:true});
    console.log('Windows package layout: '+join(output,folder));
    return;
  }
  const zip=folder+'.zip';
  if(!testing)run(tar,['-a','-cf',join(stage,zip),'-C',stage,folder]);
  cpSync(bin,join(output,folder),{recursive:true});
  if(!testing)renameSync(join(stage,zip),join(output,zip));
  console.log('Windows app: '+join(output,folder,'Kritado.exe'));
}

// Use identical pinned inputs for Gradle and the standalone SDK build. No model downloads at runtime.
function androidOcr(destination) {
  const deps=join(temp,'deps');
  ensure(deps,join(destination,'assets','tessdata'));
  function verified(name,url,sha256) {
    const file=join(deps,name);
    const source=existsSync(file)?file:file+'.download';
    if(source!==file)run(process.platform==='win32'?'curl.exe':'curl',[
      '-fLsS','--proto','=https','--retry','2','--max-filesize','15000000',url,'-o',source
    ]);
    if(createHash('sha256').update(readFileSync(source)).digest('hex')!==sha256)
      throw Error('Invalid Android text recognition package checksum for '+name);
    if(source!==file)renameSync(source,file);
    return file;
  }
  const aar=verified('tesseract4android-4.9.0.aar',
    'https://jitpack.io/cz/adaptech/tesseract4android/tesseract4android/4.9.0/tesseract4android-4.9.0.aar',
    'bce5d6413a1a5ae3d7240033fbbc851ba3217d0a08d9769400e17a077f42cb2a');
  const model=verified('eng-fast-4.1.0.traineddata',
    'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/eng.traineddata',
    '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2');
  copyFileSync(aar,join(destination,'ocr.aar'));
  copyFileSync(model,join(destination,'assets','tessdata','eng.traineddata'));
  copyFileSync(join(root,'android','OCR-NOTICES.txt'),join(destination,'assets','OCR-NOTICES.txt'));
}

function androidInputs(destination,packageName='com.ashwinraghavendra.kritado') {
  androidOcr(destination);
  installAppAssets(root,join(destination,'assets','app'));
  // Android 16's AppSearch indexer uses a fixed filename. Newer releases
  // discover the same identifiers through the service's manifest property.
  const functions=JSON.parse(readFileSync(join(root,'assistant','tools.json'),'utf8'));
  const xml=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const type=kind=>`<id>unused</id><isNullable>false</isNullable><type>${kind==='integer'?6:8}</type>`;
  const index=(file,render)=>writeFileSync(join(destination,'assets',file),
    '<appfunctions>'+functions.map(f=>'<appfunction>'+render(f)+'</appfunction>').join('')+'</appfunctions>');
  index('app_functions.xml',({name})=>`<function_id>${xml(name)}</function_id><enabled_by_default>true</enabled_by_default>`);
  index('app_functions_v2.xml',({name,inputSchema,description})=>{
    const parameters=Object.entries(inputSchema.properties).map(([key,field])=>
      `<parameters><dataTypeMetadata>${type(field.type)}</dataTypeMetadata><id>unused</id>`+
      `<isRequired>${inputSchema.required.includes(key)}</isRequired><name>${xml(key)}</name></parameters>`).join('');
    return `<function_id>${xml(name)}</function_id><enabled_by_default>true</enabled_by_default>`+
      `<id>${xml(name)}</id><enabledByDefault>true</enabledByDefault><description>${xml(description)}</description>`+
      parameters+`<response><id>unused</id><valueType>${type('string')}</valueType></response><functionId>${xml(name)}</functionId>`;
  });
  const res=join(destination,'res');
  cpSync(join(root,'android','res'),res,{recursive:true});
  const shortcuts=join(res,'xml','shortcuts.xml');
  writeFileSync(shortcuts,readFileSync(shortcuts,'utf8').replaceAll('android:targetPackage="app.kritado.planner"','android:targetPackage="'+packageName+'"'));
  installAndroidBrand(brand,res);
  installAndroidWidgetIcons(root,res);
  ensure(join(res,'font'));
  copyFileSync(join(root,'app','fonts','UbuntuSans.ttf'),join(res,'font','ubuntu_sans.ttf'));
  // RemoteViews fontFamily is resolved at inflation; derive layout variants from one source.
  for(const [key,filename] of [['atkinson','Atkinson.ttf'],['noto','NotoSerif.ttf'],['tiro','TiroSanskrit.ttf']]){
    copyFileSync(join(root,'app','fonts',filename),join(res,'font',key+'.ttf'));
    for(const layout of ['agenda_widget','agenda_widget_row','sticky_journal']){
      const source=readFileSync(join(res,'layout',layout+'.xml'),'utf8');
      writeFileSync(join(res,'layout',layout+'_'+key+'.xml'),source.replaceAll('@font/ubuntu_sans','@font/'+key));
    }
  }
  // The installed test application keeps its original identity and data.
  // Store builds retain the Java/R namespace while using the reserved Play ID.
  const storeManifest=readFileSync(join(root,'android','AndroidManifest.xml'),'utf8')
    .replace('package="app.kritado.planner"','package="com.ashwinraghavendra.kritado"')
    .replace(/android:name="\.(\w+)"/g,'android:name="app.kritado.planner.$1"')
    .replace('app.kritado.planner.share','com.ashwinraghavendra.kritado.share');
  // The Gradle release project supplies the application ID and min/target SDKs.
  const gradleManifest=storeManifest.replace(' package="com.ashwinraghavendra.kritado"','').replace(/^\s*<uses-sdk\b[^>]*\/>/m,'');
  writeFileSync(join(destination,'GradleManifest.xml'),gradleManifest);
}

function android(stage) {
  const win=process.platform==='win32';
  const exe=name=>name+(win?'.exe':'');
  const j=name=>javaHome?join(javaHome,'bin',exe(name)):exe(name);
  if(store){
    const project=join(root,'android');
    const wrapper=join(project,'gradle','wrapper','gradle-wrapper.jar');
    const inputs=join(stage,'inputs'),build=join(stage,'gradle-output');
    androidInputs(inputs);
    run(j('java'),['-cp',wrapper,'org.gradle.wrapper.GradleWrapperMain','-p',project,
      '-PkritadoInputs='+inputs,'-PkritadoBuildDir='+build,':app:validateKritadoBundle','--no-daemon','--console=plain'],
      root,{...process.env,ANDROID_HOME:androidSdk});
    const unsigned=join(build,'outputs','bundle','release','app-release.aab'),name='Kritado-Android-'+version;
    copyFileSync(unsigned,join(output,name+'-unsigned.aab'));
    console.log('Validated unsigned Android bundle: '+join(output,name+'-unsigned.aab'));
    return;
  }
  const tools=versioned(join(androidSdk,'build-tools'),'36.0.0','Android build-tools');
  const jar=join(versioned(join(androidSdk,'platforms'),'android-36','Android platform'),'android.jar');
  const build=join(stage,'android');
  const android=join(root,'android');
  const gen=join(build,'gen'), classes=join(build,'classes'), dex=join(build,'dex'), assets=join(build,'assets');
  ensure(build,gen,classes,dex,assets,output);
  const appId='app.kritado.planner';
  androidInputs(build,testing?appId+'.test':appId);
  let manifest=join(android,'AndroidManifest.xml');
  if(testing){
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
    '--version-name',version,'--version-code',buildNumber,
    ...(testing?['--debug-mode']:[]),resources]);
  const ocr=join(build,'ocr'),ocrJar=join(ocr,'classes.jar');
  ensure(ocr);
  run(j('jar'),['xf',join(build,'ocr.aar'),'classes.jar','jni'],ocr);
  renameSync(join(ocr,'jni'),join(ocr,'lib'));
  run(j('javac'),['--release','8','-Xlint:-options','-encoding','UTF-8','-classpath',jar+delimiter+ocrJar,'-d',classes,...sources(gen,'.java'),...sources(join(android,'src'),'.java'),...sources(join(android,'local'),'.java')]);
  const classesJar=join(build,'classes.jar');
  run(j('jar'),['--create','--file',classesJar,'-C',classes,'.']);
  run(j('java'),['-cp',join(tools,'lib','d8.jar'),'com.android.tools.r8.D8','--lib',jar,'--min-api','26','--output',dex,classesJar,ocrJar]);
  run(j('jar'),['-uf',linked,'-C',dex,'classes.dex','-C',build,'assets','-C',ocr,'lib']);
  const aligned=join(build,'aligned.apk');
  run(join(tools,exe('zipalign')),['-P','16','-f','4',linked,aligned]);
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
