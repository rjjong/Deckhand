let comboIndex, comboDownload;
const comboMatchesByDeck = new WeakMap();

function loadDeckCombos() {
  if (!comboDownload) comboDownload = (async () => {
    const response = await fetch('/assets/deck-combos.json.gz?v=' + APP_VERSION);
    if (!response.ok) throw Error('Combo catalog unavailable');
    const json = 'DecompressionStream' in window
      ? await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json()
      : JSON.parse(new TextDecoder().decode(fflate.gunzipSync(new Uint8Array(await response.arrayBuffer()))));
    comboIndex = createComboIndex(json);
  })().catch(() => { comboDownload = null; });
  return comboDownload;
}

function deckComboMatches(deck) {
  if (!comboIndex) return [];
  const leaders = deckLeaders(deck);
  const main = deck.cards || [];
  const commander = deckFormat(deck) === 'commander';
  const key = JSON.stringify([commander,leaders.map(c=>c.name),main.map(c=>c?.name)]);
  const cached = comboMatchesByDeck.get(deck);
  if (cached?.key === key) return cached.matches;
  const matches = comboIndex(main,leaders,commander);
  comboMatchesByDeck.set(deck,{key,matches});
  return matches;
}

function comboButtonHtml() {
  return '<span class="deck-combo-slot" hidden></span>';
}

function wireComboDetails(root,deck) {
  const slot = root?.querySelector('.deck-combo-slot');
  if (!slot) return;
  const update = () => {
    if (!slot.isConnected || !comboIndex) return;
    const matches = deckComboMatches(deck);
    slot.hidden = !matches.length;
    if (!matches.length) return slot.replaceChildren();
    const label = matches.length === 1 ? '1 combo' : matches.length + ' combos';
    if (!slot.firstChild) slot.innerHTML = '<button type="button" class="deck-combos" aria-haspopup="dialog"></button>';
    slot.firstChild.textContent = label;
    slot.firstChild.onclick = () => showDeckCombos(matches,slot.firstChild,deck);
  };
  if (comboIndex) update();
  else loadDeckCombos().then(() => {
    update();
    const bracket = slot.parentElement?.querySelector('.bracket-details');
    if (bracket?.isConnected && comboIndex) refreshBracketButton(bracket,deck);
  });
}

function showDeckCombos(matches,trigger,deck) {
  const printings = new Map([...deckLeaders(deck),...(deck.cards || [])].map(c=>[comboName(c.name),c]));
  function art(name) {
    const key = comboName(name);
    const card = printings.get(key) || printings.get(key.split(' // ')[0]);
    const id = card?.id || _bulkIdx?.byName?.get(key)?.id;
    const url = (card && cardImageMedRaw(card)) || (/^[a-f0-9-]{36}$/i.test(id)
      ? `https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg` : '');
    return url ? `<img loading="lazy" decoding="async" src="${escapeHtml(url).replaceAll('"','&quot;')}" alt="${escapeHtml(name).replaceAll('"','&quot;')}">`
      : `<span>${escapeHtml(name)}</span>`;
  }
  const el = document.createElement('div');
  el.className = 'deckpick-scrim dialog-fade';
  el.innerHTML = `<div class="deckpick app-dialog bracket-dialog combo-dialog" role="dialog" aria-modal="true" aria-labelledby="combosTitle">
    <h2 id="combosTitle">Deck combos · ${matches.length}</h2>
    ${matches.map(m => `<section>
      <div class="combo-cards">${m.cards.map(art).join('')}</div>
      <a target="_blank" rel="noopener noreferrer" href="https://commanderspellbook.com/combo/${encodeURIComponent(m.id)}/">${m.cards.map(escapeHtml).join(' + ')}</a>
      <p>${escapeHtml(m.result)}</p></section>`).join('')}
    <button type="button" class="primary-btn">Done</button>
  </div>`;
  document.body.append(el);
  pushOverlay('deckCombos', () => {
    fadeDialog(el);
    trigger.focus({preventScroll:true});
  });
  const close = () => closeTopOverlay();
  el.querySelector('button').onclick = close;
  el.onclick = e => { if (e.target === el) close(); };
  wireAppDialogKeys(el,close);
  el.querySelector('a').focus({preventScroll:true});
}
