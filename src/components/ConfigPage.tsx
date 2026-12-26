import * as React from "react";
import { useEffect, useRef, useState } from "react";
import {
  Settings,
  User,
  Users,
  Volume2,
  Cloud,
  HardDrive,
  Download,
  Trash2,
  Play,
  Square,
  Check,
  Loader2,
  CloudUpload,
  Rocket,
  Bookmark,
  Plus,
} from "lucide-react";
import type { VoiceId } from "@diffusionstudio/vits-web";
import {
  VOICE_OPTIONS,
  LENGTH_OPTIONS,
  TONE_OPTIONS,
  LIMITS,
  type ConsoleTheme,
  type LengthPreset,
  type ShowTemplate,
  type ShowTone,
  type TtsEngine,
} from "../types";
import { AMBIENT_BED_OPTIONS, type AmbientBedMode } from "../ambientBed";
import {
  CURATED_VOICE_PACKS,
  listStoredVoicePacks,
  downloadVoicePack,
  removeVoicePack,
  clearAllVoicePacks,
  previewLocalVoice,
  type LocalVoicePack,
} from "../localTts";

interface ConfigPageProps {
  isSignedIn: boolean;
  userName: string;
  companyName: string;
  hostsCount: number;
  hostAName: string;
  hostAPersona: string;
  hostBName: string;
  hostBPersona: string;
  voiceSelection: string;
  secondaryVoice: string;
  ttsEngine: TtsEngine;
  localVoiceA: VoiceId;
  localVoiceB: VoiceId;
  expressiveReactions: boolean;
  lengthPreset: LengthPreset;
  showTone: ShowTone;
  theme: ConsoleTheme;
  ambientBed: AmbientBedMode;
  ambientVolume: number;
  autoPlayNext: boolean;
  cachedEpisodesCount: number;
  onUserNameChange: (v: string) => void;
  onCompanyNameChange: (v: string) => void;
  onHostsCountChange: (v: number) => void;
  onHostANameChange: (v: string) => void;
  onHostAPersonaChange: (v: string) => void;
  onHostBNameChange: (v: string) => void;
  onHostBPersonaChange: (v: string) => void;
  onVoiceSelectionChange: (v: string) => void;
  onSecondaryVoiceChange: (v: string) => void;
  onTtsEngineChange: (v: TtsEngine) => void;
  onLocalVoiceAChange: (v: VoiceId) => void;
  onLocalVoiceBChange: (v: VoiceId) => void;
  onExpressiveReactionsChange: (v: boolean) => void;
  onLengthPresetChange: (v: LengthPreset) => void;
  onShowToneChange: (v: ShowTone) => void;
  onThemeChange: (v: ConsoleTheme) => void;
  onAmbientBedChange: (v: AmbientBedMode) => void;
  onAmbientVolumeChange: (v: number) => void;
  onAutoPlayNextChange: (v: boolean) => void;
  onSaveProfileToCloud: () => Promise<void>;
  onOpenStartPage: () => void;
  onStoredCountChange: (count: number) => void;
  templates: ShowTemplate[];
  onSaveTemplate: (name: string) => void;
  onApplyTemplate: (template: ShowTemplate) => void;
  onDeleteTemplate: (templateId: string) => void;
}

export function ConfigPage({
  isSignedIn,
  userName,
  companyName,
  hostsCount,
  hostAName,
  hostAPersona,
  hostBName,
  hostBPersona,
  voiceSelection,
  secondaryVoice,
  ttsEngine,
  localVoiceA,
  localVoiceB,
  expressiveReactions,
  lengthPreset,
  showTone,
  theme,
  ambientBed,
  ambientVolume,
  autoPlayNext,
  cachedEpisodesCount,
  onUserNameChange,
  onCompanyNameChange,
  onHostsCountChange,
  onHostANameChange,
  onHostAPersonaChange,
  onHostBNameChange,
  onHostBPersonaChange,
  onVoiceSelectionChange,
  onSecondaryVoiceChange,
  onTtsEngineChange,
  onLocalVoiceAChange,
  onLocalVoiceBChange,
  onExpressiveReactionsChange,
  onLengthPresetChange,
  onShowToneChange,
  onThemeChange,
  onAmbientBedChange,
  onAmbientVolumeChange,
  onAutoPlayNextChange,
  onSaveProfileToCloud,
  onOpenStartPage,
  onStoredCountChange,
  templates,
  onSaveTemplate,
  onApplyTemplate,
  onDeleteTemplate,
}: ConfigPageProps) {
  const [newTemplateName, setNewTemplateName] = useState("");
  const [storedIds, setStoredIds] = useState<Set<string>>(new Set());
  const [downloadingMap, setDownloadingMap] = useState<Record<string, number>>({});
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [packError, setPackError] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [savedProfileFlash, setSavedProfileFlash] = useState(false);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const stopPreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewingId(null);
  };

  const refreshStored = async () => {
    const ids = await listStoredVoicePacks();
    setStoredIds(ids);
    onStoredCountChange(ids.size);
  };

  useEffect(() => {
    refreshStored();
    return () => stopPreview();
  }, []);

  const handleDownload = async (pack: LocalVoicePack) => {
    setPackError(null);
    setDownloadingMap((m) => ({ ...m, [pack.id]: 1 }));
    try {
      await downloadVoicePack(pack.id, (pct) => {
        setDownloadingMap((m) => ({ ...m, [pack.id]: Math.max(1, pct) }));
      });
      await refreshStored();
    } catch (err: any) {
      setPackError(err?.message || `Could not download ${pack.name}.`);
    } finally {
      setDownloadingMap((m) => {
        const next = { ...m };
        delete next[pack.id];
        return next;
      });
    }
  };

  const handleRemove = async (pack: LocalVoicePack) => {
    setPackError(null);
    setBusyId(pack.id);
    try {
      await removeVoicePack(pack.id);
      await refreshStored();
    } catch (err: any) {
      setPackError(err?.message || `Could not remove ${pack.name}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleClearAll = async () => {
    setPackError(null);
    setBusyId("__all__");
    try {
      stopPreview();
      await clearAllVoicePacks();
      await refreshStored();
    } catch (err: any) {
      setPackError(err?.message || "Could not clear voice packs.");
    } finally {
      setBusyId(null);
    }
  };

  const handlePreview = async (pack: LocalVoicePack) => {
    if (previewingId === pack.id) {
      stopPreview();
      return;
    }
    stopPreview();
    setPackError(null);
    setPreviewingId(pack.id);
    try {
      const blob = await previewLocalVoice(pack.id);
      await refreshStored();
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      audio.onended = () => stopPreview();
      audio.onerror = () => stopPreview();
      await audio.play();
    } catch (err: any) {
      stopPreview();
      setPackError(err?.message || `Could not preview ${pack.name}.`);
    }
  };

  const handleCloudSync = async () => {
    setIsSavingProfile(true);
    try {
      await onSaveProfileToCloud();
      setSavedProfileFlash(true);
      window.setTimeout(() => setSavedProfileFlash(false), 1800);
    } finally {
      setIsSavingProfile(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-6 py-5 md:py-7">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-brand-cyan font-mono text-[11px] uppercase tracking-widest">
              <Settings className="w-3.5 h-3.5" />
              <span>Studio Configuration</span>
            </div>
            <h2 className="font-display text-xl md:text-2xl font-bold tracking-wide text-zinc-100">
              Defaults, Hosts &amp; Voice Engine
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400">
              Changes save automatically to your browser and pre-fill every new episode.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenStartPage}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 transition-colors"
            >
              <Rocket className="w-3.5 h-3.5 text-brand-cyan" />
              <span>Quick Start Setup</span>
            </button>

            {isSignedIn && (
              <button
                type="button"
                onClick={handleCloudSync}
                disabled={isSavingProfile}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-brand-cyan/15 border border-brand-cyan/40 text-brand-cyan hover:bg-brand-cyan/25 transition-colors disabled:opacity-50"
              >
                {savedProfileFlash ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Synced</span>
                  </>
                ) : isSavingProfile ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <CloudUpload className="w-3.5 h-3.5" />
                    <span>Sync Profile</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Grid of Config Sections */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Profile & Brand */}
          <section className="rounded-xl bg-brand-panel border border-brand-teal/25 p-5 space-y-4">
            <h3 className="font-header font-semibold text-xs uppercase tracking-wider text-zinc-200 border-b border-white/10 pb-2">
              Listener &amp; Brand Profile
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="cfg-user-name" className="text-[11px] text-zinc-400">
                  Your name
                </label>
                <input
                  id="cfg-user-name"
                  type="text"
                  value={userName}
                  onChange={(e) => onUserNameChange(e.target.value)}
                  maxLength={LIMITS.DISPLAY_NAME_MAX}
                  className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-brand-cyan"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="cfg-company-name" className="text-[11px] text-zinc-400">
                  Company / Team
                </label>
                <input
                  id="cfg-company-name"
                  type="text"
                  value={companyName}
                  onChange={(e) => onCompanyNameChange(e.target.value)}
                  maxLength={LIMITS.COMPANY_NAME_MAX}
                  placeholder="Optional"
                  className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                />
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <span className="text-[11px] text-zinc-400 block">Console theme</span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["dark-obsidian", "Obsidian Studio"],
                    ["neon-cyber", "Neon Cyber"],
                  ] as Array<[ConsoleTheme, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onThemeChange(key)}
                    className={`py-2 px-3 rounded-lg text-xs font-medium border transition-colors ${
                      theme === key
                        ? "bg-brand-cyan/15 border-brand-cyan/50 text-brand-cyan"
                        : "bg-black/30 border-white/10 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Show Production Defaults */}
          <section className="rounded-xl bg-brand-panel border border-brand-teal/25 p-5 space-y-4">
            <h3 className="font-header font-semibold text-xs uppercase tracking-wider text-zinc-200 border-b border-white/10 pb-2">
              Episode &amp; Playback Defaults
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400 block">Default length</label>
                <div className="grid grid-cols-3 gap-1 bg-black/40 border border-white/10 rounded-lg p-0.5">
                  {LENGTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onLengthPresetChange(opt.value)}
                      className={`py-1.5 rounded text-[11px] font-medium transition-colors ${
                        lengthPreset === opt.value
                          ? "bg-brand-cyan/20 text-brand-cyan"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400 block">Default tone</label>
                <select
                  value={showTone}
                  onChange={(e) => onShowToneChange(e.target.value as ShowTone)}
                  className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-brand-cyan"
                >
                  {TONE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Ambient bed</span>
                {ambientBed !== "off" && (
                  <span className="font-mono">{Math.round(ambientVolume * 100)}%</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex bg-black/40 border border-white/10 rounded-lg p-0.5">
                  {AMBIENT_BED_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onAmbientBedChange(opt.value)}
                      className={`px-2.5 py-1 rounded text-[11px] transition-colors ${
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
                  <input
                    type="range"
                    min="0.05"
                    max="1"
                    step="0.05"
                    value={ambientVolume}
                    onChange={(e) => onAmbientVolumeChange(parseFloat(e.target.value))}
                    className="w-24 accent-brand-cyan"
                  />
                )}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs text-zinc-200">Expressive reactions (&lt;laugh&gt;, |mhm|)</span>
                <input
                  type="checkbox"
                  checked={expressiveReactions}
                  onChange={(e) => onExpressiveReactionsChange(e.target.checked)}
                  className="w-4 h-4 accent-brand-cyan"
                />
              </label>
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs text-zinc-200">Auto-play next episode in queue</span>
                <input
                  type="checkbox"
                  checked={autoPlayNext}
                  onChange={(e) => onAutoPlayNextChange(e.target.checked)}
                  className="w-4 h-4 accent-brand-cyan"
                />
              </label>
            </div>
          </section>

          {/* Hosts & Personas */}
          <section className="rounded-xl bg-brand-panel border border-brand-teal/25 p-5 space-y-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-2">
              <h3 className="font-header font-semibold text-xs uppercase tracking-wider text-zinc-200">
                Hosts, Personas &amp; Cloud Voices
              </h3>
              <div className="inline-flex bg-black/40 border border-white/10 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => onHostsCountChange(1)}
                  className={`px-3 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 ${
                    hostsCount === 1 ? "bg-brand-cyan/20 text-brand-cyan" : "text-zinc-400"
                  }`}
                >
                  <User className="w-3 h-3" />
                  Solo
                </button>
                <button
                  type="button"
                  onClick={() => onHostsCountChange(2)}
                  className={`px-3 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 ${
                    hostsCount === 2 ? "bg-brand-cyan/20 text-brand-cyan" : "text-zinc-400"
                  }`}
                >
                  <Users className="w-3 h-3" />
                  Dual Host
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2 rounded-lg bg-black/25 border border-white/5 p-3.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-brand-cyan">
                  Host A (Lead)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={hostAName}
                    onChange={(e) => onHostANameChange(e.target.value)}
                    maxLength={32}
                    placeholder="Alex"
                    className="rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-brand-cyan"
                  />
                  <select
                    value={voiceSelection}
                    onChange={(e) => onVoiceSelectionChange(e.target.value)}
                    className="rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-brand-cyan"
                  >
                    {VOICE_OPTIONS.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label} — {v.tone}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  value={hostAPersona}
                  onChange={(e) => onHostAPersonaChange(e.target.value)}
                  maxLength={240}
                  placeholder="Personality brief (e.g. calm, analytical journalist)"
                  className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                />
              </div>

              <div
                className={`space-y-2 rounded-lg bg-black/25 border border-white/5 p-3.5 ${
                  hostsCount === 1 ? "opacity-45" : ""
                }`}
              >
                <div className="text-[11px] font-mono uppercase tracking-wider text-rose-300">
                  Host B (Co-Host)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={hostBName}
                    onChange={(e) => onHostBNameChange(e.target.value)}
                    disabled={hostsCount === 1}
                    maxLength={32}
                    placeholder="Sam"
                    className="rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-brand-cyan"
                  />
                  <select
                    value={secondaryVoice}
                    onChange={(e) => onSecondaryVoiceChange(e.target.value)}
                    disabled={hostsCount === 1}
                    className="rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-brand-cyan"
                  >
                    {VOICE_OPTIONS.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label} — {v.tone}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  value={hostBPersona}
                  onChange={(e) => onHostBPersonaChange(e.target.value)}
                  disabled={hostsCount === 1}
                  maxLength={240}
                  placeholder="Personality brief (e.g. curious, playful skeptic)"
                  className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                />
              </div>
            </div>
          </section>

          {/* Voice Engine & Downloadable Offline VITS Voice Packs */}
          <section className="rounded-xl bg-brand-panel border border-brand-teal/25 p-5 space-y-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-2">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-brand-cyan" />
                <h3 className="font-header font-semibold text-xs uppercase tracking-wider text-zinc-200">
                  Voice Engine &amp; Offline Voice Packs (VITS)
                </h3>
              </div>
              <span className="text-[11px] font-mono text-zinc-400">
                {storedIds.size}/4 packs • {cachedEpisodesCount} local WAVs cached
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onTtsEngineChange("cloud")}
                className={`p-3.5 rounded-xl border text-left transition-colors ${
                  ttsEngine === "cloud"
                    ? "bg-brand-cyan/15 border-brand-cyan/50 text-zinc-100"
                    : "bg-black/30 border-white/10 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <div className="flex items-center gap-2 font-header font-semibold text-xs">
                  <Cloud className="w-4 h-4 text-brand-cyan" />
                  <span>Cloud Studio (Gemini TTS)</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">
                  Expressive dialogue with laughs, sighs, and backchannels.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onTtsEngineChange("local-vits")}
                className={`p-3.5 rounded-xl border text-left transition-colors ${
                  ttsEngine === "local-vits"
                    ? "bg-emerald-500/15 border-emerald-500/45 text-zinc-100"
                    : "bg-black/30 border-white/10 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <div className="flex items-center gap-2 font-header font-semibold text-xs">
                  <HardDrive className="w-4 h-4 text-emerald-400" />
                  <span>Offline Voice Packs (VITS)</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">
                  Compressed neural voices stored locally in your browser. Zero API key cost.
                </p>
              </button>
            </div>

            {packError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {packError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {CURATED_VOICE_PACKS.map((pack) => {
                const isInstalled = storedIds.has(pack.id);
                const dlPct = downloadingMap[pack.id];
                const isDownloading = typeof dlPct === "number";
                const isPreviewing = previewingId === pack.id;
                const isHostA = localVoiceA === pack.id;
                const isHostB = hostsCount === 2 && localVoiceB === pack.id;

                return (
                  <div
                    key={pack.id}
                    className="rounded-xl border border-white/10 bg-black/30 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-header font-semibold text-sm text-zinc-100">
                            {pack.name}
                          </span>
                          <span className="text-[10px] font-mono uppercase text-zinc-400">
                            {pack.gender} • ~{pack.approxMb} MB
                          </span>
                          {isInstalled && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded px-1.5 py-0.5">
                              <Check className="w-2.5 h-2.5" />
                              Ready
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-400 mt-0.5">{pack.style}</p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handlePreview(pack)}
                          disabled={isDownloading}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 disabled:opacity-40"
                          title={isPreviewing ? "Stop" : "Test voice"}
                        >
                          {isPreviewing ? (
                            <Square className="w-3.5 h-3.5 fill-current text-brand-cyan" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current text-brand-cyan" />
                          )}
                        </button>
                        {isInstalled ? (
                          <button
                            type="button"
                            onClick={() => handleRemove(pack)}
                            disabled={busyId === pack.id}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10"
                            title="Delete pack"
                          >
                            {busyId === pack.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleDownload(pack)}
                            disabled={isDownloading}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-brand-cyan/15 border border-brand-cyan/40 text-brand-cyan hover:bg-brand-cyan/25"
                          >
                            {isDownloading ? (
                              <span>{dlPct}%</span>
                            ) : (
                              <>
                                <Download className="w-3 h-3" />
                                <span>Get</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {isDownloading && (
                      <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                        <div
                          className="h-full bg-brand-cyan transition-[width] duration-150"
                          style={{ width: `${dlPct}%` }}
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/5">
                      <span className="text-[11px] text-zinc-500 mr-1">Assign:</span>
                      <button
                        type="button"
                        onClick={() => {
                          onLocalVoiceAChange(pack.id);
                          onTtsEngineChange("local-vits");
                        }}
                        className={`px-2 py-0.5 rounded text-[11px] border ${
                          isHostA
                            ? "bg-brand-cyan/20 border-brand-cyan/50 text-brand-cyan"
                            : "bg-black/40 border-white/10 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {hostAName || "Host A"} {isHostA ? "✓" : ""}
                      </button>
                      {hostsCount === 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            onLocalVoiceBChange(pack.id);
                            onTtsEngineChange("local-vits");
                          }}
                          className={`px-2 py-0.5 rounded text-[11px] border ${
                            isHostB
                              ? "bg-rose-500/20 border-rose-500/50 text-rose-300"
                              : "bg-black/40 border-white/10 text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {hostBName || "Host B"} {isHostB ? "✓" : ""}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {storedIds.size > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleClearAll}
                  disabled={busyId === "__all__"}
                  className="text-xs text-rose-400 hover:text-rose-300 font-medium"
                >
                  Clear all cached voice packs
                </button>
              </div>
            )}
          </section>

          {/* Reusable Show Templates & Presets */}
          <section className="rounded-xl bg-brand-panel border border-brand-teal/25 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
              <div className="flex items-center gap-2">
                <Bookmark className="w-4 h-4 text-brand-cyan" />
                <h2 className="font-header font-semibold text-xs uppercase tracking-wider text-zinc-200">
                  Show Templates &amp; Presets
                </h2>
              </div>
              <span className="text-[11px] text-zinc-500">
                Save reusable host, voice, tone, ambient bed &amp; participation setups
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newTemplateName.trim();
                if (!clean) return;
                onSaveTemplate(clean);
                setNewTemplateName("");
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                maxLength={LIMITS.TEMPLATE_NAME_MAX}
                placeholder="Name current studio setup (e.g. Friday Product Recap)"
                className="flex-1 rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
              />
              <button
                type="submit"
                disabled={!newTemplateName.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-brand-cyan text-black hover:opacity-90 disabled:opacity-40 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Save Current Setup</span>
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="rounded-lg border border-white/10 bg-black/30 p-3.5 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-semibold text-zinc-100 leading-snug">
                        {tpl.name}
                      </h3>
                      {!tpl.builtIn && (
                        <button
                          type="button"
                          onClick={() => onDeleteTemplate(tpl.id)}
                          className="p-1 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 shrink-0"
                          title="Delete template"
                          aria-label={`Delete ${tpl.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-500 line-clamp-2 leading-snug">
                      {tpl.subject || "Reusable studio format"}
                    </p>
                    <div className="text-[10px] font-mono text-zinc-400 pt-1">
                      {tpl.hostsCount === 1 ? "Solo" : `${tpl.hostAName} & ${tpl.hostBName}`} ·{" "}
                      {tpl.tone} · {tpl.lengthPreset}
                      {tpl.participationMode ? " · Live" : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onApplyTemplate(tpl)}
                    className="w-full py-1.5 rounded-md text-[11px] font-semibold bg-white/5 hover:bg-brand-cyan/15 border border-white/10 hover:border-brand-cyan/40 text-zinc-200 hover:text-brand-cyan transition-colors"
                  >
                    Apply Preset
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
