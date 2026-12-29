import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAdminFirestore, isFirebaseServerEnabled } from "@/lib/firebase/admin";
import { SamSharedViewer, type PublicSharedItem } from "@/components/share/sam-shared-viewer";
import type { SharedItemDoc } from "@/app/api/shares/route";

export const dynamic = "force-dynamic";

const SAFE_SHARE_ID_RE = /^[A-Za-z0-9_-]{12,64}$/;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ shareId: string }>;
}): Promise<Metadata> {
  const { shareId } = await params;
  return {
    title: `SAM — Link compartilhado (${shareId.slice(0, 6)})`,
    robots: { index: false, follow: false },
  };
}

export default async function SharedItemPage({
  params,
}: {
  params: Promise<{ shareId: string }>;
}) {
  const { shareId } = await params;
  if (!SAFE_SHARE_ID_RE.test(shareId) || !isFirebaseServerEnabled()) {
    notFound();
  }

  let data: SharedItemDoc | null = null;
  try {
    const db = getAdminFirestore();
    const snap = await db.collection("shared_items").doc(shareId).get();
    if (!snap.exists) {
      notFound();
    }
    data = snap.data() as SharedItemDoc;
  } catch {
    notFound();
  }

  if (!data) notFound();

  // Remove ownerUid e sourcePageId antes de enviar ao navegador do visitante
  const publicItem: PublicSharedItem = {
    shareId: data.shareId,
    kind: data.kind,
    title: data.title,
    blocks: data.blocks,
    canvas: data.canvas,
    glossary: data.glossary,
    updatedAt: data.updatedAt,
  };

  return <SamSharedViewer item={publicItem} />;
}
