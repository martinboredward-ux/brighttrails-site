/** Collection badges for the cover series pill: a rounded pill with a round icon on the left.
 *  Drawn in a 206-unit-tall design space so every collection shares the same proportions. */
type Ctx = CanvasRenderingContext2D;
export interface BadgeStyle { key: string; bg: string; circle: string; text: string; draw: (ctx: Ctx) => void }

const ICON = "#fffdf8";
const stroke = (ctx: Ctx, d: string) => { ctx.strokeStyle = ICON; ctx.lineWidth = 7; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(new Path2D(d)); };
const fill = (ctx: Ctx, d: string, c = ICON) => { ctx.fillStyle = c; ctx.fill(new Path2D(d)); };

export const BADGES: BadgeStyle[] = [
  { key: "TINY TRAILS", bg: "#e8cf8c", circle: "#3f7d5c", text: "#2a241e", draw: (c) => stroke(c, "M103 134V104M88 134H118M103 104C103 90 92 84 80 84C80 98 89 106 103 104ZM103 98C103 84 114 78 126 78C126 92 117 100 103 98Z") },
  { key: "HAPPY TRAILS", bg: "#b4d3d3", circle: "#f2b84f", text: "#1f2d30", draw: (c) => { fill(c, "M103 55L112 94L151 103L112 112L103 151L94 112L55 103L94 94Z"); c.fillStyle = "#f2b84f"; c.beginPath(); c.arc(103, 103, 7, 0, Math.PI * 2); c.fill(); } },
  { key: "RISING TRAILS", bg: "#c97558", circle: "#2a62ab", text: "#ffffff", draw: (c) => { fill(c, "M58 126L103 54L148 126Z"); c.strokeStyle = "#2a62ab"; c.lineWidth = 6; c.lineCap = "round"; c.lineJoin = "round"; c.stroke(new Path2D("M83 99Q92 108 100 99T117 99T126 95")); } },
  { key: "QUIET TRAILS", bg: "#8c88a3", circle: "#3b3d4b", text: "#ffffff", draw: (c) => fill(c, "M112 74A30 30 0 1 0 134 112A24 24 0 0 1 112 74Z", "#f4f1f8") },
  { key: "MELLOW TRAILS", bg: "#e8eae0", circle: "#27432c", text: "#27432c", draw: (c) => stroke(c, "M80 100H126V114A16 16 0 0 1 110 130H96A16 16 0 0 1 80 114ZM126 105H130A8 8 0 0 1 130 121H124M95 90C92 85 98 82 95 77M110 90C107 85 113 82 110 77") },
];

/** The badge style for a series pill text, or undefined for any other text (it keeps the plain yellow pill). */
export const badgeFor = (text: string): BadgeStyle | undefined => {
  const t = text.trim().toUpperCase();
  return BADGES.find((b) => t.startsWith(b.key));
};

/** Draws the badge with its top-left at (x, y) and the given height. Returns its width. Pass measureOnly to just get the width. */
export function drawBadge(ctx: Ctx, text: string, b: BadgeStyle, x: number, y: number, h: number, font: string, measureOnly = false): number {
  const k = h / 206, fs = h * 0.213, ls = fs * 0.14;
  ctx.save();
  ctx.font = `800 ${fs}px ${font}`;
  const lsCtx = ctx as Ctx & { letterSpacing?: string };
  lsCtx.letterSpacing = `${ls}px`;
  const tw = ctx.measureText(text.trim()).width;
  const left = 214 * k, w = left + tw + h * 0.42;
  if (!measureOnly) {
    ctx.fillStyle = b.bg; ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill();
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
    ctx.fillStyle = b.circle; ctx.beginPath(); ctx.arc(103, 103, 71, 0, Math.PI * 2); ctx.fill();
    b.draw(ctx); ctx.restore();
    ctx.fillStyle = b.text; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillText(text.trim(), x + left, y + h / 2 + fs * 0.04);
  }
  lsCtx.letterSpacing = "0px";
  ctx.restore();
  return w;
}
