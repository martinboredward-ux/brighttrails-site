// Tests the REAL background function's paths that need no AI: auth, empty script, guest daily cap, and the prompt it would send.
// Run: cd studio-app/e2e && node --import ./register.mjs --experimental-strip-types anim-bg-test.mjs
import assert from "node:assert/strict";
process.env.APP_PASSWORD = "test";
process.env.GUEST_PASSWORD = "guestpw";
process.env.ANIM_GUEST_PER_DAY = "0";
const R = "/home/claude/brighttrails-site";
const bg = await import(`${R}/netlify/functions/studio-animation-background.ts`);
const store = await import(`${R}/netlify/lib/animation-store.ts`);
const { newProject, cleanProject } = await import(`${R}/studio-app/src/animation/model.ts`);

const req = (pw, body) => new Request("http://x/.netlify/functions/studio-animation-background", { method: "POST", headers: { "x-studio-password": pw, "content-type": "application/json" }, body: JSON.stringify(body) });
const job = async (id) => store.animStore().get(store.jobKey(id), { type: "json" });
const uuid = () => crypto.randomUUID();

// wrong password: refused, nothing written
let r = await bg.default(req("wrong", { jobId: uuid(), projectId: uuid() }));
assert.equal(r.status, 401);

// a project with almost no script: a plain error, no AI call
const owner = newProject({ title: "Owner film" });
await store.putProject({ ...owner, script: "too short" });
let jid = uuid();
await bg.default(req("test", { jobId: jid, projectId: owner.id }));
let j = await job(jid);
assert.equal(j.status, "error");
assert.match(j.error, /Paste the script first/);

// the guest login cannot run a breakdown on the owner's film (it looks like it does not exist)
await store.putProject({ ...owner, script: "x".repeat(200) });
jid = uuid();
await bg.default(req("guestpw", { jobId: jid, projectId: owner.id }));
j = await job(jid);
assert.equal(j.status, "error");
assert.match(j.error, /not found/i);

// the guest's own film: daily cap of 0 stops it before any AI call, and says so plainly
const mine = newProject({ title: "Andre film", owner: "guest" });
await store.putProject({ ...mine, script: "INT. ROOM - DAY\n\n" + "A long scene. ".repeat(20) });
jid = uuid();
await bg.default(req("guestpw", { jobId: jid, projectId: mine.id }));
j = await job(jid);
assert.equal(j.status, "error");
assert.match(j.error, /limit of 0 AI breakdowns/);
assert.match(j.error, /free split/);

// bad ids are ignored silently
assert.equal(await bg.default(req("test", { jobId: "nope", projectId: "nope" })), undefined);

// the prompt: continues after existing shots, shows cast and the script, and caps the shot count
const p = cleanProject({
  title: "Lighthouse", style: { look: "Soft watercolor" }, script: "INT. LIGHTHOUSE - NIGHT\nMara winds the lamp.",
  characters: [{ id: "m", name: "Mara", look: "red coat" }], shots: [{ scene: "INT. LIGHTHOUSE - NIGHT", title: "Opening", action: "Mara arrives" }],
});
const { system, user } = bg.breakdownPrompt(p, 9);
assert.match(system, /at most 9 shots/);
assert.match(system, /single JSON object/);
assert.match(user, /STYLE ALREADY SET/);
assert.match(user, /Mara: red coat/);
assert.match(user, /SHOTS THAT ALREADY EXIST \(1\)/);
assert.match(user, /Opening/);
assert.match(user, /Mara winds the lamp/);
const fresh = bg.breakdownPrompt(cleanProject({ title: "New", script: "x" }), 5).user;
assert.match(fresh, /Start at the beginning of the script/);
assert.match(fresh, /not set yet, please propose it/);

console.log("animation background tests passed");
