import type { PageAppears, Book } from "../types";
import { chapters, layoutHooks, matterSections, parseFiction, type Chap, type Piece } from "./fictionExporter";
import { trimDims } from "./trims";
import { parseMatterMd, type BreakOn } from "./matterMarkdown";

/**
 * Counts the printed pages of a novel the way the two real exports lay it out, instead of guessing from words.
 * It wraps every paragraph line by line with the real font (Georgia, measured in the browser) inside the real margins,
 * then stacks the lines onto pages. Chapters, acts and matter pages each start a new page, as in the exports.
 * It is a close count, not a typesetter: expect it within a few percent. Hyphenation and Word's own line breaking are not modeled.
 */
export interface NovelPages { print: number; word: number; wordsPerPagePrint: number; wordsPerPageWord: number; words: number }

interface Layout {
  wIn: number; hIn: number; textWIn: number; textHIn: number; fontPt: number; linePt: number; indentPt: number;
  sceneBreakPt: number; openerPt: (c: Chap) => number; matterHeadPt: number; frontPages: number;
}

const FONT = "Georgia, 'Times New Roman', serif";
const widthCache = new Map<string, number>();
let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null | undefined;
function getCtx() {
  if (ctx !== undefined) return ctx;
  try {
    if (typeof OffscreenCanvas !== "undefined") ctx = new OffscreenCanvas(10, 10).getContext("2d");
    else if (typeof document !== "undefined") ctx = document.createElement("canvas").getContext("2d");
    else ctx = null;
  } catch { ctx = null; }
  return ctx;
}
/** Width in points of one word at a font size. Falls back to an average Georgia width when no canvas exists (tests). */
function wordWidth(word: string, size: number): number {
  const key = size + "|" + word;
  const hit = widthCache.get(key);
  if (hit !== undefined) return hit;
  const c = getCtx();
  let w: number;
  if (c) { c.font = `${size}px ${FONT}`; w = c.measureText(word).width; } else w = word.length * size * 0.5;
  if (widthCache.size > 200000) widthCache.clear();
  widthCache.set(key, w);
  return w;
}

/** How many lines a paragraph takes. Greedy wrapping, first line indented. */
function lineCount(text: string, widthPt: number, indentPt: number, size: number): number {
  const words = text.replace(/\*+/g, "").split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  const space = wordWidth(" ", size);
  let lines = 1, x = indentPt, start = true;
  for (const w of words) {
    const ww = wordWidth(w, size);
    if (!start && x + ww > widthPt) { lines++; x = 0; }
    x += ww + space;
    start = false;
  }
  return lines;
}

function printLayout(w: number, h: number): Layout {
  const small = w < 6.5;
  const fontPt = small ? 10.5 : 11.5;
  const linePt = fontPt * 1.42;
  return {
    wIn: w, hIn: h, textWIn: w - 0.85 - 0.6, textHIn: h - 0.75 - 0.85, fontPt, linePt, indentPt: 0.28 * 72,
    sceneBreakPt: 0.36 * 72 + linePt,
    // The chapter head's 1.1 in top margin is cut off at the top of a page by the browser; count half of it.
    openerPt: (c) => 0.55 * 72 + (c.label && !c.title ? 0 : 10 * 1.42 + 0.12 * 72) + 19 * 1.2 + 0.16 * 72 + 1 + 0.5 * 72 + (c.pov ? 9 * 1.42 + 0.1 * 72 : 0),
    matterHeadPt: 0.5 * 72 + 17 * 1.42 + 0.3 * 72,
    frontPages: 2,
  };
}

function wordLayout(w: number, h: number): Layout {
  const fontPt = 11.5;
  const single = fontPt * 1.136; // Georgia's natural line height
  return {
    wIn: w, hIn: h, textWIn: w - 0.85 - 0.7 - 0.15, textHIn: h - 0.8 - 0.85, fontPt,
    linePt: (330 / 240) * single, indentPt: 20,
    sceneBreakPt: 20 + 12 * 1.136,
    // page-break paragraph leaves an empty line, then 1600 twips before the number line, the heading, and 480 twips after
    openerPt: (c) => single + 80 + (c.label && !c.title ? 0 : 10 * 1.136 + 4) + 19 * 1.136 + (c.pov ? 5 + 10 * 1.136 + 24 : 24),
    matterHeadPt: single + 40 + 16 * 1.136 + 15,
    frontPages: 2,
  };
}

function chapterLines(pieces: Piece[], L: Layout): number {
  const widthPt = L.textWIn * 72;
  let lines = 0, fresh = true;
  for (const p of pieces) {
    if (p.t === "break") { lines += L.sceneBreakPt / L.linePt; fresh = true; continue; }
    lines += lineCount(p.text, widthPt, fresh ? 0 : L.indentPt, L.fontPt);
    fresh = false;
  }
  return lines;
}

const exportOptsOf = (book: Book) => ((book.studio ?? {}) as { exportOpts?: { toc?: boolean; storyOnRight?: boolean } }).exportOpts ?? {};
/** Pages a contents list takes: a heading plus one line (and a little space) per entry. */
function tocPagesFor(entries: number, L: Layout): number {
  const perPage = Math.max(1, Math.floor((L.textHIn * 72) / L.linePt));
  return Math.max(1, Math.ceil((entries * 1.3 + 4) / perPage));
}
function matterPageCount(m: { title: string; draft: string; breakOn?: BreakOn }, L: Layout, perPage: number): number {
  if (/^\s*<svg[\s>]/i.test(m.draft)) return 1;
  const widthPt = L.textWIn * 72;
  const smallPt = L.fontPt * 0.75;
  let lines = Math.ceil((m.title ? L.matterHeadPt : 0.3 * L.textHIn * 72) / L.linePt);
  let pages = 0;
  const newPage = () => { pages += Math.max(1, Math.ceil(lines / perPage)); lines = 0; };
  for (const b of parseMatterMd(m.draft, m.title, m.breakOn)) {
    if (b.t === "pagebreak" || (b.t === "h" && b.pb)) newPage();
    if (b.t === "pagebreak") continue;
    if (b.t === "p") lines += lineCount(b.text, widthPt, 0, L.fontPt);
    else if (b.t === "gl") lines += lineCount(`${b.term} ${b.def}`, widthPt, 0, L.fontPt);
    else if (b.t === "h") lines += 1.9;
    else if (b.t === "rule") lines += 1;
    else if (b.t === "list") lines += b.items.reduce((n, x) => n + lineCount(x, widthPt - 18, 0, L.fontPt), 0) + 0.3;
    else {
      const colW = widthPt / Math.max(1, b.head.length);
      const rowLines = (r: string[]) => Math.max(...r.map((c) => lineCount(c, colW - 8, 0, smallPt)));
      lines += (rowLines(b.head) + b.rows.reduce((n, r) => n + rowLines(r), 0)) * (smallPt * 1.3 / L.linePt) + (b.rows.length + 1) * 0.35 + 0.8;
    }
  }
  return pages + Math.max(1, Math.ceil(lines / perPage));
}


type FrontEd = "full" | "p1" | "p2";
/** Pages before the story: title and copyright, front matter, the contents list, part-opening pages, and the blank pages the right-hand-start option adds (the contents and the story each start on an odd page). */
function frontCounts(book: Book, edition: FrontEd, L: Layout, entries: number) {
  const perPage = Math.max(1, Math.floor((L.textHIn * 72) / L.linePt));
  const eo = exportOptsOf(book);
  const ms = matterSections(book, edition);
  const pg = (m: { title: string; draft: string }) => matterPageCount(m, L, perPage);
  const isSvgM = (m: { draft: string }) => /^\s*<svg[\s>]/i.test(m.draft);
  const front = ms.filter((m) => m.where === "front");
  const text = front.filter((m) => !isSvgM(m)).reduce((n, m) => n + pg(m), 0);
  const svg = front.filter(isSvgM).reduce((n, m) => n + pg(m), 0);
  const opening = ms.filter((m) => m.where === "partStart").reduce((n, m) => n + pg(m), 0);
  const toc = eo.toc ? tocPagesFor(entries, L) : 0;
  let n = L.frontPages + text;
  const blank1 = toc && eo.storyOnRight && n % 2 ? 1 : 0;
  n += blank1 + toc + svg + opening;
  const blank2 = eo.storyOnRight && n % 2 ? 1 : 0;
  return { blank1, blank2, total: n + blank2 };
}

function countWith(book: Book, L: Layout): number {
  const perPage = Math.max(1, Math.floor((L.textHIn * 72) / L.linePt));
  let pages = frontCounts(book, "full", L, chapters(book).length).total;
  const allMatter = matterSections(book);
  for (const c of chapters(book)) {
    if (c.part) { pages += 1 + (c.pieces.length ? Math.ceil(chapterLines(c.pieces, L) / perPage) : 0); continue; }
    const total = chapterLines(c.pieces, L) + Math.ceil(L.openerPt(c) / L.linePt);
    pages += Math.max(1, Math.ceil(total / perPage));
  }
  for (const m of allMatter) if (m.where !== "front") pages += matterPageCount(m, L, perPage);
  return pages + (pages % 2);
}

export interface SectionPages { id: string; title: string; words: number; pages: number; divider: boolean }
export interface MatterPages { id?: string; title: string; where: "front" | "back" | "partEnd" | "partStart"; appears: PageAppears; pages: number }
export interface SectionPlan { rows: SectionPages[]; frontPages: number; matterPages: number; matter: MatterPages[]; trim: string; /** Pages before the story in an edition (title, copyright, front matter, contents, part-opening pages, blank pages for a right-hand start), given how many contents lines there are. */ lead: (edition: "full" | "p1" | "p2", entries: number) => number }

/** Print Interior pages for each story section (chapters, parts, prologue and epilogue), plus the shared front pages and matter pages. Read-only: used by the split planner. */
export function novelSectionPages(book: Book, trim?: string): SectionPlan {
  const t = trim ?? book.trim;
  const { w, h } = trimDims(t);
  const L = printLayout(w, h);
  const perPage = Math.max(1, Math.floor((L.textHIn * 72) / L.linePt));
  const rows: SectionPages[] = [];
  for (const s of book.sections) {
    const one = chapters({ ...book, sections: [s] });
    if (!one.length) continue;
    const c = one[0];
    const words = s.draft ? (s.draft.match(/\S+/g) ?? []).length : 0;
    let pages: number;
    if (c.part) pages = 1 + (c.pieces.length ? Math.ceil(chapterLines(c.pieces, L) / perPage) : 0);
    else pages = Math.max(1, Math.ceil((chapterLines(c.pieces, L) + Math.ceil(L.openerPt(c) / L.linePt)) / perPage));
    rows.push({ id: s.id, title: s.title, words, pages, divider: !!c.part });
  }
  const matter: MatterPages[] = [];
  for (const m of matterSections(book, "all")) {
    let pgs: number;
    if (/^\s*<svg[\s>]/i.test(m.draft)) pgs = 1;
    else {
      const lines = chapterLines(parseFiction(m.draft).map((p): Piece => p), { ...L, indentPt: 0 }) + Math.ceil((m.title ? L.matterHeadPt : 0.3 * L.textHIn * 72) / L.linePt);
      pgs = Math.max(1, Math.ceil(lines / perPage));
    }
    matter.push({ id: m.id, title: m.title, where: m.where, appears: m.appears ?? "all", pages: pgs });
  }
  const matterPages = matterSections(book, "full").length ? matter.filter((m) => m.appears === "all" || m.appears === "full").reduce((n, m) => n + m.pages, 0) : 0;
  return { rows, frontPages: L.frontPages, matterPages, matter, trim: t, lead: (e, entries) => frontCounts(book, e, L, entries).total };
}

const wordsOf = (book: Book) => book.sections.reduce((n, s) => n + (s.draft ? (s.draft.match(/\S+/g) ?? []).length : 0), 0);

const memo = new WeakMap<object, Map<string, NovelPages>>();

/** Page counts for a novel in both exports at a trim size (the book's own trim unless one is given). */
export function novelPages(book: Book, trim?: string): NovelPages {
  const key = (trim ?? book.trim) + "|" + book.sections.length + "|" + book.title + "|" + book.sections.reduce((n, s) => n + (s.draft?.length ?? 0), 0);
  let per = memo.get(book.sections);
  if (!per) { per = new Map(); memo.set(book.sections, per); }
  const hit = per.get(key);
  if (hit) return hit;
  const { w, h } = trimDims(trim ?? book.trim);
  const print = countWith(book, printLayout(w, h));
  const word = countWith(book, wordLayout(w, h));
  const words = wordsOf(book);
  const out = { print, word, words, wordsPerPagePrint: print ? Math.round(words / print) : 0, wordsPerPageWord: word ? Math.round(words / word) : 0 };
  per.set(key, out);
  return out;
}

export const KDP_MAX_PAGES = 828;

// Lets the exporter ask how many blank pages the right-hand-start option needs (same measurements as the page counter).
layoutHooks.front = (book, edition, entries) => { const { w, h } = trimDims(book.trim); const f = frontCounts(book, edition, printLayout(w, h), entries); return { blank1: f.blank1, blank2: f.blank2 }; };
