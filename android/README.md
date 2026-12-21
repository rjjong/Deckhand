# Deckhand Android

This native Android preview lives alongside the desktop and mobile web app. Scans are stored in the app's local Room database. Share card list exports quantities and names for text import into Deckhand. Printing IDs are kept in history, but plain text does not preserve editions. Uninstalling clears history. Scans are only transferred to a destination when explicitly saved.

The camera preview uses CameraX, separate from a 720p analysis stream. Tap to focus. The analyzer drops stale frames and runs CollectorVision Fastweb and Milo on a single worker using ONNX Runtime. Only a normalized vector goes to the existing HTTPS catalog lookup. Thumbnails load from Scryfall. The reported local time covers image conversion and inference, and lookup covers the network round trip. Neither includes camera startup or waiting for the first usable frame.

## Build

Use JDK 21, Android SDK platform 36 and build tools 35.0.0. Set ANDROID_HOME or create an ignored android/local.properties with sdk.dir. From the repository root run these commands.

```sh
node scripts/prepare-scanner-assets.mjs
cd android
./gradlew :recognition:test :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The JVM test runs both models against the sample photograph and the existing Scrying Glass fixture. Test the live preview, focus, upside-down recognition, moving cards, torch, thermal behavior and scan-to-result latency on physical hardware. Use the same lighting and cards when comparing with the PWA.

## Preview distribution

Use a separate signing identity for the preview. Keep the signing key and password out of the repo and back them up securely. The package is com.mtgdeckhand.app.preview. Increase versionCode for each update and retain this package and signature. The debug build has its own .debug suffix. A new APK must be installed over the existing preview for native updates. Server and desktop updates are independent.

Run android/package-preview.sh from the repository root with JAVA_HOME and ANDROID_HOME set. This creates only the signed ARM64 preview and the corresponding source archive in assets/android. The usual server deployment includes these generated files. No device keys are shipped. The download paths are /android/Deckhand-preview.apk and /android/source.zip. Rebuild the preview before deploying from a clean checkout.

## Credits

The recognition integration is distributed under AGPL-3.0-or-later. See assets/scanner/collectorvision/LICENSE and NOTICE.txt for CollectorVision attribution and assets/scanner/collectorvision/ONNXRUNTIME-LICENSE.txt for ONNX Runtime. The model assets are pinned by checksum. The source archive includes the scanner assets used to build the APK.

## Verification

Run `./gradlew :app:connectedDebugAndroidTest` on an online emulator or test phone. The test only sends the public sample's embedding to the production scanner. It verifies the returned card and inserts and removes a row in a disposable Room database. No user account or real camera image is involved.

## 0.2.0 preview

Open Decks or Collection and choose Import to read a Deckhand web backup (.bak gzip or .json) on the device. Each import creates separate local copies. Only deck and binder names, formats, card names, available printing IDs, quantities, board assignments, proxy and foil flags are imported. Cards without a recognizable printing ID retain their name without artwork. Conditions, tags, prices, rules, games and account data are not imported. Deck and binder counts are independent in this preview. Changes do not sync to the server.

Scan history supports bulk transfers and individual selection. Tap a card in a deck or binder to adjust quantity or change a single copy. Search uses the existing server Scryfall proxy. The life counter supports two to six players during the current session. Upgrade 0.1.0 by installing the new APK over it with the same signing identity.

## 0.3.0 account preview

Use Sign in from Decks or Collection with a verified email and password. Sign-in switches to the online workspace without uploading local backups or merging local shelves. Sign out to return to the device library. The session cookie and CSRF token are held in memory. Relaunching after process death requires signing in again. Account creation, password recovery, Google sign-in, and existing card edits remain on the web.

The app reads the account library on sign-in, on resume, every 30 seconds in the foreground and on Refresh. It can create account decks and binders, and add up to 300 scans or an individual search result. It needs a connection for those actions. The server applies each batch to the original web sync records in a transaction, checking the expected account revision. Refresh before retrying interrupted requests. Scan history is local to this device across sign-ins. Only confirmed transfers leave the history. Offline edits in the separate local workspace do not sync.

## 0.4.0 account preview

This version replaces the session and online-only behavior described for 0.3.0. After your first successful sign-in, the app keeps the server session in Android private storage protected by an Android Keystore key. It does not save the password. Sign out to remove the session. Cached libraries and pending changes remain encrypted separately for each account and become available when that account signs back in.

The cached view shows the last confirmed state. Pending changes appear in Decks and Collection until confirmed. The foreground app retries on resume and every 30 seconds. A revision conflict pauses the queue for review. Apply change retries against the refreshed library. Skip change discards that queued operation. Scan history is shared locally across accounts. Pending transfers leave the history only after confirmation.

Cloud editing supports quantities, foil, proxies, commander and board assignments, and renaming and deleting decks and binders. Deleting a cloud binder moves its cards to unfiled inventory. Removing a card from a cloud deck leaves owned copies in the collection. Manage companions, advanced deck rules and exact printing changes in the web app. Scanning and search still require network access.

## 0.5.0 preview

Choose Sign in with Google from Decks or Collection. The system browser opens the existing Deckhand Google picker. After authentication tap Return to Deckhand within two minutes. The app exchanges a single-use code using the original device verifier. Accounts previously registered by email must first use Link Google account on the web.

Search downloads the shared compact Oracle catalog on first launch and checks for updates on subsequent launches. It verifies the decompressed checksum and row count before committing. Local search matches names and displays cached rules even if no image has been downloaded. Choose Scryfall for online queries. Missing names from online results are cached until the next catalog replacement. The scanner still uses the online fingerprint lookup.

## 0.6.0 deck tools

Open a deck for Stats, Checks, Filters and (in commander formats) Leaders. Leaders shows potential commanders already in your deck. Tap a card and choose Commander to assign it. Search and Scan list the current deck first and Android Back returns to it. Deck creation and editing use the supported format list.

Checks use the catalog's cached legality, mana value and color identity. Results are advisory. Special commander pairs, custom rules, printing-dependent exceptions, companions and recent changes still need review on the web. Stats include commanders and the main deck. Filters and sorting only change the visible list. Catalog upgrades retain the previous database until the new records are verified.

## 0.7.0 · Collection and Wants

Open a card to browse paper printings online or move one spare copy between binders and Unsorted. A deck printing change only changes its deck slot. Signed-in collections show saved EUR prices with coverage counts. The printing picker requests current Scryfall prices separately.

Signed-in players can add and remove global custom tags and filter collection cards by tag. Wants combines manual requests with missing copies and visible proxies. Adding one card from Wants to a binder or Unsorted also replaces the first matching non-virtual, non-dismissed proxy if available. Removing a manual request leaves deck demand intact. Local libraries remain independent.

## 0.8.0 · Search, collections and trades

Search → Filters supports type, color identity, mana value, rarity, format and Oracle text, even without a name. The offline catalog uses one representative printing per card. Select Scryfall for online searches. Collection → Sort & group saves the order and grouping per folder on this device. Types and mana values use the local catalog.

Signed-in players can add outgoing spare copies from collection details and incoming printings from Search or Wants. Open Collection → Trade to adjust quantities, name the trader, clear the draft, confirm or browse history. Estimates use saved prices, not a live price feed. Draft edits and confirmation require a connection and a current account revision. Confirmation records the trade, debits spare stock and puts incoming copies in the collection without a binder. Review and retry if another device changes the account.

## 0.9.0 · Discovery

Search shows a random Commander-legal card when the field and filters are empty. Pull down on it or tap Random card for another. The installed catalog supplies the pick when available. Artwork still needs network access or a cached image.

Search → Inspiration shows weekly, monthly and yearly EDHREC rankings. Scroll to continue, or filter already loaded cards by name. Deck ideas opens a commander's recommendations. Inside a commander deck, Ideas hides existing cards and puts the current deck first in Add to. Partner recommendations try both slug orders before falling back to the first commander. EDHREC receives the requested ranking or commander slug, never the decklist. Search → Spoilers groups new, non-reprinted previews from the server by set.

## 0.10.0 · Life Tracker and AI Judge

Life automatically resumes your current game. Tap a player to name them, give them the monarch or initiative, adjust poison or record commander damage by source player. Damage changes life as well. History shows the timeline. Tap an event for details or undo the last change. End and Restart keep up to 30 previous games on this device. These games are independent of web account sync. Dice, highest rolls and coin flips use a native animated result and stay out of history.

Life → Judge streams answers from Deckhand’s server. Attach up to five local Oracle entries. Android caches the Academy Ruins rules feed for a week and selects excerpts on the device. Only the question, selected cards, excerpts and device identifier go to the judge, using the existing session when signed in. Rule selection and AI responses can be inaccurate. Check the displayed rules.

## 0.11.0 · Deck exchange and draft tools

Decks → Import deck accepts plain text, a text file or a Deckhand short link. Review up to 300 copies by exact catalog name before saving. Imports use the local representative printing and default to proxies. An account import with proxies off adds missing copies to the collection. Open a deck → Share to save or send a text list, or explicitly publish a snapshot and QR code. Public links include the deck name, format, boards, commander names, companion and any public sharing name.

Decks → Lands provides a manual pip calculator. Inside a deck, Lands uses the local catalog and cached Scryfall tags. Adjustments apply to the open calculation. Draft supports shuffled seating, three timed packs, rotating byes, point-based pairings and standings. Draft state is stored on the device. Sign in includes registration, verification email resend and password reset requests. Follow the links in your email in a browser. Tap your signed-in name to update your public sharing name.

## 0.12.0 · Offline recognition and reference tools

Open Scan → Settings → Match on this device and save to download the current recognition catalog. Allow about 45 MB for the download and additional space for updates. Save again while online to check for newer printings. Android verifies the model and checksum before replacing the previous catalog. Local matching never falls back to sending an embedding. Card art, printing choices and sync still use the network. The List and promo sets are excluded by default. Choose Printing in history to correct a scan, then select the rows you want to save or remove.

Decks → Tools includes news, comprehensive rules, format summaries, banned and restricted cards, the judge, draft, lands, scanner preferences and a startup page selector. Ban lists reflect the installed offline Oracle data and may be incomplete.

## 0.13.0 · Decks, collection and games

In a deck, Edit controls favorites, virtual mode and house rules. Converting back to a normal deck keeps existing proxies. Filters includes group and view options. Hold a card or group to select all its copies. Bulk edits affect all selected quantities. Share → Proxy PDF produces A4 text-only playtest inserts from downloaded Oracle data. Print at actual size.

Decks → Backup saves your current decks, binders and cards in an unencrypted Android JSON file. Keep this file private. Restore it while signed out into new local shelves. It excludes account credentials, pending edits, games, tags, prices and trade history. Account collection value shows stored prices and synced web history. Sign in to view owned copies across printings or edit a past trade. Removing a trade from history does not reverse it. Card details include legality, cached Scryfall tags, rulings and double-faced card artwork.

Life has format presets, a turn timer with Pass turn, player names sorted by use, four dungeon paths and optional counters. Tap a counter to increment, hold to reset. Commander tax advances by two. Games and saved names stay on this device.

## 0.14.0 · Games, alerts and updates

In Life Tracker, signed-in players can use Save to create a separate account checkpoint. New Game lists the ten latest synced tables. Choosing one resumes a local copy. Previous local games are never uploaded automatically. Web saves carry player totals, counters, current dungeon rooms, active turn and recent changes. Android resumes the current dungeon state and reconstructs life, poison, commander damage and role events. Web-specific table layout, defeat flags and individual dungeon history entries are not restored on Android.

Use Edit in a deck for its description and Log to record games or review win rate. Local logs and descriptions are included in Android library exports. Decks → Tools → Notifications offers optional daily Android update, spoiler and Wants checks. The OS schedules checks from 13:00 Amsterdam time with a network connection. Delivery may be later. Unseen spoilers are compared to your first check or last opened list. Wants uses the last synced account count. Check for updates also works manually. Android asks before installing an APK.

### Android preview 0.15.0

Swipe up on the camera to review scans. Pull down at the top of the list to return. History retains scan records locally. The most recent 120 corrected camera thumbnails stay in memory while the scanner is open and are never uploaded. The count uses the card name across printings. Open review to compare images, change the printing or save. Debug mode shows analysis FPS and the original match score.

Deck checks include companion restrictions using the local card catalog. These are advisory, particularly for keyword abilities and unusual card layouts. New constructed companions use the sideboard. In a deck, the land calculator can add missing basics from catalog printings after confirmation. It leaves existing lands in place even when a different balance is recommended.

### Android preview 0.16.0

From Wants, choose a listed deck to replace one proxy with the selected printing. Choosing a binder or Unsorted leaves proxies alone. Virtual decks are excluded. In scanner history you can remember a destination and finish for the session. Tap Change to clear the shortcut. Leaving Scan clears it automatically.
