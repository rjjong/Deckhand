// core / tags

/* ---- card tags: GLOBAL adds, LOCAL removes ----
   A tag added to a card anywhere follows that card into every deck (stored in
   one global registry). Removing a tag only hides it in the deck you're
   working in (per-deck hide list) — other decks keep showing it. */
function loadGlobalTags() {
  try {
    return JSON.parse(localStorage.getItem(LS_PREFIX + 'globalTags') || '{}');
  } catch (e) {
    return {};
  }
}

function saveGlobalTags() {
  try {
    localStorage.setItem(LS_PREFIX + 'globalTags', JSON.stringify(state.globalTags || {}));
  } catch (e) {
    warnStorageOnce();
  }
}

function ensureGlobalTags() {
  if (!state.globalTags) state.globalTags = loadGlobalTags();
  return state.globalTags;
}

/* Most-recently-administered order for the tag picker: every successful add
   (or un-hide) stamps the tag. Own storage key — existing keys untouched. */
function tagRecency() {
  if (!state._tagRecency) {
    try {
      state._tagRecency = JSON.parse(localStorage.getItem(LS_PREFIX + 'tagRecency') || '{}') || {};
    } catch (e) {
      state._tagRecency = {};
    }
  }
  return state._tagRecency;
}

function touchTagRecency(t) {
  try {
    const m = tagRecency();
    m[(t || '').toLowerCase()] = Date.now();
    localStorage.setItem(LS_PREFIX + 'tagRecency', JSON.stringify(m));
  } catch (e) {}
}

/* One-time migration: fold every deck's old per-deck tags into the registry */
function migrateTagsToGlobal() {
  try {
    if (localStorage.getItem(LS_PREFIX + 'tagsGlobalized')) return;
    const g = ensureGlobalTags();
    state.decksIndex.forEach((d) => {
      Object.entries(d.tags || {}).forEach(([name, list]) => {
        const cur = g[name] || (g[name] = []);
        (list || []).forEach((t) => {
          if (!cur.some((x) => x.toLowerCase() === t.toLowerCase())) cur.push(t);
        });
      });
    });
    saveGlobalTags();
    localStorage.setItem(LS_PREFIX + 'tagsGlobalized', '1');
  } catch (e) {}
}

// legacy field, kept for share payloads
function tagHides(d) {
  if (!d) return {};
  if (!d.tagHide) d.tagHide = {};
  return d.tagHide;
}

function oracleTagsFor(card) {
  return _localTagsDecide(_bulkIdx, card) ?? loadOtagCache()[card.name] ?? [];
}

function customCardTags(deck, name) {
  const hidden = deck?.tagHide?.[name] || [];
  return (ensureGlobalTags()[name] || []).filter(
    (tag) => !hidden.some((h) => h.toLowerCase() === tag.toLowerCase()),
  );
}

function getCardTags(deck, name, card = { name }) {
  // Legacy hides and preferences apply only to custom labels.
  const tags = new Map(oracleTagsFor(card).map((tag) => [tag.toLowerCase(), tag]));
  for (const tag of customCardTags(deck, name)) tags.set(tag.toLowerCase(), tag);
  return [...tags.values()];
}

function addCardTag(d, name, tag) {
  const t = (tag || '').trim();
  if (!t || oracleTagsFor({ name }).some((tag) => tag.toLowerCase() === t.toLowerCase()))
    return false;
  const g = ensureGlobalTags();
  const list = g[name] || (g[name] = []);
  const already = list.some((x) => x.toLowerCase() === t.toLowerCase());
  // Adding also un-hides it in THIS deck, so the add always takes effect here
  const hides = tagHides(d);
  const wasHidden = (hides[name] || []).some((x) => x.toLowerCase() === t.toLowerCase());
  if (wasHidden) {
    hides[name] = hides[name].filter((x) => x.toLowerCase() !== t.toLowerCase());
    if (!hides[name].length) delete hides[name];
  }
  if (already && !wasHidden) return false; // visible here already
  if (!already) {
    list.push(t);
    saveGlobalTags();
  }
  touchTagRecency(t);
  return true;
}

function removeCardTag(d, name, tag) {
  if (!customCardTags(d, name).some((t) => t.toLowerCase() === tag.toLowerCase())) return;
  // LOCAL: hide in this deck only — the global registry is untouched
  const hides = tagHides(d);
  const list = hides[name] || (hides[name] = []);
  if (!list.some((x) => x.toLowerCase() === tag.toLowerCase())) list.push(tag);
}

/* On a deckless sheet there is no deck to hide in — the × removes the tag
   from the card's global registry itself. */
function removeCardTagGlobal(name, tag) {
  const g = ensureGlobalTags();
  if (!g[name]) return;
  g[name] = g[name].filter((x) => x.toLowerCase() !== String(tag).toLowerCase());
  if (!g[name].length) delete g[name];
  saveGlobalTags();
}

function deleteCustomTag(tag) {
  const key = tag.toLowerCase();
  const registry = ensureGlobalTags();
  for (const [name, tags] of Object.entries(registry)) {
    registry[name] = tags.filter((value) => value.toLowerCase() !== key);
    if (!registry[name].length) delete registry[name];
  }
  saveGlobalTags();
  const recent = tagRecency();
  delete recent[key];
  try {
    localStorage.setItem(LS_PREFIX + 'tagRecency', JSON.stringify(recent));
  } catch {
    warnStorageOnce();
  }
}

function infoBtnHtml(text) {
  return /* HTML */ `<button
    type="button"
    class="info-i"
    data-info="${encodeURIComponent(text)}"
    aria-label="Info"
  >
    i
  </button>`;
}

document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest && e.target.closest('.info-i');
  if (b) {
    e.stopPropagation();
    try {
      toast(decodeURIComponent(b.dataset.info || ''));
    } catch (err) {}
  }
});

function allAppTags() {
  // every tag on any card, anywhere in the app (tags are stored globally)
  const set = new Set();
  try {
    Object.values(ensureGlobalTags()).forEach((arr) => (arr || []).forEach((t) => set.add(t)));
  } catch (e) {}
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

// Reuse the same groups for rendering and card detail navigation.
function deckTagGroups(deck, group) {
  const groups = new Map();
  const untagged = [];
  deck.cards.forEach((card, index) => {
    const tags =
      group === 'userTags' ? customCardTags(deck, card.name) : getCardTags(deck, card.name, card);
    if (!tags.length) untagged.push(index);
    for (const tag of tags) {
      if (!groups.has(tag)) groups.set(tag, []);
      groups.get(tag).push(index);
    }
  });
  const ordered = [...groups].sort(([a], [b]) => a.localeCompare(b));
  if (untagged.length) ordered.push(['Untagged', untagged]);
  return ordered;
}
