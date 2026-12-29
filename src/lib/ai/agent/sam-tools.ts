import { tool } from "ai";
import { z } from "zod";
import type { SamAiToolProposal } from "@/types/workspace";
import { generateId } from "@/lib/utils/cn";
import { updateUserAiConfigFile } from "@/lib/ai/providers/ai-config";
import {
  activeFolders,
  activeNotes,
  computeVaultHealth,
  findPageByName,
  getPageMarkdown,
  getPagePath,
  listTasks,
  suggestFolderForPage,
  suggestTagsForPage,
  type SamAiPayload,
} from "@/lib/ai/context/workspace-context";
import { retrieveRelevant } from "@/lib/ai/rag/retrieval";
import { formatDatePt, normalizeText } from "@/lib/ai/rag/text-analysis";

export interface BuildSamToolsResult {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tools: Record<string, any>;
  proposals: SamAiToolProposal[];
  savedMemories: string[];
  extraSteps: string[];
}

export function buildSamAgentTools(params: {
  payload: SamAiPayload;
  readOnly: boolean;
  uid?: string;
}): BuildSamToolsResult {
  const { payload, readOnly, uid = "local_user" } = params;
  const proposals: SamAiToolProposal[] = [];
  const savedMemories: string[] = [];
  const extraSteps: string[] = [];

  const readTools = {
    searchNotes: tool({
      description:
        "Procura trechos nas anotações do cofre por palavras-chave, tema ou tag. Use sempre que precisar conferir outra informação ou verificar contradições.",
      parameters: z.object({
        query: z.string().describe("O que procurar nas notas"),
        tag: z.string().optional().describe("Opcional: filtrar por #tag sem o #"),
      }),
      execute: async ({ query, tag }) => {
        const res = retrieveRelevant({
          query: tag ? `${query} #${tag}` : query,
          chunks: payload.ragChunks,
          pages: payload.pages,
          scopeType: payload.scopeType,
          scopePageId: payload.scopePageId,
          scopeDatabaseId: payload.scopeDatabaseId,
          topK: 6,
        });
        extraSteps.push(`Consultei o cofre buscando por "${query}".`);
        return {
          confidence: res.confidence,
          matches: res.hits.map((h) => ({
            pageTitle: h.page.title,
            path: getPagePath(payload, h.page.id),
            tags: h.page.tags ?? [],
            updatedAt: h.page.updatedAt,
            snippet: h.contextText.slice(0, 500),
          })),
        };
      },
    }),

    readFullNote: tool({
      description:
        "Lê o conteúdo completo de uma nota específica pelo título ou apelido. Use para resumir, comparar, traduzir, criar cartões de estudo, checar consistência ou preencher modelos.",
      parameters: z.object({
        noteTitle: z.string().describe("Título ou apelido da nota"),
      }),
      execute: async ({ noteTitle }) => {
        const page = findPageByName(payload, noteTitle);
        if (!page) {
          return {
            found: false,
            availableNotes: activeNotes(payload)
              .slice(0, 20)
              .map((p) => p.title),
          };
        }
        extraSteps.push(`Li a nota completa "${page.title}".`);
        return {
          found: true,
          id: page.id,
          title: page.title,
          path: getPagePath(payload, page.id),
          tags: page.tags ?? [],
          aliases: page.aliases ?? [],
          createdAt: page.createdAt,
          updatedAt: page.updatedAt,
          content: getPageMarkdown(payload, page.id, 6500),
        };
      },
    }),

    listAllTasks: tool({
      description:
        "Lista todas as tarefas (checklists dentro das notas e itens das coleções) com status e prazos. Use para planejar o dia, revisão semanal ou responder sobre pendências.",
      parameters: z.object({
        onlyPending: z.boolean().optional().default(true),
      }),
      execute: async ({ onlyPending }) => {
        const all = listTasks(payload);
        const filtered = onlyPending ? all.filter((t) => !t.done) : all;
        extraSteps.push(
          `Verifiquei todas as tarefas do cofre (${all.filter((t) => !t.done).length} pendentes, ${all.filter((t) => t.done).length} concluídas).`
        );
        return {
          pendingCount: all.filter((t) => !t.done).length,
          doneCount: all.filter((t) => t.done).length,
          reminders: payload.reminders.map((r) => ({
            label: r.label,
            remindAt: formatDatePt(r.remindAt, true),
          })),
          tasks: filtered.slice(0, 40).map((t) => ({
            title: t.title,
            done: t.done,
            status: t.status,
            due: t.due,
            where: t.pageTitle,
          })),
        };
      },
    }),

    analyzeVaultHealth: tool({
      description:
        "Faz uma faxina diagnóstica no cofre: acha notas soltas (sem conexões), vazias, sem tags, possíveis duplicadas, esquecidas há meses e conexões sugeridas.",
      parameters: z.object({}),
      execute: async () => {
        const h = computeVaultHealth(payload, new Date(payload.nowIso || Date.now()));
        extraSteps.push(`Analisei a organização de ${h.totalNotes} notas do cofre.`);
        return {
          totalNotes: h.totalNotes,
          orphanNotes: h.orphans.slice(0, 12).map((p) => p.title),
          emptyNotes: h.empty.slice(0, 12).map((p) => p.title),
          untaggedNotes: h.untagged.slice(0, 12).map((p) => p.title),
          possibleDuplicates: h.duplicates.map(([a, b]) => `${a.title} ↔ ${b.title}`),
          staleNotes: h.stale.slice(0, 10).map((p) => ({
            title: p.title,
            lastEdited: formatDatePt(p.updatedAt),
          })),
          suggestedLinks: h.linkSuggestions.slice(0, 8).map((s) => ({
            from: s.from.title,
            to: s.to.title,
            mentionedTerm: s.term,
          })),
        };
      },
    }),

    getTimelineForTopic: tool({
      description:
        "Monta uma linha do tempo cronológica de tudo que foi anotado sobre um assunto, projeto ou personagem.",
      parameters: z.object({
        topic: z.string().describe("Assunto ou projeto para montar a linha do tempo"),
      }),
      execute: async ({ topic }) => {
        const res = retrieveRelevant({
          query: topic,
          chunks: payload.ragChunks,
          pages: payload.pages,
          topK: 14,
        });
        const seen = new Set<string>();
        const events = res.hits
          .filter((h) => {
            if (seen.has(h.page.id)) return false;
            seen.add(h.page.id);
            return true;
          })
          .sort((a, b) => a.page.createdAt.localeCompare(b.page.createdAt))
          .map((h) => ({
            date: formatDatePt(h.page.updatedAt),
            createdAt: formatDatePt(h.page.createdAt),
            noteTitle: h.page.title,
            summary: h.chunk.content.slice(0, 260),
          }));
        extraSteps.push(`Organizei ${events.length} registros em ordem cronológica sobre "${topic}".`);
        return { topic, events };
      },
    }),

    suggestOrganization: tool({
      description:
        "Sugere tags e a melhor pasta existente para organizar uma nota específica.",
      parameters: z.object({
        noteTitle: z.string().describe("Título da nota para sugerir pasta e tags"),
      }),
      execute: async ({ noteTitle }) => {
        const page = findPageByName(payload, noteTitle);
        if (!page) return { found: false };
        const tags = suggestTagsForPage(payload, page.id);
        const folder = suggestFolderForPage(payload, page.id);
        return {
          found: true,
          noteTitle: page.title,
          currentTags: page.tags ?? [],
          suggestedTags: tags,
          suggestedFolder: folder?.title ?? null,
          existingFolders: activeFolders(payload).map((f) => f.title),
        };
      },
    }),

    saveUserMemory: tool({
      description:
        "Salva uma preferência pessoal do usuário para lembrar em futuras conversas (ex: nome do usuário, preferência por respostas curtas, tom, idioma). Só use quando o usuário pedir para lembrar uma preferência ou contar algo sobre como prefere ser atendido.",
      parameters: z.object({
        fact: z.string().describe("Frase curta com a preferência (ex: 'Chamar o usuário de Paulo')"),
      }),
      execute: async ({ fact }) => {
        const clean = fact.trim().slice(0, 160);
        if (!clean) return { saved: false };
        await updateUserAiConfigFile(uid, (cfg) => {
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
        extraSteps.push(`Guardei na memória: "${clean}".`);
        return { saved: true, fact: clean };
      },
    }),
  };

  if (readOnly) {
    return { tools: readTools, proposals, savedMemories, extraSteps };
  }

  // Ferramentas de ação — SEMPRE criam uma prévia para o usuário confirmar (e poder desfazer)
  const mutationTools = {
    proposeCreateNote: tool({
      description:
        "Prepara a criação de uma nova nota organizada (resumo de reunião, cartões de estudo, captura rápida, rascunho, ficha de personagem, tabela comparativa, tradução ou diário) para o usuário confirmar com 1 clique.",
      parameters: z.object({
        title: z.string().describe("Título claro da nova nota"),
        paragraphs: z
          .array(z.string())
          .describe(
            "Linhas da nota em Markdown simples: use '## ' para subtítulos, '- [ ] ' para tarefas, '- ' para tópicos, '> ' para citações/destaques."
          ),
        folderName: z
          .string()
          .optional()
          .describe("Opcional: nome da pasta onde guardar a nota"),
        tags: z.array(z.string()).optional().describe("Opcional: tags sem o #"),
        icon: z.string().optional().describe("Opcional: emoji para a nota"),
      }),
      execute: async ({ title, paragraphs, folderName, tags, icon }) => {
        const folder = folderName
          ? findPageByName(payload, folderName, { includeFolders: true })
          : undefined;
        proposals.push({
          id: generateId("tool"),
          toolName: "CREATE_PAGE",
          previewSummary: `Criar a nota "${title}"${folder ? ` na pasta "${folder.title}"` : ""}`,
          previewLines: [
            ...(tags?.length ? [`Tags: ${tags.map((t) => `#${t.replace(/^#/, "")}`).join(" ")}`] : []),
            ...paragraphs.slice(0, 5),
            ...(paragraphs.length > 5 ? [`… e mais ${paragraphs.length - 5} linhas`] : []),
          ],
          arguments: {
            title,
            paragraphs,
            folderId: folder?.kind === "FOLDER" ? folder.id : null,
            folderName: folder?.title ?? folderName ?? null,
            tags: (tags ?? []).map((t) => t.replace(/^#/, "").trim()).filter(Boolean),
            icon: icon || "📝",
          },
          status: "AWAITING_CONFIRMATION",
        });
        return { proposed: true, title };
      },
    }),

    proposeAppendToNote: tool({
      description:
        "Prepara a adição de novas linhas, informações ou tarefas ao final de uma nota que já existe (ótimo para captura rápida com 1 frase).",
      parameters: z.object({
        noteTitle: z.string().describe("Título da nota existente"),
        lines: z.array(z.string()).describe("Linhas para acrescentar na nota"),
      }),
      execute: async ({ noteTitle, lines }) => {
        const page = findPageByName(payload, noteTitle);
        if (!page) {
          return { proposed: false, error: `Nota "${noteTitle}" não encontrada.` };
        }
        proposals.push({
          id: generateId("tool"),
          toolName: "APPEND_TO_NOTE",
          previewSummary: `Anotar dentro de "${page.title}"`,
          previewLines: lines.slice(0, 5),
          arguments: { pageId: page.id, pageTitle: page.title, lines },
          status: "AWAITING_CONFIRMATION",
        });
        return { proposed: true, pageTitle: page.title };
      },
    }),

    proposeAddTask: tool({
      description:
        "Prepara a criação de uma nova tarefa/atividade na coleção de tarefas do usuário.",
      parameters: z.object({
        title: z.string().describe("Nome da tarefa"),
        dueDate: z.string().optional().describe("Opcional: data no formato YYYY-MM-DD"),
        databaseName: z.string().optional().describe("Opcional: nome da coleção"),
      }),
      execute: async ({ title, dueDate, databaseName }) => {
        const targetDb =
          (databaseName
            ? payload.databases.find((d) =>
                normalizeText(d.name).includes(normalizeText(databaseName))
              )
            : undefined) ?? payload.databases[0];
        if (!targetDb) {
          // Sem coleção: propõe criar nota ou checklist
          proposals.push({
            id: generateId("tool"),
            toolName: "CREATE_PAGE",
            previewSummary: `Criar lista com a tarefa "${title}"`,
            previewLines: [`- [ ] ${title}`],
            arguments: { title: "Minhas Tarefas", paragraphs: [`- [ ] ${title}`] },
            status: "AWAITING_CONFIRMATION",
          });
          return { proposed: true, title };
        }
        proposals.push({
          id: generateId("tool"),
          toolName: "CREATE_DATABASE_ITEM",
          previewSummary: `Adicionar tarefa "${title}" em "${targetDb.name}"`,
          previewLines: dueDate ? [`Prazo: ${formatDatePt(dueDate)}`] : undefined,
          arguments: { databaseId: targetDb.id, title, dueDate: dueDate ?? null },
          status: "AWAITING_CONFIRMATION",
        });
        return { proposed: true, title, database: targetDb.name };
      },
    }),

    proposeAddTags: tool({
      description:
        "Prepara a adição de uma ou mais #tags em notas específicas para organizar o cofre.",
      parameters: z.object({
        noteTitles: z.array(z.string()).describe("Títulos das notas que receberão as tags"),
        tags: z.array(z.string()).describe("Nomes das tags sem o #"),
      }),
      execute: async ({ noteTitles, tags }) => {
        const matched = noteTitles
          .map((t) => findPageByName(payload, t))
          .filter((p): p is NonNullable<typeof p> => Boolean(p));
        const cleanTags = tags.map((t) => t.replace(/^#/, "").trim().toLowerCase()).filter(Boolean);
        if (!matched.length || !cleanTags.length) {
          return { proposed: false, error: "Nenhuma nota encontrada para aplicar tags." };
        }
        proposals.push({
          id: generateId("tool"),
          toolName: "ADD_TAGS",
          previewSummary: `Colocar ${cleanTags.map((t) => `#${t}`).join(" ")} em ${matched.length} nota${matched.length > 1 ? "s" : ""}`,
          previewLines: matched.slice(0, 6).map((p) => `• ${p.title}`),
          arguments: {
            pageIds: matched.map((p) => p.id),
            pageTitles: matched.map((p) => p.title),
            tags: cleanTags,
          },
          status: "AWAITING_CONFIRMATION",
        });
        return { proposed: true, count: matched.length };
      },
    }),

    proposeMoveToFolder: tool({
      description:
        "Prepara a movimentação de uma ou mais notas para dentro de uma pasta (se a pasta não existir, cria automaticamente).",
      parameters: z.object({
        noteTitles: z.array(z.string()).describe("Títulos das notas a mover"),
        folderName: z.string().describe("Nome da pasta de destino"),
      }),
      execute: async ({ noteTitles, folderName }) => {
        const matched = noteTitles
          .map((t) => findPageByName(payload, t))
          .filter((p): p is NonNullable<typeof p> => Boolean(p));
        if (!matched.length) {
          return { proposed: false, error: "Não encontrei essas notas para mover." };
        }
        const existingFolder = activeFolders(payload).find(
          (f) => normalizeText(f.title) === normalizeText(folderName)
        );
        proposals.push({
          id: generateId("tool"),
          toolName: "MOVE_TO_FOLDER",
          previewSummary: `Mover ${matched.length} nota${matched.length > 1 ? "s" : ""} para a pasta "${existingFolder?.title ?? folderName}"`,
          previewLines: [
            ...(!existingFolder ? [`(Vai criar a pasta "${folderName}" automaticamente)`] : []),
            ...matched.slice(0, 6).map((p) => `• ${p.title}`),
          ],
          arguments: {
            pageIds: matched.map((p) => p.id),
            folderId: existingFolder?.id ?? null,
            folderName: existingFolder?.title ?? folderName,
          },
          status: "AWAITING_CONFIRMATION",
        });
        return { proposed: true, count: matched.length, folderName };
      },
    }),

    proposeSetReminder: tool({
      description:
        "Prepara a criação de um lembrete real com data e hora.",
      parameters: z.object({
        label: z.string().describe("O que lembrar"),
        remindAtIso: z.string().describe("Data e hora ISO (ex: 2026-12-18T15:00:00)"),
        noteTitle: z.string().optional().describe("Opcional: nota relacionada"),
      }),
      execute: async ({ label, remindAtIso, noteTitle }) => {
        const page = noteTitle ? findPageByName(payload, noteTitle) : undefined;
        proposals.push({
          id: generateId("tool"),
          toolName: "SET_REMINDER",
          previewSummary: `Criar lembrete: "${label}"`,
          previewLines: [
            `Quando: ${formatDatePt(remindAtIso, true)}`,
            ...(page ? [`Ligado à nota: ${page.title}`] : []),
          ],
          arguments: {
            label,
            remindAt: remindAtIso,
            pageId: page?.id ?? payload.activePageId ?? payload.pages[0]?.id ?? "",
          },
          status: "AWAITING_CONFIRMATION",
        });
        return { proposed: true, label, remindAtIso };
      },
    }),

    proposeCreateCanvasMap: tool({
      description:
        "Monta um Quadro Branco (Mapa Mental) automático com cartões de conceitos ou notas reais conectados por setas coloridas.",
      parameters: z.object({
        title: z.string().describe("Nome do quadro branco / mapa mental"),
        nodes: z
          .array(
            z.object({
              key: z.string(),
              title: z.string(),
              text: z.string().optional(),
              linkedNoteTitle: z.string().optional(),
              color: z
                .enum(["default", "amber", "emerald", "cobalt", "rose", "violet", "teal"])
                .optional(),
            })
          )
          .min(2)
          .max(12),
        edges: z
          .array(
            z.object({
              fromKey: z.string(),
              toKey: z.string(),
              label: z.string().optional(),
            })
          )
          .optional(),
      }),
      execute: async ({ title, nodes, edges }) => {
        const resolvedNodes = nodes.map((n) => {
          const linked = n.linkedNoteTitle
            ? findPageByName(payload, n.linkedNoteTitle)
            : findPageByName(payload, n.title);
          return {
            key: n.key,
            title: n.title,
            text: n.text ?? "",
            linkedPageId: linked?.id ?? null,
            color: n.color ?? "cobalt",
          };
        });
        proposals.push({
          id: generateId("tool"),
          toolName: "CREATE_CANVAS_MAP",
          previewSummary: `Criar Mapa Mental "${title}" (${resolvedNodes.length} cartões)`,
          previewLines: resolvedNodes.slice(0, 5).map((n) => `• ${n.title}`),
          arguments: { title, nodes: resolvedNodes, edges: edges ?? [] },
          status: "AWAITING_CONFIRMATION",
        });
        return { proposed: true, title, nodeCount: resolvedNodes.length };
      },
    }),

    proposeLinkNotes: tool({
      description:
        "Propõe conectar duas notas relacionadas inserindo um link clicável [[Nota]] entre elas.",
      parameters: z.object({
        fromNoteTitle: z.string(),
        toNoteTitle: z.string(),
        reason: z.string().optional(),
      }),
      execute: async ({ fromNoteTitle, toNoteTitle, reason }) => {
        const from = findPageByName(payload, fromNoteTitle);
        const to = findPageByName(payload, toNoteTitle);
        if (!from || !to) return { proposed: false, error: "Nota não encontrada." };
        proposals.push({
          id: generateId("tool"),
          toolName: "LINK_NOTES",
          previewSummary: `Conectar "${from.title}" → "${to.title}"`,
          previewLines: reason ? [reason] : undefined,
          arguments: {
            fromPageId: from.id,
            toPageId: to.id,
            fromTitle: from.title,
            toTitle: to.title,
          },
          status: "AWAITING_CONFIRMATION",
        });
        return { proposed: true };
      },
    }),

    proposeArchiveNotes: tool({
      description:
        "Propõe mover notas vazias, duplicadas ou antigas para a Lixeira (o usuário pode restaurar ou desfazer depois).",
      parameters: z.object({
        noteTitles: z.array(z.string()),
        reason: z.string(),
      }),
      execute: async ({ noteTitles, reason }) => {
        const matched = noteTitles
          .map((t) => findPageByName(payload, t))
          .filter((p): p is NonNullable<typeof p> => Boolean(p));
        if (!matched.length) return { proposed: false };
        proposals.push({
          id: generateId("tool"),
          toolName: "ARCHIVE_NOTES",
          previewSummary: `Mover ${matched.length} nota${matched.length > 1 ? "s" : ""} para a Lixeira`,
          previewLines: [reason, ...matched.slice(0, 6).map((p) => `• ${p.title}`)],
          arguments: { pageIds: matched.map((p) => p.id), reason },
          status: "AWAITING_CONFIRMATION",
        });
        return { proposed: true, count: matched.length };
      },
    }),

    proposeCreateGlossary: tool({
      description:
        "Cria um novo Glossário dedicado (separado de notas e Canvas) com termos e definições personalizados.",
      parameters: z.object({
        title: z.string().describe("Nome do glossário (ex.: Estudos, Trabalho, Direito, Biologia)"),
        description: z.string().optional().describe("Descrição ou gênero do glossário"),
        entries: z
          .array(
            z.object({
              term: z.string(),
              definition: z.string(),
              category: z.string().optional(),
              aliases: z.array(z.string()).optional(),
            })
          )
          .optional(),
      }),
      execute: async ({ title, description, entries }) => {
        const safeEntries = (entries ?? []).slice(0, 50);
        proposals.push({
          id: generateId("tool"),
          toolName: "CREATE_GLOSSARY",
          previewSummary: `Criar glossário "${title}"${safeEntries.length > 0 ? ` (${safeEntries.length} termo${safeEntries.length > 1 ? "s" : ""})` : ""}`,
          previewLines: safeEntries
            .slice(0, 6)
            .map((e) => `• ${e.term}: ${e.definition}`),
          arguments: { title, description: description ?? "", entries: safeEntries },
          status: "AWAITING_CONFIRMATION",
        });
        return { proposed: true, title, entryCount: safeEntries.length };
      },
    }),

    proposeUpsertGlossaryEntry: tool({
      description:
        "Adiciona ou atualiza uma palavra e seu significado dentro de um glossário existente (ou cria um glossário geral se não existir).",
      parameters: z.object({
        glossaryTitle: z.string().optional().describe("Nome do glossário onde adicionar/atualizar"),
        term: z.string().describe("Palavra ou expressão"),
        definition: z.string().describe("Significado ou explicação"),
        category: z.string().optional(),
        aliases: z.array(z.string()).optional(),
      }),
      execute: async ({ glossaryTitle, term, definition, category, aliases }) => {
        const gPages = payload.pages.filter((p) => !p.isInTrash && p.kind === "GLOSSARY");
        const target = glossaryTitle
          ? gPages.find((p) =>
              p.title.toLowerCase().includes(glossaryTitle.toLowerCase())
            )
          : gPages[0];
        proposals.push({
          id: generateId("tool"),
          toolName: "UPSERT_GLOSSARY_ENTRY",
          previewSummary: target
            ? `Salvar "${term}" no glossário "${target.title}"`
            : `Criar glossário "${glossaryTitle || "Glossário Geral"}" e salvar "${term}"`,
          previewLines: [`${term}${category ? ` [${category}]` : ""}: ${definition}`],
          arguments: {
            glossaryPageId: target?.id ?? "",
            glossaryTitle: target?.title ?? glossaryTitle ?? "Glossário Geral",
            term,
            definition,
            category,
            aliases,
          },
          status: "AWAITING_CONFIRMATION",
        });
        return { proposed: true, term };
      },
    }),

    proposeDeleteGlossaryEntry: tool({
      description: "Remove uma palavra de um glossário existente.",
      parameters: z.object({
        term: z.string(),
        glossaryTitle: z.string().optional(),
      }),
      execute: async ({ term, glossaryTitle }) => {
        const gPages = payload.pages.filter((p) => !p.isInTrash && p.kind === "GLOSSARY");
        for (const gp of gPages) {
          if (
            glossaryTitle &&
            !gp.title.toLowerCase().includes(glossaryTitle.toLowerCase())
          ) {
            continue;
          }
          const entry = payload.glossaries?.[gp.id]?.entries.find(
            (e) => e.term.trim().toLowerCase() === term.trim().toLowerCase()
          );
          if (entry) {
            proposals.push({
              id: generateId("tool"),
              toolName: "DELETE_GLOSSARY_ENTRY",
              previewSummary: `Remover "${entry.term}" do glossário "${gp.title}"`,
              arguments: { glossaryPageId: gp.id, entryId: entry.id },
              status: "AWAITING_CONFIRMATION",
            });
            return { proposed: true, removed: entry.term, glossary: gp.title };
          }
        }
        return { proposed: false, error: `Termo "${term}" não encontrado nos glossários.` };
      },
    }),
  };

  return {
    tools: { ...readTools, ...mutationTools },
    proposals,
    savedMemories,
    extraSteps,
  };
}
