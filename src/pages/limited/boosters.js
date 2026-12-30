// An opened booster belongs to the event archive, never the card library.
function leGhostPacks(e) {
  const host = leHost(e);
  return e.players
    .filter((p) => p.ghost && (host || p.id === e.me))
    .map((p) => {
      const refs = [...(p.archive || []), ...(p.photos || [])];
      const canRecord = e.phase === 'opening' && (p.id === e.me || (host && p.guest));
      const numbers = new Set(refs.map((r) => r.pack));
      if (e.phase === 'opening') {
        if (e.kind === 'draft') numbers.add(e.pack);
        else for (let i = 1; i <= e.packs; i++) numbers.add(i);
      }
      if (!numbers.size) return '';
      const recorded = (n) => refs.some((r) => r.pack === n);
      const buttons = [...numbers]
        .sort((a, b) => a - b)
        .map((n) => {
          const saved = recorded(n);
          const editable = canRecord && (e.kind === 'sealed' || n === e.pack);
          return leButton(
            'pack:' + p.id + ':' + n,
            (saved ? '✓ ' : editable ? 'Record ' : '') + 'Pack ' + n,
            saved ? '' : 'primary',
            !saved && !editable,
          );
        });
      if (leDone(e) && !p.returned && host)
        buttons.push(leButton('returned:' + p.id, 'Confirm return'));
      return `<div class="le-stack le-table-row"><strong>${leName(e, p.id)} · ${p.returned ? 'Returned' : leDone(e) ? 'Return due' : refs.length + ' / ' + e.packs + ' recorded'}</strong>
      <div class="le-buttons">${buttons.join('')}</div></div>`;
    })
    .join('');
}
function leBoosterCard(c) {
  const finishes = c.finishes || [];
  const shiny = finishes.includes('foil') || finishes.includes('etched');
  return {
    id: c.id,
    name: c.name,
    number: c.collector_number,
    setName: c.set_name || c.set,
    foil: !!c._foilPick || (shiny && !finishes.includes('nonfoil')),
    locked: !!finishes.length && (!shiny || !finishes.includes('nonfoil')),
  };
}
function leCardRow(c, buttons) {
  const img = leUuid(c.id)
    ? `<img loading="lazy" src="https://cards.scryfall.io/small/front/${c.id[0]}/${c.id[1]}/${c.id}.jpg" alt="">`
    : '';
  return `<div class="le-print">${img}<div><strong>${leText(c.name)}</strong>
    <small>${leText(c.setName)} · #${leText(c.number)}${c.foil ? ' · Foil' : ''}</small></div>${buttons}</div>`;
}
async function limitedBooster(e, p, pack) {
  const photo = p.photos?.find((ref) => ref.pack === pack)?.id;
  const receipt = p.archive?.find((ref) => ref.pack === pack)?.id || '';
  const edit =
    !photo &&
    e.phase === 'opening' &&
    (e.kind === 'sealed' || e.pack === pack) &&
    (p.id === e.me || (leHost(e) && p.guest));
  const slot = [e.id, p.id, pack, receipt].join(':');
  let delay,
    sequence = 0;
  const box = limitedDialog(
    'Pack ' + pack + ' · ' + p.name,
    '<div class="le-pack le-stack">Opening booster…</div>',
    () => {
      clearTimeout(delay);
      sequence++;
    },
  );
  const body = box.querySelector('.le-pack');
  const error = box.querySelector('[data-error]');
  let cards = limited.packs.get(slot);
  try {
    if (photo) {
      const { image } = await limitedRequest('image', { id: e.id, photo });
      const img = new Image();
      img.src = 'data:image/jpeg;base64,' + image;
      img.alt = 'Recorded booster';
      body.replaceChildren(img);
      return;
    }
    if (!cards) cards = receipt ? (await limitedRequest('pack', { id: e.id, receipt })).cards : [];
  } catch (err) {
    body.textContent = limitedError(err);
    return;
  }
  if (!edit) {
    body.innerHTML = cards.map((c) => leCardRow(c, '')).join('');
    return;
  }
  body.innerHTML = `<div class="le-buttons"><strong data-total></strong>${leButton('scan', leIcon(ICONS.camera) + ' Scan cards')}</div>
    <label>Card name<input type="search" autocomplete="off" placeholder="Search printings…"></label>
    ${e.setCode ? leToggle('only', 'Only ' + leText(e.setName), true) : ''}
    <div data-results></div><div data-cards></div>${leButton('save', 'Record booster', 'primary wide')}`;
  const save = body.querySelector('[data-le=save]');
  const scan = body.querySelector('[data-le=scan]');
  const results = body.querySelector('[data-results]');
  const search = body.querySelector('[type=search]');
  const filter = body.querySelector('[name=only]');
  let matches = [];
  function renderPack() {
    const full = cards.length >= e.size;
    body.querySelector('[data-total]').textContent = cards.length + ' / ' + e.size + ' cards';
    body.querySelector('[data-cards]').innerHTML = cards
      .map((c, i) =>
        leCardRow(
          c,
          leButton('foil:' + i, 'Foil', c.foil ? 'chosen' : '', c.locked) +
            leButton('remove:' + i, '−', 'danger'),
        ),
      )
      .join('');
    for (const button of results.querySelectorAll('button')) button.disabled = full;
    scan.disabled = full;
    save.disabled = cards.length !== e.size;
    save.textContent = full ? 'Record booster' : 'Record ' + (e.size - cards.length) + ' more';
    limited.packs.set(slot, cards);
    if (full) {
      search.value = '';
      results.replaceChildren();
      sequence++;
    }
  }
  renderPack();
  function find() {
    clearTimeout(delay);
    const token = ++sequence;
    const value = search.value.trim();
    results.replaceChildren();
    if (value.length < 2) return;
    results.textContent = 'Searching…';
    delay = setTimeout(async () => {
      const q = `game:paper ${filter?.checked ? 'set:' + e.setCode : ''} "${value.replace(/["\\]/g, '')}"`;
      try {
        const res = await sfFetch(
          SF_BASE + '/cards/search?unique=prints&order=released&q=' + encodeURIComponent(q),
        );
        const json = await res.json();
        if (token !== sequence) return;
        if (!res.ok && res.status !== 404) throw Error();
        matches = (json.data || [])
          .filter((c) => leUuid(c.id))
          .slice(0, 60)
          .map(leBoosterCard);
        results.innerHTML =
          matches
            .map((c, i) => leCardRow(c, leButton('add:' + i, 'Add', '', cards.length >= e.size)))
            .join('') ||
          (filter?.checked ? 'No results in this set. Try all sets.' : 'No printings found.');
      } catch {
        if (token === sequence) results.textContent = 'Couldn’t load printings. Try again.';
      }
    }, 250);
  }
  search.oninput = find;
  if (filter) filter.onchange = find;
  body.onclick = async (ev) => {
    const action = ev.target.closest('[data-le]')?.dataset.le;
    if (!action || limited.busy) return;
    const [op, n] = action.split(':');
    if (op === 'add' && cards.length < e.size) cards.push({ ...matches[n] });
    if (op === 'remove') cards.splice(+n, 1);
    if (op === 'foil') cards[n].foil = !cards[n].foil;
    if (op === 'save') {
      if (limited.code !== e.id) return;
      const ok = await limitedAction(
        'record',
        { seat: p.id, pack, replace: receipt, cards: cards.map(({ id, foil }) => ({ id, foil })) },
        box,
      );
      if (ok) {
        limited.packs.delete(slot);
        limitedCloseDialog(box);
      }
      return;
    }
    if (op === 'scan') {
      const overlay = box.parentElement;
      const add = (batch) => {
        if (!batch.isValid()) return;
        if (cards.length + batch.cards.length > e.size)
          return toast('Select up to ' + (e.size - cards.length) + ' more cards.');
        if (!batch.cards.every((c) => leUuid(c.id)))
          return toast('Check the scanned printings first.');
        if (!batch.commit('Added to booster', { remove: true })) return;
        cards.push(...batch.cards.map(leBoosterCard));
        renderPack();
        toast(cards.length + ' / ' + e.size + ' cards recorded');
      };
      overlay.hidden = true;
      openScannerCamera({
        mode: 'booster',
        onAdd: add,
        onReview: (_result, _card, _trigger, options) => {
          add(options.prepareAdd());
          options.onClose();
        },
        onClose: () => {
          overlay.hidden = false;
          scan.focus();
        },
      });
      return;
    }
    error.textContent = '';
    renderPack();
  };
}
