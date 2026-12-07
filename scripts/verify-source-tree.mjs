import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8'}).split('\0').filter(Boolean);
const privatePaths = [
  /^(?:publisher|release|store|qa|dist|\.build|\.eas)\//i,
  /^(?:app\.json|eas\.json|\.easignore)$/i,
  /^docs\/(?:store-builds|onedrive-sync|google-drive-icloud-sync-spec|start-fresh-and-sync-providers)\.md$/i,
  /^scripts\/(?:verify-google-drive-live\.mjs|verify-google-return\.ps1|verify-onedrive-transport\.ps1|sync-test-client\.mjs)$/i,
  /(?:^|\/)(?:client_secret[^/]*\.json|google-desktop\.json|google-services\.json|GoogleService-Info\.plist|credentials\.json|[^/]*service-account[^/]*\.json)$/i,
  /\.(?:msix(?:bundle)?|appx(?:bundle)?|apk|aab|ipa|xcarchive(?:\/.*)?|mobileprovision|p8|pfx|p12|jks|keystore)$/i
];
const violations = files.filter(file => privatePaths.some(pattern => pattern.test(file)));
if (violations.length) throw Error('Remove publisher files from the source tree:\n' + violations.join('\n'));
