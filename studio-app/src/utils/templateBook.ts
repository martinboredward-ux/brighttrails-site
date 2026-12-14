import { customCopyright } from "./copyrightText";
import type { Book, Section } from "../types";
import { trimDims } from "./trims";
import { fetchImageBlob } from "../api";
import { blobToDataUrl, mdToHtml } from "../printableBook";
import { plainPageHtml } from "./pageText";
import { pagePicture } from "./checks";
import { GO_RE, pageNumbers, readerText, feedbackOf, linksOf, isEnding, resolveRef, fieldFactOf } from "./gamebook";
import { MATTER_CSS, matterPages } from "./matter";
import { baseTpl, LETTER_STROKES, LOWER_STROKES, NUM_STROKES, NUMBER_ITEMS, WARMUPS } from "../../../netlify/lib/templates";
import type { Stroke } from "../../../netlify/lib/templates";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const lines = (t?: string) => (t ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
const rule = (n: number) => Array.from({ length: n }, () => `<div class="wl"></div>`).join("");

// ---------- planner pages (full color) ----------
/** The picture for the section being built, so every template page can show it under its title band. */
let PIC = "";
/** Resolves a [GO: …] link (id, page number or title) for the book being built. */
let REF: (ref: string) => string | undefined = (r) => r;
const head = (s: Section, kicker?: string) => `<div class="band">${kicker ? `<span class="kick">${esc(kicker)}</span>` : ""}<h2>${esc(s.title)}</h2></div>${PIC && !kicker ? `<img class="hdrpic" src="${PIC}" alt="">` : ""}`;
const intro = (s: Section) => (s.data?.intro ? `<p class="intro">${esc(s.data.intro)}</p>` : "");
const page = (cls: string, inner: string, extra = "") => `<section class="page ${cls}" ${extra}>${inner}</section>`;

function guided(s: Section): string[] {
  const prompts = lines(s.data?.prompts);
  return [page("pl", `${head(s)}${intro(s)}<ol class="prompts">${prompts.map((p) => `<li><b>${esc(p)}</b>${rule(prompts.length >= 6 ? 2 : 3)}</li>`).join("")}</ol>`)];
}
function checklist(s: Section): string[] {
  const items = lines(s.data?.items), per = 16, out: string[] = [];
  for (let i = 0; i < Math.max(items.length, 1); i += per) {
    const chunk = items.slice(i, i + per);
    out.push(page("pl", `${head(s, i ? "continued" : undefined)}${i ? "" : intro(s)}<ul class="checks">${chunk.map((x) => `<li><span class="box"></span>${esc(x)}</li>`).join("")}</ul>`));
  }
  return out;
}
/** Break text into lines of at most `max` characters, only at spaces. */
function wrapWords(t: string, max: number): string[] {
  const out: string[] = []; let cur = "";
  for (const w of t.split(/\s+/).filter(Boolean)) { if (cur && (cur + " " + w).length > max) { out.push(cur); cur = w; } else cur = cur ? cur + " " + w : w; }
  if (cur) out.push(cur);
  return out;
}
function thermometer(s: Section): string[] {
  const goals = lines(s.data?.goals).slice(0, 7).map((g) => g.split("|").map((x) => x.trim()));
  const n = goals.length || 1, H = 560, top = 30;
  const ticks = goals.map((g, i) => { const y = top + H - ((i + 1) / n) * H; return `<line x1="150" y1="${y}" x2="205" y2="${y}" stroke="#2c3a33" stroke-width="3"/><text x="215" y="${y + 6}" class="tt">${esc(g[0] ?? "")}</text><text class="ts">${wrapWords(g[1] ?? "", 33).slice(0, 3).map((t, k) => `<tspan x="215" y="${y + 26 + k * 22}">${esc(t)}</tspan>`).join("")}</text>`; }).join("");
  const svg = `<svg viewBox="0 0 560 680" width="100%" style="max-height:6.6in"><rect x="100" y="${top}" width="50" height="${H}" rx="25" fill="#fff" stroke="#2c3a33" stroke-width="4"/><circle cx="125" cy="${top + H + 28}" r="46" fill="#f6e3df" stroke="#2c3a33" stroke-width="4"/>${ticks}</svg>`;
  return [page("pl", `${head(s)}${intro(s)}<div class="therm">${svg}</div><p class="hint">Color the thermometer up to each milestone as you reach it.</p>`)];
}
function funnel(s: Section): string[] {
  const st = lines(s.data?.stages).map((x) => x.split("|").map((y) => y.trim()));
  return [page("pl", `${head(s)}${intro(s)}<div class="funnel">${st.map((x, i) => `<div class="fn" style="width:${100 - i * (50 / Math.max(st.length, 1))}%"><b>${esc(x[0] ?? "")}</b><span>${esc(x[1] ?? "")}</span>${rule(2)}</div>`).join("")}</div>`)];
}
function sprint(s: Section): string[] {
  const focus = lines(s.data?.focus);
  const cols = [0, 1, 2].map((m) => `<div class="mcol"><div class="mh">Month ${m + 1}</div><p class="mf">${esc(focus[m] ?? "")}</p><div class="lbl">Top 3 outcomes</div>${rule(3)}<div class="lbl">Weekly milestones</div>${[1, 2, 3, 4].map((w) => `<div class="wk"><span>W${w}</span></div>`).join("")}</div>`).join("");
  return [page("pl", `${head(s)}${intro(s)}<div class="mcols">${cols}</div><div class="lbl big">Day 90 finish line: what will be true?</div>${rule(3)}`)];
}
function weekly(s: Section): string[] {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const rev = lines(s.data?.review);
  return [page("pl", `${head(s)}${intro(s)}<div class="lbl">Week of ________  ·  Top 3 priorities</div>${[1, 2, 3].map((n) => `<div class="pri"><span class="box"></span>${n}.</div>`).join("")}<div class="days">${days.map((d) => `<div class="day"><b>${d}</b></div>`).join("")}</div><div class="lbl">Friday review</div><ul class="rv">${rev.map((r) => `<li>${esc(r)}${rule(1)}</li>`).join("")}</ul>`)];
}
function kpi(s: Section): string[] {
  const m = lines(s.data?.metrics);
  const rows = m.map((x) => `<tr><td>${esc(x)}</td><td></td><td></td><td></td><td></td><td></td></tr>`).join("");
  return [page("pl", `${head(s)}${intro(s)}<table class="kpi"><thead><tr><th>Metric</th><th>Target</th><th>Wk 1</th><th>Wk 2</th><th>Wk 3</th><th>Wk 4</th></tr></thead><tbody>${rows}</tbody></table><div class="lbl">Pivot check: keep, change or stop?</div>${rule(3)}`)];
}
function habit(s: Section): string[] {
  const hs = lines(s.data?.habits).slice(0, 8);
  const days = ["M", "T", "W", "T", "F", "S", "S"];
  // One blank row at the bottom: the reader can cross a habit out and write their own.
  const rows = hs.map((x) => `<tr><td>${esc(x)}</td>${days.map(() => `<td></td>`).join("")}</tr>`).join("") + `<tr class="own"><td></td>${days.map(() => `<td></td>`).join("")}</tr>`;
  const rh = hs.length >= 8 ? "0.31in" : hs.length === 7 ? "0.34in" : "0.36in";
  const wk = (n: number) => `<div class="lbl">Week ${n}  ·  starting ________</div><table class="kpi hab" style="--rh:${rh}"><thead><tr><th>Habit</th>${days.map((d) => `<th>${d}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`;
  const note = `<p class="hint">Not a fit for you? Cross one out and write your own in the blank row.</p>`;
  return [page("pl", `${head(s)}${intro(s)}${note}${wk(1)}${wk(2)}<div class="lbl">What I noticed</div>${rule(2)}`), page("pl", `${head(s, "continued")}${wk(3)}${wk(4)}<div class="lbl">What I will keep, change or drop</div>${rule(3)}`)];
}
function collage(s: Section): string[] {
  const z = lines(s.data?.zones).slice(0, 6);
  return [page("pl", `${head(s)}${intro(s)}<div class="canvas">${z.map((x) => `<div class="zone"><span>${esc(x)}</span></div>`).join("")}</div><p class="hint">Cut out your favorites from the sheets at the back and glue them in the zones.</p>`)];
}
function quotes(s: Section, jr = false): string[] {
  const q = lines(s.data?.lines), out: string[] = [];
  const per = Math.ceil(q.length / Math.max(1, Math.ceil(q.length / 10))) || 10; // even split: 12 quotes = 6 + 6, never 10 + 2
  const glyph = jr ? ["★", "▲", "◆", "●", "■", "✦"] : ["✦", "♡", "✿", "✧", "❀", "☼"];
  for (let k = 0; k < Math.max(q.length, 1); k += per) {
    const chunk = q.slice(k, k + per);
    const boxes = chunk.map((x, n) => {
      const i = k + n, len = x.length, fs = len <= 12 ? 25 : len <= 24 ? 21 : len <= 40 ? 17 : 14.5;
      return `<div class="qb q${i % 6}" style="font-size:${fs}pt;min-height:${[1.1, 1.4, 0.95, 1.25][i % 4]}in"><span class="qg">${glyph[i % 6]}</span><span class="qt">${esc(x)}</span></div>`;
    }).join("");
    out.push(page("pl cut", `${k ? "" : head(s)}<p class="hint">✂ Cut around each box. Printed on one side only.</p><div class="qboxes">${boxes}</div>`), `<section class="page blank"></section>`);
  }
  return out;
}


// ---------- life planner pages (dated month, monthly plan, monthly review, life wheel) ----------
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DEFAULT_PILLARS = ["Money and Work", "Health and Energy", "Relationships", "Growth and Learning", "Home and Space"];
/** Month number 0-11 from data.month, else from a month name in the page title; -1 when unknown. */
function monthIndex(s: Section): number {
  const n = parseInt(s.data?.month ?? "", 10);
  if (n >= 1 && n <= 12) return n - 1;
  return MONTHS_LONG.findIndex((m) => s.title.toLowerCase().includes(m.toLowerCase()));
}
const focusLine = (s: Section) => (s.data?.focus ? `<p class="mfocus"><span class="lbl">Focus</span> &nbsp;${esc(s.data.focus)}</p>` : `<p class="mfocus"><span class="lbl">Focus</span> ______________________________</p>`);
function monthPage(s: Section): string[] {
  const mi = monthIndex(s), yr = parseInt(s.data?.year ?? "", 10) || 2027;
  const first = mi < 0 ? 0 : new Date(Date.UTC(yr, mi, 1)).getUTCDay();
  const count = mi < 0 ? 31 : new Date(Date.UTC(yr, mi + 1, 0)).getUTCDate();
  const weeks = Math.ceil((first + count) / 7);
  const cells = Array.from({ length: weeks * 7 }, (_, k) => { const n = k - first + 1; return n >= 1 && n <= count ? `<div class="mc"><b>${mi < 0 ? "" : n}</b></div>` : `<div class="mc off"></div>`; }).join("");
  const heads = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<div>${d}</div>`).join("");
  const kick = mi < 0 ? undefined : `${yr}`;
  return [page("pl", `${head(s, kick)}${intro(s)}${focusLine(s)}<div class="mgrid h">${heads}</div><div class="mgrid d" style="grid-template-rows:repeat(${weeks},1fr)">${cells}</div><div class="lbl">Top 3 goals this month</div>${[1, 2, 3].map((n) => `<div class="pri"><span class="box"></span>${n}.</div>`).join("")}`)];
}
function monthlyPlan(s: Section): string[] {
  const todo = Array.from({ length: 12 }, () => `<li><span class="box"></span><span class="wl" style="flex:1"></span></li>`).join("");
  return [page("pl", `${head(s)}${intro(s)}${focusLine(s)}<div class="lbl">My top 3 goals</div>${[1, 2, 3].map((n) => `<div class="pri"><span class="box"></span>${n}.</div>`).join("")}<div class="lbl big">To do this month</div><ul class="checks">${todo}</ul><div class="two"><div><div class="lbl">I will say yes to</div>${rule(3)}</div><div><div class="lbl">I will say no to</div>${rule(3)}</div></div><div class="lbl">Notes</div>${rule(2)}`)];
}
function monthlyReview(s: Section): string[] {
  const pillars = lines(s.data?.pillars).length ? lines(s.data?.pillars) : DEFAULT_PILLARS;
  const prompts = lines(s.data?.prompts);
  const rows = pillars.map((p) => `<tr><td>${esc(p)}</td><td class="rts">${[1, 2, 3, 4, 5].map((n) => `<span class="rt">${n}</span>`).join("")}</td></tr>`).join("");
  return [page("pl", `${head(s)}${intro(s)}<ol class="prompts">${prompts.map((p) => `<li><b>${esc(p)}</b>${rule(2)}</li>`).join("")}</ol><div class="lbl big">How did each pillar feel this month? Circle 1 (low) to 5 (full)</div><table class="mdt"><tbody>${rows}</tbody></table><div class="lbl">One thing to carry into next month</div>${rule(2)}`)];
}
function lifeWheel(s: Section): string[] {
  const names = (lines(s.data?.pillars).length ? lines(s.data?.pillars) : DEFAULT_PILLARS).slice(0, 8);
  const n = names.length, cx = 500, cy = 340, R = 300;
  const fills = ["#f6e3df", "#e3ecd9", "#efe6cf", "#dfe8ee", "#ece1ee", "#f1e4d2", "#e0ebe3", "#eadfe6"];
  const pt = (a: number, r: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  /** Long names break onto two lines so the labels stay inside the page. */
  const split = (nm: string) => {
    if (nm.length <= 14 || !nm.includes(" ")) return [nm];
    const words = nm.split(" "); let best = 1, diff = 1e9;
    for (let k = 1; k < words.length; k++) { const d = Math.abs(words.slice(0, k).join(" ").length - words.slice(k).join(" ").length); if (d < diff) { diff = d; best = k; } }
    return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
  };
  let svg = "";
  names.forEach((nm, i) => {
    const a0 = -Math.PI / 2 + (i / n) * 2 * Math.PI, a1 = -Math.PI / 2 + ((i + 1) / n) * 2 * Math.PI, mid = (a0 + a1) / 2;
    const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R);
    svg += `<path d="M${cx} ${cy} L${x0.toFixed(1)} ${y0.toFixed(1)} A${R} ${R} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z" fill="${fills[i % fills.length]}" stroke="#2c3a33" stroke-width="3"/>`;
    const [lx, ly] = pt(mid, R + 18), c = Math.cos(mid), sn = Math.sin(mid);
    const anchor = Math.abs(c) < 0.25 ? "middle" : c > 0 ? "start" : "end";
    const ls = split(nm), y0t = sn > 0.6 ? ly + 14 : sn < -0.6 ? ly - 8 - (ls.length - 1) * 26 : ly - (ls.length - 1) * 13 + 6;
    svg += `<text text-anchor="${anchor}" class="tt">${ls.map((t, k) => `<tspan x="${lx.toFixed(1)}" y="${(y0t + k * 26).toFixed(1)}">${esc(t)}</tspan>`).join("")}</text>`;
  });
  for (let k = 1; k <= 5; k++) svg += `<circle cx="${cx}" cy="${cy}" r="${(R * k) / 5}" fill="none" stroke="#9db4a0" stroke-width="2" stroke-dasharray="6 6"/>` + `<text x="${cx + 5}" y="${(cy - (R * k) / 5 + 16).toFixed(0)}" class="ts">${k * 2}</text>`;
  return [page("pl", `${head(s)}${intro(s)}<div class="wheel"><svg viewBox="0 0 1000 700" width="100%" style="max-height:5.8in">${svg}</svg></div><p class="hint">Shade each slice from the center out: 2 is nearly empty, 10 is full.</p><div class="lbl big">Which slice needs the most care in 2027?</div>${rule(2)}`)];
}

// ---------- preschool letter spreads ----------
const INK = "#2c3a33";
const ARROW = (x: number, y: number, ang: number, k = 1) => `<polygon points="0,${-7 * k} ${14 * k},0 0,${7 * k}" transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${ang.toFixed(0)})" fill="#e2603c"/>`;
type Mapper = (p: [number, number]) => [number, number];
const angleOf = (pts: [number, number][], m: Mapper) => {
  const a = m(pts[Math.max(0, pts.length - 4)]), b = m(pts[pts.length - 1]);
  return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
};
/** One big letter: dotted stroke paths, orange arrows, green numbered start badges (badges that would overlap sit side by side). */
function glyphSvg(strokes: Stroke[], lower: boolean): string {
  const m: Mapper = lower ? ([x, y]) => [x * 4, y * 4] : ([x, y]) => [x * 4, y * 5];
  const guides = lower
    ? `<line x1="14" y1="32" x2="386" y2="32" stroke="#9db4a0" stroke-width="3" stroke-dasharray="10 9"/><line x1="14" y1="200" x2="386" y2="200" stroke="#9db4a0" stroke-width="3" stroke-dasharray="10 9"/><line x1="14" y1="368" x2="386" y2="368" stroke="${INK}" stroke-width="4"/>`
    : `<line x1="14" y1="40" x2="386" y2="40" stroke="#9db4a0" stroke-width="3" stroke-dasharray="10 9"/><line x1="14" y1="460" x2="386" y2="460" stroke="${INK}" stroke-width="4"/>`;
  const badges: [number, number][] = [];
  const marks: string[] = [];
  const body = strokes.map((st, i) => {
    const pts = st.pts.map(m);
    const [sx, sy] = pts[0], [ex, ey] = pts[pts.length - 1];
    let bx = sx; const by = sy;
    while (badges.some(([ox, oy]) => Math.abs(ox - bx) < 42 && Math.abs(oy - by) < 42)) bx += 44;
    badges.push([bx, by]);
    marks.push(`<circle cx="${bx.toFixed(0)}" cy="${by.toFixed(0)}" r="19" fill="#7fb069"/><text x="${bx.toFixed(0)}" y="${(by + 7).toFixed(0)}" text-anchor="middle" font-size="22" font-weight="700" fill="#fff" font-family="Fredoka, sans-serif">${i + 1}</text>`);
    return `<polyline points="${pts.map((q) => q.map((v) => v.toFixed(0)).join(",")).join(" ")}" fill="none" stroke="${INK}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 24" opacity=".9"/>${ARROW(ex, ey, angleOf(st.pts, m))}`;
  }).join("") + marks.join("");
  return `<svg viewBox="0 0 400 500" width="100%"><rect x="6" y="6" width="388" height="488" rx="26" fill="#fff" stroke="${INK}" stroke-width="4"/>${guides}${body}</svg>`;
}
/** Shared mapping for practice rows: both capitals and small letters sit on one baseline (y 161), cap/ascender line at 14. */
const rowMap = (cx0: number): Mapper => ([x, y]) => [cx0 + 16 + (x - 10) * 1.6, 14 + (y - 8) * 1.75];
const poly = (pts: [number, number][], m: Mapper) => pts.map(m).map((q) => `${q[0].toFixed(0)},${q[1].toFixed(0)}`).join(" ");
function practiceRow(items: { strokes: Stroke[] }[], guideMid: boolean): string {
  const W = 800, H = 225, cw = W / items.length;
  const guides = `<line x1="8" y1="14" x2="792" y2="14" stroke="#9db4a0" stroke-width="2.5" stroke-dasharray="9 8"/>${guideMid ? `<line x1="8" y1="76" x2="792" y2="76" stroke="#c9d7cb" stroke-width="2.5" stroke-dasharray="9 8"/>` : ""}<line x1="8" y1="161" x2="792" y2="161" stroke="${INK}" stroke-width="3.5"/><line x1="${cw}" y1="2" x2="${cw}" y2="${H - 2}" stroke="#d6ded8" stroke-width="2"/>`;
  const cells = items.map((it, c) => {
    const m = rowMap(c * cw);
    const lines: string[] = [], marks: string[] = [], used: [number, number][] = [];
    it.strokes.forEach((st, i) => {
      const [sx, sy] = m(st.pts[0]), [ex, ey] = m(st.pts[st.pts.length - 1]);
      if (c === 0) {
        const dir = sx > c * cw + cw * 0.55 ? -30 : 30; let bx = sx; while (used.some(([ox, oy]) => Math.abs(ox - bx) < 28 && Math.abs(oy - sy) < 28)) bx += dir;
        used.push([bx, sy]);
        lines.push(`<polyline points="${poly(st.pts, m)}" fill="none" stroke="#aebdb2" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>${ARROW(ex, ey, angleOf(st.pts, m), 0.9)}`);
        marks.push(`<circle cx="${bx.toFixed(0)}" cy="${sy.toFixed(0)}" r="13" fill="#7fb069"/><text x="${bx.toFixed(0)}" y="${(sy + 5).toFixed(0)}" text-anchor="middle" font-size="15" font-weight="700" fill="#fff" font-family="Fredoka, sans-serif">${i + 1}</text>`);
      } else {
        lines.push(`<polyline points="${poly(st.pts, m)}" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 14"/>`);
        marks.push(`<circle cx="${sx.toFixed(0)}" cy="${sy.toFixed(0)}" r="9" fill="#7fb069"/>`);
      }
    });
    return lines.join("") + marks.join("");
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" width="100%">${guides}${cells}</svg>`;
}
/** Two empty boxes with only a green starting dot, for the child's own letter. */
function targetSvg(up: Stroke[], lo: Stroke[], labels: [string, string] = ["My capital", "My small letter"]): string {
  const box = (x: number, label: string, st: Stroke[], lower: boolean) => {
    const m: Mapper = ([px, py]) => [x + 70 + (px - 10) * 2.0, 62 + (py - 8) * 1.75];
    const [sx, sy] = m(st[0].pts[0]);
    return `<rect x="${x}" y="6" width="384" height="268" rx="26" fill="#fff" stroke="${INK}" stroke-width="4"/><text x="${x + 22}" y="36" font-size="21" font-weight="700" fill="${INK}" font-family="Fredoka, sans-serif">${label}</text><line x1="${x + 20}" y1="${62 + (92 - 8) * 1.75}" x2="${x + 364}" y2="${62 + (92 - 8) * 1.75}" stroke="#9db4a0" stroke-width="3" stroke-dasharray="10 9"/><circle cx="${sx.toFixed(0)}" cy="${sy.toFixed(0)}" r="11" fill="#7fb069"/>${lower ? "" : ""}`;
  };
  return `<svg viewBox="0 0 800 280" width="100%">${box(6, labels[0], up, false)}${box(410, labels[1], lo, true)}</svg>`;
}
const CUE_CHIP = (st: Stroke[]) => st.map((x, i) => `<span class="chip"><b>${i + 1}</b> ${x.cue}</span>`).join("");
function letter(s: Section, mascot?: string): string[] {
  const ch = (s.data?.letter ?? s.title.replace(/^Letter\s+/i, "")[0] ?? "A").toUpperCase();
  const lc = ch.toLowerCase();
  const up = LETTER_STROKES[ch] ?? [], lo = LOWER_STROKES[lc] ?? [];
  const A = page("tr", `<div class="trhead"><span class="bigl">${ch}${lc}</span><span class="trcue">${esc(s.data?.cue ?? "")}</span></div><div class="trglyphs"><div class="trg">${glyphSvg(up, false)}<p class="gl">Capital ${ch}</p></div><div class="trg">${glyphSvg(lo, true)}<p class="gl">Small ${lc}</p></div></div><div class="trlow"><div class="trmas">${mascot ? `<img src="${mascot}" alt="Mascot">` : `<div class="none">Mascot pose picture</div>`}</div><div class="legend"><p><b>Capital ${ch}</b></p><div>${CUE_CHIP(up)}</div><p><b>Small ${lc}</b></p><div>${CUE_CHIP(lo)}</div></div></div><div class="parent"><b>Parent prompt:</b> ${esc(s.data?.parent ?? "")}</div>`);
  const U = { strokes: up }, Lw = { strokes: lo };
  const rows = [practiceRow([U, U, U, U, U], false), practiceRow([Lw, Lw, Lw, Lw, Lw], true), practiceRow([U, Lw, U, Lw, U], true)];
  const B = page("tr", `<div class="trhead"><span class="bigl">${ch}${lc}</span><span class="trcue">Start at the green dot. Trace the dots, then try on your own.</span></div>${rows.map((x) => `<div class="tline">${x}</div>`).join("")}<div class="target">${targetSvg(up, lo)}</div>`);
  return [A, B];
}

// ---------- numbers, warm-ups, name page, certificate ----------
const MASCOT = (pic?: string, h = "2.35in") => `<div class="trmas">${pic ? `<img src="${pic}" alt="Mascot" style="max-height:${h}">` : `<div class="none">Mascot picture</div>`}</div>`;
/** Empty circles to count and color: one per number. */
function countSvg(n: number): string {
  const cols = n === 1 ? 1 : 2, rows = Math.ceil(n / cols), gx = 400 / (cols + 1), gy = 460 / (rows + 1);
  const dots = Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / cols), c = i % cols, inRow = r === rows - 1 && n % cols ? n % cols : cols;
    const x = inRow === 1 ? 200 : (400 / (inRow + 1)) * (c + 1);
    return `<circle cx="${x.toFixed(0)}" cy="${(gy * (r + 1) + 20).toFixed(0)}" r="${Math.min(44, gy / 2 - 10).toFixed(0)}" fill="#fff" stroke="${INK}" stroke-width="5" stroke-dasharray="3 12" stroke-linecap="round"/>`;
  }).join("");
  void gx;
  return `<svg viewBox="0 0 400 500" width="100%"><rect x="6" y="6" width="388" height="488" rx="26" fill="#fff" stroke="${INK}" stroke-width="4"/>${dots}</svg>`;
}
function numberSpread(s: Section, mascot?: string): string[] {
  const n = Math.min(10, Math.max(1, parseInt(s.data?.n ?? s.title.replace(/\D/g, ""), 10) || 1));
  const key = String(n), st = NUM_STROKES[key] ?? [];
  const item = NUMBER_ITEMS[n - 1];
  const A = page("tr", `<div class="trhead"><span class="bigl">${n}</span><span class="trcue">${esc(s.data?.cue ?? "")}</span></div><div class="trglyphs"><div class="trg">${glyphSvg(st, false)}<p class="gl">Number ${n}</p></div><div class="trg">${countSvg(n)}<p class="gl">Count ${item.word}: touch each circle</p></div></div><div class="trlow">${MASCOT(mascot)}<div class="legend"><p><b>Number ${n}</b></p><div>${CUE_CHIP(st)}</div></div></div><div class="parent"><b>Parent prompt:</b> ${esc(s.data?.parent ?? "")}</div>`);
  const N = { strokes: st };
  const B = page("tr", `<div class="trhead"><span class="bigl">${n}</span><span class="trcue">Start at the green dot. Trace the dots, then try on your own.</span></div>${[0, 1, 2].map(() => `<div class="tline">${practiceRow([N, N, N, N, N], false)}</div>`).join("")}<div class="target">${targetSvg(st, st, ["My number", "My number"])}</div>`);
  return [A, B];
}
const ID: Mapper = (p) => p;
/** One warm-up page: rows of dotted guide paths that practice a single stroke before any letters. */
function warmupSvg(move: string): string {
  const parts: string[] = [];
  const dotted = (pts: [number, number][], arrow = true) => {
    const [sx, sy] = pts[0], [ex, ey] = pts[pts.length - 1];
    parts.push(`<polyline points="${pts.map((q) => `${q[0].toFixed(0)},${q[1].toFixed(0)}`).join(" ")}" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 15"/>`);
    if (arrow) parts.push(ARROW(ex, ey, angleOf(pts, ID), 1));
    parts.push(`<circle cx="${sx.toFixed(0)}" cy="${sy.toFixed(0)}" r="11" fill="#7fb069"/>`);
  };
  const ell = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): [number, number][] => Array.from({ length: 31 }, (_, i) => { const a = ((a0 + (a1 - a0) * (i / 30)) * Math.PI) / 180; return [cx + rx * Math.cos(a), cy - ry * Math.sin(a)] as [number, number]; });
  if (move === "pull") for (let r = 0; r < 3; r++) for (let c = 0; c < 7; c++) dotted([[70 + c * 110, 30 + r * 185], [70 + c * 110, 150 + r * 185]]);
  else if (move === "slide") for (let r = 0; r < 7; r++) dotted([[50, 40 + r * 80], [750, 40 + r * 80]]);
  else if (move === "hop") for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) dotted(ell(95 + c * 150, 135 + r * 165, 55, 62, 180, 0));
  else for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) dotted(ell(95 + c * 150, 90 + r * 185, 55, 55, 90, 430));
  return `<svg viewBox="0 0 800 560" width="100%"><rect x="6" y="6" width="788" height="548" rx="26" fill="#fff" stroke="${INK}" stroke-width="4"/>${parts.join("")}</svg>`;
}
function warmup(s: Section, mascot?: string): string[] {
  const k = s.data?.move && WARMUPS[s.data.move] ? s.data.move : (Object.keys(WARMUPS).find((x) => s.title.toLowerCase().includes(WARMUPS[x].verb.toLowerCase())) ?? "pull");
  const w = WARMUPS[k];
  return [page("tr", `<div class="trhead"><span class="bigl" style="font-size:36pt">${w.verb}</span><span class="trcue">${esc(s.data?.cue ?? "")}</span></div><div class="trlow" style="flex:0 0 2.2in">${MASCOT(mascot, "1.95in")}<div class="legend"><p><b>Follow the green dot, then the arrow.</b></p><div><span class="chip"><b>1</b> ${w.verb}</span></div></div></div><div class="tline">${warmupSvg(k)}</div><div class="parent"><b>Parent prompt:</b> ${esc(s.data?.parent ?? "")}</div>`)];
}
function namePage(s: Section, mascot?: string): string[] {
  const row = (y: number) => `<line x1="14" y1="${y}" x2="786" y2="${y}" stroke="#9db4a0" stroke-width="3" stroke-dasharray="10 9"/><line x1="14" y1="${y + 60}" x2="786" y2="${y + 60}" stroke="#c9d7cb" stroke-width="3" stroke-dasharray="10 9"/><line x1="14" y1="${y + 120}" x2="786" y2="${y + 120}" stroke="${INK}" stroke-width="4"/>`;
  const rows = `<svg viewBox="0 0 800 560" width="100%"><rect x="6" y="6" width="788" height="548" rx="26" fill="#fff" stroke="${INK}" stroke-width="4"/>${row(30)}${row(210)}${row(390)}</svg>`;
  return [page("tr", `<div class="trhead"><span class="bigl" style="font-size:40pt">My Name</span><span class="trcue">${esc(s.data?.cue ?? "")}</span></div><div class="trlow" style="flex:0 0 2.4in">${MASCOT(mascot, "2.1in")}<div class="trmas" style="align-items:flex-start;justify-content:flex-start;font:600 14pt Fredoka,sans-serif;padding:0.15in">Draw yourself here!</div></div><p class="gl" style="text-align:left;margin:0">Write your name on the lines. Start each letter at the top.</p><div class="tline">${rows}</div><div class="parent"><b>Parent prompt:</b> ${esc(s.data?.parent ?? "")}</div>`)];
}
function certificate(s: Section, mascot?: string): string[] {
  return [page("tr", `<div style="flex:1;border:6px double #2c3a33;border-radius:0.3in;padding:0.45in 0.4in;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;font-family:Fredoka,sans-serif"><div style="font-size:42pt;font-weight:600">Great Job!</div><div style="font-size:15pt">This certificate is awarded to</div><div style="width:5in;border-bottom:3px solid #2c3a33;height:0.5in"></div>${mascot ? `<img src="${mascot}" alt="Mascot" style="max-height:3.4in;max-width:5.2in;object-fit:contain">` : `<div class="none" style="color:#888">Mascot picture</div>`}<div style="font-size:15pt;max-width:5.5in">${esc(s.data?.cue ?? "You finished the whole book!")}</div><div style="display:flex;gap:1in;font-size:12pt"><span>Date: ______________</span><span>Signed: ______________</span></div></div>`)];
}

// ---------- gamebook ----------
/** Progress map for the top of every gamebook page: the main trail with numbered stops, the reader's current stop highlighted, detours as small side loops. Drawn in code, so it stays right when pages move. */
function gbMap(book: Book, s: Book["sections"][number]): string {
  const secs = book.sections.filter((x) => x.kind !== "cutout" && x.kind !== "picture");
  const main = secs.filter((x) => x.kind !== "detour");
  if (main.length < 2) return "";
  const n = main.length, W = 700, H = 118, x0 = 34, x1 = W - 34, step = (x1 - x0) / (n - 1);
  const pos = (i: number) => ({ x: x0 + step * i, y: 40 + (i % 2 ? 7 : -7) });
  const idx = new Map(main.map((m, i) => [m.id, i]));
  const anchorOf = (d: Book["sections"][number]) => {
    const from = main.findIndex((m) => linksOf(m, book).includes(d.id));
    if (from >= 0) return from;
    let a = 0;
    for (const x of secs) { if (x.id === d.id) break; if (x.kind !== "detour") a = idx.get(x.id) ?? a; }
    return a;
  };
  const onDetour = s.kind === "detour";
  const cur = onDetour ? anchorOf(s) : (idx.get(s.id) ?? 0);
  const r = n > 14 ? 9 : 11;
  let o = "";
  for (let i = 0; i < n - 1; i++) {
    const a = pos(i), b = pos(i + 1), done = i < cur;
    o += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${done ? "#2c3a33" : "#aeb8b0"}" stroke-width="${done ? 4 : 3}" ${done ? "" : 'stroke-dasharray="2 7" stroke-linecap="round"'}/>`;
  }
  const seen = new Map<number, number>();
  for (const d of secs.filter((x) => x.kind === "detour")) {
    const a = anchorOf(d), k = seen.get(a) ?? 0; seen.set(a, k + 1);
    const p = pos(a), cx = p.x + k * 30, cy = p.y + 44, here = d.id === s.id;
    o += `<path d="M ${p.x} ${p.y + r} Q ${p.x} ${cy - 6} ${cx} ${cy - 9}" fill="none" stroke="${here ? "#2c3a33" : "#aeb8b0"}" stroke-width="${here ? 3.5 : 2.5}" ${here ? "" : 'stroke-dasharray="2 5" stroke-linecap="round"'}/>`;
    o += `<circle cx="${cx}" cy="${cy}" r="${here ? 12 : 8}" fill="${here ? "#f2c200" : "#fff"}" stroke="${here ? "#222" : "#aeb8b0"}" stroke-width="${here ? 3 : 2}" ${here ? "" : 'stroke-dasharray="3 3"'}/>`;
    if (here) o += `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="14" font-weight="800" fill="#222" font-family="Arial,sans-serif">!</text>`;
  }
  main.forEach((m, i) => {
    const p = pos(i), end = isEnding(m), isCur = i === cur, done = i < cur;
    const fill = isCur ? "#b4411f" : end ? "#e0a800" : done ? "#2f7d4f" : "#fff";
    const stroke = isCur ? (onDetour ? "#f2c200" : "#b4411f") : end ? "#8a6500" : done ? "#2f7d4f" : "#9aa59d";
    const rr = isCur ? r + 4 : r;
    o += `<circle cx="${p.x}" cy="${p.y}" r="${rr}" fill="${fill}" stroke="${stroke}" stroke-width="${isCur && onDetour ? 4 : 2.5}"/>`;
    o += `<text x="${p.x}" y="${p.y + 4.5}" text-anchor="middle" font-size="${r > 10 ? 13 : 11}" font-weight="800" fill="${isCur || done || end ? "#fff" : "#6b766e"}" font-family="Arial,sans-serif">${end && !isCur ? "★" : i + 1}</text>`;
  });
  return `<svg class="gbmap" viewBox="0 0 ${W} ${H}" role="img" aria-label="Progress map: stop ${cur + 1} of ${n}">${o}</svg>`;
}

/** Page body: an optional feedback box (what happened after the choice that led here), the story and question, then the boxed choices. */
function gbBody(text: string, nums: Map<string, number>, fb?: { ok: boolean; text: string }): string {
  const [story, ...rest] = text.split("@@CHOICES@@");
  const choices = rest.join("\n").trim();
  const fbHtml = fb ? `<div class="fb ${fb.ok ? "ok" : "bad"}">${miniMd(fb.text, nums)}</div>` : "";
  return `${fbHtml}<div class="txt">${miniMd(story.trim(), nums)}</div>${choices ? `<div class="choices"><div class="chead">What will you do?</div>${miniMd(choices, nums)}</div>` : ""}`;
}

/** Optional gamebook back pages: facts recap and mission-badge tally. Both are off unless switched on in Gamebook tools. */
function gamebookBackPages(book: Book, nums: Map<string, number>): string[] {
  const out: string[] = [];
  if (book.studio?.factKey) {
    const items = book.sections.map((s) => ({ s, f: fieldFactOf(s.draft) })).filter((x) => x.f);
    for (let i = 0; i < items.length; i += 7) {
      out.push(page("gb", `<div class="band"><span class="kick">Check your facts</span><h2>Facts to Remember${i ? " (continued)" : ""}</h2></div>${i ? "" : `<p class="intro">Every page of the adventure taught you something. Here is the whole field notebook in one place.</p>`}<ul class="fk">${items.slice(i, i + 7).map(({ s, f }) => `<li><b>Page ${nums.get(s.id) ?? ""}: ${esc(s.title)}</b><br>${esc(f)}</li>`).join("")}</ul>`));
    }
  }
  if (book.studio?.badgePage) {
    const wins = book.sections.filter((s) => s.kind !== "detour" && /victory/i.test(s.title));
    if (wins.length) out.push(page("gb", `<div class="band"><span class="kick">Mission tally</span><h2>My Mission Badges</h2></div><p class="intro">Finished a mission? Color in its badge and write the date.</p><div class="badges">${wins.map((s, i) => `<div class="badge"><div class="ring">${i + 1}</div><b>${esc(s.title.replace(/\bvictory\b/i, "").trim() || `Mission ${i + 1}`)}</b><span class="wl"></span></div>`).join("")}</div>`));
  }
  return out;
}

const miniMd = (t: string, nums: Map<string, number>) => mdToHtml(t.replace(GO_RE, (_m, ref: string) => { const id = REF(ref); return id && nums.has(id) ? `**Turn to page ${nums.get(id)}**` : `**(missing page ${ref})**`; }).replace(/\[END\]/gi, "**THE END**"));

const CSS = (w: number, h: number) => `
@page { size: ${w}in ${h}in; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #e9e9e9; }
body { font-family: 'Nunito','Segoe UI',Arial,sans-serif; color: #2c3a33; font-variant-ligatures: none; }
.tip { max-width: ${w}in; margin: 12px auto; padding: 10px 14px; background: #fff8dc; border: 1px solid #c9a400; border-radius: 8px; font: 14px/1.4 Arial, sans-serif; }
.page { width: ${w}in; height: ${h}in; padding: 0.75in; margin: 0 auto 12px; background: #fbf6ee; position: relative; overflow: hidden; page-break-after: always; break-after: page; display: flex; flex-direction: column; gap: 0.16in; }
.page.blank { background: #fff; }
h1,h2,h3,.kick,.lbl,.mh,.bigl,.trcue { font-family: 'Fredoka','Nunito',sans-serif; }
.band { background: #b9c9b5; border-radius: 0.2in; padding: 0.14in 0.25in; display: flex; flex-direction: column; }
.band h2 { margin: 0; font-size: 24pt; color: #22352b; }
.kick { font-size: 10pt; letter-spacing: 2px; text-transform: uppercase; color: #8a6d1f; }
.intro { font-size: 13pt; line-height: 1.45; margin: 0; font-style: italic; }
.wl { border-bottom: 1.5px solid #9db4a0; height: 0.3in; }
.prompts { margin: 0; padding-left: 0.3in; display: flex; flex-direction: column; gap: 0.1in; font-size: 12.5pt; }
.checks { list-style: none; margin: 0; padding: 0; columns: 2; column-gap: 0.4in; font-size: 12pt; }
.checks li { display: flex; gap: 0.12in; align-items: flex-start; margin-bottom: 0.14in; break-inside: avoid; }
.box { flex: 0 0 auto; width: 0.2in; height: 0.2in; border: 2px solid #c9a24b; border-radius: 4px; background: #fff; display: inline-block; }
.therm { flex: 1; display: flex; justify-content: center; }
.tt { font: 600 24px Fredoka, sans-serif; fill: #22352b; } .ts { font: 18px Nunito, sans-serif; fill: #55645b; }
.hint { font-size: 10.5pt; text-align: center; color: #6a7a70; margin: 0; }
.funnel { display: flex; flex-direction: column; align-items: center; gap: 0.12in; flex: 1; }
.fn { background: #f6e3df; border: 2px solid #c9a24b; border-radius: 0.15in; padding: 0.12in 0.2in; display: flex; flex-direction: column; font-size: 12pt; }
.fn b { font-family: Fredoka, sans-serif; font-size: 15pt; }
.mcols { display: grid; grid-template-columns: repeat(3,1fr); gap: 0.15in; flex: 1; }
.mcol { background: #fff; border: 2px solid #b9c9b5; border-radius: 0.15in; padding: 0.12in; display: flex; flex-direction: column; gap: 0.06in; }
.mh { background: #f6e3df; border-radius: 0.1in; text-align: center; padding: 0.04in; font-size: 13pt; }
.mf { font-size: 10.5pt; margin: 0; font-style: italic; min-height: 0.5in; }
.lbl { font-size: 11pt; letter-spacing: 1px; text-transform: uppercase; color: #8a6d1f; } .lbl.big { margin-top: 0.1in; }
.wk { border: 1.5px solid #c9a24b; border-radius: 0.08in; height: 0.55in; padding: 0.03in 0.06in; font-size: 9pt; color: #8a6d1f; }
.pri { display: flex; align-items: center; gap: 0.12in; border-bottom: 1.5px solid #9db4a0; height: 0.38in; font-size: 12pt; }
.days { display: grid; grid-template-columns: repeat(7,1fr); gap: 0.06in; flex: 1; }
.day { background: #fff; border: 1.5px solid #b9c9b5; border-radius: 0.08in; padding: 0.05in; font-size: 10pt; text-align: center; }
.rv { list-style: none; margin: 0; padding: 0; font-size: 11.5pt; }
.kpi { width: 100%; border-collapse: collapse; font-size: 11.5pt; flex: 1; }
.kpi th { background: #b9c9b5; padding: 0.07in; border: 1.5px solid #fff; font-family: Fredoka, sans-serif; }
.mdt { width: 100%; border-collapse: collapse; font-size: 11pt; margin: 0.06in 0 0.1in; } .mdt th { background: #b9c9b5; padding: 0.06in; border: 1.5px solid #fff; text-align: left; font-family: Fredoka, sans-serif; } .mdt td { border: 1.5px solid #b9c9b5; background: #fff; height: 0.42in; padding: 0 0.08in; vertical-align: middle; } .mdt td.k { font-weight: 700; width: 28%; }
.pl .txt { font-size: 12pt; line-height: 1.4; } .pl .txt p { margin: 0 0 0.08in; } .pl .txt ul, .pl .txt ol { margin: 0 0 0.08in; padding-left: 0.3in; }
.kpi.hab { flex: none; margin-bottom: 0.08in; } .kpi.hab td { height: var(--rh, 0.36in); } .kpi.hab td:first-child, .kpi.hab th:first-child { width: 3.1in; text-align: left; white-space: nowrap; }
.kpi td { border: 1.5px solid #b9c9b5; background: #fff; height: 0.52in; padding: 0 0.08in; }
.page.fullpic { padding: 0; } .fullpic img { width: 100%; height: 100%; object-fit: contain; display: block; }
.hdrpic { max-width: 100%; max-height: 3.2in; width: auto; height: auto; object-fit: contain; align-self: center; border-radius: 0.2in; flex: 0 0 auto; }
.canvas { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 0.14in; border: 3px dashed #c9a24b; border-radius: 0.2in; padding: 0.14in; background: #fff; }
.zone { border: 2px dotted #b9c9b5; border-radius: 0.14in; padding: 0.08in; } .zone span { font: 600 12pt Fredoka, sans-serif; color: #8a6d1f; }
.mfocus { font-size: 12.5pt; margin: 0; } .mgrid { display: grid; grid-template-columns: repeat(7,1fr); gap: 0.04in; } .mgrid.h div { background: #b9c9b5; text-align: center; font: 600 10.5pt Fredoka, sans-serif; padding: 0.04in; border-radius: 0.06in; } .mgrid.d { flex: 1; } .mc { background: #fff; border: 1.5px solid #b9c9b5; border-radius: 0.06in; padding: 0.04in 0.06in; font: 700 11pt Nunito, sans-serif; color: #55645b; } .mc.off { background: transparent; border-color: transparent; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 0.25in; } .wheel { flex: 1; display: flex; justify-content: center; align-items: center; }
.rts { white-space: nowrap; } .rt { display: inline-flex; align-items: center; justify-content: center; width: 0.3in; height: 0.3in; border: 1.5px solid #c9a24b; border-radius: 50%; line-height: 1; margin: 0 0.06in; vertical-align: middle; font: 600 10.5pt Fredoka, sans-serif; color: #8a6d1f; background: #fff; }
.qboxes { column-count: 2; column-gap: 0.28in; flex: 1; }
.qb { break-inside: avoid; margin: 0 0 0.26in; border-radius: 0.2in; padding: 0.16in 0.2in; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; line-height: 1.15; position: relative; box-shadow: inset 0 0 0 3px rgba(255,255,255,.6); outline: 1.2px dashed #b9a98a; outline-offset: 5px; }
.qg { font-size: 12pt; opacity: .7; margin-bottom: 0.04in; }
.q0 { background: #f4b6a6; color: #5b2a1f; font-family: 'Playfair Display', Georgia, serif; font-weight: 700; text-transform: uppercase; letter-spacing: 1.5px; }
.q1 { background: #bfe3dc; color: #1f4a45; font-family: Fredoka, sans-serif; font-weight: 600; }
.q2 { background: #22463f; color: #f6e9c8; font-family: Caveat, 'Segoe Script', cursive; font-weight: 700; }
.q3 { background: #f8dfdb; color: #7a3b2e; font-family: 'Playfair Display', Georgia, serif; font-style: italic; font-weight: 600; }
.q4 { background: #ecd9a8; color: #4a3a12; font-family: Fredoka, sans-serif; font-weight: 600; text-transform: uppercase; letter-spacing: 1px; }
.q5 { background: #7fb7c9; color: #fff; font-family: Caveat, 'Segoe Script', cursive; font-weight: 700; }
.strips { display: flex; flex-direction: column; gap: 0.18in; flex: 1; justify-content: space-around; }
.strip { border: 2.5px dashed #c9a24b; border-radius: 0.12in; background: #fff; text-align: center; font: 600 18pt Fredoka, sans-serif; padding: 0.2in 0.1in; color: #22352b; }
.cutpic { align-items: center; justify-content: center; padding: 0.4in; } .cutpic img { max-width: 100%; max-height: 100%; object-fit: contain; }
.title-page { align-items: center; justify-content: center; text-align: center; gap: 0.25in; background: #f6e3df; }
.title-page h1 { font-size: 40pt; margin: 0; line-height: 1.05; color: #22352b; } .title-page .sub { font-size: 16pt; margin: 0; } .title-page .by { font-size: 13pt; letter-spacing: 2px; }
.cpy { margin: auto 0 0.5in; font-size: 11pt; line-height: 1.5; text-align: center; } .cpy p { margin: 0 0 0.12in; }
.pgno { position: absolute; bottom: 0.3in; left: 0; right: 0; text-align: center; font: 600 12pt Fredoka, sans-serif; color: #8a6d1f; }
${MATTER_CSS}
/* preschool tracing: high contrast, 0.75in margins, bold 3-4pt lines */
.page.tr { background: #fff; gap: 0.14in; }
.trhead { display: flex; align-items: center; gap: 0.25in; } .bigl { font-size: 54pt; line-height: 1; color: #2c3a33; } .trcue { font-size: 15pt; flex: 1; line-height: 1.3; }
.trglyphs { display: grid; grid-template-columns: 1fr 1fr; gap: 0.2in; } .trg { text-align: center; } .trg svg { display: block; } .gl { margin: 0.04in 0 0; font: 600 12pt Fredoka, sans-serif; }
.trlow { display: grid; grid-template-columns: 1fr 1.25fr; gap: 0.2in; align-items: stretch; flex: 1; min-height: 0; }
.trmas { display: flex; align-items: center; justify-content: center; border: 3px solid #2c3a33; border-radius: 0.2in; padding: 0.08in; overflow: hidden; } .trmas img { max-width: 100%; max-height: 2.35in; object-fit: contain; } .trmas .none { color: #888; font-size: 12pt; text-align: center; }
.legend { display: flex; flex-direction: column; justify-content: center; gap: 0.04in; } .legend p { margin: 0.05in 0 0; font: 600 13pt Fredoka, sans-serif; } .chip { display: inline-block; border: 2px solid #7fb069; border-radius: 0.3in; padding: 0.02in 0.12in; margin: 0.03in 0.06in 0.03in 0; font: 600 11.5pt Fredoka, sans-serif; } .chip b { background: #7fb069; color: #fff; border-radius: 50%; display: inline-block; width: 0.22in; height: 0.22in; text-align: center; line-height: 0.22in; margin-right: 0.04in; }
.parent { border: 3px solid #2c3a33; border-radius: 0.15in; padding: 0.12in 0.2in; font-size: 13pt; }
.tline { border-bottom: 0; } .target { flex: 0 0 auto; }
/* gamebook */
.gb h2 { font-size: 22pt; margin: 0; } .gb .txt { font-size: 13pt; line-height: 1.45; } .gb .txt p { margin: 0 0 0.1in; } .gb .txt strong { color: #b4411f; }
.gb img.gpic { width: 4.5in; height: 3in; max-height: none; max-width: 100%; object-fit: cover; object-position: center 22%; border-radius: 0; }
.gb.detour { border: 0.28in solid transparent; border-image: repeating-linear-gradient(45deg, #f2c200 0 0.22in, #222 0.22in 0.44in) 40; padding: 0.55in; }
.gb .tag { display: inline-block; align-self: flex-start; background: #f2c200; color: #222; font: 700 11pt Fredoka, sans-serif; padding: 0.04in 0.14in; border-radius: 999px; letter-spacing: 1px; }
.gb .fb { border-left: 0.07in solid #2f7d4f; background: #eef6ee; padding: 0.1in 0.16in; border-radius: 0.08in; font-size: 12.5pt; line-height: 1.4; font-style: italic; } .gb .fb.bad { border-left-color: #b4411f; background: #fbeee9; } .gb .fb p { margin: 0; } .gb .choices { margin-top: auto; border: 2.5pt solid #2c3a33; border-radius: 0.14in; padding: 0.14in 0.2in; background: #fff; } .gb .chead { font: 700 12pt Fredoka, sans-serif; letter-spacing: 1px; text-transform: uppercase; color: #b4411f; margin-bottom: 0.06in; } .gb .choices p { margin: 0 0 0.07in; } .gb .choices ul { margin: 0; padding-left: 0.25in; } .gb .gbmap { width: 100%; height: auto; max-height: 1.15in; align-self: center; } .gb img { max-width: 100%; max-height: 3in; object-fit: contain; align-self: center; }
.gb .fk { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.12in; font-size: 11.5pt; line-height: 1.38; } .gb .fk li { border-bottom: 1px dashed #b9c9b5; padding-bottom: 0.08in; } .gb .badges { display: grid; grid-template-columns: repeat(2, 1fr); gap: 0.25in; } .gb .badge { display: flex; flex-direction: column; align-items: center; gap: 0.08in; text-align: center; font-size: 12pt; } .gb .badge .ring { width: 1.4in; height: 1.4in; border: 3pt dashed #c9a24b; border-radius: 50%; display: flex; align-items: center; justify-content: center; font: 600 28pt Fredoka, sans-serif; color: #c9a24b; } .gb .badge .wl { width: 80%; }
@media print { html, body { background: #fff; } .page { margin: 0; } .tip { display: none; } }
`;

/** onlySectionId: build just that one page (page numbers and links still come from the whole book), for the "Preview this page" button. */
export interface TemplateBookOptions { copyrightPage?: boolean; evenPages?: boolean; onlySectionId?: string; /** Count the pages only: no pictures are fetched. */ countOnly?: boolean }

/** Printable HTML for planner, preschool tracing and gamebook books (full color, built from the section templates). */
export async function buildTemplateBook(book: Book, opts: TemplateBookOptions = {}): Promise<string> {
  const imgData = async (id: string) => (opts.countOnly ? "data:," : blobToDataUrl(await fetchImageBlob(id)));
  const { w, h } = trimDims(book.trim);
  const imgs = new Map<string, string>();
  for (const s of book.sections) { if (opts.onlySectionId && s.id !== opts.onlySectionId) continue; const p = pagePicture(book, s); if (p) { try { imgs.set(s.id, await imgData(p.id)); } catch { /* skip */ } } }
  const mat = matterPages(book);
  const who = ((book.cover as { author?: string } | undefined)?.author ?? "").trim() || "Bright Trails Publishing";
  const front: string[] = [
    page("title-page", `<h1>${esc(book.title)}</h1>${book.subtitle ? `<p class="sub">${esc(book.subtitle)}</p>` : ""}<p class="by">${esc(who)}</p>`),
  ];
  if (opts.copyrightPage !== false) {
    const ai = book.aiDisclosure === "generated" ? "Illustrations and text were created with AI tools and reviewed by the publisher." : book.aiDisclosure === "assisted" ? "Created with the assistance of AI tools, then reviewed and edited by the author." : "";
    const mine = customCopyright(book, who);
    front.push(page("", mine ? `<div class="cpy">${mine.map((l) => `<p>${esc(l)}</p>`).join("")}</div>` : `<div class="cpy"><p><b>${esc(book.title)}</b></p><p>Copyright &copy; ${new Date().getFullYear()} ${esc(who)}. All rights reserved.</p><p>No part of this book may be reproduced without written permission of the publisher, except for personal use.</p>${ai ? `<p>${esc(ai)}</p>` : ""}<p>Published by Bright Trails Publishing</p></div>`));
  }
  front.push(...mat.front);
  const nums = book.mode === "gamebook" ? pageNumbers(book, front.length) : new Map<string, number>();
  const feedback = new Map<string, { ok: boolean; text: string }>();
  if (book.mode === "gamebook") for (const x of book.sections) for (const f of feedbackOf(x.draft)) if (!feedback.has(f.id)) feedback.set(f.id, f);

  REF = (r) => resolveRef(book, r);
  const body: string[] = [];
  for (const s of book.sections) {
    if (opts.onlySectionId && s.id !== opts.onlySectionId) continue;
    const pic = imgs.get(s.id);
    PIC = pic ?? "";
    // A page prints as a picture alone only when it is marked a full-page picture (Tab 2 button). A written page with a picture keeps its text and shows the picture on it.
    const asPicture = s.kind === "picture";
    if (asPicture) { body.push(page("fullpic", pic ? `<img src="${pic}" alt="${esc(s.title)}">` : `<div class="hint">Full-page picture not added yet for: ${esc(s.title)}</div>`)); continue; }
    if (s.kind === "cutout") { body.push(page("cutpic", pic ? `<img src="${pic}" alt="${esc(s.title)}">` : `<div class="hint">Cut-out picture not added yet for: ${esc(s.title)}</div>`), `<section class="page blank" aria-label="Blank back of cut-out sheet"></section>`); continue; }
    if (book.mode === "gamebook") {
      const n = nums.get(s.id) ?? 0;
      body.push(page(`gb${s.kind === "detour" ? " detour" : ""}`, `${book.studio?.progressMap === false ? "" : gbMap(book, s)}${s.kind === "detour" ? `<span class="tag">DETOUR</span>` : ""}<h2>${esc(s.title)}</h2>${pic ? `<img${book.studio?.picFrame === false ? "" : ' class="gpic"'} src="${pic}" alt="">` : ""}${gbBody(readerText(s.draft) || s.summary, nums, feedback.get(s.id))}<div class="pgno">${n}</div>`));
      continue;
    }
    switch (baseTpl(s.tpl)) {
      case "jhabit": body.push(...habit(s)); break;
      case "month": body.push(...monthPage(s)); break;
      case "mplan": body.push(...monthlyPlan(s)); break;
      case "mreview": body.push(...monthlyReview(s)); break;
      case "wheel": body.push(...lifeWheel(s)); break;
      case "guided": body.push(...guided(s)); break;
      case "checklist": body.push(...checklist(s)); break;
      case "thermometer": body.push(...thermometer(s)); break;
      case "funnel": body.push(...funnel(s)); break;
      case "sprint": body.push(...sprint(s)); break;
      case "weekly": body.push(...weekly(s)); break;
      case "kpi": body.push(...kpi(s)); break;
      case "collage": body.push(...collage(s)); break;
      case "quotes": body.push(...quotes(s, !!s.tpl?.startsWith("j"))); break;
      case "letter": body.push(...letter(s, pic)); break;
      case "number": body.push(...numberSpread(s, pic)); break;
      case "warmup": body.push(...warmup(s, pic)); break;
      case "name": body.push(...namePage(s, pic)); break;
      case "certificate": body.push(...certificate(s, pic)); break;
      default: body.push(page("pl", `${head(s)}<div class="txt">${plainPageHtml(s.draft || s.summary)}</div>`));
    }
  }
  PIC = "";
  REF = (r) => r;
  const extra: string[] = book.mode === "gamebook" ? gamebookBackPages(book, nums) : [];
  const single = !!opts.onlySectionId;
  const all = single ? body : [...front, ...body, ...extra, ...mat.back];
  if (!single && opts.evenPages !== false && all.length % 2) all.push(`<section class="page blank" aria-label="Blank page to make the page count even"></section>`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(book.title)} (${w} x ${h} in interior)</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fredoka:wght@400;600&family=Nunito:wght@400;700&family=Playfair+Display:ital,wght@0,600;0,700;1,600&family=Caveat:wght@700&display=swap" rel="stylesheet">
<style>${CSS(w, h)}</style></head><body>
${single ? "" : `<div class="tip" id="tip">Press Ctrl+P (Cmd+P on Mac), choose Save as PDF, paper size ${w} × ${h} in, Margins None, Background graphics ON. ${all.length} pages. This note does not print.</div>`}
${all.join("\n")}
<script>(function(){var bad=[];document.querySelectorAll("section.page").forEach(function(e,i){if(e.scrollHeight>e.clientHeight+3)bad.push(i+1)});if(bad.length){var t=document.getElementById("tip");if(t){t.style.background="#ffe3dc";t.style.borderColor="#b4411f";t.insertAdjacentHTML("beforeend","<br><b>Warning: "+bad.length+" page(s) run off the bottom and would be cut off when printed: "+bad.join(", ")+". Shorten the text on those pages, or split them in two.</b>")}}})();</script>
</body></html>`;
}
