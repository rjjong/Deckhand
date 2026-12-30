import { test, expect, prepare, link, accountServer } from './helpers/accounts.mjs';
import { openTool } from './helpers/navigation.mjs';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { readFile } from 'node:fs/promises';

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
test('Events button counts scheduled games separately from invitations across refreshes', async ({page},info) => {
  await markCurrentReleaseSeen(page);
  await prepare(page);
  const now=Date.now();
  const seat={phase:'lobby',name:'Private name',kind:'draft',rev:1,me:'player',host:'host',status:'in',
    players:[],matches:[],startAt:now+60000};
  const events=[
    {...seat,id:'ABCDEF23'},
    {...seat,id:'ABCDEF24',me:'host',status:'observer'},
    {...seat,id:'ABCDEF25',status:'invited'},
    {...seat,id:'ABCDEF26',status:'requested'},
    {...seat,id:'ABCDEF27',phase:'done'},
    {...seat,id:'ABCDEF28',phase:'cancelled'},
    {...seat,id:'ABCDEF29',startAt:now},
  ];
  let lists=0;
  await page.route('**/api/events',route=>{
    expect(route.request().postDataJSON().op).toBe('list');
    lists++;
    return route.fulfill({json:{now,events}});
  });
  await link(page);
  const rail=page.locator('[data-rail-page="limited"]');
  const desktop=await rail.isVisible();
  const button=desktop?rail:page.locator('#limitedRow');
  const scheduled=button.locator('[data-scheduled-count]');
  const invites=button.locator('[data-event-count]');
  if(!desktop)await openTool(page,'menu');
  await page.evaluate(()=>limitedPoll());
  await expect(scheduled).toHaveText('2');
  await expect(scheduled.locator('svg')).toBeVisible();
  await expect(invites).toHaveText('1');
  await expect(button).toHaveAccessibleName(/Events, 2 scheduled events, 1 invitation$/);
  await expect(button).not.toContainText('Private name');
  await shot(button,info,'scheduled');
  if(desktop){
    await page.setViewportSize({width:1100,height:900});
    await expect(scheduled.locator('svg')).toBeVisible();
    await shot(button,info,'scheduled-compact');
  }
  await page.reload();
  await expect.poll(()=>page.evaluate(()=>!!groupAccount())).toBe(true);
  if(!desktop)await openTool(page,'menu');
  await expect(scheduled).toHaveText('2');
  events[0].phase='cancelled';
  events[1].startAt=now+2000;
  await page.evaluate(()=>limitedPoll());
  await expect(button).toHaveAccessibleName(/Events, 1 scheduled event, 1 invitation$/);
  const before=lists;
  await expect(scheduled).toBeHidden();
  await expect(invites).toHaveText('1');
  await expect(button).toHaveAccessibleName(/Events, 1 invitation$/);
  expect(lists).toBe(before);
});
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
    await guest.getByLabel('Your name', { exact: true }).fill('Guest player');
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
    await btn(page, 'Back to Events').click();
    await page.getByText(/Event history · 1/).click();
    await page.locator('[data-le^="open:"]').click();
    await expect(page.getByText('Final standings', { exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await guest.close();
  }
});

test('Sealed link guests can save a calendar entry, reuse names and clear only their history', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(50000);
  await open(page);
  const code = await create(page, 'sealed', 'Prérelease, Friday');
  const guest = await browser.newPage({ viewport: page.viewportSize(), serviceWorkers: 'block' });
  try {
    await markCurrentReleaseSeen(guest);
    await guest.route('**/*', (route) =>
      new URL(route.request().url()).origin === accountServer.base
        ? route.continue()
        : route.abort(),
    );
    const visit = (id) => guest.goto(accountServer.base + '/g/draft-' + id);
    await visit(code);
    const name = guest.getByLabel('Your name', { exact: true });
    await name.fill('  Jamie  ');
    await btn(guest, 'Request a seat').click();
    await expect(guest.getByText('Waiting for the organizer to approve your seat.')).toBeVisible();
    await expect(btn(guest, 'Add to calendar')).toHaveCount(0);
    await btn(page, 'Approve').click();
    await expect(btn(guest, 'Add to calendar')).toBeVisible();
    await shot(guest, info, 'calendar');
    const download = guest.waitForEvent('download');
    await btn(guest, 'Add to calendar').click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('Deckhand-' + code + '.ics');
    const calendar = await readFile(await file.path(), 'utf8');
    expect(calendar).toContain('SUMMARY:Prérelease\\, Friday\r\nLOCATION:Store');
    expect(calendar).toContain('URL:https://mtgdeckhand.com/g/draft-' + code);
    expect(calendar).toMatch(/DTSTART:\d{8}T\d{6}Z\r\nDTEND:\d{8}T\d{6}Z/);
    expect(calendar.split('\r\n').every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
    await guest.reload();
    await expect(btn(guest, 'Leave event')).toBeVisible();
    await expect(btn(guest, 'Add to calendar')).toHaveCount(0);
    await page
      .locator('summary')
      .filter({ hasText: /^Organizer$/ })
      .click();
    await btn(page, 'Cancel event').click();
    await btn(page.getByRole('alertdialog'), 'Cancel event').click();
    await expect(guest.getByText('Event cancelled', { exact: true })).toBeVisible();
    await btn(guest, 'Back to Events').click();
    await expect(guest.getByText(/Event history · 1/)).toBeVisible();
    await btn(guest, 'Event preferences').click();
    await btn(guest, 'Clear event history').click();
    await btn(guest, 'Clear history').click();
    await expect(guest.getByText(/Event history · 1/)).toHaveCount(0);
    await btn(page, 'Back to Events').click();
    await expect(page.getByText(/Event history · 1/)).toBeVisible();
    const next = await create(page, 'draft', 'Sunday draft');
    await visit(next);
    await expect(name).toHaveValue('Jamie');
    await expect(btn(guest, 'Request a seat')).toBeEnabled();
    await guest.context().clearCookies();
    await guest.reload();
    await expect(name).toHaveValue('');
    await expect(btn(guest, 'Request a seat')).toBeDisabled();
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
  await btn(page, 'Record result').click();
  await btn(page, 'Override').click();
  await page.getByRole('dialog', { name: 'Override result' }).locator('input[name=b]').fill('1');
  await btn(page, 'Record result').click();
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
    await btn(friend, 'Not now').click();
    await expect(btn(friend, 'Add to calendar')).toHaveCount(0);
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
  await btn(page, 'Record booster').click();
  await btn(page, 'Start deck construction').click();
  await btn(page, 'Start round 1').click();
  await btn(page, 'Enter result').click();
  await btn(page, 'Record result').click();
  await btn(page, 'Finish event').click();
  await page.locator('#iacOk').click();
  await btn(page, 'Confirm return').click();
  await page.locator('#iacOk').click();
  await expect(page.getByText('Robin · Returned')).toBeVisible();
  await btn(page, '✓ Pack 1').click();
  await expect(page.locator('.le-print')).toHaveCount(5);
  await expect(page.locator('.le-print').first()).toContainText('Foil');
  await expect(btn(page, 'Record booster')).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.items.length)).toBe(0);
});

test('Casual Constructed is a scheduled meetup without tournament controls', async ({
  page,
}, info) => {
  await open(page);
  await expect(page.locator('#brandTitleInner')).toHaveText('Events');
  await shot(page, info, 'events');
  await page.locator('[data-le=constructed]').click();
  await expect(page.getByRole('radio', { name: 'Casual' })).toBeChecked();
  const dialog = page.locator('.le-dialog');
  await expect(dialog.locator('select[name=format]')).toHaveValue('commander');
  await expect(dialog.locator('[data-tournament]')).toBeHidden();
  await expect(dialog.getByText('Magic set')).toHaveCount(0);
  await dialog.locator('[name=place]').fill('Library');
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10) + 'T19:30';
  await dialog.locator('[name=date]').fill(date);
  await dialog.locator('[name=capacity]').fill('6');
  await shot(page, info, 'casual');
  await btn(page, 'Create event').click();
  const room = page.locator('#limitedBody');
  await expect(room).toContainText('Library');
  await expect(room).toContainText('Participants · 1 / 6');
  await expect(room).not.toContainText(/rounds|bracket|booster|standings/i);
  const download = page.waitForEvent('download');
  await btn(room, 'Add to calendar').click();
  const calendar = await readFile(await (await download).path(), 'utf8');
  expect(calendar).toContain('DESCRIPTION:Casual · Commander');
  expect(calendar).not.toContain('DTEND:');
  await btn(room, 'Settings').click();
  await expect(dialog.locator('[name=date]')).toHaveValue(date);
  await dialog.locator('[name=format]').selectOption('modern');
  await page.locator('.le-dialog [aria-label="Close"]').click();
  await expect(room.locator('h1')).toHaveText('Modern');
  await expect(page.locator('#brandTitleInner')).toHaveText('Modern meetup');
  await btn(page, 'Start event').click();
  await expect(room.getByText('Playing', { exact: true })).toBeVisible();
  await expect(room.locator('time')).toHaveCount(0);
  await btn(page, 'Finish event').click();
  await page.locator('#iacOk').click();
  await expect(room).toContainText('Finished');
  await expect(room).not.toContainText(/rounds|bracket|booster|standings/i);
});

test('Constructed event banner previews are saved on closing organizer settings', async ({ page }) => {
  await open(page);
  const card = { id: '076fb257-e7c3-455b-9eb3-5fc0cd228159', name: 'Sol Ring', set: 'lea' };
  await page.route('**/cards/search?*', (route) => route.fulfill({ json: { data: [card] } }));
  await page.locator('[data-le=constructed]').click();
  await btn(page, 'Create event').click();
  const banner = page.locator('#limitedBody .le-banner img');
  await expect(banner).toHaveAttribute('src', /art_crop\/front\/.*\.jpg$/);
  const original = await banner.getAttribute('src');
  const dialog = page.getByRole('dialog', { name: 'Event settings' });
  const preview = dialog.locator('.le-art-preview img');
  async function edit() {
    await btn(page, 'Settings').click();
    await dialog.locator('summary').getByText('Banner art').click();
  }
  await edit();
  await expect(preview).toHaveAttribute('src', original);
  await page.evaluate(() => {
    fetchRandomCotd = async () => ({ id: 'aaaa1111-2222-4333-8444-555555555555', name: 'Forest' });
  });
  await btn(dialog, 'Random card').click();
  await expect(preview).toHaveAttribute('src', /aaaa1111-/);
  await expect(banner).toHaveAttribute('src', original);
  await btn(dialog, 'Close').click();
  await expect(banner).toHaveAttribute('src', /aaaa1111-/);
  await edit();
  await expect(preview).toHaveAttribute('src', /aaaa1111-/);
  await dialog.getByLabel('Search card art').fill('Sol Ring');
  await btn(dialog, 'Sol Ring · LEA').click();
  await expect(preview).toHaveAttribute('src', new RegExp(card.id));
  await dialog.locator('[aria-label="Close"]').click();
  await expect(banner).toHaveAttribute('src', new RegExp(card.id));
  await page.reload();
  await expect(banner).toHaveAttribute('src', new RegExp(card.id));
});

test('Professional Commander assigns a timed pod and ranks its winner', async ({ page }, info) => {
  await open(page);
  await page.locator('[data-le=constructed]').click();
  await page.getByRole('radio', { name: 'Professional' }).check();
  const dialog = page.locator('.le-dialog');
  await dialog.locator('[name=format]').selectOption('standard');
  await expect(dialog.locator('[name=bracket]')).toBeHidden();
  await expect(dialog.locator('[name=bestOf]')).toBeVisible();
  await dialog.locator('[name=format]').selectOption('commander');
  await expect(dialog.locator('[name=bestOf]')).toBeHidden();
  await dialog.locator('[name=bracket]').fill('4');
  await dialog.locator('[name=rounds]').fill('1');
  await dialog.locator('[name=roundMinutes]').fill('60');
  await dialog.evaluate((el) => (el.scrollTop = 0));
  await shot(page, info, 'professional');
  await btn(page, 'Create event').click();
  await expect(page.locator('#limitedBody h1')).toHaveText('Commander · Bracket 4');
  await btn(page, 'Invite players').click();
  await dialog.locator('summary').getByText('Add guest').click();
  for (const name of ['Robin', 'Charlie', 'Drew']) {
    await page.getByLabel('Guest name').fill(name);
    await btn(page, 'Add guest').click();
    await expect(page.getByLabel('Guest name')).toHaveValue('');
  }
  await btn(page, 'Close').click();
  await btn(page, 'Start event').click();
  await expect(page.locator('#limitedBody h2').first()).toHaveText('Round 1 of 1');
  await expect(page.locator('#limitedBody time').first()).toHaveText(/(60|59):\d\d/);
  await shot(page, info, 'pod');
  await btn(page, 'Life Tracker').click();
  await expect(page.locator('#lifeTurnTime')).toHaveText(/\d\d:\d\d/);
  expect(await page.evaluate(() => state.life.players.map((p) => p.life))).toEqual([
    40, 40, 40, 40,
  ]);
  await page.locator('#lifeCogBtn').click();
  await page.locator('#lifeCogBtn').click();
  await expect(btn(page, 'Finish event')).toBeDisabled();
  await btn(page, 'Enter result').click();
  await page.getByLabel('Winner').selectOption({ label: 'Drew' });
  await btn(page, 'Record result').click();
  await btn(page, 'Finish event').click();
  await page.locator('#iacOk').click();
  await expect(page.getByText('Final standings', { exact: true })).toBeVisible();
  await expect(page.locator('.le-rank').first()).toContainText('1 · Drew');
  await expect(btn(page, 'Override')).toHaveCount(0);
  await shot(page, info, 'pod-final');
});

test('Professional guests confirm a changed bracket and can report a pod winner', async ({
  page,
  browser,
}) => {
  test.setTimeout(45000);
  await open(page);
  await page.locator('[data-le=constructed]').click();
  await page.getByRole('radio', { name: 'Professional' }).check();
  await btn(page, 'Create event').click();
  await expect(btn(page, 'Invite players')).toBeVisible();
  const code = await page.evaluate(() => limited.code);
  const guest = await browser.newPage({ serviceWorkers: 'block' });
  try {
    await markCurrentReleaseSeen(guest);
    await guest.route('**/*', (route) =>
      new URL(route.request().url()).origin === accountServer.base
        ? route.continue()
        : route.abort(),
    );
    await guest.goto(accountServer.base + '/g/draft-' + code);
    await expect(guest.getByText(/By joining, you confirm/)).toContainText('bracket 3');
    await guest.getByLabel('Your name', { exact: true }).fill('Jamie');
    await btn(guest, 'Request a seat').click();
    await expect(btn(page, 'Approve')).toBeVisible({ timeout: 8000 });
    await btn(page, 'Approve').click();
    await expect(btn(page, 'Start event')).toBeEnabled();
    await btn(page.locator('#limitedBody'), 'Settings').click();
    await page.locator('.le-dialog [name=bracket]').fill('2');
    await page.locator('.le-dialog [aria-label="Close"]').click();
    await expect(btn(page, 'Start event')).toBeDisabled();
    await btn(guest, 'Confirm my bracket 2 deck').click();
    await expect(btn(page, 'Start event')).toBeEnabled();
    await btn(page, 'Start event').click();
    await btn(guest, 'Enter result').click();
    await guest.getByLabel('Winner').selectOption({ label: 'Jamie' });
    await btn(guest, 'Submit result').click();
    await btn(page, 'Confirm result').click();
    await expect(page.locator('.le-rank').first()).toContainText('1 · Jamie');
  } finally {
    await guest.close();
  }
});
