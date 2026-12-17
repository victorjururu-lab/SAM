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

/**
 * Cria um cofre limpo quando o usuário clica em "+ Novo Cofre"
 */
export function createBlankVaultSnapshot(
  vaultId: string,
  vaultName: string,
  vaultIcon = "book"
): SamWorkspaceSnapshot {
  const now = new Date().toISOString();
  const ranks = rankSequence(10);

  const users: SamUser[] = [
    {
      id: "usr_me",
      name: "Você",
      email: "voce@sam.app",
      avatarColor: "#9C2D2D",
      role: "OWNER",
    },
  ];

  const welcomePageId = `note_welcome_${vaultId}`;

  const pages: SamPage[] = [
    {
      id: welcomePageId,
      workspaceId: vaultId,
      kind: "NOTE",
      aliases: ["Início"],
      tags: ["inicio"],
      teamspaceId: null,
      parentPageId: null,
      parentDatabaseId: null,
      parentItemPageId: null,
      ancestryPath: "/",
      sortOrder: ranks[0],
      title: `Bem-vindo ao cofre ${vaultName}`,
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

  const blocks: SamBlock[] = [
    {
      id: `blk_w1_${vaultId}`,
      pageId: welcomePageId,
      parentBlockId: null,
      type: "CALLOUT",
      sortOrder: ranks[0],
      html: "Este é um <strong>cofre isolado</strong>. Tudo o que você escrever aqui — notas, pastas, quadros brancos e conversas com o assistente — fica separado dos seus outros cofres.",
      plainText:
        "Este é um cofre isolado. Tudo o que você escrever aqui — notas, pastas, quadros brancos e conversas com o assistente — fica separado dos seus outros cofres.",
      props: { iconType: "EMOJI", iconValue: "sparkles", accentColor: "teal" },
      createdById: "usr_me",
      lastEditedById: "usr_me",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `blk_w2_${vaultId}`,
      pageId: welcomePageId,
      parentBlockId: null,
      type: "PARAGRAPH",
      sortOrder: ranks[1],
      html: "Comece a digitar abaixo, use <code>/</code> para inserir blocos ou digite <code>[[</code> para conectar uma nota à outra.",
      plainText:
        "Comece a digitar abaixo, use / para inserir blocos ou digite [[ para conectar uma nota à outra.",
      props: {},
      createdById: "usr_me",
      lastEditedById: "usr_me",
      createdAt: now,
      updatedAt: now,
    },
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
      slug: vaultId,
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
              title: `Bem-vindo ao cofre ${vaultName}`,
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
        id: `conv_${vaultId}`,
        title: "Conversa com o Assistente",
        scopeType: "WORKSPACE",
        updatedAt: now,
        messages: [
          {
            id: `msg_init_${vaultId}`,
            role: "assistant",
            content: `Olá! Estou pronto para ajudar você no cofre **${vaultName}**. Pode me perguntar qualquer coisa sobre suas anotações ou tirar dúvidas de como usar o SAM!`,
            groundedFound: true,
            createdAt: now,
          },
        ],
      },
    ],
  };
}

/**
 * Cofre inicial único criado para novos usuários, contendo apenas a nota de
 * boas-vindas com um resumo claro de cada função do SAM.
 */
function createWelcomeVaultSnapshot(): SamWorkspaceSnapshot {
  const vaultId = "vault_principal";
  const welcomePageId = "note_boas_vindas";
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
      aliases: ["Início", "Guia do SAM", "Boas-vindas"],
      tags: ["inicio"],
      teamspaceId: null,
      parentPageId: null,
      parentDatabaseId: null,
      parentItemPageId: null,
      ancestryPath: "/",
      sortOrder: ranks[0],
      title: "Bem-vindo ao SAM",
      visibility: "PRIVATE",
      iconType: "EMOJI",
      iconValue: "book",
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
    id: `blk_welcome_${idx}`,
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
      "Seja bem-vindo ao <strong>SAM</strong> — seu caderno inteligente de anotações, quadros visuais e assistente de IA, sincronizado entre computador e celular. Você pode editar ou apagar esta nota quando quiser.",
      "Seja bem-vindo ao SAM — seu caderno inteligente de anotações, quadros visuais e assistente de IA, sincronizado entre computador e celular. Você pode editar ou apagar esta nota quando quiser.",
      { iconType: "EMOJI", iconValue: "sparkles", accentColor: "teal" }
    ),
    makeBlock(1, "HEADING_2", "Como usar cada função do SAM", "Como usar cada função do SAM"),
    makeBlock(
      2,
      "BULLETED_LIST_ITEM",
      "<strong>Notas e Blocos:</strong> escreva livremente como em um caderno. Digite <code>/</code> para inserir títulos, listas, tarefas, caixas de destaque ou tabelas, e digite <code>[[</code> para conectar uma nota à outra.",
      "Notas e Blocos: escreva livremente como em um caderno. Digite / para inserir títulos, listas, tarefas, caixas de destaque ou tabelas, e digite [[ para conectar uma nota à outra."
    ),
    makeBlock(
      3,
      "BULLETED_LIST_ITEM",
      "<strong>Pastas e Cofres Isolados:</strong> na barra lateral esquerda, organize suas anotações em pastas (que podem ser renomeadas a qualquer momento) ou crie <strong>novos cofres</strong> para manter assuntos diferentes totalmente separados.",
      "Pastas e Cofres Isolados: na barra lateral esquerda, organize suas anotações em pastas (que podem ser renomeadas a qualquer momento) ou crie novos cofres para manter assuntos diferentes totalmente separados."
    ),
    makeBlock(
      4,
      "BULLETED_LIST_ITEM",
      "<strong>Quadros Brancos (Canvas):</strong> crie quadros infinitos para organizar ideias visualmente. Dê duplo clique em áreas vazias para criar caixas de texto, arraste as bolinhas nas bordas para ligá-las com setas, selecione várias notas arrastando com o botão esquerdo e dê zoom com <code>Ctrl + scroll</code> (ou movimento de pinça no celular).",
      "Quadros Brancos (Canvas): crie quadros infinitos para organizar ideias visualmente. Dê duplo clique em áreas vazias para criar caixas de texto, arraste as bolinhas nas bordas para ligá-las com setas, selecione várias notas arrastando com o botão esquerdo e dê zoom com Ctrl + scroll (ou movimento de pinça no celular)."
    ),
    makeBlock(
      5,
      "BULLETED_LIST_ITEM",
      "<strong>Mapa de Conexões (Grafo):</strong> clique em <strong>Grafo</strong> no topo para visualizar todas as ligações entre suas notas em um mapa interativo.",
      "Mapa de Conexões (Grafo): clique em Grafo no topo para visualizar todas as ligações entre suas notas em um mapa interativo."
    ),
    makeBlock(
      6,
      "BULLETED_LIST_ITEM",
      "<strong>Assistente de IA:</strong> abra o botão <strong>Assistente</strong> no canto superior direito para fazer perguntas sobre suas notas e quadros, gerar resumos, criar tarefas ou organizar o cofre. Em ⚙️ você pode usar a nuvem gratuita (modo Automático), conectar sua própria chave ou ativar a IA offline no aparelho.",
      "Assistente de IA: abra o botão Assistente no canto superior direito para fazer perguntas sobre suas notas e quadros, gerar resumos, criar tarefas ou organizar o cofre. Em configurações você pode usar a nuvem gratuita (modo Automático), conectar sua própria chave ou ativar a IA offline no aparelho."
    ),
    makeBlock(
      7,
      "BULLETED_LIST_ITEM",
      "<strong>Personalização e Atalhos:</strong> personalize cores, fontes, balões e layout no ícone de pincel no topo. Use <code>Ctrl + Z</code> e <code>Ctrl + Y</code> (ou os botões de desfazer/refazer no celular) para voltar atrás em qualquer alteração, e <code>Ctrl + K</code> para buscar rapidamente.",
      "Personalização e Atalhos: personalize cores, fontes, balões e layout no ícone de pincel no topo. Use Ctrl + Z e Ctrl + Y (ou os botões de desfazer/refazer no celular) para voltar atrás em qualquer alteração, e Ctrl + K para buscar rapidamente."
    ),
    makeBlock(
      8,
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
      name: "Meu Cofre",
      slug: "meu-cofre",
      iconValue: "book",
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
              title: "Bem-vindo ao SAM",
              icon: "book",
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
        id: "conv_welcome_1",
        title: "Conversa com o Assistente",
        scopeType: "WORKSPACE",
        updatedAt: now,
        messages: [
          {
            id: "msg_welcome_1",
            role: "assistant",
            content:
              "Olá! Sou o **SAM**, seu assistente pessoal de anotações.\n\nPode me fazer perguntas sobre o que você anotar aqui, pedir resumos, criar tarefas ou tirar dúvidas sobre qualquer função do aplicativo!",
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
