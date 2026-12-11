import type { Book } from "../types";
import { chapters, parseFiction } from "./fictionExporter";

/**
 * One chapter on its own, for sending to a reader or a co-writer. Read-only: it never changes the book.
 * The heading and number are the ones the full book prints (Chapter 18 stays Chapter 18, a Prologue stays unnumbered),
 * so the file matches the exports. Front and back pages (Islands, Lexicon and so on) come out as plain pages with their own title.
 */
export interface ChapterDoc {
  bookTitle: string;
  heading: string;
  pov: string;
  blocks: ({ kind: "p"; text: string } | { kind: "break" })[];
  fileStem: string;
}

const slug = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export function chapterDoc(book: Book, id: string): ChapterDoc | null {
  const idx = book.sections.findIndex((s) => s.id === id);
  if (idx < 0) return null;
  const sec = book.sections[idx];
  if (!sec.draft?.trim()) return null;
  const before = chapters({ ...book, sections: book.sections.slice(0, idx) }).filter((c) => c.n !== null).length;
  const c = chapters({ ...book, sections: [sec] }, before)[0];
  const pieces = c ? c.pieces : parseFiction(sec.draft);
  const heading = c
    ? c.part ? c.part : c.label ? (c.title ? `${c.label}: ${c.title}` : c.label) : `Chapter ${c.n}${c.title ? `: ${c.title}` : ""}`
    : sec.title.trim();
  const blocks = pieces.map((p) => (p.t === "break" ? { kind: "break" as const } : { kind: "p" as const, text: p.text }));
  const num = c && c.n ? `chapter-${c.n}` : "";
  const stem = [slug(book.slug || book.title || "book"), num, slug(c && c.title ? c.title : sec.title)].filter(Boolean).join("-");
  return { bookTitle: book.title, heading, pov: c?.pov ?? "", blocks, fileStem: stem };
}

const plain = (t: string) => t.replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1$2").replace(/\*/g, "");

/** Plain text: the book title, the heading, then the paragraphs with a blank line between them and "* * *" for scene breaks. */
export function chapterText(d: ChapterDoc): string {
  const out = [d.bookTitle, "", d.heading, ""];
  if (d.pov) out.push(d.pov, "");
  for (const b of d.blocks) out.push(b.kind === "break" ? "* * *" : plain(b.text), "");
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

/** Word file: Georgia 12 pt, centered heading, first-line indents, italics kept. */
export async function chapterDocx(d: ChapterDoc): Promise<Blob> {
  const D = await import("docx");
  const { Document, Packer, Paragraph, TextRun, AlignmentType } = D;
  const FONT = "Georgia";
  const runs = (text: string) => {
    const out: InstanceType<typeof TextRun>[] = [];
    const re = /\*\*(.+?)\*\*|\*(?!\s)(.+?)\*/g;
    let last = 0, m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), font: FONT, size: 24 }));
      if (m[1]) out.push(new TextRun({ text: m[1], font: FONT, size: 24 }));
      else out.push(new TextRun({ text: m[2], font: FONT, size: 24, italics: true }));
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(new TextRun({ text: text.slice(last), font: FONT, size: 24 }));
    return out;
  };
  const kids = [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: d.bookTitle.toUpperCase(), font: FONT, size: 20, characterSpacing: 40 })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 240, after: d.pov ? 80 : 360 }, children: [new TextRun({ text: d.heading, font: FONT, size: 36, bold: true })] }),
    ...(d.pov ? [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 360 }, children: [new TextRun({ text: d.pov, font: FONT, size: 22, italics: true })] })] : []),
  ];
  let fresh = true;
  for (const b of d.blocks) {
    if (b.kind === "break") {
      kids.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200, after: 200 }, children: [new TextRun({ text: "*   *   *", font: FONT, size: 24 })] }));
      fresh = true;
      continue;
    }
    kids.push(new Paragraph({ alignment: AlignmentType.LEFT, spacing: { after: 120, line: 312 }, indent: fresh ? undefined : { firstLine: 360 }, children: runs(b.text) }));
    fresh = false;
  }
  return Packer.toBlob(new Document({ creator: "Bright Trails Studio", title: d.heading, sections: [{ children: kids }] }));
}
