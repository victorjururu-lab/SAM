import type {
  SamBlock,
  SamMultiVaultStorage,
  SamPage,
  SamUser,
  SamVaultMeta,
  SamWorkspaceSnapshot,
} from "@/types/workspace";
import { rankSequence } from "@/lib/utils/fractional";
import { buildSemanticChunksForPage } from "@/lib/ai/rag/indexer";
import { escapeHtml } from "@/lib/utils/cn";

/**
 * Cria um cofre usando o modelo oficial de boas-vindas e tutorial do SAM.
 * Reutilizado tanto no primeiro acesso da conta quanto ao clicar em "+ Novo Cofre".
 */
export function createBlankVaultSnapshot(
  vaultId: string,
  vaultName: string,
  vaultIcon = "book"
): SamWorkspaceSnapshot {
  return createWelcomeVaultSnapshot({
    vaultId,
    vaultName,
    vaultIcon,
    isInitial: false,
  });
}

/**
 * Cofre modelo de boas-vindas e tutorial atualizado com todas as funções atuais do SAM.
 */
function createWelcomeVaultSnapshot(opts?: {
  vaultId?: string;
  vaultName?: string;
  vaultIcon?: string;
  isInitial?: boolean;
}): SamWorkspaceSnapshot {
  const isInitial = opts?.isInitial ?? true;
  const vaultId = opts?.vaultId ?? "vault_principal";
  const vaultName = opts?.vaultName?.trim() || "Meu Cofre";
  const vaultIcon = opts?.vaultIcon ?? "book";
  const welcomePageId = isInitial ? "note_boas_vindas" : `note_welcome_${vaultId}`;
  const welcomeTitle = isInitial
    ? "Bem-vindo ao SAM"
    : `Bem-vindo ao cofre ${vaultName}`;
  const now = new Date().toISOString();
  const ranks = rankSequence(24);

  const users: SamUser[] = [
    {
      id: "usr_me",
      name: "Você",
      email: "voce@sam.app",
      avatarColor: "#9C2D2D",
      role: "OWNER",
    },
  ];

  const pages: SamPage[] = [
    {
      id: welcomePageId,
      workspaceId: vaultId,
      kind: "NOTE",
      aliases: ["Início", "Guia do SAM", "Boas-vindas", "Tutorial"],
      tags: ["inicio", "tutorial"],
      teamspaceId: null,
      parentPageId: null,
      parentDatabaseId: null,
      parentItemPageId: null,
      ancestryPath: "/",
      sortOrder: ranks[0],
      title: welcomeTitle,
      visibility: "PRIVATE",
      iconType: "EMOJI",
      iconValue: vaultIcon,
      coverType: "NONE",
      coverValue: null,
      coverPositionY: 50,
      fontFamily: "SANS",
      smallText: false,
      fullWidth: false,
      isLocked: false,
      showBacklinks: true,
      showTableOfContents: false,
      isFavorite: false,
      isTemplate: false,
      isInTrash: false,
      ownerId: "usr_me",
      createdById: "usr_me",
      lastEditedById: "usr_me",
      createdAt: now,
      updatedAt: now,
    },
  ];

  const makeBlock = (
    idx: number,
    type: SamBlock["type"],
    html: string,
    plainText: string,
    props: Record<string, unknown> = {}
  ): SamBlock => ({
    id: isInitial ? `blk_welcome_${idx}` : `blk_welcome_${vaultId}_${idx}`,
    pageId: welcomePageId,
    parentBlockId: null,
    type,
    sortOrder: ranks[idx],
    html,
    plainText,
    props,
    createdById: "usr_me",
    lastEditedById: "usr_me",
    createdAt: now,
    updatedAt: now,
  });

  const blocks: SamBlock[] = [
    makeBlock(
      0,
      "CALLOUT",
      isInitial
        ? "Seja bem-vindo ao <strong>SAM</strong> — seu Sistema de Anotações e Mapeamento, com quadros visuais, coleções e assistente de IA, sincronizado entre computador e celular. Você pode editar ou apagar esta nota quando quiser."
        : `Este é o novo cofre isolado <strong>${escapeHtml(vaultName)}</strong>. Tudo o que você escrever aqui — notas, pastas, quadros brancos, coleções e conversas com o assistente — fica separado dos seus outros cofres. Você pode editar ou apagar esta nota quando quiser.`,
      isInitial
        ? "Seja bem-vindo ao SAM — seu Sistema de Anotações e Mapeamento, com quadros visuais, coleções e assistente de IA, sincronizado entre computador e celular. Você pode editar ou apagar esta nota quando quiser."
        : `Este é o novo cofre isolado ${vaultName}. Tudo o que você escrever aqui — notas, pastas, quadros brancos, coleções e conversas com o assistente — fica separado dos seus outros cofres. Você pode editar ou apagar esta nota quando quiser.`,
      { iconType: "EMOJI", iconValue: "sparkles", accentColor: "teal" }
    ),
    makeBlock(1, "HEADING_2", "Como usar cada função do SAM", "Como usar cada função do SAM"),
    makeBlock(
      2,
      "BULLETED_LIST_ITEM",
      "<strong>Notas, Parágrafos e Blocos:</strong> aperte <code>Enter</code> ou <code>Shift + Enter</code> quantas vezes quiser para criar novos parágrafos e linhas <strong>dentro do mesmo bloco</strong>. Para criar um <strong>novo bloco de texto</strong>, clique no botão <strong>+</strong> ao lado das opções do bloco. Você também pode <strong>arrastar blocos</strong> para reposicioná-los ou colocá-los lado a lado em colunas.",
      "Notas, Parágrafos e Blocos: aperte Enter ou Shift + Enter quantas vezes quiser para criar novos parágrafos e linhas dentro do mesmo bloco. Para criar um novo bloco de texto, clique no botão + ao lado das opções do bloco. Você também pode arrastar blocos para reposicioná-los ou colocá-los lado a lado em colunas."
    ),
    makeBlock(
      3,
      "BULLETED_LIST_ITEM",
      "<strong>Menu /, Checklists Recolhíveis e Links:</strong> digite <code>/</code> para inserir títulos, listas, <strong>checklists com texto recolhível</strong> (expanda e esconda detalhes dentro de cada tarefa), caixas de destaque, tabelas, códigos, equações, imagens, PDFs e coleções. Digite <code>[[</code> para conectar notas.",
      "Menu /, Checklists Recolhíveis e Links: digite / para inserir títulos, listas, checklists com texto recolhível (expanda e esconda detalhes dentro de cada tarefa), caixas de destaque, tabelas, códigos, equações, imagens, PDFs e coleções. Digite [[ para conectar notas."
    ),
    makeBlock(
      4,
      "BULLETED_LIST_ITEM",
      "<strong>Capas Personalizáveis:</strong> adicione fotos na capa de qualquer nota, arraste para ajustar o enquadramento ou ative o modo <strong>tamanho real</strong> (ao rolar para cima, a imagem expande inteira).",
      "Capas Personalizáveis: adicione fotos na capa de qualquer nota, arraste para ajustar o enquadramento ou ative o modo tamanho real (ao rolar para cima, a imagem expande inteira)."
    ),
    makeBlock(
      5,
      "BULLETED_LIST_ITEM",
      "<strong>Pastas, Cofres e Importação:</strong> organize tudo em pastas (com arrastar e soltar no computador e celular) ou crie cofres separados. Em <strong>Cofres</strong> você também pode importar notas do <strong>Obsidian</strong>, <strong>Notion</strong>, backups <code>.zip</code> e arquivos <code>.md</code>/<code>.csv</code>.",
      "Pastas, Cofres e Importação: organize tudo em pastas (com arrastar e soltar no computador e celular) ou crie cofres separados. Em Cofres você também pode importar notas do Obsidian, Notion, backups .zip e arquivos .md/.csv."
    ),
    makeBlock(
      6,
      "BULLETED_LIST_ITEM",
      "<strong>Armazenamento e Modo Convidado:</strong> em <strong>Cofres → Arquivos</strong>, escolha salvar no próprio aparelho (sem limite artificial), conectar seu <strong>Google Drive</strong> pessoal (sem limite por arquivo) ou usar a nuvem do SAM (500 MB por conta, até 15 MB por arquivo). Você também pode entrar como <strong>Convidado</strong> e migrar suas notas depois ao entrar com Google.",
      "Armazenamento e Modo Convidado: em Cofres → Arquivos, escolha salvar no próprio aparelho (sem limite artificial), conectar seu Google Drive pessoal (sem limite por arquivo) ou usar a nuvem do SAM (500 MB por conta, até 15 MB por arquivo). Você também pode entrar como Convidado e migrar suas notas depois ao entrar com Google."
    ),
    makeBlock(
      7,
      "BULLETED_LIST_ITEM",
      "<strong>Quadros Brancos (Canvas):</strong> dê duplo clique em áreas vazias para criar caixas de texto, arraste as bolinhas nas bordas para ligar com setas, selecione vários itens arrastando com o botão esquerdo e dê zoom com <code>Ctrl + scroll</code> (ou pinça no celular).",
      "Quadros Brancos (Canvas): dê duplo clique em áreas vazias para criar caixas de texto, arraste as bolinhas nas bordas para ligar com setas, selecione vários itens arrastando com o botão esquerdo e dê zoom com Ctrl + scroll (ou pinça no celular)."
    ),
    makeBlock(
      8,
      "BULLETED_LIST_ITEM",
      "<strong>Conexões e Grafo:</strong> as abas <strong>Conexões</strong> (backlinks e menções com 1 clique) e <strong>Grafo Local</strong> têm seu próprio painel independente do chat da IA. Clique em <strong>Grafo</strong> no topo para abrir o mapa global interativo.",
      "Conexões e Grafo: as abas Conexões (backlinks e menções com 1 clique) e Grafo Local têm seu próprio painel independente do chat da IA. Clique em Grafo no topo para abrir o mapa global interativo."
    ),
    makeBlock(
      9,
      "BULLETED_LIST_ITEM",
      "<strong>Assistente de IA e Histórico:</strong> clique em <strong>Assistente</strong> para conversar sobre suas notas e PDFs enviados, ver o <strong>Histórico</strong> em aba dedicada e conferir no topo qual IA está respondendo. Em <strong>⚙️</strong>, a aba <strong>Nuvem e Chave de API</strong> separa as IAs prontas para uso das que precisam de chave, e você também pode ativar a <strong>IA Local</strong> offline no aparelho.",
      "Assistente de IA e Histórico: clique em Assistente para conversar sobre suas notas e PDFs enviados, ver o Histórico em aba dedicada e conferir no topo qual IA está respondendo. Em configurações, a aba Nuvem e Chave de API separa as IAs prontas para uso das que precisam de chave, e você também pode ativar a IA Local offline no aparelho."
    ),
    makeBlock(
      10,
      "BULLETED_LIST_ITEM",
      "<strong>Coleções, Personalização e Atalhos:</strong> crie bancos de dados com Tabela, Kanban, Calendário, Timeline, Gráficos e Fórmulas. Personalize cores, fontes e layout no ícone de pincel no topo. Use <code>Ctrl + Z</code> / <code>Ctrl + Y</code> (ou desfazer/refazer no celular) e <code>Ctrl + K</code> para busca rápida.",
      "Coleções, Personalização e Atalhos: crie bancos de dados com Tabela, Kanban, Calendário, Timeline, Gráficos e Fórmulas. Personalize cores, fontes e layout no ícone de pincel no topo. Use Ctrl + Z / Ctrl + Y (ou desfazer/refazer no celular) e Ctrl + K para busca rápida."
    ),
    makeBlock(
      11,
      "PARAGRAPH",
      "Pronto para começar? Crie sua primeira nota ou pasta na barra lateral esquerda!",
      "Pronto para começar? Crie sua primeira nota ou pasta na barra lateral esquerda!"
    ),
  ];

  const ragChunks = pages.flatMap((page) =>
    buildSemanticChunksForPage({
      page,
      pageBlocks: blocks.filter((b) => b.pageId === page.id),
      syncedContainers: [],
      databases: [],
      properties: [],
    })
  );

  return {
    schemaVersion: 2,
    workspace: {
      id: vaultId,
      name: vaultName,
      slug: isInitial ? "meu-cofre" : vaultId,
      iconValue: vaultIcon,
    },
    currentUserId: "usr_me",
    users,
    teamspaces: [],
    pages,
    blocks,
    syncedContainers: [],
    databases: [],
    properties: [],
    cellValues: {},
    views: [],
    canvases: {},
    windowState: {
      splitDirection: "NONE",
      splitRatio: 0.5,
      focusedPaneId: "pane_primary",
      panes: [
        {
          id: "pane_primary",
          activeTabId: `tab_${welcomePageId}`,
          tabs: [
            {
              id: `tab_${welcomePageId}`,
              kind: "PAGE",
              pageId: welcomePageId,
              title: welcomeTitle,
              icon: vaultIcon,
              pinned: false,
            },
          ],
        },
      ],
      savedLayouts: [],
    },
    comments: [],
    versions: [],
    reminders: [],
    ragChunks,
    aiConversations: [
      {
        id: isInitial ? "conv_welcome_1" : `conv_${vaultId}`,
        title: "Conversa com o Assistente",
        scopeType: "WORKSPACE",
        updatedAt: now,
        messages: [
          {
            id: isInitial ? "msg_welcome_1" : `msg_init_${vaultId}`,
            role: "assistant",
            content: isInitial
              ? "Olá! Sou o **SAM**, seu assistente pessoal de anotações.\n\nPode me fazer perguntas sobre o que você anotar aqui, pedir resumos, criar tarefas ou tirar dúvidas sobre qualquer função do aplicativo!"
              : `Olá! Estou pronto para ajudar você no cofre **${vaultName}**.\n\nPode me fazer perguntas sobre o que você anotar aqui, pedir resumos, criar tarefas ou tirar dúvidas sobre qualquer função do aplicativo!`,
            groundedFound: true,
            createdAt: now,
          },
        ],
      },
    ],
  };
}

export function createInitialMultiVaultStorage(): SamMultiVaultStorage {
  const now = new Date().toISOString();
  const mainVault = createWelcomeVaultSnapshot();

  const vaultsMeta: SamVaultMeta[] = [
    {
      id: mainVault.workspace.id,
      name: "Meu Cofre",
      icon: "book",
      description: "Seu espaço principal de anotações, pastas e quadros",
      accentColor: "#9C2D2D",
      createdAt: now,
    },
  ];

  return {
    schemaVersion: 2,
    activeVaultId: mainVault.workspace.id,
    vaultsMeta,
    vaultSnapshots: {
      [mainVault.workspace.id]: mainVault,
    },
  };
}

export function createInitialSamSeedSnapshot(): SamWorkspaceSnapshot {
  return createWelcomeVaultSnapshot();
}
