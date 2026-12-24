import { RotateCcw, Trash2 } from "lucide-react";
import {
  ANIMATION_OPTIONS,
  CAPTION_PRESETS,
  DEFAULT_FILTERS,
  TRANSITION_OPTIONS,
} from "../data/presets";
import {
  AudioClip,
  CaptionStylePreset,
  EditorProject,
  MediaAsset,
  MotionPreset,
  StickerOverlay,
  TextAnimation,
  TextOverlay,
  TimelineClip,
  TransitionType,
} from "../types/editor";
import VoiceFxControls from "./VoiceFxControls";

interface InspectorPanelProps {
  project: EditorProject;
  assets: Map<string, MediaAsset>;
  selectedClip: TimelineClip | null;
  selectedText: TextOverlay | null;
  selectedAudio: AudioClip | null;
  selectedSticker: StickerOverlay | null;
  onUpdateClip: (id: string, patch: Partial<TimelineClip>) => void;
  onUpdateText: (id: string, patch: Partial<TextOverlay>) => void;
  onUpdateAudio: (id: string, patch: Partial<AudioClip>) => void;
  onUpdateSticker: (id: string, patch: Partial<StickerOverlay>) => void;
  onDeleteSelected: () => void;
  onUpdateProject: (patch: Partial<EditorProject>) => void;
  onNotify?: (msg: string, tone?: "ok" | "error") => void;
}

export default function InspectorPanel({
  project,
  assets,
  selectedClip,
  selectedText,
  selectedAudio,
  selectedSticker,
  onUpdateClip,
  onUpdateText,
  onUpdateAudio,
  onUpdateSticker,
  onDeleteSelected,
  onUpdateProject,
  onNotify,
}: InspectorPanelProps) {
  return (
    <aside className="hidden lg:flex w-[274px] shrink-0 flex-col bg-[#12141A] border-l border-[#242833] h-full overflow-hidden">
      <div className="h-11 px-4 flex items-center justify-between border-b border-[#20242E] shrink-0">
        <h2 className="text-[13px] font-semibold text-[#F1F5F9]">
          {selectedClip
            ? "Clip Inspector"
            : selectedText
            ? "Text & Animation"
            : selectedSticker
            ? "GIF & Sticker"
            : selectedAudio
            ? "Audio Inspector"
            : "Canvas Settings"}
        </h2>
        {(selectedClip || selectedText || selectedAudio || selectedSticker) && (
          <button
            onClick={onDeleteSelected}
            className="p-1.5 rounded text-[#94A3B8] hover:text-[#F87171] hover:bg-[#DC2626]/15 transition-colors"
            title="Delete selected item"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* VIDEO / IMAGE CLIP */}
        {selectedClip && (
          <>
            <div>
              <p className="text-[12px] font-semibold text-white truncate">
                {selectedClip.name}
              </p>
              <p className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
                In {selectedClip.trimStart.toFixed(1)}s · Out{" "}
                {selectedClip.trimEnd.toFixed(1)}s ·{" "}
                {((selectedClip.trimEnd - selectedClip.trimStart) / selectedClip.speed).toFixed(1)}s
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Framing</span>
                <select
                  value={selectedClip.fit}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      fit: e.target.value as "cover" | "contain",
                    })
                  }
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] text-white outline-none"
                >
                  <option value="cover">Fill (Cover)</option>
                  <option value="contain">Fit (Contain)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Motion</span>
                <select
                  value={selectedClip.motion}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      motion: e.target.value as MotionPreset,
                    })
                  }
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] text-white outline-none"
                >
                  <option value="none">Static</option>
                  <option value="ken-burns-in">Slow Zoom In</option>
                  <option value="ken-burns-out">Slow Zoom Out</option>
                  <option value="pan-right">Smooth Pan</option>
                </select>
              </label>
            </div>

            <div className="space-y-2 border-t border-[#20242E] pt-3">
              <div className="flex justify-between text-[11px]">
                <span className="text-[#94A3B8]">Speed</span>
                <span className="font-mono tabular-nums text-white">
                  {selectedClip.speed.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.05}
                value={selectedClip.speed}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, { speed: Number(e.target.value) })
                }
                className="w-full studio-slider"
              />
            </div>

            <div className="space-y-2 border-t border-[#20242E] pt-3">
              <span className="text-[11px] text-[#94A3B8] block">Transition In</span>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={selectedClip.transitionIn}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      transitionIn: e.target.value as TransitionType,
                    })
                  }
                  className="rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] text-white outline-none"
                >
                  {TRANSITION_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0.15}
                  max={1.5}
                  step={0.05}
                  value={selectedClip.transitionDuration}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      transitionDuration: Math.max(0.15, Math.min(1.5, Number(e.target.value) || 0.45)),
                    })
                  }
                  className="rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] font-mono tabular-nums text-white outline-none"
                />
              </div>
            </div>

            {/* Color Adjustments */}
            <div className="space-y-2.5 border-t border-[#20242E] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#CBD5E1]">
                  Color & Filter Grade
                </span>
                <button
                  onClick={() =>
                    onUpdateClip(selectedClip.id, { filters: { ...DEFAULT_FILTERS } })
                  }
                  className="text-[10px] text-[#64748B] hover:text-[#14B8A6] flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>

              {(
                [
                  { key: "brightness", label: "Brightness", min: 60, max: 140, unit: "%" },
                  { key: "contrast", label: "Contrast", min: 60, max: 150, unit: "%" },
                  { key: "saturation", label: "Saturation", min: 0, max: 180, unit: "%" },
                  { key: "warmth", label: "Warmth", min: -40, max: 40, unit: "" },
                  { key: "vignette", label: "Vignette", min: 0, max: 100, unit: "%" },
                  { key: "blur", label: "Soft Blur", min: 0, max: 8, unit: "px" },
                ] as const
              ).map((ctrl) => (
                <div key={ctrl.key}>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-[#94A3B8]">{ctrl.label}</span>
                    <span className="font-mono tabular-nums text-[#E2E8F0]">
                      {selectedClip.filters[ctrl.key]}
                      {ctrl.unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={ctrl.min}
                    max={ctrl.max}
                    step={1}
                    value={selectedClip.filters[ctrl.key]}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, {
                        filters: {
                          ...selectedClip.filters,
                          [ctrl.key]: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full studio-slider"
                  />
                </div>
              ))}
            </div>

            {selectedClip.kind === "video" && (
              <VoiceFxControls
                value={selectedClip.voiceFx}
                onChange={(voiceFx) => onUpdateClip(selectedClip.id, { voiceFx })}
                labelName={selectedClip.name}
                onNotify={onNotify}
              />
            )}
          </>
        )}

        {/* TEXT / CAPTION */}
        {selectedText && (
          <>
            <label className="space-y-1 block">
              <span className="text-[11px] text-[#94A3B8]">Caption Text</span>
              <textarea
                rows={3}
                value={selectedText.text}
                onChange={(e) =>
                  onUpdateText(selectedText.id, { text: e.target.value })
                }
                className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] focus:border-[#8B5CF6] px-2.5 py-2 text-[12px] text-white outline-none resize-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Animation</span>
                <select
                  value={selectedText.animation}
                  onChange={(e) =>
                    onUpdateText(selectedText.id, {
                      animation: e.target.value as TextAnimation,
                    })
                  }
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] text-white outline-none"
                >
                  {ANIMATION_OPTIONS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Style Preset</span>
                <select
                  value={selectedText.stylePreset}
                  onChange={(e) => {
                    const key = e.target.value as CaptionStylePreset;
                    const p = CAPTION_PRESETS[key];
                    onUpdateText(selectedText.id, {
                      stylePreset: key,
                      color: p.color,
                      highlightColor: p.highlightColor,
                      bgColor: p.bgColor,
                      bgOpacity: p.bgOpacity,
                      fontWeight: p.fontWeight,
                      fontSize: p.fontSize,
                    });
                  }}
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] text-white outline-none"
                >
                  {(Object.keys(CAPTION_PRESETS) as CaptionStylePreset[]).map((k) => (
                    <option key={k} value={k}>
                      {CAPTION_PRESETS[k].label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-2.5 border-t border-[#20242E] pt-3">
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#94A3B8]">Font Size</span>
                  <span className="font-mono tabular-nums text-white">
                    {selectedText.fontSize}px
                  </span>
                </div>
                <input
                  type="range"
                  min={24}
                  max={110}
                  value={selectedText.fontSize}
                  onChange={(e) =>
                    onUpdateText(selectedText.id, { fontSize: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#94A3B8]">Vertical Position</span>
                  <span className="font-mono tabular-nums text-white">
                    {selectedText.y}%
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={92}
                  value={selectedText.y}
                  onChange={(e) =>
                    onUpdateText(selectedText.id, { y: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#94A3B8]">Background Box Opacity</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(selectedText.bgOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={selectedText.bgOpacity}
                  onChange={(e) =>
                    onUpdateText(selectedText.id, { bgOpacity: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 border-t border-[#20242E] pt-3">
              <label className="space-y-1">
                <span className="text-[10px] text-[#94A3B8]">Text</span>
                <input
                  type="color"
                  value={selectedText.color}
                  onChange={(e) =>
                    onUpdateText(selectedText.id, { color: e.target.value })
                  }
                  className="w-full h-8 rounded bg-[#0D0E12] border border-[#262A36] p-0.5 cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-[#94A3B8]">Highlight</span>
                <input
                  type="color"
                  value={selectedText.highlightColor}
                  onChange={(e) =>
                    onUpdateText(selectedText.id, { highlightColor: e.target.value })
                  }
                  className="w-full h-8 rounded bg-[#0D0E12] border border-[#262A36] p-0.5 cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-[#94A3B8]">Box</span>
                <input
                  type="color"
                  value={selectedText.bgColor}
                  onChange={(e) =>
                    onUpdateText(selectedText.id, { bgColor: e.target.value })
                  }
                  className="w-full h-8 rounded bg-[#0D0E12] border border-[#262A36] p-0.5 cursor-pointer"
                />
              </label>
            </div>

            <label className="flex items-center justify-between gap-2 rounded-lg bg-[#0D0E12] border border-[#242938] px-3 py-2 cursor-pointer select-none">
              <span className="text-[11px] font-medium text-[#E2E8F0]">
                Highlight Spoken Word (Karaoke)
              </span>
              <input
                type="checkbox"
                checked={selectedText.animation === "karaoke" || Boolean(selectedText.wordHighlight)}
                onChange={(e) =>
                  onUpdateText(selectedText.id, {
                    wordHighlight: e.target.checked,
                    animation: e.target.checked ? "karaoke" : "fade",
                  })
                }
                className="accent-[#14B8A6] w-4 h-4"
              />
            </label>

            <div className="grid grid-cols-2 gap-2 border-t border-[#20242E] pt-3">
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Start (s)</span>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={Number(selectedText.startTime.toFixed(1))}
                  onChange={(e) =>
                    onUpdateText(selectedText.id, {
                      startTime: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] font-mono tabular-nums text-white outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Duration (s)</span>
                <input
                  type="number"
                  min={0.4}
                  step={0.1}
                  value={Number(selectedText.duration.toFixed(1))}
                  onChange={(e) =>
                    onUpdateText(selectedText.id, {
                      duration: Math.max(0.4, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] font-mono tabular-nums text-white outline-none"
                />
              </label>
            </div>
          </>
        )}

        {/* AUDIO CLIP */}
        {selectedAudio && (
          <>
            <div>
              <p className="text-[12px] font-semibold text-white truncate">
                {selectedAudio.name}
              </p>
              <p className="text-[11px] text-[#64748B] capitalize mt-0.5">
                {selectedAudio.track} track
              </p>
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#94A3B8]">Volume</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(selectedAudio.volume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={selectedAudio.volume}
                  onChange={(e) =>
                    onUpdateAudio(selectedAudio.id, { volume: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#94A3B8]">Fade In</span>
                  <span className="font-mono tabular-nums text-white">
                    {selectedAudio.fadeIn.toFixed(1)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={0.1}
                  value={selectedAudio.fadeIn}
                  onChange={(e) =>
                    onUpdateAudio(selectedAudio.id, { fadeIn: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#94A3B8]">Fade Out</span>
                  <span className="font-mono tabular-nums text-white">
                    {selectedAudio.fadeOut.toFixed(1)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={0.1}
                  value={selectedAudio.fadeOut}
                  onChange={(e) =>
                    onUpdateAudio(selectedAudio.id, { fadeOut: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-[#20242E] pt-3">
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Start (s)</span>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={Number(selectedAudio.startTime.toFixed(1))}
                  onChange={(e) =>
                    onUpdateAudio(selectedAudio.id, {
                      startTime: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] font-mono tabular-nums text-white outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Trim Out (s)</span>
                <input
                  type="number"
                  min={0.5}
                  max={selectedAudio.sourceDuration}
                  step={0.1}
                  value={Number(selectedAudio.trimEnd.toFixed(1))}
                  onChange={(e) =>
                    onUpdateAudio(selectedAudio.id, {
                      trimEnd: Math.max(
                        selectedAudio.trimStart + 0.5,
                        Math.min(selectedAudio.sourceDuration, Number(e.target.value) || 1)
                      ),
                    })
                  }
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] font-mono tabular-nums text-white outline-none"
                />
              </label>
            </div>

            <VoiceFxControls
              value={selectedAudio.voiceFx}
              onChange={(voiceFx) => onUpdateAudio(selectedAudio.id, { voiceFx })}
              audioUrl={assets.get(selectedAudio.assetId)?.url}
              trimStart={selectedAudio.trimStart}
              trimEnd={selectedAudio.trimEnd}
              labelName={selectedAudio.name}
              isMusic={selectedAudio.track === "music"}
              onNotify={onNotify}
            />
          </>
        )}

        {/* STICKER / GIF / MEME */}
        {selectedSticker && (
          <>
            <div>
              <p className="text-[12px] font-semibold text-white truncate">
                {selectedSticker.label}
              </p>
              <p className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
                Start {selectedSticker.startTime.toFixed(1)}s · {selectedSticker.duration.toFixed(1)}s
              </p>
            </div>

            {selectedSticker.presetId !== "custom" && (
              <label className="space-y-1 block">
                <span className="text-[11px] text-[#94A3B8]">Custom Label</span>
                <input
                  value={selectedSticker.customText || ""}
                  onChange={(e) =>
                    onUpdateSticker(selectedSticker.id, { customText: e.target.value })
                  }
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] focus:border-[#F43F5E] px-2.5 py-1.5 text-[12px] text-white outline-none"
                />
              </label>
            )}

            <div className="space-y-2.5 border-t border-[#20242E] pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] text-[#64748B] leading-snug">
                  Drag, resize corners, or rotate directly on the preview screen.
                </p>
                <button
                  onClick={() => onUpdateSticker(selectedSticker.id, { x: 50, y: 50, rotation: 0 })}
                  className="shrink-0 px-2 py-1 rounded bg-[#191C25] hover:bg-[#232836] border border-[#2A2F3D] text-[10px] font-semibold text-[#E2E8F0]"
                >
                  Center
                </button>
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#94A3B8]">Scale</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(selectedSticker.scale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={3.5}
                  step={0.05}
                  value={selectedSticker.scale}
                  onChange={(e) =>
                    onUpdateSticker(selectedSticker.id, { scale: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#94A3B8]">Horizontal (X)</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(selectedSticker.x)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={0.5}
                  value={selectedSticker.x}
                  onChange={(e) =>
                    onUpdateSticker(selectedSticker.id, { x: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#94A3B8]">Vertical (Y)</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(selectedSticker.y)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={0.5}
                  value={selectedSticker.y}
                  onChange={(e) =>
                    onUpdateSticker(selectedSticker.id, { y: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#94A3B8]">Rotation</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(selectedSticker.rotation)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  value={selectedSticker.rotation}
                  onChange={(e) =>
                    onUpdateSticker(selectedSticker.id, { rotation: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-[#94A3B8]">Opacity</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(selectedSticker.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={selectedSticker.opacity}
                  onChange={(e) =>
                    onUpdateSticker(selectedSticker.id, { opacity: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-[#20242E] pt-3">
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Start (s)</span>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={Number(selectedSticker.startTime.toFixed(1))}
                  onChange={(e) =>
                    onUpdateSticker(selectedSticker.id, {
                      startTime: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] font-mono tabular-nums text-white outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8]">Duration (s)</span>
                <input
                  type="number"
                  min={0.4}
                  step={0.1}
                  value={Number(selectedSticker.duration.toFixed(1))}
                  onChange={(e) =>
                    onUpdateSticker(selectedSticker.id, {
                      duration: Math.max(0.4, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] font-mono tabular-nums text-white outline-none"
                />
              </label>
            </div>
            <button
              onClick={() => {
                const videoTotal = project.clips.reduce(
                  (sum, c) => sum + Math.max(0.5, (c.trimEnd - c.trimStart) / (c.speed || 1)),
                  0
                );
                onUpdateSticker(selectedSticker.id, {
                  startTime: 0,
                  duration: Math.max(1, Number(videoTotal.toFixed(2))),
                });
              }}
              className="w-full py-1.5 px-3 rounded-lg bg-[#191C25] hover:bg-[#232836] border border-[#2A2F3D] text-[11px] font-semibold text-[#FDA4AF] transition-colors"
            >
              Stretch GIF Across Full Video
            </button>
          </>
        )}

        {/* EMPTY / PROJECT SETTINGS */}
        {!selectedClip && !selectedText && !selectedAudio && !selectedSticker && (
          <div className="space-y-4">
            <p className="text-[12px] text-[#94A3B8] leading-relaxed">
              Select a clip, caption, or audio track on the timeline to adjust its properties.
            </p>

            <div className="space-y-2 border-t border-[#20242E] pt-3">
              <span className="text-[11px] font-medium text-[#94A3B8] block">
                Timeline Frame Rate
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {([24, 30, 60] as const).map((fps) => (
                  <button
                    key={fps}
                    onClick={() => onUpdateProject({ fps })}
                    className={`py-1.5 rounded-md font-mono tabular-nums text-[12px] border ${
                      project.fps === fps
                        ? "border-[#14B8A6] bg-[#14B8A6]/15 text-[#2DD4BF] font-semibold"
                        : "border-[#262A36] bg-[#161922] text-[#94A3B8]"
                    }`}
                  >
                    {fps}fps
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-[11px] font-medium text-[#94A3B8] block">
                Canvas Matte Color
              </span>
              <div className="flex items-center gap-2">
                {["#0D0E12", "#000000", "#111827", "#1F2937"].map((hex) => (
                  <button
                    key={hex}
                    onClick={() => onUpdateProject({ backgroundColor: hex })}
                    className={`w-7 h-7 rounded-md border ${
                      project.backgroundColor.toLowerCase() === hex.toLowerCase()
                        ? "border-[#14B8A6]"
                        : "border-[#303646]"
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            <div className="border-t border-[#20242E] pt-3 space-y-1.5 text-[11px] text-[#64748B]">
              <p className="text-[#94A3B8] font-medium">Keyboard Shortcuts</p>
              <div className="flex justify-between">
                <span>Play / Pause</span>
                <span className="font-mono text-[#CBD5E1]">Space</span>
              </div>
              <div className="flex justify-between">
                <span>Split at Playhead</span>
                <span className="font-mono text-[#CBD5E1]">S</span>
              </div>
              <div className="flex justify-between">
                <span>Delete Selected</span>
                <span className="font-mono text-[#CBD5E1]">Delete</span>
              </div>
              <div className="flex justify-between">
                <span>Undo / Redo</span>
                <span className="font-mono text-[#CBD5E1]">Ctrl+Z</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
