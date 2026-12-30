// Offer the native Android download in Deckhand instead of prompting for web installation.
window.addEventListener('beforeinstallprompt', event => event.preventDefault());

// Ask the browser to protect our storage from automatic eviction, so decks
// aren't silently cleared when the device runs low on space.

async function ensurePersistentStorage() {
  try {
    if (!(await navigator.storage?.persisted?.())) await navigator.storage?.persist?.();
  } catch (e) {}
}

ensurePersistentStorage();

document.addEventListener('gesturestart', (e) => e.preventDefault());

document.addEventListener('gesturechange', (e) => e.preventDefault());

// Two-finger touches are never a gesture this app uses, and any browser
// pinch attempt is what shifts the layout — cancel them outright.
document.addEventListener(
  'touchstart',
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false },
);

/* Long-press = select, in the decklist, the collection and Inspiration. The
   browser's own long-press reactions (a drag of the card image, the image
   menu) must never start: a drag that did not end swallowed every later tap. */
document.addEventListener('dragstart', (e) => {
  if (isDesk() && e.target.matches?.('#ptOverlay .pt-wrap .pt-card[draggable="true"]')) return;
  e.preventDefault();
}, true);

document.addEventListener(
  'contextmenu',
  (e) => {
    const t = e.target;
    if (t && t.closest && t.closest('input,textarea,[contenteditable="true"],.sel-text')) return;
    e.preventDefault();
  },
  true,
);

document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false },
);
