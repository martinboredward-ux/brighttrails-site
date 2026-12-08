import type { Config } from "@netlify/functions";
import { checkAuth, getRole, json } from "../lib/studio-auth.ts";
import { studioStore } from "../lib/studio-store.ts";
import { runChat, type ChatBody } from "../lib/chat-run.ts";

export const config: Config = { path: "/api/studio/chat" };

const ID_RE = /^[0-9a-f-]{36}$/;

/** Ask Claude. GET ?id= returns the answer a background chat job has stored; POST answers a short question straight away. */
export default async (req: Request): Promise<Response> => {
  const denied = checkAuth(req);
  if (denied) return denied;
  if (req.method === "GET") {
    const id = new URL(req.url).searchParams.get("id") ?? "";
    if (!ID_RE.test(id)) return json({ error: "Bad id" }, 400);
    const found = await studioStore().get(`chat/${id}`, { type: "json" }).catch(() => null);
    return json(found ?? { status: "running" });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const b = (await req.json().catch(() => ({}))) as ChatBody;
  const r = await runChat(b, getRole(req) === "guest");
  return json(r.data, r.status);
};
