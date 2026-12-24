import { useState } from "react";
import { Download, Loader2, RotateCcw } from "lucide-react";
import { AudioEnhancement } from "../types/editor";
import {
  DEFAULT_VOICE_FX,
  VOICE_FX_PRESETS,
  renderCleanedAudioWav,
} from "../lib/voiceFx";

interface VoiceFxControlsProps {
  value: AudioEnhancement | undefined;
  onChange: (next: AudioEnhancement) => void;
  audioUrl?: string;
  trimStart?: number;
  trimEnd?: number;
  labelName?: string;
  isMusic?: boolean;
  onNotify?: (msg: string, tone?: "ok" | "error") => void;
}

export default function VoiceFxControls({
  value,
  onChange,
  audioUrl,
  trimStart = 0,
  trimEnd,
  labelName = "cleaned-voice",
  isMusic = false,
  onNotify,
}: VoiceFxControlsProps) {
  const fx: AudioEnhancement = value || DEFAULT_VOICE_FX;
  const [exportingWav, setExportingWav] = useState(false);

  const patch = (partial: Partial<AudioEnhancement>) => {
    onChange({ ...fx, ...partial });
  };

  const handleDownloadCleaned = async () => {
    if (!audioUrl) return;
    setExportingWav(true);
    try {
      const wav = await renderCleanedAudioWav(audioUrl, fx, trimStart, trimEnd);
      const url = URL.createObjectURL(wav);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${labelName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "voice"}-clean.wav`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify?.("Downloaded cleaned WAV audio");
    } catch {
      onNotify?.("Could not render cleaned audio (file may be too large or unsupported)", "error");
    } finally {
      setExportingWav(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-[#20242E] pt-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-[#FDE68A]">
          Voice Edit & Noise Cancel
        </span>
        <button
          onClick={() => onChange({ ...DEFAULT_VOICE_FX })}
          className="text-[10px] text-[#64748B] hover:text-[#14B8A6] flex items-center gap-1"
          title="Reset voice effects"
        >
          <RotateCcw className="w-3 h-3" />
          Reset
        </button>
      </div>

      {/* One-click Presets */}
      <div className="grid grid-cols-3 gap-1">
        {VOICE_FX_PRESETS.map((p) => {
          const active = fx.preset === p.id;
          return (
            <button
              key={p.id}
              onClick={() => onChange({ ...p.settings })}
              title={p.summary}
              className={`px-1.5 py-1.5 rounded-md text-[10px] font-semibold border truncate transition-colors ${
                active
                  ? "border-[#F59E0B] bg-[#F59E0B]/20 text-[#FDE68A]"
                  : "border-[#262A36] bg-[#161922] text-[#94A3B8] hover:text-white"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* DSP Sliders */}
      <div className="space-y-2">
        {(
          [
            {
              key: "noiseReduction",
              label: "Noise Cancellation",
              min: 0,
              max: 100,
              step: 1,
              suffix: "%",
            },
            {
              key: "voiceIsolation",
              label: "Voice Isolation",
              min: 0,
              max: 100,
              step: 1,
              suffix: "%",
            },
            {
              key: "deEsser",
              label: "De-Esser (Harsh S)",
              min: 0,
              max: 100,
              step: 1,
              suffix: "%",
            },
            {
              key: "compressor",
              label: "Leveler / Compressor",
              min: 0,
              max: 100,
              step: 1,
              suffix: "%",
            },
            {
              key: "pitchShift",
              label: "Voice Pitch",
              min: -6,
              max: 6,
              step: 1,
              suffix: " st",
            },
            {
              key: "echoAmount",
              label: "Room Echo",
              min: 0,
              max: 100,
              step: 1,
              suffix: "%",
            },
          ] as const
        ).map((ctrl) => (
          <div key={ctrl.key}>
            <div className="flex justify-between text-[11px] mb-0.5">
              <span className="text-[#94A3B8]">{ctrl.label}</span>
              <span className="font-mono tabular-nums text-[#E2E8F0]">
                {ctrl.key === "pitchShift" && fx[ctrl.key] > 0 ? "+" : ""}
                {fx[ctrl.key]}
                {ctrl.suffix}
              </span>
            </div>
            <input
              type="range"
              min={ctrl.min}
              max={ctrl.max}
              step={ctrl.step}
              value={fx[ctrl.key]}
              onChange={(e) => patch({ [ctrl.key]: Number(e.target.value) })}
              className="w-full studio-slider"
            />
          </div>
        ))}
      </div>

      {!isMusic && (
        <label className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-[#161922] border border-[#242833] cursor-pointer">
          <span className="text-[11px] text-[#CBD5E1] font-medium">
            Auto-duck music during voice
          </span>
          <input
            type="checkbox"
            checked={fx.autoDuckMusic}
            onChange={(e) => patch({ autoDuckMusic: e.target.checked })}
            className="w-3.5 h-3.5 accent-[#F59E0B]"
          />
        </label>
      )}

      {audioUrl && (
        <button
          disabled={exportingWav}
          onClick={handleDownloadCleaned}
          className="w-full py-1.5 px-2.5 rounded-lg bg-[#1C212E] hover:bg-[#252B3B] border border-[#2D3446] text-[11px] font-semibold text-[#FDE68A] flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          {exportingWav ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Download className="w-3 h-3" />
          )}
          Download Cleaned WAV
        </button>
      )}
    </div>
  );
}
