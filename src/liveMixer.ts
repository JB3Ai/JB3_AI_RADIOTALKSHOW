/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getOrCreateSharedAudioGraph, setSharedHostGain } from "./audioGraph";

export interface LiveTakeResult {
  masterWavBlob: Blob;
  micClipBlob: Blob | null;
  durationSeconds: number;
  micDurationSeconds: number;
}

function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[idx] ?? 0;
    const b = input[Math.min(input.length - 1, idx + 1)] ?? a;
    output[i] = a + (b - a) * frac;
  }
  return output;
}

function mergeChunks(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function encodeMonoPcmToWav(samples: Float32Array, sampleRate: number): Blob {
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
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * Real-time one-take live broadcast mixer.
 * Captures host playback + subtle transition chimes + microphone into a single
 * synchronized WAV while also keeping an isolated mic clip for optional
 * transcription & AI host reaction generation.
 *
 * NOTE: The user's microphone is NEVER routed to ctx.destination (speakers)
 * to prevent echo/feedback howl.
 */
export class LiveBroadcastMixer {
  private ctx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micGain: GainNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private mixBus: GainNode | null = null;
  private mixProcessor: ScriptProcessorNode | null = null;
  private micProcessor: ScriptProcessorNode | null = null;
  private silentSink: GainNode | null = null;
  private hostGainTap: GainNode | null = null;
  private hostGainRef: GainNode | null = null;

  private masterChunks: Float32Array[] = [];
  private micChunks: Float32Array[] = [];
  private sampleRate = 48000;
  private micHot = false;
  private active = false;
  private startedAt = 0;
  private micActiveSamples = 0;

  async start(audioEl: HTMLAudioElement): Promise<void> {
    if (this.active) return;

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone recording is not supported in this browser.");
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const graph = getOrCreateSharedAudioGraph(audioEl);
    if (!graph) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error("Web Audio API is unavailable in this browser.");
    }

    const ctx = graph.ctx;
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }

    this.ctx = ctx;
    this.sampleRate = ctx.sampleRate || 48000;
    this.micStream = stream;
    this.hostGainRef = graph.hostGain;
    this.masterChunks = [];
    this.micChunks = [];
    this.micActiveSamples = 0;
    this.micHot = false;

    const mixBus = ctx.createGain();
    mixBus.gain.value = 1;
    this.mixBus = mixBus;

    // Tap host audio into mixBus (without altering speaker playback)
    const hostTap = ctx.createGain();
    hostTap.gain.value = 1;
    graph.hostGain.connect(hostTap);
    hostTap.connect(mixBus);
    this.hostGainTap = hostTap;

    // Mic chain: mic -> micAnalyser (always live for VU check) -> micGain (0 when not jumped-in) -> mixBus
    const micSource = ctx.createMediaStreamSource(stream);
    const micAnalyser = ctx.createAnalyser();
    micAnalyser.fftSize = 256;
    micAnalyser.smoothingTimeConstant = 0.65;

    const micGain = ctx.createGain();
    micGain.gain.value = 0;

    micSource.connect(micAnalyser);
    micAnalyser.connect(micGain);
    micGain.connect(mixBus);

    this.micSource = micSource;
    this.micAnalyser = micAnalyser;
    this.micGain = micGain;

    // Silent sink keeps ScriptProcessorNode running without echoing mic to speakers
    const silentSink = ctx.createGain();
    silentSink.gain.value = 0;
    silentSink.connect(ctx.destination);
    this.silentSink = silentSink;

    // Master mix capture
    const mixProcessor = ctx.createScriptProcessor(4096, 1, 1);
    mixProcessor.onaudioprocess = (event) => {
      if (!this.active) return;
      const input = event.inputBuffer.getChannelData(0);
      this.masterChunks.push(new Float32Array(input));
    };
    mixBus.connect(mixProcessor);
    mixProcessor.connect(silentSink);
    this.mixProcessor = mixProcessor;

    // Isolated mic clip capture (records only while micHot is true)
    const micProcessor = ctx.createScriptProcessor(4096, 1, 1);
    micProcessor.onaudioprocess = (event) => {
      if (!this.active || !this.micHot) return;
      const input = event.inputBuffer.getChannelData(0);
      this.micChunks.push(new Float32Array(input));
      this.micActiveSamples += input.length;
    };
    micGain.connect(micProcessor);
    micProcessor.connect(silentSink);
    this.micProcessor = micProcessor;

    this.active = true;
    this.startedAt = performance.now();
  }

  /** Toggle live microphone open/closed and optionally duck AI host audio (-15 dB). */
  setMicHot(hot: boolean, duckHosts: boolean): void {
    this.micHot = hot;
    if (!this.ctx || !this.micGain) return;
    const now = this.ctx.currentTime;
    this.micGain.gain.cancelScheduledValues(now);
    this.micGain.gain.setValueAtTime(this.micGain.gain.value, now);
    this.micGain.gain.linearRampToValueAtTime(hot ? 1 : 0, now + 0.04);

    if (duckHosts) {
      setSharedHostGain(hot ? 0.16 : 1, 0.14);
    } else {
      setSharedHostGain(1, 0.12);
    }
  }

  /** Play a subtle studio cue chime into both the speakers and the live master mix. */
  playCueChime(kind: "enter" | "exit" = "enter"): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = kind === "enter" ? [523.25, 659.25] : [659.25, 523.25];
    notes.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.07, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.22);
      osc.connect(gain);
      gain.connect(this.ctx!.destination);
      if (this.mixBus) gain.connect(this.mixBus);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.24);
    });
  }

  /** Read normalized mic RMS level (0..1) for live VU meter. */
  getMicLevel(): number {
    if (!this.micAnalyser) return 0;
    const buf = new Uint8Array(this.micAnalyser.fftSize);
    this.micAnalyser.getByteTimeDomainData(buf);
    let sumSq = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / buf.length);
    return Math.min(1, rms * 3.8);
  }

  isRunning(): boolean {
    return this.active;
  }

  getElapsedSeconds(): number {
    if (!this.active) return 0;
    return (performance.now() - this.startedAt) / 1000;
  }

  async finish(): Promise<LiveTakeResult> {
    const durationSeconds = this.getElapsedSeconds();
    const rate = this.sampleRate;
    const capturedMaster = mergeChunks(this.masterChunks);
    const capturedMic = mergeChunks(this.micChunks);
    const micDurationSeconds = this.micActiveSamples / rate;

    this.teardown();

    const master22k = resampleLinear(capturedMaster, rate, 22050);
    const masterWavBlob = encodeMonoPcmToWav(master22k, 22050);

    let micClipBlob: Blob | null = null;
    if (capturedMic.length > Math.round(rate * 0.35)) {
      const mic16k = resampleLinear(capturedMic, rate, 16000);
      micClipBlob = encodeMonoPcmToWav(mic16k, 16000);
    }

    return {
      masterWavBlob,
      micClipBlob,
      durationSeconds,
      micDurationSeconds,
    };
  }

  cancel(): void {
    this.teardown();
  }

  private teardown(): void {
    this.active = false;
    this.micHot = false;
    try {
      setSharedHostGain(1, 0.08);
    } catch {
      // ignore
    }
    try {
      this.mixProcessor?.disconnect();
      this.micProcessor?.disconnect();
      this.micSource?.disconnect();
      this.micAnalyser?.disconnect();
      this.micGain?.disconnect();
      this.silentSink?.disconnect();
      if (this.hostGainRef && this.hostGainTap) {
        this.hostGainRef.disconnect(this.hostGainTap);
      }
      this.hostGainTap?.disconnect();
      this.mixBus?.disconnect();
    } catch {
      // ignore node cleanup errors
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    this.mixProcessor = null;
    this.micProcessor = null;
    this.micSource = null;
    this.micAnalyser = null;
    this.micGain = null;
    this.silentSink = null;
    this.hostGainTap = null;
    this.mixBus = null;
    this.masterChunks = [];
    this.micChunks = [];
  }
}
