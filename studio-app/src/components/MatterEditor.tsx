import type { Book } from "../types";
import { MATTER_STARTERS, matterOf, type Matter } from "../utils/matter";
import { meta } from "../utils/studioMeta";
import { TooltipButton } from "./TooltipButton";

const MATTER_LABEL: Record<keyof Matter, string> = { belongs: "This book belongs to (name page)", dedication: "Dedication", howTo: "How to use this book", drawIt: "Draw-your-own page (big empty drawing box)", favorite: "My favorite part (writing lines)", about: "About the author", alsoBy: "Also by / more books", review: "Review request" };

/** Front and back matter pages for any book type. Filled boxes become pages in the printable book. */
export default function MatterEditor({ book, update, commit }: { book: Book; update: (p: Partial<Book>) => void; commit: (p: Partial<Book>) => Promise<void> }) {
  const m = matterOf(book);
  const setMatter = (k: keyof Matter, v: string) => update({ studio: { ...meta(book), matter: { ...m, [k]: v } } as Book["studio"] });
  const all = () => update({ studio: { ...meta(book), matter: { ...m, ...Object.fromEntries((Object.keys(MATTER_STARTERS) as (keyof Matter)[]).filter((k) => !m[k].trim()).map((k) => [k, MATTER_STARTERS[k]])) } } as Book["studio"] });
  const clearAll = () => update({ studio: { ...meta(book), matter: {} } as Book["studio"] });
  return (
    <details className="card" open>
      <summary className="cursor-pointer text-lg font-bold text-forest">Front &amp; back matter pages <span className="text-sm font-normal text-muted">(click to open or close)</span></summary>
      <p className="mt-2 text-sm text-muted">Extra pages around your story: a belongs-to page, a dedication, about the author, more books in the series and a review request. <b>Any box you fill in becomes a page in the printable book; empty boxes add nothing.</b> Press Save at the bottom of this box when you are done.</p>
      <div className="mt-2 space-y-2">
        <TooltipButton className="btn-alt" onClick={all} tip="Fills every empty box with its starter text so each page is added. Edit them afterwards.">Use all the starter pages</TooltipButton>
        <TooltipButton className="btn-alt ml-2" onClick={clearAll} tip="Empties every box so none of these pages print. Press Save afterwards.">Clear all pages</TooltipButton>
        {(Object.keys(MATTER_LABEL) as (keyof Matter)[]).map((k) => (
          <label key={k} className="block text-xs text-muted">{MATTER_LABEL[k]}
            <textarea className="field mt-1 min-h-14" value={m[k]} onChange={(e) => setMatter(k, e.target.value)} placeholder={MATTER_STARTERS[k]} />
            {!m[k] ? <button type="button" className="underline" onClick={() => setMatter(k, MATTER_STARTERS[k])}>Use the starter text</button> : <button type="button" className="underline" onClick={() => setMatter(k, "")}>Clear this page (it will not print)</button>}
          </label>
        ))}
        <p className="hint">Filled pages are added to the printable book: belongs-to, dedication and how-to after the copyright page; draw-your-own, favorite part, about, also-by and review request at the end. Leave a box empty to skip that page. Each page adds to your page count (KDP needs at least 24).</p>
        <TooltipButton className="btn-alt" onClick={() => void commit({ studio: book.studio })}>Save</TooltipButton>
      </div>
    </details>
  );
}
