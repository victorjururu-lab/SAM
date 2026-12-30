import { NextResponse } from "next/server";
import { generateText, type CoreMessage, type UserContent } from "ai";
import {
  getEffectiveAiConfigForUser,
  hasConfiguredLlm,
} from "@/lib/ai/providers/ai-config";
import {
  buildCascadeCandidates,
  createModelForProvider,
  discoverFallbackModelForProvider,
  markCandidateCooldown,
  MODEL_RETIRED_ERROR_RE,
} from "@/lib/ai/providers/registry";
import {
  resolveAuthenticatedUser,
  SamAuthError,
} from "@/lib/firebase/admin";
import {
  activeFolders,
  activeNotes,
  buildSmartContextForLlm,
  buildGlossaryPromptContext,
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
  bypassCache?: boolean;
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
  const canvasStamp = simpleHash(
    Object.entries(payload.canvases ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([cid, board]) =>
          `${cid}:${(board?.nodes ?? [])
            .map((n) => `${n.id}=${n.title ?? ""}|${n.text ?? ""}|${n.linkedPageId ?? ""}`)
            .join(",")}:${(board?.edges ?? [])
            .map((e) => `${e.fromNodeId}>${e.toNodeId}=${e.label ?? ""}`)
            .join(",")}`
      )
      .join(";")
  );
  const cellsStamp = simpleHash(
    Object.entries(payload.cellValues ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([pid, row]) => `${pid}:${JSON.stringify(row ?? {})}`)
      .join(";")
  );
  const remStamp = (payload.reminders ?? [])
    .map((r) => `${r.id}:${r.label}:${r.remindAt}:${r.triggered ? 1 : 0}`)
    .sort()
    .join("|");
  const glossaryStamp = simpleHash(
    Object.entries(payload.glossaries ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([gid, g]) =>
          `${gid}:${g.updatedAt ?? ""}:${(g.entries ?? []).map((e) => `${e.id}=${e.term}:${e.definition}`).join(",")}`
      )
      .join(";")
  );
  return simpleHash(
    `${provider}:${answerLength}:${payload.vaultId}:${payload.scopeType}:${payload.scopePageId ?? ""}:${payload.scopeDatabaseId ?? ""}:${payload.mode ?? "CHAT"}:${question.trim().toLowerCase()}:${vaultStamp}:${canvasStamp}:${cellsStamp}:${simpleHash(remStamp)}:${glossaryStamp}`
  );
}

export async function POST(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Corpo da requisição JSON inválido." },
        { status: 400 }
      );
    }
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Formato de requisição inválido." },
        { status: 400 }
      );
    }
    const body = rawBody as ChatRequestBody;
    if (body.question !== undefined && typeof body.question !== "string") {
      return NextResponse.json(
        { error: "O campo 'question' deve ser uma string." },
        { status: 400 }
      );
    }
    if (
      (body.pages !== undefined && !Array.isArray(body.pages)) ||
      (body.blocks !== undefined && !Array.isArray(body.blocks)) ||
      (body.attachments !== undefined && !Array.isArray(body.attachments)) ||
      (body.history !== undefined && !Array.isArray(body.history))
    ) {
      return NextResponse.json(
        { error: "Os campos de contexto enviados têm formato inválido." },
        { status: 400 }
      );
    }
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
      vaultId: typeof body.vaultId === "string" ? body.vaultId : "vault_default",
      vaultName: typeof body.vaultName === "string" ? body.vaultName : "Cofre Atual",
      nowIso: typeof body.nowIso === "string" ? body.nowIso : new Date().toISOString(),
      activePageId: typeof body.activePageId === "string" ? body.activePageId : null,
      scopeType: body.scopeType ?? "WORKSPACE",
      scopePageId: typeof body.scopePageId === "string" ? body.scopePageId : null,
      scopeDatabaseId:
        typeof body.scopeDatabaseId === "string" ? body.scopeDatabaseId : null,
      pages: Array.isArray(body.pages) ? body.pages : [],
      blocks: Array.isArray(body.blocks) ? body.blocks : [],
      databases: Array.isArray(body.databases) ? body.databases : [],
      properties: Array.isArray(body.properties) ? body.properties : [],
      cellValues:
        body.cellValues && typeof body.cellValues === "object"
          ? body.cellValues
          : {},
      reminders: Array.isArray(body.reminders) ? body.reminders : [],
      canvases:
        body.canvases && typeof body.canvases === "object" ? body.canvases : {},
      glossaries:
        body.glossaries && typeof body.glossaries === "object"
          ? body.glossaries
          : {},
      ragChunks: Array.isArray(body.ragChunks) ? body.ragChunks : [],
      history: Array.isArray(body.history) ? body.history.slice(-10) : [],
      attachments: Array.isArray(body.attachments) ? body.attachments : [],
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
      !body.bypassCache &&
      (payload.history?.length ?? 0) === 0 &&
      (payload.attachments?.length ?? 0) === 0 &&
      payload.mode === "CHAT" &&
      !/\b(crie|criar|anota|anote|mova|mover|coloque|adicione|lembre|limpar|mapa mental)\b/i.test(
        effectiveQuestion
      );

    const memoriesSig = config.memories.map((m) => m.text).join("|");
    const pdfChunksSig = (payload.ragChunks ?? [])
      .filter((c) => c.id.startsWith("pdf_chunk_"))
      .map((c) => c.id)
      .join(",");
    const cacheKey = isCacheable
      ? buildCacheKey(
          effectiveQuestion,
          payload,
          `${user.uid}:${hasConfiguredLlm(config) ? `${config.provider}:${config.chatModel ?? ""}` : "local"}:${payload.activePageId ?? ""}:${config.preferences.readOnly ? "ro" : "rw"}:${simpleHash(memoriesSig)}:${pdfChunksSig ? simpleHash(pdfChunksSig) : "nopdf"}`,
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

    // 2. Modo LLM Completo com Cascata Automática Multi-Provedor (Groq -> NVIDIA -> Gemini -> OpenRouter -> Cloudflare -> Cohere...)
    if (hasConfiguredLlm(config)) {
      const hasVisualAttachments = (payload.attachments ?? []).some(
        (a) => Boolean(a.dataBase64)
      );
      const candidates = buildCascadeCandidates(config, { hasVisualAttachments });

      if (candidates.length > 0) {
        const activePage = payload.pages.find((p) => p.id === payload.activePageId);
        const hitPageIds = [...new Set(retrieval.hits.map((h) => h.page.id))];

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

        const buildSystemPromptForCandidate = (
          maxTotalChars: number,
          maxPerPageChars: number
        ) => {
          const activeNotePreview = activePage
            ? `NOTA/QUADRO ABERTO AGORA: "${activePage.title}"\n${getPageMarkdown(
                payload,
                activePage.id,
                Math.min(4000, maxPerPageChars)
              )}`
            : "Nenhuma nota aberta no momento.";

          const notesContext = buildSmartContextForLlm({
            payload,
            hitPageIds,
            maxTotalChars,
            maxPerPageChars,
          });
          const glossaryContext = buildGlossaryPromptContext(payload, question);

          return `Você é o SAM, um assistente pessoal amigável, acolhedor, direto e extremamente confiável integrado ao Sistema de Anotações e Mapeamento do usuário.
DATA E HORA ATUAL: ${payload.nowIso}
COFRE ATIVO: "${payload.vaultName}"
PASTAS EXISTENTES: ${folderCatalog || "nenhuma"}
NOTAS NO COFRE: ${vaultCatalog || "nenhuma"}

REGRAS DE OURO DE PRECISÃO E CLAREZA:
1. Fale em português natural, simples e sem jargões técnicos (NUNCA diga "RAG", "embeddings", "chunks", "RRF", "BM25", "JSON", "vetores", "banco relacional" ou "function calling").
2. NUNCA invente informações sobre as anotações pessoais do usuário. Se a informação não estiver nas fontes abaixo (nem após usar searchNotes/readFullNote), diga com clareza e simpatia: "Não encontrei isso anotado no seu cofre" e ofereça registrar.
3. Estilo de resposta: ${config.preferences.answerLength === "SHORT" ? "seja objetivo e curto por padrão (vá direto ao ponto em poucos parágrafos ou tópicos; o usuário pode pedir 'explique mais' se quiser)." : "dê explicações mais completas, bem estruturadas em tópicos."}
4. Quando precisar de mais detalhes, comparar notas, checar contradições de histórias/RPG, traduzir mantendo links, montar fichas, cartões de estudo ou linha do tempo, USE as ferramentas de leitura (readFullNote, searchNotes, listAllTasks, analyzeVaultHealth, getTimelineForTopic, suggestOrganization) antes de responder.
5. ${config.preferences.readOnly ? "MODO SÓ LER ATIVO: você NÃO tem permissão para alterar nada no cofre. Apenas responda, analise e oriente." : "Sempre que o usuário pedir para anotar, criar nota, tarefa, lembrete, organizar em pastas, aplicar tags, conectar notas, limpar o cofre, criar um mapa mental (Canvas) ou criar/editar/remover termos em glossários, USE as ferramentas propose* correspondentes — elas mostram uma prévia segura para o usuário confirmar com 1 clique."}
6. Se o usuário enviar uma foto (recibo, lousa, página de livro, anotação à mão) ou PDF, leia cuidadosamente todo o conteúdo visível, transcreva os pontos principais e ofereça salvar em uma nota organizada.
7. Quando responder com base nas notas, cite naturalmente o nome da nota em negrito (ex: **Viagem para Lisboa**). Quando responder usando trechos de um PDF anexado, cite também o nome do arquivo e o número da página (ex: **Livro do Jogador.pdf, Pág. 195**).

${memoriesBlock}

${glossaryContext ? `${glossaryContext}\n` : ""}
${modeInstruction}

${SAM_APP_HELP_GUIDE}

${activeNotePreview}

CONTEÚDO DAS ANOTAÇÕES, QUADROS BRANCOS E PDFs ANEXADOS (Confiança estimada: ${retrieval.confidence}):
${notesContext}`;
        };

        const buildMessagesForCandidate = (supportsMultimodal: boolean): CoreMessage[] => {
          const msgs: CoreMessage[] = payload.history.slice(-8).map((h) => ({
            role: h.role,
            content: h.content,
          }));

          const userParts: UserContent = [];
          let extraAttachmentText = "";
          for (const att of payload.attachments ?? []) {
            if (supportsMultimodal && att.dataBase64 && att.mimeType.startsWith("image/")) {
              userParts.push({
                type: "image",
                image: `data:${att.mimeType};base64,${att.dataBase64}`,
              });
            } else if (supportsMultimodal && att.dataBase64 && att.mimeType === "application/pdf") {
              userParts.push({
                type: "file",
                data: Buffer.from(att.dataBase64, "base64"),
                mimeType: "application/pdf",
              });
            } else if (att.text) {
              extraAttachmentText += `\n\n[Conteúdo de "${att.name}"]:\n${att.text.slice(0, 12000)}`;
            } else if (att.dataBase64) {
              extraAttachmentText += `\n\n[Aviso: o arquivo visual "${att.name}" foi anexado, mas este provedor de IA aceita apenas texto e não recebeu a imagem. Avise o usuário de forma gentil que ele pode ativar o OCR offline ou usar o modo Automático/Gemini para ler imagens.]`;
            }
          }
          const textBody = `${effectiveQuestion}${extraAttachmentText}`;
          if (userParts.length === 0) {
            msgs.push({ role: "user", content: textBody });
          } else {
            userParts.push({
              type: "text",
              text: textBody,
            });
            msgs.push({ role: "user", content: userParts });
          }
          return msgs;
        };

        const wantsWorkspaceTools =
          payload.mode !== "CHAT" ||
          /\b(crie|criar|anote|anota|mova|mover|coloque na pasta|adicione tag|lembre[- ]me|lembrete|faxina|limpar|mapa mental|quiz|cart[oõ]es de estudo|tarefas? pendentes?|minhas tarefas|resumo do dia|revis[aã]o da semana|organize|organizar)\b/i.test(
            effectiveQuestion
          );

        const failedNotes: string[] = [];
        let lastErrorDetail = "";
        const isAutoCascade = config.provider === "auto";

        for (const cand of candidates) {
          // Reinicializa proposals/steps por candidato para evitar duplicações em failover!
          const { tools, proposals, savedMemories, extraSteps } = buildSamAgentTools({
            payload,
            readOnly: config.preferences.readOnly,
            uid: user.uid,
          });
          let activeModel = cand.model;
          let activeModelId = cand.modelId;
          const isGemini3 = cand.provider === "google" && /^gemini-3/i.test(activeModelId);
          const supportsMultimodal =
            cand.provider === "google" ||
            cand.provider === "openai" ||
            cand.provider === "anthropic";
          const useTools = cand.allowMultiStepTools || wantsWorkspaceTools;
          const stepLimit = isGemini3 ? 1 : cand.allowMultiStepTools ? 6 : 4;
          const systemPrompt = buildSystemPromptForCandidate(
            cand.maxContextChars,
            cand.maxPerPageChars
          );
          const messages = buildMessagesForCandidate(supportsMultimodal);
          const ac = new AbortController();
          const candTimer = setTimeout(() => ac.abort(), 28000);

          try {
            let result;
            try {
              result = await generateText({
                model: activeModel,
                system: systemPrompt,
                messages,
                ...(useTools ? { tools, maxSteps: stepLimit } : {}),
                temperature: 0.2,
                abortSignal: ac.signal,
              });
            } catch (firstErr) {
              const firstMsg =
                firstErr instanceof Error ? firstErr.message : String(firstErr);

              // 1) Se modelo foi renomeado/aposentado (410 Gone, deprecated, not found), auto-descobre o ativo na conta
              if (MODEL_RETIRED_ERROR_RE.test(firstMsg)) {
                const discovered = await discoverFallbackModelForProvider(
                  cand.provider,
                  cand.apiKey,
                  [activeModelId]
                );
                if (discovered && discovered !== activeModelId) {
                  activeModelId = discovered;
                  activeModel = createModelForProvider(
                    cand.provider,
                    cand.apiKey,
                    discovered,
                    config.ollamaBaseUrl
                  );
                  result = await generateText({
                    model: activeModel,
                    system: systemPrompt,
                    messages,
                    ...(useTools ? { tools, maxSteps: stepLimit } : {}),
                    temperature: 0.2,
                    abortSignal: ac.signal,
                  });
                } else {
                  throw firstErr;
                }
              } else if (
                useTools &&
                /thought_?signature|functionCall|tool_use_failed|tool/i.test(firstMsg)
              ) {
                // 2) Se o provedor rejeitou tools, responde direto sem tools usando o contexto completo
                result = await generateText({
                  model: activeModel,
                  system: systemPrompt,
                  messages,
                  temperature: 0.2,
                  abortSignal: ac.signal,
                });
              } else {
                throw firstErr;
              }
            }

            // Se o modelo chamou ferramentas de leitura (ex.: listAllTasks/analyzeVaultHealth) mas parou sem texto final
            // (comum no Gemini 3 com stepLimit=1 ou ao atingir limite de passos), faz uma síntese direta sem tools!
            let synthesizedText = result.text?.trim() || "";
            const toolResultsList = (result as { toolResults?: Array<{ toolName?: string; result?: unknown }> }).toolResults ?? [];
            if (!synthesizedText && toolResultsList.length > 0 && proposals.length === 0) {
              try {
                const toolSummary = toolResultsList
                  .map((tr) => {
                    const serialized = JSON.stringify(tr.result ?? "");
                    return `[Resultado de ${tr.toolName || "consulta"}]: ${serialized.slice(0, 4000)}`;
                  })
                  .join("\n\n");
                const synth = await generateText({
                  model: activeModel,
                  system: systemPrompt,
                  messages: [
                    ...messages,
                    {
                      role: "user",
                      content: `Com base EXCLUSIVAMENTE nos dados consultados abaixo, responda à pergunta "${effectiveQuestion}" de forma clara, natural e direta em português (sem mencionar nomes técnicos de ferramentas):\n\n${toolSummary}`,
                    },
                  ],
                  temperature: 0.2,
                  abortSignal: ac.signal,
                });
                synthesizedText = synth.text?.trim() || "";
              } catch {
                // mantém fallback abaixo
              }
            }

            const finalAnswer =
              synthesizedText ||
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

            if (failedNotes.length > 0) {
              extraSteps.push(
                `Cascata automática: ${failedNotes.join("; ")} → respondido por ${cand.provider} (${activeModelId}).`
              );
            }

            const responseData = {
              answer: finalAnswer,
              citations: admitsNotFound ? [] : retrieval.citations,
              toolProposals: proposals,
              groundedFound:
                !admitsNotFound &&
                (retrieval.hits.length > 0 || proposals.length > 0 || extraSteps.length > 0),
              confidence: admitsNotFound
                ? ("NONE" as SamAiConfidence)
                : retrieval.confidence,
              reasoningSteps: [...retrieval.reasoningSteps, ...extraSteps],
              usedProvider: cand.provider,
              modelId: activeModelId,
              savedMemories,
            };

            if (cacheKey && proposals.length === 0 && savedMemories.length === 0) {
              if (replyCache.size > 150) replyCache.clear();
              replyCache.set(cacheKey, { ts: Date.now(), data: responseData });
            }

            return NextResponse.json(responseData);
          } catch (candErr) {
            const msg =
              candErr instanceof Error ? candErr.message : String(candErr);
            lastErrorDetail = msg.slice(0, 180);
            const isDailyOrDepleted =
              /requests per day|tokens per day|depleted|billing|insufficient|credit|daily/i.test(
                msg
              );
            const isRateLimit =
              /429|rate.?limit|tokens per minute|quota|too many|overloaded|503|502/i.test(
                msg
              );

            // Coloca em cooldown apenas no modo cascata automática (no modo manual, sempre tenta o escolhido)
            if (isAutoCascade) {
              if (isDailyOrDepleted) {
                markCandidateCooldown(cand.provider, activeModelId, 15 * 60 * 1000);
              } else if (isRateLimit) {
                markCandidateCooldown(cand.provider, activeModelId, 90 * 1000);
              } else {
                markCandidateCooldown(cand.provider, activeModelId, 60 * 1000);
              }
            }

            failedNotes.push(`${cand.provider}/${activeModelId}: ${msg.slice(0, 100)}`);
            console.warn(
              isAutoCascade
                ? `[SAM Cascade] Falha em ${cand.provider}/${activeModelId}, tentando próximo da fila:`
                : `[SAM Manual] Falha no provedor escolhido (${cand.provider}/${activeModelId}):`,
              msg.slice(0, 160)
            );
          } finally {
            clearTimeout(candTimer);
          }
        }

        // Se o provedor escolhido (ou todos na cascata automática) falharam, cai no motor local com aviso claro
        const local = runLocalAssistantEngine({
          question: effectiveQuestion,
          payload,
          retrieval,
          preferences: config.preferences,
          memories: config.memories,
          uid: user.uid,
        });
        const summaryErr = failedNotes.join(" · ");
        const errorBanner = isAutoCascade
          ? `⚠️ **Os provedores de IA na nuvem atingiram o limite momentâneo** (${summaryErr}).`
          : `⚠️ **Não consegui conectar ao provedor selecionado (${config.provider})**: ${lastErrorDetail || summaryErr}\n\nComo você selecionou este provedor manualmente, não troquei automaticamente para outra IA. Você pode voltar para **Automático** nas configurações (⚙️) para usar a cascata.`;
        return NextResponse.json({
          ...local,
          answer: `${errorBanner}\n\nRespondendo temporariamente com a busca rápida local:\n\n${local.answer}`,
          reasoningSteps: [
            ...local.reasoningSteps,
            isAutoCascade
              ? `Todos os provedores na cascata falharam (${summaryErr}) — respondi com a busca local.`
              : `Provedor manual (${config.provider}) falhou (${lastErrorDetail || summaryErr}) — respondi com a busca local.`,
          ],
          usedProvider: "local-fallback",
          providerError: lastErrorDetail || summaryErr,
        });
      }
    } else if (config.provider !== "auto") {
      // Usuário escolheu um provedor específico manualmente, mas não há chave configurada para ele
      const local = runLocalAssistantEngine({
        question: effectiveQuestion,
        payload,
        retrieval,
        preferences: config.preferences,
        memories: config.memories,
        uid: user.uid,
      });
      return NextResponse.json({
        ...local,
        answer: `⚠️ **O provedor selecionado (${config.provider}) não tem chave de API ativa.**\n\nAdicione uma chave nas configurações (⚙️) ou volte para o modo **Automático** para usar os provedores gratuitos do servidor.\n\nRespondendo temporariamente com a busca rápida local:\n\n${local.answer}`,
        reasoningSteps: [
          ...local.reasoningSteps,
          `Provedor manual (${config.provider}) sem chave configurada — respondi com a busca local.`,
        ],
        usedProvider: "local-fallback",
        providerError: `Chave ausente para ${config.provider}`,
      });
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
