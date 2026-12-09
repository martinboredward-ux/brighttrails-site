import DraftEditor from "./DraftEditor";
import type { Book } from "../types";
import { TooltipButton } from "./TooltipButton";
import JobStatus from "./JobStatus";

const MARK = "--- MARKET POSITIONING ---";

interface Props {
  book: Book;
  update: (p: Partial<Book>) => void;
  commit: (p: Partial<Book>) => Promise<void>;
  run: (a: "market_research" | "fill_details") => void;
  locked: boolean;
}

const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

/** The order to work Tab 1 in, with a tick for each step that looks done and a Notes box that comes first. */
export default function StepGuide({ book }: Props) {
  const applied = book.notes.includes(MARK);
  const reviewDone = !!book.preReview.trim();
  const fixesApplied = book.lastApplied?.kind === "idea";
  const detailsDone = !!(book.title.trim() && book.subtitle?.trim() && book.audience?.trim() && book.styleBible.trim());
  const steps: { n: string; label: string; done: boolean; target: string }[] = [
    { n: "1A", label: "Put your idea in Notes", done: book.notes.trim().length > 20, target: "step-notes" },
    { n: "1B", label: "Run Market Research, then Update in Notes & KDP", done: !!book.research.trim() && applied, target: "step-research" },
    { n: "1C", label: "Fill the details and Style Bible (Suggest, or type the Core inputs)", done: detailsDone, target: "step-details" },
    { n: "1D", label: "Run the Idea, Market & Age-Fit Review, tick fixes and apply them", done: reviewDone && fixesApplied, target: "step-review" },
  ];
  const next = steps.find((s) => !s.done);
  return (
    <section className="card space-y-3">
      <h2 className="text-base font-bold text-forest">Tab 1 order: work down this list, then go to tab 2</h2>
      <ol className="space-y-1">
        {steps.map((s) => (
          <li key={s.n}>
            <button type="button" onClick={() => go(s.target)} className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-forest/10 ${next?.n === s.n ? "bg-sun/30 font-semibold" : ""}`}>
              <span className={`inline-flex h-6 min-w-9 shrink-0 items-center justify-center rounded px-1.5 text-xs font-extrabold ${s.done ? "bg-forest text-cream" : "border border-forest text-forest"}`}>{s.done ? "✓ " : ""}{s.n}</span>
              {s.label}
            </button>
          </li>
        ))}
      </ol>
      <p className="hint">{next ? `Next: ${next.n}, ${next.label.toLowerCase()}.` : "All four steps look done. Go to tab 2 · Book Builder."} Ticks are a guide only; you can skip steps you do not need.</p>
    </section>
  );
}

/** Live size of a text box, so a cut-off paste or a short copy is obvious at a glance. */
export function TextCounts({ text }: { text: string }) {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return <p className="hint">{text.length.toLocaleString()} characters · {words.toLocaleString()} words</p>;
}

/** 1A: the Notes box. */
export function NotesCard({ book, update, locked }: { book: Book; update: (p: Partial<Book>) => void; locked: boolean }) {
  return (
    <section className="card space-y-2">
      <div id="step-notes" className="scroll-mt-4">
        <label className="label">Notes (your idea, rough is fine)</label>
        <DraftEditor className="field min-h-48" value={book.notes} readOnly={locked} onChange={(v) => update({ notes: v })}
          placeholder={"Type messy ideas here. Or write storyline choices like:\nOption A: ...\nOption B: ...\nThe review in 1D compares them and recommends one."} />
        <TextCounts text={book.notes} />
      </div>
    </section>
  );
}

/** 1C: the Suggest details & Style Bible button, shown directly above the Core inputs. */
export function SuggestDetails({ book, run, locked }: { book: Book; run: (a: "fill_details") => void; locked: boolean }) {
  const running = book.jobStatus === "running" || locked;
  const fill = book.studio?.detailsFill;
  return (
    <section className="card space-y-2">
      <div id="step-details" className="scroll-mt-4 space-y-2 rounded-lg border border-line p-3">
        <h3 className="text-sm font-bold text-forest">Suggest the details</h3>
        <p className="hint">Reads your Notes and the market research, then fills ONLY the empty boxes below: Subtitle, Audience (with age range) and the Style Bible. It never overwrites what you typed. A better title or Studio type is only suggested, never changed. A restore point is saved first. You can also type all of these yourself in Core inputs below.</p>
        <TooltipButton className="btn" disabled={running || !book.notes.trim()} onClick={() => run("fill_details")}>Suggest details &amp; Style Bible</TooltipButton>
        <JobStatus book={book} only={["fill_details"]} />
        {fill && (
          <div className="rounded bg-forest/5 px-3 py-2 text-sm">
            {fill.filled.length ? <p>Filled: {fill.filled.join(", ")}.</p> : <p>Nothing was empty, so nothing was filled.</p>}
            {fill.kept.length > 0 && <p>Kept what you wrote: {fill.kept.join(", ")}.</p>}
            {fill.ideas.map((t) => <p key={t}>{t} (not applied; change it in Core inputs if you like it).</p>)}
          </div>
        )}
      </div>
    </section>
  );
}
