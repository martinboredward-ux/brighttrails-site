// Reference sheets on the person's own computer. Studio never uploads them: it only lists file names, shows thumbnails from the chosen folder and says which sheets to attach to a shot.
import type { AnimProject, Shot } from "./model";

export type AssetKind = "character" | "facial" | "prop" | "map" | "environment" | "other";
export interface AssetInfo { kind: AssetKind; characterIds: string[]; placeIds: string[] }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !["mrs", "club", "trail", "mysteries", "lanternside"].includes(w));
export const IMAGE_RE = /\.(png|jpe?g|webp|gif)$/i;

/** What a file is, from its name, and which characters and places it belongs to. */
export function classifyAsset(fileName: string, p: Pick<AnimProject, "characters" | "locations">): AssetInfo {
  const stem = fileName.replace(/\.[^.]+$/, "");
  const n = norm(stem);
  let kind: AssetKind = "other";
  if (/^prop\d|\bprop\b/i.test(stem.replace(/_/g, " "))) kind = "prop";
  else if (/facial|expression|mouth/i.test(stem)) kind = "facial";
  else if (/\bmap\b|map symbols|route/i.test(stem.replace(/_/g, " "))) kind = "map";
  else if (/^env[\s_-]?\d|reference board|environment|\bexterior\b|\binterior\b/i.test(stem)) kind = "environment";
  else if (/character|turnaround|reference sheet|sheet/i.test(stem)) kind = "character";

  const chars = p.characters;
  let characterIds = chars.filter((c) => norm(c.name).length >= 3 && n.includes(norm(c.name))).map((c) => c.id);
  if (!characterIds.length && kind !== "map" && kind !== "environment") {
    // A single distinctive word, such as "Theo" in PROP-005_Theo_Sketchbook, when only one character has it.
    characterIds = chars.filter((c) => words(c.name).some((w) => n.includes(w) && chars.filter((o) => words(o.name).includes(w)).length === 1)).map((c) => c.id);
  }
  if (characterIds.length && kind === "other") kind = "character";

  const placeIds = p.locations.filter((l) => {
    const full = norm(l.name);
    if (full.length >= 4 && n.includes(full)) return true;
    const w = words(l.name);
    return (kind === "environment" || kind === "map") && w.length > 0 && w.filter((x) => n.includes(x)).length >= Math.min(2, w.length);
  }).map((l) => l.id);
  return { kind, characterIds, placeIds };
}

export interface Sheet { name: string; why: string }

/** Which sheets to attach when a shot's picture is generated: character sheets for the people in it and the place's picture. */
export function sheetsForShot(s: Pick<Shot, "characterIds" | "locationId"> & { propIds?: string[] }, p: Pick<AnimProject, "characters" | "locations"> & { props?: { id: string; name: string }[] }, files: { name: string; info: AssetInfo }[]): Sheet[] {
  const out: Sheet[] = [];
  const seen = new Set<string>();
  const add = (name: string, why: string) => { if (!seen.has(name)) { seen.add(name); out.push({ name, why }); } };
  for (const id of s.characterIds) {
    const c = p.characters.find((x) => x.id === id);
    if (!c) continue;
    for (const f of files) if ((f.info.kind === "character" || f.info.kind === "facial") && f.info.characterIds.includes(id)) add(f.name, c.name);
  }
  for (const id of s.propIds ?? []) {
    const pr = p.props?.find((x) => x.id === id);
    const w = pr ? words(pr.name) : [];
    if (!pr || !w.length) continue;
    // A prop file matches when its name shares two distinctive words with the prop (or the one word it has).
    for (const f of files) if (f.info.kind === "prop" && w.filter((x) => norm(f.name).includes(x)).length >= Math.min(2, w.length)) add(f.name, pr.name);
  }
  if (s.locationId) {
    const l = p.locations.find((x) => x.id === s.locationId);
    if (l) for (const f of files) if (f.info.placeIds.includes(s.locationId) && (f.info.kind === "environment" || f.info.kind === "map")) add(f.name, l.name);
  }
  return out;
}

export const KIND_LABEL: Record<AssetKind, string> = { character: "Character sheets", facial: "Facial animation sheets", prop: "Props", map: "Maps", environment: "Environments", other: "Other" };
