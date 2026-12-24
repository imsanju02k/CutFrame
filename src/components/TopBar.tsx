import { useState } from "react";
import { ArrowRightLeft, Check, Download, Film, Share2 } from "lucide-react";
import { StudioView } from "../types/editor";
import { formatTimecode } from "../lib/storage";

interface TopBarProps {
  projectName: string;
  onRenameProject: (name: string) => void;
  activeView: StudioView;
  onChangeView: (view: StudioView) => void;
  lastSavedAt?: number;
  onOpenConverter: () => void;
  onOpenExport: () => void;
  onOpenShare: () => void;
  totalDuration: number;
}

export default function TopBar({
  projectName,
  onRenameProject,
  activeView,
  onChangeView,
  lastSavedAt,
  onOpenConverter,
  onOpenExport,
  onOpenShare,
  totalDuration,
}: TopBarProps) {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed) onRenameProject(trimmed);
    else setDraftName(projectName);
    setEditingName(false);
  };

  const savedLabel = lastSavedAt
    ? `Saved ${new Date(lastSavedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })}`
    : "Local storage active";

  return (
    <header className="h-[52px] shrink-0 flex items-center justify-between gap-6 px-4 bg-[#12141A] border-b border-[#242833] select-none">
      {/* Zone 1: Brand + concise project title */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={() => onChangeView("edit")}
          className="flex items-center gap-2 text-[#F8FAFC] font-bold tracking-tight text-[15px] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B8A6] rounded"
        >
          <span className="w-6 h-6 rounded-md bg-[#14B8A6] text-[#041412] flex items-center justify-center">
            <Film className="w-3.5 h-3.5 stroke-[2.5]" />
          </span>
          CutFrame
        </button>

        <span className="text-[#33394A] shrink-0" aria-hidden="true">
          /
        </span>

        {editingName ? (
          <div className="flex items-center gap-1.5">
            <input
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitName();
                if (e.key === "Escape") {
                  setDraftName(projectName);
                  setEditingName(false);
                }
              }}
              className="bg-[#0D0E12] border border-[#14B8A6] rounded px-2 py-0.5 text-[13px] text-white outline-none w-44 sm:w-56"
            />
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={commitName}
              className="p-1 text-[#14B8A6] hover:bg-[#1C1F27] rounded"
              aria-label="Save project name"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            onClick={() => {
              setDraftName(projectName);
              setEditingName(true);
            }}
            className="text-[13px] font-medium text-[#CBD5E1] hover:text-white truncate max-w-[180px] sm:max-w-[260px] transition-colors text-left"
            title="Click to rename project"
          >
            {projectName}
          </button>
        )}

        <div className="hidden lg:flex items-center gap-2 text-[11px] text-[#64748B] font-mono tabular-nums whitespace-nowrap shrink-0 ml-1">
          <span aria-hidden="true">·</span>
          <span>{formatTimecode(totalDuration)}</span>
          <span aria-hidden="true">·</span>
          <span className="font-sans">{savedLabel}</span>
        </div>
      </div>

      {/* Zone 2: Clean single-line segmented view navigation */}
      <nav
        aria-label="Workspace views"
        className="flex items-center gap-1 p-1 bg-[#0D0E12] border border-[#242833] rounded-lg shrink-0"
      >
        {(
          [
            { id: "edit", label: "Edit" },
            { id: "templates", label: "Templates" },
            { id: "projects", label: "Projects" },
          ] as Array<{ id: StudioView; label: string }>
        ).map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onChangeView(item.id)}
              className={`px-3.5 py-1 text-[12px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B8A6] ${
                active
                  ? "bg-[#1E222D] text-white"
                  : "text-[#94A3B8] hover:text-white"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Convert, Share & Primary Export 4K action */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={onOpenConverter}
          className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-[#CBD5E1] hover:text-white bg-[#1A1D26] hover:bg-[#232734] border border-[#2A2F3D] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B8A6]"
          title="Convert MOV/WebM to MP4 or extract WAV"
        >
          <ArrowRightLeft className="w-3.5 h-3.5 text-[#14B8A6]" />
          Convert
        </button>

        <button
          onClick={onOpenShare}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-[#CBD5E1] hover:text-white bg-[#1A1D26] hover:bg-[#232734] border border-[#2A2F3D] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B8A6]"
        >
          <Share2 className="w-3.5 h-3.5" />
          Share
        </button>

        <button
          onClick={onOpenExport}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-bold text-[#041412] bg-[#14B8A6] hover:bg-[#2DD4BF] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <Download className="w-3.5 h-3.5 stroke-[2.5]" />
          Export 4K
        </button>
      </div>
    </header>
  );
}
