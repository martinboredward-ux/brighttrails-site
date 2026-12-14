import type { Config } from "@netlify/functions";
import Anthropic from "@anthropic-ai/sdk";
import { checkAuth, getRole } from "../lib/studio-auth.ts";
import { ID_RE, animStore, getProject, jobKey, type AnimJob } from "../lib/animation-store.ts";
import { getUsage, logUsage } from "../lib/studio-settings.ts";
import { parseBreakdown, type AnimProject } from "../../studio-app/src/animation/model.ts";

// Background function (15-minute limit): breaks a saved script into a shot list with Claude.
// The browser saves the project first, starts this, then polls /api/studio/animation/job/:id.
export const config: Config = {};

const MODEL = "claude-sonnet-5-5";
const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);
/** Most breakdowns the guest login may run per day (UTC). Set ANIM_GUEST_PER_DAY in Netlify to change it. */
const guestCap = () => { const n = Number(process.env.ANIM_GUEST_PER_DAY); return Number.isFinite(n) && n >= 0 ? Math.round(n) : 15; };

export function breakdownPrompt(p: AnimProject, maxShots: number): { system: string; user: string } {
  const covered = p.shots.slice(-30).map((s, i) => `${p.shots.length - Math.min(30, p.shots.length) + i + 1}. [${clip(s.scene, 60)}] ${clip(s.title || s.action, 90)}`).join("\n");
  const cast = p.characters.map((c) => `- ${c.name}: ${clip(c.look, 200) || "(no look yet)"}`).join("\n");
  const places = p.locations.map((c) => `- ${c.name}: ${clip(c.look, 200) || "(no look yet)"}`).join("\n");
  const system = `You are a storyboard artist and assistant director. You turn a film script into a shot list for a cheap first-draft film made mostly of still pictures, with only a few short video clips.

Rules:
- Stay faithful to the script. Do not invent plot, characters or dialogue.
- Return at most ${maxShots} shots. Prefer fewer, longer, simpler shots over many tiny ones.
- Each shot is ONE moment that a single picture can show. "action" describes what the picture shows (who, where, doing what, expression, light), in plain visual language, 1 to 3 sentences. No camera jargon inside "action".
- "camera" is plain language: "wide, low angle", "close-up on her hands", "slow push-in".
- "seconds" is 2 to 8. Dialogue-heavy shots can be longer; reaction shots shorter.
- "kind" is "hero" only when real movement is the point of the shot (about one shot in four at most). Everything else is "filler" (a still picture that gets a slow pan or zoom in the editor).
- "scene" is the scene name from the script (for example "INT. LIGHTHOUSE - NIGHT"); keep it identical for every shot in that scene.
- "characters" lists character names exactly as in the cast list below when they exist; add new names only for people who really appear.
- Each new character or location needs a "look": a concrete visual description (age, build, hair, clothes, one distinctive item; for places, key objects and light). Visual facts only, no backstory. Reuse the same wording every time.
- "style.look" is ONE paragraph that fixes the visual style for every picture (medium, palette, lighting, lens feel). "style.negative" is a short list of things to avoid. Only give these if the project has no style yet.
- "dialogue" is the spoken line(s) in this shot, copied from the script, or "".
Answer with a single JSON object and nothing else:
{"title":"","logline":"","style":{"look":"","negative":""},"characters":[{"name":"","look":""}],"locations":[{"name":"","look":""}],"shots":[{"scene":"","title":"","action":"","camera":"","seconds":4,"characters":[""],"location":"","kind":"filler","dialogue":""}]}`;
  const user = `PROJECT: ${clip(p.title, 120)}
${p.logline ? `LOGLINE: ${clip(p.logline, 300)}\n` : ""}${p.style.look.trim() ? `STYLE ALREADY SET (do not change it): ${clip(p.style.look, 800)}\n` : "STYLE: not set yet, please propose it.\n"}
CAST SO FAR:
${cast || "(none)"}

PLACES SO FAR:
${places || "(none)"}

${p.shots.length ? `SHOTS THAT ALREADY EXIST (${p.shots.length}). Continue AFTER the last one; do not repeat or redo them:\n${covered}` : "No shots exist yet. Start at the beginning of the script."}

SCRIPT:
${clip(p.script, 40000)}`;
  return { system, user };
}

export default async (req: Request): Promise<Response | void> => {
  const denied = checkAuth(req);
  if (denied) return denied;
  const role = getRole(req) === "guest" ? "guest" : "owner";
  const b = (await req.json().catch(() => ({}))) as { jobId?: string; projectId?: string; maxShots?: number };
  const jobId = String(b.jobId ?? "");
  const projectId = String(b.projectId ?? "");
  if (!ID_RE.test(jobId) || !ID_RE.test(projectId)) return;
  const store = animStore();
  const write = (j: Partial<AnimJob>) => store.setJSON(jobKey(jobId), { role, projectId, startedAt: new Date().toISOString(), ...j }).catch(() => {});
  await write({ status: "running" });
  try {
    const project = await getProject(projectId);
    if (!project || (role === "guest" && project.owner !== "guest")) { await write({ status: "error", error: "Project not found." }); return; }
    if (project.script.trim().length < 40) { await write({ status: "error", error: "Paste the script first (the project has almost no script text saved)." }); return; }
    if (role === "guest") {
      const used = (await getUsage()).byKey["anim:guest"] ?? 0;
      if (used >= guestCap()) { await write({ status: "error", error: `Today's limit of ${guestCap()} AI breakdowns is used up. It resets at midnight UTC. The free split by scene headings still works.` }); return; }
    }
    const maxShots = Math.min(40, Math.max(1, Math.round(Number(b.maxShots) || 12)));
    const { system, user } = breakdownPrompt(project, maxShots);
    await logUsage(role === "guest" ? "anim:guest" : "anim:owner");
    await logUsage(`text:${MODEL}:animation_breakdown`);
    const client = new Anthropic();
    const params = { model: MODEL, max_tokens: 16000, system, messages: [{ role: "user" as const, content: user }] };
    // Thinking is turned off so it cannot use up the answer budget; if the model rejects that setting, ask again without it.
    const msg = await client.messages.create({ ...params, thinking: { type: "disabled" } }).catch((e) => {
      if (/thinking/i.test(String(e?.message ?? e))) return client.messages.create({ ...params, output_config: { effort: "low" } });
      throw e;
    });
    const answer = msg.content.map((c) => (c.type === "text" ? c.text : "")).join("").trim();
    if (!answer) throw new Error(msg.stop_reason === "max_tokens" ? "The answer ran out of room. Ask for fewer shots (try 8)." : "No answer came back. Try again.");
    const result = parseBreakdown(answer, maxShots);
    await write({ status: "done", result });
  } catch (e) {
    await write({ status: "error", error: e instanceof Error ? e.message : String(e) });
  }
};
