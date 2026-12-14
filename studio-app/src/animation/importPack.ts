// Reads a handoff / setup sheet (Markdown or plain text) and fills an Animation Studio film from it. Pure code: no AI and no cost.
// A sheet is understood by its section headings (## ...): film, style, always avoid, cast, places. A plain script (SCENE 1, INT./EXT.) is loaded as the script.
import { ASPECTS, LIMITS, type AnimProject, type Aspect } from "./model";

export interface PackEntry { name: string; look: string }
export interface Pack {
  title: string;
  logline: string;
  aspect: Aspect | "";
  style: string;
  avoid: string;
  characters: PackEntry[];
  places: PackEntry[];
  props: PackEntry[];
  /** Set when the file is a plain script rather than a setup sheet. */
  script: string;
}

const clean = (s: string) => s.replace(/\*\*|__/g, "").replace(/[ \t]+/g, " ").trim();
const SECTION = (heading: string): "film" | "style" | "avoid" | "cast" | "places" | "props" | "" => {
  const h = heading.toLowerCase();
  if (/\bavoid\b/.test(h)) return "avoid";
  if (/\bstyle\b/.test(h)) return "style";
  if (/\bprops?\b/.test(h)) return "props";
  if (/\bplaces?\b|\blocations?\b|\benvironments?\b/.test(h)) return "places";
  if (/\bcast\b|\bcharacters?\b/.test(h)) return "cast";
  if (/\bfilm\b|\bproject\b/.test(h)) return "film";
  return "";
};

const entries = (body: string): PackEntry[] => {
  const out: PackEntry[] = [];
  for (const raw of body.split("\n")) {
    const m = /^\s*(?:[-*]\s+)?\**([^:#\n*]{2,60}?)\**:\s+(.{10,})$/.exec(raw);
    if (m) out.push({ name: clean(m[1]), look: clean(m[2]) });
  }
  return out;
};

/** Props are often written run-on: "PROP-001 Name: look. PROP-002 name, look." Split on the PROP-nnn tags first. */
const propEntries = (body: string): PackEntry[] => {
  const tagged = body.split(/(?=\bPROP-\d{2,4}\b)/).map((x) => x.trim()).filter((x) => /^PROP-\d/.test(x));
  if (!tagged.length) return entries(body);
  return tagged.flatMap((seg) => {
    const rest = clean(seg.replace(/^PROP-\d+\s*[:.\-–—]?\s*/, "").replace(/\.$/, ""));
    if (rest.length < 3) return [];
    const cut = /^([^:(]{2,60}?):\s*(.{4,})$/.exec(rest) ?? /^([^:,(]{2,60}),\s*(.{4,})$/.exec(rest);
    const cap = (t: string) => t.trim().replace(/^./, (c) => c.toUpperCase());
    return cut ? [{ name: cap(cut[1]), look: cut[2].trim() }] : [{ name: cap(rest.replace(/\s*\(.*$/, "")).slice(0, 60), look: rest }];
  });
};

export function parsePack(text: string): Pack {
  const src = text.replace(/\r\n/g, "\n");
  const pack: Pack = { title: "", logline: "", aspect: "", style: "", avoid: "", characters: [], places: [], props: [], script: "" };
  const parts = src.split(/^##\s+/m);
  let known = 0;
  for (const part of parts.slice(1)) {
    const nl = part.indexOf("\n");
    const heading = nl < 0 ? part : part.slice(0, nl);
    const body = nl < 0 ? "" : part.slice(nl + 1).trim();
    const kind = SECTION(heading);
    if (!kind) continue;
    known++;
    if (kind === "film") {
      const t = /title:\s*\*\*(.+?)\*\*/i.exec(body) ?? /title:\s*([^.\n]+)/i.exec(body);
      if (t) pack.title = clean(t[1]);
      const l = /logline:\s*(.+)/i.exec(body);
      if (l) pack.logline = clean(l[1]);
      const a = /\b(2\.39:1|16:9|9:16|1:1)\b/.exec(body);
      if (a && (ASPECTS as readonly string[]).includes(a[1])) pack.aspect = a[1] as Aspect;
    } else if (kind === "style") pack.style = clean(body.replace(/\n+/g, " "));
    else if (kind === "avoid") pack.avoid = clean(body.replace(/\n+/g, " "));
    else if (kind === "cast") pack.characters.push(...entries(body));
    else if (kind === "props") pack.props.push(...propEntries(body));
    else pack.places.push(...entries(body));
  }
  if (!known && /^\s*(?:SCENE\s+\d+|INT\.|EXT\.)/im.test(src)) pack.script = src.trim();
  return pack;
}

export interface ApplyReport { lines: string[]; changed: boolean }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Merges a sheet into a film without ever replacing something already written: blanks are filled, new names are added, the rest is kept. */
export function applyPack(p: AnimProject, k: Pack): { project: AnimProject; report: ApplyReport } {
  const lines: string[] = [];
  let next: AnimProject = { ...p };
  const set = (patch: Partial<AnimProject>) => { next = { ...next, ...patch }; };

  if (k.title && (!p.title.trim() || /^untitled film$/i.test(p.title.trim()))) { set({ title: k.title.slice(0, 120) }); lines.push(`Title set to "${k.title.slice(0, 120)}".`); }
  else if (k.title && norm(k.title) !== norm(p.title)) lines.push(`Kept your title "${p.title}" (the sheet says "${k.title}").`);
  if (k.logline) { if (!p.logline.trim()) { set({ logline: k.logline.slice(0, 400) }); lines.push("Logline filled."); } else lines.push("Kept your logline."); }
  if (k.aspect) {
    if (!p.shots.length && p.style.aspect === "16:9" && k.aspect !== p.style.aspect) { set({ style: { ...next.style, aspect: k.aspect } }); lines.push(`Frame shape set to ${k.aspect}.`); }
    else if (k.aspect !== p.style.aspect) lines.push(`Kept frame shape ${p.style.aspect} (the sheet says ${k.aspect}).`);
  }
  if (k.style) { if (!p.style.look.trim()) { set({ style: { ...next.style, look: k.style.slice(0, 1500) } }); lines.push("Style paragraph filled."); } else lines.push("Kept your style paragraph."); }
  if (k.avoid) { if (!p.style.negative.trim()) { set({ style: { ...next.style, negative: k.avoid.slice(0, 600) } }); lines.push("Always-avoid list filled."); } else lines.push("Kept your always-avoid list."); }

  const merge = (key: "characters" | "locations" | "props", list: PackEntry[], label: string, max: number) => {
    if (!list.length) return;
    const cur = [...next[key]];
    let added = 0, filled = 0, kept = 0, skipped = 0;
    for (const e of list) {
      const i = cur.findIndex((x) => norm(x.name) === norm(e.name));
      if (i >= 0) { if (!cur[i].look.trim()) { cur[i] = { ...cur[i], look: e.look.slice(0, 1200) }; filled++; } else kept++; }
      else if (cur.length >= max) skipped++;
      else { cur.push({ id: globalThis.crypto.randomUUID(), name: e.name.slice(0, 60), look: e.look.slice(0, 1200) }); added++; }
    }
    set({ [key]: cur } as Partial<AnimProject>);
    lines.push(`${label}: ${added} added, ${filled} blank looks filled, ${kept} already written (kept)${skipped ? `, ${skipped} skipped (limit ${max})` : ""}.`);
  };
  merge("characters", k.characters, "Cast", LIMITS.characters);
  merge("props", k.props, "Props", LIMITS.props);
  merge("locations", k.places, "Places", LIMITS.locations);

  if (k.script) {
    const room = LIMITS.script - p.script.length;
    const add = k.script.slice(0, Math.max(0, room - 2));
    if (!add) lines.push("The script box is full. Nothing was added.");
    else { set({ script: p.script.trim() ? `${p.script.replace(/\s+$/, "")}\n\n${add}` : add }); lines.push(`Script: ${add.length.toLocaleString()} characters added${add.length < k.script.length ? " (cut at the size limit)" : ""}.`); }
  }
  return { project: next, report: { lines, changed: lines.some((l) => !/^Kept/.test(l)) } };
}

/** Short description of what a sheet holds, for the preview before anything changes. */
export function describePack(k: Pack): string[] {
  const out: string[] = [];
  if (k.title) out.push(`Film title: ${k.title}`);
  if (k.logline) out.push("Logline");
  if (k.aspect) out.push(`Frame shape ${k.aspect}`);
  if (k.style) out.push("Style paragraph");
  if (k.avoid) out.push("Always-avoid list");
  if (k.characters.length) out.push(`${k.characters.length} characters: ${k.characters.map((c) => c.name).join(", ")}`);
  if (k.props.length) out.push(`${k.props.length} props: ${k.props.map((c) => c.name).join(", ")}`);
  if (k.places.length) out.push(`${k.places.length} places: ${k.places.map((c) => c.name).join(", ")}`);
  if (k.script) out.push(`Script of ${k.script.length.toLocaleString()} characters`);
  return out;
}
