import type { Book } from "../types";
import { COPYRIGHT_HINT, copyrightOf } from "../utils/copyrightText";

const STANDARD = "Copyright © {year} {author}\nAll rights reserved. No part of this book may be reproduced without written permission, except for short quotations in a review.\nFirst Edition, {year}.\nISBN: {isbn}\nPublished by {publisher}";

/** Your own copyright page for the book (every book type). Empty = Studio's standard wording. Saved with the book. */
export default function CopyrightEditor({ book, update, split }: { book: Book; update: (p: Partial<Book>) => void; split?: boolean }) {
  const c = copyrightOf(book);
  const set = (patch: Partial<typeof c>) => update({ studio: { ...(book.studio ?? {}), copyright: { ...c, ...patch } } });
  return (
    <div className="space-y-2 rounded-lg border border-line p-3 text-sm">
      <p className="font-bold text-forest">Copyright page wording</p>
      <p className="hint">{COPYRIGHT_HINT} Leave it empty to use Studio's standard wording.</p>
      <textarea className="field min-h-28 w-full font-mono text-xs" value={c.text ?? ""} placeholder={STANDARD} onChange={(e) => set({ text: e.target.value })} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-alt !px-2 !py-1 text-xs" onClick={() => set({ text: STANDARD })}>Start from the standard wording</button>
        {c.text ? <button type="button" className="btn-alt !px-2 !py-1 text-xs" onClick={() => set({ text: "" })}>Back to the standard wording</button> : null}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-xs text-muted">ISBN{split ? " (whole book)" : ""}<input className="field mt-1" value={c.isbn ?? ""} onChange={(e) => set({ isbn: e.target.value })} /></label>
        {split && <label className="text-xs text-muted">ISBN of Part One<input className="field mt-1" value={c.isbnP1 ?? ""} onChange={(e) => set({ isbnP1: e.target.value })} /></label>}
        {split && <label className="text-xs text-muted">ISBN of Part Two<input className="field mt-1" value={c.isbnP2 ?? ""} onChange={(e) => set({ isbnP2: e.target.value })} /></label>}
      </div>
    </div>
  );
}
