import { customCopyright } from "./copyrightText";
import { mdBlocksHtml, parseMatterMd, type BreakOn } from "./matterMarkdown";
import { matterOf } from "./matter";
import type { Book, PageAppears, SectionRole } from "../types";
import { trimDims } from "./trims";

/** A piece of a novel chapter: a paragraph or a scene break. */
export type Piece = { t: "p"; text: string } | { t: "break" };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const NUM_WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
/** "The Vaelora Chronicles \u2014 Book One" when the "series line" box is ticked and the book has a series name; otherwise "". */
export function seriesLineText(b: Book): string {
  const meta = (b.studio ?? {}) as { exportOpts?: { seriesLine?: boolean }; seriesNo?: string };
  if (!meta.exportOpts?.seriesLine) return "";
  const name = String(b.seriesName ?? "").trim();
  if (!name) return "";
  const no = String(meta.seriesNo ?? "").trim();
  if (!no) return name;
  const n = /^\d+$/.test(no) ? Number(no) : 0;
  const word = n >= 1 && n < NUM_WORDS.length ? NUM_WORDS[n] : no;
  return `${name} \u2014 Book ${word}`;
}
const author = (b: Book) => String((b.cover as { author?: string })?.author ?? "").trim();
/** Italics from *thought* marks; any other Markdown the AI slipped in is removed. */
const inlineHtml = (t: string) => esc(t).replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<i>$2</i>").replace(/\*/g, "");
/** Matter pages keep **bold** (island facts, glossary terms) and *italics*. */
const bareTitle = (t: string) => t.replace(/^(chapter|scene)\s*\d+\s*[:.\-—–]\s*/i, "").trim();

/** Reads prose: a blank line starts a new paragraph (and so does every line break when the text was pasted one paragraph per line), a line of * * * (or --- or #) is a scene break. Headings are dropped. */
export function parseFiction(text: string): Piece[] {
  const out: Piece[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ t: "p", text: para.join(" ") }); para = []; } };
  const lines = (text || "").split("\n");
  // Text copied from a document often has one paragraph per line with no blank lines between. A hard-wrapped draft never has a line this long, so a long line means every line break is a paragraph break.
  const oneLinePerParagraph = lines.some((x) => x.trim().length > 160);
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) { flush(); continue; }
    if (oneLinePerParagraph && !/^((\*|-|_|#|•)\s*){3,}$|^#$/.test(l) && !/^#{1,6}\s/.test(l)) flush();
    if (/^((\*|-|_|#|•)\s*){3,}$|^#$/.test(l)) { flush(); if (out.length && out[out.length - 1].t !== "break") out.push({ t: "break" }); continue; }
    if (/^#{1,6}\s/.test(l)) { flush(); continue; }
    para.push(l.replace(/^>\s?/, ""));
  }
  flush();
  while (out.length && out[out.length - 1].t === "break") out.pop();
  return out;
}

/** A first line of a chapter written wholly in *asterisks* is an epigraph: it prints centred in italics and the story's first paragraph keeps its drop cap. */
const isEpigraph = (t: string) => /^\*[^*\s][^*]*\*$/.test(t.trim());

/** Unnumbered front or back matter: a section titled "Front: Map of Hollin" or "Back: Glossary". */
const MATTER = /^(front|back)\s*:\s*\S/i;
/** Set by novelLayout.ts (which measures text in the browser): how many blank pages the right-hand-start option must add before the contents and before the story. */
export const layoutHooks: { front?: (book: Book, edition: "full" | "p1" | "p2", entries: number) => { blank1: number; blank2: number } } = {};
export type Edition = "full" | "p1" | "p2" | "all";
export interface Matter { where: "front" | "back" | "partEnd" | "partStart"; title: string; draft: string; id?: string; appears?: PageAppears; breakOn?: BreakOn }
/** Which editions print a page. A section's "appears" wins; the two part pages default to their own part only. */
export function appearsOf(role: SectionRole | undefined, appears: PageAppears | undefined): PageAppears {
  return appears ?? (role === "partEnd" ? "p1" : role === "partStart" ? "p2" : "all");
}
const inEdition = (a: PageAppears, e: Edition) => e === "all" || a === "all" || (e === "full" ? a === "full" || a === "p2full" : a === "parts" || a === e || (a === "p2full" && e === "p2"));
/** Front and back matter pages for an edition: the whole book (default), Part One or Part Two ("all" = every page, for planning). A section can carry a role, or be titled "Front: ..." or "Back: ...". */
export function matterSections(book: Book, edition: Edition = "full"): Matter[] {
  const out: Matter[] = [];
  for (const s of book.sections) {
    if (!s.draft?.trim()) continue;
    const m = /^(front|back)\s*:\s*(.+)$/i.exec(s.title.trim());
    if (s.role) out.push({ where: s.role, title: s.title.trim(), draft: s.draft, id: s.id, appears: appearsOf(s.role, s.appears), breakOn: s.breakOn });
    else if (m) out.push({ where: m[1].toLowerCase() as "front" | "back", title: m[2].trim(), draft: s.draft, id: s.id, appears: appearsOf(undefined, s.appears), breakOn: s.breakOn });
  }
  for (let i = out.length - 1; i >= 0; i--) if (!inEdition(out[i].appears ?? "all", edition) || (edition === "full" && (out[i].where === "partEnd" || out[i].where === "partStart"))) out.splice(i, 1);
  // Boxes filled in under "Front & back matter pages" on tab 2 print too (one line per paragraph).
  const mb = matterOf(book);
  const box = (where: "front" | "back", title: string, text: string, first = false) => {
    if (!text.trim()) return;
    const m: Matter = { where, title, draft: text.trim().replace(/\n+/g, "\n\n") };
    if (first) out.unshift(m); else out.push(m);
  };
  box("front", "", mb.dedication, true);
  box("front", "How to use this book", mb.howTo);
  box("back", "About the author", mb.about);
  box("back", "More books", mb.alsoBy);
  box("back", "One small favor", mb.review);
  return out;
}
/** A draft that starts with <svg is a drawing (a map): kept as is, minus scripts and event handlers. */
const isSvg = (d: string) => /^\s*<svg[\s>]/i.test(d);
const cleanSvg = (d: string) => d.trim().replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "").replace(/javascript:/gi, "");
/** True when a pasted SVG is already page-shaped (its width and height match the trim), so it prints edge to edge on a page of its own instead of small inside the text area. */
const svgFillsPage = (d: string, w: number, h: number) => {
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(d.slice(0, 2000));
  if (!vb) return false;
  const r = parseFloat(vb[1]) / parseFloat(vb[2]);
  return Math.abs(r / (w / h) - 1) < 0.04;
};
/** Glossary lines print the term in bold (see below). */
const matterBody = (m: Matter) => isSvg(m.draft)
  ? `<div class="map">${cleanSvg(m.draft)}</div>`
  : mdBlocksHtml(parseMatterMd(m.draft, m.title, m.breakOn));

export interface Chap { n: number | null; title: string; pieces: Piece[]; part?: string; pov?: string; label?: string }

/** Divider pages: "Part One", "Act I", "Book 2" (a strict form, so a chapter called "Act of Mercy" is not caught). Shown on a page of their own, unnumbered. */
/** "Act II — Revelation" prints as a small "ACT II" above the title "Revelation". Other divider names print as typed. */
const splitPart = (t: string): { label: string; title: string } => {
  const m = /^((?:part|act|book)\s+(?:[ivxlcdm]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten))\s*[\u2014\u2013:\-]\s*(.+)$/i.exec(t.trim());
  return m ? { label: m[1].trim(), title: m[2].trim() } : { label: "", title: t.trim() };
};
const DIVIDER = /^(part|act|book)\s+([ivxlcdm]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i;
/** Story sections that are not numbered chapters: "Prologue", "Epilogue: The Bell". They print without "Chapter N" and do not use up a chapter number. */
const UNNUMBERED = /^(prologue|epilogue|interlude|afterword|foreword|preface)\b\s*[:.\-\u2014\u2013]?\s*(.*)$/i;

/** The viewpoint label for a chapter: the section's own "pov" field, else a summary that starts "POV Teresa." (or "POV Vane, then Kaelen, then Teresa"). */
export function povLabel(s: { pov?: string; summary?: string }): string {
  const own = (s.pov ?? "").trim();
  if (own) return own;
  // "POV Teresa." or "Dusk, Night One | POV Vane, then Kaelen, then Teresa" anywhere in the summary's first 200 characters.
  const head = (s.summary ?? "").slice(0, 200);
  const m = /\bPOV\b[:\s]+(?:rotating\s+|alternating\s+)?([A-Z][a-z]+(?:\s*(?:,|&|and|then)\s*(?:then\s+)?[A-Z][a-z]+)*)/.exec(head);
  if (!m) return "";
  const names = m[1].match(/[A-Z][a-z]+/g) ?? [];
  return names.length && names.length <= 4 ? names.join(" \u00b7 ") : "";
}

/** Chapters in order. "Part ..." / "Act ..." / "Book ..." print as divider pages (any text in their draft prints under the heading); "Prologue" / "Epilogue" print unnumbered; any other section without a draft is left out. */
export function chapters(book: Book, offset = 0): Chap[] {
  let n = offset;
  const out: Chap[] = [];
  for (const s of book.sections) {
    if (MATTER.test(s.title.trim()) || s.role) continue;
    const has = !!s.draft?.trim();
    const t = s.title.trim();
    if ((!has && /^part\b/i.test(t)) || DIVIDER.test(t)) { out.push({ n: null, title: "", pieces: has ? parseFiction(s.draft) : [], part: t }); continue; }
    if (!has) continue;
    const u = UNNUMBERED.exec(t);
    if (u) {
      const label = u[1][0].toUpperCase() + u[1].slice(1).toLowerCase();
      out.push({ n: null, label, title: u[2].trim(), pieces: parseFiction(s.draft), pov: povLabel(s) });
      continue;
    }
    n += 1;
    out.push({ n, title: bareTitle(s.title), pieces: parseFiction(s.draft), pov: povLabel(s) });
  }
  return out;
}

/** Contents lines: Part and Act dividers as headings, chapters as "Chapter 3: Title", Prologue and Epilogue by name. No page numbers (a printed number could be a page out). */
export function tocOf(chs: Chap[]): { text: string; part?: boolean }[] {
  return chs.map((c) => c.part ? { text: c.part.replace(/\s*[:\u2014\u2013-]\s*/, ": "), part: true } : { text: c.label ? (c.title ? `${c.label}: ${c.title}` : c.label) : `Chapter ${c.n}${c.title ? `: ${c.title}` : ""}` });
}
export type PartKey = "p1" | "p2";
export interface PartInfo { title: string; subtitle: string; volume: string }
/** The saved split: the last section of Part One. Part names and subtitles are saved with the book (book.studio.parts). */
export function splitIndex(book: Book): number {
  const id = (book.studio as { splitAfter?: string } | undefined)?.splitAfter;
  return id ? book.sections.findIndex((s) => s.id === id) : -1;
}
export function partInfo(book: Book, part: PartKey): PartInfo {
  const saved = ((book.studio as { parts?: Partial<Record<PartKey, { subtitle?: string }>> } | undefined)?.parts ?? {})[part] ?? {};
  return { title: book.title, volume: part === "p1" ? "Part One" : "Part Two", subtitle: (saved.subtitle ?? "").trim() };
}
/** One part of the book, built from the master without changing it: the story sections up to or after the saved break, every front, back and part page (each edition keeps the ones that appear in it), and the number of numbered chapters that come before, so Part Two keeps counting from Part One. Returns null when no break is saved. */
export function partView(book: Book, part: PartKey): { book: Book; offset: number } | null {
  const k = splitIndex(book);
  if (k < 0 || k >= book.sections.length - 1) return null;
  const isStory = (s: Book["sections"][number]) => chapters({ ...book, sections: [s] }).length > 0;
  const keep = book.sections.filter((s, i) => !isStory(s) || (part === "p1" ? i <= k : i > k));
  const before = part === "p2" ? chapters({ ...book, sections: book.sections.filter((s, i) => i <= k && isStory(s)) }).filter((c) => c.n !== null).length : 0;
  const info = partInfo(book, part);
  const subtitle = [info.volume + (info.subtitle ? `: ${info.subtitle}` : ""), book.subtitle].filter(Boolean).join("\n");
  const cp = (book.studio as { copyright?: { isbn?: string; isbnP1?: string; isbnP2?: string } } | undefined)?.copyright;
  const studio = cp ? { ...book.studio, copyright: { ...cp, isbn: (part === "p1" ? cp.isbnP1 : cp.isbnP2) || cp.isbn } } : book.studio;
  return { book: { ...book, studio, sections: keep, subtitle }, offset: before };
}

const copyright = (book: Book) => {
  const a = author(book) || "The Author";
  const mine = customCopyright(book, a);
  if (mine) return mine;
  return [
    `Copyright © ${new Date().getFullYear()} ${a}`,
    "All rights reserved. No part of this book may be reproduced without written permission, except for short quotations in a review.",
    "This is a work of fiction. Names, characters, places and events are products of the author's imagination or are used fictitiously, and any resemblance to real people, living or dead, is coincidental.",
    `First Edition, ${new Date().getFullYear()}.`,
    "Published by Bright Trails Publishing",
  ];
};

export function buildFictionInterior(master: Book, part?: PartKey): string {
  const view = part ? partView(master, part) : null;
  if (part && !view) throw new Error("Choose where to split the book first (Launch, Publish).");
  const book = view ? view.book : master;
  const edition = part ?? "full";
  const { w, h } = trimDims(book.trim);
  const chs = chapters(book, view?.offset ?? 0);
  const a = author(book);
  const body = (pieces: Piece[]) => {
    let html = "", fresh = true;
    for (const p of pieces) {
      if (p.t === "break") { html += `<p class="sb">*&nbsp;&nbsp;*&nbsp;&nbsp;*</p>`; fresh = true; continue; }
      if (fresh && isEpigraph(p.text)) { html += `<p class="epl">${inlineHtml(p.text)}</p>`; continue; }
      html += `<p${fresh ? ' class="first"' : ""}>${inlineHtml(p.text)}</p>`;
      fresh = false;
    }
    return html;
  };
  const eo = ((book.studio ?? {}) as { exportOpts?: { actTop?: number; toc?: boolean; storyOnRight?: boolean; mapScale?: number } }).exportOpts ?? {};
  const mapK = Math.min(1, Math.max(0.5, (eo.mapScale ?? 100) / 100));
  const actTop = typeof eo.actTop === "number" && eo.actTop >= 0 && eo.actTop <= 4 ? eo.actTop : 1.5;
  const small = w < 6.5;
  const css = `
@page { size: ${w}in ${h}in; }
@page :right { margin: 0.75in 0.6in 0.85in 0.85in; @top-right { content: "${esc(book.title)}"; font: italic 9pt Georgia, serif; color: #444; } @bottom-center { content: counter(page); font: 10pt Georgia, serif; } }
@page :left { margin: 0.75in 0.85in 0.85in 0.6in; @top-left { content: "${esc(a || book.title)}"; font: italic 9pt Georgia, serif; color: #444; } @bottom-center { content: counter(page); font: 10pt Georgia, serif; } }
@page front { @top-left { content: none; } @top-right { content: none; } @bottom-center { content: none; } }
@page :blank { @top-left { content: none; } @top-right { content: none; } @bottom-center { content: none; } }
@page opener:first { @top-left { content: none; } @top-right { content: none; } }
@page opener:first:left { @top-left { content: none; } @top-right { content: none; } }
@page opener:first:right { @top-left { content: none; } @top-right { content: none; } }
* { box-sizing: border-box; }
body { font: ${small ? "10.5" : "11.5"}pt/1.42 Georgia, 'Times New Roman', serif; color: #000; margin: 0; }
.tip { font: 14px/1.4 Arial, sans-serif; background: #fff8dc; border: 1px solid #c9a400; border-radius: 8px; padding: 10px 14px; margin: 12px auto; max-width: ${w}in; }
section { break-before: page; }
.front { page: front; }
.title { text-align: center; padding-top: ${h * 0.24}in; }
.title h1 { font-size: ${small ? 26 : 32}pt; margin: 0 0 0.2in; line-height: 1.15; }
.title .sub { font-size: 13pt; font-style: italic; margin: 0 0 0.6in; }
.title .by { font-size: 13pt; letter-spacing: 3px; text-transform: uppercase; }
.title .series { font-size: 12pt; font-style: italic; letter-spacing: 1px; margin: -0.35in 0 0.6in; }
.title .pub { margin-top: 1.6in; font-size: 10pt; }
.copy { font-size: 9pt; display: flex; flex-direction: column; min-height: ${(h - 1.62).toFixed(2)}in; }
.copy > :first-child { margin-top: auto; }
.copy p { margin: 0 0 0.09in; text-indent: 0; text-align: left; }
.matter { page: opener; }
.toc { page: front; }
.toc h2 { margin: 0.2in 0 0.3in; }
.toc ul { list-style: none; margin: 0; padding: 0; }
.toc li { text-indent: 0; text-align: left; margin: 0 0 0.07in; }
.toc li.tp { margin-top: 0.2in; font-weight: bold; letter-spacing: 2px; text-transform: uppercase; font-size: 0.9em; }
section.recto { break-before: right; }
.matter.mappg, .matter.front, .toc.matter { page: front; }
@page mapfull { margin: 0; @top-left { content: none; } @top-right { content: none; } @bottom-center { content: none; } }
.matter.mapfull { page: mapfull; padding: 0; height: ${h - 0.02}in; overflow: hidden; }
@media print { .matter.mapfull { margin: 0; } }
.matter.mapfull h2 { display: none; }
.matter .map svg text { white-space: pre; }
.matter.mapfull .map { margin: 0; }
.matter.mapfull .map { display: flex; align-items: center; justify-content: center; height: ${h - 0.02}in; }
.matter.mapfull .map svg { width: ${(w * mapK).toFixed(2)}in; height: ${((h - 0.02) * mapK).toFixed(2)}in; max-height: none; margin: 0; }
.matter h2 { font-size: 17pt; font-weight: normal; text-align: center; letter-spacing: 3px; text-transform: uppercase; margin: 0.5in 0 0.3in; }
.matter.ded { text-align: center; font-style: italic; padding-top: 2.2in; }
.matter.ded p { text-indent: 0; text-align: center; margin: 0 0 0.12in; }
.matter.mappg h2 { margin: 0.2in 0 0.15in; }
.matter .map svg { display: block; width: 100%; height: auto; max-height: ${(h - 3.3).toFixed(2)}in; margin: 0 auto; }
.matter p.gl { text-indent: 0; text-align: left; margin: 0 0 0.09in; hyphens: none; }
.matter h3.mh, .matter h4.mh, .matter h5.mh { font-family: Georgia, 'Times New Roman', serif; text-align: left; text-transform: none; letter-spacing: 0; line-height: 1.25; margin: 0.2in 0 0.07in; padding: 0; break-after: avoid; page-break-after: avoid; break-inside: avoid; }
.matter h3.mh { font-size: 13pt; font-weight: bold; }
.matter.tight h2 { margin: 0.08in 0 0.14in; font-size: 14pt; letter-spacing: 2px; }
.matter.tight { line-height: 1.33; }
.matter.tight h3.mh { margin: 0.1in 0 0.05in; }
.matter.tight p.gl { margin-bottom: 0.04in; }
.matter .pb { break-before: page; page-break-before: always; margin-top: 0; }
.matter .pbk { break-before: page; page-break-before: always; height: 0; margin: 0; border: 0; }
.matter h4.mh { font-size: 11.5pt; font-weight: bold; }
.matter h5.mh { font-size: 10.5pt; font-weight: bold; font-style: italic; }
.matter p { orphans: 2; widows: 2; }
.matter p + p.gl { margin-top: 0.1in; }
.matter ul.ml, .matter ol.ml { margin: 0 0 0.1in 0.25in; padding: 0; text-align: left; }
.matter ul.ml li, .matter ol.ml li { margin: 0 0 0.04in; text-indent: 0; }
.matter table.mt { width: 100%; border-collapse: collapse; margin: 0.08in 0 0.14in; font-size: 8.6pt; line-height: 1.3; text-indent: 0; }
.matter table.mt th, .matter table.mt td { border: 0.5pt solid #777; padding: 2.5pt 4pt; vertical-align: top; text-align: left; hyphens: none; }
.matter table.mt th { background: #e9e9e9; font-weight: bold; }
.matter table.mt tr { break-inside: avoid; page-break-inside: avoid; }
.matter table.mt thead { display: table-header-group; }
.matter hr.mr { border: 0; border-top: 0.5pt solid #888; width: 40%; margin: 0.15in auto; }
.part { page: front; text-align: center; padding-top: ${actTop}in;}
.part .plabel { display: block; font-family: Georgia, 'Times New Roman', serif; font-size: 12pt; letter-spacing: 4px; text-transform: uppercase; font-weight: normal; color: #444; margin: 0 0 0.18in; padding: 0; }
.part h2 { font-family: Georgia, 'Times New Roman', serif; font-size: 24pt; letter-spacing: 2px; text-transform: uppercase; font-weight: normal; line-height: 1.2; margin: 0; padding: 0; }
.part h2::after { content: ""; display: block; width: 0.9in; border-top: 1px solid #666; margin: 0.28in auto 0; }
@media screen { .part { padding-top: ${(actTop + 0.75).toFixed(2)}in; } }
.part .epi { margin: 0.5in auto 0; max-width: 80%; font-style: italic; }
.part .epi p { text-align: center; text-indent: 0; }
.chap { page: opener; }
.chap .head { text-align: center; margin: 1.1in 0 0.5in; }
.chap .num { display: block; font-size: 10pt; letter-spacing: 4px; text-transform: uppercase; color: #333; margin-bottom: 0.12in; }
.chap .pov { display: block; font-size: 9pt; letter-spacing: 3px; text-transform: uppercase; font-style: italic; color: #555; margin: 0 0 0.1in; }
.chap h2 { font-size: 19pt; margin: 0; font-weight: normal; line-height: 1.2; }
.orn { display: block; margin: 0.16in auto 0; width: 0.9in; border-top: 1px solid #000; }
p { margin: 0; text-indent: 0.28in; text-align: justify; hyphens: auto; orphans: 2; widows: 2; }
p.first, p.sb + p { text-indent: 0; }
p.first::first-letter { initial-letter: 2; }
p.sb { text-indent: 0; text-align: center; margin: 0.18in 0; letter-spacing: 2px; break-after: avoid; }
p.epl { text-indent: 0; text-align: center; font-style: italic; margin: 0 0 0.22in; }
.end { text-align: center; margin-top: 0.4in; font-style: italic; }
@media screen { body { background: #e9e9e9; } section { background: #fff; max-width: ${w}in; margin: 12px auto; padding: 0.8in; } }
@media print { .tip { display: none; } }
`;
  const sections = chs.map((c, i) => {
    const rc = i === 0 && eo.storyOnRight ? " recto" : "";
    if (c.part) return `<section class="part${rc}" id="div${i}">${splitPart(c.part).label ? `<span class="plabel">${esc(splitPart(c.part).label)}</span>` : ""}<h2>${esc(splitPart(c.part).title)}</h2>${c.pieces.length ? `<div class="epi">${body(c.pieces)}</div>` : ""}</section>`;
    // Prologue / Epilogue: no "Chapter N" line. "Prologue" alone is the heading; "Prologue: The Bell" shows the label small above the title.
    const lead = c.label ? (c.title ? `<span class="num">${esc(c.label)}</span><h2>${esc(c.title)}</h2>` : `<h2>${esc(c.label)}</h2>`) : `<span class="num">Chapter ${c.n}</span>${c.title ? `<h2>${esc(c.title)}</h2>` : ""}`;
    return `<section class="chap${rc}" id="ch${c.n ?? "x" + i}"><div class="head">${lead}${c.pov ? `<span class="pov">${esc(c.pov)}</span>` : ""}<span class="orn"></span></div>${body(c.pieces)}</section>`;
  }).join("\n");
  const tocEntries = tocOf(chs);
  const toc = eo.toc && tocEntries.length ? `<section class="toc matter${eo.storyOnRight ? " recto" : ""}"><h2>Contents</h2><ul>${tocEntries.map((e) => `<li${e.part ? ' class="tp"' : ""}>${esc(e.text)}</li>`).join("")}</ul></section>` : "";
  const hk = eo.storyOnRight && layoutHooks.front ? layoutHooks.front(book, edition, chs.length) : { blank1: 0, blank2: 0 };
  const blank = `<section class="front blankp">&nbsp;</section>`;
  const matterHtml = (where: Matter["where"], pick: (m: Matter) => boolean = () => true) => matterSections(book, edition).filter((m) => m.where === where && pick(m))
    .map((m) => `<section class="matter ${where}${isSvg(m.draft) ? " mappg" + (svgFillsPage(m.draft, w, h) ? " mapfull" : "") : ""}${m.breakOn ? " tight" : ""}${m.title ? "" : " ded"}">${m.title ? `<h2>${esc(m.title)}</h2>` : ""}${matterBody(m)}</section>`).join("\n");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(book.title)} (${w} x ${h} in interior)</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body>
<div class="tip">Press Ctrl+P (Cmd+P on Mac), choose Save as PDF, set the paper size to ${w} × ${h} in (Custom), Margins "Default" (the book sets its own), and turn Background graphics on. This note does not print. Page numbers and running headers need a recent Chrome or Edge.${chs.length ? "" : " No chapter is drafted yet."}</div>
<section class="front title"><h1>${esc(book.title)}</h1>${book.subtitle ? book.subtitle.split("\n").map((l, i) => `<p class="sub"${i ? ' style="margin-top:-0.45in"' : ""}>${esc(l)}</p>`).join("") : ""}${seriesLineText(book) ? `<p class="series">${esc(seriesLineText(book))}</p>` : ""}${a ? `<p class="by">${esc(a)}</p>` : ""}<p class="pub">Bright Trails Publishing</p></section>
<section class="front copy">${copyright(book).map((l) => `<p>${esc(l)}</p>`).join("")}</section>
${toc ? matterHtml("front", (m) => !isSvg(m.draft)) + "\n" + (hk.blank1 ? blank : "") + toc + "\n" + matterHtml("front", (m) => isSvg(m.draft)) : matterHtml("front")}
${matterHtml("partStart")}
${hk.blank2 ? blank : ""}
${sections}
${matterHtml("partEnd")}
${matterHtml("back")}
</body></html>`;
}

export async function buildFictionDocx(master: Book, part?: PartKey): Promise<Blob> {
  const view = part ? partView(master, part) : null;
  if (part && !view) throw new Error("Choose where to split the book first (Launch, Publish).");
  const book = view ? view.book : master;
  const edition = part ?? "full";
  const D = await import("docx");
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, PageBreak, Table, TableRow, TableCell, WidthType, BorderStyle } = D;
  const FONT = "Georgia";
  const a = author(book);
  const actTopDocx = (() => { const v = ((book.studio ?? {}) as { exportOpts?: { actTop?: number } }).exportOpts?.actTop; return typeof v === "number" && v >= 0 && v <= 4 ? v : 1.5; })();
  const chs = chapters(book, view?.offset ?? 0);
  const runs = (text: string) => {
    const out: InstanceType<typeof TextRun>[] = [];
    const re = /\*\*(.+?)\*\*|\*(?!\s)(.+?)\*/g;
    let last = 0, m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), font: FONT }));
      if (m[1]) out.push(new TextRun({ text: m[1], font: FONT }));
      else out.push(new TextRun({ text: m[2], font: FONT, italics: true }));
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(new TextRun({ text: text.slice(last), font: FONT }));
    return out;
  };
  const brk = () => new Paragraph({ children: [new PageBreak()] });
  const center = (text: string, size: number, o: { bold?: boolean; italics?: boolean; before?: number; after?: number } = {}) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: o.before ?? 0, after: o.after ?? 160 }, children: [new TextRun({ text, font: FONT, size, bold: o.bold, italics: o.italics })] });

  const front = [
    center("", 24, { before: 2600 }),
    new Paragraph({ heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: book.title, font: FONT, size: 60, bold: true })] }),
    ...(book.subtitle ? book.subtitle.split("\n").map((l) => center(l, 26, { italics: true })) : []),
    ...(seriesLineText(book) ? [center(seriesLineText(book), 22, { italics: true, before: 200 })] : []),
    ...(a ? [center(a.toUpperCase(), 24, { before: 800 })] : []),
    center("Bright Trails Publishing", 20, { before: 2400 }),
    brk(),
    center("", 20, { before: 4000 }),
    ...copyright(book).map((l) => new Paragraph({ spacing: { after: 100 }, children: [new TextRun({ text: l, font: FONT, size: 18 })] })),
  ];
  // Custom matter pages: headings, bold and italic, lists and tables are kept (same reading of the Markdown as the print HTML).
  const mdDocx = (m: Matter): (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] => parseMatterMd(m.draft, m.title, m.breakOn).flatMap((b): (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] => {
    const plain = (t: string) => t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
    if (b.t === "pagebreak") return [new Paragraph({ children: [new PageBreak()] })];
    if (b.t === "h") return [new Paragraph({ keepNext: true, pageBreakBefore: !!b.pb, heading: b.level <= 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3, spacing: { before: 240, after: 100 }, children: [new TextRun({ text: plain(b.text).replace(/\*/g, ""), font: FONT, bold: true, italics: b.level >= 4, size: b.level <= 2 ? 26 : b.level === 3 ? 23 : 21 })] })];
    if (b.t === "p") return [m.title ? new Paragraph({ spacing: { after: 120 }, children: runs(plain(b.text)) }) : center(plain(b.text), 24, { italics: true, after: 120 })];
    if (b.t === "gl") return [new Paragraph({ spacing: { after: 100 }, children: [new TextRun({ text: b.term, font: FONT, bold: true }), ...runs(" " + plain(b.def))] })];
    if (b.t === "list") return b.items.map((x, i) => new Paragraph({ spacing: { after: 60 }, indent: { left: 360, hanging: 260 }, children: [new TextRun({ text: b.ordered ? `${i + 1}.\t` : "\u2022\t", font: FONT }), ...runs(plain(x))] }));
    if (b.t === "rule") return [center("*   *   *", 24, { before: 120, after: 120 })];
    const line = { style: BorderStyle.SINGLE, size: 4, color: "777777" };
    const borders = { top: line, bottom: line, left: line, right: line };
    const cell = (txt: string, k: number, head: boolean) => new TableCell({ borders, shading: head ? { fill: "E9E9E9" } : undefined, margins: { top: 40, bottom: 40, left: 80, right: 80 }, children: [new Paragraph({ alignment: b.align[k] === "c" ? AlignmentType.CENTER : b.align[k] === "r" ? AlignmentType.RIGHT : AlignmentType.LEFT, children: head ? [new TextRun({ text: plain(txt).replace(/\*/g, ""), font: FONT, bold: true, size: 18 })] : runs(plain(txt)).map((r) => r) })] });
    return [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ tableHeader: true, cantSplit: true, children: b.head.map((x, k) => cell(x, k, true)) }), ...b.rows.map((r) => new TableRow({ cantSplit: true, children: r.map((x, k) => cell(x, k, false)) }))] }), new Paragraph({ spacing: { after: 120 }, children: [] })];
  });
  const matterDocx = (where: Matter["where"]) => matterSections(book, edition).filter((m) => m.where === where && !isSvg(m.draft)).flatMap((m) => [
    brk(), m.title ? center(m.title.toUpperCase(), 32, { before: 800, after: 300 }) : center("", 20, { before: 3000 }),
    ...mdDocx(m),
  ]);
  const eoD = ((book.studio ?? {}) as { exportOpts?: { toc?: boolean } }).exportOpts ?? {};
  const tocDocx = eoD.toc && chs.length ? [brk(), center("CONTENTS", 32, { before: 800, after: 300 }), ...tocOf(chs).map((e) => new Paragraph({ spacing: { after: e.part ? 120 : 80, before: e.part ? 200 : 0 }, children: [new TextRun({ text: e.text, font: FONT, bold: !!e.part })] }))] : [];
  const body = chs.flatMap((c) => {
    if (c.part) return [brk(), center("", 24, { before: Math.round(actTopDocx * 1440) }), ...(splitPart(c.part).label ? [center(splitPart(c.part).label.toUpperCase(), 24, { before: 0 })] : []), center(splitPart(c.part).title.toUpperCase(), 40), ...c.pieces.filter((p) => p.t === "p").map((p) => center((p as { text: string }).text, 22, { italics: true }))];
    const heading = c.label && !c.title ? c.label : c.title;
    const out: InstanceType<typeof Paragraph>[] = [
      brk(),
      center(c.label ? (c.title ? c.label.toUpperCase() : "") : `CHAPTER ${c.n}`, 20, { before: 1600, after: 80 }),
      ...(heading ? [new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, spacing: { after: c.pov ? 100 : 480 }, children: [new TextRun({ text: heading, font: FONT, size: 38 })] })] : [new Paragraph({ spacing: { after: c.pov ? 100 : 480 }, children: [] })]),
      ...(c.pov ? [center(c.pov.toUpperCase(), 20, { italics: true, after: 480 })] : []),
    ];
    let fresh = true;
    for (const p of c.pieces) {
      if (p.t === "break") { out.push(center("*   *   *", 24, { before: 200, after: 200 })); fresh = true; continue; }
      if (fresh && isEpigraph(p.text)) { out.push(center(p.text.replace(/\*/g, ""), 22, { italics: true, after: 200 })); continue; }
      out.push(new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 0, line: 330 }, indent: fresh ? undefined : { firstLine: 400 }, children: runs(p.text) }));
      fresh = false;
    }
    return out;
  });

  const { w, h } = trimDims(book.trim);
  const twip = (inch: number) => Math.round(inch * 1440);
  const doc = new Document({
    creator: a || "Bright Trails Publishing",
    title: book.title,
    styles: { default: { document: { run: { font: FONT, size: 23 } } } },
    sections: [{
      properties: { page: { size: { width: twip(w), height: twip(h) }, margin: { top: twip(0.8), bottom: twip(0.85), left: twip(0.85), right: twip(0.7), gutter: twip(0.15) } } },
      children: [...front, ...matterDocx("front"), ...tocDocx, ...matterDocx("partStart"), ...body, ...matterDocx("partEnd"), ...matterDocx("back")],
    }],
  });
  return Packer.toBlob(doc);
}
