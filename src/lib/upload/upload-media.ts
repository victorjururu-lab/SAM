"use client";

import {
  connectGoogleDriveWithPopup,
  samFetch,
} from "@/lib/firebase/client";
import { isGuestModeActive } from "@/lib/storage/guest-storage";
import {
  compressImageInBrowser,
  deleteLocalMediaByUrl,
  getLocalMediaRecord,
  LOCAL_MEDIA_PREFIX,
  saveLocalMediaBlob,
} from "@/lib/storage/local-media-store";
import {
  getCompressImagesEnabled,
  getMediaStorageMode,
  getValidGoogleDriveToken,
  uploadFileToGoogleDrive,
} from "@/lib/storage/google-drive-storage";
import type { SamWorkspaceSnapshot } from "@/types/workspace";

export type SamUploadResult =
  | {
      ok: true;
      url: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      destination: "local-device" | "google-drive" | "firebase-cloud";
      usedBytes?: number;
      limitBytes?: number;
    }
  | { ok: false; error: string; quotaExceeded?: boolean };

async function uploadToGoogleDriveWithReauth(
  file: File,
  onProgress?: (percent: number) => void
): Promise<SamUploadResult> {
  let token = getValidGoogleDriveToken();
  if (!token) {
    const reauth = await connectGoogleDriveWithPopup();
    if (!reauth.ok || !reauth.accessToken) {
      return {
        ok: false,
        error:
          reauth.error ||
          "Sessão do Google Drive expirada. Reconecte em Cofres → Arquivos.",
      };
    }
    token = reauth.accessToken;
  }

  try {
    const uploaded = await uploadFileToGoogleDrive(file, token, onProgress);
    return {
      ok: true,
      url: uploaded.url,
      fileName: uploaded.fileName,
      mimeType: uploaded.mimeType,
      sizeBytes: uploaded.sizeBytes,
      destination: "google-drive",
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "DRIVE_TOKEN_EXPIRED") {
      const reauth = await connectGoogleDriveWithPopup();
      if (reauth.ok && reauth.accessToken) {
        try {
          const retried = await uploadFileToGoogleDrive(
            file,
            reauth.accessToken,
            onProgress
          );
          return {
            ok: true,
            url: retried.url,
            fileName: retried.fileName,
            mimeType: retried.mimeType,
            sizeBytes: retried.sizeBytes,
            destination: "google-drive",
          };
        } catch (retryErr) {
          return {
            ok: false,
            error:
              retryErr instanceof Error
                ? retryErr.message
                : "Falha ao enviar para o Google Drive.",
          };
        }
      }
    }
    return {
      ok: false,
      error: msg || "Não foi possível enviar o arquivo para o seu Google Drive.",
    };
  }
}

async function uploadToFirebaseCloud(file: File): Promise<SamUploadResult> {
  const form = new FormData();
  form.append("file", file);
  try {
    const res = await samFetch("/api/import-export", {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
      };
      return {
        ok: false,
        error: errBody.error || "Não foi possível enviar este arquivo.",
        quotaExceeded:
          errBody.code === "FIREBASE_QUOTA_EXCEEDED" ||
          errBody.code === "FIREBASE_GLOBAL_QUOTA_EXCEEDED",
      };
    }
    const data = (await res.json()) as {
      url: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      usedBytes?: number;
      limitBytes?: number;
    };
    return { ok: true, ...data, destination: "firebase-cloud" };
  } catch {
    return { ok: false, error: "Falha de conexão ao enviar o arquivo." };
  }
}

export async function uploadSamFile(
  rawFile: File,
  opts?: { onProgress?: (percent: number) => void }
): Promise<SamUploadResult> {
  // 1. Compressão automática inteligente de fotos (ex: 5 MB -> ~200 KB)
  const file = getCompressImagesEnabled()
    ? await compressImageInBrowser(rawFile)
    : rawFile;

  const isGuest = isGuestModeActive();
  const preferredMode = getMediaStorageMode();
  const validDriveToken = getValidGoogleDriveToken();

  // 2. Google Drive pessoal (permitido tanto para Convidados quanto para usuários logados — 15 GB grátis, $0 Firebase!)
  const shouldUseDrive =
    preferredMode === "GOOGLE_DRIVE" ||
    (preferredMode === "AUTO" && Boolean(validDriveToken));

  if (shouldUseDrive) {
    return uploadToGoogleDriveWithReauth(file, opts?.onProgress);
  }

  // 3. Convidados (sem Google Drive) OU quem escolheu "Somente neste aparelho":
  //    salva 100% no IndexedDB binário local (até o máximo livre no aparelho) — NUNCA consome o Firebase Storage!
  if (isGuest || preferredMode === "LOCAL_DEVICE") {
    try {
      const saved = await saveLocalMediaBlob(
        file,
        file.name,
        file.type || "application/octet-stream"
      );
      return {
        ok: true,
        url: saved.url,
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        sizeBytes: saved.sizeBytes,
        destination: "local-device",
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Não foi possível salvar o arquivo neste aparelho.",
      };
    }
  }

  // 4. Usuário logado na Nuvem do SAM (Firebase Storage — limite de 500 MB por usuário)
  return uploadToFirebaseCloud(file);
}

/** Coleta todas as URLs locais (`sam-local-media://`) usadas em todos os cofres */
export function collectLocalMediaUrlsFromSnapshots(
  snapshots: Array<
    Pick<SamWorkspaceSnapshot, "pages" | "blocks" | "canvases" | "cellValues">
  >
): string[] {
  const found = new Set<string>();
  const addIfLocal = (val?: string | null) => {
    if (val && val.startsWith(LOCAL_MEDIA_PREFIX)) found.add(val);
  };

  for (const snap of snapshots) {
    for (const p of snap.pages ?? []) addIfLocal(p.coverValue);
    for (const b of snap.blocks ?? []) addIfLocal(b.props?.url);
    for (const board of Object.values(snap.canvases ?? {})) {
      for (const node of board?.nodes ?? []) addIfLocal(node.url);
    }
    for (const row of Object.values(snap.cellValues ?? {})) {
      for (const cell of Object.values(row ?? {})) {
        for (const f of cell?.files ?? []) addIfLocal(f.url);
      }
    }
  }

  return Array.from(found);
}

export async function deleteLocalMediaUrls(urls: string[]): Promise<void> {
  const unique = Array.from(new Set(urls));
  for (const url of unique) {
    await deleteLocalMediaByUrl(url).catch(() => {});
  }
}

/**
 * Sincroniza automaticamente todos os arquivos já enviados localmente (`sam-local-media://`)
 * para o Google Drive pessoal do usuário ou para a Nuvem do SAM (Firebase, até 500 MB).
 * Os blobs locais NÃO são apagados aqui — o chamador deve chamar `deleteLocalMediaUrls`
 * somente após substituir e salvar os novos links nos cofres (evitando perda em caso de queda).
 */
export async function syncLocalMediaUrlsToCloud(params: {
  localUrls: string[];
  target: "GOOGLE_DRIVE" | "FIREBASE_CLOUD";
  onProgress?: (done: number, total: number) => void;
}): Promise<{
  urlMap: Record<string, string>;
  syncedLocalUrls: string[];
  synced: number;
  failed: number;
  quotaExceeded: boolean;
  lastError: string | null;
}> {
  const { localUrls, target, onProgress } = params;
  const uniqueUrls = Array.from(new Set(localUrls));
  const urlMap: Record<string, string> = {};
  const syncedLocalUrls: string[] = [];
  let synced = 0;
  let failed = 0;
  let quotaExceeded = false;
  let lastError: string | null = null;

  for (let i = 0; i < uniqueUrls.length; i++) {
    const localUrl = uniqueUrls[i];
    onProgress?.(i, uniqueUrls.length);

    const rec = await getLocalMediaRecord(localUrl);
    if (!rec?.blob) {
      failed++;
      continue;
    }

    const file = new File([rec.blob], rec.fileName || "arquivo", {
      type: rec.mimeType || rec.blob.type || "application/octet-stream",
    });

    const uploadRes =
      target === "GOOGLE_DRIVE"
        ? await uploadToGoogleDriveWithReauth(file)
        : await uploadToFirebaseCloud(file);

    if (uploadRes.ok) {
      urlMap[localUrl] = uploadRes.url;
      syncedLocalUrls.push(localUrl);
      synced++;
    } else {
      failed++;
      lastError = uploadRes.error;
      if (uploadRes.quotaExceeded) {
        quotaExceeded = true;
        break; // Atingiu 500 MB no Firebase — interrompe para não repetir erros
      }
    }
  }

  onProgress?.(uniqueUrls.length, uniqueUrls.length);
  return { urlMap, syncedLocalUrls, synced, failed, quotaExceeded, lastError };
}

export function inferBlockTypeForFile(
  file: File
): "IMAGE" | "PDF_EMBED" | "AUDIO" | "VIDEO" | "FILE_ATTACHMENT" {
  const mime = (file.type || "").toLowerCase();
  const name = file.name.toLowerCase();
  if (mime.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg)$/.test(name)) {
    return "IMAGE";
  }
  if (mime === "application/pdf" || name.endsWith(".pdf")) {
    return "PDF_EMBED";
  }
  if (mime.startsWith("audio/") || /\.(mp3|wav|ogg|m4a)$/.test(name)) {
    return "AUDIO";
  }
  if (mime.startsWith("video/") || /\.(mp4|webm|mov)$/.test(name)) {
    return "VIDEO";
  }
  return "FILE_ATTACHMENT";
}
