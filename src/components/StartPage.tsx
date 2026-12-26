import * as React from "react";
import { useState } from "react";
import {
  Radio,
  Sparkles,
  ArrowRight,
  User,
  Users,
  Link as LinkIcon,
  FileText,
  Upload,
  Loader2,
  X,
  Building2,
  Mic,
  Bookmark,
} from "lucide-react";
import {
  LENGTH_OPTIONS,
  TONE_OPTIONS,
  LIMITS,
  type LengthPreset,
  type ListenerCueDensity,
  type ShowTemplate,
  type ShowTone,
} from "../types";

export interface QuickSetupPayload {
  userName: string;
  companyName: string;
  hostsCount: number;
  hostAName: string;
  hostBName: string;
  subject: string;
  sourceUrl: string;
  sourceText: string;
  lengthPreset: LengthPreset;
  tone: ShowTone;
  participationMode: boolean;
  listenerCueCount: ListenerCueDensity;
  generateNow: boolean;
}

interface StartPageProps {
  initialUserName: string;
  initialCompanyName: string;
  initialHostsCount: number;
  initialHostAName: string;
  initialHostBName: string;
  initialSubject: string;
  initialSourceUrl: string;
  initialSourceText: string;
  initialLengthPreset: LengthPreset;
  initialTone: ShowTone;
  initialParticipationMode: boolean;
  initialListenerCueCount: ListenerCueDensity;
  uploadedFileName: string;
  isUploadingSource: boolean;
  onUploadSourceFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearUploadedFile: () => void;
  onPopulate: (payload: QuickSetupPayload) => void;
  onSkip: () => void;
  onOpenShows: () => void;
  showsCount: number;
  templates: ShowTemplate[];
  onApplyTemplate: (template: ShowTemplate) => void;
}

const STARTER_IDEAS = [
  "AI trends reshaping small teams this quarter",
  "Product strategy lessons from standout launches",
  "How to build calm, high-speed mobile interfaces",
];

export function StartPage({
  initialUserName,
  initialCompanyName,
  initialHostsCount,
  initialHostAName,
  initialHostBName,
  initialSubject,
  initialSourceUrl,
  initialSourceText,
  initialLengthPreset,
  initialTone,
  initialParticipationMode,
  initialListenerCueCount,
  uploadedFileName,
  isUploadingSource,
  onUploadSourceFile,
  onClearUploadedFile,
  onPopulate,
  onSkip,
  onOpenShows,
  showsCount,
  templates,
  onApplyTemplate,
}: StartPageProps) {
  const [userName, setUserName] = useState(initialUserName);
  const [companyName, setCompanyName] = useState(initialCompanyName);
  const [hostsCount, setHostsCount] = useState(initialHostsCount);
  const [hostAName, setHostAName] = useState(initialHostAName);
  const [hostBName, setHostBName] = useState(initialHostBName);
  const [subject, setSubject] = useState(initialSubject);
  const [sourceUrl, setSourceUrl] = useState(initialSourceUrl);
  const [sourceText, setSourceText] = useState(initialSourceText);
  const [lengthPreset, setLengthPreset] = useState<LengthPreset>(initialLengthPreset);
  const [tone, setTone] = useState<ShowTone>(initialTone);
  const [participationMode, setParticipationMode] = useState(initialParticipationMode);
  const [listenerCueCount, setListenerCueCount] =
    useState<ListenerCueDensity>(initialListenerCueCount);

  // Keep synced when a file upload populates sourceText externally
  React.useEffect(() => {
    if (initialSourceText && initialSourceText !== sourceText && uploadedFileName) {
      setSourceText(initialSourceText);
    }
  }, [initialSourceText, uploadedFileName]);

  const buildPayload = (generateNow: boolean): QuickSetupPayload => ({
    userName: userName.trim() || "Listener",
    companyName: companyName.trim(),
    hostsCount,
    hostAName: hostAName.trim() || "Alex",
    hostBName: hostBName.trim() || "Sam",
    subject: subject.trim(),
    sourceUrl: sourceUrl.trim(),
    sourceText: sourceText.trim(),
    lengthPreset,
    tone,
    participationMode,
    listenerCueCount,
    generateNow,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onPopulate(buildPayload(false));
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 py-6 md:py-10">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Hero Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-brand-cyan font-mono text-[11px] uppercase tracking-widest">
              <Radio className="w-3.5 h-3.5" />
              <span>Quick Studio Setup</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-zinc-100">
              Launch your show in seconds
            </h1>
            <p className="text-sm text-zinc-400 max-w-xl leading-relaxed">
              Add any names, company, links, or notes below to pre-fill the entire studio dashboard—or skip straight in and tweak details later.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {showsCount > 0 && (
              <button
                type="button"
                onClick={onOpenShows}
                className="px-3 py-2 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 transition-colors"
              >
                Browse Shows ({showsCount})
              </button>
            )}
            <button
              type="button"
              onClick={onSkip}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-white/10 text-zinc-400 hover:text-zinc-100 hover:bg-white/5 transition-colors"
            >
              <span>Skip for now</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Reusable Show Templates Quick Bar */}
        {templates.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-zinc-400 mr-1">
              <Bookmark className="w-3 h-3 text-brand-cyan" />
              <span>Templates</span>
            </span>
            {templates.slice(0, 6).map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  setHostsCount(tpl.hostsCount);
                  setHostAName(tpl.hostAName);
                  setHostBName(tpl.hostBName);
                  setSubject(tpl.subject);
                  setSourceUrl(tpl.sourceUrl);
                  setLengthPreset(tpl.lengthPreset);
                  setTone(tpl.tone);
                  setParticipationMode(tpl.participationMode);
                  setListenerCueCount(tpl.listenerCueCount);
                  onApplyTemplate(tpl);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-black/40 border border-white/10 text-zinc-200 hover:border-brand-cyan/50 hover:text-brand-cyan transition-colors"
              >
                {tpl.name}
              </button>
            ))}
          </div>
        )}

        {/* Quick Setup Form Card */}
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-brand-panel border border-brand-teal/25 p-5 md:p-7 space-y-6 shadow-xl"
        >
          {/* Section 1: People & Brand */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-header font-semibold uppercase tracking-wider text-zinc-300 border-b border-white/10 pb-2">
              <Building2 className="w-3.5 h-3.5 text-brand-cyan" />
              <span>People &amp; Brand (optional)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label htmlFor="start-user-name" className="text-[11px] text-zinc-400">
                  Your name
                </label>
                <input
                  id="start-user-name"
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  maxLength={LIMITS.DISPLAY_NAME_MAX}
                  placeholder="e.g. Jordan"
                  className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="start-company-name" className="text-[11px] text-zinc-400">
                  Company / Team
                </label>
                <input
                  id="start-company-name"
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  maxLength={LIMITS.COMPANY_NAME_MAX}
                  placeholder="e.g. Northwind Labs"
                  className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="start-host-a" className="text-[11px] text-zinc-400">
                  Host A name
                </label>
                <input
                  id="start-host-a"
                  type="text"
                  value={hostAName}
                  onChange={(e) => setHostAName(e.target.value)}
                  maxLength={32}
                  placeholder="Alex"
                  className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="start-host-b" className="text-[11px] text-zinc-400">
                  Host B name
                </label>
                <input
                  id="start-host-b"
                  type="text"
                  value={hostBName}
                  onChange={(e) => setHostBName(e.target.value)}
                  disabled={hostsCount === 1}
                  maxLength={32}
                  placeholder="Sam"
                  className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan disabled:opacity-40"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Topic, Links & Source Notes */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-header font-semibold uppercase tracking-wider text-zinc-300 border-b border-white/10 pb-2">
              <FileText className="w-3.5 h-3.5 text-brand-cyan" />
              <span>Topic, Links &amp; Source Notes</span>
            </div>

            <div className="space-y-2">
              <label htmlFor="start-subject" className="text-[11px] text-zinc-400">
                What should your show cover?
              </label>
              <input
                id="start-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={LIMITS.SUBJECT_MAX}
                placeholder="e.g. Weekly product roundup, competitor analysis, or an article breakdown"
                className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
              />
              <div className="flex flex-wrap gap-1.5">
                {STARTER_IDEAS.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    onClick={() => setSubject(idea)}
                    className="text-[11px] px-2.5 py-1 rounded-md border border-white/10 bg-black/30 text-zinc-400 hover:text-brand-cyan hover:border-brand-cyan/40 transition-colors"
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <label
                  htmlFor="start-source-url"
                  className="text-[11px] text-zinc-400 inline-flex items-center gap-1.5"
                >
                  <LinkIcon className="w-3 h-3" />
                  <span>Web link or article URL</span>
                </label>
                <input
                  id="start-source-url"
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  maxLength={LIMITS.SOURCE_URL_MAX}
                  placeholder="https://example.com/article"
                  className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                />

                {/* Format / Length / Tone quick pickers */}
                <div className="pt-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-400 inline-flex items-center gap-1.5">
                      <Mic className="w-3 h-3" />
                      <span>Hosts format</span>
                    </span>
                    <div className="inline-flex bg-black/40 border border-white/10 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={() => setHostsCount(1)}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                          hostsCount === 1
                            ? "bg-brand-cyan/20 text-brand-cyan"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <User className="w-3 h-3" />
                        Solo
                      </button>
                      <button
                        type="button"
                        onClick={() => setHostsCount(2)}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                          hostsCount === 2
                            ? "bg-brand-cyan/20 text-brand-cyan"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <Users className="w-3 h-3" />
                        Dual
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 bg-black/40 border border-white/10 rounded-lg p-1">
                    {LENGTH_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setLengthPreset(opt.value)}
                        className={`py-1.5 px-1 rounded text-center transition-colors ${
                          lengthPreset === opt.value
                            ? "bg-brand-cyan/20 text-brand-cyan font-semibold"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <div className="text-[11px] leading-tight">{opt.label}</div>
                        <div className="text-[10px] font-mono opacity-75">{opt.meta}</div>
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-4 gap-1 bg-black/40 border border-white/10 rounded-lg p-1">
                    {TONE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setTone(opt.value)}
                        className={`py-1 px-1 rounded text-[11px] font-medium transition-colors ${
                          tone === opt.value
                            ? "bg-brand-cyan/20 text-brand-cyan"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Optional Live Participation Mode */}
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.04] p-2.5 space-y-2">
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-amber-100">
                          Join the show live (Participation Mode)
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          Reserve speaking cues with a script + ad-lib ideas
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={participationMode}
                        onChange={(e) => setParticipationMode(e.target.checked)}
                        className="w-4 h-4 accent-amber-400 shrink-0"
                      />
                    </label>
                    {participationMode && (
                      <div className="grid grid-cols-3 gap-1 bg-black/40 border border-white/10 rounded-md p-0.5">
                        {(
                          [
                            ["light", "Light (1–2)"],
                            ["balanced", "Balanced (2–3)"],
                            ["heavy", "Heavy (3–4)"],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setListenerCueCount(val)}
                            className={`py-1 rounded text-[10px] font-medium transition-colors ${
                              listenerCueCount === val
                                ? "bg-amber-500/25 text-amber-200"
                                : "text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="start-source-text" className="text-[11px] text-zinc-400">
                    Notes, transcript, or pasted article
                  </label>
                  <label
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border cursor-pointer transition-colors ${
                      isUploadingSource
                        ? "opacity-60 border-white/10 text-zinc-400"
                        : "bg-brand-cyan/10 border-brand-cyan/35 text-brand-cyan hover:bg-brand-cyan/20"
                    }`}
                  >
                    {isUploadingSource ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Reading...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-3 h-3" />
                        <span>Upload PDF / TXT</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept=".pdf,.txt,.md,.markdown,.csv,.json,application/pdf,text/plain,text/markdown"
                      onChange={onUploadSourceFile}
                      disabled={isUploadingSource}
                      className="sr-only"
                    />
                  </label>
                </div>

                {uploadedFileName && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-md px-2.5 py-1">
                    <span className="truncate">{uploadedFileName}</span>
                    <button
                      type="button"
                      onClick={() => {
                        onClearUploadedFile();
                        setSourceText("");
                      }}
                      className="text-emerald-200 hover:text-white shrink-0"
                      aria-label="Clear uploaded file"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}

                <textarea
                  id="start-source-text"
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  maxLength={LIMITS.SOURCE_TEXT_MAX}
                  rows={6}
                  placeholder="Paste any notes, bullet points, links, or article excerpts here..."
                  className="w-full rounded-lg bg-black/50 border border-white/10 p-3 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan resize-y leading-relaxed"
                />
                <div className="text-right text-[10px] font-mono text-zinc-500">
                  {sourceText.length}/{LIMITS.SOURCE_TEXT_MAX}
                </div>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-3 border-t border-white/10">
            <button
              type="button"
              onClick={onSkip}
              className="px-4 py-2.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/5 transition-colors text-center"
            >
              Skip &amp; open empty studio
            </button>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-100 transition-colors"
              >
                <span>Populate Studio</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onPopulate(buildPayload(true))}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-xs font-header font-semibold bg-brand-cyan text-black hover:opacity-90 transition-opacity"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Populate &amp; Generate Show</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
