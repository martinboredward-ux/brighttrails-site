import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { PAGE_APPEARS, SECTION_ROLES, type Action, type Book, type GeneratedImage, type ImageAspect, type PageAppears, type RefKind, type Section, type WidgetKind } from "../types";
import { appearsOf } from "../utils/fictionExporter";
import { TEMPLATES } from "../../../netlify/lib/templates";
import { startJob } from "../api";
import { PATTERNS, buildActivityPdf, type ImagePage, type Pattern } from "../activityPdf";
import { fetchImageBlob, copyLibraryToSection } from "../api";
import { blobToImage } from "../imageTools";
import { buildPrintableBook, parseTagged } from "../printableBook";
import { defaultScenePrompt, mascotName } from "../imagePrompts";
import { CLEAN_RULES, formatFor, isTaggedMode } from "../draftFormat";
import { WIDGETS, WIDGET_SETTINGS, RANKS, suggestWidget } from "../utils/activitySvgWidgets";
import { buildDocx, buildPrintInterior } from "../utils/nonfictionExporter";
import DraftEditor from "../components/DraftEditor";
import ChapterWorkbench, { type SaveStatus } from "../components/ChapterWorkbench";
import ImageEngine from "../components/ImageEngine";
import ImageGallery from "../components/ImageGallery";
import UnusedPictures from "../components/UnusedPictures";
import MatchPictures from "../components/MatchPictures";
import BulkSuggestions from "../components/BulkSuggestions";
import { download, type ExportAssets } from "../exportZip";
import AssetDetector from "../components/AssetDetector";
import ArtChecklist from "../components/ArtChecklist";
import WidgetLibrary from "../components/WidgetLibrary";
import BulkUpload from "../components/BulkUpload";
import TabSteps from "../components/TabSteps";
import { useCollapse } from "../components/useCollapse";
import PastePages from "../components/PastePages";
import { estimatePages } from "../utils/checks";
import { novelPages, KDP_MAX_PAGES } from "../utils/novelLayout";
import { useExactPages } from "../utils/pageCount";
import { trimDims } from "../utils/trims";
import StepBanner from "../components/StepBanner";
import PolishPanel from "../components/PolishPanel";
import { ProposalsPanel } from "../components/IntegrityPanel";
import JobStatus from "../components/JobStatus";
import ReservedScan from "../components/ReservedScan";
import PictureCheck from "../components/PictureCheck";
import BookChecks from "../components/BookChecks";
import TemplateSection from "../components/TemplateSection";
import NewModePanel from "../components/NewModePanel";
import { buildTemplateBook } from "../utils/templateBook";
import { addFlag, meta, withSnapshot } from "../utils/studioMeta";
import { fingerprint, verifyAgainst } from "../../../netlify/lib/integrity";
import MatterEditor from "../components/MatterEditor";
import ExportFormats from "../components/ExportFormats";
import { matterOf } from "../utils/matter";
import { useRunJob } from "../hooks/useRunJob";
import { TooltipButton } from "../components/TooltipButton";
import CopyrightEditor from "../components/CopyrightEditor";

interface Props {
  book: Book;
  update: (p: Partial<Book>) => void;
  commit: (p: Partial<Book>) => Promise<void>;
  save: () => Promise<Book | null>;
  setBook: Dispatch<SetStateAction<Book | null>>;
  assets: RefObject<ExportAssets>;
  fail: (e: unknown) => void;
  status?: SaveStatus;
  /** Set by the command palette: open the Chapter Workbench on this section, then call onOpenedChapter. */
  openChapter?: string;
  onOpenedChapter?: () => void;
  /** Which part of the classic builder to show. When the parent gives it, the parent draws the switch. */
  group?: BuilderGroup;
  /** Lets the section buttons at the bottom move the parent's switch, and the last one carry on to the Cover stage. */
  onGroup?: (g: BuilderGroup) => void;
  onNextStage?: () => void;
}

export type BuilderGroup = "plan" | "pages" | "checks";
export const BUILDER_GROUPS: { id: BuilderGroup; label: string; hint: string }[] = [
  { id: "plan", label: "Plan", hint: "Outline and Style Bible, draft pages, front and back matter" },
  { id: "pages", label: "Art & pages", hint: "Missing art, page pictures, sections, book images" },
  { id: "checks", label: "Checks & export", hint: "Free checks, proofread and polish, export, page counts" },
];

export default function Tab2Builder({ book, update, commit, save, setBook, assets, fail, status, openChapter, onOpenedChapter, group: groupProp, onGroup, onNextStage }: Props) {
  const [groupState, setGroupState] = useState<BuilderGroup>("plan");
  const g = groupProp ?? groupState;
  const [secOpen, setSecOpen] = useCollapse("sections-list", false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [imgOpen, setImgOpen] = useCollapse("book-images", false);
  const gi = BUILDER_GROUPS.findIndex((x) => x.id === g);
  const nextGroup = BUILDER_GROUPS[gi + 1];
  const nextName = nextGroup ? nextGroup.label : "Cover";
  const goNext = () => {
    if (nextGroup) { (onGroup ?? setGroupState)(nextGroup.id); document.getElementById("studio-main")?.scrollTo?.({ top: 0 }); window.scrollTo?.({ top: 0 }); }
    else onNextStage?.();
  };
  const [wb, setWb] = useState<string | null>(null);
  useEffect(() => { if (openChapter) { setWb(openChapter); onOpenedChapter?.(); } }, [openChapter]); // eslint-disable-line react-hooks/exhaustive-deps
  const [model, setModel] = useState<"haiku" | "sonnet">("haiku");
  const [pattern, setPattern] = useState<Pattern>("dotted");
  const [pages, setPages] = useState(26);
  const [blank, setBlank] = useState(true);
  const [pdfTitle, setPdfTitle] = useState("");
  const [pdfMsg, setPdfMsg] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [pins, setPins] = useState<Record<string, string[]>>({});
  const pin = (sid: string, id: string) => setPins((p) => ({ ...p, [sid]: [...new Set([...(p[sid] ?? []), id])] }));
  const [copied, setCopied] = useState("");
  const running = book.jobStatus === "running";
  const [pdfPick, setPdfPick] = useState<Set<string>>(new Set());
  const [pdfBusy, setPdfBusy] = useState(false);
  const [htmlBusy, setHtmlBusy] = useState(false);
  // Export choices are saved with the book, so they survive a reload or switching books.
  const eo = meta(book).exportOpts ?? {};
  const setEo = (p: NonNullable<typeof eo>) => void commit({ studio: { ...meta(book), exportOpts: { ...eo, ...p } } });
  const backing = eo.backing ?? false;
  const copyrightPage = eo.copyrightPage ?? true;
  const evenPages = eo.evenPages ?? true;
  const setBacking = (v: boolean) => setEo({ backing: v });
  const setCopyrightPage = (v: boolean) => setEo({ copyrightPage: v });
  const setEvenPages = (v: boolean) => setEo({ evenPages: v });
  const [htmlMsg, setHtmlMsg] = useState("");
  const [preview, setPreview] = useState<{ title: string; html: string } | null>(null);
  const [previewBusy, setPreviewBusy] = useState("");
  /** Shows one page exactly as the printed book will, from the text as it is right now (no save, no export). */
  const previewPage = async (id: string, title: string) => {
    setPreviewBusy(id);
    try { setPreview({ title, html: await buildTemplateBook(book, { onlySectionId: id, copyrightPage, evenPages }) }); } catch (e) { fail(e); } finally { setPreviewBusy(""); }
  };
  const doodleLayout = eo.doodleLayout ?? "inline";
  const picLayout = eo.pictureLayout ?? (book.mode === "storybook" ? "inline" : "page");
  const setDoodleLayout = (v: "inline" | "page") => setEo({ doodleLayout: v });
  const setPicLayout = (v: "page" | "inline") => setEo({ pictureLayout: v });
  const exactPages = useExactPages(book, { copyrightPage, backingPages: backing, evenPages, pictureLayout: picLayout, doodleLayout });
  const makeHtml = async () => {
    setHtmlBusy(true);
    try {
      const html = await buildPrintableBook(book, { backingPages: backing, pictureLayout: picLayout, doodleLayout, copyrightPage, evenPages });
      setHtmlMsg(`This printable book has ${(html.match(/<section class="page/g) ?? []).length} pages. Put that number in Cover Studio so the spine is right.`);
      download(`${book.slug}-printable-book.html`, new Blob([html], { type: "text/html" }));
    } catch (e) { fail(e); } finally { setHtmlBusy(false); }
  };

  // New pictures arrive from the server (already saved there), so they are added without marking the book unsaved.
  /** Gallery picture -> page picture. Library items are copied; every other picture is moved, so no duplicate appears. */
  const placeFromGallery = async (img: GeneratedImage, sectionId: string) => {
    const inLib = (book.characters ?? []).some((c) => c.id === img.id);
    const blob = await fetchImageBlob(img.id);
    const bmp = await createImageBitmap(blob);
    const r = bmp.width / bmp.height; bmp.close();
    const shape: ImageAspect = r > 1.15 ? "landscape" : r < 0.87 ? "portrait" : "square";
    const placed = await copyLibraryToSection(book.id, sectionId, img.id, img.prompt.slice(0, 40), shape, img.stylePreset, img.slot, !inLib);
    addImage(placed);
    const n = (book.sections ?? []).findIndex((s) => s.id === sectionId) + 1;
    return `Now the picture on page ${n}.`;
  };
  const addImage = (img: GeneratedImage) => {
    setBook((b) => (b ? { ...b, images: [...b.images.filter((i) => i.id !== img.id), img] } : b));
    if (img.stylePreset === "coloring") setPdfPick((s) => new Set(s).add(img.id));
  };
  const toggleLibrary = (id: string, kind: RefKind, inLibrary: boolean) => {
    const lib = book.characters ?? [];
    if (inLibrary) { void commit({ characters: lib.filter((c) => c.id !== id), characterRefId: "" }); return; }
    const name = (window.prompt(kind === "character" ? "Character name (for example Mika)" : kind === "badge" ? "Badge name (for example Compass Badge)" : "Name (for example Lighthouse)") ?? "").trim();
    if (!name) return;
    void commit({ characters: [...lib, { id, name: name.slice(0, 40), kind }], characterRefId: "" });
  };
  const removeImage = (id: string) => {
    setBook((b) => (b ? { ...b, images: b.images.filter((i) => i.id !== id), characters: (b.characters ?? []).filter((c) => c.id !== id) } : b));
    setPdfPick((s) => { const n = new Set(s); n.delete(id); return n; });
  };
  const togglePick = (id: string) => setPdfPick((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const [moreN, setMoreN] = useState(10);
  // Locked chapters: ask once per chapter (per visit) before the author's own edits go in.
  const lockEditOk = useRef<Set<string>>(new Set());
  const editDraft = (sec: Book["sections"][number], v: string) => {
    if (sec.locked && !lockEditOk.current.has(sec.id)) {
      if (!window.confirm(`"${sec.title}" is locked (approved). Edit it anyway?\n\nAfterwards Tab 6 will show it as changed; press "Accept current text" there to approve the new version, or restore an earlier one from a restore point.`)) return;
      lockEditOk.current.add(sec.id);
    }
    setSection(sec.id, { draft: v });
  };
  const run = async (action: Action, sectionId?: string, onlyEmpty?: boolean, count?: number) => {
    // Approved (locked) chapters are never rewritten by AI (the server enforces this too; this answers at once).
    const tgt = sectionId ? book.sections.find((x) => x.id === sectionId) : undefined;
    if (tgt?.locked && ["draft_section", "shorten_section", "split_section"].includes(action)) { alert(`"${tgt.title}" is locked. Press Unlock on the section first if you really want the AI to change it.`); return; }
    // Save a restore point before anything that replaces existing text.
    // Revision mode: a redraft of a drafted section is held for approval (nothing is replaced); turn it off in Review #2.
    const propose = action === "draft_section" && !!tgt?.draft.trim() && meta(book).reviewFirst !== false;
    if (action === "draft_section" && tgt?.draft.trim() && !propose) await commit({ studio: withSnapshot(book, `Before redrafting "${tgt.title}"`) });
    else if ((action === "draft_all" && onlyEmpty === false) || (action === "generate_outline" && book.sections.length)) await commit({ studio: withSnapshot(book, action === "draft_all" ? "Before redrafting all sections" : "Before generating a new outline") });
    const saved = await save();
    if (!saved) return;
    try {
      setBook((b) => (b ? { ...b, jobStatus: "running", jobAction: action, jobError: "" } : b));
      await startJob({ bookId: book.id, action, sectionId, model, onlyEmpty, count, ...(propose ? { propose: true } : {}) });
    } catch (e) {
      setBook((b) => (b ? { ...b, jobStatus: "error", jobError: e instanceof Error ? e.message : "Could not start" } : b));
      fail(e);
    }
  };

  const runJob = useRunJob({ book, save, setBook, fail, commit });
  const run2 = (a: Action) => runJob(a, { model });
  const tagged = isTaggedMode(book.mode);
  const untagged = book.sections.filter((s) => s.draft.trim() && !parseTagged(s.draft)).length;
  const empty = book.sections.filter((s) => !["coloring", "template", "cutout", "picture"].includes(String(s.kind)) && !s.draft.trim()).length;
  const draftAll = () => {
    if (!book.sections.length) return;
    let onlyEmpty = true;
    const done = book.sections.length - empty;
    // The safe choice comes first: with some pages already drafted, OK only fills the empty ones. Redrafting everything is a separate, explicit question.
    if (empty > 0 && empty < book.sections.length) {
      const fillEmpty = confirm(`${done} section${done === 1 ? " is" : "s are"} already drafted and ${empty} ${empty === 1 ? "is" : "are"} still empty.\n\nOK = draft only the ${empty} empty section${empty === 1 ? "" : "s"} (your existing drafts are not touched).\nCancel = choose something else.`);
      if (!fillEmpty) {
        if (!confirm(`Redraft ALL ${book.sections.length} sections?\n\nThis REPLACES every existing draft, including ones you edited by hand. A restore point is saved first (Tools > Restore points).\n\nOK = redraft everything. Cancel = do nothing.`)) return;
        onlyEmpty = false;
      }
    } else if (empty === 0) {
      if (!confirm(`Every section already has a draft${untagged ? ` (${untagged} in the older format that the printable book cannot fill in)` : ""}.\n\nRedraft ALL ${book.sections.length} sections? This REPLACES every existing draft, including ones you edited by hand. A restore point is saved first.\n\nOK = redraft everything. Cancel = do nothing.`)) return;
      onlyEmpty = false;
    }
    void run("draft_all", undefined, onlyEmpty);
  };
  const manuscript = book.sections.map((s) => `## ${s.title}\n${s.draft || s.summary}`).join("\n\n");
  const hybridPrompt = (kind: "outline" | "section" | "review", s?: { title: string; summary: string }) => {
    const head = `Book: ${book.title}${book.subtitle ? `: ${book.subtitle}` : ""}\nMode: ${book.mode}\nAudience: ${book.audience}\nTrim size: ${book.trim}\nNotes: ${book.notes}\n\nStyle Bible:\n${book.styleBible || "(none yet)"}\n`;
    if (kind === "outline") return `${head}\nCreate a style bible (200-400 words) and 8-16 sections with 1-3 sentence summaries for this book. Return Markdown.`;
    if (kind === "review") return `${head}\nManuscript:\n${manuscript}\n\nGive a developmental review: what works, structure and pacing, continuity, audience fit, and a prioritized fix list (max 10).`;
    return `${head}\nWrite the content for this section, keeping to the style bible.\nSection: ${s?.title}\nSummary: ${s?.summary}${tagged ? `\n\n${formatFor(book.mode)}\n\n${CLEAN_RULES}` : ""}`;
  };
  const copy = async (id: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied(""), 1500); } catch { /* clipboard blocked */ }
  };

  const makePdf = async () => {
    setPdfBusy(true);
    try {
      const chosen = book.images.filter((i) => pdfPick.has(i.id));
      if (pattern === "images" && !chosen.length) { setPdfMsg("Tick at least one picture under Book images first."); return; }
      const imagePages: ImagePage[] = [];
      for (const img of chosen) {
        const blob = await fetchImageBlob(img.id);
        const el = await blobToImage(blob);
        const dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error("Could not read a picture")); r.readAsDataURL(blob); });
        imagePages.push({ dataUrl, format: blob.type === "image/jpeg" ? "JPEG" : "PNG", w: el.naturalWidth, h: el.naturalHeight });
      }
      const blob = buildActivityPdf({ pattern, pages, blankReverse: blank, title: pdfTitle, trim: book.trim }, imagePages);
      assets.current.pdf = blob;
      const patternPages = pattern === "images" ? 0 : pages;
      const total = (patternPages + imagePages.length) * (blank ? 2 : 1);
      setPdfMsg(`Built ${patternPages + imagePages.length} activity page${patternPages + imagePages.length === 1 ? "" : "s"}${imagePages.length ? ` (${imagePages.length} from your pictures)` : ""}${blank ? `, ${total} pages with blank reverses` : ""}.`);
      download(`${book.slug}-${pattern}-interior.pdf`, blob);
    } catch (e) { fail(e); } finally { setPdfBusy(false); }
  };

  /** Reorders one section to a new index. Gamebook links use page ids, so nothing else needs rewriting. */
  const moveSection = (id: string, to: number) => {
    const from = book.sections.findIndex((x) => x.id === id);
    if (from < 0 || to < 0 || to >= book.sections.length || from === to) return;
    const next = [...book.sections];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it);
    update({ sections: next });
  };
  const newMode = book.mode === "planner" || book.mode === "tracing" || book.mode === "gamebook";
  const presetFor = (sec: Book["sections"][number]) => (sec.kind === "cutout" ? "cutout" : sec.kind === "picture" ? "planner" : sec.kind === "coloring" && book.mode !== "planner" ? "coloring" : book.mode === "planner" ? "planner" : book.mode === "tracing" ? "library_bw" : book.mode === "activity" ? "coloring" : "storybook") as import("../types").StylePreset;
  const [tplBusy, setTplBusy] = useState(false);
  const [pickSecs, setPickSecs] = useState<string[]>([]);
  const lastPick = useRef<number>(-1);
  useEffect(() => { setPickSecs([]); lastPick.current = -1; }, [book.id]);
  /** Tick or untick one page; Shift-click ticks every page between this one and the last one ticked. */
  const togglePickSec = (i: number, shift: boolean) => {
    const id = book.sections[i].id;
    const on = !pickSecs.includes(id);
    let ids = [id];
    if (shift && lastPick.current >= 0) { const [lo, hi] = [Math.min(lastPick.current, i), Math.max(lastPick.current, i)]; ids = book.sections.slice(lo, hi + 1).map((x) => x.id); }
    setPickSecs((p) => (on ? [...new Set([...p, ...ids])] : p.filter((x) => !ids.includes(x))));
    lastPick.current = i;
  };
  const removePicked = () => {
    const gone = book.sections.filter((x) => pickSecs.includes(x.id));
    if (!gone.length) return;
    const locked = gone.filter((x) => x.locked).length, words = gone.filter((x) => x.draft.trim() || Object.values(x.data ?? {}).some((v) => String(v).trim())).length;
    const msg = `Remove ${gone.length} page${gone.length === 1 ? "" : "s"}?\n\n${gone.slice(0, 12).map((x) => "• " + x.title).join("\n")}${gone.length > 12 ? `\n…and ${gone.length - 12} more` : ""}\n\n${words ? `${words} of them already have words. ` : ""}${locked ? `${locked} are locked (approved). ` : ""}A restore point is saved first, so you can bring them back from Launch > Toolbox > Restore points.`;
    if (!window.confirm(msg)) return;
    update({ studio: withSnapshot(book, `Before removing ${gone.length} page${gone.length === 1 ? "" : "s"}`), sections: book.sections.filter((x) => !pickSecs.includes(x.id)) });
    setPickSecs([]); lastPick.current = -1;
  };
  const makeTemplateHtml = async () => {
    setTplBusy(true);
    try {
      const html = await buildTemplateBook(book, { copyrightPage, evenPages });
      setHtmlMsg(`This printable book has ${(html.match(/<section class="page/g) ?? []).length} pages. Put that number in Cover Studio so the spine is right.`);
      download(`${book.slug}-printable-book.html`, new Blob([html], { type: "text/html" }));
    } catch (e) { fail(e); } finally { setTplBusy(false); }
  };
  const flag = (sid: string, title: string) => {
    const note = (window.prompt(`Note for Claude about "${title}"`) ?? "").trim();
    if (note) void commit({ studio: addFlag(book, sid, title, note) });
  };

  const setSection = (id: string, patch: Partial<Book["sections"][number]>) =>
    update({ sections: book.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) });

  return (
    <div className="space-y-4">
      {preview && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={`Preview: ${preview.title}`} onClick={() => setPreview(null)}>
          <div className="w-full max-w-[880px] rounded-lg bg-white p-3" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between gap-2 text-sm">
              <b className="text-forest">Preview: {preview.title}</b>
              <button type="button" className="btn-alt !px-3 !py-1" autoFocus onClick={() => setPreview(null)}>Close</button>
            </div>
            <iframe title={`Preview of ${preview.title}`} srcDoc={preview.html} className="block w-full border border-line" style={{ height: "11.4in" }} />
            <p className="mt-2 text-xs text-muted">This is how the page prints, from the text as it is now. Hidden notes (title, ids, illustration, map notes) should not appear here.</p>
          </div>
        </div>
      )}
      {groupProp === undefined && (
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Book Builder sections">
          {BUILDER_GROUPS.map((x) => <TooltipButton key={x.id} onClick={() => setGroupState(x.id)} title={x.hint} className={`whitespace-nowrap rounded-lg px-3 py-1 text-sm font-semibold ${g === x.id ? "bg-forest/15" : "hover:bg-forest/10"}`}>{x.label}</TooltipButton>)}
        </div>
      )}
      <TabSteps prefix="2" title="Tab 2 order: work down this list, then go to tab 3" last={`When this section is done, go to ${nextName}.`} steps={[
        { label: "Outline & Style Bible", hint: "Pick the model, then Generate outline (needs tab 1 done)", target: "b-outline", code: "2A", group: "plan", done: book.sections.length > 0 },
        { label: "Draft the pages", hint: "Draft all sections, or use the book-type page builders", target: "b-draft", code: "2B", group: "plan", done: book.sections.some((x) => x.draft.trim() || (x.data && Object.keys(x.data).length > 0)) },
        ...(newMode ? [] : [{ label: "Front & back matter pages", hint: "Dedication, about the author, more books, review request", target: "b-matter", code: "2C", group: "plan", done: Object.values(matterOf(book)).some((v) => String(v).trim()) }]),
        { label: "Art needed & Library check", hint: "Missing asset detector and the Art checklist", target: "b-assets", code: "2D", group: "pages", done: book.images.length > 0 },
        { label: "Page pictures", hint: "Pictures for each page, or Upload many pictures", target: "b-pictures", code: "2E", group: "pages", done: book.sections.length > 0 && book.sections.every((x) => book.images.some((i) => i.sectionId === x.id)) },
        { label: "Free checks & preview", hint: "Fix every red item (no AI)", target: "b-checks", code: "2F", group: "checks" },
        { label: "Proofread & polish", hint: "Run Review #2, tick fixes, apply", target: "b-polish", code: "2G", group: "checks", done: !!book.review.trim() },
        { label: "Export the printable book", hint: "Then print to PDF for KDP", target: "b-export", code: "2H", group: "checks" },
      ].filter((x) => (x as { group?: string }).group === g)} />

      {g === "plan" && <>
      <StepBanner code="2A" title="Outline &amp; Style Bible" hint="Generate the outline, or copy the prompt for free" id="b-outline" />
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-base font-bold text-forest">Outline &amp; Style Bible</h2>
          <label className="ml-auto flex items-center gap-2 text-sm">
            Claude model
            <select className="field !w-auto" value={model} onChange={(e) => setModel(e.target.value as "haiku" | "sonnet")}>
              <option value="haiku">Haiku 5.5 (lowest cost)</option>
              <option value="sonnet">Sonnet 5.5 (better writing)</option>
            </select>
          </label>
        </div>
        <p className="text-xs text-muted">Outline uses Gemini Flash and builds from your reviewed Notes + Style Bible. Section drafts, polish and workbook extraction use the Claude model you pick. These run on Netlify AI Gateway and use Netlify credits. The “copy prompt” buttons cost nothing: paste into your Claude or Gemini web chat.</p>
        <div className="flex flex-wrap gap-2">
          <TooltipButton className="btn" disabled={running} onClick={() => { const attached = book.images.filter((i) => book.sections.some((x) => x.id === i.sectionId)).length; if (book.sections.length && !confirm(`Generating a new outline replaces all ${book.sections.length} pages${attached ? ` and unattaches the ${attached} picture${attached === 1 ? "" : "s"} on them (they stay in Book images and can be put back with "Suggest matches")` : ""}. Continue?`)) return; run("generate_outline"); }}>Generate outline + style bible</TooltipButton>
          <TooltipButton className="btn-alt" onClick={() => copy("outline", hybridPrompt("outline"))}>{copied === "outline" ? "Copied" : "$0 copy outline prompt"}</TooltipButton>
        </div>
        <JobStatus book={book} only={["generate_outline"]} />
      </section>


      <StepBanner code="2B" title="Draft Pages" hint="Draft all sections, or use your book-type page builders" id="b-draft" />
      <section className="card space-y-3">
        <div className="flex flex-wrap gap-2">
          <TooltipButton className="btn" disabled={running || !book.sections.length} onClick={draftAll}>Draft all sections</TooltipButton>
          {book.mode === "nonfiction" && <TooltipButton className="btn" disabled={running || !book.sections.length} onClick={() => run("extract_workbook")}>Extract companion workbook</TooltipButton>}
        </div>
        <p className="hint">Drafts use the Claude model you picked in 2A. For tracing, planner and gamebook books, add the pages with the page builders below first, then draft them.</p>
        <JobStatus book={book} only={["draft_section", "draft_all", "extract_workbook"]} />
      </section>

      {newMode && <NewModePanel book={book} update={update} commit={commit} run={(a) => run2(a)} />}

      {!newMode && <StepBanner code="2C" title="Front &amp; Back Matter Pages" hint="Belongs-to page, dedication, about the author, more books, review request" id="b-matter" />}
      {!newMode && <MatterEditor book={book} update={update} commit={commit} />}

      </>}
      {g === "pages" && <>
      <StepBanner code="2D" title="Art Needed &amp; Library Check" hint="Missing asset detector and Art checklist" id="b-assets" />
      <div><AssetDetector book={book} commit={commit} fail={fail} pins={pins} onPin={pin} /></div>

      <ArtChecklist book={book} commit={commit} fail={fail} onDone={addImage} />

      <ReservedScan book={book} />
      {book.mode === "activity" && <WidgetLibrary book={book} />}

      <StepBanner code="2E" title="Page Pictures" hint="Add pictures to each page" id="b-pictures" />
      <div><BulkUpload book={book} onDone={addImage} fail={fail} /></div>

      <ProposalsPanel book={book} commit={commit} />

      <section id="b-sections" className="card space-y-3">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => setSecOpen(!secOpen)} aria-expanded={secOpen} className="flex items-center gap-2 text-left"><span aria-hidden className="inline-block w-4 text-forest">{secOpen ? "▾" : "▸"}</span><h2 className="text-base font-bold text-forest">Sections ({book.sections.length})</h2>{!secOpen && book.sections.length > 0 && <span className="text-xs text-muted">{book.sections.filter((x) => x.draft.trim()).length} drafted · click to {secOpen ? "collapse" : "expand"}</span>}</button>
          <div className="flex flex-wrap items-center gap-2">
            {book.sections.length > 0 && status && <TooltipButton className="btn" tip="One screen for editing chapters: the chapter list, a full-height draft with Find and Replace, Edit, Save and lock, and restore points." onClick={() => setWb("")}>Open Chapter Workbench</TooltipButton>}
            {book.mode !== "tracing" && book.mode !== "planner" && book.sections.length > 0 && (
              <>
                <select className="field !w-auto !py-1" value={moreN} onChange={(e) => setMoreN(Number(e.target.value))} aria-label="How many pages to add">
                  {[5, 10, 15, 20].map((n) => <option key={n} value={n}>{n} pages</option>)}
                </select>
                <TooltipButton className="btn" disabled={running} tip="Asks the AI for new pages that continue the book (for a gamebook: whole new quests with map, gates, detours and a victory). Added at the end; your existing pages are not changed." onClick={() => void run("extend_outline", undefined, undefined, moreN)}>Add {moreN} more pages with AI</TooltipButton>
              </>
            )}
            {(book.mode === "fiction" || book.mode === "nonfiction") && <TooltipButton className="btn-alt" disabled={running} tip="Paste Markdown (a glossary, island pages, a map as SVG) and add it as new pages with a Page role and Appears in. Existing sections are not changed." onClick={() => { setPasteOpen(true); setSecOpen(true); }}>Add pages from text</TooltipButton>}
            <TooltipButton className="btn-alt" disabled={running} onClick={() => update({ sections: [...book.sections, { id: `s${Date.now().toString(36)}`, title: "New section", summary: "", draft: "" }] })}>+ Add section</TooltipButton>
          </div>
        </div>
        {pasteOpen && <PastePages book={book} update={update} onClose={() => setPasteOpen(false)} />}
        {secOpen && !book.sections.length && <p className="text-sm text-muted">No sections yet. Generate an outline or add sections by hand.</p>}
        {secOpen && book.sections.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-2 text-sm">
            <span className="font-semibold text-forest">Select pages</span>
            <TooltipButton className="btn-alt !px-2 !py-1" tip="Tick every page in the list." onClick={() => setPickSecs(book.sections.map((x) => x.id))}>Select all</TooltipButton>
            <TooltipButton className="btn-alt !px-2 !py-1" tip="Tick every page that has no words yet (nothing drafted or filled)." onClick={() => setPickSecs(book.sections.filter((x) => !x.draft.trim() && !Object.values(x.data ?? {}).some((v) => String(v).trim()) && x.kind !== "cutout" && x.kind !== "picture").map((x) => x.id))}>Select empty pages</TooltipButton>
            <TooltipButton className="btn-alt !px-2 !py-1" disabled={!pickSecs.length} tip="Untick everything." onClick={() => { setPickSecs([]); lastPick.current = -1; }}>Clear</TooltipButton>
            <TooltipButton className="btn !px-3 !py-1" disabled={running || !pickSecs.length} tip="Remove every ticked page after one confirmation. A restore point is saved first." onClick={removePicked}>Remove selected ({pickSecs.length})</TooltipButton>
            <span className="text-xs text-muted">Tip: hold Shift while ticking to select a whole range.</span>
          </div>
        )}
        {secOpen && <ul className="space-y-2">
          {book.sections.map((s, i) => (
            <li key={s.id} className="rounded-lg border border-line">
              <div className="flex flex-wrap items-center gap-2 p-2">
                {book.sections.length > 1 && <input type="checkbox" className="h-5 w-5 shrink-0" aria-label={`Select page ${i + 1}: ${s.title}`} checked={pickSecs.includes(s.id)} onChange={() => undefined} onClick={(e) => togglePickSec(i, e.shiftKey)} />}
                <button type="button" className="flex-1 text-left text-sm font-semibold" onClick={() => setOpen(open === s.id ? null : s.id)}>
                  {i + 1}. {s.title} {s.draft ? <span className="text-xs font-normal text-green">· drafted</span> : null}
                  {s.role && <span className="ml-1 rounded bg-sun/30 px-1.5 text-xs font-normal">{SECTION_ROLES.find((r) => r.id === s.role)?.label} · {PAGE_APPEARS.find((x) => x.id === appearsOf(s.role, s.appears))?.label}</span>}
                </button>
                {status && s.draft.trim() && <TooltipButton className="btn-alt !px-2 !py-1" tip="Open this chapter in the Chapter Workbench." onClick={() => setWb(s.id)}>Workbench</TooltipButton>}
                <TooltipButton className="btn-alt !px-2 !py-1" disabled={running || i === 0} tip="Move this page up one place. Links use page ids, so they keep working." onClick={() => moveSection(s.id, i - 1)}>↑</TooltipButton>
                <TooltipButton className="btn-alt !px-2 !py-1" disabled={running || i === book.sections.length - 1} tip="Move this page down one place." onClick={() => moveSection(s.id, i + 1)}>↓</TooltipButton>
                <TooltipButton className="btn-alt !px-2 !py-1" disabled={running} tip="Move this page to a page number you type (e.g. 10). Page numbers and the map update; links use ids so they keep working." onClick={() => { const v = window.prompt(`Move “${s.title}” to which page number (1-${book.sections.length})?`, String(i + 1)); const n = Math.round(Number(v)); if (v && n >= 1 && n <= book.sections.length) moveSection(s.id, n - 1); }}>Move to…</TooltipButton>
                {s.draft.trim() && (
                  <TooltipButton
                    className={`btn-alt !px-2 !py-1 ${s.locked ? "!border-green !text-green" : ""}`}
                    tip={s.locked ? (s.lockFp && !verifyAgainst(s.draft, s.lockFp).ok ? "Locked, but the text differs from the approved version. Click to unlock." : "Approved and locked: AI jobs skip this chapter. Click to unlock.") : "Approve this chapter: AI jobs will never rewrite it, and Studio remembers its word count and checksum so any change shows in Tab 6."}
                    onClick={() => { lockEditOk.current.delete(s.id); setSection(s.id, s.locked ? { locked: false, lockFp: undefined } : { locked: true, lockFp: fingerprint(s.draft) }); }}
                  >{s.locked ? (s.lockFp && !verifyAgainst(s.draft, s.lockFp).ok ? "🔒 edited" : "🔒 Locked") : "Lock"}</TooltipButton>
                )}
                <TooltipButton className="btn-alt !px-3 !py-1" disabled={running || s.kind === "coloring" || s.kind === "cutout" || s.kind === "picture" || !!s.tpl} tip={s.kind === "coloring" || s.kind === "cutout" ? "A picture-only page has no text to draft." : s.tpl ? "Template pages are written with Fill the words with AI." : undefined} onClick={() => run("draft_section", s.id)}>Draft</TooltipButton>
                {book.mode === "planner" && !s.tpl && s.kind !== "cutout" && s.kind !== "picture" && (s.draft.match(/\S+/g) ?? []).length > 300 && (
                  <>
                    <TooltipButton className="btn !px-3 !py-1" disabled={running} tip={`${(s.draft.match(/\S+/g) ?? []).length} words: more than one printed page holds (about 300). Rewrites it to fit one page.`} onClick={() => run("shorten_section", s.id)}>Shorten to fit</TooltipButton>
                    <TooltipButton className="btn-alt !px-3 !py-1" disabled={running} tip="Splits this long section into page-sized sections, keeping the content." onClick={() => { if (window.confirm("Split this section into several page-sized sections? The original is replaced (a restore point is saved first).")) void run("split_section", s.id); }}>Split into pages</TooltipButton>
                  </>
                )}
                <TooltipButton className="btn-alt !px-3 !py-1" onClick={() => copy(s.id, hybridPrompt("section", s))}>{copied === s.id ? "Copied" : "$0 prompt"}</TooltipButton>
                <TooltipButton className="text-xs underline" onClick={() => flag(s.id, s.title)}>Flag for Claude</TooltipButton>
                <TooltipButton className="text-xs text-accent underline" disabled={running} onClick={() => { if (s.locked && !window.confirm(`"${s.title}" is a locked (approved) chapter. Remove it anyway?`)) return; update({ sections: book.sections.filter((x) => x.id !== s.id) }); }}>Remove</TooltipButton>
              </div>
              {open === s.id && (
                <div className="space-y-2 border-t border-line p-3">
                  <input className="field" value={s.title} readOnly={running} onChange={(e) => setSection(s.id, { title: e.target.value })} />
                  {(book.mode === "fiction" || book.mode === "nonfiction") && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="text-xs text-muted">Page role
                        <select className="field mt-1" disabled={running} value={s.role ?? ""} onChange={(e) => setSection(s.id, { role: (e.target.value || undefined) as Section["role"], ...(e.target.value === "" ? { appears: undefined } : {}) })}>
                          {SECTION_ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                        </select>
                        <span className="mt-0.5 block">{SECTION_ROLES.find((r) => r.id === (s.role ?? ""))?.hint}. A page with a role is never numbered as a chapter.</span>
                      </label>
                      {s.role && (
                        <label className="text-xs text-muted">Appears in
                          <select className="field mt-1" disabled={running} value={appearsOf(s.role, s.appears)} onChange={(e) => setSection(s.id, { appears: e.target.value as PageAppears })}>
                            {PAGE_APPEARS.map((a2) => <option key={a2.id} value={a2.id}>{a2.label}</option>)}
                          </select>
                          <span className="mt-0.5 block">The complete Kindle edition omits any page that is not set to appear in the whole book.</span>
                        </label>
                      )}
                      {s.role && (
                        <label className="text-xs text-muted">Start a new printed page at each heading
                          <select className="field mt-1" disabled={running} value={s.breakOn ?? ""} onChange={(e) => setSection(s.id, { breakOn: (e.target.value || undefined) as Section["breakOn"] })}>
                            <option value="">No (one continuous page flow)</option>
                            <option value="h2">Each ## heading (for example one island per page)</option>
                            <option value="h3">Each ### heading</option>
                            <option value="h1">Each # heading</option>
                            <option value="h4">Each #### heading</option>
                          </select>
                          <span className="mt-0.5 block">The first heading stays with the page title, so there is no title-only page. You can also type [page] on a line of its own to break anywhere. Print and Word only; Kindle text reflows.</span>
                        </label>
                      )}
                    </div>
                  )}
                  {newMode && <button type="button" className="btn-alt !px-3 !py-1 text-sm" disabled={previewBusy === s.id} onClick={() => void previewPage(s.id, s.title)}>{previewBusy === s.id ? "Building preview…" : "Preview this page"}</button>}
                  {book.mode === "gamebook" && <p className="text-xs text-muted">Page id for links: <code className="rounded bg-forest/10 px-1">{s.id}</code> (or write [GO: {s.title}] in another page to send the reader here).</p>}
                  {(book.mode === "planner" || book.mode === "gamebook") && (
                    <label className="text-xs text-muted">Page type
                      <select className="field mt-1 !w-auto" value={s.kind ?? ""} onChange={(e) => setSection(s.id, { kind: (e.target.value || undefined) as Book["sections"][number]["kind"] })}>
                        <option value="">{book.mode === "planner" ? "Written page" : "Normal page"}</option>
                        {book.mode === "planner" && <><option value="written">Written page + its picture (picture above the text)</option><option value="template">Template page (drawn by Studio)</option><option value="picture">Full-page picture (finished page art, printed alone)</option><option value="cutout">Cut-out sheet (picture only, blank back)</option></>}
                        {book.mode === "gamebook" && <option value="detour">Detour page (caution-tape border)</option>}
                      </select>
                    </label>
                  )}
                  {book.mode === "planner" && s.kind === "template" && (
                    <label className="text-xs text-muted">Template (the page Studio draws)
                      <select className="field mt-1 !w-auto" value={s.tpl ?? ""} disabled={running} onChange={(e) => setSection(s.id, { tpl: e.target.value || undefined })}>
                        <option value="">Choose a template…</option>
                        {TEMPLATES.filter((t) => t.modes.includes("planner")).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                      </select>
                      {!s.tpl && <span className="mt-0.5 block">Pick one to see its word boxes. Until you do, this page prints as plain text.</span>}
                    </label>
                  )}
                  {s.tpl && <TemplateSection s={s} locked={running} onChange={(p) => setSection(s.id, p)} onFill={() => void run("fill_template", s.id)} />}
                  {!newMode && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.kind === "coloring"} onChange={(e) => setSection(s.id, { kind: e.target.checked ? "coloring" : undefined })} /> Coloring page: picture only, no text (a blank back is added)</label>}
                  {book.mode === "activity" && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="text-xs text-muted">Activity widget (worksheet page)
                        <select className="field mt-1" value={s.widget ?? "wordbank"} onChange={(e) => setSection(s.id, { widget: e.target.value as WidgetKind })}>
                          {WIDGETS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                        </select>
                        {(() => {
                          const cfg = WIDGET_SETTINGS[s.widget ?? "wordbank"];
                          if (!cfg) return null;
                          const idx = book.sections.findIndex((x) => x.id === s.id);
                          return (
                            <span className="mt-1 flex flex-wrap items-center gap-2">
                              {cfg.count && <>{cfg.count.label}
                                <input type="number" min={cfg.count.min} max={cfg.count.max} className="field !w-20" title="Leave blank and Studio chooses the number for you." value={s.widgetCount ?? ""} placeholder="auto" onChange={(e) => setSection(s.id, { widgetCount: e.target.value ? Math.max(cfg.count!.min, Math.min(cfg.count!.max, Number(e.target.value))) : undefined })} /></>}
                              {cfg.seed && <>Drawing number
                                <input type="number" min={0} max={999} className="field !w-20" title="Each number gives a different drawing. Blank keeps the one chosen from the page position. Once you pick a number, this page keeps its drawing even if pages move." value={s.widgetSeed ?? ""} placeholder={String(idx)} onChange={(e) => setSection(s.id, { widgetSeed: e.target.value === "" ? undefined : Math.max(0, Math.min(999, Math.round(Number(e.target.value)))) })} />
                                <button type="button" className="underline" title="Try the next drawing" onClick={() => setSection(s.id, { widgetSeed: ((s.widgetSeed ?? idx) + 1) % 1000 })}>Different drawing</button></>}
                              {["tracing", "mapgrid", "steps"].includes(s.widget ?? "") && <span>The answer goes into the Answer Key.</span>}
                            </span>
                          );
                        })()}
                        {(() => {
                          const sug = suggestWidget(s);
                          if (!sug || (s.widget ?? "wordbank") === sug) return null;
                          const label = WIDGETS.find((w) => w.id === sug)?.label ?? sug;
                          return <span className="mt-1 flex items-center gap-2 text-accent">This page's text asks for: {label}. <button type="button" className="underline" onClick={() => setSection(s.id, { widget: sug })}>Use it</button></span>;
                        })()}
                      </label>
                      <label className="text-xs text-muted">Rank badge (corner stamp)
                        <select className="field mt-1" value={s.rank ?? 0} onChange={(e) => setSection(s.id, { rank: Number(e.target.value) as 0 | 1 | 2 | 3 })}>
                          {RANKS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                        </select>
                      </label>
                    </div>
                  )}
                  {book.mode === "activity" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!s.skipPassport} onChange={(e) => setSection(s.id, { skipPassport: e.target.checked })} /> Leave this page out of the Explorer Passport and Answer Key (for a certificate page)</label>}
                  {book.mode === "activity" && <label className="block text-xs text-muted">Corner prop for this page group (top-left; the rank badge stays top-right)
                    <select className="field mt-1" value={s.propId ?? ""} onChange={(e) => setSection(s.id, { propId: e.target.value })}>
                      <option value="">Use the book's corner prop</option>
                      <option value="none">No prop on this section</option>
                      {(book.characters ?? []).filter((c) => c.kind === "prop").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </label>}
                  {book.mode === "activity" && <label className="block text-xs text-muted">Bonus doodle answer (printed in the Answer Key)<input className="field mt-1" value={s.doodleAnswer ?? ""} readOnly={running} onChange={(e) => setSection(s.id, { doodleAnswer: e.target.value })} placeholder="e.g. compass" /></label>}
                  {book.mode === "fiction" && <label className="block text-xs text-muted">Viewpoint (printed under the chapter number, e.g. Teresa; leave blank to read it from a summary that starts "POV Teresa.")<input className="field mt-1" value={s.pov ?? ""} readOnly={running} onChange={(e) => setSection(s.id, { pov: e.target.value })} placeholder="Teresa" /></label>}
                  <textarea className="field min-h-16" value={s.summary} readOnly={running} onChange={(e) => setSection(s.id, { summary: e.target.value })} placeholder="Summary" />
                  {!s.tpl && s.kind !== "cutout" && s.kind !== "picture" && <DraftEditor className="field min-h-48 w-full font-mono" value={s.draft} readOnly={running} onChange={(v) => editDraft(s, v)} placeholder="Draft spec (paste from your web chat or let the Draft button write it)" />}
                  <details className="rounded-lg border border-line p-2"><summary className="cursor-pointer text-sm font-bold text-forest">Pictures for this section ({book.images.filter((i) => i.sectionId === s.id).length}) <span className="text-xs font-normal text-muted">click to open or close</span></summary><div className="space-y-2 pt-2">
                  <ImageEngine key={`${s.id}:${defaultScenePrompt(s, mascotName(book), book.mode)}`} book={book} sectionId={s.id} initialPrompt={defaultScenePrompt(s, mascotName(book), book.mode)} defaultAspect={book.trim === "8.5x8.5" ? "square" : book.mode === "activity" || newMode ? "portrait" : "landscape"} defaultPreset={presetFor(s)} onDone={addImage} fail={fail} commit={commit} pinned={pins[s.id]} />
                  <ImageGallery book={book} images={book.images.filter((i) => i.sectionId === s.id)} selected={pdfPick} onToggle={togglePick} onCharacter={toggleLibrary} onRemoved={removeImage} fail={fail} />
                  <PictureCheck book={book} sectionId={s.id} fail={fail} /></div></details>
                </div>
              )}
            </li>
          ))}
        </ul>}
      </section>

      <section className="card space-y-3">
        <button type="button" onClick={() => setImgOpen(!imgOpen)} aria-expanded={imgOpen} className="flex items-center gap-2 text-left"><span aria-hidden className="inline-block w-4 text-forest">{imgOpen ? "▾" : "▸"}</span><h2 className="text-base font-bold text-forest">Book images ({book.images.length})</h2></button>
        {imgOpen && <>
        <p className="hint">Every picture you generate is kept here, saved separately from the book text. Pick a character reference for Nano Banana, tick pictures for the PDF, or download them.</p>
        <ImageGallery book={book} images={book.images} selected={pdfPick} onToggle={togglePick} onCharacter={toggleLibrary} onRemoved={removeImage} onPlace={placeFromGallery} fail={fail} />
        <BulkSuggestions book={book} update={update} />
        <MatchPictures book={book} place={placeFromGallery} fail={fail} />
        <UnusedPictures book={book} onRemoved={removeImage} fail={fail} />
        </>}
      </section>

      </>}
      {g === "checks" && <>
      <StepBanner code="2F" title="Free Checks &amp; Preview" hint="No AI. Fix every red item" id="b-checks" />
      <div><BookChecks book={book} /></div>

      <StepBanner code="2G" title="Proofread &amp; Polish" hint="Review #2, tick fixes, apply" id="b-polish" />
      <div className="flex flex-wrap gap-2">
        <TooltipButton className="btn-alt" disabled={!book.sections.length} onClick={() => copy("review", hybridPrompt("review"))}>{copied === "review" ? "Copied" : "$0 copy review prompt"}</TooltipButton>
      </div>
      <div><PolishPanel book={book} update={update} commit={commit} run={(a) => run2(a)} /></div>

      <StepBanner code="2H" title="Export Printable Book" hint="Export, then scroll every page" id="b-export" />
      <section className="card flex flex-wrap items-center gap-3">
        <span className="rounded-lg bg-sun px-4 py-2 text-lg font-extrabold text-onsun">Interior pages: {exactPages ?? estimatePages(book, { copyrightPage, backingPages: backing, evenPages })}</span>
        <span className="text-sm text-muted">{exactPages ? "Counted from the real printable book with the options below. " : "A close estimate. "}It sets the spine width. Cover Studio currently says {(book.cover as { pageCount?: number } | undefined)?.pageCount ?? "not set"}.</span>
        {exactPages !== undefined && (book.cover as { pageCount?: number } | undefined)?.pageCount !== exactPages && (
          <TooltipButton className="btn" tip="Puts this page count into Cover Studio so the spine width is right." onClick={() => void commit({ cover: { ...(book.cover as object), pageCount: exactPages } as Book["cover"] })}>Use {exactPages} as the cover page count</TooltipButton>
        )}
      </section>
      {(book.mode === "nonfiction" || book.mode === "fiction") && (
        <section className="card space-y-3">
          <h2 className="text-base font-bold text-forest">Manuscript exports <span className="text-xs font-normal text-green">· runs in your browser, $0</span></h2>
          <p className="hint">{book.mode === "fiction" ? "Both exports are set like a novel (chapter openings, scene breaks, running heads, page numbers) from your drafted chapters, with a title page and copyright page. Sections with no draft are left out; a section titled \"Part One\" with no draft prints as a part page." : "Both exports use your chapters and the Companion Workbook, with a title page, copyright page and contents."} The print interior uses the trim size from tab 1 ({book.trim.replace("x", " × ")} in).</p>
          {book.mode === "fiction" && (() => {
            const here = novelPages(book);
            const alt = (["5.5x8.5", "6x9"] as const).filter((t) => t !== book.trim).map((t) => ({ t, n: novelPages(book, t) }));
            const over = (n: number) => n > KDP_MAX_PAGES;
            return (
              <div className="rounded-lg border border-green/30 p-3 text-sm space-y-1">
                <div className="font-bold">Printed pages, counted from the real layout ({here.words.toLocaleString()} words, {book.trim.replace("x", " × ")} in)</div>
                <div>Print Interior (.HTML to PDF): <b>{here.print}</b> pages (about {here.wordsPerPagePrint} words a page){over(here.print) ? <span className="text-red-600"> · over KDP's {KDP_MAX_PAGES}-page limit</span> : null}</div>
                <div>Word (.DOCX): <b>{here.word}</b> pages (about {here.wordsPerPageWord} words a page){over(here.word) ? <span className="text-red-600"> · over KDP's {KDP_MAX_PAGES}-page limit</span> : null}</div>
                {alt.map(({ t, n }) => <div key={t} className="text-muted">At {t.replace("x", " × ")} in: Print Interior {n.print}, Word {n.word}</div>)}
                <div className="hint">The two exports are set differently, so they give different page counts. Use the count of the file you upload to KDP, and make the cover after that file is final. The Print Interior count has been checked against a real 872-page PDF (Studio counted 868). The Word count is a model that has not been checked against a real Word PDF, so treat it as rough. The real PDF's own page count is the final word, and it sets the spine.</div>
              </div>
            );
          })()}
          <div className="flex flex-wrap gap-2">
            <TooltipButton className="btn" disabled={!book.sections.length || htmlBusy} onClick={async () => { try { setHtmlBusy(true); download(`${book.slug}.docx`, await buildDocx(book)); } catch (e) { fail(e); } finally { setHtmlBusy(false); } }}>Export Word (.DOCX)</TooltipButton>
            <TooltipButton className="btn" disabled={!book.sections.length} onClick={() => { try { download(`${book.slug}-print-interior.html`, new Blob([buildPrintInterior(book)], { type: "text/html" })); } catch (e) { fail(e); } }}>Export Print Interior (.HTML)</TooltipButton>
          </div>
          {book.mode === "fiction" && (
            <div className="space-y-1">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={eo.seriesLine ?? false} onChange={(e) => setEo({ seriesLine: e.target.checked })} /> Print the series line on the title page{book.seriesName?.trim() ? ` (${book.seriesName.trim()}${(meta(book) as { seriesNo?: string }).seriesNo ? " \u2014 Book " + (meta(book) as { seriesNo?: string }).seriesNo : ""})` : " (set the Series name on tab 1 first)"}</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={eo.toc ?? false} onChange={(e) => setEo({ toc: e.target.checked })} /> Print a table of contents (chapter titles, no page numbers) after the dedication and before any map</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={eo.storyOnRight ?? false} onChange={(e) => setEo({ storyOnRight: e.target.checked })} /> Start the contents and the story (Prologue or Chapter 1) on a right-hand page; blank pages are added where needed (Print Interior only)</label>
              <label className="flex flex-wrap items-center gap-2 text-sm">Map page size (percent of the page, 50 to 100, default 100 = fills the page)
                <input type="number" step="5" min="50" max="100" className="field !w-20" value={eo.mapScale ?? 100} onChange={(e) => { const v = parseFloat(e.target.value); if (!isNaN(v) && v >= 50 && v <= 100) setEo({ mapScale: v }); }} />
              </label>
              <CopyrightEditor book={book} update={update} split={!!(book.studio as { splitAfter?: string } | undefined)?.splitAfter} />
              <label className="flex flex-wrap items-center gap-2 text-sm">Act divider top offset (inches, recommended 1.5)
                <input type="number" step="0.1" min="0" max="4" className="field !w-20" value={eo.actTop ?? 1.5} onChange={(e) => { const v = parseFloat(e.target.value); if (!isNaN(v) && v >= 0 && v <= 4) setEo({ actTop: v }); }} />
                <button type="button" className="underline text-xs" onClick={() => setEo({ actTop: 1.5 })}>Reset to 1.5</button>
              </label>
            </div>
          )}
          <ExportFormats book={book} assets={assets} fail={fail} />
          <p className="hint">Print interior: open the HTML in Chrome or Edge, press Ctrl+P, Save as PDF, and set the paper size to your trim size. Page numbers and running headers appear in recent Chrome and Edge.</p>
        </section>
      )}

      {(book.mode === "activity" || book.mode === "storybook") && (
        <section className="card space-y-3">
          <h2 className="text-base font-bold text-forest">Printable book ({trimDims(book.trim).w} × {trimDims(book.trim).h} in HTML)</h2>
          <p className="hint">Turns your drafted sections and their pictures into a title page, then a story page and an activity page for each section. {book.sections.length ? `${book.sections.length} section${book.sections.length === 1 ? "" : "s"} ready.` : "Add sections first."}</p>
          <label className="flex items-center gap-2 text-sm">Picture size
            <select className="field !w-auto" value={picLayout} onChange={(e) => setPicLayout(e.target.value as "page" | "inline")}>
              <option value="page">Large: full page for each picture</option>
              <option value="inline">Small: picture shares the story page</option>
            </select>
          </label>
          {book.mode === "activity" && (
            <label className="flex items-center gap-2 text-sm">Bonus doodle
              <select className="field !w-auto" value={doodleLayout} onChange={(e) => setDoodleLayout(e.target.value as "inline" | "page")}>
                <option value="inline">Small box at the bottom of the worksheet</option>
                <option value="page">Large: its own full page after the worksheet</option>
              </select>
            </label>
          )}
          {book.mode === "activity" && (
            <label className="flex items-center gap-2 text-sm">Corner prop (top-left of every section page; a section can override it)
              <select className="field !w-auto" value={book.cornerPropId} onChange={(e) => update({ cornerPropId: e.target.value })}>
                <option value="">None</option>
                {(book.characters ?? []).filter((c) => c.kind === "prop").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {!(book.characters ?? []).some((c) => c.kind === "prop") && <span className="hint">Add a Type: Prop item (for example a Compass Rose) to the Library on tab 1.</span>}
            </label>
          )}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={copyrightPage} onChange={(e) => setCopyrightPage(e.target.checked)} /> Add a copyright page after the title page</label>
          {copyrightPage && <CopyrightEditor book={book} update={update} split={false} />}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={evenPages} onChange={(e) => setEvenPages(e.target.checked)} /> Add one blank page at the end if the page count would be odd</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={backing} onChange={(e) => setBacking(e.target.checked)} /> Insert a blank backing page after every page (stops marker bleed-through)</label>
          {(untagged > 0 || empty > 0) && <p className="rounded-lg bg-sun/30 px-3 py-2 text-sm text-forest">{empty > 0 ? `${empty} section${empty === 1 ? " has" : "s have"} no draft yet. ` : ""}{untagged > 0 ? `${untagged} section${untagged === 1 ? " is" : "s are"} in the older draft format, so some boxes would print empty. ` : ""}Use “Draft all sections” above to fill them in.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <TooltipButton className="btn" onClick={makeHtml} disabled={htmlBusy || !book.sections.length}>{htmlBusy ? "Building…" : "Export Printable Book (.HTML)"}</TooltipButton>
            {htmlMsg && <span className="text-sm font-semibold text-forest">{htmlMsg}</span>}
            <span className="hint">Open the downloaded HTML in Chrome/Edge and press Ctrl+P → Save as PDF (Margins: None, Background graphics ON, Size: {trimDims(book.trim).w === 8.5 && trimDims(book.trim).h === 11 ? "Letter" : `custom ${trimDims(book.trim).w} × ${trimDims(book.trim).h} in`}) for a print-ready KDP interior!</span>
          </div>
        <ExportFormats book={book} assets={assets} fail={fail}
            getPrintHtml={() => buildPrintableBook(book, { backingPages: backing, pictureLayout: picLayout, doodleLayout, copyrightPage, evenPages })}
            getEbookHtml={() => buildPrintableBook(book, { backingPages: false, pictureLayout: picLayout, doodleLayout, copyrightPage, evenPages: false })} />
        </section>
      )}

      {newMode && (
        <section className="card space-y-3">
          <h2 className="text-base font-bold text-forest">Printable book (full color HTML, {book.trim.replace("x", " × ")} in)</h2>
          <p className="hint">Builds the title page, copyright page, your front matter, every page and your back matter at the trim size. Open the file in Chrome or Edge, press Ctrl+P, Save as PDF, Margins None, Background graphics ON.</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={copyrightPage} onChange={(e) => setCopyrightPage(e.target.checked)} /> Add a copyright page</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={evenPages} onChange={(e) => setEvenPages(e.target.checked)} /> Add one blank page at the end if the page count would be odd</label>
          <div className="flex flex-wrap items-center gap-3">
            <TooltipButton className="btn" onClick={makeTemplateHtml} disabled={tplBusy || !book.sections.length}>{tplBusy ? "Building…" : "Export Printable Book (.HTML)"}</TooltipButton>
            {htmlMsg && <span className="text-sm font-semibold text-forest">{htmlMsg}</span>}
          </div>
        <ExportFormats book={book} assets={assets} fail={fail}
            getPrintHtml={() => buildTemplateBook(book, { copyrightPage, evenPages })}
            getEbookHtml={() => buildTemplateBook(book, { copyrightPage, evenPages: false })} />
        </section>
      )}

      {book.mode === "activity" && (
        <section className="card space-y-3">
          <h2 className="text-base font-bold text-forest">Vector Activity PDF generator <span className="text-xs font-normal text-green">· runs in your browser, $0</span></h2>
          <div className="grid gap-3 md:grid-cols-4">
            <div className="md:col-span-2">
              <label className="label">Page type</label>
              <select className="field" value={pattern} onChange={(e) => setPattern(e.target.value as Pattern)}>
                {PATTERNS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
              <p className="mt-1 text-xs text-muted">{PATTERNS.find((p) => p.id === pattern)?.note}</p>
            </div>
            <div>
              <label className="label">Activity pages</label>
              <input type="number" min={1} max={200} className="field" value={pages} onChange={(e) => setPages(Number(e.target.value) || 1)} />
            </div>
            <div>
              <label className="label">Heading (optional)</label>
              <input className="field" value={pdfTitle} onChange={(e) => setPdfTitle(e.target.value)} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={blank} onChange={(e) => setBlank(e.target.checked)} />
            Insert a blank reverse page after every activity page (stops marker bleed-through)
          </label>
          <div className="flex items-center gap-3">
            <TooltipButton className="btn" onClick={makePdf} disabled={pdfBusy}>{pdfBusy ? "Building…" : "Build 8.5 × 11 in PDF"}</TooltipButton>
            {pdfMsg && <span className="text-xs text-green">{pdfMsg} Included in the ZIP export.</span>}
          </div>
          <p className="text-xs text-muted">KDP needs at least 24 pages, an even page count works best, and the interior must be 8.5 × 11 in without bleed. Add your own cover and run KDP’s previewer before ordering a proof.</p>
        </section>
      )}
      </>}
      {wb !== null && status && <ChapterWorkbench book={book} update={update} commit={commit} save={save} status={status} startId={wb || undefined} onClose={() => setWb(null)} />}
      {(nextGroup || onNextStage) && (
        <div className="flex justify-end">
          <TooltipButton className="btn" onClick={goNext} title={nextGroup ? nextGroup.hint : "Go on to the Cover stage"}>Next: {nextName} →</TooltipButton>
        </div>
      )}
    </div>
  );
}
