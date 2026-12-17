// Background music for the film. The music file is read and mixed in this browser. Nothing is uploaded.

export interface Pcm { channels: Float32Array[]; sampleRate: number }

/** Turn music into exactly `seconds` of stereo sound: repeated if it is shorter than the film, cut if longer, at the chosen volume,
 *  fading in quickly at the start and fading out at the end so it never stops with a click. */
export function mixMusic(src: Float32Array[], sampleRate: number, seconds: number, volume: number, fadeOutSeconds = 1.5, fadeInSeconds = 0.2): Pcm {
  const n = Math.max(0, Math.round(seconds * sampleRate));
  const left = new Float32Array(n), right = new Float32Array(n);
  const a = src[0], b = src[1] ?? src[0];
  const vol = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 0));
  if (a && a.length && n) {
    const fo = Math.min(Math.max(0, fadeOutSeconds), seconds / 2) * sampleRate, fi = Math.min(Math.max(0, fadeInSeconds), seconds / 2) * sampleRate;
    for (let i = 0; i < n; i++) {
      const g = vol * (fi > 0 ? Math.min(1, i / fi) : 1) * (fo > 0 ? Math.min(1, (n - i) / fo) : 1);
      const j = i % a.length;
      left[i] = Math.max(-1, Math.min(1, a[j] * g)); right[i] = Math.max(-1, Math.min(1, b[j % b.length] * g));
    }
  }
  return { channels: [left, right], sampleRate };
}

/** Read a music file (mp3, m4a, wav, ogg…) into sound samples at 48,000 per second. Throws a plain message if this browser cannot read it. */
export async function decodeMusic(file: File): Promise<{ channels: Float32Array[]; sampleRate: number }> {
  const Ctx = (globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext;
  if (!Ctx) throw new Error("This browser cannot read music files. Use Chrome, Edge or Brave on a computer.");
  const ctx = new Ctx(2, 1, 48000);
  let buf: AudioBuffer;
  try { buf = await ctx.decodeAudioData(await file.arrayBuffer()); } catch { throw new Error(`Could not read the music file “${file.name}”. Try an mp3, m4a or wav file.`); }
  const channels = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c).slice());
  return { channels, sampleRate: buf.sampleRate };
}

/** What to put in one scene's stretch of the sound: its own music (or none) and its voices and effects, already decoded. */
export interface SceneAudio {
  /** Where the scene starts in the joined video, and how long it lasts, in seconds. */
  start: number; seconds: number;
  music?: { channels: Float32Array[]; volume: number } | null;
  sounds: { channels: Float32Array[]; start: number; volume: number }[];
}

/** Mix the whole film's sound: the whole-film music (paused during scenes that have their own music), each scene's own music,
 *  and every voice and effect at its start time. Returns exactly `seconds` of stereo, or null when there is nothing to play. */
export function mixFilm(sampleRate: number, seconds: number, globalMusic: { channels: Float32Array[]; volume: number } | null, scenes: SceneAudio[]): Pcm | null {
  const n = Math.max(0, Math.round(seconds * sampleRate));
  if (!n) return null;
  const anything = !!globalMusic?.channels[0]?.length || scenes.some((s) => s.music?.channels[0]?.length || s.sounds.some((x) => x.channels[0]?.length));
  if (!anything) return null;
  const L = new Float32Array(n), R = new Float32Array(n);
  const ramp = 0.3 * sampleRate;
  if (globalMusic?.channels[0]?.length) {
    const g = mixMusic(globalMusic.channels, sampleRate, seconds, globalMusic.volume);
    const duck = new Float32Array(n).fill(1);
    for (const sc of scenes) {
      if (!sc.music?.channels[0]?.length) continue;
      const a = Math.round(sc.start * sampleRate), b = Math.min(n, Math.round((sc.start + sc.seconds) * sampleRate));
      for (let i = Math.max(0, a); i < b; i++) {
        const w = Math.min(1, (i - a) / ramp, (b - i) / ramp);
        duck[i] = Math.min(duck[i], 1 - Math.max(0, w));
      }
    }
    for (let i = 0; i < n; i++) { L[i] += g.channels[0][i] * duck[i]; R[i] += g.channels[1][i] * duck[i]; }
  }
  for (const sc of scenes) {
    if (sc.music?.channels[0]?.length) {
      const last = sc.start + sc.seconds >= seconds - 0.05;
      const m = mixMusic(sc.music.channels, sampleRate, sc.seconds, sc.music.volume, last ? 1.5 : 0.3, 0.3);
      const a = Math.round(sc.start * sampleRate);
      for (let i = 0; i < m.channels[0].length && a + i < n; i++) if (a + i >= 0) { L[a + i] += m.channels[0][i]; R[a + i] += m.channels[1][i]; }
    }
    for (const x of sc.sounds) {
      const a = x.channels[0], b = x.channels[1] ?? a;
      if (!a?.length) continue;
      const at = Math.round((sc.start + Math.max(0, x.start)) * sampleRate);
      const vol = Math.min(1.5, Math.max(0, Number.isFinite(x.volume) ? x.volume : 1));
      const edge = Math.round(0.005 * sampleRate);
      // A sound stops when its scene ends (with a short fade), so long ambience does not leak into the next scene.
      const endAt = Math.min(n, Math.round((sc.start + sc.seconds) * sampleRate));
      const fadeOut = Math.round(0.15 * sampleRate);
      for (let i = 0; i < a.length && at + i < endAt; i++) {
        if (at + i < 0) continue;
        const g = vol * Math.min(1, i / edge, (a.length - i) / edge, (endAt - (at + i)) / fadeOut);
        L[at + i] += a[i] * g; R[at + i] += b[i] * g;
      }
    }
  }
  for (let i = 0; i < n; i++) { L[i] = Math.max(-1, Math.min(1, L[i])); R[i] = Math.max(-1, Math.min(1, R[i])); }
  return { channels: [L, R], sampleRate };
}

/** Record from the microphone until the returned stop() is called. Resolves with the recording as a File. Throws a plain message if the microphone cannot be used. */
export async function startMicRecording(): Promise<{ stop: () => Promise<File> }> {
  const md = (globalThis as unknown as { navigator?: Navigator }).navigator?.mediaDevices;
  if (!md?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("This browser cannot record from a microphone. Use Chrome, Edge or Brave on a computer, or upload a sound file instead.");
  let stream: MediaStream;
  try { stream = await md.getUserMedia({ audio: true }); } catch { throw new Error("The microphone was blocked or not found. Allow the microphone for this site (the lock icon next to the address), or upload a sound file instead."); }
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const finished = new Promise<void>((res) => { rec.onstop = () => res(); });
  rec.start();
  return {
    stop: async () => {
      if (rec.state !== "inactive") rec.stop();
      await finished;
      stream.getTracks().forEach((t) => t.stop());
      const type = rec.mimeType || chunks[0]?.type || "audio/webm";
      const ext = /mp4/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : "webm";
      return new File(chunks, `recording-${Date.now().toString(36)}.${ext}`, { type });
    },
  };
}
