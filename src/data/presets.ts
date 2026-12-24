import {
  AspectRatio,
  CaptionStylePreset,
  ChromaKeySettings,
  EditorProject,
  EditorTemplate,
  FilterSettings,
  StickerOverlay,
  StickerPresetId,
  TextOverlay,
  TimelineClip,
} from "../types/editor";

import deskImg from "../assets/images/tech_studio_desk_1798098101534.jpg";
import laptopImg from "../assets/images/code_closeup_screen_1798098101036.jpg";
import greenScreenImg from "../assets/images/creator_greenscreen_host_1798098103877.jpg";
import cityImg from "../assets/images/neon_city_broll_1798098103480.jpg";
import unboxImg from "../assets/images/minimal_gadget_unbox_1798098106826.jpg";

export const BUILTIN_IMAGES = {
  desk: deskImg,
  laptop: laptopImg,
  greenscreen: greenScreenImg,
  city: cityImg,
  unbox: unboxImg,
};

export const DEFAULT_FILTERS: FilterSettings = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  blur: 0,
  vignette: 0,
  grayscale: 0,
};

export const DEFAULT_CHROMA_KEY: ChromaKeySettings = {
  enabled: false,
  keyColor: "#00b140",
  similarity: 0.34,
  smoothness: 0.08,
  spillSuppression: 0.6,
  bgMode: "asset",
  bgColor: "#0d0e12",
  bgAssetId: "builtin-city",
};

export const BUILTIN_ASSETS = [
  {
    id: "builtin-desk",
    name: "Studio Desk Setup",
    kind: "image" as const,
    source: "builtin" as const,
    url: BUILTIN_IMAGES.desk,
    mimeType: "image/jpeg",
    duration: 4.5,
    width: 1920,
    height: 1080,
    category: "broll" as const,
    createdAt: 1700000000001,
  },
  {
    id: "builtin-laptop",
    name: "OLED UI Closeup",
    kind: "image" as const,
    source: "builtin" as const,
    url: BUILTIN_IMAGES.laptop,
    mimeType: "image/jpeg",
    duration: 4.0,
    width: 1920,
    height: 1080,
    category: "broll" as const,
    createdAt: 1700000000002,
  },
  {
    id: "builtin-greenscreen",
    name: "Host Green Screen",
    kind: "image" as const,
    source: "builtin" as const,
    url: BUILTIN_IMAGES.greenscreen,
    mimeType: "image/jpeg",
    duration: 5.0,
    width: 1920,
    height: 1080,
    category: "greenscreen" as const,
    createdAt: 1700000000003,
  },
  {
    id: "builtin-city",
    name: "Blue Hour Skyline",
    kind: "image" as const,
    source: "builtin" as const,
    url: BUILTIN_IMAGES.city,
    mimeType: "image/jpeg",
    duration: 4.0,
    width: 1920,
    height: 1080,
    category: "broll" as const,
    createdAt: 1700000000004,
  },
  {
    id: "builtin-unbox",
    name: "Gadget Flat-Lay 9:16",
    kind: "image" as const,
    source: "builtin" as const,
    url: BUILTIN_IMAGES.unbox,
    mimeType: "image/jpeg",
    duration: 4.0,
    width: 1080,
    height: 1920,
    category: "broll" as const,
    createdAt: 1700000000005,
  },
];

export const BUILTIN_MUSIC_TRACKS = [
  {
    id: "synth-tech-pulse",
    name: "Tech Pulse",
    mood: "Modern Electronic",
    bpm: 118,
    duration: 16,
  },
  {
    id: "synth-lofi-focus",
    name: "Lo-Fi Studio",
    mood: "Warm Rhodes Chill",
    bpm: 86,
    duration: 16,
  },
  {
    id: "synth-ambient-horizon",
    name: "Ambient Horizon",
    mood: "Cinematic Pad",
    bpm: 72,
    duration: 16,
  },
  {
    id: "synth-creator-intro",
    name: "Crisp Opener",
    mood: "Upbeat Bass Groove",
    bpm: 124,
    duration: 14,
  },
];

export const VOICEOVER_VOICES = [
  { id: "Kore", label: "Kore", tone: "Clear, crisp narrator" },
  { id: "Puck", label: "Puck", tone: "Upbeat tech creator" },
  { id: "Charon", label: "Charon", tone: "Deep documentary voice" },
  { id: "Fenrir", label: "Fenrir", tone: "Bold energetic host" },
  { id: "Zephyr", label: "Zephyr", tone: "Calm tutorial guide" },
];

export const FILTER_PRESETS: Array<{
  id: string;
  name: string;
  filters: FilterSettings;
}> = [
  { id: "natural", name: "Natural", filters: { ...DEFAULT_FILTERS } },
  {
    id: "studio-crisp",
    name: "Studio Crisp",
    filters: {
      brightness: 104,
      contrast: 114,
      saturation: 110,
      warmth: -4,
      blur: 0,
      vignette: 14,
      grayscale: 0,
    },
  },
  {
    id: "cinema-teal",
    name: "Cinema Cool",
    filters: {
      brightness: 96,
      contrast: 122,
      saturation: 92,
      warmth: -18,
      blur: 0,
      vignette: 32,
      grayscale: 0,
    },
  },
  {
    id: "warm-desk",
    name: "Warm Desk",
    filters: {
      brightness: 106,
      contrast: 108,
      saturation: 118,
      warmth: 20,
      blur: 0,
      vignette: 18,
      grayscale: 0,
    },
  },
  {
    id: "mono-doc",
    name: "Mono Doc",
    filters: {
      brightness: 102,
      contrast: 128,
      saturation: 0,
      warmth: 0,
      blur: 0,
      vignette: 26,
      grayscale: 100,
    },
  },
  {
    id: "punch-reel",
    name: "Punch Reel",
    filters: {
      brightness: 108,
      contrast: 126,
      saturation: 132,
      warmth: 6,
      blur: 0,
      vignette: 10,
      grayscale: 0,
    },
  },
];

export const TRANSITION_OPTIONS = [
  { id: "none", label: "Cut" },
  { id: "fade", label: "Crossfade" },
  { id: "dip", label: "Dip Black" },
  { id: "slide-left", label: "Slide Left" },
  { id: "slide-right", label: "Slide Right" },
  { id: "zoom", label: "Zoom In" },
  { id: "wipe", label: "Linear Wipe" },
] as const;

export const ANIMATION_OPTIONS = [
  { id: "none", label: "Static" },
  { id: "fade", label: "Fade" },
  { id: "pop", label: "Pop Bounce" },
  { id: "slide-up", label: "Slide Up" },
  { id: "slide-down", label: "Slide Down" },
  { id: "zoom", label: "Scale Zoom" },
  { id: "typewriter", label: "Typewriter" },
  { id: "karaoke", label: "Word Highlight" },
] as const;

export const CAPTION_PRESETS: Record<
  CaptionStylePreset,
  {
    label: string;
    color: string;
    highlightColor: string;
    bgColor: string;
    bgOpacity: number;
    fontWeight: 500 | 600 | 700 | 800;
    fontSize: number;
  }
> = {
  "bold-creator": {
    label: "Bold Creator",
    color: "#FFFFFF",
    highlightColor: "#14B8A6",
    bgColor: "#0D0E12",
    bgOpacity: 0.72,
    fontWeight: 800,
    fontSize: 54,
  },
  "tech-minimal": {
    label: "Tech Minimal",
    color: "#F8FAFC",
    highlightColor: "#38BDF8",
    bgColor: "#111318",
    bgOpacity: 0.85,
    fontWeight: 600,
    fontSize: 42,
  },
  "kinetic-amber": {
    label: "Kinetic Amber",
    color: "#FFFFFF",
    highlightColor: "#F59E0B",
    bgColor: "#000000",
    bgOpacity: 0.65,
    fontWeight: 800,
    fontSize: 56,
  },
  "clean-subtitle": {
    label: "Subtitle Clean",
    color: "#F1F5F9",
    highlightColor: "#14B8A6",
    bgColor: "#000000",
    bgOpacity: 0.58,
    fontWeight: 500,
    fontSize: 38,
  },
};

export function createClipFromAsset(
  asset: {
    id: string;
    name: string;
    kind: "video" | "image";
    duration: number;
    category?: string;
  },
  overrides?: Partial<TimelineClip>
): TimelineClip {
  const isGreenScreen = asset.category === "greenscreen";
  return {
    id: `clip-${Math.random().toString(36).slice(2, 9)}`,
    assetId: asset.id,
    name: asset.name,
    kind: asset.kind,
    sourceDuration: asset.duration,
    trimStart: 0,
    trimEnd: asset.duration,
    speed: 1,
    volume: 1,
    muted: false,
    fit: "cover",
    motion: asset.kind === "image" ? (isGreenScreen ? "none" : "ken-burns-in") : "none",
    transitionIn: "fade",
    transitionDuration: 0.45,
    filters: { ...DEFAULT_FILTERS },
    chromaKey: isGreenScreen
      ? { ...DEFAULT_CHROMA_KEY, enabled: true }
      : { ...DEFAULT_CHROMA_KEY },
    ...overrides,
  };
}

export function createTextOverlay(
  text: string,
  startTime: number,
  duration: number,
  kind: "title" | "caption" = "caption",
  preset: CaptionStylePreset = "bold-creator",
  overrides?: Partial<TextOverlay>
): TextOverlay {
  const p = CAPTION_PRESETS[preset];
  return {
    id: `txt-${Math.random().toString(36).slice(2, 9)}`,
    text,
    kind,
    startTime,
    duration,
    x: 50,
    y: kind === "title" ? 46 : 82,
    fontSize: kind === "title" ? 72 : p.fontSize,
    fontWeight: p.fontWeight,
    color: p.color,
    highlightColor: p.highlightColor,
    bgColor: p.bgColor,
    bgOpacity: kind === "title" ? 0.45 : p.bgOpacity,
    animation: kind === "title" ? "slide-up" : "karaoke",
    stylePreset: preset,
    align: "center",
    ...overrides,
  };
}

export const ASPECT_RATIO_DIMS: Record<AspectRatio, { w: number; h: number; label: string }> = {
  "16:9": { w: 16, h: 9, label: "YouTube 16:9" },
  "9:16": { w: 9, h: 16, label: "Reels / TikTok 9:16" },
  "1:1": { w: 1, h: 1, label: "Square 1:1" },
  "4:5": { w: 4, h: 5, label: "Portrait 4:5" },
};

export interface StickerPresetItem {
  id: StickerPresetId;
  label: string;
  category: "cta" | "meme";
  defaultText: string;
  accent: string;
  bg: string;
  duration: number;
  y: number;
}

export const STICKER_PRESETS: StickerPresetItem[] = [
  {
    id: "subscribe",
    label: "Subscribe Button",
    category: "cta",
    defaultText: "SUBSCRIBE",
    accent: "#EF4444",
    bg: "#18181B",
    duration: 3.4,
    y: 82,
  },
  {
    id: "like-bell",
    label: "Like & Bell",
    category: "cta",
    defaultText: "LIKE & BELL",
    accent: "#F59E0B",
    bg: "#111827",
    duration: 3.0,
    y: 78,
  },
  {
    id: "thanks",
    label: "Thanks for Watching",
    category: "cta",
    defaultText: "THANKS FOR WATCHING",
    accent: "#14B8A6",
    bg: "#0B1117",
    duration: 3.5,
    y: 50,
  },
  {
    id: "follow",
    label: "Follow for More",
    category: "cta",
    defaultText: "FOLLOW FOR MORE",
    accent: "#06B6D4",
    bg: "#0F172A",
    duration: 2.8,
    y: 80,
  },
  {
    id: "link-bio",
    label: "Link in Bio",
    category: "cta",
    defaultText: "LINK IN BIO",
    accent: "#8B5CF6",
    bg: "#161224",
    duration: 2.8,
    y: 82,
  },
  {
    id: "comment",
    label: "Drop a Comment",
    category: "cta",
    defaultText: "COMMENT BELOW",
    accent: "#38BDF8",
    bg: "#0F172A",
    duration: 3.0,
    y: 80,
  },
  {
    id: "mind-blown",
    label: "Mind Blown",
    category: "meme",
    defaultText: "MIND BLOWN",
    accent: "#F97316",
    bg: "#1C0F0A",
    duration: 2.2,
    y: 28,
  },
  {
    id: "ship-it",
    label: "Ship It!",
    category: "meme",
    defaultText: "SHIP IT!",
    accent: "#10B981",
    bg: "#062019",
    duration: 2.2,
    y: 30,
  },
  {
    id: "big-w",
    label: "Big W",
    category: "meme",
    defaultText: "BIG W",
    accent: "#FACC15",
    bg: "#1C1909",
    duration: 2.2,
    y: 28,
  },
  {
    id: "wait-what",
    label: "Wait What?!",
    category: "meme",
    defaultText: "WAIT WHAT?!",
    accent: "#F43F5E",
    bg: "#230B14",
    duration: 2.2,
    y: 30,
  },
  {
    id: "plot-twist",
    label: "Plot Twist",
    category: "meme",
    defaultText: "PLOT TWIST",
    accent: "#A855F7",
    bg: "#180B24",
    duration: 2.5,
    y: 32,
  },
  {
    id: "no-cap",
    label: "100% Real",
    category: "meme",
    defaultText: "NO CAP · 100%",
    accent: "#22C55E",
    bg: "#0A1D12",
    duration: 2.0,
    y: 28,
  },
  {
    id: "buffering",
    label: "Loading Brain...",
    category: "meme",
    defaultText: "LOADING...",
    accent: "#38BDF8",
    bg: "#0B1622",
    duration: 2.8,
    y: 30,
  },
  {
    id: "error-404",
    label: "404 Not Found",
    category: "meme",
    defaultText: "ERROR 404",
    accent: "#FB7185",
    bg: "#111319",
    duration: 2.6,
    y: 34,
  },
];

export function createStickerOverlay(
  presetId: StickerPresetId,
  startTime: number,
  overrides?: Partial<StickerOverlay>
): StickerOverlay {
  const preset = STICKER_PRESETS.find((p) => p.id === presetId);
  return {
    id: `stk-${Math.random().toString(36).slice(2, 9)}`,
    presetId,
    label: preset?.label || "Custom GIF",
    startTime: Number(Math.max(0, startTime).toFixed(2)),
    duration: preset?.duration || 3.0,
    x: 50,
    y: preset?.y ?? 75,
    scale: 1,
    rotation: 0,
    opacity: 1,
    customText: preset?.defaultText,
    ...overrides,
  };
}

export function createDefaultProject(): EditorProject {
  const now = Date.now();
  return {
    id: "proj-starter-tech-review",
    name: "M4 Studio Desk Breakdown",
    description: "Tech creator starter timeline with chroma key commentary, transitions, and animated captions.",
    aspectRatio: "16:9",
    fps: 30,
    backgroundColor: "#0D0E12",
    clips: [
      createClipFromAsset(BUILTIN_ASSETS[0], {
        id: "starter-clip-1",
        trimStart: 0,
        trimEnd: 4,
        transitionIn: "fade",
        motion: "ken-burns-in",
        filters: { ...FILTER_PRESETS[1].filters },
      }),
      createClipFromAsset(BUILTIN_ASSETS[2], {
        id: "starter-clip-2",
        trimStart: 0,
        trimEnd: 4.5,
        transitionIn: "slide-left",
        motion: "none",
        chromaKey: {
          enabled: true,
          keyColor: "#00b140",
          similarity: 0.36,
          smoothness: 0.09,
          spillSuppression: 0.72,
          bgMode: "asset",
          bgColor: "#0f172a",
          bgAssetId: "builtin-city",
        },
      }),
      createClipFromAsset(BUILTIN_ASSETS[1], {
        id: "starter-clip-3",
        trimStart: 0,
        trimEnd: 4,
        transitionIn: "zoom",
        motion: "ken-burns-out",
        filters: { ...FILTER_PRESETS[2].filters },
      }),
    ],
    audioClips: [],
    texts: [
      createTextOverlay("MY 2026 CREATOR DESK", 0.3, 3.2, "title", "tech-minimal", {
        id: "starter-txt-1",
        y: 48,
        fontSize: 74,
        animation: "slide-up",
        bgOpacity: 0.55,
      }),
      createTextOverlay(
        "Chroma key swaps the green backdrop instantly",
        4.2,
        3.9,
        "caption",
        "bold-creator",
        {
          id: "starter-txt-2",
          y: 83,
          animation: "karaoke",
        }
      ),
      createTextOverlay(
        "Exported in 4K with zero watermarks",
        8.7,
        3.4,
        "caption",
        "kinetic-amber",
        {
          id: "starter-txt-3",
          y: 80,
          animation: "pop",
        }
      ),
    ],
    stickers: [
      createStickerOverlay("subscribe", 9.0, {
        id: "starter-stk-1",
        x: 50,
        y: 24,
        scale: 0.95,
        duration: 3.4,
      }),
    ],
    customAssets: [],
    createdAt: now,
    updatedAt: now,
  };
}

export const BUILTIN_TEMPLATES: EditorTemplate[] = [
  {
    id: "tpl-tech-review",
    name: "Tech Review Breakdown",
    category: "Tech Review",
    description: "Sharp 16:9 YouTube opening combining desk B-roll, live chroma-key host, and OLED UI closeup.",
    aspectRatio: "16:9",
    durationLabel: "12.5s",
    previewImage: BUILTIN_IMAGES.desk,
    clips: [
      createClipFromAsset(BUILTIN_ASSETS[0], {
        id: "tpl1-c1",
        trimEnd: 4,
        transitionIn: "fade",
        filters: { ...FILTER_PRESETS[1].filters },
      }),
      createClipFromAsset(BUILTIN_ASSETS[2], {
        id: "tpl1-c2",
        trimEnd: 4.5,
        transitionIn: "slide-left",
        chromaKey: { ...DEFAULT_CHROMA_KEY, enabled: true, bgAssetId: "builtin-city" },
      }),
      createClipFromAsset(BUILTIN_ASSETS[1], {
        id: "tpl1-c3",
        trimEnd: 4,
        transitionIn: "zoom",
        filters: { ...FILTER_PRESETS[2].filters },
      }),
    ],
    audioClips: [],
    texts: [
      createTextOverlay("HONEST 30-DAY REVIEW", 0.2, 3.2, "title", "bold-creator", {
        y: 48,
        fontSize: 72,
      }),
      createTextOverlay("Here is what actually changed my workflow", 4.1, 3.8, "caption", "bold-creator"),
      createTextOverlay("Benchmarks and final verdict", 8.8, 3.2, "caption", "tech-minimal"),
    ],
  },
  {
    id: "tpl-gadget-reel",
    name: "60s Gadget Reel",
    category: "Reels & Shorts",
    description: "Vertical 9:16 social cut tuned for Reels, TikTok, and YouTube Shorts with punchy pop captions.",
    aspectRatio: "9:16",
    durationLabel: "10.5s",
    previewImage: BUILTIN_IMAGES.unbox,
    clips: [
      createClipFromAsset(BUILTIN_ASSETS[4], {
        id: "tpl2-c1",
        trimEnd: 3.5,
        transitionIn: "zoom",
        motion: "ken-burns-in",
        filters: { ...FILTER_PRESETS[5].filters },
      }),
      createClipFromAsset(BUILTIN_ASSETS[1], {
        id: "tpl2-c2",
        trimEnd: 3.5,
        transitionIn: "wipe",
        motion: "pan-right",
        filters: { ...FILTER_PRESETS[5].filters },
      }),
      createClipFromAsset(BUILTIN_ASSETS[0], {
        id: "tpl2-c3",
        trimEnd: 3.5,
        transitionIn: "slide-right",
        motion: "ken-burns-out",
      }),
    ],
    audioClips: [],
    texts: [
      createTextOverlay("3 TOOLS I CARRY DAILY", 0.2, 2.8, "title", "kinetic-amber", {
        y: 28,
        fontSize: 64,
        animation: "pop",
      }),
      createTextOverlay("35mm prime · 2TB NVMe · Wireless lav", 3.6, 3.2, "caption", "bold-creator", {
        y: 78,
        animation: "karaoke",
      }),
      createTextOverlay("Save this kit for your next shoot", 7.2, 3.0, "caption", "kinetic-amber", {
        y: 76,
        animation: "slide-up",
      }),
    ],
  },
  {
    id: "tpl-greenscreen-commentary",
    name: "Chroma Key Commentary",
    category: "Green Screen",
    description: "Host footage with green screen removed over twilight skyline B-roll for news reactions and takes.",
    aspectRatio: "16:9",
    durationLabel: "9.0s",
    previewImage: BUILTIN_IMAGES.greenscreen,
    clips: [
      createClipFromAsset(BUILTIN_ASSETS[2], {
        id: "tpl3-c1",
        trimEnd: 5.0,
        transitionIn: "fade",
        chromaKey: {
          enabled: true,
          keyColor: "#00b140",
          similarity: 0.36,
          smoothness: 0.09,
          spillSuppression: 0.72,
          bgMode: "asset",
          bgColor: "#0f172a",
          bgAssetId: "builtin-city",
        },
      }),
      createClipFromAsset(BUILTIN_ASSETS[3], {
        id: "tpl3-c2",
        trimEnd: 4.0,
        transitionIn: "dip",
        motion: "ken-burns-in",
      }),
    ],
    audioClips: [],
    texts: [
      createTextOverlay("Breaking Tech Take", 0.3, 4.0, "title", "tech-minimal", {
        x: 24,
        y: 20,
        fontSize: 42,
        align: "left",
        animation: "slide-down",
      }),
      createTextOverlay("Swap the backdrop to any uploaded clip", 0.8, 3.8, "caption", "bold-creator"),
      createTextOverlay("Clean edges with spill suppression", 5.2, 3.2, "caption", "clean-subtitle"),
    ],
  },
  {
    id: "tpl-dev-demo",
    name: "Developer Feature Demo",
    category: "Tutorial",
    description: "Clean dark UI showcase built for product launches, SaaS walkthroughs, and changelogs.",
    aspectRatio: "16:9",
    durationLabel: "8.0s",
    previewImage: BUILTIN_IMAGES.laptop,
    clips: [
      createClipFromAsset(BUILTIN_ASSETS[1], {
        id: "tpl4-c1",
        trimEnd: 4.0,
        transitionIn: "fade",
        filters: { ...FILTER_PRESETS[1].filters },
      }),
      createClipFromAsset(BUILTIN_ASSETS[0], {
        id: "tpl4-c2",
        trimEnd: 4.0,
        transitionIn: "slide-left",
        filters: { ...FILTER_PRESETS[1].filters },
      }),
    ],
    audioClips: [],
    texts: [
      createTextOverlay("Ship faster with local-first tools", 0.4, 3.2, "title", "tech-minimal", {
        y: 44,
        fontSize: 60,
        animation: "typewriter",
      }),
      createTextOverlay("Zero uploads required · Instant 4K render", 4.2, 3.3, "caption", "clean-subtitle"),
    ],
  },
  {
    id: "tpl-podcast-square",
    name: "Podcast Quote Square",
    category: "Podcast",
    description: "1:1 feed-ready highlight frame built around kinetic word-by-word captions and moody color grade.",
    aspectRatio: "1:1",
    durationLabel: "8.5s",
    previewImage: BUILTIN_IMAGES.city,
    clips: [
      createClipFromAsset(BUILTIN_ASSETS[3], {
        id: "tpl5-c1",
        trimEnd: 4.5,
        transitionIn: "fade",
        filters: { ...FILTER_PRESETS[2].filters, vignette: 48 },
      }),
      createClipFromAsset(BUILTIN_ASSETS[0], {
        id: "tpl5-c2",
        trimEnd: 4.0,
        transitionIn: "fade",
        filters: { ...FILTER_PRESETS[4].filters },
      }),
    ],
    audioClips: [],
    texts: [
      createTextOverlay(
        "Consistency beats gear every single week",
        0.5,
        3.6,
        "title",
        "kinetic-amber",
        {
          y: 50,
          fontSize: 58,
          animation: "karaoke",
        }
      ),
      createTextOverlay("Keep shipping small cuts in 4K", 4.8, 3.2, "caption", "bold-creator", {
        y: 50,
        fontSize: 52,
        animation: "zoom",
      }),
    ],
  },
];
