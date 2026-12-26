# AI Talk Radio

An interactive, full-stack AI broadcast studio that turns topics, notes, PDFs, and web links into grounded, dual-voice (or solo) talk radio episodes—with live listener participation, a fullscreen broadcast teleprompter, offline neural voices, ambient bed mastering, cloud cover art sync, and one-click export to Cloud Storage or Google Drive.

---

## Product Overview

**AI Talk Radio** is designed for creators, teams, researchers, and curious listeners who want to produce and participate in personalized audio shows in minutes without a recording studio or editing suite.

- **Turn any source into a radio show**: Enter a topic, paste source text, upload a `.txt`/`.md`/`.csv`/`.json`/`.pdf` document, or drop a web URL to generate a grounded script with extracted citations.
- **Direct the cast and format**: Run a solo briefing or dual-host conversation with custom host names, personas, show tones (`Deep Dive`, `Debate`, `Briefing`, `Banter`), lengths (`Brief` ~1 min, `Standard` ~2 min, `Deep Dive` ~4 min), and expressive vocal reactions.
- **Jump in as a live co-host**: Enable **User Participation Mode** to have the AI reserve listener turns with full scripts, cue prompts, and talking points—then record the entire live broadcast in a single take with automatic host ducking, chimes, and optional AI host reaction follow-ups.
- **Produce, store, and share**: Synthesize studio audio using cloud Gemini TTS or downloadable offline neural voice packs, master ambient beds directly into exported WAV files, generate AI cover art synced to the cloud, and publish or share shows via deep links, Cloud Storage, or Google Drive.

---

## Core Features

### Multi-View Broadcast Workflow
- **Start Page (`StartPage.tsx`)**: Quick setup screen where users can enter names, companies, source links, and notes—or apply a template—to pre-populate the studio immediately (skippable anytime).
- **Studio Workspace (`App.tsx`, `StudioPlayer.tsx`, `TranscriptPane.tsx`, `LibraryPanel.tsx`)**: Dense desktop split console plus tabbed mobile layout with a persistent mini-player. Includes a live composer, waveform/player controls, interactive transcript, and episode library.
- **Config Page (`ConfigPage.tsx`)**: Centralized settings for listener profile, console theme (`dark-obsidian` or `neon-cyber`), default voices, host personas, TTS engine selection, participation defaults, and reusable show templates.
- **Shows Gallery (`ShowsPage.tsx`)**: Browse private history and public shared episodes, open deep-linked shows, remix episodes, and jump straight to final rendered **Cloud Storage** and **Google Drive** links.

### Script Generation, Grounding & Editing
- **Grounded Sources**: Supports pasted notes (up to 4,000 chars), web URLs (with citations), and document uploads including PDFs extracted server-side.
- **Interactive Transcript Editor**: Click any segment to jump to that point in playback, edit segment copy directly, regenerate an individual turn, or append follow-up turns before rebuilding audio.
- **Multi-Format Export**: Download episode transcripts as `.txt`, `.md`, or time-coded `.srt` subtitles.

### Dual Audio Engines
- **Cloud Studio TTS (Gemini)**: Uses `gemini-3.8-flash-tts` on the server to synthesize expressive multi-speaker or solo WAV audio. Cloud voice options: `Kore` (Analytical), `Puck` (Energetic), `Fenrir` (Narrative), `Aoede` (Playful), `Charon` (Deep), and `Zephyr` (Warm).
- **Offline Local Neural TTS (`localTts.ts`, `VoicePacksModal.tsx`)**: Browser-based Piper/VITS synthesis powered by `@diffusionstudio/vits-web` and `onnxruntime-web`, cached in the browser after one-time download (~63 MB each):
  - **Claire** (`en_US-hfc_female-medium`) — Clear studio anchor
  - **Amy** (`en_US-amy-medium`) — Warm conversational host
  - **Ryan** (`en_US-ryan-medium`) — Crisp broadcast lead
  - **Joe** (`en_US-joe-medium`) — Relaxed thoughtful co-host

### User Participation Mode & Live Take Recording
- **Reserved Listener Spaces**: When enabled during generation, the script inserts listener turns (`light`, `balanced`, or `heavy` density) complete with a suggested script, cue prompt, and up to 4 idea bullets.
- **Host-Only Synthesis & Auto-Pause**: Listener turns are skipped during AI TTS synthesis so host segments play smoothly and auto-pause on exact toss-the-mic boundaries.
- **One-Take Live Broadcast Mixer (`liveMixer.ts`, `LiveSessionBar.tsx`)**:
  - Uses a singleton shared Web Audio graph (`audioGraph.ts`).
  - Records a continuous **22,050 Hz, 16-bit mono PCM WAV** master take plus an isolated **16,000 Hz** mic clip cached in IndexedDB.
  - Provides real-time RMS VU metering, automatic host ducking, and enter/exit cue chimes.
  - Press **`M`** (or click **Jump In / Hand Back to Hosts**) to take the floor at any time.
  - **Zero mic-to-speakers monitoring** to prevent acoustic feedback loops.
- **Post-Take AI Follow-Up**: Optionally transcribe your isolated mic clip (`POST /api/transcribe-turn`), edit the transcript, and append a tailored AI host reaction (`POST /api/host-reaction`).

### Fullscreen & Floating Teleprompter (`TeleprompterModal.tsx`)
- Stage-ready fullscreen teleprompter with `A-` / `A+` font scaling, horizontal mirror toggle (for beamsplitter rigs), highlighted amber listener cues, up-next segment previews, and live mic/Jump-In controls.
- Supports **Document Picture-in-Picture** as a progressive enhancement on compatible browsers, with a floating corner mini-prompter fallback (no `window.open` popups).

### Ambient Beds & Offline WAV Mastering (`ambientBed.ts`, `audioMixer.ts`)
- Client-side procedural Web Audio beds requiring zero external audio assets: `Off`, `Warm Pad`, `Night Rain`, and `Soft Pulse`.
- Live playback bed controls plus an **Include Ambient in Export** toggle that renders the selected ambient bed into final exported WAV files via `OfflineAudioContext` with a `0.8s` fade-in, `1.4s` fade-out, soft-clip limiting, and 16-bit mono PCM WAV encoding.
- Applied seamlessly across **Download WAV**, **Export to Cloud**, and **Export to Google Drive**.

### AI Cover Art & Cloud Sync
- Generates episode artwork via `gemini-3.1-flash-lite-image` (`POST /api/generate-cover`).
- Caches artwork locally in IndexedDB and uploads to Firebase Storage (`episodes/{uid}/{episodeId}/cover.{ext}`), syncing `coverArtUrl` to Firestore so covers appear across devices in the Shows Gallery, Studio Player, and mobile mini-player.

### Reusable Show Templates & Presets
- Includes 3 built-in starter templates (`Morning Tech Brief`, `Live Call-In Roundtable`, `Strategy Deep Dive`).
- Users can save, apply, and delete up to 20 custom templates capturing subject, URL, host count, names, personas, voices, length, tone, ambient bed, expressive reactions, participation mode, and cue density.
- Stored locally in `localStorage` (`ai_radio_templates`) and synced to Firestore under `/users/{userId}/templates/{templateId}` when signed in.

### Cloud Export, Google Drive & Sharing
- **Firebase Cloud Storage Export**: Uploads final rendered WAV masters to `episodes/{uid}/{episodeId}/rendered.wav` and persists `renderedAudioUrl`.
- **Google Drive Export (`googleDrive.ts`)**: Uses client-side OAuth (`https://www.googleapis.com/auth/drive.file`) to find or create the `"AI Talk Radio Shows"` folder and upload the rendered WAV via multipart upload, saving `driveFileId` and `driveFileUrl` to the episode document.
- **Visibility & Deep Links**: Episodes default to `private` and can be toggled to `shared` for discovery in the public Shows Gallery and direct link sharing.

### Keyboard Shortcuts
| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `ArrowLeft` / `ArrowRight` | Skip backward / forward |
| `[` / `]` | Previous / Next transcript segment |
| `M` | Jump In / Hand Back to Hosts (during live session) |
| `Esc` | Close active modal / teleprompter |

---

## Architecture & Tech Stack

- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS 4 (`@tailwindcss/vite`), `lucide-react`, `motion`
- **Audio & Media**: Web Audio API (`AudioContext`, `OfflineAudioContext`, singleton graph), procedural ambient synthesizer, `@diffusionstudio/vits-web` + `onnxruntime-web` for local TTS, IndexedDB (`ai_talk_radio_audio_cache`, v3)
- **Backend**: Node.js, Express 4 (`server.ts`, single port `3000` with Vite middleware in dev and static `dist/` serving in production), `dotenv`
- **AI SDK**: `@google/genai` `^2.4.0` (server-side only)
  - Script generation, regeneration, follow-ups, PDF extraction, and host reactions: `gemini-helium`
  - Studio TTS synthesis: `gemini-3.8-flash-tts`
  - Episode cover art generation: `gemini-3.1-flash-lite-image`
  - Live mic clip transcription: `gemini-3.5-transcribe`
- **Cloud & Persistence**: Firebase Auth, Cloud Firestore, Firebase Storage (`firebase` `^13.5.1`), Google Drive REST API v3 (client-side Bearer OAuth)
- **Build & Tooling**: `tsx`, `esbuild`, `eslint`, `@firebase/eslint-plugin-security-rules`

---

## Project Structure

```text
.
├── .env.example                 # Environment variable template (no secrets)
├── README.md                    # Product & technical documentation
├── eslint.config.js             # ESLint config (includes Firestore rules check)
├── firebase-blueprint.json      # Firestore schema blueprint
├── firestore.rules              # Security rules for users, templates, episodes
├── index.html                   # App HTML entry point
├── metadata.json                # App metadata and declared capabilities
├── package.json                 # Dependencies and scripts
├── security_spec.md             # Security specification notes
├── server.ts                    # Express API server & Vite dev/prod host (port 3000)
├── tsconfig.json                # TypeScript configuration
├── vite.config.ts               # Vite configuration
└── src/
    ├── App.tsx                  # Main studio orchestrator, routing tabs & state
    ├── ambientBed.ts            # Procedural Web Audio beds & shared graph builder
    ├── audioCache.ts            # IndexedDB v3 cache (WAVs, cover art, mic clips)
    ├── audioGraph.ts            # Singleton shared Web Audio graph & host gain
    ├── audioMixer.ts            # OfflineAudioContext ambient-bed WAV mastering
    ├── firebase.ts              # Firebase Auth, Firestore CRUD & Storage uploads
    ├── googleDrive.ts           # Google Drive v3 multipart upload & folder helper
    ├── index.css                # Tailwind v4 entrypoint & theme styles
    ├── liveMixer.ts             # One-take live broadcast mixer & WAV recorder
    ├── localTts.ts              # Curated offline VITS voice packs & synthesis
    ├── main.tsx                 # React DOM entrypoint
    ├── types.ts                 # Shared TypeScript types, limits & presets
    └── components/
        ├── ConfigPage.tsx       # Studio preferences, engines & template manager
        ├── ErrorBoundary.tsx    # React error boundary fallback
        ├── LibraryPanel.tsx     # Saved & shared episode browser panel
        ├── LiveSessionBar.tsx   # Live recording bar, VU meter & post-take flow
        ├── ShowsPage.tsx        # Completed shows gallery with Cloud/Drive links
        ├── StartPage.tsx        # Quick-start setup & template launcher
        ├── StudioPlayer.tsx     # Audio transport, beds, cover art & export controls
        ├── TeleprompterModal.tsx# Fullscreen / PiP / floating teleprompter
        ├── TranscriptPane.tsx   # Interactive script view, editor & turn actions
        └── VoicePacksModal.tsx  # Download, preview & manage offline voice packs
```

> Note: `firebase-applet-config.json` is generated locally for Firebase initialization and is excluded from version control via `.gitignore`.

---

## API Reference (`server.ts`)

Express runs on port `3000` with a `12mb` JSON body limit (`express.json({ limit: "12mb" })`). All Gemini calls happen server-side using `process.env.GEMINI_API_KEY`.

| Endpoint | Method | Model | Purpose |
| --- | --- | --- | --- |
| `/api/generate` | `POST` | `gemini-helium` | Generates a structured episode script and optional citations. Supports `participationMode`, `listenerCueCount`, `listenerName`, custom host personas, tone, length, and expressive reactions. |
| `/api/regenerate-segment` | `POST` | `gemini-helium` | Rewrites a single transcript segment while keeping episode context and tone consistent. |
| `/api/followup` | `POST` | `gemini-helium` | Generates follow-up dialogue turns to extend an existing episode. |
| `/api/synthesize-audio` | `POST` | `gemini-3.8-flash-tts` | Synthesizes host dialogue segments (skipping listener turns) and returns binary `audio/wav` audio. |
| `/api/extract-source` | `POST` | `gemini-helium` | Extracts readable text from an uploaded PDF (`application/pdf`) for episode grounding. |
| `/api/generate-cover` | `POST` | `gemini-3.1-flash-lite-image` | Generates episode cover art for the studio player and gallery. |
| `/api/transcribe-turn` | `POST` | `gemini-3.5-transcribe` | Transcribes a recorded listener mic clip after a live take. |
| `/api/host-reaction` | `POST` | `gemini-helium` | Generates an optional AI host reaction turn responding to the listener's recorded contribution. |

---

## Data Model, Persistence & Security

### Firestore Collections
Defined in `firebase-blueprint.json` and enforced by `firestore.rules` (default-deny):

- **`/users/{userId}`** — `UserProfile` (`displayName`, `companyName`, `preferredVoice`, `preferredHostsCount`, `preferredTheme`, `updatedAt`). Owner-only read/write; `list` disabled.
- **`/users/{userId}/templates/{templateId}`** — `ShowTemplate` (preset config, host personas, voices, tone, ambient bed, participation defaults, `updatedAt`). Owner-only CRUD.
- **`/episodes/{episodeId}`** — `Episode` (metadata, up to 24 `segments` with optional `role`/`cuePrompt`/`ideaBullets`, up to 10 `citations`, `visibility`, `audioNeedsRebuild`, optional `renderedAudioUrl`, `driveFileId`, `driveFileUrl`, `coverArtUrl`, `participationMode`, timestamps). Publicly readable only when `visibility == 'shared'`; otherwise owner-only.

### Firebase Storage Paths
- `episodes/{uid}/{episodeId}/rendered.wav` — Final exported WAV audio master
- `episodes/{uid}/{episodeId}/cover.{ext}` — Synced episode cover artwork

### Client-Side Storage
- **IndexedDB (`ai_talk_radio_audio_cache`, v3)**:
  - `wav_blobs` — Cached episode WAV audio
  - `cover_art` — Cached cover image blobs
  - `mic_clips` — Isolated live listener mic recordings
- **`localStorage` preferences & cache keys**:
  - Profile & setup: `ai_radio_onboarded`, `ai_radio_userName`, `ai_radio_companyName`, `ai_radio_theme`
  - Hosts & voices: `ai_radio_hostsCount`, `ai_radio_voice`, `ai_radio_voice_secondary`, `ai_radio_hostA_name`, `ai_radio_hostA_persona`, `ai_radio_hostB_name`, `ai_radio_hostB_persona`, `ai_radio_expressive`
  - TTS engine: `ai_radio_tts_engine`, `ai_radio_local_voice_a`, `ai_radio_local_voice_b`
  - Playback & mastering: `ai_radio_speed`, `ai_radio_autoplay_next`, `ai_radio_ambient_bed`, `ai_radio_ambient_vol`, `ai_radio_export_ambient`
  - Participation & templates: `ai_radio_participation`, `ai_radio_listener_cues`, `ai_radio_templates`

### Security Highlights
- **Server-side API key isolation**: `GEMINI_API_KEY` is only ever read inside `server.ts` and never exposed to the browser bundle or UI.
- **Verified-email writes & owner isolation**: Firestore rules require verified email (`request.auth.token.email_verified == true`) for all writes, enforce `ownerId == request.auth.uid`, validate strict field allowlists, ID patterns, URL schemes, and size limits, and restrict updates to explicit action shapes (script edits, visibility toggle, or export/cover links).
- **No base64 media in Firestore**: Audio and cover blobs live in IndexedDB, Firebase Storage, or Google Drive; Firestore stores only validated HTTPS URLs and metadata.
- **In-memory Google Drive OAuth token**: Access tokens for `drive.file` are kept strictly client-side in memory and never stored in Firestore or on the server.
- **Safe live audio monitoring**: The live mixer never routes the microphone input back to speakers.

---

## Environment Variables

See `.env.example` for the template (never commit real secrets):

| Variable | Where Used | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Server (`server.ts`) | Required for Gemini script generation, TTS, PDF extraction, cover art, transcription, and host reactions. |
| `APP_URL` | Runtime / links | Hosted application base URL used for self-referential links and OAuth context. |
| `NODE_ENV` | Server (`server.ts`) | Uses Vite middleware when not `"production"`, and serves static assets from `dist/` in production. |

---

## Local Development, Build & Checks

### Prerequisites
- Node.js 20+ and npm
- A valid `GEMINI_API_KEY` in your environment or `.env`
- Firebase project configuration (`firebase-applet-config.json`, gitignored) for cloud Auth, Firestore, and Storage features

### Commands
```bash
# Install dependencies
npm install

# Start full-stack dev server (Express + Vite middleware on http://localhost:3000)
npm run dev

# Build client (dist/) and bundle server (dist/server.cjs)
npm run build

# Run production server
npm start

# Type-check with TypeScript
npm run lint

# Validate Firestore security rules
npx eslint firestore.rules

# Remove build artifacts
npm run clean
```

---

## Known Limitations & Notes
- **Headphones recommended for live takes**: While mic-to-speakers monitoring is disabled, wearing headphones prevents speaker bleed from the AI hosts into your mic clip during one-take recordings.
- **Document Picture-in-Picture**: Supported on Chromium-based desktop browsers; other browsers automatically fall back to the built-in floating corner mini-prompter inside the app.
- **PDF upload size**: Express enforces a `12mb` JSON payload ceiling (`express.json({ limit: "12mb" })`), so large PDFs should be trimmed before base64 upload.
- **Offline voice packs**: First-time download is ~63 MB per voice pack; packs are stored locally in browser storage and do not sync across devices.
- **Google Drive scope**: Uses the narrow `https://www.googleapis.com/auth/drive.file` scope, accessing only files and folders created by AI Talk Radio.
