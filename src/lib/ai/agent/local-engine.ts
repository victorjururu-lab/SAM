import type {
  SamAiCitationItem,
  SamAiConfidence,
  SamAiToolProposal,
} from "@/types/workspace";
import { generateId } from "@/lib/utils/cn";
import {
  updateUserAiConfigFile,
  type SamAiMemoryItem,
  type SamAiPreferences,
} from "@/lib/ai/providers/ai-config";
import {
  activeFolders,
  activeNotes,
  computeVaultHealth,
  findPageByName,
  getPageMarkdown,
  listTasks,
  recentNotes,
  suggestFolderForPage,
  suggestTagsForPage,
  type SamAiPayload,
} from "@/lib/ai/context/workspace-context";
import type { PrecisionPipelineOutput } from "@/lib/ai/rag/pipeline";
import {
  formatDatePt,
  hasDateMention,
  hasNumberOrMoney,
  normalizeText,
  parseDateTimePt,
  splitSentences,
  stemTokens,
} from "@/lib/ai/rag/text-analysis";

export interface LocalEngineResponse {
  answer: string;
  citations: SamAiCitationItem[];
  toolProposals: SamAiToolProposal[];
  groundedFound: boolean;
  confidence: SamAiConfidence;
  reasoningSteps: string[];
  savedMemories?: string[];
}

export const SAM_APP_HELP_TOPICS: Array<{ keywords: string[]; answer: string }> = [
  {
    keywords: ["quadro branco", "canvas", "mapa mental", "setas"],
    answer:
      "Usar o **Quadro Branco (Canvas)** é bem simples:\n\n1. No menu lateral esquerdo, clique em **Quadro Branco**.\n2. Na barra embaixo, adicione **Cartões de Texto**, **Notas** existentes, **Imagens**, **PDFs** ou **Sites**.\n3. Arraste os cartões livremente pela tela e ligue dois cartões usando o ícone de seta (**➔**).\n\n💡 Dica: você também pode me pedir aqui no chat *\"Crie um mapa mental sobre...\"* que eu monto um Quadro Branco pronto para você!",
  },
  {
    keywords: ["grafo", "mapa de conexoes", "rede", "grafo local"],
    answer:
      "O **Mapa de Conexões (Grafo)** mostra suas notas como pontos ligados por linhas:\n\n- **Grafo Global:** clique no ícone de rede no menu esquerdo para ver todas as notas do cofre, os agrupamentos e as notas que ainda estão soltas.\n- **Grafo Local:** na barra lateral direita, abra a aba **Grafo Local** para ver só as notas ligadas à nota aberta agora.\n\nBasta clicar em qualquer ponto do mapa para abrir a nota.",
  },
  {
    keywords: ["cofre", "cofres", "vault", "separar"],
    answer:
      "Os **Cofres** são cadernos totalmente separados:\n\nClique em **Cofre Ativo** no topo esquerdo e escolha **Criar Novo Cofre** (por exemplo: *Pessoal*, *Trabalho*, *Estudos* ou *RPG*). Cada cofre tem suas próprias pastas, notas, quadros brancos e conversas.\n\nSe quiser que eu não leia algum cofre por privacidade, abra o ícone de **engrenagem (⚙️)** aqui no topo do chat e marque esse cofre como privado.",
  },
  {
    keywords: ["dividir", "abas", "tela dividida", "lado a lado", "layout", "fixar"],
    answer:
      "Você pode usar o SAM como um navegador de internet:\n\n- **Abas e Abas Fixadas:** abra quantas notas quiser e clique no **alfinete** para fixar as principais.\n- **Tela Dividida:** use os botões no canto superior direito para ver duas notas lado a lado ou uma em cima da outra.\n- **Layouts:** salve sua organização em **Layouts** para restaurar tudo depois com 1 clique.",
  },
  {
    keywords: ["conectar", "link", "hyperlink", "backlink", "apelido", "alias", "mencao", "colchete"],
    answer:
      "Três jeitos fáceis de conectar notas no SAM:\n\n1. **Digite `[[`** no meio do texto e escolha a nota na lista (ou digite `[[Nome da Nota]]`). O nome vira um link clicável que abre a nota!\n2. **Apelidos (Sinônimos):** abaixo do título da nota, adicione apelidos para encontrar e linkar a nota por outros nomes.\n3. **Menções não vinculadas:** na aba **Conexões** à direita, o SAM avisa quando você citou outra nota sem `[[ ]]` e transforma em link com 1 clique.",
  },
  {
    keywords: ["grafico", "graficos", "kanban", "calendario", "linha do tempo", "colecao", "tabela", "views"],
    answer:
      "Em uma **Coleção**, você vê os mesmos dados de 7 jeitos diferentes:\n\nAbra sua Coleção (ou crie uma nova) e clique nas abas do topo para alternar entre **Quadro (Kanban)**, **Tabela**, **Gráficos**, **Calendário**, **Linha do Tempo**, **Lista** e **Galeria**.",
  },
  {
    keywords: ["arrastar", "mover", "pasta", "subpasta", "organizar"],
    answer:
      "Para organizar suas notas em pastas:\n\n- **Arrastar e soltar:** na barra lateral esquerda, basta arrastar qualquer nota para cima de uma pasta (ou uma pasta para dentro de outra pasta).\n- **Pelo Assistente:** você também pode me pedir *\"Mova minhas notas de viagem para a pasta Férias\"* ou *\"Limpe meu cofre\"*!",
  },
  {
    keywords: ["chave", "api", "gemini", "openai", "chatgpt", "claude", "ollama", "configurar ia", "conectar ia"],
    answer:
      "Para deixar o Assistente ainda mais inteligente com **Gemini, ChatGPT, Claude ou Ollama (local no seu PC)**:\n\n1. Clique no ícone de **engrenagem (⚙️)** no topo deste painel do Assistente.\n2. Escolha o provedor desejado e cole sua chave (ou escolha **Ollama Local** para rodar 100% sem internet).\n3. Clique em **Salvar** — pronto! Se você quiser privacidade máxima, também pode marcar qualquer cofre como **Privado** nas configurações ou usar a IA Local no navegador.",
  },
];

function extractUserName(memories: SamAiMemoryItem[]): string | null {
  for (const m of memories) {
    const match = m.text.match(/(?:chamar.*de|nome.*e|chame de)\s+([A-ZÀ-Úa-zà-ú]{2,20})/i);
    if (match) return match[1];
  }
  return null;
}

/** Escolhe as frases mais diretas de um trecho para responder sem enrolação */
function pickPinpointSentences(
  text: string,
  question: string,
  qType: PrecisionPipelineOutput["analysis"]["questionType"],
  shortMode: boolean
): string {
  const sentences = splitSentences(text);
  if (sentences.length <= 1) return text.trim();
  const qStems = new Set(stemTokens(question));

  const ranked = sentences.map((s, idx) => {
    const stems = stemTokens(s);
    let score = stems.filter((st) => qStems.has(st)).length * 2;
    if (qType === "QUANTITY" && hasNumberOrMoney(s)) score += 4;
    if (qType === "DATE" && hasDateMention(s)) score += 4;
    if (qType === "PLACE" && /\b(bairro|hotel|pousada|cidade|em [A-ZÀ-Ú])/i.test(s)) score += 2;
    return { s, idx, score };
  });

  ranked.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const take = shortMode ? 2 : 3;
  const chosen = ranked
    .slice(0, take)
    .filter((x, i) => i === 0 || x.score > 0)
    .sort((a, b) => a.idx - b.idx)
    .map((x) => x.s);
  return chosen.join(" ");
}

/**
 * Motor Conversacional e de Ações Local do SAM.
 * Funciona imediatamente sem chave externa e serve como fallback seguro caso a API falhe.
 */
export function runLocalAssistantEngine(params: {
  question: string;
  payload: SamAiPayload;
  retrieval: PrecisionPipelineOutput;
  preferences: SamAiPreferences;
  memories: SamAiMemoryItem[];
  uid?: string;
}): LocalEngineResponse {
  const { question, payload, retrieval, preferences, memories, uid = "local_user" } = params;
  const qNorm = normalizeText(question);
  const now = payload.nowIso ? new Date(payload.nowIso) : new Date();
  const userName = extractUserName(memories);
  const greetingName = userName ? `, ${userName}` : "";
  const steps = [...retrieval.reasoningSteps];
  const proposals: SamAiToolProposal[] = [];
  const savedMemories: string[] = [];
  const activePage = payload.pages.find((p) => p.id === payload.activePageId);
  const shortMode = preferences.answerLength === "SHORT";

  const addProposal = (p: SamAiToolProposal) => {
    if (!preferences.readOnly) proposals.push(p);
  };

  // ------------------------------------------------------------------ 1. MEMÓRIA DE PREFERÊNCIAS
  const memoryMatch = question.match(
    /^(?:lembre[- ]se (?:de )?que|lembra que|guarde na memoria que|me chame de|prefiro respostas?|sempre me responda)\s+(.+)$/i
  );
  if (memoryMatch && !/\b(sexta|segunda|terca|quarta|quinta|sabado|domingo|amanha|hoje|\d{1,2}h|\d{1,2}\/\d{1,2})\b/i.test(qNorm)) {
    const clean = question
      .replace(/^(?:lembre[- ]se (?:de )?que|lembra que|guarde na memoria que)\s+/i, "")
      .trim()
      .slice(0, 160);
    void updateUserAiConfigFile(uid, (cfg) => {
      const cur = cfg.memories ?? [];
      if (cur.some((m) => normalizeText(m.text) === normalizeText(clean))) return cfg;
      return {
        ...cfg,
        memories: [
          ...cur.slice(-24),
          { id: generateId("mem"), text: clean, createdAt: new Date().toISOString() },
        ],
      };
    });
    savedMemories.push(clean);
    return {
      answer: `Combinado${greetingName}! Guardei isso nas minhas preferências: **"${clean}"**.\n\nVocê pode ver, editar ou apagar suas memórias a qualquer momento no ícone de **engrenagem (⚙️)** aqui no topo.`,
      citations: [],
      toolProposals: [],
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: [`Preferência salva: "${clean}".`],
      savedMemories,
    };
  }

  // ------------------------------------------------------------------ 2. SAUDAÇÕES
  if (/^(oi|ola|e ai|bom dia|boa tarde|boa noite|tudo bem|quem e voce|o que voce faz)\b/i.test(qNorm) && qNorm.length < 45) {
    return {
      answer: `Oi${greetingName}! 😊 Sou o assistente do **SAM**, ligado ao seu cofre **${payload.vaultName}**.\n\nPosso te ajudar a:\n• **Encontrar qualquer coisa nas suas notas** com fonte clicável\n• **Anotar rapidinho ou criar lembretes** com uma frase\n• **Planejar o dia, fazer faxina no cofre, criar cartões de estudo ou mapas mentais**\n• **Explicar qualquer função do SAM**\n\nO que você precisa agora?`,
      citations: [],
      toolProposals: [],
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: ["Saudação reconhecida."],
    };
  }

  // ------------------------------------------------------------------ 3. AJUDA DE USO DO APP
  const asksHelp =
    /(como (eu )?(uso|usar|crio|criar|faco|fazer|abro|abrir|movo|mover|arrasto|arrastar|conecto|conectar|configuro|configurar|organizo|organizar|divido|dividir|separo|separar|funciona)|o que (e|sao)|onde fica|ajuda com)/i.test(
      qNorm
    );
  if (asksHelp) {
    const matchedHelp = SAM_APP_HELP_TOPICS.find((t) =>
      t.keywords.some((kw) => qNorm.includes(kw))
    );
    if (matchedHelp) {
      return {
        answer: matchedHelp.answer,
        citations: [],
        toolProposals: [],
        groundedFound: true,
        confidence: "HIGH",
        reasoningSteps: ["Encontrei a resposta no guia de uso do SAM."],
      };
    }
  }

  // ------------------------------------------------------------------ 4. LEMBRETES
  const isReminderQuery =
    /\b(quais lembretes|meus lembretes|lista de lembretes|mostrar lembretes|lembretes pendentes|o que (?:eu )?pedi|tem algum lembrete|me lembre o que)\b/i.test(
      qNorm
    );
  if (
    !isReminderQuery &&
    /^(?:por favor,?\s*)?(?:ei sam,?\s*)?(?:me lembre|lembre[- ]me|lembrete:|crie um lembrete|criar lembrete|me avise|avise[- ]me)\b/i.test(
      qNorm
    )
  ) {
    const parsedDt = parseDateTimePt(question, now);
    const label =
      question
        .replace(/^(?:por favor,?\s*)?(?:me lembre(?: de)?|crie um lembrete(?: para| de)?|lembrete:?|me avise(?: de| sobre)?)\s*/i, "")
        .replace(/\b(?:na |no |nesta |nessa |proxima |proximo )?(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:-feira)?\b/gi, "")
        .replace(/\b(?:amanha|hoje|depois de amanha|semana que vem)\b/gi, "")
        .replace(/\b(?:as|a|para as)?\s*\d{1,2}(?:h|:)\d{0,2}\b/gi, "")
        .replace(/\b(?:de manha|a tarde|de tarde|a noite|de noite)\b/gi, "")
        .replace(/\s+/g, " ")
        .trim() || "Lembrete importante";

    const remindDate = parsedDt?.date ?? new Date(now.getTime() + 24 * 60 * 60 * 1000);
    if (!parsedDt) remindDate.setHours(9, 0, 0, 0);

    const safeTargetPage =
      activePage && !activePage.isInTrash && activePage.kind !== "FOLDER"
        ? activePage
        : payload.pages.find((p) => !p.isInTrash && p.kind !== "FOLDER");

    addProposal({
      id: generateId("tool"),
      toolName: "SET_REMINDER",
      previewSummary: `Criar lembrete: "${label}"`,
      previewLines: [
        `Quando: ${formatDatePt(remindDate, true)}`,
        ...(safeTargetPage ? [`Ligado à nota: ${safeTargetPage.title}`] : []),
      ],
      arguments: {
        label,
        remindAt: remindDate.toISOString(),
        pageId: safeTargetPage?.id ?? "",
      },
      status: "AWAITING_CONFIRMATION",
    });

    return {
      answer: preferences.readOnly
        ? `Anotei o horário: **${formatDatePt(remindDate, true)}** — "${label}". Como o modo **Só ler** está ativo, desative-o se quiser que eu salve o lembrete.`
        : `Preparei seu lembrete para **${formatDatePt(remindDate, true)}**: **"${label}"**. Confirme abaixo para ativar:`,
      citations: [],
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: [`Identifiquei data/hora (${formatDatePt(remindDate, true)}) e assunto do lembrete.`],
    };
  }

  // ------------------------------------------------------------------ 5. RESUMO DO DIA / PLANEJAR O DIA
  if (
    payload.mode === "DAILY_BRIEFING" ||
    /\b(planej[ae]r? (o |meu )?dia|resumo do dia|o que tenho (para |pra )?hoje|agenda de hoje|minhas pendencias|tarefas pendentes|quais tarefas)\b/i.test(
      qNorm
    )
  ) {
    const tasks = listTasks(payload);
    const pending = tasks.filter((t) => !t.done);
    const done = tasks.filter((t) => t.done);
    const withDue = pending
      .filter((t) => t.due)
      .sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));
    const withoutDue = pending.filter((t) => !t.due);

    const lines: string[] = [];
    lines.push(
      `Aqui está o panorama das suas tarefas no cofre **${payload.vaultName}** (${pending.length} pendente${pending.length === 1 ? "" : "s"}, ${done.length} concluída${done.length === 1 ? "" : "s"}):`
    );

    if (withDue.length > 0) {
      lines.push("\n**Com prazo definido:**");
      withDue.slice(0, 6).forEach((t) => {
        lines.push(`• **${t.title}** — prazo ${formatDatePt(t.due!)} _(${t.pageTitle})_`);
      });
    }
    if (withoutDue.length > 0) {
      lines.push("\n**Outras tarefas pendentes:**");
      withoutDue.slice(0, 8).forEach((t) => {
        lines.push(`• ${t.title} _(${t.pageTitle})_`);
      });
    }
    if (payload.reminders.length > 0) {
      lines.push("\n**Lembretes agendados:**");
      payload.reminders.slice(0, 4).forEach((r) => {
        lines.push(`• ${r.label} — ${formatDatePt(r.remindAt, true)}`);
      });
    }
    if (pending.length === 0) {
      lines.push("\nTudo em dia! Não encontrei nenhuma tarefa pendente neste cofre. 🎉");
    } else if (/planej/i.test(qNorm)) {
      const planParagraphs = [
        `## Plano de ${formatDatePt(now)}`,
        "## Prioridades do dia",
        ...pending.slice(0, 5).map((t) => `- [ ] ${t.title}${t.due ? ` (prazo: ${formatDatePt(t.due)})` : ""}`),
        "## Anotações do dia",
        "- ",
      ];
      addProposal({
        id: generateId("tool"),
        toolName: "CREATE_PAGE",
        previewSummary: `Criar nota "Plano do Dia — ${formatDatePt(now)}"`,
        previewLines: planParagraphs.slice(0, 6),
        arguments: {
          title: `Plano do Dia — ${formatDatePt(now)}`,
          paragraphs: planParagraphs,
          tags: ["planejamento", "diario"],
          icon: "🗓️",
        },
        status: "AWAITING_CONFIRMATION",
      });
    }

    const taskCitations: SamAiCitationItem[] = [];
    const seen = new Set<string>();
    for (const t of pending) {
      if (seen.has(t.pageId)) continue;
      seen.add(t.pageId);
      taskCitations.push({
        citationIndex: taskCitations.length + 1,
        pageId: t.pageId,
        pageTitle: t.pageTitle,
        blockId: t.blockId ?? null,
        quoteSnippet: t.title,
        score: 1,
      });
      if (taskCitations.length >= 4) break;
    }

    return {
      answer: lines.join("\n"),
      citations: taskCitations,
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: [
        `Varri checklists dentro das notas e itens das coleções (${tasks.length} tarefas no total).`,
      ],
    };
  }

  // ------------------------------------------------------------------ 6. REVISÃO SEMANAL
  if (
    payload.mode === "WEEKLY_REVIEW" ||
    /\b(revisao semanal|resumo da semana|o que fiz essa semana|o que fiz esta semana)\b/i.test(qNorm)
  ) {
    const weekAgo = new Date(now);
    weekAgo.setDate(weekAgo.getDate() - 7);
    const updated = recentNotes(payload, weekAgo, now);
    const tasks = listTasks(payload);
    const done = tasks.filter((t) => t.done);
    const pending = tasks.filter((t) => !t.done);
    const health = computeVaultHealth(payload, now);

    const summaryLines = [
      `## Revisão da Semana (${formatDatePt(now)})`,
      `• **Notas movimentadas:** ${updated.length}`,
      `• **Tarefas concluídas:** ${done.length} | **Pendentes:** ${pending.length}`,
      ...(updated.length
        ? ["\n**Notas editadas nos últimos 7 dias:**", ...updated.slice(0, 6).map((p) => `• ${p.title}`)]
        : []),
      ...(pending.length
        ? ["\n**Ficou pendente:**", ...pending.slice(0, 5).map((t) => `• ${t.title}`)]
        : []),
      ...(health.stale.length
        ? [`\n**Notas paradas há meses:** ${health.stale.slice(0, 3).map((p) => p.title).join(", ")}`]
        : []),
    ];

    addProposal({
      id: generateId("tool"),
      toolName: "CREATE_PAGE",
      previewSummary: `Salvar nota "Revisão Semanal — ${formatDatePt(now)}"`,
      previewLines: [
        `Notas editadas: ${updated.length}`,
        `Concluídas: ${done.length} | Pendentes: ${pending.length}`,
      ],
      arguments: {
        title: `Revisão Semanal — ${formatDatePt(now)}`,
        paragraphs: [
          "## O que avancei",
          ...(done.length ? done.slice(0, 6).map((t) => `- ✅ ${t.title}`) : ["- Nenhuma tarefa marcada como concluída"]),
          "## Notas trabalhadas",
          ...(updated.length ? updated.slice(0, 6).map((p) => `- ${p.title}`) : ["- Nenhuma nota editada nos últimos 7 dias"]),
          "## Foco da próxima semana",
          ...pending.slice(0, 5).map((t) => `- [ ] ${t.title}`),
        ],
        tags: ["revisao"],
        icon: "📊",
      },
      status: "AWAITING_CONFIRMATION",
    });

    return {
      answer: summaryLines.join("\n"),
      citations: updated.slice(0, 4).map((p, i) => ({
        citationIndex: i + 1,
        pageId: p.id,
        pageTitle: p.title,
        blockId: null,
        quoteSnippet: `Atualizada em ${formatDatePt(p.updatedAt)}`,
        score: 1,
      })),
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: [
        `Analisei notas dos últimos 7 dias (${updated.length}), tarefas (${tasks.length}) e notas antigas.`,
      ],
    };
  }

  // ------------------------------------------------------------------ 7. FAXINA / LIMPAR COFRE
  if (
    payload.mode === "VAULT_CLEANUP" ||
    /\b(limpar (o )?cofre|faxina|notas duplicadas|notas vazias|notas soltas|notas orfas|notas sem tag|saude do cofre|organizar (o )?cofre)\b/i.test(
      qNorm
    )
  ) {
    const h = computeVaultHealth(payload, now);
    const out: string[] = [
      `Fiz uma revisão completa nas **${h.totalNotes} notas** do cofre **${payload.vaultName}**:`,
    ];
    out.push(
      `\n• **Notas soltas (sem links):** ${h.orphans.length}${h.orphans.length ? ` — ${h.orphans.slice(0, 4).map((p) => p.title).join(", ")}` : ""}`
    );
    out.push(
      `• **Notas sem #tags:** ${h.untagged.length}${h.untagged.length ? ` — ${h.untagged.slice(0, 4).map((p) => p.title).join(", ")}` : ""}`
    );
    out.push(
      `• **Notas vazias:** ${h.empty.length}${h.empty.length ? ` — ${h.empty.slice(0, 4).map((p) => p.title).join(", ")}` : ""}`
    );
    out.push(
      `• **Possíveis duplicadas:** ${h.duplicates.length}${h.duplicates.length ? ` — ${h.duplicates.slice(0, 3).map(([a, b]) => `"${a.title}" e "${b.title}"`).join("; ")}` : ""}`
    );
    if (h.linkSuggestions.length > 0) {
      out.push(
        `\n**Conexões que encontrei sem link:**\n` +
          h.linkSuggestions
            .slice(0, 4)
            .map((s) => `• **${s.from.title}** menciona **${s.to.title}**`)
            .join("\n")
      );
      const first = h.linkSuggestions[0];
      addProposal({
        id: generateId("tool"),
        toolName: "LINK_NOTES",
        previewSummary: `Conectar "${first.from.title}" → "${first.to.title}"`,
        previewLines: [`A nota "${first.from.title}" já cita "${first.term}".`],
        arguments: {
          fromPageId: first.from.id,
          toPageId: first.to.id,
          fromTitle: first.from.title,
          toTitle: first.to.title,
        },
        status: "AWAITING_CONFIRMATION",
      });
    }
    if (h.empty.length > 0) {
      addProposal({
        id: generateId("tool"),
        toolName: "ARCHIVE_NOTES",
        previewSummary: `Mover ${h.empty.length} nota${h.empty.length > 1 ? "s" : ""} vazia${h.empty.length > 1 ? "s" : ""} para a Lixeira`,
        previewLines: h.empty.slice(0, 5).map((p) => `• ${p.title}`),
        arguments: {
          pageIds: h.empty.map((p) => p.id),
          reason: "Notas sem conteúdo",
        },
        status: "AWAITING_CONFIRMATION",
      });
    }
    return {
      answer: out.join("\n"),
      citations: [],
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: [`Analisei ligações, conteúdo, tags e títulos de ${h.totalNotes} notas.`],
    };
  }

  // ------------------------------------------------------------------ 8. RESUMO DE REUNIÃO / ORGANIZAR BAGUNÇA
  if (
    payload.mode === "MEETING_SUMMARY" ||
    /\b(resuma essa reuniao|resumir reuniao|ata da reuniao|organize esse texto|transforme em nota|organizar bagunca|transcricao)\b/i.test(
      qNorm
    )
  ) {
    const rawContent = [
      ...(payload.attachments ?? []).map((a) => a.text || "").filter(Boolean),
      question.replace(/^[^:\n]{0,60}:\s*/i, ""),
    ]
      .join("\n")
      .trim();
    const sentences = splitSentences(rawContent);
    const todos = sentences.filter((s) =>
      /\b(precisa|precisamos|fazer|enviar|ligar|marcar|combinar|revisar|comprar|agendar|entregar|ficou de|vai )\b/i.test(
        normalizeText(s)
      )
    );
    const decisions = sentences.filter((s) =>
      /\b(decidimos|definimos|combinado|fechado|aprovado|ficou definido|mudou para)\b/i.test(
        normalizeText(s)
      )
    );
    const title =
      payload.mode === "MEETING_SUMMARY"
        ? `Resumo de Reunião — ${formatDatePt(now)}`
        : `Nota Organizada — ${formatDatePt(now)}`;
    const paragraphs = [
      "## Resumo",
      ...(sentences.slice(0, 4).map((s) => `- ${s}`)),
      ...(decisions.length ? ["## Decisões", ...decisions.slice(0, 4).map((d) => `- ${d}`)] : []),
      "## Tarefas e Próximos Passos",
      ...(todos.length
        ? todos.slice(0, 6).map((t) => `- [ ] ${t}`)
        : ["- [ ] Revisar os pontos anotados acima"]),
    ];

    addProposal({
      id: generateId("tool"),
      toolName: "CREATE_PAGE",
      previewSummary: `Criar "${title}"`,
      previewLines: paragraphs.slice(0, 6),
      arguments: {
        title,
        paragraphs,
        tags: [payload.mode === "MEETING_SUMMARY" ? "reuniao" : "organizado"],
        icon: payload.mode === "MEETING_SUMMARY" ? "🎙️" : "✨",
      },
      status: "AWAITING_CONFIRMATION",
    });

    return {
      answer: `Organizei o conteúdo em tópicos${decisions.length ? ", decisões" : ""} e tarefas:\n\n${paragraphs.join("\n")}\n\nClique abaixo para salvar como uma nota pronta:`,
      citations: [],
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: [
        `Identifiquei ${sentences.length} frase(s), ${decisions.length} decisão(ões) e ${todos.length} tarefa(s).`,
      ],
    };
  }

  // ------------------------------------------------------------------ 9. CARTÕES DE ESTUDO / QUIZ
  if (/\b(cartoes de estudo|cartao de estudo|flashcards?|quiz|perguntas de revisao|me teste)\b/i.test(qNorm)) {
    const targetPage =
      retrieval.hits[0]?.page ??
      activePage ??
      activeNotes(payload)[0];
    if (!targetPage) {
      return {
        answer: "Ainda não há notas com conteúdo suficiente para montar cartões de estudo.",
        citations: [],
        toolProposals: [],
        groundedFound: false,
        confidence: "NONE",
        reasoningSteps: ["Nenhuma nota disponível."],
      };
    }
    const md = getPageMarkdown(payload, targetPage.id, 4000);
    const facts = md
      .split("\n")
      .map((l) => l.replace(/^[#>*\-\s[\]x]+/, "").trim())
      .filter((l) => l.length > 22 && !l.startsWith("(Tags") && !l.startsWith("(Apelidos"))
      .slice(0, 6);

    const cards = facts.map((fact, idx) => {
      const colonIdx = fact.indexOf(":");
      const q =
        colonIdx > 3 && colonIdx < 45
          ? `O que você anotou sobre **${fact.slice(0, colonIdx)}** em "${targetPage.title}"?`
          : `Pergunta ${idx + 1} sobre **${targetPage.title}**: o que diz o ponto sobre "${fact.split(" ").slice(0, 5).join(" ")}…"?`;
      return { q, a: fact };
    });

    const paragraphs = [
      `## Cartões de Estudo — ${targetPage.title}`,
      ...cards.flatMap((c, i) => [
        `## ${i + 1}. ${c.q.replace(/\*\*/g, "")}`,
        `> Resposta: ${c.a}`,
      ]),
    ];

    addProposal({
      id: generateId("tool"),
      toolName: "CREATE_PAGE",
      previewSummary: `Salvar ${cards.length} cartões de estudo de "${targetPage.title}"`,
      previewLines: cards.slice(0, 3).map((c) => `• ${c.q.replace(/\*\*/g, "")}`),
      arguments: {
        title: `Estudo: ${targetPage.title}`,
        paragraphs,
        tags: ["estudo", "flashcards"],
        icon: "🎓",
      },
      status: "AWAITING_CONFIRMATION",
    });

    return {
      answer:
        `Preparei **${cards.length} cartões de estudo** com base em **${targetPage.title}**:\n\n` +
        cards.map((c, i) => `**${i + 1}. ${c.q}**\n↳ _${c.a}_`).join("\n\n"),
      citations: [
        {
          citationIndex: 1,
          pageId: targetPage.id,
          pageTitle: targetPage.title,
          blockId: null,
          quoteSnippet: facts[0] ?? targetPage.title,
          score: 1,
        },
      ],
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: [`Li a nota "${targetPage.title}" e extraí ${cards.length} pontos-chave.`],
    };
  }

  // ------------------------------------------------------------------ 10. MAPA MENTAL AUTOMÁTICO (CANVAS)
  if (/\b(mapa mental|quadro branco automatico|monte um canvas|crie um canvas|crie um quadro)\b/i.test(qNorm)) {
    const notesPool =
      retrieval.hits.length >= 2
        ? [...new Map(retrieval.hits.map((h) => [h.page.id, h.page])).values()].slice(0, 6)
        : activeNotes(payload).filter((p) => !p.isTemplate && p.kind !== "CANVAS").slice(0, 6);

    const centralTitle =
      question
        .replace(/^.*?(?:sobre|de|da|do)\s+/i, "")
        .replace(/[?.!]+$/, "")
        .trim() || payload.vaultName;

    const colors = ["cobalt", "teal", "amber", "violet", "emerald", "rose"] as const;
    const nodes = [
      {
        key: "center",
        title: centralTitle,
        text: `Mapa mental criado pelo Assistente SAM (${notesPool.length} conexões).`,
        linkedPageId: null as string | null,
        color: "violet",
      },
      ...notesPool.map((p, idx) => ({
        key: `n_${idx}`,
        title: p.title,
        text: getPageMarkdown(payload, p.id, 180).replace(/\n/g, " "),
        linkedPageId: p.id,
        color: colors[idx % colors.length],
      })),
    ];
    const edges = notesPool.map((_, idx) => ({
      fromKey: "center",
      toKey: `n_${idx}`,
      label: "",
    }));

    addProposal({
      id: generateId("tool"),
      toolName: "CREATE_CANVAS_MAP",
      previewSummary: `Criar Mapa Mental "${centralTitle}" (${nodes.length} cartões conectados)`,
      previewLines: nodes.slice(1, 6).map((n) => `• ${n.title}`),
      arguments: {
        title: `Mapa Mental: ${centralTitle}`,
        nodes,
        edges,
      },
      status: "AWAITING_CONFIRMATION",
    });

    return {
      answer: `Montei um **Mapa Mental** sobre **${centralTitle}** ligando ${notesPool.length} notas reais do seu cofre!\n\nClique em **Aplicar** abaixo para abrir o Quadro Branco pronto:`,
      citations: [],
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: [`Selecionei ${notesPool.length} notas relacionadas para montar o mapa.`],
    };
  }

  // ------------------------------------------------------------------ 11. SUGERIR PASTAS E TAGS
  if (/\b(sugir[ae] tags?|quais tags|que tag|sugir[ae] pasta|qual pasta|em que pasta)\b/i.test(qNorm)) {
    const target = activePage ?? retrieval.hits[0]?.page;
    if (!target) {
      return {
        answer: "Abra uma nota primeiro ou diga o nome da nota para eu sugerir pastas e tags.",
        citations: [],
        toolProposals: [],
        groundedFound: false,
        confidence: "NONE",
        reasoningSteps: [],
      };
    }
    const tags = suggestTagsForPage(payload, target.id);
    const folder = suggestFolderForPage(payload, target.id);

    if (tags.length > 0) {
      addProposal({
        id: generateId("tool"),
        toolName: "ADD_TAGS",
        previewSummary: `Adicionar ${tags.map((t) => `#${t}`).join(" ")} em "${target.title}"`,
        arguments: { pageIds: [target.id], pageTitles: [target.title], tags },
        status: "AWAITING_CONFIRMATION",
      });
    }
    if (folder && target.parentPageId !== folder.id) {
      addProposal({
        id: generateId("tool"),
        toolName: "MOVE_TO_FOLDER",
        previewSummary: `Mover "${target.title}" para a pasta "${folder.title}"`,
        arguments: { pageIds: [target.id], folderId: folder.id, folderName: folder.title },
        status: "AWAITING_CONFIRMATION",
      });
    }

    return {
      answer:
        `Para a nota **${target.title}**, sugiro:\n` +
        `• **Tags:** ${tags.length ? tags.map((t) => `\`#${t}\``).join(", ") : "esta nota já está bem etiquetada"}\n` +
        `• **Pasta:** ${folder ? `**${folder.title}**` : "pode criar uma nova pasta para esse assunto"}`,
      citations: [],
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: [`Comparei "${target.title}" com as pastas e tags existentes no cofre.`],
    };
  }

  // ------------------------------------------------------------------ 12. COMPARAR NOTAS
  if (/\b(compar[ae]r?|diferenca entre)\b/i.test(qNorm)) {
    const uniquePages = [...new Map(retrieval.hits.map((h) => [h.page.id, h.page])).values()];
    const p1 = uniquePages[0] ?? activePage;
    const p2 = uniquePages[1];
    if (p1 && p2) {
      const m1 = getPageMarkdown(payload, p1.id, 300).replace(/\n/g, " ");
      const m2 = getPageMarkdown(payload, p2.id, 300).replace(/\n/g, " ");
      return {
        answer:
          `Comparação entre **${p1.title}** e **${p2.title}**:\n\n` +
          `| Aspecto | ${p1.title} | ${p2.title} |\n|---|---|---|\n` +
          `| Tags | ${(p1.tags ?? []).map((t) => `#${t}`).join(" ") || "—"} | ${(p2.tags ?? []).map((t) => `#${t}`).join(" ") || "—"} |\n` +
          `| Atualizada | ${formatDatePt(p1.updatedAt)} | ${formatDatePt(p2.updatedAt)} |\n` +
          `| Resumo | ${m1.slice(0, 120)} | ${m2.slice(0, 120)} |`,
        citations: retrieval.citations.slice(0, 2),
        toolProposals: [],
        groundedFound: true,
        confidence: "MEDIUM",
        reasoningSteps: [`Comparei as notas "${p1.title}" e "${p2.title}".`],
      };
    }
  }

  // ------------------------------------------------------------------ 13. LINHA DO TEMPO DE UM ASSUNTO
  if (/\b(linha do tempo|cronologia|como evoluiu|historico de)\b/i.test(qNorm) && retrieval.hits.length > 0) {
    const seen = new Set<string>();
    const items = retrieval.hits
      .filter((h) => !seen.has(h.page.id) && Boolean(seen.add(h.page.id)))
      .sort((a, b) => a.page.createdAt.localeCompare(b.page.createdAt));
    return {
      answer:
        `Linha do tempo encontrada nas suas notas:\n\n` +
        items
          .map(
            (h) =>
              `• **${formatDatePt(h.page.updatedAt)} — ${h.page.title}:** ${h.chunk.content.slice(0, 180)}`
          )
          .join("\n"),
      citations: retrieval.citations,
      toolProposals: [],
      groundedFound: true,
      confidence: retrieval.confidence,
      reasoningSteps: [...steps, "Ordenei os registros encontrados por data."],
    };
  }

  // ------------------------------------------------------------------ 14. FICHA DE PERSONAGEM / LUGAR / CONSISTÊNCIA
  if (/\b(ficha de|consistencia|contradicoes|contradicao)\b/i.test(qNorm) && retrieval.hits.length > 0) {
    const primary = retrieval.hits[0].page;
    const allSnippets = retrieval.hits.map(
      (h) => `• _(${h.page.title})_ ${h.chunk.content}`
    );
    const isConsistency = /\b(consistencia|contradic)/i.test(qNorm);
    if (!isConsistency) {
      const paragraphs = [
        `## Ficha: ${primary.title}`,
        "## Tudo o que consta nas notas",
        ...retrieval.hits.slice(0, 5).map((h) => `- ${h.chunk.content}`),
      ];
      addProposal({
        id: generateId("tool"),
        toolName: "CREATE_PAGE",
        previewSummary: `Criar ficha completa "Ficha: ${primary.title}"`,
        previewLines: paragraphs.slice(0, 5),
        arguments: {
          title: `Ficha: ${primary.title}`,
          paragraphs,
          tags: ["ficha"],
          icon: "📋",
        },
        status: "AWAITING_CONFIRMATION",
      });
    }
    return {
      answer: isConsistency
        ? `Conferi **${retrieval.hits.length} trechos** relacionados nas suas notas:\n\n${allSnippets.slice(0, 5).join("\n")}\n\n💡 Conecte uma chave de IA em ⚙️ para uma checagem profunda de contradições entre capítulos.`
        : `Reuni tudo o que está anotado sobre **${primary.title}**:\n\n${allSnippets.slice(0, 5).join("\n")}`,
      citations: retrieval.citations,
      toolProposals: proposals,
      groundedFound: true,
      confidence: retrieval.confidence,
      reasoningSteps: steps,
    };
  }

  // ------------------------------------------------------------------ 15. CAPTURA RÁPIDA COM 1 FRASE ("anota que...")
  const quickCapture = question.match(/^(?:anota|anote|registra|registre|salva|salve)\s+(?:que\s+|ai\s+que\s+)?(.+)$/i);
  if (quickCapture && !/^(?:uma\s+|nova\s+)?nota\b/i.test(quickCapture[1])) {
    const textToSave = quickCapture[1].trim();
    const bestNote = retrieval.hits[0]?.page;
    if (bestNote && retrieval.confidence !== "LOW" && retrieval.confidence !== "NONE") {
      addProposal({
        id: generateId("tool"),
        toolName: "APPEND_TO_NOTE",
        previewSummary: `Acrescentar na nota "${bestNote.title}"`,
        previewLines: [`• ${textToSave}`],
        arguments: {
          pageId: bestNote.id,
          pageTitle: bestNote.title,
          lines: [`- ${textToSave}`],
        },
        status: "AWAITING_CONFIRMATION",
      });
      return {
        answer: `Encontrei a nota **${bestNote.title}** que combina com isso! Quer que eu adicione **"${textToSave}"** lá dentro?`,
        citations: retrieval.citations.slice(0, 1),
        toolProposals: proposals,
        groundedFound: true,
        confidence: "HIGH",
        reasoningSteps: [`Encontrei a nota mais próxima ("${bestNote.title}") para guardar a anotação.`],
      };
    }

    const title = textToSave.slice(0, 44).replace(/[.,;!?]+$/, "");
    addProposal({
      id: generateId("tool"),
      toolName: "CREATE_PAGE",
      previewSummary: `Criar anotação rápida "${title}"`,
      previewLines: [textToSave],
      arguments: { title, paragraphs: [textToSave], icon: "📌" },
      status: "AWAITING_CONFIRMATION",
    });
    return {
      answer: `Prontinho! Preparei uma nova nota com **"${textToSave}"**. Clique em confirmar abaixo:`,
      citations: [],
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: ["Captura rápida identificada."],
    };
  }

  // ------------------------------------------------------------------ 16. ADICIONAR TAREFA
  if (/(adicione|adicionar|inclua|incluir|coloque|criar)\s+(uma\s+|um\s+)?(nova\s+|novo\s+)?(tarefa|item|atividade|compromisso)/i.test(qNorm)) {
    const targetDb = payload.databases[0];
    const extractedTitle =
      question
        .replace(
          /^(adicione|adicionar|inclua|incluir|coloque|crie|criar)\s+(uma\s+|um\s+)?(nova\s+|novo\s+)?(tarefa|item|atividade|compromisso)\s*(chamada|chamado|para|de|:)?\s*/i,
          ""
        )
        .replace(/^["']|["']$/g, "")
        .trim() || "Nova Tarefa";

    if (targetDb) {
      addProposal({
        id: generateId("tool"),
        toolName: "CREATE_DATABASE_ITEM",
        previewSummary: `Adicionar "${extractedTitle}" em "${targetDb.name}"`,
        arguments: { databaseId: targetDb.id, title: extractedTitle },
        status: "AWAITING_CONFIRMATION",
      });
      return {
        answer: `Claro! Preparei a tarefa **"${extractedTitle}"** para entrar em **${targetDb.name}**. Confirme abaixo:`,
        citations: [],
        toolProposals: proposals,
        groundedFound: true,
        confidence: "HIGH",
        reasoningSteps: [`Coleção destino: "${targetDb.name}".`],
      };
    }
  }

  // ------------------------------------------------------------------ 17. MOVER PARA PASTA / APLICAR TAG
  const moveMatch = question.match(/\b(?:mova|mover|junte|coloque)\b.*?\bpasta\s+["']?([^"'.!?]+)["']?/i);
  if (moveMatch && retrieval.hits.length > 0) {
    const folderName = moveMatch[1].trim();
    const notesToMove = [...new Map(retrieval.hits.map((h) => [h.page.id, h.page])).values()].slice(0, 6);
    const existing = activeFolders(payload).find(
      (f) => normalizeText(f.title) === normalizeText(folderName)
    );
    addProposal({
      id: generateId("tool"),
      toolName: "MOVE_TO_FOLDER",
      previewSummary: `Mover ${notesToMove.length} nota${notesToMove.length > 1 ? "s" : ""} para "${existing?.title ?? folderName}"`,
      previewLines: notesToMove.map((p) => `• ${p.title}`),
      arguments: {
        pageIds: notesToMove.map((p) => p.id),
        folderId: existing?.id ?? null,
        folderName: existing?.title ?? folderName,
      },
      status: "AWAITING_CONFIRMATION",
    });
    return {
      answer: `Encontrei **${notesToMove.length} nota(s)** relacionadas para mover para a pasta **${existing?.title ?? folderName}**. Confira a prévia abaixo:`,
      citations: retrieval.citations.slice(0, 3),
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: steps,
    };
  }

  const tagCmdMatch = question.match(/\b(?:coloque|adicione|aplique)\s+(?:a\s+)?tag\s+#?([a-zA-ZÀ-ÿ0-9_-]+)/i);
  if (tagCmdMatch && (retrieval.hits.length > 0 || activePage)) {
    const tag = tagCmdMatch[1].toLowerCase();
    const targets =
      retrieval.hits.length > 0
        ? [...new Map(retrieval.hits.map((h) => [h.page.id, h.page])).values()].slice(0, 6)
        : activePage
          ? [activePage]
          : [];
    if (targets.length > 0) {
      addProposal({
        id: generateId("tool"),
        toolName: "ADD_TAGS",
        previewSummary: `Colocar #${tag} em ${targets.length} nota${targets.length > 1 ? "s" : ""}`,
        previewLines: targets.map((p) => `• ${p.title}`),
        arguments: {
          pageIds: targets.map((p) => p.id),
          pageTitles: targets.map((p) => p.title),
          tags: [tag],
        },
        status: "AWAITING_CONFIRMATION",
      });
      return {
        answer: `Preparei para aplicar **#${tag}** em ${targets.length} nota(s). Confirme abaixo:`,
        citations: [],
        toolProposals: proposals,
        groundedFound: true,
        confidence: "HIGH",
        reasoningSteps: steps,
      };
    }
  }

  // ------------------------------------------------------------------ 18. CRIAR NOVA NOTA / DIÁRIO
  if (/\b(crie|criar|faca|prepare|gere)\s+(uma\s+|um\s+|minha\s+|meu\s+)?(nova\s+|novo\s+)?(nota|anotacao|lista|resumo|diario|rascunho)\b/i.test(qNorm)) {
    const isDiary = /\bdiario\b/i.test(qNorm);
    const extractedTitle = isDiary
      ? `Diário — ${formatDatePt(now)}`
      : question
          .replace(
            /^(crie|criar|faca|prepare|gere)\s+(uma\s+|um\s+|minha\s+|meu\s+)?(nova\s+|novo\s+)?(nota|anotacao|lista|resumo|rascunho)\s*(chamada|chamado|sobre|de|com|:)?\s*/i,
            ""
          )
          .replace(/^["']|["']$/g, "")
          .trim() || "Nova Anotação";

    const lines = isDiary
      ? [
          "## Como estou hoje",
          "Escreva aqui como foi seu dia...",
          "## 3 coisas pelas quais sou grato",
          "- ",
          "## Prioridades para amanhã",
          "- [ ] ",
        ]
      : retrieval.hits.length > 0
        ? [
            "## Pontos encontrados nas suas notas",
            ...retrieval.hits.slice(0, 4).map((h) => `- ${h.chunk.content}`),
            "## Próximos passos",
            "- [ ] Complementar detalhes",
          ]
        : ["## Anotações", "- [ ] Primeiro item", "- [ ] Segundo item"];

    addProposal({
      id: generateId("tool"),
      toolName: "CREATE_PAGE",
      previewSummary: `Criar a nota "${extractedTitle}"`,
      previewLines: lines.slice(0, 5),
      arguments: {
        title: extractedTitle,
        paragraphs: lines,
        tags: isDiary ? ["diario"] : [],
        icon: isDiary ? "📔" : "📝",
      },
      status: "AWAITING_CONFIRMATION",
    });

    return {
      answer: `Montei a estrutura da nota **"${extractedTitle}"** para você${greetingName}. Clique em **Aplicar** abaixo para criar e abrir:`,
      citations: retrieval.hits.length > 0 ? retrieval.citations.slice(0, 2) : [],
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: steps,
    };
  }

  // ------------------------------------------------------------------ 19. RESPOSTA BASEADA EXCLUSIVAMENTE NAS NOTAS (GROUNDED Q&A)
  if (retrieval.hits.length === 0 || retrieval.confidence === "NONE") {
    return {
      answer: `Procurei nas suas anotações${payload.scopeType === "PAGE_SUBTREE" ? " desta nota" : " deste cofre"}, mas **não encontrei** nada anotado sobre **"${question}"**.\n\nNão vou inventar nenhuma informação! Se quiser registrar isso agora, basta dizer *"Anota que..."* ou *"Crie uma nota sobre ${question}"*.`,
      citations: [],
      toolProposals: [],
      groundedFound: false,
      confidence: "NONE",
      reasoningSteps: steps,
    };
  }

  const wantsSimple = /\b(12 anos|crianca|bem simples|explique simples|exemplo pratico)\b/i.test(qNorm);
  const top = retrieval.hits[0];
  const primaryText = pickPinpointSentences(
    top.chunk.content,
    retrieval.standaloneQuestion,
    retrieval.analysis.questionType,
    shortMode
  );

  // Se houver 1 nota claramente dominante, responde direto ao ponto!
  if (
    retrieval.hits.length === 1 ||
    (shortMode && retrieval.hits[0].score > retrieval.hits[1].score * 1.35)
  ) {
    const prefix = wantsSimple
      ? `De um jeito bem simples, pelo que está na sua nota **${top.page.title}**:\n\n`
      : `Segundo a sua nota **${top.page.title}**:\n\n`;
    return {
      answer: `${prefix}${primaryText}`,
      citations: retrieval.citations.slice(0, 3),
      toolProposals: [],
      groundedFound: true,
      confidence: retrieval.confidence,
      reasoningSteps: steps,
    };
  }

  // Agrupa por nota sem repetir a mesma frase
  const maxItems = shortMode ? 3 : 5;
  const bullets: string[] = [];
  const usedSnippets = new Set<string>();
  for (const h of retrieval.hits) {
    const snippet = pickPinpointSentences(
      h.chunk.content,
      retrieval.standaloneQuestion,
      retrieval.analysis.questionType,
      shortMode
    );
    const key = normalizeText(snippet).slice(0, 60);
    if (usedSnippets.has(key)) continue;
    usedSnippets.add(key);
    bullets.push(`• **${h.page.title}:** ${snippet}`);
    if (bullets.length >= maxItems) break;
  }

  return {
    answer: `Encontrei isso nas suas anotações:\n\n${bullets.join("\n")}`,
    citations: retrieval.citations.slice(0, 5),
    toolProposals: [],
    groundedFound: true,
    confidence: retrieval.confidence,
    reasoningSteps: steps,
  };
}
