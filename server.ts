import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

function ensureApiKey(res: express.Response): boolean {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: "Gemini API key is not configured. Check Settings > Secrets.",
    });
    return false;
  }
  return true;
}

function getApiErrorPayload(err: unknown): { status: number; message: string } {
  const message =
    err instanceof Error ? err.message : "Unexpected Gemini API error.";
  const lower = message.toLowerCase();
  if (lower.includes("api_key_invalid") || lower.includes("permission_denied") || lower.includes("403")) {
    return {
      status: 403,
      message: "API key permission denied or invalid. Check Settings > Secrets.",
    };
  }
  if (lower.includes("resource_exhausted") || lower.includes("429") || lower.includes("quota")) {
    return {
      status: 429,
      message: "Rate limit or quota reached for this Gemini model. Wait briefly or review Settings > Secrets.",
    };
  }
  return { status: 500, message };
}

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "");
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "40mb" }));

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "cutframe" });
  });

  // 1. AI Smart Trim & Auto-Merge Best Clips
  app.post("/api/ai/smart-cut", async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const { clips, goal, aspectRatio, targetDuration } = req.body as {
        clips: Array<{
          id: string;
          name: string;
          type: string;
          duration: number;
          hasChromaKey?: boolean;
          notes?: string;
        }>;
        goal?: string;
        aspectRatio?: string;
        targetDuration?: number;
      };

      if (!Array.isArray(clips) || clips.length === 0) {
        res.status(400).json({ error: "Provide at least one clip to optimize." });
        return;
      }

      const safeTarget = Number(targetDuration) > 0 ? Number(targetDuration) : 18;

      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction:
          "You are a senior social-media and tech video editor. Given a list of clips, produce a tight, high-retention edit plan selecting and ordering the strongest clips with optimal trim windows, transitions, and an opening hook title. Keep every trimStart >= 0 and trimEnd <= clip duration with at least 1.5s kept per selected clip.",
        input: JSON.stringify({
          clips: clips.slice(0, 24),
          goal: goal || "High-retention tech creator highlight reel",
          aspectRatio: aspectRatio || "16:9",
          targetTotalSeconds: safeTarget,
        }),
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              summary: { type: "string" },
              hookTitle: { type: "string" },
              orderedClips: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    trimStart: { type: "number" },
                    trimEnd: { type: "number" },
                    transitionIn: {
                      type: "string",
                      enum: ["none", "fade", "dip", "slide-left", "slide-right", "zoom", "wipe"],
                    },
                    reason: { type: "string" },
                  },
                  required: ["id", "trimStart", "trimEnd", "transitionIn", "reason"],
                },
              },
              suggestedCaptions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    text: { type: "string" },
                    start: { type: "number" },
                    end: { type: "number" },
                  },
                  required: ["text", "start", "end"],
                },
              },
            },
            required: ["summary", "hookTitle", "orderedClips", "suggestedCaptions"],
          },
        },
        generation_config: { thinking_level: "low" },
        store: false,
      });

      const parsed = safeParseJson(interaction.output_text, null);
      if (!parsed) {
        res.status(502).json({ error: "Could not parse AI smart-cut plan." });
        return;
      }

      res.json(parsed);
    } catch (err) {
      const payload = getApiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  // 2. AI Auto-Captions (Audio transcription via gemini-3.5-transcribe + timed chunking)
  app.post("/api/ai/transcribe", async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const { audioBase64, mimeType, duration, scriptText, startOffset } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        duration?: number;
        scriptText?: string;
        startOffset?: number;
      };

      const totalDuration = Math.max(2, Number(duration) || 12);
      const offset = Math.max(0, Number(startOffset) || 0);
      let transcript = (scriptText || "").trim();

      if (audioBase64) {
        const cleanBase64 = audioBase64.includes(",")
          ? audioBase64.split(",")[1]
          : audioBase64;
        const allowedMime = mimeType && mimeType.startsWith("audio/") ? mimeType : "audio/wav";

        const trInteraction = await audioAi.interactions.create({
          model: "gemini-3.5-transcribe",
          input: [
            {
              type: "audio",
              data: cleanBase64,
              mime_type: allowedMime,
            },
            {
              type: "text",
              text: "Transcribe this spoken audio accurately with clean punctuation.",
            },
          ],
          store: false,
        });

        transcript = (trInteraction.output_text || "").trim();
      }

      if (!transcript) {
        res.status(400).json({ error: "No speech text or audio payload provided for captions." });
        return;
      }

      const chunkInteraction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction:
          "Split the transcript into punchy, readable social-media video caption segments of 3 to 7 words each. Distribute timestamps cleanly from startOffset to startOffset + totalDuration with zero overlaps.",
        input: JSON.stringify({
          transcript,
          startOffset: offset,
          totalDuration,
        }),
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              transcript: { type: "string" },
              captions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    text: { type: "string" },
                    start: { type: "number" },
                    end: { type: "number" },
                  },
                  required: ["text", "start", "end"],
                },
              },
            },
            required: ["transcript", "captions"],
          },
        },
        generation_config: { thinking_level: "low" },
        store: false,
      });

      const parsed = safeParseJson<{
        transcript: string;
        captions: Array<{ text: string; start: number; end: number }>;
      }>(chunkInteraction.output_text, {
        transcript,
        captions: [
          { text: transcript.slice(0, 70), start: offset, end: offset + totalDuration },
        ],
      });

      res.json(parsed);
    } catch (err) {
      const payload = getApiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  // 3. AI Voiceover Generation (gemini-3.8-flash-lite-tts returning WAV)
  app.post("/api/ai/voiceover", async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const { text, voice, style } = req.body as {
        text?: string;
        voice?: string;
        style?: string;
      };

      const cleanText = (text || "").trim();
      if (!cleanText) {
        res.status(400).json({ error: "Enter a voiceover script before generating." });
        return;
      }

      const validVoices = ["Kore", "Puck", "Charon", "Fenrir", "Zephyr"];
      const selectedVoice = voice && validVoices.includes(voice) ? voice : "Kore";
      const deliveryStyle = (style || "Clear, engaging tech creator narration").slice(0, 120);

      const interaction = await audioAi.interactions.create({
        model: "gemini-3.8-flash-lite-tts",
        input: [
          {
            type: "text",
            text: cleanText.slice(0, 1200),
            annotations: [
              {
                type: "speech_metadata",
                style: deliveryStyle,
              },
            ],
          },
        ],
        response_format: { type: "audio" },
        generation_config: {
          speech_config: [
            {
              language: "en-US",
              voice: selectedVoice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: "Voiceover model did not return audio output." });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || "audio/wav",
        voice: selectedVoice,
      });
    } catch (err) {
      const payload = getApiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  // 4. AI Color Grade, Effects & Transition Style Generator
  app.post("/api/ai/effects", async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const { prompt } = req.body as { prompt?: string };
      if (!prompt || !prompt.trim()) {
        res.status(400).json({ error: "Describe the visual look or mood you want." });
        return;
      }

      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction:
          "You are a film colorist and motion designer. Translate the creator's look description into realistic filter numbers (brightness 60-140, contrast 70-150, saturation 0-170, warmth -40 to 40, blur 0-6, vignette 0-80, grayscale 0-100) plus a fitting transition and caption style.",
        input: prompt.trim().slice(0, 300),
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              presetName: { type: "string" },
              rationale: { type: "string" },
              filters: {
                type: "object",
                properties: {
                  brightness: { type: "number" },
                  contrast: { type: "number" },
                  saturation: { type: "number" },
                  warmth: { type: "number" },
                  blur: { type: "number" },
                  vignette: { type: "number" },
                  grayscale: { type: "number" },
                },
                required: [
                  "brightness",
                  "contrast",
                  "saturation",
                  "warmth",
                  "blur",
                  "vignette",
                  "grayscale",
                ],
              },
              transition: {
                type: "string",
                enum: ["none", "fade", "dip", "slide-left", "slide-right", "zoom", "wipe"],
              },
              captionStyle: {
                type: "string",
                enum: ["bold-creator", "tech-minimal", "kinetic-amber", "clean-subtitle"],
              },
            },
            required: ["presetName", "rationale", "filters", "transition", "captionStyle"],
          },
        },
        generation_config: { thinking_level: "low" },
        store: false,
      });

      const parsed = safeParseJson(interaction.output_text, null);
      if (!parsed) {
        res.status(502).json({ error: "Could not parse AI effect preset." });
        return;
      }

      res.json(parsed);
    } catch (err) {
      const payload = getApiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  // 5. AI Social Share Copy Generator
  app.post("/api/ai/share-copy", async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const { projectTitle, clips, captions, aspectRatio } = req.body as {
        projectTitle?: string;
        clips?: string[];
        captions?: string[];
        aspectRatio?: string;
      };

      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction:
          "Generate sharp, authentic social media publishing copy for a creator video. Avoid hype buzzwords. Return concise title, YouTube description, short reel caption, X/LinkedIn post, and 6 relevant hashtags.",
        input: JSON.stringify({
          projectTitle: projectTitle || "Creator Edit",
          aspectRatio: aspectRatio || "16:9",
          clipNames: (clips || []).slice(0, 12),
          sampleCaptions: (captions || []).slice(0, 10),
        }),
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              title: { type: "string" },
              youtubeDescription: { type: "string" },
              shortCaption: { type: "string" },
              socialPost: { type: "string" },
              hashtags: {
                type: "array",
                items: { type: "string" },
              },
            },
            required: ["title", "youtubeDescription", "shortCaption", "socialPost", "hashtags"],
          },
        },
        generation_config: { thinking_level: "low" },
        store: false,
      });

      const parsed = safeParseJson(interaction.output_text, null);
      if (!parsed) {
        res.status(502).json({ error: "Could not parse AI share copy." });
        return;
      }

      res.json(parsed);
    } catch (err) {
      const payload = getApiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`CutFrame server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
