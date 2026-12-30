## What this setup provides

- Node.js 24 and npm, managed per user by fnm.
- A project-specific Node version in `.node-version`.
- Reproducible dependency installs using `package-lock.json` and `npm ci`.
- A development SQLite database and read/write checks.
- A Docker Compose command for checking Node and SQLite inside a container.

The Node.js server provides `/api/...` routes for sync, AI assistance, news,
and Scryfall requests. Sync records and AI caches are stored in SQLite.
Open the hosted address below, not `index.html` directly.

## Start the app on this computer

```sh
cd ~/Projects/Deckhand
fnm use
npm ci
npm run data:sample
npm run dev
```

Open **http://localhost:3000**. Keep the terminal running; Ctrl+C stops it.
`npm run dev` restarts the backend when its source changes. Refresh the browser
after frontend edits. For a process without file watching, use `npm start`.
The health endpoint is http://localhost:3000/api/health.

### Frontend source organization

The old inline application has been separated into readable source files.
`index.html` contains metadata, the app root, and references to the built assets.
Edit the sources below; `public/` contains generated output and is ignored by Git.

```text
index.html                  HTML shell
src/
  app/                      Routing, navigation, history, and startup
  core/                     Shared state, formats, deck storage, card rules
  services/                 Scryfall, local card library, sync, English text helpers
  ui/                       Reusable controls, dialogs, card sheets, icons
  pages/                    Page markup and event handlers, grouped by tab
    home/  menu/  settings/  decks/  decklist/  collection/
    search/  inspiration/  spoilers/  trade/  judge/  draft/  life/
    references/             Format rules and ban lists
  features/                 Release notes, combos, pricing, playtesting, related tools
  platform/                 PWA, desktop input, native bridge, sharing
styles/
  theme.css                 Color tokens and theme palettes
  pages/                    Base styles for pages and tools
  navigation.css            Shared title bar, bottom tabs, menu cards
  overrides/                Current viewport, Judge, Draft/Trade, dialog, Life styling
  desktop.css               Desktop presentation
assets/images/              Source image assets
scripts/frontend-sources.mjs Ordered source list and public assets
scripts/build-frontend.mjs   Frontend build and development watcher
server/services/            Sync, AI judge, and news handlers
shared/sync-records.cjs      Sync schema shared by the browser bundle and server
public/                     Generated website, bundles, and source maps
```

The build generates `public/index.html` and `public/sw.js` alongside the bundles.
Their content hash includes JS, CSS, the HTML/worker templates and shell assets;
bundle URLs and the shell cache share this build ID. Edit the root templates,
not their generated copies. No manual service-worker version bump is needed.

`src/platform/updates.js` checks for updates at launch, on return to the app,
on reconnect and every five minutes while visible. A different build refreshes
automatically at launch/return unless the user has begun interacting, has an
editor/dialog/game open, or a deck save is pending. An **Update ready — reload**
button remains available; it waits for those activities to finish. Offline
launches use the installed build. Updates delete old Deckhand shell caches,
preserving card images, fonts, localStorage and IndexedDB. Real worker update,
offline, edit-preservation and reload tests are in `tests/browser/pwa-updates.spec.mjs`.

For page changes, start with `src/pages/<page>/index.js`. Inspiration is split
into `browse.js`, `deck.js`, `themes.js`, `metagame.js`, and recommendation files.
Life has a landing page in `index.js`, its full-screen setup in `setup.js`, menus
in `menus.js`, counters in `table.js`, and game rules in `model.js`.
Collection's binder and add-card flows and the deck editor's statistics,
matchups, and editing actions have their own neighboring files.

Markup stays next to the page handlers as HTML template literals. The
`/* HTML */` comments let Prettier format those templates. Shared page-card
markup is in `src/ui/menu-cards.js`; common prompts and confirmations are in
`src/ui/dialogs.js`. Data access belongs in `src/services/` rather than in a
new page's markup function.

The build deliberately combines these files into one classic script. Existing
inline handlers and shared `state` retain their scope, and function declarations
keep their original hoisting behavior. This is a source-organization refactor,
not a conversion to isolated ES modules. The order in `frontend-sources.mjs`
preserves top-level initialization; add new files there and avoid casually
reordering existing entries. No production bundler or framework dependency is
required. Only the formatter is a development dependency.

CSS is combined in the same cascade order as before. Base styles come first,
followed by navigation and the current overrides. For recent mobile layout work,
start in `styles/overrides/`; keep reusable colors in `styles/theme.css`.
The source map attached to `assets/app.css` shows the originating stylesheet.

```sh
npm run dev          # Build, start Node/SQLite, watch frontend and backend
npm run build        # Generate public/ without starting the server
npm start            # Build and run without watching
npm run format       # Format frontend sources
npm run format:check # Check formatting without rewriting files
npm test             # Build and run backend/data checks
npm run test:mobile  # Build and run mobile + desktop browser checks
```

### Collection sorting and card details

Collection search reuses Search's `SORT_ICON` and `openCardSortMenu` presentation.
`src/pages/collection/sort.js` offers name, mana value and price in both directions.
Whole-collection and Wants sorting is session state; a real binder stores its choice
in `view.sort`/`view.sortDir` with its existing group selection. Legacy binder views
retain ascending name/mana and descending price defaults. Missing numeric data stays
last in both directions, with name tie-breaking. Sorting uses owned data and local
price/library caches without new upstream requests.

Binder group headings precede their card grids for every grouping mode. Color
groups use the card's own colors and split multicolored cards by exact combination,
normalizing WUBRG order so different input orders share the same group. Headings
show each color symbol, the color names and the owned copy count. Combinations
sort by color count and WUBRG order; colorless cards remain last.
Tap a heading to collapse or expand that group; the button supports keyboard
activation and exposes its expanded state. Choices stay in session state per
binder, grouping mode and group, surviving sorting, filtering and navigation.
Collapsing retains selections and counts. Card Details navigation skips cards
in collapsed groups.

The overview places Binders, Automatic folders and Unsorted headings before their
contents. Trade is available in every Collection title bar and in Menu. All cards
also offers collection value and history, and saved binders offer Edit.
`src/pages/collection/binder-settings.js` owns the full-screen, right-sliding editor
with a pinned header/footer and an independent scrolling body. Back cancels draft
changes; Save retains layout, icons and automatic routing rules. Binder tiles show
icons, names and totals without cover images, and no longer generate cover art.

Collection selection always displays its quantity, even for one card; while
selected, the normal Add button is hidden. Entering any folder, returning to the
overview, or switching tabs clears the selection. Total collection snapshots use
`__col:all` regardless of filters, retaining earlier `__col:__all__` history points
and allowing a zero total. The stats icon opens the existing price-history chart
with the current total and owned copy count.

`src/pages/collection/playing.js` derives the automatic `__playing__` folder from
owned collection quantities and nonproxy copies in decks (commanders, main deck,
and constructed sideboards). It allocates each owned copy once, preferring the
deck's printing, and keeps virtual rows tied to their actual collection item for
details navigation. The view never copies inventory or moves a card's binder.
The **In collection** link in Card Details counts all owned printings of a
card. Its popup groups copies by set, collector number, and foil status.
Deck locations use the same allocation as Playing. Android receives each
allocation on the Playing row in `playedBy`. When a deck uses part of a stack,
only the remainder is available in the binder or Unsorted.

Some older records assign the last copy in a binder to a physical deck with
the same card name. When their printings or finishes differ, card details
show both locations. Exact matches count once until a binder edit identifies
a separate copy. Viewing the card never writes inventory. Changing the printing
or finish from that binder saves the deck copy as unfiled inventory at its
previous printing and finish, and keeps the selected printing in the binder.
If the stack had spare copies, the reserved quantity is moved out of the
stack without increasing the total. Proxies and virtual decks use no stock.

Basic lands are outside collection and ownership tracking. `isCollectionBasicLand()`
uses the Basic Land type and known basic names for older records with no type line,
including snow-covered basics and Wastes. Nonbasic lands with basic land subtypes
remain tracked. `collectionTrackedItems()` excludes basics from collection/binder
views, values, CSV exports, ownership markers and scan counts without deleting
existing records from backups. Basic deck copies never create inventory or Wants;
old automatic proxy markers on basics are cleared. Collection imports/additions and
collection scans skip basics, while deck scans retain them in the physical deck.
Search/deck-scanner additions call `ensurePlayingOwnership` after validation,
reusing available inventory and creating only the shortfall among the newly added
copies. Existing decks are never backfilled merely by opening, loading or syncing.
`reconcilePlayingOwnership()` enforces one owned allocation or proxy status per
physical deck slot. It normalizes loaded/restored decks, deck writes, collection
changes and renders; sync defers reconciliation until all incoming pages finish.
Uncovered copies become proxies with `_playingMissing: true`, without increasing
inventory. That marker lets later inventory restore automatic proxies to owned
copies while leaving explicitly chosen proxies alone. The marker is preserved by
compact storage, backups and sync; explicit add/proxy actions clear it.

Deck copies persist `proxy` and the optional `_playingOwned` link through compact
storage, backups and account sync. Proxy choices live in single/multiple deck
pickers, pinned Search, the scan destination picker and deck Card Details.
Proxies remain deck cards for legality/counting but are excluded from Playing;
Wants shows all deck proxies, with quantities even
when another copy is owned. Switching an automatically registered copy to a proxy
removes only its linked inventory; reused owned copies remain. Acquiring a Wants
copy can fulfill a proxy without creating another owned copy. Deck tiles/list rows
identify proxies and keep physical/proxy stacks separate.

`src/ui/card-collection.js` supplies the shared quantity control and refreshes all
open counters whenever `saveCollection()` runs. Quantities include every printing
of the card. Collection-origin actions prefer the opened stack, preserving its
condition, foil and binder when re-adding at zero. Zero stacks leave the collection
without closing Card Details; object references keep navigation and late printing
responses tied to the correct item as array indices change.

Wants + opens the destination chooser directly, with decks that need the card
listed first, followed by binder choices.
Its larger preview opens the shared printing grid above the dialog. Picking a
printing updates only the pending acquisition and returns to the destination chooser;
choosing a deck fulfills one of its wanted slots and records the copy in the
collection. Choosing a binder or No binder commits one copy and fulfills a wanted
deck proxy.
Cancel/Back leave inventory and the Wants entry unchanged. Automatic rule conflicts
reuse the same dialog while retaining their remember-choice option.

`src/pages/collection/wants.js` provides name-keyed multi-selection by long-press,
Space, or Select all. The selection menu can fulfill the chosen deck's wanted
copies, add the displayed quantities to a binder, or dismiss selected Wants.
Selection clears on Back, folder/tab
navigation, and when filtering hides selected rows. Failed lookups stay wanted
and selected; cancelling the binder dialog makes no inventory changes.

Bulk dismissal removes manual wishes and marks existing proxy slots with
`_wantsDismissed`, keeping those deck cards and owned inventory intact. This flag
survives compact storage, printing changes, backups and account sync. Newly added
proxy copies are wanted again, and acquisition fulfills visible wanted proxies
before previously dismissed copies. Becoming owned clears the dismissal flag.

Single and multiple card additions to the collection, and the deck Card Details
Add to deck menu, use `cardTransferDialogHtml()` in `src/ui/menu-cards.js` and
`styles/overrides/card-transfers.css`. The centered dialogs have themed fields,
quantity controls and destination buttons, with a scrolling body between a fixed
heading and action row. Existing printing, condition, foil, binder and quantity
handlers are shared with the scanner; only the popup presentation changes.

Inspiration and Similar cards share a discovery row. Collection +/− buttons use
matching SVGs to keep both symbols centered. Card Details has no
Combos action. `src/ui/card-tags.js` opens the existing tag editor in a themed modal,
with visual-viewport sizing, scrolling, focus restoration and Back support. Global
tags save independently; deck-specific tag changes still schedule a deck save.

`attachSwipeNav` animates only the `main` viewport. Its outgoing clip excludes the
header, subtitle and navigation, and the chevrons remain inside the hero bounds.

### Trade history

Trade keeps its working cards, optional `partnerName` and the most recent 100
confirmed trades in the existing `trade` storage record. Account sync and full
backups carry that record without a separate protocol or credentials. Clear trade
resets only the draft. Confirmation copies the exact printings, quantities and
agreed prices into history; later price refreshes apply only to the working trade.
Double confirmation is guarded while binder choices resolve.
Card Details and the selection menu can add cards to Trade. Wants adds incoming
cards and Collection adds outgoing cards with their source binder and condition.
Confirming debits outgoing copies by printing and finish before adding incoming copies.

`src/pages/trade/history.js` owns the history model and full-screen, right-sliding
read-only page. Entries show the trader, confirmation time and expandable received/
given lists. The app header and bottom navigation stay fixed while its body
scrolls. The main Trade title bar opens history, the summary bar contains Confirm
and Clear, and tapping the other trader's heading opens the shared name dialog.

### App versions

Versions use **Major.Minor.Build**, starting at **2.0.0**. `version.json` is the
single source for the displayed version, backup metadata and `/version.json`.
Each `npm run build`, `npm run build:docker` or server deployment reserves one
new build number, even when the source is unchanged: `2.0.0`, `2.0.1`, `2.0.2`.
The first build after choosing a different major or minor starts at zero.

Choose major/minor explicitly:

```sh
npm run version:set -- 2.1   # Next build/deployment is 2.1.0
npm run version:set -- 3.0   # Next build/deployment is 3.0.0
```

Alternatively, edit the first two components of `version.json`'s `version`.
Keep `lastBuiltVersion`: it remembers the last assigned number, detects a change
of series and survives restarts/checkouts when committed with the source.
The build date is assigned automatically in UTC. Concurrent reservations are
serialized; failed build/deployment attempts can leave gaps, but numbers are
never reused within the current series.

`npm start`, `npm run dev`, automatic frontend watching and tests reuse the
assigned version. `npm run build -- --reuse-version` regenerates artifacts
without advancing it. Docker's internal build uses this option too: reserve the
version in the checkout with `npm run build:docker` instead of invoking
`docker compose build` or `docker compose up --build` directly. A deployment
reserves once before packaging, and its image build/startup reuse that version.
If Docker needs sudo, use `npm run build:docker -- --sudo`; only Docker runs as
root, so the version file remains owned by your development user.
Keep the updated `version.json` in your commits so another checkout continues
the counter. The content hash still controls service-worker cache updates.

The dev server rebuilds `src/`, `styles/`, and source image changes without
restarting SQLite. Refresh the page to see edits. Adding a file to the source
list restarts the backend through Node's watcher. JavaScript and CSS source maps
embed the original sources, so browser DevTools can show the actual source
filenames rather than only the combined assets.

Both normal server startup and the Docker image build generate the frontend.
The server exposes an explicit allowlist of public assets; backend source,
`.env`, database files, and arbitrary paths remain inaccessible. The Node.js
server supplies its dynamic `runtime-config.js`, API routes, and SQLite storage.

The browser can still display its cached offline shell when this server stops.
That does not keep `/api/...` running: `ERR_CONNECTION_REFUSED` at localhost
means the local server needs to be started again. Use `npm run dev` in this
checkout and keep that terminal running. The app shows a Server offline
indicator, pauses API requests, and checks `/api/health` every twelve seconds
until the server returns. Service-worker update failures are handled while
offline. Menu has an Install app card above Settings. It opens the browser's
install prompt when available, or themed manual instructions (including Safari
on iPhone/iPad). HTTP LAN addresses show an HTTPS requirement instead. The card
is hidden when running as an installed web app or in the native Android app.

Only download the sample once, or when deliberately refreshing it. It requests
30 named cards in one Scryfall call, with a 512 KiB response limit. It writes
about 4.3 KB of compressed card data plus small manifests to `var/data-sample`.
It downloads no images, complete bulk databases, prices, or scanner fingerprints.
`data:sample` always writes to `var/data-sample`, even when the server uses
a different library directory.
The server never downloads missing data automatically. Images and live card
searches still use the original online APIs as you use the app.

The sample is deliberately incomplete: local recommendations, scanner data,
metagame data, and offline coverage are limited. It is marked `sample: true`;
it cannot replace the full Commander ban list or claim to contain all rulings.
Normal online rules lookups remain available. Full offline coverage is not
part of the small sample setup.

### Full card library on this development PC

The local `.env` now selects `DATA_DIR=./var/data-library`. It contains the
complete supported Oracle card catalogue (one printing per distinct card) and
official rulings: 33,822 cards and 79,706 rulings at the first download, about
9.6 MiB of compressed files. Card images still load as needed. Digital-only
and unsupported non-playable layouts are excluded by the app's existing trimmer.

```sh
npm run data:library
```

`npm run data:download` is an alias for this full-library command. Both download
the official source files, trim them, and stage the result before publishing.
No full source dump is retained on disk. The browser can ingest the served
cache into IndexedDB through its automatic background update checks.
Additional function tags, combo catalogues, and scanner fingerprints are not
included in this card/rulings cache. Restart the server after changing DATA_DIR.

To switch back to the sample, set `DATA_DIR=./var/data-sample` in `.env`.

### Mobile navigation

The logo at the top left opens Menu. Its cards provide the life tracker, draft
tools, the AI judge, format rules, and ban lists. Settings is in the title bar. The life
tracker is also available from the Life tab in the bottom navigation.
The interface is English-only; previous Dutch preferences fall back to English.
First startup opens the chosen page directly without a guided introduction.
Settings contains Account & Sync, Startup page, Card scanner, Dice theme,
Collection, Color scheme, Clear trade history, Clear Life Tracker
history, Spoiler notifications, signed-in feedback and Version & changelog.

Spoiler notifications are off by default. Opting in records a silent baseline
from `/api/spoilers`, which uses the shared Scryfall cache and request budget.
The browser checks for changes every 30 minutes while running and on return
when a check is due. It records viewed and notified card identities in local
workspace storage, using the Oracle ID when available to group alternate art.
Device notifications open `?go=spoilers`. Without permission, Deckhand shows
alerts in the app. Disabling alerts clears the baseline on this device.

Deck Actions contains each deck's house rules and Commander sideboard preference.
These settings are stored and synced with the deck.
The Account & Sync popup downloads gzip-compressed portable JSON with a
`.bak` extension. Restore detects gzip by its header and also accepts existing
plain JSON files. Browsers without native gzip streams and backups larger than
256 MiB uncompressed use plain `.json` downloads. Compression provides no encryption.
Scan cards is a startup choice for collection scanning; closing its camera returns
to Collection. Launcher shortcuts, shared cards/decks, incoming shares and account
verification/recovery links take precedence and do not request camera access.
Collection's Hide binder and folder prices preference hides only tile totals,
preserving card counts and individual card prices. It persists with the other
app preferences and syncs as `setting:hideCollectionFolderPrices`.
Clear trade history requires confirmation, keeps the current trade and collection,
and saves the cleared history through the existing trade sync record. Clearing
Life Tracker history removes event logs from the current and saved games on the
device. It preserves saved games, life totals, and counters. Settings
shows changelog entries from the installed version's major release; older notes
remain in the source for update notices. Account & Sync opens from Settings.
Data sources and its manual refresh/download controls have been removed from the
user interface. Library and catalogue updates continue automatically. Scan cards
opens from Collection and binder + menus. Tapping any main
page title returns home. The five labeled bottom tabs are Decks,
Collection, Search, Inspiration, and Life. Life opens a menu with new-game,
resume, and restore actions. A deck's title bar has its name and a Deck actions
button; renaming lives in that menu. Device/browser Back continues to navigate
the existing history.
Deck names are limited to 99 characters in create, import, and rename fields,
and normalized on load/save, including copies and synced decks.
The bottom navigation is 60px tall, with 50px tab targets and additional space
for the device's bottom safe area. Search toolbars sit directly below the
measured title bar, including when its height changes.

Main pages, overlays, card details, and filter screens use `appTitlebarHtml()`
and `.app-titlebar`. `styles/overrides/headers.css` owns their shared 64px height
(plus the top safe area), spacing, title font, theme ink, and full-width 1px darker
bottom border, without a shadow. There are no page-specific borderless or shorter
title bars. `overlayCapHtml()` supplies the menu logo and home action for tool
pages; subtitles sit below the header. Titles fit inside a separate text span to
keep button height from incorrectly shrinking the lettering.

Search's filter icon opens advanced search full screen from the right.
Spoilers uses the same icon at the top right of its title bar, opening its
own filters with the same full-screen slide, reset, and floating apply action.
Name, set, type, colors, and rarity filters remain available.
Its fields scroll beneath a centered title and borderless back/reset icons.
A round yellow search button stays fixed at the bottom right; the final fields
can scroll clear of it. Property info buttons are omitted. Back returns to
Search and retains the filters; Reset clears them.
Format Rules and Ban Lists open dedicated pages from Menu.
All main pages, including Menu and Settings, scroll within a content viewport
ending above the bottom tabs. Search, sort, set-selection, and deck controls
stay below the title bar; the viewport starts beneath the lowest visible
control bar. Decks and Collection have full-width search bars within their
scrolling content. Decks has its list/tile view toggle beside the search input;
Collection keeps the binder view toggle inside its advanced filters.
Deck pages keep their tabs and deck search pinned below the title. The scrolling
overview places commander/partner cards on the left, with format, Commander bracket
estimate, issue review, and description on the right. Constructed decks omit the
commander area and bracket. Game logging stays in Deck Log. The Cards toolbar
contains the deck count, an estimated value, and the Tiles/Stacks/List dropdown.
Sorting is available next to the deck search field.
The game-log form reuses the themed transfer-dialog header and controls, with
a scrolling body and pinned Save action. Its styles live in
`styles/overrides/game-log.css`; dropdowns read from the top, and form values
survive local redraws. The castability summary vertically centers its text
beside the percentage.
Stats mana-curve bars and color-distribution controls return to Decklist with
their criteria applied through Advanced Filters. Mana-value filters retain the
curve's land exclusions and 6+ bucket; color matching distinguishes identity,
cost symbols, and mana production. These choices remain editable in the filter
panel. A chart selection replaces earlier search/filter criteria so the list
shows the selected group. Stats has no combo section. Recent Changes and full
history use the same light button borders.
Promoting a card from the main deck or maybeboard refreshes the whole editor
after its details close, keeping commander artwork, partners, counts, and the
overview in sync while preserving the active search.
The yellow Add cards menu opens Search, Import cards, or the scanner for the
active deck. Deck Actions groups deck management, history and notes, and sharing.
Import deck is available from the Decks page, and Export deck is available in Deck
Actions. Card-type links in Stats jump directly to their deck groups. Deck filters
have their own header and scrolling content. On mobile they cover the deck's
search, tabs, and Add button.
The editor and navigation remain inert until the panel
closes; closing restores keyboard focus. These controls live in
`src/pages/decklist/controls.js`; deck styling lives in `styles/overrides/decklist.css`.
Collection filters use the shared full-screen panel that slides in from the
right, with reset/back controls and a floating search button. Collection's
Trade action is in the title bar and also available in Menu. The total
is omitted from the search bar; All cards exposes value and history through Stats.
`src/ui/search-fields.js` enhances page, popup, tag, and dropdown search
fields in place, retaining their input state and handlers. Their shared field
styles are in `styles/overrides/search-fields.css`. Pinned search surfaces use
the same viewport-aligned background fade as their pages, with the field surface
and outline painted above that fade.
Search viewports reserve equal scrollbar space on both sides to center their
fields and results. Page search icons use the same left padding as deck search.
Backup reminders live in Menu and put an exclamation badge on the logo until
the reminder is snoozed or a backup is saved.
The document stays still. Opening controls and refreshing lists preserve the
content position.
The smaller reset glyph balances the back chevron. Spoilers is a borderless
action in the Search title bar. Name suggestions open below their input and
fit above the navigation or on-screen keyboard.
When the random card is visible at the top of Search, pull down and release
to draw another card. Its refresh button sits below the image and also works
on desktop. Short or sideways gestures and cancelled pulls do not refresh.
Packages has been removed from Settings, Inspiration, Search, card actions,
and synchronization. Legacy local data is left untouched.

```sh
npm run test:mobile
```

Browser screenshots from these tests are saved under `var/previews`.

### Scrolling and Scryfall traffic

Pages open at the top. Search and sort controls are below the title bar;
advanced search opens its own full-screen panel, dropdowns open below their
controls, and lists read in their normal order.

The browser uses `/api/scryfall/...`. All Scryfall GETs and collection POSTs
share one server queue across tabs and devices, with at least 500ms between
request starts. Duplicate GETs and identical POSTs coalesce. Searches and
autocomplete results are cached for 30 minutes; card details, collection POSTs,
sets and catalogues for 24 hours. Random cards bypass the response cache.
The bounded response cache (100 entries / 20 MiB), request counters and cooldown
are stored in SQLite and survive restarts. Downloaded card/rulings files also
remain on disk.

The server allows at most 600 upstream requests per UTC hour and 3,000 per UTC
day. Cache hits do not consume this budget and remain available during pauses.
On 403, 429 or an HTML/Cloudflare challenge, upstream requests stop: the default
pause is 15 minutes and grows after repeated refusals. Numeric and HTTP-date
Retry-After values are respected, with a minimum pause of one minute. Network,
server and invalid-response failures also pause upstream traffic. Redirects are
not followed, and card lookups reject destinations outside the configured API.

The browser shares the API cooldown through localStorage, including across
reloads, and stops queued GETs and POSTs. Price refreshes keep cached prices
after refusals without scheduling automatic retries. Collection repricing runs
at most once every 24 hours.

Collection prices come from Scryfall or the local card library. Movers compare
the two most recent observations for the same set, collector number and finish.
Name-only price caches are unsuitable for owned cards. The card history screen
also requests Cardmarket's public Magic price guide by product ID and finish.
The server caches one guide for 24 hours and retains the dated snapshot if
refresh fails. The 1-, 7- and 30-day averages cover overlapping windows.
Cardmarket links open only after an explicit click, with ten seconds
between opens to limit bursts of new pages. These are application safeguards,
not a published Cardmarket allowance or a guarantee against blocks. Other apps,
open Cardmarket pages and devices sharing your internet address can still
generate traffic. An existing block must expire or be resolved with the site;
repeatedly reloading the blocked page can extend a rate-limit block.

Unreleased-set probes, full tile-art prewarming, and random-card startup
prefetching are disabled for self-hosted sessions. Random cards use the local
library when it is loaded. Data-source refresh/download controls are not exposed to users.
Scryfall search 404s meaning no matches become a normal empty results list at
the local adapter; genuine missing named cards remain 404s.

Runtime configuration advertises available local data files. Missing prices,
tags, combos, and metagame datasets are skipped rather than fetched on startup.
No placeholder data is generated to pretend these optional datasets exist.

AI features require the local Ollama service; an unavailable model produces a
clear message while the relevant rules remain visible. The old feedback form, bundled Android APK, and web push
service have been removed. Phone installation uses the web app.

## Reach it from another device

By default the server listens only on this computer. For deliberate access
from your home network, put these settings in `.env`, then restart Node:

```dotenv
HOST=0.0.0.0
PORT=3000
```

Use `http://YOUR-COMPUTER-LAN-IP:3000` on your phone. Allow TCP port 3000 on
your local firewall if required. The computer must remain awake while testing.
Use the HTTPS deployment for public access; keep the development server on your LAN.
For private access away from home, use Tailscale Serve or your own VPN.
Phone camera scanning, service workers, and PWA installation need HTTPS;
plain LAN HTTP is suitable only for testing ordinary app features. Localhost
is treated as a secure origin on this computer.

Browser data is tied to the address: localhost, a LAN IP, and a future HTTPS
domain are different origins. Use the app's backup/restore tools or link your
test devices by signing into the same account. This server stores synced data in SQLite;
browser-only decks are not automatically copied to the server until sync is on.

## Local AI Judge

The Judge uses Ollama on your server.

The pinned default is `qwen3:4b-instruct-2507-q4_K_M`, a 2.5 GB text model chosen to leave room on a 4 GB GPU.
The runtime uses a 4096-token context and runs one inference at a time. Competing requests receive `503 busy` with `Retry-After: 10`.
The Judge streams readable progress over SSE while Ollama emits NDJSON tokens.
The browser keeps the explanation visible when the final ruling and validated
rule citations arrive. JSON cache hits and early errors remain compatible.
Leaving or clearing the Judge aborts the request and releases its model slot;
partial or failed responses are never cached as completed answers.
Inference has a 75-second deadline; a busy server returns a clear message rather than starting more concurrent models.
The Judge's defaults allow 10 new generations per account per UTC day (per browser/IP for guests), a 30-second cooldown between new questions, and 100 generations per UTC day across the server.
The browser displays server availability and the current policy, polling `GET /api/judge/status?device=…` every ten seconds only while the Judge is visible and idle. Polling stops in the rules browser, when hidden, or after leaving the page.
Cached rulings remain free and available during cooldowns, daily limits, and other players' requests. Busy/unavailable requests do not consume allowance. An accepted generation consumes one even if cancelled or its output fails validation. Quota checks and writes run inside the shared inference slot; counts and cooldown timestamps persist in SQLite. Verified session cookies bind usage to an account across devices; guests use their browser identifier. No account identifiers from request bodies are trusted.

The smaller model has less reasoning capacity than large hosted models. Judge answers remain grounded in tagged Oracle texts and selected rules; unsupported citations are removed and mark an answer uncertain.

For Docker:

```sh
npm run build:docker
docker compose up -d --no-build
docker compose exec ollama ollama pull qwen3:4b-instruct-2507-q4_K_M
```

For native development, install [Ollama](https://docs.ollama.com), pull the same model, and put these in `.env`:

```dotenv
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3:4b-instruct-2507-q4_K_M
OLLAMA_TIMEOUT_MS=75000
JUDGE_DAILY=10
JUDGE_GLOBAL=100
JUDGE_COOLDOWN_SECONDS=30
```

Compose sets its own private `http://ollama:11434` address and publishes no Ollama port. `OLLAMA_NO_CLOUD=1` disables Ollama cloud features.
Only loopback, supported Docker hostnames and private IPv4 addresses are accepted; cloud model names are rejected.
Ollama's model volume persists between releases and is deliberately excluded from app-data backups because it can be downloaded again.
SQLite caches incorporate the selected local model, current card text, rules and prompt. Old hosted-model answers are not reused.

See [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs), [hardware support](https://docs.ollama.com/gpu), and [server GPU setup](SERVER.md#local-ai-and-gpu-acceleration).

## Experimental single-card scanner

Open **Collection → + → Scan cards** or a binder's **+ → Scan cards** to enter the camera
directly. The camera slides in from the right as a separate full-screen
view, covering the underlying page and navigation. Recognition runs continuously
while this view is visible, with a newest-first detection log below the preview.
There is no shutter button. Hold one card steady with all corners visible.

Two matching frames of the exact printing ID confirm an identity. The same held card is logged once;
moving it out of view for about 1.2 seconds allows another copy to be scanned.
Changing to a different card can be confirmed immediately without a blank frame.
Different printing IDs remain separate even when they share a name or Oracle
identity. Prediction changes must settle on two frames of the same printing.
Only confirming frames request image
thumbnails, reducing bitmap transfers and memory pressure on mobile browsers.

**Settings → Card scanner** offers **Ignore previously scanned printings**, off by
default. The session option compares exact Scryfall printing IDs and logs each printing
once until the camera closes; reviewing/adding a card keeps the session intact.
Held-card suppression described above always applies. The former debounce-time
preference is removed from storage on load and excluded from current sync
projection/restoration. The server still accepts the retired numeric record in
older clients' batches so it cannot break syncing unrelated data.
Settings are saved in `settings:app`, included in backups and account sync, and
read when opening the camera. Older preferences use these defaults. Name checks
run after resolving card details, in detection order even if lookups finish out
of order; known identities are filtered before another row or lookup is created.

Recognition settings in the same section include **ID threshold** (0–1, default
0.60), **Corner threshold** (0–1, default 0.02) and **Scan interval** (100–10,000 ms,
default 200 ms). The former 650 ms default upgrades once per device; custom
intervals are preserved and 650 ms can still be selected afterwards.
Higher thresholds require stronger identity/detector confidence;
valid card geometry is always required. Both thresholds are applied before stable
confirmation and retained for card-detail lookups, including ID thresholds below
the old fixed 0.60 cutoff. Each queued worker request uses CollectorVision's
existing config message to set its corner threshold. This preserves the warmed
models and avoids leaking a previous session's threshold into later requests.
The interval is the minimum start-to-start time; inference remains serialized
and slower devices can take longer. **Show scan framerate** is off by default.
It overlays completed scans per second, averaged over the last six completions,
including interval/inference time, plus the active backend, CPU thread count,
frame time, orientation count and detection/warp/embedding/catalog timings.
It resets on pause, review and reopening. Confirmation still requires two
matching observations; the 1.2-second removal guard is unchanged.
All scanner preferences are normalized, backed up and account-synced.

Each entry is inserted when detected, so slow card details never reorder the
log. Detail lookups are shared by printing within this scanning session. Failed
details show a tap-to-retry entry rather than retrying on every camera frame.
The log is local to this open scanning session. Logging does not add collection
items. Tap an entry to review it, adjust printing, condition, foil, amount and
binder directly, then use the pinned **Add to collection** button. Review shares
the collection add form and save/merge logic with the regular collection sheet.
Amount comes first. Tap the printing or its reference image to open Change
printing. Manual selection includes paper releases excluded from automatic
recognition and supports additional pages of results. Automatic binder choices and new-binder prompts open above review.
Adding or closing with the top-right X returns to the retained live log; no
second collection-add sheet is opened. The Experimental badge sits beside
the review credits. Inference pauses while review covers the camera and resumes
when returning to the live view.

[CollectorVision](https://github.com/HanClinto/CollectorVision) replaces contour
detection and OCR. Its Fastweb-Single 1.39 detector finds the corners, its worker dewarps
the image, and its Milo embedder searches a packed reference catalog, checking
both orientations. Inference uses ONNX Runtime Web in a worker with WASM and
one thread when cross-origin isolation is unavailable. It does not use the
server's GPU or compete with the AI judge. The preview uses `object-fit: cover`
to fill the available space without stretching. Frames are cropped to the same
visible region before recognition. Capture metadata retains the source dimensions
and crop offsets, mapping detected corners back through the current preview crop.
The outline stays aligned when the camera view resizes and
clears on missing/invalid corners, pause and close. Cards can be smaller, off-center
or tilted: the existing homography and bilinear sampling straighten the detected
four corners before embedding, without requiring a fixed alignment rectangle.

Session filtering reports `session` when the same printing ID is ignored.
Different sets/artwork remain separate, regardless of matching card names or
Oracle IDs. Missing IDs never fall back to name matching. A small camera notice
identifies the name, set and collector number for 2.5 seconds. Held repeats notify once per presentation,
then rearm when a card is removed or another card is presented. Default held-card
suppression alone does not claim that a user setting ignored the card.

Blank Card is excluded by its known printing IDs, shared Oracle ID
`d3e7bc24-c2b0-4be3-b9d9-8a8d23b93bc7`, or resolved name. Known predictions never
produce a log row, lookup, outline or repeat-setting notice. A name fallback silently removes
an unexpected future printing if its metadata resolves to Blank Card. The
camera's alignment hint is removed; ordinary repeat notices remain available.

Capture prefers 1920×1080 (1080×1920 on portrait screens) at up to 30 video FPS,
with `resizeMode: { ideal: 'none' }` to prefer native camera frames. Unsupported
constraints use the browser's best available stream. If both negotiated dimensions
are smaller than the 1080p target, one optional adjustment requests that target in
the orientation actually supplied by the track, within its exposed capabilities.
A working stream is never deliberately reduced because recognition is slow.
Continuous autofocus is requested when exposed, falling back to single-shot focus
on cameras that support only that mode. Tapping the preview reapplies focus with a
point of interest when the browser supports it, mapping the visible cover crop
back to source coordinates; keyboard activation uses the center. Camera changes
are serialized, preserve unrelated constraints and never block recognition. Closing
or pausing prevents queued changes. Unsupported adjustments leave scanning available.
The optional FPS overlay includes actual `videoWidth` and `videoHeight`, updated
on video resize rather than presenting the requested resolution as achieved.

Live analysis normalizes the source to a 1280-long-edge,
720-short-edge budget before applying the visible crop. A 1080p preview therefore
does not increase analysis dimensions, while the detector's 384×384 and embedder's
448×448 input sizes stay fixed. One capture canvas is reused between frames.
The scan loop never queues overlapping inference. There is no resolution downgrade
based on inference time: exceeding the selected interval does not establish that
camera capture caused the delay. Browser tests use emulated camera tracks and cannot
verify a physical phone's optical focus, lens selection or preview detail.

`viewport.js` gives the camera and log one scroll area below the title bar. The
actions remain sticky. Once the preview is covered, the camera tracks stop and
in-flight results are ignored; scrolling back automatically opens a fresh stream
using the same loaded engine. A background/page-hide pause still requires Resume.

`selection.js` implements a 480 ms hold, with cancellation on pointer movement,
cancel or leave. Space selects with a keyboard; taps toggle while selection is
active. `log.js` owns selected rows, asynchronous metadata and session-only photos.
The + action adds only selected ready rows through
`collection.js`: one NM/nonfoil copy per detection, merging matching collection
stacks and saving once. A binder's + → Scan cards passes its ID through the camera
and log for bulk additions and preselects it in review. Overview scans default
to no binder; deck scans retain their separate destination chooser. Individual
review retains its richer controls.
Select all snapshots visible rows without automatically selecting later detections.
The + action is gray and disabled when no eligible rows are selected, and the log
also enforces selection so bypassing the disabled control cannot add everything.
Both collection add paths remove the saved rows and their photo sources from the
log. Removed rows retain only their metadata for repeat history. Delete removes log entries,
including their photos, and never changes collection data. Deleted accepted scans
still participate in session repeat history so suppressed duplicates do not reappear.
Ownership quantities sum card names across printings, finishes and binders; wants
are excluded. Counts refresh after metadata, review, add and delete operations.

The open deck's + menu offers Search cards (pinned to that deck), Import cards
(append a list or `.txt` file), and Scan cards. The empty-deck + uses the same
menu. Import cards preserves existing cards, sideboard and commanders; it reuses
the transfer dialog with a separate append mode, copy limits and a proxy choice.
Physical additions reuse owned copies and add only the missing inventory.
The Deck actions menu's Import deck still replaces the deck after confirmation.

The Decks FAB opens `openCardScanner({ mode: 'deck' })`. An open deck passes
`deckId` as well, restricting both bulk and review transfers to that captured
destination while keeping the proxy choice. Closing the camera refreshes the
deck editor. In this mode the camera,
selection and photo lifecycle are shared, but session duplicate suppression is
disabled in the session snapshot so a physical deck can contain repeated names.
Saved preferences are not modified and held-card suppression still applies.
`log.prepareAdd()` captures a batch with a validity check and a one-use commit;
cancelling a destination or new-deck dialog leaves every scan pending. Committing
marks only the transferred rows, preventing another bulk add from duplicating them.
Collection commits remove those rows; deck commits keep their destination labels.

`decks.js` provides a themed, keyboard-accessible destination picker above the
camera/review. New decks reuse `openModal('newdeck')` through an `onCreate` callback;
the normal New Deck flow still opens its editor. Scanner-created decks use the
factory's `open: false, persist: false` options and save once after receiving cards.
Each scan is copied with `pin: true` to retain its printing. A matching commander
or partner occupies its existing command slot once per destination/session; further
physical copies remain in the main deck. The importer preserves all other copies,
including those the deck editor may flag as illegal, rather than silently dropping
parts of the physical deck. Physical copies reuse owned inventory and add missing
copies; proxies are tracked on Wants. These bookkeeping operations use local data.
Single-card review uses the same deck destination in deck mode. Cancelling/back
restores the parent dialog and focus; closing the scanner also closes its picker
and any owned new-deck dialog.

Closing aborts the log, clears image sources and entries, zeros the capture canvas,
and queues `clearFrames` behind any in-flight inference and ahead of future frames.
Aborted results skip thumbnail creation. The worker zeros retained frame, dewarp,
detector and embedder image buffers while retaining model sessions and the catalog.
Camera photos are never written to browser storage, uploaded, or added to collection
records. Cached reference card images and model assets are separate from camera photos.

The pinned worker, license and local changes are under
`assets/scanner/collectorvision/`. `scripts/prepare-scanner-assets.mjs` downloads
the upstream prepared bundle once, verifies its SHA-256, extracts only known
files, and caches them under ignored `assets/scanner/generated/`. Frontend and
Docker builds prepare these assets automatically. Deployments include the
public model/catalog assets so the server can build without downloading them
again. Large generated files are not committed to Git. To update the snapshot,
update the bundle pin in `scripts/scanner-assets.mjs`, the vendor source and
provenance together, then rerun the real recognition tests.

Fastweb-Single 1.39 is downloaded separately from pinned Hugging Face revision
`2ef37ff78ee80ad4c3558e4a15341e447ff8a1be`, verified as 3,185,226 bytes with SHA-256
`05d2b90b928a5a3bf0f49aa90aa86211b2103d9c347c238fd18b4f544b3cb8ca`.
Its 384×384 ImageNet RGB input and named `corners`, `presence`, `sharpness` outputs
use the existing worker contract; sharpness remains the confidence gate because
this model's compatibility presence output is constant. The committed manifest
selects its versioned model URL. A detector-specific manifest query bypasses old
Cornelius manifests while preserving the unchanged Milo model and runtime caches. New builds select Fastweb-Single instead of Cornelius. The build hash
includes detector metadata and the shipped manifest.

After the first page loads, `src/features/scanner/session.js` warms one shared
worker in idle time. It loads the models and warms both inference graphs
with a procedural image and the bundled public card sample before reporting readiness.
`performance.mjs` benchmarks WebGPU separately for each model against threaded
WASM. A GPU must reproduce CPU outputs within numerical tolerance on both inputs
and be at least 10% faster to be selected. Unsupported, inaccurate, slower or
timed-out GPU probes retain WASM; a later GPU run failure retries on WASM.
This never opens the camera or
requests permission. Opening/closing the scanner reuses that worker for the app
session. Closing a view cancels its wait/scan, leaving initialization and other
views intact; inference requests are serialized and canceled results discarded.
Failures stay quiet during startup and can be retried when opening the camera
or reconnecting. A full page exit releases the worker; backgrounding stops the
camera while keeping recognition ready. Static responses use COOP `same-origin`
and COEP `credentialless` to enable SharedArrayBuffer without blocking public
cross-origin card/news images. Android uses at most two WASM threads, desktop
four; iOS and contexts without isolation keep one. GPU performance remains
device/model dependent and must be measured on the target phone.

On isolated devices with at least four logical CPUs and 4 GB reported memory,
the shared engine also warms `corner.worker.mjs`. iOS and smaller devices keep
the ordinary single-worker loop. The extra worker loads only Fastweb and uses
one CPU thread; it does not load Milo or a second catalog. Camera corners run
at most every 120 ms independently from one outstanding identification. That
identification receives a separate copy of the exact frame and its precomputed
corners, avoiding both a second detection and a moving-frame mismatch. No frame
queue accumulates. A failed extra worker falls back to the ordinary scan loop.
Both workers clear camera buffers on close and remain warm until page exit.
The timing overlay reports corner update FPS separately from identification FPS.

ImageNet RGB normalization uses a 768-value float32 lookup. Every possible byte
produces exactly the original model input, avoiding per-pixel division without
lowering detector resolution or changing recognition thresholds.

An accepted log entry calls `scannerScanFeedback()` once for a 70 ms vibration.
Exact-printing duplicate filtering runs first. A ready card signals immediately,
without waiting for earlier, unrelated metadata lookups. Held, session-ignored,
blank, excluded, failed and canceled detections
do not produce success feedback. Refreshing or retrying an already accepted
entry does not repeat the vibration. Unsupported/blocked vibration is harmless;
browsers require prior interaction and device vibration must be permitted.

`scannerRequestVibration` retains the last request result in memory, including
whether it came from a scan or a manual test. It distinguishes no API, a hidden
page, missing sticky activation, browser rejection and request acceptance.
Acceptance is not proof of physical vibration: a browser or device can silently
suppress its motor. No vibration test controls are shown in Settings or the
camera. No diagnostic data is stored or sent to the server.
Chromium's Android `VibrationManagerAndroid.vibrate()` skips the motor call when
`AudioManager.getRingerMode()` is `RINGER_MODE_SILENT`, even if the JavaScript
request was accepted. Native touch feedback can still work. Changing pulse
duration cannot override that phone setting.

Strong matches (score at least 0.85 and the requested ID threshold) skip the
second orientation. Uncertain matches check both; the last confidently matched
orientation is tried first on later frames. Both corner detection and Milo1
embedding inference remain on-device. The browser sends only `{model, embedding}`
(a normalized 128-number vector) to `POST /api/scanner/lookup`. No camera frame,
photo, crop, user data or search catalog is uploaded/downloaded by that request.
The server returns the best printing, score, Oracle ID and catalog version.

`server/scanner/worker.mjs` holds the complete packed-f16 catalog and performs
exact similarity search outside the HTTP event loop. `service.mjs` validates
model fingerprints and normalized vectors, limits request size, bounds the lookup
queue and applies a per-visitor scanning rate limit. It restarts a failed worker.
`GET /api/scanner/status` reports readiness, catalog version/rows/source timestamp,
update status and last check. Neither endpoint requires an account or stores
embeddings. Failed lookups show a short connection/busy message, back off for two
seconds and retry without disposing warm inference models or stopping corners.
Offline launches can warm models, then resume matching after reconnecting.

`server/scanner/catalog.mjs` checks the official moving v2 feed on startup and
every six hours. It requires the exact Milo1 model SHA-256, dimensions and layout.
The vendored upstream client verifies gzip asset lengths and SHA-256, reconstructs
exact predecessor deltas, and downloads a new base when the retained delta chain
cannot extend the local version. Decompression and download sizes are bounded.
Catalog parsing and downloads happen in the worker. An update keeps the previous
catalog active until the new snapshot has passed validation and been saved.
A failed update retains the last good catalog and retries after five minutes.
Persistent generations under `var/scanner-catalog/` use an atomic pointer and
checksummed records/matrix; the previous generation is retained for recovery.
The catalog is not in SQLite backups: it is public, reproducible reference data.

Models, WASM and the sample frame remain served by Deckhand. Model buffers use
content-hash IndexedDB keys and the service worker keeps the runtime across app
updates. Obsolete browser catalog entries are removed without touching models,
accounts, decks or collections. Camera permission is only requested on scanner
entry. Closing clears photos and frame buffers; backgrounding stops the camera.

To bootstrap or force a check: `node scripts/update-scanner-catalog.mjs` (optional
directory argument). Normal app startup does this automatically. Native runs use
`SCANNER_CATALOG_DIR` or a directory next to SQLite. Tests use a tiny deterministic
public sample catalog with `SCANNER_CATALOG_AUTO_UPDATE=0`; production keeps the
entire upstream MTG catalog. License/provenance: `server/scanner/vendor/NOTICE.txt`.
Recognition remains **Experimental**; confirm printing, foil and condition.

`tests/browser/scanner.spec.mjs` exercises real model inference on a photographed
Scrying Glass, upside-down recognition, blank rejection, full-screen camera
live detection/log order, duplicate suppression and re-arming, delayed/failed
card details, session name filtering across printings, review/collection insertion, background warm-up without camera
permission, shared-engine reuse, offline cache reuse, camera denial and cleanup. Tests
use the bundled upstream sample and stub only card details/camera hardware;
they do not call external recognition services.
`tests/browser/scanner-settings.spec.mjs` checks preference controls, mobile fit,
reload persistence and defaults for older saved settings. Node tests cover
cooldown boundaries, name normalization and typed setting sync/restore.

## Accounts and device sync

Accounts are optional. **Menu → Settings → Account & Sync** supports signup,
email verification, login, logout, and password recovery. A username change
is saved when the popup closes. Use the same popup to download or
restore a backup as a guest or while signed in. Guest data is stored only on
the current device and can be lost without backups.

`server/accounts-storage.mjs` creates account, session, action-token, rate-limit
and legacy-claim tables beside the existing sync tables in SQLite. Emails are
normalized to lowercase. Passwords use Node's scrypt (N=131072, r=8, p=1), random
salts and constant-time comparison, with one active hash and a bounded queue.
Only session/reset-token hashes are stored. Cookies are HttpOnly, SameSite=Lax,
and Secure with a `__Host-` name when `PUBLIC_URL` is HTTPS. Credentials never
enter localStorage, exports or frontend configuration. Login requires verified
email. Password reset links expire after 30 minutes, verification after 24 hours;
reset consumption revokes all sessions and outstanding links. Recovery returns
the same response for existing and unknown addresses. Authentication and email
requests have persistent rate limits, including a global email budget.

The same-origin `/api/account` endpoint provides GET session/status and POST
register/login/logout/forgot/resend/verify/reset/username/migrate operations. Mutating
session operations require a CSRF token from the session response. Cross-origin
requests are rejected, and non-JSON requests cannot submit credentials. Email
links carry their tokens in fragments, which are removed immediately on entry;
links also work when opening in an already running tab. Resend sends verification
and reset emails; see `PUBLIC_URL`, `EMAIL_FROM` and `RESEND_API_KEY` in `.env.example`.
Email must be configured before signup can create accounts. Email-service keys
remain only in the ignored private environment file, never in SQLite or the
browser bundle. Account screens are in `src/pages/settings/account.js`; identity
and workspace logic is in `src/services/accounts.js`.

The public `POST /api/sync` endpoint requires an authenticated, verified session
and CSRF token. Only probe/sync operations are accepted. The server selects the
account's sync space; submitted codes or account IDs cannot select another user.
Old code-only requests return 401. Existing legacy data remains in SQLite and can
be claimed once by a signed-in account presenting its previous code. Records are
copied transactionally; the original data remains intact. The first sign-in can
copy guest decks and collection into a private workspace. A previous guest link
is migrated automatically when that option is selected, retaining pending edits
and deletion markers. Another account cannot claim the same legacy space.

Each signed-in user has a separate `deckhand_user:<id>:` localStorage namespace
and `deckhand-decks-<id>` IndexedDB database. Guest storage keeps its original
names. Signing out returns to that guest workspace; signing back in restores the
account workspace. Other tabs reload when the active account changes, while
in-flight requests are cancelled. Backups use the portable original key layout
and exclude session/sync credentials. Card libraries and cached images are shared.

Sync records cover each deck, collection printing/condition/binder entry, binder,
folder, preference and saved game. Independent records merge. For matching
identities the newer change timestamp wins, with the server winning ties. On the
first join, matching server records take precedence; local-only records are added.
SQLite transactions retain deletion tombstones and stable paginated revision cursors.
Sync runs after startup, edits, reconnect/foreground and a visible 30-second tick.
The web client retries a failed connection, an unreadable or incomplete success
response, or HTTP 502/503/504 up to twice within the original request timeout.
Both retries use the same timestamps, payload and pagination cursor. Switching
accounts cancels retries. Server validation errors and responses with a
Retry-After header bypass these immediate retries. Android retries a first
DNS failure on an idle library read after three seconds. Repeated failures
still generate diagnostics.
Failed/offline uploads retain their markers. Receiving saved games does not change
an active table; displaying only ten recent games does not delete older server saves.

`tests/accounts.test.mjs` checks password storage, recovery, CSRF, session revocation,
SQLite persistence, account isolation and migration. Browser accounts/sync tests use
real cookie sessions and an in-memory email sink, never actual outgoing emails.

## Node.js and npm

Install fnm and configure your shell to load it. Adjust the checkout path below to match your setup.

```sh
cd ~/Projects/Deckhand
fnm use
node --version
npm --version
npm ci
npm run env:check
```

Node should report `v24.22.2`. On a second computer, install fnm and run
`fnm install` inside this folder to install the version from `.node-version`.
Do not use `sudo npm install`.

Reference: https://github.com/Schniz/fnm#shell-setup

## SQLite

SQLite stores data in a file; it does not need a daemon, database account,
password, or separate Docker container. Install the optional `sqlite3` command to inspect the database. Node has its own embedded SQLite library, which
can have a different version from the system command. These development
scripts use Node's `node:sqlite`; Node 24 may print an ExperimentalWarning.
The server uses the same embedded SQLite library for its storage adapter.

For a new checkout, copy `.env.example` to `.env` first. Both secrets and database files are ignored
by Git.

```sh
npm run db:init
npm run db:check
sqlite3 var/deckhand.dev.sqlite
```

At the SQLite prompt, try:

```sql
.databases
.tables
PRAGMA integrity_check;
.quit
```

The development file is `var/deckhand.dev.sqlite`. On startup, the server adds
a `blobs` table for sync documents and AI caches. Running `db:init` again does
not delete an existing database. Keep development data separate from future
production data. SQLite persists between server restarts.

## Docker Engine and Compose

On CachyOS, install the packages using pacman. If a system update is pending,
complete the normal full update first; avoid refreshing package indexes with
`pacman -Sy` and then selectively installing packages.

```sh
sudo pacman -S --needed docker docker-compose docker-buildx
sudo systemctl enable --now docker.service
sudo docker run --rm hello-world
docker compose version
```

`enable --now` starts Docker now and at subsequent boots. You can keep using
`sudo docker` initially. If you prefer Docker without sudo, optionally run:

```sh
sudo usermod -aG docker "$USER"
```

Then log out of the desktop completely and log back in. Opening another
terminal is not enough to refresh group membership. Membership in the Docker
group grants root-level access; this is a convenience choice, not a requirement.

Reference: https://docs.docker.com/engine/install/linux-postinstall/

After `npm ci`, check the Node/SQLite environment in Docker:

```sh
cd ~/Projects/Deckhand
sudo docker compose -f compose.dev.yaml run --rm toolbox
```

This downloads the Node image and runs the same in-memory SQLite check as
`npm run env:check`. It exits when done and does not host the website or create
a persistent database. The checkout is mounted read-only. Use the host's
`npm run db:init` command to create your development database.

After joining the Docker group and logging back in, omit `sudo` from these
Docker commands.

## Everyday workflow

Use Node directly for the normal edit/run loop; Docker verifies the container
environment and will later package the app for your home server.

```sh
cd ~/Projects/Deckhand
git status
npm run env:check
npm run db:check
```

Run `npm test` to verify persistence, conditional writes, concurrent sync,
deletion tombstones, pagination, bounded sample downloads, and HTTP routes.

## Run the app in Docker, here or on the future machine

For an Ubuntu deployment, use the
[server guide](SERVER.md). It deploys the current working tree, preserves shared
data and configuration, and configures daily backups. The commands below
describe a separate local Docker instance with its own sample data.

After Docker is installed:

```sh
cd ~/Projects/Deckhand
npm run build:docker -- --sudo
sudo docker compose run --rm deckhand npm run data:sample
sudo docker compose up -d --no-build
sudo docker compose logs -f deckhand
```

Open http://localhost:3000. Ctrl+C exits log viewing without stopping the app.
Use `sudo docker compose down` to stop it. Rebuild with
`npm run build:docker -- --sudo` followed by
`sudo docker compose up -d --no-build` after changing code. Stop the native Node
server first if it is already using port 3000.

The app runs as the unprivileged `node` user. The `deckhand-data` named volume
holds its database and sample files. It is separate from native Node's `var/`
folder and survives ordinary container rebuilds and `compose down`.
`compose down -v` would delete that volume; do not use it to deploy updates.

Compose publishes only on localhost by default. Set `BIND_ADDRESS=0.0.0.0` in
`.env` for intentional LAN access to the Docker deployment; `HOST` is always
`0.0.0.0` inside the container so the published port works.

No Node or SQLite installation on the Docker host is necessary. Export any
browser-only decks before moving to another address, then restore them there
or sign in to the same account on both addresses served by this server.

For a consistent native SQLite backup while the server runs:

```sh
sqlite3 var/deckhand.dev.sqlite ".backup 'var/deckhand-backup.sqlite'"
```

Back up the resulting snapshot, not just the live main database file while
WAL writes are active. The server database does not include unsynced browser
data. The Ubuntu server uses the same online-backup mechanism for scheduled
and pre-update snapshots. Local Docker installation on this development PC
is independent of the server's Docker installation.
