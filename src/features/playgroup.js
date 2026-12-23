// Invitations identify a player. Only the recipient can accept a request.
const groupIcon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 5 0 0 1 14 0v2M16 5a4 4 0 0 1 0 7m2 3q4 1 4 6"/></svg>';
let groupStatus = null;
const inviteParam = new URL(location.href).searchParams.get('invite');
const groupInvite = (() => {
  const link = /^mage-[0-9a-f]{12}$/.test(inviteParam) ? inviteParam : null;
  try {
    if (link) sessionStorage.setItem('pendingPlaygroupInvite', link);
    return sessionStorage.getItem('pendingPlaygroupInvite');
  } catch {
    return link;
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
function visibilityHtml(value = 'friends') {
  if (!groupAccount()) return '';
  return `<label class="pg-visibility">Share type<select data-nsel="native" id="deckShareType">
    ${['private', 'friends', 'public'].map((v) => `<option value="${v}" ${v === value ? 'selected' : ''}>${v[0].toUpperCase() + v.slice(1)}${v === 'public' ? ' · Friends for now' : ''}</option>`).join('')}
  </select></label>`;
}
async function groupCall(op, data = {}) {
  if (!groupAccount()) throw Error('Sign in to use Playgroup.');
  const result = await fetch('/api/playgroup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': accountSession.csrf },
    body: JSON.stringify({ op, ...data }),
  });
  if (!result.ok)
    throw Error(
      result.status === 404
        ? 'Unavailable. Check your friendship and deck sharing.'
        : result.status === 429
          ? 'Try again later.'
          : 'Could not complete the request.',
    );
  return result.json();
}
function groupBadge() {
  const n = groupStatus?.count;
  return n && groupAccount() ? ' (' + n + ')' : '';
}
async function refreshPlaygroup() {
  if (!groupAccount() || document.hidden) return;
  try {
    const data = await groupCall('status');
    const count = data.pending + data.notices.reduce((n, x) => n + x.count, 0);
    if (count && groupStatus?.count !== count)
      toast('Playgroup · ' + count + ' new request(s) or comment(s)');
    groupStatus = { ...data, count };
    document
      .querySelectorAll('#pgRow strong,[data-rail-page="playgroup"] .tab-label')
      .forEach((x) => (x.textContent = 'Playgroup' + groupBadge()));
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
    if (groupInvite && !inviteShown && /^mage-[0-9a-f]{12}$/.test(groupInvite)) {
      inviteShown = true;
      try {
        sessionStorage.removeItem('pendingPlaygroupInvite');
      } catch {}
      const url = new URL(location.href);
      url.searchParams.delete('invite');
      history.replaceState(history.state, '', url);
      openPlaygroup(false, groupInvite);
    }
  } catch {}
}
setInterval(refreshPlaygroup, 60000);
function groupTime(at) {
  return at ? new Date(at).toLocaleString() : '—';
}
function openPlaygroup(folder = false, invite = '') {
  if (!groupAccount()) return openAccountSheet();
  if (reusableDialog('pgSheet')) return;
  const root = document.createElement('div');
  root.id = 'pgSheet';
  root.className = 'deckpick-scrim card-transfer-backdrop';
  const heading = folder ? 'Shared With Me' : 'Playgroup';
  root.innerHTML = `<section class="deckpick transfer-dialog" role="dialog" aria-modal="true" aria-label="${heading}">
    ${transferHeaderHtml(heading, '', 'pgClose', '', 'Close')}
    <div class="transfer-body pg-body"><div role="status">Loading…</div></div></section>`;
  brSheetOpen(root, 'playgroup', null, !!invite);
  root.onclick = (event) => {
    if (event.target === root) brSheetClose('playgroup');
  };
  wireAppDialogKeys(root, () => brSheetClose('playgroup'));
  root.querySelector('#pgClose').onclick = () => brSheetClose('playgroup');
  root.querySelector('#pgClose').focus({ preventScroll: true });
  const body = root.querySelector('.pg-body');
  function button(parent, text, fn, style = 'ghost-btn') {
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
  }
  function section(title) {
    const box = document.createElement('section');
    box.className = 'pg-box';
    box.innerHTML = '<strong>' + escapeHtml(title) + '</strong>';
    body.append(box);
    return box;
  }
  function userRow(container, p, actions) {
    const row = document.createElement('div');
    row.className = 'pg-row';
    row.innerHTML = `<span>${escapeHtml(p.name)}<small>${escapeHtml(p.handle)}</small></span>`;
    for (const [text, op] of actions) button(row, text, () => load(op, { handle: p.handle }));
    container.append(row);
  }
  async function load(op = 'list', fields = {}) {
    const data = await groupCall(op, fields);
    body.replaceChildren();
    if (!folder) {
      const add = section('Find a player');
      add.insertAdjacentHTML(
        'beforeend',
        '<form class="pg-row"><input required maxlength="50" placeholder="Nickname or username" aria-label="Nickname or username"><button class="primary-btn">Find</button></form><div class="pg-results"></div>',
      );
      const result = add.querySelector('.pg-results');
      const search = async () => {
        const query = add.querySelector('input').value.trim().replace(/^@/, '');
        if (query.toLowerCase() === data.me.handle.toLowerCase()) {
          result.textContent = 'This is your nickname.';
          return;
        }
        const { matches } = await groupCall('search', { query });
        result.textContent = matches.length ? '' : 'No player found.';
        for (const p of matches) {
          const inList = (list) => list.some((f) => f.handle === p.handle);
          if (inList(data.friends) || inList(data.outgoing))
            result.textContent = 'Already connected or requested.';
          else
            userRow(
              result,
              p,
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
      if (invite) {
        add.querySelector('input').value = invite;
        invite = '';
        await search();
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
      if (data.notices.length) {
        const box = section('New comments');
        for (const note of data.notices)
          button(box, note.name + ' · ' + note.count, () => openGroupComments(box, '', note.deck));
      }
    }
    const people = data.friends.filter((p) => !folder || p.decks.length);
    if (!people.length) section(folder ? 'No decks shared yet' : 'Your friends will appear here.');
    for (const p of people) {
      const box = section(p.name + ' · ' + p.handle);
      if (!folder) {
        const meta = document.createElement('small');
        meta.textContent =
          'Last online ' + groupTime(p.seen) + ' · Last deck edit ' + groupTime(p.decks[0]?.edited);
        box.append(meta);
      }
      for (const d of p.decks)
        button(box, d.name + ' · ' + d.format, async () => {
          const target = { handle: p.handle, deck: d.id };
          const { payload } = await groupCall('deck', target);
          closeOverlayThen(() => openSharedDeck(payload, null, target));
        });
      if (!folder)
        button(box, 'Remove friend', () =>
          openInAppConfirm('Remove ' + p.name + ' from your playgroup?', (yes) => {
            if (yes) load('remove', { handle: p.handle }).catch((e) => toast(e.message));
          }),
        );
    }
    refreshPlaygroup();
  }
  load().catch((e) => (body.textContent = e.message));
}
function openGroupComments(box, handle, deck) {
  box.querySelector('.pg-comments')?.remove();
  const panel = document.createElement('section');
  panel.className = 'pg-comments';
  box.append(panel);
  wireGroupComments(panel, { handle, deck });
}
function wireGroupComments(panel, target, lazy = false) {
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
  panel.innerHTML =
    '<h3>Comments</h3><form class="pg-row"><input aria-label="Comment" placeholder="Add a comment…" maxlength="1000" required><button class="primary-btn">Post</button></form><div role="status">Loading…</div>';
  const list = panel.lastElementChild,
    field = panel.querySelector('input'),
    submit = panel.querySelector('button');
  async function load(message) {
    submit.disabled = true;
    try {
      const data = await groupCall(message ? 'comment' : 'comments', { ...target, message });
      if (message) field.value = '';
      list.innerHTML =
        data.comments
          .map(
            (c) =>
              `<article><b>${escapeHtml(c.name)}</b> <small>${groupTime(c.posted)}</small><p>${escapeHtml(c.message)}</p></article>`,
          )
          .join('') || 'No comments yet.';
      if (!target.handle) refreshPlaygroup();
    } catch (e) {
      list.textContent = e.message;
    } finally {
      submit.disabled = false;
    }
  }
  panel.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    if (field.value.trim()) load(field.value.trim());
  };
  load();
}
