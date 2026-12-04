import type { Config } from "@netlify/functions";
import Anthropic from "@anthropic-ai/sdk";
import { checkAuth, getRole, json } from "../lib/studio-auth.ts";
import { getBook } from "../lib/studio-store.ts";
import { getReserved, guestChatCount, logUsage, reservedPromptBlock } from "../lib/studio-settings.ts";

export const config: Config = { path: "/api/studio/chat" };

const MODELS = { haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-5" } as const;
const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);
/** Most Ask Claude messages the guest login may send per day (UTC). Set GUEST_CHAT_PER_DAY in Netlify to change it. */
const guestCap = () => {
  const n = Number(process.env.GUEST_CHAT_PER_DAY);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 30;
};

interface Body { bookId?: string; messages?: { role?: string; content?: string }[]; model?: "haiku" | "sonnet" }

/** Ask Claude: a chat about one book. The book's text is added on the server, so the browser sends only the conversation. */
export default async (req: Request): Promise<Response> => {
  const denied = checkAuth(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const guest = getRole(req) === "guest";
  const b = (await req.json().catch(() => ({}))) as Body;
  const book = b.bookId ? await getBook(String(b.bookId)) : null;
  if (!book || (guest && book.owner !== "guest")) return json({ error: "Book not found" }, 404);

  const msgs = (b.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && String(m.content ?? "").trim())
    .slice(-12)
    .map((m) => ({ role: m.role as "user" | "assistant", content: clip(m.content, 6000) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return json({ error: "Type a message first." }, 400);
  while (msgs[0].role !== "user") msgs.shift();

  if (guest) {
    const used = await guestChatCount();
    if (used >= guestCap()) return json({ error: `Today's Ask Claude limit (${guestCap()} messages) is used up. It resets at midnight UTC.` }, 429);
  }

  const secs = book.sections.slice(0, 60).map((s, i) => `${i + 1}. ${clip(s.title, 100)}: ${clip(s.summary, 400)}${s.draft?.trim() ? `\n   DRAFT: ${clip(s.draft, 2500)}` : ""}`).join("\n");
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
${secs || "(none yet)"}`.slice(0, 70000);

  try {
    const which = b.model === "sonnet" ? "sonnet" : "haiku";
    await logUsage(guest ? "chat:guest" : `chat:owner`);
    await logUsage(`text:${MODELS[which]}:chat`);
    const msg = await new Anthropic().messages.create({ model: MODELS[which], max_tokens: 1400, system, messages: msgs });
    const reply = msg.content.map((c) => (c.type === "text" ? c.text : "")).join("").trim();
    return json({ reply: reply || "(No answer came back. Try asking again.)" });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
};
