// The Make the film setup for one film: one shared pool of character cut-outs, and any number of scenes.
// Each scene has its own room picture, characters (positions, size, moves) and film settings.
// Films saved before scenes existed (one room, one set of characters) become "Scene 1".
import { defaultFilm, FILM_LIMITS, newLayer, type FilmLayer, type FilmSettings } from "./film";

export interface FilmScene { id: string; name: string; plate: File | null; foreground: File | null; layers: FilmLayer[]; settings: FilmSettings; selected: string }
export interface FilmBook { sprites: File[]; scenes: FilmScene[]; current: string; /** Seconds of fade between scenes when all are recorded as one video. */ fade: number; /** A remembered standard size (height as a fraction of the frame) for each cut-out, by file name. A cut-out added to a scene starts at its standard size. */ sizes: Record<string, number>; /** File names of the cut-outs the user starred as main characters (shown on the Main tab of the cut-out list). */ mains: string[]; /** A music file to play under the whole video (mixed in when recorded), or null. */ music: File | null; /** How loud the music is, 0 to 1. */ musicVolume: number }
/** One scene as the Film tab edits it: the scene's own parts plus the shared cut-outs. */
export interface FilmState { plate: File | null; foreground: File | null; sprites: File[]; layers: FilmLayer[]; settings: FilmSettings; selected: string }

export const MAX_SCENES = 40;

export const emptyScene = (id: string, name: string): FilmScene => ({ id, name, plate: null, foreground: null, layers: [], settings: defaultFilm(), selected: "" });
export const DEFAULT_FADE = 0.5;
export const DEFAULT_MUSIC_VOLUME = 0.6;
export const emptyBook = (): FilmBook => ({ sprites: [], scenes: [emptyScene("s1", "Scene 1")], current: "s1", fade: DEFAULT_FADE, sizes: {}, mains: [], music: null, musicVolume: DEFAULT_MUSIC_VOLUME });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Make saved standard sizes safe: only real names, numbers held to the Size slider's range. */
export function cleanSizes(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw)) if (k && typeof v === "number" && Number.isFinite(v)) out[k] = Math.min(0.8, Math.max(0.01, v));
  return out;
}

/** Make a saved list of main-character names safe: real, unique names only. */
export function cleanMains(raw: unknown): string[] {
  const out: string[] = [];
  for (const v of Array.isArray(raw) ? raw : []) if (typeof v === "string" && v && !out.includes(v) && out.length < 300) out.push(v);
  return out;
}

/** Star or un-star a cut-out as a main character. */
export const toggleMain = (b: FilmBook, name: string): FilmBook => ({ ...b, mains: b.mains.includes(name) ? b.mains.filter((n) => n !== name) : [...b.mains, name] });

/** Names of cut-outs that some character in some scene uses as its second picture (blink copy or other pose). They are rarely placed by hand. */
export const secondPictures = (b: FilmBook): Set<string> => new Set(b.scenes.flatMap((s) => s.layers.map((l) => l.altName)).filter(Boolean));

/** The size a cut-out starts at when it is put in a scene (its remembered standard size, or null for the usual default). */
export const standardSize = (b: FilmBook, name: string): number | null => (typeof b.sizes?.[name] === "number" ? b.sizes[name] : null);

/** Remember this size as the cut-out's standard. */
export const rememberSize = (b: FilmBook, name: string, height: number): FilmBook => ({ ...b, sizes: { ...b.sizes, [name]: Math.min(0.8, Math.max(0.01, height)) } });

/** Remember the size and also set it on that cut-out in every scene. */
export function sizeEverywhere(b: FilmBook, name: string, height: number): FilmBook {
  const h = Math.min(0.8, Math.max(0.01, height));
  return { ...rememberSize(b, name, h), scenes: b.scenes.map((s) => ({ ...s, layers: s.layers.map((l) => (l.name === name ? { ...l, height: h } : l)) })) };
}

/** Depth: the new size of a character whose feet move from oldY to newY, when the ground fades into the distance at `horizon`. A character at the horizon would be tiny; one at the bottom edge is biggest. */
export function depthSize(height: number, oldY: number, newY: number, horizon: number): number {
  const a = Math.max(0.03, oldY - horizon), b = Math.max(0.03, newY - horizon);
  return Math.min(0.8, Math.max(0.01, height * (b / a)));
}

/** Make a saved or imported character layer safe: right types, numbers in range, missing fields filled in. */
export function cleanLayer(raw: unknown, i: number): FilmLayer | null {
  if (!isObj(raw) || typeof raw.name !== "string" || !raw.name) return null;
  const d = newLayer(typeof raw.id === "string" && raw.id ? raw.id : `l${i}`, raw.name);
  return {
    ...d,
    x: num(raw.x, d.x, 0, 1), y: num(raw.y, d.y, 0, 1), height: num(raw.height, d.height, 0.01, 1.5),
    shadow: typeof raw.shadow === "boolean" ? raw.shadow : d.shadow, sway: num(raw.sway, d.sway, 0, 12),
    slideTo: typeof raw.slideTo === "number" && Number.isFinite(raw.slideTo) ? Math.min(1, Math.max(0, raw.slideTo)) : null,
    altName: typeof raw.altName === "string" ? raw.altName : "", blinkEvery: num(raw.blinkEvery, 0, 0, 60), blinkLength: num(raw.blinkLength, d.blinkLength, 0.02, 5),
    flip: raw.flip === true,
    tilt: num(raw.tilt, 0, -90, 90),
  };
}
const layers = (v: unknown): FilmLayer[] => arr<unknown>(v).map(cleanLayer).filter((l): l is FilmLayer => !!l);
const file = (v: unknown): File | null => (isObj(v) && typeof v.name === "string" ? (v as unknown as File) : null);

/** Turn whatever was saved (nothing, the old single-room format, or this format) into a safe book. */
export function toBook(saved: unknown): FilmBook {
  if (!isObj(saved)) return emptyBook();
  const fade = num(saved.fade, DEFAULT_FADE, 0, 2);
  const sizes = cleanSizes(saved.sizes);
  const mains = cleanMains(saved.mains);
  const music = file(saved.music);
  const musicVolume = num(saved.musicVolume, DEFAULT_MUSIC_VOLUME, 0, 1);
  if (Array.isArray(saved.scenes)) {
    const seen = new Set<string>();
    const scenes: FilmScene[] = [];
    for (const raw of saved.scenes as unknown[]) {
      if (!isObj(raw)) continue;
      let id = typeof raw.id === "string" && raw.id ? raw.id : `s${scenes.length + 1}`;
      while (seen.has(id)) id += "x";
      seen.add(id);
      scenes.push({ id, name: typeof raw.name === "string" && raw.name.trim() ? raw.name.slice(0, 60) : `Scene ${scenes.length + 1}`, plate: file(raw.plate), foreground: file(raw.foreground), layers: layers(raw.layers), settings: isObj(raw.settings) ? (raw.settings as unknown as FilmSettings) : defaultFilm(), selected: typeof raw.selected === "string" ? raw.selected : "" });
    }
    if (!scenes.length) return { ...emptyBook(), fade, sizes, mains, music, musicVolume, sprites: arr<unknown>(saved.sprites).map(file).filter((f): f is File => !!f) };
    const current = typeof saved.current === "string" && scenes.some((s) => s.id === saved.current) ? saved.current : scenes[0].id;
    return { sprites: arr<unknown>(saved.sprites).map(file).filter((f): f is File => !!f), scenes: scenes.slice(0, MAX_SCENES), current, fade, sizes, mains, music, musicVolume };
  }
  // Old format: one room, one set of characters.
  const scene: FilmScene = { id: "s1", name: "Scene 1", plate: file(saved.plate), foreground: null, layers: layers(saved.layers), settings: isObj(saved.settings) ? (saved.settings as unknown as FilmSettings) : defaultFilm(), selected: typeof saved.selected === "string" ? saved.selected : "" };
  return { sprites: arr<unknown>(saved.sprites).map(file).filter((f): f is File => !!f), scenes: [scene], current: "s1", fade, sizes, mains, music, musicVolume };
}

export const currentScene = (b: FilmBook): FilmScene => b.scenes.find((s) => s.id === b.current) ?? b.scenes[0];

export function viewOf(b: FilmBook): FilmState {
  const s = currentScene(b);
  return { plate: s.plate, foreground: s.foreground, sprites: b.sprites, layers: s.layers, settings: s.settings, selected: s.selected };
}

/** Write an edited single-scene view back into the book (cut-outs are shared, the rest belongs to the current scene). */
export function applyView(b: FilmBook, v: FilmState): FilmBook {
  const id = currentScene(b).id;
  return { ...b, sprites: v.sprites, scenes: b.scenes.map((s) => (s.id === id ? { ...s, plate: v.plate, foreground: v.foreground, layers: v.layers, settings: v.settings, selected: v.selected } : s)) };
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

export const setFade = (b: FilmBook, seconds: number): FilmBook => ({ ...b, fade: num(seconds, DEFAULT_FADE, 0, 2) });

/** The scene just before the current one, or null when the current scene is the first. */
export function previousScene(b: FilmBook): FilmScene | null {
  const i = b.scenes.findIndex((s) => s.id === b.current);
  return i > 0 ? b.scenes[i - 1] : null;
}

/** Put the previous scene's characters into the current scene, with the same places, sizes, mirroring and blinks. Characters already in this scene are skipped, and the 12-character limit is kept. */
export function copyCharactersFromPrevious(b: FilmBook): FilmBook {
  const prev = previousScene(b);
  if (!prev) return b;
  const cur = currentScene(b);
  const have = new Set(cur.layers.map((l) => l.name));
  const room = Math.max(0, FILM_LIMITS.layers - cur.layers.length);
  const stamp = Date.now().toString(36);
  const added = prev.layers.filter((l) => !have.has(l.name)).slice(0, room).map((l, i) => ({ ...l, id: `l${stamp}c${i}`, slideTo: null }));
  if (!added.length) return b;
  return { ...b, scenes: b.scenes.map((s) => (s.id === cur.id ? { ...s, layers: [...s.layers, ...added], selected: added[0].id } : s)) };
}

export const TITLE_CARD_TEXT = "Find the book: The Missing Lighthouse Key";

/** Add a closing title card as the last scene: a plain background, 4 seconds, with a caption ready to edit. Put the book cover in as a cut-out. */
export function addTitleCard(b: FilmBook, background: File): FilmBook {
  if (b.scenes.length >= MAX_SCENES) return b;
  const sc: FilmScene = { ...emptyScene(newId(b), "Title card"), plate: background, settings: { ...defaultFilm(), seconds: 4, captions: [{ text: TITLE_CARD_TEXT, from: 0.3, to: 4 }] } };
  return { ...b, scenes: [...b.scenes, sc], current: sc.id };
}
