import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInspiration,
  inspirationUrl,
  readInspiration,
} from '../server/services/inspiration.mjs';

function fixture(page) {
  const child = ['$', null, null, { page }];
  const data =
    '4f:' + JSON.stringify(page.decks ? ['$', null, null, { children: child }] : child) + '\n';
  return [data.slice(0, 20), data.slice(20)]
    .map((chunk) => '<script>self.__next_f.push([1,' + JSON.stringify(chunk) + '])</script>')
    .join('');
}

test('Commander filters combine bracket, theme, budget and deck contents', () => {
  const url = inspirationUrl(
    new URLSearchParams({
      leader: 'atraxa-praetors-voice',
      bracket: '3',
      theme: 'infect',
      budget: 'budget',
      in: 'Sol Ring',
      out: 'Mana Vault',
      tab: 'decks',
    }),
  );
  assert.equal(url.pathname, '/commanders/atraxa-praetors-voice/bracket-3/infect/budget/decks');
  assert.equal(url.searchParams.get('f'), 'in=Sol Ring;out=Mana Vault');
  for (const query of ['', 'leader=../bad', 'leader=a&bracket=9', 'leader=a&in=x;y'])
    assert.equal(inspirationUrl(new URLSearchParams(query)), null);
  const route = {
    advancedFilters: [
      { slug: 'withCard', card: 'Sol Ring' },
      { slug: 'withoutCard', card: 'Mana Vault' },
    ],
  };
  const html = fixture({ route, decks: [{ urlhash: 'sample', tags: ['Infect'] }] });
  assert.equal(readInspiration(html, url).decks[0].urlhash, 'sample');
  assert.throws(() => readInspiration(fixture({ route: {}, decks: [] }), url), /Unfiltered/);
});

test('Filtered galleries retain section order and concurrent requests share the fetch', async () => {
  let count = 0;
  const query = createInspiration(async () => {
    count++;
    return new Response(
      fixture({
        route: {},
        gallery: {
          categories: [
            { slug: 'new', label: 'New Cards' },
            { slug: 'top', label: 'Top Cards' },
          ],
          recs: [
            { category: 'top', name: 'Sol Ring' },
            { category: 'new', name: 'Arcane Signet' },
          ],
        },
      }),
    );
  });
  const params = new URLSearchParams({ leader: 'atraxa-praetors-voice' });
  const [a, b] = await Promise.all([query(params), query(params)]);
  assert.equal(count, 1);
  assert.deepEqual(a, b);
  assert.deepEqual(a.sections, [
    { header: 'New Cards', names: ['Arcane Signet'] },
    { header: 'Top Cards', names: ['Sol Ring'] },
  ]);
});

test('EDHREC deck previews keep partners, companion and card quantities in a shared snapshot', () => {
  const url = inspirationUrl(new URLSearchParams({ deck: 'deck_12-3' }));
  assert.equal(url.href, 'https://edhrec.com/deckpreview/deck_12-3');
  assert.equal(inspirationUrl(new URLSearchParams({ deck: '../bad' })), null);
  const recs = [
    { name: 'First', role: 'commander', count: 1 },
    { name: 'Second', category: 'type-commander', count: 1 },
    { name: 'Island', count: 3 },
    { name: 'Sol Ring', count: 1 },
    { name: 'Companion', role: 'companion', count: 1 },
  ];
  const render = () => fixture({ route: { deckpreviewSlug: 'deck_12-3' }, decklist: { recs } });
  assert.deepEqual(readInspiration(render(), url), {
    n: 'First & Second',
    by: 'EDHREC',
    f: 'commander',
    a: 'First',
    a2: 'Second',
    c: ['Island', 'Island', 'Island', 'Sol Ring'],
    cp: 'Companion',
    m: ['Companion'],
    s: [],
  });
  recs[2].count = -1;
  assert.throws(() => readInspiration(render(), url), /Invalid deck/);
});
