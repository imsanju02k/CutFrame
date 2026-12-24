import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FolderPlus,
  HardDrive,
  Loader2,
  Share2,
  Trash2,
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
import { exportProjectVideo, resolveExportTarget } from "../lib/exportEngine";
import {
  SavedDriveFolder,
  listSavedDriveFolders,
  openWritableInFolder,
  openWritableViaSavePicker,
  pickAndSaveDriveFolder,
  removeSavedDriveFolder,
  supportsDirectDiskWrite,
  supportsDirectoryPicker,
} from "../lib/diskExport";
import { exportCaptionsSrt, exportProjectJson, formatBytes } from "../lib/storage";
import { parseApiResponse } from "../lib/api";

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
  const canStreamDisk = supportsDirectDiskWrite();
  const canPickDir = supportsDirectoryPicker();

  const [tab, setTab] = useState<"export" | "share">(initialTab);
  const [config, setConfig] = useState<ExportConfig>({
    resolution: "1080p",
    fps: project.fps,
    quality: "high",
    format: "auto",
  });

  // Saved local drives/folders for zero-OOM direct disk streaming
  const [savedDrives, setSavedDrives] = useState<SavedDriveFolder[]>([]);
  const [selectedDest, setSelectedDest] = useState<string>(
    canStreamDisk ? "pick-file" : "ram-download"
  );

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");
  const [bytesWritten, setBytesWritten] = useState(0);
  const [activeStreamMode, setActiveStreamMode] = useState<"disk" | "ram">("disk");
  const [exportedResult, setExportedResult] = useState<{
    blob?: Blob;
    filename: string;
    url?: string;
    width: number;
    height: number;
    extension: string;
    bytesWritten: number;
    streamedToDisk: boolean;
    locationLabel: string;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Instant Share state
  const [shareCopy, setShareCopy] = useState<ShareCopyResult | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    listSavedDriveFolders().then((folders) => {
      setSavedDrives(folders);
      if (folders.length > 0 && canStreamDisk) {
        setSelectedDest((prev) => (prev === "pick-file" ? folders[0].id : prev));
      }
    });
  }, [canStreamDisk]);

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
  const highOomRisk =
    selectedDest === "ram-download" &&
    (estMb >= 150 || config.resolution === "4k" || config.resolution === "2k");

  const triggerDownload = (url: string, filename: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
  };

  const handleAddDrive = async () => {
    try {
      const added = await pickAndSaveDriveFolder();
      if (!added) return;
      setSavedDrives((prev) => [added, ...prev.filter((d) => d.id !== added.id)]);
      setSelectedDest(added.id);
      onNotify(`Added local folder "${added.name}" for direct disk rendering`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not open folder picker", "error");
    }
  };

  const handleRemoveDrive = async (id: string) => {
    await removeSavedDriveFolder(id);
    setSavedDrives((prev) => {
      const next = prev.filter((d) => d.id !== id);
      if (selectedDest === id) {
        setSelectedDest(next[0]?.id || (canStreamDisk ? "pick-file" : "ram-download"));
      }
      return next;
    });
    onNotify("Removed saved drive folder from dropdown");
  };

  const handleStartExport = async () => {
    const target = resolveExportTarget(project, config);
    let writable: FileSystemWritableFileStream | null = null;
    let outName = target.filename;
    let locationLabel = "Browser Downloads";

    if (selectedDest !== "ram-download" && canStreamDisk) {
      try {
        if (selectedDest === "pick-file") {
          const picked = await openWritableViaSavePicker(target.filename, target.extension);
          if (!picked) return; // user canceled OS dialog
          writable = picked.writable;
          outName = picked.fileName;
          locationLabel = picked.locationLabel;
        } else {
          const folder = savedDrives.find((d) => d.id === selectedDest);
          if (!folder) {
            onNotify("Selected drive folder was not found. Pick another location.", "error");
            return;
          }
          const opened = await openWritableInFolder(folder, target.filename);
          writable = opened.writable;
          outName = opened.fileName;
          locationLabel = opened.locationLabel;
        }
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : "Could not open output file on selected drive",
          "error"
        );
        return;
      }
    }

    setExporting(true);
    setProgress(2);
    setBytesWritten(0);
    setActiveStreamMode(writable ? "disk" : "ram");
    setStage(writable ? `Streaming directly to ${locationLabel}…` : "Initializing renderer");
    setExportedResult(null);
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await exportProjectVideo(
        project,
        assets,
        mediaCache,
        config,
        (pct, label, written) => {
          setProgress(pct);
          setStage(label);
          if (typeof written === "number") setBytesWritten(written);
        },
        ctrl.signal,
        writable,
        outName
      );

      if (res.streamedToDisk) {
        setExportedResult({
          ...res,
          locationLabel,
        });
        onNotify(`Rendered straight to "${locationLabel}" (${res.filename})`);
      } else if (res.blob) {
        const url = URL.createObjectURL(res.blob);
        setExportedResult({ ...res, url, locationLabel });
        triggerDownload(url, res.filename);
        onNotify(`Exported ${res.filename} with zero watermark`);
      }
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
    if (exportedResult?.blob && exportedResult.url) {
      const file = new File([exportedResult.blob], exportedResult.filename, {
        type: exportedResult.blob.type || "video/webm",
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            title: project.name,
            text:
              shareCopy?.shortCaption ||
              `Edited in CutFrame (${config.resolution.toUpperCase()}, zero watermark)`,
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
    } else if (exportedResult?.streamedToDisk) {
      onNotify(
        `Your render is already saved in "${exportedResult.locationLabel}" (${exportedResult.filename}) ready to upload.`
      );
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
      const data = await parseApiResponse<ShareCopyResult>(resp);
      setShareCopy(data);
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

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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

                  <div>
                    <span className="text-[11px] font-medium text-[#94A3B8] block mb-1.5">
                      Format ({resolveExportTarget(project, config).extension.toUpperCase()})
                    </span>
                    <select
                      disabled={exporting}
                      value={config.format}
                      onChange={(e) =>
                        setConfig((c) => ({
                          ...c,
                          format: e.target.value as ExportConfig["format"],
                        }))
                      }
                      className="w-full rounded-lg bg-[#171A23] border border-[#262A36] px-3 py-1.5 text-[12px] text-white outline-none"
                    >
                      <option value="auto">Auto (MP4 if supported)</option>
                      <option value="mp4">MP4 (Windows friendly)</option>
                      <option value="webm">WebM (VP9)</option>
                    </select>
                  </div>
                </div>
                {/* Local Drive / Disk-Streaming Destination (Prevents Windows OOM Crashes) */}
                <div className="pt-2 border-t border-[#20242E] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#94A3B8] flex items-center gap-1.5">
                      <HardDrive className="w-3.5 h-3.5 text-[#14B8A6]" />
                      Output Drive / Save Location
                    </span>
                    {canPickDir && (
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={handleAddDrive}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#191C25] hover:bg-[#232836] border border-[#2A2F3D] text-[10px] font-semibold text-[#2DD4BF] disabled:opacity-50"
                        title="Pick any local drive or folder (e.g. D:\\Videos) to add it to this dropdown"
                      >
                        <FolderPlus className="w-3 h-3" />
                        Add Drive / Folder
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      disabled={exporting}
                      value={selectedDest}
                      onChange={(e) => setSelectedDest(e.target.value)}
                      className="flex-1 min-w-0 rounded-lg bg-[#171A23] border border-[#262A36] focus:border-[#14B8A6] px-3 py-2 text-[12px] text-white outline-none"
                    >
                      {savedDrives.length > 0 && (
                        <optgroup label="Saved Local Drives / Folders (Direct to Disk)">
                          {savedDrives.map((d) => (
                            <option key={d.id} value={d.id}>
                              Drive Folder: {d.name} (Stream to Disk · Low RAM)
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {canStreamDisk && (
                        <option value="pick-file">
                          Choose Drive / Location on Render… (Stream to Disk · Low RAM)
                        </option>
                      )}
                      <option value="ram-download">
                        Browser Download (RAM — short clips only)
                      </option>
                    </select>

                    {savedDrives.some((d) => d.id === selectedDest) && (
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => handleRemoveDrive(selectedDest)}
                        title="Remove saved folder from dropdown"
                        className="p-2 rounded-lg bg-[#171A23] hover:bg-[#26161B] border border-[#262A36] text-[#94A3B8] hover:text-[#F87171] disabled:opacity-50 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {!canStreamDisk ? (
                    <p className="text-[10px] text-[#FBBF24] leading-relaxed flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      This browser cannot stream renders directly to a local drive. Use Chrome or Edge on Windows to pick a drive and prevent OOM crashes on large/4K exports.
                    </p>
                  ) : selectedDest !== "ram-download" ? (
                    <p className="text-[10px] text-[#64748B] leading-relaxed">
                      Zero-OOM streaming active: encoded video chunks write directly to your selected local drive every second instead of filling browser RAM.
                    </p>
                  ) : null}

                  {highOomRisk && (
                    <div className="p-2.5 rounded-lg bg-[#422006]/45 border border-[#F59E0B]/50 flex items-start gap-2 text-[11px] text-[#FDE68A]">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-[#FBBF24] mt-0.5" />
                      <span>
                        Estimated ~{estMb} MB in browser RAM can crash Windows tabs with OOM. Select a local drive above (or click <strong>Add Drive / Folder</strong>) to stream directly to disk safely.
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {exporting && (
                <div className="p-4 rounded-xl bg-[#0D0E12] border border-[#242833] space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-[#CBD5E1] font-medium flex items-center gap-2 min-w-0 truncate">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14B8A6] shrink-0" />
                      <span className="truncate">{stage}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[#14B8A6] font-semibold shrink-0">
                      {progress}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#1C202B] overflow-hidden">
                    <div
                      className="h-full bg-[#14B8A6] transition-all duration-150"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#64748B]">
                    <span>
                      {activeStreamMode === "disk"
                        ? "Direct to Disk · Low RAM Mode"
                        : "Browser RAM Buffer"}
                    </span>
                    <span>{formatBytes(bytesWritten)} written</span>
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
                      {formatBytes(exportedResult.bytesWritten)} ·{" "}
                      {exportedResult.streamedToDisk
                        ? `Saved to ${exportedResult.locationLabel}`
                        : "Ready"}
                    </p>
                  </div>
                  {exportedResult.url && (
                    <button
                      onClick={() =>
                        triggerDownload(exportedResult.url!, exportedResult.filename)
                      }
                      className="px-3 py-1.5 rounded-lg bg-[#10B981] text-[#042419] text-[12px] font-bold shrink-0"
                    >
                      Save Again
                    </button>
                  )}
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
                      Cancel Render
                    </button>
                  ) : (
                    <button
                      onClick={handleStartExport}
                      className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412] text-[13px] font-bold"
                    >
                      {selectedDest !== "ram-download" && canStreamDisk ? (
                        <HardDrive className="w-4 h-4 stroke-[2.25]" />
                      ) : (
                        <Download className="w-4 h-4 stroke-[2.5]" />
                      )}
                      {selectedDest !== "ram-download" && canStreamDisk
                        ? `Render ${config.resolution.toUpperCase()} to Disk`
                        : `Render ${config.resolution.toUpperCase()}`}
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
