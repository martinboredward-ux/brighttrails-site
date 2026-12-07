// Free canon check: reads the Style Bible and Notes for banned terms and fixed names, then scans the chapters.
// Pure functions (no AI, no credits). It flags; it never changes text.

export interface CanonSection { title: string; draft: string }
export interface CanonHit { kind: "banned" | "misspelled"; section: number; title: string; found: string; expected?: string; count: number; snippet: string }
export interface CanonRules { banned: string[]; names: string[] }

const quoted = (s: string): string[] => [...s.matchAll(/["“”']([^"“”']{2,40})["“”']/g)].map((m) => m[1].trim()).filter(Boolean);

/** Pulls banned terms ("Never use "Ashgrave" or "Redoubt"") and fixed names ("FIXED NAMES (...): ...") out of the style bible and notes. */
export function readRules(...texts: string[]): CanonRules {
  const banned = new Set<string>(), names = new Set<string>();
  for (const t of texts) {
    for (const m of t.matchAll(/never\s+(?:use|write|call|spell)[^.\n]*?((?:["“][^"”\n]+["”][\s,]*(?:or|and)?\s*)+)/gi)) quoted(m[1]).forEach((b) => banned.add(b));
    for (const m of t.matchAll(/(?:^|\n)\s*(?:[A-Z ]*)FIXED NAMES[^:\n]*:\s*([\s\S]*?)(?:\n\s*\n|\n[A-Z][A-Z ]{3,}[:(]|$)/g)) {
      // Names are separated by periods or semicolons; keep the capitalised words of each entry (before any parenthesis).
      m[1].split(/[.;\n]/).forEach((entry) => {
        const head = entry.replace(/\(.*$/, "").replace(/^\s*(never use.*)$/i, "");
        (head.match(/\b[A-Z][a-zA-Z'’-]{3,}\b/g) ?? []).forEach((w) => names.add(w.replace(/['’]s$/, "")));
        // A name can also appear inside the description: "Marit (Kaelen's apprentice)" gives Kaelen.
        (entry.match(/\b[A-Z][a-z]{3,}(?=['’]s\b)/g) ?? []).forEach((w) => names.add(w));
      });
    }
  }
  for (const b of banned) names.delete(b);
  return { banned: [...banned], names: [...names] };
}

function lev(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let min = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); min = Math.min(min, cur[j]); }
    if (min > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Common words that appear in place names; too ordinary to use as a spelling target ("Gates" is not a typo of "Gate"). */
const GENERIC = new Set(["Outpost", "Gate", "Gates", "Brother", "White", "Brine", "South", "North", "East", "West", "Low", "Keep", "Fort", "Cloister", "Citadel"]);

const snippet = (text: string, at: number, len: number) => text.slice(Math.max(0, at - 40), at + len + 40).replace(/\s+/g, " ").trim();

/** Scans every chapter. Banned terms are exact (whole word, any case). Misspellings are near-misses of a fixed name (one letter off). */
export function scanCanon(sections: CanonSection[], rules: CanonRules, limit = 60): CanonHit[] {
  const hits: CanonHit[] = [];
  const nameSet = new Set(rules.names);
  const lower = new Set(rules.names.map((n) => n.toLowerCase()));
  sections.forEach((s, i) => {
    const text = s.draft ?? "";
    if (!text.trim()) return;
    for (const b of rules.banned) {
      const re = new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
      const all = [...text.matchAll(re)];
      if (all.length) hits.push({ kind: "banned", section: i + 1, title: s.title, found: b, count: all.length, snippet: snippet(text, all[0].index ?? 0, b.length) });
    }
    if (!rules.names.length) return;
    const seen = new Map<string, { count: number; at: number; expected: string }>();
    for (const m of text.matchAll(/\b[A-Z][a-zA-Z'’-]{3,}\b/g)) {
      const w = m[0].replace(/['’]s$/, "");
      if (nameSet.has(w) || lower.has(w.toLowerCase())) continue;
      // Only near-misses: one letter different (two for long names), never a very different word.
      const hit = rules.names.find((n) => n.length >= 5 && !GENERIC.has(n) && w[0] === n[0] && lev(w.toLowerCase(), n.toLowerCase(), n.length >= 8 ? 2 : 1) <= (n.length >= 8 ? 2 : 1));
      if (hit) { const e = seen.get(w); if (e) e.count++; else seen.set(w, { count: 1, at: m.index ?? 0, expected: hit }); }
    }
    for (const [w, v] of seen) hits.push({ kind: "misspelled", section: i + 1, title: s.title, found: w, expected: v.expected, count: v.count, snippet: snippet(text, v.at, w.length) });
  });
  return hits.slice(0, limit);
}
