import type { Book, GeneratedImage } from "../types";
import { unusedPictures } from "./unusedPictures";

const STOP = new Set("a an the and or of to in on at by for with from is are was were be been it its this that these those his her their them they he she we you i as but not no so if then than into over under up down out about after before while who what which when where how all any each some one two three four five six seven eight nine ten single scene picture page full white background black outline coloring color kids children child book story lines line no text".split(" "));
const words = (t: string) => (t.toLowerCase().match(/[a-z][a-z']{2,}/g) ?? []).map((w) => w.replace(/'s$/, "")).filter((w) => !STOP.has(w));

export interface PictureMatch { img: GeneratedImage; sectionId: string; score: number }

/** Free text matching: which unattached picture belongs on which page. Words that appear on every page (character names) count for little; words special to one page count for a lot. Each page gets at most one picture. */
export function suggestMatches(book: Book): PictureMatch[] {
  const pics = unusedPictures(book).filter((u) => u.kind !== "older").map((u) => u.img);
  if (!pics.length || !book.sections.length) return [];
  const docs = book.sections.map((s) => new Set(words(`${s.title} ${s.title} ${s.summary} ${s.draft.slice(0, 1500)}`)));
  const df = new Map<string, number>();
  docs.forEach((d) => d.forEach((w) => df.set(w, (df.get(w) ?? 0) + 1)));
  const n = docs.length;
  const idf = (w: string) => Math.log(1 + n / (df.get(w) ?? 1));
  const hasPic = new Set(book.images.filter((i) => book.sections.some((s) => s.id === i.sectionId) && i.slot !== "puzzle").map((i) => i.sectionId));
  const all: PictureMatch[] = [];
  for (const img of pics) {
    const pw = new Set(words(img.prompt));
    book.sections.forEach((s, k) => {
      let sc = 0;
      pw.forEach((w) => { if (docs[k].has(w)) sc += idf(w) * (df.get(w)! <= Math.ceil(n / 3) ? 1.6 : 0.5); });
      if (img.slot === "puzzle" || !hasPic.has(s.id) || true) all.push({ img, sectionId: s.id, score: sc });
    });
  }
  // Best scores first; a page and a picture are each used once. Pages with no picture yet win ties.
  all.sort((a, b) => b.score - a.score || Number(hasPic.has(a.sectionId)) - Number(hasPic.has(b.sectionId)));
  const usedImg = new Set<string>(), usedSec = new Set<string>();
  const out: PictureMatch[] = [];
  for (const m of all) {
    if (m.score < 2.5) break;
    const key = m.sectionId + (m.img.slot ?? "");
    if (usedImg.has(m.img.id) || usedSec.has(key)) continue;
    usedImg.add(m.img.id); usedSec.add(key); out.push(m);
  }
  return out.sort((a, b) => book.sections.findIndex((s) => s.id === a.sectionId) - book.sections.findIndex((s) => s.id === b.sectionId));
}
