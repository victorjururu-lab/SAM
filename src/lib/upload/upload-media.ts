"use client";

import { samFetch } from "@/lib/firebase/client";
import { isGuestModeActive } from "@/lib/storage/guest-storage";

export type SamUploadResult =
  | {
      ok: true;
      url: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
    }
  | { ok: false; error: string };

export async function uploadSamFile(file: File): Promise<SamUploadResult> {
  if (isGuestModeActive()) {
    const allowedImage = /^image\/(png|jpe?g|gif|webp)$/i.test(file.type);
    if (!allowedImage || file.size > 450 * 1024) {
      return {
        ok: false,
        error:
          "No modo convidado, envie imagens (PNG/JPG/WebP/GIF) de até 450 KB ou entre com Google.",
      };
    }
    return new Promise<SamUploadResult>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          resolve({
            ok: true,
            url: reader.result,
            fileName: file.name,
            mimeType: file.type || "image/png",
            sizeBytes: file.size,
          });
        } else {
          resolve({ ok: false, error: "Falha ao ler a imagem." });
        }
      };
      reader.onerror = () =>
        resolve({ ok: false, error: "Falha ao ler o arquivo local." });
      reader.readAsDataURL(file);
    });
  }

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
    return { ok: true, ...data };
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
