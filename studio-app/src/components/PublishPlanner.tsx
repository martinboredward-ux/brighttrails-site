import { useMemo, useState } from "react";
import { download } from "../exportZip";
import { buildDocx, buildPrintInterior } from "../utils/nonfictionExporter";
import { glossarySpoilers } from "../utils/glossaryCheck";
import { partInfo, type PartKey } from "../utils/fictionExporter";
import { PAGE_APPEARS, type Book } from "../types";
import { novelSectionPages, KDP_MAX_PAGES } from "../utils/novelLayout";
import { useCollapse, CollapseHeader } from "./useCollapse";
import { TooltipButton } from "./TooltipButton";
import { coverApproved, coverDefaults, spineWidth } from "../utils/coverComposer";

const KDP_CREAM_MAX = 776;
const HARDCOVER_MAX = 550; // KDP hardcover at 5.5 x 8.5; other trims differ, so it is only judged there
const SPINE_WHITE = 0.002252;
const SPINE_CREAM = 0.0025;
const even = (n: number) => n + (n % 2);
type Ed = "full" | "p1" | "p2";
const inEd = (a: string, e: Ed) => a === "all" || (e === "full" ? a === "full" || a === "p2full" : a === "parts" || a === e || (a === "p2full" && e === "p2"));

interface PartInfo { label: string; from: string; to: string; chapters: number; words: number; pages: number }

/** Read-only planner: where could a long book be split into Part One and Part Two? It never changes the book. */
export default function PublishPlanner({ book, update }: { book: Book; update: (p: Partial<Book>) => void }) {
  const plan = useMemo(() => novelSectionPages(book), [book.sections, book.trim, book.studio]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useCollapse("split-planner", true);
  const [err, setErr] = useState("");
  const rows = plan.rows;
  // Back-of-book pages for an edition (the front, contents and part-opening pages are in plan.lead).
  const backFor = (e: Ed) => plan.matter.filter((m) => inEd(m.appears, e) && (m.where === "back" || (m.where === "partEnd" && e !== "full"))).reduce((n, m) => n + m.pages, 0);
  const total = useMemo(() => {
    const words = rows.reduce((n, r) => n + r.words, 0);
    const pages = even(plan.lead("full", rows.length) + rows.reduce((n, r) => n + r.pages, 0) + backFor("full"));
    return { words, pages };
  }, [rows, plan]);
  const half = rows.reduce((n, r) => n + r.pages, 0) / 2;
  const nearestHalf = () => {
    let run = 0, best = 0, bestD = Infinity;
    rows.forEach((r, i) => { run += r.pages; const d = Math.abs(run - half); if (i < rows.length - 1 && d < bestD) { bestD = d; best = i; } });
    return best;
  };
  const savedId = (book.studio as { splitAfter?: string } | undefined)?.splitAfter;
  const savedAt = rows.findIndex((r) => r.id === savedId);
  const k = savedAt >= 0 && savedAt < rows.length - 1 ? savedAt : nearestHalf();
  const spoilers = useMemo(() => glossarySpoilers({ ...book, studio: { ...(book.studio ?? {}), splitAfter: rows[k]?.id } }), [book.sections, rows, k]); // eslint-disable-line react-hooks/exhaustive-deps
  // The chosen break is saved in the book (as a section id, so it survives reordering) and keeps until you change it.
  const setBreakAt = (i: number) => update({ studio: { ...(book.studio ?? {}), splitAfter: rows[i]?.id } });

  const part = (a: number, b: number, label: string): PartInfo => {
    const slice = rows.slice(a, b + 1);
    return {
      label, from: slice[0]?.title ?? "", to: slice[slice.length - 1]?.title ?? "", chapters: slice.length,
      words: slice.reduce((n, r) => n + r.words, 0),
      // Front pages and the matter pages that appear in this part (the map and glossary in both, the part pages in their own part).
      pages: even(plan.lead(label === "Part One" ? "p1" : "p2", slice.length) + slice.reduce((n, r) => n + r.pages, 0) + backFor(label === "Part One" ? "p1" : "p2")),
    };
  };
  const hardcoverOk = book.trim === "5.5x8.5";
  const p1 = rows.length > 1 ? part(0, k, "Part One") : null;
  const p2 = rows.length > 1 ? part(k + 1, rows.length - 1, "Part Two") : null;
  const nextIsDivider = rows[k + 1]?.divider;
  const breakInsideAct = rows.some((r) => r.divider) && !nextIsDivider;
  const lopsided = p1 && p2 ? Math.abs(p1.pages - p2.pages) / Math.max(p1.pages, p2.pages) > 0.15 : false;

  const fit = (pages: number) => (
    <span className="space-x-2">
      <span className={pages <= KDP_MAX_PAGES ? "text-green" : "text-accent"}>white paper {pages <= KDP_MAX_PAGES ? "fits" : "too long"} ({KDP_MAX_PAGES})</span>
      <span className={pages <= KDP_CREAM_MAX ? "text-green" : "text-accent"}>cream {pages <= KDP_CREAM_MAX ? "fits" : "too long"} ({KDP_CREAM_MAX})</span>
      {hardcoverOk ? <span className={pages <= HARDCOVER_MAX ? "text-green" : "text-accent"}>hardcover {pages <= HARDCOVER_MAX ? "fits" : "too long"} ({HARDCOVER_MAX})</span> : <span className="text-muted">hardcover: check KDP for this trim</span>}
    </span>
  );
  const spine = (pages: number) => `${(pages * SPINE_WHITE).toFixed(3)} in white, ${(pages * SPINE_CREAM).toFixed(3)} in cream`;

  if (rows.length < 2) return null;
  let cum = 0;
  return (
    <section className="card space-y-2">
      <CollapseHeader title="Split planner: Part One and Part Two" open={open} onToggle={() => setOpen(!open)} summary={`${total.words.toLocaleString()} words · ~${total.pages} pages whole book`} />
      {open && (
        <div className="space-y-3 text-sm">
          <p className="hint">Your chosen break is saved with the book (press Save if the top bar says Unsaved). It is a planning note only: it does not change your manuscript, locks or restore points, and it creates nothing. Page counts use the same Print Interior layout as the page counter ({plan.trim.replace("x", " × ")} in), with the front pages and every front or back page counted in the part or parts it appears in (set on each page in Write, Art & pages). Treat the result as an estimate until you have printed proofs.</p>
          <p>Whole book: <b>{total.words.toLocaleString()}</b> words, about <b>{total.pages}</b> pages. {fit(total.pages)}</p>
          <div className="flex flex-wrap items-center gap-2">
            <label>Break after
              <select className="field ml-1 !w-auto max-w-72" value={k} onChange={(e) => setBreakAt(Number(e.target.value))}>
                {rows.slice(0, -1).map((r, i) => <option key={r.id} value={i}>{r.title || `Section ${i + 1}`}</option>)}
              </select>
            </label>
            <TooltipButton className="btn-alt" onClick={() => setBreakAt(nearestHalf())}>Suggest an even split</TooltipButton>
            <span className="text-xs text-muted">{savedAt >= 0 ? "Saved plan" : "Not chosen yet: showing the even split"}</span>
          </div>
          {p1 && p2 && (
            <div className="grid gap-2 md:grid-cols-2">
              {[p1, p2].map((p) => (
                <div key={p.label} className="rounded-lg border border-line p-2">
                  <p className="font-bold text-forest">{p.label}</p>
                  <p className="text-xs text-muted">{p.from} → {p.to} · {p.chapters} sections</p>
                  <p>{p.words.toLocaleString()} words · about <b>{p.pages}</b> pages</p>
                  <p className="text-xs">{fit(p.pages)}</p>
                  <p className="text-xs text-muted">Spine at this length: about {spine(p.pages)} (final numbers come from Cover Studio).</p>
                  {(() => {
                    const k2 = p.label === "Part One" ? "p1" : "p2", cs = coverDefaults(book, k2);
                    return <p className="text-xs">Cover: {cs.frontArtId ? "picture added" : "no picture yet"} · {cs.pageCount} pages on the cover, spine {spineWidth(cs.pageCount ?? 0, cs.paper).toFixed(3)} in ({cs.paper === "cream" ? "cream" : "white"}) · {coverApproved(cs) ? <b className="text-green">approved ✓</b> : "not approved"}. {(cs.pageCount ?? 0) !== p.pages && <span className="text-accent">The planner says about {p.pages} pages, so check the cover's page count.</span>} <span className="text-muted">Set it in Cover Studio, Part tabs.</span></p>;
                  })()}
                  <PartTools book={{ ...book, studio: { ...(book.studio ?? {}), splitAfter: rows[k]?.id } }} update={update} part={p.label === "Part One" ? "p1" : "p2"} onError={setErr} />
                </div>
              ))}
            </div>
          )}
          {err && <p className="rounded bg-accent/15 px-2 py-1 text-xs text-accent" role="alert">{err}</p>}
          {spoilers.length > 0 && (
            <div className="rounded bg-sun/30 px-2 py-1 text-xs" role="status">
              <p className="font-semibold">Possible spoilers in Part One's reference pages ({spoilers.length})</p>
              <p>These glossary words first appear in the story after the break, so a reader of Part One alone would meet them early. Move them to Part Two's pages or drop them from Part One.</p>
              <ul className="mt-1 list-disc pl-4">{spoilers.slice(0, 12).map((h, i) => <li key={i}>{h.term} (in {h.page}) first appears in {h.firstIn}</li>)}{spoilers.length > 12 && <li>and {spoilers.length - 12} more</li>}</ul>
            </div>
          )}
          {breakInsideAct && <p className="rounded bg-sun/30 px-2 py-1 text-xs">This break falls inside an act, not at an act boundary. A cliffhanger or a new Act opener usually makes a better end for Part One.</p>}
          {lopsided && <p className="rounded bg-sun/30 px-2 py-1 text-xs">The two parts differ by more than 15 percent in length.</p>}
          {plan.matter.length > 0 && (
            <div className="rounded border border-line p-2 text-xs">
              <p className="font-semibold text-forest">Front, back and part pages ({plan.matter.length})</p>
              <ul className="mt-1 space-y-0.5">
                {plan.matter.map((m, i) => (
                  <li key={m.id ?? `box${i}`}>{m.title || "(untitled)"} · {m.where === "front" ? "front matter" : m.where === "back" ? "back matter" : m.where === "partEnd" ? "end of Part One" : "opening of Part Two"} · {PAGE_APPEARS.find((a) => a.id === m.appears)?.label ?? m.appears} · {m.pages} page{m.pages === 1 ? "" : "s"}</li>
                ))}
              </ul>
            </div>
          )}
          <details>
            <summary className="cursor-pointer text-xs font-semibold text-forest">Sections with words and pages (click a row's button to put the break after it)</summary>
            <div className="mt-1 max-h-72 overflow-y-auto rounded border border-line">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-surface"><tr className="text-left"><th className="p-1">Section</th><th className="p-1 text-right">Words</th><th className="p-1 text-right">Pages</th><th className="p-1 text-right">Running</th><th className="p-1" /></tr></thead>
                <tbody>
                  {rows.map((r, i) => { cum += r.pages; return (
                    <tr key={r.id} className={`${i === k ? "bg-sun/30" : ""} border-t border-line`}>
                      <td className="p-1">{r.title || `Section ${i + 1}`}{r.divider ? " (divider)" : ""}</td>
                      <td className="p-1 text-right">{r.words.toLocaleString()}</td>
                      <td className="p-1 text-right">{r.pages}</td>
                      <td className="p-1 text-right">{cum}</td>
                      <td className="p-1 text-right">{i < rows.length - 1 && <TooltipButton className="btn-alt !px-2 !py-0.5 text-xs" onClick={() => setBreakAt(i)}>Break here</TooltipButton>}</td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
    </section>
  );
}

/** Subtitle and downloads for one part. Downloads are built from the master without changing it. Fiction only for now. */
function PartTools({ book, update, part, onError }: { book: Book; update: (p: Partial<Book>) => void; part: PartKey; onError: (m: string) => void }) {
  const info = partInfo(book, part);
  const parts = ((book.studio as { parts?: Record<string, { subtitle?: string }> } | undefined)?.parts ?? {});
  const slug = `${book.slug}-${part === "p1" ? "part-one" : "part-two"}`;
  const run = async (fn: () => void | Promise<void>) => { onError(""); try { await fn(); } catch (e) { onError(e instanceof Error ? e.message : "The export failed."); } };
  return (
    <div className="mt-2 space-y-1 border-t border-line pt-2 text-xs">
      <label className="block text-muted">Subtitle of {info.volume} (saved with the book)
        <input className="field mt-1" value={info.subtitle} placeholder={part === "p1" ? "Discovery and Revelation" : "Convergence and Leviathan"}
          onChange={(e) => update({ studio: { ...(book.studio ?? {}), parts: { ...parts, [part]: { ...(parts[part] ?? {}), subtitle: e.target.value } } } })} />
      </label>
      {book.mode === "fiction" ? (
        <div className="flex flex-wrap gap-2">
          <TooltipButton className="btn-alt !px-2 !py-1" tip="Builds this part's print interior from the master manuscript: its chapters (numbering continues across the parts), its own title page, front matter, part pages and back matter. Page numbers start at 1. The master and your locks are not changed." onClick={() => void run(() => download(`${slug}-print-interior.html`, new Blob([buildPrintInterior(book, part)], { type: "text/html" })))}>Print Interior (.HTML)</TooltipButton>
          <TooltipButton className="btn-alt !px-2 !py-1" tip="The same part as a Word file." onClick={() => void run(async () => download(`${slug}.docx`, await buildDocx(book, part)))}>Word (.docx)</TooltipButton>
        </div>
      ) : <p className="text-muted">Part exports work for fiction books for now.</p>}
    </div>
  );
}
