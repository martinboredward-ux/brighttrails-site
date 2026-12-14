import { useCallback, useEffect, useRef, useState } from "react";
import type { Book } from "./types";
import { AuthError, clearPassword, getBook, getPassword, listBooks, removeBook, saveBook, setPassword } from "./api";
import { exportBundle, download, type ExportAssets } from "./exportZip";
import Tab1Research from "./tabs/Tab1Research";
import TabCover from "./tabs/TabCover";
import NextStep from "./components/NextStep";
import Tab2Builder, { BUILDER_GROUPS, type BuilderGroup } from "./tabs/Tab2Builder";
import Tab3Kdp from "./tabs/Tab3Kdp";
import Tab4APlus from "./tabs/Tab4APlus";
import TabTools from "./tabs/TabTools";
import Preflight from "./components/Preflight";
import { ManualTicks } from "./components/TabSteps";
import Dashboard from "./components/Dashboard";
import { ThemeToggle, useTheme } from "./theme";
import { TooltipButton } from "./components/TooltipButton";
import StudioSettings from "./components/StudioSettings";
import StageBar from "./components/StageBar";
import StatusBar from "./components/StatusBar";
import ChapterWorkbench from "./components/ChapterWorkbench";
import AssistDock from "./components/AssistDock";
import AnimationStudio from "./animation/AnimationStudio";
import CommandPalette, { type Cmd } from "./components/CommandPalette";
import { STAGE_DEFS } from "./components/StageBar";
import { estimatePages } from "./utils/checks";
import { trimLabel } from "./utils/trims";
import { lineOf } from "./utils/lines";
import { bookMegabytes, lightenSnapshots } from "./utils/studioMeta";


function Login({ onDone }: { onDone: () => void }) {
  const [theme, toggleTheme] = useTheme();
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setPassword(pw);
    try {
      await listBooks();
      onDone();
    } catch (ex) {
      clearPassword();
      setErr(ex instanceof AuthError ? "That password is not right." : ex instanceof Error ? ex.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid min-h-screen place-items-center p-6">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold text-forest">KDP Book Studio <span className="ml-2 align-middle text-[11px] font-normal text-muted" title="Which update you are running">{typeof __BUILD__ === "string" ? __BUILD__ : ""}</span></h1>
            <p className="text-sm text-muted">Bright Trails Publishing · private</p>
          </div>
          <ThemeToggle theme={theme} onToggle={toggleTheme} />
        </div>
        <div>
          <label className="label" htmlFor="pw">Password</label>
          <input id="pw" type="password" autoFocus className="field" value={pw} onChange={(e) => setPw(e.target.value)} />
        </div>
        {err && <p className="text-sm text-accent">{err}</p>}
        <TooltipButton className="btn w-full" disabled={busy || !pw}>{busy ? "Checking…" : "Sign in"}</TooltipButton>
      </form>
    </div>
  );
}

type StudioApp = "book" | "animation";
const APP_KEY = "studio-app";
const readApp = (): StudioApp => { try { return localStorage.getItem(APP_KEY) === "animation" ? "animation" : "book"; } catch { return "book"; } };

/** The thin bar that switches between Book Studio and Animation Studio. */
function AppSwitch({ app, onApp, extras }: { app: StudioApp; onApp: (a: StudioApp) => void; extras?: React.ReactNode }) {
  const tab = (id: StudioApp, label: string) => (
    <button type="button" role="tab" aria-selected={app === id} onClick={() => onApp(id)} className={`rounded-lg px-3 py-1 text-sm font-bold ${app === id ? "bg-forest text-surface" : "text-forest hover:bg-forest/10"}`}>{label}</button>
  );
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-line bg-cream px-3 py-1 print:hidden">
      <div role="tablist" aria-label="Studio" className="flex gap-1">{tab("book", "Book Studio")}{tab("animation", "Animation Studio")}</div>
      <div className="ml-auto flex items-center gap-2">{extras}</div>
    </div>
  );
}

const STAGES: { id: string; label: string }[] = [
  { id: "idea", label: "Idea" }, { id: "writing", label: "Writing" }, { id: "art", label: "Art" }, { id: "interior", label: "Interior" },
  { id: "cover", label: "Cover" }, { id: "proof", label: "Proof copy" }, { id: "published", label: "Published" },
];
/** Sidebar groups: one collapsible branch per book type, in this order. */
const GROUPS: { mode: Book["mode"]; label: string }[] = [
  { mode: "gamebook", label: "Gamebooks" }, { mode: "activity", label: "Coloring & activity books" }, { mode: "storybook", label: "Storybooks" },
  { mode: "tracing", label: "Tracing books" }, { mode: "planner", label: "Planners & journals" }, { mode: "nonfiction", label: "Nonfiction" }, { mode: "fiction", label: "Fiction" },
];
const OPEN_KEY = "studio-open-groups";
const readOpen = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(OPEN_KEY) ?? "{}") as Record<string, boolean>; } catch { return {}; } };
const stageLabel = (id: string) => STAGES.find((x) => x.id === id)?.label ?? "Idea";

/** Fields a save never needs to send: the server owns them. */
const SAVE_SKIP = new Set(["id", "slug", "createdAt", "updatedAt", "jobStatus", "jobAction", "jobError", "jobUpdatedAt", "images", "owner"]);
async function sha256(t: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export default function App() {
  const [theme, toggleTheme] = useTheme();
  const [authed, setAuthed] = useState(!!getPassword());
  const [studioApp, setStudioApp] = useState<StudioApp>(readApp);
  const chooseApp = (a: StudioApp) => { setStudioApp(a); try { localStorage.setItem(APP_KEY, a); } catch { /* storage unavailable */ } };
  const [books, setBooks] = useState<Book[]>([]);
  const [book, setBook] = useState<Book | null>(null);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState(0);
  const [view, setView] = useState<"book" | "new" | "portfolio">("book");
  const [error, setError] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(readOpen);
  const setGroup = (m: string, v: boolean) => setOpenGroups((o) => { const n = { ...o, [m]: v }; try { localStorage.setItem(OPEN_KEY, JSON.stringify(n)); } catch { /* storage unavailable */ } return n; });
  const setAllGroups = (v: boolean) => { const n = Object.fromEntries(GROUPS.map((g) => [g.mode, v])); setOpenGroups(n); try { localStorage.setItem(OPEN_KEY, JSON.stringify(n)); } catch { /* storage unavailable */ } };
  const [saving, setSaving] = useState(false);
  /** Set when a save fails or the server's stored copy does not match what was sent. Stays on screen until a save succeeds. */
  const [saveFail, setSaveFail] = useState("");
  /** One line proving the last save: the server's stored length of Notes and Style Bible. */
  const [saveNote, setSaveNote] = useState("");
  /** The book as the server last had it. A save sends only the fields that differ from this. */
  const baseRef = useRef<Book | null>(null);
  // Book size is measured when a book opens and after each save, not on every keystroke.
  const [mb, setMb] = useState(0);
  const [pages, setPages] = useState<number | null>(null);
  const RAIL_KEY = "studio-rail-open";
  const [railOpen, setRailOpen] = useState(() => { try { return localStorage.getItem(RAIL_KEY) !== "0"; } catch { return true; } });
  const DOCK_KEY = "studio-dock-open";
  const [dockOpen, setDockOpen] = useState(() => { try { return localStorage.getItem(DOCK_KEY) !== "0"; } catch { return true; } });
  const toggleDock = () => setDockOpen((v) => { try { localStorage.setItem(DOCK_KEY, v ? "0" : "1"); } catch { /* storage unavailable */ } return !v; });
  const [palette, setPalette] = useState(false);
  const [openChapter, setOpenChapter] = useState("");
  /** Write stage for novels and nonfiction: the chapter editor in the page, or the classic Book Builder (outline, drafting, matter, pictures, export). */
  const [writeView, setWriteView] = useState<"chapters" | BuilderGroup>("chapters");
  const [launchView, setLaunchView] = useState<"prelaunch" | "publish" | "toolbox">("prelaunch");
  const toggleRail = () => setRailOpen((v) => { try { localStorage.setItem(RAIL_KEY, v ? "0" : "1"); } catch { /* storage unavailable */ } return !v; });
  const assets = useRef<ExportAssets>({ pdf: null });
  const bookRef = useRef<Book | null>(null);
  bookRef.current = book;
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const fail = useCallback((e: unknown) => {
    if (e instanceof AuthError) { clearPassword(); setAuthed(false); return; }
    setError(e instanceof Error ? e.message : String(e));
  }, []);

  useEffect(() => {
    if (!authed) return;
    listBooks().then((bs) => { setBooks(bs); setBook((cur) => cur ?? bs[0] ?? null); }).catch(fail);
  }, [authed, fail]);

  // Change something and save straight away (used for picture choices, which should not wait for the Save button).
  const commit = async (patch: Partial<Book>) => {
    const cur = bookRef.current;
    if (!cur) return;
    const next = { ...cur, ...patch };
    bookRef.current = next;
    setBook(next);
    setDirty(true);
    await save();
  };

  const update = (patch: Partial<Book>) => {
    setBook((b) => (b ? { ...b, ...patch } : b));
    setDirty(true);
  };

  const save = useCallback(async (): Promise<Book | null> => {
    const b = bookRef.current;
    if (!b) return null;
    // Send only what changed since the server's copy. A whole 5 MB book in one request can be refused (413) and loses edits.
    const base = baseRef.current && baseRef.current.id === b.id ? baseRef.current : null;
    const patch: Record<string, unknown> = {};
    for (const k of Object.keys(b)) {
      if (SAVE_SKIP.has(k)) continue;
      const cur = (b as unknown as Record<string, unknown>)[k];
      if (!base || JSON.stringify(cur) !== JSON.stringify((base as unknown as Record<string, unknown>)[k])) patch[k] = cur;
    }
    if (base && !Object.keys(patch).length) { setDirty(false); return b; }
    setSaving(true);
    try {
      const { book: saved, verify } = await saveBook(b.id, patch as Partial<Book>);
      const problems: string[] = [];
      if ("notes" in patch && (verify.notes.length !== b.notes.length || verify.notes.sha !== (await sha256(b.notes)))) problems.push(`Notes: this page has ${b.notes.length.toLocaleString()} characters, the server stored ${verify.notes.length.toLocaleString()}`);
      if ("styleBible" in patch && (verify.styleBible.length !== b.styleBible.length || verify.styleBible.sha !== (await sha256(b.styleBible)))) problems.push(`Style Bible: this page has ${b.styleBible.length.toLocaleString()} characters, the server stored ${verify.styleBible.length.toLocaleString()}`);
      if ("sections" in patch) {
        const drafts = b.sections.reduce((n, x) => n + (x.draft ?? "").length, 0);
        if (verify.sections.count !== b.sections.length || verify.sections.draftLength !== drafts) problems.push(`Sections: this page has ${b.sections.length} sections and ${drafts.toLocaleString()} draft characters, the server stored ${verify.sections.count} and ${verify.sections.draftLength.toLocaleString()}`);
      }
      if (problems.length) {
        setSaveFail(`SAVE NOT VERIFIED. ${problems.join(". ")}. Your text is still on this page: do not refresh, and keep a copy of it.`);
        return null;
      }
      // The server now holds any new restore points in full, apart from the book; keep only light entries here so later saves stay small.
      const sent = new Set((b.studio?.snapshots ?? []).filter((x) => !x.light).map((x) => x.id));
      const lightStudio = "studio" in patch ? lightenSnapshots(b.studio, sent) : b.studio;
      baseRef.current = lightStudio === b.studio ? b : { ...b, studio: lightStudio };
      const edited = bookRef.current !== b; // typed more while the save was running
      setBook((cur) => (cur && cur.id === saved.id ? { ...cur, slug: saved.slug, updatedAt: saved.updatedAt, ...(lightStudio !== b.studio && cur.studio ? { studio: lightenSnapshots(cur.studio, sent) } : {}) } : cur));
      setBooks((bs) => bs.map((x) => (x.id === saved.id ? { ...x, title: saved.title } : x)));
      setDirty(edited);
      setSaveFail("");
      setSaveNote(`Saved and verified at ${new Date().toLocaleTimeString()}: Notes ${verify.notes.length.toLocaleString()} characters · Style Bible ${verify.styleBible.length.toLocaleString()} characters · ${verify.sections.count} sections`);
      return b;
    } catch (e) {
      if (e instanceof AuthError) { fail(e); return null; }
      setSaveFail(`NOT SAVED. ${e instanceof Error ? e.message : String(e)}`);
      return null;
    } finally { setSaving(false); }
  }, [fail]);

  // The browser asks before closing or refreshing while there are unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  // Whenever a different book is opened, what is on screen is what the server has.
  useEffect(() => { baseRef.current = bookRef.current; setSaveFail(""); setSaveNote(""); }, [book?.id]);
  useEffect(() => { if (bookRef.current) setMb(bookMegabytes(bookRef.current)); }, [book?.id, saveNote]);
  // Page count for the status bar: recomputed when a book opens or a save finishes, not on every keystroke.
  useEffect(() => { try { setPages(bookRef.current ? estimatePages(bookRef.current) : null); } catch { setPages(null); } }, [book?.id, saveNote, tab]);

  // Poll while a background job is running, then pull in the finished work.
  const running = book?.jobStatus === "running";
  const bookId = book?.id;
  useEffect(() => {
    if (!running || !bookId) return;
    const t = setInterval(async () => {
      try {
        const fresh = await getBook(bookId);
        if (baseRef.current && baseRef.current.id === bookId) baseRef.current = fresh.jobStatus !== "running" ? fresh : { ...baseRef.current, jobStatus: fresh.jobStatus, jobAction: fresh.jobAction, sections: fresh.sections };
        if (fresh.jobStatus !== "running") {
          setBook((cur) => (cur && cur.id === bookId ? { ...cur, ...fresh, ...(dirtyRef.current ? { title: cur.title, subtitle: cur.subtitle, audience: cur.audience, notes: cur.notes } : {}) } : cur));
        } else {
          // Drafts arrive one by one during "Draft all"; the text boxes are read-only while a job runs, so this is safe.
          setBook((cur) => (cur && cur.id === bookId ? { ...cur, jobStatus: fresh.jobStatus, jobAction: fresh.jobAction, sections: fresh.sections } : cur));
        }
      } catch (e) { fail(e); }
    }, 3000);
    return () => clearInterval(t);
  }, [running, bookId, fail]);

  const pick = async (id: string) => {
    if (dirty && !confirm("Discard unsaved changes?")) return;
    try { setBook(await getBook(id)); setDirty(false); assets.current = { pdf: null }; } catch (e) { fail(e); }
  };

  const add = async () => { setView("new"); };
  const del = async () => {
    if (!book || !confirm(`Delete "${book.title}"? This cannot be undone.`)) return;
    try {
      await removeBook(book.id);
      const rest = books.filter((b) => b.id !== book.id);
      setBooks(rest);
      setBook(rest[0] ?? null);
      setDirty(false);
    } catch (e) { fail(e); }
  };

  const exportZip = async () => {
    if (!book) return;
    if (dirty) await save();
    try {
      const { name, blob } = await exportBundle(bookRef.current!, assets.current);
      download(name, blob);
    } catch (e) { fail(e); }
  };

  // Ctrl+K / Cmd+K opens the command palette.
  useEffect(() => {
    if (!authed) return;
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((v) => !v); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [authed]);

  const commands: Cmd[] = (() => {
    const out: Cmd[] = [];
    if (book && view === "book") {
      STAGE_DEFS.forEach((st, i) => st.tabs.forEach((t, j) => out.push({ id: `tab${t}`, label: `Go to ${st.label}${st.tabs.length > 1 ? ": " + st.tabNames[j] : ""}`, hint: `Stage ${i + 1}`, run: () => setTab(t) })));
      out.push({ id: "save", label: "Save now", hint: "Ctrl+S in the chapter editor", run: () => void save() });
      out.push({ id: "export", label: "Export .ZIP bundle", run: () => void exportZip() });
      out.push({ id: "assist", label: dockOpen ? "Hide the Assist panel" : "Show the Assist panel", run: () => { if (!dockOpen) setTab(1); toggleDock(); } });
      out.push({ id: "rail", label: railOpen ? "Hide the book list" : "Show the book list", run: toggleRail });
      book.sections.forEach((s) => { if (s.draft?.trim()) out.push({ id: `ch${s.id}`, label: `Edit ${s.title}`, hint: s.locked ? "locked · Chapter Workbench" : "Chapter Workbench", run: () => { setTab(1); setWriteView("chapters"); setOpenChapter(s.id); } }); });
    }
    books.forEach((b) => { if (b.id !== book?.id) out.push({ id: `bk${b.id}`, label: `Open book: ${b.title}`, hint: stageLabel(b.stage), run: () => { setView("book"); void pick(b.id); } }); });
    out.push({ id: "new", label: "New book", run: add });
    out.push({ id: "port", label: "Portfolio overview", run: () => setView("portfolio") });
    out.push({ id: "theme", label: "Switch light/dark theme", run: toggleTheme });
    return out;
  })();

  const novelLike = !!book && (book.mode === "fiction" || book.mode === "nonfiction") && book.sections.some((x) => x.draft?.trim());
  const chaptersView = view === "book" && !!book && tab === 1 && novelLike && writeView === "chapters";

  if (!authed) return <Login onDone={() => setAuthed(true)} />;

  if (studioApp === "animation") {
    return (
      <div className="relative flex min-h-screen flex-col md:h-screen md:overflow-hidden">
        <AppSwitch app={studioApp} onApp={chooseApp} extras={<><ThemeToggle theme={theme} onToggle={toggleTheme} /><button type="button" className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold hover:bg-forest/10" onClick={() => { clearPassword(); setAuthed(false); }}>Sign out</button></>} />
        <AnimationStudio onAuthError={() => { clearPassword(); setAuthed(false); }} />
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col md:h-screen md:overflow-hidden">
      <AppSwitch app={studioApp} onApp={chooseApp} />
      <StageBar
        book={view === "book" ? book : null} showStages={view === "book" && !!book} tab={tab} setTab={setTab}
        dirty={dirty} saving={saving} running={running} fail={saveFail} onSave={() => void save()} onExport={() => void exportZip()} onDelete={() => void del()}
        onSignOut={() => { clearPassword(); setAuthed(false); }} theme={theme} onTheme={toggleTheme} commit={commit} railOpen={railOpen} onRail={toggleRail} dockOpen={dockOpen} onDock={toggleDock}
      />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      {railOpen && (
      <aside className="p-3 md:w-64 md:shrink-0 md:overflow-y-auto md:border-r md:border-line">
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>{books.length} books</span>
            <span className="space-x-2"><TooltipButton className="underline" onClick={() => setAllGroups(true)}>Open all</TooltipButton><TooltipButton className="underline" onClick={() => setAllGroups(false)}>Close all</TooltipButton></span>
          </div>
          <div className="space-y-1">
            {[...GROUPS, ...(books.some((b) => !GROUPS.some((g) => g.mode === b.mode)) ? [{ mode: "other" as Book["mode"], label: "Other" }] : [])].map((g) => {
              const list = books.filter((b) => (g.mode === ("other" as Book["mode"]) ? !GROUPS.some((x) => x.mode === b.mode) : b.mode === g.mode));
              if (!list.length) return null;
              const hasCurrent = list.some((b) => b.id === book?.id);
              const open = openGroups[g.mode] ?? hasCurrent;
              return (
                <div key={g.mode} className="rounded-lg border border-line">
                  <TooltipButton className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-bold text-forest" onClick={() => setGroup(g.mode, !open)}>
                    <span>{open ? "▾" : "▸"} {g.label}</span>
                    <span className="text-xs font-normal text-muted">{list.length}</span>
                  </TooltipButton>
                  {open && (
                    <ul className="space-y-1 p-1">
                      {list.map((b) => (
                        <li key={b.id}>
                          <TooltipButton onClick={() => { setView("book"); void pick(b.id); }} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${book?.id === b.id ? "bg-brand text-onbrand" : "hover:bg-forest/10"}`}>
                            {b.title}
                            <span className="block text-xs opacity-70">{lineOf(b) ? `${lineOf(b)!.name.replace(" Collection", "")} · ` : ""}{stageLabel(b.stage)}</span>
                            {b.approvedAt && <span className="mt-1 inline-block rounded bg-green px-1.5 py-0.5 text-[10px] font-extrabold text-white">APPROVED FOR KDP</span>}
                          </TooltipButton>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
          <TooltipButton className="btn-alt w-full" onClick={add}>+ New book</TooltipButton>
          <TooltipButton className="btn-alt w-full" onClick={() => setView(view === "portfolio" ? "book" : "portfolio")}>{view === "portfolio" ? "Back to my book" : "Portfolio overview"}</TooltipButton>
          <StudioSettings />
        </div>
      </aside>
      )}

      <main id="studio-main" className={`relative min-w-0 flex-1 ${chaptersView ? "flex flex-col md:overflow-hidden" : "space-y-4 p-3 md:overflow-y-auto md:p-4"}`}>
        {saveFail && (
          <div role="alert" className="sticky top-0 z-40 rounded-lg border-2 border-red-500 bg-red-950 p-3 text-base font-bold text-red-100 shadow-lg">{saveFail}</div>
        )}
        {error && (
          <div className="card flex items-start justify-between gap-3 border-accent/40 text-sm text-accent">
            <span>{error}</span>
            <TooltipButton className="underline" onClick={() => setError("")}>Dismiss</TooltipButton>
          </div>
        )}
        {view === "new" ? (
          <Preflight fail={fail} onCancel={() => setView("book")} onCreated={(b) => { setBooks((bs) => [...bs, b]); setBook(b); setDirty(false); setTab(0); setView("book"); }} />
        ) : view === "portfolio" ? (
          <Dashboard books={books} onOpen={(id) => { setView("book"); void pick(id); }} />
        ) : !book ? (
          <div className="card text-sm">No books yet. Create one with “New book”.</div>
        ) : (
          <>
            <ManualTicks.Provider value={{ ticks: book.studio?.manualTicks ?? {}, set: (key, on) => update({ studio: { ...(book.studio ?? {}), manualTicks: { ...(book.studio?.manualTicks ?? {}), [key]: on } } }) }}>
            {tab === 0 && <Tab1Research onNextStage={() => setTab(1)} book={book} books={books} update={update} commit={commit} save={save} setBook={setBook} fail={fail} locked={running} />}
            {tab === 1 && novelLike && (
              <div className={`flex gap-1 border-b border-line bg-surface px-3 py-1 ${chaptersView ? "" : "-mx-3 -mt-3 mb-3 md:-mx-4 md:-mt-4"}`} role="tablist" aria-label="Write views">
                <TooltipButton onClick={() => setWriteView("chapters")} className={`whitespace-nowrap rounded-lg px-3 py-1 text-sm font-semibold ${writeView === "chapters" ? "bg-forest/15" : "hover:bg-forest/10"}`}>Chapters</TooltipButton>
                {BUILDER_GROUPS.map((x) => <TooltipButton key={x.id} onClick={() => setWriteView(x.id)} title={x.hint} className={`whitespace-nowrap rounded-lg px-3 py-1 text-sm font-semibold ${writeView === x.id ? "bg-forest/15" : "hover:bg-forest/10"}`}>{x.label}</TooltipButton>)}
                <span className="ml-2 hidden self-center truncate text-xs text-muted xl:inline">{writeView === "chapters" ? "Edit chapters here. Plan, Art & pages and Checks & export hold the book tools" : BUILDER_GROUPS.find((x) => x.id === writeView)?.hint}</span>
              </div>
            )}
            {chaptersView && book && <div className="min-h-0 flex-1"><ChapterWorkbench embedded book={book} update={update} commit={commit} save={save} status={{ dirty, saving, note: saveNote, fail: saveFail }} startId={openChapter || undefined} onStartHandled={() => setOpenChapter("")} /></div>}
            {tab === 1 && !chaptersView && <Tab2Builder onGroup={setWriteView} onNextStage={() => setTab(2)} group={novelLike ? (writeView === "chapters" ? "plan" : writeView) : undefined} openChapter={openChapter} onOpenedChapter={() => setOpenChapter("")} book={book} update={update} commit={commit} save={save} setBook={setBook} assets={assets} fail={fail} status={{ dirty, saving, note: saveNote, fail: saveFail }} />}
            {tab === 2 && <TabCover onNextStage={() => setTab(3)} book={book} update={update} commit={commit} setBook={setBook} fail={fail} />}
            {tab === 3 && <Tab3Kdp onNextStage={() => setTab(4)} book={book} update={update} save={save} setBook={setBook} fail={fail} />}
            {tab === 4 && <Tab4APlus onNextStage={() => setTab(5)} book={book} update={update} commit={commit} setBook={setBook} fail={fail} />}
            {tab === 5 && (
              <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Launch sections">
                <TooltipButton onClick={() => setLaunchView("prelaunch")} className={`whitespace-nowrap rounded-lg px-3 py-1 text-sm font-semibold ${launchView === "prelaunch" ? "bg-forest/15" : "hover:bg-forest/10"}`}>Pre-launch</TooltipButton>
                <TooltipButton onClick={() => setLaunchView("publish")} className={`whitespace-nowrap rounded-lg px-3 py-1 text-sm font-semibold ${launchView === "publish" ? "bg-forest/15" : "hover:bg-forest/10"}`}>Publish</TooltipButton>
                <TooltipButton onClick={() => setLaunchView("toolbox")} className={`whitespace-nowrap rounded-lg px-3 py-1 text-sm font-semibold ${launchView === "toolbox" ? "bg-forest/15" : "hover:bg-forest/10"}`}>Toolbox</TooltipButton>
                <span className="ml-2 hidden self-center truncate text-xs text-muted xl:inline">{launchView === "prelaunch" ? "Originality, print cost, price, countdown, checklist, series kit" : launchView === "publish" ? "Split a long book into parts, page counts" : "Titles, art pack, outside review, integrity, canon, review, flags, restore points"}</span>
              </div>
            )}
            {tab === 5 && <TabTools part={launchView} book={book} update={update} commit={commit} save={save} setBook={setBook} fail={fail} onNewBook={(b) => { setBooks((bs) => [...bs, b]); setBook(b); setDirty(false); setTab(0); }} />}
            {tab === 5 && <NextStep groups={[{ id: "prelaunch", label: "Pre-launch", hint: "Originality, print cost, price, checklist" }, { id: "publish", label: "Publish", hint: "Split planner, page counts" }, { id: "toolbox", label: "Toolbox", hint: "Titles, art pack, review, integrity, canon, restore points" }]} value={launchView} onChange={setLaunchView} />}
            </ManualTicks.Provider>
          </>
        )}
      </main>
      {view === "book" && book && tab === 1 && dockOpen && <AssistDock book={book} commit={commit} onClose={toggleDock} />}
      </div>
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      <div className="pointer-events-none fixed bottom-1 right-2 z-40 rounded bg-surface/80 px-1.5 text-[10px] text-muted" title="Which update you are running">{typeof __BUILD__ === "string" ? __BUILD__ : ""}</div>
      {view === "book" && book && <StatusBar note={saveNote} fail={!!saveFail} mb={mb} pages={pages} trim={trimLabel(book.trim)} />}
    </div>
  );
}
