import { useState, type ReactNode } from "react";

/** Remembers whether a panel is open (per panel, in this browser). */
export function useCollapse(key: string, defaultOpen: boolean): [boolean, (v: boolean) => void] {
  const [open, setOpen] = useState<boolean>(() => {
    try { const v = localStorage.getItem(`studio-open-${key}`); return v === null ? defaultOpen : v === "1"; } catch { return defaultOpen; }
  });
  const set = (v: boolean) => { setOpen(v); try { localStorage.setItem(`studio-open-${key}`, v ? "1" : "0"); } catch { /* storage blocked */ } };
  return [open, set];
}

/** Panel header that opens and closes the body; the summary stays visible when closed. */
export function CollapseHeader({ title, summary, open, onToggle }: { title: ReactNode; summary?: ReactNode; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-2 text-left">
      <span aria-hidden className="inline-block w-4 text-forest">{open ? "▾" : "▸"}</span>
      <h2 className="text-base font-bold text-forest">{title}</h2>
      {!open && summary && <span className="min-w-0 truncate text-xs text-muted">{summary}</span>}
      <span className="ml-auto shrink-0 text-xs text-muted">{open ? "Collapse" : "Expand"}</span>
    </button>
  );
}
