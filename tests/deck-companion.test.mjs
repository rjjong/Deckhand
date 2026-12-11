import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const context = vm.createContext({
  frontFace: (c) => c.card_faces?.[0] || c,
  state: {},
  document: { addEventListener() {} },
  deckLeaders: (d) => [d.admiral, d.partner].filter(Boolean),
  deckFormat: (d) => d.format,
  fmtLabelOf: (f) => f,
  fmtVerdict: (c) => c.verdict || 'legal',
  colorIdentityOkDeck: (c) => c.colorOk !== false,
  queueFmtLegality: () => {},
  deckSpec: (d) => (d.format === 'commander' ? { min: 100, max: 100 } : { min: 60, max: Infinity }),
});
vm.runInContext(await readFile(new URL('../src/core/formats.js', import.meta.url), 'utf8'), context);
vm.runInContext(await readFile(new URL('../src/core/legality.js', import.meta.url), 'utf8'), context);
context.fmtVerdict = (c) => c.verdict || 'legal';
context.colorIdentityOkDeck = (c) => c.colorOk !== false;
context.deckLeaders = (d) => [d.admiral, d.partner].filter(Boolean);
vm.runInContext(
  await readFile(new URL('../src/pages/decklist/companion.js', import.meta.url), 'utf8'),
  context,
);
const card = (name, cmc = 2, type_line = 'Creature — Cat', extra = {}) => ({
  name,
  cmc,
  type_line,
  mana_cost: '{1}{W}',
  oracle_text: '',
  ...extra,
});
const issues = (name, cards = [], extra = {}) => {
  const companion = card(name, 3, 'Legendary Creature', { keywords: ['Companion'] });
  return context.checkCompanionLegality({
    format: 'modern',
    cards,
    companion: name,
    maybeboard: [companion],
    ...extra,
  });
};
const bad = (name, cards, extra) =>
  assert.ok(
    issues(name, cards, extra).some((i) => i.level === 'error'),
    name,
  );
const good = (name, cards, extra) => assert.equal(issues(name, cards, extra).length, 0, name);
test('all ten companion deckbuilding restrictions are checked against the starting deck', () => {
  bad('Gyruda, Doom of Depths', [card('Odd', 3)]);
  good('Gyruda, Doom of Depths', [card('Even'), card('Forest', 0, 'Basic Land — Forest')]);
  bad('Obosh, the Preypiercer', [card('Even')]);
  good('Obosh, the Preypiercer', [card('Odd', 3), card('Forest', 0, 'Basic Land — Forest')]);
  bad('Keruga, the Macrosage', [card('Cheap')]);
  good('Keruga, the Macrosage', [card('Big', 3)]);
  bad('Lurrus of the Dream-Den', [card('Big', 3)]);
  good('Lurrus of the Dream-Den', [card('Cheap'), card('Big spell', 8, 'Sorcery')]);
  bad('Jegantha, the Wellspring', [card('Double', 2, 'Creature', { mana_cost: '{U}{U}' })]);
  good('Jegantha, the Wellspring', [card('Hybrid', 2, 'Creature', { mana_cost: '{U}{U/R}' })]);
  bad('Kaheera, the Orphanguard', [card('Elf', 2, 'Creature — Elf')]);
  good('Kaheera, the Orphanguard', [
    card('Changeling', 2, 'Creature — Shapeshifter', { oracle_text: 'Changeling' }),
    card('Cat'),
  ]);
  bad('Lutri, the Spellchaser', [card('Same'), card('Same')]);
  good('Lutri, the Spellchaser', [
    card('Forest', 0, 'Basic Land — Forest'),
    card('Forest', 0, 'Basic Land — Forest'),
  ]);
  bad('Umori, the Collector', [card('A'), card('B', 2, 'Sorcery')]);
  good('Umori, the Collector', [card('A', 2, 'Artifact Creature — Cat'), card('B', 2, 'Artifact')]);
  bad('Yorion, Sky Nomad', Array(79).fill(card('A')));
  good('Yorion, Sky Nomad', Array(80).fill(card('A')));
  bad('Zirda, the Dawnwaker', [card('Vanilla')]);
  good('Zirda, the Dawnwaker', [
    card('Forest', 0, 'Basic Land — Forest'),
    card('Equipment', 2, 'Artifact — Equipment', { oracle_text: 'Equip {2}' }),
    card('Cycler', 2, 'Creature — Cat', { oracle_text: 'Cycling {2}' }),
  ]);
});
test('commanders count toward restrictions while sideboard cards and the companion do not', () => {
  bad('Gyruda, Doom of Depths', [card('Even')], {
    format: 'commander',
    admiral: card('Odd commander', 3),
  });
  bad('Yorion, Sky Nomad', Array(120).fill(card('A')), { format: 'commander' });
  const companion = card('Gyruda, Doom of Depths', 6, 'Creature', { keywords: ['Companion'] });
  good(companion.name, [card('Even')], { maybeboard: [companion, card('Sideboard odd', 3)] });
  assert.equal(
    context.checkCompanionLegality({ format: 'modern', cards: [companion, card('Odd', 3)] }).length,
    0,
  );
});
test('companion legality detects missing cards, bans, color identity and unsupported rules', () => {
  bad('Lurrus of the Dream-Den', [], { maybeboard: [] });
  const banned = card('Gyruda, Doom of Depths', 6, 'Creature', {
    keywords: ['Companion'],
    verdict: 'banned',
  });
  bad(banned.name, [], { format: 'commander', maybeboard: [banned] });
  bad(banned.name, [], {
    format: 'commander',
    admiral: card('Leader'),
    maybeboard: [{ ...banned, verdict: 'legal', colorOk: false }],
  });
  assert.equal(issues('Future companion')[0].level, 'warn');
});
test('front-face characteristics, split costs and activated abilities avoid common false positives', () => {
  good('Lurrus of the Dream-Den', [
    card('Front // Back', 2, 'Creature // Creature', {
      layout: 'modal_dfc',
      card_faces: [card('Front', 2), card('Back', 8)],
    }),
  ]);
  bad('Jegantha, the Wellspring', [
    card('Split', 4, 'Instant // Instant', {
      layout: 'split',
      card_faces: [{ mana_cost: '{1}{U}' }, { mana_cost: '{1}{R}' }],
    }),
  ]);
  bad('Zirda, the Dawnwaker', [
    card('Grant', 2, 'Enchantment', { oracle_text: 'Creatures you control have "{T}: Add {G}."' }),
  ]);
  good('Zirda, the Dawnwaker', [
    card('Mana rock', 2, 'Artifact', { oracle_text: '{T}: Add {C}.' }),
  ]);
  assert.equal(issues('Lurrus of the Dream-Den', [{ name: 'Incomplete' }])[0].level, 'warn');
});
