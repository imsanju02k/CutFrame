import { EditorProject, ExportConfig, MediaAsset } from "../types/editor";
import {
  MediaElementCache,
  computeTimelineLayout,
  getExportDimensions,
  getProjectDuration,
  renderFrameToCanvas,
} from "./canvasRenderer";
import {
  applyVoiceFxParams,
  createVoiceFxNodes,
  hasActiveVoiceFx,
  semitonesToRate,
} from "./voiceFx";

function chooseMimeType(format: ExportConfig["format"]): {
  mimeType: string;
  extension: "mp4" | "webm";
} {
  const mp4Candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1",
    "video/mp4",
  ];
  const webmCandidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];

  if (format === "mp4" || format === "auto") {
    for (const c of mp4Candidates) {
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c)) {
        return { mimeType: c, extension: "mp4" };
      }
    }
  }
  for (const c of webmCandidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c)) {
      return { mimeType: c, extension: "webm" };
    }
  }
  return { mimeType: "", extension: "webm" };
}

function getBitrate(config: ExportConfig): number {
  const resMul =
    config.resolution === "4k"
      ? 2.2
      : config.resolution === "2k"
      ? 1.5
      : config.resolution === "1080p"
      ? 1.0
      : 0.55;
  const qBase =
    config.quality === "master"
      ? 16_000_000
      : config.quality === "high"
      ? 10_000_000
      : 5_000_000;
  return Math.round(qBase * resMul);
}

export async function exportProjectVideo(
  project: EditorProject,
  assets: Map<string, MediaAsset>,
  cache: MediaElementCache,
  config: ExportConfig,
  onProgress: (pct: number, stage: string) => void,
  signal?: AbortSignal
): Promise<{ blob: Blob; filename: string; width: number; height: number; extension: string }> {
  const { width, height } = getExportDimensions(project.aspectRatio, config.resolution);
  const totalDuration = Math.max(0.5, getProjectDuration(project));
  const { mimeType, extension } = chooseMimeType(config.format);

  onProgress(2, `Preparing ${width}×${height} canvas`);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not initialize export canvas context.");

  // Set up Web Audio mixing for background music & voiceover tracks
  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  const scheduledSources: AudioBufferSourceNode[] = [];

  const activeAudioClips = project.audioClips.filter((c) => !c.muted && c.volume > 0);
  const voiceWindows = activeAudioClips
    .filter((c) => c.track === "voiceover" && (c.voiceFx?.autoDuckMusic ?? true))
    .map((c) => ({ start: c.startTime, end: c.startTime + Math.max(0.1, c.trimEnd - c.trimStart) }));

  if (activeAudioClips.length > 0) {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      audioDest = audioCtx.createMediaStreamDestination();

      for (const clip of activeAudioClips) {
        const asset = assets.get(clip.assetId);
        if (!asset?.url) continue;
        // Skip full RAM decode on huge (>200MB) audio files to prevent tab OOM during export
        if (asset.sizeBytes && asset.sizeBytes > 200 * 1024 * 1024) continue;
        try {
          const resp = await fetch(asset.url);
          const buf = await resp.arrayBuffer();
          const decoded = await audioCtx.decodeAudioData(buf);
          const src = audioCtx.createBufferSource();
          src.buffer = decoded;
          const rate = clip.voiceFx?.pitchShift ? semitonesToRate(clip.voiceFx.pitchShift) : 1;
          src.playbackRate.value = rate;

          const gain = audioCtx.createGain();
          const clipDur = Math.max(0.1, clip.trimEnd - clip.trimStart);
          const baseT = audioCtx.currentTime + clip.startTime;
          gain.gain.setValueAtTime(clip.volume, baseT);
          if (clip.fadeIn > 0) {
            gain.gain.setValueAtTime(0.001, baseT);
            gain.gain.linearRampToValueAtTime(
              clip.volume,
              baseT + Math.min(clip.fadeIn, clipDur * 0.5)
            );
          }
          if (clip.fadeOut > 0) {
            const outStart = Math.max(0, clipDur - Math.min(clip.fadeOut, clipDur * 0.5));
            gain.gain.setValueAtTime(clip.volume, baseT + outStart);
            gain.gain.linearRampToValueAtTime(0.001, baseT + clipDur);
          }

          // Auto-duck background music smoothly whenever voiceover is active
          if (clip.track === "music" && voiceWindows.length > 0) {
            voiceWindows.forEach((vw) => {
              const s = Math.max(clip.startTime, vw.start);
              const e = Math.min(clip.startTime + clipDur, vw.end);
              if (e > s) {
                gain.gain.setTargetAtTime(clip.volume * 0.3, audioCtx!.currentTime + s, 0.12);
                gain.gain.setTargetAtTime(clip.volume, audioCtx!.currentTime + e, 0.25);
              }
            });
          }

          if (hasActiveVoiceFx(clip.voiceFx)) {
            const fxNodes = createVoiceFxNodes(audioCtx);
            applyVoiceFxParams(fxNodes, clip.voiceFx, 1);
            src.connect(fxNodes.input);
            fxNodes.output.connect(gain);
          } else {
            src.connect(gain);
          }

          gain.connect(audioDest);
          src.start(baseT, clip.trimStart, clipDur);
          scheduledSources.push(src);
        } catch {
          // Skip undecodable audio clips gracefully
        }
      }
    } catch {
      audioCtx = null;
      audioDest = null;
    }
  }

  const stream = canvas.captureStream(config.fps);
  if (audioDest) {
    audioDest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  }

  const recorderOpts: MediaRecorderOptions = {
    videoBitsPerSecond: getBitrate(config),
  };
  if (mimeType) recorderOpts.mimeType = mimeType;

  const recorder = new MediaRecorder(stream, recorderOpts);
  const chunks: Blob[] = [];

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const { slots } = computeTimelineLayout(project.clips);

  const recordingPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => reject(new Error("MediaRecorder encountered an encoding error."));
    recorder.onstop = () => {
      const outType = mimeType || "video/webm";
      resolve(new Blob(chunks, { type: outType }));
    };
  });

  recorder.start(250);
  onProgress(5, `Encoding ${config.resolution.toUpperCase()} at ${config.fps} fps`);

  const startMs = performance.now();
  const frameIntervalMs = 1000 / config.fps;

  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (signal?.aborted) {
        recorder.stop();
        reject(new Error("Export canceled."));
        return;
      }
      const elapsedSec = (performance.now() - startMs) / 1000;
      const clampedT = Math.min(totalDuration, elapsedSec);

      // Sync any video elements inside export timeline
      const activeSlot = slots.find((s) => clampedT >= s.start && clampedT < s.end);
      if (activeSlot && activeSlot.clip.kind === "video") {
        const vid = cache.videos.get(activeSlot.clip.assetId);
        if (vid) {
          const desired = activeSlot.clip.trimStart + (clampedT - activeSlot.start) * (activeSlot.clip.speed || 1);
          if (Math.abs(vid.currentTime - desired) > 0.25) {
            try {
              vid.currentTime = desired;
            } catch {
              // ignore seek race
            }
          }
        }
      }

      renderFrameToCanvas(ctx, project, clampedT, width, height, cache, true);

      const pct = Math.min(97, Math.round(5 + (clampedT / totalDuration) * 92));
      onProgress(pct, `Rendering ${clampedT.toFixed(1)}s / ${totalDuration.toFixed(1)}s`);

      if (elapsedSec >= totalDuration) {
        resolve();
      } else {
        setTimeout(tick, Math.max(8, frameIntervalMs * 0.85));
      }
    };
    tick();
  });

  onProgress(98, "Finalizing video container");
  recorder.stop();
  scheduledSources.forEach((s) => {
    try {
      s.stop();
    } catch {
      // ignore
    }
  });
  if (audioCtx) {
    try {
      await audioCtx.close();
    } catch {
      // ignore
    }
  }

  const blob = await recordingPromise;
  const safeName =
    project.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "cutframe-export";
  const filename = `${safeName}-${config.resolution}.${extension}`;

  onProgress(100, "Export complete");
  return { blob, filename, width, height, extension };
}
