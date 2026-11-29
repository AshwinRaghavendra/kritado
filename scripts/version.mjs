import {readFileSync} from 'node:fs';

export const {version} = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const release = /^\d{2}(?:0[1-9]|1[0-2])\.(?:0[1-9]|[12]\d|3[01])\.([1-9]\d{0,4})$/.exec(version);
if (!release || Number(release[1]) > 65535) {
  throw new Error('Set package.json version to YYMM.DD.release with a release number from 1 to 65535.');
}
export const buildNumber = release[1];
export const webView2Version='1.0.4314.35';
