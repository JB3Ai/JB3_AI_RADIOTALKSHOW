/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as React from "react";
import { useState, useEffect, useRef, useCallback } from "react";
import { onAuthStateChanged, type User as FirebaseUser } from "firebase/auth";
import {
  Radio,
  Sparkles,
  User,
  Users,
  Library,
  LogIn,
  LogOut,
  Link as LinkIcon,
  FileText,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Loader2,
  X,
  Upload,
  Play,
  Pause,
  HardDrive,
  SlidersHorizontal,
  Volume2,
  Rocket,
  LayoutGrid,
  Settings,
  Mic2,
} from "lucide-react";
import type { VoiceId } from "@diffusionstudio/vits-web";
import {
  auth,
  testConnection,
  signInWithGoogle,
  signOutUser,
  loadUserProfile,
  saveUserProfile,
  createEpisodeInCloud,
  updateEpisodeScriptInCloud,
  updateEpisodeVisibilityInCloud,
  updateEpisodeExportLinksInCloud,
  uploadEpisodeAudioToCloudStorage,
  uploadEpisodeCoverToCloudStorage,
  saveShowTemplateInCloud,
  deleteShowTemplateInCloud,
  subscribeToShowTemplates,
  requestDriveAccessToken,
  clearDriveAccessToken,
  deleteEpisodeInCloud,
  subscribeToMyEpisodes,
  fetchSharedEpisodes,
  getEpisodeById,
} from "./firebase";
import { uploadEpisodeToGoogleDrive, DriveAuthError } from "./googleDrive";
import {
  cacheEpisodeAudio,
  getCachedEpisodeAudio,
  removeCachedEpisodeAudio,
  listCachedEpisodeIds,
  audioAssetToBlob,
  cacheEpisodeCover,
  getCachedEpisodeCover,
  cacheMicClip,
  getCachedMicClip,
} from "./audioCache";
import {
  CURATED_VOICE_PACKS,
  listStoredVoicePacks,
  synthesizeEpisodeWithLocalVits,
  stripReactionCuesForLocalTts,
} from "./localTts";
import { AmbientBedEngine, type AmbientBedMode } from "./ambientBed";
import { mixAmbientBedIntoWav } from "./audioMixer";
import {
  STARTER_EPISODE,
  STARTER_SHOW_TEMPLATES,
  VOICE_OPTIONS,
  TONE_OPTIONS,
  LENGTH_OPTIONS,
  LIMITS,
  pickSecondaryVoice,
  estimateSegmentSeconds,
  sumDuration,
  createEpisodeId,
  formatTime,
  sanitizeFileName,
  type AudioAsset,
  type ConsoleTheme,
  type Episode,
  type LengthPreset,
  type ListenerCueDensity,
  type ScriptSegment,
  type ShowTemplate,
  type ShowTone,
  type TranscriptFormat,
  type TtsEngine,
} from "./types";
import { LiveBroadcastMixer } from "./liveMixer";
import { StudioPlayer } from "./components/StudioPlayer";
import { TranscriptPane } from "./components/TranscriptPane";
import { LibraryPanel } from "./components/LibraryPanel";
import { VoicePacksModal } from "./components/VoicePacksModal";
import { StartPage, type QuickSetupPayload } from "./components/StartPage";
import { ShowsPage } from "./components/ShowsPage";
import { ConfigPage } from "./components/ConfigPage";
import { LiveSessionBar, type LiveSessionState } from "./components/LiveSessionBar";
import { TeleprompterModal, type TeleprompterMode } from "./components/TeleprompterModal";

type ActiveView = "start" | "studio" | "shows" | "config";

const TOPIC_PRESETS = [
  "How modern web apps stay fast on mobile",
  "The craft of great product audio and sound design",
  "Building calm, clutter-free software interfaces",
];

function computeSegmentStarts(segments: ScriptSegment[]): number[] {
  const starts: number[] = [];
  let acc = 0;
  for (const s of segments) {
    starts.push(acc);
    acc += Number(s.durationSeconds) || 0;
  }
  return starts;
}

function computeHostOnlyTimeline(segments: ScriptSegment[]): { starts: number[]; total: number } {
  const starts: number[] = [];
  let acc = 0;
  for (const s of segments) {
    starts.push(acc);
    if (s.role !== "listener") {
      acc += Number(s.durationSeconds) || 0;
    }
  }
  return { starts, total: acc };
}

function segmentIndexForTime(
  segments: ScriptSegment[],
  time: number,
  audioDuration?: number,
  skipListenerDurations = false
): number {
  if (segments.length === 0) return 0;
  if (skipListenerDurations) {
    const { starts, total } = computeHostOnlyTimeline(segments);
    if (total <= 0) return 0;
    const scaled = audioDuration && audioDuration > 0 ? (time / audioDuration) * total : time;
    let activeIdx = 0;
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].role === "listener") continue;
      if (scaled >= starts[i]) activeIdx = i;
    }
    return activeIdx;
  }
  const estTotal = segments.reduce((acc, s) => acc + (Number(s.durationSeconds) || 0), 0);
  if (estTotal <= 0) return 0;
  const scaled = audioDuration && audioDuration > 0 ? (time / audioDuration) * estTotal : time;
  let acc = 0;
  for (let i = 0; i < segments.length; i++) {
    acc += Number(segments[i].durationSeconds) || 0;
    if (scaled < acc) return i;
  }
  return segments.length - 1;
}

function formatSrtTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const h = Math.floor(safe / 3600).toString().padStart(2, "0");
  const m = Math.floor((safe % 3600) / 60).toString().padStart(2, "0");
  const s = Math.floor(safe % 60).toString().padStart(2, "0");
  const ms = Math.floor((safe % 1) * 1000).toString().padStart(3, "0");
  return `${h}:${m}:${s},${ms}`;
}

function friendlyHttpError(status: number, fallback: string): string {
  if (status === 502 || status === 503 || status === 504) {
    return "The studio server took too long to respond or restarted. Please try again—for longer shows, try a shorter episode length.";
  }
  if (status === 413) {
    return "The request was too large. Try shortening your pasted source notes.";
  }
  if (status === 404) {
    return "The requested studio endpoint could not be found. Try refreshing the page.";
  }
  return fallback;
}

async function parseApiJson<T = any>(response: Response, fallbackError: string): Promise<T> {
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  const raw = await response.text();
  const trimmed = raw.trim();

  if (contentType.includes("application/json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const data = trimmed ? JSON.parse(trimmed) : {};
      if (!response.ok) {
        throw new Error(data?.error || friendlyHttpError(response.status, fallbackError));
      }
      return data as T;
    } catch (err) {
      if (err instanceof SyntaxError) {
        throw new Error(friendlyHttpError(response.status, fallbackError));
      }
      throw err;
    }
  }

  if (trimmed.startsWith("<") || contentType.includes("text/html")) {
    throw new Error(friendlyHttpError(response.status, fallbackError));
  }

  if (!response.ok) {
    throw new Error(trimmed.slice(0, 200) || friendlyHttpError(response.status, fallbackError));
  }

  throw new Error(friendlyHttpError(response.status, fallbackError));
}

async function fetchSynthesizedAudioAsset(payload: {
  segments: ScriptSegment[];
  hostsCount: number;
  primaryVoice: string;
  secondaryVoice: string;
  hostAName?: string;
  hostBName?: string;
  expressiveReactions?: boolean;
}): Promise<AudioAsset> {
  const response = await fetch("/api/synthesize-audio?format=binary", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "audio/wav, application/json",
    },
    body: JSON.stringify(payload),
  });

  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (response.ok && contentType.startsWith("audio/")) {
    const blob = await response.blob();
    if (blob.size === 0) {
      throw new Error("Studio audio synthesis returned an empty file.");
    }
    return {
      blob,
      mimeType: contentType.split(";")[0] || "audio/wav",
    };
  }

  const data = await parseApiJson<{ audioData?: string; audioMimeType?: string; error?: string }>(
    response,
    "Studio audio synthesis failed."
  );

  if (data?.audioData) {
    return {
      base64: data.audioData,
      mimeType: data.audioMimeType || "audio/wav",
    };
  }

  throw new Error(data?.error || "Studio audio synthesis returned no audio data.");
}

async function fetchGeneratedCoverBlob(payload: {
  title: string;
  subject: string;
  tone: ShowTone;
  hostsCount: number;
}): Promise<Blob> {
  const response = await fetch("/api/generate-cover?format=binary", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "image/png, image/jpeg, application/json",
    },
    body: JSON.stringify(payload),
  });

  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (response.ok && contentType.startsWith("image/")) {
    const blob = await response.blob();
    if (blob.size === 0) throw new Error("Generated cover image was empty.");
    return blob;
  }

  const data = await parseApiJson<{ imageData?: string; mimeType?: string; error?: string }>(
    response,
    "Cover art generation failed."
  );
  if (data?.imageData) {
    const binary = atob(data.imageData);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: data.mimeType || "image/png" });
  }

  throw new Error(data?.error || "Cover art generation returned no image.");
}

function getEpisodeHostNames(episode: Episode, fallbackA = "Alex", fallbackB = "Sam"): [string, string] {
  const names: string[] = [];
  for (const seg of episode.segments) {
    if (seg.role === "listener") continue;
    const n = (seg.speaker || "").trim();
    if (n && !names.some((existing) => existing.toLowerCase() === n.toLowerCase())) {
      names.push(n);
    }
  }
  const a = names[0] || fallbackA;
  const b = names[1] || (a.toLowerCase() === fallbackB.toLowerCase() ? "Sam" : fallbackB);
  return [a, b];
}

export default function App() {
  // Auth & Cloud State
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [myEpisodes, setMyEpisodes] = useState<Episode[]>([]);
  const [sharedEpisodes, setSharedEpisodes] = useState<Episode[]>([]);
  const [isLoadingShared, setIsLoadingShared] = useState(false);
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [isSavingCloud, setIsSavingCloud] = useState(false);

  // Studio Settings
  const [userName, setUserName] = useState<string>(
    () => localStorage.getItem("ai_radio_userName") || "Listener"
  );
  const [companyName, setCompanyName] = useState<string>(
    () => localStorage.getItem("ai_radio_companyName") || ""
  );
  const [voiceSelection, setVoiceSelection] = useState<string>(
    () => localStorage.getItem("ai_radio_voice") || "Kore"
  );
  const [secondaryVoice, setSecondaryVoice] = useState<string>(
    () => localStorage.getItem("ai_radio_voice_secondary") || pickSecondaryVoice(localStorage.getItem("ai_radio_voice") || "Kore")
  );
  const [hostsCount, setHostsCount] = useState<number>(() =>
    parseInt(localStorage.getItem("ai_radio_hostsCount") || "2", 10) === 1 ? 1 : 2
  );
  const [theme, setTheme] = useState<ConsoleTheme>(() =>
    localStorage.getItem("ai_radio_theme") === "neon-cyber" ? "neon-cyber" : "dark-obsidian"
  );
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(
    () => parseFloat(localStorage.getItem("ai_radio_speed") || "1.0") || 1.0
  );

  // Episode Composer State
  const [subjectText, setSubjectText] = useState("");
  const [lengthPreset, setLengthPreset] = useState<LengthPreset>("standard");
  const [showTone, setShowTone] = useState<ShowTone>("deep-dive");
  const [showGrounding, setShowGrounding] = useState(false);
  const [showHostPersonas, setShowHostPersonas] = useState(false);
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceText, setSourceText] = useState("");
  const [uploadedFileName, setUploadedFileName] = useState("");
  const [isUploadingSource, setIsUploadingSource] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStatus, setGenerationStatus] = useState("");

  // Custom Host Personas & Expressive Reactions
  const [hostAName, setHostAName] = useState<string>(
    () => localStorage.getItem("ai_radio_hostA_name") || "Alex"
  );
  const [hostAPersona, setHostAPersona] = useState<string>(
    () => localStorage.getItem("ai_radio_hostA_persona") || "Analytical, poised lead host"
  );
  const [hostBName, setHostBName] = useState<string>(
    () => localStorage.getItem("ai_radio_hostB_name") || "Sam"
  );
  const [hostBPersona, setHostBPersona] = useState<string>(
    () => localStorage.getItem("ai_radio_hostB_persona") || "Curious, witty co-host"
  );
  const [expressiveReactions, setExpressiveReactions] = useState<boolean>(
    () => localStorage.getItem("ai_radio_expressive") !== "false"
  );

  // User Participation Mode (live listener cues & one-take recording)
  const [participationMode, setParticipationMode] = useState<boolean>(
    () => localStorage.getItem("ai_radio_participation") === "true"
  );
  const [listenerCueCount, setListenerCueCount] = useState<ListenerCueDensity>(() => {
    const saved = localStorage.getItem("ai_radio_listener_cues");
    return saved === "light" || saved === "heavy" ? saved : "balanced";
  });
  const [liveState, setLiveState] = useState<LiveSessionState>("idle");
  const [isMicHot, setIsMicHot] = useState(false);
  const [liveElapsed, setLiveElapsed] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [autoPauseOnListenerTurn, setAutoPauseOnListenerTurn] = useState(true);
  const [duckOnJumpIn, setDuckOnJumpIn] = useState(true);
  const [hasMicClip, setHasMicClip] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [micTranscript, setMicTranscript] = useState("");
  const [isTranscribingMic, setIsTranscribingMic] = useState(false);
  const [isGeneratingReaction, setIsGeneratingReaction] = useState(false);

  // Voice Engine & Offline VITS Voice Packs
  const [ttsEngine, setTtsEngine] = useState<TtsEngine>(() =>
    localStorage.getItem("ai_radio_tts_engine") === "local-vits" ? "local-vits" : "cloud"
  );
  const [localVoiceA, setLocalVoiceA] = useState<VoiceId>(
    () => (localStorage.getItem("ai_radio_local_voice_a") as VoiceId) || "en_US-hfc_female-medium"
  );
  const [localVoiceB, setLocalVoiceB] = useState<VoiceId>(
    () => (localStorage.getItem("ai_radio_local_voice_b") as VoiceId) || "en_US-ryan-medium"
  );
  const [installedVoiceCount, setInstalledVoiceCount] = useState(0);
  const [isVoicePacksOpen, setIsVoicePacksOpen] = useState(false);

  // Top-level view navigation (Start / Studio / Shows / Config)
  const [activeView, setActiveView] = useState<ActiveView>(() => {
    if (new URLSearchParams(window.location.search).has("episode")) return "studio";
    return localStorage.getItem("ai_radio_onboarded") === "true" ? "studio" : "start";
  });

  // Mobile Tab Navigation (inside Studio view)
  const [mobileTab, setMobileTab] = useState<"create" | "player" | "transcript">("player");

  // Active Episode, Audio & Cover Art State
  const [currentEpisode, setCurrentEpisode] = useState<Episode>(STARTER_EPISODE);
  const [audioAsset, setAudioAsset] = useState<AudioAsset | null>(null);
  const [audioObjectUrl, setAudioObjectUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState<number>(0);
  const [coverArtBlob, setCoverArtBlob] = useState<Blob | null>(null);
  const [coverArtUrl, setCoverArtUrl] = useState<string | null>(null);
  const [isGeneratingCover, setIsGeneratingCover] = useState(false);
  const [audioEngineLabel, setAudioEngineLabel] = useState<string>("Studio WAV");
  const [isRebuildingAudio, setIsRebuildingAudio] = useState(false);
  const [isExportingCloud, setIsExportingCloud] = useState(false);
  const [cloudExportProgress, setCloudExportProgress] = useState(0);
  const [isExportingDrive, setIsExportingDrive] = useState(false);
  const [regeneratingIndex, setRegeneratingIndex] = useState<number | null>(null);
  const [isAskingFollowUp, setIsAskingFollowUp] = useState(false);

  // Playback State
  const [isPlaying, setIsPlaying] = useState(false);
  const [isSpeechFallback, setIsSpeechFallback] = useState(false);
  const [currentSegmentIndex, setCurrentSegmentIndex] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [ambientBed, setAmbientBed] = useState<AmbientBedMode>(() => {
    const saved = localStorage.getItem("ai_radio_ambient_bed");
    return saved === "warm-pad" || saved === "night-rain" || saved === "soft-pulse" ? saved : "off";
  });
  const [ambientVolume, setAmbientVolume] = useState<number>(
    () => parseFloat(localStorage.getItem("ai_radio_ambient_vol") || "0.35") || 0.35
  );
  const [includeAmbientInExport, setIncludeAmbientInExport] = useState<boolean>(
    () => localStorage.getItem("ai_radio_export_ambient") !== "false"
  );
  const [teleprompterMode, setTeleprompterMode] = useState<TeleprompterMode>("closed");
  const [customTemplates, setCustomTemplates] = useState<ShowTemplate[]>(() => {
    try {
      const raw = localStorage.getItem("ai_radio_templates");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [autoPlayNext, setAutoPlayNext] = useState<boolean>(
    () => localStorage.getItem("ai_radio_autoplay_next") === "true"
  );
  const [cachedIds, setCachedIds] = useState<Set<string>>(new Set());

  // Feedback State
  const [notice, setNotice] = useState<{ type: "error" | "info"; text: string } | null>(null);
  const [exportedFlash, setExportedFlash] = useState(false);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const simTimerRef = useRef<number | null>(null);
  const ambientEngineRef = useRef<AmbientBedEngine | null>(null);
  const liveMixerRef = useRef<LiveBroadcastMixer | null>(null);
  const liveRafRef = useRef<number | null>(null);
  const liveStateRef = useRef<LiveSessionState>("idle");
  const isMicHotRef = useRef(false);
  const duckOnJumpInRef = useRef(true);
  const autoPauseRef = useRef(true);
  const autoPausedListenerIdxRef = useRef<number | null>(null);
  const lastAutoPausedIdxRef = useRef<number | null>(null);
  const toggleJumpInRef = useRef<() => void>(() => {});
  const pendingAutoStartRef = useRef(false);
  const currentEpisodeRef = useRef(currentEpisode);
  const currentSegmentRef = useRef(currentSegmentIndex);
  const playbackSpeedRef = useRef(playbackSpeed);
  const profileLoadedRef = useRef<string | null>(null);
  const playPauseRef = useRef<() => void>(() => {});
  const seekTimeRef = useRef<(s: number) => void>(() => {});
  const jumpSegmentRef = useRef<(i: number) => void>(() => {});

  useEffect(() => {
    currentEpisodeRef.current = currentEpisode;
  }, [currentEpisode]);
  useEffect(() => {
    currentSegmentRef.current = currentSegmentIndex;
  }, [currentSegmentIndex]);
  useEffect(() => {
    playbackSpeedRef.current = playbackSpeed;
  }, [playbackSpeed]);
  useEffect(() => {
    liveStateRef.current = liveState;
  }, [liveState]);
  useEffect(() => {
    isMicHotRef.current = isMicHot;
  }, [isMicHot]);
  useEffect(() => {
    duckOnJumpInRef.current = duckOnJumpIn;
  }, [duckOnJumpIn]);
  useEffect(() => {
    autoPauseRef.current = autoPauseOnListenerTurn;
  }, [autoPauseOnListenerTurn]);

  // Persist local preferences
  useEffect(() => localStorage.setItem("ai_radio_userName", userName), [userName]);
  useEffect(() => localStorage.setItem("ai_radio_companyName", companyName), [companyName]);
  useEffect(() => localStorage.setItem("ai_radio_voice", voiceSelection), [voiceSelection]);
  useEffect(() => localStorage.setItem("ai_radio_voice_secondary", secondaryVoice), [secondaryVoice]);
  useEffect(() => localStorage.setItem("ai_radio_hostsCount", String(hostsCount)), [hostsCount]);
  useEffect(() => localStorage.setItem("ai_radio_theme", theme), [theme]);
  useEffect(() => localStorage.setItem("ai_radio_speed", String(playbackSpeed)), [playbackSpeed]);
  useEffect(() => localStorage.setItem("ai_radio_ambient_bed", ambientBed), [ambientBed]);
  useEffect(() => localStorage.setItem("ai_radio_ambient_vol", String(ambientVolume)), [ambientVolume]);
  useEffect(() => localStorage.setItem("ai_radio_autoplay_next", String(autoPlayNext)), [autoPlayNext]);
  useEffect(() => localStorage.setItem("ai_radio_hostA_name", hostAName), [hostAName]);
  useEffect(() => localStorage.setItem("ai_radio_hostA_persona", hostAPersona), [hostAPersona]);
  useEffect(() => localStorage.setItem("ai_radio_hostB_name", hostBName), [hostBName]);
  useEffect(() => localStorage.setItem("ai_radio_hostB_persona", hostBPersona), [hostBPersona]);
  useEffect(() => localStorage.setItem("ai_radio_expressive", String(expressiveReactions)), [expressiveReactions]);
  useEffect(() => localStorage.setItem("ai_radio_participation", String(participationMode)), [participationMode]);
  useEffect(() => localStorage.setItem("ai_radio_listener_cues", listenerCueCount), [listenerCueCount]);
  useEffect(() => localStorage.setItem("ai_radio_tts_engine", ttsEngine), [ttsEngine]);
  useEffect(() => localStorage.setItem("ai_radio_local_voice_a", localVoiceA), [localVoiceA]);
  useEffect(() => localStorage.setItem("ai_radio_local_voice_b", localVoiceB), [localVoiceB]);

  const refreshCachedIds = useCallback(() => {
    listCachedEpisodeIds().then(setCachedIds).catch(() => {});
  }, []);

  useEffect(() => {
    refreshCachedIds();
    listStoredVoicePacks()
      .then((ids) => setInstalledVoiceCount(ids.size))
      .catch(() => {});
  }, [refreshCachedIds]);

  // Procedural ambient bed engine lifecycle
  useEffect(() => {
    ambientEngineRef.current = new AmbientBedEngine();
    return () => {
      ambientEngineRef.current?.dispose();
      ambientEngineRef.current = null;
    };
  }, []);

  useEffect(() => {
    ambientEngineRef.current?.update(
      ambientBed,
      isPlaying,
      isMuted ? 0 : ambientVolume
    );
  }, [ambientBed, isPlaying, ambientVolume, isMuted]);

  // Sync audio element properties
  useEffect(() => {
    const el = audioElRef.current;
    if (!el) return;
    el.playbackRate = playbackSpeed;
  }, [playbackSpeed, audioObjectUrl]);

  useEffect(() => {
    const el = audioElRef.current;
    if (!el) return;
    el.volume = isMuted ? 0 : volume;
  }, [volume, isMuted, audioObjectUrl]);

  // Manage Blob URL lifecycle cleanly
  useEffect(() => {
    const blob = audioAssetToBlob(audioAsset);
    if (!blob) {
      setAudioObjectUrl(null);
      setAudioDuration(0);
      return;
    }
    const url = URL.createObjectURL(blob);
    setAudioObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [audioAsset]);

  // Manage cover art Blob URL lifecycle
  useEffect(() => {
    if (!coverArtBlob) {
      setCoverArtUrl(null);
      return;
    }
    const url = URL.createObjectURL(coverArtBlob);
    setCoverArtUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [coverArtBlob]);

  // Load cached cover art & isolated mic clip whenever active episode changes
  useEffect(() => {
    let cancelled = false;
    setMicTranscript("");
    setLiveError(null);
    autoPausedListenerIdxRef.current = null;
    lastAutoPausedIdxRef.current = null;
    getCachedEpisodeCover(currentEpisode.id)
      .then((blob) => {
        if (!cancelled) setCoverArtBlob(blob);
      })
      .catch(() => {
        if (!cancelled) setCoverArtBlob(null);
      });
    getCachedMicClip(currentEpisode.id)
      .then((blob) => {
        if (!cancelled) setHasMicClip(Boolean(blob && blob.size > 0));
      })
      .catch(() => {
        if (!cancelled) setHasMicClip(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentEpisode.id]);

  // Startup Firestore connectivity check + Auth state listener
  useEffect(() => {
    testConnection();
    if (!auth) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load shared episode from ?episode=<id> deep-link if present
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedId = params.get("episode");
    if (!sharedId) return;
    getEpisodeById(sharedId).then(async (ep) => {
      if (!ep) return;
      setCurrentEpisode(ep);
      const cached = await getCachedEpisodeAudio(ep.id);
      setAudioAsset(audioAssetToBlob(cached) ? cached : null);
    });
  }, []);

  // Load user cloud profile once per sign-in
  useEffect(() => {
    if (!authReady || !authUser) {
      profileLoadedRef.current = null;
      return;
    }
    if (profileLoadedRef.current === authUser.uid) return;
    profileLoadedRef.current = authUser.uid;

    loadUserProfile(authUser.uid)
      .then((profile) => {
        if (profile) {
          setUserName(profile.displayName || authUser.displayName || "Listener");
          setCompanyName(profile.companyName || "");
          setVoiceSelection(profile.preferredVoice || "Kore");
          setHostsCount(profile.preferredHostsCount === 1 ? 1 : 2);
          setTheme(profile.preferredTheme === "neon-cyber" ? "neon-cyber" : "dark-obsidian");
        } else if (authUser.displayName && userName === "Listener") {
          setUserName(authUser.displayName.slice(0, LIMITS.DISPLAY_NAME_MAX));
        }
      })
      .catch((err) => {
        console.warn("Could not load user preferences:", err);
      });
  }, [authReady, authUser]);

  // Subscribe to signed-in user's episodes
  useEffect(() => {
    if (!authReady || !authUser) {
      setMyEpisodes([]);
      return;
    }
    const unsub = subscribeToMyEpisodes(
      authUser.uid,
      (episodes) => setMyEpisodes(episodes),
      (err) => {
        console.error("Failed to sync library:", err);
        setNotice({ type: "error", text: "Could not load your saved episodes right now." });
      }
    );
    return unsub;
  }, [authReady, authUser]);

  // Persist custom templates & export ambient flag locally
  useEffect(() => {
    localStorage.setItem("ai_radio_export_ambient", String(includeAmbientInExport));
  }, [includeAmbientInExport]);

  useEffect(() => {
    try {
      localStorage.setItem("ai_radio_templates", JSON.stringify(customTemplates));
    } catch {
      // ignore storage quota errors
    }
  }, [customTemplates]);

  // Subscribe to signed-in user's cloud-synced show templates
  useEffect(() => {
    if (!authReady || !authUser) return;
    const unsub = subscribeToShowTemplates(authUser.uid, (cloudList) => {
      if (cloudList.length > 0) {
        setCustomTemplates(cloudList);
      }
    });
    return unsub;
  }, [authReady, authUser]);

  const allTemplates = React.useMemo(
    () => [...customTemplates, ...STARTER_SHOW_TEMPLATES],
    [customTemplates]
  );

  const handleSaveTemplate = async (name: string) => {
    const cleanName = name.trim().slice(0, LIMITS.TEMPLATE_NAME_MAX);
    if (!cleanName) return;
    const id = `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const newTpl: ShowTemplate = {
      id,
      name: cleanName,
      subject: subjectText.trim().slice(0, LIMITS.SUBJECT_MAX),
      sourceUrl: sourceUrl.trim().slice(0, LIMITS.SOURCE_URL_MAX),
      hostsCount,
      hostAName: hostAName.trim() || "Alex",
      hostAPersona: hostAPersona.trim(),
      hostBName: hostBName.trim() || "Sam",
      hostBPersona: hostBPersona.trim(),
      primaryVoice: voiceSelection,
      secondaryVoice,
      lengthPreset,
      tone: showTone,
      ambientBed,
      expressiveReactions,
      participationMode,
      listenerCueCount,
    };
    setCustomTemplates((prev) => [newTpl, ...prev].slice(0, LIMITS.MAX_TEMPLATES));
    if (authUser && authUser.emailVerified) {
      saveShowTemplateInCloud(authUser.uid, newTpl).catch((err) => {
        console.warn("Could not sync template to cloud:", err);
      });
    }
    setNotice({
      type: "info",
      text: `Saved show template "${cleanName}"${authUser ? " to your cloud account." : " locally."}`,
    });
  };

  const handleApplyTemplate = (tpl: ShowTemplate) => {
    setSubjectText(tpl.subject);
    setSourceUrl(tpl.sourceUrl);
    setHostsCount(tpl.hostsCount === 1 ? 1 : 2);
    setHostAName(tpl.hostAName || "Alex");
    setHostAPersona(tpl.hostAPersona || "");
    setHostBName(tpl.hostBName || "Sam");
    setHostBPersona(tpl.hostBPersona || "");
    setVoiceSelection(tpl.primaryVoice || "Kore");
    setSecondaryVoice(tpl.secondaryVoice || "Puck");
    setLengthPreset(tpl.lengthPreset);
    setShowTone(tpl.tone);
    setAmbientBed(tpl.ambientBed);
    setExpressiveReactions(tpl.expressiveReactions);
    setParticipationMode(tpl.participationMode);
    setListenerCueCount(tpl.listenerCueCount);
    if (tpl.sourceUrl) setShowGrounding(true);
    setNotice({
      type: "info",
      text: `Applied preset "${tpl.name}".`,
    });
  };

  const handleDeleteTemplate = async (templateId: string) => {
    setCustomTemplates((prev) => prev.filter((t) => t.id !== templateId));
    if (authUser && authUser.emailVerified) {
      deleteShowTemplateInCloud(authUser.uid, templateId).catch(() => {});
    }
  };

  const refreshSharedEpisodes = useCallback(async () => {
    setIsLoadingShared(true);
    try {
      const list = await fetchSharedEpisodes();
      setSharedEpisodes(list);
    } catch (err) {
      console.error("Could not load shared library:", err);
    } finally {
      setIsLoadingShared(false);
    }
  }, []);

  useEffect(() => {
    refreshSharedEpisodes();
  }, [refreshSharedEpisodes]);

  // Debounced cloud profile save when signed in
  useEffect(() => {
    if (!authReady || !authUser || !authUser.emailVerified) return;
    if (profileLoadedRef.current !== authUser.uid) return;
    const handle = window.setTimeout(() => {
      saveUserProfile(authUser.uid, {
        displayName: userName || authUser.displayName || "Listener",
        companyName,
        preferredVoice: voiceSelection,
        preferredHostsCount: hostsCount,
        preferredTheme: theme,
      }).catch(() => {});
    }, 1500);
    return () => clearTimeout(handle);
  }, [authReady, authUser, userName, companyName, voiceSelection, hostsCount, theme]);

  // Clean up playback helpers
  const stopAllPlayback = useCallback(() => {
    setIsPlaying(false);
    setIsSpeechFallback(false);
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    if (simTimerRef.current) {
      clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopAllPlayback();
      if (liveRafRef.current) cancelAnimationFrame(liveRafRef.current);
      liveMixerRef.current?.cancel();
      liveMixerRef.current = null;
    };
  }, [stopAllPlayback]);

  const speakSegment = useCallback(
    (index: number) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      const seg = currentEpisodeRef.current.segments[index];
      if (!seg) return;

      const spoken = stripReactionCuesForLocalTts(seg.text) || seg.text;
      const utterance = new SpeechSynthesisUtterance(spoken);
      utterance.rate = playbackSpeedRef.current;
      utterance.volume = isMuted ? 0 : volume;
      const voices = window.speechSynthesis.getVoices();
      const [epHostA] = getEpisodeHostNames(currentEpisodeRef.current);
      const isHostB =
        currentEpisodeRef.current.hostsCount === 2 &&
        (seg.speaker || "").trim().toLowerCase() !== epHostA.toLowerCase();
      if (isHostB) {
        const pick = voices.find((v) => /female|zira|samantha|hazel|uk english female/i.test(v.name));
        if (pick) utterance.voice = pick;
        utterance.pitch = 1.1;
      } else {
        const pick = voices.find((v) => /google us english|david|daniel|male/i.test(v.name));
        if (pick) utterance.voice = pick;
        utterance.pitch = 0.96;
      }
      window.speechSynthesis.speak(utterance);
    },
    [isMuted, volume]
  );

  const getNextQueuedEpisode = useCallback(
    (activeId: string): Episode | null => {
      const myIdx = myEpisodes.findIndex((e) => e.id === activeId);
      if (myIdx >= 0 && myIdx + 1 < myEpisodes.length) return myEpisodes[myIdx + 1];
      const sharedIdx = sharedEpisodes.findIndex((e) => e.id === activeId);
      if (sharedIdx >= 0 && sharedIdx + 1 < sharedEpisodes.length) return sharedEpisodes[sharedIdx + 1];
      return null;
    },
    [myEpisodes, sharedEpisodes]
  );

  const nextQueuedEpisode = getNextQueuedEpisode(currentEpisode.id);

  const startSpeechSimulation = useCallback(
    (fromTimeSeconds: number, fromSegmentIndex: number) => {
      const total = currentEpisodeRef.current.totalDuration;
      const startWall = Date.now() - (fromTimeSeconds * 1000) / playbackSpeedRef.current;
      setIsSpeechFallback(true);
      setIsPlaying(true);
      setCurrentTime(fromTimeSeconds);
      setCurrentSegmentIndex(fromSegmentIndex);

      if (simTimerRef.current) clearInterval(simTimerRef.current);
      simTimerRef.current = window.setInterval(() => {
        const elapsed = ((Date.now() - startWall) / 1000) * playbackSpeedRef.current;
        if (elapsed >= total) {
          stopAllPlayback();
          setCurrentTime(total);
          if (autoPlayNext) {
            const next = getNextQueuedEpisode(currentEpisodeRef.current.id);
            if (next) {
              pendingAutoStartRef.current = true;
              handleSelectEpisode(next);
            }
          }
          return;
        }
        setCurrentTime(elapsed);
        const idx = segmentIndexForTime(currentEpisodeRef.current.segments, elapsed);
        if (idx !== currentSegmentRef.current) {
          setCurrentSegmentIndex(idx);
          speakSegment(idx);
        }
      }, 150);

      speakSegment(fromSegmentIndex);
    },
    [speakSegment, stopAllPlayback, autoPlayNext, getNextQueuedEpisode]
  );

  const effectiveDuration =
    audioObjectUrl && audioDuration > 0 ? audioDuration : currentEpisode.totalDuration;

  const handlePlayPause = async () => {
    if (isPlaying) {
      stopAllPlayback();
      return;
    }

    if (audioObjectUrl && audioElRef.current) {
      setIsSpeechFallback(false);
      if (currentTime >= effectiveDuration - 0.3 && effectiveDuration > 0) {
        audioElRef.current.currentTime = 0;
        setCurrentTime(0);
        setCurrentSegmentIndex(0);
      }
      audioElRef.current.playbackRate = playbackSpeed;
      audioElRef.current.volume = isMuted ? 0 : volume;
      try {
        await audioElRef.current.play();
        setIsPlaying(true);
      } catch {
        startSpeechSimulation(currentTime, currentSegmentIndex);
      }
    } else {
      const restartFrom = currentTime >= effectiveDuration - 0.5 ? 0 : currentTime;
      const startIdx = segmentIndexForTime(currentEpisode.segments, restartFrom);
      startSpeechSimulation(restartFrom, startIdx);
    }
  };

  const handleReset = () => {
    stopAllPlayback();
    setCurrentTime(0);
    setCurrentSegmentIndex(0);
    if (audioElRef.current) {
      audioElRef.current.currentTime = 0;
    }
  };

  const handleSeekTime = (targetSecs: number) => {
    const clamped = Math.max(0, Math.min(effectiveDuration, targetSecs));
    setCurrentTime(clamped);
    const idx = segmentIndexForTime(
      currentEpisode.segments,
      clamped,
      audioObjectUrl ? audioDuration : undefined
    );
    setCurrentSegmentIndex(idx);

    if (audioObjectUrl && audioElRef.current) {
      audioElRef.current.currentTime = clamped;
    } else if (isPlaying) {
      startSpeechSimulation(clamped, idx);
    }
  };

  const handleJumpSegment = (index: number) => {
    if (index < 0 || index >= currentEpisode.segments.length) return;
    const starts = computeSegmentStarts(currentEpisode.segments);
    const estTotal = currentEpisode.segments.reduce((acc, s) => acc + s.durationSeconds, 0);
    const ratio = estTotal > 0 ? starts[index] / estTotal : 0;
    const target = audioObjectUrl && audioDuration > 0 ? ratio * audioDuration : starts[index];

    setCurrentSegmentIndex(index);
    setCurrentTime(target);

    if (audioObjectUrl && audioElRef.current) {
      audioElRef.current.currentTime = target;
      if (!isPlaying) {
        audioElRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
      }
    } else {
      startSpeechSimulation(target, index);
    }
  };

  // Keep refs updated for global keyboard shortcuts
  useEffect(() => {
    playPauseRef.current = handlePlayPause;
    seekTimeRef.current = handleSeekTime;
    jumpSegmentRef.current = handleJumpSegment;
  });

  // Global keyboard shortcuts (Space, ArrowLeft/Right, [, ], and M during live recording)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        playPauseRef.current();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekTimeRef.current(Math.max(0, (audioElRef.current?.currentTime ?? currentTime) - 5));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekTimeRef.current((audioElRef.current?.currentTime ?? currentTime) + 5);
      } else if (e.key === "[") {
        jumpSegmentRef.current(Math.max(0, currentSegmentRef.current - 1));
      } else if (e.key === "]") {
        jumpSegmentRef.current(
          Math.min(currentEpisodeRef.current.segments.length - 1, currentSegmentRef.current + 1)
        );
      } else if (
        (e.key === "m" || e.key === "M") &&
        liveStateRef.current === "recording"
      ) {
        e.preventDefault();
        toggleJumpInRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentTime]);

  // Sign In / Out
  const handleSignIn = async () => {
    try {
      setNotice(null);
      await signInWithGoogle();
    } catch (err: any) {
      if (err?.code === "auth/popup-closed-by-user") return;
      setNotice({ type: "error", text: err?.message || "Could not sign in with Google." });
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setNotice({ type: "info", text: "Signed out. Your saved shows stay safe in the cloud." });
  };

  // Select episode from Library
  const handleSelectEpisode = async (ep: Episode) => {
    stopAllPlayback();
    if (liveMixerRef.current?.isRunning()) {
      liveMixerRef.current.cancel();
      if (liveRafRef.current) cancelAnimationFrame(liveRafRef.current);
      setLiveState("idle");
      setIsMicHot(false);
      setLiveElapsed(0);
      setMicLevel(0);
    }
    setNotice(null);
    setCurrentEpisode(ep);
    setCurrentTime(0);
    setCurrentSegmentIndex(0);
    setAudioDuration(0);

    const cached = await getCachedEpisodeAudio(ep.id);
    const hasCached = Boolean(audioAssetToBlob(cached));
    setAudioAsset(hasCached ? cached : null);
    setMobileTab("player");

    if (pendingAutoStartRef.current) {
      pendingAutoStartRef.current = false;
      window.setTimeout(() => {
        if (hasCached && audioElRef.current) {
          audioElRef.current.currentTime = 0;
          audioElRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
        } else {
          startSpeechSimulation(0, 0);
        }
      }, 180);
    }
  };

  // Clone any episode (shared or owned) into a fresh editable draft
  const handleRemixEpisode = async (source: Episode) => {
    stopAllPlayback();
    setNotice(null);
    const remixId = createEpisodeId();
    const authorLabel =
      authUser?.displayName?.trim().slice(0, LIMITS.DISPLAY_NAME_MAX) ||
      userName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX) ||
      "Studio Creator";

    const cloned: Episode = {
      ...source,
      id: remixId,
      ownerId: authUser?.uid || "local",
      authorName: authorLabel,
      title: `${source.title.slice(0, 110)} (Remix)`,
      segments: source.segments.map((s) => ({ ...s })),
      citations: (source.citations || []).map((c) => ({ ...c })),
      visibility: "private",
      audioNeedsRebuild: true,
    };

    setCurrentEpisode(cloned);
    setAudioAsset(null);
    setCurrentTime(0);
    setCurrentSegmentIndex(0);
    setAudioDuration(0);

    if (authUser && authUser.emailVerified) {
      try {
        await createEpisodeInCloud(cloned);
        setNotice({ type: "info", text: "Remixed into your library. Edit lines and click Rebuild Audio when ready." });
      } catch {
        setNotice({ type: "info", text: "Remixed locally. Click Save to Cloud to sync it." });
      }
    } else {
      setNotice({ type: "info", text: "Remixed into an editable draft. Sign in to save it to the cloud." });
    }
  };

  // Generate a new grounded radio episode (accepts optional overrides from Quick Start)
  const runGenerateEpisode = async (overrides?: QuickSetupPayload) => {
    if (isGenerating) return;

    const effSubject = overrides ? overrides.subject : subjectText;
    const effSourceUrl = overrides ? overrides.sourceUrl : sourceUrl;
    const effSourceText = overrides ? overrides.sourceText : sourceText;
    const effLength = overrides ? overrides.lengthPreset : lengthPreset;
    const effTone = overrides ? overrides.tone : showTone;
    const effUserName = overrides ? overrides.userName : userName;
    const effCompanyName = overrides ? overrides.companyName : companyName;
    const effHostsCount = overrides ? overrides.hostsCount : hostsCount;
    const effHostA = overrides ? overrides.hostAName : hostAName;
    const effHostB = overrides ? overrides.hostBName : hostBName;
    const effParticipation = overrides ? overrides.participationMode : participationMode;
    const effCueCount = overrides ? overrides.listenerCueCount : listenerCueCount;

    const cleanSubject = effSubject.trim() || effSourceUrl.trim() || "Modern product design";
    if (!cleanSubject && !effSourceText.trim()) {
      setNotice({ type: "error", text: "Add a topic, article excerpt, or URL to generate a show." });
      return;
    }

    stopAllPlayback();
    setNotice(null);
    setIsGenerating(true);
    setGenerationStatus(
      effSourceUrl.trim()
        ? "Reading your source link and writing the script..."
        : "Writing the radio script..."
    );

    const cleanHostA = effHostA.trim().slice(0, 32) || "Alex";
    const cleanHostB = effHostB.trim().slice(0, 32) || "Sam";

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: cleanSubject.slice(0, LIMITS.SUBJECT_MAX),
          sourceUrl: effSourceUrl.trim().slice(0, LIMITS.SOURCE_URL_MAX),
          sourceText: effSourceText.trim().slice(0, LIMITS.SOURCE_TEXT_MAX),
          lengthPreset: effLength,
          tone: effTone,
          userName: (effUserName || "Listener").slice(0, LIMITS.DISPLAY_NAME_MAX),
          companyName: effCompanyName.slice(0, LIMITS.COMPANY_NAME_MAX),
          voiceSelection,
          secondaryVoice,
          hostsCount: effHostsCount,
          hostAName: cleanHostA,
          hostAPersona: hostAPersona.trim().slice(0, 240),
          hostBName: cleanHostB,
          hostBPersona: hostBPersona.trim().slice(0, 240),
          expressiveReactions,
          participationMode: effParticipation,
          listenerCueCount: effCueCount,
          listenerName: (effUserName || "You").slice(0, 32),
          skipAudio: true,
        }),
      });

      const data = await parseApiJson(response, "Episode generation failed.");

      const newId = createEpisodeId();
      const authorLabel =
        authUser?.displayName?.trim().slice(0, LIMITS.DISPLAY_NAME_MAX) ||
        effUserName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX) ||
        "Studio Creator";

      const newEpisode: Episode = {
        id: newId,
        ownerId: authUser?.uid || "local",
        authorName: authorLabel,
        title: data.title,
        subject: cleanSubject.slice(0, LIMITS.SUBJECT_MAX),
        sourceText: effSourceText.trim().slice(0, LIMITS.SOURCE_TEXT_MAX),
        sourceUrl: data.sourceUrl || "",
        lengthPreset: effLength,
        hostsCount: effHostsCount,
        primaryVoice: data.primaryVoice || voiceSelection,
        recipientName: (effUserName || "Listener").slice(0, LIMITS.DISPLAY_NAME_MAX),
        organizationName: effCompanyName.slice(0, LIMITS.COMPANY_NAME_MAX),
        totalDuration: sumDuration(data.segments),
        segments: data.segments,
        citations: data.citations || [],
        visibility: "private",
        audioNeedsRebuild: true,
        participationMode: effParticipation,
      };

      setCurrentEpisode(newEpisode);
      setAudioAsset(null);
      setCoverArtBlob(null);
      setCurrentTime(0);
      setCurrentSegmentIndex(0);
      setAudioDuration(0);
      setMobileTab("player");

      // Fire non-blocking cover art generation for the new episode
      generateCoverForEpisode(newEpisode, effTone);

      let savedInCloud = false;
      if (authUser && authUser.emailVerified) {
        try {
          await createEpisodeInCloud(newEpisode);
          savedInCloud = true;
        } catch (cloudErr) {
          console.error("Cloud save failed:", cloudErr);
          setNotice({
            type: "info",
            text: "Episode generated locally. Click Save to Cloud to retry syncing.",
          });
        }
      }

      if (ttsEngine === "local-vits") {
        setGenerationStatus("Synthesizing offline VITS voices in your browser...");
      } else {
        setGenerationStatus("Script ready! Synthesizing studio WAV voices...");
      }

      try {
        const { asset, label } = await synthesizeAudioForEpisode(newEpisode, (cur, total, speaker) => {
          setGenerationStatus(`Synthesizing turn ${cur}/${total} (${speaker}) offline...`);
        });
        await cacheEpisodeAudio(newId, asset);
        refreshCachedIds();

        const readyEpisode: Episode = { ...newEpisode, audioNeedsRebuild: false };
        setAudioEngineLabel(label);
        setAudioAsset(asset);
        setCurrentEpisode((prev) => (prev.id === newId ? readyEpisode : prev));

        if (savedInCloud && authUser) {
          try {
            await updateEpisodeScriptInCloud(readyEpisode, false);
          } catch (cloudUpdateErr) {
            console.warn("Could not update audio status in cloud:", cloudUpdateErr);
          }
        }
        setNotice({
          type: "info",
          text: "Show complete! Export to Cloud or Google Drive below to save a permanent link in your Shows gallery.",
        });
      } catch (ttsErr: any) {
        console.error("Audio synthesis error after script generation:", ttsErr);
        const detail = ttsErr?.message ? ` (${ttsErr.message})` : "";
        setNotice({
          type: "info",
          text: `Script is ready, but audio synthesis could not finish${detail}. Try switching to Offline Voice Packs or click Rebuild Audio.`,
        });
      }
    } catch (err: any) {
      setNotice({
        type: "error",
        text: err?.message || "Could not generate the episode. Please try again.",
      });
    } finally {
      setIsGenerating(false);
      setGenerationStatus("");
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    await runGenerateEpisode();
  };

  const handleSkipStart = () => {
    localStorage.setItem("ai_radio_onboarded", "true");
    setActiveView("studio");
  };

  const handleQuickSetupPopulate = (payload: QuickSetupPayload) => {
    setUserName(payload.userName);
    setCompanyName(payload.companyName);
    setHostsCount(payload.hostsCount);
    setHostAName(payload.hostAName);
    setHostBName(payload.hostBName);
    setSubjectText(payload.subject);
    setSourceUrl(payload.sourceUrl);
    setSourceText(payload.sourceText);
    setLengthPreset(payload.lengthPreset);
    setShowTone(payload.tone);
    setParticipationMode(payload.participationMode);
    setListenerCueCount(payload.listenerCueCount);
    if (payload.sourceUrl || payload.sourceText) {
      setShowGrounding(true);
    }
    localStorage.setItem("ai_radio_onboarded", "true");
    setActiveView("studio");

    if (payload.generateNow) {
      setMobileTab("player");
      void runGenerateEpisode(payload);
    } else {
      setMobileTab("create");
      setNotice({
        type: "info",
        text: "Studio populated with your details. Add anything else or hit Generate Show.",
      });
    }
  };

  const handleSaveProfileToCloud = async () => {
    if (!authUser) return;
    await saveUserProfile(authUser.uid, {
      displayName: userName || authUser.displayName || "Listener",
      companyName,
      preferredVoice: voiceSelection,
      preferredHostsCount: hostsCount,
      preferredTheme: theme,
    });
    setNotice({ type: "info", text: "Profile defaults synced to your account." });
  };

  // Helper: route episode audio synthesis to Cloud Gemini TTS or Offline VITS voice packs
  const synthesizeAudioForEpisode = async (
    ep: Episode,
    onLocalProgress?: (current: number, total: number, speaker: string) => void
  ): Promise<{ asset: AudioAsset; label: string }> => {
    const [epHostA, epHostB] = getEpisodeHostNames(
      ep,
      hostAName.trim() || "Alex",
      hostBName.trim() || "Sam"
    );

    if (ttsEngine === "local-vits") {
      const wavBlob = await synthesizeEpisodeWithLocalVits(ep.segments, {
        hostsCount: ep.hostsCount,
        hostAName: epHostA,
        hostBName: epHostB,
        hostAVoiceId: localVoiceA,
        hostBVoiceId: localVoiceB,
        onProgress: onLocalProgress,
      });
      await listStoredVoicePacks()
        .then((ids) => setInstalledVoiceCount(ids.size))
        .catch(() => {});
      return {
        asset: { blob: wavBlob, mimeType: "audio/wav" },
        label: "Offline VITS WAV",
      };
    }

    const voiceB = resolveEpisodeSecondaryVoice(ep);
    const asset = await fetchSynthesizedAudioAsset({
      segments: ep.segments,
      hostsCount: ep.hostsCount,
      primaryVoice: ep.primaryVoice,
      secondaryVoice: voiceB,
      hostAName: epHostA,
      hostBName: epHostB,
      expressiveReactions,
    });
    return { asset, label: "Studio WAV" };
  };

  // Generate and cache episode cover art locally + sync to Firebase Storage when signed in
  const generateCoverForEpisode = async (target: Episode, toneOverride?: ShowTone) => {
    if (isGeneratingCover) return;
    setIsGeneratingCover(true);
    try {
      const blob = await fetchGeneratedCoverBlob({
        title: target.title,
        subject: target.subject || target.title,
        tone: toneOverride || showTone,
        hostsCount: target.hostsCount,
      });
      await cacheEpisodeCover(target.id, blob);
      if (currentEpisodeRef.current.id === target.id) {
        setCoverArtBlob(blob);
      }

      // Sync cover art to cloud storage so it displays across all devices
      if (authUser && authUser.emailVerified) {
        try {
          const cloudUrl = await uploadEpisodeCoverToCloudStorage({
            uid: authUser.uid,
            episodeId: target.id,
            coverBlob: blob,
          });
          setCurrentEpisode((prev) =>
            prev.id === target.id ? { ...prev, coverArtUrl: cloudUrl } : prev
          );
          const alreadyInCloud = myEpisodes.some((e) => e.id === target.id);
          if (alreadyInCloud && target.ownerId === authUser.uid) {
            await updateEpisodeExportLinksInCloud(target.id, { coverArtUrl: cloudUrl });
          }
        } catch (uploadErr) {
          console.warn("Could not sync cover art to cloud storage:", uploadErr);
        }
      }
    } catch (err: any) {
      console.warn("Cover art generation failed:", err);
      if (currentEpisodeRef.current.id === target.id && !toneOverride) {
        setNotice({
          type: "error",
          text: err?.message || "Could not generate cover art right now.",
        });
      }
    } finally {
      setIsGeneratingCover(false);
    }
  };

  // Upload PDF, TXT, MD, CSV, or JSON notes as episode source material
  const handleSourceFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    const isPdf = file.type === "application/pdf" || lowerName.endsWith(".pdf");
    const isText =
      file.type.startsWith("text/") ||
      /\.(txt|md|markdown|csv|json)$/i.test(lowerName);

    if (!isPdf && !isText) {
      setNotice({
        type: "error",
        text: "Please upload a PDF, TXT, MD, CSV, or JSON file.",
      });
      return;
    }

    if (file.size > 7 * 1024 * 1024) {
      setNotice({ type: "error", text: "File must be under 7 MB." });
      return;
    }

    setShowGrounding(true);
    setNotice(null);

    if (isText) {
      try {
        const text = await file.text();
        const trimmed = text.trim().slice(0, LIMITS.SOURCE_TEXT_MAX);
        if (!trimmed) {
          setNotice({ type: "error", text: "That file appears to be empty." });
          return;
        }
        setSourceText(trimmed);
        setUploadedFileName(file.name);
        setNotice({
          type: "info",
          text: `Loaded notes from ${file.name} (${trimmed.length} chars).`,
        });
      } catch {
        setNotice({ type: "error", text: `Could not read ${file.name}.` });
      }
      return;
    }

    // PDF extraction via server Gemini multimodal document input
    setIsUploadingSource(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || "");
          const commaIdx = result.indexOf(",");
          resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
        };
        reader.onerror = () => reject(reader.error || new Error("Read failed"));
        reader.readAsDataURL(file);
      });

      const response = await fetch("/api/extract-source", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: "application/pdf",
          dataBase64: base64,
        }),
      });
      const data = await parseApiJson<{ text: string; fileName: string }>(
        response,
        "Could not extract notes from PDF."
      );
      setSourceText(data.text.slice(0, LIMITS.SOURCE_TEXT_MAX));
      setUploadedFileName(file.name);
      setNotice({
        type: "info",
        text: `Extracted producer notes from ${file.name}.`,
      });
    } catch (err: any) {
      setNotice({
        type: "error",
        text: err?.message || `Could not extract text from ${file.name}.`,
      });
    } finally {
      setIsUploadingSource(false);
    }
  };

  // Manual save to cloud
  const handleSaveToCloud = async () => {
    if (!authUser || isSavingCloud) return;
    setIsSavingCloud(true);
    setNotice(null);
    try {
      const episodeToSave: Episode = {
        ...currentEpisode,
        id:
          currentEpisode.ownerId === authUser.uid
            ? currentEpisode.id
            : createEpisodeId(),
        ownerId: authUser.uid,
        authorName: authUser.displayName || userName || "Studio Creator",
      };
      await createEpisodeInCloud(episodeToSave);
      setCurrentEpisode(episodeToSave);
      if (audioAsset) {
        await cacheEpisodeAudio(episodeToSave.id, audioAsset);
      }
      setNotice({ type: "info", text: "Saved to your cloud library." });
    } catch (err: any) {
      setNotice({ type: "error", text: err?.message || "Could not save episode to cloud." });
    } finally {
      setIsSavingCloud(false);
    }
  };

  const isSavedInCloud = myEpisodes.some((e) => e.id === currentEpisode.id);
  const isOwner =
    currentEpisode.id === "starter-welcome" ||
    currentEpisode.ownerId === "local" ||
    Boolean(authUser && currentEpisode.ownerId === authUser.uid);

  const persistScriptChange = async (nextEpisode: Episode, audioNeedsRebuild = true) => {
    setCurrentEpisode(nextEpisode);
    if (authUser && isSavedInCloud && nextEpisode.ownerId === authUser.uid) {
      try {
        await updateEpisodeScriptInCloud(nextEpisode, audioNeedsRebuild);
      } catch (err) {
        console.error("Failed to sync script change:", err);
      }
    }
  };

  const handleRenameTitle = async (newTitle: string) => {
    const nextEpisode: Episode = { ...currentEpisode, title: newTitle };
    await persistScriptChange(nextEpisode, currentEpisode.audioNeedsRebuild);
  };

  const handleCopyEpisodeLink = (ep: Episode) => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?episode=${encodeURIComponent(ep.id)}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
  };

  const handleCopyShareLink = () => {
    handleCopyEpisodeLink(currentEpisode);
  };

  const resolveEpisodeSecondaryVoice = (ep: Episode) => {
    const samSeg = ep.segments.find((s) => s.speaker === "Sam");
    return samSeg?.voiceName || secondaryVoice || pickSecondaryVoice(ep.primaryVoice);
  };

  const handleSaveSegmentEdit = async (
    index: number,
    updated: Pick<ScriptSegment, "text" | "mood" | "speaker" | "cuePrompt" | "ideaBullets">
  ) => {
    stopAllPlayback();
    const voiceB = resolveEpisodeSecondaryVoice(currentEpisode);
    const nextSegments = currentEpisode.segments.map((seg, i) => {
      if (i !== index) return seg;
      const isListener = seg.role === "listener";
      return {
        ...seg,
        speaker: updated.speaker,
        voiceName: isListener
          ? seg.voiceName || "listener"
          : updated.speaker === "Sam"
          ? voiceB
          : currentEpisode.primaryVoice,
        text: updated.text,
        mood: updated.mood,
        durationSeconds: estimateSegmentSeconds(updated.text),
        ...(isListener
          ? {
              cuePrompt: updated.cuePrompt ?? seg.cuePrompt,
              ideaBullets: updated.ideaBullets ?? seg.ideaBullets,
            }
          : {}),
      };
    });
    await persistScriptChange({
      ...currentEpisode,
      segments: nextSegments,
      totalDuration: sumDuration(nextSegments),
      audioNeedsRebuild: true,
    });
  };

  const handleMoveSegment = async (index: number, direction: -1 | 1) => {
    const swapIdx = index + direction;
    if (swapIdx < 0 || swapIdx >= currentEpisode.segments.length) return;
    stopAllPlayback();
    const nextSegments = [...currentEpisode.segments];
    [nextSegments[index], nextSegments[swapIdx]] = [nextSegments[swapIdx], nextSegments[index]];
    setCurrentSegmentIndex(swapIdx);
    await persistScriptChange({
      ...currentEpisode,
      segments: nextSegments,
      totalDuration: sumDuration(nextSegments),
      audioNeedsRebuild: true,
    });
  };

  const handleDeleteSegment = async (index: number) => {
    if (currentEpisode.segments.length <= 1) return;
    stopAllPlayback();
    const nextSegments = currentEpisode.segments.filter((_, i) => i !== index);
    setCurrentSegmentIndex((prev) => Math.max(0, Math.min(prev, nextSegments.length - 1)));
    await persistScriptChange({
      ...currentEpisode,
      segments: nextSegments,
      totalDuration: sumDuration(nextSegments),
      audioNeedsRebuild: true,
    });
  };

  const handleAddSegment = async () => {
    if (currentEpisode.segments.length >= LIMITS.MAX_SEGMENTS) return;
    stopAllPlayback();
    const [epHostA, epHostB] = getEpisodeHostNames(
      currentEpisode,
      hostAName.trim() || "Alex",
      hostBName.trim() || "Sam"
    );
    const lastSpeaker = currentEpisode.segments[currentEpisode.segments.length - 1]?.speaker || "";
    const isLastHostA = lastSpeaker.trim().toLowerCase() === epHostA.toLowerCase();
    const nextSpeaker = currentEpisode.hostsCount === 2 && isLastHostA ? epHostB : epHostA;
    const voiceB = resolveEpisodeSecondaryVoice(currentEpisode);
    const newSeg: ScriptSegment = {
      speaker: nextSpeaker,
      voiceName: nextSpeaker === epHostB ? voiceB : currentEpisode.primaryVoice,
      mood: "thoughtful",
      text: "Add your next talking point here, or click Rewrite to let the hosts riff on it.",
      durationSeconds: 6,
    };
    const nextSegments = [...currentEpisode.segments, newSeg];
    await persistScriptChange({
      ...currentEpisode,
      segments: nextSegments,
      totalDuration: sumDuration(nextSegments),
      audioNeedsRebuild: true,
    });
  };

  const handleAddListenerSegment = async () => {
    if (currentEpisode.segments.length >= LIMITS.MAX_SEGMENTS) return;
    stopAllPlayback();
    const cleanListener = userName.trim().slice(0, 32) || "You";
    const newSeg: ScriptSegment = {
      role: "listener",
      speaker: cleanListener,
      voiceName: "listener",
      mood: "upbeat",
      cuePrompt: "Jump in with your own take or react to the point just made.",
      text: "Here's how I see it—what really stands out to me is how practical this feels once you test it in real life.",
      ideaBullets: [
        "Share a quick personal example",
        "Highlight the biggest upside or trade-off",
      ],
      durationSeconds: 9,
    };
    const nextSegments = [...currentEpisode.segments, newSeg];
    await persistScriptChange({
      ...currentEpisode,
      participationMode: true,
      segments: nextSegments,
      totalDuration: sumDuration(nextSegments),
      audioNeedsRebuild: true,
    });
    setNotice({
      type: "info",
      text: "Added your live speaking cue. Click Edit to customize the prompt, script, or ad-lib ideas.",
    });
  };

  // --- Live One-Take Participation Handlers ---
  const stopLiveMeterLoop = () => {
    if (liveRafRef.current) {
      cancelAnimationFrame(liveRafRef.current);
      liveRafRef.current = null;
    }
  };

  const handleStartLiveTake = async () => {
    if (liveState !== "idle") return;
    const audioEl = audioElRef.current;
    if (!audioEl || !audioObjectUrl) {
      setLiveError("Generate episode audio first before starting a live 1-take recording.");
      return;
    }

    setLiveError(null);
    setLiveState("arming");
    autoPausedListenerIdxRef.current = null;
    lastAutoPausedIdxRef.current = null;

    try {
      const mixer = new LiveBroadcastMixer();
      await mixer.start(audioEl);
      liveMixerRef.current = mixer;
      setLiveState("recording");
      setIsMicHot(false);
      setLiveElapsed(0);

      // Start playback from current position (or restart if at end)
      if (currentTime >= effectiveDuration - 0.3 && effectiveDuration > 0) {
        audioEl.currentTime = 0;
        setCurrentTime(0);
        setCurrentSegmentIndex(0);
      }
      audioEl.playbackRate = playbackSpeed;
      audioEl.volume = isMuted ? 0 : volume;
      setIsSpeechFallback(false);
      await audioEl.play().catch(() => {});
      setIsPlaying(true);

      const tick = () => {
        const activeMixer = liveMixerRef.current;
        if (!activeMixer || !activeMixer.isRunning()) return;
        setLiveElapsed(activeMixer.getElapsedSeconds());
        setMicLevel(activeMixer.getMicLevel());
        liveRafRef.current = requestAnimationFrame(tick);
      };
      liveRafRef.current = requestAnimationFrame(tick);
    } catch (err: any) {
      liveMixerRef.current?.cancel();
      liveMixerRef.current = null;
      setLiveState("idle");
      setIsMicHot(false);
      const name = err?.name || "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setLiveError("Microphone access was blocked. Allow microphone permission in your browser to go live.");
      } else if (name === "NotFoundError") {
        setLiveError("No microphone was found on this device.");
      } else {
        setLiveError(err?.message || "Could not start live microphone recording.");
      }
    }
  };

  const handleToggleJumpIn = () => {
    const mixer = liveMixerRef.current;
    if (!mixer || !mixer.isRunning()) return;

    const nextHot = !isMicHotRef.current;
    mixer.playCueChime(nextHot ? "enter" : "exit");
    mixer.setMicHot(nextHot, duckOnJumpInRef.current);
    setIsMicHot(nextHot);

    // If handing back after an auto-paused listener cue, jump to the next host turn and resume
    if (!nextHot && autoPausedListenerIdxRef.current !== null) {
      const pausedIdx = autoPausedListenerIdxRef.current;
      autoPausedListenerIdxRef.current = null;
      const audioEl = audioElRef.current;
      if (audioEl && audioObjectUrl) {
        const segs = currentEpisodeRef.current.segments;
        const nextHostIdx = segs.findIndex((s, i) => i > pausedIdx && s.role !== "listener");
        if (nextHostIdx >= 0) {
          const isHostOnlyWav =
            audioEngineLabel !== "Live 1-Take WAV" && segs.some((s) => s.role === "listener");
          const timeline = isHostOnlyWav
            ? computeHostOnlyTimeline(segs)
            : {
                starts: computeSegmentStarts(segs),
                total: segs.reduce((acc, s) => acc + s.durationSeconds, 0),
              };
          const ratio = timeline.total > 0 ? timeline.starts[nextHostIdx] / timeline.total : 0;
          const target =
            audioDuration > 0 ? ratio * audioDuration : timeline.starts[nextHostIdx];
          audioEl.currentTime = Math.min(Math.max(0, target), audioDuration || target);
          setCurrentSegmentIndex(nextHostIdx);
          setCurrentTime(audioEl.currentTime);
        }
        audioEl.play().then(() => setIsPlaying(true)).catch(() => {});
      }
    }
  };

  toggleJumpInRef.current = handleToggleJumpIn;

  const handleFinishLiveTake = async () => {
    const mixer = liveMixerRef.current;
    if (!mixer) return;

    stopLiveMeterLoop();
    stopAllPlayback();
    setLiveState("encoding");
    setIsMicHot(false);
    autoPausedListenerIdxRef.current = null;

    try {
      const result = await mixer.finish();
      liveMixerRef.current = null;

      const masterAsset: AudioAsset = {
        blob: result.masterWavBlob,
        mimeType: "audio/wav",
      };
      await cacheEpisodeAudio(currentEpisode.id, masterAsset);
      refreshCachedIds();
      setAudioAsset(masterAsset);
      setAudioEngineLabel("Live 1-Take WAV");
      setCurrentTime(0);
      setCurrentSegmentIndex(0);

      if (result.micClipBlob && result.micClipBlob.size > 0) {
        await cacheMicClip(currentEpisode.id, result.micClipBlob);
        setHasMicClip(true);
      }

      const readyEpisode: Episode = {
        ...currentEpisode,
        totalDuration: Math.max(1, Math.round(result.durationSeconds)),
        audioNeedsRebuild: false,
      };
      setCurrentEpisode(readyEpisode);
      setNotice({
        type: "info",
        text: "Live 1-take WAV saved! Press Play to review, download, or export to Cloud / Google Drive.",
      });
    } catch (err: any) {
      setLiveError(err?.message || "Could not finalize the live recording.");
    } finally {
      setLiveState("idle");
      setLiveElapsed(0);
      setMicLevel(0);
    }
  };

  const handleCancelLiveTake = () => {
    stopLiveMeterLoop();
    stopAllPlayback();
    liveMixerRef.current?.cancel();
    liveMixerRef.current = null;
    autoPausedListenerIdxRef.current = null;
    setLiveState("idle");
    setIsMicHot(false);
    setLiveElapsed(0);
    setMicLevel(0);
    setNotice({ type: "info", text: "Live take discarded. Your original studio WAV is unchanged." });
  };

  const handleTranscribeMicClip = async () => {
    if (isTranscribingMic) return;
    setLiveError(null);
    setIsTranscribingMic(true);
    try {
      const clip = await getCachedMicClip(currentEpisode.id);
      if (!clip || clip.size === 0) {
        throw new Error("No mic clip found for this episode. Jump in with your mic during a live take first.");
      }

      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const raw = String(reader.result || "");
          const comma = raw.indexOf(",");
          resolve(comma >= 0 ? raw.slice(comma + 1) : raw);
        };
        reader.onerror = () => reject(reader.error || new Error("Could not read mic clip."));
        reader.readAsDataURL(clip);
      });

      const response = await fetch("/api/transcribe-turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dataBase64,
          mimeType: clip.type || "audio/wav",
        }),
      });
      const data = await parseApiJson<{ transcript: string }>(
        response,
        "Could not transcribe your mic clip."
      );
      setMicTranscript(data.transcript);
    } catch (err: any) {
      setLiveError(err?.message || "Could not transcribe your mic clip.");
    } finally {
      setIsTranscribingMic(false);
    }
  };

  const handleAppendHostReaction = async () => {
    const cleanComment = micTranscript.trim();
    if (!cleanComment || isGeneratingReaction || currentEpisode.segments.length >= LIMITS.MAX_SEGMENTS) {
      return;
    }
    setLiveError(null);
    setIsGeneratingReaction(true);
    try {
      const [epHostA, epHostB] = getEpisodeHostNames(
        currentEpisode,
        hostAName.trim() || "Alex",
        hostBName.trim() || "Sam"
      );
      const voiceB = resolveEpisodeSecondaryVoice(currentEpisode);
      const response = await fetch("/api/host-reaction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: currentEpisode.title,
          listenerName: userName.trim().slice(0, 32) || "You",
          listenerText: cleanComment.slice(0, 1200),
          hostsCount: currentEpisode.hostsCount,
          primaryVoice: currentEpisode.primaryVoice,
          secondaryVoice: voiceB,
          hostAName: epHostA,
          hostBName: epHostB,
          expressiveReactions,
          segments: currentEpisode.segments.slice(-8),
        }),
      });
      const data = await parseApiJson<{ segments: ScriptSegment[] }>(
        response,
        "Could not generate AI host reaction."
      );

      const nextSegments = [...currentEpisode.segments, ...data.segments].slice(
        0,
        LIMITS.MAX_SEGMENTS
      );
      await persistScriptChange({
        ...currentEpisode,
        segments: nextSegments,
        totalDuration: sumDuration(nextSegments),
        audioNeedsRebuild: true,
      });
      setCurrentSegmentIndex(Math.max(0, nextSegments.length - data.segments.length));
      setMicTranscript("");
      setNotice({
        type: "info",
        text: "AI host reaction added to the transcript! Click Rebuild Audio to voice it.",
      });
    } catch (err: any) {
      setLiveError(err?.message || "Could not generate AI host reaction.");
    } finally {
      setIsGeneratingReaction(false);
    }
  };

  const handleAskFollowUp = async (question: string) => {
    stopAllPlayback();
    setIsAskingFollowUp(true);
    setNotice(null);
    try {
      const [epHostA, epHostB] = getEpisodeHostNames(
        currentEpisode,
        hostAName.trim() || "Alex",
        hostBName.trim() || "Sam"
      );
      const voiceB = resolveEpisodeSecondaryVoice(currentEpisode);
      const response = await fetch("/api/followup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: currentEpisode.title,
          question,
          hostsCount: currentEpisode.hostsCount,
          primaryVoice: currentEpisode.primaryVoice,
          secondaryVoice: voiceB,
          hostAName: epHostA,
          hostBName: epHostB,
          segments: currentEpisode.segments,
        }),
      });
      const data = await parseApiJson(response, "Could not add follow-up.");

      const nextSegments = [...currentEpisode.segments, ...data.segments].slice(0, LIMITS.MAX_SEGMENTS);
      await persistScriptChange({
        ...currentEpisode,
        segments: nextSegments,
        totalDuration: sumDuration(nextSegments),
        audioNeedsRebuild: true,
      });
      setCurrentSegmentIndex(currentEpisode.segments.length);
      setNotice({
        type: "info",
        text: "Hosts answered your follow-up. Click Rebuild Audio to include it in the WAV.",
      });
    } catch (err: any) {
      setNotice({ type: "error", text: err?.message || "Could not generate follow-up." });
    } finally {
      setIsAskingFollowUp(false);
    }
  };

  // Regenerate single segment with AI
  const handleRegenerateSegment = async (index: number, instruction: string) => {
    stopAllPlayback();
    setRegeneratingIndex(index);
    setNotice(null);

    try {
      const response = await fetch("/api/regenerate-segment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: currentEpisode.title,
          segments: currentEpisode.segments,
          targetIndex: index,
          instruction,
        }),
      });
      const data = await parseApiJson(response, "Could not rewrite segment.");

      const nextSegments = currentEpisode.segments.map((seg, i) =>
        i === index
          ? {
              ...seg,
              text: data.text,
              mood: data.mood || seg.mood,
              durationSeconds: data.durationSeconds || estimateSegmentSeconds(data.text),
            }
          : seg
      );
      await persistScriptChange({
        ...currentEpisode,
        segments: nextSegments,
        totalDuration: sumDuration(nextSegments),
        audioNeedsRebuild: true,
      });
      setNotice({
        type: "info",
        text: "Segment updated. Click Rebuild Audio when you're ready to refresh the WAV.",
      });
    } catch (err: any) {
      setNotice({ type: "error", text: err?.message || "Failed to rewrite segment." });
    } finally {
      setRegeneratingIndex(null);
    }
  };

  // Rebuild WAV audio (uses selected Cloud Gemini TTS or Offline VITS voice packs)
  const handleRebuildAudio = async () => {
    if (isRebuildingAudio || currentEpisode.segments.length === 0) return;
    stopAllPlayback();
    setIsRebuildingAudio(true);
    setNotice(null);

    try {
      const { asset, label } = await synthesizeAudioForEpisode(currentEpisode, (cur, total, speaker) => {
        setNotice({
          type: "info",
          text: `Synthesizing offline voice pack audio: turn ${cur}/${total} (${speaker})...`,
        });
      });
      setAudioEngineLabel(label);
      setAudioAsset(asset);
      await cacheEpisodeAudio(currentEpisode.id, asset);
      refreshCachedIds();
      setNotice(null);

      const updatedEpisode: Episode = { ...currentEpisode, audioNeedsRebuild: false };
      setCurrentEpisode(updatedEpisode);
      setCurrentTime(0);
      setCurrentSegmentIndex(0);

      if (authUser && isSavedInCloud && updatedEpisode.ownerId === authUser.uid) {
        await updateEpisodeScriptInCloud(updatedEpisode, false);
      }
      setNotice({
        type: "info",
        text: "Final audio ready! Export to Cloud or Google Drive below to add a permanent link in Shows.",
      });
    } catch (err: any) {
      setNotice({ type: "error", text: err?.message || "Could not synthesize studio audio." });
    } finally {
      setIsRebuildingAudio(false);
    }
  };

  // Ensure episode document exists in Firestore before attaching export links
  const ensureEpisodeDocInCloud = async (
    ep: Episode,
    user: FirebaseUser
  ): Promise<boolean> => {
    if (!user.emailVerified) return false;
    const alreadySaved = myEpisodes.some((item) => item.id === ep.id);
    if (alreadySaved) return true;
    try {
      const toCreate: Episode = {
        ...ep,
        ownerId: user.uid,
        authorName: user.displayName || userName || "Studio Creator",
        audioNeedsRebuild: false,
      };
      await createEpisodeInCloud(toCreate);
      setCurrentEpisode((prev) => (prev.id === ep.id ? toCreate : prev));
      return true;
    } catch (err) {
      console.warn("Could not create episode record before saving export link:", err);
      return false;
    }
  };

  const prepareExportWavBlob = async (rawBlob: Blob): Promise<Blob> => {
    if (!includeAmbientInExport || ambientBed === "off" || ambientVolume <= 0.005) {
      return rawBlob;
    }
    try {
      return await mixAmbientBedIntoWav(rawBlob, ambientBed, ambientVolume);
    } catch (err) {
      console.warn("Ambient bed mixdown skipped, exporting clean voice WAV:", err);
      return rawBlob;
    }
  };

  const handleExportToCloud = async () => {
    const rawBlob = audioAssetToBlob(audioAsset);
    if (!rawBlob) {
      setNotice({ type: "error", text: "Generate studio audio first before exporting to Cloud." });
      return;
    }
    if (!authUser) {
      setNotice({ type: "info", text: "Sign in with Google to export your show to Cloud Storage." });
      void handleSignIn();
      return;
    }

    setIsExportingCloud(true);
    setCloudExportProgress(0);
    setNotice(null);

    try {
      const blob = await prepareExportWavBlob(rawBlob);
      const url = await uploadEpisodeAudioToCloudStorage({
        uid: authUser.uid,
        episodeId: currentEpisode.id,
        audioBlob: blob,
        onProgress: setCloudExportProgress,
      });

      const updated: Episode = { ...currentEpisode, renderedAudioUrl: url, audioNeedsRebuild: false };
      setCurrentEpisode((prev) => (prev.id === currentEpisode.id ? updated : prev));

      const hasCloudDoc = await ensureEpisodeDocInCloud(updated, authUser);
      if (hasCloudDoc && (updated.ownerId === authUser.uid || !myEpisodes.some((e) => e.id === updated.id))) {
        await updateEpisodeExportLinksInCloud(updated.id, {
          renderedAudioUrl: url,
          ...(updated.coverArtUrl ? { coverArtUrl: updated.coverArtUrl } : {}),
        });
      }

      setNotice({
        type: "info",
        text:
          includeAmbientInExport && ambientBed !== "off"
            ? "Exported mastered WAV (with ambient bed mixed in) to Cloud! Direct link saved to Shows."
            : "Exported final rendered WAV to Cloud! The direct link is now available in your Shows gallery.",
      });
    } catch (err: any) {
      const code = err?.code || "";
      const message =
        code === "storage/unauthorized" || code === "storage/unknown"
          ? "Cloud Storage blocked the upload. Use Export to Google Drive instead, or check Firebase Storage rules."
          : err?.message || "Could not export to Cloud Storage. Try Export to Google Drive instead.";
      setNotice({ type: "error", text: message });
    } finally {
      setIsExportingCloud(false);
      setCloudExportProgress(0);
    }
  };

  const handleExportToDrive = async () => {
    const rawBlob = audioAssetToBlob(audioAsset);
    if (!rawBlob) {
      setNotice({
        type: "error",
        text: "Generate studio audio first before exporting to Google Drive.",
      });
      return;
    }

    setIsExportingDrive(true);
    setNotice(null);

    try {
      const blob = await prepareExportWavBlob(rawBlob);
      const { accessToken, user } = await requestDriveAccessToken(false);
      const result = await uploadEpisodeToGoogleDrive({
        accessToken,
        episode: currentEpisode,
        audioBlob: blob,
      });

      const updated: Episode = {
        ...currentEpisode,
        driveFileId: result.driveFileId,
        driveFileUrl: result.driveFileUrl,
        audioNeedsRebuild: false,
      };
      setCurrentEpisode((prev) => (prev.id === currentEpisode.id ? updated : prev));

      const hasCloudDoc = await ensureEpisodeDocInCloud(updated, user);
      if (hasCloudDoc && (updated.ownerId === user.uid || !myEpisodes.some((e) => e.id === updated.id))) {
        await updateEpisodeExportLinksInCloud(updated.id, {
          driveFileId: result.driveFileId,
          driveFileUrl: result.driveFileUrl,
          ...(updated.coverArtUrl ? { coverArtUrl: updated.coverArtUrl } : {}),
        });
      }

      setNotice({
        type: "info",
        text: `Saved "${result.fileName}"${
          includeAmbientInExport && ambientBed !== "off" ? " (with ambient bed)" : ""
        } to Google Drive (AI Talk Radio Shows). Link added to your Shows gallery!`,
      });
    } catch (err: any) {
      if (err instanceof DriveAuthError) {
        clearDriveAccessToken();
        setNotice({
          type: "error",
          text: "Google Drive session expired. Click Export to Google Drive again to reconnect.",
        });
      } else {
        setNotice({
          type: "error",
          text: err?.message || "Could not export to Google Drive. Please check pop-ups and try again.",
        });
      }
    } finally {
      setIsExportingDrive(false);
    }
  };

  const handleToggleVisibility = async (target: Episode) => {
    if (!authUser || target.ownerId !== authUser.uid) return;
    const nextVis = target.visibility === "shared" ? "private" : "shared";
    try {
      await updateEpisodeVisibilityInCloud(target.id, nextVis);
      if (currentEpisode.id === target.id) {
        setCurrentEpisode({ ...currentEpisode, visibility: nextVis });
      }
      refreshSharedEpisodes();
    } catch (err: any) {
      setNotice({ type: "error", text: err?.message || "Could not update sharing setting." });
    }
  };

  const handleDeleteEpisode = async (target: Episode) => {
    if (!authUser || target.ownerId !== authUser.uid) return;
    try {
      await deleteEpisodeInCloud(target.id);
      await removeCachedEpisodeAudio(target.id);
      refreshCachedIds();
      if (currentEpisode.id === target.id) {
        stopAllPlayback();
        setCurrentEpisode(STARTER_EPISODE);
        setAudioAsset(null);
      }
      refreshSharedEpisodes();
    } catch (err: any) {
      setNotice({ type: "error", text: err?.message || "Could not delete episode." });
    }
  };

  const handleDownloadAudio = async () => {
    const rawBlob = audioAssetToBlob(audioAsset);
    if (!rawBlob) return;
    const blob = await prepareExportWavBlob(rawBlob);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${sanitizeFileName(currentEpisode.title)}.wav`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportTranscript = (format: TranscriptFormat) => {
    if (!currentEpisode.segments.length) return;
    let out = "";
    let mime = "text/plain;charset=utf-8";
    let ext = "txt";

    const [epHostA, epHostB] = getEpisodeHostNames(currentEpisode);
    const hostsLabel = currentEpisode.hostsCount === 1 ? epHostA : `${epHostA} & ${epHostB}`;

    if (format === "srt") {
      ext = "srt";
      const estTotal = currentEpisode.segments.reduce((acc, s) => acc + s.durationSeconds, 0);
      const scale = audioObjectUrl && audioDuration > 0 && estTotal > 0 ? audioDuration / estTotal : 1;
      let running = 0;
      out = currentEpisode.segments
        .map((seg, i) => {
          const start = running * scale;
          running += seg.durationSeconds;
          const end = running * scale;
          return `${i + 1}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${seg.speaker}: ${seg.text}\n`;
        })
        .join("\n");
    } else if (format === "md") {
      ext = "md";
      mime = "text/markdown;charset=utf-8";
      out += `# ${currentEpisode.title}\n\n`;
      out += `- **Author:** ${currentEpisode.authorName}\n`;
      out += `- **Duration:** ~${formatTime(currentEpisode.totalDuration)}\n`;
      out += `- **Hosts:** ${hostsLabel}\n`;
      if (currentEpisode.sourceUrl) out += `- **Source:** ${currentEpisode.sourceUrl}\n`;
      out += `\n## Transcript\n\n`;
      let running = 0;
      currentEpisode.segments.forEach((seg) => {
        const start = formatTime(running);
        running += seg.durationSeconds;
        out += `**[${start}] ${seg.speaker}** *(${seg.mood})*\n> ${seg.text}\n\n`;
      });
      if (currentEpisode.citations?.length) {
        out += `## Sources\n\n`;
        currentEpisode.citations.forEach((c) => {
          out += `- [${c.title || c.url}](${c.url})\n`;
        });
      }
    } else {
      out += `AI TALK RADIO — TRANSCRIPT\n`;
      out += `==================================================\n`;
      out += `Title   : ${currentEpisode.title}\n`;
      out += `Author  : ${currentEpisode.authorName}\n`;
      out += `Duration: ~${formatTime(currentEpisode.totalDuration)}\n`;
      out += `Hosts   : ${hostsLabel}\n`;
      if (currentEpisode.sourceUrl) out += `Source  : ${currentEpisode.sourceUrl}\n`;
      out += `Exported: ${new Date().toLocaleString()}\n`;
      out += `==================================================\n\n`;
      let running = 0;
      currentEpisode.segments.forEach((seg, idx) => {
        const start = formatTime(running);
        running += seg.durationSeconds;
        const end = formatTime(running);
        out += `[${start} - ${end}] ${seg.speaker.toUpperCase()} (${seg.mood})\n`;
        out += `${seg.text}\n\n`;
        if (idx === currentEpisode.segments.length - 1 && currentEpisode.citations?.length) {
          out += `SOURCES:\n`;
          currentEpisode.citations.forEach((c) => {
            out += `- ${c.title || c.url}: ${c.url}\n`;
          });
        }
      });
    }

    const blob = new Blob([out], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${sanitizeFileName(currentEpisode.title)}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setExportedFlash(true);
    setTimeout(() => setExportedFlash(false), 1800);
  };

  const showsCount = new Set([
    ...myEpisodes.map((ep) => ep.id),
    ...sharedEpisodes.map((ep) => ep.id),
  ]).size;

  const navItems: Array<{
    key: ActiveView;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { key: "start", label: "Start", icon: Rocket },
    { key: "studio", label: "Studio", icon: Mic2 },
    { key: "shows", label: "Shows", icon: LayoutGrid, badge: showsCount || undefined },
    { key: "config", label: "Config", icon: Settings },
  ];

  return (
    <main
      className={`theme-${theme} min-h-screen lg:h-screen flex flex-col bg-brand-dark text-zinc-200 font-sans transition-colors duration-300`}
    >
      <audio
        ref={audioElRef}
        src={audioObjectUrl || undefined}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setAudioDuration(el.duration);
          }
        }}
        onTimeUpdate={(e) => {
          if (isSpeechFallback) return;
          const el = e.currentTarget;
          setCurrentTime(el.currentTime);
          const segs = currentEpisodeRef.current.segments;
          const isHostOnlyWav =
            audioEngineLabel !== "Live 1-Take WAV" && segs.some((s) => s.role === "listener");
          const idx = segmentIndexForTime(segs, el.currentTime, el.duration, isHostOnlyWav);

          if (
            liveStateRef.current === "recording" &&
            autoPauseRef.current &&
            !isMicHotRef.current &&
            isHostOnlyWav &&
            el.duration > 0
          ) {
            const { starts, total } = computeHostOnlyTimeline(segs);
            const scaled = (el.currentTime / el.duration) * total;
            const cueIdx = segs.findIndex(
              (s, i) =>
                s.role === "listener" &&
                lastAutoPausedIdxRef.current !== i &&
                scaled >= starts[i] - 0.15 &&
                scaled <= starts[i] + 1.2
            );
            if (cueIdx >= 0) {
              lastAutoPausedIdxRef.current = cueIdx;
              autoPausedListenerIdxRef.current = cueIdx;
              setCurrentSegmentIndex(cueIdx);
              el.pause();
              setIsPlaying(false);
              liveMixerRef.current?.playCueChime("enter");
              liveMixerRef.current?.setMicHot(true, duckOnJumpInRef.current);
              setIsMicHot(true);
              return;
            }
          }

          if (idx !== currentSegmentRef.current) {
            setCurrentSegmentIndex(idx);
            const seg = segs[idx];
            if (
              seg?.role === "listener" &&
              liveStateRef.current === "recording" &&
              autoPauseRef.current &&
              !isMicHotRef.current &&
              lastAutoPausedIdxRef.current !== idx
            ) {
              lastAutoPausedIdxRef.current = idx;
              autoPausedListenerIdxRef.current = idx;
              el.pause();
              setIsPlaying(false);
              liveMixerRef.current?.playCueChime("enter");
              liveMixerRef.current?.setMicHot(true, duckOnJumpInRef.current);
              setIsMicHot(true);
            }
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentSegmentIndex(Math.max(0, currentEpisodeRef.current.segments.length - 1));
          if (autoPlayNext) {
            const next = getNextQueuedEpisode(currentEpisodeRef.current.id);
            if (next) {
              pendingAutoStartRef.current = true;
              handleSelectEpisode(next);
            }
          }
        }}
      />

      {/* Clean Studio Header */}
      <header className="border-b border-white/10 bg-brand-panel/90 px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveView("start")}
            className="w-9 h-9 rounded-lg border border-brand-cyan/40 bg-brand-cyan/10 flex items-center justify-center hover:bg-brand-cyan/20 transition-colors"
            title="Open Start Quick Setup"
          >
            <Radio className="w-4 h-4 text-brand-cyan" />
          </button>
          <div className="hidden sm:block">
            <h1 className="font-display font-bold tracking-wider text-brand-cyan text-base uppercase leading-tight">
              AI Talk Radio
            </h1>
            <p className="text-[11px] text-zinc-400">Grounded audio studio</p>
          </div>
        </div>

        {/* Top-Level Navigation Tabs */}
        <nav
          aria-label="Primary sections"
          className="order-3 lg:order-2 w-full lg:w-auto flex items-center justify-center gap-1 bg-black/40 border border-white/10 rounded-lg p-0.5"
        >
          {navItems.map(({ key, label, icon: Icon, badge }) => {
            const isActive = activeView === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setActiveView(key);
                  if (key === "shows" && sharedEpisodes.length === 0) {
                    refreshSharedEpisodes();
                  }
                }}
                className={`flex-1 lg:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  isActive
                    ? "bg-brand-cyan/20 text-brand-cyan"
                    : "text-zinc-400 hover:text-zinc-100 hover:bg-white/5"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
                {typeof badge === "number" && badge > 0 && (
                  <span className="text-[10px] font-mono opacity-80">{badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="order-2 lg:order-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsVoicePacksOpen(true)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
              ttsEngine === "local-vits"
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20"
                : "bg-white/5 hover:bg-white/10 border-white/10 text-zinc-200"
            }`}
            title="Switch between Cloud Gemini TTS and downloadable offline VITS voice packs"
          >
            {ttsEngine === "local-vits" ? (
              <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-brand-cyan" />
            )}
            <span className="hidden md:inline">
              {ttsEngine === "local-vits" ? "Offline Voices" : "Voice Packs"}
            </span>
            {installedVoiceCount > 0 && (
              <span className="text-[10px] font-mono opacity-80">{installedVoiceCount}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              refreshCachedIds();
              setIsLibraryOpen(true);
            }}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-zinc-200 transition-colors"
            title="Open quick Library drawer"
          >
            <Library className="w-3.5 h-3.5 text-brand-cyan" />
            <span className="hidden xl:inline">Library</span>
            {authUser && myEpisodes.length > 0 && (
              <span className="text-[10px] font-mono text-zinc-400">{myEpisodes.length}</span>
            )}
          </button>

          {authUser ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-zinc-300 transition-colors"
              title={`Signed in as ${authUser.displayName || authUser.email}`}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden md:inline max-w-[110px] truncate">
                {authUser.displayName || "Account"}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSignIn}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-cyan text-black text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </button>
          )}
        </div>
      </header>

      {/* Notice / Error Banner */}
      {notice && (
        <div className="px-4 md:px-6 pt-3 shrink-0">
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-center justify-between gap-3 ${
              notice.type === "error"
                ? "bg-rose-500/10 border-rose-500/30 text-rose-200"
                : "bg-brand-cyan/10 border-brand-cyan/30 text-zinc-100"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate sm:whitespace-normal">{notice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="p-0.5 hover:opacity-75 shrink-0"
              aria-label="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Active Page Views */}
      {activeView === "start" && (
        <StartPage
          initialUserName={userName}
          initialCompanyName={companyName}
          initialHostsCount={hostsCount}
          initialHostAName={hostAName}
          initialHostBName={hostBName}
          initialSubject={subjectText}
          initialSourceUrl={sourceUrl}
          initialSourceText={sourceText}
          initialLengthPreset={lengthPreset}
          initialTone={showTone}
          initialParticipationMode={participationMode}
          initialListenerCueCount={listenerCueCount}
          uploadedFileName={uploadedFileName}
          isUploadingSource={isUploadingSource}
          onUploadSourceFile={handleSourceFileChange}
          onClearUploadedFile={() => {
            setUploadedFileName("");
            setSourceText("");
          }}
          onPopulate={handleQuickSetupPopulate}
          onSkip={handleSkipStart}
          onOpenShows={() => {
            setActiveView("shows");
            if (sharedEpisodes.length === 0) refreshSharedEpisodes();
          }}
          showsCount={showsCount}
          templates={allTemplates}
          onApplyTemplate={handleApplyTemplate}
        />
      )}

      {activeView === "shows" && (
        <ShowsPage
          isSignedIn={Boolean(authUser)}
          currentUid={authUser?.uid ?? null}
          activeEpisodeId={currentEpisode.id}
          myEpisodes={myEpisodes}
          sharedEpisodes={sharedEpisodes}
          cachedIds={cachedIds}
          isLoadingShared={isLoadingShared}
          onSignIn={handleSignIn}
          onPlayEpisode={(ep) => {
            setActiveView("studio");
            void handleSelectEpisode(ep);
          }}
          onCopyLink={handleCopyEpisodeLink}
          onRemixEpisode={(ep) => {
            setActiveView("studio");
            void handleRemixEpisode(ep);
          }}
          onToggleVisibility={handleToggleVisibility}
          onDeleteEpisode={handleDeleteEpisode}
          onRefreshShared={refreshSharedEpisodes}
          onNewShow={() => setActiveView("start")}
        />
      )}

      {activeView === "config" && (
        <ConfigPage
          isSignedIn={Boolean(authUser)}
          userName={userName}
          companyName={companyName}
          hostsCount={hostsCount}
          hostAName={hostAName}
          hostAPersona={hostAPersona}
          hostBName={hostBName}
          hostBPersona={hostBPersona}
          voiceSelection={voiceSelection}
          secondaryVoice={secondaryVoice}
          ttsEngine={ttsEngine}
          localVoiceA={localVoiceA}
          localVoiceB={localVoiceB}
          expressiveReactions={expressiveReactions}
          lengthPreset={lengthPreset}
          showTone={showTone}
          theme={theme}
          ambientBed={ambientBed}
          ambientVolume={ambientVolume}
          autoPlayNext={autoPlayNext}
          cachedEpisodesCount={cachedIds.size}
          onUserNameChange={setUserName}
          onCompanyNameChange={setCompanyName}
          onHostsCountChange={setHostsCount}
          onHostANameChange={setHostAName}
          onHostAPersonaChange={setHostAPersona}
          onHostBNameChange={setHostBName}
          onHostBPersonaChange={setHostBPersona}
          onVoiceSelectionChange={setVoiceSelection}
          onSecondaryVoiceChange={setSecondaryVoice}
          onTtsEngineChange={setTtsEngine}
          onLocalVoiceAChange={setLocalVoiceA}
          onLocalVoiceBChange={setLocalVoiceB}
          onExpressiveReactionsChange={setExpressiveReactions}
          onLengthPresetChange={setLengthPreset}
          onShowToneChange={setShowTone}
          onThemeChange={setTheme}
          onAmbientBedChange={setAmbientBed}
          onAmbientVolumeChange={setAmbientVolume}
          onAutoPlayNextChange={setAutoPlayNext}
          onSaveProfileToCloud={handleSaveProfileToCloud}
          onOpenStartPage={() => setActiveView("start")}
          onStoredCountChange={setInstalledVoiceCount}
          templates={allTemplates}
          onSaveTemplate={handleSaveTemplate}
          onApplyTemplate={(tpl) => {
            handleApplyTemplate(tpl);
            setActiveView("studio");
          }}
          onDeleteTemplate={handleDeleteTemplate}
        />
      )}

      {/* Studio View (dense desktop console + tabbed mobile views) */}
      {activeView === "studio" && (
      <>
      {/* Mobile Tab Navigation (hidden on desktop to preserve dense studio console) */}
      <nav
        aria-label="Studio views"
        className="lg:hidden grid grid-cols-3 border-b border-white/10 bg-brand-panel/80 px-3 py-2 gap-1.5 shrink-0"
      >
        {(
          [
            ["create", "Create"],
            ["player", "Player"],
            ["transcript", "Transcript"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMobileTab(key)}
            className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
              mobileTab === key
                ? "bg-brand-cyan/20 text-brand-cyan border border-brand-cyan/40"
                : "text-zinc-400 border border-transparent hover:text-zinc-200"
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* Main Responsive Studio Grid */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 p-3 sm:p-4 md:p-5 pb-20 lg:pb-5">
        {/* Left Column: Episode Composer */}
        <form
          onSubmit={handleGenerate}
          className={`${
            mobileTab === "create" ? "flex" : "hidden lg:flex"
          } lg:col-span-4 rounded-xl bg-brand-panel border border-brand-teal/25 p-4 md:p-5 flex-col gap-4 lg:overflow-y-auto`}
          id="write-form"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-brand-cyan" />
              <h2 className="font-header font-semibold text-xs uppercase tracking-wider text-zinc-200">
                New Episode
              </h2>
            </div>
            <select
              aria-label="Load show template"
              defaultValue=""
              onChange={(e) => {
                const picked = allTemplates.find((t) => t.id === e.target.value);
                if (picked) handleApplyTemplate(picked);
                e.target.value = "";
              }}
              className="bg-black/40 border border-white/10 rounded-md px-2 py-1 text-[11px] text-zinc-300 focus:outline-none focus:border-brand-cyan max-w-[140px]"
            >
              <option value="" disabled>
                Templates...
              </option>
              {allTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="subject-textarea" className="text-xs font-medium text-zinc-300">
              Topic or prompt
            </label>
            <textarea
              id="subject-textarea"
              value={subjectText}
              onChange={(e) => setSubjectText(e.target.value)}
              maxLength={LIMITS.SUBJECT_MAX}
              disabled={isGenerating}
              rows={3}
              placeholder="What should the hosts explore today?"
              className="w-full rounded-lg bg-black/50 border border-white/10 p-3 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-brand-cyan resize-none leading-relaxed"
            />
            <div className="flex flex-wrap gap-1.5">
              {TOPIC_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSubjectText(preset)}
                  disabled={isGenerating}
                  className="text-[11px] px-2 py-1 rounded-md border border-white/10 bg-black/30 text-zinc-400 hover:text-brand-cyan hover:border-brand-cyan/40 transition-colors"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Length & Show Style */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Episode length</span>
            <div className="grid grid-cols-3 gap-1.5 bg-black/40 border border-white/10 rounded-lg p-1">
              {LENGTH_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setLengthPreset(opt.value)}
                  className={`py-2 px-1 rounded-md text-center transition-colors ${
                    lengthPreset === opt.value
                      ? "bg-brand-cyan/20 border border-brand-cyan/40 text-brand-cyan"
                      : "text-zinc-400 hover:text-zinc-200 border border-transparent"
                  }`}
                >
                  <div className="text-xs font-semibold leading-tight">{opt.label}</div>
                  <div className="text-[10px] font-mono opacity-80">{opt.meta}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Show tone</span>
            <div className="grid grid-cols-4 gap-1 bg-black/40 border border-white/10 rounded-lg p-1">
              {TONE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setShowTone(opt.value)}
                  className={`py-1.5 px-1 rounded text-[11px] font-medium transition-colors ${
                    showTone === opt.value
                      ? "bg-brand-cyan/20 text-brand-cyan"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Collapsible Source Grounding */}
          <div className="rounded-lg border border-white/10 bg-black/30 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowGrounding((v) => !v)}
              className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-medium text-zinc-300 hover:text-white transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <LinkIcon className="w-3.5 h-3.5 text-brand-cyan" />
                <span>Source grounding (URL or article text)</span>
              </span>
              {showGrounding ? (
                <ChevronUp className="w-4 h-4 text-zinc-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-zinc-500" />
              )}
            </button>

            {showGrounding && (
              <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-white/10">
                <div className="space-y-1">
                  <label htmlFor="source-url-input" className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                    <LinkIcon className="w-3 h-3" />
                    <span>Article or webpage URL</span>
                  </label>
                  <input
                    id="source-url-input"
                    type="url"
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    maxLength={LIMITS.SOURCE_URL_MAX}
                    disabled={isGenerating}
                    placeholder="https://example.com/article"
                    className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="source-text-input" className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                      <FileText className="w-3 h-3" />
                      <span>Upload PDF / notes or paste text</span>
                    </label>
                    <label
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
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
                          <span>Upload file</span>
                        </>
                      )}
                      <input
                        type="file"
                        accept=".pdf,.txt,.md,.markdown,.csv,.json,application/pdf,text/plain,text/markdown"
                        onChange={handleSourceFileChange}
                        disabled={isUploadingSource || isGenerating}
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
                          setUploadedFileName("");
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
                    id="source-text-input"
                    value={sourceText}
                    onChange={(e) => setSourceText(e.target.value)}
                    maxLength={LIMITS.SOURCE_TEXT_MAX}
                    disabled={isGenerating || isUploadingSource}
                    rows={4}
                    placeholder="Paste an article, transcript, or research notes — or upload a PDF, TXT, or Markdown file..."
                    className="w-full rounded-lg bg-black/50 border border-white/10 p-2.5 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan resize-y leading-relaxed"
                  />
                  <div className="text-right text-[10px] font-mono text-zinc-500">
                    {sourceText.length}/{LIMITS.SOURCE_TEXT_MAX}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Expressive Reactions Toggle */}
          <label className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-white/10 bg-black/30 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs font-medium text-zinc-200">Expressive reactions</div>
              <div className="text-[11px] text-zinc-500">
                Weave natural laughs, pauses &amp; backchannels into dialogue
              </div>
            </div>
            <input
              type="checkbox"
              checked={expressiveReactions}
              onChange={(e) => setExpressiveReactions(e.target.checked)}
              disabled={isGenerating}
              className="w-4 h-4 accent-brand-cyan shrink-0"
            />
          </label>

          {/* Join the Show Live (User Participation Mode) */}
          <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.04] px-3 py-2 space-y-2">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="min-w-0">
                <div className="text-xs font-medium text-amber-100">
                  Join the show live
                </div>
                <div className="text-[11px] text-zinc-400">
                  Reserve speaking cues with a script + ad-lib ideas
                </div>
              </div>
              <input
                type="checkbox"
                checked={participationMode}
                onChange={(e) => setParticipationMode(e.target.checked)}
                disabled={isGenerating}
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
                    disabled={isGenerating}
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

          {/* Collapsible Custom Host Names & Persona Briefs */}
          <div className="rounded-lg border border-white/10 bg-black/30 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowHostPersonas((v) => !v)}
              className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-medium text-zinc-300 hover:text-white transition-colors"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <SlidersHorizontal className="w-3.5 h-3.5 text-brand-cyan shrink-0" />
                <span className="truncate">
                  Hosts: {hostAName || "Alex"}
                  {hostsCount === 2 ? ` & ${hostBName || "Sam"}` : ""}
                </span>
              </span>
              {showHostPersonas ? (
                <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
              )}
            </button>

            {showHostPersonas && (
              <div className="px-3 pb-3 pt-2 space-y-3 border-t border-white/10">
                <div className="space-y-1.5">
                  <label className="text-[11px] text-zinc-400 block">Host A name &amp; persona</label>
                  <input
                    type="text"
                    value={hostAName}
                    onChange={(e) => setHostAName(e.target.value)}
                    maxLength={32}
                    placeholder="Alex"
                    className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                  />
                  <input
                    type="text"
                    value={hostAPersona}
                    onChange={(e) => setHostAPersona(e.target.value)}
                    maxLength={240}
                    placeholder="e.g. Sharp investigative journalist, calm pacing"
                    className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                  />
                </div>

                {hostsCount === 2 && (
                  <div className="space-y-1.5 pt-2 border-t border-white/5">
                    <label className="text-[11px] text-zinc-400 block">Host B name &amp; persona</label>
                    <input
                      type="text"
                      value={hostBName}
                      onChange={(e) => setHostBName(e.target.value)}
                      maxLength={32}
                      placeholder="Sam"
                      className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                    />
                    <input
                      type="text"
                      value={hostBPersona}
                      onChange={(e) => setHostBPersona(e.target.value)}
                      maxLength={240}
                      placeholder="e.g. Curious skeptic who asks vivid analogies"
                      className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Format & Independent Voices */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <span className="text-[11px] text-zinc-400 block">Format</span>
              <div className="grid grid-cols-2 gap-1 bg-black/40 border border-white/10 rounded-lg p-0.5">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setHostsCount(1)}
                  className={`py-1.5 rounded text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors ${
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
                  disabled={isGenerating}
                  onClick={() => setHostsCount(2)}
                  className={`py-1.5 rounded text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors ${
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

            <div className="space-y-1">
              <label htmlFor="param-voice-selection" className="text-[11px] text-zinc-400">
                {hostAName || "Alex"} voice
              </label>
              {ttsEngine === "local-vits" ? (
                <select
                  id="param-voice-selection"
                  value={localVoiceA}
                  onChange={(e) => setLocalVoiceA(e.target.value as VoiceId)}
                  disabled={isGenerating}
                  className="w-full rounded-lg bg-black/50 border border-emerald-500/30 px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-brand-cyan"
                >
                  {CURATED_VOICE_PACKS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.gender === "female" ? "F" : "M"}) — Offline
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  id="param-voice-selection"
                  value={voiceSelection}
                  onChange={(e) => setVoiceSelection(e.target.value)}
                  disabled={isGenerating}
                  className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-brand-cyan"
                >
                  {VOICE_OPTIONS.map((v) => (
                    <option key={v.value} value={v.value}>
                      {v.label} — {v.tone}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {hostsCount === 2 && (
              <div className="space-y-1 col-span-2">
                <label htmlFor="param-voice-secondary" className="text-[11px] text-zinc-400">
                  {hostBName || "Sam"} voice
                </label>
                {ttsEngine === "local-vits" ? (
                  <select
                    id="param-voice-secondary"
                    value={localVoiceB}
                    onChange={(e) => setLocalVoiceB(e.target.value as VoiceId)}
                    disabled={isGenerating}
                    className="w-full rounded-lg bg-black/50 border border-emerald-500/30 px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-brand-cyan"
                  >
                    {CURATED_VOICE_PACKS.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.gender === "female" ? "F" : "M"}) — Offline
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    id="param-voice-secondary"
                    value={secondaryVoice}
                    onChange={(e) => setSecondaryVoice(e.target.value)}
                    disabled={isGenerating}
                    className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-brand-cyan"
                  >
                    {VOICE_OPTIONS.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label} — {v.tone}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="profile-user-name" className="text-[11px] text-zinc-400">
                Your name
              </label>
              <input
                id="profile-user-name"
                type="text"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                maxLength={LIMITS.DISPLAY_NAME_MAX}
                placeholder="Listener"
                className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="profile-company-name" className="text-[11px] text-zinc-400">
                Team (optional)
              </label>
              <input
                id="profile-company-name"
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                maxLength={LIMITS.COMPANY_NAME_MAX}
                placeholder="Studio"
                className="w-full rounded-lg bg-black/50 border border-white/10 px-2.5 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-brand-cyan"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isGenerating}
            id="synthesize-button"
            className="mt-auto w-full rounded-lg py-3 px-4 font-header font-semibold text-sm bg-brand-cyan text-black hover:opacity-90 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generating Episode...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Generate Episode</span>
              </>
            )}
          </button>

          {isGenerating && generationStatus && (
            <p className="text-[11px] text-zinc-400 text-center leading-relaxed -mt-2">
              {generationStatus}
            </p>
          )}
        </form>

        {/* Right Column: Studio Player + Editable Transcript */}
        <div
          className={`${
            mobileTab === "create" ? "hidden lg:flex" : "flex"
          } lg:col-span-8 flex-col gap-4 min-h-0`}
        >
          <div className={mobileTab === "transcript" ? "hidden lg:block" : "block"}>
            <StudioPlayer
              episode={currentEpisode}
              audioObjectUrl={audioObjectUrl}
              hasAudio={Boolean(audioAsset?.blob?.size || audioAsset?.base64)}
              audioNeedsRebuild={currentEpisode.audioNeedsRebuild}
              isRebuildingAudio={isRebuildingAudio}
              isPlaying={isPlaying}
              isSpeechFallback={isSpeechFallback}
              currentTime={currentTime}
              duration={effectiveDuration}
              currentSegmentIndex={currentSegmentIndex}
              playbackSpeed={playbackSpeed}
              volume={volume}
              isMuted={isMuted}
              audioElementRef={audioElRef}
              isSignedIn={Boolean(authUser)}
              isSavedInCloud={isSavedInCloud}
              isOwner={isOwner}
              isSavingCloud={isSavingCloud}
              ambientBed={ambientBed}
              ambientVolume={ambientVolume}
              autoPlayNext={autoPlayNext}
              hasNextInQueue={Boolean(nextQueuedEpisode)}
              onPlayPause={handlePlayPause}
              onReset={handleReset}
              onSeekTime={handleSeekTime}
              onJumpSegment={handleJumpSegment}
              onSpeedChange={setPlaybackSpeed}
              onVolumeChange={setVolume}
              onToggleMute={() => setIsMuted((m) => !m)}
              onAmbientBedChange={setAmbientBed}
              onAmbientVolumeChange={setAmbientVolume}
              onToggleAutoPlayNext={() => setAutoPlayNext((v) => !v)}
              onRebuildAudio={handleRebuildAudio}
              onDownloadAudio={handleDownloadAudio}
              onSaveToCloud={handleSaveToCloud}
              onToggleVisibility={() => handleToggleVisibility(currentEpisode)}
              onRenameTitle={handleRenameTitle}
              onCopyShareLink={handleCopyShareLink}
              onRemixEpisode={() => handleRemixEpisode(currentEpisode)}
              onSignIn={handleSignIn}
              coverArtUrl={coverArtUrl || currentEpisode.coverArtUrl || null}
              isGeneratingCover={isGeneratingCover}
              onGenerateCover={() => generateCoverForEpisode(currentEpisode)}
              audioSourceLabel={audioEngineLabel}
              isExportingCloud={isExportingCloud}
              cloudExportProgress={cloudExportProgress}
              isExportingDrive={isExportingDrive}
              onExportToCloud={handleExportToCloud}
              onExportToDrive={handleExportToDrive}
              includeAmbientInExport={includeAmbientInExport}
              onToggleIncludeAmbientInExport={setIncludeAmbientInExport}
              liveSessionSlot={
                <LiveSessionBar
                  liveState={liveState}
                  isMicHot={isMicHot}
                  elapsedSeconds={liveElapsed}
                  micLevel={micLevel}
                  autoPauseOnListenerTurn={autoPauseOnListenerTurn}
                  duckOnJumpIn={duckOnJumpIn}
                  hasMicClip={hasMicClip}
                  hasAudio={Boolean(audioAsset?.blob?.size || audioAsset?.base64)}
                  isParticipationEpisode={Boolean(
                    currentEpisode.participationMode ||
                      currentEpisode.segments.some((s) => s.role === "listener")
                  )}
                  liveError={liveError}
                  micTranscript={micTranscript}
                  isTranscribingMic={isTranscribingMic}
                  isGeneratingReaction={isGeneratingReaction}
                  atMaxSegments={currentEpisode.segments.length >= LIMITS.MAX_SEGMENTS}
                  onStartLiveTake={handleStartLiveTake}
                  onToggleJumpIn={handleToggleJumpIn}
                  onFinishLiveTake={handleFinishLiveTake}
                  onCancelLiveTake={handleCancelLiveTake}
                  onToggleAutoPause={setAutoPauseOnListenerTurn}
                  onToggleDuckOnJumpIn={setDuckOnJumpIn}
                  onMicTranscriptChange={setMicTranscript}
                  onTranscribeMicClip={handleTranscribeMicClip}
                  onAppendHostReaction={handleAppendHostReaction}
                  onOpenTeleprompter={() => setTeleprompterMode("fullscreen")}
                  onDismissError={() => setLiveError(null)}
                />
              }
            />
          </div>

          <div
            className={`${
              mobileTab === "player" ? "hidden lg:flex" : "flex"
            } flex-1 min-h-0 flex-col`}
          >
            <TranscriptPane
              episode={currentEpisode}
              currentSegmentIndex={currentSegmentIndex}
              isPlaying={isPlaying}
              canEdit={isOwner}
              regeneratingIndex={regeneratingIndex}
              isAskingFollowUp={isAskingFollowUp}
              onSeekSegment={(idx) => {
                handleJumpSegment(idx);
                setMobileTab("player");
              }}
              onSaveSegmentEdit={handleSaveSegmentEdit}
              onRegenerateSegment={handleRegenerateSegment}
              onMoveSegment={handleMoveSegment}
              onDeleteSegment={handleDeleteSegment}
              onAddSegment={handleAddSegment}
              onAddListenerSegment={handleAddListenerSegment}
              onOpenTeleprompter={() => setTeleprompterMode("fullscreen")}
              onAskFollowUp={handleAskFollowUp}
              onExportTranscript={handleExportTranscript}
              exportedFlash={exportedFlash}
            />
          </div>
        </div>
      </div>

      {/* Persistent Mobile Mini-Player Bar (when browsing Create or Transcript) */}
      {mobileTab !== "player" && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-brand-teal/30 bg-[#0d111a]/95 backdrop-blur-md">
          <div className="h-0.5 bg-zinc-800 w-full">
            <div
              className="h-full bg-brand-cyan transition-[width] duration-150"
              style={{
                width: `${
                  effectiveDuration > 0
                    ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100))
                    : 0
                }%`,
              }}
            />
          </div>
          <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setMobileTab("player")}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
            >
              {coverArtUrl || currentEpisode.coverArtUrl ? (
                <img
                  src={coverArtUrl || currentEpisode.coverArtUrl}
                  alt=""
                  className="w-9 h-9 rounded-lg object-cover border border-white/10 shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-lg bg-brand-cyan/10 border border-brand-cyan/30 flex items-center justify-center shrink-0">
                  <Radio className="w-4 h-4 text-brand-cyan" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-100 truncate">
                  {currentEpisode.title}
                </div>
                <div className="text-[10px] font-mono text-zinc-400">
                  {formatTime(currentTime)} / {formatTime(effectiveDuration)} • Turn{" "}
                  {currentSegmentIndex + 1}/{currentEpisode.segments.length}
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={handlePlayPause}
              className="w-9 h-9 rounded-full bg-brand-cyan text-black flex items-center justify-center shrink-0 active:scale-95 transition-transform"
              aria-label={isPlaying ? "Pause playback" : "Start playback"}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
          </div>
        </div>
      )}
      </>
      )}

      <footer
        className={`shrink-0 border-t border-white/5 bg-brand-dark/90 px-4 py-1 text-center text-[10px] tracking-wide text-zinc-500 font-mono select-none ${
          activeView === "studio" && mobileTab !== "player" ? "pb-16 lg:pb-1" : ""
        }`}
      >
        © 2026 JB³. All rights reserved. JB³ | BUILD 5853daf
      </footer>

      <LibraryPanel
        isOpen={isLibraryOpen}
        isSignedIn={Boolean(authUser)}
        currentUid={authUser?.uid ?? null}
        activeEpisodeId={currentEpisode.id}
        myEpisodes={myEpisodes}
        sharedEpisodes={sharedEpisodes}
        cachedIds={cachedIds}
        isLoadingShared={isLoadingShared}
        onClose={() => setIsLibraryOpen(false)}
        onSignIn={handleSignIn}
        onSelectEpisode={handleSelectEpisode}
        onRemixEpisode={handleRemixEpisode}
        onToggleVisibility={handleToggleVisibility}
        onDeleteEpisode={handleDeleteEpisode}
        onRefreshShared={refreshSharedEpisodes}
      />

      <VoicePacksModal
        isOpen={isVoicePacksOpen}
        ttsEngine={ttsEngine}
        hostsCount={hostsCount}
        hostAName={hostAName || "Alex"}
        hostBName={hostBName || "Sam"}
        localVoiceA={localVoiceA}
        localVoiceB={localVoiceB}
        onClose={() => setIsVoicePacksOpen(false)}
        onEngineChange={setTtsEngine}
        onLocalVoiceAChange={setLocalVoiceA}
        onLocalVoiceBChange={setLocalVoiceB}
        onStoredCountChange={setInstalledVoiceCount}
      />

      <TeleprompterModal
        mode={teleprompterMode}
        episode={currentEpisode}
        currentSegmentIndex={currentSegmentIndex}
        isPlaying={isPlaying}
        hasAudio={Boolean(audioAsset?.blob?.size || audioAsset?.base64)}
        liveState={liveState}
        isMicHot={isMicHot}
        liveElapsed={liveElapsed}
        micLevel={micLevel}
        onSetMode={setTeleprompterMode}
        onPlayPause={handlePlayPause}
        onJumpSegment={handleJumpSegment}
        onStartLiveTake={handleStartLiveTake}
        onToggleJumpIn={handleToggleJumpIn}
        onFinishLiveTake={handleFinishLiveTake}
      />
    </main>
  );
}
