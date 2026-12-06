import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });

test.beforeEach(async ({ page, baseURL }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname === '/api/news') return route.fulfill({ json: { items: [] } });
    if (url.pathname.startsWith('/api/scryfall/'))
      return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    return url.origin === baseURL ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
});

async function openDicePicker(page) {
  if (!(await page.locator('#mDice').isVisible())) {
    await page.locator('#lifeCogBtn').click();
    await page.locator('#mTools').click();
  }
  await page.locator('#mDice').click();
  return page.getByRole('dialog', { name: 'Dice', exact: true });
}

async function openTable(page) {
  await page.evaluate(() => {
    switchPage('life');
    Object.assign(state.life, { count: 2, layout: '2f', setupDone: true, history: [] });
    openLifeOverlay();
  });
}

test('a themed die and coin settle over the life table and each record one result', async ({
  page,
}, info) => {
  test.setTimeout(45000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const downloads = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/assets/life-dice.mjs') downloads.push(request.url());
  });
  await page.evaluate(() => switchPage('settings'));
  await page.locator('#lifeDiceThemeRow').click();
  const theme = page.getByRole('dialog', { name: 'Dice theme' });
  await theme.getByRole('radio', { name: 'Ember' }).check();
  await theme.getByRole('button', { name: 'Done' }).click();
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => state.homeLoaded && state.lifeDiceTheme))
    .toBe('ember');
  await openTable(page);
  expect(downloads).toEqual([]);
  await (await openDicePicker(page)).locator('[data-die="6"]').click();
  const layer = page.locator('#lifeRollOverlay');
  const canvas = layer.locator('canvas');
  const result = layer.locator('#diceResultPop');
  await expect(canvas).toBeVisible();
  await page.evaluate(() => playLifeRoll(20));
  await expect(result).toBeVisible({ timeout: 9000 });
  await expect(result.locator('strong')).toHaveText(/^[1-6]$/);
  await expect(canvas).toBeVisible();
  expect(await page.evaluate(() => state.life.history)).toEqual([
    `Rolled a d6: ${await result.locator('strong').textContent()}`,
  ]);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/life-die-${info.project.name}.png` });
  await result.click();
  await expect(layer).toHaveCount(0);
  await (await openDicePicker(page)).locator('[data-die="coin"]').click();
  await expect(canvas).toBeVisible();
  await expect(result).toBeVisible();
  await expect(result.locator('strong')).toHaveText(/^(Heads|Tails)$/);
  await expect(canvas).toBeVisible();
  expect(await page.evaluate(() => state.life.history[0])).toBe(
    `Coin flip: ${await result.locator('strong').textContent()}`,
  );
  await page.screenshot({ path: `var/previews/life-coin-${info.project.name}.png` });
  await page.evaluate(() => dismissAllOverlays());
  await expect(layer).toHaveCount(0);
  await expect(page.locator('#lifeOverlay')).toHaveCount(0);
  expect(downloads).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('reduced motion gives an immediate result with no 3D download', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const downloads = [];
  page.on('request', (request) => {
    if (request.url().includes('life-dice.mjs')) downloads.push(request.url());
  });
  await openTable(page);
  await (await openDicePicker(page)).locator('[data-die="20"]').click();
  await expect(page.locator('#lifeRollOverlay #diceResultPop')).toBeVisible();
  await expect(page.locator('#lifeRollOverlay #diceResultPop strong')).toHaveText(
    /^(?:[1-9]|1\d|20)$/,
  );
  await expect(page.locator('#lifeRollOverlay canvas')).toHaveCount(0);
  expect(downloads).toEqual([]);
});

test('a roll still gives a result when the 3D module cannot load', async ({ page }) => {
  await page.route('**/assets/life-dice.mjs?*', (route) => route.abort());
  await openTable(page);
  await (await openDicePicker(page)).locator('[data-die="coin"]').click();
  await expect(page.locator('#lifeRollOverlay #diceResultPop')).toBeVisible();
  await expect(page.locator('#lifeRollOverlay #diceResultPop strong')).toHaveText(
    /^(Heads|Tails)$/,
  );
  await expect(page.locator('#lifeRollOverlay canvas')).toHaveCount(0);
});
