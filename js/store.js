/* Remembers the last picture, paints and progress on this device. */
const open = () => new Promise((ok, no) => { const r = indexedDB.open('paintable', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let db; const tx = async (m, f) => { db = db || await open(); return new Promise((ok, no) => { const r = f(db.transaction('kv', m).objectStore('kv')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
export const get = k => tx('readonly', s => s.get(k)).catch(() => undefined);
export const set = (k, v) => tx('readwrite', s => s.put(v, k)).catch(() => {});
