import { test, expect } from '@playwright/test';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
const hybrid = {
  id: 'fixture-hybrid',
  name: 'Hybrid Adept',
  set: 'tst',
  type_line: 'Creature — Wizard',
  mana_cost: '{R/W}',
  cmc: 1,
  color_identity: ['R', 'W'],
  oracle_text: '',
  layout: 'normal',
  border_color: 'black',
  released_at: '2020-01-01',
  legalities: { commander: 'legal' },
  pin: true,
  image_uris: { normal: '/icon-192.png' },
};
test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/assets/scanner/')) return r.abort();
    if (u.pathname.startsWith('/api/'))
      return r.fulfill({ json: { items: [], data: [], has_more: false } });
    return u.origin === 'http://127.0.0.1:3100' ? r.continue() : r.abort();
  });
  await page.goto('/');
  await page.waitForFunction(() => state.homeLoaded);
  await page.evaluate(async (c) => {
    window.hybridCard = c;
    const deck = {
      id: 'hybrid-deck',
      name: 'Hybrid deck',
      format: 'commander',
      admiral: {
        ...c,
        id: 'leader',
        name: 'Red Captain',
        mana_cost: '{R}',
        type_line: 'Legendary Creature — Wizard',
        color_identity: ['R'],
      },
      cards: [c],
      maybeboard: [],
    };
    state.decksIndex = [deck];
    state.activeDeckId = deck.id;
    await persistDeck(deck);
    state.builderTab = 'list';
    switchPage('decklist');
  }, hybrid);
});
async function settings(page) {
  await page.locator('#menuBtn').click();
  await page.locator('#mDeckSettings').click();
}

test('hybrid setting is optional, survives reload and updates deck validity without changing cards', async ({
  page,
}) => {
  await page.locator('#menuBtn').click();
  await expect(page.locator('#deckIssueText')).toContainText(
    "Hybrid Adept is outside your Commanders' color identity",
  );
  await page.locator('#deckActionsClose').click();
  if (page.viewportSize().width < 600) await page.setViewportSize({ width: 320, height: 640 });
  await settings(page);
  const checkbox = page.locator('#allowCommanderHybridColors');
  await expect(checkbox).not.toBeChecked();
  await checkbox.check();
  expect(await page.evaluate(() => getDeck('hybrid-deck').houseRules.allowCommanderHybridColors)).toBe(true);
  expect(
    await page.locator('#deckSettingsBody').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  const box = await checkbox.boundingBox();
  expect(box.width).toBeLessThanOrEqual(24);
  await page.evaluate(() => waitForDeckStorage('hybrid-deck'));
  await page.reload();
  await page.waitForFunction(() => state.homeLoaded);
  await page.evaluate(() => openDeck('hybrid-deck'));
  await settings(page);
  await expect(checkbox).toBeChecked();
  await page.locator('#deckSettingsClose').click();
  await expect(page.locator('#deckIssueText')).not.toContainText(
    "Hybrid Adept is outside your Commanders' color identity",
  );
  expect(await page.evaluate(() => getDeck('hybrid-deck').cards.map((c) => c.name))).toEqual([
    'Hybrid Adept',
  ]);
  await page.locator('#deckActionsClose').click();
  await settings(page);
  await checkbox.uncheck();
  await page.locator('#deckSettingsClose').click();
  await expect(page.locator('#deckIssueText')).toContainText(
    "Hybrid Adept is outside your Commanders' color identity",
  );
  expect(await page.evaluate(() => getDeck('hybrid-deck').cards.length)).toBe(1);
});

test('pinned search and card addition use the same hybrid rule and reject ordinary off-color costs', async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const deck = getDeck('hybrid-deck');
    const candidate = { ...hybridCard, id: 'candidate', name: 'New Hybrid Adept' };
    const ordinary = {
      ...hybridCard,
      id: 'ordinary',
      name: 'Ordinary Multicolor',
      mana_cost: '{R}{W}',
    };
    state.searchShowOffColor = false;
    state.searchResults = [candidate, ordinary];
    const before = searchVisiblePool(deck).map((c) => c.name);
    deck.houseRules = { allowCommanderHybridColors: true };
    const after = searchVisiblePool(deck).map((c) => c.name);
    const additions = [
      addCardToDeckValidated(deck, candidate),
      addCardToDeckValidated(deck, ordinary),
    ];
    refreshLegality(deck);
    return { before, after, additions, cards: deck.cards.map((c) => c.name) };
  });
  expect(result).toEqual({
    before: [],
    after: ['New Hybrid Adept'],
    additions: [true, false],
    cards: ['Hybrid Adept', 'New Hybrid Adept'],
  });
  await page.locator('#menuBtn').click();
  await expect(page.locator('#deckIssueText')).not.toContainText('outside your Commanders');
});

test('companions follow the preference while retaining companion deckbuilding requirements', async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const deck = getDeck('hybrid-deck');
    deck.admiral = {
      ...deck.admiral,
      mana_cost: '{G}',
      color_identity: ['G'],
      type_line: 'Legendary Creature — Cat',
    };
    deck.cards = [
      {
        ...hybridCard,
        name: 'Green Cat',
        mana_cost: '{G}',
        color_identity: ['G'],
        type_line: 'Creature — Cat',
      },
    ];
    const companion = {
      ...hybridCard,
      name: 'Kaheera, the Orphanguard',
      mana_cost: '{1}{G/W}{G/W}',
      color_identity: ['G', 'W'],
      type_line: 'Legendary Creature — Cat Beast',
      keywords: ['Companion'],
    };
    deck.maybeboard = [companion];
    deck.companion = companion.name;
    const before = checkCompanionLegality(deck).map((i) => i.text);
    deck.houseRules = { allowCommanderHybridColors: true };
    const after = checkCompanionLegality(deck).map((i) => i.text);
    deck.cards[0].type_line = 'Creature — Elf';
    const badCreature = checkCompanionLegality(deck).map((i) => i.text);
    return { before, after, badCreature };
  });
  expect(result.before.some((text) => text.includes('color identity'))).toBe(true);
  expect(result.after).toEqual([]);
  expect(result.badCreature.some((text) => text.includes('every creature must be a Cat'))).toBe(
    true,
  );
});

test('color indicators on either face survive saving and cannot be waived by hybrid mana', async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const deck = getDeck('hybrid-deck');
    deck.houseRules = { allowCommanderHybridColors: true };
    const card = {
      ...hybridCard,
      color_indicator: ['W'],
      card_faces: [
        { name: 'Front', type_line: 'Creature — Wizard', mana_cost: '{R/W}', oracle_text: '' },
        { name: 'Back', type_line: 'Creature — Wizard', color_indicator: ['W'], oracle_text: '' },
      ],
    };
    const saved = slimCard(card);
    return {
      indicator: saved.color_indicator,
      back: saved.card_faces[1].color_indicator,
      allowed: colorIdentityOkDeck(saved, deck),
    };
  });
  expect(result).toEqual({ indicator: ['W'], back: ['W'], allowed: false });
});

test('Far Out is searchable and importable only into a deck with the format exception enabled', async ({
  page,
}) => {
  const farOut = {
    ...hybrid,
    id: 'far-out',
    name: 'Far Out',
    set: 'unf',
    set_type: 'funny',
    type_line: 'Enchantment',
    mana_cost: '{2}{W}',
    color_identity: ['W'],
    legalities: { commander: 'not_legal' },
  };
  await page.route('**/api/scryfall/cards/search?*', (route) => {
    const query = new URL(route.request().url()).searchParams.get('q') || '';
    const found = /name:"Far".*name:"Out"|far out/i.test(query) && !query.includes('legal:commander');
    return route.fulfill({ json: { data: found ? [farOut] : [], has_more: false } });
  });
  await page.evaluate(async () => {
    const deck = getDeck('hybrid-deck');
    deck.admiral.color_identity = ['W'];
    deck.cards = [];
    const second = { ...deck, id: 'other-deck', name: 'Other deck', cards: [] };
    state.decksIndex.push(second);
    await Promise.all([persistDeck(deck), persistDeck(second)]);
    render();
  });
  await settings(page);
  const rule = page.getByRole('checkbox', { name: 'Allow cards outside the format' });
  await expect(rule).not.toBeChecked();
  await rule.check();
  await page.locator('#deckSettingsClose').click();
  await page.locator('#deckActionsClose').click();
  await page.locator('#dockAddCards').click();
  await page.locator('#fabMenu').getByRole('button', { name: 'Search cards', exact: true }).click();
  await page.locator('#searchName').fill('Far Out');
  await page.locator('#searchName').press('Enter');
  await expect(page.locator('#searchResultsBox').getByRole('img', { name: 'Far Out' })).toBeVisible();
  await page.evaluate(() => openDeck('hybrid-deck'));
  await page.locator('#dockAddCards').click();
  await page.locator('#fabMenu').getByRole('button', { name: 'Import cards', exact: true }).click();
  await page.locator('#importText').fill('1 Far Out');
  await page.locator('#applyImportBtn').click();
  await expect.poll(() => page.evaluate(() => getDeck('hybrid-deck').cards[0]?.name)).toBe('Far Out');
  const result = await page.evaluate((card) => {
    const deck = getDeck('hybrid-deck');
    const other = getDeck('other-deck');
    state.cmdrBans = { t: Date.now(), names: ['Test banned card'] };
    const constructed = { format: 'modern', cards: [card] };
    const formatIssues = (target) => checkDeckLegality(target).filter(
      (issue) => issue.text?.includes('Far Out') || issue.cards?.includes('Far Out'),
    );
    return {
      wrongDeck: addCardToDeckValidated(other, card),
      banned: deckBlockReason({ ...card, name: 'Test banned card', legalities: { commander: 'banned' } }, deck),
      token: deckBlockReason({ ...card, name: 'Test token', layout: 'token' }, deck),
      issues: formatIssues(deck),
      strictConstructedIssues: formatIssues(constructed),
      relaxedConstructedIssues: formatIssues({ ...constructed, houseRules: deck.houseRules }),
      snapshot: JSON.parse(syncSnapshot()['deck:hybrid-deck']).houseRules,
      otherSnapshot: JSON.parse(syncSnapshot()['deck:other-deck']).houseRules,
    };
  }, farOut);
  expect(result).toMatchObject({
    wrongDeck: false,
    banned: 'Banned',
    token: 'Not legal in Commander',
    issues: [],
    strictConstructedIssues: [{ level: 'error', label: 'Not legal in Modern', cards: ['Far Out'] }],
    relaxedConstructedIssues: [],
    snapshot: { allowIllegalDeckCards: true },
    otherSnapshot: {},
  });
});

test('existing decks inherit legacy house rules once, while new decks have no exceptions', async ({ page }) => {
  await page.evaluate(() => {
    const legacy = { ...getDeck('hybrid-deck'), id: 'legacy-rules' };
    delete legacy.houseRules;
    localStorage.setItem(LS_PREFIX + 'deck:' + legacy.id, JSON.stringify(legacy));
    localStorage.setItem(LS_PREFIX + 'settings:app', JSON.stringify({
      allowCommanderHybridColors: true,
      allowBannedDeckCards: true,
      enableCommanderSideboards: true,
    }));
  });
  await page.reload();
  await page.waitForFunction(() => state.homeLoaded);
  expect(await page.evaluate(() => getDeck('legacy-rules').houseRules)).toEqual({
    allowCommanderHybridColors: true,
    allowBannedDeckCards: true,
    enableCommanderSideboards: true,
  });
  await page.evaluate(async () => {
    const legacy = getDeck('legacy-rules');
    legacy.houseRules = {};
    await persistDeck(legacy);
    await persistDeck(createNewDeck('New deck', 'commander', null, null, { open: false, persist: false }));
  });
  await page.reload();
  await page.waitForFunction(() => state.homeLoaded);
  expect(await page.evaluate(() => [
    getDeck('legacy-rules').houseRules,
    state.decksIndex.find((deck) => deck.name === 'New deck').houseRules,
  ])).toEqual([{}, {}]);
});
