import { widgetSvg, widgetAnswer, tracingCount } from "../src/utils/activitySvgWidgets";
const stars = (svg: string) => (svg.match(/<polygon/g) || []).length;
let bad = 0;
const ok = (c: boolean, m: string) => { if (!c) { bad++; console.log("FAIL", m); } else console.log("ok  ", m); };
// Old behaviour kept: no count given = same stars as before for page positions 6..10 (chapters 7-11 of Lanternside)
const old = (i: number) => 3 + Math.floor((() => { let s = ((i + 3) * 9301 + 49297) % 233280; return (s = (s * 9301 + 49297) % 233280) / 233280; })() * 6);
for (const i of [6, 7, 8, 9, 10]) ok(stars(widgetSvg("tracing", i)) === old(i) && tracingCount(i) === old(i), `page ${i + 1}: ${old(i)} stars unchanged`);
ok(stars(widgetSvg("tracing", 6, 5)) === 5, "count 5 draws 5 stars");
ok(widgetAnswer("tracing", 6, 5) === "Count the stars: 5", "answer text");
ok(widgetAnswer("compass", 1) === "", "no answer for compass");
ok(stars(widgetSvg("tracing", 6, 99)) === 10, "count capped at 10");
const m = widgetAnswer("mapgrid", 6); ok(/^Square with the star: [A-D][1-4]$/.test(m), "map grid answer " + m);
const st = widgetAnswer("steps", 6); ok(/^The path ends on the star: \d across and \d down from S$/.test(st), "step grid answer " + st);
ok((widgetSvg("dots", 3, 20).match(/<circle/g) || []).length === 20 && widgetSvg("dots", 3, 20).includes("1 to 20"), "dots count 20");
ok((widgetSvg("dots", 3).match(/<circle/g) || []).length === 30, "dots default 30");
process.exit(bad ? 1 : 0);
