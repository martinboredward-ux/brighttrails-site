import { useState, type RefObject } from "react";
import type { Book } from "../types";
import { TooltipButton } from "./TooltipButton";
import { download, type ExportAssets } from "../exportZip";
import { buildInteriorPdf } from "../utils/interiorPdf";
import { buildFixedEpub, buildReflowableEpub } from "../utils/epub";

interface Props {
  book: Book;
  assets: RefObject<ExportAssets>;
  fail: (e: unknown) => void;
  /** Printable-book HTML with the options currently ticked (used for the print PDF). Omit for text-led books. */
  getPrintHtml?: () => Promise<string>;
  /** Printable-book HTML for the Kindle edition: no backing or filler pages. Omit for text-led books. */
  getEbookHtml?: () => Promise<string>;
}

/** The two files KDP also asks for: a print-ready interior PDF and a Kindle EPUB. Both are made in the browser. */
export default function ExportFormats({ book, assets, fail, getPrintHtml, getEbookHtml }: Props) {
  const [busy, setBusy] = useState<"" | "pdf" | "epub">("");
  const [prog, setProg] = useState("");
  const [msg, setMsg] = useState("");
  const onProgress = (what: string) => (d: number, t: number) => setProg(`${what}: page ${d} of ${t}…`);
  const empty = !book.sections.length;

  const pdf = async () => {
    if (!getPrintHtml) return;
    setBusy("pdf"); setMsg(""); setProg("Preparing the book…");
    try {
      const { blob, pages } = await buildInteriorPdf(book, await getPrintHtml(), onProgress("Drawing the PDF"));
      assets.current.interiorPdf = blob;
      download(`${book.slug}-interior.pdf`, blob);
      setMsg(`Interior PDF made: ${pages} pages at 300 dpi (${(blob.size / 1048576).toFixed(1)} MB). Put ${pages} in Cover Studio, and upload this file to KDP. Text in this PDF is part of the page picture, so it cannot be selected.`);
    } catch (e) { fail(e); } finally { setBusy(""); setProg(""); }
  };

  const epub = async () => {
    setBusy("epub"); setMsg(""); setProg("Preparing the book…");
    try {
      const { blob, pages } = getEbookHtml ? await buildFixedEpub(book, await getEbookHtml(), onProgress("Drawing the Kindle pages")) : await buildReflowableEpub(book);
      assets.current.epub = blob;
      download(`${book.slug}.epub`, blob);
      setMsg(getEbookHtml
        ? `Kindle EPUB made: ${pages} full-page pictures (blank backs, coloring pages and fill-in pages are left out). Upload it in KDP's eBook section, and preview it there before publishing.`
        : `Kindle EPUB made: ${pages} chapters, reflowable text. Preview it in KDP's online previewer before publishing.`);
    } catch (e) { fail(e); } finally { setBusy(""); setProg(""); }
  };

  return (
    <div className="space-y-2 rounded-lg border border-line p-3">
      <p className="label">Also make the files KDP asks for</p>
      <div className="flex flex-wrap items-center gap-3">
        {getPrintHtml && (
          <TooltipButton className="btn" disabled={!!busy || empty} tip="Draws every page at 300 dpi in your browser and saves a print-ready PDF at the book's trim size, using the options ticked above. Takes about a minute." engine="$0 Free" onClick={pdf}>{busy === "pdf" ? "Making PDF…" : "Download Interior PDF"}</TooltipButton>
        )}
        <TooltipButton className="btn" disabled={!!busy || empty} tip={getEbookHtml ? "Makes a fixed-layout Kindle EPUB of the story pages, in your browser. Coloring pages, blank backs and write-in pages are left out." : "Makes a reflowable Kindle EPUB from your drafted sections, in your browser."} engine="$0 Free" onClick={epub}>{busy === "epub" ? "Making EPUB…" : "Download Kindle EPUB"}</TooltipButton>
        {prog && <span className="text-sm text-muted">{prog}</span>}
      </div>
      {msg && <p className="text-sm font-semibold text-forest">{msg}</p>}
      <p className="hint">Both files are saved into the ZIP bundle too (05_Printable_Book) if you make them before pressing Export ZIP.</p>
    </div>
  );
}
