import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

if (process.platform !== 'win32') throw new Error('The native SQLite and DPAPI checks require Windows.');
const cwd=fileURLToPath(new URL('../',import.meta.url));
const compiler=join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
const executable=join(cwd,'.build','verify-native-workspace.exe');
mkdirSync(join(cwd,'.build'),{recursive:true});
execFileSync(compiler,[
  '/nologo','/target:exe','/platform:x64','/out:'+executable,
  '/reference:System.Web.Extensions.dll','/reference:System.Security.dll',
  '/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll',
  ...['Store','AttachmentStore','SyncStore','OneDriveHttp','RecoveryPoints','FileInput','WidgetSource','CalendarTimes','StickyJournal','LocalProtection'].map(name=>join(cwd,'windows',name+'.cs')),
  join(cwd,'scripts','VerifyNativeWorkspace.cs')
],{cwd,stdio:'inherit'});
execFileSync(executable,[],{cwd,stdio:'inherit'});
