"use client";

export type SamMediaStorageMode =
  | "AUTO"
  | "GOOGLE_DRIVE"
  | "LOCAL_DEVICE"
  | "FIREBASE_CLOUD";

const STORAGE_MODE_KEY = "sam_media_storage_mode_v1";
const COMPRESS_IMAGES_KEY = "sam_media_compress_images_v1";
const DRIVE_TOKEN_KEY = "sam_gdrive_token_v1";
const DRIVE_FOLDER_ID_KEY = "sam_gdrive_folder_id_v1";

interface StoredDriveToken {
  accessToken: string;
  expiresAt: number;
  email?: string | null;
}

export function getMediaStorageMode(): SamMediaStorageMode {
  if (typeof window === "undefined") return "AUTO";
  try {
    const v = window.localStorage.getItem(STORAGE_MODE_KEY);
    if (
      v === "AUTO" ||
      v === "GOOGLE_DRIVE" ||
      v === "LOCAL_DEVICE" ||
      v === "FIREBASE_CLOUD"
    ) {
      return v;
    }
  } catch {
    /* ignora */
  }
  return "AUTO";
}

export function setMediaStorageMode(mode: SamMediaStorageMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_MODE_KEY, mode);
  } catch {
    /* ignora */
  }
}

export function getCompressImagesEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const v = window.localStorage.getItem(COMPRESS_IMAGES_KEY);
    return v === null ? true : v === "1";
  } catch {
    return true;
  }
}

export function setCompressImagesEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(COMPRESS_IMAGES_KEY, enabled ? "1" : "0");
  } catch {
    /* ignora */
  }
}

export function saveGoogleDriveToken(
  accessToken: string,
  email?: string | null,
  ttlSeconds = 3300
): void {
  if (typeof window === "undefined") return;
  try {
    const payload: StoredDriveToken = {
      accessToken,
      expiresAt: Date.now() + ttlSeconds * 1000,
      email: email ?? null,
    };
    window.localStorage.setItem(DRIVE_TOKEN_KEY, JSON.stringify(payload));
  } catch {
    /* ignora */
  }
}

export function getGoogleDriveTokenInfo(): StoredDriveToken | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(DRIVE_TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDriveToken;
    if (!parsed?.accessToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getValidGoogleDriveToken(): string | null {
  const info = getGoogleDriveTokenInfo();
  if (!info) return null;
  if (Date.now() > info.expiresAt) return null;
  return info.accessToken;
}

export function disconnectGoogleDrive(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DRIVE_TOKEN_KEY);
    window.localStorage.removeItem(DRIVE_FOLDER_ID_KEY);
    if (getMediaStorageMode() === "GOOGLE_DRIVE") {
      setMediaStorageMode("AUTO");
    }
  } catch {
    /* ignora */
  }
}

async function ensureSamDriveFolder(accessToken: string): Promise<string> {
  if (typeof window !== "undefined") {
    let cachedId: string | null = null;
    try {
      cachedId = window.localStorage.getItem(DRIVE_FOLDER_ID_KEY);
    } catch {
      cachedId = null;
    }
    if (cachedId) {
      const checkRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          cachedId
        )}?fields=id,trashed`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (checkRes.status === 401) {
        throw new Error("DRIVE_TOKEN_EXPIRED");
      }
      if (checkRes.ok) {
        const meta = (await checkRes.json()) as { id?: string; trashed?: boolean };
        if (meta.id && !meta.trashed) return meta.id;
      }
    }
  }

  // Procura pasta existente criada pelo SAM
  const query = encodeURIComponent(
    "name='SAM - Arquivos' and mimeType='application/vnd.google-apps.folder' and trashed=false"
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (searchRes.status === 401) {
    throw new Error("DRIVE_TOKEN_EXPIRED");
  }
  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: Array<{ id: string }> };
    if (data.files?.[0]?.id) {
      try {
        window.localStorage.setItem(DRIVE_FOLDER_ID_KEY, data.files[0].id);
      } catch {
        /* armazenamento indisponível */
      }
      return data.files[0].id;
    }
  }

  // Cria a pasta `SAM - Arquivos` no Drive do próprio usuário
  const createRes = await fetch(
    "https://www.googleapis.com/drive/v3/files?fields=id",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "SAM - Arquivos",
        mimeType: "application/vnd.google-apps.folder",
      }),
    }
  );
  if (createRes.status === 401) {
    throw new Error("DRIVE_TOKEN_EXPIRED");
  }
  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => "");
    throw new Error(
      createRes.status === 403
        ? "A Google Drive API precisa estar ativada no projeto Google Cloud (ou reconecte sua conta)."
        : `Erro ao criar pasta no Google Drive (${createRes.status}): ${errText.slice(0, 120)}`
    );
  }
  const created = (await createRes.json()) as { id: string };
  try {
    window.localStorage.setItem(DRIVE_FOLDER_ID_KEY, created.id);
  } catch {
    /* armazenamento indisponível */
  }
  return created.id;
}

const RESUMABLE_THRESHOLD_BYTES = 5 * 1024 * 1024; // > 5 MB usa upload retomável em pedaços de 8 MB
const RESUMABLE_CHUNK_BYTES = 8 * 1024 * 1024; // Múltiplo exato de 256 KB exigido pela API do Google Drive

/**
 * Envia arquivos grandes (de 5 MB até múltiplos GB, sem limite artificial) em pedaços de 8 MB
 * direto do navegador para o Google Drive usando `uploadType=resumable`.
 */
async function uploadResumableToGoogleDrive(
  file: File,
  folderId: string,
  mimeType: string,
  accessToken: string,
  onProgress?: (percent: number) => void
): Promise<{ id: string; name?: string; mimeType?: string; size?: string }> {
  const initRes = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(file.size),
      },
      body: JSON.stringify({
        name: file.name,
        parents: [folderId],
      }),
    }
  );

  if (initRes.status === 401) {
    throw new Error("DRIVE_TOKEN_EXPIRED");
  }
  if (!initRes.ok) {
    const errBody = await initRes.text().catch(() => "");
    throw new Error(
      `Falha ao iniciar envio para o Google Drive (${initRes.status}): ${errBody.slice(0, 140)}`
    );
  }

  const sessionUrl = initRes.headers.get("Location");
  if (!sessionUrl) {
    throw new Error(
      "O Google Drive não retornou a sessão de envio para arquivo grande."
    );
  }

  let offset = 0;
  let stalledCount = 0;
  const total = file.size;

  while (offset < total) {
    const end = Math.min(offset + RESUMABLE_CHUNK_BYTES, total);
    const chunk = file.slice(offset, end);

    const chunkRes = await fetch(sessionUrl, {
      method: "PUT",
      headers: {
        "Content-Type": mimeType,
        "Content-Range": `bytes ${offset}-${end - 1}/${total}`,
      },
      body: chunk,
    });

    if (chunkRes.status === 401) {
      throw new Error("DRIVE_TOKEN_EXPIRED");
    }

    if (chunkRes.status === 308) {
      // 308 Resume Incomplete: avança para o próximo pedaço (respeita header Range se enviado)
      const prevOffset = offset;
      const rangeHeader = chunkRes.headers.get("Range");
      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=0-(\d+)/);
        offset = match ? Number(match[1]) + 1 : prevOffset;
      } else {
        // Sem header Range, não pula o chunk inteiro: mantém offset para acionar retry/guarda de stall
        offset = prevOffset;
      }
      if (offset <= prevOffset) {
        stalledCount++;
        if (stalledCount >= 3) {
          throw new Error(
            "O envio retomável para o Google Drive parou de avançar. Tente enviar novamente."
          );
        }
      } else {
        stalledCount = 0;
      }
      onProgress?.(Math.min(99, Math.round((offset / total) * 100)));
      continue;
    }

    if (chunkRes.status === 200 || chunkRes.status === 201) {
      onProgress?.(100);
      return (await chunkRes.json()) as {
        id: string;
        name?: string;
        mimeType?: string;
        size?: string;
      };
    }

    const errBody = await chunkRes.text().catch(() => "");
    if (chunkRes.status === 403 && /storageQuotaExceeded/i.test(errBody)) {
      throw new Error(
        "O espaço da sua conta do Google Drive está cheio. Libere espaço no Drive para enviar este arquivo."
      );
    }
    throw new Error(
      `Falha ao enviar pedaço para o Google Drive (${chunkRes.status}): ${errBody.slice(0, 140)}`
    );
  }

  throw new Error("Envio para o Google Drive interrompido antes de concluir.");
}

/**
 * Envia o arquivo direto do navegador para a pasta `SAM - Arquivos` no Google Drive
 * pessoal do usuário (tamanho ilimitado por arquivo, usando o espaço da própria conta Google e 0 bytes do Firebase!).
 */
export async function uploadFileToGoogleDrive(
  file: File,
  accessToken: string,
  onProgress?: (percent: number) => void
): Promise<{
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  driveFileId: string;
}> {
  const folderId = await ensureSamDriveFolder(accessToken);
  const mimeType = file.type || "application/octet-stream";

  let uploaded: {
    id: string;
    name?: string;
    mimeType?: string;
    size?: string;
  };

  if (file.size > RESUMABLE_THRESHOLD_BYTES) {
    uploaded = await uploadResumableToGoogleDrive(
      file,
      folderId,
      mimeType,
      accessToken,
      onProgress
    );
  } else {
    const metadata = {
      name: file.name,
      parents: [folderId],
    };

    const form = new FormData();
    form.append(
      "metadata",
      new Blob([JSON.stringify(metadata)], { type: "application/json" })
    );
    form.append("file", file);

    const uploadRes = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      }
    );

    if (uploadRes.status === 401) {
      throw new Error("DRIVE_TOKEN_EXPIRED");
    }
    if (!uploadRes.ok) {
      const errBody = await uploadRes.text().catch(() => "");
      throw new Error(
        `Falha ao enviar para o Google Drive (${uploadRes.status}): ${errBody.slice(0, 140)}`
      );
    }

    uploaded = (await uploadRes.json()) as {
      id: string;
      name?: string;
      mimeType?: string;
      size?: string;
    };
    onProgress?.(100);
  }

  // Libera leitura por link para que imagens e PDFs carreguem sem bloqueio de cookie no PC e celular
  await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      uploaded.id
    )}/permissions`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ role: "reader", type: "anyone" }),
    }
  ).catch(() => {
    // Mesmo que a organização bloqueie link público, ainda retornamos a URL do Drive
  });

  const lowerMime = mimeType.toLowerCase();
  const lowerName = file.name.toLowerCase();
  const isImage =
    lowerMime.startsWith("image/") && !lowerMime.includes("svg");
  const isPdf = lowerMime === "application/pdf" || lowerName.endsWith(".pdf");
  const isAudioOrVideo =
    lowerMime.startsWith("audio/") ||
    lowerMime.startsWith("video/") ||
    /\.(mp3|wav|m4a|ogg|mp4|webm|mov)$/i.test(lowerName);

  const resolvedUrl = isImage
    ? `https://lh3.googleusercontent.com/d/${uploaded.id}=w2000`
    : isPdf || isAudioOrVideo
      ? `https://drive.google.com/file/d/${uploaded.id}/preview`
      : `https://drive.google.com/file/d/${uploaded.id}/view`;

  return {
    url: resolvedUrl,
    fileName: uploaded.name || file.name,
    mimeType: uploaded.mimeType || mimeType,
    sizeBytes: Number(uploaded.size) || file.size,
    driveFileId: uploaded.id,
  };
}
