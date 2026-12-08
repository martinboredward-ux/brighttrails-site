import Anthropic from "@anthropic-ai/sdk";
import { getBook } from "./studio-store.ts";
import { getReserved, guestChatCount, logUsage, reservedPromptBlock } from "./studio-settings.ts";

const MODELS = { haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-5" } as const;
const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);
/** Most Ask Claude messages the guest login may send per day (UTC). Set GUEST_CHAT_PER_DAY in Netlify to change it. */
const guestCap = () => {
  const n = Number(process.env.GUEST_CHAT_PER_DAY);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 30;
};

export interface ChatBody { bookId?: string; messages?: { role?: string; content?: string }[]; model?: "haiku" | "sonnet" }

/** Ask Claude: a chat about one book. The book's text is added on the server, so the browser sends only the conversation. */
export type ChatResult = { status: number; data: Record<string, unknown> };
const out = (data: Record<string, unknown>, status = 200): ChatResult => ({ status, data });
export async function runChat(b: ChatBody, guest: boolean): Promise<ChatResult> {
  const book = b.bookId ? await getBook(String(b.bookId)) : null;
  if (!book || (guest && book.owner !== "guest")) return out({ error: "Book not found" }, 404);

  const msgs = (b.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && String(m.content ?? "").trim())
    .slice(-12)
    .map((m) => ({ role: m.role as "user" | "assistant", content: clip(m.content, 6000) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return out({ error: "Type a message first." }, 400);
  while (msgs[0].role !== "user") msgs.shift();

  if (guest) {
    const used = await guestChatCount();
    if (used >= guestCap()) return out({ error: `Today's Ask Claude limit (${guestCap()} messages) is used up. It resets at midnight UTC.` }, 429);
  }

  // Chapters the author names ("Chapter 1: Blood on the Reef", "section 4") are sent in full so a review sees the whole text.
  // The rest are shortened evenly to fit one budget, so the end of a long book is no longer cut off.
  const asked = msgs[msgs.length - 1].content.toLowerCase();
  const focus = new Set<number>();
  book.sections.forEach((s, i) => {
    const bare = s.title.toLowerCase().replace(/^\s*chapter\s*\d+\s*[:.\-\u2013\u2014]?\s*/, "").trim();
    if (bare.length >= 6 && asked.includes(bare)) focus.add(i);
    for (const m of asked.matchAll(/\b(?:chapter|ch\.?)\s*(\d{1,3})\b/g)) if (new RegExp(`^\\s*(chapter|ch\\.?)\\s*${Number(m[1])}\\b`, "i").test(s.title)) focus.add(i);
  });
  for (const m of asked.matchAll(/\bsection\s*(\d{1,3})\b/g)) { const k = Number(m[1]) - 1; if (k >= 0 && k < book.sections.length) focus.add(k); }
  const focusList = [...focus].slice(0, 3);
  const BUDGET = 120000;
  const focusChars = focusList.reduce((n, i) => n + Math.min(book.sections[i].draft?.length ?? 0, 45000), 0);
  const others = Math.max(1, Math.min(book.sections.length, 80) - focusList.length);
  const per = Math.max(300, Math.min(2500, Math.floor((BUDGET - focusChars - 6000) / others) - 450));
  const secs = book.sections.slice(0, 80).map((s, i) => `${i + 1}. ${clip(s.title, 100)}: ${clip(s.summary, 400)}${s.draft?.trim() ? `\n   DRAFT${focusList.includes(i) ? " (FULL TEXT)" : ""}: ${clip(s.draft, focusList.includes(i) ? 45000 : per)}` : ""}`).join("\n");
  const reserved = reservedPromptBlock(await getReserved(), book);
  const system = `You are a writing partner helping an author inside Bright Trails Studio, a book-building tool. Answer the author's questions and suggest edits for this one book. Be concrete and brief. When you suggest new text, give it ready to paste. You cannot change the book yourself, so say which section to paste it into. Stay faithful to the author's story and voice; do not invent plot the author has not written.

BOOK: "${clip(book.title, 200)}"${book.subtitle ? ` (${clip(book.subtitle, 200)})` : ""}
Type: ${clip(book.mode, 30)} | Audience: ${clip(book.audience, 120) || "not set"}
${reserved}
STYLE BIBLE:
${clip(book.styleBible, 6000) || "(none)"}
NOTES:
${clip(book.notes, 2000) || "(none)"}
SECTIONS:
${secs || "(none yet)"}`.slice(0, BUDGET + 20000);

  try {
    // Short questions get a short answer. A long request (a multi-part review) gets the stronger
    // model and more room, since the chat box has no model switch.
    const roomy = msgs[msgs.length - 1].content.length > 400 || focusList.length > 0;
    const which = b.model === "sonnet" || roomy ? "sonnet" : "haiku";
    await logUsage(guest ? "chat:guest" : `chat:owner`);
    await logUsage(`text:${MODELS[which]}:chat`);
    const client = new Anthropic();
    const params = { model: MODELS[which], max_tokens: roomy ? 16000 : 1400, system, messages: msgs };
    // Thinking is turned off so it cannot use up the answer budget; if the model rejects that setting, ask again without it.
    let thinkingOff = true;
    const msg = await client.messages.create({ ...params, thinking: { type: "disabled" } }).catch((e) => {
      if (/thinking/i.test(String(e?.message ?? e))) { thinkingOff = false; return client.messages.create({ ...params, output_config: { effort: "low" } }); }
      throw e;
    });
    const reply = msg.content.map((c) => (c.type === "text" ? c.text : "")).join("").trim();
    const note = `model ${MODELS[which]}, thinking ${thinkingOff ? "off" : "on"}, blocks ${msg.content.map((c) => c.type).join("+") || "none"}, stop ${msg.stop_reason}, out ${msg.usage?.output_tokens ?? "?"} tokens, in ${msg.usage?.input_tokens ?? "?"} tokens`;
    console.log("studio-chat", note);
    if (!reply) {
      const why = msg.stop_reason === "max_tokens"
        ? "The answer ran out of length before any text came out. Ask for part of it at a time (for example items 1 to 5, then 6 to 10), or try again in a moment."
        : "No answer came back. Try asking again, or ask for a smaller part.";
      return out({ reply: `(${why})\n\n[Details for Edward's helper: ${note}]` });
    }
    return out({ reply: msg.stop_reason === "max_tokens" ? `${reply}\n\n(Cut off at the length limit. Ask me to continue, or ask for the remaining items.)\n[Details for Edward's helper: ${note}]` : reply });
  } catch (err) {
    return out({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
}
