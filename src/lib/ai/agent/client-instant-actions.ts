"use client";

import type {
  SamAiCitationItem,
  SamAiConfidence,
  SamAiToolProposal,
} from "@/types/workspace";
import { generateId } from "@/lib/utils/cn";
import {
  activeNotes,
  computeVaultHealth,
  findPageByName,
  getPageMarkdown,
  listTasks,
  suggestFolderForPage,
  suggestTagsForPage,
  type SamAiPayload,
} from "@/lib/ai/context/workspace-context";
import {
  formatDatePt,
  normalizeText,
  parseDateTimePt,
  splitSentences,
} from "@/lib/ai/rag/text-analysis";
import type { ClientRetrievalOutput } from "@/lib/ai/rag/client-retrieval";

export interface ClientInstantResult {
  answer: string;
  citations: SamAiCitationItem[];
  toolProposals: SamAiToolProposal[];
  groundedFound: boolean;
  confidence: SamAiConfidence;
  reasoningSteps: string[];
  engineLabel: string;
  savedMemory?: string;
}

const HELP_TOPICS: Array<{ keywords: string[]; answer: string }> = [
  {
    keywords: ["quadro branco", "canvas", "mapa mental", "setas"],
    answer:
      "Usar o **Quadro Branco (Canvas)** é bem simples:\n\n- **Criar texto:** dê duplo clique em qualquer área vazia (ou use a barra inferior).\n- **Conectar com setas:** passe o mouse em cima da borda de uma nota e arraste a bolinha até outra nota.\n- **Selecionar várias:** clique e arraste com o botão esquerdo para apagar, colorir, agrupar ou alinhar de uma vez.\n- **Zoom e mover:** use `Ctrl + scroll` (ou pinça no celular) para zoom e clique com o scroll para arrastar o quadro.\n\n💡 Você também pode me pedir *\"Crie um mapa mental sobre...\"* que eu monto um quadro pronto para você!",
  },
  {
    keywords: ["grafo", "mapa de conexoes", "grafo local"],
    answer:
      "O **Mapa de Conexões (Grafo)** mostra suas notas conectadas por linhas:\n\n- Clique em **Grafo** no topo para ver todas as notas do cofre.\n- Use `[[` dentro de qualquer texto para criar conexões clicáveis entre notas.",
  },
  {
    keywords: ["cofre", "cofres", "vault", "separar"],
    answer:
      "Os **Cofres** são cadernos totalmente isolados:\n\nClique no nome do cofre no topo da barra lateral esquerda para criar novos cofres (ex.: *Estudos*, *Trabalho*, *Projetos*). Cada cofre tem suas próprias pastas, notas, quadros e conversas.",
  },
  {
    keywords: ["glossario", "glossários", "dicionario", "definicao de palavras"],
    answer:
      "Os **Glossários** são listas dedicadas de palavras e significados (separadas das notas e dos quadros Canvas):\n\n- **Criar:** clique no ícone de livro com **A** na barra lateral esquerda.\n- **Usar nas notas e Canvas:** sempre que uma palavra do glossário aparecer em uma nota ou cartão do Canvas, ela fica sublinhada. No **PC**, passe o mouse por cima para ver o significado; no **celular**, toque na palavra para abrir o pop-up.\n- **Com a IA:** você pode me pedir *\"Crie um glossário chamado Estudos\"*, *\"Adicione no glossário: ROI = retorno sobre o investimento\"* ou perguntar *\"O que significa ROI no glossário?\"*.",
  },
  {
    keywords: ["como usar o sam", "o que o sam faz", "funcoes do sam", "ajuda do sam"],
    answer:
      "No **SAM**, você pode:\n\n- **Notas e Blocos:** digite `/` para inserir títulos, listas, tarefas ou tabelas, e `[[` para ligar notas.\n- **Pastas e Cofres:** organize tudo em pastas (renomeáveis) e cofres isolados.\n- **Glossários:** cadastre palavras e significados para ver tooltips automáticos ao passar o mouse (PC) ou tocar (celular) em qualquer nota ou Canvas.\n- **Quadros Brancos (Canvas):** mapas mentais infinitos com duplo clique, seleção múltipla e setas.\n- **Grafo:** mapa visual de conexões entre notas.\n- **Assistente de IA:** tira dúvidas sobre suas notas e glossários, cria tarefas/lembretes/termos, faz faxina no cofre e funciona na nuvem ou 100% offline.\n- **Personalização & Desfazer:** altere todas as cores/fontes no pincel do topo e use `Ctrl + Z` / `Ctrl + Y` a qualquer momento.",
  },
];

/**
 * Atalho Instantâneo Offline (0 ms de GPU):
 * Resolve pedidos objetivos e ações seguras no cofre (tarefas, lembretes, captura rápida,
 * faxina, cartões de estudo, mapa mental, organização e ajuda) sem precisar acordar a GPU!
 */
export function tryClientInstantResponse(params: {
  question: string;
  payload: SamAiPayload;
  retrieval: ClientRetrievalOutput;
  readOnly: boolean;
}): ClientInstantResult | null {
  const { question, payload, retrieval, readOnly } = params;
  const qNorm = normalizeText(question);
  const now = payload.nowIso ? new Date(payload.nowIso) : new Date();

  // 0) Memória Pessoal Offline ("lembre que...", "meu nome é...", "prefiro respostas...")
  const memMatch =
    question.match(
      /^(?:lembre(?:-se)?(?:\s+sempre)?\s+que|guarde\s+que|saiba\s+que|anote\s+na\s+sua\s+mem[oó]ria\s+que)\s+(.{4,180})$/i
    ) ||
    question.match(
      /^(?:meu nome [ée]|pode me chamar de|me chame de)\s+([A-ZÀ-Úa-zà-ú][A-ZÀ-Úa-zà-ú\s'-]{1,40})$/i
    ) ||
    question.match(
      /^(?:prefiro\s+(?:que\s+voc[eê]\s+)?(?:responda|respostas|explica[cç][oõ]es)\s+.{4,140})$/i
    );

  if (memMatch && !/\b(amanh[aã]|hoje|daqui a|\d{1,2}h|\d{1,2}:\d{2})\b/i.test(question)) {
    const rawMem = (memMatch[1] || memMatch[0]).trim().replace(/[.!?]+$/, "");
    const memoryText = /^(?:meu nome|pode me chamar|me chame)/i.test(question)
      ? `Chamar o usuário de ${rawMem}`
      : rawMem.charAt(0).toUpperCase() + rawMem.slice(1);
    return {
      answer: `Anotado na minha memória! 🧠\n\nVou lembrar sempre: **${memoryText}**.\n\n_(Você pode ver ou apagar memórias salvas a qualquer momento no ícone ⚙️.)_`,
      citations: [],
      toolProposals: [],
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: ["Salvei sua preferência diretamente na memória local do Assistente."],
      engineLabel: "Memória · Offline",
      savedMemory: memoryText,
    };
  }

  // 0.5) Glossários (criar, adicionar/atualizar termo, remover termo e consultar significado instantaneamente!)
  if (!readOnly) {
    const createGlossaryMatch = question.match(
      /^(?:cri[ae]|fa[cç]a|novo|abra)\s+(?:um\s+)?gloss[aá]rio\s+(?:chamado|intitulado|de|sobre)\s+["“']?([^"”'\n.,!?]{2,60})["”']?/i
    );
    if (createGlossaryMatch) {
      const title = createGlossaryMatch[1].trim();
      return {
        answer: `Preparei a criação do glossário **${title}**. Confirme abaixo para abrir e começar a cadastrar suas palavras!`,
        citations: [],
        toolProposals: [
          {
            id: generateId("tool"),
            toolName: "CREATE_GLOSSARY",
            previewSummary: `Criar glossário "${title}"`,
            arguments: { title, description: "", entries: [] },
            status: "AWAITING_CONFIRMATION",
          },
        ],
        groundedFound: true,
        confidence: "HIGH",
        reasoningSteps: ["Detectei um pedido direto para criar um novo glossário."],
        engineLabel: "Ação Instantânea · Offline",
      };
    }

    const addTermMatch = question.match(
      /^(?:adicion[ae]|coloc[ae]|salve?|registr[ae]|insir[ae]|defin[ae])\s+(?:(?:a\s+palavra|o\s+termo)\s+)?(.+?)\s+(?:no|ao|em)\s+(?:meu\s+)?gloss[aá]rio(?:\s+["“']?([^"”':=\n]{1,50}?)["”']?)?\s*(?::|=|—|–|com\s+(?:o\s+)?significado(?:\s+de)?|significando)\s+(.+)$/i
    ) ||
      question.match(
        /^(?:adicion[ae]|coloc[ae]|salve?|registr[ae]|insir[ae])\s+(?:no|ao|em)\s+(?:meu\s+)?gloss[aá]rio(?:\s+["“']?([^"”':=\n]{1,50}?)["”']?)?\s*(?::|-)\s*([^:=—–\n]{1,60}?)\s*(?::|=|—|–| - )\s*(.+)$/i
      );
    if (addTermMatch) {
      const secondPattern = /^(?:adicion[ae]|coloc[ae]|salve?|registr[ae]|insir[ae])\s+(?:no|ao|em)\s+/i.test(question);
      const rawTerm = (secondPattern ? addTermMatch[2] : addTermMatch[1]).trim().replace(/^["“']|["”']$/g, "");
      const glossaryTitle = (secondPattern ? addTermMatch[1] : addTermMatch[2] || "").trim();
      const definition = addTermMatch[3].trim();
      if (rawTerm && definition) {
        const gPages = payload.pages.filter((p) => !p.isInTrash && p.kind === "GLOSSARY");
        const target = glossaryTitle
          ? gPages.find((p) => p.title.toLowerCase().includes(glossaryTitle.toLowerCase()))
          : gPages[0];
        return {
          answer: target
            ? `Pronto para salvar **${rawTerm}** no glossário **${target.title}**:\n\n> ${definition}\n\nConfirme abaixo para aplicar!`
            : `Pronto para criar o glossário **${glossaryTitle || "Glossário Geral"}** e salvar **${rawTerm}**:\n\n> ${definition}\n\nConfirme abaixo para aplicar!`,
          citations: [],
          toolProposals: [
            {
              id: generateId("tool"),
              toolName: "UPSERT_GLOSSARY_ENTRY",
              previewSummary: target
                ? `Salvar "${rawTerm}" no glossário "${target.title}"`
                : `Criar glossário "${glossaryTitle || "Glossário Geral"}" e salvar "${rawTerm}"`,
              previewLines: [`${rawTerm}: ${definition}`],
              arguments: {
                glossaryPageId: target?.id ?? "",
                glossaryTitle: target?.title ?? (glossaryTitle || "Glossário Geral"),
                term: rawTerm,
                definition,
              },
              status: "AWAITING_CONFIRMATION",
            },
          ],
          groundedFound: true,
          confidence: "HIGH",
          reasoningSteps: ["Detectei um pedido para adicionar/atualizar uma palavra no glossário."],
          engineLabel: "Ação Instantânea · Offline",
        };
      }
    }

    const delTermMatch = question.match(
      /^(?:remov[ae]|apagu[ae]|exclu[ae]|tir[ae])\s+(?:a\s+palavra\s+|o\s+termo\s+)?["“']?([^"”'\n]{2,60}?)["”']?\s+do\s+(?:meu\s+)?gloss[aá]rio(?:\s+["“']?([^"”'\n.,!?]{1,50})["”']?)?/i
    );
    if (delTermMatch && payload.glossaries) {
      const term = delTermMatch[1].trim();
      const gName = (delTermMatch[2] || "").trim().toLowerCase();
      const gPages = payload.pages.filter((p) => !p.isInTrash && p.kind === "GLOSSARY");
      for (const gp of gPages) {
        if (gName && !gp.title.toLowerCase().includes(gName)) continue;
        const found = payload.glossaries[gp.id]?.entries.find(
          (e) => e.term.trim().toLowerCase() === term.toLowerCase()
        );
        if (found) {
          return {
            answer: `Confirme abaixo para remover **${found.term}** do glossário **${gp.title}**.`,
            citations: [],
            toolProposals: [
              {
                id: generateId("tool"),
                toolName: "DELETE_GLOSSARY_ENTRY",
                previewSummary: `Remover "${found.term}" do glossário "${gp.title}"`,
                arguments: { glossaryPageId: gp.id, entryId: found.id },
                status: "AWAITING_CONFIRMATION",
              },
            ],
            groundedFound: true,
            confidence: "HIGH",
            reasoningSteps: [`Encontrei "${found.term}" no glossário "${gp.title}".`],
            engineLabel: "Ação Instantânea · Offline",
          };
        }
      }
    }
  }

  // Consulta rápida de significado no glossário ("o que significa X?", "o que é X no glossário?")
  if (
    payload.glossaries &&
    /\b(o que significa|qual (?:e|é) o significado|definicao de|definição de|significado de|o que (?:e|é) .* glossario|o que (?:e|é) .* glossário)\b/i.test(
      qNorm
    )
  ) {
    const gPages = payload.pages.filter((p) => !p.isInTrash && p.kind === "GLOSSARY");
    const matches: Array<{ title: string; pageId: string; term: string; category?: string; definition: string }> = [];
    for (const gp of gPages) {
      for (const e of payload.glossaries[gp.id]?.entries ?? []) {
        const candidates = [e.term, ...(e.aliases ?? [])]
          .map((c) => normalizeText(c))
          .filter((c) => c.length >= 2);
        if (candidates.some((c) => qNorm.includes(c))) {
          matches.push({
            title: gp.title,
            pageId: gp.id,
            term: e.term,
            category: e.category,
            definition: e.definition,
          });
        }
      }
    }
    if (matches.length > 0) {
      const lines = matches.slice(0, 5).map(
        (m) =>
          `- **${m.term}**${m.category ? ` _(${m.category})_` : ""} — ${m.definition} _(${m.title})_`
      );
      return {
        answer: `Encontrei ${matches.length === 1 ? "este significado" : "estes significados"} nos seus glossários:\n\n${lines.join("\n")}`,
        citations: matches.slice(0, 5).map((m, idx) => ({
          citationIndex: idx + 1,
          chunkId: `gloss_${m.pageId}_${m.term}`,
          pageId: m.pageId,
          blockId: null,
          pageTitle: m.title,
          quoteSnippet: `${m.term}: ${m.definition}`,
          score: 1,
        })),
        toolProposals: [],
        groundedFound: true,
        confidence: "HIGH",
        reasoningSteps: ["Consultei diretamente os termos cadastrados nos seus glossários."],
        engineLabel: "Glossário · Offline",
      };
    }
  }

  // 1) Tarefas pendentes / Resumo do Dia
  if (
    payload.mode === "DAILY_BRIEFING" ||
    /\b(tarefas? pendentes?|minhas tarefas|lista de tarefas|o que tenho pra fazer|o que falta fazer|resumo do dia)\b/i.test(
      qNorm
    )
  ) {
    const open = listTasks(payload).filter((t) => !t.done);
    const pendingReminders = payload.reminders.filter((r) => !r.triggered);
    if (open.length === 0 && pendingReminders.length === 0) {
      return {
        answer:
          "Você não tem nenhuma tarefa ou lembrete pendente neste cofre no momento! 🎉\n\nSe quiser, pode me pedir: *\"Lembre-me amanhã às 9h de...\"* ou criar caixas de tarefa dentro de qualquer nota.",
        citations: [],
        toolProposals: [],
        groundedFound: true,
        confidence: "HIGH",
        reasoningSteps: ["Atalho instantâneo (sem GPU): verifiquei tarefas e lembretes do cofre."],
        engineLabel: "Instantâneo · Offline",
      };
    }

    const lines: string[] = ["Aqui está o que está pendente no seu cofre:\n"];
    if (open.length > 0) {
      lines.push(`**Tarefas abertas (${open.length}):**`);
      for (const t of open.slice(0, 15)) {
        lines.push(`- [ ] ${t.title} *(em **${t.pageTitle}**)*`);
      }
    }
    if (pendingReminders.length > 0) {
      lines.push(`\n**Lembretes (${pendingReminders.length}):**`);
      for (const r of pendingReminders.slice(0, 8)) {
        lines.push(`- **${r.label}** — ${formatDatePt(new Date(r.remindAt), true)}`);
      }
    }
    return {
      answer: lines.join("\n"),
      citations: retrieval.citations,
      toolProposals: [],
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: ["Atalho instantâneo (sem GPU): listei tarefas e lembretes direto do cofre."],
      engineLabel: "Instantâneo · Offline",
    };
  }

  // 2) Faxina / Saúde do Cofre
  if (
    payload.mode === "VAULT_CLEANUP" ||
    /\b(faxina|limpar o cofre|limpe meu cofre|saude do cofre|notas soltas|organizar cofre)\b/i.test(
      qNorm
    )
  ) {
    const health = computeVaultHealth(payload, now);
    const openTasksCount = listTasks(payload).filter((t) => !t.done).length;
    const looseNotes = activeNotes(payload).filter(
      (p) => !p.isTemplate && !p.parentPageId && !p.parentDatabaseId && p.kind === "NOTE"
    );
    const proposals: SamAiToolProposal[] = [];

    if (!readOnly) {
      for (const page of health.untagged.slice(0, 3)) {
        const tags = suggestTagsForPage(payload, page.id);
        if (tags.length > 0) {
          proposals.push({
            id: generateId("tool"),
            toolName: "ADD_TAGS",
            previewSummary: `Adicionar ${tags.map((t) => `#${t}`).join(" ")} em "${page.title}"`,
            arguments: { pageIds: [page.id], pageTitles: [page.title], tags },
            status: "AWAITING_CONFIRMATION",
          });
        }
      }
      for (const page of looseNotes.slice(0, 2)) {
        const suggestedFolder = suggestFolderForPage(payload, page.id);
        if (suggestedFolder) {
          proposals.push({
            id: generateId("tool"),
            toolName: "MOVE_TO_FOLDER",
            previewSummary: `Mover "${page.title}" para a pasta "${suggestedFolder.title}"`,
            arguments: {
              pageIds: [page.id],
              folderId: suggestedFolder.id,
              folderName: suggestedFolder.title,
            },
            status: "AWAITING_CONFIRMATION",
          });
        }
      }
      if (health.empty.length > 0) {
        proposals.push({
          id: generateId("tool"),
          toolName: "ARCHIVE_NOTES",
          previewSummary: `Mover ${health.empty.length} nota${health.empty.length > 1 ? "s" : ""} vazia${health.empty.length > 1 ? "s" : ""} para a Lixeira`,
          previewLines: health.empty.slice(0, 5).map((p) => `• ${p.title}`),
          arguments: {
            pageIds: health.empty.map((p) => p.id),
            reason: "Notas sem conteúdo",
          },
          status: "AWAITING_CONFIRMATION",
        });
      }
    }

    const lines = [
      `Fiz uma checagem rápida no cofre **${payload.vaultName}** (${health.totalNotes} notas):\n`,
      `- **Notas sem pasta:** ${looseNotes.length}`,
      `- **Notas sem tags:** ${health.untagged.length}`,
      `- **Notas isoladas (sem links):** ${health.orphans.length}`,
      `- **Notas vazias:** ${health.empty.length}`,
      `- **Tarefas em aberto:** ${openTasksCount}`,
    ];
    if (proposals.length > 0) {
      lines.push(
        "\nDeixei sugestões seguras prontas abaixo — clique em **Aplicar** nas que quiser confirmar!"
      );
    }

    return {
      answer: lines.join("\n"),
      citations: [],
      toolProposals: proposals,
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: ["Atalho instantâneo (sem GPU): diagnostiquei o cofre localmente."],
      engineLabel: "Instantâneo · Offline",
    };
  }

  // 3) Criar Lembrete (ancorado em pedido de ação, evitando falsos positivos em perguntas)
  const isReminderLookup =
    /\b(quais lembretes|meus lembretes|lista de lembretes|mostrar lembretes|lembretes pendentes|o que (?:eu )?pedi|voce viu se|tem algum lembrete|me lembre o que)\b/i.test(
      qNorm
    );
  const remMatch = !isReminderLookup
    ? question.match(
        /^(?:por favor,?\s*)?(?:ei sam,?\s*)?(?:lembre[- ]me|me lembre|crie um lembrete|criar lembrete|agende|agendar)\s+(?:de\s+)?(.+)/i
      )
    : null;
  if (remMatch && !readOnly) {
    const rawBody = remMatch[1].trim();
    const parsed = parseDateTimePt(rawBody, now);
    const dueDate = parsed?.date ?? new Date(now.getTime() + 60 * 60 * 1000);
    const label =
      rawBody
        .replace(
          /\b(hoje|amanh[aã]|depois de amanh[aã]|segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|domingo|[àa]s?\s*\d{1,2}(?:h|:?\d{2})?|daqui a \d+\s*(?:minutos?|horas?|dias?))\b/gi,
          ""
        )
        .replace(/\s{2,}/g, " ")
        .trim() || rawBody;

    const activePage = payload.pages.find(
      (p) => p.id === payload.activePageId && !p.isInTrash && p.kind !== "FOLDER"
    );
    const fallbackNote = payload.pages.find(
      (p) => !p.isInTrash && p.kind !== "FOLDER"
    );

    const proposal: SamAiToolProposal = {
      id: generateId("tool"),
      toolName: "SET_REMINDER",
      previewSummary: `Criar lembrete: "${label.slice(0, 60)}"`,
      previewLines: [
        `Quando: ${formatDatePt(dueDate, true)}`,
        ...(activePage ? [`Ligado à nota: ${activePage.title}`] : []),
      ],
      arguments: {
        label: label.slice(0, 90),
        remindAt: dueDate.toISOString(),
        pageId: activePage?.id ?? fallbackNote?.id ?? "",
      },
      status: "AWAITING_CONFIRMATION",
    };

    return {
      answer: `Preparei o lembrete **${label}** para **${formatDatePt(dueDate, true)}**. Clique em **Aplicar** abaixo para confirmar!`,
      citations: [],
      toolProposals: [proposal],
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: ["Atalho instantâneo (sem GPU): extraí data e título do lembrete."],
      engineLabel: "Instantâneo · Offline",
    };
  }

  // 4) Criar Nota / Captura Rápida
  const noteMatch = question.match(
    /^(?:anote|anota|crie uma nota|criar nota|registre|salve uma nota)\s*(?:sobre|que|:)?\s*(.+)/i
  );
  if (noteMatch && !readOnly) {
    const content = noteMatch[1].trim();
    const title = content.slice(0, 48).replace(/[.!?]+$/, "").trim() || "Nova Nota";
    const proposal: SamAiToolProposal = {
      id: generateId("tool"),
      toolName: "CREATE_PAGE",
      previewSummary: `Criar nota "${title}"`,
      previewLines: [content.slice(0, 120)],
      arguments: {
        title,
        icon: "file",
        paragraphs: [content],
        tags: ["captura"],
      },
      status: "AWAITING_CONFIRMATION",
    };
    return {
      answer: `Deixei a nova nota **${title}** pronta para salvar! Clique em **Aplicar** abaixo para criar no seu cofre.`,
      citations: [],
      toolProposals: [proposal],
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: ["Atalho instantâneo (sem GPU): montei prévia de criação de nota."],
      engineLabel: "Instantâneo · Offline",
    };
  }

  // 5) Criar Mapa Mental (Canvas)
  if (
    /\b(mapa mental|crie um quadro|criar quadro|crie um canvas|criar canvas)\b/i.test(qNorm) &&
    !readOnly
  ) {
    const centralTitle =
      question
        .replace(/.*?(?:mapa mental|quadro|canvas)\s*(?:sobre|de|do|da)?\s*/i, "")
        .replace(/[?.!]+$/, "")
        .trim() || payload.vaultName;
    const relatedPages =
      retrieval.hits.length >= 2
        ? [...new Map(retrieval.hits.map((h) => [h.page.id, h.page])).values()].slice(0, 6)
        : activeNotes(payload)
            .filter((p) => !p.isTemplate && p.kind !== "CANVAS")
            .slice(0, 6);

    const colors = ["cobalt", "teal", "amber", "violet", "emerald", "rose"] as const;
    const nodes = [
      {
        key: "center",
        title: centralTitle,
        text: `Mapa mental criado pelo Assistente SAM (${relatedPages.length} conexões).`,
        linkedPageId: null as string | null,
        color: "violet",
      },
      ...relatedPages.map((p, idx) => ({
        key: `n_${idx}`,
        title: p.title,
        text: getPageMarkdown(payload, p.id, 180).replace(/\n/g, " "),
        linkedPageId: p.id,
        color: colors[idx % colors.length],
      })),
    ];

    const edges = relatedPages.map((_, idx) => ({
      fromKey: "center",
      toKey: `n_${idx}`,
      label: "",
    }));

    const proposal: SamAiToolProposal = {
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
    };

    return {
      answer: `Montei um **Quadro Branco (Mapa Mental)** sobre **${centralTitle}** ligando ${relatedPages.length} nota(s) do seu cofre. Clique em **Aplicar** abaixo para criar!`,
      citations: retrieval.citations,
      toolProposals: [proposal],
      groundedFound: true,
      confidence: "HIGH",
      reasoningSteps: ["Atalho instantâneo (sem GPU): gerei a estrutura do Mapa Mental."],
      engineLabel: "Instantâneo · Offline",
    };
  }

  // 6) Cartões de estudo / Flashcards
  if (/\b(cart[oõ]es de estudo|flashcards?|criar quiz|crie um quiz)\b/i.test(qNorm)) {
    const activePage =
      payload.pages.find((p) => p.id === payload.activePageId && !p.isInTrash) ??
      retrieval.hits[0]?.page ??
      findPageByName(payload, question);

    if (activePage) {
      const md = getPageMarkdown(payload, activePage.id, 2600);
      const sentences = splitSentences(md)
        .filter((s) => s.length >= 25)
        .slice(0, 5);
      if (sentences.length > 0) {
        const paragraphs = sentences.flatMap((s, i) => [
          `## Cartão ${i + 1}`,
          `Pergunta: O que sua nota "${activePage.title}" diz sobre: ${s.slice(0, 55)}...?`,
          `Resposta: ${s}`,
        ]);
        const cardsMd = sentences
          .map(
            (s, i) =>
              `**Cartão ${i + 1}**\n- **Pergunta:** O que sua nota **${activePage.title}** diz sobre: *${s.slice(0, 55)}...*?\n- **Resposta:** ${s}`
          )
          .join("\n\n");

        const proposals: SamAiToolProposal[] = readOnly
          ? []
          : [
              {
                id: generateId("tool"),
                toolName: "CREATE_PAGE",
                previewSummary: `Salvar ${sentences.length} cartões de estudo de "${activePage.title}"`,
                previewLines: sentences.slice(0, 3).map((s) => `• ${s.slice(0, 80)}`),
                arguments: {
                  title: `Estudo: ${activePage.title}`,
                  icon: "book",
                  paragraphs,
                  tags: ["estudo", "flashcards"],
                },
                status: "AWAITING_CONFIRMATION",
              },
            ];

        return {
          answer: `Preparei **${sentences.length} cartões de estudo** a partir de **${activePage.title}**:\n\n${cardsMd}`,
          citations: retrieval.citations,
          toolProposals: proposals,
          groundedFound: true,
          confidence: "HIGH",
          reasoningSteps: ["Atalho instantâneo (sem GPU): extraí pontos-chave da nota em cartões."],
          engineLabel: "Instantâneo · Offline",
        };
      }
    }
  }

  // 7) Sugerir pasta e tags para a nota aberta
  if (/\b(sugira pasta|sugerir pasta|pasta e tags|sugira tags)\b/i.test(qNorm) && payload.activePageId) {
    const activePage = payload.pages.find((p) => p.id === payload.activePageId && !p.isInTrash);
    if (activePage && activePage.kind !== "FOLDER") {
      const folder = suggestFolderForPage(payload, activePage.id);
      const tags = suggestTagsForPage(payload, activePage.id);
      const proposals: SamAiToolProposal[] = [];

      if (!readOnly && folder && activePage.parentPageId !== folder.id) {
        proposals.push({
          id: generateId("tool"),
          toolName: "MOVE_TO_FOLDER",
          previewSummary: `Mover "${activePage.title}" para a pasta "${folder.title}"`,
          arguments: {
            pageIds: [activePage.id],
            folderId: folder.id,
            folderName: folder.title,
          },
          status: "AWAITING_CONFIRMATION",
        });
      }
      if (!readOnly && tags.length > 0) {
        proposals.push({
          id: generateId("tool"),
          toolName: "ADD_TAGS",
          previewSummary: `Adicionar ${tags.map((t) => `#${t}`).join(" ")} em "${activePage.title}"`,
          arguments: { pageIds: [activePage.id], pageTitles: [activePage.title], tags },
          status: "AWAITING_CONFIRMATION",
        });
      }

      const summaryParts = [
        folder
          ? `- **Pasta sugerida:** ${folder.title}`
          : "- **Pasta:** pode continuar na raiz (ou crie uma nova pasta temática).",
        tags.length > 0
          ? `- **Tags sugeridas:** #${tags.join(" #")}`
          : "- **Tags:** esta nota já está bem organizada.",
      ];

      return {
        answer: `Analisei **${activePage.title}**:\n\n${summaryParts.join("\n")}`,
        citations: [],
        toolProposals: proposals,
        groundedFound: true,
        confidence: "HIGH",
        reasoningSteps: ["Atalho instantâneo (sem GPU): calculei pasta e tags localmente."],
        engineLabel: "Instantâneo · Offline",
      };
    }
  }

  // 8) Ajuda direta do aplicativo SAM
  for (const topic of HELP_TOPICS) {
    if (
      topic.keywords.some((kw) => qNorm.includes(kw)) &&
      /\b(como|usar|ajuda|funciona|o que|onde|qual|funcoes)\b/i.test(qNorm)
    ) {
      return {
        answer: topic.answer,
        citations: [],
        toolProposals: [],
        groundedFound: true,
        confidence: "HIGH",
        reasoningSteps: ["Atalho instantâneo (sem GPU): respondi direto do guia do SAM."],
        engineLabel: "Instantâneo · Offline",
      };
    }
  }

  return null;
}

/**
 * Detecta pedidos híbridos na IA Local ("resuma X e salve em uma nota chamada Y" /
 * "...e adicione na nota aberta") e anexa uma prévia segura de 1 clique com o texto gerado!
 */
export function buildHybridLocalProposal(params: {
  question: string;
  generatedAnswer: string;
  activePage?: { id: string; title: string; kind?: string } | null;
  readOnly: boolean;
}): SamAiToolProposal[] {
  const { question, generatedAnswer, activePage, readOnly } = params;
  if (readOnly || !generatedAnswer.trim()) return [];
  const qNorm = normalizeText(question);

  // Pediu para inserir/adicionar na nota aberta
  if (
    activePage &&
    activePage.kind !== "FOLDER" &&
    /\b(adicion[ae]|insir[ae]|coloque|salve)\b.*\b(nesta nota|nessa nota|nota aberta|aqui na nota)\b/i.test(
      qNorm
    )
  ) {
    const paragraphs = generatedAnswer
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .slice(0, 12);
    return [
      {
        id: generateId("tool"),
        toolName: "APPEND_TO_NOTE",
        previewSummary: `Adicionar resposta gerada em "${activePage.title}"`,
        arguments: {
          pageId: activePage.id,
          pageTitle: activePage.title,
          paragraphs,
        },
        status: "AWAITING_CONFIRMATION",
      },
    ];
  }

  // Pediu para salvar o resultado em uma nova nota
  if (
    /\b(salv[ae]|cri[ae]|transform[ae]|guard[ae])\b.*\b(em (?:uma )?nova nota|numa nota|como nota|em uma nota)\b/i.test(
      qNorm
    )
  ) {
    const titleMatch = question.match(
      /(?:chamada|intitulada|com t[ií]tulo|sobre)\s+["“']?([^"”'\n.,!?]{3,60})["”']?/i
    );
    const title =
      titleMatch?.[1]?.trim() ||
      `Nota do SAM · ${new Date().toLocaleDateString("pt-BR")}`;
    const paragraphs = generatedAnswer
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .slice(0, 14);
    return [
      {
        id: generateId("tool"),
        toolName: "CREATE_PAGE",
        previewSummary: `Criar nova nota "${title}" com esta resposta`,
        arguments: {
          title,
          icon: "file",
          paragraphs,
          tags: ["sam-ia"],
        },
        status: "AWAITING_CONFIRMATION",
      },
    ];
  }

  return [];
}
