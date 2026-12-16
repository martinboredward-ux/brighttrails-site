// A backup file for the Make the film setup: one .zip holding every picture and the scene settings.
// It is made and read in this browser. Nothing is uploaded.
import { toBook, type FilmBook } from "./filmBook";

const TAG = "studio-film-backup";
const MAX_FILES = 400;
const mimeOf = (n: string) => (/\.mp3$/i.test(n) ? "audio/mpeg" : /\.m4a$/i.test(n) ? "audio/mp4" : /\.wav$/i.test(n) ? "audio/wav" : /\.ogg$/i.test(n) ? "audio/ogg" : /\.webm$/i.test(n) ? "audio/webm" : /\.png$/i.test(n) ? "image/png" : /\.jpe?g$/i.test(n) ? "image/jpeg" : /\.webp$/i.test(n) ? "image/webp" : /\.gif$/i.test(n) ? "image/gif" : "application/octet-stream");
const safe = (n: string) => n.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || "picture";

export async function backupBlob(book: FilmBook, title: string): Promise<Blob> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const paths = new Map<File, string>();
  let n = 0;
  const add = async (f: File | null): Promise<{ path: string; name: string } | null> => {
    if (!f) return null;
    let path = paths.get(f);
    if (!path) { path = `pictures/${String(++n).padStart(3, "0")}-${safe(f.name)}`; paths.set(f, path); zip.file(path, await f.arrayBuffer()); }
    return { path, name: f.name };
  };
  const sprites = [];
  for (const f of book.sprites) { const e = await add(f); if (e) sprites.push(e); }
  const scenes = [];
  for (const s of book.scenes) {
    const sounds = [];
    for (const x of s.sounds) sounds.push({ id: x.id, name: x.name, kind: x.kind, start: x.start, volume: x.volume, file: await add(x.file) });
    scenes.push({ id: s.id, name: s.name, plate: await add(s.plate), foreground: await add(s.foreground), layers: s.layers, settings: s.settings, selected: s.selected, sounds, music: s.music ? { file: await add(s.music.file), volume: s.music.volume } : null });
  }
  const music = await add(book.music);
  zip.file("film.json", JSON.stringify({ app: TAG, version: 1, title, current: book.current, fade: book.fade, sizes: book.sizes, mains: book.mains, music, musicVolume: book.musicVolume, sprites, scenes }, null, 1));
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "STORE" }); // pictures are already compressed
  return new Blob([bytes as BlobPart], { type: "application/zip" });
}

/** Read a backup made by backupBlob. Throws a plain-English error when the file is not one. */
export async function readBackup(data: Blob | ArrayBuffer | Uint8Array): Promise<FilmBook> {
  const { default: JSZip } = await import("jszip");
  let zip;
  try { zip = await JSZip.loadAsync(data as Blob); } catch { throw new Error("That file is not a film backup (it could not be opened as a .zip)."); }
  const meta = zip.file("film.json");
  if (!meta) throw new Error("That .zip is not a film backup (film.json is missing).");
  let j: Record<string, unknown>;
  try { j = JSON.parse(await meta.async("string")); } catch { throw new Error("The backup's film.json is damaged."); }
  if (j.app !== TAG || !Array.isArray(j.scenes)) throw new Error("That .zip is not a film backup made by Studio.");
  if (Object.keys(zip.files).length > MAX_FILES + 5) throw new Error("That backup has too many pictures to be one of ours.");
  const cache = new Map<string, File>();
  const get = async (e: unknown): Promise<File | null> => {
    if (!e || typeof e !== "object") return null;
    const { path, name } = e as { path?: unknown; name?: unknown };
    if (typeof path !== "string" || typeof name !== "string" || !name) return null;
    const hit = cache.get(path); if (hit) return hit;
    const entry = zip.file(path); if (!entry) return null;
    const f = new File([await entry.async("arraybuffer")], name, { type: mimeOf(name) });
    cache.set(path, f);
    return f;
  };
  const sprites: File[] = [];
  for (const e of Array.isArray(j.sprites) ? j.sprites : []) { const f = await get(e); if (f) sprites.push(f); }
  const scenes = [];
  for (const raw of j.scenes as Record<string, unknown>[]) {
    if (!raw || typeof raw !== "object") continue;
    const sounds = [];
    for (const x of Array.isArray(raw.sounds) ? (raw.sounds as Record<string, unknown>[]) : []) if (x && typeof x === "object") sounds.push({ ...x, file: await get(x.file) });
    const m = raw.music && typeof raw.music === "object" ? (raw.music as Record<string, unknown>) : null;
    scenes.push({ ...raw, plate: await get(raw.plate), foreground: await get(raw.foreground), sounds, music: m ? { file: await get(m.file), volume: m.volume } : null });
  }
  return toBook({ sprites, scenes, current: j.current, fade: j.fade, sizes: j.sizes, mains: j.mains, music: await get(j.music), musicVolume: j.musicVolume });
}
