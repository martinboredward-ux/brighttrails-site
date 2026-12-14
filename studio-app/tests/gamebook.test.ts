// Tests for the gamebook page-text rules: what a reader sees, divider handling and the cut-off check. Run: npm run test:gamebook
import assert from "node:assert/strict";
import { cutOffCheck, readerText, splitDividers } from "../src/utils/gamebook";

const body = "Story sentence one is here and it keeps going for a good while so that the page passes the length gate. ".repeat(3);
const page = (choices: string) => `# T\n\n**Page ID:** x\n**Page Type:** Checkpoint\n\n---\n\n**Page Text**\n\n${body}\n\n---\n\n**Question:** Q?\n\n${choices}\n\n---\n\n**Illustration:** SECRET-ILLUSTRATION\n\n**Visual Progress Map:**\n- You are here: T\n- Next checkpoint: The Geothermal`;

// 1. Short choice lines are never swallowed by the "Choices" heading rule.
const short = readerText(page("**Choice A:** Left [GO: a1]\n\n**Choice B:** Right [GO: b2]"));
assert.ok(short.includes("**Choice A:** Left [GO: a1]"), "short choice A kept");
assert.ok(short.includes("**Choice B:** Right [GO: b2]"), "short choice B kept");
assert.ok(!short.includes("SECRET-ILLUSTRATION"), "illustration hidden");
assert.ok(!/Page ID/.test(short), "meta hidden");

// Real headings still open the choice box.
for (const h of ["Choices:", "**Choices (pick one)**", "Your choice"]) {
  const r = readerText(`# T\n\n**Page ID:** x\n\n---\n\n**Page Text**\n\n${body}\n\n---\n\n${h}\n\nGo left. [GO: a1]\n\nGo right. [GO: b2]`);
  assert.ok(r.includes("@@CHOICES@@"), `heading "${h}" starts the box`);
  assert.ok(r.includes("Go left.") && r.includes("Go right."), `choices after "${h}" kept`);
}

// 5. Back-to-back dividers and edge dividers do not leak or lose text.
assert.deepEqual(splitDividers("a\n---\n---\nb").map((x) => x.trim()), ["a", "", "b"]);
assert.deepEqual(splitDividers("---\na\n***\nb\n___").map((x) => x.trim()), ["", "a", "b", ""]);
const dbl = readerText(`# T\n\n**Page ID:** x\n\n---\n---\n\n**Page Text**\n\n${body}\n\n---\n---\n\n**Illustration:** SECRET-ILLUSTRATION\n\n---\n\n**Choice A:** Go [GO: a1]`);
assert.ok(!dbl.includes("SECRET-ILLUSTRATION") && !/Page ID/.test(dbl), "double dividers still hide notes");
assert.ok(dbl.includes("Story sentence one") && dbl.includes("[GO: a1]"), "double dividers keep reader text");
assert.ok(!/^\s*---\s*$/m.test(dbl), "no stray divider printed");

// 3. Cut-off check reads what the reader sees, not the hidden notes.
const check = (draft: string) => cutOffCheck({ sections: [{ id: "1", title: "T", summary: "", draft }] } as never).length;
assert.equal(check(page("**Choice A:** a [GO: x1]\n\n**Choice B:** b [GO: x2]")), 0, "map note without a final period is not flagged");
assert.equal(check(`# T\n\n**Page ID:** x\n\n---\n\n**Page Text**\n\n${body}and then Johnny steps onto the ledge and the`), 1, "a real mid-sentence cut-off is flagged");

console.log("gamebook tests passed");
