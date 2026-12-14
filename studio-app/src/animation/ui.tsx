import { useRef, useState } from "react";
import type { AnimProject } from "./model";

/** What every tab receives: the project, and a way to change it (always from the latest copy, never a stale one). */
export interface TabProps {
  p: AnimProject;
  mutate: (fn: (p: AnimProject) => AnimProject) => void;
}

/** Copies text to the clipboard (with a fallback for browsers that refuse) and remembers which button was just used. */
export function useCopy() {
  const [done, setDone] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch { /* nothing more to try */ }
      document.body.removeChild(ta);
    }
    setDone(key);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(""), 1500);
  };
  return [done, copy] as const;
}

/** Saves text as a file the person can open. */
export function saveText(name: string, text: string, mime = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const fileStem = (title: string) => (title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "film");

export function Chip({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "good" | "warn" | "hero" | "lock" }) {
  const c = { plain: "bg-forest/10 text-forest", good: "bg-green/20 text-green", warn: "bg-accent/15 text-accent", hero: "bg-sun text-onsun", lock: "bg-forest text-surface" }[tone];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${c}`}>{children}</span>;
}
