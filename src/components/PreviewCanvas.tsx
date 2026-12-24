import { useEffect, useRef, useState } from "react";
import {
  Grid,
  Maximize2,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { AspectRatio, EditorProject } from "../types/editor";
import { ASPECT_RATIO_DIMS } from "../data/presets";
import {
  MediaElementCache,
  getDimensionsForAspect,
  renderFrameToCanvas,
} from "../lib/canvasRenderer";
import { formatTimecode } from "../lib/storage";

interface PreviewCanvasProps {
  project: EditorProject;
  currentTime: number;
  totalDuration: number;
  isPlaying: boolean;
  loop: boolean;
  masterMuted: boolean;
  mediaCache: MediaElementCache;
  cacheVersion: number;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onToggleLoop: () => void;
  onToggleMute: () => void;
  onChangeAspectRatio: (ratio: AspectRatio) => void;
}

export default function PreviewCanvas({
  project,
  currentTime,
  totalDuration,
  isPlaying,
  loop,
  masterMuted,
  mediaCache,
  cacheVersion,
  onTogglePlay,
  onSeek,
  onToggleLoop,
  onToggleMute,
  onChangeAspectRatio,
}: PreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [showGuides, setShowGuides] = useState(false);

  const dims = getDimensionsForAspect(project.aspectRatio, 1280);
  const aspectMeta = ASPECT_RATIO_DIMS[project.aspectRatio];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderFrameToCanvas(ctx, project, currentTime, dims.width, dims.height, mediaCache, false);
  }, [project, currentTime, dims.width, dims.height, mediaCache, cacheVersion]);

  const handleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  };

  return (
    <section
      ref={containerRef}
      className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0A0B0F]"
    >
      {/* Main Monitor Viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-5 relative overflow-hidden">
        <div
          className="relative shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 ring-[#262A36] bg-[#0D0E12] overflow-hidden"
          style={{
            aspectRatio: `${aspectMeta.w} / ${aspectMeta.h}`,
            maxHeight: "100%",
            maxWidth: "100%",
            height: project.aspectRatio === "9:16" || project.aspectRatio === "4:5" ? "100%" : "auto",
            width: project.aspectRatio === "16:9" ? "100%" : "auto",
          }}
        >
          <canvas
            ref={canvasRef}
            onClick={onTogglePlay}
            className="w-full h-full block cursor-pointer"
          />

          {/* Optional social safe-zone guides */}
          {showGuides && (
            <div className="pointer-events-none absolute inset-0 border border-dashed border-[#14B8A6]/40">
              <div className="absolute inset-x-[8%] inset-y-[12%] border border-dashed border-white/25" />
              <div className="absolute bottom-[14%] inset-x-0 border-t border-dashed border-[#F59E0B]/40" />
            </div>
          )}

          {project.clips.length === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0D0E12]/90 text-center p-6">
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
