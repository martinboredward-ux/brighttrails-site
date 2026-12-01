import type { Book } from "../types";
import { RANKS, WIDGETS, suggestWidget } from "../utils/activitySvgWidgets";
import { TooltipButton } from "./TooltipButton";

/** Rank from the book's notes, for example "Chapter 5 ... (Rank 2 ★★)" or "Chapters 1-4: Rank 1". */
export function rankFromNotes(notes: string, n: number): 0 | 1 | 2 | 3 {
  for (const line of notes.split(/\r?\n/)) {
    const r = line.match(/rank\s*([123])\b/i);
    if (!r) continue;
    const m = line.match(/chapters?\s*(\d+)(?:\s*(?:-|–|to|through)\s*(\d+))?/i);
    if (!m) continue;
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (n >= a && n <= b) return Number(r[1]) as 1 | 2 | 3;
  }
  return 0;
}

/** One click to take the suggested activity widget and rank badge on every page. Only pages that differ are changed; nothing is ever cleared. */
export default function BulkSuggestions({ book, update }: { book: Book; update: (p: Partial<Book>) => void }) {
  if (book.mode !== "activity" || !book.sections.length) return null;
  const rows = book.sections.map((s, i) => {
    const w = suggestWidget(s);
    const wid = w && (s.widget ?? "wordbank") !== w ? w : undefined;
    const rk = rankFromNotes(book.notes, i + 1);
    const rank = rk && (s.rank ?? 0) !== rk ? rk : undefined;
    return { s, i, wid, rank };
  }).filter((r) => r.wid || r.rank);
  if (!rows.length) return <p className="hint">Every page already has the widget and rank the text and notes suggest.</p>;
  const apply = () => update({ sections: book.sections.map((s) => { const r = rows.find((x) => x.s.id === s.id); return r ? { ...s, ...(r.wid ? { widget: r.wid } : {}), ...(r.rank ? { rank: r.rank } : {}) } : s; }) });
  return (
    <div className="space-y-2 rounded-lg border border-line p-3">
      <TooltipButton className="btn" engine="$0 Free" tip="Sets each page's widget from its text and its rank badge from your notes. Only changes pages that differ from the suggestion." onClick={apply}>Apply suggested widgets and ranks to {rows.length} page{rows.length === 1 ? "" : "s"}</TooltipButton>
      <ul className="text-xs text-muted">
        {rows.map((r) => <li key={r.s.id}>{r.i + 1}. {r.s.title.slice(0, 40)}: {[r.wid && `widget ${WIDGETS.find((w) => w.id === r.wid)?.label ?? r.wid}`, r.rank && RANKS.find((x) => x.id === r.rank)?.label].filter(Boolean).join(", ")}</li>)}
      </ul>
      <p className="hint">You can still change any page by hand afterwards.</p>
    </div>
  );
}
