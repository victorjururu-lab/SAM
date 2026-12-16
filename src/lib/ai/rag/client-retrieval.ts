"use client";

import type { SamAiCitationItem, SamAiConfidence } from "@/types/workspace";
import {
  buildCanvasSearchChunks,
  type SamAiHistoryTurn,
  type SamAiPayload,
} from "@/lib/ai/context/workspace-context";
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

export interface ClientRetrievalOutput {
  standaloneQuestion: string;
  expandedQueries: string[];
  hits: RetrievalHit[];
  citations: SamAiCitationItem[];
  confidence: SamAiConfidence;
  reasoningSteps: string[];
  analysis: RetrievalResult["analysis"];
}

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
      const bolds = [...prevAssistant.content.matchAll(/\*\*([^*]{3,50})\*\*/g)]
        .map((m) => m[1])
        .slice(0, 3);
      if (bolds.length) extra.push(`${question} ${bolds.join(" ")}`);
    }
  }

  if (
    /\b(esta nota|essa nota|aqui|nesta pagina|desta nota|nesta nota|este quadro|esse quadro|este canvas)\b/i.test(
      normalizeText(question)
    ) &&
    activePageTitle
  ) {
    extra.push(`${question} ${activePageTitle}`);
  }

  return { standalone, extra };
}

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
      if (
        analysis.questionType === "QUANTITY" &&
        hasNumberOrMoney(s) &&
        coreMatches + synMatches > 0
      ) {
        bonus += 0.35;
      }
      if (
        analysis.questionType === "DATE" &&
        hasDateMention(s) &&
        coreMatches + synMatches > 0
      ) {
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
 * Busca híbrida 100% no navegador (sem dependências de servidor) cobrindo
 * notas de texto, coleções e todos os Quadros Brancos (Canvas).
 */
export function runClientPrecisionRetrieval(params: {
  question: string;
  payload: SamAiPayload;
  topK?: number;
}): ClientRetrievalOutput {
  const { question, payload, topK = 6 } = params;
  const reasoningSteps: string[] = [];
  const activePage = payload.pages.find((p) => p.id === payload.activePageId);
  const now = payload.nowIso ? new Date(payload.nowIso) : new Date();

  const localCtx = localContextualize(question, payload.history ?? [], activePage?.title);
  const standaloneQuestion = localCtx.standalone;
  const expandedQueries = [...localCtx.extra];

  if (localCtx.extra.length > 0) {
    reasoningSteps.push("Considerei o contexto das mensagens anteriores da conversa.");
  }

  const canvasChunks = buildCanvasSearchChunks(payload);
  const allSearchChunks =
    canvasChunks.length > 0
      ? [...payload.ragChunks, ...canvasChunks]
      : payload.ragChunks;

  const stage1 = retrieveRelevant({
    query: standaloneQuestion,
    extraQueries: [question, ...expandedQueries],
    chunks: allSearchChunks,
    pages: payload.pages,
    scopeType: payload.scopeType,
    scopePageId: payload.scopePageId,
    scopeDatabaseId: payload.scopeDatabaseId,
    topK: 20,
    candidatePool: 28,
    now,
  });

  if (stage1.hits.length === 0) {
    reasoningSteps.push("Nenhum trecho específico das notas bateu direto com a pergunta; enviei o contexto geral do cofre para a IA Local.");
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

  const finalHits = localSentenceRerank(stage1.hits, stage1.analysis, topK);
  const citations = hitsToCitations(finalHits, Math.min(topK, 5));
  if (citations.length > 0) {
    const uniqueTitles = [...new Set(citations.map((c) => `"${c.pageTitle}"`))].slice(0, 4);
    reasoningSteps.push(`Consultei diretamente: ${uniqueTitles.join(", ")}.`);
  }

  return {
    standaloneQuestion,
    expandedQueries,
    hits: finalHits,
    citations,
    confidence: stage1.confidence,
    reasoningSteps,
    analysis: stage1.analysis,
  };
}
