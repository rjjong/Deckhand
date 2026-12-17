import { test, expect } from '@playwright/test';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

const tomb = {
  id: '339dde25-a080-4aae-993f-261847398767',
  name: 'Ancient Tomb',
  set: 'ltc',
  set_name: 'Tales of Middle-earth Commander',
  collector_number: '387',
  type_line: 'Land',
  layout: 'normal',
  finishes: ['foil'],
  prices: { eur: null, eur_foil: '627.22' },
  image_uris: { normal: '/icon-192.png' },
  legalities: { commander: 'legal' },
};

async function setup(page, cards, items) {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname === '/api/scryfall/cards/collection')
      return route.fulfill({ json: { data: cards } });
    const card = cards.find(
      (card) =>
        url.pathname === `/api/scryfall/cards/${card.set}/${card.collector_number}` ||
        url.pathname === '/api/scryfall/cards/' + card.id,
    );
    if (card) return route.fulfill({ json: card });
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: { data: [], items: [], has_more: false } });
    return url.origin === 'http://127.0.0.1:3100' ? route.continue() : route.abort();
  });
  await page.goto('/');
  await page.waitForFunction(() => state.homeLoaded);
  await page.evaluate(
    ({ items }) => {
      state.decksIndex = [];
      state.collection.items = items;
      state.collection.binders = [];
      localStorage.setItem(LS_PREFIX + 'colRepriceAt:printing-finish-v2', String(Date.now()));
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      _phist = { 'ancient tomb': [[yesterday, 200]] };
      switchPage('collection');
      openBinderIn('__all__');
    },
    { items },
  );
}

test('foil-only Ancient Tomb keeps its collection quote in details and starts an exact-printing graph', async ({
  page,
}) => {
  await setup(
    page,
    [tomb],
    [
      {
        name: tomb.name,
        set: tomb.set,
        cn: tomb.collector_number,
        foil: true,
        qty: 1,
        cond: 'NM',
        eur: 627.22,
        img: '/icon-192.png',
      },
    ],
  );
  await expect(page.locator('.col-tile-info')).toContainText('€627.22');
  await page.locator('[data-ci="0"]').click();
  await expect(page.locator('#csPrice [data-card-price]')).toHaveText('€627.22');
  await page.locator('#csPrice').click();
  await expect(page.locator('#phOverlay .app-page-subtitle')).toContainText('LTC #387 · Foil');
  await expect(page.locator('#phOverlay .empty-note')).toContainText('€627.22');
  await expect(page.locator('#phOverlay main')).not.toContainText('€200.00');
  expect(await page.evaluate(() => priceHistOf('__print:ltc:387:foil').at(-1)[1])).toBe(627.22);
  expect(await page.evaluate(() => state.collection.items[0].eur)).toBe(627.22);
});

test('foil and nonfoil copies of the same printing keep separate quotes when details update', async ({
  page,
}) => {
  const both = {
    ...tomb,
    collector_number: '999',
    finishes: ['nonfoil', 'foil'],
    prices: { eur: '200.00', eur_foil: '600.00' },
  };
  await setup(
    page,
    [both],
    [false, true].map((foil) => ({
      name: both.name,
      set: both.set,
      cn: both.collector_number,
      foil,
      qty: 1,
      cond: 'NM',
      eur: foil ? 600 : 200,
      img: '/icon-192.png',
    })),
  );
  await page.locator('[data-ci="1"]').click();
  await expect(page.locator('#csPrice [data-card-price]')).toHaveText('€600.00');
  expect(await page.evaluate(() => state.collection.items.map((item) => item.eur))).toEqual([
    200, 600,
  ]);
  both.prices = { eur: '210.00', eur_foil: '620.00' };
  await page.evaluate(() => openCollectionCard(1));
  await expect(page.locator('#csPrice [data-card-price]')).toHaveText('€620.00');
  expect(await page.evaluate(() => state.collection.items.map((item) => item.eur))).toEqual([
    200, 620,
  ]);
  await page.locator('#csPrice').click();
  await expect(page.locator('#phOverlay .app-page-subtitle')).toContainText('LTC #999 · Foil');
  await expect(page.locator('#phOverlay .empty-note')).toContainText('€620.00');
  await page.evaluate(() => closeTopOverlay());
  await expect(page.locator('#phOverlay')).toHaveCount(0);
  await page.evaluate(() => openCollectionCard(0));
  await expect(page.locator('#csPrice [data-card-price]')).toHaveText('€210.00');
  expect(await page.evaluate(() => state.collection.items.map((item) => item.eur))).toEqual([
    210, 620,
  ]);
  await page.evaluate((card) => {
    switchPage('search');
    setPrintPref({ ...card, _foilPick: true });
    openCardInfo({
      ...card,
      id: 'other-printing',
      collector_number: '1000',
      prices: { eur: '1', eur_foil: '2' },
    });
  }, both);
  await expect(page.locator('#csPrice [data-card-price]')).toHaveText('€620.00');
});

test('Metalworker movers compare only the last two dates per owned printing and open the correct copy', async ({page}) => {
  const worker = { ...tomb, name: 'Metalworker', set: 'wc00', collector_number: 'jf135',
    cardmarket_id: 249580, prices: {eur:'23.76'}, finishes:['nonfoil'] };
  const owned = { name:worker.name, qty:1, cond:'NM', img:'/icon-192.png' };
  await setup(page, [worker], [
    {...owned,set:'uds',cn:'135',eur:116.06},
    {...owned,set:'wc00',cn:'jf135',eur:23.76,qty:3},
    {...owned,set:'wc00',cn:'jf135',eur:23.76,cond:'LP'},
  ]);
  await page.route('**/api/cardmarket/249580/nonfoil', route=>route.fulfill({
    json:{date:'2026-12-17',trend:23.76,avg1:18,avg7:24.73,avg30:22.24}
  }));
  await page.evaluate(()=>{
    _phist = {
      metalworker:[['2026-11-24',24.31],['2026-11-25',101.56]],
      '__print:wc00:jf135:nonfoil':[['2026-11-24',24.31],['2026-12-10',24.10],['2026-12-16',23.76]],
      '__print:uds:135:foil':[['2026-12-10',500],['2026-12-16',700]],
    };
  });
  await page.locator('#collectionStatsBtn').click();
  await expect(page.locator('.ph-mover')).toHaveCount(1);
  await expect(page.locator('.ph-mover')).toContainText('−€0.34');
  await expect(page.locator('.ph-mover')).toContainText('WC00 #jf135');
  await expect(page.locator('#phMovers')).not.toContainText('Biggest risers');
  await page.locator('.ph-mover').click();
  await expect(page.locator('#csPrice')).toContainText('€23.76');
  await page.locator('#csPrice').click();
  await expect(page.locator('.ph-average strong')).toHaveText(['€18.00','€24.73','€22.24']);
  await expect(page.locator('#phMarket a')).toHaveAttribute('href',/idProduct=249580$/);
});
