import { useState } from "react";
import type { Book } from "../types";
import { meta } from "../utils/studioMeta";
import { TooltipButton } from "./TooltipButton";
import { Flags, AskClaude, Snapshots } from "../tabs/TabTools";
import { CanonPanel, IntegrityPanel } from "./IntegrityPanel";
import { EditorialReview } from "./EditorialReview";

const TABS = [
  { id: "ask", label: "Ask Claude" },
  { id: "flags", label: "Flagged" },
  { id: "snaps", label: "Restore points" },
  { id: "review", label: "Review" },
  { id: "checks", label: "Checks" },
] as const;
type TabId = (typeof TABS)[number]["id"];
const KEY = "studio-assist-tab";

/**
 * Right-hand dock that keeps the tools you need while writing (Ask Claude, flagged chapters, restore points, editorial review,
 * integrity and canon checks) beside the chapter, so nobody has to travel to another tab for them.
 * Every pane stays mounted (hidden when not shown) so a chat or a half-written note survives switching panes.
 */
export default function AssistDock({ book, commit, onClose }: { book: Book; commit: (p: Partial<Book>) => Promise<void>; onClose: () => void }) {
  const [tab, setTab] = useState<TabId>(() => { try { const t = localStorage.getItem(KEY) as TabId | null; return TABS.some((x) => x.id === t) ? (t as TabId) : "ask"; } catch { return "ask"; } });
  const pick = (t: TabId) => { setTab(t); try { localStorage.setItem(KEY, t); } catch { /* storage unavailable */ } };
  const open = (meta(book).flags ?? []).filter((f) => !f.done).length;
  const show = (t: TabId) => (tab === t ? "" : "hidden");
  return (
    <aside className="hidden w-[26rem] shrink-0 flex-col border-l border-line bg-cream lg:flex" aria-label="Assist">
      <div className="flex items-center gap-1 border-b border-line bg-surface px-2 py-1.5">
        <nav className="flex flex-1 flex-wrap gap-1" aria-label="Assist panes">
          {TABS.map((t) => (
            <TooltipButton key={t.id} onClick={() => pick(t.id)} className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${tab === t.id ? "bg-sun text-onsun" : "hover:bg-forest/10"}`}>
              {t.label}{t.id === "flags" && open > 0 ? ` (${open})` : ""}
            </TooltipButton>
          ))}
        </nav>
        <TooltipButton className="rounded-lg px-2 py-1 text-sm hover:bg-forest/10" onClick={onClose} aria-label="Hide Assist panel" title="Hide Assist panel">✕</TooltipButton>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <div className={show("ask")}><AskClaude book={book} /></div>
        <div className={show("flags")}><Flags book={book} commit={commit} /></div>
        <div className={show("snaps")}><Snapshots book={book} commit={commit} /></div>
        <div className={show("review")}><EditorialReview book={book} /></div>
        <div className={`space-y-3 ${show("checks")}`}><IntegrityPanel book={book} commit={commit} /><CanonPanel book={book} /></div>
      </div>
    </aside>
  );
}
