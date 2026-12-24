import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Film,
  Mic,
  Music2,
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
  onSeek: (time: number) => void;
  onSplitAtPlayhead: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onMoveClip: (clipId: string, dir: -1 | 1) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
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
  onDuplicateSelected,
  onDeleteSelected,
  onUndo,
  onRedo,
  onMoveClip,
  onUpdateClip,
  onUpdateText,
  onUpdateAudio,
  onUpdateSticker,
}: TimelineProps) {
  const [pxPerSec, setPxPerSec] = useState(68);
  const trackAreaRef = useRef<HTMLDivElement>(null);
  const lastAutoFitRef = useRef<number>(0);

  const { slots } = computeTimelineLayout(project.clips);
  const displayDuration = Math.max(totalDuration + 4, 16);

  // Auto-fit timeline when a long video (e.g., 25+ min WebM) is imported so it doesn't stretch to 100,000px
  useEffect(() => {
    if (totalDuration > 90 && Math.abs(totalDuration - lastAutoFitRef.current) > 30) {
      lastAutoFitRef.current = totalDuration;
      const viewW = trackAreaRef.current?.clientWidth || 920;
      const fit = Math.max(0.4, Math.min(68, (viewW - 40) / Math.max(totalDuration, 1)));
      setPxPerSec(Number(fit.toFixed(2)));
    }
  }, [totalDuration]);

  const fitTimeline = () => {
    const viewW = trackAreaRef.current?.clientWidth || 920;
    const fit = Math.max(0.4, Math.min(140, (viewW - 40) / Math.max(displayDuration, 1)));
    setPxPerSec(Number(fit.toFixed(2)));
  };

  const trackWidth = Math.max(920, Math.round(displayDuration * pxPerSec));

  const seekFromClientX = (clientX: number) => {
    const el = trackAreaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft;
    const t = Math.max(0, Math.min(totalDuration + 2, x / pxPerSec));
    onSeek(t);
  };

  const startScrub = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
    const onMove = (ev: PointerEvent) => seekFromClientX(ev.clientX);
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
    side: "left" | "right"
  ) => {
    e.stopPropagation();
    const startX = e.clientX;
    const origStart = clip.trimStart;
    const origEnd = clip.trimEnd;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dt = (dx / pxPerSec) * (clip.speed || 1);
      if (side === "left") {
        const next = Math.max(0, Math.min(origEnd - 0.5, origStart + dt));
        onUpdateClip(clip.id, { trimStart: Number(next.toFixed(2)) });
      } else {
        const next = Math.max(
          origStart + 0.5,
          Math.min(clip.sourceDuration, origEnd + dt)
        );
        onUpdateClip(clip.id, { trimEnd: Number(next.toFixed(2)) });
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
    const startX = e.clientX;
    const origStart = txt.startTime;
    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / pxPerSec;
      onUpdateText(txt.id, { startTime: Math.max(0, Number((origStart + dt).toFixed(2))) });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startDragAudio = (e: React.PointerEvent, clip: AudioClip) => {
    e.stopPropagation();
    onSelect({ type: "audio", id: clip.id });
    const startX = e.clientX;
    const origStart = clip.startTime;
    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / pxPerSec;
      onUpdateAudio(clip.id, { startTime: Math.max(0, Number((origStart + dt).toFixed(2))) });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startDragSticker = (e: React.PointerEvent, stk: StickerOverlay) => {
    e.stopPropagation();
    onSelect({ type: "sticker", id: stk.id });
    const startX = e.clientX;
    const origStart = stk.startTime;
    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / pxPerSec;
      onUpdateSticker(stk.id, { startTime: Math.max(0, Number((origStart + dt).toFixed(2))) });
    };
    const onUp = () => {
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
            onClick={onDuplicateSelected}
            disabled={!selected}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium text-[#CBD5E1] hover:bg-[#202532] disabled:opacity-35 transition-colors"
            title="Duplicate selected"
          >
            <Copy className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Duplicate</span>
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

        {/* Zoom Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={fitTimeline}
            className="px-2 py-0.5 rounded text-[10px] font-semibold text-[#94A3B8] hover:text-white bg-[#1C2029] hover:bg-[#262B38] border border-[#2A2F3D]"
            title="Fit full timeline to view"
          >
            Fit
          </button>
          <button
            onClick={() => setPxPerSec((z) => Math.max(0.4, Number((z * 0.7).toFixed(2))))}
            className="p-1 text-[#94A3B8] hover:text-white"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={0.4}
            max={140}
            step={0.2}
            value={pxPerSec}
            onChange={(e) => setPxPerSec(Number(e.target.value))}
            className="w-24 studio-slider"
          />
          <button
            onClick={() => setPxPerSec((z) => Math.min(140, Number((z * 1.4).toFixed(2))))}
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

            {/* Stickers / GIF / Meme Track */}
            <div className="h-9 relative border-b border-[#1A1D26]">
              {(project.stickers || []).map((stk) => {
                const isSel = selected?.type === "sticker" && selected.id === stk.id;
                return (
                  <div
                    key={stk.id}
                    onPointerDown={(e) => startDragSticker(e, stk)}
                    style={{
                      left: stk.startTime * pxPerSec,
                      width: Math.max(44, stk.duration * pxPerSec),
                    }}
                    className={`absolute top-1 bottom-1 rounded-md px-2 flex items-center cursor-grab active:cursor-grabbing overflow-hidden ${
                      isSel
                        ? "bg-[#E11D48]/85 ring-2 ring-[#FDA4AF] text-white"
                        : "bg-[#BE123C]/45 hover:bg-[#BE123C]/65 border border-[#F43F5E]/55 text-[#FFE4E6]"
                    }`}
                  >
                    <span className="text-[11px] font-medium truncate">
                      {stk.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Text / Caption Track */}
            <div className="h-9 relative border-b border-[#1A1D26]">
              {project.texts.map((txt) => {
                const isSel = selected?.type === "text" && selected.id === txt.id;
                return (
                  <div
                    key={txt.id}
                    onPointerDown={(e) => startDragText(e, txt)}
                    style={{
                      left: txt.startTime * pxPerSec,
                      width: Math.max(38, txt.duration * pxPerSec),
                    }}
                    className={`absolute top-1.5 bottom-1.5 rounded-md px-2 flex items-center cursor-grab active:cursor-grabbing overflow-hidden transition-shadow ${
                      isSel
                        ? "bg-[#7C3AED]/85 ring-2 ring-[#C4B5FD] text-white"
                        : "bg-[#6D28D9]/45 hover:bg-[#6D28D9]/65 border border-[#8B5CF6]/50 text-[#EDE9FE]"
                    }`}
                  >
                    <span className="text-[11px] font-medium truncate">
                      {txt.text}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Video Track */}
            <div className="h-14 relative border-b border-[#1A1D26]">
              {slots.map(({ clip, start, duration }, idx) => {
                const isSel = selected?.type === "clip" && selected.id === clip.id;
                const asset = assets.get(clip.assetId);
                const width = Math.max(46, duration * pxPerSec - 2);
                return (
                  <div
                    key={clip.id}
                    onClick={() => onSelect({ type: "clip", id: clip.id })}
                    style={{
                      left: start * pxPerSec,
                      width,
                    }}
                    className={`group absolute top-1.5 bottom-1.5 rounded-lg overflow-hidden cursor-pointer bg-[#14302E] ${
                      isSel
                        ? "ring-2 ring-[#14B8A6] z-10"
                        : "border border-[#14B8A6]/45 hover:border-[#14B8A6]"
                    }`}
                  >
                    {/* Thumbnail background */}
                    {asset?.kind === "image" && asset.url && (
                      <img
                        src={asset.url}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover opacity-55"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />

                    {/* Label */}
                    <div className="relative z-10 h-full px-2.5 py-1 flex flex-col justify-between pointer-events-none">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-white truncate">
                          {clip.name}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-[#99F6E4] truncate">
                        {getClipDuration(clip).toFixed(1)}s
                        {clip.chromaKey.enabled ? " · Key" : ""}
                      </span>
                    </div>

                    {/* Reorder buttons when selected */}
                    {isSel && (
                      <div className="absolute top-1 right-3 z-20 flex items-center gap-0.5">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onMoveClip(clip.id, -1);
                          }}
                          disabled={idx === 0}
                          className="p-0.5 rounded bg-black/70 text-white hover:bg-[#14B8A6] hover:text-black disabled:opacity-30"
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
                          className="p-0.5 rounded bg-black/70 text-white hover:bg-[#14B8A6] hover:text-black disabled:opacity-30"
                          title="Move right"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {/* Left & Right trim handles */}
                    <div
                      onPointerDown={(e) => startTrimClip(e, clip, "left")}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-[#14B8A6] z-20"
                      title="Drag to trim start"
                    />
                    <div
                      onPointerDown={(e) => startTrimClip(e, clip, "right")}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-[#14B8A6] z-20"
                      title="Drag to trim end"
                    />
                  </div>
                );
              })}
            </div>

            {/* Voiceover Track */}
            <div className="h-11 relative border-b border-[#1A1D26]">
              {voiceovers.map((clip) => {
                const dur = Math.max(0.4, clip.trimEnd - clip.trimStart);
                const isSel = selected?.type === "audio" && selected.id === clip.id;
                const bars = clip.waveform || [];
                return (
                  <div
                    key={clip.id}
                    onPointerDown={(e) => startDragAudio(e, clip)}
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

            {/* Background Music Track */}
            <div className="h-11 relative">
              {musicClips.map((clip) => {
                const dur = Math.max(0.4, clip.trimEnd - clip.trimStart);
                const isSel = selected?.type === "audio" && selected.id === clip.id;
                const bars = clip.waveform || [];
                return (
                  <div
                    key={clip.id}
                    onPointerDown={(e) => startDragAudio(e, clip)}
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
    </section>
  );
}
