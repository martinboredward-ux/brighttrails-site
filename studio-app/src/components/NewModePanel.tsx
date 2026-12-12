import type { Action, Book, Section } from "../types";
import { PLANNER_PACK, LIFE_PLANNER_PACK, TEEN_JOURNAL_PACK, MEN_JOURNAL_PACK, TEEN_TONE, MEN_TONE, letterPack, numberPack, warmupPack, namePage, certificatePage, type PackItem } from "../../../netlify/lib/templates";
import { TooltipButton, Tip } from "./TooltipButton";
import JobStatus from "./JobStatus";
import { pathCheck, fiftyWordCheck, cutOffCheck, linkFixes, type LinkFix } from "../utils/gamebook";
import MatterEditor from "./MatterEditor";
import { meta, withSnapshot } from "../utils/studioMeta";

const toSections = (pack: PackItem[]): Section[] => pack.map((p, i) => ({ id: `s${Date.now().toString(36)}${i}`, title: p.title, summary: p.summary ?? "", draft: "", kind: p.kind, tpl: p.tpl, data: p.data }));

interface Props { book: Book; update: (p: Partial<Book>) => void; commit: (p: Partial<Book>) => Promise<void>; run: (a: Action) => Promise<void> }


/** Planner, tracing and gamebook helpers: template packs, AI words, gamebook path checker and the front/back matter pages. */
export default function NewModePanel({ book, update, commit, run }: Props) {
  const running = book.jobStatus === "running";
  const mode = book.mode;
  const gb = mode === "gamebook" ? [...cutOffCheck(book), ...pathCheck(book), ...fiftyWordCheck(book)] : [];
  // Never add a second copy of a page that is already in the book (clicking Insert twice used to double the pack).
  // where: "end" (default), "front" (very first pages), "beforeLetters" (warm-ups), "afterLetters" (numbers go after the last letter or number).
  const add = (pack: PackItem[], where: "end" | "front" | "beforeLetters" | "afterLetters" = "end") => {
    const have = new Set(book.sections.map((x) => x.title.trim().toLowerCase()));
    const fresh = pack.filter((x) => !have.has(x.title.trim().toLowerCase()));
    if (!fresh.length) { alert("Those pages are already in the book, so nothing was added."); return; }
    if (fresh.length < pack.length) alert(`${pack.length - fresh.length} page(s) were already in the book. Added only the ${fresh.length} missing one(s).`);
    const secs = book.sections, news = toSections(fresh);
    const firstLetter = secs.findIndex((x) => x.tpl === "letter");
    let lastCounted = -1; secs.forEach((x, i) => { if (x.tpl === "letter" || x.tpl === "number") lastCounted = i; });
    const certAt = secs.findIndex((x) => x.tpl === "certificate");
    const at = where === "front" ? 0 : where === "beforeLetters" ? (firstLetter < 0 ? secs.length : firstLetter) : where === "afterLetters" ? (lastCounted >= 0 ? lastCounted + 1 : certAt >= 0 ? certAt : secs.length) : secs.length;
    update({ sections: [...secs.slice(0, at), ...news, ...secs.slice(at)] });
  };
  // Journal packs: insert the pages, and copy the tone notes into the Style Bible when it is empty so Fill the words writes in that voice.
  const addJournal = (pack: PackItem[], tone: string) => {
    add(pack);
    if (!(book.styleBible ?? "").trim()) update({ styleBible: tone });
  };
  const fixes = mode === "gamebook" ? linkFixes(book) : [];
  // A restore point is saved in the same update, so one click on Restore (Tab 6) undoes it.
  const applyFixes = (list: LinkFix[]) => {
    const sections = book.sections.map((x) => {
      const d = list.filter((f) => f.sectionId === x.id).reduce((acc, f) => f.apply(acc), x.draft);
      return d === x.draft ? x : { ...x, draft: d };
    });
    update({ studio: withSnapshot(book, "Before link fixes"), sections });
  };
  return (
    <section className="card space-y-3">
      <h2 className="text-base font-bold text-forest">{mode === "planner" ? "Planner tools" : mode === "tracing" ? "Letter-spread tools" : "Gamebook tools"}</h2>
      {mode === "planner" && (
        <>
          <p className="hint">A full-color planner: Studio draws the pages (prompts, checklists, thermometer, funnel, sprints, weekly sheet, KPI table, collage canvas, cut-out quote boxes). AI writes only the words. Cut-out sheets are picture pages with a blank back. Remember: KDP prints every page in color for a color interior (see the calculator in Tab 6).</p>
          <div className="flex flex-wrap gap-2">
            <TooltipButton className="btn" disabled={running} tip="A personal life planner for a dated year: life wheel, look-back pages, three vision board canvases and four cut-out sheets, goals by pillar, quarterly plans, then for each month a dated calendar, a plan page and a review, with a habit tracker every quarter. Studio draws the pages; AI writes only the words. Pages already in the book are skipped." onClick={() => add(LIFE_PLANNER_PACK)}>Insert the 2027 life planner pack ({LIFE_PLANNER_PACK.length} pages)</TooltipButton>
            <TooltipButton className="btn" disabled={running} onClick={() => add(PLANNER_PACK)}>Insert the full 2027 planner pack ({PLANNER_PACK.length} pages)</TooltipButton>
            <TooltipButton className="btn-alt" disabled={running} tip="For pictures you made in ChatGPT that are already finished pages. Each page with a picture is printed as that picture alone, full page, with no heading or notes. Cut-out sheets and template pages are left alone." engine="$0 Free · Runs in your browser" onClick={() => {
              const hit = book.sections.filter((x) => !x.kind && book.images.some((im) => im.sectionId === x.id));
              if (!hit.length) { alert("No written page has a picture yet."); return; }
              if (!confirm(`Make ${hit.length} page(s) full-page picture pages? Their written notes stay saved but will not print.`)) return;
              update({ sections: book.sections.map((x) => (hit.includes(x) ? { ...x, kind: "picture" as const } : x)) });
            }}>Make every page that has a picture a full-page picture</TooltipButton>
            <TooltipButton className="btn" disabled={running} tip="A journal for teens 13-17: about me, values, goals, habit trackers, check-ins, study plan, weekly resets, vision board, 90-day challenges and cut-outs. Adds a friendly, non-preachy tone to the Style Bible if it is empty. Then press Fill the words." onClick={() => addJournal(TEEN_JOURNAL_PACK, TEEN_TONE)}>Insert the teen journal pack ({TEEN_JOURNAL_PACK.length} pages)</TooltipButton>
            <TooltipButton className="btn" disabled={running} tip="A journal for men: where I am, the man I want to be, values, goals, habit trackers, health, money, relationships, weekly reviews, vision board, 90-day sprints and cut-outs. Adds a direct, practical tone to the Style Bible if it is empty. Then press Fill the words." onClick={() => addJournal(MEN_JOURNAL_PACK, MEN_TONE)}>Insert the men's journal pack ({MEN_JOURNAL_PACK.length} pages)</TooltipButton>
            <TooltipButton className="btn-alt" disabled={running} onClick={() => add(PLANNER_PACK.filter((p) => p.kind === "cutout" || p.tpl === "quotes"))}>Insert cut-out sheets only</TooltipButton>
            <TooltipButton className="btn-alt" disabled={running} onClick={() => update({ sections: [...book.sections, { id: `s${Date.now().toString(36)}`, title: "Cut-out sheet", summary: "Full-color single-sided cut-out sheet.", draft: "", kind: "cutout" }] })}>+ one cut-out sheet</TooltipButton>
          </div>
        </>
      )}
      {mode === "tracing" && (
        <>
          <p className="hint">One two-page spread per letter. Page A: story cue, big letter with numbered 3-4pt stroke paths and arrows, mascot pose picture, parent prompt. Page B: exactly 3 practice lines and a target box. Upload a mascot pose as the page picture of each letter section. 0.75 in margins are built in.</p>
          <TooltipButton className="btn" disabled={running} onClick={() => add(letterPack())}>Insert letters A-Z (26 spreads)</TooltipButton>
          <div className="flex flex-wrap gap-2">
            <TooltipButton className="btn-alt" disabled={running} tip="One page per stroke (Pull down, Slide right, Hop over, Loop around) to practice before any letters. Goes in front of the letters." onClick={() => add(warmupPack(), "beforeLetters")}>Insert 4 warm-up pages</TooltipButton>
            <TooltipButton className="btn-alt" disabled={running} tip="Numbers 1 to 10 as two-page spreads with a counting box. Goes after the letters." onClick={() => add(numberPack(), "afterLetters")}>Insert numbers 1-10 (10 spreads)</TooltipButton>
            <TooltipButton className="btn-alt" disabled={running} tip="A page for the child to write their name and draw themselves. Goes at the very front." onClick={() => add([namePage()], "front")}>Insert My Name page</TooltipButton>
            <TooltipButton className="btn-alt" disabled={running} tip="A Great Job certificate. Goes at the very end." onClick={() => add([certificatePage()], "end")}>Insert certificate page</TooltipButton>
          </div>
        </>
      )}
      {mode === "gamebook" && (
        <>
          <p className="hint">Write choices as [GO: The Page Title] (or the page number, or the page id). Titles are the easiest, and they keep working when you move pages. At export Studio prints the real page numbers. A page whose title says Victory, or that contains [END], is an ending. Detour pages get a caution-tape border.</p>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={book.studio?.progressMap !== false} onChange={(e) => update({ studio: { ...meta(book), progressMap: e.target.checked } as Book["studio"] })} />
            Draw a progress map at the top of every page (numbered stops, your current stop lit, detours as side loops). Drawn by Studio, no pictures needed.
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={book.studio?.picFrame !== false} onChange={(e) => update({ studio: { ...meta(book), picFrame: e.target.checked } as Book["studio"] })} />
            Show every page picture in the same size frame (3:2 landscape; a square picture is trimmed slightly top and bottom so it matches). Best fix: make pictures 1536 × 1024 in ChatGPT.
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={!!book.studio?.factKey} onChange={(e) => update({ studio: { ...meta(book), factKey: e.target.checked } as Book["studio"] })} />
            Add a "Facts to Remember" recap at the back (every Field Fact, with its page number).
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={!!book.studio?.badgePage} onChange={(e) => update({ studio: { ...meta(book), badgePage: e.target.checked } as Book["studio"] })} />
            Add a "My Mission Badges" page at the back (one badge to color in per Victory page).
          </label>
          <div className="space-y-2 rounded-lg border border-line p-3 text-sm">
            <p className="label"><Tip what="Studio looks for links you would otherwise type by hand and proposes them. Nothing changes until you press Apply. A restore point is saved first, and you can undo in Tab 6 (Studio Tools).">Link helper</Tip></p>
            <p className="hint">Two things it can do: (1) an ending page such as a Victory with no link gets “Next stop” pointing at the page after it; (2) on a question page where you linked the right answer, the answers without a link get a try-again link to the same page.</p>
            {fixes.length ? (
              <>
                <ul className="space-y-1">{fixes.map((f, i) => (
                  <li key={i} className="flex flex-wrap items-start gap-2">
                    <span className="flex-1"><b>{f.where}:</b> {f.what}</span>
                    <TooltipButton className="btn-alt !px-2 !py-0.5 !text-xs" disabled={running} tip={f.kind === "next" ? "Adds one line to the end of this page's draft: Next stop with a link to the page that follows it in your order. If you later move pages, the link still finds its page by title." : "Adds a try-again link to each answer line that has none, pointing back to this same page. Your linked right answer is not touched."} onClick={() => applyFixes([f])}>Apply</TooltipButton>
                  </li>))}</ul>
                <TooltipButton className="btn" disabled={running} tip="Applies every fix listed above in one go after saving a restore point. Review the list first; you can undo in Tab 6 (Studio Tools)." onClick={() => { if (confirm(`Apply all ${fixes.length} link fix(es)? A restore point is saved first.`)) applyFixes(fixes); }}>Apply all {fixes.length} fixes</TooltipButton>
                <p className="hint">Applied fixes change the page text in the editor. Press Save afterwards, then check the Path &amp; rules check below.</p>
              </>
            ) : <p className="text-green">✓ Nothing to link. Every ending has a link and every question answer has a destination.</p>}
          </div>
          <div className="space-y-1 text-sm">
            <p className="label">Path &amp; rules check</p>
            {gb.length ? <ul className="space-y-1">{gb.map((f, i) => <li key={i} className={f.level === "fix" ? "text-accent" : "text-muted"}>{f.level === "fix" ? "✗" : "○"} <b>{f.where}:</b> {f.text}</li>)}</ul> : <p className="text-green">✓ Every page can be reached and every reader can finish.</p>}
          </div>
        </>
      )}
      {mode !== "gamebook" && book.sections.some((s) => s.tpl) && (
        <div className="flex flex-wrap items-center gap-2">
          <TooltipButton className="btn" disabled={running} onClick={() => void run("fill_template")}>Fill the words with AI (empty pages only)</TooltipButton>
          <span className="hint">A restore point is saved first. Edit any page's words afterwards.</span>
        </div>
      )}
      <JobStatus book={book} only={["fill_template"]} />

      <MatterEditor book={book} update={update} commit={commit} />
    </section>
  );
}
