import { NextResponse } from "next/server";
import { generateText, type CoreMessage, type UserContent } from "ai";
import {
  getEffectiveAiConfigForUser,
  hasConfiguredLlm,
} from "@/lib/ai/providers/ai-config";
import {
  createGroqModelById,
  discoverBestGroqChatModel,
  getSamLanguageModel,
} from "@/lib/ai/providers/registry";
import {
  resolveAuthenticatedUser,
  SamAuthError,
} from "@/lib/firebase/admin";
import {
  activeFolders,
  activeNotes,
  buildSmartContextForLlm,
  getPageMarkdown,
  type SamAiPayload,
} from "@/lib/ai/context/workspace-context";
import { runPrecisionRetrieval } from "@/lib/ai/rag/pipeline";
import { buildSamAgentTools } from "@/lib/ai/agent/sam-tools";
import { runLocalAssistantEngine } from "@/lib/ai/agent/local-engine";
import { simpleHash } from "@/lib/utils/cn";
import type {
  SamAiCitationItem,
  SamAiConfidence,
  SamAiToolProposal,
} from "@/types/workspace";

const SAM_APP_HELP_GUIDE = `
GUIA DE USO DO APLICATIVO SAM (USE PARA EXPLICAR AO USUÁRIO QUANDO ELE TIVER DÚVIDAS DE COMO USAR O APP):
- Cofres (Vaults): No topo do menu lateral esquerdo fica o botão "Cofre Ativo". Você pode criar vários cofres separados (Trabalho, Pessoal, Estudos, RPG). Para proteger um cofre da leitura da IA, abra a engrenagem (⚙️) no topo do chat e marque o cofre como privado.
- Pastas e Subpastas: Crie pastas no menu esquerdo e arraste qualquer nota para dentro de uma pasta (ou pasta dentro de pasta).
- Conectar Notas e Hyperlinks: Digite [[ no texto e escolha outra nota (ou digite [[Nome da Nota]]). O texto vira um hyperlink clicável que abre a nota de referência (Ctrl+Clique abre em nova aba).
- Backlinks & Menções não vinculadas: Na aba "Conexões" à direita, o SAM mostra quais notas apontam para a atual e sugere transformar menções soltas em hyperlinks com 1 clique.
- Apelidos (Aliases) e Tags (#tag): Logo abaixo do título da nota, adicione apelidos (sinônimos) ou #tags para achar e agrupar facilmente.
- Quadro Branco (Canvas): Espaço infinito para arrastar notas, cartões, imagens, PDFs e sites ligados por setas coloridas. O assistente também pode montar um Mapa Mental automático!
- Mapa de Conexões (Grafo Global e Local): Mostra todas as notas como pontos e ligações como linhas.
- Abas, Telas Divididas e Layouts: Funciona como um navegador (várias abas, alfinete para fixar, tela dividida lado a lado ou em cima/embaixo, salvar Layouts).
- Coleções (7 Visualizações): Alternar entre Tabela, Quadro (Kanban), Gráficos, Calendário, Linha do Tempo, Lista e Galeria.
- Assistente SAM (⚙️): Você pode conectar Gemini, ChatGPT, Claude ou Ollama (100% local no computador), ativar o modo "Só ler", salvar memórias pessoais, anexar fotos/PDFs, falar por voz ou gravar reuniões.
`;

interface ChatRequestBody extends Partial<SamAiPayload> {
  question: string;
}

interface CachedReply {
  ts: number;
  data: {
    answer: string;
    citations: SamAiCitationItem[];
    toolProposals: SamAiToolProposal[];
    groundedFound: boolean;
    confidence: SamAiConfidence;
    reasoningSteps: string[];
    usedProvider: string;
    modelId?: string;
  };
}

const replyCache = new Map<string, CachedReply>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function buildCacheKey(question: string, payload: SamAiPayload, provider: string, answerLength: string): string {
  const vaultStamp = payload.pages
    .map((p) => `${p.id}:${p.updatedAt}`)
    .sort()
    .join("|");
  return simpleHash(
    `${provider}:${answerLength}:${payload.vaultId}:${payload.scopeType}:${payload.scopePageId ?? ""}:${payload.mode ?? "CHAT"}:${question.trim().toLowerCase()}:${vaultStamp}`
  );
}

export async function POST(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    const body = (await request.json()) as ChatRequestBody;
    const question = (body.question ?? "").trim();
    if (!question && !(body.attachments && body.attachments.length > 0)) {
      return NextResponse.json(
        { error: "Digite uma mensagem ou envie um arquivo para conversar." },
        { status: 400 }
      );
    }

    const effectiveQuestion =
      question || "Analise o arquivo anexo e organize as informações principais.";

    const payload: SamAiPayload = {
      vaultId: body.vaultId ?? "vault_default",
      vaultName: body.vaultName ?? "Cofre Atual",
      nowIso: body.nowIso ?? new Date().toISOString(),
      activePageId: body.activePageId ?? null,
      scopeType: body.scopeType ?? "WORKSPACE",
      scopePageId: body.scopePageId ?? null,
      scopeDatabaseId: body.scopeDatabaseId ?? null,
      pages: body.pages ?? [],
      blocks: body.blocks ?? [],
      databases: body.databases ?? [],
      properties: body.properties ?? [],
      cellValues: body.cellValues ?? {},
      reminders: body.reminders ?? [],
      canvases: body.canvases ?? {},
      ragChunks: body.ragChunks ?? [],
      history: (body.history ?? []).slice(-10),
      attachments: body.attachments ?? [],
      mode: body.mode ?? "CHAT",
    };

    const { effective: config } = await getEffectiveAiConfigForUser(user.uid);

    // 0. Privacidade por Cofre: se o usuário bloqueou este cofre, a IA não lê nada dele
    if (config.preferences.blockedVaultIds.includes(payload.vaultId)) {
      return NextResponse.json({
        answer: `🔒 O cofre **${payload.vaultName}** está marcado como **Privado** nas configurações do Assistente — por isso eu não leio nenhuma anotação daqui.\n\nSe quiser liberar a leitura deste cofre, clique no ícone de **engrenagem (⚙️)** aqui no topo e desmarque a proteção dele.`,
        citations: [],
        toolProposals: [],
        groundedFound: false,
        confidence: "NONE" as SamAiConfidence,
        reasoningSteps: ["Cofre protegido pela configuração de privacidade do usuário."],
        usedProvider: "privacy-guard",
      });
    }

    const isCacheable =
      (payload.history?.length ?? 0) === 0 &&
      (payload.attachments?.length ?? 0) === 0 &&
      payload.mode === "CHAT" &&
      !/\b(crie|criar|anota|anote|mova|mover|coloque|adicione|lembre|limpar|mapa mental)\b/i.test(
        effectiveQuestion
      );

    const cacheKey = isCacheable
      ? buildCacheKey(
          effectiveQuestion,
          payload,
          `${user.uid}:${hasConfiguredLlm(config) ? config.provider : "local"}`,
          config.preferences.answerLength
        )
      : null;

    if (cacheKey) {
      const hit = replyCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
        return NextResponse.json({
          ...hit.data,
          reasoningSteps: [...hit.data.reasoningSteps, "Resposta instantânea reaproveitada (as notas não mudaram)."],
        });
      }
    }

    // 1. Pipeline de Busca de Alta Precisão em 2 Etapas
    const retrieval = await runPrecisionRetrieval({
      question: effectiveQuestion,
      payload,
      topK: 6,
      aiConfig: config,
    });

    // 2. Modo LLM Completo (Gemini / OpenAI / Anthropic / Ollama Local)
    if (hasConfiguredLlm(config)) {
      try {
        const initial = getSamLanguageModel("reasoning", config);
        let activeModel = initial.model;
        const provider = initial.provider;
        let modelId = initial.modelId;
        const { tools, proposals, savedMemories, extraSteps } = buildSamAgentTools({
          payload,
          readOnly: config.preferences.readOnly,
          uid: user.uid,
        });

        const isGroqProvider = provider === "groq";
        const activePage = payload.pages.find((p) => p.id === payload.activePageId);
        const activeNotePreview = activePage
          ? `NOTA/QUADRO ABERTO AGORA: "${activePage.title}"\n${getPageMarkdown(
              payload,
              activePage.id,
              isGroqProvider ? 2200 : 4000
            )}`
          : "Nenhuma nota aberta no momento.";

        const hitPageIds = [...new Set(retrieval.hits.map((h) => h.page.id))];
        const notesContext = buildSmartContextForLlm({
          payload,
          hitPageIds,
          maxTotalChars: isGroqProvider ? 11500 : 28000,
          maxPerPageChars: isGroqProvider ? 2800 : 4500,
        });

        const memoriesBlock =
          config.memories.length > 0
            ? `PREFERÊNCIAS SALVAS PELO USUÁRIO (RESPEITE SEMPRE):\n${config.memories.map((m) => `- ${m.text}`).join("\n")}`
            : "";

        const vaultCatalog = activeNotes(payload)
          .slice(0, 35)
          .map((p) => p.title)
          .join(", ");
        const folderCatalog = activeFolders(payload)
          .map((f) => f.title)
          .join(", ");

        const modeInstruction =
          payload.mode === "MEETING_SUMMARY"
            ? "MODO RESUMO DE REUNIÃO: Extraia um resumo claro, as decisões tomadas, os responsáveis (se citados) e as tarefas (- [ ] ...) a partir da transcrição ou texto. Se não estiver em modo só-ler, chame proposeCreateNote para salvar a ata pronta."
            : payload.mode === "DAILY_BRIEFING"
              ? "MODO RESUMO DO DIA: Chame listAllTasks, organize as prioridades de hoje, destaque prazos e lembretes e ofereça um plano enxuto do dia."
              : payload.mode === "WEEKLY_REVIEW"
                ? "MODO REVISÃO SEMANAL: Chame listAllTasks e analyzeVaultHealth, resuma o que avançou, o que ficou pendente e sugira prioridades para a próxima semana."
                : payload.mode === "VAULT_CLEANUP"
                  ? "MODO FAXINA DO COFRE: Chame analyzeVaultHealth, apresente um diagnóstico simples (notas soltas, sem tags, vazias, duplicadas, conexões sugeridas) e proponha ações seguras de organização."
                  : "";

        const systemPrompt = `Você é o SAM, um assistente pessoal amigável, acolhedor, direto e extremamente confiável integrado ao caderno de anotações do usuário.
DATA E HORA ATUAL: ${payload.nowIso}
COFRE ATIVO: "${payload.vaultName}"
PASTAS EXISTENTES: ${folderCatalog || "nenhuma"}
NOTAS NO COFRE: ${vaultCatalog || "nenhuma"}

REGRAS DE OURO DE PRECISÃO E CLAREZA:
1. Fale em português natural, simples e sem jargões técnicos (NUNCA diga "RAG", "embeddings", "chunks", "RRF", "BM25", "JSON", "vetores", "banco relacional" ou "function calling").
2. NUNCA invente informações sobre as anotações pessoais do usuário. Se a informação não estiver nas fontes abaixo (nem após usar searchNotes/readFullNote), diga com clareza e simpatia: "Não encontrei isso anotado no seu cofre" e ofereça registrar.
3. Estilo de resposta: ${config.preferences.answerLength === "SHORT" ? "seja objetivo e curto por padrão (vá direto ao ponto em poucos parágrafos ou tópicos; o usuário pode pedir 'explique mais' se quiser)." : "dê explicações mais completas, bem estruturadas em tópicos."}
4. Quando precisar de mais detalhes, comparar notas, checar contradições de histórias/RPG, traduzir mantendo links, montar fichas, cartões de estudo ou linha do tempo, USE as ferramentas de leitura (readFullNote, searchNotes, listAllTasks, analyzeVaultHealth, getTimelineForTopic, suggestOrganization) antes de responder.
5. ${config.preferences.readOnly ? "MODO SÓ LER ATIVO: você NÃO tem permissão para alterar nada no cofre. Apenas responda, analise e oriente." : "Sempre que o usuário pedir para anotar, criar nota, tarefa, lembrete, organizar em pastas, aplicar tags, conectar notas, limpar o cofre ou criar um mapa mental (Canvas), USE as ferramentas propose* correspondentes — elas mostram uma prévia segura para o usuário confirmar com 1 clique."}
6. Se o usuário enviar uma foto (recibo, lousa, página de livro, anotação à mão) ou PDF, leia cuidadosamente todo o conteúdo visível, transcreva os pontos principais e ofereça salvar em uma nota organizada.
7. Quando responder com base nas notas, cite naturalmente o nome da nota em negrito (ex: **Viagem para Lisboa**).

${memoriesBlock}

${modeInstruction}

${SAM_APP_HELP_GUIDE}

${activeNotePreview}

TRECHOS ENCONTRADOS NA BUSCA NAS NOTAS (Confiança estimada: ${retrieval.confidence}):
${notesContext}`;

        // Monta histórico + mensagem atual (com suporte multimodal para fotos/PDFs/áudio)
        const messages: CoreMessage[] = payload.history.slice(-8).map((h) => ({
          role: h.role,
          content: h.content,
        }));

        const userParts: UserContent = [];
        let extraAttachmentText = "";
        for (const att of payload.attachments ?? []) {
          if (att.dataBase64 && att.mimeType.startsWith("image/")) {
            userParts.push({
              type: "image",
              image: `data:${att.mimeType};base64,${att.dataBase64}`,
            });
          } else if (att.dataBase64 && att.mimeType === "application/pdf") {
            userParts.push({
              type: "file",
              data: Buffer.from(att.dataBase64, "base64"),
              mimeType: "application/pdf",
            });
          } else if (att.text) {
            extraAttachmentText += `\n\n[Conteúdo de "${att.name}"]:\n${att.text.slice(0, 12000)}`;
          }
        }
        userParts.push({
          type: "text",
          text: `${effectiveQuestion}${extraAttachmentText}`,
        });
        messages.push({ role: "user", content: userParts });

        const isGemini3 = provider === "google" && /^gemini-3/i.test(modelId);
        const isGroq = provider === "groq";
        const wantsWorkspaceTools =
          payload.mode !== "CHAT" ||
          /\b(crie|criar|anote|anota|mova|mover|coloque na pasta|adicione tag|lembre[- ]me|lembrete|faxina|limpar|mapa mental|quiz|cart[oõ]es de estudo|tarefas? pendentes?|minhas tarefas|resumo do dia|revis[aã]o da semana|organize|organizar)\b/i.test(
            effectiveQuestion
          );

        const useTools = (!isGemini3 && !isGroq) || wantsWorkspaceTools;
        const stepLimit = isGemini3 ? 1 : isGroq ? 3 : 6;

        let result;
        try {
          result = await generateText({
            model: activeModel,
            system: systemPrompt,
            messages,
            ...(useTools ? { tools, maxSteps: stepLimit } : {}),
            temperature: 0.2,
          });
        } catch (toolErr) {
          const toolMsg =
            toolErr instanceof Error ? toolErr.message : String(toolErr);

          // Auto-recuperação + rodízio inteligente na Groq:
          // 1) Se o modelo não existir, descobre o melhor ativo na conta.
          // 2) Se atingir cota/limite (429 / TPM / RPD / 413), alterna automaticamente para outro modelo (ex: gpt-oss-120b -> gpt-oss-20b), dobrando a cota gratuita!
          const isGroqModelMissing =
            isGroq &&
            /does not exist|not found|decommissioned|do not have access/i.test(
              toolMsg
            );
          const isGroqQuotaOrSize =
            isGroq &&
            /429|rate.?limit|tokens per minute|requests per day|too large|413|quota|limit reached/i.test(
              toolMsg
            );

          if (isGroq && config.apiKey && (isGroqModelMissing || isGroqQuotaOrSize)) {
            const fallbackId =
              isGroqQuotaOrSize && /^openai\/gpt-oss-120b$/i.test(modelId)
                ? "openai/gpt-oss-20b"
                : await discoverBestGroqChatModel(
                    config.apiKey,
                    isGroqQuotaOrSize,
                    [modelId]
                  );

            if (fallbackId && fallbackId !== modelId) {
              modelId = fallbackId;
              activeModel = createGroqModelById(config.apiKey, fallbackId);
              const compactSystem = isGroqQuotaOrSize
                ? `${systemPrompt.slice(0, 7500)}\n\n(Contexto compactado automaticamente para economizar cota)`
                : systemPrompt;
              result = await generateText({
                model: activeModel,
                system: compactSystem,
                messages: isGroqQuotaOrSize ? messages.slice(-3) : messages,
                temperature: 0.2,
              });
              extraSteps.push(
                isGroqQuotaOrSize
                  ? `Limite temporário no modelo principal — alternado automaticamente para ${fallbackId}.`
                  : `Modelo atualizado automaticamente para ${fallbackId}.`
              );
            } else {
              throw toolErr;
            }
          } else if (
            useTools &&
            /thought_?signature|functionCall|tool_use_failed|tool/i.test(toolMsg)
          ) {
            // Fallback imediato sem tools caso o modelo rejeite o esquema de ferramenta
            result = await generateText({
              model: activeModel,
              system: systemPrompt,
              messages,
              temperature: 0.2,
            });
          } else {
            throw toolErr;
          }
        }

        const finalAnswer =
          result.text?.trim() ||
          (proposals.length > 0
            ? "Deixei tudo preparado na prévia aqui embaixo! É só clicar em **Aplicar** para confirmar (você pode desfazer depois se quiser)."
            : "Não encontrei essa informação nas suas anotações.");

        const admitsNotFound =
          /(nao encontrei|nao ha nenhuma anotacao|nao consta nas suas notas|nao esta anotado)/i.test(
            finalAnswer
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
          );

        const responseData = {
          answer: finalAnswer,
          citations: admitsNotFound ? [] : retrieval.citations,
          toolProposals: proposals,
          groundedFound: !admitsNotFound && (retrieval.hits.length > 0 || proposals.length > 0 || extraSteps.length > 0),
          confidence: admitsNotFound
            ? ("NONE" as SamAiConfidence)
            : retrieval.confidence,
          reasoningSteps: [...retrieval.reasoningSteps, ...extraSteps],
          usedProvider: provider,
          modelId,
          savedMemories,
        };

        if (cacheKey && proposals.length === 0 && savedMemories.length === 0) {
          if (replyCache.size > 150) replyCache.clear();
          replyCache.set(cacheKey, { ts: Date.now(), data: responseData });
        }

        return NextResponse.json(responseData);
      } catch (llmErr) {
        // Fallback gracioso para o motor local caso a API externa falhe (ex: cota, sem internet, Ollama desligado)
        const local = runLocalAssistantEngine({
          question: effectiveQuestion,
          payload,
          retrieval,
          preferences: config.preferences,
          memories: config.memories,
          uid: user.uid,
        });
        const errHint =
          llmErr instanceof Error ? llmErr.message.slice(0, 140) : "erro de conexão";
        return NextResponse.json({
          ...local,
          answer: `⚠️ **Não consegui conectar à sua IA externa (${config.provider})**: ${errHint}\n\nRespondendo temporariamente com a busca rápida local:\n\n${local.answer}`,
          reasoningSteps: [
            ...local.reasoningSteps,
            `Provedor externo indisponível no momento (${errHint}) — respondi com a busca local do SAM.`,
          ],
          usedProvider: "local-fallback",
          providerError: errHint,
        });
      }
    }

    // 3. Modo Local Inteligente (funciona imediatamente sem chave externa!)
    const local = runLocalAssistantEngine({
      question: effectiveQuestion,
      payload,
      retrieval,
      preferences: config.preferences,
      memories: config.memories,
      uid: user.uid,
    });

    const localData = {
      ...local,
      usedProvider: "local",
    };

    if (cacheKey && local.toolProposals.length === 0 && !(local.savedMemories?.length)) {
      if (replyCache.size > 150) replyCache.clear();
      replyCache.set(cacheKey, { ts: Date.now(), data: localData });
    }

    return NextResponse.json(localData);
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Não consegui responder agora, tente novamente.",
      },
      { status: 500 }
    );
  }
}
