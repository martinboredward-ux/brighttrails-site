import type { Book } from "../types";
import { chapters, matterSections, splitIndex } from "./fictionExporter";

export interface GlossaryHit { page: string; term: string; firstIn: string }

/** Glossary lines ("Term | definition" or "**Term** definition") in a page that prints in Part One whose term first shows up in the story only after the saved break. A free word-search check: it cannot tell what a definition gives away, only that the word itself belongs to Part Two. */
export function glossarySpoilers(book: Book): GlossaryHit[] {
  const k = splitIndex(book);
  if (k < 0 || k >= book.sections.length - 1) return [];
  const isStory = (s: Book["sections"][number]) => chapters({ ...book, sections: [s] }).length > 0;
  const story = book.sections.map((s, i) => ({ s, i })).filter((x) => isStory(x.s) && x.s.draft?.trim());
  const first = (term: string) => {
    const t = term.toLowerCase();
    return story.find((x) => x.s.draft.toLowerCase().includes(t));
  };
  const out: GlossaryHit[] = [];
  for (const m of matterSections(book, "p1")) {
    if (m.where !== "back" && m.where !== "front") continue;
    for (const line of m.draft.split(/\n+/)) {
      const g = /^\*\*(.+?)\*\*/.exec(line.trim()) ?? /^([^|]{2,60}?)\s*\|\s*\S/.exec(line.trim());
      if (!g) continue;
      const term = g[1].trim();
      const hit = first(term);
      if (hit && hit.i > k) out.push({ page: m.title || "(untitled page)", term, firstIn: hit.s.title });
    }
  }
  return out;
}
