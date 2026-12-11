import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

// A section's draft box with a find-and-replace bar. Search is case-insensitive.
// Ctrl+F / Cmd+F inside the box opens the bar; Enter in the find field jumps to the next match. The find and replace
// fields take several lines (Shift+Enter adds a line, or paste a whole passage).
// Matches are highlighted by a layer behind the text (yellow for every match, orange for the current one), so the
// highlight shows whether or not the box has focus, and the box scrolls so the current match sits near the top.
export default function DraftEditor({ value, onChange, readOnly, placeholder, className, fill }: {
  /** Fill the height of the parent (the Chapter Workbench) instead of a fixed box. */
  fill?: boolean;
  value: string;
  onChange: (v: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const findRef = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [rep, setRep] = useState("");
  const [idx, setIdx] = useState(-1);
  const [note, setNote] = useState("");

  const matches = useMemo(() => {
    const out: number[] = [];
    if (!q) return out;
    const hay = value.toLowerCase();
    const needle = q.toLowerCase();
    let i = hay.indexOf(needle);
    while (i !== -1) { out.push(i); i = hay.indexOf(needle, i + needle.length); }
    return out;
  }, [value, q]);

  const active = open && !!q && matches.length > 0;
  const cur = idx >= 0 && idx < matches.length ? idx : -1;

  // The layer behind the text: the same text, invisible, with every match marked.
  const layer = useMemo(() => {
    if (!active) return null;
    const parts: ReactNode[] = [];
    let last = 0;
    matches.forEach((m, k) => {
      parts.push(value.slice(last, m));
      parts.push(<mark key={k} data-cur={k === cur ? "1" : undefined} style={{ background: k === cur ? "#f59e0b" : "#fde68a", color: "transparent", borderRadius: 2 }}>{value.slice(m, m + q.length)}</mark>);
      last = m + q.length;
    });
    parts.push(value.slice(last));
    return parts;
  }, [active, matches, cur, value, q]);

  // Bring the current match into view: scroll inside the box, then scroll the page so the box is on screen.
  useEffect(() => {
    const ta = taRef.current, back = backRef.current;
    if (!ta || !back || cur < 0) return;
    const el = back.querySelector("mark[data-cur]") as HTMLElement | null;
    if (!el) return;
    const top = Math.max(0, el.offsetTop - ta.clientHeight / 3);
    ta.scrollTop = top;
    back.scrollTop = top;
    ta.scrollIntoView({ block: "nearest", behavior: "auto" });
  }, [cur, matches, q]);

  const go = (n: number) => {
    if (!matches.length) return;
    setIdx(((n % matches.length) + matches.length) % matches.length);
    setNote("");
  };
  const next = () => go(cur + 1);
  const prev = () => go(cur < 0 ? matches.length - 1 : cur - 1);

  const replaceOne = () => {
    if (readOnly || !matches.length) return;
    if (cur < 0) { go(0); return; }
    const m = matches[cur];
    onChange(value.slice(0, m) + rep + value.slice(m + q.length));
    setNote("Replaced 1");
    // The following match now sits at the same position in the list, so the highlight moves on by itself.
  };

  const replaceAll = () => {
    if (readOnly || !matches.length) return;
    if (!window.confirm(`Replace all ${matches.length} match${matches.length === 1 ? "" : "es"} of "${q}" in this section?`)) return;
    let out = "";
    let last = 0;
    for (const m of matches) { out += value.slice(last, m) + rep; last = m + q.length; }
    out += value.slice(last);
    onChange(out);
    setNote(`Replaced ${matches.length}`);
    setIdx(-1);
  };

  const openBar = () => {
    setOpen(true);
    const sel = taRef.current ? taRef.current.value.slice(taRef.current.selectionStart, taRef.current.selectionEnd) : "";
    if (sel && sel.length < 600) setQ(sel);
    setTimeout(() => findRef.current?.select(), 0);
  };

  return (
    <div className={fill ? "flex h-full min-h-0 flex-col gap-1" : "space-y-1"}>
      <div className="flex items-center justify-between">
        <button type="button" className="text-xs font-bold text-forest underline" onClick={() => (open ? setOpen(false) : openBar())}>{open ? "Close find" : "Find in this section"}</button>
      </div>
      {open && (
        <div className="rounded-lg border border-line bg-surface p-2 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <textarea
              ref={findRef}
              rows={2}
              className="field flex-1 min-w-40 resize-y"
              value={q}
              placeholder="Find (Enter: next. Shift+Enter: new line. You can paste several lines.)"
              onChange={(e) => { setQ(e.target.value); setIdx(-1); setNote(""); }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); next(); }
                if (e.key === "Escape") setOpen(false);
              }}
            />
            <span className="text-xs text-muted whitespace-nowrap">{q ? (matches.length ? `${cur >= 0 ? cur + 1 : "–"} of ${matches.length}` : "No matches") : ""}</span>
            <button type="button" className="btn-alt" disabled={!matches.length} onClick={prev}>Prev</button>
            <button type="button" className="btn-alt" disabled={!matches.length} onClick={next}>Next</button>
          </div>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <textarea rows={2} className="field flex-1 min-w-40 resize-y" value={rep} placeholder="Replace with (Shift+Enter: new line; leave empty to delete)" onChange={(e) => setRep(e.target.value)} />
              <button type="button" className="btn-alt" disabled={!matches.length} onClick={replaceOne}>Replace</button>
              <button type="button" className="btn-alt" disabled={!matches.length} onClick={replaceAll}>Replace all</button>
            </div>
          )}
          {readOnly && <p className="hint">Replace is hidden because this text cannot be edited right now. If it is a locked chapter, press Edit chapter to unlock it (Studio saves a restore point first), and the Replace box will appear here.</p>}
          {note && <p className="hint">{note}</p>}
        </div>
      )}
      <div className={fill ? "relative min-h-0 flex-1" : "relative"}>
        {active && (
          <div ref={backRef} aria-hidden className={`${className ?? ""} pointer-events-none absolute inset-0 overflow-y-auto whitespace-pre-wrap break-words`} style={{ color: "transparent", scrollbarGutter: "stable" }}>{layer}</div>
        )}
        <textarea
          ref={taRef}
          className={`${className ?? ""} relative block`}
          style={active ? { background: "transparent", scrollbarGutter: "stable" } : { scrollbarGutter: "stable" }}
          value={value}
          readOnly={readOnly}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onScroll={(e) => { if (backRef.current) backRef.current.scrollTop = e.currentTarget.scrollTop; }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") { e.preventDefault(); openBar(); }
          }}
        />
      </div>
    </div>
  );
}
