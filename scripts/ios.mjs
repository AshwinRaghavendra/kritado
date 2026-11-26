import {mkdirSync, readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {installAppAssets} from './app-assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const {version} = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const bundleID = 'app.kritado.planner';
const args = process.argv.slice(2);
const archive = args.includes('--archive');
const unsigned = args.includes('--unsigned');
const release = archive || args.includes('--release');
const configuration = release ? 'Release' : 'Debug';
const number = process.env.KRITADO_IOS_BUILD_NUMBER || '1';
const team = process.env.KRITADO_IOS_TEAM;

function run(file, params) {
  const result = spawnSync(file, params, {cwd: root, stdio: 'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

if (process.platform !== 'darwin') throw new Error('Build iOS on macOS with Xcode installed.');
if (!/^[1-9][0-9]{0,17}$/.test(number)) throw new Error('Set KRITADO_IOS_BUILD_NUMBER to a positive integer.');
if (archive && !unsigned && !/^[A-Z0-9]{10}$/.test(team || '')) {
  throw new Error('Set KRITADO_IOS_TEAM to the distribution team ID, or pass --unsigned for a local archive.');
}
installAppAssets(root, join(root, '.build/ios-assets/app'));
if (args.includes('--prepare')) process.exit(0);

const project = ['-project', 'ios/Kritado.xcodeproj', '-scheme', 'Kritado', '-configuration', configuration];
const versionSettings = ['MARKETING_VERSION=' + version, 'CURRENT_PROJECT_VERSION=' + number];
if (archive) {
  const folder = process.env.KRITADO_IOS_ARCHIVE_DIR || join(root, 'dist');
  mkdirSync(folder, {recursive: true});
  const output = join(folder, 'Kritado-iOS-' + version + '-' + number + (unsigned ? '-unsigned' : '') + '.xcarchive');
  const signing = unsigned ? ['CODE_SIGNING_ALLOWED=NO'] : ['DEVELOPMENT_TEAM=' + team];
  const provisioning = !unsigned && args.includes('--provision') ? ['-allowProvisioningUpdates'] : [];
  run('xcodebuild', [...project, '-destination', 'generic/platform=iOS', '-archivePath', output,
    ...provisioning, ...versionSettings, ...signing, 'archive']);
  console.log('iOS archive: ' + output);
  process.exit(0);
}

const derived = '.build/ios';
run('xcodebuild', [...project, '-sdk', 'iphonesimulator', '-derivedDataPath', derived,
  ...versionSettings, 'CODE_SIGNING_ALLOWED=NO', 'build']);
if (args.includes('--run')) {
  const flag = args.indexOf('--device');
  const listing = spawnSync('xcrun', ['simctl', 'list', 'devices', 'booted', '--json'], {encoding: 'utf8'});
  if (listing.status !== 0) throw new Error('Could not list simulators.');
  const booted = Object.values(JSON.parse(listing.stdout).devices).flat();
  const device = flag >= 0 ? args[flag + 1] : booted.find(entry => entry.name.startsWith('iPhone'))?.udid;
  if (!device) throw new Error('Boot an iPhone simulator or pass --device <simulator-UDID>.');
  run('xcrun', ['simctl', 'install', device, join(derived, 'Build/Products', configuration + '-iphonesimulator', 'Kritado.app')]);
  run('xcrun', ['simctl', 'launch', '--terminate-running-process', device, bundleID]);
}
