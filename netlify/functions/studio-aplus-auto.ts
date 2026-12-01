import type { Config } from "@netlify/functions";
import Anthropic from "@anthropic-ai/sdk";
import { checkAuth, json } from "../lib/studio-auth.ts";
import { parseJson } from "../lib/review-utils.ts";
import { getBook } from "../lib/studio-store.ts";
import { seriesContext } from "../lib/series-context.ts";
import { scanBanned } from "../lib/banned-words.ts";
import { getReserved, logUsage, reservedPromptBlock } from "../lib/studio-settings.ts";

export const config: Config = { path: "/api/studio/aplus-auto" };

const MODELS = { haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-5" } as const;
const clip = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

interface Candidate { id: string; label: string; jpeg: string }
interface Body { bookId?: string; candidates?: Candidate[]; model?: "haiku" | "sonnet" }
type Slot = { slot: string; size: "970x600" | "970x300" | "300x300"; job: string };

/** The five A+ slots, in order. Amazon's A+ editor allows up to five modules. */
const SLOTS: Slot[] = [
  { slot: "hero", size: "970x600", job: "HERO: the first thing a parent sees. The single best picture of the book (usually the cover or the most appealing scene) and a headline that says what the book is and who it is for." },
  { slot: "inside", size: "970x300", job: "WHAT'S INSIDE: a wide banner showing what the child gets (stories, pages to color, activities). Pick a picture that shows the variety or a typical inside page." },
  { slot: "character", size: "300x300", job: "MEET THE CHARACTER: a square picture of the main character or the most charming subject, with a warm caption about who they are." },
  { slot: "series", size: "970x300", job: "MORE FROM THE SERIES: a quiet, honest invitation to follow the series (name a sibling title only if one is listed in SERIES CONTEXT; otherwise describe where the series is heading). Pick a picture that suggests adventure or the next place to go." },
  { slot: "imprint", size: "300x300", job: "ABOUT THE IMPRINT: a square picture that carries the book's feel, with a short plain line about Bright Trails Publishing and who makes these books (a small family-run imprint in the Philippines). No claims about awards or sales." },
];

const BANNED = `free, bonus, affordable, cheap, discount, sale, buy now, order now, add to cart, best seller, #1, guarantee, new, latest, review, 5 star`;

/** Auto-build A+: Claude looks at the book's pictures and text, then fills five A+ modules (picture, headline, body). */
export default async (req: Request): Promise<Response> => {
  const denied = checkAuth(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const b = (await req.json().catch(() => ({}))) as Body;
  try {
    const book = b.bookId ? await getBook(b.bookId) : null;
    if (!book) return json({ error: "Book not found" }, 404);
    const cands = (b.candidates ?? [])
      .filter((c) => c && typeof c.id === "string" && typeof c.jpeg === "string" && c.jpeg.length > 100 && c.jpeg.length < 900_000)
      .slice(0, 14);
    if (!cands.length) return json({ error: "This book has no pictures yet. Add a cover or page pictures first." }, 400);

    const series = await seriesContext(book);
    const reserved = reservedPromptBlock(await getReserved(), book);
    const sections = book.sections.map((s) => `- ${clip(s.title, 80)} [${s.kind ?? "text"}]: ${clip(s.summary || s.draft, 160)}`).join("\n").slice(0, 3000);
    const intro = `You are the A+ content designer for Bright Trails Publishing, a small kids/activity/story book imprint on Amazon KDP. Build a five-module A+ page for this book.

BOOK
Title: ${clip(book.title, 200)}
Subtitle: ${clip(book.subtitle, 200) || "(none)"}
Type: ${book.mode} (storybook = picture book, activity = coloring/tracing/activity, nonfiction = guide or workbook, gamebook = choose-your-path)
Audience: ${clip(book.audience, 160) || "(not set)"}
Series: ${clip(book.seriesName, 120) || "(none)"}
Notes: ${clip(book.notes, 900) || "(none)"}
Style notes: ${clip(book.styleBible, 1200) || "(none)"}
Contents:
${sections || "(none)"}
${series}${reserved}
PICTURES YOU CAN USE (attached in this order, each labelled just before it): ${cands.map((c) => `${c.id} = ${clip(c.label, 80)}`).join(" | ")}

THE FIVE MODULES, in order:
${SLOTS.map((s, i) => `${i + 1}. ${s.job} Size ${s.size}.`).join("\n")}

RULES
- For each module choose ONE picture by its id. Look at the pictures themselves: choose the sharpest, clearest, most appealing one for that job. Avoid pictures with lettering, rough edges or cropped faces. Do not use the same picture twice unless there are fewer than five pictures.
- Write a headline (60 characters or fewer) and a body (200 characters or fewer) that fit THAT picture and that job. Plain, warm, specific to this book. Only describe what is really in the book and in the picture. No invented awards, ratings, sales or claims. Never use any of these words or phrases: ${BANNED}.
- Do not repeat the same headline wording across modules. Do not use other brand names.
- "fit": "fill" if the picture is wide or full-bleed art that survives cropping, otherwise "fit" (shows the whole picture). For the 300x300 modules set "textBar" true when the picture has no room for text on it, otherwise false.
Return ONLY JSON: {"modules":[{"slot":"hero"|"inside"|"character"|"series"|"imprint","imageId":string,"headline":string,"body":string,"fit":"fit"|"fill","textBar":boolean,"why":string}]} with exactly five objects in the order above. "why" is one short sentence on why that picture was chosen.`;

    const content: Anthropic.ContentBlockParam[] = [];
    for (const c of cands) {
      content.push({ type: "text", text: `Picture ${c.id} (${clip(c.label, 80)}):` });
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: c.jpeg.replace(/^data:image\/\w+;base64,/, "") } });
    }
    content.push({ type: "text", text: intro });

    const which = b.model === "sonnet" ? "sonnet" : "haiku";
    const client = new Anthropic();
    await logUsage(`text:${MODELS[which]}:aplus_auto`);
    // The reply is sometimes cut off or malformed JSON: ask again (up to three tries) before giving up.
    let raw: { modules?: Record<string, unknown>[] } = {};
    let lastErr = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      const msg = await client.messages.create({ model: MODELS[which], max_tokens: 4000, messages: [{ role: "user", content }] });
      const text = msg.content.map((c) => (c.type === "text" ? c.text : "")).join("").trim();
      try { raw = parseJson<{ modules?: Record<string, unknown>[] }>(text); if ((raw.modules ?? []).length >= 5) { lastErr = ""; break; } lastErr = "The AI returned fewer than five modules."; }
      catch (e) { lastErr = e instanceof Error ? e.message : String(e); }
    }
    if (lastErr) throw new Error(`The A+ builder got an unreadable answer three times (${lastErr}). Try again, or pick Sonnet instead of Haiku.`);

    const ids = new Set(cands.map((c) => c.id));
    const used = new Set<string>();
    const out = SLOTS.map((slot, i) => {
      const m = (raw.modules ?? [])[i] ?? {};
      let imageId = String(m.imageId ?? "");
      if (!ids.has(imageId)) imageId = "";
      // Never reuse a picture while an unused one is available.
      if (!imageId || (used.has(imageId) && used.size < ids.size)) imageId = cands.find((c) => !used.has(c.id))?.id ?? imageId;
      used.add(imageId);
      return {
        slot: slot.slot, size: slot.size, imageId,
        headline: clip(m.headline, 60), body: clip(m.body, 200),
        fit: m.fit === "fill" ? "fill" : "fit",
        textBar: slot.size === "300x300" ? m.textBar === true : false,
        why: clip(m.why, 160),
      };
    });

    // One quick text-only repair pass if a banned word slipped in.
    const bad = out.map((m, i) => ({ i, hits: scanBanned(`${m.headline} ${m.body}`) })).filter((x) => x.hits.length);
    if (bad.length) {
      const fix = await client.messages.create({
        model: MODELS[which], max_tokens: 1200,
        messages: [{ role: "user", content: `Reword these A+ modules so they contain none of: ${BANNED}. Keep the meaning, keep headlines 60 characters or fewer and bodies 200 characters or fewer. Return ONLY JSON {"fixes":[{"i":number,"headline":string,"body":string}]}.\n${JSON.stringify(bad.map((x) => ({ i: x.i, headline: out[x.i].headline, body: out[x.i].body, found: x.hits })))}` }],
      });
      const ft = fix.content.map((c) => (c.type === "text" ? c.text : "")).join("").trim();
      try {
        for (const f of parseJson<{ fixes?: { i: number; headline: string; body: string }[] }>(ft).fixes ?? []) {
          if (out[f.i]) { out[f.i].headline = clip(f.headline, 60); out[f.i].body = clip(f.body, 200); }
        }
      } catch { /* the editor still shows the banned-word warning */ }
    }
    return json({ modules: out });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
};
