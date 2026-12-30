// SPDX-License-Identifier: AGPL-3.0-or-later
import { CatalogV2FeedClient } from './catalog-v2.mjs?v=__DECKHAND_BUILD__';
const FEED = 'https://hanclinto.github.io/CollectorVisionCatalog/catalog-v2/catalog-feed-v2.json';
const KEY = 'milo1/scryfall/mtg';

export async function loadLocalScannerCatalog(
  modelHash,
  onProgress = () => {},
  { requireFresh = false } = {},
) {
  const cache = await globalThis.caches?.open('deckhand-local-scanner-feed-v1').catch(() => null);
  let freshFeed;
  const client = new CatalogV2FeedClient({
    fetchImpl: async (url) => {
      const target = new URL(url);
      if (
        target.origin !== 'https://hanclinto.github.io' ||
        !target.pathname.startsWith('/CollectorVisionCatalog/catalog-v2/')
      )
        throw new Error('Untrusted recognition catalog URL');
      let response;
      try {
        response = await fetch(url, {
          credentials: 'omit',
          cache: 'no-cache',
          signal: AbortSignal.timeout(120000),
        });
        if (!response.ok) throw new Error('Catalog download failed (' + response.status + ')');
      } catch (error) {
        if (!requireFresh && String(url) === FEED) {
          const cached = await cache?.match(FEED);
          if (cached) return cached;
        }
        throw error;
      }
      if (String(url) === FEED) {
        freshFeed = response.clone();
        const feed = await response.clone().json();
        const family = feed.families?.milo1;
        const embedding = family?.embedding;
        const rows = family?.catalogs?.['scryfall/mtg']?.rows;
        if (
          !embedding?.model?.endsWith('@' + modelHash) ||
          embedding.dimensions !== 128 ||
          embedding.dtype !== 'float16' ||
          embedding.byte_order !== 'little' ||
          embedding.layout !== 'row-major' ||
          !Number.isSafeInteger(rows) ||
          rows < 1 ||
          rows > 500000
        )
          throw new Error('The latest catalog requires a different recognition model.');
        return response;
      }
      const total = Number(response.headers.get('content-length')) || 0;
      if (total > 80 * 1024 * 1024) throw new Error('Recognition catalog asset is too large.');
      if (!response.body) return response;
      const reader = response.body.getReader();
      let loaded = 0;
      return new Response(
        new ReadableStream({
          async pull(controller) {
            try {
              const chunk = await reader.read();
              if (chunk.done) {
                controller.close();
                return;
              }
              loaded += chunk.value.byteLength;
              if (loaded > 80 * 1024 * 1024) {
                await reader.cancel();
                throw new Error('Recognition catalog asset is too large.');
              }
              onProgress(total ? loaded / total : 0, loaded, total);
              controller.enqueue(chunk.value);
            } catch (error) {
              controller.error(error);
            }
          },
          cancel(reason) {
            return reader.cancel(reason);
          },
        }),
        { status: response.status, headers: response.headers },
      );
    },
  });
  let catalog;
  try {
    catalog = await client.loadCatalog(KEY, { includeMetadata: true });
  } catch (error) {
    // A failed refresh must not invalidate the previous complete offline copy.
    if (requireFresh) throw error;
    const oldFeed = await cache?.match(FEED);
    if (!oldFeed) throw error;
    const fallback = new CatalogV2FeedClient({
      fetchImpl: (url) =>
        String(url) === FEED ? Promise.resolve(oldFeed.clone()) : Promise.reject(error),
    });
    catalog = await fallback.loadCatalog(KEY, { includeMetadata: true });
    freshFeed = null;
  }
  if (!catalog.embedding.model.endsWith('@' + modelHash) || catalog.dimension !== 128)
    throw new Error('Incompatible cached recognition catalog.');
  const saved = await client.cache?.get(catalog.version, KEY, true).catch(() => null);
  if (freshFeed && cache && saved) {
    const write = cache.put(FEED, freshFeed);
    if (requireFresh) await write;
    else await write.catch(() => {});
  } else if (requireFresh) throw new Error('Could not save the local scanner catalog.');
  onProgress(1, 0, 0);
  return catalog;
}
