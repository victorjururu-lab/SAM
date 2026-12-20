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
  discoverFallbackModelForProvider,
  MODEL_RETIRED_ERROR_RE,
} from "@/lib/ai/providers/registry";
import {
  isFirebaseServerEnabled,
  resolveAuthenticatedUser,
  SamAuthError,
} from "@/lib/firebase/admin";
import { generateId } from "@/lib/utils/cn";

const ALLOWED_PROVIDERS = new Set<string>([
  "auto",
  "groq",
  "nvidia",
  "google",
  "mistral",
  "openrouter",
  "cloudflare",
  "cohere",
  "openai",
  "anthropic",
  "ollama",
]);

function isAllowedOllamaUrl(raw?: string): boolean {
  if (!raw || !raw.trim()) return true;
  // Bloqueia SSRF na nuvem: Ollama local só existe no modo computador local
  if (isFirebaseServerEnabled()) return false;
  try {
    const u = new URL(raw.trim());
    return (
      (u.protocol === "http:" || u.protocol === "https:") &&
      (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "::1")
    );
  } catch {
    return false;
  }
}

function buildMaskedKeysMap(rawKeys?: Record<string, string | undefined>) {
  const cfEnv =
    process.env.CLOUDFLARE_AI_KEY ||
    (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN
      ? `${process.env.CLOUDFLARE_ACCOUNT_ID}:${process.env.CLOUDFLARE_API_TOKEN}`
      : undefined);

  // Mascara apenas chaves pessoais do usuário; para chaves de ambiente do servidor,
  // indica apenas que o servidor está ativo sem vazar caracteres das chaves!
  const maskOrServer = (userKey?: string, envKey?: string) => {
    if (userKey && userKey.trim()) return maskKey(userKey.trim());
    if (envKey && envKey.trim()) return "Ativa no servidor";
    return null;
  };

  return {
    groq: maskOrServer(rawKeys?.groq, process.env.GROQ_API_KEY),
    nvidia: maskOrServer(rawKeys?.nvidia, process.env.NVIDIA_API_KEY),
    google: maskOrServer(rawKeys?.google, process.env.GOOGLE_GENERATIVE_AI_API_KEY),
    mistral: maskOrServer(rawKeys?.mistral, process.env.MISTRAL_API_KEY),
    openrouter: maskOrServer(rawKeys?.openrouter, process.env.OPENROUTER_API_KEY),
    cloudflare: maskOrServer(rawKeys?.cloudflare, cfEnv),
    cohere: maskOrServer(rawKeys?.cohere, process.env.COHERE_API_KEY),
    openai: maskOrServer(rawKeys?.openai, process.env.OPENAI_API_KEY),
    anthropic: maskOrServer(rawKeys?.anthropic, process.env.ANTHROPIC_API_KEY),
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
        { error: "Formato de configuração inválido." },
        { status: 400 }
      );
    }
    const body = rawBody as {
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

    if (
      body.provider !== undefined &&
      (typeof body.provider !== "string" || !ALLOWED_PROVIDERS.has(body.provider))
    ) {
      return NextResponse.json(
        { error: "Provedor de IA inválido." },
        { status: 400 }
      );
    }

    const next = await updateUserAiConfigFile(user.uid, (cur) => {
      const updated = { ...cur };
      if (typeof body.provider === "string" && body.provider) {
        updated.provider = body.provider;
      }

      const targetProvider =
        (typeof body.provider === "string" ? body.provider : undefined) ??
        updated.provider ??
        "auto";
      if (body.clearApiKey && targetProvider !== "ollama" && targetProvider !== "auto") {
        updated.keys = { ...(updated.keys ?? {}), [targetProvider]: "" };
      } else if (
        typeof body.apiKey === "string" &&
        body.apiKey.trim() &&
        targetProvider !== "ollama" &&
        targetProvider !== "auto"
      ) {
        updated.keys = {
          ...(updated.keys ?? {}),
          [targetProvider]: body.apiKey.trim(),
        };
      }

      if (typeof body.chatModel === "string") {
        updated.chatModel = body.chatModel.trim() || undefined;
      }
      if (typeof body.fastModel === "string") {
        updated.fastModel = body.fastModel.trim() || undefined;
      }
      if (typeof body.embeddingModel === "string") {
        updated.embeddingModel = body.embeddingModel.trim() || undefined;
      }
      if (typeof body.ollamaBaseUrl === "string") {
        if (!isAllowedOllamaUrl(body.ollamaBaseUrl)) {
          throw new SamAuthError(
            "O provedor Ollama local só pode apontar para localhost quando o SAM está rodando no seu computador.",
            400
          );
        }
        updated.ollamaBaseUrl = body.ollamaBaseUrl.trim() || undefined;
      }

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
    if (MODEL_RETIRED_ERROR_RE.test(msg)) {
      const discovered = await discoverFallbackModelForProvider(
        cand.provider,
        cand.apiKey,
        [modelId]
      );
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
    const text = await request.text();
    if (text.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return NextResponse.json(
          { error: "Corpo da requisição JSON inválido." },
          { status: 400 }
        );
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json(
          { error: "Formato de teste inválido." },
          { status: 400 }
        );
      }
      body = parsed as typeof body;
    }

    if (
      body.targetProvider !== undefined &&
      (typeof body.targetProvider !== "string" ||
        !ALLOWED_PROVIDERS.has(body.targetProvider))
    ) {
      return NextResponse.json(
        { error: "Provedor de IA inválido." },
        { status: 400 }
      );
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

    if (requestedProvider === "ollama" && !isAllowedOllamaUrl(effective.ollamaBaseUrl)) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Ollama local só funciona quando o SAM está rodando no seu computador (localhost).",
          results: [],
        },
        { status: 200 }
      );
    }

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
