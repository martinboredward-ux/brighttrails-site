import { getStore } from "@netlify/blobs";
import { cleanProject, newProject, type AnimProject, type BreakdownResult } from "../../studio-app/src/animation/model.ts";

/** Animation Studio keeps its own store, apart from the books. */
export const animStore = () => getStore({ name: "studio-animation", consistency: "strong" });

export const ID_RE = /^[0-9a-f-]{36}$/;
const key = (id: string) => `projects/${id}`;

export async function getProject(id: string): Promise<AnimProject | null> {
  if (!ID_RE.test(id)) return null;
  const raw = await animStore().get(key(id), { type: "json" }).catch(() => null);
  return raw ? { ...cleanProject(raw, undefined), id, createdAt: String((raw as AnimProject).createdAt ?? ""), updatedAt: String((raw as AnimProject).updatedAt ?? "") } : null;
}

export async function listProjects(): Promise<AnimProject[]> {
  const store = animStore();
  const { blobs } = await store.list({ prefix: "projects/" });
  const all = await Promise.all(blobs.map((b) => getProject(b.key.slice("projects/".length))));
  return all.filter((p): p is AnimProject => !!p).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function putProject(p: AnimProject): Promise<void> {
  await animStore().setJSON(key(p.id), p);
}

export async function deleteProject(id: string): Promise<void> {
  if (ID_RE.test(id)) await animStore().delete(key(id));
}

export { newProject, cleanProject };

/** A background job's progress and answer, polled by the browser. */
export interface AnimJob { status: "running" | "done" | "error"; role: "owner" | "guest"; projectId: string; result?: BreakdownResult; error?: string; startedAt: string }
export const jobKey = (id: string) => `jobs/${id}`;
