import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const app = express();
app.use(express.json({ limit: "12mb" }));

const PORT = 3000;

const apiRequestCounts = new Map<string, { count: number; resetAt: number }>();

function isAllowedApiOrigin(req: express.Request): boolean {
  const origin = req.get("origin");
  const referer = req.get("referer");
  let requestOrigin = origin || "";
  if (!requestOrigin && referer) {
    try {
      requestOrigin = new URL(referer).origin;
    } catch {
      requestOrigin = "";
    }
  }

  if (!requestOrigin) return false;

  const allowedOrigins = new Set<string>(["https://radio.jb3ai.com"]);
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      allowedOrigins.add(new URL(appUrl).origin);
    } catch {
      // Ignore malformed APP_URL values; host matching below still applies.
    }
  }

  const host = req.get("host");
  if (host) {
    allowedOrigins.add(`http://${host}`);
    allowedOrigins.add(`https://${host}`);
  }

  if (process.env.NODE_ENV !== "production") {
    allowedOrigins.add("http://localhost:3000");
    allowedOrigins.add("http://127.0.0.1:3000");
  }

  return allowedOrigins.has(requestOrigin);
}

app.use("/api", (req, res, next) => {
  if (!isAllowedApiOrigin(req)) {
    return res.status(403).json({ error: "Request origin is not allowed." });
  }

  const now = Date.now();
  const key = req.ip || req.socket.remoteAddress || "unknown";
  const current = apiRequestCounts.get(key);
  if (!current || current.resetAt <= now) {
    apiRequestCounts.set(key, { count: 1, resetAt: now + 60_000 });
  } else {
    current.count += 1;
    if (current.count > 60) {
      res.set("Retry-After", String(Math.ceil((current.resetAt - now) / 1000)));
      return res.status(429).json({ error: "Too many API requests. Please try again shortly." });
    }
  }

  next();
});

const ALLOWED_VOICES = new Set(["Kore", "Puck", "Fenrir", "Aoede", "Charon", "Zephyr"]);
const ALLOWED_TONES = new Map<string, string>([
  ["deep-dive", "Thoughtful, analytical deep dive with concrete insights and clear explanations."],
  ["debate", "Lively, respectful debate where Alex and Sam test competing viewpoints and trade-offs."],
  ["briefing", "Crisp, fast-paced morning news briefing hitting the key facts and why they matter."],
  ["banter", "Warm, witty, energetic talk radio banter with natural reactions and playful analogies."],
]);
const ALLOWED_LENGTHS = new Map<string, { label: string; minTurns: number; maxTurns: number; wordsPerTurn: string; targetSeconds: string }>([
  ["brief", { label: "Brief (~1 min)", minTurns: 4, maxTurns: 5, wordsPerTurn: "25-40", targetSeconds: "50-75" }],
  ["standard", { label: "Standard (~2 min)", minTurns: 6, maxTurns: 8, wordsPerTurn: "40-60", targetSeconds: "110-160" }],
  ["deep", { label: "Deep Dive (~4 min)", minTurns: 10, maxTurns: 12, wordsPerTurn: "55-80", targetSeconds: "220-300" }],
]);

function getConfiguredApiKey(): string {
  const raw = process.env.GEMINI_API_KEY;
  if (!raw) return "";
  return raw.trim().replace(/^["']|["']$/g, "").trim();
}

// Shared Gemini client for script writing & URL grounding
const apiKey = getConfiguredApiKey();
const ai = apiKey
  ? new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    })
  : null;

// Dedicated v1beta Gemini client for TTS synthesis (gemini-3.8-flash-tts)
const audioAi = apiKey
  ? new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    })
  : null;

interface ScriptSegment {
  speaker: string;
  text: string;
  voiceName: string;
  mood: string;
  durationSeconds: number;
  role?: "host" | "listener";
  cuePrompt?: string;
  ideaBullets?: string[];
}

interface Citation {
  url: string;
  title: string;
}

function sanitizeString(value: unknown, maxLen: number, fallback = ""): string {
  if (typeof value !== "string") return fallback;
  return value.trim().slice(0, maxLen);
}

function sanitizeVoice(voice: unknown, fallback = "Kore"): string {
  if (typeof voice === "string" && ALLOWED_VOICES.has(voice)) return voice;
  return fallback;
}

function pickSecondaryVoice(primary: string): string {
  if (primary === "Puck") return "Kore";
  if (primary === "Kore") return "Puck";
  if (primary === "Fenrir") return "Aoede";
  return "Fenrir";
}

function validateExternalUrl(rawUrl: string): { valid: boolean; url: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { valid: true, url: "" };
  if (trimmed.length > 500) {
    return { valid: false, url: "", error: "Source URL must be 500 characters or fewer." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, url: "", error: "Please enter a valid http:// or https:// URL." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { valid: false, url: "", error: "Only http:// and https:// URLs are supported." };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
  ) {
    return { valid: false, url: "", error: "Private or local network URLs cannot be grounded." };
  }
  return { valid: true, url: parsed.toString() };
}

function extractJsonObject(raw: string): any {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("Model response did not contain valid JSON.");
  }
}

function estimateDurationSeconds(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(3, Math.min(180, Math.round(words / 2.6)));
}

function sanitizeSpeakerName(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/[\r\n:]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 32);
  return cleaned || fallback;
}

function stripExpressiveTags(text: string): string {
  return text
    .replace(/<(laugh|chuckle|sigh|gasp|breath|pause|whisper|groan|cough|snicker)>/gi, "")
    .replace(/\|([a-zA-Z\s]{1,18})\|/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function moodToStyle(mood: string, speaker: string, hostBName = "Sam"): string {
  const normalized = mood.toLowerCase();
  if (normalized.includes("excited")) return "Energetic, enthusiastic, crisp podcast delivery";
  if (normalized.includes("thoughtful")) return "Reflective, calm, insightful radio host";
  if (normalized.includes("serious")) return "Grounded, clear, authoritative newsroom tone";
  if (normalized.includes("cheerful") || normalized.includes("upbeat")) return "Warm, smiling, upbeat studio host";
  return speaker === hostBName
    ? "Witty, curious, collaborative co-host"
    : "Articulate, poised, engaging lead host";
}

function normalizeSegments(
  rawSegments: any[],
  hostsCount: number,
  voiceA: string,
  voiceB: string,
  hostAName = "Alex",
  hostBName = "Sam",
  listenerName = "You"
): ScriptSegment[] {
  const safeList = Array.isArray(rawSegments) ? rawSegments.slice(0, 24) : [];
  const lowerB = hostBName.toLowerCase();
  const lowerListener = listenerName.toLowerCase();
  return safeList
    .map((seg, idx) => {
      const text = sanitizeString(seg?.text, 2000, "");
      if (!text) return null;
      const rawRole = typeof seg?.role === "string" ? seg.role.toLowerCase() : "";
      const rawSpeakerRaw = sanitizeSpeakerName(seg?.speaker, "");
      const isListener =
        rawRole === "listener" ||
        rawSpeakerRaw.toLowerCase() === "listener" ||
        rawSpeakerRaw.toLowerCase() === "you" ||
        (listenerName &&
          listenerName.toLowerCase() !== hostAName.toLowerCase() &&
          listenerName.toLowerCase() !== lowerB &&
          rawSpeakerRaw.toLowerCase() === lowerListener &&
          Boolean(seg?.cuePrompt));

      const rawDur = Number(seg?.durationSeconds);
      const durationSeconds =
        Number.isFinite(rawDur) && rawDur >= 2 && rawDur <= 180
          ? Math.round(rawDur)
          : estimateDurationSeconds(stripExpressiveTags(text) || text);
      const mood = sanitizeString(seg?.mood, 40, "upbeat").toLowerCase();

      if (isListener) {
        const cleanIdeas = Array.isArray(seg?.ideaBullets)
          ? seg.ideaBullets
              .map((b: any) => sanitizeString(b, 120, ""))
              .filter(Boolean)
              .slice(0, 4)
          : [];
        const cuePrompt = sanitizeString(seg?.cuePrompt, 240, "Jump in with your take.");
        const listenerSeg: ScriptSegment = {
          speaker: sanitizeSpeakerName(rawSpeakerRaw || listenerName, "Listener"),
          text,
          voiceName: "listener",
          mood,
          durationSeconds,
          role: "listener",
          cuePrompt,
          ...(cleanIdeas.length > 0 ? { ideaBullets: cleanIdeas } : {}),
        };
        return listenerSeg;
      }

      const fallbackSpeaker = hostsCount === 1 ? hostAName : idx % 2 === 0 ? hostAName : hostBName;
      const rawSpeaker = sanitizeSpeakerName(seg?.speaker, fallbackSpeaker);
      const isHostB =
        hostsCount === 2 && (rawSpeaker.toLowerCase() === lowerB || rawSpeaker.toLowerCase() === "sam");
      const speaker = hostsCount === 1 ? hostAName : isHostB ? hostBName : hostAName;
      const voiceName = isHostB ? voiceB : voiceA;
      const hostSeg: ScriptSegment = { speaker, text, voiceName, mood, durationSeconds, role: "host" };
      return hostSeg;
    })
    .filter((s): s is ScriptSegment => s !== null);
}

function extractGeminiErrorDetails(err: any): {
  status: number;
  message: string;
  reason: string;
  rpcStatus: string;
} {
  const numericStatus = Number(err?.status ?? err?.statusCode ?? 0);
  let bodyMessage = "";
  let reason = "";
  let rpcStatus = "";

  if (typeof err?.body === "string" && err.body.trim()) {
    try {
      const parsed = JSON.parse(err.body);
      const detailErr = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
      if (detailErr) {
        bodyMessage = typeof detailErr.message === "string" ? detailErr.message : "";
        rpcStatus = typeof detailErr.status === "string" ? detailErr.status : "";
        if (Array.isArray(detailErr.details)) {
          const info = detailErr.details.find((d: any) => typeof d?.reason === "string");
          if (info?.reason) reason = info.reason;
        }
      }
    } catch {
      bodyMessage = err.body.trim().slice(0, 300);
    }
  }

  const fallbackMsg = typeof err?.message === "string" ? err.message : String(err);
  return {
    status: numericStatus || 0,
    message: bodyMessage || fallbackMsg,
    reason,
    rpcStatus,
  };
}

function logGeminiError(route: string, err: any): void {
  const info = extractGeminiErrorDetails(err);
  const parts = [`[AI Radio Server] ${route} error:`];
  if (info.status) parts.push(`HTTP ${info.status}`);
  if (info.rpcStatus) parts.push(info.rpcStatus);
  if (info.reason) parts.push(`(${info.reason})`);
  parts.push(info.message.slice(0, 300));
  console.error(parts.join(" "));
}

function mapGeminiError(err: any): { status: number; message: string } {
  const info = extractGeminiErrorDetails(err);
  const combined = `${info.status} ${info.rpcStatus} ${info.reason} ${info.message}`;

  if (
    info.status === 401 ||
    /UNAUTHENTICATED|API_KEY_INVALID|ACCESS_TOKEN_TYPE_UNSUPPORTED/i.test(combined)
  ) {
    return {
      status: 401,
      message:
        "Gemini API key was rejected (401 Unauthorized). Check your GEMINI_API_KEY in Settings > Secrets and try again.",
    };
  }
  if (info.status === 403 || /PERMISSION_DENIED/i.test(combined)) {
    return {
      status: 403,
      message:
        "Gemini API key does not have permission for this model (403 Forbidden). Check Settings > Secrets.",
    };
  }
  if (info.status === 429 || /RESOURCE_EXHAUSTED/i.test(combined)) {
    return {
      status: 429,
      message: "Gemini API quota exceeded. Please try again shortly.",
    };
  }
  if (info.status === 404 || /NOT_FOUND/i.test(combined)) {
    return {
      status: 404,
      message: "The requested Gemini model was not found. Please try again later.",
    };
  }
  return {
    status: info.status >= 400 && info.status < 600 ? info.status : 500,
    message: info.message.slice(0, 300) || "Upstream Gemini API error.",
  };
}

async function synthesizeSegmentsToWav(
  segments: ScriptSegment[],
  hostsCount: number,
  voiceA: string,
  voiceB: string,
  hostAName = "Alex",
  hostBName = "Sam",
  expressiveReactions = true
): Promise<{ audioData: string; audioMimeType: string }> {
  if (!audioAi) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const hostSegments = segments.filter((seg) => seg.role !== "listener");
  if (hostSegments.length === 0) {
    throw new Error("No host dialogue segments to synthesize.");
  }

  const inputBlocks = hostSegments.map((seg) => {
    const baseText = seg.text.trim();
    const cleanText = expressiveReactions ? baseText : stripExpressiveTags(baseText) || baseText;
    if (hostsCount === 2) {
      const speakerName =
        seg.speaker.toLowerCase() === hostBName.toLowerCase() ? hostBName : hostAName;
      return {
        type: "text" as const,
        text: `${speakerName}: ${cleanText}`,
        annotations: [
          {
            type: "speech_metadata" as const,
            speaker: speakerName,
            style: moodToStyle(seg.mood, speakerName, hostBName),
          },
        ],
      };
    }
    return {
      type: "text" as const,
      text: cleanText,
      annotations: [
        {
          type: "speech_metadata" as const,
          style: moodToStyle(seg.mood, seg.speaker, hostBName),
        },
      ],
    };
  });

  const speechConfig =
    hostsCount === 2
      ? {
          speakers: [
            { speaker: hostAName, voice: voiceA },
            { speaker: hostBName, voice: voiceB },
          ],
        }
      : [
          {
            language: "en-US",
            voice: voiceA,
          },
        ];

  const ttsInteraction = await audioAi.interactions.create({
    model: "gemini-3.8-flash-tts",
    input: inputBlocks,
    response_format: { type: "audio" },
    generation_config: {
      speech_config: speechConfig as any,
    },
    store: false,
  });

  const outputAudio = ttsInteraction.output_audio;
  if (!outputAudio?.data) {
    throw new Error("TTS synthesis returned no audio data.");
  }

  return {
    audioData: outputAudio.data,
    audioMimeType: outputAudio.mime_type || "audio/wav",
  };
}

// POST /api/generate — Grounded script + high-fidelity WAV synthesis
app.post("/api/generate", async (req, res) => {
  if (!ai) {
    return res.status(503).json({
      error: "Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.",
    });
  }

  const subject = sanitizeString(req.body?.subject, 500, "Modern product engineering and design");
  const sourceText = sanitizeString(req.body?.sourceText, 4000, "");
  const rawSourceUrl = sanitizeString(req.body?.sourceUrl, 500, "");
  const skipAudio = Boolean(req.body?.skipAudio);
  const userName = sanitizeString(req.body?.userName, 80, "Listener");
  const companyName = sanitizeString(req.body?.companyName, 80, "");
  const hostsCount = Number(req.body?.hostsCount) === 1 ? 1 : 2;
  const hostAName = sanitizeSpeakerName(req.body?.hostAName, "Alex");
  const hostBName = sanitizeSpeakerName(req.body?.hostBName, "Sam");
  const safeHostBName =
    hostBName.toLowerCase() === hostAName.toLowerCase() ? `${hostBName} 2` : hostBName;
  const hostAPersona = sanitizeString(req.body?.hostAPersona, 240, "analytical & poised");
  const hostBPersona = sanitizeString(req.body?.hostBPersona, 240, "curious & reactive");
  const expressiveReactions = req.body?.expressiveReactions !== false;
  const participationMode = Boolean(req.body?.participationMode);
  const listenerCueCount =
    req.body?.listenerCueCount === "light" || req.body?.listenerCueCount === "heavy"
      ? req.body.listenerCueCount
      : "balanced";
  const listenerName = sanitizeSpeakerName(req.body?.listenerName || userName, "You");
  const voiceA = sanitizeVoice(req.body?.voiceSelection, "Kore");
  const rawSecondary = sanitizeVoice(req.body?.secondaryVoice, "");
  const voiceB = rawSecondary || pickSecondaryVoice(voiceA);
  const toneKey = typeof req.body?.tone === "string" && ALLOWED_TONES.has(req.body.tone) ? req.body.tone : "deep-dive";
  const toneDescription = ALLOWED_TONES.get(toneKey)!;
  const lengthKey = typeof req.body?.lengthPreset === "string" && ALLOWED_LENGTHS.has(req.body.lengthPreset)
    ? req.body.lengthPreset
    : "standard";
  const lengthCfg = ALLOWED_LENGTHS.get(lengthKey)!;

  const urlCheck = validateExternalUrl(rawSourceUrl);
  if (!urlCheck.valid) {
    return res.status(400).json({ error: urlCheck.error });
  }
  const sourceUrl = urlCheck.url;

  try {
    let urlSummary = "";
    const citations: Citation[] = [];

    // Step 1: Optional URL grounding via url_context tool
    if (sourceUrl) {
      const groundingInteraction = await ai.interactions.create({
        model: "gemini-helium",
        input: `Read the article or page at ${sourceUrl} and summarize its core thesis, key facts, numbers, and notable takeaways in concise bullet points for a talk radio producer. Focus on aspects relevant to: "${subject}".`,
        tools: [{ type: "url_context" }],
        generation_config: { thinking_level: "low" },
        store: false,
      });
      urlSummary = sanitizeString(groundingInteraction.output_text ?? "", 4000, "");

      const seenUrls = new Set<string>();
      for (const step of groundingInteraction.steps ?? []) {
        if (step.type === "model_output") {
          for (const block of step.content ?? []) {
            if (block.type === "text") {
              for (const ann of block.annotations ?? []) {
                if (ann.type === "url_citation" && ann.url && !seenUrls.has(ann.url)) {
                  const safeCit = validateExternalUrl(ann.url);
                  if (safeCit.valid && safeCit.url) {
                    seenUrls.add(safeCit.url);
                    citations.push({
                      url: safeCit.url,
                      title: sanitizeString(ann.title, 200, parsedTitleFromUrl(safeCit.url)),
                    });
                  }
                }
              }
            }
          }
        }
      }
      if (citations.length === 0) {
        citations.push({ url: sourceUrl, title: parsedTitleFromUrl(sourceUrl) });
      }
    }

    // Step 2: Structured radio script generation
    const sourceMaterialBlock = [
      urlSummary ? `Grounded Web Source (${sourceUrl}):\n${urlSummary}` : "",
      sourceText ? `Pasted Source Notes / Article Excerpt:\n${sourceText}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const cueCountInstruction =
      listenerCueCount === "light"
        ? "1 to 2"
        : listenerCueCount === "heavy"
        ? "3 to 4"
        : "2 to 3";

    const participationInstruction = participationMode
      ? `\nLive Listener Participation Mode (ON):
- The user ("${listenerName}") is joining the show LIVE as a participant who can read reserved cues or ad-lib!
- Include ${cueCountInstruction} reserved listener turns woven naturally into the middle/late parts of the episode (never as the very first opening line).
- For every reserved listener turn:
  - Set "role": "listener"
  - Set "speaker": "${listenerName}"
  - Set "voiceName": "listener"
  - Set "cuePrompt": a crisp 1-sentence host context cue telling "${listenerName}" what to respond to (e.g. "Share a quick reaction to the biggest trade-off Alex just raised.")
  - Set "text": a full, natural, broadcast-ready script line "${listenerName}" can read verbatim out loud (20-40 words).
  - Set "ideaBullets": an array of 2-3 short ad-lib talking-point bullets (under 10 words each) in case "${listenerName}" wants to improvise.
- Immediately BEFORE each listener turn, have the AI host smoothly toss the mic to "${listenerName}" by name (e.g., asking them a direct, open question).
- Immediately AFTER each listener turn, have the AI host acknowledge warmly and pick the conversation back up.
- For every AI host turn, set "role": "host".\n`
      : "";

    const scriptPrompt = `Write a sharp, natural, broadcast-ready talk radio episode script on the topic: "${subject}".

Listener personalization:
- Listener name: "${userName}"${companyName ? `\n- Team / organization: "${companyName}"` : ""}
- Format: ${hostsCount === 2 ? `Two hosts — "${hostAName}" (voice: ${voiceA}, persona: ${hostAPersona}) and "${safeHostBName}" (voice: ${voiceB}, persona: ${hostBPersona})` : `Solo host — "${hostAName}" (voice: ${voiceA}, persona: ${hostAPersona})`}
- Show style: ${toneDescription}
- Target length: ${lengthCfg.label} — strictly between ${lengthCfg.minTurns} and ${participationMode ? lengthCfg.maxTurns + 3 : lengthCfg.maxTurns} dialogue turns, roughly ${lengthCfg.wordsPerTurn} words per turn (total ~${lengthCfg.targetSeconds} seconds).
${sourceMaterialBlock ? `\nGround the conversation strictly in the source material below, referencing concrete details naturally:\n${sourceMaterialBlock}\n` : ""}${participationInstruction}
Guidelines:
1. Open with a brisk welcome mentioning "${userName}"${companyName ? ` at "${companyName}"` : ""}.
2. Write crisp, spoken English that sounds great out loud—avoid stage directions, bullet lists, or markdown inside spoken text.
3. ${hostsCount === 2 ? `Alternate naturally between "${hostAName}" and "${safeHostBName}" with distinct personalities matching their briefs and reactive transitions.` : `Keep the solo monologue engaging, structured, and true to "${hostAName}"'s persona.`}
4. ${expressiveReactions ? `Weave natural expressive audio reactions sparingly where they truly fit (at most 1-2 per turn): vocal bursts like <laugh>, <chuckle>, <sigh>, <gasp>, <breath> and short backchannels like |mhm|, |yeah|, |right|. Never overuse them.` : `Do NOT include any vocal reaction tags like <laugh> or |mhm|—keep spoken prose clean and formal.`}
5. Set "mood" to one of: "upbeat", "thoughtful", "excited", "serious", or "cheerful".
6. Estimate "durationSeconds" realistically (~2.6 words per second).
7. Keep "title" concise and punchy (max 60 chars).`;

    const scriptInteraction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction:
        "You are an award-winning talk radio showrunner. Always return valid JSON matching the requested schema.",
      input: scriptPrompt,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            title: { type: "string" },
            segments: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  speaker: { type: "string" },
                  text: { type: "string" },
                  voiceName: { type: "string" },
                  mood: { type: "string" },
                  durationSeconds: { type: "number" },
                  role: { type: "string", enum: ["host", "listener"] },
                  cuePrompt: { type: "string" },
                  ideaBullets: {
                    type: "array",
                    items: { type: "string" },
                  },
                },
                required: ["speaker", "text", "voiceName", "mood", "durationSeconds"],
              },
            },
          },
          required: ["title", "segments"],
        },
      },
      store: false,
    });

    const rawText = scriptInteraction.output_text;
    if (!rawText) {
      throw new Error("Gemini returned an empty script.");
    }

    const parsed = extractJsonObject(rawText);
    const title = sanitizeString(parsed?.title, 120, `Broadcast: ${subject.slice(0, 48)}`);
    const segments = normalizeSegments(
      parsed?.segments,
      hostsCount,
      voiceA,
      voiceB,
      hostAName,
      safeHostBName,
      listenerName
    );

    if (segments.length === 0) {
      throw new Error("Generated script contained no valid dialogue segments.");
    }

    // Step 3: Optionally synthesize WAV inline (client can pass skipAudio: true to run separately)
    let audioData: string | null = null;
    let audioMimeType = "audio/wav";
    let ttsWarning: string | undefined;

    if (!skipAudio) {
      try {
        const synth = await synthesizeSegmentsToWav(
          segments,
          hostsCount,
          voiceA,
          voiceB,
          hostAName,
          safeHostBName,
          expressiveReactions
        );
        audioData = synth.audioData;
        audioMimeType = synth.audioMimeType;
      } catch (ttsErr: any) {
        logGeminiError("TTS synthesis", ttsErr);
        const mappedTts = mapGeminiError(ttsErr);
        ttsWarning =
          mappedTts.status === 401 || mappedTts.status === 403
            ? `Script is ready, but studio audio failed: ${mappedTts.message}`
            : "Script is ready, but studio audio synthesis was unavailable. You can play using browser speech or click Rebuild Audio to retry.";
      }
    }

    return res.json({
      title,
      segments,
      citations: citations.slice(0, 10),
      sourceUrl,
      sourceText,
      lengthPreset: lengthKey,
      hostsCount,
      primaryVoice: voiceA,
      participationMode,
      audioData,
      audioMimeType,
      ttsWarning,
    });
  } catch (err: any) {
    logGeminiError("/api/generate", err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

// POST /api/regenerate-segment — Rewrite a single dialogue turn in context
app.post("/api/regenerate-segment", async (req, res) => {
  if (!ai) {
    return res.status(503).json({
      error: "Gemini API key is not configured on the server.",
    });
  }

  const title = sanitizeString(req.body?.title, 120, "AI Talk Radio Episode");
  const instruction = sanitizeString(req.body?.instruction, 300, "Make this line sharper and more engaging.");
  const targetIndex = Number(req.body?.targetIndex);
  const rawSegments = Array.isArray(req.body?.segments) ? req.body.segments : [];

  if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= rawSegments.length) {
    return res.status(400).json({ error: "Invalid segment index." });
  }

  const target = rawSegments[targetIndex];
  const speaker = sanitizeString(target?.speaker, 40, "Alex");
  const currentText = sanitizeString(target?.text, 2000, "");
  const currentMood = sanitizeString(target?.mood, 40, "upbeat");
  const prevTurn = targetIndex > 0 ? `${rawSegments[targetIndex - 1]?.speaker}: ${sanitizeString(rawSegments[targetIndex - 1]?.text, 400)}` : "(Opening segment)";
  const nextTurn = targetIndex < rawSegments.length - 1 ? `${rawSegments[targetIndex + 1]?.speaker}: ${sanitizeString(rawSegments[targetIndex + 1]?.text, 400)}` : "(Closing segment)";

  try {
    const rewrite = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction:
        "You are a talk radio script editor. Rewrite only the requested spoken turn so it flows smoothly with neighboring turns. Return JSON only.",
      input: `Episode: "${title}"
Speaker: ${speaker}
Current line: "${currentText}"
Current mood: ${currentMood}
Previous turn: ${prevTurn}
Next turn: ${nextTurn}
Editor instruction: ${instruction}

Return one rewritten spoken turn (no speaker prefix, no markdown, no stage directions).`,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            text: { type: "string" },
            mood: { type: "string" },
            durationSeconds: { type: "number" },
          },
          required: ["text", "mood", "durationSeconds"],
        },
      },
      store: false,
    });

    const parsed = extractJsonObject(rewrite.output_text || "{}");
    const newText = sanitizeString(parsed?.text, 2000, currentText);
    const newMood = sanitizeString(parsed?.mood, 40, currentMood).toLowerCase();
    const rawDur = Number(parsed?.durationSeconds);
    const durationSeconds =
      Number.isFinite(rawDur) && rawDur >= 2 && rawDur <= 180
        ? Math.round(rawDur)
        : estimateDurationSeconds(newText);

    return res.json({
      text: newText,
      mood: newMood,
      durationSeconds,
    });
  } catch (err: any) {
    logGeminiError("/api/regenerate-segment", err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

// POST /api/followup — Generate 1-2 in-character turns answering a listener follow-up question
app.post("/api/followup", async (req, res) => {
  if (!ai) {
    return res.status(503).json({
      error: "Gemini API key is not configured on the server.",
    });
  }

  const title = sanitizeString(req.body?.title, 120, "AI Talk Radio Episode");
  const question = sanitizeString(req.body?.question, 400, "");
  if (!question) {
    return res.status(400).json({ error: "Enter a follow-up question for the hosts." });
  }

  const hostsCount = Number(req.body?.hostsCount) === 1 ? 1 : 2;
  const hostAName = sanitizeSpeakerName(req.body?.hostAName, "Alex");
  const hostBName = sanitizeSpeakerName(req.body?.hostBName, "Sam");
  const safeHostBName =
    hostBName.toLowerCase() === hostAName.toLowerCase() ? `${hostBName} 2` : hostBName;
  const voiceA = sanitizeVoice(req.body?.primaryVoice, "Kore");
  const rawSecondary = sanitizeVoice(req.body?.secondaryVoice, "");
  const voiceB = rawSecondary || pickSecondaryVoice(voiceA);
  const rawSegments = Array.isArray(req.body?.segments) ? req.body.segments : [];
  const maxNewTurns = Math.max(0, Math.min(2, 24 - rawSegments.length));
  if (maxNewTurns === 0) {
    return res.status(400).json({ error: "This episode already has the maximum of 24 segments." });
  }

  const recentContext = rawSegments
    .slice(-4)
    .map((s: any) => `${sanitizeSpeakerName(s?.speaker, hostAName)}: ${sanitizeString(s?.text, 500)}`)
    .join("\n");

  const desiredTurns = hostsCount === 2 ? Math.min(2, maxNewTurns) : 1;

  try {
    const response = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction:
        "You are a talk radio showrunner writing a natural live listener Q&A segment. Keep spoken text crisp with no markdown or stage directions. Return JSON only.",
      input: `Episode: "${title}"
Format: ${hostsCount === 2 ? `Two hosts — "${hostAName}" (${voiceA}) and "${safeHostBName}" (${voiceB})` : `Solo host — "${hostAName}" (${voiceA})`}
Recent transcript context:
${recentContext || "(Start of episode)"}

A listener just called in with this follow-up question:
"${question}"

Write exactly ${desiredTurns} spoken turn${desiredTurns === 1 ? "" : "s"} where the host${desiredTurns === 1 ? "" : "s"} acknowledge the listener's question directly and give a sharp, insightful answer fitting the episode's tone.`,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            segments: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  speaker: { type: "string" },
                  text: { type: "string" },
                  voiceName: { type: "string" },
                  mood: { type: "string" },
                  durationSeconds: { type: "number" },
                },
                required: ["speaker", "text", "voiceName", "mood", "durationSeconds"],
              },
            },
          },
          required: ["segments"],
        },
      },
      store: false,
    });

    const parsed = extractJsonObject(response.output_text || "{}");
    const added = normalizeSegments(
      parsed?.segments,
      hostsCount,
      voiceA,
      voiceB,
      hostAName,
      safeHostBName
    ).slice(0, desiredTurns);
    if (added.length === 0) {
      throw new Error("Could not generate a follow-up response.");
    }
    return res.json({ segments: added });
  } catch (err: any) {
    logGeminiError("/api/followup", err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

// POST /api/synthesize-audio — Build/rebuild WAV audio for any script
app.post("/api/synthesize-audio", async (req, res) => {
  if (!audioAi) {
    return res.status(503).json({
      error: "Gemini API key is not configured on the server.",
    });
  }

  const hostsCount = Number(req.body?.hostsCount) === 1 ? 1 : 2;
  const hostAName = sanitizeSpeakerName(req.body?.hostAName, "");
  const hostBName = sanitizeSpeakerName(req.body?.hostBName, "");
  const rawSegments = Array.isArray(req.body?.segments) ? req.body.segments : [];
  const distinctSpeakers = Array.from(
    new Set(
      rawSegments
        .map((s: any) => sanitizeSpeakerName(s?.speaker, ""))
        .filter(Boolean)
    )
  ) as string[];
  const resolvedHostA = hostAName || distinctSpeakers[0] || "Alex";
  const resolvedHostB =
    hostBName ||
    distinctSpeakers.find((name) => name.toLowerCase() !== resolvedHostA.toLowerCase()) ||
    "Sam";
  const safeHostB =
    resolvedHostB.toLowerCase() === resolvedHostA.toLowerCase()
      ? `${resolvedHostB} 2`
      : resolvedHostB;
  const expressiveReactions = req.body?.expressiveReactions !== false;
  const voiceA = sanitizeVoice(req.body?.primaryVoice, "Kore");
  const rawSecondary = sanitizeVoice(req.body?.secondaryVoice, "");
  const voiceB = rawSecondary || pickSecondaryVoice(voiceA);
  const segments = normalizeSegments(
    rawSegments,
    hostsCount,
    voiceA,
    voiceB,
    resolvedHostA,
    safeHostB
  );

  if (segments.length === 0) {
    return res.status(400).json({ error: "No valid segments provided for audio synthesis." });
  }

  try {
    const synth = await synthesizeSegmentsToWav(
      segments,
      hostsCount,
      voiceA,
      voiceB,
      resolvedHostA,
      safeHostB,
      expressiveReactions
    );
    const wantsBinary = req.query.format === "binary" || req.headers.accept?.includes("audio/wav");
    if (wantsBinary) {
      const wavBuffer = Buffer.from(synth.audioData, "base64");
      res.setHeader("Content-Type", synth.audioMimeType || "audio/wav");
      res.setHeader("Content-Length", String(wavBuffer.length));
      res.setHeader("Cache-Control", "no-store");
      return res.send(wavBuffer);
    }
    return res.json(synth);
  } catch (err: any) {
    logGeminiError("/api/synthesize-audio", err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

// POST /api/extract-source — Extract concise radio producer notes from an uploaded PDF
app.post("/api/extract-source", async (req, res) => {
  if (!ai) {
    return res.status(503).json({
      error: "Gemini API key is not configured on the server.",
    });
  }

  const fileName = sanitizeString(req.body?.fileName, 120, "document.pdf");
  const mimeType = sanitizeString(req.body?.mimeType, 80, "application/pdf").toLowerCase();
  const rawData = typeof req.body?.dataBase64 === "string" ? req.body.dataBase64.trim() : "";

  if (!rawData) {
    return res.status(400).json({ error: "No document data provided." });
  }
  if (mimeType !== "application/pdf") {
    return res.status(400).json({ error: "Only PDF documents are supported for server extraction." });
  }
  if (rawData.length > 10_000_000) {
    return res.status(413).json({ error: "PDF file is too large. Please upload a PDF under 7 MB." });
  }

  try {
    const extraction = await ai.interactions.create({
      model: "gemini-helium",
      input: [
        {
          type: "document",
          mime_type: "application/pdf",
          data: rawData,
        },
        {
          type: "text",
          text: `Read "${fileName}" and extract the most important thesis, concrete facts, numbers, quotes, and takeaways into clean, plain-text producer notes for a talk radio episode. Stay under 3500 characters. No markdown formatting headers.`,
        },
      ],
      generation_config: { thinking_level: "low" },
      store: false,
    });

    const text = sanitizeString(extraction.output_text ?? "", 4000, "");
    if (!text) {
      return res.status(422).json({ error: "Could not extract readable text from that PDF." });
    }
    return res.json({ text, fileName });
  } catch (err: any) {
    logGeminiError("/api/extract-source", err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

// POST /api/generate-cover — Generate 1:1 studio episode cover art via gemini-3.1-flash-lite-image
app.post("/api/generate-cover", async (req, res) => {
  if (!ai) {
    return res.status(503).json({
      error: "Gemini API key is not configured on the server.",
    });
  }

  const title = sanitizeString(req.body?.title, 120, "AI Talk Radio");
  const subject = sanitizeString(req.body?.subject, 300, title);
  const toneKey = typeof req.body?.tone === "string" && ALLOWED_TONES.has(req.body.tone) ? req.body.tone : "deep-dive";
  const hostsCount = Number(req.body?.hostsCount) === 1 ? 1 : 2;

  const prompt = `Minimalist editorial podcast cover art illustration inspired by the topic: "${subject}" (show title: "${title}"). Mood: ${toneKey}, ${hostsCount === 2 ? "dual-host studio conversation vibe" : "focused solo broadcast vibe"}. Sleek dark obsidian background with tasteful glowing cyan and teal acoustic geometric accents, subtle tactile grain, modern high-craft album sleeve aesthetic. Absolutely no text, no letters, no logos, no words, no watermarks.`;

  try {
    const imgInteraction = await ai.interactions.create({
      model: "gemini-3.1-flash-lite-image",
      input: prompt,
      response_format: {
        type: "image",
        aspect_ratio: "1:1",
      },
      store: false,
    });

    const img = imgInteraction.output_image;
    if (!img?.data) {
      return res.status(502).json({ error: "Cover art generator returned no image." });
    }

    const mimeType = img.mime_type || "image/png";
    const wantsBinary = req.query.format === "binary" || req.headers.accept?.includes("image/");
    if (wantsBinary) {
      const buf = Buffer.from(img.data, "base64");
      res.setHeader("Content-Type", mimeType);
      res.setHeader("Content-Length", String(buf.length));
      res.setHeader("Cache-Control", "no-store");
      return res.send(buf);
    }

    return res.json({ imageData: img.data, mimeType });
  } catch (err: any) {
    logGeminiError("/api/generate-cover", err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

// POST /api/transcribe-turn — Transcribe a live listener mic clip using gemini-3.5-transcribe (v1beta)
app.post("/api/transcribe-turn", async (req, res) => {
  if (!audioAi) {
    return res.status(503).json({
      error: "Gemini API key is not configured on the server.",
    });
  }

  const dataBase64 = typeof req.body?.dataBase64 === "string" ? req.body.dataBase64.trim() : "";
  const mimeType = sanitizeString(req.body?.mimeType, 60, "audio/wav").toLowerCase();
  const allowedAudio = ["audio/wav", "audio/x-wav", "audio/mp3", "audio/mpeg", "audio/webm", "audio/ogg"];

  if (!dataBase64) {
    return res.status(400).json({ error: "No microphone audio clip provided." });
  }
  if (!allowedAudio.includes(mimeType)) {
    return res.status(400).json({ error: `Unsupported audio format: ${mimeType}` });
  }
  if (dataBase64.length > 10_000_000) {
    return res.status(413).json({ error: "Mic clip is too large to transcribe (limit ~7 MB)." });
  }

  try {
    const interaction = await audioAi.interactions.create({
      model: "gemini-3.5-transcribe",
      input: [
        {
          type: "audio",
          data: dataBase64,
          mime_type: mimeType === "audio/x-wav" ? "audio/wav" : mimeType,
        },
        {
          type: "text",
          text: "Transcribe this spoken radio listener comment accurately as clean plain text.",
        },
      ],
      store: false,
    });

    const transcript = sanitizeString(interaction.output_text ?? "", 2000, "");
    if (!transcript) {
      return res.status(422).json({ error: "Could not detect clear speech in that mic clip." });
    }
    return res.json({ transcript });
  } catch (err: any) {
    logGeminiError("/api/transcribe-turn", err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

// POST /api/host-reaction — Generate an optional AI host reaction to a live listener comment
app.post("/api/host-reaction", async (req, res) => {
  if (!ai) {
    return res.status(503).json({
      error: "Gemini API key is not configured on the server.",
    });
  }

  const title = sanitizeString(req.body?.title, 120, "AI Talk Radio");
  const listenerName = sanitizeSpeakerName(req.body?.listenerName, "You");
  const listenerText = sanitizeString(req.body?.listenerText, 1200, "");
  const hostsCount = Number(req.body?.hostsCount) === 1 ? 1 : 2;
  const hostAName = sanitizeSpeakerName(req.body?.hostAName, "Alex");
  const hostBName = sanitizeSpeakerName(req.body?.hostBName, "Sam");
  const safeHostBName =
    hostBName.toLowerCase() === hostAName.toLowerCase() ? `${hostBName} 2` : hostBName;
  const voiceA = sanitizeVoice(req.body?.primaryVoice, "Kore");
  const rawSecondary = sanitizeVoice(req.body?.secondaryVoice, "");
  const voiceB = rawSecondary || pickSecondaryVoice(voiceA);
  const expressiveReactions = req.body?.expressiveReactions !== false;
  const rawSegments = Array.isArray(req.body?.segments) ? req.body.segments.slice(-8) : [];

  if (!listenerText) {
    return res.status(400).json({ error: "Add or transcribe what you said first." });
  }

  const recentContext = rawSegments
    .map((s: any) => `${sanitizeSpeakerName(s?.speaker, "Host")}: ${sanitizeString(s?.text, 300, "")}`)
    .join("\n");

  const desiredTurns = hostsCount === 2 ? 2 : 1;
  const reactionPrompt = `You are writing a spontaneous, warm, live talk-radio host reaction to a listener who just jumped on air.

Show: "${title}"
Recent context:
${recentContext || "(none)"}

What ${listenerName} just said live on air:
"${listenerText}"

Write exactly ${desiredTurns} spoken reaction turn(s) ${hostsCount === 2 ? `from "${hostAName}" and "${safeHostBName}"` : `from "${hostAName}"`}:
- Address "${listenerName}" directly and react genuinely to a specific detail in what they just said.
- Keep each turn concise and punchy (20-38 words).
- ${expressiveReactions ? `May include at most 1 natural tag like <chuckle>, |yeah|, or |mhm|.` : `Do not include reaction tags like <laugh> or |mhm|.`}
- Set "mood" to one of: "upbeat", "thoughtful", "excited", "serious", or "cheerful".
- Estimate "durationSeconds" realistically (~2.6 words/sec).`;

  try {
    const reactionInteraction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction:
        "You are an award-winning live talk radio showrunner. Always return valid JSON matching the requested schema.",
      input: reactionPrompt,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            segments: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  speaker: { type: "string" },
                  text: { type: "string" },
                  voiceName: { type: "string" },
                  mood: { type: "string" },
                  durationSeconds: { type: "number" },
                },
                required: ["speaker", "text", "voiceName", "mood", "durationSeconds"],
              },
            },
          },
          required: ["segments"],
        },
      },
      store: false,
    });

    const parsed = extractJsonObject(reactionInteraction.output_text || "{}");
    const added = normalizeSegments(
      parsed?.segments,
      hostsCount,
      voiceA,
      voiceB,
      hostAName,
      safeHostBName,
      listenerName
    ).slice(0, desiredTurns);

    if (added.length === 0) {
      throw new Error("Could not generate an AI host reaction.");
    }
    return res.json({ segments: added });
  } catch (err: any) {
    logGeminiError("/api/host-reaction", err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

// Ensure unknown /api routes always return JSON (never SPA HTML)
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});

// Ensure Express middleware errors (e.g., invalid JSON or payload too large) return JSON on /api
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.path.startsWith("/api")) {
    const status = err?.status || err?.statusCode || 500;
    const message =
      status === 413
        ? "Request payload is too large. Try shortening your pasted source notes."
        : status === 400
        ? "Invalid JSON request body."
        : err?.message || "Unexpected server error.";
    return res.status(status).json({ error: message });
  }
  return next(err);
});

function parsedTitleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return "Source link";
  }
}

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[AI Radio Server] Running at http://localhost:${PORT}`);
  });
}

startServer();
