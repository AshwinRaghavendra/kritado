import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const project=read('ios/Kritado.xcodeproj/project.pbxproj');
const objects=new Map([...project.matchAll(/^(\w{24}) = \{(.*)\};$/gm)].map(([,id,value])=>[id,value]));
const target=name=>[...objects.values()].find(v=>v.startsWith('isa = PBXNativeTarget;')&&v.includes('name = '+name+';'));
const ref=(row,field)=>objects.get(row.match(new RegExp(field+' = (\\w+);'))[1]);
const list=(row,field)=>[...row.match(new RegExp(field+' = \\(([^)]*)\\)'))[1].matchAll(/\w{24}/g)].map(([id])=>objects.get(id));
const files=phase=>list(phase,'files').map(entry=>({entry,file:ref(entry,'fileRef')}));
const configs=app=>list(ref(app,'buildConfigurationList'),'buildConfigurations');

test('only Catalyst embeds the separately provisioned helper and compiles its socket host',()=>{
  const app=target('Kritado'), helper=target('KritadoBridge');
  for(const config of configs(app)){
    assert.match(config,/SUPPORTS_MACCATALYST = YES;/);
    assert.match(config,/"CODE_SIGN_ENTITLEMENTS\[sdk=macosx\*\]" = Kritado\/Mac\.entitlements;/);
    assert.match(config,/CODE_SIGN_ENTITLEMENTS = Kritado\/Kritado\.entitlements;/);
  }
  const deps=list(app,'dependencies');
  assert.equal(deps.length,3);
  for(const dep of deps){
    assert.match(dep,ref(dep,'target')===helper?/platformFilters = \(maccatalyst,\)/:/platformFilters = \(ios,\)/);
  }
  const phases=list(app,'buildPhases');
  const copied=phases.filter(p=>p.includes('PBXCopyFilesBuildPhase')).flatMap(files);
  const helpers=copied.filter(({file})=>file===ref(helper,'productReference'));
  assert.equal(helpers.length,1);
  assert.match(helpers[0].entry,/platformFilters = \(maccatalyst,\)/);
  for(const {entry,file} of copied)if(file.includes('.appex;'))assert.match(entry,/platformFilters = \(ios,\)/);
  const swift=files(phases.find(p=>p.includes('PBXSourcesBuildPhase')));
  assert.match(swift.find(({file})=>file.includes('/MacBridge.swift;')).entry,/platformFilters = \(maccatalyst,\)/);
  assert.match(read('ios/Kritado/MacBridge.swift'),/Contents\/Helpers\/KritadoBridge\.app\/Contents\/MacOS\/kritado/);
  for(const config of configs(helper)){
    assert.match(config,/SDKROOT = macosx;/);
    assert.match(config,/EXECUTABLE_NAME = kritado;/);
    assert.match(config,/CODE_SIGN_ENTITLEMENTS = \.\.\/mac\/KritadoMac.entitlements;/);
    assert.match(config,/ENABLE_HARDENED_RUNTIME = YES;/);
  }
  const payload=files(list(helper,'buildPhases').find(p=>p.includes('dstSubfolderSpec = 6;')));
  assert.ok(payload.some(({file})=>file.includes('path = kritado;')));
  assert.match(payload.find(({file})=>file.includes('libKritadoMac.dylib;')).entry,/CodeSignOnCopy/);
});

test('Mac peers agree on the shortest group socket name and its UTF-8 path budget',()=>{
  // Check the two build targets agree. Signed sandbox access still needs a Mac.
  const socket=source=>[source.match(/let group = "([^"]+)"/)[1],
    source.match(/directory\.appendingPathComponent\("([^"]+)"\)/)[1]];
  const [group,name]=socket(read('ios/Kritado/MacBridge.swift'));
  assert.deepEqual(socket(read('mac/KritadoMac.swift')),[group,name]);
  assert.equal(Buffer.byteLength(name),1);
  const size=user=>Buffer.byteLength('/Users/'+user+'/Library/Group Containers/'+group+'/'+name)+1;
  assert.equal(size('a'.repeat(23)),104);
  assert.equal(size('é'.repeat(11)+'a'),104);
  assert.equal(size('é'.repeat(12)),105);
});

test('Mac helper shares only the bridge groups and its JIT entitlement stays out of the host',()=>{
  const host=read('ios/Kritado/Mac.entitlements'), helper=read('mac/KritadoMac.entitlements');
  const shared=['group.com.ashwinraghavendra.kritado.assistant','$(AppIdentifierPrefix)com.ashwinraghavendra.kritado.assistant'];
  assert.deepEqual([...helper.matchAll(/<string>([^<]+)<\/string>/g)].map(([,v])=>v).sort(),[...shared].sort());
  for(const group of shared)assert.ok(host.includes('<string>'+group+'</string>'));
  assert.doesNotMatch(helper,/icloud|security\.inherit|network\.|disable-library-validation|allow-unsigned-executable-memory/i);
  assert.match(helper,/com\.apple\.security\.cs\.allow-jit/);
  assert.match(host,/com\.apple\.security\.app-sandbox/);
  assert.doesNotMatch(host,/allow-jit|network\.server/);
  const own=host.indexOf('$(AppIdentifierPrefix)$(PRODUCT_BUNDLE_IDENTIFIER)');
  assert.ok(own>=0&&own<host.indexOf(shared[1]));
  for(const file of ['Kritado/Kritado.entitlements','Kritado/ShareGroup.entitlements','CaptureWidgets/WidgetGroup.entitlements']){
    assert.doesNotMatch(read('ios/'+file),/kritado\.assistant|allow-jit/);
  }
});
