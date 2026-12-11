import { useEffect, useMemo, useRef, useState } from "react";
import type { Book } from "../types";
import DraftEditor from "./DraftEditor";
import { TooltipButton } from "./TooltipButton";
import { addFlag, loadSnapshot, meta, withSnapshot } from "../utils/studioMeta";
import { backupFileName, buildBackup } from "../utils/restoreBackup";
import { fingerprint, verifyAgainst } from "../../../netlify/lib/integrity";
import { download } from "../exportZip";
import { chapterDocx, chapterDoc, chapterText } from "../utils/chapterExport";

export interface SaveStatus { dirty: boolean; saving: boolean; note: string; fail: string }

const words = (t: string) => (t.match(/\S+/g) ?? []).length;

/**
 * One screen for editing a chapter: the chapter list, a full-height draft with Find/Replace, and the safety steps in one row.
 * Edit = restore point, then unlock. Save and lock = save and verify, lock the new text, then a second restore point.
 * It only changes what the old Tab 2 rows change (draft text, title, viewpoint, summary, lock, flags, removing a section).
 */
export default function ChapterWorkbench({ book, update, commit, save, status, startId, onClose, embedded, onStartHandled }: {
  book: Book;
  update: (p: Partial<Book>) => void;
  commit: (p: Partial<Book>) => Promise<void>;
  save: () => Promise<Book | null>;
  status: SaveStatus;
  startId?: string;
  onClose?: () => void;
  /** Sits in the page (the Write stage) instead of covering it: no title row, no Back button. */
  embedded?: boolean;
  /** Called after startId has been applied, so the caller can clear it. */
  onStartHandled?: () => void;
}) {
  const latest = useRef(book);
  latest.current = book;
  const firstDrafted = book.sections.find((s) => s.draft?.trim())?.id;
  const [sel, setSel] = useState<string>(startId ?? firstDrafted ?? book.sections[0]?.id ?? "");
  useEffect(() => { if (startId) { setSel(startId); onStartHandled?.(); } }, [startId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [filter, setFilter] = useState("");
  const [rpName, setRpName] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [menu, setMenu] = useState(false);
  const running = book.jobStatus === "running";

  const sec = book.sections.find((s) => s.id === sel);
  const idx = sec ? book.sections.findIndex((s) => s.id === sec.id) : -1;
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return book.sections.map((s, i) => ({ s, i })).filter(({ s }) => !f || s.title.toLowerCase().includes(f));
  }, [book.sections, filter]);

  const edited = !!sec && !!sec.locked && !!sec.lockFp && !verifyAgainst(sec.draft, sec.lockFp).ok;
  const patchSec = (id: string, p: Partial<Book["sections"][number]>) => latest.current.sections.map((s) => (s.id === id ? { ...s, ...p } : s));
  const setSec = (p: Partial<Book["sections"][number]>) => { if (sec) update({ sections: patchSec(sec.id, p) }); };

  const guard = async (name: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(name); setMsg("");
    try { await fn(); } catch (e) { setMsg("Could not finish: " + (e instanceof Error ? e.message : String(e))); } finally { setBusy(""); }
  };

  /** Restore point first, then unlock. One save. */
  const startEdit = () => guard("edit", async () => {
    const b = latest.current; if (!sec) return;
    await commit({ studio: withSnapshot(b, `Before editing "${sec.title}"`), sections: patchSec(sec.id, { locked: false, lockFp: undefined }) });
    setMsg("Restore point saved and chapter unlocked. Edit, then press Save and lock.");
  });

  const saveNow = () => guard("save", async () => { await save(); });

  /** Save and verify the text, then lock the new text and keep a second restore point. */
  const saveAndLock = () => guard("lock", async () => {
    if (!sec) return;
    const ok = await save();
    if (!ok) { setMsg("Not saved, so the chapter stays unlocked. See the red message at the top."); return; }
    const b = latest.current;
    const cur = b.sections.find((s) => s.id === sec.id); if (!cur) return;
    const locked = b.sections.map((s) => (s.id === cur.id ? { ...s, locked: true, lockFp: fingerprint(cur.draft) } : s));
    await commit({ studio: withSnapshot({ ...b, sections: locked }, `After editing "${cur.title}"`), sections: locked });
    setMsg("Saved, verified and locked. A restore point was saved.");
  });

  const saveRestorePoint = () => guard("rp", async () => {
    await commit({ studio: withSnapshot(latest.current, rpName.trim() || "Saved by me") });
    setRpName(""); setMsg("Restore point saved.");
  });

  const downloadLatest = () => guard("dl", async () => {
    const b = latest.current;
    const snaps = meta(b).snapshots ?? [];
    const s = snaps[snaps.length - 1];
    if (!s) { setMsg("There is no restore point yet. Save one first."); return; }
    const full = await loadSnapshot(b, s);
    const bk = await buildBackup(b, full);
    download(backupFileName(b, s), new Blob([JSON.stringify(bk, null, 1)], { type: "application/json" }));
    setMsg(`Downloaded the restore point "${s.label}".`);
  });

  const flag = () => {
    if (!sec) return;
    const note = (window.prompt(`Note for Claude about "${sec.title}"`) ?? "").trim();
    if (note) void commit({ studio: addFlag(latest.current, sec.id, sec.title, note) });
  };
  const exportChapter = (kind: "docx" | "txt") => guard("export", async () => {
    if (!sec) return;
    const d = chapterDoc(latest.current, sec.id);
    if (!d) { setMsg("This chapter has no text to export yet."); return; }
    if (kind === "docx") download(`${d.fileStem}.docx`, await chapterDocx(d));
    else download(`${d.fileStem}.txt`, new Blob([chapterText(d)], { type: "text/plain;charset=utf-8" }));
    setMsg(`Downloaded ${d.heading} as ${kind === "docx" ? "a Word file" : "a text file"}. Your book was not changed.`);
  });
  const remove = () => {
    if (!sec) return;
    if (!window.confirm(`Remove "${sec.title}" from the book?${sec.locked ? "\n\nIt is a locked (approved) chapter." : ""}\n\nThis cannot be undone except from a restore point.`)) return;
    const next = book.sections[idx + 1]?.id ?? book.sections[idx - 1]?.id ?? "";
    update({ sections: book.sections.filter((x) => x.id !== sec.id) });
    setSel(next); setMenu(false);
  };

  // Ctrl+S / Cmd+S saves from anywhere on this screen.
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void saveNow(); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const stateChip = !sec ? null : sec.locked
    ? edited ? <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800">Locked, text differs from approved</span> : <span className="rounded bg-green px-2 py-0.5 text-xs font-bold text-white">Locked</span>
    : <span className="rounded bg-sun px-2 py-0.5 text-xs font-bold text-onsun">Unlocked, editing</span>;
  const canEdit = !!sec && !sec.locked && !running && !sec.tpl && sec.kind !== "cutout" && sec.kind !== "picture";

  return (
    <div className={embedded ? "flex h-full min-h-0 flex-col gap-2 bg-surface p-3 text-forest" : "fixed inset-0 z-[60] flex flex-col gap-2 bg-surface p-3 text-forest"} role={embedded ? "region" : "dialog"} aria-label="Chapter Workbench">
      {!embedded && <div className="flex flex-wrap items-center gap-2">
        <TooltipButton className="btn-alt" onClick={() => onClose?.()}>← Back to Studio</TooltipButton>
        <h2 className="min-w-0 flex-1 truncate text-base font-extrabold">Chapter Workbench · {book.title}</h2>
        <span className={`text-sm ${status.fail ? "font-bold text-red-700" : status.dirty ? "text-accent" : "text-muted"}`}>
          {status.saving ? "Saving…" : status.fail ? "NOT SAVED: see the red message" : status.dirty ? "Unsaved changes" : status.note ? status.note.split(":")[0] : "Nothing to save"}
        </span>
      </div>}

      {!embedded && status.fail && <div role="alert" className="rounded-lg border-2 border-red-500 bg-red-950 p-2 text-sm font-bold text-red-100">{status.fail}</div>}

      <div className="grid min-h-0 flex-1 gap-3 md:grid-cols-[17rem_1fr]">
        <aside className="flex min-h-0 flex-col gap-2 rounded-xl border border-line p-2">
          <input className="field" placeholder="Find a chapter" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Find a chapter" />
          <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
            {shown.map(({ s, i }) => (
              <li key={s.id}>
                <button type="button" onClick={() => { setSel(s.id); setMenu(false); setMsg(""); }} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${s.id === sel ? "bg-sun text-onsun" : "hover:bg-forest/10"}`}>
                  <span className="w-6 shrink-0 text-xs opacity-70">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{s.title}</span>
                  <span className="shrink-0 text-xs">{s.locked ? "🔒" : s.draft?.trim() ? "✎" : ""}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">🔒 locked · ✎ drafted</p>
        </aside>

        <section className="flex min-h-0 flex-col gap-2">
          {!sec ? <p className="text-sm text-muted">No chapter selected.</p> : (
            <>
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-2">
                <strong className="min-w-0 flex-1 truncate text-sm">{idx + 1}. {sec.title}</strong>
                {stateChip}
                <span className="text-xs text-muted">{words(sec.draft ?? "").toLocaleString()} words</span>
                {sec.locked
                  ? <TooltipButton className="btn" disabled={!!busy || running} tip="Saves a restore point of the whole book, then unlocks this chapter so you can edit." onClick={() => void startEdit()}>{busy === "edit" ? "Working…" : "Edit chapter"}</TooltipButton>
                  : <>
                    <TooltipButton className="btn-alt" disabled={!!busy || !status.dirty} tip="Saves the book and checks the server's copy matches (Ctrl+S)." onClick={() => void saveNow()}>{status.saving ? "Saving…" : "Save"}</TooltipButton>
                    <TooltipButton className="btn" disabled={!!busy || running || !sec.draft.trim()} tip="Saves and verifies, locks this chapter's new text as approved, then saves a second restore point." onClick={() => void saveAndLock()}>{busy === "lock" ? "Working…" : "Save and lock"}</TooltipButton>
                  </>}
                <div className="relative">
                  <TooltipButton className="btn-alt !px-3" aria-label="More chapter actions" onClick={() => setMenu((v) => !v)}>⋯</TooltipButton>
                  {menu && (
                    <div className="absolute right-0 z-10 mt-1 w-56 space-y-1 rounded-lg border border-line bg-surface p-2 shadow-lg">
                      <TooltipButton className="btn-alt w-full" disabled={!!busy || !sec.draft?.trim()} tip="Downloads only this chapter as a Word file, with the chapter number the book prints. Your book is not changed." onClick={() => { setMenu(false); void exportChapter("docx"); }}>Download chapter (Word)</TooltipButton>
                      <TooltipButton className="btn-alt w-full" disabled={!!busy || !sec.draft?.trim()} tip="Downloads only this chapter as plain text. Your book is not changed." onClick={() => { setMenu(false); void exportChapter("txt"); }}>Download chapter (text)</TooltipButton>
                      <TooltipButton className="btn-alt w-full" onClick={() => { setMenu(false); flag(); }}>Flag for Claude</TooltipButton>
                      <TooltipButton className="btn-alt w-full !text-accent" disabled={running} onClick={remove}>Remove chapter…</TooltipButton>
                    </div>
                  )}
                </div>
              </div>

              <details className="rounded-xl border border-line px-2 py-1">
                <summary className="cursor-pointer text-sm font-bold">Title, viewpoint and summary</summary>
                <div className="space-y-2 py-2">
                  <input className="field" value={sec.title} readOnly={running} onChange={(e) => setSec({ title: e.target.value })} aria-label="Chapter title" />
                  {book.mode === "fiction" && <input className="field" value={sec.pov ?? ""} readOnly={running} onChange={(e) => setSec({ pov: e.target.value })} placeholder="Viewpoint (for example Nadia)" aria-label="Viewpoint" />}
                  <textarea className="field min-h-16" value={sec.summary} readOnly={running} onChange={(e) => setSec({ summary: e.target.value })} placeholder="Summary" aria-label="Summary" />
                </div>
              </details>

              <div className="min-h-0 flex-1">
                <DraftEditor fill key={sec.id} className="field h-full w-full resize-none font-mono" value={sec.draft} readOnly={!canEdit} onChange={(v) => setSec({ draft: v })} placeholder="No draft yet. Use the classic Tab 2 list to draft this section." />
              </div>
              {sec.locked && <p className="text-xs text-muted">This chapter is locked. Press Edit chapter to make a restore point and unlock it. Find still works while it is locked, and the Replace box appears once it is unlocked.</p>}

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-2">
                <input className="field !w-64" value={rpName} onChange={(e) => setRpName(e.target.value)} placeholder="Restore point name (optional)" aria-label="Restore point name" />
                <TooltipButton className="btn-alt" disabled={!!busy || running} tip="Saves a restore point of the whole book now." onClick={() => void saveRestorePoint()}>{busy === "rp" ? "Saving…" : "Save restore point"}</TooltipButton>
                <TooltipButton className="btn-alt" disabled={!!busy} tip="Downloads the newest restore point as a backup file you can import later." onClick={() => void downloadLatest()}>Download latest restore point</TooltipButton>
                <span className="min-w-0 flex-1 truncate text-xs text-muted" aria-live="polite">{msg || status.note}</span>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
