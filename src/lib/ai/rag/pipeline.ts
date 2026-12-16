import { generateObject } from "ai";
import { z } from "zod";
import type { SamAiCitationItem, SamAiConfidence } from "@/types/workspace";
import { hasConfiguredLlm, type EffectiveAiConfig } from "@/lib/ai/providers/ai-config";
import { getSamLanguageModel } from "@/lib/ai/providers/registry";
import type { SamAiHistoryTurn, SamAiPayload } from "@/lib/ai/context/workspace-context";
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

  if (/\b(esta nota|essa nota|aqui|nesta pagina|desta nota|nesta nota)\b/i.test(normalizeText(question)) && activePageTitle) {
    extra.push(`${question} ${activePageTitle}`);
  }

  return { standalone, extra };
}

/**
 * Etapa 0 com LLM rápido: reescreve perguntas ambíguas usando o histórico
 * e cria até 3 reformulações com sinônimos naturais para ampliar a busca.
 */
async function llmExpandQuery(
  question: string,
  history: SamAiHistoryTurn[],
  activePageTitle?: string,
  aiConfig?: EffectiveAiConfig
): Promise<{ standalone: string; variants: string[] } | null> {
  if (!hasConfiguredLlm(aiConfig)) return null;
  try {
    const { model } = getSamLanguageModel("fast", aiConfig);
    const recentHistory = history
      .slice(-6)
      .map((m) => `${m.role === "user" ? "Usuário" : "Assistente"}: ${m.content.slice(0, 260)}`)
      .join("\n");

    const { object } = await generateObject({
      model,
      schema: z.object({
        standaloneQuestion: z
          .string()
          .describe("A pergunta completa e autossuficiente em português, resolvendo pronomes pelo histórico."),
        searchQueries: z
          .array(z.string())
          .max(3)
          .describe(
            "Até 3 variações curtas de busca em português usando sinônimos cotidianos (ex: 'hotel' -> 'hospedagem pousada diária reserva')."
          ),
      }),
      prompt: `Você melhora buscas nas anotações pessoais de um usuário brasileiro.
Nota aberta agora: "${activePageTitle ?? "nenhuma"}"
${recentHistory ? `Conversa recente:\n${recentHistory}\n` : ""}
Pergunta atual: "${question}"

Reescreva a pergunta para ficar clara sozinha (se usar "isso", "dele", "e no ano passado?", complete com o assunto anterior) e sugira até 3 buscas alternativas curtas com palavras e sinônimos que podem estar escritos nas notas.`,
    });

    return {
      standalone: object.standaloneQuestion || question,
      variants: (object.searchQueries ?? []).filter((q) => q.trim().length > 2),
    };
  } catch {
    return null;
  }
}

/**
 * Etapa 2 com LLM rápido (Reranker): recebe até 20 trechos candidatos e seleciona
 * os mais certeiros para responder exatamente à pergunta do usuário.
 */
async function llmRerankHits(
  standaloneQuestion: string,
  candidates: RetrievalHit[],
  topK: number,
  aiConfig?: EffectiveAiConfig
): Promise<{ hits: RetrievalHit[]; confidence: SamAiConfidence; note?: string } | null> {
  if (!hasConfiguredLlm(aiConfig) || candidates.length <= 2) return null;
  try {
    const { model } = getSamLanguageModel("fast", aiConfig);
    const list = candidates
      .slice(0, 20)
      .map(
        (h, idx) =>
          `[${idx}] Nota "${h.page.title}"${h.page.tags?.length ? ` (#${h.page.tags.join(" #")})` : ""}: ${h.contextText.slice(0, 420)}`
      )
      .join("\n\n");

    const { object } = await generateObject({
      model,
      schema: z.object({
        selectedIndices: z
          .array(z.number().int())
          .max(topK)
          .describe("Índices dos trechos mais úteis, ordenados do mais certeiro para o menos certeiro."),
        confidence: z
          .enum(["HIGH", "MEDIUM", "LOW", "NONE"])
          .describe(
            "HIGH se a resposta exata está clara nos trechos; MEDIUM se há pistas boas mas parciais; LOW se só há menção distante; NONE se nenhum trecho responde à pergunta."
          ),
        reason: z
          .string()
          .describe("Frase bem curta em português explicando o que encontrou nos trechos escolhidos."),
      }),
      prompt: `Pergunta do usuário: "${standaloneQuestion}"

Trechos candidatos encontrados nas anotações:
${list}

Escolha APENAS os índices que realmente ajudam a responder à pergunta (do melhor para o menos relevante). Se nenhum trecho responder ao que foi perguntado, retorne lista vazia e confidence="NONE".`,
    });

    const picked: RetrievalHit[] = [];
    const seen = new Set<number>();
    for (const idx of object.selectedIndices) {
      if (idx >= 0 && idx < candidates.length && !seen.has(idx)) {
        seen.add(idx);
        picked.push(candidates[idx]);
      }
    }

    return {
      hits: picked,
      confidence: picked.length === 0 ? "NONE" : object.confidence,
      note: object.reason,
    };
  } catch {
    return null;
  }
}

/**
 * Reordenação local de precisão (Etapa 2 quando sem LLM):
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

  // Etapa 0 — Entendimento da pergunta e contexto da conversa
  const localCtx = localContextualize(question, payload.history ?? [], activePage?.title);
  let standaloneQuestion = localCtx.standalone;
  let expandedQueries = [...localCtx.extra];

  if (!skipLlmStages && hasConfiguredLlm(aiConfig)) {
    const expanded = await llmExpandQuery(question, payload.history ?? [], activePage?.title, aiConfig);
    if (expanded) {
      standaloneQuestion = expanded.standalone;
      expandedQueries = [...new Set([...expandedQueries, ...expanded.variants])];
      if (expanded.variants.length > 0) {
        reasoningSteps.push(
          `Ampliei a busca também com termos parecidos: ${expanded.variants.slice(0, 3).map((v) => `"${v}"`).join(", ")}.`
        );
      }
    }
  } else if (localCtx.extra.length > 0) {
    reasoningSteps.push("Considerei o assunto das mensagens anteriores da nossa conversa.");
  }

  // Etapa 1 — Busca ampla (até 24 candidatos) combinando palavras + significado
  const allQueries = [standaloneQuestion, question, ...expandedQueries].filter(
    (q, i, arr) => q.trim().length > 1 && arr.indexOf(q) === i
  );
  const realEmb = skipLlmStages
    ? null
    : await getRealEmbeddingsForSearch({
        queries: allQueries,
        chunks: payload.ragChunks,
        aiConfig,
      });

  if (realEmb) {
    reasoningSteps.push("Usei busca por significado e por palavras-chave ao mesmo tempo.");
  }

  const stage1 = retrieveRelevant({
    query: standaloneQuestion,
    extraQueries: [question, ...expandedQueries],
    chunks: payload.ragChunks,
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

  // Etapa 2 — Refinamento / Reordenação (Reranking)
  let finalHits: RetrievalHit[] = [];
  let confidence: SamAiConfidence = stage1.confidence;

  if (!skipLlmStages && hasConfiguredLlm(aiConfig) && stage1.hits.length > 2) {
    const reranked = await llmRerankHits(standaloneQuestion, stage1.hits, topK, aiConfig);
    if (reranked) {
      finalHits = reranked.hits;
      confidence = reranked.confidence;
      if (reranked.note) {
        reasoningSteps.push(`Seleção final: ${reranked.note}`);
      }
    } else {
      finalHits = localSentenceRerank(stage1.hits, stage1.analysis, topK);
    }
  } else {
    finalHits = localSentenceRerank(stage1.hits, stage1.analysis, topK);
  }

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
