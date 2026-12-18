import type { SamAiCitationItem, SamAiConfidence, SamPage, SamRagChunk } from "@/types/workspace";
import { computeDeterministicEmbedding, cosineSimilarity } from "@/lib/ai/rag/indexer";
import {
  detectMentionedMonth,
  detectQuestionType,
  expandStemsWithSynonyms,
  hasDateMention,
  hasNumberOrMoney,
  normalizeText,
  parseTimeRange,
  stemPt,
  stemTokens,
  tokenize,
  type QuestionType,
  type TimeRange,
} from "@/lib/ai/rag/text-analysis";

/**
 * Motor de Busca do Assistente SAM — busca híbrida de alta precisão:
 *  1. BM25 (palavras-chave com peso por raridade) sobre radicais em português + sinônimos
 *  2. Similaridade semântica (embeddings reais do provedor de IA, ou vetor local)
 *  3. Bônus quando a pergunta cita o título/apelido de uma nota ou uma #tag
 *  4. Fusão por Reciprocal Rank Fusion (RRF) + ajustes pelo tipo de pergunta e período
 *  5. Diversificação (MMR) e expansão de contexto com os trechos vizinhos
 *  6. Cálculo de confiança (para a IA admitir quando não encontrou)
 */

export type RagChunkLite = Omit<SamRagChunk, "embedding"> & { embedding?: number[] };

export interface RetrievalHit {
  chunk: RagChunkLite;
  page: SamPage;
  score: number;
  bm25: number;
  semantic: number;
  coverage: number;
  matchedTerms: string[];
  /** Trecho com os vizinhos imediatos (antes/depois) para dar contexto completo */
  contextText: string;
}

export interface QueryAnalysis {
  original: string;
  questionType: QuestionType;
  coreStems: string[];
  synonymStems: string[];
  extraStems: string[];
  timeRange: TimeRange | null;
  mentionedMonth: number | null;
  mentionedTags: string[];
  mentionedPageIds: string[];
}

export interface RetrievalResult {
  hits: RetrievalHit[];
  analysis: QueryAnalysis;
  confidence: SamAiConfidence;
}

export interface RetrievalOptions {
  query: string;
  /** Reformulações adicionais da pergunta (da IA ou do histórico da conversa) */
  extraQueries?: string[];
  chunks: RagChunkLite[];
  pages: SamPage[];
  scopeType?: "WORKSPACE" | "PAGE_SUBTREE" | "DATABASE";
  scopePageId?: string | null;
  scopeDatabaseId?: string | null;
  topK?: number;
  candidatePool?: number;
  /** Vetores reais (embeddings do provedor) por id de trecho */
  chunkVectors?: Map<string, number[]> | null;
  /** Vetores reais das consultas */
  queryVectors?: number[][] | null;
  now?: Date;
  maxPerPage?: number;
}

interface DocStats {
  chunk: RagChunkLite;
  page: SamPage;
  tf: Map<string, number>;
  titleStems: Set<string>;
  length: number;
  detVec: number[];
}

interface CachedDocCore {
  tf: Map<string, number>;
  titleStems: Set<string>;
  length: number;
  detVec: number[];
}

const MAX_DOC_CACHE_ENTRIES = 4500;
const docStatsCache = new Map<string, CachedDocCore>();

function getCachedDocCore(chunk: RagChunkLite, page: SamPage): CachedDocCore {
  const titleSig = `${page.title}|${(page.aliases ?? []).join(",")}|${(page.tags ?? []).join(",")}`;
  const chunkSig = chunk.contentHash || `${chunk.content.length}:${chunk.content.slice(0, 48)}`;
  const cacheKey = `${chunk.id}::${chunkSig}::${chunk.headingBreadcrumb}::${titleSig}`;

  const hit = docStatsCache.get(cacheKey);
  if (hit) return hit;

  const titleText = `${page.title} ${(page.aliases ?? []).join(" ")} ${(page.tags ?? []).join(" ")}`;
  const titleStemList = stemTokens(titleText);
  const bodyStems = stemTokens(`${chunk.headingBreadcrumb} ${chunk.content}`);
  const tf = new Map<string, number>();
  for (const s of bodyStems) tf.set(s, (tf.get(s) ?? 0) + 1);
  for (const s of titleStemList) tf.set(s, (tf.get(s) ?? 0) + 1.5);

  const detVec = chunk.embedding?.length
    ? chunk.embedding
    : computeDeterministicEmbedding(`${chunk.headingBreadcrumb} ${chunk.content}`);

  const core: CachedDocCore = {
    tf,
    titleStems: new Set(titleStemList),
    length: bodyStems.length + titleStemList.length,
    detVec,
  };

  if (docStatsCache.size >= MAX_DOC_CACHE_ENTRIES) {
    const dropCount = Math.floor(MAX_DOC_CACHE_ENTRIES * 0.25);
    let dropped = 0;
    for (const k of docStatsCache.keys()) {
      docStatsCache.delete(k);
      if (++dropped >= dropCount) break;
    }
  }
  docStatsCache.set(cacheKey, core);
  return core;
}

function inScope(
  c: RagChunkLite,
  p: SamPage,
  opts: RetrievalOptions,
  pagesById: Map<string, SamPage>
): boolean {
  const scope = opts.scopeType ?? "WORKSPACE";
  if (scope === "PAGE_SUBTREE" && opts.scopePageId) {
    const root = pagesById.get(opts.scopePageId);
    const prefix = root ? `${root.ancestryPath}${root.id}/` : null;
    return c.pageId === opts.scopePageId || (prefix !== null && c.ancestryPath.startsWith(prefix));
  }
  if (scope === "DATABASE" && opts.scopeDatabaseId) {
    return c.databaseId === opts.scopeDatabaseId || p.parentDatabaseId === opts.scopeDatabaseId;
  }
  return true;
}

export function analyzeQuery(
  query: string,
  pages: SamPage[],
  extraQueries: string[] = [],
  now = new Date()
): QueryAnalysis {
  const coreStems = [...new Set(stemTokens(query))];
  const extraStems = [
    ...new Set(extraQueries.flatMap((q) => stemTokens(q)).filter((s) => !coreStems.includes(s))),
  ];
  const synonymStems = expandStemsWithSynonyms([...coreStems]).filter(
    (s) => !extraStems.includes(s)
  );
  const qNorm = ` ${normalizeText(query)} `;

  const allTags = new Set(pages.flatMap((p) => p.tags ?? []).map((t) => normalizeText(t)));
  const mentionedTags = [...allTags].filter(
    (t) => qNorm.includes(`#${t}`) || (t.length >= 4 && qNorm.includes(` ${t} `))
  );

  const mentionedPageIds = pages
    .filter((p) => !p.isInTrash && p.kind !== "FOLDER")
    .filter((p) =>
      [p.title, ...(p.aliases ?? [])].some((name) => {
        const n = normalizeText(name);
        if (n.length < 4) return false;
        if (qNorm.includes(` ${n} `)) return true;
        // Título com várias palavras: basta que as palavras fortes apareçam
        const strong = tokenize(name).filter((t) => t.length >= 4);
        return strong.length >= 1 && strong.length <= 4 &&
          strong.every((t) => qNorm.includes(` ${t}`) || qNorm.includes(stemPt(t)));
      })
    )
    .map((p) => p.id);

  return {
    original: query,
    questionType: detectQuestionType(query),
    coreStems,
    synonymStems,
    extraStems,
    timeRange: parseTimeRange(query, now),
    mentionedMonth: detectMentionedMonth(query),
    mentionedTags,
    mentionedPageIds,
  };
}

export function retrieveRelevant(opts: RetrievalOptions): RetrievalResult {
  const now = opts.now ?? new Date();
  const topK = opts.topK ?? 8;
  const pool = opts.candidatePool ?? Math.max(24, topK * 3);
  const pagesById = new Map(opts.pages.filter((p) => !p.isInTrash).map((p) => [p.id, p]));
  const analysis = analyzeQuery(opts.query, opts.pages, opts.extraQueries, now);

  // ------------------------------------------------------------------ documentos (cache pré-calculado em memória)
  const docs: DocStats[] = [];
  for (const chunk of opts.chunks) {
    const page = pagesById.get(chunk.pageId);
    if (!page || !inScope(chunk, page, opts, pagesById)) continue;
    const core = getCachedDocCore(chunk, page);
    docs.push({
      chunk,
      page,
      tf: core.tf,
      titleStems: core.titleStems,
      length: core.length,
      detVec: core.detVec,
    });
  }

  const empty: RetrievalResult = { hits: [], analysis, confidence: "NONE" };
  if (docs.length === 0) return empty;

  // ------------------------------------------------------------------ BM25
  const N = docs.length;
  const avgLen = docs.reduce((a, d) => a + d.length, 0) / N || 1;
  const df = new Map<string, number>();
  for (const d of docs) for (const s of d.tf.keys()) df.set(s, (df.get(s) ?? 0) + 1);
  const idf = (s: string) => {
    const n = df.get(s) ?? 0;
    return Math.log(1 + (N - n + 0.5) / (n + 0.5));
  };

  const weightedTerms: Array<[string, number]> = [
    ...analysis.coreStems.map((s) => [s, 1] as [string, number]),
    ...analysis.extraStems.map((s) => [s, 0.6] as [string, number]),
    ...analysis.synonymStems.map((s) => [s, 0.45] as [string, number]),
  ];
  const k1 = 1.2;
  const b = 0.72;

  // Vetores
  const useReal = Boolean(opts.chunkVectors && opts.queryVectors?.length);
  const localQueryVecs = useReal
    ? []
    : [opts.query, ...(opts.extraQueries ?? [])].map((q) => computeDeterministicEmbedding(q));

  const scored = docs.map((d) => {
    let bm25 = 0;
    const matched: string[] = [];
    for (const [term, w] of weightedTerms) {
      let f = d.tf.get(term) ?? 0;
      let idfTerm = term;
      if (!f && term.length >= 5) {
        // Correspondência parcial por prefixo (ex: "fotograf" ~ "fotografia")
        for (const [k, v] of d.tf) {
          if (k.length >= 5 && (k.startsWith(term) || term.startsWith(k))) {
            f = v * 0.7;
            idfTerm = k;
            break;
          }
        }
      }
      if (!f) continue;
      if (w === 1) matched.push(term);
      const norm = f * (k1 + 1) / (f + k1 * (1 - b + b * (d.length / avgLen)));
      bm25 += w * idf(idfTerm) * norm;
    }

    let semantic = 0;
    if (useReal) {
      const v = opts.chunkVectors!.get(d.chunk.id);
      if (v) semantic = Math.max(...opts.queryVectors!.map((q) => cosineSimilarity(q, v)));
    } else {
      semantic = Math.max(0, ...localQueryVecs.map((q) => cosineSimilarity(q, d.detVec)));
    }

    const coverage = analysis.coreStems.length
      ? matched.length / analysis.coreStems.length
      : 0;
    return { d, bm25, semantic, coverage, matched };
  });

  // ------------------------------------------------------------------ fusão RRF
  const rankMap = (arr: typeof scored, key: "bm25" | "semantic", min: number) => {
    const m = new Map<string, number>();
    [...arr]
      .filter((x) => x[key] > min)
      .sort((a, b2) => b2[key] - a[key])
      .forEach((x, i) => m.set(x.d.chunk.id, i + 1));
    return m;
  };
  const semMin = useReal ? 0.3 : 0.12;
  const bmRank = rankMap(scored, "bm25", 0);
  const semRank = rankMap(scored, "semantic", semMin);
  const maxBm = Math.max(...scored.map((s) => s.bm25), 0.0001);
  const RRF_K = 40;
  const semWeight = useReal ? 1.1 : 0.55;

  const qType = analysis.questionType;
  const fused = scored.map((s) => {
    const br = bmRank.get(s.d.chunk.id);
    const sr = semRank.get(s.d.chunk.id);
    let score =
      (br ? 1 / (RRF_K + br) : 0) * 1.0 +
      (sr ? 1 / (RRF_K + sr) : 0) * semWeight;
    // Sinal absoluto (evita que trechos fracos ganhem só pela posição)
    score += 0.012 * (s.bm25 / maxBm) + 0.01 * s.coverage;
    if (useReal) score += 0.01 * Math.max(0, s.semantic - 0.5);

    const content = s.d.chunk.content;
    // Pergunta cita o nome de uma nota -> prioriza trechos dela
    if (analysis.mentionedPageIds.includes(s.d.page.id)) score *= 1.35;
    // #tag mencionada
    if (
      analysis.mentionedTags.length &&
      (s.d.page.tags ?? []).some((t) => analysis.mentionedTags.includes(normalizeText(t)))
    )
      score *= 1.3;
    // Tipo da pergunta
    if (qType === "QUANTITY" && hasNumberOrMoney(content)) score *= 1.18;
    if (qType === "DATE" && hasDateMention(content)) score *= 1.18;
    if (qType === "PLACE" && /\b(bairro|rua|cidade|hotel|pousada|em [A-Z])/.test(content)) score *= 1.1;
    // Período de tempo
    if (analysis.timeRange) {
      const u = new Date(s.d.page.updatedAt);
      const c = new Date(s.d.page.createdAt);
      const inRange =
        (u >= analysis.timeRange.from && u <= analysis.timeRange.to) ||
        (c >= analysis.timeRange.from && c <= analysis.timeRange.to);
      score *= inRange ? 1.4 : 0.85;
    }
    if (analysis.mentionedMonth !== null && hasDateMention(content)) score *= 1.08;
    return { ...s, score };
  });

  // Filtro de relevância mínima (evita falsos positivos por ruído de trigramas locais)
  const relevant = fused
    .filter((s) => {
      if (analysis.mentionedPageIds.includes(s.d.page.id)) return true;
      if (s.bm25 > 0) return true;
      return s.semantic >= (useReal ? 0.62 : 0.45);
    })
    .sort((a, b2) => b2.score - a.score)
    .slice(0, pool);

  if (relevant.length === 0) return empty;

  // ------------------------------------------------------------------ MMR (diversidade)
  const selected: typeof relevant = [];
  const perPage = new Map<string, number>();
  const tokenSets = new Map(relevant.map((r) => [r.d.chunk.id, new Set(stemTokens(r.d.chunk.content))]));
  for (const cand of relevant) {
    if (selected.length >= topK) break;
    const count = perPage.get(cand.d.page.id) ?? 0;
    const candSet = tokenSets.get(cand.d.chunk.id)!;
    const tooSimilar = selected.some((s) => {
      const other = tokenSets.get(s.d.chunk.id)!;
      const inter = [...candSet].filter((t) => other.has(t)).length;
      const union = new Set([...candSet, ...other]).size || 1;
      return inter / union > 0.75;
    });
    if (tooSimilar) continue;
    const perPageLimit = opts.maxPerPage ?? 3;
    if (count >= perPageLimit && !analysis.mentionedPageIds.includes(cand.d.page.id)) continue;
    selected.push(cand);
    perPage.set(cand.d.page.id, count + 1);
  }

  // ------------------------------------------------------------------ contexto vizinho
  const byPage = new Map<string, RagChunkLite[]>();
  for (const c of opts.chunks) {
    const arr = byPage.get(c.pageId) ?? [];
    arr.push(c);
    byPage.set(c.pageId, arr);
  }
  const hits: RetrievalHit[] = selected.map((s) => {
    const siblings = byPage.get(s.d.page.id) ?? [];
    const idx = siblings.findIndex((c) => c.id === s.d.chunk.id);
    const prev = idx > 0 ? siblings[idx - 1] : null;
    const next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null;
    const parts = [
      prev && prev.content.length < 400 ? prev.content : null,
      s.d.chunk.content,
      next && next.content.length < 400 ? next.content : null,
    ].filter(Boolean) as string[];
    const contextText = parts.join(" … ").slice(0, 1400);
    return {
      chunk: s.d.chunk,
      page: s.d.page,
      score: s.score,
      bm25: s.bm25,
      semantic: s.semantic,
      coverage: s.coverage,
      matchedTerms: s.matched,
      contextText,
    };
  });

  // ------------------------------------------------------------------ confiança
  const top = hits[0];
  let confidence: SamAiConfidence = "LOW";
  if (top) {
    const strongSem = useReal ? top.semantic >= 0.72 : top.semantic >= 0.45;
    const titleHit = analysis.mentionedPageIds.includes(top.page.id);
    if (top.coverage >= 0.66 || (strongSem && top.coverage >= 0.34) || (titleHit && top.coverage >= 0.5)) {
      confidence = "HIGH";
    } else if (top.coverage >= 0.34 || strongSem || titleHit) {
      confidence = "MEDIUM";
    }
  }
  if (analysis.coreStems.length === 0 && confidence === "HIGH") confidence = "MEDIUM";

  return { hits, analysis, confidence };
}

export function hitsToCitations(hits: RetrievalHit[], max = 6): SamAiCitationItem[] {
  const seen = new Set<string>();
  const out: SamAiCitationItem[] = [];
  for (const h of hits) {
    const isPdfChunk = h.chunk.id.startsWith("pdf_chunk_");
    const key = isPdfChunk
      ? `${h.page.id}::${h.chunk.headingBreadcrumb}`
      : `${h.page.id}::${h.chunk.blockId ?? "root"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      citationIndex: out.length + 1,
      pageId: h.page.id,
      pageTitle:
        isPdfChunk && h.page.id === "__chat_attachment__"
          ? h.chunk.headingBreadcrumb || "Documento PDF"
          : h.page.title || "Sem título",
      blockId: h.chunk.blockId,
      headingBreadcrumb: h.chunk.headingBreadcrumb,
      quoteSnippet:
        h.chunk.content.length > 180 ? `${h.chunk.content.slice(0, 177)}…` : h.chunk.content,
      score: Number(h.score.toFixed(4)),
    });
    if (out.length >= max) break;
  }
  return out;
}
