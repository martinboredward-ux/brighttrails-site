import type { Action, Book, GeneratedImage, ImageAspect, ImageProvider, KdpPackage, StylePreset, CoverIdeas, Snapshot } from "./types";

const KEY = "studio-password";
export const getPassword = () => sessionStorage.getItem(KEY) ?? "";
export const setPassword = (p: string) => sessionStorage.setItem(KEY, p);
export const clearPassword = () => sessionStorage.removeItem(KEY);

export class AuthError extends Error {}

export async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", "x-studio-password": getPassword(), ...(init.headers ?? {}) },
  });
  if (res.status === 401) throw new AuthError("Wrong password");
  // Netlify refuses a request bigger than about 6 MB before the Studio sees it. Say so plainly instead of showing a stray error page.
  if (res.status === 413) throw new Error("SAVE FAILED: the request is too large for the server (413). Nothing was saved. Your text is still on this page, so do not refresh. Keep a copy of anything important.");
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) : {}; } catch {
    // Not JSON: usually a Netlify error page (timeout, paused site, function crash). Show its status and the start of the text.
    throw new Error(`The server answered ${res.status} with a page instead of data: ${text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160)}`);
  }
  if (!res.ok) throw new Error(String(data.error ?? `Request failed (${res.status})`));
  return data as T;
}

/** A background job that has shown no progress for 20 minutes was killed by the server's time limit; unlock the book instead of leaving every text box read-only. */
const unstick = (b: Book): Book =>
  b.jobStatus === "running" && b.jobUpdatedAt && Date.now() - Date.parse(b.jobUpdatedAt) > 20 * 60 * 1000
    ? { ...b, jobStatus: "error", jobError: "The last job stopped before it finished (no progress for 20 minutes). Drafts finished so far are saved. You can edit again; press Draft all and choose \"only empty\" to continue." }
    : b;
export const listBooks = () => call<{ books: Book[] }>("/api/studio/books").then((r) => r.books.map(unstick));
export const getBook = (id: string) => call<{ book: Book }>(`/api/studio/books/${id}`).then((r) => unstick(r.book));
/** One restore point in full (the book itself only carries a light entry for each). */
export const getSnapshot = (bookId: string, id: string) => call<{ snapshot: Snapshot }>(`/api/studio/books/${bookId}/snapshots/${encodeURIComponent(id)}`).then((r) => r.snapshot);
export const createBook = (b: Partial<Book>) =>
  call<{ book: Book }>("/api/studio/books", { method: "POST", body: JSON.stringify(b) }).then((r) => r.book);
export interface SaveVerify { notes: { length: number; sha: string }; styleBible: { length: number; sha: string }; sections: { count: number; draftLength: number } }
export interface SaveReply { book: { id: string; slug: string; title: string; updatedAt: string }; verify: SaveVerify }
/** Saves only the fields in `patch`. The server keeps every other field as it was. */
export const saveBook = (id: string, patch: Partial<Book>) =>
  call<SaveReply>(`/api/studio/books/${id}`, { method: "PUT", body: JSON.stringify(patch) });
export const removeBook = (id: string) => call<{ ok: boolean }>(`/api/studio/books/${id}`, { method: "DELETE" });
export const generateKdp = (bookId: string) =>
  call<{ kdp: KdpPackage }>("/api/studio/generate-kdp-package", { method: "POST", body: JSON.stringify({ bookId }) }).then((r) => r.kdp);

export const generateRescueAudit = (bookId: string) =>
  call<{ rescueAudit: string }>("/api/studio/rescue-audit", { method: "POST", body: JSON.stringify({ bookId }) }).then((r) => r.rescueAudit);

/** Starts a background job. Netlify answers 202 at once; poll getBook for jobStatus. */
export async function startJob(payload: { bookId: string; action: Action; sectionId?: string; model?: "haiku" | "sonnet"; onlyEmpty?: boolean; count?: number; propose?: boolean }) {
  const res = await fetch("/.netlify/functions/book-studio-background", {
    method: "POST",
    headers: { "content-type": "application/json", "x-studio-password": getPassword() },
    body: JSON.stringify(payload),
  });
  if (res.status === 401) throw new AuthError("Wrong password");
  if (!res.ok && res.status !== 202) throw new Error(`Could not start the job (${res.status})`);
}

// Pictures live in their own store and are fetched with the password header, then shown from a
// blob: URL, so the password never appears in an address.
export async function uploadImage(bookId: string, blob: Blob): Promise<string> {
  const res = await fetch(`/api/studio/image?bookId=${encodeURIComponent(bookId)}`, {
    method: "POST",
    headers: { "content-type": blob.type || "image/jpeg", "x-studio-password": getPassword() },
    body: blob,
  });
  if (res.status === 401) throw new AuthError("Wrong password");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
  return data.id as string;
}

/** Attach a picture made elsewhere (for example ChatGPT) to one page. The server adds it to that section's pictures. */
export async function uploadSectionImage(bookId: string, sectionId: string, blob: Blob, aspect: ImageAspect, preset: StylePreset, slot?: "puzzle", move?: boolean): Promise<GeneratedImage> {
  const res = await fetch(`/api/studio/image?bookId=${encodeURIComponent(bookId)}&sectionId=${encodeURIComponent(sectionId)}&aspect=${aspect}&preset=${preset}${slot ? "&slot=puzzle" : ""}${move ? "&move=1" : ""}`, {
    method: "POST",
    headers: { "content-type": blob.type || "image/jpeg", "x-studio-password": getPassword() },
    body: blob,
  });
  if (res.status === 401) throw new AuthError("Wrong password");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
  if (!data.image) throw new Error("The picture uploaded but could not be attached to this page. Try again.");
  return data.image as GeneratedImage;
}

/** Put a Library picture on one page. The server copies it, so the Library item stays untouched. */
export async function copyLibraryToSection(bookId: string, sectionId: string, fromId: string, label: string, aspect: ImageAspect, preset: StylePreset, slot?: "puzzle", move?: boolean): Promise<GeneratedImage> {
  const res = await fetch(`/api/studio/image?bookId=${encodeURIComponent(bookId)}&sectionId=${encodeURIComponent(sectionId)}&copyFrom=${encodeURIComponent(fromId)}&label=${encodeURIComponent(label)}&aspect=${aspect}&preset=${preset}${slot ? "&slot=puzzle" : ""}${move ? "&move=1" : ""}`, {
    method: "POST",
    headers: { "x-studio-password": getPassword() },
  });
  if (res.status === 401) throw new AuthError("Wrong password");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Could not put it on the page (${res.status})`);
  if (!data.image) throw new Error("The picture could not be attached to this page. Try again.");
  return data.image as GeneratedImage;
}

export async function fetchImageBlob(id: string): Promise<Blob> {
  const res = await fetch(`/api/studio/image?id=${encodeURIComponent(id)}`, { headers: { "x-studio-password": getPassword() } });
  if (res.status === 401) throw new AuthError("Wrong password");
  if (!res.ok) throw new Error(`Could not load image (${res.status})`);
  return res.blob();
}

export const deleteImage = (id: string) =>
  fetch(`/api/studio/image?id=${encodeURIComponent(id)}`, { method: "DELETE", headers: { "x-studio-password": getPassword() } }).catch(() => undefined);

export interface ImageJobRequest {
  bookId: string;
  provider: ImageProvider;
  quality: "low" | "medium";
  aspect: ImageAspect;
  stylePreset: StylePreset;
  prompt: string;
  referenceImageIds?: string[];
  sectionId?: string;
}
export interface ImageJob { id: string; status: "queued" | "running" | "done" | "error"; imageId?: string; image?: GeneratedImage; notes?: string[]; error?: string }

/** Starts an image job and waits for it, checking every few seconds (up to 6 minutes). */
export async function generateImage(req: ImageJobRequest, onTick?: (status: string) => void): Promise<{ job: ImageJob; image: GeneratedImage }> {
  const { jobId } = await call<{ jobId: string }>("/api/studio/generate-image", { method: "POST", body: JSON.stringify(req) });
  const started = Date.now();
  let misses = 0;
  while (Date.now() - started < 6 * 60_000) {
    await new Promise((r) => setTimeout(r, 2500));
    try {
      const { job } = await call<{ job: ImageJob }>(`/api/studio/generate-image?jobId=${jobId}`);
      onTick?.(job.status);
      if (job.status === "error") throw new Error(job.error || "Image generation failed");
      if (job.status === "done" && job.image) return { job, image: job.image };
    } catch (e) {
      if (e instanceof AuthError) throw e;
      // The job record can take a moment to appear. Anything else is a real failure.
      if (e instanceof Error && /Not found/i.test(e.message) && misses++ < 8) continue;
      throw e;
    }
  }
  throw new Error("The picture is taking too long. Check the gallery in a minute; it may still appear.");
}

export const coverIdeas = (payload: Record<string, unknown>) =>
  call<CoverIdeas>("/api/studio/cover-ideas", { method: "POST", body: JSON.stringify(payload) });

export interface CoverCheck { ok: boolean; summary: string; checks: { name: string; pass: boolean; note: string }[] }
export const checkCover = (payload: Record<string, unknown>) =>
  call<CoverCheck>("/api/studio/cover-check", { method: "POST", body: JSON.stringify(payload) });

export interface ReservedItem { name: string; owner?: string; note?: string }
export interface Reserved { names: ReservedItem[]; animals: ReservedItem[]; allowed: string[] }
export interface UsageDay { day: string; images: number; byKey: Record<string, number> }
export interface StudioSettings { reserved: Reserved; limits: { imagesPerDay: number }; usage: UsageDay[] }
export const getSettings = () => call<StudioSettings>("/api/studio/settings");
export const putSettings = (p: { reserved?: Reserved; limits?: { imagesPerDay: number } }) =>
  call<StudioSettings>("/api/studio/settings", { method: "PUT", body: JSON.stringify(p) });

export interface PictureCheck { ok: boolean; summary: string; checks: { what: string; wanted: string; seen: string; pass: boolean }[]; fix: string }
export const pictureCheck = (bookId: string, sectionId: string, imageId: string) =>
  call<PictureCheck>("/api/studio/picture-check", { method: "POST", body: JSON.stringify({ bookId, sectionId, imageId }) });

export interface AplusAutoModule { slot: string; size: "970x600" | "970x300" | "300x300"; imageId: string; headline: string; body: string; fit: "fit" | "fill"; textBar: boolean; why: string }
export const aplusAuto = (payload: { bookId: string; candidates: { id: string; label: string; jpeg: string }[]; model?: "haiku" | "sonnet" }) =>
  call<{ modules: AplusAutoModule[] }>("/api/studio/aplus-auto", { method: "POST", body: JSON.stringify(payload) });

/** Ask Claude: chat about one book. The server adds the book's text; send only the conversation.
 *  The answer is written by a background job (a long review outlasts a normal request), so this starts it and waits for it. */
export async function askClaude(bookId: string, messages: { role: "user" | "assistant"; content: string }[], model: "haiku" | "sonnet" = "haiku"): Promise<string> {
  const chatId = crypto.randomUUID();
  const res = await fetch("/.netlify/functions/studio-chat-background", {
    method: "POST",
    headers: { "content-type": "application/json", "x-studio-password": getPassword() },
    body: JSON.stringify({ chatId, bookId, messages, model }),
  });
  if (res.status === 401) throw new AuthError("Wrong password");
  if (!res.ok && res.status !== 202) throw new Error(`Could not start the chat (${res.status})`);
  const until = Date.now() + 6 * 60 * 1000;
  let misses = 0;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 2500));
    try {
      const r = await call<{ status: string; reply?: string; error?: string }>(`/api/studio/chat?id=${chatId}`);
      misses = 0;
      if (r.status === "done") return r.reply ?? "";
      if (r.status === "error") throw new Error(r.error || "No answer came back.");
    } catch (e) {
      if (e instanceof AuthError || (e instanceof Error && !/connection|network|fetch|failed/i.test(e.message))) throw e;
      if (++misses > 6) throw e;
    }
  }
  throw new Error("The answer is taking too long. Try asking for a smaller part, such as items 1 to 3.");
}

// Editorial Review (read-only). The job writes its results to storage apart from the manuscript; these start it and read them back.
import type { ReviewRun, ReviewScope, ContextOptions, ModelKey } from "../../netlify/lib/review-scope";
export type { ReviewRun, ReviewScope, ContextOptions, ModelKey };
export type ReviewListItem = { id: string; label: string; status: ReviewRun["status"]; createdAt: string; model: ModelKey; batches: number; done: number };

export async function startReview(payload: { bookId: string; runId?: string; scope?: ReviewScope; options?: ContextOptions; focus?: string; model?: ModelKey; retry?: string; simulate?: "empty" | "context" | "timeout" }) {
  const res = await fetch("/.netlify/functions/studio-review-background", {
    method: "POST",
    headers: { "content-type": "application/json", "x-studio-password": getPassword() },
    body: JSON.stringify(payload),
  });
  if (res.status === 401) throw new AuthError("Wrong password");
  if (!res.ok && res.status !== 202) throw new Error(`Could not start the review (${res.status})`);
}
export const getReviewRun = (bookId: string, id: string) =>
  call<{ run: ReviewRun | null }>(`/api/studio/review?bookId=${encodeURIComponent(bookId)}&id=${id}`).then((r) => r.run);
export const listReviews = (bookId: string) =>
  call<{ runs: ReviewListItem[] }>(`/api/studio/review?bookId=${encodeURIComponent(bookId)}`).then((r) => r.runs);
export const deleteReview = (bookId: string, id: string) =>
  call<{ ok: boolean }>(`/api/studio/review?bookId=${encodeURIComponent(bookId)}&id=${id}`, { method: "DELETE" });
