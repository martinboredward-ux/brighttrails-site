import type { APlusModule } from "./types";

/**
 * Amazon's standard A+ modules, with the picture sizes and text limits Amazon's A+ editor uses.
 * Change a number here and every counter, the hard stop in each box and the readiness check follow it.
 * Amazon's own editor shows a live count and is the last word if a limit ever changes.
 */
export type StdKind = "overlay" | "three" | "sidebar" | "left" | "right" | "text";

export interface PicSlot { label: string; w: number; h: number; optional?: boolean }
export interface StdDef {
  kind: StdKind;
  name: string;
  /** One line telling the author what the module is for. */
  about: string;
  pics: PicSlot[];
  /** Main headline limit (0 = module has none). */
  headline: number;
  headlineLabel: string;
  /** Main body limit (0 = module has none). */
  body: number;
  /** Three-column modules: how many columns, and the limits for each column's header and body. */
  cols?: { count: number; headline: number; body: number };
  /** Sidebar module: heading above the bullets, and the bullets. */
  sidebar?: { headline: number; bullets: number; bullet: number };
  /** Words are drawn over the picture by Amazon, so the picture itself must have no lettering. */
  textOverImage?: boolean;
}

export const STD_DEFS: Record<StdKind, StdDef> = {
  overlay: {
    kind: "overlay", name: "Image & Dark Text Overlay", about: "Wide banner. Amazon lays your headline and text over the picture, so the picture must have no words on it.",
    pics: [{ label: "Background picture", w: 970, h: 300 }], headline: 70, headlineLabel: "Headline", body: 300, textOverImage: true,
  },
  three: {
    kind: "three", name: "Three Images & Text", about: "Three columns, each with a picture, a header and a short paragraph. Good for characters or key features.",
    pics: [{ label: "Column 1 picture", w: 300, h: 300 }, { label: "Column 2 picture", w: 300, h: 300 }, { label: "Column 3 picture", w: 300, h: 300 }],
    headline: 200, headlineLabel: "Top headline (optional)", body: 0, cols: { count: 3, headline: 160, body: 1000 },
  },
  sidebar: {
    kind: "sidebar", name: "Single Image & Sidebar", about: "A tall picture and text, with a sidebar of bullet points. Good for a map, a layout or a list of features.",
    pics: [{ label: "Main picture", w: 300, h: 400 }, { label: "Sidebar picture", w: 350, h: 175, optional: true }],
    headline: 160, headlineLabel: "Headline", body: 500, sidebar: { headline: 160, bullets: 4, bullet: 160 },
  },
  left: {
    kind: "left", name: "Single Left Image", about: "Picture on the left, headline and text on the right.",
    pics: [{ label: "Picture", w: 300, h: 300 }], headline: 160, headlineLabel: "Headline", body: 1000,
  },
  right: {
    kind: "right", name: "Single Right Image", about: "Picture on the right, headline and text on the left.",
    pics: [{ label: "Picture", w: 300, h: 300 }], headline: 160, headlineLabel: "Headline", body: 1000,
  },
  text: {
    kind: "text", name: "Standard Text", about: "Words only. Good for a closing line for readers.",
    pics: [], headline: 160, headlineLabel: "Headline", body: 5000,
  },
};

/** The five-module set used for a new book: banner, three columns, picture and sidebar, left picture, closing text. */
export const STD_SET: StdKind[] = ["overlay", "three", "sidebar", "left", "text"];

export const isStd = (m: { std?: StdKind }): boolean => !!m.std && !!STD_DEFS[m.std];

export function newStd(kind: StdKind): APlusModule {
  const d = STD_DEFS[kind];
  return {
    id: `s${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`,
    std: kind, size: "std", headline: "", body: "",
    ...(d.cols ? { cols: Array.from({ length: d.cols.count }, () => ({ headline: "", body: "" })) } : {}),
    ...(d.sidebar ? { sub: "", bullets: [] } : {}),
    images: d.pics.map(() => undefined),
  };
}

/** Every piece of A+ wording in a module, for banned-word and listing checks. */
export function aplusText(m: APlusModule): string {
  return [m.headline, m.body, m.sub, ...(m.bullets ?? []), ...(m.cols ?? []).flatMap((c) => [c.headline, c.body])].filter(Boolean).join(" ");
}

/** Every stored picture id a module uses. */
export function aplusImageIds(m: APlusModule): string[] {
  return [m.imageId, ...(m.images ?? [])].filter((x): x is string => !!x);
}

/** Put a picture into a module's first picture slot (used by "send cover to A+"). */
export function withFirstPicture(m: APlusModule, id: string): APlusModule {
  if (!isStd(m)) return { ...m, imageId: id };
  if (!STD_DEFS[m.std!].pics.length) return m;
  const images = [...(m.images ?? [])];
  images[0] = id;
  return { ...m, images };
}

/** Plain-text copy of a standard module, ready to paste into Amazon's A+ editor. */
export function stdCopy(m: APlusModule, n: number): string {
  const d = STD_DEFS[m.std!];
  const out = [`MODULE ${n}: ${d.name}`];
  if (m.headline) out.push(`${d.headlineLabel}: ${m.headline}`);
  if (m.body) out.push(`Body: ${m.body}`);
  (m.cols ?? []).forEach((c, i) => { out.push(`Column ${i + 1} header: ${c.headline}`); out.push(`Column ${i + 1} text: ${c.body}`); });
  if (m.sub) out.push(`Sidebar headline: ${m.sub}`);
  (m.bullets ?? []).forEach((b, i) => out.push(`Sidebar bullet ${i + 1}: ${b}`));
  return out.join("\n");
}
