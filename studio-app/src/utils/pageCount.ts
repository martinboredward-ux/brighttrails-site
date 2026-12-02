import { useEffect, useState } from "react";
import type { Book } from "../types";
import { buildPrintableBook } from "../printableBook";
import { buildTemplateBook } from "./templateBook";
import { matterOf } from "./matter";
import { rememberExactPages } from "./checks";

export interface CountOpts { copyrightPage?: boolean; backingPages?: boolean; evenPages?: boolean; pictureLayout?: "page" | "inline"; doodleLayout?: "inline" | "page" }

/** Last exact page count per book, so quick checks (listing check, estimates) can use the real number once it is known. */
export const knownPages = new Map<string, number>();

/** The exact number of pages the printable book will have. It runs the real export without fetching pictures. Returns undefined for books that export to Word (nonfiction). */
export async function countPages(book: Book, o: CountOpts = {}): Promise<number | undefined> {
  if (book.mode === "nonfiction" || book.mode === "fiction" || !book.sections.length) return undefined;
  const tpl = book.mode === "planner" || book.mode === "tracing" || book.mode === "gamebook";
  const html = tpl
    ? await buildTemplateBook(book, { copyrightPage: o.copyrightPage, evenPages: o.evenPages, countOnly: true })
    : await buildPrintableBook(book, { backingPages: !!o.backingPages, pictureLayout: o.pictureLayout, doodleLayout: o.doodleLayout, copyrightPage: o.copyrightPage, evenPages: o.evenPages, countOnly: true });
  const n = (html.match(/<section class="page/g) ?? []).length;
  knownPages.set(book.id, n);
  if (!o.backingPages && o.copyrightPage !== false && o.evenPages !== false && o.doodleLayout !== "page") rememberExactPages(book.id, n);
  return n;
}

/** Live exact page count for the screen. `undefined` while it is being worked out. */
export function useExactPages(book: Book, o: CountOpts): number | undefined {
  const [n, setN] = useState<number | undefined>(undefined);
  const key = JSON.stringify([book.sections, book.images.map((i) => i.id + i.sectionId + (i.slot ?? "")), book.characters, book.cornerPropId, book.studio?.progressMap, book.studio?.picFrame, book.mode, book.trim, matterOf(book), o]);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => { countPages(book, o).then((v) => { if (live) setN(v); }).catch(() => { if (live) setN(undefined); }); }, 400);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return n;
}
