import {existsSync,readdirSync} from 'node:fs';
import {join} from 'node:path';

// Native workspace checks and the installed host use the same WinRT contracts.
export function windowsReferences(framework){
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
  return [winmd,...contracts,...['System.Runtime','System.Runtime.InteropServices.WindowsRuntime','System.Runtime.WindowsRuntime']
    .map(name=>join(framework,name+'.dll'))].map(ref=>'/reference:'+ref);
}
