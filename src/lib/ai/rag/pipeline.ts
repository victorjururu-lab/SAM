import type { SamAiCitationItem, SamAiConfidence } from "@/types/workspace";
import type { EffectiveAiConfig } from "@/lib/ai/providers/ai-config";
import {
  buildCanvasSearchChunks,
  buildDatabaseSearchChunks,
  type SamAiHistoryTurn,
  type SamAiPayload,
} from "@/lib/ai/context/workspace-context";
import { getRealEmbeddingsForSearch } from "@/lib/ai/rag/embedding-cache";
import {
  hitsToCitations,
  retrieveRelevant,
  type RetrievalHit,
  type RetrievalResult,
} from "@/lib/ai/rag/retrieval";
import {
  hasDateMention,
  hasNumberOrMoney,
  normalizeText,
  splitSentences,
  stemTokens,
} from "@/lib/ai/rag/text-analysis";

export interface PrecisionPipelineOutput {
  standaloneQuestion: string;
  expandedQueries: string[];
  hits: RetrievalHit[];
  citations: SamAiCitationItem[];
  confidence: SamAiConfidence;
  reasoningSteps: string[];
  analysis: RetrievalResult["analysis"];
}

/**
 * Detecta se a pergunta depende do histórico (ex: "e o dela?", "e quanto custa?", "fale mais sobre isso").
 */
function looksLikeFollowUp(question: string): boolean {
  const q = normalizeText(question);
  if (q.length <= 26) {
    return /^(e |mas |mas e |ok|entao|sobre isso|fale mais|explique mais|mais detalhes|detalhe|qual o|qual a|quanto|quando|onde|quem|dela|dele|disso|dessa|desse|nele|nela|la)\b/.test(
      q
    );
  }
  return /\b(disso|dessa|desse|dela|dele|deles|delas|sobre isso|esse assunto|essa nota|nessa nota|mesmo lugar|mesma nota)\b/.test(
    q
  );
}

/**
 * Resolve localmente pronomes de continuação ("e o dela?", "quanto custa isso?")
 * puxando o tema das últimas mensagens do usuário.
 */
function localContextualize(
  question: string,
  history: SamAiHistoryTurn[],
  activePageTitle?: string
): { standalone: string; extra: string[] } {
  const extra: string[] = [];
  let standalone = question.trim();

  if (looksLikeFollowUp(question)) {
    const prevUsers = history.filter((h) => h.role === "user").slice(-2);
    const prevAssistant = history.filter((h) => h.role === "assistant").slice(-1)[0];
    const contextHint = prevUsers.map((u) => u.content).join(" ");
    if (contextHint) {
      standalone = `${question.trim()} (contexto: ${contextHint.slice(0, 140)})`;
      extra.push(contextHint);
    }
    if (prevAssistant?.content) {
      // Extrai nomes em negrito da resposta anterior (geralmente títulos de notas ou entidades)
      const bolds = [...prevAssistant.content.matchAll(/\*\*([^*]{3,50})\*\*/g)]
        .map((m) => m[1])
        .slice(0, 3);
      if (bolds.length) extra.push(`${question} ${bolds.join(" ")}`);
    }
  }

  if (
    /\b(esta nota|essa nota|aqui|nesta pagina|desta nota|nesta nota|este quadro|esse quadro|este canvas|esse canvas)\b/i.test(
      normalizeText(question)
    ) &&
    activePageTitle
  ) {
    extra.push(`${question} ${activePageTitle}`);
  }

  return { standalone, extra };
}

/**
 * Reordenação local de precisão:
 * avalia frase por frase dentro dos 20 candidatos para subir o trecho que tem a resposta exata
 * (ex: frase com valor em R$ para pergunta "quanto custa?", frase com data para "quando?").
 */
function localSentenceRerank(
  candidates: RetrievalHit[],
  analysis: RetrievalResult["analysis"],
  topK: number
): RetrievalHit[] {
  const coreSet = new Set(analysis.coreStems);
  const synSet = new Set(analysis.synonymStems);

  const scored = candidates.map((h) => {
    const sentences = splitSentences(h.chunk.content);
    let bestSentenceBoost = 0;
    for (const s of sentences) {
      const stems = stemTokens(s);
      if (!stems.length) continue;
      let coreMatches = 0;
      let synMatches = 0;
      for (const st of stems) {
        if (coreSet.has(st)) coreMatches++;
        else if (synSet.has(st)) synMatches++;
      }
      let bonus = coreMatches * 0.14 + synMatches * 0.06;
      if (analysis.questionType === "QUANTITY" && hasNumberOrMoney(s) && (coreMatches + synMatches) > 0) {
        bonus += 0.35;
      }
      if (analysis.questionType === "DATE" && hasDateMention(s) && (coreMatches + synMatches) > 0) {
        bonus += 0.35;
      }
      if (bonus > bestSentenceBoost) bestSentenceBoost = bonus;
    }
    return { hit: h, finalScore: h.score * (1 + bestSentenceBoost) };
  });

  return scored
    .sort((a, b) => b.finalScore - a.finalScore)
    .slice(0, topK)
    .map((x) => ({ ...x.hit, score: x.finalScore }));
}

/**
 * Executa o pipeline completo de 2 etapas para máxima precisão nas notas do cofre.
 */
export async function runPrecisionRetrieval(params: {
  question: string;
  payload: SamAiPayload;
  topK?: number;
  skipLlmStages?: boolean;
  aiConfig?: EffectiveAiConfig;
}): Promise<PrecisionPipelineOutput> {
  const { question, payload, topK = 6, skipLlmStages = false, aiConfig } = params;
  const reasoningSteps: string[] = [];
  const activePage = payload.pages.find((p) => p.id === payload.activePageId);
  const now = payload.nowIso ? new Date(payload.nowIso) : new Date();

  // Etapa 0 — Entendimento da pergunta e contexto da conversa (rápido e sem gastar chamadas extras de API)
  const localCtx = localContextualize(question, payload.history ?? [], activePage?.title);
  let standaloneQuestion = localCtx.standalone;
  let expandedQueries = [...localCtx.extra];

  if (localCtx.extra.length > 0) {
    reasoningSteps.push("Considerei o assunto das mensagens anteriores da nossa conversa.");
  }

  // Inclui automaticamente todos os Quadros Brancos (Canvas) e propriedades de Coleções nos trechos pesquisáveis
  const canvasChunks = buildCanvasSearchChunks(payload);
  const dbChunks = buildDatabaseSearchChunks(payload);
  const extraStructuredChunks =
    canvasChunks.length > 0 || dbChunks.length > 0
      ? [...canvasChunks, ...dbChunks]
      : [];
  const allSearchChunks =
    extraStructuredChunks.length > 0
      ? [...payload.ragChunks, ...extraStructuredChunks]
      : payload.ragChunks;

  // Etapa 1 — Busca híbrida (palavras-chave BM25 + radicais PT-BR + sinônimos + Canvas + embeddings quando disponíveis)
  const allQueries = [standaloneQuestion, question, ...expandedQueries].filter(
    (q, i, arr) => q.trim().length > 1 && arr.indexOf(q) === i
  );
  const realEmb = skipLlmStages
    ? null
    : await getRealEmbeddingsForSearch({
        queries: allQueries,
        chunks: allSearchChunks,
        aiConfig,
      });

  if (realEmb) {
    reasoningSteps.push("Usei busca por significado e por palavras-chave ao mesmo tempo.");
  }

  const stage1 = retrieveRelevant({
    query: standaloneQuestion,
    extraQueries: [question, ...expandedQueries],
    chunks: allSearchChunks,
    pages: payload.pages,
    scopeType: payload.scopeType,
    scopePageId: payload.scopePageId,
    scopeDatabaseId: payload.scopeDatabaseId,
    topK: 24,
    candidatePool: 32,
    chunkVectors: realEmb?.chunkVectors ?? null,
    queryVectors: realEmb?.queryVectors ?? null,
    now,
  });

  if (stage1.analysis.mentionedTags.length > 0) {
    reasoningSteps.push(
      `Dei prioridade às notas com ${stage1.analysis.mentionedTags.map((t) => `#${t}`).join(", ")}.`
    );
  }
  if (stage1.analysis.timeRange) {
    reasoningSteps.push(`Considerei o período "${stage1.analysis.timeRange.label}".`);
  }

  if (stage1.hits.length === 0) {
    reasoningSteps.push("Nenhum trecho das suas notas correspondeu a essa pergunta.");
    return {
      standaloneQuestion,
      expandedQueries,
      hits: [],
      citations: [],
      confidence: "NONE",
      reasoningSteps,
      analysis: stage1.analysis,
    };
  }

  reasoningSteps.push(
    `Analisei ${stage1.hits.length} trecho${stage1.hits.length > 1 ? "s" : ""} candidato${stage1.hits.length > 1 ? "s" : ""} nas suas notas.`
  );

  // Etapa 2 — Refinamento / Reordenação local ultrarrápida (economiza cota de API e mantém 1 chamada única)
  const finalHits = localSentenceRerank(stage1.hits, stage1.analysis, topK);
  const confidence: SamAiConfidence = stage1.confidence;

  const citations = hitsToCitations(finalHits, Math.min(topK, 6));
  if (citations.length > 0) {
    const uniqueTitles = [...new Set(citations.map((c) => `"${c.pageTitle}"`))].slice(0, 4);
    reasoningSteps.push(`Fontes escolhidas: ${uniqueTitles.join(", ")}.`);
  }

  return {
    standaloneQuestion,
    expandedQueries,
    hits: finalHits,
    citations,
    confidence,
    reasoningSteps,
    analysis: stage1.analysis,
  };
}
