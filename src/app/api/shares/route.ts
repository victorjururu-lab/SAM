import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  getAdminFirestore,
  isFirebaseServerEnabled,
  resolveAuthenticatedUser,
  SamAuthError,
} from "@/lib/firebase/admin";
import type {
  SamBlock,
  SamCanvasBoardData,
  SamGlossaryData,
} from "@/types/workspace";

const SHARES_COLLECTION = "shared_items";
const MAX_SHARE_JSON_BYTES = 850_000;
const SAFE_SHARE_ID_RE = /^[A-Za-z0-9_-]{12,64}$/;

export interface SharedItemDoc {
  shareId: string;
  ownerUid: string;
  sourcePageId: string;
  kind: "NOTE" | "CANVAS" | "GLOSSARY";
  title: string;
  blocks?: Array<
    Pick<
      SamBlock,
      "id" | "parentBlockId" | "sortOrder" | "type" | "html" | "plainText" | "props"
    >
  >;
  canvas?: SamCanvasBoardData;
  glossary?: SamGlossaryData;
  createdAt: string;
  updatedAt: string;
}

export async function GET(request: Request) {
  try {
    if (!isFirebaseServerEnabled()) {
      return NextResponse.json(
        { error: "Links públicos requerem armazenamento na nuvem." },
        { status: 503 }
      );
    }
    const user = await resolveAuthenticatedUser(request);
    const { searchParams } = new URL(request.url);
    const pageId = (searchParams.get("pageId") ?? "").trim();
    if (!pageId) {
      return NextResponse.json({ error: "Parâmetro pageId obrigatório." }, { status: 400 });
    }

    const db = getAdminFirestore();
    const snap = await db
      .collection(SHARES_COLLECTION)
      .where("ownerUid", "==", user.uid)
      .where("sourcePageId", "==", pageId)
      .limit(1)
      .get();

    if (snap.empty) {
      return NextResponse.json({ share: null });
    }
    const data = snap.docs[0].data() as SharedItemDoc;
    return NextResponse.json({
      share: {
        shareId: data.shareId,
        kind: data.kind,
        title: data.title,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      },
    });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Não foi possível consultar o link compartilhado." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    if (!isFirebaseServerEnabled()) {
      return NextResponse.json(
        { error: "Links públicos requerem armazenamento na nuvem." },
        { status: 503 }
      );
    }
    const user = await resolveAuthenticatedUser(request);

    let body: {
      sourcePageId?: unknown;
      kind?: unknown;
      title?: unknown;
      blocks?: unknown;
      canvas?: unknown;
      glossary?: unknown;
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
    }

    const sourcePageId = typeof body.sourcePageId === "string" ? body.sourcePageId.trim() : "";
    const kind =
      body.kind === "CANVAS" || body.kind === "GLOSSARY" || body.kind === "NOTE"
        ? body.kind
        : null;
    const title =
      typeof body.title === "string"
        ? body.title.trim().slice(0, 160) || "Sem título"
        : "Sem título";

    if (!sourcePageId || !kind) {
      return NextResponse.json(
        { error: "Campos sourcePageId e kind válidos são obrigatórios." },
        { status: 400 }
      );
    }

    const db = getAdminFirestore();
    const existingSnap = await db
      .collection(SHARES_COLLECTION)
      .where("ownerUid", "==", user.uid)
      .where("sourcePageId", "==", sourcePageId)
      .limit(1)
      .get();

    const now = new Date().toISOString();
    const existingData = existingSnap.empty
      ? null
      : (existingSnap.docs[0].data() as SharedItemDoc);
    const shareId =
      existingData?.shareId ?? crypto.randomBytes(16).toString("base64url");

    const docData: SharedItemDoc = {
      shareId,
      ownerUid: user.uid,
      sourcePageId,
      kind,
      title,
      createdAt: existingData?.createdAt ?? now,
      updatedAt: now,
    };

    if (kind === "NOTE" && Array.isArray(body.blocks)) {
      docData.blocks = body.blocks.slice(0, 1500).map((b) => {
        const blk = b as Partial<SamBlock>;
        return {
          id: String(blk.id ?? ""),
          parentBlockId: blk.parentBlockId ?? null,
          sortOrder: String(blk.sortOrder ?? "a0"),
          type: (blk.type ?? "PARAGRAPH") as SamBlock["type"],
          html: typeof blk.html === "string" ? blk.html : "",
          plainText: typeof blk.plainText === "string" ? blk.plainText : "",
          props: blk.props && typeof blk.props === "object" ? blk.props : {},
        };
      });
    } else if (kind === "CANVAS" && body.canvas && typeof body.canvas === "object") {
      docData.canvas = body.canvas as SamCanvasBoardData;
    } else if (kind === "GLOSSARY" && body.glossary && typeof body.glossary === "object") {
      docData.glossary = body.glossary as SamGlossaryData;
    }

    const serializedSize = Buffer.byteLength(JSON.stringify(docData), "utf8");
    if (serializedSize > MAX_SHARE_JSON_BYTES) {
      return NextResponse.json(
        { error: "Este item é grande demais para gerar um link público." },
        { status: 413 }
      );
    }

    await db.collection(SHARES_COLLECTION).doc(shareId).set(docData);

    return NextResponse.json({
      shareId,
      kind: docData.kind,
      title: docData.title,
      createdAt: docData.createdAt,
      updatedAt: docData.updatedAt,
    });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Não foi possível criar o link compartilhado." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    if (!isFirebaseServerEnabled()) {
      return NextResponse.json(
        { error: "Links públicos requerem armazenamento na nuvem." },
        { status: 503 }
      );
    }
    const user = await resolveAuthenticatedUser(request);
    const { searchParams } = new URL(request.url);
    const shareId = (searchParams.get("shareId") ?? "").trim();
    if (!SAFE_SHARE_ID_RE.test(shareId)) {
      return NextResponse.json({ error: "Identificador inválido." }, { status: 400 });
    }

    const db = getAdminFirestore();
    const ref = db.collection(SHARES_COLLECTION).doc(shareId);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json({ ok: true });
    }
    const data = snap.data() as SharedItemDoc;
    if (data.ownerUid !== user.uid) {
      return NextResponse.json({ error: "Sem permissão para remover este link." }, { status: 403 });
    }
    await ref.delete();
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Não foi possível desativar o link compartilhado." },
      { status: 500 }
    );
  }
}
