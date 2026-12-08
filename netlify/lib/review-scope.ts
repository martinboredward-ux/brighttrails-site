// Editorial Review: pure helpers shared by the Studio (preflight) and the review job. No I/O, no manuscript changes.
import { fingerprint, splitBatches, wordCount, type Fingerprint } from "./integrity";

export interface ReviewSection { id: string; title: string; summary?: string; draft?: string; locked?: boolean; lockFp?: Fingerprint }

export type ReviewScope =
  | { kind: "chapter"; index: number }
  | { kind: "range"; from: number; to: number }
  | { kind: "act"; index: number }
  | { kind: "book" };

export interface ContextOptions { notes: boolean; styleBible: boolean; summaries: boolean }

export type ModelKey = "sonnet" | "haiku";
export const REVIEW_MODELS: Record<ModelKey, { id: string; label: string; contextTokens: number; outputTokens: number }> = {
  sonnet: { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", contextTokens: 200000, outputTokens: 24000 },
  haiku: { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", contextTokens: 200000, outputTokens: 8000 },
};

/** Largest manuscript sent in one request. A bigger selection is split into batches, never cut. */
export const BATCH_WORDS = 25000;

const DIVIDER_TITLE = /^\s*(act|part|book|movement)\s+([ivxlc\d]+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i;

/** An act divider: a titled section with no story text of its own. It is never sent as narrative. */
export function isDivider(s: ReviewSection): boolean {
  return wordCount(s.draft ?? "") < 15 && DIVIDER_TITLE.test(s.title);
}

/** A section with no manuscript text (nothing to review). */
export const isEmpty = (s: ReviewSection) => wordCount(s.draft ?? "") === 0;

/** The act dividers in order, with the section range each one covers. */
export function acts(sections: ReviewSection[]): { index: number; title: string; from: number; to: number }[] {
  const heads = sections.map((s, i) => (isDivider(s) ? i : -1)).filter((i) => i >= 0);
  return heads.map((h, k) => ({ index: h, title: sections[h].title, from: h + 1, to: (heads[k + 1] ?? sections.length) - 1 }));
}

export interface Resolved {
  label: string;
  /** Section indexes with manuscript text, in order. */
  indexes: number[];
  /** Dividers and empty sections left out, with why. */
  skipped: { index: number; title: string; why: string }[];
  error?: string;
}

export function resolveScope(sections: ReviewSection[], scope: ReviewScope): Resolved {
  const n = sections.length;
  let lo = 0, hi = n - 1, label = "Whole book";
  if (scope.kind === "chapter") {
    if (scope.index < 0 || scope.index >= n) return { label: "", indexes: [], skipped: [], error: "That chapter does not exist." };
    lo = hi = scope.index; label = sections[scope.index].title;
  } else if (scope.kind === "range") {
    lo = Math.max(0, Math.min(scope.from, scope.to)); hi = Math.min(n - 1, Math.max(scope.from, scope.to));
    if (lo > hi || lo >= n) return { label: "", indexes: [], skipped: [], error: "That range does not exist." };
    label = `${sections[lo].title} to ${sections[hi].title}`;
  } else if (scope.kind === "act") {
    const a = acts(sections).find((x) => x.index === scope.index);
    if (!a) return { label: "", indexes: [], skipped: [], error: "That act does not exist." };
    lo = a.index; hi = a.to; label = a.title;
  }
  const indexes: number[] = [];
  const skipped: Resolved["skipped"] = [];
  for (let i = lo; i <= hi; i++) {
    const s = sections[i];
    if (isDivider(s)) skipped.push({ index: i, title: s.title, why: "Act divider (no story text)" });
    else if (isEmpty(s)) skipped.push({ index: i, title: s.title, why: "No manuscript text yet" });
    else indexes.push(i);
  }
  if (!indexes.length) return { label, indexes, skipped, error: "Nothing in that selection has manuscript text to review." };
  return { label, indexes, skipped };
}

/** Rough token estimate: English prose averages about 1.35 tokens a word; text with names and punctuation a little more. */
export const estimateTokens = (words: number, chars = 0) => Math.ceil(Math.max(words * 1.4, chars / 3.6));

export interface Preflight {
  label: string;
  chapters: { n: number; title: string; words: number; locked: boolean }[];
  skipped: Resolved["skipped"];
  manuscriptWords: number;
  contextWords: number;
  totalWords: number;
  estTokens: number;
  model: string;
  modelLabel: string;
  contextTokens: number;
  batches: number[][];
  /** Chapter-index lists for each request. */
  fitsOneRequest: boolean;
  problems: string[];
}

const textOf = (s?: string | null) => String(s ?? "");

/** The supporting context sent with every batch, built from the options the author ticked. */
export function contextBlock(book: { notes?: string; styleBible?: string }, sections: ReviewSection[], opts: ContextOptions): string {
  const parts: string[] = [];
  if (opts.styleBible && textOf(book.styleBible).trim()) parts.push(`STYLE BIBLE (complete)\n${textOf(book.styleBible)}`);
  if (opts.notes && textOf(book.notes).trim()) parts.push(`NOTES (complete)\n${textOf(book.notes)}`);
  if (opts.summaries) {
    const sums = sections.map((s, i) => (textOf(s.summary).trim() ? `${i + 1}. ${s.title}: ${textOf(s.summary)}` : "")).filter(Boolean);
    if (sums.length) parts.push(`CHAPTER SUMMARIES (complete)\n${sums.join("\n")}`);
  }
  return parts.join("\n\n");
}

export function preflight(
  book: { notes?: string; styleBible?: string },
  sections: ReviewSection[],
  scope: ReviewScope,
  opts: ContextOptions,
  model: ModelKey,
): Preflight {
  const r = resolveScope(sections, scope);
  const m = REVIEW_MODELS[model];
  const ctx = contextBlock(book, sections, opts);
  const ctxWords = wordCount(ctx);
  const sizes = r.indexes.map((i) => wordCount(sections[i].draft ?? ""));
  const batches = splitBatches(sizes, BATCH_WORDS).map((b) => b.map((k) => r.indexes[k]));
  const manuscriptWords = sizes.reduce((a, b) => a + b, 0);
  const problems: string[] = [];
  if (r.error) problems.push(r.error);
  // Each request must fit the model: its manuscript + the context + room for the answer.
  const reserve = m.outputTokens + 2000;
  let fits = true;
  for (const b of batches) {
    const words = b.reduce((a, i) => a + wordCount(sections[i].draft ?? ""), 0);
    const chars = b.reduce((a, i) => a + (sections[i].draft ?? "").length, 0) + ctx.length;
    if (estimateTokens(words + ctxWords, chars) + reserve > m.contextTokens) {
      fits = false;
      problems.push(`A request of ${words.toLocaleString()} manuscript words plus context is too large for ${m.label}. Untick some context or choose a smaller scope.`);
    }
  }
  const total = manuscriptWords + ctxWords * Math.max(1, batches.length);
  return {
    label: r.label,
    chapters: r.indexes.map((i) => ({ n: i + 1, title: sections[i].title, words: wordCount(sections[i].draft ?? ""), locked: !!sections[i].locked })),
    skipped: r.skipped,
    manuscriptWords,
    contextWords: ctxWords,
    totalWords: total,
    estTokens: estimateTokens(total, batches.reduce((a, b) => a + b.reduce((x, i) => x + (sections[i].draft ?? "").length, 0), 0) + ctx.length * Math.max(1, batches.length)),
    model: m.id,
    modelLabel: m.label,
    contextTokens: m.contextTokens,
    batches,
    fitsOneRequest: batches.length <= 1 && fits,
    problems,
  };
}

export type FailureKind = "empty_response" | "context_limit" | "timeout" | "api_error" | "malformed_response" | "truncated" | "rate_limit" | "connection";

export interface Diagnostics {
  provider: "Anthropic";
  model: string;
  requestWords: number;
  requestTokensEstimated: number;
  responseChars: number;
  httpStatus?: number;
  stopReason?: string | null;
  outputTokens?: number;
  inputTokens?: number;
  failure?: FailureKind;
  reason?: string;
  ms?: number;
  /** How many times the call was made, and how long the job waited between tries (rate limits and dropped connections are retried). */
  attempts?: number;
  waitedSeconds?: number;
  /** The kinds of content blocks the model returned, for example "thinking x1, text x1". Hidden thinking uses output tokens without adding visible text. */
  blocks?: string;
}

/** Sorts a failed provider call into one of the named failure kinds, with a plain-words reason. */
export function classifyFailure(err: unknown): { kind: FailureKind; reason: string; status?: number } {
  const e = err as { status?: number; message?: string; name?: string } | undefined;
  const msg = String(e?.message ?? err ?? "");
  const status = typeof e?.status === "number" ? e.status : undefined;
  if (/timed? ?out|timeout|ETIMEDOUT|aborted|AbortError/i.test(msg) || e?.name === "APIConnectionTimeoutError" || status === 408 || status === 504)
    return { kind: "timeout", reason: "The AI provider did not answer in time. Retry this batch.", status };
  if (status === 429 || /rate.?limit|too many requests/i.test(msg))
    return { kind: "rate_limit", reason: "The AI provider's rate limit was reached (too many words in a short time). Wait a minute, then press Retry.", status };
  if (e?.name === "APIConnectionError" || /connection error|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|socket hang up|network/i.test(msg))
    return { kind: "connection", reason: "The connection to the AI provider dropped before an answer came back. Press Retry.", status };
  if (status === 529 || status === 503 || /overloaded/i.test(msg))
    return { kind: "api_error", reason: "The AI provider is overloaded right now. Wait a minute, then press Retry.", status };
  if (/context|too long|too large|prompt is too|exceed|maximum.*tokens|input length/i.test(msg) || status === 413)
    return { kind: "context_limit", reason: "The request is larger than the model can read in one go. Use a smaller scope or untick some context.", status };
  return { kind: "api_error", reason: msg.slice(0, 300) || "The AI provider returned an error.", status };
}

/** Rate limits, dropped connections and an overloaded provider usually clear within a minute, so they are tried again. */
export const isRetryable = (kind: FailureKind, status?: number) => kind === "rate_limit" || kind === "connection" || status === 529 || status === 503;

/** Seconds to wait before the next try: the provider's own retry-after when it gives one, otherwise a minute for rate limits. */
export function retryDelaySeconds(err: unknown, kind: FailureKind, attempt: number): number {
  const h = (err as { headers?: { get?: (k: string) => string | null } } | undefined)?.headers;
  const ra = Number(h?.get?.("retry-after"));
  if (Number.isFinite(ra) && ra > 0) return Math.min(120, Math.ceil(ra) + 2);
  return kind === "rate_limit" ? 65 : 8 * attempt;
}

export type BatchStatus = "pending" | "running" | "done" | "failed";
export interface BatchRecord {
  n: number;
  chapters: number[];
  status: BatchStatus;
  text?: string;
  /** Chapters the AI says it reviewed, and anything it reported as incomplete. */
  reviewed?: string[];
  incomplete?: string;
  diag?: Diagnostics;
  at?: string;
}
export interface ReviewRun {
  id: string;
  bookId: string;
  createdAt: string;
  updatedAt: string;
  status: "running" | "done" | "failed" | "partial";
  label: string;
  scope: ReviewScope;
  options: ContextOptions;
  focus: string;
  model: ModelKey;
  chapters: { n: number; title: string; words: number; locked: boolean }[];
  skipped: Resolved["skipped"];
  batches: BatchRecord[];
  /** Fingerprints of the reviewed chapters when the run began and ended: the review is read-only, so they must match. */
  before: Record<string, string>;
  unchanged?: boolean;
  error?: string;
}

/** The checksum of each chapter's text, used to prove the review changed nothing. */
export function manuscriptSums(sections: ReviewSection[], idxs: number[], texts?: { notes?: string; styleBible?: string }): Record<string, string> {
  const o: Record<string, string> = {};
  // Notes and Style Bible are only read by a review. Their checksums prove they were not changed either.
  if (texts) { o.__notes = fingerprint(texts.notes ?? "").sum; o.__styleBible = fingerprint(texts.styleBible ?? "").sum; }
  for (const i of idxs) o[sections[i].id] = fingerprint(sections[i].draft ?? "").sum + `|${sections[i].locked ? "L" : ""}|${sections[i].lockFp?.sum ?? ""}`;
  return o;
}

export const sameSums = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);

/** Pulls the "CHAPTERS REVIEWED" and "INCOMPLETE CONTENT" lines the review is required to start with. */
export function readHeader(text: string): { reviewed: string[]; incomplete: string } {
  const rev = /CHAPTERS REVIEWED:\s*([\s\S]*?)(?:\n\s*\n|\nINCOMPLETE CONTENT:)/i.exec(text);
  const inc = /INCOMPLETE CONTENT:\s*([^\n]*(?:\n(?!\s*\n)[^\n]*)*)/i.exec(text);
  return {
    reviewed: rev ? rev[1].split(/\n|;/).map((x) => x.replace(/^[-*\d.\s]+/, "").trim()).filter(Boolean) : [],
    incomplete: inc ? inc[1].trim() : "",
  };
}
