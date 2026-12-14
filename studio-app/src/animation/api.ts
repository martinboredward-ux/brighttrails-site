import { AuthError, call, getPassword } from "../api";
import type { AnimProject, BreakdownResult } from "./model";

export const listAnim = () => call<{ role: "owner" | "guest"; projects: AnimProject[] }>("/api/studio/animation");
export const getAnim = (id: string) => call<{ project: AnimProject }>(`/api/studio/animation/${id}`).then((r) => r.project);
export const createAnim = (title: string) => call<{ project: AnimProject }>("/api/studio/animation", { method: "POST", body: JSON.stringify({ title }) }).then((r) => r.project);
export const removeAnim = (id: string) => call<{ ok: boolean }>(`/api/studio/animation/${id}`, { method: "DELETE" });

export interface AnimVerify { shots: number; characters: number; locations: number; scriptLength: number }
export const saveAnim = (p: AnimProject) =>
  call<{ project: { id: string; updatedAt: string }; verify: AnimVerify }>(`/api/studio/animation/${p.id}`, { method: "PUT", body: JSON.stringify(p) });

/** Asks Claude to break the saved script into shots. Starts a background job and polls it (up to 6 minutes). */
export async function runBreakdown(projectId: string, maxShots: number, onTick?: (seconds: number) => void): Promise<BreakdownResult> {
  const jobId = crypto.randomUUID();
  const res = await fetch("/.netlify/functions/studio-animation-background", {
    method: "POST",
    headers: { "content-type": "application/json", "x-studio-password": getPassword() },
    body: JSON.stringify({ jobId, projectId, maxShots }),
  });
  if (res.status === 401) throw new AuthError("Wrong password");
  if (!res.ok && res.status !== 202) throw new Error(`Could not start the breakdown (${res.status})`);
  const started = Date.now();
  let misses = 0;
  while (Date.now() - started < 6 * 60_000) {
    await new Promise((r) => setTimeout(r, 2500));
    onTick?.(Math.round((Date.now() - started) / 1000));
    try {
      const r = await call<{ status: string; result?: BreakdownResult; error?: string }>(`/api/studio/animation/job/${jobId}`);
      misses = 0;
      if (r.status === "error") throw new Error(r.error || "The breakdown failed.");
      if (r.status === "done" && r.result) return r.result;
    } catch (e) {
      if (e instanceof AuthError || (e instanceof Error && !/connection|network|fetch|failed to/i.test(e.message))) throw e;
      if (++misses > 6) throw e;
    }
  }
  throw new Error("The breakdown is taking too long. Try again with fewer shots.");
}
