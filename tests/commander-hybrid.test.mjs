import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../src/core/legality.js', import.meta.url), 'utf8');
function setup(enabled = true) {
  const context = vm.createContext({
    state: { allowCommanderHybridColors: enabled },
    document: { addEventListener() {} },
    deckIsConstructed: (deck) =>
      ['modern', 'standard', 'legacy', 'vintage', 'pauper'].includes(deck.format),
  });
  vm.runInContext(source, context);
  return context;
}
const deck = (colors = ['R'], format = 'commander') => ({
  format,
  admiral: { color_identity: colors },
});
const card = (cost = '{R/W}', identity = ['R', 'W'], extra = {}) => ({
  name: 'Hybrid fixture',
  mana_cost: cost,
  color_identity: identity,
  type_line: 'Creature — Wizard',
  oracle_text: '',
  ...extra,
});

test('hybrid color allowance is opt-in and each symbol can use either commander color', () => {
  const c = setup(false),
    hybrid = card('{R/W}{R/W}{R/W}');
  assert.equal(c.colorIdentityOkDeck(hybrid, deck()), false);
  c.state.allowCommanderHybridColors = true;
  assert.equal(c.colorIdentityOkDeck(hybrid, deck()), true);
  assert.equal(c.colorIdentityOkDeck(hybrid, deck(['W'])), true);
  assert.equal(c.colorIdentityOkDeck(hybrid, deck(['U'])), false);
  assert.equal(c.colorIdentityOkDeck(hybrid, deck([])), false);
});
test('all hybrid symbols and every ordinary colored symbol have to match', () => {
  const c = setup();
  assert.equal(c.colorIdentityOkDeck(card('{G/W}{U/B}', ['G', 'W', 'U', 'B']), deck(['G'])), false);
  assert.equal(
    c.colorIdentityOkDeck(card('{G/W}{U/B}', ['G', 'W', 'U', 'B']), deck(['G', 'B'])),
    true,
  );
  assert.equal(c.colorIdentityOkDeck(card('{R/W}{U}', ['R', 'W', 'U']), deck()), false);
  assert.equal(c.colorIdentityOkDeck(card('{R}{W}'), deck()), false);
  assert.equal(c.colorIdentityOkDeck(card('{R/W/P}'), deck()), true);
  assert.equal(c.colorIdentityOkDeck(card('{W/P}', ['W']), deck()), false);
  assert.equal(c.colorIdentityOkDeck(card('{2/W}', ['W']), deck()), false);
});
test('oracle symbols count while reminder text, including nested reminders, does not', () => {
  const c = setup();
  assert.equal(
    c.colorIdentityOkDeck(card('{1}', ['R', 'W'], { oracle_text: '{R/W}: Draw a card.' }), deck()),
    true,
  );
  assert.equal(
    c.colorIdentityOkDeck(card('{R/W}', ['R', 'W'], { oracle_text: '{W}: Draw a card.' }), deck()),
    false,
  );
  assert.equal(
    c.colorIdentityOkDeck(
      card('{R/W}', ['R', 'W'], {
        oracle_text: 'Example ({W}: Draw a card (then discard).)\nFlying',
      }),
      deck(),
    ),
    true,
  );
});
test('both faces, color indicators and basic land types retain mandatory colors', () => {
  const c = setup();
  const hybrid = card('{R/W}', ['R', 'W']);
  assert.equal(c.colorIdentityOkDeck({ ...hybrid, color_indicator: ['W'] }, deck()), false);
  assert.equal(
    c.colorIdentityOkDeck({ ...hybrid, card_faces: [hybrid, { mana_cost: '{W}' }] }, deck()),
    false,
  );
  assert.equal(
    c.colorIdentityOkDeck({ ...hybrid, card_faces: [hybrid, { color_indicator: ['W'] }] }, deck()),
    false,
  );
  assert.equal(
    c.colorIdentityOkDeck(
      { ...hybrid, card_faces: [hybrid, { type_line: 'Land — Plains' }] },
      deck(),
    ),
    false,
  );
  assert.equal(
    c.colorIdentityOkDeck({ ...hybrid, card_faces: [hybrid, { mana_cost: '{R/W}' }] }, deck()),
    true,
  );
});
test('partner identities combine and the house rule applies only to commander formats', () => {
  const c = setup();
  const pair = { ...deck(['R']), partner: { color_identity: ['B'] } };
  assert.equal(c.colorIdentityOkDeck(card('{R/W}{U/B}', ['R', 'W', 'U', 'B']), pair), true);
  for (const format of ['commander', 'duel', 'predh', 'paupercommander'])
    assert.equal(c.colorIdentityOkDeck(card(), deck(['R'], format)), true);
  assert.equal(c.colorIdentityOkDeck(card(), deck(['R'], 'modern')), false);
});
test('unknown identity colors cannot be excused by an unrelated hybrid symbol', () => {
  const c = setup();
  assert.equal(c.colorIdentityOkDeck(card('{R/W}', ['R', 'W', 'G']), deck()), false);
  assert.equal(c.colorIdentityOkDeck(card('', ['R', 'W']), deck()), false);
  assert.equal(c.colorIdentityOkDeck(card('{R}', ['R']), deck()), true);
});
