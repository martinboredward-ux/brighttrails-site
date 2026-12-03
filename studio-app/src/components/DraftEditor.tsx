import { useMemo, useRef, useState } from "react";

// A section's draft box with a find-and-replace bar. Search is case-insensitive.
// Ctrl+F / Cmd+F inside the box opens the bar; Enter in the find field jumps to the next match.
export default function DraftEditor({ value, onChange, readOnly, placeholder, className }: {
  value: string;
  onChange: (v: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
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

  const select = (n: number) => {
    const ta = taRef.current;
    if (!ta || !matches.length) return;
    const k = ((n % matches.length) + matches.length) % matches.length;
    setIdx(k);
    setNote("");
    // Blur, select, refocus: the browser then scrolls the selection into view.
    ta.blur();
    ta.setSelectionRange(matches[k], matches[k] + q.length);
    ta.focus();
  };

  const next = () => {
    const ta = taRef.current;
    if (!ta || !matches.length) return;
    const from = ta.selectionEnd ?? 0;
    const k = matches.findIndex((m) => m >= from);
    select(k === -1 ? 0 : k);
  };
  const prev = () => {
    const ta = taRef.current;
    if (!ta || !matches.length) return;
    const from = ta.selectionStart ?? 0;
    let k = -1;
    for (let j = matches.length - 1; j >= 0; j--) if (matches[j] < from) { k = j; break; }
    select(k === -1 ? matches.length - 1 : k);
  };

  const replaceOne = () => {
    const ta = taRef.current;
    if (!ta || readOnly || !matches.length) return;
    const s = ta.selectionStart, e = ta.selectionEnd;
    if (value.slice(s, e).toLowerCase() === q.toLowerCase() && e > s) {
      onChange(value.slice(0, s) + rep + value.slice(e));
      setNote("Replaced 1");
      // The next match is picked up after the new text renders.
      requestAnimationFrame(() => {
        const t = taRef.current;
        if (!t) return;
        t.setSelectionRange(s + rep.length, s + rep.length);
      });
    } else {
      next();
    }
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
    if (sel && !sel.includes("\n") && sel.length < 80) setQ(sel);
    setTimeout(() => findRef.current?.select(), 0);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <button type="button" className="text-xs font-bold text-forest underline" onClick={() => (open ? setOpen(false) : openBar())}>{open ? "Close find" : "Find in this section"}</button>
      </div>
      {open && (
        <div className="rounded-lg border border-line bg-white p-2 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={findRef}
              className="field flex-1 min-w-40"
              value={q}
              placeholder="Find"
              onChange={(e) => { setQ(e.target.value); setIdx(-1); setNote(""); }}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); e.shiftKey ? prev() : next(); }
                if (e.key === "Escape") setOpen(false);
              }}
            />
            <span className="text-xs text-muted whitespace-nowrap">{q ? (matches.length ? `${idx >= 0 ? idx + 1 : "–"} of ${matches.length}` : "No matches") : ""}</span>
            <button type="button" className="btn-alt" disabled={!matches.length} onClick={prev}>Prev</button>
            <button type="button" className="btn-alt" disabled={!matches.length} onClick={next}>Next</button>
          </div>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <input className="field flex-1 min-w-40" value={rep} placeholder="Replace with" onChange={(e) => setRep(e.target.value)} />
              <button type="button" className="btn-alt" disabled={!matches.length} onClick={replaceOne}>Replace</button>
              <button type="button" className="btn-alt" disabled={!matches.length} onClick={replaceAll}>Replace all</button>
            </div>
          )}
          {note && <p className="hint">{note}</p>}
        </div>
      )}
      <textarea
        ref={taRef}
        className={className}
        value={value}
        readOnly={readOnly}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") { e.preventDefault(); openBar(); }
        }}
      />
    </div>
  );
}
