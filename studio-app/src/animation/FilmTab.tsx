import { useCallback, useEffect, useRef, useState } from "react";
import { cleanFilm, drawFrame, opaqueBox, FILM_H, FILM_LIMITS, FILM_W, frameCount, newLayer, type FilmImages, type FilmLayer } from "./film";
import { fileStem } from "./ui";
import { IMAGE_RE } from "./assets";
import type { AnimProject } from "./model";
import { addScene, applyView, copyScene, currentScene, deleteScene, MAX_SCENES, pickScene, renameScene, viewOf, type FilmBook, type FilmState } from "./filmBook";

type Bmp = ImageBitmap;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function pickMime(): { mime: string; ext: string } {
  const opts: [string, string][] = [["video/mp4;codecs=avc1", "mp4"], ["video/mp4", "mp4"], ["video/webm;codecs=vp9", "webm"], ["video/webm", "webm"]];
  for (const [m, e] of opts) { try { if (MediaRecorder.isTypeSupported(m)) return { mime: m, ext: e }; } catch { /* try the next */ } }
  return { mime: "", ext: "webm" };
}

function Slider({ label, value, min, max, step, onChange, suffix = "" }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; suffix?: string }) {
  return (
  <label className="block text-xs"><span className="label !mb-0">{label}: {Math.round(value * 100) / 100}{suffix}</span>
    <input type="range" className="w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} /></label>
  );
}

export default function FilmTab({ p, book, setBook }: { p: AnimProject; book: FilmBook; setBook: (fn: (b: FilmBook) => FilmBook) => void }) {
  const state = viewOf(book);
  const scene = currentScene(book);
  const setState = (fn: (s: FilmState) => FilmState) => setBook((b) => applyView(b, fn(viewOf(b))));
  const canvas = useRef<HTMLCanvasElement>(null);
  const bitmaps = useRef<{ plate: Bmp | null; sprites: Record<string, Bmp>; boxes: Record<string, { x: number; y: number; w: number; h: number }> }>({ plate: null, sprites: {}, boxes: {} });
  const [ready, setReady] = useState(0);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const { plate, sprites, layers, settings, selected } = state;
  const film = cleanFilm(settings);
  const sel = layers.find((l) => l.id === selected) ?? null;

  const images = useCallback((): FilmImages => ({ plate: bitmaps.current.plate, sprites: bitmaps.current.sprites, boxes: bitmaps.current.boxes }), []);

  useEffect(() => { setT(0); setPlaying(false); }, [scene.id]);

  // Decode the chosen pictures.
  useEffect(() => {
    let live = true;
    (async () => {
      bitmaps.current.plate = plate ? await createImageBitmap(plate).catch(() => null) : null;
      const next: Record<string, Bmp> = {};
      const boxes: Record<string, { x: number; y: number; w: number; h: number }> = {};
      for (const f of sprites) {
        const b = await createImageBitmap(f).catch(() => null);
        if (!b) continue;
        next[f.name] = b;
        try { const c = document.createElement("canvas"); c.width = b.width; c.height = b.height; const x = c.getContext("2d", { willReadFrequently: true }); if (x) { x.drawImage(b, 0, 0); boxes[f.name] = opaqueBox(x.getImageData(0, 0, b.width, b.height).data, b.width, b.height); } } catch { /* no alignment for this picture */ }
      }
      if (!live) return;
      bitmaps.current.sprites = next; bitmaps.current.boxes = boxes;
      setReady((n) => n + 1);
    })();
    return () => { live = false; };
  }, [plate, sprites]);

  // Draw the preview.
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const ctx = c.getContext("2d"); if (!ctx) return;
    drawFrame(ctx, c.width, c.height, layers, film, images(), t);
  }, [layers, film.seconds, film.pushIn, film.plateZoom, film.plateX, film.plateY, t, ready, images]); // eslint-disable-line react-hooks/exhaustive-deps

  // Play.
  useEffect(() => {
    if (!playing) return;
    let raf = 0; let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000; last = now;
      setT((cur) => { const n = cur + dt; return n >= film.seconds ? 0 : n; });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, film.seconds]);

  const upd = (id: string, patch: Partial<FilmLayer>) => setState((s) => ({ ...s, layers: s.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const names = sprites.map((f) => f.name);

  const addLayer = (name: string) => setState((s) => {
    if (s.layers.length >= FILM_LIMITS.layers) return s;
    const id = `l${Date.now().toString(36)}${s.layers.length}`;
    return { ...s, layers: [...s.layers, newLayer(id, name)], selected: id };
  });
  const move = (id: string, dir: 1 | -1) => setState((s) => {
    const i = s.layers.findIndex((l) => l.id === id); const j = i + dir;
    if (i < 0 || j < 0 || j >= s.layers.length) return s;
    const a = s.layers.slice(); [a[i], a[j]] = [a[j], a[i]];
    return { ...s, layers: a };
  });
  const removeLayer = (id: string) => setState((s) => ({ ...s, layers: s.layers.filter((l) => l.id !== id), selected: s.selected === id ? "" : s.selected }));

  const place = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!sel) return;
    const r = e.currentTarget.getBoundingClientRect();
    upd(sel.id, { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) });
  };

  const exportFilm = async () => {
    setPlaying(false); setBusy(true); setMsg("");
    try {
      if (typeof MediaRecorder === "undefined") throw new Error("This browser cannot record video. Use Chrome, Edge or Brave on a computer.");
      const c = document.createElement("canvas"); c.width = FILM_W; c.height = FILM_H;
      const ctx = c.getContext("2d"); if (!ctx) throw new Error("Could not start the canvas.");
      const { mime, ext } = pickMime();
      const stream = c.captureStream(0); // frames are sent one by one, exactly film.fps per second
      const track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
      const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 8_000_000 });
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
      const done = new Promise<void>((res) => { rec.onstop = () => res(); });
      const imgs = images();
      drawFrame(ctx, FILM_W, FILM_H, layers, film, imgs, 0);
      rec.start();
      track.requestFrame?.();
      const n = frameCount(film);
      const t0 = performance.now();
      for (let i = 0; i < n; i++) {
        drawFrame(ctx, FILM_W, FILM_H, layers, film, imgs, i / film.fps);
        track.requestFrame?.();
        setMsg(`Recording… ${Math.round(((i + 1) / n) * 100)}%`);
        const target = t0 + ((i + 1) * 1000) / film.fps;
        await wait(Math.max(0, target - performance.now()));
      }
      await wait(150);
      rec.stop();
      await done;
      const blob = new Blob(chunks, { type: mime || "video/webm" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = `${fileStem(p.title)}-${book.scenes.length > 1 ? `${fileStem(scene.name)}-` : ""}layered.${ext}`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      setMsg(ext === "mp4" ? "Done. Your MP4 was downloaded." : "Done. It was saved as WebM (this browser cannot make MP4). DaVinci Resolve, CapCut and most phones can open it, or Chrome and Edge make MP4 directly.");
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const pickPlate = (list: FileList | null) => { const f = list?.[0]; if (f && IMAGE_RE.test(f.name)) setState((s) => ({ ...s, plate: f })); };
  const pickSprites = (list: FileList | null) => {
    const fs = Array.from(list ?? []).filter((f) => IMAGE_RE.test(f.name));
    if (fs.length) setState((s) => ({ ...s, sprites: [...s.sprites.filter((o) => !fs.some((f) => f.name === o.name)), ...fs].sort((a, b) => a.name.localeCompare(b.name)) }));
  };

  return (
    <div className="space-y-4">
      <div className="card space-y-2 text-sm">
        <h2 className="text-sm font-extrabold text-forest">Scenes</h2>
        <p className="hint">Each scene has its own room picture, characters, positions and length. The character cut-outs are shared by all scenes, so you choose them once. Record each scene on its own, then join the videos in any editor.</p>
        <div className="flex flex-wrap gap-1">
          {book.scenes.map((s) => <button key={s.id} type="button" aria-pressed={s.id === scene.id} onClick={() => setBook((b) => pickScene(b, s.id))} className={`rounded-lg px-2 py-1 text-xs font-semibold ${s.id === scene.id ? "bg-sun text-onsun" : "border border-line hover:bg-forest/10"}`}>{s.name}</button>)}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs"><span className="label !mb-0">Name of this scene</span><input className="field" value={scene.name} maxLength={60} onChange={(e) => setBook((b) => renameScene(b, e.target.value))} aria-label="Scene name" /></label>
          <button type="button" className="btn-alt !px-2 !py-1 text-xs" disabled={book.scenes.length >= MAX_SCENES} onClick={() => setBook(addScene)}>+ New empty scene</button>
          <button type="button" className="btn-alt !px-2 !py-1 text-xs" disabled={book.scenes.length >= MAX_SCENES} onClick={() => setBook(copyScene)}>Copy this scene</button>
          <button type="button" className="btn-alt !px-2 !py-1 text-xs" disabled={book.scenes.length <= 1} onClick={() => { if (confirm(`Delete "${scene.name}"? Its room and character positions are removed. The cut-outs stay.`)) setBook(deleteScene); }}>Delete this scene</button>
        </div>
      </div>

      <div className="card space-y-2 text-sm">
        <h2 className="text-sm font-extrabold text-forest">Make the film (layered, free)</h2>
        <p className="hint">Pick the empty room picture and your character cut-outs (PNGs with a clear background). Click the preview to set where each character stands, add moves, then record a vertical 1080×1920 video. It runs in your browser: no AI, no credits, nothing uploaded. Your pictures, scenes and settings are remembered in this browser for this film.</p>
        <div className="flex flex-wrap gap-2">
          <label className="btn-alt cursor-pointer">{plate ? `Room: ${plate.name}` : "Choose the room picture"}<input type="file" accept="image/*" className="sr-only" aria-label="Choose room picture" onChange={(e) => { pickPlate(e.target.files); e.target.value = ""; }} /></label>
          <label className="btn-alt cursor-pointer">Choose character cut-outs<input type="file" accept="image/*" multiple className="sr-only" aria-label="Choose cut-outs" onChange={(e) => { pickSprites(e.target.files); e.target.value = ""; }} /></label>
        </div>
        {names.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {names.map((n) => <button key={n} type="button" className="rounded-lg border border-line px-2 py-1 text-xs hover:bg-forest/10" onClick={() => addLayer(n)}>+ Put {n} in the scene</button>)}
          </div>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-[auto_1fr]">
        <div className="space-y-2">
          <canvas ref={canvas} width={270} height={480} onPointerDown={place} className="rounded-lg border border-line bg-black" style={{ touchAction: "none", cursor: sel ? "crosshair" : "default" }} aria-label="Film preview" />
          <div className="flex items-center gap-2">
            <button type="button" className="btn-alt !px-3 !py-1 text-sm" onClick={() => setPlaying((v) => !v)}>{playing ? "Pause" : "Play"}</button>
            <input type="range" className="flex-1" min={0} max={film.seconds} step={0.04} value={Math.min(t, film.seconds)} onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} aria-label="Time" />
          </div>
          <p className="hint">{sel ? "Click the picture to put the feet of the selected character there." : "Add a character, then click the picture to place it."}</p>
        </div>

        <div className="space-y-3">
          <div className="card space-y-2">
            <h3 className="text-sm font-extrabold text-forest">Characters in this scene</h3>
            {layers.length === 0 && <p className="hint">None yet. Choose cut-outs above, then press a “+ Put … in the scene” button.</p>}
            <div className="flex flex-wrap gap-1">
              {layers.map((l) => <button key={l.id} type="button" onClick={() => setState((s) => ({ ...s, selected: l.id }))} aria-pressed={l.id === selected} className={`rounded-lg px-2 py-1 text-xs font-semibold ${l.id === selected ? "bg-sun text-onsun" : "border border-line hover:bg-forest/10"}`}>{l.name}</button>)}
            </div>
            {sel && (
              <div className="grid gap-2 sm:grid-cols-2">
                <Slider label="Left to right" value={sel.x} min={0} max={1} step={0.005} onChange={(n) => upd(sel.id, { x: n })} />
                <Slider label="Up and down (feet)" value={sel.y} min={0.3} max={1} step={0.005} onChange={(n) => upd(sel.id, { y: n })} />
                <Slider label="Size (height)" value={sel.height} min={0.05} max={0.8} step={0.005} onChange={(n) => upd(sel.id, { height: n })} />
                <Slider label="Sway" value={sel.sway} min={0} max={6} step={0.1} suffix="°" onChange={(n) => upd(sel.id, { sway: n })} />
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!sel.flip} onChange={(e) => upd(sel.id, { flip: e.target.checked })} /> Face the other way (mirror)</label>
                <div className="flex items-center gap-1 text-xs"><span className="label !mb-0">Stands</span><button type="button" className="btn-alt !px-2 !py-0.5 text-xs" onClick={() => move(sel.id, 1)}>In front</button><button type="button" className="btn-alt !px-2 !py-0.5 text-xs" onClick={() => move(sel.id, -1)}>Behind</button></div>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={sel.shadow} onChange={(e) => upd(sel.id, { shadow: e.target.checked })} /> Soft shadow under the feet</label>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={sel.slideTo !== null} onChange={(e) => upd(sel.id, { slideTo: e.target.checked ? Math.min(1, sel.x + 0.15) : null })} /> Slide across during the film</label>
                {sel.slideTo !== null && <Slider label="Slide to (left to right)" value={sel.slideTo} min={0} max={1} step={0.005} onChange={(n) => upd(sel.id, { slideTo: n })} />}
                <div className="space-y-1 text-xs sm:col-span-2">
                  <label className="label !mb-0" htmlFor="film-alt">Second picture (eyes closed, or another pose)</label>
                  <select id="film-alt" className="field" value={sel.altName} onChange={(e) => upd(sel.id, { altName: e.target.value, blinkEvery: e.target.value && !sel.blinkEvery ? 3 : sel.blinkEvery })}>
                    <option value="">None</option>
                    {names.filter((n) => n !== sel.name).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                  {sel.altName && <Slider label="Show it every (seconds)" value={sel.blinkEvery} min={0.5} max={10} step={0.5} onChange={(n) => upd(sel.id, { blinkEvery: n })} />}
                </div>
                <button type="button" className="btn-alt !px-2 !py-1 text-xs" onClick={() => removeLayer(sel.id)}>Remove {sel.name}</button>
              </div>
            )}
          </div>

          <div className="card space-y-2">
            <h3 className="text-sm font-extrabold text-forest">The film</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <Slider label="Length" value={settings.seconds} min={1} max={FILM_LIMITS.seconds} step={1} suffix=" s" onChange={(n) => setState((s) => ({ ...s, settings: { ...s.settings, seconds: n } }))} />
              <Slider label="Zoom into the room" value={film.plateZoom ?? 1} min={1} max={3} step={0.05} suffix="×" onChange={(n) => setState((s) => ({ ...s, settings: { ...s.settings, plateZoom: n } }))} />
              <Slider label="Look left to right" value={film.plateX ?? 0.5} min={0} max={1} step={0.01} onChange={(n) => setState((s) => ({ ...s, settings: { ...s.settings, plateX: n } }))} />
              <Slider label="Look up and down" value={film.plateY ?? 0.5} min={0} max={1} step={0.01} onChange={(n) => setState((s) => ({ ...s, settings: { ...s.settings, plateY: n } }))} />
              <Slider label="Slow push-in" value={settings.pushIn} min={0} max={30} step={1} suffix="%" onChange={(n) => setState((s) => ({ ...s, settings: { ...s.settings, pushIn: n } }))} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn" disabled={busy || !plate} onClick={() => void exportFilm()}>{busy ? "Recording…" : `Record ${film.seconds}s video`}</button>
              <span className="text-xs text-muted" role="status">{msg || (plate ? "Keep this tab open while it records (it records in real time)." : "Choose the room picture first.")}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
