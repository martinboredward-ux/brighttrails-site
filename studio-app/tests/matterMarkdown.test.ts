// Regression tests for Markdown in custom front and back matter pages (print HTML, Word and Kindle share this reading).
// Run: npm run test:matter
import assert from "node:assert/strict";
import { mdBlocksHtml, parseMatterMd } from "../src/utils/matterMarkdown";
import { buildFictionInterior } from "../src/utils/fictionExporter";

const html = (draft: string, title = "") => mdBlocksHtml(parseMatterMd(draft, title));
const n = (s: string, re: RegExp) => (s.match(new RegExp(re.source, "g")) ?? []).length;

// 1. Islands of the Vaeloran World: all eight profile headings appear.
const islands = ["Anguilla", "Saint Martin / Sint Maarten", "Saint Barthélemy", "Saba", "Sint Eustatius", "Saint Kitts", "Nevis", "Saba Bank"]
  .map((x, i) => `## 0${i + 1}. ${x}\n\n**Capital:** somewhere. Text of the profile.\n`).join("\n");
const h1 = html(`# Islands of the Vaeloran World\n\n${islands}`, "Islands of the Vaeloran World");
assert.equal(n(h1, /<h3 class="mh">0\d\. /), 8, "eight island headings");
assert.ok(!h1.includes("Islands of the Vaeloran World</h3>"), "a first # line that repeats the page title is not printed twice");

// 2. The Seven Constitutional Laws: all seven numbered law headings appear.
const laws = Array.from({ length: 7 }, (_, i) => `### ${i + 1}. The Law ${i + 1}\n\nBody ${i + 1}.\n`).join("\n");
assert.equal(n(html(laws), /<h4 class="mh">[1-7]\. The Law/), 7, "seven law headings");

// 3. A Lexicon of Vaelora: terms are bold, with the definition on the same or the next line.
const gl = html("## A\n\n**Abyssal Seam**  \nA geological formation.\n\n**Aegis** – A yacht.\n\n**Benthic Crown**\nA vessel.");
assert.equal(n(gl, /<p class="gl"><b>/), 3, "three bold glossary terms");
assert.ok(!gl.includes("**"), "no raw asterisks");

// 4. Seven Gates cross-reference: a real table, with alignment and inline bold/italic.
const t = html("| Gate | Island | House |\n|---|:---:|--:|\n| First | Anguilla | **Ivory** |\n| Second | Saba | *Coral* |");
assert.equal(n(t, /<table class="mt">/), 1);
assert.equal(n(t, /<th[ >]/), 3);
assert.equal(n(t, /<td/), 6);
assert.ok(t.includes("<b>Ivory</b>") && t.includes("<i>Coral</i>") && !t.includes("| First"), "table cells formatted, no raw pipes");

// A glossary pasted without Markdown: letters become headings, "Term" + next-line definition become bold terms, and a caption before a table is a subheading.
const plain = html("Fictional terminology.\nA\nAbyssal Dynamics\nAn international corporation.\n\nAbyssal Seam\nA geological formation.\n\nB\nBenthic Crown\nA vessel.\n\nSeven Gates cross-reference\n\n| Gate | Island |\n|---|---|\n| Ivory | Anguilla |", "A Lexicon of Vaelora");
assert.equal(n(plain, /<p class="gl"><b>/), 3, "plain glossary terms bold");
assert.equal(n(plain, /<h3 class="mh">[AB]<\/h3>/), 2, "plain glossary letter headings");
assert.ok(plain.includes('<h4 class="mh">Seven Gates cross-reference</h4>') && plain.includes("<table"), "table caption is a subheading");
// A line of fields separated by pipes does not print raw pipes.
assert.ok(!html("**Fictional connection:** House of Ivory | Ivory Gate | Commander A | Anchor | Refuge.").includes("|"), "no raw pipes in running text");

// Page breaks: each ## heading but the first starts a new printed page; Kindle (no classes) gets none; [page] forces a break.
const prof = "Intro line.\n\n" + Array.from({ length: 8 }, (_, i) => `## 0${i + 1}. Island ${i + 1}\n\nText ${i + 1}.\n`).join("\n");
const pbHtml = mdBlocksHtml(parseMatterMd(prof, "Islands", "h2"));
assert.equal(n(pbHtml, /class="mh pb"/), 7, "seven breaks for eight profiles, none before the first");
assert.equal(n(pbHtml, /<h3 class="mh/), 8, "all eight headings kept");
const kindle = mdBlocksHtml(parseMatterMd(prof + "\n[page]\n\nMore.", "Islands", "h2"), { classes: false });
assert.ok(!/pb|pbk|class=/.test(kindle), "no forced page breaks or classes in Kindle HTML");
const marker = mdBlocksHtml(parseMatterMd("One.\n\n[page]\n\n## Next\n\nTwo.", "T", "h2"));
assert.equal(n(marker, /class="pbk"/), 1, "[page] marker makes one break");
assert.equal(n(marker, /mh pb/), 0, "no second break when a [page] marker is right before the heading");
const withBreaks = (appears: "p1" | "all") => ({ id: "i", title: "Islands", summary: "", draft: prof, role: "back" as const, appears, breakOn: "h2" as const });
const bk = { title: "T", slug: "t", mode: "fiction", trim: "5.5x8.5", cover: { author: "A" }, sections: [{ id: "a", title: "Prologue", summary: "", draft: "Hello." }, { id: "b", title: "Chapter 1", summary: "", draft: "More." }, withBreaks("all")], studio: { splitAfter: "a", exportOpts: {} } } as never;
assert.equal(n(buildFictionInterior(bk, "p1"), /class="mh pb"/), 7, "breaks reach the print interior of a part");

// Lists and paragraph breaks.
const l = html("Para one.\n\nPara two.\n\n- a\n- b\n\n1. x\n2. y");
assert.equal(n(l, /<p>/), 2); assert.equal(n(l, /<ul class="ml">/), 1); assert.equal(n(l, /<ol class="ml">/), 1);

// Edition visibility and order survive: a Part One only page is not in Part Two or the whole book.
const sec = (id: string, title: string, draft: string, appears: "p1" | "all") => ({ id, title, summary: "", draft, role: "back" as const, appears });
const book = {
  title: "T", slug: "t", mode: "fiction", trim: "5.5x8.5", cover: { author: "A" },
  sections: [{ id: "a", title: "Prologue", summary: "", draft: "Hello." }, { id: "b", title: "Chapter 1", summary: "", draft: "More." }, sec("g", "Glossary", "**Term** def", "p1"), sec("i", "Islands", "## 01. Anguilla\n\ntext", "all")],
  studio: { splitAfter: "a", exportOpts: {} },
} as never;
const p1 = buildFictionInterior(book, "p1"), p2 = buildFictionInterior(book, "p2"), full = buildFictionInterior(book);
assert.ok(p1.includes("<b>Term</b>") && !p2.includes("<b>Term</b>") && !full.includes("<b>Term</b>"), "edition visibility");
assert.ok(p1.indexOf("Term") < p1.indexOf("01. Anguilla"), "section order kept");
console.log("matter markdown: all checks passed");
