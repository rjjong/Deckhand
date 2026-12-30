import { test, expect, prepare, link, accountServer } from './helpers/accounts.mjs';
import { openTool } from './helpers/navigation.mjs';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

const btn = (page, name) => page.getByRole('button', { name, exact: true });
const shot = (page, info, name) =>
  page.screenshot({
    scale: 'css',
    animations: 'disabled',
    path: `var/previews/limited-${info.project.name}-${name}.png`,
  });
async function open(page) {
  await markCurrentReleaseSeen(page);
  await prepare(page);
  await link(page);
  await openTool(page, 'limited');
  await expect(page.locator('#limitedBody')).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!groupAccount())).toBe(true);
}
async function create(page, kind, name) {
  await page.locator('[data-le="' + kind + '"]').click();
  await page.getByLabel('Event name').fill(name);
  await page.getByLabel('Location', { exact: true }).fill('Store');
  await btn(page, 'Create event').click();
  await expect(page.locator('#brandTitleInner')).toHaveText(name);
  await expect(btn(page, 'Invite players')).toBeVisible();
  return page.evaluate(() => limited.code);
}
test('Draft organizer and guest share a table, pick clock and scores', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(50000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await open(page);
  await shot(page, info, 'home');
  await page.reload();
  await expect(page.locator('#limitedBody')).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!groupAccount())).toBe(true);
  await btn(page, 'Event preferences').click();
  await page.getByLabel('Timer sounds').uncheck();
  await btn(page, 'Close').click();
  await btn(page, 'Event preferences').click();
  await expect(page.getByLabel('Timer sounds')).not.toBeChecked();
  await btn(page, 'Close').click();
  await page.locator('[data-le=draft]').click();
  await page.getByLabel('Event name').fill('Friday draft');
  await page.getByLabel('Boosters per player').fill('1');
  await page.getByLabel('Pick timer', { exact: true }).check();
  await shot(page, info, 'setup');
  await btn(page, 'Create event').click();
  await expect(btn(page, 'Start event')).toBeDisabled();
  await btn(page, 'Invite players').click();
  await expect(page.getByAltText('Event QR code')).toBeVisible();
  const code = await page.evaluate(() => limited.code);
  await btn(page, 'Close').click();
  const guest = await browser.newPage({ serviceWorkers: 'block' });
  try {
    guest.on('pageerror', (err) => errors.push(err.message));
    await markCurrentReleaseSeen(guest);
    await guest.route('**/*', (route) =>
      new URL(route.request().url()).origin === accountServer.base
        ? route.continue()
        : route.abort(),
    );
    await guest.goto(accountServer.base + '/g/draft-' + code);
    await guest.getByLabel('Username', { exact: true }).fill('Guest player');
    await btn(guest, 'Request a seat').click();
    await expect(guest.getByText('Waiting for the organizer to approve your seat.')).toBeVisible();
    await btn(page, 'Approve').click();
    await expect(btn(page, 'Start event')).toBeEnabled();
    await shot(page, info, 'lobby');
    await btn(page, 'Start event').click();
    await btn(page, 'Open first booster').click();
    await btn(page, 'Start drafting').click();
    await btn(page, 'Pause').click();
    await expect(guest.locator('#limitedBody time')).toHaveText(/\d\d:\d\d ⏸/);
    await expect(btn(guest, 'Ready')).toBeDisabled();
    await expect(btn(guest, 'Resume')).toHaveCount(0);
    await shot(page, info, 'clock');
    await btn(page, 'Resume').click();
    await btn(guest, 'Ready').click();
    await expect(btn(guest, 'Ready ✓ · Undo')).toBeVisible();
    await btn(page, 'Ready').click();
    await expect(page.getByRole('heading', { name: /Pick 2$/ })).toBeVisible();
    await page.evaluate(async () => {
      while (limited.event.phase === 'pick')
        if (!(await limitedAction('next'))) throw Error('Pick failed');
    });
    await btn(page, 'Start round 1').click();
    await expect(btn(guest, 'Life Tracker')).toBeVisible();
    await shot(page, info, 'round');
    await btn(page, 'Life Tracker').click();
    await expect(page.locator('#lifeTurnTime')).toHaveText(/\d\d:\d\d/);
    await expect(page.locator('#lifeCogBtn .life-turn-number')).toHaveText('Round 1');
    expect(await page.evaluate(() => state.life.players.map((p) => p.life))).toEqual([20, 20]);
    await shot(page, info, 'life');
    const cog = page.locator('#lifeCogBtn');
    await cog.press('Shift+Enter');
    await expect
      .poll(() => cog.evaluate((el) => el.style.getPropertyValue('--life-turn-rotation')))
      .toBe('-90deg');
    await cog.click();
    await cog.click();
    await expect(btn(page, 'Life Tracker')).toBeVisible();
    await btn(guest, 'Enter result').click();
    await guest.locator('.le-dialog input[name=a]').fill('2');
    await btn(guest, 'Submit result').click();
    await btn(page, 'Confirm result').click();
    await btn(page, 'Finish event').click();
    await page.locator('#iacOk').click();
    await expect(page.getByText('Final standings', { exact: true })).toBeVisible();
    await expect(guest.getByText('Final standings', { exact: true })).toBeVisible();
    await shot(page, info, 'final');
    await btn(page, 'Back to Limited Events').click();
    await page.getByText(/Event history · 1/).click();
    await page.locator('[data-le^="open:"]').click();
    await expect(page.getByText('Final standings', { exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await guest.close();
  }
});

test('Sealed setup, guests, per-table extension and organizer correction', async ({
  page,
}, info) => {
  await open(page);
  await page.evaluate(() => {
    state.theme = 'dark';
    state.guild = 'rakdos';
    applyTheme();
  });
  await create(page, 'sealed', 'Prerelease');
  await btn(page, 'Invite players').click();
  await page.locator('.le-dialog summary').getByText('Add guest').click();
  await page.getByLabel('Guest name').fill('Robin');
  await btn(page, 'Add guest').click();
  await expect(page.getByLabel('Guest name')).toHaveValue('');
  await btn(page, 'Close').click();
  await btn(page, 'Start event').click();
  await expect(page.getByText('Deck construction', { exact: true })).toBeVisible();
  await expect(btn(page, 'Ready')).toHaveCount(0);
  await btn(page, 'Start round 1').click();
  await btn(page, '+5 min').click();
  await expect(page.locator('time').first()).toHaveText(/5[45]:\d\d/);
  const nav = page.locator('.app > .app-navigation');
  await btn(nav, 'Decks').click();
  const shortcut = page.locator('#leActive');
  await expect(shortcut).toContainText('Prerelease');
  if (info.project.name === 'mobile') {
    const strip = await shortcut.boundingBox();
    const fab = await page.locator('#deckFab').boundingBox();
    expect(fab.y + fab.height).toBeLessThanOrEqual(strip.y + 1);
    expect(strip.y + strip.height).toBeLessThanOrEqual((await nav.boundingBox()).y + 1);
  }
  await shortcut.click();
  await btn(page, 'Enter result').click();
  await page.locator('.le-dialog input[name=b]').fill('2');
  await btn(page, 'Save result').click();
  await btn(page, 'Override').click();
  await page.getByRole('dialog', { name: 'Override result' }).locator('input[name=b]').fill('1');
  await btn(page, 'Save result').click();
  await expect(btn(page, 'Finish event')).toBeEnabled();
  await expect(page.locator('.le-focus')).toContainText('0–1');
  await shot(page, info, 'override');
});

test('Playgroup invitation reaches a signed-in friend who can ghost and leave', async ({
  page,
  browser,
}) => {
  await open(page);
  const friend = await browser.newPage({ serviceWorkers: 'block' });
  try {
    await prepare(friend);
    await link(friend, 'le-guest@example.test');
    const them = await friend.evaluate(async () => (await groupCall('status')).me.handle);
    const me = await page.evaluate(async () => (await groupCall('status')).me.handle);
    await page.evaluate((handle) => groupCall('request', { handle }), them);
    await friend.evaluate((handle) => groupCall('accept', { handle }), me);
    await page.locator('[data-le=draft]').click();
    await page.getByLabel('Event name').fill('Friendly pod');
    await page.getByLabel('Allow ghosting').check();
    await btn(page, 'Create event').click();
    await btn(page, 'Invite players').click();
    await btn(page, 'Invite').click();
    await expect(btn(page, 'Invited')).toBeDisabled();
    await btn(page, 'Close').click();
    await openTool(friend, 'limited');
    await expect(friend.locator('#limitedBody')).toContainText('Invitations');
    await friend.locator('[data-le^="open:"]').click();
    await friend.getByLabel('Play as ghost').check();
    await btn(friend, 'Accept invitation').click();
    await expect(btn(page, 'Start event')).toBeEnabled();
    await expect(page.locator('.le-row small').filter({ hasText: 'Ghost' })).toBeVisible();
    await btn(friend, 'Leave event').click();
    await expect(btn(page, 'Start event')).toBeDisabled();
  } finally {
    await friend.close();
  }
});
test('Ghost booster requires exact contents and retains the list after return', async ({
  page,
}, info) => {
  const printing = {
    id: '12345678-1000-4000-8000-0123456789ab',
    name: 'Serra Angel',
    set: 'tst',
    set_name: 'Test',
    collector_number: '1',
    games: ['paper'],
    finishes: ['nonfoil', 'foil'],
  };
  const svc = accountServer.storage.events,
    handle = svc.handle;
  svc.handle = (user, input) =>
    handle(user, input, { request: async () => ({ status: 200, json: { data: [printing] } }) });
  await open(page);
  await page.route('**/cards/search?*', (route) => route.fulfill({ json: { data: [printing] } }));
  await page.locator('[data-le=sealed]').click();
  await page.getByLabel('Allow ghosting').check();
  await page.getByLabel('Boosters per player').fill('1');
  await page.getByLabel('Cards per booster').fill('5');
  await btn(page, 'Create event').click();
  await btn(page, 'Invite players').click();
  await page.getByRole('dialog', { name: 'Invite players' }).locator('summary').click();
  await page.getByLabel('Guest name').fill('Robin');
  await page.locator('.le-dialog').getByLabel('Play as ghost').check();
  await btn(page, 'Add guest').click();
  await expect(page.getByLabel('Guest name')).toHaveValue('');
  await btn(page, 'Close').click();
  await btn(page, 'Start event').click();
  await expect(btn(page, 'Start deck construction')).toBeDisabled();
  await btn(page, 'Record Pack 1').click();
  // Exercise the real booster callback with a scanner batch in place of device camera frames.
  await page.evaluate((card) => {
    openScannerCamera = ({ mode, onAdd, onClose }) => {
      if (mode !== 'booster') throw Error('Wrong scanner mode');
      onAdd({
        isValid: () => true,
        cards: Array(6).fill(card),
        commit: () => {
          throw Error('Accepted too many cards');
        },
      });
      onAdd({ isValid: () => true, cards: [card, card], commit: (_, options) => options.remove });
      onClose();
    };
  }, printing);
  await btn(page, 'Scan cards').click();
  await expect(page.locator('[data-total]')).toHaveText('2 / 5 cards');
  await page.getByLabel('Card name', { exact: true }).fill('Angel');
  for (let n = 0; n < 2; n++) await btn(page, 'Add').click();
  await expect(btn(page, 'Record 1 more')).toBeDisabled();
  await btn(page, 'Add').click();
  await btn(page, 'Foil').first().click();
  await shot(page, info, 'pack');
  await btn(page, 'Save booster').click();
  await btn(page, 'Start deck construction').click();
  await btn(page, 'Start round 1').click();
  await btn(page, 'Enter result').click();
  await btn(page, 'Save result').click();
  await btn(page, 'Finish event').click();
  await page.locator('#iacOk').click();
  await btn(page, 'Confirm return').click();
  await page.locator('#iacOk').click();
  await expect(page.getByText('Robin · Returned')).toBeVisible();
  await btn(page, '✓ Pack 1').click();
  await expect(page.locator('.le-print')).toHaveCount(5);
  await expect(page.locator('.le-print').first()).toContainText('Foil');
  await expect(btn(page, 'Save booster')).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.items.length)).toBe(0);
});
