import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { auditContrast } from './helpers/contrast.mjs';

test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname === '/api/news') return route.fulfill({ json: { items: [] } });
    if (url.pathname.startsWith('/api/scryfall/'))
      return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    return url.origin === 'http://127.0.0.1:3100' ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page
    .locator('.app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  await page.evaluate(() => {
    state.guild = 'dimir';
    applyTheme();
    const outgoing = {
      name: 'Outgoing Adept',
      set: 'tst',
      cn: '1',
      type_line: 'Creature — Wizard',
      eur: 5,
      qty: 1,
      pt: Date.now(),
      img: '/icon-192.png',
    };
    const incoming = { ...outgoing, name: 'Incoming Mage', cn: '2', eur: 3.5, qty: 2 };
    state.collection.items = [{ ...outgoing, cond: 'NM', binder: null }];
    state.collection.binders = [];
    state.trade = { a: [incoming], b: [outgoing] };
    saveCollection();
    saveTrade();
    switchPage('trade');
  });
});

async function renamePartner(page, name) {
  await page.locator('#tradePartnerName').click();
  await page.locator('#iapInput').fill(name);
  await page.locator('#iapOk').click();
  await expect(page.locator('#tradePartnerName')).toHaveText(name);
}

test('Clear sits beside Confirm, History is in the header, and the other person label edits the partner name', async ({
  page,
}, info) => {
  const toolbar = page.locator('.trade-toolbar');
  await expect(toolbar.locator('#tradeClear')).toBeVisible();
  await expect(page.locator('.app-header #tradeClear')).toHaveCount(0);
  await expect(
    page.locator('.app-header #tradeHistory, #desktopTradePanel #tradeHistory'),
  ).toBeVisible();
  await expect(page.locator('#tradePartnerName')).toHaveText('Other person');
  await renamePartner(page, 'Riley');
  await expect(page.locator('.trade-verdict')).toHaveText('I add €2.00');
  await page.reload();
  await page.evaluate(() => switchPage('trade'));
  await expect(page.locator('#tradePartnerName')).toHaveText('Riley');
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.locator('#tradeClear')).toBeInViewport();
  await expect(page.locator('#tradeConfirm')).toBeInViewport();
  expect(await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/trade-actions-${info.project.name}.png` });
  await page.locator('#tradeClear').click();
  await page.locator('#iacOk').click();
  await expect(page.locator('.trade-row')).toHaveCount(0);
  await page.locator('#tradeHistory').click();
  await expect(page.locator('.trade-history-empty')).toContainText('No previous trades');
});

test('confirm saves a read-only trade with agreed prices, and history survives draft clearing and reload', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await renamePartner(page, 'Riley');
  await page.locator('#tradeConfirm').click();
  await page.locator('#iacOk').click();
  if (info.project.name === 'desktop')
    await expect(page.locator('#desktopTradePanel')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => state.screen)).toBe('collection');
  expect(
    await page.evaluate(() => state.collection.items.map((card) => [card.name, card.qty])),
  ).toEqual([['Incoming Mage', 2]]);
  await page.evaluate(() => switchPage('trade'));
  await page.locator('#tradeHistory').click();
  const history = page.locator('#tradeHistoryOverlay');
  await expect(history).toHaveAttribute('role', 'dialog');
  const close = history.getByRole('button', { name: 'Close trade history' });
  await expect(close.locator('svg path')).toHaveAttribute('d', 'm6 6 12 12M18 6 6 18');
  if (info.project.name === 'desktop') {
    const title = await history.locator('.ov-title').boundingBox();
    expect((await close.boundingBox()).x).toBeGreaterThanOrEqual(title.x + title.width);
  }
  await expect(history.locator('.trade-history-entry')).toHaveCount(1);
  await history.locator('summary').click();
  await expect(history.locator('.trade-history-details')).toContainText('Received €7.00');
  await expect(history.locator('.trade-history-details')).toContainText('Given €5.00');
  await expect(history.locator('.trade-history-details')).toContainText('Incoming Mage');
  await expect(history.locator('.trade-history-details')).toContainText('Outgoing Adept');
  await expect(history.locator('.trade-history-entry time')).toHaveAttribute('datetime', /Z$/);
  await expect(history.locator('[data-tq], [data-tdel], [data-tradeadd]')).toHaveCount(0);
  const header = await history.locator('.app-titlebar').boundingBox(),
    nav = await history.locator('.app-navigation').boundingBox();
  await history.locator('.trade-history-body').evaluate((el) => {
    const filler = document.createElement('div');
    filler.style.cssText = 'height:1400px;flex:none';
    el.append(filler);
    el.scrollTop = 400;
  });
  expect(await history.locator('.app-titlebar').boundingBox()).toEqual(header);
  expect(await history.locator('.app-navigation').boundingBox()).toEqual(nav);
  await history.locator('.trade-history-body').evaluate((el) => {
    el.scrollTop = 0;
  });
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/trade-history-${info.project.name}.png` });
  await page.locator('#tradeHistoryBack').click();
  await expect(history).toHaveCount(0);
  await expect(page.locator('#tradeHistory')).toBeFocused();
  await page.evaluate(() => {
    state.trade.a = [{ ...state.trade.history[0].a[0], eur: 999 }];
    saveTrade();
    render();
  });
  await page.locator('#tradeClear').click();
  await page.locator('#iacOk').click();
  expect(await page.evaluate(() => state.trade.history.length)).toBe(1);
  await page.reload();
  await page.evaluate(() => switchPage('trade'));
  await page.locator('#tradeHistory').click();
  await page.locator('.trade-history-entry summary').click();
  await expect(page.locator('.trade-history-entry')).toContainText('Riley');
  await expect(page.locator('.trade-history-details')).toContainText('Received €7.00');
  expect(errors).toEqual([]);
});

test('the trader pencil renames directly and holding a trade selects it for removal', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    const trade = loadTrade();
    trade.partnerName = 'Draft trader';
    trade.history = [
      { ...captureTradeHistory({ ...trade, partnerName: 'Riley "Ace"' }), id: 'first' },
      {
        ...captureTradeHistory({ ...trade, partnerName: 'Morgan' }),
        id: 'second',
        at: Date.now() - 1000,
      },
      {
        ...captureTradeHistory({ ...trade, partnerName: 'Casey' }),
        id: 'third',
        at: Date.now() - 2000,
      },
    ];
    saveTrade();
  });
  await page.locator('#tradeHistory').click();
  const overlay = page.locator('#tradeHistoryOverlay');
  await expect(overlay).toHaveCSS('animation-name',info.project.name==='desktop'?'trade-dialog-enter':'trade-history-enter');
  const row = overlay.locator('[data-trade-id="first"]');
  const summary = row.locator('summary');
  const remove = overlay.locator('#tradeHistoryRemove');
  const pencil = row.getByRole('button', { name: 'Rename trader', exact: true });
  await expect(remove).toBeHidden();
  await pencil.click();
  await expect(page.locator('#iapInput')).toHaveValue('Riley "Ace"');
  await page.locator('#iapInput').fill('Riley Chen');
  await page.locator('#iapOk').click();
  await expect(summary).toContainText('Riley Chen');
  await expect(row).not.toHaveAttribute('open', '');
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem(LS_PREFIX + 'trade')).history[0].partnerName,
    ),
  ).toBe('Riley Chen');

  await summary.click();
  await expect(row.locator('.trade-history-details')).toContainText('Received €7.00');
  const [headerColor, detailColor] = await row.evaluate((entry) => {
    const canvas = new OffscreenCanvas(1, 1);
    const ctx = canvas.getContext('2d');
    return [entry, entry.querySelector('.trade-history-details')].map((surface) => {
      ctx.fillStyle = getComputedStyle(surface).backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].reduce((a, b) => a + b);
    });
  });
  expect(detailColor).toBeLessThan(headerColor);
  await summary.click();

  await summary.focus();
  await page.keyboard.press('Shift+Space');
  await expect(remove).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(remove).toBeHidden();

  const touch = info.project.name === 'mobile' ? await page.context().newCDPSession(page) : null;
  const bounds = await summary.boundingBox();
  const x = bounds.x + 30;
  const y = bounds.y + bounds.height / 2;
  if (touch) {
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y }],
    });
    await expect(remove).toBeVisible();
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(remove).toBeVisible();
    await page.mouse.up();
  }
  await expect(row).not.toHaveAttribute('open', '');
  await expect(row).toHaveClass(/selected/);
  await expect(page.locator('#tileMenuPop')).toHaveCount(0);
  await expect(remove).toHaveAccessibleName('Remove 1 selected trade');
  const removeBounds = await remove.boundingBox();
  const navBounds = info.project.name === 'desktop' ? {y:await overlay.locator('.overlay-inner').evaluate(el=>el.getBoundingClientRect().bottom)} : await overlay.locator('.app-navigation').boundingBox();
  expect(removeBounds.y + removeBounds.height).toBeLessThan(navBounds.y);
  await overlay.locator('[data-trade-id="third"] summary').click();
  await expect(remove).toHaveAccessibleName('Remove 2 selected trades');
  await remove.click();
  await expect(page.locator('#iacMessage')).toContainText('Delete 2 saved trades?');
  await page.locator('#iacCancel').click();
  await expect(row).toBeVisible();
  await expect(remove).toHaveAccessibleName('Remove 2 selected trades');
  await remove.click();
  await page.locator('#iacOk').click();
  await expect(row).toHaveCount(0);
  await expect(overlay.locator('[data-trade-id="third"]')).toHaveCount(0);
  await expect(overlay.locator('[data-trade-id="second"]')).toContainText('Morgan');
  await expect(remove).toBeHidden();

  await page.reload();
  await page.evaluate(() => switchPage('trade'));
  await expect(page.locator('#tradePartnerName')).toHaveText('Draft trader');
  await expect(page.locator('.trade-row')).toHaveCount(2);
  await page.locator('#tradeHistory').click();
  await expect(overlay.locator('.trade-history-entry')).toHaveCount(1);
  await expect(overlay.locator('.trade-history-entry')).toContainText('Morgan');
  await overlay.locator('summary').focus();
  await page.keyboard.press('Shift+Space');
  await remove.click();
  await page.locator('#iacOk').click();
  await expect(overlay.locator('.trade-history-empty')).toContainText('No previous trades');
  await expect(overlay.locator('#tradeHistoryBack')).toBeFocused();
  await touch?.detach();
});

test('history and the compact trade toolbar remain readable in every color scheme', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.addStyleTag({
    content: '*, *::before, *::after { transition: none !important; animation: none !important; }',
  });
  await page.evaluate(() => {
    state.trade.partnerName = 'A trader with a long name '.repeat(4).slice(0, 99);
    state.trade.history = [captureTradeHistory(state.trade)];
    saveTrade();
    render();
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await expect
    .poll(() => page.locator('.trade-toolbar').evaluate((el) => el.scrollWidth <= el.clientWidth))
    .toBe(true);
  for (const theme of ['dark', 'light'])
    for (const guild of [
      'azorius',
      'dimir',
      'rakdos',
      'gruul',
      'selesnya',
      'orzhov',
      'izzet',
      'golgari',
      'boros',
      'simic',
    ]) {
      await page.evaluate(
        ({ theme, guild }) => {
          state.theme = theme;
          state.guild = guild;
          applyTheme();
        },
        { theme, guild },
      );
      const toolbar = await auditContrast(page, '.trade-toolbar');
      expect(
        toolbar.filter((sample) => sample.ratio < sample.minimum),
        `${guild} ${theme} toolbar`,
      ).toEqual([]);
      await page.locator('#tradeHistory').click();
      await page.locator('.trade-history-entry summary').click();
      const history = await auditContrast(page, '.trade-history-body');
      expect(
        history.filter((sample) => sample.ratio < sample.minimum),
        `${guild} ${theme} history`,
      ).toEqual([]);
      await page.locator('#tradeHistoryBack').click();
      await expect(page.locator('#tradeHistoryOverlay')).toHaveCount(0);
    }
});

test('Change printing preserves quantity and reserves only available collection copies',async({page})=>{
  await page.route('**/api/trade-prices',route=>route.fulfill({json:{quotes:[{eur:7.25,date:'2026-12-22'}]}}));
  await page.evaluate(()=>{
    const row=state.trade.b[0];
    row.source={binder:null,condition:'NM'};
    row.qty=2;
    state.collection.items[0].qty=2;
    state.collection.items.push({...state.collection.items[0],cn:'3',foil:true},
      {...state.collection.items[0],cn:'4',qty:1});
    renderTradeView();
  });
  await page.locator('[data-tprint="b:0"]').click();
  await expect(page.locator('#tileMenuPop button')).toHaveCount(1);
  await page.locator('#tileMenuPop button').click();
  await expect.poll(()=>page.evaluate(()=>state.trade.b[0].eur)).toBe(7.25);
  expect(await page.evaluate(()=>[state.trade.b[0].cn,state.trade.b[0].qty,state.trade.b[0].foil,state.collection.items[1].qty])).toEqual(['3',2,true,2]);
  await page.locator('[data-tprint="a:0"]').click();
  await expect(page.locator('#printOverlay')).toBeVisible();
});
