// Restore points are stored one per blob, outside the book, so a book stays small however many restore points it has.
// The book keeps only a light entry for each (name, date, section count). Pure logic here; storage is passed in.

export const SNAP_KEEP = 10;

export interface SnapIO {
  put(bookId: string, snap: Record<string, unknown>): Promise<number>; // returns the stored size in characters, after reading it back
  del(bookId: string, ids: string[]): Promise<void>;
}

type Snap = Record<string, unknown>;
const isObj = (v: unknown): v is Snap => !!v && typeof v === "object" && !Array.isArray(v);
export const isLight = (s: unknown): boolean => isObj(s) && s.light === true;

export function lightOf(s: Snap, bytes: number): Snap {
  const secs = Array.isArray(s.sections) ? s.sections.length : Number(s.sectionCount ?? 0);
  return { id: String(s.id), at: String(s.at ?? ""), label: String(s.label ?? ""), title: "", subtitle: "", notes: "", styleBible: "", sections: [], light: true, sectionCount: secs, bytes };
}

/** True when the book still carries full restore points (an older book, before they were moved out). */
export const hasHeavySnapshots = (studio: unknown): boolean =>
  isObj(studio) && Array.isArray(studio.snapshots) && studio.snapshots.some((s) => isObj(s) && !isLight(s));

/**
 * Turns the restore points a browser sent into light entries.
 * - A full restore point is written to its own blob and read back before the light entry replaces it.
 * - A light entry is kept only if the stored book already has it (the stored copy wins; the browser cannot invent one).
 * - Only the newest SNAP_KEEP are kept; blobs of the ones dropped are deleted.
 */
export async function splitSnapshots(io: SnapIO, bookId: string, incoming: unknown, stored: unknown): Promise<Snap[]> {
  const storedList = (Array.isArray(stored) ? stored : []).filter(isObj);
  const storedLight = new Map(storedList.filter(isLight).map((s) => [String(s.id), s]));
  const out: Snap[] = [];
  const written: string[] = [];
  for (const s of Array.isArray(incoming) ? incoming : []) {
    if (!isObj(s) || typeof s.id !== "string" || !s.id) continue;
    if (isLight(s)) { const m = storedLight.get(s.id); if (m) out.push(m); continue; }
    if (!Array.isArray(s.sections)) continue;
    const bytes = await io.put(bookId, s);
    written.push(s.id);
    out.push(lightOf(s, bytes));
  }
  const keep = out.slice(-SNAP_KEEP);
  const keepIds = new Set(keep.map((s) => String(s.id)));
  const gone = [...new Set([...storedList.map((s) => String(s.id)), ...written])].filter((id) => !keepIds.has(id));
  if (gone.length) await io.del(bookId, gone);
  return keep;
}
