// Collection and Search share their sort control and popup presentation.
function collectionSortBinder() {
  return state.collection.binders.find((binder) => binder.id === state.colFilter.binder);
}

function collectionFolderSortKey() {
  return LS_PREFIX + 'collectionSort:' + (state.colFilter.binder || 'unsorted');
}

function collectionSortChoice() {
  const binder = collectionSortBinder();
  if (binder) return binderView(binder);
  try {
    const choice = JSON.parse(localStorage.getItem(collectionFolderSortKey()));
    if (BR_SORTS.includes(choice?.sort) && ['asc', 'desc'].includes(choice.sortDir))
      return binderView({ view: choice });
  } catch {}
  return { sort: 'name', sortDir: 'asc' };
}

function openCollectionSortMenu(anchor) {
  const choice = collectionSortChoice();
  openCardSortMenu(
    anchor,
    [
      ['name', 'asc', 'Name A → Z'],
      ['name', 'desc', 'Name Z → A'],
      ['mv', 'asc', 'Mana value: low → high'],
      ['mv', 'desc', 'Mana value: high → low'],
      ['price', 'asc', 'Price: low → high'],
      ['price', 'desc', 'Price: high → low'],
      ['added', 'asc', 'Date added: oldest first'],
      ['added', 'desc', 'Date added: newest first'],
    ],
    choice.sort,
    choice.sortDir,
    (sort, sortDir) => {
      saveCollectionOrder({ sort, sortDir });
      document.getElementById('colSortBtn')?.focus({ preventScroll: true });
    },
  );
}

function saveCollectionOrder(changes) {
  const binder = collectionSortBinder();
  const view = { ...collectionSortChoice(), ...changes };
  if (binder) {
    binder.view = view;
    saveCollection();
  } else {
    try {
      localStorage.setItem(collectionFolderSortKey(), JSON.stringify(view));
    } catch {
      toast('The display order could not be saved.');
    }
  }
  csRerender();
}
