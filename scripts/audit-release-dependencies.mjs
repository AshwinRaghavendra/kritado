// Queries OSV with public package coordinates. An unavailable service is a failed check.
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {javaHome} from './android-tools.mjs';
import {webView2Version} from './version.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const project=join(root,'android');
const java=javaHome?join(javaHome,'bin',process.platform==='win32'?'java.exe':'java'):'java';
const report=spawnSync(java,['-cp',join(project,'gradle/wrapper/gradle-wrapper.jar'),'org.gradle.wrapper.GradleWrapperMain',
  '-p',project,'-I',join(root,'scripts/gradle-security-inventory.gradle'),'kritadoSecurityInventory','--no-daemon','--console=plain'],
  {encoding:'utf8',cwd:root,windowsHide:true,maxBuffer:8*1024*1024});
if(report.error)throw report.error;
if(report.status!==0)throw Error('Gradle dependency resolution failed. '+report.stderr.slice(-2400));
const prefix='KRITADO_SECURITY_INVENTORY ';
const lines=report.stdout.split(/\r?\n/).filter(line=>line.startsWith(prefix));
if(lines.length!==1)throw Error('Expected exactly one resolved Gradle inventory.');
const inventory=JSON.parse(lines[0].slice(prefix.length));
// Local AAR files do not have Maven coordinates in Gradle's resolved metadata.
inventory.runtime.push({name:'cz.adaptech.tesseract4android:tesseract4android',version:'4.9.0'});
const windows=[...JSON.parse(readFileSync(join(root,'scripts/windows-auth-packages.json'),'utf8')),
  {id:'Microsoft.Web.WebView2',version:webView2Version}].map(({id:name,version})=>({name,version}));
for(const [scope,ecosystem,packages] of [
  ['Windows packages','NuGet',windows],['Android build plugin','Maven',inventory.build],
  ['Android app runtime','Maven',inventory.runtime],['Gradle distribution libraries','Maven',inventory.gradle]
]){
  if(!Array.isArray(packages)||!packages.length)throw Error('Incomplete inventory for '+scope);
  let findings=0;
  for(let i=0;i<packages.length;i+=100){
    const batch=packages.slice(i,i+100);
    if(batch.some(item=>!item.name||!item.version))throw Error('Incomplete package coordinate in '+scope);
    let queries=batch.map(({name,version})=>({package:{ecosystem,name},version}));
    for(let page=0;queries.length;page++){
      if(page>=100)throw Error('OSV pagination limit reached before the check finished.');
      const response=await fetch('https://api.osv.dev/v1/querybatch',{method:'POST',redirect:'error',
        signal:AbortSignal.timeout(60000),headers:{'Content-Type':'application/json'},body:JSON.stringify({queries})});
      if(!response.ok)throw Error('OSV lookup failed with HTTP '+response.status);
      const {results}=await response.json();
      if(!Array.isArray(results)||results.length!==queries.length)throw Error('Incomplete OSV lookup.');
      const next=[];
      results.forEach(({vulns=[],next_page_token},index)=>{
        const query=queries[index];
        findings+=vulns.length;
        if(vulns.length)console.log(scope,query.package.name,query.version,vulns.map(v=>v.id).join(', '));
        if(next_page_token)next.push({...query,page_token:next_page_token});
      });
      queries=next;
    }
  }
  console.log(scope+': '+packages.length+' packages, '+findings+' advisory matches');
  if(findings)process.exitCode=1;
}
