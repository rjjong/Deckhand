import { test, expect } from '@playwright/test';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { revealDeckCardActions } from './helpers/deck-card.mjs';
test.beforeEach(async ({ page, baseURL }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/assets/scanner/')) return r.abort();
    if (u.pathname.startsWith('/api/'))
      return r.fulfill({ json: { data: [], items: [], has_more: false } });
    return u.origin === baseURL ? r.continue() : r.abort();
  });
  await page.goto('/');
  await page.waitForFunction(() => state.homeLoaded);
  await page.evaluate(() => {
    const c = {
      id: 'test-mage',
      name: 'Test Mage',
      type_line: 'Creature',
      oracle_text: 'Draw a card.',
      colors: ['U'],
      color_identity: ['U'],
      legalities: { modern: 'legal', commander: 'legal' },
      set: 'tst',
      collector_number: '1',
      image_uris: { normal: '/icon-192.png' },
    };
    window.featureDeck = {
      id: 'feature-deck',
      name: 'Feature deck',
      format: 'modern',
      cards: [c],
      maybeboard: [],
      folderId: 'original-folder',
    };
    window.featureCompanion = {
      ...c,
      id: 'companion-fixture',
      name: 'Test Companion',
      type_line: 'Legendary Creature — Cat Nightmare',
      keywords: ['Companion'],
      oracle_text:
        'Companion — Each permanent card in your starting deck has mana value 2 or less.',
    };
    state.decksIndex = [featureDeck];
    state.collection.items = [{ name: c.name, qty: 1, cond: 'NM', set: 'tst', cn: '1' }];
    state.folderNav = null;
    switchPage('decks');
  });
});
async function chooseFavoriteAction(page, tile, name) {
  await tile.scrollIntoViewIfNeeded();
  await tile.dispatchEvent('pointerdown', { pointerType: 'touch' });
  const menu = page.locator('#tileMenuPop');
  await expect(menu).toBeVisible();
  await tile.dispatchEvent('pointerup');
  await menu.getByRole('button', { name: new RegExp(name) }).click();
}

async function chooseCompanionAction(page, name) {
  await page.locator('#dockAddCards').click();
  await page
    .getByRole('dialog', { name: 'Add options' })
    .getByRole('button', { name, exact: true })
    .click();
}

test('Favorites are links to original decks and unfavoriting removes only the link', async ({
  page,
}) => {
  await chooseFavoriteAction(page, page.locator('[data-id="feature-deck"]'), 'Add to favorites');
  const favorites = page.locator('[data-deckformat="favorites"]');
  await expect(favorites.locator('[data-id="feature-deck"]')).toHaveCSS('border-top-width', '3px');
  await expect(page.locator('[data-fav], .bkt-mini, [data-decksalt]')).toHaveCount(0);
  await expect(favorites.getByRole('img', { name: 'Deck needs attention' })).toBeVisible();
  await expect(page.locator('[data-deckformat="modern"] [data-id="feature-deck"]')).toHaveCount(1);
  expect(
    await page.evaluate(() => ({ count: state.decksIndex.length, folder: featureDeck.folderId })),
  ).toEqual({ count: 1, folder: 'original-folder' });
  await favorites.locator('[data-id="feature-deck"]').click({ position: { x: 20, y: 70 } });
  await expect(page.locator('.deck-workspace')).toBeVisible();
  expect(await page.evaluate(() => getDeck(state.activeDeckId) === featureDeck)).toBe(true);
  await page.evaluate(() => {
    featureDeck.name = 'Renamed original';
    persistDeck(featureDeck);
    switchPage('decks');
  });
  await expect(page.locator('[data-id="feature-deck"] .nm')).toHaveText([
    'Renamed original',
    'Renamed original',
  ]);
  await chooseFavoriteAction(
    page,
    favorites.locator('[data-id="feature-deck"]'),
    'Remove from favorites',
  );
  await expect(favorites).toHaveCount(0);
  await expect(page.locator('[data-id="feature-deck"]')).toHaveCount(1);
  expect(await page.evaluate(() => featureDeck.cards.length)).toBe(1);
});
test('Add companion searches actual companions, stores a sideboard copy and preserves it in saved decks', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    state.activeDeckId = featureDeck.id;
    state.builderTab = 'list';
    switchPage('decklist');
    searchAndVerifyLegal = async (query) => {
      window.companionQuery = query;
      return { results: [featureCompanion] };
    };
  });
  await chooseCompanionAction(page, 'Add companion');
  await page.locator('#appointInput').fill('Test');
  await page.locator('.appoint-row').click();
  await expect(page.locator('#appointOverlay')).toHaveCount(0);
  await expect(page.locator('.deck-companion-group img')).toHaveAttribute('alt', 'Test Companion');
  await expect(page.locator('#deckCommandAdd')).toHaveCount(0);
  expect(
    await page.evaluate(() => ({
      query: companionQuery,
      main: featureDeck.cards.length,
      side: featureDeck.sideboard.length,
      companion: slimDeckForSave(featureDeck).companion,
      playing: computePlaying().some((c) => c.name === featureCompanion.name),
    })),
  ).toEqual({
    query: 'keyword:companion Test',
    main: 1,
    side: 1,
    companion: 'Test Companion',
    playing: true,
  });
  await page.evaluate(() => {
    featureDeck.format = 'commander';
    featureDeck.admiral = {
      ...featureDeck.cards[0],
      name: 'Test Commander',
      type_line: 'Legendary Creature — Wizard',
      keywords: ['Partner'],
    };
    featureDeck.partner = { ...featureDeck.admiral, name: 'Test Partner' };
    const [companion] = featureDeck.sideboard.splice(0, 1);
    featureDeck.maybeboard.push(companion, { ...companion });
    setDlView('stack');
    render();
  });
  const slots = page.locator('#deckCommandZone .leader-row');
  const companion = slots.getByRole('group', { name: 'Companion', exact: true });
  await expect(companion.locator('img')).toHaveAttribute('alt', 'Test Companion');
  await expect(companion.locator('img')).toBeVisible();
  const cards = await slots.locator('.vg-card').evaluateAll((nodes) =>
    nodes.map((card) => ({
      slot: card.dataset.loc,
      ...card.getBoundingClientRect().toJSON(),
    })),
  );
  expect(cards.map(({ slot }) => slot)).toEqual(['admiral', 'partner', 'maybe']);
  for (let i = 1; i < cards.length; i++) {
    const previous = cards[i - 1];
    expect(cards[i].left >= previous.right || cards[i].top >= previous.bottom).toBe(true);
  }
  await expect(page.locator('#decklistBox .deck-companion-group')).toHaveCount(0);
  await companion.locator('img').click();
  await expect(page.locator('#cardSheetOverlay .sheet-title')).toHaveText('Test Companion');
  await revealDeckCardActions(page);
  await expect(page.locator('#csChangePrinting')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#deckCardMenu')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        playingDeckCards(featureDeck).filter((c) => c.name === featureCompanion.name).length === 2,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    setDlView('grid');
    refreshDecklistBox(featureDeck);
  });
  const reference = await page.locator('#decklistBox .visual-grid .vg-card').first().boundingBox();
  for (const mode of ['grid', 'stack', 'text']) {
    await page.evaluate((mode) => {
      setDlView(mode);
      refreshDecklistBox(featureDeck);
    }, mode);
    await expect(slots).toHaveClass(/visual-grid/);
    for (const card of await slots.locator('.vg-card').all()) {
      const { width, height } = await card.boundingBox();
      expect(width).toBeCloseTo(reference.width, 0);
      expect(height).toBeCloseTo(reference.height, 0);
    }
  }
  await chooseCompanionAction(page, 'Remove companion');
  await expect(page.locator('.deck-companion-group')).toHaveCount(0);
  expect(await page.evaluate(() => featureDeck.maybeboard.length)).toBe(2);
});

test('selected companion restrictions update inline when the starting deck changes', async ({
  page,
}) => {
  await page.evaluate(() => {
    featureDeck.maybeboard = [{ ...featureCompanion, name: 'Kaheera, the Orphanguard' }];
    featureDeck.companion = 'Kaheera, the Orphanguard';
    state.activeDeckId = featureDeck.id;
    switchPage('decklist');
  });
  await page.locator('#menuBtn').click();
  await expect(page.locator('#deckIssueText')).toContainText(
    'Kaheera, the Orphanguard: every creature must be a Cat',
  );
  await expect(page.locator('#deckIssueText')).toContainText('Test Mage');
  await page.evaluate(() => {
    featureDeck.cards[0].type_line = 'Creature — Cat';
    refreshLegality(featureDeck);
  });
  await expect(page.locator('#deckIssueText')).not.toContainText('Kaheera, the Orphanguard:');
  await page.evaluate(() => {
    featureDeck.companion = null;
    featureDeck.cards[0].type_line = 'Creature — Elf';
    refreshLegality(featureDeck);
  });
  await expect(page.locator('#deckIssueText')).not.toContainText('Kaheera, the Orphanguard:');
});

for (const { reason, expected } of [
  { reason: 'banned', expected: 'is not legal in Commander' },
  { reason: 'color', expected: "is outside your Commanders' color identity" },
  { reason: 'commander', expected: 'A commander cannot also be the companion' },
]) {
  test(`illegal companion (${reason}) remains selectable and reports the issue in deck validity`, async ({
    page,
  }) => {
    await page.evaluate((reason) => {
      featureDeck.format = 'commander';
      featureDeck.admiral = {
        ...featureDeck.cards[0],
        name: 'Test Commander',
        type_line: 'Legendary Creature — Cat',
        cmc: 2,
        mana_cost: '{1}{U}',
        color_identity: ['U'],
      };
      featureCompanion = {
        ...featureCompanion,
        name: 'Kaheera, the Orphanguard',
        cmc: 3,
        mana_cost: '{1}{G/W}{G/W}',
        color_identity: reason === 'color' ? ['G', 'W'] : ['U'],
        legalities: { commander: reason === 'banned' ? 'banned' : 'legal' },
      };
      if (reason === 'commander') featureDeck.admiral = { ...featureCompanion };
      state.activeDeckId = featureDeck.id;
      state.builderTab = 'list';
      switchPage('decklist');
      searchAndVerifyLegal = async (query, order, limit, opts) => {
        window.companionSearchFormat = opts.format;
        return { results: [featureCompanion] };
      };
    }, reason);
    await chooseCompanionAction(page, 'Add companion');
    await page.locator('#appointInput').fill('Kaheera');
    await page.locator('.appoint-row').click();
    await expect(page.locator('#appointOverlay')).toHaveCount(0);
    await expect(page.locator('.deck-companion-group img')).toHaveAttribute(
      'alt',
      'Kaheera, the Orphanguard',
    );
    await page.locator('#menuBtn').click();
    await expect(page.locator('#deckIssueText')).toContainText(expected);
    expect(
      await page.evaluate(() => ({
        format: companionSearchFormat,
        companion: slimDeckForSave(featureDeck).companion,
      })),
    ).toEqual({ format: 'any', companion: 'Kaheera, the Orphanguard' });
    await page.locator('#deckActionsClose').click();
    await page.evaluate(() => render());
    await page.locator('#menuBtn').click();
    await expect(page.locator('#deckIssueText')).toContainText(expected);
  });
}
