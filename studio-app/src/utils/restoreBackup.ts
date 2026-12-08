import type { Book, Snapshot } from "../types";
import { patchFromSnapshot } from "./studioMeta";

export const BACKUP_FORMAT = "bright-trails-studio-restore-point";
export const BACKUP_VERSION = 1;

/** What a backup file holds, and what it cannot hold. Shown in Studio and written into every file. */
export const BACKUP_INCLUDED = [
  "Title, subtitle, audience, book type and trim size",
  "Author, cover settings and cover ideas (in the cover settings)",
  "Complete manuscript text, with section ids, titles and order",
  "Section summaries, outlines, POV/location fields and every other section setting",
  "Chapter locks (approved chapters stay locked, with their checksums)",
  "Style Bible and Notes (series memory you keep in Notes)",
  "Series name, book number, collection and the linked earlier books",
  "Front and back matter pages and the export choices (series line, even pages and so on)",
  "Companion workbook text",
  "The restore point's name and its original date and time",
];
export const BACKUP_NOT_INCLUDED = [
  "Pictures and uploaded images, and the cover art files (a restore brings back the settings that point at them, not a picture you deleted later)",
  "The Character Library and the shared Library items",
  "The KDP package (description, keywords, A+ content), reviews and their fix lists, market research",
  "Launch checklist ticks, flags, proofs and job status",
  "The other restore points",
  "Sign-in details, API keys and tokens: none are ever stored in a backup",
];

/** JSON with sorted keys, so the same data always gives the same checksum. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return "[" + v.map((x) => canonical(x === undefined ? null : x)).join(",") + "]";
  const o = v as Record<string, unknown>;
  return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
}
export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface Backup {
  format: string; version: number; app: string; exportedAt: string;
  book: { title: string; slug: string; mode: string };
  restorePoint: Snapshot;
  scope: { included: string[]; notIncluded: string[] };
  checksum: { algorithm: "SHA-256"; of: "restorePoint"; value: string };
}

const pad = (n: number) => String(n).padStart(2, "0");
/** the-sunken-warden_STYLE_BIBLE_UPDATE_20261208_101500.json */
export function backupFileName(book: Book, snap: Snapshot): string {
  const d = new Date(snap.at);
  const stamp = isNaN(d.getTime()) ? "unknown-time" : `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const label = snap.label.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase().slice(0, 50) || "RESTORE_POINT";
  const slug = (book.slug || book.title).normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "book";
  return `${slug}_${label}_${stamp}.json`;
}

/** The file for ONE saved restore point (never the current project). */
export async function buildBackup(book: Book, snap: Snapshot): Promise<Backup> {
  const restorePoint = JSON.parse(JSON.stringify(snap)) as Snapshot;
  return {
    format: BACKUP_FORMAT, version: BACKUP_VERSION, app: "Bright Trails Studio", exportedAt: new Date().toISOString(),
    book: { title: book.title, slug: book.slug, mode: book.mode },
    restorePoint,
    scope: { included: BACKUP_INCLUDED, notIncluded: BACKUP_NOT_INCLUDED },
    checksum: { algorithm: "SHA-256", of: "restorePoint", value: await sha256Hex(canonical(restorePoint)) },
  };
}

export interface ParsedBackup { snap: Snapshot; bookTitle: string; version: number | null; legacy: boolean; notes: string[] }
export type ParseResult = { ok: true; value: ParsedBackup } | { ok: false; error: string };

const isStr = (v: unknown): v is string => typeof v === "string";

/** Reads and checks a backup file. Corrupt, incomplete or newer-format files are rejected; nothing is applied. */
export async function parseBackup(text: string, current: Book): Promise<ParseResult> {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: "This file is not valid JSON, so it is damaged or not a Studio backup." }; }
  if (!raw || typeof raw !== "object") return { ok: false, error: "This file does not contain a Studio backup." };
  const o = raw as Partial<Backup> & { restorePoint?: unknown };
  const rp = o.restorePoint as Partial<Snapshot> | undefined;
  if (!rp || typeof rp !== "object") return { ok: false, error: "No restore point was found in this file." };
  const legacy = o.format === undefined && o.version === undefined;
  if (!legacy && o.format !== BACKUP_FORMAT) return { ok: false, error: "This is not a Bright Trails Studio restore point file." };
  if (!legacy && (typeof o.version !== "number" || !Number.isInteger(o.version) || o.version < 1)) return { ok: false, error: "The backup version number is missing or invalid." };
  if (!legacy && (o.version as number) > BACKUP_VERSION) return { ok: false, error: `This backup was made by a newer version of Studio (backup format ${o.version}). Update Studio before importing it.` };
  // Required content: every one must be present, or the file is incomplete.
  for (const k of ["label", "title", "subtitle", "notes", "styleBible", "at"] as const) if (!isStr(rp[k])) return { ok: false, error: `The backup is incomplete: "${k}" is missing.` };
  if (isNaN(new Date(rp.at as string).getTime())) return { ok: false, error: "The backup's date and time are invalid." };
  if (!Array.isArray(rp.sections)) return { ok: false, error: "The backup is incomplete: the section list is missing." };
  for (const [i, s] of (rp.sections as unknown[]).entries()) {
    const sec = s as Record<string, unknown> | null;
    if (!sec || typeof sec !== "object" || !isStr(sec.id) || !isStr(sec.title) || !isStr(sec.draft) || !isStr(sec.summary)) return { ok: false, error: `Section ${i + 1} in the backup is incomplete or damaged.` };
  }
  if (rp.cover !== undefined && (typeof rp.cover !== "object" || rp.cover === null)) return { ok: false, error: "The cover settings in the backup are damaged." };
  if (rp.extra !== undefined) {
    const x = rp.extra as unknown as Record<string, unknown> | null;
    if (!x || typeof x !== "object" || !Array.isArray(x.linkedBookIds) || typeof x.studio !== "object" || x.studio === null) return { ok: false, error: "The project settings in the backup are damaged." };
  }
  const notes: string[] = [];
  if (legacy) notes.push("This file was made before backups had a version and checksum, so its integrity cannot be verified. Check the comparison carefully.");
  else {
    const want = o.checksum?.value;
    if (!isStr(want)) return { ok: false, error: "The integrity checksum is missing, so this file cannot be trusted." };
    const got = await sha256Hex(canonical(rp));
    if (got !== want) return { ok: false, error: "The integrity check failed: the file was changed or damaged after it was saved. It was not imported." };
  }
  const snap = rp as Snapshot;
  const title = o.book?.title ?? snap.title;
  if (!snap.cover) notes.push("This restore point has no cover settings (it was saved before covers were included). Your current cover stays as it is.");
  if (!snap.extra) notes.push("This restore point has no series, matter-page or layout settings (saved before they were included). Those stay as they are now.");
  if (title && current.title && title.trim() !== current.title.trim() && snap.title.trim() !== current.title.trim()) notes.push(`This backup is from a book called "${title}", and this book is called "${current.title}". Restoring will replace this book's text and settings with that book's.`);
  const curIds = new Set(current.sections.map((s) => s.id)), snapIds = new Set(snap.sections.map((s) => s.id));
  const gone = current.sections.filter((s) => !snapIds.has(s.id)).length, added = snap.sections.filter((s) => !curIds.has(s.id)).length;
  if (gone) notes.push(`${gone} section${gone === 1 ? " in the current book is" : "s in the current book are"} not in this backup. They will be removed from the book, but kept in the restore point saved automatically before the import.`);
  if (added) notes.push(`${added} section${added === 1 ? " in this backup is" : "s in this backup are"} not in the current book and will be added.`);
  const locked = snap.sections.filter((s) => s.locked).length;
  if (locked) notes.push(`${locked} chapter${locked === 1 ? " is" : "s are"} locked in this backup and will be locked after the restore.`);
  return { ok: true, value: { snap, bookTitle: title, version: legacy ? null : (o.version as number), legacy, notes } };
}

/** Book changes for restoring a checked backup. The current project is saved as a new restore point in the same update. */
export function applyBackup(book: Book, snap: Snapshot): Partial<Book> {
  return patchFromSnapshot(book, snap, `Before importing backup "${snap.label}"`.slice(0, 120));
}
