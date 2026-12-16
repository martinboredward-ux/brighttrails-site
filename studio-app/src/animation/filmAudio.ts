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
