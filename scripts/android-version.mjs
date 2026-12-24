import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { pathToFileURL } from 'node:url';

export function nextAndroid(state, release, date) {
  const {series, history, code} = state;
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(series)) throw Error('Android series must be Major.Minor');
  const [major, minor] = series.split('.').map(Number);
  const [a, b, build] = history[0].version.split('.').map(Number);
  if (major < a || (major === a && minor < b)) throw Error('Android series cannot go backwards');
  // The checked-in first stable release already has its code and summary.
  if (!state.published && history[0].version === series+'.0') {
    return {...state, published:true, history:[{...history[0],date},...history.slice(1)]};
  }
  const version = series+'.'+(major === a && minor === b ? build+1 : 0);
  const notes = release.android ?? release.en;
  if (!Array.isArray(notes) || !notes.length || notes.some(s=>typeof s!=='string' || !s.trim()))
    throw Error('Missing Android release notes');
  return {series, code:code+1, published:true, history:[{version,date,notes},...history]};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv[2] !== '--package') throw Error('Use scripts/server/deploy.py');
  const file='android/version.json';
  const original=readFileSync(file,'utf8');
  const source=readFileSync('src/features/releases.js','utf8');
  const [release]=runInNewContext(source.match(/const CHANGELOG_HISTORY = (\[[\s\S]*?\n\]);/)[1]);
  const next=nextAndroid(JSON.parse(original),release,new Date().toISOString().slice(0,10));
  const save=text=>{writeFileSync(file+'.tmp',text); renameSync(file+'.tmp',file);};
  save(JSON.stringify(next,null,2)+'\n');
  try {
    execFileSync('android/package-preview.sh',[],{stdio:'inherit'});
    const apk=JSON.parse(readFileSync('assets/android/release.json','utf8'));
    if (apk.version!==next.history[0].version || apk.code!==next.code) throw Error('Unexpected Android APK version');
  } catch(error) {
    save(original);
    throw error;
  }
}
