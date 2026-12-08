import type { Config } from "@netlify/functions";
import { checkAuth, getRole, json } from "../lib/studio-auth.ts";
import { getBook, studioStore } from "../lib/studio-store.ts";
import type { ReviewRun } from "../lib/review-scope.ts";

export const config: Config = { path: "/api/studio/review" };

const ID_RE = /^[0-9a-f-]{36}$/;

/** Editorial Review results. Read and delete only; the review itself runs in studio-review-background. GET ?bookId= lists runs, GET ?bookId=&id= returns one, DELETE ?bookId=&id= removes a stored review (never the manuscript). */
export default async (req: Request): Promise<Response> => {
  const denied = checkAuth(req);
  if (denied) return denied;
  const u = new URL(req.url);
  const bookId = u.searchParams.get("bookId") ?? "";
  const book = bookId ? await getBook(bookId) : null;
  if (!book || (getRole(req) === "guest" && book.owner !== "guest")) return json({ error: "Book not found" }, 404);
  const store = studioStore();
  const id = u.searchParams.get("id") ?? "";
  if (req.method === "DELETE") {
    if (!ID_RE.test(id)) return json({ error: "Bad id" }, 400);
    await store.delete(`review/${bookId}/${id}`);
    return json({ ok: true });
  }
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);
  if (id) {
    if (!ID_RE.test(id)) return json({ error: "Bad id" }, 400);
    const run = await store.get(`review/${bookId}/${id}`, { type: "json" }).catch(() => null);
    return json({ run: run ?? null });
  }
  const { blobs } = await store.list({ prefix: `review/${bookId}/` });
  const runs = (await Promise.all(blobs.slice(0, 40).map((x) => store.get(x.key, { type: "json" }).catch(() => null)))) as (ReviewRun | null)[];
  return json({
    runs: runs.filter((r): r is ReviewRun => !!r)
      .map((r) => ({ id: r.id, label: r.label, status: r.status, createdAt: r.createdAt, model: r.model, batches: r.batches.length, done: r.batches.filter((b) => b.status === "done").length }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  });
};
