/* Stockage local (IndexedDB). Rien ne quitte l'appareil. */
(function (root) {
  'use strict';
  const DB_NAME = 'desserte-maroc', VERSION = 1;
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('files')) d.createObjectStore('files', { keyPath: 'name' });
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }
  function tx(store, mode, fn) {
    return open().then(d => new Promise((resolve, reject) => {
      const t = d.transaction(store, mode);
      const s = t.objectStore(store);
      const out = fn(s);
      t.oncomplete = () => resolve(out && 'result' in out ? out.result : out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }
  root.Store = {
    allFiles: () => tx('files', 'readonly', s => s.getAll()),
    putFile: f => tx('files', 'readwrite', s => s.put(f)),
    deleteFile: name => tx('files', 'readwrite', s => s.delete(name)),
    getSetting: k => tx('settings', 'readonly', s => s.get(k)),
    setSetting: (k, v) => tx('settings', 'readwrite', s => s.put(v, k)),
    wipe: () => open().then(d => { d.close(); dbp = null; return new Promise((res, rej) => { const r = indexedDB.deleteDatabase(DB_NAME); r.onsuccess = res; r.onerror = () => rej(r.error); r.onblocked = res; }); }),
    persist: () => (navigator.storage && navigator.storage.persist ? navigator.storage.persist() : Promise.resolve(false))
  };
})(self);
