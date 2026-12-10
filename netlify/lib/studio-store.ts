import type { Fingerprint, Proposal } from "./integrity.ts";
import { getStore } from "@netlify/blobs";

export type Mode = "activity" | "storybook" | "nonfiction" | "fiction" | "planner" | "gamebook" | "tracing";
export type JobStatus = "idle" | "running" | "done" | "error";

/** A named character picture in the book's Character Library (the picture is in the image store). */
export type RefKind = "character" | "badge" | "prop" | "cover" | "page" | "puzzle";
export interface CharacterRef {
  id: string;
  name: string;
  /** Characters keep their look; badges and props are redrawn exactly as designed. */
  kind: RefKind;
}

export interface Section {
  id: string;
  title: string;
  summary: string;
  draft: string;
  /** "coloring": a picture-only page. "template": a code-drawn page (planner, tracing). "cutout": single-sided cut-out sheet. "picture": a finished full-page picture (planner pages made in ChatGPT), printed alone. "detour": gamebook detour page. */
  kind?: "coloring" | "template" | "cutout" | "detour" | "picture" | "written";
  tpl?: string;
  data?: Record<string, string>;
  /** Fiction/nonfiction page role (front, back, partEnd, partStart); blank = chapter or divider. */
  role?: "front" | "back" | "partEnd" | "partStart";
  /** Which editions print this page: all, p1, p2, parts, full. */
  appears?: "all" | "p1" | "p2" | "parts" | "full" | "p2full";
  /** Start a new printed page at each heading of this level (matter pages, print only). */
  breakOn?: "h1" | "h2" | "h3" | "h4";
  /** Approved chapter: AI jobs never rewrite it. */
  locked?: boolean;
  /** What the chapter looked like when it was approved (word count, paragraphs, ends, checksum). */
  lockFp?: Fingerprint;
}

export interface APlusModule {
  id?: string;
  slot?: string;
  size: "970x600" | "970x300" | "300x300" | "std";
  headline: string;
  body: string;
  std?: "overlay" | "three" | "sidebar" | "left" | "right" | "text";
  images?: (string | undefined)[];
  cols?: { headline: string; body: string }[];
  sub?: string;
  bullets?: string[];
  /** Uploaded cover/page image, stored in the kdp-book-images store (not in the book JSON). */
  imageId?: string;
  fit?: "fit" | "fill";
  /** 300x300 only: show a compact caption bar under the image. */
  textBar?: boolean;
}

export interface KdpPackage {
  titleIdeas: string[];
  htmlDescription: string;
  keywords: string[];
  categories: string[];
  isLowContent: boolean;
  aPlusModules: APlusModule[];
  warnings?: string[];
}

export interface GeneratedImage {
  id: string;
  sectionId?: string;
  prompt: string;
  provider: ImageProvider;
  modelUsed: string;
  aspect: ImageAspect;
  stylePreset: StylePreset;
  quality: "low" | "medium";
  createdAt: string;
  /** "puzzle": the picture fills the worksheet box instead of being the page picture. */
  slot?: "puzzle";
}

export type ImageProvider = "openai-mini" | "openai-1.5" | "nano-banana" | "upload";
export type ImageAspect = "portrait" | "square" | "landscape";
export type StylePreset = "coloring" | "storybook" | "cover" | "aplus" | "library_bw" | "library_color" | "planner" | "cutout";

export interface ReviewFix { id: string; title: string; detail: string; target: "notes" | "styleBible" | "sections" }

export interface Book {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  mode: Mode;
  audience: string;
  seriesName: string;
  linkedBookIds: string[];
  trim: "8.5x8.5" | "8x10" | "8.5x11" | "6x9" | "5.5x8.5";
  aiDisclosure: "none" | "assisted" | "generated";
  notes: string;
  styleBible: string;
  sections: Section[];
  review: string;
  workbook: string;
  kdp: KdpPackage | null;
  /** Metadata only. The pictures themselves are in the kdp-book-images store. Written by the server. */
  images: GeneratedImage[];
  characterRefId: string;
  /** Character Library: several named reference pictures sent to the image engines. */
  characters: CharacterRef[];
  /** Tab 1: market research, pre-outline review and the safe-undo backups. */
  research: string;
  preReview: string;
  reviewQuestion: string;
  reviewDirection: string;
  polishDirection: string;
  previousNotesBackup: string | null;
  previousStyleBibleBackup: string | null;
  previousSectionsBackup: Section[] | null;
  /** Printable book: the small label on each page (for example "HAPPY TRAILS COLLECTION"). */
  nameplateLabel: string;
  /** Cover Studio settings (title, author, series pill, page count, picture ids). */
  cover: Record<string, unknown>;
  /** Markdown proposal from the Book Rescue Audit. Editable in the Studio. */
  rescueAudit: string;
  preReviewFixes: ReviewFix[];
  preReviewSelected: string[];
  reviewFixes: ReviewFix[];
  reviewSelected: string[];
  lastApplied: { kind: "idea" | "qa"; at: string; changes: string[]; /** AI changes were held for approval, not applied. */ proposed?: boolean } | null;
  /** Held AI rewrites by section id, waiting for the author to accept or reject each. */
  proposals?: Record<string, Proposal>;
  approvedAt: string;
  /** Where the book is in the work: idea, writing, art, interior, cover, proof, published. */
  stage: string;
  ignoredAssetNames: string[];
  cornerPropId: string;
  /** Studio extras: flags for Claude, snapshots, launch checklist, target date, book type. Edited by the browser. */
  studio: Record<string, unknown>;
  /** Set to "guest" for books made by the guest login. The guest sees only these; the owner sees every book. */
  owner?: "guest";
  jobStatus: JobStatus;
  jobAction: string;
  jobError: string;
  jobUpdatedAt: string;
  createdAt: string;
  updatedAt: string;
}

export const JOB_FIELDS = ["jobStatus", "jobAction", "jobError", "jobUpdatedAt"] as const;

export function studioStore() {
  return getStore({ name: "kdp-book-studio", consistency: "strong" });
}

/** Generated and uploaded pictures live here, never inside the book JSON. */
export function imageStore() {
  return getStore({ name: "kdp-book-images", consistency: "strong" });
}

export const IMAGE_ID_RE = /^[0-9a-f-]{36}__[0-9a-f-]{36}$/;

export async function deleteBookImages(bookId: string): Promise<void> {
  const store = imageStore();
  const { blobs } = await store.list({ prefix: `${bookId}__` });
  await Promise.all(blobs.map((b) => store.delete(b.key)));
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "book"
  );
}

export function newBook(partial: Partial<Book>): Book {
  const now = new Date().toISOString();
  const title = partial.title?.trim() || "Untitled book";
  return {
    id: partial.id || crypto.randomUUID(),
    slug: partial.slug || slugify(title),
    title,
    subtitle: partial.subtitle ?? "",
    mode: partial.mode ?? "activity",
    audience: partial.audience ?? "",
    seriesName: partial.seriesName ?? "",
    linkedBookIds: partial.linkedBookIds ?? [],
    trim: partial.trim ?? "8.5x11",
    aiDisclosure: partial.aiDisclosure ?? "none",
    notes: partial.notes ?? "",
    styleBible: partial.styleBible ?? "",
    sections: partial.sections ?? [],
    review: partial.review ?? "",
    workbook: partial.workbook ?? "",
    kdp: partial.kdp ?? null,
    images: [],
    characterRefId: "",
    characters: [],
    research: "",
    preReview: "",
    reviewQuestion: "",
    reviewDirection: "",
    polishDirection: "",
    previousNotesBackup: null,
    previousStyleBibleBackup: null,
    previousSectionsBackup: null,
    nameplateLabel: "",
    cover: {},
    rescueAudit: "",
    preReviewFixes: [],
    preReviewSelected: [],
    reviewFixes: [],
    reviewSelected: [],
    lastApplied: null,
    approvedAt: "",
    stage: "idea",
    ignoredAssetNames: [],
    studio: partial.studio ?? {},
    cornerPropId: "",
    jobStatus: "idle",
    jobAction: "",
    jobError: "",
    jobUpdatedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

const key = (id: string) => `books/${id}.json`;

/** Books saved before series memory existed get the new fields filled in. */
function normalise(b: Book | null): Book | null {
  if (!b) return b;
  b.seriesName ??= "";
  b.linkedBookIds ??= [];
  b.images ??= [];
  b.characterRefId ??= "";
  b.characters ??= [];
  b.research ??= "";
  b.preReview ??= "";
  b.reviewQuestion ??= "";
  b.reviewDirection ??= "";
  b.polishDirection ??= "";
  b.previousNotesBackup ??= null;
  b.previousStyleBibleBackup ??= null;
  b.previousSectionsBackup ??= null;
  b.nameplateLabel ??= "";
  b.cover ??= {};
  b.preReviewFixes ??= [];
  b.preReviewSelected ??= [];
  b.reviewFixes ??= [];
  b.reviewSelected ??= [];
  b.lastApplied ??= null;
  b.approvedAt ??= "";
  b.stage ??= "idea";
  b.ignoredAssetNames ??= [];
  b.cornerPropId ??= "";
  b.studio ??= {};
  if (!["8.5x8.5", "8x10", "8.5x11", "6x9", "5.5x8.5"].includes(b.trim)) b.trim = "8.5x11";
  // The old single reference becomes the first library entry.
  if (b.characterRefId && !b.characters.some((c) => c.id === b.characterRefId)) b.characters.push({ id: b.characterRefId, name: "Main character", kind: "character" });
  for (const c of b.characters) c.kind ??= "character";
  b.characterRefId = "";
  b.rescueAudit ??= "";
  return b;
}

export async function getBook(id: string): Promise<Book | null> {
  return normalise((await studioStore().get(key(id), { type: "json" })) as Book | null);
}

export async function putBook(book: Book): Promise<void> {
  await studioStore().setJSON(key(book.id), book);
}

export async function deleteBook(id: string): Promise<void> {
  await studioStore().delete(key(id));
  await deleteSnapshotBlobs(id);
}

// Restore points live in their own blobs (snap/<bookId>/<id>), not inside the book.
const snapKey = (bookId: string, id: string) => `snap/${bookId}/${id}`;
const SNAP_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export async function putSnapshotBlob(bookId: string, snap: Record<string, unknown>): Promise<number> {
  const id = String(snap.id ?? "");
  if (!SNAP_ID_RE.test(id)) throw new Error("A restore point has an invalid id, so it was not saved.");
  const text = JSON.stringify(snap);
  await studioStore().setJSON(snapKey(bookId, id), snap);
  const back = await studioStore().get(snapKey(bookId, id), { type: "json" });
  if (!back || JSON.stringify(back).length !== text.length) throw new Error("A restore point could not be stored completely, so nothing was changed.");
  return text.length;
}
export async function getSnapshotBlob(bookId: string, id: string): Promise<Record<string, unknown> | null> {
  if (!SNAP_ID_RE.test(id)) return null;
  return (await studioStore().get(snapKey(bookId, id), { type: "json" })) as Record<string, unknown> | null;
}
export async function deleteSnapshotBlobs(bookId: string, ids?: string[]): Promise<void> {
  const store = studioStore();
  if (ids) { await Promise.all(ids.filter((i) => SNAP_ID_RE.test(i)).map((i) => store.delete(snapKey(bookId, i)))); return; }
  const { blobs } = await store.list({ prefix: `snap/${bookId}/` });
  await Promise.all(blobs.map((b) => store.delete(b.key)));
}

export async function listBooks(): Promise<Book[]> {
  const store = studioStore();
  const { blobs } = await store.list({ prefix: "books/" });
  const books = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" }) as Promise<Book | null>));
  return books.map(normalise).filter((b): b is Book => !!b).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Pre-seed the two Steady Under Pressure books when the store is empty. */
export async function seedIfEmpty(): Promise<Book[]> {
  const existing = await listBooks();
  if (existing.length) return existing;
  const book = newBook({
    title: "Steady Under Pressure",
    mode: "nonfiction",
    audience: "IT professionals and help desk teams",
    trim: "6x9",
    notes: "IT book. Edit the subtitle, audience and notes to match the published edition.",
  });
  const workbook = newBook({
    title: "Steady Under Pressure: Companion Workbook",
    mode: "nonfiction",
    audience: "IT professionals and help desk teams",
    trim: "8.5x11",
    notes: "Companion workbook for Steady Under Pressure. Use the Extract Workbook action to build takeaways, scenario prompts and checklists from the book.",
  });
  await putBook(book);
  await putBook(workbook);
  return [book, workbook];
}
