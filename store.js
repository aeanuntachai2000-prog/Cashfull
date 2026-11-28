/* Persistent storage: IndexedDB (single record), localStorage fallback. */
(function (root) {
  'use strict';
  const DB = 'cashfull', STORE = 'kv', KEY = 'state';
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      if (!('indexedDB' in root)) return rej(new Error('no idb'));
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function load() {
    try {
      const db = await open();
      return await new Promise((res, rej) => {
        const q = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
        q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error);
      });
    } catch (e) {
      try { const s = localStorage.getItem('cashfull:' + KEY); return s ? JSON.parse(s) : null; } catch (_) { return null; }
    }
  }
  async function save(state) {
    try {
      const db = await open();
      await new Promise((res, rej) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(state, KEY);
        tx.oncomplete = res; tx.onerror = () => rej(tx.error);
      });
    } catch (e) {
      try { localStorage.setItem('cashfull:' + KEY, JSON.stringify(state)); } catch (_) { throw e; }
    }
  }
  async function persist() {
    try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (_) {}
    return false;
  }
  root.Store = { load, save, persist };
})(window);
