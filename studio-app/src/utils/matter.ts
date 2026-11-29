import type { Book } from "../types";
import { meta } from "./studioMeta";
import { lineOf } from "./lines";

export interface Matter { belongs: string; dedication: string; howTo: string; drawIt: string; favorite: string; about: string; alsoBy: string; review: string }
export const matterOf = (b: Book): Matter => ({ belongs: "", dedication: "", howTo: "", drawIt: "", favorite: "", about: "", alsoBy: "", review: "", ...((meta(b) as { matter?: Partial<Matter> }).matter ?? {}) });

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const paras = (t: string) => t.split(/\n{2,}|\n/).filter((x) => x.trim()).map((x) => `<p>${esc(x.trim())}</p>`).join("");

/** Front and back matter pages as printable HTML sections (class "page matter"). Empty parts are skipped. */
export function matterPages(b: Book): { front: string[]; back: string[] } {
  const m = matterOf(b);
  const pg = (cls: string, inner: string) => `<section class="page matter ${cls}"><div class="mt">${inner}</div></section>`;
  const front: string[] = [], back: string[] = [];
  if (m.belongs.trim()) front.push(pg("bel", `<h2>${esc(m.belongs.trim())}</h2><div class="nameline"></div><p class="ital" style="margin-top:0.5in">Date: ________________</p>`));
  if (m.dedication.trim()) front.push(pg("ded", `<p class="ital">${esc(m.dedication.trim())}</p>`));
  if (m.howTo.trim()) front.push(pg("how", `<h2>How to use this book</h2>${paras(m.howTo)}`));
  if (m.drawIt.trim()) back.push(pg("draw", `<h2>${esc(m.drawIt.trim())}</h2><div class="drawbox"></div>`));
  if (m.favorite.trim()) back.push(pg("fav", `<h2>${esc(m.favorite.trim())}</h2><div class="wlines"></div>`));
  if (m.about.trim()) back.push(pg("about", `<h2>About the author</h2>${paras(m.about)}`));
  if (m.alsoBy.trim()) back.push(pg("also", `<h2>${lineOf(b) && lineOf(b)!.id !== "alone" ? `More books from the ${esc(lineOf(b)!.name)}` : "More books from Bright Trails Publishing"}</h2>${paras(m.alsoBy)}`));
  if (m.review.trim()) back.push(pg("rev", `<h2>One small favor</h2>${paras(m.review)}`));
  return { front, back };
}
export const MATTER_CSS = `.matter { align-items: center; justify-content: center; text-align: center; }
.matter .mt { max-width: 5.4in; font-size: 13pt; line-height: 1.55; }
.matter h2 { font-family: 'Fredoka', sans-serif; font-size: 22pt; margin: 0 0 0.2in; }
.matter .ital { font-style: italic; font-size: 16pt; }
.matter .mt { width: 100%; }
.matter .nameline { border-bottom: 3px solid #2c3a33; height: 0.6in; width: 5in; margin: 0.4in auto 0; }
.matter.draw .mt, .matter.fav .mt { height: 100%; display: flex; flex-direction: column; }
.matter .drawbox { border: 4px dashed #c9a24b; border-radius: 0.2in; flex: 1; min-height: 1.5in; width: 100%; margin-top: 0.2in; }
.matter .wlines { flex: 1; width: 100%; margin-top: 0.1in; background: repeating-linear-gradient(to bottom, transparent 0, transparent calc(0.55in - 2px), #9db4a0 calc(0.55in - 2px), #9db4a0 0.55in); }`;

export const MATTER_STARTERS: Record<keyof Matter, string> = {
  belongs: "This book belongs to",
  drawIt: "Draw your own magical picture!",
  favorite: "My favorite part of the story",
  dedication: "For ____________, who makes every page worth making.",
  howTo: "Welcome! Work through this book at your own pace.\nFollow each page's instructions, and come back to any page whenever you need it.\nWhen a page asks you to color, trace or cut, there is no wrong way. Have fun.",
  about: "Written by ____________ at Bright Trails Publishing in the Philippines. Add two or three friendly sentences about yourself and why you make these books.",
  alsoBy: "List your other titles here, one per line, so readers can find the next book.",
  review: "If this book was useful to you or your family, a short, honest review on Amazon helps other readers find it. Thank you for reading.",
};
