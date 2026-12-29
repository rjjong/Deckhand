// SPDX-License-Identifier: AGPL-3.0-or-later
// Shared by server and local matching. Build a cheap row mask once per filter
// selection, then skip excluded rows before comparing embeddings.
const masks = new WeakMap();
export function scannerSetFiltersValid(value) {
  return (
    value === undefined ||
    (!!value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).every((key) =>
        ['excludeTheList', 'excludePromoSets', 'excludedSets', 'boosterSet'].includes(key),
      ) &&
      ['excludeTheList', 'excludePromoSets'].every(
        (key) => value[key] === undefined || typeof value[key] === 'boolean',
      ) &&
      (value.boosterSet === undefined ||
        (typeof value.boosterSet === 'string' && /^[a-z0-9]{2,10}$/.test(value.boosterSet))) &&
      (value.excludedSets === undefined ||
        (Array.isArray(value.excludedSets) &&
          value.excludedSets.length <= 1000 &&
          value.excludedSets.every(
            (code) => typeof code === 'string' && /^[a-z0-9]{2,12}$/.test(code),
          ))))
  );
}
export function scannerAllowedRows(catalog, value = {}, pool) {
  const filters = {
    boosterSet: value.boosterSet,
    excludeTheList: value.excludeTheList !== false,
    excludePromoSets: value.excludePromoSets !== false,
    excludedSets: [...new Set(value.excludedSets || [])].sort(),
  };
  const key = JSON.stringify(filters);
  let cache = masks.get(catalog);
  if (!cache) masks.set(catalog, (cache = new Map()));
  if (cache.has(key)) return cache.get(key);
  const excluded = new Set(filters.excludedSets);
  const allowed = Uint8Array.from(catalog.records, (record) => {
    const metadata = record.metadata || {};
    const code = String(metadata.set || '').toLowerCase();
    // A booster session replaces personal exclusions, including The List.
    // Unknown or newly released products fall back to their own set code.
    if (filters.boosterSet)
      return Number(pool ? pool.has(record.id.replace(/_back$/, '')) : code === filters.boosterSet);
    const name = metadata.set_name || '';
    if (excluded.has(code)) return 0;
    if (
      filters.excludeTheList &&
      (code === 'plst' || code === 'ulst' || /^The List(?:$| \()/i.test(name))
    )
      return 0;
    // Promo sets have their own names/codes. Do not exclude promo-marked
    // cards belonging to ordinary expansion sets (metadata.promo).
    if (filters.excludePromoSets && /\bPromos?\b/i.test(name)) return 0;
    return 1;
  });
  if (cache.size >= 32) cache.delete(cache.keys().next().value);
  cache.set(key, allowed);
  return allowed;
}
