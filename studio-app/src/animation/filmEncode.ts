// Renders the film frame by frame into an MP4 in this browser, faster than real time and with exactly the
// frame rate asked for, however busy the computer is. Uses the browser's built-in H.264 encoder (WebCodecs).
// Returns null when this browser cannot do it, so the caller can fall back to the real-time recorder.
// Nothing is uploaded.
import type { Pcm } from "./filmAudio";

const CODECS = ["avc1.640028", "avc1.4d0028", "avc1.64002a"]; // H.264 High / Main, level 4.0 / 4.2

async function pickCodec(width: number, height: number, fps: number, bitrate: number): Promise<string | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return null;
  for (const codec of CODECS) {
    try {
      const s = await VideoEncoder.isConfigSupported({ codec, width, height, bitrate, framerate: fps });
      if (s.supported) return codec;
    } catch { /* try the next one */ }
  }
  return null;
}

const AUDIO_CODECS: [("aac" | "opus"), string][] = [["aac", "mp4a.40.2"], ["opus", "opus"]];
async function pickAudio(sampleRate: number): Promise<{ name: "aac" | "opus"; codec: string } | null> {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return null;
  for (const [name, codec] of AUDIO_CODECS) {
    try { const s = await AudioEncoder.isConfigSupported({ codec, sampleRate, numberOfChannels: 2, bitrate: 128_000 }); if (s.supported) return { name, codec }; } catch { /* try the next one */ }
  }
  return null;
}

/** Let the page breathe without being slowed down when the tab is in the background. */
const yieldNow = () => new Promise<void>((res) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); res(); }; ch.port2.postMessage(0); });

export interface EncodeOptions {
  width: number; height: number; fps: number; frames: number; bitrate?: number;
  /** Draw frame number k (0-based) onto the canvas. */
  draw: (ctx: CanvasRenderingContext2D, k: number) => void;
  onProgress?: (framesDone: number) => void;
  /** Music to put under the whole video (already mixed to the video's length). */
  audio?: Pcm | null;
  /** Told once when the music could not be added, in plain words. */
  onNote?: (message: string) => void;
}

export async function encodeMp4(o: EncodeOptions): Promise<Blob | null> {
  const bitrate = o.bitrate ?? 8_000_000;
  const codec = await pickCodec(o.width, o.height, o.fps, bitrate);
  if (!codec) return null;
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
  const target = new ArrayBufferTarget();
  const audioKind = o.audio ? await pickAudio(o.audio.sampleRate) : null;
  if (o.audio && !audioKind) o.onNote?.("This browser cannot add music to the video, so it was recorded without it.");
  const muxer = new Muxer({ target, video: { codec: "avc", width: o.width, height: o.height }, ...(o.audio && audioKind ? { audio: { codec: audioKind.name, numberOfChannels: 2, sampleRate: o.audio.sampleRate } } : {}), fastStart: "in-memory", firstTimestampBehavior: "offset" });
  let failure: unknown = null;
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failure = e; } });
  encoder.configure({ codec, width: o.width, height: o.height, bitrate, framerate: o.fps, latencyMode: "quality" });
  const canvas = document.createElement("canvas"); canvas.width = o.width; canvas.height = o.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) { encoder.close(); return null; }
  const us = 1_000_000 / o.fps;
  try {
    for (let k = 0; k < o.frames; k++) {
      if (failure) throw failure;
      o.draw(ctx, k);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(k * us), duration: Math.round(us) });
      encoder.encode(frame, { keyFrame: k % o.fps === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 6) { if (failure) throw failure; await yieldNow(); }
      if (k % 4 === 0) { o.onProgress?.(k + 1); await yieldNow(); }
    }
    await encoder.flush();
    if (failure) throw failure;
    if (o.audio && audioKind) {
      const { channels, sampleRate } = o.audio;
      const ae = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => { failure = e; } });
      try {
        ae.configure({ codec: audioKind.codec, sampleRate, numberOfChannels: 2, bitrate: 128_000 });
        const n = channels[0].length, step = 4096;
        for (let off = 0; off < n; off += step) {
          if (failure) throw failure;
          const len = Math.min(step, n - off), buf = new Float32Array(len * 2);
          buf.set(channels[0].subarray(off, off + len), 0); buf.set((channels[1] ?? channels[0]).subarray(off, off + len), len);
          const data = new AudioData({ format: "f32-planar", sampleRate, numberOfFrames: len, numberOfChannels: 2, timestamp: Math.round((off / sampleRate) * 1_000_000), data: buf });
          ae.encode(data); data.close();
          while (ae.encodeQueueSize > 8) { if (failure) throw failure; await yieldNow(); }
        }
        await ae.flush();
        if (failure) throw failure;
      } finally { if (ae.state !== "closed") ae.close(); }
    }
    muxer.finalize();
    o.onProgress?.(o.frames);
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
}
