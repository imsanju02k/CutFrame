import {
  AspectRatio,
  ChromaKeySettings,
  EditorProject,
  FilterSettings,
  TextOverlay,
  TimelineClip,
} from "../types/editor";
import { drawStickerOverlay } from "./stickerRenderer";

export interface MediaElementCache {
  images: Map<string, HTMLImageElement>;
  videos: Map<string, HTMLVideoElement>;
  lastFrames?: Map<string, HTMLCanvasElement>;
  lastSnapshotMs?: Map<string, number>;
  chromaScratch?: HTMLCanvasElement;
  frameScratch?: HTMLCanvasElement;
}

export interface ClipTimelineSlot {
  clip: TimelineClip;
  start: number;
  end: number;
  duration: number;
}

export function getClipDuration(clip: TimelineClip): number {
  const raw = Math.max(0.2, clip.trimEnd - clip.trimStart);
  const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
  return raw / speed;
}

export function computeTimelineLayout(clips: TimelineClip[]): {
  slots: ClipTimelineSlot[];
  totalDuration: number;
} {
  const slots: ClipTimelineSlot[] = [];
  let cursor = 0;
  for (const clip of clips) {
    const duration = getClipDuration(clip);
    slots.push({ clip, start: cursor, end: cursor + duration, duration });
    cursor += duration;
  }
  return { slots, totalDuration: cursor };
}

export function getProjectDuration(project: EditorProject): number {
  const { totalDuration: videoDur } = computeTimelineLayout(project.clips);
  const audioMax = project.audioClips.reduce(
    (max, a) => Math.max(max, a.startTime + Math.max(0.2, a.trimEnd - a.trimStart)),
    0
  );
  const textMax = project.texts.reduce((max, t) => Math.max(max, t.startTime + t.duration), 0);
  const stickerMax = (project.stickers || []).reduce(
    (max, s) => Math.max(max, s.startTime + s.duration),
    0
  );
  return Math.max(videoDur, audioMax, textMax, stickerMax, 1);
}

export function getDimensionsForAspect(
  ratio: AspectRatio,
  longSide: number
): { width: number; height: number } {
  switch (ratio) {
    case "9:16":
      return { width: Math.round((longSide * 9) / 16 / 2) * 2, height: longSide };
    case "1:1": {
      const s = Math.round((longSide * 0.5625) / 2) * 2;
      return { width: s, height: s };
    }
    case "4:5": {
      const h = Math.round((longSide * 0.7) / 2) * 2;
      return { width: Math.round((h * 4) / 5 / 2) * 2, height: h };
    }
    case "16:9":
    default:
      return { width: longSide, height: Math.round((longSide * 9) / 16 / 2) * 2 };
  }
}

export function getExportDimensions(
  ratio: AspectRatio,
  resolution: "720p" | "1080p" | "2k" | "4k"
): { width: number; height: number } {
  const baseLong =
    resolution === "4k"
      ? 3840
      : resolution === "2k"
      ? 2560
      : resolution === "1080p"
      ? 1920
      : 1280;

  if (ratio === "9:16") {
    const w =
      resolution === "4k"
        ? 2160
        : resolution === "2k"
        ? 1440
        : resolution === "1080p"
        ? 1080
        : 720;
    return { width: w, height: Math.round((w * 16) / 9 / 2) * 2 };
  }
  if (ratio === "1:1") {
    const s =
      resolution === "4k"
        ? 2160
        : resolution === "2k"
        ? 1440
        : resolution === "1080p"
        ? 1080
        : 720;
    return { width: s, height: s };
  }
  if (ratio === "4:5") {
    const w =
      resolution === "4k"
        ? 2160
        : resolution === "2k"
        ? 1440
        : resolution === "1080p"
        ? 1080
        : 720;
    return { width: w, height: Math.round((w * 5) / 4 / 2) * 2 };
  }
  return { width: baseLong, height: Math.round((baseLong * 9) / 16 / 2) * 2 };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [0, 177, 64];
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 177;
  const b = parseInt(clean.slice(4, 6), 16) || 64;
  return [r, g, b];
}

function buildFilterString(f: FilterSettings): string {
  const parts: string[] = [];
  if (f.brightness !== 100) parts.push(`brightness(${f.brightness}%)`);
  if (f.contrast !== 100) parts.push(`contrast(${f.contrast}%)`);
  if (f.saturation !== 100) parts.push(`saturate(${f.saturation}%)`);
  if (f.grayscale > 0) parts.push(`grayscale(${f.grayscale}%)`);
  if (f.blur > 0) parts.push(`blur(${f.blur}px)`);
  if (f.warmth > 0) parts.push(`sepia(${Math.min(100, f.warmth * 1.4)}%)`);
  if (f.warmth < 0) parts.push(`hue-rotate(${Math.round(f.warmth * 0.65)}deg)`);
  return parts.length ? parts.join(" ") : "none";
}

function getSourceDims(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement
): { w: number; h: number } {
  if (source instanceof HTMLCanvasElement) {
    return { w: source.width || 1280, h: source.height || 720 };
  }
  if (source instanceof HTMLVideoElement) {
    return { w: source.videoWidth || 1280, h: source.videoHeight || 720 };
  }
  return { w: source.naturalWidth || 1280, h: source.naturalHeight || 720 };
}

function drawFitted(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  targetW: number,
  targetH: number,
  fit: "cover" | "contain",
  motionScale = 1,
  motionOffsetX = 0
) {
  const sw =
    source instanceof HTMLCanvasElement
      ? source.width
      : source instanceof HTMLVideoElement
      ? source.videoWidth || 1280
      : source.naturalWidth || 1280;
  const sh =
    source instanceof HTMLCanvasElement
      ? source.height
      : source instanceof HTMLVideoElement
      ? source.videoHeight || 720
      : source.naturalHeight || 720;

  if (!sw || !sh) return;

  const srcAspect = sw / sh;
  const dstAspect = targetW / targetH;

  let drawW = targetW;
  let drawH = targetH;

  if (fit === "cover") {
    if (srcAspect > dstAspect) {
      drawH = targetH;
      drawW = targetH * srcAspect;
    } else {
      drawW = targetW;
      drawH = targetW / srcAspect;
    }
  } else {
    if (srcAspect > dstAspect) {
      drawW = targetW;
      drawH = targetW / srcAspect;
    } else {
      drawH = targetH;
      drawW = targetH * srcAspect;
    }
  }

  drawW *= motionScale;
  drawH *= motionScale;

  const dx = (targetW - drawW) / 2 + motionOffsetX * targetW;
  const dy = (targetH - drawH) / 2;

  ctx.drawImage(source, dx, dy, drawW, drawH);
}

function applyChromaKey(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  chroma: ChromaKeySettings,
  cache: MediaElementCache,
  maxWidth: number
): HTMLCanvasElement {
  const { w: rawW, h: rawH } = getSourceDims(source);
  const scale = rawW > maxWidth ? maxWidth / rawW : 1;
  const w = Math.max(64, Math.round(rawW * scale));
  const h = Math.max(64, Math.round(rawH * scale));

  if (!cache.chromaScratch) {
    cache.chromaScratch = document.createElement("canvas");
  }
  const scratch = cache.chromaScratch;
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w;
    scratch.height = h;
  }

  const sctx = scratch.getContext("2d", { willReadFrequently: true });
  if (!sctx) return scratch;

  sctx.clearRect(0, 0, w, h);
  sctx.drawImage(source, 0, 0, w, h);

  const imgData = sctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  const [kr, kg, kb] = hexToRgb(chroma.keyColor);
  const similarity = Math.max(0.02, chroma.similarity);
  const smoothness = Math.max(0.01, chroma.smoothness);
  const spill = Math.max(0, Math.min(1, chroma.spillSuppression));

  // Normalize key color in RGB distance (0..1)
  const maxDist = Math.sqrt(3 * 255 * 255);
  const simThreshold = similarity * maxDist;
  const smoothRange = smoothness * maxDist;

  // Detect if keying primarily green or blue for smart spill suppression
  const isGreenScreen = kg > kr * 1.15 && kg > kb * 1.15;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    const dr = r - kr;
    const dg = g - kg;
    const db = b - kb;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);

    // Extra green-dominance assist so unevenly lit green backdrops key cleanly
    const greenExcess = isGreenScreen ? Math.max(0, g - Math.max(r, b)) : 0;

    if (dist < simThreshold || (isGreenScreen && greenExcess > 68 * (1 - similarity * 0.7))) {
      data[i + 3] = 0;
    } else if (dist < simThreshold + smoothRange) {
      const alpha = (dist - simThreshold) / smoothRange;
      data[i + 3] = Math.round(alpha * 255);
      if (spill > 0 && isGreenScreen && g > Math.max(r, b)) {
        const avgRB = (r + b) * 0.5;
        data[i + 1] = Math.round(g - (g - avgRB) * spill);
      }
    } else if (spill > 0 && isGreenScreen && g > Math.max(r, b)) {
      const excess = g - Math.max(r, b);
      data[i + 1] = Math.round(g - excess * spill * 0.65);
    }
  }

  sctx.putImageData(imgData, 0, 0);
  return scratch;
}

function snapshotVideoFrame(
  assetId: string,
  vid: HTMLVideoElement,
  cache: MediaElementCache,
  force = false
): void {
  if (!vid.videoWidth || !vid.videoHeight) return;
  const now = performance.now();
  if (!cache.lastSnapshotMs) cache.lastSnapshotMs = new Map();
  const prev = cache.lastSnapshotMs.get(assetId) || 0;
  if (!force && now - prev < 450) return;
  cache.lastSnapshotMs.set(assetId, now);
  try {
    if (!cache.lastFrames) cache.lastFrames = new Map();
    let c = cache.lastFrames.get(assetId);
    const scale = vid.videoWidth > 1280 ? 1280 / vid.videoWidth : 1;
    const tw = Math.max(16, Math.round(vid.videoWidth * scale));
    const th = Math.max(16, Math.round(vid.videoHeight * scale));
    if (!c) {
      c = document.createElement("canvas");
      cache.lastFrames.set(assetId, c);
    }
    if (c.width !== tw || c.height !== th) {
      c.width = tw;
      c.height = th;
    }
    const sctx = c.getContext("2d");
    if (sctx) sctx.drawImage(vid, 0, 0, tw, th);
  } catch {
    // ignore canvas snapshot issues
  }
}

function getSourceElement(
  assetId: string,
  cache: MediaElementCache,
  skipSnapshot = false
): HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | null {
  const vid = cache.videos.get(assetId);
  if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
    if (!skipSnapshot) snapshotVideoFrame(assetId, vid, cache);
    return vid;
  }
  const fallbackFrame = cache.lastFrames?.get(assetId);
  if (fallbackFrame && fallbackFrame.width > 0) return fallbackFrame;
  const img = cache.images.get(assetId);
  if (img && img.complete && img.naturalWidth > 0) return img;
  return null;
}

function drawClipToContext(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  clipProgress: number, // 0..1
  w: number,
  h: number,
  cache: MediaElementCache,
  isExport: boolean,
  skipSnapshot = false
) {
  const src = getSourceElement(clip.assetId, cache, skipSnapshot);
  if (!src) {
    ctx.fillStyle = "#14161D";
    ctx.fillRect(0, 0, w, h);
    return;
  }

  // Compute subtle Ken Burns motion
  let motionScale = 1;
  let motionOffsetX = 0;
  if (clip.motion === "ken-burns-in") {
    motionScale = 1 + clipProgress * 0.08;
  } else if (clip.motion === "ken-burns-out") {
    motionScale = 1.09 - clipProgress * 0.08;
  } else if (clip.motion === "pan-right") {
    motionScale = 1.08;
    motionOffsetX = -0.025 + clipProgress * 0.05;
  }

  ctx.save();

  // If chroma key enabled, render background first, then keyed subject
  if (clip.chromaKey?.enabled) {
    if (clip.chromaKey.bgMode === "asset" && clip.chromaKey.bgAssetId) {
      const bgEl = getSourceElement(clip.chromaKey.bgAssetId, cache, skipSnapshot);
      if (bgEl) {
        drawFitted(ctx, bgEl, w, h, "cover", 1 + clipProgress * 0.03, 0);
      } else {
        ctx.fillStyle = clip.chromaKey.bgColor || "#0d0e12";
        ctx.fillRect(0, 0, w, h);
      }
    } else {
      ctx.fillStyle = clip.chromaKey.bgColor || "#0d0e12";
      ctx.fillRect(0, 0, w, h);
    }

    const filterStr = buildFilterString(clip.filters);
    if (filterStr !== "none") ctx.filter = filterStr;
    const keyed = applyChromaKey(src, clip.chromaKey, cache, isExport ? 1600 : 960);
    drawFitted(ctx, keyed, w, h, clip.fit, motionScale, motionOffsetX);
    if (filterStr !== "none") ctx.filter = "none";
  } else {
    const filterStr = buildFilterString(clip.filters);
    if (filterStr !== "none") ctx.filter = filterStr;
    drawFitted(ctx, src, w, h, clip.fit, motionScale, motionOffsetX);
    if (filterStr !== "none") ctx.filter = "none";
  }

  // Subtle vignette overlay
  if (clip.filters.vignette > 0) {
    const grad = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.min(w, h) * 0.25,
      w / 2,
      h / 2,
      Math.max(w, h) * 0.72
    );
    const strength = Math.min(0.88, (clip.filters.vignette / 100) * 0.88);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${strength.toFixed(2)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  ctx.restore();
}

function drawTextOverlay(
  ctx: CanvasRenderingContext2D,
  overlay: TextOverlay,
  localTime: number, // seconds since overlay start
  canvasW: number,
  canvasH: number
) {
  const dur = Math.max(0.2, overlay.duration);
  const progress = Math.max(0, Math.min(1, localTime / dur));
  const enterT = Math.min(1, localTime / 0.38);
  const exitT = Math.min(1, (dur - localTime) / 0.28);
  const easeOut = 1 - Math.pow(1 - enterT, 3);

  let alpha = 1;
  let offsetY = 0;
  let scale = 1;
  let textToShow = overlay.text;

  switch (overlay.animation) {
    case "fade":
      alpha = Math.min(enterT, exitT);
      break;
    case "pop": {
      const overshoot = enterT < 1 ? 1 + Math.sin(enterT * Math.PI) * 0.16 : 1;
      scale = (0.72 + easeOut * 0.28) * overshoot;
      alpha = Math.min(1, enterT * 1.4, exitT * 1.5);
      break;
    }
    case "slide-up":
      offsetY = (1 - easeOut) * (canvasH * 0.045);
      alpha = Math.min(enterT, exitT);
      break;
    case "slide-down":
      offsetY = -(1 - easeOut) * (canvasH * 0.045);
      alpha = Math.min(enterT, exitT);
      break;
    case "zoom":
      scale = 0.88 + easeOut * 0.12 + progress * 0.04;
      alpha = Math.min(enterT, exitT);
      break;
    case "typewriter": {
      const chars = Math.max(1, Math.ceil(overlay.text.length * Math.min(1, localTime / Math.min(1.6, dur * 0.65))));
      textToShow = overlay.text.slice(0, chars);
      alpha = Math.min(1, exitT * 1.4);
      break;
    }
    case "karaoke":
      alpha = Math.min(1, enterT * 2.2, exitT * 2);
      scale = 0.96 + Math.min(1, enterT * 2) * 0.04;
      break;
    case "none":
    default:
      alpha = 1;
  }

  const baseScale = canvasH / 1080;
  const fontSize = Math.max(14, Math.round(overlay.fontSize * baseScale));
  const x = (overlay.x / 100) * canvasW;
  const y = (overlay.y / 100) * canvasH + offsetY;
  const maxWidth = canvasW * 0.84;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  ctx.font = `${overlay.fontWeight} ${fontSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = overlay.align;

  // Word wrap
  const words = textToShow.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  if (lines.length === 0) {
    ctx.restore();
    return;
  }

  const lineHeight = fontSize * 1.24;
  const totalHeight = lines.length * lineHeight;
  const widestLine = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const padX = fontSize * 0.42;
  const padY = fontSize * 0.24;

  // Background box
  if (overlay.bgOpacity > 0.01) {
    const boxW = widestLine + padX * 2;
    const boxH = totalHeight + padY * 1.4;
    const boxX =
      overlay.align === "center"
        ? -boxW / 2
        : overlay.align === "right"
        ? -boxW + padX
        : -padX;
    const boxY = -boxH / 2;
    const radius = Math.min(boxH / 2, fontSize * 0.22);

    ctx.fillStyle = hexToRgba(overlay.bgColor || "#0D0E12", overlay.bgOpacity);
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, radius);
    ctx.fill();
  }

  // Determine active spoken word using exact word timings when present, or length-weighted distribution
  const highlightEnabled = overlay.animation === "karaoke" || Boolean(overlay.wordHighlight);
  const allWords = overlay.text.split(/\s+/).filter(Boolean);
  let activeWordIdx = -1;

  if (highlightEnabled && allWords.length > 0) {
    if (overlay.words && overlay.words.length === allWords.length) {
      const found = overlay.words.findIndex(
        (wt) => localTime >= wt.start && localTime <= wt.end
      );
      if (found >= 0) {
        activeWordIdx = found;
      } else {
        activeWordIdx = localTime < overlay.words[0].start ? 0 : allWords.length - 1;
      }
    } else {
      // Weight each word slightly by length so short words like "a"/"to" feel natural
      const weights = allWords.map((w) => Math.max(2, w.replace(/[^a-zA-Z0-9]/g, "").length + 1));
      const totalWeight = weights.reduce((a, b) => a + b, 0);
      let cursorW = 0;
      const targetW = progress * totalWeight;
      activeWordIdx = allWords.length - 1;
      for (let i = 0; i < weights.length; i++) {
        cursorW += weights[i];
        if (targetW < cursorW) {
          activeWordIdx = i;
          break;
        }
      }
    }
  }

  // Pick crisp dark or light text inside the active word highlight pill
  const [hr, hg, hb] = hexToRgb(overlay.highlightColor || "#14B8A6");
  const highlightLum = (0.299 * hr + 0.587 * hg + 0.114 * hb) / 255;
  const activeTextColor = highlightLum > 0.58 ? "#0B0D12" : "#FFFFFF";

  let globalWordCounter = 0;

  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = fontSize * 0.16;
  ctx.shadowOffsetY = fontSize * 0.05;

  lines.forEach((ln, lineIdx) => {
    const ly = -totalHeight / 2 + lineHeight * (lineIdx + 0.5);

    if (highlightEnabled) {
      const lnWords = ln.split(" ").filter(Boolean);
      const fullW = ctx.measureText(ln).width;
      const spaceW = ctx.measureText(" ").width;
      let cursorX =
        overlay.align === "center"
          ? -fullW / 2
          : overlay.align === "right"
          ? -fullW
          : 0;

      ctx.textAlign = "left";
      lnWords.forEach((w) => {
        const isCurrent = globalWordCounter === activeWordIdx;
        const isSpoken = globalWordCounter < activeWordIdx;
        const ww = ctx.measureText(w).width;

        if (isCurrent) {
          const pillPadX = fontSize * 0.18;
          const pillPadY = fontSize * 0.12;
          const pillH = fontSize * 1.12 + pillPadY;
          ctx.save();
          ctx.shadowColor = hexToRgba(overlay.highlightColor || "#14B8A6", 0.5);
          ctx.shadowBlur = fontSize * 0.28;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = overlay.highlightColor || "#14B8A6";
          ctx.beginPath();
          ctx.roundRect(
            cursorX - pillPadX,
            ly - pillH / 2,
            ww + pillPadX * 2,
            pillH,
            fontSize * 0.18
          );
          ctx.fill();
          ctx.restore();

          ctx.save();
          ctx.translate(cursorX + ww / 2, ly);
          ctx.scale(1.06, 1.06);
          ctx.textAlign = "center";
          ctx.shadowColor = "transparent";
          ctx.fillStyle = activeTextColor;
          ctx.fillText(w, 0, 0);
          ctx.restore();
        } else {
          ctx.save();
          ctx.globalAlpha = isSpoken ? 1 : 0.72;
          ctx.fillStyle = overlay.color;
          ctx.fillText(w, cursorX, ly);
          ctx.restore();
        }

        cursorX += ww + spaceW;
        globalWordCounter++;
      });
    } else {
      ctx.fillStyle = overlay.color;
      ctx.fillText(ln, 0, ly);
    }
  });

  ctx.restore();
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(2)})`;
}

export function renderFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  project: EditorProject,
  currentTime: number,
  width: number,
  height: number,
  cache: MediaElementCache,
  isExport = false,
  skipSnapshot = false
): void {
  ctx.save();
  ctx.fillStyle = project.backgroundColor || "#0D0E12";
  ctx.fillRect(0, 0, width, height);

  const { slots } = computeTimelineLayout(project.clips);

  if (slots.length === 0) {
    ctx.restore();
    return;
  }

  let activeIdx = slots.findIndex((s) => currentTime >= s.start && currentTime < s.end);
  if (activeIdx === -1) {
    if (currentTime >= slots[slots.length - 1].end) {
      activeIdx = slots.length - 1;
    } else {
      activeIdx = 0;
    }
  }

  const slot = slots[activeIdx];
  const localT = Math.max(0, Math.min(slot.duration, currentTime - slot.start));
  const progress = slot.duration > 0 ? localT / slot.duration : 0;

  const transDur =
    slot.clip.transitionIn !== "none"
      ? Math.min(slot.clip.transitionDuration || 0.45, slot.duration * 0.45)
      : 0;
  const inTransition = activeIdx > 0 && transDur > 0 && localT < transDur;

  if (inTransition) {
    const prevSlot = slots[activeIdx - 1];
    const tp = Math.max(0, Math.min(1, localT / transDur));
    const ease = 1 - Math.pow(1 - tp, 3);

    if (slot.clip.transitionIn === "dip") {
      if (tp < 0.5) {
        drawClipToContext(ctx, prevSlot.clip, 1, width, height, cache, isExport, skipSnapshot);
        ctx.fillStyle = `rgba(0,0,0,${(tp * 2).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      } else {
        drawClipToContext(ctx, slot.clip, progress, width, height, cache, isExport, skipSnapshot);
        ctx.fillStyle = `rgba(0,0,0,${((1 - tp) * 2).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
    } else if (slot.clip.transitionIn === "fade") {
      drawClipToContext(ctx, prevSlot.clip, 1, width, height, cache, isExport, skipSnapshot);
      ctx.save();
      ctx.globalAlpha = ease;
      drawClipToContext(ctx, slot.clip, progress, width, height, cache, isExport, skipSnapshot);
      ctx.restore();
    } else if (slot.clip.transitionIn === "slide-left") {
      ctx.save();
      ctx.translate(-ease * width, 0);
      drawClipToContext(ctx, prevSlot.clip, 1, width, height, cache, isExport, skipSnapshot);
      ctx.restore();

      ctx.save();
      ctx.translate((1 - ease) * width, 0);
      drawClipToContext(ctx, slot.clip, progress, width, height, cache, isExport, skipSnapshot);
      ctx.restore();
    } else if (slot.clip.transitionIn === "slide-right") {
      ctx.save();
      ctx.translate(ease * width, 0);
      drawClipToContext(ctx, prevSlot.clip, 1, width, height, cache, isExport, skipSnapshot);
      ctx.restore();

      ctx.save();
      ctx.translate(-(1 - ease) * width, 0);
      drawClipToContext(ctx, slot.clip, progress, width, height, cache, isExport, skipSnapshot);
      ctx.restore();
    } else if (slot.clip.transitionIn === "zoom") {
      drawClipToContext(ctx, prevSlot.clip, 1, width, height, cache, isExport, skipSnapshot);
      ctx.save();
      ctx.globalAlpha = ease;
      ctx.translate(width / 2, height / 2);
      const z = 1.28 - ease * 0.28;
      ctx.scale(z, z);
      ctx.translate(-width / 2, -height / 2);
      drawClipToContext(ctx, slot.clip, progress, width, height, cache, isExport, skipSnapshot);
      ctx.restore();
    } else if (slot.clip.transitionIn === "wipe") {
      drawClipToContext(ctx, prevSlot.clip, 1, width, height, cache, isExport, skipSnapshot);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width * ease, height);
      ctx.clip();
      drawClipToContext(ctx, slot.clip, progress, width, height, cache, isExport, skipSnapshot);
      ctx.restore();
    }
  } else {
    drawClipToContext(ctx, slot.clip, progress, width, height, cache, isExport, skipSnapshot);
  }

  // Render active text & caption overlays (zero watermark!)
  for (const overlay of project.texts) {
    if (
      currentTime >= overlay.startTime &&
      currentTime <= overlay.startTime + overlay.duration
    ) {
      drawTextOverlay(ctx, overlay, currentTime - overlay.startTime, width, height);
    }
  }

  // Render active animated stickers, Subscribe/Thanks CTAs, and meme overlays
  for (const sticker of project.stickers || []) {
    if (
      currentTime >= sticker.startTime &&
      currentTime <= sticker.startTime + sticker.duration
    ) {
      drawStickerOverlay(
        ctx,
        sticker,
        currentTime - sticker.startTime,
        width,
        height,
        cache
      );
    }
  }

  ctx.restore();
}
