import { NextResponse } from "next/server";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  getAdminStorageBucket,
  isFirebaseServerEnabled,
  resolveAuthenticatedUser,
  SamAuthError,
} from "@/lib/firebase/admin";

const UPLOAD_DIR = process.env.K_SERVICE
  ? "/tmp/sam-uploads"
  : process.env.SAM_STORAGE_ROOT || "X:/sam/.data/uploads";

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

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
        { error: "Arquivo muito grande (limite de 15 MB)." },
        { status: 413 }
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "Arquivo muito grande (limite de 15 MB)." },
        { status: 413 }
      );
    }
    const mimeType = file.type || "application/octet-stream";
    const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

    // Na nuvem (Firebase App Hosting), tenta primeiro salvar no Firebase Storage (escala sem inflar o Firestore)
    if (isFirebaseServerEnabled()) {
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

        const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(
          objectPath
        )}?alt=media&token=${downloadToken}`;

        return NextResponse.json({
          fileName: file.name,
          mimeType,
          sizeBytes: bytes.length,
          url: publicUrl,
          storage: "firebase-storage",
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
