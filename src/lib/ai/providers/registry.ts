import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { EmbeddingModel, LanguageModelV1 } from "ai";
import {
  CASCADE_PROVIDER_ORDER,
  getEffectiveAiConfig,
  type EffectiveAiConfig,
  type SamAiProvider,
  type SamCloudKeyProvider,
} from "@/lib/ai/providers/ai-config";

export type SupportedChatProvider = SamAiProvider;
export type SupportedEmbeddingProvider = "openai" | "google" | "ollama";

export interface CascadeCandidate {
  provider: Exclude<SamAiProvider, "auto">;
  modelId: string;
  apiKey: string;
  model: LanguageModelV1;
  maxContextChars: number;
  maxPerPageChars: number;
  allowMultiStepTools: boolean;
  label: string;
}

// Cooldown (Circuit Breaker) em memória: quando um provedor atinge 429/cota,
// pula ele automaticamente pelos próximos minutos para responder em milissegundos no próximo!
const cooldownUntilMap = new Map<string, number>();

export function markCandidateCooldown(
  provider: string,
  modelId: string,
  durationMs: number
) {
  const key = `${provider}:${modelId}`;
  cooldownUntilMap.set(key, Date.now() + durationMs);
}

export function isCandidateInCooldown(provider: string, modelId: string): boolean {
  const key = `${provider}:${modelId}`;
  const until = cooldownUntilMap.get(key);
  if (!until) return false;
  if (Date.now() >= until) {
    cooldownUntilMap.delete(key);
    return false;
  }
  return true;
}

const discoveredModelCache = new Map<string, { id: string; ts: number }>();
const DISCOVERY_TTL_MS = 30 * 60 * 1000;

/**
 * Descobre automaticamente o melhor modelo de texto ativo em provedores OpenAI-compatíveis
 * (Groq, Cerebras, Mistral) via `/models` caso algum nome mude ou seja aposentado.
 */
export async function discoverOpenAiCompatibleModel(params: {
  cacheKey: string;
  modelsUrl: string;
  apiKey: string;
  preferredPatterns: RegExp[];
  excludeIds?: string[];
}): Promise<string | null> {
  const excluded = new Set((params.excludeIds ?? []).map((x) => x.toLowerCase()));
  if (excluded.size === 0) {
    const cached = discoveredModelCache.get(params.cacheKey);
    if (cached && Date.now() - cached.ts < DISCOVERY_TTL_MS) {
      return cached.id;
    }
  }

  try {
    const res = await fetch(params.modelsUrl, {
      headers: { Authorization: `Bearer ${params.apiKey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      data?: Array<{ id: string; active?: boolean }>;
    };
    const allIds = (data.data ?? [])
      .filter((m) => m.active !== false && m.id)
      .map((m) => m.id)
      .filter(
        (id) =>
          !excluded.has(id.toLowerCase()) &&
          !/whisper|tts|orpheus|guard|safeguard|prompt-guard|embed|moderation|distil-whisper|playai|ocr|pixtral|audio/i.test(
            id
          )
      );

    if (allIds.length === 0) return null;

    for (const pattern of params.preferredPatterns) {
      const hit = allIds.find((id) => pattern.test(id));
      if (hit) {
        if (excluded.size === 0) {
          discoveredModelCache.set(params.cacheKey, { id: hit, ts: Date.now() });
        }
        return hit;
      }
    }

    const fallback = allIds[0];
    if (excluded.size === 0) {
      discoveredModelCache.set(params.cacheKey, { id: fallback, ts: Date.now() });
    }
    return fallback;
  } catch {
    return null;
  }
}

export async function discoverBestGroqChatModel(
  apiKey: string,
  preferFast = false,
  excludeIds: string[] = []
): Promise<string | null> {
  return discoverOpenAiCompatibleModel({
    cacheKey: `groq:${preferFast ? "fast" : "reasoning"}`,
    modelsUrl: "https://api.groq.com/openai/v1/models",
    apiKey,
    excludeIds,
    preferredPatterns: preferFast
      ? [
          /^openai\/gpt-oss-20b$/i,
          /^llama-3\.1-8b-instant$/i,
          /^openai\/gpt-oss-120b$/i,
          /qwen/i,
          /llama-4/i,
          /llama/i,
        ]
      : [
          /^openai\/gpt-oss-120b$/i,
          /^openai\/gpt-oss-20b$/i,
          /llama-4/i,
          /qwen/i,
          /llama-3\.3/i,
          /llama-3\.1/i,
          /llama/i,
        ],
  });
}

export async function discoverBestNvidiaModel(
  apiKey: string,
  excludeIds: string[] = []
): Promise<string | null> {
  return discoverOpenAiCompatibleModel({
    cacheKey: "nvidia:reasoning",
    modelsUrl: "https://integrate.api.nvidia.com/v1/models",
    apiKey,
    excludeIds,
    preferredPatterns: [
      /^nvidia\/nemotron-3\.5-super-vl-120b/i,
      /^nvidia\/nemotron-3\.5-bolt/i,
      /^meta\/llama-3\.3-70b/i,
      /^meta\/llama-4/i,
      /^nvidia\/nemotron-3-ultra/i,
      /^z-ai\/glm/i,
    ],
  });
}

export async function discoverBestMistralModel(
  apiKey: string,
  excludeIds: string[] = []
): Promise<string | null> {
  return discoverOpenAiCompatibleModel({
    cacheKey: "mistral:reasoning",
    modelsUrl: "https://api.mistral.ai/v1/models",
    apiKey,
    excludeIds,
    preferredPatterns: [
      /^mistral-small-latest$/i,
      /^mistral-small-/i,
      /^ministral-8b-latest$/i,
      /^ministral-8b-/i,
      /^ministral-14b/i,
      /^mistral-medium-latest$/i,
      /^open-mistral-nemo/i,
      /^mistral-large/i,
    ],
  });
}

export async function discoverBestCloudflareModel(
  apiKey: string,
  excludeIds: string[] = []
): Promise<string | null> {
  const sep = apiKey.indexOf(":");
  if (sep <= 0) return null;
  const accountId = apiKey.slice(0, sep).trim();
  const token = apiKey.slice(sep + 1).trim();
  if (!accountId || !token) return null;

  const excluded = new Set(excludeIds.map((x) => x.toLowerCase()));
  if (excluded.size === 0) {
    const cached = discoveredModelCache.get("cloudflare:reasoning");
    if (cached && Date.now() - cached.ts < DISCOVERY_TTL_MS) {
      return cached.id;
    }
  }

  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/models/search?task=Text%20Generation&per_page=50`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      result?: Array<{ name?: string }>;
    };
    const allIds = (data.result ?? [])
      .map((m) => m.name ?? "")
      .filter(
        (id) =>
          Boolean(id) &&
          !excluded.has(id.toLowerCase()) &&
          !/guard|embed|lora|audio|whisper/i.test(id)
      );
    if (allIds.length === 0) return null;

    const preferredPatterns = [
      /llama-3\.3-70b-instruct-fp8-fast/i,
      /mistral-small-3\.1-24b-instruct/i,
      /llama-4-scout/i,
      /gemma-4/i,
      /gpt-oss-20b/i,
      /gpt-oss-120b/i,
      /llama-3/i,
    ];
    for (const pattern of preferredPatterns) {
      const hit = allIds.find((id) => pattern.test(id));
      if (hit) {
        if (excluded.size === 0) {
          discoveredModelCache.set("cloudflare:reasoning", { id: hit, ts: Date.now() });
        }
        return hit;
      }
    }
    return allIds[0];
  } catch {
    return null;
  }
}

export const MODEL_RETIRED_ERROR_RE =
  /410|gone|end of life|deprecated|no longer available|does not exist|not found|decommissioned|do not have access|invalid model|unknown model/i;

export async function discoverFallbackModelForProvider(
  provider: Exclude<SamAiProvider, "auto">,
  apiKey: string,
  excludeIds: string[] = []
): Promise<string | null> {
  if (provider === "groq") {
    return discoverBestGroqChatModel(apiKey, false, excludeIds);
  }
  if (provider === "nvidia") {
    return discoverBestNvidiaModel(apiKey, excludeIds);
  }
  if (provider === "mistral") {
    return discoverBestMistralModel(apiKey, excludeIds);
  }
  if (provider === "cloudflare") {
    return discoverBestCloudflareModel(apiKey, excludeIds);
  }
  return null;
}

export function createModelForProvider(
  provider: Exclude<SamAiProvider, "auto">,
  apiKey: string,
  modelId: string,
  ollamaBaseUrl = "http://localhost:11434/v1"
): LanguageModelV1 {
  if (provider === "groq") {
    const groq = createOpenAI({
      baseURL: "https://api.groq.com/openai/v1",
      apiKey,
      compatibility: "compatible",
    });
    return groq.chat(modelId);
  }

  if (provider === "nvidia") {
    const nvidia = createOpenAI({
      baseURL: "https://integrate.api.nvidia.com/v1",
      apiKey,
      compatibility: "compatible",
    });
    return nvidia.chat(modelId);
  }

  if (provider === "mistral") {
    const mistral = createOpenAI({
      baseURL: "https://api.mistral.ai/v1",
      apiKey,
      compatibility: "compatible",
    });
    return mistral.chat(modelId);
  }

  if (provider === "openrouter") {
    const openrouter = createOpenAI({
      baseURL: "https://openrouter.ai/api/v1",
      apiKey,
      compatibility: "compatible",
      headers: {
        "HTTP-Referer": "https://sam--sam-4415d.us-east4.hosted.app",
        "X-Title": "SAM Workspace",
      },
    });
    return openrouter.chat(modelId);
  }

  if (provider === "cloudflare") {
    // Formato aceito: "ACCOUNT_ID:API_TOKEN"
    const sep = apiKey.indexOf(":");
    const accountId = sep > 0 ? apiKey.slice(0, sep).trim() : "";
    const token = sep > 0 ? apiKey.slice(sep + 1).trim() : apiKey.trim();
    const cf = createOpenAI({
      baseURL: `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
      apiKey: token,
      compatibility: "compatible",
    });
    return cf.chat(modelId);
  }

  if (provider === "cohere") {
    const cohere = createOpenAI({
      baseURL: "https://api.cohere.ai/compatibility/v1",
      apiKey,
      compatibility: "compatible",
    });
    return cohere.chat(modelId);
  }

  if (provider === "openai") {
    const openai = createOpenAI({ apiKey });
    return openai(modelId);
  }

  if (provider === "anthropic") {
    const anthropic = createAnthropic({ apiKey });
    return anthropic(modelId);
  }

  if (provider === "ollama") {
    const ollama = createOpenAI({
      baseURL: ollamaBaseUrl,
      apiKey: "ollama",
      compatibility: "compatible",
    });
    return ollama.chat(modelId);
  }

  const google = createGoogleGenerativeAI({ apiKey });
  return google(modelId);
}

export function createGroqModelById(apiKey: string, modelId: string): LanguageModelV1 {
  return createModelForProvider("groq", apiKey, modelId);
}

function defaultModelsForCloudProvider(
  provider: SamCloudKeyProvider,
  customModel?: string
): Array<{
  modelId: string;
  maxContextChars: number;
  maxPerPageChars: number;
  allowMultiStepTools: boolean;
  label: string;
}> {
  if (provider === "groq") {
    const primary = customModel || "openai/gpt-oss-120b";
    const list = [
      {
        modelId: primary,
        maxContextChars: 11500,
        maxPerPageChars: 2800,
        allowMultiStepTools: false,
        label: `Groq · ${primary.replace(/^openai\//i, "")}`,
      },
    ];
    if (!customModel) {
      list.push({
        modelId: "openai/gpt-oss-20b",
        maxContextChars: 11500,
        maxPerPageChars: 2800,
        allowMultiStepTools: false,
        label: "Groq · gpt-oss-20b",
      });
    }
    return list;
  }

  if (provider === "nvidia") {
    const primary = customModel || "nvidia/nemotron-3.5-super-vl-120b-a12b";
    const list = [
      {
        modelId: primary,
        maxContextChars: 18000,
        maxPerPageChars: 3800,
        allowMultiStepTools: false,
        label: `NVIDIA · ${primary.replace(/^[^/]+\//i, "")}`,
      },
    ];
    if (!customModel) {
      list.push({
        modelId: "nvidia/nemotron-3.5-bolt-e4b",
        maxContextChars: 14000,
        maxPerPageChars: 3200,
        allowMultiStepTools: false,
        label: "NVIDIA · nemotron-3.5-bolt",
      });
    }
    return list;
  }

  if (provider === "cloudflare") {
    const primary = customModel || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
    const list = [
      {
        modelId: primary,
        maxContextChars: 14000,
        maxPerPageChars: 3200,
        allowMultiStepTools: false,
        label: "Cloudflare · Llama 3.3 70B",
      },
    ];
    if (!customModel) {
      list.push({
        modelId: "@cf/mistralai/mistral-small-3.1-24b-instruct",
        maxContextChars: 12000,
        maxPerPageChars: 2800,
        allowMultiStepTools: false,
        label: "Cloudflare · Mistral Small 24B",
      });
    }
    return list;
  }

  if (provider === "cohere") {
    const id = customModel || "command-a-03-2025";
    return [
      {
        modelId: id,
        maxContextChars: 16000,
        maxPerPageChars: 3600,
        allowMultiStepTools: false,
        label: `Cohere · ${id}`,
      },
    ];
  }

  if (provider === "google") {
    const id = customModel || "gemini-3.5-flash-lite";
    return [
      {
        modelId: id,
        maxContextChars: 28000,
        maxPerPageChars: 4500,
        allowMultiStepTools: false,
        label: `Gemini · ${id}`,
      },
    ];
  }

  if (provider === "mistral") {
    const primary = customModel || "mistral-small-latest";
    const list = [
      {
        modelId: primary,
        maxContextChars: 18000,
        maxPerPageChars: 3800,
        allowMultiStepTools: false,
        label: `Mistral · ${primary}`,
      },
    ];
    if (!customModel) {
      list.push({
        modelId: "ministral-8b-latest",
        maxContextChars: 14000,
        maxPerPageChars: 3200,
        allowMultiStepTools: false,
        label: "Mistral · ministral-8b",
      });
    }
    return list;
  }

  if (provider === "openrouter") {
    const id = customModel || "openrouter/free";
    return [
      {
        modelId: id,
        maxContextChars: 14000,
        maxPerPageChars: 3200,
        allowMultiStepTools: false,
        label: `OpenRouter · ${id === "openrouter/free" ? "Grátis" : id}`,
      },
    ];
  }

  if (provider === "openai") {
    const id = customModel || "gpt-4o";
    return [
      {
        modelId: id,
        maxContextChars: 28000,
        maxPerPageChars: 4500,
        allowMultiStepTools: true,
        label: `ChatGPT · ${id}`,
      },
    ];
  }

  // anthropic
  const id = customModel || "claude-3-7-sonnet-latest";
  return [
    {
      modelId: id,
      maxContextChars: 28000,
      maxPerPageChars: 4500,
      allowMultiStepTools: true,
      label: `Claude · ${id}`,
    },
  ];
}

/**
 * Monta a fila de provedores candidatos:
 * - Em modo "auto": ativa a cascata automática multi-provedor (Groq -> NVIDIA -> Gemini -> Mistral -> OpenRouter -> Cloudflare -> Cohere...).
 * - Em modo específico (provedor escolhido manualmente): usa EXCLUSIVAMENTE o provedor selecionado pelo usuário, sem cair silenciosamente em outro.
 */
export function buildCascadeCandidates(
  cfg: EffectiveAiConfig,
  opts?: { hasVisualAttachments?: boolean }
): CascadeCandidate[] {
  if (cfg.provider === "ollama") {
    const id = cfg.chatModel || "llama3.1";
    return [
      {
        provider: "ollama",
        modelId: id,
        apiKey: "ollama",
        model: createModelForProvider("ollama", "ollama", id, cfg.ollamaBaseUrl),
        maxContextChars: 14000,
        maxPerPageChars: 3200,
        allowMultiStepTools: false,
        label: `Ollama · ${id}`,
      },
    ];
  }

  const orderedProviders: SamCloudKeyProvider[] = [];
  const pushUnique = (p: SamCloudKeyProvider) => {
    if (cfg.availableKeys[p] && !orderedProviders.includes(p)) {
      orderedProviders.push(p);
    }
  };

  if (cfg.provider === "auto") {
    // Se há fotos/PDFs anexos e Gemini/OpenAI/Anthropic está disponível, prioriza provedor multimodal!
    if (opts?.hasVisualAttachments) {
      pushUnique("google");
      pushUnique("openai");
      pushUnique("anthropic");
    }

    // Todos os provedores configurados entram na cascata automática de reserva
    for (const p of CASCADE_PROVIDER_ORDER) {
      pushUnique(p);
    }
  } else {
    // Modo manual: respeita estritamente o provedor escolhido pelo usuário (sem cascata para outros provedores)
    pushUnique(cfg.provider);
  }

  const candidates: CascadeCandidate[] = [];
  for (const p of orderedProviders) {
    const key = cfg.availableKeys[p];
    if (!key) continue;
    // Cloudflare requer formato "ACCOUNT_ID:API_TOKEN"
    if (p === "cloudflare" && !key.includes(":")) continue;
    const custom = cfg.provider === p ? cfg.chatModel : undefined;
    const defs = defaultModelsForCloudProvider(p, custom);
    for (const d of defs) {
      candidates.push({
        provider: p,
        modelId: d.modelId,
        apiKey: key,
        model: createModelForProvider(p, key, d.modelId, cfg.ollamaBaseUrl),
        maxContextChars: d.maxContextChars,
        maxPerPageChars: d.maxPerPageChars,
        allowMultiStepTools: d.allowMultiStepTools,
        label: d.label,
      });
    }
  }

  // No modo manual, retorna diretamente sem reordenar por cooldown
  if (cfg.provider !== "auto") {
    return candidates;
  }

  // No modo automático, coloca os provedores que NÃO estão em cooldown na frente; os em cooldown ficam no fim como último recurso
  const fresh = candidates.filter(
    (c) => !isCandidateInCooldown(c.provider, c.modelId)
  );
  const cooling = candidates.filter((c) =>
    isCandidateInCooldown(c.provider, c.modelId)
  );
  return [...fresh, ...cooling];
}

/**
 * Fábrica unificada do Motor de IA do SAM via Vercel AI SDK (usada em inline, autofill e teste rápido).
 */
export function getSamLanguageModel(
  tier: "reasoning" | "fast" = "reasoning",
  overrideConfig?: EffectiveAiConfig
): {
  provider: Exclude<SamAiProvider, "auto">;
  modelId: string;
  model: LanguageModelV1;
} {
  const cfg = overrideConfig ?? getEffectiveAiConfig();
  const candidates = buildCascadeCandidates(cfg);
  if (candidates.length > 0) {
    const chosen =
      tier === "fast" && candidates.length > 1 && candidates[0].provider === "groq"
        ? candidates.find((c) => c.modelId.includes("20b")) ?? candidates[0]
        : candidates[0];
    return {
      provider: chosen.provider,
      modelId: chosen.modelId,
      model: chosen.model,
    };
  }

  // Fallback padrão caso sem chave
  const google = createGoogleGenerativeAI({ apiKey: cfg.apiKey ?? undefined });
  return {
    provider: "google",
    modelId: "gemini-3.5-flash-lite",
    model: google("gemini-3.5-flash-lite"),
  };
}

/**
 * Modelo de Embeddings (busca por significado).
 */
export function getSamEmbeddingModel(overrideConfig?: EffectiveAiConfig): {
  provider: SupportedEmbeddingProvider;
  modelId: string;
  dimensions: number;
  model: EmbeddingModel<string>;
} | null {
  const cfg = overrideConfig ?? getEffectiveAiConfig();
  const dimensions = Number(process.env.AI_EMBEDDING_DIMENSIONS ?? "768");

  if (cfg.availableKeys.openai) {
    const openai = createOpenAI({ apiKey: cfg.availableKeys.openai });
    const modelId = cfg.embeddingModel || "text-embedding-3-small";
    return {
      provider: "openai",
      modelId,
      dimensions,
      model: openai.embedding(modelId, { dimensions }),
    };
  }

  if (cfg.provider === "ollama") {
    const ollama = createOpenAI({
      baseURL: cfg.ollamaBaseUrl,
      apiKey: "ollama",
      compatibility: "compatible",
    });
    const modelId = cfg.embeddingModel || "nomic-embed-text";
    return {
      provider: "ollama",
      modelId,
      dimensions,
      model: ollama.embedding(modelId),
    };
  }

  if (cfg.availableKeys.google) {
    const google = createGoogleGenerativeAI({ apiKey: cfg.availableKeys.google });
    const modelId = cfg.embeddingModel || "gemini-embedding-001";
    return {
      provider: "google",
      modelId,
      dimensions,
      model: google.textEmbeddingModel(modelId, {
        outputDimensionality: dimensions,
      }),
    };
  }

  return null;
}
