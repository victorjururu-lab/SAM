import { NextResponse } from "next/server";
import { embedMany } from "ai";
import { getSamEmbeddingModel } from "@/lib/ai/providers/registry";
import { getEffectiveAiConfigForUser } from "@/lib/ai/providers/ai-config";
import { resolveAuthenticatedUser, SamAuthError } from "@/lib/firebase/admin";
import { computeDeterministicEmbedding } from "@/lib/ai/rag/indexer";

export async function POST(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    const { effective: cfg } = await getEffectiveAiConfigForUser(user.uid);
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Corpo da requisição JSON inválido." },
        { status: 400 }
      );
    }
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Formato de requisição inválido." },
        { status: 400 }
      );
    }
    const { texts } = rawBody as { texts?: unknown };
    if (!Array.isArray(texts) || texts.length === 0) {
      return NextResponse.json({ embeddings: [] });
    }
    const safeTexts = texts
      .slice(0, 64)
      .map((t) => String(t ?? "").slice(0, 4000));

    const emb = getSamEmbeddingModel(cfg);
    if (emb) {
      try {
        const { embeddings } = await embedMany({
          model: emb.model,
          values: safeTexts,
          abortSignal: AbortSignal.timeout(15000),
        });
        return NextResponse.json({
          provider: emb.provider,
          dimensions: emb.dimensions,
          embeddings,
        });
      } catch {
        // Cai para o motor local abaixo
      }
    }

    return NextResponse.json({
      provider: "local-deterministic",
      dimensions: 128,
      embeddings: safeTexts.map((t) => computeDeterministicEmbedding(t, 128)),
    });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Falha ao gerar embeddings RAG.",
      },
      { status: 500 }
    );
  }
}
