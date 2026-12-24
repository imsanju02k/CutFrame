import { useState } from "react";
import { BookmarkPlus, Search, Trash2 } from "lucide-react";
import { EditorTemplate } from "../types/editor";

interface TemplatesViewProps {
  builtInTemplates: EditorTemplate[];
  customTemplates: EditorTemplate[];
  onApplyTemplate: (template: EditorTemplate) => void;
  onSaveCurrentAsTemplate: (name: string, category: EditorTemplate["category"]) => void;
  onDeleteCustomTemplate: (id: string) => void;
}

const CATEGORIES: Array<string> = [
  "All",
  "Tech Review",
  "Reels & Shorts",
  "Green Screen",
  "Tutorial",
  "Podcast",
];

export default function TemplatesView({
  builtInTemplates,
  customTemplates,
  onApplyTemplate,
  onSaveCurrentAsTemplate,
  onDeleteCustomTemplate,
}: TemplatesViewProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] =
    useState<EditorTemplate["category"]>("Tech Review");
  const [showSaveForm, setShowSaveForm] = useState(false);

  const all = [...customTemplates, ...builtInTemplates];
  const filtered = all.filter((tpl) => {
    const matchCat = category === "All" || tpl.category === category;
    const matchQuery =
      !query.trim() ||
      tpl.name.toLowerCase().includes(query.toLowerCase()) ||
      tpl.description.toLowerCase().includes(query.toLowerCase());
    return matchCat && matchQuery;
  });

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onSaveCurrentAsTemplate(newName.trim(), newCategory);
    setNewName("");
    setShowSaveForm(false);
  };

  return (
    <main className="flex-1 overflow-y-auto bg-[#0D0E12] px-6 py-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#20242E] pb-6">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Creator Templates
            </h1>
            <p className="text-[14px] text-[#94A3B8] mt-1">
              Start from editable timelines built for tech reviews, vertical reels, and chroma key commentary.
            </p>
          </div>
          <button
            onClick={() => setShowSaveForm((s) => !s)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412] text-[13px] font-bold whitespace-nowrap shrink-0"
          >
            <BookmarkPlus className="w-4 h-4" />
            Save Current as Template
          </button>
        </div>

        {showSaveForm && (
          <form
            onSubmit={handleSave}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-4 rounded-xl bg-[#14171F] border border-[#262A36]"
          >
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Template name (e.g. Weekly Hardware Brief)"
              className="flex-1 rounded-lg bg-[#0D0E12] border border-[#2A2F3D] focus:border-[#14B8A6] px-3 py-2 text-[13px] text-white outline-none"
            />
            <select
              value={newCategory}
              onChange={(e) =>
                setNewCategory(e.target.value as EditorTemplate["category"])
              }
              className="rounded-lg bg-[#0D0E12] border border-[#2A2F3D] px-3 py-2 text-[13px] text-white outline-none"
            >
              <option value="Tech Review">Tech Review</option>
              <option value="Reels & Shorts">Reels & Shorts</option>
              <option value="Green Screen">Green Screen</option>
              <option value="Tutorial">Tutorial</option>
              <option value="Podcast">Podcast</option>
            </select>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#14B8A6] hover:bg-[#2DD4BF] text-[#041412] text-[13px] font-bold"
            >
              Save Locally
            </button>
          </form>
        )}

        {/* Filter Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#14171F] border border-[#242833] rounded-lg overflow-x-auto">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 text-[12px] font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  category === cat
                    ? "bg-[#222736] text-white"
                    : "text-[#94A3B8] hover:text-white"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-64">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search templates..."
              className="w-full rounded-lg bg-[#14171F] border border-[#242833] focus:border-[#14B8A6] pl-9 pr-3 py-2 text-[12px] text-white outline-none"
            />
          </div>
        </div>

        {/* Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((tpl) => (
            <div
              key={tpl.id}
              className="group rounded-xl overflow-hidden bg-[#14171F] border border-[#242833] hover:border-[#14B8A6]/70 transition-colors flex flex-col"
            >
              <div className="aspect-video bg-[#0A0B0F] relative overflow-hidden">
                {tpl.previewImage ? (
                  <img
                    src={tpl.previewImage}
                    alt={tpl.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#162028] to-[#0D0E12] text-[#64748B] text-[12px] font-medium">
                    Custom Layout · {tpl.aspectRatio}
                  </div>
                )}
              </div>

              <div className="p-4 flex-1 flex flex-col">
                <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                  {tpl.category} · {tpl.aspectRatio} · {tpl.durationLabel}
                  {tpl.isCustom ? " · Custom" : ""}
                </p>
                <h3 className="text-[15px] font-bold text-white mt-1.5">
                  {tpl.name}
                </h3>
                <p className="text-[12px] text-[#94A3B8] mt-1 leading-relaxed flex-1">
                  {tpl.description}
                </p>

                <div className="flex items-center gap-2 mt-4">
                  <button
                    onClick={() => onApplyTemplate(tpl)}
                    className="flex-1 py-2 px-3 rounded-lg bg-[#1F2430] hover:bg-[#14B8A6] text-white hover:text-[#041412] text-[12px] font-semibold transition-colors"
                  >
                    Use Template
                  </button>
                  {tpl.isCustom && (
                    <button
                      onClick={() => onDeleteCustomTemplate(tpl.id)}
                      className="p-2 rounded-lg bg-[#1F2430] hover:bg-[#DC2626]/20 text-[#94A3B8] hover:text-[#F87171] transition-colors"
                      title="Delete custom template"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
