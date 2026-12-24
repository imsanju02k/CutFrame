import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Film,
  GripVertical,
  Mic,
  Music2,
  Play,
  Redo2,
  Scissors,
  SmilePlus,
  Trash2,
  Type,
  Undo2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  AudioClip,
  EditorProject,
  MediaAsset,
  SelectedItem,
  StickerOverlay,
  TextOverlay,
  TimelineClip,
} from "../types/editor";
import { computeTimelineLayout, getClipDuration } from "../lib/canvasRenderer";
import { formatDurationShort } from "../lib/storage";

interface TimelineProps {
  project: EditorProject;
  assets: Map<string, MediaAsset>;
  currentTime: number;
  totalDuration: number;
  selected: SelectedItem | null;
  canUndo: boolean;
  canRedo: boolean;
  onSelect: (item: SelectedItem | null) => void;
  onSeek: (time: number, continuePlay?: boolean) => void;
  onSplitAtPlayhead: () => void;
  onCopySelected: () => void;
  onPasteAtTime: (atTime?: number) => void;
  canPaste: boolean;
  pasteLabel: string | null;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onMoveClip: (clipId: string, dir: -1 | 1) => void;
  onReorderClip: (clipId: string, insertIndex: number) => void;
  onInsertAssetAtIndex: (assetId: string, insertIndex: number) => void;
  onDropLocalFiles: (files: FileList | null) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  onBeforeTrim?: () => void;
  onPreviewTrimFrame?: (assetId: string, sourceTimeSec: number, timelineTimeSec: number) => void;
  onUpdateText: (textId: string, patch: Partial<TextOverlay>) => void;
  onUpdateAudio: (audioId: string, patch: Partial<AudioClip>) => void;
  onUpdateSticker: (stickerId: string, patch: Partial<StickerOverlay>) => void;
}

export default function Timeline({
  project,
  assets,
  currentTime,
  totalDuration,
  selected,
  canUndo,
  canRedo,
  onSelect,
  onSeek,
  onSplitAtPlayhead,
  onCopySelected,
  onPasteAtTime,
  canPaste,
  pasteLabel,
  onDuplicateSelected,
  onDeleteSelected,
  onUndo,
  onRedo,
  onMoveClip,
  onReorderClip,
  onInsertAssetAtIndex,
  onDropLocalFiles,
  onUpdateClip,
  onBeforeTrim,
  onPreviewTrimFrame,
  onUpdateText,
  onUpdateAudio,
  onUpdateSticker,
}: TimelineProps) {
  const [pxPerSec, setPxPerSec] = useState(68);
  const [autoFit, setAutoFit] = useState(true);
  const [liveDragEnd, setLiveDragEnd] = useState(0);
  const [draggingClipId, setDraggingClipId] = useState<string | null>(null);
  const [dropInsertIdx, setDropInsertIdx] = useState<number | null>(null);
  const [viewportWidth, setViewportWidth] = useState(920);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    time: number;
    item: SelectedItem | null;
  } | null>(null);
  const trackAreaRef = useRef<HTMLDivElement>(null);

  const { slots, totalDuration: videoEnd } = computeTimelineLayout(project.clips);
  const stickerEnd = (project.stickers || []).reduce(
    (max, s) => Math.max(max, s.startTime + s.duration),
    0
  );
  const textEnd = project.texts.reduce(
    (max, t) => Math.max(max, t.startTime + t.duration),
    0
  );
  const audioEnd = project.audioClips.reduce(
    (max, a) => Math.max(max, a.startTime + Math.max(0.2, a.trimEnd - a.trimStart)),
    0
  );
  const contentEnd = Math.max(totalDuration, videoEnd, stickerEnd, textEnd, audioEnd, 1);
  const headroom = Math.max(4, Math.min(180, contentEnd * 0.08));
  const displayDuration = Math.max(contentEnd + headroom, liveDragEnd + 3, 10);

  // Track scrollable track viewport width so auto-fit adapts on window resize
  useEffect(() => {
    const el = trackAreaRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setViewportWidth(el.clientWidth);
    };
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // Dynamically stretch/scale the timeline bar to match video + GIF/caption/audio length
  useEffect(() => {
    if (!autoFit || liveDragEnd > 0) return;
    const usable = Math.max(320, viewportWidth - 28);
    const fit = Math.max(0.2, Math.min(180, usable / Math.max(displayDuration, 1)));
    setPxPerSec(Number(fit.toFixed(2)));
  }, [autoFit, viewportWidth, displayDuration, liveDragEnd]);

  const fitTimeline = () => {
    setAutoFit(true);
    const el = trackAreaRef.current;
    if (el) el.scrollLeft = 0;
    const usable = Math.max(320, (el?.clientWidth || viewportWidth) - 28);
    const fit = Math.max(0.2, Math.min(180, usable / Math.max(displayDuration, 1)));
    setPxPerSec(Number(fit.toFixed(2)));
  };

  const trackWidth = Math.max(viewportWidth, Math.round(displayDuration * pxPerSec));

  const autoScrollNearEdge = (clientX: number) => {
    const el = trackAreaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const edgeZone = 38;
    if (clientX > rect.right - edgeZone) {
      el.scrollLeft += 18;
    } else if (clientX < rect.left + edgeZone) {
      el.scrollLeft = Math.max(0, el.scrollLeft - 18);
    }
  };

  // Close right-click menu on outside click, escape, or resize
  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [ctxMenu]);

  const timeFromClientX = (clientX: number) => {
    const el = trackAreaRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft;
    return Math.max(0, Math.min(contentEnd, x / Math.max(0.1, pxPerSec)));
  };

  const seekFromClientX = (clientX: number) => {
    onSeek(timeFromClientX(clientX));
  };

  // Click empty space on any track row to jump playhead right there and continue preview
  const handleTrackBackgroundPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    seekFromClientX(e.clientX);
  };

  const openContextMenu = (e: React.MouseEvent, item: SelectedItem | null) => {
    e.preventDefault();
    e.stopPropagation();
    const t = timeFromClientX(e.clientX);
    if (item) {
      onSelect(item);
    } else {
      onSeek(t);
    }
    const clampedX = Math.min(window.innerWidth - 200, Math.max(8, e.clientX));
    const clampedY = Math.min(window.innerHeight - 230, Math.max(8, e.clientY));
    setCtxMenu({ x: clampedX, y: clampedY, time: t, item });
  };

  const startScrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
    const onMove = (ev: PointerEvent) => {
      autoScrollNearEdge(ev.clientX);
      seekFromClientX(ev.clientX);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startTrimClip = (
    e: React.PointerEvent,
    clip: TimelineClip,
    side: "left" | "right",
    slotStart: number
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect({ type: "clip", id: clip.id });
    onBeforeTrim?.();
    const startX = e.clientX;
    const origStart = clip.trimStart;
    const origEnd = clip.trimEnd;
    const speed = clip.speed || 1;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dt = (dx / pxPerSec) * speed;
      if (side === "left") {
        const next = Number(Math.max(0, Math.min(origEnd - 0.5, origStart + dt)).toFixed(2));
        onUpdateClip(clip.id, { trimStart: next });
        onPreviewTrimFrame?.(clip.assetId, next, slotStart + 0.02);
      } else {
        const next = Number(
          Math.max(origStart + 0.5, Math.min(clip.sourceDuration, origEnd + dt)).toFixed(2)
        );
        onUpdateClip(clip.id, { trimEnd: next });
        const previewTl = slotStart + Math.max(0.05, (next - origStart) / speed - 0.04);
        onPreviewTrimFrame?.(clip.assetId, next, previewTl);
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startDragText = (e: React.PointerEvent, txt: TextOverlay) => {
    e.stopPropagation();
    onSelect({ type: "text", id: txt.id });
    onBeforeTrim?.();
    const el = trackAreaRef.current;
    const startScroll = el?.scrollLeft || 0;
    const dragPx = Math.max(0.2, pxPerSec);
    const startX = e.clientX;
    const origStart = txt.startTime;
    const dur = txt.duration;
    const onMove = (ev: PointerEvent) => {
      autoScrollNearEdge(ev.clientX);
      const scrollDelta = (el?.scrollLeft || 0) - startScroll;
      const dt = (ev.clientX - startX + scrollDelta) / dragPx;
      const nextStart = Math.max(0, Number((origStart + dt).toFixed(2)));
      onUpdateText(txt.id, { startTime: nextStart });
      setLiveDragEnd(nextStart + dur);
    };
    const onUp = () => {
      setLiveDragEnd(0);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startDragAudio = (e: React.PointerEvent, clip: AudioClip) => {
    e.stopPropagation();
    onSelect({ type: "audio", id: clip.id });
    onBeforeTrim?.();
    const el = trackAreaRef.current;
    const startScroll = el?.scrollLeft || 0;
    const dragPx = Math.max(0.2, pxPerSec);
    const startX = e.clientX;
    const origStart = clip.startTime;
    const dur = Math.max(0.4, clip.trimEnd - clip.trimStart);
    const onMove = (ev: PointerEvent) => {
      autoScrollNearEdge(ev.clientX);
      const scrollDelta = (el?.scrollLeft || 0) - startScroll;
      const dt = (ev.clientX - startX + scrollDelta) / dragPx;
      const nextStart = Math.max(0, Number((origStart + dt).toFixed(2)));
      onUpdateAudio(clip.id, { startTime: nextStart });
      setLiveDragEnd(nextStart + dur);
    };
    const onUp = () => {
      setLiveDragEnd(0);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startDragSticker = (e: React.PointerEvent, stk: StickerOverlay) => {
    e.stopPropagation();
    onSelect({ type: "sticker", id: stk.id });
    onBeforeTrim?.();
    const el = trackAreaRef.current;
    const startScroll = el?.scrollLeft || 0;
    const dragPx = Math.max(0.2, pxPerSec);
    const startX = e.clientX;
    const origStart = stk.startTime;
    const dur = stk.duration;
    const onMove = (ev: PointerEvent) => {
      autoScrollNearEdge(ev.clientX);
      const scrollDelta = (el?.scrollLeft || 0) - startScroll;
      const dt = (ev.clientX - startX + scrollDelta) / dragPx;
      const nextStart = Math.max(0, Number((origStart + dt).toFixed(2)));
      onUpdateSticker(stk.id, { startTime: nextStart });
      setLiveDragEnd(nextStart + dur);
    };
    const onUp = () => {
      setLiveDragEnd(0);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startTrimSticker = (
    e: React.PointerEvent,
    stk: StickerOverlay,
    side: "left" | "right"
  ) => {
    e.stopPropagation();
    onSelect({ type: "sticker", id: stk.id });
    onBeforeTrim?.();
    const el = trackAreaRef.current;
    const startScroll = el?.scrollLeft || 0;
    const dragPx = Math.max(0.2, pxPerSec);
    const startX = e.clientX;
    const origStart = stk.startTime;
    const origDur = stk.duration;
    const origEnd = origStart + origDur;

    const onMove = (ev: PointerEvent) => {
      autoScrollNearEdge(ev.clientX);
      const scrollDelta = (el?.scrollLeft || 0) - startScroll;
      const dt = (ev.clientX - startX + scrollDelta) / dragPx;
      if (side === "left") {
        const nextStart = Math.max(0, Math.min(origEnd - 0.4, origStart + dt));
        onUpdateSticker(stk.id, {
          startTime: Number(nextStart.toFixed(2)),
          duration: Number((origEnd - nextStart).toFixed(2)),
        });
      } else {
        const nextDur = Math.max(0.4, origDur + dt);
        const rounded = Number(nextDur.toFixed(2));
        onUpdateSticker(stk.id, {
          duration: rounded,
        });
        setLiveDragEnd(origStart + rounded);
      }
    };
    const onUp = () => {
      setLiveDragEnd(0);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startTrimText = (
    e: React.PointerEvent,
    txt: TextOverlay,
    side: "left" | "right"
  ) => {
    e.stopPropagation();
    onSelect({ type: "text", id: txt.id });
    onBeforeTrim?.();
    const el = trackAreaRef.current;
    const startScroll = el?.scrollLeft || 0;
    const dragPx = Math.max(0.2, pxPerSec);
    const startX = e.clientX;
    const origStart = txt.startTime;
    const origDur = txt.duration;
    const origEnd = origStart + origDur;

    const onMove = (ev: PointerEvent) => {
      autoScrollNearEdge(ev.clientX);
      const scrollDelta = (el?.scrollLeft || 0) - startScroll;
      const dt = (ev.clientX - startX + scrollDelta) / dragPx;
      if (side === "left") {
        const nextStart = Math.max(0, Math.min(origEnd - 0.4, origStart + dt));
        onUpdateText(txt.id, {
          startTime: Number(nextStart.toFixed(2)),
          duration: Number((origEnd - nextStart).toFixed(2)),
        });
      } else {
        const nextDur = Math.max(0.4, origDur + dt);
        const rounded = Number(nextDur.toFixed(2));
        onUpdateText(txt.id, {
          duration: rounded,
        });
        setLiveDragEnd(origStart + rounded);
      }
    };
    const onUp = () => {
      setLiveDragEnd(0);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const voiceovers = project.audioClips.filter((c) => c.track === "voiceover");
  const musicClips = project.audioClips.filter((c) => c.track === "music");
  const rulerTicks: number[] = [];
  const targetStep = 84 / Math.max(0.25, pxPerSec);
  const niceSteps = [1, 2, 5, 10, 15, 30, 60, 120, 180, 300, 600, 900];
  const step = niceSteps.find((st) => st >= targetStep) || Math.ceil(targetStep / 600) * 600;
  const maxTicks = 120;
  for (let s = 0; s <= Math.ceil(displayDuration) && rulerTicks.length < maxTicks; s += step) {
    rulerTicks.push(s);
  }

  return (
    <section className="h-[274px] shrink-0 flex flex-col bg-[#111319] border-t border-[#242833] select-none">
      {/* Timeline Toolbar */}
      <div className="h-10 shrink-0 px-3 flex items-center justify-between border-b border-[#20242E] bg-[#14171F]">
        <div className="flex items-center gap-1">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="p-1.5 rounded text-[#94A3B8] hover:text-white hover:bg-[#202532] disabled:opacity-35 transition-colors"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="p-1.5 rounded text-[#94A3B8] hover:text-white hover:bg-[#202532] disabled:opacity-35 transition-colors"
            title="Redo (Ctrl+Shift+Z)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-[#262B38] mx-1.5" />

          <button
            onClick={onSplitAtPlayhead}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold text-[#E2E8F0] hover:bg-[#202532] transition-colors"
            title="Split clip at playhead (S)"
          >
            <Scissors className="w-3.5 h-3.5 text-[#14B8A6]" />
            Split
          </button>

          <button
            onClick={onCopySelected}
            disabled={!selected}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium text-[#CBD5E1] hover:bg-[#202532] disabled:opacity-35 transition-colors"
            title="Copy selected GIF, music, voiceover, caption, or clip (Ctrl+C)"
          >
            <ClipboardCopy className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Copy</span>
          </button>

          <button
            onClick={() => onPasteAtTime()}
            disabled={!canPaste}
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium transition-colors disabled:opacity-35 ${
              canPaste
                ? "text-[#2DD4BF] hover:bg-[#14B8A6]/15"
                : "text-[#CBD5E1] hover:bg-[#202532]"
            }`}
            title={
              pasteLabel
                ? `Paste ${pasteLabel} at playhead (Ctrl+V)`
                : "Paste copied item at playhead (Ctrl+V)"
            }
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Paste</span>
          </button>

          <button
            onClick={onDuplicateSelected}
            disabled={!selected}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium text-[#CBD5E1] hover:bg-[#202532] disabled:opacity-35 transition-colors"
            title="Duplicate selected"
          >
            <Copy className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Duplicate</span>
          </button>

          <button
            onClick={onDeleteSelected}
            disabled={!selected}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium text-[#CBD5E1] hover:text-[#F87171] hover:bg-[#DC2626]/15 disabled:opacity-35 transition-colors"
            title="Delete selected"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Delete</span>
          </button>
        </div>

        {/* Dynamic Length Badge & Zoom Controls */}
        <div className="flex items-center gap-2">
          <span
            className="hidden sm:inline font-mono tabular-nums text-[10px] text-[#94A3B8] px-2 py-0.5 rounded bg-[#0D0E12] border border-[#242833]"
            title="Timeline auto-expands to match your video, GIFs, captions, and audio"
          >
            Total {formatDurationShort(contentEnd)}
          </span>
          <button
            onClick={fitTimeline}
            className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
              autoFit
                ? "text-[#14B8A6] bg-[#14B8A6]/15 border-[#14B8A6]/45"
                : "text-[#94A3B8] hover:text-white bg-[#1C2029] hover:bg-[#262B38] border-[#2A2F3D]"
            }`}
            title="Auto-fit full timeline to view"
          >
            Auto Fit
          </button>
          <button
            onClick={() => {
              setAutoFit(false);
              setPxPerSec((z) => Math.max(0.2, Number((z * 0.7).toFixed(2))));
            }}
            className="p-1 text-[#94A3B8] hover:text-white"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={0.2}
            max={180}
            step={0.2}
            value={pxPerSec}
            onChange={(e) => {
              setAutoFit(false);
              setPxPerSec(Number(e.target.value));
            }}
            className="w-24 studio-slider"
          />
          <button
            onClick={() => {
              setAutoFit(false);
              setPxPerSec((z) => Math.min(180, Number((z * 1.4).toFixed(2))));
            }}
            className="p-1 text-[#94A3B8] hover:text-white"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Multi-Track Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Track Headers */}
        <div className="w-[104px] shrink-0 bg-[#12141B] border-r border-[#20242E] flex flex-col">
          <div className="h-6 border-b border-[#20242E]" />
          <div className="h-9 px-2.5 flex items-center gap-2 border-b border-[#1A1D26] text-[11px] text-[#FDA4AF] font-medium">
            <SmilePlus className="w-3.5 h-3.5 text-[#F43F5E] shrink-0" />
            <span className="truncate">GIFs</span>
          </div>
          <div className="h-9 px-2.5 flex items-center gap-2 border-b border-[#1A1D26] text-[11px] text-[#C4B5FD] font-medium">
            <Type className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" />
            <span className="truncate">Captions</span>
          </div>
          <div className="h-14 px-2.5 flex items-center gap-2 border-b border-[#1A1D26] text-[11px] text-[#99F6E4] font-medium">
            <Film className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" />
            <span className="truncate">Video</span>
          </div>
          <div className="h-10 px-2.5 flex items-center gap-2 border-b border-[#1A1D26] text-[11px] text-[#FDE68A] font-medium">
            <Mic className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
            <span className="truncate">Voiceover</span>
          </div>
          <div className="h-10 px-2.5 flex items-center gap-2 text-[11px] text-[#A7F3D0] font-medium">
            <Music2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
            <span className="truncate">Music</span>
          </div>
        </div>

        {/* Scrollable Tracks */}
        <div
          ref={trackAreaRef}
          className="flex-1 overflow-x-auto overflow-y-hidden relative bg-[#0D0F14]"
        >
          <div style={{ width: trackWidth }} className="relative h-full">
            {/* Time Ruler */}
            <div
              onPointerDown={startScrub}
              className="h-6 border-b border-[#20242E] relative cursor-ew-resize bg-[#12151D]"
            >
              {rulerTicks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: sec * pxPerSec }}
                  className="absolute top-0 bottom-0 flex flex-col justify-between"
                >
                  <span className="text-[10px] font-mono tabular-nums text-[#64748B] pl-1 pt-0.5 whitespace-nowrap">
                    {formatDurationShort(sec)}
                  </span>
                  <span className="w-px h-1.5 bg-[#333A4C]" />
                </div>
              ))}
            </div>

            {/* Stickers / GIF / Meme Track — click empty space to seek, drag bar to move, right-click to copy/paste */}
            <div
              onPointerDown={handleTrackBackgroundPointerDown}
              onContextMenu={(e) => openContextMenu(e, null)}
              className="h-9 relative border-b border-[#1A1D26] cursor-pointer"
            >
              {(project.stickers || []).map((stk) => {
                const isSel = selected?.type === "sticker" && selected.id === stk.id;
                return (
                  <div
                    key={stk.id}
                    onPointerDown={(e) => startDragSticker(e, stk)}
                    onContextMenu={(e) => openContextMenu(e, { type: "sticker", id: stk.id })}
                    style={{
                      left: stk.startTime * pxPerSec,
                      width: Math.max(44, stk.duration * pxPerSec),
                    }}
                    title="Drag bar to move · Right-click to Copy/Paste · Drag edges to stretch GIF"
                    className={`group absolute top-1 bottom-1 rounded-md px-2.5 flex items-center justify-between gap-1.5 cursor-grab active:cursor-grabbing overflow-hidden ${
                      isSel
                        ? "bg-[#E11D48]/85 ring-2 ring-[#FDA4AF] text-white z-10"
                        : "bg-[#BE123C]/45 hover:bg-[#BE123C]/65 border border-[#F43F5E]/55 text-[#FFE4E6]"
                    }`}
                  >
                    <span className="text-[11px] font-medium truncate pointer-events-none">
                      {stk.label}
                    </span>
                    <span className="text-[9px] font-mono tabular-nums opacity-80 shrink-0 pointer-events-none">
                      {stk.duration >= 60 ? formatDurationShort(stk.duration) : `${stk.duration.toFixed(1)}s`}
                    </span>

                    {/* Left & Right edge handles to resize GIF duration */}
                    <div
                      onPointerDown={(e) => startTrimSticker(e, stk, "left")}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-[#FDA4AF]/0 group-hover:bg-[#FDA4AF]/40 hover:!bg-[#FDA4AF] z-20 transition-colors"
                      title="Drag left edge to adjust GIF start/length"
                    />
                    <div
                      onPointerDown={(e) => startTrimSticker(e, stk, "right")}
                      className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize bg-[#FDA4AF]/0 group-hover:bg-[#FDA4AF]/45 hover:!bg-[#FDA4AF] z-20 transition-colors"
                      title="Drag right edge to stretch GIF duration"
                    />
                  </div>
                );
              })}
            </div>

            {/* Text / Caption Track — click empty space to seek, right-click to copy/paste */}
            <div
              onPointerDown={handleTrackBackgroundPointerDown}
              onContextMenu={(e) => openContextMenu(e, null)}
              className="h-9 relative border-b border-[#1A1D26] cursor-pointer"
            >
              {project.texts.map((txt) => {
                const isSel = selected?.type === "text" && selected.id === txt.id;
                return (
                  <div
                    key={txt.id}
                    onPointerDown={(e) => startDragText(e, txt)}
                    onContextMenu={(e) => openContextMenu(e, { type: "text", id: txt.id })}
                    style={{
                      left: txt.startTime * pxPerSec,
                      width: Math.max(38, txt.duration * pxPerSec),
                    }}
                    title="Drag bar to move · Right-click to Copy/Paste · Drag edges to resize"
                    className={`group absolute top-1.5 bottom-1.5 rounded-md px-2.5 flex items-center cursor-grab active:cursor-grabbing overflow-hidden transition-shadow ${
                      isSel
                        ? "bg-[#7C3AED]/85 ring-2 ring-[#C4B5FD] text-white z-10"
                        : "bg-[#6D28D9]/45 hover:bg-[#6D28D9]/65 border border-[#8B5CF6]/50 text-[#EDE9FE]"
                    }`}
                  >
                    <span className="text-[11px] font-medium truncate pointer-events-none">
                      {txt.text}
                    </span>

                    <div
                      onPointerDown={(e) => startTrimText(e, txt, "left")}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-[#C4B5FD]/0 group-hover:bg-[#C4B5FD]/35 hover:!bg-[#C4B5FD] z-20 transition-colors"
                      title="Drag left edge to adjust caption start"
                    />
                    <div
                      onPointerDown={(e) => startTrimText(e, txt, "right")}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-[#C4B5FD]/0 group-hover:bg-[#C4B5FD]/35 hover:!bg-[#C4B5FD] z-20 transition-colors"
                      title="Drag right edge to adjust caption duration"
                    />
                  </div>
                );
              })}
            </div>

            {/* Video Track — supports drag-and-drop to Front, Middle, or Back */}
            <div
              onDragOver={(e) => {
                const types = Array.from(e.dataTransfer.types || []);
                const accepts =
                  Boolean(draggingClipId) ||
                  types.includes("application/x-cutframe-clip") ||
                  types.includes("application/x-cutframe-asset") ||
                  types.includes("Files");
                if (!accepts) return;
                e.preventDefault();
                e.dataTransfer.dropEffect =
                  draggingClipId || types.includes("application/x-cutframe-clip")
                    ? "move"
                    : "copy";

                const el = trackAreaRef.current;
                if (!el) return;
                const rect = el.getBoundingClientRect();
                const x = e.clientX - rect.left + el.scrollLeft;

                let idx = slots.length;
                for (let i = 0; i < slots.length; i++) {
                  const s = slots[i];
                  const midX = (s.start + s.duration / 2) * pxPerSec;
                  if (x < midX) {
                    idx = i;
                    break;
                  }
                }
                setDropInsertIdx(idx);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setDropInsertIdx(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const targetIdx = dropInsertIdx ?? slots.length;
                const clipId =
                  e.dataTransfer.getData("application/x-cutframe-clip") || draggingClipId;
                const assetId = e.dataTransfer.getData("application/x-cutframe-asset");

                if (clipId) {
                  onReorderClip(clipId, targetIdx);
                } else if (assetId) {
                  onInsertAssetAtIndex(assetId, targetIdx);
                } else if (e.dataTransfer.files?.length) {
                  onDropLocalFiles(e.dataTransfer.files);
                }

                setDraggingClipId(null);
                setDropInsertIdx(null);
              }}
              onPointerDown={handleTrackBackgroundPointerDown}
              onContextMenu={(e) => openContextMenu(e, null)}
              className={`h-14 relative border-b border-[#1A1D26] transition-colors cursor-pointer ${
                dropInsertIdx !== null ? "bg-[#14B8A6]/8" : ""
              }`}
            >
              {/* Visual Front / Middle / Back drop indicator */}
              {dropInsertIdx !== null && (() => {
                const indicatorX =
                  dropInsertIdx === 0
                    ? 2
                    : dropInsertIdx >= slots.length
                    ? slots.length > 0
                      ? slots[slots.length - 1].end * pxPerSec
                      : 2
                    : slots[dropInsertIdx].start * pxPerSec;
                const label =
                  dropInsertIdx === 0
                    ? "Front"
                    : dropInsertIdx >= slots.length
                    ? "Back"
                    : `Mid #${dropInsertIdx + 1}`;
                return (
                  <div
                    style={{ left: Math.max(0, indicatorX - 2) }}
                    className="absolute top-0 bottom-0 w-[4px] bg-[#2DD4BF] shadow-[0_0_14px_rgba(45,212,191,0.9)] z-40 pointer-events-none"
                  >
                    <span className="absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#14B8A6] text-[#041412] text-[9px] font-bold uppercase tracking-wide whitespace-nowrap shadow">
                      {label}
                    </span>
                  </div>
                );
              })()}

              {slots.length === 0 && dropInsertIdx === null && (
                <div className="h-full px-4 flex items-center text-[11px] text-[#64748B] pointer-events-none">
                  Drag video or image clips here (front, middle, or back)
                </div>
              )}

              {slots.map(({ clip, start, duration }, idx) => {
                const isSel = selected?.type === "clip" && selected.id === clip.id;
                const isDragging = draggingClipId === clip.id;
                const asset = assets.get(clip.assetId);
                const width = Math.max(46, duration * pxPerSec - 2);
                return (
                  <div
                    key={clip.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("application/x-cutframe-clip", clip.id);
                      e.dataTransfer.setData("text/plain", clip.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDraggingClipId(clip.id);
                    }}
                    onDragEnd={() => {
                      setDraggingClipId(null);
                      setDropInsertIdx(null);
                    }}
                    onClick={() => onSelect({ type: "clip", id: clip.id })}
                    onContextMenu={(e) => openContextMenu(e, { type: "clip", id: clip.id })}
                    style={{
                      left: start * pxPerSec,
                      width,
                    }}
                    title="Drag left/right to move clip to Front, Middle, or Back"
                    className={`group absolute top-1.5 bottom-1.5 rounded-lg overflow-hidden cursor-grab active:cursor-grabbing bg-[#14302E] transition-opacity ${
                      isDragging
                        ? "opacity-40 ring-2 ring-[#2DD4BF]/70 z-30"
                        : isSel
                        ? "ring-2 ring-[#14B8A6] z-10"
                        : "border border-[#14B8A6]/45 hover:border-[#14B8A6]"
                    }`}
                  >
                    {/* Thumbnail background */}
                    {asset?.kind === "image" && asset.url && (
                      <img
                        src={asset.url}
                        alt=""
                        draggable={false}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover opacity-55 pointer-events-none"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none" />

                    {/* Label + Drag Grip */}
                    <div className="relative z-10 h-full px-2.5 py-1 flex flex-col justify-between pointer-events-none">
                      <div className="flex items-center gap-1 min-w-0">
                        <GripVertical className="w-3 h-3 text-[#99F6E4]/70 shrink-0" />
                        <span className="text-[11px] font-semibold text-white truncate">
                          {clip.name}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-[#99F6E4] truncate">
                        {getClipDuration(clip).toFixed(1)}s
                        {clip.chromaKey.enabled ? " · Key" : ""}
                      </span>
                    </div>

                    {/* Quick Front / Left / Right / Back buttons when selected */}
                    {isSel && (
                      <div className="absolute top-1 right-2.5 z-20 flex items-center gap-0.5">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onReorderClip(clip.id, 0);
                          }}
                          disabled={idx === 0}
                          className="p-0.5 rounded bg-black/75 text-white hover:bg-[#14B8A6] hover:text-black disabled:opacity-30"
                          title="Send to front"
                        >
                          <ChevronsLeft className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onMoveClip(clip.id, -1);
                          }}
                          disabled={idx === 0}
                          className="p-0.5 rounded bg-black/75 text-white hover:bg-[#14B8A6] hover:text-black disabled:opacity-30"
                          title="Move left"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onMoveClip(clip.id, 1);
                          }}
                          disabled={idx === slots.length - 1}
                          className="p-0.5 rounded bg-black/75 text-white hover:bg-[#14B8A6] hover:text-black disabled:opacity-30"
                          title="Move right"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onReorderClip(clip.id, slots.length);
                          }}
                          disabled={idx === slots.length - 1}
                          className="p-0.5 rounded bg-black/75 text-white hover:bg-[#14B8A6] hover:text-black disabled:opacity-30"
                          title="Send to back"
                        >
                          <ChevronsRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {/* Left & Right trim handles (draggable=false prevents accidental reorder while trimming) */}
                    <div
                      draggable={false}
                      onDragStart={(e) => e.preventDefault()}
                      onPointerDown={(e) => startTrimClip(e, clip, "left", start)}
                      className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize bg-[#14B8A6]/0 group-hover:bg-[#14B8A6]/35 hover:!bg-[#14B8A6] z-20 transition-colors"
                      title="Drag to trim start (live preview)"
                    />
                    <div
                      draggable={false}
                      onDragStart={(e) => e.preventDefault()}
                      onPointerDown={(e) => startTrimClip(e, clip, "right", start)}
                      className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize bg-[#14B8A6]/0 group-hover:bg-[#14B8A6]/35 hover:!bg-[#14B8A6] z-20 transition-colors"
                      title="Drag to trim end (live preview)"
                    />
                  </div>
                );
              })}
            </div>

            {/* Voiceover Track — click empty space to seek, right-click to copy/paste */}
            <div
              onPointerDown={handleTrackBackgroundPointerDown}
              onContextMenu={(e) => openContextMenu(e, null)}
              className="h-11 relative border-b border-[#1A1D26] cursor-pointer"
            >
              {voiceovers.map((clip) => {
                const dur = Math.max(0.4, clip.trimEnd - clip.trimStart);
                const isSel = selected?.type === "audio" && selected.id === clip.id;
                const bars = clip.waveform || [];
                return (
                  <div
                    key={clip.id}
                    onPointerDown={(e) => startDragAudio(e, clip)}
                    onContextMenu={(e) => openContextMenu(e, { type: "audio", id: clip.id })}
                    title="Drag to move · Right-click to Copy/Paste voiceover"
                    style={{
                      left: clip.startTime * pxPerSec,
                      width: Math.max(48, dur * pxPerSec),
                    }}
                    className={`absolute top-1.5 bottom-1.5 rounded-md overflow-hidden cursor-grab active:cursor-grabbing ${
                      isSel
                        ? "bg-[#92400E]/80 ring-2 ring-[#FBBF24]"
                        : "bg-[#78350F]/45 border border-[#F59E0B]/45"
                    }`}
                  >
                    <div className="absolute inset-0 flex items-center gap-[2px] px-1 opacity-55">
                      {bars.slice(0, 48).map((p, i) => (
                        <div
                          key={i}
                          style={{ height: `${Math.max(14, p * 85)}%` }}
                          className="flex-1 bg-[#FBBF24] rounded-full"
                        />
                      ))}
                    </div>
                    <div className="relative z-10 h-full px-2 flex items-center justify-between gap-1">
                      <span className="text-[10px] font-semibold text-[#FEF3C7] truncate">
                        {clip.name}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateAudio(clip.id, { muted: !clip.muted });
                        }}
                        className="text-[#FDE68A] hover:text-white shrink-0"
                      >
                        {clip.muted ? (
                          <VolumeX className="w-3 h-3" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Background Music Track — click empty space to seek, right-click to copy/paste */}
            <div
              onPointerDown={handleTrackBackgroundPointerDown}
              onContextMenu={(e) => openContextMenu(e, null)}
              className="h-11 relative cursor-pointer"
            >
              {musicClips.map((clip) => {
                const dur = Math.max(0.4, clip.trimEnd - clip.trimStart);
                const isSel = selected?.type === "audio" && selected.id === clip.id;
                const bars = clip.waveform || [];
                return (
                  <div
                    key={clip.id}
                    onPointerDown={(e) => startDragAudio(e, clip)}
                    onContextMenu={(e) => openContextMenu(e, { type: "audio", id: clip.id })}
                    title="Drag to move · Right-click to Copy/Paste music"
                    style={{
                      left: clip.startTime * pxPerSec,
                      width: Math.max(48, dur * pxPerSec),
                    }}
                    className={`absolute top-1.5 bottom-1.5 rounded-md overflow-hidden cursor-grab active:cursor-grabbing ${
                      isSel
                        ? "bg-[#065F46]/85 ring-2 ring-[#34D399]"
                        : "bg-[#064E3B]/45 border border-[#10B981]/45"
                    }`}
                  >
                    <div className="absolute inset-0 flex items-center gap-[2px] px-1 opacity-55">
                      {bars.slice(0, 64).map((p, i) => (
                        <div
                          key={i}
                          style={{ height: `${Math.max(12, p * 85)}%` }}
                          className="flex-1 bg-[#34D399] rounded-full"
                        />
                      ))}
                    </div>
                    <div className="relative z-10 h-full px-2 flex items-center justify-between gap-1">
                      <span className="text-[10px] font-semibold text-[#D1FAE5] truncate">
                        {clip.name}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateAudio(clip.id, { muted: !clip.muted });
                        }}
                        className="text-[#A7F3D0] hover:text-white shrink-0"
                      >
                        {clip.muted ? (
                          <VolumeX className="w-3 h-3" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Video End guide when GIFs/captions/audio extend the timeline past the video */}
            {videoEnd > 0 && contentEnd > videoEnd + 0.3 && (
              <div
                style={{ left: videoEnd * pxPerSec }}
                className="pointer-events-none absolute top-6 bottom-0 border-l border-dashed border-[#F43F5E]/60 z-20"
              >
                <span className="absolute top-0.5 left-1 px-1 py-0.2 rounded bg-[#18111A]/90 border border-[#F43F5E]/40 text-[9px] font-mono text-[#FDA4AF] whitespace-nowrap">
                  Video end · +{formatDurationShort(contentEnd - videoEnd)}
                </span>
              </div>
            )}

            {/* Playhead Needle */}
            <div
              style={{ left: currentTime * pxPerSec }}
              className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-[#14B8A6] z-30"
            >
              <div className="w-2.5 h-2.5 bg-[#14B8A6] rotate-45 -ml-[4px] -mt-1 rounded-[1px]" />
            </div>
          </div>
        </div>
      </div>

      {/* Right-click context menu for Copy / Paste / Playhead Jump */}
      {ctxMenu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-50 w-48 rounded-lg bg-[#151821] border border-[#2C3346] shadow-2xl py-1 text-[12px] text-[#E2E8F0]"
        >
          <button
            onClick={() => {
              onSeek(ctxMenu.time, true);
              setCtxMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[#1E2433] text-left"
          >
            <Play className="w-3.5 h-3.5 text-[#14B8A6]" />
            Play from {formatDurationShort(ctxMenu.time)}
          </button>

          {ctxMenu.item && (
            <>
              <button
                onClick={() => {
                  onCopySelected();
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-[#1E2433] text-left"
              >
                <span className="flex items-center gap-2">
                  <ClipboardCopy className="w-3.5 h-3.5 text-[#CBD5E1]" />
                  Copy
                </span>
                <span className="text-[10px] font-mono text-[#64748B]">Ctrl+C</span>
              </button>
              <button
                onClick={() => {
                  onDuplicateSelected();
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[#1E2433] text-left"
              >
                <Copy className="w-3.5 h-3.5 text-[#CBD5E1]" />
                Duplicate
              </button>
            </>
          )}

          <button
            disabled={!canPaste}
            onClick={() => {
              onPasteAtTime(ctxMenu.time);
              setCtxMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-[#1E2433] disabled:opacity-40 text-left"
          >
            <span className="flex items-center gap-2 truncate">
              <ClipboardPaste className="w-3.5 h-3.5 text-[#2DD4BF] shrink-0" />
              <span className="truncate">
                Paste {formatDurationShort(ctxMenu.time)}
              </span>
            </span>
            <span className="text-[10px] font-mono text-[#64748B] shrink-0">Ctrl+V</span>
          </button>

          {ctxMenu.item && (
            <>
              <div className="my-1 border-t border-[#242A3A]" />
              <button
                onClick={() => {
                  onDeleteSelected();
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-[#FCA5A5] hover:bg-[#4C1D24]/60 text-left"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
