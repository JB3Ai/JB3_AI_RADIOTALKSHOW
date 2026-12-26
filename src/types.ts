export type LengthPreset = "brief" | "standard" | "deep";
export type ShowTone = "deep-dive" | "debate" | "briefing" | "banter";
export type TranscriptFormat = "txt" | "md" | "srt";
export type VisibilityMode = "private" | "shared";
export type ConsoleTheme = "dark-obsidian" | "neon-cyber";
export type TtsEngine = "cloud" | "local-vits";
export type SpeakerRole = "host" | "listener";
export type ListenerCueDensity = "light" | "balanced" | "heavy";
export type AmbientBedPreset = "off" | "warm-pad" | "night-rain" | "soft-pulse";

export interface ScriptSegment {
  speaker: string;
  text: string;
  voiceName: string;
  mood: string;
  durationSeconds: number;
  role?: SpeakerRole;
  cuePrompt?: string;
  ideaBullets?: string[];
}

export interface Citation {
  url: string;
  title: string;
}

export interface Episode {
  id: string;
  ownerId: string;
  authorName: string;
  title: string;
  subject: string;
  sourceText: string;
  sourceUrl: string;
  lengthPreset: LengthPreset;
  hostsCount: number;
  primaryVoice: string;
  recipientName: string;
  organizationName: string;
  totalDuration: number;
  segments: ScriptSegment[];
  citations: Citation[];
  visibility: VisibilityMode;
  audioNeedsRebuild: boolean;
  renderedAudioUrl?: string;
  driveFileId?: string;
  driveFileUrl?: string;
  coverArtUrl?: string;
  participationMode?: boolean;
  createdAt?: any;
  updatedAt?: any;
}

export interface ShowTemplate {
  id: string;
  name: string;
  subject: string;
  sourceUrl: string;
  hostsCount: number;
  hostAName: string;
  hostAPersona: string;
  hostBName: string;
  hostBPersona: string;
  primaryVoice: string;
  secondaryVoice: string;
  lengthPreset: LengthPreset;
  tone: ShowTone;
  ambientBed: AmbientBedPreset;
  expressiveReactions: boolean;
  participationMode: boolean;
  listenerCueCount: ListenerCueDensity;
  builtIn?: boolean;
  updatedAt?: any;
}

export interface UserProfile {
  displayName: string;
  companyName: string;
  preferredVoice: string;
  preferredHostsCount: number;
  preferredTheme: ConsoleTheme;
  updatedAt?: any;
}

export interface AudioAsset {
  blob?: Blob;
  base64?: string;
  mimeType: string;
}

// Validation limits aligned with firebase-blueprint.json and firestore.rules
export const LIMITS = {
  DISPLAY_NAME_MAX: 80,
  COMPANY_NAME_MAX: 80,
  TITLE_MAX: 120,
  SUBJECT_MAX: 500,
  SOURCE_TEXT_MAX: 4000,
  SOURCE_URL_MAX: 500,
  EXPORT_URL_MAX: 1000,
  SEGMENT_TEXT_MAX: 2000,
  CUE_PROMPT_MAX: 240,
  IDEA_BULLET_MAX: 120,
  MAX_IDEA_BULLETS: 4,
  TEMPLATE_NAME_MAX: 60,
  MAX_TEMPLATES: 20,
  MAX_SEGMENTS: 24,
  MAX_CITATIONS: 10,
} as const;

export const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const OPTIONAL_ID_PATTERN = /^(|[a-zA-Z0-9_\-]+)$/;
export const OPTIONAL_URL_PATTERN = /^(|https?:\/\/[^\s]+)$/;

export const VOICE_OPTIONS = [
  { value: "Kore", label: "Kore", tone: "Analytical" },
  { value: "Puck", label: "Puck", tone: "Energetic" },
  { value: "Fenrir", label: "Fenrir", tone: "Narrative" },
  { value: "Aoede", label: "Aoede", tone: "Playful" },
  { value: "Charon", label: "Charon", tone: "Deep" },
  { value: "Zephyr", label: "Zephyr", tone: "Warm" },
] as const;

export const TONE_OPTIONS: Array<{ value: ShowTone; label: string }> = [
  { value: "deep-dive", label: "Deep Dive" },
  { value: "debate", label: "Debate" },
  { value: "briefing", label: "Briefing" },
  { value: "banter", label: "Banter" },
];

export const LENGTH_OPTIONS: Array<{ value: LengthPreset; label: string; meta: string }> = [
  { value: "brief", label: "Brief", meta: "~1 min" },
  { value: "standard", label: "Standard", meta: "~2 min" },
  { value: "deep", label: "Deep Dive", meta: "~4 min" },
];

export const MOOD_OPTIONS = ["upbeat", "thoughtful", "excited", "serious", "cheerful"] as const;

export const STARTER_SHOW_TEMPLATES: ShowTemplate[] = [
  {
    id: "preset-morning-brief",
    name: "Morning Tech Brief",
    subject: "Top software, AI, and product news worth knowing this morning",
    sourceUrl: "",
    hostsCount: 2,
    hostAName: "Alex",
    hostAPersona: "Crisp, energetic morning anchor who gets straight to the point",
    hostBName: "Sam",
    hostBPersona: "Practical builder who translates headlines into real takeaways",
    primaryVoice: "Kore",
    secondaryVoice: "Puck",
    lengthPreset: "brief",
    tone: "briefing",
    ambientBed: "soft-pulse",
    expressiveReactions: true,
    participationMode: false,
    listenerCueCount: "light",
    builtIn: true,
  },
  {
    id: "preset-live-roundtable",
    name: "Live Call-In Roundtable",
    subject: "Open studio discussion where I jump in with live takes and examples",
    sourceUrl: "",
    hostsCount: 2,
    hostAName: "Alex",
    hostAPersona: "Warm host who smoothly tosses the mic to live guests",
    hostBName: "Sam",
    hostBPersona: "Curious co-host who probes trade-offs and sparks debate",
    primaryVoice: "Zephyr",
    secondaryVoice: "Fenrir",
    lengthPreset: "standard",
    tone: "banter",
    ambientBed: "warm-pad",
    expressiveReactions: true,
    participationMode: true,
    listenerCueCount: "balanced",
    builtIn: true,
  },
  {
    id: "preset-strategy-dive",
    name: "Strategy Deep Dive",
    subject: "Breaking down a major business, product, or market shift",
    sourceUrl: "",
    hostsCount: 2,
    hostAName: "Alex",
    hostAPersona: "Analytical strategist focused on incentives and moats",
    hostBName: "Sam",
    hostBPersona: "Sharp skeptic asking for proof and concrete risks",
    primaryVoice: "Charon",
    secondaryVoice: "Aoede",
    lengthPreset: "deep",
    tone: "debate",
    ambientBed: "night-rain",
    expressiveReactions: true,
    participationMode: false,
    listenerCueCount: "light",
    builtIn: true,
  },
];

export function pickSecondaryVoice(primary: string): string {
  if (primary === "Puck") return "Kore";
  if (primary === "Kore") return "Puck";
  if (primary === "Fenrir") return "Aoede";
  return "Fenrir";
}

export function estimateSegmentSeconds(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2, Math.min(180, Math.round(words / 2.6)));
}

export function sumDuration(segments: ScriptSegment[]): number {
  const total = segments.reduce((acc, s) => acc + (Number(s.durationSeconds) || 0), 0);
  return Math.max(1, Math.min(3600, Math.round(total)));
}

export function createEpisodeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `ep-${crypto.randomUUID()}`;
  }
  return `ep-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function formatTime(secs: number): string {
  const safe = Number.isFinite(secs) && secs >= 0 ? secs : 0;
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export function sanitizeFileName(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 60) || "ai_talk_radio"
  );
}

export const STARTER_EPISODE: Episode = {
  id: "starter-welcome",
  ownerId: "studio",
  authorName: "AI Talk Radio",
  title: "Designing Clear Audio Interfaces",
  subject: "Modern studio interfaces and audio-first workflows",
  sourceText: "",
  sourceUrl: "",
  lengthPreset: "brief",
  hostsCount: 2,
  primaryVoice: "Kore",
  recipientName: "Listener",
  organizationName: "",
  totalDuration: 37,
  citations: [],
  visibility: "private",
  audioNeedsRebuild: true,
  segments: [
    {
      speaker: "Alex",
      text: "Welcome to AI Talk Radio. Paste a topic, an article excerpt, or a web link, pick how long you want the show to run, and we will produce a grounded episode in minutes.",
      voiceName: "Kore",
      mood: "upbeat",
      durationSeconds: 10,
    },
    {
      speaker: "Sam",
      text: "And the best part is control. Click any line in the transcript to jump right to it, rewrite or regenerate a single turn, and hit Rebuild Audio when your script feels right.",
      voiceName: "Puck",
      mood: "excited",
      durationSeconds: 10,
    },
    {
      speaker: "Alex",
      text: "Once you sign in, every show syncs straight to your cloud library so you can revisit it anywhere or publish your favorites to the shared feed.",
      voiceName: "Kore",
      mood: "thoughtful",
      durationSeconds: 9,
    },
    {
      speaker: "Sam",
      text: "Press Play to preview with browser speech, or hit Generate Episode to synthesize full dual-voice studio audio you can download as a WAV file.",
      voiceName: "Puck",
      mood: "cheerful",
      durationSeconds: 8,
    },
  ],
};
