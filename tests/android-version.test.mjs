import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextAndroid } from '../scripts/android-version.mjs';

test('Android deployments keep an increasing package code and reset only the build within a new series', () => {
  const start={series:'1.0',code:59,history:[{version:'1.0.0',notes:['First release']}]};
  const next = state=>nextAndroid(state,{android:['App changes'],en:['Web changes']},'2026-12-24');
  const initial=next(start);
  assert.equal(initial.history[0].version,'1.0.0');
  assert.equal(initial.code,59);
  const second=next(initial);
  assert.deepEqual(second.history.map(r=>r.version),['1.0.1','1.0.0']);
  assert.deepEqual(second.history[0].notes,['App changes']);
  assert.equal(second.code,60);
  const minor=next({...second,series:'1.1'});
  assert.equal(minor.history[0].version,'1.1.0');
  assert.equal(minor.code,61);
  const major=next({...minor,series:'2.0'});
  assert.equal(major.history[0].version,'2.0.0');
  assert.equal(major.code,62);
  assert.throws(()=>next({...major,series:'1.1'}));
});
