// Animation Studio: the data model, the rules that clean a saved project, and the script-splitting helpers.
// No imports on purpose: the browser and the Netlify functions both use this file.

export const ASPECTS = ["16:9", "9:16", "1:1", "2.39:1"] as const;
export type Aspect = (typeof ASPECTS)[number];
export const SHOT_STATUSES = ["todo", "drafting", "approved", "locked"] as const;
export type ShotStatus = (typeof SHOT_STATUSES)[number];
export const SHOT_KINDS = ["hero", "filler"] as const;
export type ShotKind = (typeof SHOT_KINDS)[number];

export const LIMITS = { shots: 300, characters: 40, locations: 40, props: 40, script: 60000 } as const;

export interface Character { id: string; name: string; look: string }
export interface Place { id: string; name: string; look: string }
/** A prop that recurs (the compass, the key, the coat): described once, tagged into the shots that use it. */
export type Prop = Character;
export interface Shot {
  id: string;
  scene: string;
  title: string;
  /** What happens in the picture. */
  action: string;
  /** Plain-language camera: "wide, low angle", "slow push-in on her face". */
  camera: string;
  seconds: number;
  characterIds: string[];
  /** Props that appear in this shot (optional). */
  propIds: string[];
  locationId: string;
  /** hero = gets a real video clip; filler = a still with a pan or zoom added in the editor. */
  kind: ShotKind;
  /** Status of the still picture. */
  status: ShotStatus;
  imageAttempts: number;
  videoAttempts: number;
  /** Attempts the owner deliberately allowed beyond the project cap. */
  extraImageAttempts: number;
  extraVideoAttempts: number;
  /** Hero shots: the video clip has been approved. */
  videoDone: boolean;
  /** Blank = built automatically from the style, cast and shot. */
  imagePrompt: string;
  motionPrompt: string;
  dialogue: string;
  notes: string;
}
export interface Style { look: string; negative: string; aspect: Aspect }
export interface Budget {
  total: number;
  unit: string;
  /** Cost of one picture attempt (0 when pictures are free, for example inside a subscription). */
  imageCost: number;
  /** Cost of one second of generated video. */
  videoCostPerSec: number;
  maxImageAttempts: number;
  maxVideoAttempts: number;
  targetSeconds: number;
}
export interface AnimProject {
  id: string;
  title: string;
  logline: string;
  /** Set to "guest" for projects made by the guest login. The guest sees only these. */
  owner?: "guest";
  script: string;
  style: Style;
  characters: Character[];
  locations: Place[];
  props: Prop[];
  shots: Shot[];
  budget: Budget;
  notes: string;
  /** Workflow steps ticked by hand (animatic reviewed, audio done, assembled). */
  ticks: Record<string, boolean>;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_BUDGET: Budget = { total: 20, unit: "USD", imageCost: 0.04, videoCostPerSec: 0.07, maxImageAttempts: 3, maxVideoAttempts: 2, targetSeconds: 150 };

// ---- small cleaners ----
const uid = () => globalThis.crypto.randomUUID();
const text = (v: unknown, max: number) => (v == null ? "" : String(v)).replace(/\r\n/g, "\n").slice(0, max);
const one = (v: unknown, max: number) => text(v, max * 2).replace(/\s+/g, " ").trim().slice(0, max);
const int = (v: unknown, min: number, max: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
const money = (v: unknown, min: number, max: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 10000) / 10000)) : d; };
const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => ((list as readonly string[]).includes(String(v)) ? (v as T) : d);
const idOf = (v: unknown, seen: Set<string>) => {
  let s = typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : uid();
  if (seen.has(s)) s = uid();
  seen.add(s);
  return s;
};
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function newShot(init: Partial<Shot> = {}): Shot {
  return {
    id: uid(), scene: "", title: "", action: "", camera: "", seconds: 4, characterIds: [], propIds: [], locationId: "", kind: "filler", status: "todo",
    imageAttempts: 0, videoAttempts: 0, extraImageAttempts: 0, extraVideoAttempts: 0, videoDone: false, imagePrompt: "", motionPrompt: "", dialogue: "", notes: "",
    ...init,
  };
}

function cleanShot(raw: unknown, seen: Set<string>, charIds: Set<string>, locIds: Set<string>, propIds: Set<string>): Shot {
  const o = rec(raw);
  const ids = Array.isArray(o.characterIds) ? [...new Set(o.characterIds.map(String))].filter((x) => charIds.has(x)).slice(0, 12) : [];
  return {
    id: idOf(o.id, seen),
    scene: one(o.scene, 120),
    title: one(o.title, 120),
    action: text(o.action, 1500),
    camera: one(o.camera, 300),
    seconds: int(o.seconds, 1, 60, 4),
    characterIds: ids,
    propIds: Array.isArray(o.propIds) ? [...new Set(o.propIds.map(String))].filter((x) => propIds.has(x)).slice(0, 12) : [],
    locationId: locIds.has(String(o.locationId)) ? String(o.locationId) : "",
    kind: pick(o.kind, SHOT_KINDS, "filler"),
    status: pick(o.status, SHOT_STATUSES, "todo"),
    imageAttempts: int(o.imageAttempts, 0, 99, 0),
    videoAttempts: int(o.videoAttempts, 0, 99, 0),
    extraImageAttempts: int(o.extraImageAttempts, 0, 99, 0),
    extraVideoAttempts: int(o.extraVideoAttempts, 0, 99, 0),
    videoDone: o.videoDone === true,
    imagePrompt: text(o.imagePrompt, 3000),
    motionPrompt: text(o.motionPrompt, 2000),
    dialogue: text(o.dialogue, 1000),
    notes: text(o.notes, 1000),
  };
}

function cleanNamed(raw: unknown, max: number): { id: string; name: string; look: string }[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: { id: string; name: string; look: string }[] = [];
  for (const r of raw.slice(0, max)) {
    const o = rec(r);
    out.push({ id: idOf(o.id, seen), name: one(o.name, 60) || "Untitled", look: text(o.look, 1200) });
  }
  return out;
}

/** Turns anything a browser sends into a safe, complete project. Fields missing from `raw` fall back to `base`. */
export function cleanProject(raw: unknown, base?: AnimProject): AnimProject {
  const o = rec(raw);
  const b = base;
  const pickv = <K extends keyof AnimProject>(k: K): unknown => (k in o ? o[k] : b?.[k]);
  const characters = cleanNamed(pickv("characters"), LIMITS.characters);
  const locations = cleanNamed(pickv("locations"), LIMITS.locations);
  const charIds = new Set(characters.map((c) => c.id));
  const locIds = new Set(locations.map((c) => c.id));
  const props = cleanNamed(pickv("props"), LIMITS.props);
  const propIds = new Set(props.map((c) => c.id));
  const shotSeen = new Set<string>();
  const rawShots = pickv("shots");
  const shots = Array.isArray(rawShots) ? rawShots.slice(0, LIMITS.shots).map((s) => cleanShot(s, shotSeen, charIds, locIds, propIds)) : [];
  const st = rec(pickv("style"));
  const bd = rec(pickv("budget"));
  const tk = rec(pickv("ticks"));
  const ticks: Record<string, boolean> = {};
  for (const k of Object.keys(tk).slice(0, 30)) if (/^[a-z0-9_-]{1,40}$/i.test(k)) ticks[k] = tk[k] === true;
  const now = new Date().toISOString();
  return {
    id: b?.id ?? (typeof o.id === "string" && /^[0-9a-f-]{36}$/.test(o.id) ? o.id : uid()),
    title: one(pickv("title"), 120) || "Untitled film",
    logline: one(pickv("logline"), 400),
    ...((b?.owner ?? (o.owner === "guest" ? "guest" : undefined)) ? { owner: "guest" as const } : {}),
    script: text(pickv("script"), LIMITS.script),
    style: { look: text(st.look, 1500), negative: text(st.negative, 600), aspect: pick(st.aspect, ASPECTS, "16:9") },
    characters,
    locations,
    props,
    shots,
    budget: {
      total: money(bd.total, 0, 100000, DEFAULT_BUDGET.total),
      unit: one(bd.unit, 12) || DEFAULT_BUDGET.unit,
      imageCost: money(bd.imageCost, 0, 100, DEFAULT_BUDGET.imageCost),
      videoCostPerSec: money(bd.videoCostPerSec, 0, 100, DEFAULT_BUDGET.videoCostPerSec),
      maxImageAttempts: int(bd.maxImageAttempts, 1, 20, DEFAULT_BUDGET.maxImageAttempts),
      maxVideoAttempts: int(bd.maxVideoAttempts, 1, 20, DEFAULT_BUDGET.maxVideoAttempts),
      targetSeconds: int(bd.targetSeconds, 5, 36000, DEFAULT_BUDGET.targetSeconds),
    },
    notes: text(pickv("notes"), 4000),
    ticks,
    createdAt: b?.createdAt ?? now,
    updatedAt: now,
  };
}

export function newProject(init: { title?: string; owner?: "guest" } = {}): AnimProject {
  return cleanProject({ title: init.title, owner: init.owner, shots: [], characters: [], locations: [] });
}

// ---- script breakdown: shape of the AI answer, and how it is merged into a project ----
export interface BreakdownShot { scene: string; title: string; action: string; camera: string; seconds: number; characters: string[]; location: string; kind: ShotKind; dialogue: string }
export interface BreakdownResult {
  title: string;
  logline: string;
  style: { look: string; negative: string };
  characters: { name: string; look: string }[];
  locations: { name: string; look: string }[];
  shots: BreakdownShot[];
}

/** Reads the AI's JSON answer. Throws a plain-English error when there is nothing usable. */
export function parseBreakdown(answer: string, maxShots: number): BreakdownResult {
  const a = answer.indexOf("{");
  const z = answer.lastIndexOf("}");
  if (a < 0 || z <= a) throw new Error("The AI answered without a shot list. Try again, or use the free split by scene headings.");
  let o: Record<string, unknown>;
  try { o = rec(JSON.parse(answer.slice(a, z + 1))); } catch { throw new Error("The AI's answer was cut off or not valid. Try again with fewer shots."); }
  const named = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n).map((x) => ({ name: one(rec(x).name, 60), look: text(rec(x).look, 1200) })).filter((x) => x.name) : []);
  const shots: BreakdownShot[] = (Array.isArray(o.shots) ? o.shots : []).slice(0, Math.max(1, maxShots)).map((x) => {
    const s = rec(x);
    return {
      scene: one(s.scene, 120), title: one(s.title, 120), action: text(s.action, 1500), camera: one(s.camera, 300), seconds: int(s.seconds, 1, 12, 4),
      characters: Array.isArray(s.characters) ? s.characters.map((c) => one(c, 60)).filter(Boolean).slice(0, 12) : [], location: one(s.location, 60),
      kind: pick(s.kind, SHOT_KINDS, "filler"), dialogue: text(s.dialogue, 1000),
    };
  }).filter((s) => s.action.trim());
  if (!shots.length) throw new Error("The AI answer had no usable shots. Try again, or use the free split by scene headings.");
  const st = rec(o.style);
  return { title: one(o.title, 120), logline: one(o.logline, 400), style: { look: text(st.look, 1500), negative: text(st.negative, 600) }, characters: named(o.characters, LIMITS.characters), locations: named(o.locations, LIMITS.locations), shots };
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Adds a breakdown to a project. Existing shots, cast and style are never changed or replaced. */
export function applyBreakdown(p: AnimProject, r: BreakdownResult): { project: AnimProject; addedShots: number; addedCharacters: number; addedLocations: number } {
  const characters = [...p.characters];
  const locations = [...p.locations];
  let addedCharacters = 0;
  let addedLocations = 0;
  // An existing entry is never rewritten, but one with an empty look takes the new description (nothing is lost by filling a blank).
  const fill = (list: { id: string; name: string; look: string }[], id: string, look: string) => {
    const i = list.findIndex((x) => x.id === id);
    if (i >= 0 && !list[i].look.trim() && look.trim()) list[i] = { ...list[i], look };
  };
  const charId = (name: string, look = "") => {
    const hit = characters.find((c) => same(c.name, name));
    if (hit) { fill(characters, hit.id, look); return hit.id; }
    if (characters.length >= LIMITS.characters) return "";
    const c = { id: uid(), name, look }; characters.push(c); addedCharacters++; return c.id;
  };
  const locId = (name: string, look = "") => {
    if (!name) return "";
    const hit = locations.find((c) => same(c.name, name));
    if (hit) { fill(locations, hit.id, look); return hit.id; }
    if (locations.length >= LIMITS.locations) return "";
    const c = { id: uid(), name, look }; locations.push(c); addedLocations++; return c.id;
  };
  r.characters.forEach((c) => charId(c.name, c.look));
  r.locations.forEach((l) => locId(l.name, l.look));
  const room = Math.max(0, LIMITS.shots - p.shots.length);
  const added = r.shots.slice(0, room).map((s) => newShot({
    scene: s.scene, title: s.title, action: s.action, camera: s.camera, seconds: s.seconds, kind: s.kind, dialogue: s.dialogue,
    characterIds: [...new Set(s.characters.map((n) => charId(n)).filter(Boolean))], locationId: locId(s.location),
  }));
  const project: AnimProject = {
    ...p,
    title: p.title && p.title !== "Untitled film" ? p.title : r.title || p.title,
    logline: p.logline || r.logline,
    style: { ...p.style, look: p.style.look.trim() ? p.style.look : r.style.look, negative: p.style.negative.trim() ? p.style.negative : r.style.negative },
    characters, locations, shots: [...p.shots, ...added],
  };
  return { project, addedShots: added.length, addedCharacters, addedLocations };
}

const SLUG = /^\s*(?:\d+[.)]?\s*)?((?:INT|EXT|INT\.?\/EXT|EXT\.?\/INT|I\/E)\b\.?.*|SCENE\s+\d+.*)$/i;
const CUE = /^[A-Z][A-Z0-9 .'-]{1,28}$/;
const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Free split: one placeholder shot for every scene heading (INT./EXT. or "SCENE 3"), no AI and no cost. */
export function splitByHeadings(script: string): BreakdownResult {
  const lines = script.replace(/\r\n/g, "\n").split("\n");
  const heads: { at: number; name: string }[] = [];
  lines.forEach((ln, i) => { const m = SLUG.exec(ln.trim()); if (m) heads.push({ at: i, name: one(m[1], 120) }); });
  if (!heads.length) throw new Error("No scene headings found (lines starting INT., EXT. or SCENE 1). Use the AI breakdown instead, or add shots by hand.");
  const cast = new Map<string, number>();
  const places = new Map<string, string>();
  const shots: BreakdownShot[] = heads.map((h, k) => {
    const body = lines.slice(h.at + 1, k + 1 < heads.length ? heads[k + 1].at : lines.length);
    // Walk the scene line by line: a character cue starts a speech that runs to the next blank line. Everything else is action.
    const para: string[] = [];
    const names = new Set<string>();
    let speaking = false;
    for (const raw of body) {
      const t = raw.trim();
      if (!t) { speaking = false; continue; }
      if (speaking) continue;
      const cue = t.replace(/\s*\(.*\)$/, "");
      if (CUE.test(cue) && !SLUG.test(cue) && !/^(CUT|FADE|DISSOLVE|THE END|CONTINUED)\b/.test(cue)) { names.add(titleCase(cue)); speaking = true; continue; }
      if (/^\(.*\)$/.test(t)) continue;
      para.push(t);
    }
    names.forEach((n) => cast.set(n, (cast.get(n) ?? 0) + 1));
    const loc = one(h.name.replace(/^(?:INT|EXT|INT\.?\/EXT|EXT\.?\/INT|I\/E)\.?\s*/i, "").replace(/\s+-\s+.*$/, ""), 60);
    if (loc && !/^SCENE\s+\d+/i.test(h.name)) places.set(loc.toLowerCase(), titleCase(loc));
    return { scene: h.name, title: "Establishing shot", action: para.slice(0, 2).join(" ").slice(0, 600) || h.name, camera: "wide establishing shot", seconds: 5, characters: [...names].slice(0, 6), location: /^SCENE\s+\d+/i.test(h.name) ? "" : titleCase(loc), kind: "filler" as ShotKind, dialogue: "" };
  });
  return {
    title: "", logline: "", style: { look: "", negative: "" },
    characters: [...cast.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name]) => ({ name, look: "" })),
    locations: [...places.values()].slice(0, 20).map((name) => ({ name, look: "" })),
    shots,
  };
}
