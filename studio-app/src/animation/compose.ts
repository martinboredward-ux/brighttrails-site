// Animation Studio: prompt building, cost tracking, checks and exports. Pure functions, no network.
import type { AnimProject, Shot } from "./model";

const clean = (s: string) => s.trim();

/** The picture prompt for a shot. A hand-edited prompt on the shot always wins; otherwise it is built from the style, cast, place and shot. */
export function composeImagePrompt(p: AnimProject, s: Shot): string {
  if (clean(s.imagePrompt)) return clean(s.imagePrompt);
  const cast = s.characterIds.map((id) => p.characters.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c);
  const place = p.locations.find((l) => l.id === s.locationId);
  const things = (s.propIds ?? []).map((id) => p.props.find((x) => x.id === id)).filter((x): x is NonNullable<typeof x> => !!x);
  const lines: string[] = [];
  lines.push(clean(s.action) || "(describe what happens in this shot)");
  if (cast.length) lines.push(`Characters: ${cast.map((c) => (clean(c.look) ? `${c.name} (${clean(c.look)})` : c.name)).join("; ")}.`);
  if (place) lines.push(`Location: ${place.name}${clean(place.look) ? ` (${clean(place.look)})` : ""}.`);
  if (things.length) lines.push(`Props: ${things.map((x) => (clean(x.look) ? `${x.name} (${clean(x.look)})` : x.name)).join("; ")}.`);
  if (clean(s.camera)) lines.push(`Camera: ${clean(s.camera)}.`);
  if (clean(p.style.look)) lines.push(`Style: ${clean(p.style.look)}`);
  lines.push(`Frame: ${p.style.aspect} cinematic still of a single moment. No text, captions or watermarks.${cast.length ? " Keep each character looking exactly like their reference picture if one is attached." : ""}`);
  if (clean(p.style.negative)) lines.push(`Avoid: ${clean(p.style.negative)}`);
  return lines.join("\n");
}

/** The video prompt for a hero shot, used with the approved still as the start frame. */
export function composeMotionPrompt(p: AnimProject, s: Shot): string {
  if (clean(s.motionPrompt)) return clean(s.motionPrompt);
  return [
    `Animate this approved still as a ${s.seconds}-second shot.`,
    `Motion: ${clean(s.action) || "(describe the movement)"}`,
    `Camera: ${clean(s.camera) || "a slow, steady push-in"}.`,
    "Keep every character's face, clothes and the whole visual style identical to the still. No new characters, no text.",
    clean(p.style.look) ? `Style: ${clean(p.style.look)}` : "",
  ].filter(Boolean).join("\n");
}

/** A prompt for making the reference picture of one character or place (done once, then reused). */
export function composeCastPrompt(p: AnimProject, kind: "character" | "place" | "prop", name: string, look: string): string {
  const style = clean(p.style.look) ? ` Style: ${clean(p.style.look)}` : "";
  if (kind === "prop") return `Prop reference sheet of "${name}"${clean(look) ? `: ${clean(look)}` : ""}. The object alone on a plain light background: front, three-quarter, side and one close-up of its key detail, same size and colors in every view. No people, no text or labels.${style}`;
  return kind === "character"
    ? `Character reference sheet of ${name}${clean(look) ? `: ${clean(look)}` : ""}. Three views on one plain light background: front, three-quarter and side, full body, neutral standing pose, same outfit in all three. No text or labels.${style}`
    : `Establishing picture of the location "${name}"${clean(look) ? `: ${clean(look)}` : ""}. Empty of people, wide view, clear lighting. No text or labels.${style}`;
}

/** Fill-in template and a worked sample for writing a character's look (shown as help in the Cast tab). */
export const CHARACTER_TEMPLATE = "[Name], [age], [build], [hair: colour and style], [face: one or two marks], wearing [outfit with colours], [one distinctive prop or mark].";
export const CHARACTER_SAMPLE = {
  name: "Mara",
  look: "Mara, 34, slim and tall, shoulder-length black hair tied back, a small scar over the left eyebrow, wearing a faded red canvas jacket over a grey shirt, dark green trousers and worn brown boots, carrying a brass pocket compass on a cord around her neck.",
};

/** Paste once at the start of an OpenArt chat (Claude or ChatGPT with the OpenArt connector) so drafts stay cheap. */
export const OPENART_DRAFT_INSTRUCTION = [
  "For every image I ask for in this chat, use OpenArt with the lowest resolution available (about 480p, the smallest size that still shows the composition) and the cheapest suitable model.",
  "Make 1 image per request, never a batch, and do not retry on your own: if a result is wrong, tell me and wait.",
  "Only use a higher resolution or a better model for a request where I write the word FINAL.",
].join(" ");

// ---- attempts and money ----
export const imageCap = (p: AnimProject, s: Shot) => p.budget.maxImageAttempts + s.extraImageAttempts;
export const videoCap = (p: AnimProject, s: Shot) => p.budget.maxVideoAttempts + s.extraVideoAttempts;
export const shotCost = (p: AnimProject, s: Shot) => s.imageAttempts * p.budget.imageCost + (s.kind === "hero" ? s.videoAttempts * p.budget.videoCostPerSec * s.seconds : 0);
export const totalSpent = (p: AnimProject) => p.shots.reduce((n, s) => n + shotCost(p, s), 0);
/** What the project would cost if every shot used every attempt it is allowed. */
export const worstCase = (p: AnimProject) => p.shots.reduce((n, s) => n + imageCap(p, s) * p.budget.imageCost + (s.kind === "hero" ? videoCap(p, s) * p.budget.videoCostPerSec * s.seconds : 0), 0);
export const runtime = (p: AnimProject) => p.shots.reduce((n, s) => n + s.seconds, 0);
export const heroSeconds = (p: AnimProject) => p.shots.filter((s) => s.kind === "hero").reduce((n, s) => n + s.seconds, 0);
export const money = (p: AnimProject, n: number) => `${p.budget.unit === "USD" ? "$" : ""}${n.toFixed(n < 10 ? 2 : 1)}${p.budget.unit === "USD" ? "" : ` ${p.budget.unit}`}`;
export const timecode = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
export const startTimes = (p: AnimProject) => { let t = 0; return p.shots.map((s) => { const at = t; t += s.seconds; return at; }); };

// ---- checks ----
export interface Check { level: "error" | "warn"; text: string; shotId?: string }

export function runChecks(p: AnimProject): Check[] {
  const out: Check[] = [];
  if (!p.shots.length) return [{ level: "warn", text: "There are no shots yet. Break the script into shots first." }];
  const done = (s: Shot) => s.status === "approved" || s.status === "locked";
  const used = new Set(p.shots.flatMap((s) => s.characterIds));
  p.characters.filter((c) => used.has(c.id) && !clean(c.look)).forEach((c) => out.push({ level: "warn", text: `${c.name} appears in shots but has no look description, so faces will drift between pictures.` }));
  p.shots.forEach((s, i) => {
    const n = `Shot ${i + 1}${s.title ? ` (${s.title})` : ""}`;
    if (!clean(s.action) && !clean(s.imagePrompt)) out.push({ level: "error", text: `${n} has no description, so there is nothing to generate.`, shotId: s.id });
    if (!clean(s.scene)) out.push({ level: "warn", text: `${n} has no scene name.`, shotId: s.id });
    const mentioned = p.characters.filter((c) => c.name.length > 2 && !s.characterIds.includes(c.id) && new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(s.action));
    if (mentioned.length) out.push({ level: "warn", text: `${n} mentions ${mentioned.map((c) => c.name).join(", ")} but ${mentioned.length > 1 ? "they are" : "they are"} not tagged, so the look will not be added to the prompt.`, shotId: s.id });
    if (s.imageAttempts >= imageCap(p, s) && !done(s)) out.push({ level: "warn", text: `${n} used all ${imageCap(p, s)} picture attempts. Pick the best one, or change the prompt before trying again.`, shotId: s.id });
    if (s.kind === "hero") {
      if (s.seconds > 8) out.push({ level: "warn", text: `${n} is a ${s.seconds}-second video clip. Clips over about 8 seconds cost more and drift more. Consider splitting it.`, shotId: s.id });
      if (s.videoAttempts > 0 && !done(s)) out.push({ level: "warn", text: `${n} has video attempts but its still is not approved yet. Approve the still first so you do not pay to animate a picture you will change.`, shotId: s.id });
      if (s.videoAttempts >= videoCap(p, s) && !s.videoDone) out.push({ level: "warn", text: `${n} used all ${videoCap(p, s)} video attempts without an approved clip. Use a still with a slow zoom instead, or change the motion prompt.`, shotId: s.id });
    }
  });
  const heroShare = p.shots.filter((s) => s.kind === "hero").length / p.shots.length;
  if (p.shots.length >= 6 && heroShare > 0.35) out.push({ level: "warn", text: `${Math.round(heroShare * 100)}% of the shots are hero (video) shots. Video is the expensive part: keep it to the shots that really need motion, about a quarter.` });
  const spent = totalSpent(p);
  if (p.budget.total > 0) {
    if (spent > p.budget.total) out.push({ level: "error", text: `Spent ${money(p, spent)}, over the ${money(p, p.budget.total)} budget.` });
    else if (spent > p.budget.total * 0.8) out.push({ level: "warn", text: `Spent ${money(p, spent)} of ${money(p, p.budget.total)} (over 80%).` });
    const worst = worstCase(p);
    if (worst > p.budget.total && spent <= p.budget.total) out.push({ level: "warn", text: `If every shot used every attempt it is allowed, it would cost ${money(p, worst)}, more than the ${money(p, p.budget.total)} budget. Lower the attempt caps or the hero shots.` });
  }
  const rt = runtime(p);
  if (rt > p.budget.targetSeconds * 1.1) out.push({ level: "warn", text: `The shots add up to ${timecode(rt)}, over the ${timecode(p.budget.targetSeconds)} target.` });
  return out;
}

// ---- workflow progress ----
export interface Step { id: string; label: string; done: boolean; detail: string; manual?: boolean }

export function workflow(p: AnimProject): Step[] {
  const total = p.shots.length;
  const stills = p.shots.filter((s) => s.status === "approved" || s.status === "locked").length;
  const heroes = p.shots.filter((s) => s.kind === "hero");
  const clips = heroes.filter((s) => s.videoDone).length;
  const castReady = p.characters.length > 0 && p.characters.every((c) => clean(c.look));
  return [
    { id: "script", label: "Script in", done: clean(p.script).length > 50, detail: `${p.script.length.toLocaleString()} characters` },
    { id: "style", label: "Style and cast set", done: !!clean(p.style.look) && castReady, detail: clean(p.style.look) ? `${p.characters.length} characters, ${p.locations.length} places` : "Write the style paragraph" },
    { id: "shots", label: "Shot list built", done: total > 0 && p.shots.every((s) => clean(s.action)), detail: `${total} shots, ${timecode(runtime(p))}` },
    { id: "stills", label: "Stills approved", done: total > 0 && stills === total, detail: `${stills} of ${total}` },
    { id: "animatic", label: "Animatic reviewed", done: !!p.ticks.animatic, detail: "Stills + scratch audio cut together, pacing checked", manual: true },
    { id: "clips", label: "Hero clips approved", done: heroes.length > 0 && clips === heroes.length, detail: `${clips} of ${heroes.length}` },
    { id: "audio", label: "Voice and music", done: !!p.ticks.audio, detail: "Dialogue, music and sound effects", manual: true },
    { id: "assembled", label: "Assembled and exported", done: !!p.ticks.assembled, detail: "Final edit, draft quality", manual: true },
  ];
}

// ---- exports ----
const csvCell = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export function shotCsv(p: AnimProject): string {
  const head = ["shot", "scene", "title", "kind", "status", "seconds", "start", "characters", "location", "camera", "action", "dialogue", "image_attempts", "video_attempts", "spent"];
  const at = startTimes(p);
  const rows = p.shots.map((s, i) => [
    i + 1, s.scene, s.title, s.kind, s.status, s.seconds, timecode(at[i]),
    s.characterIds.map((id) => p.characters.find((c) => c.id === id)?.name ?? "").filter(Boolean).join("; "), p.locations.find((l) => l.id === s.locationId)?.name ?? "",
    s.camera, s.action, s.dialogue, s.imageAttempts, s.videoAttempts, shotCost(p, s).toFixed(2),
  ]);
  return "﻿" + [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

const fence = (t: string) => "```\n" + t + "\n```";

/** Every prompt in order, grouped by scene, ready to copy one at a time. `only` limits it to some shot ids. */
export function promptSheet(p: AnimProject, only?: Set<string>): string {
  const out: string[] = [`# ${p.title}: prompt sheet`, ""];
  if (p.logline) out.push(p.logline, "");
  if (clean(p.style.look)) out.push("## Style", "", clean(p.style.look), "");
  if (p.props.length) out.push("## Props", "", ...p.props.map((c) => `- **${c.name}**: ${clean(c.look) || "(no description yet)"}`), "");
  if (p.characters.length) out.push("## Cast", "", ...p.characters.map((c) => `- **${c.name}**: ${clean(c.look) || "(no look yet)"}`), "");
  if (p.locations.length) out.push("## Places", "", ...p.locations.map((c) => `- **${c.name}**: ${clean(c.look) || "(no look yet)"}`), "");
  let scene = "\u0000";
  p.shots.forEach((s, i) => {
    if (only && !only.has(s.id)) return;
    if (s.scene !== scene) { scene = s.scene; out.push(`## Scene: ${scene || "(no scene name)"}`, ""); }
    out.push(`### Shot ${i + 1}${s.title ? `: ${s.title}` : ""} (${s.kind}, ${s.seconds}s, ${s.status})`, "", "Picture prompt:", fence(composeImagePrompt(p, s)), "");
    if (s.kind === "hero") out.push("Video prompt (use the approved still as the start frame):", fence(composeMotionPrompt(p, s)), "");
    if (clean(s.dialogue)) out.push("Dialogue:", fence(clean(s.dialogue)), "");
  });
  return out.join("\n");
}

/** Just the picture prompts for one scene (or all), separated by blank lines with a number each, for pasting into ChatGPT one by one. */
export function scenePrompts(p: AnimProject, scene?: string): string {
  return p.shots.map((s, i) => ({ s, i })).filter(({ s }) => scene === undefined || s.scene === scene)
    .map(({ s, i }) => `SHOT ${i + 1}${s.title ? ` - ${s.title}` : ""}\n${composeImagePrompt(p, s)}`).join("\n\n---\n\n");
}
