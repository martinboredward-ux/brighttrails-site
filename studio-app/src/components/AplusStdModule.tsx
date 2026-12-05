import { useEffect, useRef, useState } from "react";
import type { APlusModule, Book } from "../types";
import { aplusPictures } from "../utils/aplusPictures";
import { STD_DEFS, aplusText, stdCopy, type PicSlot } from "../aplusStd";
import { scanBanned } from "../banned";
import { canvasToPng, drawExact } from "../aplus";
import { download } from "../exportZip";
import { compressImage, blobToImage } from "../imageTools";
import { getImage, primeImage } from "../imageCache";
import { uploadImage } from "../api";
import { TooltipButton } from "./TooltipButton";

interface Props {
  mod: APlusModule;
  num: number;
  book: Book;
  onChange: (patch: Partial<APlusModule>) => void;
  onRemove: () => void;
  fail: (e: unknown) => void;
}

function Counter({ value, max }: { value: string; max: number }) {
  return <span className={value.length > max ? "text-accent" : ""}>{value.length}/{max}</span>;
}

/** One picture slot: upload, pick from the book, preview at the exact size Amazon asks for, download. */
function PictureSlot({ slot, id, onId, fit, book, label, fileName, fail }: {
  slot: PicSlot; id: string | undefined; onId: (id: string | undefined) => void; fit: "fit" | "fill"; book: Book; label: string; fileName: string; fail: (e: unknown) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const choices = aplusPictures(book, 40);

  useEffect(() => {
    let live = true;
    if (!id) { setImg(null); return; }
    getImage(id).then((i) => { if (live) setImg(i); }).catch((e) => { if (live) setErr(e instanceof Error ? e.message : "Could not load the saved image"); });
    return () => { live = false; };
  }, [id]);

  useEffect(() => { if (canvas.current) drawExact(canvas.current, slot.w, slot.h, img, fit); }, [slot.w, slot.h, img, fit]);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setErr(""); setMsg("");
    try {
      const { blob, note } = await compressImage(f);
      const newId = await uploadImage(book.id, blob);
      primeImage(newId, await blobToImage(blob));
      onId(newId);
      setMsg(`${f.name}: ${note}`);
    } catch (e) { setErr(e instanceof Error ? e.message : "Upload failed"); } finally { setBusy(false); }
  };

  const small = img && (img.naturalWidth < slot.w || img.naturalHeight < slot.h);
  const png = async () => { if (canvas.current) download(fileName, await canvasToPng(canvas.current)); };

  return (
    <div className="space-y-2 rounded-lg border border-line p-2">
      <p className="text-sm font-semibold text-forest">{label}: {slot.w} × {slot.h} px{slot.optional ? " (optional)" : ""}</p>
      <div className="overflow-auto rounded-lg border border-line bg-surface p-1">
        <canvas ref={canvas} className="block h-auto" style={{ width: "100%", maxWidth: slot.w, aspectRatio: `${slot.w} / ${slot.h}` }} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`btn ${busy ? "pointer-events-none opacity-50" : ""}`}>
          {busy ? "Uploading…" : id ? "Replace picture" : "Upload picture"}
          <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {id && <TooltipButton className="btn-alt" onClick={() => { onId(undefined); setImg(null); setMsg(""); }}>Remove</TooltipButton>}
        {id && <TooltipButton className="btn-alt" tip={`Downloads this picture cropped to exactly ${slot.w} × ${slot.h}.`} onClick={() => { void png().catch(fail); }}>Download {slot.w}×{slot.h} PNG</TooltipButton>}
      </div>
      {choices.length > 0 && (
        <label className="block text-xs text-muted">Or use a picture already in the book
          <select className="field mt-1" value="" onChange={(e) => { if (e.target.value) onId(e.target.value); }}>
            <option value="">Choose…</option>
            {choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
      )}
      {small && <p className="text-xs text-accent">This picture is smaller than {slot.w} × {slot.h}, so it will look soft. Use a larger one if you can.</p>}
      {msg && <p className="hint">Shrunk in your browser before saving: {msg}</p>}
      {err && <p className="text-xs text-accent">{err}</p>}
    </div>
  );
}

export default function AplusStdModule({ mod, num, book, onChange, onRemove, fail }: Props) {
  const d = STD_DEFS[mod.std!];
  const fit = mod.fit ?? "fill";
  const hits = scanBanned(aplusText(mod));
  const [copied, setCopied] = useState(false);

  const setImage = (i: number, id: string | undefined) => {
    const images = d.pics.map((_, k) => (k === i ? id : mod.images?.[k]));
    onChange({ images });
  };
  const setCol = (i: number, patch: Partial<{ headline: string; body: string }>) =>
    onChange({ cols: (mod.cols ?? []).map((c, k) => (k === i ? { ...c, ...patch } : c)) });
  const bullets = [...(mod.bullets ?? [])];
  while (d.sidebar && bullets.length < d.sidebar.bullets) bullets.push("");

  const copy = async () => {
    try { await navigator.clipboard.writeText(stdCopy(mod, num)); setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
    catch (e) { fail(e); }
  };

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-forest">Module {num}: {d.name} <span className="text-sm font-normal text-muted">(Amazon standard module)</span></h2>
        <div className="flex gap-2">
          <TooltipButton className="btn-alt !px-3 !py-1" tip="Copies all of this module's wording so you can paste it into Amazon's A+ editor." onClick={() => { void copy(); }}>{copied ? "Copied" : "Copy text"}</TooltipButton>
          <TooltipButton className="btn-alt !px-3 !py-1" tip="Removes this module from the A+ page. The pictures stay in the book." onClick={() => { if (window.confirm(`Remove module ${num}?`)) onRemove(); }}>Remove module</TooltipButton>
        </div>
      </div>
      <p className="hint">{d.about}</p>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          {d.headline > 0 && (
            <div>
              <label className="label">{d.headlineLabel} (<Counter value={mod.headline} max={d.headline} />)</label>
              <input className="field" maxLength={d.headline} value={mod.headline} onChange={(e) => onChange({ headline: e.target.value })} />
            </div>
          )}
          {d.body > 0 && (
            <div>
              <label className="label">Body (<Counter value={mod.body} max={d.body} />)</label>
              <textarea className="field min-h-24" maxLength={d.body} value={mod.body} onChange={(e) => onChange({ body: e.target.value })} />
            </div>
          )}
          {d.cols && (mod.cols ?? []).map((c, i) => (
            <div key={i} className="space-y-2 rounded-lg border border-line p-2">
              <p className="text-sm font-semibold text-forest">Column {i + 1}</p>
              <div>
                <label className="label">Header (<Counter value={c.headline} max={d.cols!.headline} />)</label>
                <input className="field" maxLength={d.cols!.headline} value={c.headline} onChange={(e) => setCol(i, { headline: e.target.value })} />
              </div>
              <div>
                <label className="label">Text (<Counter value={c.body} max={d.cols!.body} />)</label>
                <textarea className="field min-h-20" maxLength={d.cols!.body} value={c.body} onChange={(e) => setCol(i, { body: e.target.value })} />
              </div>
            </div>
          ))}
          {d.sidebar && (
            <div className="space-y-2 rounded-lg border border-line p-2">
              <p className="text-sm font-semibold text-forest">Sidebar</p>
              <div>
                <label className="label">Sidebar headline (<Counter value={mod.sub ?? ""} max={d.sidebar.headline} />)</label>
                <input className="field" maxLength={d.sidebar.headline} value={mod.sub ?? ""} onChange={(e) => onChange({ sub: e.target.value })} />
              </div>
              {bullets.map((b, i) => (
                <div key={i}>
                  <label className="label">Bullet {i + 1} (<Counter value={b} max={d.sidebar!.bullet} />)</label>
                  <input className="field" maxLength={d.sidebar!.bullet} value={b} onChange={(e) => onChange({ bullets: bullets.map((x, k) => (k === i ? e.target.value : x)) })} />
                </div>
              ))}
            </div>
          )}
          {hits.length > 0 ? (
            <p className="rounded-lg bg-accent/10 px-3 py-2 text-xs font-semibold text-accent">Banned in Amazon A+ content: {hits.join(", ")}. Reword before uploading.</p>
          ) : (
            <p className="text-xs text-green">No banned A+ words found.</p>
          )}
        </div>

        {d.pics.length > 0 && (
          <div className="space-y-3">
            {d.textOverImage && <p className="rounded-lg bg-sun/20 px-3 py-2 text-xs font-semibold text-forest">Amazon puts the headline and text on top of this picture. Use art with no words on it, and keep the middle fairly calm so the text can be read.</p>}
            <fieldset className="flex items-center gap-1 self-start rounded-lg border border-line p-1 text-sm" aria-label="Picture placement">
              {(["fill", "fit"] as const).map((m) => (
                <label key={m} className={`cursor-pointer rounded-md px-3 py-1 font-semibold ${fit === m ? "bg-sun text-onsun" : "text-muted"}`}>
                  <input type="radio" className="sr-only" name={`stdfit-${mod.id}`} checked={fit === m} onChange={() => onChange({ fit: m })} />
                  {m === "fill" ? "Fill (crop to size)" : "Fit (show all, white edges)"}
                </label>
              ))}
            </fieldset>
            {d.pics.map((slot, i) => (
              <PictureSlot key={i} slot={slot} id={mod.images?.[i]} onId={(id) => setImage(i, id)} fit={fit} book={book} label={slot.label}
                fileName={`${book.slug}-aplus-${num}-${mod.std}-${i + 1}-${slot.w}x${slot.h}.png`} fail={fail} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
