import { useState } from "react";
import { applyPack, describePack, parsePack, type Pack } from "./importPack";
import type { TabProps } from "./ui";

const MAX_BYTES = 1_000_000;

/** Load a setup sheet or a script from a file. Shows what it found first; nothing changes until you press Apply, and nothing you wrote is replaced. */
export default function ImportCard({ p, mutate }: TabProps) {
  const [name, setName] = useState("");
  const [pack, setPack] = useState<Pack | null>(null);
  const [msg, setMsg] = useState("");

  const onFile = async (f: File | undefined) => {
    setMsg(""); setPack(null); setName("");
    if (!f) return;
    if (f.size > MAX_BYTES) { setMsg("That file is over 1 MB. A setup sheet or script should be much smaller."); return; }
    try {
      const k = parsePack(await f.text());
      setName(f.name);
      if (!describePack(k).length) setMsg("I could not find anything to import. A setup sheet uses headings such as ## Style, ## Always avoid, ## Cast and ## Places. A script uses SCENE 1 or INT./EXT. lines.");
      else setPack(k);
    } catch { setMsg("That file could not be read as text."); }
  };

  const apply = () => {
    if (!pack) return;
    const out = applyPack(p, pack);
    mutate(() => out.project);
    setMsg(out.report.lines.join(" "));
    setPack(null);
  };

  return (
    <details className="card text-sm">
      <summary className="cursor-pointer font-bold text-forest">Import a setup sheet or script from a file</summary>
      <div className="mt-3 space-y-2">
        <p className="hint">A .md or .txt file. A setup sheet fills the title, style, always-avoid list, cast and places. A plain script is added to the script box. It never replaces what you already wrote.</p>
        <input type="file" accept=".md,.markdown,.txt,text/plain,text/markdown" aria-label="Import file" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        {pack && (
          <div className="space-y-2 rounded-lg border border-line p-3">
            <p className="font-semibold text-forest">Found in {name}:</p>
            <ul className="list-disc space-y-0.5 pl-5">{describePack(pack).map((l) => <li key={l}>{l}</li>)}</ul>
            <div className="flex gap-2">
              <button type="button" className="btn" onClick={apply}>Apply to this film</button>
              <button type="button" className="btn-alt" onClick={() => setPack(null)}>Cancel</button>
            </div>
          </div>
        )}
        {msg && <p role="status" className="rounded-lg bg-forest/10 p-2">{msg}</p>}
      </div>
    </details>
  );
}
