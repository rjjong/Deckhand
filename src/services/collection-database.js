// Small collections keep their synchronous storage path. Larger ones use a
// committed snapshot in IndexedDB. Its pointer stays in the account workspace
// so normal backups, account switching and restore rollback keep their semantics.
const collectionKey = LS_PREFIX + 'collection';
const collectionMarker = 'dh:collection:1:';
let collectionCache = null;
let collectionJob = null;
let collectionEdit = 0;
let collectionSaveError = null;

function collectionStorageError() {
  return new Error('collection_storage');
}

async function collectionTransaction(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('deckhand-collections', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('snapshots');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('snapshots', mode);
      const request = operation(tx.objectStore('snapshots'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || collectionStorageError());
    });
  } finally {
    db.close();
  }
}

function collectionPointer(key = collectionKey) {
  const value = nativeStorageGet.call(localStorage, key);
  return value?.startsWith(collectionMarker) ? value : null;
}

function readCollectionSnapshot(pointer) {
  if (collectionCache?.pointer !== pointer) throw collectionStorageError();
  return collectionCache.value;
}

async function hydrateCollection() {
  let pointer = collectionPointer();
  while (pointer && pointer !== collectionCache?.pointer) {
    const value = await syncStorageOperation(collectionTransaction('readonly', (store) =>
      store.get(collectionKey + pointer),
    ));
    if (pointer !== collectionPointer()) {
      pointer = collectionPointer();
      continue;
    }
    if (typeof value !== 'string') throw collectionStorageError();
    syncProjectStorage('collection', value);
    collectionCache = { pointer, value };
    state.collection = loadCollection();
    state._ownedSet = null;
    state._colDirty = true;
  }
}

function discardCollectionSnapshot(key, pointer) {
  if (pointer?.startsWith(collectionMarker))
    collectionTransaction('readwrite', (store) => store.delete(key + pointer)).catch(() => {});
}

// The previous snapshot remains readable until both the write and the pointer
// switch succeed. A different tab or an edit during a download wins the race.
async function commitCollection(value, { key = collectionKey, validate = () => {} } = {}) {
  const prior = nativeStorageGet.call(localStorage, key);
  if (!prior?.startsWith(collectionMarker)) {
    const packed = packWorkspaceJSON(key, value);
    if (packed.length < 1_000_000) {
      try {
        nativeStorageSet.call(localStorage, key, packed);
        return;
      } catch (error) {
        if (error.name !== 'QuotaExceededError') throw error;
      }
    }
  }
  const pointer = collectionMarker + crypto.randomUUID();
  await syncStorageOperation(collectionTransaction('readwrite', (store) => store.put(value, key + pointer)));
  try {
    validate();
    if (nativeStorageGet.call(localStorage, key) !== prior) throw new Error('collection_changed');
    _lsSetRaw.call(localStorage, key, pointer);
    if (key === collectionKey) collectionCache = { pointer, value };
  } catch (error) {
    discardCollectionSnapshot(key, pointer);
    throw error;
  }
  discardCollectionSnapshot(key, prior);
}

function saveLocalCollection(value) {
  collectionEdit++;
  const tracked = !_syncQuiet;
  const write = async () => {
    const previous = localStorage.getItem(collectionKey);
    await commitCollection(value);
    if (tracked) syncTrackStorage('collection', previous, value);
    collectionSaveError = null;
  };
  // Preserve synchronous change tracking for the ordinary localStorage path.
  if (!collectionJob && !collectionPointer() && value.length < 1_000_000) {
    try {
      localStorage.setItem(collectionKey, value);
      collectionSaveError = null;
      return;
    } catch (error) {
      if (error.name !== 'QuotaExceededError') throw error;
    }
  }
  const job = (collectionJob ? collectionJob.then(write) : write())
    .catch((error) => {
      collectionSaveError = error.name === 'QuotaExceededError' ? error : collectionStorageError();
      toast('Could not save your collection locally. Keep this tab open and make a backup.');
    })
    .finally(() => {
      if (job === collectionJob) collectionJob = null;
    });
  collectionJob = job;
}

async function flushCollection() {
  while (collectionJob) await collectionJob;
  if (collectionSaveError) throw collectionSaveError;
  await hydrateCollection();
}

window.addEventListener('storage', (event) => {
  if (event.key === collectionKey && event.newValue?.startsWith(collectionMarker))
    hydrateCollection().catch(() =>
      toast('Could not open the saved collection. Reload Deckhand to retry.'),
    );
});
