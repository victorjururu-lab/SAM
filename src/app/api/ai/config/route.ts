import { NextResponse } from "next/server";
import { generateText } from "ai";
import {
  DEFAULT_PREFERENCES,
  getEffectiveAiConfigForUser,
  hasConfiguredLlm,
  maskKey,
  resolveEffectiveAiConfig,
  updateUserAiConfigFile,
  type SamAiPreferences,
  type SamAiProvider,
} from "@/lib/ai/providers/ai-config";
import {
  createGroqModelById,
  discoverBestGroqChatModel,
  getSamLanguageModel,
} from "@/lib/ai/providers/registry";
import {
  resolveAuthenticatedUser,
  SamAuthError,
} from "@/lib/firebase/admin";
import { generateId } from "@/lib/utils/cn";

export async function GET(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    const { raw, effective } = await getEffectiveAiConfigForUser(user.uid);

    return NextResponse.json({
      configured: hasConfiguredLlm(effective),
      provider: effective.provider,
      chatModel: effective.chatModel ?? "",
      fastModel: effective.fastModel ?? "",
      embeddingModel: effective.embeddingModel ?? "",
      ollamaBaseUrl: effective.ollamaBaseUrl,
      maskedKeys: {
        groq: maskKey(raw.keys?.groq || process.env.GROQ_API_KEY),
        google: maskKey(raw.keys?.google || process.env.GOOGLE_GENERATIVE_AI_API_KEY),
        openai: maskKey(raw.keys?.openai || process.env.OPENAI_API_KEY),
        anthropic: maskKey(raw.keys?.anthropic || process.env.ANTHROPIC_API_KEY),
      },
      serverDefaultActive: Boolean(
        process.env.GROQ_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY
      ),
      preferences: effective.preferences,
      memories: effective.memories,
    });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Erro ao ler configurações." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    const body = (await request.json()) as {
      provider?: SamAiProvider;
      apiKey?: string;
      clearApiKey?: boolean;
      chatModel?: string;
      fastModel?: string;
      embeddingModel?: string;
      ollamaBaseUrl?: string;
      preferences?: Partial<SamAiPreferences>;
      addMemory?: string;
      removeMemoryId?: string;
      toggleBlockedVaultId?: string;
    };

    const next = await updateUserAiConfigFile(user.uid, (cur) => {
      const updated = { ...cur };
      if (body.provider) updated.provider = body.provider;

      const targetProvider = body.provider ?? updated.provider ?? "google";
      if (body.clearApiKey && targetProvider !== "ollama") {
        updated.keys = { ...(updated.keys ?? {}), [targetProvider]: "" };
      } else if (body.apiKey && body.apiKey.trim() && targetProvider !== "ollama") {
        updated.keys = {
          ...(updated.keys ?? {}),
          [targetProvider]: body.apiKey.trim(),
        };
      }

      if (body.chatModel !== undefined) updated.chatModel = body.chatModel.trim() || undefined;
      if (body.fastModel !== undefined) updated.fastModel = body.fastModel.trim() || undefined;
      if (body.embeddingModel !== undefined)
        updated.embeddingModel = body.embeddingModel.trim() || undefined;
      if (body.ollamaBaseUrl !== undefined)
        updated.ollamaBaseUrl = body.ollamaBaseUrl.trim() || undefined;

      if (body.preferences) {
        updated.preferences = {
          ...DEFAULT_PREFERENCES,
          ...(updated.preferences ?? {}),
          ...body.preferences,
        };
      }

      if (body.toggleBlockedVaultId) {
        const prefs = { ...DEFAULT_PREFERENCES, ...(updated.preferences ?? {}) };
        const exists = prefs.blockedVaultIds.includes(body.toggleBlockedVaultId);
        prefs.blockedVaultIds = exists
          ? prefs.blockedVaultIds.filter((id) => id !== body.toggleBlockedVaultId)
          : [...prefs.blockedVaultIds, body.toggleBlockedVaultId];
        updated.preferences = prefs;
      }

      if (body.addMemory && body.addMemory.trim()) {
        const curMems = updated.memories ?? [];
        updated.memories = [
          ...curMems.slice(-24),
          {
            id: generateId("mem"),
            text: body.addMemory.trim().slice(0, 160),
            createdAt: new Date().toISOString(),
          },
        ];
      }

      if (body.removeMemoryId) {
        updated.memories = (updated.memories ?? []).filter(
          (m) => m.id !== body.removeMemoryId
        );
      }

      return updated;
    });

    const effective = resolveEffectiveAiConfig(next);
    return NextResponse.json({
      ok: true,
      configured: hasConfiguredLlm(effective),
      provider: effective.provider,
      preferences: effective.preferences,
      memories: next.memories ?? [],
      maskedKeys: {
        groq: maskKey(next.keys?.groq || process.env.GROQ_API_KEY),
        google: maskKey(next.keys?.google || process.env.GOOGLE_GENERATIVE_AI_API_KEY),
        openai: maskKey(next.keys?.openai || process.env.OPENAI_API_KEY),
        anthropic: maskKey(next.keys?.anthropic || process.env.ANTHROPIC_API_KEY),
      },
      serverDefaultActive: Boolean(
        process.env.GROQ_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY
      ),
    });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao salvar configurações." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    const { effective } = await getEffectiveAiConfigForUser(user.uid);
    if (!hasConfiguredLlm(effective)) {
      return NextResponse.json(
        { ok: false, message: "Nenhuma chave configurada ainda (usando modo local)." },
        { status: 200 }
      );
    }
    let { model, provider, modelId } = getSamLanguageModel("fast", effective);
    let text = "";
    try {
      const r = await generateText({
        model,
        prompt: 'Responda apenas com "OK".',
        maxTokens: 12,
      });
      text = r.text;
    } catch (testErr) {
      if (provider === "groq" && effective.apiKey) {
        const discovered = await discoverBestGroqChatModel(effective.apiKey, true);
        if (discovered) {
          modelId = discovered;
          model = createGroqModelById(effective.apiKey, discovered);
          const r = await generateText({
            model,
            prompt: 'Responda apenas com "OK".',
            maxTokens: 12,
          });
          text = r.text;
        } else {
          throw testErr;
        }
      } else {
        throw testErr;
      }
    }
    return NextResponse.json({
      ok: true,
      provider,
      modelId,
      message: `Conectado com sucesso (${provider} / ${modelId}): ${text.trim()}`,
    });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        ok: false,
        message:
          err instanceof Error
            ? `Não foi possível conectar: ${err.message}`
            : "Falha ao testar conexão.",
      },
      { status: 200 }
    );
  }
}
