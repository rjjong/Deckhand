import { SignJWT } from 'jose';
import { openPreferencesEntry } from './helpers/navigation.mjs';
import { test, expect, PASSWORD, prepare, seed, link, syncNow } from './helpers/accounts.mjs';
import { mkdir, readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { idOf } from '../../server/services/sync.mjs';

test('guest use is optional and clearly warns about local-only data', async ({ page }) => {
  await prepare(page);
  await seed(page, 'Guest');
  await expect(page.locator('.account-warning')).toContainText('not saved in the cloud');
  await page.reload();
  await expect.poll(() => page.evaluate(() => state.decksIndex[0]?.name)).toBe('Guest deck');
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  await expect(page.locator('.account-warning')).toContainText('keep your own backups');
  await expect(page.locator('#accountSheet')).toHaveCount(0);
  expect(await page.evaluate(() => ACCOUNT_OWNER)).toBeNull();
  expect(await page.evaluate(() => state.collection.items[0].qty)).toBe(2);
});

test('a guest can share a deck with a QR code and no name prompt', async ({ page, context }) => {
  await prepare(page);
  await seed(page, 'Guest share');
  await page.evaluate(() => {
    const deck = state.decksIndex[0];
    deck.author = 'Previous byline';
    openDeck(deck.id);
  });
  await page.locator('#menuBtn').click();
  await page.getByRole('button', { name: /Share deck/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Share deck', exact: true });
  await expect(dialog.getByRole('status')).toHaveText('Sharing anonymously');
  await expect(page.locator('#inAppPrompt')).toHaveCount(0);
  await expect(dialog.getByAltText('QR code for the shared deck')).toBeVisible();
  await expect.poll(() => dialog.locator('#deckShareQr').evaluate((img) => img.naturalWidth)).toBe(256);
  await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeVisible();
  const url = await dialog.getByLabel('Share link').inputValue();
  expect(url).toMatch(/\?deck=s[A-Za-z0-9_-]{22}$/);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await dialog.getByRole('button', { name: 'Copy link' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  const visitor = await context.newPage();
  await visitor.goto(url);
  await expect(visitor.locator('#sharedDeck')).toContainText('Guest share deck');
  await expect(visitor.locator('#sharedDeck .deck-title-subtitle')).toHaveText('Modern');
  await expect(visitor.locator('#sharedDeck')).not.toContainText('Previous byline');
  await visitor.close();
  await dialog.getByRole('button', { name: 'Close share dialog' }).click();
  await expect(dialog).toHaveCount(0);
});

test('signup, email verification and sign-in copy guest data into a private account', async ({
  page,
  context,
  accountServer,
}, info) => {
  await prepare(page);
  await seed(page, 'Signup');
  await page.locator('[data-account-open]').click();
  await page.locator('[data-account-mode="register"]').click();
  await page.locator('#accountEmail').fill('new@example.test');
  await page.getByLabel('Username').fill('Tidewalker');
  await page.locator('#accountPassword').fill(PASSWORD);
  await page.locator('#accountConfirm').fill(PASSWORD);
  await page.locator('#accountSubmit').click();
  await expect(page.locator('#accountStatus')).toContainText('check your inbox');
  await expect.poll(() => accountServer.messages.length).toBe(1);
  expect(await page.evaluate(() => ACCOUNT_OWNER)).toBeNull();
  await page.goto(accountServer.messages[0].url);
  await expect(page.locator('#accountSubmit')).toHaveText('Verify email');
  expect(page.url()).not.toContain('account-verify');
  await page.locator('#accountSubmit').click();
  await expect(page.locator('#accountStatus')).toContainText('Email verified');
  await page.locator('#accountEmail').fill('new@example.test');
  await page.locator('#accountPassword').fill(PASSWORD);
  await page.locator('#accountSubmit').click();
  await expect.poll(() => page.evaluate(() => syncState()?.last > 0).catch(() => false)).toBe(true);
  expect(await page.evaluate(() => state.decksIndex[0].name)).toBe('Signup deck');
  expect(await page.evaluate(() => state.collection.items[0].qty)).toBe(2);
  expect(await page.evaluate(() => lifeSavesAll()[0].id)).toBe('game-Signup');
  expect(
    (await context.cookies()).some(
      (cookie) => cookie.name === 'deckhand_session' && cookie.httpOnly,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      (password) => Object.values(localStorage).some((value) => value.includes(password)),
      PASSWORD,
    ),
  ).toBe(false);
  const backup = await page.evaluate(() => backupPayload());
  expect(Object.keys(backup.ls).every((key) => key.startsWith('admiral_app:'))).toBe(true);
  expect(JSON.stringify(backup)).not.toContain('syncState');
  await page.evaluate(() => {
    state.guild = 'dimir';
    applyTheme();
    switchPage('decks');
  });
  await expect(page.locator('#homeBtn .menu-alert')).toHaveCount(0);
  await openPreferencesEntry(page);
  await expect(page.locator('.menu-page, .settings-page')).toBeVisible();
  await expect(page.locator('#backupNote')).toHaveCount(0);
  if (await page.locator('#menuSettings').isVisible()) await page.locator('#menuSettings').click();
  await page.locator('#settingsAccount').click();
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('new@example.test');
  await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('readonly', '');
  await expect(page.locator('#accountSync, #accountLegacy, #accountUsernameForm')).toHaveCount(0);
  await expect(page.locator('#accountSheet .account-dialog > :last-child #syncLastLine')).toContainText(
    'Last synced:',
  );
  await expect(page.getByLabel('Username')).toHaveValue('Tidewalker');
  await page.getByLabel('Username').fill('Harbor Mage');
  expect(accountServer.storage.accounts.byEmail('new@example.test').username).toBe('Tidewalker');
  await page.setViewportSize({ width: 320, height: 480 });
  expect(
    await page
      .locator('#accountSheet .transfer-body')
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await expect(page.locator('#syncLastLine')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Restore backup' })).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#accountSheet')).toHaveCSS('opacity', '1');
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/account-profile-${info.project.name}.png` });
  await page.getByRole('button', { name: 'Close account' }).click();
  await expect(page.locator('#accountSheet')).toHaveCount(0);
  await page.evaluate(() => shareDeck(state.decksIndex[0]));
  const share = page.getByRole('dialog', { name: 'Share deck', exact: true });
  await expect(share.getByRole('status')).toHaveText('Sharing as Harbor Mage');
  const url = await share.getByLabel('Share link').inputValue();
  const snapshot = await page.evaluate((link) => decodeShareToken(new URL(link).searchParams.get('deck')), url);
  expect(snapshot.by).toBe('Harbor Mage');
  await share.getByRole('button', { name: 'Close share dialog' }).click();
  await expect(share).toHaveCount(0);
  await page.locator('#settingsAccount').click();
  await expect(page.getByLabel('Username')).toHaveValue('Harbor Mage');
  await page.getByLabel('Username').fill('');
  await page.goBack();
  await expect(page.locator('#accountSheet')).toHaveCount(0);
  await expect.poll(() => accountServer.storage.accounts.byEmail('new@example.test').username).toBe('Harbor Mage');
});

test('password recovery email changes the password and requires signing in again', async ({
  page,
  accountServer,
}) => {
  await prepare(page);
  await seed(page, 'Recovery');
  await link(page);
  await page.evaluate(() => openAccountSheet());
  await page.locator('[data-account-mode="forgot"]').click();
  await page.locator('#accountSubmit').click();
  await expect(page.locator('#accountStatus')).toContainText('check your inbox');
  await expect
    .poll(() => accountServer.messages.some((message) => message.kind === 'reset'))
    .toBe(true);
  const reset = accountServer.messages.findLast((message) => message.kind === 'reset');
  await page.goto(reset.url);
  await expect(page.locator('#accountSubmit')).toHaveText('Save new password');
  const newPassword = 'An entirely different long password!';
  await page.locator('#accountPassword').fill(newPassword);
  await page.locator('#accountConfirm').fill(newPassword);
  await page.locator('#accountSubmit').click();
  await expect(page.locator('#accountStatus')).toContainText('Password saved');
  await page.locator('#accountEmail').fill('owner@example.test');
  await page.locator('#accountPassword').fill(PASSWORD);
  await page.locator('#accountSubmit').click();
  await expect(page.locator('#accountStatus')).toContainText('incorrect');
  await page.locator('#accountPassword').fill(newPassword);
  await page.locator('#accountSubmit').click();
  await expect(page.locator('#accountEmail')).toHaveValue('owner@example.test');
  expect(await page.evaluate(() => state.decksIndex[0].name)).toBe('Recovery deck');
});

test('account switching keeps separate workspaces and never uploads another user’s decks', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Guest');
  await link(page, 'a@example.test');
  await page.evaluate(async () => {
    state.decksIndex[0].name = 'A private deck';
    await persistDeck(state.decksIndex[0]);
  });
  await syncNow(page);
  await page.evaluate(() => openAccountSheet());
  await page.locator('#accountLogout').click();
  await expect.poll(() => page.evaluate(() => ACCOUNT_OWNER).catch(() => undefined)).toBeNull();
  await expect.poll(() => page.evaluate(() => state.decksIndex[0]?.name)).toBe('Guest deck');
  // Guest data is included deliberately on a first sign-in, never another
  // account's private workspace. The original guest copy remains untouched.
  await link(page, 'b@example.test');
  expect(await page.evaluate(() => state.decksIndex[0].name)).toBe('Guest deck');
  await page.evaluate(async () => {
    state.decksIndex[0].name = 'B private deck';
    await persistDeck(state.decksIndex[0]);
  });
  await syncNow(page);
  expect(
    await page.evaluate(
      async () =>
        JSON.parse((await syncCall({ op: 'sync', since: 0 })).changes['deck:sync-Guest'].v).name,
    ),
  ).toBe('B private deck');
  await page.evaluate(() => openAccountSheet());
  await page.locator('#accountLogout').click();
  await expect.poll(() => page.evaluate(() => ACCOUNT_OWNER).catch(() => undefined)).toBeNull();
  await link(page, 'a@example.test');
  expect(await page.evaluate(() => state.decksIndex[0].name)).toBe('A private deck');
});

test('two devices merge independent records into the same account', async ({ page, browser }) => {
  await prepare(page);
  await seed(page, 'First');
  await link(page);
  await page.evaluate(async () => {
    state.guild = 'dimir';
    await persistSettings();
  });
  await syncNow(page);
  const second = await browser.newContext({
    viewport: page.viewportSize(),
    serviceWorkers: 'block',
  });
  try {
    const other = await second.newPage();
    await prepare(other);
    await seed(other, 'Second');
    await link(other);
    await expect.poll(() => other.evaluate(() => state.decksIndex.length)).toBe(2);
    expect(await other.evaluate(() => state.guild)).toBe('dimir');
    await syncNow(page);
    expect(
      await page.evaluate(() => state.collection.items.map((item) => item.name).sort()),
    ).toEqual(['First card', 'Second card']);
    expect(
      await page.evaluate(() =>
        lifeSavesAll()
          .map((game) => game.id)
          .sort(),
      ),
    ).toEqual(['game-First', 'game-Second']);
    await other.evaluate(() => {
      state.collection.items.find((item) => item.name === 'First card').qty = 7;
      saveCollection();
    });
    await syncNow(other);
    await syncNow(page);
    expect(
      await page.evaluate(
        () => state.collection.items.find((item) => item.name === 'First card').qty,
      ),
    ).toBe(7);
  } finally {
    await second.close();
  }
});

test('a failed initial upload is kept for retry and reports that cloud saving needs attention', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Retry');
  let fail = true;
  await page.route('**/api/sync', (route) =>
    fail ? route.fulfill({ status: 503, json: { ok: false, error: 'store' } }) : route.continue(),
  );
  // Sign-in is successful independently of the first data upload.
  const { ensureUser } = await import('./helpers/accounts.mjs');
  await ensureUser('retry@example.test');
  await page.evaluate(() => openAccountSheet('login'));
  await page.locator('#accountEmail').fill('retry@example.test');
  await page.locator('#accountPassword').fill(PASSWORD);
  await page.locator('#accountSubmit').click();
  await expect.poll(() => page.evaluate(() => syncState()?.err).catch(() => null)).toBe('store');
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Decks', exact: true })
    .click();
  await expect(page.locator('.account-warning')).toContainText('Cloud saving needs attention');
  expect(await page.evaluate(() => Object.keys(syncPending()).length)).toBeGreaterThan(0);
  fail = false;
  await page.evaluate(() => openAccountSheet());
  await expect(page.locator('#accountSyncIssue')).toContainText('could not connect');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#syncLastLine')).toContainText('Last synced:');
  await expect(page.locator('#accountSyncIssue')).toBeHidden();
  expect(await page.evaluate(() => syncState().err)).toBeNull();
});

test('migrating a previous sync code preserves an offline deletion', async ({
  page,
  accountServer,
}) => {
  await prepare(page);
  await seed(page, 'Legacy');
  const code = 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ',
    hash = idOf(code);
  accountServer.storage.sync.create(hash);
  accountServer.storage.sync.exchange(hash, {
    since: 0,
    changes: {
      'deck:sync-Legacy': {
        t: 1,
        v: JSON.stringify({ id: 'sync-Legacy', name: 'Deleted while offline', cards: [] }),
      },
      'deck:server-only': {
        t: 1,
        v: JSON.stringify({ id: 'server-only', name: 'Still on the server', cards: [] }),
      },
    },
  });
  await page.evaluate(async (code) => {
    state._syncSt = { protocol: 2, code, rev: 0, sent: {}, last: 0 };
    syncSaveState();
    state.decksIndex = [];
    await deleteDeckStorage('sync-Legacy');
  }, code);
  await link(page);
  expect(await page.evaluate(() => state.decksIndex.map((deck) => deck.id))).toEqual([
    'server-only',
  ]);
  expect(
    await page.evaluate(
      async () => (await syncCall({ op: 'sync', since: 0 })).changes['deck:sync-Legacy'].del,
    ),
  ).toBe(1);
});

test('portable backup restoration updates the current account and excludes credentials', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Backup');
  await link(page);
  const backup = await page.evaluate(() => backupPayload());
  await page.evaluate(async () => {
    state.decksIndex[0].name = 'After the backup';
    await persistDeck(state.decksIndex[0]);
  });
  await syncNow(page);
  await page.evaluate(() => openAccountSheet());
  await page.locator('#restoreFile').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.locator('#inAppConfirm')).toContainText(
    'Restored records will sync to your account',
  );
  await page.locator('#iacOk').click();
  await expect
    .poll(() => page.evaluate(() => state.decksIndex[0]?.name).catch(() => null))
    .toBe('Backup deck');
  await expect.poll(() => page.evaluate(() => syncState()?.last > 0).catch(() => false)).toBe(true);
  expect(
    await page.evaluate(
      async () =>
        JSON.parse((await syncCall({ op: 'sync', since: 0 })).changes['deck:sync-Backup'].v).name,
    ),
  ).toBe('Backup deck');
});

test.describe('installed account workspace', () => {
  test.use({ serviceWorkers: 'allow' });
  test('the account workspace opens offline without a mandatory login', async ({
    page,
    context,
  }) => {
    await prepare(page);
    await seed(page, 'Installed');
    await link(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    const owner = await page.evaluate(() => ACCOUNT_OWNER);
    await context.setOffline(true);
    await page.reload();
    await expect.poll(() => page.evaluate(() => state.decksIndex[0]?.name)).toBe('Installed deck');
    expect(await page.evaluate(() => ACCOUNT_OWNER)).toBe(owner);
    expect(await page.evaluate(() => state.collection.items[0].qty)).toBe(2);
    await expect(page.locator('#accountSheet')).toHaveCount(0);
    await context.setOffline(false);
    await page.evaluate(() => accountRefresh());
    await syncNow(page);
  });
});

test('a changed session token refreshes automatically and resumes pending sync', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Session');
  await link(page);
  await page.evaluate(async () => {
    accountSession.csrf = 'obsolete-csrf';
    state.decksIndex[0].name = 'Saved after session refresh';
    await persistDeck(state.decksIndex[0]);
    await syncRun('manual');
  });
  await expect.poll(() => page.evaluate(() => syncState().err)).toBeNull();
  const saved = await page.evaluate(
    async () =>
      JSON.parse((await syncCall({ op: 'sync', since: 0 })).changes['deck:sync-Session'].v).name,
  );
  expect(saved).toBe('Saved after session refresh');
});

test('Google signup preserves guest cards and uses an isolated popup', async ({page,context,accountServer}) => {
  await prepare(page);
  await seed(page, 'Google');
  await context.exposeFunction('testCredential', (nonce) =>
    new SignJWT({ nonce, name: 'Google player', email: 'tester@gmail.com', email_verified: true })
      .setProtectedHeader({ alg: 'RS256' }).setSubject('test-id').setIssuedAt()
      .setIssuer('https://accounts.google.com').setAudience('test-client')
      .setExpirationTime('5m').sign(accountServer.privateKey));
  await context.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `window.google = { accounts: { id: {
      initialize(options) { this.options = options },
      renderButton(el) {
        el.innerHTML = '<button>Choose test account</button>';
        el.onclick = async () => this.options.callback({credential: await testCredential(this.options.nonce)});
      }
    } } }`,
  }));
  await page.locator('[data-account-open]').click();
  await expect(page.locator('#accountGoogle')).toBeVisible();
  await page.locator('[data-account-mode="register"]').click();

  const windowOpened = context.waitForEvent('page');
  await page.locator('#accountGoogle').click();
  const popup = await windowOpened;
  await popup.getByText('Choose test account').click();
  await expect.poll(() => page.evaluate(() => accountSession?.user?.googleLinked && syncState()?.last > 0).catch(() => false)).toBe(true);
  expect(await page.evaluate(() => accountSession.user.username)).toBe('Google player');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(await page.evaluate(() => state.decksIndex[0].name)).toBe('Google deck');
  expect(await page.evaluate(() => state.collection.items[0].qty)).toBe(2);
});

test('large portable backups fit beside a previous account and export as plain JSON', async ({page}) => {
  await prepare(page);
  await link(page);
  const backup = await page.evaluate(() => {
    localStorage.setItem('deckhand_user:previous:collection', 'x'.repeat(3900000));
    const backup = backupPayload();
    backup.ls['admiral_app:collection'] = JSON.stringify({
      items: Array.from({length: 2400}, (_, i) => ({
        name: 'Test card ' + i, set: 'tst', cn: String(i), qty: 1, cond: 'NM',
      })),
      binders: [],
    });
    backup.ls['admiral_app:priceHist'] = JSON.stringify({ history: 'x'.repeat(1400000) });
    return backup;
  });
  await page.evaluate(() => openAccountSheet());
  await page.locator('#restoreFile').setInputFiles({
    name: 'portable.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page.locator('#iacOk').click();
  await expect.poll(() => page.evaluate(() =>
    state.collection.items.length === 2400 && syncState()?.last > 0 && !syncState().err
  ).catch(() => false), {timeout: 15000}).toBe(true);
  expect(await page.evaluate(() => JSON.parse(backupPayload().ls['admiral_app:collection']).items.length)).toBe(2400);
  expect(await page.evaluate(() => localStorage.getItem('deckhand_user:previous:collection').length)).toBe(3900000);
});

test('quota failure rolls back the collection, deck store and account sync', async ({page}) => {
  await prepare(page);
  await seed(page, 'Before');
  await link(page);
  await page.evaluate(() => {
    const backup = backupPayload();
    delete backup.ls['admiral_app:deck:sync-Before'];
    backup.ls['admiral_app:collection'] = '{"items":[],"binders":[]}';
    backup.ls['admiral_app:oversized'] = 'x'.repeat(6000000);
    restoreFromFile(new Blob([JSON.stringify(backup)]));
  });
  await page.locator('#iacOk').click();
  await expect(page.getByText(/Not enough browser storage/)).toBeVisible();
  expect(await page.evaluate(() => syncState()?.accountId === ACCOUNT_OWNER)).toBe(true);
  await page.reload();
  await expect.poll(() => page.evaluate(() => state.decksIndex[0]?.name)).toBe('Before deck');
  expect(await page.evaluate(() => state.collection.items[0]?.name)).toBe('Before card');
});

test('signed-in feedback sits above changelog and submits from settings', async ({ page }) => {
  await prepare(page);
  const settings = async () => {
    await openPreferencesEntry(page);
    if (await page.locator('#menuSettings').isVisible()) await page.locator('#menuSettings').click();
    await expect(page.locator('#settingsChangelogRow')).toBeVisible();
  };
  await settings();
  await expect(page.locator('#settingsFeedbackRow')).toBeHidden();
  await link(page);
  await settings();
  await expect(page.locator('#settingsFeedback + .settings-changelog')).toBeVisible();
  await page.locator('#settingsFeedbackRow').click();
  await page.locator('#feedbackKind + .nsel-btn').click();
  await page.locator('#nselPop').getByRole('button', { name: 'Feedback', exact: true }).click();
  await page.locator('#feedbackMessage').fill('Test feedback');
  await page.getByRole('button', {name:'Send',exact:true}).click();
  await expect(page.locator('#feedbackTitle')).toBeFocused();
  await page.locator('#feedbackTitle').fill('Test title');
  await page.locator('#settingsCategoryDialog').screenshot({path:'var/previews/feedback-' + test.info().project.name + '.png'});
  const response = page.waitForResponse(r => r.url().endsWith('/api/account') && r.request().postDataJSON()?.op === 'feedback');
  await page.getByRole('button', {name:'Send',exact:true}).click();
  expect((await response).status()).toBe(201);
  await expect(page.locator('#feedbackForm')).toHaveCount(0);
});

test('compressed .bak downloads restore directly and reject damaged data', async ({ page }) => {
  await prepare(page);
  await seed(page, 'Café');
  await page.evaluate(() => openAccountSheet());
  const pending = page.waitForEvent('download');
  await page.locator('#bkSave').click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.bak$/);
  const buffer = await readFile(await download.path());
  const json = gunzipSync(buffer);
  expect(buffer.length).toBeLessThan(json.length);
  expect(JSON.parse(json).decks[0].name).toBe('Café deck');
  const file = { name: download.suggestedFilename(), mimeType: 'application/octet-stream', buffer };
  await page.locator('#restoreFile').setInputFiles({ ...file, buffer: buffer.subarray(0, -8) });
  await expect(page.getByText(/Could not read the backup/)).toBeVisible();
  await expect(page.locator('#inAppConfirm')).toHaveCount(0);
  await seed(page, 'Changed');
  await page.locator('#restoreFile').setInputFiles(file);
  await expect(page.locator('#inAppConfirm')).toContainText('1 deck');
  await page.locator('#iacOk').click();
  await expect.poll(() => page.evaluate(() => state.decksIndex[0]?.name).catch(() => null)).toBe('Café deck');
  expect(await page.evaluate(() => state.collection.items[0].name)).toBe('Café card');
});

test('Playgroup invitation, shared folder and deck privacy', async ({page,browser,accountServer})=>{
  await prepare(page);
  await link(page);
  await page.evaluate(()=>openModal('newdeck'));
  await expect(page.locator('#deckShareType')).toHaveValue('friends');
  await page.locator('#newDeckName').fill('The Harbor');
  await page.locator('#createBtn').click();
  await expect(page.locator('#builderBody')).toBeVisible();
  await syncNow(page);
  const handle=await page.evaluate(async ()=>(await groupCall('status')).me.handle);
  const visitor=await browser.newPage({serviceWorkers:'block'});
  try {
    await prepare(visitor);
    await link(visitor,'visitor@example.test');
    await visitor.goto(accountServer.base+'/share?invite='+handle);
    await visitor.locator('#pgSheet').getByText('Add',{exact:true}).click();
    await expect(visitor.locator('#pgSheet')).toContainText('Sent requests');
    await page.evaluate(()=>openPlaygroup());
    await page.locator('#pgSheet').getByText('Accept',{exact:true}).click();
    await expect(page.locator('#pgSheet')).toContainText('Remove friend');
    await visitor.locator('#pgClose').click();
    await visitor.evaluate(()=>switchPage('decks'));
    await visitor.locator('#pgFolder').click();
    await expect(visitor.locator('#pgSheet')).toContainText('The Harbor');
    await page.locator('#pgClose').click();
    await page.evaluate(()=>openDeckSettings(state.activeDeckId));
    await page.locator('#deckShareType').selectOption('private');
    await syncNow(page);
    expect(await visitor.evaluate(async ()=>(await groupCall('list')).friends[0].decks)).toEqual([]);
  } finally {await visitor.close();}
});
