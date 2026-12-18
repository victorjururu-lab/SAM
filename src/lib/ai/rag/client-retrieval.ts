"use client";

import type { SamAiCitationItem, SamAiConfidence, SamPage } from "@/types/workspace";
import {
  buildCanvasSearchChunks,
  buildSmartContextForLlm,
  getPageMarkdown,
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
import { samLocalEmbeddings } from "@/lib/ai/rag/local-embeddings";

export interface ClientRetrievalOutput {
  standaloneQuestion: string;
  expandedQueries: string[];
  hits: RetrievalHit[];
  citations: SamAiCitationItem[];
  confidence: SamAiConfidence;
  reasoningSteps: string[];
  analysis: RetrievalResult["analysis"];
  usedSemanticEmbeddings?: boolean;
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
 * Busca híbrida 100% no navegador (versão síncrona) cobrindo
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

/**
 * Busca híbrida assíncrona com fusão RRF de Embeddings Semânticos Locais PT-BR
 * (quando ativados pelo usuário em Configurações → IA Offline no Aparelho).
 */
export async function runClientPrecisionRetrievalAsync(params: {
  question: string;
  payload: SamAiPayload;
  topK?: number;
}): Promise<ClientRetrievalOutput> {
  const { question, payload, topK = 6 } = params;
  const base = runClientPrecisionRetrieval(params);

  if (!samLocalEmbeddings.getState().enabled) {
    return base;
  }

  const canvasChunks = buildCanvasSearchChunks(payload);
  const allSearchChunks =
    canvasChunks.length > 0
      ? [...payload.ragChunks, ...canvasChunks]
      : payload.ragChunks;

  const pageMap = new Map<string, SamPage>();
  for (const p of payload.pages) {
    if (!p.isInTrash && p.kind !== "FOLDER") {
      pageMap.set(p.id, p);
    }
  }

  const scopedChunks = allSearchChunks.filter((c) => {
    const page = pageMap.get(c.pageId);
    if (!page) return false;
    if (payload.scopeType === "PAGE_SUBTREE" && payload.scopePageId) {
      return (
        page.id === payload.scopePageId ||
        page.ancestryPath.includes(`/${payload.scopePageId}/`)
      );
    }
    if (payload.scopeType === "DATABASE" && payload.scopeDatabaseId) {
      return page.parentDatabaseId === payload.scopeDatabaseId;
    }
    return true;
  });

  if (scopedChunks.length === 0) return base;

  const semanticScores = await samLocalEmbeddings.scoreChunksSemantically(
    base.standaloneQuestion,
    scopedChunks.map((c) => ({
      id: c.id,
      text: `${pageMap.get(c.pageId)?.title ?? ""} · ${c.headingBreadcrumb}: ${c.content}`,
    }))
  );

  if (!semanticScores || semanticScores.size === 0) {
    return base;
  }

  // Fusão RRF (Reciprocal Rank Fusion) entre busca léxica + semântica neural PT-BR
  const rrfK = 40;
  const fused = new Map<string, { hit: RetrievalHit; rrf: number; semSim: number }>();

  base.hits.forEach((h, rank) => {
    fused.set(h.chunk.id, {
      hit: h,
      rrf: 1 / (rrfK + rank + 1),
      semSim: semanticScores.get(h.chunk.id) ?? 0,
    });
  });

  const semanticRanked = [...semanticScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);

  semanticRanked.forEach(([chunkId, sim], rank) => {
    const semRrf = 1.15 / (rrfK + rank + 1);
    const existing = fused.get(chunkId);
    if (existing) {
      existing.rrf += semRrf;
      existing.semSim = sim;
      return;
    }
    const chunk = scopedChunks.find((c) => c.id === chunkId);
    const page = chunk ? pageMap.get(chunk.pageId) : undefined;
    if (chunk && page && sim >= 0.72) {
      fused.set(chunkId, {
        hit: {
          chunk,
          page,
          score: sim,
          bm25: 0,
          semantic: sim,
          coverage: 0,
          matchedTerms: [],
          contextText: chunk.content.slice(0, 420),
        },
        rrf: semRrf,
        semSim: sim,
      });
    }
  });

  const mergedHits = [...fused.values()]
    .sort((a, b) => b.rrf - a.rrf)
    .slice(0, topK)
    .map((entry) => ({
      ...entry.hit,
      semantic: Math.max(entry.hit.semantic, entry.semSim),
      score: Math.max(entry.hit.score, entry.rrf * 30),
    }));

  if (mergedHits.length === 0) return base;

  const citations = hitsToCitations(mergedHits, Math.min(topK, 5));
  const bestSem = semanticRanked[0]?.[1] ?? 0;
  const upgradedConfidence: SamAiConfidence =
    base.confidence !== "NONE"
      ? base.confidence
      : bestSem >= 0.8
        ? "HIGH"
        : bestSem >= 0.74
          ? "MEDIUM"
          : "LOW";

  return {
    ...base,
    hits: mergedHits,
    citations,
    confidence: upgradedConfidence,
    usedSemanticEmbeddings: true,
    reasoningSteps: [
      ...base.reasoningSteps,
      "Refinei a busca usando Embeddings Semânticos Offline (PT-BR).",
    ],
  };
}

/**
 * Recorta uma janela cirúrgica centralizada na frase-chave que responde à pergunta
 * (`frase anterior + frase exata + frase seguinte`), reduzindo ruído e tokens de prefill
 * para modelos locais (1B–4B) no celular e no PC.
 */
function compressChunkAroundKeySentences(params: {
  content: string;
  coreStems: Set<string>;
  synStems: Set<string>;
  questionType?: RetrievalResult["analysis"]["questionType"];
  maxChars: number;
}): string {
  const clean = params.content.trim();
  if (clean.length <= params.maxChars) return clean;
  if (params.coreStems.size === 0 && params.synStems.size === 0) {
    return clean.slice(0, params.maxChars);
  }

  const sentences = splitSentences(clean);
  if (sentences.length <= 1) {
    return clean.slice(0, params.maxChars);
  }

  // Pontua cada frase pela densidade de termos da pergunta + sinais factuais (dados/números/datas/regras)
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i];
    const stems = stemTokens(s);
    if (stems.length === 0) continue;

    let coreMatches = 0;
    let synMatches = 0;
    const seenStems = new Set<string>();
    for (const st of stems) {
      if (seenStems.has(st)) continue;
      seenStems.add(st);
      if (params.coreStems.has(st)) coreMatches++;
      else if (params.synStems.has(st)) synMatches++;
    }

    let score = coreMatches * 3 + synMatches * 1.2;
    if (coreMatches > 0 || synMatches > 0) {
      if (params.questionType === "QUANTITY" && hasNumberOrMoney(s)) score += 2.5;
      if (params.questionType === "DATE" && hasDateMention(s)) score += 2.5;
      if (/\b(\d+d\d+|cd\s*\d+|dc\s*\d+|ca\s*\d+|ac\s*\d+)\b/i.test(s)) score += 1.5;
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestScore <= 0) {
    return clean.slice(0, params.maxChars);
  }

  // Expande uma janela balanceada ao redor da frase-chave até preencher o orçamento
  const chosen = new Set<number>([bestIdx]);
  let usedLen = sentences[bestIdx].length;
  let step = 1;
  while (chosen.size < sentences.length) {
    let addedAny = false;
    // Prioriza frase seguinte (continuação da regra/explicação) e depois a anterior (contexto)
    for (const candidate of [bestIdx + step, bestIdx - step]) {
      if (candidate < 0 || candidate >= sentences.length) continue;
      const nextLen = sentences[candidate].length + 1;
      if (usedLen + nextLen <= params.maxChars) {
        chosen.add(candidate);
        usedLen += nextLen;
        addedAny = true;
      }
    }
    if (!addedAny) break;
    step++;
  }

  const orderedIndices = [...chosen].sort((a, b) => a - b);
  const clippedStart = orderedIndices[0] > 0;
  const clippedEnd = orderedIndices[orderedIndices.length - 1] < sentences.length - 1;
  const joined = orderedIndices.map((idx) => sentences[idx]).join(" ");
  const out = `${clippedStart ? "… " : ""}${joined}${clippedEnd ? " …" : ""}`;
  return out.length > params.maxChars ? out.slice(0, params.maxChars) : out;
}

/**
 * Monta um contexto cirúrgico para a IA Local usando os TRECHOS EXATOS ranqueados
 * centralizados nas frases-chave (economizando 35–50% dos tokens de GPU/prefill).
 */
export function buildSurgicalContextForLocalLlm(params: {
  payload: SamAiPayload;
  hits: RetrievalHit[];
  analysis?: RetrievalResult["analysis"];
  question?: string;
  maxTotalChars: number;
  maxPerChunkChars: number;
}): string {
  const { payload, hits, analysis, question, maxTotalChars, maxPerChunkChars } = params;
  const sections: string[] = [];
  let used = 0;

  const coreStems = new Set<string>([
    ...(analysis?.coreStems ?? []),
    ...(question ? stemTokens(question) : []),
  ]);
  const synStems = new Set<string>([
    ...(analysis?.synonymStems ?? []),
    ...(analysis?.extraStems ?? []),
  ]);

  // 1) Trechos cirúrgicos exatos encontrados (centralizados na frase-chave)
  const seenContent = new Set<string>();
  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    const hitCoreStems = new Set<string>([...coreStems, ...(hit.matchedTerms ?? [])]);
    const chunkBudget =
      i === 0
        ? maxPerChunkChars
        : Math.max(280, Math.floor(maxPerChunkChars * 0.78));

    const cleanText = compressChunkAroundKeySentences({
      content: hit.chunk.content,
      coreStems: hitCoreStems,
      synStems,
      questionType: analysis?.questionType,
      maxChars: chunkBudget,
    });
    if (!cleanText) continue;
    const dedupKey = `${hit.page.id}:${cleanText.slice(0, 80)}`;
    if (seenContent.has(dedupKey)) continue;
    seenContent.add(dedupKey);

    const crumb =
      hit.chunk.headingBreadcrumb &&
      hit.chunk.headingBreadcrumb !== hit.page.title
        ? ` > ${hit.chunk.headingBreadcrumb}`
        : "";
    const kindTag = hit.page.kind === "CANVAS" ? " [Quadro]" : "";
    const entry = `### ${hit.page.title}${kindTag}${crumb}\n${cleanText}`;

    if (used + entry.length + 4 > maxTotalChars && sections.length > 0) {
      break;
    }
    sections.push(entry);
    used += entry.length + 4;
  }

  // 2) Se ainda houver espaço e a nota aberta não apareceu nos trechos, inclui prévia enxuta da nota aberta
  if (payload.activePageId && used < maxTotalChars * 0.75) {
    const activePage = payload.pages.find(
      (p) => p.id === payload.activePageId && !p.isInTrash && p.kind !== "FOLDER"
    );
    const alreadyHasActive = hits.some((h) => h.page.id === payload.activePageId);
    if (activePage && !alreadyHasActive) {
      const budget = Math.min(maxPerChunkChars, Math.max(240, maxTotalChars - used - 40));
      const md = getPageMarkdown(payload, activePage.id, budget).trim();
      if (md) {
        sections.push(`### ${activePage.title} (Nota aberta)\n${md}`);
        used += md.length + 40;
      }
    }
  }

  if (sections.length > 0) {
    return sections.join("\n\n");
  }

  // 3) Fallback geral (ex: "resuma meu cofre") quando nenhum trecho específico bateu
  return buildSmartContextForLlm({
    payload,
    hitPageIds: [],
    maxTotalChars,
    maxPerPageChars: maxPerChunkChars,
  });
}
