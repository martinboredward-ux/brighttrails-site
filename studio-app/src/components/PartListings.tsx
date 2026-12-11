import { useState } from "react";
import type { Book } from "../types";
import { checkKeywords } from "../kdpCheck";
import { partInfo, partView, type PartKey } from "../utils/fictionExporter";
import { coverApproved, coverDefaults } from "../utils/coverComposer";
import { TooltipButton } from "./TooltipButton";

export interface PartListing {
  title?: string; subtitle?: string; description?: string; keywords?: string[]; categories?: string[];
  price?: string; isbn?: string; /** Ticked by hand once the printed proof has been checked. */ proofChecked?: boolean;
}
const blank = (): Required<Pick<PartListing, "keywords" | "categories">> => ({ keywords: ["", "", "", "", "", "", ""], categories: ["", "", ""] });
const copy = (t: string) => void navigator.clipboard?.writeText(t);

/** One KDP listing per paperback part, kept apart from the whole-book (Kindle) listing and from the cover. */
export default function PartListings({ book, update }: { book: Book; update: (p: Partial<Book>) => void }) {
  const [part, setPart] = useState<PartKey>("p1");
  if (!partView(book, "p1")) return null;
  const studio = (book.studio ?? {}) as { partListings?: Partial<Record<PartKey, PartListing>>; copyright?: { isbnP1?: string; isbnP2?: string } };
  const all = studio.partListings ?? {};
  const L = all[part] ?? {};
  const info = partInfo(book, part);
  const title = L.title ?? book.title;
  const subtitle = L.subtitle ?? info.subtitle;
  const keywords = L.keywords ?? blank().keywords;
  const categories = L.categories ?? blank().categories;
  const isbn = L.isbn ?? (part === "p1" ? studio.copyright?.isbnP1 : studio.copyright?.isbnP2) ?? "";
  const set = (p: PartListing) => update({ studio: { ...(book.studio ?? {}), partListings: { ...all, [part]: { ...L, ...p } } } } as never);
  const issues = checkKeywords(keywords, title, subtitle);
  const cs = coverDefaults(book, part);
  const full = `${title}${subtitle ? ": " + subtitle : ""}`;
  const checks: [string, boolean][] = [
    ["Title and subtitle filled in", !!title.trim() && !!subtitle.trim()],
    ["Description written", !!(L.description ?? "").trim()],
    ["Seven keyword boxes filled, none over 50 characters", keywords.every((k) => k.trim()) && issues.every((i) => !i.tooLong)],
    ["At least two categories chosen", categories.filter((c) => c.trim()).length >= 2],
    ["Price set", !!(L.price ?? "").trim()],
    ["ISBN entered (or you will let KDP assign a free one)", !!isbn.trim()],
    ["Cover picture added", !!cs.frontArtId],
    ["Cover approved in Cover Studio", coverApproved(cs)],
    ["Printed proof checked (everything stays provisional until then)", !!L.proofChecked],
  ];
  const done = checks.filter(([, ok]) => ok).length;
  return (
    <section className="card space-y-3">
      <h2 className="text-base font-bold text-forest">Part listings (paperback)</h2>
      <p className="hint">The book is split, so each part is its own KDP book with its own listing. The whole-book (Kindle) listing below stays as it is. Covers are made in Cover Studio, Part tabs.</p>
      <div className="flex flex-wrap gap-2">
        {(["p1", "p2"] as PartKey[]).map((k) => (
          <button key={k} type="button" className={`rounded-full px-3 py-1 text-sm font-semibold ${part === k ? "bg-forest text-white" : "btn-alt"}`} onClick={() => setPart(k)}>{k === "p1" ? "Part One" : "Part Two"}</button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label">Title</label><input className="field" value={title} onChange={(e) => set({ title: e.target.value })} /></div>
        <div><label className="label">Subtitle</label><input className="field" value={subtitle} onChange={(e) => set({ subtitle: e.target.value })} /></div>
        <div><label className="label">Price (paperback)</label><input className="field" value={L.price ?? ""} onChange={(e) => set({ price: e.target.value })} placeholder="e.g. 14.99" /></div>
        <div><label className="label">ISBN</label><input className="field" value={isbn} onChange={(e) => set({ isbn: e.target.value })} /></div>
      </div>
      <div>
        <p className="label">Seven keyword boxes</p>
        {keywords.map((k, i) => (
          <div key={i} className="mb-1 flex items-center gap-2">
            <span className="w-5 text-xs text-muted">{i + 1}</span>
            <input className={`field ${issues[i]?.tooLong ? "!border-accent" : ""}`} value={k} onChange={(e) => set({ keywords: keywords.map((x, j) => (j === i ? e.target.value : x)) })} />
            <span className={`w-14 text-right text-xs font-semibold ${issues[i]?.tooLong ? "text-accent" : "text-muted"}`}>{issues[i]?.length ?? 0}/50</span>
          </div>
        ))}
      </div>
      <div>
        <label className="label">Description (HTML)</label>
        <textarea className="field min-h-40 font-mono" value={L.description ?? ""} onChange={(e) => set({ description: e.target.value })} />
        <p className="hint">Keep Part One spoiler-free. Say plainly that it is Part One of two and that Part Two continues the story.</p>
      </div>
      <div>
        <p className="label">Categories</p>
        {categories.map((c, i) => <input key={i} className="field mb-1" value={c} placeholder={`Category ${i + 1}`} onChange={(e) => set({ categories: categories.map((x, j) => (j === i ? e.target.value : x)) })} />)}
      </div>
      <div className="rounded-lg border border-line p-3">
        <p className="text-sm font-bold text-forest">Ready to upload? {done} of {checks.length}</p>
        <ul className="mt-1 space-y-0.5 text-sm">{checks.map(([t, ok]) => <li key={t} className={ok ? "text-green" : "text-muted"}>{ok ? "✓" : "○"} {t}</li>)}</ul>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!L.proofChecked} onChange={(e) => set({ proofChecked: e.target.checked })} /> I have checked the printed proof</label>
      </div>
      <div className="flex flex-wrap gap-2">
        <TooltipButton className="btn-alt" onClick={() => copy(full)}>Copy title and subtitle</TooltipButton>
        <TooltipButton className="btn-alt" onClick={() => copy(keywords.join("\n"))}>Copy keywords</TooltipButton>
        <TooltipButton className="btn-alt" onClick={() => copy(L.description ?? "")}>Copy description</TooltipButton>
      </div>
    </section>
  );
}
