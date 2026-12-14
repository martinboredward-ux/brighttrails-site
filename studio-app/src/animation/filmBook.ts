// The Make the film setup for one film: one shared pool of character cut-outs, and any number of scenes.
// Each scene has its own room picture, characters (positions, size, moves) and film settings.
// Films saved before scenes existed (one room, one set of characters) become "Scene 1".
import { defaultFilm, type FilmLayer, type FilmSettings } from "./film";

export interface FilmScene { id: string; name: string; plate: File | null; layers: FilmLayer[]; settings: FilmSettings; selected: string }
export interface FilmBook { sprites: File[]; scenes: FilmScene[]; current: string }
/** One scene as the Film tab edits it: the scene's own parts plus the shared cut-outs. */
export interface FilmState { plate: File | null; sprites: File[]; layers: FilmLayer[]; settings: FilmSettings; selected: string }

export const MAX_SCENES = 40;

export const emptyScene = (id: string, name: string): FilmScene => ({ id, name, plate: null, layers: [], settings: defaultFilm(), selected: "" });
export const emptyBook = (): FilmBook => ({ sprites: [], scenes: [emptyScene("s1", "Scene 1")], current: "s1" });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Turn whatever was saved (nothing, the old single-room format, or this format) into a safe book. */
export function toBook(saved: unknown): FilmBook {
  if (!isObj(saved)) return emptyBook();
  if (Array.isArray(saved.scenes)) {
    const seen = new Set<string>();
    const scenes: FilmScene[] = [];
    for (const raw of saved.scenes as unknown[]) {
      if (!isObj(raw)) continue;
      let id = typeof raw.id === "string" && raw.id ? raw.id : `s${scenes.length + 1}`;
      while (seen.has(id)) id += "x";
      seen.add(id);
      scenes.push({ id, name: typeof raw.name === "string" && raw.name.trim() ? raw.name.slice(0, 60) : `Scene ${scenes.length + 1}`, plate: (raw.plate as File | null) ?? null, layers: arr<FilmLayer>(raw.layers), settings: isObj(raw.settings) ? (raw.settings as unknown as FilmSettings) : defaultFilm(), selected: typeof raw.selected === "string" ? raw.selected : "" });
    }
    if (!scenes.length) return { ...emptyBook(), sprites: arr<File>(saved.sprites) };
    const current = typeof saved.current === "string" && scenes.some((s) => s.id === saved.current) ? saved.current : scenes[0].id;
    return { sprites: arr<File>(saved.sprites), scenes: scenes.slice(0, MAX_SCENES), current };
  }
  // Old format: one room, one set of characters.
  const scene: FilmScene = { id: "s1", name: "Scene 1", plate: (saved.plate as File | null) ?? null, layers: arr<FilmLayer>(saved.layers), settings: isObj(saved.settings) ? (saved.settings as unknown as FilmSettings) : defaultFilm(), selected: typeof saved.selected === "string" ? saved.selected : "" };
  return { sprites: arr<File>(saved.sprites), scenes: [scene], current: "s1" };
}

export const currentScene = (b: FilmBook): FilmScene => b.scenes.find((s) => s.id === b.current) ?? b.scenes[0];

export function viewOf(b: FilmBook): FilmState {
  const s = currentScene(b);
  return { plate: s.plate, sprites: b.sprites, layers: s.layers, settings: s.settings, selected: s.selected };
}

/** Write an edited single-scene view back into the book (cut-outs are shared, the rest belongs to the current scene). */
export function applyView(b: FilmBook, v: FilmState): FilmBook {
  const id = currentScene(b).id;
  return { ...b, sprites: v.sprites, scenes: b.scenes.map((s) => (s.id === id ? { ...s, plate: v.plate, layers: v.layers, settings: v.settings, selected: v.selected } : s)) };
}

const newId = (b: FilmBook) => { let n = b.scenes.length + 1; let id = `s${Date.now().toString(36)}${n}`; while (b.scenes.some((s) => s.id === id)) id += "x"; return id; };

/** A new empty scene, placed after the current one and made current. */
export function addScene(b: FilmBook): FilmBook {
  if (b.scenes.length >= MAX_SCENES) return b;
  const sc = emptyScene(newId(b), `Scene ${b.scenes.length + 1}`);
  const at = b.scenes.findIndex((s) => s.id === b.current) + 1;
  return { ...b, scenes: [...b.scenes.slice(0, at), sc, ...b.scenes.slice(at)], current: sc.id };
}

/** A copy of the current scene (same room and characters), placed after it and made current. */
export function copyScene(b: FilmBook): FilmBook {
  if (b.scenes.length >= MAX_SCENES) return b;
  const cur = currentScene(b);
  const sc: FilmScene = { ...cur, id: newId(b), name: `${cur.name} copy`.slice(0, 60), layers: cur.layers.map((l) => ({ ...l })), settings: { ...cur.settings } };
  const at = b.scenes.findIndex((s) => s.id === cur.id) + 1;
  return { ...b, scenes: [...b.scenes.slice(0, at), sc, ...b.scenes.slice(at)], current: sc.id };
}

export function renameScene(b: FilmBook, name: string): FilmBook {
  const id = currentScene(b).id;
  return { ...b, scenes: b.scenes.map((s) => (s.id === id ? { ...s, name: name.slice(0, 60) } : s)) };
}

/** Delete the current scene. The last scene cannot be deleted. */
export function deleteScene(b: FilmBook): FilmBook {
  if (b.scenes.length <= 1) return b;
  const i = b.scenes.findIndex((s) => s.id === b.current);
  const scenes = b.scenes.filter((s) => s.id !== b.current);
  return { ...b, scenes, current: scenes[Math.min(i, scenes.length - 1)].id };
}

export const pickScene = (b: FilmBook, id: string): FilmBook => (b.scenes.some((s) => s.id === id) ? { ...b, current: id } : b);
