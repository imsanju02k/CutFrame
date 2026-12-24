import { AudioEnhancement, VoicePresetId } from "../types/editor";

export const DEFAULT_VOICE_FX: AudioEnhancement = {
  preset: "natural",
  noiseReduction: 0,
  voiceIsolation: 0,
  deEsser: 0,
  compressor: 0,
  pitchShift: 0,
  echoAmount: 0,
  autoDuckMusic: true,
};

export function hasActiveVoiceFx(fx: AudioEnhancement | undefined): boolean {
  if (!fx) return false;
  return (
    fx.preset !== "natural" ||
    fx.noiseReduction > 0 ||
    fx.voiceIsolation > 0 ||
    fx.deEsser > 0 ||
    fx.compressor > 0 ||
    fx.echoAmount > 0 ||
    fx.pitchShift !== 0
  );
}

export interface VoicePresetDefinition {
  id: VoicePresetId;
  label: string;
  summary: string;
  settings: AudioEnhancement;
}

export const VOICE_FX_PRESETS: VoicePresetDefinition[] = [
  {
    id: "natural",
    label: "Natural",
    summary: "Bypassed clean signal",
    settings: { ...DEFAULT_VOICE_FX },
  },
  {
    id: "noise-cancel",
    label: "Noise Cancel",
    summary: "Strong rumble & hiss removal",
    settings: {
      preset: "noise-cancel",
      noiseReduction: 82,
      voiceIsolation: 52,
      deEsser: 35,
      compressor: 45,
      pitchShift: 0,
      echoAmount: 0,
      autoDuckMusic: true,
    },
  },
  {
    id: "podcast",
    label: "Podcast Pro",
    summary: "Even level + vocal clarity",
    settings: {
      preset: "podcast",
      noiseReduction: 60,
      voiceIsolation: 75,
      deEsser: 45,
      compressor: 78,
      pitchShift: 0,
      echoAmount: 0,
      autoDuckMusic: true,
    },
  },
  {
    id: "studio-isolate",
    label: "Voice Isolate",
    summary: "Cuts background hum & mud",
    settings: {
      preset: "studio-isolate",
      noiseReduction: 90,
      voiceIsolation: 88,
      deEsser: 50,
      compressor: 65,
      pitchShift: 0,
      echoAmount: 0,
      autoDuckMusic: true,
    },
  },
  {
    id: "deep-radio",
    label: "Deep Radio",
    summary: "Lowered tone + punchy comp",
    settings: {
      preset: "deep-radio",
      noiseReduction: 45,
      voiceIsolation: 60,
      deEsser: 30,
      compressor: 82,
      pitchShift: -2,
      echoAmount: 6,
      autoDuckMusic: true,
    },
  },
  {
    id: "warm-tube",
    label: "Warm Narration",
    summary: "Smooth soft highs & fullness",
    settings: {
      preset: "warm-tube",
      noiseReduction: 40,
      voiceIsolation: 45,
      deEsser: 55,
      compressor: 55,
      pitchShift: -1,
      echoAmount: 4,
      autoDuckMusic: true,
    },
  },
  {
    id: "bright-air",
    label: "Crisp Creator",
    summary: "Bright social hook presence",
    settings: {
      preset: "bright-air",
      noiseReduction: 55,
      voiceIsolation: 85,
      deEsser: 25,
      compressor: 70,
      pitchShift: 1,
      echoAmount: 0,
      autoDuckMusic: true,
    },
  },
  {
    id: "echo-room",
    label: "Room Echo",
    summary: "Subtle atmospheric slapback",
    settings: {
      preset: "echo-room",
      noiseReduction: 35,
      voiceIsolation: 50,
      deEsser: 20,
      compressor: 45,
      pitchShift: 0,
      echoAmount: 42,
      autoDuckMusic: false,
    },
  },
  {
    id: "telephone",
    label: "Lo-Fi Radio",
    summary: "Bandpass meme voice FX",
    settings: {
      preset: "telephone",
      noiseReduction: 100,
      voiceIsolation: 95,
      deEsser: 60,
      compressor: 85,
      pitchShift: 0,
      echoAmount: 0,
      autoDuckMusic: true,
    },
  },
];

export interface VoiceFxNodes {
  input: AudioNode;
  output: GainNode;
  highpass: BiquadFilterNode;
  mudCut: BiquadFilterNode;
  presence: BiquadFilterNode;
  deEsser: BiquadFilterNode;
  lowpass: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  dryGain: GainNode;
  delay: DelayNode;
  delayFeedback: GainNode;
  wetGain: GainNode;
}

export function createVoiceFxNodes(ctx: BaseAudioContext): VoiceFxNodes {
  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.Q.value = 0.72;

  const mudCut = ctx.createBiquadFilter();
  mudCut.type = "peaking";
  mudCut.frequency.value = 280;
  mudCut.Q.value = 1.4;

  const presence = ctx.createBiquadFilter();
  presence.type = "peaking";
  presence.frequency.value = 3200;
  presence.Q.value = 1.1;

  const deEsser = ctx.createBiquadFilter();
  deEsser.type = "peaking";
  deEsser.frequency.value = 6500;
  deEsser.Q.value = 2.6;

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.Q.value = 0.65;

  const compressor = ctx.createDynamicsCompressor();
  compressor.attack.value = 0.008;
  compressor.release.value = 0.16;

  const dryGain = ctx.createGain();
  const wetGain = ctx.createGain();
  const delay = ctx.createDelay(1.0);
  delay.delayTime.value = 0.16;
  const delayFeedback = ctx.createGain();
  const output = ctx.createGain();

  highpass.connect(mudCut);
  mudCut.connect(presence);
  presence.connect(deEsser);
  deEsser.connect(lowpass);
  lowpass.connect(compressor);

  compressor.connect(dryGain);
  dryGain.connect(output);

  compressor.connect(delay);
  delay.connect(delayFeedback);
  delayFeedback.connect(delay);
  delay.connect(wetGain);
  wetGain.connect(output);

  return {
    input: highpass,
    output,
    highpass,
    mudCut,
    presence,
    deEsser,
    lowpass,
    compressor,
    dryGain,
    delay,
    delayFeedback,
    wetGain,
  };
}

export function applyVoiceFxParams(
  nodes: VoiceFxNodes,
  fx: AudioEnhancement | undefined,
  baseVolume: number
): void {
  const s = fx || DEFAULT_VOICE_FX;
  const nr = Math.max(0, Math.min(100, s.noiseReduction)) / 100;
  const vi = Math.max(0, Math.min(100, s.voiceIsolation)) / 100;
  const de = Math.max(0, Math.min(100, s.deEsser)) / 100;
  const comp = Math.max(0, Math.min(100, s.compressor)) / 100;
  const echo = Math.max(0, Math.min(100, s.echoAmount)) / 100;

  if (s.preset === "telephone") {
    nodes.highpass.frequency.value = 520;
    nodes.lowpass.frequency.value = 3400;
    nodes.mudCut.gain.value = -8;
    nodes.presence.gain.value = 6.5;
  } else {
    // High-pass removes AC rumble, mic bumps, traffic hum
    nodes.highpass.frequency.value = 25 + nr * 155;
    // Low-pass tames broadband fan/hiss noise
    nodes.lowpass.frequency.value = 18000 - nr * 10200;
    // Vocal isolation scoops boxiness and elevates speech intelligibility
    nodes.mudCut.gain.value = -vi * 5.2;
    nodes.presence.gain.value = vi * 7.2;
  }

  nodes.deEsser.gain.value = -de * 9.5;

  nodes.compressor.threshold.value = -6 - comp * 24;
  nodes.compressor.ratio.value = 1.2 + comp * 6.8;
  nodes.compressor.knee.value = 18;

  nodes.dryGain.gain.value = 1 - echo * 0.25;
  nodes.wetGain.gain.value = echo * 0.42;
  nodes.delayFeedback.gain.value = echo * 0.34;

  // Makeup gain keeps processed voices crisp & loud
  const makeup = 1 + comp * 0.32;
  nodes.output.gain.value = Math.max(0, Math.min(1.6, baseVolume * makeup));
}

export function semitonesToRate(semitones: number): number {
  const clamped = Math.max(-6, Math.min(6, semitones || 0));
  return Math.pow(2, clamped / 12);
}

function writeString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export async function renderCleanedAudioWav(
  url: string,
  fx: AudioEnhancement,
  trimStart = 0,
  trimEnd?: number
): Promise<Blob> {
  const resp = await fetch(url);
  const raw = await resp.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const probe = new AudioCtx();
  const decoded = await probe.decodeAudioData(raw);
  await probe.close();

  const start = Math.max(0, Math.min(decoded.duration - 0.1, trimStart));
  const end = Math.max(start + 0.1, Math.min(decoded.duration, trimEnd ?? decoded.duration));
  const dur = end - start;
  const rate = semitonesToRate(fx.pitchShift);
  const outSamples = Math.max(1, Math.ceil((dur / rate) * decoded.sampleRate));

  const offline = new OfflineAudioContext(
    Math.min(2, decoded.numberOfChannels),
    outSamples,
    decoded.sampleRate
  );
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.playbackRate.value = rate;

  const nodes = createVoiceFxNodes(offline);
  applyVoiceFxParams(nodes, fx, 1);
  src.connect(nodes.input);
  nodes.output.connect(offline.destination);
  src.start(0, start, dur);

  const rendered = await offline.startRendering();
  const numChannels = Math.min(2, rendered.numberOfChannels);
  const sampleRate = rendered.sampleRate;
  const length = rendered.length * numChannels * 2 + 44;
  const buf = new ArrayBuffer(length);
  const view = new DataView(buf);

  writeString(view, 0, "RIFF");
  view.setUint32(4, length - 8, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, rendered.length * numChannels * 2, true);

  const chans: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) chans.push(rendered.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < rendered.length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, chans[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buf], { type: "audio/wav" });
}
