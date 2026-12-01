import { useMemo, useState } from "react";
import type { Book } from "../types";
import { useBlobUrl } from "../blobUrl";
import { deleteImage } from "../api";
import { unusedPictures, type UnusedPicture } from "../utils/unusedPictures";
import { TooltipButton } from "./TooltipButton";

function Row({ u, on, toggle }: { u: UnusedPicture; on: boolean; toggle: () => void }) {
  const { url } = useBlobUrl(u.img.id);
  return (
    <li className="w-40 space-y-1 rounded-lg border border-line bg-surface p-2">
      <div className="grid aspect-square place-items-center overflow-hidden rounded bg-white">
        {url ? <img src={url} alt={u.img.prompt.slice(0, 100)} className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted">Loading…</span>}
      </div>
      <p className="line-clamp-2 text-xs text-muted" title={u.img.prompt}>{u.img.prompt}</p>
      <p className="text-[11px] font-semibold text-accent">{u.reason}</p>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={on} onChange={toggle} /> Delete this one</label>
    </li>
  );
}

/** Lists pictures the book no longer uses, so they can be cleaned out. Library items, the cover, A+ pictures and the picture each page uses are never listed. */
export default function UnusedPictures({ book, onRemoved, fail }: { book: Book; onRemoved: (id: string) => void; fail: (e: unknown) => void }) {
  const list = useMemo(() => unusedPictures(book), [book]);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  if (!list.length) return <p className="hint">Unused pictures: none. Every picture is on a page, in the Library, or on the cover.</p>;
  const toggle = (id: string) => setPick((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const chosen = list.filter((u) => pick.has(u.img.id));
  const remove = async () => {
    if (!chosen.length || !confirm(`Delete ${chosen.length} unused picture${chosen.length === 1 ? "" : "s"}? This cannot be undone.`)) return;
    setBusy(true); setMsg("Deleting…");
    try {
      for (const u of chosen) { await deleteImage(u.img.id); onRemoved(u.img.id); }
      setPick(new Set()); setMsg(`Deleted ${chosen.length}.`);
    } catch (e) { setMsg(""); fail(e); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-lg border border-sun p-3">
      <h3 className="text-sm font-bold text-forest">Unused pictures ({list.length})</h3>
      <p className="hint">These are not on a page, not in the Character Library and not on the cover or A+ pages, so the book does not need them. Tick the ones to delete. Pictures from removed pages are never ticked for you: they may only need putting back with Suggest matches. Character sheets, badges, props, widgets and puzzle pictures in the Library are never listed.</p>
      <div className="flex flex-wrap items-center gap-2">
        <TooltipButton className="btn-alt !px-2 !py-1 !text-xs" onClick={() => setPick(new Set(list.filter((u) => u.kind === "older").map((u) => u.img.id)))}>Tick older versions</TooltipButton>
        <TooltipButton className="btn-alt !px-2 !py-1 !text-xs" onClick={() => setPick(new Set())}>Untick all</TooltipButton>
        <TooltipButton className="btn !px-2 !py-1 !text-xs" disabled={busy || !chosen.length} onClick={remove}>{busy ? "Deleting…" : `Delete ticked (${chosen.length})`}</TooltipButton>
        {msg && <span className="text-xs font-semibold text-forest">{msg}</span>}
      </div>
      <ul className="flex flex-wrap gap-3">{list.map((u) => <Row key={u.img.id} u={u} on={pick.has(u.img.id)} toggle={() => toggle(u.img.id)} />)}</ul>
    </div>
  );
}
