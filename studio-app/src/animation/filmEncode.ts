// Renders the film frame by frame into an MP4 in this browser, faster than real time and with exactly the
// frame rate asked for, however busy the computer is. Uses the browser's built-in H.264 encoder (WebCodecs).
// Returns null when this browser cannot do it, so the caller can fall back to the real-time recorder.
// Nothing is uploaded.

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

/** Let the page breathe without being slowed down when the tab is in the background. */
const yieldNow = () => new Promise<void>((res) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); res(); }; ch.port2.postMessage(0); });

export interface EncodeOptions {
  width: number; height: number; fps: number; frames: number; bitrate?: number;
  /** Draw frame number k (0-based) onto the canvas. */
  draw: (ctx: CanvasRenderingContext2D, k: number) => void;
  onProgress?: (framesDone: number) => void;
}

export async function encodeMp4(o: EncodeOptions): Promise<Blob | null> {
  const bitrate = o.bitrate ?? 8_000_000;
  const codec = await pickCodec(o.width, o.height, o.fps, bitrate);
  if (!codec) return null;
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: "avc", width: o.width, height: o.height }, fastStart: "in-memory", firstTimestampBehavior: "offset" });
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
    muxer.finalize();
    o.onProgress?.(o.frames);
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
}
