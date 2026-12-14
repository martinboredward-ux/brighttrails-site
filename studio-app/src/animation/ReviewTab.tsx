import { composeImagePrompt, composeMotionPrompt, heroSeconds, money, promptSheet, runChecks, runtime, shotCsv, timecode, totalSpent, workflow, worstCase } from "./compose";
import { Chip, fileStem, saveText, useCopy, type TabProps } from "./ui";

interface Props extends TabProps {
  openShot: (id: string) => void;
  onDelete: () => void;
}

export default function ReviewTab({ p, mutate, openShot, onDelete }: Props) {
  const [copied, copy] = useCopy();
  const steps = workflow(p);
  const checks = runChecks(p);
  const spent = totalSpent(p);
  const worst = worstCase(p);
  const rt = runtime(p);
  const b = p.budget;
  const setBudget = (patch: Partial<typeof b>) => mutate((c) => ({ ...c, budget: { ...c.budget, ...patch } }));
  const num = (v: string) => (v === "" ? 0 : Number(v));
  const pct = b.total > 0 ? Math.min(100, (spent / b.total) * 100) : 0;
  const stem = fileStem(p.title);
  const readyHeroes = p.shots.filter((s) => s.kind === "hero" && (s.status === "approved" || s.status === "locked") && !s.videoDone);

  return (
    <div className="space-y-4">
      <div className="card space-y-2">
        <h2 className="text-sm font-extrabold text-forest">Where the film is</h2>
        <ol className="space-y-1">
          {steps.map((s, i) => (
            <li key={s.id} className="flex items-center gap-2 text-sm">
              {s.manual ? (
                <input type="checkbox" aria-label={s.label} checked={s.done} onChange={(e) => mutate((c) => ({ ...c, ticks: { ...c.ticks, [s.id]: e.target.checked } }))} />
              ) : (
                <span aria-hidden className={s.done ? "text-green" : "text-muted"}>{s.done ? "✓" : "○"}</span>
              )}
              <span className={`font-semibold ${s.done ? "text-green" : "text-forest"}`}>{i + 1}. {s.label}</span>
              <span className="text-xs text-muted">{s.detail}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="card space-y-3">
        <h2 className="text-sm font-extrabold text-forest">Budget and limits</h2>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <label className="text-sm"><span className="label">Total budget</span><input type="number" min={0} step="any" className="field" value={b.total} onChange={(e) => setBudget({ total: num(e.target.value) })} /></label>
          <label className="text-sm"><span className="label">Unit</span><input className="field" value={b.unit} maxLength={12} placeholder="USD or credits" onChange={(e) => setBudget({ unit: e.target.value })} /></label>
          <label className="text-sm"><span className="label">Cost per picture try</span><input type="number" min={0} step="any" className="field" value={b.imageCost} onChange={(e) => setBudget({ imageCost: num(e.target.value) })} /></label>
          <label className="text-sm"><span className="label">Cost per video second</span><input type="number" min={0} step="any" className="field" value={b.videoCostPerSec} onChange={(e) => setBudget({ videoCostPerSec: num(e.target.value) })} /></label>
          <label className="text-sm"><span className="label">Picture tries per shot</span><input type="number" min={1} max={20} className="field" value={b.maxImageAttempts} onChange={(e) => setBudget({ maxImageAttempts: Math.min(20, Math.max(1, num(e.target.value))) })} /></label>
          <label className="text-sm"><span className="label">Video tries per hero shot</span><input type="number" min={1} max={20} className="field" value={b.maxVideoAttempts} onChange={(e) => setBudget({ maxVideoAttempts: Math.min(20, Math.max(1, num(e.target.value))) })} /></label>
          <label className="text-sm"><span className="label">Target length (seconds)</span><input type="number" min={5} className="field" value={b.targetSeconds} onChange={(e) => setBudget({ targetSeconds: Math.max(5, num(e.target.value)) })} /></label>
        </div>
        <p className="hint">The prices are only your own estimates, used for counting. Check the current price of whatever you generate with. Set the picture price to 0 if pictures are free inside a subscription.</p>
        <div>
          <div className="mb-1 flex flex-wrap justify-between gap-2 text-sm">
            <span><b>{money(p, spent)}</b> spent of {money(p, b.total)}</span>
            <span className="text-muted">If every shot used every try: {money(p, worst)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded bg-forest/10" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Budget used"><div className={`h-full ${spent > b.total ? "bg-accent" : "bg-green"}`} style={{ width: `${pct}%` }} /></div>
          <p className="mt-2 text-sm text-muted">Length {timecode(rt)} of {timecode(b.targetSeconds)} target · {p.shots.length} shots · {p.shots.filter((s) => s.kind === "hero").length} hero ({timecode(heroSeconds(p))} of video)</p>
        </div>
      </div>

      <div className="card space-y-2">
        <h2 className="text-sm font-extrabold text-forest">Checks <Chip tone={checks.length ? "warn" : "good"}>{checks.length ? `${checks.length} to look at` : "all clear"}</Chip></h2>
        {checks.length === 0 && <p className="text-sm text-muted">Nothing to fix.</p>}
        <ul className="space-y-1">
          {checks.map((c, i) => (
            <li key={i} className="flex items-start gap-2 text-sm">
              <span aria-hidden className={c.level === "error" ? "text-accent" : "text-muted"}>{c.level === "error" ? "✖" : "•"}</span>
              <span className={c.level === "error" ? "font-semibold text-accent" : ""}>{c.text}{c.shotId && <> <button type="button" className="underline" onClick={() => openShot(c.shotId!)}>Open shot</button></>}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="card space-y-3">
        <h2 className="text-sm font-extrabold text-forest">Take it out of Studio</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" disabled={!p.shots.length} onClick={() => saveText(`${stem}-prompt-sheet.md`, promptSheet(p), "text/markdown")}>Download prompt sheet (.md)</button>
          <button type="button" className="btn-alt" disabled={!p.shots.length} onClick={() => saveText(`${stem}-shot-list.csv`, shotCsv(p), "text/csv")}>Download shot list (.csv)</button>
          <button type="button" className="btn-alt" disabled={!p.shots.length} onClick={() => void copy("allpics", p.shots.map((s, i) => `SHOT ${i + 1}${s.title ? ` - ${s.title}` : ""}\n${composeImagePrompt(p, s)}`).join("\n\n---\n\n"))}>{copied === "allpics" ? "Copied ✓" : "Copy all picture prompts"}</button>
          <button type="button" className="btn-alt" disabled={!readyHeroes.length} title="Only hero shots whose still is approved and whose clip is not done yet" onClick={() => void copy("heroes", readyHeroes.map((s) => `SHOT ${p.shots.indexOf(s) + 1}${s.title ? ` - ${s.title}` : ""}\n${composeMotionPrompt(p, s)}`).join("\n\n---\n\n"))}>{copied === "heroes" ? "Copied ✓" : `Copy video prompts ready now (${readyHeroes.length})`}</button>
        </div>
        <p className="hint">The CSV has a start time for every shot, so it doubles as the timeline for your editor. The prompt sheet has each prompt in its own box, in order.</p>
      </div>

      <div className="card space-y-2">
        <h2 className="text-sm font-extrabold text-forest">Film notes</h2>
        <textarea className="field min-h-[6rem]" aria-label="Film notes" value={p.notes} maxLength={4000} placeholder="Second-pass list, ideas, things to fix after the first draft is assembled." onChange={(e) => mutate((c) => ({ ...c, notes: e.target.value }))} />
      </div>

      <div className="text-right">
        <button type="button" className="btn-alt text-sm text-accent" onClick={onDelete}>Delete this film…</button>
      </div>
    </div>
  );
}
