import type { Book } from "../types";
import { meta } from "./studioMeta";

/** Bright Trails collections (the brand map). A book belongs to one collection, or stands alone. */
export interface BrandLine { id: string; name: string; label: string; ages: string; trim: string; formats: string; note: string }
export const BRAND_LINES: BrandLine[] = [
  { id: "tiny", name: "Tiny Trails Collection", label: "TINY TRAILS COLLECTION", ages: "3-5", trim: "8.5 x 11 (glossy cover)", formats: "line tracing, coloring, dot / cut-and-place, story", note: "Maveric owns bedtime stories for this age." },
  { id: "happy", name: "Happy Trails Collection", label: "HAPPY TRAILS COLLECTION", ages: "4-8 (Lanternside and Barnaby run 6-9)", trim: "8.5 x 11 (glossy cover)", formats: "line tracing, story, coloring", note: "Keep cannabis themes out of this line." },
  { id: "rising", name: "Rising Trails Collection", label: "RISING TRAILS COLLECTION", ages: "8-12", trim: "8.5 x 8.5 (matte cover)", formats: "line tracing, story, coloring", note: "Fills the 8-12 gap." },
  { id: "quiet", name: "Quiet Trails Collection", label: "QUIET TRAILS COLLECTION", ages: "13-25", trim: "8.5 x 8.5 (matte cover)", formats: "line tracing, story, coloring", note: "Calm and anxiety-relief books." },
  { id: "mellow", name: "Mellow Trails Collection", label: "MELLOW TRAILS COLLECTION", ages: "Adult", trim: "8.5 x 8.5 (matte); Hearth & Holly stays 8.5 x 11", formats: "line tracing, coloring, story, cut-and-place", note: "Adult cozy line. Keep Hygge, Nooks and Corners out of titles." },
  { id: "alone", name: "Stands alone (own series)", label: "", ages: "any", trim: "any", formats: "any", note: "Maveric, Little Scientist, Philippine Series, Can-Do Kid, seasonal books." },
];
export const lineOf = (b: Book): BrandLine | undefined => BRAND_LINES.find((l) => l.id === (meta(b) as { line?: string }).line);
