import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const [, , platform, serial] = process.argv;
const windows = process.platform === 'win32';

function run(file, args, capture = false) {
  const result = spawnSync(file, args, { cwd:root, stdio:capture ? ['ignore','pipe','inherit'] : 'inherit', encoding:'utf8', windowsHide:true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Command failed: ' + file);
  return result.stdout;
}

if (platform === 'windows') {
  run(process.execPath, ['scripts/build.mjs','windows']);
  const app = spawn(join(root,'dist','Kritado-Windows-x64-'+version,'Kritado.exe'), [], { cwd:root, detached:true, stdio:'ignore' });
  app.on('error', error => { console.error(error.message); process.exitCode = 1; });
  app.unref();
} else if (platform === 'android') {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT ||
    (windows ? join(homedir(),'AppData','Local','Android','Sdk') : join(homedir(),'Android','Sdk'));
  const adb = join(sdk,'platform-tools',windows ? 'adb.exe' : 'adb');
  const devices = run(adb,['devices'],true).split(/\r?\n/).flatMap(line => {
    const [id,state] = line.trim().split(/\s+/);
    return state === 'device' ? [id] : [];
  });
  const target = serial || (devices.length === 1 ? devices[0] : '');
  if (!target || !devices.includes(target)) {
    throw new Error(devices.length ? 'Choose a connected device: npm run android -- <device-id>\nAvailable: '+devices.join(', ') :
      'Start an Android emulator or connect an authorized Android device, then retry.');
  }
  run(process.execPath, ['scripts/build.mjs','android']);
  run(adb,['-s',target,'install','-r',join(root,'dist','Kritado-Android-'+version+'.apk')]);
  run(adb,['-s',target,'shell','am','start','-n','app.kritado.planner/.MainActivity']);
} else throw new Error('Usage: node scripts/run.mjs windows|android [device-id]');
