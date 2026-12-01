import { useMemo, useState } from "react";
import type { Book, GeneratedImage } from "../types";
import { useBlobUrl } from "../blobUrl";
import { suggestMatches } from "../utils/matchPictures";
import { TooltipButton } from "./TooltipButton";

function Thumb({ id, alt }: { id: string; alt: string }) {
  const { url } = useBlobUrl(id);
  return <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded border border-line bg-white">{url ? <img src={url} alt={alt} className="max-h-full max-w-full object-contain" /> : null}</div>;
}

/** Suggests which loose or orphaned picture belongs on which page, then attaches the ones you confirm. Free: no picture is generated. */
export default function MatchPictures({ book, place, fail }: { book: Book; place: (img: GeneratedImage, sectionId: string) => Promise<string>; fail: (e: unknown) => void }) {
  const [shown, setShown] = useState(false);
  const base = useMemo(() => (shown ? suggestMatches(book) : []), [shown, book]);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const sec = (img: GeneratedImage, d: string) => choice[img.id] ?? d;
  const ticked = base.filter((m) => on[m.img.id] ?? true).filter((m) => sec(m.img, m.sectionId));
  const go = async () => {
    setBusy(true); let done = 0;
    try { for (const m of ticked) { await place(m.img, sec(m.img, m.sectionId)); done++; } setMsg(`Attached ${done} picture${done === 1 ? "" : "s"}.`); }
    catch (e) { setMsg(""); fail(e); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <TooltipButton className="btn" tip="Reads each loose picture's description and each page's text and suggests where it belongs. You confirm before anything changes." engine="$0 Free · No picture is generated" onClick={() => { setShown(true); setMsg(""); }}>Suggest matches for loose pictures</TooltipButton>
        <span className="hint">For pictures that are not on any page, for example after a new outline.</span>
      </div>
      {shown && !base.length && <p className="hint">No confident matches. Either every picture is already on a page, or the descriptions share too few words with the page text. Use "Attach to page" on a picture instead.</p>}
      {shown && base.length > 0 && (
        <>
          <ul className="space-y-2">
            {base.map((m) => (
              <li key={m.img.id} className="flex flex-wrap items-center gap-3 rounded border border-line p-2">
                <input type="checkbox" checked={on[m.img.id] ?? true} onChange={(e) => setOn((o) => ({ ...o, [m.img.id]: e.target.checked }))} aria-label="Attach this picture" />
                <Thumb id={m.img.id} alt={m.img.prompt.slice(0, 80)} />
                <span className="min-w-40 flex-1 text-xs text-muted" title={m.img.prompt}>{m.img.prompt.slice(0, 110)}{m.img.slot === "puzzle" ? " (puzzle)" : ""}</span>
                <select className="field !w-auto !text-xs" value={sec(m.img, m.sectionId)} onChange={(e) => setChoice((c) => ({ ...c, [m.img.id]: e.target.value }))} aria-label="Page">
                  {book.sections.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title.slice(0, 44)}</option>)}
                </select>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <TooltipButton className="btn" disabled={busy || !ticked.length} onClick={go}>{busy ? "Attaching…" : `Attach ${ticked.length} ticked`}</TooltipButton>
            {msg && <span className="text-xs font-semibold text-forest">{msg}</span>}
          </div>
          <p className="hint">Check each suggestion by eye. Matching is by words, so two similar scenes can swap. Change the page in the list if one is wrong.</p>
        </>
      )}
    </div>
  );
}
