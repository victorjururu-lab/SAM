import { NextResponse } from "next/server";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  getAdminFirestore,
  getAdminStorageBucket,
  isFirebaseServerEnabled,
  resolveAuthenticatedUser,
  SamAuthError,
} from "@/lib/firebase/admin";

const UPLOAD_DIR = process.env.K_SERVICE
  ? "/tmp/sam-uploads"
  : process.env.SAM_STORAGE_ROOT || "X:/sam/.data/uploads";

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB por arquivo
const MAX_USER_FIREBASE_STORAGE_BYTES = 500 * 1024 * 1024; // 500 MB por usuário na nuvem do SAM

async function getUserFirebaseStorageUsage(uid: string): Promise<{
  usedBytes: number;
  fileCount: number;
}> {
  const db = getAdminFirestore();
  const metaRef = db.doc(`users/${uid}/sam/storageMeta`);
  const metaSnap = await metaRef.get();
  if (metaSnap.exists) {
    const data = metaSnap.data() as { usedBytes?: number; fileCount?: number };
    if (typeof data.usedBytes === "number") {
      return {
        usedBytes: Math.max(0, data.usedBytes),
        fileCount: Math.max(0, data.fileCount ?? 0),
      };
    }
  }

  // Primeira leitura: soma o tamanho real já presente no bucket para este usuário
  let usedBytes = 0;
  let fileCount = 0;
  try {
    const bucket = getAdminStorageBucket();
    const [files] = await bucket.getFiles({ prefix: `users/${uid}/uploads/` });
    for (const f of files) {
      const sz = Number(f.metadata?.size ?? 0);
      if (Number.isFinite(sz) && sz > 0) usedBytes += sz;
      fileCount++;
    }
  } catch {
    // Se o bucket não estiver acessível ainda, começa em 0
  }

  await metaRef
    .set(
      {
        usedBytes,
        fileCount,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    )
    .catch(() => {});

  return { usedBytes, fileCount };
}

export async function POST(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "Arquivo ausente." }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "Arquivo muito grande (limite de 15 MB por arquivo)." },
        { status: 413 }
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "Arquivo muito grande (limite de 15 MB por arquivo)." },
        { status: 413 }
      );
    }
    const mimeType = file.type || "application/octet-stream";
    const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

    // Na nuvem (Firebase App Hosting), aplica limite de 500 MB por usuário no Firebase Storage
    if (isFirebaseServerEnabled()) {
      const usage = await getUserFirebaseStorageUsage(user.uid);
      if (usage.usedBytes + bytes.length > MAX_USER_FIREBASE_STORAGE_BYTES) {
        return NextResponse.json(
          {
            code: "FIREBASE_QUOTA_EXCEEDED",
            error:
              "Você atingiu o limite de 500 MB na nuvem do SAM. Conecte seu Google Drive (15 GB grátis) em Cofres → Arquivos para continuar enviando sem limites.",
            usedBytes: usage.usedBytes,
            limitBytes: MAX_USER_FIREBASE_STORAGE_BYTES,
          },
          { status: 403 }
        );
      }

      try {
        const bucket = getAdminStorageBucket();
        const objectPath = `users/${user.uid}/uploads/${safeName}`;
        const downloadToken = crypto.randomUUID();
        const isSvg =
          mimeType.toLowerCase().includes("svg") ||
          safeName.toLowerCase().endsWith(".svg");

        await bucket.file(objectPath).save(bytes, {
          resumable: false,
          metadata: {
            contentType: mimeType,
            cacheControl: "public, max-age=31536000, immutable",
            ...(isSvg
              ? { contentDisposition: `attachment; filename="${safeName}"` }
              : {}),
            metadata: {
              firebaseStorageDownloadTokens: downloadToken,
            },
          },
        });

        const nextUsed = usage.usedBytes + bytes.length;
        const nextCount = usage.fileCount + 1;
        await getAdminFirestore()
          .doc(`users/${user.uid}/sam/storageMeta`)
          .set(
            {
              usedBytes: nextUsed,
              fileCount: nextCount,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          )
          .catch(() => {});

        const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(
          objectPath
        )}?alt=media&token=${downloadToken}`;

        return NextResponse.json({
          fileName: file.name,
          mimeType,
          sizeBytes: bytes.length,
          url: publicUrl,
          storage: "firebase-storage",
          usedBytes: nextUsed,
          limitBytes: MAX_USER_FIREBASE_STORAGE_BYTES,
        });
      } catch {
        // Fallback seguro caso o bucket do Firebase Storage ainda não tenha sido ativado no Console
        if (
          bytes.length <= 450 * 1024 &&
          /^image\/(png|jpeg|jpg|webp|gif)$/i.test(mimeType)
        ) {
          return NextResponse.json({
            fileName: file.name,
            mimeType,
            sizeBytes: bytes.length,
            url: `data:${mimeType};base64,${bytes.toString("base64")}`,
            storage: "inline-data-url",
            usedBytes: usage.usedBytes,
            limitBytes: MAX_USER_FIREBASE_STORAGE_BYTES,
          });
        }
      }
    }

    await fs.mkdir(UPLOAD_DIR, { recursive: true });
    const destPath = path.join(UPLOAD_DIR, safeName);
    await fs.writeFile(destPath, bytes);

    return NextResponse.json({
      fileName: file.name,
      mimeType,
      sizeBytes: bytes.length,
      url: `/api/import-export?file=${encodeURIComponent(safeName)}`,
      storage: "local-disk",
    });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Falha ao salvar upload.",
      },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    if (searchParams.get("quota") === "1") {
      const user = await resolveAuthenticatedUser(request);
      if (!isFirebaseServerEnabled()) {
        return NextResponse.json({
          cloudEnabled: false,
          usedBytes: 0,
          limitBytes: MAX_USER_FIREBASE_STORAGE_BYTES,
          fileCount: 0,
        });
      }
      const usage = await getUserFirebaseStorageUsage(user.uid);
      return NextResponse.json({
        cloudEnabled: true,
        usedBytes: usage.usedBytes,
        limitBytes: MAX_USER_FIREBASE_STORAGE_BYTES,
        fileCount: usage.fileCount,
      });
    }

    const fileParam = searchParams.get("file");
    if (!fileParam) {
      return NextResponse.json({ error: "Parâmetro file obrigatório." }, { status: 400 });
    }
    const cleanName = path.basename(fileParam);
    const filePath = path.join(UPLOAD_DIR, cleanName);
    const data = await fs.readFile(filePath);

    const ext = path.extname(cleanName).toLowerCase();
    const mimeMap: Record<string, string> = {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".gif": "image/gif",
      ".svg": "image/svg+xml",
      ".mp4": "video/mp4",
      ".webm": "video/webm",
      ".mp3": "audio/mpeg",
      ".wav": "audio/wav",
      ".pdf": "application/pdf",
    };

    const isSvg = ext === ".svg";
    return new NextResponse(data, {
      headers: {
        "Content-Type": mimeMap[ext] || "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=31536000, immutable",
        ...(isSvg
          ? {
              "Content-Security-Policy": "default-src 'none'; sandbox",
              "Content-Disposition": `attachment; filename="${cleanName}"`,
            }
          : {}),
      },
    });
  } catch {
    return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
  }
}
