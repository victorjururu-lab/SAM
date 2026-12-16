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
  buildCascadeCandidates,
  createModelForProvider,
  discoverBestGroqChatModel,
  discoverBestNvidiaModel,
} from "@/lib/ai/providers/registry";
import {
  resolveAuthenticatedUser,
  SamAuthError,
} from "@/lib/firebase/admin";
import { generateId } from "@/lib/utils/cn";

function buildMaskedKeysMap(rawKeys?: Record<string, string | undefined>) {
  const cfEnv =
    process.env.CLOUDFLARE_AI_KEY ||
    (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN
      ? `${process.env.CLOUDFLARE_ACCOUNT_ID}:${process.env.CLOUDFLARE_API_TOKEN}`
      : undefined);

  return {
    groq: maskKey(rawKeys?.groq || process.env.GROQ_API_KEY),
    nvidia: maskKey(rawKeys?.nvidia || process.env.NVIDIA_API_KEY),
    google: maskKey(rawKeys?.google || process.env.GOOGLE_GENERATIVE_AI_API_KEY),
    mistral: maskKey(rawKeys?.mistral || process.env.MISTRAL_API_KEY),
    openrouter: maskKey(rawKeys?.openrouter || process.env.OPENROUTER_API_KEY),
    cloudflare: maskKey(rawKeys?.cloudflare || cfEnv),
    cohere: maskKey(rawKeys?.cohere || process.env.COHERE_API_KEY),
    openai: maskKey(rawKeys?.openai || process.env.OPENAI_API_KEY),
    anthropic: maskKey(rawKeys?.anthropic || process.env.ANTHROPIC_API_KEY),
  };
}

function getActiveServerProviderIds(): string[] {
  const active: string[] = [];
  if (process.env.GROQ_API_KEY) active.push("Groq");
  if (process.env.NVIDIA_API_KEY) active.push("NVIDIA");
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) active.push("Gemini");
  if (process.env.MISTRAL_API_KEY) active.push("Mistral");
  if (process.env.OPENROUTER_API_KEY) active.push("OpenRouter");
  if (
    process.env.CLOUDFLARE_AI_KEY ||
    (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN)
  ) {
    active.push("Cloudflare");
  }
  if (process.env.COHERE_API_KEY) active.push("Cohere");
  if (process.env.OPENAI_API_KEY) active.push("OpenAI");
  if (process.env.ANTHROPIC_API_KEY) active.push("Claude");
  return active;
}

export async function GET(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    const { raw, effective } = await getEffectiveAiConfigForUser(user.uid);
    const activeServerProviders = getActiveServerProviderIds();

    return NextResponse.json({
      configured: hasConfiguredLlm(effective),
      provider: effective.provider,
      chatModel: effective.chatModel ?? "",
      fastModel: effective.fastModel ?? "",
      embeddingModel: effective.embeddingModel ?? "",
      ollamaBaseUrl: effective.ollamaBaseUrl,
      maskedKeys: buildMaskedKeysMap(raw.keys),
      serverDefaultActive: activeServerProviders.length > 0,
      activeServerProviders,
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

      const targetProvider = body.provider ?? updated.provider ?? "auto";
      if (body.clearApiKey && targetProvider !== "ollama" && targetProvider !== "auto") {
        updated.keys = { ...(updated.keys ?? {}), [targetProvider]: "" };
      } else if (
        body.apiKey &&
        body.apiKey.trim() &&
        targetProvider !== "ollama" &&
        targetProvider !== "auto"
      ) {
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
    const activeServerProviders = getActiveServerProviderIds();
    return NextResponse.json({
      ok: true,
      configured: hasConfiguredLlm(effective),
      provider: effective.provider,
      preferences: effective.preferences,
      memories: next.memories ?? [],
      maskedKeys: buildMaskedKeysMap(next.keys),
      serverDefaultActive: activeServerProviders.length > 0,
      activeServerProviders,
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

interface ProviderTestItem {
  provider: string;
  label: string;
  modelId: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
}

async function testSingleCandidate(
  cand: ReturnType<typeof buildCascadeCandidates>[number]
): Promise<ProviderTestItem> {
  const started = Date.now();
  let model = cand.model;
  let modelId = cand.modelId;

  const runWithTimeout = async (m: typeof model) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      return await generateText({
        model: m,
        prompt: 'Responda apenas com "OK".',
        maxTokens: 12,
        abortSignal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const r = await runWithTimeout(model);
    return {
      provider: cand.provider,
      label: cand.label,
      modelId,
      ok: true,
      latencyMs: Date.now() - started,
      detail: r.text.trim().slice(0, 40) || "OK",
    };
  } catch (testErr) {
    const msg = testErr instanceof Error ? testErr.message : String(testErr);
    if (
      (cand.provider === "groq" || cand.provider === "nvidia") &&
      /does not exist|not found|decommissioned|do not have access/i.test(msg)
    ) {
      const discovered =
        cand.provider === "groq"
          ? await discoverBestGroqChatModel(cand.apiKey, true, [modelId])
          : await discoverBestNvidiaModel(cand.apiKey, [modelId]);
      if (discovered) {
        try {
          modelId = discovered;
          model = createModelForProvider(cand.provider, cand.apiKey, discovered);
          const r = await runWithTimeout(model);
          return {
            provider: cand.provider,
            label: `${cand.provider} · ${discovered}`,
            modelId,
            ok: true,
            latencyMs: Date.now() - started,
            detail: r.text.trim().slice(0, 40) || "OK",
          };
        } catch (retryErr) {
          const rMsg =
            retryErr instanceof Error ? retryErr.message : String(retryErr);
          return {
            provider: cand.provider,
            label: cand.label,
            modelId,
            ok: false,
            latencyMs: Date.now() - started,
            detail: rMsg.slice(0, 140),
          };
        }
      }
    }
    return {
      provider: cand.provider,
      label: cand.label,
      modelId,
      ok: false,
      latencyMs: Date.now() - started,
      detail: msg.slice(0, 140),
    };
  }
}

export async function POST(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    let body: {
      targetProvider?: SamAiProvider;
      apiKey?: string;
      chatModel?: string;
      ollamaBaseUrl?: string;
    } = {};
    try {
      const text = await request.text();
      if (text.trim()) body = JSON.parse(text);
    } catch {
      // corpo vazio permitido
    }

    const { raw, effective: baseEffective } = await getEffectiveAiConfigForUser(
      user.uid
    );

    // Permite testar a chave/modelo ainda digitado na tela antes mesmo de salvar
    const testRaw = {
      ...raw,
      provider: body.targetProvider ?? baseEffective.provider,
      chatModel: body.chatModel !== undefined ? body.chatModel : raw.chatModel,
      ollamaBaseUrl: body.ollamaBaseUrl || raw.ollamaBaseUrl,
      keys: {
        ...(raw.keys ?? {}),
        ...(body.apiKey &&
        body.targetProvider &&
        body.targetProvider !== "auto" &&
        body.targetProvider !== "ollama"
          ? { [body.targetProvider]: body.apiKey.trim() }
          : {}),
      },
    };
    const effective = resolveEffectiveAiConfig(testRaw);

    const requestedProvider = body.targetProvider ?? effective.provider;

    // 1) Modo Automático: testa TODOS os provedores configurados em paralelo!
    if (requestedProvider === "auto") {
      const allCandidates = buildCascadeCandidates(effective);
      // Mantém 1 candidato principal por provedor para o diagnóstico ficar limpo
      const uniqueByProvider = allCandidates.filter(
        (c, idx, arr) => arr.findIndex((x) => x.provider === c.provider) === idx
      );
      if (uniqueByProvider.length === 0) {
        return NextResponse.json(
          {
            ok: false,
            message: "Nenhum provedor com chave configurada no servidor ou na conta.",
            results: [],
          },
          { status: 200 }
        );
      }

      const results = await Promise.all(
        uniqueByProvider.map((cand) => testSingleCandidate(cand))
      );
      const okCount = results.filter((r) => r.ok).length;
      return NextResponse.json({
        ok: okCount > 0,
        message: `${okCount} de ${results.length} provedores funcionando perfeitamente.`,
        results,
      });
    }

    // 2) Provedor individual: testa EXCLUSIVAMENTE o provedor escolhido (sem cair em outro!)
    const allForSelected = buildCascadeCandidates({
      ...effective,
      provider: requestedProvider,
    }).filter((c) => c.provider === requestedProvider);

    if (allForSelected.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          message: `Nenhuma chave configurada para "${requestedProvider}".`,
          results: [],
        },
        { status: 200 }
      );
    }

    const single = await testSingleCandidate(allForSelected[0]);
    return NextResponse.json({
      ok: single.ok,
      provider: single.provider,
      modelId: single.modelId,
      message: single.ok
        ? `Conectado (${single.provider} · ${single.modelId}) em ${single.latencyMs}ms`
        : `Erro em ${single.provider}: ${single.detail}`,
      results: [single],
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
        results: [],
      },
      { status: 200 }
    );
  }
}
