import { useRef, useState } from "react";
import {
  ArrowRightLeft,
  AudioLines,
  Captions,
  Film,
  Loader2,
  Mic,
  Music2,
  Plus,
  Scissors,
  SlidersHorizontal,
  SmilePlus,
  Square,
  Trash2,
  Type,
  Upload,
  Wand2,
  Layers,
} from "lucide-react";
import {
  BUILTIN_MUSIC_TRACKS,
  CAPTION_PRESETS,
  FILTER_PRESETS,
  STICKER_PRESETS,
  TRANSITION_OPTIONS,
  VOICEOVER_VOICES,
} from "../data/presets";
import {
  CaptionStylePreset,
  EditorProject,
  FilterSettings,
  MediaAsset,
  SidebarTab,
  SmartCutResult,
  StickerPresetId,
  TextOverlay,
  TimelineClip,
  TransitionType,
} from "../types/editor";
import { base64ToBlob, blobToBase64, extractWaveformPeaks, generateBuiltInMusicWav, getAudioDurationFromBlob } from "../lib/audioEngine";
import { computeTimelineLayout } from "../lib/canvasRenderer";
import { extractSpeechWavFromMedia } from "../lib/videoAudioExtract";
import { exportCaptionsSrt, formatBytes, formatDurationShort, formatTimecode, MAX_MEDIA_FILE_BYTES } from "../lib/storage";
import { parseApiResponse } from "../lib/api";

interface AssetSidebarProps {
  activeTab: SidebarTab;
  onChangeTab: (tab: SidebarTab) => void;
  project: EditorProject;
  allAssets: MediaAsset[];
  selectedClip: TimelineClip | null;
  playhead: number;
  onUploadMedia: (files: FileList | null) => Promise<void>;
  onAddClipFromAsset: (asset: MediaAsset) => void;
  onDeleteAsset: (assetId: string) => void;
  onClearCustomAssets: () => void;
  hiddenBuiltinCount: number;
  onRestoreBuiltinAssets: () => void;
  onAddAudioAssetAndClip: (
    blob: Blob,
    name: string,
    track: "music" | "voiceover",
    duration: number,
    waveform: number[],
    source: "local" | "generated" | "recorded",
    startTime?: number
  ) => Promise<void>;
  onAddText: (kind: "title" | "caption", preset: CaptionStylePreset, text?: string) => void;
  onReplaceCaptions: (
    captions: Array<{ text: string; start: number; end: number }>,
    preset: CaptionStylePreset,
    options?: { wordHighlight?: boolean; highlightColor?: string }
  ) => void;
  onAddSticker: (presetId: StickerPresetId) => void;
  onUploadCustomSticker: (files: FileList | null) => Promise<void>;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  onApplyTransitionAll: (transition: TransitionType) => void;
  onApplyFiltersAll: (filters: FilterSettings) => void;
  onApplySmartCut: (result: SmartCutResult) => void;
  onOpenConverter: (assetId?: string) => void;
  onNotify: (msg: string, tone?: "ok" | "error") => void;
}

const RAIL_ITEMS: Array<{ id: SidebarTab; label: string; icon: typeof Film }> = [
  { id: "media", label: "Media", icon: Film },
  { id: "audio", label: "Audio", icon: Music2 },
  { id: "text", label: "Captions", icon: Type },
  { id: "stickers", label: "GIFs", icon: SmilePlus },
  { id: "effects", label: "Effects", icon: SlidersHorizontal },
  { id: "chroma", label: "Green Key", icon: Layers },
  { id: "ai", label: "AI Cut", icon: Wand2 },
];

export default function AssetSidebar({
  activeTab,
  onChangeTab,
  project,
  allAssets,
  selectedClip,
  playhead,
  onUploadMedia,
  onAddClipFromAsset,
  onDeleteAsset,
  onClearCustomAssets,
  hiddenBuiltinCount,
  onRestoreBuiltinAssets,
  onAddAudioAssetAndClip,
  onAddText,
  onReplaceCaptions,
  onAddSticker,
  onUploadCustomSticker,
  onUpdateClip,
  onApplyTransitionAll,
  onApplyFiltersAll,
  onApplySmartCut,
  onOpenConverter,
  onNotify,
}: AssetSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);
  const stickerInputRef = useRef<HTMLInputElement>(null);
  const [stickerFilter, setStickerFilter] = useState<"all" | "cta" | "meme">("all");
  const [isDraggingMedia, setIsDraggingMedia] = useState(false);
  const [confirmClearMedia, setConfirmClearMedia] = useState(false);

  // Audio / Voiceover state
  const [generatingMusicId, setGeneratingMusicId] = useState<string | null>(null);
  const [voScript, setVoScript] = useState(
    "Welcome back to the studio. Today we are breaking down a full zero-watermark 4K editing workflow right inside the browser."
  );
  const [voVoice, setVoVoice] = useState("Kore");
  const [voStyle, setVoStyle] = useState("Clear, engaging tech creator");
  const [voLoading, setVoLoading] = useState(false);

  // Mic Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);

  // Auto-Captions state
  const [captionPreset, setCaptionPreset] = useState<CaptionStylePreset>("bold-creator");
  const [captionWordHighlight, setCaptionWordHighlight] = useState(true);
  const [captionHighlightColor, setCaptionHighlightColor] = useState("#FACC15");
  const [captionScript, setCaptionScript] = useState("");
  const [captionSourceAssetId, setCaptionSourceAssetId] = useState<string>("");
  const [captionLoading, setCaptionLoading] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  // AI Effects state
  const [effectPrompt, setEffectPrompt] = useState("");
  const [effectLoading, setEffectLoading] = useState(false);
  const [lastEffectNote, setLastEffectNote] = useState<string | null>(null);

  // AI Smart Cut state
  const [smartGoal, setSmartGoal] = useState("High-retention tech review with snappy pacing");
  const [smartTargetSec, setSmartTargetSec] = useState(12);
  const [smartLoading, setSmartLoading] = useState(false);
  const [smartResult, setSmartResult] = useState<SmartCutResult | null>(null);

  const visualAssets = allAssets.filter((a) => a.kind === "video" || a.kind === "image");
  const audioAssets = allAssets.filter((a) => a.kind === "audio");

  const handleAddBuiltInMusic = async (trackId: string, name: string, duration: number) => {
    setGeneratingMusicId(trackId);
    try {
      const result = await generateBuiltInMusicWav(trackId, duration);
      await onAddAudioAssetAndClip(
        result.blob,
        `${name} (Beat)`,
        "music",
        result.duration,
        result.waveform,
        "generated",
        0
      );
      onNotify(`Added "${name}" to music track`);
    } catch {
      onNotify("Could not synthesize background music track", "error");
    } finally {
      setGeneratingMusicId(null);
    }
  };

  const handleUploadAudioFile = async (files: FileList | null) => {
    if (!files || !files[0]) return;
    const file = files[0];
    if (file.size > MAX_MEDIA_FILE_BYTES) {
      onNotify("File exceeds the 5 GB limit.", "error");
      return;
    }
    try {
      const duration = await getAudioDurationFromBlob(file);
      const waveform = await extractWaveformPeaks(file, 64);
      await onAddAudioAssetAndClip(
        file,
        file.name.replace(/\.[^.]+$/, ""),
        "music",
        duration,
        waveform,
        "local",
        0
      );
      onNotify(
        file.size > 150 * 1024 * 1024
          ? `Loaded "${file.name}" (${formatBytes(file.size)}) in zero-copy session mode`
          : `Imported "${file.name}"`
      );
    } catch {
      onNotify("Could not import that audio file", "error");
    }
  };

  const handleGenerateVoiceover = async () => {
    if (!voScript.trim()) {
      onNotify("Enter a script for the voiceover first", "error");
      return;
    }
    setVoLoading(true);
    try {
      const resp = await fetch("/api/ai/voiceover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: voScript, voice: voVoice, style: voStyle }),
      });
      const data = await parseApiResponse<{ audioBase64: string; mimeType?: string; voice: string }>(resp);

      const blob = base64ToBlob(data.audioBase64, data.mimeType || "audio/wav");
      const duration = await getAudioDurationFromBlob(blob);
      const waveform = await extractWaveformPeaks(blob, 56);
      await onAddAudioAssetAndClip(
        blob,
        `Voiceover (${data.voice})`,
        "voiceover",
        duration,
        waveform,
        "generated",
        playhead
      );
      onNotify(`Generated AI voiceover with ${data.voice}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Voiceover failed", "error");
    } finally {
      setVoLoading(false);
    }
  };

  const toggleMicRecording = async () => {
    if (isRecording) {
      recorderRef.current?.stop();
      setIsRecording(false);
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      recChunksRef.current = [];
      const recStartPlayhead = playhead;
      setRecSeconds(0);

      mr.ondataavailable = (e) => {
        if (e.data.size > 0) recChunksRef.current.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recChunksRef.current, { type: mr.mimeType || "audio/webm" });
        const dur = await getAudioDurationFromBlob(blob);
        const peaks = await extractWaveformPeaks(blob, 48);
        await onAddAudioAssetAndClip(
          blob,
          `Mic Take ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
          "voiceover",
          dur,
          peaks,
          "recorded",
          recStartPlayhead
        );
        onNotify("Voiceover recording added to timeline");
      };

      recorderRef.current = mr;
      mr.start();
      setIsRecording(true);
      recTimerRef.current = window.setInterval(() => {
        setRecSeconds((s) => s + 1);
      }, 1000);
    } catch {
      onNotify("Microphone access denied or unavailable", "error");
    }
  };

  const buildLocalTimedCaptions = (
    rawText: string,
    totalDuration: number,
    startOffset = 0
  ): Array<{ text: string; start: number; end: number }> => {
    const words = rawText.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const chunkSize = 4;
    const chunks: string[] = [];
    for (let i = 0; i < words.length; i += chunkSize) {
      chunks.push(words.slice(i, i + chunkSize).join(" "));
    }
    const safeTotal = Math.max(chunks.length * 1.4, totalDuration);
    const totalWords = words.length;
    let cursor = startOffset;
    return chunks.map((chunk) => {
      const count = chunk.split(/\s+/).length;
      const dur = Math.max(1.1, (count / totalWords) * safeTotal);
      const start = Number(cursor.toFixed(2));
      const end = Number((cursor + dur).toFixed(2));
      cursor += dur;
      return { text: chunk, start, end };
    });
  };

  const toggleMicDictation = () => {
    if (isDictating) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsDictating(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };

    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      onNotify("Live mic dictation requires Chrome, Edge, or Safari.", "error");
      return;
    }

    try {
      const rec = new Rec();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = "en-US";
      const captured: string[] = [];

      rec.onresult = (ev) => {
        for (let i = 0; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal && r[0]?.transcript) {
            const phrase = r[0].transcript.trim();
            if (phrase && !captured.includes(phrase)) {
              captured.push(phrase);
              setCaptionScript(captured.join(" "));
            }
          }
        }
      };

      rec.onerror = () => {
        setIsDictating(false);
        onNotify("Mic dictation stopped.", "error");
      };

      rec.onend = () => {
        setIsDictating(false);
        if (captured.length > 0) {
          const totalDur = Math.max(
            4,
            project.clips.reduce((sum, c) => sum + (c.trimEnd - c.trimStart) / (c.speed || 1), 0)
          );
          const timed = buildLocalTimedCaptions(captured.join(" "), Math.min(totalDur, captured.length * 4), playhead);
          onReplaceCaptions(timed, captionPreset, {
            wordHighlight: captionWordHighlight,
            highlightColor: captionHighlightColor,
          });
          onNotify(`Added ${timed.length} spoken-word highlighted captions`);
        }
      };

      recognitionRef.current = rec;
      rec.start();
      setIsDictating(true);
      onNotify("Listening… speak now, then tap Stop to generate captions");
    } catch {
      onNotify("Could not start microphone dictation", "error");
    }
  };

  const handleGenerateCaptions = async (mode: "audio" | "script") => {
    setCaptionLoading(true);
    const captionOpts = {
      wordHighlight: captionWordHighlight,
      highlightColor: captionHighlightColor,
    };
    try {
      if (mode === "audio") {
        const videoSlots = computeTimelineLayout(project.clips).slots.filter(
          (s) => s.clip.kind === "video"
        );
        const rawSourceId =
          captionSourceAssetId ||
          (selectedClip?.kind === "video" ? `clip:${selectedClip.id}` : "") ||
          (videoSlots[0] ? `clip:${videoSlots[0].clip.id}` : "") ||
          audioAssets[0]?.id ||
          "";

        if (!rawSourceId) {
          throw new Error("Import a video with voice or add an audio clip first.");
        }

        let audioBlob: Blob;
        let mimeType = "audio/wav";
        let duration = 12;
        let startOffset = 0;
        let sourceLabel = "audio";
        let truncated = false;

        if (rawSourceId.startsWith("clip:")) {
          const clipId = rawSourceId.slice(5);
          const slot = videoSlots.find((s) => s.clip.id === clipId);
          const asset = slot ? allAssets.find((a) => a.id === slot.clip.assetId) : undefined;
          if (!slot || !asset?.url) {
            throw new Error("Selected video clip could not be loaded.");
          }
          onNotify(`Extracting voice track from "${slot.clip.name}"…`);
          const extracted = await extractSpeechWavFromMedia(
            asset.url,
            slot.clip.trimStart,
            slot.clip.trimEnd,
            asset.sizeBytes
          );
          audioBlob = extracted.blob;
          mimeType = extracted.mimeType;
          duration = extracted.duration;
          startOffset = slot.start;
          sourceLabel = slot.clip.name;
          truncated = extracted.truncated;
        } else {
          const asset = allAssets.find((a) => a.id === rawSourceId);
          if (!asset?.url) {
            throw new Error("Selected audio source could not be loaded.");
          }
          if (asset.kind === "video") {
            onNotify(`Extracting voice track from "${asset.name}"…`);
            const extracted = await extractSpeechWavFromMedia(
              asset.url,
              0,
              asset.duration,
              asset.sizeBytes
            );
            audioBlob = extracted.blob;
            mimeType = extracted.mimeType;
            duration = extracted.duration;
            truncated = extracted.truncated;
          } else {
            audioBlob = await fetch(asset.url).then((r) => r.blob());
            mimeType = audioBlob.type || asset.mimeType || "audio/wav";
            duration = asset.duration;
          }
          const matchingAudioClip = project.audioClips.find((c) => c.assetId === asset.id);
          startOffset = matchingAudioClip?.startTime || 0;
          sourceLabel = asset.name;
        }

        const b64 = await blobToBase64(audioBlob);
        const resp = await fetch("/api/ai/transcribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            audioBase64: b64,
            mimeType,
            duration,
            startOffset,
          }),
        });
        const data = await parseApiResponse<{
          captions?: Array<{ text: string; start: number; end: number }>;
        }>(resp);
        onReplaceCaptions(data.captions || [], captionPreset, captionOpts);
        onNotify(
          truncated
            ? `Generated ${(data.captions || []).length} captions from first 6 min of "${sourceLabel}"`
            : `Generated ${(data.captions || []).length} word-highlighted captions from "${sourceLabel}"`
        );
      } else {
        const text =
          captionScript.trim() ||
          project.texts.map((t: TextOverlay) => t.text).join(". ") ||
          voScript;
        const totalDur = Math.max(
          4,
          project.clips.reduce((sum, c) => sum + (c.trimEnd - c.trimStart) / (c.speed || 1), 0)
        );
        try {
          const resp = await fetch("/api/ai/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              scriptText: text,
              duration: totalDur,
              startOffset: 0,
            }),
          });
          const data = await parseApiResponse<{ captions?: Array<{ text: string; start: number; end: number }> }>(resp);
          onReplaceCaptions(data.captions || [], captionPreset, captionOpts);
          onNotify(`Timed ${(data.captions || []).length} highlighted captions across timeline`);
        } catch {
          // Graceful local chunking on static hosting (GitHub Pages) where /api isn't present
          const localTimed = buildLocalTimedCaptions(text, totalDur, 0);
          onReplaceCaptions(localTimed, captionPreset, captionOpts);
          onNotify(`Generated ${localTimed.length} word-highlighted captions locally`);
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Auto-captioning failed", "error");
    } finally {
      setCaptionLoading(false);
    }
  };

  const handleGenerateAiEffect = async () => {
    if (!effectPrompt.trim()) {
      onNotify("Describe the visual style you want first", "error");
      return;
    }
    setEffectLoading(true);
    try {
      const resp = await fetch("/api/ai/effects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: effectPrompt }),
      });
      const data = await parseApiResponse<{ presetName: string; rationale: string; filters: FilterSettings; transition?: TransitionType }>(resp);

      onApplyFiltersAll(data.filters);
      if (data.transition) onApplyTransitionAll(data.transition);
      setLastEffectNote(`${data.presetName}: ${data.rationale}`);
      onNotify(`Applied "${data.presetName}" across clips`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Effect generation failed", "error");
    } finally {
      setEffectLoading(false);
    }
  };

  const handleRunSmartCut = async () => {
    if (project.clips.length === 0) {
      onNotify("Add at least one clip to the timeline first", "error");
      return;
    }
    setSmartLoading(true);
    try {
      const resp = await fetch("/api/ai/smart-cut", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clips: project.clips.map((c) => ({
            id: c.id,
            name: c.name,
            type: c.kind,
            duration: c.sourceDuration,
            hasChromaKey: c.chromaKey.enabled,
          })),
          goal: smartGoal,
          aspectRatio: project.aspectRatio,
          targetDuration: smartTargetSec,
        }),
      });
      const data = await parseApiResponse<SmartCutResult>(resp);
      setSmartResult(data);
      onNotify("AI edit plan ready to review");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Smart cut failed", "error");
    } finally {
      setSmartLoading(false);
    }
  };

  return (
    <aside className="flex shrink-0 bg-[#12141A] border-r border-[#242833] h-full overflow-hidden">
      {/* Slim Left Tool Rail */}
      <div className="w-[64px] shrink-0 flex flex-col items-center py-2.5 gap-1 bg-[#0F1116] border-r border-[#20242E]">
        {RAIL_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => onChangeTab(id)}
              className={`w-[54px] py-2 rounded-lg flex flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B8A6] ${
                active
                  ? "bg-[#1C2029] text-[#14B8A6]"
                  : "text-[#7B8498] hover:text-[#E2E8F0] hover:bg-[#171A22]"
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
              <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                {label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tool Drawer Panel */}
      <div className="w-[292px] flex flex-col h-full overflow-hidden">
        <div className="h-11 px-4 flex items-center justify-between border-b border-[#20242E] shrink-0">
          <h2 className="text-[13px] font-semibold text-[#F1F5F9]">
            {activeTab === "media" && "Media Library"}
            {activeTab === "audio" && "Music & Voiceovers"}
            {activeTab === "text" && "Text & Auto-Captions"}
            {activeTab === "stickers" && "GIFs, CTAs & Memes"}
            {activeTab === "effects" && "Effects & Transitions"}
            {activeTab === "chroma" && "Green Screen Key"}
            {activeTab === "ai" && "AI Auto-Trim & Merge"}
          </h2>
          {activeTab === "media" && (
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => onOpenConverter()}
                className="text-[11px] font-semibold text-[#94A3B8] hover:text-white flex items-center gap-1"
                title="Convert MOV/WebM to MP4 or WAV"
              >
                <ArrowRightLeft className="w-3 h-3" />
                Convert
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="text-[11px] font-semibold text-[#14B8A6] hover:text-[#2DD4BF] flex items-center gap-1"
              >
                <Upload className="w-3 h-3" />
                Import
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {/* MEDIA TAB */}
          {activeTab === "media" && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*,image/*,audio/*,.mkv,.mov,.avi,.m4v,.ts,.mts,.flv,.wmv"
                multiple
                className="hidden"
                onChange={(e) => {
                  onUploadMedia(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingMedia(true);
                }}
                onDragLeave={() => setIsDraggingMedia(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingMedia(false);
                  if (e.dataTransfer.files?.length) {
                    onUploadMedia(e.dataTransfer.files);
                  }
                }}
                className={`w-full py-4 px-3 rounded-xl border border-dashed transition-colors flex flex-col items-center gap-1.5 text-center ${
                  isDraggingMedia
                    ? "border-[#14B8A6] bg-[#14B8A6]/15"
                    : "border-[#303646] hover:border-[#14B8A6] bg-[#161922] hover:bg-[#19202B]"
                }`}
              >
                <Upload className="w-4 h-4 text-[#14B8A6]" />
                <span className="text-[12px] font-semibold text-[#E2E8F0]">
                  Import or Drop Media (Up to 5 GB)
                </span>
                <span className="text-[11px] text-[#64748B]">
                  MP4, MOV, MKV, WebM, AVI, Audio · Zero-copy fast load
                </span>
              </button>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-medium text-[#94A3B8]">
                    Clips & Backdrop Assets
                  </span>
                  <div className="flex items-center gap-2">
                    {hiddenBuiltinCount > 0 && (
                      <button
                        onClick={onRestoreBuiltinAssets}
                        className="text-[10px] font-medium text-[#14B8A6] hover:text-[#2DD4BF] transition-colors"
                        title="Restore deleted built-in starter assets"
                      >
                        Restore ({hiddenBuiltinCount})
                      </button>
                    )}
                    {project.customAssets.length > 0 && (
                      confirmClearMedia ? (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              onClearCustomAssets();
                              setConfirmClearMedia(false);
                            }}
                            className="text-[10px] font-bold text-[#FECACA] bg-[#7F1D1D] hover:bg-[#991B1B] px-1.5 py-0.5 rounded"
                          >
                            Confirm
                          </button>
                          <button
                            onClick={() => setConfirmClearMedia(false)}
                            className="text-[10px] text-[#94A3B8] hover:text-white px-1 py-0.5"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setConfirmClearMedia(true)}
                          className="text-[10px] font-medium text-[#94A3B8] hover:text-[#F87171] transition-colors flex items-center gap-1"
                          title="Delete all uploaded media from library"
                        >
                          <Trash2 className="w-3 h-3" />
                          Clear
                        </button>
                      )
                    )}
                    <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
                      {visualAssets.length}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {visualAssets.map((asset) => (
                    <div
                      key={asset.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("application/x-cutframe-asset", asset.id);
                        e.dataTransfer.setData("text/plain", asset.id);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      title="Drag onto the timeline (front, middle, or back)"
                      className="group relative rounded-lg overflow-hidden bg-[#191C25] border border-[#262A36] hover:border-[#14B8A6]/70 transition-colors cursor-grab active:cursor-grabbing"
                    >
                      <div className="aspect-video w-full bg-[#0E1015] relative overflow-hidden">
                        {asset.kind === "image" && asset.url ? (
                          <img
                            src={asset.url}
                            alt={asset.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : asset.kind === "video" && asset.url ? (
                          <video
                            src={asset.url}
                            muted
                            playsInline
                            preload="metadata"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[#475569]">
                            <Film className="w-5 h-5" />
                          </div>
                        )}
                        <button
                          draggable={false}
                          onDragStart={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteAsset(asset.id);
                          }}
                          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-md bg-[#0F1218]/90 border border-[#334155] text-[#CBD5E1] hover:text-[#FECACA] hover:bg-[#7F1D1D] hover:border-[#DC2626] flex items-center justify-center shadow opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all"
                          title={`Delete "${asset.name}" from Media Library`}
                          aria-label={`Delete ${asset.name}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                        <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1">
                          {asset.kind === "video" && asset.source === "local" && (
                            <button
                              draggable={false}
                              onDragStart={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenConverter(asset.id);
                              }}
                              className="w-6 h-6 rounded-md bg-[#0F1218]/90 border border-[#334155] text-[#CBD5E1] hover:text-[#2DD4BF] hover:border-[#14B8A6] flex items-center justify-center shadow transition-colors"
                              title="Convert to MP4 / WebM / WAV"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            draggable={false}
                            onDragStart={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddClipFromAsset(asset);
                            }}
                            className="w-6 h-6 rounded-md bg-[#14B8A6] text-[#041412] flex items-center justify-center shadow opacity-90 group-hover:opacity-100 hover:bg-[#2DD4BF] transition-all"
                            title="Add to timeline"
                          >
                            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                          </button>
                        </div>
                      </div>
                      <div className="px-2 py-1.5">
                        <p className="text-[11px] font-medium text-[#E2E8F0] truncate">
                          {asset.name}
                        </p>
                        <p className="text-[10px] text-[#64748B] font-mono tabular-nums truncate">
                          {asset.category === "greenscreen" ? "Green Key" : asset.kind}
                          {" · "}
                          {formatDurationShort(asset.duration)}
                          {asset.sizeBytes ? ` · ${formatBytes(asset.sizeBytes)}` : ""}
                          {asset.isSessionOnly ? " · Session" : ""}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* AUDIO TAB */}
          {activeTab === "audio" && (
            <>
              <input
                ref={musicInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => {
                  handleUploadAudioFile(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                onClick={() => musicInputRef.current?.click()}
                className="w-full py-2.5 px-3 rounded-lg bg-[#191C25] hover:bg-[#212531] border border-[#2A2F3D] text-[12px] font-semibold text-[#E2E8F0] flex items-center justify-center gap-2 transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-[#10B981]" />
                Upload Custom Music
              </button>

              {/* Built-in Creator Music Loops */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-[#94A3B8]">
                  Built-In Creator Loops
                </span>
                <div className="space-y-1.5">
                  {BUILTIN_MUSIC_TRACKS.map((track) => {
                    const busy = generatingMusicId === track.id;
                    return (
                      <div
                        key={track.id}
                        className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#161922] border border-[#242833]"
                      >
                        <div className="min-w-0">
                          <p className="text-[12px] font-semibold text-[#E2E8F0] truncate">
                            {track.name}
                          </p>
                          <p className="text-[10px] text-[#64748B] truncate tabular-nums">
                            {track.mood} · {track.bpm} BPM · {track.duration}s
                          </p>
                        </div>
                        <button
                          disabled={busy}
                          onClick={() =>
                            handleAddBuiltInMusic(track.id, track.name, track.duration)
                          }
                          className="ml-2 px-2.5 py-1 rounded-md bg-[#10B981]/15 text-[#34D399] hover:bg-[#10B981]/25 text-[11px] font-semibold shrink-0 flex items-center gap-1 disabled:opacity-50"
                        >
                          {busy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Plus className="w-3 h-3" />
                          )}
                          Add
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-[#20242E] pt-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#94A3B8]">
                    Record Live Voiceover
                  </span>
                  {isRecording && (
                    <span className="text-[11px] font-mono tabular-nums text-[#F87171]">
                      REC {formatTimecode(recSeconds)}
                    </span>
                  )}
                </div>
                <button
                  onClick={toggleMicRecording}
                  className={`w-full py-2.5 px-3 rounded-lg text-[12px] font-semibold flex items-center justify-center gap-2 transition-colors ${
                    isRecording
                      ? "bg-[#DC2626] hover:bg-[#EF4444] text-white"
                      : "bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 text-[#FBBF24] border border-[#F59E0B]/30"
                  }`}
                >
                  {isRecording ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      Stop & Add Take
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      Record at Playhead ({formatTimecode(playhead)})
                    </>
                  )}
                </button>
              </div>

              {/* AI TTS Voiceover */}
              <div className="border-t border-[#20242E] pt-3.5 space-y-2.5">
                <span className="text-[11px] font-medium text-[#94A3B8] block">
                  AI Voiceover Studio
                </span>
                <textarea
                  rows={3}
                  value={voScript}
                  onChange={(e) => setVoScript(e.target.value)}
                  placeholder="Write the narration you want spoken..."
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] focus:border-[#14B8A6] px-2.5 py-2 text-[12px] text-[#E2E8F0] outline-none resize-none"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={voVoice}
                    onChange={(e) => setVoVoice(e.target.value)}
                    className="rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] text-[#E2E8F0] outline-none focus:border-[#14B8A6]"
                  >
                    {VOICEOVER_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                  <input
                    value={voStyle}
                    onChange={(e) => setVoStyle(e.target.value)}
                    placeholder="Tone style"
                    className="rounded-lg bg-[#0D0E12] border border-[#262A36] px-2 py-1.5 text-[12px] text-[#E2E8F0] outline-none focus:border-[#14B8A6]"
                  />
                </div>
                <button
                  disabled={voLoading}
                  onClick={handleGenerateVoiceover}
                  className="w-full py-2 px-3 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412] text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-60 transition-colors"
                >
                  {voLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <AudioLines className="w-3.5 h-3.5" />
                  )}
                  {voLoading ? "Generating WAV..." : "Generate Voiceover"}
                </button>
              </div>
            </>
          )}

          {/* TEXT & AUTO-CAPTIONS TAB */}
          {activeTab === "text" && (
            <>
              <div className="space-y-2">
                <span className="text-[11px] font-medium text-[#94A3B8]">
                  Caption Style Preset
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(CAPTION_PRESETS) as CaptionStylePreset[]).map((key) => {
                    const p = CAPTION_PRESETS[key];
                    const active = captionPreset === key;
                    return (
                      <button
                        key={key}
                        onClick={() => setCaptionPreset(key)}
                        className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                          active
                            ? "border-[#8B5CF6] bg-[#8B5CF6]/15 text-white"
                            : "border-[#262A36] bg-[#161922] text-[#94A3B8] hover:text-white"
                        }`}
                      >
                        <span
                          className="block text-[11px] font-bold truncate"
                          style={{ color: active ? p.highlightColor : undefined }}
                        >
                          {p.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => onAddText("title", captionPreset, "NEW TITLE CARD")}
                  className="py-2 px-3 rounded-lg bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 border border-[#8B5CF6]/30 text-[#C4B5FD] text-[12px] font-semibold flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Title
                </button>
                <button
                  onClick={() =>
                    onAddText("caption", captionPreset, "Tap to edit caption text")
                  }
                  className="py-2 px-3 rounded-lg bg-[#191C25] hover:bg-[#232836] border border-[#2A2F3D] text-[#E2E8F0] text-[12px] font-semibold flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Caption
                </button>
              </div>

              {/* Spoken-Word (Karaoke) Highlight controls */}
              <div className="rounded-xl bg-[#0F1218] border border-[#242A38] p-3 space-y-2.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                  <div>
                    <span className="text-[11px] font-semibold text-white block">
                      Highlight Spoken Word
                    </span>
                    <span className="text-[10px] text-[#64748B]">
                      Pops each word as it is spoken
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={captionWordHighlight}
                    onChange={(e) => setCaptionWordHighlight(e.target.checked)}
                    className="accent-[#14B8A6] w-4 h-4"
                  />
                </label>
                {captionWordHighlight && (
                  <div className="flex items-center gap-1.5 pt-0.5">
                    {["#FACC15", "#14B8A6", "#F43F5E", "#22C55E", "#A78BFA"].map((c) => (
                      <button
                        key={c}
                        onClick={() => setCaptionHighlightColor(c)}
                        style={{ backgroundColor: c }}
                        className={`w-6 h-6 rounded-md transition-transform ${
                          captionHighlightColor === c
                            ? "ring-2 ring-white scale-105"
                            : "opacity-75 hover:opacity-100"
                        }`}
                        title={`Highlight color ${c}`}
                      />
                    ))}
                    <input
                      type="color"
                      value={captionHighlightColor}
                      onChange={(e) => setCaptionHighlightColor(e.target.value)}
                      className="w-6 h-6 rounded bg-transparent border border-[#2E3446] cursor-pointer"
                      title="Custom highlight color"
                    />
                  </div>
                )}
              </div>

              {/* Live Mic Auto-Captions (works directly in browser + GitHub Pages) */}
              <button
                onClick={toggleMicDictation}
                className={`w-full py-2 px-3 rounded-lg text-[12px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  isDictating
                    ? "bg-[#DC2626] hover:bg-[#EF4444] text-white"
                    : "bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412]"
                }`}
              >
                {isDictating ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    Stop & Generate Captions
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5 stroke-[2.5]" />
                    Speak Live Auto-Captions
                  </>
                )}
              </button>

              <div className="border-t border-[#20242E] pt-3.5 space-y-2.5">
                <span className="text-[11px] font-medium text-[#94A3B8] block">
                  AI Auto-Captions from Video Voice / Audio
                </span>
                {(() => {
                  const videoSlots = computeTimelineLayout(project.clips).slots.filter(
                    (s) => s.clip.kind === "video"
                  );
                  const videoAssetsOnly = allAssets.filter((a) => a.kind === "video");
                  const hasSources =
                    videoSlots.length > 0 || videoAssetsOnly.length > 0 || audioAssets.length > 0;
                  const defaultVal =
                    (selectedClip?.kind === "video" ? `clip:${selectedClip.id}` : "") ||
                    (videoSlots[0] ? `clip:${videoSlots[0].clip.id}` : "") ||
                    audioAssets[0]?.id ||
                    videoAssetsOnly[0]?.id ||
                    "";

                  return hasSources ? (
                    <>
                      <select
                        value={captionSourceAssetId || defaultVal}
                        onChange={(e) => setCaptionSourceAssetId(e.target.value)}
                        className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] px-2.5 py-1.5 text-[12px] text-[#E2E8F0] outline-none"
                      >
                        {videoSlots.length > 0 && (
                          <optgroup label="Video Clips on Timeline">
                            {videoSlots.map((s) => (
                              <option key={`clip:${s.clip.id}`} value={`clip:${s.clip.id}`}>
                                Video Voice: {s.clip.name} ({formatDurationShort(s.duration)})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {audioAssets.length > 0 && (
                          <optgroup label="Audio & Voiceover Tracks">
                            {audioAssets.map((a) => (
                              <option key={a.id} value={a.id}>
                                Audio: {a.name} ({formatDurationShort(a.duration)})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {videoAssetsOnly.length > 0 && (
                          <optgroup label="Library Videos">
                            {videoAssetsOnly.map((a) => (
                              <option key={a.id} value={a.id}>
                                Library: {a.name} ({formatDurationShort(a.duration)})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                      <button
                        disabled={captionLoading}
                        onClick={() => handleGenerateCaptions("audio")}
                        className="w-full py-2 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#A78BFA] text-white text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                      >
                        {captionLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Captions className="w-3.5 h-3.5" />
                        )}
                        {captionLoading
                          ? "Extracting Voice & Captioning…"
                          : "Generate from Video Voice / Audio"}
                      </button>
                      <p className="text-[10px] text-[#64748B] leading-relaxed">
                        Extracts speech directly from your video clip (trimmed range, up to 6 min per run) and syncs highlighted captions to the timeline.
                      </p>
                    </>
                  ) : (
                    <p className="text-[11px] text-[#64748B] leading-relaxed">
                      Import a video with speech or generate a voiceover to transcribe it automatically into highlighted captions.
                    </p>
                  );
                })()}
              </div>

              <div className="border-t border-[#20242E] pt-3.5 space-y-2.5">
                <span className="text-[11px] font-medium text-[#94A3B8] block">
                  Auto-Time Captions from Script
                </span>
                <textarea
                  rows={3}
                  value={captionScript}
                  onChange={(e) => setCaptionScript(e.target.value)}
                  placeholder="Paste your hook or spoken script to auto-split into kinetic caption blocks..."
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] focus:border-[#8B5CF6] px-2.5 py-2 text-[12px] text-[#E2E8F0] outline-none resize-none"
                />
                <button
                  disabled={captionLoading}
                  onClick={() => handleGenerateCaptions("script")}
                  className="w-full py-2 px-3 rounded-lg bg-[#191C25] hover:bg-[#232836] border border-[#2E3446] text-[#E2E8F0] text-[12px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {captionLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Captions className="w-3.5 h-3.5 text-[#8B5CF6]" />
                  )}
                  Split & Sync Captions
                </button>
              </div>

              {project.texts.length > 0 && (
                <button
                  onClick={() => exportCaptionsSrt(project.texts, project.name)}
                  className="w-full py-2 px-3 rounded-lg bg-[#0D0E12] hover:bg-[#191C25] border border-[#262A36] text-[#94A3B8] hover:text-white text-[12px] font-medium transition-colors"
                >
                  Download Captions (.SRT)
                </button>
              )}
            </>
          )}

          {/* STICKERS / GIFs / MEMES TAB */}
          {activeTab === "stickers" && (
            <>
              <input
                ref={stickerInputRef}
                type="file"
                accept="image/gif,image/webp,image/png,image/*"
                className="hidden"
                onChange={(e) => {
                  onUploadCustomSticker(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                onClick={() => stickerInputRef.current?.click()}
                className="w-full py-2.5 px-3 rounded-lg bg-[#191C25] hover:bg-[#222736] border border-dashed border-[#343B4F] hover:border-[#F43F5E] text-[12px] font-semibold text-[#E2E8F0] flex items-center justify-center gap-2 transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-[#F43F5E]" />
                Upload Custom GIF / Meme
              </button>

              <div className="flex items-center gap-1 p-1 bg-[#0D0E12] border border-[#242833] rounded-lg">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "cta", label: "CTAs" },
                    { id: "meme", label: "Memes" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setStickerFilter(tab.id)}
                    className={`flex-1 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                      stickerFilter === tab.id
                        ? "bg-[#1E222D] text-white"
                        : "text-[#94A3B8] hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {STICKER_PRESETS.filter(
                  (s) => stickerFilter === "all" || s.category === stickerFilter
                ).map((stk) => (
                  <button
                    key={stk.id}
                    onClick={() => {
                      onAddSticker(stk.id);
                      onNotify(`Added "${stk.label}" at ${formatTimecode(playhead)}`);
                    }}
                    className="group relative rounded-xl p-2.5 border border-[#262A36] hover:border-[#F43F5E]/80 bg-[#141720] hover:bg-[#1A1F2C] transition-all text-left flex flex-col justify-between min-h-[82px]"
                  >
                    <div
                      className="rounded-md px-2 py-1.5 text-center font-extrabold text-[10px] tracking-tight truncate border"
                      style={{
                        backgroundColor: stk.bg,
                        borderColor: stk.accent,
                        color: stk.id === "mind-blown" ? "#FACC15" : "#FFFFFF",
                      }}
                    >
                      {stk.defaultText}
                    </div>
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-[11px] font-medium text-[#CBD5E1] truncate">
                        {stk.label}
                      </span>
                      <Plus className="w-3.5 h-3.5 text-[#F43F5E] shrink-0 opacity-75 group-hover:opacity-100" />
                    </div>
                  </button>
                ))}
              </div>

              <p className="text-[11px] text-[#64748B] leading-relaxed">
                All built-in buttons and memes render as crisp vector animations at 4K resolution and export directly into your video.
              </p>
            </>
          )}

          {/* EFFECTS & TRANSITIONS TAB */}
          {activeTab === "effects" && (
            <>
              <div className="space-y-2">
                <span className="text-[11px] font-medium text-[#94A3B8]">
                  AI Look & Transition Generator
                </span>
                <textarea
                  rows={2}
                  value={effectPrompt}
                  onChange={(e) => setEffectPrompt(e.target.value)}
                  placeholder="e.g. Moody blue-hour tech review with high contrast"
                  className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] focus:border-[#14B8A6] px-2.5 py-2 text-[12px] text-[#E2E8F0] outline-none resize-none"
                />
                <button
                  disabled={effectLoading}
                  onClick={handleGenerateAiEffect}
                  className="w-full py-2 px-3 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412] text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {effectLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  Generate & Apply Look
                </button>
                {lastEffectNote && (
                  <p className="text-[11px] text-[#94A3B8] leading-relaxed bg-[#161922] border border-[#242833] rounded-lg p-2.5">
                    {lastEffectNote}
                  </p>
                )}
              </div>

              <div className="border-t border-[#20242E] pt-3.5 space-y-2">
                <span className="text-[11px] font-medium text-[#94A3B8]">
                  Color Grade Presets
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {FILTER_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      onClick={() => {
                        if (selectedClip) {
                          onUpdateClip(selectedClip.id, {
                            filters: { ...preset.filters },
                          });
                          onNotify(`Applied ${preset.name} to clip`);
                        } else {
                          onApplyFiltersAll(preset.filters);
                          onNotify(`Applied ${preset.name} to all clips`);
                        }
                      }}
                      className="px-3 py-2 rounded-lg bg-[#161922] hover:bg-[#202532] border border-[#262A36] text-[12px] font-medium text-[#E2E8F0] text-left transition-colors"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#20242E] pt-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#94A3B8]">
                    Transitions
                  </span>
                  <span className="text-[10px] text-[#64748B]">
                    {selectedClip ? "Selected clip" : "All clips"}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {TRANSITION_OPTIONS.map((tr) => {
                    const active = selectedClip?.transitionIn === tr.id;
                    return (
                      <button
                        key={tr.id}
                        onClick={() => {
                          if (selectedClip) {
                            onUpdateClip(selectedClip.id, {
                              transitionIn: tr.id,
                            });
                          } else {
                            onApplyTransitionAll(tr.id);
                          }
                          onNotify(`Set transition to ${tr.label}`);
                        }}
                        className={`px-3 py-2 rounded-lg border text-[12px] font-medium text-left transition-colors ${
                          active
                            ? "border-[#14B8A6] bg-[#14B8A6]/15 text-[#2DD4BF]"
                            : "border-[#262A36] bg-[#161922] hover:bg-[#202532] text-[#CBD5E1]"
                        }`}
                      >
                        {tr.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* CHROMA KEY / GREEN SCREEN TAB */}
          {activeTab === "chroma" && (
            <>
              {!selectedClip ? (
                <div className="space-y-3">
                  <p className="text-[12px] text-[#94A3B8] leading-relaxed">
                    Select a video or image clip on the timeline to remove its green or blue screen backdrop in real time.
                  </p>
                  <button
                    onClick={() => {
                      const gs = allAssets.find((a) => a.category === "greenscreen");
                      if (gs) onAddClipFromAsset(gs);
                    }}
                    className="w-full py-2.5 px-3 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412] text-[12px] font-bold"
                  >
                    Add Green Screen Demo Clip
                  </button>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <label className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-[#161922] border border-[#242833] cursor-pointer">
                    <div>
                      <span className="text-[12px] font-semibold text-white block">
                        Enable Chroma Key
                      </span>
                      <span className="text-[10px] text-[#64748B] truncate block max-w-[180px]">
                        {selectedClip.name}
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={selectedClip.chromaKey.enabled}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, {
                          chromaKey: {
                            ...selectedClip.chromaKey,
                            enabled: e.target.checked,
                          },
                        })
                      }
                      className="w-4 h-4 accent-[#14B8A6]"
                    />
                  </label>

                  <div className="space-y-2">
                    <span className="text-[11px] font-medium text-[#94A3B8]">
                      Key Color
                    </span>
                    <div className="flex items-center gap-2">
                      {["#00b140", "#00ff00", "#0047bb"].map((hex) => (
                        <button
                          key={hex}
                          onClick={() =>
                            onUpdateClip(selectedClip.id, {
                              chromaKey: { ...selectedClip.chromaKey, keyColor: hex },
                            })
                          }
                          className={`w-7 h-7 rounded-md border ${
                            selectedClip.chromaKey.keyColor.toLowerCase() === hex
                              ? "border-white ring-1 ring-[#14B8A6]"
                              : "border-[#303646]"
                          }`}
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                      <input
                        type="color"
                        value={selectedClip.chromaKey.keyColor}
                        onChange={(e) =>
                          onUpdateClip(selectedClip.id, {
                            chromaKey: {
                              ...selectedClip.chromaKey,
                              keyColor: e.target.value,
                            },
                          })
                        }
                        className="w-8 h-7 rounded bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-[#94A3B8]">Similarity</span>
                        <span className="font-mono tabular-nums text-[#E2E8F0]">
                          {Math.round(selectedClip.chromaKey.similarity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={0.65}
                        step={0.01}
                        value={selectedClip.chromaKey.similarity}
                        onChange={(e) =>
                          onUpdateClip(selectedClip.id, {
                            chromaKey: {
                              ...selectedClip.chromaKey,
                              similarity: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full studio-slider"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-[#94A3B8]">Edge Smoothness</span>
                        <span className="font-mono tabular-nums text-[#E2E8F0]">
                          {Math.round(selectedClip.chromaKey.smoothness * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.01}
                        max={0.25}
                        step={0.01}
                        value={selectedClip.chromaKey.smoothness}
                        onChange={(e) =>
                          onUpdateClip(selectedClip.id, {
                            chromaKey: {
                              ...selectedClip.chromaKey,
                              smoothness: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full studio-slider"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-[#94A3B8]">Spill Suppression</span>
                        <span className="font-mono tabular-nums text-[#E2E8F0]">
                          {Math.round(selectedClip.chromaKey.spillSuppression * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={selectedClip.chromaKey.spillSuppression}
                        onChange={(e) =>
                          onUpdateClip(selectedClip.id, {
                            chromaKey: {
                              ...selectedClip.chromaKey,
                              spillSuppression: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full studio-slider"
                      />
                    </div>
                  </div>

                  <div className="border-t border-[#20242E] pt-3 space-y-2">
                    <span className="text-[11px] font-medium text-[#94A3B8] block">
                      Replacement Backdrop
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(["asset", "color"] as const).map((m) => (
                        <button
                          key={m}
                          onClick={() =>
                            onUpdateClip(selectedClip.id, {
                              chromaKey: { ...selectedClip.chromaKey, bgMode: m },
                            })
                          }
                          className={`py-1.5 rounded-md text-[11px] font-semibold border ${
                            selectedClip.chromaKey.bgMode === m
                              ? "border-[#14B8A6] bg-[#14B8A6]/15 text-[#2DD4BF]"
                              : "border-[#262A36] bg-[#161922] text-[#94A3B8]"
                          }`}
                        >
                          {m === "asset" ? "Media Layer" : "Solid Color"}
                        </button>
                      ))}
                    </div>

                    {selectedClip.chromaKey.bgMode === "asset" ? (
                      <div className="grid grid-cols-2 gap-1.5">
                        {visualAssets
                          .filter((a) => a.id !== selectedClip.assetId)
                          .slice(0, 4)
                          .map((bg) => (
                            <button
                              key={bg.id}
                              onClick={() =>
                                onUpdateClip(selectedClip.id, {
                                  chromaKey: {
                                    ...selectedClip.chromaKey,
                                    enabled: true,
                                    bgMode: "asset",
                                    bgAssetId: bg.id,
                                  },
                                })
                              }
                              className={`relative aspect-video rounded overflow-hidden border ${
                                selectedClip.chromaKey.bgAssetId === bg.id
                                  ? "border-[#14B8A6]"
                                  : "border-[#262A36]"
                              }`}
                            >
                              {bg.url && (
                                <img
                                  src={bg.url}
                                  alt={bg.name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              )}
                            </button>
                          ))}
                      </div>
                    ) : (
                      <input
                        type="color"
                        value={selectedClip.chromaKey.bgColor}
                        onChange={(e) =>
                          onUpdateClip(selectedClip.id, {
                            chromaKey: {
                              ...selectedClip.chromaKey,
                              bgColor: e.target.value,
                            },
                          })
                        }
                        className="w-full h-9 rounded-lg bg-[#0D0E12] border border-[#262A36] cursor-pointer p-1"
                      />
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* AI SMART CUT TAB */}
          {activeTab === "ai" && (
            <>
              <div className="space-y-2.5">
                <p className="text-[12px] text-[#94A3B8] leading-relaxed">
                  Automatically trims, sequences, and merges your strongest clips with matching transitions and a hook title.
                </p>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[#94A3B8]">
                    Edit Goal
                  </span>
                  <textarea
                    rows={2}
                    value={smartGoal}
                    onChange={(e) => setSmartGoal(e.target.value)}
                    className="w-full rounded-lg bg-[#0D0E12] border border-[#262A36] focus:border-[#14B8A6] px-2.5 py-2 text-[12px] text-[#E2E8F0] outline-none resize-none"
                  />
                </label>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-[#94A3B8]">Target Length</span>
                    <span className="font-mono tabular-nums text-white">
                      {smartTargetSec}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={45}
                    step={1}
                    value={smartTargetSec}
                    onChange={(e) => setSmartTargetSec(Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>

                <button
                  disabled={smartLoading}
                  onClick={handleRunSmartCut}
                  className="w-full py-2.5 px-3 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412] text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {smartLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Scissors className="w-3.5 h-3.5" />
                  )}
                  {smartLoading ? "Analyzing Clips..." : "Auto-Trim & Merge Plan"}
                </button>
              </div>

              {smartResult && (
                <div className="rounded-xl bg-[#161922] border border-[#282D3B] p-3 space-y-2.5">
                  <div>
                    <p className="text-[12px] font-bold text-white">
                      {smartResult.hookTitle}
                    </p>
                    <p className="text-[11px] text-[#94A3B8] mt-1 leading-relaxed">
                      {smartResult.summary}
                    </p>
                  </div>
                  <div className="space-y-1.5 border-t border-[#242833] pt-2">
                    {smartResult.orderedClips.map((c, idx) => (
                      <div key={`${c.id}-${idx}`} className="text-[11px] text-[#CBD5E1]">
                        <span className="font-mono text-[#14B8A6] tabular-nums mr-1.5">
                          0{idx + 1}
                        </span>
                        <span className="font-mono tabular-nums text-[#94A3B8]">
                          {c.trimStart.toFixed(1)}s–{c.trimEnd.toFixed(1)}s
                        </span>
                        <span className="text-[#64748B] ml-1.5">· {c.transitionIn}</span>
                        <p className="text-[10px] text-[#64748B] ml-5">{c.reason}</p>
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={() => {
                      onApplySmartCut(smartResult);
                      onNotify("Applied AI smart-cut timeline");
                    }}
                    className="w-full py-2 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412] text-[12px] font-bold"
                  >
                    Apply Edit Plan
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
