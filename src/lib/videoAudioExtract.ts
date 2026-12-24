export interface ExtractedAudioResult {
  blob: Blob;
  mimeType: string;
  duration: number;
  truncated: boolean;
}

function writeString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeMonoWav(samples: Float32Array, sampleRate: number): Blob {
  const dataBytes = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buf], { type: "audio/wav" });
}

/**
 * Extracts speech from a video or audio URL into a compact 16 kHz mono WAV
 * ideal for accurate speech-to-text auto-captioning.
 */
export async function extractSpeechWavFromMedia(
  url: string,
  trimStart = 0,
  trimEnd?: number,
  sizeBytes?: number,
  maxSeconds = 360
): Promise<ExtractedAudioResult> {
  if (sizeBytes && sizeBytes > 250 * 1024 * 1024) {
    throw new Error(
      "This video is over 250 MB. For huge recordings, extract a shorter clip or use Speak Live Auto-Captions / paste script."
    );
  }

  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error("Could not read media file for audio extraction.");
  }
  const raw = await resp.arrayBuffer();

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(raw);
  } catch {
    throw new Error("No readable audio track found inside this video file.");
  } finally {
    await ctx.close();
  }

  const safeStart = Math.max(0, Math.min(Math.max(0, decoded.duration - 0.1), trimStart || 0));
  const desiredEnd =
    trimEnd && trimEnd > safeStart ? Math.min(decoded.duration, trimEnd) : decoded.duration;
  const rawDur = Math.max(0.2, desiredEnd - safeStart);
  const truncated = rawDur > maxSeconds;
  const useDur = Math.min(rawDur, maxSeconds);

  const targetRate = 16000;
  const frameCount = Math.max(1, Math.ceil(useDur * targetRate));
  const offline = new OfflineAudioContext(1, frameCount, targetRate);

  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0, safeStart, useDur);

  const rendered = await offline.startRendering();
  const mono = rendered.getChannelData(0);
  const blob = encodeMonoWav(mono, targetRate);

  return {
    blob,
    mimeType: "audio/wav",
    duration: Number(useDur.toFixed(2)),
    truncated,
  };
}
