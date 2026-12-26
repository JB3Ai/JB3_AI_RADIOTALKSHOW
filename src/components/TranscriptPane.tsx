import * as React from "react";
import { useEffect, useRef, useState } from "react";
import {
  FileText,
  Download,
  Check,
  Pencil,
  Sparkles,
  ExternalLink,
  X,
  Loader2,
  Play,
  ArrowUp,
  ArrowDown,
  Trash2,
  Plus,
  Send,
  ChevronDown,
  Mic,
  MonitorPlay,
} from "lucide-react";
import {
  formatTime,
  isSafeHttpUrl,
  LIMITS,
  MOOD_OPTIONS,
  type Episode,
  type ScriptSegment,
  type TranscriptFormat,
} from "../types";

interface TranscriptPaneProps {
  episode: Episode;
  currentSegmentIndex: number;
  isPlaying: boolean;
  canEdit: boolean;
  regeneratingIndex: number | null;
  isAskingFollowUp: boolean;
  onSeekSegment: (index: number) => void;
  onSaveSegmentEdit: (
    index: number,
    updated: Pick<ScriptSegment, "text" | "mood" | "speaker" | "cuePrompt" | "ideaBullets">
  ) => void;
  onRegenerateSegment: (index: number, instruction: string) => Promise<void>;
  onMoveSegment: (index: number, direction: -1 | 1) => void;
  onDeleteSegment: (index: number) => void;
  onAddSegment: () => void;
  onAddListenerSegment: () => void;
  onOpenTeleprompter: () => void;
  onAskFollowUp: (question: string) => Promise<void>;
  onExportTranscript: (format: TranscriptFormat) => void;
  exportedFlash: boolean;
}

const QUICK_REWRITE_CHIPS = [
  "Make it punchier",
  "Add a vivid example",
  "Sound more curious",
  "Keep it shorter",
];

const REACTION_TOKEN_REGEX = /(<(?:laugh|chuckle|sigh|gasp|breath|pause|whisper|groan|cough|snicker)>|\|[a-zA-Z\s]{1,18}\|)/gi;

function renderExpressiveText(text: string): React.ReactNode {
  const parts = text.split(REACTION_TOKEN_REGEX);
  if (parts.length <= 1) return text;
  return parts.map((part, i) => {
    if (/^<.+>$/.test(part)) {
      const label = part.slice(1, -1).toLowerCase();
      return (
        <span
          key={i}
          className="inline-block align-baseline mx-0.5 px-1.5 py-0 rounded bg-brand-cyan/10 border border-brand-cyan/25 text-brand-cyan/90 font-mono text-[10px] tracking-wide"
        >
          {label}
        </span>
      );
    }
    if (/^\|.+\|$/.test(part)) {
      const label = part.slice(1, -1).trim();
      return (
        <span
          key={i}
          className="inline-block align-baseline mx-0.5 px-1.5 py-0 rounded bg-white/5 border border-white/15 text-zinc-300 font-mono text-[10px] italic"
        >
          {label}
        </span>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export function TranscriptPane({
  episode,
  currentSegmentIndex,
  isPlaying,
  canEdit,
  regeneratingIndex,
  isAskingFollowUp,
  onSeekSegment,
  onSaveSegmentEdit,
  onRegenerateSegment,
  onMoveSegment,
  onDeleteSegment,
  onAddSegment,
  onAddListenerSegment,
  onOpenTeleprompter,
  onAskFollowUp,
  onExportTranscript,
  exportedFlash,
}: TranscriptPaneProps) {
  const segmentRefs = useRef<Array<HTMLDivElement | null>>([]);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [editMood, setEditMood] = useState("upbeat");
  const [editSpeaker, setEditSpeaker] = useState("Alex");
  const [editCuePrompt, setEditCuePrompt] = useState("");
  const [editIdeaBullets, setEditIdeaBullets] = useState("");

  const [regenPromptIndex, setRegenPromptIndex] = useState<number | null>(null);
  const [regenInstruction, setRegenInstruction] = useState("");

  const [followUpText, setFollowUpText] = useState("");
  const [showExportMenu, setShowExportMenu] = useState(false);

  // Close export menu when clicking outside
  useEffect(() => {
    if (!showExportMenu) return;
    const onDocClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [showExportMenu]);

  // Reset inline drawers when switching episodes
  useEffect(() => {
    setEditingIndex(null);
    setRegenPromptIndex(null);
    setRegenInstruction("");
    setFollowUpText("");
  }, [episode.id]);

  // Smooth auto-scroll to active segment while playing (skipped while user is editing)
  useEffect(() => {
    if (!isPlaying || editingIndex !== null || regenPromptIndex !== null) return;
    const node = segmentRefs.current[currentSegmentIndex];
    if (node) {
      node.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [currentSegmentIndex, isPlaying, editingIndex, regenPromptIndex]);

  const startTimes = React.useMemo(() => {
    const starts: number[] = [];
    let running = 0;
    for (const seg of episode.segments) {
      starts.push(running);
      running += Number(seg.durationSeconds) || 0;
    }
    return starts;
  }, [episode.segments]);

  const openEditor = (index: number, seg: ScriptSegment) => {
    setRegenPromptIndex(null);
    setEditingIndex(index);
    setEditText(seg.text);
    setEditMood(seg.mood || "upbeat");
    setEditSpeaker(seg.speaker || "Alex");
    setEditCuePrompt(seg.cuePrompt || "");
    setEditIdeaBullets((seg.ideaBullets || []).join("\n"));
  };

  const commitEdit = (index: number) => {
    const cleaned = editText.trim();
    if (!cleaned) return;
    const isListener = episode.segments[index]?.role === "listener";
    const parsedBullets = editIdeaBullets
      .split(/\n+/)
      .map((line) => line.replace(/^[-•*]\s*/, "").trim().slice(0, LIMITS.IDEA_BULLET_MAX))
      .filter(Boolean)
      .slice(0, LIMITS.MAX_IDEA_BULLETS);

    onSaveSegmentEdit(index, {
      text: cleaned.slice(0, LIMITS.SEGMENT_TEXT_MAX),
      mood: editMood,
      speaker: editSpeaker,
      ...(isListener
        ? {
            cuePrompt: editCuePrompt.trim().slice(0, LIMITS.CUE_PROMPT_MAX),
            ideaBullets: parsedBullets,
          }
        : {}),
    });
    setEditingIndex(null);
  };

  const openRegen = (index: number) => {
    setEditingIndex(null);
    if (regenPromptIndex === index) {
      setRegenPromptIndex(null);
      return;
    }
    setRegenPromptIndex(index);
    setRegenInstruction("");
  };

  const submitRegen = async (index: number, instructionText?: string) => {
    const prompt = (instructionText ?? regenInstruction).trim() || "Make this line sharper and more natural.";
    setRegenPromptIndex(null);
    setRegenInstruction("");
    await onRegenerateSegment(index, prompt);
  };

  const submitFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = followUpText.trim();
    if (!q || isAskingFollowUp || episode.segments.length >= LIMITS.MAX_SEGMENTS) return;
    setFollowUpText("");
    await onAskFollowUp(q);
  };

  const safeCitations = (episode.citations || []).filter((c) => isSafeHttpUrl(c.url));
  const atMaxSegments = episode.segments.length >= LIMITS.MAX_SEGMENTS;
  const distinctSpeakers = React.useMemo(() => {
    const names: string[] = [];
    for (const seg of episode.segments) {
      const n = (seg.speaker || "").trim();
      if (n && !names.some((existing) => existing.toLowerCase() === n.toLowerCase())) {
        names.push(n);
      }
    }
    if (names.length === 0) return ["Alex", "Sam"];
    if (names.length === 1 && episode.hostsCount === 2) {
      return [names[0], names[0].toLowerCase() === "sam" ? "Alex" : "Sam"];
    }
    return names;
  }, [episode.segments, episode.hostsCount]);
  const primarySpeaker = distinctSpeakers[0] || "Alex";
  const secondarySpeaker = distinctSpeakers[1] || "Sam";

  return (
    <section
      className="flex-1 min-h-0 flex flex-col rounded-xl bg-brand-panel border border-brand-teal/25 overflow-hidden"
      id="transcript-deck"
    >
      {/* Header */}
      <div className="px-4 md:px-5 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-brand-cyan" />
          <h2 className="font-header font-semibold text-xs uppercase tracking-wider text-zinc-200">
            Transcript
          </h2>
          <span className="text-[11px] font-mono text-zinc-500 hidden sm:inline">
            {episode.segments.length}/{LIMITS.MAX_SEGMENTS} turns • Click to seek
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenTeleprompter}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 border border-white/10 text-zinc-200 hover:border-brand-cyan/40 hover:text-brand-cyan transition-colors"
            title="Open fullscreen or floating teleprompter"
          >
            <MonitorPlay className="w-3.5 h-3.5 text-brand-cyan" />
            <span className="hidden sm:inline">Prompter</span>
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={onAddListenerSegment}
                disabled={atMaxSegments}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-500/10 border border-amber-500/35 text-amber-200 hover:bg-amber-500/20 transition-colors disabled:opacity-40"
                title={
                  atMaxSegments
                    ? "Maximum 24 turns reached"
                    : "Insert a reserved live speaking cue for you"
                }
              >
                <Mic className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">+ Your Turn</span>
              </button>
              <button
                type="button"
                onClick={onAddSegment}
                disabled={atMaxSegments}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 border border-white/10 text-zinc-200 hover:border-brand-cyan/40 hover:text-brand-cyan transition-colors disabled:opacity-40"
                title={atMaxSegments ? "Maximum 24 turns reached" : "Add a new dialogue turn"}
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Add Turn</span>
              </button>
            </>
          )}

          {/* Multi-format Export Transcript Menu */}
          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              onClick={() => setShowExportMenu((v) => !v)}
              disabled={!episode.segments.length}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-40 ${
                exportedFlash
                  ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                  : "bg-white/5 border-white/10 text-zinc-200 hover:border-brand-cyan/40 hover:text-brand-cyan"
              }`}
              id="export-transcript-button"
              title="Export transcript (.txt, .md, or .srt)"
            >
              {exportedFlash ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Exported</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>Export</span>
                  <ChevronDown className="w-3 h-3 opacity-70" />
                </>
              )}
            </button>

            {showExportMenu && (
              <div className="absolute right-0 mt-1.5 w-44 rounded-lg bg-[#131722] border border-white/15 shadow-xl py-1 z-20">
                <button
                  type="button"
                  onClick={() => {
                    setShowExportMenu(false);
                    onExportTranscript("txt");
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-brand-cyan/15 hover:text-brand-cyan flex items-center justify-between"
                >
                  <span>Plain Text</span>
                  <span className="font-mono text-[10px] text-zinc-500">.txt</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowExportMenu(false);
                    onExportTranscript("md");
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-brand-cyan/15 hover:text-brand-cyan flex items-center justify-between"
                >
                  <span>Show Notes</span>
                  <span className="font-mono text-[10px] text-zinc-500">.md</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowExportMenu(false);
                    onExportTranscript("srt");
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-brand-cyan/15 hover:text-brand-cyan flex items-center justify-between"
                >
                  <span>Captions</span>
                  <span className="font-mono text-[10px] text-zinc-500">.srt</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Scrollable Script Turns */}
      <div
        className="flex-1 min-h-0 overflow-y-auto p-3 md:p-4 space-y-2.5"
        id="transcript-scroll-area"
      >
        {episode.segments.map((segment, index) => {
          const isCurrent = currentSegmentIndex === index;
          const isEditing = editingIndex === index;
          const isRegenOpen = regenPromptIndex === index;
          const isRegenBusy = regeneratingIndex === index;
          const isListener = segment.role === "listener";
          const isHostB =
            !isListener &&
            episode.hostsCount === 2 &&
            (segment.speaker || "").trim().toLowerCase() !== primarySpeaker.toLowerCase();

          return (
            <div
              key={`${episode.id}-${index}`}
              ref={(el) => {
                segmentRefs.current[index] = el;
              }}
              className={`group rounded-lg border transition-colors p-3.5 ${
                isListener
                  ? isCurrent
                    ? "bg-amber-500/12 border-amber-400/70"
                    : "bg-amber-500/[0.06] border-amber-500/35 hover:border-amber-400/55"
                  : isCurrent
                  ? "bg-white/[0.06] border-brand-cyan/50"
                  : "bg-black/25 border-white/5 hover:border-white/15"
              }`}
            >
              {/* Segment Meta Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <button
                  type="button"
                  onClick={() => onSeekSegment(index)}
                  className="flex items-center gap-2 text-left hover:opacity-90 transition-opacity"
                  title={isListener ? "Jump to your live speaking cue" : "Jump playback to this segment"}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isListener
                        ? "bg-amber-400"
                        : isHostB
                        ? "bg-rose-400"
                        : "bg-brand-cyan"
                    }`}
                  />
                  <span
                    className={`font-header font-semibold text-xs uppercase tracking-wide ${
                      isListener ? "text-amber-200" : "text-zinc-100"
                    }`}
                  >
                    {segment.speaker}
                  </span>
                  <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
                    · {formatTime(startTimes[index] ?? 0)}
                  </span>
                  <span
                    className={`text-[11px] font-mono ${
                      isListener ? "text-amber-300/90" : "text-zinc-500 capitalize"
                    }`}
                  >
                    · {isListener ? "Your Turn" : segment.mood}
                  </span>
                  <Play className="w-3 h-3 text-brand-cyan opacity-0 group-hover:opacity-100 transition-opacity" />
                </button>

                {canEdit && (
                  <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => onMoveSegment(index, -1)}
                      disabled={index === 0 || isRegenBusy}
                      className="p-1 rounded text-zinc-500 hover:text-zinc-100 hover:bg-white/10 disabled:opacity-25"
                      title="Move turn up"
                      aria-label="Move turn up"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveSegment(index, 1)}
                      disabled={index === episode.segments.length - 1 || isRegenBusy}
                      className="p-1 rounded text-zinc-500 hover:text-zinc-100 hover:bg-white/10 disabled:opacity-25"
                      title="Move turn down"
                      aria-label="Move turn down"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditor(index, segment)}
                      disabled={isRegenBusy}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-400 hover:text-zinc-100 hover:bg-white/10 transition-colors"
                      title="Edit this line"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openRegen(index)}
                      disabled={isRegenBusy}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-brand-cyan hover:bg-brand-cyan/15 transition-colors disabled:opacity-50"
                      title="Rewrite this line with AI"
                    >
                      {isRegenBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Sparkles className="w-3 h-3" />
                      )}
                      <span>{isRegenBusy ? "Rewriting..." : "Rewrite"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSegment(index)}
                      disabled={episode.segments.length <= 1 || isRegenBusy}
                      className="p-1 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-25"
                      title="Delete turn"
                      aria-label="Delete turn"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>

              {/* Body or Inline Editor */}
              {isEditing ? (
                <div className="space-y-2 pt-1">
                  {isListener && (
                    <div className="space-y-1">
                      <label className="text-[11px] text-amber-200/80 block">
                        Cue prompt (what to respond to)
                      </label>
                      <input
                        type="text"
                        value={editCuePrompt}
                        onChange={(e) => setEditCuePrompt(e.target.value)}
                        maxLength={LIMITS.CUE_PROMPT_MAX}
                        placeholder="e.g. React to the main trade-off Alex just raised."
                        className="w-full rounded-lg bg-black/60 border border-amber-500/35 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  )}
                  <textarea
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    maxLength={LIMITS.SEGMENT_TEXT_MAX}
                    rows={3}
                    placeholder={isListener ? "Full suggested script line to read aloud..." : ""}
                    className={`w-full rounded-lg bg-black/60 border p-2.5 text-sm text-zinc-100 focus:outline-none leading-relaxed resize-y ${
                      isListener
                        ? "border-amber-500/40 focus:border-amber-400"
                        : "border-brand-cyan/40 focus:border-brand-cyan"
                    }`}
                  />
                  {isListener && (
                    <div className="space-y-1">
                      <label className="text-[11px] text-amber-200/80 block">
                        Ad-lib idea bullets (one per line, up to {LIMITS.MAX_IDEA_BULLETS})
                      </label>
                      <textarea
                        value={editIdeaBullets}
                        onChange={(e) => setEditIdeaBullets(e.target.value)}
                        rows={2}
                        placeholder={"Share a quick real-world example\nName one risk you'd watch"}
                        className="w-full rounded-lg bg-black/60 border border-amber-500/30 p-2 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-amber-400 resize-y"
                      />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {!isListener && episode.hostsCount === 2 && (
                        <select
                          value={editSpeaker}
                          onChange={(e) => setEditSpeaker(e.target.value)}
                          aria-label="Speaker"
                          className="bg-black/60 border border-white/15 rounded-lg px-2.5 py-1 text-xs text-zinc-200 focus:outline-none focus:border-brand-cyan"
                        >
                          <option value={primarySpeaker}>{primarySpeaker}</option>
                          <option value={secondarySpeaker}>{secondarySpeaker}</option>
                        </select>
                      )}
                      <select
                        value={editMood}
                        onChange={(e) => setEditMood(e.target.value)}
                        aria-label="Mood"
                        className="bg-black/60 border border-white/15 rounded-lg px-2.5 py-1 text-xs text-zinc-200 focus:outline-none focus:border-brand-cyan capitalize"
                      >
                        {MOOD_OPTIONS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingIndex(null)}
                        className="px-2.5 py-1 rounded-lg text-xs text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => commitEdit(index)}
                        className={`px-3 py-1 rounded-lg text-xs font-medium text-black hover:opacity-90 ${
                          isListener ? "bg-amber-400" : "bg-brand-cyan"
                        }`}
                      >
                        Save Line
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {isListener && segment.cuePrompt && (
                    <div className="text-[11px] text-amber-200/90 leading-snug">
                      <span className="font-mono uppercase tracking-wider text-amber-300 mr-1.5">
                        Cue
                      </span>
                      {segment.cuePrompt}
                    </div>
                  )}
                  <p
                    onClick={() => onSeekSegment(index)}
                    className={`text-sm leading-relaxed cursor-pointer ${
                      isListener
                        ? "text-amber-50"
                        : isCurrent
                        ? "text-white font-medium"
                        : "text-zinc-300"
                    } ${isRegenBusy ? "opacity-50" : ""}`}
                  >
                    {renderExpressiveText(segment.text)}
                  </p>
                  {isListener && segment.ideaBullets && segment.ideaBullets.length > 0 && (
                    <ul className="pt-1.5 border-t border-amber-500/20 space-y-1">
                      {segment.ideaBullets.map((idea, bi) => (
                        <li
                          key={bi}
                          className="text-xs text-amber-100/80 flex items-start gap-2 leading-snug"
                        >
                          <span className="text-amber-400 font-mono text-[11px] shrink-0">·</span>
                          <span>{idea}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Inline AI Rewrite Prompt */}
              {isRegenOpen && (
                <div className="mt-3 pt-3 border-t border-white/10 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={regenInstruction}
                      onChange={(e) => setRegenInstruction(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          submitRegen(index);
                        }
                      }}
                      placeholder="Direction (e.g. 'Make this punchier' or 'Add an analogy')"
                      maxLength={300}
                      className="flex-1 bg-black/60 border border-white/15 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-brand-cyan"
                    />
                    <button
                      type="button"
                      onClick={() => submitRegen(index)}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-brand-cyan text-black hover:opacity-90 shrink-0"
                    >
                      Rewrite
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegenPromptIndex(null)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/5"
                      aria-label="Cancel rewrite"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_REWRITE_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => submitRegen(index, chip)}
                        className="px-2 py-1 rounded text-[11px] border border-white/10 bg-black/40 text-zinc-400 hover:text-brand-cyan hover:border-brand-cyan/40 transition-colors"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* Grounded Sources */}
        {safeCitations.length > 0 && (
          <div className="pt-3 mt-2 border-t border-white/10 space-y-2">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              Grounded Sources
            </h3>
            <div className="flex flex-wrap gap-2">
              {safeCitations.map((cit, i) => (
                <a
                  key={`${cit.url}-${i}`}
                  href={cit.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-black/40 border border-white/10 text-zinc-300 hover:text-brand-cyan hover:border-brand-cyan/40 transition-colors max-w-full"
                >
                  <ExternalLink className="w-3 h-3 shrink-0" />
                  <span className="truncate max-w-[220px]">{cit.title || cit.url}</span>
                </a>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Live Listener Follow-Up Call-In Bar */}
      {canEdit && (
        <form
          onSubmit={submitFollowUp}
          className="px-3 md:px-4 py-2.5 border-t border-white/10 bg-black/25 flex items-center gap-2 shrink-0"
        >
          <input
            type="text"
            value={followUpText}
            onChange={(e) => setFollowUpText(e.target.value)}
            maxLength={400}
            disabled={isAskingFollowUp || atMaxSegments}
            placeholder={
              atMaxSegments
                ? "Maximum 24 turns reached"
                : "Ask the hosts a follow-up question to extend this show..."
            }
            className="flex-1 bg-black/50 border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-brand-cyan disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!followUpText.trim() || isAskingFollowUp || atMaxSegments}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-brand-cyan/15 border border-brand-cyan/40 text-brand-cyan hover:bg-brand-cyan/25 transition-colors disabled:opacity-40 shrink-0"
          >
            {isAskingFollowUp ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">{isAskingFollowUp ? "Adding..." : "Ask Hosts"}</span>
          </button>
        </form>
      )}
    </section>
  );
}
