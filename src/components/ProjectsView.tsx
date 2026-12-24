import { useRef } from "react";
import { Copy, Download, FolderOpen, Plus, Trash2, Upload } from "lucide-react";
import { EditorProject } from "../types/editor";
import { exportProjectJson, formatBytes, formatTimecode } from "../lib/storage";
import { getProjectDuration } from "../lib/canvasRenderer";

interface ProjectsViewProps {
  projects: EditorProject[];
  activeProjectId: string;
  storageUsage: { count: number; bytes: number };
  onOpenProject: (id: string) => void;
  onCreateProject: () => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onImportProjectJson: (file: File) => void;
}

export default function ProjectsView({
  projects,
  activeProjectId,
  storageUsage,
  onOpenProject,
  onCreateProject,
  onDuplicateProject,
  onDeleteProject,
  onImportProjectJson,
}: ProjectsViewProps) {
  const importRef = useRef<HTMLInputElement>(null);

  return (
    <main className="flex-1 overflow-y-auto bg-[#0D0E12] px-6 py-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#20242E] pb-6">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Local Projects
            </h1>
            <p className="text-[14px] text-[#94A3B8] mt-1 font-mono tabular-nums">
              {projects.length} saved · {storageUsage.count} local media files ·{" "}
              {formatBytes(storageUsage.bytes)} used in IndexedDB
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.[0]) onImportProjectJson(e.target.files[0]);
                e.target.value = "";
              }}
            />
            <button
              onClick={() => importRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1A1D26] hover:bg-[#232836] border border-[#2A2F3D] text-[12px] font-semibold text-[#E2E8F0]"
            >
              <Upload className="w-3.5 h-3.5" />
              Import JSON
            </button>
            <button
              onClick={onCreateProject}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412] text-[12px] font-bold"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              New Project
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[#242833] overflow-hidden bg-[#12141A]">
          <div className="grid grid-cols-[1fr_auto_auto_auto] gap-4 px-4 py-2.5 text-[11px] font-medium text-[#64748B] border-b border-[#20242E] bg-[#151820]">
            <span>Project</span>
            <span className="hidden sm:block text-right w-24">Format</span>
            <span className="text-right w-24">Duration</span>
            <span className="text-right w-40">Actions</span>
          </div>

          <div className="divide-y divide-[#1E222D]">
            {projects.map((p) => {
              const isActive = p.id === activeProjectId;
              const dur = getProjectDuration(p);
              return (
                <div
                  key={p.id}
                  className="grid grid-cols-[1fr_auto_auto_auto] gap-4 items-center px-4 py-3.5 hover:bg-[#181C25] transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-white truncate">
                        {p.name}
                      </span>
                      {isActive && (
                        <span className="text-[11px] text-[#14B8A6] font-medium shrink-0">
                          · Open
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums truncate">
                      {p.clips.length} clips · {p.texts.length} captions · Updated{" "}
                      {new Date(p.updatedAt).toLocaleDateString()}
                    </p>
                  </div>

                  <span className="hidden sm:block text-right w-24 text-[12px] font-mono tabular-nums text-[#94A3B8]">
                    {p.aspectRatio} · {p.fps}p
                  </span>

                  <span className="text-right w-24 text-[12px] font-mono tabular-nums text-[#CBD5E1]">
                    {formatTimecode(dur)}
                  </span>

                  <div className="flex items-center justify-end gap-1 w-40">
                    <button
                      onClick={() => onOpenProject(p.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#1F2430] hover:bg-[#14B8A6] text-[#E2E8F0] hover:text-[#041412] text-[11px] font-semibold transition-colors"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Open
                    </button>
                    <button
                      onClick={() => onDuplicateProject(p.id)}
                      className="p-1.5 rounded-md text-[#94A3B8] hover:text-white hover:bg-[#252B3B]"
                      title="Duplicate project"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => exportProjectJson(p)}
                      className="p-1.5 rounded-md text-[#94A3B8] hover:text-white hover:bg-[#252B3B]"
                      title="Backup project JSON"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    {projects.length > 1 && (
                      <button
                        onClick={() => onDeleteProject(p.id)}
                        className="p-1.5 rounded-md text-[#94A3B8] hover:text-[#F87171] hover:bg-[#DC2626]/15"
                        title="Delete project"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </main>
  );
}
