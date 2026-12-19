"use client";

import type { SamAiCitationItem, SamAiConfidence, SamPage } from "@/types/workspace";
import {
  buildCanvasSearchChunks,
  buildDatabaseSearchChunks,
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
 * Expansão por Grafo (1 salto via [[Wikilinks]]):
 * Quando uma nota principal encontrada aponta para outra nota conectada cujo título ou conteúdo
 * complementa a pergunta, traz automaticamente o trecho relevante dessa nota conectada.
 */
function expandHitsWithWikilinks(params: {
  hits: RetrievalHit[];
  payload: SamAiPayload;
  analysis: RetrievalResult["analysis"];
  maxExtra?: number;
}): { extraHits: RetrievalHit[]; followedTitles: string[] } {
  const { hits, payload, analysis, maxExtra = 2 } = params;
  if (hits.length === 0) return { extraHits: [], followedTitles: [] };

  const activeById = new Map<string, SamPage>();
  const activeByTitle = new Map<string, SamPage>();
  for (const p of payload.pages) {
    if (p.isInTrash || p.kind === "FOLDER") continue;
    activeById.set(p.id, p);
    const normTitle = normalizeText(p.title);
    if (normTitle) activeByTitle.set(normTitle, p);
    for (const al of p.aliases ?? []) {
      const na = normalizeText(al);
      if (na && !activeByTitle.has(na)) activeByTitle.set(na, p);
    }
  }

  const alreadyIncludedPageIds = new Set(hits.map((h) => h.page.id));
  const queryStems = new Set([
    ...analysis.coreStems,
    ...analysis.synonymStems,
    ...analysis.extraStems,
  ]);

  const seedPages = hits.slice(0, 2);
  const candidates: Array<{ linkedPage: SamPage; sourceTitle: string; relevance: number }> = [];
  const seenLinkedIds = new Set<string>();

  for (const seed of seedPages) {
    const linkedPageIds: string[] = [];

    // 1) [[Wikilinks]] nos blocos da nota
    for (const blk of payload.blocks) {
      if (blk.pageId !== seed.page.id || !blk.linkTargets?.length) continue;
      for (const target of blk.linkTargets) {
        const byId = activeById.get(target);
        const byName = activeByTitle.get(normalizeText(target));
        const resolved = byId ?? byName;
        if (resolved) linkedPageIds.push(resolved.id);
      }
    }

    // 2) Cartões vinculados em Quadros Brancos (Canvas)
    const board = payload.canvases?.[seed.page.id];
    if (board?.nodes?.length) {
      for (const n of board.nodes) {
        if (n.linkedPageId && activeById.has(n.linkedPageId)) {
          linkedPageIds.push(n.linkedPageId);
        }
      }
    }

    for (const lid of linkedPageIds) {
      if (alreadyIncludedPageIds.has(lid) || seenLinkedIds.has(lid)) continue;
      seenLinkedIds.add(lid);
      const linkedPage = activeById.get(lid);
      if (!linkedPage) continue;

      const md = getPageMarkdown(payload, linkedPage.id, 650).trim();
      if (!md) continue;

      const linkedStems = stemTokens(`${linkedPage.title} ${md}`);
      let overlap = 0;
      for (const st of linkedStems) {
        if (queryStems.has(st)) overlap++;
      }

      // Inclui se compartilha termos com a pergunta OU se o título está citado na pergunta
      const titleInQuery = analysis.mentionedPageIds.includes(linkedPage.id);
      if (overlap > 0 || titleInQuery) {
        candidates.push({
          linkedPage,
          sourceTitle: seed.page.title,
          relevance: overlap + (titleInQuery ? 4 : 0),
        });
      }
    }
  }

  candidates.sort((a, b) => b.relevance - a.relevance);
  const picked = candidates.slice(0, maxExtra);
  const extraHits: RetrievalHit[] = [];
  const followedTitles: string[] = [];

  for (const item of picked) {
    const md = getPageMarkdown(payload, item.linkedPage.id, 700).trim();
    if (!md) continue;
    followedTitles.push(item.linkedPage.title);
    extraHits.push({
      chunk: {
        id: `graph_hop_${item.linkedPage.id}`,
        workspaceId: payload.vaultId,
        pageId: item.linkedPage.id,
        blockId: null,
        databaseId: item.linkedPage.parentDatabaseId ?? null,
        ancestryPath: item.linkedPage.ancestryPath,
        headingBreadcrumb: `Via [[${item.sourceTitle}]] › ${item.linkedPage.title}`,
        content: md,
        contentHash: `${item.linkedPage.id}:${md.length}`,
        updatedAt: item.linkedPage.updatedAt,
      },
      page: item.linkedPage,
      score: Math.max(0.02, (hits[hits.length - 1]?.score ?? 0.03) * 0.85),
      bm25: 0,
      semantic: 0,
      coverage: 0.25,
      matchedTerms: [],
      contextText: md.slice(0, 420),
    });
  }

  return { extraHits, followedTitles };
}

/**
 * Busca híbrida 100% no navegador (versão síncrona) cobrindo
 * notas de texto, propriedades de coleções, conexões [[wikilinks]] e todos os Quadros Brancos (Canvas).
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
  const dbChunks = buildDatabaseSearchChunks(payload);
  const allSearchChunks = [
    ...payload.ragChunks,
    ...canvasChunks,
    ...dbChunks,
  ];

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

  const rankedHits = localSentenceRerank(stage1.hits, stage1.analysis, topK);
  const graphExp = expandHitsWithWikilinks({
    hits: rankedHits,
    payload,
    analysis: stage1.analysis,
    maxExtra: 2,
  });
  const finalHits = [...rankedHits, ...graphExp.extraHits].slice(0, topK + 1);
  if (graphExp.followedTitles.length > 0) {
    reasoningSteps.push(
      `Segui conexões [[wikilinks]] até: ${graphExp.followedTitles.map((t) => `"${t}"`).join(", ")}.`
    );
  }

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
  const dbChunks = buildDatabaseSearchChunks(payload);
  const allSearchChunks = [
    ...payload.ragChunks,
    ...canvasChunks,
    ...dbChunks,
  ];

  const pageMap = new Map<string, SamPage>();
  for (const p of payload.pages) {
    if (!p.isInTrash && p.kind !== "FOLDER") {
      pageMap.set(p.id, p);
    }
  }

  const scopedChunks = allSearchChunks.filter((c) => {
    // PDFs anexados diretamente no chat sempre ficam incluídos mesmo em "Só esta nota"
    if (c.pageId === "__chat_attachment__") return true;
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
      text: `${
        c.pageId === "__chat_attachment__"
          ? "PDF Anexado no Chat"
          : (pageMap.get(c.pageId)?.title ?? "")
      } · ${c.headingBreadcrumb}: ${c.content}`,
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

/**
 * Sintetizador Extrativo Inteligente (0 GPU, <15 ms):
 * Para aparelhos sem WebGPU (ex.: iPhones/navegadores antigos) ou quando a IA Local ainda não foi baixada,
 * organiza os trechos exatos mais relevantes de notas, coleções e páginas de PDF com formatação clara.
 */
export function buildSmartExtractiveAnswer(params: {
  question: string;
  retrieval: ClientRetrievalOutput;
  isGuest: boolean;
  hasWebGpu: boolean;
}): string {
  const { question, retrieval, isGuest, hasWebGpu } = params;
  if (retrieval.hits.length === 0) {
    return isGuest
      ? `Não encontrei nada sobre isso nas suas notas ou PDFs locais.\n\n_Dica: ${
          hasWebGpu
            ? "ative a **IA Offline no aparelho** nas configurações (⚙️) para respostas conversacionais completas, ou clique em **Entrar com Google** para liberar a nuvem gratuita."
            : "neste aparelho sem WebGPU, a busca extrativa funciona 100% offline. Para respostas geradas por IA, clique em **Entrar com Google** na barra lateral."
        }_`
      : `Não encontrei nada diretamente relacionado nas suas notas ou PDFs.`;
  }

  const coreStems = new Set([
    ...retrieval.analysis.coreStems,
    ...stemTokens(question),
  ]);
  const synStems = new Set([
    ...retrieval.analysis.synonymStems,
    ...retrieval.analysis.extraStems,
  ]);

  const sections: string[] = [];
  const seenSources = new Set<string>();

  for (const hit of retrieval.hits.slice(0, 4)) {
    const isPdf = hit.chunk.id.startsWith("pdf_chunk_");
    const sourceLabel = isPdf
      ? `📄 **${hit.chunk.headingBreadcrumb}**`
      : `📝 **${hit.page.title}**${
          hit.chunk.headingBreadcrumb && hit.chunk.headingBreadcrumb !== hit.page.title
            ? ` _(${hit.chunk.headingBreadcrumb})_`
            : ""
        }`;
    const excerpt = compressChunkAroundKeySentences({
      content: hit.chunk.content,
      coreStems: new Set([...coreStems, ...(hit.matchedTerms ?? [])]),
      synStems,
      questionType: retrieval.analysis.questionType,
      maxChars: 360,
    });
    const dedup = `${sourceLabel}:${excerpt.slice(0, 60)}`;
    if (seenSources.has(dedup)) continue;
    seenSources.add(dedup);
    sections.push(`${sourceLabel}\n> ${excerpt.replace(/\n+/g, "\n> ")}`);
  }

  const footer = !hasWebGpu
    ? "_Respondido via **Síntese Extrativa Instantânea** (este navegador não possui WebGPU para modelos locais)._"
    : isGuest
      ? "_Respondido via **Síntese Extrativa Instantânea**. Ative a **IA Offline** no cartão acima (ou em ⚙️) para respostas geradas por IA._"
      : "_Respondido via **Síntese Extrativa Instantânea** (0 GPU)._";

  return `Encontrei estes trechos diretos para sua pergunta:\n\n${sections.join("\n\n")}\n\n${footer}`;
}
