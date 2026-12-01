import type { Book } from "../types";
import { estimatePages, type Finding } from "./checks";
import { matterOf } from "./matter";

const NUM_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const strip = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&[a-z]+;/g, " ");
const WORD_NUM = new RegExp(`\\b(\\d{1,3}|${Object.keys(NUM_WORDS).join("|")})(\\+)?\\s+(?:\\w+\\s+){0,2}?(pages to color|coloring pages|pages|illustrations|stories|puzzles|mazes|activities|recipes|quizzes|riddles)\\b`, "gi");

/** Everything the book itself actually contains: page text, worksheets, section titles and matter pages. */
function bookText(book: Book): string {
  const m = Object.values(matterOf(book)).join(" ");
  return norm(book.sections.map((s) => `${s.title} ${s.draft} ${Object.values(s.data ?? {}).join(" ")}`).join(" ") + " " + m);
}
const count = (text: string, re: RegExp) => (text.match(new RegExp(re.source, "gi")) ?? []).length;

/** Things a listing can promise that the book must really contain. Claim words are looked for in the listing; evidence in the book. */
const FEATURES: { name: string; claim: RegExp; evidence: (book: Book, text: string) => boolean }[] = [
  { name: "a glossary", claim: /\bglossary\b/i, evidence: (_b, t) => /\bglossary\b/.test(t) },
  { name: "an answer key", claim: /\banswer key\b|\banswers? (?:in the back|included)\b/i, evidence: (b, t) => /\banswer key\b|\banswers\b/.test(t) || b.sections.some((s) => /\[ANSWER_KEY\]/i.test(s.draft) || !!s.doodleAnswer?.trim()) },
  { name: "stickers", claim: /\bstickers?\b/i, evidence: (_b, t) => /\bsticker/.test(t) },
  { name: "quizzes", claim: /\bquiz(?:zes)?\b/i, evidence: (_b, t) => /\bquiz/.test(t) },
  { name: "mazes", claim: /\bmazes?\b/i, evidence: (_b, t) => /\bmaze/.test(t) },
  { name: "word searches", claim: /\bword searches?\b/i, evidence: (_b, t) => /\bword search/.test(t) },
  { name: "recipes", claim: /\brecipes?\b/i, evidence: (_b, t) => /\bingredients?\b|\brecipe\b/.test(t) },
  { name: "pronunciation help", claim: /\bphonetic\b|\bpronunciation\b/i, evidence: (_b, t) => /\([a-z]+(?:-[A-Za-z]+){1,}\)|\bpronounc|\bphonetic/.test(t) },
  { name: "coloring pages", claim: /\bcoloring pages?\b|\bpages to color\b|\bcolor(?:ing)? journey\b/i, evidence: (b, t) => b.mode === "activity" || b.sections.some((s) => s.kind === "coloring") || /\bcolor the\b/.test(t) },
];
const LANGS = ["tagalog", "bisaya", "cebuano", "spanish", "french", "hindi", "mandarin"];

/** Free (no AI) check that the title, cover, keywords, description and A+ copy agree with each other and with what the book really contains. */
export function listingCheck(book: Book): Finding[] {
  const out: Finding[] = [];
  const add = (level: Finding["level"], where: string, text: string) => out.push({ level, where, text });

  // 1. Title and subtitle hygiene.
  for (const [label, v] of [["Title", book.title], ["Subtitle", book.subtitle]] as const) {
    if (/[:\-–—,;]\s*$/.test(v ?? "")) add("fix", label, `${label} ends with a stray "${v.trim().slice(-1)}". Amazon will show it. Remove it in tab 1.`);
    if (/\t|\s{2,}/.test(v ?? "")) add("fix", label, `${label} has a tab or double space inside it. Retype that spot.`);
  }
  if ((book.title + (book.subtitle ? ": " + book.subtitle : "")).length > 200) add("fix", "Title", "Title plus subtitle is over KDP's 200 characters.");

  // 2. Cover wording must match the KDP title and subtitle exactly.
  const c = book.cover;
  if (c) {
    const ct = c.title ?? book.title, cs = c.subtitle ?? book.subtitle;
    if (norm(ct) !== norm(book.title)) add("fix", "Cover vs KDP", `The cover title "${ct.trim()}" differs from the book title "${book.title.trim()}". Amazon requires them to match.`);
    if (norm(cs ?? "") !== norm(book.subtitle ?? "")) add("fix", "Cover vs KDP", `The cover subtitle "${(cs ?? "").trim() || "(none)"}" differs from the KDP subtitle "${(book.subtitle ?? "").trim() || "(none)"}". Amazon requires them to match; change one in tab 1 or tab 3.`);
    if (c.pageCount && c.pageCount < estimatePages(book) - 1) add("fix", "Cover", `Cover Studio page count is ${c.pageCount} but the book prints about ${estimatePages(book)} pages, so the spine will be too thin.`);
  }

  const k = book.kdp;
  if (!k) return out;
  const listing = [k.htmlDescription ? strip(k.htmlDescription) : "", ...k.aPlusModules.map((m) => `${m.headline} ${m.body}`), book.title, book.subtitle, ...k.keywords].join(" ");
  const listingNorm = norm(listing);
  const text = bookText(book);

  // 3. Numbers in the listing ("32 pages", "eight coloring pages") against the real book.
  const pages = book.cover?.pageCount && book.cover.pageCount > 0 ? book.cover.pageCount : estimatePages(book);
  const colorPages = book.sections.filter((s) => s.kind === "coloring").length;
  // Trim sizes like "8.5 x 11 pages" are not a page count: drop them before looking for numbers.
  const descAndA = norm([k.htmlDescription ? strip(k.htmlDescription) : "", ...k.aPlusModules.map((m) => `${m.headline} ${m.body}`)].join(" ")).replace(/\d+(?:\.\d+)?\s*(?:x|×|by)\s*\d+(?:\.\d+)?/g, " ");
  const seen = new Set<string>();
  for (const m of descAndA.matchAll(WORD_NUM)) {
    const n = /^\d/.test(m[1]) ? Number(m[1]) : NUM_WORDS[m[1].toLowerCase()];
    const plus = !!m[2], unit = m[3].toLowerCase();
    const key = `${n}${plus}${unit}`;
    if (!n || seen.has(key)) continue;
    seen.add(key);
    if (unit === "pages") {
      const wrong = plus ? n > pages : Math.abs(n - pages) > 4;
      if (wrong) add("fix", "Listing numbers", `The listing says "${m[0]}" but the book prints about ${pages} pages.`);
    } else if (/color/.test(unit)) {
      if (colorPages && (plus ? n > colorPages : n !== colorPages)) add("fix", "Listing numbers", `The listing says "${m[0]}" but the book has ${colorPages} coloring pages.`);
    } else if (unit === "stories") {
      const stories = book.sections.filter((s) => s.kind !== "coloring" && s.draft.trim()).length;
      if (stories && (plus ? n > stories : Math.abs(n - stories) > 1)) add("fix", "Listing numbers", `The listing says "${m[0]}" but the book has ${stories} story pages.`);
    }
  }

  // 4. Features the listing promises but the book does not contain.
  for (const f of FEATURES) if (f.claim.test(listing) && !f.evidence(book, text)) add("fix", "Listing promises", `The listing mentions ${f.name}, but nothing in the book contains it. Add it to the book or take it out of the title, keywords, description and A+ copy.`);
  for (const lang of LANGS) {
    if (!new RegExp(`\\b${lang}\\b`, "i").test(listingNorm)) continue;
    const n = count(text, new RegExp(`\\b${lang}\\b`));
    if (n < 2 && !/\bglossary\b/.test(text)) add("note", "Listing promises", `The listing mentions ${lang[0].toUpperCase() + lang.slice(1)} but the book itself uses the word only ${n} time${n === 1 ? "" : "s"}. If the book has only a few words in that language, describe it as "a few Filipino words" instead of a language book.`);
  }
  if (/\bbilingual\b/i.test(listing) && !LANGS.some((l) => count(text, new RegExp(`\\b${l}\\b`)) >= 3)) add("fix", "Listing promises", `The listing says "bilingual" but the book is written in one language. Remove that word.`);

  // 5. Categories that do not fit the book.
  for (const cat of k.categories ?? []) {
    if (/coloring/i.test(cat) && !colorPages && book.mode !== "activity") add("fix", "Categories", `"${cat}" is a coloring category but the book has no coloring pages.`);
    if (/counting/i.test(cat) && book.mode === "storybook") add("note", "Categories", `"${cat}": a Counting category suits books whose main point is counting. A storybook with a little counting may be better in Action & Adventure or Geography & Cultures.`);
  }
  return out;
}
