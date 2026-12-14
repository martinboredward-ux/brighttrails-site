import { useRef, useState } from "react";
import { applyBreakdown, LIMITS, splitByHeadings, type BreakdownResult } from "./model";
import { AuthError } from "../api";
import { runBreakdown } from "./api";
import type { TabProps } from "./ui";
import ImportCard from "./ImportCard";

interface Props extends TabProps {
  /** Saves the project now and says whether the server has it. The AI reads the saved script. */
  flush: () => Promise<boolean>;
  fail: (e: unknown) => void;
  goNext: () => void;
}

export default function ScriptTab({ p, mutate, flush, fail, goNext }: Props) {
  const [maxShots, setMaxShots] = useState(12);
  const [busy, setBusy] = useState(false);
  const [secs, setSecs] = useState(0);
  const [msg, setMsg] = useState("");
  const pRef = useRef(p);
  pRef.current = p;

  const add = (r: BreakdownResult, how: string) => {
    const out = applyBreakdown(pRef.current, r);
    mutate(() => out.project);
    setMsg(`${how}: added ${out.addedShots} shots, ${out.addedCharacters} characters and ${out.addedLocations} places. Existing shots, cast and style were left alone.`);
  };

  const freeSplit = () => {
    setMsg("");
    try {
      const r = splitByHeadings(p.script);
      if (p.shots.length && !confirm(`This adds ${r.shots.length} more shots after your ${p.shots.length} existing ones. Continue?`)) return;
      add(r, "Free split");
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
  };

  const aiSplit = async () => {
    setMsg("");
    if (p.script.trim().length < 40) { setMsg("Paste the script first."); return; }
    setBusy(true); setSecs(0);
    try {
      if (!(await flush())) throw new Error("The script could not be saved first, so the AI has nothing to read. Check the red save warning and try again.");
      const r = await runBreakdown(p.id, maxShots, setSecs);
      add(r, "AI breakdown");
    } catch (e) {
      if (e instanceof AuthError) fail(e); // signed out: the page handles it
      else setMsg(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <ImportCard p={p} mutate={mutate} />
      <details className="card text-sm" open={p.shots.length === 0}>
        <summary className="cursor-pointer font-bold text-forest">How a first draft works here</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
          <li><b className="text-forest">Script:</b> paste it below. Split it into shots, free by scene headings or with the AI.</li>
          <li><b className="text-forest">Style and cast:</b> write the look once and describe each character once. Every prompt reuses them, so faces and style stay steady.</li>
          <li><b className="text-forest">Shots:</b> copy each picture prompt into ChatGPT, log the attempt, approve the best. Each shot has an attempt cap so a perfectionist cannot loop forever.</li>
          <li><b className="text-forest">Animatic:</b> put the approved stills on a timeline with scratch audio. Fix pacing here, where changes are free.</li>
          <li><b className="text-forest">Hero clips:</b> only now animate the few shots that need real movement. The rest get a slow pan or zoom in the editor.</li>
          <li><b className="text-forest">Audio and assembly:</b> voice, music, export at draft quality.</li>
        </ol>
      </details>

      <div className="card space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="label" htmlFor="an-title">Film title</label>
            <input id="an-title" className="field" value={p.title} maxLength={120} onChange={(e) => mutate((c) => ({ ...c, title: e.target.value }))} />
          </div>
          <div>
            <label className="label" htmlFor="an-logline">One-line summary</label>
            <input id="an-logline" className="field" value={p.logline} maxLength={400} placeholder="Who wants what, and what stands in the way" onChange={(e) => mutate((c) => ({ ...c, logline: e.target.value }))} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="an-script">Script</label>
          <textarea id="an-script" className="field min-h-[22rem] font-mono" value={p.script} maxLength={LIMITS.script} placeholder={"Paste the script here.\n\nINT. LIGHTHOUSE - NIGHT\n\nRain hammers the glass. MARA winds the old lamp..."} onChange={(e) => mutate((c) => ({ ...c, script: e.target.value }))} />
          <p className="hint mt-1">{p.script.length.toLocaleString()} of {LIMITS.script.toLocaleString()} characters. A long script: do one sequence first, then come back and add the next.</p>
        </div>
      </div>

      <div className="card space-y-3">
        <h2 className="text-sm font-extrabold text-forest">Break the script into shots</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-line p-3">
            <div className="text-sm font-bold text-forest">Free split by scene headings</div>
            <p className="hint">One placeholder shot per INT./EXT. heading, and a cast list from the character names. No AI, no cost. You fill in the shots yourself.</p>
            <button type="button" className="btn-alt" onClick={freeSplit} disabled={busy || !p.script.trim()}>Split by headings</button>
          </div>
          <div className="space-y-2 rounded-lg border border-line p-3">
            <div className="text-sm font-bold text-forest">AI breakdown (Claude)</div>
            <p className="hint">Writes the shots, camera, timing, cast looks and a style paragraph. Continues after any shots you already have. Start with a small number to test the look.</p>
            <label className="flex items-center gap-2 text-sm">Shots this time
              <input type="number" className="field !w-20" min={1} max={40} value={maxShots} onChange={(e) => setMaxShots(Math.min(40, Math.max(1, Number(e.target.value) || 1)))} />
            </label>
            <button type="button" className="btn" onClick={() => void aiSplit()} disabled={busy || !p.script.trim()}>{busy ? `Working… ${secs}s` : "Break into shots"}</button>
          </div>
        </div>
        {msg && <p role="status" className="rounded-lg bg-forest/10 p-2 text-sm text-forest">{msg}</p>}
        {p.shots.length > 0 && <button type="button" className="btn-alt" onClick={goNext}>Next: style and cast →</button>}
      </div>
    </div>
  );
}
