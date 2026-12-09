import { TooltipButton } from "./TooltipButton";

export interface GroupDef<T extends string> { id: T; label: string; hint?: string }

/** Small switch row that shows one part of a long tab at a time. */
export default function GroupBar<T extends string>({ groups, value, onChange, label }: { groups: GroupDef<T>[]; value: T; onChange: (g: T) => void; label: string }) {
  return (
    <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label={label}>
      {groups.map((x) => (
        <TooltipButton key={x.id} onClick={() => onChange(x.id)} title={x.hint} className={`whitespace-nowrap rounded-lg px-3 py-1 text-sm font-semibold ${value === x.id ? "bg-forest/15" : "hover:bg-forest/10"}`}>{x.label}</TooltipButton>
      ))}
    </div>
  );
}
