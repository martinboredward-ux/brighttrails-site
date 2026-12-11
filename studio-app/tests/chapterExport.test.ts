// Tests for exporting one chapter on its own. Run: npm run test:chapter
import assert from "node:assert/strict";
import { chapterDoc, chapterText } from "../src/utils/chapterExport";

const s = (id: string, title: string, draft: string, extra: object = {}) => ({ id, title, summary: "", draft, ...extra });
const book = {
  title: "The Sunken Warden", slug: "the-sunken-warden", mode: "fiction", trim: "5.5x8.5", cover: { author: "J L Martinier" },
  sections: [
    s("p", "Prologue: The Fortune Beneath the Waves", "Opening line.\n\nSecond *italic* line."),
    s("a1", "Act I: Discovery", "", {}),
    s("c1", "Chapter 1: Blood on the Reef", "First **bold** words.\n\n* * *\n\nAfter the break."),
    s("c2", "Chapter 2: The Woman Who Listened to the Sea", "Nadia sat by the console."),
    s("g", "Glossary", "**Term** definition", { role: "back", appears: "all" }),
  ],
} as never;

// A numbered chapter keeps the number the full book prints.
const c2 = chapterDoc(book, "c2")!;
assert.equal(c2.heading, "Chapter 2: The Woman Who Listened to the Sea", "chapter number follows the book");
assert.equal(c2.fileStem, "the-sunken-warden-chapter-2-the-woman-who-listened-to-the-sea");

// The Prologue is unnumbered and does not use up a number.
const p = chapterDoc(book, "p")!;
assert.equal(p.heading, "Prologue: The Fortune Beneath the Waves");
assert.equal(chapterDoc(book, "c1")!.heading, "Chapter 1: Blood on the Reef");

// Text output: scene break, no raw asterisks, book title first.
const t = chapterText(chapterDoc(book, "c1")!);
assert.ok(t.startsWith("The Sunken Warden\n\nChapter 1: Blood on the Reef\n\n"), "title then heading");
assert.ok(t.includes("* * *") && t.includes("First bold words."), "scene break and plain bold");
assert.ok(!/\*\*|\*[a-z]/i.test(t.replace("* * *", "")), "no markdown asterisks");
assert.ok(chapterText(p).includes("Second italic line."), "italic markers removed in text");

// A back page comes out under its own title; an empty section has nothing to export.
assert.equal(chapterDoc(book, "g")!.heading, "Glossary");
assert.equal(chapterDoc(book, "a1"), null, "empty section");
assert.equal(chapterDoc(book, "nope"), null, "unknown id");
console.log("chapter export: all checks passed");
