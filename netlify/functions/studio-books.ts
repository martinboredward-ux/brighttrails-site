import type { Config } from "@netlify/functions";
import { createHash } from "node:crypto";
import { checkAuth, getRole, json } from "../lib/studio-auth.ts";
import {
  IMAGE_ID_RE,
  JOB_FIELDS,
  deleteBook,
  deleteBookImages,
  deleteSnapshotBlobs,
  getBook,
  getSnapshotBlob,
  listBooks,
  newBook,
  putBook,
  putSnapshotBlob,
  seedIfEmpty,
  slugify,
  type Book,
} from "../lib/studio-store.ts";

import { hasHeavySnapshots, splitSnapshots, type SnapIO } from "../lib/snapshots.ts";

export const config: Config = { path: ["/api/studio/books", "/api/studio/books/*"] };

// Fields the browser may change. Job fields are owned by the background function.
const EDITABLE: (keyof Book)[] = [
  "title", "subtitle", "mode", "audience", "seriesName", "linkedBookIds", "trim", "aiDisclosure", "notes",
  "styleBible", "sections", "review", "workbook", "kdp", "characterRefId", "characters", "rescueAudit",
  "research", "preReview", "reviewQuestion", "reviewDirection", "polishDirection", "previousNotesBackup",
  "previousStyleBibleBackup", "previousSectionsBackup", "nameplateLabel", "cover",
  "preReviewFixes", "preReviewSelected", "reviewFixes", "reviewSelected", "lastApplied", "approvedAt", "ignoredAssetNames", "cornerPropId", "stage", "studio",
];

const sha = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");
/** Length and SHA-256 of the fields that matter most, plus a section count and total draft length. */
function verifyOf(b: Book) {
  const notes = String(b.notes ?? ""), bible = String(b.styleBible ?? "");
  const drafts = Array.isArray(b.sections) ? b.sections.reduce((n, x) => n + String(x?.draft ?? "").length, 0) : 0;
  return {
    notes: { length: notes.length, sha: sha(notes) },
    styleBible: { length: bible.length, sha: sha(bible) },
    sections: { count: Array.isArray(b.sections) ? b.sections.length : 0, draftLength: drafts },
  };
}

const snapIO: SnapIO = { put: putSnapshotBlob, del: deleteSnapshotBlobs };
/** Largest book Studio will let grow. Netlify refuses a request or reply of about 6 MB. */
const SAFE_BOOK_BYTES = 5_200_000;

/** Older books carry full restore points inside the book. Move them to their own blobs (verified first), once. */
async function migrate(book: Book | null): Promise<Book | null> {
  if (!book || book.jobStatus === "running" || !hasHeavySnapshots(book.studio)) return book;
  const studio = { ...(book.studio ?? {}) } as Record<string, unknown>;
  studio.snapshots = await splitSnapshots(snapIO, book.id, studio.snapshots, []);
  const next = { ...book, studio };
  await putBook(next);
  return next;
}

function idFromPath(req: Request): string | null {
  const parts = new URL(req.url).pathname.split("/").filter(Boolean);
  // api / studio / books / :id
  return parts.length >= 4 ? decodeURIComponent(parts[3]) : null;
}

export default async (req: Request): Promise<Response> => {
  const denied = checkAuth(req);
  if (denied) return denied;

  const guest = getRole(req) === "guest";
  // A guest works only on books made by the guest login. Other books look as if they do not exist.
  const visible = (b: Book | null): b is Book => !!b && (!guest || b.owner === "guest");

  const id = idFromPath(req);
  const parts = new URL(req.url).pathname.split("/").filter(Boolean);
  try {
    if (req.method === "GET") {
      // One restore point in full: /api/studio/books/:id/snapshots/:snapId
      if (id && parts[4] === "snapshots" && parts[5]) {
        if (!visible(await getBook(id))) return json({ error: "Not found" }, 404);
        const snap = await getSnapshotBlob(id, decodeURIComponent(parts[5]));
        return snap ? json({ snapshot: snap }) : json({ error: "That restore point is no longer stored." }, 404);
      }
      if (!id) {
        const all = guest ? (await listBooks()).filter(visible) : await seedIfEmpty();
        return json({ books: await Promise.all(all.map(async (b) => (await migrate(b)) ?? b)) });
      }
      const book = await migrate(await getBook(id));
      return visible(book) ? json({ book }) : json({ error: "Not found" }, 404);
    }

    if (req.method === "POST" && !id) {
      const body = (await req.json().catch(() => ({}))) as Partial<Book>;
      const book = newBook({ ...body, id: undefined, slug: undefined });
      if (guest) book.owner = "guest";
      await putBook(book);
      return json({ book }, 201);
    }

    if (req.method === "PUT" && id) {
      const current = await migrate(await getBook(id));
      if (!visible(current)) return json({ error: "Not found" }, 404);
      const body = (await req.json().catch(() => ({}))) as Partial<Book>;
      const next: Book = { ...current };
      for (const k of EDITABLE) {
        if (k in body) (next as unknown as Record<string, unknown>)[k] = (body as Record<string, unknown>)[k];
      }
      next.linkedBookIds = Array.isArray(next.linkedBookIds)
        ? [...new Set(next.linkedBookIds.map(String))].filter((x) => x !== id).slice(0, 12)
        : [];
      next.seriesName = String(next.seriesName ?? "").slice(0, 120);
      if (!["idea", "writing", "art", "interior", "cover", "proof", "published"].includes(String(next.stage))) next.stage = "idea";
      // Character Library: only pictures that belong to this book, with a short name each.
      next.characters = Array.isArray(next.characters)
        ? next.characters
            .map((c) => ({ id: String(c?.id ?? ""), name: String(c?.name ?? "").trim().slice(0, 40), kind: (["badge", "prop", "cover", "page", "puzzle"].includes(String(c?.kind)) ? c.kind : "character") as "character" | "badge" | "prop" | "cover" | "page" | "puzzle" }))
            .filter((c) => IMAGE_ID_RE.test(c.id) && c.id.startsWith(`${id}__`))
            .map((c) => ({ ...c, name: c.name || "Character" }))
            .slice(0, 40)
        : [];
      next.characterRefId = "";
      // Never let a browser save overwrite job state.
      for (const k of JOB_FIELDS) (next as unknown as Record<string, unknown>)[k] = current[k];
      next.slug = slugify(next.title);
      next.updatedAt = new Date().toISOString();
      // Restore points go to their own blobs; the book keeps only light entries.
      if ("studio" in body && next.studio && typeof next.studio === "object") {
        const studio = { ...next.studio } as Record<string, unknown>;
        studio.snapshots = await splitSnapshots(snapIO, id, studio.snapshots, current.studio?.snapshots);
        next.studio = studio;
      }
      const bytes = JSON.stringify(next).length;
      if (bytes > SAFE_BOOK_BYTES && bytes > JSON.stringify(current).length) {
        return json({ error: `SAVE REFUSED: the book would be ${(bytes / 1_000_000).toFixed(1)} MB, over Studio's safe limit of ${(SAFE_BOOK_BYTES / 1_000_000).toFixed(1)} MB (the server refuses about 6 MB). Nothing was saved. Your text is still on this page.` }, 422);
      }
      await putBook(next);
      // Read the stored copy back and report its size and checksum, so the browser can prove the whole text was kept.
      // The reply is small on purpose: sending the whole book back made saves slow and pushed them toward the size limit.
      const stored = (await getBook(id)) ?? next;
      return json({ book: { id: stored.id, slug: stored.slug, title: stored.title, updatedAt: stored.updatedAt }, verify: verifyOf(stored) });
    }

    if (req.method === "DELETE" && id) {
      if (guest && !visible(await getBook(id))) return json({ error: "Not found" }, 404);
      await deleteBook(id);
      await deleteBookImages(id);
      return json({ ok: true });
    }

    return json({ error: "Method not allowed" }, 405);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
};
