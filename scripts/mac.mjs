// Local Catalyst build. Xcode embeds the helper as a separate, provisionable
// app so a client launching its executable gets the helper's own identity.
import {spawnSync} from 'node:child_process';
import {accessSync, constants, copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

if (process.platform !== 'darwin') throw new Error('Build Mac Catalyst on macOS with Xcode and .NET 10.');
const root = fileURLToPath(new URL('../', import.meta.url));
const {values:{unsigned, arch = process.arch === 'x64' ? 'x86_64' : process.arch}} =
  parseArgs({options:{unsigned:{type:'boolean'}, arch:{type:'string'}}});
if (!['arm64','x86_64'].includes(arch)) throw new Error('Use --arch arm64 or --arch x86_64.');
const team = process.env.KRITADO_MAC_TEAM;
if (team && !/^[A-Z0-9]{10}$/.test(team)) throw new Error('Invalid KRITADO_MAC_TEAM.');

function run(file,args,{capture = false,input} = {}) {
  const result = spawnSync(file,args,{cwd:root,stdio:capture?'pipe':'inherit',input});
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(file+' failed. '+(result.stderr?.toString()||'Check the build log.'));
  return result.stdout;
}
function plist(file) {
  return JSON.parse(run('/usr/bin/plutil',['-convert','json','-o','-',file],{capture:true}));
}
function entitlements(bundle) {
  const input = run('/usr/bin/codesign',['-d','--entitlements','-','--xml',bundle],{capture:true});
  return JSON.parse(run('/usr/bin/plutil',['-convert','json','-o','-','-'],{capture:true,input}));
}

run(process.execPath,['scripts/ios.mjs','--prepare']);
run(process.execPath,['scripts/build-mac-helper.mjs','--arch',arch]);
const info = join(root,'.build/ios-assets/KritadoMacInfo.plist');
copyFileSync(join(root,'ios/Kritado/Info.plist'),info);
run('/usr/bin/plutil',['-insert','KritadoBridgeKeychainGroup','-string',
  '$(AppIdentifierPrefix)com.ashwinraghavendra.kritado.assistant',info]);

const derived = join(root,'.build',unsigned?'mac-check':'mac');
run('xcodebuild',['-project','ios/Kritado.xcodeproj','-scheme','Kritado','-configuration','Debug',
  '-destination','platform=macOS,variant=Mac Catalyst,arch='+arch,'-derivedDataPath',derived,
  'ONLY_ACTIVE_ARCH=YES','ARCHS='+arch,
  ...(unsigned?['CODE_SIGNING_ALLOWED=NO']:team?['DEVELOPMENT_TEAM='+team]:[]),'build']);

const app = join(derived,'Build/Products/Debug-maccatalyst/Kritado.app');
const helper = join(app,'Contents/Helpers/KritadoBridge.app');
const command = join(helper,'Contents/MacOS/kritado');
accessSync(command,constants.X_OK);
accessSync(join(helper,'Contents/MacOS/libKritadoMac.dylib'));
if (unsigned) {
  console.log('Unsigned Catalyst build passed. Pairing requires a provisioned Mac build.');
} else {
  run('/usr/bin/codesign',['--verify','--deep','--strict',app]);
  const group = 'group.com.ashwinraghavendra.kritado.assistant';
  const key = plist(join(app,'Contents/Info.plist')).KritadoBridgeKeychainGroup;
  const host = entitlements(app), bridge = entitlements(helper);
  if (!/^[A-Z0-9]{10}\.com\.ashwinraghavendra\.kritado\.assistant$/.test(key) ||
      !host['com.apple.security.app-sandbox'] || !bridge['com.apple.security.cs.allow-jit'] ||
      bridge['com.apple.security.inherit'] || bridge['com.apple.security.application-groups']?.length !== 1 ||
      bridge['keychain-access-groups']?.length !== 1 || host['keychain-access-groups']?.[0] === key) {
    throw new Error('Incorrect Mac sandbox, runtime or Keychain configuration.');
  }
  for (const [bundle,rights] of [[app,host],[helper,bridge]]) {
    if (!rights['com.apple.security.application-groups']?.includes(group) ||
        !rights['keychain-access-groups']?.includes(key)) throw new Error('Missing bridge access for '+bundle);
    accessSync(join(bundle,'Contents/embedded.provisionprofile'));
  }
  // Exercise the actual embedded apphost and JIT without opening a workspace.
  run(command,['--help'],{capture:true});
  console.log('Development app:',app);
  console.log('Codex command:',command);
}
