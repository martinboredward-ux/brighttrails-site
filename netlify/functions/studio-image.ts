import type { Config } from "@netlify/functions";
import { checkAuth, json } from "../lib/studio-auth.ts";
import { IMAGE_ID_RE, getBook, imageStore, putBook } from "../lib/studio-store.ts";

export const config: Config = { path: "/api/studio/image" };

const TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_BYTES = 1_500_000; // pictures are shrunk to well under 400 KB in the browser; this is a safety cap

export default async (req: Request): Promise<Response> => {
  const denied = checkAuth(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const store = imageStore();
  try {
    if (req.method === "GET") {
      const id = url.searchParams.get("id") ?? "";
      if (!IMAGE_ID_RE.test(id)) return json({ error: "Bad image id" }, 400);
      const hit = await store.getWithMetadata(id, { type: "arrayBuffer" });
      if (!hit) return json({ error: "Not found" }, 404);
      const type = String((hit.metadata as { contentType?: string } | null)?.contentType ?? "image/png");
      return new Response(hit.data, { headers: { "content-type": type, "cache-control": "private, max-age=86400" } });
    }

    if (req.method === "POST") {
      const bookId = url.searchParams.get("bookId") ?? "";
      if (!(await getBook(bookId))) return json({ error: "Book not found" }, 404);
      // Put a picture that is already in this book (for example a Character Library item) onto one page.
      // It is copied, so removing it from the page never breaks the Library item.
      const copyFrom = url.searchParams.get("copyFrom") ?? "";
      if (copyFrom) {
        const sid = url.searchParams.get("sectionId") ?? "";
        if (!IMAGE_ID_RE.test(copyFrom) || !copyFrom.startsWith(`${bookId}__`)) return json({ error: "Bad picture id" }, 400);
        const src = await store.getWithMetadata(copyFrom, { type: "arrayBuffer" });
        if (!src) return json({ error: "That library picture was not found" }, 404);
        const book = await getBook(bookId);
        if (!book || !book.sections.some((s) => s.id === sid)) return json({ error: "Page not found" }, 404);
        // move=1: a gallery picture that is not a Library item is re-attached to this page as it is (no duplicate is made).
        const existing = book.images.find((i) => i.id === copyFrom);
        if (url.searchParams.get("move") === "1" && existing && !(book.characters ?? []).some((c) => c.id === copyFrom)) {
          const moved = { ...existing, sectionId: sid, createdAt: new Date().toISOString(), ...(url.searchParams.get("slot") === "puzzle" ? { slot: "puzzle" as const } : {}) };
          book.images = [...book.images.filter((i) => i.id !== copyFrom), moved];
          book.updatedAt = new Date().toISOString();
          await putBook(book);
          return json({ id: copyFrom, image: moved }, 200);
        }
        const contentType = String((src.metadata as { contentType?: string } | null)?.contentType ?? "image/png");
        const newId = `${bookId}__${crypto.randomUUID()}`;
        await store.set(newId, src.data, { metadata: { contentType, bookId, bytes: src.data.byteLength } });
        const aspect = ["portrait", "square", "landscape"].includes(url.searchParams.get("aspect") ?? "") ? (url.searchParams.get("aspect") as "portrait" | "square" | "landscape") : "square";
        const preset = ["coloring", "storybook", "cover", "aplus"].includes(url.searchParams.get("preset") ?? "") ? (url.searchParams.get("preset") as "coloring" | "storybook" | "cover" | "aplus") : "storybook";
        const label = (url.searchParams.get("label") ?? "").slice(0, 60);
        const slot = url.searchParams.get("slot") === "puzzle" ? ("puzzle" as const) : undefined;
        const image = { id: newId, sectionId: sid, prompt: `Library: ${label || "picture"}`, provider: "upload" as const, modelUsed: "From the Library", aspect, stylePreset: preset, quality: "low" as const, createdAt: new Date().toISOString(), ...(slot ? { slot } : {}) };
        book.images = [...book.images, image].slice(-200);
        book.updatedAt = new Date().toISOString();
        await putBook(book);
        return json({ id: newId, image }, 201);
      }
      const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (!TYPES.has(type)) return json({ error: "Only PNG, JPEG or WebP images" }, 415);
      const bytes = await req.arrayBuffer();
      if (bytes.byteLength === 0) return json({ error: "Empty upload" }, 400);
      if (bytes.byteLength > MAX_BYTES) return json({ error: "Image is too large. The Studio shrinks images in your browser first; try a smaller one." }, 413);
      const id = `${bookId}__${crypto.randomUUID()}`;
      await store.set(id, bytes, { metadata: { contentType: type, bookId, bytes: bytes.byteLength } });
      // A picture made elsewhere (for example in ChatGPT) and attached to one page: it is saved in the book's
      // picture list for that section, exactly like a generated picture, so the page, the PDF and the HTML use it.
      const sectionId = url.searchParams.get("sectionId") ?? "";
      if (sectionId) {
        const book = await getBook(bookId);
        if (book && book.sections.some((s) => s.id === sectionId)) {
          const aspect = ["portrait", "square", "landscape"].includes(url.searchParams.get("aspect") ?? "") ? (url.searchParams.get("aspect") as "portrait" | "square" | "landscape") : "square";
          const preset = ["coloring", "storybook", "cover", "aplus"].includes(url.searchParams.get("preset") ?? "") ? (url.searchParams.get("preset") as "coloring" | "storybook" | "cover" | "aplus") : "storybook";
          const slot = url.searchParams.get("slot") === "puzzle" ? ("puzzle" as const) : undefined;
          const image = { id, sectionId, prompt: "Uploaded picture", provider: "upload" as const, modelUsed: "Uploaded picture", aspect, stylePreset: preset, quality: "low" as const, createdAt: new Date().toISOString(), ...(slot ? { slot } : {}) };
          book.images = [...book.images, image].slice(-200);
          book.updatedAt = new Date().toISOString();
          await putBook(book);
          return json({ id, image }, 201);
        }
      }
      return json({ id }, 201);
    }

    if (req.method === "DELETE") {
      const id = url.searchParams.get("id") ?? "";
      if (!IMAGE_ID_RE.test(id)) return json({ error: "Bad image id" }, 400);
      await store.delete(id);
      // Drop it from the book's list of generated pictures too.
      const book = await getBook(id.split("__")[0]);
      if (book) {
        const before = book.images.length;
        book.images = book.images.filter((i) => i.id !== id);
        const hadChars = book.characters.length;
        book.characters = book.characters.filter((c) => c.id !== id);
        if (book.characterRefId === id) book.characterRefId = "";
        if (book.images.length !== before || book.characters.length !== hadChars) {
          book.updatedAt = new Date().toISOString();
          await putBook(book);
        }
      }
      return json({ ok: true });
    }

    return json({ error: "Method not allowed" }, 405);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
};
