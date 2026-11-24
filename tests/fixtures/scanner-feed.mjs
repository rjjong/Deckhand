import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { scannerFixture } from './scanner-catalog.mjs';
export function scannerFeedFixture() {
  const snapshot = scannerFixture(),
    assets = new Map();
  const feedUrl =
    'https://hanclinto.github.io/CollectorVisionCatalog/catalog-v2/catalog-feed-v2.json';
  const asset = (name, bytes) => {
    const url = new URL('test/' + name, feedUrl).href;
    const body = gzipSync(bytes);
    assets.set(url, body);
    return { url, size: body.length, sha256: createHash('sha256').update(body).digest('hex') };
  };
  const { faceIndex, ...core } = snapshot.records[0];
  const base = {
    version: 1,
    rows: 1,
    source_updated_at: snapshot.sourceUpdatedAt,
    assets: {
      records: asset('records.gz', JSON.stringify({ ...core, metadata: null }) + '\n'),
      embeddings: asset('embeddings.gz', Buffer.from(snapshot.embeddings.buffer)),
    },
  };
  const feed = {
    checked_at: snapshot.sourceUpdatedAt,
    families: {
      milo1: {
        embedding: { ...snapshot.embedding },
        catalogs: {
          'scryfall/mtg': {
            public_name: snapshot.publicName,
            descriptor: snapshot.descriptor,
            source_updated_at: snapshot.sourceUpdatedAt,
            current_version: 1,
            rows: 1,
            base,
            updates: {},
          },
        },
      },
    },
  };
  return { feed, feedUrl, assets };
}
