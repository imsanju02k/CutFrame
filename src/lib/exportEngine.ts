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
    "video/mp4;codecs=avc1.4d002a,mp4a.40.2",
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1,mp4a.40.2",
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

export function resolveExportTarget(
  project: EditorProject,
  config: ExportConfig
): {
  filename: string;
  mimeType: string;
  extension: "mp4" | "webm";
  width: number;
  height: number;
} {
  const { width, height } = getExportDimensions(project.aspectRatio, config.resolution);
  const { mimeType, extension } = chooseMimeType(config.format);
  const safeName =
    project.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "cutframe-export";
  return {
    filename: `${safeName}-${config.resolution}.${extension}`,
    mimeType,
    extension,
    width,
    height,
  };
}

export interface ExportResult {
  blob?: Blob;
  filename: string;
  width: number;
  height: number;
  extension: string;
  bytesWritten: number;
  streamedToDisk: boolean;
}

interface ExportVideoEntry {
  video: HTMLVideoElement;
  gain: GainNode | null;
  fx: ReturnType<typeof createVoiceFxNodes> | null;
}

function waitForVideoReady(vid: HTMLVideoElement, timeoutMs = 5000): Promise<void> {
  if (vid.readyState >= 2) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      vid.removeEventListener("canplay", done);
      vid.removeEventListener("loadeddata", done);
      vid.removeEventListener("error", done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    vid.addEventListener("canplay", done, { once: true });
    vid.addEventListener("loadeddata", done, { once: true });
    vid.addEventListener("error", done, { once: true });
  });
}

function seekVideoAndWait(vid: HTMLVideoElement, targetTime: number, timeoutMs = 2500): Promise<void> {
  if (Math.abs(vid.currentTime - targetTime) < 0.08 && vid.readyState >= 2) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      vid.removeEventListener("seeked", done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    vid.addEventListener("seeked", done, { once: true });
    try {
      vid.currentTime = Math.max(0, targetTime);
    } catch {
      done();
    }
  });
}

export async function exportProjectVideo(
  project: EditorProject,
  assets: Map<string, MediaAsset>,
  cache: MediaElementCache,
  config: ExportConfig,
  onProgress: (pct: number, stage: string, bytesWritten?: number) => void,
  signal?: AbortSignal,
  writable?: FileSystemWritableFileStream | null,
  overrideFilename?: string
): Promise<ExportResult> {
  const target = resolveExportTarget(project, config);
  const { width, height, mimeType, extension } = target;
  const filename = overrideFilename || target.filename;
  const totalDuration = Math.max(0.5, getProjectDuration(project));
  const streamedToDisk = Boolean(writable);

  onProgress(2, `Preparing ${width}×${height} canvas & audio engine`, 0);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error("Could not initialize export canvas context.");
  }

  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  const scheduledSources: AudioBufferSourceNode[] = [];
  const exportVideoEntries = new Map<string, ExportVideoEntry>();
  const exportCache: MediaElementCache = {
    images: cache.images,
    videos: new Map(),
    lastFrames: new Map(),
    lastSnapshotMs: new Map(),
  };

  let recorder: MediaRecorder | null = null;
  let writeQueue: Promise<void> = Promise.resolve();
  let writeError: Error | null = null;
  let bytesWritten = 0;

  const { slots } = computeTimelineLayout(project.clips);
  const uniqueVideoAssetIds = Array.from(
    new Set(
      slots
        .filter((s) => s.clip.kind === "video")
        .map((s) => s.clip.assetId)
        .filter((id) => Boolean(assets.get(id)?.url))
    )
  );
  const activeAudioClips = project.audioClips.filter((c) => !c.muted && c.volume > 0);
  const needsAudio = activeAudioClips.length > 0 || uniqueVideoAssetIds.length > 0;

  try {
    // 1. Initialize unified AudioContext + MediaStreamDestination for BOTH video voice AND audio tracks
    if (needsAudio) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audioCtx = new AudioCtx();
        audioDest = audioCtx.createMediaStreamDestination();
        if (audioCtx.state === "suspended") {
          await audioCtx.resume().catch(() => {});
        }
      } catch {
        audioCtx = null;
        audioDest = null;
      }
    }

    // 2. Create dedicated hidden export <video> elements so we can play smoothly + capture embedded voice
    //    without clashing with the preview player or muting/echoing through speakers.
    if (uniqueVideoAssetIds.length > 0) {
      onProgress(3, "Loading video tracks & voice audio…", 0);
      for (const assetId of uniqueVideoAssetIds) {
        const asset = assets.get(assetId);
        if (!asset?.url) continue;
        const vid = document.createElement("video");
        vid.src = asset.url;
        vid.playsInline = true;
        vid.preload = "auto";
        vid.muted = false; // routed to audioDest only (NOT speakers)
        vid.volume = 1;
        // Only set crossOrigin on remote HTTP(S) URLs; blob:/data: URLs never need it
        if (/^https?:\/\//i.test(asset.url)) {
          vid.crossOrigin = "anonymous";
        }
        // Keep video alive off-screen so Chromium doesn't throttle decoding during long exports
        vid.style.position = "fixed";
        vid.style.left = "-9999px";
        vid.style.top = "0";
        vid.style.width = "16px";
        vid.style.height = "16px";
        vid.style.opacity = "0.001";
        vid.style.pointerEvents = "none";
        document.body.appendChild(vid);

        let gain: GainNode | null = null;
        let fx: ReturnType<typeof createVoiceFxNodes> | null = null;
        if (audioCtx && audioDest) {
          try {
            const src = audioCtx.createMediaElementSource(vid);
            fx = createVoiceFxNodes(audioCtx);
            gain = audioCtx.createGain();
            gain.gain.value = 1;
            src.connect(fx.input);
            fx.output.connect(gain);
            gain.connect(audioDest);
          } catch {
            // Fall back silently if audio source cannot attach
            gain = null;
            fx = null;
          }
        }

        exportVideoEntries.set(assetId, { video: vid, gain, fx });
        exportCache.videos.set(assetId, vid);
      }

      // Pre-seek the very first video clip so frame 0 is sharp & ready immediately
      const firstVideoSlot = slots.find((s) => s.clip.kind === "video");
      if (firstVideoSlot) {
        const entry = exportVideoEntries.get(firstVideoSlot.clip.assetId);
        if (entry) {
          await waitForVideoReady(entry.video, 6000);
          await seekVideoAndWait(entry.video, firstVideoSlot.clip.trimStart, 3000);
        }
      }
    }

    // 3. Schedule voiceover & background music tracks into the SAME audioDest
    if (audioCtx && audioDest && activeAudioClips.length > 0) {
      const voiceWindows = activeAudioClips
        .filter((c) => c.track === "voiceover" && (c.voiceFx?.autoDuckMusic ?? true))
        .map((c) => ({
          start: c.startTime,
          end: c.startTime + Math.max(0.1, c.trimEnd - c.trimStart),
        }));

      for (const clip of activeAudioClips) {
        const asset = assets.get(clip.assetId);
        if (!asset?.url) continue;
        // Keep RAM usage lean on Windows: skip full PCM decode for large (>60MB) standalone audio files
        if (asset.sizeBytes && asset.sizeBytes > 60 * 1024 * 1024) continue;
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
    }

    // 4. Draw crisp initial frame before starting MediaRecorder
    renderFrameToCanvas(ctx, project, 0, width, height, exportCache, true);

    const stream = canvas.captureStream(config.fps);
    if (audioDest) {
      audioDest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    }

    const recorderOpts: MediaRecorderOptions = {
      videoBitsPerSecond: getBitrate(config),
      audioBitsPerSecond: 192_000,
    };
    if (mimeType) recorderOpts.mimeType = mimeType;

    recorder = new MediaRecorder(stream, recorderOpts);
    const ramChunks: Blob[] = [];

    recorder.ondataavailable = (ev) => {
      const chunk = ev.data;
      if (!chunk || chunk.size === 0) return;
      if (writable) {
        writeQueue = writeQueue.then(async () => {
          if (writeError) return;
          try {
            await writable.write(chunk);
            bytesWritten += chunk.size;
          } catch (err) {
            writeError =
              err instanceof Error ? err : new Error("Disk write failed during render.");
          }
        });
      } else {
        ramChunks.push(chunk);
        bytesWritten += chunk.size;
      }
    };

    const stoppedPromise = new Promise<void>((resolve, reject) => {
      recorder!.onerror = () => reject(new Error("MediaRecorder encountered an encoding error."));
      recorder!.onstop = () => resolve();
    });

    // 1s timeslice streams chunks straight to disk so RAM stays flat even on 22+ min exports
    recorder.start(streamedToDisk ? 1000 : 500);
    onProgress(
      5,
      streamedToDisk
        ? `Streaming ${extension.toUpperCase()} (${config.resolution.toUpperCase()} · ${config.fps} fps) to disk`
        : `Encoding ${extension.toUpperCase()} (${config.resolution.toUpperCase()} · ${config.fps} fps)`,
      0
    );

    // 5. Smooth real-time playback loop — plays each video clip natively instead of seeking every 0.25s
    let activeSlotId: string | null = null;
    let activeClipEndSrc = 0;
    let activeAssetId: string | null = null;
    let timelineTime = 0;
    let lastPerf = performance.now();
    let rafId: number | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const activateSlot = (slotIdx: number) => {
      const slot = slots[slotIdx];
      if (!slot) {
        // Pause all videos once past the last video clip (e.g. extended GIF/audio tail)
        exportVideoEntries.forEach(({ video, gain }) => {
          if (!video.paused) video.pause();
          if (gain && audioCtx) gain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.02);
        });
        activeSlotId = null;
        activeAssetId = null;
        return;
      }

      const clip = slot.clip;
      const sameSeamlessStream =
        clip.kind === "video" &&
        activeAssetId === clip.assetId &&
        Math.abs(clip.trimStart - activeClipEndSrc) < 0.08;

      // Pause/mute all other video elements
      exportVideoEntries.forEach((entry, id) => {
        if (clip.kind !== "video" || id !== clip.assetId) {
          if (!entry.video.paused) entry.video.pause();
          if (entry.gain && audioCtx) {
            entry.gain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.015);
          }
        }
      });

      if (clip.kind === "video") {
        const entry = exportVideoEntries.get(clip.assetId);
        if (entry) {
          const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
          const pitchRate = clip.voiceFx?.pitchShift ? semitonesToRate(clip.voiceFx.pitchShift) : 1;
          entry.video.playbackRate = speed * pitchRate;
          if (entry.fx) {
            applyVoiceFxParams(entry.fx, clip.voiceFx, 1);
          }
          if (entry.gain && audioCtx) {
            const targetVol = clip.muted ? 0 : Math.max(0, Math.min(1, clip.volume));
            entry.gain.gain.setTargetAtTime(targetVol, audioCtx.currentTime, 0.02);
          }

          if (!sameSeamlessStream) {
            const desiredSrc = clip.trimStart + Math.max(0, timelineTime - slot.start) * speed;
            if (Math.abs(entry.video.currentTime - desiredSrc) > 0.12) {
              try {
                entry.video.currentTime = desiredSrc;
              } catch {
                // ignore seek race
              }
            }
          }

          if (entry.video.paused) {
            entry.video.play().catch(() => {});
          }
        }
      }

      activeSlotId = slot.clip.id;
      activeAssetId = clip.kind === "video" ? clip.assetId : null;
      activeClipEndSrc = clip.trimEnd;
    };

    const stopLoopTimers = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
      rafId = null;
      fallbackTimer = null;
    };

    await new Promise<void>((resolve, reject) => {
      let finished = false;
      let lastProgressUiMs = 0;

      const finish = (err?: Error) => {
        if (finished) return;
        finished = true;
        stopLoopTimers();
        if (err) reject(err);
        else resolve();
      };

      const step = () => {
        if (finished) return;
        if (signal?.aborted) {
          finish(new Error("Export canceled."));
          return;
        }
        if (writeError) {
          finish(writeError);
          return;
        }

        const now = performance.now();
        const dt = Math.min(0.1, (now - lastPerf) / 1000);
        lastPerf = now;

        const currentSlotIdx = slots.findIndex(
          (s) => timelineTime >= s.start && timelineTime < s.end
        );
        const currentSlot = currentSlotIdx >= 0 ? slots[currentSlotIdx] : null;

        // Video-decoder-mastered export clock: never race ahead or hard-seek mid-clip
        if (currentSlot && currentSlot.clip.kind === "video") {
          const entry = exportVideoEntries.get(currentSlot.clip.assetId);
          const vid = entry?.video;
          const speed = Math.max(0.25, Math.min(4, currentSlot.clip.speed || 1));

          if (vid && vid.readyState >= 2 && !vid.seeking && !vid.paused && !vid.ended) {
            const mapped =
              currentSlot.start + (vid.currentTime - currentSlot.clip.trimStart) / speed;
            if (vid.currentTime >= currentSlot.clip.trimEnd - 0.035) {
              timelineTime = currentSlot.end + 0.001;
            } else if (mapped >= currentSlot.start - 0.05) {
              timelineTime = Math.max(currentSlot.start, Math.min(currentSlot.end, mapped));
            }
          } else if (vid && vid.ended) {
            timelineTime = currentSlot.end + 0.001;
          } else if (vid && (vid.seeking || vid.readyState < 3)) {
            // Hold timeline briefly while buffering so picture and embedded voice stay 100% locked
            if (vid.paused && vid.readyState >= 2 && !vid.seeking) {
              vid.play().catch(() => {});
            }
          } else {
            if (vid && vid.paused && vid.readyState >= 2) {
              vid.play().catch(() => {});
            }
            timelineTime = Math.min(totalDuration, timelineTime + dt);
          }
        } else {
          timelineTime = Math.min(totalDuration, timelineTime + dt);
        }

        const slotIdx = slots.findIndex((s) => timelineTime >= s.start && timelineTime < s.end);
        const activeSlot = slotIdx >= 0 ? slots[slotIdx] : null;

        if ((activeSlot?.clip.id || null) !== activeSlotId) {
          activateSlot(slotIdx);
        }

        if (audioCtx && audioCtx.state === "suspended") {
          audioCtx.resume().catch(() => {});
        }

        renderFrameToCanvas(ctx, project, timelineTime, width, height, exportCache, true, true);

        if (now - lastProgressUiMs > 180) {
          lastProgressUiMs = now;
          const pct = Math.min(96, Math.round(5 + (timelineTime / totalDuration) * 91));
          onProgress(
            pct,
            `Rendering ${timelineTime.toFixed(1)}s / ${totalDuration.toFixed(1)}s`,
            bytesWritten
          );
        }

        if (timelineTime >= totalDuration) {
          finish();
          return;
        }

        // Use rAF when tab is visible for silky frames, plus background timer safety fallback
        if (document.hidden) {
          fallbackTimer = setTimeout(step, Math.max(16, 1000 / config.fps));
        } else {
          rafId = requestAnimationFrame(step);
        }
      };

      // Activate initial slot right away so playback & audio start instantaneously
      activateSlot(slots.findIndex((s) => 0 >= s.start && 0 < s.end));
      lastPerf = performance.now();
      step();
    });

    onProgress(
      98,
      streamedToDisk ? "Flushing final chunks to disk…" : "Finalizing video container…",
      bytesWritten
    );

    // Pause video sources cleanly right as we stop the recorder
    exportVideoEntries.forEach(({ video }) => {
      try {
        video.pause();
      } catch {
        // ignore
      }
    });

    if (recorder.state !== "inactive") {
      recorder.stop();
    }
    await stoppedPromise;

    if (writable) {
      await writeQueue;
      if (writeError) throw writeError;
      await writable.close();
      onProgress(100, "Saved directly to disk", bytesWritten);
      return {
        filename,
        width,
        height,
        extension,
        bytesWritten,
        streamedToDisk: true,
      };
    }

    const outType = mimeType || "video/webm";
    const blob = new Blob(ramChunks, { type: outType });
    ramChunks.length = 0;
    onProgress(100, "Export complete", blob.size);
    return {
      blob,
      filename,
      width,
      height,
      extension,
      bytesWritten: blob.size,
      streamedToDisk: false,
    };
  } catch (err) {
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    if (writable) {
      try {
        await writable.abort();
      } catch {
        // ignore
      }
    }
    throw err;
  } finally {
    scheduledSources.forEach((s) => {
      try {
        s.stop();
      } catch {
        // ignore
      }
    });
    exportVideoEntries.forEach(({ video }) => {
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
        video.remove();
      } catch {
        // ignore
      }
    });
    exportVideoEntries.clear();
    exportCache.videos.clear();
    exportCache.lastFrames?.clear();
    if (audioCtx) {
      try {
        await audioCtx.close();
      } catch {
        // ignore
      }
    }
    canvas.width = 0;
    canvas.height = 0;
  }
}
