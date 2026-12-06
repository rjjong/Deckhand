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
      return { sort: choice.sort, sortDir: choice.sortDir };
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
    ],
    choice.sort,
    choice.sortDir,
    (sort, sortDir) => {
      const binder = collectionSortBinder();
      if (binder) {
        binder.view = { ...binderView(binder), sort, sortDir };
        saveCollection();
      } else {
        try {
          localStorage.setItem(collectionFolderSortKey(), JSON.stringify({ sort, sortDir }));
        } catch {
          toast('The sort order could not be saved.');
        }
      }
      csRerender();
      document.getElementById('colSortBtn')?.focus({ preventScroll: true });
    },
  );
}
