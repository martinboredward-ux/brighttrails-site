import { useEffect, useMemo, useState } from "react";
import { LIMITS, newShot, SHOT_STATUSES, type Shot, type ShotStatus } from "./model";
import { OPENART_DRAFT_INSTRUCTION, composeImagePrompt, composeMotionPrompt, imageCap, money, scenePrompts, shotCost, videoCap } from "./compose";
import { Chip, useCopy, type TabProps } from "./ui";
import { sheetsForShot } from "./assets";
import type { AssetFile } from "./AnimationStudio";

const STATUS_LABEL: Record<ShotStatus, string> = { todo: "To do", drafting: "In progress", approved: "Approved", locked: "Locked" };
const statusTone = (s: ShotStatus) => (s === "approved" ? "good" : s === "locked" ? "lock" : s === "drafting" ? "warn" : "plain") as "good" | "lock" | "warn" | "plain";

interface Props extends TabProps {
  /** A shot to open and scroll to (from the Review tab's checks). */
  focus: string;
  onFocused: () => void;
  /** Files from the Assets tab folder (may be empty). */
  files: AssetFile[];
}

export default function ShotsTab({ p, mutate, focus, onFocused, files }: Props) {
  const [open, setOpen] = useState("");
  const [status, setStatus] = useState<"all" | ShotStatus>("all");
  const [heroOnly, setHeroOnly] = useState(false);
  const [scene, setScene] = useState("");
  const [copied, copy] = useCopy();

  useEffect(() => {
    if (!focus) return;
    setStatus("all"); setHeroOnly(false); setScene(""); setOpen(focus);
    const t = setTimeout(() => { document.getElementById(`shot-${focus}`)?.scrollIntoView({ block: "center", behavior: "smooth" }); onFocused(); }, 60);
    return () => clearTimeout(t);
  }, [focus, onFocused]);

  const scenes = useMemo(() => [...new Set(p.shots.map((s) => s.scene))], [p.shots]);
  const counts = useMemo(() => Object.fromEntries(SHOT_STATUSES.map((st) => [st, p.shots.filter((s) => s.status === st).length])) as Record<ShotStatus, number>, [p.shots]);

  const setShot = (id: string, patch: Partial<Shot>) => mutate((c) => ({ ...c, shots: c.shots.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const addShot = () => {
    const last = p.shots[p.shots.length - 1];
    const s = newShot({ scene: scene || last?.scene || "", locationId: last?.locationId ?? "" });
    mutate((c) => ({ ...c, shots: [...c.shots, s] }));
    setOpen(s.id);
  };
  const move = (id: string, dir: -1 | 1) => mutate((c) => {
    const i = c.shots.findIndex((s) => s.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= c.shots.length) return c;
    const shots = [...c.shots]; [shots[i], shots[j]] = [shots[j], shots[i]];
    return { ...c, shots };
  });
  const remove = (s: Shot, n: number) => {
    if (!confirm(`Delete shot ${n}${s.title ? ` (${s.title})` : ""}? This cannot be undone.`)) return;
    mutate((c) => ({ ...c, shots: c.shots.filter((x) => x.id !== s.id) }));
  };

  const rows = p.shots.map((s, i) => ({ s, n: i + 1 })).filter(({ s }) => (status === "all" || s.status === status) && (!heroOnly || s.kind === "hero") && (!scene || s.scene === scene));
  const filtered = status !== "all" || heroOnly || !!scene;

  if (!p.shots.length) {
    return (
      <div className="card space-y-3 text-sm">
        <p>No shots yet. Break the script into shots on the Script tab, or add them by hand.</p>
        <button type="button" className="btn" onClick={addShot}>+ Add the first shot</button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <details className="card !p-3">
        <summary className="cursor-pointer text-sm font-extrabold text-forest">Using OpenArt for drafts (keep it small and cheap)</summary>
        <div className="mt-3 space-y-2 text-sm">
          <ol className="list-decimal space-y-1 pl-5">
            <li>Connect OpenArt once: in Claude go to Settings, Connectors, Add custom connector, name it OpenArt and paste <code className="rounded bg-forest/10 px-1">https://mcp.openart.ai/mcp</code>. Sign in with your own OpenArt account. (ChatGPT works too, through its developer mode.)</li>
            <li>Start a chat and paste the instruction below once. It asks for the lowest resolution, one image per request and no automatic retries.</li>
            <li>Then paste each shot's picture prompt from this tab. Count every attempt here so the caps still work.</li>
            <li>Re-do an approved hero shot at full quality only by writing FINAL in that request.</li>
          </ol>
          <p className="rounded-lg border border-line bg-forest/5 p-2">{OPENART_DRAFT_INSTRUCTION}</p>
          <button type="button" className="btn-alt text-xs" onClick={() => void copy("openart", OPENART_DRAFT_INSTRUCTION)}>{copied === "openart" ? "Copied ✓" : "Copy draft-quality instruction"}</button>
          <p className="hint">Studio cannot set the resolution itself. The instruction asks OpenArt to, so check the first result and the credits used, and use OpenArt's own size setting if it ignores the request.</p>
        </div>
      </details>
      <div className="card flex flex-wrap items-center gap-2 !p-3">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by status">
          <button type="button" className={`rounded-lg px-3 py-1 text-sm font-semibold ${status === "all" ? "bg-sun text-onsun" : "hover:bg-forest/10"}`} onClick={() => setStatus("all")}>All {p.shots.length}</button>
          {SHOT_STATUSES.map((st) => (
            <button key={st} type="button" className={`rounded-lg px-3 py-1 text-sm font-semibold ${status === st ? "bg-sun text-onsun" : "hover:bg-forest/10"}`} onClick={() => setStatus(st)}>{STATUS_LABEL[st]} {counts[st]}</button>
          ))}
        </div>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={heroOnly} onChange={(e) => setHeroOnly(e.target.checked)} /> Hero only</label>
        <select className="field !w-auto" aria-label="Scene" value={scene} onChange={(e) => setScene(e.target.value)}>
          <option value="">All scenes</option>
          {scenes.map((x) => <option key={x} value={x}>{x || "(no scene name)"}</option>)}
        </select>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="btn-alt text-xs" title="Copies every picture prompt in this scene (or the whole film), numbered, separated by lines" onClick={() => void copy("all", scenePrompts(p, scene || undefined))}>{copied === "all" ? "Copied ✓" : scene ? "Copy this scene's prompts" : "Copy all picture prompts"}</button>
          <button type="button" className="btn" disabled={p.shots.length >= LIMITS.shots} onClick={addShot}>+ Add shot</button>
        </div>
      </div>

      {rows.length === 0 && <p className="card text-sm text-muted">No shots match this filter.</p>}
      {rows.map(({ s, n }, k) => (
        <div key={s.id}>
          {(k === 0 || rows[k - 1].s.scene !== s.scene) && <h3 className="mb-1 mt-3 text-xs font-extrabold uppercase tracking-wide text-muted">{s.scene || "(no scene name)"}</h3>}
          <ShotCard p={p} s={s} n={n} open={open === s.id} onToggle={() => setOpen(open === s.id ? "" : s.id)} set={(patch) => setShot(s.id, patch)} move={(d) => move(s.id, d)} remove={() => remove(s, n)} copied={copied} copy={copy} scenes={scenes} canMove={!filtered} files={files} />
        </div>
      ))}
    </div>
  );
}

function ShotCard({ p, s, n, open, onToggle, set, move, remove, copied, copy, scenes, canMove, files }: {
  p: Props["p"]; s: Shot; n: number; open: boolean; onToggle: () => void; set: (patch: Partial<Shot>) => void; move: (d: -1 | 1) => void; remove: () => void;
  copied: string; copy: (key: string, text: string) => Promise<void>; scenes: string[]; canMove: boolean; files: AssetFile[];
}) {
  const locked = s.status === "locked";
  const imgCap = imageCap(p, s), vidCap = videoCap(p, s);
  const auto = composeImagePrompt(p, { ...s, imagePrompt: "" });
  const picture = composeImagePrompt(p, s);
  const sheets = sheetsForShot(s, p, files);
  const motion = composeMotionPrompt(p, s);
  const handEdited = !!s.imagePrompt.trim();
  const logImage = () => set({ imageAttempts: s.imageAttempts + 1, status: s.status === "todo" ? "drafting" : s.status });
  const unlock = () => { if (confirm("Unlock this shot? Locked shots are the ones you decided were finished.")) set({ status: "approved" }); };

  return (
    <div id={`shot-${s.id}`} className={`rounded-xl border bg-surface ${open ? "border-sun" : "border-line"} ${locked ? "opacity-90" : ""}`}>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={onToggle} aria-expanded={open}>
          <span className="w-8 shrink-0 text-xs font-bold text-muted">#{n}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-forest">{s.title || s.action.slice(0, 70) || "(empty shot)"}</span>
        </button>
        {s.kind === "hero" ? <Chip tone="hero">HERO</Chip> : null}
        <span className="text-xs text-muted">{s.seconds}s</span>
        <span className={`text-xs ${s.imageAttempts >= imgCap && s.status !== "approved" && !locked ? "font-bold text-accent" : "text-muted"}`} title="Picture attempts used / allowed">pic {s.imageAttempts}/{imgCap}</span>
        <Chip tone={statusTone(s.status)}>{STATUS_LABEL[s.status]}</Chip>
        <button type="button" className="btn-alt !px-2 !py-1 text-xs" onClick={() => void copy(`p-${s.id}`, picture)}>{copied === `p-${s.id}` ? "Copied ✓" : "Copy prompt"}</button>
      </div>

      {open && (
        <div className="space-y-3 border-t border-line p-3">
          {locked && <p className="rounded-lg bg-forest/10 p-2 text-sm">This shot is locked as finished. <button type="button" className="underline" onClick={unlock}>Unlock</button> to change it.</p>}
          <div className="grid gap-3 md:grid-cols-2">
            <fieldset disabled={locked} className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-2">
                <div><label className="label">Title</label><input className="field" value={s.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} /></div>
                <div><label className="label">Scene</label><input className="field" list="an-scenes" value={s.scene} maxLength={120} onChange={(e) => set({ scene: e.target.value })} /><datalist id="an-scenes">{scenes.map((x) => <option key={x} value={x} />)}</datalist></div>
              </div>
              <div><label className="label">What the picture shows</label><textarea className="field min-h-[6rem]" value={s.action} maxLength={1500} onChange={(e) => set({ action: e.target.value })} placeholder="Who, where, doing what, expression, light." /></div>
              <div className="grid gap-2 sm:grid-cols-[1fr_6rem_11rem]">
                <div><label className="label">Camera</label><input className="field" value={s.camera} maxLength={300} onChange={(e) => set({ camera: e.target.value })} placeholder="wide, low angle" /></div>
                <div><label className="label">Seconds</label><input type="number" min={1} max={60} className="field" value={s.seconds} onChange={(e) => set({ seconds: Math.min(60, Math.max(1, Number(e.target.value) || 1)) })} /></div>
                <div><label className="label">Type</label>
                  <select className="field" value={s.kind} onChange={(e) => set({ kind: e.target.value === "hero" ? "hero" : "filler" })}>
                    <option value="filler">Filler (still + pan)</option><option value="hero">Hero (video clip)</option>
                  </select>
                </div>
              </div>
              <div>
                <span className="label">Characters in the shot</span>
                <div className="flex flex-wrap gap-1">
                  {p.characters.length === 0 && <span className="hint">Add characters on the Style and cast tab.</span>}
                  {p.characters.map((c) => {
                    const on = s.characterIds.includes(c.id);
                    return <button key={c.id} type="button" aria-pressed={on} className={`rounded-full border px-3 py-1 text-xs font-semibold ${on ? "border-sun bg-sun text-onsun" : "border-line hover:bg-forest/10"}`} onClick={() => set({ characterIds: on ? s.characterIds.filter((x) => x !== c.id) : [...s.characterIds, c.id] })}>{c.name}</button>;
                  })}
                </div>
              </div>
              {p.props.length > 0 && (
                <div>
                  <span className="label">Props in the shot</span>
                  <div className="flex flex-wrap gap-1">
                    {p.props.map((c) => {
                      const on = (s.propIds ?? []).includes(c.id);
                      return <button key={c.id} type="button" aria-pressed={on} className={`rounded-full border px-3 py-1 text-xs font-semibold ${on ? "border-sun bg-sun text-onsun" : "border-line hover:bg-forest/10"}`} onClick={() => set({ propIds: on ? (s.propIds ?? []).filter((x) => x !== c.id) : [...(s.propIds ?? []), c.id] })}>{c.name}</button>;
                    })}
                  </div>
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <div><label className="label">Place</label>
                  <select className="field" value={s.locationId} onChange={(e) => set({ locationId: e.target.value })}>
                    <option value="">(none)</option>{p.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
                <div><label className="label">Spoken line (for the audio step)</label><input className="field" value={s.dialogue} maxLength={1000} onChange={(e) => set({ dialogue: e.target.value })} /></div>
              </div>
            </fieldset>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="label !mb-0">Picture prompt {handEdited ? <Chip tone="warn">edited by hand</Chip> : <Chip>built automatically</Chip>}</label>
                {handEdited && !locked && <button type="button" className="text-xs underline" onClick={() => set({ imagePrompt: "" })}>Reset to automatic</button>}
              </div>
              <textarea className="field min-h-[13rem] text-xs" aria-label="Picture prompt" disabled={locked} value={handEdited ? s.imagePrompt : auto} maxLength={3000} onChange={(e) => set({ imagePrompt: e.target.value })} />
              {sheets.length > 0 && (
                <p className="rounded-lg border border-line bg-forest/5 p-2 text-xs"><b>Attach these sheets from your folder:</b> {sheets.map((x) => `${x.name} (${x.why})`).join(", ")}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn" onClick={() => void copy(`pp-${s.id}`, picture)}>{copied === `pp-${s.id}` ? "Copied ✓" : "Copy picture prompt"}</button>
                <Attempts label="Picture tries" used={s.imageAttempts} cap={imgCap} locked={locked} onLog={logImage} onUndo={() => set({ imageAttempts: Math.max(0, s.imageAttempts - 1) })} onAllow={() => set({ extraImageAttempts: s.extraImageAttempts + 1 })} />
              </div>
              {s.imageAttempts >= imgCap && s.status !== "approved" && !locked && <p className="text-xs text-accent">Cap reached. Approve the best picture so far, or change the prompt. Allowing one more is a deliberate choice.</p>}

              {s.kind === "hero" && (
                <div className="space-y-2 rounded-lg border border-line p-2">
                  <label className="label">Video prompt (start from the approved still)</label>
                  <textarea className="field min-h-[7rem] text-xs" aria-label="Video prompt" disabled={locked} value={s.motionPrompt.trim() ? s.motionPrompt : motion} maxLength={2000} onChange={(e) => set({ motionPrompt: e.target.value })} />
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className="btn-alt" onClick={() => void copy(`mp-${s.id}`, motion)}>{copied === `mp-${s.id}` ? "Copied ✓" : "Copy video prompt"}</button>
                    <Attempts label="Video tries" used={s.videoAttempts} cap={vidCap} locked={locked} onLog={() => set({ videoAttempts: s.videoAttempts + 1 })} onUndo={() => set({ videoAttempts: Math.max(0, s.videoAttempts - 1) })} onAllow={() => set({ extraVideoAttempts: s.extraVideoAttempts + 1 })} />
                    <label className="flex items-center gap-1 text-sm"><input type="checkbox" disabled={locked} checked={s.videoDone} onChange={(e) => set({ videoDone: e.target.checked })} /> Clip approved</label>
                  </div>
                  {s.status !== "approved" && s.status !== "locked" && <p className="text-xs text-muted">Approve the still before paying for video.</p>}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <span className="text-xs font-bold uppercase tracking-wide text-muted">Still</span>
            {!locked && s.status !== "approved" && <button type="button" className="btn" onClick={() => set({ status: "approved" })}>Approve this still</button>}
            {!locked && s.status === "approved" && <><button type="button" className="btn-alt" onClick={() => set({ status: "locked" })}>Lock as finished</button><button type="button" className="btn-alt" onClick={() => set({ status: "drafting" })}>Reopen</button></>}
            <input className="field !w-auto min-w-[10rem] flex-1" aria-label="Notes" placeholder="Notes (what to fix in the second pass)" value={s.notes} maxLength={1000} disabled={locked} onChange={(e) => set({ notes: e.target.value })} />
            <span className="text-xs text-muted">Spent: {money(p, shotCost(p, s))}</span>
            {canMove && <><button type="button" className="btn-alt !px-2" aria-label="Move earlier" onClick={() => move(-1)}>↑</button><button type="button" className="btn-alt !px-2" aria-label="Move later" onClick={() => move(1)}>↓</button></>}
            <button type="button" className="btn-alt !px-2 text-xs text-accent" onClick={remove}>Delete</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Attempts({ label, used, cap, locked, onLog, onUndo, onAllow }: { label: string; used: number; cap: number; locked: boolean; onLog: () => void; onUndo: () => void; onAllow: () => void }) {
  const atCap = used >= cap;
  return (
    <span className="inline-flex items-center gap-1 text-sm">
      <span className="text-muted">{label} {used}/{cap}</span>
      <button type="button" className="btn-alt !px-2 !py-1 text-xs" disabled={locked || atCap} onClick={onLog} title="Click after you generate one in ChatGPT or OpenArt">+1 tried</button>
      <button type="button" className="btn-alt !px-2 !py-1 text-xs" disabled={locked || used === 0} onClick={onUndo} aria-label={`Undo one ${label.toLowerCase()}`}>−</button>
      {atCap && !locked && <button type="button" className="btn-alt !px-2 !py-1 text-xs" onClick={onAllow}>Allow 1 more</button>}
    </span>
  );
}
