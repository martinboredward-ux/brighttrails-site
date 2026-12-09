import { useEffect, useMemo, useRef, useState } from "react";

export interface Cmd { id: string; label: string; hint?: string; run: () => void }

/** Ctrl+K (or Cmd+K): type to jump to a stage, a book, a chapter, or an action. Arrow keys and Enter, Escape closes. */
export default function CommandPalette({ commands, onClose }: { commands: Cmd[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter((c) => { const t = (c.label + " " + (c.hint ?? "")).toLowerCase(); return words.every((w) => t.includes(w)); }).slice(0, 40);
  }, [commands, q]);
  useEffect(() => { setAt(0); }, [q]);
  useEffect(() => { document.getElementById(`cmd-${at}`)?.scrollIntoView({ block: "nearest" }); }, [at]);
  const go = (c?: Cmd) => { if (!c) return; onClose(); c.run(); };
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/40 p-4 pt-[12vh]" onMouseDown={onClose} role="presentation">
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-line bg-surface shadow-2xl" role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Go to a stage, chapter or book, or run an action…"
          className="w-full border-b border-line bg-transparent px-4 py-3 text-base text-forest outline-none"
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.preventDefault(); onClose(); }
            else if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(a + 1, list.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); go(list[at]); }
          }}
        />
        <ul className="max-h-[50vh] overflow-y-auto p-1" role="listbox">
          {list.length === 0 && <li className="px-3 py-3 text-sm text-muted">Nothing matches.</li>}
          {list.map((c, i) => (
            <li key={c.id} id={`cmd-${i}`} role="option" aria-selected={i === at}>
              <button type="button" className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm ${i === at ? "bg-sun text-onsun" : "hover:bg-forest/10"}`} onMouseEnter={() => setAt(i)} onClick={() => go(c)}>
                <span className="truncate">{c.label}</span>
                {c.hint && <span className="shrink-0 text-xs opacity-60">{c.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
        <div className="border-t border-line px-3 py-1.5 text-xs text-muted">↑↓ choose · Enter go · Esc close</div>
      </div>
    </div>
  );
}
