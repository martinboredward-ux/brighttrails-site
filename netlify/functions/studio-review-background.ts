import type { Config } from "@netlify/functions";
import Anthropic from "@anthropic-ai/sdk";
import { checkAuth, getRole } from "../lib/studio-auth.ts";
import { getBook, studioStore } from "../lib/studio-store.ts";
import { logUsage } from "../lib/studio-settings.ts";
import { wordCount } from "../lib/integrity.ts";
import {
  REVIEW_MODELS, classifyFailure, contextBlock, estimateTokens, isRetryable, manuscriptSums, retryDelaySeconds, preflight, readHeader, sameSums,
  type BatchRecord, type ContextOptions, type Diagnostics, type ModelKey, type ReviewRun, type ReviewScope,
} from "../lib/review-scope.ts";

// Editorial Review. Background function (15-minute limit). STRICTLY READ-ONLY: it reads the book and never writes it.
// Every result is stored under review/<bookId>/<runId>, apart from the manuscript. The Studio polls /api/studio/review.
export const config: Config = {};

interface Body {
  bookId?: string;
  scope?: ReviewScope;
  options?: ContextOptions;
  focus?: string;
  model?: ModelKey;
  /** Run id to continue: only batches that did not finish are sent again. */
  retry?: string;
  /** Test switch: make the first unfinished batch fail as an empty answer, a context-limit error or a timeout. Nothing is sent to the AI. */
  simulate?: "empty" | "context" | "timeout";
  runId?: string;
}

const ID_RE = /^[0-9a-f-]{36}$/;
const key = (bookId: string, id: string) => `review/${bookId}/${id}`;

const SYSTEM = `You are a developmental and line editor reviewing part of a novel for its author. Your review is strictly read-only: you never rewrite or regenerate chapters, and every fix you give is an option for the author to approve.
Rules:
- Use only the manuscript and context supplied. Do not invent missing information, errors, plot or canon. If the style bible, notes or summaries are not supplied, say what you could not verify.
- Report only real findings. Never list an item to say that something is fine, consistent or needs no action, and never pad the review. If an area has no findings, write that area's heading followed by "No findings." and move on.
- Quote the exact manuscript words for each finding, copied character for character. If you cannot quote it exactly, do not report it. Do not correct your own quotation in the text.
- The SECTION numbers in the manuscript can skip (for example 2, 11 or 21) because empty act divider pages are left out on purpose. A skipped number is not a gap, a truncation or a finding. Do not mention it.
- Refer to each chapter by its title, for example "Chapter 4 — The Ghost Registry". The SECTION number in the manuscript is only its position in the book; do not use it in findings.
- Use these severities consistently: Critical (breaks the story or contradicts canon), High (clear error or strong effect on the reader), Medium (worth fixing), Low (small polish). Do not mark a style preference higher than Medium.
- Mark each finding as an objective error, a stylistic recommendation, or something that needs verification against canon (provisional worldbuilding is not an error).
- If a chapter looks incomplete (it stops mid-sentence, has missing sections, or ends abruptly), say so plainly under INCOMPLETE CONTENT.
Begin your answer with exactly these two parts, then the review:
CHAPTERS REVIEWED:
- one line per section you actually received, as "Section number: title (word count)"

INCOMPLETE CONTENT: None, or a plain description of what looks incomplete.

Then, for each area you were asked to evaluate, give findings as: Severity (Critical, High, Medium or Low); Exact quotation; The issue; Proposed correction; Continuity implications; Objective error, stylistic recommendation or needs verification. End with a prioritized editorial action list for this batch that contains only the real findings above, most important first, each naming its chapter by title.`;

const AREAS = [
  "Canon and historical continuity", "Character consistency", "Biological and engineering limitations", "Point-of-view consistency",
  "Narrative pacing", "Repetitive prose and sentence structures", "Dialogue quality", "Grammar and punctuation",
  "Scientific and maritime plausibility", "Caribbean cultural and geographical authenticity",
];

function userPrompt(ctx: string, focus: string, chapters: { n: number; title: string; text: string }[], k: number, total: number): string {
  const ms = chapters.map((c) => `=== SECTION ${c.n}: ${c.title} (${wordCount(c.text)} words) ===\n${c.text}\n=== END OF SECTION ${c.n} ===`).join("\n\n");
  return `${ctx ? `SUPPORTING CONTEXT\n${ctx}\n\n` : "No supporting context was supplied, so say what you could not verify.\n\n"}Evaluate: ${AREAS.map((a, i) => `${i + 1}. ${a}`).join(" ")}
${focus.trim() ? `\nThe author also asks: ${focus.trim().slice(0, 1500)}\n` : ""}${total > 1 ? `\nThis is batch ${k} of ${total}. The other batches are reviewed separately, so do not flag something only because it is explained in a chapter you were not given.\n` : ""}
MANUSCRIPT (${chapters.length} section${chapters.length === 1 ? "" : "s"}, each sent in full; the number is the section's position in the book, the title is its own chapter name)
${ms}`;
}

async function callClaude(model: string, user: string, maxTokens: number): Promise<{ text: string; stop: string | null; inTok?: number; outTok?: number; blocks: string }> {
  // One plain request. (Streaming was tried and the AI gateway ends the stream with no message, so it is not used.) The explicit timeout also lifts the SDK non-streaming size guard.
  const client = new Anthropic({ maxRetries: 0, timeout: 10 * 60 * 1000 });
  const params = { model, max_tokens: maxTokens, system: SYSTEM, messages: [{ role: "user" as const, content: user }] };
  // Thinking is turned off so it cannot use up the answer budget; if the model rejects that, ask for low effort instead.
  const msg = await client.messages.create({ ...params, thinking: { type: "disabled" } }).catch((e) => {
    if (/thinking/i.test(String(e?.message ?? e))) return client.messages.create({ ...params, output_config: { effort: "low" } });
    throw e;
  });
  const counts: Record<string, number> = {};
  for (const c of msg.content) counts[c.type] = (counts[c.type] ?? 0) + 1;
  return { text: msg.content.map((c) => (c.type === "text" ? c.text : "")).join("").trim(), stop: msg.stop_reason ?? null, inTok: msg.usage?.input_tokens, outTok: msg.usage?.output_tokens, blocks: Object.entries(counts).map(([k, v]) => `${k} x${v}`).join(", ") };
}

const wait = (sec: number) => new Promise<void>((res) => setTimeout(res, process.env.STUDIO_TEST_FAST ? 1 : sec * 1000));

/** One batch call, tried again (up to 4 times) after a rate limit or dropped connection, waiting as the provider asks. Stops waiting once the job is well into its time limit. */
async function callWithRetry(model: string, user: string, maxTokens: number, diag: Diagnostics, t0: number) {
  let waited = 0;
  for (let attempt = 1; ; attempt++) {
    diag.attempts = attempt; diag.waitedSeconds = waited;
    try { return await callClaude(model, user, maxTokens); }
    catch (e) {
      const f = classifyFailure(e);
      const delay = retryDelaySeconds(e, f.kind, attempt);
      if (attempt >= 4 || !isRetryable(f.kind, f.status) || Date.now() - t0 + delay * 1000 > 12 * 60 * 1000) throw e;
      await wait(delay); waited += delay;
    }
  }
}

export default async (req: Request): Promise<Response | void> => {
  const denied = checkAuth(req);
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as Body;
  const bookId = String(b.bookId ?? "");
  const guest = getRole(req) === "guest";
  const store = studioStore();
  const book = bookId ? await getBook(bookId) : null;
  if (!book || (guest && book.owner !== "guest")) return;

  let run: ReviewRun | null = null;
  if (b.retry && ID_RE.test(b.retry)) run = (await store.get(key(bookId, b.retry), { type: "json" }).catch(() => null)) as ReviewRun | null;
  const save = () => { if (run) { run.updatedAt = new Date().toISOString(); return store.setJSON(key(bookId, run.id), run); } };

  const model: ModelKey = b.model === "haiku" ? "haiku" : "sonnet";
  if (!run) {
    const id = ID_RE.test(String(b.runId ?? "")) ? String(b.runId) : crypto.randomUUID();
    const scope = b.scope ?? { kind: "book" as const };
    const options = { notes: !!b.options?.notes, styleBible: !!b.options?.styleBible, summaries: !!b.options?.summaries };
    const pf = preflight(book, book.sections, scope, options, model);
    const now = new Date().toISOString();
    run = {
      id, bookId, createdAt: now, updatedAt: now, status: "running", label: pf.label, scope, options, focus: String(b.focus ?? "").slice(0, 1500), model,
      chapters: pf.chapters, skipped: pf.skipped,
      batches: pf.batches.map((idx, n) => ({ n: n + 1, chapters: idx.map((i) => i + 1), status: "pending" as const })),
      before: manuscriptSums(book.sections, pf.batches.flat(), book),
    };
    if (pf.problems.length || !pf.batches.length) {
      run.status = "failed"; run.error = pf.problems.join(" ") || "Nothing to review.";
      await save();
      return;
    }
  } else {
    run.status = "running"; run.error = undefined; run.unchanged = undefined;
    // The proof covers this attempt only: take a fresh baseline, so edits made between the first run and the retry are not mistaken for changes by the review.
    run.before = manuscriptSums(book.sections, run.batches.flatMap((x) => x.chapters.map((n) => n - 1)), book);
    for (const bt of run.batches) if (bt.status !== "done") bt.status = "pending";
  }
  await save();

  const t0 = Date.now();
  const total = run.batches.length;
  const ctx = contextBlock(book, book.sections, run.options);
  let simulate = b.simulate;
  for (const bt of run.batches) {
    if (bt.status === "done") continue;
    if (Date.now() - t0 > 10 * 60 * 1000) break; // leave the rest pending; the author can retry them
    bt.status = "running"; await save();
    const chapters = bt.chapters.map((n) => ({ n, title: book.sections[n - 1].title, text: book.sections[n - 1].draft ?? "" }));
    const words = chapters.reduce((a, c) => a + wordCount(c.text), 0);
    const user = userPrompt(ctx, run.focus, chapters, bt.n, total);
    const diag: Diagnostics = { provider: "Anthropic", model: REVIEW_MODELS[run.model].id, requestWords: wordCount(user), requestTokensEstimated: estimateTokens(wordCount(user), user.length), responseChars: 0 };
    const started = Date.now();
    try {
      let fakeEmpty = false;
      if (simulate) {
        const s = simulate; simulate = undefined;
        fakeEmpty = s === "empty";
        if (s === "context") throw Object.assign(new Error("prompt is too long: simulated context-limit error"), { status: 400 });
        if (s === "timeout") throw Object.assign(new Error("Request timed out (simulated)"), { name: "APIConnectionTimeoutError" });
      }
      await logUsage(`text:${diag.model}:editorial_review`);
      const r: { text: string; stop: string | null; inTok?: number; outTok?: number; blocks?: string } = fakeEmpty ? { text: "", stop: "end_turn" } : await callWithRetry(diag.model, user, REVIEW_MODELS[run.model].outputTokens, diag, t0);
      diag.responseChars = r.text.length; diag.stopReason = r.stop; diag.inputTokens = r.inTok; diag.outputTokens = r.outTok; diag.blocks = r.blocks; diag.httpStatus = 200;
      bt.text = r.text;
      if (!r.text) { diag.failure = "empty_response"; diag.reason = "The AI returned no text."; bt.status = "failed"; }
      else if (r.stop === "max_tokens") { diag.failure = "truncated"; diag.reason = "The answer was cut off at the length limit. Retry, or review fewer chapters at a time."; bt.status = "failed"; }
      else {
        const h = readHeader(r.text);
        bt.reviewed = h.reviewed; bt.incomplete = h.incomplete;
        const missing = chapters.filter((c) => !new RegExp(`(section\\s*${c.n}\\b|${c.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 40)})`, "i").test(h.reviewed.join("\n")));
        if (!h.reviewed.length) { diag.failure = "malformed_response"; diag.reason = "The answer did not start with the required CHAPTERS REVIEWED list."; bt.status = "failed"; }
        else if (missing.length) { diag.failure = "malformed_response"; diag.reason = `The AI did not confirm these chapters: ${missing.map((c) => c.n).join(", ")}.`; bt.status = "failed"; }
        else bt.status = "done";
      }
    } catch (e) {
      const f = classifyFailure(e);
      diag.failure = f.kind; diag.reason = f.reason + ((diag.attempts ?? 1) > 1 ? ` Tried ${diag.attempts} times, waiting ${diag.waitedSeconds} s in total.` : ""); diag.httpStatus = f.status; bt.status = "failed";
    }
    diag.ms = Date.now() - started; bt.diag = diag; bt.at = new Date().toISOString();
    console.log("studio-review", bt.n, bt.status, JSON.stringify(diag));
    await save();
  }

  // Prove the review changed nothing: the chapters (and their locks) must be exactly as they were.
  const after = await getBook(bookId);
  run.unchanged = after ? sameSums(run.before, manuscriptSums(after.sections, run.batches.flatMap((x) => x.chapters.map((n) => n - 1)), after)) : undefined;
  const done = run.batches.filter((x) => x.status === "done").length;
  const pending = run.batches.filter((x) => x.status === "pending").length;
  run.status = done === run.batches.length ? "done" : done > 0 ? "partial" : "failed";
  if (pending) run.error = `${pending} batch${pending === 1 ? "" : "es"} not reached before the time limit. Retry to run them.`;
  await save();
};
