// Event setup and organizer tools
const leGhostRules =
  'Ghost players play for free. Record every card in each opened booster, then return those cards to the organizer after play.';
function leArtwork(e) {
  const id = e.art;
  return leUuid(id)
    ? `<img src="https://cards.scryfall.io/art_crop/front/${id[0]}/${id[1]}/${id}.jpg" alt="">`
    : leIcon(ICONS.draft);
}
function limitedSetup(kind, original) {
  const draft = kind === 'draft';
  const config = original || {
    guests: true,
    packs: draft ? 3 : 6,
    size: 14,
    capacity: 8,
    autoReady: true,
    review: 60,
    buildMinutes: draft ? 30 : 50,
    roundMinutes: 50,
    rounds: 0,
    bestOf: 3,
    confirm: true,
  };
  const count = (key, label, min, max) =>
    `<label class="le-number">${label}<input type="number" name="${key}" min="${min}" max="${max}" required value="${config[key]}"></label>`;
  const toggle = (key, title) => leToggle(key, title, config[key]);
  const date = config.startAt ? new Date(config.startAt) : null;
  const scheduled = date
    ? new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    : '';
  const box = limitedDialog(
    original ? 'Event settings' : leKind({ kind }),
    `<form class="le-stack">
    <label>Event name<input name="title" maxlength="64" value="${leText(config.name)}"></label>
    <label>Magic set<input type="search" name="edition" list="leSets" maxlength="64" autocomplete="off" placeholder="Mixed sets" value="${leText(config.setName)}"></label>
    <datalist id="leSets"></datalist>
    <div class="le-fields"><label>Location<input name="place" maxlength="100" placeholder="Optional" value="${leText(config.location)}"></label>
    <label>Date and time<input name="date" type="datetime-local" value="${scheduled}"><small>Leave blank to start now</small></label></div>
    ${count('capacity', 'Players', 2, 16)}
    ${original ? '' : leToggle('participate', 'I’m playing', true)}
    ${toggle('guests', 'Allow guest players')}
    ${toggle('ghosting', 'Allow ghosting')}<small data-ghost>${leGhostRules}</small>
    ${leSection(
      draft ? 'Draft settings' : 'Sealed settings',
      count('packs', 'Boosters per player', 1, 12) +
        count('size', 'Cards per booster', 5, 24) +
        (draft
          ? toggle('pickTimer', 'Pick timer') +
            `<div data-timed class="le-stack">${toggle('autoReady', 'Advance when everyone is ready')}${count('review', 'Review between packs (sec)', 0, 300)}</div>`
          : '') +
        count('buildMinutes', 'Deck construction (min)', 1, 180),
    )}
    ${leSection(
      'Tournament · Swiss',
      count('rounds', 'Rounds', 0, 10) +
        '<small>Use 0 for automatic rounds based on attendance.</small>' +
        count('roundMinutes', 'Round duration (min)', 1, 180) +
        `<label class="le-number">Match format<select name="bestOf" data-nsel><option value="1" ${config.bestOf === 1 ? 'selected' : ''}>Best of 1</option><option value="3" ${config.bestOf === 3 ? 'selected' : ''}>Best of 3</option></select></label>` +
        toggle('confirm', 'Confirm opponent’s score'),
      false,
    )}
    <button class="le-btn primary wide">${original ? 'Save' : 'Create event'}</button>
  </form>`,
  );
  const form = box.querySelector('form'),
    f = form.elements;
  let sets = limitedSets(state.allSetsRaw || []);
  const selected = () =>
    sets.find((s) =>
      [s.code, s.name].some((v) => v.toLowerCase() === f.edition.value.trim().toLowerCase()),
    );
  function update() {
    box.querySelector('[data-ghost]').hidden = !f.ghosting.checked;
    if (draft) box.querySelector('[data-timed]').hidden = !f.pickTimer.checked;
    f.title.placeholder = (
      (selected()?.name || f.edition.value.trim() || 'Mixed sets') +
      (draft ? ' Draft' : ' Prerelease')
    ).slice(0, 64);
  }
  function showSets() {
    box.querySelector('datalist').innerHTML = sets
      .map((s) => `<option value="${leText(s.name)}">${leText(s.code.toUpperCase())}</option>`)
      .join('');
    update();
  }
  showSets();
  form.onchange = update;
  f.edition.oninput = () => {
    const set = selected();
    if (set) f.size.value = set.size;
    update();
  };
  limitedRequest('sets')
    .then((result) => {
      if (result.sets?.length && box.isConnected) {
        sets = result.sets;
        showSets();
      }
    })
    .catch(() => {});
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const set = selected();
    const code = set?.code || (f.edition.value.trim() === config.setName ? config.setCode : '');
    const data = {
      kind,
      name: f.title.value.trim() || f.title.placeholder,
      setName: set?.name || f.edition.value.trim() || 'Mixed sets',
      location: f.place.value.trim(),
      startAt: f.date.value ? +new Date(f.date.value) : 0,
      setCode: code,
      art: config.setCode === code ? config.art : null,
      rev: config.rev || 0,
    };
    for (const input of f) {
      if (input.type === 'checkbox') data[input.name] = input.checked;
      if (input.type === 'number' || input.name === 'bestOf')
        data[input.name] = Number(input.value);
    }
    const save = form.querySelector('button.primary');
    save.disabled = true;
    if (code && !data.art) {
      try {
        const q = encodeURIComponent('set:' + code + ' game:paper -t:land');
        const res = await fetch(SF_BASE + '/cards/search?order=set&q=' + q, {
          signal: AbortSignal.timeout(3200),
        });
        const art = (await res.json()).data?.[0]?.id;
        if (leUuid(art)) data.art = art;
      } catch {
        /* Artwork is optional. */
      }
    }
    if (!box.isConnected || box.closest('.dialog-leaving')) return;
    if (await limitedAction(original ? 'settings' : 'create', data, box)) {
      limitedCloseDialog(box);
    }
    save.disabled = false;
  };
}

async function limitedInvites(e) {
  const url = 'https://mtgdeckhand.com/g/draft-' + e.id;
  const box = limitedDialog(
    'Invite players',
    `<div class="le-share">
    <div data-qr></div><div class="le-stack"><small>Event code</small><strong>${e.id}</strong>
    ${leButton('copy', 'Copy link')}${navigator.share ? leButton('share', 'Share link') : ''}</div></div>
    ${
      e.guests
        ? leSection(
            'Add guest',
            `<form class="le-stack"><label>Guest name<input name="guest" maxlength="32" required></label>
      ${e.ghosting ? leToggle('ghost', 'Play as ghost', false) : ''}<button class="le-btn">Add guest</button></form>`,
            false,
          )
        : ''
    }
    <h3>Playgroup</h3><div data-friends>Loading friends…</div>`,
  );
  box.querySelector('[data-le=copy]').onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('Invitation link copied.');
    } catch {
      box.querySelector('[data-le=copy]').replaceWith(url);
    }
  };
  if (navigator.share)
    box.querySelector('[data-le=share]').onclick = () =>
      navigator.share({ title: e.name, url }).catch(() => {});
  limitedRequest('qr', { id: e.id })
    .then(({ qr }) => {
      if (qr?.startsWith('data:image/png;base64,')) {
        const img = new Image();
        img.src = qr;
        img.alt = 'Event QR code';
        box.querySelector('[data-qr]').append(img);
      }
    })
    .catch(() => {});
  const form = box.querySelector('form');
  if (form)
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      if (limited.code !== e.id) return;
      if (
        await limitedAction(
          'guest',
          { name: form.elements.guest.value.trim(), ghost: !!form.elements.ghost?.checked },
          box,
        )
      ) {
        form.reset();
        toast('Guest added.');
      }
    };
  const root = box.querySelector('[data-friends]');
  try {
    const friends = (await groupCall('list')).friends.filter((p) => !p.remote);
    root.replaceChildren();
    if (!friends.length) root.textContent = 'Share the event link to invite other players.';
    for (const p of friends) {
      const inRoom = limited.event?.players.some((row) => row.handle === p.handle);
      const row = document.createElement('div');
      row.innerHTML = leRow(
        leText(p.nickname || p.name || p.handle),
        '',
        leButton('invite', inRoom ? 'Invited' : 'Invite', '', inRoom),
      );
      const button = row.querySelector('button');
      button.onclick = async () => {
        if (limited.code !== e.id) return;
        if (await limitedAction('invite', { handle: p.handle }, box)) {
          button.disabled = true;
          button.textContent = 'Invited';
        }
      };
      root.append(row);
    }
  } catch {
    root.textContent = 'Couldn’t load your friends. You can still share the link.';
  }
}
