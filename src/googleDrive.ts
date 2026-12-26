/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { sanitizeFileName, type Episode } from "./types";

const DRIVE_FOLDER_NAME = "AI Talk Radio Shows";
const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3/files";

export class DriveAuthError extends Error {
  constructor(message = "Google Drive authorization expired. Please reconnect and try again.") {
    super(message);
    this.name = "DriveAuthError";
  }
}

export interface DriveExportResult {
  driveFileId: string;
  driveFileUrl: string;
  fileName: string;
}

async function parseDriveError(res: Response, fallback: string): Promise<Error> {
  if (res.status === 401) {
    return new DriveAuthError();
  }
  try {
    const data = await res.json();
    const msg = data?.error?.message || fallback;
    return new Error(msg);
  } catch {
    return new Error(`${fallback} (HTTP ${res.status})`);
  }
}

async function findOrCreateFolder(accessToken: string): Promise<string> {
  const escaped = DRIVE_FOLDER_NAME.replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name='${escaped}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await fetch(`${DRIVE_API_BASE}?q=${q}&fields=files(id,name)&pageSize=5`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!searchRes.ok) {
    throw await parseDriveError(searchRes, "Could not access Google Drive folder.");
  }

  const searchData = await searchRes.json();
  if (Array.isArray(searchData.files) && searchData.files[0]?.id) {
    return String(searchData.files[0].id);
  }

  const createRes = await fetch(`${DRIVE_API_BASE}?fields=id,name`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
    }),
  });

  if (!createRes.ok) {
    throw await parseDriveError(createRes, "Could not create folder in Google Drive.");
  }

  const created = await createRes.json();
  if (!created?.id) {
    throw new Error("Google Drive did not return a folder ID.");
  }
  return String(created.id);
}

/**
 * Upload the final rendered episode WAV file to the user's Google Drive
 * inside "AI Talk Radio Shows" using a client-side OAuth Bearer token.
 */
export async function uploadEpisodeToGoogleDrive(params: {
  accessToken: string;
  episode: Episode;
  audioBlob: Blob;
}): Promise<DriveExportResult> {
  const { accessToken, episode, audioBlob } = params;
  const folderId = await findOrCreateFolder(accessToken);

  const fileName = `${sanitizeFileName(episode.title || "ai_talk_radio")}.wav`;
  const metadata = {
    name: fileName,
    mimeType: "audio/wav",
    parents: [folderId],
    description: `AI Talk Radio episode: ${episode.title}${episode.subject ? ` — ${episode.subject.slice(0, 200)}` : ""}`,
  };

  const boundary = `ai_radio_${Date.now().toString(36)}`;
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const body = new Blob(
    [
      delimiter,
      "Content-Type: application/json; charset=UTF-8\r\n\r\n",
      JSON.stringify(metadata),
      delimiter,
      "Content-Type: audio/wav\r\n\r\n",
      audioBlob,
      closeDelimiter,
    ],
    { type: `multipart/related; boundary=${boundary}` }
  );

  const uploadRes = await fetch(
    `${DRIVE_UPLOAD_BASE}?uploadType=multipart&fields=id,name,webViewLink,webContentLink`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  if (!uploadRes.ok) {
    throw await parseDriveError(uploadRes, "Could not upload WAV audio to Google Drive.");
  }

  const uploaded = await uploadRes.json();
  const driveFileId = String(uploaded.id || "");
  const driveFileUrl = String(
    uploaded.webViewLink ||
      uploaded.webContentLink ||
      (driveFileId ? `https://drive.google.com/file/d/${driveFileId}/view` : "")
  );

  if (!driveFileId || !driveFileUrl) {
    throw new Error("Google Drive upload succeeded, but no file link was returned.");
  }

  return {
    driveFileId,
    driveFileUrl,
    fileName: String(uploaded.name || fileName),
  };
}
