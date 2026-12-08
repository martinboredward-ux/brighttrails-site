import type { Config } from "@netlify/functions";
import { checkAuth, getRole } from "../lib/studio-auth.ts";
import { studioStore } from "../lib/studio-store.ts";
import { runChat, type ChatBody } from "../lib/chat-run.ts";

// Background function (15-minute limit) for Ask Claude. A long review takes longer than a normal request
// is allowed to run, so the answer is written to storage and the Studio polls /api/studio/chat?id=.
export const config: Config = {};

const ID_RE = /^[0-9a-f-]{36}$/;

export default async (req: Request): Promise<Response | void> => {
  const denied = checkAuth(req);
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as ChatBody & { chatId?: string };
  const id = String(b.chatId ?? "");
  if (!ID_RE.test(id)) return;
  const store = studioStore();
  const key = `chat/${id}`;
  await store.setJSON(key, { status: "running", startedAt: new Date().toISOString() }).catch(() => {});
  console.log("studio-chat-background start", id);
  try {
    const r = await runChat(b, getRole(req) === "guest");
    await store.setJSON(key, r.status === 200 ? { status: "done", reply: r.data.reply } : { status: "error", error: String(r.data.error ?? "No answer came back.") });
  } catch (e) {
    await store.setJSON(key, { status: "error", error: e instanceof Error ? e.message : String(e) }).catch(() => {});
  }
};
