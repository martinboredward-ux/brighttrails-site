import type { Book } from "../types";
import type { Reserved, ReservedItem } from "../api";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Reserved items that apply to this book: everything except the items the book itself owns. */
export function reservedFor(r: Reserved, book: Pick<Book, "title" | "seriesName" | "slug">): { names: ReservedItem[]; animals: ReservedItem[] } {
  const hay = `${book.title ?? ""} ${book.seriesName ?? ""} ${book.slug ?? ""}`.toLowerCase();
  const applies = (i: ReservedItem) => !i.owner || !hay.includes(i.owner);
  return { names: r.names.filter(applies), animals: r.animals.filter(applies) };
}

export interface ReservedHit { word: string; kind: "name" | "animal"; where: string; owner?: string }

/** Finds reserved names and lead animals in the book's notes, section titles, summaries and drafts. */
export function scanReserved(book: Book, r: Reserved): ReservedHit[] {
  const f = reservedFor(r, book);
  const spots: { where: string; text: string }[] = [
    { where: "Notes", text: book.notes ?? "" },
    // Personal pages (acknowledgments, dedication, about the author, copyright) are skipped: a real person's name there is not a character.
    ...book.sections.flatMap((s, i) => /acknowledg|dedicat|about the author|copyright|thank/i.test(s.title ?? "") ? [] : [
      { where: `Section ${i + 1} (${s.title || "untitled"})`, text: `${s.title} ${s.summary} ${s.draft}` },
    ]),
  ];
  const hits: ReservedHit[] = [];
  const test = (i: ReservedItem, kind: ReservedHit["kind"]) => {
    const plural = kind === "animal" ? "(?:s|es)?" : "";
    // Names are matched exactly as written (capitalized), so the ordinary word "dot" or "dash" is not mistaken for a character. Animals match in any case.
    const re = new RegExp(`\\b${esc(i.name)}${plural}\\b`, kind === "name" ? "" : "i");
    const found = spots.filter((sp) => re.test(sp.text));
    if (kind === "name") { for (const sp of found) hits.push({ word: i.name, kind, where: sp.where, owner: i.owner }); return; }
    // An animal only matters when it is the star: named in the notes or a page title, or showing up on 3 or more pages. A passing "the otter swam past" is fine.
    const inTitle = book.sections.some((s) => re.test(s.title ?? "")) || re.test(`${book.title ?? ""} ${book.subtitle ?? ""} ${book.seriesName ?? ""}`);
    const inNotes = re.test(book.notes ?? "");
    const pages = found.filter((sp) => sp.where !== "Notes");
    if (inTitle || inNotes || pages.length >= 3) for (const sp of found) hits.push({ word: i.name, kind, where: sp.where, owner: i.owner });
  };
  f.names.forEach((i) => test(i, "name"));
  f.animals.forEach((i) => test(i, "animal"));
  return hits;
}
