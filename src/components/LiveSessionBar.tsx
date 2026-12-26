import * as React from "react";
import {
  Mic,
  MicOff,
  Radio,
  Square,
  X,
  Loader2,
  Sparkles,
  Headphones,
  MessageSquarePlus,
  AlertCircle,
  MonitorPlay,
} from "lucide-react";
import { formatTime } from "../types";

export type LiveSessionState = "idle" | "arming" | "recording" | "encoding";

interface LiveSessionBarProps {
  liveState: LiveSessionState;
  isMicHot: boolean;
  elapsedSeconds: number;
  micLevel: number;
  autoPauseOnListenerTurn: boolean;
  duckOnJumpIn: boolean;
  hasMicClip: boolean;
  hasAudio: boolean;
  isParticipationEpisode: boolean;
  liveError: string | null;
  micTranscript: string;
  isTranscribingMic: boolean;
  isGeneratingReaction: boolean;
  atMaxSegments: boolean;
  onStartLiveTake: () => void;
  onToggleJumpIn: () => void;
  onFinishLiveTake: () => void;
  onCancelLiveTake: () => void;
  onToggleAutoPause: (val: boolean) => void;
  onToggleDuckOnJumpIn: (val: boolean) => void;
  onMicTranscriptChange: (val: string) => void;
  onTranscribeMicClip: () => void;
  onAppendHostReaction: () => void;
  onOpenTeleprompter: () => void;
  onDismissError: () => void;
}

export function LiveSessionBar({
  liveState,
  isMicHot,
  elapsedSeconds,
  micLevel,
  autoPauseOnListenerTurn,
  duckOnJumpIn,
  hasMicClip,
  hasAudio,
  isParticipationEpisode,
  liveError,
  micTranscript,
  isTranscribingMic,
  isGeneratingReaction,
  atMaxSegments,
  onStartLiveTake,
  onToggleJumpIn,
  onFinishLiveTake,
  onCancelLiveTake,
  onToggleAutoPause,
  onToggleDuckOnJumpIn,
  onMicTranscriptChange,
  onTranscribeMicClip,
  onAppendHostReaction,
  onOpenTeleprompter,
  onDismissError,
}: LiveSessionBarProps) {
  const showPostTakePanel =
    liveState === "idle" && (hasMicClip || micTranscript.trim().length > 0);
  const clampedLevel = Math.max(0.02, Math.min(1, micLevel));

  return (
    <div className="pt-2.5 border-t border-white/5 space-y-2.5 text-xs">
      {/* Main Live Recording Strip */}
      {liveState === "recording" || liveState === "encoding" || liveState === "arming" ? (
        <div
          className={`rounded-lg border px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
            isMicHot
              ? "bg-amber-500/10 border-amber-500/45"
              : "bg-rose-500/[0.08] border-rose-500/35"
          }`}
        >
          {/* Left: Explicit active recording status + timer + VU meter */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="inline-flex items-center gap-2 shrink-0">
              {liveState === "encoding" || liveState === "arming" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
              ) : (
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
              )}
              <span className="font-mono text-[11px] uppercase tracking-wider font-semibold text-zinc-100">
                {liveState === "arming"
                  ? "Starting..."
                  : liveState === "encoding"
                  ? "Mixing WAV..."
                  : isMicHot
                  ? "Live · Your Mic"
                  : "Recording"}
              </span>
            </div>

            <span className="font-mono text-xs text-zinc-200 tabular-nums shrink-0">
              {formatTime(elapsedSeconds)}
            </span>

            {/* Compositor-only live mic VU meter */}
            <div
              className="hidden sm:flex items-center gap-1.5"
              aria-label="Microphone input level"
            >
              <div className="w-20 h-1.5 rounded-full bg-black/60 overflow-hidden">
                <div
                  className={`h-full w-full origin-left rounded-full transition-transform duration-75 ${
                    isMicHot ? "bg-amber-400" : "bg-emerald-400/70"
                  }`}
                  style={{ transform: `scaleX(${clampedLevel})` }}
                />
              </div>
            </div>
          </div>

          {/* Right: Jump In / Hand Back + Finish / Cancel */}
          <div className="flex items-center gap-2 shrink-0">
            {liveState === "recording" && (
              <>
                <button
                  type="button"
                  onClick={onToggleJumpIn}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    isMicHot
                      ? "bg-amber-500 text-black border-amber-400 hover:bg-amber-400"
                      : "bg-amber-500/15 border-amber-500/45 text-amber-200 hover:bg-amber-500/25"
                  }`}
                  title="Toggle your live microphone (Shortcut: M)"
                >
                  {isMicHot ? (
                    <>
                      <MicOff className="w-3.5 h-3.5" />
                      <span>Hand Back to Hosts (M)</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      <span>Jump In (M)</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onFinishLiveTake}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/45 text-rose-100 transition-colors"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Finish Take</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenTeleprompter}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/5 hover:bg-white/10 border border-white/15 text-zinc-200 transition-colors"
                  title="Open fullscreen or floating teleprompter"
                >
                  <MonitorPlay className="w-3.5 h-3.5 text-brand-cyan" />
                  <span className="hidden md:inline">Prompter</span>
                </button>

                <button
                  type="button"
                  onClick={onCancelLiveTake}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/10 transition-colors"
                  title="Discard this live take"
                  aria-label="Discard live take"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 inline-flex items-center gap-1.5">
              <Radio
                className={`w-3.5 h-3.5 ${
                  isParticipationEpisode ? "text-amber-400" : "text-zinc-500"
                }`}
              />
              <span>Live Take</span>
            </span>

            <button
              type="button"
              onClick={onStartLiveTake}
              disabled={!hasAudio}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                isParticipationEpisode
                  ? "bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/45 text-amber-200"
                  : "bg-white/5 hover:bg-white/10 border-white/15 text-zinc-200"
              }`}
              title={
                hasAudio
                  ? "Record the hosts and your live voice in one continuous take"
                  : "Generate episode audio first to record a live 1-take mix"
              }
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Go Live (1-Take)</span>
            </button>

            <button
              type="button"
              onClick={onOpenTeleprompter}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/5 hover:bg-white/10 border border-white/15 text-zinc-200 transition-colors"
              title="Open fullscreen or floating teleprompter for live reading"
            >
              <MonitorPlay className="w-3.5 h-3.5 text-brand-cyan" />
              <span>Teleprompter</span>
            </button>

            <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-zinc-500">
              <Headphones className="w-3 h-3" />
              <span>Headphones recommended</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-zinc-200">
              <input
                type="checkbox"
                checked={autoPauseOnListenerTurn}
                onChange={(e) => onToggleAutoPause(e.target.checked)}
                className="w-3.5 h-3.5 accent-amber-400"
              />
              <span>Auto-pause on Your Turns</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-zinc-200">
              <input
                type="checkbox"
                checked={duckOnJumpIn}
                onChange={(e) => onToggleDuckOnJumpIn(e.target.checked)}
                className="w-3.5 h-3.5 accent-amber-400"
              />
              <span>Duck hosts on Jump In</span>
            </label>
          </div>
        </div>
      )}

      {/* Inline Mic / Session Error */}
      {liveError && (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate sm:whitespace-normal">{liveError}</span>
          </span>
          <button
            type="button"
            onClick={onDismissError}
            className="text-rose-200/80 hover:text-white shrink-0"
            aria-label="Dismiss live recording error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Optional Post-Take Transcription & AI Host Reaction Panel */}
      {showPostTakePanel && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.05] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <MessageSquarePlus className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="text-[11px] font-medium text-amber-100">
                Optional AI Host Reaction
              </span>
              <span className="text-[11px] text-zinc-500 hidden sm:inline">
                Transcribe your mic clip or type what you said
              </span>
            </div>

            {hasMicClip && (
              <button
                type="button"
                onClick={onTranscribeMicClip}
                disabled={isTranscribingMic || isGeneratingReaction}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 transition-colors disabled:opacity-50"
              >
                {isTranscribingMic ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Transcribing...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3" />
                    <span>Transcribe Mic Clip</span>
                  </>
                )}
              </button>
            )}
          </div>

          <textarea
            value={micTranscript}
            onChange={(e) => onMicTranscriptChange(e.target.value)}
            maxLength={1200}
            rows={2}
            placeholder="Your transcribed comment appears here—edit any words before generating a host reaction..."
            className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-400/60 resize-y leading-relaxed"
          />

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onAppendHostReaction}
              disabled={
                !micTranscript.trim() ||
                isGeneratingReaction ||
                isTranscribingMic ||
                atMaxSegments
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-amber-500 text-black hover:bg-amber-400 transition-colors disabled:opacity-40"
              title={
                atMaxSegments
                  ? "Maximum 24 turns reached"
                  : "Append a tailored AI host reaction to the transcript"
              }
            >
              {isGeneratingReaction ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Generating Reaction...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3 h-3" />
                  <span>Append Host Reaction</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
