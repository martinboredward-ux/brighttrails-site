import { BOOK_LIMIT_MB, BOOK_RED_MB, BOOK_WARN_MB } from "../utils/studioMeta";
import { KDP_MAX_PAGES } from "../utils/novelLayout";

interface Props { note: string; fail: boolean; mb: number; pages: number | null; trim?: string }

/** Bottom strip: proof of the last save, book size, and the page count against KDP's limits. Always visible, never scrolls. */
export default function StatusBar({ note, fail, mb, pages, trim }: Props) {
  const over = pages !== null && pages > KDP_MAX_PAGES;
  const under = pages !== null && pages < 24;
  return (
    <footer className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-0.5 border-t border-line bg-surface px-3 py-1 text-xs text-muted print:hidden" role="contentinfo">
      <span className={`min-w-0 flex-1 truncate ${fail ? "font-bold text-red-700" : ""}`} title={note}>{fail ? "Last save did not verify: see the red message" : note || "No changes saved yet this visit"}</span>
      <span className={mb >= BOOK_RED_MB ? "font-semibold text-red-700" : mb >= BOOK_WARN_MB ? "text-accent" : ""} title={`Size of this book as Studio saves it. The server refuses a save of about ${BOOK_LIMIT_MB} MB. Restore points are stored apart and do not count.`}>Book {mb.toFixed(1)} MB of {BOOK_LIMIT_MB}</span>
      {pages !== null && (
        <span className={over || under ? "font-semibold text-red-700" : ""} title={`Estimated interior pages${trim ? ` at ${trim}` : ""}. KDP paperbacks must be 24 to ${KDP_MAX_PAGES} pages.`}>
          ~{pages} pages{over ? ` · over KDP's ${KDP_MAX_PAGES}` : under ? " · under KDP's 24" : ` · fits KDP (24–${KDP_MAX_PAGES})`}
        </span>
      )}
    </footer>
  );
}
