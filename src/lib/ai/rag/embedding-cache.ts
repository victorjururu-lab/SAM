import fs from "node:fs";
import path from "node:path";
import { embedMany } from "ai";
import { getSamEmbeddingModel } from "@/lib/ai/providers/registry";
import type { EffectiveAiConfig } from "@/lib/ai/providers/ai-config";
import type { RagChunkLite } from "@/lib/ai/rag/retrieval";

/**
 * Cache em disco de vetores (embeddings):
 * - Local: Disco X: (`X:/sam/.data/embeddings-cache.json`).
 * - Nuvem (Cloud Run / Firebase App Hosting): `/tmp/sam-data/embeddings-cache.json`.
 */
const DATA_DIR = process.env.K_SERVICE
  ? "/tmp/sam-data"
  : process.env.SAM_DATA_DIR || "X:/sam/.data";
const CACHE_FILE = path.join(DATA_DIR, "embeddings-cache.json");

interface EmbeddingCacheDisk {
  modelKey: string;
  vectors: Record<string, number[]>;
}

let memCache: EmbeddingCacheDisk | null = null;
const queryVecCache = new Map<string, number[]>();

function loadCache(modelKey: string): EmbeddingCacheDisk {
  if (memCache && memCache.modelKey === modelKey) return memCache;
  try {
    const raw = fs.readFileSync(CACHE_FILE, "utf-8");
    const parsed = JSON.parse(raw) as EmbeddingCacheDisk;
    if (parsed && parsed.modelKey === modelKey && parsed.vectors) {
      memCache = parsed;
      return memCache;
    }
  } catch {
    // Novo cache
  }
  memCache = { modelKey, vectors: {} };
  return memCache;
}

function saveCache(cache: EmbeddingCacheDisk) {
  try {
    // Limita o tamanho do cache em disco para manter tudo leve
    const entries = Object.entries(cache.vectors);
    if (entries.length > 5000) {
      cache.vectors = Object.fromEntries(entries.slice(entries.length - 4000));
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${CACHE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cache), "utf-8");
    fs.renameSync(tmp, CACHE_FILE);
  } catch {
    // Ignora falha de escrita em disco
  }
}

/**
 * Gera (ou reaproveita do cache) vetores semânticos reais para os trechos do cofre
 * e para as consultas da pergunta atual. Retorna `null` se não houver provedor de
 * embeddings configurado ou se ocorrer falha (caindo para o motor híbrido local).
 */
export async function getRealEmbeddingsForSearch(params: {
  queries: string[];
  chunks: RagChunkLite[];
  aiConfig?: EffectiveAiConfig;
}): Promise<{
  chunkVectors: Map<string, number[]>;
  queryVectors: number[][];
  modelId: string;
} | null> {
  const emb = getSamEmbeddingModel(params.aiConfig);
  if (!emb) return null;

  const modelKey = `${emb.provider}:${emb.modelId}:${emb.dimensions}`;
  const cache = loadCache(modelKey);

  try {
    const chunkVectors = new Map<string, number[]>();
    const missingChunks: RagChunkLite[] = [];

    for (const c of params.chunks) {
      const key = c.contentHash || c.id;
      const hit = cache.vectors[key];
      if (hit && hit.length > 0) {
        chunkVectors.set(c.id, hit);
      } else {
        missingChunks.push(c);
      }
    }

    // Indexa em lotes os trechos novos (limita a 120 por requisição para manter resposta rápida)
    if (missingChunks.length > 0) {
      const batch = missingChunks.slice(0, 120);
      const values = batch.map(
        (c) => `${c.headingBreadcrumb ? `${c.headingBreadcrumb}: ` : ""}${c.content}`.slice(0, 1200)
      );
      const { embeddings } = await embedMany({
        model: emb.model,
        values,
        abortSignal: AbortSignal.timeout(15000),
      });
      batch.forEach((c, idx) => {
        const vec = embeddings[idx];
        if (vec && vec.length > 0) {
          const rounded = vec.map((n) => Number(n.toFixed(5)));
          const key = c.contentHash || c.id;
          cache.vectors[key] = rounded;
          chunkVectors.set(c.id, rounded);
        }
      });
      saveCache(cache);
    }

    // Vetores das consultas (com cache em memória)
    const missingQueries: Array<{ idx: number; q: string }> = [];
    const queryVectors: number[][] = new Array(params.queries.length);
    params.queries.forEach((q, idx) => {
      const qKey = `${modelKey}::${q.trim().toLowerCase()}`;
      const cached = queryVecCache.get(qKey);
      if (cached) queryVectors[idx] = cached;
      else missingQueries.push({ idx, q });
    });

    if (missingQueries.length > 0) {
      const { embeddings } = await embedMany({
        model: emb.model,
        values: missingQueries.map((x) => x.q),
        abortSignal: AbortSignal.timeout(15000),
      });
      missingQueries.forEach((item, i) => {
        const vec = embeddings[i];
        if (vec) {
          const qKey = `${modelKey}::${item.q.trim().toLowerCase()}`;
          if (queryVecCache.size > 500) queryVecCache.clear();
          queryVecCache.set(qKey, vec);
          queryVectors[item.idx] = vec;
        }
      });
    }

    return {
      chunkVectors,
      queryVectors: queryVectors.filter(Boolean),
      modelId: emb.modelId,
    };
  } catch {
    return null;
  }
}
