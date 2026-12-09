import NextStep from "../components/NextStep";
import TabSteps from "../components/TabSteps";
import StepBanner from "../components/StepBanner";
import ReadinessCard from "../components/ReadinessCard";
import { useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { aplusKey, MAX_APLUS, type APlusModule, type Book, type GeneratedImage, type KdpPackage } from "../types";
import { aplusPictures, thumbBase64 } from "../utils/aplusPictures";
import ImageEngine from "../components/ImageEngine";
import { scanBanned } from "../banned";
import { DEFAULT_OPTIONS, SPECS, canvasToPng, drawBanner, type Spec } from "../aplus";
import { download } from "../exportZip";
import { compressImage, blobToImage } from "../imageTools";
import { getImage, primeImage } from "../imageCache";
import { aplusAuto, uploadImage } from "../api";
import { TooltipButton } from "../components/TooltipButton";
import AplusStdModule from "../components/AplusStdModule";
import { STD_DEFS, STD_SET, isStd, newStd, aplusImageIds, aplusText, type StdKind } from "../aplusStd";

interface Props {
  /** Carries on to the next stage when the last section is done. */
  onNextStage?: () => void;
  book: Book;
  update: (p: Partial<Book>) => void;
  commit: (p: Partial<Book>) => Promise<void>;
  setBook: Dispatch<SetStateAction<Book | null>>;
  fail: (e: unknown) => void;
}

const SLOT_NAMES: Record<string, string> = { hero: "Hero", inside: "What's inside", character: "Meet the character", series: "More from the series", imprint: "About the imprint" };

function Module({ spec, mod, num, onChange, onRemove, book, onGenerated, fail }: {
  spec: Spec; mod: APlusModule; num: number; onChange: (patch: Partial<APlusModule>) => void; onRemove?: () => void; book: Book; onGenerated: (img: GeneratedImage) => void; fail: (e: unknown) => void;
}) {
  const choices = aplusPictures(book, 40);
  const tryAnother = () => {
    if (!choices.length) return;
    const at = choices.findIndex((c) => c.id === mod.imageId);
    onChange({ imageId: choices[(at + 1) % choices.length].id });
  };
  const canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const fit = mod.fit ?? DEFAULT_OPTIONS.fit;
  const textBar = mod.textBar ?? DEFAULT_OPTIONS.textBar;
  const hits = scanBanned(`${mod.headline} ${mod.body}`);

  // Load the saved picture for this module, if there is one.
  useEffect(() => {
    let live = true;
    if (!mod.imageId) { setImg(null); return; }
    getImage(mod.imageId).then((i) => { if (live) setImg(i); }).catch((e) => { if (live) setErr(e instanceof Error ? e.message : "Could not load the saved image"); });
    return () => { live = false; };
  }, [mod.imageId]);

  useEffect(() => {
    if (canvas.current) drawBanner(canvas.current, spec, mod.headline, mod.body, img, { fit, textBar });
  }, [spec, mod.headline, mod.body, img, fit, textBar]);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const { blob, note } = await compressImage(f);
      const id = await uploadImage(book.id, blob);
      primeImage(id, await blobToImage(blob));
      onChange({ imageId: id });
      setMsg(`${f.name}: ${note}`);
    } catch (e) { setErr(e instanceof Error ? e.message : "Upload failed"); } finally { setBusy(false); }
  };

  const png = async () => {
    if (canvas.current) download(`${book.slug}-aplus-${num}-${spec.size}.png`, await canvasToPng(canvas.current));
  };

  const square = spec.size === "300x300";
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-forest">Module {num}{mod.slot ? `: ${SLOT_NAMES[mod.slot] ?? mod.slot}` : ""} <span className="text-sm font-normal text-muted">({spec.size})</span></h2>
        {onRemove && <TooltipButton className="btn-alt !px-3 !py-1" tip="Removes this module from the A+ page. The picture stays in the book." onClick={() => { if (window.confirm(`Remove module ${num}?`)) onRemove(); }}>Remove module</TooltipButton>}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <div>
            <label className="label">Headline ({mod.headline.length}/60)</label>
            <input className="field" maxLength={60} value={mod.headline} onChange={(e) => onChange({ headline: e.target.value })} />
          </div>
          <div>
            <label className="label">Body ({mod.body.length}/200)</label>
            <textarea className="field min-h-24" maxLength={200} value={mod.body} onChange={(e) => onChange({ body: e.target.value })} />
          </div>
          {hits.length > 0 ? (
            <p className="rounded-lg bg-accent/10 px-3 py-2 text-xs font-semibold text-accent">Banned in Amazon A+ content: {hits.join(", ")}. Reword before uploading.</p>
          ) : (
            <p className="text-xs text-green">No banned A+ words found.</p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <label className={`btn ${busy ? "pointer-events-none opacity-50" : ""}`}>
              {busy ? "Uploading…" : "Upload Cover / Page Image"}
              <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            {choices.length > 1 && <TooltipButton className="btn-alt" tip="Swap in the next picture from your cover and page pictures." onClick={tryAnother}>Try another picture</TooltipButton>}
            {mod.imageId && <TooltipButton className="btn-alt" onClick={() => { onChange({ imageId: undefined }); setImg(null); setMsg(""); }}>Remove image</TooltipButton>}
          </div>
          {msg && <p className="hint">Shrunk in your browser before saving: {msg}</p>}
          {err && <p className="text-xs text-accent">{err}</p>}

          <details className="rounded-lg border border-line p-2">
            <summary className="cursor-pointer text-sm font-semibold text-forest">Generate this picture with AI</summary>
            <div className="mt-2 space-y-2">
              <ImageEngine book={book} initialPrompt="" defaultAspect={square ? "square" : "landscape"} defaultPreset="aplus"
                onDone={(i) => { onGenerated(i); onChange({ imageId: i.id }); }} fail={fail} />
              {book.images.length > 0 && (
                <label className="block text-xs text-muted">Or use a picture from Book images
                  <select className="field mt-1" value="" onChange={(e) => { if (e.target.value) onChange({ imageId: e.target.value }); }}>
                    <option value="">Choose…</option>
                    {choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                </label>
              )}
            </div>
          </details>

          <div className="flex flex-wrap items-center gap-4">
            <fieldset className="flex items-center gap-1 rounded-lg border border-line p-1 text-sm" aria-label="Image placement">
              {(["fit", "fill"] as const).map((m) => (
                <label key={m} className={`cursor-pointer rounded-md px-3 py-1 font-semibold ${fit === m ? "bg-sun text-onsun" : "text-muted"}`}>
                  <input type="radio" className="sr-only" name={`fit-${aplusKey(mod)}`} checked={fit === m} onChange={() => onChange({ fit: m })} />
                  {m === "fit" ? "Fit" : "Fill"}
                </label>
              ))}
            </fieldset>
            {square && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={textBar} onChange={(e) => onChange({ textBar: e.target.checked })} />
                Show Text Bar
              </label>
            )}
          </div>
          <p className="hint">
            {fit === "fit" ? "Fit shows the whole picture with padding, so nothing is cut off." : "Fill covers the whole frame and may crop the edges."}
            {square && (img ? (textBar ? " The headline sits in a bar under the picture." : " Picture only; turn on Show Text Bar for a caption.") : " Upload a picture to switch this tile to picture-only.")}
          </p>

          <TooltipButton className="btn" onClick={png}>Download {spec.size} PNG (after the picture is set)</TooltipButton>
        </div>
        <div className="self-start overflow-auto rounded-lg border border-line bg-surface p-2">
          <canvas ref={canvas} className="block h-auto" style={{ width: "100%", maxWidth: spec.w, aspectRatio: `${spec.w} / ${spec.h}` }} />
        </div>
      </div>
    </section>
  );
}

const emptyKdp = (): KdpPackage => ({ titleIdeas: [], htmlDescription: "", keywords: ["", "", "", "", "", "", ""], categories: ["", "", ""], isLowContent: false, aPlusModules: [] });

export default function Tab4APlus({ book, update, commit, setBook, fail, onNextStage }: Props) {
  const stored = book.kdp?.aPlusModules ?? [];
  // A book with no modules yet still shows the three classic empty ones so it can be typed by hand.
  const modules: APlusModule[] = stored.length ? stored : SPECS.map((sp) => ({ size: sp.size, headline: "", body: "" }));
  const [auto, setAuto] = useState(false);
  const [autoMsg, setAutoMsg] = useState("");
  const [sonnet, setSonnet] = useState(false);

  const setAll = (next: APlusModule[]) => update({ kdp: { ...(book.kdp ?? emptyKdp()), aPlusModules: next } });
  const setModule = (key: string, patch: Partial<APlusModule>) => {
    const base = book.kdp ?? emptyKdp();
    const have = base.aPlusModules.some((m) => aplusKey(m) === key);
    if (have) { setAll(base.aPlusModules.map((m) => (aplusKey(m) === key ? { ...m, ...patch } : m))); return; }
    const seed = modules.find((m) => aplusKey(m) === key);
    setAll([...base.aPlusModules, { size: seed?.size ?? "970x600", headline: "", body: "", ...patch }]);
  };
  const addStd = (kind: StdKind) => {
    if (stored.length >= MAX_APLUS) return;
    setAll([...stored, newStd(kind)]);
  };
  const addStdSet = () => {
    const filled = stored.some((m) => m.headline.trim() || m.body.trim() || aplusImageIds(m).length);
    if (filled && !window.confirm("Add the standard set replaces the modules now on this page (the pictures stay in the book). Continue?")) return;
    setAll(STD_SET.map(newStd));
  };
  const addModule = (size: Spec["size"]) => {
    if (modules.length >= MAX_APLUS) return;
    const keep = stored.length ? stored : [];
    setAll([...keep, { id: `a${Date.now().toString(36)}`, size, headline: "", body: "" }]);
  };
  const removeModule = (key: string) => setAll(modules.filter((m) => aplusKey(m) !== key));

  const pics = aplusPictures(book);
  const autoBuild = async () => {
    const filled = stored.some((m) => m.headline.trim() || m.imageId || isStd(m));
    if (filled && !window.confirm("Auto-build replaces the pictures and wording in all A+ modules (including any standard modules) with a fresh banner plan. Continue? (Use Restore on the book if you want the old text back.)")) return;
    setAuto(true); setAutoMsg("");
    try {
      const candidates = await Promise.all(pics.map(async (p) => ({ id: p.id, label: p.label, jpeg: await thumbBase64(p.id) })));
      const r = await aplusAuto({ bookId: book.id, candidates, model: sonnet ? "sonnet" : "haiku" });
      const old = stored;
      const next: APlusModule[] = r.modules.map((m, i) => ({
        id: old[i]?.id ?? `a${Date.now().toString(36)}${i}`, slot: m.slot, size: m.size, imageId: m.imageId || undefined,
        headline: m.headline, body: m.body, fit: m.fit, textBar: m.textBar,
      }));
      await commit({ kdp: { ...(book.kdp ?? emptyKdp()), aPlusModules: next } });
      setAutoMsg(r.modules.map((m, i) => `${i + 1}. ${m.why}`).filter((x) => x.length > 4).join("  "));
    } catch (e) { fail(e); } finally { setAuto(false); }
  };

  const all = modules.map(aplusText).join(" ");
  const total = scanBanned(all);

  return (
    <div className="space-y-4">
      <TabSteps prefix="5" title="Tab 5 order: work down this list, then go to tab 6" steps={[
        { label: "Auto-build the A+ page (or confirm the copy)", hint: "Claude looks at your pictures and fills the modules", target: "a-top", done: stored.length > 0 },
        { label: "Check each A+ module", hint: "Swap a picture, edit the wording, then download", target: "a-build", done: stored.length > 0 && stored.every((m) => (isStd(m) ? aplusText(m).trim().length > 0 && STD_DEFS[m.std!].pics.every((p, k) => p.optional || !!m.images?.[k]) : m.headline.trim() && m.body.trim() && !!m.imageId)) },
        { label: "Publish readiness and final approval", hint: "All four pills green, then stamp", target: "a-ready", done: !!book.approvedAt },
      ]} />
      <StepBanner id="a-top" code="5A" title="Auto-build the A+ Page" hint="Claude looks at your pictures and plans all five modules" />
      <section className="card space-y-2 text-sm">
        <h2 className="text-base font-bold text-forest">A+ Content Builder</h2>
        <p className="text-muted">Claude looks at your cover and page pictures plus the book's text, then chooses a picture for each of five modules (hero, what's inside, meet the character, more from the series, about the imprint) and writes the headline and text to match. Nothing is uploaded to Amazon; you review everything below first.</p>
        <div className="flex flex-wrap items-center gap-3">
          <TooltipButton className="btn" disabled={auto || !pics.length} tip="One text-and-pictures call to Claude. It sees up to 14 small thumbnails of your cover and pages." engine="Haiku (small cost)" onClick={autoBuild}>{auto ? "Looking at your pictures…" : stored.length ? "Auto-build again" : "Auto-build A+ page"}</TooltipButton>
          <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={sonnet} onChange={(e) => setSonnet(e.target.checked)} /> Use the stronger model (Sonnet, costs more)</label>
          <span className="text-xs text-muted">{pics.length ? `${pics.length} picture${pics.length === 1 ? "" : "s"} available` : "Add a cover or page pictures first."}</span>
        </div>
        {autoMsg && <p className="hint">Why these pictures: {autoMsg}</p>}
        <p className={stored.length ? "font-semibold text-green" : "text-muted"}>{stored.length ? `✓ ${stored.length} module${stored.length === 1 ? "" : "s"} ready. You can edit anything below.` : "No A+ modules yet. Press Auto-build, or type them by hand below."}</p>
        <p className="text-muted">The banner is drawn in your browser as a clean opaque RGB PNG at the exact pixel size. Pictures are shrunk to under 400 KB first and saved with the book. Press Save to keep your choices.</p>
        {total.length > 0 && <p className="mt-2 font-semibold text-accent">Banned words across all modules: {total.join(", ")}</p>}
      </section>
      <StepBanner id="a-build" code="5B" title="Check Each A+ Module" hint="Swap the picture, edit the wording, Download last" />
      {modules.map((m, i) => {
        if (isStd(m)) return <AplusStdModule key={aplusKey(m)} mod={m} num={i + 1} book={book} fail={fail} onChange={(p) => setModule(aplusKey(m), p)} onRemove={() => removeModule(aplusKey(m))} />;
        const spec = SPECS.find((x) => x.size === m.size) ?? SPECS[0];
        return <Module key={aplusKey(m)} spec={spec} mod={m} num={i + 1} onChange={(p) => setModule(aplusKey(m), p)} onRemove={stored.length > 1 ? () => removeModule(aplusKey(m)) : undefined} book={book} fail={fail}
          onGenerated={(img) => setBook((b) => (b ? { ...b, images: [...b.images.filter((x) => x.id !== img.id), img] } : b))} />;
      })}
      <section className="card space-y-2 text-sm">
        <h2 className="text-base font-bold text-forest">Amazon standard modules</h2>
        <p className="text-muted">These match the modules in Amazon's A+ editor, with the picture sizes and the text limits it uses. Each has its own picture upload. Amazon allows up to {MAX_APLUS} modules on a page.</p>
        <div className="flex flex-wrap items-center gap-2">
          <TooltipButton className="btn" tip="Banner, three columns, picture with sidebar, left picture and closing text. Replaces the modules now on the page." onClick={addStdSet}>Start with the 5-module standard set</TooltipButton>
        </div>
        {stored.length < MAX_APLUS && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-forest">Add one ({stored.length} of {MAX_APLUS}):</span>
            {(Object.keys(STD_DEFS) as StdKind[]).map((k) => <TooltipButton key={k} className="btn-alt !px-3 !py-1" tip={STD_DEFS[k].about} onClick={() => addStd(k)}>+ {STD_DEFS[k].name}</TooltipButton>)}
          </div>
        )}
        {stored.length > 0 && stored.length < MAX_APLUS && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted">Older banner sizes:</span>
            {SPECS.map((sp) => <TooltipButton key={sp.size} className="btn-alt !px-3 !py-1" onClick={() => addModule(sp.size)}>+ {sp.size}</TooltipButton>)}
          </div>
        )}
      </section>
      <StepBanner id="a-ready" code="5C" title="Publish Readiness &amp; Final Approval" hint="Stamp it when all four pills are green" />
      <ReadinessCard book={book} commit={commit} />
      <NextStep groups={[]} value="" onChange={() => undefined} nextStage={onNextStage && { label: "Launch", onClick: onNextStage }} />
    </div>
  );
}
