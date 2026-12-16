// "Check my scene": plain-English things worth a second look before recording. Nothing here changes the scene.
import type { FilmScene } from "./filmBook";
import { cleanFilm } from "./film";

const short = (n: string) => n.replace(/\.[^.]+$/, "").slice(0, 28);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** The visible figure of a character, roughly: as wide as 70% of its height, standing on its feet mark. */
const box = (l: { x: number; y: number; height: number }) => ({ x0: l.x - l.height * 0.35, x1: l.x + l.height * 0.35, y0: l.y - l.height, y1: l.y });

/** Things in one scene that are probably worth fixing. `sprites` are the names of the cut-outs available. An empty list means it looks fine. */
export function checkScene(sc: FilmScene, sprites: string[]): string[] {
  const out: string[] = [];
  const film = cleanFilm(sc.settings);
  if (!sc.plate) out.push("No room picture yet.");
  if (!sc.layers.length) out.push("No characters in this scene yet.");
  const have = new Set(sprites);
  for (const l of sc.layers) {
    if (!have.has(l.name)) out.push(`${short(l.name)}: its picture is not in the cut-out list any more (choose it again).`);
    if (l.altName && !have.has(l.altName)) out.push(`${short(l.name)}: its second picture (${short(l.altName)}) is not in the cut-out list.`);
    if (l.y > 0.805) out.push(`${short(l.name)}: feet at ${r2(l.y)} are in the bottom fifth that phone buttons and captions cover. Move up to 0.80 or less.`);
    if (l.x < 0.04 || l.x > 0.96) out.push(`${short(l.name)} is at the very edge of the picture (left to right ${r2(l.x)}).`);
    if (l.height > 0.5) out.push(`${short(l.name)} is very large (size ${r2(l.height)}). Is that on purpose?`);
  }
  for (let i = 0; i < sc.layers.length; i++) for (let j = i + 1; j < sc.layers.length; j++) {
    const a = sc.layers[i], b = sc.layers[j];
    if (Math.abs(a.x - b.x) < 0.02 && Math.abs(a.y - b.y) < 0.02) { out.push(`${short(a.name)} and ${short(b.name)} stand on the same spot.`); continue; }
    const A = box(a), B = box(b);
    const w = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0), h = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
    if (w > 0 && h > 0) {
      const small = Math.min((A.x1 - A.x0) * (A.y1 - A.y0), (B.x1 - B.x0) * (B.y1 - B.y0));
      if ((w * h) / small > 0.3) out.push(`${short(a.name)} and ${short(b.name)} may overlap a lot. Move one of them a little.`);
    }
  }
  if (film.seconds < 2) out.push(`The scene is only ${film.seconds} second${film.seconds === 1 ? "" : "s"} long.`);
  for (const [i, c] of (film.captions ?? []).entries()) {
    const words = c.text.split(/\s+/).filter(Boolean).length, secs = c.to - c.from;
    if (words / secs > 4.5) out.push(`Caption ${i + 1} may go by too fast to read (${words} words in ${r2(secs)} s).`);
    if (c.text.length > 90) out.push(`Caption ${i + 1} is long (${c.text.length} letters). Shorter is easier to read on a phone.`);
  }
  return out;
}
