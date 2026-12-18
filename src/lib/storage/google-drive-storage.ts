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
    const cachedId = window.localStorage.getItem(DRIVE_FOLDER_ID_KEY);
    if (cachedId) {
      const checkRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          cachedId
        )}?fields=id,trashed`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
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
  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: Array<{ id: string }> };
    if (data.files?.[0]?.id) {
      window.localStorage.setItem(DRIVE_FOLDER_ID_KEY, data.files[0].id);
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
  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => "");
    throw new Error(
      createRes.status === 403
        ? "A Google Drive API precisa estar ativada no projeto Google Cloud (ou reconecte sua conta)."
        : `Erro ao criar pasta no Google Drive (${createRes.status}): ${errText.slice(0, 120)}`
    );
  }
  const created = (await createRes.json()) as { id: string };
  window.localStorage.setItem(DRIVE_FOLDER_ID_KEY, created.id);
  return created.id;
}

/**
 * Envia o arquivo direto do navegador para a pasta `SAM - Arquivos` no Google Drive
 * pessoal do usuário (usa os 15 GB grátis da conta dele e 0 bytes do Firebase Storage!).
 */
export async function uploadFileToGoogleDrive(
  file: File,
  accessToken: string
): Promise<{
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  driveFileId: string;
}> {
  const folderId = await ensureSamDriveFolder(accessToken);
  const mimeType = file.type || "application/octet-stream";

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

  const uploaded = (await uploadRes.json()) as {
    id: string;
    name?: string;
    mimeType?: string;
    size?: string;
  };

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

  const isImage =
    mimeType.toLowerCase().startsWith("image/") &&
    !mimeType.toLowerCase().includes("svg");
  const isPdf =
    mimeType.toLowerCase() === "application/pdf" ||
    file.name.toLowerCase().endsWith(".pdf");

  const resolvedUrl = isImage
    ? `https://lh3.googleusercontent.com/d/${uploaded.id}=w2000`
    : isPdf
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
