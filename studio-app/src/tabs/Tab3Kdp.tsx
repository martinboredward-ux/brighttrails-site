import TabSteps from "../components/TabSteps";
import StepBanner from "../components/StepBanner";
import GroupBar from "../components/GroupBar";
import NextStep, { type StepGroup } from "../components/NextStep";
import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { Book, KdpPackage } from "../types";
import { generateKdp, generateRescueAudit } from "../api";
import { rescuePrompt } from "../rescuePrompt";
import { lineOf } from "../utils/lines";
import { checkKeywords } from "../kdpCheck";
import { TooltipButton } from "../components/TooltipButton";
import { withSnapshot, meta } from "../utils/studioMeta";
import { listingCheck } from "../utils/listingCheck";
import PartListings from "../components/PartListings";

interface Props {
  /** Carries on to the next stage when the last section is done. */
  onNextStage?: () => void;
  book: Book;
  update: (p: Partial<Book>) => void;
  save: () => Promise<Book | null>;
  setBook: Dispatch<SetStateAction<Book | null>>;
  fail: (e: unknown) => void;
}

const EMPTY: KdpPackage = {
  titleIdeas: [],
  htmlDescription: "",
  keywords: ["", "", "", "", "", "", ""],
  categories: ["", "", ""],
  isLowContent: false,
  aPlusModules: [
    { size: "970x600", headline: "", body: "" },
    { size: "970x300", headline: "", body: "" },
    { size: "300x300", headline: "", body: "" },
  ],
};

const ALLOWED = /^(b|i|br|p|ul|li|h4)$/i;

/** Preview only: keep the KDP-safe tags, drop their attributes and everything else. */
function previewHtml(html: string): string {
  return html.replace(/<\/?([a-z0-9]+)(\s[^>]*)?>/gi, (m, tag: string) =>
    ALLOWED.test(tag) ? (m.startsWith("</") ? `</${tag.toLowerCase()}>` : `<${tag.toLowerCase()}>`) : "",
  );
}

const GROUPS: StepGroup<"pkg" | "words" | "check">[] = [{ id: "pkg", label: "Package & title", hint: "Generate the KDP package, choose title and subtitle" }, { id: "words", label: "Keywords & description", hint: "Seven keyword boxes and the HTML description" }, { id: "check", label: "Categories & check", hint: "Categories, AI disclosure, listing vs book check" }];

export default function Tab3Kdp({ book, update, save, setBook, fail, onNextStage }: Props) {
  const [g, setG] = useState<"pkg" | "words" | "check">("pkg");
  const [busy, setBusy] = useState(false);
  const [rescueBusy, setRescueBusy] = useState(false);
  const [rescueMsg, setRescueMsg] = useState("");
  const [unlock, setUnlock] = useState(false);
  const [titleMsg, setTitleMsg] = useState("");
  const rs = meta(book).rescue ?? {};
  const setRs = (p: Partial<NonNullable<ReturnType<typeof meta>["rescue"]>>) => update({ studio: { ...meta(book), rescue: { ...rs, ...p } } });
  const pickedIds = rs.sectionIds ?? book.sections.slice(0, 3).map((s) => s.id);
  const togglePicked = (id: string) => setRs({ sectionIds: pickedIds.includes(id) ? pickedIds.filter((x) => x !== id) : [...pickedIds, id] });
  const readExcerpt = async (f?: File) => {
    if (!f) return;
    if (!/\.(txt|md|markdown|html?|csv)$/i.test(f.name) && !f.type.startsWith("text/")) { setRescueMsg("Upload a text file (.txt, .md or .html), or paste the passage into the box. Word and PDF files are not read here."); return; }
    const text = (await f.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    setRs({ excerpt: text.slice(0, 6000) });
    setRescueMsg(`Read ${Math.min(text.length, 6000)} characters from ${f.name}${text.length > 6000 ? " (only the first 6,000 are used)" : ""}.`);
  };
  const kdp = book.kdp ?? EMPTY;
  const set = (patch: Partial<KdpPackage>) => update({ kdp: { ...kdp, ...patch } });

  const issues = useMemo(() => checkKeywords(kdp.keywords, book.title, book.subtitle), [kdp.keywords, book.title, book.subtitle]);
  const badTags = useMemo(() => {
    const found = new Set<string>();
    for (const m of kdp.htmlDescription.matchAll(/<\/?([a-z0-9]+)/gi)) if (!ALLOWED.test(m[1])) found.add(m[1].toLowerCase());
    return [...found];
  }, [kdp.htmlDescription]);

  /** "Title: Subtitle" ideas split on the first colon or dash so title and subtitle can be taken separately. */
  const splitIdea = (idea: string): { title: string; subtitle: string } => {
    const m = idea.match(/^(.+?)\s*(?::|\s[–—-]\s)\s*(.+)$/);
    return m ? { title: m[1].trim(), subtitle: m[2].trim() } : { title: idea.trim(), subtitle: "" };
  };
  const applyTitle = (idea: string, part: "both" | "title" | "subtitle") => {
    const sp = splitIdea(idea);
    const nextTitle = part === "subtitle" ? book.title : sp.title;
    const nextSub = part === "title" ? book.subtitle : part === "subtitle" ? (sp.subtitle || sp.title) : sp.subtitle;
    if (nextTitle === book.title && nextSub === book.subtitle) { setTitleMsg("That is already your title and subtitle."); return; }
    if (!confirm(`Change the book to:\n\nTitle: ${nextTitle}\nSubtitle: ${nextSub || "(none)"}\n\nA restore point of the current title is saved first. Continue?`)) return;
    const c = book.cover ?? {};
    // Cover text follows the book unless it was typed separately; only move it when it matched the old wording.
    const cover = { ...c, ...(c.title === undefined || c.title === book.title ? { title: nextTitle } : {}), ...(c.subtitle === undefined || c.subtitle === book.subtitle ? { subtitle: nextSub } : {}) };
    update({ title: nextTitle, subtitle: nextSub, cover, studio: withSnapshot(book, `Before title change (was "${book.title}")`) });
    setUnlock(false);
    setTitleMsg(`Title changed. A restore point "Before title change" was saved (Tab 1 restore points). Press Save to keep it, then re-check the keywords, the cover (it needs to be approved again) and the A+ wording.`);
  };

  const generate = async () => {
    if (book.kdp && !confirm("Replace the current KDP package with a new AI draft?")) return;
    setBusy(true);
    try {
      const saved = await save();
      if (!saved) return;
      const next = await generateKdp(book.id);
      setBook((b) => (b ? { ...b, kdp: next } : b));
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const rescue = async () => {
    if (book.rescueAudit.trim() && !confirm("Replace the current Book Rescue Audit with a new AI draft?")) return;
    setRescueBusy(true);
    setRescueMsg("");
    try {
      const saved = await save();
      if (!saved) return;
      const text = await generateRescueAudit(book.id);
      setBook((b) => (b ? { ...b, rescueAudit: text } : b));
    } catch (e) { fail(e); } finally { setRescueBusy(false); }
  };

  const copyText = async (text: string, msg: string) => {
    try { await navigator.clipboard.writeText(text); setRescueMsg(msg); } catch { setRescueMsg("Your browser blocked copying. Select the text and copy it by hand."); }
  };

  const copyPrompt = async () => {
    const text = `Create an Amazon KDP listing for: ${book.title}${book.subtitle ? `: ${book.subtitle}` : ""}. Mode: ${book.mode}. Audience: ${book.audience}. Notes: ${book.notes}.\nReturn: 3 title ideas; an HTML description using only <b>, <i>, <br>, <p>, <ul>, <li>, <h4>; exactly 7 keyword boxes (each 44 to 50 characters, filled as close to 50 as possible with 6 to 8 different search words or phrases; no word may appear in more than one box; no words already in the title or subtitle; no brand names); 3 categories; whether it is low-content (coloring, tracing, activity books, storybooks and workbooks are not); 3 A+ content modules (970x600, 970x300, 300x300) with headline and body and none of: free, bonus, affordable, cheap, discount, sale, buy now, order now, add to cart, best seller, #1, guarantee, new, latest, review, 5 star.`;
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard blocked */ }
  };

  return (
    <div className="space-y-4">
      <p className="rounded-lg border border-line bg-surface p-2 text-sm"><b>KDP series fields:</b> Series title = {book.seriesName?.trim() || "(not set; tab 1)"}{(book.studio as { seriesNo?: string } | undefined)?.seriesNo ? `, book ${(book.studio as { seriesNo?: string }).seriesNo}` : ""}. Collection = {lineOf(book)?.name ?? "(not set; tab 1)"}. The collection is a brand label on the cover and pages; only the series title goes in KDP's Series box.</p>
      <GroupBar label="Listing sections" value={g} onChange={setG} groups={GROUPS} />
      <TabSteps prefix="4" title="Tab 4 order: work down this list, then go to tab 5" steps={[
        { label: "Generate the KDP package", hint: "The button below (reads tabs 1 and 2)", target: "k-generate", code: "4A", group: "pkg", done: !!book.kdp },
        { label: "Choose the title and subtitle", hint: "Copy it into tab 1 and tab 3 if you change it", target: "k-titles", code: "4B", group: "pkg" },
        { label: "Fill the seven keyword boxes", target: "k-keywords", code: "4C", group: "words", done: (kdp.keywords?.filter((x) => x.trim()).length ?? 0) >= 7 },
        { label: "Check the description", hint: "Allowed HTML only; copy it into KDP", target: "k-desc", code: "4D", group: "words", done: !!kdp.htmlDescription.trim() },
        { label: "Pick the categories", target: "k-cats", code: "4E", group: "check", done: (kdp.categories ?? []).some((c) => c.trim()) },
        { label: "Listing vs book check", hint: "Every red item fixed", target: "k-match", code: "4F", group: "check", done: !!book.kdp && listingCheck(book).every((f) => f.level !== "fix") },
      ].filter((x) => (x as { group?: string }).group === g)} />

      {g === "pkg" && <>
      <PartListings book={book} update={update} />
      <StepBanner code="4A" title="Generate KDP Package" hint="Reads tabs 1 and 2" id="k-generate" />
      <section className="card flex flex-wrap items-center gap-2">
        <TooltipButton className="btn" onClick={generate} disabled={busy}>{busy ? "Generating…" : "Generate KDP package (Gemini Flash)"}</TooltipButton>
        <TooltipButton className="btn-alt" onClick={copyPrompt}>$0 copy prompt for web chat</TooltipButton>
        <span className="text-xs text-muted">Fills titles, description, 7 keywords, categories and A+ copy. Edit everything below.</span>
      </section>

      {kdp.warnings?.length ? (
        <section className="card border-accent/40 text-sm text-accent">{kdp.warnings.map((w) => <p key={w}>{w}</p>)}</section>
      ) : null}

      <StepBanner code="4B" title="Choose Title &amp; Subtitle" hint="Your title is locked until you unlock it here" id="k-titles" />
      <section className="card space-y-2">
        <h2 className="text-base font-bold text-forest">Title and subtitle</h2>
        <div className="rounded-lg border border-line bg-surface p-2 text-sm">
          <p><b>Current title:</b> {book.title || "(none)"}</p>
          <p><b>Current subtitle:</b> {book.subtitle || "(none)"}</p>
          <p className={`mt-1 text-xs font-semibold ${unlock ? "text-accent" : "text-green"}`}>{unlock ? "Unlocked: the buttons below will change your book." : "🔒 Locked: regenerating the KDP package never changes your title."}</p>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={unlock} onChange={(e) => { setUnlock(e.target.checked); setTitleMsg(""); }} />
          <span>Yes, I want to change my title or subtitle from these ideas. <span className="text-muted">A restore point is saved first, so you can always go back.</span></span>
        </label>
        {titleMsg && <p className="rounded-lg bg-sun/20 px-3 py-2 text-xs font-semibold text-forest">{titleMsg}</p>}
        {kdp.titleIdeas.length === 0 && <p className="text-sm text-muted">None yet. Generate the KDP package in 4A.</p>}
        <ul className="space-y-2 text-sm">
          {kdp.titleIdeas.map((t, i) => {
            const sp = splitIdea(t);
            return (
              <li key={i} className="rounded-lg border border-line p-2">
                <p className="font-semibold text-forest">{sp.title}</p>
                {sp.subtitle && <p className="text-muted">{sp.subtitle}</p>}
                <p className="text-xs text-muted">{t.length} characters{t.length > 200 ? " (KDP allows 200 for title plus subtitle)" : ""}</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  <TooltipButton className="btn-alt !px-3 !py-1" disabled={!unlock} tip={unlock ? "Sets both the title and the subtitle." : "Tick the box above first."} onClick={() => applyTitle(t, "both")}>Use title + subtitle</TooltipButton>
                  {sp.subtitle && <TooltipButton className="btn-alt !px-3 !py-1" disabled={!unlock} tip={unlock ? "Keeps your current title and only changes the subtitle." : "Tick the box above first."} onClick={() => applyTitle(t, "subtitle")}>Subtitle only</TooltipButton>}
                  {sp.subtitle && <TooltipButton className="btn-alt !px-3 !py-1" disabled={!unlock} tip={unlock ? "Keeps your current subtitle and only changes the title." : "Tick the box above first."} onClick={() => applyTitle(t, "title")}>Title only</TooltipButton>}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      </>}
      {g === "words" && <>
      <StepBanner code="4C" title="Seven Keyword Boxes" hint="7 boxes, 50 characters each" id="k-keywords" />
      <section className="card space-y-3">
        <h2 className="text-base font-bold text-forest">Seven keyword boxes</h2>
        {kdp.keywords.map((k, i) => {
          const is = issues[i];
          return (
            <div key={i}>
              <div className="flex items-center gap-2">
                <span className="w-5 text-xs text-muted">{i + 1}</span>
                <input className={`field ${is.tooLong ? "!border-accent" : ""}`} value={k} onChange={(e) => set({ keywords: kdp.keywords.map((x, j) => (j === i ? e.target.value : x)) })} />
                <span className={`w-14 text-right text-xs font-semibold ${is.tooLong ? "text-accent" : is.length >= 44 ? "font-bold text-forest" : is.length > 0 ? "text-accent" : "text-muted"}`}>{is.length}/50</span>
              </div>
              {(is.overTitle.length > 0 || is.overOthers.length > 0) && (
                <p className="ml-7 mt-1 text-xs text-accent">
                  {is.overTitle.length > 0 && <>Already in title/subtitle: {is.overTitle.join(", ")}. </>}
                  {is.overOthers.length > 0 && <>Repeated in another box: {is.overOthers.join(", ")}.</>}
                </p>
              )}
            </div>
          );
        })}
        <p className="text-xs text-muted">KDP allows 50 characters per box. Aim for 44 to 50 in every box (the count turns green); a short box wastes search space. Words already in your title or subtitle, or repeated across boxes, add nothing.</p>
      </section>

      <StepBanner code="4D" title="Check Description (HTML)" hint="Allowed HTML only" id="k-desc" />
      <section className="card space-y-2">
        <h2 className="text-base font-bold text-forest">Description (HTML)</h2>
        <textarea className="field min-h-48 font-mono" value={kdp.htmlDescription} onChange={(e) => set({ htmlDescription: e.target.value })} />
        {badTags.length > 0 && <p className="text-xs text-accent">KDP-unsafe tags found: {badTags.map((t) => `<${t}>`).join(", ")}. Allowed: b, i, br, p, ul, li, h4.</p>}
        <details className="text-sm"><summary className="cursor-pointer text-muted">Preview</summary><div className="prose mt-2 rounded-lg bg-surface border border-line p-3 [&_h4]:font-bold [&_ul]:list-disc [&_ul]:pl-5" dangerouslySetInnerHTML={{ __html: previewHtml(kdp.htmlDescription) }} /></details>
      </section>

      </>}
      {g === "check" && <>
      <StepBanner code="4E" title="Pick Categories, Low-Content &amp; AI Disclosure" hint="Category 1 to 3, low-content reminder" id="k-cats" />
      <section className="card space-y-2">
        <h2 className="text-base font-bold text-forest">Categories, low-content &amp; AI disclosure</h2>
        {kdp.categories.map((c, i) => (
          <input key={i} className="field" value={c} placeholder={`Category ${i + 1}`} onChange={(e) => set({ categories: kdp.categories.map((x, j) => (j === i ? e.target.value : x)) })} />
        ))}
        <label className="flex items-center gap-2 pt-2 text-sm">
          <input type="checkbox" checked={kdp.isLowContent} onChange={(e) => set({ isLowContent: e.target.checked })} />
          Low-content book
        </label>
        <p className="rounded-lg bg-sun/25 px-3 py-2 text-xs text-forest">
          Low-content reminder: only blank journals, notebooks, planners and logbooks count as low-content. Coloring, line-tracing, activity books, storybooks and workbooks are not. Check the box only if your book has no authored content.
        </p>
        <p className="text-xs text-muted">KDP AI disclosure for this book: <b>{book.aiDisclosure}</b> (change it on tab 1).</p>
      </section>

      <StepBanner code="4F" title="Listing vs Book Check" hint="Free check: do title, cover, keywords and copy match the real book" id="k-match" />
      <section className="card space-y-2">
        <h2 className="text-base font-bold text-forest">Does the listing match the book?</h2>
        {(() => {
          const f = listingCheck(book);
          if (!book.kdp) return <p className="text-sm text-muted">Generate the KDP package first.</p>;
          return f.length ? (
            <ul className="space-y-1 text-sm">{f.map((x, i) => <li key={i} className={x.level === "fix" ? "text-accent" : "text-muted"}>{x.level === "fix" ? "✗" : "○"} <b>{x.where}:</b> {x.text}</li>)}</ul>
          ) : <p className="text-sm font-semibold text-green">✓ Title, cover, page counts and promises all match the book.</p>;
        })()}
        <p className="text-xs text-muted">Checks the title and subtitle against the cover, numbers like "32 pages" against the real page count, and features such as a glossary or answer key against what is really in the book. Any red item also keeps the KDP pill from turning green.</p>
      </section>

      <details className="card" open={!!book.rescueAudit.trim()}>
        <summary className="cursor-pointer text-base font-bold text-forest">Optional / Client Audit: Book Rescue Audit (listing makeovers and client proposals)</summary>
        <div className="mt-3 space-y-3">
          <p className="hint">Paste the struggling book&apos;s current Amazon blurb, price, page count and BSR into Notes on tab 1, set the title, subtitle and audience, then generate a one-page proposal.</p>
          <div className="rounded-lg border border-line p-3 text-sm space-y-2">
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={rs.own === true} onChange={(e) => setRs({ own: e.target.checked })} />
              <span><b>Rescue pass on one of our own books.</b> Adds this book&apos;s own description, keywords, categories and page count, plus the text of the sections you pick below, so the AI can judge whether the listing matches what is really inside.</span>
            </label>
            {rs.own && (
              <>
                <p className="label">Sections the AI should read (first three are ticked by default)</p>
                <ul className="grid max-h-48 gap-1 overflow-auto sm:grid-cols-2">
                  {book.sections.map((s, i) => (
                    <li key={s.id}><label className="flex items-center gap-2"><input type="checkbox" checked={pickedIds.includes(s.id)} onChange={() => togglePicked(s.id)} /> {i + 1}. {s.title || "(untitled)"}</label></li>
                  ))}
                </ul>
                <p className="label">Extra passage (optional): paste it, or upload a .txt, .md or .html file</p>
                <textarea className="field min-h-24" value={rs.excerpt ?? ""} onChange={(e) => setRs({ excerpt: e.target.value })} placeholder="Paste a chapter or a portion of the book here. Only the first 6,000 characters are used." />
                <label className="btn-alt cursor-pointer inline-block">Upload a text file<input type="file" accept=".txt,.md,.markdown,.html,.htm,.csv,text/*" className="sr-only" onChange={(e) => { void readExcerpt(e.target.files?.[0]); e.target.value = ""; }} /></label>
                <p className="hint">The AI reads about 9,000 characters from the ticked sections plus the passage. Save the book first so the settings go with the Gemini button (the $0 copy button includes them straight away).</p>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <TooltipButton className="btn" onClick={rescue} disabled={rescueBusy}>{rescueBusy ? "Writing proposal…" : "Generate Book Rescue Audit (Gemini)"}</TooltipButton>
            <TooltipButton className="btn-alt" onClick={() => copyText(rescuePrompt(book), "Rescue prompt copied. Paste it into a web chat.")}>$0 Copy Rescue Prompt</TooltipButton>
            {book.rescueAudit.trim() && <TooltipButton className="btn-alt" onClick={() => copyText(book.rescueAudit, "Proposal copied.")}>Copy Proposal</TooltipButton>}
          </div>
          {rescueMsg && <p className="text-xs font-semibold text-forest">{rescueMsg}</p>}
          {book.rescueAudit.trim() || rescueBusy ? (
            <textarea className="field min-h-[24rem] font-mono" value={book.rescueAudit} onChange={(e) => update({ rescueAudit: e.target.value })} aria-label="Book Rescue Proposal (Markdown)" />
          ) : null}
          {book.rescueAudit.trim() && <p className="hint">Edit freely, then press Save. It is included in the ZIP bundle as 02_KDP_Package/book-rescue-audit.md.</p>}
        </div>
      </details>

      </>}
      <NextStep groups={GROUPS} value={g} onChange={setG} nextStage={onNextStage && { label: "A+ Content", onClick: onNextStage }} />
    </div>
  );
}
