import type { Dispatch, SetStateAction } from "react";
import type { Action, Book } from "../types";
import { startJob } from "../api";
import { meta, withSnapshot } from "../utils/studioMeta";

interface Args { book: Book; save: () => Promise<Book | null>; setBook: Dispatch<SetStateAction<Book | null>>; fail: (e: unknown) => void; commit?: (p: Partial<Book>) => Promise<void> }

/** Actions that rewrite the author's text: a restore point is saved first. */
const SNAPSHOT_BEFORE: Action[] = ["apply_review", "apply_polish", "fill_template", "fill_details", "shorten_section", "split_section", "extend_outline"];

/** Saves the book, then starts a background AI job on it. The app polls until the job finishes. */
/** What each AI review looked at the last time it ran this visit, so an unchanged book is not reviewed twice. */
const lastRun = new Map<string, string>();
const REPEAT_GUARD: Action[] = ["review_book", "pre_review", "market_research", "extract_workbook"];
const signature = (b: Book) => {
  const t = JSON.stringify([b.notes, b.styleBible, b.sections.map((s) => [s.title, s.summary, s.draft])]);
  let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
  return `${t.length}:${h}`;
};

export function useRunJob({ book, save, setBook, fail, commit }: Args) {
  return async (action: Action, opts: { sectionId?: string; model?: "haiku" | "sonnet"; onlyEmpty?: boolean; count?: number } = {}) => {
    const key = `${book.id}:${action}`;
    // Approved (locked) chapters are never rewritten by AI. The server enforces this too; this just answers at once.
    const target = opts.sectionId ? book.sections.find((s) => s.id === opts.sectionId) : undefined;
    if (target?.locked && ["draft_section", "shorten_section", "split_section"].includes(action)) { alert(`"${target.title}" is locked. Unlock it first (the Lock button on the section, or Tab 6) if you really want the AI to change it.`); return; }
    if (action === "generate_outline" && book.sections.some((s) => s.locked) && !confirm("Some chapters are locked. A new outline would replace every section, so the server will refuse it. Unlock them first. Run anyway?")) return;
    const sig = signature(book);
    if (REPEAT_GUARD.includes(action) && lastRun.get(key) === sig
      && !confirm("Nothing in the notes, style bible or sections has changed since this ran. Running it again uses Netlify credits and gives the same kind of answer. Run it anyway?")) return;
    // Revision mode: Apply fixes holds each rewrite for approval (nothing is replaced), unless the author turned that off.
    const propose = (action === "apply_polish" || (action === "draft_section" && !!target?.draft.trim())) && meta(book).reviewFirst !== false;
    if (commit && !propose && (SNAPSHOT_BEFORE.includes(action) || (action === "draft_all" && opts.onlyEmpty === false) || (action === "draft_section" && !!target?.draft.trim()) || action === "generate_outline")) {
      await commit({ studio: withSnapshot(book, `Before ${(JOB_LABEL[action] ?? action).split(" (")[0].toLowerCase()}`) });
    }
    const saved = await save();
    if (!saved) return;
    lastRun.set(key, sig);
    try {
      setBook((b) => (b ? { ...b, jobStatus: "running", jobAction: action, jobError: "" } : b));
      await startJob({ bookId: book.id, action, ...opts, ...(propose ? { propose: true } : {}) });
    } catch (e) {
      setBook((b) => (b ? { ...b, jobStatus: "error", jobError: e instanceof Error ? e.message : "Could not start" } : b));
      fail(e);
    }
  };
}

export const JOB_LABEL: Record<string, string> = {
  generate_outline: "Generating outline (Gemini)",
  fill_details: "Suggesting title, subtitle, audience and Style Bible (Gemini)",
  draft_section: "Drafting section (Claude)",
  draft_all: "Drafting all sections (Claude)",
  review_book: "Proofreading and formatting QA (Gemini)",
  extract_workbook: "Extracting workbook (Claude)",
  market_research: "Researching the market (Gemini)",
  pre_review: "Idea, market and age-fit review (Gemini)",
  apply_review: "Applying the selected fixes to Notes and Style Bible (Gemini)",
  apply_polish: "Applying the selected fixes to your sections (Claude)",
  import_review: "Turning the outside review into fixes (Gemini)",
  title_ideas: "Finding title and subtitle options (Gemini)",
  originality_review: "Reviewing originality risk (Gemini)",
  fill_template: "Writing the words for the template pages (Claude)",
  shorten_section: "Shortening the section to fit one page (Claude)",
  split_section: "Splitting the section into page-sized sections (Claude)",
  extend_outline: "Adding more pages to the outline (Gemini)",
  back_blurb: "Writing the back cover text (Claude)",
};
