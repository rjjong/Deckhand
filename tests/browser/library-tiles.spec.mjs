import { test, expect } from '@playwright/test';
import { waitForSheet } from './helpers/sheets.mjs';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

test.beforeEach(async ({ page, baseURL }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/tile-art/')) {
      const color = url.pathname.includes('second') ? '#864c9b' : '#197b96';
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="440"><defs><linearGradient id="a"><stop stop-color="${color}"/><stop offset="1" stop-color="#152439"/></linearGradient></defs><path fill="url(#a)" d="M0 0h600v440H0z"/><circle cx="390" cy="210" r="150" fill="#71b7be" opacity=".4"/><path d="M50 440 190 100 360 440" fill="#161a36" opacity=".6"/></svg>`,
      });
    }
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: { items: [], data: [], object: 'list', has_more: false } });
    return url.origin === baseURL ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page.evaluate(async () => {
    state.guild = 'dimir';
    applyTheme();
    const first = {
      id: 'first',
      name: 'Tides of the Deep',
      set: 'one',
      collector_number: '1',
      type_line: 'Legendary Creature — Wizard',
      color_identity: ['U', 'B'],
      cmc: 3,
      image_uris: { normal: '/tile-art/first.svg', art_crop: '/tile-art/first.svg' },
    };
    const second = {
      ...first,
      id: 'second',
      name: 'Stormbound Mage',
      set: 'two',
      image_uris: { normal: '/tile-art/second.svg', art_crop: '/tile-art/second.svg' },
    };
    state.decksIndex = [
      {
        id: 'display',
        updatedAt: Date.now() - 3 * 86400000,
        name: 'Explorers of the Deep',
        format: 'commander',
        admiral: first,
        cards: [second],
        maybeboard: [],
        collected: true,
      },
      {
        id: 'filed',
        name: 'Dimir Control',
        format: 'commander',
        admiral: first,
        cards: [second],
        maybeboard: [],
        folderId: 'projects',
      },
      {
        id: 'automatic',
        name: 'Wild Bounty',
        format: 'modern',
        cards: [first, second],
        maybeboard: [],
      },
    ];
    state.folders = [
      { id: 'projects', name: 'Projects', parentId: null, format: 'commander' },
      { id: 'empty', name: 'Future decks', parentId: null, format: 'commander' },
    ];
    state.collection = {
      items: [first, second].map((card) => ({
        name: card.name,
        set: card.set,
        cn: '1',
        img: card.image_uris.normal,
        qty: 2,
        cond: 'NM',
        binder: 'blue',
        colors: ['U'],
        type_line: card.type_line,
      })),
      binders: [{ id: 'blue', name: 'Blue binder' }],
      wantsManual: [],
      wantsExclude: [],
    };
    state.priceCache[first.name] = { v: 2, t: Date.now() };
    state.priceCache[second.name] = { v: 3, t: Date.now() };
    for (const deck of state.decksIndex) await persistDeck(deck);
    saveFolders();
    saveCollection();
    state.folderNav = null;
    setFolderView('decks', 'tiles');
    setFolderView('col', 'tiles');
    switchPage('decks');
  });
});

async function hold(page, selector, menu) {
  const tile = page.locator(selector);
  await tile.scrollIntoViewIfNeeded();
  await tile.dispatchEvent('pointerdown', { pointerType: 'touch', clientX: 100, clientY: 250 });
  await expect(page.locator(menu)).toBeVisible();
  await tile.dispatchEvent('pointerup');
  if (selector.startsWith('[data-id=')) {
    await page.locator(menu).getByRole('button', { name: 'Rename', exact: true }).click();
    await page.getByRole('button', { name: 'Cover art', exact: true }).click();
  } else {
    await page.locator(menu).getByRole('button', { name: 'Cover art…', exact: true }).click();
  }
  await expect(page.getByRole('dialog', { name: 'Cover art', exact: true })).toBeVisible();
}

test('decks and binders share full-cover tile dimensions and readable overlays', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const dimensions = await page.locator('.decks-page .library-tile').evaluateAll((tiles) =>
    tiles.map((tile) => {
      const box = tile.getBoundingClientRect();
      return { width: box.width, height: box.height };
    }),
  );
  expect(dimensions.length).toBeGreaterThanOrEqual(3);
  for (const box of dimensions) {
    if (info.project.name === 'desktop') expect(box.width / box.height).toBeCloseTo(1.42, 2);
    else expect(box.height).toBeGreaterThan(box.width / 1.2);
    expect(Math.abs(box.width - dimensions[0].width)).toBeLessThan(1);
    expect(Math.abs(box.height - dimensions[0].height)).toBeLessThan(1);
  }
  await expect(page.locator('[data-id="display"] .library-tile-art')).toHaveAttribute(
    'src',
    '/tile-art/first.svg',
  );
  const deck = page.locator('[data-id="display"]');
  const tile = await deck.boundingBox();
  const colors = await deck.locator('.library-tile-details .pips-mini').boundingBox();
  const price = await deck.locator('[data-deckprice]').boundingBox();
  expect(colors.x).toBeGreaterThan(price.x + price.width);
  expect(tile.x + tile.width - (colors.x + colors.width)).toBeLessThan(20);
  const title = await deck.locator('.deck-tile-title').boundingBox();
  expect(colors.y - tile.y).toBeLessThan(20);
  expect(title.y).toBeGreaterThan(tile.y + tile.height / 2);
  expect(price.y).toBeGreaterThanOrEqual(title.y + title.height);
  await expect(deck.locator('.tile-format-label')).toBeHidden();
  await expect(deck.locator('.tile-bracket')).toBeVisible();
  await expect(deck.locator('.deck-sharing')).toBeVisible();
  await expect(page.locator('[data-folder]')).toHaveCount(0);
  await expect(page.locator('[data-id="filed"]')).toBeVisible();
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/library-decks-${info.project.name}.png` });
  await page.evaluate(() => switchPage('collection'));
  await expect(page.locator('.library-folder-kind')).toHaveCount(0);
  for (const id of ['__all__', '__playing__', '__wants__']) {
    await expect(page.locator(`[data-binderopen="${id}"] .library-tile-details`)).toHaveCount(0);
    await expect(page.locator(`[data-binderopen="${id}"]`)).not.toContainText('Automatic');
  }
  const binder = page.locator('[data-binderopen="blue"]');
  const box = await binder.boundingBox();
  const caption = await binder.locator('.library-tile-heading').boundingBox();
  const glyph = await binder.locator('.binder-glyph-row').boundingBox();
  expect(caption.y).toBeGreaterThan(box.y + box.height / 2);
  expect(glyph.y - box.y).toBeLessThan(20);
  const symbolStyle = await page
    .locator('[data-binderopen="blue"] .library-binder-symbols')
    .evaluate((el) => ({
      background: getComputedStyle(el).backgroundColor,
      blur: getComputedStyle(el).backdropFilter,
      align: getComputedStyle(el.querySelector('.binder-glyph-row')).justifyContent,
    }));
  expect(symbolStyle).toEqual({ background: 'rgba(0, 0, 0, 0)', blur: 'none', align: 'flex-end' });
  const collection = await page.locator('.collection-page .library-tile').evaluateAll((tiles) =>
    tiles.map((tile) => {
      const box = tile.getBoundingClientRect();
      const image = tile.querySelector('img')?.getBoundingClientRect();
      return {
        width: box.width,
        height: box.height,
        imageWidth: image?.width,
        imageHeight: image?.height,
      };
    }),
  );
  for (const box of collection) {
    expect(Math.abs(box.width - dimensions[0].width)).toBeLessThan(1);
    expect(Math.abs(box.height - dimensions[0].height)).toBeLessThan(1);
    if (box.imageWidth) {
      expect(Math.abs(box.imageWidth - box.width)).toBeLessThanOrEqual(2);
      expect(Math.abs(box.imageHeight - box.height)).toBeLessThanOrEqual(2);
    }
  }
  for (const theme of ['dark', 'light']) {
    await page.evaluate((theme) => {
      state.guild = theme === 'light' ? 'azorius' : 'rakdos';
      state.theme = theme;
      applyTheme();
    }, theme);
    expect(
      await page
        .locator('[data-binderopen="blue"] .folder-name')
        .evaluate((element) => getComputedStyle(element).color),
    ).toBe(theme === 'light' ? 'rgb(17, 17, 17)' : 'rgb(255, 255, 255)');
    if (theme === 'light')
      await page.screenshot({
        path: `var/previews/library-collection-light-${info.project.name}.png`,
      });
  }
  await page.evaluate(() => {
    state.theme = 'dark';
    applyTheme();
  });
  await page.screenshot({ path: `var/previews/library-collection-${info.project.name}.png` });
  if (info.project.name === 'mobile') {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.evaluate(() => switchPage('decks'));
    const overlap = await page
      .locator('[data-id="display"]')
      .evaluate(
        (tile) =>
          tile.querySelector('.library-tile-format').getBoundingClientRect().right >
          tile.querySelector('.pips-mini').getBoundingClientRect().left,
      );
    expect(overlap).toBe(false);
    await page.screenshot({ path: 'var/previews/library-decks-narrow.png' });
    await hold(page, '[data-id="display"]', '#tileMenuPop');
    await waitForSheet(page.locator('.library-cover-dialog'));
    const dialog = await page.locator('.library-cover-dialog').boundingBox();
    expect(dialog.x).toBeGreaterThanOrEqual(0);
    expect(dialog.x + dialog.width).toBeLessThanOrEqual(320);
    await expect(page.locator('#tileCoverAutomatic')).toBeInViewport();
    await page.screenshot({ path: 'var/previews/library-cover-narrow.png' });
  }
  expect(errors).toEqual([]);
});

test('deck cover choices survive reload and can return to Automatic', async ({
  page,
}) => {
  await hold(page, '[data-id="display"]', '#tileMenuPop');
  await page.getByRole('button', { name: 'Stormbound Mage · TWO', exact: true }).click();
  await expect(page.locator('#tileCoverPicker')).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('display').coverArt)).toBeUndefined();
  const edit = page.getByRole('dialog', { name: 'Rename deck', exact: true });
  await edit.getByLabel('Deck name').fill('Stormbound projects');
  await edit.locator('.card-transfer-close').click();
  await expect(page.locator('[data-id="display"] .nm')).toHaveText('Stormbound projects');
  const tile = page.locator('[data-id="display"]');
  await tile.dispatchEvent('pointerdown', { pointerType: 'touch' });
  await page.locator('#tileMenuPop').getByText('Format').click();
  await tile.dispatchEvent('pointerup');
  const format = page.getByRole('dialog', { name: 'Format' });
  await format.getByLabel('Format', { exact: true }).selectOption('modern');
  await format.locator('.card-transfer-close').click();
  await expect(tile.locator('.library-tile-format')).toHaveText('Modern');
  await expect(page.locator('[data-id="display"] .library-tile-art')).toHaveAttribute(
    'src',
    '/tile-art/second.svg',
  );
  await page.reload();
  await page.evaluate(() => switchPage('decks'));
  await expect(page.locator('[data-id="display"] .library-tile-art')).toHaveAttribute(
    'src',
    '/tile-art/second.svg',
  );
  await hold(page, '[data-id="display"]', '#tileMenuPop');
  await page.getByRole('button', { name: 'Automatic', exact: true }).click();
  await edit.locator('.card-transfer-close').click();
  await expect(page.locator('[data-id="display"] .library-tile-art')).toHaveAttribute(
    'src',
    '/tile-art/first.svg',
  );
});

test('binder and automatic folder cover choices persist without changing their cards', async ({
  page,
}) => {
  await page.evaluate(() => switchPage('collection'));
  const owned = await page.evaluate(() => JSON.stringify(state.collection.items));
  for (const id of ['blue', '__all__']) {
    await hold(page, `[data-binderopen="${id}"]`, '#tileMenuPop');
    await page.getByRole('button', { name: 'Stormbound Mage · TWO', exact: true }).click();
    await expect(page.locator(`[data-binderopen="${id}"] .library-tile-art`)).toHaveAttribute(
      'src',
      '/tile-art/second.svg',
    );
  }
  expect(await page.evaluate(() => JSON.stringify(state.collection.items))).toBe(owned);
  await page.reload();
  await page.evaluate(() => switchPage('collection'));
  for (const id of ['blue', '__all__'])
    await expect(page.locator(`[data-binderopen="${id}"] .library-tile-art`)).toHaveAttribute(
      'src',
      '/tile-art/second.svg',
    );
  await hold(page, '[data-binderopen="__all__"]', '#tileMenuPop');
  await page.getByRole('button', { name: 'Automatic', exact: true }).click();
  expect(await page.evaluate(() => libraryFolderCovers()['collection:__all__'])).toBeUndefined();
});

test('desktop library edge stretch preserves the viewport when wheeling back to the first tiles', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop library feedback');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => {
    const deck = state.decksIndex[0];
    for (let i = 0; i < 30; i++) {
      state.decksIndex.push({ ...deck, id: 'scroll-deck-' + i, name: 'Scroll deck ' + i });
      state.collection.binders.push({ id: 'scroll-binder-' + i, name: 'Scroll binder ' + i });
    }
    render();
  });
  for (const library of ['Decks', 'Collection']) {
    await page
      .locator('.app > .app-navigation')
      .getByRole('button', { name: library, exact: true })
      .click();
    const viewport = page.locator('.app > main .tab-viewport');
    const bounds = await viewport.boundingBox();
    await viewport.hover();
    await page.mouse.wheel(0, 500);
    await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await page.mouse.wheel(0, -5000);
    const progress = () =>
      viewport.evaluate((el) =>
        el
          .getAnimations({ subtree: true })
          .filter((animation) => animation.id === 'scroll-edge-stretch')
          .map((animation) => animation.currentTime),
      );
    await expect.poll(async () => Math.max(0, ...(await progress()))).toBeGreaterThan(20);
    expect(await viewport.boundingBox()).toEqual(bounds);
    await expect.poll(progress).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('desktop sidebar and quick navigation open pages, decks and binders across breakpoints', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const rail = page.locator('.app > nav');
  const main = page.locator('.app > main');
  const jump = page.locator('dialog.desktop-jump');
  for (const width of [1920, 1280, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    const nav = await rail.boundingBox();
    const area = await main.boundingBox();
    expect(area.x).toBeGreaterThanOrEqual(nav.width);
    expect(area.y + area.height).toBe(800);
    expect(await main.evaluate((el) => el.clientWidth >= el.scrollWidth)).toBe(true);
    await rail.getByRole('button', { name: 'Open News' }).click();
    await page.locator('.home-recent button').filter({ hasText: 'Wild Bounty' }).click();
    await expect(page.locator('#brandTitleInner')).toHaveText('Wild Bounty');
  }
  await page.keyboard.press('Control+k');
  await jump.locator('input').fill('explorers');
  await page.keyboard.press('Enter');
  await expect(page.locator('#brandTitleInner')).toHaveText('Explorers of the Deep');
  await page.locator('[data-jump]').click();
  await jump.locator('input').fill('blue binder');
  await jump.locator('.jump-list button').click();
  await expect(page.locator('#brandTitle')).toHaveText('Blue binder');
  await rail.getByRole('button', { name: 'Open Settings' }).click();
  await expect(page.locator('#settings-panel')).toBeVisible();
  await rail.getByRole('button', { name: 'Open Trade' }).click();
  await expect(page.locator('#settings-panel')).toHaveCount(0);
  await expect(page.locator('#desktopTradePanel')).toBeVisible();
  await rail.getByRole('button', { name: 'Open Trade' }).click();
  await expect(page.locator('#desktopTradePanel')).toHaveCount(0);
  await expect(page.locator('#brandTitle')).toHaveText('Blue binder');
  await page.setViewportSize({ width: 820, height: 800 });
  await expect(rail.locator('button:visible')).toHaveCount(5);
  await expect(page.locator('[data-jump]')).toBeHidden();
});

test('narrow desktop keeps deck artwork and caption inside one stretch layer', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  await page.setViewportSize({ width: 458, height: 958 });
  await page.evaluate(() => {
    state.folders = [];
    const deck = state.decksIndex[0];
    state.decksIndex = Array.from({ length: 19 }, (_, i) => ({
      ...deck,
      id: 'edge-' + i,
      name: 'Deck ' + i,
    }));
    render();
  });
  const viewport = page.locator('.decks-page .tab-viewport');
  await viewport.hover();
  for (const direction of [-1, 1]) {
    await viewport.evaluate((el, dir) => (el.scrollTop = dir < 0 ? 0 : el.scrollHeight), direction);
    await page.mouse.wheel(0, direction * 300);
    await page.waitForFunction(() =>
      document.getAnimations().some((a) => a.id === 'scroll-edge-stretch' && a.currentTime > 60),
    );
    const metrics = await viewport.evaluate((el) => {
      const bounds = el.getBoundingClientRect();
      const items = [...el.querySelectorAll('.deck-tile')].filter((tile) => {
        const r = tile.getBoundingClientRect();
        return r.bottom > bounds.top && r.top < bounds.bottom;
      });
      return items.map((tile) => {
        const frame = tile.getBoundingClientRect();
        const art = tile.querySelector('.library-tile-art').getBoundingClientRect();
        const body = tile.querySelector('.library-tile-body').getBoundingClientRect();
        const details = tile.querySelector('.edited').getBoundingClientRect();
        return {
          split: tile
            .getAnimations({ subtree: true })
            .some((a) => a.id === 'scroll-edge-stretch' && a.effect.target !== tile),
          gap: Math.max(
            Math.abs(art.top - body.top - 1),
            Math.abs(details.bottom - art.bottom - 1),
            Math.abs(art.top - frame.top - 1),
            Math.abs(frame.bottom - art.bottom - 1),
          ),
        };
      });
    });
    expect(metrics.length).toBeGreaterThan(2);
    expect(metrics.filter((m) => m.split || m.gap > 0.5)).toEqual([]);
    await expect
      .poll(() =>
        page.evaluate(() => document.getAnimations().some((a) => a.id === 'scroll-edge-stretch')),
      )
      .toBe(false);
  }
});

test('deck footers show relative edits to the right of prices and keep color symbols visible', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    // Keep the fixture's initial inventory reconciliation from overwriting the test dates.
    for (const deck of state.decksIndex) clearTimeout(saveTimers[deck.id]);
    const day = 86400000;
    const deck = getDeck('display');
    deck.createdAt = Date.now() - 70 * day;
    deck.updatedAt = Date.now() - 4 * day;
    const other = getDeck('automatic');
    other.createdAt = Date.now() - 65 * day;
    delete other.updatedAt;
    render();
  });
  const tile = page.locator('.deck-tile[data-id="display"]');
  const label = tile.locator('.deck-modified');
  await expect(label).toHaveText('4 days ago');
  await expect(page.locator('[data-id="automatic"] .deck-modified')).toHaveText('2 months ago');
  const price = await tile.locator('[data-deckprice]').boundingBox();
  const time = await label.boundingBox();
  const colors = await tile.locator('.pips-mini').boundingBox();
  expect(time.x).toBeGreaterThan(price.x + price.width);
  expect(colors.y + colors.height).toBeLessThan(time.y);
  expect(Math.abs(time.x + time.width - (colors.x + colors.width))).toBeLessThan(4);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: 'var/previews/deck-times-' + info.project.name + '.png' });
  await page.evaluate(() => {
    getDeck('display').updatedAt = Date.now() - 3600000;
    setFolderView('decks', 'list');
    render();
  });
  await expect(label).toHaveText('1 hour ago');
  await page.evaluate(() => {
    scheduleSave(getDeck('display'));
    render();
  });
  await expect(label).toHaveText('just now');
  await page.setViewportSize({ width: 320, height: 740 });
  await page.evaluate(() => {
    const deck = getDeck('display');
    deck.admiral.color_identity = ['W', 'U', 'B', 'R', 'G'];
    deck.updatedAt = Date.now() - 65 * 86400000;
    setFolderView('decks', 'tiles');
    render();
  });
  await expect(label).toHaveText('2 months ago');
  const footer = tile.locator('.edited');
  expect(await footer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(tile.locator('.pips-mini svg')).toHaveCount(5);
  const five = await tile.locator('.pips-mini').boundingBox();
  expect(five.y + five.height).toBeLessThan((await footer.boundingBox()).y);
  expect(five.y).toBeGreaterThan((await tile.boundingBox()).y);
  await tile.locator('.library-tile-art').evaluate((art) => {
    art.style.visibility = 'hidden';
    art.parentElement.style.background = 'linear-gradient(90deg, #fff 70%, #151515 70%)';
  });
  await tile.screenshot({ path: 'var/previews/deck-five-colors-' + info.project.name + '.png' });
});
