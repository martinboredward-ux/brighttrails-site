import type { Config } from "@netlify/functions";
import Anthropic from "@anthropic-ai/sdk";
import { checkAuth, json } from "../lib/studio-auth.ts";
import { geminiGenerate } from "../lib/gemini.ts";
import { getReserved, logUsage, reservedPromptBlock } from "../lib/studio-settings.ts";
import { getBook, putBook, type Book, type Section } from "../lib/studio-store.ts";
import { seriesContext } from "../lib/series-context.ts";
import { TEMPLATES, tplDef } from "../lib/templates.ts";
import { automatedChecks, cleanFixes, diffSummary, parseJson } from "../lib/review-utils.ts";
import { checkRevision, checksum, normalizeText, splitBatches, tokensFor } from "../lib/integrity.ts";

// Background function (15-minute limit). Invoked at /.netlify/functions/book-studio-background.
// Netlify answers the HTTP call with 202 straight away; progress is written to the book's jobStatus.
export const config: Config = {};

const MODELS = { haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-5" } as const;
type Action = "generate_outline" | "draft_section" | "draft_all" | "review_book" | "extract_workbook" | "market_research" | "pre_review" | "apply_review" | "apply_polish" | "import_review" | "title_ideas" | "originality_review" | "fill_template" | "fill_details" | "shorten_section" | "split_section" | "extend_outline" | "back_blurb";

interface Payload {
  bookId: string;
  action: Action;
  sectionId?: string;
  model?: keyof typeof MODELS;
  /** draft_all only: false redrafts every section, otherwise only empty ones. */
  onlyEmpty?: boolean;
  /** extend_outline only: how many new sections to add. */
  count?: number;
  /** apply_polish and draft_section (on a drafted section): hold the rewrite as a proposal for the author to accept, instead of replacing the text. */
  propose?: boolean;
}

const MODE_GUIDE: Record<Book["mode"], string> = {
  activity:
    "An activity book (coloring, line tracing, dot markers, STEM counting). Each section is a themed set of pages. A page spec says what is drawn, the instruction line for the child, and difficulty. No stickers claims.",
  storybook:
    "A picture book. Sections are spreads. A spread spec gives the story text (short, read-aloud rhythm), what the illustration shows, the camera/composition, and any interactive prompt for the reader. For ages 1-4 each spread has only 5-7 punchy lines of text (never 12+), so it breathes on a square page.",
  planner:
    "A FULL-COLOR adult planner / guided workbook (not a kids book). Most pages are code-drawn templates (guided prompts, checklists, trackers, sprints, collage canvases, cut-out sheets). You write only the words that go on them: inspiring, professional, commercially focused, executive adult reading level. Never write coloring-book or child wording.",
  gamebook:
    "An interactive trivia gamebook for ages 9-12 (map, checkpoint, gate, victory and detour pages). Each page is short and snappy. Choices point to other pages with a link written exactly as [GO: section-id]. Every explanation is under 50 words. Every multiple-choice question has a deductive clue in the question or answers; no obscure recall.",
  tracing:
    "A preschool letter-tracing book for ages 4-6 with a friendly animal mascot named in the Style Bible. Letter spreads are code-drawn templates; you write only the short story cue and the parent prompt (max 2 sentences). Direction words are ONLY: Pull down, Slide right, Hop over, Loop around. Never make medical, therapy or ADHD claims.",
  nonfiction:
    "A nonfiction guide. Sections are chapters. A chapter spec gives the chapter promise, key points, one real-world scenario, and an end-of-chapter takeaway.",
  fiction:
    "A novel or novella written as finished prose. Each section is one chapter or scene of the story. A section spec gives the point of view character, what they want in this scene, what blocks them, and how the scene ends. You write the actual story text, not a summary of it.",
};

function bookContext(b: Book): string {
  return `BOOK
Title: ${b.title}
Subtitle: ${b.subtitle || "(none)"}
Mode: ${b.mode}. ${MODE_GUIDE[b.mode]}
Audience: ${b.audience || "(not set)"}
Trim size: ${b.trim}
AI disclosure setting: ${b.aiDisclosure}
Notes: ${b.notes || "(none)"}`;
}

let currentAction = "job";
const gemini = (prompt: string, json = false) => geminiGenerate(prompt, { json, label: currentAction });

let lastStop: string | null = null;
const wordCount = (s: string) => (s.match(/\S+/g) ?? []).length;

async function claude(prompt: string, which: keyof typeof MODELS, maxTokens = 4000): Promise<string> {
  const client = new Anthropic();
  await logUsage(`text:${MODELS[which] ?? MODELS.haiku}:${currentAction}`);
  const msg = await client.messages.create({
    model: MODELS[which] ?? MODELS.haiku,
    max_tokens: maxTokens,
    messages: [{ role: "user", content: prompt }],
  });
  lastStop = msg.stop_reason ?? null;
  return msg.content
    .map((c) => (c.type === "text" ? c.text : ""))
    .join("")
    .trim();
}


/** Activity and storybook sections use tagged blocks that the printable-book exporter reads. */
const TAGGED_MODES = new Set<Book["mode"]>(["activity", "storybook"]);

const TAG_FORMAT = `Return ONLY the tagged blocks below, in this order. Each tag goes on its own line, followed by its content. Do not add closing tags, headings, preambles or notes.

[STORY_TEXT]
The read-aloud story for this section, 70-140 words, short sentences, warm and clear, matching the audience reading level.
[WHILE_YOU_LISTEN]
3 short listening prompts for the child, one per line, each starting with "- ".
[GUIDE_TIME]
Time needed, for example "15 minutes".
[GUIDE_SKILL]
The one skill this section builds, in one short line.
[GUIDE_MATERIALS]
Materials, comma-separated (for example "crayons, pencil").
[GUIDE_SAY]
2-3 lines a parent or teacher can say aloud, one per line.
[GUIDE_DO]
2-3 short steps for the adult, one per line.
[GUIDE_CHECK]
What to look for or ask to check understanding, one to three lines.
[GUIDE_TIP]
One practical tip, one or two sentences.
[WORKSHEET_INSTRUCTIONS]
One sentence telling the child what to do.
[WORKSHEET_BODY]
4-6 numbered items the child completes: real fill-in-the-blank sentences using ___ for the gap (answers come from the word bank), or matching items, or simple math questions that fit this section. Never leave this as a placeholder.
[WORD_BANK]
Exactly 8 words separated by commas. Every blank in the worksheet must be answerable from these words.
[BONUS_DOODLE]
One sentence inviting the child to draw something related to the story.
[ANSWER_KEY]
The answers for the worksheet, numbered to match, one per line.
[IMAGE_PROMPT]
ONE sentence describing a single story coloring scene: the main character and the setting only (what they are doing, where). Do NOT mention a dot-to-dot, maze, sequencing chart, world map, black background or inverted coloring, labels or text.`;

const STORYBOOK_FORMAT = `Return ONLY the tagged blocks below, in this order. Each tag goes on its own line, followed by its content. Do not add closing tags, headings, preambles or notes.

[STORY_TEXT]
The read-aloud text for this spread: 5 to 7 short punchy lines (never more than 7), one short sentence or sound-word line each, about 35-70 words in total, with rhythm a toddler can echo. No long paragraphs.
[WHILE_YOU_LISTEN]
ONE short "point, count and play" prompt for the child about the picture (for example "Point to the kite. Can you count the clouds?"), one line, no list.
[IMAGE_PROMPT]
ONE sentence describing the single illustration for this spread: the main character and the setting only (what they are doing, where). No text or lettering in the picture.`;

const formatFor = (mode: Book["mode"]) => (mode === "storybook" ? STORYBOOK_FORMAT : TAG_FORMAT);

const CLEAN_RULES = `STRICT RULES
- Never write internal layout or print specifications into any block (no stroke widths such as "2 pt", no "8 mm track width", no gutter or margin sizes, no trim size). The style bible may mention layout rules; those are for the designer and must not be copied.
- Do not invent costume, gear or props (for example goggles, hats or backpacks) unless they are written in the style bible.
- Keep the main character exactly as described in the style bible.
- Write only content the child or the adult will read or use.`;

/** Planner pages are single printed pages: about 250 words, never more than 300. */
const PLANNER_LIMIT = 300;
const PLANNER_PAGE_RULE = `PAGE BUDGET (hard rule): this section is ONE printed 8.5x11 page. Write at most 250 words, never more than ${PLANNER_LIMIT}. If the summary describes several pages, write only the first page's worth and finish cleanly; the other pages are separate sections. Always end on a complete sentence. No coloring-book or child wording.`;

/** Gamebook pages: short, reader parts first so a cut-off can never lose what the reader sees. */
const GAMEBOOK_PAGE_RULE = `PAGE FORMAT (hard rules): keep the page layout from the style bible but short. Separate parts with a line containing only ---. Order: (1) title line, then Page ID, Page Type, Series lines; (2) "Page Text": 40-80 words, snappy; (3) the field fact or explanation, under 50 words; (4) the question or the "Choice" lines, each choice ending with a [GO: page-id] link using the PAGE IDS above (an ending page uses [END] instead); (5) "Illustration": at most 2 sentences for the artist; (6) "Visual Progress Map": at most 3 short bullets. Whole page under 330 words. Always end on a complete line. Never repeat the mascot's full outfit more than once.`;

async function shortenText(text: string, limit: number, which: keyof typeof MODELS, title: string): Promise<string> {
  return claude(
    `Rewrite the text below so it fits ONE printed page: at most ${limit} words (aim for about ${Math.round(limit * 0.85)}).
Keep the same Markdown structure and headings style, keep the most useful guidance, drop repetition and filler. If the text is cut off mid-sentence or mid-table, finish the thought briefly and cleanly. Do not add a preamble or notes. Return ONLY the rewritten page.

PAGE TITLE: ${title}

TEXT:
${text}`,
    which,
    3000,
  );
}

/** Fiction: how a scene must be written. Prose only, so the exporter can set it like a novel. */
const FICTION_FORMAT = `FORMAT AND CRAFT (hard rules)
- Write the scene itself as finished prose, in the tense, point of view and voice set in the style bible. Never summarize the scene, never explain it, never write notes.
- Start directly in the scene. Do not write a title or heading, and do not use Markdown headings, bullet lists, tables or bold. Use *single asterisks* only for a character's italic thoughts or emphasis.
- Use the exact names, places and facts in the style bible and the earlier scenes. Never rename anything and never invent a new named character unless the scene summary names one.
- Stay inside the point-of-view character's head: only what they see, know, think and feel. Do not reveal what they cannot know.
- Dialogue gets its own paragraph for each speaker. Keep it short and specific, and let subtext do the work. Prefer concrete detail and action to explaining feelings.
- Carry on directly from where the previous scene ended. Do not recap it. Do not resolve anything the scene summary does not resolve.
- If the scene contains a time or place jump, mark it with a line containing only * * * and nothing else.
- End on the outcome in the scene summary, ideally on an image, a decision or a turn that pulls the reader into the next scene. Always end on a complete sentence.`;

/** Target length for one fiction section: a number in the summary such as "~1,200 words" wins, otherwise 1,200. */
const sceneWords = (book: Book, s: Section) => {
  const m = /~?\s*(\d[\d,]{2,5})\s*words?/i.exec(`${s.summary} ${book.styleBible}`);
  const n = m ? Number(m[1].replace(/,/g, "")) : 1200;
  return Math.min(Math.max(n, 300), 2500);
};

/** The last part of an earlier scene, so a new scene can pick up the thread, voice and last image. */
const tailWords = (text: string, n: number) => {
  const w = text.trim().split(/\s+/);
  return w.length <= n ? text.trim() : `…${w.slice(-n).join(" ")}`;
};

async function draftOne(book: Book, idx: number, which: keyof typeof MODELS, ctx: string): Promise<string> {
  const section = book.sections[idx];
  const fiction = book.mode === "fiction";
  const prev = fiction
    ? [
        book.sections.slice(0, idx).length
          ? `STORY SO FAR (one line per earlier scene)\n${book.sections.slice(0, idx).map((s, i) => `${i + 1}. ${s.title}: ${s.summary}`).join("\n")}`
          : "",
        idx > 0 && book.sections[idx - 1].draft.trim()
          ? `HOW THE PREVIOUS SCENE ENDED (match its voice, and continue from here)\n${tailWords(book.sections[idx - 1].draft, 600)}`
          : "",
        idx + 1 < book.sections.length ? `WHAT COMES NEXT (do not write or resolve it)\n${book.sections[idx + 1].title}: ${book.sections[idx + 1].summary}` : "",
      ].filter(Boolean).join("\n\n")
    : book.sections
        .slice(Math.max(0, idx - 2), idx)
        .map((s) => `## ${s.title}\n${s.draft || s.summary}`)
        .join("\n\n");
  const tagged = TAGGED_MODES.has(book.mode);
  const planner = book.mode === "planner";
  const gamebook = book.mode === "gamebook";
  const prompt = (extra = "") => `${ctx}

STYLE BIBLE
${book.styleBible || "(none yet)"}

PREVIOUS SECTIONS
${prev || "(this is the first section)"}

WRITE THIS SECTION
Title: ${section.title}
Summary: ${section.summary}

${tagged ? `${formatFor(book.mode)}\n\n${CLEAN_RULES}` : (fiction ? "Write the finished story text of this scene, following the style bible. Do not mention these instructions." : "Write the full spec for this section as clean Markdown, following the mode guidance above. Keep to the style bible. Do not mention these instructions.")}${fiction ? `\n\n${FICTION_FORMAT}\nLENGTH: about ${sceneWords(book, section)} words unless the scene summary or style bible gives another length.` : ""}${book.mode === "nonfiction" ? "\n\nFORMAT: Start with the body of the chapter; do NOT repeat the chapter title as a heading. Do not use lines made only of dashes (---). Use ## and ### headings, normal Markdown tables, and for worksheet blanks use a run of underscores (____)." : ""}${planner ? `\n\n${PLANNER_PAGE_RULE}` : ""}${gamebook ? `\n\n${GAMEBOOK_PAGE_RULE}` : ""}${extra}`;
  let out = await claude(prompt(), which, planner ? 1800 : gamebook ? 2500 : 4000);
  // Nonfiction chapters are long. If the AI hit its limit mid-chapter, ask it to carry on from the exact cut (up to 4 times) so a chapter is never left half-written.
  if (book.mode === "nonfiction" || fiction) {
    for (let n = 0; n < 4 && lastStop === "max_tokens"; n++) {
      // A cut can land mid-word. Back up to the last finished sentence (or at least the last whole word) so the AI never has to guess a half word, which made it start explaining instead of writing.
      if (fiction) {
        const tail = out.slice(-500);
        const m = /[.!?]["'”’)*]*\s/g;
        let cut = -1, r: RegExpExecArray | null;
        while ((r = m.exec(tail))) cut = r.index + r[0].length;
        if (cut > 0) out = out.slice(0, out.length - tail.length + cut).trimEnd();
        else out = out.replace(/\s+\S*$/, "").trimEnd();
      }
      const more = await claude(
        `${prompt()}

YOU ALREADY WROTE THIS PART OF THE ${fiction ? "SCENE" : "CHAPTER"} AND WERE CUT OFF:
"""
${out}
"""

Continue from the very next word, exactly where the text stops (even if it stops mid-sentence, mid-list or mid-table). Do NOT repeat, summarize or restate anything already written${fiction ? "." : ", and do not start a new heading unless the chapter plan calls for the next one."} ${fiction ? "Finish the scene as the scene summary describes and end on a complete sentence." : "Finish every remaining part of the chapter, including the end-of-chapter takeaway or worksheet, and end on a complete sentence."} Return ONLY the continuation: your first word must be the next word of the story, with no notes, explanations or apologies before or after it.`,
        which,
        4000,
      );
      if (!more) break;
      // If the AI restarted from an earlier heading instead of continuing, keep the fresh version and drop the older copy, so no section prints twice.
      // For fiction the restart marker is the opening sentence of the continuation instead of a heading.
      const firstHeading = fiction ? more.trim().slice(0, 70) : /^#{1,6}\s+.+$/m.exec(more)?.[0]?.trim();
      const at = firstHeading ? out.lastIndexOf(firstHeading) : -1;
      if (firstHeading && at > 0) out = out.slice(0, at).trimEnd();
      out = `${out}${/\s$/.test(out) || /^\s/.test(more) ? "" : " "}${more}`;
    }
  }
  // Safety net: if the AI ran out of room or wrote too much for one page, shorten it once.
  if (planner && (lastStop === "max_tokens" || wordCount(out) > PLANNER_LIMIT + 40)) return shortenText(out, PLANNER_LIMIT, which, section.title);
  // Gamebook: one retry asking for a shorter page if the first try was cut off.
  if (gamebook && lastStop === "max_tokens") return claude(prompt("\n\nYOUR LAST ATTEMPT WAS CUT OFF. Write a shorter page: whole page under 250 words, Illustration one sentence, Visual Progress Map two bullets."), which, 2500);
  return out;
}

async function setJob(id: string, patch: Partial<Book>): Promise<Book | null> {
  const fresh = await getBook(id);
  if (!fresh) return null;
  const next = { ...fresh, ...patch, jobUpdatedAt: new Date().toISOString() } as Book;
  // When exactly one page was replaced (for example a page split in two), its pictures stay with the page now at that spot, so they are not left unattached.
  if (patch.sections) {
    const newIds = new Set(patch.sections.map((x) => x.id));
    const gone = fresh.sections.map((x, i) => ({ id: x.id, i })).filter((x) => !newIds.has(x.id));
    const target = gone.length === 1 ? patch.sections[gone[0].i] : undefined;
    if (target) next.images = (next.images ?? []).map((im) => (im.sectionId === gone[0].id ? { ...im, sectionId: target.id } : im));
  }
  await putBook(next);
  return next;
}

async function run(p: Payload): Promise<Partial<Book>> {
  const book = await getBook(p.bookId);
  if (!book) throw new Error("Book not found");
  const which = p.model === "sonnet" ? "sonnet" : "haiku";
  // Linked books (series memory) travel with every prompt below.
  currentAction = p.action;
  const reserved = reservedPromptBlock(await getReserved(), book);
  const gbIds = book.mode === "gamebook" ? `\nPAGE IDS (use exactly these in [GO: id] links): ${book.sections.map((s, i) => `${i + 1}=${s.id} (${s.title})`).join("; ")}` : "";
  const ctx = bookContext(book) + (reserved ? `\n${reserved}` : "") + gbIds + (await seriesContext(book));

  switch (p.action) {
    case "generate_outline": {
      if (book.sections.some((s) => s.locked)) throw new Error("Some chapters are locked, and a new outline would replace every section. Nothing was changed. Unlock them first (Tab 6, Manuscript integrity), or add pages with \"Add more pages\" instead.");
      const text = await gemini(
        `${ctx}

Create the working plan for this book. Return ONLY JSON: {"styleBible": string, "sections": [{"title": string, "summary": string}]}.
- styleBible: 200-400 words covering voice, reading level, visual style, recurring characters or motifs, layout rules for the trim size, and things to avoid. It will be given to the writer for every section, so make it specific.
- sections: 8 to 16 sections that fit the mode (for fiction: one section per scene or chapter, 12 to 30 of them, and each summary names the point-of-view character, what they want, what blocks them and how the scene ends). Each summary is 1-3 sentences of plain story or activity description.
- Never put print or layout specifications (stroke widths, track widths, gutters, margins, trim size) into any section summary, and never invent costume, gear or props that are not in the style bible.
- For activity and storybook books, every section is built around ONE single story scene with the main character in a setting; do not plan dot-to-dots, mazes, sequencing charts or world maps as the picture.`,
        true,
      );
      const data = JSON.parse(text.replace(/^```(?:json)?|```$/g, "").trim()) as {
        styleBible?: string;
        sections?: { title?: string; summary?: string }[];
      };
      const sections: Section[] = (data.sections ?? []).map((s, i) => ({
        id: `s${Date.now().toString(36)}${i}`,
        title: String(s.title ?? `Section ${i + 1}`),
        summary: String(s.summary ?? ""),
        draft: "",
      }));
      return { styleBible: String(data.styleBible ?? ""), sections };
    }

    case "draft_section": {
      const idx = book.sections.findIndex((s) => s.id === p.sectionId);
      if (idx < 0) throw new Error("Section not found");
      if (book.sections[idx].locked) throw new Error(`"${book.sections[idx].title}" is locked, so it was not redrafted. Unlock it first if you really want a new draft.`);
      const text = await draftOne(book, idx, which, ctx);
      const prev = book.sections[idx].draft;
      if (prev.trim()) {
        // A redraft replaces existing text: refuse an answer that looks cut off, and keep what was there.
        const chk = checkRevision(prev, text, { stop: lastStop, maxShrink: 0.5 });
        if (!chk.ok) throw new Error(`The new draft looks incomplete (${chk.reasons.join("; ")}). Your existing text was kept. Try again, or use Sonnet.`);
        if (p.propose) {
          // Revision mode: hold the new draft as a proposal. The chapter keeps its current text until the author accepts.
          const sec = book.sections[idx];
          const fresh = await getBook(book.id);
          if (fresh) {
            fresh.proposals = { ...(fresh.proposals ?? {}), [sec.id]: { text, at: new Date().toISOString(), baseSum: checksum(prev), changes: [`New draft: ${(prev.match(/\S+/g) ?? []).length.toLocaleString()} → ${(text.match(/\S+/g) ?? []).length.toLocaleString()} words`], key: "redraft" } };
            fresh.updatedAt = new Date().toISOString();
            await putBook(fresh);
          }
          return {};
        }
      }
      const sections = book.sections.map((s, i) => (i === idx ? { ...s, draft: text } : s));
      return { sections };
    }

    case "back_blurb": {
      const kdp = book.kdp as { htmlDescription?: string } | undefined;
      const desc = (kdp?.htmlDescription ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 1500);
      const fiction = book.mode === "fiction";
      const shape = fiction
        ? `Write the BACK COVER text for this paperback novel. Plain text only, in this exact shape:
Line 1: a hook line, 5-12 words, no quotation marks.
(blank line)
Two short paragraphs, 70-110 words in total. Paragraph 1 sets up the place, the people and what is at stake. Paragraph 2 raises the central dilemma and the clock. Third person, present tense, concrete names and numbers from THE STORY below. Do not reveal the ending or any secret the story keeps for later.
(blank line)
One closing tagline line, 4-10 words.
No bullet lines. Do not mention Amazon, KDP, reviews or awards. Do not repeat the book title. Return only the text.`
        : `Write the BACK COVER text for this paperback. Plain text only, in this exact shape:
Line 1: a hook headline, 4-9 words, no quotation marks, no full stop needed.
(blank line)
One paragraph of 45-75 words that sells the book to the buyer (parent, gift giver or the reader), concrete and specific to THIS book, no clichés like "unleash" or "embark".
(blank line)
Three bullet lines, each starting with "- ", each 4-9 words, naming real contents or benefits from this book.
Do not mention Amazon, KDP, reviews or awards. Do not make medical or guaranteed-result claims. Do not repeat the book title. Return only the text.`;
      const story = fiction
        ? `THE STORY (scene plan, use for facts and stakes only):\n${book.sections.slice(0, 40).map((x, i) => `${i + 1}. ${x.title}: ${(x.summary || "").replace(/\s+/g, " ").slice(0, 140)}`).join("\n").slice(0, 4500)}\n\nNOTES: ${(book.notes || "(none)").slice(0, 1200)}`
        : `SECTION TITLES: ${book.sections.map((x) => x.title).slice(0, 40).join(" | ")}`;
      const text = await claude(
        `${ctx}

STYLE BIBLE
${(book.styleBible || "(none)").slice(0, fiction ? 3000 : 1800)}

${story}
KDP DESCRIPTION (if any): ${desc || "(none yet)"}

${shape}`,
        which,
        fiction ? 900 : 700,
      );
      const clean = text.replace(/^```[a-z]*|```$/g, "").trim();
      if (!clean) throw new Error("The AI returned nothing. Nothing was changed.");
      return { cover: { ...(book.cover ?? {}), backBlurb: clean } };
    }

    case "extend_outline": {
      const n = Math.min(20, Math.max(2, Math.round(Number(p.count) || 10)));
      const have = book.sections;
      const last = have.slice(-6).map((s, i) => `${have.length - Math.min(6, have.length) + i + 1}. ${s.title}: ${(s.summary || s.draft).replace(/\s+/g, " ").slice(0, 220)}`).join("\n");
      const kindHint = book.mode === "gamebook"
        ? `This is a gamebook. Group the new pages into quests. Each quest is: one map/start page, 3-4 gate pages (a trivia question with 3 choices and a deductive clue), one checkpoint page, 1-2 detour pages (a funny wrong turn that leads back; put the word "Detour" in the title) and one victory page (put the word "Victory" in the title). Use fresh locations and fresh trivia topics that are NOT already covered by the existing pages.`
        : book.mode === "fiction"
          ? `Continue the story with new scenes that follow from the last ones and the style bible. Each summary names the point-of-view character, what they want, what blocks them and how the scene ends. Do not repeat or resolve anything the existing plan has not reached.`
          : `Continue the book with sections that fit the mode and the style bible. Do not repeat anything already planned.`;
      const text = await gemini(
        `${ctx}

STYLE BIBLE
${book.styleBible || "(none yet)"}

EXISTING SECTIONS (${have.length} so far). Titles: ${have.map((s) => s.title).join(" | ")}
The last ones in detail:
${last || "(none)"}

Add exactly ${n} NEW sections after the existing ones. ${kindHint}
Return ONLY JSON: [{"title": string, "summary": string}] with exactly ${n} items. Each summary is 1-3 plain sentences. Never put print or layout specifications into a summary. Titles must be different from every existing title.`,
        true,
      );
      let arr: { title?: string; summary?: string }[];
      try { arr = JSON.parse(text.replace(/^```(?:json)?|```$/g, "").trim()); } catch { throw new Error("The AI's answer could not be read. Nothing was added; try again."); }
      const made = (Array.isArray(arr) ? arr : []).filter((x) => x && String(x.title ?? "").trim());
      if (!made.length) throw new Error("The AI returned no new pages. Nothing was added; try again.");
      const stamp = Date.now().toString(36);
      const taken = new Set(have.map((s) => s.title.trim().toLowerCase()));
      const fresh: Section[] = made
        .filter((x) => !taken.has(String(x.title).trim().toLowerCase()))
        .map((x, i) => ({ id: `${stamp}${i}`, title: String(x.title).trim(), summary: String(x.summary ?? "").trim(), draft: "", ...(book.mode === "gamebook" && /detour/i.test(String(x.title)) ? { kind: "detour" as const } : {}) }));
      if (!fresh.length) throw new Error("The AI only repeated existing titles. Nothing was added; try again.");
      return { sections: [...have, ...fresh] };
    }

    case "shorten_section": {
      const idx = book.sections.findIndex((s) => s.id === p.sectionId);
      if (idx < 0) throw new Error("Section not found");
      const cur = book.sections[idx];
      if (cur.locked) throw new Error(`"${cur.title}" is locked, so it was not shortened. Unlock it first.`);
      if (!cur.draft.trim()) throw new Error("This section has no text to shorten.");
      const text = await shortenText(cur.draft, PLANNER_LIMIT, which, cur.title);
      if (!text) throw new Error("The AI returned nothing. Nothing was changed.");
      return { sections: book.sections.map((s, i) => (i === idx ? { ...s, draft: text } : s)) };
    }

    case "split_section": {
      const idx = book.sections.findIndex((s) => s.id === p.sectionId);
      if (idx < 0) throw new Error("Section not found");
      const cur = book.sections[idx];
      if (cur.locked) throw new Error(`"${cur.title}" is locked, so it was not split. Unlock it first.`);
      const source = (cur.draft.trim() || cur.summary).trim();
      if (wordCount(source) < 120) throw new Error("This section is short enough already.");
      const n = Math.min(6, Math.max(2, Math.ceil(wordCount(source) / 250)));
      const raw = await claude(
        `${ctx}

Split the planner section below into ${n} separate printed pages, in order. Each page: a short clear title, and at most 250 words of page text (never more than ${PLANNER_LIMIT}). Keep the same Markdown style. Keep the best guidance from the source; if the source is cut off mid-sentence or mid-table, finish that thought briefly. No coloring-book or child wording.
Return ONLY JSON: [{"title": string, "draft": string}] with exactly ${n} items.

SECTION TITLE: ${cur.title}

SOURCE:
${source}`,
        which,
        6000,
      );
      let parts: { title?: string; draft?: string }[];
      try { parts = JSON.parse(raw.replace(/^```(?:json)?|```$/g, "").trim()); } catch { throw new Error("The AI's answer could not be read. Nothing was changed; try again."); }
      parts = (Array.isArray(parts) ? parts : []).filter((x) => x && String(x.draft ?? "").trim());
      if (parts.length < 2) throw new Error("The AI did not split the section. Nothing was changed; try again.");
      const stamp = Date.now().toString(36);
      const made: Section[] = parts.map((x, k) => ({ ...cur, id: `${stamp}${k}`, title: String(x.title ?? `${cur.title} (${k + 1}/${parts.length})`).trim() || `${cur.title} (${k + 1})`, summary: k === 0 ? cur.summary : "", draft: String(x.draft).trim() }));
      return { sections: [...book.sections.slice(0, idx), ...made, ...book.sections.slice(idx + 1)] };
    }

    case "draft_all": {
      const todo = book.sections.map((s, i) => i).filter((i) => !book.sections[i].locked && !["coloring", "template", "cutout", "picture"].includes(String(book.sections[i].kind)) && (p.onlyEmpty === false || !book.sections[i].draft.trim()));
      if (!todo.length) throw new Error(book.sections.some((s) => s.locked) ? "Nothing to draft: every unlocked section already has a draft (locked chapters are never redrafted)." : "Every section already has a draft.");
      let done = 0;
      const t0 = Date.now();
      for (const idx of todo) {
        // Netlify stops background jobs after 15 minutes; pause cleanly before that so the book is never left locked.
        if (done > 0 && Date.now() - t0 > 8 * 60 * 1000) throw new Error(`Paused after ${done} of ${todo.length} sections to stay inside the 15-minute limit. Drafts so far are saved; press Draft all again and choose "only empty" to continue.`);
        await setJob(book.id, { jobAction: `draft_all:${done + 1}/${todo.length}` });
        let text: string;
        try {
          text = await draftOne(book, idx, which, ctx);
          const prevDraft = book.sections[idx].draft;
          if (prevDraft.trim()) {
            const chk = checkRevision(prevDraft, text, { stop: lastStop, maxShrink: 0.5 });
            if (!chk.ok) throw new Error(`the new draft looks incomplete (${chk.reasons.join("; ")}); the existing text was kept`);
          }
        } catch (err) {
          throw new Error(`Stopped at section ${idx + 1} (${book.sections[idx].title}) after ${done} of ${todo.length}: ${err instanceof Error ? err.message : String(err)}. Drafts so far are saved; press Draft all again to continue.`);
        }
        book.sections = book.sections.map((s, i) => (i === idx ? { ...s, draft: text } : s));
        // Save each section as it finishes, so nothing is lost if a later one fails.
        const fresh = await getBook(book.id);
        if (fresh) {
          fresh.sections = fresh.sections.map((s) => (s.id === book.sections[idx].id ? { ...s, draft: text } : s));
          fresh.updatedAt = new Date().toISOString();
          await putBook(fresh);
        }
        done++;
      }
      return {};
    }

    case "review_book": {
      // Review #2: Pre-Cover Proofread & Formatting QA. Strictly spelling, tags, consistency, artwork and reading level.
      // A long book is read in parts of about 30,000 words, so nothing is cut off, and the findings are joined.
      const parts = book.sections.map((sec, i) => `## SECTION ${i + 1}: ${sec.title}\n${sec.draft || sec.summary}`);
      const batches = splitBatches(parts.map((t) => (t.match(/\S+/g) ?? []).length), 30000);
      const toddler = book.mode === "storybook";
      const allChecks = automatedChecks(book);
      const reviewPart = async (idxs: number[], note: string) => {
        const nums = new Set(idxs.map((i) => i + 1));
        const checks = batches.length > 1
          ? allChecks.split("\n").filter((l) => { const m = /^Section (\d+) /.exec(l); return !m || nums.has(Number(m[1])); }).join("\n")
          : allChecks;
        const manuscript = idxs.map((i) => parts[i]).join("\n\n");
        const text = await gemini(
          `${ctx}

STYLE BIBLE
${book.styleBible || "(none)"}

AUTOMATED CHECKS (already run by the Studio, treat as facts)
${checks}

MANUSCRIPT${note}
${manuscript || "(no sections yet)"}

You are a proofreader and print-formatting QA editor running just BEFORE the cover. Stay strictly inside: spelling, grammar and typos; consistency of names and Tagalog or other special terms; broken "[" brackets or missing [TAG] blocks; Answer Key vs Worksheet accuracy (every answer must match its question); missing section artwork; reading-level and format consistency for the audience "${book.audience || "not set"}". ${toddler ? "This is a toddler STORYBOOK: it must contain NO elementary fill-in Word Bank drills, no spelling worksheets and no answer keys; flag any that exist and any wording too hard for the age." : ""} Do NOT comment on plot, market or structure.

Return ONLY JSON: {"review": string, "reviewFixes": [{"id": string, "title": string, "detail": string, "target": "sections"}]}.
"review" is readable Markdown QA notes with headings "## Spelling & grammar", "## Names & special terms", "## Tags & formatting", "## Answer Key vs Worksheet", "## Artwork", "## Reading level" (write "No problems found." under a heading that is clean). Mention sections by number and title.
"reviewFixes" has at most 12 specific, separate fixes (a short imperative title and a detail naming the section and the exact words). Empty array if nothing needs fixing.`,
          true,
        );
        return parseJson<{ review?: string; reviewFixes?: unknown }>(text);
      };
      if (batches.length <= 1) {
        const data = await reviewPart(batches[0] ?? [], "");
        return { review: String(data.review ?? "").trim() || "No problems found.", reviewFixes: cleanFixes(data.reviewFixes, ["sections"]), reviewSelected: [] };
      }
      const t0 = Date.now();
      const reviews: string[] = [];
      const fixes: ReturnType<typeof cleanFixes> = [];
      const seen = new Set<string>();
      let reviewed = 0;
      for (let k = 0; k < batches.length; k++) {
        if (k > 0 && Date.now() - t0 > 10 * 60 * 1000) { reviews.push(`# Not reviewed\nSections ${batches[k][0] + 1} to ${book.sections.length} were not reached before the 15-minute limit. Run the review again after fixing the items below.`); break; }
        await setJob(book.id, { jobAction: `review_book:${k + 1}/${batches.length}` });
        const first = batches[k][0] + 1, last = batches[k][batches[k].length - 1] + 1;
        const data = await reviewPart(batches[k], ` (PART ${k + 1} OF ${batches.length}: sections ${first} to ${last}. The other parts are reviewed separately, so do not flag something only because it is explained elsewhere.)`);
        reviews.push(`# Part ${k + 1} of ${batches.length} (sections ${first} to ${last})\n\n${String(data.review ?? "").trim() || "No problems found."}`);
        for (const f of cleanFixes(data.reviewFixes, ["sections"])) {
          const t = f.title.toLowerCase();
          if (seen.has(t)) continue;
          seen.add(t);
          fixes.push({ ...f, id: `p${k + 1}-${f.id}`.slice(0, 30) });
        }
        reviewed++;
      }
      return { review: `Reviewed in ${reviewed} part${reviewed === 1 ? "" : "s"} (about 30,000 words each) so nothing was cut off.\n\n${reviews.join("\n\n")}`, reviewFixes: fixes.slice(0, 24), reviewSelected: [] };
    }

    case "fill_details": {
      const text = await gemini(
        `${ctx}

NOTES AND IDEAS
${book.notes || "(none yet)"}

MARKET RESEARCH
${book.research || "(none yet)"}

Suggest the core details for this book from the notes and research. Return ONLY JSON: {"title": string, "subtitle": string, "audience": string, "mode": "activity"|"storybook"|"nonfiction"|"fiction"|"planner"|"gamebook"|"tracing", "styleBible": string}.
- title: a strong, searchable title (max 8 words). subtitle: keyword-rich, under 150 characters, says who it is for and what is inside, no claims we cannot deliver.
- audience: plain words, include the age range (for example "Girls ages 8-12, and the parents who buy for them").
- mode: the best-fitting book type.
- styleBible: 200-400 words covering voice, reading level, visual style, recurring characters or motifs, layout rules for the trim size, and a line starting "Avoid:" with things never to do. Use the reserved-names rules above; never reuse a reserved name or animal.`,
      );
      const d = parseJson<{ title?: string; subtitle?: string; audience?: string; mode?: string; styleBible?: string }>(text);
      const patch: Partial<Book> = {};
      const filled: string[] = [], kept: string[] = [];
      const sub = String(d.subtitle ?? "").trim().slice(0, 200);
      if (!book.subtitle?.trim() && sub) { patch.subtitle = sub; filled.push("Subtitle"); } else if (book.subtitle?.trim()) kept.push("Subtitle");
      const aud = String(d.audience ?? "").trim().slice(0, 200);
      if (!book.audience?.trim() && aud) { patch.audience = aud; filled.push("Audience"); } else if (book.audience?.trim()) kept.push("Audience");
      const sb = String(d.styleBible ?? "").trim().slice(0, 8000);
      if (!book.styleBible?.trim() && sb) { patch.styleBible = sb; filled.push("Style Bible"); } else if (book.styleBible?.trim()) kept.push("Style Bible");
      const ideas: string[] = [];
      if (d.title && d.title.trim() && d.title.trim() !== book.title) ideas.push(`Title idea: ${d.title.trim()}`);
      if (d.mode && d.mode !== book.mode) ideas.push(`Studio type idea: ${d.mode}`);
      const prev = (book.studio ?? {}) as Record<string, unknown>;
      return { ...patch, studio: { ...prev, detailsFill: { at: new Date().toISOString(), filled, kept, ideas } } };
    }

    case "market_research": {
      const text = await gemini(
        `${ctx}

NOTES AND IDEAS
${book.notes || "(none yet)"}

You are a KDP market analyst for a small publisher. Using general knowledge of the Amazon KDP market (you have no live Amazon data, so say plainly where something should be checked on Amazon), write a niche analysis as Markdown with exactly these headings:
## Target Buyer
## Positioning Angle
## Market Fit
## 5 Must-Include Features
## Keyword Gaps
Be specific and short. In "Market Fit" say what competing books in this niche usually do and where this book can be different. Under "Keyword Gaps" list phrases buyers may search that the notes do not yet use. Never invent sales numbers.`,
      );
      return { research: text };
    }

    case "pre_review": {
      // Review #1: Idea, Market & Age-Fit Review, before outlining.
      const text = await gemini(
        `${ctx}

MARKET RESEARCH
${book.research?.trim() || "(not run)"}

NOTES (rough ideas, storyline options, or a finished plan)
${book.notes || "(none yet)"}

STYLE BIBLE
${book.styleBible || "(none yet)"}

TARGET AGE / AUDIENCE: ${book.audience || "(not set)"}

AUTHOR'S QUESTION
${book.reviewQuestion?.trim() || "(none)"}

You are a story coach and market editor reviewing a book BEFORE it is outlined. Judge market positioning, the hook, storyline options, age-appropriateness for the stated audience (an 18-month to 4-year-old toddler needs very different text, length, vocabulary and activities than a Grade 1-3 reader), pacing, and character roles. Work only from the material above.

Inside "review" write Markdown. If the notes hold TWO OR MORE storyline options (Option A and Option B, or "either ... or"), include "## Head-to-head" (reader appeal, pacing, market fit, illustration and activity potential), then "## Recommendation" naming the stronger one and exactly WHY. If they hold one plan, include "## Continuity and style check". If they are messy rough ideas, start with "## What I understood" (3-5 bullets). Always include "## Market positioning and hook", "## Age fit" and "## Pacing and character roles". If the author asked a question, answer it under "## Answer to your question".

Return ONLY JSON: {"review": string, "reviewFixes": [{"id": string, "title": string, "detail": string, "target": "notes" | "styleBible"}]}.
"reviewFixes" has at most 10 concrete, separate changes. Each title starts with a verb. Use target "notes" for plot, storyline, structure or content changes and "styleBible" for voice, reading level, visual style, recurring characters or layout rules. Do not rewrite the whole notes.`,
        true,
      );
      const data = parseJson<{ review?: string; reviewFixes?: unknown }>(text);
      return { preReview: String(data.review ?? "").trim(), preReviewFixes: cleanFixes(data.reviewFixes, ["notes", "styleBible"]), preReviewSelected: [] };
    }

    case "apply_review": {
      const picked = (book.preReviewFixes ?? []).filter((f) => (book.preReviewSelected ?? []).includes(f.id));
      const extra = book.reviewDirection?.trim();
      if (!picked.length && !extra) throw new Error("Tick at least one fix, or type extra instructions, then apply.");
      // The AI rewrite is capped at 12,000 characters of Notes and 8,000 of Style Bible. A longer document would be cut short, so refuse instead.
      if (book.notes.length > 12000 || book.styleBible.length > 8000) throw new Error(`Apply is switched off for this book because the Notes (${book.notes.length.toLocaleString()} characters) or Style Bible (${book.styleBible.length.toLocaleString()}) are longer than the AI rewrite can safely hold (12,000 and 8,000). Nothing was changed. Edit those two boxes by hand instead.`);
      const text = await gemini(
        `${ctx}

CURRENT NOTES
${book.notes || "(none)"}

CURRENT STYLE BIBLE
${book.styleBible || "(none)"}

REVIEW (for background only)
${book.preReview || "(none)"}

FIXES THE AUTHOR CHECKED (apply exactly these and nothing else from the review)
${picked.map((f, i) => `${i + 1}. [${f.target}] ${f.title}: ${f.detail}`).join("\n") || "(none checked)"}

EXTRA INSTRUCTIONS FROM THE AUTHOR (these override everything; if they name a winning storyline, lock it in and remove the losing options)
${extra || "(none)"}

Rewrite the NOTES and the STYLE BIBLE so they incorporate ONLY the checked fixes and the extra instructions. Rules: keep every fact, name and detail the author wrote unless a checked fix changes it; do not apply unchecked suggestions; do not invent new characters, places or plot; keep lists and headings readable; Notes under 7000 characters; Style Bible 200-400 words covering voice and reading level, visual style, recurring characters (with the exact names and details already given), layout rules, and things to avoid. Return ONLY JSON: {"notes": string, "styleBible": string, "appliedChanges": string[]} where appliedChanges is a bulleted-style list of short plain sentences, one per concrete change you really made (say what changed and where).`,
        true,
      );
      const data = parseJson<{ notes?: string; styleBible?: string; appliedChanges?: unknown }>(text);
      if (!data.notes?.trim() || !data.styleBible?.trim()) throw new Error("The AI returned an empty Notes or Style Bible. Nothing was changed.");
      const notes = String(data.notes).slice(0, 12000), styleBible = String(data.styleBible).slice(0, 8000);
      const claimed = Array.isArray(data.appliedChanges) ? data.appliedChanges.map((x) => String(x).slice(0, 220)).slice(0, 15) : [];
      const proof = [...(notes !== book.notes ? ["Notes updated"] : []), ...(styleBible !== book.styleBible ? ["Style Bible updated"] : [])];
      return {
        previousNotesBackup: book.notes,
        previousStyleBibleBackup: book.styleBible,
        notes,
        styleBible,
        lastApplied: { kind: "idea" as const, at: new Date().toISOString(), changes: [...proof, ...(claimed.length ? claimed : ["(the AI listed no individual changes)"])] },
      };
    }

    case "apply_polish": {
      const picked = (book.reviewFixes ?? []).filter((f) => (book.reviewSelected ?? []).includes(f.id));
      const extra = book.polishDirection?.trim();
      if (!picked.length && !extra) throw new Error("Tick at least one fix, or type extra instructions, then apply.");
      const todo = book.sections.map((_, i) => i).filter((i) => book.sections[i].draft.trim() && !book.sections[i].locked);
      if (!todo.length) throw new Error(book.sections.some((s) => s.locked && s.draft.trim()) ? "Every drafted section is locked, so nothing was changed. Unlock the chapters you want fixed." : "There are no drafted sections to fix.");
      const backup = book.sections.map((sec) => ({ ...sec }));
      const log: string[] = [];
      const lockedCount = book.sections.filter((s) => s.locked && s.draft.trim()).length;
      if (lockedCount) log.push(`${lockedCount} locked chapter${lockedCount === 1 ? "" : "s"} skipped (not changed).`);
      let done = 0;
      const t0 = Date.now();
      const runKey = checksum(`${picked.map((f) => `${f.id}${f.title}${f.detail}`).join("|")}|${extra ?? ""}|${which}`);
      for (const idx of todo) {
        const sec0 = book.sections[idx];
        // Continuing a paused run: a chapter already proposed for the same fixes and the same text is not redone.
        if (p.propose && book.proposals?.[sec0.id]?.key === runKey && book.proposals[sec0.id].baseSum === checksum(sec0.draft)) { done++; continue; }
        // Netlify stops background jobs after 15 minutes; pause cleanly before that so the book is never left locked.
        if (done > 0 && Date.now() - t0 > 8 * 60 * 1000) throw new Error(`Paused after ${done} of ${todo.length} chapters to stay inside the 15-minute limit.${p.propose ? " Proposed changes so far are kept; press Apply again to continue with the rest (chapters already proposed are skipped)." : " Chapters fixed so far are saved; use Undo to restore the originals, or Apply again to continue."}`);
        await setJob(book.id, { jobAction: `apply_polish:${done + 1}/${todo.length}` });
        const sec = book.sections[idx];
        const tagged = TAGGED_MODES.has(book.mode);
        let text: string;
        try {
          text = await claude(
            `${ctx}

STYLE BIBLE
${book.styleBible || "(none)"}

FIXES THE AUTHOR CHECKED (apply only these)
${picked.map((f, i) => `${i + 1}. ${f.title}: ${f.detail}`).join("\n") || "(none checked)"}

EXTRA INSTRUCTIONS FROM THE AUTHOR (override the fixes)
${extra || "(none)"}

SECTION ${idx + 1} TO FIX
Title: ${sec.title}
${sec.draft}

Change this section ONLY where a checked fix or the extra instructions affects it. If none affects it, return it exactly as it is. Keep everything else word for word. ${tagged ? `Return the same tagged blocks in the same order and format, nothing else.\n\n${formatFor(book.mode)}\n\n${CLEAN_RULES}` : "Return the full revised section as Markdown."}`,
            which,
            // Room for the whole chapter: the old fixed limit cut long chapters off and saved the cut-off text.
            tokensFor(sec.draft),
          );
        } catch (err) {
          throw new Error(`Stopped at section ${idx + 1} (${sec.title}) after ${done} of ${todo.length}: ${err instanceof Error ? err.message : String(err)}. Fixed sections so far are saved; use Undo to restore the originals.`);
        }
        // Completeness guard: never overwrite a chapter with cut-off or shortened text. The original stays and the log says why.
        const chk = checkRevision(sec.draft, text, { stop: lastStop });
        if (!chk.ok) {
          log.push(`Section ${idx + 1} (${sec.title}): NOT changed, the AI's answer looked incomplete (${chk.reasons.join("; ")}).`);
          done++;
          continue;
        }
        if (p.propose) {
          // Revision mode: the chapter is NOT changed. The rewrite waits as a proposal until the author accepts it.
          if (normalizeText(text) === normalizeText(sec.draft)) { done++; continue; }
          const changes = diffSummary(sec.draft, text, `Section ${idx + 1} (${sec.title})`, 6);
          const fresh = await getBook(book.id);
          if (fresh) {
            fresh.proposals = { ...(fresh.proposals ?? {}), [sec.id]: { text, at: new Date().toISOString(), baseSum: checksum(sec.draft), changes, key: runKey } };
            fresh.updatedAt = new Date().toISOString();
            await putBook(fresh);
          }
          log.push(`Section ${idx + 1} (${sec.title}): change proposed, waiting for your approval.`);
          done++;
          continue;
        }
        log.push(...diffSummary(sec.draft, text, `Section ${idx + 1} (${sec.title})`));
        book.sections = book.sections.map((x, i) => (i === idx ? { ...x, draft: text } : x));
        const fresh = await getBook(book.id);
        if (fresh) {
          fresh.sections = fresh.sections.map((x) => (x.id === sec.id ? { ...x, draft: text } : x));
          fresh.previousSectionsBackup = backup;
          fresh.updatedAt = new Date().toISOString();
          await putBook(fresh);
        }
        done++;
      }
      if (p.propose) log.unshift("Nothing has been changed yet. Each proposed change below waits for you to accept or reject it.");
      return { lastApplied: { kind: "qa" as const, at: new Date().toISOString(), changes: log.length ? log.slice(0, 60) : ["No section needed a change."], ...(p.propose ? { proposed: true } : {}) } };
    }

    case "fill_template": {
      const todo = book.sections.filter((s) => s.tpl && tplDef(s.tpl) && (p.sectionId ? s.id === p.sectionId : true));
      if (!todo.length) throw new Error("No template sections to fill.");
      let done = 0, skipped = 0;
      const sections = book.sections.map((s) => ({ ...s }));
      for (const sec of todo) {
        const def = tplDef(sec.tpl)!;
        // Only the template's own word fields count (a letter page always stores its letter, which must not make it look filled).
        const have = def.fields.some((f) => (sec.data?.[f.key] ?? "").trim()) && !p.sectionId;
        if (have) { skipped++; continue; }
        await setJob(book.id, { jobAction: `fill_template:${++done}/${todo.length}` });
        const out = await claude(
          `${ctx}

STYLE BIBLE (voice only matters here)
${book.styleBible || "(none yet)"}

PAGE: ${sec.title}
PAGE PURPOSE: ${sec.summary || "(none)"}
TEMPLATE: ${def.label}. ${def.ai}
${sec.data?.letter ? `LETTER: ${sec.data.letter} (upper and lower case)` : ""}

Return ONLY JSON with exactly these string fields: ${def.fields.map((f) => `"${f.key}" (${f.label})`).join(", ")}. Multi-line fields use "\n" between lines. No markdown, no numbering.`,
          which,
        );
        let data: Record<string, unknown> = {};
        try { data = parseJson<Record<string, unknown>>(out); } catch { throw new Error(`The AI answer for "${sec.title}" could not be read. Press Fill words again.`); }
        const idx = sections.findIndex((x) => x.id === sec.id);
        const merged: Record<string, string> = { ...(sec.data ?? {}) };
        for (const f of def.fields) merged[f.key] = String(data[f.key] ?? "").replace(/\r/g, "").trim().slice(0, 1500);
        sections[idx] = { ...sections[idx], data: merged };
        const fresh = await getBook(book.id);
        if (fresh) { fresh.sections = fresh.sections.map((x) => (x.id === sec.id ? { ...x, data: merged } : x)); await putBook(fresh); }
      }
      if (!done && skipped) throw new Error("Every template page already has words, so nothing was filled. To redo one page, open it and press its own Fill button.");
      return { sections };
    }

    case "import_review": {
      const pasted = String((book.studio as { outsideReview?: string } | undefined)?.outsideReview ?? "").trim();
      if (!pasted) throw new Error("Paste the reviewer's notes first.");
      const list = book.sections.map((s, i) => `${i + 1}. ${s.title}`).join("\n");
      const text = await gemini(
        `${ctx}

SECTIONS OF THIS BOOK
${list || "(none)"}

AN OUTSIDE REVIEWER WROTE THIS ABOUT THE BOOK
${pasted.slice(0, 9000)}

Turn the reviewer's notes into separate, concrete, checkable fixes that the author can tick and apply to the SECTION TEXT. Skip anything that is only about pictures or the cover (the author fixes those by hand) and anything that is praise. Each fix names the section number(s) it touches in its title when it is specific to one.
Return ONLY JSON: {"summary": string (2-4 sentences, what the reviewer found), "fixes": [{"id": string, "title": string, "detail": string, "target": "sections"}]}. At most 15 fixes. Titles start with a verb.`,
        true,
      );
      const data = parseJson<{ summary?: string; fixes?: unknown }>(text);
      return { review: `Imported outside review\n\n${String(data.summary ?? "").trim()}`, reviewFixes: cleanFixes(data.fixes, ["sections"]), reviewSelected: [] };
    }

    case "title_ideas": {
      const text = await gemini(
        `${ctx}

NOTES
${book.notes.slice(0, 3000) || "(none)"}

MARKET RESEARCH
${(book.research || "(none)").slice(0, 3000)}

You are a KDP title strategist. Give 10 title and subtitle options for this book. Rules: the title is short and memorable; the subtitle carries the main search words naturally; no trademarks, no brand names, no "best", "#1" or price words; title + subtitle together under 200 characters; do not reuse character names reserved by other books.
Also give 6 exact Amazon search strings the author should type into Amazon to check for competing titles with the same name (for example "Vision Board 2027" clip art book).
Return ONLY JSON: {"options": [{"title": string, "subtitle": string, "why": string}], "searches": string[]}.`,
        true,
      );
      const data = parseJson<{ options?: unknown; searches?: unknown }>(text);
      const options = (Array.isArray(data.options) ? data.options : []).slice(0, 10).map((o) => { const r = (o ?? {}) as Record<string, unknown>; return { title: String(r.title ?? "").slice(0, 120), subtitle: String(r.subtitle ?? "").slice(0, 160), why: String(r.why ?? "").slice(0, 200) }; }).filter((o) => o.title);
      const searches = (Array.isArray(data.searches) ? data.searches : []).slice(0, 8).map((x) => String(x).slice(0, 120));
      const prev = (book.studio ?? {}) as Record<string, unknown>;
      return { studio: { ...prev, titleIdeas: { at: new Date().toISOString(), options, searches, results: (prev.titleIdeas as { results?: string } | undefined)?.results ?? "" } } };
    }

    case "originality_review": {
      const body = book.sections.map((s, i) => `## ${i + 1}. ${s.title}\n${s.draft || s.summary}`).join("\n\n").slice(0, book.mode === "fiction" ? 300000 : 60000);
      if (!body.trim()) throw new Error("There is no text to review yet.");
      const text = await gemini(
        `You are an originality and copyright-risk reviewer for a self-published KDP book. No tool can prove a book is free of plagiarism, so you report RISK only.
BOOK: ${book.title} (${book.mode}). Audience: ${book.audience || "n/a"}.

TEXT
${body}

Report in Markdown with these sections: "## Overall risk" (Low, Medium or High, one sentence why), "## Passages that read like well-known material" (quote at most 12 words of each, say what it resembles and why; write "None found" if none), "## Generic or templated wording" (phrases an AI or template would repeat across many books), "## Names, brands and trademarks" (anything that needs checking), "## Facts to verify" (factual claims a reader could dispute), "## What to do next" (3-5 concrete steps, including pasting a few distinctive sentences into a search engine and a plagiarism checker you trust). Be honest and specific; do not invent matches.`,
      );
      const prev = (book.studio ?? {}) as Record<string, unknown>;
      return { studio: { ...prev, originality: `${new Date().toISOString().slice(0, 10)}\n\n${text.trim()}` } };
    }

    case "extract_workbook": {
      const manuscript = book.sections.map((s) => `## ${s.title}\n${s.draft || s.summary}`).join("\n\n");
      const text = await claude(
        `${ctx}

SOURCE MANUSCRIPT
${manuscript || book.notes || "(no sections yet)"}

Build the companion workbook content as Markdown. For each chapter or section: 3 key takeaways, 2 scenario prompts ("It's 4:50 pm and ..."), a short self-check, and a one-page checklist. Finish with a one-page quick-reference. Use only ideas that appear in the source.`,
        which,
      );
      return { workbook: text };
    }
  }
}

export default async (req: Request): Promise<Response> => {
  const denied = checkAuth(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let payload: Payload;
  try {
    payload = (await req.json()) as Payload;
  } catch {
    return json({ error: "Bad JSON" }, 400);
  }

  await setJob(payload.bookId, { jobStatus: "running", jobAction: payload.action, jobError: "" });
  try {
    const result = await run(payload);
    await setJob(payload.bookId, { ...result, jobStatus: "done", jobError: "" });
  } catch (err) {
    await setJob(payload.bookId, {
      jobStatus: "error",
      jobError: err instanceof Error ? err.message : String(err),
    });
  }
  return json({ ok: true });
};
