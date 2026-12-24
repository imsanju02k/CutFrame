import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioClip,
  CaptionStylePreset,
  EditorProject,
  EditorTemplate,
  FilterSettings,
  MediaAsset,
  SelectedItem,
  SidebarTab,
  SmartCutResult,
  StickerOverlay,
  StickerPresetId,
  StudioView,
  TextOverlay,
  TimelineClip,
  TransitionType,
} from "./types/editor";
import {
  BUILTIN_ASSETS,
  BUILTIN_TEMPLATES,
  createClipFromAsset,
  createDefaultProject,
  createStickerOverlay,
  createTextOverlay,
} from "./data/presets";
import {
  INDEXEDDB_PERSIST_LIMIT_BYTES,
  MAX_MEDIA_FILE_BYTES,
  classifyMediaFile,
  deleteMediaBlob,
  formatBytes,
  getMediaStorageUsage,
  loadActiveProjectId,
  loadCustomTemplates,
  loadMediaBlob,
  loadProjects,
  saveActiveProjectId,
  saveCustomTemplates,
  formatTimecode,
  saveMediaBlob,
  saveProjects,
} from "./lib/storage";
import {
  MediaElementCache,
  computeTimelineLayout,
  getProjectDuration,
} from "./lib/canvasRenderer";
import {
  VoiceFxNodes,
  applyVoiceFxParams,
  createVoiceFxNodes,
  hasActiveVoiceFx,
  semitonesToRate,
} from "./lib/voiceFx";
import { extractWaveformPeaks, getAudioDurationFromBlob } from "./lib/audioEngine";
import TopBar from "./components/TopBar";
import AssetSidebar from "./components/AssetSidebar";
import PreviewCanvas from "./components/PreviewCanvas";
import InspectorPanel from "./components/InspectorPanel";
import Timeline from "./components/Timeline";
import TemplatesView from "./components/TemplatesView";
import ProjectsView from "./components/ProjectsView";
import { probeVideoMetadata } from "./lib/mediaProbe";
import { ConvertResult } from "./lib/videoConverter";
import ExportModal from "./components/ExportModal";
import VideoConverterModal from "./components/VideoConverterModal";

async function readVideoDuration(url: string): Promise<{ duration: number; w: number; h: number; resolved: boolean }> {
  const meta = await probeVideoMetadata(url);
  return { duration: meta.duration, w: meta.width, h: meta.height, resolved: meta.resolved };
}

function readImageDims(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || 1280, h: img.naturalHeight || 720 });
    img.onerror = () => resolve({ w: 1280, h: 720 });
    img.src = url;
  });
}

export default function App() {
  const [projects, setProjects] = useState<EditorProject[]>(() => {
    const stored = loadProjects();
    if (stored.length > 0) {
      return stored.map((p) => ({
        ...p,
        stickers: Array.isArray(p.stickers) ? p.stickers : [],
      }));
    }
    return [createDefaultProject()];
  });

  const [activeProjectId, setActiveProjectId] = useState<string>(() => {
    const storedId = loadActiveProjectId();
    const stored = loadProjects();
    if (storedId && stored.some((p) => p.id === storedId)) return storedId;
    return stored[0]?.id || "proj-starter-tech-review";
  });

  const [customTemplates, setCustomTemplates] = useState<EditorTemplate[]>(() =>
    loadCustomTemplates()
  );

  const [activeView, setActiveView] = useState<StudioView>("edit");
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("media");
  const [selected, setSelected] = useState<SelectedItem | null>({
    type: "clip",
    id: "starter-clip-2",
  });
  const [currentTime, setCurrentTime] = useState(4.4);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [masterMuted, setMasterMuted] = useState(false);
  const [exportModal, setExportModal] = useState<"export" | "share" | null>(null);
  const [converterModal, setConverterModal] = useState<{ open: boolean; assetId?: string | null }>({
    open: false,
    assetId: null,
  });

  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "error" } | null>(null);
  const [timelineClipboard, setTimelineClipboard] = useState<
    | { type: "sticker"; label: string; data: StickerOverlay }
    | { type: "text"; label: string; data: TextOverlay }
    | { type: "audio"; label: string; data: AudioClip }
    | { type: "clip"; label: string; data: TimelineClip }
    | null
  >(null);
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [cacheVersion, setCacheVersion] = useState(0);
  const [storageUsage, setStorageUsage] = useState({ count: 0, bytes: 0 });

  // Undo / Redo stacks (ref-backed so updates never nest setState inside React updaters)
  const [past, setPast] = useState<EditorProject[]>([]);
  const [future, setFuture] = useState<EditorProject[]>([]);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const pastRef = useRef(past);
  pastRef.current = past;
  const futureRef = useRef(future);
  futureRef.current = future;

  const mediaCacheRef = useRef<MediaElementCache>({
    images: new Map(),
    videos: new Map(),
    lastFrames: new Map(),
    lastSnapshotMs: new Map(),
  });
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioGraphRef = useRef<Map<string, VoiceFxNodes>>(new Map());
  const videoGraphRef = useRef<Map<string, VoiceFxNodes>>(new Map());
  const playLastTsRef = useRef<number | null>(null);
  const currentTimeRef = useRef(currentTime);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const activeSlotIdRef = useRef<string | null>(null);
  const activeAssetIdRef = useRef<string | null>(null);
  const activeClipEndSrcRef = useRef<number>(0);
  const uiSyncLastMsRef = useRef<number>(0);

  // Only mirror React state back into ref when paused so throttled UI updates never clobber the 60fps clock
  if (!isPlaying && Math.abs(currentTimeRef.current - currentTime) > 0.001) {
    currentTimeRef.current = currentTime;
  }

  const project = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );
  const projectRef = useRef(project);
  projectRef.current = project;

  const timelineLayout = useMemo(() => computeTimelineLayout(project.clips), [project.clips]);
  const timelineLayoutRef = useRef(timelineLayout);
  timelineLayoutRef.current = timelineLayout;

  const totalDuration = useMemo(() => getProjectDuration(project), [project]);

  useEffect(() => {
    if (currentTimeRef.current > totalDuration) {
      currentTimeRef.current = totalDuration;
      setCurrentTime(totalDuration);
    }
  }, [totalDuration]);

  const notify = useCallback((msg: string, tone: "ok" | "error" = "ok") => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3200);
  }, []);

  // Refresh IndexedDB storage stats when projects view or uploads change
  const refreshStorageStats = useCallback(async () => {
    const usage = await getMediaStorageUsage();
    setStorageUsage(usage);
  }, []);

  useEffect(() => {
    refreshStorageStats();
  }, [refreshStorageStats, activeView]);

  // Persist projects to localStorage automatically
  useEffect(() => {
    saveProjects(projects);
  }, [projects]);

  useEffect(() => {
    saveActiveProjectId(activeProjectId);
  }, [activeProjectId]);

  useEffect(() => {
    saveCustomTemplates(customTemplates);
  }, [customTemplates]);

  // Hydrate custom IndexedDB blobs into object URLs for active project
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (const asset of project.customAssets) {
        if (asset.blobKey && !blobUrls[asset.id]) {
          const blob = await loadMediaBlob(asset.blobKey);
          if (blob && !cancelled) {
            const url = URL.createObjectURL(blob);
            setBlobUrls((prev) => ({ ...prev, [asset.id]: url }));
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [project.customAssets, blobUrls]);

  // Combined assets map (builtin excluding deleted + hydrated custom assets)
  const allAssets = useMemo<MediaAsset[]>(() => {
    const hidden = new Set(project.hiddenAssetIds || []);
    const builtins = BUILTIN_ASSETS.filter((a) => !hidden.has(a.id));
    const custom = project.customAssets.map((a) => ({
      ...a,
      url: blobUrls[a.id] || a.url,
    }));
    return [...builtins, ...custom];
  }, [project.customAssets, project.hiddenAssetIds, blobUrls]);

  const assetMap = useMemo(() => {
    const m = new Map<string, MediaAsset>();
    allAssets.forEach((a) => m.set(a.id, a));
    return m;
  }, [allAssets]);

  // Preload image & video HTML elements into canvas cache
  useEffect(() => {
    const cache = mediaCacheRef.current;
    allAssets.forEach((asset) => {
      if (!asset.url) return;
      if (asset.kind === "image" && !cache.images.has(asset.id)) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => setCacheVersion((v) => v + 1);
        img.src = asset.url;
        cache.images.set(asset.id, img);
      } else if (asset.kind === "video" && !cache.videos.has(asset.id)) {
        const vid = document.createElement("video");
        vid.src = asset.url;
        vid.muted = false;
        vid.playsInline = true;
        // Keep streaming buffer warm on long 30-60 min local videos so playback doesn't stall at ~5s
        vid.preload = "auto";
        if (/^https?:\/\//i.test(asset.url)) {
          vid.crossOrigin = "anonymous";
        }
        const bump = () => setCacheVersion((v) => v + 1);
        const bumpIfPaused = () => {
          if (!isPlayingRef.current) bump();
        };
        vid.onloadedmetadata = bumpIfPaused;
        vid.onloadeddata = bumpIfPaused;
        vid.oncanplay = bumpIfPaused;
        vid.onseeked = bumpIfPaused;
        // If a long .webm finishes resolving its true duration after initial import, sync it into the timeline
        vid.ondurationchange = () => {
          const d = vid.duration;
          if (!Number.isFinite(d) || d <= 0) return;
          const fixedDur = Number(d.toFixed(2));
          if (Math.abs(fixedDur - asset.duration) > 2 && asset.duration <= 10.5) {
            setProjects((list) =>
              list.map((p) => ({
                ...p,
                customAssets: p.customAssets.map((a) =>
                  a.id === asset.id ? { ...a, duration: fixedDur } : a
                ),
                clips: p.clips.map((c) =>
                  c.assetId === asset.id && c.sourceDuration <= 10.5
                    ? { ...c, sourceDuration: fixedDur, trimEnd: fixedDur }
                    : c
                ),
              }))
            );
          }
          bump();
        };
        cache.videos.set(asset.id, vid);
      }
    });
  }, [allAssets]);

  // Helper to commit project mutations with flat, reliable undo history
  const pushUndoSnapshot = useCallback(() => {
    const current =
      projectsRef.current.find((p) => p.id === activeProjectId) || projectsRef.current[0];
    if (!current) return;
    const nextPast = [...pastRef.current.slice(-29), current];
    pastRef.current = nextPast;
    futureRef.current = [];
    setPast(nextPast);
    setFuture([]);
  }, [activeProjectId]);

  const mutateProject = useCallback(
    (updater: (prev: EditorProject) => EditorProject, pushUndo = true) => {
      const list = projectsRef.current;
      const current = list.find((p) => p.id === activeProjectId);
      if (!current) return;
      if (pushUndo) {
        const nextPast = [...pastRef.current.slice(-29), current];
        pastRef.current = nextPast;
        futureRef.current = [];
        setPast(nextPast);
        setFuture([]);
      }
      const updated = {
        ...updater(current),
        updatedAt: Date.now(),
        lastSavedAt: Date.now(),
      };
      const nextList = list.map((p) => (p.id === activeProjectId ? updated : p));
      projectsRef.current = nextList;
      setProjects(nextList);
    },
    [activeProjectId]
  );

  const ensureValidSelection = useCallback((restored: EditorProject) => {
    setSelected((prev) => {
      if (prev) {
        const exists =
          (prev.type === "clip" && restored.clips.some((c) => c.id === prev.id)) ||
          (prev.type === "text" && restored.texts.some((t) => t.id === prev.id)) ||
          (prev.type === "audio" && restored.audioClips.some((a) => a.id === prev.id)) ||
          (prev.type === "sticker" && (restored.stickers || []).some((s) => s.id === prev.id));
        if (exists) return prev;
      }
      const { slots } = computeTimelineLayout(restored.clips);
      const t = currentTimeRef.current;
      const slot =
        slots.find((s) => t >= s.start && t < s.end) || slots[0] || null;
      return slot ? { type: "clip", id: slot.clip.id } : null;
    });
  }, []);

  const handleUndo = useCallback(() => {
    const hist = pastRef.current;
    if (hist.length === 0) return;
    const previous = hist[hist.length - 1];
    const current =
      projectsRef.current.find((p) => p.id === activeProjectId) || projectsRef.current[0];

    const nextPast = hist.slice(0, -1);
    const nextFuture = current ? [current, ...futureRef.current.slice(0, 29)] : futureRef.current;
    const nextList = projectsRef.current.map((p) =>
      p.id === activeProjectId ? previous : p
    );

    pastRef.current = nextPast;
    futureRef.current = nextFuture;
    projectsRef.current = nextList;

    setPast(nextPast);
    setFuture(nextFuture);
    setProjects(nextList);
    ensureValidSelection(previous);
    setCacheVersion((v) => v + 1);
  }, [activeProjectId, ensureValidSelection]);

  const handleRedo = useCallback(() => {
    const fut = futureRef.current;
    if (fut.length === 0) return;
    const nextState = fut[0];
    const current =
      projectsRef.current.find((p) => p.id === activeProjectId) || projectsRef.current[0];

    const nextPast = current ? [...pastRef.current.slice(-29), current] : pastRef.current;
    const nextFuture = fut.slice(1);
    const nextList = projectsRef.current.map((p) =>
      p.id === activeProjectId ? nextState : p
    );

    pastRef.current = nextPast;
    futureRef.current = nextFuture;
    projectsRef.current = nextList;

    setPast(nextPast);
    setFuture(nextFuture);
    setProjects(nextList);
    ensureValidSelection(nextState);
    setCacheVersion((v) => v + 1);
  }, [activeProjectId, ensureValidSelection]);

  // Helper to get or initialize shared AudioContext for live noise-cancellation preview
  const getAudioCtx = useCallback(() => {
    if (!audioCtxRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current.state === "suspended") {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  // Sync audio playback during timeline play with live Web Audio DSP voice FX + music auto-ducking
  const syncAudioElements = useCallback(
    (t: number, playing: boolean, forceSeek = false, holdForBuffer = false) => {
      const els = audioElsRef.current;
      const activeAudioList = projectRef.current.audioClips;
      const activeIds = new Set(activeAudioList.map((c) => c.id));
      for (const [id, el] of els.entries()) {
        if (!activeIds.has(id)) {
          el.pause();
          els.delete(id);
          audioGraphRef.current.delete(id);
        }
      }

      // Check whether any unmuted voiceover clip requesting auto-duck is currently playing
      const isVoiceActive = activeAudioList.some((c) => {
        if (c.track !== "voiceover" || c.muted) return false;
        if (c.voiceFx && c.voiceFx.autoDuckMusic === false) return false;
        const dur = Math.max(0.2, c.trimEnd - c.trimStart);
        return t >= c.startTime && t < c.startTime + dur;
      });

      activeAudioList.forEach((clip) => {
        const asset = assetMap.get(clip.assetId);
        if (!asset?.url) return;
        let el = els.get(clip.id);
        if (!el) {
          el = new Audio(asset.url);
          el.preload = "auto";
          if (/^https?:\/\//i.test(asset.url)) {
            el.crossOrigin = "anonymous";
          }
          els.set(clip.id, el);
        }
        const dur = Math.max(0.2, clip.trimEnd - clip.trimStart);
        const inRange = t >= clip.startTime && t < clip.startTime + dur;
        const pitchRate = clip.voiceFx?.pitchShift ? semitonesToRate(clip.voiceFx.pitchShift) : 1;
        if (Math.abs(el.playbackRate - pitchRate) > 0.01) {
          el.playbackRate = pitchRate;
        }
        const desiredTime = clip.trimStart + (t - clip.startTime) * pitchRate;

        if (playing && !holdForBuffer && inRange && !clip.muted && !masterMuted) {
          // Compute fade gain envelope + auto-ducking on music
          const local = t - clip.startTime;
          let vol = clip.volume;
          if (clip.fadeIn > 0 && local < clip.fadeIn) {
            vol *= local / clip.fadeIn;
          }
          if (clip.fadeOut > 0 && local > dur - clip.fadeOut) {
            vol *= Math.max(0, (dur - local) / clip.fadeOut);
          }
          if (clip.track === "music" && isVoiceActive) {
            vol *= 0.3;
          }

          // Wire Web Audio DSP rack on demand when user applies voice FX / noise cancellation
          let fxNodes = audioGraphRef.current.get(clip.id);
          if (!fxNodes && hasActiveVoiceFx(clip.voiceFx)) {
            try {
              const ctx = getAudioCtx();
              const src = ctx.createMediaElementSource(el);
              fxNodes = createVoiceFxNodes(ctx);
              src.connect(fxNodes.input);
              fxNodes.output.connect(ctx.destination);
              audioGraphRef.current.set(clip.id, fxNodes);
            } catch {
              // Fall back cleanly to direct element volume if browser blocks routing
            }
          }

          if (fxNodes) {
            if (audioCtxRef.current?.state === "suspended") {
              audioCtxRef.current.resume().catch(() => {});
            }
            el.volume = 1;
            applyVoiceFxParams(fxNodes, clip.voiceFx, Math.max(0, Math.min(1, vol)));
          } else {
            el.volume = Math.max(0, Math.min(1, vol));
          }

          // Only seek standalone audio on explicit user jump or significant drift (>0.65s) so it never chops
          const tol = forceSeek ? 0.05 : 0.65;
          if (Math.abs(el.currentTime - desiredTime) > tol) {
            try {
              el.currentTime = desiredTime;
            } catch {
              // ignore seek race
            }
          }
          if (el.paused) el.play().catch(() => {});
        } else {
          if (!el.paused) el.pause();
        }
      });
    },
    [assetMap, masterMuted, getAudioCtx]
  );

  // Sync video element frame time + live voice FX DSP on video audio
  // Uses VN/Premiere-style slot handoff so smooth playback NEVER repeatedly hard-seeks the decoder
  const syncVideoElements = useCallback(
    (t: number, playing: boolean, forceSeek = false) => {
      const { slots } = timelineLayoutRef.current;
      const activeSlot = slots.find((s) => t >= s.start && t < s.end) || null;
      const nextSlotId = activeSlot?.clip.id || null;
      const nextAssetId = activeSlot?.clip.kind === "video" ? activeSlot.clip.assetId : null;
      const slotChanged = nextSlotId !== activeSlotIdRef.current;
      const sameSeamlessStream = Boolean(
        playing &&
          !forceSeek &&
          slotChanged &&
          activeSlot &&
          activeSlot.clip.kind === "video" &&
          activeAssetIdRef.current === activeSlot.clip.assetId &&
          Math.abs(activeSlot.clip.trimStart - activeClipEndSrcRef.current) < 0.08
      );

      for (const [assetId, vid] of mediaCacheRef.current.videos.entries()) {
        if (activeSlot && activeSlot.clip.kind === "video" && activeSlot.clip.assetId === assetId) {
          const speed = Math.max(0.25, Math.min(4, activeSlot.clip.speed || 1));
          const pitchRate = activeSlot.clip.voiceFx?.pitchShift
            ? semitonesToRate(activeSlot.clip.voiceFx.pitchShift)
            : 1;
          const desiredRate = speed * pitchRate;
          const desired = activeSlot.clip.trimStart + (t - activeSlot.start) * speed;
          const shouldMute = masterMuted || activeSlot.clip.muted;

          if (vid.muted !== shouldMute) vid.muted = shouldMute;
          if (Math.abs(vid.playbackRate - desiredRate) > 0.01) vid.playbackRate = desiredRate;

          let fxNodes = videoGraphRef.current.get(assetId);
          if (!fxNodes && playing && hasActiveVoiceFx(activeSlot.clip.voiceFx)) {
            try {
              const ctx = getAudioCtx();
              const src = ctx.createMediaElementSource(vid);
              fxNodes = createVoiceFxNodes(ctx);
              src.connect(fxNodes.input);
              fxNodes.output.connect(ctx.destination);
              videoGraphRef.current.set(assetId, fxNodes);
            } catch {
              // fall back to raw element audio
            }
          }

          if (fxNodes) {
            if (playing && audioCtxRef.current?.state === "suspended") {
              audioCtxRef.current.resume().catch(() => {});
            }
            vid.volume = 1;
            applyVoiceFxParams(
              fxNodes,
              activeSlot.clip.voiceFx,
              Math.max(0, Math.min(1, activeSlot.clip.volume))
            );
          } else {
            const clampedVol = Math.max(0, Math.min(1, activeSlot.clip.volume));
            if (Math.abs(vid.volume - clampedVol) > 0.01) vid.volume = clampedVol;
          }

          // Only seek on explicit user scrub/jump, when paused, or entering a NEW non-seamless clip!
          // Never hard-seek mid-clip while playing — the video decoder itself drives the clock.
          const needsSeek =
            forceSeek ||
            !playing ||
            (slotChanged && !sameSeamlessStream && Math.abs(vid.currentTime - desired) > 0.12);

          if (needsSeek && !vid.seeking && Math.abs(vid.currentTime - desired) > (playing ? 0.08 : 0.03)) {
            try {
              vid.currentTime = Math.max(0, desired);
            } catch {
              // ignore seek race
            }
          }

          if (playing && vid.paused && !vid.ended) {
            vid.play().catch(() => {});
          }
          if (!playing && !vid.paused) {
            vid.pause();
          }
        } else if (!vid.paused) {
          vid.pause();
        }
      }

      if (slotChanged || !playing) {
        activeSlotIdRef.current = nextSlotId;
        activeAssetIdRef.current = nextAssetId;
        activeClipEndSrcRef.current = activeSlot?.clip.trimEnd || 0;
      }
    },
    [masterMuted, getAudioCtx]
  );

  // Master rAF playback loop — video-decoder-mastered clock (like VN Editor / Adobe Premiere Pro)
  useEffect(() => {
    if (!isPlaying) {
      playLastTsRef.current = null;
      syncAudioElements(currentTimeRef.current, false, false, false);
      syncVideoElements(currentTimeRef.current, false, false);
      return;
    }

    // Resume audio & kick off active clip immediately when entering play state
    if (audioCtxRef.current?.state === "suspended") {
      audioCtxRef.current.resume().catch(() => {});
    }
    syncVideoElements(currentTimeRef.current, true, false);
    syncAudioElements(currentTimeRef.current, true, false, false);

    let rafId = 0;
    const step = (ts: number) => {
      if (playLastTsRef.current === null) playLastTsRef.current = ts;
      const dt = Math.min(0.1, (ts - playLastTsRef.current) / 1000);
      playLastTsRef.current = ts;

      const cur = currentTimeRef.current;
      const { slots } = timelineLayoutRef.current;
      const activeSlot = slots.find((s) => cur >= s.start && cur < s.end) || null;
      let next = cur;
      let holdForBuffer = false;
      let crossedClipEnd = false;

      if (activeSlot && activeSlot.clip.kind === "video") {
        const vid = mediaCacheRef.current.videos.get(activeSlot.clip.assetId);
        const speed = Math.max(0.25, Math.min(4, activeSlot.clip.speed || 1));

        if (vid && vid.readyState >= 2 && !vid.seeking && !vid.paused && !vid.ended) {
          // Lock timeline directly to the hardware video decoder — ZERO drift, ZERO freeze-seek loops
          const mapped = activeSlot.start + (vid.currentTime - activeSlot.clip.trimStart) / speed;
          if (vid.currentTime >= activeSlot.clip.trimEnd - 0.035) {
            next = activeSlot.end + 0.001;
            crossedClipEnd = true;
          } else if (mapped >= activeSlot.start - 0.05) {
            next = Math.max(activeSlot.start, Math.min(activeSlot.end, mapped));
          }
        } else if (vid && vid.ended) {
          next = activeSlot.end + 0.001;
          crossedClipEnd = true;
        } else if (vid && (vid.seeking || vid.readyState < 3)) {
          // Wait gracefully for decoder buffer instead of racing ahead & breaking voice sync
          if (vid.paused && vid.readyState >= 2 && !vid.seeking) {
            vid.play().catch(() => {});
          }
          holdForBuffer = true;
          next = cur;
        } else {
          // Video missing/not loaded yet — keep trying to start if ready
          if (vid && vid.paused && vid.readyState >= 2) {
            vid.play().catch(() => {});
          }
          next = cur + dt;
        }
      } else {
        // Image clip, title card, or extended GIF/audio tail past video end
        next = cur + dt;
      }

      if (next >= totalDuration) {
        if (loop) {
          next = 0;
          currentTimeRef.current = 0;
          activeSlotIdRef.current = null;
          activeAssetIdRef.current = null;
          setCurrentTime(0);
          uiSyncLastMsRef.current = ts;
          syncVideoElements(0, true, true);
          syncAudioElements(0, true, true, false);
          rafId = requestAnimationFrame(step);
          return;
        } else {
          currentTimeRef.current = totalDuration;
          setCurrentTime(totalDuration);
          setIsPlaying(false);
          return;
        }
      }

      currentTimeRef.current = next;
      syncVideoElements(next, true, false);
      syncAudioElements(next, true, crossedClipEnd, holdForBuffer);

      // Throttle full React tree updates (~24fps) while PreviewCanvas draws smoothly at 60fps
      if (crossedClipEnd || ts - uiSyncLastMsRef.current >= 42) {
        uiSyncLastMsRef.current = ts;
        setCurrentTime(next);
      }

      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration, loop, syncAudioElements, syncVideoElements]);

  const handleSeek = useCallback(
    (time: number, continuePlay?: boolean) => {
      const clamped = Math.max(0, Math.min(totalDuration, time));
      const shouldPlay = continuePlay !== undefined ? continuePlay : isPlayingRef.current;
      currentTimeRef.current = clamped;
      playLastTsRef.current = null;
      uiSyncLastMsRef.current = performance.now();
      activeSlotIdRef.current = null;
      activeAssetIdRef.current = null;
      if (shouldPlay && audioCtxRef.current?.state === "suspended") {
        audioCtxRef.current.resume().catch(() => {});
      }
      setCurrentTime(clamped);
      syncVideoElements(clamped, shouldPlay, true);
      syncAudioElements(clamped, shouldPlay, true, false);
      if (!shouldPlay) setCacheVersion((v) => v + 1);
      if (continuePlay && !isPlayingRef.current) {
        setIsPlaying(true);
      }
    },
    [totalDuration, syncAudioElements, syncVideoElements]
  );

  // Synchronous user-gesture play/pause toggle so browsers immediately unlock crisp voice & audio
  const handleTogglePlay = useCallback(() => {
    const willPlay = !isPlayingRef.current;
    if (willPlay) {
      let startAt = currentTimeRef.current;
      if (startAt >= totalDuration - 0.05) {
        startAt = 0;
        currentTimeRef.current = 0;
        setCurrentTime(0);
        activeSlotIdRef.current = null;
        activeAssetIdRef.current = null;
      }
      // Unlock AudioContext + active <video> synchronously inside the click/Space gesture
      if (audioCtxRef.current?.state === "suspended") {
        audioCtxRef.current.resume().catch(() => {});
      }
      playLastTsRef.current = null;
      uiSyncLastMsRef.current = 0;
      syncVideoElements(startAt, true, false);
      syncAudioElements(startAt, true, false, false);
    } else {
      syncVideoElements(currentTimeRef.current, false, false);
      syncAudioElements(currentTimeRef.current, false, false, false);
    }
    setIsPlaying(willPlay);
  }, [totalDuration, syncVideoElements, syncAudioElements]);

  const handlePreviewTrimFrame = useCallback(
    (assetId: string, sourceTimeSec: number, timelineTimeSec: number) => {
      const clampedTl = Math.max(0, Math.min(totalDuration + 1, timelineTimeSec));
      currentTimeRef.current = clampedTl;
      activeSlotIdRef.current = null;
      activeAssetIdRef.current = null;
      setCurrentTime(clampedTl);
      const vid = mediaCacheRef.current.videos.get(assetId);
      if (vid) {
        if (!vid.paused) vid.pause();
        if (Math.abs(vid.currentTime - sourceTimeSec) > 0.02) {
          try {
            vid.currentTime = Math.max(0, sourceTimeSec);
          } catch {
            // ignore seek race
          }
        }
      }
      setCacheVersion((v) => v + 1);
    },
    [totalDuration]
  );

  // Actions — zero-copy fast import up to 5 GB (fixes 500MB+ IndexedDB quota stalls!)
  const handleUploadMedia = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const imported: MediaAsset[] = [];
    let skippedOversize = 0;
    let skippedUnsupported = 0;
    let largeCount = 0;

    for (const file of Array.from(files)) {
      if (file.size > MAX_MEDIA_FILE_BYTES) {
        skippedOversize++;
        continue;
      }

      const kind = classifyMediaFile(file);
      if (!kind) {
        skippedUnsupported++;
        continue;
      }

      // If user drops an audio file into the Media pane, route it directly to music track
      if (kind === "audio") {
        try {
          const dur = await getAudioDurationFromBlob(file);
          const peaks = await extractWaveformPeaks(file, 64);
          await handleAddAudioAssetAndClip(
            file,
            file.name.replace(/\.[^.]+$/, ""),
            "music",
            dur,
            peaks,
            "local",
            0
          );
        } catch {
          notify(`Could not load audio "${file.name}"`, "error");
        }
        continue;
      }

      const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const isLarge = file.size > INDEXEDDB_PERSIST_LIMIT_BYTES;
      const blobKey = isLarge ? undefined : `blob-${id}`;
      if (isLarge) largeCount++;

      // Create instant zero-copy ObjectURL (handles 500MB - 5GB immediately without RAM duplication)
      const url = URL.createObjectURL(file);
      setBlobUrls((prev) => ({ ...prev, [id]: url }));

      let duration = 4.5;
      let width = 1920;
      let height = 1080;
      if (kind === "video") {
        const meta = await readVideoDuration(url);
        duration = meta.duration;
        width = meta.w;
        height = meta.h;
      } else {
        const dims = await readImageDims(url);
        width = dims.w;
        height = dims.h;
      }

      imported.push({
        id,
        name: file.name.replace(/\.[^.]+$/, ""),
        kind,
        source: "local",
        blobKey,
        isSessionOnly: isLarge,
        mimeType: file.type || (kind === "video" ? "video/mp4" : "image/png"),
        duration,
        width,
        height,
        sizeBytes: file.size,
        category: "upload",
        createdAt: Date.now(),
      });

      // Persist smaller files (<=150MB) asynchronously in IndexedDB without blocking the UI
      if (!isLarge && blobKey) {
        saveMediaBlob(blobKey, file)
          .then(() => refreshStorageStats())
          .catch(() => {
            // Gracefully stay in zero-copy session mode if browser storage quota is full
            mutateProject(
              (p) => ({
                ...p,
                customAssets: p.customAssets.map((a) =>
                  a.id === id ? { ...a, isSessionOnly: true, blobKey: undefined } : a
                ),
              }),
              false
            );
          });
      }
    }

    if (imported.length > 0) {
      const visualClips = imported
        .filter(
          (asset): asset is MediaAsset & { kind: "video" | "image" } =>
            asset.kind === "video" || asset.kind === "image"
        )
        .map((asset) => createClipFromAsset(asset));
      mutateProject((p) => ({
        ...p,
        customAssets: [...p.customAssets, ...imported],
        clips: [...p.clips, ...visualClips],
      }));
      const totalSize = imported.reduce((sum, a) => sum + (a.sizeBytes || 0), 0);
      notify(
        largeCount > 0
          ? `Loaded ${imported.length} file${imported.length > 1 ? "s" : ""} (${formatBytes(totalSize)}) in instant zero-copy mode`
          : `Imported ${imported.length} file${imported.length > 1 ? "s" : ""} (${formatBytes(totalSize)})`
      );
    } else if (skippedOversize > 0) {
      notify("File exceeds the 5 GB limit. Trim or compress under 5 GB.", "error");
    } else if (skippedUnsupported > 0) {
      notify("Unsupported format. Use MP4, MOV, MKV, WebM, AVI, JPG, PNG, or MP3/WAV.", "error");
    }
  };

  const handleImportConverted = async (result: ConvertResult, sourceName: string) => {
    const cleanName = `${sourceName.replace(/\.[^.]+$/, "")} (${result.extension.toUpperCase()})`;
    if (result.extension === "wav") {
      const peaks = await extractWaveformPeaks(result.blob, 64);
      await handleAddAudioAssetAndClip(
        result.blob,
        cleanName,
        "music",
        result.duration,
        peaks,
        "local",
        0
      );
      notify(`Added converted audio "${result.filename}" to music track`);
      return;
    }

    const id = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const isLarge = result.blob.size > INDEXEDDB_PERSIST_LIMIT_BYTES;
    const blobKey = isLarge ? undefined : `blob-${id}`;
    const url = URL.createObjectURL(result.blob);
    setBlobUrls((prev) => ({ ...prev, [id]: url }));

    const asset: MediaAsset & { kind: "video" } = {
      id,
      name: cleanName,
      kind: "video",
      source: "local",
      blobKey,
      isSessionOnly: isLarge,
      mimeType: result.mimeType,
      duration: result.duration,
      width: result.width,
      height: result.height,
      sizeBytes: result.blob.size,
      category: "upload",
      createdAt: Date.now(),
    };

    const newClip = createClipFromAsset(asset);
    mutateProject((p) => ({
      ...p,
      customAssets: [...p.customAssets, asset],
      clips: [...p.clips, newClip],
    }));
    setSelected({ type: "clip", id: newClip.id });

    if (!isLarge && blobKey) {
      saveMediaBlob(blobKey, result.blob)
        .then(() => refreshStorageStats())
        .catch(() => {});
    }
    notify(`Added "${result.filename}" to timeline`);
  };

  const handleAddClipFromAsset = (asset: MediaAsset) => {
    if (asset.kind === "audio") return;
    const newClip = createClipFromAsset({ ...asset, kind: asset.kind });
    mutateProject((p) => ({ ...p, clips: [...p.clips, newClip] }));
    setSelected({ type: "clip", id: newClip.id });
    notify(`Added "${asset.name}" to timeline`);
  };

  const cleanupAssetRuntime = (asset: MediaAsset) => {
    if (asset.blobKey) {
      deleteMediaBlob(asset.blobKey)
        .then(() => refreshStorageStats())
        .catch(() => {});
    }
    const objUrl = blobUrls[asset.id];
    if (objUrl && objUrl.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(objUrl);
      } catch {
        // ignore
      }
    }
    const cachedVid = mediaCacheRef.current.videos.get(asset.id);
    if (cachedVid) {
      try {
        cachedVid.pause();
        cachedVid.removeAttribute("src");
        cachedVid.load();
      } catch {
        // ignore
      }
      mediaCacheRef.current.videos.delete(asset.id);
    }
    videoGraphRef.current.delete(asset.id);
    mediaCacheRef.current.images.delete(asset.id);
    mediaCacheRef.current.lastFrames?.delete(asset.id);
  };

  const handleDeleteAsset = (assetId: string) => {
    const customAsset = project.customAssets.find((a) => a.id === assetId);
    const builtinAsset = !customAsset
      ? BUILTIN_ASSETS.find((a) => a.id === assetId)
      : undefined;
    const asset = customAsset || builtinAsset;
    if (!asset) return;

    const removedClipIds = new Set(
      project.clips.filter((c) => c.assetId === assetId).map((c) => c.id)
    );
    const removedAudioIds = new Set(
      project.audioClips.filter((c) => c.assetId === assetId).map((c) => c.id)
    );
    const removedStickerIds = new Set(
      (project.stickers || []).filter((s) => s.assetId === assetId).map((s) => s.id)
    );

    if (customAsset) {
      cleanupAssetRuntime(customAsset);
      setBlobUrls((prev) => {
        if (!(assetId in prev)) return prev;
        const next = { ...prev };
        delete next[assetId];
        return next;
      });
    } else {
      mediaCacheRef.current.images.delete(assetId);
      mediaCacheRef.current.videos.delete(assetId);
    }

    // Pause and dispose any audio elements tied to removed audio clips
    removedAudioIds.forEach((cid) => {
      const el = audioElsRef.current.get(cid);
      if (el) {
        try {
          el.pause();
          el.removeAttribute("src");
          el.load();
        } catch {
          // ignore
        }
        audioElsRef.current.delete(cid);
      }
      audioGraphRef.current.delete(cid);
    });

    mutateProject((p) => ({
      ...p,
      customAssets: customAsset
        ? p.customAssets.filter((a) => a.id !== assetId)
        : p.customAssets,
      hiddenAssetIds: builtinAsset
        ? Array.from(new Set([...(p.hiddenAssetIds || []), assetId]))
        : p.hiddenAssetIds,
      clips: p.clips
        .filter((c) => c.assetId !== assetId)
        .map((c) =>
          c.chromaKey.bgAssetId === assetId
            ? { ...c, chromaKey: { ...c.chromaKey, bgAssetId: null } }
            : c
        ),
      audioClips: p.audioClips.filter((c) => c.assetId !== assetId),
      stickers: (p.stickers || []).filter((s) => s.assetId !== assetId),
    }));

    if (
      (selected?.type === "clip" && removedClipIds.has(selected.id)) ||
      (selected?.type === "audio" && removedAudioIds.has(selected.id)) ||
      (selected?.type === "sticker" && removedStickerIds.has(selected.id))
    ) {
      setSelected(null);
    }

    const usedCount =
      removedClipIds.size + removedAudioIds.size + removedStickerIds.size;
    notify(
      usedCount > 0
        ? `Deleted "${asset.name}" and ${usedCount} linked timeline item${usedCount > 1 ? "s" : ""}`
        : `Deleted "${asset.name}" from Media Library`
    );
  };

  const handleRestoreBuiltinAssets = () => {
    mutateProject((p) => ({ ...p, hiddenAssetIds: [] }));
    notify("Restored built-in starter media");
  };

  const handleClearCustomAssets = () => {
    const customList = [...project.customAssets];
    if (customList.length === 0) return;
    const ids = new Set(customList.map((a) => a.id));

    customList.forEach(cleanupAssetRuntime);
    setBlobUrls((prev) => {
      const next = { ...prev };
      ids.forEach((id) => delete next[id]);
      return next;
    });

    project.audioClips.forEach((c) => {
      if (!ids.has(c.assetId)) return;
      const el = audioElsRef.current.get(c.id);
      if (el) {
        try {
          el.pause();
          el.removeAttribute("src");
          el.load();
        } catch {
          // ignore
        }
        audioElsRef.current.delete(c.id);
      }
      audioGraphRef.current.delete(c.id);
    });

    mutateProject((p) => ({
      ...p,
      customAssets: [],
      clips: p.clips
        .filter((c) => !ids.has(c.assetId))
        .map((c) =>
          c.chromaKey.bgAssetId && ids.has(c.chromaKey.bgAssetId)
            ? { ...c, chromaKey: { ...c.chromaKey, bgAssetId: null } }
            : c
        ),
      audioClips: p.audioClips.filter((c) => !ids.has(c.assetId)),
      stickers: (p.stickers || []).filter((s) => !s.assetId || !ids.has(s.assetId)),
    }));
    setSelected(null);
    notify(`Cleared ${customList.length} uploaded file${customList.length > 1 ? "s" : ""} from Media Library`);
  };

  const handleAddAudioAssetAndClip = async (
    blob: Blob,
    name: string,
    track: "music" | "voiceover",
    duration: number,
    waveform: number[],
    source: "local" | "generated" | "recorded",
    startTime = 0
  ) => {
    const id = `audio-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const isLarge = blob.size > INDEXEDDB_PERSIST_LIMIT_BYTES;
    const blobKey = isLarge ? undefined : `blob-${id}`;
    const url = URL.createObjectURL(blob);
    setBlobUrls((prev) => ({ ...prev, [id]: url }));
    if (!isLarge && blobKey) {
      saveMediaBlob(blobKey, blob)
        .then(() => refreshStorageStats())
        .catch(() => {});
    }

    const asset: MediaAsset = {
      id,
      name,
      kind: "audio",
      source,
      blobKey,
      mimeType: blob.type || "audio/wav",
      duration,
      sizeBytes: blob.size,
      waveform,
      category: track,
      createdAt: Date.now(),
    };

    const audioClip: AudioClip = {
      id: `aclip-${Math.random().toString(36).slice(2, 9)}`,
      assetId: id,
      name,
      track,
      startTime: Number(Math.max(0, startTime).toFixed(2)),
      sourceDuration: duration,
      trimStart: 0,
      trimEnd: duration,
      volume: track === "music" ? 0.38 : 0.95,
      fadeIn: track === "music" ? 0.5 : 0.05,
      fadeOut: track === "music" ? 1.0 : 0.1,
      muted: false,
      waveform,
    };

    mutateProject((p) => ({
      ...p,
      customAssets: [...p.customAssets, asset],
      audioClips: [...p.audioClips, audioClip],
    }));
    setSelected({ type: "audio", id: audioClip.id });
    await refreshStorageStats();
  };

  const handleAddText = (
    kind: "title" | "caption",
    preset: CaptionStylePreset,
    text = "New Caption"
  ) => {
    const ov = createTextOverlay(text, Number(currentTime.toFixed(2)), 3.0, kind, preset);
    mutateProject((p) => ({ ...p, texts: [...p.texts, ov] }));
    setSelected({ type: "text", id: ov.id });
  };

  const handleReplaceCaptions = (
    captions: Array<{ text: string; start: number; end: number }>,
    preset: CaptionStylePreset,
    options?: { wordHighlight?: boolean; highlightColor?: string }
  ) => {
    const useHighlight = options?.wordHighlight ?? true;
    const nextTexts: TextOverlay[] = captions.map((c) =>
      createTextOverlay(
        c.text,
        Math.max(0, Number(c.start.toFixed(2))),
        Math.max(0.6, Number((c.end - c.start).toFixed(2))),
        "caption",
        preset,
        {
          animation: useHighlight ? "karaoke" : "pop",
          wordHighlight: useHighlight,
          ...(options?.highlightColor ? { highlightColor: options.highlightColor } : {}),
        }
      )
    );
    mutateProject((p) => ({
      ...p,
      texts: [...p.texts.filter((t) => t.kind === "title"), ...nextTexts],
    }));
  };

  const handleAddSticker = (presetId: StickerPresetId) => {
    const stk = createStickerOverlay(presetId, currentTime);
    mutateProject((p) => ({ ...p, stickers: [...(p.stickers || []), stk] }));
    setSelected({ type: "sticker", id: stk.id });
  };

  const handleUploadCustomSticker = async (files: FileList | null) => {
    if (!files || !files[0]) return;
    const file = files[0];
    const id = `sticker-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const blobKey = `blob-${id}`;
    await saveMediaBlob(blobKey, file);
    const url = URL.createObjectURL(file);
    setBlobUrls((prev) => ({ ...prev, [id]: url }));
    const dims = await readImageDims(url);

    const asset: MediaAsset = {
      id,
      name: file.name.replace(/\.[^.]+$/, ""),
      kind: "image",
      source: "local",
      blobKey,
      mimeType: file.type || "image/gif",
      duration: 3.5,
      width: dims.w,
      height: dims.h,
      sizeBytes: file.size,
      category: "upload",
      createdAt: Date.now(),
    };

    const stk = createStickerOverlay("custom", currentTime, {
      label: asset.name,
      assetId: id,
      duration: 3.5,
      y: 35,
      scale: 1,
    });

    mutateProject((p) => ({
      ...p,
      customAssets: [...p.customAssets, asset],
      stickers: [...(p.stickers || []), stk],
    }));
    setSelected({ type: "sticker", id: stk.id });
    await refreshStorageStats();
    notify(`Added custom meme "${asset.name}"`);
  };

  const handleUpdateSticker = useCallback(
    (id: string, patch: Partial<StickerOverlay>) => {
      mutateProject(
        (p) => ({
          ...p,
          stickers: (p.stickers || []).map((s) =>
            s.id === id ? { ...s, ...patch } : s
          ),
        }),
        false
      );
    },
    [mutateProject]
  );

  const handleUpdateClip = useCallback(
    (clipId: string, patch: Partial<TimelineClip>) => {
      mutateProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
        }),
        false
      );
    },
    [mutateProject]
  );

  const handleUpdateText = useCallback(
    (id: string, patch: Partial<TextOverlay>) => {
      mutateProject(
        (p) => ({
          ...p,
          texts: p.texts.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        }),
        false
      );
    },
    [mutateProject]
  );

  const handleUpdateAudio = useCallback(
    (id: string, patch: Partial<AudioClip>) => {
      mutateProject(
        (p) => ({
          ...p,
          audioClips: p.audioClips.map((a) => (a.id === id ? { ...a, ...patch } : a)),
        }),
        false
      );
    },
    [mutateProject]
  );

  const handleSplitAtPlayhead = useCallback(() => {
    const current =
      projectsRef.current.find((p) => p.id === activeProjectId) || projectsRef.current[0];
    if (!current) return;
    const t = currentTimeRef.current;
    const { slots } = computeTimelineLayout(current.clips);
    const slot = slots.find((s) => t > s.start + 0.2 && t < s.end - 0.2);
    if (!slot) {
      notify("Place the playhead inside a clip (away from edges) to split", "error");
      return;
    }
    const splitPoint = Math.max(
      slot.clip.trimStart + 0.15,
      Math.min(
        slot.clip.trimEnd - 0.15,
        slot.clip.trimStart + (t - slot.start) * (slot.clip.speed || 1)
      )
    );
    const rounded = Number(splitPoint.toFixed(2));
    const first: TimelineClip = {
      ...slot.clip,
      trimEnd: rounded,
    };
    const second: TimelineClip = {
      ...slot.clip,
      id: `clip-${Math.random().toString(36).slice(2, 9)}`,
      trimStart: rounded,
      transitionIn: "none",
    };

    mutateProject((p) => {
      const idx = p.clips.findIndex((c) => c.id === slot.clip.id);
      if (idx === -1) return p;
      const next = [...p.clips];
      next.splice(idx, 1, first, second);
      return { ...p, clips: next };
    });
    setSelected({ type: "clip", id: second.id });

    // Keep preview locked on exact split frame with zero blank flash
    const vid = mediaCacheRef.current.videos.get(slot.clip.assetId);
    if (vid && Math.abs(vid.currentTime - rounded) > 0.15) {
      try {
        vid.currentTime = rounded;
      } catch {
        // ignore seek race
      }
    }
    setCacheVersion((v) => v + 1);
    notify("Clip split at playhead");
  }, [activeProjectId, mutateProject, notify]);

  const handleDeleteSelected = useCallback(() => {
    if (!selected) return;
    mutateProject((p) => {
      if (selected.type === "clip") {
        return { ...p, clips: p.clips.filter((c) => c.id !== selected.id) };
      }
      if (selected.type === "text") {
        return { ...p, texts: p.texts.filter((t) => t.id !== selected.id) };
      }
      if (selected.type === "sticker") {
        return {
          ...p,
          stickers: (p.stickers || []).filter((s) => s.id !== selected.id),
        };
      }
      return { ...p, audioClips: p.audioClips.filter((a) => a.id !== selected.id) };
    });
    setSelected(null);
  }, [selected, mutateProject]);

  const handleDuplicateSelected = useCallback(() => {
    if (!selected) return;
    mutateProject((p) => {
      if (selected.type === "clip") {
        const idx = p.clips.findIndex((c) => c.id === selected.id);
        if (idx === -1) return p;
        const copy = {
          ...p.clips[idx],
          id: `clip-${Math.random().toString(36).slice(2, 9)}`,
        };
        const next = [...p.clips];
        next.splice(idx + 1, 0, copy);
        return { ...p, clips: next };
      }
      if (selected.type === "text") {
        const t = p.texts.find((x) => x.id === selected.id);
        if (!t) return p;
        return {
          ...p,
          texts: [
            ...p.texts,
            {
              ...t,
              id: `txt-${Math.random().toString(36).slice(2, 9)}`,
              startTime: Number((t.startTime + t.duration + 0.2).toFixed(2)),
            },
          ],
        };
      }
      if (selected.type === "sticker") {
        const s = (p.stickers || []).find((x) => x.id === selected.id);
        if (!s) return p;
        return {
          ...p,
          stickers: [
            ...(p.stickers || []),
            {
              ...s,
              id: `stk-${Math.random().toString(36).slice(2, 9)}`,
              startTime: Number((s.startTime + s.duration + 0.2).toFixed(2)),
            },
          ],
        };
      }
      const a = p.audioClips.find((x) => x.id === selected.id);
      if (!a) return p;
      return {
        ...p,
        audioClips: [
          ...p.audioClips,
          {
            ...a,
            id: `aclip-${Math.random().toString(36).slice(2, 9)}`,
            startTime: Number((a.startTime + 2).toFixed(2)),
          },
        ],
      };
    });
    notify("Duplicated item");
  }, [selected, mutateProject, notify]);

  const handleCopySelected = useCallback(() => {
    if (!selected) {
      notify("Select a GIF, caption, voiceover, music, or clip to copy", "error");
      return;
    }
    const current =
      projectsRef.current.find((p) => p.id === activeProjectId) || projectsRef.current[0];
    if (!current) return;

    if (selected.type === "sticker") {
      const s = (current.stickers || []).find((x) => x.id === selected.id);
      if (!s) return;
      setTimelineClipboard({ type: "sticker", label: `GIF "${s.label}"`, data: { ...s } });
      notify(`Copied GIF "${s.label}" — click anywhere & press Paste (Ctrl+V)`);
      return;
    }
    if (selected.type === "text") {
      const t = current.texts.find((x) => x.id === selected.id);
      if (!t) return;
      setTimelineClipboard({
        type: "text",
        label: "Caption",
        data: { ...t, words: t.words ? t.words.map((w) => ({ ...w })) : undefined },
      });
      notify("Copied caption — click anywhere & press Paste (Ctrl+V)");
      return;
    }
    if (selected.type === "audio") {
      const a = current.audioClips.find((x) => x.id === selected.id);
      if (!a) return;
      const trackLabel = a.track === "music" ? "Music" : "Voice";
      setTimelineClipboard({
        type: "audio",
        label: `${trackLabel} "${a.name}"`,
        data: {
          ...a,
          waveform: a.waveform ? [...a.waveform] : undefined,
          voiceFx: a.voiceFx ? { ...a.voiceFx } : undefined,
        },
      });
      notify(`Copied ${trackLabel} "${a.name}" — click anywhere & press Paste (Ctrl+V)`);
      return;
    }
    const c = current.clips.find((x) => x.id === selected.id);
    if (!c) return;
    setTimelineClipboard({
      type: "clip",
      label: `Clip "${c.name}"`,
      data: {
        ...c,
        filters: { ...c.filters },
        chromaKey: { ...c.chromaKey },
        voiceFx: c.voiceFx ? { ...c.voiceFx } : undefined,
      },
    });
    notify(`Copied clip "${c.name}" — press Paste (Ctrl+V)`);
  }, [selected, activeProjectId, notify]);

  const handlePasteAtTime = useCallback(
    (atTime?: number) => {
      if (!timelineClipboard) {
        notify("Nothing copied yet — select a GIF, music, voice, or clip and press Copy", "error");
        return;
      }
      const targetTime = Math.max(
        0,
        Number((atTime !== undefined ? atTime : currentTimeRef.current).toFixed(2))
      );

      if (timelineClipboard.type === "sticker") {
        const newId = `stk-${Math.random().toString(36).slice(2, 9)}`;
        const copy: StickerOverlay = {
          ...timelineClipboard.data,
          id: newId,
          startTime: targetTime,
        };
        mutateProject((p) => ({ ...p, stickers: [...(p.stickers || []), copy] }));
        setSelected({ type: "sticker", id: newId });
        notify(`Pasted ${timelineClipboard.label} at ${formatTimecode(targetTime)}`);
        return;
      }

      if (timelineClipboard.type === "text") {
        const newId = `txt-${Math.random().toString(36).slice(2, 9)}`;
        const copy: TextOverlay = {
          ...timelineClipboard.data,
          id: newId,
          startTime: targetTime,
          words: timelineClipboard.data.words
            ? timelineClipboard.data.words.map((w) => ({ ...w }))
            : undefined,
        };
        mutateProject((p) => ({ ...p, texts: [...p.texts, copy] }));
        setSelected({ type: "text", id: newId });
        notify(`Pasted caption at ${formatTimecode(targetTime)}`);
        return;
      }

      if (timelineClipboard.type === "audio") {
        const newId = `aclip-${Math.random().toString(36).slice(2, 9)}`;
        const copy: AudioClip = {
          ...timelineClipboard.data,
          id: newId,
          startTime: targetTime,
          waveform: timelineClipboard.data.waveform
            ? [...timelineClipboard.data.waveform]
            : undefined,
          voiceFx: timelineClipboard.data.voiceFx
            ? { ...timelineClipboard.data.voiceFx }
            : undefined,
        };
        mutateProject((p) => ({ ...p, audioClips: [...p.audioClips, copy] }));
        setSelected({ type: "audio", id: newId });
        notify(`Pasted ${timelineClipboard.label} at ${formatTimecode(targetTime)}`);
        return;
      }

      const newId = `clip-${Math.random().toString(36).slice(2, 9)}`;
      const copy: TimelineClip = {
        ...timelineClipboard.data,
        id: newId,
        filters: { ...timelineClipboard.data.filters },
        chromaKey: { ...timelineClipboard.data.chromaKey },
        voiceFx: timelineClipboard.data.voiceFx
          ? { ...timelineClipboard.data.voiceFx }
          : undefined,
      };
      mutateProject((p) => {
        const selIdx =
          selected?.type === "clip" ? p.clips.findIndex((c) => c.id === selected.id) : -1;
        const insertIdx = selIdx >= 0 ? selIdx + 1 : p.clips.length;
        const next = [...p.clips];
        next.splice(insertIdx, 0, copy);
        return { ...p, clips: next };
      });
      setSelected({ type: "clip", id: newId });
      notify(`Pasted ${timelineClipboard.label}`);
    },
    [timelineClipboard, selected, mutateProject, notify]
  );

  const handleMoveClip = (clipId: string, dir: -1 | 1) => {
    mutateProject((p) => {
      const idx = p.clips.findIndex((c) => c.id === clipId);
      const target = idx + dir;
      if (idx === -1 || target < 0 || target >= p.clips.length) return p;
      const next = [...p.clips];
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...p, clips: next };
    });
  };

  const handleReorderClip = (clipId: string, insertIndex: number) => {
    const fromIdx = project.clips.findIndex((c) => c.id === clipId);
    if (fromIdx === -1) return;
    const adjusted = fromIdx < insertIndex ? insertIndex - 1 : insertIndex;
    const clamped = Math.max(0, Math.min(project.clips.length - 1, adjusted));
    if (clamped === fromIdx) return;

    mutateProject((p) => {
      const idx = p.clips.findIndex((c) => c.id === clipId);
      if (idx === -1) return p;
      const next = [...p.clips];
      const [moved] = next.splice(idx, 1);
      const adj = idx < insertIndex ? insertIndex - 1 : insertIndex;
      const target = Math.max(0, Math.min(next.length, adj));
      next.splice(target, 0, moved);
      return { ...p, clips: next };
    });
    setSelected({ type: "clip", id: clipId });
    const posLabel =
      clamped === 0
        ? "front"
        : clamped >= project.clips.length - 1
        ? "back"
        : "middle";
    notify(`Moved clip to ${posLabel} of timeline`);
  };

  const handleInsertAssetAtIndex = (assetId: string, insertIndex: number) => {
    const asset = assetMap.get(assetId);
    if (!asset || asset.kind === "audio") return;
    const newClip = createClipFromAsset({ ...asset, kind: asset.kind });
    mutateProject((p) => {
      const next = [...p.clips];
      const clamped = Math.max(0, Math.min(next.length, insertIndex));
      next.splice(clamped, 0, newClip);
      return { ...p, clips: next };
    });
    setSelected({ type: "clip", id: newClip.id });
    const posLabel =
      insertIndex === 0
        ? "front"
        : insertIndex >= project.clips.length
        ? "back"
        : "middle";
    notify(`Inserted "${asset.name}" at ${posLabel}`);
  };

  const handleApplyTransitionAll = (transition: TransitionType) => {
    mutateProject((p) => ({
      ...p,
      clips: p.clips.map((c) => ({ ...c, transitionIn: transition })),
    }));
  };

  const handleApplyFiltersAll = (filters: FilterSettings) => {
    mutateProject((p) => ({
      ...p,
      clips: p.clips.map((c) => ({ ...c, filters: { ...filters } })),
    }));
  };

  const handleApplySmartCut = (result: SmartCutResult) => {
    mutateProject((p) => {
      const byId = new Map(p.clips.map((c) => [c.id, c]));
      const nextClips: TimelineClip[] = [];
      result.orderedClips.forEach((plan) => {
        const orig = byId.get(plan.id);
        if (!orig) return;
        const start = Math.max(0, Math.min(orig.sourceDuration - 0.8, plan.trimStart));
        const end = Math.max(start + 0.8, Math.min(orig.sourceDuration, plan.trimEnd));
        nextClips.push({
          ...orig,
          trimStart: Number(start.toFixed(2)),
          trimEnd: Number(end.toFixed(2)),
          transitionIn: plan.transitionIn,
        });
      });
      const hook = createTextOverlay(result.hookTitle, 0.2, 2.8, "title", "bold-creator", {
        y: 46,
        fontSize: 70,
        animation: "pop",
      });
      const caps = result.suggestedCaptions.map((sc) =>
        createTextOverlay(
          sc.text,
          Math.max(0, sc.start),
          Math.max(0.8, sc.end - sc.start),
          "caption",
          "bold-creator"
        )
      );
      return {
        ...p,
        clips: nextClips.length > 0 ? nextClips : p.clips,
        texts: [hook, ...caps],
      };
    });
    setCurrentTime(0);
  };

  // Templates & Projects management
  const handleApplyTemplate = (tpl: EditorTemplate) => {
    const newId = `proj-${Date.now()}`;
    const now = Date.now();
    const fresh: EditorProject = {
      id: newId,
      name: tpl.name,
      description: tpl.description,
      aspectRatio: tpl.aspectRatio,
      fps: 30,
      backgroundColor: "#0D0E12",
      clips: tpl.clips.map((c) => ({
        ...c,
        id: `clip-${Math.random().toString(36).slice(2, 9)}`,
      })),
      audioClips: tpl.audioClips.map((a) => ({
        ...a,
        id: `aclip-${Math.random().toString(36).slice(2, 9)}`,
      })),
      texts: tpl.texts.map((t) => ({
        ...t,
        id: `txt-${Math.random().toString(36).slice(2, 9)}`,
      })),
      stickers: (tpl.stickers || []).map((s) => ({
        ...s,
        id: `stk-${Math.random().toString(36).slice(2, 9)}`,
      })),
      customAssets: [],
      createdAt: now,
      updatedAt: now,
    };
    setProjects((list) => [fresh, ...list]);
    setActiveProjectId(newId);
    setSelected(fresh.clips[0] ? { type: "clip", id: fresh.clips[0].id } : null);
    setCurrentTime(0);
    setIsPlaying(false);
    setActiveView("edit");
    notify(`Applied template "${tpl.name}"`);
  };

  const handleSaveCurrentAsTemplate = (
    name: string,
    category: EditorTemplate["category"]
  ) => {
    const firstClipAsset = assetMap.get(project.clips[0]?.assetId || "");
    const tpl: EditorTemplate = {
      id: `ctpl-${Date.now()}`,
      name,
      category,
      description: `Custom ${project.aspectRatio} timeline with ${project.clips.length} clips and ${project.texts.length} captions.`,
      aspectRatio: project.aspectRatio,
      durationLabel: `${totalDuration.toFixed(1)}s`,
      previewImage: firstClipAsset?.kind === "image" ? firstClipAsset.url : undefined,
      isCustom: true,
      clips: project.clips,
      audioClips: [],
      texts: project.texts,
      stickers: project.stickers || [],
    };
    setCustomTemplates((prev) => [tpl, ...prev]);
    notify(`Saved "${name}" to local templates`);
  };

  const handleCreateProject = () => {
    const p = createDefaultProject();
    p.id = `proj-${Date.now()}`;
    p.name = `Untitled Cut ${projects.length + 1}`;
    setProjects((list) => [p, ...list]);
    setActiveProjectId(p.id);
    setCurrentTime(0);
    setIsPlaying(false);
    setActiveView("edit");
    notify(`Created "${p.name}"`);
  };

  const handleDuplicateProject = (id: string) => {
    const orig = projects.find((p) => p.id === id);
    if (!orig) return;
    const copy: EditorProject = {
      ...orig,
      id: `proj-${Date.now()}`,
      name: `${orig.name} (Copy)`,
      updatedAt: Date.now(),
      createdAt: Date.now(),
    };
    setProjects((list) => [copy, ...list]);
    notify("Project duplicated");
  };

  const handleDeleteProject = (id: string) => {
    if (projects.length <= 1) return;
    const remaining = projects.filter((p) => p.id !== id);
    setProjects(remaining);
    if (activeProjectId === id) {
      setActiveProjectId(remaining[0].id);
      setCurrentTime(0);
    }
    notify("Project deleted");
  };

  const handleImportProjectJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as EditorProject;
      if (!parsed || !Array.isArray(parsed.clips)) {
        throw new Error("Invalid project file format");
      }
      const imported: EditorProject = {
        ...parsed,
        id: `proj-${Date.now()}`,
        updatedAt: Date.now(),
      };
      setProjects((list) => [imported, ...list]);
      setActiveProjectId(imported.id);
      setActiveView("edit");
      notify(`Imported "${imported.name}"`);
    } catch {
      notify("Could not import project JSON file", "error");
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeView !== "edit" || exportModal) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.code === "Space") {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        handleDeleteSelected();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        handleCopySelected();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v") {
        e.preventDefault();
        handlePasteAtTime();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleSeek(currentTimeRef.current - 0.25);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleSeek(currentTimeRef.current + 0.25);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeView,
    exportModal,
    handleTogglePlay,
    handleSplitAtPlayhead,
    handleDeleteSelected,
    handleCopySelected,
    handlePasteAtTime,
    handleUndo,
    handleRedo,
    handleSeek,
  ]);

  const selectedClip =
    selected?.type === "clip"
      ? project.clips.find((c) => c.id === selected.id) || null
      : null;
  const selectedText =
    selected?.type === "text"
      ? project.texts.find((t) => t.id === selected.id) || null
      : null;
  const selectedAudio =
    selected?.type === "audio"
      ? project.audioClips.find((a) => a.id === selected.id) || null
      : null;
  const selectedSticker =
    selected?.type === "sticker"
      ? (project.stickers || []).find((s) => s.id === selected.id) || null
      : null;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0D0E12] text-[#F1F5F9] overflow-hidden">
      <TopBar
        projectName={project.name}
        onRenameProject={(name) => mutateProject((p) => ({ ...p, name }))}
        activeView={activeView}
        onChangeView={(v) => {
          setIsPlaying(false);
          setActiveView(v);
        }}
        lastSavedAt={project.lastSavedAt}
        onOpenConverter={() => {
          setIsPlaying(false);
          setConverterModal({ open: true, assetId: null });
        }}
        onOpenExport={() => {
          setIsPlaying(false);
          setExportModal("export");
        }}
        onOpenShare={() => {
          setIsPlaying(false);
          setExportModal("share");
        }}
        totalDuration={totalDuration}
      />

      {activeView === "edit" && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="flex-1 flex min-h-0 overflow-hidden">
            <AssetSidebar
              activeTab={sidebarTab}
              onChangeTab={setSidebarTab}
              project={project}
              allAssets={allAssets}
              selectedClip={selectedClip}
              playhead={currentTime}
              onUploadMedia={handleUploadMedia}
              onAddClipFromAsset={handleAddClipFromAsset}
              onDeleteAsset={handleDeleteAsset}
              onClearCustomAssets={handleClearCustomAssets}
              hiddenBuiltinCount={project.hiddenAssetIds?.length || 0}
              onRestoreBuiltinAssets={handleRestoreBuiltinAssets}
              onAddAudioAssetAndClip={handleAddAudioAssetAndClip}
              onAddText={handleAddText}
              onReplaceCaptions={handleReplaceCaptions}
              onAddSticker={handleAddSticker}
              onUploadCustomSticker={handleUploadCustomSticker}
              onUpdateClip={handleUpdateClip}
              onApplyTransitionAll={handleApplyTransitionAll}
              onApplyFiltersAll={handleApplyFiltersAll}
              onApplySmartCut={handleApplySmartCut}
              onOpenConverter={(assetId) => {
                setIsPlaying(false);
                setConverterModal({ open: true, assetId: assetId || null });
              }}
              onNotify={notify}
            />

            <PreviewCanvas
              project={project}
              currentTime={currentTime}
              currentTimeRef={currentTimeRef}
              totalDuration={totalDuration}
              isPlaying={isPlaying}
              loop={loop}
              masterMuted={masterMuted}
              mediaCache={mediaCacheRef.current}
              cacheVersion={cacheVersion}
              selected={selected}
              onSelect={setSelected}
              onBeforeOverlayTransform={pushUndoSnapshot}
              onUpdateSticker={handleUpdateSticker}
              onUpdateText={handleUpdateText}
              onDeleteSelected={handleDeleteSelected}
              onTogglePlay={handleTogglePlay}
              onSeek={handleSeek}
              onToggleLoop={() => setLoop((l) => !l)}
              onToggleMute={() => setMasterMuted((m) => !m)}
              onChangeAspectRatio={(aspectRatio) =>
                mutateProject((p) => ({ ...p, aspectRatio }))
              }
            />

            <InspectorPanel
              project={project}
              assets={assetMap}
              selectedClip={selectedClip}
              selectedText={selectedText}
              selectedAudio={selectedAudio}
              selectedSticker={selectedSticker}
              onUpdateClip={handleUpdateClip}
              onUpdateText={handleUpdateText}
              onUpdateAudio={handleUpdateAudio}
              onUpdateSticker={handleUpdateSticker}
              onDeleteSelected={handleDeleteSelected}
              onUpdateProject={(patch) => mutateProject((p) => ({ ...p, ...patch }))}
              onNotify={notify}
            />
          </div>

          <Timeline
            project={project}
            assets={assetMap}
            currentTime={currentTime}
            totalDuration={totalDuration}
            selected={selected}
            canUndo={past.length > 0}
            canRedo={future.length > 0}
            onSelect={setSelected}
            onSeek={handleSeek}
            onSplitAtPlayhead={handleSplitAtPlayhead}
            onCopySelected={handleCopySelected}
            onPasteAtTime={handlePasteAtTime}
            canPaste={Boolean(timelineClipboard)}
            pasteLabel={timelineClipboard?.label || null}
            onDuplicateSelected={handleDuplicateSelected}
            onDeleteSelected={handleDeleteSelected}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onMoveClip={handleMoveClip}
            onReorderClip={handleReorderClip}
            onInsertAssetAtIndex={handleInsertAssetAtIndex}
            onDropLocalFiles={(files) => void handleUploadMedia(files)}
            onUpdateClip={handleUpdateClip}
            onBeforeTrim={pushUndoSnapshot}
            onPreviewTrimFrame={handlePreviewTrimFrame}
            onUpdateText={handleUpdateText}
            onUpdateAudio={handleUpdateAudio}
            onUpdateSticker={handleUpdateSticker}
          />
        </div>
      )}

      {activeView === "templates" && (
        <TemplatesView
          builtInTemplates={BUILTIN_TEMPLATES}
          customTemplates={customTemplates}
          onApplyTemplate={handleApplyTemplate}
          onSaveCurrentAsTemplate={handleSaveCurrentAsTemplate}
          onDeleteCustomTemplate={(id) =>
            setCustomTemplates((prev) => prev.filter((t) => t.id !== id))
          }
        />
      )}

      {activeView === "projects" && (
        <ProjectsView
          projects={projects}
          activeProjectId={activeProjectId}
          storageUsage={storageUsage}
          onOpenProject={(id) => {
            setActiveProjectId(id);
            setCurrentTime(0);
            setSelected(null);
            setActiveView("edit");
          }}
          onCreateProject={handleCreateProject}
          onDuplicateProject={handleDuplicateProject}
          onDeleteProject={handleDeleteProject}
          onImportProjectJson={handleImportProjectJson}
        />
      )}

      {exportModal && (
        <ExportModal
          initialTab={exportModal}
          project={project}
          assets={assetMap}
          mediaCache={mediaCacheRef.current}
          onClose={() => setExportModal(null)}
          onNotify={notify}
        />
      )}

      {converterModal.open && (
        <VideoConverterModal
          assets={allAssets}
          initialAssetId={converterModal.assetId}
          onClose={() => setConverterModal({ open: false, assetId: null })}
          onImportConverted={handleImportConverted}
          onNotify={notify}
        />
      )}

      {/* Clean transient toast notification */}
      {toast && (
        <div
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-lg text-[12px] font-semibold shadow-xl border ${
            toast.tone === "error"
              ? "bg-[#450A0A] border-[#DC2626]/60 text-[#FECACA]"
              : "bg-[#151A24] border-[#14B8A6]/50 text-[#F1F5F9]"
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
