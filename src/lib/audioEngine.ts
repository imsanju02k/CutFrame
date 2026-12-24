// Real client-side Web Audio utilities:
// - Procedural royalty-free creator background music synthesized to real WAV blobs
// - Audio waveform peak extraction
// - Blob <-> base64 conversion for Gemini transcription & TTS persistence

export function base64ToBlob(base64: string, mimeType = "audio/wav"): Blob {
  const clean = base64.includes(",") ? base64.split(",")[1] : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not encode audio blob."));
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function writeString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length * numChannels * 2 + 44;
  const arrayBuffer = new ArrayBuffer(length);
  const view = new DataView(arrayBuffer);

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
  view.setUint32(40, buffer.length * numChannels * 2, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

export async function extractWaveformPeaks(blob: Blob, bars = 64): Promise<number[]> {
  // Skip full RAM decode for large (>40MB) audio files so up to 5GB imports stay instant
  if (blob.size > 40 * 1024 * 1024) {
    return Array.from({ length: bars }, (_, i) =>
      Number((0.22 + 0.56 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.13))).toFixed(3))
    );
  }
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const data = decoded.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / bars));
    const peaks: number[] = [];
    for (let i = 0; i < bars; i++) {
      let max = 0;
      const start = i * step;
      for (let j = 0; j < step && start + j < data.length; j += Math.max(1, Math.floor(step / 64))) {
        const val = Math.abs(data[start + j]);
        if (val > max) max = val;
      }
      peaks.push(Number(Math.min(1, max * 1.15).toFixed(3)));
    }
    await ctx.close();
    return peaks;
  } catch {
    return Array.from({ length: bars }, (_, i) =>
      Number((0.25 + 0.5 * Math.abs(Math.sin(i * 0.45))).toFixed(3))
    );
  }
}

export async function getAudioDurationFromBlob(blob: Blob): Promise<number> {
  // Fast zero-copy metadata duration probe via <audio> element first (works even for 5GB files)
  const viaElement = await new Promise<number | null>((resolve) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("audio");
    a.preload = "metadata";
    const timer = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      resolve(null);
    }, 5000);
    a.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : null;
      URL.revokeObjectURL(url);
      resolve(dur);
    };
    a.onerror = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(null);
    };
    a.src = url;
  });
  if (viaElement !== null) return Number(viaElement.toFixed(2));
  if (blob.size > 40 * 1024 * 1024) return 10;

  try {
    const arrayBuffer = await blob.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const duration = decoded.duration;
    await ctx.close();
    return Number(duration.toFixed(2));
  } catch {
    return 5;
  }
}

export async function generateBuiltInMusicWav(
  trackId: string,
  durationSec = 16
): Promise<{ blob: Blob; duration: number; waveform: number[] }> {
  const sampleRate = 44100;
  const offline = new OfflineAudioContext(2, sampleRate * durationSec, sampleRate);
  const master = offline.createGain();
  master.gain.value = 0.55;
  master.connect(offline.destination);

  const scheduleTone = (
    freq: number,
    start: number,
    dur: number,
    type: OscillatorType,
    gainPeak: number,
    filterFreq = 1800
  ) => {
    const osc = offline.createOscillator();
    const filter = offline.createBiquadFilter();
    const gain = offline.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(filterFreq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainPeak, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(start + dur + 0.04);
  };

  const scheduleKick = (start: number, gainPeak = 0.48) => {
    const osc = offline.createOscillator();
    const gain = offline.createGain();
    osc.frequency.setValueAtTime(135, start);
    osc.frequency.exponentialRampToValueAtTime(38, start + 0.14);
    gain.gain.setValueAtTime(gainPeak, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(start + 0.26);
  };

  const scheduleHat = (start: number, gainPeak = 0.1) => {
    const buf = offline.createBuffer(1, sampleRate * 0.05, sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length);
    }
    const src = offline.createBufferSource();
    src.buffer = buf;
    const hp = offline.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 6500;
    const g = offline.createGain();
    g.gain.value = gainPeak;
    src.connect(hp);
    hp.connect(g);
    g.connect(master);
    src.start(start);
  };

  if (trackId === "synth-tech-pulse") {
    const beat = 60 / 118;
    const bassNotes = [55, 55, 65.41, 73.42, 49, 49, 65.41, 55];
    for (let b = 0; b * beat < durationSec; b++) {
      const t = b * beat;
      scheduleKick(t, 0.42);
      scheduleHat(t + beat * 0.5, 0.08);
      const note = bassNotes[b % bassNotes.length];
      scheduleTone(note, t, beat * 0.72, "sawtooth", 0.22, 650);
      if (b % 2 === 0) {
        scheduleTone(note * 4, t, beat * 0.4, "triangle", 0.1, 2400);
        scheduleTone(note * 6, t + beat * 0.5, beat * 0.35, "sine", 0.08, 3200);
      }
    }
  } else if (trackId === "synth-lofi-focus") {
    const beat = 60 / 86;
    const chords = [
      [220, 261.63, 329.63, 392],
      [174.61, 220, 261.63, 329.63],
      [196, 246.94, 293.66, 392],
      [164.81, 196, 246.94, 293.66],
    ];
    for (let bar = 0; bar * beat * 4 < durationSec; bar++) {
      const t = bar * beat * 4;
      const chord = chords[bar % chords.length];
      chord.forEach((f) => scheduleTone(f, t, beat * 3.8, "sine", 0.09, 1200));
      scheduleKick(t, 0.3);
      scheduleKick(t + beat * 2.5, 0.22);
      scheduleHat(t + beat, 0.05);
      scheduleHat(t + beat * 3, 0.05);
    }
  } else if (trackId === "synth-ambient-horizon") {
    const roots = [110, 130.81, 146.83, 98];
    for (let i = 0; i * 4 < durationSec; i++) {
      const t = i * 4;
      const r = roots[i % roots.length];
      scheduleTone(r, t, 4.4, "sine", 0.18, 520);
      scheduleTone(r * 1.5, t + 0.1, 4.2, "triangle", 0.09, 900);
      scheduleTone(r * 2, t + 0.2, 4.0, "sine", 0.07, 1400);
    }
  } else {
    const beat = 60 / 124;
    const arp = [261.63, 329.63, 392, 523.25];
    for (let b = 0; b * beat < durationSec; b++) {
      const t = b * beat;
      scheduleKick(t, 0.45);
      scheduleHat(t + beat * 0.5, 0.09);
      scheduleTone(65.41 * (b % 8 >= 4 ? 1.122 : 1), t, beat * 0.5, "sawtooth", 0.18, 720);
      scheduleTone(arp[b % arp.length], t, beat * 0.35, "triangle", 0.11, 2800);
      scheduleTone(arp[(b + 2) % arp.length], t + beat * 0.5, beat * 0.3, "sine", 0.08, 3600);
    }
  }

  // Gentle fade out at tail
  master.gain.setValueAtTime(0.55, Math.max(0, durationSec - 1.2));
  master.gain.linearRampToValueAtTime(0.001, durationSec);

  const rendered = await offline.startRendering();
  const wavBlob = encodeAudioBufferToWav(rendered);

  // Extract peaks directly from rendered AudioBuffer
  const data = rendered.getChannelData(0);
  const bars = 64;
  const step = Math.max(1, Math.floor(data.length / bars));
  const waveform: number[] = [];
  for (let i = 0; i < bars; i++) {
    let max = 0;
    const s = i * step;
    for (let j = 0; j < step && s + j < data.length; j += 128) {
      const v = Math.abs(data[s + j]);
      if (v > max) max = v;
    }
    waveform.push(Number(Math.min(1, max * 1.3).toFixed(3)));
  }

  return { blob: wavBlob, duration: durationSec, waveform };
}
