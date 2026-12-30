import { test, expect } from '@playwright/test';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { scannerFeedFixture } from '../fixtures/scanner-feed.mjs';
import { MODEL } from '../../server/scanner/catalog.mjs';
import { scannerBundleDirectory } from '../../scripts/scanner-assets.mjs';
import { mkdir } from 'node:fs/promises';
const card = {
  id: '7286819f-6c57-4503-898c-528786ad86e9',
  oracle_id: 'ca16b32c-3f1e-4f8d-821a-064f922c45d8',
  name: 'Scrying Glass',
  set: 'uds',
  collector_number: '137',
  type_line: 'Artifact',
  image_uris: { small: 'https://cards.scryfall.io/small/test-card.jpg' },
};
test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/assets/scanner/')) return r.abort();
    if (u.href === card.image_uris.small) return r.fulfill({ path: 'icon-192.png' });
    if (u.pathname === '/api/scryfall/cards/' + card.id) return r.fulfill({ json: card });
    if (u.pathname.startsWith('/api/'))
      return r.fulfill({ json: { items: [], data: [], has_more: false } });
    return u.origin === 'http://127.0.0.1:3100' ? r.continue() : r.abort();
  });
  await page.goto('/');
  await page.waitForFunction(() => state.homeLoaded);
});
async function camera(page, { mode = 'collection', debugging = true, score = 1 } = {}) {
  await page.evaluate(
    ({ c, mode, debugging, score }) => {
      scannerReleaseSession();
      state.scannerShowFramerate = debugging;
      window.cameraChanges = [];
      window.scanPulses = [];
      navigator.vibrate = (p) => {
        scanPulses.push(p);
        return true;
      };
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      canvas.getContext('2d').fillRect(0, 0, 640, 480);
      navigator.mediaDevices.getUserMedia = async () => {
        window.cameraStream = canvas.captureStream(15);
        clearInterval(window.scanMockDrawTimer);
        window.scanMockDrawTimer = setInterval(
          () => canvas.getContext('2d').fillRect(0, 0, 640, 480),
          60,
        );
        const real = cameraStream.getVideoTracks()[0];
        cameraStream.getVideoTracks = () => [
          {
            get readyState() {
              return real.readyState;
            },
            getCapabilities: () => ({
              width: { max: 4032 },
              height: { max: 3024 },
              focusMode: ['continuous', 'single-shot'],
              torch: true,
            }),
            getSettings: () => ({ width: 640, height: 480 }),
            getConstraints: () => ({}),
            applyConstraints: async (next) => {
              cameraChanges.push(next);
            },
          },
        ];
        return cameraStream;
      };
      scannerGetEngine = async () => ({
        disposed: false,
        canPreviewCorners: false,
        recognize: async () => ({
          thumb: canvas.toDataURL('image/jpeg'),
          cardId: c.id,
          score,
          confidence: 1,
          cardPresent: true,
          cornersValid: true,
        }),
        clearFrames: async () => {},
      });
      switchPage(mode === 'deck' ? 'decks' : 'collection');
      openCardScanner({ mode });
    },
    { c: card, mode, debugging, score },
  );
  await expect(page.locator('.scanner-detection[data-state="ready"]')).toHaveCount(1);
}
async function showHistory(page) {
  if (
    !(await page
      .locator('#cardScannerCamera')
      .evaluate((el) => el.classList.contains('scanner-wide')))
  )
    await page.locator('#scannerHistoryButton').click();
}
test('camera fills content, exposes torch and focus, and announces scans with Scryfall thumbnails', async ({
  page,
}, info) => {
  await camera(page);
  await page.locator('#cardScannerCamera').evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)));
  const stage = await page.locator('.scanner-camera-stage').boundingBox();
  const header = await page.locator('#cardScannerCamera > .app-titlebar').boundingBox();
  const nav = await page.locator('#cardScannerCamera > .app-navigation').boundingBox();
  const navVisible = await page.locator('#cardScannerCamera > .app-navigation').isVisible();
  expect(stage.y).toBeCloseTo(header.y, 0);
  for (const layer of ['#scannerVideo', '#scannerFocus']) {
    expect(await page.locator(layer).boundingBox()).toEqual(stage);
  }
  const glass = await page.locator('.scanner-camera-header').evaluate(el => {
    const pane = getComputedStyle(el, '::before');
    return { blur: pane.backdropFilter, tint: pane.backgroundColor };
  });
  expect(glass.blur).toContain('blur(18px)');
  expect(glass.tint).toMatch(/[,/] 0\.6\)$/);
  expect(stage.y + stage.height).toBeCloseTo(page.viewportSize().height, 0);
  if (info.project.name === 'desktop')
    await expect(page.locator('#scannerHistoryPanel')).toBeVisible();
  else await expect(page.locator('#scannerHistoryPanel')).toBeHidden();
  const popup = page.locator('#scannerScanToast');
  await expect(popup).toBeVisible();
  if (navVisible) {
    const message = await popup.boundingBox();
    expect(message.y + message.height).toBeLessThan(nav.y);
  }
  await expect(popup.locator('strong')).toHaveText(card.name);
  await expect(popup.locator('img')).toHaveAttribute('src', card.image_uris.small);
  expect(await page.evaluate(() => scanPulses.includes(70))).toBe(true);
  await page.locator('#scannerTorch').click();
  await expect(page.locator('#scannerTorch')).toHaveAttribute('aria-pressed', 'true');
  expect(
    await page.evaluate(() => cameraChanges.some((c) => c.advanced?.some((a) => a.torch === true))),
  ).toBe(true);
  await page.locator('#scannerFocus').click({ position: { x: 30, y: header.height + 60 } });
  expect(
    await page.evaluate(() =>
      cameraChanges.some((c) =>
        c.advanced?.some((a) => a.pointsOfInterest?.length && a.focusMode === 'single-shot'),
      ),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      cameraChanges.some((c) => c.width?.ideal === 4032 && c.height?.ideal === 3024),
    ),
  ).toBe(true);
  const debug = await page.locator('.scanner-framerate').boundingBox(),
    controls = await page.locator('.scanner-floating-controls').boundingBox();
  expect(debug.x).toBeLessThan(controls.x);
  expect(debug.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(controls.y).toBeGreaterThanOrEqual(header.y + header.height);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/scanner-full-camera-${info.project.name}.png` });
  await expect(popup).toBeHidden({ timeout: 5000 });
});
test('upward swipe opens history, downward returns to camera, adds to a destination, and nonempty navigation asks to leave', async ({
  page,
}) => {
  if (page.viewportSize().width >= 900) await page.setViewportSize({ width: 640, height: 844 });
  await camera(page);
  const stage = page.locator('.scanner-camera-stage');
  await stage.dispatchEvent('pointerdown', { isPrimary: true, clientX: 150, clientY: 300 });
  await stage.dispatchEvent('pointerup', { isPrimary: true, clientX: 155, clientY: 150 });
  await expect(page.locator('#scannerHistoryPanel')).toBeVisible();
  await expect(page.locator('#scannerCameraSettings')).toHaveText('Experimental');
  const labelFits = await page.locator('#scannerCameraSettings').evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect(),
      button = el.getBoundingClientRect();
    return text.width <= button.width;
  });
  expect(labelFits).toBe(true);
  await expect(page.locator('#cardScannerCamera')).toHaveAttribute('data-scanning', 'false');
  await page
    .locator('#scannerHistoryPanel')
    .dispatchEvent('pointerdown', { isPrimary: true, clientX: 150, clientY: 150 });
  await page
    .locator('#scannerHistoryPanel')
    .dispatchEvent('pointerup', { isPrimary: true, clientX: 150, clientY: 300 });
  await expect(page.locator('#scannerHistoryPanel')).toBeHidden();
  await expect(page.locator('#cardScannerCamera')).toHaveAttribute('data-scanning', 'true');
  await showHistory(page);
  await page.locator('#scannerSelectAll').click();
  await page.locator('#scannerAddAll').click();
  await page.locator('#scannerDestinationPicker [data-destination-id=""]').click();
  await expect(page.locator('.scanner-detection')).toHaveCount(0);
  await page.locator('#scannerCameraBack').click();
  await expect(page.locator('#scannerHistoryPanel')).toBeHidden();
  // A fresh printing after reopening gets a fresh tracker/camera frame.
  await page.evaluate(() => {
    dismissAllOverlays();
  });
  await expect(page.locator('#cardScannerCamera')).toHaveCount(0);
  await camera(page);
  await page.locator('#cardScannerCamera [data-ovnav="page:decks"]').click();
  await expect(page.locator('#inAppConfirm')).toBeVisible();
  await page.locator('#iacCancel').click();
  await expect(page.locator('#cardScannerCamera')).toBeVisible();
  await page.locator('#scannerCameraBack').click();
  await page.locator('#iacOk').click();
  await expect(page.locator('#cardScannerCamera')).toHaveCount(0);
});
test('local catalog verifies downloads, reuses an offline snapshot, and matches in the recognition worker without server lookups', async ({
  page,
}) => {
  test.setTimeout(120000);
  const published = scannerFeedFixture();
  let lookup = 0;
  let downloads = 0;
  await page.route('**/assets/scanner/**', (r) => r.continue());
  await page.route('https://hanclinto.github.io/CollectorVisionCatalog/catalog-v2/**', (r) => {
    const url = r.request().url();
    const headers = {
      'access-control-allow-origin': '*',
      'cross-origin-resource-policy': 'cross-origin',
    };
    if (url === published.feedUrl) return r.fulfill({ json: published.feed, headers });
    if (published.assets.has(url)) {
      downloads++;
      return r.fulfill({ body: published.assets.get(url), headers });
    }
    return r.abort();
  });
  await page.route('**/api/scanner/lookup', (r) => {
    lookup++;
    return r.abort();
  });
  await page.route('**/local-sample.jpg', (r) =>
    r.fulfill({ path: scannerBundleDirectory + '/assets/samples/mtg-sample.jpg' }),
  );
  const result = await page.evaluate(async (model) => {
    scannerReleaseSession();
    const { loadLocalScannerCatalog } =
      await import('/assets/scanner/collectorvision/local-catalog.mjs');
    const catalog = await loadLocalScannerCatalog(model);
    const query = new Float32Array(128);
    query[0] = 1;
    return { rows: catalog.rows, id: catalog.searchRecords(query, 1)[0].card_id };
  }, MODEL);
  expect(result).toEqual({ rows: 1, id: card.id });
  expect(downloads).toBe(2);
  await page.route('https://hanclinto.github.io/CollectorVisionCatalog/catalog-v2/**', (r) =>
    r.abort(),
  );
  const match = await page.evaluate(async (model) => {
    const { loadLocalScannerCatalog } =
      await import('/assets/scanner/collectorvision/local-catalog.mjs');
    await loadLocalScannerCatalog(model);
    const engine = await scannerCreateEngine({ localMatching: true });
    try {
      const image = new Image();
      image.src = '/local-sample.jpg';
      await image.decode();
      const canvas = scannerImageCanvas(image);
      const result = await engine.recognize(canvas);
      return { id: result.cardId, mode: engine.diagnostics.catalogMode };
    } finally {
      engine.dispose();
    }
  }, MODEL);
  expect(match).toEqual({ id: card.id, mode: 'local-v2' });
  expect(lookup).toBe(0);
  expect(downloads).toBe(2);
});

test('changed quick settings reload only after confirmation, then reopen the scanner with saved settings', async ({
  page,
}) => {
  await camera(page);
  let navigations = 0;
  page.on('request', (request) => {
    if (
      request.isNavigationRequest() &&
      request.frame() === page.mainFrame() &&
      request.resourceType() === 'document'
    )
      navigations++;
  });
  await page.locator('#scannerCameraSettings').click();
  await page.locator('#scannerSettingsDialog .card-transfer-close').click();
  await expect(page.locator('#scannerSettingsDialog')).toHaveCount(0);
  expect(navigations).toBe(0);
  await page.locator('#scannerCameraSettings').click();
  await page.locator('#scannerQuick-scannerIntervalMs').fill('500');
  await page.locator('#scannerQuick-scannerIntervalMs').press('Tab');
  await page.locator('#scannerSettingsDialog .card-transfer-close').click();
  await expect(
    page.getByRole('alertdialog', { name: 'Reload scanner?', exact: true }),
  ).toBeVisible();
  await page.locator('#iacCancel').click();
  await expect(page.locator('.scanner-detection')).toHaveCount(1);
  expect(navigations).toBe(0);
  await page.locator('#scannerCameraSettings').click();
  await page.locator('#scannerQuick-scannerShowFramerate').uncheck();
  await page.locator('#scannerSettingsDialog .card-transfer-close').click();
  await Promise.all([page.waitForEvent('domcontentloaded'), page.locator('#iacOk').click()]);
  await page.waitForFunction(
    () =>
      typeof state !== 'undefined' &&
      state.homeLoaded &&
      state.scannerIntervalMs === 500 &&
      document.getElementById('cardScannerCamera'),
  );
  expect(navigations).toBeGreaterThan(0);
  await expect(page.locator('.scanner-detection')).toHaveCount(0);
  await expect(page.locator('#cardScannerCamera')).toHaveAttribute('data-mode', 'collection');
  expect(await page.evaluate(() => state.scannerShowFramerate)).toBe(false);
  expect(
    await page.evaluate(() => sessionStorage.getItem('deckhand:scannerSettingsReload')),
  ).toBeNull();
});

test('empty scanner reloads after changing settings and numeric edits reverted to their original value do not reload', async ({
  page,
}) => {
  await camera(page);
  await page.locator('#scannerCameraSettings').click();
  await page.locator('#scannerQuick-scannerIntervalMs').fill('500');
  await page.locator('#scannerQuick-scannerIntervalMs').press('Tab');
  await page.locator('#scannerQuick-scannerIntervalMs').fill('200');
  await page.locator('#scannerQuick-scannerIntervalMs').press('Tab');
  await page.locator('#scannerSettingsDialog .card-transfer-close').click();
  await expect(page.locator('#scannerSettingsDialog')).toHaveCount(0);
  await expect(page.locator('#inAppConfirm')).toHaveCount(0);
  await showHistory(page);
  await page.locator('#scannerSelectAll').click();
  await page.locator('#scannerDeleteSelected').click();
  await expect(page.locator('.scanner-detection')).toHaveCount(0);
  await page.locator('#scannerCameraSettings').click();
  await page.locator('#scannerQuick-scannerIntervalMs').fill('700');
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    page.locator('#scannerSettingsDialog .card-transfer-close').click(),
  ]);
  await page.waitForFunction(
    () =>
      typeof state !== 'undefined' &&
      state.homeLoaded &&
      state.scannerIntervalMs === 700 &&
      document.getElementById('cardScannerCamera'),
  );
  await expect(page.locator('#inAppConfirm')).toHaveCount(0);
});

test('history scrolling stays usable, and a native downward pull at the top returns to the camera', async ({
  page,
  context,
}, info) => {
  if (page.viewportSize().width >= 900) await page.setViewportSize({ width: 640, height: 844 });
  await camera(page);
  await showHistory(page);
  await page
    .locator('#scannerHistoryPanel')
    .evaluate(async (el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
  const scroll = page.locator('.scanner-log-scroll');
  await scroll.evaluate((el) => {
    const spacer = document.createElement('div');
    spacer.style.height = '2000px';
    el.append(spacer);
    el.scrollTop = 200;
  });
  await scroll.dispatchEvent('pointerdown', { isPrimary: true, clientX: 150, clientY: 200 });
  await scroll.dispatchEvent('pointerup', { isPrimary: true, clientX: 150, clientY: 330 });
  await expect(page.locator('#scannerHistoryPanel')).toBeVisible();
  await scroll.evaluate((el) => {
    el.scrollTop = 0;
  });
  if (info.project.name === 'mobile') {
    const cdp = await context.newCDPSession(page);
    const rect = await scroll.boundingBox(),
      x = rect.x + rect.width / 2,
      y = rect.y + 100;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (const dy of [20, 50, 90, 130])
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: y + dy }],
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else await scroll.dispatchEvent('wheel', { deltaY: -120, deltaX: 0 });
  await expect(page.locator('#scannerHistoryPanel')).toBeHidden();
  await expect(page.locator('#cardScannerCamera')).toHaveAttribute('data-scanning', 'true');
});

test('a settings reload restores the selected deck scanner after decks finish loading', async ({
  page,
}) => {
  await camera(page);
  await page.evaluate(() => dismissAllOverlays());
  await expect(page.locator('#cardScannerCamera')).toHaveCount(0);
  await page.evaluate(async (card) => {
    dismissAllOverlays();
    const deck = {
      id: 'settings-reload-deck',
      name: 'Settings reload deck',
      format: 'modern',
      cards: [card],
      maybeboard: [],
    };
    state.decksIndex = [deck];
    await persistDeck(deck);
    scannerGetEngine = async () => ({
      disposed: false,
      canPreviewCorners: false,
      recognize: async () => ({ cardPresent: false }),
      clearFrames: async () => {},
    });
    openCardScanner({ mode: 'deck', deckId: deck.id });
  }, card);
  await page.locator('#scannerCameraSettings').click();
  await page.locator('#scannerQuick-scannerIntervalMs').fill('900');
  await page.evaluate(() => {
    const deck = getDeck('settings-reload-deck');
    deck.name = 'Saved before scanner reload';
    scheduleSave(deck);
  });
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    page.locator('#scannerSettingsDialog .card-transfer-close').click(),
  ]);
  await page.waitForFunction(
    () =>
      typeof state !== 'undefined' &&
      state.homeLoaded &&
      state.scannerIntervalMs === 900 &&
      document.getElementById('cardScannerCamera'),
  );
  await expect(page.locator('#cardScannerCamera')).toHaveAttribute('data-mode', 'deck');
  await expect(page.locator('#scannerCameraTitle')).toHaveText('Scan deck · Saved before scanner reload');
  expect(await page.evaluate(() => state.activeDeckId)).toBe('settings-reload-deck');
  expect(await page.evaluate(() => getDeck('settings-reload-deck').name)).toBe(
    'Saved before scanner reload',
  );
});

test('wide scanner keeps live camera and dual-image history side by side with responsive navigation', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await camera(page);
  const root = page.locator('#cardScannerCamera'),
    panel = page.locator('#scannerHistoryPanel');
  await expect(root).toHaveClass(/scanner-wide/);
  await expect(panel).toBeVisible();
  const row = page.locator('.scanner-detection');
  await expect(row.locator('.scanner-detection-scan')).toBeVisible();
  await expect(row.locator('.scanner-detection-reference')).toBeVisible();
  await expect(row.locator('.scanner-detection-scan')).toHaveAttribute('src', /^data:image\/jpeg/);
  await expect(row.locator('.scanner-detection-reference')).toHaveAttribute(
    'src',
    card.image_uris.small,
  );
  const capture = await row.locator('.scanner-detection-scan').boundingBox(),
    reference = await row.locator('.scanner-detection-reference').boundingBox();
  expect(reference.x).toBeGreaterThanOrEqual(capture.x + capture.width);
  for (const width of [900, 1280, 1800]) {
    await page.setViewportSize({ width, height: 900 });
    // The media-query change event switches the title height and navigation together.
    // Wait for that layout before measuring the camera and header in separate calls.
    await page.waitForFunction(() => isDesk() === matchMedia('(min-width: 1000px)').matches);
    await root.evaluate(el=>Promise.all(el.getAnimations().map(anim=>anim.finished.catch(()=>{}))));
    const stage = await root.locator('.scanner-camera-stage').boundingBox(),
      history = await panel.boundingBox(),
      nav = await root.locator('.app-navigation').boundingBox(),
      title = await root.locator('.app-titlebar').boundingBox();
    expect(stage.y).toBeCloseTo(title.y, 0);
    expect((await panel.locator('.scanner-camera-statusbar').boundingBox()).y).toBeCloseTo(title.y + title.height, 0);
    expect(history.x).toBeGreaterThanOrEqual(stage.x + stage.width - 1);
    expect(history.y).toBeCloseTo(stage.y, 0);
    const desk = await page.evaluate(() => cardPanelEnabled());
    if (desk) {
      expect(nav).toBeNull();
      const rail = await page.locator('.app > .app-navigation').boundingBox();
      expect(stage.x).toBeCloseTo(rail.x + rail.width, 0);
    } else expect(nav.y + nav.height).toBeCloseTo(900, 0);
    expect(stage.y + stage.height).toBeCloseTo(900, 0);
    expect(history.y + history.height).toBeCloseTo(900, 0);
    if (!desk) {
      const log = await panel.locator('.scanner-log-scroll').boundingBox();
      expect(log.y + log.height).toBeLessThanOrEqual(nav.y + 1);
    }
    await expect(root).toHaveAttribute('data-scanning', 'true');
  }
  expect(
    await page.evaluate(() => state.overlayStack.some((entry) => entry.id === 'scanner-history')),
  ).toBe(false);
  await expect(page.locator('#scannerHistoryButton')).toBeHidden();
  await expect(root).toHaveAttribute('data-scanning', 'true');
  await page.screenshot({
    path: `var/previews/scanner-side-by-side-${info.project.name}.png`,
    scale: 'css',
  });
  await page.locator('#scannerSelectAll').click();
  await page.evaluate(() => {
    window.retainedHistoryImages = [...document.querySelectorAll('.scanner-detection img')];
  });
  await page.locator('#scannerDeleteSelected').click();
  await expect(row).toHaveCount(0);
  expect(
    await page.evaluate(() => retainedHistoryImages.every((img) => !img.hasAttribute('src'))),
  ).toBe(true);
});

test('scanner switches between compact history and wide live layout without losing scans, including with settings open', async ({
  page,
}) => {
  await page.setViewportSize({ width: 640, height: 844 });
  await camera(page);
  await showHistory(page);
  await expect(page.locator('#cardScannerCamera')).toHaveAttribute('data-scanning', 'false');
  await page.locator('#scannerCameraSettings').click();
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.locator('#scannerSettingsDialog .card-transfer-close').click();
  await expect(page.locator('#scannerHistoryPanel')).toBeVisible();
  await expect(page.locator('#cardScannerCamera')).toHaveAttribute('data-scanning', 'true');
  expect(await page.evaluate(() => state.overlayStack.map((entry) => entry.id))).toEqual([
    'scanner',
  ]);
  await expect(page.locator('.scanner-detection')).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#scannerHistoryPanel')).toBeHidden();
  await showHistory(page);
  await expect(page.locator('#scannerHistoryPanel')).toBeVisible();
  await expect(page.locator('.scanner-detection')).toHaveCount(1);
});

test('deck scan review compares both images, updates printing, and saves foil, condition and quantity', async ({
  page,
}, info) => {
  const detected = {
    ...card,
    prints_search_uri: 'http://127.0.0.1:3100/api/scryfall/cards/search?review-printings=1',
    image_uris: { normal: '/icon-192.png', small: card.image_uris.small },
  };
  const alternate = {
    ...detected,
    id: '11111111-1111-4111-8111-111111111111',
    set: 'tst',
    set_name: 'Selected printing',
    collector_number: '42',
    image_uris: { normal: '/icon-512.png', small: '/icon-512.png' },
  };
  await page.route('**/api/scryfall/cards/' + card.id, (r) => r.fulfill({ json: detected }));
  await page.route('**/api/scryfall/cards/search*', (r) =>
    r.fulfill({ json: { data: [detected, alternate] } }),
  );
  await page.evaluate(() => {
    state.decksIndex = [
      { id: 'review-target', name: 'Reviewed deck', format: 'modern', cards: [], maybeboard: [] },
    ];
  });
  await camera(page, { mode: 'deck', score: 0.9876 });
  await expect(page.locator('#scannerMatchScore')).toHaveText('Match score: 0.988');
  await showHistory(page);
  await expect(page.locator('.scanner-detection-score')).toHaveText('Match score: 0.988');
  await page.locator('.scanner-detection-button').click();
  const review = page.locator('#cardScannerOverlay');
  await expect(review.locator('.scanner-review-capture')).toBeVisible();
  await expect(review.locator('.scanner-review-reference')).toHaveAttribute('src', '/icon-192.png');
  await expect(review.locator('.scanner-review-score')).toHaveText('Match score: 0.988');
  const capture = await review.locator('.scanner-review-capture').boundingBox(),
    reference = await review.locator('.scanner-review-reference').boundingBox();
  expect(reference.x).toBeGreaterThanOrEqual(capture.x + capture.width);
  await expect(review.locator('#acBinder,#acAdd')).toHaveCount(0);
  await review.locator('.scanner-review-reference').click();
  const picker = page.getByRole('dialog', { name: 'Change printing' });
  await expect(picker.locator('.ta-tile')).toHaveCount(2);
  await expect(picker.locator('[aria-current=true] .pp-imghold img')).toHaveAttribute('src', '/icon-192.png');
  await picker.locator('#ppClose').click();
  await expect(review.locator('.scanner-printing')).toContainText('UDS');
  await review.locator('.scanner-printing').click();
  await expect(picker.locator('.ta-tile')).toHaveCount(2);
  await picker.screenshot({path: 'var/previews/scan-print-' + info.project.name + '.png'});
  await picker.getByRole('button', { name: 'Choose Selected printing printing, number 42' }).click();
  await expect(review.locator('.scanner-review-reference')).toHaveAttribute('src', '/icon-512.png');
  await expect(review.locator('.scanner-result p')).toHaveText('Selected printing · #42');
  await review.locator('#acCond + .nsel-btn').click();
  await page.locator('#nselPop').getByRole('button', { name: 'Excellent', exact: true }).click();
  await review.locator('#acFoil').check();
  await review.locator('#acQty').fill('2');
  await review.locator('#scannerReviewDeckAdd').click();
  await page.locator('#scannerDeckPicker .dialog-close').click();
  await expect(review.locator('#acFoil')).toBeChecked();
  await expect(review.locator('#acQty')).toHaveValue('2');
  const original = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 480 });
  expect(
    await review.locator('.scanner-body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  const footer = await review.locator('.scanner-footer').boundingBox();
  expect(footer.y + footer.height).toBeCloseTo(480, 0);
  await review.locator('.scanner-body').evaluate((el) => (el.scrollTop = 0));
  await page.screenshot({
    path: `var/previews/scanner-deck-review-${info.project.name}.png`,
    scale: 'css',
  });
  await page.setViewportSize(original);
  await review.locator('#scannerReviewDeckAdd').click();
  await page
    .locator('#scannerDeckPicker')
    .getByRole('button', { name: 'Add to Reviewed deck', exact: true })
    .click();
  await expect(review).toHaveCount(0);
  await expect(page.locator('.scanner-detection')).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      getDeck('review-target').cards.map((c) => ({ id: c.id, foil: c._foilPick })),
    ),
  ).toEqual([
    { id: alternate.id, foil: true },
    { id: alternate.id, foil: true },
  ]);
  expect(
    await page.evaluate(() =>
      state.collection.items.map((c) => ({
        set: c.set,
        cn: c.cn,
        foil: c.foil,
        cond: c.cond,
        qty: c.qty,
      })),
    ),
  ).toEqual([{ set: 'tst', cn: '42', foil: true, cond: 'EX', qty: 2 }]);
});

test('Scan debugging is optional and wide layouts hide only the redundant history control', async ({
  page,
}) => {
  await camera(page, { debugging: false });
  await expect(page.locator('.scanner-framerate')).toBeHidden();
  await showHistory(page);
  await expect(page.locator('.scanner-detection-score')).toBeHidden();
  await page.locator('.scanner-detection-button').click();
  await expect(page.locator('.scanner-review-reference')).toBeVisible();
  await expect(page.locator('.scanner-review-capture')).toBeVisible();
  await expect(page.locator('.scanner-review-score')).toHaveCount(0);
  await page.locator('#scannerClose').click();
  await page.locator('#scannerCameraSettings').click();
  await expect(
    page.locator('#scannerSettingsDialog label[for="scannerQuick-scannerShowFramerate"] strong'),
  ).toHaveText('Scan debugging');
  await page.locator('#scannerSettingsDialog .card-transfer-close').click();
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(page.locator('#scannerHistoryPanel')).toBeVisible();
  await expect(page.locator('#scannerHistoryButton')).toBeHidden();
  await expect(page.locator('#scannerTorch')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#scannerHistoryButton')).toBeVisible();
});

test('basic lands remain editable and addable to a deck without being added to collection', async ({
  page,
}) => {
  await page.route('**/api/scryfall/cards/' + card.id, (r) =>
    r.fulfill({ json: { ...card, name: 'Plains', type_line: 'Basic Land — Plains' } }),
  );
  await page.evaluate(() => {
    state.decksIndex = [
      { id: 'lands-target', name: 'Land deck', format: 'modern', cards: [], maybeboard: [] },
    ];
  });
  await camera(page, { mode: 'deck' });
  await showHistory(page);
  await page.locator('.scanner-detection-button').click();
  await expect(page.locator('#scannerReviewDeckAdd')).toBeEnabled();
  await page.locator('#acQty').fill('3');
  await page.locator('#scannerReviewDeckAdd').click();
  await page
    .locator('#scannerDeckPicker')
    .getByRole('button', { name: 'Add to Land deck', exact: true })
    .click();
  await expect(page.locator('#cardScannerOverlay')).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('lands-target').cards.map((c) => c.name))).toEqual([
    'Plains',
    'Plains',
    'Plains',
  ]);
  expect(await page.evaluate(() => state.collection.items.length)).toBe(0);
});

test('deck review Proxy option creates wants without owned copies and clears saved scan photos/history', async ({
  page,
}) => {
  await page.evaluate(() => {
    state.decksIndex = [
      { id: 'proxy-review', name: 'Proxy deck', format: 'modern', cards: [], maybeboard: [] },
    ];
  });
  await camera(page, { mode: 'deck' });
  await showHistory(page);
  await page.evaluate(() => {
    window.reviewScanPhotos = [...document.querySelectorAll('.scanner-detection img')];
  });
  await page.locator('.scanner-detection-button').click();
  await expect(page.locator('#acProxy')).not.toBeChecked();
  const box = await page.locator('#acProxy').boundingBox();
  expect(box.width).toBeLessThanOrEqual(24);
  await page.locator('#acProxy').check();
  await expect(page.locator('#acFoil')).toBeDisabled();
  await expect(page.locator('#acFoil')).not.toBeChecked();
  await page.locator('#acQty').fill('2');
  await page.locator('#scannerReviewDeckAdd').click();
  await expect(page.locator('#scannerDeckProxy')).toHaveCount(0);
  await page.locator('#scannerDeckPicker .dialog-close').click();
  await expect(page.locator('#acProxy')).toBeChecked();
  await expect(page.locator('.scanner-detection')).toHaveCount(1);
  await page.locator('#scannerReviewDeckAdd').click();
  await page.locator('[data-scanner-deck="proxy-review"]').click();
  await expect(page.locator('#cardScannerOverlay')).toHaveCount(0);
  await expect(page.locator('.scanner-detection')).toHaveCount(0);
  await expect(page.locator('#scannerLogCount')).toHaveText('0 cards');
  await expect(page.locator('#scannerAddAll')).toBeDisabled();
  expect(await page.evaluate(() => getDeck('proxy-review').cards.map((c) => c.proxy))).toEqual([
    true,
    true,
  ]);
  expect(await page.evaluate(() => state.collection.items.length)).toBe(0);
  expect(await page.evaluate(() => playingWantsRequired('Scrying Glass'))).toBe(true);
  expect(await page.evaluate(() => reviewScanPhotos.every((img) => !img.hasAttribute('src')))).toBe(
    true,
  );
  if (await page.locator('#scannerHistoryButton').isVisible())
    await page.locator('#scannerCameraBack').click();
  await page.locator('#scannerCameraBack').click();
  await expect(page.locator('#cardScannerCamera')).toHaveCount(0);
  await expect(page.locator('#inAppConfirm')).toHaveCount(0);
});

test('desktop scanner rail protects unadded scans', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  await camera(page);
  await expect(page.locator('.scanner-detection')).toHaveCount(1);
  const link = page.locator('.app > .app-navigation [data-page="decks"]');
  await link.click();
  await page.getByRole('button', { name: 'Keep scanning' }).click();
  await expect(page.locator('#cardScannerCamera')).toBeVisible();
  await link.click();
  await page.getByRole('button', { name: 'Leave scanner', exact: true }).click();
  await expect(page.locator('#cardScannerCamera')).toHaveCount(0);
  expect(await page.evaluate(() => state.screen)).toBe('decks');
});
