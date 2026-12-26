import { initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type Auth } from "firebase/auth";
import { getStorage, ref as storageRef, uploadBytesResumable, getDownloadURL, type FirebaseStorage } from "firebase/storage";
import {
  getFirestore,
  doc,
  getDocFromServer,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  onSnapshot,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";
import firebaseConfig from "virtual:firebase-config";
import {
  LIMITS,
  OPTIONAL_ID_PATTERN,
  OPTIONAL_URL_PATTERN,
  type Episode,
  type ScriptSegment,
  type ShowTemplate,
  type UserProfile,
  type VisibilityMode,
} from "./types";

const MISSING_FIREBASE_MSG =
  "Firebase is not configured for this deployment. Add VITE_FIREBASE_* environment variables in your build settings and redeploy.";

const hasRequiredFirebaseConfig = Boolean(
  firebaseConfig?.apiKey?.trim() && firebaseConfig?.projectId?.trim()
);

let app: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;
let storageInstance: FirebaseStorage | null = null;

if (hasRequiredFirebaseConfig) {
  try {
    app = initializeApp(firebaseConfig);
    const firestoreDatabaseId = firebaseConfig.firestoreDatabaseId?.trim();
    dbInstance = firestoreDatabaseId ? getFirestore(app, firestoreDatabaseId) : getFirestore(app);
    authInstance = getAuth(app);
    try {
      storageInstance = getStorage(app);
    } catch (storageErr) {
      console.warn("Firebase Storage initialization skipped:", storageErr);
    }
  } catch (initErr) {
    console.error("Firebase initialization failed:", initErr);
    app = null;
    dbInstance = null;
    authInstance = null;
    storageInstance = null;
  }
} else {
  console.warn(MISSING_FIREBASE_MSG);
}

export const isFirebaseConfigured = Boolean(app && dbInstance && authInstance);
export const db = dbInstance;
export const auth = authInstance;
export const storage = storageInstance;

const googleProvider = new GoogleAuthProvider();
googleProvider.addScope("https://www.googleapis.com/auth/drive.file");
googleProvider.setCustomParameters({ prompt: "select_account" });

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage).
let cachedDriveAccessToken: string | null = null;
if (auth) {
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedDriveAccessToken = null;
    }
  });
}

export function getCachedDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedDriveAccessToken = null;
}

export async function requestDriveAccessToken(forcePrompt = false): Promise<{
  accessToken: string;
  user: NonNullable<Auth["currentUser"]>;
}> {
  if (!auth) throw new Error(MISSING_FIREBASE_MSG);
  if (!forcePrompt && cachedDriveAccessToken && auth.currentUser) {
    return { accessToken: cachedDriveAccessToken, user: auth.currentUser };
  }
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error("Could not obtain Google Drive permission. Please allow access and try again.");
  }
  cachedDriveAccessToken = credential.accessToken;
  return { accessToken: cachedDriveAccessToken, user: result.user };
}

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

export async function signInWithGoogle() {
  if (!auth) throw new Error(MISSING_FIREBASE_MSG);
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    cachedDriveAccessToken = credential.accessToken;
  }
  return result;
}

export async function signOutUser() {
  cachedDriveAccessToken = null;
  if (!auth) return;
  return signOut(auth);
}

function sanitizeSegment(seg: ScriptSegment): ScriptSegment {
  const base: ScriptSegment = {
    speaker: String(seg.speaker || "Alex").trim().slice(0, 40) || "Alex",
    text: String(seg.text || "").trim().slice(0, LIMITS.SEGMENT_TEXT_MAX) || "...",
    voiceName: String(seg.voiceName || "Kore").trim().slice(0, 32) || "Kore",
    mood: String(seg.mood || "upbeat").trim().slice(0, 40) || "upbeat",
    durationSeconds: Math.max(1, Math.min(300, Number(seg.durationSeconds) || 5)),
  };
  if (seg.role === "listener" || seg.role === "host") {
    base.role = seg.role;
  }
  if (typeof seg.cuePrompt === "string" && seg.cuePrompt.trim()) {
    base.cuePrompt = seg.cuePrompt.trim().slice(0, LIMITS.CUE_PROMPT_MAX);
  }
  if (Array.isArray(seg.ideaBullets) && seg.ideaBullets.length > 0) {
    const cleanIdeas = seg.ideaBullets
      .map((item) => String(item || "").trim().slice(0, LIMITS.IDEA_BULLET_MAX))
      .filter(Boolean)
      .slice(0, LIMITS.MAX_IDEA_BULLETS);
    if (cleanIdeas.length > 0) {
      base.ideaBullets = cleanIdeas;
    }
  }
  return base;
}

function sanitizeEpisodePayload(episode: Episode, uid: string) {
  const cleanUrl = episode.sourceUrl.trim().slice(0, LIMITS.SOURCE_URL_MAX);
  const validUrl = OPTIONAL_URL_PATTERN.test(cleanUrl) ? cleanUrl : "";
  const cleanSegments = episode.segments.slice(0, LIMITS.MAX_SEGMENTS).map(sanitizeSegment);
  const cleanCitations = (episode.citations || [])
    .slice(0, LIMITS.MAX_CITATIONS)
    .filter((c) => c?.url && OPTIONAL_URL_PATTERN.test(c.url))
    .map((c) => ({
      url: c.url.trim().slice(0, LIMITS.SOURCE_URL_MAX),
      title: String(c.title || "").trim().slice(0, 200),
    }));

  const safeTotal = Math.max(
    1,
    Math.min(
      3600,
      Math.round(cleanSegments.reduce((acc, s) => acc + s.durationSeconds, 0))
    )
  );

  return {
    id: episode.id,
    ownerId: uid,
    authorName: String(episode.authorName || "Studio Creator").trim().slice(0, LIMITS.DISPLAY_NAME_MAX) || "Studio Creator",
    title: String(episode.title || "Untitled Episode").trim().slice(0, LIMITS.TITLE_MAX) || "Untitled Episode",
    subject: String(episode.subject || "").trim().slice(0, LIMITS.SUBJECT_MAX),
    sourceText: String(episode.sourceText || "").trim().slice(0, LIMITS.SOURCE_TEXT_MAX),
    sourceUrl: validUrl,
    lengthPreset: episode.lengthPreset,
    hostsCount: episode.hostsCount === 1 ? 1 : 2,
    primaryVoice: String(episode.primaryVoice || "Kore").trim().slice(0, 32) || "Kore",
    recipientName: String(episode.recipientName || "").trim().slice(0, LIMITS.DISPLAY_NAME_MAX),
    organizationName: String(episode.organizationName || "").trim().slice(0, LIMITS.COMPANY_NAME_MAX),
    totalDuration: safeTotal,
    segments: cleanSegments,
    citations: cleanCitations,
    visibility: episode.visibility === "shared" ? "shared" : "private",
    audioNeedsRebuild: Boolean(episode.audioNeedsRebuild),
    ...(episode.renderedAudioUrl
      ? {
          renderedAudioUrl: OPTIONAL_URL_PATTERN.test(
            episode.renderedAudioUrl.trim().slice(0, LIMITS.EXPORT_URL_MAX)
          )
            ? episode.renderedAudioUrl.trim().slice(0, LIMITS.EXPORT_URL_MAX)
            : "",
        }
      : {}),
    ...(episode.driveFileId
      ? {
          driveFileId: OPTIONAL_ID_PATTERN.test(episode.driveFileId.trim().slice(0, 128))
            ? episode.driveFileId.trim().slice(0, 128)
            : "",
        }
      : {}),
    ...(episode.driveFileUrl
      ? {
          driveFileUrl: OPTIONAL_URL_PATTERN.test(
            episode.driveFileUrl.trim().slice(0, LIMITS.EXPORT_URL_MAX)
          )
            ? episode.driveFileUrl.trim().slice(0, LIMITS.EXPORT_URL_MAX)
            : "",
        }
      : {}),
    ...(episode.coverArtUrl
      ? {
          coverArtUrl: OPTIONAL_URL_PATTERN.test(
            episode.coverArtUrl.trim().slice(0, LIMITS.EXPORT_URL_MAX)
          )
            ? episode.coverArtUrl.trim().slice(0, LIMITS.EXPORT_URL_MAX)
            : "",
        }
      : {}),
    ...(typeof episode.participationMode === "boolean"
      ? { participationMode: episode.participationMode }
      : {}),
  };
}

export async function loadUserProfile(uid: string): Promise<UserProfile | null> {
  if (!db) return null;
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfile(uid: string, profile: Omit<UserProfile, "updatedAt">): Promise<void> {
  if (!db) throw new Error(MISSING_FIREBASE_MSG);
  const path = `users/${uid}`;
  try {
    await setDoc(doc(db, "users", uid), {
      displayName: String(profile.displayName || "Listener").trim().slice(0, LIMITS.DISPLAY_NAME_MAX) || "Listener",
      companyName: String(profile.companyName || "").trim().slice(0, LIMITS.COMPANY_NAME_MAX),
      preferredVoice: String(profile.preferredVoice || "Kore").trim().slice(0, 32) || "Kore",
      preferredHostsCount: profile.preferredHostsCount === 1 ? 1 : 2,
      preferredTheme: profile.preferredTheme === "neon-cyber" ? "neon-cyber" : "dark-obsidian",
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createEpisodeInCloud(episode: Episode): Promise<void> {
  if (!db || !auth) throw new Error(MISSING_FIREBASE_MSG);
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Sign in to save episodes to your cloud library.");
  const path = `episodes/${episode.id}`;
  try {
    const payload = sanitizeEpisodePayload(episode, uid);
    await setDoc(doc(db, "episodes", episode.id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEpisodeScriptInCloud(
  episode: Episode,
  audioNeedsRebuild: boolean
): Promise<void> {
  if (!db || !auth) return;
  const uid = auth.currentUser?.uid;
  if (!uid || episode.ownerId !== uid) return;
  const path = `episodes/${episode.id}`;
  const cleanSegments = episode.segments.slice(0, LIMITS.MAX_SEGMENTS).map(sanitizeSegment);
  const totalDuration = Math.max(
    1,
    Math.min(3600, Math.round(cleanSegments.reduce((acc, s) => acc + s.durationSeconds, 0)))
  );
  try {
    await updateDoc(doc(db, "episodes", episode.id), {
      title: String(episode.title || "Untitled Episode").trim().slice(0, LIMITS.TITLE_MAX) || "Untitled Episode",
      segments: cleanSegments,
      totalDuration,
      audioNeedsRebuild,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateEpisodeVisibilityInCloud(
  episodeId: string,
  visibility: VisibilityMode
): Promise<void> {
  if (!db) throw new Error(MISSING_FIREBASE_MSG);
  const path = `episodes/${episodeId}`;
  try {
    await updateDoc(doc(db, "episodes", episodeId), {
      visibility,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateEpisodeExportLinksInCloud(
  episodeId: string,
  links: {
    renderedAudioUrl?: string;
    driveFileId?: string;
    driveFileUrl?: string;
    coverArtUrl?: string;
  }
): Promise<void> {
  if (!db) throw new Error(MISSING_FIREBASE_MSG);
  const path = `episodes/${episodeId}`;
  const patch: Record<string, any> = { updatedAt: serverTimestamp() };
  if (typeof links.renderedAudioUrl === "string") {
    const clean = links.renderedAudioUrl.trim().slice(0, LIMITS.EXPORT_URL_MAX);
    patch.renderedAudioUrl = OPTIONAL_URL_PATTERN.test(clean) ? clean : "";
  }
  if (typeof links.driveFileId === "string") {
    const clean = links.driveFileId.trim().slice(0, 128);
    patch.driveFileId = OPTIONAL_ID_PATTERN.test(clean) ? clean : "";
  }
  if (typeof links.driveFileUrl === "string") {
    const clean = links.driveFileUrl.trim().slice(0, LIMITS.EXPORT_URL_MAX);
    patch.driveFileUrl = OPTIONAL_URL_PATTERN.test(clean) ? clean : "";
  }
  if (typeof links.coverArtUrl === "string") {
    const clean = links.coverArtUrl.trim().slice(0, LIMITS.EXPORT_URL_MAX);
    patch.coverArtUrl = OPTIONAL_URL_PATTERN.test(clean) ? clean : "";
  }
  try {
    await updateDoc(doc(db, "episodes", episodeId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function uploadEpisodeAudioToCloudStorage(params: {
  uid: string;
  episodeId: string;
  audioBlob: Blob;
  onProgress?: (pct: number) => void;
}): Promise<string> {
  if (!storage) throw new Error(MISSING_FIREBASE_MSG);
  const { uid, episodeId, audioBlob, onProgress } = params;
  const safeUid = uid.replace(/[^a-zA-Z0-9_\-]/g, "");
  const safeEpisodeId = episodeId.replace(/[^a-zA-Z0-9_\-]/g, "");
  const fileRef = storageRef(storage, `episodes/${safeUid}/${safeEpisodeId}/rendered.wav`);

  return new Promise<string>((resolve, reject) => {
    const task = uploadBytesResumable(fileRef, audioBlob, {
      contentType: "audio/wav",
      cacheControl: "public, max-age=3600",
    });

    task.on(
      "state_changed",
      (snapshot) => {
        if (snapshot.totalBytes > 0 && onProgress) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (error) => {
        reject(error);
      },
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve(url);
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

export async function uploadEpisodeCoverToCloudStorage(params: {
  uid: string;
  episodeId: string;
  coverBlob: Blob;
}): Promise<string> {
  if (!storage) throw new Error(MISSING_FIREBASE_MSG);
  const { uid, episodeId, coverBlob } = params;
  const safeUid = uid.replace(/[^a-zA-Z0-9_\-]/g, "");
  const safeEpisodeId = episodeId.replace(/[^a-zA-Z0-9_\-]/g, "");
  const mime = (coverBlob.type || "image/png").toLowerCase();
  const ext = mime.includes("jpeg") || mime.includes("jpg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
  const fileRef = storageRef(storage, `episodes/${safeUid}/${safeEpisodeId}/cover.${ext}`);

  return new Promise<string>((resolve, reject) => {
    const task = uploadBytesResumable(fileRef, coverBlob, {
      contentType: mime.startsWith("image/") ? mime : "image/png",
      cacheControl: "public, max-age=86400",
    });

    task.on(
      "state_changed",
      undefined,
      (error) => reject(error),
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve(url);
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

export async function saveShowTemplateInCloud(
  uid: string,
  template: ShowTemplate
): Promise<void> {
  if (!db) throw new Error(MISSING_FIREBASE_MSG);
  const safeId = template.id.replace(/[^a-zA-Z0-9_\-]/g, "").slice(0, 128) || `tpl-${Date.now()}`;
  const cleanUrl = template.sourceUrl.trim().slice(0, LIMITS.SOURCE_URL_MAX);
  const path = `users/${uid}/templates/${safeId}`;
  try {
    await setDoc(doc(db, "users", uid, "templates", safeId), {
      id: safeId,
      name: template.name.trim().slice(0, LIMITS.TEMPLATE_NAME_MAX) || "Untitled Template",
      subject: template.subject.trim().slice(0, LIMITS.SUBJECT_MAX),
      sourceUrl: OPTIONAL_URL_PATTERN.test(cleanUrl) ? cleanUrl : "",
      hostsCount: template.hostsCount === 1 ? 1 : 2,
      hostAName: template.hostAName.trim().slice(0, 40) || "Alex",
      hostAPersona: template.hostAPersona.trim().slice(0, 240),
      hostBName: template.hostBName.trim().slice(0, 40),
      hostBPersona: template.hostBPersona.trim().slice(0, 240),
      primaryVoice: template.primaryVoice.trim().slice(0, 32) || "Kore",
      secondaryVoice: template.secondaryVoice.trim().slice(0, 32) || "Puck",
      lengthPreset: template.lengthPreset,
      tone: template.tone,
      ambientBed: template.ambientBed,
      expressiveReactions: Boolean(template.expressiveReactions),
      participationMode: Boolean(template.participationMode),
      listenerCueCount: template.listenerCueCount,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteShowTemplateInCloud(uid: string, templateId: string): Promise<void> {
  if (!db) return;
  const path = `users/${uid}/templates/${templateId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "templates", templateId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToShowTemplates(
  uid: string,
  onData: (templates: ShowTemplate[]) => void
): Unsubscribe {
  if (!db) return () => {};
  const q = query(
    collection(db, "users", uid, "templates"),
    orderBy("updatedAt", "desc"),
    limit(LIMITS.MAX_TEMPLATES)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as ShowTemplate));
    },
    (error) => {
      console.warn("Could not subscribe to show templates:", error);
    }
  );
}

export async function deleteEpisodeInCloud(episodeId: string): Promise<void> {
  if (!db) throw new Error(MISSING_FIREBASE_MSG);
  const path = `episodes/${episodeId}`;
  try {
    await deleteDoc(doc(db, "episodes", episodeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToMyEpisodes(
  uid: string,
  onData: (episodes: Episode[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!db) return () => {};
  const path = "episodes";
  const q = query(
    collection(db, path),
    where("ownerId", "==", uid),
    orderBy("updatedAt", "desc"),
    limit(40)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as Episode));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function fetchSharedEpisodes(): Promise<Episode[]> {
  if (!db) return [];
  const path = "episodes";
  try {
    const q = query(
      collection(db, path),
      where("visibility", "==", "shared"),
      orderBy("updatedAt", "desc"),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Episode);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getEpisodeById(episodeId: string): Promise<Episode | null> {
  if (!db) return null;
  if (!/^[a-zA-Z0-9_\-]+$/.test(episodeId) || episodeId.length > 128) return null;
  const path = `episodes/${episodeId}`;
  try {
    const snap = await getDoc(doc(db, "episodes", episodeId));
    if (!snap.exists()) return null;
    return snap.data() as Episode;
  } catch (error) {
    console.warn("Could not load shared episode:", path, error);
    return null;
  }
}
