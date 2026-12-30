// Event setup and organizer tools
const leGhostRules =
  'Ghost players play for free. Record every card in each opened booster, then return those cards to the organizer after play.';
function leArtwork(e) {
  const id = e.art;
  return leUuid(id)
    ? `<img src="https://cards.scryfall.io/art_crop/front/${id[0]}/${id[1]}/${id}.jpg" alt="">`
    : leIcon(ICONS.draft);
}
function limitedBannerPicker(form, config) {
  const search = form.elements.bannerSearch;
  const random = form.querySelector('[data-le=random-art]');
  const preview = form.querySelector('.le-art-preview');
  const results = form.querySelector('.le-art-results');
  let timer,
    sequence = 0;
  function choose(id, name) {
    config.art = id;
    preview.innerHTML = leArtwork(config) + `<span>${leText(name)}</span>`;
    search.value = '';
    results.replaceChildren();
  }
  random.onclick = async () => {
    clearTimeout(timer);
    sequence++;
    random.disabled = search.disabled = true;
    results.textContent = 'Choosing a card…';
    try {
      const card = await fetchRandomCotd(false);
      if (!leUuid(card?.id)) throw Error();
      choose(card.id, card.name);
    } catch {
      results.textContent = 'Couldn’t load card art. Try again.';
    } finally {
      random.disabled = search.disabled = false;
    }
  };
  search.onkeydown = (ev) => {
    if (ev.key === 'Enter') ev.preventDefault();
  };
  search.oninput = () => {
    clearTimeout(timer);
    const token = ++sequence;
    const name = search.value.replace(/["\\]/g, '').trim();
    results.replaceChildren();
    if (name.length < 2) return;
    results.textContent = 'Searching…';
    timer = setTimeout(async () => {
      if (!form.isConnected) return;
      try {
        const q = encodeURIComponent(`game:paper "${name}"`);
        const res = await sfFetch(SF_BASE + '/cards/search?unique=art&q=' + q);
        const json = await res.json();
        if (token !== sequence) return;
        if (!res.ok && res.status !== 404) throw Error();
        const cards = (json.data || []).filter((c) => leUuid(c.id)).slice(0, 24);
        results.innerHTML =
          cards
            .map(
              (c, i) =>
                `<button type="button" class="cover-opt" data-art="${i}">${leArtwork({ art: c.id })}
          <span>${leText(c.name)} · ${leText(c.set?.toUpperCase())}</span></button>`,
            )
            .join('') || 'No card art found.';
        for (const button of results.querySelectorAll('button')) {
          const card = cards[button.dataset.art];
          button.onclick = () => {
            choose(card.id, card.name);
            search.focus({ preventScroll: true });
          };
        }
      } catch {
        if (token === sequence) results.textContent = 'Couldn’t load card art. Try again.';
      }
    }, 300);
  };
}
function limitedSetup(kind, original) {
  const draft = kind === 'draft';
  const constructed = kind === 'constructed';
  const config = {
    guests: true,
    packs: draft ? 3 : 6,
    size: 14,
    capacity: 8,
    autoReady: true,
    review: 60,
    buildMinutes: draft ? 30 : 50,
    roundMinutes: constructed ? 75 : 50,
    rounds: 0,
    bestOf: 3,
    confirm: true,
    format: 'commander',
    mode: 'casual',
    bracket: 3,
    ...original,
  };
  const count = (key, label, min, max) =>
    `<label class="le-number">${label}<input type="number" name="${key}" min="${min}" max="${max}" required value="${config[key]}"></label>`;
  const toggle = (key, title) => leToggle(key, title, config[key]);
  const defaultName = (format, mode) =>
    fmtLabelOf(format) + (mode === 'professional' ? ' tournament' : ' meetup');
  const autoName = constructed && config.name === defaultName(config.format, config.mode);
  const nameField = `<label>Event name<input name="title" maxlength="64" value="${autoName ? '' : leText(config.name)}"></label>`;
  const hosting = `${original ? '' : leToggle('participate', 'I’m playing', true)}
    ${toggle('guests', 'Allow guest players')}`;
  const formats = Object.entries(FMT_LABELS)
    .map(
      ([id, name]) =>
        `<option value="${id}" ${config.format === id ? 'selected' : ''}>${name}</option>`,
    )
    .join('');
  const type = `<div class="le-mode" role="radiogroup" aria-label="Play style">
    ${['Casual', 'Professional'].map((label) => `<label><input type="radio" name="mode" value="${label.toLowerCase()}" ${label.toLowerCase() === config.mode ? 'checked' : ''}>${label}</label>`).join('')}
    </div><small data-description></small>
    <label>Format<select name="format" data-nsel>${formats}</select></label>`;
  const date = config.startAt ? new Date(config.startAt) : null;
  const scheduled = date
    ? new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    : '';
  const box = limitedDialog(
    original ? 'Event settings' : constructed ? 'Constructed' : leKind({ kind }),
    `<form class="le-stack">
    ${
      constructed
        ? type
        : `${nameField}
    <label>Magic set<input type="search" name="edition" list="leSets" maxlength="64" autocomplete="off" placeholder="Mixed sets" value="${leText(config.setName)}"></label>
    <datalist id="leSets"></datalist>`
    }
    <div class="le-fields"><label>Location<input name="place" maxlength="100" placeholder="Optional" value="${leText(config.location)}"></label>
    <label>Date and time<input name="date" type="datetime-local" value="${scheduled}"><small>Leave blank to start now</small></label></div>
    ${count('capacity', 'Players', 2, 16)}
    ${
      constructed && original
        ? leSection(
            'Banner art',
            `<div class="le-art-preview" aria-live="polite">${leArtwork(config)}</div>
      ${leButton('random-art', 'Random card')}
      <label>Search card art<input type="search" name="bannerSearch" maxlength="100" placeholder="Card name" autocomplete="off"></label>
      <div class="le-art-results" aria-live="polite"></div>`,
            false,
          )
        : ''
    }
    ${
      constructed
        ? ''
        : `${hosting}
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
    )}`
    }
    <div data-tournament>
    ${leSection(
      constructed ? 'Tournament' : 'Tournament · Swiss',
      (constructed
        ? `<div data-bracket class="le-stack">${count('bracket', 'Required Commander bracket', 1, 5)}
      <small>Players confirm their deck matches this bracket. You confirm for yourself and guests you add.</small></div>
      <small data-pairings></small>`
        : '') +
        count('rounds', 'Rounds', 0, 10) +
        '<small>Use 0 for automatic rounds based on attendance.</small>' +
        count('roundMinutes', 'Round duration (min)', 1, 180) +
        `<label class="le-number">Match format<select name="bestOf" data-nsel><option value="1" ${config.bestOf === 1 ? 'selected' : ''}>Best of 1</option><option value="3" ${config.bestOf === 3 ? 'selected' : ''}>Best of 3</option></select></label>` +
        toggle('confirm', 'Confirm opponent’s score'),
      constructed,
    )}</div>
    ${constructed ? leSection('Hosting options', nameField + hosting, false) : ''}
    ${original ? '' : '<button class="le-btn primary wide">Create event</button>'}
  </form>`,
    () => {
      if (!original || limited.code !== original.id || snapshot() === initial) return;
      if (!form.checkValidity()) return toast('Check the event settings. Changes were not saved.');
      void submit();
    },
  );
  const form = box.querySelector('form'),
    f = form.elements;
  const save = form.querySelector('button.primary');
  if (original && constructed) limitedBannerPicker(form, config);
  let sets = constructed ? [] : limitedSets(state.allSetsRaw || []);
  const selected = () =>
    sets.find((s) =>
      [s.code, s.name].some((v) => v.toLowerCase() === f.edition.value.trim().toLowerCase()),
    );
  function update() {
    if (constructed) {
      const professional = f.mode.value === 'professional';
      const pods = lePods(f.format.value);
      box.querySelector('[data-description]').textContent = professional
        ? 'Deckhand assigns tables, times rounds and ranks players by results.'
        : 'Set a time and place. Players choose their own matchups and play at their own pace.';
      box.querySelector('[data-pairings]').textContent = pods
        ? 'Multiplayer pods · One game per round. A win earns 3 points and a draw earns 1.'
        : 'Swiss pairings · Head-to-head matches.';
      box.querySelector('[data-tournament]').hidden = !professional;
      box.querySelector('[data-bracket]').hidden = f.format.value !== 'commander';
      f.bestOf.closest('label').hidden = pods;
      for (const field of box.querySelectorAll('[data-tournament] input,[data-tournament] select'))
        field.disabled = !!field.closest('[hidden]');
      f.title.placeholder = defaultName(f.format.value, f.mode.value);
      return;
    }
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
  form.onchange = update;
  if (constructed) update();
  else {
    showSets();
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
  }
  const snapshot = () => {
    const values = new FormData(form);
    values.delete('bannerSearch');
    return JSON.stringify([config.art, ...values]);
  };
  const initial = snapshot();
  form.onsubmit = (ev) => {
    ev.preventDefault();
    if (original) limitedCloseDialog(box);
    else void submit();
  };
  async function submit() {
    const set = !constructed && selected();
    const code = constructed
      ? ''
      : set?.code || (f.edition.value.trim() === config.setName ? config.setCode : '');
    const data = {
      kind,
      name: f.title.value.trim() || f.title.placeholder,
      ...(constructed
        ? { mode: f.mode.value, format: f.format.value, art: config.art }
        : {
            setName: set?.name || f.edition.value.trim() || 'Mixed sets',
            setCode: code,
            art: config.setCode === code ? config.art : null,
          }),
      location: f.place.value.trim(),
      startAt: f.date.value ? +new Date(f.date.value) : 0,
      rev: config.rev || 0,
    };
    for (const input of f) {
      if (input.disabled) continue;
      if (input.type === 'checkbox') data[input.name] = input.checked;
      if (input.type === 'number' || input.name === 'bestOf')
        data[input.name] = Number(input.value);
    }
    if (save) save.disabled = true;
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
    if (original) {
      if (limited.code === original.id) await limitedAction('settings', data);
      return;
    }
    if (!box.isConnected || box.closest('.dialog-leaving')) return;
    if (await limitedAction('create', data, box)) limitedCloseDialog(box);
    save.disabled = false;
  }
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
      ${e.bracket ? `<small>Only add guests with a bracket ${e.bracket} deck.</small>` : ''}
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
