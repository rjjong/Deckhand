/* Deckhand — service worker
   Strategy:
   - The page and startup bundles: the network gets SHELL_WAIT ms to answer, then the
     cached copy wins and the download finishes in the background. A quick
     line still serves the newest deploy at once; a slow one no longer holds
     the launch hostage behind a ~430 kB download.
   - Other shell files (icons, manifest): network-first with cache fallback.
   - Fonts + Scryfall card images: cache-first (they never change for a given
     URL), keeping repeat browsing fast and cheap.
   - Scryfall API responses are NOT cached — searches and prices stay live. */
// Replaced by the frontend build, including changes to HTML, JS, CSS and icons.
const BUILD = '__DECKHAND_BUILD__';
const VERSION = 'deckhand-shell-' + BUILD;
// Card images and fonts survive app updates: this cache is deliberately
// NOT version-named, so activating a new version never wipes it.
const ASSETS = 'admiral-assets-v1';
// Runtime files are immutable within the pinned scanner bundle and survive app updates.
const SCANNER_ASSETS = 'deckhand-scanner-__DECKHAND_SCANNER_BUNDLE__-threads-v1';
// How long the page may wait for a fresh copy before the cached one wins.
// Long enough that a quick connection still serves the newest deploy at once,
// short enough that a slow one never holds the launcher's icon hostage.
const SHELL_WAIT = 1200;
const SHELL = ['./', './index.html', './assets/app.js?v=' + BUILD, './assets/app.css?v=' + BUILD, './assets/fonts/cinzel.ttf', './assets/images/deckhand-badge.webp', './assets/images/google-g.svg', './assets/images/oracle-symbols.svg', './runtime-config.js', './manifest.json', './icon-192.png', './icon-512.png', './icon-512-maskable.png', './assets/scanner/collectorvision/scanner.worker.mjs?v=' + BUILD, './assets/scanner/collectorvision/corner.worker.mjs?v=' + BUILD];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(url => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (e.data && e.data.type === 'GET_BUILD') e.ports[0]?.postMessage({ build: BUILD });
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('deckhand-') && k !== VERSION && k !== ASSETS && k !== SCANNER_ASSETS && k !== 'deckhand-local-scanner-feed-v1').map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // Live data must stay live
  if (url.pathname.startsWith("/android/")) return;
  if (url.hostname === 'api.scryfall.com') return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/g/draft')) return;
  // Access sign-in and sign-out must always reach the authentication proxy.
  if (url.pathname.startsWith('/cdn-cgi/')) return;
  // The weekly card database is streamed straight into IndexedDB, and that is
  // where the app reads it when offline. Caching it here only kept a second
  // copy of roughly 11 MB that nothing ever read back.
  if (/\.(jsonl|tsv)\.gz$/.test(url.pathname)) return;

  // Models and optional local catalog snapshots live in IndexedDB. Cache their
  // loaders and the ONNX runtime so restarting does not download WASM again.
  const scannerBase = '/assets/scanner/collectorvision/';
  if (url.origin === location.origin &&
      (url.pathname === scannerBase + 'assets/manifest.json' ||
       url.pathname.startsWith(scannerBase + 'vendor/') ||
       url.pathname === scannerBase + 'local-catalog.mjs' ||
       url.pathname === scannerBase + 'catalog-v2.mjs')) {
    e.respondWith((async () => {
      const cache = await caches.open(SCANNER_ASSETS);
      const cached = await cache.match(e.request);
      if (cached) return cached;
      const response = await fetch(e.request, { redirect: 'manual' });
      const type = response.headers.get('content-type') || '';
      const expected = url.pathname.endsWith('.wasm') ? /application\/wasm/
        : url.pathname.endsWith('.mjs') ? /javascript/ : /json/;
      if (response.ok && !response.redirected && expected.test(type)) {
        await cache.put(e.request, response.clone());
      }
      return response;
    })());
    return;
  }

  // Static, immutable assets: cache-first
  const isFont = url.hostname.includes('fonts.googleapis.com') || url.hostname.includes('fonts.gstatic.com');
  const isCardImage = url.hostname === 'cards.scryfall.io' || url.hostname.endsWith('.scryfall.io');
  if (isFont || isCardImage) {
    e.respondWith(
      caches.open(ASSETS).then(cache =>
        cache.match(e.request).then(hit => hit || fetch(e.request).then(res => {
          if (res.ok) cache.put(e.request, res.clone());
          return res;
        }))
      )
    );
    return;
  }

  // App shell: network-first, fall back to cache when offline.
  // The HTML shell and its separate JS/CSS bundles race the network against
  // the clock. Cached startup assets keep a slow connection from delaying
  // launch, while the live request refreshes the next launch in the background.
  if (url.origin === location.origin) {
    const isPage = e.request.mode === 'navigate';
    const isStartupAsset = /\/assets\/app\.(?:js|css)$/.test(url.pathname);
    e.respondWith(
      (async () => {
        const store = caches.open(VERSION);
        // Subresources must not follow an expired Access session to a login
        // page. In particular, never cache login HTML as a logo or JS bundle.
        const usable = res => res && res.ok && !res.redirected;
        const live = fetch(e.request, { redirect: isPage ? 'follow' : 'manual' }).then(async res => {
          if (usable(res)) {
            try { await (await store).put(e.request, res.clone()); } catch (err) {}
          }
          return res;
        });
        e.waitUntil(live.catch(() => {}));
        if (isPage || isStartupAsset) {
          const cached = await (await store).match(e.request, { ignoreSearch: !isStartupAsset })
                      || (isPage ? await (await store).match('./index.html') : null);
          if (cached) {
            const waited = await Promise.race([
              live.catch(() => null),
              new Promise(r => setTimeout(() => r('slow'), SHELL_WAIT))
            ]);
            if (waited && waited !== 'slow' && usable(waited)) return waited;
            live.catch(() => {});        // keep refreshing the cache in the background
            return cached;
          }
        }
        let response;
        try {
          response = await live;
          if (usable(response)) return response;
        } catch (err) {}
        const cached = await (await store).match(e.request, { ignoreSearch: !isStartupAsset })
                    || (isPage ? await (await store).match('./index.html') : null);
        return cached || response || Response.error();
      })()
    );
  }
});

self.addEventListener('push', event => {
  const data = event.data?.json();
  if (!['spoilers', 'wants', 'friends', 'comments', 'trades', 'events'].includes(data?.kind) || typeof data.body !== 'string') return;
  event.waitUntil(self.registration.showNotification(
    data.kind === 'events' ? 'Deckhand · Events' : data.kind === 'spoilers' ? 'Deckhand · Spoilers' : data.kind === 'wants' ? 'Deckhand · Wants' : 'Deckhand · Playgroup',
    { body: data.body, tag: 'deckhand-' + (data.eventCode || data.token || data.tradeId || data.kind), data: {token:data.token,tradeId:data.tradeId,eventCode:data.eventCode}, icon: './icon-192.png' },
  ));
});

self.addEventListener('notificationclick', (event) => {
  const tag = event.notification.tag;
  const code = event.notification.data?.eventCode;
  if (typeof code === 'string' && /^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
    event.notification.close();
    event.waitUntil(self.clients.openWindow('./?event=' + code));
    return;
  }
  const trade = event.notification.data?.tradeId;
  if (/^[a-f0-9-]{36}$/.test(trade)) {
    event.notification.close();
    event.waitUntil(self.clients.openWindow('./?go=playgroup&tradeRequest=' + trade));
    return;
  }
  const token = event.notification.data?.token;
  if (/^[a-f0-9]{24}$/.test(token)) {
    event.notification.close();
    event.waitUntil(self.clients.openWindow('./?go=playgroup&commentEvent=' + token));
    return;
  }
  if (['deckhand-friends','deckhand-comments','deckhand-trades'].includes(tag)) {
    event.notification.close();
    event.waitUntil(self.clients.openWindow('./?go=playgroup'));
    return;
  }
  if (tag !== 'deckhand-wants' && tag !== 'deckhand-spoilers') return;
  event.notification.close();
  event.waitUntil(self.clients.openWindow(tag === 'deckhand-spoilers' ? './?go=spoilers' : './?go=wants'));
});
