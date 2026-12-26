import type { AudioAsset } from "./types";

const DB_NAME = "ai_talk_radio_audio_cache";
const STORE_NAME = "wav_blobs";
const COVER_STORE_NAME = "cover_art";
const MIC_CLIP_STORE_NAME = "mic_clips";
const DB_VERSION = 3;

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(COVER_STORE_NAME)) {
        db.createObjectStore(COVER_STORE_NAME);
      }
      if (!db.objectStoreNames.contains(MIC_CLIP_STORE_NAME)) {
        db.createObjectStore(MIC_CLIP_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function cacheEpisodeAudio(episodeId: string, asset: AudioAsset): Promise<void> {
  if (typeof indexedDB === "undefined" || !episodeId || (!asset.blob && !asset.base64)) return;
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(asset, episodeId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn("Could not cache episode audio locally:", err);
  }
}

export async function getCachedEpisodeAudio(episodeId: string): Promise<AudioAsset | null> {
  if (typeof indexedDB === "undefined" || !episodeId) return null;
  try {
    const db = await openCacheDb();
    const result = await new Promise<AudioAsset | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(episodeId);
      req.onsuccess = () => resolve((req.result as AudioAsset | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function removeCachedEpisodeAudio(episodeId: string): Promise<void> {
  if (typeof indexedDB === "undefined" || !episodeId) return;
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const stores = [STORE_NAME, COVER_STORE_NAME, MIC_CLIP_STORE_NAME].filter((s) =>
        db.objectStoreNames.contains(s)
      );
      const tx = db.transaction(stores, "readwrite");
      tx.objectStore(STORE_NAME).delete(episodeId);
      if (db.objectStoreNames.contains(COVER_STORE_NAME)) {
        tx.objectStore(COVER_STORE_NAME).delete(episodeId);
      }
      if (db.objectStoreNames.contains(MIC_CLIP_STORE_NAME)) {
        tx.objectStore(MIC_CLIP_STORE_NAME).delete(episodeId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal cache cleanup
  }
}

export async function cacheEpisodeCover(episodeId: string, blob: Blob): Promise<void> {
  if (typeof indexedDB === "undefined" || !episodeId || !blob?.size) return;
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(COVER_STORE_NAME, "readwrite");
      tx.objectStore(COVER_STORE_NAME).put(blob, episodeId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn("Could not cache episode cover locally:", err);
  }
}

export async function getCachedEpisodeCover(episodeId: string): Promise<Blob | null> {
  if (typeof indexedDB === "undefined" || !episodeId) return null;
  try {
    const db = await openCacheDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(COVER_STORE_NAME, "readonly");
      const req = tx.objectStore(COVER_STORE_NAME).get(episodeId);
      req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function cacheMicClip(episodeId: string, blob: Blob): Promise<void> {
  if (typeof indexedDB === "undefined" || !episodeId || !blob?.size) return;
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MIC_CLIP_STORE_NAME, "readwrite");
      tx.objectStore(MIC_CLIP_STORE_NAME).put(blob, episodeId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn("Could not cache mic clip locally:", err);
  }
}

export async function getCachedMicClip(episodeId: string): Promise<Blob | null> {
  if (typeof indexedDB === "undefined" || !episodeId) return null;
  try {
    const db = await openCacheDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(MIC_CLIP_STORE_NAME, "readonly");
      const req = tx.objectStore(MIC_CLIP_STORE_NAME).get(episodeId);
      req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function listCachedEpisodeIds(): Promise<Set<string>> {
  if (typeof indexedDB === "undefined") return new Set();
  try {
    const db = await openCacheDb();
    const keys = await new Promise<string[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () => resolve((req.result || []).map((k) => String(k)));
      req.onerror = () => reject(req.error);
    });
    db.close();
    return new Set(keys);
  } catch {
    return new Set();
  }
}

export function base64ToBlob(base64: string, mimeType = "audio/wav"): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function audioAssetToBlob(asset: AudioAsset | null | undefined): Blob | null {
  if (!asset) return null;
  if (asset.blob instanceof Blob && asset.blob.size > 0) return asset.blob;
  if (asset.base64) return base64ToBlob(asset.base64, asset.mimeType || "audio/wav");
  return null;
}
