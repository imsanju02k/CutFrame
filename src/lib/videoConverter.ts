import { probeVideoMetadata } from "./mediaProbe";

export type ConvertTargetFormat = "mp4" | "webm" | "wav";
export type ConvertResolution = "source" | "2160p" | "1080p" | "720p" | "480p";
export type ConvertQuality = "high" | "balanced" | "compact";

export interface ConvertOptions {
  targetFormat: ConvertTargetFormat;
  resolution: ConvertResolution;
  quality: ConvertQuality;
  fps: number;
  trimStart: number;
  trimEnd: number;
  includeAudio: boolean;
}

export interface ConvertCapabilities {
  supportsMp4: boolean;
  mp4MimeType: string;
  supportsWebm: boolean;
  webmMimeType: string;
}

export function detectConvertCapabilities(): ConvertCapabilities {
  const canCheck = typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function";
  const mp4Candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1.4d002a,mp4a.40.2",
    "video/mp4;codecs=avc1",
    "video/mp4",
  ];
  const webmCandidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];

  let mp4MimeType = "";
  let webmMimeType = "";
  if (canCheck) {
    for (const c of mp4Candidates) {
      if (MediaRecorder.isTypeSupported(c)) {
        mp4MimeType = c;
        break;
      }
    }
    for (const c of webmCandidates) {
      if (MediaRecorder.isTypeSupported(c)) {
        webmMimeType = c;
        break;
      }
    }
  }

  return {
    supportsMp4: Boolean(mp4MimeType),
    mp4MimeType,
    supportsWebm: Boolean(webmMimeType),
    webmMimeType,
  };
}

function getOutputDimensions(
  srcW: number,
  srcH: number,
  resolution: ConvertResolution
): { width: number; height: number } {
  const safeW = Math.max(2, srcW || 1920);
  const safeH = Math.max(2, srcH || 1080);
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

  if (resolution === "source") return { width: even(safeW), height: even(safeH) };

  const targetShort =
    resolution === "2160p"
      ? 2160
      : resolution === "1080p"
      ? 1080
      : resolution === "720p"
      ? 720
      : 480;

  const isLandscape = safeW >= safeH;
  const currentShort = isLandscape ? safeH : safeW;
  const scale = currentShort > 0 ? Math.min(1, targetShort / currentShort) : 1;
  // Allow upscaling only if source is smaller than 480p or explicitly requested via 1080p/2160p
  const exactScale =
    resolution === "2160p" || resolution === "1080p"
      ? currentShort > 0
        ? targetShort / currentShort
        : 1
      : scale;

  return {
    width: even(safeW * exactScale),
    height: even(safeH * exactScale),
  };
}

function getTargetBitrate(width: number, height: number, quality: ConvertQuality): number {
  const pixels = width * height;
  const base =
    pixels >= 3840 * 2160 * 0.8
      ? 22_000_000
      : pixels >= 1920 * 1080 * 0.8
      ? 9_000_000
      : pixels >= 1280 * 720 * 0.8
      ? 4_500_000
      : 2_200_000;
  const mul = quality === "high" ? 1.35 : quality === "compact" ? 0.55 : 1.0;
  return Math.round(base * mul);
}

function writeString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeWavFromFloatChannels(channels: Float32Array[], sampleRate: number): Blob {
  const numChannels = channels.length;
  const frameCount = channels[0]?.length || 0;
  const dataBytes = frameCount * numChannels * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < frameCount; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i] || 0));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([buf], { type: "audio/wav" });
}

export interface ConvertProgress {
  percent: number;
  currentSec: number;
  totalSec: number;
  etaSec: number;
  stage: string;
}

export interface ConvertResult {
  blob: Blob;
  filename: string;
  extension: "mp4" | "webm" | "wav";
  mimeType: string;
  width: number;
  height: number;
  duration: number;
  usedFallbackToWebm: boolean;
}

export async function convertMediaFile(
  sourceUrl: string,
  sourceName: string,
  sourceSizeBytes: number | undefined,
  options: ConvertOptions,
  onProgress: (info: ConvertProgress) => void,
  signal?: AbortSignal
): Promise<ConvertResult> {
  const baseName =
    sourceName
      .replace(/\.[^.]+$/, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "converted-video";

  // WAV Audio Extraction path (fast OfflineAudioContext for files <= 250 MB)
  if (options.targetFormat === "wav") {
    if (sourceSizeBytes && sourceSizeBytes > 250 * 1024 * 1024) {
      throw new Error(
        "Direct WAV extraction is limited to 250 MB in-browser to avoid memory crashes. Trim or convert to MP4/WebM first."
      );
    }
    onProgress({ percent: 10, currentSec: 0, totalSec: 1, etaSec: 0, stage: "Reading audio track…" });
    const resp = await fetch(sourceUrl, { signal });
    const raw = await resp.arrayBuffer();
    if (signal?.aborted) throw new Error("Conversion canceled.");

    onProgress({ percent: 35, currentSec: 0, totalSec: 1, etaSec: 0, stage: "Decoding audio…" });
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const probeCtx = new AudioCtx();
    let decoded: AudioBuffer;
    try {
      decoded = await probeCtx.decodeAudioData(raw);
    } finally {
      await probeCtx.close();
    }
    if (signal?.aborted) throw new Error("Conversion canceled.");

    const start = Math.max(0, Math.min(decoded.duration - 0.1, options.trimStart));
    const end = Math.max(start + 0.1, Math.min(decoded.duration, options.trimEnd || decoded.duration));
    const sr = decoded.sampleRate;
    const sIdx = Math.floor(start * sr);
    const eIdx = Math.min(decoded.length, Math.ceil(end * sr));
    const numCh = Math.min(2, decoded.numberOfChannels);
    const slices: Float32Array[] = [];
    for (let c = 0; c < numCh; c++) {
      slices.push(decoded.getChannelData(c).slice(sIdx, eIdx));
    }
    onProgress({ percent: 85, currentSec: end - start, totalSec: end - start, etaSec: 0, stage: "Encoding WAV…" });
    const wavBlob = encodeWavFromFloatChannels(slices, sr);
    onProgress({ percent: 100, currentSec: end - start, totalSec: end - start, etaSec: 0, stage: "Done" });
    return {
      blob: wavBlob,
      filename: `${baseName}.wav`,
      extension: "wav",
      mimeType: "audio/wav",
      width: 0,
      height: 0,
      duration: Number((end - start).toFixed(2)),
      usedFallbackToWebm: false,
    };
  }

  // Video transcode path (MOV -> MP4, WebM -> MP4, etc.) using streaming HTMLVideoElement + Canvas + Web Audio + MediaRecorder
  const caps = detectConvertCapabilities();
  let usedFallbackToWebm = false;
  let mimeType = "";
  let extension: "mp4" | "webm" = options.targetFormat;

  if (options.targetFormat === "mp4") {
    if (caps.supportsMp4) {
      mimeType = caps.mp4MimeType;
      extension = "mp4";
    } else if (caps.supportsWebm) {
      mimeType = caps.webmMimeType;
      extension = "webm";
      usedFallbackToWebm = true;
    } else {
      throw new Error("This browser does not support video encoding via MediaRecorder.");
    }
  } else {
    if (caps.supportsWebm) {
      mimeType = caps.webmMimeType;
      extension = "webm";
    } else if (caps.supportsMp4) {
      mimeType = caps.mp4MimeType;
      extension = "mp4";
    } else {
      throw new Error("This browser does not support video encoding via MediaRecorder.");
    }
  }

  onProgress({ percent: 2, currentSec: 0, totalSec: 1, etaSec: 0, stage: "Probing video metadata…" });
  const meta = await probeVideoMetadata(sourceUrl);
  if (signal?.aborted) throw new Error("Conversion canceled.");

  const trimStart = Math.max(0, Math.min(Math.max(0, meta.duration - 0.5), options.trimStart || 0));
  const rawEnd = options.trimEnd > 0 ? options.trimEnd : meta.duration;
  const trimEnd = meta.resolved
    ? Math.max(trimStart + 0.5, Math.min(meta.duration, rawEnd))
    : Math.max(trimStart + 0.5, rawEnd);
  const clipDuration = Math.max(0.5, trimEnd - trimStart);

  const { width, height } = getOutputDimensions(meta.width, meta.height, options.resolution);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not initialize conversion canvas.");

  const video = document.createElement("video");
  video.src = sourceUrl;
  video.playsInline = true;
  video.preload = "auto";
  video.muted = !options.includeAudio;
  video.volume = 1;

  await new Promise<void>((resolve, reject) => {
    const t = window.setTimeout(() => resolve(), 8000);
    video.onloadeddata = () => {
      window.clearTimeout(t);
      resolve();
    };
    video.onerror = () => {
      window.clearTimeout(t);
      reject(new Error("Could not decode source video in this browser."));
    };
  });
  if (signal?.aborted) throw new Error("Conversion canceled.");

  // Seek to trim start if needed
  if (trimStart > 0.05) {
    await new Promise<void>((resolve) => {
      const t = window.setTimeout(resolve, 2500);
      video.onseeked = () => {
        window.clearTimeout(t);
        video.onseeked = null;
        resolve();
      };
      try {
        video.currentTime = trimStart;
      } catch {
        window.clearTimeout(t);
        resolve();
      }
    });
  }

  // Capture canvas stream + optional silent Web Audio capture (never blasts speakers)
  const stream = canvas.captureStream(options.fps || 30);
  let audioCtx: AudioContext | null = null;
  if (options.includeAudio) {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      const sourceNode = audioCtx.createMediaElementSource(video);
      const destNode = audioCtx.createMediaStreamDestination();
      sourceNode.connect(destNode);
      destNode.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
    } catch {
      // Fallback: continue converting video cleanly even if source has no audio track
      if (audioCtx) {
        try {
          await audioCtx.close();
        } catch {
          // ignore
        }
        audioCtx = null;
      }
    }
  }

  const recorderOpts: MediaRecorderOptions = {
    videoBitsPerSecond: getTargetBitrate(width, height, options.quality),
  };
  if (mimeType) recorderOpts.mimeType = mimeType;

  const recorder = new MediaRecorder(stream, recorderOpts);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const donePromise = new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => reject(new Error("Video encoder failed during conversion."));
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType || `video/${extension}` }));
    };
  });

  // Paint first frame before starting recorder so output never opens black
  ctx.drawImage(video, 0, 0, width, height);
  recorder.start(500);
  await video.play().catch(() => {
    throw new Error("Playback blocked while starting conversion. Try clicking Convert again.");
  });

  const startedAt = performance.now();
  let rafId = 0;
  let lastProgressAt = 0;
  let finished = false;

  const stopEverything = () => {
    if (finished) return;
    finished = true;
    window.cancelAnimationFrame(rafId);
    try {
      video.pause();
    } catch {
      // ignore
    }
    try {
      if (recorder.state !== "inactive") recorder.stop();
    } catch {
      // ignore
    }
  };

  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      stopEverything();
      reject(new Error("Conversion canceled."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    video.onended = () => {
      signal?.removeEventListener("abort", onAbort);
      stopEverything();
      resolve();
    };

    const drawLoop = () => {
      if (finished) return;
      if (signal?.aborted) {
        onAbort();
        return;
      }

      if (video.readyState >= 2) {
        ctx.drawImage(video, 0, 0, width, height);
      }

      const elapsed = Math.max(0, video.currentTime - trimStart);
      const wallSec = (performance.now() - startedAt) / 1000;
      const effectiveElapsed = Math.max(elapsed, Math.min(clipDuration, wallSec));
      const now = performance.now();
      if (now - lastProgressAt > 180) {
        lastProgressAt = now;
        const pct = Math.min(98, Math.round(4 + (effectiveElapsed / clipDuration) * 94));
        const eta = Math.max(0, clipDuration - effectiveElapsed);
        onProgress({
          percent: pct,
          currentSec: Number(effectiveElapsed.toFixed(1)),
          totalSec: Number(clipDuration.toFixed(1)),
          etaSec: Math.round(eta),
          stage: `Converting to ${extension.toUpperCase()} (${width}×${height})`,
        });
      }

      if (video.currentTime >= trimEnd - 0.04 || video.ended) {
        signal?.removeEventListener("abort", onAbort);
        stopEverything();
        resolve();
        return;
      }

      rafId = window.requestAnimationFrame(drawLoop);
    };

    rafId = window.requestAnimationFrame(drawLoop);
  });

  onProgress({
    percent: 99,
    currentSec: Number(clipDuration.toFixed(1)),
    totalSec: Number(clipDuration.toFixed(1)),
    etaSec: 0,
    stage: "Finalizing output container…",
  });

  const outBlob = await donePromise;

  stream.getTracks().forEach((tr) => tr.stop());
  video.removeAttribute("src");
  video.load();
  if (audioCtx) {
    try {
      await audioCtx.close();
    } catch {
      // ignore
    }
  }

  onProgress({
    percent: 100,
    currentSec: Number(clipDuration.toFixed(1)),
    totalSec: Number(clipDuration.toFixed(1)),
    etaSec: 0,
    stage: "Conversion complete",
  });

  return {
    blob: outBlob,
    filename: `${baseName}.${extension}`,
    extension,
    mimeType: outBlob.type || mimeType || `video/${extension}`,
    width,
    height,
    duration: Number(clipDuration.toFixed(2)),
    usedFallbackToWebm,
  };
}
