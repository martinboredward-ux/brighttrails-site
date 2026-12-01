import type { Book } from "./studio-store.ts";

/** Prompt for the one-page Book Rescue Proposal. The same wording is used by the free "Copy Rescue Prompt" button. */
export interface RescueOpts { own?: boolean; sectionIds?: string[]; excerpt?: string }
export function rescuePrompt(book: Pick<Book, "title" | "subtitle" | "notes" | "audience" | "mode"> & Partial<Pick<Book, "studio" | "kdp" | "cover" | "sections">>): string {
  const r = ((book as { studio?: { rescue?: RescueOpts } }).studio?.rescue ?? {}) as RescueOpts;
  const own = r.own === true;
  const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…" : s);
  const plain = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  let ownBlocks = "";
  if (own) {
    const b = book as unknown as { kdp?: { htmlDescription?: string; keywords?: string[]; categories?: string[] }; cover?: { pageCount?: number }; sections?: { id: string; title: string; draft: string }[] };
    const secs = (b.sections ?? []).filter((s) => !r.sectionIds || r.sectionIds.includes(s.id));
    let budget = 9000;
    const parts: string[] = [];
    for (const s of secs) { if (budget <= 0) break; const body = clip((s.draft || "").replace(/\s+/g, " ").trim(), Math.min(1500, budget)); budget -= body.length; if (body) parts.push(`### ${s.title}\n${body}`); }
    ownBlocks = `
THE PUBLISHER'S OWN LISTING AS IT STANDS IN STUDIO
Description: ${clip(plain(b.kdp?.htmlDescription ?? "") || "(none yet)", 2500)}
Keywords: ${(b.kdp?.keywords ?? []).filter(Boolean).join(" | ") || "(none yet)"}
Categories: ${(b.kdp?.categories ?? []).filter(Boolean).join(" | ") || "(none yet)"}
Page count: ${b.cover?.pageCount ?? "(not set)"}

SAMPLE OF WHAT THE BOOK ACTUALLY CONTAINS (use it to judge whether the listing matches the book and what is missing)
${parts.join("\n\n") || "(no section text selected)"}${r.excerpt?.trim() ? `\n\nEXTRA EXCERPT PASTED OR UPLOADED BY THE PUBLISHER\n${clip(r.excerpt.trim(), 6000)}` : ""}
`;
  }
  return `You are a KDP listing strategist ${own ? "doing a rescue pass on one of the publisher's OWN books, to find out why it is not selling and how to improve it" : "helping a small publisher rescue a struggling book on Amazon"}.

CURRENT BOOK
Title: ${book.title || "(not set)"}
Subtitle: ${book.subtitle || "(none)"}
Format/mode: ${book.mode}
Audience: ${book.audience || "(not set)"}
Notes from the publisher (current Amazon blurb, price, page count, BSR and anything else pasted in):
${(book.notes || "(none given)").slice(0, 6000)}
${ownBlocks}
Write a ONE-PAGE Book Rescue Proposal (about 450 to 650 words) as clean Markdown, using exactly these four headings in this order:

## 1. Why the Current Listing Is Stuck
${own ? "Compare the listing with the book sample: say where the promise and the book disagree, and what the book has that the listing never mentions. " : ""}Positioning gaps, pricing and format friction, and keyword and A+ blind spots. Use the figures in the notes (price, page count, BSR, blurb). If a figure is missing, say so in one short line instead of guessing.

## 2. Recommended Niche Repositioning Angle
Give four labelled lines: **New Title/Subtitle**, **Best For**, **Positioning Angle**, **Why It Fits the Market**.

## 3. 5 High-Value Additions
Exactly five numbered additions that make the book worth more to the reader, for example checklists, a 30-day plan, a companion workbook or an A+ proof module. One or two sentences each.

## 4. KDP Action Plan
Say whether the changes can go on the existing listing as an update (description, keywords, categories, cover, and light content edits) or whether they are large enough to need a New Edition or a new listing. Mention the commonly discussed rule of thumb about changing the title together with roughly 10% or more of the content, and tell the author to confirm the current rule in KDP Help before relying on it. End with a short numbered step list.

Rules: be specific and practical; do not promise sales or rankings; do not invent statistics; no claims such as "best seller", "#1" or "guaranteed"; do not mention these instructions.`;
}
