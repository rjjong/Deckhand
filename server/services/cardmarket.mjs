// Cardmarket publishes one Magic price guide per day. Keep a single compact
// snapshot across restarts and share the download between concurrent lookups.
const url = 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_1.json';
const fields = ['trend', 'avg1', 'avg7', 'avg30'];
const columns = [...fields, ...fields.map((key) => key + '-foil')];

export function createCardmarketGuide(fetchImpl, store, now = Date.now) {
  let snapshot,
    pending,
    retryAt = 0;
  async function refresh() {
    snapshot ??= await store.get('magic');
    if (snapshot?.expires > now() || now() < retryAt) return;
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error('guide');
      const { createdAt, priceGuides } = await response.json();
      if (
        !Number.isFinite(Date.parse(createdAt)) ||
        !Array.isArray(priceGuides) ||
        !priceGuides.length
      )
        throw new Error('guide');
      const prices = {};
      for (const row of priceGuides) {
        if (row.idCategory !== 1 || !Number.isSafeInteger(row.idProduct)) continue;
        prices[row.idProduct] = columns.map((field) =>
          Number.isFinite(row[field]) && row[field] > 0 ? row[field] : null,
        );
      }
      if (!Object.keys(prices).length) throw new Error('guide');
      snapshot = { prices, date: createdAt.slice(0, 10), expires: now() + 86400000 };
      await store.setJSON('magic', snapshot);
    } catch {
      retryAt = now() + 3600000;
    }
  }
  return async (id, foil) => {
    pending ??= refresh().finally(() => {
      pending = null;
    });
    await pending;
    if (!snapshot) return { status: 503, json: { error: 'guide_unavailable' } };
    const row = snapshot.prices[id];
    if (!row) return { status: 404, json: { error: 'unknown_product' } };
    const values = Object.fromEntries(
      fields.map((key, index) => [key, row[index + (foil ? 4 : 0)]]),
    );
    return { status: 200, json: { date: snapshot.date, ...values } };
  };
}
