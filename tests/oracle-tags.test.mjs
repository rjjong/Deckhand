import test from 'node:test';
import assert from 'node:assert/strict';
import { compileOracleTags } from '../scripts/oracle-tags.mjs';

test('Oracle tag catalog includes inherited roles and deduplicates assignments', () => {
  const parent = { id: 'a', type: 'oracle', slug: 'ramp', parent_ids: ['b'] };
  const child = {
    id: 'b',
    type: 'oracle',
    slug: 'land-ramp',
    parent_ids: ['a'],
    taggings: [{ oracle_id: '1' }, { oracle_id: '1' }, { oracle_id: '2' }],
  };
  const { rows, dict } = compileOracleTags([
    parent,
    child,
    { ...child, type: 'art', id: 'c', slug: 'sun' },
  ]);
  assert.deepEqual(
    rows,
    ['1', '2'].map((o) => ({ o, g: ['land-ramp', 'ramp'] })),
  );
  assert.equal(dict.length, 2);
});
