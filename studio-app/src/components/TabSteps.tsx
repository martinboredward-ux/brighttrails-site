import { createContext, useContext } from "react";

/** Lets every step list be ticked by hand. App.tsx provides the saved ticks and a setter; with no provider the boxes are hidden. */
export const ManualTicks = createContext<{ ticks: Record<string, boolean>; set: (key: string, on: boolean) => void } | null>(null);

export interface StepItem { label: string; target: string; done?: boolean; hint?: string; code?: string }

const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

/** A numbered "do these in this order" list for a tab. Each line keeps its code (1A, 2C ...) after it is ticked. Steps with no tick are things to do by hand. */
export default function TabSteps({ title, steps: raw, last, prefix }: { title: string; steps: StepItem[]; last?: string; prefix?: string }) {
  const manual = useContext(ManualTicks);
  const keyOf = (s: StepItem) => `${title}::${s.label}`;
  // A step is done if Studio can see it is done, or you ticked it by hand.
  const steps = raw.map((s) => ({ ...s, auto: s.done === true, done: s.done === true || !!manual?.ticks[keyOf(s)] }));
  const next = steps.find((s) => !s.done);
  const code = (i: number) => `${prefix ?? ""}${prefix ? String.fromCharCode(65 + i) : i + 1}`;
  return (
    <section className="card space-y-2">
      <h2 className="text-base font-bold text-forest">{title}</h2>
      <ol className="space-y-1">
        {steps.map((s, i) => (
          <li key={s.label} className="flex items-start gap-1">
            {manual && (
              <input type="checkbox" className="mt-2 h-4 w-4 shrink-0 accent-forest" checked={s.done} disabled={s.auto}
                title={s.auto ? "Studio can see this one is done" : "Tick when you have finished this step by hand"}
                aria-label={`Mark "${s.label}" as done`} onChange={(e) => manual.set(keyOf(s), e.target.checked)} />
            )}
            <button type="button" onClick={() => go(s.target)} className={`flex min-w-0 flex-1 items-start gap-2 rounded px-2 py-1 text-left text-sm hover:bg-forest/10 ${next === s ? "bg-sun/30 font-semibold" : ""}`}>
              <span className={`mt-0.5 inline-flex h-6 min-w-9 shrink-0 whitespace-nowrap items-center justify-center rounded px-1.5 text-xs font-extrabold ${s.done ? "bg-forest text-cream" : "border border-forest text-forest"}`}>{s.done ? "✓ " : ""}{s.code ?? code(i)}</span>
              <span>{s.label}{s.hint && <span className="block text-xs font-normal text-muted">{s.hint}</span>}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="hint">{next ? `Next: ${code(steps.indexOf(next))}, ${next.label.toLowerCase()}.` : "Every step that can be checked looks done."} Tick the box beside a step when you finish it by hand. Ticks are a guide only; skip what you do not need.{last ? ` ${last}` : ""}</p>
    </section>
  );
}
