import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CAPTION_LIMITS, cleanFilm, drawFrame, opaqueBox, FILM_H, FILM_LIMITS, FILM_W, frameCount, newLayer, partsAt, timeline, type FilmImages, type FilmLayer } from "./film";
import { fileStem } from "./ui";
import { IMAGE_RE } from "./assets";
import type { AnimProject } from "./model";
import { backupBlob, readBackup } from "./filmBackup";
import { encodeMp4 } from "./filmEncode";
import { decodeMusic, mixFilm, startMicRecording, type SceneAudio } from "./filmAudio";
import { checkScene } from "./filmCheck";
import { PACK_README, packFolder, packNotes, packPrompt } from "./videoPack";
import { addScene, addSound, addTitleCard, removeSound, setSceneMusic, updateSound, MAX_SOUNDS, applyView, copyCharactersFromPrevious, copyScene, previousScene, currentScene, deleteScene, MAX_SCENES, depthSize, pickScene, renameScene, rememberSize, secondPictures, setFade, sizeEverywhere, spriteUsage, otherScenesUsing, swapPicture, standardSize, toggleMain, viewOf, type FilmBook, type FilmScene, type FilmState, type SceneMusic, type SceneSound } from "./filmBook";

type Bmp = ImageBitmap;

/** Small preview pictures (object URLs) for the cut-outs, by file name. They are released when the cut-outs change or the tab closes. */
function useThumbs(files: File[]): Map<string, string> {
  const [m, setM] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const next = new Map<string, string>();
    for (const f of files) next.set(f.name, URL.createObjectURL(f));
    setM(next);
    return () => { for (const u of next.values()) URL.revokeObjectURL(u); };
  }, [files]);
  return m;
}

/** "Scene 11b" -> "11b", for short badges. */
const shortScene = (n: string) => n.replace(/^Scene\s+/i, "");
/** Makes "Mika_Reyes_walking-with lantern.png" and "mika reyes walking" match. */
const norm = (n: string) => n.toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function pickMime(): { mime: string; ext: string } {
  const opts: [string, string][] = [["video/mp4;codecs=avc1", "mp4"], ["video/mp4", "mp4"], ["video/webm;codecs=vp9", "webm"], ["video/webm", "webm"]];
  for (const [m, e] of opts) { try { if (MediaRecorder.isTypeSupported(m)) return { mime: m, ext: e }; } catch { /* try the next */ } }
  return { mime: "", ext: "webm" };
}

function Slider({ label, value, min, max, step, onChange, suffix = "" }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; suffix?: string }) {
  return (
  <div className="text-xs">
    <div className="flex items-center justify-between gap-2"><span className="label !mb-0">{label}</span>
      <span className="flex items-center gap-1"><input type="number" className="field !w-20 !px-1 !py-0.5 text-right text-xs" min={min} max={max} step={step} value={Math.round(value * 1000) / 1000}
        onChange={(e) => { const n = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n))); }} aria-label={`${label} (type a number)`} />{suffix && <span>{suffix}</span>}</span></div>
    <input type="range" className="w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
  </div>
  );
}

/** A small player so a sound can be heard before it is used. */
function SoundPlayer({ file }: { file: File }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <audio controls src={url} className="h-8 max-w-full" aria-label={`Listen to ${file.name}`} />;
}

type FilmPart = { layers: FilmLayer[]; film: ReturnType<typeof cleanFilm>; imgs: FilmImages; sounds?: SceneSound[]; music?: SceneMusic | null };

export default function FilmTab({ p, book, setBook }: { p: AnimProject; book: FilmBook; setBook: (fn: (b: FilmBook) => FilmBook) => void }) {
  const state = viewOf(book);
  const scene = currentScene(book);
  const setState = (fn: (s: FilmState) => FilmState) => setBook((b) => applyView(b, fn(viewOf(b))));
  const canvas = useRef<HTMLCanvasElement>(null);
  const bitmaps = useRef<{ plate: Bmp | null; foreground: Bmp | null; sprites: Record<string, Bmp>; boxes: Record<string, { x: number; y: number; w: number; h: number }> }>({ plate: null, foreground: null, sprites: {}, boxes: {} });
  const [ready, setReady] = useState(0);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const mic = useRef<{ stop: () => Promise<File> } | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [micSecs, setMicSecs] = useState(0);
  useEffect(() => {
    if (!micOn) return;
    const t0 = Date.now(); setMicSecs(0);
    const id = window.setInterval(() => setMicSecs(Math.floor((Date.now() - t0) / 1000)), 250);
    return () => window.clearInterval(id);
  }, [micOn]);
  const startMic = async (kind: "voice" | "effect") => {
    setMsg("");
    try { mic.current = await startMicRecording(); micKind.current = kind; setMicOn(true); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Could not start the microphone."); }
  };
  const micKind = useRef<"voice" | "effect">("voice");
  const stopMic = async () => {
    const m = mic.current; mic.current = null; setMicOn(false);
    if (!m) return;
    try { const f = await m.stop(); setBook((b) => addSound(b, f, micKind.current, 0)); setMsg("Recording added. Set where it starts below, and listen to it."); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Could not save the recording."); }
  };
  const { plate, foreground, sprites, layers, settings, selected } = state;
  const film = cleanFilm(settings);
  const sel = layers.find((l) => l.id === selected) ?? null;

  const images = useCallback((): FilmImages => ({ plate: bitmaps.current.plate, foreground: bitmaps.current.foreground, sprites: bitmaps.current.sprites, boxes: bitmaps.current.boxes }), []);

  useEffect(() => { setT(0); setPlaying(false); }, [scene.id]);

  // Decode the chosen pictures.
  useEffect(() => {
    let live = true;
    (async () => {
      bitmaps.current.plate = plate ? await createImageBitmap(plate).catch(() => null) : null;
      bitmaps.current.foreground = foreground ? await createImageBitmap(foreground).catch(() => null) : null;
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
  }, [plate, foreground, sprites]);

  // Draw the preview.
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const ctx = c.getContext("2d"); if (!ctx) return;
    drawFrame(ctx, c.width, c.height, layers, film, images(), t);
  }, [layers, film.seconds, film.pushIn, film.plateZoom, film.plateX, film.plateY, JSON.stringify(film.captions), t, ready, images]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // With depth on, moving a character's feet up or down the picture resizes it (farther up = smaller), unless the size itself is being set.
  const upd = (id: string, patch: Partial<FilmLayer>) => setState((s) => {
    const st = cleanFilm(s.settings);
    return { ...s, layers: s.layers.map((l) => {
      if (l.id !== id) return l;
      const p = st.depth && patch.y !== undefined && patch.height === undefined && patch.y !== l.y ? { ...patch, height: depthSize(l.height, l.y, patch.y, st.horizon ?? 0.2) } : patch;
      return { ...l, ...p };
    }) };
  });
  /** Edit this scene's caption list. Text is kept as typed here; empty captions are dropped when the film is drawn or recorded. */
  const setCaptions = (fn: (a: NonNullable<typeof settings.captions>) => NonNullable<typeof settings.captions>) => setState((s) => ({ ...s, settings: { ...s.settings, captions: fn(s.settings.captions ?? []) } }));
  const names = sprites.map((f) => f.name);
  const thumbs = useThumbs(sprites);
  const usage = spriteUsage(book);

  const addLayer = (name: string) => setState((s) => {
    if (s.layers.length >= FILM_LIMITS.layers) return s;
    const id = `l${Date.now().toString(36)}${s.layers.length}`;
    const std = standardSize(book, name);
    const layer = newLayer(id, name);
    return { ...s, layers: [...s.layers, std === null ? layer : { ...layer, height: std }], selected: id };
  });
  const move = (id: string, dir: 1 | -1) => setState((s) => {
    const i = s.layers.findIndex((l) => l.id === id); const j = i + dir;
    if (i < 0 || j < 0 || j >= s.layers.length) return s;
    const a = s.layers.slice(); [a[i], a[j]] = [a[j], a[i]];
    return { ...s, layers: a };
  });
  const removeLayer = (id: string) => setState((s) => ({ ...s, layers: s.layers.filter((l) => l.id !== id), selected: s.selected === id ? "" : s.selected }));

  // Click a character to pick it and drag it. Click an empty spot to move the picked character's feet there.
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const frac = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { fx: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), fy: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { fx, fy } = frac(e);
    // The sprite picture is about as wide as it is tall in frame terms; its figure fills roughly the middle 70% of that width.
    const hit = [...layers].reverse().find((l) => Math.abs(fx - l.x) <= l.height * 0.35 && fy <= l.y + 0.01 && fy >= l.y - l.height);
    const target = hit ?? sel;
    if (!target) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (hit) { drag.current = { id: hit.id, dx: hit.x - fx, dy: hit.y - fy }; setState((s) => ({ ...s, selected: hit.id })); }
    else { drag.current = { id: target.id, dx: 0, dy: 0 }; upd(target.id, { x: fx, y: fy }); }
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current; if (!d || e.buttons === 0) return;
    const { fx, fy } = frac(e);
    upd(d.id, { x: Math.min(1, Math.max(0, fx + d.dx)), y: Math.min(1, Math.max(0, fy + d.dy)) });
  };
  const onUp = () => { drag.current = null; };
  const [guide, setGuide] = useState(true);
  const [listTab, setListTab] = useState<"main" | "other" | "scene" | null>(null);
  const [query, setQuery] = useState("");
  const [swapOpen, setSwapOpen] = useState(false);
  const [swapQuery, setSwapQuery] = useState("");
  const [swapAll, setSwapAll] = useState(false);
  const [showSeconds, setShowSeconds] = useState(false);
  /** Spread the characters evenly from left to right, keeping their order and their up-and-down positions. */
  const spreadOut = () => setState((s) => {
    if (s.layers.length < 2) return s;
    const order = [...s.layers].sort((a, b) => a.x - b.x).map((l) => l.id);
    const xs = new Map(order.map((id, i) => [id, 0.16 + (i * 0.68) / (order.length - 1)]));
    return { ...s, layers: s.layers.map((l) => ({ ...l, x: Math.round((xs.get(l.id) ?? l.x) * 1000) / 1000 })) };
  });

  /** Joins the scenes into one frame sequence. Between scenes the next one fades in over the end of the last (the "fade" setting). */
  const joinParts = (parts: FilmPart[]) => {
    const fps = parts[0].film.fps;
    const counts = parts.map((x) => frameCount(x.film));
    const tl = timeline(counts, parts.length > 1 ? book.fade : 0, fps);
    let tmp: HTMLCanvasElement | null = null;
    const draw = (ctx: CanvasRenderingContext2D, k: number) => {
      for (const a of partsAt(tl, counts, k)) {
        const part = parts[a.scene];
        if (a.alpha >= 1) { drawFrame(ctx, FILM_W, FILM_H, part.layers, part.film, part.imgs, a.i / fps); continue; }
        if (!tmp) { tmp = document.createElement("canvas"); tmp.width = FILM_W; tmp.height = FILM_H; }
        const t = tmp.getContext("2d"); if (!t) continue;
        drawFrame(t, FILM_W, FILM_H, part.layers, part.film, part.imgs, a.i / fps);
        ctx.globalAlpha = a.alpha; ctx.drawImage(tmp, 0, 0); ctx.globalAlpha = 1;
      }
    };
    return { fps, total: tl.total, draw, tl, counts };
  };

  /** Records one or more scenes, one after the other, into a single video file. */
  const record = async (parts: FilmPart[], fileName: string) => {
    setPlaying(false); setBusy(true); setMsg("");
    const save = (blob: Blob, ext: string) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = `${fileName}.${ext}`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    try {
      // First choice: render frame by frame (faster than real time, exactly 24 fps, no dropped frames).
      try {
        const { fps: fps0, total, draw, tl, counts } = joinParts(parts);
        const t0 = performance.now();
        let audio = null as ReturnType<typeof mixFilm>;
        const wantsSound = !!book.music || parts.some((x) => x.music || (x.sounds?.length ?? 0) > 0);
        if (wantsSound) {
          try {
            const sr = 48000;
            const gm = book.music ? await decodeMusic(book.music) : null;
            const scenesAudio: SceneAudio[] = [];
            for (let j = 0; j < parts.length; j++) {
              const x = parts[j];
              const sm = x.music ? await decodeMusic(x.music.file) : null;
              const snds: SceneAudio["sounds"] = [];
              for (const sd of x.sounds ?? []) { const d = await decodeMusic(sd.file); snds.push({ channels: d.channels, start: sd.start, volume: sd.volume }); }
              scenesAudio.push({ start: tl.starts[j] / fps0, seconds: counts[j] / fps0, music: sm && x.music ? { channels: sm.channels, volume: x.music.volume } : null, sounds: snds });
            }
            audio = mixFilm(sr, total / fps0, gm ? { channels: gm.channels, volume: book.musicVolume } : null, scenesAudio);
          } catch (e) { setMsg(e instanceof Error ? e.message : "Could not read a sound file."); }
        }
        const blob = await encodeMp4({
          width: FILM_W, height: FILM_H, fps: fps0, frames: total, draw, audio, onNote: (m) => setMsg(m),
          onProgress: (done) => setMsg(`Rendering… ${Math.round((done / total) * 100)}%`),
        });
        if (blob) { save(blob, "mp4"); setMsg(`Done${audio ? " (with sound)" : ""}. Your MP4 was downloaded (${Math.round((performance.now() - t0) / 1000)} s to render).`); return; }
      } catch (e) { console.warn("Frame-by-frame render failed, using the real-time recorder.", e); setMsg("Using the slower real-time recorder…"); }
      if (book.music || parts.some((x) => x.music || (x.sounds?.length ?? 0) > 0)) setMsg("Using the slower real-time recorder. It cannot add sound, so this video has none.");
      if (typeof MediaRecorder === "undefined") throw new Error("This browser cannot record video. Use Chrome, Edge or Brave on a computer.");
      const c = document.createElement("canvas"); c.width = FILM_W; c.height = FILM_H;
      const ctx = c.getContext("2d"); if (!ctx) throw new Error("Could not start the canvas.");
      const { mime, ext } = pickMime();
      const stream = c.captureStream(0); // frames are sent one by one, exactly 24 per second
      const track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
      const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 8_000_000 });
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
      const done = new Promise<void>((res) => { rec.onstop = () => res(); });
      const { fps, total, draw } = joinParts(parts);
      draw(ctx, 0);
      rec.start();
      track.requestFrame?.();
      const t0 = performance.now();
      for (let k = 0; k < total; k++) {
        draw(ctx, k);
        track.requestFrame?.();
        setMsg(`Recording… ${Math.round(((k + 1) / total) * 100)}%`);
        const target = t0 + ((k + 1) * 1000) / fps;
        await wait(Math.max(0, target - performance.now()));
      }
      await wait(150);
      rec.stop();
      await done;
      const blob = new Blob(chunks, { type: mime || "video/webm" });
      save(blob, ext);
      setMsg(ext === "mp4" ? "Done. Your MP4 was downloaded." : "Done. It was saved as WebM (this browser cannot make MP4). DaVinci Resolve, CapCut and most phones can open it, or Chrome and Edge make MP4 directly.");
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const exportFilm = () => record([{ layers, film, imgs: images(), sounds: scene.sounds, music: scene.music }], `${fileStem(p.title)}-${book.scenes.length > 1 ? `${fileStem(scene.name)}-` : ""}layered`);

  const sceneImages = async (sc: FilmScene): Promise<{ imgs: FilmImages; close: () => void }> => {
    const pl = sc.plate ? await createImageBitmap(sc.plate).catch(() => null) : null;
    const fg = sc.foreground ? await createImageBitmap(sc.foreground).catch(() => null) : null;
    return { imgs: { plate: pl, foreground: fg, sprites: bitmaps.current.sprites, boxes: bitmaps.current.boxes }, close: () => { pl?.close(); fg?.close(); } };
  };
  /** Makes a plain dark-teal 1080x1920 background picture for a title card. */
  const makeTitleCard = async () => {
    const c = document.createElement("canvas"); c.width = FILM_W; c.height = FILM_H;
    const g = c.getContext("2d"); if (!g) { setMsg("Could not make the title card background."); return; }
    const grad = g.createLinearGradient(0, 0, 0, FILM_H); grad.addColorStop(0, "#14383a"); grad.addColorStop(1, "#0b1f2a");
    g.fillStyle = grad; g.fillRect(0, 0, FILM_W, FILM_H);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
    if (!blob) { setMsg("Could not make the title card background."); return; }
    setBook((b) => addTitleCard(b, new File([blob], "title-card-background.png", { type: "image/png" })));
    setMsg("Title card added at the end. Add your book cover as a cut-out and place it in the middle (shadow off, sway 0), then edit the caption.");
  };
  const missingRoom = book.scenes.filter((x) => !x.plate).map((x) => x.name);
  /** Length in seconds of the joined video for these scenes (with the fade between them). */
  const secondsOf = (list: FilmScene[]) => {
    if (!list.length) return "0";
    const fs = list.map((x) => cleanFilm(x.settings));
    const tl = timeline(fs.map(frameCount), book.fade, fs[0].fps);
    return `${(Math.round((tl.total / fs[0].fps) * 10) / 10).toString()}`;
  };
  const allSeconds = secondsOf(book.scenes);
  const [rangeFrom, setRangeFrom] = useState(1);
  const [rangeTo, setRangeTo] = useState(2);
  const rFrom = Math.min(Math.max(1, rangeFrom), book.scenes.length), rTo = Math.min(Math.max(rFrom, rangeTo), book.scenes.length);
  const rangeScenes = book.scenes.slice(rFrom - 1, rTo);
  const exportScenes = async (list: FilmScene[], fileName: string) => {
    setBusy(true); setMsg("Getting the scenes ready…");
    const opened: { imgs: FilmImages; close: () => void }[] = [];
    try {
      for (const sc of list) opened.push(await sceneImages(sc));
    } catch { setBusy(false); setMsg("Could not read one of the pictures."); opened.forEach((o) => o.close()); return; }
    setBusy(false);
    await record(list.map((sc, i) => ({ layers: sc.layers, film: cleanFilm(sc.settings), imgs: opened[i].imgs, sounds: sc.sounds, music: sc.music })), fileName);
    opened.forEach((o) => o.close());
  };
  const exportAll = () => exportScenes(book.scenes, `${fileStem(p.title)}-all-scenes`);
  const exportRange = () => exportScenes(rangeScenes, `${fileStem(p.title)}-scenes-${rFrom}-to-${rTo}`);
  const rangeMissing = rangeScenes.filter((x) => !x.plate).length > 0;

  const saveBackup = async () => {
    setBusy(true); setMsg("Making the backup…");
    try {
      const blob = await backupBlob(book, p.title);
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${fileStem(p.title)}-film-backup.zip`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      setMsg(`Backup saved (${(blob.size / 1048576).toFixed(1)} MB). Keep it somewhere safe, like your Drive folder.`);
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  /** A zip for a video AI (Higgsfield, Google Flow): per scene, the first and last frames built here, a motion prompt and notes. Nothing is uploaded. */
  const makePack = async (list: FilmScene[]) => {
    if (!list.length) return;
    setBusy(true); setMsg("Making the video AI pack…");
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      zip.file("README.txt", PACK_README);
      const all: string[] = [];
      const c = document.createElement("canvas"); c.width = FILM_W; c.height = FILM_H;
      const g = c.getContext("2d"); if (!g) throw new Error("Could not start the canvas.");
      const png = () => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Could not save a picture."))), "image/png"));
      for (let i = 0; i < list.length; i++) {
        const sc = list[i];
        setMsg(`Making the video AI pack… scene ${i + 1} of ${list.length}`);
        const f = cleanFilm(sc.settings);
        const plain = { ...f, captions: [], pushIn: 0 };
        const { imgs, close } = await sceneImages(sc);
        try {
          const dir = zip.folder(packFolder(i, sc.name)); if (!dir) continue;
          drawFrame(g, FILM_W, FILM_H, sc.layers, plain, imgs, 0); dir.file("start.png", await png());
          drawFrame(g, FILM_W, FILM_H, sc.layers, plain, imgs, f.seconds); dir.file("end.png", await png());
          const prompt = packPrompt(sc, f);
          dir.file("prompt.txt", prompt); dir.file("notes.txt", packNotes(sc, f));
          all.push(`${sc.name} (${f.seconds} s)\n${prompt}`);
        } finally { close(); }
      }
      zip.file("all-prompts.txt", all.join("\n\n----\n\n"));
      const blob = await zip.generateAsync({ type: "blob" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${fileStem(p.title)}-video-ai-pack.zip`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      setMsg(`Video AI pack saved (${list.length} scene${list.length === 1 ? "" : "s"}, ${(blob.size / 1048576).toFixed(1)} MB).`);
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const openBackup = async (list: FileList | null) => {
    const f = list?.[0]; if (!f) return;
    if (!confirm("Opening a backup replaces everything in this film's Make the film tab (all scenes, rooms and cut-outs). Continue?")) return;
    setBusy(true); setMsg("Opening the backup…");
    try { const b = await readBackup(f); setBook(() => b); setT(0); setMsg(`Backup opened: ${b.scenes.length} scene${b.scenes.length === 1 ? "" : "s"}, ${b.sprites.length} cut-out${b.sprites.length === 1 ? "" : "s"}.`); }
    catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const pickPlate = (list: FileList | null) => { const f = list?.[0]; if (f && IMAGE_RE.test(f.name)) setState((s) => ({ ...s, plate: f })); };
  const pickForeground = (list: FileList | null) => { const f = list?.[0]; if (f && IMAGE_RE.test(f.name)) setState((s) => ({ ...s, foreground: f })); };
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
          <button type="button" className="btn-alt !px-2 !py-1 text-xs" disabled={book.scenes.length >= MAX_SCENES} onClick={() => void makeTitleCard()}>+ Add a title card at the end</button>
          <button type="button" className="btn-alt !px-2 !py-1 text-xs" disabled={book.scenes.length <= 1} onClick={() => { if (confirm(`Delete "${scene.name}"? Its room and character positions are removed. The cut-outs stay.`)) setBook(deleteScene); }}>Delete this scene</button>
        </div>
        {book.scenes.length > 1 && missingRoom.length > 0 && <p className="hint">Choose a room picture for {missingRoom.join(", ")} before recording all scenes.</p>}
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
          <button type="button" className="btn-alt !px-2 !py-1 text-xs" disabled={busy} onClick={() => void saveBackup()}>Save a backup file</button>
          <label className="btn-alt !px-2 !py-1 cursor-pointer text-xs">Open a backup file<input type="file" accept=".zip,application/zip" className="sr-only" aria-label="Open backup file" disabled={busy} onChange={(e) => { void openBackup(e.target.files); e.target.value = ""; }} /></label>
          <span className="hint">The backup holds every scene, room, cut-out and setting in one .zip. It is made here; nothing is uploaded.</span>
        </div>
      </div>

      <div className="card space-y-2 text-sm">
        <h2 className="text-sm font-extrabold text-forest">Make the film (layered, free)</h2>
        <p className="hint">Pick the empty room picture and your character cut-outs (PNGs with a clear background). Click the preview to set where each character stands, add moves, then record a vertical 1080×1920 video. It runs in your browser: no AI, no credits, nothing uploaded. Your pictures, scenes and settings are remembered in this browser for this film.</p>
        <div className="flex flex-wrap gap-2">
          <label className="btn-alt cursor-pointer">{plate ? `Room: ${plate.name}` : "Choose the room picture"}<input type="file" accept="image/*" className="sr-only" aria-label="Choose room picture" onChange={(e) => { pickPlate(e.target.files); e.target.value = ""; }} /></label>
          <label className="btn-alt cursor-pointer">{foreground ? `In front: ${foreground.name}` : "Choose a foreground picture (optional)"}<input type="file" accept="image/*" className="sr-only" aria-label="Choose foreground picture" onChange={(e) => { pickForeground(e.target.files); e.target.value = ""; }} /></label>
          {foreground && <button type="button" className="btn-alt !px-2 !py-1 text-xs" onClick={() => setState((s) => ({ ...s, foreground: null }))}>Remove foreground</button>}
          <label className="btn-alt cursor-pointer">Choose character cut-outs<input type="file" accept="image/*" multiple className="sr-only" aria-label="Choose cut-outs" onChange={(e) => { pickSprites(e.target.files); e.target.value = ""; }} /></label>
        </div>
        <p className="hint">A foreground picture is see-through, the same shape as the room, and is drawn over the characters. Use it for a table edge or a plant so characters can stand behind it.</p>
        {names.length > 0 && (() => {
          const seconds = secondPictures(book);
          const isMain = (n: string) => book.mains.includes(n);
          const mainNames = names.filter(isMain);
          const otherAll = names.filter((n) => !isMain(n));
          const otherNames = showSeconds ? otherAll : otherAll.filter((n) => !seconds.has(n));
          const hidden = otherAll.length - otherNames.length;
          const inScene = names.filter((n) => layers.some((l) => l.name === n || l.altName === n));
          const tab = listTab ?? (mainNames.length ? "main" : "other");
          const q = norm(query);
          const shown = q ? names.filter((n) => norm(n).includes(q)) : tab === "main" ? mainNames : tab === "scene" ? inScene : otherNames;
          const tabBtn = (id: "main" | "other" | "scene", label: string) => <button type="button" aria-pressed={!q && tab === id} onClick={() => { setListTab(id); setQuery(""); }} className={`rounded-lg px-2 py-1 text-xs font-semibold ${!q && tab === id ? "bg-sun text-onsun" : "border border-line hover:bg-forest/10"}`}>{label}</button>;
          return (
            <div className="space-y-1" data-testid="cutout-list">
              <div className="flex flex-wrap items-center gap-1">
                {tabBtn("scene", `In this scene (${inScene.length})`)}
                {tabBtn("main", `Main characters (${mainNames.length})`)}
                {tabBtn("other", `Other cut-outs (${otherNames.length})`)}
                <input type="search" className="field !w-44 !py-0.5 text-xs" placeholder="Search pictures" aria-label="Search cut-outs" value={query} onChange={(e) => setQuery(e.target.value)} />
                {!q && tab === "other" && seconds.size > 0 && <label className="ml-2 flex items-center gap-1 text-xs"><input type="checkbox" checked={showSeconds} onChange={(e) => setShowSeconds(e.target.checked)} /> Show second pictures (blink copies){!showSeconds && hidden > 0 ? ` – ${hidden} hidden` : ""}</label>}
              </div>
              {shown.length === 0 && <p className="hint">{q ? "No picture matches that." : tab === "main" ? "None starred yet. Open “Other cut-outs” and press the ☆ next to the characters you use in every scene." : tab === "scene" ? "No pictures in this scene yet." : "Nothing else here."}</p>}
              <div className="flex flex-wrap gap-1">
                {shown.map((n) => {
                  const here = inScene.includes(n);
                  const used = usage.get(n) ?? [];
                  const elsewhere = used.filter((sn) => sn !== currentScene(book).name);
                  return (
                    <span key={n} className={`inline-flex items-center overflow-hidden rounded-lg border ${here ? "border-sun" : "border-line"}`}>
                      {thumbs.get(n) && <img src={thumbs.get(n)} alt="" loading="lazy" decoding="async" className="h-10 w-7 flex-none bg-black/20 object-contain" />}
                      <button type="button" className="px-2 py-1 text-xs hover:bg-forest/10" onClick={() => addLayer(n)}>+ Put {n} in the scene</button>
                      <span className={`px-1 text-[10px] ${here ? "font-bold text-sun" : "text-muted"}`} title={used.length ? `Used in: ${used.join(", ")}` : "Not used in any scene yet"} data-testid="used-badge">{here ? "in this scene" : elsewhere.length ? `scenes ${elsewhere.slice(0, 3).map(shortScene).join(", ")}${elsewhere.length > 3 ? ` +${elsewhere.length - 3}` : ""}` : "not used yet"}</span>
                      <button type="button" className={`self-stretch border-l border-line px-1.5 text-xs hover:bg-forest/10 ${isMain(n) ? "text-sun" : ""}`} aria-pressed={isMain(n)} aria-label={isMain(n) ? `Take ${n} off the main characters` : `Make ${n} a main character`} title={isMain(n) ? "Main character (click to remove)" : "Make this a main character"} onClick={() => setBook((b) => toggleMain(b, n))}>{isMain(n) ? "★" : "☆"}</button>
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>

      <div className="grid gap-4 md:grid-cols-[272px_minmax(0,1fr)]">
        <div className="w-[272px] max-w-full space-y-2">
          <div className="relative inline-block">
            <canvas ref={canvas} width={270} height={480} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} className="block rounded-lg border border-line bg-black" style={{ touchAction: "none", cursor: layers.length ? "move" : "default" }} aria-label="Film preview" />
            {guide && (
              <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg" aria-hidden="true" data-testid="film-guide">
                <div className="absolute inset-x-0 bottom-0 bg-red-500/20" style={{ top: "80%" }}><span className="absolute left-5 top-0.5 rounded bg-black/60 px-1 text-[9px] text-white">phone buttons and captions cover this</span></div>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
                  <div key={`v${i}`}><div className="absolute top-0 bottom-0 border-l border-white/40" style={{ left: `${i * 10}%` }} /><span className="absolute top-0.5 -translate-x-1/2 rounded bg-black/55 px-0.5 text-[9px] leading-none text-white" style={{ left: `${i * 10}%` }}>{i / 10}</span></div>
                ))}
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
                  <div key={`h${i}`}><div className="absolute left-0 right-0 border-t border-white/40" style={{ top: `${i * 10}%` }} /><span className="absolute left-0.5 -translate-y-1/2 rounded bg-black/55 px-0.5 text-[9px] leading-none text-white" style={{ top: `${i * 10}%` }}>{i / 10}</span></div>
                ))}
                {film.depth && <div className="absolute inset-x-0 border-t-2 border-dashed border-sun" style={{ top: `${(film.horizon ?? 0.2) * 100}%` }} data-testid="film-horizon"><span className="absolute right-1 top-0.5 rounded bg-black/70 px-1 text-[9px] leading-none text-white">horizon (far away)</span></div>}
                {layers.map((l) => (
                  <div key={l.id} className="absolute" style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%` }}>
                    <span className={`absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white ${l.id === selected ? "bg-sun" : "bg-forest"}`} />
                    <span className="absolute left-1.5 top-0.5 whitespace-nowrap rounded bg-black/70 px-1 text-[9px] leading-none text-white">{l.name.replace(/\.[^.]+$/, "").slice(0, 14)} {Math.round(l.x * 100) / 100}, {Math.round(l.y * 100) / 100}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={guide} onChange={(e) => setGuide(e.target.checked)} /> Show guide (numbers, feet marks, phone caption area). It is not in the video.</label>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-alt !px-3 !py-1 text-sm" onClick={() => setPlaying((v) => !v)}>{playing ? "Pause" : "Play"}</button>
            <input type="range" className="flex-1" min={0} max={film.seconds} step={0.04} value={Math.min(t, film.seconds)} onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} aria-label="Time" />
          </div>
          <p className="hint">Click a character and drag it. The dot is where its feet are; the numbers on the grid are what the sliders use (0 = left or top, 1 = right or bottom). Click an empty spot to move the picked character there.</p>
          {layers.length > 1 && <button type="button" className="btn-alt !px-2 !py-1 text-xs" onClick={spreadOut}>Space everyone out evenly (left to right)</button>}
        </div>

        <div className="space-y-3">
          <div className="card space-y-2">
            <h3 className="text-sm font-extrabold text-forest">Characters in this scene</h3>
            {(() => { const prev = previousScene(book); const n = prev ? prev.layers.filter((l) => !layers.some((x) => x.name === l.name)).length : 0; return prev && n > 0 ? (
              <button type="button" className="btn-alt !px-2 !py-1 text-xs" onClick={() => setBook((b) => copyCharactersFromPrevious(b))}>Copy {n} character{n === 1 ? "" : "s"} from “{prev.name}”</button>
            ) : null; })()}
            {layers.length === 0 && <p className="hint">None yet. Choose cut-outs above, then press a “+ Put … in the scene” button.</p>}
            <div className="flex flex-wrap gap-1">
              {layers.map((l) => <button key={l.id} type="button" onClick={() => setState((s) => ({ ...s, selected: l.id }))} aria-pressed={l.id === selected} className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold ${l.id === selected ? "bg-sun text-onsun" : "border border-line hover:bg-forest/10"}`}>{thumbs.get(l.name) && <img src={thumbs.get(l.name)} alt="" loading="lazy" decoding="async" className="h-8 w-6 flex-none rounded bg-black/20 object-contain" />}{l.name}</button>)}
            </div>
            {sel && (
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1 text-xs sm:col-span-2" data-testid="swap">
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className="btn-alt !px-2 !py-0.5 text-xs" aria-expanded={swapOpen} onClick={() => { setSwapOpen((v) => !v); setSwapQuery(""); }}>{swapOpen ? "Close swap" : "Swap picture…"}</button>
                    <span className="text-muted">Change which picture {sel.name} uses. Its place, size, turn and shadow stay the same.</span>
                  </div>
                  {swapOpen && (() => {
                    const more = otherScenesUsing(book, sel.name);
                    const sq = norm(swapQuery);
                    const list = names.filter((n) => n !== sel.name && (!sq || norm(n).includes(sq)));
                    return (
                      <div className="space-y-1 rounded-lg border border-line p-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input type="search" className="field !w-48 !py-0.5 text-xs" placeholder="Search pictures" aria-label="Search swap pictures" value={swapQuery} onChange={(e) => setSwapQuery(e.target.value)} />
                          <label className="flex items-center gap-1"><input type="checkbox" checked={swapAll} disabled={more === 0} onChange={(e) => setSwapAll(e.target.checked)} /> Also in the {more} other scene{more === 1 ? "" : "s"} that use{more === 1 ? "s" : ""} it</label>
                        </div>
                        {list.length === 0 && <p className="hint">No picture matches that.</p>}
                        <div className="flex max-h-56 flex-wrap gap-1 overflow-auto">
                          {list.map((n) => (
                            <button key={n} type="button" className="inline-flex items-center gap-1 rounded-lg border border-line px-1 py-0.5 text-left text-xs hover:bg-forest/10" onClick={() => { setBook((b) => swapPicture(b, sel.id, n, swapAll && more > 0)); setSwapOpen(false); }}>
                              {thumbs.get(n) && <img src={thumbs.get(n)} alt="" loading="lazy" decoding="async" className="h-10 w-7 flex-none bg-black/20 object-contain" />}
                              <span>Use {n}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </div>
                <Slider label="Left to right" value={sel.x} min={0} max={1} step={0.005} onChange={(n) => upd(sel.id, { x: n })} />
                <Slider label="Up and down (feet)" value={sel.y} min={0.3} max={1} step={0.005} onChange={(n) => upd(sel.id, { y: n })} />
                <Slider label="Size (height)" value={sel.height} min={0.01} max={0.8} step={0.005} onChange={(n) => upd(sel.id, { height: n })} />
                <div className="flex flex-wrap items-center gap-1 text-xs sm:col-span-2">
                  <span className="text-muted">Standard size for {sel.name}: {standardSize(book, sel.name) ?? "not set"}</span>
                  <button type="button" className="btn-alt !px-2 !py-0.5 text-xs" onClick={() => setBook((b) => rememberSize(b, sel.name, sel.height))}>Remember this size</button>
                  <button type="button" className="btn-alt !px-2 !py-0.5 text-xs" onClick={() => setBook((b) => sizeEverywhere(b, sel.name, sel.height))}>Use this size in every scene</button>
                </div>
                <Slider label="Sway" value={sel.sway} min={0} max={6} step={0.1} suffix="°" onChange={(n) => upd(sel.id, { sway: n })} />
                <Slider label="Turn / lean (tilt)" value={sel.tilt ?? 0} min={-90} max={90} step={1} suffix="°" onChange={(n) => upd(sel.id, { tilt: n })} />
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
            <div className="space-y-1 border-t border-line pt-2 text-xs">
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!film.depth} onChange={(e) => setState((s) => ({ ...s, settings: { ...s.settings, depth: e.target.checked } }))} /> Depth: shrink a character as you move its feet up the picture (and grow it coming down)</label>
              {film.depth && <Slider label="Horizon (where the ground ends)" value={film.horizon ?? 0.2} min={0} max={0.6} step={0.01} onChange={(n) => setState((s) => ({ ...s, settings: { ...s.settings, horizon: n } }))} />}
              {film.depth && <p className="hint">The dashed line on the guide is the horizon. Set it where the far end of the ground meets the distance, then drag a character: it resizes by itself. Typing a Size still wins.</p>}
            </div>
          </div>

          {(() => {
            const here = checkScene(scene, names);
            const others = book.scenes.filter((x) => x.id !== scene.id).map((x) => ({ sc: x, n: checkScene(x, names).length })).filter((x) => x.n > 0);
            return (
              <div className="card space-y-1" data-testid="scene-check">
                <h3 className="text-sm font-extrabold text-forest">Check my scene</h3>
                {here.length === 0 ? <p className="text-xs text-forest">✓ This scene looks good.</p> : (
                  <ul className="list-disc space-y-0.5 pl-5 text-xs">{here.map((m, i) => <li key={i}>{m}</li>)}</ul>
                )}
                {others.length > 0 && (
                  <p className="text-xs text-muted">Other scenes with something to look at: {others.map((x, i) => (
                    <span key={x.sc.id}>{i > 0 ? ", " : ""}<button type="button" className="underline" onClick={() => setBook((b) => pickScene(b, x.sc.id))}>{x.sc.name}</button> ({x.n})</span>
                  ))}</p>
                )}
              </div>
            );
          })()}

          <div className="card space-y-2" data-testid="music">
            <h3 className="text-sm font-extrabold text-forest">Background music (whole film)</h3>
            <p className="text-xs text-ink/70">Pick a music file you have the right to use (mp3, m4a or wav). It plays under every recording, repeats if the film is longer, and fades out at the end. It stays on this computer.</p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="btn-alt cursor-pointer">Choose music<input type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg" className="sr-only" aria-label="Choose music" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setBook((b) => ({ ...b, music: f })); }} /></label>
              {book.music ? <><span>Music: {book.music.name}</span><button type="button" className="btn-alt" onClick={() => setBook((b) => ({ ...b, music: null }))}>Remove music</button></> : <span>No music.</span>}
            </div>
            {book.music ? <Slider label="Music volume" value={book.musicVolume} min={0} max={1} step={0.05} onChange={(n) => setBook((b) => ({ ...b, musicVolume: n }))} /> : null}
          </div>

          <div className="card space-y-2" data-testid="sounds">
            <h3 className="text-sm font-extrabold text-forest">Voices and sound effects (this scene)</h3>
            <p className="text-xs text-ink/70">Record your voice for this scene, or add a sound file such as a key click. Each one starts at the second you choose. They are mixed in when you record the video and stay on this computer.</p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {micOn ? (
                <button type="button" className="btn" onClick={stopMic}>■ Stop recording ({micSecs} s)</button>
              ) : (
                <>
                  <button type="button" className="btn-alt" disabled={busy || scene.sounds.length >= MAX_SOUNDS} onClick={() => startMic("voice")}>● Record a voice</button>
                  <label className="btn-alt cursor-pointer">Add a voice file<input type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.webm" className="sr-only" aria-label="Add a voice file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setBook((b) => addSound(b, f, "voice", 0)); }} /></label>
                  <label className="btn-alt cursor-pointer">Add a sound effect<input type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.webm" className="sr-only" aria-label="Add a sound effect" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setBook((b) => addSound(b, f, "effect", Math.round(t * 10) / 10)); }} /></label>
                </>
              )}
            </div>
            {scene.sounds.length === 0 ? <p className="text-xs text-muted">No voices or effects in this scene yet.</p> : (
              <ul className="space-y-2">
                {scene.sounds.map((x) => (
                  <li key={x.id} className="space-y-1 rounded-lg border border-line p-2 text-xs" data-testid="sound-row">
                    <div className="flex flex-wrap items-center gap-2">
                      <input className="field !w-32 !px-1 !py-0.5 text-xs" value={x.name} aria-label={`Name of ${x.name}`} onChange={(e) => setBook((b) => updateSound(b, x.id, { name: e.target.value }))} />
                      <select className="field !w-auto !px-1 !py-0.5 text-xs" value={x.kind} aria-label={`Type of ${x.name}`} onChange={(e) => setBook((b) => updateSound(b, x.id, { kind: e.target.value === "effect" ? "effect" : "voice" }))}><option value="voice">Voice</option><option value="effect">Effect</option></select>
                      <button type="button" className="btn-alt !px-2 !py-1 text-xs" aria-label={`Remove ${x.name}`} onClick={() => setBook((b) => removeSound(b, x.id))}>Remove</button>
                    </div>
                    <SoundPlayer file={x.file} />
                    <div className="flex flex-wrap items-center gap-2">
                      <label>Starts at <input type="number" className="field !w-16 !px-1 !py-0.5 text-right text-xs" min={0} max={settings.seconds} step={0.1} value={x.start} aria-label={`Start of ${x.name} (seconds)`} onChange={(e) => { const n = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(n)) setBook((b) => updateSound(b, x.id, { start: n })); }} /> s</label>
                      <button type="button" className="btn-alt !px-2 !py-1 text-xs" onClick={() => setBook((b) => updateSound(b, x.id, { start: Math.round(t * 10) / 10 }))}>Start where the preview is ({(Math.round(t * 10) / 10).toFixed(1)} s)</button>
                    </div>
                    <Slider label={`Volume of ${x.name}`} value={x.volume} min={0} max={1.5} step={0.05} onChange={(n) => setBook((b) => updateSound(b, x.id, { volume: n }))} />
                    {x.start >= settings.seconds && <p className="text-amber-700">This starts after the scene ends, so it will not be heard. Lengthen the scene or start it earlier.</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card space-y-2" data-testid="scene-music">
            <h3 className="text-sm font-extrabold text-forest">Music for this scene only</h3>
            <p className="text-xs text-ink/70">Optional. While this scene plays, its own music is heard and the whole-film music pauses. Use it to change the mood, for example when the lantern lights.</p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="btn-alt cursor-pointer">Choose scene music<input type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg" className="sr-only" aria-label="Choose scene music" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setBook((b) => setSceneMusic(b, { file: f, volume: scene.music?.volume ?? 0.6 })); }} /></label>
              {scene.music ? <><span>Scene music: {scene.music.file.name}</span><button type="button" className="btn-alt" onClick={() => setBook((b) => setSceneMusic(b, null))}>Remove scene music</button></> : <span>None. The whole-film music plays here.</span>}
            </div>
            {scene.music ? <><SoundPlayer file={scene.music.file} /><Slider label="Scene music volume" value={scene.music.volume} min={0} max={1} step={0.05} onChange={(n) => setBook((b) => setSceneMusic(b, scene.music ? { file: scene.music.file, volume: n } : null))} /></> : null}
          </div>

          <div className="card space-y-2" data-testid="video-pack">
            <h3 className="text-sm font-extrabold text-forest">Send to a video AI (Higgsfield or Google Flow)</h3>
            <p className="text-xs text-ink/70">Makes a .zip with, for each scene, the first and last picture built here (your approved characters and room, no captions), a motion prompt to paste in, and notes. Try one scene first to see what it costs you. Nothing is uploaded from here.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-alt !px-2 !py-1 text-xs" disabled={busy || !scene.plate} onClick={() => void makePack([scene])}>Make the pack for this scene</button>
              {book.scenes.length > 1 && <button type="button" className="btn-alt !px-2 !py-1 text-xs" disabled={busy || missingRoom.length > 0} onClick={() => void makePack(book.scenes)}>Make the pack for all {book.scenes.length} scenes</button>}
            </div>
            {missingRoom.length > 0 && book.scenes.length > 1 && <p className="hint">These scenes need a room picture first: {missingRoom.join(", ")}.</p>}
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
            <div className="space-y-1 border-t border-line pt-2" data-testid="captions">
              <h4 className="text-xs font-extrabold text-forest">Captions (words on the video)</h4>
              <p className="hint">They sit just above the area the phone covers, and they are part of the video when you record.</p>
              {(settings.captions ?? []).map((c, i) => (
                <div key={i} className="flex flex-wrap items-center gap-1 text-xs">
                  <input className="field !w-auto min-w-[12rem] flex-1 !py-0.5 text-xs" maxLength={CAPTION_LIMITS.chars} value={c.text} placeholder="What the caption says" aria-label={`Caption ${i + 1} text`} onChange={(e) => setCaptions((arr) => arr.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                  <span>from</span><input type="number" className="field !w-16 !px-1 !py-0.5 text-right text-xs" min={0} max={settings.seconds} step={0.1} value={c.from} aria-label={`Caption ${i + 1} starts (seconds)`} onChange={(e) => { const n = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(n)) setCaptions((arr) => arr.map((x, j) => (j === i ? { ...x, from: Math.max(0, n) } : x))); }} />
                  <span>to</span><input type="number" className="field !w-16 !px-1 !py-0.5 text-right text-xs" min={0} max={settings.seconds} step={0.1} value={c.to} aria-label={`Caption ${i + 1} ends (seconds)`} onChange={(e) => { const n = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(n)) setCaptions((arr) => arr.map((x, j) => (j === i ? { ...x, to: Math.max(0, n) } : x))); }} />
                  <span>s</span>
                  <button type="button" className="btn-alt !px-2 !py-0.5 text-xs" aria-label={`Remove caption ${i + 1}`} onClick={() => setCaptions((arr) => arr.filter((_, j) => j !== i))}>Remove</button>
                </div>
              ))}
              {(settings.captions ?? []).length < CAPTION_LIMITS.count && <button type="button" className="btn-alt !px-2 !py-1 text-xs" onClick={() => setCaptions((arr) => { const last = arr[arr.length - 1]; const from = last ? Math.min(last.to, Math.max(0, settings.seconds - 0.5)) : 0; return [...arr, { text: "", from: Math.round(from * 10) / 10, to: Math.min(settings.seconds, Math.round((from + 2.5) * 10) / 10) }]; })}>+ Add a caption</button>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn" disabled={busy || !plate} onClick={() => void exportFilm()}>{busy ? "Recording…" : `Record ${film.seconds}s video`}</button>
              {book.scenes.length > 1 && <button type="button" className="btn-alt" disabled={busy || missingRoom.length > 0} onClick={() => void exportAll()}>{`Record all ${book.scenes.length} scenes as one video (${allSeconds}s)`}</button>}
              {book.scenes.length > 2 && (
                <span className="flex w-full flex-wrap items-center gap-2 text-xs">
                  <span className="label !mb-0">Or record only some scenes:</span>
                  <select className="field !w-auto !py-0.5 text-xs" aria-label="First scene to record" value={rFrom} onChange={(e) => { const n = Number(e.target.value); setRangeFrom(n); if (rangeTo < n) setRangeTo(n); }}>{book.scenes.map((x, i) => <option key={x.id} value={i + 1}>{i + 1}. {x.name}</option>)}</select>
                  <span>to</span>
                  <select className="field !w-auto !py-0.5 text-xs" aria-label="Last scene to record" value={rTo} onChange={(e) => setRangeTo(Number(e.target.value))}>{book.scenes.map((x, i) => i + 1 >= rFrom ? <option key={x.id} value={i + 1}>{i + 1}. {x.name}</option> : null)}</select>
                  <button type="button" className="btn-alt" disabled={busy || rangeMissing} onClick={() => void exportRange()}>{`Record scenes ${rFrom} to ${rTo} as one video (${secondsOf(rangeScenes)}s)`}</button>
                </span>
              )}
              {book.scenes.length > 1 && <label className="text-xs">Fade between scenes: {book.fade === 0 ? "none (hard cut)" : `${book.fade.toFixed(1)} s`}<input type="range" min={0} max={2} step={0.1} value={book.fade} aria-label="Fade between scenes" onChange={(e) => setBook((b) => setFade(b, Number(e.target.value)))} className="ml-2 align-middle" /></label>}
              <span className="text-xs text-muted" role="status">{msg || (plate ? "Keep this tab open while it records (it records in real time)." : "Choose the room picture first.")}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
