/* Persistent storage: IndexedDB, localStorage fallback.
   The state and its sync mark (which cloud revision it came from) are written in one transaction so they always match. */
(function (root) {
  'use strict';
  const DB = 'cashfull', STORE = 'kv', KEY = 'state', MARK = 'sync';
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
  async function get(key) {
    try {
      const db = await open();
      return await new Promise((res, rej) => {
        const q = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
        q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error);
      });
    } catch (e) {
      try { const s = localStorage.getItem('cashfull:' + key); return s ? JSON.parse(s) : null; } catch (_) { return null; }
    }
  }
  const load = () => get(KEY), loadMark = () => get(MARK);
  async function save(state, mark) {
    try {
      const db = await open();
      await new Promise((res, rej) => {
        const tx = db.transaction(STORE, 'readwrite'), s = tx.objectStore(STORE);
        s.put(state, KEY);
        if (mark) s.put(mark, MARK); else s.delete(MARK);
        tx.oncomplete = res; tx.onerror = tx.onabort = () => rej(tx.error);
      });
    } catch (e) {
      try {
        localStorage.setItem('cashfull:' + KEY, JSON.stringify(state));
        if (mark) localStorage.setItem('cashfull:' + MARK, JSON.stringify(mark)); else localStorage.removeItem('cashfull:' + MARK);
      } catch (_) { throw e; }
    }
  }
  async function persist() {
    try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (_) {}
    return false;
  }
  root.Store = { load, loadMark, save, persist };
})(window);
