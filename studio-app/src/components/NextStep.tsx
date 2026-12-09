import { TooltipButton } from "./TooltipButton";

export interface StepGroup<T extends string> { id: T; label: string; hint: string }

/** "Next: <section> →" at the bottom of a section. On the last section it carries on to the next stage (if one is given). */
export default function NextStep<T extends string>({ groups, value, onChange, nextStage }: { groups: StepGroup<T>[]; value: T; onChange: (v: T) => void; nextStage?: { label: string; onClick: () => void } }) {
  const next = groups[groups.findIndex((x) => x.id === value) + 1];
  if (!next && !nextStage) return null;
  const top = () => { document.getElementById("studio-main")?.scrollTo?.({ top: 0 }); };
  return (
    <div className="flex justify-end pt-2">
      <TooltipButton className="btn" title={next ? next.hint : `Go on to ${nextStage?.label}`} onClick={() => { if (next) { onChange(next.id); top(); } else { nextStage?.onClick(); top(); } }}>Next: {next ? next.label : nextStage?.label} →</TooltipButton>
    </div>
  );
}
