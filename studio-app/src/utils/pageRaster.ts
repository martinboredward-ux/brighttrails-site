import html2canvas from "html2canvas";

export interface RasterPage {
  blob: Blob;
  width: number;
  height: number;
  /** Plain text on the page (for EPUB alt text). */
  text: string;
  /** What kind of page it is, so a Kindle edition can skip print-only pages. */
  kind: "blank" | "coloring" | "matter-print" | "story" | "other";
  label: string;
}

const MATTER_PRINT_ONLY = /\bmatter\b[^"]*\b(bel|draw|fav|how)\b/;

/** Renders every `section.page` of a printable-book HTML string to a JPEG, one at a time, in a hidden frame. */
export async function rasterPages(html: string, opts: { dpi: number; quality: number; onProgress?: (done: number, total: number) => void }): Promise<RasterPage[]> {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-20000px;top:0;width:1400px;height:1400px;border:0;visibility:hidden";
  document.body.appendChild(frame);
  try {
    await new Promise<void>((resolve) => { frame.onload = () => resolve(); frame.srcdoc = html; });
    const doc = frame.contentDocument!;
    // Fonts (the book loads two Google fonts) and every picture must be ready before the first page is drawn.
    try { await doc.fonts.ready; } catch { /* older browsers */ }
    await Promise.all([...doc.images].map((i) => (i.complete ? Promise.resolve() : new Promise<void>((r) => { i.onload = i.onerror = () => r(); }))));
    doc.querySelectorAll(".tip").forEach((n) => n.remove());
    doc.body.style.background = "#fff";
    const style = doc.createElement("style");
    // Kerning off: html2canvas draws text without kerning pairs while the page lays it out with them, which crushes spaces ("NightProcession") and opens gaps ("T HE").
    style.textContent = ".page{margin:0 !important;} html,body{background:#fff !important;} *{font-kerning:none !important;text-rendering:optimizeSpeed !important;}";
    doc.head.appendChild(style);

    const pages = [...doc.querySelectorAll<HTMLElement>("section.page")];
    const out: RasterPage[] = [];
    for (let i = 0; i < pages.length; i++) {
      const el = pages[i];
      const rect = el.getBoundingClientRect();
      const canvas = await html2canvas(el, { scale: opts.dpi / 96, backgroundColor: "#ffffff", logging: false, useCORS: true, width: rect.width, height: rect.height, windowWidth: Math.ceil(rect.width) + 40, windowHeight: Math.ceil(rect.height) + 40 });
      const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Could not draw a page."))), "image/jpeg", opts.quality));
      const cls = el.className, aria = el.getAttribute("aria-label") ?? "";
      const kind: RasterPage["kind"] = /\bblank\b/.test(cls) ? "blank" : /coloring page/i.test(aria) ? "coloring" : MATTER_PRINT_ONLY.test(cls) ? "matter-print" : /sb-story/.test(cls) ? "story" : "other";
      out.push({ blob, width: canvas.width, height: canvas.height, text: (el.textContent ?? "").replace(/\s+/g, " ").trim(), kind, label: aria });
      canvas.width = canvas.height = 0; // release the memory right away
      opts.onProgress?.(i + 1, pages.length);
    }
    return out;
  } finally {
    frame.remove();
  }
}
