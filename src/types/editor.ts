export type AspectRatio = "16:9" | "9:16" | "1:1" | "4:5";

export type TransitionType =
  | "none"
  | "fade"
  | "dip"
  | "slide-left"
  | "slide-right"
  | "zoom"
  | "wipe";

export type TextAnimation =
  | "none"
  | "fade"
  | "pop"
  | "slide-up"
  | "slide-down"
  | "typewriter"
  | "zoom"
  | "karaoke";

export type CaptionStylePreset =
  | "bold-creator"
  | "tech-minimal"
  | "kinetic-amber"
  | "clean-subtitle";

export type MotionPreset = "none" | "ken-burns-in" | "ken-burns-out" | "pan-right";

export type MediaKind = "video" | "image" | "audio";

export interface FilterSettings {
  brightness: number; // 50 - 150 (100 default)
  contrast: number; // 50 - 160 (100 default)
  saturation: number; // 0 - 180 (100 default)
  warmth: number; // -40 - 40 (0 default)
  blur: number; // 0 - 10 (0 default)
  vignette: number; // 0 - 100 (0 default)
  grayscale: number; // 0 - 100 (0 default)
}

export interface ChromaKeySettings {
  enabled: boolean;
  keyColor: string; // hex e.g. #00b140
  similarity: number; // 0.05 - 0.65
  smoothness: number; // 0.01 - 0.25
  spillSuppression: number; // 0 - 1
  bgMode: "color" | "asset";
  bgColor: string;
  bgAssetId: string | null;
}

export interface MediaAsset {
  id: string;
  name: string;
  kind: MediaKind;
  source: "builtin" | "local" | "generated" | "recorded";
  url?: string; // for builtin or runtime blob URL
  blobKey?: string; // IndexedDB key for local/generated/recorded blobs
  mimeType: string;
  duration: number; // seconds
  width?: number;
  height?: number;
  sizeBytes?: number;
  isSessionOnly?: boolean; // true for >150MB zero-copy local files up to 5GB
  waveform?: number[]; // normalized 0..1 peaks for audio
  category?: "broll" | "greenscreen" | "music" | "voiceover" | "upload";
  createdAt: number;
}

export type VoicePresetId =
  | "natural"
  | "noise-cancel"
  | "podcast"
  | "studio-isolate"
  | "deep-radio"
  | "warm-tube"
  | "bright-air"
  | "echo-room"
  | "telephone";

export interface AudioEnhancement {
  preset: VoicePresetId;
  noiseReduction: number; // 0 - 100 (high-pass rumble + hiss low-pass + gate)
  voiceIsolation: number; // 0 - 100 (presence boost + mud scoop)
  deEsser: number; // 0 - 100 (6.5kHz sibilance cut)
  compressor: number; // 0 - 100 (broadcast dynamics leveling)
  pitchShift: number; // -6 to +6 semitones
  echoAmount: number; // 0 - 100 (subtle delay/echo wetness)
  autoDuckMusic: boolean; // duck music track during voiceover
}

export interface TimelineClip {
  id: string;
  assetId: string;
  name: string;
  kind: "video" | "image";
  sourceDuration: number;
  trimStart: number;
  trimEnd: number;
  speed: number; // 0.5 - 2.0
  volume: number; // 0 - 1
  muted: boolean;
  fit: "cover" | "contain";
  motion: MotionPreset;
  transitionIn: TransitionType;
  transitionDuration: number; // seconds
  filters: FilterSettings;
  chromaKey: ChromaKeySettings;
  voiceFx?: AudioEnhancement;
}

export interface AudioClip {
  id: string;
  assetId: string;
  name: string;
  track: "music" | "voiceover";
  startTime: number; // timeline position in seconds
  sourceDuration: number;
  trimStart: number;
  trimEnd: number;
  volume: number; // 0 - 1
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  muted: boolean;
  waveform?: number[];
  voiceFx?: AudioEnhancement;
}

export interface WordTiming {
  text: string;
  start: number; // relative to overlay startTime (seconds)
  end: number;   // relative to overlay startTime (seconds)
}

export interface TextOverlay {
  id: string;
  text: string;
  kind: "title" | "caption";
  startTime: number;
  duration: number;
  x: number; // 0 - 100 (% of canvas width)
  y: number; // 0 - 100 (% of canvas height)
  fontSize: number; // relative base size at 1080p height
  fontWeight: 500 | 600 | 700 | 800;
  color: string;
  highlightColor: string;
  bgColor: string;
  bgOpacity: number; // 0 - 1
  animation: TextAnimation;
  stylePreset: CaptionStylePreset;
  align: "left" | "center" | "right";
  wordHighlight?: boolean; // highlights the exact spoken word with a pop pill
  words?: WordTiming[];    // optional exact per-word timings
}

export type StickerPresetId =
  | "subscribe"
  | "like-bell"
  | "thanks"
  | "follow"
  | "link-bio"
  | "comment"
  | "mind-blown"
  | "ship-it"
  | "big-w"
  | "wait-what"
  | "plot-twist"
  | "no-cap"
  | "buffering"
  | "error-404"
  | "custom";

export interface StickerOverlay {
  id: string;
  presetId: StickerPresetId;
  label: string;
  assetId?: string; // used for custom uploaded GIF/WebP/PNG memes
  startTime: number;
  duration: number;
  x: number; // 0 - 100 %
  y: number; // 0 - 100 %
  scale: number; // 0.3 - 2.5
  rotation: number; // -45 to 45 deg
  opacity: number; // 0 - 1
  customText?: string;
}

export interface EditorProject {
  id: string;
  name: string;
  description: string;
  aspectRatio: AspectRatio;
  fps: 24 | 30 | 60;
  backgroundColor: string;
  clips: TimelineClip[];
  audioClips: AudioClip[];
  texts: TextOverlay[];
  stickers: StickerOverlay[];
  customAssets: MediaAsset[]; // metadata only; blobs live in IndexedDB
  hiddenAssetIds?: string[]; // built-in starter assets removed from this project's library
  updatedAt: number;
  createdAt: number;
  lastSavedAt?: number;
}

export interface EditorTemplate {
  id: string;
  name: string;
  category: "Tech Review" | "Reels & Shorts" | "Green Screen" | "Tutorial" | "Podcast";
  description: string;
  aspectRatio: AspectRatio;
  durationLabel: string;
  previewImage?: string;
  isCustom?: boolean;
  clips: TimelineClip[];
  audioClips: AudioClip[];
  texts: TextOverlay[];
  stickers?: StickerOverlay[];
}

export type ExportResolution = "720p" | "1080p" | "2k" | "4k";
export type ExportQuality = "standard" | "high" | "master";

export interface ExportConfig {
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  quality: ExportQuality;
  format: "auto" | "webm" | "mp4";
}

export type StudioView = "edit" | "templates" | "projects";

export type SidebarTab =
  | "media"
  | "audio"
  | "text"
  | "stickers"
  | "effects"
  | "chroma"
  | "ai";

export interface SelectedItem {
  type: "clip" | "text" | "audio" | "sticker";
  id: string;
}

export interface SmartCutResult {
  summary: string;
  hookTitle: string;
  orderedClips: Array<{
    id: string;
    trimStart: number;
    trimEnd: number;
    transitionIn: TransitionType;
    reason: string;
  }>;
  suggestedCaptions: Array<{
    text: string;
    start: number;
    end: number;
  }>;
}

export interface ShareCopyResult {
  title: string;
  youtubeDescription: string;
  shortCaption: string;
  socialPost: string;
  hashtags: string[];
}
