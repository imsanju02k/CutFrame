import { useEffect, useRef, useState } from "react";
import {
  Crosshair,
  Grid,
  Maximize2,
  Pause,
  Play,
  Repeat,
  RotateCw,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  AspectRatio,
  EditorProject,
  SelectedItem,
  StickerOverlay,
  TextOverlay,
} from "../types/editor";
import { ASPECT_RATIO_DIMS } from "../data/presets";
import {
  MediaElementCache,
  getDimensionsForAspect,
  renderFrameToCanvas,
} from "../lib/canvasRenderer";
import { getStickerPercentBox } from "../lib/stickerRenderer";
import { formatTimecode } from "../lib/storage";

interface PreviewCanvasProps {
  project: EditorProject;
  currentTime: number;
  currentTimeRef?: React.MutableRefObject<number>;
  totalDuration: number;
  isPlaying: boolean;
  loop: boolean;
  masterMuted: boolean;
  mediaCache: MediaElementCache;
  cacheVersion: number;
  selected: SelectedItem | null;
  onSelect: (item: SelectedItem | null) => void;
  onBeforeOverlayTransform: () => void;
  onUpdateSticker: (id: string, patch: Partial<StickerOverlay>) => void;
  onUpdateText: (id: string, patch: Partial<TextOverlay>) => void;
  onDeleteSelected: () => void;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onToggleLoop: () => void;
  onToggleMute: () => void;
  onChangeAspectRatio: (ratio: AspectRatio) => void;
}

type TransformMode = "move" | "resize" | "rotate";

interface ActiveDragState {
  kind: "sticker" | "text";
  id: string;
  mode: TransformMode;
  readout: string;
}

export default function PreviewCanvas({
  project,
  currentTime,
  currentTimeRef,
  totalDuration,
  isPlaying,
  loop,
  masterMuted,
  mediaCache,
  cacheVersion,
  selected,
  onSelect,
  onBeforeOverlayTransform,
  onUpdateSticker,
  onUpdateText,
  onDeleteSelected,
  onTogglePlay,
  onSeek,
  onToggleLoop,
  onToggleMute,
  onChangeAspectRatio,
}: PreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const [showGuides, setShowGuides] = useState(false);
  const [snapX, setSnapX] = useState(false);
  const [snapY, setSnapY] = useState(false);
  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);

  const dims = getDimensionsForAspect(project.aspectRatio, 1280);
  const aspectMeta = ASPECT_RATIO_DIMS[project.aspectRatio];

  // Render immediately when paused, seeking, editing, or resizing
  useEffect(() => {
    if (isPlaying) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;
    renderFrameToCanvas(ctx, project, currentTime, dims.width, dims.height, mediaCache, false, false);
  }, [isPlaying, project, currentTime, dims.width, dims.height, mediaCache, cacheVersion]);

  // Direct 60fps rAF canvas loop while playing — decoupled from React re-renders for VN/Premiere smoothness
  useEffect(() => {
    if (!isPlaying) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    let rafId = 0;
    const draw = () => {
      const t = currentTimeRef ? currentTimeRef.current : currentTime;
      renderFrameToCanvas(ctx, projectRef.current, t, dims.width, dims.height, mediaCache, false, true);
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, dims.width, dims.height, mediaCache, currentTimeRef]);

  const handleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  };

  // Active overlays visible at the current playhead timestamp
  const visibleStickers = (project.stickers || []).filter(
    (s) => currentTime >= s.startTime && currentTime <= s.startTime + s.duration
  );
  const visibleTexts = project.texts.filter(
    (t) => currentTime >= t.startTime && currentTime <= t.startTime + t.duration
  );

  const startStickerDrag = (
    e: React.PointerEvent<HTMLElement>,
    sticker: StickerOverlay,
    mode: TransformMode
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    onSelect({ type: "sticker", id: sticker.id });
    onBeforeOverlayTransform();

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startX = sticker.x;
    const startY = sticker.y;
    const startScale = sticker.scale || 1;
    const centerPxX = rect.left + (sticker.x / 100) * rect.width;
    const centerPxY = rect.top + (sticker.y / 100) * rect.height;
    const startDist = Math.max(
      18,
      Math.hypot(startClientX - centerPxX, startClientY - centerPxY)
    );
    const startAngleDeg =
      (Math.atan2(startClientY - centerPxY, startClientX - centerPxX) * 180) / Math.PI;
    const startRot = sticker.rotation || 0;

    setActiveDrag({
      kind: "sticker",
      id: sticker.id,
      mode,
      readout:
        mode === "move"
          ? `X ${Math.round(startX)}% · Y ${Math.round(startY)}%`
          : mode === "resize"
          ? `${Math.round(startScale * 100)}%`
          : `${Math.round(startRot)}°`,
    });

    const handleMove = (ev: PointerEvent) => {
      if (mode === "move") {
        let nextX = startX + ((ev.clientX - startClientX) / rect.width) * 100;
        let nextY = startY + ((ev.clientY - startClientY) / rect.height) * 100;
        nextX = Math.max(0, Math.min(100, nextX));
        nextY = Math.max(0, Math.min(100, nextY));

        const allowSnap = !ev.shiftKey;
        const nearCX = allowSnap && Math.abs(nextX - 50) < 2.2;
        const nearCY = allowSnap && Math.abs(nextY - 50) < 2.2;
        if (nearCX) nextX = 50;
        if (nearCY) nextY = 50;

        setSnapX(nearCX);
        setSnapY(nearCY);

        const rx = Math.round(nextX * 10) / 10;
        const ry = Math.round(nextY * 10) / 10;
        onUpdateSticker(sticker.id, { x: rx, y: ry });
        setActiveDrag({
          kind: "sticker",
          id: sticker.id,
          mode,
          readout: `X ${Math.round(rx)}% · Y ${Math.round(ry)}%`,
        });
      } else if (mode === "resize") {
        const curDist = Math.max(12, Math.hypot(ev.clientX - centerPxX, ev.clientY - centerPxY));
        const nextScale = Math.max(0.2, Math.min(3.5, startScale * (curDist / startDist)));
        const rounded = Math.round(nextScale * 100) / 100;
        onUpdateSticker(sticker.id, { scale: rounded });
        setActiveDrag({
          kind: "sticker",
          id: sticker.id,
          mode,
          readout: `${Math.round(rounded * 100)}%`,
        });
      } else {
        const curAngleDeg =
          (Math.atan2(ev.clientY - centerPxY, ev.clientX - centerPxX) * 180) / Math.PI;
        let nextRot = startRot + (curAngleDeg - startAngleDeg);
        // Normalize to -180..180
        while (nextRot > 180) nextRot -= 360;
        while (nextRot < -180) nextRot += 360;
        if (!ev.shiftKey && Math.abs(nextRot) < 4) nextRot = 0;
        const rounded = Math.round(nextRot);
        onUpdateSticker(sticker.id, { rotation: rounded });
        setActiveDrag({
          kind: "sticker",
          id: sticker.id,
          mode,
          readout: `${rounded}°`,
        });
      }
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      setSnapX(false);
      setSnapY(false);
      setActiveDrag(null);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  };

  const startTextDrag = (e: React.PointerEvent<HTMLElement>, overlay: TextOverlay) => {
    e.stopPropagation();
    e.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    onSelect({ type: "text", id: overlay.id });
    onBeforeOverlayTransform();

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startX = overlay.x;
    const startY = overlay.y;

    setActiveDrag({
      kind: "text",
      id: overlay.id,
      mode: "move",
      readout: `X ${Math.round(startX)}% · Y ${Math.round(startY)}%`,
    });

    const handleMove = (ev: PointerEvent) => {
      let nextX = startX + ((ev.clientX - startClientX) / rect.width) * 100;
      let nextY = startY + ((ev.clientY - startClientY) / rect.height) * 100;
      nextX = Math.max(4, Math.min(96, nextX));
      nextY = Math.max(6, Math.min(94, nextY));

      const allowSnap = !ev.shiftKey;
      const nearCX = allowSnap && Math.abs(nextX - 50) < 2.2;
      const nearCY = allowSnap && Math.abs(nextY - 50) < 2.2;
      if (nearCX) nextX = 50;
      if (nearCY) nextY = 50;

      setSnapX(nearCX);
      setSnapY(nearCY);

      const rx = Math.round(nextX * 10) / 10;
      const ry = Math.round(nextY * 10) / 10;
      onUpdateText(overlay.id, { x: rx, y: ry });
      setActiveDrag({
        kind: "text",
        id: overlay.id,
        mode: "move",
        readout: `X ${Math.round(rx)}% · Y ${Math.round(ry)}%`,
      });
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      setSnapX(false);
      setSnapY(false);
      setActiveDrag(null);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  };

  return (
    <section
      ref={containerRef}
      className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0A0B0F]"
    >
      {/* Main Monitor Viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-5 relative overflow-hidden">
        <div
          ref={stageRef}
          className="relative shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 ring-[#262A36] bg-[#0D0E12] select-none"
          style={{
            aspectRatio: `${aspectMeta.w} / ${aspectMeta.h}`,
            maxHeight: "100%",
            maxWidth: "100%",
            height: project.aspectRatio === "9:16" || project.aspectRatio === "4:5" ? "100%" : "auto",
            width: project.aspectRatio === "16:9" ? "100%" : "auto",
          }}
        >
          <div className="w-full h-full overflow-hidden">
            <canvas
              ref={canvasRef}
              onClick={onTogglePlay}
              className="w-full h-full block cursor-pointer"
            />
          </div>

          {/* Magnetic center snap lines shown while dragging overlays */}
          {snapX && (
            <div className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-px w-px bg-[#14B8A6] shadow-[0_0_8px_#14B8A6]" />
          )}
          {snapY && (
            <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-px h-px bg-[#14B8A6] shadow-[0_0_8px_#14B8A6]" />
          )}

          {/* Direct on-canvas drag & resize layer for active Captions */}
          {visibleTexts.map((overlay) => {
            const isSel = selected?.type === "text" && selected.id === overlay.id;
            const isDraggingThis = activeDrag?.kind === "text" && activeDrag.id === overlay.id;
            const estW = Math.min(84, Math.max(24, overlay.text.length * (overlay.fontSize / 128) * 2.2));
            const estH = Math.max(8, (overlay.fontSize / 1080) * 185);
            return (
              <div
                key={`drag-text-${overlay.id}`}
                onPointerDown={(e) => startTextDrag(e, overlay)}
                onClick={(e) => e.stopPropagation()}
                title="Drag to reposition caption anywhere on screen"
                className={`absolute touch-none cursor-grab active:cursor-grabbing rounded-md transition-colors ${
                  isSel
                    ? "ring-1 ring-[#8B5CF6] bg-[#8B5CF6]/[0.04]"
                    : "hover:ring-1 hover:ring-white/40"
                }`}
                style={{
                  left: `${overlay.x}%`,
                  top: `${overlay.y}%`,
                  width: `${estW}%`,
                  height: `${estH}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                {isDraggingThis && activeDrag && (
                  <div className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#0D0E12]/90 border border-[#8B5CF6]/70 text-[10px] font-mono tabular-nums text-white whitespace-nowrap shadow-lg">
                    {activeDrag.readout}
                  </div>
                )}
              </div>
            );
          })}

          {/* Direct on-canvas drag, resize & rotate layer for active GIFs / Stickers */}
          {visibleStickers.map((sticker) => {
            const isSel = selected?.type === "sticker" && selected.id === sticker.id;
            const isDraggingThis = activeDrag?.kind === "sticker" && activeDrag.id === sticker.id;
            const { widthPct, heightPct } = getStickerPercentBox(
              sticker,
              dims.width,
              dims.height,
              mediaCache
            );
            const showActionsBelow = sticker.y < 22;

            return (
              <div
                key={`drag-stk-${sticker.id}`}
                onPointerDown={(e) => startStickerDrag(e, sticker, "move")}
                onClick={(e) => e.stopPropagation()}
                title="Drag to move anywhere · Drag corners to resize · Drag top handle to rotate"
                className={`absolute touch-none cursor-grab active:cursor-grabbing rounded-lg transition-colors group ${
                  isSel
                    ? "ring-2 ring-[#14B8A6] shadow-[0_0_0_1px_rgba(13,14,18,0.85)]"
                    : "hover:ring-1 hover:ring-[#14B8A6]/75 hover:bg-[#14B8A6]/[0.05]"
                }`}
                style={{
                  left: `${sticker.x}%`,
                  top: `${sticker.y}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                  transform: `translate(-50%, -50%) rotate(${sticker.rotation || 0}deg)`,
                }}
              >
                {isSel && (
                  <>
                    {/* Corner resize handles */}
                    {(
                      [
                        { pos: "-top-2 -left-2 cursor-nwse-resize", id: "tl" },
                        { pos: "-top-2 -right-2 cursor-nesw-resize", id: "tr" },
                        { pos: "-bottom-2 -left-2 cursor-nesw-resize", id: "bl" },
                        { pos: "-bottom-2 -right-2 cursor-nwse-resize", id: "br" },
                      ] as const
                    ).map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        aria-label="Resize GIF"
                        onPointerDown={(e) => startStickerDrag(e, sticker, "resize")}
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute w-3.5 h-3.5 rounded-full bg-white border-2 border-[#14B8A6] shadow-md hover:scale-125 transition-transform touch-none ${h.pos}`}
                      />
                    ))}

                    {/* Top rotation handle */}
                    <div className="absolute -top-8 left-1/2 -translate-x-1/2 flex flex-col items-center">
                      <button
                        type="button"
                        aria-label="Rotate GIF"
                        title="Drag to rotate"
                        onPointerDown={(e) => startStickerDrag(e, sticker, "rotate")}
                        onClick={(e) => e.stopPropagation()}
                        className="w-5 h-5 rounded-full bg-[#12141A] border border-[#14B8A6] text-[#14B8A6] hover:bg-[#14B8A6] hover:text-[#041412] flex items-center justify-center shadow-md cursor-grab active:cursor-grabbing touch-none transition-colors"
                      >
                        <RotateCw className="w-2.5 h-2.5" />
                      </button>
                      <div className="w-px h-3 bg-[#14B8A6]/80 pointer-events-none" />
                    </div>

                    {/* Floating readout or quick toolbar */}
                    {isDraggingThis && activeDrag ? (
                      <div
                        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#0D0E12]/95 border border-[#14B8A6] text-[10px] font-mono tabular-nums text-white whitespace-nowrap shadow-xl ${
                          showActionsBelow ? "-bottom-8" : "-top-14"
                        }`}
                      >
                        {activeDrag.readout}
                      </div>
                    ) : (
                      <div
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute left-1/2 -translate-x-1/2 flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[#0D0E12]/92 border border-[#262A36] shadow-xl backdrop-blur-sm ${
                          showActionsBelow ? "-bottom-9" : "-top-16"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSticker(sticker.id, { x: 50, y: 50, rotation: 0 })
                          }
                          title="Center GIF"
                          className="p-1 rounded text-[#94A3B8] hover:text-[#14B8A6] hover:bg-[#1E222D]"
                        >
                          <Crosshair className="w-3 h-3" />
                        </button>
                        <span className="text-[9px] font-mono tabular-nums text-[#CBD5E1] px-1">
                          {Math.round(sticker.scale * 100)}%
                        </span>
                        <button
                          type="button"
                          onClick={onDeleteSelected}
                          title="Delete GIF"
                          className="p-1 rounded text-[#94A3B8] hover:text-[#F87171] hover:bg-[#1E222D]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}

          {/* Optional social safe-zone guides */}
          {showGuides && (
            <div className="pointer-events-none absolute inset-0 border border-dashed border-[#14B8A6]/40">
              <div className="absolute inset-x-[8%] inset-y-[12%] border border-dashed border-white/25" />
              <div className="absolute bottom-[14%] inset-x-0 border-t border-dashed border-[#F59E0B]/40" />
            </div>
          )}

          {project.clips.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#0D0E12]/90 text-center p-6">
              <p className="text-[14px] font-semibold text-white">Timeline is empty</p>
              <p className="text-[12px] text-[#64748B] mt-1">
                Add media from the left library or pick a creator template to start editing.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Transport Controls Bar */}
      <div className="h-[46px] shrink-0 px-4 bg-[#12141A] border-t border-[#242833] flex items-center justify-between gap-4 select-none">
        {/* Left: Timecode + Zero-watermark note */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="font-mono tabular-nums text-[12px] whitespace-nowrap">
            <span className="text-white font-semibold">{formatTimecode(currentTime)}</span>
            <span className="text-[#475569] mx-1.5">/</span>
            <span className="text-[#94A3B8]">{formatTimecode(totalDuration)}</span>
          </div>
          <span className="hidden xl:inline text-[11px] text-[#64748B] whitespace-nowrap">
            · Zero watermark
          </span>
        </div>

        {/* Center: Playback controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onSeek(Math.max(0, currentTime - 1))}
            className="p-1.5 rounded-md text-[#94A3B8] hover:text-white hover:bg-[#1E222D] transition-colors"
            title="Step back 1s"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            onClick={onTogglePlay}
            className="w-8 h-8 rounded-full bg-white hover:bg-[#E2E8F0] text-[#0D0E12] flex items-center justify-center transition-colors"
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            onClick={() => onSeek(Math.min(totalDuration, currentTime + 1))}
            className="p-1.5 rounded-md text-[#94A3B8] hover:text-white hover:bg-[#1E222D] transition-colors"
            title="Step forward 1s"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <button
            onClick={onToggleLoop}
            className={`p-1.5 rounded-md transition-colors ml-1 ${
              loop
                ? "text-[#14B8A6] bg-[#14B8A6]/15"
                : "text-[#64748B] hover:text-white hover:bg-[#1E222D]"
            }`}
            title="Loop playback"
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onToggleMute}
            className={`p-1.5 rounded-md transition-colors ${
              masterMuted
                ? "text-[#F87171] bg-[#DC2626]/15"
                : "text-[#94A3B8] hover:text-white hover:bg-[#1E222D]"
            }`}
            title={masterMuted ? "Unmute audio" : "Mute audio"}
          >
            {masterMuted ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* Right: Aspect ratio & framing tools */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-md bg-[#0D0E12] border border-[#242833]">
            {(["16:9", "9:16", "1:1", "4:5"] as AspectRatio[]).map((r) => (
              <button
                key={r}
                onClick={() => onChangeAspectRatio(r)}
                className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded transition-colors ${
                  project.aspectRatio === r
                    ? "bg-[#1E222D] text-[#14B8A6] font-semibold"
                    : "text-[#64748B] hover:text-white"
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowGuides((s) => !s)}
            className={`p-1.5 rounded-md transition-colors ${
              showGuides
                ? "text-[#14B8A6] bg-[#14B8A6]/15"
                : "text-[#64748B] hover:text-white hover:bg-[#1E222D]"
            }`}
            title="Toggle social safe-zone guides"
          >
            <Grid className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={handleFullscreen}
            className="p-1.5 rounded-md text-[#64748B] hover:text-white hover:bg-[#1E222D] transition-colors"
            title="Fullscreen preview"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
