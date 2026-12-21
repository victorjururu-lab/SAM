import { NextResponse } from "next/server";
import { generateText } from "ai";
import {
  buildCascadeCandidates,
  createModelForProvider,
  discoverFallbackModelForProvider,
  markCandidateCooldown,
  MODEL_RETIRED_ERROR_RE,
} from "@/lib/ai/providers/registry";
import { tokenizeForSearch } from "@/lib/ai/rag/indexer";
import { getEffectiveAiConfigForUser, hasConfiguredLlm } from "@/lib/ai/providers/ai-config";
import { resolveAuthenticatedUser, SamAuthError } from "@/lib/firebase/admin";

interface AutofillRequest {
  mode: "SUMMARY" | "KEYWORDS" | "CUSTOM_PROMPT";
  customPrompt?: string;
  pageTitle: string;
  pageContent: string;
  vaultId?: string;
}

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
    const body = rawBody as AutofillRequest;
    const pageTitle = typeof body.pageTitle === "string" ? body.pageTitle : "";
    const pageContent = typeof body.pageContent === "string" ? body.pageContent : "";
    const fullText = `${pageTitle}\n${pageContent}`.trim().slice(0, 8000);

    if (
      typeof body.vaultId === "string" &&
      body.vaultId &&
      cfg.preferences.blockedVaultIds.includes(body.vaultId)
    ) {
      return NextResponse.json(
        {
          error:
            "Este cofre está marcado como Privado nas configurações da IA.",
          privacyBlocked: true,
        },
        { status: 403 }
      );
    }

    const safeCustomPrompt =
      typeof body.customPrompt === "string"
        ? body.customPrompt.trim().slice(0, 1200)
        : "";
    const promptMap: Record<AutofillRequest["mode"], string> = {
      SUMMARY: "Resuma este item de banco de dados em no máximo 1 frase curta e informativa (máx 180 caracteres).",
      KEYWORDS: "Extraia de 3 a 5 palavras-chave separadas por vírgula que classifiquem este item. Retorne apenas as palavras-chave.",
      CUSTOM_PROMPT: safeCustomPrompt || "Analise este item de forma objetiva em 1 frase.",
    };
    const promptPrefix =
      typeof body.mode === "string" && Object.hasOwn(promptMap, body.mode)
        ? promptMap[body.mode]
        : null;
    if (!promptPrefix) {
      return NextResponse.json({ error: "Modo de preenchimento inválido." }, { status: 400 });
    }

    if (hasConfiguredLlm(cfg)) {
      const candidates = buildCascadeCandidates(cfg);
      for (const cand of candidates) {
        let model = cand.model;
        let modelId = cand.modelId;
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 18000);
        try {
          const { text } = await generateText({
            model,
            prompt: `${promptPrefix}\n\nITEM:\n${fullText}`,
            abortSignal: ac.signal,
          });
          if (text.trim()) {
            return NextResponse.json({ result: text.trim() });
          }
        } catch (candErr) {
          const msg = candErr instanceof Error ? candErr.message : String(candErr);
          if (MODEL_RETIRED_ERROR_RE.test(msg)) {
            const discovered = await discoverFallbackModelForProvider(
              cand.provider,
              cand.apiKey,
              [modelId]
            );
            if (discovered) {
              const retryAc = new AbortController();
              const retryTimer = setTimeout(() => retryAc.abort(), 18000);
              try {
                modelId = discovered;
                model = createModelForProvider(cand.provider, cand.apiKey, discovered);
                const { text } = await generateText({
                  model,
                  prompt: `${promptPrefix}\n\nITEM:\n${fullText}`,
                  abortSignal: retryAc.signal,
                });
                if (text.trim()) return NextResponse.json({ result: text.trim() });
              } catch {
                // segue para próximo candidato
              } finally {
                clearTimeout(retryTimer);
              }
            }
          }
          if (cfg.provider === "auto") {
            markCandidateCooldown(cand.provider, modelId, 60 * 1000);
          }
        } finally {
          clearTimeout(timer);
        }
      }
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
      const safePrompt =
        typeof body.customPrompt === "string" ? body.customPrompt : "";
      const snippet = pageContent ? pageContent.slice(0, 120) : pageTitle;
      return NextResponse.json({
        result: `${safePrompt ? `[${safePrompt.slice(0, 32)}…] ` : ""}${snippet}`,
      });
    }

    const summary = pageContent.trim()
      ? pageContent.split(/(?<=[.!?])\s+/)[0].slice(0, 160)
      : `Item "${pageTitle}" registrado no banco relacional.`;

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
