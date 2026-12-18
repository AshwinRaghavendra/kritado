import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {installAppAssets} from './app-assets.mjs';
import {installIOSWidgetIcons} from './widget-icons.mjs';
import {version, buildNumber} from './version.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const bundleID = 'app.kritado.planner';
const args = process.argv.slice(2);
const archive = args.includes('--archive');
const unsigned = args.includes('--unsigned');
const release = archive || args.includes('--release');
const configuration = release ? 'Release' : 'Debug';

function run(file, params) {
  const result = spawnSync(file, params, {cwd: root, stdio: 'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

if (process.platform !== 'darwin') throw new Error('Build iOS on macOS with Xcode installed.');
if (args.includes('--provision')) throw new Error('The source build produces unsigned archives.');
installAppAssets(root, join(root, '.build/ios-assets/app'));
installIOSWidgetIcons(root, join(root, '.build/ios-assets/WidgetIcons.xcassets'));
// Use the same vector mark in the native PDF renderer and the app.
const catalog = join(root, '.build/ios-assets/PdfMark.xcassets');
const image = join(catalog, 'KritadoPdfMark.imageset');
const info = {author: 'xcode', version: 1};
mkdirSync(image, {recursive: true});
writeFileSync(join(catalog, 'Contents.json'), JSON.stringify({info}));
writeFileSync(join(image, 'Contents.json'), JSON.stringify({
  images: [{idiom: 'universal', filename: 'mark.svg'}], info, properties: {'preserves-vector-representation': true}
}));
writeFileSync(join(image, 'mark.svg'), readFileSync(join(root, 'app/kritado-mark.svg'), 'utf8')
  .replace('<svg ', '<svg width="256" height="256" '));
writeFileSync(join(root, '.build/ios-assets/KritadoVersion.xcconfig'),
  `MARKETING_VERSION = ${version}\nCURRENT_PROJECT_VERSION = ${buildNumber}\n`);
if (args.includes('--prepare')) process.exit(0);

const project = ['-project', 'ios/Kritado.xcodeproj', '-scheme', 'Kritado', '-configuration', configuration];
if (archive) {
  const folder = process.env.KRITADO_IOS_ARCHIVE_DIR || join(root, 'dist');
  mkdirSync(folder, {recursive: true});
  const output = join(folder, 'Kritado-iOS-' + version + '-' + buildNumber + '-unsigned.xcarchive');
  run('xcodebuild', [...project, '-destination', 'generic/platform=iOS', '-archivePath', output,
    'CODE_SIGNING_ALLOWED=NO', 'archive']);
  console.log('iOS archive: ' + output);
  process.exit(0);
}

const derived = '.build/ios';
run('xcodebuild', [...project, '-sdk', 'iphonesimulator', '-derivedDataPath', derived,
  ...(unsigned ? ['CODE_SIGNING_ALLOWED=NO'] : []), 'build']);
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
