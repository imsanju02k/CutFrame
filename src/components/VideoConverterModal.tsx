import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRightLeft,
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Plus,
  Upload,
  X,
} from "lucide-react";
import { MediaAsset } from "../types/editor";
import {
  classifyMediaFile,
  formatBytes,
  formatDurationShort,
  MAX_MEDIA_FILE_BYTES,
} from "../lib/storage";
import { getFileExtension, probeVideoMetadata } from "../lib/mediaProbe";
import {
  ConvertProgress,
  ConvertQuality,
  ConvertResolution,
  ConvertResult,
  ConvertTargetFormat,
  convertMediaFile,
  detectConvertCapabilities,
} from "../lib/videoConverter";

interface SourceItem {
  name: string;
  url: string;
  sizeBytes?: number;
  width: number;
  height: number;
  duration: number;
  resolved: boolean;
  isOwnedUrl: boolean;
  ext: string;
}

interface VideoConverterModalProps {
  assets: MediaAsset[];
  initialAssetId?: string | null;
  onClose: () => void;
  onImportConverted: (result: ConvertResult, sourceName: string) => Promise<void>;
  onNotify: (msg: string, tone?: "ok" | "error") => void;
}

export default function VideoConverterModal({
  assets,
  initialAssetId,
  onClose,
  onImportConverted,
  onNotify,
}: VideoConverterModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const videoAssets = useMemo(
    () => assets.filter((a) => a.kind === "video" && Boolean(a.url)),
    [assets]
  );
  const caps = useMemo(() => detectConvertCapabilities(), []);

  const [source, setSource] = useState<SourceItem | null>(null);
  const [probing, setProbing] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [targetFormat, setTargetFormat] = useState<ConvertTargetFormat>(
    caps.supportsMp4 ? "mp4" : "webm"
  );
  const [resolution, setResolution] = useState<ConvertResolution>("source");
  const [quality, setQuality] = useState<ConvertQuality>("high");
  const [fps, setFps] = useState<number>(30);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);

  const [converting, setConverting] = useState(false);
  const [progress, setProgress] = useState<ConvertProgress | null>(null);
  const [result, setResult] = useState<{ data: ConvertResult; url: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Revoke any ObjectURLs we own on unmount
  const ownedUrlsRef = useRef<string[]>([]);
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      ownedUrlsRef.current.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      });
    };
  }, []);

  const selectSource = async (
    name: string,
    url: string,
    sizeBytes: number | undefined,
    isOwnedUrl: boolean
  ) => {
    setErrorMsg(null);
    if (result?.url) {
      URL.revokeObjectURL(result.url);
      setResult(null);
    }
    setProbing(true);
    try {
      const meta = await probeVideoMetadata(url);
      setSource({
        name,
        url,
        sizeBytes,
        width: meta.width,
        height: meta.height,
        duration: meta.duration,
        resolved: meta.resolved,
        isOwnedUrl,
        ext: getFileExtension(name) || "video",
      });
      setTrimStart(0);
      setTrimEnd(Math.max(1, Number(meta.duration.toFixed(1))));
      if (!meta.resolved) {
        onNotify("WebM header had no end duration — you can still set an end time manually or convert full stream.");
      }
    } finally {
      setProbing(false);
    }
  };

  // Auto-load asset if opened from an asset card's Convert button
  useEffect(() => {
    if (!initialAssetId) return;
    const found = videoAssets.find((a) => a.id === initialAssetId);
    if (found?.url) {
      void selectSource(`${found.name}.${found.mimeType?.split("/")[1]?.split(";")[0] || "video"}`, found.url, found.sizeBytes, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAssetId]);

  const handlePickFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (file.size > MAX_MEDIA_FILE_BYTES) {
      setErrorMsg("File exceeds the 5 GB limit.");
      return;
    }
    const kind = classifyMediaFile(file);
    if (kind !== "video") {
      setErrorMsg("Choose a video file (MOV, WebM, MKV, MP4, AVI, M4V, OGV, TS).");
      return;
    }
    const url = URL.createObjectURL(file);
    ownedUrlsRef.current.push(url);
    await selectSource(file.name, url, file.size, true);
  };

  const handleStartConvert = async () => {
    if (!source) return;
    setErrorMsg(null);
    if (result?.url) {
      URL.revokeObjectURL(result.url);
      setResult(null);
    }
    setConverting(true);
    setProgress({
      percent: 1,
      currentSec: 0,
      totalSec: Math.max(1, trimEnd - trimStart),
      etaSec: Math.max(1, Math.round(trimEnd - trimStart)),
      stage: "Starting converter…",
    });

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const converted = await convertMediaFile(
        source.url,
        source.name,
        source.sizeBytes,
        {
          targetFormat,
          resolution,
          quality,
          fps,
          trimStart,
          trimEnd: trimEnd > trimStart ? trimEnd : source.duration,
          includeAudio,
        },
        (info) => setProgress(info),
        ctrl.signal
      );
      const url = URL.createObjectURL(converted.blob);
      ownedUrlsRef.current.push(url);
      setResult({ data: converted, url });
      onNotify(
        converted.usedFallbackToWebm
          ? `Converted to ${converted.filename} (browser H.264 MP4 encoder unavailable, used WebM)`
          : `Converted to ${converted.filename} (${formatBytes(converted.blob.size)})`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Conversion failed.";
      if (msg !== "Conversion canceled.") {
        setErrorMsg(msg);
        onNotify(msg, "error");
      }
    } finally {
      setConverting(false);
      abortRef.current = null;
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const a = document.createElement("a");
    a.href = result.url;
    a.download = result.data.filename;
    a.click();
  };

  const handleAddToEditor = async () => {
    if (!result || !source) return;
    await onImportConverted(result.data, source.name);
    onClose();
  };

  const selectedDuration = Math.max(0.5, (trimEnd || source?.duration || 10) - trimStart);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-[600px] bg-[#13161E] border border-[#282E3E] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="h-14 px-5 flex items-center justify-between border-b border-[#222736] shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#14B8A6]/15 border border-[#14B8A6]/35 flex items-center justify-center text-[#14B8A6]">
              <ArrowRightLeft className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-[14px] font-bold text-white leading-tight">
                Media Converter
              </h2>
              <p className="text-[11px] text-[#94A3B8]">
                MOV → MP4 · WebM → MP4 · Extract WAV · Up to 5 GB locally
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1E2330]"
            aria-label="Close converter"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,.mov,.webm,.mkv,.avi,.m4v,.mp4,.ogv,.ts,.mts,.flv,.wmv"
            className="hidden"
            onChange={(e) => {
              void handlePickFile(e.target.files);
              e.target.value = "";
            }}
          />

          {/* Drop zone / File selector */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void handlePickFile(e.dataTransfer.files);
            }}
            className={`rounded-xl border border-dashed p-4 transition-colors ${
              dragging
                ? "border-[#14B8A6] bg-[#14B8A6]/10"
                : "border-[#303646] bg-[#0F1218]"
            }`}
          >
            {probing ? (
              <div className="flex items-center justify-center gap-2 py-4 text-[12px] text-[#CBD5E1]">
                <Loader2 className="w-4 h-4 animate-spin text-[#14B8A6]" />
                Scanning video metadata & duration (handling long WebM streams)…
              </div>
            ) : source ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-[#1A202E] border border-[#2C3346] flex items-center justify-center text-[#14B8A6] shrink-0">
                    <Film className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold text-white truncate">
                      {source.name}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
                      {source.ext.toUpperCase()} · {source.width}×{source.height} ·{" "}
                      {formatDurationShort(source.duration)}
                      {!source.resolved ? " (unindexed)" : ""}
                      {source.sizeBytes ? ` · ${formatBytes(source.sizeBytes)}` : ""}
                    </p>
                  </div>
                </div>
                <button
                  disabled={converting}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#CBD5E1] hover:text-white bg-[#1B202C] hover:bg-[#252B3B] border border-[#2D3448] shrink-0 disabled:opacity-40"
                >
                  Change
                </button>
              </div>
            ) : (
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-4 flex flex-col items-center gap-1.5 text-center"
              >
                <Upload className="w-5 h-5 text-[#14B8A6]" />
                <span className="text-[12px] font-semibold text-[#E2E8F0]">
                  Choose or drop .MOV, .WebM, .MKV, .AVI, or .MP4
                </span>
                <span className="text-[11px] text-[#64748B]">
                  Zero upload — converts directly on your device
                </span>
              </button>
            )}
          </div>

          {/* Quick pick from loaded library assets */}
          {videoAssets.length > 0 && !converting && (
            <div>
              <p className="text-[11px] font-medium text-[#94A3B8] mb-1.5">
                Or pick from your Media Library
              </p>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {videoAssets.map((a) => (
                  <button
                    key={a.id}
                    onClick={() =>
                      void selectSource(
                        `${a.name}.${a.mimeType?.split("/")[1]?.split(";")[0] || "mp4"}`,
                        a.url!,
                        a.sizeBytes,
                        false
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-[#191D28] hover:bg-[#222736] border border-[#282F40] text-[11px] text-[#CBD5E1] whitespace-nowrap shrink-0 flex items-center gap-1.5"
                  >
                    <Film className="w-3 h-3 text-[#14B8A6]" />
                    <span className="max-w-[140px] truncate">{a.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Output Format */}
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                {
                  id: "mp4",
                  label: "MP4 (H.264)",
                  sub: caps.supportsMp4 ? "Best compatibility" : "Auto-fallback WebM",
                },
                {
                  id: "webm",
                  label: "WebM (VP9)",
                  sub: "Compact web video",
                },
                {
                  id: "wav",
                  label: "WAV Audio",
                  sub: "Extract clean audio",
                },
              ] as Array<{ id: ConvertTargetFormat; label: string; sub: string }>
            ).map((opt) => {
              const active = targetFormat === opt.id;
              return (
                <button
                  key={opt.id}
                  disabled={converting}
                  onClick={() => setTargetFormat(opt.id)}
                  className={`p-3 rounded-xl border text-left transition-colors disabled:opacity-50 ${
                    active
                      ? "bg-[#14B8A6]/12 border-[#14B8A6] text-white"
                      : "bg-[#161922] border-[#262C3C] text-[#CBD5E1] hover:border-[#3A435B]"
                  }`}
                >
                  <p className="text-[12px] font-bold">{opt.label}</p>
                  <p className="text-[10px] text-[#94A3B8] mt-0.5">{opt.sub}</p>
                </button>
              );
            })}
          </div>

          {/* Browser note if H.264 MP4 isn't supported natively */}
          {targetFormat === "mp4" && !caps.supportsMp4 && (
            <div className="rounded-lg bg-[#422006]/45 border border-[#F59E0B]/40 px-3 py-2 text-[11px] text-[#FDE68A]">
              This browser does not expose native H.264 MP4 recording, so conversion will output a
              playable WebM file. Use Chrome, Edge, or Safari for direct MP4 output.
            </div>
          )}

          {/* Encoding controls */}
          {targetFormat !== "wav" && (
            <div className="grid grid-cols-3 gap-3">
              <label className="block">
                <span className="text-[11px] text-[#94A3B8] block mb-1">Resolution</span>
                <select
                  disabled={converting}
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value as ConvertResolution)}
                  className="w-full bg-[#0F1218] border border-[#282F40] rounded-lg px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-[#14B8A6]"
                >
                  <option value="source">Original</option>
                  <option value="2160p">4K (2160p)</option>
                  <option value="1080p">Full HD (1080p)</option>
                  <option value="720p">HD (720p)</option>
                  <option value="480p">Compact (480p)</option>
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] text-[#94A3B8] block mb-1">Quality</span>
                <select
                  disabled={converting}
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as ConvertQuality)}
                  className="w-full bg-[#0F1218] border border-[#282F40] rounded-lg px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-[#14B8A6]"
                >
                  <option value="high">High</option>
                  <option value="balanced">Balanced</option>
                  <option value="compact">Compact</option>
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] text-[#94A3B8] block mb-1">Frame Rate</span>
                <select
                  disabled={converting}
                  value={fps}
                  onChange={(e) => setFps(Number(e.target.value))}
                  className="w-full bg-[#0F1218] border border-[#282F40] rounded-lg px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-[#14B8A6]"
                >
                  <option value={24}>24 fps</option>
                  <option value={30}>30 fps</option>
                  <option value={60}>60 fps</option>
                </select>
              </label>
            </div>
          )}

          {/* Optional Trim Range (great for 25+ min WebMs) */}
          {source && (
            <div className="rounded-xl bg-[#0F1218] border border-[#222838] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#E2E8F0]">
                  Convert Range ({formatDurationShort(selectedDuration)})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    disabled={converting}
                    onClick={() => {
                      setTrimStart(0);
                      setTrimEnd(Number(source.duration.toFixed(1)));
                    }}
                    className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#1A202D] hover:bg-[#242C3D] text-[#CBD5E1]"
                  >
                    Full
                  </button>
                  {source.duration > 65 && (
                    <button
                      disabled={converting}
                      onClick={() => {
                        setTrimStart(0);
                        setTrimEnd(60);
                      }}
                      className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#1A202D] hover:bg-[#242C3D] text-[#CBD5E1]"
                    >
                      First 1m
                    </button>
                  )}
                  {source.duration > 310 && (
                    <button
                      disabled={converting}
                      onClick={() => {
                        setTrimStart(0);
                        setTrimEnd(300);
                      }}
                      className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#1A202D] hover:bg-[#242C3D] text-[#CBD5E1]"
                    >
                      First 5m
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[10px] text-[#64748B] block mb-0.5">Start (seconds)</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, (trimEnd || source.duration) - 0.5)}
                    step={0.5}
                    disabled={converting}
                    value={trimStart}
                    onChange={(e) => setTrimStart(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full bg-[#161922] border border-[#282F40] rounded-md px-2.5 py-1 text-[12px] font-mono text-white outline-none focus:border-[#14B8A6]"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-[#64748B] block mb-0.5">End (seconds)</span>
                  <input
                    type="number"
                    min={trimStart + 0.5}
                    step={0.5}
                    disabled={converting}
                    value={trimEnd}
                    onChange={(e) =>
                      setTrimEnd(Math.max(trimStart + 0.5, Number(e.target.value) || source.duration))
                    }
                    className="w-full bg-[#161922] border border-[#282F40] rounded-md px-2.5 py-1 text-[12px] font-mono text-white outline-none focus:border-[#14B8A6]"
                  />
                </label>
              </div>
              {targetFormat !== "wav" && (
                <label className="flex items-center gap-2 pt-0.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeAudio}
                    disabled={converting}
                    onChange={(e) => setIncludeAudio(e.target.checked)}
                    className="accent-[#14B8A6]"
                  />
                  <span className="text-[11px] text-[#CBD5E1]">
                    Keep original audio track (synced silently during conversion)
                  </span>
                </label>
              )}
              {targetFormat !== "wav" && selectedDuration > 180 && (
                <p className="text-[10px] text-[#94A3B8]">
                  In-browser conversion runs at real-time speed (~{formatDurationShort(selectedDuration)})
                  to preserve audio sync. Trim a segment if you only need part of a 25+ min recording.
                </p>
              )}
            </div>
          )}

          {/* Error banner */}
          {errorMsg && (
            <div className="rounded-lg bg-[#450A0A]/60 border border-[#DC2626]/50 px-3 py-2 text-[11px] text-[#FECACA]">
              {errorMsg}
            </div>
          )}

          {/* Progress bar */}
          {converting && progress && (
            <div className="rounded-xl bg-[#0F1218] border border-[#262C3C] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-[#E2E8F0] flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14B8A6]" />
                  {progress.stage}
                </span>
                <span className="font-mono tabular-nums text-[#14B8A6] font-bold">
                  {progress.percent}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#1E2433] overflow-hidden">
                <div
                  className="h-full bg-[#14B8A6] transition-all duration-200"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              {targetFormat !== "wav" && (
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#64748B]">
                  <span>
                    {formatDurationShort(progress.currentSec)} / {formatDurationShort(progress.totalSec)}
                  </span>
                  <span>ETA ~{formatDurationShort(progress.etaSec)}</span>
                </div>
              )}
            </div>
          )}

          {/* Completed result */}
          {result && !converting && (
            <div className="rounded-xl bg-[#042F2E]/45 border border-[#14B8A6]/45 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-5 h-5 text-[#2DD4BF] shrink-0" />
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold text-white truncate">
                    {result.data.filename}
                  </p>
                  <p className="text-[10px] font-mono tabular-nums text-[#99F6E4]">
                    {result.data.extension.toUpperCase()} · {formatBytes(result.data.blob.size)} ·{" "}
                    {formatDurationShort(result.data.duration)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1A202D] hover:bg-[#242C3D] border border-[#2F394F] text-[11px] font-semibold text-white"
                >
                  <Download className="w-3.5 h-3.5" />
                  Save
                </button>
                <button
                  onClick={() => void handleAddToEditor()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[11px] font-bold text-[#041412]"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  Add to Timeline
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="h-14 px-5 flex items-center justify-end gap-2 border-t border-[#222736] bg-[#10131A] shrink-0">
          {converting ? (
            <button
              onClick={() => abortRef.current?.abort()}
              className="px-4 py-1.5 rounded-lg text-[12px] font-semibold text-[#FECACA] bg-[#450A0A] hover:bg-[#5C1111] border border-[#DC2626]/40"
            >
              Cancel Conversion
            </button>
          ) : (
            <>
              <button
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg text-[12px] font-semibold text-[#CBD5E1] hover:text-white bg-[#1A1D26] hover:bg-[#232734] border border-[#2A2F3D]"
              >
                Close
              </button>
              <button
                disabled={!source || probing}
                onClick={() => void handleStartConvert()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-[12px] font-bold text-[#041412] bg-[#14B8A6] hover:bg-[#2DD4BF] disabled:opacity-40"
              >
                <ArrowRightLeft className="w-3.5 h-3.5 stroke-[2.5]" />
                Convert to {targetFormat.toUpperCase()}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
