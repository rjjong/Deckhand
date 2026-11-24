import { test, expect, prepare, seed, syncNow, link } from './helpers/accounts.mjs';

test('upgrading a device re-reads cloud-only history skipped by an older app revision cursor', async ({
  page,
}) => {
  await prepare(page);
  await link(page);
  await page.evaluate(async () => {
    const day = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    const key = collectionTrendRecordKey('__col:all', day);
    const response = await syncCall({
      op: 'sync',
      changes: { [key]: { t: 100, v: JSON.stringify([day, 42, 7]) } },
    });
    // An old app ignored the record but saved the server's new cursor.
    syncState().rev = response.rev;
    delete syncState().collectionTrendsVersion;
    localStorage.setItem(LS_PREFIX + 'collectionTrends', '{}');
    _collectionTrends = null;
    for (const name of Object.keys(syncMeta()))
      if (name.startsWith('collection-trend:')) delete syncMeta()[name];
    syncSaveMeta();
    syncSaveState();
  });
  await syncNow(page);
  const history = await page.evaluate(() => priceHistOf('__col:all'));
  expect(history).toHaveLength(1);
  expect(history[0].slice(1)).toEqual([42, 7]);
  expect(await page.evaluate(() => syncState().collectionTrendsVersion)).toBe(1);
});

test('collection history migrates, syncs across offline devices, refreshes an open graph and stays account-bound', async ({
  page,
  browser,
  context,
}) => {
  await prepare(page);
  await seed(page, 'Trend');
  const days = await page.evaluate(() => {
    const days = [4, 3, 2, 1, 0].map((ago) =>
      new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10),
    );
    state.collection.items[0].eur = 5;
    saveCollection();
    localStorage.setItem(
      LS_PREFIX + 'priceHist',
      JSON.stringify({
        '__col:all': [
          [days[0], 5],
          [days[1], 8, 2],
        ],
        '__col:__all__': [[days[1], 99, 99]],
        'trend card': [
          [days[0], 1],
          [days[1], 2],
        ],
      }),
    );
    localStorage.removeItem(LS_PREFIX + 'collectionTrends');
    _phist = null;
    _collectionTrends = null;
    return days;
  });
  await link(page);
  await syncNow(page);
  expect(await page.evaluate(() => priceHistOf('__col:all').slice(0, 2))).toEqual([
    [days[0], 5],
    [days[1], 8, 2],
  ]);
  const other = await browser.newContext();
  const outsider = await browser.newContext();
  try {
    const second = await other.newPage();
    await prepare(second);
    await link(second);
    expect(await second.evaluate(() => priceHistOf('__col:all').slice(0, 2))).toEqual([
      [days[0], 5],
      [days[1], 8, 2],
    ]);
    await second.evaluate(() => openCollectionStats());
    await expect(second.locator('#phOverlay main')).toHaveAttribute('aria-busy', 'false');
    await expect(second.locator('.collection-stats-summary strong')).toHaveText(['€10.00', '2']);
    await context.setOffline(true);
    await other.setOffline(true);
    await page.evaluate((day) => {
      const history = JSON.parse(localStorage.getItem(LS_PREFIX + 'collectionTrends'));
      history['__col:all'].push([day, 9, 2]);
      history['__col:all'].sort((a, b) => a[0].localeCompare(b[0]));
      localStorage.setItem(LS_PREFIX + 'collectionTrends', JSON.stringify(history));
      _collectionTrends = null;
      state.collection.items[0].qty = 3;
      saveCollection();
      clearTimeout(_syncTimer);
    }, days[2]);
    await second.evaluate((day) => {
      const history = JSON.parse(localStorage.getItem(LS_PREFIX + 'collectionTrends'));
      history['__col:blue'] = [[day, 3, 1]];
      localStorage.setItem(LS_PREFIX + 'collectionTrends', JSON.stringify(history));
      _collectionTrends = null;
      clearTimeout(_syncTimer);
    }, days[3]);
    expect(
      await page.evaluate(() =>
        Object.keys(syncPending()).some((key) => key.startsWith('collection-trend:')),
      ),
    ).toBe(true);
    await context.setOffline(false);
    await syncNow(page);
    await other.setOffline(false);
    await syncNow(second);
    await expect(second.locator('.collection-stats-summary strong')).toHaveText(['€15.00', '3']);
    await expect(second.locator('#phOverlay main')).toHaveAttribute('aria-busy', 'false');
    await syncNow(page);
    const expected = [
      [days[0], 5],
      [days[1], 8, 2],
      [days[2], 9, 2],
      [days[4], 15, 3],
    ];
    expect(await page.evaluate(() => priceHistOf('__col:all'))).toEqual(expected);
    expect(await second.evaluate(() => priceHistOf('__col:all'))).toEqual(expected);
    expect(await page.evaluate(() => priceHistOf('__col:blue'))).toEqual([[days[3], 3, 1]]);
    const stored = await page.evaluate(
      async () => (await syncCall({ op: 'sync', since: 0 })).changes,
    );
    expect(Object.keys(stored).filter((key) => key.startsWith('collection-trend:'))).toHaveLength(
      5,
    );
    expect(stored.priceHist).toBeUndefined();
    expect(Object.keys(stored).some((key) => key.includes('trend%20card'))).toBe(false);
    await second.reload();
    await expect.poll(() => second.evaluate(() => state.homeLoaded)).toBe(true);
    expect(await second.evaluate(() => priceHistOf('__col:all'))).toEqual(expected);
    const third = await outsider.newPage();
    await prepare(third);
    await link(third, 'other@example.test');
    expect(await third.evaluate(() => priceHistOf('__col:all'))).toEqual([]);
  } finally {
    await other.close();
    await outsider.close();
  }
});
