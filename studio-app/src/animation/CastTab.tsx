import { ASPECTS, LIMITS, type Aspect } from "./model";
import { CHARACTER_SAMPLE, CHARACTER_TEMPLATE, composeCastPrompt } from "./compose";
import { useCopy, type TabProps } from "./ui";

type ListKey = "characters" | "locations" | "props";

export default function CastTab({ p, mutate }: TabProps) {
  const [copied, copy] = useCopy();

  const setStyle = (patch: Partial<typeof p.style>) => mutate((c) => ({ ...c, style: { ...c.style, ...patch } }));
  const edit = (key: ListKey, id: string, patch: { name?: string; look?: string }) => mutate((c) => ({ ...c, [key]: c[key].map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const add = (key: ListKey) => mutate((c) => ({ ...c, [key]: [...c[key], { id: crypto.randomUUID(), name: key === "characters" ? "New character" : key === "props" ? "New prop" : "New place", look: "" }] }));
  const remove = (key: ListKey, id: string, name: string) => {
    const used = p.shots.filter((s) => (key === "characters" ? s.characterIds.includes(id) : key === "props" ? (s.propIds ?? []).includes(id) : s.locationId === id)).length;
    if (!confirm(used ? `Remove ${name}? It is used in ${used} shot${used > 1 ? "s" : ""}; it will be untagged from them.` : `Remove ${name}?`)) return;
    mutate((c) => ({
      ...c,
      [key]: c[key].filter((x) => x.id !== id),
      shots: c.shots.map((s) => (key === "characters" ? { ...s, characterIds: s.characterIds.filter((x) => x !== id) } : key === "props" ? { ...s, propIds: (s.propIds ?? []).filter((x) => x !== id) } : s.locationId === id ? { ...s, locationId: "" } : s)),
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
            placeholder={key === "characters" ? "Age, build, hair, clothes, one distinctive item. Visual facts only." : key === "props" ? "Size, material, color, wear, one distinctive detail. Visual facts only." : "Key objects, materials, light, mood."} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-alt text-xs" onClick={() => void copy(x.id, composeCastPrompt(p, key === "characters" ? "character" : key === "props" ? "prop" : "place", x.name, x.look))}>
              {copied === x.id ? "Copied ✓" : key === "characters" ? "Copy reference-sheet prompt" : key === "props" ? "Copy prop-sheet prompt" : "Copy establishing-picture prompt"}
            </button>
            <span className="hint">Make this picture once in ChatGPT, then attach it whenever you generate shots with {key === "characters" ? "this character" : key === "props" ? "this prop" : "this place"}.</span>
          </div>
        </div>
      ))}
      <button type="button" className="btn-alt" disabled={p[key].length >= max} onClick={() => add(key)}>+ Add {key === "characters" ? "character" : key === "props" ? "prop" : "place"}</button>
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
      <details className="card">
        <summary className="cursor-pointer text-sm font-extrabold text-forest">How to write a character (template, sample and steps)</summary>
        <div className="mt-3 space-y-3 text-sm">
          <div>
            <p className="label">Fill-in template</p>
            <p className="rounded-lg border border-line bg-forest/5 p-2">{CHARACTER_TEMPLATE}</p>
            <button type="button" className="btn-alt mt-2 text-xs" onClick={() => void copy("tpl", CHARACTER_TEMPLATE)}>{copied === "tpl" ? "Copied ✓" : "Copy template"}</button>
          </div>
          <div>
            <p className="label">Sample (what a good one reads like)</p>
            <p className="rounded-lg border border-line bg-forest/5 p-2">{CHARACTER_SAMPLE.look}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn-alt text-xs" onClick={() => void copy("sample", CHARACTER_SAMPLE.look)}>{copied === "sample" ? "Copied ✓" : "Copy sample"}</button>
              <button type="button" className="btn-alt text-xs" disabled={p.characters.length >= LIMITS.characters}
                onClick={() => mutate((c) => ({ ...c, characters: [...c.characters, { id: crypto.randomUUID(), ...CHARACTER_SAMPLE }] }))}>Add the sample as a character to edit</button>
            </div>
          </div>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Write the look in one or two sentences using the template. Keep to things you can see.</li>
            <li>Leave out mood and action (angry, running). Those belong in the shot, not the character.</li>
            <li>Use the same words every time. Do not reword the look between shots.</li>
            <li>Press <b>Copy reference-sheet prompt</b> and paste it into ChatGPT. Make the sheet once and pick the best result.</li>
            <li>Attach that picture whenever you generate a shot with this character.</li>
          </ol>
        </div>
      </details>
      {block("characters", "Cast", "Describe each person once, in the same words every time. This is the main defence against faces drifting from shot to shot.", LIMITS.characters)}
      {block("locations", "Places", "Recurring locations get the same treatment.", LIMITS.locations)}
      {block("props", "Props", "Objects that come back (a key, a compass, a coat). Describe each once, then tag it into the shots that show it so it never changes between shots.", LIMITS.props)}
    </div>
  );
}
