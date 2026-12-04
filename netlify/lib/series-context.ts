import { getBook, type Book } from "./studio-store.ts";

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

/** Front/Back matter sections (map, glossary) are not story scenes. */
const MATTER = /^(front|back)\s*:/i;

function summarise(b: Book): string {
  // Fiction: send every scene (summary only, which already names the viewpoint) so book 2 sees all of book 1's story, not just the first dozen scenes.
  const fiction = b.mode === "fiction";
  const sections = b.sections
    .filter((s) => !(fiction && MATTER.test(s.title || "")))
    .map((s) => `- ${s.title}: ${clip((s.summary || (fiction ? "" : s.draft) || "").replace(/\s+/g, " "), fiction ? 220 : 160)}`)
    .join("\n");
  return [
    `### ${b.title}${b.subtitle ? `: ${b.subtitle}` : ""}${b.seriesName ? ` (series: ${b.seriesName})` : ""}`,
    b.audience ? `Audience: ${b.audience}` : "",
    b.styleBible ? `Style bible:\n${clip(b.styleBible, fiction ? 3000 : 2200)}` : "",
    b.notes ? `Notes: ${clip(b.notes.replace(/\s+/g, " "), fiction ? 3500 : 1200)}` : "",
    sections ? `Sections:\n${clip(sections, fiction ? 7500 : 2000)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Text block describing the books this book is linked to, for use in prompts.
 * Returns "" when nothing is linked. Capped so prompts stay a sensible size.
 */
export async function seriesContext(book: Book): Promise<string> {
  const ids = (book.linkedBookIds ?? []).filter((id) => id && id !== book.id).slice(0, 6);
  if (!ids.length && !book.seriesName) return "";
  const linked = (await Promise.all(ids.map((id) => getBook(id)))).filter((b): b is Book => !!b);
  const head = book.seriesName ? `Series name: ${book.seriesName}\n` : "";
  if (!linked.length) return `\nSERIES CONTEXT\n${head}`;
  return `\nSERIES CONTEXT (earlier or related books in the same series. Keep characters, facts, voice and terms consistent with them. Do not copy their text.)\n${head}${clip(linked.map(summarise).join("\n\n"), linked.some((b) => b.mode === "fiction") ? 16000 : 11000)}\n`;
}
