# Android feature parity audit

Compared Android preview 0.16.0 with Deckhand web 2.4.68 on 2026-12-21.

**The visual redesign is proceeding alongside the remaining features by user request.** The source and navigation review found reachable web actions that have no native equivalent. This is a minimum gap list, not certification of every other action. No production data was changed for the audit.

## Functional gaps

Each row describes a user task to verify before marking the feature complete. Android filenames refer to [the Compose app](app/src/main/java/com/mtgdeckhand/app). Web paths are relative to [src](../src).

| Area | Android today | What to verify before sign-off | Source comparison |
| --- | --- | --- | --- |
| Backup and recovery | JSON library exports and local copy imports | Restore a backup with settings, custom tags, games, card printings, finishes and conditions. Check the restored values against the original. | Backup.kt, Deckhand.kt ↔ pages/settings/backup.js |
| Collection exchange | Deck text imports and library backups | Import and export a collection CSV, preserving quantities, printing, condition and foil status. | DeckExchange.kt, Backup.kt ↔ services/collection-csv.js |
| Guest collection | Binders and Unsorted locally. All cards, Playing, Wants and trades depend on an account. | While signed out, add a copy, use it in a deck and find it in Playing. Mark a proxy and find it in Wants. Exercise local trades. | Deckhand.kt, Trade.kt ↔ pages/collection/playing.js, pages/collection/wants.js, pages/trade |
| Collection value | Reads synced points and computes a total from saved prices | Record a daily value and count from Android alone. Confirm the point on web, including a same-day update and missing prices. | Value.kt, server/services/library.mjs ↔ features/price-history.js |
| Card details and trading | Current printing prices, rulings, legality, tags, locations and trade totals | Open a printing's price history, find similar cards and open a trade printing on Cardmarket. | Cards.kt, CardReference.kt, Trade.kt ↔ features/price-history.js, pages/inspiration/card-synergy.js, pages/trade/index.js |
| Deck and binder organization | Shelf list, favorites, editable deck metadata and card grouping | Group the deck library by format, bracket or color, sort by price and dates, select covers and retain binder preferences. | Deckhand.kt, Browse.kt ↔ pages/decks, pages/collection/binders.js |
| Deck editor | Tiles and list, filters, checks, game log, stats, land suggestions and bulk edits | Select Stacks, browse a long category through its last card, and inspect recent card changes separately from played games. | DeckTools.kt, DeckLog.kt ↔ pages/decklist/controls.js, stacks.js, statistics.js |
| Deck exchange | Text, shared links, QR and printable text proxies. Imports use representative catalog printings. | Round-trip a deck with multiple printings and finishes. Check Moxfield export and image-based proxy output. | DeckExchange.kt, ProxySheet.kt ↔ pages/decklist/matchups.js, features/proxy-pdf.js |
| Inspiration and spoilers | Top commanders, trending, time periods, deck suggestions, name filtering and spoilers | Narrow suggestions by identity, recommendation type and theme. Select multiple suggestions for a chosen board. Filter spoilers by set. | Discovery.kt ↔ pages/inspiration, pages/decklist/inspiration.js, pages/spoilers |
| Life Tracker | Counters, history, timer, dungeons, 3D dice and coins, animated player selection, account saves | Select a dice theme and roll a 3D die or coin over a game. Resume a cross-platform game and compare history and player state. | Life.kt, Game.kt, Dungeons.kt ↔ pages/life |
| Personalization | Startup preference and a fixed dark palette | Select a light or dark guild scheme, relaunch and confirm the preference. Check foil glare and device tilt on hardware. | MainActivity.kt, Reference.kt, Cards.kt ↔ pages/settings/index.js, pages/settings/collection.js |
| Notifications | Scheduled Android checks and update downloads | Verify timely delivery while the app is closed, suppression of already viewed spoilers and behavior under battery restrictions. Device scheduling differs from server push. | Alerts.kt ↔ features/daily-notifications.js |

## Present in source, still requiring end-to-end checks

- **Account** — test email and Google sign-in, recovery, offline edits, conflict resolution and a second device using a dedicated test account.
- **Scanner** — compare local and server matching on physical cards, including excluded sets, flash, tap focus, vibration, review and repeated batches. Confirm that session photos disappear on exit.
- **Search and reference** — compare advanced search results, random cards, news, format rules, bans and streamed Judge answers with the same inputs.
- **Draft** — run a complete odd-player draft with a bye, timer pause, restart and final standings.

Desktop-specific mouse controls, browser installation prompts and sidebar placement are outside the Android comparison. Preserve native camera and recognition code during that pass.
