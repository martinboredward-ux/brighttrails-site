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
process.exit(bad ? 1 : 0);
