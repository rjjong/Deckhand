import { SignJWT } from 'jose';
import { openPreferencesEntry, openTool } from './helpers/navigation.mjs';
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
  await expect(page.locator('#accountPassword')).toHaveAttribute('minlength','10');
  await expect(page.locator('#accountConfirm')).toHaveAttribute('minlength','10');
  const signupPassword = 'ten-chars!';
  await page.locator('#accountPassword').fill(signupPassword);
  await page.locator('#accountConfirm').fill(signupPassword);
  await page.getByRole('button', {name:'Show password', exact:true}).click();
  await expect(page.locator('#accountPassword')).toHaveAttribute('type','text');
  await expect(page.locator('#accountConfirm')).toHaveAttribute('type','password');
  await page.getByRole('button', {name:'Hide password', exact:true}).click();
  await expect(page.locator('#accountPassword')).toHaveAttribute('type','password');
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
  await page.locator('#accountPassword').fill(signupPassword);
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
      signupPassword,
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
  await expect(page.locator('#accountPassword')).toHaveAttribute('minlength', '10');
  await expect(page.locator('#accountConfirm')).toHaveAttribute('minlength', '10');
  const newPassword = 'ten-chars!';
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

async function stubGoogle(context,accountServer) {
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
}

test('Deleting a linked account asks Google to disconnect without a sign-in prompt', async ({page,accountServer})=>{
  await page.route('**/api/account', route=>{
    const {op,code}=route.request().postDataJSON();
    expect(op).toBe('google-unlink');
    expect(code).toBe('a'.repeat(64));
    return route.fulfill({json:{ok:true,hint:'test-subject',clientId:'test-client'}});
  });
  await page.addInitScript(()=>{
    window.google={accounts:{id:{
      initialize(){},disableAutoSelect(){},
      revoke(id,done){done({successful:id==='test-subject'});}
    }}};
  });
  await page.goto(accountServer.base+'/api/google-login#unlink-'+'a'.repeat(64));
  await expect(page.getByRole('status')).toContainText('Google disconnected');
  await expect(page.locator('#return')).toBeHidden();
  expect(page.url()).not.toContain('unlink-');
});

test('Google Android handoff shows only the return button after sign-in', async ({page,context,accountServer})=>{
  await stubGoogle(context,accountServer);
  await page.goto(accountServer.base+'/api/google-login#android-'+'a'.repeat(64)+'-'+'b'.repeat(64));
  await expect(page.locator('#return')).toBeHidden();
  await page.getByText('Choose test account').click();
  await expect(page.locator('#return')).toBeVisible();
  await expect(page.locator('#return')).toHaveAttribute('href',/^com\.mtgdeckhand\.app\.preview:\/\/login\/google/);
  await expect(page.locator('#google')).toBeHidden();
  await expect(page.locator('#username')).toBeHidden();
  await expect(page.locator('#cancel')).toBeHidden();
});

test('Google signup preserves guest cards and uses an isolated popup', async ({page,context,accountServer}) => {
  await prepare(page);
  await seed(page, 'Google');
  await stubGoogle(context,accountServer);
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
  await page.locator('#feedbackImage').setInputFiles('icon-192.png');
  await expect(page.locator('#feedbackPreview img')).toBeVisible();
  await page.getByRole('button',{name:'Remove image'}).click();
  await expect(page.locator('#feedbackPreview')).toBeHidden();
  await page.locator('#feedbackImage').setInputFiles('icon-192.png');
  await expect(page.locator('#feedbackPreview img')).toBeVisible();
  const response = page.waitForResponse(r => r.url().endsWith('/api/feedback') && r.request().postDataJSON()?.image);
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
  if (!await page.evaluate(()=>isDesk())) {
    await page.evaluate(()=>switchPage('menu'));
    const trade = await page.locator('#tradeRow').boundingBox();
    const group = await page.locator('#pgRow').boundingBox();
    expect(trade.y - group.y - group.height).toBeGreaterThanOrEqual(10);
    await expect(page.locator('#menuSettings')).toHaveCSS('color','rgb(255, 255, 255)');
    for (const guild of ['rakdos','azorius']) {
      const expected = await page.evaluate(name=>{
        state.theme=name==='rakdos'?'dark':'light';
        state.guild=name;
        applyTheme();
        const sample=document.createElement('span');
        sample.style.color='var(--scheme-accent)';
        document.body.append(sample);
        const color=getComputedStyle(sample).color;
        sample.remove();
        return color;
      },guild);
      await expect(page.locator('#pgRow .hub-icon')).toHaveCSS('color',expected);
      await page.screenshot({path:'var/previews/menu-playgroup-'+guild+'.png'});
    }
    await page.evaluate(()=>switchPage('decks'));
  }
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
    await visitor.evaluate(()=>openPlaygroup(true));
    await visitor.getByRole('button',{name:'Go to Playgroup'}).click();
    await expect(visitor.locator('#pgSheet form input')).toBeVisible();
    await visitor.locator('#pgClose').click();
    await visitor.goto(accountServer.base+'/share?invite='+handle);
    await visitor.locator('#pgSheet').getByText('Add',{exact:true}).click();
    await expect(visitor.locator('#pgSheet')).toContainText('Sent requests');
    await page.evaluate(()=>openPlaygroup());
    await page.locator('#pgSheet').getByText('Accept',{exact:true}).click();
    await expect(page.locator('#pgSheet .pg-person')).toBeVisible();
    await page.locator('#pgAdd').click();
    await expect(page.locator('.pg-add-dialog input')).toBeVisible();
    await page.locator('.pg-add-dialog').getByText('Close',{exact:true}).click();
    await page.locator('#pgSheet .pg-toggle').click();
    await expect(page.locator('.pg-profile')).toContainText('Joined');
    await expect(page.locator('.pg-banner .pg-presence.online')).toBeVisible();
    await expect(page.locator('.pg-profile')).toContainText('No shared decks yet');
    await page.locator('#pgActions').click();
    await page.getByRole('button',{name:'Add nickname',exact:true}).click();
    await page.locator('#iapInput').fill('Tuesday friend');
    await page.locator('#iapOk').click();
    await expect(page.locator('.pg-profile-name')).toContainText('Tuesday friend');
    await page.locator('#pgActions').click();
    await page.getByRole('button',{name:'View wants',exact:true}).click();
    await expect(page.locator('.pg-wants')).toContainText('No cards wanted');
    await page.getByText('‹ Back to profile').click();
    await page.locator('#pgActions').click();
    await page.getByRole('button',{name:'Request trade',exact:true}).click();
    await visitor.locator('#pgClose').click();
    await expect(page.locator('#pgSheet')).toContainText('Waiting for your friend to accept');
    await visitor.evaluate(()=>refreshPlaygroup());
    await expect(visitor.locator('#inAppConfirm')).toContainText('invited you to trade');
    await visitor.locator('#iacOk').click();
    await expect(visitor.locator('.trade-page[data-room]')).toBeVisible();
    await expect(visitor.locator('.app-titlebar .trade-user')).toBeVisible();
    await expect(visitor.locator('.trade-page .trade-side')).toHaveCount(2);
    await expect(page.locator('.trade-page[data-room] .trade-add')).toContainText('Add card',{timeout:8000});
    await expect(page.locator('.trade-tabs button[data-trade-id]')).toHaveAttribute('aria-pressed','true');
    await page.locator('.trade-page .trade-add').click();
    await expect(page.locator('.trade-page input')).toBeVisible();
    await visitor.getByRole('button',{name:'Cancel trade',exact:true}).click();
    await expect(visitor.locator('.trade-page[data-room]')).toHaveCount(0);
    await expect(page.locator('#iacMessage')).toContainText('cancelled the trade',{timeout:12000});
    await expect(page.locator('#iacCancel')).toHaveCount(0);
    await page.locator('#iacOk').click();
    await expect.poll(()=>page.evaluate(async()=>!!(await groupCall('status')).cancellation)).toBe(false);
    // Opening a trade alert should prompt even if the request was dismissed in-app.
    await page.evaluate(async () => {
      const player=(await groupCall('list')).friends[0];
      await groupCall('trade',{action:'request',handle:player.handle});
    });
    await visitor.evaluate(()=>refreshPlaygroup());
    await expect(visitor.locator('#iacCancel')).toHaveText('Decline');
    await visitor.goBack();
    await expect(visitor.locator('#inAppConfirm')).toHaveCount(0);
    await visitor.evaluate(async () => {
      const request=(await groupCall('status')).trades[0];
      requestedTrade=request.id;
      await refreshPlaygroup();
    });
    await expect(visitor.locator('#iacCancel')).toHaveText('Decline');
    await visitor.locator('#iacCancel').click();
    await expect.poll(()=>visitor.evaluate(async ()=>(await groupCall('status')).trades.length)).toBe(0);
    await page.evaluate(()=>refreshPlaygroup());
    await expect(page.locator('#iacMessage')).toContainText('declined your trade request');
    await page.locator('#iacOk').click();
    await visitor.evaluate(()=>switchPage('decks'));
    await visitor.locator('#pgFolder').click();
    await expect(visitor.locator('#pgSheet')).toContainText('The Harbor');
    await expect(visitor.locator('#pgSheet .tile-bracket')).toHaveText('B2');
    if(await page.locator('#desktopTradePanel').count())await page.locator('#desktopTradeBack').click();
    await page.evaluate(()=>switchPage('decks'));
    await page.locator('.deck-tile[data-id]').first().evaluate(tile=>openDeckTileMenu(tile.dataset.id,tile));
    await page.locator('#tileMenuPop').getByText('Share type').click();
    await expect(page.locator('#deckTileEdit #deckShareType')).toHaveValue('friends');
    await page.locator('#deckTileEdit #deckShareType').selectOption('private');
    await page.locator('#deckTileEdit button[type=submit]').click();
    await expect(page.locator('#deckTileEdit')).toHaveCount(0);
    await syncNow(page);
    expect(await visitor.evaluate(async ()=>(await groupCall('list')).friends[0].decks)).toEqual([]);
  } finally {await visitor.close();}
});

test('Playgroup notifications register personal preferences and detach after the last opt-out',async ({page})=>{
  await prepare(page);
  await link(page);
  await page.evaluate(()=>{
    let subscription;
    Object.defineProperty(window,'Notification',{value:{
      permission:'default', async requestPermission(){return this.permission='granted';},
    },configurable:true});
    Object.defineProperty(window,'PushManager',{value:class {}, configurable:true});
    const reg={active:true,pushManager:{
      getSubscription:async()=>subscription,
      subscribe:async options=>{
        const endpoint='https://fcm.googleapis.com/fcm/send/'+crypto.randomUUID();
        const keys={auth:'a'.repeat(22),p256dh:'b'.repeat(87)};
        return subscription={options,toJSON:()=>({endpoint,keys}),unsubscribe:async()=>{subscription=null;}};
      },
    }};
    Object.defineProperty(navigator,'serviceWorker',{value:{getRegistration:async()=>reg},configurable:true});
  });
  await openTool(page,'settings');
  await page.locator('#notificationsRow').click();
  const choice=key=>page.locator('[data-pg-notice="'+key+'"]');
  const keys=['friends','comments','trades'];
  for(const key of keys)await expect(choice(key)).toBeChecked();
  await page.locator('#pgEnableDevice').click();
  await expect(page.locator('#pgEnableDevice')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>JSON.parse(registeredPayload||'{}').social||[])).toEqual(keys);
  for(const key of ['friends','comments','trades'])await choice(key).uncheck();
  expect(await page.evaluate(()=>enabledSocialNotices())).toEqual([]);
  await expect.poll(()=>page.evaluate(()=>registeredPayload)).toEqual('');
});

test('Playgroup profiles connect mutual friends without leaving the friend list',async({page,browser},info)=>{
  const hub=await browser.newPage({serviceWorkers:'block'});
  const other=await browser.newPage({serviceWorkers:'block'});
  try {
    async function signIn(client,email){
      await prepare(client);
      await link(client,email);
      return client.evaluate(async()=>(await groupCall('status')).me.handle);
    }
    const mine=await signIn(page,'first@example.test');
    const center=await signIn(hub,'center@example.test');
    const third=await signIn(other,'third@example.test');
    for(const [client,handle] of [[page,mine],[other,third]]){
      await client.evaluate(handle=>groupCall('request',{handle}),center);
      await hub.evaluate(handle=>groupCall('accept',{handle}),handle);
    }
    async function showFriends(client){
      await client.evaluate(()=>openPlaygroup());
      await client.locator('.pg-person').first().click();
      await client.locator('#pgActions').click();
      await client.locator('.pg-friend-count').filter({hasText:'2 friends'}).click();
      const list=client.locator('.pg-connections');
      await expect(list.locator('.pg-row')).toHaveCount(2);
      await expect(list.getByText('You',{exact:true})).toBeVisible();
      return list;
    }
    const list=await showFriends(page);
    const add=list.getByRole('button',{name:'Add friend'});
    await expect(add).toHaveCount(1);
    await expect(list).toContainText(third);
    await mkdir('var/previews',{recursive:true});
    await page.screenshot({path:'var/previews/connections-'+info.project.name+'.png',animations:'disabled'});
    await add.click();
    await expect(list.getByText('Request sent')).toBeVisible();
    const theirs=await showFriends(other);
    await theirs.getByRole('button',{name:'Accept'}).click();
    await expect(theirs.getByText('Friends',{exact:true})).toBeVisible();
    await list.getByRole('button',{name:'Close'}).click();
    await page.getByText('‹ Back to profile').click();
    await page.getByRole('button',{name:'Back to Playgroup'}).click();
    await expect(page.locator('.pg-person')).toHaveCount(2);
  }finally{await hub.close();await other.close();}
});
