import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

const home = homedir();
const sdkLocations = {
  win32: join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Android', 'Sdk'),
  darwin: join(home, 'Library', 'Android', 'sdk'),
  linux: join(home, 'Android', 'Sdk')
};
const studioJava = {
  win32: join(process.env.ProgramFiles || 'C:/Program Files', 'Android', 'Android Studio', 'jbr'),
  darwin: '/Applications/Android Studio.app/Contents/jbr/Contents/Home'
}[process.platform];

export const androidSdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || sdkLocations[process.platform] || sdkLocations.linux;
export const javaHome = process.env.JAVA_HOME || (studioJava && existsSync(studioJava) ? studioJava : undefined);
