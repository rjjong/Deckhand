// features / releases

// Release metadata and update notices.
const APP_VERSION = DECKHAND_VERSION;

const APP_DATE = DECKHAND_RELEASE_DATE;

// Keep notes with their release so a new build never inherits older messages.
const CHANGELOG_HISTORY = [
  {
    v: "2.5.5",
    d: "2026-12-30",
    en: [
      "A bell on Events counts upcoming events you host or have joined. Each one drops off at its scheduled start.",
      "Search sets by name or code in scanner filters and select several at once. Turn on Match on this device to see the catalog hint and refresh button.",
      "Switch between Stacks, Tiles and List with the floating controls beside the yellow +.",
      "Play tests open full screen where supported. Commanders stay beside your hand until cast. On Android, drag cards between your hand, battlefield, library, graveyard and exile."
    ]
  },
  {
    v: "2.5.4",
    d: "2026-12-30",
    en: [
      "All accounts now share unfiled Wants and lists set to Friends with accepted friends on Stef’s Deckhand. The profile switch is gone. Private lists and automatic deck needs stay hidden.",
      "New trade separates friend invitations from named trades. Bracket details group the cards behind the estimate and keep the deck setting in reach.",
      "Find Delete binder in red at the bottom of Binder settings. Deck filters use a funnel, grouping matches desktop and the import checkbox uses a puzzle piece.",
      "Removed the extra messages about editing a binder printing and publishing a deck to Inspiration."
    ]
  },
  {
    v: "2.5.3",
    d: "2026-12-30",
    en: [
      "Card details count binder and deck copies separately. Changing a printing in a binder keeps the deck’s printing and finish.",
      "Tap In collection to see each printing’s artwork, finish and copy count. Tap a location to open the binder or deck."
    ]
  },
  {
    v: "2.5.2",
    d: "2026-12-30",
    en: [
      "Android 1.1.2 adds adjustable repeat-scan timing, background scanner catalog downloads and easier scrolling in dialogs."
    ],
    android: [
      "Scroll to the top, then pull down to close a dialog. Short flicks keep it open. Change printing now leaves more space above the list.",
      "Set the same-name scan cooldown from 0 to 1,000 ms under Sensitivity. Check for catalog updates and keep downloading after closing settings.",
      "Deck artwork fades into the search bar, with likes first in the banner. Filters use category headings and dividers.",
      "Trade invitations use Playgroup rows and mark friends with open or pending trades."
    ]
  },
  {
    v: "2.5.1",
    d: "2026-12-30",
    en: [
      "Dialogs fit their contents and keep the active field visible above the keyboard.",
      "Swipe down or tap outside to save edits and apply filters.",
      "Playgroup notifications open over your friends list. Deck actions has its own page on mobile."
    ]
  },
  {
    v: "2.5.0",
    d: "2026-12-30",
    en: [
      "Deckhand 2.5 brings the full-screen scanner and swipe-down dialogs to the web. Drag a dialog down by its title with a mouse or finger."
    ],
    android: [
      "The full-screen scanner keeps a frosted preview behind settings while scanning pauses. Swipe down to save your changes and resume."
    ]
  },
  {
    v: "2.4.192",
    d: "2026-12-30",
    en: [
      "The scanner now fills the screen behind a frosted title bar.",
      "Dialogs slide up over a dimmed, blurred background. Swipe down to close, or drag with a mouse on desktop.",
      "Closing an editor saves valid changes automatically. Cancel discards your edits. New items and actions like deleting a deck still need confirmation."
    ]
  },
  {
    v: "2.4.191",
    d: "2026-12-30",
    en: [
      "Cloud sync retries brief connection problems and interrupted downloads automatically. Pending edits stay queued until the server confirms them."
    ],
    android: [
      "Deckhand retries a failed server lookup after three seconds while you continue editing your library."
    ]
  },
  {
    v: "2.4.190",
    d: "2026-12-30",
    en: ["Collapse a pinned category to see the next category from its first card. On desktop, stacked and list views keep their columns in place."]
  },
  {
    v: "2.4.189",
    d: "2026-12-30",
    en: ["On Android, the title and sticky category headings now share one continuous frosted background. Categories in Inspiration sit directly below the tabs."]
  },
  {
    v: "2.4.188",
    d: "2026-12-30",
    en: ["Choose Add as proxy in the desktop deck search options to add proxies to the main deck, Maybeboard or Sideboard."],
    android: ["No changes to the Android app in this release."]
  },
  {
    v: "2.4.187",
    d: "2026-12-30",
    en: [
      "Constructed events get a random card banner. Organizers can change it in event settings.",
      "Frosted category headings span each deck section. The Add to and card display menus open above them.",
      "The desktop Win rate button matches the Bracket button.",
      "On Android, Shared With Me keeps the friend heading below the frosted title. My Decks now offers the same sorting and grouping options as desktop."
    ],
    android: [
      "Group My Decks by format, color or bracket, or turn grouping off. Sort by name, price, creation date or modification date in either direction.",
      "Shared With Me keeps friend headings below the title. Sticky headings now have the same edge-to-edge frosted glass as the title bar.",
      "Constructed events get a random card banner. Organizers can change it in event settings."
    ]
  },
  {
    v: "2.4.186",
    d: "2026-12-30",
    en: ["Desktop deck categories now show card counts without price subtotals, including in shared decks."],
    android: ["No changes to the Android app in this release."]
  },
  {
    v: "2.4.185",
    d: "2026-12-30",
    en: [
      "Limited Events is now Events. Choose Constructed to schedule a casual meetup where players pick their own matchups.",
      "Professional events have timed rounds, assigned tables, results and standings. Set a required deck bracket for Commander and play in multiplayer pods.",
      "Join guest-enabled events with your name and reuse it on your next invitation. Confirmed players can add the event to their calendar.",
      "Clear your own event history in Event preferences. Outstanding card returns stay visible.",
      "See more artwork in stacked decks and scroll farther between cards for easier browsing.",
      "Pinned category headings now use the same frosted glass as the title bar. Desktop headings match the Android font and layout."
    ],
    android: [
      "Limited Events is now Events. Host casual Constructed meetups or run professional rounds with assigned tables, timers, scores and rankings.",
      "Set a required deck bracket for professional Commander and track multiplayer pods in Life Tracker.",
      "Join guest-enabled events by name, reuse your saved name and add confirmed events to your phone calendar.",
      "Clear just your event history in Event preferences. Outstanding card returns stay visible.",
      "Stacked decks show more of each card and take a little more scrolling to switch cards.",
      "Pinned category headings now use the same frosted glass as the title bar."
    ]
  },
  {
    v: "2.4.184",
    d: "2026-12-30",
    en: [
      "Keep the current category in view as you scroll through decks, collections and binders.",
      "Undo and redo desktop deck edits with Ctrl+Z and Ctrl+Y or the buttons beside the card size slider.",
      "Browse deck Inspiration by EDHREC sections including New Cards, Popular, High Synergy Cards and Creatures. Collapse any section or change grouping on desktop."
    ],
    android: [
      "Keep the current category below the title and tabs as you scroll through decks, collections and binders.",
      "Deck Inspiration now shows cards in every matching EDHREC section, including New Cards, Popular, High Synergy Cards and Creatures."
    ]
  },
  {
    v: "2.4.183",
    d: "2026-12-30",
    en: [
      "Kept the original artwork for Un-set cards when a different printing would still be hidden by the legality filter."
    ]
  },
  {
    v: "2.4.182",
    d: "2026-12-30",
    en: [
      "Restored over 1,000 missing paper cards to search, including Spawning Pit, Lotus Petal and Mox Diamond.",
      "Search now finds cards like Saw in Half through their regular reprints when Un-sets are hidden.",
      "Name lookups now prefer a playable card over a Jumpstart theme card with the same name."
    ]
  },
  {
    v: "2.4.181",
    d: "2026-12-30",
    en: [
      "Open Deck actions → Play test on the web to practice with your own or a shared deck. Try mulligans, play turns and undo moves without changing the saved deck.",
      "Desktop has a full table with card details, drag and drop, and keyboard shortcuts. On phones, tap for card options or hold a card in hand to play it."
    ],
    android: [
      "Play test is also available on the web, with a larger table and keyboard shortcuts on desktop."
    ]
  },
  {
    v: "2.4.180",
    d: "2026-12-30",
    en: [
      "Host Booster Draft and Sealed events on the web. Invite Playgroup friends or share a link or QR code.",
      "Follow the same seating, pick and round clocks as Android players. Open Life Tracker at your table, submit results and review standings.",
      "Ghost players can scan or search each booster. Organizers can review saved lists and confirm card returns.",
      "Choose event alerts, sounds and vibration in Event preferences."
    ],
    android: [
      "Friends can now host and join your Limited events in the web app using the same clock, pairings and scores."
    ]
  },
  {
    v: "2.4.179",
    d: "2026-12-30",
    en: [
      "On Android, open Deck actions and tap Play test to try opening hands, take mulligans and play turns solo. Your deck and game log stay unchanged.",
      "Updated the deck combo catalog."
    ]
  },
  {
    v: "2.4.178",
    d: "2026-12-30",
    en: [
      "Category headings are white again in dark themes. Reply links, other highlighted text and the deck view picker now use your secondary color.",
      "The deck view picker stays on the right while you scroll through the other banner controls.",
      "Updated the deck combo catalog."
    ]
  },
  {
    v: "2.4.177",
    d: "2026-12-29",
    en: [
      "Use the yellow + in Game log to record a game. In Add friend or Shared decks, tap + to enter a player or deck name.",
      "Decks open in ascending mana value order. Likes sit beside the description, and the banner shows just the price.",
      "Your secondary color now highlights more headings, menus and selected options.",
      "Trades with friends on Stef’s app show the same receive and give panels, totals and balance. Cancel trade also works for offers waiting to send, and closed trades leave the tabs."
    ]
  },
  {
    v: "2.4.176",
    d: "2026-12-29",
    en: [
      "Deck colors now sit beside the title, with the card count below. Use the icons to switch between Stacks, Tiles and List.",
      "In Log a game, choose Add friend and Enter name to include someone outside your Playgroup. Guests can win too. The separate opponent field is gone."
    ]
  },
  {
    v: "2.4.175",
    d: "2026-12-29",
    en: [
      "See friends’ avatars and shared deck counts when logging a game. Pick a friend to choose their deck, or select None of these.",
      "Swipe across the deck banner to see all controls in one row. Win rate sits just before combos."
    ]
  },
  {
    v: "2.4.174",
    d: "2026-12-29",
    en: [
      "With no cards selected, tap + in your deck and choose Log a game. Record a win or loss, add friends and optionally choose their shared decks. Mark the winner after a loss.",
      "Your win rate appears beside your deck’s colors. Tap it to review your games.",
      "Updated the deck combo catalog."
    ]
  },
  {
    v: "2.4.173",
    d: "2026-12-29",
    en: [
      "Tap the star when creating a deck or in Deck settings to add it to Favorites. Tap again to remove it.",
      "Already scanned messages now appear at the top of the scanner beside the camera controls.",
      "Edits start syncing sooner. Check the sync status in your account while changes are uploading."
    ],
    android: [
      "Choose a printing from a full-screen list with the card name in the header and separate Nonfoil and Foil options where available.",
      "Deck deletions and settings changes appear immediately. A short status message shows when your changes have synced.",
      "Tap the star when creating a deck or in Deck settings to add it to Favorites. Tap again to remove it.",
      "Already scanned messages now appear at the top of the scanner beside the camera controls."
    ]
  },
  {
    v: "2.4.172",
    d: "2026-12-29",
    en: [
      "Join a Booster Draft by QR code, link or event code. Enter a username and wait for the organizer to approve your seat. No account is needed when guests are allowed.",
      "Selecting a set fills in the booster size. Seats are shuffled automatically and the pick timer starts off."
    ],
    android: [
      "Join a Booster Draft as a guest with a username. You can return to your seat on the same device. The Local draft shortcut is hidden in Limited Events.",
      "Choosing a set updates the booster size. Ghost scans use that set’s booster printings, including bonus cards where available.",
      "Save or create an event from the fixed header and schedule it with the updated date and time picker.",
      "Seats are shuffled automatically. The pick timer starts off, and a pause icon appears beside the clock when paused. Opened boosters stay hidden during picks.",
      "Enter match results with just the win and draw counters. Finishing the event locks the scores."
    ]
  },
  {
    v: "2.4.171",
    d: "2026-12-29",
    en: [
      "Trade with friends on Stef’s Deckhand. Pick shared binder cards, offer spare copies, and review or counter a request in Playgroup.",
      "Each player finishes separately. Deckhand checks your spare copies before updating your collection and trade history.",
      "Wants sharing with the other app is off by default. Turn it on in My Profile under Profile actions."
    ],
    android: [
      "Request a trade with a friend on Stef’s Deckhand from Playgroup, a shared binder or Wants.",
      "Review offers, counter, and check the combined balance. Finish your side to update your collection and trade history.",
      "Choose whether to share Wants with these friends in My Profile. Sharing starts off."
    ]
  },
  {
    v: "2.4.170",
    d: "2026-12-29",
    en: [
      "Android Limited Events now save ghost players’ booster lists for return checks and later review."
    ],
    android: [
      "Scan or search for every card in each ghost booster. You and the organizer can review the saved lists in event history, even after returning the cards.",
      "Limited Events now shows the set, time and location on a full-width banner beneath the frosted header.",
      "See active events and unread Playgroup notifications on the main menu icons. Limited Events sits above Trade and News follows Land Calculator."
    ]
  },
  {
    v: "2.4.169",
    d: "2026-12-29",
    en: [
      "Android players can now run Booster Draft and Sealed events with friends, shared timers, pairings and standings.",
      "Updated the deck combo catalog."
    ],
    android: [
      "Open Limited Events to host a Booster Draft or Sealed prerelease. Invite Playgroup friends, share a QR code or add guests.",
      "Follow synchronized picks, deck construction and rounds. Open Life Tracker from your matchup and hold the round timer to turn it toward the other player.",
      "Enter results and see Swiss standings. Organizers can adjust time, tables and scores.",
      "When ghosting is enabled, ghost players photograph each opened booster. Organizers review the photos and confirm returned cards after play.",
      "Skipping a high roll now keeps the winning player highlighted.",
      "Updated the deck combo catalog."
    ]
  },
  {
    v: "2.4.168",
    d: "2026-12-29",
    en: [
      "Sync failures now send technical details and stack traces to the Deckhand developer automatically. Reports exclude your email, deck names and card data.",
      "Reports retry in the background when you reconnect. Repeated errors are grouped to limit duplicate emails."
    ],
    android: [
      "Sync errors and changes that need review now send technical details and stack traces to the developer. Reports exclude your email, deck names and card data.",
      "Reports retry in the background. Edits that succeed on automatic retry stay quiet."
    ]
  },
  {
    v: "2.4.167",
    d: "2026-12-29",
    en: [
      "Life, poison and commander damage adjustments disappear 2.5 seconds after the last tap. Each counter has its own timer.",
      "Correcting lethal damage or poison returns a player to turn order once all defeat conditions are cleared.",
      "Saved games remember the turn timer. Hiding the tab pauses the clock and saves your latest change.",
      "Starting player and Highest Roll animations block accidental score changes during the spin."
    ],
    android: [
      "Life, poison and commander damage adjustments fade after 2.5 seconds. Opening player options or changing another player’s score keeps the original timer.",
      "History groups rapid changes over the same interval as the table.",
      "The chosen player stays highlighted while the starting player or Highest Roll result is shown, even if you skip the animation."
    ]
  },
  {
    v: "2.4.166",
    d: "2026-12-29",
    en: [
      "Life Tracker keeps each player’s last change visible through player options and handles simultaneous taps. A new count starts after a pause or turn change.",
      "Restarting saves the final tap. New saved games keep their format and timer information for Android.",
      "Scanner settings can ignore repeat card names for 500 ms, including different printings.",
      "Deck combo detection uses the latest Commander Spellbook catalog."
    ],
    android: [
      "Poison and commander damage now adjust the right counters. Holding minus only removes the amount recorded.",
      "Commander damage uses 16 in Pauper Commander, 21 in Commander and is disabled in Duel Commander.",
      "Life changes stay visible when you open player options. Simultaneous taps, counter updates and turn changes keep the latest score.",
      "Optionally ignore repeat card names for 500 ms in scanner settings. Separate binder pockets are rechecked after the pause.",
      "Updated the deck combo catalog."
    ]
  },
  {
    v: "2.4.165",
    d: "2026-12-29",
    en: [
      "Create a deck directly from Android scan history. Basic lands stay proxies in virtual decks.",
      "Mixed selections keep their foil finishes when synced from Android."
    ],
    android: [
      "Select scans and tap + to create a deck or add them to an existing deck in one step.",
      "An unrelated sync conflict no longer blocks a new deck. Tap Review sync conflict to see the pending change and your options.",
      "Adds to decks, binders and Wants can wait for a background refresh. Scans keep duplicate quantities in Wants and mixed selections keep their foil finishes."
    ]
  },
  {
    v: "2.4.164",
    d: "2026-12-28",
    en: [
      "Join your friend’s original Deckhand discussion from Inspiration when the public deck can be matched. Other visitors can join once the creator’s server enables public comments.",
      "Hide activity now appears first in My Profile actions."
    ],
    android: [
      "Friends’ Wants show card images without repeated names. Hide activity is first in My Profile actions.",
      "Open a matching friend’s Deckhand discussion from Inspiration. Public comments require support from the creator’s server."
    ]
  },
  {
    v: "2.4.163",
    d: "2026-12-28",
    en: [
      "See online status on each friend’s avatar. In My Profile, open Profile actions to hide your current activity while staying visible online.",
      "Copy your full User ID from Add friends.",
      "Comment, reply and like comments on shared decks across Deckhand apps. Reply and like notifications take you back to the conversation.",
      "Browse friends’ shared binders when both apps support it. New binders start private. Existing sharing settings stay the same."
    ],
    android: [
      "Online status appears on avatars. Hide your activity in Profile actions or copy your User ID in Add friends.",
      "Discuss shared decks across apps and open replies and likes from notifications.",
      "Browse shared binders when both apps support it. New binders start private and existing visibility stays unchanged."
    ]
  },
  {
    v: "2.4.162",
    d: "2026-12-28",
    en: [
      "Open a friend’s profile and choose View friends to meet players from either Deckhand app once both servers support friend lists.",
      "Send a friend request or accept an invitation directly from the list."
    ],
    android: [
      "View friends now works across Deckhand apps when both servers support friend lists. Send or accept requests directly from the list."
    ]
  },
  {
    v: "2.4.161",
    d: "2026-12-28",
    en: [
      "A friend’s Wants now shows the cards without captions. A badge marks multiple copies, and selected cards have a full outline.",
      "On desktop, browse two columns and right-click to add a card to your Wants or offer a spare in a trade.",
      "Card details opened from a friend’s Wants on desktop show your collection count without the + and − controls."
    ],
    android: [
      "A friend’s Wants now shows the cards without captions. A badge below the mana cost shows how many copies they want when it’s more than one."
    ]
  },
  {
    v: "2.4.160",
    d: "2026-12-28",
    en: [
      "Hold cards in a friend’s Wants and tap + to add them to your Wants or offer spare copies in a trade.",
      "Open a wanted card and use + to start or update a trade.",
      "On desktop, find your friend’s name and the want list filter in the header."
    ],
    android: [
      "Hold cards in a friend’s Wants and tap + to add them to your Wants or offer spare copies in a trade.",
      "Open a wanted card and use + to start or update a trade.",
      "Flip double-sided cards using the button halfway down the left edge of the card."
    ]
  },
  {
    v: "2.4.159",
    d: "2026-12-28",
    en: ["On desktop, your friend’s name now lines up with “Me” on the left of the trade panel."],
    android: ["This release updates the desktop trade layout. Android functionality is unchanged."]
  },
  {
    v: "2.4.158",
    d: "2026-12-28",
    en: [
      "New binders are visible to friends by default. You can make them private before saving.",
      "Select spare cards from a friend’s Wants to start or update a trade.",
      "Choose binders and Wants lists in compact dialogs, with selection actions in the same order as Android.",
      "The trading partner’s name now aligns with the right edge on desktop."
    ],
    android: [
      "New binders are visible to friends by default. You can make them private before saving.",
      "Select spare cards from a friend’s Wants to start or update a trade.",
      "Select all matching cards and add spare copies to your trade from the collection menu."
    ]
  },
  {
    v: "2.4.157",
    d: "2026-12-28",
    en: [
      "Accept a friend’s trade to add requested spare cards to your offer for review. You can remove them before confirming.",
      "Open a friend’s profile from their name in Trade and use the standard Change printing icon on offered cards."
    ],
    android: [
      "Accept a friend’s trade to add requested spare cards to your offer for review. You can remove them before confirming.",
      "Tap a trading partner’s name to open their profile and browse the binders they share."
    ]
  },
  {
    v: "2.4.156",
    d: "2026-12-28",
    en: [
      "Use + in All wants or a named want list to import a pasted list, TXT or CSV file.",
      "The land calculator starts with your commander’s strategy and remembers your switch and land offset per deck."
    ],
    android: [
      "Use + in All wants or a named want list to import a pasted list, TXT or CSV file.",
      "Turn a detected land strategy on or off with one switch. Your deck keeps its land offset either way."
    ]
  },
  {
    v: "2.4.155",
    d: "2026-12-28",
    en: [
      "See the published bracket and visibility of decks from friends on supported servers.",
      "Inspiration shows the creator’s name without the Deckhand prefix."
    ],
    android: [
      "See published brackets and visibility for shared decks on supported servers.",
      "Removed the Deckhand prefix in Inspiration and the border around the shared deck menu."
    ]
  },
  {
    v: "2.4.154",
    d: "2026-12-28",
    en: [
      "Discover public decks from Stef’s Deckhand alongside local decks in Inspiration.",
      "Open a creator’s profile from a shared deck to browse their decks or send a friend request."
    ],
    android: [
      "Discover public decks from Stef’s Deckhand in Inspiration.",
      "View a deck creator’s profile and invite them to your playgroup. The profile menu now has a borderless icon."
    ]
  },
  {
    v: "2.4.153",
    d: "2026-12-27",
    en: [
      "Open shared decks from friends on other Deckhand servers in their profile or Shared With Me once both servers support deck sharing."
    ],
    android: [
      "View friends’ shared decks across compatible Deckhand servers from their profile or Shared With Me."
    ]
  },
  {
    v: "2.4.152",
    d: "2026-12-27",
    en: [
      "Mark basic lands as proxies in your deck, individually or in a selection. The markers sync across devices and stay out of your collection and Wants."
    ],
    android: [
      "Mark basic lands as proxies without blocking sync for the rest of the selection. For a pending proxy change, choose Apply change in Account & Sync.",
      "Deckhand now warns you before a basic land can block a binder addition."
    ],
  },
  {
    v: "2.4.151",
    d: "2026-12-26",
    en: [
      "Open a deck from the other Deckhand app in a read-only preview. Choose Import deck to save a copy.",
      "Find and invite players from both apps in a friend’s list. Profiles now show names without user IDs.",
      "Expand or collapse a whole comment thread beside Reply."
    ],
    android: [
      "Preview linked deck lists before choosing Import deck.",
      "Invite players from the other Deckhand app through a friend’s list. Profiles now show names without user IDs.",
      "Find the thread controls next to Reply."
    ],
  },
  {
    v: "2.4.150",
    d: "2026-12-26",
    en: [
      "Mobile web profiles now match Android’s action menu, Wants and binder layouts.",
      "Invitations from @deckhand find the player in Playgroup after sign-in. Choose Add to send a request.",
      "Use Open in Deckhand on local invitations and shared deck links, even when signed out.",
      "Android opens linked deck lists in Import deck for review."
    ],
    android: [
      "Invitations from @deckhand find the player in Playgroup after sign-in. Choose Add to send a request.",
      "Open local invitations and shared decks in the other Deckhand app without signing in.",
      "Review linked deck lists in Import deck before saving."
    ],
  },
  {
    v: "2.4.149",
    d: "2026-12-26",
    en: [
      "The Android binder scanner handles reflections and curved pages better, checks uncertain printings again and adapts to your phone’s processing speed."
    ],
    android: [
      "Multiple retries difficult angles and curved edges, skips empty sleeves and suggests when to move back or tilt the phone.",
      "Clearer views can improve unreviewed printings. A close set symbol match can preselect a printing during review.",
      "Scanning adapts to your phone’s speed. Turn on Scan debugging to see recognition times."
    ],
  },
  {
    v: "2.4.148",
    d: "2026-12-26",
    en: [
      "Replies share one indent. See who each reply is addressed to and expand or collapse the entire conversation beneath the original comment.",
      "The Android binder scanner saves matches directly to history as you change angles and finds card edges more reliably on colored pages."
    ],
    android: [
      "Multiple saves cards directly to scan history. Tilt the phone to pick up missed cards and review printings later.",
      "Improved recognition on colored binder pages. Tap Next page after turning the page to count repeated cards again.",
      "Long reply chains stay readable with one indent and one control below the original comment to show or hide all replies."
    ],
  },
  {
    v: "2.4.147",
    d: "2026-12-26",
    en: [
      "The Android scanner now finds cards automatically across different binder layouts. Single shows scanned cards beside the camera controls."
    ],
    android: [
      "Multiple finds and tracks cards as you move the phone. Keep whole cards in view across different binder layouts, including partially filled pages.",
      "Single shows the latest scan at the top beside the stacked history and flashlight buttons."
    ],
  },
  {
    v: "2.4.146",
    d: "2026-12-26",
    en: [
      "The Android update adds experimental live scanning for 3 × 3 binder pages. Switch between Single and Multiple at the bottom of the camera."
    ],
    android: [
      "Slide from Single to Multiple to scan a 3 × 3 binder page. Multiple is experimental and downloads a matching catalog on first use.",
      "Review the cards and printings together, then add your selection to scan history."
    ],
  },
  {
    v: "2.4.145",
    d: "2026-12-26",
    en: [
      "Playgroup opens as a full page on mobile. Header actions stay white on both web layouts.",
      "Ask AI Judge uses your theme color. The round gavel stays gray until your question is ready.",
      "Read format summaries at a glance and search ban lists by format, card name or status."
    ],
    android: [
      "Header actions stay white, with a dark backing on light themes.",
      "Ask AI Judge uses your theme color for controls and a gray button for an empty question."
    ]
  },
  {
    v: "2.4.144",
    d: "2026-12-26",
    en: [
      "Personal and friend trades now share a compact bottom bar. Pay or Get shows the difference between the two offers.",
      "Removed the waiting message and the generic estimated prices note on the web."
    ],
    android: ["See how much to pay or get between Cancel and Confirm in personal and friend trades."]
  },
  {
    v: "2.4.143",
    d: "2026-12-26",
    en: [
      "Playgroup now scrolls behind a frosted title bar.",
      "Desktop profile titles now blur the artwork and decks scrolling underneath. Profile deck boxes show the format below a smaller deck name."
    ],
    android: ["Playgroup now scrolls behind a frosted title bar."]
  },
  {
    v: "2.4.142",
    d: "2026-12-26",
    en: [
      "Shared decks recognize legal cards such as Dance of the Dead even when a lookup returns a Magic Online printing.",
      "Select a shared deck’s warning icon to see format violations and house rules in a popup."
    ],
    android: [
      "Shared decks keep house rule explanations inside the format warning dialog."
    ]
  },
  {
    v: "2.4.141",
    d: "2026-12-26",
    en: [
      "Anyone signed in can comment on public Deckhand decks. Earlier friends-only conversations stay private.",
      "Shared decks flag format violations and explain which cards the owner’s house rules allow. The three-dot menu has a round border and smaller icons.",
      "Desktop profiles have a translucent backdrop and clearer actions. Notifications have separators.",
      "In Inspiration, the desktop deck size slider now sits to the left of the tabs."
    ],
    android: [
      "Comment on public Deckhand decks while signed in, even if the owner isn’t a friend.",
      "Shared decks explain format violations and house rules. The three-dot menu has a round border.",
      "Separators make notifications easier to scan."
    ]
  },
  {
    v: "2.4.140",
    d: "2026-12-26",
    en: [
      "Decks, binders and collections now show names and details below the artwork, with badges above. Shared With Me uses the same desktop sizing as My Decks.",
      "Desktop sidebar buttons stay the same size in shorter windows. In Inspiration’s Decks tab, search, filters, sorting and tile size are in the desktop header.",
      "Deck filters are simpler, with a highlighter icon on mobile. Recent changes label Maybeboard additions and removals.",
      "Your friends can see which deck you’re editing when its sharing is set to Friends."
    ],
    android: [
      "Open deck filters with the highlighter icon. Tap the mana curve chart to filter by mana value.",
      "Recent changes label Maybeboard additions and removals.",
      "Your friends can see which deck you’re editing when its sharing is set to Friends."
    ]
  },
  {
    v: "2.4.139",
    d: "2026-12-26",
    en: [
      "Friends from another Deckhand server now use the same profile banner and nickname actions. Online status and activity appear when their server shares them.",
      "Find the deck format under the title and combos directly before the bracket.",
      "See the cards in each combo side by side. Swipe or scroll across longer combos."
    ],
    android: [
      "View friends from other Deckhand servers in the regular profile layout, set a private nickname and see activity when shared.",
      "Find the format under the deck title and combos next to the bracket.",
      "Swipe through card images in longer combos.",
      "Convert between virtual and normal decks in Deck Actions. Choose spare copies when converting back."
    ]
  },
  {
    v: "2.4.138",
    d: "2026-12-26",
    en: [
      "See detected combos in the deck banner and open their setup instructions. Two-card combos now count toward Commander bracket estimates.",
      "Keep Card Details open when changing quantities or switching Proxy.",
      "Jump to the top of Search when no cards are selected. Hide illegal and Un-set cards by default.",
      "Pick multiple mana symbols in the simplified Inspiration filters."
    ],
    android: [
      "See deck combos and their setup instructions. Two-card combos now count toward Commander bracket estimates.",
      "Keep Card Details open when changing quantities or switching Proxy.",
      "Highlight deck filter matches or hide other cards. Find spare, owned and missing cards in virtual decks.",
      "Jump to the top of Search and hide illegal and Un-set cards by default.",
      "Scroll the Inspiration search bar with results and filter by multiple mana symbols."
    ]
  },
  {
    v: "2.4.137",
    d: "2026-12-25",
    en: [
      "Change Printing shows where you keep each copy, including binders and decks.",
      "Desktop printing tiles align set icons and prices on the right. Foil-only printings have a checked, disabled Foil button."
    ],
    android: ["This release updates Change Printing on the web. Android features are unchanged."]
  },
  {
    v: "2.4.136",
    d: "2026-12-25",
    en: [
      "Choose or create a want list while adding cards. Date added now sorts manual wants, individual lists and proxies.",
      "Open the Playgroup bell for recent comments, likes and requests. Unseen activity is highlighted.",
      "See open trades above friends with card counts and the value difference. Friends see Trading cards while you trade.",
      "Profiles fit two decks per row. Desktop Playgroup panels have centered titles and a back arrow.",
      "Share type uses the public globe. Desktop trade controls match mobile.",
      "Desktop rarity symbols are wider in filters and binders."
    ],
    android: [
      "Filter cards by multiple rarities at once.",
      "Create a want list while adding cards.",
      "Check the Playgroup bell for new and earlier notifications.",
      "See open trades, quantities and value differences above friends. Trading now shows the correct activity."
    ]
  },
  {
    v: "2.4.135",
    d: "2026-12-25",
    en: [
      "Highlight or filter spare, owned or missing cards in virtual decks. See which binders and decks hold them across printings.",
      "Open Playgroup and profiles in the left desktop panel. The icon shows unread comments and pending requests.",
      "Adjust collection counts beside the printing in desktop card details and find grouped selection actions.",
      "Right-click a deck card to edit its tags.",
      "Choose foil below the artwork on desktop. Foil-only printings select that finish automatically."
    ],
    android: [
      "Highlight or filter spare, owned or missing cards in virtual decks and see where you keep them. Spare copies exclude cards in Playing."
    ]
  },
  {
    v: "2.4.134",
    d: "2026-12-25",
    en: [
      "Right-click cards in your decks, collection or Wants on desktop for quick actions.",
      "Replace a proxy with a spare copy from a binder or add a new copy when none are available.",
      "Open Trend Price in the right panel and return to the same card.",
      "Create personal tags with Scryfall names and filter a deck by user tags only."
    ],
    android: [
      "Personal tags with the same name as a Scryfall tag now work on the web too."
    ]
  },
  {
    v: "2.4.133",
    d: "2026-12-25",
    en: [
      "Highlight cards you own in a virtual deck, including other printings.",
      "Choose spare copies by location, printing and finish when converting to a normal deck.",
      "Virtual decks lock the Proxy control and explain why adding cards leaves your originals in place.",
      "New decks use a fillable puzzle piece for virtual mode. Share type choices now show their icons."
    ]
  },
  {
    v: "2.4.132",
    d: "2026-12-25",
    en: [
      "Large collections now use more browser storage so cloud saving can finish when localStorage fills up.",
      "Account & Sync distinguishes browser storage problems from connection errors.",
      "Binder tiles show who can view them. Visibility is at the top of Binder settings.",
      "Browse a friend’s shared binders by cover, then search, filter and sort one binder or all of them."
    ],
    android: [
      "Binder tiles show who can view them. Visibility is at the top of Binder settings.",
      "Browse a friend’s shared binders by cover, then search, filter and sort one binder or all of them."
    ],
  },
  {
    v: "2.4.131",
    d: "2026-12-25",
    en: [
      "Playgroup supports exact User ID searches, invitations and friend profiles across the two Deckhand servers once both are connected.",
      "Your full address ends in @mtgdeckhand. Username searches stay on your own server."
    ],
    android: [
      "Find friends by their full User ID across both Deckhand servers once connected. Accept invitations and open friend profiles in Playgroup."
    ],
  },
  {
    v: "2.4.130",
    d: "2026-12-25",
    en: [
      "Share individual binders with friends from Binder settings. Binders stay private until you choose to share them.",
      "Open View binders in Profile actions to browse a friend’s shared cards.",
      "Deck prices now reflect the printing, finish and number of copies.",
      "Settings uses the Android icons. The Android download is marked Recommended, and Trade search has more space.",
      "Removed the Wants notification setting. Individual price alerts are still available on the web."
    ],
    android: [
      "Share a binder with friends from Binder settings and browse shared binders from Profile actions.",
      "Deck prices update when you switch printing or finish.",
      "Choose your startup page and color scheme together in Personalization.",
      "Ban lists and Trade search have more space. Use the three dots to change the ban list format.",
      "Profile actions are more compact. Removed daily Wants reminders."
    ],
  },
  {
    v: "2.4.129",
    d: "2026-12-24",
    en: [
      "Change printing beside the collection count. Tap the puzzle piece to toggle Proxy. Tags sit beside Trend and Salt.",
      "Choose None to turn off grouping in My Decks or the decklist.",
      "My Profile now shows your username and avatar in Playgroup.",
      "Shared With Me has a new shortcut on the web. Mobile Settings icons follow your color scheme.",
      "Android shows which decks need each card in Proxies.",
    ],
    android: [
      "See which decks need each proxy in Wants.",
      "Choose None to turn off grouping in My Decks or the decklist.",
      "Find Change printing beside the collection count, toggle Proxy with the puzzle piece and open tags beside Trend and Salt.",
      "My Profile now shows your username and avatar in Playgroup.",
    ],
  },
  {
    v: "2.4.128",
    d: "2026-12-24",
    en: [
      "Find your User id below Username in Account & Sync. Routine syncs keep the buttons in place.",
      "Pick an avatar in My Profile. Give friends private nicknames and see what they’re doing while online.",
      "Playgroup now appears above Trade in the mobile web menu.",
      "See Commander brackets on deck boxes in Shared With Me, Inspiration and player profiles.",
      "Deck checks allow up to nine copies of Nazgûl and seven copies of Seven Dwarves.",
      "Android 1.0.15 lets you tap Foil to pick a foil printing. Search from a deck to see that deck first and expand Other decks when needed.",
    ],
  },
  {
    v: "2.4.127",
    d: "2026-12-24",
    en: [
      "Find New want list below New binder. Hold a list to rename it, change who can see it or delete it.",
      "Want lists are shared with friends by default. Choose Private to hide a list and its cards from friends.",
      "Deleting a list clears its cards from All wants unless another list or deck still needs them.",
      "Filter a friend’s wants by list and enjoy more space around search.",
      "Android 1.0.14 shows two overlapping cards for Copy deck list.",
    ],
  },
  {
    v: "2.4.126",
    d: "2026-12-24",
    en: [
      "Use the three dots to import or copy a shared deck. Hold cards to add them to a binder, deck or want list.",
      "Inspiration decks show likes on the right with a simple heart outline.",
      "Create named want lists from Collection and add cards from Search, decks or Inspiration.",
      "See all wants together or open Proxies to focus on deck proxies. List names stay private.",
      "Find Show replies and Hide replies beside Reply on the right of a comment.",
      "Price links are underlined and trend charts leave more room for the line.",
      "Android 1.0.13 also shows your friend's name under Wants and limits mana production colors to your commanders' identity.",
    ],
    android: [
      "Use the three dots to import or copy a shared deck. Hold cards to add them to a binder, deck or want list.",
      "Inspiration decks show likes on the right with a simple heart outline.",
      "Organize cards into named want lists. Find Proxies and All wants together in Collection.",
      "See whose wants you’re viewing and tap the underlined price for a wider 30-day chart.",
      "Expand or collapse threads next to Reply on the right.",
      "Commander stats hide mana production colors outside the deck’s color identity.",
    ],
  },
  {
    v: "2.4.125",
    d: "2026-12-24",
    en: [
      "Open My Profile in Playgroup to preview your shared decks and choose banner art. Find friend actions under the three dots.",
      "Collapse comment replies and expand them again.",
      "Foil-only printings show a fixed foil choice. Deck cards now use the shorter Proxy label.",
      "Android 1.0.12 adds foil selection when searching or changing a printing and disconnects Google sign-in after account deletion.",
    ],
    android: [
      "Preview My Profile, change its banner and open friend actions from the three dots.",
      "Choose foil when adding a search result or changing a printing. Foil-only cards are selected automatically.",
      "Collapse comment threads and spot the Proxy option by its puzzle icon.",
      "Deleting a linked account opens Google disconnection automatically.",
    ],
  },
  {
    v: "2.4.124",
    d: "2026-12-24",
    en: [
      "Undo and redo individual changes from the centered Life Tracker history table.",
      "See a popup when a friend cancels a trade or declines your request. Trade search has more space and a simpler Add button.",
      "Find Tags beside In collection and EDHREC Salt beside Trend in card details.",
      "Android 1.0.11 opens Deckhand website links in the installed app.",
    ],
    android: [
      "Open Deckhand website links directly in the app.",
      "Undo and redo individual changes from the centered Life Tracker history table.",
      "See a popup when a friend cancels a trade or declines your request. Trade search has more space and a simpler Add button.",
      "Find Tags beside In collection and EDHREC Salt beside Trend in card details.",
    ],
  },
  {
    v: "2.4.123",
    d: "2026-12-24",
    en: [
      "See starting life from each seat in phone-shaped New game previews.",
      "Life Tracker shows a running total on the side you tap or hold. Android 1.0.10 also simplifies Game settings.",
      "Filter Inspiration decks by completion, based on the card count for their format.",
      "Clear active Search filters with the X and keep the card name.",
      "Comments opened from notifications have a softer highlight and more space around the avatar.",
    ],
    android: [
      "See starting life from each seat in phone-shaped New game previews.",
      "Life Tracker shows a running total on the side you tap or hold. Game settings now focus on toggles.",
      "Filter Inspiration decks by completion, based on the card count for their format.",
      "Clear active Search filters with the X and keep the card name.",
      "Comments opened from notifications have a softer highlight and more space around the avatar.",
    ],
  },
  {
    v: "2.4.122",
    d: "2026-12-24",
    en: [
      "Use Share app below Ban lists to send someone a link to Deckhand.",
      "Filter public decks by format, color identity and creation date. Like counts sit beside deck names.",
      "Open filters from the search bar in all three Inspiration tabs.",
      "See the owner’s username beneath a shared deck’s title, and the set and collector number below a card’s name.",
      "Android 1.0.9 adds color symbols to shared decks, simplifies selection counts and moves Wants to Add Cards To.",
    ],
    android: [
      "Send a Deckhand link from Share app in the main menu.",
      "See deck colors in Shared With Me and friend profiles, usernames beneath shared deck titles and likes beside deck names in Inspiration.",
      "Filter public decks by format, colors and date. Find filters in each Inspiration search bar.",
      "Add selected cards to Wants under Collection, even with Proxy on. The selection button shows only the count.",
      "Card details show the set and collector number below the name, with room for longer titles.",
    ],
  },
  {
    v: "2.4.121",
    d: "2026-12-24",
    en: [
      "Find public decks by name, commander or username in Inspiration. Sort by newest or most liked in the search bar.",
      "Open Inspiration from Card options and change printings beside the add button.",
      "Deck likes now sit beside the deck colors.",
      "Android 1.0.8 adds card searches in Inspiration and groups Add Cards To by destination.",
    ],
    android: [
      "Search for cards and commanders in Inspiration. Find public decks by deck name, commander or username and sort the results.",
      "Open Inspiration from Card options. Tap the two arrows beside the card controls to change printing.",
      "Add Cards To shows selected names, a proxy icon and grouped destinations.",
      "Find the Like button next to the colors in the deck banner.",
    ],
  },
  {
    v: "2.4.120",
    d: "2026-12-24",
    en: [
      "Open a Playgroup profile and tap the friend count to see who else they play with.",
      "Send a friend request or accept an invitation directly from the list on the web and Android 1.0.7.",
      "Open a trade card to review the printing and finish. Changes to a shared offer need fresh confirmation.",
      "Accepted trades open in the Trade page. Scroll through compact tabs to manage more than four trades.",
      "Search loads more cards as you scroll. Hold a result to select cards and add them to a binder or deck.",
    ],
    android: [
      "Tap the friend count on a Playgroup profile to see their friends.",
      "Send or accept friend requests there and see which requests are already pending.",
      "Tap a trade card to review its details or change the printing and finish of your offer.",
      "Accepted trades open in the Trade page with scrolling tabs and no four-trade limit.",
      "Search loads more cards as you scroll. Hold a result to select cards and add them to a binder or deck.",
    ],
  },
  {
    v: "2.4.119",
    d: "2026-12-24",
    en: [
      "Accept or decline a trade in Deckhand or open the request from its notification.",
      "Trade with a friend using the familiar card layout and bottom action bar. Your friend’s username appears under the title.",
      "Android 1.0.6 adds background delivery for Playgroup alerts and keeps trade controls steady during updates.",
    ],
    android: [
      "Receive Playgroup alerts in the background on supported devices.",
      "Accept or decline a trade in the app or tap its notification to open the invitation.",
      "See your friend’s username under Trade. Both trade screens now share a bottom bar and keep buttons steady while syncing.",
    ],
  },
  {
    v: "2.4.118",
    d: "2026-12-24",
    en: [
      "On the web and Android 1.0.5, comment alerts show who commented, replied or liked your comment. Open an alert to jump to the highlighted comment.",
      "Tap the heart to like a deck or comment. Tap again to undo.",
      "In Inspiration → Decks, choose Most liked to see popular public decks.",
    ],
    android: [
      "Open a comment, reply or like notification to see the highlighted comment in its deck.",
      "Tap the heart to like a deck or comment. Tap again to undo.",
      "Sort public decks by Most liked in Inspiration.",
    ],
  },
  {
    v: "2.4.117",
    d: "2026-12-24",
    en: [
      "Tag cards with @ in deck comments on the web and Android 1.0.4. Tap a card name for details or hover on desktop to preview it.",
      "Reply directly below a comment or on its right on wider screens.",
      "Mobile web has a full Shared With Me page, updated deck and collection tiles, and clearer menu and header icons.",
      "New passwords now require at least 10 characters.",
    ],
    android: [
      "Type @ and a card name in comments or replies to get suggestions. Tap an underlined card to see its details.",
      "Reply directly below a comment.",
      "New passwords now require at least 10 characters.",
    ],
  },
  {
    v: "2.4.116",
    d: "2026-12-24",
    en: [
      "Explore public decks in Inspiration on the web and Android 1.0.3. The newest publications appear first.",
      "Open a deck box to see the shared list and stats. Choose Public in deck settings to share yours.",
      "The other Inspiration tabs now read Commanders and Trending.",
    ],
    android: [
      "Browse public decks in Inspiration, newest first. Tap a deck box for the shared list and stats.",
      "Choose Public in deck settings to appear in Inspiration.",
      "Top commanders and Trending cards are now Commanders and Trending.",
    ],
  },
  {
    v: "2.4.115",
    d: "2026-12-24",
    en: [
      "See spare copies on friends’ Wants and ask friends for cards from your own Wants.",
      "Keep up to four trades open, switch between tabs and confirm from the bottom bar.",
      "Find cards outside your collection when you have no spare copy to give.",
      "Deck tabs now use icons. Standalone titles and history settings have cleaner dividers.",
      "Android 1.0.2 recognizes reversible printings such as Blood Crypt in deck checks.",
    ],
    android: [
      "Tap a friend in a wanted card’s details to start a trade or add a request to an existing one.",
      "Trade tabs, catalog suggestions and a bottom confirmation bar make it easier to manage four offers.",
      "Reversible lands keep their exact printing and appear in Lands.",
      "Deck tabs use icons. Clear history buttons are centered beneath a divider.",
    ],
  },
  {
    v: "2.4.114",
    d: "2026-12-24",
    en: [
      "Android 1.0.1 adds a Color or Type switch for the mana curve, Top subtypes and a breakdown of each Commander bracket.",
      "Desktop deck stats now preview recent changes, including edits shared by friends and in new share links.",
      "Expand full-width comments below Stats and hover to highlight a comment.",
      "Shared With Me opens as a page. Desktop navigation and deck action icons follow your color scheme.",
      "Opening Played With from Card Details keeps the desktop sidebar accessible.",
    ],
    android: [
      "Switch the mana curve between Color and Type. Tap a bar to see its cards.",
      "Explore the five most common subtypes for each card type in Stats.",
      "Tap a color-coded Commander bracket to see the estimate, the cards behind it and any manual override.",
      "Deck options now use the shorter labels Cover art, Share type and Format.",
    ],
  },
  {
    v: "2.4.113",
    d: "2026-12-24",
    en: [
      "Deckhand for Android 1.0.0 is here. Browse release notes by date and version in Settings.",
      "Show or hide your password during sign-in and account creation.",
      "Find Clear history in Life Tracker settings and a simpler list of notification options.",
      "Attach a photo or screenshot to a bug report or suggestion.",
      "Sliders follow your theme. Larger, slimmer rarity symbols appear in binders and filters.",
    ],
  },
  {
    v: "2.4.112",
    d: "2026-12-23",
    en: [
      "Android preview 0.56.0 distinguishes moving cards from adding them. Choose Proxy at the top when adding cards, and spot decks by their mana symbols.",
      "Stacked decks on Android now follow your swipe and settle on a full card when you stop scrolling.",
    ],
  },
  {
    v: "2.4.111",
    d: "2026-12-23",
    en: [
      "Export all or selected Wants to Cardmarket in batches of 150 entries, with optional expansion names.",
      "Open a card in Trade History to view its details without editing it. Missing prices no longer count as a fair trade.",
      "Android preview 0.55.0 adds a pencil beside each trader’s name, keeps history steady during background updates and moves bulk clearing to Settings.",
    ],
  },
  {
    v: "2.4.110",
    d: "2026-12-23",
    en: [
      "Android preview 0.54.0 brings guild-colored menu icons, clearer title bars, and more compact search filters. The menu logo and its glow now move together.",
      "Find the Android download at the top of the web menu or desktop Settings.",
      "Highest roll and starting player animations run a little slower on Android and the web.",
      "Life Tracker keeps + and − centered in player options. Hold either to change the score by 10 every half second."
    ],
  },
  {
    v: "2.4.109",
    d: "2026-12-23",
    en: [
      "Android preview 0.53.0 shows the deck or binder name while scanning. Tap + to save selected scans straight there.",
      "Scan history has outlined selection and removal buttons. The general scanner has a simpler destination picker.",
      "Android now uses the web app’s loading animation and Magic messages, with new icons for News, Playgroup, Personalization and feedback."
    ],
  },
  {
    v: "2.4.108",
    d: "2026-12-23",
    en: [
      "Android preview 0.52.0 brings 3D dice and coin tosses to the table. Pick a dice theme in Life Tracker settings. Watch the highlight land on the starting player or Highest Roll winner.",
      "Life Tracker has a brighter Start game button, more space around the timer and player controls beside each name. Defeated names are crossed out. Hold + or − to repeat changes of ten every second.",
      "View recent changes in Stats for Playgroup decks and newly shared links. Find Version & changelog in Android Settings."
    ],
  },
  {
    v: "2.4.107",
    d: "2026-12-23",
    en: [
      "Tap a life total to open player options. On the web, hold it to enter an exact value.",
      "Life Tracker on web and Android preview 0.51.0 has larger totals, darker counter buttons, a smoother counter menu and a wider Done button above the player name.",
      "Android shows a shorter defeat message."
    ],
  },
  {
    v: "2.4.106",
    d: "2026-12-23",
    en: [
      "Friend profiles have full-width commander art and show how long ago friends were online.",
      "Hold collection cards to add them to a deck or move them to a binder without creating extra copies.",
      "Life Tracker keeps the screen awake and holds its orientation during games on supported devices.",
      "Android preview 0.50.0 adds bug reports and feedback in Settings. The web menu now offers only the Android download.",
    ],
  },
  {
    v: "2.4.105",
    d: "2026-12-23",
    en: [
      "Web and Android preview 0.49.0 show commander art, online status, activity and shared decks on friend profiles.",
      "Hold a Playgroup friend or right-click their name to trade, view Wants or remove them.",
    ],
  },
  {
    v: "2.4.104",
    d: "2026-12-23",
    en: [
      "Web and Android preview 0.48.0 show friends’ Wants as read-only tiles. A checkmark means you have a spare copy.",
      "Replies now sit under the original comment. Hold a comment to open its menu there and use the paper airplane to send.",
      "Tap Other person in Trade to invite a Playgroup friend or reopen a shared trade.",
    ],
  },
  {
    v: "2.4.103",
    d: "2026-12-23",
    en: [
      "Web and Android preview 0.47.0 have smaller switches and a reordered Deck Actions menu. Hold a deck to change who can see it.",
      "Hold your own comment or right-click it to edit the text and keep its replies.",
      "Playgroup alerts start enabled for friend requests, comments and trades. Saved preferences are preserved.",
    ],
  },
  {
    v: "2.4.102",
    d: "2026-12-23",
    en: [
      "Web and Android preview 0.46.0 show comments with usernames, timestamps and Google photos or initials.",
      "Hold a comment or right-click it to reply or delete your own comment. Deck owners can also moderate their threads.",
      "Google sign-in now shows a single button to return to the Android app.",
    ],
  },
  {
    v: "2.4.101",
    d: "2026-12-23",
    en: [
      "Web and Android preview 0.45.0 show usernames first. Open a friend’s profile to see their activity, Wants and shared decks.",
      "Trade spare cards with a friend. Both players see the offer and must confirm before either collection changes.",
      "React to deck comments and choose device notifications for friend requests, comment activity and trade requests in Settings.",
    ],
  },
  {
    v: "2.4.100",
    d: "2026-12-23",
    en: [
      "Android preview 0.44.0 opens News by default and respects your saved startup page.",
      "Browse shared decks by nickname, collapse a friend’s decks, and invite new players using the plus button in Playgroup.",
      "Reply to individual comments in deck conversations. Deck warnings now sit beside the deck name.",
    ],
  },
  {
    v: "2.4.99",
    d: "2026-12-23",
    en: ["Android preview 0.43.1 fixes a launch crash while checking decks with matching hybrid colors enabled. Install the update over your current app to keep your data."],
  },
  {
    v: "2.4.98",
    d: "2026-12-23",
    en: [
      "Android preview 0.43.0 brings shorter headers, clearer Playgroup search and invitations, and a format picker and status filter for Ban Lists.",
      "Open card details from Recent Changes and tap Trend for up to 30 days of recorded prices for that printing and finish.",
      "Deck tiles show sharing status and Commander brackets. Change mobile banner artwork from Deck Actions.",
      "Android remembers land adjustments per deck and checks matching hybrid mana against commander colors.",
    ],
  },
  {
    v: "2.4.97",
    d: "2026-12-22",
    en: [
      "Mobile web and Android preview 0.42.0 show deck artwork behind the title bar. Colors sit beside the format and bracket, with search below the banner.",
      "Sort deck cards by price, lowest or highest first. Cards without a price appear last.",
    ],
  },
  {
    v: "2.4.96",
    d: "2026-12-22",
    en: [
      "Playgroup is here on web and Android preview 0.41.0. Invite friends by link or find their nickname in Account & Sync.",
      "Open Shared With Me in Decks to browse friends’ decks, see activity and leave comments. Playgroup shows new requests and unread comments.",
      "Signed-in decks start with Friends sharing. Existing decks stay private until you change Deck settings. Public currently shares with friends only.",
    ],
  },
  {
    v: "2.4.95",
    d: "2026-12-22",
    en: [
      "Mobile web and Android preview 0.40.0 show artwork, card count and cost in a deck banner. Edit the name, description, format and cover right there.",
      "Set a Commander bracket on Android or switch back to Automatic. Your choice is saved locally or synced with your account.",
    ],
  },
  {
    v: "2.4.94",
    d: "2026-12-22",
    en: [
      "Collection Value shows up to five gainers and five losers per printing and finish.",
      "Android preview 0.39.0 adds ungrouped collections and binders, simplifies grouping and keeps creation date sorting on the Collection home page in both directions.",
    ],
  },
  {
    v: "2.4.93",
    d: "2026-12-22",
    en: [
      "Change a printing directly in Trade on the web and in Android preview 0.38.0. Trade prices now use Cardmarket Price Trend for the selected printing and finish when available.",
      "Android shows trade edits immediately and keeps navigation visible while choosing cards.",
      "Combine more offline Android search filters, including mana, color identity, power, artist, tags and price.",
    ],
  },
  {
    v: "2.4.92",
    d: "2026-12-22",
    en: [
      "Android preview 0.37.0 suggests cards when you type @ in Ask AI Judge. The keyboard leaves more room for your question.",
      "Choose Follow up to keep the previous questions and cards, or New topic to start fresh.",
      "The Judge now searches related concepts and cross-referenced rules, and flags more answers with missing or conflicting evidence.",
    ],
  },
  {
    v: "2.4.91",
    d: "2026-12-22",
    en: [
      "Ask AI Judge now connects relevant rules for sacrifices in response and for trample with deathtouch. Player questions no longer trigger unrelated layer rules.",
    ],
  },
  {
    v: "2.4.90",
    d: "2026-12-22",
    en: [
      "Ask AI Judge keeps the model ready between questions and selects relevant rules and official rulings for attached cards.",
      "Android preview 0.36.0 and the web app show the rules used for each answer.",
    ],
  },
  {
    v: "2.4.89",
    d: "2026-12-22",
    en: [
      "Android preview 0.35.0 shows the turn number on a larger timer, rotates it toward the next seat and pauses it when you leave the table. Saved games remember the turn.",
      "Life history groups rapid taps. Player options have new counter icons, colored commander damage and illustrated dungeon maps with Initiative controls.",
      "Hold collection cards and use + to remove selected copies. Cards in Playing stay in your collection.",
      "Library backups save immediately after choosing a file. Sign-in has a clearer Google button and fewer actions, and swiping between tabs leaves more space.",
    ],
  },
  {
    v: "2.4.88",
    d: "2026-12-22",
    en: [
      "Android preview 0.34.0 opens shared decks with Stats, search, filters, sorting and deck layouts. Hold cards to select them or use + to import a copy.",
      "Browse commander decks ten at a time with illustrated covers, jump back to the top of Inspiration and group cards by Scryfall building tags.",
      "Life Tracker follows the table clockwise. Tap either half to change life, or open player options to track poison, damage and counters.",
      "Android backups now use compression without a password. Older encrypted files can still be restored. Google sign-in and scanner settings are easier to use.",
    ],
  },
  {
    v: "2.4.87",
    d: "2026-12-22",
    en: [
      "Android preview 0.33.0 adds Recommended and Similar tabs to Played With and As Commander, plus recent decks for commanders. Tap a suggestion to keep exploring.",
      "New deck links and QR codes open a preview in the installed Android app on supported devices. The browser remains available without the app.",
      "Inspiration shows card art without captions. Card details use smaller Oracle text.",
    ],
  },
  {
    v: "2.4.86",
    d: "2026-12-22",
    en: [
      "Android preview 0.32.0 saves compressed, password-protected library backups and restores them as separate local copies. Account & Sync now includes confirmed account deletion.",
      "New accounts require a username. Existing accounts can still sign in.",
      "Android refreshes synced deck history, follows the web Stats layout and shows token artwork with shorter source labels.",
      "Sort by creation date, group cards beside the sort control and mute land warnings per deck. Sliders and sharing controls are more compact.",
    ],
  },
  {
    v: "2.4.85",
    d: "2026-12-22",
    en: [
      "Android preview 0.31.0 adds a colored mana curve, recent changes, opening hands, token lists and castability estimates to deck stats.",
      "Deck tiles flag deck issues in red and land adjustments in yellow. Group cards from the search bar, sort in either direction and find Delete deck at the bottom of Deck Actions.",
      "Deck and binder tiles have smaller symbols and simpler captions. Find News below Trade in the animated main menu.",
      "Card additions and removals from synced Android decks now appear in deck history.",
    ],
  },
  {
    v: "2.4.84",
    d: "2026-12-22",
    en: [
      "Android preview 0.30.0 brings new deck and binder tiles, collection multiselect, smoother card browsing, grouped tags and stronger foil movement.",
      "Explore Played with and As commander, filter Inspiration by theme and color, and filter Spoilers by set and card properties.",
      "Life Tracker adds seating layouts, in-place player controls and redesigned saved games. Clear events without losing scores or saves.",
      "Updated the Android menu, account, scanner and color settings, trade history controls, Draft tools and Ask AI Judge."
    ],
  },
  {
    v: "2.4.83",
    d: "2026-12-21",
    en: ["Android preview 0.29.0 shows deck favorites and quantity changes immediately while syncing. Search bars line up across pages, the deck filter stays white and Confirm trade stays attached to the frosted header."],
  },
  {
    v: "2.4.82",
    d: "2026-12-21",
    en: ["Android preview 0.28.0 adds deck and binder cover art, compact collection tiles, clearer selection and expandable trade history. Hold a trade to delete it. Scanning shows the destination deck, imports are simpler, and deck checks fetch missing catalog entries."],
  },
  {
    v: "2.4.81",
    d: "2026-12-21",
    en: ["Android preview 0.27.0 adds binder icons, layout settings and auto-fill rules. Deck lists show names and mana costs with leaders side by side. Hold a deck for a compact menu, clear filters from search, and share links in one row. Category headings and icons are refreshed and routine sync messages are hidden."],
  },
  {
    v: "2.4.80",
    d: "2026-12-21",
    en: ["Android preview 0.26.0 separates collection value and card count into tabs with touch selection. Life Tracker has a new game setup, clearer scores and player counters. Dropdowns open beside their controls, and Inspiration no longer shows a search bar."],
  },
  {
    v: "2.4.79",
    d: "2026-12-21",
    en: ["Android preview 0.25.0 adds a deck menu on long press. Rename, favorite, duplicate, share, change format or delete a deck. Stacks now reveal cards as you scroll, with matching category headings and a consistent card type order."],
  },
  {
    v: "2.4.78",
    d: "2026-12-21",
    en: ["Android preview 0.24.0 adds offline search, animated random card refresh, clearer filters and a zoomable collection graph. Pick cards on both sides of Trade. Deck tiles now load their details together, and headers, action menus and card details more closely match the web app."],
  },
  {
    v: "2.4.77",
    d: "2026-12-21",
    en: ["Android preview 0.23.0 adds modification-date sorting, dedicated deck settings and inline warnings, QR sharing, text export and a simpler land calculator. Tap chart slices or legends to filter a deck, and hold Inspiration cards to add several at once. The server now refreshes card legality and rulings automatically."],
  },
  {
    v: "2.4.76",
    d: "2026-12-21",
    en: ["Android preview 0.22.1 keeps all six deck selection actions below the tabs on smaller screens."],
  },
  {
    v: "2.4.75",
    d: "2026-12-21",
    en: ["Android preview 0.22.0 adds Commander brackets, issue warnings, shaded color symbols and relative edit times to deck covers. Prices have a simpler label. The Stats tab now charts mana costs, production and card types. Add menus animate, filter icons match search controls, and Spoilers and proxies use the web icons."],
  },
  {
    v: "2.4.74",
    d: "2026-12-21",
    en: ["Android preview 0.21.0 adds in-app updates, deck colors and edit dates, and prices on deck, binder and folder covers. Unsorted cards now appear below folders. Swipe between Inspiration tabs and scroll past the search controls. The scanner stays awake with more space for the camera and a translucent scan result. Headers extend behind the status bar with larger menu and sort icons."],
  },
  {
    v: "2.4.73",
    d: "2026-12-21",
    en: ["Android preview 0.20.0 brings the web app’s Cinzel titles and translucent headers to Android. Deck and binder covers now fill their tiles with frosted captions. Collection cards have tighter spacing, and foil reflections respond smoothly to tilting your phone in both directions."],
  },
  {
    v: "2.4.72",
    d: "2026-12-21",
    en: ["Android preview 0.19.0 brings Deckhand’s guild colors, menus and full-screen filters to Android. Try the stacked deck view, foil highlights and mana symbols, or start a game with a rotating turn timer. The scanner, search, Inspiration, trade, draft, Judge and land calculator screens have new layouts."],
  },
  {
    v: "2.4.71",
    d: "2026-12-21",
    en: ["Android preview 0.18.0 adds swipeable deck tabs, an interactive mana curve and a floating menu for adding or editing cards. Swipe between card previews, scroll up for rules or pull down to close."],
  },
  {
    v: "2.4.70",
    d: "2026-12-21",
    en: ["The Android preview 0.17.0 source download now includes the Deckhand logo needed to build the app. No reinstall is needed."],
  },
  {
    v: "2.4.69",
    d: "2026-12-21",
    en: ["Android preview 0.17.0 brings artwork tiles, searchable deck and binder groups, a gold add menu and five web-style tabs. Open the logo for account, backups and tools. Use the camera in My Decks or Search to scan cards."],
  },
  {
    v: "2.4.68",
    d: "2026-12-21",
    en: ["Android preview 0.16.0 lets you choose which deck gets a card from Wants. You can also reuse the destination and foil or proxy options for the rest of a scan session."],
  },
  {
    v: "2.4.67",
    d: "2026-12-21",
    en: ["Android preview 0.15.0 compares camera captures with matched printings, shows owned quantities and warns before leaving scan history. Decks now check companion requirements and let you preview and add missing basics from the land calculator."],
  },
  {
    v: "2.4.66",
    d: "2026-12-21",
    en: ["Android preview 0.14.0 adds deck descriptions and win/loss logs, account saves for Life Tracker, opt-in reminders for spoilers and Wants, and Android update checks under Decks → Tools."],
  },
  {
    v: "2.4.65",
    d: "2026-12-21",
    en: ["Android preview 0.13.0 adds deck favorites, virtual decks, house rules, companions, grouped and list views, bulk actions and printable text proxies. Save library backups, find your copies, check rulings and tags, view synced collection trends and edit trade history. Life Tracker now includes format presets, a turn timer, saved player names, counters and dungeons."],
  },
  {
    v: "2.4.64",
    d: "2026-12-21",
    en: ["Android preview 0.12.0 adds optional offline card matching, set exclusions, scan controls, printing corrections and selection in scan history. Decks → Tools now includes news, rules, ban lists and your startup page."],
  },
  {
    v: "2.4.63",
    d: "2026-12-21",
    en: ["Android preview 0.11.0 adds deck import, text exports, share links and QR codes, land calculations, draft timers and pairings. You can also register, request a password reset and edit your sharing name."],
  },
  {
    v: "2.4.62",
    d: "2026-12-21",
    en: ["Android preview 0.10.0 adds saved Life Tracker games, history with undo, commander damage, poison, monarch and initiative. Roll dice, flip a coin or ask the streaming AI Judge from Life."],
  },
  {
    v: "2.4.61",
    d: "2026-12-20",
    en: ["Android preview 0.9.0 adds random cards, upcoming set previews and EDHREC rankings under Search. Open Ideas in a commander deck to find cards you haven’t included yet."],
  },
  {
    v: "2.4.60",
    d: "2026-12-20",
    en: ["Android preview 0.8.0 adds advanced offline and Scryfall search, collection sorting and grouping, and account trades with shared drafts and history."],
  },
  {
    v: "2.4.59",
    d: "2026-12-20",
    en: ["Android preview 0.7.0 adds a printing picker and moves between binders. Signed-in players can manage Wants, replace proxies, filter by custom tags and see saved collection prices."],
  },
  {
    v: "2.4.58",
    d: "2026-12-20",
    en: ["Android preview 0.6.0 adds deck filters, commander candidates, mana curves, deck checks and a format picker. Search and scan show your current deck first."],
  },
  {
    v: "2.4.57",
    d: "2026-12-20",
    en: ["Android preview 0.5.0 adds Google sign-in, offline card name search and cached rules text. Choose Scryfall for advanced queries."],
  },
  {
    v: "2.4.56",
    d: "2026-12-20",
    en: ["Android preview 0.4.0 remembers your sign-in, caches account decks and binders, and queues edits offline. Review conflicting changes after reconnecting."],
  },
  {
    v: "2.4.55",
    d: "2026-12-20",
    en: ["Android preview 0.3.0 can sign in to your account, show web decks and binders, and save scans and search results to them. Local copies stay separate."],
  },
  {
    v: "2.4.54",
    d: "2026-12-20",
    en: ["Download the Android preview from Menu or desktop Settings. Save scans to local decks and binders, search cards, import a web backup and track life."],
  },
  {
    v: '2.4.53',
    d: '2026-12-20',
    en: [
      'A separate Android scanner preview is available for testing. Scans stay on your device until you share a list.',
    ],
  },
  {
    v: '2.4.52',
    d: '2026-12-20',
    en: [
      'Notifications now follow a fixed daily schedule at 13:00 Amsterdam time.',
      'Get background alerts for new, unseen spoilers and watched Wants on devices with push enabled.',
    ],
  },
  {
    v: '2.4.51',
    d: '2026-12-20',
    en: [
      'Manage app updates, spoiler alerts and Wants reminders together in Settings under Notifications.',
    ],
  },
  {
    v: '2.4.50',
    d: '2026-12-20',
    en: [
      'Deck matches are yellow again. The desktop highlighter icon is white in dark themes.',
      'Spoilers now uses a simple crystal ball outline.',
      'The desktop Land Calculator shows its suggestions and format default on a transparent background.',
    ],
  },
  {
    v: '2.4.49',
    d: '2026-12-20',
    en: [
      'My Decks shows all decks together, including decks previously saved in folders.',
      'On desktop, Draft tools opens full screen, the deck Land Calculator opens on the left, and Spoilers has a crystal ball icon.',
      'Desktop deck matches now have white highlights in dark themes.',
      'Turn off update notifications in Settings under Personalization. Version history stays available.',
    ],
  },
  {
    v: '2.4.48',
    d: '2026-12-19',
    en: [
      'Dimir is now black and blue, Selesnya white and green, Boros white and red, and Orzhov black and white.',
      'Azorius, Selesnya and Boros now use brighter white backgrounds with neutral gray shading.',
      'Improved contrast for deck warnings, desktop filters and the Start game button.',
    ],
  },
  {
    v: '2.4.47',
    d: '2026-12-19',
    en: [
      'Shared decks now use the same card borders as your decks. Hover over a list entry on desktop to preview it, or select a card to open its details.',
    ],
  },
  {
    v: '2.4.46',
    d: '2026-12-19',
    en: [
      'Shared decks on desktop now use the same banner as your decks. New links include the selected cover card and Commander bracket.',
      'Switch between stacks, tiles and list in the header. Search beside Deck List or press Ctrl+F. Collapse the list to jump to stats.',
    ],
  },
  {
    v: '2.4.45',
    d: '2026-12-19',
    en: [
      'On desktop, open a deck to find its Land Calculator and Inspiration in the new Deck section above Tools. The general calculator is still under Tools.',
      'With a commander selected, Similar Decks opens the Decks tab for that commander or partner pair.',
    ],
  },
  {
    v: '2.4.44',
    d: '2026-12-19',
    en: [
      'Deck history groups repeated changes to the same card each day. Edit the reason or use Undo for the whole group.',
      'Moving a companion into the main deck and setting it back on the same day no longer clutters history.',
      'Quick search now has a vertical options menu inside the field. Clear filters with the X to the left of the scanner.',
    ],
  },
  {
    v: '2.4.43',
    d: '2026-12-19',
    en: [
      'Expand a day in Deck history to see the time of each change. Tap the text to save or edit a reason and the thumbnail to preview the card.',
      'Deck history shows the starting commander or the deck name and format when you started without one.',
      'Filter by Proxy under Finish in deck filters. Proxy cards no longer show or offer foil finishes.',
      'Removed the extra strip below the tabs on shared decks on mobile.',
    ],
  },
  {
    v: '2.4.42',
    d: '2026-12-19',
    en: [
      'Desktop Search keeps the random card centered when advanced filters open over the page.',
      'Collection Value has faint grid lines and fewer captions. Pinch or scroll to zoom back out.',
      'Deck history groups changes by date. Expand a day to see when the deck was created and undo individual edits. Changes that cancel out on the same day stay hidden.',
    ],
  },
  {
    v: '2.4.41',
    d: '2026-12-19',
    en: [
      'Pinch the Collection Value chart on mobile or scroll over it on desktop to zoom. Drag to move through dates and tap Reset to see the full history.',
      'Desktop Search opens with advanced filters beside the random card. The card stays visible when you reopen the panel.',
      'Advanced filter dropdowns now open and update in place without flashing the page.',
    ],
  },
  {
    v: '2.4.40',
    d: '2026-12-19',
    en: [
      'Commander bracket estimates use the updated Game Changers and fast mana limits, plus checks for multiple extra turns and mass land denial. Tap the bracket to see which cards count. Combos are excluded.',
      'Zoom in on Collection Value and move through earlier dates using the slider. Foil cards now shine in card details.',
      'On desktop, collapse Stats below the deck list. Deck scrolling no longer stretches at the edges.',
      'Deck history shows the date and local time. The land calculator now defaults to 0.25 lands per ramp card and keeps your saved adjustments.',
    ],
  },
  {
    v: '2.4.39',
    d: '2026-12-19',
    en: [
      'On desktop, open Inspiration beside quick add and use the back arrow to return to the deck.',
      'The highlighter next to the three dots marks matching cards and shows a count. Turn off highlighting in the panel to hide nonmatching cards.',
      'Commander bracket labels now change from green through lime, yellow and orange to red.',
      'New Deck shows Commander and Partner suggestions as you type, using the local card library first.',
    ],
  },
  {
    v: '2.4.38',
    d: '2026-12-19',
    en: [
      'Deck Actions and Advanced Filters now match the transparency of the left sidebar panels on desktop.',
      'DECK and INSPIRATION now appear just before Sort and use the same font as the Inspiration tabs.',
    ],
  },
  {
    v: '2.4.37',
    d: '2026-12-19',
    en: [
      'The desktop deck header now shows DECK and INSPIRATION in bold capitals directly after the sort button.',
    ],
  },
  {
    v: '2.4.36',
    d: '2026-12-19',
    en: [
      'Edit the desktop deck description in place, click the format to change it, and switch between Deck and Inspiration in the header. Collapse Deck List to jump to Stats.',
      'Quick add replaces in-deck text search on phones and desktop. Choose a board, filter by legality or collection, or open Advanced search. Empty boards and extra counters are hidden.',
      'Stats deals a random opening hand. Five-color mana sources count only toward colors needed in the deck’s costs.',
      'Desktop scanning uses the sidebar. Scan deck shows the deck name in the header.',
    ],
  },
  {
    v: '2.4.35',
    d: '2026-12-18',
    en: [
      'Desktop deck artwork spans the workspace and fades under the header with a soft blur.',
      'Illegal cards have a red outline and tint. Puzzle pieces identify proxies and mark virtual deck boxes.',
      'Set a companion from Search or the card’s three-dot menu in your deck. Deck search now has a back button in place of Close and hides Spoilers.',
      'The mobile trade summary shares the transparent header without a gap.',
    ],
  },
  {
    v: '2.4.34',
    d: '2026-12-18',
    en: [
      'Desktop decks now show artwork, a description and deck details above the cards. Choose your own artwork or use the commander or most expensive card.',
      'Search by name or scan a card to add it directly from the desktop deck page. Inspiration is in the header.',
      'Closing a deck dialog returns you to Deck Actions. Deck settings opens in a dialog, and Copy and Download sit together in Export.',
      'Deck Log and Hand Tester are temporarily hidden. Versions has been removed from Deck Actions.',
    ],
  },
  {
    v: '2.4.33',
    d: '2026-12-18',
    en: [
      'Use the gold + below a card in Search and Inspiration to add it to a deck, add a proxy, choose a collection binder or save it to Wants.',
    ],
  },
  {
    v: '2.4.32',
    d: '2026-12-17',
    en: [
      'Top Commanders and Trending Cards keep their rounded shape on hover.',
      'Turn on Spoiler notifications in Settings to hear about newly revealed cards you haven’t seen. Deckhand checks while open and when you return.',
    ],
  },
  {
    v: '2.4.31',
    d: '2026-12-17',
    en: [
      'Deck options now group related actions and give Rename and Change format their own dialogs.',
      'Deck color symbols sit on the artwork above the price and last update time.',
      'Name a duplicate before saving it, and browse folders in the redesigned Move to dialog.',
    ],
  },
  {
    v: '2.4.30',
    d: '2026-12-17',
    en: ['My Decks shows how long ago each deck was updated beside its price.'],
  },
  {
    v: '2.4.29',
    d: '2026-12-17',
    en: [
      'The Search selection menu now has just one maybeboard action, Add to maybeboard.',
      'Hold or right-click a deck to highlight its border while the options menu is open.',
    ],
  },
  {
    v: '2.4.28',
    d: '2026-12-17',
    en: [
      'Search shows the deck you are adding for under the title. Tap + beside a card name to add it to that deck, use a proxy or add it to your collection.',
      'Choose proxies directly from the selection menu when adding multiple search results.',
    ],
  },
  {
    v: '2.4.27',
    d: '2026-12-17',
    en: [
      'Version & changelog includes the missing releases. Update notices show the changes for each version.',
      'Scanning another copy into a binder keeps older deck copies out of Unsorted when the deck uses a different printing.',
    ],
  },
  {
    v: '2.4.26',
    d: '2026-12-17',
    en: [
      'Choose a printing visually in scanner review, including sets excluded from automatic recognition. Collection printing changes refresh immediately.',
      'Bug reports and feedback require a title and go to Deckhand support.',
    ],
  },
  {
    v: '2.4.25',
    d: '2026-12-17',
    en: [
      'Price movers compare the printings you own. Card details include Cardmarket price guide averages.',
    ],
  },
  {
    v: '2.4.24',
    d: '2026-12-17',
    en: ['Backups are compressed .bak files. Older JSON backups still work.'],
  },
  {
    v: '2.4.23',
    d: '2026-12-17',
    en: [
      'Google sign-in is easier to find. Signed-in players can report bugs and send feedback from Settings.',
    ],
  },
  {
    v: '2.4.22',
    d: '2026-12-17',
    en: ['Large account records use less storage. Failed backup restores roll back changes.'],
  },
  {
    v: '2.4.21',
    d: '2026-12-17',
    en: ['Sign in with Google or link Google to an existing Deckhand account.'],
  },
  {
    v: '2.4.20',
    d: '2026-12-17',
    en: [
      'Cast-ability results scroll in place. Advanced filter dropdowns float above other controls and support inline search.',
    ],
  },
  {
    v: '2.4.19',
    d: '2026-12-17',
    en: [
      'Shared decks now include statistics. Scroll through deck history and unique tokens, and sort your collection by date added.',
    ],
  },
  {
    v: '2.4.18',
    d: '2026-12-16',
    en: [
      'The desktop size slider resizes commander deck tiles. Shared deck search is easier to read on mobile.',
    ],
  },
  {
    v: '2.4.17',
    d: '2026-12-16',
    en: [
      'Open EDHREC Similar from card details and browse commander decks with artwork from their cards.',
    ],
  },
  {
    v: '2.4.16',
    d: '2026-12-16',
    en: [
      'Deck statistics now include color and type mana curves, mana production, card types, subtypes, history and tokens.',
    ],
  },
  {
    v: '2.4.15',
    d: '2026-12-16',
    en: [
      'Manage Wants alerts from card corners and clear all alerts in Settings. Add wanted cards to all listed decks at once.',
    ],
  },
  {
    v: '2.4.14',
    d: '2026-12-16',
    en: [
      'Schedule Wants reminders, choose a destination for multiple wanted cards and filter rarity by symbol.',
    ],
  },
  {
    v: '2.4.13',
    d: '2026-12-16',
    en: [
      'Select cards in Trending, Top Commanders and Similar. Open Played With or As commander from a single selection.',
    ],
  },
  {
    v: '2.4.12',
    d: '2026-12-16',
    en: [
      'Right-click an Inspiration card on desktop to explore recommendations or add it to a deck or collection.',
    ],
  },
  {
    v: '2.4.11',
    d: '2026-12-16',
    en: [
      'Commander decks show their bracket in My Decks. Inspiration dropdowns support inline search and Collection Value opens on the right.',
    ],
  },
  {
    v: '2.4.10',
    d: '2026-12-16',
    en: [
      'Selected cards have a darkened image and highlighted border. Mobile filters share the same navigation and actions.',
    ],
  },
  {
    v: '2.4.9',
    d: '2026-12-16',
    en: [
      'Shared decks wait for card images to load. Commander recommendations use consistent card sizes and an overlay for details.',
    ],
  },
  {
    v: '2.4.8',
    d: '2026-12-15',
    en: [
      'Open EDHREC decks in Deckhand and import them as proxies. Desktop Inspiration filters open on the right.',
    ],
  },
  {
    v: '2.4.7',
    d: '2026-12-15',
    en: [
      'Drag from a selected card to deselect a range. Deck warnings now wait for card data at startup.',
    ],
  },
  {
    v: '2.4.6',
    d: '2026-12-15',
    en: [
      'Commander and Played With recommendations now have tabs, advanced filters and collapsible categories.',
      'Hold and drag across cards to select them.',
    ],
  },
  {
    v: '2.4.5',
    d: '2026-12-15',
    en: [
      'Card grids fit more cards, dialogs have close buttons and Spoilers uses the desktop Decks sorting controls.',
    ],
  },
  {
    v: '2.4.4',
    d: '2026-12-15',
    en: [
      'Search and Inspiration show full cards without extra buttons or prices. Trending Cards now supports single-color filters.',
    ],
  },
  {
    v: '2.4.3',
    d: '2026-12-15',
    en: [
      'Explore cards and commanders from Inspiration, filter Trending Cards and sort Spoilers on desktop.',
      'Decks now explain estimated brackets. Collection sections collapse and printed proxies have smaller margins.',
    ],
  },
  {
    v: '2.4.2',
    d: '2026-12-14',
    en: [
      'Deck Inspiration now has header filters, desktop sorting, grouping and adjustable card sizes.',
      'Hold a recommendation to add multiple cards to your deck, maybeboard or sideboard.',
    ],
  },
  {
    v: '2.4.1',
    d: '2026-12-14',
    en: [
      'Desktop side panel titles and descriptions now sit directly on the glass background, including Life Tracker setup.',
    ],
  },
  {
    v: '2.4.0',
    d: '2026-12-14',
    en: [
      'Inspiration filters are in the top-right corner. Dropdowns open over the page and keep the sections in place.',
      'The deck name editor now uses the desktop glass effect.',
    ],
  },
  {
    v: '2.3.77',
    d: '2026-12-14',
    en: [
      'Inspiration has text-only filters, mana symbols and one scrolling list. Filter Trending Cards by color and explore deck recommendations without cards you already run.',
      'Deck Actions → Print proxies downloads an A4 PDF of your proxy cards.',
      'Land Calculator adjusts for discounted spells and cost-ignoring commanders, and warns about color imbalances of four or more basics.',
      'Trade history opens in a desktop dialog. Land Calculator fills the screen on mobile.',
    ],
  },
  {
    v: '2.3.76',
    d: '2026-12-14',
    en: [
      'Inspiration now loads more Top Commanders and Trending Cards as you scroll. Switch lists with the mobile tabs or desktop header buttons.',
      'Find Suggest basic lands under Deck Actions → Deck building.',
    ],
  },
  {
    v: '2.3.75',
    d: '2026-12-14',
    en: [
      'Oracle text and mana costs now show card symbols, including tap, hybrid mana, and Phyrexian mana.',
    ],
  },
  {
    v: '2.3.74',
    d: '2026-12-14',
    en: [
      'Desktop side panel headers now share the transparent background of the panel.',
    ],
  },
  {
    v: '2.3.73',
    d: '2026-12-14',
    en: [
      'On desktop, Land Calculator opens in the left panel so you can keep your current page in view.',
    ],
  },
  {
    v: '2.3.72',
    d: '2026-12-14',
    en: [
      'Fixed a thin gap between the desktop header and side panels.',
    ],
  },
  {
    v: '2.3.71',
    d: '2026-12-14',
    en: [
      'Deck Actions shows three vertical dots on every screen. A yellow land warning or red deck issue replaces the dots when needed.',
    ],
  },
  {
    v: '2.3.70',
    d: '2026-12-14',
    en: [
      'Open tools on the left and card details or filters on the right at the same time. Translucent desktop panels keep the page at full width and the + button within reach.',
    ],
  },
  {
    v: '2.3.69',
    d: '2026-12-14',
    en: [
      'Hold a Life Tracker name to rename a player or reuse a saved name. Manage custom tags from the tag editor.',
      'Look for the warning beside Suggest basic lands and open Deck Actions for the recommended change.',
    ],
  },
  {
    v: '2.3.68',
    d: '2026-12-14',
    en: [
    'New Game opens directly into setup with wider controls. Duel Commander and 60 cards automatically use two seats.',
    ],
  },
  {
    v: '2.3.67',
    d: '2026-12-14',
    en: [
    'Land suggestions keep a basic for each pip color, highlight changes and flag differences of four or more lands. Ramp now defaults to 0.35.',
    ],
  },
  {
    v: '2.3.66',
    d: '2026-12-14',
    en: [
    'Commander formats now start at 40 lands. Each mana curve recommendation increases by three lands.',
    ],
  },
  {
    v: '2.3.65',
    d: '2026-12-14',
    en: [
    'Each ramp card with mana value 3 or less now reduces the land recommendation by 0.25 by default.',
    ],
  },
  {
    v: '2.3.64',
    d: '2026-12-14',
    en: [
    'Land strategy turns off ramp reduction. The Lands category and calculator now count the same playable spell/land MDFCs.',
    ],
  },
  {
    v: '2.3.63',
    d: '2026-12-14',
    en: [
    'See your current land count above the suggested split and optionally count spell/land MDFCs as half a land each.',
    ],
  },
  {
    v: '2.3.62',
    d: '2026-12-14',
    en: [
    'The Land Calculator shows the format default, each adjustment and the calculation behind the final total.',
    ],
  },
  {
    v: '2.3.61',
    d: '2026-12-14',
    en: [
    'Land recommendations appear above the adjustments. Only commanders and partners trigger automatic land strategy detection.',
    ],
  },
  {
    v: '2.3.60',
    d: '2026-12-14',
    en: [
    'Expand each land adjustment independently. Review land strategy matches across your deck or set your own offset.',
    ],
  },
  {
    v: '2.3.59',
    d: '2026-12-14',
    en: [
    'Group deck cards by User Tags to see only your own labels.',
    ],
  },
  {
    v: '2.3.58',
    d: '2026-12-14',
    en: [
    'Card details show the tag count. Tune ramp, mana curve and commander land strategies in each deck’s Land Calculator.',
    ],
  },
  {
    v: '2.3.57',
    d: '2026-12-14',
    en: [
    'Card tags now separate read-only Scryfall tags from your own. Create or reuse custom tags in one field.',
    ],
  },
  {
    v: '2.3.56',
    d: '2026-12-14',
    en: [
      'The deck Land Calculator lists Ramp cards and counts each copy as half a land.',
    ],
  },
  {
    v: '2.3.55',
    d: '2026-12-13',
    en: [
    'Use Land Calculator in the menu or choose Suggest basic lands in your deck for a breakdown by color.',
    'Desktop lists pack shorter categories together. Commanders, partners and companions fit in one vertical column.',
    ],
  },
  {
    v: '2.3.54',
    d: '2026-12-13',
    en: [
      'Search Spoilers by card name directly in the header and open advanced filters from the search bar.',
    ],
  },
  {
    v: '2.3.53',
    d: '2026-12-13',
    en: [
      'Drag the card size slider beside the desktop sort controls. Deckhand remembers the size on this device.',
    ],
  },
  {
    v: '2.3.52',
    d: '2026-12-13',
    en: [
    'Binder and folder searches stay attached to the translucent title bar as you scroll.',
    'Foil cards catch the light at different angles as you tilt your phone or move the pointer.',
    ],
  },
  {
    v: '2.3.51',
    d: '2026-12-13',
    en: [
    'Search and Inspiration now share a translucent header with their search fields. Foil tilt settings check for motion readings and explain how to restore access.',
    ],
  },
  {
    v: '2.3.50',
    d: '2026-12-13',
    en: [
      'Tilt your phone to move the glare on foil cards. You can control motion access in Collection settings.',
    ],
  },
  {
    v: '2.3.49',
    d: '2026-12-13',
    en: [
      'Deck, folder and binder artwork now stays aligned with its tile when scrolling past the edge of a page.',
    ],
  },
  {
    v: '2.3.48',
    d: '2026-12-13',
    en: [
      'On mobile, deck search scrolls with the cards while the tabs stay flush against the title bar.',
    ],
  },
  {
    v: '2.3.47',
    d: '2026-12-13',
    en: [
      'Mobile deck tabs and search now share the translucent header. Tap the Commander bracket in the deck summary to override the estimate. Collection cards no longer show an Illegal badge.',
    ],
  },
  {
    v: '2.3.46',
    d: '2026-12-13',
    en: [
      'Foil cards have a rainbow sheen that follows the pointer. Collection cards no longer show a Banned badge.',
    ],
  },
  {
    v: '2.3.45',
    d: '2026-12-13',
    en: [
      'Group decks by color or Commander bracket on desktop. Set a bracket in Edit deck or use the Game Changer estimate. Deck colors now sit beside the title.',
    ],
  },
  {
    v: '2.3.44',
    d: '2026-12-13',
    en: [
      'Desktop search, collection and deck headers now show the sort order and let you change grouping beside the search field.',
    ],
  },
  {
    v: '2.3.43',
    d: '2026-12-13',
    en: [
      'Full-screen pages now scroll behind a translucent, blurred title bar on phones and desktops.',
    ],
  },
  {
    v: '2.3.42',
    d: '2026-12-12',
    en: [
      'Desktop decks now have separate sort, grouping and view controls beside search. The deck format appears alongside size and value.',
      'Scroll below the cards for Stats or open Deck Actions for Inspiration. Desktop page titles now stay on the current page when clicked.',
    ],
  },
  {
    v: '2.3.41',
    d: '2026-12-12',
    en: [
      'Desktop Trade and Spoilers shortcuts now live in the sidebar. Decklist and Stats have matching top spacing.',
      'Switch between card details and advanced filters without losing your filter edits.',
    ],
  },
  {
    v: '2.3.40',
    d: '2026-12-12',
    en: [
      'Jump to sits above News on desktop. Press Ctrl+F to search the current page or Ctrl+K to jump anywhere.',
      'Life setup and Draft tools open beside the sidebar. Spoilers joins the main pages.',
      'Format rules and ban lists have a new desktop layout, including a Premodern ban list.',
    ],
  },
  {
    v: '2.3.39',
    d: '2026-12-12',
    en: [
      'On desktop, the Deckhand logo opens Home. Find installation and backup reminders in Settings.',
      'Trade, Collection Value, Judge and rules open beside the sidebar. Filters and deck and binder controls stay on the right.',
      'Desktop card details keep the name and options in view while you scroll through the printing, prices and rules.',
    ],
  },
  {
    v: '2.3.38',
    d: '2026-12-12',
    en: [
      'Desktop scrolling keeps the sidebar still and moves news cards together at the top and bottom of the feed.',
      'Desktop navigation now lives in a sidebar. Use Ctrl+K or ⌘K to jump to a page, deck or binder.',
      'Home shows recently edited decks. Card grids and deck summaries adapt to the space beside open panels.',
    ],
  },
  {
    v: '2.3.36',
    d: '2026-12-11',
    en: [
      'Desktop card details use the mobile card carousel and compact overview in the right-side panel.',
    ],
  },
  {
    v: '2.3.35',
    d: '2026-12-11',
    en: [
      'Decks that allow cards outside their format no longer warn about those cards.',
      'Inspiration focuses on Commander, with filters for time period, color identity, and deck themes.',
    ],
  },
  {
    v: '2.3.34',
    d: '2026-12-11',
    en: [
      'Deck Actions has settings for each deck’s house rules and Commander sideboard.',
      'Allow cards outside a deck’s format, including Far Out, and keep official legality visible in deck warnings.',
    ],
  },
  {
    v: '2.3.33',
    d: '2026-12-11',
    en: ['Removed the crossed-swords badge from Life Tracker player panels.'],
  },
  {
    v: '2.3.32',
    d: '2026-12-10',
    en: [
      'Open Life Tracker and Deck Building settings from their title bars.',
      'Constructed decks have separate sideboards and maybeboards. Deck Building settings can enable Commander sideboards or allow banned cards as a house rule.',
      'Inspiration filters use the app theme, with format, time, colors, and deck themes grouped together.',
    ],
  },
  {
    v: '2.3.31',
    d: '2026-12-10',
    en: [
      'Comprehensive Rules starts with a short guide to browsing and searching.',
      'Scan is now the closest option to the add button in Decks and Collection.',
      'Clear trade history from Collection settings.',
    ],
  },
  {
    v: '2.3.30',
    d: '2026-12-10',
    en: [
      'Scrolling down refreshes the random card in narrow browser windows, with the current card visible until the next is ready.',
      'Personalization color options use the current theme’s surfaces. Find Clear Life Tracker History in the Life Tracker settings.',
    ],
  },
  {
    v: '2.3.29',
    d: '2026-12-10',
    en: [
      'The Life Tracker timer uses fixed diagonal angles in the four-corner layout.',
      'Scroll down in desktop Search to refresh the visible random card.',
      'Settings now group startup and color choices under Personalization, and dice and timer choices under Life Tracker.',
    ],
  },
  {
    v: '2.3.28',
    d: '2026-12-10',
    en: [
      'The turn timer points toward the active player, including seats across a diagonal.',
      'Player options fade in, and player panels follow the chosen table layout automatically.',
    ],
  },
  {
    v: '2.3.27',
    d: '2026-12-10',
    en: [
      'Open Life Tracker Settings from the bottom of the Life page. New Game starts with format and table layout.',
      'The turn timer rotates to face the active seat.',
    ],
  },
  {
    v: '2.3.26',
    d: '2026-12-10',
    en: [
      'Enable the Life Tracker turn timer to highlight the active player and hold the center button to pass the turn.',
      'Tap the center button again with its menu open to save and leave the table.',
    ],
  },
  {
    v: '2.3.25',
    d: '2026-12-10',
    en: [
      'Collection tiles refresh saved artwork when Deckhand finds a sharper image for the same printing.',
      'Life Tracker is available from the Life tab.',
    ],
  },
  {
    v: '2.3.24',
    d: '2026-12-10',
    en: ['Life Tracker menu actions fan out as angled buttons around the center logo.'],
  },
  {
    v: '2.3.23',
    d: '2026-12-10',
    en: [
      'Life Tracker history shows compact changes with tap-to-open details and omits dice results.',
      'Life Tracker has rounded rectangular actions, dice-shaped icons, and cleaner settings switches.',
    ],
  },
  {
    v: '2.3.22',
    d: '2026-12-10',
    en: [
      'The five Life Tracker actions use rounded-square buttons around the center logo.',
      'Ask AI Judge opens full screen from the Life Tracker.',
    ],
  },
  {
    v: '2.3.21',
    d: '2026-12-10',
    en: [
      'Open five Life Tracker actions from the center logo, or hold it to leave the game.',
      'Review life changes, commander damage, poison, and table roles in a full-screen game timeline.',
    ],
  },
  {
    v: '2.3.20',
    d: '2026-12-09',
    en: [
      'Acquire wanted copies directly for the decks that need them, from a card or a selection.',
    ],
  },
  {
    v: '2.3.19',
    d: '2026-12-09',
    en: ['Open Trade from any Collection folder and add cards directly from Wants or Collection.'],
  },
  {
    v: '2.3.18',
    d: '2026-12-06',
    en: ['Account & Sync offers Download and Restore for backups.'],
  },
  {
    v: '2.3.17',
    d: '2026-12-06',
    en: [
      'Tap In collection for counts by printing and links to the decks and binders holding your copies.',
      'Clear Life Tracker event history from Settings.',
    ],
  },
  {
    v: '2.3.16',
    d: '2026-12-06',
    en: [
      'Download, share, or restore backups directly from Account & Sync.',
      'Username changes save when Account & Sync closes.',
      'Removed the Deleted Decks recovery list.',
    ],
  },
  {
    v: '2.3.15',
    d: '2026-12-06',
    en: ['Removed the retired deck advisor and cleaned up unused deck and card screens.'],
  },
  {
    v: '2.3.14',
    d: '2026-12-06',
    en: [
      'Roll a 3D die or toss a coin over the Life Tracker table.',
      'Choose Obsidian, Ivory, or Ember in Dice theme settings.',
    ],
  },
  {
    v: '2.3.13',
    d: '2026-12-06',
    en: [
      'Quick scroll reversals no longer interrupt the stretch animation at page edges.',
      'Inspiration loads EDHREC rankings directly.',
    ],
  },
  {
    v: '2.3.12',
    d: '2026-12-06',
    en: [
      'Collection remembers the sort order in each binder and folder.',
      'Hold a saved trade to select it for removal, or tap the pencil next to the trader name to rename it.',
    ],
  },
  {
    v: '2.3.11',
    d: '2026-12-06',
    en: ['Inspiration, Similar Cards, and Search use the same thin card borders as Collection.'],
  },
  {
    v: '2.3.10',
    d: '2026-12-06',
    en: [
      'Card details show In binders beneath Make as proxy',
      'Card artwork no longer carries an ownership checkmark',
      'New-set icons are in Spoilers’ advanced filters',
    ],
  },
  {
    v: '2.3.9',
    d: '2026-12-06',
    en: ['Deck totals are display-only. Deck Prices and Budget Alternatives are removed.'],
  },
  {
    v: '2.3.8',
    d: '2026-12-06',
    en: [
      'Decks show saved price totals while fresh prices load in the background',
      'The card details border highlight fades into the sides',
      'Pulling to refresh the random card keeps the search keyboard closed',
      'Hold a saved trade to rename the trader or delete the entry',
    ],
  },
  {
    v: '2.3.7',
    d: '2026-11-27',
    en: [
      'Deck category frames stretch with their headings and cards at the scroll edge',
      'Collection cards use the same border color as deck cards',
    ],
  },
  {
    v: '2.3.6',
    d: '2026-11-27',
    en: [
      'Cards and category headings keep their spacing when the page stretches at a scroll edge',
      'Collection cards have thinner borders',
    ],
  },
  {
    v: '2.3.5',
    d: '2026-11-27',
    en: ['Scroll edges respond to continued touch and wheel input while the viewport stays fixed'],
  },
  {
    v: '2.3.4',
    d: '2026-11-27',
    en: [
      'Large collections render only the rows near the screen for smoother scrolling',
      'Import opens with less rendering work, and card details navigate large collections faster',
    ],
  },
  {
    v: '2.3.3',
    d: '2026-11-27',
    en: [
      'Scroll edges stay stretched while you keep scrolling, then ease back when you release',
      'Shared decks can be sorted and downloaded as printable proxy PDFs',
      'Deck filters now include proxies, collection ownership, and foil finish',
      'Deck Actions matches the main menu’s side margins',
    ],
  },
  {
    v: '2.3.2',
    d: '2026-11-27',
    en: ['Pages stretch slightly and spring back at the top and bottom of scrolling'],
  },
  {
    v: '2.3.1',
    d: '2026-11-27',
    en: [
      'Shared decklists use the deck editor’s Cards and Commander sections, categories, and display picker',
      'The shared deck title shows its format and username, with save and collection actions in a floating menu',
    ],
  },
  {
    v: '2.3.0',
    d: '2026-11-27',
    en: [
      'Share decks using a QR code or short link, without a name prompt',
      'An optional account username appears on new shared decks',
    ],
  },
  {
    v: '2.2.32',
    d: '2026-11-27',
    en: [
      'Deck export uses a dropdown for Moxfield and plain text',
      'Desktop scroll feedback stays at the top edge instead of flashing across page content',
    ],
  },
  {
    v: '2.2.31',
    d: '2026-11-27',
    en: ['Deck and collection import and export dialogs dim the page behind them'],
  },
  {
    v: '2.2.30',
    d: '2026-11-27',
    en: ['Dialogs can reopen immediately while their previous copy fades out'],
  },
  {
    v: '2.2.29',
    d: '2026-11-27',
    en: [
      'Aligned Set as commander with the other card options',
      'Card details slide up on opening, and dialogs fade in and out',
    ],
  },
  {
    v: '2.2.28',
    d: '2026-11-27',
    en: ['Set as commander is in Card options, and collection counts sit next to their labels'],
  },
  {
    v: '2.2.27',
    d: '2026-11-27',
    en: [
      'Card details keep the artwork steady when swiping between cards with different summary heights',
    ],
  },
  {
    v: '2.2.26',
    d: '2026-11-26',
    en: [
      'Card details fit the artwork and controls above the navigation bar in narrow desktop windows',
      'Cards grow smoothly as they move into focus and shrink as they slide to the side',
    ],
  },
  {
    v: '2.2.25',
    d: '2026-11-26',
    en: [
      'The center card is larger, and Make as proxy sits beside the collection count',
      'The decklist uses consistent spacing, and the deck search bar appears only on Decklist',
      'Deck Log and Deck Description open in separate dialogs. Playtest is hidden',
    ],
  },
  {
    v: '2.2.24',
    d: '2026-11-26',
    en: [
      'The mobile card overlay now opens from Search, Collection, Spoilers, Inspiration, and other card views',
      'Swipe through cards from the current page, with contextual actions for collection copies, Wants, and decks',
    ],
  },
  {
    v: '2.2.23',
    d: '2026-11-26',
    en: [
      'Mobile deck card details have larger art and a lighter backdrop. Tap above the card to close',
      'The next card preview enters while you swipe, and the rules flow directly below the card summary',
      'Card options include Share and Similar cards. Salt sits next to Trend, and collection counts show spare copies under Not in decks',
    ],
  },
  {
    v: '2.2.22',
    d: '2026-11-26',
    en: [
      'Mobile deck cards open over the decklist with neighboring cards visible at the sides',
      'Swipe sideways to browse cards, up for rules and rulings, or down from the top to close',
      'Deck card quantities, collection counts, price and tags sit together, with printing, proxy and board changes in Card options',
    ],
  },
  {
    v: '2.2.21',
    d: '2026-11-26',
    en: [
      'Deck Actions uses a warning icon when the deck needs attention',
      'Remove commanders and partners with the In deck minus button. Command-zone cards use tile sizing in every deck view',
      'Hover over a card in the desktop List view to see its image',
      'Deck Stats opens without a search bar, and the deck search bar sits closer to the tabs',
    ],
  },
  {
    v: '2.2.20',
    d: '2026-11-26',
    en: [
      'Commanders can be selected and removed through the reordered deck selection menu',
      'Partner and companion options are in the deck’s main add menu',
      'Command-zone cards match the regular card size in Tiles view, and the deck warning sits closer to the actions icon',
    ],
  },
  {
    v: '2.2.19',
    d: '2026-11-26',
    en: [
      'Deck colors sit at the bottom right of deck tiles',
      'The Deck Actions button shows a warning badge and opens the details below the deck name',
      'Commanders, partners and companions appear side by side in the deck editor',
    ],
  },
  {
    v: '2.2.18',
    d: '2026-11-26',
    en: [
      'Deck tiles show rules warnings and gold favorite borders, with editing and favorites in the hold menu',
      'Hold a decklist category to select its cards, then use the selection menu to make proxies',
      'Open decks show their format and card count under the title, with a dedicated Commander category',
    ],
  },
  {
    v: '2.2.17',
    d: '2026-11-25',
    en: [
      'Move to… rows expand for rule warnings, and you can confirm a move that breaks deck rules',
    ],
  },
  {
    v: '2.2.16',
    d: '2026-11-25',
    en: [
      'The floating add button shows how many deck cards are selected and opens their actions',
      'Account & Sync uses the settings close button style, and collection import drops external scanner links',
      'Move to… disables deck destinations that cannot legally accept the selected copies',
    ],
  },
  {
    v: '2.2.15',
    d: '2026-11-25',
    en: [
      'Shared decks offer Tiles, Stacks and Text views, with a close button for card previews',
      'Create virtual decks that use proxies for every card, or change an existing deck in Deck Actions',
    ],
  },
  {
    v: '2.2.14',
    d: '2026-11-25',
    en: [
      'Draft lets you remove names from the Played before list',
      'Account & Sync moves to Settings and linked accounts stop seeing the backup reminder',
      'Shared decks can be added to your collection, with proxies selected by default',
    ],
  },
  {
    v: '2.2.13',
    d: '2026-11-25',
    en: ['Shared decks load artwork for split and double-faced cards by looking up the front face'],
  },
  {
    v: '2.2.12',
    d: '2026-11-25',
    en: [
      'Save a copy in shared Deck Info downloads the default plain-text decklist immediately',
      'Shared decks show aligned card art with compact spacing and retry missing images',
    ],
  },
  {
    v: '2.2.11',
    d: '2026-11-25',
    en: [
      'The main menu uses the same Deckhand logo header as News',
      'On desktop, Menu and Settings open on the left, and Ask AI Judge, Format Rules and Ban Lists open on the right',
    ],
  },
  {
    v: '2.2.10',
    d: '2026-11-25',
    en: [
      'Shared deck links open a read-only decklist with card previews, search and an option to save a copy',
      'The floating button in Wants shows the selected card count and opens bulk actions',
    ],
  },
  {
    v: '2.2.9',
    d: '2026-11-25',
    en: [
      'Hover over a commander, partner or companion to bring that card to the front on desktop',
      'Settings categories open in scrollable dialogs',
    ],
  },
  {
    v: '2.2.8',
    d: '2026-11-25',
    en: [
      'Full deck history shows card thumbnails that open a larger preview',
      'Companions are shown below commanders and partners in Deck Info',
      'Desktop deck stacks cap cards at 240 pixels wide, including in decks with only a few categories',
    ],
  },
  {
    v: '2.2.7',
    d: '2026-11-25',
    en: [
      'Recent Changes in deck Stats show card thumbnails that open a larger preview',
      'Desktop deck Stats arrange panels in balanced columns, and the Cards box shows a count breakdown beside the deck overview',
    ],
  },
  {
    v: '2.2.6',
    d: '2026-11-25',
    en: [
      'Move to… identifies the current location, disables it as a destination and confirms before removing a copy from its source deck',
      'Move owned copies between decks and binders without adding inventory, and follow deck names in Playing card details directly to the card',
    ],
  },
  {
    v: '2.2.5',
    d: '2026-11-25',
    en: [
      'Desktop card details and Change printing align their Back buttons with the other panels',
      'Desktop Decks and Collection keep the top scroll feedback within the page gutter',
      'Life tracker life, poison and commander damage buttons respond to mouse clicks',
    ],
  },
  {
    v: '2.2.4',
    d: '2026-11-25',
    en: [
      'Trend and Salt sit beside the card title in the desktop details panel',
      'Deck card details group the proxy checkbox with the deck counter and show a read-only breakdown of owned copies across binders, decks and unfiled cards',
    ],
  },
  {
    v: '2.2.3',
    d: '2026-11-25',
    en: [
      'Collection card details put Move to… beside Change printing and use the same destination-picker style as Add to…',
      'Playing card details show which decks contain the owned copies, including commanders and maybeboard cards',
      'Trade summary and Add card search use centered layouts on desktop and mobile',
    ],
  },
  {
    v: '2.2.2',
    d: '2026-11-25',
    en: [
      'Settings moves to the top-right of the main menu title bar; tapping the news logo no longer opens app information',
      'Deck selection and the Cards toolbar lose their collection and maybeboard shortcuts; Wants no longer shows Select all above the cards',
    ],
  },
  {
    v: '2.2.1',
    d: '2026-11-25',
    en: [
      'Desktop advanced filters, Trade, Collection Value, Deck Actions and Binder Settings open in right-side panels while keeping the source page visible',
      'Trade also switches from a full-screen page to a side panel when a narrow window is widened, preserving its cards and quantities',
    ],
  },
  {
    v: '2.2.0',
    d: '2026-11-25',
    en: [
      'Desktop advanced filters, Trade, Collection Value, Deck Actions and Binder Settings open in right-side panels while keeping the source page visible',
      'Narrow screens keep full-screen tools; Trade updates and graph loading remain available inside their panels',
    ],
  },
  {
    v: '2.1.39',
    d: '2026-11-24',
    en: [
      'Narrow desktop windows open full-screen card details on right-click, switching to the side panel when widened',
      'Collection card details include Move to… for transferring copies between binders or adding their exact printing to a deck',
    ],
  },
  {
    v: '2.1.38',
    d: '2026-11-24',
    en: [
      'Right-click deck cards to open their details panel in tile, stack and list views',
      'Card details opened from deck inspiration add directly to that deck, retaining the destination through printing changes',
    ],
  },
  {
    v: '2.1.37',
    d: '2026-11-24',
    en: [
      'On desktop, right-click a deck to open its options immediately; touch screens keep long-press menus',
      'Card details use the same desktop side panel throughout collection, search, spoilers and inspiration, including printing selection and Back navigation',
    ],
  },
  {
    v: '2.1.36',
    d: '2026-11-24',
    en: [
      'Deck Actions groups history, sharing and deck settings, without the Maybeboard, folder or duplicate shortcuts',
      'Desktop card details use a compact back button and centered content; Change printing stays inside the side panel and Back returns to the card',
    ],
  },
  {
    v: '2.1.35',
    d: '2026-11-24',
    en: [
      'Changing a collection printing keeps navigation working; deck printing changes stay in the selected deck',
      'On desktop, left-click a deck card to edit its details in a closable panel on the right',
    ],
  },
  {
    v: '2.1.34',
    d: '2026-11-24',
    en: [
      'Maybeboard cards count toward Playing in every deck format, reusing owned copies and keeping proxies in Wants',
      'Card price history follows the exact printing and finish; collection repricing keeps foil, nonfoil and alternate printings separate',
    ],
  },
  {
    v: '2.1.33',
    d: '2026-11-24',
    en: [
      'Collection Value paints its loading screen before graph work begins, while the collection underneath pauses rendering and keeps its scroll position',
    ],
  },
  {
    v: '2.1.32',
    d: '2026-11-24',
    en: [
      'Devices upgrading to synced collection history automatically recover cloud-only dates that older app versions could not read',
    ],
  },
  {
    v: '2.1.31',
    d: '2026-11-24',
    en: [
      'Collection Value opens immediately with a loading indicator; totals and price changes load in the background',
      'Daily collection value and card counts sync with your account and are stored in server SQLite, preserving existing history across devices',
    ],
  },
  {
    v: '2.1.30',
    d: '2026-11-23',
    en: [
      'Collection Value history charts cards owned alongside collection value, with separate scales and daily readouts for both',
    ],
  },
  {
    v: '2.1.29',
    d: '2026-11-23',
    en: [
      'Deck legality automatically refreshes outdated preview-era statuses, including recently released cards such as Collation Trimatrix',
      'Card details use fresh server legality data instead of repeatedly reading an older local catalog',
    ],
  },
  {
    v: '2.1.28',
    d: '2026-11-23',
    en: [
      'Settings → Deck building adds an optional Commander hybrid-mana rule: each two-color hybrid symbol may match either commander color, while other identity colors still have to fit',
    ],
  },
  {
    v: '2.1.27',
    d: '2026-11-23',
    en: [
      'Spoiler cards can be added to decks before release, including cards identified through upcoming set dates',
      'Gold-bordered paper printings are accepted in decks while retaining the card’s format legality and deckbuilding checks',
    ],
  },
  {
    v: '2.1.26',
    d: '2026-11-23',
    en: [
      'Singleton deck validation allows repeated snow-covered basic lands and respects card-specific unlimited-copy rules',
    ],
  },
  {
    v: '2.1.25',
    d: '2026-11-15',
    en: [
      'Open Maybeboard or Sideboard directly from the deck toolbar or deck actions menu, including when it is empty',
    ],
  },
  {
    v: '2.1.24',
    d: '2026-11-15',
    en: [
      'Companions can be selected even when illegal for the deck; issues appear in the deck validity text instead of blocking selection',
    ],
  },
  {
    v: '2.1.23',
    d: '2026-11-15',
    en: [
      'Scanner set filters exclude The List and promo sets by default, with additional set exclusions in scanner settings for local and server matching',
      'Deck scan review includes a Proxy option; cards added to decks are removed from scan history',
      'Selected companions are checked against their deckbuilding restrictions, including commanders',
    ],
  },
  {
    v: '2.1.22',
    d: '2026-11-15',
    en: [
      'Scan review shows the captured card beside its Scryfall image and updates the reference when a different printing is selected',
      'Deck scan review supports printing, condition, foil and quantity before adding cards to a deck',
      'Scan debugging shows match scores alongside timing information; wide layouts hide the redundant history button',
    ],
  },
  {
    v: '2.1.21',
    d: '2026-11-15',
    en: [
      'Desktop deck categories share compact columns, with shorter categories placed beneath one another',
      'Scan history shows the camera capture beside its Scryfall reference image',
      'Wide scanner layouts keep history beside the live camera and navigation along the bottom',
    ],
  },
  {
    v: '2.1.20',
    d: '2026-11-15',
    en: [
      'Deck sorting defaults to modification date, newest first, with price options above creation date',
      'Swipe up from the scanner camera to history; pull down from the top of history to return to the camera',
      'Changing scanner settings through Experimental reloads the page and reopens the scanner, with confirmation before clearing a nonempty scan list',
    ],
  },
  {
    v: '2.1.19',
    d: '2026-11-15',
    en: [
      'The deck overview sorts by name, creation date, modification date and price in either direction, using its own menu instead of card-sorting options',
    ],
  },
  {
    v: '2.1.18',
    d: '2026-11-15',
    en: [
      'Desktop stacks start beneath their category headings and keep their uncovered bottom card fully visible, including while hovering another card',
    ],
  },
  {
    v: '2.1.17',
    d: '2026-11-15',
    en: [
      'Desktop deck stacks reveal cards on mouse hover instead of scrolling; mobile keeps its scroll-based reveal',
    ],
  },
  {
    v: '2.1.16',
    d: '2026-11-15',
    en: [
      'Active navigation icons use the selected scheme’s secondary color, matching the tab highlights',
    ],
  },
  {
    v: '2.1.15',
    d: '2026-11-15',
    en: [
      'The live camera fills the scanner workspace, with floating scan-history and flashlight controls',
      'Swipe down for scan history; successful scans vibrate and briefly show the card and its Scryfall thumbnail',
      'Camera capture requests the highest resolution exposed by the browser and supports tap focus, while analysis stays downsampled',
      'Optional local matching downloads and caches the latest recognition catalog on the device',
    ],
  },
  {
    v: '2.1.14',
    d: '2026-11-14',
    en: [
      'Leaving a nonempty scanner list asks for confirmation, including when using the phone Back action',
      'Decks can add, change and remove a companion in a dedicated section outside the main-deck count',
      'Favorites appear as identical links above the format groups, sharing the original deck and its changes',
    ],
  },
  {
    v: '2.1.13',
    d: '2026-11-14',
    en: [
      'The scanner Add to deck dialog keeps Use proxies compact and aligned instead of stretching it like a text field',
      'Collection scans ask for a binder, deck or Unsorted destination, with a new-binder option and a session-only remembered choice',
      'Scans sent to a deck use owned copies, add missing copies and appear in Playing',
    ],
  },
  {
    v: '2.1.12',
    d: '2026-11-13',
    en: [
      'Scheme highlights use stronger colors, including a vivid red for Rakdos instead of pale coral',
      'Normal text uses white or black to suit its surface, with neutral gray for secondary text',
    ],
  },
  {
    v: '2.1.11',
    d: '2026-11-13',
    en: [
      'Partner commanders keep collection markers on their own card, with the first marker visible above the overlap',
    ],
  },
  {
    v: '2.1.10',
    d: '2026-11-13',
    en: [
      'Tap Experimental in the live scanner to open its settings without leaving the camera or losing the scan log',
    ],
  },
  {
    v: '2.1.9',
    d: '2026-11-13',
    en: [
      'Selection borders, focus rings and active-tab indicators follow the secondary color of the selected scheme',
      'Scroll-limit feedback uses the same scheme color, with readable shades for light and dark pages',
      'Gold icons and action buttons keep their familiar appearance',
    ],
  },
  {
    v: '2.1.8',
    d: '2026-11-12',
    en: [
      'Card-type counts move into deck Stats, where tapping a type filters the deck list',
      'Deck actions group management, history and notes, and sharing, with Bulk edit removed from the menu',
      'Proxy changes in deck card details update ownership without rebuilding the page or losing its scroll position',
      'Collection Value shows rising card prices in green in both light and dark themes',
    ],
  },
  {
    v: '2.1.7',
    d: '2026-11-12',
    en: [
      'Monarch and initiative indicators appear only in the normal life view, keeping player option buttons in place',
      'Counter pickers align with the right-corner # button and animate from it, respecting reduced-motion preferences',
      'The mana picker places Back to counters at the left of the color row',
    ],
  },
  {
    v: '2.1.6',
    d: '2026-11-12',
    en: [
      'Life player controls use larger buttons and a wider Done button, with the counter picker at the right corner',
      'Player names remain centered independently of commander tax and other counters',
      'Counter and mana strips drag in every player orientation without changing counts or triggering hold resets',
    ],
  },
  {
    v: '2.1.5',
    d: '2026-11-12',
    en: [
      'Player options keep Done centered at the bottom with compact monarch, dungeon and counter controls',
      'Symbol pickers enable commander tax, colored mana, storm, energy and experience counters independently for each player',
      'Tap counters to increase, hold to reset; commander tax increases by two mana and long counter rows scroll horizontally',
      'Mana colors and amounts stay with saved games and account sync; old mana counters become colorless mana',
    ],
  },
  {
    v: '2.1.4',
    d: '2026-11-11',
    en: [
      'Deck card details show a deck quantity with direct plus and minus controls above collection quantities',
      'Saved deck versions use a themed dialog with newest versions first and fixed close controls',
      'Deck Inspiration categories can be expanded or collapsed, remember their state while browsing, and no longer show a land-base button',
    ],
  },
  {
    v: '2.1.3',
    d: '2026-11-11',
    en: [
      'Stacks focus lower in the viewport and allow the final cards to be fully revealed',
      'Deck issues appear inline in red with a warning icon, without a duplicate validity popup',
      'Deck Inspiration replaces the Deck Log tab; games and notes remain available from Deck actions',
      'Swipe navigation slides the deck content, and existing-deck actions no longer offer replacement import',
    ],
  },
  {
    v: '2.1.2',
    d: '2026-11-10',
    en: [
      'Decklist, Stats and Deck Log use full-width tabs with swipe and keyboard navigation that stops at either end',
      'Deck sorting moves beside advanced search filters; display mode sits beside the price, with one issue-review action',
      'Stacks automatically reveal a full card as you scroll and keep proxy, ownership and transform controls inside that card',
    ],
  },
  {
    v: '2.1.1',
    d: '2026-11-10',
    en: [
      'Floating action menus align smaller circular option icons above the circular close button',
      'Collection selected-card actions use the same animated floating menu as the add buttons',
    ],
  },
  {
    v: '2.1.0',
    d: '2026-11-10',
    en: [
      'The complete scanner catalog now lives on the server and automatically checks for new cards every six hours',
      'Phones keep camera processing and Milo1 recognition on-device, sending only the small recognition fingerprint for matching',
      'Verified incremental catalog updates keep the last good version available; scanning resumes automatically after connection problems',
    ],
  },
  {
    v: '2.0.43',
    d: '2026-11-10',
    en: [
      'Light-theme deck, folder and binder artwork uses pale translucent overlays with dark text',
      'Floating add buttons share animated, separate action bubbles and matching deck-editor add controls',
      'AI Judge availability moves to the hammer button with a busy indicator and live cooldown countdown',
      'Unsorted shows only unfiled spare copies, excludes Wants, and keeps Playing copies safe during bulk moves and removals',
      'Narrower page margins give content and search fields more screen space',
    ],
  },
  {
    v: '2.0.42',
    d: '2026-11-10',
    en: [
      'The deck overview always uses tiles and shows every deck in expandable format sections, with custom folders still available',
      'Sort decks by last changed, name or price from the search bar; the choice syncs across devices',
      'Pulling down to refresh the random card gives a short vibration',
      'Device appearance sets the default scheme: Rakdos in dark mode and Azorius in light mode; saved colour choices take priority',
    ],
  },
  {
    v: '2.0.41',
    d: '2026-11-10',
    en: [
      'News scrolls directly with the page, without a surrounding panel; the logo slides away as you read',
      'Scrollbars are hidden throughout the app, with a subtle edge animation at scroll boundaries that respects reduced-motion settings',
      'Taller deck, folder and binder tiles fill their backgrounds with card artwork',
      'Automatic folders no longer show a bottom label; binder symbols float at the bottom right without a background strip',
    ],
  },
  {
    v: '2.0.40',
    d: '2026-11-09',
    en: [
      'Decks, folders and binders share equal-size tiles with full-cover card artwork and readable blurred information overlays',
      'Hold a tile to choose its cover art or restore Automatic; default artwork uses the commander or first card',
      'Cover choices are saved on this device and included in account sync and backups, including automatic folders',
    ],
  },
  {
    v: '2.0.39',
    d: '2026-11-08',
    en: [
      'Removed vibration test buttons from scanner settings and the camera preview; successful scans still give vibration feedback',
    ],
  },
  {
    v: '2.0.38',
    d: '2026-11-08',
    en: [
      'Test vibration in scanner settings sends two noticeable pulses and reports whether the browser accepted the request',
      'The optional camera timing display can test vibration with the camera open and shows the result of scan vibration requests',
      'Vibration diagnostics distinguish unsupported browsers, missing interaction, background pages and rejected requests without claiming the phone motor moved',
    ],
  },
  {
    v: '2.0.37',
    d: '2026-11-08',
    en: [
      'Scanner duplicate filtering uses exact printing IDs, so different sets and artwork are logged separately even with the same card name',
      'Printing confirmation also uses exact IDs instead of grouping printings by Oracle identity',
      'Stronger 70 ms success vibration fires as soon as an accepted scan is ready, without waiting for unrelated card lookups',
    ],
  },
  {
    v: '2.0.36',
    d: '2026-11-08',
    en: [
      'Live corner outlines update independently while card identification runs, using the same accurate card detector',
      'Faster pixel preparation preserves the detector input exactly; recognition reuses corners from the same captured frame',
      'Successfully logged scans give a short vibration; ignored, held and failed scans stay silent',
      'The optional timing display shows corner update speed separately from completed card scans',
    ],
  },
  {
    v: '2.0.35',
    d: '2026-11-08',
    en: [
      'Removed the scanner debounce-time setting and repeat delay; obsolete saved values no longer affect scans',
      'Session duplicate filtering and held-card protection remain available, with sync compatibility for older app versions',
    ],
  },
  {
    v: '2.0.34',
    d: '2026-11-08',
    en: [
      'Faster live scanning uses a 200 ms default interval while retaining two-scan confirmation and the complete card catalog',
      'Scanner benchmarks WebGPU against CPU inference and keeps the faster accurate backend, with CPU fallback',
      'Threaded inference, faster perspective correction and conditional orientation checks reduce recognition work',
      'Show scan framerate also displays processing timings and the active inference backend',
    ],
  },
  {
    v: '2.0.33',
    d: '2026-11-08',
    en: [
      'Fixed cloud sync rejecting the hide binder and folder prices preference, including its default false value',
      'Sync now distinguishes rejected data and cloud storage limits from connection failures while preserving pending local changes',
    ],
  },
  {
    v: '2.0.32',
    d: '2026-11-08',
    en: [
      'Dungeon dialogs use a compact icon-only header with All dungeons on the left and Close on the right; the title, description and Done button are removed',
      'Larger Monarch and Initiative badges keep the same bottom-left position in normal play and player options',
    ],
  },
  {
    v: '2.0.31',
    d: '2026-11-08',
    en: [
      'Settings can clear completed trade history while preserving the current trade and collection',
      'Scan cards is a startup option that opens collection scanning and returns to Collection on Back',
      'Settings shows changelog entries for the current major version',
      'Hide binder and folder prices in Settings while keeping individual card prices visible; the preference syncs across devices',
    ],
  },
  {
    v: '2.0.30',
    d: '2026-11-08',
    en: [
      'AI Judge shows live availability and immediately reports when it is helping another player',
      'New-question budgets default to 10 per account per day, a 30-second cooldown and 100 per day for the server',
      'Saved rulings remain free during cooldowns and daily limits; busy or unavailable requests do not spend allowance',
      'Judge and deck advice share one model slot, with no waiting queue',
    ],
  },
  {
    v: '2.0.29',
    d: '2026-11-08',
    en: [
      'Player options group Monarch, Dungeon and the new counter selector beside Done; Initiative moves into Dungeons',
      'Dungeon progress sits above life, with crown and torch status icons in the bottom-left corner',
      'Track mana, energy, experience, commander casts and storm per player; Commander games show cast count by default',
      'Counter values and visibility are retained in saved games and account sync',
    ],
  },
  {
    v: '2.0.28',
    d: '2026-11-08',
    en: [
      'Clear trade sits beside Confirm trade; the title bar opens Trade history',
      'Tap You to name the other trader, with the name saved in the draft and completed trade',
      'Confirmed trades retain their cards, quantities and agreed prices in a themed history page',
    ],
  },
  {
    v: '2.0.27',
    d: '2026-11-08',
    en: [
      'Long-press Wants cards or use Select all to select several entries',
      'Bulk add sends the selected wanted quantities to one binder and fulfills matching proxies',
      'Bulk removal dismisses selected Wants while preserving deck contents and owned inventory',
    ],
  },
  {
    v: '2.0.26',
    d: '2026-11-07',
    en: [
      'Basic lands, snow-covered basics and Wastes are excluded from Collection, Playing, Wants and their totals',
      'Deck search, imports and deck scans keep basic lands without creating collection entries or wanted proxies',
      'Collection additions, imports and scans skip basic lands; existing records remain preserved in backups',
    ],
  },
  {
    v: '2.0.25',
    d: '2026-11-07',
    en: [
      'Wants + opens a themed binder dialog directly, with a larger image you can tap to change printing',
      'Deck copies without owned inventory are marked as proxies and always appear on Wants',
      'Ownership stays consistent after collection changes, imports, restores and sync without inventing inventory',
    ],
  },
  {
    v: '2.0.24',
    d: '2026-11-07',
    en: [
      'Add to collection uses a centered themed popup for single cards and deck selections',
      'The Card Details Add to deck popup has themed destination buttons and clearer quantity controls',
      'Both popups keep their headings and actions visible while scrolling on smaller screens',
    ],
  },
  {
    v: '2.0.23',
    d: '2026-11-07',
    en: [
      'The deck + menu offers Search cards, Import cards and Scan cards for the current deck',
      'Import cards adds a list or text file while keeping existing cards and commanders',
      'Scanning from a deck keeps that deck selected, with the same physical-copy and proxy choices',
    ],
  },
  {
    v: '2.0.22',
    d: '2026-11-07',
    en: [
      'The automatic Playing folder shows owned copies currently used in your decks',
      'Search and deck scans reuse owned copies and add only missing copies to your collection',
      'Choose proxies in deck pickers, pinned Search or Card Details to put those copies on Wants',
      'Proxy status survives backups and account sync; removing a deck card keeps the physical copy owned',
    ],
  },
  {
    v: '2.0.21',
    d: '2026-11-07',
    en: [
      'Settings contains preferences and backups; Account & sync opens from the main menu',
      'Removed Data sources and manual data refresh/download controls from Settings',
      'Scan cards opens from Collection and binder + menus instead of the main menu',
    ],
  },
  {
    v: '2.0.20',
    d: '2026-11-07',
    en: [
      'Card Details uses the Inspiration label and a vertically centered minus icon',
      'Binder tiles show icons and card totals without cover images',
      'Scan cards is available from a binder’s + menu and adds scans to that binder',
    ],
  },
  {
    v: '2.0.19',
    d: '2026-11-07',
    en: [
      'Tap binder group headings to collapse or expand their cards',
      'Each binder remembers collapsed groups while you browse, sort and filter',
    ],
  },
  {
    v: '2.0.18',
    d: '2026-11-07',
    en: [
      'Binder group headings appear above their cards in every grouping mode',
      'Color grouping separates multicolored cards by exact color combination, with matching mana symbols',
    ],
  },
  {
    v: '2.0.17',
    d: '2026-11-07',
    en: [
      'Collection folders have headings above Binders, Automatic folders and Unsorted cards',
      'Trade is available from the Collection overview and Menu; All cards has collection value and history',
      'Binder settings open full screen from the right through the edit icon or after creating a binder',
      'Removed binder cover selection; selected cards show a numeric count and reset when changing folders',
    ],
  },
  {
    v: '2.0.16',
    d: '2026-11-07',
    en: [
      'Collection search has the same sort control as Search, with name, mana value and price orders',
      'Card Details shows collection quantities with compact plus/minus controls and grouped discovery buttons',
      'Tags open in a themed popup and the Combos button is removed from Card Details',
      'Card swipes keep the header and navigation fixed, with both arrows inside the screen',
    ],
  },
  {
    v: '2.0.15',
    d: '2026-11-07',
    en: [
      'Scanner actions require a selection, with a new Select all button and a gray disabled plus',
      'Cards added to the collection are removed from the scan log with their captured photos',
      'The collection + menu shows a shorter Scan cards label',
    ],
  },
  {
    v: '2.0.14',
    d: '2026-11-07',
    en: [
      'New deck dialogs use themed fields, labeled controls and clearer actions',
      'Decks → + → Scan deck captures a physical deck and adds scans to an existing or new deck',
      'Deck scanning preserves repeated copies and detected printings without changing your collection',
    ],
  },
  {
    v: '2.0.13',
    d: '2026-11-07',
    en: [
      'The scan log scrolls over the camera, releasing it until you return to the top',
      'Hold a scan to select several; add selected or all new scans with the yellow plus, or delete selected log entries',
      'Scans show collection quantities, and captured photos are cleared when the scanner closes',
    ],
  },
  {
    v: '2.0.12',
    d: '2026-11-07',
    en: [
      'Scanner camera no longer lowers its resolution when recognition takes longer',
      'Camera requests follow phone orientation; tap the preview to refocus where supported',
      'The optional scan framerate display also shows the actual camera resolution',
    ],
  },
  {
    v: '2.0.11',
    d: '2026-11-07',
    en: [
      'Sharper camera preview with continuous autofocus where supported',
      'Recognition keeps a small processing budget and reduces capture resolution if scans fall behind',
    ],
  },
  {
    v: '2.0.10',
    d: '2026-11-07',
    en: [
      'Blank Card matches are ignored silently without lookups or notifications',
      'Camera fills the preview without stretching; the alignment hint was removed',
    ],
  },
  {
    v: '2.0.9',
    d: '2026-11-07',
    en: [
      'Card scanning uses the smaller Fastweb-Single 1.39 detector',
      'Detected borders follow cards anywhere in the full camera image, with perspective correction',
      'Brief messages explain when repeat-scan settings ignore a card',
    ],
  },
  {
    v: '2.0.8',
    d: '2026-11-07',
    en: [
      'Scanner settings add ID and corner thresholds and a configurable scan interval',
      'Optionally show the processed scan framerate over the camera preview',
    ],
  },
  {
    v: '2.0.7',
    d: '2026-11-07',
    en: [
      'Scanned card reviews include printing, condition, foil, amount and binder options',
      'Add directly from review; the Experimental notice is beside the scanner credits',
    ],
  },
  {
    v: '2.0.6',
    d: '2026-11-07',
    en: ['Settings now includes the installed version and full changelog'],
  },
  {
    v: '2.0.5',
    d: '2026-11-07',
    en: [
      'Card scanner settings control the repeat-card delay',
      'Optionally ignore card names already scanned in the current camera session',
    ],
  },
  {
    v: '2.0.4',
    d: '2026-11-07',
    en: ['Leaving the scanner slides the screen back to the right'],
  },
  {
    v: '2.0.3',
    d: '2026-11-07',
    en: [
      'Camera scans continuously without a shutter button',
      'Detected cards are logged below the camera, newest first',
      'Tap a logged card to review it or add it to your collection',
    ],
  },
  {
    v: '2.0.2',
    d: '2026-11-07',
    en: [
      'Scan cards opens the camera directly',
      'Recognition warms in the background and stays ready between scans',
      'Recognition data and runtime remain cached across app launches',
    ],
  },
  {
    v: '2.0.1',
    d: '2026-11-07',
    en: [
      'Full-screen camera slides in from the right',
      'CollectorVision identifies one card at a time',
      'Review each experimental scan before adding it to your collection',
    ],
  },
  {
    v: '2.0.0',
    d: '2026-11-07',
    en: [
      'Optional accounts with server sync and email recovery',
      'Local AI judge with streaming answers',
      'Automatic build numbers within each major and minor release',
    ],
  },
  {
    v: '1.50',
    d: '2026-11-01',
    en: [
      'English-only interface',
      'First-start tour removed',
      'Card scanner removed',
      'Search filter: sort rows removed',
    ],
  },
  {
    v: '1.49',
    d: '2026-11-01',
    en: ['Dice: the result stays on screen'],
  },
  {
    v: '1.48',
    d: '2026-11-01',
    en: [
      'Life counter: bigger cards, no margin',
      'Life counter: thicker status pill',
      'History: a run of taps is one line',
      'Win animation for the last player',
    ],
  },
  {
    v: '1.47',
    d: '2026-11-01',
    en: ['Dungeons shown as the real cards', 'Coloured dots: who is in which room'],
  },
  {
    v: '1.46',
    d: '2026-11-01',
    en: [
      'Life counter: Monarch with a crown',
      'Life counter: track every Dungeon',
      'Life counter: AI judge as a popup',
      'Life counter: restore an earlier game',
    ],
  },
  {
    v: '1.45',
    d: '2026-11-01',
    en: [
      'Scryfall tags on/off per deck',
      'Scryfall tags have a gold rim',
      'PC: page names in the top bar',
      'PC: filters open in the middle',
      'PC: gold + at the top left',
      'PC: deck menu opens under Menu',
      'PC: click again to close the zoom',
      'PC: click beside a popup closes it',
    ],
  },
  {
    v: '1.44',
    d: '2026-10-31',
    en: ['PC: search bar full page width', 'PC: deck toolbar fits small windows'],
  },
  {
    v: '1.43',
    d: '2026-10-31',
    en: ['Added cards use your own printing'],
  },
  {
    v: '1.41',
    d: '2026-10-31',
    en: [
      'Price and salt pills look like buttons',
      'Deck and collection totals too',
      'Title bars no longer grow',
    ],
  },
  {
    v: '1.40',
    d: '2026-10-31',
    en: [
      'Add: pick amount, deck or collection',
      'Select: collection & maybe buttons',
      'Jump opens a folded Maybeboard',
      'Smart: you choose to block or not',
      'Show everything on top in filters',
      'Extras tiles rearranged',
    ],
  },
  {
    v: '1.39',
    d: '2026-10-31',
    en: [
      'Playtest: Smart opponents switch',
      'Playtest: drag cards to any zone',
      'Playtest: graveyard beside commander',
      'Playtest: battlefield sorts itself',
      'Playtest: new draws on the left',
      'Swipe: shorter drag, quick flick',
      'Trackpad swipe steps through cards',
      'Price pill looks like a button',
      'Land AI removed',
    ],
  },
  {
    v: '1.38',
    d: '2026-10-31',
    en: [
      'Card view: same buttons everywhere',
      'Tags on every card view',
      'No more rows with one button',
    ],
  },
  {
    v: '1.37',
    d: '2026-10-31',
    en: [
      'Suggest land base in Inspiration',
      'Search card view shows Scryfall tags',
      'Show everything stays at the foot',
    ],
  },
  {
    v: '1.36',
    d: '2026-10-31',
    en: [
      'Green + back on Similar cards',
      'Green + on recommendations too',
      'Gold search button scrolls along',
    ],
  },
  {
    v: '1.35',
    d: '2026-10-31',
    en: [
      'PC: search filter panel full height',
      'Find in deck no longer hits the loupe',
      'Search deck opens without bouncing',
      'Search filters: tidier, no Name row',
      'Set filter sits above Color Identity',
      'i-buttons explain harder filters',
    ],
  },
  {
    v: '1.34',
    d: '2026-10-31',
    en: [
      'Treasure makers count as production',
      'Land search counts every colour',
      'Similar cards: tag weight tuned',
    ],
  },
  {
    v: '1.33',
    d: '2026-10-31',
    en: [
      'Similar lands that do the same job',
      'Budget lands ranked the same way',
      'Search: pick several tags at once',
      'Search filters without help texts',
    ],
  },
  {
    v: '1.32',
    d: '2026-10-31',
    en: [
      'Mana production counts all producers',
      'Ramp that fetches lands counts too',
      'Similar cards: tags weigh more',
      'Budget ranks just like Similar',
      'Budget: focus on one tag per card',
    ],
  },
  {
    v: '1.31',
    d: '2026-10-31',
    en: ['Clearer percentages in Stats'],
  },
  {
    v: '1.30',
    d: '2026-10-31',
    en: ['Plus buttons green, minus red', 'No more IN DECK label on tiles'],
  },
  {
    v: '1.29',
    d: '2026-10-31',
    en: [
      'Life counter fills the screen',
      'Deckhand logo opens the table menu',
      'Leave via the menu: Settings',
      'Bigger life totals',
      'Name under a thin status pill',
      'Clearer table choice for new games',
    ],
  },
  {
    v: '1.28',
    d: '2026-10-31',
    en: [
      'PC: menu bar on top, reads top-down',
      'PC: calmer width, bigger text',
      'PC: click a card to see it big',
      'PC: right-click menu has a ✕',
      'PC: buttons show their names',
      'PC: bigger, wider news',
      'Extras buttons work on PC again',
      'Card menu closes when a page opens',
    ],
  },
  {
    v: '1.27',
    d: '2026-10-31',
    en: [
      'Restore earlier deck versions',
      'Bring back deleted decks',
      'Cuts removed; lands advice stays',
      'PC: news in three columns',
      'PC: card page in the middle',
    ],
  },
  {
    v: '1.26',
    d: '2026-10-31',
    en: [
      'Sync between phone, tablet and PC',
      'Tag lists: search field, clear groups',
      'PC: right-click a card for its menu',
      'PC: Shift-click selects a range',
      'PC: / jumps to search',
      'PC: Ctrl+V a deck list to import',
      'PC: decklist in columns per type',
      'PC: search filters beside results',
    ],
  },
  {
    v: '1.25',
    d: '2026-10-31',
    en: [
      'Similar cards: focus on one tag',
      'Recommendations: focus on a tag',
      'Next card no longer flickers',
      'PC: arrow keys step through cards',
      'PC: tidier Stats, Extras, rows',
    ],
  },
  {
    v: '1.24',
    d: '2026-10-30',
    en: ['PC: hover a card to see it big'],
  },
  {
    v: '1.23',
    d: '2026-10-30',
    en: [
      'PC & tablet: menu bar on the left',
      'PC & tablet: full screen width',
      'PC & tablet: card page side by side',
    ],
  },
  {
    v: '1.22',
    d: '2026-10-28',
    en: ['Partner groups pair only together'],
  },
  {
    v: '1.21',
    d: '2026-10-27',
    en: ['Search field selects all on tap', 'Partner pairings in a popup'],
  },
  { v: '1.20', d: '2026-10-27', en: ['Sharper Similar cards'] },
  {
    v: '1.19',
    d: '2026-10-24',
    en: ['Build decks with spoiler cards', 'Select spoilers with a long press'],
  },
  {
    v: '1.18',
    d: '2026-10-24',
    en: ['A printing pick stays where you made it'],
  },
  {
    v: '1.17',
    d: '2026-10-19',
    en: ['Cuts start with the AI right away', 'AI errors say what went wrong'],
  },
  {
    v: '1.16',
    d: '2026-10-19',
    en: ['AI judge and cuts run on your server', 'AI cuts read your whole deck'],
  },
  {
    v: '1.15',
    d: '2026-10-19',
    en: ['AI cuts answer again', 'AI says why when it can\u2019t answer'],
  },
  {
    v: '1.14',
    d: '2026-10-19',
    en: ['Tap the deck count to open Cuts', 'AI cuts read your leader better'],
  },
  {
    v: '1.13',
    d: '2026-10-18',
    en: ['AI picks cuts for your deck', 'AI advises lands and land count'],
  },
  {
    v: '1.12',
    d: '2026-10-16',
    en: ['Big card: tap above or below to close'],
  },
  {
    v: '1.11',
    d: '2026-10-15',
    en: ['Smooth swiping between cards'],
  },
  {
    v: '1.10',
    d: '2026-10-15',
    en: ['Inspiration search suggests names'],
  },
  {
    v: '1.9',
    d: '2026-10-15',
    en: ['From a deck: tips in its colours'],
  },
  {
    v: '1.8',
    d: '2026-10-15',
    en: [
      'Similar cards: pick several at once',
      'Card picks: select, then Add to\u2026',
      'Card picks are about the card itself',
    ],
  },
  {
    v: '1.7',
    d: '2026-10-15',
    en: ['Inspiration: tap a card for its details', 'Inspiration no longer edits your deck'],
  },
  {
    v: '1.6',
    d: '2026-10-14',
    en: ['Selection tick clear in every scheme', 'Dimir: no more black text on blue'],
  },
  {
    v: '1.5',
    d: '2026-10-14',
    en: [
      'Search hides cards that aren\u2019t legal',
      'In the deck? Tap \u2212 to take it out',
      'Clearer + button on search results',
    ],
  },
  {
    v: '1.4',
    d: '2026-10-13',
    en: ['Themes load reliably, and faster'],
  },
  {
    v: '1.3',
    d: '2026-10-13',
    en: ['Leader page keeps your theme choice'],
  },
  {
    v: '1.2',
    d: '2026-10-13',
    en: ['Inspiration stays put after loading', 'Loading ring clear of the menus'],
  },
  {
    v: '1.1',
    d: '2026-10-13',
    en: [
      'Leader page: theme shown in the title',
      'Theme/Kindred ready while loading',
      'Dimir: black instead of grey',
    ],
  },
  {
    v: '1.0',
    d: '2026-10-09',
    en: ['Deckhand 1.0 \u2014 welcome aboard', 'Send feedback from About Deckhand'],
  },
];

/* The Android app's own news, per APK version: shown in the update sheet
   before installing, and again at the first start after the install (people
   tap Install without reading). */
const APK_NOTES = {
  '1.0': {
    en: [
      'Scanner uses your phone\u2019s camera',
      'Reads cards faster and sharper',
      'True colours and a lamp',
    ],
  },
};

function changelogAll() {
  const entries = CHANGELOG_HISTORY.filter((entry) => apkVerCmp(entry.v, APP_VERSION) <= 0);
  if (entries[0]?.v !== APP_VERSION) {
    entries.unshift({
      v: APP_VERSION,
      d: APP_DATE,
      en: ['No release notes were published for this build.'],
    });
  }
  return entries;
}

// Every release newer than the one the player last saw (all we know, when
// that was still the old 2.51.x numbering).
function changelogSince(seen) {
  const all = changelogAll();
  if (!seen) return all.slice(0, 1);
  const s0 = +String(seen).split('.')[0] || 0,
    c0 = +APP_VERSION.split('.')[0] || 0;
  if (s0 > c0) return all;
  return all.filter((e) => apkVerCmp(e.v, seen) > 0);
}

function changelogDate(d) {
  try {
    return new Date(d + 'T12:00:00').toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch (e) {
    return d;
  }
}

// The releases as a list: open (start-up note) or each folded (Settings).
function changelogListHtml(entries, folded) {
  return entries
    .map((e) => {
      const notes = (e.en || []).map((n) => `<li>${escapeHtml(n)}</li>`).join('');
      const head = `<b>v${escapeHtml(e.v)}</b><span class="cl-date">${escapeHtml(changelogDate(e.d))}</span>`;
      return folded
        ? `<div class="cl-entry"><button type="button" class="cl-head" data-clv="${escapeHtml(e.v)}" aria-expanded="false" aria-controls="cl-notes-${escapeHtml(e.v)}">${head}<span class="fold-ico" aria-hidden="true">\u25BE</span></button><ul id="cl-notes-${escapeHtml(e.v)}" class="cl-notes" hidden>${notes}</ul></div>`
        : `<div class="cl-entry"><div class="cl-head">${head}</div><ul class="cl-notes">${notes}</ul></div>`;
    })
    .join('');
}

// The past month, for Extras (at least the newest release).
function changelogMonth() {
  const all = changelogAll(),
    lim = Date.now() - 31 * 864e5;
  const m = all.filter((e) => {
    const t = Date.parse(e.d + 'T12:00:00');
    return isFinite(t) && t >= lim;
  });
  return m.length ? m : all.slice(0, 1);
}

/* One start-up note at a time: a note that finds another on screen waits
   its turn and shows when that one closes. */
const _noticeQ = [];

function noticeBusy() {
  return !!document.querySelector('#changelogScrim, #formatChangeScrim');
}

function noticeLater(fn) {
  if (_noticeQ.indexOf(fn) < 0) _noticeQ.push(fn);
}

function noticeNext() {
  setTimeout(() => {
    if (noticeBusy()) return;
    const f = _noticeQ.shift();
    if (f) {
      try {
        f();
      } catch (e) {}
    }
  }, 300);
}

/* Set when the app was opened by tapping the update push (…/?go=changelog):
   then the newest changelog shows again, even if it was seen before. Any
   other start still shows it only once. */
let _forceChangelog = false;

function maybeShowChangelog() {
  try {
    if (document.getElementById('changelogScrim')) return; // already on screen
    if (noticeBusy()) {
      noticeLater(maybeShowChangelog);
      return;
    }
    const force = _forceChangelog;
    _forceChangelog = false;
    const seen = localStorage.getItem(LS_PREFIX + 'seenVersion');
    // 1.41: the Android app -- a newer APK than last time gets its own part
    const apkCur = apkInstalled();
    let apkSeen = null;
    try {
      apkSeen = localStorage.getItem(LS_PREFIX + 'apkSeen');
    } catch (e) {}
    if (apkCur && !apkSeen) {
      try {
        localStorage.setItem(LS_PREFIX + 'apkSeen', apkCur);
      } catch (e) {}
      apkSeen = apkCur;
    }
    const apkNew = !!(apkCur && apkSeen && apkCmp(apkCur, apkSeen) > 0);
    if (!force && state.hideUpdateNotices) {
      localStorage.setItem(LS_PREFIX + 'seenVersion', APP_VERSION);
      if (apkNew) localStorage.setItem(LS_PREFIX + 'apkSeen', apkCur);
      return;
    }
    if (!seen && !force) {
      localStorage.setItem(LS_PREFIX + 'seenVersion', APP_VERSION);
      return;
    } // First launch records the current version without opening a popup.
    // the fresh start: a device that last saw a higher number (the old line
    // up to 1.41, or 2.51.x) takes 1.0 as its new starting point, quietly
    let seen2 = seen;
    if (seen && apkVerCmp(seen, APP_VERSION) > 0) {
      try {
        localStorage.setItem(LS_PREFIX + 'seenVersion', APP_VERSION);
      } catch (e) {}
      seen2 = APP_VERSION;
    }
    // everything since the last visit, however many releases that is
    const entries =
      seen2 === APP_VERSION ? (force ? changelogAll().slice(0, 1) : []) : changelogSince(seen2);
    if (!entries.length && !apkNew) return;

    const apkPart = apkNew
      ? (() => {
          const n = APK_NOTES[apkCur];
          const lis = n
            ? n.en.map((x) => `<li>${escapeHtml(x)}</li>`).join('')
            : `<li>${'The Android app was updated.'}</li>`;
          return `<div class="cl-entry cl-apk"><div class="cl-head">${inlIco('phone', 15)}<b>${'Android app'} ${escapeHtml(apkCur)}</b></div><ul class="cl-notes">${lis}</ul></div>`;
        })()
      : '';
    const title =
      'What\u2019s new' +
      (entries.length + (apkNew ? 1 : 0) > 1
        ? ` \u2014 ${entries.length + (apkNew ? 1 : 0)} updates`
        : entries.length
          ? ` \u2014 v${entries[0].v}`
          : '');
    // The same plain sheet as the About popup: rises from the foot, closes
    // with its button, a tap beside it, or the back button. The list scrolls.
    const el = document.createElement('div');
    el.className = 'modal-backdrop';
    el.id = 'changelogScrim';
    el.innerHTML = /* HTML */ `<div class="modal-sheet">
      <h3>${title}</h3>
      <div class="cl-scroll" data-notr>${apkPart}${changelogListHtml(entries, false)}</div>
      <button class="ghost-btn" id="changelogOk" style="width:100%;margin-top:12px;">
        ${'Close'}
      </button>
    </div>`;
    document.body.appendChild(el);
    // Seen only once dismissed — if anything reloads the page mid-read, the
    // note simply greets the user again instead of vanishing half-shown.
    const close = () => {
      try {
        localStorage.setItem(LS_PREFIX + 'seenVersion', APP_VERSION);
        if (apkCur) localStorage.setItem(LS_PREFIX + 'apkSeen', apkCur);
      } catch (e) {}
      fadeDialog(el);
      noticeNext();
    };
    const done = () => {
      close();
      const st = state.overlayStack;
      if (st.length && st[st.length - 1].id === 'changelog') st.pop();
    };
    document.getElementById('changelogOk').addEventListener('click', done);
    el.addEventListener('click', (e) => {
      if (e.target === el) done();
    });
    pushOverlay('changelog', close);
  } catch (e) {}
}
