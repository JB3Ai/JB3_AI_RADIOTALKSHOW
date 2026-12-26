/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { buildAmbientBedGraph, type AmbientBedMode } from "./ambientBed";

function encodeMonoBufferToWav(samples: Float32Array, sampleRate: number): Blob {
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(pos + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    // Soft clip limiter to prevent harsh digital distortion after summing voice + bed
    const x = samples[i];
    const limited = x > 0.98 ? 0.98 + 0.02 * Math.tanh((x - 0.98) * 10) : x < -0.98 ? -0.98 + 0.02 * Math.tanh((x + 0.98) * 10) : x;
    const clamped = Math.max(-1, Math.min(1, limited));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * Mixes the selected procedural ambient bed directly into a voice WAV Blob
 * using OfflineAudioContext so exported files (download, Cloud Storage, Drive)
 * match the live studio playback mix.
 */
export async function mixAmbientBedIntoWav(
  voiceBlob: Blob,
  mode: AmbientBedMode,
  ambientVolume: number
): Promise<Blob> {
  if (mode === "off" || ambientVolume <= 0.005) {
    return voiceBlob;
  }

  const OfflineCtx =
    window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  if (!OfflineCtx) {
    return voiceBlob;
  }

  const arrayBuffer = await voiceBlob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const decodeCtx = new AudioCtx();
  let voiceBuffer: AudioBuffer;
  try {
    voiceBuffer = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    decodeCtx.close().catch(() => {});
  }

  const targetRate = Math.min(24000, Math.max(16000, voiceBuffer.sampleRate || 22050));
  const tailSeconds = 0.8;
  const totalDuration = voiceBuffer.duration + tailSeconds;
  const frameCount = Math.ceil(totalDuration * targetRate);

  const offline = new OfflineCtx(1, frameCount, targetRate);

  // Voice stem
  const voiceSource = offline.createBufferSource();
  voiceSource.buffer = voiceBuffer;
  const voiceGain = offline.createGain();
  voiceGain.gain.value = 1;
  voiceSource.connect(voiceGain);
  voiceGain.connect(offline.destination);
  voiceSource.start(0);

  // Procedural ambient bed stem with gentle intro fade-in and outro fade-out
  const bedGain = offline.createGain();
  const targetBedGain = Math.max(0.0001, Math.min(1, ambientVolume) * 0.35);
  const fadeInEnd = Math.min(0.8, totalDuration * 0.25);
  const fadeOutStart = Math.max(fadeInEnd, totalDuration - 1.4);

  bedGain.gain.setValueAtTime(0.0001, 0);
  bedGain.gain.linearRampToValueAtTime(targetBedGain, fadeInEnd);
  bedGain.gain.setValueAtTime(targetBedGain, fadeOutStart);
  bedGain.gain.linearRampToValueAtTime(0.0001, totalDuration);
  bedGain.connect(offline.destination);

  buildAmbientBedGraph(offline, bedGain, mode);

  const rendered = await offline.startRendering();
  return encodeMonoBufferToWav(rendered.getChannelData(0), rendered.sampleRate);
}
