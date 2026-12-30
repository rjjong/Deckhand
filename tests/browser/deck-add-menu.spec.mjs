import { test, expect } from '@playwright/test';
import { waitForSheet } from './helpers/sheets.mjs';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

const card = {
  id: '7286819f-6c57-4503-898c-528786ad86e9',
  oracle_id: 'ca16b32c-3f1e-4f8d-821a-064f922c45d8',
  name: 'Scanned Adept',
  set: 'tst',
  set_name: 'Test Set',
  collector_number: '1',
  type_line: 'Creature — Wizard',
  layout: 'normal',
  colors: ['U'],
  color_identity: ['U'],
  cmc: 1,
  oracle_text: 'Draw a card.',
  prices: { eur: '2' },
  legalities: { modern: 'legal', commander: 'legal' },
  image_uris: { small: '/icon-192.png', normal: '/icon-192.png', large: '/icon-192.png' },
};

test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname === '/api/news') return route.fulfill({ json: { items: [] } });
    if (url.pathname === '/api/scryfall/cards/' + card.id) return route.fulfill({ json: card });
    if (url.pathname === '/api/scryfall/cards/named') return route.fulfill({ json: card });
    if (url.pathname === '/api/scryfall/cards/search')
      return route.fulfill({
        json: {
          object: 'list',
          data: /(?:banned|restricted):/.test(url.searchParams.get('q') || '') ? [] : [card],
          has_more: false,
        },
      });
    if (url.pathname.startsWith('/api/scryfall/'))
      return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    return url.origin === 'http://127.0.0.1:3100' ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page.evaluate((card) => {
    window.addMenuCard = card;
    state.guild = 'dimir';
    applyTheme();
    state.decksIndex = ['a', 'b'].map((id) => ({
      id,
      name: 'Deck ' + id.toUpperCase(),
      format: 'modern',
      cards: [{ ...card, id: 'existing-main', name: 'Existing card', proxy: true, pin: true }],
      maybeboard: [{ ...card, id: 'existing-side', name: 'Existing sideboard', pin: true }],
      tags: {},
    }));
    state.collection.items = [{ name: card.name, set: 'tst', cn: '1', qty: 1, cond: 'NM' }];
    state.collection.binders = [];
    state.collection.wantsManual = [];
    state.collection.wantsExclude = [];
    state._otagCache = { [card.name]: [] };
    _bulkIdx = { cards: [], byName: new Map(), tagByOid: new Map(), rulByOid: new Map() };
    saveCollection();
    state.activeDeckId = 'a';
    state.builderTab = 'list';
    switchPage('decklist');
  }, card);
});

async function openAddMenu(page, option, trigger = '#dockAddCards') {
  await page.locator(trigger).click();
  await expect(page.locator('#fabMenu .fab-action')).toHaveText([
    'Log a game',
    'Scan cards',
    'Import cards',
    'Search cards',
  ]);
  if (option)
    await page.locator('#fabMenu').getByRole('button', { name: option, exact: true }).click();
}

async function expectAlignedActionCircles(page, anchor) {
  const bounds = await anchor.boundingBox();
  const close = page.locator('#fabMenu .fab-menu-close');
  await expect(close).toHaveCSS('border-radius', '50%');
  expect(await close.boundingBox()).toEqual(bounds);
  const icons = page.locator('#fabMenu .fab-action-icon');
  // End the entrance animations so geometry checks measure the resting layout.
  await page
    .locator('#fabMenu')
    .evaluate((menu) =>
      Promise.all(menu.getAnimations({ subtree: true }).map((animation) => animation.finished)),
    );
  for (const icon of await icons.all()) {
    const circle = await icon.boundingBox();
    await expect(icon).toHaveCSS('border-radius', '50%');
    expect(circle.width).toBe(44);
    expect(circle.height).toBe(44);
    expect(circle.x + circle.width / 2).toBeCloseTo(bounds.x + bounds.width / 2, 1);
    expect(circle.width).toBeLessThan(bounds.width);
  }
}

test('game log accepts a guest winner by name without a Playgroup account',async({page})=>{
  await openAddMenu(page,'Log a game');
  const log=page.getByRole('dialog',{name:'Log a game'});
  await expect(log.locator('#lgOpp, #lgOppChips')).toHaveCount(0);
  await log.getByRole('button',{name:'Lost'}).click();
  await log.getByRole('button',{name:'Add friend'}).click();
  const picker=page.getByRole('dialog',{name:'Add friend'});
  await picker.getByRole('button',{name:'Enter name'}).click();
  await page.getByRole('textbox',{name:'Player name'}).fill('   ');
  await expect(page.locator('#iapOk')).toBeDisabled();
  await page.getByRole('textbox',{name:'Player name'}).fill('  Robin  ');
  await page.locator('#iapOk').click();
  await expect(log.getByText('Guest')).toBeVisible();
  await log.locator('button.game-player-deck').click();
  const decks=page.getByRole('dialog',{name:'Shared decks'});
  await decks.getByRole('button',{name:'Enter deck name'}).click();
  await page.locator('#inAppPrompt .dialog-close').click();
  await decks.getByRole('button',{name:'Enter deck name'}).click();
  await page.getByRole('dialog',{name:'Deck name',exact:true}).getByRole('textbox').fill('  Bears  ');
  await page.locator('#iapOk').click();
  await expect(log.locator('button.game-player-deck')).toContainText('Bears');
  await log.getByLabel('Winner · Robin').click();
  await log.getByRole('button',{name:'Log game'}).click();
  await page.locator('#deckWinRate').click();
  await expect(page.locator('#glogList')).toContainText('Winner · Robin · Bears');
});

test('game log opens from plus and the win rate follows saves and deletion', async ({page}) => {
  const rate = page.locator('#deckWinRate');
  await expect(rate).toContainText('—');
  const log = page.getByRole('dialog', { name: 'Log a game' });
  for (const [result, percentage] of [['Lost', '0%'], ['Won', '50%'], ['Won', '67%']]) {
    await openAddMenu(page, 'Log a game');
    await expect(log.getByRole('button',{name:'Add friend'})).toBeVisible();
    await log.getByRole('button', { name: result, exact: true }).click();
    await log.getByRole('button', { name: 'Log game' }).click();
    await expect(log).toHaveCount(0);
    await expect(rate).toContainText(percentage);
  }
  await rate.click();
  const add=page.getByRole('button',{name:'Log a game'});
  await expect(add).toHaveCSS('border-radius','50%');
  await waitForSheet(page.locator('#deckLogOverlay .deck-dialog'));
  const dialog=await page.locator('#deckLogOverlay .deck-dialog').boundingBox();
  const pos=await add.boundingBox();
  expect(dialog.x+dialog.width-pos.x-pos.width).toBeCloseTo(17,0);
  expect(dialog.y+dialog.height-pos.y-pos.height).toBeCloseTo(17,0);
  await page.locator('#glogToggle').click();
  await page.locator('[data-dellog="0"]').click();
  await page.locator('#iacOk').click();
  await expect(rate).toContainText('100%');
  expect(await page.evaluate(() => getDeck('b').playLog)).toBeUndefined();
});

test('add actions animate separately, close cleanly, and match the other floating buttons', async ({
  page,
}) => {
  const deckStyle = await page.locator('#dockAddCards').evaluate((button) => {
    const style = getComputedStyle(button);
    return {
      width: style.width,
      height: style.height,
      radius: style.borderRadius,
      background: style.backgroundColor,
    };
  });
  await openAddMenu(page);
  await expectAlignedActionCircles(page, page.locator('#dockAddCards'));
  await expect(page.locator('.fab-action-icon')).toHaveCount(4);
  expect(
    await page
      .locator('.fab-action')
      .first()
      .evaluate((button) => getComputedStyle(button).animationName),
  ).toBe('fab-action-in');
  await page.getByRole('button', { name: 'Close add menu', exact: true }).click();
  await expect(page.locator('#fabMenu')).toHaveCount(0);
  await expect(page.locator('#dockAddCards')).toBeVisible();
  await openAddMenu(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('#fabMenu')).toHaveCount(0);
  await expect(page.locator('#dockAddCards')).toBeFocused();
  await page.evaluate(() => switchPage('decks'));
  expect(
    await page.locator('#deckFab').evaluate((button) => {
      const style = getComputedStyle(button);
      return {
        width: style.width,
        height: style.height,
        radius: style.borderRadius,
        background: style.backgroundColor,
      };
    }),
  ).toEqual(deckStyle);
  await page.locator('#deckFab').click();
  await expectAlignedActionCircles(page, page.locator('#deckFab'));
  await page.getByRole('button', { name: 'Close add menu', exact: true }).click();
  await page.evaluate(() => switchPage('collection'));
  await page.locator('#colFab').click();
  await expectAlignedActionCircles(page, page.locator('#colFab'));
});

test('binder destination excludes a single source and allows mixed locations',async ({page})=>{
  await page.evaluate(()=>{
    state.collection.binders=[{id:'bound',name:'Trade binder'}];
    state.collection.items.push({...state.collection.items[0],name:'Another card',qty:2,binder:'bound',foil:true});
    switchPage('collection');
    openBinderIn('__all__');
  });
  const tile=page.locator('.col-tile').first();
  await tile.dispatchEvent('pointerdown',{pointerType:'touch'});
  await expect(page.locator('#colSelFab')).toBeVisible();
  await tile.dispatchEvent('pointerup');
  const choose=async()=>{
    await page.locator('#colSelFab').click();
    await page.locator('#fabMenu').getByText('Add to binder…').click();
  };
  await choose();
  await expect(page.locator('#binderPicker button[data-pick]:disabled')).toHaveCount(1);
  await expect(page.locator('#binderPicker [role="dialog"]')).toBeVisible();
  await page.locator('#binderPicker .card-transfer-close').click();
  await expect(page.locator('#binderPicker')).toHaveCount(0);
  await page.evaluate(()=>{state.colSel=new Set([0,1]);render()});
  await choose();
  await expect(page.locator('#binderPicker button[data-pick]:disabled')).toHaveCount(0);
  await page.locator('#binderPicker [data-pick="bound"]').click();
  expect(await page.evaluate(()=>state.collection.items.map(i=>[i.binder,i.qty,!!i.foil]).sort())).toEqual([['bound',1,false],['bound',2,true]]);
});

test('Unsorted has compact destination rows and can create a private binder',async ({page})=>{
  await page.evaluate(()=>{ switchPage('collection'); });
  const tile=page.locator('.col-tile').first();
  await tile.dispatchEvent('pointerdown',{pointerType:'touch'});
  await expect(page.locator('#colSelFab')).toBeVisible();
  await tile.dispatchEvent('pointerup');
  for(const [name,id] of [['Wants','wantListPicker'],['binder','binderPicker']]){
    await page.locator('#colSelFab').click();
    await page.locator('#fabMenu').getByText('Add to '+name+'…').click();
    const picker=page.locator('#'+id);
    await expect(picker.locator('[role="dialog"]')).toBeVisible();
    await expect(picker.locator('[data-create] svg')).toHaveCSS('height','20px');
    expect((await picker.locator('[data-create]').boundingBox()).height).toBeLessThan(56);
    if(name==='Wants') {
      await picker.locator('.card-transfer-close').click();
      await expect(picker).toHaveCount(0);
    }else{
      await picker.locator('[data-create]').click();
      const friends=page.locator('#inAppPrompt input[type=checkbox]');
      await expect(friends).not.toBeChecked();
      await page.locator('#iapInput').fill('Personal');
      await page.locator('#iapOk').click();
      await expect.poll(()=>page.evaluate(()=>{
        const binder=state.collection.binders.find(b=>b.name==='Personal');
        return binder && !binder.friendsVisible && state.collection.items.some(c=>c.binder===binder.id);
      })).toBe(true);
    }
  }
});

test('Collection multiselect shares the circular animated actions and preserves selection on close', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    state.collection.items.push({ ...state.collection.items[0], name: 'Second Adept', qty: 2 });
    switchPage('collection');
    openBinderIn('__all__');
  });
  const tile = page.locator('.col-tile').first();
  await tile.dispatchEvent('pointerdown', { pointerType: 'touch' });
  await expect(page.locator('#colSelFab')).toHaveText('1');
  await tile.dispatchEvent('pointerup');
  await page.locator('#colSelFab').click();
  await expect(page.getByRole('dialog', { name: 'Selected cards', exact: true })).toBeVisible();
  await expect(page.locator('#fabMenu .fab-action')).toHaveText([
    'Select all',
    'Deselect all',
    'Add to deck…',
    'Add to binder…',
    'Add to Wants…',
    'Add to trade',
    'Remove from collection',
  ]);
  expect(
    await page
      .locator('#fabMenu .fab-action')
      .first()
      .evaluate((button) => getComputedStyle(button).animationName),
  ).toBe('fab-action-in');
  await expectAlignedActionCircles(page, page.locator('#colSelFab'));
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({
    path: `var/previews/collection-selection-actions-${info.project.name}.png`,
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('#fabMenu')).toHaveCount(0);
  await expect(page.locator('#colSelFab')).toBeFocused();
  await expect(page.locator('#colSelFab')).toHaveText('1');
  await page.locator('#colSelFab').click();
  await page.getByRole('button', { name: 'Select all', exact: true }).click();
  await expect(page.locator('#colSelFab')).toHaveText('3');
  await page.locator('#colSelFab').click();
  await page.getByRole('button', { name: 'Close selection menu', exact: true }).click();
  await expect(page.locator('#fabMenu')).toHaveCount(0);
  await expect(page.locator('#colSelFab')).toHaveText('3');
  await page.locator('#colSelFab').click();
  await page.getByRole('button', { name: 'Deselect all', exact: true }).click();
  await expect(page.locator('#colSelFab, #fabMenu')).toHaveCount(0);
  await expect(page.locator('#binderFab')).toBeVisible();
});

test('deck plus menu and empty-state plus offer the same choices and pin Search to the deck', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openAddMenu(page);
  const box = await page.locator('#fabMenu').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/deck-add-menu-${info.project.name}.png` });
  await page.locator('#deckAddSearch').click();
  await expect(page.locator('#brandTitle .search-deck-subtitle')).toHaveText('Adding for Deck A');
  expect(await page.evaluate(() => state.searchPinnedDeckId)).toBe('a');
  await expect(page.locator('#spoilersBtn')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to deck', exact: true }).click();
  await expect(page.locator('#decklistBox')).toBeVisible();
  expect(await page.evaluate(() => state.activeDeckId)).toBe('a');
  await page.evaluate(() => {
    getDeck('a').cards = [];
    getDeck('a').maybeboard = [];
    switchPage('decklist');
  });
  await openAddMenu(page, 'Import cards', '#dlEmptyAdd');
  await expect(page.getByRole('dialog', { name: 'Import cards', exact: true })).toBeVisible();
  await expect(page.locator('#applyImportBtn')).toHaveText('Add cards');
  expect(errors).toEqual([]);
});

test('Import cards appends files and proxies, keeps existing cards and sideboard, and enforces copy limits', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openAddMenu(page, 'Import cards');
  await page.locator('#importFile').setInputFiles({
    name: 'cards.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('2 Scanned Adept'),
  });
  await expect(page.locator('#importText')).toHaveValue('2 Scanned Adept');
  await page.locator('#applyImportBtn').click();
  await expect(page.getByRole('dialog', { name: 'Import cards', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('a').cards.map((card) => card.name))).toEqual([
    'Existing card',
    card.name,
    card.name,
  ]);
  expect(await page.evaluate(() => getDeck('a').cards[0])).toMatchObject({
    proxy: true,
    pin: true,
  });
  expect(await page.evaluate(() => getDeck('a').sideboard.map((card) => card.name))).toEqual([
    'Existing sideboard',
  ]);
  expect(
    await page.evaluate(() => state.collection.items.reduce((sum, item) => sum + item.qty, 0)),
  ).toBe(2);
  await openAddMenu(page, 'Import cards');
  await page.locator('#importText').fill('1 Scanned Adept');
  const proxy = page.locator('#importCardsProxy');
  const puzzle = page.locator('#importCardsProxy + svg.proxy-icon');
  await expect(puzzle).toBeVisible();
  await expect(puzzle).toHaveCSS('fill', 'none');
  await proxy.focus();
  await page.keyboard.press('Space');
  await expect(proxy).toBeChecked();
  await expect(puzzle).not.toHaveCSS('fill', 'none');
  await proxy.uncheck();
  await proxy.check();
  await page.locator('#applyImportBtn').click();
  await expect(page.getByRole('dialog', { name: 'Import cards', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('a').cards.at(-1).proxy)).toBe(true);
  expect(
    await page.evaluate(() => state.collection.items.reduce((sum, item) => sum + item.qty, 0)),
  ).toBe(2);
  await openAddMenu(page, 'Import cards');
  await page.locator('#importText').fill('3 Scanned Adept');
  await page.locator('#applyImportBtn').click();
  await expect(page.locator('#importReport')).toContainText('Over the copy limit');
  expect(
    await page.evaluate(
      () => getDeck('a').cards.filter((card) => card.name === addMenuCard.name).length,
    ),
  ).toBe(4);
  expect(await page.evaluate(() => getDeck('b').cards.length)).toBe(1);
  await expect(page.locator('#inAppConfirm')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Sideboard and Maybeboard import and export as separate groups', async ({ page }) => {
  await expect(page.locator('#deckSideboardHeading')).toHaveText(/Sideboard/);
  await expect(page.locator('#deckMaybeboardHeading')).toHaveCount(0);
  await openAddMenu(page, 'Import cards');
  await page
    .locator('#importText')
    .fill('Sideboard\n1 Scanned Adept\n\nMaybeboard\n1 Scanned Adept');
  await page.locator('#applyImportBtn').click();
  await expect(page.getByRole('dialog', { name: 'Import cards', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('a').sideboard.map((card) => card.name))).toEqual([
    'Existing sideboard',
    'Scanned Adept',
  ]);
  expect(await page.evaluate(() => getDeck('a').maybeboard.map((card) => card.name))).toEqual([
    'Scanned Adept',
  ]);
  expect(await page.evaluate(() => buildExport(getDeck('a'), 'plain'))).toContain(
    '\n\nSideboard\n1 Existing sideboard\n1 Scanned Adept\n\nMaybeboard\n1 Scanned Adept',
  );
});

test('Deck Actions settings enable Commander sideboards and banned card additions for that deck', async ({
  page,
}) => {
  await page.evaluate(async () => {
    const deck = getDeck('a');
    deck.format = 'commander';
    deck.sideboard = [];
    deck.admiral = {
      ...addMenuCard,
      name: 'Test Commander',
      type_line: 'Legendary Creature — Wizard',
    };
    await persistDeck(deck);
    render();
  });
  await expect(page.locator('#deckSideboardHeading')).toHaveCount(0);
  await page.locator('#menuBtn').click();
  await page.locator('#mDeckSettings').click();
  const options = page.getByRole('dialog', { name: 'Deck settings', exact: true });
  const banned = options.getByRole('checkbox', { name: 'Allow banned cards', exact: true });
  const sideboards = options.getByRole('checkbox', { name: 'Enable Commander sideboard' });
  await expect(banned).not.toBeChecked();
  await expect(sideboards).not.toBeChecked();
  await banned.check();
  await sideboards.check();
  await options.getByRole('button', { name: 'Close deck settings' }).click();
  await page.locator('#deckActionsClose').click();
  await page.evaluate(() => waitForDeckStorage('a'));
  await page.reload();
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  const result = await page.evaluate((fixture) => {
    const deck = getDeck('a');
    const card = { ...fixture, name: 'Banned Adept' };
    const verdict = fmtVerdict;
    fmtVerdict = (candidate, format) =>
      candidate?.name === card.name ? 'banned' : verdict(candidate, format);
    state.activeDeckId = deck.id;
    switchPage('decklist');
    const added = addCardToDeckValidated(deck, card);
    refreshDecklistBox(deck);
    return {
      added,
      issue: checkDeckLegality(deck).find((issue) =>
        issue.text?.includes('Banned Adept is banned'),
      ),
    };
  }, card);
  expect(result).toMatchObject({ added: true, issue: { level: 'warn' } });
  await expect(page.locator('#deckSideboardHeading, #deckMaybeboardHeading')).toHaveCount(0);
  await page.locator('#decklistBox [data-loc="main"][data-idx="1"] img').click();
  const sheet = page.locator('#cardSheetOverlay');
  if (await sheet.locator('#deckCardOptions').isVisible()) {
    await sheet.locator('#deckCardOptions').click();
  }
  await sheet.getByRole('button', { name: 'Move to sideboard', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('#deckSideboardGroup [data-loc="side"]')).toHaveCount(1);
  expect(await page.evaluate(() => getDeck('a').sideboard[0].name)).toBe('Banned Adept');
});

test('deck scan bulk and review transfers stay on the opened deck and refresh the editor', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Test camera unavailable', 'NotAllowedError');
    };
    const createLog = scannerCreateLog;
    scannerCreateLog = (...args) => (window.addMenuLog = createLog(...args));
    window.addMenuDetection = {
      cardId: addMenuCard.id,
      secondaryId: addMenuCard.oracle_id,
      cardPresent: true,
      cornersValid: true,
      confidence: 1,
      score: 1,
      thumb: '/icon-192.png',
    };
  });
  await openAddMenu(page, 'Scan cards');
  await expect(page.getByRole('dialog', { name: 'Scan deck camera', exact: true })).toBeVisible();
  await page.evaluate(() => addMenuLog.append({ ...addMenuDetection }));
  await expect(page.locator('.scanner-detection[data-state="ready"]')).toHaveCount(1);
  const compact = await page.locator('#scannerHistoryButton').isVisible();
  if (compact) await page.locator('#scannerHistoryButton').click();
  await page.locator('#scannerSelectAll').click();
  await page.locator('#scannerAddAll').click();
  const picker = page.locator('#scannerDeckPicker');
  await expect(picker.locator('[data-scanner-deck]')).toHaveCount(1);
  await expect(picker.locator('#scannerCreateDeck, [data-scanner-deck="b"]')).toHaveCount(0);
  await page.locator('#scannerDeckPicker .dialog-close').click();
  expect(await page.evaluate(() => getDeck('a').cards.length)).toBe(1);
  await page.locator('#scannerAddAll').click();
  await picker.getByRole('button', { name: 'Add to Deck A', exact: true }).click();
  await expect(picker).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('a').cards.length)).toBe(2);
  await page.evaluate(() => addMenuLog.append({ ...addMenuDetection }));
  await expect(page.locator('.scanner-detection[data-state="ready"]')).toHaveCount(1);
  await page.locator('.scanner-detection-button').first().click();
  await page.locator('#acProxy').check();
  await page.locator('#scannerReviewDeckAdd').click();
  await picker.getByRole('button', { name: 'Add to Deck A', exact: true }).click();
  await expect(page.locator('#cardScannerOverlay')).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('a').cards.at(-1).proxy)).toBe(true);
  expect(await page.evaluate(() => getDeck('b').cards.length)).toBe(1);
  if (compact) await page.locator('#scannerCameraBack').click();
  await page.locator('#scannerCameraBack').click();
  await expect(page.locator('#cardScannerCamera')).toHaveCount(0);
  await expect(page.locator('#capDeckCount')).toContainText('3');
  expect(errors).toEqual([]);
});

test('Import cards from Stats preserves commanders and adds to the existing maybeboard', async ({
  page,
}) => {
  await page.evaluate(() => {
    const deck = getDeck('a');
    deck.format = 'commander';
    deck.admiral = {
      ...addMenuCard,
      id: 'commander',
      name: 'Existing commander',
      type_line: 'Legendary Creature — Wizard',
      oracle_text: 'Partner',
    };
    deck.partner = { ...deck.admiral, id: 'partner', name: 'Existing partner' };
    state.builderTab = 'stats';
    render();
  });
  await openAddMenu(page, 'Import cards');
  await page.setViewportSize({ width: 320, height: 480 });
  const dialog = page.getByRole('dialog', { name: 'Import cards', exact: true });
  await expect(dialog).toBeVisible();
  await expect(async () => {
    const bounds = await dialog.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  }).toPass({ timeout: 5000 });
  await page
    .locator('#importText')
    .fill('Commander\n1 Scanned Adept\n\nMaybeboard\n1 Scanned Adept');
  await page.locator('#applyImportBtn').click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => state.builderTab)).toBe('list');
  expect(await page.evaluate(() => getDeck('a').admiral.id)).toBe('commander');
  expect(await page.evaluate(() => getDeck('a').partner.id)).toBe('partner');
  expect(await page.evaluate(() => getDeck('a').cards.map((card) => card.name))).toEqual([
    'Existing card',
    card.name,
  ]);
  expect(await page.evaluate(() => getDeck('a').maybeboard.map((card) => card.name))).toEqual([
    card.name,
  ]);
  expect(await page.evaluate(() => getDeck('a').sideboard[0].name)).toBe('Existing sideboard');
  expect(
    await page.evaluate(() => state.collection.items.reduce((sum, item) => sum + item.qty, 0)),
  ).toBe(2);
  expect(
    await page.evaluate(() =>
      computePlaying()
        .filter((row) => row.name === addMenuCard.name)
        .reduce((sum, row) => sum + row.qty, 0),
    ),
  ).toBe(2);
});
