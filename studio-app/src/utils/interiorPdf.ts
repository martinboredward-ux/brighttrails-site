import { jsPDF } from "jspdf";
import type { Book } from "../types";
import { trimDims } from "./trims";
import { rasterPages } from "./pageRaster";

const blobToDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b); });

/** A print-ready interior PDF (one image per page at 300 dpi) made in the browser from the printable-book HTML. */
export async function buildInteriorPdf(book: Book, html: string, onProgress?: (done: number, total: number) => void): Promise<{ blob: Blob; pages: number }> {
  const { w, h } = trimDims(book.trim);
  const pages = await rasterPages(html, { dpi: 300, quality: 0.88, onProgress });
  if (!pages.length) throw new Error("No pages were found to put in the PDF.");
  const pdf = new jsPDF({ orientation: w > h ? "landscape" : "portrait", unit: "in", format: [w, h], compress: true });
  pdf.setProperties({ title: book.title.trim() });
  for (let i = 0; i < pages.length; i++) {
    if (i > 0) pdf.addPage([w, h], w > h ? "landscape" : "portrait");
    pdf.addImage(await blobToDataUrl(pages[i].blob), "JPEG", 0, 0, w, h, undefined, "FAST");
  }
  return { blob: pdf.output("blob"), pages: pages.length };
}
