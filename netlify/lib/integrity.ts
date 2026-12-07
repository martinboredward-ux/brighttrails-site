// Manuscript integrity helpers, shared by the server (AI jobs) and the Studio app.
// Pure functions only (no Node or browser APIs), so both sides give the same answers.

export const wordCount = (s: string): number => (s.match(/\S+/g) ?? []).length;

/** Whitespace-normalised text: line breaks and repeated spaces never count as a change. */
export const normalizeText = (s: string): string => s.replace(/\s+/g, " ").trim();

const paragraphsOf = (s: string): string[] => s.split(/\n\s*\n/).map((p) => normalizeText(p)).filter(Boolean);

/** 32-bit FNV-1a over the normalised text, with the length, as a short string. Catches any changed word. */
export function checksum(text: string): string {
  const t = normalizeText(text);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${t.length.toString(36)}-${h.toString(36)}`;
}

/** What Studio remembers about a chapter when it is approved (locked). */
export interface Fingerprint { words: number; paras: number; first: string; last: string; sum: string; at: string }

export function fingerprint(text: string, at = new Date().toISOString()): Fingerprint {
  const t = normalizeText(text);
  const paras = paragraphsOf(text);
  return { words: wordCount(text), paras: paras.length, first: t.slice(0, 80), last: t.slice(-80), sum: checksum(text), at };
}

/** An AI rewrite of one chapter that is waiting for the author's approval. The chapter itself is unchanged until it is accepted. */
export interface Proposal { text: string; at: string; /** Checksum of the chapter when this was proposed, to spot edits made since. */ baseSum: string; /** Short list of what changed. */ changes: string[]; /** Which fixes and model produced it, so a continued run can skip chapters it already proposed. */ key?: string }

export interface IntegrityLine { label: string; ok: boolean; detail: string }

/** Compares the current text with the fingerprint taken when the chapter was approved. */
export function verifyAgainst(text: string, fp: Fingerprint): { ok: boolean; lines: IntegrityLine[] } {
  const now = fingerprint(text, fp.at);
  const lines: IntegrityLine[] = [
    { label: "Word count", ok: now.words === fp.words, detail: `${now.words.toLocaleString()} now, ${fp.words.toLocaleString()} when approved` },
    { label: "Opening", ok: now.first === fp.first, detail: now.first === fp.first ? "same" : "the opening changed" },
    { label: "Ending", ok: now.last === fp.last, detail: now.last === fp.last ? "same" : "the ending changed" },
    { label: "Paragraphs", ok: now.paras === fp.paras, detail: `${now.paras} now, ${fp.paras} when approved` },
    { label: "Text checksum", ok: now.sum === fp.sum, detail: now.sum === fp.sum ? "matches" : "text differs from the approved version" },
  ];
  return { ok: lines.every((l) => l.ok), lines };
}

const TERMINAL = /[.!?…"”’')\]*_]$/;
const TAG = /\[[A-Z][A-Z_]{2,}\]/g;

export interface RevisionCheck { ok: boolean; reasons: string[] }

/**
 * Decides whether an AI rewrite of existing text is safe to save. It never judges quality, only completeness:
 * cut-off output, big losses of words or paragraphs, a missing ending, or lost [TAG] blocks.
 * maxShrink = the biggest drop in word count allowed (0.2 = up to 20% shorter).
 */
export function checkRevision(before: string, after: string, opts: { stop?: string | null; maxShrink?: number } = {}): RevisionCheck {
  const reasons: string[] = [];
  const b = wordCount(before), a = wordCount(after);
  const maxShrink = opts.maxShrink ?? 0.2;
  if (!a) return { ok: false, reasons: ["the AI returned nothing"] };
  if (opts.stop === "max_tokens") reasons.push("the AI ran out of room and the answer was cut off");
  if (b >= 150 && a < b * (1 - maxShrink)) reasons.push(`it came back much shorter (${a.toLocaleString()} words, was ${b.toLocaleString()})`);
  const bt = normalizeText(before), at = normalizeText(after);
  if (TERMINAL.test(bt) && !TERMINAL.test(at)) reasons.push("it stops mid-sentence");
  const bp = paragraphsOf(before).length, ap = paragraphsOf(after).length;
  if (bp >= 5 && ap < bp * 0.8) reasons.push(`paragraphs dropped from ${bp} to ${ap}`);
  const lost = [...new Set(before.match(TAG) ?? [])].filter((t) => !after.includes(t));
  if (lost.length) reasons.push(`missing ${lost.join(", ")}`);
  return { ok: reasons.length === 0, reasons };
}

/** Output budget for rewriting a chapter: about 1.5 tokens per English word, doubled for headroom, capped. */
export const tokensFor = (text: string, floor = 4000, cap = 16000): number => Math.min(cap, Math.max(floor, Math.ceil(wordCount(text) * 2.2) + 600));

/** Groups consecutive items into batches of about `budget` words (never splits one item; each batch has at least one). */
export function splitBatches(sizes: number[], budget: number): number[][] {
  const out: number[][] = [];
  let cur: number[] = [], words = 0;
  sizes.forEach((n, i) => {
    if (cur.length && words + n > budget) { out.push(cur); cur = []; words = 0; }
    cur.push(i); words += n;
  });
  if (cur.length) out.push(cur);
  return out;
}

export interface DiffOp { type: "same" | "del" | "add"; text: string }

/** Paragraph-level before/after comparison (longest common subsequence). Large unchanged runs are kept as single "same" entries. */
export function paragraphDiff(before: string, after: string): DiffOp[] {
  const a = paragraphsOf(before), b = paragraphsOf(after);
  const n = a.length, m = b.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops: DiffOp[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ type: "same", text: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ type: "del", text: a[i++] }); }
    else { ops.push({ type: "add", text: b[j++] }); }
  }
  while (i < n) ops.push({ type: "del", text: a[i++] });
  while (j < m) ops.push({ type: "add", text: b[j++] });
  return ops;
}
