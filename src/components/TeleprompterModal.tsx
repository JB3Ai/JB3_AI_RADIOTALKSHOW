import * as React from "react";
import { useEffect, useState } from "react";
import {
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Mic,
  MicOff,
  Square,
  Minimize2,
  Maximize2,
  PictureInPicture2,
  FlipHorizontal2,
  Minus,
  Plus,
} from "lucide-react";
import { formatTime, type Episode } from "../types";
import type { LiveSessionState } from "./LiveSessionBar";

export type TeleprompterMode = "closed" | "fullscreen" | "floating";

interface TeleprompterModalProps {
  mode: TeleprompterMode;
  episode: Episode;
  currentSegmentIndex: number;
  isPlaying: boolean;
  hasAudio: boolean;
  liveState: LiveSessionState;
  isMicHot: boolean;
  liveElapsed: number;
  micLevel: number;
  onSetMode: (mode: TeleprompterMode) => void;
  onPlayPause: () => void;
  onJumpSegment: (index: number) => void;
  onStartLiveTake: () => void;
  onToggleJumpIn: () => void;
  onFinishLiveTake: () => void;
}

const FONT_SCALES = [
  { body: "text-lg sm:text-xl", cue: "text-xs sm:text-sm" },
  { body: "text-xl sm:text-2xl md:text-3xl", cue: "text-sm sm:text-base" },
  { body: "text-2xl sm:text-3xl md:text-4xl", cue: "text-sm sm:text-lg" },
  { body: "text-3xl sm:text-4xl md:text-5xl", cue: "text-base sm:text-xl" },
] as const;

export function TeleprompterModal({
  mode,
  episode,
  currentSegmentIndex,
  isPlaying,
  hasAudio,
  liveState,
  isMicHot,
  liveElapsed,
  micLevel,
  onSetMode,
  onPlayPause,
  onJumpSegment,
  onStartLiveTake,
  onToggleJumpIn,
  onFinishLiveTake,
}: TeleprompterModalProps) {
  const [fontScaleIdx, setFontScaleIdx] = useState(2);
  const [mirrored, setMirrored] = useState(false);

  // Close fullscreen teleprompter cleanly with Escape
  useEffect(() => {
    if (mode !== "fullscreen") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onSetMode("closed");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, onSetMode]);

  if (mode === "closed") return null;

  const segs = episode.segments;
  const active = segs[currentSegmentIndex] || segs[0];
  const next1 = segs[currentSegmentIndex + 1];
  const next2 = segs[currentSegmentIndex + 2];
  const isListener = active?.role === "listener";
  const scale = FONT_SCALES[fontScaleIdx];
  const clampedLevel = Math.max(0.02, Math.min(1, micLevel));
  const isRecording = liveState === "recording";

  const handlePopOutFloat = async () => {
    // Gracefully float inside studio (avoids window.open blocked by iframe sandboxes).
    // Uses Document Picture-in-Picture only as an optional progressive enhancement.
    const docPip = (window as any).documentPictureInPicture;
    if (docPip && typeof docPip.requestWindow === "function" && mode === "fullscreen") {
      try {
        const pipWin: Window = await docPip.requestWindow({ width: 420, height: 320 });
        pipWin.document.title = `${episode.title} — Teleprompter`;
        pipWin.document.body.style.cssText =
          "margin:0;padding:18px;background:#0a0d14;color:#f4f4f5;font-family:system-ui,-apple-system,sans-serif;line-height:1.45;";
        const render = () => {
          const cur = episode.segments[currentSegmentIndex] || episode.segments[0];
          const roleLabel = cur?.role === "listener" ? "YOUR TURN" : (cur?.speaker || "HOST").toUpperCase();
          const accent = cur?.role === "listener" ? "#fbbf24" : "#22d3ee";
          pipWin.document.body.innerHTML = "";
          const badge = pipWin.document.createElement("div");
          badge.style.cssText = `font-size:11px;font-weight:700;letter-spacing:.08em;color:${accent};margin-bottom:8px;`;
          badge.textContent = `${roleLabel} · ${currentSegmentIndex + 1}/${episode.segments.length}`;
          const textEl = pipWin.document.createElement("div");
          textEl.style.cssText = "font-size:20px;font-weight:500;color:#fafafa;";
          textEl.textContent = cur?.text || "";
          pipWin.document.body.appendChild(badge);
          pipWin.document.body.appendChild(textEl);
        };
        render();
        onSetMode("floating");
        return;
      } catch {
        // Fallback smoothly to in-app floating corner card
      }
    }
    onSetMode(mode === "floating" ? "fullscreen" : "floating");
  };

  // Compact Floating Corner Mini-Prompter
  if (mode === "floating") {
    return (
      <aside
        aria-label="Floating teleprompter"
        className={`fixed bottom-4 right-4 z-50 w-[min(92vw,390px)] rounded-xl border shadow-2xl backdrop-blur-md p-3.5 space-y-2.5 transition-colors ${
          isListener
            ? "bg-[#1a150b]/95 border-amber-400/60"
            : "bg-[#0d111a]/95 border-brand-cyan/40"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isRecording && isMicHot
                  ? "bg-amber-400 animate-pulse"
                  : isRecording
                  ? "bg-rose-500 animate-pulse"
                  : isListener
                  ? "bg-amber-400"
                  : "bg-brand-cyan"
              }`}
            />
            <span
              className={`font-mono text-[11px] uppercase tracking-wider font-semibold truncate ${
                isListener ? "text-amber-300" : "text-brand-cyan"
              }`}
            >
              {active?.speaker || "Host"} · {currentSegmentIndex + 1}/{segs.length}
              {isListener ? " · Your Turn" : ""}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onSetMode("fullscreen")}
              className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10"
              title="Expand fullscreen teleprompter"
              aria-label="Expand teleprompter"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onSetMode("closed")}
              className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10"
              title="Close teleprompter"
              aria-label="Close teleprompter"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {isListener && active?.cuePrompt && (
          <p className="text-[11px] text-amber-200/90 leading-snug">
            <span className="font-mono uppercase text-amber-300 mr-1">Cue</span>
            {active.cuePrompt}
          </p>
        )}

        <p className="text-sm text-zinc-100 leading-relaxed max-h-28 overflow-y-auto pr-1">
          {active?.text}
        </p>

        {isListener && active?.ideaBullets && active.ideaBullets.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-amber-100/80 border-t border-amber-500/20 pt-1.5">
            {active.ideaBullets.map((idea, i) => (
              <span key={i}>· {idea}</span>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onJumpSegment(Math.max(0, currentSegmentIndex - 1))}
              disabled={currentSegmentIndex === 0}
              className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-zinc-300 disabled:opacity-30"
              aria-label="Previous cue"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onPlayPause}
              className="w-8 h-8 rounded-full bg-brand-cyan text-black flex items-center justify-center hover:opacity-90"
              aria-label={isPlaying ? "Pause" : "Play"}
            >
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onJumpSegment(Math.min(segs.length - 1, currentSegmentIndex + 1))}
              disabled={currentSegmentIndex >= segs.length - 1}
              className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-zinc-300 disabled:opacity-30"
              aria-label="Next cue"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>

          {isRecording ? (
            <button
              type="button"
              onClick={onToggleJumpIn}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                isMicHot
                  ? "bg-amber-400 text-black border-amber-300"
                  : "bg-amber-500/15 border-amber-500/45 text-amber-200"
              }`}
            >
              {isMicHot ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
              <span>{isMicHot ? "Hand Back" : "Jump In"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartLiveTake}
              disabled={!hasAudio}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-amber-500/15 border border-amber-500/40 text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
            >
              <Mic className="w-3 h-3" />
              <span>Go Live</span>
            </button>
          )}
        </div>
      </aside>
    );
  }

  // Fullscreen Stage Teleprompter Overlay
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Broadcast Teleprompter"
      className="fixed inset-0 z-50 bg-[#070a10]/98 backdrop-blur-md flex flex-col"
    >
      {/* Top Bar */}
      <header className="px-4 sm:px-6 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="min-w-0 flex items-center gap-3">
          <span
            className={`font-mono text-[11px] uppercase tracking-widest font-semibold ${
              isListener ? "text-amber-300" : "text-brand-cyan"
            }`}
          >
            Teleprompter
          </span>
          <span className="text-zinc-600">·</span>
          <h2 className="text-xs sm:text-sm font-medium text-zinc-200 truncate max-w-[40vw]">
            {episode.title}
          </h2>
          <span className="text-[11px] font-mono text-zinc-500 tabular-nums hidden sm:inline">
            Turn {currentSegmentIndex + 1}/{segs.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setFontScaleIdx((i) => Math.max(0, i - 1))}
            disabled={fontScaleIdx === 0}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 disabled:opacity-30"
            title="Decrease font size"
            aria-label="Decrease font size"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFontScaleIdx((i) => Math.min(FONT_SCALES.length - 1, i + 1))}
            disabled={fontScaleIdx === FONT_SCALES.length - 1}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 disabled:opacity-30"
            title="Increase font size"
            aria-label="Increase font size"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMirrored((m) => !m)}
            className={`p-2 rounded-lg border transition-colors ${
              mirrored
                ? "bg-brand-cyan/20 border-brand-cyan/40 text-brand-cyan"
                : "bg-white/5 border-transparent hover:bg-white/10 text-zinc-300"
            }`}
            title="Mirror text for glass teleprompter rigs"
            aria-label="Toggle mirror text"
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handlePopOutFloat}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-zinc-200 border border-white/10"
            title="Float mini-prompter"
          >
            <PictureInPicture2 className="w-3.5 h-3.5 text-brand-cyan" />
            <span className="hidden sm:inline">Float</span>
          </button>
          <button
            type="button"
            onClick={() => onSetMode("floating")}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 sm:hidden"
            aria-label="Minimize teleprompter"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSetMode("closed")}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300"
            title="Close teleprompter (Esc)"
            aria-label="Close teleprompter"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Center Stage */}
      <main
        className={`flex-1 min-h-0 overflow-y-auto px-5 sm:px-10 md:px-16 py-8 flex flex-col justify-center gap-6 max-w-5xl w-full mx-auto ${
          mirrored ? "scale-x-[-1]" : ""
        }`}
      >
        <div
          className={`rounded-2xl border p-6 sm:p-8 md:p-10 space-y-5 transition-colors ${
            isListener
              ? "bg-amber-500/[0.07] border-amber-400/55"
              : "bg-white/[0.03] border-white/10"
          }`}
        >
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                isListener ? "bg-amber-400" : "bg-brand-cyan"
              }`}
            />
            <span
              className={`font-header text-sm sm:text-base font-bold uppercase tracking-widest ${
                isListener ? "text-amber-300" : "text-brand-cyan"
              }`}
            >
              {active?.speaker || "Host"}
            </span>
            <span className="text-xs font-mono text-zinc-400 uppercase tracking-wider">
              · {isListener ? "Your Live Turn" : active?.mood || "upbeat"}
            </span>
          </div>

          {isListener && active?.cuePrompt && (
            <div className={`text-amber-200/95 leading-snug ${scale.cue}`}>
              <span className="font-mono uppercase tracking-wider text-amber-300 mr-2">Cue</span>
              {active.cuePrompt}
            </div>
          )}

          <p
            className={`font-medium leading-relaxed tracking-tight ${scale.body} ${
              isListener ? "text-amber-50" : "text-zinc-50"
            }`}
          >
            {active?.text}
          </p>

          {isListener && active?.ideaBullets && active.ideaBullets.length > 0 && (
            <ul className="pt-4 border-t border-amber-500/25 space-y-2">
              {active.ideaBullets.map((idea, i) => (
                <li
                  key={i}
                  className={`flex items-start gap-2.5 text-amber-100/85 ${scale.cue}`}
                >
                  <span className="text-amber-400 font-mono shrink-0">·</span>
                  <span>{idea}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Up Next Preview */}
        {(next1 || next2) && (
          <div className="space-y-2 px-1">
            <div className="font-mono text-[11px] uppercase tracking-widest text-zinc-500">
              Up Next
            </div>
            {[next1, next2].filter(Boolean).map((seg, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onJumpSegment(currentSegmentIndex + 1 + i)}
                className="w-full text-left rounded-lg border border-white/5 hover:border-white/15 bg-black/25 px-4 py-2.5 flex items-baseline gap-3 transition-colors"
              >
                <span
                  className={`font-mono text-[11px] uppercase font-semibold shrink-0 ${
                    seg!.role === "listener" ? "text-amber-300" : "text-zinc-400"
                  }`}
                >
                  {seg!.role === "listener" ? `${seg!.speaker} (You)` : seg!.speaker}
                </span>
                <span className="text-sm text-zinc-400 truncate">{seg!.text}</span>
              </button>
            ))}
          </div>
        )}
      </main>

      {/* Bottom Live Co-Host Control Dock */}
      <footer className="px-4 sm:px-6 py-4 border-t border-white/10 bg-black/40 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onJumpSegment(Math.max(0, currentSegmentIndex - 1))}
            disabled={currentSegmentIndex === 0}
            className="w-10 h-10 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-zinc-200 flex items-center justify-center disabled:opacity-30"
            aria-label="Previous turn"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onPlayPause}
            className="w-12 h-12 rounded-full bg-brand-cyan text-black hover:opacity-90 flex items-center justify-center active:scale-95 transition-transform"
            aria-label={isPlaying ? "Pause" : "Play"}
          >
            {isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onJumpSegment(Math.min(segs.length - 1, currentSegmentIndex + 1))}
            disabled={currentSegmentIndex >= segs.length - 1}
            className="w-10 h-10 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-zinc-200 flex items-center justify-center disabled:opacity-30"
            aria-label="Next turn"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isRecording ? (
            <>
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                <span className="font-mono text-xs uppercase tracking-wider text-zinc-100">
                  {isMicHot ? "Live Mic" : "Recording"}
                </span>
                <span className="font-mono text-xs text-zinc-300 tabular-nums">
                  {formatTime(liveElapsed)}
                </span>
                <div className="w-24 h-2 rounded-full bg-black/70 overflow-hidden hidden sm:block">
                  <div
                    className={`h-full w-full origin-left rounded-full transition-transform duration-75 ${
                      isMicHot ? "bg-amber-400" : "bg-emerald-400/70"
                    }`}
                    style={{ transform: `scaleX(${clampedLevel})` }}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={onToggleJumpIn}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold border transition-colors ${
                  isMicHot
                    ? "bg-amber-400 text-black border-amber-300 hover:bg-amber-300"
                    : "bg-amber-500/15 border-amber-500/45 text-amber-200 hover:bg-amber-500/25"
                }`}
              >
                {isMicHot ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{isMicHot ? "Hand Back to Hosts (M)" : "Jump In (M)"}</span>
              </button>

              <button
                type="button"
                onClick={onFinishLiveTake}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-semibold bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/45 text-rose-100"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Finish Take</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onStartLiveTake}
              disabled={!hasAudio}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/45 text-amber-200 disabled:opacity-40"
            >
              <Mic className="w-4 h-4" />
              <span>Go Live (1-Take)</span>
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
