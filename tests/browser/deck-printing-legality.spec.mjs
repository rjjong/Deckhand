import { test, expect } from '@playwright/test';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

const card = {
  id: '7286819f-6c57-4503-898c-528786ad86e9',
  name: 'Future Adept',
  set: 'upc',
  set_type: 'expansion',
  type_line: 'Creature — Wizard',
  layout: 'normal',
  mana_cost: '{U}',
  cmc: 1,
  color_identity: ['U'],
  colors: ['U'],
  released_at: '2027-02-01',
  border_color: 'black',
  games: [],
  rarity: 'common',
  oracle_text: 'Draw a card.',
  pin: true,
  legalities: {
    commander: 'not_legal',
    modern: 'not_legal',
    legacy: 'not_legal',
    standard: 'not_legal',
  },
  image_uris: { normal: '/icon-192.png', small: '/icon-192.png' },
};
test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/assets/scanner/')) return r.abort();
    if (u.pathname.startsWith('/api/'))
      return r.fulfill({ json: { data: [], items: [], has_more: false } });
    return u.origin === 'http://127.0.0.1:3100' ? r.continue() : r.abort();
  });
  await page.goto('/');
  await page.waitForFunction(() => state.homeLoaded);
  await page.clock.setFixedTime(Date.parse('2026-11-23T12:00:00Z'));
  await page.evaluate((c) => {
    window.printingFixture = c;
    window.makePrintingDeck = (format = 'commander') => ({
      id: 'printing-deck',
      name: 'Printing check',
      format,
      cards: [],
      maybeboard: [],
      ...(format === 'commander'
        ? {
            admiral: {
              ...c,
              id: 'leader',
              name: 'Test Captain',
              type_line: 'Legendary Creature — Wizard',
              set: 'old',
              released_at: '2020-01-01',
              legalities: { commander: 'legal' },
            },
          }
        : {}),
    });
    state.cmdrBans = { t: Date.now(), names: [] };
    state.allSetsRaw = [
      {
        code: 'upc',
        name: 'Upcoming Commander Set',
        set_type: 'commander',
        released_at: '2027-02-01',
      },
    ];
    state.setsResolved = true;
    autoSets.previewMeta = {};
  }, card);
});

test('spoilers with a card or set release date can be added and remain accepted after compact storage', async ({
  page,
}) => {
  for (const format of ['commander', 'modern', 'standard', 'legacy']) {
    const result = await page.evaluate((format) => {
      const deck = makePrintingDeck(format);
      state.decksIndex = [deck];
      state.activeDeckId = deck.id;
      const direct = { ...printingFixture, name: 'Dated spoiler' };
      const compact = { ...printingFixture, id: 'compact', name: 'Compact spoiler' };
      delete compact.released_at;
      const added = [addCardToDeckValidated(deck, direct), addCardToDeckValidated(deck, compact)];
      const saved = slimDeckForSave(deck);
      state.allSetsRaw = [];
      const persistedVerdicts = saved.cards.map((c) => fmtVerdict(c, format));
      state.allSetsRaw = [
        { code: 'upc', name: 'Upcoming Commander Set', released_at: '2027-02-01' },
      ];
      state.builderTab = 'list';
      switchPage('decklist');
      return {
        added,
        dates: saved.cards.map((c) => c.released_at),
        persistedVerdicts,
        printingStatus: fmtVerdict(compact, format),
      };
    }, format);
    expect(result).toEqual({
      added: [true, true],
      dates: ['2027-02-01', '2027-02-01'],
      persistedVerdicts: ['preview', 'preview'],
      printingStatus: 'preview',
    });
    await page.getByRole('button', { name: 'Deck actions', exact: true }).click();
    await expect(page.locator('#deckIssueText')).not.toContainText("isn't legal");
    await expect(page.locator('#deckIssueText')).not.toContainText('Not legal in');
    await expect(page.locator('#decklistBox .vg-illegal')).toHaveCount(0);
    await expect(page.locator('#decklistBox .cb-sp')).toHaveCount(2);
  }
});

test('gold-bordered memorabilia printings can be added when the card is legal in the format', async ({
  page,
}) => {
  for (const format of ['commander', 'legacy']) {
    const result = await page.evaluate((format) => {
      const deck = makePrintingDeck(format);
      const gold = {
        ...printingFixture,
        name: 'Gold Adept',
        set: 'wc99',
        set_type: 'memorabilia',
        border_color: 'gold',
        released_at: '1999-08-04',
        games: ['paper'],
        legalities: { commander: 'legal', legacy: 'legal', modern: 'not_legal' },
      };
      state.decksIndex = [deck];
      state.activeDeckId = deck.id;
      const added = addCardToDeckValidated(deck, gold);
      const saved = slimDeckForSave(deck);
      state.builderTab = 'list';
      switchPage('decklist');
      return {
        added,
        status: fmtVerdict(saved.cards[0], format),
        border: saved.cards[0]?.border_color,
        type: saved.cards[0]?.set_type,
        modern: deckBlockReason(gold, { format: 'modern' }),
        real: isRealCard(gold),
      };
    }, format);
    // Compact saves retain Commander/Standard snapshots; other formats resolve
    // by name again after reload, without inventing illegality for the printing.
    expect(result.added).toBe(true);
    expect(['legal', 'unknown']).toContain(result.status);
    expect(result.border).toBe('gold');
    expect(result.type).toBe('memorabilia');
    expect(result.real).toBe(true);
    expect(result.modern).toBe('Not legal in Modern');
    await expect(page.locator('#decklistBox .vg-illegal')).toHaveCount(0);
    await page.getByRole('button', { name: 'Deck actions', exact: true }).click();
    await expect(page.locator('#deckIssueText')).not.toContainText("Gold Adept isn't legal");
  }
});

test('printing allowances preserve bans, color identity, singleton limits and companion requirements', async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const deck = makePrintingDeck();
    state.decksIndex = [deck];
    state.activeDeckId = deck.id;
    state.cmdrBans = { t: Date.now() + 1, names: ['Banned Adept'] };
    const badBan = { ...printingFixture, name: 'Banned Adept' };
    const badGold = {
      ...badBan,
      border_color: 'gold',
      set_type: 'memorabilia',
      released_at: '2000-01-01',
      legalities: { commander: 'legal' },
    };
    const offColor = { ...printingFixture, name: 'Red Adept', color_identity: ['R'] };
    const added = [
      addCardToDeckValidated(deck, badBan),
      addCardToDeckValidated(deck, badGold),
      addCardToDeckValidated(deck, offColor),
      addCardToDeckValidated(deck, printingFixture),
      addCardToDeckValidated(deck, printingFixture),
    ];
    const companion = {
      ...printingFixture,
      name: 'Kaheera, the Orphanguard',
      keywords: ['Companion'],
      type_line: 'Legendary Creature — Cat Beast',
      color_identity: ['U'],
    };
    setDeckCompanion(deck, companion);
    return {
      added,
      cards: deck.cards.map((c) => c.name),
      issues: checkDeckLegality(deck).map((i) => i.text || i.label),
    };
  });
  expect(result.added).toEqual([false, false, false, true, false]);
  expect(result.cards).toEqual(['Future Adept']);
  expect(
    result.issues.some((text) => text.includes('Kaheera, the Orphanguard: every creature')),
  ).toBe(true);
});

test('gold and future dates do not admit token, digital, art, or other memorabilia products', async ({
  page,
}) => {
  const statuses = await page.evaluate(() =>
    [
      { ...printingFixture, set_type: 'memorabilia', border_color: 'black' },
      { ...printingFixture, set_type: 'token', layout: 'token', border_color: 'gold' },
      { ...printingFixture, layout: 'art_series', border_color: 'gold' },
      { ...printingFixture, digital: true, border_color: 'gold' },
      { ...printingFixture, set_type: 'funny', border_color: 'gold' },
    ].map((c) => fmtVerdict(c, 'commander')),
  );
  expect(statuses).toEqual(Array(5).fill('not_legal'));
});

test('set metadata refresh updates spoiler detection and saved release dates without extending previews indefinitely', async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const c = { ...printingFixture };
    delete c.released_at;
    const before = isPreviewCard(c);
    const saved = slimCard(c);
    state.allSetsRaw = [{ code: 'upc', released_at: '2026-10-01' }];
    autoSets.previewMeta.upc = '2027-02-01';
    const after = isPreviewCard(c);
    state.allSetsRaw = [];
    const stored = isPreviewCard(saved);
    return { before, after, stored, date: saved.released_at };
  });
  expect(result).toEqual({ before: true, after: false, stored: true, date: '2027-02-01' });
});

test('deck search includes playable gold printings and previews without game flags', async ({
  page,
}) => {
  let query = '';
  let extras = null;
  await page.route('**/api/scryfall/cards/search?**', (r) => {
    query = new URL(r.request().url()).searchParams.get('q');
    extras = new URL(r.request().url()).searchParams.get('include_extras');
    return r.fulfill({
      json: {
        data: [
          card,
          {
            ...card,
            name: 'Gold Search',
            set_type: 'memorabilia',
            border_color: 'gold',
            released_at: '2000-01-01',
            legalities: { commander: 'legal' },
          },
        ],
        has_more: false,
      },
    });
  });
  const names = await page.evaluate(async () => {
    state.setsResolved = true;
    return (
      await searchAndVerifyLegal('printing-fixture', 'name', 10, { format: 'commander' })
    ).results.map((c) => c.name);
  });
  expect(names).toEqual(['Future Adept', 'Gold Search']);
  expect(extras).toBe('true');
  expect(query).toContain('(game:paper or date>2026-11-23)');
  expect(query).toContain('(-st:memorabilia or border:gold)');
});

test('upcoming reprints retain format bans and restricted copy limits', async ({ page }) => {
  const verdicts = await page.evaluate(() => {
    const date = Date.now();
    state.fmtBans = {
      modern: { t: date, names: ['Banned Reprint'] },
      vintage: { t: date, names: [], restricted: ['Restricted Reprint'] },
    };
    const banned = { ...printingFixture, name: 'Banned Reprint' };
    const restricted = { ...printingFixture, name: 'Restricted Reprint' };
    const duel = { ...printingFixture, legalities: { duel: 'banned' } };
    return {
      modern: fmtVerdict(banned, 'modern'),
      duel: fmtVerdict(duel, 'duel'),
      vintage: fmtVerdict(restricted, 'vintage'),
      limit: copyLimit(restricted, { format: 'vintage' }),
    };
  });
  expect(verdicts).toEqual({ modern: 'banned', duel: 'banned', vintage: 'restricted', limit: 1 });
});
