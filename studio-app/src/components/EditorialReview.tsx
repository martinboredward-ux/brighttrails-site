import { useEffect, useMemo, useRef, useState } from "react";
import type { Book } from "../types";
import { TooltipButton } from "./TooltipButton";
import { deleteReview, getReviewRun, listReviews, startReview, type ContextOptions, type ModelKey, type ReviewListItem, type ReviewRun, type ReviewScope } from "../api";
import { acts, isDivider, preflight, resolveScope } from "../../../netlify/lib/review-scope";
import { wordCount } from "../../../netlify/lib/integrity";

type Kind = ReviewScope["kind"];
const statusText: Record<string, string> = { pending: "Waiting", running: "Reviewing…", done: "Done", failed: "Failed" };

/** Tab 6: AI editorial review of one chapter, a range, an act or the whole book. Strictly read-only: it never edits the manuscript or its locks. */
export function EditorialReview({ book }: { book: Book }) {
  const secs = book.sections;
  const actList = useMemo(() => acts(secs), [secs]);
  const withText = secs.map((s, i) => ({ s, i })).filter(({ s }) => wordCount(s.draft ?? "") > 0 && !isDivider(s));
  const [kind, setKind] = useState<Kind>("chapter");
  const [one, setOne] = useState<number>(withText[0]?.i ?? 0);
  const [from, setFrom] = useState<number>(withText[0]?.i ?? 0);
  const [to, setTo] = useState<number>(withText[Math.min(2, withText.length - 1)]?.i ?? 0);
  const [actIdx, setActIdx] = useState<number>(actList[0]?.index ?? 0);
  const [opts, setOpts] = useState<ContextOptions>({ styleBible: true, notes: true, summaries: true });
  const [model, setModel] = useState<ModelKey>("sonnet");
  const [focus, setFocus] = useState("");
  const [sim, setSim] = useState<"" | "empty" | "context" | "timeout">("");
  const [run, setRun] = useState<ReviewRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [past, setPast] = useState<ReviewListItem[]>([]);
  const [copied, setCopied] = useState("");
  const [okFor, setOkFor] = useState("");
  // Text size for this panel (browser zoom on the panel only), remembered between visits. Default is larger than the rest of the Studio.
  const [zoom, setZoom] = useState<number>(() => { try { const z = Number(localStorage.getItem("rvZoom")); return z >= 1 && z <= 2 ? z : 1.35; } catch { return 1.35; } });
  const bump = (d: number) => setZoom((z) => { const n = Math.min(2, Math.max(1, Math.round((z + d) * 100) / 100)); try { localStorage.setItem("rvZoom", String(n)); } catch { /* storage unavailable */ } return n; });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const refreshPast = () => listReviews(book.id).then((r) => alive.current && setPast(r)).catch(() => {});
  useEffect(() => { void refreshPast(); }, [book.id]);

  // The pickers start from the book as it was when the page opened, which can be before it finished loading. Use the first real choice until the author picks one.
  const valid = (i: number) => withText.some((x) => x.i === i);
  const effOne = valid(one) ? one : withText[0]?.i ?? 0;
  const effFrom = valid(from) ? from : withText[0]?.i ?? 0;
  const effTo = valid(to) ? to : withText[Math.min(2, withText.length - 1)]?.i ?? 0;
  const effAct = actList.some((a) => a.index === actIdx) ? actIdx : actList[0]?.index ?? 0;
  const scope: ReviewScope = kind === "chapter" ? { kind, index: effOne } : kind === "range" ? { kind, from: effFrom, to: effTo } : kind === "act" ? { kind, index: effAct } : { kind: "book" };
  const pf = useMemo(() => preflight(book, secs, scope, opts, model), [book, secs, kind, one, from, to, actIdx, opts, model]);
  const big = pf.estTokens >= 40000; // about a third of a long novel or more
  const bigKey = `${pf.label}|${pf.estTokens}|${model}`;
  const shown = resolveScope(secs, scope);

  const poll = async (id: string) => {
    const until = Date.now() + 16 * 60 * 1000;
    let misses = 0;
    while (alive.current && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const r = await getReviewRun(book.id, id);
        misses = 0;
        if (r) { setRun(r); if (r.status !== "running") return; }
      } catch { if (++misses > 8) throw new Error("Lost contact with the server while the review was running. Open it again from Past reviews."); }
    }
  };
  const go = async (retry?: string) => {
    setBusy(true); setErr("");
    try {
      const id = retry ?? crypto.randomUUID();
      if (!retry) setRun(null);
      await startReview(retry ? { bookId: book.id, retry, simulate: sim || undefined } : { bookId: book.id, runId: id, scope, options: opts, focus, model, simulate: sim || undefined });
      await poll(id);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); void refreshPast(); }
  };
  const open = async (id: string) => { setErr(""); try { setRun(await getReviewRun(book.id, id)); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } };
  const put = (what: string, text: string) => {
    const done = () => { setCopied(what); setTimeout(() => setCopied((c) => (c === what ? "" : c)), 2000); };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => setErr("Could not copy. Select the text and copy it by hand."));
    else setErr("Copying is not available in this browser. Select the text and copy it by hand.");
  };
  /** Section positions in a batch, shown as the chapter titles the author knows. */
  const chapterNames = (nums: number[]) => nums.map((n) => book.sections[n - 1]?.title || `Section ${n}`).join("; ");
  const diagText = (b: ReviewRun["batches"][number]) => {
    const d = b.diag;
    return d ? `Provider ${d.provider} · model ${d.model} · request ≈ ${d.requestWords.toLocaleString()} words (≈ ${d.requestTokensEstimated.toLocaleString()} tokens) · response ${d.responseChars.toLocaleString()} characters${d.outputTokens ? ` (${d.outputTokens.toLocaleString()} output tokens${d.blocks ? `; ${d.blocks}` : ""})` : ""} · HTTP ${d.httpStatus ?? "n/a"} · stop ${d.stopReason ?? "n/a"}${d.ms ? ` · ${(d.ms / 1000).toFixed(1)} s` : ""}${d.attempts && d.attempts > 1 ? ` · tried ${d.attempts} times, waited ${d.waitedSeconds ?? 0} s` : ""}${d.failure ? ` · failure: ${d.failure} (${d.reason})` : ""}` : "";
  };
  const reportText = (withDiag: boolean) => !run ? "" : [
    `Editorial review: ${run.label}`, `Model: ${run.model}`, `Status: ${run.status}`,
    ...run.batches.map((b) => `\n--- Batch ${b.n} of ${run.batches.length} (${chapterNames(b.chapters)}; ${b.status}) ---\n${b.text || b.diag?.reason || ""}${withDiag && b.diag ? `\n\n[Diagnostics] ${diagText(b)}` : ""}`),
  ].join("\n");
  const CopyBtn = ({ id, text, label }: { id: string; text: string; label: string }) => (
    <button type="button" className="rounded border border-line px-2 py-0.5 text-xs hover:bg-black/10" onClick={() => put(id, text)}>{copied === id ? "Copied ✓" : label}</button>
  );

  const failed = run?.batches.filter((b) => b.status === "failed").length ?? 0;
  const unreached = run?.batches.filter((b) => b.status === "pending").length ?? 0;
  const label = (i: number) => `${i + 1}. ${secs[i].title}`;

  return (
    <section className="card space-y-3" style={{ zoom }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-forest">Editorial review (AI, read-only)</h2>
        <span className="inline-flex items-center gap-1 text-sm" aria-label="Text size for this panel">
          Text size
          <button type="button" className="rounded border border-line px-2 font-bold" aria-label="Smaller text" disabled={zoom <= 1} onClick={() => bump(-0.15)}>A−</button>
          <button type="button" className="rounded border border-line px-2 font-bold" aria-label="Larger text" disabled={zoom >= 2} onClick={() => bump(0.15)}>A+</button>
        </span>
      </div>
      <p className="hint">Reviews only the chapters you pick and sends them in full, never shortened. It cannot change your manuscript or your chapter locks: results are stored here, apart from the drafts. A long selection is split into batches, and a failed batch can be retried without repeating the ones that finished.</p>

      <div className="flex flex-wrap gap-3 text-sm">
        {(["chapter", "range", "act", "book"] as Kind[]).map((k) => (
          <label key={k} className={k === "act" && !actList.length ? "opacity-50" : ""}>
            <input type="radio" name="rv-scope" checked={kind === k} disabled={k === "act" && !actList.length} onChange={() => setKind(k)} /> {{ chapter: "One chapter", range: "Chapter range", act: "One act", book: "Whole book" }[k]}
          </label>
        ))}
      </div>
      {kind === "chapter" && (
        <select className="input" value={effOne} onChange={(e) => setOne(Number(e.target.value))}>{withText.map(({ i }) => <option key={i} value={i}>{label(i)}</option>)}</select>
      )}
      {kind === "range" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          From <select className="input" value={effFrom} onChange={(e) => setFrom(Number(e.target.value))}>{withText.map(({ i }) => <option key={i} value={i}>{label(i)}</option>)}</select>
          to <select className="input" value={effTo} onChange={(e) => setTo(Number(e.target.value))}>{withText.map(({ i }) => <option key={i} value={i}>{label(i)}</option>)}</select>
        </div>
      )}
      {kind === "act" && (
        <select className="input" value={effAct} onChange={(e) => setActIdx(Number(e.target.value))}>{actList.map((a) => <option key={a.index} value={a.index}>{a.title}</option>)}</select>
      )}

      <div className="text-sm space-y-1">
        <div className="font-semibold">Send with every request</div>
        <label className="mr-3"><input type="checkbox" checked={opts.styleBible} onChange={(e) => setOpts({ ...opts, styleBible: e.target.checked })} /> Style Bible</label>
        <label className="mr-3"><input type="checkbox" checked={opts.notes} onChange={(e) => setOpts({ ...opts, notes: e.target.checked })} /> Notes</label>
        <label><input type="checkbox" checked={opts.summaries} onChange={(e) => setOpts({ ...opts, summaries: e.target.checked })} /> Chapter summaries</label>
        <div className="text-xs text-muted">Included in full. If everything does not fit, you are told before anything is sent; nothing is cut.</div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label>Model <select className="input" value={model} onChange={(e) => setModel(e.target.value as ModelKey)}><option value="sonnet">Claude Sonnet 5.5 (recommended)</option><option value="haiku">Claude Haiku 5.5 (faster, lighter)</option></select></label>
      </div>
      <textarea className="input w-full" rows={2} placeholder="Optional: anything specific you want checked (for example: the timeline of the 1738 and 1742 dates)." value={focus} onChange={(e) => setFocus(e.target.value)} />

      <div className="rounded border border-line p-2 text-sm space-y-1" aria-label="Request summary">
        <div className="font-semibold">Before you send</div>
        <div>Scope: <b>{pf.label || "(nothing selected)"}</b> · {pf.chapters.length} chapter{pf.chapters.length === 1 ? "" : "s"} · {pf.manuscriptWords.toLocaleString()} manuscript words</div>
        <div>Context: {pf.contextWords.toLocaleString()} words per request · Total request ≈ {pf.totalWords.toLocaleString()} words ≈ {pf.estTokens.toLocaleString()} tokens (estimate)</div>
        <div>Model: {pf.modelLabel} · window about {pf.contextTokens.toLocaleString()} tokens · {pf.batches.length} request{pf.batches.length === 1 ? "" : "s"}{pf.batches.length > 1 ? " (split into batches, no chapter cut)" : ""}</div>
        {pf.chapters.some((c) => c.locked) && <div className="text-xs text-muted">Locked chapters in this selection ({pf.chapters.filter((c) => c.locked).length}) are only read, never changed.</div>}
        {shown.skipped.length > 0 && <div className="text-xs text-muted">Left out: {shown.skipped.map((s) => `${s.title} (${s.why})`).join("; ")}</div>}
        {pf.problems.map((p, i) => <div key={i} className="text-accent">{p}</div>)}
      </div>

      {big && (
        <div className="rounded border-2 border-sun bg-sun/20 p-2 text-sm" role="alert">
          <div className="font-bold">This is a big run and it costs money</div>
          <p>It sends about {pf.estTokens.toLocaleString()} tokens in {pf.batches.length} request{pf.batches.length === 1 ? "" : "s"} and uses AI credits from your Netlify account. A whole-book review of a long novel has used a large part of a month's credits. Review one chapter or one act after you edit it, and only run a bigger scope when you really need it.</p>
          <label className="mt-1 flex items-center gap-2 font-semibold"><input type="checkbox" checked={okFor === bigKey} onChange={(e) => setOkFor(e.target.checked ? bigKey : "")} /> I know this uses credits and I want to run it</label>
        </div>
      )}

      <details className="text-xs">
        <summary className="cursor-pointer text-muted">Test failure handling (uses no AI)</summary>
        <label className="block mt-1">Make the first batch fail as: <select className="input" value={sim} onChange={(e) => setSim(e.target.value as typeof sim)}><option value="">Normal review</option><option value="empty">Empty AI response</option><option value="context">Context-limit error</option><option value="timeout">API timeout</option></select></label>
      </details>

      <div className="flex flex-wrap gap-2">
        <TooltipButton className="btn" disabled={busy || pf.problems.length > 0 || !pf.chapters.length || (big && okFor !== bigKey)} onClick={() => go()}>{busy ? "Reviewing…" : "Run review"}</TooltipButton>
        {run && (failed > 0 || unreached > 0) && !busy && <TooltipButton className="btn" onClick={() => go(run.id)}>Retry {failed + unreached} unfinished batch{failed + unreached === 1 ? "" : "es"}</TooltipButton>}
      </div>
      {err && <p className="text-sm text-accent">{err}</p>}

      {run && (
        <div className="space-y-2 text-sm">
          <div className="font-semibold">
            {run.label} · {run.status === "running" ? "Processing…" : run.status === "done" ? "Complete" : run.status === "partial" ? "Partly complete" : "Failed"}
            <span className="ml-2 inline-flex flex-wrap gap-1"><CopyBtn id="report" text={reportText(false)} label="Copy report" /><CopyBtn id="report+diag" text={reportText(true)} label="Copy report + diagnostics" /></span>
          </div>
          {run.error && <p className="text-accent">{run.error}</p>}
          {run.unchanged === true && <p className="text-green text-xs">Verified: the reviewed chapters, their locks, the Notes and the Style Bible are exactly as they were. This review changed nothing.</p>}
          {run.unchanged === false && <p className="text-accent text-xs">The chapters, Notes or Style Bible changed while the review was running (probably you, editing). The review itself writes nothing.</p>}
          <ul className="space-y-2">
            {run.batches.map((b) => (
              <li key={b.n} className="rounded border border-line p-2">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  <span>Batch {b.n} of {run.batches.length} · {chapterNames(b.chapters)} · {statusText[b.status]}</span>
                  {b.text && <CopyBtn id={`text${b.n}`} text={b.text} label="Copy this review" />}
                  {b.diag && <CopyBtn id={`diag${b.n}`} text={diagText(b)} label="Copy diagnostics" />}
                </div>
                {b.status === "failed" && <div className="text-accent">{b.diag?.reason ?? "This batch failed."}</div>}
                {b.incomplete && !/^none\.?$/i.test(b.incomplete) && <div className="text-accent text-xs">AI reports incomplete content: {b.incomplete}</div>}
                {b.text && <details key={`t${b.n}-${b.status}`} open={b.status === "done"}><summary className="cursor-pointer text-xs text-muted">Review text</summary><div className="whitespace-pre-wrap mt-1">{b.text}</div></details>}
                {b.diag && (
                  <details className="text-xs text-muted"><summary className="cursor-pointer">Diagnostics</summary>
                    <div>{diagText(b)}</div>
                  </details>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-1"><CopyBtn id="report-bottom" text={reportText(false)} label="Copy report" /><CopyBtn id="report+diag-bottom" text={reportText(true)} label="Copy report + diagnostics" /></div>
        </div>
      )}

      {past.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted">Past reviews ({past.length})</summary>
          <ul className="mt-1 space-y-1">
            {past.map((p) => (
              <li key={p.id}>
                <button type="button" className="text-accent underline" onClick={() => open(p.id)}>{p.label}</button> · {p.status} · {p.done}/{p.batches} batches · {new Date(p.createdAt).toLocaleString()}
                <button type="button" className="ml-2 text-muted underline" onClick={async () => { await deleteReview(book.id, p.id); if (run?.id === p.id) setRun(null); void refreshPast(); }}>Delete</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
