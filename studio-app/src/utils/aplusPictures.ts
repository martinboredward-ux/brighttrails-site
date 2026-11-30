import type { Book } from "../types";
import { fetchImageBlob } from "../api";
import { blobToImage } from "../imageTools";

export interface APlusPicture { id: string; label: string }

/** Pictures an A+ module can use, best first: front cover, back art, then page pictures spread across the book. */
export function aplusPictures(book: Book, max = 14): APlusPicture[] {
  const out: APlusPicture[] = [];
  const seen = new Set<string>();
  const add = (id: string | undefined, label: string) => { if (id && !seen.has(id)) { seen.add(id); out.push({ id, label }); } };
  add(book.cover?.frontArtId, "Front cover art");
  add(book.cover?.backArtId, "Back cover art");
  const secTitle = new Map(book.sections.map((s, i) => [s.id, `Page ${i + 1}: ${s.title}`]));
  const pages = book.images.filter((i) => i.slot !== "puzzle" && i.sectionId && secTitle.has(i.sectionId));
  const bySection = new Map<string, typeof pages[number]>();
  for (const i of pages) bySection.set(i.sectionId as string, i); // newest picture per section
  const picked = [...bySection.values()];
  const room = Math.max(0, max - out.length);
  const step = picked.length > room ? picked.length / room : 1;
  for (let k = 0; k < Math.min(room, picked.length); k++) {
    const i = picked[Math.floor(k * step)];
    add(i.id, secTitle.get(i.sectionId as string) ?? "Page picture");
  }
  for (const i of book.images) { if (out.length >= max) break; if (!i.slot) add(i.id, i.prompt.slice(0, 60) || "Book picture"); }
  return out.slice(0, max);
}

/** A small JPEG (base64) of a stored picture so Claude can look at it. */
export async function thumbBase64(id: string, maxDim = 640): Promise<string> {
  const img = await blobToImage(await fetchImageBlob(id));
  const k = Math.min(1, maxDim / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8).split(",")[1];
}
