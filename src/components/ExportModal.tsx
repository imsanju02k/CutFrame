import { useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Loader2,
  Share2,
  Wand2,
  X,
} from "lucide-react";
import {
  EditorProject,
  ExportConfig,
  ExportQuality,
  ExportResolution,
  MediaAsset,
  ShareCopyResult,
} from "../types/editor";
import {
  MediaElementCache,
  getExportDimensions,
  getProjectDuration,
} from "../lib/canvasRenderer";
import { exportProjectVideo } from "../lib/exportEngine";
import { exportCaptionsSrt, exportProjectJson, formatBytes } from "../lib/storage";

interface ExportModalProps {
  initialTab: "export" | "share";
  project: EditorProject;
  assets: Map<string, MediaAsset>;
  mediaCache: MediaElementCache;
  onClose: () => void;
  onNotify: (msg: string, tone?: "ok" | "error") => void;
}

export default function ExportModal({
  initialTab,
  project,
  assets,
  mediaCache,
  onClose,
  onNotify,
}: ExportModalProps) {
  const [tab, setTab] = useState<"export" | "share">(initialTab);
  const [config, setConfig] = useState<ExportConfig>({
    resolution: "4k",
    fps: project.fps,
    quality: "high",
    format: "auto",
  });

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");
  const [exportedResult, setExportedResult] = useState<{
    blob: Blob;
    filename: string;
    url: string;
    width: number;
    height: number;
    extension: string;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Instant Share state
  const [shareCopy, setShareCopy] = useState<ShareCopyResult | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const dims = getExportDimensions(project.aspectRatio, config.resolution);
  const duration = getProjectDuration(project);
  const estMb = Math.max(
    1,
    Math.round(
      (duration *
        (config.resolution === "4k"
          ? 22
          : config.resolution === "2k"
          ? 14
          : config.resolution === "1080p"
          ? 9
          : 4.5)) /
        8
    )
  );

  const triggerDownload = (url: string, filename: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
  };

  const handleStartExport = async () => {
    setExporting(true);
    setProgress(2);
    setStage("Initializing renderer");
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await exportProjectVideo(
        project,
        assets,
        mediaCache,
        config,
        (pct, label) => {
          setProgress(pct);
          setStage(label);
        },
        ctrl.signal
      );
      const url = URL.createObjectURL(res.blob);
      setExportedResult({ ...res, url });
      triggerDownload(url, res.filename);
      onNotify(`Exported ${res.filename} with zero watermark`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Export failed";
      if (msg !== "Export canceled.") onNotify(msg, "error");
    } finally {
      setExporting(false);
      abortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    abortRef.current?.abort();
  };

  const handleNativeShare = async () => {
    if (exportedResult) {
      const file = new File([exportedResult.blob], exportedResult.filename, {
        type: exportedResult.blob.type || "video/webm",
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            title: project.name,
            text: shareCopy?.shortCaption || `Edited in CutFrame (${config.resolution.toUpperCase()}, zero watermark)`,
            files: [file],
          });
          onNotify("Shared video successfully");
          return;
        } catch {
          // fall back to download + copy
        }
      }
      triggerDownload(exportedResult.url, exportedResult.filename);
      onNotify("Downloaded video ready to upload on your platform");
    } else {
      setTab("export");
      onNotify("Export your video first to share the file directly");
    }
  };

  const handleGenerateShareCopy = async () => {
    setShareLoading(true);
    try {
      const resp = await fetch("/api/ai/share-copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectTitle: project.name,
          aspectRatio: project.aspectRatio,
          clips: project.clips.map((c) => c.name),
          captions: project.texts.map((t) => t.text),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || "Could not generate share copy");
      setShareCopy(data as ShareCopyResult);
      onNotify("Social captions ready");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Share copy failed", "error");
    } finally {
      setShareLoading(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
      onNotify("Copied to clipboard");
    } catch {
      onNotify("Could not access clipboard", "error");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl bg-[#13161D] border border-[#282D3B] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-3.5 flex items-center justify-between border-b border-[#222633]">
          <div className="flex items-center gap-1 p-1 bg-[#0D0E12] rounded-lg border border-[#242833]">
            <button
              onClick={() => setTab("export")}
              className={`px-3.5 py-1 text-[12px] font-semibold rounded-md transition-colors ${
                tab === "export"
                  ? "bg-[#1E222D] text-white"
                  : "text-[#94A3B8] hover:text-white"
              }`}
            >
              Export Video
            </button>
            <button
              onClick={() => setTab("share")}
              className={`px-3.5 py-1 text-[12px] font-semibold rounded-md transition-colors ${
                tab === "share"
                  ? "bg-[#1E222D] text-white"
                  : "text-[#94A3B8] hover:text-white"
              }`}
            >
              Instant Share
            </button>
          </div>
          <button
            onClick={() => {
              if (exporting) handleCancelExport();
              onClose();
            }}
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1F2430]"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {tab === "export" ? (
            <>
              <div>
                <h2 className="text-[16px] font-bold text-white">{project.name}</h2>
                <p className="text-[12px] text-[#94A3B8] font-mono tabular-nums mt-0.5">
                  {dims.width}×{dims.height} · {config.fps} fps · {duration.toFixed(1)}s · Est. ~{estMb} MB · Zero watermark
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <span className="text-[11px] font-medium text-[#94A3B8] block mb-1.5">
                    Resolution
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {(
                      [
                        { id: "720p", label: "720p" },
                        { id: "1080p", label: "1080p" },
                        { id: "2k", label: "2K QHD" },
                        { id: "4k", label: "4K UHD" },
                      ] as Array<{ id: ExportResolution; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        disabled={exporting}
                        onClick={() => setConfig((c) => ({ ...c, resolution: opt.id }))}
                        className={`py-2 px-2 rounded-lg text-[12px] font-semibold border transition-colors ${
                          config.resolution === opt.id
                            ? "border-[#14B8A6] bg-[#14B8A6]/15 text-[#2DD4BF]"
                            : "border-[#262A36] bg-[#171A23] text-[#CBD5E1] hover:border-[#384056]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-[11px] font-medium text-[#94A3B8] block mb-1.5">
                      Frame Rate
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([24, 30, 60] as const).map((fps) => (
                        <button
                          key={fps}
                          disabled={exporting}
                          onClick={() => setConfig((c) => ({ ...c, fps }))}
                          className={`py-1.5 rounded-lg text-[12px] font-mono tabular-nums border ${
                            config.fps === fps
                              ? "border-[#14B8A6] bg-[#14B8A6]/15 text-[#2DD4BF]"
                              : "border-[#262A36] bg-[#171A23] text-[#94A3B8]"
                          }`}
                        >
                          {fps}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="text-[11px] font-medium text-[#94A3B8] block mb-1.5">
                      Bitrate Quality
                    </span>
                    <select
                      disabled={exporting}
                      value={config.quality}
                      onChange={(e) =>
                        setConfig((c) => ({
                          ...c,
                          quality: e.target.value as ExportQuality,
                        }))
                      }
                      className="w-full rounded-lg bg-[#171A23] border border-[#262A36] px-3 py-1.5 text-[12px] text-white outline-none"
                    >
                      <option value="standard">Standard</option>
                      <option value="high">High (Recommended)</option>
                      <option value="master">Master 4K</option>
                    </select>
                  </div>
                </div>
              </div>

              {exporting && (
                <div className="p-4 rounded-xl bg-[#0D0E12] border border-[#242833] space-y-2.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-[#CBD5E1] font-medium flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14B8A6]" />
                      {stage}
                    </span>
                    <span className="font-mono tabular-nums text-[#14B8A6] font-semibold">
                      {progress}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#1C202B] overflow-hidden">
                    <div
                      className="h-full bg-[#14B8A6] transition-all duration-150"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              )}

              {exportedResult && !exporting && (
                <div className="p-4 rounded-xl bg-[#064E3B]/25 border border-[#10B981]/40 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[#D1FAE5] truncate">
                      {exportedResult.filename}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#6EE7B7]">
                      {exportedResult.width}×{exportedResult.height} ·{" "}
                      {formatBytes(exportedResult.blob.size)} · Ready
                    </p>
                  </div>
                  <button
                    onClick={() =>
                      triggerDownload(exportedResult.url, exportedResult.filename)
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#10B981] text-[#042419] text-[12px] font-bold shrink-0"
                  >
                    Save Again
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#20242E]">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => exportCaptionsSrt(project.texts, project.name)}
                    className="text-[12px] font-medium text-[#94A3B8] hover:text-white transition-colors"
                  >
                    Export SRT
                  </button>
                  <span className="text-[#333A4C]" aria-hidden="true">
                    ·
                  </span>
                  <button
                    onClick={() => exportProjectJson(project)}
                    className="text-[12px] font-medium text-[#94A3B8] hover:text-white transition-colors"
                  >
                    Backup JSON
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {exporting ? (
                    <button
                      onClick={handleCancelExport}
                      className="px-4 py-2 rounded-lg bg-[#1F2430] hover:bg-[#2B3242] text-white text-[12px] font-semibold"
                    >
                      Cancel
                    </button>
                  ) : (
                    <button
                      onClick={handleStartExport}
                      className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412] text-[13px] font-bold"
                    >
                      <Download className="w-4 h-4 stroke-[2.5]" />
                      Render {config.resolution.toUpperCase()}
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-bold text-white">
                    Share to Social Platforms
                  </h2>
                  <p className="text-[12px] text-[#94A3B8] mt-0.5">
                    Share your zero-watermark render directly or copy tailored creator captions.
                  </p>
                </div>
                <button
                  onClick={handleNativeShare}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412] text-[12px] font-bold shrink-0"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share File
                </button>
              </div>

              <button
                disabled={shareLoading}
                onClick={handleGenerateShareCopy}
                className="w-full py-2.5 px-3 rounded-lg bg-[#1B202C] hover:bg-[#23293A] border border-[#2C3346] text-[12px] font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {shareLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14B8A6]" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5 text-[#14B8A6]" />
                )}
                {shareLoading
                  ? "Drafting platform captions..."
                  : "Generate Title, Captions & Hashtags"}
              </button>

              {shareCopy && (
                <div className="space-y-3">
                  {[
                    { key: "title", label: "Title", value: shareCopy.title },
                    {
                      key: "short",
                      label: "TikTok / Reels Caption",
                      value: `${shareCopy.shortCaption} ${shareCopy.hashtags.join(" ")}`,
                    },
                    {
                      key: "yt",
                      label: "YouTube Description",
                      value: `${shareCopy.youtubeDescription}\n\n${shareCopy.hashtags.join(" ")}`,
                    },
                    {
                      key: "social",
                      label: "X / LinkedIn Post",
                      value: shareCopy.socialPost,
                    },
                  ].map((block) => (
                    <div
                      key={block.key}
                      className="p-3 rounded-lg bg-[#0D0E12] border border-[#242833] space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#94A3B8]">
                          {block.label}
                        </span>
                        <button
                          onClick={() => copyText(block.key, block.value)}
                          className="text-[11px] text-[#14B8A6] hover:text-[#2DD4BF] inline-flex items-center gap-1"
                        >
                          {copiedKey === block.key ? (
                            <>
                              <Check className="w-3 h-3" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" /> Copy
                            </>
                          )}
                        </button>
                      </div>
                      <p className="text-[12px] text-[#E2E8F0] whitespace-pre-line leading-relaxed">
                        {block.value}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
