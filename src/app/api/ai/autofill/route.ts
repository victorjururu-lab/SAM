import { NextResponse } from "next/server";
import { generateText } from "ai";
import { getSamLanguageModel } from "@/lib/ai/providers/registry";
import { tokenizeForSearch } from "@/lib/ai/rag/indexer";
import { getEffectiveAiConfigForUser, hasConfiguredLlm } from "@/lib/ai/providers/ai-config";
import { resolveAuthenticatedUser, SamAuthError } from "@/lib/firebase/admin";

interface AutofillRequest {
  mode: "SUMMARY" | "KEYWORDS" | "CUSTOM_PROMPT";
  customPrompt?: string;
  pageTitle: string;
  pageContent: string;
}

export async function POST(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    const { effective: cfg } = await getEffectiveAiConfigForUser(user.uid);
    const body = (await request.json()) as AutofillRequest;
    const fullText = `${body.pageTitle}\n${body.pageContent || ""}`.trim();

    if (hasConfiguredLlm(cfg)) {
      const { model } = getSamLanguageModel("fast", cfg);
      const promptMap = {
        SUMMARY: "Resuma este item de banco de dados em no máximo 1 frase curta e informativa (máx 180 caracteres).",
        KEYWORDS: "Extraia de 3 a 5 palavras-chave separadas por vírgula que classifiquem este item. Retorne apenas as palavras-chave.",
        CUSTOM_PROMPT: body.customPrompt || "Analise este item de forma objetiva em 1 frase.",
      };

      const { text } = await generateText({
        model,
        prompt: `${promptMap[body.mode]}\n\nITEM:\n${fullText}`,
      });

      return NextResponse.json({ result: text.trim() });
    }

    // Fallback extrativo determinístico local
    if (body.mode === "KEYWORDS") {
      const freq = new Map<string, number>();
      for (const tok of tokenizeForSearch(fullText)) {
        if (tok.length >= 4) {
          freq.set(tok, (freq.get(tok) ?? 0) + 1);
        }
      }
      const top = [...freq.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));
      return NextResponse.json({
        result: top.length ? top.join(", ") : "Geral, Workspace",
      });
    }

    if (body.mode === "CUSTOM_PROMPT") {
      const snippet = body.pageContent
        ? body.pageContent.slice(0, 120)
        : body.pageTitle;
      return NextResponse.json({
        result: `${body.customPrompt ? `[${body.customPrompt.slice(0, 32)}…] ` : ""}${snippet}`,
      });
    }

    const summary = body.pageContent?.trim()
      ? body.pageContent.split(/(?<=[.!?])\s+/)[0].slice(0, 160)
      : `Item "${body.pageTitle}" registrado no banco relacional.`;

    return NextResponse.json({ result: summary });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Erro em AI Autofill",
      },
      { status: 500 }
    );
  }
}
