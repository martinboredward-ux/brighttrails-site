import { useMemo, useState } from "react";
import { PAGE_APPEARS, SECTION_ROLES, type Book, type PageAppears, type Section, type SectionRole } from "../types";
import { appearsOf } from "../utils/fictionExporter";
import { TooltipButton } from "./TooltipButton";

interface Found { key: string; title: string; draft: string; skip?: boolean }
const NUM = /^\s*\d+\s*[.)]\s*/;

/** Splits pasted Markdown into pages. "each": every "## Heading" starts a page (a leading "01." is dropped); "one": the whole text is one page titled by the first "# Heading". Paragraphs that start with any "leave out" text are removed. */
export function splitPages(text: string, mode: "each" | "one", leaveOut: string[], fallbackTitle: string): Found[] {
  const out: string[] = [];
  const clean = (lines: string[]) => lines.join("\n").split(/\n\s*\n/).map((b) => b.trim()).filter((b) => b && !leaveOut.some((p) => b.toLowerCase().startsWith(p.toLowerCase()))).join("\n\n").trim();
  void out;
  const lines = text.replace(/\r/g, "").split("\n");
  if (mode === "one") {
    const h = lines.findIndex((l) => /^#\s+\S/.test(l));
    const title = h >= 0 ? lines[h].replace(/^#\s+/, "").trim() : fallbackTitle;
    const body = clean(lines.filter((_, i) => i !== h));
    return body ? [{ key: "p0", title: title || "Untitled page", draft: body }] : [];
  }
  const pages: Found[] = [];
  let cur: { title: string; lines: string[] } | null = null;
  const close = () => { if (cur) { const draft = clean(cur.lines); if (draft) pages.push({ key: `p${pages.length}`, title: cur.title, draft, skip: /internal only|^master reader|^production|^research source/i.test(cur.title) }); } };
  for (const l of lines) {
    const m = /^##\s+(.+)$/.exec(l);
    if (m) { close(); cur = { title: m[1].replace(NUM, "").trim(), lines: [] }; continue; }
    if (/^#\s+/.test(l)) { close(); cur = null; continue; }
    if (cur) cur.lines.push(l);
  }
  close();
  return pages;
}

/** Adds pasted Markdown as new sections with a Page role and Appears in. Never touches the sections already there. */
export default function PastePages({ book, update, onClose }: { book: Book; update: (p: Partial<Book>) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"each" | "one">("one");
  const [role, setRole] = useState<SectionRole>("back");
  const [appears, setAppears] = useState<PageAppears>(appearsOf("back", undefined));
  const [leave, setLeave] = useState("");
  const [title, setTitle] = useState("");
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [done, setDone] = useState("");
  const found = useMemo(() => splitPages(text, mode, leave.split("\n").map((x) => x.trim()).filter(Boolean), title), [text, mode, leave, title]);
  const keep = found.filter((f) => !(off[f.key] ?? f.skip));
  const add = () => {
    const stamp = Date.now().toString(36);
    const fresh: Section[] = keep.map((f, i) => ({ id: `s${stamp}${i}`, title: f.title, summary: "", draft: f.draft, role, appears }));
    update({ sections: [...book.sections, ...fresh] });
    setDone(`Added ${fresh.length} page${fresh.length === 1 ? "" : "s"} at the end of the section list. Save the book to keep them.`);
    setText("");
  };
  return (
    <div className="space-y-2 rounded-lg border border-line p-3 text-sm">
      <div className="flex items-center justify-between"><h3 className="font-bold text-forest">Add pages from pasted text</h3><TooltipButton className="text-xs underline" onClick={onClose}>Close</TooltipButton></div>
      <p className="hint">Paste Markdown (for example a glossary or island profiles file). Existing sections are not changed; the new pages go at the end of the list. A restore point first is a good idea if you want one.</p>
      <textarea className="field min-h-32 font-mono text-xs" value={text} onChange={(e) => { setText(e.target.value); setDone(""); }} placeholder="Paste the file's text here" />
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs text-muted">How to split
          <select className="field mt-1" value={mode} onChange={(e) => setMode(e.target.value as "each" | "one")}>
            <option value="one">One page (title from the first # heading)</option>
            <option value="each">One page for each ## heading</option>
          </select>
        </label>
        {mode === "one" && <label className="text-xs text-muted">Title if there is no # heading<input className="field mt-1" value={title} onChange={(e) => setTitle(e.target.value)} /></label>}
        <label className="text-xs text-muted">Page role
          <select className="field mt-1" value={role} onChange={(e) => { const r = e.target.value as SectionRole; setRole(r); setAppears(appearsOf(r, undefined)); }}>
            {SECTION_ROLES.filter((r) => r.id).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Appears in
          <select className="field mt-1" value={appears} onChange={(e) => setAppears(e.target.value as PageAppears)}>
            {PAGE_APPEARS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </label>
      </div>
      <label className="block text-xs text-muted">Leave out paragraphs that start with (one per line, optional)
        <textarea className="field mt-1 min-h-12 text-xs" value={leave} onChange={(e) => setLeave(e.target.value)} placeholder="**Fictional Vaeloran connection:**" />
      </label>
      {found.length > 0 && (
        <ul className="space-y-0.5 text-xs">
          {found.map((f) => (
            <li key={f.key} className="flex items-center gap-2">
              <input type="checkbox" checked={!(off[f.key] ?? f.skip)} onChange={(e) => setOff({ ...off, [f.key]: !e.target.checked })} aria-label={`Add ${f.title}`} />
              <span className="font-semibold">{f.title}</span><span className="text-muted">{(f.draft.match(/\S+/g) ?? []).length} words</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <TooltipButton className="btn" disabled={!keep.length} onClick={add}>Add {keep.length} page{keep.length === 1 ? "" : "s"}</TooltipButton>
        {done && <span className="text-xs text-green" role="status">{done}</span>}
      </div>
    </div>
  );
}
