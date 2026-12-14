import { useEffect, useMemo, useState } from "react";
import { classifyAsset, IMAGE_RE, KIND_LABEL, type AssetKind } from "./assets";
import type { AssetFile } from "./AnimationStudio";
import type { AnimProject } from "./model";
import { useCopy } from "./ui";

const ORDER: AssetKind[] = ["character", "facial", "environment", "map", "prop", "other"];

/** Picks a folder on this computer and lists its pictures. Nothing is uploaded: the files stay where they are. */
export default function AssetsTab({ p, files, setFiles }: { p: AnimProject; files: AssetFile[]; setFiles: (f: AssetFile[]) => void }) {
  const [copied, copy] = useCopy();
  const [folder, setFolder] = useState("");
  const [skipped, setSkipped] = useState(0);

  const onPick = (list: FileList | null) => {
    if (!list || !list.length) return;
    const all = Array.from(list);
    const imgs = all.filter((f) => IMAGE_RE.test(f.name));
    setSkipped(all.length - imgs.length);
    const root = (imgs[0] ?? all[0]) as File & { webkitRelativePath?: string };
    setFolder((root.webkitRelativePath ?? "").split("/")[0] || "your folder");
    setFiles(imgs.map((f) => ({ name: f.name, file: f, info: classifyAsset(f.name, p) })).sort((a, b) => a.name.localeCompare(b.name)));
  };

  // Re-sort when the cast or places change (a new character makes more files match).
  const castKey = p.characters.map((c) => c.id + c.name).join("|") + "#" + p.locations.map((l) => l.id + l.name).join("|");
  useEffect(() => {
    if (!files.length) return;
    setFiles(files.map((f) => ({ ...f, info: classifyAsset(f.name, p) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [castKey]);

  const groups = useMemo(() => ORDER.map((k) => ({ k, items: files.filter((f) => f.info.kind === k) })).filter((g) => g.items.length), [files]);
  const nameOf = (ids: string[], list: { id: string; name: string }[]) => ids.map((id) => list.find((x) => x.id === id)?.name).filter(Boolean).join(", ");

  return (
    <div className="space-y-4">
      <div className="card space-y-2 text-sm">
        <h2 className="text-sm font-extrabold text-forest">Reference sheets on this computer</h2>
        <p className="hint">Choose the folder that holds your character sheets, environments, maps and props. Nothing is uploaded: Studio only reads the file names and shows previews here, then tells you which sheets to attach to each shot. You choose the folder again each time you open Studio.</p>
        <label className="btn inline-block cursor-pointer">
          Choose folder
          {/* webkitdirectory works in every browser, including Brave, Firefox and Safari on a computer. */}
          <input type="file" className="sr-only" multiple aria-label="Choose folder" {...({ webkitdirectory: "", directory: "" } as Record<string, string>)} onChange={(e) => { onPick(e.target.files); e.target.value = ""; }} />
        </label>
        {files.length > 0 && <p>{files.length} pictures from <b>{folder}</b>{skipped ? ` (${skipped} other files ignored)` : ""}.</p>}
      </div>

      {groups.map((g) => (
        <div key={g.k} className="card space-y-2">
          <h3 className="text-sm font-extrabold text-forest">{KIND_LABEL[g.k]} <span className="text-xs font-normal text-muted">{g.items.length}</span></h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.items.map((f) => <AssetCard key={f.name} f={f} who={nameOf(f.info.characterIds, p.characters)} where={nameOf(f.info.placeIds, p.locations)} copied={copied} copy={copy} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

function AssetCard({ f, who, where, copied, copy }: { f: AssetFile; who: string; where: string; copied: string; copy: (k: string, t: string) => Promise<void> }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const u = URL.createObjectURL(f.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [f.file]);
  return (
    <figure className="space-y-1 rounded-lg border border-line p-2 text-xs">
      {url && <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={f.name} loading="lazy" decoding="async" className="h-32 w-full rounded object-contain bg-white" /></a>}
      <figcaption className="break-words font-semibold">{f.name}</figcaption>
      {(who || where) && <p className="text-muted">{who ? `For ${who}` : ""}{who && where ? " · " : ""}{where ? `Place: ${where}` : ""}</p>}
      <button type="button" className="btn-alt !px-2 !py-0.5 text-xs" onClick={() => void copy(f.name, f.name)}>{copied === f.name ? "Copied ✓" : "Copy file name"}</button>
    </figure>
  );
}
