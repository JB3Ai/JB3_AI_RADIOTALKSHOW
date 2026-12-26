import * as React from "react";
import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Download,
  RefreshCw,
  Globe,
  Lock,
  CloudUpload,
  Check,
  Loader2,
  Pencil,
  Link2,
  Music,
  Copy,
  ListMusic,
  ImagePlus,
  ExternalLink,
  HardDrive,
} from "lucide-react";
import { formatTime, isSafeHttpUrl, type Episode } from "../types";
import { AMBIENT_BED_OPTIONS, type AmbientBedMode } from "../ambientBed";
import { getOrCreateSharedAudioGraph } from "../audioGraph";

interface StudioPlayerProps {
  episode: Episode;
  audioObjectUrl: string | null;
  hasAudio: boolean;
  audioNeedsRebuild: boolean;
  isRebuildingAudio: boolean;
  isPlaying: boolean;
  isSpeechFallback: boolean;
  currentTime: number;
  duration: number;
  currentSegmentIndex: number;
  playbackSpeed: number;
  volume: number;
  isMuted: boolean;
  audioElementRef: React.RefObject<HTMLAudioElement | null>;
  isSignedIn: boolean;
  isSavedInCloud: boolean;
  isOwner: boolean;
  isSavingCloud: boolean;
  ambientBed: AmbientBedMode;
  ambientVolume: number;
  autoPlayNext: boolean;
  hasNextInQueue: boolean;
  onPlayPause: () => void;
  onReset: () => void;
  onSeekTime: (seconds: number) => void;
  onJumpSegment: (index: number) => void;
  onSpeedChange: (speed: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onAmbientBedChange: (mode: AmbientBedMode) => void;
  onAmbientVolumeChange: (vol: number) => void;
  onToggleAutoPlayNext: () => void;
  onRebuildAudio: () => void;
  onDownloadAudio: () => void;
  onSaveToCloud: () => void;
  onToggleVisibility: () => void;
  onRenameTitle: (title: string) => void;
  onCopyShareLink: () => void;
  onRemixEpisode: () => void;
  onSignIn: () => void;
  coverArtUrl: string | null;
  isGeneratingCover: boolean;
  onGenerateCover: () => void;
  audioSourceLabel?: string;
  isExportingCloud: boolean;
  cloudExportProgress: number;
  isExportingDrive: boolean;
  onExportToCloud: () => void;
  onExportToDrive: () => void;
  includeAmbientInExport: boolean;
  onToggleIncludeAmbientInExport: (val: boolean) => void;
  liveSessionSlot?: React.ReactNode;
}

export function StudioPlayer({
  episode,
  audioObjectUrl,
  hasAudio,
  audioNeedsRebuild,
  isRebuildingAudio,
  isPlaying,
  isSpeechFallback,
  currentTime,
  duration,
  currentSegmentIndex,
  playbackSpeed,
  volume,
  isMuted,
  audioElementRef,
  isSignedIn,
  isSavedInCloud,
  isOwner,
  isSavingCloud,
  ambientBed,
  ambientVolume,
  autoPlayNext,
  hasNextInQueue,
  onPlayPause,
  onReset,
  onSeekTime,
  onJumpSegment,
  onSpeedChange,
  onVolumeChange,
  onToggleMute,
  onAmbientBedChange,
  onAmbientVolumeChange,
  onToggleAutoPlayNext,
  onRebuildAudio,
  onDownloadAudio,
  onSaveToCloud,
  onToggleVisibility,
  onRenameTitle,
  onCopyShareLink,
  onRemixEpisode,
  onSignIn,
  coverArtUrl,
  isGeneratingCover,
  onGenerateCover,
  audioSourceLabel,
  isExportingCloud,
  cloudExportProgress,
  isExportingDrive,
  onExportToCloud,
  onExportToDrive,
  includeAmbientInExport,
  onToggleIncludeAmbientInExport,
  liveSessionSlot,
}: StudioPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const [downloadedFlash, setDownloadedFlash] = useState(false);
  const [copiedLinkFlash, setCopiedLinkFlash] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(episode.title);

  useEffect(() => {
    setDraftTitle(episode.title);
    setIsEditingTitle(false);
  }, [episode.id, episode.title]);

  const commitTitle = () => {
    const cleaned = draftTitle.trim().slice(0, 120);
    setIsEditingTitle(false);
    if (cleaned && cleaned !== episode.title) {
      onRenameTitle(cleaned);
    } else {
      setDraftTitle(episode.title);
    }
  };

  // Connect shared Web Audio API analyser once per audio element instance
  useEffect(() => {
    const audioEl = audioElementRef.current;
    if (!audioEl || !audioObjectUrl || !isPlaying) return;
    const graph = getOrCreateSharedAudioGraph(audioEl);
    if (graph) {
      analyserRef.current = graph.analyser;
    }
  }, [audioElementRef, audioObjectUrl, isPlaying]);

  // Real frequency visualizer (falls back to subtle cadence bars for browser SpeechSynthesis)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const barCount = 48;
    const smoothLevels = new Float32Array(barCount);
    const freqData = new Uint8Array(64);

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(120, Math.floor(rect.width * dpr));
      const targetH = Math.max(40, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const styles = getComputedStyle(canvas);
      const primary = styles.getPropertyValue("--brand-cyan").trim() || "#00ffd1";
      const secondary = styles.getPropertyValue("--brand-teal").trim() || "#00828a";

      ctx.clearRect(0, 0, targetW, targetH);

      const gap = 3 * dpr;
      const barWidth = Math.max(2 * dpr, (targetW - gap * (barCount - 1)) / barCount);

      let hasLiveAnalyser = false;
      if (isPlaying && !isSpeechFallback && analyserRef.current) {
        analyserRef.current.getByteFrequencyData(freqData);
        hasLiveAnalyser = true;
      }

      const grad = ctx.createLinearGradient(0, targetH, 0, 0);
      grad.addColorStop(0, secondary);
      grad.addColorStop(1, primary);
      ctx.fillStyle = grad;

      const now = Date.now() * 0.004;
      for (let i = 0; i < barCount; i++) {
        let level = 0.06;
        if (hasLiveAnalyser) {
          const binIdx = Math.min(freqData.length - 1, Math.floor((i / barCount) * (freqData.length * 0.78)));
          level = Math.max(0.06, freqData[binIdx] / 255);
        } else if (isPlaying) {
          const wave = Math.abs(Math.sin(now + i * 0.28) * Math.cos(now * 0.6 - i * 0.14));
          level = 0.12 + wave * 0.55;
        }
        smoothLevels[i] = smoothLevels[i] * 0.68 + level * 0.32;

        const h = Math.max(3 * dpr, smoothLevels[i] * (targetH - 4 * dpr));
        const x = i * (barWidth + gap);
        const y = (targetH - h) / 2;

        ctx.globalAlpha = isPlaying ? 0.35 + smoothLevels[i] * 0.65 : 0.25;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, h, 2 * dpr);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isSpeechFallback]);

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  const handleScrubClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    onSeekTime(pct * duration);
  };

  const handleDownloadClick = () => {
    onDownloadAudio();
    setDownloadedFlash(true);
    setTimeout(() => setDownloadedFlash(false), 1800);
  };

  const segmentMarkers = React.useMemo(() => {
    const total = episode.segments.reduce((acc, s) => acc + s.durationSeconds, 0);
    if (total <= 0) return [];
    let running = 0;
    return episode.segments.slice(0, -1).map((seg) => {
      running += seg.durationSeconds;
      return (running / total) * 100;
    });
  }, [episode.segments]);

  return (
    <section
      className="rounded-xl bg-brand-panel border border-brand-teal/25 p-4 md:p-5 flex flex-col gap-3.5 shrink-0"
      id="studio-player"
    >
      {/* Title & Cloud Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 flex items-center gap-3">
          {/* Episode Cover Art */}
          <button
            type="button"
            onClick={onGenerateCover}
            disabled={isGeneratingCover}
            title={coverArtUrl ? "Regenerate episode cover art" : "Generate AI episode cover art"}
            aria-label={coverArtUrl ? "Regenerate episode cover art" : "Generate episode cover art"}
            className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden border border-white/10 bg-black/50 shrink-0 group hover:border-brand-cyan/50 transition-colors disabled:opacity-70"
          >
            {coverArtUrl ? (
              <img
                src={coverArtUrl}
                alt={`Cover art for ${episode.title}`}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-zinc-500 group-hover:text-brand-cyan transition-colors">
                {isGeneratingCover ? (
                  <Loader2 className="w-4 h-4 animate-spin text-brand-cyan" />
                ) : (
                  <ImagePlus className="w-4 h-4" />
                )}
                <span className="text-[9px] font-mono uppercase tracking-wider">Art</span>
              </div>
            )}
            {coverArtUrl && (
              <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                {isGeneratingCover ? (
                  <Loader2 className="w-4 h-4 animate-spin text-brand-cyan" />
                ) : (
                  <RefreshCw className="w-4 h-4 text-brand-cyan" />
                )}
              </div>
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-400">
              <span className="text-brand-cyan uppercase tracking-wider font-semibold">
                {hasAudio
                  ? audioNeedsRebuild
                    ? "Audio Outdated"
                    : audioSourceLabel || "Studio WAV"
                  : "Browser Preview"}
              </span>
              <span className="text-zinc-600">•</span>
              <span>
                Turn {currentSegmentIndex + 1} of {episode.segments.length}
              </span>
              {episode.authorName && episode.authorName !== "AI Talk Radio" && (
                <>
                  <span className="text-zinc-600">•</span>
                  <span className="truncate">by {episode.authorName}</span>
                </>
              )}
            </div>
            {isEditingTitle ? (
              <input
                type="text"
                autoFocus
                value={draftTitle}
                maxLength={120}
                onChange={(e) => setDraftTitle(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitTitle();
                  if (e.key === "Escape") {
                    setDraftTitle(episode.title);
                    setIsEditingTitle(false);
                  }
                }}
                aria-label="Episode title"
                className="mt-1 w-full max-w-lg rounded-md bg-black/60 border border-brand-cyan/50 px-2 py-0.5 font-header font-semibold text-zinc-100 text-lg focus:outline-none focus:border-brand-cyan"
              />
            ) : (
              <div className="flex items-center gap-1.5 group mt-0.5 min-w-0">
                <h2
                  onDoubleClick={() => isOwner && setIsEditingTitle(true)}
                  className="font-header font-semibold text-zinc-100 text-base sm:text-lg leading-snug truncate"
                >
                  {episode.title}
                </h2>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => setIsEditingTitle(true)}
                    className="p-1 rounded text-zinc-500 hover:text-brand-cyan opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0"
                    title="Rename episode"
                    aria-label="Rename episode"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Action Bar */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isSavedInCloud && episode.visibility === "shared" && (
            <button
              type="button"
              onClick={() => {
                onCopyShareLink();
                setCopiedLinkFlash(true);
                setTimeout(() => setCopiedLinkFlash(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 transition-colors"
              title="Copy link to this shared episode"
            >
              {copiedLinkFlash ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Copied</span>
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5 text-brand-cyan" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
          )}

          {!isOwner && (
            <button
              type="button"
              onClick={onRemixEpisode}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 transition-colors"
              title="Clone this shared episode so you can edit or customize it"
            >
              <Copy className="w-3.5 h-3.5 text-brand-cyan" />
              <span>Remix</span>
            </button>
          )}

          {!isSavedInCloud && episode.id !== "starter-welcome" && isOwner && (
            <button
              type="button"
              onClick={isSignedIn ? onSaveToCloud : onSignIn}
              disabled={isSavingCloud}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 transition-colors disabled:opacity-50"
            >
              {isSavingCloud ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5 text-brand-cyan" />
              )}
              <span>{isSignedIn ? "Save to Cloud" : "Sign in to Save"}</span>
            </button>
          )}

          {isSavedInCloud && isOwner && (
            <button
              type="button"
              onClick={onToggleVisibility}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                episode.visibility === "shared"
                  ? "bg-brand-cyan/15 border-brand-cyan/40 text-brand-cyan hover:bg-brand-cyan/20"
                  : "bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10"
              }`}
              title={
                episode.visibility === "shared"
                  ? "Visible in Shared Library — click to make private"
                  : "Private — click to publish to Shared Library"
              }
            >
              {episode.visibility === "shared" ? (
                <>
                  <Globe className="w-3.5 h-3.5" />
                  <span>Shared</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>Private</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onRebuildAudio}
            disabled={isRebuildingAudio || episode.segments.length === 0}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 ${
              audioNeedsRebuild || !hasAudio
                ? "bg-brand-cyan/15 border-brand-cyan/50 text-brand-cyan hover:bg-brand-cyan/25"
                : "bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10"
            }`}
            title="Synthesize studio WAV audio from the current script"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRebuildingAudio ? "animate-spin" : ""}`} />
            <span>{isRebuildingAudio ? "Synthesizing..." : hasAudio ? "Rebuild Audio" : "Generate Audio"}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadClick}
            disabled={!hasAudio || isRebuildingAudio}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            id="download-audio-button"
            title={hasAudio ? "Download WAV audio file" : "Generate studio audio first to download"}
          >
            {downloadedFlash ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-300">Saved</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>Download WAV</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Audio-Reactive Waveform Canvas */}
      <div className="rounded-lg bg-black/50 border border-white/5 px-3 py-2 h-[64px] flex items-center">
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>

      {/* Interactive Scrubber Timeline */}
      <div className="space-y-1.5">
        <div
          role="slider"
          aria-label="Episode playback position"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onClick={handleScrubClick}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") onSeekTime(Math.min(duration, currentTime + 5));
            if (e.key === "ArrowLeft") onSeekTime(Math.max(0, currentTime - 5));
          }}
          className="relative h-2 rounded-full bg-zinc-800 cursor-pointer group overflow-hidden"
        >
          <div
            className="h-full bg-brand-cyan transition-[width] duration-100 rounded-full"
            style={{ width: `${progressPct}%` }}
          />
          {segmentMarkers.map((pct, i) => (
            <span
              key={i}
              className="absolute top-0 bottom-0 w-px bg-black/60 pointer-events-none"
              style={{ left: `${pct}%` }}
            />
          ))}
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 tabular-nums">
          <span>{formatTime(currentTime)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>

      {/* Transport Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onJumpSegment(Math.max(0, currentSegmentIndex - 1))}
            disabled={currentSegmentIndex === 0}
            className="w-8 h-8 rounded-lg border border-white/10 bg-black/30 hover:bg-white/10 text-zinc-300 flex items-center justify-center transition-colors disabled:opacity-30"
            title="Previous segment ([)"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onPlayPause}
            className="w-11 h-11 rounded-full bg-brand-cyan text-black hover:opacity-90 flex items-center justify-center transition-all active:scale-95"
            id="command-toggle-play"
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
          >
            {isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              onJumpSegment(Math.min(episode.segments.length - 1, currentSegmentIndex + 1))
            }
            disabled={currentSegmentIndex >= episode.segments.length - 1}
            className="w-8 h-8 rounded-lg border border-white/10 bg-black/30 hover:bg-white/10 text-zinc-300 flex items-center justify-center transition-colors disabled:opacity-30"
            title="Next segment (])"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onReset}
            className="w-8 h-8 rounded-lg border border-white/10 bg-black/30 hover:bg-white/10 text-zinc-400 hover:text-zinc-200 flex items-center justify-center transition-colors ml-1"
            id="command-toggle-reset"
            title="Restart episode"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Speed & Volume */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 bg-black/30 border border-white/10 rounded-lg p-0.5">
            {[0.8, 1.0, 1.25, 1.5, 2.0].map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => onSpeedChange(spd)}
                className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                  Math.abs(playbackSpeed - spd) < 0.05
                    ? "bg-brand-cyan/20 text-brand-cyan font-semibold"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          <div className="hidden sm:flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleMute}
              className="text-zinc-400 hover:text-brand-cyan transition-colors"
              id="volume-toggle-mute"
              title={isMuted ? "Unmute" : "Mute"}
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              disabled={isMuted}
              value={volume}
              onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
              className="w-20 accent-brand-cyan bg-zinc-800 h-1 rounded disabled:opacity-30"
              id="volume-master-slider"
              aria-label="Volume"
            />
          </div>
        </div>
      </div>

      {/* Subtle Ambient Bed & Auto-Play Row */}
      <div className="pt-2.5 border-t border-white/5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-zinc-400 text-[11px]">
            <Music className="w-3.5 h-3.5 text-brand-cyan" />
            <span>Ambient bed</span>
          </span>
          <div className="inline-flex items-center gap-1 bg-black/30 border border-white/10 rounded-lg p-0.5">
            {AMBIENT_BED_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onAmbientBedChange(opt.value)}
                className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                  ambientBed === opt.value
                    ? "bg-brand-cyan/20 text-brand-cyan font-medium"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {ambientBed !== "off" && (
            <>
              <input
                type="range"
                min="0.05"
                max="1"
                step="0.05"
                value={ambientVolume}
                onChange={(e) => onAmbientVolumeChange(parseFloat(e.target.value))}
                className="w-16 accent-brand-cyan bg-zinc-800 h-1 rounded"
                aria-label="Ambient bed volume"
                title="Ambient bed level"
              />
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer select-none pl-1">
                <input
                  type="checkbox"
                  checked={includeAmbientInExport}
                  onChange={(e) => onToggleIncludeAmbientInExport(e.target.checked)}
                  className="w-3.5 h-3.5 accent-brand-cyan"
                />
                <span>Bake into WAV export</span>
              </label>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleAutoPlayNext}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
            autoPlayNext
              ? "bg-brand-cyan/15 border-brand-cyan/40 text-brand-cyan"
              : "bg-black/30 border-white/10 text-zinc-400 hover:text-zinc-200"
          }`}
          title={
            hasNextInQueue
              ? "Automatically play the next episode from your library when this one finishes"
              : "No additional episodes queued"
          }
        >
          <ListMusic className="w-3.5 h-3.5" />
          <span>Auto-play next: {autoPlayNext ? "On" : "Off"}</span>
        </button>
      </div>

      {/* Optional Live Participation One-Take Recording Bar */}
      {liveSessionSlot}

      {/* Export Final Rendered Show (Cloud / Google Drive) */}
      {(hasAudio || isSafeHttpUrl(episode.renderedAudioUrl || "") || isSafeHttpUrl(episode.driveFileUrl || "")) && (
        <div className="pt-2.5 border-t border-white/5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              Final Export
            </span>

            <button
              type="button"
              onClick={onExportToCloud}
              disabled={!hasAudio || isRebuildingAudio || isExportingCloud}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              title="Upload final rendered WAV to Cloud Storage and save its link to your Shows gallery"
            >
              {isExportingCloud ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-cyan" />
                  <span>Uploading {cloudExportProgress}%</span>
                </>
              ) : (
                <>
                  <CloudUpload className="w-3.5 h-3.5 text-brand-cyan" />
                  <span>{episode.renderedAudioUrl ? "Re-export Cloud" : "Export to Cloud"}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onExportToDrive}
              disabled={!hasAudio || isRebuildingAudio || isExportingDrive}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/35 text-emerald-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              title="Export final rendered WAV to Google Drive (AI Talk Radio Shows folder)"
            >
              {isExportingDrive ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-300" />
                  <span>Saving to Drive...</span>
                </>
              ) : (
                <>
                  <HardDrive className="w-3.5 h-3.5 text-emerald-300" />
                  <span>{episode.driveFileUrl ? "Re-export Drive" : "Export to Google Drive"}</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSafeHttpUrl(episode.renderedAudioUrl || "") && (
              <a
                href={episode.renderedAudioUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-brand-cyan/10 border border-brand-cyan/35 text-brand-cyan hover:bg-brand-cyan/20 transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Cloud WAV</span>
              </a>
            )}
            {isSafeHttpUrl(episode.driveFileUrl || "") && (
              <a
                href={episode.driveFileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Google Drive</span>
              </a>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
