import type { Book, GeneratedImage } from "../types";
import { aplusImageIds } from "../aplusStd";

/** Every picture id the book still depends on: Library items, the cover, A+ modules and the newest picture on each page. Anything else is safe to delete. */
export function protectedImageIds(book: Book): Set<string> {
  const keep = new Set<string>();
  const add = (id?: string) => { if (id) keep.add(id); };
  (book.characters ?? []).forEach((c) => add(c.id));
  add(book.characterRefId);
  add(book.cornerPropId);
  const c = book.cover ?? {};
  add(c.frontArtId); add(c.backArtId); add(c.backCoverId);
  (c.refCoverIds ?? []).forEach(add);
  (c.ideas?.concepts ?? []).forEach((i) => add(i.artId));
  (book.kdp?.aPlusModules ?? []).forEach((m) => aplusImageIds(m).forEach(add));
  for (const s of book.sections) {
    const mine = book.images.filter((i) => i.sectionId === s.id);
    add(mine.filter((i) => i.slot !== "puzzle").slice(-1)[0]?.id);   // the picture the page uses
    add(mine.filter((i) => i.slot === "puzzle").slice(-1)[0]?.id);   // the puzzle the worksheet uses
  }
  return keep;
}

export interface UnusedPicture { img: GeneratedImage; reason: string; kind: "older" | "removed" | "loose" }

/** Pictures nothing in the book points to, with a plain reason for each. */
export function unusedPictures(book: Book): UnusedPicture[] {
  const keep = protectedImageIds(book);
  const pageOf = (id?: string) => { const i = book.sections.findIndex((s) => s.id === id); return i; };
  return book.images.filter((i) => !keep.has(i.id)).map((img) => {
    const n = pageOf(img.sectionId);
    const reason = n >= 0 ? `An older picture for page ${n + 1} (a newer one is in use)` : img.sectionId ? "Was on a page that no longer exists" : "Not attached to any page";
    return { img, reason, kind: (n >= 0 ? "older" : img.sectionId ? "removed" : "loose") as UnusedPicture["kind"] };
  });
}
