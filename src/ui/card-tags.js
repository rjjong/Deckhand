// The editor is shared by deck cards and standalone card details.
function openCardTagPopup(deck, card, trigger, onClose) {
  if (reusableDialog('cardTagsDialog')) return;
  const parent = trigger.closest('.overlay');
  const wasInert = parent?.inert;
  const el = document.createElement('div');
  el.id = 'cardTagsDialog';
  el.className = 'deckpick-scrim card-tags-dialog';
  el.innerHTML = `<section class="deckpick app-dialog card-tags-sheet" role="dialog" aria-modal="true" aria-labelledby="cardTagsTitle">
    <header><span class="hub-icon" aria-hidden="true">${ICONS.tag}</span><div><h2 id="cardTagsTitle">Tags</h2><p>${escapeHtml(card.name)}</p></div><button type="button" id="cardTagsDone" aria-label="Close tags">${ICONS.close}</button></header>
    <div class="card-tags-body"></div>
  </section>`;
  el.style.zIndex = String(
    Math.max(250, (parseInt(getComputedStyle(parent || document.body).zIndex, 10) || 0) + 1),
  );
  document.body.appendChild(el);
  if (parent) parent.inert = true;
  const controller = new AbortController();
  const box = el.querySelector('.card-tags-body');
  const viewport = window.visualViewport;
  const fit = () => {
    Object.assign(el.style, {
      top: (viewport?.offsetTop || 0) + 'px',
      left: (viewport?.offsetLeft || 0) + 'px',
      width: (viewport?.width || innerWidth) + 'px',
      height: (viewport?.height || innerHeight) + 'px',
    });
  };
  fit();
  viewport?.addEventListener('resize', fit, { signal: controller.signal });
  viewport?.addEventListener('scroll', fit, { signal: controller.signal });
  window.addEventListener('resize', fit, { signal: controller.signal });
  pushOverlay('card-tags', () => {
    controller.abort();

    fadeDialog(el);
    if (parent?.isConnected) parent.inert = wasInert;
    if (trigger.isConnected) {
      onClose?.(trigger);
      trigger.focus({ preventScroll: true });
    }
  });
  wireAppDialogKeys(el, closeTopOverlay);
  el.querySelector('#cardTagsDone').onclick = closeTopOverlay;
  el.addEventListener('click', (event) => {
    if (event.target === el) closeTopOverlay();
  });
  renderTagEditor(deck, card, box, controller.signal);
  el.querySelector('#cardTagsDone').focus({ preventScroll: true });
}

function renderTagEditor(deck, card, box, signal) {
  box.innerHTML = `<form class="tag-entry">
    <input id="tagInput" type="text" aria-label="Custom tag" placeholder="Find or create a tag…" maxlength="48" autocomplete="off">
    <button id="tagAddBtn" type="submit">Add</button>
    </form>
    <div class="tag-feedback" role="status"></div>
    <div class="tag-library"></div>
    <section><h3>Your tags</h3><div class="tag-chips"></div></section>
    <details class="tag-manage"><summary>Manage custom tags</summary>
      <div class="tag-options"></div>
    </details>
    <section class="oracle-section"><h3>Scryfall <span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>Read-only</span></h3>
      <div class="oracle-chips"></div></section>`;
  const input = box.querySelector('#tagInput');
  const message = box.querySelector('.tag-feedback');
  const library = box.querySelector('.tag-library');
  const custom = box.querySelector('.tag-chips');
  const oracle = box.querySelector('.oracle-chips');
  const key = (tag) => tag.trim().toLowerCase();
  let assigned;
  function suggest() {
    const query = key(input.value);
    const recent = tagRecency();
    const available = allAppTags()
      .filter((tag) => !assigned.has(key(tag)) && key(tag).includes(query))
      .sort((a, b) => (recent[key(b)] || 0) - (recent[key(a)] || 0));
    library.hidden = !available.length;
    library.innerHTML = available.length
      ? `<h3>${query ? 'Matching tags' : 'Reuse a tag'}</h3>
      <div class="tag-options">${available
        .slice(0, query ? 20 : 5)
        .map(
          (tag) =>
            `<button type="button" data-picktag="${encodeURIComponent(tag)}">+ ${escapeHtml(tag)}</button>`,
        )
        .join('')}</div>`
      : '';
    box.querySelector('#tagAddBtn').disabled = !query;
  }
  function draw() {
    const manage = box.querySelector('.tag-manage');
    const tags = allAppTags();
    manage.hidden = !tags.length;
    manage.querySelector('.tag-options').innerHTML = tags
      .map(
        (tag) =>
          `<button type="button" data-deletetag="${encodeURIComponent(tag)}"
        aria-label="Delete ${escapeHtml(tag).replaceAll('"', '&quot;')} everywhere">${escapeHtml(tag)} ${ICONS.trash}</button>`,
      )
      .join('');
    const official = oracleTagsFor(card);
    const locked = new Set(official.map(key));
    const mine = customCardTags(deck, card.name).filter((tag) => !locked.has(key(tag)));
    assigned = new Set([...locked, ...mine.map(key)]);
    custom.innerHTML =
      mine
        .map(
          (tag) =>
            `<button type="button" data-rmtag="${encodeURIComponent(tag)}" aria-label="Remove ${escapeHtml(tag).replaceAll('"', '&quot;')}${deck ? ' from this deck' : ' from this card'}">${escapeHtml(tag)} <span aria-hidden="true">×</span></button>`,
        )
        .join('') || '<span class="tag-empty">No tags yet.</span>';
    oracle.innerHTML =
      official.map((tag) => `<span>${escapeHtml(tag)}</span>`).join('') ||
      `<span class="tag-empty">${_bulkIdx?.tagByOid ? 'No Scryfall tags for this card.' : 'Tag catalog unavailable on this device.'}</span>`;
    suggest();
  }
  function changed() {
    if (deck) {
      scheduleSave(deck);
      refreshDecklistBox(deck);
    }
    input.value = '';
    message.textContent = '';
    draw();
    box.scrollTop = 0;
  }
  function add(tag) {
    if (!tag.trim()) return;
    if (assigned.has(key(tag)) || !addCardTag(deck, card.name, tag)) {
      message.textContent = 'This card already has that tag.';
      return;
    }
    changed();
  }
  input.addEventListener('input', () => {
    message.textContent = '';
    suggest();
  });
  box.querySelector('form').onsubmit = (event) => {
    event.preventDefault();
    add(input.value);
  };
  box.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.deletetag) {
      const tag = decodeURIComponent(button.dataset.deletetag);
      openInAppConfirm(
        `Remove “${tag}” from all your cards and decks? Scryfall tags will stay in place.`,
        (ok) => {
          if (!ok) return;
          deleteCustomTag(tag);
          changed();
        },
        { title: 'Delete custom tag?', ok: 'Delete everywhere', danger: true },
      );
      return;
    }
    if (button.dataset.picktag) add(decodeURIComponent(button.dataset.picktag));
    if (button.dataset.rmtag) {
      const tag = decodeURIComponent(button.dataset.rmtag);
      if (deck) removeCardTag(deck, card.name, tag);
      else removeCardTagGlobal(card.name, tag);
      changed();
    }
  };
  window.addEventListener('oracle-tags-ready', draw, { signal });
  draw();
  if (!_bulkIdx) bulkIndexReady().catch(() => null);
}
