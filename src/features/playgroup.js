// Invitations identify a player. Only the recipient can accept a request.
const groupIcon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 5 0 0 1 14 0v2M16 5a4 4 0 0 1 0 7m2 3q4 1 4 6"/></svg>';
let groupStatus = null;
let openPlaygroupFromAlert = new URL(location.href).searchParams.get('go') === 'playgroup';
let requestedTrade = new URL(location.href).searchParams.get('tradeRequest');
const dismissedTrades = new Set();
const commentAlertToken = new URL(location.href).searchParams.get('commentEvent');
let pendingDeckComment = null;
const groupInvite = (() => {
  const params = new URL(location.href).searchParams;
  const ids = params.getAll('invite');
  if (params.has('deck') || location.hash.startsWith('#deck=') || ids.length > 1 ||
      ['share_text', 'share_title', 'share_url'].some(key => params.has(key))) return null;
  // An explicit account, notification or launcher link has its own destination.
  if (!ids.length && (accountIncomingLink || ['go','commentEvent','tradeRequest','card'].some(key => params.has(key)))) return null;
  const valid = id => localInviteId.test(id) || peerInviteId.test(id);
  if (ids.length && !valid(ids[0])) return null;
  const link = ids[0]?.toLowerCase();
  try {
    if (link) sessionStorage.setItem('pendingPlaygroupInvite', link);
    const pending = sessionStorage.getItem('pendingPlaygroupInvite');
    return valid(pending) ? pending : null;
  } catch {
    return link || null;
  }
})();
let inviteShown = false;
function groupAccount() {
  return (
    accountSession?.user?.verified &&
    accountSession.user.id === ACCOUNT_OWNER &&
    accountWorkspaceCurrent()
  );
}
function groupSharing(deck) {
  return groupAccount() && ['friends', 'public'].includes(deck.shareType);
}
function fillSharedDeckTile(tile, d, meta) {
  const id = d.coverId;
  const cover = id ? { image: `https://cards.scryfall.io/art_crop/front/${id[0]}/${id[1]}/${id}.jpg` } : null;
  const bracket = d.format?.toLowerCase() === 'commander' ? d.bracket : null;
  const format = fmtLabelOf(d.format) + (bracket ? ' · Bracket ' + bracket : '');
  tile.setAttribute('aria-label', [d.name, d.format, meta].filter(Boolean).join(' · '));
  const caption = meta ?? fmtLabelOf(d.format);
  tile.innerHTML = libraryTileArtHtml(null, cover, ICONS.decks) +
    deckTileBodyHtml(d.name, format, typeof d.colors === 'string' ? [...(d.colors || 'C')] : null, escapeHtml(caption),
      deckSharingIcon(d.shareType || (tile.classList.contains('public-deck') ? 'public' : 'friends')), '',
      bracket);
  const image = tile.querySelector('img');
  if (image) image.onerror = () => { image.hidden = true; };
}

function visibilityHtml(value = 'friends') {
  if (!groupAccount()) return '';
  return `<label class="pg-visibility">Share type<select id="deckShareType">
    ${['private', 'friends', 'public'].map((v) => `<option value="${v}" ${v === value ? 'selected' : ''}>${v[0].toUpperCase() + v.slice(1)}${v === 'public' ? ' · Anyone in Inspiration' : ''}</option>`).join('')}
  </select></label>`;
}
async function groupCall(op, data = {}) {
  if (!groupAccount()) throw Error('Sign in to use Playgroup.');
  const result = await fetch('/api/playgroup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': accountSession.csrf },
    body: JSON.stringify({ op, ...data, federation:'friends-v1' }),
  });
  if (!result.ok)
    throw Error(
      result.status === 503 ? 'The other Deckhand server is unavailable.'
        : result.status === 409 && data.handle?.endsWith('@deckhand') ? 'Friend request changed. Reopen Playgroup to refresh.'
        : result.status === 409 ? 'Offer changed. Review it before trying again.'
        : result.status === 422 ? 'A card is no longer available. Remove it from the offer.'
        : result.status === 404
        ? 'Unavailable. Check your friendship and deck sharing.'
        : result.status === 429
          ? 'Try again later.'
          : 'Could not complete the request.',
    );
  return result.json();
}
function playgroupUnseen(data) {
  return data.unseen ?? (data.pending + (data.trades||[]).filter(t=>t.incoming && t.state==='pending').length +
    data.notices.reduce((n, x) => n + x.count, 0));
}
function paintPlaygroupBell(button, count) {
  button.setAttribute('aria-label', count ? `Notifications, ${count} unseen` : 'Notifications');
  button.querySelector('.pg-badge').textContent = count || '';
}
function groupBadge() {
  const n = groupStatus?.count;
  return n && groupAccount() ? ' (' + n + ')' : '';
}
function playgroupRailIcon() {
  const count = groupAccount() && groupStatus?.count;
  return `<span class="pg-rail-icon">${groupIcon}<span class="pg-badge" aria-live="polite">${count || ''}</span></span>`;
}
function playgroupScreen() {
  if (document.getElementById('cardScannerOverlay')) return 'scan';
  if (tradeViewOpen() || document.querySelector('#pgSheet .friend-trade-status')) return 'trade';
  if (document.getElementById('pgSheet')) return 'group';
  if (state.screen === 'decklist') return state.builderTab === 'inspiration' ? 'inspiration' : 'edit';
  return ({decks:'decks', collection:'collection', search:'search', browse:'inspiration',
    life:'life', home:'news'})[state.screen] || 'browse';
}
async function refreshPlaygroup() {
  if (!groupAccount() || document.hidden) return;
  if (groupInvite && !inviteShown && !document.getElementById('pgSheet')) {
    inviteShown = true;
    openPlaygroup(false, groupInvite);
  }
  try {
    const screen = playgroupScreen();
    const deck = screen === 'edit' && getDeck(state.activeDeckId);
    const data = await groupCall('status', {screen,
      ...(deck?.shareType === 'friends' && {editingDeck:'deck:' + deck.id}),
      ...(document.getElementById('pgSheet') && {presence:'1'})});
    if (!groupStatus) queueDailyPush();
    if (openPlaygroupFromAlert) {
      openPlaygroupFromAlert = false;
      if (commentAlertToken || requestedTrade) {
        const url = new URL(location.href);
        url.searchParams.delete('tradeRequest');
        url.searchParams.delete('go');
        url.searchParams.delete('commentEvent');
        history.replaceState(history.state,'',url);
        if (commentAlertToken) void openCommentAlert(commentAlertToken);
      } else openPlaygroup();
    }
    const sheet = document.querySelector('#pgSheet');
    if (sheet && data.presence) {
      for (const row of sheet.querySelectorAll('[data-friend]'))
        updateFriendPresence(row, row.dataset.friend === data.me?.handle ? Date.now() : data.presence[row.dataset.friend], data.activities?.[row.dataset.friend]);
    }
    if (sheet && !sheet.querySelector('dialog[open], .pg-comments, .pg-profile:not([hidden]), .pg-actions,input:focus'))
      sheet.dispatchEvent(new CustomEvent('playgroup-status',{detail:data}));
    const count = playgroupUnseen(data);
    const bell = sheet?.querySelector('#pgBell');
    if (bell) paintPlaygroupBell(bell, count);
    const latest = data.notices.map(n=>n.target).filter(Boolean).sort((a,b)=>b.stamp-a.stamp)[0];
    if (latest && latest.token !== commentAlertToken && latest.stamp > (groupStatus?.events?.comments || 0)) {
      if (enabledSocialNotices().includes('comments')) {
        toast(latest.body);
        const box = document.getElementById('toast');
        const open = document.createElement('button');
        open.textContent = 'Open';
        open.className = 'pg-notice-link';
        open.onclick = () => {
          box.classList.remove('show');
          open.remove();
          closeOverlayThen(() => openCommentAlert(latest.token));
        };
        box.append(open);
      }
    } else if (!latest && count && groupStatus?.count !== count)
      toast('Playgroup · ' + count + (count === 1 ? ' new notification' : ' new notifications'));
    const changed = JSON.stringify(groupStatus?.trades) !== JSON.stringify(data.trades);
    groupStatus = { ...data, count };
    if (changed && tradeViewOpen()) paintTradeTabs();
    if (data.cancellation) showTradeCancellation(data.cancellation);
    else promptIncomingTrade(data.trades || []);
    const menuLabel = document.querySelector('#pgRow strong');
    if (menuLabel) menuLabel.textContent = 'Playgroup' + groupBadge();
    const rail = document.querySelector('[data-rail-page="playgroup"]');
    if (rail) {
      const badge = rail.querySelector('.pg-badge');
      if (badge && badge.textContent !== String(count || '')) badge.textContent = count || '';
      rail.setAttribute('aria-label', 'Open Playgroup' + groupBadge());
      rail.title = 'Playgroup' + groupBadge();
    }
    const handle = document.querySelector('#pgHandle');
    if (handle) handle.value = data.me.handle;
    const tabs = document.querySelector('.deck-workspace .builder-tabs');
    if (
      state.screen === 'decklist' &&
      state.builderTab === 'list' &&
      (tabs || cardPanelEnabled()) &&
      !document.querySelector('#deckTab-comments, #builderBody .pg-comments') &&
      groupSharing(getDeck(state.activeDeckId) || {})
    )
      render();
  } catch {}
}
setInterval(refreshPlaygroup, 10000);
document.addEventListener('visibilitychange',refreshPlaygroup);

function openAcceptedTrade(id) {
  function show() {
    if (!tradeViewOpen()) switchPage('trade');
    const page=document.querySelector('.trade-page');
    if (!page || page.dataset.room===id) return;
    paintTradeTabs();
    page.querySelectorAll('[data-trade-id]').forEach(button=>{
      if (button.dataset.tradeId===id) button.click();
    });
  }
  if (state.overlayStack.at(-1)?.id==='playgroup') closeOverlayThen(show);
  else show();
}

const dismissedCancellations = new Set();
function showTradeCancellation({room,name,declined}) {
  if (dismissedCancellations.has(room)) return;
  const dialog = document.getElementById('inAppConfirm');
  if (dialog?.dataset.tradeRequest === room) dialog.remove();
  else if (dialog || document.querySelector('dialog[open]')) return;
  if (requestedTrade === room) requestedTrade = null;
  const text = declined ? ' declined your trade request.' : ' cancelled the trade.';
  openInAppConfirm(name + text, async () => {
    dismissedCancellations.add(room);
    try {
      await groupCall('dismiss-trade-cancellation',{room});
      void refreshPlaygroup();
    } catch { dismissedCancellations.delete(room); }
  },{title:declined?'Trade declined':'Trade cancelled',icon:'trade',notice:true,backDismisses:true});
}

function promptIncomingTrade(rooms) {
  if (document.getElementById('inAppConfirm') || document.querySelector('dialog[open]')) return;
  const notification = requestedTrade;
  requestedTrade = null;
  const invite = rooms.find(t=>t.id===notification) || (!notification && enabledSocialNotices().includes('trades') &&
    rooms.find(t=>t.incoming && t.state==='pending' && !dismissedTrades.has(t.id)));
  if (!invite) {
    if (notification) toast('This trade request has expired.');
    return;
  }
  if (invite.state==='active') return openAcceptedTrade(invite.id);
  if (!invite.incoming || invite.state!=='pending') return;
  dismissedTrades.add(invite.id);
  openInAppConfirm(invite.name+' invited you to trade.',async accept=>{
    if (accept==null) return;
    try {
      const result=await groupCall('trade',{action:accept?'accept':'cancel',handle:invite.handle,
        room:invite.id,revision:invite.revision});
      await refreshPlaygroup();
      if (result.room.state==='active') openAcceptedTrade(invite.id);
    } catch (error) {
      toast(error.message);
      void refreshPlaygroup();
    }
  },{title:'Trade request',icon:'trade',ok:'Accept',cancel:'Decline',must:true,backDismisses:true});
  document.getElementById('inAppConfirm').dataset.tradeRequest=invite.id;
}
function groupTime(at) {
  return at ? new Date(at).toLocaleString() : '—';
}
function friendDate(stamp, utc = false) {
  if (!stamp || !Number.isFinite(new Date(stamp).getTime())) return '—';
  return new Date(stamp).toLocaleDateString('en-GB', { day:'2-digit', month:'long', year:'numeric', ...(utc && {timeZone:'UTC'}) });
}
function friendLastSeen(stamp) {
  const days = Math.floor((Date.now() - stamp) / 86400000);
  if (days === 1 && stamp) return 'yesterday';
  if (days >= 7 && days < 30 && stamp) return relativeTime.format(-Math.floor(days / 7), 'week');
  return relTime(stamp) || '—';
}
function playerAvatar(el, player) {
  el.textContent = Array.from(player.name || player.handle)[0]?.toUpperCase() || '?';
  if (!player.avatar) return;
  const image = new Image();
  image.alt = '';
  image.referrerPolicy = 'no-referrer';
  image.onerror = () => image.remove();
  image.src = player.avatar;
  el.append(image);
}
function updateFriendPresence(row, seen, activity) {
  const online = seen > 0 && Date.now() - seen < 120000;
  const dot = row.querySelector('.pg-presence');
  const unknown = row.dataset.peer && !seen;
  dot.hidden = !!unknown;
  if (unknown) {
    const label = row.querySelector('.pg-when');
    if (label) label.textContent = 'Status';
    row.querySelector('.pg-seen').textContent = label ? 'Not shared' : 'Status not shared';
    return;
  }
  dot.classList.toggle('online', online);
  dot.title = online ? 'Online' : 'Offline';
  dot.setAttribute('aria-label', dot.title);
  if (row.classList.contains('pg-trade')) return;
  row.querySelector('.pg-seen').textContent = row.classList.contains('pg-person')
    ? (online ? activity || 'Online' : 'Last online ' + friendLastSeen(seen))
    : online && activity ? activity : friendLastSeen(seen);
  const label = row.querySelector('.pg-when');
  if (label) label.textContent = online && activity ? 'Online' : 'Last online';
}
function openPlaygroup(folder = false, invite = '', tradePicker = false, direct = null) {
  if (!groupAccount()) return openAccountSheet();
  if (reusableDialog('pgSheet')) return;
  const root = document.createElement('div');
  root.id = 'pgSheet';
  const fullPage = folder;
  const playgroup = !folder && !tradePicker && !direct;
  root.className = fullPage ? 'overlay shared-with-me'
    : playgroup ? 'overlay playgroup-page' : 'deckpick-scrim card-transfer-backdrop';
  const heading = tradePicker ? 'Invite a friend' : folder ? 'Shared With Me' : 'Playgroup';
  root.innerHTML = fullPage ? `<div class="overlay-inner">
    ${appTitlebarHtml('topbar', `<button type="button" class="header-filter" id="pgClose" aria-label="Back to decks">${ICONS.back}</button>
      <h1>${heading}</h1>`)}
    <main class="pg-body"><div role="status">Loading…</div></main>
    ${cardPanelEnabled() ? '' : overlayNavHtml()}</div>`
    : `<section ${playgroup ? 'class="transfer-dialog" role="region"' : 'class="deckpick transfer-dialog" role="dialog" aria-modal="true"'} aria-label="${heading}">
    ${transferHeaderHtml(heading, '', 'pgClose', '', 'Close')}
    <div class="transfer-body pg-body"><div role="status">Loading…</div></div></section>${playgroup ? overlayNavHtml() : ''}`;
  let wantObserver;
  brSheetOpen(root, 'playgroup', () => wantObserver?.disconnect(), !!invite);
  if (playgroup) {
    root.dataset.playgroupTool = '';
    syncCardPanelLayout();
  }
  root.onclick = (event) => {
    if (event.target === root) brSheetClose('playgroup');
  };
  if (fullPage || playgroup) wireOverlayNav(root);
  else wireAppDialogKeys(root, () => brSheetClose('playgroup'));
  const close = root.querySelector('#pgClose');
  close.onclick = () => brSheetClose('playgroup');
  const body = root.querySelector('.pg-body');
  const button = groupButton;
  const section = title => groupSection(body,title);
  function userRow(container, p, actions) {
    const row = document.createElement('div');
    row.className = 'pg-row';
    row.innerHTML = `<span>${escapeHtml(p.nickname || p.name || p.handle)}</span>`;
    if (p.remote) {
      const id = document.createElement('small');
      id.textContent = p.handle;
      row.firstChild.append(document.createElement('br'), id);
    }
    for (const [text, op] of actions) button(row, text, () => load(op, { handle:p.handle, requestId:p.requestId }));
    container.append(row);
  }
  const headingBar = root.querySelector('.transfer-heading');
  let goBack = () => close.click();
  const panelBack = headingBar && button(headingBar, '', () => goBack(), 'pg-profile-back');
  function setHeading(title, back, label = 'Back', player = '') {
    if (!headingBar) return;
    const h2 = headingBar.querySelector('h2');
    h2.textContent = title;
    headingBar.querySelector('.pg-subtitle')?.remove();
    if (player) {
      const subtitle = document.createElement('p');
      subtitle.className = 'pg-subtitle';
      subtitle.textContent = player;
      h2.after(subtitle);
    }
    headingBar.querySelector('.pg-tools')?.remove();
    goBack = back || (() => close.click());
    panelBack.setAttribute('aria-label', label);
  }
  if (panelBack) {
    panelBack.innerHTML = ICONS.back;
    headingBar.prepend(panelBack);
    setHeading(heading);
  }
  (playgroup ? panelBack : close).focus({preventScroll:true});
  let listEvents = new AbortController();
  async function load(op = 'list', fields = {}) {
    listEvents.abort();
    listEvents = new AbortController();
    const data = await groupCall(op, fields);
    wantObserver?.disconnect();
    root.querySelector('#pgAdd, #pgActions')?.remove();
    setHeading(heading);
    body.replaceChildren();
    if (tradePicker) {
      data.friends = data.friends.filter(p=>!p.remote);
      const picker = section('Playgroup');
      const info = document.createElement('small');
      info.textContent = data.friends.length
        ? 'Each player adds their own cards. Your personal draft stays separate.'
        : 'Add a friend in Playgroup to start a shared trade.';
      picker.append(info);
      for (const friend of data.friends) {
        const room = data.trades?.find(t => t.handle === friend.handle);
        button(picker, (friend.nickname || friend.name || friend.handle) + (room ? ' · Open trade' : ' · Invite'),
          () => openTrade(friend, room));
      }
      return;
    }
    function playerButton(p, own = false, trade = null) {
      const row = document.createElement('button');
      row.className = trade ? 'pg-trade' : own ? 'pg-self' : 'pg-toggle pg-person';
      if (!own) row.dataset.friend = p.handle;
      if (p.remote) row.dataset.peer = '1';
      const name = p.nickname || p.name || p.handle;
      row.innerHTML = `<span class="pg-initial" aria-hidden="true"></span>
        <span class="pg-person-text"><strong>${escapeHtml(name)}<i class="pg-presence" role="img"></i></strong>
        <small class="${trade ? 'pg-offer' : 'pg-seen'}"></small></span><span aria-hidden="true">›</span>`;
      playerAvatar(row.querySelector('.pg-initial'), p);
      if (trade) {
        const cents = trade.differenceCents;
        const value = cents == null ? '—' :
          (cents > 0 ? '+' : cents < 0 ? '−' : '') + '€' + (Math.abs(cents) / 100).toFixed(2);
        row.querySelector('.pg-offer').textContent =
          `Give ${trade.giveCount} · Receive ${trade.receiveCount} · Difference ${value}`;
        updateFriendPresence(row, p.seen, p.activityLabel);
      } else if (own) {
        row.querySelector('.pg-presence').remove();
        row.querySelector('.pg-seen').textContent = 'My Profile';
      } else updateFriendPresence(row, p.seen, p.activityLabel);
      body.append(row);
      return row;
    }
    if (!folder) {
      const tools = document.createElement('div');
      tools.className = 'pg-tools';
      close.before(tools);
      const bell = button(tools, '', () => showNotifications(data), 'transfer-close');
      bell.id = 'pgBell';
      bell.innerHTML = `<span class="pg-rail-icon">${ICONS.bell}<span class="pg-badge"></span></span>`;
      paintPlaygroupBell(bell, playgroupUnseen(data));
      if (data.me) playerButton(data.me, true).onclick = () => showProfile(data.me, null, true);
      const activeTrades = (data.trades || []).filter(t => t.state === 'active');
      if (activeTrades.length) {
        body.insertAdjacentHTML('beforeend', `<h3 class="pg-friends-title">Open trades · ${activeTrades.length}</h3>`);
        for (const trade of activeTrades) {
          const friend = data.friends.find(p => p.handle === trade.handle) || trade;
          playerButton(friend, false, trade).onclick = () => openTrade(friend, trade);
        }
      }
      const add = section('Add friends');
      add.insertAdjacentHTML(
        'beforeend',
        '<form class="pg-row"><input required maxlength="50" placeholder="User id or username" aria-label="User id or username"><button class="primary-btn">Find</button></form><div class="pg-results"></div>',
      );
      const note = document.createElement('small');
      note.textContent = data.me.handle + '@mtgdeckhand · Complete 16-digit hex IDs are also checked on @deckhand. Names stay local.';
      add.append(note);
      const result = add.querySelector('.pg-results');
      if (invite) {
        result.insertAdjacentHTML('afterend', peerShareLink(invite));
        const peerLink = add.querySelector('.peer-share-link');
        const input = add.querySelector('input');
        if (peerLink) input.oninput = () => { peerLink.hidden = input.value !== groupInvite; };
      }
      const search = async () => {
        const query = add.querySelector('input').value.trim().replace(/^@/, '');
        if (query.toLowerCase() === data.me.handle.toLowerCase()) {
          result.textContent = 'This is your User id.';
          return;
        }
        const { matches, unavailable } = await groupCall('search', { query });
        if (query !== add.querySelector('input').value.trim().replace(/^@/, '')) return;
        result.textContent = unavailable?.length ? 'Couldn’t check @deckhand. Try again later.' : matches.length ? '' : 'No player found.';
        for (const p of matches) {
          const inList = (list) => list.some((f) => f.handle === p.handle);
          if (inList(data.friends) || inList(data.outgoing))
            result.append(document.createTextNode((p.remote ? p.handle + ' · ' : '') + 'Already connected or requested.'));
          else
            userRow(
              result,
              data.incoming.find(f=>f.handle===p.handle) || p,
              inList(data.incoming) ? [['Accept', 'accept']] : [['Add', 'request']],
            );
        }
      };
      add.querySelector('form').onsubmit = (e) => {
        e.preventDefault();
        search().catch((e) => toast(e.message));
      };
      button(add, 'Copy invitation link · ' + data.me.handle, async () => {
        const link = location.origin + '/share?invite=' + data.me.handle;
        try {
          await navigator.clipboard.writeText(link);
          toast('Invitation copied.');
        } catch {
          window.prompt('Copy invitation link', link);
        }
      });
      if (data.friends.length || data.incoming.length || data.outgoing.length) {
        const dialog = document.createElement('dialog');
        dialog.className = 'pg-add-dialog';
        dialog.setAttribute('aria-label', 'Add friends');
        dialog.onkeydown = event => event.stopPropagation();
        dialog.append(add);
        button(add, 'Close', () => dialog.close());
        body.append(dialog);
        const plus = button(tools, '+', () => {
          dialog.showModal();
          add.querySelector('input').focus();
        }, 'transfer-close');
        plus.id = 'pgAdd';
        plus.setAttribute('aria-label', 'Add friends');

        if (invite) dialog.showModal();
      }
      if (invite) {
        add.querySelector('input').value = invite;
        try {
          sessionStorage.removeItem('pendingPlaygroupInvite');
          const url = new URL(location.href);
          url.searchParams.delete('invite');
          history.replaceState(history.state, '', url);
        } catch {}
        invite = '';
        await search().catch(e => { result.textContent = e.message; });
      }
      if (data.incoming.length) {
        const box = section('Friend requests');
        data.incoming.forEach((p) =>
          userRow(box, p, [
            ['Accept', 'accept'],
            ['Decline', 'remove'],
          ]),
        );
      }
      if (data.outgoing.length) {
        const box = section('Sent requests');
        data.outgoing.forEach((p) => userRow(box, p, [['Cancel', 'remove']]));
      }
    }
    if (!folder) {
      // Only replace an idle list. A live trade polls its own revision separately.
      if (data.unavailable?.length) body.insertAdjacentHTML('beforeend','<small>Peer connection pending. Some changes may take longer.</small>');
      const snapshot = d => JSON.stringify([d.pending,d.trades,d.notices,d.remoteRevision,d.unavailable]);
      const changed = event => {
        if (snapshot(data) !== snapshot(event.detail)) {
          root.removeEventListener('playgroup-status',changed);
          load().catch(e=>toast(e.message));
        }
      };
      root.addEventListener('playgroup-status',changed,{signal:listEvents.signal});
    }
    const pendingTrades = (data.trades || []).filter(t => t.state === 'pending');
    if (!folder && pendingTrades.length) {
      const requests = section('Trade requests');
      for (const t of pendingTrades) {
        const label = t.incoming ? 'Trade request' : 'Request sent';
        button(requests,t.name+' · '+label,()=>openTrade(t,t));
      }
    }
    const people = data.friends.filter((p) => !folder || p.decks.length);
    if (!people.length) {
      const empty = section(folder ? 'No decks shared yet' : 'Your friends will appear here.');
      if (folder) button(empty, 'Go to Playgroup', () => closeOverlayThen(() => openPlaygroup()), 'primary-btn');
    }
    if (!folder && people.length)
      body.insertAdjacentHTML('beforeend', `<h3 class="pg-friends-title">Friends · ${people.length}</h3>`);
    for (const p of people) {
      if (folder) {
        deckCategory(body, p, p.nickname || p.name || p.handle);
        continue;
      }
      const row = playerButton(p);
      const trade = data.trades?.find(t => t.handle === p.handle);
      const options = pointer => openTileMenu(row, [
        ...(p.remote ? [] : [
        {label:mIco('trade')+(trade ? 'Open trade' : 'Request trade'), fn:()=>openTrade(p,trade)},
        {label:mIco('heart')+'View Wants', fn:()=>viewWants(p).catch(e=>toast(e.message))},
        ]),
        {label:ICONS.edit+(p.nickname ? 'Edit nickname' : 'Add nickname'), fn:()=>editNickname(p)},
        {label:mIco('trash')+'Remove friend', danger:true, fn:()=>removeFriend(p)},
      ], pointer || {});
      wireLibraryTile(row, options, () => {
        showProfile(p,trade);
        if (!p.remote || p.joined) return;
        const banner = body.querySelector('.pg-banner');
        groupCall('profile',{handle:p.handle,requestId:p.requestId}).then(({profile})=>{
          Object.assign(p,profile);
          if (banner.isConnected) showProfile(p,trade);
        }).catch(()=>{
          if (banner.isConnected) banner.querySelector('.pg-seen').textContent = 'Unavailable';
        });
      }, true);
      row.onkeydown = event => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault();
          options();
        }
      };
    }
    refreshPlaygroup();
  }

  function editNickname(p, back) {
    openInAppPrompt('Nickname for ' + (p.name || p.handle), 'Only visible to you', p.nickname || '', async value => {
      if (value === null) return;
      try {
        const result = await groupCall('friend-nickname', {handle:p.handle, requestId:p.requestId, nickname:value.trim()});
        p.nickname = result.nickname;
        if (root.isConnected) back ? back() : await load();
      } catch (e) { toast(e.message); }
    }, {maxLength:40,confirmLabel:'Save'});
    const input = document.getElementById('iapInput');
    input.maxLength = 40;
    const hint = document.createElement('small');
    hint.textContent = 'Only visible to you. Leave blank to clear.';
    input.after(hint);
  }
  function removeFriend(p) {
    openInAppConfirm('Remove ' + (p.nickname || p.name || p.handle) + ' from your playgroup?', yes => {
      if (yes) load('remove', {handle:p.handle,requestId:p.requestId}).catch(e=>toast(e.message));
    }, {ok:'Remove', danger:true});
  }
  async function showNotifications(data) {
    listEvents.abort();
    setHeading('Notifications', () => load(), 'Back to Playgroup');
    body.replaceChildren();
    button(body,'‹ Back to Playgroup',()=>load(),'pg-return');
    const page = document.createElement('div');
    page.className = 'pg-notifications';
    page.textContent = 'Loading…';
    body.append(page);
    body.scrollTop = 0;
    let notifications;
    try {
      ({notifications} = await groupCall('notifications'));
    } catch (e) {
      page.textContent = e.message;
      button(page, 'Retry', () => showNotifications(data));
      return;
    }
    if (!page.isConnected) return;
    page.textContent = notifications.length ? '' : 'No notifications yet.';
    for (const note of notifications) {
      if (page.childElementCount) page.append(document.createElement('hr'));
      const row = button(page, '', () => {
        if (note.target) return closeOverlayThen(() => openCommentAlert(note.target.token));
        if (note.deck) {
          const deck = getDeck(note.deck.slice(5));
          if (!deck) return toast('This deck is no longer available.');
          return closeOverlayThen(() => openDeck(deck.id,true));
        }
        const trade = note.room && data.trades?.find(t => t.id === note.room);
        if (trade) return openTrade(trade,trade);
        const friend = data.friends.find(p => p.handle === note.handle);
        if (friend) return showProfile(friend, data.trades?.find(t => t.handle === friend.handle));
        return load();
      }, 'pg-notification');
      row.classList.toggle('unseen', note.unseen);
      const icon = note.kind.includes('like') ? ICONS.heart : note.room ? ICONS.trade : note.target ? ICONS.bell : groupIcon;
      row.innerHTML = `<span aria-hidden="true">${icon}</span><span>${escapeHtml(note.body)}
        <small>${note.unseen ? 'New · ' : ''}${escapeHtml(relTime(note.stamp))}</small></span>`;
    }
    if (notifications.some(n => n.unseen)) {
      await groupCall('seen-notifications', {through:notifications[0].sequence});
      void refreshPlaygroup();
    }
  }
  async function viewWants(p, back, own = false) {
    const {wants, wantLists = []} = await groupCall('wants', {handle:p.handle});
    if (root.isConnected) showProfileCards(p.nickname || p.name || p.handle, wants, back, own, wantLists);
  }
  function deckCategory(parent, p, title) {
    const box = document.createElement('section');
    box.className = 'pg-category';
    box.innerHTML = `<button class="pg-toggle" aria-expanded="true">${escapeHtml(title)} · ${p.decks.length} ${ICONS.chevDown || '⌄'}</button>
      <div class="deck-grid"></div>`;
    parent.append(box);
    const grid = box.lastElementChild;
    const toggle = box.firstElementChild;
    toggle.onclick = () => {
      grid.hidden = !grid.hidden;
      toggle.setAttribute('aria-expanded', String(!grid.hidden));
    };
    if (!p.decks.length) grid.innerHTML = '<small>No shared decks yet</small>';
    for (const d of p.decks) {
      const tile = button(grid, d.name + ' · ' + d.format, async () => {
        const target = {handle:p.handle, deck:d.id};
        const {payload} = await groupCall('deck', target);
        if (!root.isConnected) return;
        if (fullPage) openSharedDeck(payload, tile, target);
        else closeOverlayThen(() => openSharedDeck(payload, null, target));
      }, 'deck-tile library-tile');
      fillSharedDeckTile(tile, d, folder ? (d.edited ? relTime(d.edited) : '') : null);
    }
  }
  function showConnections(player, updateCount) {
    const dialog = document.createElement('dialog');
    dialog.className = 'pg-add-dialog pg-connections';
    dialog.onkeydown = event => event.stopPropagation();
    dialog.onclose = () => dialog.remove();
    const title = (player.name || player.handle) + '’s friends';
    dialog.setAttribute('aria-label', title);
    const panel = groupSection(dialog, title);
    const message = document.createElement('small');
    message.setAttribute('role','status');
    const list = document.createElement('div');
    list.className = 'pg-connections-list';
    panel.append(message,list);
    button(panel, 'Close', () => dialog.close());
    body.append(dialog);
    dialog.showModal();

    function drawAction(row, person) {
      const status = person.status;
      if (status !== 'available' && status !== 'incoming') {
        const label = document.createElement('small');
        label.textContent = {self:'You', friend:'Friends', outgoing:'Request sent'}[status] || '';
        row.append(label);
        return;
      }
      const accept = status === 'incoming';
      const action = button(row, accept ? 'Accept' : 'Add friend', async () => {
        message.textContent = '';
        try {
          const result = await groupCall(accept ? 'accept' : 'request', {
            handle:person.handle, ...(accept && person.requestId && {requestId:person.requestId}),
          });
          const matches = p => p.handle === person.handle;
          person.status = result.friends.some(matches) ? 'friend' :
            result.incoming.some(matches) ? 'incoming' : 'outgoing';
          action.remove();
          drawAction(row, person);
          void refreshPlaygroup();
        } catch (e) { message.textContent = e.message; }
      });
    }
    async function fetchFriends() {
      list.replaceChildren();
      message.textContent = 'Loading friends…';
      try {
        const {connections} = await groupCall('connections', {handle:player.handle});
        if (!dialog.open) return;
        updateCount(connections.length);
        message.textContent = connections.length ? '' : 'No friends yet.';
        for (const person of connections) {
          const row = document.createElement('div');
          row.className = 'pg-row';
          const name = document.createElement('span');
          name.textContent = person.name;
          if (!person.remote && person.name !== person.handle) {
            const handle = document.createElement('small');
            handle.textContent = person.handle;
            name.append(handle);
          }
          row.append(name);
          drawAction(row,person);
          list.append(row);
        }
      } catch (e) {
        message.textContent = e.message;
        button(list, 'Retry', fetchFriends);
      }
    }
    void fetchFriends();
  }
  function showProfile(p, trade, own = false) {
    listEvents.abort();
    wantObserver?.disconnect();
    root.querySelector('#pgAdd, #pgActions')?.remove();
    body.replaceChildren();
    setHeading(own ? 'My Profile' : 'Profile', () => load(), 'Back to Playgroup');
    const profile = document.createElement('div');
    profile.className = 'pg-profile';
    body.append(profile);
    // The server returns only shared decks, newest edits first.
    p.decks ??= [];
    const latest = p.decks[0];
    const id = p.banner || (p.remote && p.avatarId) || p.decks.find(d=>d.commanderId)?.commanderId || p.decks.find(d=>d.coverId)?.coverId;
    profile.innerHTML = `<section class="pg-banner">
      <div class="pg-profile-name"><span class="pg-initial" aria-hidden="true"></span><h3>${escapeHtml(p.nickname || p.name || p.handle)}<i class="pg-presence" role="img"></i></h3></div>
      <dl>
        ${p.nickname ? `<dt>Username</dt><dd>${escapeHtml(p.name)}</dd>` : ''}
        ${p.joined ? `<dt>Joined</dt><dd>${friendDate(p.joined,p.remote)}</dd>` : ''}
        <dt class="pg-when">Last online</dt><dd class="pg-seen"></dd>
        ${p.remote ? '' : `<dt>Last edited deck</dt><dd>${escapeHtml(latest?.name || '—')}</dd>`}
      </dl>
    </section>`;
    const banner = profile.querySelector('.pg-banner');
    banner.dataset.friend = p.handle;
    if (p.remote) banner.dataset.peer = '1';
    playerAvatar(banner.querySelector('.pg-initial'), p);
    if (id) {
      const image = new Image();
      image.alt = '';
      image.src = `https://cards.scryfall.io/art_crop/front/${id[0]}/${id[1]}/${id}.jpg`;
      image.onerror = () => image.remove();
      banner.prepend(image);
    }
    updateFriendPresence(banner, Math.max(p.seen || 0, groupStatus?.presence?.[p.handle] || 0), groupStatus?.activities?.[p.handle] || p.activityLabel);
    const more = button(headingBar, '', showActions, 'transfer-close');
    more.id = 'pgActions';
    more.setAttribute('aria-label','Profile actions');
    more.innerHTML = ICONS.dots;
    root.querySelector('#pgClose').before(more);
    if (!p.remote) deckCategory(profile, p, 'Shared decks');
    body.scrollTop = 0;

    function showActions() {
      more.remove();
      body.replaceChildren();
      body.scrollTop = 0;
      const back = () => showProfile(p, trade, own);
      setHeading('Profile actions', back, 'Back to profile', p.nickname || p.name || p.handle);
      button(body, '‹ Back to profile', back, 'pg-return');
      const actions = section(p.nickname || p.name || p.handle);
      actions.classList.add('pg-actions');
      function action(label, icon, fn, detail = '') {
        const row = button(actions, '', fn, 'pg-action');
        row.setAttribute('aria-label', label);
        row.innerHTML = `<span class="hub-icon" aria-hidden="true">${icon}</span>
          <span class="hub-copy"><strong>${escapeHtml(label)}</strong>${detail ? `<small>${detail}</small>` : ''}</span>`;
        if (detail) row.insertAdjacentHTML('beforeend','<span class="hub-arrow" aria-hidden="true">›</span>');
        return row;
      }
      function artwork(avatar) {
        const selected = avatar ? p.avatarId : p.banner;
        openLibraryCoverPicker({title:avatar ? 'My Profile' : 'Profile banner', avatar, cards:[],
          extras:avatar ? (p.avatarOptions || []).map(({id,name}) => ({id,name,image_uris:{
            art_crop:`https://cards.scryfall.io/art_crop/front/${id[0]}/${id[1]}/${id}.jpg`,
          }})) : [], selected:selected ? {key:selected} : null,
          refresh:false, async onSelect(cover) {
            const printing = cover ? [cover.image,cover.key].join(' ').match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i)?.[0] : '';
            if (cover && !printing) return toast('Choose artwork from a card with a known printing.');
            try {
              const result = await groupCall(avatar ? 'profile-avatar' : 'profile-art', {handle:p.handle,printing});
              if (avatar) { p.avatar = result.avatar; p.avatarId = printing; }
              else p.banner = printing;
              if (actions.isConnected) back();
            } catch (e) { toast(e.message); }
          },
        });
      }
      if (own) {
        action('Change avatar', ICONS.image, () => artwork(true), 'Choose card art or restore your default avatar');
        action('Change banner art', ICONS.image, () => artwork(false), 'Choose artwork or restore the automatic banner');
      } else action(p.nickname ? 'Edit nickname' : 'Add nickname', ICONS.edit, () => editNickname(p, back), 'Only visible to you');
      if (p.remote) {
        action('Remove friend', ICONS.trash, () => removeFriend(p)).classList.add('pg-remove');
        return;
      }
      action('View wants', ICONS.heart, () => viewWants(p,back,own), 'Wanted cards');
      action('View binders', ICONS.binder, async () => {
        const {binders,binderCards} = await groupCall('binders', {handle:p.handle});
        if (actions.isConnected) showBinderGallery(p.nickname || p.name || p.handle, binderCards, back, binders);
      }, 'Binders shared with friends');
      if (!own) action(trade ? 'Open trade' : 'Request trade', ICONS.trade, () => openTrade(p,trade), 'Trade cards with this player');
      const friends = action('View friends', groupIcon, () => showConnections(p,updateCount), 'Friends');
      const count = friends.querySelector('small');
      count.className = 'pg-friend-count';
      function updateCount(n) {
        p.friendCount = n;
        count.textContent = n === 1 ? '1 friend' : n + ' friends';
      }
      updateCount(p.friendCount ?? 0);
      if (!own) action('Remove friend', ICONS.trash, () => removeFriend(p)).classList.add('pg-remove');
    }
  }
  function showBinderGallery(name, rows, back, binders) {
    listEvents.abort();
    wantObserver?.disconnect();
    root.querySelector('#pgAdd, #pgActions')?.remove();
    body.replaceChildren();
    button(body, '‹ Back to profile', back, 'pg-return');
    setHeading('Binders', back, 'Back to profile', name);
    const page = section('Binders');
    page.classList.add('pg-wants', 'pg-category');
    const subtitle = document.createElement('small');
    subtitle.textContent = name;
    page.append(subtitle);
    body.scrollTop = 0;
    if (!binders.length) {
      page.insertAdjacentHTML('beforeend', '<small>No shared binders.</small>');
      return;
    }
    const grid = document.createElement('div');
    grid.className = 'deck-grid';
    page.append(grid);
    const groups = new Map(binders.map(b => [b.id, []]));
    for (const card of rows) {
      for (const id of card.listIds || []) groups.get(id)?.push(card);
    }
    for (const binder of [{name:'All binders'}, ...binders]) {
      const cards = binder.id ? groups.get(binder.id) : rows;
      const qty = cards.reduce((sum,c) => sum + c.qty, 0);
      const tile = button(grid, binder.name, () => {
        const scroll = body.scrollTop;
        showProfileCards(name, cards, () => {
          showBinderGallery(name, rows, back, binders);
          body.scrollTop = scroll;
        }, true, [], binder.name);
      }, 'binder-tile library-tile');
      const id = binder.coverId || cards.find(c => /^[0-9a-f-]{36}$/i.test(c.printing))?.printing;
      const cover = id ? {image:`https://cards.scryfall.io/art_crop/front/${id[0]}/${id[1]}/${id}.jpg`} : null;
      tile.innerHTML = libraryTileArtHtml(null, cover, ICONS.binder) +
        `<span class="library-tile-body"><span class="library-tile-heading">
          <span class="folder-name">${escapeHtml(binder.name)}</span>
          <span class="folder-sub">${qty} ${qty === 1 ? 'card' : 'cards'}</span>
        </span></span>`;
      const image = tile.querySelector('img');
      if (image) image.onerror = () => { image.hidden = true; };
      else if (cards.length) bulkCardByName(cards[0].name).then(card => {
        if (tile.isConnected && card?.id)
          tile.querySelector('.library-tile-placeholder').outerHTML =
            libraryTileArtHtml(bulkToCardish(card), null, ICONS.binder);
      }).catch(() => {});
    }
  }
  function showProfileCards(name, rows, back, own, lists, binderName = '') {
    wantObserver?.disconnect();
    listEvents.abort();
    root.querySelector('#pgAdd, #pgActions')?.remove();
    body.replaceChildren();
    const label = binderName ? 'Back to binders' : back ? 'Back to profile' : 'Back to Playgroup';
    const parent = back || (() => load());
    button(body, '‹ ' + label, parent, 'pg-return');
    const title = binderName || 'Wants';
    setHeading(title, parent, label, name);
    const page = section(title);
    const emptyLabel = binderName ? 'No cards in this binder.' : 'No cards wanted.';
    const subtitle = document.createElement('small');
    subtitle.textContent = name;
    page.append(subtitle);
    page.classList.add('pg-wants', 'wants-page');
    page.insertAdjacentHTML('beforeend', `<div class="pg-card-controls">
      <div class="pg-row pg-want-search">
        <div class="pg-search-pill">
          <span class="pg-search-symbol" aria-hidden="true">${ICONS.search}</span>
          <input type="search" aria-label="Search ${binderName ? "binder" : title}" placeholder="Search ${binderName ? "binder" : title}…">
          <button type="button" class="pg-search-clear" aria-label="Clear search" hidden>${ICONS.close}</button>
          ${binderName ? `<button type="button" class="ghost-btn pg-binder-filter" aria-label="Filter binder" aria-expanded="false">${ICONS.filter}</button>
          <button type="button" class="ghost-btn pg-binder-sort" aria-label="Sort binder">${SORT_ICON}</button>` : ''}
        </div>
        ${lists.length ? `<label class="pg-list-picker"><span>Want list</span>
          <select aria-label="Want list" data-nsel="native"><option value="">All wants</option></select></label>` : ''}
      </div>
      ${binderName ? `<div class="pg-row pg-binder-filters" hidden>
        <select data-nsel="native" aria-label="Finish"><option value="">All finishes</option><option value="foil">Foil</option><option value="regular">Regular</option></select>
        <select data-nsel="native" aria-label="Card type" hidden><option value="">All types</option>
          ${['Artifact','Battle','Creature','Enchantment','Instant','Land','Planeswalker','Sorcery'].map(t => '<option>'+t+'</option>').join('')}</select>
        <select data-nsel="native" aria-label="Color identity" hidden><option value="">All colors</option>
          ${['White','Blue','Black','Red','Green','Colorless'].map((c,i) => `<option value="${'WUBRGC'[i]}">${c}</option>`).join('')}</select>
        <button type="button" class="ghost-btn">Reset</button>
      </div>` : ''}
      ${own || binderName || !rows.length ? '' : '<small class="pg-spare-hint">✓ Spare copy in your collection</small>'}
      </div>
      <div class="pg-want-grid"></div>
      <small class="pg-wants-empty"></small>`);
    const select = page.querySelector('.pg-want-search select');
    for (const list of lists) select.add(new Option(list.name, list.id));
    const grid = page.querySelector('.pg-want-grid');
    rows = [...rows].sort((a,b) => a.name.localeCompare(b.name));
    grid.innerHTML = rows.map(c => {
      const id = c.printing;
      const img = /^[0-9a-f-]{36}$/i.test(id) ? `https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg` : '';
      return wantsTileHtml({ ...c, img }, false, true);
    }).join('');
    const tiles = Array.from(grid.children);
    wantObserver = new IntersectionObserver(async (entries, observer) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const img = entry.target;
        observer.unobserve(img);
        const card = await wantCardFor(img.alt);
        if (card && img.isConnected) img.src = cardImageMed(card);
      }
    });
    grid.querySelectorAll('img:not([src])').forEach(img => wantObserver.observe(img));
    grid.onclick = event => {
      const img = event.target.closest('button')?.querySelector('img');
      if (img?.src) showPreview(img.src, false, { quickClose: true, alt: img.alt });
    };
    const search = page.querySelector('input');
    const clear = page.querySelector('.pg-search-clear');
    clear.onclick = () => { search.value = ''; filter(); search.focus(); };
    const empty = page.querySelector('.pg-wants-empty');
    const filters = page.querySelector('.pg-binder-filters');
    const filterButton = page.querySelector('.pg-binder-filter');
    const sortButton = page.querySelector('.pg-binder-sort');
    let sort = 'name', direction = 'asc';
    const facts = c => _bulkIdx?.byName.get(c.name.toLowerCase());
    const filter = () => {
      const query = playingNameKey(search.value);
      clear.hidden = !search.value;
      const id = select?.value;
      const finish = filters?.querySelector('[aria-label="Finish"]').value;
      const type = filters?.querySelector('[aria-label="Card type"]').value;
      const color = filters?.querySelector('[aria-label="Color identity"]').value;
      const active = !!(finish || type || color);
      filterButton?.classList.toggle('active', active);
      tiles.forEach((tile,i) => {
        const c = rows[i];
        tile.hidden = !!(id && !c.listIds?.includes(id)) || !playingNameKey(c.name).includes(query) ||
          !!(finish && c.foil !== (finish === 'foil')) ||
          !!(type && !facts(c)?.tl?.includes(type)) ||
          !!(color && (!facts(c) || (color === 'C' ? !!facts(c).ci : !facts(c).ci?.includes(color))));
      });
      empty.textContent = tiles.some(tile => !tile.hidden) ? '' : query || active ? 'No matching cards.' : emptyLabel;
    };
    if (binderName) {
      const order = () => {
        const sign = direction === 'asc' ? 1 : -1;
        const value = c => sort === 'qty' ? c.qty : facts(c)?.mv;
        const indices = rows.map((_,i) => i).sort((i,j) => {
          const a = rows[i], b = rows[j];
          const byName = a.name.localeCompare(b.name);
          if (sort === 'name') return sign * byName;
          const x = value(a), y = value(b);
          if ((x == null) !== (y == null)) return x == null ? 1 : -1;
          return sign * (x - y) || byName;
        });
        grid.replaceChildren(...indices.map(i => tiles[i]));
      };
      sortButton.onclick = () => openCardSortMenu(sortButton, [
        ['name','asc','Name A → Z'], ['name','desc','Name Z → A'],
        ['qty','desc','Most copies'], ['qty','asc','Fewest copies'],
        ...(_bulkIdx ? [['mv','asc','Mana value: low → high'], ['mv','desc','Mana value: high → low']] : []),
      ], sort, direction, (key,dir) => {
        sort = key;
        direction = dir;
        sortButton.classList.toggle('active', key !== 'name' || dir !== 'asc');
        order();
      });
      filterButton.onclick = () => {
        filters.hidden = !filters.hidden;
        filterButton.setAttribute('aria-expanded', String(!filters.hidden));
      };
      filters.onchange = filter;
      filters.querySelector('button').onclick = () => {
        filters.querySelectorAll('select').forEach(field => field.value = '');
        filter();
      };
      bulkIndexReady().then(index => {
        if (index && page.isConnected) filters.querySelectorAll('[hidden]').forEach(field => field.hidden = false);
      }).catch(() => {});
    }
    search.oninput = filter;
    if (select) select.onchange = filter;
    filter();
    body.scrollTop = 0;
  }
  function openTrade(player, invite) {
    listEvents.abort();
    root.querySelector('#pgAdd, #pgActions')?.remove();
    const heading=root.querySelector('.transfer-heading h2');
    const subtitle=document.createElement('p');
    if (heading) {
      setHeading('Trade');
      subtitle.textContent=player.name || player.handle;
      heading.after(subtitle);
    }
    showFriendOffer(body,player,invite,null,tradePicker ? 'Back to friends' : 'Back to Playgroup',()=>{
      if(heading)heading.textContent=tradePicker?'Invite a friend':'Playgroup';
      subtitle.remove();
      load();
    });
  }
  if (direct) openTrade(direct.player,direct.invite);
  else load().catch((e) => (body.textContent = e.message));
}
function groupButton(parent, text, fn, style = 'ghost-btn') {
  const el = document.createElement('button');
  el.className = style;
  el.textContent = text;
  el.onclick = async () => {
    el.disabled = true;
    try {
      await fn();
    } catch (e) {
      toast(e.message);
    } finally {
      el.disabled = false;
    }
  };
  parent.append(el);
  return el;
}
function groupSection(body,title) {
  const box = document.createElement('section');
  box.className = 'pg-box';
  box.innerHTML = '<strong>' + escapeHtml(title) + '</strong>';
  body.append(box);
  return box;
}
function showFriendOffer(body,player,invite,footer,label,back) {
  const button = groupButton;
  const section = title => groupSection(body,title);
  body.replaceChildren();
  const top = section('');
  top.className='friend-trade-status';
  top.replaceChildren();
  if (back) button(top,label,back);
  const status = document.createElement('small');
  status.setAttribute('role','status');
  top.append(status);
  const offer = section('Loading…');
  const picker = section('Your available cards');
  picker.hidden = true;
  let room, busy = false, refresh;
  const start = invite ? 'view' : 'request';
  async function send(action, record, poll=false, extra={}) {
    // A background poll must not swallow a tap. Never apply the action to a
    // newer offer the player hasn't reviewed.
    if (!poll && refresh) {
      const revision = room?.revision;
      await refresh.catch(() => {});
      if (revision !== room?.revision) {
        status.textContent = 'Offer changed. Please review it again.';
        return;
      }
    }
    if (busy || !top.isConnected) return;
    busy = true;
    try {
      const request = groupCall('trade',{action, record, handle:player.handle,
        room:room?.id || invite?.id,revision:room?.revision,...extra});
      if (poll) refresh = request;
      const reply = await request;
      if (!top.isConnected) {
        if (!poll) void refreshPlaygroup();
        return;
      }
      if (!poll || status.dataset.offline) status.textContent = '';
      delete status.dataset.offline;
      const previousState=room?.state;
      const changed = room?.revision !== reply.room.revision;
      room = reply.room;
      if (changed) {
        if (!footer && room.state==='active' && state.overlayStack.at(-1)?.id==='playgroup') {
          await refreshPlaygroup();
          if (top.isConnected && openTradeRooms().some(t=>t.id===room.id)) {
            openAcceptedTrade(room.id);
            return;
          }
        } else if (room.state!==previousState) void refreshPlaygroup();
        draw();
        if (room.state==='completed') void syncRun('friend-trade');
      }
      if (reply.stock) choose(reply.stock,record);
      if (action==='add' || room.state!=='active') picker.hidden = true;
    } catch (e) {
      status.textContent = e.message;
      if (poll) status.dataset.offline = '1';
      if (!room) {
        offer.replaceChildren();
        if (footer) footer.replaceChildren();
        button(offer,'Retry',()=>send(start));
      }
    } finally { busy = false; refresh = null; }
  }
  function row(box,card,qty) {
    const line = document.createElement('div');
    line.className = 'pg-row';
    if (card.img) {
      const img = document.createElement('img');
      img.width = 42;
      img.loading = 'lazy';
      img.src = card.img;
      line.append(img);
    }
    const text = document.createElement('span');
    text.textContent = qty+' × '+card.name;
    const meta = document.createElement('small');
    meta.textContent = [card.set?.toUpperCase(),card.cn,card.foil?'Foil':'',card.condition,card.external?'Outside collection':'',card.eur?'€'+card.eur.toFixed(2):''].filter(Boolean).join(' · ');
    text.append(meta);
    line.append(text);
    box.append(line);
    return line;
  }
  async function changeOfferedCard(card,anchor,revision) {
    const current=()=>top.isConnected && room.revision===revision;
    if (!current()) return toast('Offer changed. Please review it again.');
    if (card.external) {
      return openPrintingGrid(colSlimCard(card),printing=>{
        if (!current()) return toast('Offer changed. Please review it again.');
        send('printing',card.record,false,{externalId:printing.id,foil:!!printing._foilPick});
      },{noCustom:true,noOwned:true});
    }
    try {
      const result=await groupCall('trade',{action:'stock',handle:player.handle,room:room.id});
      if (!current() || result.room.revision!==revision) return toast('Offer changed. Please review it again.');
      const choices=result.stock.filter(item=>playingNameKey(item.name)===playingNameKey(card.name) &&
        item.qty>=card.qty && !room.give.some(c=>c.record===item.record));
      if (!choices.length) return toast('No other printing or finish has enough spare copies.');
      openTileMenu(anchor,choices.map(item=>({
        label:escapeHtml([item.set.toUpperCase()+' #'+item.cn,item.foil?'Foil':'Nonfoil',item.condition].join(' · ')),
        fn:()=>current()?send('printing',card.record,false,{target:item.record}):toast('Offer changed. Please review it again.')
      })));
    } catch (e) { toast(e.message); }
  }
  function choose(stock, name='') {
    picker.hidden=false;
    picker.innerHTML='<strong>Available cards</strong><div class="pg-row friend-stock-search"><input placeholder="Card name…" aria-label="Search spare cards"></div><div></div>';
    body.insertBefore(picker,offer);
    const input=picker.querySelector('input'), list=picker.lastElementChild;
    button(input.parentElement,'Close',()=>{picker.hidden=true;});
    let timer;
    input.oninput=()=>{
      clearTimeout(timer);
      list.replaceChildren();
      const q=input.value.trim().toLowerCase();
      const matches=stock.filter(c=>c.name.toLowerCase().includes(q) &&
        c.qty>(room.give.find(g=>g.record===c.record)?.qty || 0));
      for (const card of matches.slice(0,60)) {
        const left=card.qty-(room.give.find(c=>c.record===card.record)?.qty || 0);
        button(row(list,card,Math.max(0,left)),'Add',()=>send('add',card.record)).disabled=left<=0;
      }
      if (!matches.length) {
        list.textContent='No spare cards found.';
        if (q.length>=2) timer=setTimeout(async()=>{
          const relevant=()=>list.isConnected && !picker.hidden && input.value.trim().toLowerCase()===q;
          if(!relevant())return;
          try {
            const res=await sfFetch(SF_BASE+'/cards/search?unique=cards&q='+encodeURIComponent(q+' game:paper'));
            if(!res.ok)return;
            const {data}=await res.json();
            if(!relevant())return;
            list.textContent='Outside collection · No copies will be deducted';
            for(const c of data.slice(0,30)) {
              if(isCollectionBasicLand(c))continue;
              const foil=!c.nonfoil && c.foil;
              const item={name:c.name,set:c.set,cn:c.collector_number,img:cardImageMed(c),foil,
                eur:Number(c.prices?.[foil?'eur_foil':'eur']) || null};
              button(row(list,item,1),'Add',()=>send('add',null,false,{externalId:c.id,foil}));
            }
          } catch { if(relevant())list.textContent='Catalog unavailable. Try again.'; }
        },300);
      }
      else if (matches.length>60) list.insertAdjacentHTML('beforeend','<small>Showing the first 60. Search to narrow the list.</small>');
    };
    input.value=name;
    input.oninput();
    input.focus();
  }
  function draw() {
    offer.replaceChildren();
    if(!footer)body.querySelector('.trade-room-actions')?.remove();
    if (footer) footer.replaceChildren();
    const actions=footer || document.createElement('div');
    if (!footer) {
      actions.className='trade-room-actions';
      offer.after(actions);
    }
    const active=room.state==='active';
    if (room.state==='pending') {
      if (room.incoming) button(actions,'Accept trade request',()=>send('accept'), 'primary-btn');
      else offer.textContent='Waiting for your friend to accept…';
    } else if (room.state==='cancelled') offer.textContent='Trade cancelled.';
    else {
      if (active) {
        if (room.partnerConfirmed) offer.textContent='Your friend confirmed.';
        offer.className='friend-trade-offer';
      } else offer.textContent='Trade completed · Both collections updated.';
      for (const [label,cards] of [['Receive',room.receive],['Give',room.give]]) {
        const side=document.createElement('section');
        side.className='panel-card trade-side';
        const inbound=label==='Receive';
        const total=cards.every(c=>c.eur!=null)?'€'+tradeSideTotal(cards).toFixed(2):'—';
        side.innerHTML=toolPanelHeadingHtml(inbound?ICONS.imp:ICONS.exp,
          inbound?escapeHtml(player.name || player.handle):'Me',inbound?'Cards you receive':'Cards you give',
          '<strong class="trade-total">'+total+'</strong>');
        offer.append(side);
        for (const c of cards) {
          const line=row(side,c,c.qty);
          const revision=room.revision;
          const inspect=()=>viewTradeCard(c,active && !inbound ? ()=>changeOfferedCard(c,line,revision) : null);
          line.tabIndex=0;
          line.onclick=e=>{if (!e.target.closest('button')) inspect();};
          line.onkeydown=e=>{
            if(e.target===line && (e.key==='Enter'||e.key===' ')){e.preventDefault();inspect();}
          };
          if (active && label==='Give') {
            const minus = button(line,'−',()=>send('remove',c.record),'trade-step');
            const plus = button(line,'+',()=>send('add',c.record),'trade-step');
            minus.setAttribute('aria-label', 'Remove one ' + c.name);
            plus.setAttribute('aria-label', 'Add one ' + c.name);
          }
        }
        if(active && !inbound){
          const add=button(side,'',()=>send('stock'),'hub-card trade-add');
          add.innerHTML='<span class="hub-icon">'+ICONS.plus+'</span><span class="hub-copy"><strong>Add card</strong><small>Choose from collection</small></span><span class="hub-arrow">›</span>';
        }
      }
      if (active && !room.requested?.length && !room.asked?.length && (room.give.length || room.receive.length)) {
        if (room.confirmed) button(actions,'Withdraw confirmation',()=>send('withdraw'),'primary-btn');
        else button(actions,'Confirm trade',()=>{
          const revision=room.revision;
          openInAppConfirm('Both collections change when both players confirm. Editing clears both confirmations. Confirm this offer?',yes=>{
            if (!yes) return;
            if (revision===room.revision) send('confirm');
            else toast('Offer changed. Please review it again.');
          });
        },'primary-btn');
      }
    }
    const requested=room.requested||[], asked=room.asked||[];
    for (const [direction,names] of [['asked',asked],['requested',requested]]) {
      for(const name of names) {
        const line=document.createElement('div');
        line.className='pg-row';
        line.textContent=(direction==='asked'?'They requested ':'You requested ')+name;
        if(active && direction==='asked')button(line,'Offer',()=>send('stock',name));
        button(line,direction==='asked'?'Decline':'Withdraw',()=>send('dismiss',null,false,{direction,name}));
        offer.append(line);
      }
    }
    if (active || room.state==='pending')
      actions.prepend(button(actions,room.state==='pending' && room.incoming?'Decline':'Cancel trade',()=>send('cancel'),'trade-cancel'));
    if (active) actions.querySelector('.trade-cancel').insertAdjacentHTML('afterend', tradeBalanceHtml(room.receive,room.give));
    if(active && !actions.querySelector('.primary-btn') && !room.confirmed)
      button(actions,'Confirm trade',()=>{},'primary-btn').disabled=true;
  }
  send(start);
  const polling = setInterval(()=>{
    if (!top.isConnected || !groupAccount() || ['completed','cancelled'].includes(room?.state)) clearInterval(polling);
    else if (!document.hidden && room) send('view',undefined,true);
  },3000);
}

async function openCommentAlert(token) {
  try {
    const {target} = await groupCall('open-alert',{token});
    const {handle,deck,comment,posted} = target;
    const id = deck.slice(5);
    const own = !handle && deck.startsWith('deck:') && getDeck(id);
    if (own && groupSharing(own)) {
      pendingDeckComment = {deck,comment,posted};
      openDeck(id,true);
      return;
    }
    const {payload} = await groupCall('deck',{handle,deck});
    openSharedDeck(payload,null,{handle,deck,comment,posted});
  } catch {
    toast('This comment is no longer available.');
  }
}

// The same account can reach one deck through Playgroup or Inspiration.
function deckLikeButton(target, count, onChange) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pg-like deck-like';
  button.hidden = count == null;
  let liked = false;
  function paint(data) {
    liked = !!data.liked;
    button.hidden = false;
    button.disabled = !!data.mine;
    button.ariaPressed = String(liked);
    button.title = data.mine ? 'Deck likes' : liked ? 'Unlike deck' : 'Like deck';
    button.setAttribute('aria-label', button.title + ' · ' + data.likes);
    button.innerHTML = ICONS.heart + '<span>' + Number(data.likes) + '</span>';
  }
  if (count != null) paint({likes: count});
  async function update(change) {
    if (!groupAccount()) return toast('Sign in to like decks.');
    button.disabled = true;
    try {
      const data = await groupCall(change ? 'like-deck' : 'deck-likes',
        change ? {...target,like:liked?'no':'yes'} : target);
      if (data.likes == null) return;
      paint(data);
      onChange?.(data.likes);
    } catch (error) {
      if (change) toast(error.message);
      button.disabled = false;
    }
  }
  if (groupAccount()) void update(false);
  button.onclick = () => update(true);
  return button;
}

function wireGroupComments(panel, target, lazy = false) {
  if (lazy && pendingDeckComment?.deck === target.deck) {
    target = pendingDeckComment;
    pendingDeckComment = null;
    lazy = false;
  }
  if (lazy && window.IntersectionObserver) {
    panel.style.minHeight = '80px';
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      wireGroupComments(panel, target);
    });
    observer.observe(panel);
    return;
  }
  if (!panel || panel.dataset.ready) return;
  panel.dataset.ready = 'true';
  panel.style.removeProperty('min-height');
  const deckSection = panel.closest('#builderBody, #sharedDeck');
  const contentId = deckSection?.id + 'Thread';
  const heading = deckSection ? deckSectionHeading('Comments', 'deck-comments-toggle', contentId) : '';
  panel.innerHTML = `${heading}<h3>Comments</h3>
    <div class="pg-thread"${deckSection ? ` id="${contentId}"` : ''}>
    <div class="pg-chat" role="log">Loading…</div>
    <div class="pg-reply" hidden><span></span><button aria-label="Cancel reply" type="button">×</button></div>
    <form class="pg-row"><textarea rows="1" aria-label="Comment" placeholder="Add a comment…" maxlength="1000" required></textarea>
    <button class="primary-btn" type="submit" aria-label="Post comment">
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2 3 23 12 2 21l2-7.5L16 12 4 10.5Z"/></svg>
    </button></form></div>`;
  const toggle = panel.querySelector('.deck-comments-toggle');
  if (toggle) toggle.onclick = () => {
    toggle.ariaExpanded = String(toggle.ariaExpanded !== 'true');
  };
  const list = panel.querySelector('.pg-chat');
  const field = panel.querySelector('textarea');
  const thread = { deck:target.deck, handle:target.handle, focus:target.comment, threaded:'1' };
  let highlight = target.comment;
  if (highlight && toggle) toggle.ariaExpanded = 'true';
  function fitComposer() {
    field.style.height = '42px';
    field.style.height = Math.min(130, field.scrollHeight + 2) + 'px';
  }
  wireCommentMentions(field);
  field.addEventListener('input', fitComposer);
  field.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && pcFinePointer()) {
      event.preventDefault();
      field.form.requestSubmit();
    }
  });
  const submit = panel.querySelector('form button');
  const preview = panel.querySelector('.pg-reply');
  const collapsed = new Set();
  let posts = [];
  // The server returns each parent before its replies. Keep that order and the
  // direct addressee, but give the whole conversation one indentation level.
  function threadRows(comments) {
    const parents = new Map();
    return comments.map(comment => {
      const parent = parents.get(comment.replyTo);
      const head = parent && parents.get(parent.head);
      const row = { ...comment, head:head?.id ?? comment.id, replyCount:0 };
      parents.set(row.id, row);
      if (head) {
        head.replyCount++;
        head.lastReply = row.id;
        row.parentName = comment.replyName || parent.name;
      }
      return row;
    }).map(row => ({...row, last:parents.get(row.head).lastReply === row.id}));
  }
  function applyCollapsed() {
    posts.forEach((post,i) => {
      const row = list.children[i];
      const folded = collapsed.has(post.head);
      row.hidden = folded && post.id !== post.head;
      const toggle = row.querySelector('.pg-fold');
      if (toggle) {
        toggle.setAttribute('aria-expanded', String(!folded));
        toggle.textContent = (folded ? '▸ See more replies' : '▾ See less replies') + ' (' + post.replyCount + ')';
        const stem = row.querySelector('.pg-stem');
        if (stem) stem.hidden = folded;
      }
    });
  }
  let replyTo;
  function reply(comment) {
    replyTo = comment?.id;
    preview.hidden = !comment;
    preview.firstElementChild.textContent = comment ? comment.name + ' · ' + comment.message : '';
    field.focus();
  }
  preview.querySelector('button').onclick = () => reply(null);
  function commentRow(c) {
    const item = document.createElement('article');
    item.tabIndex = 0;
    item.dataset.comment = c.id;
    const isReply = c.id !== c.head;
    item.style.setProperty('--depth', isReply ? 1 : 0);
    item.setAttribute('aria-haspopup','menu');
    item.innerHTML = `${isReply ? `<i aria-hidden="true" class="pg-guide elbow${c.last ? '' : ' more'}"></i>` : ''}
      ${c.replyCount ? '<i aria-hidden="true" class="pg-stem"></i>' : ''}
      <div class="pg-avatar" aria-hidden="true"></div>
      <div class="pg-post">
        <div class="pg-byline"><b>@${escapeHtml(c.name)}</b><time>${relTime(c.posted)}${c.edited ? ' · edited' : ''}</time></div>
        ${c.replyTo && c.replyTo !== c.head && (c.parentName || c.replyName) ? `<small>↳ @${escapeHtml(c.parentName || c.replyName)}</small>` : ''}
        <p>${escapeHtml(c.message)}</p>
        <div class="pg-response-actions">
          <button type="button" class="pg-like" aria-pressed="${!!c.liked}" aria-label="${c.mine?'Comment likes':c.liked?'Unlike comment':'Like comment'} · ${Number(c.likes || 0)}" ${c.mine?(c.likes?'disabled':'disabled hidden'):''}>${ICONS.heart}<span>${Number(c.likes || 0)}</span></button>
          <button class="pg-reply-action" type="button">Reply</button>
        </div>
      </div>`;
    if (c.replyCount) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'pg-fold';
      toggle.onpointerdown = event => event.stopPropagation();
      toggle.onclick = () => {
        if (!collapsed.delete(c.id)) collapsed.add(c.id);
        applyCollapsed();
      };
      item.querySelector('.pg-reply-action').before(toggle);
    }
    const like = item.querySelector('.pg-like');
    like.onpointerdown = event => event.stopPropagation();
    like.onclick = () => { if (!submit.disabled) load(null,null,null,c); };
    const action = item.querySelector('.pg-reply-action');
    action.onpointerdown = event => event.stopPropagation();
    action.onclick = () => { if (!submit.disabled) reply(c); };
    if (c.message.includes('@') && _bulkIdx) linkCommentCards(item.querySelector('p'), _bulkIdx);
    item.querySelector('time').title = groupTime(c.posted);
    const avatar = item.querySelector('.pg-avatar');
    avatar.textContent = Array.from(c.name.trim())[0]?.toUpperCase() || '?';
    if (c.avatar) {
      const photo = document.createElement('img');
      photo.alt = '';
      photo.referrerPolicy = 'no-referrer';
      photo.loading = 'lazy';
      photo.onerror = () => photo.remove();
      photo.src = c.avatar;
      avatar.append(photo);
    }
    const options = (pointer) => {
      if (submit.disabled || !item.isConnected) return;
      const actions = [{label:'Reply',fn:()=>reply(c)}];
      if (c.mine) actions.push({
        label: 'Edit comment',
        fn: () => openInAppPrompt('Edit comment', 'Comment', c.message, value => {
          const message = value?.trim();
          if (message && message !== c.message) load(null, null, { ...c, message });
        }, {
          multiline: true, maxLength: 1000, confirmLabel: 'Save',
          setup(input) {
            wireCommentMentions(input);
            const save = input.closest('.app-dialog').querySelector('#iapOk');
            input.oninput = () => { save.disabled = !input.value.trim(); };
          },
        }),
      });
      if (c.canDelete) actions.push({
        label:'Delete comment', danger:true,
        fn:()=>openInAppConfirm('Delete this comment? Replies will be kept.',yes=>{
          if (yes) load(null,c);
        },{ok:'Delete',danger:true}),
      });
      openTileMenu(item,actions,pointer || {});
    };
    wireLibraryTile(item,options,()=>{},true);
    item.onkeydown = event => {
      if (event.target !== item) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        options();
      }
    };
    return item;
  }
  async function load(message, deleting, editing, reaction) {
    field.readOnly = submit.disabled = true;
    try {
      const data = reaction
        ? await groupCall('react',{...thread,comment:reaction.id,posted:reaction.posted,like:reaction.liked?'no':'yes'})
        : editing
        ? await groupCall('edit-comment', { ...thread, comment: editing.id, posted: editing.posted, message: editing.message })
        : deleting
        ? await groupCall('delete-comment',{...thread,comment:deleting.id,posted:deleting.posted})
        : await groupCall(message ? 'comment' : 'comments', { ...thread, message, replyTo });
      if (message) {
        field.readOnly = false;
        field.value = '';
        fitComposer();
        collapsed.delete(posts.find(c => c.id === replyTo)?.head);
        reply(null);
      } else if (replyTo && !data.comments.some(c=>c.id===replyTo)) {
        replyTo = undefined;
        preview.hidden = true;
      }
      const top = deleting || editing || reaction ? list.scrollTop : 0;
      posts = threadRows(data.comments);
      list.replaceChildren(...posts.map(commentRow));
      applyCollapsed();
      if (!_bulkIdx && data.comments.some(c => c.message.includes('@'))) bulkIndexReady().catch(() => {});
      if (!data.comments.length) list.textContent = 'No comments yet.';
      list.scrollTop = top;
      if (highlight) {
        const match = data.comments.find(c=>c.id===highlight && c.posted===target.posted);
        highlight = null;
        const post = match && list.querySelector(`[data-comment="${match.id}"]`);
        if (post) {
          post.classList.add('pg-highlight');
          requestAnimationFrame(() => {
            post.focus({preventScroll:true});
            post.scrollIntoView({block:'center',behavior:'instant'});
          });
        } else toast('This comment was removed.');
      }
      if (message && data.comments.length) {
        const newest = Math.max(...data.comments.map(c => c.id));
        const post = list.querySelector(`[data-comment="${newest}"]`);
        if (post) list.scrollTop += post.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
      }
      refreshPlaygroup();
    } catch (e) {
      if (!message && !deleting && !editing && !reaction) list.textContent = e.message;
      else toast(e.message);
    } finally {
      field.readOnly = submit.disabled = false;
    }
  }
  panel.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    if (!submit.disabled && field.value.trim()) load(field.value.trim());
  };
  load();
}

// Resolve the longest complete catalog name after each @, preserving punctuation,
// casing and repeated mentions. Only the matched text becomes interactive.
function linkCommentCards(paragraph, index) {
  const text = paragraph.textContent;
  let from = 0;
  const output = document.createDocumentFragment();
  for (const match of text.matchAll(/(?:^|[^\p{L}\p{N}_@])@/gu)) {
    const at = match.index + match[0].length - 1;
    const tail = text.slice(at + 1, at + 152).split(/[@\n]/, 1)[0];
    for (let end = Math.min(150, tail.length); end > 0; end--) {
      if (/[\p{L}\p{N}]/u.test(tail.charAt(end)) || /\s/.test(tail[end - 1])) continue;
      const row = index.byName.get(tail.slice(0, end).toLowerCase());
      if (!row?.id) continue;
      const card = bulkToCardish(row);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pg-card';
      button.textContent = text.slice(at, at + 1 + end);
      button.dataset.himg = cardImageMed(card);
      button.onclick = () => openCardInfo(card, {readOnly: true});
      button.onpointerdown = event => event.stopPropagation();
      output.append(text.slice(from, at), button);
      from = at + 1 + end;
      break;
    }
  }
  if (from) paragraph.replaceChildren(output, text.slice(from));
}

// Revisit already visible comments when a first-time catalog download finishes.
window.addEventListener('card-index-ready', () => {
  for (const p of document.querySelectorAll('.pg-chat .pg-post p')) {
    if (p.textContent.includes('@')) linkCommentCards(p, _bulkIdx);
  }
});
