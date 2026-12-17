// Tests for Animation Studio: cleaning a saved project, splitting a script, building prompts, caps, costs and exports. Run: npm run test:animation
import assert from "node:assert/strict";
import { parsePack, applyPack, describePack } from "../src/animation/importPack";
import { classifyAsset, sheetsForShot } from "../src/animation/assets";
import { opaqueBox, cameraAt, cleanFilm, defaultFilm, frameCount, layerAt, newLayer } from "../src/animation/film";
import { partsAt, timeline } from "../src/animation/film";
import { backupBlob, readBackup } from "../src/animation/filmBackup";
import { mixMusic, mixFilm } from "../src/animation/filmAudio";
import { addSound, updateSound, removeSound, setSceneMusic, emptyBook, copyScene, toBook, MAX_SOUNDS, currentScene } from "../src/animation/filmBook";
import { checkScene } from "../src/animation/filmCheck";
import { addTitleCard, TITLE_CARD_TEXT } from "../src/animation/filmBook";
import { spriteUsage, swapPicture, otherScenesUsing } from "../src/animation/filmBook";
import { prettyName, packPrompt, packNotes, packFolder } from "../src/animation/videoPack";
import { cleanCaptions, wrapCaption, captionAt, CAPTION_BOTTOM } from "../src/animation/film";
import { copyCharactersFromPrevious, previousScene } from "../src/animation/filmBook";
import { cleanMains, secondPictures, toggleMain, cleanSizes, depthSize, rememberSize, sizeEverywhere, standardSize, cleanLayer, addScene, applyView, copyScene, currentScene, deleteScene, emptyBook, pickScene, renameScene, toBook, viewOf } from "../src/animation/filmBook";
import { readFileSync, existsSync } from "node:fs";
const fakeFileOut = (name: string) => ({ name, size: 1, type: "image/png" }) as unknown as File;
import { applyBreakdown, cleanProject, newProject, newShot, parseBreakdown, splitByHeadings, LIMITS } from "../src/animation/model";
import { OPENART_DRAFT_INSTRUCTION, CHARACTER_SAMPLE, CHARACTER_TEMPLATE, composeCastPrompt, composeImagePrompt, composeMotionPrompt, imageCap, promptSheet, runChecks, runtime, scenePrompts, shotCost, shotCsv, totalSpent, videoCap, worstCase, workflow, startTimes, timecode } from "../src/animation/compose";

// ---- cleanProject: safe defaults and clamping ----
const blank = newProject({ title: "Test" });
assert.equal(blank.title, "Test");
assert.equal(blank.style.aspect, "16:9");
assert.equal(blank.budget.maxImageAttempts, 3);
assert.deepEqual(blank.shots, []);

const wild = cleanProject({
  title: "  x".repeat(200), owner: "owner", style: { aspect: "4:3", look: "L" }, budget: { total: "abc", maxImageAttempts: 999, targetSeconds: -5 },
  characters: [{ id: "c1", name: "Mara", look: "red coat" }, { id: "c1", name: "Dup id", look: "" }],
  shots: [{ id: "s1", action: "A", seconds: 9999, kind: "villain", status: "weird", characterIds: ["c1", "ghost"], locationId: "nowhere", imageAttempts: -3 }],
}, blank);
assert.ok(wild.title.length <= 120, "title clamped");
assert.equal(wild.style.aspect, "16:9", "unknown aspect falls back");
assert.equal(wild.budget.total, 20, "bad number keeps default");
assert.equal(wild.budget.maxImageAttempts, 20, "attempt cap clamped");
assert.equal(wild.budget.targetSeconds, 5, "target clamped");
assert.equal(wild.characters.length, 2);
assert.notEqual(wild.characters[0].id, wild.characters[1].id, "duplicate ids are replaced");
assert.equal(wild.shots[0].seconds, 60, "seconds clamped");
assert.equal(wild.shots[0].kind, "filler");
assert.equal(wild.shots[0].status, "todo");
assert.deepEqual(wild.shots[0].characterIds, ["c1"], "unknown character ids dropped");
assert.equal(wild.shots[0].locationId, "");
assert.equal(wild.shots[0].imageAttempts, 0);
assert.equal(wild.owner, undefined, "a browser cannot make itself a guest project");
assert.equal(wild.id, blank.id, "the id never changes on save");

const many = cleanProject({ shots: Array.from({ length: 500 }, () => ({ action: "x" })) });
assert.equal(many.shots.length, LIMITS.shots, "shot count capped");
const guest = cleanProject({ owner: "guest" });
assert.equal(guest.owner, "guest");

// ---- splitByHeadings (free, no AI) ----
const script = `FADE IN:

INT. LIGHTHOUSE - NIGHT

Rain hammers the glass. MARA winds the old lamp.

MARA
(whispering)
Come on.

EXT. HARBOR - DAWN

Boats rock in grey light.

TOM
Look!

MARA
I see it.
`;
const split = splitByHeadings(script);
assert.equal(split.shots.length, 2, "one shot per scene heading");
assert.equal(split.shots[0].scene, "INT. LIGHTHOUSE - NIGHT");
assert.ok(split.shots[0].action.includes("Rain hammers"), "first paragraph becomes the action");
assert.ok(!split.shots[0].action.includes("Come on"), "dialogue is not the action");
assert.deepEqual(split.characters.map((c) => c.name).sort(), ["Mara", "Tom"]);
assert.deepEqual(split.locations.map((c) => c.name).sort(), ["Harbor", "Lighthouse"]);
assert.throws(() => splitByHeadings("Just a paragraph with no headings."), /No scene headings/);

// ---- applyBreakdown never touches what is already there ----
let p = cleanProject({ title: "Film", style: { look: "My look", aspect: "16:9" }, characters: [{ id: "c1", name: "Mara", look: "red coat" }], shots: [newShot({ id: "keep", action: "kept", status: "locked" })] });
const r = applyBreakdown(p, { ...split, style: { look: "AI look", negative: "AI avoid" }, characters: [{ name: "MARA", look: "AI changed her" }, { name: "Tom", look: "tall" }] });
assert.equal(r.project.shots.length, 3);
assert.equal(r.project.shots[0].id, "keep");
assert.equal(r.project.shots[0].status, "locked");
assert.equal(r.project.characters.find((c) => c.name === "Mara")!.look, "red coat", "existing look kept");
assert.equal(r.addedCharacters, 1, "only Tom is new");
assert.equal(r.project.style.look, "My look", "existing style kept");
assert.equal(r.project.style.negative, "AI avoid", "empty style field is filled");
assert.equal(r.project.shots[1].characterIds[0], "c1", "cast matched by name, any case");
p = r.project;
// A blank look (as made by the free split) is filled by a later AI breakdown; a written look is never replaced.
const blankCast = cleanProject({ characters: [{ id: "m", name: "Mara", look: "" }, { id: "t", name: "Tom", look: "mine" }], locations: [{ id: "l", name: "Lighthouse", look: "" }] });
const filled = applyBreakdown(blankCast, { ...split, characters: [{ name: "mara", look: "red coat" }, { name: "Tom", look: "AI version" }], locations: [{ name: "Lighthouse", look: "white tower" }], shots: [] }).project;
assert.equal(filled.characters.find((c) => c.id === "m")!.look, "red coat", "blank look is filled");
assert.equal(filled.characters.find((c) => c.id === "t")!.look, "mine", "written look is kept");
assert.equal(filled.locations[0].look, "white tower", "blank place look is filled");
assert.equal(filled.characters.length, 2, "no duplicates");

// ---- parseBreakdown ----
const ai = parseBreakdown('Here you go:\n{"title":"T","shots":[{"scene":"S","action":"A man walks","seconds":99,"kind":"hero","characters":["Tom"]},{"action":""}]}', 12);
assert.equal(ai.shots.length, 1, "empty shots dropped");
assert.equal(ai.shots[0].seconds, 12, "ai seconds clamped");
assert.equal(ai.shots[0].kind, "hero");
assert.throws(() => parseBreakdown("no json here", 5), /without a shot list/);
assert.throws(() => parseBreakdown('{"shots":[', 5), /without a shot list|cut off/);
assert.equal(parseBreakdown('{"shots":[{"action":"a"},{"action":"b"},{"action":"c"}]}', 2).shots.length, 2, "max shots enforced");

// ---- prompts ----
const q = cleanProject({
  title: "Q", style: { look: "Soft watercolor, warm light", negative: "text, logos", aspect: "16:9" },
  characters: [{ id: "m", name: "Mara", look: "30s, red coat, grey braid" }], locations: [{ id: "l", name: "Lighthouse", look: "white tower, rusty rail" }],
  shots: [
    { id: "a", scene: "Opening", title: "Lamp", action: "Mara winds the lamp", camera: "slow push-in", seconds: 5, kind: "hero", characterIds: ["m"], locationId: "l" },
    { id: "b", scene: "Opening", title: "Sea", action: "Waves hit the rocks", seconds: 3 },
  ],
});
const ip = composeImagePrompt(q, q.shots[0]);
assert.ok(ip.startsWith("Mara winds the lamp"), "action first");
assert.ok(ip.includes("Mara (30s, red coat, grey braid)"), "character look included");
assert.ok(ip.includes("Location: Lighthouse (white tower, rusty rail)"));
assert.ok(ip.includes("Style: Soft watercolor, warm light") && ip.includes("Avoid: text, logos") && ip.includes("16:9"));
assert.ok(ip.includes("reference picture"), "reference hint when a character is present");
assert.ok(!composeImagePrompt(q, q.shots[1]).includes("reference picture"), "no hint without characters");
const over = { ...q.shots[0], imagePrompt: "  my own words  " };
assert.equal(composeImagePrompt(q, over), "my own words", "hand-edited prompt wins");
const mp = composeMotionPrompt(q, q.shots[0]);
assert.ok(mp.includes("5-second") && mp.includes("slow push-in") && mp.includes("identical to the still"));

// ---- caps and costs ----
const s0 = { ...q.shots[0], imageAttempts: 2, videoAttempts: 1 };
assert.equal(imageCap(q, s0), 3);
assert.equal(videoCap(q, { ...s0, extraVideoAttempts: 1 }), 3, "an allowed extra raises the cap");
assert.equal(Math.round(shotCost(q, s0) * 1000) / 1000, Math.round((2 * 0.04 + 1 * 0.07 * 5) * 1000) / 1000, "image + video cost");
assert.equal(shotCost(q, { ...q.shots[1], videoAttempts: 3, imageAttempts: 1 }), 0.04, "filler shots never pay for video");
const q2 = { ...q, shots: [s0, q.shots[1]] };
assert.ok(Math.abs(totalSpent(q2) - (2 * 0.04 + 0.35 + 0)) < 1e-9);
assert.ok(worstCase(q2) > totalSpent(q2));
assert.equal(runtime(q2), 8);
assert.deepEqual(startTimes(q2), [0, 5]);
assert.equal(timecode(65), "01:05");

// ---- checks ----
const bad = cleanProject({
  budget: { total: 1, maxImageAttempts: 2, targetSeconds: 10 },
  characters: [{ id: "m", name: "Mara", look: "" }],
  shots: [
    { id: "x", scene: "", action: "", imageAttempts: 0 },
    { id: "y", scene: "S", action: "Mara runs", kind: "hero", seconds: 12, imageAttempts: 2, videoAttempts: 1, status: "drafting" },
  ],
});
const msgs = runChecks({ ...bad, shots: bad.shots.map((s) => ({ ...s, imageAttempts: s.id === "y" ? 2 : 0 })) }).map((c) => c.text).join("\n");
assert.ok(/no description/.test(msgs), "empty shot flagged");
assert.ok(/mentions Mara/.test(msgs), "untagged character flagged");
assert.ok(/used all 2 picture attempts/.test(msgs), "attempt cap flagged");
assert.ok(/12-second video clip/.test(msgs), "long hero clip flagged");
assert.ok(/still is not approved/.test(msgs), "animating before approval flagged");
assert.ok(/over the .*target/.test(msgs), "runtime over target");
assert.deepEqual(runChecks(blank).map((c) => c.level), ["warn"], "empty project asks for shots");
assert.ok(runChecks({ ...q2, budget: { ...q2.budget, total: 0.1 } }).some((c) => c.level === "error" && /over the/.test(c.text)), "over budget is an error");

// ---- workflow ----
const w = workflow(q);
assert.equal(w.find((x) => x.id === "stills")!.done, false);
const allApproved = { ...q, shots: q.shots.map((s) => ({ ...s, status: "approved" as const })) };
assert.equal(workflow(allApproved).find((x) => x.id === "stills")!.done, true);
assert.equal(workflow({ ...allApproved, ticks: { animatic: true } }).find((x) => x.id === "animatic")!.done, true);

// ---- exports ----
const csv = shotCsv({ ...q, shots: [{ ...q.shots[0], action: 'He said "go", then ran' }, q.shots[1]] });
assert.ok(csv.startsWith("﻿shot,scene,title"), "csv has header and BOM");
assert.ok(csv.includes('"He said ""go"", then ran"'), "csv quotes are escaped");
assert.ok(csv.includes(",00:05,"), "start timecode of shot 2 is 00:05");
const sheet = promptSheet(q);
assert.ok(sheet.includes("## Scene: Opening") && sheet.includes("### Shot 1: Lamp (hero, 5s, todo)") && sheet.includes("Video prompt"));
assert.equal(sheet.split("Video prompt").length - 1, 1, "only hero shots get a video prompt");
assert.ok(!promptSheet(q, new Set(["b"])).includes("Mara winds"), "sheet can be limited to some shots");
assert.ok(scenePrompts(q, "Opening").includes("SHOT 2 - Sea") && scenePrompts(q, "Nowhere") === "");

// ---- character help: the sample is a valid look and feeds the cast prompt ----
{
  assert.ok(CHARACTER_SAMPLE.look.length < 1200 && CHARACTER_TEMPLATE.includes("[Name]"));
  const kept = cleanProject({ characters: [CHARACTER_SAMPLE] });
  assert.equal(kept.characters[0].look, CHARACTER_SAMPLE.look);
  assert.ok(composeCastPrompt(blank, "character", CHARACTER_SAMPLE.name, CHARACTER_SAMPLE.look).includes("brass pocket compass"));
}

// ---- props: cleaned, tagged into shots, written into the picture prompt ----
{
  const pr = cleanProject({ props: [{ id: "11111111-1111-1111-1111-111111111111", name: "Brass key", look: "small brass key on a red cord" }], shots: [{ id: "s1", propIds: ["11111111-1111-1111-1111-111111111111", "ghost"] }] });
  assert.equal(pr.props.length, 1);
  assert.deepEqual(pr.shots[0].propIds, ["11111111-1111-1111-1111-111111111111"]);
  assert.ok(composeImagePrompt(pr, pr.shots[0]).includes("Props: Brass key (small brass key on a red cord)."));
  assert.deepEqual(cleanProject({ shots: [{ id: "s2" }] }).shots[0].propIds, []);
  assert.ok(composeCastPrompt(pr, "prop", "Brass key", "small brass key").includes("Prop reference sheet"));
}

// ---- import: a setup sheet fills blanks and never replaces what is written ----
{
  const md = ["# Pack", "## 1. Create the film", "Title: **Lanternside Mysteries: Season 1**", "Logline: Four kids find a key.", "Frame 9:16 vertical", "## 2. Style paragraph (Style box on the Cast tab)", "Flat storybook look, warm light.", "## 3. Always avoid", "text, logos", "## 4. Cast", "- **Mika Reyes**: nine, tan skin, olive backpack and a red hoodie.", "- **Lola Pilar**: older woman, grey bun, cardigan and glasses on a cord.", "## 5. Places", "Harbor Market: stalls under striped awnings by the water.", "## 6. Props", "PROP-001 Brass Key: small brass key on a cord."].join("\n");
  const k = parsePack(md);
  assert.equal(k.title, "Lanternside Mysteries: Season 1");
  assert.equal(k.aspect, "9:16");
  assert.ok(k.style.startsWith("Flat storybook") && k.avoid === "text, logos");
  assert.deepEqual(k.characters.map((c) => c.name), ["Mika Reyes", "Lola Pilar"]);
  assert.equal(k.places[0].name, "Harbor Market");
  assert.ok(describePack(k).length >= 6);
  const base = newProject({});
  const out = applyPack(base, k);
  assert.equal(out.project.characters.length, 2);
  assert.equal(out.project.style.aspect, "9:16");
  // second run: nothing duplicated, written text kept
  const edited = { ...out.project, characters: out.project.characters.map((c) => ({ ...c, look: "MY OWN WORDS" })), title: "Mine" };
  const again = applyPack(edited, k);
  assert.equal(again.project.characters.length, 2);
  assert.ok(again.project.characters.every((c) => c.look === "MY OWN WORDS"));
  assert.equal(again.project.title, "Mine");
  assert.equal(applyPack(out.project, parsePack("SCENE 1\nINT. HUT - DAY\nThey meet.")).project.script.includes("INT. HUT"), true);
  assert.equal(describePack(parsePack("nothing useful here")).length, 0);
  const real = "/home/claude/out/Lanternside_Studio_Setup_Pack_V4.md";
  if (existsSync(real)) { const r = parsePack(readFileSync(real, "utf8")); assert.equal(r.characters.length, 7); assert.ok(r.places.length >= 10); assert.equal(r.props.length, 11); assert.equal(r.aspect, "9:16"); }
}

// ---- assets: file names are matched to characters and places, without Lani/Mrs. Dela Cruz mixups ----
{
  const p = cleanProject({ characters: [{ id: "c1", name: "Lani Cruz" }, { id: "c2", name: "Mrs. Dela Cruz" }, { id: "c3", name: "Theo" }], locations: [{ id: "l1", name: "Harbor Market" }], props: [{ id: "p1", name: "Theo's sketchbook and yellow pencil" }, { id: "p2", name: "Brass lighthouse key" }] });
  const a = classifyAsset("Lani_Cruz_Character_Reference_Sheet.png", p);
  assert.equal(a.kind, "character"); assert.deepEqual(a.characterIds, ["c1"]);
  assert.deepEqual(classifyAsset("Mrs_Dela_Cruz_Facial_Animation_Reference.png", p).characterIds, ["c2"]);
  assert.equal(classifyAsset("Mrs_Dela_Cruz_Facial_Animation_Reference.png", p).kind, "facial");
  assert.equal(classifyAsset("ENV-02_Harbor_Market.png", p).kind, "environment");
  assert.deepEqual(classifyAsset("ENV-02_Harbor_Market.png", p).placeIds, ["l1"]);
  assert.equal(classifyAsset("PROP-005_Theo_Sketchbook.png", p).kind, "prop");
  assert.equal(classifyAsset("Route_Map.png", p).kind, "map");
  const files = ["Lani_Cruz_Character_Reference_Sheet.png", "ENV-02_Harbor_Market.png", "PROP-005_Theo_Sketchbook.png"].map((name) => ({ name, info: classifyAsset(name, p) }));
  assert.deepEqual(sheetsForShot({ characterIds: [], locationId: "", propIds: ["p2"] }, p, files), []);
  const sh = sheetsForShot({ characterIds: ["c1"], locationId: "l1", propIds: ["p1"] }, p, files);
  assert.deepEqual(sh.map((x) => x.name), ["Lani_Cruz_Character_Reference_Sheet.png", "PROP-005_Theo_Sketchbook.png", "ENV-02_Harbor_Market.png"]);
}

assert.ok(/480p/.test(OPENART_DRAFT_INSTRUCTION) && /FINAL/.test(OPENART_DRAFT_INSTRUCTION));

// ---- Film: layered moves ----
{
  const l = { ...newLayer("a", "lani.png"), x: 0.4, slideTo: 0.8, sway: 2, altName: "lani-closed.png", blinkEvery: 3, blinkLength: 0.2 };
  assert.equal(layerAt(l, 0, 5).x, 0.4, "starts at its mark");
  assert.ok(Math.abs(layerAt(l, 5, 5).x - 0.8) < 1e-9, "ends at the slide target");
  assert.ok(layerAt(l, 2.5, 5).x > 0.4 && layerAt(l, 2.5, 5).x < 0.8, "moves in between");
  assert.equal(layerAt(l, 0, 5).rot, 0, "sway starts centred");
  assert.ok(Math.abs(layerAt(l, 0.75, 5).rot) <= 2.0001, "sway stays within its limit");
  assert.equal(layerAt(l, 1, 5).useAlt, false, "no blink before the first interval");
  assert.equal(layerAt(l, 3.1, 5).useAlt, true, "blinks at the interval");
  assert.equal(layerAt(l, 3.5, 5).useAlt, false, "eyes open again");
  assert.equal(layerAt({ ...l, altName: "" }, 3.1, 5).useAlt, false, "no second picture, no blink");
  assert.equal(layerAt({ ...l, slideTo: null }, 4, 5).x, 0.4, "no slide stays put");
  const f = cleanFilm({ seconds: 999, pushIn: -4, fps: 12 });
  assert.deepEqual(f, { captions: [], seconds: 30, pushIn: 0, fps: 24, plateZoom: 1, plateX: 0.5, plateY: 0.5, depth: false, horizon: 0.2 }, "film settings clamped");
  assert.equal(cleanFilm({ ...defaultFilm(), plateZoom: 9, plateX: -2, plateY: 7 }).plateZoom, 3, "room zoom clamped");
  const old = cleanFilm({ seconds: 5, pushIn: 0, fps: 24 } as never);
  assert.equal(old.plateZoom, 1, "settings saved before zoom existed get defaults");
  assert.equal(frameCount({ ...defaultFilm(), seconds: 5 }), 120, "5 s at 24 fps");
  assert.equal(cameraAt({ seconds: 4, pushIn: 10, fps: 24 }, 4), 1.1, "push-in reaches its full amount");
  assert.equal(cameraAt({ seconds: 4, pushIn: 0, fps: 24 }, 2), 1, "no push-in");
  const px = new Uint8ClampedArray(10 * 8 * 4); // 10x8 transparent, with a visible block at x 2-4, y 1-6
  for (let y = 1; y <= 6; y++) for (let x = 2; x <= 4; x++) px[(y * 10 + x) * 4 + 3] = 255;
  assert.deepEqual(opaqueBox(px, 10, 8), { x: 2, y: 1, w: 3, h: 6 }, "finds the visible box");
  assert.deepEqual(opaqueBox(new Uint8ClampedArray(10 * 8 * 4), 10, 8), { x: 0, y: 0, w: 10, h: 8 }, "empty picture falls back to the whole frame");
}

// ---- film scenes: shared cut-outs, a setup per scene, old saved films become Scene 1 ----
{
  const fakeFile = (n: string) => ({ name: n }) as unknown as File;
  assert.equal(toBook(null).scenes.length, 1, "nothing saved gives one empty scene");
  assert.equal(toBook("junk").scenes[0].name, "Scene 1");
  const old = toBook({ plate: fakeFile("room.png"), sprites: [fakeFile("a.png")], layers: [newLayer("l1", "a.png")], settings: { seconds: 7, pushIn: 0, fps: 24 }, selected: "l1" });
  assert.equal(old.scenes.length, 1, "old saved film becomes one scene");
  assert.equal(old.scenes[0].name, "Scene 1");
  assert.equal(old.scenes[0].layers[0].name, "a.png", "old characters kept");
  assert.equal(old.sprites.length, 1, "old cut-outs kept");
  assert.equal(viewOf(old).plate?.name, "room.png", "old room kept");
  let b = applyView(old, { ...viewOf(old), layers: [] });
  b = addScene(b);
  assert.equal(b.scenes.length, 2); assert.equal(b.current, b.scenes[1].id); assert.equal(currentScene(b).layers.length, 0, "a new scene starts empty");
  assert.equal(b.sprites.length, 1, "cut-outs are shared by every scene");
  b = applyView(b, { ...viewOf(b), plate: fakeFile("room2.png"), layers: [newLayer("l9", "a.png")] });
  assert.equal(b.scenes[0].plate?.name, "room.png", "editing scene 2 leaves scene 1 alone");
  assert.equal(b.scenes[1].plate?.name, "room2.png");
  b = copyScene(b);
  assert.equal(b.scenes.length, 3); assert.equal(currentScene(b).plate?.name, "room2.png", "a copy keeps the room");
  b = applyView(b, { ...viewOf(b), layers: [{ ...viewOf(b).layers[0], x: 0.1 }] });
  assert.notEqual(b.scenes[1].layers[0].x, 0.1, "a copy does not change the original");
  b = renameScene(b, "The Doorway");
  assert.equal(currentScene(b).name, "The Doorway");
  b = pickScene(b, b.scenes[0].id); assert.equal(currentScene(b).name, "Scene 1");
  assert.equal(pickScene(b, "nope").current, b.current, "unknown scene ignored");
  b = deleteScene(pickScene(b, b.scenes[1].id));
  assert.equal(b.scenes.length, 2, "scene deleted"); assert.ok(b.scenes.some((s) => s.id === b.current), "a valid scene stays current");
  assert.equal(deleteScene(deleteScene(b)).scenes.length, 1, "the last scene cannot be deleted");
  const bad = toBook({ sprites: [], scenes: [{ id: "a" }, { id: "a", name: " " }, 5], current: "zzz" });
  assert.equal(bad.scenes.length, 2); assert.notEqual(bad.scenes[0].id, bad.scenes[1].id, "duplicate scene ids fixed"); assert.equal(bad.current, bad.scenes[0].id, "bad current repaired");
  assert.equal(emptyBook().scenes[0].settings.seconds, 5);
}

// ---- film foreground, layer cleaning, and backup file round trip ----
const filmAsync = (async () => {
  const png = (n: string, b: number) => new File([new Uint8Array([137, 80, 78, 71, b])], n, { type: "image/png" });
  assert.equal(cleanLayer({ name: "" }, 0), null, "layer without a name dropped");
  const bad = cleanLayer({ id: 5, name: "a.png", x: 9, y: "no", height: -4, sway: 99, slideTo: "x", flip: "yes", altName: 7, blinkEvery: 1e9 }, 3)!;
  assert.equal(bad.x, 1); assert.equal(bad.y, 0.85); assert.equal(bad.height, 0.01); assert.equal(bad.sway, 12); assert.equal(bad.slideTo, null); assert.equal(bad.flip, false); assert.equal(bad.altName, ""); assert.equal(bad.blinkEvery, 60); assert.equal(bad.id, "l3");
  let b = emptyBook();
  b = { ...b, sprites: [png("mika.png", 1), png("mika_closed.png", 2)] };
  b = applyView(b, { ...viewOf(b), plate: png("room.png", 3), foreground: png("table_front.png", 4), layers: [{ ...newLayer("l1", "mika.png"), x: 0.31, altName: "mika_closed.png", blinkEvery: 3, flip: true }], settings: { ...viewOf(b).settings, seconds: 9 } });
  assert.equal(viewOf(b).foreground?.name, "table_front.png", "foreground is part of the scene");
  b = addScene(b); assert.equal(viewOf(b).foreground, null, "a new scene has no foreground");
  b = applyView(b, { ...viewOf(b), plate: png("room.png", 3), layers: [] });
  const blob = await backupBlob(b, "Test");
  const back = await readBackup(blob);
  assert.equal(back.scenes.length, 2, "backup keeps both scenes");
  assert.equal(back.sprites.map((f) => f.name).join(), "mika.png,mika_closed.png", "backup keeps cut-outs in order");
  assert.equal(back.scenes[0].foreground?.name, "table_front.png"); assert.equal(back.scenes[1].foreground, null);
  assert.equal(back.scenes[0].layers[0].x, 0.31); assert.equal(back.scenes[0].layers[0].flip, true); assert.equal(back.scenes[0].settings.seconds, 9);
  assert.equal(back.current, b.current, "backup keeps the current scene");
  assert.equal((await readBackup(await backupBlob({ ...b, fade: 1.2 }, "T"))).fade, 1.2, "backup keeps the fade setting");
  assert.deepEqual(new Uint8Array(await back.sprites[0].arrayBuffer()), new Uint8Array([137, 80, 78, 71, 1]), "picture bytes survive the backup");
  assert.equal(back.scenes[0].plate?.type, "image/png");
  await assert.rejects(() => readBackup(new Blob(["not a zip"])), /not a film backup/, "a non-zip is refused with a plain message");
  const { default: JSZip } = await import("jszip");
  const z = new JSZip(); z.file("film.json", JSON.stringify({ app: "other", scenes: [] }));
  await assert.rejects(async () => readBackup(await z.generateAsync({ type: "uint8array" })), /not a film backup/, "a zip from something else is refused");
})();

// ---- fade between scenes ----
{
  const tl0 = timeline([120, 120, 72], 0, 24);
  assert.deepEqual(tl0.starts, [0, 120, 240]); assert.equal(tl0.total, 312, "no fade: scenes just follow each other");
  const tl = timeline([120, 120, 72], 0.5, 24);
  assert.deepEqual(tl.overlaps, [12, 12]); assert.deepEqual(tl.starts, [0, 108, 216]); assert.equal(tl.total, 288, "a 0.5 s fade shortens the joined film by 0.5 s per join");
  const c = [120, 120, 72];
  assert.deepEqual(partsAt(tl, c, 0), [{ scene: 0, i: 0, alpha: 1 }]);
  assert.deepEqual(partsAt(tl, c, 107), [{ scene: 0, i: 107, alpha: 1 }], "just before the fade");
  const f = partsAt(tl, c, 108); assert.equal(f.length, 2); assert.equal(f[0].alpha, 1); assert.equal(f[1].scene, 1); assert.equal(f[1].i, 0); assert.ok(f[1].alpha > 0 && f[1].alpha < 0.1, "fade starts almost clear");
  const g = partsAt(tl, c, 119); assert.equal(g[1].i, 11); assert.ok(g[1].alpha > 0.9 && g[1].alpha < 1, "fade ends almost opaque");
  assert.deepEqual(partsAt(tl, c, 120), [{ scene: 1, i: 12, alpha: 1 }], "after the fade only the new scene");
  for (let k = 0; k < tl.total; k++) { const n = partsAt(tl, c, k).length; assert.ok(n === 1 || n === 2, `frame ${k} has 1 or 2 scenes`); }
  const short = timeline([10, 10], 2, 24);
  assert.equal(short.overlaps[0], 5, "the fade cannot be longer than half of the shorter scene"); assert.equal(short.total, 15);
  assert.equal(timeline([48], 1, 24).total, 48, "one scene has nothing to fade"); assert.equal(timeline([], 1, 24).total, 0);
  assert.equal(toBook({}).fade, 0.5, "default fade is half a second"); assert.equal(toBook({ fade: 9 }).fade, 2, "fade capped at 2 s"); assert.equal(toBook({ fade: "x" }).fade, 0.5);
}

filmAsync.then(() => console.log("animation tests passed"));

// ---- standard sizes and depth ----
filmAsync.then(async () => {
  let b = emptyBook();
  assert.deepEqual(b.sizes, {}, "a new film remembers no sizes");
  assert.equal(standardSize(b, "mika.png"), null, "nothing remembered yet");
  b = rememberSize(b, "mika.png", 0.28);
  assert.equal(standardSize(b, "mika.png"), 0.28, "size is remembered");
  assert.equal(rememberSize(b, "x.png", 5).sizes["x.png"], 0.8, "held to the slider range"); assert.equal(rememberSize(b, "x.png", 0).sizes["x.png"], 0.01);
  // size everywhere: every scene's copy of that cut-out changes, others stay
  let bk = addScene(addScene(emptyBook()));
  bk = { ...bk, scenes: bk.scenes.map((sc, i) => ({ ...sc, layers: [{ ...newLayer(`a${i}`, "mika.png"), height: 0.2 + i * 0.01 }, { ...newLayer(`b${i}`, "jun.png"), height: 0.3 }] })) };
  const all = sizeEverywhere(bk, "mika.png", 0.28);
  assert.ok(all.scenes.every((sc) => sc.layers[0].height === 0.28 && sc.layers[1].height === 0.3), "only that character changes, in every scene");
  assert.equal(all.sizes["mika.png"], 0.28, "and it becomes her standard size");
  assert.equal(bk.scenes[0].layers[0].height, 0.2, "the original book is not changed");
  // saved and reopened
  assert.equal(toBook({ scenes: [], sizes: { "mika.png": 0.28, bad: "x", "": 0.5, big: 9 } }).sizes["mika.png"], 0.28);
  assert.deepEqual(cleanSizes({ bad: "x", big: 9, tiny: -1 }), { big: 0.8, tiny: 0.01 }, "bad entries dropped, numbers held in range");
  assert.deepEqual(cleanSizes(null), {}); assert.deepEqual(toBook({ plate: { name: "r.png" }, layers: [] }).sizes, {}, "old films have no sizes");
  const back = await readBackup(await backupBlob({ ...emptyBook(), sizes: { "mika.png": 0.28 } }, "t"));
  assert.equal(back.sizes["mika.png"], 0.28, "standard sizes survive a backup file");
  // depth
  assert.ok(Math.abs(depthSize(0.245, 0.64, 0.36, 0.2) - 0.245 * (0.16 / 0.44)) < 1e-9, "farther up the picture means smaller");
  assert.equal(depthSize(0.2, 0.5, 0.5, 0.2), 0.2, "same place, same size");
  assert.ok(depthSize(0.2, 0.5, 0.8, 0.2) > 0.2, "coming down grows");
  const there = depthSize(0.25, 0.7, 0.4, 0.2), backDown = depthSize(there, 0.4, 0.7, 0.2);
  assert.ok(Math.abs(backDown - 0.25) < 1e-9, "up then back down returns to the same size");
  assert.ok(depthSize(0.25, 0.7, 0.2, 0.2) >= 0.01 && depthSize(0.25, 0.7, 0.1, 0.2) >= 0.01, "never vanishes or divides by zero at the horizon");
  assert.equal(depthSize(0.7, 0.4, 0.95, 0.2), 0.8, "capped at the biggest size");
  assert.equal(cleanFilm({ ...defaultFilm(), depth: true, horizon: 0.3 }).horizon, 0.3); assert.equal(cleanFilm({ ...defaultFilm(), horizon: 9 }).horizon, 0.6);
  assert.equal(cleanFilm(defaultFilm()).depth, false, "depth is off unless you turn it on");
  assert.equal(cleanFilm({ seconds: 5, pushIn: 0, fps: 24 }).horizon, 0.2, "old saved settings get the default horizon");
  console.log("sizes and depth tests passed");
});

// ---- main characters list ----
filmAsync.then(async () => {
  let b = emptyBook();
  assert.deepEqual(b.mains, [], "nobody is starred at first");
  b = toggleMain(b, "mika.png"); b = toggleMain(b, "jun.png");
  assert.deepEqual(b.mains, ["mika.png", "jun.png"], "starring adds in order");
  assert.deepEqual(toggleMain(b, "mika.png").mains, ["jun.png"], "starring again removes");
  assert.deepEqual(b.mains, ["mika.png", "jun.png"], "the earlier book is not changed");
  assert.deepEqual(cleanMains(["a.png", "a.png", "", 5, null, "b.png"]), ["a.png", "b.png"], "only real unique names kept");
  assert.deepEqual(cleanMains("junk"), []); assert.deepEqual(toBook({ plate: { name: "r.png" } }).mains, [], "old films have no stars");
  assert.deepEqual(toBook({ scenes: [], mains: ["x.png", 3] }).mains, ["x.png"]);
  const back = await readBackup(await backupBlob({ ...emptyBook(), mains: ["mika.png"] }, "t"));
  assert.deepEqual(back.mains, ["mika.png"], "stars survive a backup file");
  const bk = { ...emptyBook(), scenes: [{ ...emptyBook().scenes[0], layers: [{ ...newLayer("a", "mika.png"), altName: "mika-blink.png" }, newLayer("b", "jun.png")] }] };
  assert.deepEqual([...secondPictures(bk)], ["mika-blink.png"], "blink copies are found; empty names are ignored");
  console.log("main characters tests passed");
});

// ---- captions, copy characters ----
filmAsync.then(async () => {
  const c = cleanCaptions([{ text: "  Hello   world ", from: 1, to: 3 }, { text: "", from: 0, to: 1 }, { text: "late", from: 99, to: 120 }, { text: "x".repeat(300), from: -5, to: 0 }, "junk", null], 5);
  assert.equal(c.length, 3, "empty and junk captions are dropped");
  assert.deepEqual(c[0], { text: "Hello world", from: 1, to: 3 }, "spaces tidied");
  assert.ok(c[1].from <= 4.9 && c[1].to <= 5 && c[1].to > c[1].from, "times held inside the film, end after start");
  assert.equal(c[2].text.length, 140, "long text capped"); assert.equal(c[2].from, 0, "negative start becomes 0");
  assert.equal(cleanCaptions(Array.from({ length: 20 }, () => ({ text: "a", from: 0, to: 1 })), 5).length, 6, "at most 6 captions per scene");
  assert.deepEqual(cleanCaptions("nope", 5), []);
  const m = (x: string) => x.length * 10;
  assert.deepEqual(wrapCaption("one two three four", 90, m), ["one two", "three", "four"], "words are never split across lines");
  assert.deepEqual(wrapCaption("aa bb cc", 50, m), ["aa bb", "cc"], "wraps at the width");
  assert.deepEqual(wrapCaption("supercalifragilistic ok", 50, m), ["supercalifragilistic", "ok"], "a long word stays whole on its own line");
  assert.deepEqual(wrapCaption("   ", 50, m), []);
  const caps = [{ text: "A", from: 1, to: 2 }, { text: "B", from: 2, to: 3 }];
  assert.equal(captionAt(caps, 0.5), null, "nothing before it starts"); assert.equal(captionAt(caps, 1)?.text, "A"); assert.equal(captionAt(caps, 2)?.text, "B", "the next one takes over exactly at the end of the last");
  assert.ok((captionAt(caps, 1.075)?.alpha ?? 0) > 0.4 && (captionAt(caps, 1.075)?.alpha ?? 2) < 0.6, "fades in over 0.15 s"); assert.equal(captionAt(caps, 1.5)?.alpha, 1); assert.equal(captionAt(caps, 3), null);
  assert.ok(CAPTION_BOTTOM < 0.8, "captions sit above the phone-button zone");
  // copy characters from the previous scene
  let b = emptyBook();
  assert.equal(previousScene(b), null, "first scene has no previous"); assert.equal(copyCharactersFromPrevious(b), b, "nothing to copy on the first scene");
  b = { ...b, scenes: [{ ...b.scenes[0], layers: [{ ...newLayer("a", "mika.png"), x: 0.7, y: 0.76, height: 0.28, flip: true, slideTo: 0.9, altName: "mika-blink.png", blinkEvery: 3 }, { ...newLayer("b", "jun.png"), x: 0.4, y: 0.8, height: 0.27 }] }] };
  b = addScene(b);
  const cp = copyCharactersFromPrevious(b);
  const cur = currentScene(cp);
  assert.equal(cur.layers.length, 2, "both characters come across");
  assert.deepEqual(cur.layers.map((l) => [l.name, l.x, l.y, l.height, l.flip === true]), [["mika.png", 0.7, 0.76, 0.28, true], ["jun.png", 0.4, 0.8, 0.27, false]], "places, sizes and mirroring are kept");
  assert.equal(cur.layers[0].altName, "mika-blink.png", "blinks are kept"); assert.equal(cur.layers[0].slideTo, null, "slides are not copied");
  assert.ok(cur.layers.every((l) => !b.scenes[0].layers.some((o) => o.id === l.id)), "new ids, so the two scenes never share a character");
  assert.equal(cur.selected, cur.layers[0].id, "the first copied one is selected");
  cur.layers[0].x = 0.1; assert.equal(cp.scenes[0].layers[0].x, 0.7, "changing the copy leaves the original");
  assert.equal(copyCharactersFromPrevious(cp).scenes[1].layers.length, 2, "pressing it again adds nothing new (already there)");
  const full = { ...b, scenes: [b.scenes[0], { ...b.scenes[1], layers: Array.from({ length: 12 }, (_, i) => newLayer(`z${i}`, `z${i}.png`)) }] };
  assert.equal(copyCharactersFromPrevious(full), full, "the 12-character limit is kept");
  console.log("captions and copy tests passed");
});

// ---- title card and scene checker ----
filmAsync.then(async () => {
  const b0 = addScene(emptyBook());
  const tc = addTitleCard(b0, fakeFileOut("bg.png"));
  assert.equal(tc.scenes.length, 3, "one scene added"); assert.equal(tc.scenes[2].name, "Title card", "it goes last");
  assert.equal(tc.current, tc.scenes[2].id, "and becomes the current scene"); assert.equal(tc.scenes[2].plate?.name, "bg.png");
  assert.equal(tc.scenes[2].settings.seconds, 4); assert.equal(tc.scenes[2].settings.captions?.[0].text, TITLE_CARD_TEXT, "caption is ready to edit");
  assert.equal(tc.scenes[2].layers.length, 0, "no characters; the cover is added as a cut-out");
  const full = { ...b0, scenes: Array.from({ length: 40 }, (_, i) => ({ ...b0.scenes[0], id: `q${i}` })) };
  assert.equal(addTitleCard(full, fakeFileOut("bg.png")), full, "the 40-scene limit is kept");
  // checker
  const sc = (over: Record<string, unknown> = {}, layers: ReturnType<typeof newLayer>[] = []) => ({ ...emptyBook().scenes[0], plate: fakeFileOut("room.png"), layers, ...over });
  const L = (id: string, name: string, x: number, y: number, h: number) => ({ ...newLayer(id, name), x, y, height: h });
  assert.deepEqual(checkScene(sc({}, [L("a", "mika.png", 0.7, 0.75, 0.28), L("b", "jun.png", 0.3, 0.78, 0.27)]), ["mika.png", "jun.png"]), [], "a good scene has nothing to say");
  assert.ok(checkScene(emptyBook().scenes[0], []).some((m) => /No room picture/.test(m)) && checkScene(emptyBook().scenes[0], []).some((m) => /No characters/.test(m)), "empty scene is flagged");
  const low = checkScene(sc({}, [L("a", "jun.png", 0.5, 0.86, 0.27)]), ["jun.png"]);
  assert.ok(low.length === 1 && /bottom fifth/.test(low[0]) && /jun/.test(low[0]) && !/\.png/.test(low[0]), "feet in the caption zone, named without .png");
  assert.deepEqual(checkScene(sc({}, [L("a", "jun.png", 0.5, 0.8, 0.27)]), ["jun.png"]), [], "0.80 is fine");
  assert.ok(checkScene(sc({}, [L("a", "x.png", 0.5, 0.7, 0.2)]), []).some((m) => /not in the cut-out list/.test(m)), "missing cut-out picture");
  assert.ok(checkScene(sc({}, [{ ...L("a", "x.png", 0.5, 0.7, 0.2), altName: "xb.png" }]), ["x.png"]).some((m) => /second picture/.test(m)), "missing second picture");
  assert.ok(checkScene(sc({}, [L("a", "x.png", 0.02, 0.7, 0.2)]), ["x.png"]).some((m) => /very edge/.test(m)), "at the edge");
  assert.ok(checkScene(sc({}, [L("a", "x.png", 0.5, 0.7, 0.6)]), ["x.png"]).some((m) => /very large/.test(m)), "huge");
  assert.ok(checkScene(sc({}, [L("a", "x.png", 0.5, 0.7, 0.2), L("b", "y.png", 0.5, 0.7, 0.2)]), ["x.png", "y.png"]).some((m) => /same spot/.test(m)), "same spot");
  assert.ok(checkScene(sc({}, [L("a", "x.png", 0.5, 0.7, 0.25), L("b", "y.png", 0.55, 0.72, 0.25)]), ["x.png", "y.png"]).some((m) => /overlap/.test(m)), "overlapping");
  assert.deepEqual(checkScene(sc({}, [L("a", "x.png", 0.2, 0.7, 0.25), L("b", "y.png", 0.7, 0.72, 0.25)]), ["x.png", "y.png"]), [], "apart is fine");
  assert.ok(checkScene(sc({ settings: { ...defaultFilm(), seconds: 1 } }, [L("a", "x.png", 0.5, 0.7, 0.2)]), ["x.png"]).some((m) => /only 1 second long/.test(m)), "very short scene");
  const cap = checkScene(sc({ settings: { ...defaultFilm(), captions: [{ text: "one two three four five six seven eight nine ten", from: 0, to: 2 }] } }, [L("a", "x.png", 0.5, 0.7, 0.2)]), ["x.png"]);
  assert.ok(cap.some((m) => /too fast/.test(m)), "caption too fast to read");
  assert.ok(checkScene(sc({ settings: { ...defaultFilm(), seconds: 20, captions: [{ text: "x".repeat(100), from: 0, to: 20 }] } }, [L("a", "x.png", 0.5, 0.7, 0.2)]), ["x.png"]).some((m) => /is long/.test(m)), "long caption");
  console.log("title card and checker tests passed");
});

// ---- music mixer ----
{
  const src = [new Float32Array(100).fill(0.5)];
  const m = mixMusic(src, 100, 3, 0.6, 1, 0);
  assert.equal(m.channels.length, 2); assert.equal(m.channels[0].length, 300, "exactly the film length");
  assert.ok(Math.abs(m.channels[0][100] - 0.3) < 1e-6, "volume applied, loops past the end of a short file");
  assert.ok(m.channels[0][299] < 0.01 && m.channels[0][150] > 0.29, "fades out at the end only");
  assert.equal(m.channels[1][100], m.channels[0][100], "mono music plays on both sides");
  assert.equal(mixMusic([], 100, 2, 1).channels[0].length, 200, "empty music is silence of the right length");
  assert.ok(mixMusic(src, 100, 1, 5).channels[0].every((v) => v <= 1), "volume capped at 1");
  console.log("music mixer tests passed");
}

// ---- tilt ----
{
  const l = { ...newLayer("t", "a.png"), sway: 0, tilt: 20 };
  assert.equal(layerAt(l, 0, 5).rot, 20, "steady lean");
  assert.equal(layerAt({ ...l, tilt: undefined }, 0, 5).rot, 0, "older layers stay upright");
  console.log("tilt tests passed");
}

// ---- scene sounds, scene music, film mixer ----
(async () => {
  const sr = 100;
  const tone = (v: number, n: number) => [new Float32Array(n).fill(v)];
  // nothing to play
  assert.equal(mixFilm(sr, 5, null, [{ start: 0, seconds: 5, sounds: [] }]), null, "no sound gives null");
  // a sound lands at its start time, scaled by volume, rest silent
  let m = mixFilm(sr, 6, null, [{ start: 0, seconds: 3, sounds: [] }, { start: 3, seconds: 3, sounds: [{ channels: tone(0.5, 100), start: 1, volume: 1 }] }])!;
  assert.equal(m.channels[0].length, 600);
  assert.ok(m.channels[0][402] > 0.49 && m.channels[0][399] === 0 && m.channels[0][600 - 1] === 0, "sound starts 1 s into scene 2 (at 4 s)");
  assert.ok(m.channels[0][402] < 0.51 && m.channels[0][450] === 0.5, "volume 1 keeps level");
  // a long sound stops at the end of its scene instead of leaking into the next one
  m = mixFilm(sr, 10, null, [{ start: 0, seconds: 5, sounds: [{ channels: tone(0.5, 1000), start: 0.5, volume: 1 }] }, { start: 5, seconds: 5, sounds: [] }])!;
  assert.ok(m.channels[0][300] > 0.45, "sound plays inside its scene");
  assert.equal(m.channels[0][505], 0, "sound is silent once its scene has ended");
  assert.equal(m.channels[0][800], 0, "nothing leaks into scene 2");
  // sound running past the film end is cut, not an error
  m = mixFilm(sr, 2, null, [{ start: 0, seconds: 2, sounds: [{ channels: tone(0.2, 1000), start: 1.5, volume: 1 }] }])!;
  assert.equal(m.channels[0].length, 200);
  // volume above 1 is allowed up to 1.5 and the sum is clamped to 1
  m = mixFilm(sr, 2, null, [{ start: 0, seconds: 2, sounds: [{ channels: tone(0.9, 100), start: 0, volume: 5 }, { channels: tone(0.9, 100), start: 0, volume: 1 }] }])!;
  assert.ok(m.channels[0].every((v) => v <= 1 && v >= -1), "mix never clips past 1");
  // scene music replaces whole-film music during its scene
  m = mixFilm(sr, 10, { channels: tone(0.4, 1000), volume: 1 }, [{ start: 0, seconds: 5, sounds: [] }, { start: 5, seconds: 5, sounds: [], music: { channels: tone(0.8, 500), volume: 0.5 } }])!;
  assert.ok(m.channels[0][200] > 0.38, "whole-film music plays in scene 1");
  assert.ok(Math.abs(m.channels[0][700] - 0.4) < 0.02, "scene 2 hears only its own music (0.8 x 0.5)");
  // stereo, same on both sides for mono input
  assert.equal(m.channels[1][700], m.channels[0][700]);
  // book functions
  const f = (n: string) => new File([new Uint8Array(4)], n, { type: "audio/wav" });
  let b = emptyBook();
  b = addSound(b, f("a.wav"), "voice", 1.5); b = addSound(b, f("click.wav"), "effect", 2);
  let sc = currentScene(b);
  assert.equal(sc.sounds.length, 2); assert.equal(sc.sounds[0].name, "Voice 1"); assert.equal(sc.sounds[1].name, "Effect 1"); assert.equal(sc.sounds[0].start, 1.5);
  b = updateSound(b, sc.sounds[0].id, { start: -4, volume: 9, name: "x".repeat(99) });
  sc = currentScene(b);
  assert.equal(sc.sounds[0].start, 0, "start held at 0 or more"); assert.equal(sc.sounds[0].volume, 1.5, "volume held at 1.5"); assert.equal(sc.sounds[0].name.length, 40);
  for (let i = 0; i < 20; i++) b = addSound(b, f(`z${i}.wav`), "effect");
  assert.equal(currentScene(b).sounds.length, MAX_SOUNDS, "limit of sounds per scene");
  b = removeSound(b, currentScene(b).sounds[0].id);
  assert.equal(currentScene(b).sounds.length, MAX_SOUNDS - 1);
  b = setSceneMusic(b, { file: f("m.mp3"), volume: 9 });
  assert.equal(currentScene(b).music?.volume, 1, "scene music volume held at 1");
  const c = copyScene(b);
  assert.equal(currentScene(c).sounds.length, MAX_SOUNDS - 1, "a copied scene keeps its sounds"); assert.ok(currentScene(c).music);
  assert.equal(currentScene(b).id !== currentScene(c).id, true);
  // old saved books without sounds still load; junk is cleaned
  const old = toBook({ scenes: [{ id: "a", name: "A", layers: [] }] });
  assert.deepEqual(old.scenes[0].sounds, []); assert.equal(old.scenes[0].music, null);
  const junk = toBook({ scenes: [{ id: "a", name: "A", layers: [], sounds: [{ id: "q", file: { name: "k.wav" }, start: 9999, volume: -3, kind: "zzz" }, { file: null }, 7], music: { file: 5 } }] });
  assert.equal(junk.scenes[0].sounds.length, 1); assert.equal(junk.scenes[0].sounds[0].start, 600); assert.equal(junk.scenes[0].sounds[0].volume, 0); assert.equal(junk.scenes[0].sounds[0].kind, "voice"); assert.equal(junk.scenes[0].music, null);
  // backup round trip
  const back = await readBackup(await backupBlob(b, "t"));
  const bs = currentScene(back);
  assert.equal(bs.sounds.length, MAX_SOUNDS - 1, "backup keeps sounds"); assert.equal(bs.sounds[0].file.name.length > 0, true);
  assert.equal(bs.music?.file.name, "m.mp3"); assert.equal(bs.music?.volume, 1);
  console.log("scene sound tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
// swap a character's picture, and which scenes use which cut-out
(() => {
  const F = (n: string) => ({ name: n } as unknown as File);
  let b = emptyBook();
  b = { ...b, sprites: [F("mika-star.png"), F("mika-clean.png"), F("jun.png"), F("mika-blink.png")] };
  b = { ...b, scenes: [{ ...b.scenes[0], name: "Scene 1", layers: [{ ...newLayer("a", "mika-star.png"), x: 0.7, y: 0.66, height: 0.3, flip: true, tilt: 5, sway: 2, shadow: false, slideTo: 0.9, altName: "mika-blink.png", blinkEvery: 3 }, { ...newLayer("b", "jun.png"), x: 0.4 }] }] };
  b = addScene(b); b = renameScene(b, "Scene 2");
  b = { ...b, scenes: b.scenes.map((s, i) => (i === 1 ? { ...s, layers: [{ ...newLayer("c", "mika-star.png"), x: 0.2, y: 0.7, height: 0.34 }] } : s)) };
  const u = spriteUsage(b);
  assert.deepEqual(u.get("mika-star.png"), ["Scene 1", "Scene 2"], "star Mika is in both scenes");
  assert.deepEqual(u.get("mika-blink.png"), ["Scene 1"], "a second picture counts as used");
  assert.equal(u.get("mika-clean.png"), undefined, "an unused cut-out has no scenes");
  assert.equal(otherScenesUsing(b, "mika-star.png"), 1, "one other scene (the current one is scene 2, scene 1 is the other)");
  // swap in the current scene only
  const s1 = pickScene(b, b.scenes[0].id);
  const one = swapPicture(s1, "a", "mika-clean.png");
  const l = one.scenes[0].layers[0];
  assert.deepEqual([l.name, l.x, l.y, l.height, l.flip, l.tilt, l.sway, l.shadow, l.slideTo], ["mika-clean.png", 0.7, 0.66, 0.3, true, 5, 2, false, 0.9], "place, size, turn and shadow all stay");
  assert.equal(one.scenes[1].layers[0].name, "mika-star.png", "the other scene is untouched when not asked");
  assert.equal(one.scenes[0].layers[1].name, "jun.png", "other characters are untouched");
  // swap everywhere
  const all = swapPicture(s1, "a", "mika-clean.png", true);
  assert.equal(all.scenes[1].layers[0].name, "mika-clean.png", "the other scene follows");
  assert.deepEqual([all.scenes[1].layers[0].x, all.scenes[1].layers[0].y, all.scenes[1].layers[0].height], [0.2, 0.7, 0.34], "each scene keeps its own place and size");
  // refusing bad swaps
  assert.equal(swapPicture(s1, "a", "nope.png"), s1, "unknown picture: nothing changes");
  assert.equal(swapPicture(s1, "a", "mika-star.png"), s1, "same picture: nothing changes");
  assert.equal(swapPicture(s1, "zzz", "jun.png"), s1, "unknown character: nothing changes");
  // swapping to the character's own second picture clears the blink copy
  assert.equal(swapPicture(s1, "a", "mika-blink.png").scenes[0].layers[0].altName, "", "no blinking to itself");
  console.log("swap picture tests passed");
})();

// video AI pack text
(() => {
  assert.equal(prettyName("Mika_Reyes_walking_with_lantern_11.png"), "Mika Reyes walking with lantern", "number and extension dropped");
  assert.equal(prettyName("Lani Typing Her shoes Sprite S2.png"), "Lani Typing Her shoes", "Sprite and S2 dropped");
  assert.equal(packFolder(0, "Scene 11b"), "01-Scene-11b"); assert.equal(packFolder(11, "Scene: 12/d?"), "12-Scene-12d");
  const F = (n: string) => ({ name: n } as unknown as File);
  let b = emptyBook();
  b = { ...b, scenes: [{ ...b.scenes[0], name: "Scene 4", layers: [
    { ...newLayer("a", "Jun_Park_walking_11.png"), x: 0.7, height: 0.3, slideTo: 0.3 },
    { ...newLayer("b", "Mika_Reyes_11.png"), x: 0.2, height: 0.3 },
    { ...newLayer("c", "Blue_Button_Small_Prop.png"), x: 0.5, height: 0.06 }],
    sounds: [{ id: "s", name: "Voice 1", kind: "voice", file: F("hi.m4a"), start: 2.3, volume: 1 }] }] };
  const sc = b.scenes[0];
  const film = { ...defaultFilm(), seconds: 4, pushIn: 6, captions: [{ text: "Good morning, friends!", from: 0.3, to: 3 }] };
  const pr = packPrompt(sc, film);
  assert.ok(pr.includes("4 seconds") && pr.includes("9:16"), "length and shape");
  assert.ok(pr.includes("Jun Park walking walks slowly to the left"), "a sliding character walks the way it slides");
  assert.ok(pr.includes("Mika Reyes breathes gently"), "a still character breathes");
  assert.ok(pr.includes("Blue Button Small Prop stays completely still"), "small props stay still");
  assert.ok(pr.indexOf("Mika Reyes") < pr.indexOf("Jun Park") && pr.includes("slow push-in"), "left to right order, and the push-in");
  assert.ok(pr.includes("Do not add new characters") && pr.includes("No speech, no music"), "keeps the art and asks for no sound");
  assert.ok(packPrompt(sc, { ...film, pushIn: 0 }).includes("camera stays still"));
  const nt = packNotes(sc, film);
  assert.ok(nt.includes("Scene 4") && nt.includes("4 seconds") && nt.includes("0.3s to 3s: Good morning, friends!") && nt.includes("2.3s: Voice 1 (voice), file hi.m4a"), "notes list length, captions and sounds");
  assert.ok(packPrompt({ ...sc, layers: [] }, film).includes("Gentle motion only"), "an empty scene still gets a prompt");
  console.log("video pack tests passed");
})();
