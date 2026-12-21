import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

// Use an allowlist. Some documentation (settings, privacy, brand policy)
// ships inside the installed applications and needs the complete checks.
export function scope(paths){
  const prose=/^(?:README\.md|CONTRIBUTING\.md|SECURITY\.md|assistant\/README\.md|docs\/(?:[A-Za-z0-9_./-]+\.md|screenshots\/[A-Za-z0-9_./-]+\.png|guide\/examples\/(?:Tasks\.csv|Workshop\.ics)))$/;
  return paths.length&&paths.every(path=>prose.test(path))?'docs':'full';
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const base=process.env.BASE_SHA;
  let mode='full';
  if(process.env.GITHUB_EVENT_NAME==='pull_request'&&/^[0-9a-f]{40}$/.test(base)){
    // The checked-out merge commit includes all commits in the PR. Treat
    // renames as removal + addition so both paths participate in selection.
    const diff=execFileSync('git',['diff','--no-renames','--name-only','-z',base,'HEAD','--'],{encoding:'utf8'});
    mode=scope(diff.split('\0').filter(Boolean));
  }
  console.log('mode='+mode);
}
