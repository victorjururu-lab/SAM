import { createInitialMultiVaultStorage } from "./eval-fixture";
import {
  extractLinkTargets,
  htmlToLiteText,
  type SamAiHistoryTurn,
  type SamAiPayload,
} from "@/lib/ai/context/workspace-context";
import { runPrecisionRetrieval } from "@/lib/ai/rag/pipeline";
import { runLocalAssistantEngine } from "@/lib/ai/agent/local-engine";
import { DEFAULT_PREFERENCES } from "@/lib/ai/providers/ai-config";

interface EvalCase {
  name: string;
  vaultId: string;
  question: string;
  history?: SamAiHistoryTurn[];
  scopeType?: "WORKSPACE" | "PAGE_SUBTREE" | "DATABASE";
  scopePageId?: string | null;
  mutatePayload?: (payload: SamAiPayload) => void;
  expectGrounded: boolean;
  expectPageSubstring?: string;
  expectAnswerRegex?: RegExp;
  expectNotAnswerRegex?: RegExp;
  expectProposalTool?: string;
  expectNotProposalTool?: string;
  expectHitContentRegex?: RegExp;
}

const CASES: EvalCase[] = [
  {
    name: "Sinônimo: preço da hospedagem em Lisboa",
    vaultId: "vault_pessoal",
    question: "Quanto vamos gastar com hospedagem em Lisboa?",
    expectGrounded: true,
    expectPageSubstring: "Lisboa",
    expectAnswerRegex: /4\.200|Chiado/i,
  },
  {
    name: "Pergunta de data: quando vamos para Lisboa",
    vaultId: "vault_pessoal",
    question: "Em que datas ficaremos no hotel em Lisboa?",
    expectGrounded: true,
    expectPageSubstring: "Lisboa",
    expectAnswerRegex: /12 e 20 de julho/i,
  },
  {
    name: "Continuação de conversa (histórico): e o bairro?",
    vaultId: "vault_pessoal",
    question: "E em qual bairro fica?",
    history: [
      { role: "user", content: "Onde vamos ficar em Lisboa?" },
      { role: "assistant", content: "Na nota **Viagem para Lisboa**, o hotel reservado é a Pousada Solar do Chiado." },
    ],
    expectGrounded: true,
    expectPageSubstring: "Lisboa",
    expectAnswerRegex: /Chiado/i,
  },
  {
    name: "Dica de alimentação / horário em Belém",
    vaultId: "vault_pessoal",
    question: "Que horas devo ir comer pastéis de nata em Belém?",
    expectGrounded: true,
    expectPageSubstring: "Belém",
    expectAnswerRegex: /9h30/i,
  },
  {
    name: "Meta de leitura diária",
    vaultId: "vault_pessoal",
    question: "Quantas páginas quero ler por noite?",
    expectGrounded: true,
    expectPageSubstring: "Livros",
    expectAnswerRegex: /25/i,
  },
  {
    name: "Tarefas pendentes do cofre",
    vaultId: "vault_pessoal",
    question: "Quais tarefas estão pendentes?",
    expectGrounded: true,
    expectAnswerRegex: /passaporte|passagens|pendente/i,
  },
  {
    name: "Cofre Criativo/RPG: personagem Lyra Vance",
    vaultId: "vault_criativo",
    question: "Quem é Lyra Vance e o que ela carrega?",
    expectGrounded: true,
    expectPageSubstring: "Lyra",
    expectAnswerRegex: /Bússola de Âmbar|cartógrafa/i,
  },
  {
    name: "Cofre Criativo/RPG: lenda de Vaeloria",
    vaultId: "vault_criativo",
    question: "Qual é a lenda sobre os faróis de Vaeloria?",
    expectGrounded: true,
    expectPageSubstring: "Vaeloria",
    expectAnswerRegex: /Guardiã das Cinzas|faróis/i,
  },
  {
    name: "Honestidade: informação que NÃO existe nas notas",
    vaultId: "vault_pessoal",
    question: "Qual é a senha do meu cofre bancário na Suíça?",
    expectGrounded: false,
    expectAnswerRegex: /não encontrei|não vou inventar/i,
  },
  {
    name: "Lembrete com data natural PT-BR",
    vaultId: "vault_pessoal",
    question: "Me lembre de ligar para o dentista sexta às 15h",
    expectGrounded: true,
    expectProposalTool: "SET_REMINDER",
  },
  {
    name: "Captura rápida em 1 frase",
    vaultId: "vault_pessoal",
    question: "Anota que preciso levar protetor solar na viagem para Lisboa",
    expectGrounded: true,
    expectProposalTool: "APPEND_TO_NOTE",
  },
  {
    name: "Faxina / limpeza do cofre",
    vaultId: "vault_pessoal",
    question: "Faça uma faxina no meu cofre",
    expectGrounded: true,
    expectAnswerRegex: /Notas soltas|sem #tags/i,
  },
  {
    name: "Cartões de estudo automáticos",
    vaultId: "vault_pessoal",
    question: "Crie cartões de estudo sobre Lisboa",
    expectGrounded: true,
    expectProposalTool: "CREATE_PAGE",
  },
  {
    name: "Mapa mental automático no Canvas",
    vaultId: "vault_pessoal",
    question: "Crie um mapa mental sobre minhas férias",
    expectGrounded: true,
    expectProposalTool: "CREATE_CANVAS_MAP",
  },
  {
    name: "Coleção (Database) no pipeline da nuvem",
    vaultId: "vault_pessoal",
    question: "Qual é o orçamento do projeto Reforma da Cozinha?",
    mutatePayload: (p) => {
      const dbId = "db_eval_projetos";
      const rowId = "page_eval_cozinha";
      const propBudgetId = "prop_eval_budget";
      const propStatusId = "prop_eval_status";
      p.databases.push({
        id: dbId,
        name: "Projetos da Casa",
        hostPageId: rowId,
        iconValue: "database",
      });
      p.properties.push(
        { id: propBudgetId, databaseId: dbId, name: "Orçamento", type: "TEXT", options: [] },
        {
          id: propStatusId,
          databaseId: dbId,
          name: "Status",
          type: "STATUS",
          options: [{ id: "opt_run", name: "Em andamento", color: "amber", statusGroup: "IN_PROGRESS", sortOrder: "a0" }],
        }
      );
      p.pages.push({
        id: rowId,
        workspaceId: p.vaultId,
        teamspaceId: null,
        parentPageId: null,
        parentDatabaseId: dbId,
        parentItemPageId: null,
        kind: "NOTE",
        ancestryPath: "/",
        sortOrder: "zz1",
        title: "Reforma da Cozinha",
        visibility: "PRIVATE",
        ownerId: "usr_me",
        iconType: "LUCIDE",
        iconValue: "file",
        coverType: "NONE",
        coverValue: null,
        coverPositionY: 50,
        fontFamily: "SANS",
        smallText: false,
        fullWidth: false,
        isLocked: false,
        isFavorite: false,
        isTemplate: false,
        showBacklinks: false,
        showTableOfContents: false,
        isInTrash: false,
        createdById: "usr_me",
        lastEditedById: "usr_me",
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-10T10:00:00.000Z",
      });
      p.cellValues[rowId] = {
        [propBudgetId]: { text: "R$ 18.500" },
        [propStatusId]: { optionId: "opt_run" },
      };
    },
    expectGrounded: true,
    expectPageSubstring: "Reforma da Cozinha",
    expectHitContentRegex: /18\.500/,
  },
  {
    name: "Canvas contextualizado ('neste quadro') no pipeline da nuvem",
    vaultId: "vault_pessoal",
    question: "Qual é o prazo principal neste quadro?",
    mutatePayload: (p) => {
      const boardId = "canvas_eval_roadmap";
      p.activePageId = boardId;
      p.pages.push({
        id: boardId,
        workspaceId: p.vaultId,
        teamspaceId: null,
        parentPageId: null,
        parentDatabaseId: null,
        parentItemPageId: null,
        kind: "CANVAS",
        ancestryPath: "/",
        sortOrder: "zz2",
        title: "Quadro Lançamento App",
        visibility: "PRIVATE",
        ownerId: "usr_me",
        iconType: "LUCIDE",
        iconValue: "layout",
        coverType: "NONE",
        coverValue: null,
        coverPositionY: 50,
        fontFamily: "SANS",
        smallText: false,
        fullWidth: false,
        isLocked: false,
        isFavorite: false,
        isTemplate: false,
        showBacklinks: false,
        showTableOfContents: false,
        isInTrash: false,
        createdById: "usr_me",
        lastEditedById: "usr_me",
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-10T10:00:00.000Z",
      });
      p.canvases = {
        ...(p.canvases ?? {}),
        [boardId]: {
          viewport: { x: 0, y: 0, zoom: 1 },
          nodes: [
            {
              id: "n_eval_1",
              canvasPageId: boardId,
              type: "TEXT_CARD",
              x: 0,
              y: 0,
              width: 240,
              height: 120,
              title: "Prazo Principal",
              text: "Entrega final do beta em 28 de janeiro.",
              color: "cobalt",
            },
          ],
          edges: [],
        },
      };
    },
    expectGrounded: true,
    expectPageSubstring: "Quadro Lançamento App",
    expectHitContentRegex: /28 de janeiro/i,
  },
  {
    name: "Ajuda de configuração de IA sem referência antiga ao Disco X:",
    vaultId: "vault_pessoal",
    question: "Como configurar minha chave de API da IA?",
    expectGrounded: true,
    expectAnswerRegex: /engrenagem|Privado/i,
    expectNotAnswerRegex: /Disco X:/i,
  },
  {
    name: "Pergunta sobre lembretes não cria lembrete falso",
    vaultId: "vault_pessoal",
    question: "Quais lembretes eu tenho pendentes?",
    expectGrounded: true,
    expectNotProposalTool: "SET_REMINDER",
  },
];

async function main() {
  const storage = createInitialMultiVaultStorage();
  let passed = 0;

  for (const tc of CASES) {
    const snap = storage.vaultSnapshots[tc.vaultId];
    const vaultMeta = storage.vaultsMeta.find((v) => v.id === tc.vaultId);
    const payload: SamAiPayload = {
      vaultId: tc.vaultId,
      vaultName: vaultMeta?.name ?? tc.vaultId,
      nowIso: "2026-12-15T12:00:00.000Z",
      activePageId: snap.pages.find((p) => !p.isInTrash && p.kind !== "FOLDER")?.id ?? null,
      scopeType: tc.scopeType ?? "WORKSPACE",
      scopePageId: tc.scopePageId ?? null,
      pages: snap.pages.map((p) => ({ ...p })),
      blocks: snap.blocks.map((b) => ({
        id: b.id,
        pageId: b.pageId,
        parentBlockId: b.parentBlockId,
        type: b.type,
        sortOrder: b.sortOrder,
        text: htmlToLiteText(b.html, b.plainText),
        checked: b.props.checked,
        linkTargets: extractLinkTargets(b.html),
      })),
      databases: snap.databases.map((d) => ({
        id: d.id,
        name: d.name,
        hostPageId: d.hostPageId,
        iconValue: d.iconValue,
      })),
      properties: snap.properties.map((p) => ({
        id: p.id,
        databaseId: p.databaseId,
        name: p.name,
        type: p.type,
        options: p.options,
      })),
      cellValues: { ...snap.cellValues },
      reminders: [...snap.reminders],
      canvases: { ...snap.canvases },
      ragChunks: snap.ragChunks.map(({ embedding: _e, ...rest }) => rest),
      history: tc.history ?? [],
    };
    if (tc.mutatePayload) {
      tc.mutatePayload(payload);
    }

    const retrieval = await runPrecisionRetrieval({
      question: tc.question,
      payload,
      topK: 6,
      skipLlmStages: true,
    });

    const reply = runLocalAssistantEngine({
      question: tc.question,
      payload,
      retrieval,
      preferences: DEFAULT_PREFERENCES,
      memories: [],
    });

    const errors: string[] = [];
    if (reply.groundedFound !== tc.expectGrounded) {
      errors.push(`groundedFound=${reply.groundedFound} (esperado ${tc.expectGrounded})`);
    }
    if (
      tc.expectPageSubstring &&
      !reply.citations.some((c) =>
        c.pageTitle.toLowerCase().includes(tc.expectPageSubstring!.toLowerCase())
      )
    ) {
      errors.push(
        `citação não contém "${tc.expectPageSubstring}" (citadas: ${reply.citations.map((c) => c.pageTitle).join(", ")})`
      );
    }
    if (tc.expectAnswerRegex && !tc.expectAnswerRegex.test(reply.answer)) {
      errors.push(`resposta não bateu com ${tc.expectAnswerRegex}: "${reply.answer.slice(0, 120)}"`);
    }
    if (tc.expectNotAnswerRegex && tc.expectNotAnswerRegex.test(reply.answer)) {
      errors.push(`resposta NÃO deveria bater com ${tc.expectNotAnswerRegex}: "${reply.answer.slice(0, 120)}"`);
    }
    if (
      tc.expectHitContentRegex &&
      !retrieval.hits.some((h) => tc.expectHitContentRegex!.test(h.chunk.content))
    ) {
      errors.push(
        `nenhum trecho recuperado bateu com ${tc.expectHitContentRegex} (hits: ${retrieval.hits.map((h) => h.chunk.content.slice(0, 50)).join(" | ")})`
      );
    }
    if (
      tc.expectProposalTool &&
      !reply.toolProposals.some((tp) => tp.toolName === tc.expectProposalTool)
    ) {
      errors.push(
        `ferramenta proposta esperada: ${tc.expectProposalTool} (recebidas: ${reply.toolProposals.map((t) => t.toolName).join(", ")})`
      );
    }
    if (
      tc.expectNotProposalTool &&
      reply.toolProposals.some((tp) => tp.toolName === tc.expectNotProposalTool)
    ) {
      errors.push(
        `ferramenta NÃO deveria ter sido proposta: ${tc.expectNotProposalTool}`
      );
    }

    if (errors.length === 0) {
      passed++;
      console.log(`✅ [PASS] ${tc.name}`);
    } else {
      console.log(`❌ [FAIL] ${tc.name} -> ${errors.join(" | ")}`);
    }
  }

  console.log(`\nResultado final: ${passed}/${CASES.length} testes passaram (${Math.round((passed / CASES.length) * 100)}%).`);
  if (passed < CASES.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
