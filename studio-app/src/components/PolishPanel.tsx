import type { Action, Book } from "../types";
import { TooltipButton } from "./TooltipButton";
import JobStatus from "./JobStatus";
import ReviewFixPicker, { type CompareItem } from "./ReviewFixPicker";
import { meta } from "../utils/studioMeta";

interface Props { book: Book; update: (p: Partial<Book>) => void; commit: (p: Partial<Book>) => Promise<void>; run: (a: Action) => Promise<void> }

/** Review #2: Pre-Cover Proofread & Formatting QA. Runs after drafting and pictures, just before the Cover Studio. */
export default function PolishPanel({ book, update, commit, run }: Props) {
  const running = book.jobStatus === "running";
  const drafted = book.sections.filter((s) => s.draft.trim()).length;
  const backup = book.previousSectionsBackup;
  const applied = book.lastApplied?.kind === "qa" ? book.lastApplied : null;
  const compare: CompareItem[] = [];
  if (applied && !applied.proposed && backup) {
    book.sections.forEach((s, i) => {
      const old = backup.find((b) => b.id === s.id);
      if (old && old.draft !== s.draft) compare.push({ label: `Section ${i + 1}: ${s.title}`, before: old.draft, after: s.draft });
    });
  }
  return (
    <section className="card space-y-3">
      <h2 className="text-base font-bold text-forest">Review #2: Pre-Cover Proofread &amp; Formatting QA</h2>
      <p className="hint">Run this after drafting and pictures, just before the Cover Studio. It checks only spelling, grammar and typos, Tagalog and special-term consistency, broken [ brackets or missing tags, Answer Key vs Worksheet accuracy, missing section artwork, and reading level. A toddler Storybook should have no Word Bank drills. {drafted} of {book.sections.length} sections drafted.</p>
      <div className="flex flex-wrap gap-2">
        <TooltipButton className="btn" disabled={running || !drafted} onClick={() => run("review_book")}>Run Proofread &amp; Formatting QA</TooltipButton>
      </div>
      <JobStatus book={book} only={["review_book", "apply_polish"]} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={meta(book).reviewFirst !== false} onChange={(e) => void commit({ studio: { ...meta(book), reviewFirst: e.target.checked } })} />
        <span>Review each chapter's changes before they replace my text <span className="text-muted">(recommended: Apply fixes, and redrafting a section that already has text, hold the AI's rewrite for you to accept or reject; turn off to replace the text straight away)</span></span></label>
      {Object.keys(book.proposals ?? {}).length > 0 && <p className="text-sm text-accent">{Object.keys(book.proposals ?? {}).length} proposed change{Object.keys(book.proposals ?? {}).length === 1 ? " is" : "s are"} waiting for you: see "Proposed changes waiting for you" above the Sections list.</p>}
      {book.review.trim() && (
        <>
          <textarea className="field min-h-56 font-mono" value={book.review} readOnly aria-label="Proofread and formatting QA" />
          <ReviewFixPicker
            fixes={book.reviewFixes ?? []}
            selected={book.reviewSelected ?? []}
            onSelect={(ids) => update({ reviewSelected: ids })}
            extra={book.polishDirection}
            onExtra={(t) => update({ polishDirection: t })}
            extraPlaceholder="e.g. Also change every 'Mama' to 'Nanay'. Do not touch section 4."
            busy={running}
            onApply={() => run("apply_polish")}
            applied={applied}
            compare={compare}
            canUndo={!!backup}
            onUndo={() => void commit({ sections: backup ?? book.sections, previousSectionsBackup: null, lastApplied: null })}
          />
        </>
      )}
      {book.workbook && (<><h3 className="text-sm font-bold text-forest">Companion workbook</h3><textarea className="field min-h-48 font-mono" value={book.workbook} onChange={(e) => update({ workbook: e.target.value })} /></>)}
    </section>
  );
}
