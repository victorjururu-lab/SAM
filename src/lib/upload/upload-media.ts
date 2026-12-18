"use client";

import {
  connectGoogleDriveWithPopup,
  samFetch,
} from "@/lib/firebase/client";
import { isGuestModeActive } from "@/lib/storage/guest-storage";
import {
  compressImageInBrowser,
  saveLocalMediaBlob,
} from "@/lib/storage/local-media-store";
import {
  getCompressImagesEnabled,
  getMediaStorageMode,
  getValidGoogleDriveToken,
  uploadFileToGoogleDrive,
} from "@/lib/storage/google-drive-storage";

const MAX_LOCAL_FILE_BYTES = 50 * 1024 * 1024; // 50 MB no IndexedDB do aparelho
const MAX_DRIVE_FILE_BYTES = 50 * 1024 * 1024; // 50 MB no Google Drive do usuário

export type SamUploadResult =
  | {
      ok: true;
      url: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      destination: "local-device" | "google-drive" | "firebase-cloud";
    }
  | { ok: false; error: string };

export async function uploadSamFile(rawFile: File): Promise<SamUploadResult> {
  // 1. Compressão automática inteligente de fotos (ex: 5 MB -> ~200 KB)
  const file = getCompressImagesEnabled()
    ? await compressImageInBrowser(rawFile)
    : rawFile;

  const isGuest = isGuestModeActive();
  const preferredMode = getMediaStorageMode();

  // 2. Modo Convidado OU usuário escolheu salvar no próprio aparelho (IndexedDB binário — $0 nuvem!)
  if (isGuest || preferredMode === "LOCAL_DEVICE") {
    if (file.size > MAX_LOCAL_FILE_BYTES) {
      return {
        ok: false,
        error: "Arquivo muito grande para salvar no navegador (limite de 50 MB por arquivo).",
      };
    }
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

  // 3. Google Drive pessoal do usuário (15 GB grátis da conta Google dele — $0 no Firebase Storage!)
  const validDriveToken = getValidGoogleDriveToken();
  const shouldUseDrive =
    preferredMode === "GOOGLE_DRIVE" ||
    (preferredMode === "AUTO" && Boolean(validDriveToken));

  if (shouldUseDrive) {
    if (file.size > MAX_DRIVE_FILE_BYTES) {
      return {
        ok: false,
        error: "Arquivo muito grande (limite de 50 MB por upload no Google Drive).",
      };
    }

    let token = validDriveToken;
    if (!token) {
      const reauth = await connectGoogleDriveWithPopup();
      if (!reauth.ok || !reauth.accessToken) {
        return {
          ok: false,
          error:
            reauth.error ||
            "Sessão do Google Drive expirada. Reconecte em Cofres → Armazenamento.",
        };
      }
      token = reauth.accessToken;
    }

    try {
      const uploaded = await uploadFileToGoogleDrive(file, token);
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
            const retried = await uploadFileToGoogleDrive(file, reauth.accessToken);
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

  // 4. Nuvem do SAM (Firebase Storage ou Disco X: local)
  const form = new FormData();
  form.append("file", file);
  try {
    const res = await samFetch("/api/import-export", {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        error: errBody.error || "Não foi possível enviar este arquivo.",
      };
    }
    const data = (await res.json()) as {
      url: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
    };
    return { ok: true, ...data, destination: "firebase-cloud" };
  } catch {
    return { ok: false, error: "Falha de conexão ao enviar o arquivo." };
  }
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
