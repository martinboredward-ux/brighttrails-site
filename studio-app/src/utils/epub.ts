import { matterSections } from "./fictionExporter";
import { mdBlocksHtml, parseMatterMd } from "./matterMarkdown";
import { customCopyright } from "./copyrightText";
import JSZip from "jszip";
import type { Book } from "../types";
import { rasterPages, type RasterPage } from "./pageRaster";
import { fetchImageBlob } from "../api";
import { blobToImage } from "../imageTools";
import { coverDefaults, renderEbookCover } from "./coverComposer";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const uuid = () => (crypto as Crypto & { randomUUID?: () => string }).randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const modified = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
const pad = (n: number) => String(n).padStart(3, "0");

async function coverBlob(book: Book): Promise<Blob | null> {
  try {
    const cs = coverDefaults(book);
    const art = cs.frontArtId ? await fetchImageBlob(cs.frontArtId).then(blobToImage).catch(() => null) : null;
    return await renderEbookCover(cs, art);
  } catch { return null; }
}

function metadata(book: Book, id: string, extra = "", hasCover = true): string {
  const c = coverDefaults(book);
  const title = (book.title || "").trim().replace(/[:\s]+$/, "");
  return `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:${id}</dc:identifier>
    <dc:title>${esc(title)}</dc:title>
    <dc:creator>${esc(c.author || "Bright Trails Publishing")}</dc:creator>
    <dc:publisher>Bright Trails Publishing</dc:publisher>
    <dc:language>en</dc:language>
    ${book.subtitle?.trim() ? `<dc:description>${esc(book.subtitle.trim())}</dc:description>` : ""}
    <meta property="dcterms:modified">${modified()}</meta>
    ${hasCover ? '<meta name="cover" content="cover-image"/>' : ""}${extra}
  </metadata>`;
}

const CONTAINER = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;

const nav = (title: string, items: { href: string; label: string }[]) => `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><meta charset="utf-8"/><title>${esc(title)}</title></head><body>
<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${items.map((i) => `<li><a href="${i.href}">${esc(i.label)}</a></li>`).join("")}</ol></nav></body></html>`;

const ncx = (id: string, title: string, items: { href: string; label: string }[]) => `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="urn:uuid:${id}"/></head><docTitle><text>${esc(title)}</text></docTitle><navMap>${items.map((i, n) => `<navPoint id="n${n + 1}" playOrder="${n + 1}"><navLabel><text>${esc(i.label)}</text></navLabel><content src="${i.href}"/></navPoint>`).join("")}</navMap></ncx>`;

async function finish(zip: JSZip): Promise<Blob> {
  return zip.generateAsync({ type: "blob", mimeType: "application/epub+zip", compression: "DEFLATE" });
}

/** Fixed-layout Kindle EPUB for picture books: each page is a full-page picture. Print-only pages (blank backs, coloring pages, belongs-to and draw-it pages) are left out. */
export async function buildFixedEpub(book: Book, html: string, onProgress?: (done: number, total: number) => void): Promise<{ blob: Blob; pages: number }> {
  const all: RasterPage[] = await rasterPages(html, { dpi: 192, quality: 0.84, onProgress });
  const kept = all.filter((p) => p.kind !== "blank" && p.kind !== "coloring" && p.kind !== "matter-print");
  if (!kept.length) throw new Error("No pages were found for the Kindle edition.");
  const W = kept[0].width, H = kept[0].height;
  const id = uuid();
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file("META-INF/container.xml", CONTAINER);
  const cover = await coverBlob(book);
  const coverName = cover ? "images/cover.png" : "images/page-001.jpg";
  if (cover) zip.file("OEBPS/images/cover.png", cover);
  zip.file("OEBPS/style.css", `html,body{margin:0;padding:0;background:#fff;}img{display:block;width:${W}px;height:${H}px;}`);
  kept.forEach((p, i) => {
    const n = pad(i + 1);
    zip.file(`OEBPS/images/page-${n}.jpg`, p.blob);
    const alt = (p.text || p.label || `Page ${i + 1}`).slice(0, 300);
    zip.file(`OEBPS/page-${n}.xhtml`, `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><meta charset="utf-8"/><title>Page ${i + 1}</title><meta name="viewport" content="width=${W}, height=${H}"/><link rel="stylesheet" type="text/css" href="style.css"/></head><body><div><img src="images/page-${n}.jpg" alt="${esc(alt)}" width="${W}" height="${H}"/></div></body></html>`);
  });
  const toc = [{ href: "page-001.xhtml", label: book.title.trim().replace(/[:\s]+$/, "") }];
  zip.file("OEBPS/nav.xhtml", nav(book.title, toc));
  zip.file("OEBPS/toc.ncx", ncx(id, book.title, toc));
  const manifest = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    `<item id="css" href="style.css" media-type="text/css"/>`,
    cover ? `<item id="cover-image" href="${coverName}" media-type="image/png" properties="cover-image"/>` : "",
    ...kept.map((_, i) => `<item id="${!cover && i === 0 ? "cover-image" : `img${i + 1}`}" href="images/page-${pad(i + 1)}.jpg" media-type="image/jpeg"${!cover && i === 0 ? ' properties="cover-image"' : ""}/>`),
    ...kept.map((_, i) => `<item id="p${i + 1}" href="page-${pad(i + 1)}.xhtml" media-type="application/xhtml+xml"/>`),
  ].filter(Boolean).join("\n    ");
  const fixed = `
    <meta property="rendition:layout">pre-paginated</meta>
    <meta property="rendition:orientation">auto</meta>
    <meta property="rendition:spread">none</meta>
    <meta name="fixed-layout" content="true"/>
    <meta name="book-type" content="children"/>
    <meta name="original-resolution" content="${W}x${H}"/>
    <meta name="primary-writing-mode" content="horizontal-lr"/>
    <meta name="zero-gutter" content="true"/>
    <meta name="zero-margin" content="true"/>`;
  zip.file("OEBPS/content.opf", `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
  ${metadata(book, id, fixed, true)}
  <manifest>
    ${manifest}
  </manifest>
  <spine toc="ncx">
    ${kept.map((_, i) => `<itemref idref="p${i + 1}" properties="${i % 2 ? "page-spread-right" : "page-spread-left"}"/>`).join("\n    ")}
  </spine>
</package>`);
  return { blob: await finish(zip), pages: kept.length };
}

/** Inline **bold**, *italic* and escaping for one line of draft text. */
const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<em>$2</em>");

function draftToXhtml(text: string): string {
  const out: string[] = [];
  let list: string[] = [], para: string[] = [];
  const flushP = () => { if (para.length) { out.push(`<p>${para.map(inline).join(" ")}</p>`); para = []; } };
  const flushL = () => { if (list.length) { out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join("")}</ul>`); list = []; } };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (!line) { flushP(); flushL(); continue; }
    if (/^((\*|-|_|#)\s*){3,}$/.test(line)) { flushP(); flushL(); out.push(`<p class="center">*&#160;&#160;*&#160;&#160;*</p>`); continue; }
    if (/^\[[A-Z_]+\]$/.test(line)) continue; // tagged storybook markers are not reader text
    if (h) { flushP(); flushL(); const lv = Math.min(h[1].length + 1, 4); out.push(`<h${lv}>${inline(h[2])}</h${lv}>`); continue; }
    const li = line.match(/^[-*•]\s+(.*)$/) ?? line.match(/^\d+[.)]\s+(.*)$/);
    if (li) { flushP(); list.push(li[1]); continue; }
    flushL(); para.push(line);
  }
  flushP(); flushL();
  return out.join("\n");
}

/** Reflowable Kindle EPUB for text-led books (nonfiction guides and workbooks): title page, copyright, then one chapter per section. */
export async function buildReflowableEpub(book: Book): Promise<{ blob: Blob; pages: number }> {
  // Fiction: front and back pages follow their "Appears in" setting (the whole-book Kindle edition leaves out Part One and Part Two only pages) and keep their Markdown headings, bold, lists and tables.
  const allMatter = book.mode === "fiction" ? new Map(matterSections(book, "all").filter((m) => m.id).map((m) => [m.id as string, m])) : new Map<string, ReturnType<typeof matterSections>[number]>();
  const inFull = new Set(book.mode === "fiction" ? matterSections(book, "full").map((m) => m.id) : []);
  const chapters = book.sections.filter((s) => s.draft.trim() && (!allMatter.has(s.id) || inFull.has(s.id)));
  const matterHtml = (s: { id: string; title: string; draft: string }) => {
    const m = allMatter.get(s.id);
    if (!m) return null;
    if (/^\s*<svg[\s>]/i.test(m.draft)) return `<div class="center">${m.draft.trim().replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "").replace(/<\?xml[^>]*\?>/g, "").replace(/<!DOCTYPE[^>]*>/gi, "")}</div>`;
    return mdBlocksHtml(parseMatterMd(m.draft, m.title), { strong: "strong", em: "em", classes: false });
  };
  if (!chapters.length) throw new Error("Draft at least one section first.");
  const id = uuid();
  const title = book.title.trim().replace(/[:\s]+$/, "");
  const c = coverDefaults(book);
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file("META-INF/container.xml", CONTAINER);
  const cover = await coverBlob(book);
  if (cover) zip.file("OEBPS/images/cover.png", cover);
  zip.file("OEBPS/style.css", `body{font-family:serif;line-height:1.5;margin:0 5%;}h1,h2,h3,h4{font-family:sans-serif;line-height:1.2;}h3,h4,h5{page-break-after:avoid;break-after:avoid;}table{border-collapse:collapse;width:100%;font-size:.85em;}th,td{border:1px solid #777;padding:.2em .4em;vertical-align:top;text-align:left;}th{background:#eee;}h1{margin:2em 0 .6em;}p{margin:0 0 .8em;text-align:left;}.center{text-align:center;}.small{font-size:.85em;}`);
  const xhtml = (t: string, body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><meta charset="utf-8"/><title>${esc(t)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>${body}</body></html>`;
  zip.file("OEBPS/title.xhtml", xhtml(title, `<div class="center"><h1>${esc(title)}</h1>${book.subtitle?.trim() ? `<p><em>${esc(book.subtitle.trim())}</em></p>` : ""}<p>${esc(c.author || "")}</p><p class="small">Bright Trails Publishing</p></div>`));
  const mineCp = customCopyright(book, c.author || "Bright Trails Publishing");
  zip.file("OEBPS/copyright.xhtml", xhtml("Copyright", mineCp ? `<div class="small">${mineCp.map((l) => `<p>${esc(l)}</p>`).join("")}</div>` : `<div class="small"><p>Copyright &#169; ${new Date().getFullYear()} ${esc(c.author || "Bright Trails Publishing")}. All rights reserved.</p><p>No part of this book may be reproduced without written permission of the publisher, except for brief quotations in reviews.</p><p>Created with the assistance of AI tools, then reviewed and edited by the author.</p><p>Published by Bright Trails Publishing</p></div>`));
  const toc: { href: string; label: string }[] = [];
  chapters.forEach((s, i) => {
    const body = matterHtml(s) ?? draftToXhtml(s.draft);
    const first = body.match(/^<h[1-4]>(.*?)<\/h[1-4]>/);
    const hasHeading = !!first && first[1].replace(/<[^>]+>/g, "").trim().toLowerCase() === s.title.trim().toLowerCase();
    zip.file(`OEBPS/ch-${pad(i + 1)}.xhtml`, xhtml(s.title, `${hasHeading ? "" : `<h1>${esc(s.title)}</h1>`}\n${body}`));
    toc.push({ href: `ch-${pad(i + 1)}.xhtml`, label: s.title });
  });
  zip.file("OEBPS/nav.xhtml", nav(title, toc));
  zip.file("OEBPS/toc.ncx", ncx(id, title, toc));
  const manifest = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    `<item id="css" href="style.css" media-type="text/css"/>`,
    cover ? `<item id="cover-image" href="images/cover.png" media-type="image/png" properties="cover-image"/>` : "",
    `<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>`,
    `<item id="copy" href="copyright.xhtml" media-type="application/xhtml+xml"/>`,
    ...chapters.map((_, i) => `<item id="c${i + 1}" href="ch-${pad(i + 1)}.xhtml" media-type="application/xhtml+xml"/>`),
  ].filter(Boolean).join("\n    ");
  zip.file("OEBPS/content.opf", `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  ${metadata(book, id, "", !!cover)}
  <manifest>
    ${manifest}
  </manifest>
  <spine toc="ncx">
    <itemref idref="title"/>
    <itemref idref="copy"/>
    ${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join("\n    ")}
  </spine>
</package>`);
  return { blob: await finish(zip), pages: chapters.length };
}
