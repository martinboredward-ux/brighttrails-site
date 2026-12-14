// Remembers the Make the film setup (pictures, positions, moves) inside this browser, so a refresh does not lose it.
// Nothing is uploaded: the pictures stay in this browser's own storage (IndexedDB), one entry per film.
import type { FilmState } from "./FilmTab";

const DB = "studio-film", STORE = "films";

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    if (typeof indexedDB === "undefined") { rej(new Error("no storage")); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error ?? new Error("storage error"));
  });
}

export async function loadFilm(id: string): Promise<FilmState | null> {
  try {
    const db = await open();
    return await new Promise((res) => {
      const q = db.transaction(STORE, "readonly").objectStore(STORE).get(id);
      q.onsuccess = () => { db.close(); res((q.result as FilmState | undefined) ?? null); };
      q.onerror = () => { db.close(); res(null); };
    });
  } catch { return null; }
}

export async function saveFilm(id: string, s: FilmState): Promise<boolean> {
  try {
    const db = await open();
    return await new Promise((res) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(s, id);
      tx.oncomplete = () => { db.close(); res(true); };
      tx.onerror = tx.onabort = () => { db.close(); res(false); };
    });
  } catch { return false; }
}

export async function forgetFilm(id: string): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((res) => { const tx = db.transaction(STORE, "readwrite"); tx.objectStore(STORE).delete(id); tx.oncomplete = tx.onerror = tx.onabort = () => { db.close(); res(); }; });
  } catch { /* nothing to forget */ }
}
