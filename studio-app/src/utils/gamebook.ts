import type { Book, Section } from "../types";
import type { Finding } from "./checks";

/** [GO: something]: the something can be a page id, a page number (e.g. 12) or a page title (e.g. The Dolphin Door). */
export const GO_RE = /\[GO:\s*([^\]]+?)\s*\]/gi;
const normRef = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Finds the page a link points to. Order: exact id, page number, exact title, then a title that contains the words. Returns undefined when nothing (or more than one page) matches. */
export function resolveRef(book: Book, ref: string): string | undefined {
  const r = ref.trim(), secs = book.sections;
  const byId = secs.find((s) => s.id === r);
  if (byId) return byId.id;
  const num = /^(?:p(?:age)?\.?\s*)?(\d{1,3})$/i.exec(r);
  if (num) return secs[Number(num[1]) - 1]?.id;
  const q = normRef(r);
  if (!q) return undefined;
  const exact = secs.filter((s) => normRef(s.title) === q);
  if (exact.length === 1) return exact[0].id;
  if (exact.length > 1) return undefined;
  const part = secs.filter((s) => normRef(s.title).includes(q));
  return part.length === 1 ? part[0].id : undefined;
}

/** Links on a page. With the book given, each link is turned into the page id it points to (unresolved links stay as typed so the check can report them). */
export const linksOf = (s: Section, book?: Book): string[] => [...s.draft.matchAll(GO_RE)].map((m) => (book ? resolveRef(book, m[1]) ?? m[1] : m[1]));
const ENDING = /victory|finish|ending|summit|treasure|you win|the end|champion|reached/i;
export const isEnding = (s: Section) => ENDING.test(s.title) || /\[END\]/i.test(s.draft);

/** Path checker: dead links, orphan pages, dead ends, loops with no exit, endings you can never reach. Free (code). */
export function pathCheck(book: Book): Finding[] {
  const out: Finding[] = [];
  const secs = book.sections;
  if (!secs.length) return out;
  const ids = new Map(secs.map((s) => [s.id, s]));
  const where = (s: Section) => `Page ${secs.indexOf(s) + 1}: ${s.title}`;
  const add = (s: Section, text: string, level: Finding["level"] = "fix") => out.push({ sectionId: s.id, where: where(s), level, text });
  const edges = new Map<string, string[]>();
  for (const s of secs) {
    const to = linksOf(s, book);
    edges.set(s.id, to.filter((t) => ids.has(t)));
    for (const t of to) if (!ids.has(t)) add(s, `Links to “${t}”, which matches no page in this book (or matches more than one). Use the exact page title, the page number or the page id.`);
    if (!to.length && !isEnding(s) && s.draft.trim()) add(s, "This page has no [GO: …] link and is not marked as an ending (title with Victory/Finish, or [END] in the text). Readers get stuck here.");
  }
  const start = secs[0].id;
  const seen = new Set<string>([start]);
  const q = [start];
  while (q.length) { const c = q.shift()!; for (const n of edges.get(c) ?? []) if (!seen.has(n)) { seen.add(n); q.push(n); } }
  for (const s of secs) if (!seen.has(s.id)) add(s, "Orphan page: no path from the first page leads here.");
  // Can every reachable page still reach an ending? (catches loops with no exit)
  const rev = new Map<string, string[]>();
  for (const [a, tos] of edges) for (const t of tos) rev.set(t, [...(rev.get(t) ?? []), a]);
  const good = new Set<string>(secs.filter(isEnding).map((s) => s.id));
  const rq = [...good];
  while (rq.length) { const c = rq.shift()!; for (const p of rev.get(c) ?? []) if (!good.has(p)) { good.add(p); rq.push(p); } }
  if (!secs.some(isEnding)) out.push({ where: "Whole book", level: "fix", text: "No ending page found. Name one “Victory” (or put [END] in it)." });
  for (const s of secs) if (seen.has(s.id) && !good.has(s.id) && !isEnding(s) && edges.get(s.id)?.length) add(s, "A reader can enter this page and never reach an ending (a loop with no exit). Add a way back or on.");
  // A page that asks a question needs two or more choices that go somewhere; the last page should not send a wrong answer back to the start.
  for (const s of secs) {
    const n = linksOf(s, book).length;
    if (/\bquestion\b/i.test(s.draft) && n === 1 && !isEnding(s)) add(s, "This page asks a question but has only one choice link. Readers need at least two choices (a right and a wrong one), each with its own [GO: …].");
    if (isEnding(s) && n > 0) {
      const first = secs[0].id, prev = secs[secs.indexOf(s) - 1]?.id;
      const bad = linksOf(s, book).filter((t) => t === first);
      if (bad.length) add(s, `The ending sends a wrong answer all the way back to the first page. Link it to this page itself (retry) or to the page before it${prev ? ` (${prev})` : ""} instead.`);
    }
  }
  // Detours should lead back.
  for (const s of secs) if (s.kind === "detour" && !(edges.get(s.id)?.length)) add(s, "A detour page should link back with [GO: …].", "note");
  return out;
}

/** The "Field Fact" text of a page draft (empty when there is none). */
export function fieldFactOf(draft: string): string {
  const blocks = splitDividers(draft);
  for (const b of blocks) {
    const lines = b.split("\n");
    const i = lines.findIndex((l) => l.trim());
    if (i < 0) continue;
    const m = /^[\s#*_]*(?:[a-z' ]*field fact|[a-z' ]*micro-explanation)[\s*_:]*(.*)$/i.exec(lines[i]);
    if (!m) continue;
    const text = [m[1], ...lines.slice(i + 1)].join(" ").replace(/[*_]/g, "").replace(/\s+/g, " ").trim();
    if (text) return text;
  }
  return "";
}

/** Explanations over 50 words (the style bible's rule). Looks at lines that start with Explanation, Why, Fact, Answer, Fun fact. */
export function fiftyWordCheck(book: Book): Finding[] {
  const out: Finding[] = [];
  book.sections.forEach((s, i) => {
    for (const line of s.draft.split("\n")) {
      const m = /^\s*(?:[-*]\s*)?(?:\*\*)?(explanation|why|fact|fun fact|answer|did you know)\b[^:]*:?(?:\*\*)?\s*(.*)$/i.exec(line);
      const text = (m ? m[2] : "").trim();
      const n = text.split(/\s+/).filter(Boolean).length;
      if (m && n > 50) out.push({ sectionId: s.id, where: `Page ${i + 1}: ${s.title}`, level: "fix", text: `An explanation is ${n} words; the limit is 50.` });
    }
    // Judge only what the reader sees (the page text, fact and question), one block at a time, not the artist notes or the whole draft run together.
    const big = readerText(s.draft).split(/\n{2,}/).find((p) => p.split(/\s+/).filter(Boolean).length > 90);
    if (big) out.push({ sectionId: s.id, where: `Page ${i + 1}: ${s.title}`, level: "note", text: "A long text block (90+ words). Gamebook pages should be snappy." });
  });
  return out;
}

/** Page number each section will have when printed (front pages come first). */
export function pageNumbers(book: Book, frontPages: number): Map<string, number> {
  const m = new Map<string, number>();
  let n = frontPages;
  for (const s of book.sections) { n += 1; m.set(s.id, n); if (s.kind === "cutout") n += 1; }
  return m;
}

/** Split a draft at divider lines (---, ***, ___ on their own line). Back-to-back dividers and a divider at the very start or end are fine: empty blocks are dropped by the callers. */
export function splitDividers(draft: string): string[] {
  const blocks: string[] = [];
  let cur: string[] = [];
  for (const line of draft.split("\n")) {
    if (/^\s*(?:[-*_]{3,})\s*$/.test(line)) { blocks.push(cur.join("\n")); cur = []; } else cur.push(line);
  }
  blocks.push(cur.join("\n"));
  return blocks;
}

const plain = (s: string) => s.replace(/[#*_`>]/g, "").replace(/\s+/g, " ").trim();

/**
 * Gamebook drafts are written as page specs: meta lines, map notes and an illustration brief for the artist, then the text the reader sees.
 * The printed page must carry only the reader's parts (page text, field fact, question, choices). Drafts in other shapes print unchanged.
 */
export function readerText(draft: string): string {
  if (!/^\s*(?:[-*_]{3,})\s*$/m.test(draft)) return draft;
  const blocks = splitDividers(draft);
  const keep: string[] = [];
  for (const b of blocks) {
    const lines = b.split("\n");
    const first = plain(lines.find((l) => l.trim()) ?? "").toLowerCase();
    if (!first) continue;
    if (/page id\b|page type\b/i.test(b) && !/\bchoice\b/i.test(first)) continue; // title + meta block
    if (/^(visual progress map|illustration|art notes?|image prompt|artist|map notes?|destination feedback|feedback)\b/.test(first)) continue;
    const firstIsChoiceLine = /^choices?\s*[A-Da-d1-4]\b/i.test(first) || /\[go:/i.test(first); // a real choice, not a heading: keep it
    const labelled = !firstIsChoiceLine && /^(page text|story|text|field fact|[a-z' ]*field fact|[a-z' ]*micro-explanation|choices?|your choice|question|trivia|gate|checkpoint|clue)\b/.test(first) && plain(lines.find((l) => l.trim()) ?? "").length < 80;
    let body = lines.slice(lines.findIndex((l) => l.trim()) + (labelled ? 1 : 0)).join("\n");
    body = body.replace(/^[\s*_]*\(?\s*word count:?\s*\d+\s*\)?[\s*_]*$/gim, "").replace(/[*_]*\(\s*word count:?\s*\d+\s*\)[*_]*/gi, "").trim();
    if (!body) continue;
    let head = "";
    if (labelled) {
      if (/field fact|micro-explanation/.test(first)) head = "**Field Fact**\n\n";
      else if (/^(choices?|your choice)/.test(first)) head = "@@CHOICES@@\n\n";
      else if (/^(question|trivia|gate|checkpoint|clue)/.test(first)) head = `**${plain(lines.find((l) => l.trim()) ?? "").replace(/\(.*\)/, "").trim()}**\n\n`;
    }
    keep.push(head + body);
  }
  const out = keep.join("\n\n");
  // A "Choices (...)" line inside the page text starts the choice box.
  // Only a heading line starts the box: never a real choice such as "**Choice A:** ... [GO: id]" (a short one used to be swallowed).
  return out ? out.replace(/^[ \t]*[*_]*(?:choices?|your choice)\b(?![ \t]*[*_]*[A-Da-d1-4]\b)(?![^\n]*\[GO:)[^\n]{0,70}$/im, "@@CHOICES@@") : draft;
}

/**
 * Drafts may carry a "Destination Feedback" block: what the reader reads after picking an answer, written against the page it leads to
 * ("<page id> (<title>), Correct:" then the text). Printed at the top of that destination page, never on the question page (it would give the answer away).
 */
export function feedbackOf(draft: string): { id: string; ok: boolean; text: string }[] {
  const blocks = splitDividers(draft);
  const b = blocks.find((x) => /^\s*[#*_ ]*(destination )?feedback/i.test(x.trim()));
  if (!b) return [];
  const out: { id: string; ok: boolean; text: string }[] = [];
  let cur: { id: string; ok: boolean; text: string } | null = null;
  for (const raw of b.split("\n").slice(1)) {
    const line = raw.trim();
    const m = /^(?:[-*]\s*)?[*_]*\[?([A-Za-z0-9_-]{5,})\]?[*_]*\s*(?:\(([^)]*)\))?\s*,?\s*[*_]*(correct|wrong|right|incorrect)?[*_]*\s*:?[*_]*$/i.exec(line);
    if (m && !/\s/.test(m[1]) && /[0-9]/.test(m[1])) { cur = { id: m[1], ok: /^(correct|right)$/i.test(m[3] ?? ""), text: "" }; out.push(cur); continue; }
    if (cur && line) cur.text += (cur.text ? " " : "") + line.replace(/^[“"]|[”"]$/g, "");
  }
  return out.filter((x) => x.text);
}

/** Page text that stops mid-sentence: the AI ran out of room. */
export function cutOffCheck(book: Book): Finding[] {
  const out: Finding[] = [];
  book.sections.forEach((s, i) => {
    const d = s.draft.trim();
    if (d.length < 200) return;
    // Judge only what the reader sees: the trailing Illustration / Visual Progress Map notes never print and often have no final period.
    const last = readerText(d).replace(/@@CHOICES@@/g, "").split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "";
    if (!/[.!?:"”)\]*_>-]$/.test(last)) out.push({ sectionId: s.id, where: `Page ${i + 1}: ${s.title}`, level: "fix", text: "This page ends mid-sentence (the AI ran out of room). Redraft it or finish it by hand." });
  });
  return out;
}

export interface LinkFix { sectionId: string; where: string; kind: "next" | "retry"; what: string; apply: (draft: string) => string }

const CHOICE_LINE = /^\s*(?:[-*]\s*)?[*_]*\(?[A-Da-d][).:][*_]*\s+\S/;
const addBlock = (draft: string, text: string) => `${draft.replace(/\s+$/, "")}${/^\s*(?:[-*_]{3,})\s*$/m.test(draft) ? "\n\n---\n\n" : "\n\n"}${text}`;

/**
 * Link fixes Studio can propose (never applied silently):
 *  - "next": an ending page (Victory) with no [GO: …] gets "Next stop: [GO: <the page after it>]".
 *  - "retry": on a question page where a choice line has its own [GO: …] (the right answer), choice lines (A) B) C)) with no link get a retry link to the same page.
 * Free (code). The person approves each fix, or all of them.
 */
export function linkFixes(book: Book): LinkFix[] {
  const out: LinkFix[] = [];
  const secs = book.sections;
  secs.forEach((s, i) => {
    if (!s.draft.trim()) return;
    const where = `Page ${i + 1}: ${s.title}`;
    const next = secs[i + 1];
    if (isEnding(s) && !linksOf(s, book).length && next) {
      out.push({ sectionId: s.id, where, kind: "next", what: `Add “Next stop: [GO: ${next.title}]” to the end of this ending page, so readers move on to page ${i + 2}.`, apply: (d) => (linksOf({ ...s, draft: d }, book).length ? d : addBlock(d, `Next stop: [GO: ${next.title}]`)) });
    }
    const lines = s.draft.split("\n");
    const choice = lines.map((l, k) => (CHOICE_LINE.test(l) ? k : -1)).filter((k) => k >= 0);
    const linked = choice.filter((k) => /\[GO:/i.test(lines[k]));
    const bare = choice.filter((k) => !/\[GO:/i.test(lines[k]));
    if (choice.length >= 2 && linked.length >= 1 && bare.length) {
      out.push({ sectionId: s.id, where, kind: "retry", what: `${bare.length} answer line(s) have no link. Add [GO: ${s.title}] to ${bare.length === 1 ? "it" : "each"}, so a wrong answer lets the reader try this page again.`, apply: (d) => d.split("\n").map((l) => (CHOICE_LINE.test(l) && !/\[GO:/i.test(l) ? `${l.replace(/\s+$/, "")} [GO: ${s.title}]` : l)).join("\n") });
    }
  });
  return out;
}
