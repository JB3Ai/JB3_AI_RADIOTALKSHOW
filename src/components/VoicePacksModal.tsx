import * as React from "react";
import { useEffect, useState, useRef } from "react";
import {
  X,
  Download,
  Trash2,
  Play,
  Square,
  Check,
  Loader2,
  Cloud,
  HardDrive,
  Volume2,
} from "lucide-react";
import type { VoiceId } from "@diffusionstudio/vits-web";
import type { TtsEngine } from "../types";
import {
  CURATED_VOICE_PACKS,
  listStoredVoicePacks,
  downloadVoicePack,
  removeVoicePack,
  clearAllVoicePacks,
  previewLocalVoice,
  type LocalVoicePack,
} from "../localTts";

interface VoicePacksModalProps {
  isOpen: boolean;
  ttsEngine: TtsEngine;
  hostsCount: number;
  hostAName: string;
  hostBName: string;
  localVoiceA: VoiceId;
  localVoiceB: VoiceId;
  onClose: () => void;
  onEngineChange: (engine: TtsEngine) => void;
  onLocalVoiceAChange: (voiceId: VoiceId) => void;
  onLocalVoiceBChange: (voiceId: VoiceId) => void;
  onStoredCountChange?: (count: number) => void;
}

export function VoicePacksModal({
  isOpen,
  ttsEngine,
  hostsCount,
  hostAName,
  hostBName,
  localVoiceA,
  localVoiceB,
  onClose,
  onEngineChange,
  onLocalVoiceAChange,
  onLocalVoiceBChange,
  onStoredCountChange,
}: VoicePacksModalProps) {
  const [storedIds, setStoredIds] = useState<Set<string>>(new Set());
  const [downloadingMap, setDownloadingMap] = useState<Record<string, number>>({});
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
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
    onStoredCountChange?.(ids.size);
  };

  useEffect(() => {
    if (isOpen) {
      setErrorText(null);
      refreshStored();
    } else {
      stopPreview();
    }
  }, [isOpen]);

  useEffect(() => {
    return () => stopPreview();
  }, []);

  if (!isOpen) return null;

  const handleDownload = async (pack: LocalVoicePack) => {
    setErrorText(null);
    setDownloadingMap((m) => ({ ...m, [pack.id]: 1 }));
    try {
      await downloadVoicePack(pack.id, (pct) => {
        setDownloadingMap((m) => ({ ...m, [pack.id]: Math.max(1, pct) }));
      });
      await refreshStored();
    } catch (err: any) {
      setErrorText(err?.message || `Could not download ${pack.name}. Check your connection and try again.`);
    } finally {
      setDownloadingMap((m) => {
        const next = { ...m };
        delete next[pack.id];
        return next;
      });
    }
  };

  const handleRemove = async (pack: LocalVoicePack) => {
    setErrorText(null);
    setBusyId(pack.id);
    try {
      await removeVoicePack(pack.id);
      await refreshStored();
    } catch (err: any) {
      setErrorText(err?.message || `Could not remove ${pack.name}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleClearAll = async () => {
    setErrorText(null);
    setBusyId("__all__");
    try {
      stopPreview();
      await clearAllVoicePacks();
      await refreshStored();
    } catch (err: any) {
      setErrorText(err?.message || "Could not clear cached voice packs.");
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
    setErrorText(null);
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
      setErrorText(err?.message || `Could not play preview for ${pack.name}.`);
    }
  };

  const femalePacks = CURATED_VOICE_PACKS.filter((p) => p.gender === "female");
  const malePacks = CURATED_VOICE_PACKS.filter((p) => p.gender === "male");
  const totalStoredMb = Array.from(storedIds).reduce((sum, id) => {
    const match = CURATED_VOICE_PACKS.find((p) => p.id === id);
    return sum + (match?.approxMb ?? 60);
  }, 0);

  const renderPackRow = (pack: LocalVoicePack) => {
    const isInstalled = storedIds.has(pack.id);
    const dlPct = downloadingMap[pack.id];
    const isDownloading = typeof dlPct === "number";
    const isPreviewing = previewingId === pack.id;
    const isHostA = localVoiceA === pack.id;
    const isHostB = hostsCount === 2 && localVoiceB === pack.id;

    return (
      <div
        key={pack.id}
        className="rounded-xl border border-white/10 bg-black/35 p-3.5 space-y-2.5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-header font-semibold text-sm text-zinc-100">
                {pack.name}
              </span>
              <span className="text-[11px] font-mono text-zinc-400">
                {pack.accent} • ~{pack.approxMb} MB
              </span>
              {isInstalled && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded px-1.5 py-0.5">
                  <Check className="w-2.5 h-2.5" />
                  Installed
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
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 transition-colors disabled:opacity-40"
              title={isPreviewing ? "Stop preview" : "Preview voice (downloads if needed)"}
            >
              {isPreviewing ? (
                <>
                  <Square className="w-3 h-3 fill-current text-brand-cyan" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-current text-brand-cyan" />
                  <span>Test</span>
                </>
              )}
            </button>

            {isInstalled ? (
              <button
                type="button"
                onClick={() => handleRemove(pack)}
                disabled={busyId === pack.id}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-colors disabled:opacity-40"
                title="Remove downloaded voice pack"
                aria-label={`Remove ${pack.name}`}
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
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-brand-cyan/15 border border-brand-cyan/40 text-brand-cyan hover:bg-brand-cyan/25 transition-colors disabled:opacity-60"
              >
                {isDownloading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{dlPct}%</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {isDownloading && (
          <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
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
              onEngineChange("local-vits");
            }}
            className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
              isHostA
                ? "bg-brand-cyan/20 border-brand-cyan/50 text-brand-cyan"
                : "bg-black/40 border-white/10 text-zinc-400 hover:text-zinc-100"
            }`}
          >
            {hostAName || "Host A"} {isHostA ? "✓" : ""}
          </button>
          {hostsCount === 2 && (
            <button
              type="button"
              onClick={() => {
                onLocalVoiceBChange(pack.id);
                onEngineChange("local-vits");
              }}
              className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
                isHostB
                  ? "bg-rose-500/20 border-rose-500/50 text-rose-300"
                  : "bg-black/40 border-white/10 text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {hostBName || "Host B"} {isHostB ? "✓" : ""}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
      <div
        role="dialog"
        aria-label="Voice Engine and Offline Voice Packs"
        className="w-full max-w-xl max-h-[88vh] bg-brand-panel border border-brand-teal/30 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Volume2 className="w-4 h-4 text-brand-cyan" />
            <h2 className="font-header font-semibold text-sm text-zinc-100">
              Voice Engine & Offline Packs
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close voice packs"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
          {/* Engine Picker */}
          <div className="space-y-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              Audio Synthesis Engine
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onEngineChange("cloud")}
                className={`p-3 rounded-xl border text-left transition-colors ${
                  ttsEngine === "cloud"
                    ? "bg-brand-cyan/15 border-brand-cyan/50 text-zinc-100"
                    : "bg-black/30 border-white/10 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <div className="flex items-center gap-2 font-header font-semibold text-xs">
                  <Cloud className="w-4 h-4 text-brand-cyan" />
                  <span>Cloud Studio (Gemini)</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                  Expressive dual-host dialogue with laughs, sighs, and backchannels.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onEngineChange("local-vits")}
                className={`p-3 rounded-xl border text-left transition-colors ${
                  ttsEngine === "local-vits"
                    ? "bg-brand-cyan/15 border-brand-cyan/50 text-zinc-100"
                    : "bg-black/30 border-white/10 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <div className="flex items-center gap-2 font-header font-semibold text-xs">
                  <HardDrive className="w-4 h-4 text-emerald-400" />
                  <span>Offline Voice Packs (VITS)</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                  Compressed neural voices stored in your browser. Zero API cost, full WAV download.
                </p>
              </button>
            </div>
          </div>

          {errorText && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {errorText}
            </div>
          )}

          {/* Female Voices */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              Female Voices (2)
            </h3>
            <div className="space-y-2">{femalePacks.map(renderPackRow)}</div>
          </div>

          {/* Male Voices */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              Male Voices (2)
            </h3>
            <div className="space-y-2">{malePacks.map(renderPackRow)}</div>
          </div>
        </div>

        {/* Footer Storage Summary */}
        <div className="px-5 py-3 border-t border-white/10 bg-black/25 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400 shrink-0">
          <span>
            {storedIds.size} of {CURATED_VOICE_PACKS.length} packs cached locally
            {storedIds.size > 0 ? ` (~${totalStoredMb} MB in browser storage)` : ""}
          </span>
          {storedIds.size > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              disabled={busyId === "__all__"}
              className="text-rose-400 hover:text-rose-300 font-medium disabled:opacity-40"
            >
              Clear all packs
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
