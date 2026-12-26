import * as tts from "@diffusionstudio/vits-web";
import type { VoiceId } from "@diffusionstudio/vits-web";
import type { ScriptSegment } from "./types";

export interface LocalVoicePack {
  id: VoiceId;
  name: string;
  gender: "female" | "male";
  accent: string;
  style: string;
  approxMb: number;
  previewLine: string;
}

// Curated compressed neural Piper/VITS voice packs (2 Female + 2 Male)
export const CURATED_VOICE_PACKS: readonly LocalVoicePack[] = [
  {
    id: "en_US-hfc_female-medium",
    name: "Claire",
    gender: "female",
    accent: "US English",
    style: "Clear studio anchor",
    approxMb: 63,
    previewLine: "Hi, I'm Claire. Clear, crisp studio narration, running completely offline in your browser.",
  },
  {
    id: "en_US-amy-medium",
    name: "Amy",
    gender: "female",
    accent: "US English",
    style: "Warm conversational host",
    approxMb: 63,
    previewLine: "Hey there, I'm Amy. Warm, friendly co-hosting ready whenever you hit play.",
  },
  {
    id: "en_US-ryan-medium",
    name: "Ryan",
    gender: "male",
    accent: "US English",
    style: "Crisp broadcast lead",
    approxMb: 63,
    previewLine: "I'm Ryan. Sharp, confident radio delivery stored right inside your browser.",
  },
  {
    id: "en_US-joe-medium",
    name: "Joe",
    gender: "male",
    accent: "US English",
    style: "Relaxed thoughtful co-host",
    approxMb: 63,
    previewLine: "Hey, I'm Joe. Calm, natural dialogue for deep dives and thoughtful talk radio.",
  },
] as const;

export function stripReactionCuesForLocalTts(text: string): string {
  return text
    .replace(/<(laugh|chuckle|sigh|gasp|breath|pause|whisper|groan|cough|snicker)>/gi, "")
    .replace(/\|([a-zA-Z\s]{1,18})\|/g, "$1,")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export async function listStoredVoicePacks(): Promise<Set<string>> {
  try {
    const keys = await tts.stored();
    return new Set(keys);
  } catch {
    return new Set();
  }
}

export async function downloadVoicePack(
  voiceId: VoiceId,
  onProgress?: (percent: number, loaded: number, total: number) => void
): Promise<void> {
  await tts.download(voiceId, (progress) => {
    const total = progress.total || 0;
    const loaded = progress.loaded || 0;
    const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
    onProgress?.(percent, loaded, total);
  });
}

export async function removeVoicePack(voiceId: VoiceId): Promise<void> {
  await tts.remove(voiceId);
}

export async function clearAllVoicePacks(): Promise<void> {
  await tts.flush();
}

export async function previewLocalVoice(voiceId: VoiceId): Promise<Blob> {
  const pack = CURATED_VOICE_PACKS.find((p) => p.id === voiceId);
  const text = pack?.previewLine || "Welcome to AI Talk Radio, running locally in your browser.";
  return tts.predict({ text, voiceId });
}

function encodeMonoPcmToWav(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, "data");
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[idx] ?? 0;
    const b = input[Math.min(input.length - 1, idx + 1)] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

async function mergeWavBlobs(blobs: Blob[], gapSeconds = 0.28): Promise<Blob> {
  if (blobs.length === 1) return blobs[0];
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const targetRate = 22050;
    const decodedChunks: Float32Array[] = [];
    let totalSamples = 0;
    const gapSamples = Math.round(targetRate * gapSeconds);

    for (let i = 0; i < blobs.length; i++) {
      const arrBuf = await blobs[i].arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrBuf);
      const mono = audioBuf.getChannelData(0);
      const resampled = resampleLinear(mono, audioBuf.sampleRate, targetRate);
      decodedChunks.push(resampled);
      totalSamples += resampled.length;
      if (i < blobs.length - 1) totalSamples += gapSamples;
    }

    const merged = new Float32Array(totalSamples);
    let cursor = 0;
    for (let i = 0; i < decodedChunks.length; i++) {
      merged.set(decodedChunks[i], cursor);
      cursor += decodedChunks[i].length;
      if (i < decodedChunks.length - 1) cursor += gapSamples;
    }

    return encodeMonoPcmToWav(merged, targetRate);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function synthesizeEpisodeWithLocalVits(
  segments: ScriptSegment[],
  options: {
    hostsCount: number;
    hostAName: string;
    hostBName: string;
    hostAVoiceId: VoiceId;
    hostBVoiceId: VoiceId;
    onProgress?: (current: number, total: number, speaker: string) => void;
  }
): Promise<Blob> {
  const blobs: Blob[] = [];
  const lowerB = options.hostBName.trim().toLowerCase();

  const hostSegments = segments.filter((seg) => seg.role !== "listener");
  if (hostSegments.length === 0) {
    throw new Error("No host dialogue segments to synthesize.");
  }

  for (let i = 0; i < hostSegments.length; i++) {
    const seg = hostSegments[i];
    const isHostB =
      options.hostsCount === 2 &&
      (seg.speaker.trim().toLowerCase() === lowerB || seg.speaker.trim().toLowerCase() === "sam");
    const voiceId = isHostB ? options.hostBVoiceId : options.hostAVoiceId;
    const cleanText = stripReactionCuesForLocalTts(seg.text) || seg.text;

    options.onProgress?.(i + 1, hostSegments.length, seg.speaker);
    const wavBlob = await tts.predict({ text: cleanText, voiceId });
    blobs.push(wavBlob);
  }

  return mergeWavBlobs(blobs, 0.28);
}
