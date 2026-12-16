import { createInitialMultiVaultStorage } from "@/lib/db/seed-snapshot";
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
  expectGrounded: boolean;
  expectPageSubstring?: string;
  expectAnswerRegex?: RegExp;
  expectProposalTool?: string;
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
      scopeType: "WORKSPACE",
      pages: snap.pages,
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
      cellValues: snap.cellValues,
      reminders: snap.reminders,
      canvases: snap.canvases,
      ragChunks: snap.ragChunks.map(({ embedding: _e, ...rest }) => rest),
      history: tc.history ?? [],
    };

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
    if (
      tc.expectProposalTool &&
      !reply.toolProposals.some((tp) => tp.toolName === tc.expectProposalTool)
    ) {
      errors.push(
        `ferramenta proposta esperada: ${tc.expectProposalTool} (recebidas: ${reply.toolProposals.map((t) => t.toolName).join(", ")})`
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
