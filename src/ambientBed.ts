export type AmbientBedMode = "off" | "warm-pad" | "night-rain" | "soft-pulse";

export const AMBIENT_BED_OPTIONS: Array<{ value: AmbientBedMode; label: string }> = [
  { value: "off", label: "Off" },
  { value: "warm-pad", label: "Warm Pad" },
  { value: "night-rain", label: "Night Rain" },
  { value: "soft-pulse", label: "Soft Pulse" },
];

export type AmbientNodeRef = { stop?: () => void; disconnect: () => void };

/**
 * Shared procedural Web Audio bed builder used by both live playback
 * and offline WAV export mastering.
 */
export function buildAmbientBedGraph(
  ctx: BaseAudioContext,
  dest: AudioNode,
  mode: AmbientBedMode
): AmbientNodeRef[] {
  const nodes: AmbientNodeRef[] = [];

  if (mode === "warm-pad") {
    const freqs = [110, 164.81, 207.65, 246.94];
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 340;
    filter.Q.value = 0.8;
    filter.connect(dest);
    nodes.push(filter);

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.09;
    lfoGain.gain.value = 90;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();
    nodes.push(lfo, lfoGain);

    for (const f of freqs) {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = f < 170 ? "triangle" : "sine";
      osc.frequency.value = f;
      oscGain.gain.value = f < 170 ? 0.11 : 0.055;
      osc.connect(oscGain);
      oscGain.connect(filter);
      osc.start();
      nodes.push(osc, oscGain);
    }
    return nodes;
  }

  if (mode === "night-rain") {
    const bufferSize = ctx.sampleRate * 3;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.028 * white) / 1.028;
      lastOut = data[i];
      data[i] *= 2.4;
    }

    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 460;
    filter.Q.value = 0.45;

    const gain = ctx.createGain();
    gain.gain.value = 0.45;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    source.start();
    nodes.push(source, filter, gain);
    return nodes;
  }

  if (mode === "soft-pulse") {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    filter.connect(dest);
    nodes.push(filter);

    const pulseGain = ctx.createGain();
    pulseGain.gain.value = 0.12;
    pulseGain.connect(filter);
    nodes.push(pulseGain);

    const lfo = ctx.createOscillator();
    const lfoAmt = ctx.createGain();
    lfo.type = "sine";
    lfo.frequency.value = 0.65;
    lfoAmt.gain.value = 0.06;
    lfo.connect(lfoAmt);
    lfoAmt.connect(pulseGain.gain);
    lfo.start();
    nodes.push(lfo, lfoAmt);

    for (const f of [98, 146.83, 196]) {
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = f;
      og.gain.value = f === 98 ? 0.5 : 0.25;
      osc.connect(og);
      og.connect(pulseGain);
      osc.start();
      nodes.push(osc, og);
    }
    return nodes;
  }

  return nodes;
}

/**
 * Lightweight procedural Web Audio ambient bed synthesizer.
 * Runs fully client-side with zero external audio files.
 */
export class AmbientBedEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: Array<{ stop?: () => void; disconnect: () => void }> = [];
  private activeMode: AmbientBedMode = "off";
  private volume = 0.22;
  private playing = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0001;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private clearActiveNodes() {
    for (const node of this.activeNodes) {
      try {
        node.stop?.();
      } catch {
        // Already stopped
      }
      try {
        node.disconnect();
      } catch {
        // Already disconnected
      }
    }
    this.activeNodes = [];
  }

  private buildBedGraph(ctx: AudioContext, dest: AudioNode, mode: AmbientBedMode) {
    this.activeNodes = buildAmbientBedGraph(ctx, dest, mode);
  }

  update(mode: AmbientBedMode, isPlaying: boolean, volume: number) {
    this.volume = Math.max(0, Math.min(1, volume));
    this.playing = isPlaying;

    if (!isPlaying || mode === "off") {
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.18);
      }
      if (mode === "off") {
        this.activeMode = "off";
        setTimeout(() => {
          if (this.activeMode === "off" || !this.playing) {
            this.clearActiveNodes();
          }
        }, 300);
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    if (this.activeMode !== mode || this.activeNodes.length === 0) {
      this.clearActiveNodes();
      this.activeMode = mode;
      this.buildBedGraph(ctx, this.masterGain, mode);
    }

    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    // Keep bed subtle under dialogue (max ~0.35 gain at slider 1.0)
    this.masterGain.gain.setTargetAtTime(Math.max(0.0001, this.volume * 0.35), now, 0.25);
  }

  dispose() {
    this.clearActiveNodes();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
    }
  }
}
