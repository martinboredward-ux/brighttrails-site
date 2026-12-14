import { useCallback, useEffect, useRef, useState } from "react";
import { AuthError } from "../api";
import { createAnim, getAnim, listAnim, removeAnim, saveAnim } from "./api";
import { runChecks, timecode, runtime, workflow } from "./compose";
import type { AnimProject } from "./model";
import ScriptTab from "./ScriptTab";
import CastTab from "./CastTab";
import ShotsTab from "./ShotsTab";
import AssetsTab from "./AssetsTab";
import type { AssetInfo } from "./assets";

/** A picture from the folder the person chose. It stays on their computer: only the name and a preview are used. */
export interface AssetFile { name: string; file: File; info: AssetInfo }
import ReviewTab from "./ReviewTab";
import FilmTab from "./FilmTab";
import { emptyBook, type FilmBook } from "./filmBook";
import { loadFilm, saveFilm } from "./filmStore";

type Tab = "script" | "cast" | "assets" | "shots" | "film" | "review";
const TABS: { id: Tab; label: string }[] = [
  { id: "script", label: "1 Script" }, { id: "cast", label: "2 Style and cast" }, { id: "assets", label: "3 Reference sheets" }, { id: "shots", label: "4 Shots" }, { id: "film", label: "5 Make the film" }, { id: "review", label: "6 Review and export" },
];
const TAB_KEY = "studio-anim-tab";
const OPEN_KEY = "studio-anim-open";

/** Animation Studio: from a script to a cheap first-draft film. Projects are saved on the server (apart from the books). */
export default function AnimationStudio({ onAuthError }: { onAuthError: () => void }) {
  const [projects, setProjects] = useState<AnimProject[]>([]);
  const [project, setProject] = useState<AnimProject | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>(() => { try { const t = localStorage.getItem(TAB_KEY); return TABS.some((x) => x.id === t) ? (t as Tab) : "script"; } catch { return "script"; } });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFail, setSaveFail] = useState("");
  const [savedAt, setSavedAt] = useState("");
  const [error, setError] = useState("");
  const [focus, setFocus] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [railOpen, setRailOpen] = useState(true);
  const [files, setFiles] = useState<AssetFile[]>([]);
  const [filmBook, setFilmBook] = useState<FilmBook>(emptyBook);
  const filmFor = useRef(""); // the film whose saved setup is currently loaded

  const ref = useRef<AnimProject | null>(null);
  ref.current = project;
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const inFlight = useRef<Promise<boolean> | null>(null);
  const again = useRef(false);

  const fail = useCallback((e: unknown) => {
    if (e instanceof AuthError) { onAuthError(); return; }
    setError(e instanceof Error ? e.message : String(e));
  }, [onAuthError]);

  const switchTab = (t: Tab) => { setTab(t); try { localStorage.setItem(TAB_KEY, t); } catch { /* storage unavailable */ } };

  // Load the list once.
  useEffect(() => {
    listAnim().then(({ projects: ps }) => {
      setProjects(ps);
      let want = "";
      try { want = localStorage.getItem(OPEN_KEY) ?? ""; } catch { /* storage unavailable */ }
      setProject(ps.find((x) => x.id === want) ?? ps[0] ?? null);
    }).catch(fail).finally(() => setLoaded(true));
  }, [fail]);

  const mutate = useCallback((fn: (p: AnimProject) => AnimProject) => {
    setProject((cur) => (cur ? fn(cur) : cur));
    setDirty(true);
  }, []);

  /** Saves now. Resolves true when the server holds exactly what this page sent. Edits made while saving trigger one more save. */
  const save = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) { again.current = true; return inFlight.current; }
    const run = async (): Promise<boolean> => {
      const sent = ref.current;
      if (!sent) return true;
      setSaving(true);
      try {
        const { verify } = await saveAnim(sent);
        if (verify.shots !== sent.shots.length || verify.characters !== sent.characters.length || verify.locations !== sent.locations.length || verify.scriptLength !== sent.script.length) {
          setSaveFail(`SAVE NOT VERIFIED. This page has ${sent.shots.length} shots and ${sent.script.length.toLocaleString()} script characters; the server kept ${verify.shots} and ${verify.scriptLength.toLocaleString()}. Your work is still on this page: do not refresh, and copy anything important.`);
          return false;
        }
        setSaveFail(""); setSavedAt(new Date().toLocaleTimeString());
        setDirty(ref.current !== sent);
        return true;
      } catch (e) {
        if (e instanceof AuthError) { onAuthError(); return false; }
        setSaveFail(`NOT SAVED. ${e instanceof Error ? e.message : String(e)}`);
        return false;
      } finally { setSaving(false); }
    };
    const job = run().then(async (ok) => {
      inFlight.current = null;
      if (again.current) { again.current = false; return ok && (await save()); }
      return ok;
    });
    inFlight.current = job;
    return job;
  }, [onAuthError]);

  // Make the film: load this film's saved setup from the browser when it is opened, and keep it saved as it changes.
  const filmId = project?.id ?? "";
  useEffect(() => {
    if (!filmId) return;
    let live = true;
    filmFor.current = "";
    void loadFilm(filmId).then((s) => {
      if (!live) return;
      setFilmBook(s ?? emptyBook());
      filmFor.current = filmId;
    });
    return () => { live = false; };
  }, [filmId]);
  useEffect(() => {
    if (!filmId || filmFor.current !== filmId) return;
    const t = setTimeout(() => { void saveFilm(filmId, filmBook); }, 500);
    return () => clearTimeout(t);
  }, [filmBook, filmId]);

  // Save a moment after the last change.
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => void save(), 1500);
    return () => clearTimeout(t);
  }, [project, dirty, save]);

  // The browser asks before closing while there are unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const pick = async (id: string) => {
    if (project?.id === id) return;
    if (dirtyRef.current && !(await save())) { if (!confirm("The current film could not be saved. Switch anyway and lose the unsaved changes?")) return; }
    try {
      const fresh = await getAnim(id);
      setProject(fresh); setDirty(false); setSaveFail(""); setSavedAt(""); setError("");
      try { localStorage.setItem(OPEN_KEY, id); } catch { /* storage unavailable */ }
    } catch (e) { fail(e); }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    try {
      if (dirtyRef.current) await save();
      const made = await createAnim(title);
      setProjects((ps) => [...ps, made]); setProject(made); setNewTitle(""); setDirty(false); setSaveFail(""); setSavedAt(""); switchTab("script");
      try { localStorage.setItem(OPEN_KEY, made.id); } catch { /* storage unavailable */ }
    } catch (ex) { fail(ex); }
  };

  const del = async () => {
    if (!project || !confirm(`Delete "${project.title}" with all its shots? This cannot be undone.`)) return;
    try {
      await removeAnim(project.id);
      const rest = projects.filter((x) => x.id !== project.id);
      setProjects(rest); setProject(rest[0] ?? null); setDirty(false); setSaveFail("");
    } catch (e) { fail(e); }
  };

  const onFocused = useCallback(() => setFocus(""), []);
  const openShot = (id: string) => { switchTab("shots"); setFocus(id); };

  const rows = projects.map((x) => (x.id === project?.id ? project : x));
  const pill = saveFail ? { t: "NOT SAVED", c: "bg-red-600 text-white" } : saving ? { t: "Saving…", c: "bg-sun text-onsun" } : dirty ? { t: "Unsaved", c: "bg-accent/15 text-accent" } : { t: "Saved", c: "bg-green/20 text-green" };
  const steps = project ? workflow(project) : [];
  const problems = project ? runChecks(project).length : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      {railOpen && (
        <aside className="space-y-3 p-3 md:w-64 md:shrink-0 md:overflow-y-auto md:border-r md:border-line">
          <div className="text-xs text-muted">{rows.length} film{rows.length === 1 ? "" : "s"}</div>
          <ul className="space-y-1">
            {rows.map((x) => (
              <li key={x.id}>
                <button type="button" onClick={() => void pick(x.id)} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${project?.id === x.id ? "bg-brand text-onbrand" : "hover:bg-forest/10"}`}>
                  {x.title}
                  <span className="block text-xs opacity-70">{x.shots.length} shots · {timecode(runtime(x))}</span>
                </button>
              </li>
            ))}
          </ul>
          <form onSubmit={(e) => void create(e)} className="space-y-2">
            <label className="label" htmlFor="an-new">New film</label>
            <input id="an-new" className="field" value={newTitle} maxLength={120} placeholder="Title" onChange={(e) => setNewTitle(e.target.value)} />
            <button className="btn-alt w-full" disabled={!newTitle.trim()}>+ Create</button>
          </form>
        </aside>
      )}

      <main className="relative min-w-0 flex-1 space-y-4 p-3 md:overflow-y-auto md:p-4">
        {saveFail && <div role="alert" className="sticky top-0 z-40 rounded-lg border-2 border-red-500 bg-red-950 p-3 text-base font-bold text-red-100 shadow-lg">{saveFail}</div>}
        {error && (
          <div className="card flex items-start justify-between gap-3 border-accent/40 text-sm text-accent">
            <span>{error}</span><button type="button" className="underline" onClick={() => setError("")}>Dismiss</button>
          </div>
        )}
        {!loaded ? (
          <div className="card text-sm">Loading…</div>
        ) : !project ? (
          <div className="card space-y-2 text-sm">
            <h2 className="text-base font-extrabold text-forest">Animation Studio</h2>
            <p>Turn a script into a cheap first-draft film: shot list, steady style and cast, prompts you copy into ChatGPT, attempt caps, and a budget. Create your first film using the box on the left.</p>
            {!railOpen && <button type="button" className="btn-alt" onClick={() => setRailOpen(true)}>Show the film list</button>}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="rounded-lg border border-line px-2 py-1 text-sm hover:bg-forest/10" onClick={() => setRailOpen((v) => !v)} aria-label={railOpen ? "Hide film list" : "Show film list"}>☰</button>
              <h1 className="min-w-0 max-w-[22rem] truncate text-lg font-extrabold text-forest" title={project.title}>{project.title}</h1>
              <nav className="flex flex-wrap gap-1" aria-label="Animation steps">
                {TABS.map((t) => (
                  <button key={t.id} type="button" onClick={() => switchTab(t.id)} aria-current={tab === t.id ? "page" : undefined} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === t.id ? "bg-sun text-onsun" : "hover:bg-forest/10"}`}>
                    {t.label}{t.id === "shots" && project.shots.length ? <span className="ml-1 text-xs opacity-70">{project.shots.length}</span> : null}{t.id === "review" && problems ? <span className="ml-1 text-xs text-accent">{problems}</span> : null}
                  </button>
                ))}
              </nav>
              <div className="ml-auto flex items-center gap-2">
                <span className="hidden text-xs text-muted sm:inline">{steps.filter((s) => s.done).length}/{steps.length} steps</span>
                <span role="status" className={`rounded-full px-2.5 py-1 text-xs font-bold ${pill.c}`} title={savedAt ? `Last verified save ${savedAt}` : undefined}>{pill.t}</span>
                <button type="button" className="btn-alt !px-3 !py-1.5 text-sm" disabled={!dirty || saving} onClick={() => void save()}>Save</button>
              </div>
            </div>

            {tab === "script" && <ScriptTab p={project} mutate={mutate} flush={save} fail={fail} goNext={() => switchTab("cast")} />}
            {tab === "cast" && <CastTab p={project} mutate={mutate} />}
            {tab === "shots" && <ShotsTab p={project} mutate={mutate} focus={focus} onFocused={onFocused} files={files} />}
            {tab === "assets" && <AssetsTab p={project} files={files} setFiles={setFiles} />}
            {tab === "film" && <FilmTab p={project} book={filmBook} setBook={setFilmBook} />}
            {tab === "review" && <ReviewTab p={project} mutate={mutate} openShot={openShot} onDelete={() => void del()} />}
          </>
        )}
      </main>
    </div>
  );
}
