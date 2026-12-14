import { ASPECTS, LIMITS, type Aspect } from "./model";
import { composeCastPrompt } from "./compose";
import { useCopy, type TabProps } from "./ui";

type ListKey = "characters" | "locations";

export default function CastTab({ p, mutate }: TabProps) {
  const [copied, copy] = useCopy();

  const setStyle = (patch: Partial<typeof p.style>) => mutate((c) => ({ ...c, style: { ...c.style, ...patch } }));
  const edit = (key: ListKey, id: string, patch: { name?: string; look?: string }) => mutate((c) => ({ ...c, [key]: c[key].map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const add = (key: ListKey) => mutate((c) => ({ ...c, [key]: [...c[key], { id: crypto.randomUUID(), name: key === "characters" ? "New character" : "New place", look: "" }] }));
  const remove = (key: ListKey, id: string, name: string) => {
    const used = p.shots.filter((s) => (key === "characters" ? s.characterIds.includes(id) : s.locationId === id)).length;
    if (!confirm(used ? `Remove ${name}? It is used in ${used} shot${used > 1 ? "s" : ""}; it will be untagged from them.` : `Remove ${name}?`)) return;
    mutate((c) => ({
      ...c,
      [key]: c[key].filter((x) => x.id !== id),
      shots: c.shots.map((s) => (key === "characters" ? { ...s, characterIds: s.characterIds.filter((x) => x !== id) } : s.locationId === id ? { ...s, locationId: "" } : s)),
    }));
  };

  const block = (key: ListKey, title: string, hint: string, max: number) => (
    <div className="card space-y-3">
      <div>
        <h2 className="text-sm font-extrabold text-forest">{title}</h2>
        <p className="hint">{hint}</p>
      </div>
      {p[key].length === 0 && <p className="text-sm text-muted">None yet.</p>}
      {p[key].map((x) => (
        <div key={x.id} className="space-y-2 rounded-lg border border-line p-3">
          <div className="flex items-center gap-2">
            <input className="field font-semibold" aria-label="Name" value={x.name} maxLength={60} onChange={(e) => edit(key, x.id, { name: e.target.value })} />
            <button type="button" className="btn-alt !px-2 text-xs" onClick={() => remove(key, x.id, x.name)} aria-label={`Remove ${x.name}`}>Remove</button>
          </div>
          <textarea className="field min-h-[5rem]" aria-label={`Look of ${x.name}`} value={x.look} maxLength={1200} onChange={(e) => edit(key, x.id, { look: e.target.value })}
            placeholder={key === "characters" ? "Age, build, hair, clothes, one distinctive item. Visual facts only." : "Key objects, materials, light, mood."} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-alt text-xs" onClick={() => void copy(x.id, composeCastPrompt(p, key === "characters" ? "character" : "place", x.name, x.look))}>
              {copied === x.id ? "Copied ✓" : key === "characters" ? "Copy reference-sheet prompt" : "Copy establishing-picture prompt"}
            </button>
            <span className="hint">Make this picture once in ChatGPT, then attach it whenever you generate shots with {key === "characters" ? "this character" : "this place"}.</span>
          </div>
        </div>
      ))}
      <button type="button" className="btn-alt" disabled={p[key].length >= max} onClick={() => add(key)}>+ Add {key === "characters" ? "character" : "place"}</button>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div>
          <h2 className="text-sm font-extrabold text-forest">Style (written once, added to every picture prompt)</h2>
          <p className="hint">One paragraph: medium, palette, light, lens feel. Be specific, and change it only on purpose. Changing it later makes the old pictures stop matching.</p>
        </div>
        <textarea className="field min-h-[7rem]" aria-label="Style paragraph" value={p.style.look} maxLength={1500} onChange={(e) => setStyle({ look: e.target.value })}
          placeholder="Soft watercolor storybook look, muted teal and warm amber palette, gentle rim light, shallow depth of field, hand-painted textures." />
        <div className="grid gap-3 md:grid-cols-[1fr_12rem]">
          <div>
            <label className="label" htmlFor="an-neg">Always avoid</label>
            <input id="an-neg" className="field" value={p.style.negative} maxLength={600} placeholder="text, logos, extra fingers, photorealism" onChange={(e) => setStyle({ negative: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="an-aspect">Frame shape</label>
            <select id="an-aspect" className="field" value={p.style.aspect} onChange={(e) => setStyle({ aspect: e.target.value as Aspect })}>
              {ASPECTS.map((a) => <option key={a} value={a}>{a}{a === "16:9" ? " (widescreen)" : a === "9:16" ? " (vertical)" : a === "1:1" ? " (square)" : " (cinema)"}</option>)}
            </select>
          </div>
        </div>
      </div>
      {block("characters", "Cast", "Describe each person once, in the same words every time. This is the main defence against faces drifting from shot to shot.", LIMITS.characters)}
      {block("locations", "Places", "Recurring locations get the same treatment.", LIMITS.locations)}
    </div>
  );
}
