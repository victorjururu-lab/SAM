import { NextResponse } from "next/server";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { FieldValue } from "firebase-admin/firestore";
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
const MAX_USER_FIREBASE_STORAGE_BYTES = 500 * 1024 * 1024; // 500 MB por usuário
const MAX_GLOBAL_FIREBASE_STORAGE_BYTES = Math.floor(4.8 * 1024 * 1024 * 1024); // 4,8 GB global (margem de 200 MB abaixo dos 5 GB grátis)

async function getGlobalFirebaseStorageUsage(): Promise<{
  totalUsedBytes: number;
  totalFileCount: number;
}> {
  const db = getAdminFirestore();
  const ref = db.doc("sam_system/storageQuota");
  const snap = await ref.get();
  if (snap.exists) {
    const data = snap.data() as {
      totalUsedBytes?: number;
      totalFileCount?: number;
    };
    if (typeof data.totalUsedBytes === "number") {
      return {
        totalUsedBytes: Math.max(0, data.totalUsedBytes),
        totalFileCount: Math.max(0, data.totalFileCount ?? 0),
      };
    }
  }

  let totalUsedBytes = 0;
  let totalFileCount = 0;
  try {
    const bucket = getAdminStorageBucket();
    const [files] = await bucket.getFiles({ prefix: "users/" });
    for (const f of files) {
      const sz = Number(f.metadata?.size ?? 0);
      if (Number.isFinite(sz) && sz > 0) totalUsedBytes += sz;
      totalFileCount++;
    }
  } catch {
    // Se o bucket ainda não estiver acessível, começa em 0
  }

  await ref
    .set(
      {
        totalUsedBytes,
        totalFileCount,
        limitBytes: MAX_GLOBAL_FIREBASE_STORAGE_BYTES,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    )
    .catch(() => {});

  return { totalUsedBytes, totalFileCount };
}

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
    const rawFile = formData.get("file");
    if (!(rawFile instanceof File)) {
      return NextResponse.json(
        { error: "Arquivo ausente ou inválido." },
        { status: 400 }
      );
    }
    const file = rawFile;
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        {
          error:
            "Arquivo muito grande para a Nuvem do SAM (limite de 15 MB por arquivo). Para arquivos maiores sem limite, use o Google Drive ou o armazenamento no aparelho em Cofres → Arquivos.",
        },
        { status: 413 }
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        {
          error:
            "Arquivo muito grande para a Nuvem do SAM (limite de 15 MB por arquivo). Para arquivos maiores sem limite, use o Google Drive ou o armazenamento no aparelho em Cofres → Arquivos.",
        },
        { status: 413 }
      );
    }
    const mimeType = file.type || "application/octet-stream";
    const uniqueSuffix = crypto.randomUUID().slice(0, 8);
    const safeName = `${Date.now()}_${uniqueSuffix}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

    // Na nuvem (Firebase App Hosting), aplica trava global de 4,8 GB + limite de 500 MB por usuário
    if (isFirebaseServerEnabled()) {
      const db = getAdminFirestore();
      const globalRef = db.doc("sam_system/storageQuota");
      const userRef = db.doc(`users/${user.uid}/sam/storageMeta`);

      // Inicializa contadores a partir do bucket real se os documentos ainda não existirem
      const [globalInit, userInit] = await Promise.all([
        getGlobalFirebaseStorageUsage(),
        getUserFirebaseStorageUsage(user.uid),
      ]);

      // Reserva cota atomicamente em transação para evitar overshoot em uploads paralelos
      const reservation = await db.runTransaction(async (tx) => {
        const [gSnap, uSnap] = await Promise.all([
          tx.get(globalRef),
          tx.get(userRef),
        ]);
        const gData = gSnap.exists
          ? (gSnap.data() as { totalUsedBytes?: number; totalFileCount?: number })
          : { totalUsedBytes: globalInit.totalUsedBytes, totalFileCount: globalInit.totalFileCount };
        const uData = uSnap.exists
          ? (uSnap.data() as { usedBytes?: number; fileCount?: number })
          : { usedBytes: userInit.usedBytes, fileCount: userInit.fileCount };

        const curGlobal = Math.max(0, Number(gData.totalUsedBytes ?? 0));
        const curUser = Math.max(0, Number(uData.usedBytes ?? 0));

        if (curGlobal + bytes.length > MAX_GLOBAL_FIREBASE_STORAGE_BYTES) {
          return { ok: false as const, reason: "global" as const, usedBytes: curUser };
        }
        if (curUser + bytes.length > MAX_USER_FIREBASE_STORAGE_BYTES) {
          return { ok: false as const, reason: "user" as const, usedBytes: curUser };
        }

        const nowIso = new Date().toISOString();
        tx.set(
          globalRef,
          {
            totalUsedBytes: curGlobal + bytes.length,
            totalFileCount: Math.max(0, Number(gData.totalFileCount ?? 0)) + 1,
            limitBytes: MAX_GLOBAL_FIREBASE_STORAGE_BYTES,
            updatedAt: nowIso,
          },
          { merge: true }
        );
        tx.set(
          userRef,
          {
            usedBytes: curUser + bytes.length,
            fileCount: Math.max(0, Number(uData.fileCount ?? 0)) + 1,
            updatedAt: nowIso,
          },
          { merge: true }
        );
        return { ok: true as const, nextUsed: curUser + bytes.length };
      });

      if (!reservation.ok) {
        if (reservation.reason === "global") {
          return NextResponse.json(
            {
              code: "FIREBASE_GLOBAL_QUOTA_EXCEEDED",
              error:
                "A cota gratuita da nuvem do SAM (4,8 GB) foi atingida. Conecte seu Google Drive (15 GB grátis) ou use o armazenamento no aparelho em Cofres → Arquivos para continuar enviando sem limites.",
              globalFull: true,
            },
            { status: 403 }
          );
        }
        return NextResponse.json(
          {
            code: "FIREBASE_QUOTA_EXCEEDED",
            error:
              "Você atingiu o limite de 500 MB na nuvem do SAM. Conecte seu Google Drive (15 GB grátis) em Cofres → Arquivos para continuar enviando sem limites.",
            usedBytes: reservation.usedBytes,
            limitBytes: MAX_USER_FIREBASE_STORAGE_BYTES,
          },
          { status: 403 }
        );
      }

      const releaseQuota = async () => {
        const nowIso = new Date().toISOString();
        await Promise.all([
          userRef
            .set(
              {
                usedBytes: FieldValue.increment(-bytes.length),
                fileCount: FieldValue.increment(-1),
                updatedAt: nowIso,
              },
              { merge: true }
            )
            .catch(() => {}),
          globalRef
            .set(
              {
                totalUsedBytes: FieldValue.increment(-bytes.length),
                totalFileCount: FieldValue.increment(-1),
                updatedAt: nowIso,
              },
              { merge: true }
            )
            .catch(() => {}),
        ]);
      };

      try {
        const bucket = getAdminStorageBucket();
        const objectPath = `users/${user.uid}/uploads/${safeName}`;
        const downloadToken = crypto.randomUUID();
        const isActiveWebFile =
          /(svg|html|xhtml|xml|javascript|ecmascript)/i.test(mimeType) ||
          /\.(svg|html?|xhtml|xml|m?js)$/i.test(safeName);

        await bucket.file(objectPath).save(bytes, {
          resumable: false,
          metadata: {
            contentType: isActiveWebFile && !/svg/i.test(mimeType)
              ? "application/octet-stream"
              : mimeType,
            cacheControl: "public, max-age=31536000, immutable",
            ...(isActiveWebFile
              ? { contentDisposition: `attachment; filename="${safeName}"` }
              : {}),
            metadata: {
              firebaseStorageDownloadTokens: downloadToken,
            },
          },
        });

        const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(
          objectPath
        )}?alt=media&token=${downloadToken}`;

        return NextResponse.json({
          fileName: file.name,
          mimeType,
          sizeBytes: bytes.length,
          url: publicUrl,
          storage: "firebase-storage",
          usedBytes: reservation.nextUsed,
          limitBytes: MAX_USER_FIREBASE_STORAGE_BYTES,
        });
      } catch {
        // Estorna a reserva de cota se o upload falhar no bucket
        await releaseQuota();

        // Fallback seguro apenas para imagens pequenas caso o bucket não esteja acessível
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
            usedBytes: Math.max(0, reservation.nextUsed - bytes.length),
            limitBytes: MAX_USER_FIREBASE_STORAGE_BYTES,
          });
        }

        // Nunca grava em /tmp efêmero no Cloud Run/App Hosting (arquivo seria perdido no restart)
        return NextResponse.json(
          {
            error:
              "O armazenamento na nuvem do SAM está temporariamente indisponível. Tente novamente em instantes ou use o Google Drive / armazenamento no aparelho em Cofres → Arquivos.",
          },
          { status: 503 }
        );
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
      const [globalUsage, usage] = await Promise.all([
        getGlobalFirebaseStorageUsage(),
        getUserFirebaseStorageUsage(user.uid),
      ]);
      return NextResponse.json({
        cloudEnabled: true,
        usedBytes: usage.usedBytes,
        limitBytes: MAX_USER_FIREBASE_STORAGE_BYTES,
        fileCount: usage.fileCount,
        globalFull:
          globalUsage.totalUsedBytes >= MAX_GLOBAL_FIREBASE_STORAGE_BYTES,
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
      ".mov": "video/quicktime",
      ".mp3": "audio/mpeg",
      ".m4a": "audio/mp4",
      ".ogg": "audio/ogg",
      ".wav": "audio/wav",
      ".pdf": "application/pdf",
    };

    const isActiveWebFile = /\.(svg|html?|xhtml|xml|m?js)$/i.test(ext);
    return new NextResponse(data, {
      headers: {
        "Content-Type": mimeMap[ext] || "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=31536000, immutable",
        ...(isActiveWebFile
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
