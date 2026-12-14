import type { Config } from "@netlify/functions";
import { checkAuth, getRole, json } from "../lib/studio-auth.ts";
import { ID_RE, animStore, cleanProject, deleteProject, getProject, jobKey, listProjects, newProject, putProject, type AnimJob } from "../lib/animation-store.ts";
import type { AnimProject } from "../../studio-app/src/animation/model.ts";

export const config: Config = { path: ["/api/studio/animation", "/api/studio/animation/*"] };

/** Animation Studio projects. The owner sees every project; the guest login sees only the ones it made. */
export default async (req: Request): Promise<Response> => {
  const denied = checkAuth(req);
  if (denied) return denied;
  const role = getRole(req) === "guest" ? "guest" : "owner";
  const guest = role === "guest";
  const visible = (p: AnimProject | null): p is AnimProject => !!p && (!guest || p.owner === "guest");
  const parts = new URL(req.url).pathname.split("/").filter(Boolean); // api / studio / animation / :id | job / :jobId
  const id = parts[3] ? decodeURIComponent(parts[3]) : "";

  try {
    if (req.method === "GET") {
      if (id === "job") {
        const jobId = parts[4] ?? "";
        if (!ID_RE.test(jobId)) return json({ error: "Bad id" }, 400);
        const job = (await animStore().get(jobKey(jobId), { type: "json" }).catch(() => null)) as AnimJob | null;
        if (!job) return json({ status: "running" });
        if (guest && job.role !== "guest") return json({ error: "Not found" }, 404);
        return json({ status: job.status, result: job.result, error: job.error });
      }
      if (!id) return json({ role, projects: (await listProjects()).filter(visible) });
      const p = await getProject(id);
      return visible(p) ? json({ project: p }) : json({ error: "Not found" }, 404);
    }

    if (req.method === "POST" && !id) {
      const body = (await req.json().catch(() => ({}))) as { title?: unknown };
      const p = newProject({ title: String(body.title ?? "").trim().slice(0, 120) || undefined, owner: guest ? "guest" : undefined });
      await putProject(p);
      return json({ project: p }, 201);
    }

    if (req.method === "PUT" && id) {
      const current = await getProject(id);
      if (!visible(current)) return json({ error: "Not found" }, 404);
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      // Never let a browser change who owns the project, its id or its creation date.
      const next: AnimProject = { ...cleanProject({ ...body, id: current.id, owner: current.owner }, current), id: current.id, createdAt: current.createdAt, updatedAt: new Date().toISOString() };
      if (!current.owner) delete next.owner;
      const bytes = JSON.stringify(next).length;
      if (bytes > 5_000_000) return json({ error: `SAVE REFUSED: the project would be ${(bytes / 1_000_000).toFixed(1)} MB, over the safe limit of 5 MB.` }, 413);
      await putProject(next);
      const stored = (await getProject(id)) ?? next;
      // Report what the server actually kept so the browser can prove the save was complete.
      return json({ project: { id: stored.id, updatedAt: stored.updatedAt }, verify: { shots: stored.shots.length, characters: stored.characters.length, locations: stored.locations.length, scriptLength: stored.script.length } });
    }

    if (req.method === "DELETE" && id) {
      if (!visible(await getProject(id))) return json({ error: "Not found" }, 404);
      await deleteProject(id);
      return json({ ok: true });
    }

    return json({ error: "Method not allowed" }, 405);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
};
