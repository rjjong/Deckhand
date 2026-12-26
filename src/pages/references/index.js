// pages / references / index

function formatReferencePageHtml(screen) {
  const rules = screen === 'formatrules';
  return /* HTML */ `<main
    class="hub-page reference-page ${rules ? 'format-rules-page' : 'ban-lists-page'}"
  >
    <section
      id="${rules ? 'fmtRulesBody' : 'banListsBody'}"
      class="reference-list"
      aria-label="${rules ? 'Format rules' : 'Ban lists'}"
    >
      ${rules ? fmtRulesBodyHtml() : banListsBodyHtml()}
    </section>
  </main>`;
}

function banListsBodyHtml() {
  return `<div class="ban-search">
    ${ICONS.search}
    <input type="search" aria-label="Card name" placeholder="Card name…" autocomplete="off">
    <button type="button" aria-label="Filter status" title="Filter status">${ICONS.filter}</button>
  </div>
  <div class="ban-results"></div>`;
}

function wireBanList(root) {
  const page = root.querySelector('#banListsBody');
  const search = page.querySelector('input');
  const status = page.querySelector('button');
  const format = root.querySelector('.ban-format');
  const title = format.closest('.app-titlebar').querySelector('.brand-txt');
  // Keep the title fitter from flattening the two lines into a single string.
  title.dataset.titleFit = 'css';
  const subtitle = document.createElement('span');
  subtitle.className = 'ban-subtitle';
  title.append(subtitle);
  const formats = referenceFormats();
  let selected = 'commander', filter = 'All';

  function applyFilters() {
    const query = norm(search.value);
    let visible = 0;
    for (const row of page.querySelectorAll('.ban-item')) {
      row.hidden = (filter !== 'All' && row.dataset.status !== filter)
        || !norm(decodeURIComponent(row.dataset.name)).includes(query);
      if (!row.hidden) visible++;
    }
    const empty = page.querySelector('.ban-empty');
    if (empty) empty.hidden = visible > 0;
  }

  async function load(id) {
    selected = id;
    subtitle.textContent = formats.find(([key]) => key === id)[1];
    const box = document.createElement('div');
    box.dataset.banbox = id;
    box.textContent = 'Loading…';
    page.querySelector('.ban-results').replaceChildren(box);
    try {
      const list = await getBanList(id);
      if (!box.isConnected) return;
      const entries = [
        ...list.names.map(name => [name, 'Banned']),
        ...(list.restricted || []).map(name => [name, 'Restricted']),
      ].sort(([a],[b]) => a.localeCompare(b));
      const cards = new Map((list.cards || []).map(card => [norm(card.name), card]));
      const names = entries.map(([name]) => name);
      for (const name of names) {
        const card = bulkToCardish(_bulkIdx?.byName?.get(name.toLowerCase()));
        if (card && !cards.has(norm(name))) cards.set(norm(name), card);
      }
      box.innerHTML = entries.map(([name, label]) => `
        <button type="button" class="ban-item" data-name="${encodeURIComponent(name)}" data-status="${label}" aria-label="${escapeHtml(name)}">
          <span class="ban-thumbnail" aria-hidden="true">${ICONS.decks}<img alt="" loading="lazy" width="48" height="67"></span>
          <span>${escapeHtml(name)}</span><small>${label}</small>
        </button>`).join('') + `
        <p class="ban-empty" role="status" hidden>No matching entries.</p>
        ${list.more ? `<p>${list.total} total — full list on Scryfall.</p>` : ''}
        <div class="banwhy-wrap"><button type="button" class="reference-more" data-banwhy="${id}" aria-expanded="false">${foldIcoHtml(false)} ${trS('About this ban list')}</button><div data-banwhybox hidden></div></div>`;
      applyFilters();
      const images = box.querySelectorAll('img');
      function paintImages() {
        images.forEach((image, i) => {
          const card = cards.get(norm(names[i]));
          const url = card?.image_uris?.small || sharedArtwork(card || {})[0];
          if (url && !image.hasAttribute('src')) {
            image.onerror = () => image.removeAttribute('src');
            image.src = url;
            image.closest('button')._banCard = card;
          }
        });
      }
      paintImages();
      // Keep search and filtering available while missing thumbnails are fetched in batches.
      if (images.length && box.querySelector('img:not([src])')) {
        await resolveSharedCards(names, cards);
        if (box.isConnected) paintImages();
      }
    } catch {
      if (!box.querySelector('.ban-item')) box.textContent = 'Couldn’t load this ban list right now.';
    }
  }

  format.onclick = () => openTileMenu(format, formats.map(([id, label]) => ({
    label, pressed: selected === id, fn: () => load(id),
  })));
  status.onclick = () => openTileMenu(status, ['All', 'Banned', 'Restricted'].map(label => ({
    label, pressed: filter === label, fn: () => {
      filter = label;
      status.classList.toggle('active', filter !== 'All');
      status.title = 'Filter status · ' + filter;
      applyFilters();
    },
  })));
  search.oninput = applyFilters;
  load(selected);
}
