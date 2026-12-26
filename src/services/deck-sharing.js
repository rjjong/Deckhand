// services / deck-sharing

/* Share links carry a compressed snapshot of card names and deck metadata. */
function b64urlEncode(bytes) {
  let s = '';
  bytes.forEach((b) => {
    s += String.fromCharCode(b);
  });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const bin = atob(str);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

function deckSharePayload(d) {
  const houseRules = normalizeDeckHouseRules(d.houseRules);
  const cover = d.coverArt?.name || d.cover;
  return {
    n: d.name,
    journal: sharedDeckChanges(d.changelog),
    a: d.admiral ? d.admiral.name : null,
    a2: d.partner ? d.partner.name : null,
    c: d.cards.map((c) => c.name),
    m: deckBoard(d, 'maybe').map((c) => c.name),
    s: deckBoard(d, 'side').map((c) => c.name),
    cp: deckCompanion(d)?.name,
    p: d.primer || '',
    ds: d.description || '',
    ...(cover && playingDeckCards(d).some(card => card.name === cover) ? { cover } : {}),
    ...(deckFormat(d) === 'commander' && d.bracket ? { bracket: d.bracket } : {}),
    wr: (() => {
      const st = logStatsFor(d);
      return st ? { w: st.wins, l: st.losses } : null;
    })(),
    f: deckFormat(d),
    ...(Object.keys(houseRules).length ? { houseRules } : {}),
  };
}

// Self-contained links are still useful if the server cannot publish a QR code.
async function buildShareUrl(payload, author = '') {
  const snapshot = { ...payload, by: author };
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  let token;
  if (typeof CompressionStream !== 'undefined') {
    try {
      let fmt = 'deflate-raw',
        prefix = 'd';
      let cs;
      try {
        cs = new CompressionStream(fmt);
      } catch (e) {
        fmt = 'gzip';
        prefix = 'g';
        cs = new CompressionStream(fmt);
      }
      const buf = await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer();
      token = prefix + b64urlEncode(new Uint8Array(buf));
    } catch (e) {
      token = 'r' + b64urlEncode(bytes);
    }
  } else {
    token = 'r' + b64urlEncode(bytes);
  }
  // location.origin is the literal string "null" on file:// and content:// pages,
  // which produced links like "null/path#deck=…". Strip any existing hash instead.
  const base = location.href.split('#')[0].split('?')[0];
  return base + '?deck=' + token;
}

const storedDeckCode = /^s[A-Za-z0-9_-]{22}$/;
const localInviteId = /^mage-[0-9a-f]{12}$/;
const peerInviteId = /^[0-9a-fA-F]{16}@deckhand$/;

function peerShareUrl(code) {
  const origin = 'https://deckhand.stefvandervelden.workers.dev';
  if (localInviteId.test(code)) return origin + '/d/' + code;
  if (storedDeckCode.test(code)) return origin + '/?ds=' + code;
  return null;
}

function peerShareLink(code) {
  const href = peerShareUrl(code);
  return href ? `<a class="ghost-btn peer-share-link" href="${href}" target="_blank" rel="noopener noreferrer">Open in Deckhand</a>` : '';
}

async function decodeShareToken(token) {
  if (storedDeckCode.test(token)) {
    const response = await fetch('/api/deck-share/' + token.slice(1), {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('Shared deck unavailable');
    return (await response.json()).payload;
  }
  // Keep accepting wrapped legacy inline decks. Never repair a server ID.
  token = String(token || '').replace(/[^A-Za-z0-9_-]/g, '');
  const kind = token[0];
  if (kind === 's') throw new Error('Invalid deck link');
  const bytes = b64urlDecode(token.slice(1));
  if (kind !== 'd' && kind !== 'g') return JSON.parse(new TextDecoder().decode(bytes));
  const compression = kind === 'd' ? 'deflate-raw' : 'gzip';
  return new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream(compression)),
  ).json();
}

async function shareDeck(d) {
  // A share *link* only exists if this app itself lives at a real web address.
  // Opened as a local file (file:// or content://) there is nothing for the
  // link to point at, so share the decklist as text instead of a dead link.
  const hosted = /^https?:/i.test(location.href);
  if (!hosted) {
    const lines = [`${d.name} — ${fmtLabelOf(deckFormat(d))} deck`];
    if (d.admiral) lines.push(`${fmtName(d)}: ${d.admiral.name}`);
    if (d.partner) lines.push(`Partner: ${d.partner.name}`);
    {
      const m = new Map();
      d.cards.forEach((c) => m.set(c.name, (m.get(c.name) || 0) + 1));
      lines.push('', ...Array.from(m, ([n, q]) => q + ' ' + n));
    }
    const text = lines.join('\n');
    if (navigator.share) {
      try {
        await navigator.share({ title: d.name, text });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast('Decklist copied — share links need the app hosted at a web address.');
      return;
    } catch (e) {
      toast('Could not share this deck.');
    }
    return;
  }
  await openDeckShareDialog(d);
}

async function openDeckShareDialog(deck) {
  if (reusableDialog('deckShareDialog')) return;
  const trigger = document.activeElement;
  const root = document.createElement('div');
  root.id = 'deckShareDialog';
  root.className = 'deckpick-scrim card-transfer-backdrop';
  root.innerHTML = `<section class="deckpick transfer-dialog deck-share-dialog" role="dialog" aria-modal="true" aria-label="Share deck">
    ${transferHeaderHtml('Share deck', deck.name, 'deckShareClose', '', 'Close share dialog')}
    <div class="transfer-body">
      <p id="deckShareStatus" role="status">Creating share link…</p>
      <img width="256" height="256" id="deckShareQr" alt="QR code for the shared deck" hidden />
      <div id="deckShareControls" hidden>
        <label class="transfer-label" for="deckShareLink">Share link</label>
        <input type="text" id="deckShareLink" readonly />
        <div class="deck-share-actions">
          <button type="button" class="primary-btn" id="deckShareCopy">${ICONS.copy}Copy link</button>
          <button type="button" class="ghost-btn" id="deckShareNative" hidden>${ICONS.share}Share</button>
        </div>
      </div>
    </div>
  </section>`;
  const controller = new AbortController();
  brSheetOpen(root, 'deck-share', () => {
    controller.abort();
    const returnTo =
      trigger?.isConnected && !trigger.closest('.dialog-leaving, [inert]')
        ? trigger
        : document.getElementById('menuBtn');
    returnTo?.focus({ preventScroll: true });
  });
  const close = root.querySelector('#deckShareClose');
  close.onclick = closeTopOverlay;
  root.onclick = (event) => {
    if (event.target === root) closeTopOverlay();
  };
  wireAppDialogKeys(root, closeTopOverlay);
  close.focus({ preventScroll: true });
  const status = root.querySelector('#deckShareStatus');
  const field = root.querySelector('#deckShareLink');
  const qr = root.querySelector('#deckShareQr');
  const payload = deckSharePayload(deck);
  let url, author;
  try {
    await accountUsernameWrite?.task;
    if (controller.signal.aborted) return;
    const response = await fetch('/api/deck-share', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
    });
    if (!response.ok) throw new Error('Share unavailable');
    const published = await response.json();
    if (!published.ok || !published.url || !published.qrCode) throw new Error('Invalid share');
    url = published.url;
    author = published.by;
    qr.src = published.qrCode;
    qr.hidden = false;
  } catch (error) {
    if (controller.signal.aborted) return;
    const user = accountSession?.user;
    author = user?.verified && user.id === ACCOUNT_OWNER ? user.username : '';
    try {
      url = await buildShareUrl(payload, author);
    } catch {
      status.textContent = 'Could not create a share link.';
      return;
    }
  }
  if (controller.signal.aborted) return;
  field.value = url;
  root.querySelector('#deckShareControls').hidden = false;
  status.textContent = qr.hidden
    ? 'QR code unavailable. You can still copy the link.'
    : author
      ? 'Sharing as ' + author
      : 'Sharing anonymously';
  root.querySelector('#deckShareCopy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('Deck link copied to clipboard.');
    } catch {
      field.focus();
      field.select();
      status.textContent = 'Copy the selected link to share your deck.';
    }
  };
  const native = root.querySelector('#deckShareNative');
  if (!navigator.share) return;
  native.hidden = false;
  native.onclick = async () => {
    try {
      await navigator.share({ title: deck.name, url });
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = 'Use Copy link to share your deck.';
    }
  };
}

function pendingShareToken() {
  try {
    const params = new URL(location.href).searchParams;
    const decks = params.getAll('deck');
    if (decks.length > 1 || (decks.length && (params.has('invite') || params.has('share_text')))) return null;
    if (decks[0]) return decks[0];
  } catch (e) {}
  const h = location.hash || '';
  if (h.startsWith('#deck=')) return h.slice(6); // legacy links keep working
  return null;
}

async function checkShareLink(token) {
  let payload;
  try {
    payload = await decodeShareToken(token);
    if (
      !Array.isArray(payload?.c) ||
      !payload.c.every((name) => typeof name === 'string' && name.trim())
    )
      throw new Error('Missing deck list');
    if (
      [payload.m, payload.s].some(
        (board) =>
          board != null &&
          (!Array.isArray(board) ||
            !board.every((name) => typeof name === 'string' && name.trim())),
      )
    )
      throw new Error('Invalid deck board');
  } catch (e) {
    console.error('share decode failed', e);
    appReady();
    if (storedDeckCode.test(token)) {
      openInAppConfirm('Check your connection or ask for a new link.', (open) => {
        if (open) window.open(peerShareUrl(token), '_blank', 'noopener,noreferrer');
      }, { title: 'This shared deck is unavailable.', ok: 'Open in Deckhand', cancel: 'Close', icon: 'decks' });
    } else toast('This deck link arrived incomplete. Ask the sender for a new link.', 5000);
    return;
  }
  const url = new URL(location.href);
  url.searchParams.set('deck', token);
  url.hash = '';
  history.replaceState(history.state, '', url);
  openSharedDeck(payload, null, null, null, token);
}

/* Close the top overlay, then run `fn` only after the history-driven close has
   actually completed — closing and navigating in the same tick was leaving
   half-rendered screens (missing nav bar) after Save/Import on deck pages. */
function closeOverlayThen(fn) {
  if (!state.overlayStack.length) {
    fn();
    return;
  }
  const top = state.overlayStack[state.overlayStack.length - 1];
  if (!top.pushed) {
    // Overlay has no history entry — it closes synchronously, no popstate.
    closeTopOverlay();
    fn();
    return;
  }
  let done = false;
  const h = () => {
    if (done) return;
    done = true;
    window.removeEventListener('popstate', h);
    setTimeout(fn, 30);
  };
  window.addEventListener('popstate', h);
  setTimeout(h, 600); // safety: if popstate never fires, proceed anyway
  closeTopOverlay();
}
