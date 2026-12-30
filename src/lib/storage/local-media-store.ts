"use client";

import { useEffect, useState } from "react";
import { generateId } from "@/lib/utils/cn";

export const LOCAL_MEDIA_PREFIX = "sam-local-media://";

const DB_NAME = "sam_local_media_v1";
const STORE_NAME = "blobs";

export interface StoredMediaRecord {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  createdAt: string;
}

const resolvedUrlCache = new Map<string, string>();

function openLocalMediaDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function isLocalMediaUrl(url?: string | null): boolean {
  return Boolean(url && url.startsWith(LOCAL_MEDIA_PREFIX));
}

export function extractLocalMediaId(url: string): string {
  return url.slice(LOCAL_MEDIA_PREFIX.length);
}

/**
 * Salva um arquivo binário (imagem, PDF, áudio, vídeo, anexo) 100% localmente no IndexedDB
 * do dispositivo do usuário — sem limite artificial (até o máximo que o navegador liberar no aparelho)
 * e com consumo ZERO do Firebase Storage.
 */
export async function saveLocalMediaBlob(
  blob: Blob,
  fileName: string,
  mimeType: string
): Promise<{ id: string; url: string; sizeBytes: number }> {
  // Solicita armazenamento persistente (evita limpeza automática de arquivos grandes) e verifica espaço livre
  if (typeof navigator !== "undefined" && navigator.storage) {
    void navigator.storage.persist?.().catch(() => {});
    try {
      const est = await navigator.storage.estimate?.();
      if (est && typeof est.quota === "number" && typeof est.usage === "number") {
        const available = est.quota - est.usage;
        if (available > 0 && blob.size > available - 8 * 1024 * 1024) {
          const availMb = Math.max(0, Math.floor(available / (1024 * 1024)));
          const fileMb = Math.ceil(blob.size / (1024 * 1024));
          throw new Error(
            `Espaço livre insuficiente no navegador (arquivo tem ${fileMb} MB, disponível cerca de ${availMb} MB). Libere espaço ou use o Google Drive.`
          );
        }
      }
    } catch (estErr) {
      if (estErr instanceof Error && estErr.message.startsWith("Espaço livre insuficiente")) {
        throw estErr;
      }
    }
  }

  const db = await openLocalMediaDb();
  if (!db) {
    throw new Error("Armazenamento local (IndexedDB) indisponível neste navegador.");
  }

  const id = generateId("med");
  const record: StoredMediaRecord = {
    id,
    fileName,
    mimeType: mimeType || blob.type || "application/octet-stream",
    sizeBytes: blob.size,
    blob,
    createdAt: new Date().toISOString(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    const handleFailure = () => {
      const errName = tx.error?.name || "";
      db.close();
      reject(
        new Error(
          errName === "QuotaExceededError"
            ? "O armazenamento local do navegador atingiu o limite deste aparelho. Libere espaço ou conecte seu Google Drive."
            : "Espaço local insuficiente ou erro ao gravar arquivo neste aparelho."
        )
      );
    };
    tx.onerror = handleFailure;
    tx.onabort = handleFailure;
  });

  const url = `${LOCAL_MEDIA_PREFIX}${id}`;
  // Já deixa pré-resolvido em memória para exibição instantânea (0ms)
  const objectUrl = URL.createObjectURL(blob);
  resolvedUrlCache.set(url, objectUrl);

  return { id, url, sizeBytes: blob.size };
}

export async function getLocalMediaRecord(
  rawUrl: string
): Promise<StoredMediaRecord | null> {
  if (!isLocalMediaUrl(rawUrl)) return null;
  const db = await openLocalMediaDb();
  if (!db) return null;
  const id = extractLocalMediaId(rawUrl);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as StoredMediaRecord | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteLocalMediaByUrl(rawUrl: string): Promise<void> {
  if (!isLocalMediaUrl(rawUrl)) return;
  const db = await openLocalMediaDb();
  if (!db) return;
  const id = extractLocalMediaId(rawUrl);
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        const cached = resolvedUrlCache.get(rawUrl);
        if (cached) {
          URL.revokeObjectURL(cached);
          resolvedUrlCache.delete(rawUrl);
        }
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function clearLocalMediaUrlCache(): void {
  for (const cached of resolvedUrlCache.values()) {
    try {
      URL.revokeObjectURL(cached);
    } catch {
      /* ignora */
    }
  }
  resolvedUrlCache.clear();
}

export async function resolveLocalMediaUrl(rawUrl: string): Promise<string> {
  if (!isLocalMediaUrl(rawUrl)) return rawUrl;
  const cached = resolvedUrlCache.get(rawUrl);
  if (cached) return cached;

  const db = await openLocalMediaDb();
  if (!db) return "";

  const id = extractLocalMediaId(rawUrl);
  return new Promise<string>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => {
        db.close();
        const rec = req.result as StoredMediaRecord | undefined;
        if (!rec?.blob) {
          resolve("");
          return;
        }
        const objUrl = URL.createObjectURL(rec.blob);
        resolvedUrlCache.set(rawUrl, objUrl);
        resolve(objUrl);
      };
      req.onerror = () => {
        db.close();
        resolve("");
      };
    } catch {
      db.close();
      resolve("");
    }
  });
}

/** Hook React que resolve URLs `sam-local-media://` para `blob:` sem alterar URLs normais */
export function useResolvedMediaUrl(rawUrl?: string | null): string {
  const input = rawUrl ?? "";
  const isLocal = isLocalMediaUrl(input);
  const [resolved, setResolved] = useState<string>(() => {
    if (!isLocal) return input;
    return resolvedUrlCache.get(input) ?? "";
  });

  useEffect(() => {
    if (!isLocal) {
      setResolved(input);
      return;
    }
    const cached = resolvedUrlCache.get(input);
    if (cached) {
      setResolved(cached);
      return;
    }
    let cancelled = false;
    void resolveLocalMediaUrl(input).then((objUrl) => {
      if (!cancelled) setResolved(objUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [input, isLocal]);

  return resolved;
}

export async function getLocalMediaStats(): Promise<{
  count: number;
  totalBytes: number;
}> {
  const db = await openLocalMediaDb();
  if (!db) return { count: 0, totalBytes: 0 };

  // Usa cursor (1 registro por vez) para não carregar centenas de MB de blobs na RAM do celular
  return new Promise((resolve) => {
    let count = 0;
    let totalBytes = 0;
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const rec = cursor.value as StoredMediaRecord | undefined;
          count += 1;
          totalBytes += rec?.sizeBytes || 0;
          cursor.continue();
        } else {
          db.close();
          resolve({ count, totalBytes });
        }
      };
      req.onerror = () => {
        db.close();
        resolve({ count, totalBytes });
      };
    } catch {
      db.close();
      resolve({ count: 0, totalBytes: 0 });
    }
  });
}

export async function clearUnusedLocalMedia(
  usedUrls: Set<string>
): Promise<{ removed: number; freedBytes: number }> {
  const db = await openLocalMediaDb();
  if (!db) return { removed: 0, freedBytes: 0 };

  // Remove órfãos diretamente via cursor readwrite sem manter todos os blobs em memória
  return new Promise((resolve) => {
    let removed = 0;
    let freedBytes = 0;
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const req = tx.objectStore(STORE_NAME).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const rec = cursor.value as StoredMediaRecord | undefined;
        const id = rec?.id ?? String(cursor.key);
        const urlKey = `${LOCAL_MEDIA_PREFIX}${id}`;
        if (!usedUrls.has(urlKey)) {
          removed += 1;
          freedBytes += rec?.sizeBytes || 0;
          cursor.delete();
          const cached = resolvedUrlCache.get(urlKey);
          if (cached) {
            URL.revokeObjectURL(cached);
            resolvedUrlCache.delete(urlKey);
          }
        }
        cursor.continue();
      };
      tx.oncomplete = () => {
        db.close();
        resolve({ removed, freedBytes });
      };
      tx.onerror = () => {
        db.close();
        resolve({ removed, freedBytes });
      };
      tx.onabort = () => {
        db.close();
        resolve({ removed, freedBytes });
      };
    } catch {
      db.close();
      resolve({ removed: 0, freedBytes: 0 });
    }
  });
}

/**
 * Comprime fotos grandes (ex: 5 MB de celular → ~180–280 KB) direto no navegador usando `<canvas>`,
 * preservando GIFs animados, SVGs e imagens que já são pequenas.
 */
export async function compressImageInBrowser(
  file: File,
  opts: { maxDimension?: number; quality?: number; minBytesToCompress?: number } = {}
): Promise<File> {
  const maxDimension = opts.maxDimension ?? 1920;
  const quality = opts.quality ?? 0.82;
  const minBytes = opts.minBytesToCompress ?? 260 * 1024;

  const mime = (file.type || "").toLowerCase();
  const isCompressible =
    /^image\/(jpeg|jpg|png|webp)$/.test(mime) && file.size > minBytes;
  if (!isCompressible || typeof window === "undefined") {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    let targetW = bitmap.width;
    let targetH = bitmap.height;

    if (targetW > maxDimension || targetH > maxDimension) {
      const scale = Math.min(maxDimension / targetW, maxDimension / targetH);
      targetW = Math.max(1, Math.round(targetW * scale));
      targetH = Math.max(1, Math.round(targetH * scale));
    }

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    // Tenta WebP primeiro (menor tamanho com transparência), com fallback para JPEG
    const outType =
      mime === "image/png" || mime === "image/webp" ? "image/webp" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), outType, quality)
    );
    if (!blob || blob.size >= file.size * 0.92) {
      return file;
    }

    const ext = outType === "image/webp" ? ".webp" : ".jpg";
    const baseName = file.name.replace(/\.[^.]+$/, "");
    return new File([blob], `${baseName}${ext}`, {
      type: outType,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}
