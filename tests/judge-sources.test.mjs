import test from 'node:test';
import assert from 'node:assert/strict';
import { indexRules, enrich } from '../server/services/judge-sources.mjs';
const rank = indexRules(
  ['608.2b', '702.2c', '702.19b', '903.8', '605.3b', '704.5f'].map((ruleNumber) => ({
    ruleNumber,
    ruleText: 'Authoritative text for the rule ' + ruleNumber,
  })),
);
test('prioritize interactions, explicit references and server rule text', () => {
  const pick = (q) => rank(q, [], [{ n: '903.8', t: 'incorrect' }]);
  assert.equal(pick('If I sacrifice the only target in response?')[0].n, '608.2b');
  assert.deepEqual(
    pick('Trample plus deathtouch?')
      .slice(0, 2)
      .map((r) => r.n),
    ['702.2c', '702.19b'],
  );
  assert.equal(pick('What about 704.5f and trample?')[0].n, '704.5f');
  assert.match(pick('commander tax')[0].t, /Authoritative/);
});
test('Android attachments get official rulings and unknown cards retain fallback text', () => {
  const c = {
    q: 'Can I respond to a mana ability?',
    cards: [{ name: 'LOTUS PETAL' }, { name: 'Unknown', oracle: 'fallback' }],
    rules: [],
  };
  enrich(
    c,
    new Map([
      [
        'lotus petal',
        { oracle: 'Sacrifice', type: 'Artifact', rulings: ['Other', 'Mana ability'] },
      ],
    ]),
    rank,
  );
  assert.equal(c.cards[0].rulings[0], 'Mana ability');
  assert.equal(c.cards[1].oracle, 'fallback');
  assert.equal(c.rules[0].n, '605.3b');
});

import { clean, userMessage } from '../server/services/judge.mjs';
test('interaction guidance requires matching rules and keeps the prompt within budget', () => {
  const c = clean({
    q: 'My attacker has trample and deathtouch.',
    rules: rank('trample deathtouch', [], []),
  });
  const full = userMessage(c);
  assert.match(full, /Assignment:/);
  assert.doesNotMatch(userMessage(c, full.length - 1), /Assignment:/);
  assert.doesNotMatch(userMessage({ ...c, rules: [] }), /Assignment:/);
  assert.doesNotMatch(userMessage({ ...c, q: 'Any player?' }), /Assignment:/);
});

import { validateRuling } from '../server/services/judge.mjs';
test('semantic matches include examples and follow one cross-reference', () => {
  const find = indexRules([
    {
      ruleNumber: '100.1',
      ruleText: 'This action changes zones. See rule 200.2 for the exception.',
      examples: ['When a player transmutes a permanent'],
    },
    { ruleNumber: '200.2', ruleText: 'The exception involves a special cost which is paid once.' },
    { ruleNumber: '200.3', ruleText: 'This unrelated clause is about playing lands.' },
  ]);
  assert.deepEqual(
    find('Can I transmute?', [], []).map((r) => r.n),
    ['100.1', '200.2'],
  );
});
test('prior questions are bounded, missing citations and conflicting polarity lower confidence', () => {
  const c = clean({ q: 'What if it has hexproof?', previous: ['out', 'one', 'two'] });
  assert.deepEqual(c.previous, ['one', 'two']);
  assert.match(userMessage(c), /one\ntwo/);
  for (const reasoning of ['Yes, this happens.', 'Rule 999.1 applies.', 'Insufficient evidence.']) {
    const out = { reasoning, answer: 'No.', cites: ['608.2b'], confident: true };
    validateRuling(out, ['608.2b'], true);
    assert.equal(out.confident, false);
  }
});
