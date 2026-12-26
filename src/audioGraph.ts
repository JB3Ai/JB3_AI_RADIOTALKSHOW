/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Shared singleton Web Audio graph for the single <audio> element.
 * Prevents InvalidStateError when both the StudioPlayer visualizer and
 * the Live Broadcast Mixer tap into the same HTMLAudioElement.
 */
interface SharedAudioGraph {
  ctx: AudioContext;
  mediaElement: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  analyser: AnalyserNode;
  hostGain: GainNode;
}

let cachedGraph: SharedAudioGraph | null = null;

export function getOrCreateSharedAudioGraph(audioEl: HTMLAudioElement): SharedAudioGraph | null {
  if (typeof window === "undefined") return null;
  if (cachedGraph && cachedGraph.mediaElement === audioEl) {
    if (cachedGraph.ctx.state === "suspended") {
      cachedGraph.ctx.resume().catch(() => {});
    }
    return cachedGraph;
  }

  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(audioEl);
    const hostGain = ctx.createGain();
    hostGain.gain.value = 1;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.78;

    // Signal path: <audio> -> hostGain -> analyser -> speakers
    source.connect(hostGain);
    hostGain.connect(analyser);
    analyser.connect(ctx.destination);

    cachedGraph = {
      ctx,
      mediaElement: audioEl,
      source,
      analyser,
      hostGain,
    };
    return cachedGraph;
  } catch (err) {
    console.warn("Shared Web Audio graph unavailable:", err);
    return null;
  }
}

export function setSharedHostGain(level: number, rampSeconds = 0.12): void {
  if (!cachedGraph) return;
  const clamped = Math.max(0, Math.min(1.2, level));
  const now = cachedGraph.ctx.currentTime;
  const param = cachedGraph.hostGain.gain;
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(clamped, now + Math.max(0.02, rampSeconds));
}
