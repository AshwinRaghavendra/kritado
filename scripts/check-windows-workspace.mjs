import {execFileSync} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {windowsReferences} from './windows-sdk.mjs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

if (process.platform !== 'win32') throw new Error('The native SQLite and DPAPI checks require Windows.');
const cwd=fileURLToPath(new URL('../',import.meta.url));
const compiler=join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
const executable=join(cwd,'.build','verify-native-workspace.exe');
mkdirSync(join(cwd,'.build'),{recursive:true});
const options=[
  ...windowsReferences(join(compiler,'..')),
  '/nologo','/target:exe','/platform:x64',
  '/reference:System.Web.Extensions.dll','/reference:System.Security.dll',
  '/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll',
  ...['Store','AttachmentStore','BlobTransfer','SyncStore','OneDriveHttp','RecoveryPoints','FileInput','WidgetSource',
      'CalendarTimes','StickyJournal','AppTypography','PackagedWeb','LocalProtection'].map(name=>join(cwd,'windows',name+'.cs')),
];
execFileSync(compiler,['/out:'+executable,...options,join(cwd,'scripts','VerifyNativeWorkspace.cs')],{cwd,stdio:'inherit'});
execFileSync(executable,[],{cwd,stdio:'inherit'});

if(process.argv.includes('--assistant')){
  const sandbox=mkdtempSync(join(cwd,'.build','verify-pipe-'));
  try{
    const host=join(sandbox,'Kritado.exe');
    const output=process.env.KRITADO_TEST_OUTPUT||process.env.KRITADO_BUILD_OUTPUT||join(cwd,'dist');
    cpSync(join(output,'Kritado-Windows-test','assistant'),join(sandbox,'assistant'),{recursive:true});
    execFileSync(compiler,['/define:TESTING','/out:'+host,...options,
      join(cwd,'windows','AssistantIdentity.cs'),join(cwd,'windows','AssistantBridge.cs'),
      join(cwd,'scripts','VerifyAssistantPipe.cs')],{cwd,stdio:'inherit'});
    execFileSync(host,[],{cwd:sandbox,stdio:'inherit',timeout:45000});
  }finally{rmSync(sandbox,{recursive:true,force:true,maxRetries:3});}
}
