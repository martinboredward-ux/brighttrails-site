import { useState } from "react";
import type { Book } from "../types";
import { readiness } from "../utils/readiness";
import { TooltipButton } from "./TooltipButton";
import ReadinessCard from "./ReadinessCard";
import { ThemeToggle } from "../theme";

/** The five stages of a book. Each opens one or more of the six classic tabs (by index). */
export const STAGE_DEFS: { id: string; label: string; tabs: number[]; tabNames: string[]; pill?: string }[] = [
  { id: "plan", label: "Plan", tabs: [0], tabNames: ["Research & Style Bible"], pill: "idea" },
  { id: "write", label: "Write", tabs: [1], tabNames: ["Book Builder"], pill: "proof" },
  { id: "cover", label: "Cover", tabs: [2], tabNames: ["Cover Studio"], pill: "cover" },
  { id: "listing", label: "Listing", tabs: [3, 4], tabNames: ["KDP Package", "A+ Content"], pill: "kdp" },
  { id: "launch", label: "Launch", tabs: [5], tabNames: ["Studio Tools"] },
];
export const stageOfTab = (tab: number) => Math.max(0, STAGE_DEFS.findIndex((s) => s.tabs.includes(tab)));

interface Props {
  book: Book | null;
  showStages: boolean;
  tab: number;
  setTab: (t: number) => void;
  dirty: boolean;
  saving: boolean;
  running: boolean;
  fail: string;
  onSave: () => void;
  onExport: () => void;
  onDelete: () => void;
  onSignOut: () => void;
  theme: "light" | "dark";
  onTheme: () => void;
  commit: (p: Partial<Book>) => Promise<void>;
  railOpen: boolean;
  onRail: () => void;
  dockOpen: boolean;
  onDock: () => void;
}

/** One-row top bar: book title, 5-stage stepper, one "Next" button, save pill, and a menu for the rare actions. */
export default function StageBar({ book, showStages, tab, setTab, dirty, saving, running, fail, onSave, onExport, onDelete, onSignOut, theme, onTheme, commit, railOpen, onRail, dockOpen, onDock }: Props) {
  const [menu, setMenu] = useState(false);
  const [checks, setChecks] = useState(false);
  const cur = stageOfTab(tab);
  const r = book ? readiness(book) : null;
  const stageDone = (i: number) => { const p = STAGE_DEFS[i].pill; return p && r ? r.pills.find((x) => x.key === p)?.ok : undefined; };
  const nextPill = r?.pills.find((p) => !p.ok);
  const nextStage = nextPill ? Math.max(0, STAGE_DEFS.findIndex((s) => s.pill === nextPill.key)) : 4;
  const okCount = r ? r.pills.filter((p) => p.ok).length : 0;
  const pill = fail ? { t: "NOT SAVED", c: "bg-red-600 text-white" } : saving ? { t: "Saving…", c: "bg-sun text-onsun" } : dirty ? { t: "Unsaved", c: "bg-accent/15 text-accent" } : { t: "Saved", c: "bg-green/20 text-green" };

  return (
    <header className="relative z-30 shrink-0 border-b border-line bg-surface print:hidden">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
        <TooltipButton className="rounded-lg px-2 py-1 text-sm hover:bg-forest/10" onClick={onRail} aria-label={railOpen ? "Hide book list" : "Show book list"} title={railOpen ? "Hide book list" : "Show book list"}>☰</TooltipButton>
        <div className="min-w-0 max-w-[16rem] truncate text-sm font-extrabold text-forest" title={book?.title}>{book ? book.title : "KDP Book Studio"}</div>
        {showStages && book && (
          <nav className="flex items-center gap-1" aria-label="Book stages">
            {STAGE_DEFS.map((s, i) => {
              const done = stageDone(i);
              return (
                <TooltipButton key={s.id} onClick={() => setTab(s.tabs[0])} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${cur === i ? "bg-sun text-onsun" : "hover:bg-forest/10"}`}>
                  <span className="mr-1 text-xs opacity-60">{i + 1}</span>{s.label}{done === true ? <span className="ml-1 text-green">✓</span> : done === false ? <span className="ml-1 text-accent">○</span> : null}
                </TooltipButton>
              );
            })}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-2">
          {showStages && book && (
            <>
              {tab === 1 && <TooltipButton className={`hidden rounded-lg border border-line px-2.5 py-1 text-xs font-semibold hover:bg-forest/10 lg:inline-block ${dockOpen ? "bg-forest/10" : ""}`} onClick={onDock} aria-pressed={dockOpen} title="Show or hide the Assist panel (Ask Claude, flagged chapters, restore points, review, checks)">Assist</TooltipButton>}
              <TooltipButton className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold hover:bg-forest/10" onClick={() => setChecks((v) => !v)} aria-expanded={checks} title="Publish readiness checks">Checks {okCount}/4</TooltipButton>
              {r && !r.allOk && nextPill ? (
                <TooltipButton className="btn !px-3 !py-1.5 text-sm" onClick={() => setTab(STAGE_DEFS[nextStage].tabs[0])} title={`${nextPill.why} (the next publish check that is not done, wherever you are in the book)`}>To do: {nextPill.label} · {STAGE_DEFS[nextStage].label} →</TooltipButton>
              ) : (
                <TooltipButton className="btn !px-3 !py-1.5 text-sm" onClick={() => setTab(5)}>{book.approvedAt ? "Launch ✓" : "Next: Launch →"}</TooltipButton>
              )}
            </>
          )}
          <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${pill.c}`} role="status">{pill.t}</span>
          <TooltipButton className="btn-alt !px-3 !py-1.5 text-sm" onClick={onSave} disabled={!dirty || saving || running || !book}>{saving ? "Saving…" : "Save"}</TooltipButton>
          <div className="relative">
            <TooltipButton className="rounded-lg border border-line px-2.5 py-1 text-sm hover:bg-forest/10" onClick={() => setMenu((v) => !v)} aria-label="More" aria-expanded={menu}>⋯</TooltipButton>
            {menu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenu(false)} />
                <div className="absolute right-0 z-50 mt-1 w-56 space-y-1 rounded-lg border border-line bg-surface p-2 shadow-lg">
                  {book && <TooltipButton className="w-full rounded px-3 py-2 text-left text-sm hover:bg-forest/10" onClick={() => { setMenu(false); onExport(); }}>Export .ZIP bundle</TooltipButton>}
                  {book && (
                    <label className="flex items-center justify-between gap-2 px-3 py-1 text-xs text-muted">Book stage
                      <select className="field !w-auto !py-1" value={book.stage || "idea"} onChange={(e) => void commit({ stage: e.target.value })} aria-label="Book stage">
                        {[["idea", "Idea"], ["writing", "Writing"], ["art", "Art"], ["interior", "Interior"], ["cover", "Cover"], ["proof", "Proof copy"], ["published", "Published"]].map(([id, l]) => <option key={id} value={id}>{l}</option>)}
                      </select>
                    </label>
                  )}
                  <div className="flex items-center justify-between px-3 py-1 text-xs text-muted">Theme <ThemeToggle theme={theme} onToggle={onTheme} /></div>
                  <TooltipButton className="w-full rounded px-3 py-2 text-left text-sm hover:bg-forest/10" onClick={() => { setMenu(false); onSignOut(); }}>Sign out</TooltipButton>
                  {book && (
                    <>
                      <hr className="border-line" />
                      <TooltipButton className="w-full rounded px-3 py-2 text-left text-sm text-red-700 hover:bg-red-500/10" onClick={() => { setMenu(false); onDelete(); }}>Delete this book…</TooltipButton>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {showStages && book && STAGE_DEFS[cur].tabs.length > 1 && (
        <div className="flex gap-1 border-t border-line px-3 py-1">
          {STAGE_DEFS[cur].tabs.map((t, i) => (
            <TooltipButton key={t} onClick={() => setTab(t)} className={`rounded-lg px-3 py-1 text-sm font-semibold ${tab === t ? "bg-forest/15" : "hover:bg-forest/10"}`}>{STAGE_DEFS[cur].tabNames[i]}</TooltipButton>
          ))}
        </div>
      )}
      {checks && book && (
        <div className="absolute left-0 right-0 top-full z-40 border-b border-line bg-surface p-3 shadow-lg">
          <ReadinessCard book={book} commit={commit} />
          <TooltipButton className="mt-2 text-xs text-muted underline" onClick={() => setChecks(false)}>Close</TooltipButton>
        </div>
      )}
    </header>
  );
}
