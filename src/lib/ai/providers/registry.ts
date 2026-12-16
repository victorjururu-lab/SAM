import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { EmbeddingModel, LanguageModelV1 } from "ai";
import {
  getEffectiveAiConfig,
  type EffectiveAiConfig,
  type SamAiProvider,
} from "@/lib/ai/providers/ai-config";

export type SupportedChatProvider = SamAiProvider;
export type SupportedEmbeddingProvider = "openai" | "google" | "ollama";

/**
 * Fábrica unificada do Motor de IA do SAM via Vercel AI SDK.
 * Alterna entre Google Gemini, OpenAI, Anthropic ou um modelo LOCAL (Ollama).
 */
export function getSamLanguageModel(
  tier: "reasoning" | "fast" = "reasoning",
  overrideConfig?: EffectiveAiConfig
): {
  provider: SupportedChatProvider;
  modelId: string;
  model: LanguageModelV1;
} {
  const cfg = overrideConfig ?? getEffectiveAiConfig();
  const provider = cfg.provider;
  const pick = (reasoning: string, fast: string) =>
    tier === "reasoning" ? cfg.chatModel || reasoning : cfg.fastModel || fast;

  if (provider === "groq") {
    const groq = createOpenAI({
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: cfg.apiKey ?? undefined,
      compatibility: "compatible",
    });
    const modelId = pick("llama-3.3-70b-versatile", "llama-3.1-8b-instant");
    return { provider: "groq", modelId, model: groq(modelId) };
  }

  if (provider === "openai") {
    const openai = createOpenAI({ apiKey: cfg.apiKey ?? undefined });
    const modelId = pick("gpt-4o", "gpt-4o-mini");
    return { provider, modelId, model: openai(modelId) };
  }

  if (provider === "anthropic") {
    const anthropic = createAnthropic({ apiKey: cfg.apiKey ?? undefined });
    const modelId = pick("claude-3-7-sonnet-latest", "claude-3-5-haiku-latest");
    return { provider, modelId, model: anthropic(modelId) };
  }

  if (provider === "ollama") {
    const ollama = createOpenAI({
      baseURL: cfg.ollamaBaseUrl,
      apiKey: "ollama",
      compatibility: "compatible",
    });
    const modelId = pick("llama3.1", "llama3.1");
    return { provider, modelId, model: ollama(modelId) };
  }

  const google = createGoogleGenerativeAI({ apiKey: cfg.apiKey ?? undefined });
  // gemini-3.5-flash-lite é o modelo gratuito atual recomendado pelo Google AI Studio
  const modelId = pick("gemini-3.5-flash-lite", "gemini-3.5-flash-lite");
  return { provider: "google", modelId, model: google(modelId) };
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
  if (!cfg.apiKey) return null;
  const dimensions = Number(process.env.AI_EMBEDDING_DIMENSIONS ?? "768");

  if (cfg.provider === "openai") {
    const openai = createOpenAI({ apiKey: cfg.apiKey });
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

  if (cfg.provider === "google") {
    const google = createGoogleGenerativeAI({ apiKey: cfg.apiKey });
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
