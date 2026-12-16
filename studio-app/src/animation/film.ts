// "Make the film": layers a room picture (the plate) with cut-out characters (sprites) and simple moves. Runs in the browser, no AI, no cost.

export interface FilmLayer {
  id: string;
  name: string;
  /** Where the feet are, as a fraction of the frame (0 to 1). y = 1 is the bottom edge. */
  x: number;
  y: number;
  /** Height of the sprite as a fraction of the frame height. */
  height: number;
  shadow: boolean;
  /** Sway left and right, in degrees (0 = still). */
  sway: number;
  /** Slide to this x over the whole film (null = stay). */
  slideTo: number | null;
  /** Name of the second picture (eyes closed, or another pose), or "". */
  altName: string;
  /** Show the second picture every this many seconds, for blinkLength seconds. 0 = never. */
  blinkEvery: number;
  blinkLength: number;
  /** Mirror the sprite so the character faces the other way. */
  flip?: boolean;
}

export interface FilmSettings {
  seconds: number;
  /** Slow push-in on the whole picture, in percent over the film (0 = none). */
  pushIn: number;
  fps: number;
  /** Zoom into the room picture (1 = whole picture) and where to look (0 to 1, left/top to right/bottom). */
  plateZoom?: number;
  plateX?: number;
  plateY?: number;
  /** Depth: when on, a character's size follows its feet as they move up or down the picture (farther up = smaller). */
  depth?: boolean;
  /** Where the ground meets the far distance in this room (0 = top, 1 = bottom). Characters shrink toward this line. */
  horizon?: number;
}

export const FILM_W = 1080;
export const FILM_H = 1920;
export const FILM_LIMITS = { seconds: 30, layers: 12 };

export const newLayer = (id: string, name: string): FilmLayer => ({
  id, name, x: 0.5, y: 0.85, height: 0.22, shadow: true, sway: 1.5, slideTo: null, altName: "", blinkEvery: 0, blinkLength: 0.15,
});

export const defaultFilm = (): FilmSettings => ({ seconds: 5, pushIn: 0, fps: 24, plateZoom: 1, plateX: 0.5, plateY: 0.5, depth: false, horizon: 0.2 });

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));
const ease = (u: number) => u * u * (3 - 2 * u);

export function cleanFilm(f: FilmSettings): FilmSettings {
  return { seconds: clamp(Math.round(f.seconds), 1, FILM_LIMITS.seconds), pushIn: clamp(f.pushIn, 0, 30), fps: f.fps === 30 ? 30 : 24, plateZoom: clamp(f.plateZoom ?? 1, 1, 3), plateX: clamp(f.plateX ?? 0.5, 0, 1), plateY: clamp(f.plateY ?? 0.5, 0, 1), depth: f.depth === true, horizon: clamp(f.horizon ?? 0.2, 0, 0.6) };
}

/** Where one layer is at time t (seconds): position of the feet, tilt in degrees, and whether the second picture shows. */
export function layerAt(l: FilmLayer, t: number, seconds: number) {
  const u = seconds > 0 ? clamp(t / seconds, 0, 1) : 0;
  const x = l.slideTo == null ? l.x : l.x + (l.slideTo - l.x) * ease(u);
  // One slow sway every 3 seconds, starting centred.
  const rot = l.sway ? Math.sin((2 * Math.PI * t) / 3) * l.sway : 0;
  const useAlt = !!l.altName && l.blinkEvery > 0 && t >= l.blinkEvery && (t % l.blinkEvery) < l.blinkLength;
  return { x, y: l.y, rot, useAlt };
}

/** The camera push-in scale at time t (1 = none). */
export function cameraAt(f: FilmSettings, t: number) {
  const u = f.seconds > 0 ? clamp(t / f.seconds, 0, 1) : 0;
  return 1 + (f.pushIn / 100) * u;
}

export const frameCount = (f: FilmSettings) => Math.max(1, Math.round(f.seconds * f.fps));

export interface FilmImages {
  plate: CanvasImageSource | null;
  /** A see-through picture the same shape as the room, drawn over the characters (a table edge, a plant), so they can stand behind things. */
  foreground?: CanvasImageSource | null;
  sprites: Record<string, CanvasImageSource & { width: number; height: number }>;
  /** The box (in the picture's own pixels) that holds the visible, non-transparent part of each sprite. Used to line up a second picture exactly over the first. */
  boxes?: Record<string, { x: number; y: number; w: number; h: number }>;
}

/** Finds the visible part of a picture (anything not fully transparent). */
export function opaqueBox(data: Uint8ClampedArray, w: number, h: number, minAlpha = 24) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] >= minAlpha) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 < 0 ? { x: 0, y: 0, w, h } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const sizeOf = (im: CanvasImageSource) => {
  const a = im as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number };
  return { w: a.naturalWidth || a.width || 1, h: a.naturalHeight || a.height || 1 };
};

/** Draws one frame. The plate fills the frame (cropped, not stretched); each sprite stands with its feet on its mark, with a soft shadow under it. */
export function drawFrame(ctx: CanvasRenderingContext2D, W: number, H: number, layers: FilmLayer[], film: FilmSettings, imgs: FilmImages, t: number) {
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#1b1b1b";
  ctx.fillRect(0, 0, W, H);
  const cam = cameraAt(film, t);
  ctx.translate(W / 2, H / 2); ctx.scale(cam, cam); ctx.translate(-W / 2, -H / 2);
  // The room and the foreground use the same fit, zoom and look-around, so the foreground stays glued to the room.
  const room = (im: CanvasImageSource) => {
    const { w, h } = sizeOf(im);
    const s = Math.max(W / w, H / h) * (film.plateZoom ?? 1);
    ctx.drawImage(im, (W - w * s) * (film.plateX ?? 0.5), (H - h * s) * (film.plateY ?? 0.5), w * s, h * s);
  };
  if (imgs.plate) room(imgs.plate);
  for (const l of layers) {
    const st = layerAt(l, t, film.seconds);
    const img = (st.useAlt && imgs.sprites[l.altName]) || imgs.sprites[l.name];
    if (!img) continue;
    const baseImg = imgs.sprites[l.name];
    const aligned = img !== baseImg && !!baseImg && !!imgs.boxes?.[l.name] && !!imgs.boxes?.[l.altName];
    // Sizes come from the first picture when the second one is being lined up on it.
    const { w, h } = sizeOf(aligned ? baseImg : img);
    const dh = l.height * H;
    const dw = dh * (w / h);
    const fx = st.x * W, fy = st.y * H;
    if (l.shadow) {
      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(1, 0.24);
      const r = dw * 0.8;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, "rgba(0,0,0,0.85)"); g.addColorStop(0.55, "rgba(0,0,0,0.5)"); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate((st.rot * Math.PI) / 180);
    if (l.flip) ctx.scale(-1, 1);
    const bb = imgs.boxes?.[l.name], ab = imgs.boxes?.[l.altName];
    if (aligned && bb && ab) {
      // Line the second picture up on the first: same visible box, so nothing jumps when they swap.
      ctx.drawImage(img, ab.x, ab.y, ab.w, ab.h, -dw / 2 + (bb.x / w) * dw, -dh + (bb.y / h) * dh, (bb.w / w) * dw, (bb.h / h) * dh);
    } else ctx.drawImage(img, -dw / 2, -dh, dw, dh);
    ctx.restore();
  }
  if (imgs.foreground) room(imgs.foreground);
  ctx.restore();
}

/** Where each scene starts when the scenes are joined with a fade. Scene j+1 starts fading in while scene j is still ending. */
export interface FilmTimeline { starts: number[]; overlaps: number[]; total: number }
export function timeline(counts: number[], fadeSeconds: number, fps: number): FilmTimeline {
  const overlaps: number[] = [];
  for (let j = 0; j + 1 < counts.length; j++) {
    const want = Math.round(Math.max(0, fadeSeconds) * fps);
    overlaps.push(Math.max(0, Math.min(want, Math.floor(Math.min(counts[j], counts[j + 1]) / 2))));
  }
  const starts: number[] = counts.length ? [0] : [];
  for (let j = 1; j < counts.length; j++) starts.push(starts[j - 1] + counts[j - 1] - overlaps[j - 1]);
  const total = counts.length ? starts[counts.length - 1] + counts[counts.length - 1] : 0;
  return { starts, overlaps, total };
}

/** What to draw for joined frame k, in drawing order: the scene, its own frame number, and how opaque it is (1 = fully). At most two scenes overlap. */
export function partsAt(tl: FilmTimeline, counts: number[], k: number): { scene: number; i: number; alpha: number }[] {
  const out: { scene: number; i: number; alpha: number }[] = [];
  for (let j = 0; j < counts.length; j++) {
    const i = k - tl.starts[j];
    if (i < 0 || i >= counts[j]) continue;
    const x = j > 0 ? tl.overlaps[j - 1] : 0;
    out.push({ scene: j, i, alpha: x > 0 && i < x ? (i + 1) / (x + 1) : 1 });
  }
  return out;
}
