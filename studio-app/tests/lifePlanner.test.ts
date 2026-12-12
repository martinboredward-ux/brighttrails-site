import { LIFE_PLANNER_PACK } from "../../netlify/lib/templates";
import { buildTemplateBook } from "../src/utils/templateBook";
import { writeFileSync } from "node:fs";
const ok = (c: boolean, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } };

// Sample words (what AI would write) so the sample pages look real.
const words: Record<string, Record<string, string>> = {
  "Start Here: My 2027": { intro: "Hi, I'm Maya. This year is yours. Start with a few honest questions.", prompts: "What do I want more of in 2027?\nWhat do I want less of?\nWho helps me do my best?\nWhat is one small step I can take this week?\nHow do I want to feel in December?\nWhat would make this year feel like a good one?" },
  "Goal Thermometer": { intro: "Color it in as you reach each milestone.", goals: "Month 2 | A clear plan in place\nMonth 4 | First goal reached\nMonth 6 | Halfway and proud\nMonth 9 | Habits running on their own\nMonth 12 | The year I pictured" },
  "My 2027 Goals at a Glance": { intro: "The year's goals in one place.", items: "Save for a trip\nWalk three times a week\nCall a friend every Sunday\nFinish one online course\nClear one closet\nTake a weekend off\nRead twelve books\nStart a small side project" },
  "Quarter 1 Plan: January to March": { intro: "Three months, three focus areas.", focus: "Month 1: Set up\nMonth 2: Build the habit\nMonth 3: Check and adjust" },
  "Habit Tracker: Quarter 1": { intro: "Four weeks, small daily habits.", habits: "Drink water\nMove for 20 minutes\nWrite three lines\nTidy for 10 minutes\nCall or text someone\nScreen-free hour\nRead for 15 minutes\nIn bed by 10" },
  "January: Month at a Glance": { intro: "A fresh page and a clear start.", focus: "Small steps, steady month" },
  "January: My Plan": { intro: "Pick what matters and let the rest wait.", focus: "Small steps, steady month" },
  "January: Month Review": { intro: "Look back kindly, then look ahead.", prompts: "What went well this month?\nWhat did I learn?\nWhat will I change?\nWhat will I keep doing?\nWhat am I grateful for?" },
  "February: Month at a Glance": { intro: "Short month, big heart.", focus: "Show up kindly" },
  "My Life Wheel": { intro: "Shade each slice from the center to show how full it feels right now." },
  "Vision Board Canvas 1": {},
};
const keep = new Set(Object.keys(words));
const sample = LIFE_PLANNER_PACK.filter((p) => keep.has(p.title));
const mk = (items: typeof LIFE_PLANNER_PACK, withWords: boolean) => items.map((p, i) => ({ id: `s${i}`, title: p.title, summary: p.summary ?? "", draft: "", kind: p.kind, tpl: p.tpl, data: { ...(p.data ?? {}), ...(withWords ? words[p.title] ?? {} : {}) } }));
const base = { title: "Vision Board Planner 2027", subtitle: "A Cut-and-Paste Vision Board, Goal Planner and Monthly Review for Your Best Year", trim: "8.5x11", mode: "planner", cover: { author: "Edward J. Martimbor" }, studio: {}, images: [], library: [] };

(async () => {
  const full = await buildTemplateBook({ ...base, sections: mk(LIFE_PLANNER_PACK, false) } as never, { countOnly: true });
  const pages = (full.match(/<section class="page/g) ?? []).length;
  console.log("full pack pages:", pages, "sections:", LIFE_PLANNER_PACK.length);
  ok(LIFE_PLANNER_PACK.length > 60, "pack has the expected number of pages");
  ok(!/NaN|undefined/.test(full), "no NaN or undefined in the pack export");
  const html = await buildTemplateBook({ ...base, sections: mk(sample, true) } as never, { countOnly: true });
  ok(!/NaN|undefined/.test(html), "no NaN or undefined in the sample");
  writeFileSync("/tmp/sample/life-planner-sample.html", html);
  writeFileSync("/tmp/sample/life-planner-full.html", full);
  // Calendar check: January 2027 starts on Friday and has 31 days; February 2027 starts Monday and has 28.
  const jan = html.split("January: Month at a Glance")[1].split("</section>")[0];
  ok((jan.match(/class="mc"/g) ?? []).length === 31, "January has 31 date cells");
  ok(/class="mgrid d" style="grid-template-rows:repeat\(6,1fr\)"/.test(jan), "January 2027 needs 6 week rows");
  const feb = html.split("February: Month at a Glance")[1].split("</section>")[0];
  ok((feb.match(/class="mc"/g) ?? []).length === 28 && /repeat\(5,1fr\)/.test(feb), "February 2027 has 28 days over 5 rows (starts Monday)");
  const idx = (h: string) => h.split('class="mc off"').length - 1;
  ok(idx(jan) === 11, "January leading and trailing blanks (5 before + 6 after)");
  ok((html.match(/class="own"/g) ?? []).length === 4, "habit tracker has a blank write-your-own row in each of 4 weeks");
  ok(/cross one out and write your own/i.test(html), "habit tracker note is printed");
  console.log("life planner: all checks passed");
})();
