export interface StepItem { label: string; target: string; done?: boolean; hint?: string; code?: string }

const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

/** A numbered "do these in this order" list for a tab. Each line keeps its code (1A, 2C ...) after it is ticked. Steps with no tick are things to do by hand. */
export default function TabSteps({ title, steps, last, prefix }: { title: string; steps: StepItem[]; last?: string; prefix?: string }) {
  const next = steps.find((s) => s.done === false);
  const code = (i: number) => `${prefix ?? ""}${prefix ? String.fromCharCode(65 + i) : i + 1}`;
  return (
    <section className="card space-y-2">
      <h2 className="text-base font-bold text-forest">{title}</h2>
      <ol className="space-y-1">
        {steps.map((s, i) => (
          <li key={s.label}>
            <button type="button" onClick={() => go(s.target)} className={`flex w-full items-start gap-2 rounded px-2 py-1 text-left text-sm hover:bg-forest/10 ${next === s ? "bg-sun/30 font-semibold" : ""}`}>
              <span className={`mt-0.5 inline-flex h-6 min-w-9 shrink-0 whitespace-nowrap items-center justify-center rounded px-1.5 text-xs font-extrabold ${s.done ? "bg-forest text-white" : "border border-forest text-forest"}`}>{s.done ? "✓ " : ""}{s.code ?? code(i)}</span>
              <span>{s.label}{s.hint && <span className="block text-xs font-normal text-muted">{s.hint}</span>}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="hint">{next ? `Next: ${code(steps.indexOf(next))}, ${next.label.toLowerCase()}.` : "Every step that can be checked looks done."} Ticks are a guide only; skip what you do not need.{last ? ` ${last}` : ""}</p>
    </section>
  );
}
