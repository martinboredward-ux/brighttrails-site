import type { Book } from "../types";

/** The copyright page the author wrote for this book (Export options), if any. Saved in book.studio.copyright; the ISBN can differ per part. */
export type CopyrightSettings = { text?: string; isbn?: string; isbnP1?: string; isbnP2?: string };

export const COPYRIGHT_HINT = "Use {year}, {author}, {title}, {isbn} and {publisher}; one line per paragraph.";

export function copyrightOf(book: Book): CopyrightSettings {
  return ((book.studio ?? {}) as { copyright?: CopyrightSettings }).copyright ?? {};
}

/** The author's own copyright lines with the placeholders filled in, or null to use Studio's standard wording. A line that is only {isbn} is dropped when there is no ISBN. */
export function customCopyright(book: Book, author: string): string[] | null {
  const c = copyrightOf(book);
  const text = (c.text ?? "").trim();
  if (!text) return null;
  const isbn = (c.isbn ?? "").trim();
  const fill = (l: string) => l.replace(/\{year\}/g, String(new Date().getFullYear())).replace(/\{author\}/g, author).replace(/\{title\}/g, book.title || "").replace(/\{publisher\}/g, "Bright Trails Publishing").replace(/\{isbn\}/g, isbn);
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !(l.includes("{isbn}") && !isbn && /^[^A-Za-z0-9]*(isbn[^A-Za-z0-9]*)?\{isbn\}[^A-Za-z0-9]*$/i.test(l))).map(fill).filter(Boolean);
}
