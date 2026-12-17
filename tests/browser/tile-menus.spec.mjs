import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/news') return route.fulfill({ json: { items: [] } });
    if (url.pathname.startsWith('/api/scryfall/'))
      return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { data: [], items: [] } });
    return url.origin === new URL(baseURL).origin ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Decks', exact: true })
    .click();
  await page.addStyleTag({
    content: '*,*::before,*::after{animation:none!important;transition:none!important;}',
  });
  await page.evaluate(() => {
    state.decksIndex = Array.from({ length: 30 }, (_, index) => ({
      id: 'menu-deck-' + index,
      name: 'Menu fixture deck ' + String(index).padStart(2, '0'),
      format: 'modern',
      cards: [],
      updatedAt: index,
    }));
    state.deckFilter = 'Menu fixture';
    render();
  });
});

async function holdDeck(page, tile) {
  await tile.scrollIntoViewIfNeeded();
  await tile.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 1, isPrimary: true });
  await expect(page.locator('#tileMenuPop')).toBeVisible();
  await tile.dispatchEvent('pointercancel', {
    pointerType: 'touch',
    pointerId: 1,
    isPrimary: true,
  });
}

async function expectWithinBars(page) {
  const menu = await page.locator('#tileMenuPop').boundingBox();
  const header = await page.locator('.app > .app-titlebar').boundingBox();
  const nav = await page.locator('.app > .app-navigation').boundingBox();
  expect(menu.y).toBeGreaterThanOrEqual(header.y + header.height + 7);
  expect(menu.y + menu.height).toBeLessThanOrEqual((nav.width < page.viewportSize().width ? page.viewportSize().height : nav.y) - 7);
  expect(menu.x).toBeGreaterThanOrEqual(7);
  expect(menu.x + menu.width).toBeLessThanOrEqual(page.viewportSize().width - 7);
}

test('desktop right-click opens deck options immediately without opening the deck', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop mouse menu');
  const tile = page.locator('.deck-tile').first();
  await tile.click({ button: 'right' });
  const menu = page.locator('#tileMenuPop');
  await expect(menu).toBeVisible();
  await expect(menu.locator('button')).toHaveCount(7);
  await expectWithinBars(page);
  expect(await page.evaluate(() => state.screen)).toBe('decks');
  await menu.getByRole('button', { name: 'Rename' }).click();
  await expect(page.locator('#deckTileEditCancel')).toBeVisible();
  await page.locator('#deckTileEditCancel').click();
  await tile.click();
  await expect(page.locator('.deck-workspace')).toBeVisible();
});

for (const view of ['list', 'tiles']) {
  test(`long-press menus keep every option visible at both ends of the ${view} view`, async ({
    page,
  }, info) => {
    await page.evaluate((view) => {
      setFolderView('decks', view);
      render();
    }, view);
    for (const index of [0, 29]) {
      const tile = page.locator('.deck-tile').nth(index);
      await holdDeck(page, tile);
      await expect(tile).toHaveCSS('outline-style', 'solid');
      await expect(page.locator('.deck-tile[aria-expanded="true"]')).toHaveCount(1);
      const menu = page.locator('#tileMenuPop');
      await expectWithinBars(page);
      await expect(menu.locator('button')).toHaveCount(7);
      expect(await menu.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      const bounds = await menu.boundingBox();
      expect(bounds.height).toBeGreaterThan(240);
      for (const button of await menu.locator('button').all()) {
        const box = await button.boundingBox();
        expect(box.y).toBeGreaterThanOrEqual(bounds.y);
        expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height);
      }
      if (index === 29) {
        await mkdir('var/previews', { recursive: true });
        await page.screenshot({
          path: `var/previews/deck-menu-bottom-${view}-${info.project.name}.png`,
        });
      }
      await page.mouse.click(4, 4);
      await expect(menu).toHaveCount(0);
      await expect(tile).not.toHaveAttribute('aria-expanded', 'true');
      await expect(tile).not.toHaveCSS('outline-style', 'solid');
    }
  });
}

test('a short viewport gives the menu all available height and keeps its actions working', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 380 });
  await page.evaluate(() => {
    setFolderView('decks', 'list');
    render();
  });
  await holdDeck(page, page.locator('.deck-tile').last());
  await expectWithinBars(page);
  const menu = page.locator('#tileMenuPop');
  expect(await menu.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  const header = await page.locator('.app > .app-titlebar').boundingBox();
  const nav = await page.locator('.app > .app-navigation').boundingBox();
  expect((await menu.boundingBox()).height).toBeCloseTo((nav.width < page.viewportSize().width ? page.viewportSize().height : nav.y) - header.y - header.height - 16, 0);
  await menu.getByRole('button', { name: 'Delete' }).scrollIntoViewIfNeeded();
  await expect(menu.getByRole('button', { name: 'Delete' })).toBeInViewport();
  await menu.getByRole('button', { name: 'Rename' }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.locator('#deckTileEditCancel')).toBeVisible();
  await page.locator('#deckTileEditCancel').click();
  expect(await page.evaluate(() => state.decksIndex.length)).toBe(30);
});

test('long shared menus scroll internally and keep the last choice reachable', async ({ page }) => {
  await page.evaluate(() => {
    openTileMenu(
      document.getElementById('deckFilter'),
      Array.from({ length: 30 }, (_, index) => ({
        label: 'Option ' + index,
        fn: () => {
          window.chosenTileOption = index;
        },
      })),
    );
  });
  await expectWithinBars(page);
  const menu = page.locator('#tileMenuPop');
  expect(await menu.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await menu.getByRole('button', { name: 'Option 29', exact: true }).click();
  await expect(menu).toHaveCount(0);
  expect(await page.evaluate(() => chosenTileOption)).toBe(29);
});

test('deck options group actions and wait for a name before duplicating', async ({ page }, info) => {
  const tile = page.locator('[data-id="menu-deck-0"]');
  await holdDeck(page, tile);
  const menu = page.locator('#tileMenuPop');
  await expect(menu.locator('button')).toHaveText([
    'Rename', 'Move to…', 'Favorite', 'Duplicate', 'Share', 'Change format', 'Delete',
  ]);
  await expect(menu.locator('hr + button')).toHaveText(['Share', 'Delete']);
  await expect(menu.getByRole('button', { name: 'Favorite', pressed: false }).locator('svg')).toHaveCSS('width', '22px');
  await menu.getByText('Duplicate').click();
  const dialog = page.getByRole('dialog', { name: 'Duplicate deck' });
  const input = dialog.getByLabel('New deck name');
  await expect(input).toHaveValue('Menu fixture deck 00 (copy)');
  await input.fill('   ');
  await expect(dialog.getByRole('button', { name: 'Duplicate', exact: true })).toBeDisabled();
  await dialog.getByText('Cancel').click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => state.decksIndex.length)).toBe(30);
  await holdDeck(page, tile);
  await menu.getByText('Duplicate').click();
  await input.fill('  Menu fixture copy  ');
  await input.press('Enter');
  await expect(page.locator('.deck-tile .nm').filter({ hasText: /^Menu fixture copy$/ })).toHaveCount(1);
  await expect(tile.locator('.nm')).toHaveText('Menu fixture deck 00');
  expect(await page.evaluate(() => state.decksIndex.length)).toBe(31);
});

test('Move to navigates folder paths, creates subfolders and moves only on confirmation', async ({ page }, info) => {
  await page.evaluate(() => {
    state.folders = [
      { id: 'one', name: 'Projects' },
      { id: 'two', name: 'Modern' },
      { id: 'three', name: 'Testing', parentId: 'one' },
    ];
  });
  const tile = page.locator('[data-id="menu-deck-0"]');
  await holdDeck(page, tile);
  await page.locator('#tileMenuPop').getByText('Move to…').click();
  const dialog = page.getByRole('dialog', { name: 'Move to…' });
  await expect(dialog.getByText('Move here')).toBeDisabled();
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({path: 'var/previews/move-deck-' + info.project.name + '.png'});
  await dialog.getByText('Projects').click();
  await dialog.getByText('Testing').click();
  await dialog.getByRole('button', {name:'Projects'}).click();
  await dialog.getByText('New folder').click();
  await page.locator('#iapInput').fill('Constructed');
  await page.locator('#iapOk').click();
  await expect(dialog.locator('[aria-current]')).toHaveText('Constructed');
  expect(await page.evaluate(() => getDeck('menu-deck-0').folderId)).toBeFalsy();
  await dialog.getByText('Move here').click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => folderPath(getDeck('menu-deck-0').folderId).map((f) => f.name))).toEqual(['Projects','Constructed']);
});
