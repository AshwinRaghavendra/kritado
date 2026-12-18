// Generate the helper before the Catalyst target embeds it. Signing belongs to
// the outer Mac build. There is no separate daemon, environment file or port.
import {spawnSync} from 'node:child_process';
import {mkdirSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

if (process.platform !== 'darwin') throw new Error('Build the Mac helper on macOS with Xcode and .NET 10.');
const root = fileURLToPath(new URL('../', import.meta.url));
const project = join(root, 'assistant/mac/Kritado.Mac.csproj');
const output = join(root, '.build/mac-helper');
const {values} = parseArgs({options: {arch: {type:'string'}}});
const arch = values.arch || (process.arch === 'x64' ? 'x86_64' : process.arch);
if (arch !== 'arm64' && arch !== 'x86_64') throw new Error('Use --arch arm64 or --arch x86_64.');
const rid = arch === 'arm64' ? 'osx-arm64' : 'osx-x64';

function run(file, args) {
  const command = spawnSync(file, args, {cwd: root, stdio: 'inherit'});
  if (command.error) throw command.error;
  if (command.status !== 0) throw new Error('Mac helper build failed in ' + file);
}

mkdirSync(output, {recursive: true});
const files = new Set(['kritado', 'libKritadoMac.dylib', 'NOTICE.txt', 'THIRD-PARTY-NOTICES.TXT']);
for (const entry of readdirSync(output, {withFileTypes: true})) {
  if (!files.has(entry.name) || !entry.isFile()) throw new Error('Unexpected file in .build/mac-helper.');
}
run('dotnet', ['restore', project, '--locked-mode']);
run('dotnet', ['publish', project, '--no-restore', '-r', rid, '-c', 'Release', '-o', output]);
run('xcrun', ['--sdk', 'macosx', 'swiftc', '-target', arch + '-apple-macosx14.0', '-swift-version', '5',
  '-O', '-emit-library', '-module-name', 'KritadoMac', '-Xlinker', '-install_name', '-Xlinker',
  '@executable_path/libKritadoMac.dylib', '-o', join(output, 'libKritadoMac.dylib'), 'mac/KritadoMac.swift']);
for (const entry of readdirSync(output, {withFileTypes: true})) {
  if (!files.delete(entry.name) || !entry.isFile()) throw new Error('Unexpected Mac helper output.');
}
if (files.size) throw new Error('Missing Mac helper output: ' + [...files].join(', '));
