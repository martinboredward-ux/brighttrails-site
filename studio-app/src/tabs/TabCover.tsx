import GroupBar from "../components/GroupBar";
import NextStep, { type StepGroup } from "../components/NextStep";
import TabSteps from "../components/TabSteps";
import StepBanner from "../components/StepBanner";
import { useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { Book, CoverSettings, GeneratedImage, PaperType } from "../types";
import { checkCover, fetchImageBlob, startJob, uploadImage, type CoverCheck } from "../api";
import { blobToImage, compressImage } from "../imageTools";
import { useBlobUrl } from "../blobUrl";
import { download } from "../exportZip";
import ImageEngine from "../components/ImageEngine";
import CoverIdeas from "../components/CoverIdeas";
import { TooltipButton, Tip } from "../components/TooltipButton";
import { estimatePages } from "../utils/checks";
import { novelPages } from "../utils/novelLayout";
import { partView } from "../utils/fictionExporter";
import { useExactPages } from "../utils/pageCount";
import { TRIMS, trimAspect, trimDims, type Trim } from "../utils/trims";
import { withFirstPicture } from "../aplusStd";
import { type CoverScope, PAPER_LABEL, coverApproved, coverDefaults, coverSig, renderCheckJpeg, renderEbookCanvas, renderEbookCover, renderPrintFront, renderPrintFrontCanvas, renderWrapCanvas, renderWrapPdf, renderWrapPng, spineWidth, wrapGeometry } from "../utils/coverComposer";

interface Props {
  /** Carries on to the next stage when the last section is done. */
  onNextStage?: () => void;
  book: Book;
  update: (p: Partial<Book>) => void;
  commit: (p: Partial<Book>) => Promise<void>;
  setBook: Dispatch<SetStateAction<Book | null>>;
  fail: (e: unknown) => void;
}

function Thumb({ id, on, onPick }: { id: string; on: boolean; onPick: () => void }) {
  const { url } = useBlobUrl(id);
  return (
    <li>
      <TooltipButton type="button" tip="Uses this picture as the front cover art." engine="$0 Free · Runs in your browser" onClick={onPick}
        className={`grid h-24 w-20 place-items-center overflow-hidden rounded-lg border-2 bg-white ${on ? "border-sun" : "border-line"}`}>
        {url ? <img src={url} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted">…</span>}
      </TooltipButton>
    </li>
  );
}

function drawTo(canvas: HTMLCanvasElement | null, src: HTMLCanvasElement, width: number) {
  if (!canvas) return;
  const k = width / src.width;
  canvas.width = width; canvas.height = Math.round(src.height * k);
  canvas.getContext("2d")!.drawImage(src, 0, 0, canvas.width, canvas.height);
}

/** Tab 3 (Cover Studio): art, framing and contrast controls, the three cover files, an AI quality check and approval. */
/** KDP descriptions are HTML; the back cover needs plain paragraphs. Keeps list items as short lines. */
function htmlToPlain(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|h[1-6]|div)>/gi, "\n\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const GROUPS: StepGroup<"art" | "front" | "check">[] = [{ id: "art", label: "Details & art", hint: "Title, trim, page count, front cover art" }, { id: "front", label: "Framing & back", hint: "Framing, live previews, back blurb and wrap" }, { id: "check", label: "Check & files", hint: "Quality check, approval and downloads" }];

export default function TabCover({ book, update, commit, setBook, fail, onNextStage }: Props) {
  const [g, setG] = useState<"art" | "front" | "check">("art");
  const hasSplit = !!partView(book, "p1");
  const [scope, setScope] = useState<CoverScope>("full");
  const sc: CoverScope = hasSplit ? scope : "full";
  const s = coverDefaults(book, sc);
  const pv = sc === "full" ? null : partView(book, sc);
  const pageGuess = pv ? estimatePages(pv.book) : estimatePages(book);
  const partCovers = (book.studio as { partCovers?: Record<string, CoverSettings> } | undefined)?.partCovers ?? {};
  /** Save cover settings where they belong: the whole-book cover, or the chosen part's own cover. */
  const save = (p: Partial<CoverSettings>, commitNow = false) => {
    const patch = sc === "full"
      ? { cover: { ...book.cover, ...s, ...p } }
      : { studio: { ...(book.studio ?? {}), partCovers: { ...partCovers, [sc]: { ...(partCovers[sc] ?? {}), ...p } } } };
    return commitNow ? commit(patch as never) : update(patch as never);
  };
  useExactPages(book, { copyrightPage: true, backingPages: false, evenPages: true });
  const set = (p: Partial<CoverSettings>) => void save(p);
  const [art, setArt] = useState<HTMLImageElement | null>(null);
  const [backArt, setBackArt] = useState<HTMLImageElement | null>(null);
  const [backFull, setBackFull] = useState<HTMLImageElement | null>(null);
  const [wrapCheck, setWrapCheck] = useState<{ w: number; h: number; ok: boolean; note: string; url: string } | null>(null);
  const [guides, setGuides] = useState(true);
  const [msg, setMsg] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<CoverCheck | null>(null);
  const printRef = useRef<HTMLCanvasElement>(null);
  const ebookRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLCanvasElement>(null);
  const geo = wrapGeometry(s, book.trim);
  const dims = trimDims(s.trim ?? book.trim);
  const approved = coverApproved(s);
  const warn: string[] = [];
  if ((s.pageCount ?? 0) < 24) warn.push("KDP needs at least 24 pages for a paperback.");
  if ((s.pageCount ?? 0) % 2) warn.push("Use an even page count: the interior prints in sheets.");
  if ((s.pageCount ?? 0) <= 79) warn.push("KDP does not allow spine text on books with 79 pages or fewer, so the spine stays plain.");
  if (s.trim && s.trim !== book.trim) warn.push(`The book's trim size (tab 1) is ${book.trim.replace("x", " × ")} but this cover is ${s.trim.replace("x", " × ")}. They must match.`);

  useEffect(() => {
    let live = true;
    setArt(null);
    if (!s.frontArtId) return;
    fetchImageBlob(s.frontArtId).then(blobToImage).then((img) => { if (live) setArt(img); }).catch(fail);
    return () => { live = false; };
  }, [s.frontArtId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    setBackArt(null);
    if (!s.backArtId) return;
    fetchImageBlob(s.backArtId).then(blobToImage).then((img) => { if (live) setBackArt(img); }).catch(fail);
    return () => { live = false; };
  }, [s.backArtId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true;
    if (!s.backCoverId) { setBackFull(null); return; }
    fetchImageBlob(s.backCoverId).then(blobToImage).then((img) => { if (live) setBackFull(img); }).catch(fail);
    return () => { live = false; };
  }, [s.backCoverId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    drawTo(printRef.current, renderPrintFrontCanvas(s, book.trim, art), 420);
    drawTo(ebookRef.current, renderEbookCanvas(s, art), 360);
    drawTo(wrapRef.current, renderWrapCanvas(s, book.trim, art, { guides, backArt, backFull }), 900);
  }, [JSON.stringify(s), art, backArt, backFull, guides, book.trim]); // eslint-disable-line react-hooks/exhaustive-deps

  const uploadArt = async (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { setMsg("Please choose a PNG or JPG picture."); return; }
    try {
      const { blob } = await compressImage(f, 2400);
      set({ frontArtId: await uploadImage(book.id, blob) });
      setMsg("Uploaded. It is saved with this book.");
    } catch (e) { fail(e); }
  };
  const uploadBack = async (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { setMsg("Please choose a PNG or JPG picture."); return; }
    try {
      const { blob, width, height } = await compressImage(f, 2600);
      set({ backCoverId: await uploadImage(book.id, blob) });
      setMsg(`Back cover saved (${width} × ${height} px). It fills the whole back panel; Studio's own title and blurb are skipped.`);
    } catch (e) { fail(e); }
  };
  const checkOutsideWrap = async (f: File | undefined) => {
    if (!f) return;
    try {
      const img = await blobToImage(f);
      const w = img.naturalWidth, h = img.naturalHeight, ew = Math.round(geo.totalW * 300), eh = Math.round(geo.totalH * 300);
      const near = (a: number, b: number) => Math.abs(a - b) / b <= 0.01;
      const ok = near(w, ew) && near(h, eh);
      const ratioOk = Math.abs(w / h - ew / eh) / (ew / eh) <= 0.01;
      const note = ok ? "The size matches. Upload this exact file at KDP (Studio does not need to keep it)."
        : ratioOk ? `The shape is right but the size is not: KDP needs ${ew} × ${eh} px at 300 dpi. Re-export it at that size (or let KDP's cover previewer tell you if it is acceptable).`
        : `The shape is wrong. This wrap needs ${ew} × ${eh} px (${geo.totalW.toFixed(3)} × ${geo.totalH.toFixed(3)} in) for ${s.pageCount} pages. If you change the page count the spine changes, so make the wrap AFTER the page count is final.`;
      setPendingWrap(f);
      setWrapCheck((old) => { if (old?.url) URL.revokeObjectURL(old.url); return { w, h, ok, note, url: URL.createObjectURL(f) }; });
    } catch (e) { fail(e); }
  };
  const [keptUrl, setKeptUrl] = useState("");
  useEffect(() => {
    let live = true, url = "";
    setKeptUrl("");
    if (!s.wrapFullId) return;
    fetchImageBlob(s.wrapFullId).then((b) => { if (live) { url = URL.createObjectURL(b); setKeptUrl(url); } }).catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [s.wrapFullId]);
  const [pendingWrap, setPendingWrap] = useState<File | null>(null);
  const keepWrap = async () => {
    if (!pendingWrap) return;
    try {
      const { blob } = await compressImage(pendingWrap, 4000);
      set({ wrapFullId: await uploadImage(book.id, blob) });
      setMsg("Wrap kept with this book for viewing. KDP gets your original file, not this copy.");
    } catch (e) { fail(e); }
  };
  const writeBlurb = async () => {
    if (s.backBlurb?.trim() && !confirm("Replace the current back-cover text with a new AI draft?")) return;
    try {
      await commit({});
      setBook((b) => (b ? { ...b, jobStatus: "running", jobAction: "back_blurb", jobError: "" } : b));
      await startJob({ bookId: book.id, action: "back_blurb", model: "haiku" });
      setMsg("Writing the back cover text. It appears in the box below in a few seconds.");
    } catch (e) { setBook((b) => (b ? { ...b, jobStatus: "error", jobError: e instanceof Error ? e.message : "Could not start" } : b)); fail(e); }
  };
  const wrapPrompt = () => {
    const bleed = 0.125, spineIn = geo.spine;
    const txt = `Create a flat paperback full-wrap cover (back cover + spine + front cover as ONE image) for a children's/adult book.\nExact size: ${geo.totalW.toFixed(3)} x ${geo.totalH.toFixed(3)} inches (${Math.round(geo.totalW * 300)} x ${Math.round(geo.totalH * 300)} px at 300 dpi), landscape.\nLayout left to right: BACK cover ${(geo.trimW + bleed).toFixed(3)} in wide, SPINE ${spineIn.toFixed(3)} in wide, FRONT cover ${(geo.trimW + bleed).toFixed(3)} in wide. Keep all text at least 0.25 in inside the outer trim edge and 0.1 in away from the spine folds.\nFRONT: title "${s.title ?? ""}"${s.subtitle ? `, subtitle "${s.subtitle}"` : ""}${s.author ? `, author "${s.author}"` : ""}.\nBACK: a short hook headline, the blurb below (3 short paragraphs or 3 bullets), and leave a clean empty WHITE rectangle 2 x 1.2 in in the bottom-right of the back cover for the barcode.\nBLURB TEXT:\n${s.backBlurb?.trim() || "(write the blurb first, then paste it here)"}\nSPINE: ${(s.pageCount ?? 0) > 79 ? "title and author running vertically" : "plain color, no text (KDP does not allow spine text under 80 pages)"}.\nStyle: match the front cover art and palette; readable large type; no extra borders.`;
    void navigator.clipboard.writeText(txt).then(() => setMsg("Wrap prompt copied. Paste it into ChatGPT or another picture maker, attach your front cover for reference."));
  };
  const addImage = (img: GeneratedImage) => {
    setBook((b) => (b ? { ...b, images: [...b.images.filter((i) => i.id !== img.id), img] } : b));
    set({ frontArtId: img.id });
  };

  const run = (fn: () => Promise<void> | void) => async () => { try { await fn(); } catch (e) { fail(e); } };
  const printPng = run(async () => download(`${book.slug}${sc === "full" ? "" : "-" + sc}-print-front-${Math.round(dims.w * 300)}x${Math.round(dims.h * 300)}.png`, await renderPrintFront(s, book.trim, art)));
  const ebookPng = run(async () => download(`${book.slug}${sc === "full" ? "" : "-" + sc}-ebook-cover-1600x2560.png`, await renderEbookCover(s, art)));
  const wrapPng = run(async () => download(`${book.slug}${sc === "full" ? "" : "-" + sc}-paperback-wrap.png`, await renderWrapPng(s, book.trim, art, backArt, backFull)));
  const wrapPdf = run(() => download(`${book.slug}${sc === "full" ? "" : "-" + sc}-paperback-wrap.pdf`, renderWrapPdf(s, book.trim, art, backArt, backFull)));
  const sendToAplus = run(async () => {
    if (!book.kdp?.aPlusModules?.length) { setMsg("Make the KDP package first (tab 4), then send the cover to A+ Module 1."); return; }
    const id = await uploadImage(book.id, await renderEbookCover(s, art));
    const mods = book.kdp.aPlusModules.map((m, i) => (i === 0 ? withFirstPicture(m, id) : m));
    await commit({ kdp: { ...book.kdp, aPlusModules: mods }, cover: { ...book.cover, ...s } });
    setMsg("Sent: A+ Module 1 now uses this cover.");
  });

  const quality = async () => {
    setChecking(true); setResult(null);
    try {
      const imageBase64 = await renderCheckJpeg(s, book.trim, art);
      const r = await checkCover({ imageBase64, title: s.title, subtitle: s.subtitle, author: s.author, trim: s.trim, paper: s.paper, pageCount: s.pageCount, aiDisclosure: book.aiDisclosure, audience: book.audience, layout: { topSky: s.topSky, fit: s.fit, shift: s.shift, titlePlacement: s.titlePlacement, scrim: s.scrim, textEffect: s.textEffect } });
      setResult(r);
      await commit({ cover: { ...book.cover, ...s, checkNotes: r.summary, checkedAt: new Date().toISOString() } });
    } catch (e) { fail(e); } finally { setChecking(false); }
  };
  const approve = () => void save({ approvedSig: coverSig(s), approvedAt: new Date().toISOString() }, true);
  const unapprove = () => void save({ approvedSig: undefined, approvedAt: undefined }, true);

  const pictures = book.images.slice().reverse();
  const covers = (book.characters ?? []).filter((c) => c.kind === "cover");
  const Seg = <T extends string>({ value, opts, onPick, label }: { value: T; opts: [T, string][]; onPick: (v: T) => void; label: string }) => (
    <div><label className="label">{label}</label>
      <div className="flex flex-wrap gap-1">{opts.map(([v, t]) => (
        <TooltipButton key={v} type="button" onClick={() => onPick(v)} className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${value === v ? "border-sun bg-sun text-onsun" : "border-line hover:bg-forest/10"}`}>{t}</TooltipButton>
      ))}</div></div>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="lg:col-span-2"><GroupBar label="Cover sections" value={g} onChange={setG} groups={GROUPS} /></div>
      <div className="lg:col-span-2"><TabSteps prefix="3" title="Tab 3 order: work down this list, then go to tab 4" steps={[
        { label: "Cover details and trim", hint: "Title, subtitle, author, trim, page count", target: "c-details", code: "3A", group: "art", done: !!(s.title?.trim() && s.subtitle?.trim() && s.pageCount) },
        { label: "Get the front cover art", hint: "Suggest 3 covers, pick one, make or upload the picture", target: "c-art", code: "3B", group: "art", done: !!s.frontArtId },
        { label: "Framing, text contrast and live preview", hint: "Fill or Fit, shift, text color", target: "c-frame", code: "3C", group: "front" },
        { label: "Back cover blurb and wrap", hint: "Write the blurb, check the wrap preview", target: "c-back", code: "3D", group: "front", done: !!s.backBlurb?.trim() },
        { label: "Run the cover quality check and approve", hint: "Lights the Cover Checked & Approved pill", target: "c-check", code: "3E", group: "check", done: !!approved },
        { label: "Download the final cover files", target: "c-export", code: "3F", group: "check" },
      ].filter((x) => (x as { group?: string }).group === g)} /></div>
      {g === "art" && <>
      <div className="lg:col-span-2"><StepBanner id="c-details" code="3A" title="Cover Details &amp; Trim" hint="Title, author, trim, paper, page count" /></div>
      <section className="card space-y-3 lg:col-span-2">
        <h2 className="text-base font-bold text-forest">Cover details &amp; trim</h2>
        {hasSplit && (
          <div className="rounded-lg border border-line p-3">
            <p className="label">Which cover are you working on?</p>
            <div className="flex flex-wrap gap-2">
              {([["full", "Whole book (Kindle)"], ["p1", "Part One paperback"], ["p2", "Part Two paperback"]] as [CoverScope, string][]).map(([k, label]) => (
                <button key={k} type="button" className={`rounded-full px-3 py-1 text-sm font-semibold ${sc === k ? "bg-forest text-white" : "btn-alt"}`} onClick={() => setScope(k)}>{label}</button>
              ))}
            </div>
            <p className="hint">{sc === "full" ? "The whole book is one Kindle edition. Its cover is the one the rest of Studio uses." : `${sc === "p1" ? "Part One" : "Part Two"} has its own front, back, spine, page count and approval. Anything you leave alone is taken from the whole-book cover. The KDP listing for each part is kept in the KDP tab, not here.`}</p>
          </div>
        )}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!s.finished} onChange={(e) => set({ finished: e.target.checked })} /> My front picture is a <b>finished cover</b> (title and author already on it): put nothing on top</label>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><label className="label">Title</label><input className="field" value={s.title} onChange={(e) => set({ title: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label">Subtitle</label><input className="field" value={s.subtitle} onChange={(e) => set({ subtitle: e.target.value })} /></div>
          <div><label className="label">Author name</label><input className="field" value={s.author} onChange={(e) => set({ author: e.target.value })} placeholder="Mary Jane Baga Martimbor" /></div>
          <div><label className="label">Series pill</label><input className="field" value={s.seriesPill} onChange={(e) => set({ seriesPill: e.target.value })} placeholder="HAPPY TRAILS COLLECTION · AGES 6–8" /></div>
          <div><label className="label">Trim size</label>
            <select className="field" value={s.trim} onChange={(e) => set({ trim: e.target.value as Trim })}>{TRIMS.map((t) => <option key={t.id} value={t.id}>{t.label} ({t.use})</option>)}</select></div>
          <div><label className="label">Page count</label><input type="number" min={24} max={828} className="field" value={s.pageCount} onChange={(e) => set({ pageCount: Number(e.target.value) || 24 })} /><div className="mt-1"><TooltipButton className="btn-alt !px-2 !py-0.5 !text-xs" tip="Counts the pages Studio would print right now (title, copyright, story and coloring pages, matter pages) and puts that number here. It uses the default export options: copyright page on, no extra backing pages, even page count. If you change those in Tab 2, type the number yourself." onClick={() => set({ pageCount: Math.max(24, pageGuess) })}>Use {pv ? "this part's" : "the book's"} page count ({pageGuess})</TooltipButton>{book.mode === "fiction" && <TooltipButton className="btn-alt !px-2 !py-0.5 !text-xs ml-2" tip="Pages the Word (.docx) export would run to, counted from its real layout. Use this if you upload a PDF made from the Word file." onClick={() => set({ pageCount: Math.max(24, novelPages(book).word) })}>Use the Word file's count ({novelPages(book).word})</TooltipButton>}</div><p className="hint">Type the real page count of your finished interior PDF, or press the button to use the count Studio calculates. It sets the spine width. Make the wrap after the page count is final.</p></div>
          <div><label className="label">Interior paper</label>
            <select className="field" value={s.paper} onChange={(e) => set({ paper: e.target.value as PaperType })}>
              {(["standardColor", "premiumColor", "white", "cream"] as PaperType[]).map((p) => <option key={p} value={p}>{PAPER_LABEL[p]}</option>)}
            </select></div>
          <div><label className="label">Spine color</label><input type="color" className="h-9 w-16 rounded border border-line" value={s.spineColor || "#15382a"} onChange={(e) => set({ spineColor: e.target.value })} /></div>
          <div><label className="label">Spine words (blank = title and author)</label><input className="field" value={s.spineText ?? ""} onChange={(e) => set({ spineText: e.target.value })} placeholder="THE SUNKEN WARDEN · PART ONE · J L MARTINIER" /></div>
          <div className="flex items-end"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.barcodeCorner !== false} onChange={(e) => set({ barcodeCorner: e.target.checked })} /> Keep the barcode corner open</label></div>
        </div>
        <div className="rounded-lg bg-sun/20 px-3 py-2 text-sm">
          Spine width: <b>{spineWidth(s.pageCount ?? 0, s.paper).toFixed(3)} in</b> · Print front: <b>{Math.round(dims.w * 300)} × {Math.round(dims.h * 300)} px</b> · Full wrap: <b>{geo.totalW.toFixed(3)} × {geo.totalH.toFixed(3)} in</b> (0.125 in bleed).
          {warn.map((w) => <p key={w} className="mt-1 text-accent">{w}</p>)}
        </div>
      </section>

      <div className="lg:col-span-2"><StepBanner id="c-art" code="3B" title="Get the Front Cover Art" hint="Ideas, upload, or pick a book picture" /></div>
      <section className="card space-y-3 lg:col-span-2">
        <h2 className="text-base font-bold text-forest">Front cover art</h2>
        <p className="hint">Pick a picture from this book, upload your own, or make cover-safe art below. It leaves the top 30% as open sky for the title and keeps faces in the middle.</p>
        <CoverIdeas book={book} s={s} aspect={trimAspect(s.trim ?? book.trim)} set={set} commit={commit} fail={fail} />
        <Tip what="Uploads a PNG or JPG from your computer as the cover art." engine="$0 Free · Runs in your browser">
          <label className="btn-alt cursor-pointer">Upload cover art<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { void uploadArt(e.target.files?.[0]); e.target.value = ""; }} /></label>
        </Tip>
        {covers.length > 0 && (<><p className="label">Cover styles in your Library</p><ul className="flex flex-wrap gap-2">{covers.map((c) => <Thumb key={c.id} id={c.id} on={s.frontArtId === c.id} onPick={() => set({ frontArtId: c.id })} />)}</ul></>)}
        <p className="label">This book&rsquo;s pictures</p>
        {pictures.length ? <ul className="flex max-h-60 flex-wrap gap-2 overflow-auto">{pictures.map((i) => <Thumb key={i.id} id={i.id} on={s.frontArtId === i.id} onPick={() => set({ frontArtId: i.id })} />)}</ul> : <p className="hint">No pictures yet.</p>}
        <details className="rounded-lg border border-line p-3">
          <summary className="cursor-pointer text-sm font-bold text-forest">Make cover-safe art with AI</summary>
          <div className="mt-3">
            <ImageEngine book={book} defaultPreset="cover" defaultAspect={trimAspect(s.trim ?? book.trim)} initialPrompt={`Cover scene for "${s.title}": the main characters happy and large in the middle of the picture, open sky above.`} onDone={addImage} fail={fail} commit={commit} />
          </div>
        </details>
        {msg && <p className="text-sm font-semibold text-forest">{msg}</p>}
      </section>

      </>}
      {g === "front" && <>
      <div className="lg:col-span-2"><StepBanner id="c-frame" code="3C" title="Framing, Text Contrast &amp; Live Front Preview" hint="Change a setting and watch the previews" /></div>
      <section className="card space-y-3 lg:col-span-2">
        <h2 className="text-base font-bold text-forest">Framing &amp; contrast</h2>
        <Seg label="Picture" value={s.fit ?? "fill"} onPick={(v) => set({ fit: v })} opts={[["fill", "Fill (crop)"], ["fit", "Fit (with color pad)"]]} />
        {s.fit === "fit" && <div><label className="label">Pad color (sky)</label><input type="color" className="h-9 w-16 rounded border border-line" value={s.padColor} onChange={(e) => set({ padColor: e.target.value })} /></div>}
        <Seg label="Vertical image shift" value={s.shift ?? "center"} onPick={(v) => set({ shift: v })} opts={[["top", "Top"], ["center", "Center"], ["bottom", "Bottom"]]} />
        <Seg label="Title placement" value={s.titlePlacement ?? "top"} onPick={(v) => set({ titlePlacement: v })} opts={[["top", "Top"], ["bottom", "Bottom"], ["split", "Split"]]} />
        <Seg label="Author name position" value={s.authorPlace ?? "bottom"} onPick={(v) => set({ authorPlace: v })} opts={[["bottom", "Bottom"], ["top", "Under the title (top)"]]} />
        <Seg label="Series pill position" value={s.seriesPillPlace ?? "bottom"} onPick={(v) => set({ seriesPillPlace: v })} opts={[["edge", "Top center (badge)"], ["bottom", "Above bottom text"], ["top", "Under top text"], ["hide", "Hide"], ["back", "Back cover only"]]} />
        {(s.titlePlacement ?? "top") !== "bottom" && <Seg label="Extra Top Sky Space (Shift Art Down)" value={s.topSky ?? "off"} onPick={(v) => set({ topSky: v })} opts={[["off", "Off"], ["20", "20%"], ["30", "30%"]]} />}
        <Seg label="Scrim behind text (never over the middle)" value={s.scrim ?? "softLight"} onPick={(v) => set({ scrim: v })} opts={[["none", "None"], ["softDark", "Soft Dark"], ["softLight", "Soft Light"], ["pill", "Banner Pill"]]} />
        <div className="flex flex-wrap items-end gap-4">
          <div><label className="label">Text color</label><input type="color" className="h-9 w-16 rounded border border-line" value={s.textColor} onChange={(e) => set({ textColor: e.target.value })} /></div>
          <Seg label="Text effect" value={s.textEffect ?? "none"} onPick={(v) => set({ textEffect: v })} opts={[["none", "None"], ["shadow", "Shadow"], ["outline", "Outline"]]} />
        </div>
        <p className="hint">Wide art is cropped to the cover shape. If the sides of your picture are cut off, choose Fit with a sky color, or move the picture up or down with the shift buttons. Move the author name with the Author name position buttons (Under the title only works when the title is at the top or split).</p>
      </section>

      <section className="card space-y-3">
        <h2 className="text-base font-bold text-forest">Print front cover</h2>
        <canvas ref={printRef} className="max-h-[30rem] w-auto rounded-lg border border-line" aria-label="Print front cover preview" />
      </section>

      <section className="card space-y-3">
        <h2 className="text-base font-bold text-forest">Kindle eBook cover (1600 × 2560)</h2>
        <canvas ref={ebookRef} className="max-h-[30rem] w-auto rounded-lg border border-line" aria-label="eBook cover preview" />
      </section>

      <div className="lg:col-span-2"><StepBanner id="c-back" code="3D" title="Back Cover Blurb &amp; Wrap" hint="Blurb, wrap preview, outside wrap checks" /></div>
      <section className="card space-y-3 lg:col-span-2">
        <h2 className="text-base font-bold text-forest">Back cover &amp; paperback wrap</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2 space-y-1">
            <label className="label">Back cover picture (optional, faint behind the blurb)</label>
            <div className="flex flex-wrap items-center gap-2">
              <select className="field !w-auto" value={s.backArtId ?? ""} onChange={(e) => set({ backArtId: e.target.value || undefined })}>
                <option value="">None (plain cream)</option>
                {pictures.map((i, n) => <option key={i.id} value={i.id}>Picture {n + 1}{(() => { const sec = book.sections.find((x) => x.id === i.sectionId); const idx = sec ? book.sections.indexOf(sec) + 1 : 0; return sec ? `: page ${idx}, ${sec.title.trim()}` : ""; })()}{i.id === s.frontArtId ? " (front cover)" : ""}</option>)}
              </select>
              {s.backArtId && <label className="flex items-center gap-2 text-sm">Strength {s.backArtStrength ?? 12}%<input type="range" min={3} max={20} value={s.backArtStrength ?? 12} onChange={(e) => set({ backArtStrength: Number(e.target.value) })} /></label>}
            </div>
            <p className="hint">Keep it faint (3-20%) so the blurb stays readable. The barcode box stays solid white.</p>
          </div>
          <div className="sm:col-span-2">
            <label className="label">Back cover blurb</label>
            <textarea className="field min-h-24" value={s.backBlurb} onChange={(e) => set({ backBlurb: e.target.value })} placeholder="Type or paste your back-cover text in plain text." />
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <TooltipButton className="btn" disabled={book.jobStatus === "running"} tip="Claude writes a hook, a short paragraph and three bullets from your notes, section titles and KDP description. Small cost." onClick={() => void writeBlurb()}>Write the back cover with AI</TooltipButton>
              <button type="button" className="btn-alt" disabled={!book.kdp?.htmlDescription?.trim()} onClick={() => {
                if (s.backBlurb?.trim() && !confirm("Replace the current blurb with your KDP description?")) return;
                set({ backBlurb: htmlToPlain(book.kdp?.htmlDescription ?? "") });
              }}>Fill from my KDP description (tab 4)</button>
              {!book.kdp?.htmlDescription?.trim() && <span className="hint">Make the KDP package in tab 4 first, or type the blurb here.</span>}
              {!s.backBlurb?.trim() && <span className="text-sm text-red-700">The back cover is empty. Studio does not write this for you automatically.</span>}
            </div>
          </div>
        </div>
      </section>
      <section className="card space-y-3 lg:col-span-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-base font-bold text-forest">Paperback full wrap (back + spine + front)</h2>
          <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} /> Show bleed and safe-zone guides (preview only)</label>
        </div>
        <canvas ref={wrapRef} className="w-full max-w-4xl rounded-lg border border-line" aria-label="Paperback wrap preview" />
        <p className="hint">Red = trim edge, blue = safe zone, orange = spine folds. The guides are not in the downloaded files. Check the file in KDP&rsquo;s cover previewer before you order a proof.</p>
        <div className="space-y-2 rounded-lg border border-line p-3">
          <h3 className="text-sm font-bold text-forest">Made your back cover or wrap outside (ChatGPT, Canva)?</h3>
          <p className="hint">Two ways. A finished <b>back cover</b> is saved with the book and Studio puts it on the back panel of the wrap (its own title and blurb are skipped). A finished <b>full wrap</b> does not need to be stored here: Studio only checks that the size is right for {s.pageCount} pages and shows where the spine and safe zones fall.</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="btn-alt cursor-pointer">Upload my back cover<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { void uploadBack(e.target.files?.[0]); e.target.value = ""; }} /></label>
            {s.backCoverId && <TooltipButton className="text-xs underline" onClick={() => { set({ backCoverId: undefined }); setMsg("Back cover removed. Studio draws its own again."); }}>Remove my back cover</TooltipButton>}
            <label className="btn-alt cursor-pointer">Check my full wrap file<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { void checkOutsideWrap(e.target.files?.[0]); e.target.value = ""; }} /></label>
            <TooltipButton className="btn-alt" onClick={wrapPrompt} tip="Copies an exact-size prompt (inches, pixels, panel widths, barcode box) for ChatGPT or another picture maker.">Copy wrap prompt for ChatGPT</TooltipButton>
          </div>
          {wrapCheck && wrapCheck.ok && pendingWrap && <TooltipButton className="btn-alt" onClick={() => void keepWrap()} tip="Saves a viewing copy of this wrap inside the book so it shows here every time. Upload your original file to KDP.">Keep this wrap with the book</TooltipButton>}
          {keptUrl && (
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-forest">Kept wrap for {sc === "full" ? "this book" : sc === "p1" ? "Part One" : "Part Two"} (viewing copy)</p>
              <img src={keptUrl} alt="Kept wrap" className="block w-full max-w-4xl rounded border border-line" />
              <div className="flex gap-3"><a className="underline" href={keptUrl} download={`${(s.title || "book").replace(/[^A-Za-z0-9 ._-]/g, "")} wrap.jpg`}>Download viewing copy</a><TooltipButton className="text-xs underline" onClick={() => set({ wrapFullId: undefined })}>Remove kept wrap</TooltipButton></div>
            </div>
          )}
          {wrapCheck && (
            <div className="space-y-1 text-sm">
              <p className={wrapCheck.ok ? "text-green" : "text-accent"}>{wrapCheck.ok ? "✓" : "✗"} Your file is {wrapCheck.w} × {wrapCheck.h} px. {wrapCheck.note}</p>
              <div className="relative max-w-4xl overflow-hidden rounded border border-line">
                <img src={wrapCheck.url} alt="Your wrap" className="block w-full" />
                {(() => { const pct = (geo.trimW + 0.125) / geo.totalW * 100, sp = geo.spine / geo.totalW * 100; return <><div className="absolute inset-y-0 border-l-2 border-dashed border-orange-500" style={{ left: `${pct}%` }} /><div className="absolute inset-y-0 border-l-2 border-dashed border-orange-500" style={{ left: `${pct + sp}%` }} /></>; })()}
              </div>
              <p className="hint">Orange lines = spine folds. Nothing important should touch them, and the barcode box (2 × 1.2 in) must be blank in the back panel's bottom-right corner.</p>
            </div>
          )}
        </div>
      </section>

      </>}
      {g === "check" && <>
      <div className="lg:col-span-2"><StepBanner id="c-check" code="3E" title="Run Cover Quality Check &amp; Approve" hint="Approve before you download" /></div>
      <section className="card space-y-3 lg:col-span-2">
        <h2 className="text-base font-bold text-forest">Cover quality check</h2>
        <p className="hint">Gemini looks at the rendered front cover and checks title and author spelling, text readability, whether text covers a face, and KDP trim and AI-disclosure basics. Costs a small Gemini call. Mark the cover approved when you are happy.</p>
        <div className="flex flex-wrap items-center gap-2">
          <TooltipButton className="btn" disabled={checking} onClick={quality}>{checking ? "Checking…" : "Check Cover Quality"}</TooltipButton>
          {approved
            ? <><span className="rounded-full bg-green/20 px-3 py-1 text-sm font-bold text-green">Cover Approved ✓</span><TooltipButton className="btn-alt" onClick={unapprove}>Remove approval</TooltipButton></>
            : <TooltipButton className="btn-alt" onClick={approve}>Mark Cover Approved ✓</TooltipButton>}
        </div>
        {s.approvedSig && !approved && <p className="text-sm text-accent">You changed the cover after approving it, so it needs approving again.</p>}
        {result && (
          <div className="space-y-2 rounded-lg border border-line p-3">
            <p className={`text-sm font-bold ${result.ok ? "text-green" : "text-accent"}`}>{result.ok ? "All checks passed." : "Needs a look."} <span className="font-normal">{result.summary}</span></p>
            <ul className="space-y-1 text-sm">{result.checks.map((c) => <li key={c.name}><b className={c.pass ? "text-green" : "text-accent"}>{c.pass ? "✓" : "✗"} {c.name}:</b> {c.note}</li>)}</ul>
          </div>
        )}
        {!result && s.checkNotes && <p className="text-xs text-muted">Last check ({s.checkedAt ? new Date(s.checkedAt).toLocaleString() : ""}): {s.checkNotes}</p>}
      </section>
      <div className="lg:col-span-2"><StepBanner id="c-export" code="3F" title="Download Final Cover Files" hint="Front, eBook, wrap" /></div>
      <section className="card space-y-3 lg:col-span-2">
        <p className="text-sm text-muted">Do this after the cover is approved in 3E.</p>
        <div className="flex flex-wrap gap-2">
          <TooltipButton className="btn" onClick={printPng}>Download print front PNG ({Math.round(dims.w * 300)}×{Math.round(dims.h * 300)})</TooltipButton>
          <TooltipButton className="btn" onClick={ebookPng}>Download eBook cover PNG</TooltipButton>
          <TooltipButton className="btn-alt" onClick={sendToAplus}>Send Cover to A+ Module 1</TooltipButton>
          <TooltipButton className="btn" onClick={wrapPng}>Download wrap PNG</TooltipButton>
          <TooltipButton className="btn-alt" onClick={wrapPdf}>Download wrap PDF</TooltipButton>
        </div>
      </section>
      </>}
      <div className="lg:col-span-2"><NextStep groups={GROUPS} value={g} onChange={setG} nextStage={onNextStage && { label: "Listing", onClick: onNextStage }} /></div>
    </div>
  );
}
