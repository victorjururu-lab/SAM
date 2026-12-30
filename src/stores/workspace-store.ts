"use client";

import { create } from "zustand";
import type {
  BlockType,
  CanvasAnchorSide,
  CanvasColorKey,
  CanvasNodeType,
  DatabaseViewType,
  PropertyType,
  SamAiChatMessage,
  SamAiConversationSession,
  SamAiToolProposal,
  SamBlock,
  SamBlockPropsBag,
  SamCanvasBoardData,
  SamCanvasEdge,
  SamCanvasNode,
  SamCellValue,
  SamCommentThread,
  SamDatabase,
  SamDatabaseProperty,
  SamDatabaseView,
  SamGlossaryData,
  SamGlossaryEntry,
  SamMultiVaultStorage,
  SamOpenTab,
  SamPage,
  SamPageVersion,
  SamSavedWindowLayout,
  SamVaultMeta,
  SamWorkspacePane,
  SamWorkspaceSnapshot,
  SplitDirection,
  StatusGroup,
  VaultItemKind,
} from "@/types/workspace";
import type { SamColorToken } from "@/types/blocks";
import {
  createBlankVaultSnapshot,
  createInitialMultiVaultStorage,
} from "@/lib/db/seed-snapshot";
import { generateId, simpleHash, stripHtmlToText } from "@/lib/utils/cn";
import { computeMergedBlocks } from "@/lib/editor/block-merge";
import { rankBetween, rankSequence, compareSortOrder } from "@/lib/utils/fractional";
import { createEmptyFilterGroup } from "@/lib/database-engine/filters/query-engine";
import { buildSemanticChunksForPage } from "@/lib/ai/rag/indexer";
import { samYjsCollab } from "@/lib/collab/yjs-sync";
import { buildWikiHyperlinkHtml } from "@/lib/utils/wiki-links";
import { samFetch } from "@/lib/firebase/client";
import {
  isGuestModeActive,
  loadGuestVaultStorage,
  saveGuestVaultStorage,
} from "@/lib/storage/guest-storage";
import {
  loadOfflineSyncCache,
  saveOfflineSyncCache,
} from "@/lib/storage/offline-sync-cache";
import { getFirebaseClientAuth } from "@/lib/firebase/client";
import {
  collectLocalMediaUrlsFromSnapshots,
  deleteLocalMediaUrls,
  syncLocalMediaUrlsToCloud,
} from "@/lib/upload/upload-media";
import { getValidGoogleDriveToken } from "@/lib/storage/google-drive-storage";

export interface WorkspaceUiState {
  hydrated: boolean;
  savingState: "idle" | "saving" | "saved" | "offline" | "conflict";
  isOffline: boolean;
  hasPendingOfflineChanges: boolean;
  serverRevision: number | null;
  syncConflict: {
    serverRevision: number;
    serverStorage: SamMultiVaultStorage;
  } | null;
  theme: "light" | "dark";

  // Cofres (Vaults) Isolados
  activeVaultId: string;
  vaultsMeta: SamVaultMeta[];
  vaultSnapshots: Record<string, SamWorkspaceSnapshot>;

  // Navegação por Abas, Painéis Divididos & Layouts
  splitDirection: SplitDirection;
  splitRatio: number;
  panes: SamWorkspacePane[];
  focusedPaneId: string;
  savedLayouts: SamSavedWindowLayout[];

  activePageId: string;
  activeTagFilter: string | null;
  isLocalGraphOpen: boolean;
  sidePeekPageId: string | null;
  highlightedBlockId: string | null;
  selectedBlockIds: string[];
  isSidebarOpen: boolean;
  isSearchOpen: boolean;
  isAiPanelOpen: boolean;
  isConnectionsPanelOpen: boolean;
  connectionsPanelTab: "CONNECTIONS" | "LOCAL_GRAPH";
  rightPanelTab: "AI" | "CONNECTIONS" | "LOCAL_GRAPH";
  isVaultSwitcherOpen: boolean;
  activeAiConversationId: string;
  isCommentsOpen: boolean;
  isVersionHistoryOpen: boolean;
  isTemplatesModalOpen: boolean;

  // Desfazer / Refazer Global (Ctrl+Z / Ctrl+Y) + Histórico de Navegação + Toast
  canUndo: boolean;
  canRedo: boolean;
  undoRevision: number;
  navigationHistory: Array<{ kind: "PAGE" | "GRAPH_GLOBAL"; pageId?: string }>;
  toastMessage: { id: number; text: string } | null;
}

export interface SamWorkspaceStore extends SamWorkspaceSnapshot, WorkspaceUiState {
  hydrateFromServer: () => Promise<void>;
  resetForAccountChange: () => void;
  persistToServer: (opts?: { force?: boolean }) => void;
  setOfflineStatus: (offline: boolean) => void;
  resolveSyncConflict: (
    strategy: "KEEP_LOCAL" | "USE_SERVER" | "MERGE"
  ) => Promise<void>;
  importGuestVaults: (
    guestStorage: SamMultiVaultStorage
  ) => Promise<{ importedVaults: number; importedNotes: number }>;
  replaceMediaUrlsInAllVaults: (urlMap: Record<string, string>) => number;

  // Cofres (Vaults) & Nota Diária
  switchVault: (vaultId: string) => void;
  createVault: (params: {
    name: string;
    icon?: string;
    description?: string;
  }) => string;
  openExternalDiskFolderAsVault: (params: {
    folderPath: string;
    vaultName?: string;
    icon?: string;
  }) => Promise<{ ok: boolean; error?: string; notesCount?: number }>;
  openTodayDailyNote: () => void;
  setRightPanelTab: (tab: "AI" | "CONNECTIONS" | "LOCAL_GRAPH") => void;
  setConnectionsPanelOpen: (open: boolean) => void;
  openConnectionsPanel: (tab?: "CONNECTIONS" | "LOCAL_GRAPH") => void;
  setVaultSwitcherOpen: (open: boolean) => void;
  deleteVault: (vaultId: string) => void;

  // Abas, Telas Divididas e Layouts Salvos
  openPageInTab: (
    pageId: string,
    opts?: {
      inNewTab?: boolean;
      paneId?: string;
      highlightBlockId?: string | null;
    }
  ) => void;
  openGlobalGraphInTab: (inNewTab?: boolean) => void;
  openTasksInboxInTab: (inNewTab?: boolean) => void;
  openHomeInTab: (inNewTab?: boolean) => void;
  setTemplatesModalOpen: (open: boolean) => void;
  activateTab: (paneId: string, tabId: string) => void;
  closeTab: (paneId: string, tabId: string) => void;
  togglePinTab: (paneId: string, tabId: string) => void;
  setFocusedPane: (paneId: string) => void;
  setSplitDirection: (dir: SplitDirection) => void;
  setSplitRatio: (ratio: number) => void;
  saveCurrentWindowLayout: (name: string) => void;
  loadSavedWindowLayout: (layoutId: string) => void;
  deleteSavedWindowLayout: (layoutId: string) => void;

  // UI Geral
  setTheme: (theme: "light" | "dark") => void;
  toggleTheme: () => void;
  navigateToPage: (
    pageId: string,
    highlightBlockId?: string | null,
    inNewTab?: boolean
  ) => void;
  setActiveTagFilter: (tag: string | null) => void;
  setLocalGraphOpen: (open: boolean) => void;
  setSidePeekPageId: (pageId: string | null) => void;
  setSelectedBlockIds: (ids: string[]) => void;
  toggleBlockSelection: (blockId: string) => void;
  setSidebarOpen: (open: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  setAiPanelOpen: (open: boolean) => void;
  setActiveAiConversationId: (id: string) => void;
  setCommentsOpen: (open: boolean) => void;
  setVersionHistoryOpen: (open: boolean) => void;

  // Desfazer / Refazer Global e Navegação Voltar (Mobile & Desktop)
  undo: () => boolean;
  redo: () => boolean;
  goBackInHistory: () => boolean;
  showToast: (text: string) => void;

  // Pastas, Notas, Apelidos (Aliases), Tags (#tag) e Menções Não Vinculadas
  createFolder: (title?: string, parentFolderId?: string | null) => SamPage;
  createCanvasPage: (title?: string, parentFolderId?: string | null) => SamPage;
  createGlossaryPage: (
    title?: string,
    parentFolderId?: string | null,
    description?: string,
    accentColor?: CanvasColorKey
  ) => SamPage;
  createPage: (opts?: {
    title?: string;
    kind?: VaultItemKind;
    parentPageId?: string | null;
    teamspaceId?: string | null;
    visibility?: SamPage["visibility"];
    parentDatabaseId?: string | null;
    parentItemPageId?: string | null;
    templatePageId?: string | null;
    initialCells?: Record<string, SamCellValue>;
    tags?: string[];
    aliases?: string[];
    navigate?: boolean;
  }) => SamPage;
  updatePage: (pageId: string, patch: Partial<SamPage>) => void;
  moveSidebarItem: (
    itemId: string,
    newParentPageId: string | null,
    beforeSiblingId?: string | null
  ) => boolean;
  addPageAlias: (pageId: string, alias: string) => void;
  removePageAlias: (pageId: string, alias: string) => void;
  addPageTag: (pageId: string, tag: string) => void;
  removePageTag: (pageId: string, tag: string) => void;
  linkUnlinkedMention: (
    sourceBlockId: string,
    targetPageId: string,
    matchedTerm: string
  ) => void;
  duplicatePage: (pageId: string) => SamPage | null;
  movePageToTrash: (pageId: string) => void;
  restorePageFromTrash: (pageId: string) => void;
  permanentlyDeletePage: (pageId: string) => void;
  emptyTrash: () => void;
  createPageVersion: (
    pageId: string,
    reason?: SamPageVersion["reason"]
  ) => void;
  restorePageVersion: (pageId: string, versionId: string) => void;
  importBlocksIntoNewPage: (
    title: string,
    blocks: SamBlock[],
    parentPageId?: string | null,
    opts?: { navigate?: boolean }
  ) => SamPage;
  importCsvAsDatabase: (params: {
    title: string;
    parentPageId?: string | null;
    columns: Array<{ name: string; type: PropertyType; options?: string[] }>;
    rows: Array<{ title: string; cells: Record<number, SamCellValue> }>;
  }) => SamPage;
  restoreVaultFromBackup: (params: {
    snapshot: SamWorkspaceSnapshot;
    vaultName?: string;
    mode: "NEW_VAULT" | "REPLACE_ACTIVE" | "MERGE_ACTIVE";
  }) => void;
  replacePageBlocksWithParsed: (pageId: string, newBlocks: SamBlock[]) => void;

  // Canvas (Quadro Branco Infinito)
  addCanvasNode: (
    canvasPageId: string,
    partial: {
      type: CanvasNodeType;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      title?: string;
      hasHeader?: boolean;
      fontSize?: number;
      zIndex?: number;
      text?: string;
      linkedPageId?: string | null;
      url?: string;
      color?: CanvasColorKey;
    }
  ) => SamCanvasNode;
  updateCanvasNode: (
    canvasPageId: string,
    nodeId: string,
    patch: Partial<SamCanvasNode>
  ) => void;
  updateCanvasNodesBatch: (
    canvasPageId: string,
    updates: Array<{ id: string; patch: Partial<SamCanvasNode> }>
  ) => void;
  deleteCanvasNode: (canvasPageId: string, nodeId: string) => void;
  deleteCanvasNodes: (canvasPageId: string, nodeIds: string[]) => void;
  addCanvasEdge: (
    canvasPageId: string,
    fromNodeId: string,
    toNodeId: string,
    color?: CanvasColorKey,
    label?: string,
    fromSide?: CanvasAnchorSide,
    toSide?: CanvasAnchorSide
  ) => void;
  updateCanvasEdge: (
    canvasPageId: string,
    edgeId: string,
    patch: Partial<SamCanvasEdge>
  ) => void;
  deleteCanvasEdge: (canvasPageId: string, edgeId: string) => void;
  setCanvasViewport: (
    canvasPageId: string,
    viewport: { x: number; y: number; zoom: number }
  ) => void;

  // Glossários personalizados (termos e definições com tooltip em notas e Canvas)
  updateGlossaryMeta: (
    glossaryPageId: string,
    patch: Partial<Pick<SamGlossaryData, "description" | "accentColor">>
  ) => void;
  addGlossaryEntry: (
    glossaryPageId: string,
    entry: Omit<SamGlossaryEntry, "id" | "createdAt" | "updatedAt">
  ) => SamGlossaryEntry | null;
  updateGlossaryEntry: (
    glossaryPageId: string,
    entryId: string,
    patch: Partial<Omit<SamGlossaryEntry, "id" | "createdAt">>
  ) => void;
  deleteGlossaryEntry: (glossaryPageId: string, entryId: string) => void;
  importGlossaryEntries: (
    glossaryPageId: string,
    entries: Array<Omit<SamGlossaryEntry, "id" | "createdAt" | "updatedAt">>
  ) => number;

  // Blocos & Formatação
  addBlock: (
    pageId: string,
    afterBlockId: string | null,
    type?: BlockType,
    initialProps?: SamBlockPropsBag,
    parentBlockId?: string | null,
    initialHtml?: string
  ) => SamBlock;
  updateBlock: (
    blockId: string,
    patch: Partial<Pick<SamBlock, "html" | "plainText" | "type" | "props">>
  ) => void;
  applyRemoteYjsBlocks: (pageId: string, remoteBlocks: SamBlock[]) => void;
  deleteBlocks: (blockIds: string[]) => void;
  mergeBlocks: (blockIds: string[], orderedIds?: string[]) => SamBlock | null;
  duplicateBlock: (blockId: string) => void;
  moveOrColumnizeBlock: (
    draggedId: string,
    targetId: string,
    zone: "before" | "after" | "left" | "right"
  ) => void;
  resizeAdjacentColumns: (
    leftColumnId: string,
    rightColumnId: string,
    leftRatio: number,
    rightRatio: number
  ) => void;
  convertToSyncedBlock: (blockId: string) => string | null;
  insertSyncedBlockReference: (
    pageId: string,
    containerId: string,
    afterBlockId?: string | null
  ) => void;
  updateSyncedContainerItem: (
    containerId: string,
    itemId: string,
    html: string
  ) => void;
  addSyncedContainerItem: (containerId: string) => void;
  runAutomationButton: (blockId: string) => void;

  // Comentários & Lembretes
  addCommentThread: (params: {
    pageId: string;
    blockId?: string | null;
    quotedText?: string | null;
    inlineAnchorId?: string | null;
    text: string;
  }) => string;
  replyToCommentThread: (threadId: string, text: string) => void;
  toggleResolveCommentThread: (threadId: string) => void;
  toggleCommentReaction: (
    threadId: string,
    messageId: string,
    emoji: string
  ) => void;
  addReminder: (params: {
    pageId: string;
    blockId?: string | null;
    remindAt: string;
    label: string;
  }) => void;
  toggleReminderTriggered: (reminderId: string) => void;
  deleteReminder: (reminderId: string) => void;

  // Coleções & Visualizações (Tabela, Kanban, Calendário, Timeline, Lista, Galeria e Gráficos)
  createDatabase: (params: {
    hostPageId?: string;
    displayMode: "INLINE" | "FULL_PAGE";
    name?: string;
    afterBlockId?: string | null;
  }) => SamDatabase;
  createLinkedDatabaseBlock: (params: {
    hostPageId: string;
    sourceDatabaseId: string;
    viewType?: DatabaseViewType;
    afterBlockId?: string | null;
  }) => void;
  addDatabaseProperty: (params: {
    databaseId: string;
    name: string;
    type: PropertyType;
    relationTargetDatabaseId?: string | null;
    bidirectional?: boolean;
  }) => SamDatabaseProperty;
  updateDatabaseProperty: (
    propertyId: string,
    patch: Partial<SamDatabaseProperty>
  ) => void;
  deleteDatabaseProperty: (propertyId: string) => void;
  reorderDatabaseProperty: (
    databaseId: string,
    propertyId: string,
    direction: "LEFT" | "RIGHT"
  ) => void;
  addPropertyOption: (
    propertyId: string,
    name: string,
    color?: SamColorToken,
    statusGroup?: StatusGroup
  ) => string;
  updateCellValue: (
    pageId: string,
    propertyId: string,
    patch: Partial<SamCellValue>
  ) => void;
  addDatabaseView: (
    databaseId: string,
    type: DatabaseViewType,
    name?: string
  ) => SamDatabaseView;
  updateDatabaseView: (
    viewId: string,
    patch: Partial<SamDatabaseView>
  ) => void;
  deleteDatabaseView: (viewId: string) => void;
  runAiAutofillProperty: (
    databaseId: string,
    propertyId: string,
    onlyPageId?: string
  ) => Promise<void>;

  // Assistente de IA
  reindexPageForRag: (pageId: string) => void;
  createAiConversation: (
    scopeType?: SamAiConversationSession["scopeType"],
    scopePageId?: string | null,
    scopeDatabaseId?: string | null
  ) => string;
  updateAiConversationScope: (
    conversationId: string,
    scopeType: SamAiConversationSession["scopeType"],
    scopePageId?: string | null,
    scopeDatabaseId?: string | null
  ) => void;
  appendAiChatMessage: (
    conversationId: string,
    message: SamAiChatMessage,
    targetVaultId?: string
  ) => void;
  updateAiChatMessage: (
    conversationId: string,
    messageId: string,
    patch: Partial<SamAiChatMessage>,
    persist?: boolean,
    targetVaultId?: string
  ) => void;
  confirmAiToolProposal: (
    conversationId: string,
    messageId: string,
    proposalId: string
  ) => void;
  undoAiToolProposal: (
    conversationId: string,
    messageId: string,
    proposalId: string
  ) => void;
  rejectAiToolProposal: (
    conversationId: string,
    messageId: string,
    proposalId: string
  ) => void;
  setAiMessageFeedback: (
    conversationId: string,
    messageId: string,
    feedback: "UP" | "DOWN" | null
  ) => void;
  deleteAiConversation: (conversationId: string) => void;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistInFlight = false;
let persistDirty = false;
let persistDirtyForce = false;
let lockRetryTimer: ReturnType<typeof setTimeout> | null = null;
let lockRetryCount = 0;
let sameDeviceRebaseCount = 0;
let fallbackDeviceId: string | null = null;
let accountEpoch = 0;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
const ragReindexTimers = new Map<string, ReturnType<typeof setTimeout>>();
const yjsSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();

function getOrCreateDeviceId(): string {
  const KEY = "sam_device_id_v1";
  if (typeof window !== "undefined") {
    try {
      const existing = window.localStorage.getItem(KEY);
      if (existing && /^[a-zA-Z0-9_-]{4,64}$/.test(existing)) return existing;
      const created = generateId("dev");
      window.localStorage.setItem(KEY, created);
      return created;
    } catch {
      /* modo privado ou storage bloqueado */
    }
  }
  if (!fallbackDeviceId) fallbackDeviceId = generateId("dev");
  return fallbackDeviceId;
}

/** Serialização determinística (chaves ordenadas recursivamente) para evitar falsos conflitos após round-trip no Firestore */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

function sortById<T extends { id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Assinatura leve do conteúdo real dos cofres (ignora revisão, timestamps de sync, vetores locais e ordem de chaves) */
function canonicalContentSignature(storage: SamMultiVaultStorage): string {
  const vaultIds = Object.keys(storage.vaultSnapshots ?? {}).sort();
  const payload = {
    activeVaultId: storage.activeVaultId,
    vaultsMeta: sortById(storage.vaultsMeta ?? []).map((m) => ({
      id: m.id,
      name: m.name,
      icon: m.icon,
    })),
    vaults: vaultIds.map((vid) => {
      const s = storage.vaultSnapshots[vid];
      return {
        id: vid,
        pages: sortById(s?.pages ?? []).map((p) => [
          p.id,
          p.title,
          p.parentPageId ?? null,
          p.sortOrder,
          Boolean(p.isInTrash),
          p.coverValue ?? null,
          p.coverPositionY ?? 50,
          p.coverSizeMode ?? "COVER",
          p.iconValue ?? "",
          Boolean(p.isFavorite),
          p.showBacklinks !== false,
          p.fontFamily ?? "DEFAULT",
          Boolean(p.smallText),
          Boolean(p.fullWidth),
          Boolean(p.isLocked),
          Boolean(p.showTableOfContents),
          Boolean(p.isTemplate),
          p.tags ?? [],
          p.aliases ?? [],
        ]),
        blocks: sortById(s?.blocks ?? []).map((b) => [
          b.id,
          b.pageId,
          b.parentBlockId ?? null,
          b.sortOrder,
          b.type,
          b.html,
          b.props ?? {},
        ]),
        syncedContainers: sortById(s?.syncedContainers ?? []),
        canvases: Object.entries(s?.canvases ?? {})
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([cid, c]) => [
            cid,
            c.nodes?.length ?? 0,
            c.edges?.length ?? 0,
            sortById(c.nodes ?? []),
            sortById(c.edges ?? []),
          ]),
        glossaries: Object.entries(s?.glossaries ?? {})
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([gid, g]) => [
            gid,
            g.description ?? "",
            g.accentColor ?? "violet",
            sortById(g.entries ?? []),
          ]),
        databases: sortById(s?.databases ?? []).map((d) => [
          d.id,
          d.name,
          d.description ?? "",
          d.hostPageId,
        ]),
        properties: sortById(s?.properties ?? []).map((p) => [
          p.id,
          p.databaseId,
          p.name,
          p.type,
        ]),
        views: sortById(s?.views ?? []).map((v) => [
          v.id,
          v.databaseId,
          v.name,
          v.type,
          v.filterTree ?? null,
          v.sorts ?? [],
          v.layoutOptions ?? {},
        ]),
        cellValues: s?.cellValues ?? {},
        comments: sortById(s?.comments ?? []).map((c) => [
          c.id,
          Boolean(c.isResolved),
          c.messages?.length ?? 0,
        ]),
        reminders: sortById(s?.reminders ?? []).map((r) => [
          r.id,
          r.label,
          r.remindAt,
          Boolean(r.triggered),
        ]),
      };
    }),
  };
  return simpleHash(stableStringify(payload));
}
const initialMulti = createInitialMultiVaultStorage();
const initialSnap =
  initialMulti.vaultSnapshots[initialMulti.activeVaultId] ??
  Object.values(initialMulti.vaultSnapshots)[0];

interface UndoSnapshot {
  pages: SamPage[];
  blocks: SamBlock[];
  syncedContainers: SamWorkspaceSnapshot["syncedContainers"];
  canvases: Record<string, SamCanvasBoardData>;
  glossaries: Record<string, SamGlossaryData>;
  databases: SamDatabase[];
  properties: SamDatabaseProperty[];
  views: SamDatabaseView[];
  cellValues: Record<string, Record<string, SamCellValue>>;
  comments: SamCommentThread[];
  reminders: SamWorkspaceSnapshot["reminders"];
  panes: SamWorkspacePane[];
  focusedPaneId: string;
  activePageId: string;
}

interface VaultUndoHistory {
  past: UndoSnapshot[];
  future: UndoSnapshot[];
  lastCoalesceKey: string | null;
  lastCoalesceAt: number;
}

const MAX_UNDO_STEPS = 60;
const COALESCE_WINDOW_MS = 700;
const vaultUndoHistories: Record<string, VaultUndoHistory> = {};
let historyPauseDepth = 0;

function getVaultHistory(vaultId: string): VaultUndoHistory {
  if (!vaultUndoHistories[vaultId]) {
    vaultUndoHistories[vaultId] = {
      past: [],
      future: [],
      lastCoalesceKey: null,
      lastCoalesceAt: 0,
    };
  }
  return vaultUndoHistories[vaultId];
}

function captureUndoSnapshot(state: SamWorkspaceStore): UndoSnapshot {
  // Cópia rasa estrutural (os arrays/objetos do store são tratados como imutáveis):
  // evita `structuredClone` do cofre inteiro a cada tecla digitada.
  return {
    pages: [...state.pages],
    blocks: [...state.blocks],
    syncedContainers: [...state.syncedContainers],
    canvases: { ...(state.canvases ?? {}) },
    glossaries: { ...(state.glossaries ?? {}) },
    databases: [...state.databases],
    properties: [...state.properties],
    views: [...state.views],
    cellValues: { ...state.cellValues },
    comments: [...state.comments],
    reminders: [...state.reminders],
    panes: [...state.panes],
    focusedPaneId: state.focusedPaneId,
    activePageId: state.activePageId,
  };
}

function countCanvasItems(canvases: Record<string, SamCanvasBoardData>): {
  nodes: number;
  edges: number;
} {
  let nodes = 0;
  let edges = 0;
  for (const board of Object.values(canvases ?? {})) {
    nodes += board?.nodes?.length ?? 0;
    edges += board?.edges?.length ?? 0;
  }
  return { nodes, edges };
}

/**
 * Determina se uma edição contínua (como digitar texto ou arrastar um card no Canvas)
 * deve ser agrupada no mesmo passo de Ctrl+Z. Alterações estruturais (criar, apagar,
 * mover pastas, enviar para lixeira, criar/apagar cards ou setas) NUNCA são agrupadas.
 */
function getEditCoalesceKey(
  prev: SamWorkspaceStore,
  patch: Partial<SamWorkspaceStore>
): string | null {
  const changedContentKeys: string[] = [];
  if (patch.pages !== undefined && patch.pages !== prev.pages) changedContentKeys.push("pages");
  if (patch.blocks !== undefined && patch.blocks !== prev.blocks) changedContentKeys.push("blocks");
  if (patch.syncedContainers !== undefined && patch.syncedContainers !== prev.syncedContainers)
    changedContentKeys.push("syncedContainers");
  if (patch.canvases !== undefined && patch.canvases !== prev.canvases)
    changedContentKeys.push("canvases");
  if (patch.glossaries !== undefined && patch.glossaries !== prev.glossaries)
    changedContentKeys.push("glossaries");
  if (patch.databases !== undefined && patch.databases !== prev.databases)
    changedContentKeys.push("databases");
  if (patch.properties !== undefined && patch.properties !== prev.properties)
    changedContentKeys.push("properties");
  if (patch.views !== undefined && patch.views !== prev.views) changedContentKeys.push("views");
  if (patch.cellValues !== undefined && patch.cellValues !== prev.cellValues)
    changedContentKeys.push("cellValues");
  if (patch.comments !== undefined && patch.comments !== prev.comments)
    changedContentKeys.push("comments");
  if (patch.reminders !== undefined && patch.reminders !== prev.reminders)
    changedContentKeys.push("reminders");

  if (changedContentKeys.length === 0) return "__NO_CONTENT_CHANGE__";

  // Edição de texto dentro de um mesmo bloco (sem criar/apagar blocos).
  // Aceita também alteração conjunta em `pages` quando apenas `updatedAt` da página do bloco foi atualizado.
  const isBlockOnly =
    changedContentKeys.length === 1 && changedContentKeys[0] === "blocks";
  const isBlockPlusPageTimestamp =
    changedContentKeys.length === 2 &&
    changedContentKeys.includes("blocks") &&
    changedContentKeys.includes("pages");

  if ((isBlockOnly || isBlockPlusPageTimestamp) && patch.blocks) {
    if (patch.blocks.length === prev.blocks.length) {
      let diffBlockId: string | null = null;
      let diffBlockPageId: string | null = null;
      let diffCount = 0;
      for (let i = 0; i < patch.blocks.length; i++) {
        if (patch.blocks[i] !== prev.blocks[i]) {
          diffCount++;
          diffBlockId = patch.blocks[i].id;
          diffBlockPageId = patch.blocks[i].pageId;
          if (
            patch.blocks[i].type !== prev.blocks[i].type ||
            patch.blocks[i].parentBlockId !== prev.blocks[i].parentBlockId ||
            patch.blocks[i].sortOrder !== prev.blocks[i].sortOrder
          ) {
            return null;
          }
        }
      }
      if (diffCount !== 1 || !diffBlockId) return null;

      if (isBlockPlusPageTimestamp) {
        if (!patch.pages || patch.pages.length !== prev.pages.length) return null;
        for (let i = 0; i < patch.pages.length; i++) {
          const a = prev.pages[i];
          const b = patch.pages[i];
          if (a !== b) {
            if (
              b.id !== diffBlockPageId ||
              a.title !== b.title ||
              a.isInTrash !== b.isInTrash ||
              a.parentPageId !== b.parentPageId ||
              a.isFavorite !== b.isFavorite ||
              a.sortOrder !== b.sortOrder ||
              a.tags !== b.tags ||
              a.aliases !== b.aliases
            ) {
              return null;
            }
          }
        }
      }
      return `block-text:${diffBlockId}`;
    }
    return null;
  }

  // Arraste/redimensionamento/digitação contínua no Canvas (sem criar/apagar nós ou setas)
  if (changedContentKeys.length === 1 && changedContentKeys[0] === "canvases" && patch.canvases) {
    const prevCounts = countCanvasItems(prev.canvases ?? {});
    const nextCounts = countCanvasItems(patch.canvases);
    if (prevCounts.nodes === nextCounts.nodes && prevCounts.edges === nextCounts.edges) {
      let diffBoardId: string | null = null;
      let diffNodeKey: string | null = null;
      let changedNodes = 0;
      for (const [bid, nextBoard] of Object.entries(patch.canvases)) {
        const prevBoard = prev.canvases?.[bid];
        if (!prevBoard || prevBoard === nextBoard) continue;
        diffBoardId = bid;
        for (let i = 0; i < nextBoard.nodes.length; i++) {
          const a = prevBoard.nodes[i];
          const b = nextBoard.nodes[i];
          if (a && b && a !== b) {
            if (a.color !== b.color || a.fontSize !== b.fontSize) {
              return null;
            }
            changedNodes++;
            if (changedNodes === 1) {
              const kind =
                a.text !== b.text || a.title !== b.title
                  ? "text"
                  : a.width !== b.width || a.height !== b.height
                    ? "resize"
                    : "move";
              diffNodeKey = `${b.id}:${kind}`;
            } else {
              return null;
            }
          }
        }
      }
      if (diffBoardId && diffNodeKey) {
        return `canvas:${diffBoardId}:${diffNodeKey}`;
      }
      return null;
    }
    return null;
  }

  // Digitação contínua no título da mesma nota (sem criar/apagar/mover/lixeira/favoritar)
  if (changedContentKeys.length === 1 && changedContentKeys[0] === "pages" && patch.pages) {
    if (patch.pages.length === prev.pages.length) {
      let diffPageId: string | null = null;
      let diffCount = 0;
      for (let i = 0; i < patch.pages.length; i++) {
        const a = prev.pages[i];
        const b = patch.pages[i];
        if (a !== b) {
          diffCount++;
          diffPageId = b.id;
          if (
            a.isInTrash !== b.isInTrash ||
            a.parentPageId !== b.parentPageId ||
            a.isFavorite !== b.isFavorite ||
            a.sortOrder !== b.sortOrder
          ) {
            return null;
          }
        }
      }
      if (diffCount === 1 && diffPageId) return `page-edit:${diffPageId}`;
    }
    return null;
  }

  // Edição contínua em célula de banco de dados
  if (changedContentKeys.length === 1 && changedContentKeys[0] === "cellValues") {
    return "cell-edit";
  }

  return null;
}

function withHistoryPaused<T>(fn: () => T): T {
  historyPauseDepth++;
  try {
    return fn();
  } finally {
    historyPauseDepth--;
  }
}

function extractSnapshotFromStore(state: SamWorkspaceStore): SamWorkspaceSnapshot {
  return {
    schemaVersion: 2,
    workspace: state.workspace,
    currentUserId: state.currentUserId,
    users: state.users,
    teamspaces: state.teamspaces,
    pages: state.pages,
    blocks: state.blocks,
    syncedContainers: state.syncedContainers,
    databases: state.databases,
    properties: state.properties,
    cellValues: state.cellValues,
    views: state.views,
    canvases: state.canvases ?? {},
    glossaries: state.glossaries ?? {},
    windowState: {
      splitDirection: state.splitDirection,
      splitRatio: state.splitRatio,
      panes: state.panes,
      focusedPaneId: state.focusedPaneId,
      savedLayouts: state.savedLayouts,
    },
    comments: state.comments,
    versions: state.versions,
    reminders: state.reminders,
    ragChunks: state.ragChunks,
    aiConversations: state.aiConversations,
  };
}

function deriveActivePageFromPanes(
  panes: SamWorkspacePane[],
  focusedPaneId: string,
  pages: SamPage[]
): string {
  const focused = panes.find((p) => p.id === focusedPaneId) ?? panes[0];
  if (focused && focused.tabs.length === 0) {
    return "";
  }
  const activeTab = focused?.tabs.find((t) => t.id === focused.activeTabId);
  if (activeTab?.kind === "PAGE" && activeTab.pageId) {
    return activeTab.pageId;
  }
  if (activeTab && activeTab.kind !== "PAGE") {
    return "";
  }
  return (
    pages.find((p) => !p.isInTrash && p.kind !== "FOLDER" && !p.parentDatabaseId)
      ?.id ??
    pages[0]?.id ??
    ""
  );
}

function hydrateVaultFields(snap: SamWorkspaceSnapshot) {
  const defaultPage =
    snap.pages.find(
      (p) => !p.isInTrash && p.kind !== "FOLDER" && !p.parentDatabaseId
    ) ?? snap.pages[0];

  const defaultPanes: SamWorkspacePane[] =
    snap.windowState?.panes && snap.windowState.panes.length > 0
      ? snap.windowState.panes
      : [
          {
            id: "pane_primary",
            activeTabId: `tab_${defaultPage?.id ?? "init"}`,
            tabs: defaultPage
              ? [
                  {
                    id: `tab_${defaultPage.id}`,
                    kind: "PAGE",
                    pageId: defaultPage.id,
                    title: defaultPage.title,
                    icon: defaultPage.iconValue ?? "📝",
                    pinned: true,
                  },
                ]
              : [],
          },
        ];

  const focusedPaneId =
    snap.windowState?.focusedPaneId ?? defaultPanes[0]?.id ?? "pane_primary";

  const hydratedConversations: SamAiConversationSession[] =
    Array.isArray(snap.aiConversations) && snap.aiConversations.length > 0
      ? snap.aiConversations
      : [
          {
            id: "conv_default",
            title: "Conversa com o Assistente",
            scopeType: "WORKSPACE",
            scopePageId: null,
            scopeDatabaseId: null,
            updatedAt: new Date().toISOString(),
            messages: [
              {
                id: "msg_init_default",
                role: "assistant",
                content:
                  "Oi! Pode perguntar qualquer coisa sobre suas notas deste cofre ou tirar dúvidas sobre como usar o SAM.",
                groundedFound: true,
                createdAt: new Date().toISOString(),
              },
            ],
          },
        ];

  return {
    ...snap,
    aiConversations: hydratedConversations,
    canvases: snap.canvases ?? {},
    glossaries: snap.glossaries ?? {},
    splitDirection: snap.windowState?.splitDirection ?? ("NONE" as SplitDirection),
    splitRatio: snap.windowState?.splitRatio ?? 0.5,
    panes: defaultPanes,
    focusedPaneId,
    savedLayouts: snap.windowState?.savedLayouts ?? [],
    activePageId: deriveActivePageFromPanes(
      defaultPanes,
      focusedPaneId,
      snap.pages
    ),
    activeTagFilter: null,
    selectedBlockIds: [],
    sidePeekPageId: null,
    activeAiConversationId: hydratedConversations[0].id,
  };
}

export const useWorkspaceStore = create<SamWorkspaceStore>((rawSet, get) => {
  // Interceptador universal de estado: registra automaticamente qualquer edição,
  // exclusão, movimentação ou alteração de Canvas na pilha de Desfazer (Ctrl+Z).
  const set: typeof rawSet = (partial, replace) => {
    if (historyPauseDepth > 0 || replace) {
      return rawSet(partial as never, replace as never);
    }

    const prev = get();
    const resolvedPatch =
      typeof partial === "function" ? partial(prev) : partial;

    if (!resolvedPatch || typeof resolvedPatch !== "object") {
      return rawSet(partial as never, replace as never);
    }

    // Não grava no histórico mudanças em lote de troca de cofre/hidratação
    if ("vaultSnapshots" in resolvedPatch || "hydrated" in resolvedPatch) {
      return rawSet(resolvedPatch);
    }

    const coalesceKey = getEditCoalesceKey(prev, resolvedPatch);
    if (coalesceKey === "__NO_CONTENT_CHANGE__") {
      return rawSet(resolvedPatch);
    }

    const hist = getVaultHistory(prev.activeVaultId);
    const now = Date.now();
    const shouldCoalesce =
      coalesceKey !== null &&
      coalesceKey === hist.lastCoalesceKey &&
      now - hist.lastCoalesceAt < COALESCE_WINDOW_MS &&
      hist.past.length > 0;

    if (!shouldCoalesce) {
      hist.past.push(captureUndoSnapshot(prev));
      if (hist.past.length > MAX_UNDO_STEPS) {
        hist.past.shift();
      }
    }
    hist.future = [];
    hist.lastCoalesceKey = coalesceKey;
    hist.lastCoalesceAt = now;

    return rawSet({
      ...resolvedPatch,
      canUndo: hist.past.length > 0,
      canRedo: false,
    });
  };

  return {
  ...hydrateVaultFields(initialSnap),
  hydrated: false,
  savingState: "idle",
  isOffline: typeof navigator !== "undefined" ? !navigator.onLine : false,
  hasPendingOfflineChanges: false,
  serverRevision: null,
  syncConflict: null,
  theme: "light",
  activeVaultId: initialMulti.activeVaultId,
  vaultsMeta: initialMulti.vaultsMeta,
  vaultSnapshots: initialMulti.vaultSnapshots,
  isLocalGraphOpen: false,
  highlightedBlockId: null,
  isSidebarOpen: true,
  isSearchOpen: false,
  isAiPanelOpen: false,
  isConnectionsPanelOpen: false,
  connectionsPanelTab: "CONNECTIONS",
  rightPanelTab: "AI",
  isVaultSwitcherOpen: false,
  isCommentsOpen: false,
  isVersionHistoryOpen: false,
  isTemplatesModalOpen: false,
  canUndo: false,
  canRedo: false,
  undoRevision: 0,
  navigationHistory: [],
  toastMessage: null,

  showToast: (text) => {
    const id = Date.now();
    rawSet({ toastMessage: { id, text } });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (get().toastMessage?.id === id) {
        rawSet({ toastMessage: null });
      }
    }, 2200);
  },

  undo: () => {
    const state = get();
    const hist = getVaultHistory(state.activeVaultId);
    if (hist.past.length === 0) return false;

    const previous = hist.past.pop()!;
    hist.future.push(captureUndoSnapshot(state));
    if (hist.future.length > MAX_UNDO_STEPS) {
      hist.future.shift();
    }
    hist.lastCoalesceKey = null;
    hist.lastCoalesceAt = 0;

    withHistoryPaused(() => {
      rawSet({
        pages: previous.pages,
        blocks: previous.blocks,
        syncedContainers: previous.syncedContainers,
        canvases: previous.canvases,
        glossaries: previous.glossaries,
        databases: previous.databases,
        properties: previous.properties,
        views: previous.views,
        cellValues: previous.cellValues,
        comments: previous.comments,
        reminders: previous.reminders,
        panes: previous.panes,
        focusedPaneId: previous.focusedPaneId,
        activePageId: previous.activePageId,
        selectedBlockIds: [],
        canUndo: hist.past.length > 0,
        canRedo: hist.future.length > 0,
        undoRevision: state.undoRevision + 1,
      });
    });

    get().showToast("Alteração desfeita");
    get().persistToServer();
    return true;
  },

  redo: () => {
    const state = get();
    const hist = getVaultHistory(state.activeVaultId);
    if (hist.future.length === 0) return false;

    const next = hist.future.pop()!;
    hist.past.push(captureUndoSnapshot(state));
    if (hist.past.length > MAX_UNDO_STEPS) {
      hist.past.shift();
    }
    hist.lastCoalesceKey = null;
    hist.lastCoalesceAt = 0;

    withHistoryPaused(() => {
      rawSet({
        pages: next.pages,
        blocks: next.blocks,
        syncedContainers: next.syncedContainers,
        canvases: next.canvases,
        glossaries: next.glossaries,
        databases: next.databases,
        properties: next.properties,
        views: next.views,
        cellValues: next.cellValues,
        comments: next.comments,
        reminders: next.reminders,
        panes: next.panes,
        focusedPaneId: next.focusedPaneId,
        activePageId: next.activePageId,
        selectedBlockIds: [],
        canUndo: hist.past.length > 0,
        canRedo: hist.future.length > 0,
        undoRevision: state.undoRevision + 1,
      });
    });

    get().showToast("Alteração refeita");
    get().persistToServer();
    return true;
  },

  goBackInHistory: () => {
    const state = get();
    const stack = [...state.navigationHistory];

    while (stack.length > 0) {
      const entry = stack.pop()!;
      if (entry.kind === "GRAPH_GLOBAL") {
        rawSet({ navigationHistory: stack });
        const pane =
          state.panes.find((p) => p.id === state.focusedPaneId) ??
          state.panes[0];
        if (!pane) return false;
        const existing = pane.tabs.find((t) => t.kind === "GRAPH_GLOBAL");
        if (existing) {
          rawSet({
            panes: state.panes.map((p) =>
              p.id === pane.id ? { ...p, activeTabId: existing.id } : p
            ),
          });
          return true;
        }
        const newTab: SamOpenTab = {
          id: generateId("tab"),
          kind: "GRAPH_GLOBAL",
          title: "Mapa de Conexões (Grafo)",
          icon: "network",
          pinned: false,
        };
        rawSet({
          panes: state.panes.map((p) =>
            p.id === pane.id
              ? { ...p, tabs: [...p.tabs, newTab], activeTabId: newTab.id }
              : p
          ),
          activePageId: "",
          highlightedBlockId: null,
          selectedBlockIds: [],
          sidePeekPageId: null,
        });
        return true;
      }

      if (entry.pageId) {
        const targetPage = state.pages.find(
          (p) => p.id === entry.pageId && !p.isInTrash && p.kind !== "FOLDER"
        );
        if (targetPage && targetPage.id !== state.activePageId) {
          rawSet({ navigationHistory: stack });
          const pane =
            state.panes.find((p) => p.id === state.focusedPaneId) ??
            state.panes[0];
          if (!pane) return false;
          const existingTab = pane.tabs.find(
            (t) => t.kind === "PAGE" && t.pageId === targetPage.id
          );
          let nextTabs = [...pane.tabs];
          let nextActiveTabId = pane.activeTabId;
          if (existingTab) {
            nextActiveTabId = existingTab.id;
          } else {
            const newTab: SamOpenTab = {
              id: generateId("tab"),
              kind: "PAGE",
              pageId: targetPage.id,
              title: targetPage.title || "Sem título",
              icon: targetPage.iconValue ?? "file",
              pinned: false,
            };
            nextTabs = [...nextTabs, newTab];
            nextActiveTabId = newTab.id;
          }
          rawSet({
            panes: state.panes.map((p) =>
              p.id === pane.id
                ? { ...p, tabs: nextTabs, activeTabId: nextActiveTabId }
                : p
            ),
            activePageId: targetPage.id,
            highlightedBlockId: null,
            selectedBlockIds: [],
            sidePeekPageId: null,
          });
          return true;
        }
      }
    }

    rawSet({ navigationHistory: [] });
    return false;
  },

  setOfflineStatus: (offline) => {
    rawSet({
      isOffline: offline,
      savingState: offline ? "offline" : get().hasPendingOfflineChanges ? "saving" : "saved",
    });
    if (!offline && get().hasPendingOfflineChanges && !isGuestModeActive()) {
      get().showToast("Conexão restabelecida — sincronizando alterações...");
      get().persistToServer();
    }
  },

  resolveSyncConflict: async (strategy) => {
    const state = get();
    const conflict = state.syncConflict;
    if (!conflict) return;

    const server = conflict.serverStorage;
    if (strategy === "USE_SERVER") {
      const activeSnap =
        server.vaultSnapshots[server.activeVaultId] ??
        Object.values(server.vaultSnapshots)[0];
      if (activeSnap) {
        withHistoryPaused(() => {
          rawSet({
            ...hydrateVaultFields(activeSnap),
            activeVaultId: activeSnap.workspace.id,
            vaultsMeta: server.vaultsMeta,
            vaultSnapshots: server.vaultSnapshots,
            serverRevision: conflict.serverRevision,
            syncConflict: null,
            hasPendingOfflineChanges: false,
            savingState: "saved",
          });
        });
        const currentUid = getFirebaseClientAuth()?.currentUser?.uid ?? "local_user";
        void saveOfflineSyncCache({
          uid: currentUid,
          storage: { ...server, revision: conflict.serverRevision },
          pendingDirty: false,
          baseRevision: conflict.serverRevision,
          cachedAt: new Date().toISOString(),
        });
      } else {
        rawSet({ syncConflict: null, serverRevision: conflict.serverRevision });
      }
      sameDeviceRebaseCount = 0;
      lockRetryCount = 0;
      get().showToast("Versão da nuvem carregada.");
      return;
    }

    if (strategy === "MERGE") {
      const localSnap = extractSnapshotFromStore(state);
      const localSnapshots: Record<string, SamWorkspaceSnapshot> = {
        ...state.vaultSnapshots,
        [state.activeVaultId]: localSnap,
      };
      const mergedSnapshots: Record<string, SamWorkspaceSnapshot> = {
        ...server.vaultSnapshots,
      };
      const mergedMetaMap = new Map(server.vaultsMeta.map((m) => [m.id, m]));
      for (const lm of state.vaultsMeta) {
        if (!mergedMetaMap.has(lm.id)) mergedMetaMap.set(lm.id, lm);
      }

      for (const [vid, lSnap] of Object.entries(localSnapshots)) {
        const sSnap = mergedSnapshots[vid];
        if (!sSnap) {
          mergedSnapshots[vid] = lSnap;
          continue;
        }
        // Mescla páginas mantendo a mais recente por updatedAt e preservando novas de ambos os lados
        const pageMap = new Map<string, SamPage>(sSnap.pages.map((p) => [p.id, p]));
        const winningLocalPages = new Set<string>();
        for (const lp of lSnap.pages) {
          const sp = pageMap.get(lp.id);
          if (!sp) {
            pageMap.set(lp.id, lp);
            winningLocalPages.add(lp.id);
            continue;
          }
          const localMs = new Date(lp.updatedAt).getTime();
          const serverMs = new Date(sp.updatedAt).getTime();
          if (
            !Number.isFinite(serverMs) ||
            (Number.isFinite(localMs) && localMs >= serverMs)
          ) {
            pageMap.set(lp.id, lp);
            winningLocalPages.add(lp.id);
          }
        }
        const mergedBlocks: SamBlock[] = [
          ...sSnap.blocks.filter((b) => !winningLocalPages.has(b.pageId)),
          ...lSnap.blocks.filter((b) => winningLocalPages.has(b.pageId)),
        ];
        const mergedCanvases = {
          ...(sSnap.canvases ?? {}),
          ...(lSnap.canvases ?? {}),
        };
        const mergedGlossaries: Record<string, SamGlossaryData> = {};
        const allGlossaryIds = new Set([
          ...Object.keys(sSnap.glossaries ?? {}),
          ...Object.keys(lSnap.glossaries ?? {}),
        ]);
        for (const gid of allGlossaryIds) {
          const sg = sSnap.glossaries?.[gid];
          const lg = lSnap.glossaries?.[gid];
          if (sg && !lg) mergedGlossaries[gid] = sg;
          else if (lg && !sg) mergedGlossaries[gid] = lg;
          else if (sg && lg) {
            const entryMap = new Map<string, SamGlossaryEntry>();
            for (const e of sg.entries ?? []) entryMap.set(e.id, e);
            for (const e of lg.entries ?? []) {
              const prev = entryMap.get(e.id);
              if (!prev || (e.updatedAt ?? "") >= (prev.updatedAt ?? "")) {
                entryMap.set(e.id, e);
              }
            }
            const winner =
              (lg.updatedAt ?? "") >= (sg.updatedAt ?? "") ? lg : sg;
            mergedGlossaries[gid] = {
              ...winner,
              entries: Array.from(entryMap.values()),
            };
          }
        }
        const mergedRemindersMap = new Map(
          [...(sSnap.reminders ?? []), ...(lSnap.reminders ?? [])].map((r) => [r.id, r])
        );
        // Mescla células por coluna (preserva edições em colunas diferentes feitas em outros aparelhos)
        const mergedCellValues: SamWorkspaceSnapshot["cellValues"] = {};
        const allCellPageIds = new Set([
          ...Object.keys(sSnap.cellValues ?? {}),
          ...Object.keys(lSnap.cellValues ?? {}),
        ]);
        for (const pid of allCellPageIds) {
          const sRow = sSnap.cellValues?.[pid] ?? {};
          const lRow = lSnap.cellValues?.[pid] ?? {};
          mergedCellValues[pid] = winningLocalPages.has(pid)
            ? { ...sRow, ...lRow }
            : { ...lRow, ...sRow };
        }
        mergedSnapshots[vid] = {
          ...sSnap,
          pages: Array.from(pageMap.values()),
          blocks: mergedBlocks,
          canvases: mergedCanvases,
          glossaries: mergedGlossaries,
          reminders: Array.from(mergedRemindersMap.values()),
          cellValues: mergedCellValues,
        };
      }

      const activeMerged =
        mergedSnapshots[state.activeVaultId] ??
        Object.values(mergedSnapshots)[0];
      if (activeMerged) {
        withHistoryPaused(() => {
          rawSet({
            ...hydrateVaultFields(activeMerged),
            activeVaultId: activeMerged.workspace.id,
            vaultsMeta: Array.from(mergedMetaMap.values()),
            vaultSnapshots: mergedSnapshots,
            serverRevision: conflict.serverRevision,
            syncConflict: null,
          });
        });
      }
      sameDeviceRebaseCount = 0;
      lockRetryCount = 0;
      get().persistToServer({ force: true });
      get().showToast("Alterações mescladas e enviadas para a nuvem!");
      return;
    }

    // KEEP_LOCAL
    sameDeviceRebaseCount = 0;
    lockRetryCount = 0;
    rawSet({
      serverRevision: conflict.serverRevision,
      syncConflict: null,
    });
    get().persistToServer({ force: true });
    get().showToast("Sua versão local foi mantida na nuvem.");
  },

  hydrateFromServer: async () => {
    const myEpoch = accountEpoch;
    // Cancela salvamento pendente de sessão anterior para evitar contaminação entre contas
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    persistDirty = false;
    persistDirtyForce = false;
    for (const key of Object.keys(vaultUndoHistories)) {
      delete vaultUndoHistories[key];
    }

    try {
      const savedTheme =
        typeof window !== "undefined"
          ? (window.localStorage.getItem("sam_theme") as "light" | "dark" | null)
          : null;
      const chosenTheme = savedTheme ?? "light";
      rawSet({ theme: chosenTheme });
      if (typeof document !== "undefined") {
        document.documentElement.classList.toggle("dark", chosenTheme === "dark");
      }

      // Modo Convidado: carrega e salva 100% localmente no dispositivo (IndexedDB / localStorage)
      if (isGuestModeActive()) {
        const guestStorage =
          (await loadGuestVaultStorage()) ?? createInitialMultiVaultStorage();
        if (myEpoch !== accountEpoch) return;
        const activeSnap =
          guestStorage.vaultSnapshots[guestStorage.activeVaultId] ??
          Object.values(guestStorage.vaultSnapshots)[0];
        if (activeSnap) {
          withHistoryPaused(() => {
            rawSet({
              ...hydrateVaultFields(activeSnap),
              activeVaultId: activeSnap.workspace.id,
              vaultsMeta: guestStorage.vaultsMeta,
              vaultSnapshots: guestStorage.vaultSnapshots,
              hydrated: true,
              savingState: "saved",
              hasPendingOfflineChanges: false,
              syncConflict: null,
            });
          });
          // Garante armazenamento inicial sem marcar como editado ainda
          if (!(await loadGuestVaultStorage())) {
            await saveGuestVaultStorage(guestStorage, false);
          }
          return;
        }
      }

      const currentUid = getFirebaseClientAuth()?.currentUser?.uid ?? "local_user";
      const offlineCache = await loadOfflineSyncCache(currentUid);
      if (myEpoch !== accountEpoch) return;

      const res = await samFetch("/api/workspaces", { cache: "no-store" });
      if (myEpoch !== accountEpoch) return;
      if (res.ok) {
        const storage = (await res.json()) as SamMultiVaultStorage;
        if (storage && storage.schemaVersion === 2 && storage.vaultSnapshots) {
          // Se havia alterações offline pendentes neste aparelho, primeiro verifica se o servidor já tem o mesmo conteúdo
          if (offlineCache?.pendingDirty && offlineCache.storage?.vaultSnapshots) {
            const sameContent =
              canonicalContentSignature(offlineCache.storage) ===
              canonicalContentSignature(storage);
            if (!sameContent) {
              const cachedActive =
                offlineCache.storage.vaultSnapshots[offlineCache.storage.activeVaultId] ??
                Object.values(offlineCache.storage.vaultSnapshots)[0];
              if (cachedActive) {
                withHistoryPaused(() => {
                  rawSet({
                    ...hydrateVaultFields(cachedActive),
                    activeVaultId: cachedActive.workspace.id,
                    vaultsMeta: offlineCache.storage.vaultsMeta,
                    vaultSnapshots: offlineCache.storage.vaultSnapshots,
                    serverRevision: offlineCache.baseRevision,
                    hasPendingOfflineChanges: true,
                    hydrated: true,
                    isOffline: false,
                  });
                });
                get().persistToServer();
                return;
              }
            }
          }

          const activeSnap =
            storage.vaultSnapshots[storage.activeVaultId] ??
            Object.values(storage.vaultSnapshots)[0];
          if (activeSnap) {
            withHistoryPaused(() => {
              rawSet({
                ...hydrateVaultFields(activeSnap),
                activeVaultId: activeSnap.workspace.id,
                vaultsMeta: storage.vaultsMeta,
                vaultSnapshots: storage.vaultSnapshots,
                serverRevision: storage.revision ?? 1,
                hasPendingOfflineChanges: false,
                syncConflict: null,
                isOffline: false,
                savingState: "saved",
                hydrated: true,
              });
            });
            void saveOfflineSyncCache({
              uid: currentUid,
              storage,
              pendingDirty: false,
              baseRevision: storage.revision ?? 1,
              cachedAt: new Date().toISOString(),
            });
            return;
          }
        }
      }
    } catch {
      // Sem conexão: carrega a última versão em cache local do usuário para trabalhar offline!
      const currentUid = getFirebaseClientAuth()?.currentUser?.uid ?? "local_user";
      const offlineCache = await loadOfflineSyncCache(currentUid);
      if (offlineCache?.storage?.vaultSnapshots) {
        const cachedActive =
          offlineCache.storage.vaultSnapshots[offlineCache.storage.activeVaultId] ??
          Object.values(offlineCache.storage.vaultSnapshots)[0];
        if (cachedActive) {
          withHistoryPaused(() => {
            rawSet({
              ...hydrateVaultFields(cachedActive),
              activeVaultId: cachedActive.workspace.id,
              vaultsMeta: offlineCache.storage.vaultsMeta,
              vaultSnapshots: offlineCache.storage.vaultSnapshots,
              serverRevision: offlineCache.baseRevision,
              hasPendingOfflineChanges: offlineCache.pendingDirty,
              isOffline: true,
              savingState: "offline",
              hydrated: true,
            });
          });
          return;
        }
      }
    }
    set({ hydrated: true });
  },

  resetForAccountChange: () => {
    accountEpoch += 1;
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (lockRetryTimer) {
      clearTimeout(lockRetryTimer);
      lockRetryTimer = null;
    }
    persistInFlight = false;
    persistDirty = false;
    persistDirtyForce = false;
    lockRetryCount = 0;
    sameDeviceRebaseCount = 0;
    for (const key of Object.keys(vaultUndoHistories)) {
      delete vaultUndoHistories[key];
    }
    const freshMulti = createInitialMultiVaultStorage();
    const freshSnap =
      freshMulti.vaultSnapshots[freshMulti.activeVaultId] ??
      Object.values(freshMulti.vaultSnapshots)[0];
    withHistoryPaused(() => {
      rawSet({
        ...hydrateVaultFields(freshSnap),
        activeVaultId: freshMulti.activeVaultId,
        vaultsMeta: freshMulti.vaultsMeta,
        vaultSnapshots: freshMulti.vaultSnapshots,
        hydrated: false,
        savingState: "idle",
        hasPendingOfflineChanges: false,
        serverRevision: null,
        syncConflict: null,
        canUndo: false,
        canRedo: false,
        navigationHistory: [],
        toastMessage: null,
        isSearchOpen: false,
        isAiPanelOpen: false,
        isConnectionsPanelOpen: false,
        isVaultSwitcherOpen: false,
        isCommentsOpen: false,
        isVersionHistoryOpen: false,
        isTemplatesModalOpen: false,
      });
    });
  },

  persistToServer: (opts) => {
    if (typeof window === "undefined") return;
    const forceSync = Boolean(opts?.force);
    // Nunca salva o estado provisório (antes de carregar o cofre real da nuvem/dispositivo)
    if (!get().hydrated && !forceSync) return;
    // Enquanto o modal de conflito estiver aberto, não dispara novos PUTs que só gerariam mais 409
    if (get().syncConflict && !forceSync) {
      rawSet({ savingState: "conflict", hasPendingOfflineChanges: true });
      return;
    }
    rawSet({ savingState: get().isOffline ? "offline" : "saving" });
    if (persistTimer) clearTimeout(persistTimer);
    if (lockRetryTimer && forceSync) {
      clearTimeout(lockRetryTimer);
      lockRetryTimer = null;
    }

    const flushSave = async (force: boolean) => {
      if (persistInFlight) {
        persistDirty = true;
        if (force) persistDirtyForce = true;
        return;
      }
      const myEpoch = accountEpoch;
      persistInFlight = true;
      persistDirty = false;
      persistDirtyForce = false;
      try {
        const state = get();
        if (state.syncConflict && !force) {
          rawSet({ savingState: "conflict", hasPendingOfflineChanges: true });
          return;
        }
        const currentSnap = extractSnapshotFromStore(state);
        const nextSnapshots = {
          ...state.vaultSnapshots,
          [state.activeVaultId]: currentSnap,
        };
        const deviceId = getOrCreateDeviceId();
        const saveId = generateId("sav");
        const payload: SamMultiVaultStorage = {
          schemaVersion: 2,
          activeVaultId: state.activeVaultId,
          vaultsMeta: state.vaultsMeta,
          vaultSnapshots: nextSnapshots,
          revision: state.serverRevision ?? undefined,
          lastDeviceId: deviceId,
          lastSaveId: saveId,
        };
        rawSet({ vaultSnapshots: nextSnapshots });

        if (isGuestModeActive()) {
          await saveGuestVaultStorage(payload, true);
          if (myEpoch !== accountEpoch) return;
          rawSet({ savingState: "saved", hasPendingOfflineChanges: false });
          return;
        }

        const currentUid = getFirebaseClientAuth()?.currentUser?.uid ?? "local_user";

        // Remove arrays numéricos de embeddings antes do upload/cache (~70% menor!)
        const compactPayload: SamMultiVaultStorage = {
          ...payload,
          vaultSnapshots: Object.fromEntries(
            Object.entries(payload.vaultSnapshots).map(([vid, snap]) => [
              vid,
              {
                ...snap,
                ragChunks: (snap.ragChunks ?? []).map((c) => ({
                  ...c,
                  embedding: [],
                })),
              },
            ])
          ),
        };

        // Salva cache offline primeiro para garantir zero perda mesmo se fechar a aba sem internet
        await saveOfflineSyncCache({
          uid: currentUid,
          storage: compactPayload,
          pendingDirty: true,
          baseRevision: state.serverRevision ?? 1,
          cachedAt: new Date().toISOString(),
        });
        if (myEpoch !== accountEpoch) return;

        if (typeof navigator !== "undefined" && !navigator.onLine) {
          rawSet({
            isOffline: true,
            hasPendingOfflineChanges: true,
            savingState: "offline",
          });
          return;
        }

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          "x-sam-device-id": deviceId,
          "x-sam-save-id": saveId,
        };
        if (state.serverRevision !== null) {
          headers["x-sam-expected-revision"] = String(state.serverRevision);
        }
        if (force) {
          headers["x-sam-force-sync"] = "1";
        }

        const res = await samFetch("/api/workspaces", {
          method: "PUT",
          headers,
          body: JSON.stringify(compactPayload),
          signal: AbortSignal.timeout(20000),
        });
        if (myEpoch !== accountEpoch) return;

        if (res.status === 409) {
          const conflictData = (await res.json().catch(() => ({}))) as {
            conflictReason?: "revision" | "lock";
            serverRevision?: number;
            serverDeviceId?: string | null;
            serverStorage?: SamMultiVaultStorage;
          };
          if (myEpoch !== accountEpoch) return;

          // 1. Servidor ainda finalizando gravação anterior (lock momentâneo): tenta de novo silenciosamente
          if (conflictData.conflictReason === "lock" && lockRetryCount < 2) {
            lockRetryCount += 1;
            rawSet({ savingState: "saving", hasPendingOfflineChanges: true });
            if (lockRetryTimer) clearTimeout(lockRetryTimer);
            lockRetryTimer = setTimeout(() => {
              lockRetryTimer = null;
              if (myEpoch === accountEpoch) void flushSave(force);
            }, 1200 * lockRetryCount);
            return;
          }

          if (conflictData.serverStorage) {
            const nextServerRev =
              conflictData.serverRevision ?? (state.serverRevision ?? 1) + 1;

            // 2. Mesmo conteúdo real (ex.: retry após resposta perdida no celular): aceita revisão sem incomodar o usuário!
            if (
              canonicalContentSignature(compactPayload) ===
              canonicalContentSignature(conflictData.serverStorage)
            ) {
              lockRetryCount = 0;
              sameDeviceRebaseCount = 0;
              const syncedRev = Math.max(get().serverRevision ?? 0, nextServerRev);
              rawSet({
                serverRevision: syncedRev,
                hasPendingOfflineChanges: false,
                syncConflict: null,
                isOffline: false,
                savingState: "saved",
              });
              await saveOfflineSyncCache({
                uid: currentUid,
                storage: { ...compactPayload, revision: syncedRev },
                pendingDirty: false,
                baseRevision: syncedRev,
                cachedAt: new Date().toISOString(),
              });
              return;
            }

            // 3. Nenhum outro aparelho mexeu na nuvem (última gravação também foi DESTE aparelho): rebaseia e reenvia em silêncio!
            if (
              conflictData.serverDeviceId &&
              conflictData.serverDeviceId === deviceId &&
              sameDeviceRebaseCount < 1
            ) {
              sameDeviceRebaseCount += 1;
              rawSet({
                serverRevision: Math.max(get().serverRevision ?? 0, nextServerRev),
                savingState: "saving",
                hasPendingOfflineChanges: true,
              });
              if (lockRetryTimer) clearTimeout(lockRetryTimer);
              lockRetryTimer = setTimeout(() => {
                lockRetryTimer = null;
                if (myEpoch === accountEpoch) void flushSave(true);
              }, 350);
              return;
            }

            // 4. Conflito real com alterações diferentes vindas de OUTRO dispositivo
            rawSet({
              savingState: "conflict",
              hasPendingOfflineChanges: true,
              syncConflict: {
                serverRevision: nextServerRev,
                serverStorage: conflictData.serverStorage,
              },
            });
            return;
          }
        }

        if (res.ok) {
          const okData = (await res.json().catch(() => ({}))) as {
            revision?: number;
          };
          if (myEpoch !== accountEpoch) return;
          lockRetryCount = 0;
          sameDeviceRebaseCount = 0;
          const nextRev = Math.max(
            get().serverRevision ?? 0,
            okData.revision ?? (state.serverRevision ?? 0) + 1
          );
          rawSet({
            serverRevision: nextRev,
            hasPendingOfflineChanges: false,
            syncConflict: null,
            isOffline: false,
            savingState: "saved",
          });
          await saveOfflineSyncCache({
            uid: currentUid,
            storage: { ...compactPayload, revision: nextRev },
            pendingDirty: false,
            baseRevision: nextRev,
            cachedAt: new Date().toISOString(),
          });
        } else {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          if (myEpoch !== accountEpoch) return;
          console.error("[SAM] Falha ao salvar na nuvem:", res.status, errData.error);
          rawSet({ hasPendingOfflineChanges: true, savingState: "offline" });
          get().showToast(
            res.status === 401
              ? "Sessão expirada — faça login novamente para salvar na nuvem."
              : "Salvo no aparelho — sincronizará assim que a nuvem responder."
          );
        }
      } catch (err) {
        if (myEpoch !== accountEpoch) return;
        console.error("[SAM] Erro de rede ao salvar:", err);
        rawSet({
          isOffline: true,
          hasPendingOfflineChanges: true,
          savingState: "offline",
        });
      } finally {
        if (myEpoch === accountEpoch) {
          persistInFlight = false;
          if (persistDirty) {
            const nextForce = persistDirtyForce;
            persistDirty = false;
            persistDirtyForce = false;
            void flushSave(nextForce);
          }
        }
      }
    };

    if (forceSync) {
      void flushSave(true);
    } else {
      persistTimer = setTimeout(() => {
        persistTimer = null;
        void flushSave(false);
      }, 900);
    }
  },

  importGuestVaults: async (guestStorage) => {
    const state = get();
    const currentSnap = extractSnapshotFromStore(state);
    const mergedSnapshots: Record<string, SamWorkspaceSnapshot> = {
      ...state.vaultSnapshots,
      [state.activeVaultId]: currentSnap,
    };
    const mergedMeta: SamVaultMeta[] = [...state.vaultsMeta];
    const existingNames = new Set(
      mergedMeta.map((m) => m.name.trim().toLowerCase())
    );

    let importedVaults = 0;
    let importedNotes = 0;
    let firstImportedId: string | null = null;

    for (const meta of guestStorage.vaultsMeta ?? []) {
      const snap = guestStorage.vaultSnapshots?.[meta.id];
      if (!snap) continue;

      const collidesId = Boolean(mergedSnapshots[meta.id]);
      const targetId = collidesId ? generateId("vault_guest") : meta.id;
      const baseName = meta.name.trim() || "Cofre Local";
      const targetName = existingNames.has(baseName.toLowerCase())
        ? `${baseName} (Convidado)`
        : baseName;
      existingNames.add(targetName.toLowerCase());

      const remappedSnap: SamWorkspaceSnapshot = {
        ...snap,
        workspace: {
          ...snap.workspace,
          id: targetId,
          name: targetName,
          slug: collidesId ? targetId : snap.workspace.slug,
        },
        pages: (snap.pages ?? []).map((p) => ({ ...p, workspaceId: targetId })),
        databases: (snap.databases ?? []).map((d) => ({
          ...d,
          workspaceId: targetId,
        })),
        ragChunks: (snap.ragChunks ?? []).map((c) => ({
          ...c,
          workspaceId: targetId,
        })),
      };

      mergedMeta.push({
        ...meta,
        id: targetId,
        name: targetName,
      });
      mergedSnapshots[targetId] = remappedSnap;

      if (!firstImportedId) firstImportedId = targetId;
      importedVaults += 1;
      importedNotes += (remappedSnap.pages ?? []).filter(
        (p) => !p.isInTrash && p.kind !== "FOLDER"
      ).length;
    }

    if (importedVaults === 0 || !firstImportedId) {
      return { importedVaults: 0, importedNotes: 0 };
    }

    const focusSnap = mergedSnapshots[firstImportedId];
    withHistoryPaused(() => {
      rawSet({
        ...hydrateVaultFields(focusSnap),
        activeVaultId: firstImportedId!,
        vaultsMeta: mergedMeta,
        vaultSnapshots: mergedSnapshots,
        savingState: "saving",
      });
    });

    // Persiste via persistToServer (envia x-sam-expected-revision, remove embeddings,
    // trata erros/offline e mantém serverRevision atualizado para evitar conflito 409)
    get().persistToServer({ force: true });

    get().showToast(
      `Importado${importedVaults > 1 ? "s" : ""} ${importedVaults} cofre${importedVaults > 1 ? "s" : ""} (${importedNotes} nota${importedNotes === 1 ? "" : "s"})!`
    );

    // Sincroniza automaticamente arquivos locais (sam-local-media://) que o convidado havia enviado
    const localUrls = collectLocalMediaUrlsFromSnapshots(
      Object.values(mergedSnapshots)
    );
    if (localUrls.length > 0) {
      const syncEpoch = accountEpoch;
      const target = getValidGoogleDriveToken()
        ? "GOOGLE_DRIVE"
        : "FIREBASE_CLOUD";
      void syncLocalMediaUrlsToCloud({ localUrls, target }).then(
        async (syncRes) => {
          if (syncEpoch !== accountEpoch) return;
          if (syncRes.synced > 0) {
            get().replaceMediaUrlsInAllVaults(syncRes.urlMap);
            await deleteLocalMediaUrls(syncRes.syncedLocalUrls);
          }
          if (syncRes.quotaExceeded) {
            get().showToast(
              syncRes.synced > 0
                ? `${syncRes.synced} arquivo(s) enviado(s), mas o limite de 500 MB da nuvem foi atingido — conecte seu Google Drive para o restante.`
                : "Limite de 500 MB atingido — conecte seu Google Drive em Cofres → Arquivos para sincronizar os arquivos restantes."
            );
          } else if (syncRes.synced > 0) {
            get().showToast(
              `${syncRes.synced} arquivo(s) locais sincronizado(s) com a nuvem!`
            );
          }
        }
      );
    }

    return { importedVaults, importedNotes };
  },

  replaceMediaUrlsInAllVaults: (urlMap) => {
    const entries = Object.entries(urlMap);
    if (entries.length === 0) return 0;

    let replacements = 0;
    const mapUrl = (u?: string | null): string | null | undefined => {
      if (!u) return u;
      if (Object.hasOwn(urlMap, u) && urlMap[u]) {
        replacements++;
        return urlMap[u];
      }
      return u;
    };

    const patchSnap = (snap: SamWorkspaceSnapshot): SamWorkspaceSnapshot => {
      const pages = snap.pages.map((p) => {
        const nextCover = mapUrl(p.coverValue);
        return nextCover !== p.coverValue
          ? { ...p, coverValue: nextCover ?? null }
          : p;
      });
      const blocks = snap.blocks.map((b) => {
        const nextUrl = mapUrl(b.props?.url);
        return nextUrl !== b.props?.url
          ? { ...b, props: { ...b.props, url: nextUrl ?? undefined } }
          : b;
      });
      const canvases = snap.canvases
        ? Object.fromEntries(
            Object.entries(snap.canvases).map(([cid, board]) => [
              cid,
              {
                ...board,
                nodes: board.nodes.map((n) => {
                  const nextUrl = mapUrl(n.url);
                  return nextUrl !== n.url
                    ? { ...n, url: nextUrl ?? undefined }
                    : n;
                }),
              },
            ])
          )
        : undefined;
      const cellValues = Object.fromEntries(
        Object.entries(snap.cellValues).map(([pid, row]) => [
          pid,
          Object.fromEntries(
            Object.entries(row).map(([propId, cell]) => {
              if (!cell?.files?.length) return [propId, cell];
              let changed = false;
              const nextFiles = cell.files.map((f) => {
                const nextUrl = mapUrl(f.url);
                if (nextUrl && nextUrl !== f.url) {
                  changed = true;
                  return { ...f, url: nextUrl };
                }
                return f;
              });
              return [propId, changed ? { ...cell, files: nextFiles } : cell];
            })
          ),
        ])
      );
      return { ...snap, pages, blocks, canvases, cellValues };
    };

    const state = get();
    const livePatched = patchSnap(extractSnapshotFromStore(state));
    const nextVaultSnapshots: Record<string, SamWorkspaceSnapshot> = {};
    for (const [vid, snap] of Object.entries(state.vaultSnapshots)) {
      nextVaultSnapshots[vid] =
        vid === state.activeVaultId ? livePatched : patchSnap(snap);
    }

    if (replacements > 0) {
      withHistoryPaused(() => {
        rawSet({
          pages: livePatched.pages,
          blocks: livePatched.blocks,
          canvases: livePatched.canvases ?? {},
          cellValues: livePatched.cellValues,
          vaultSnapshots: nextVaultSnapshots,
        });
      });
      get().persistToServer();
    }
    return replacements;
  },

  // ==========================================================================
  // COFRES (VAULTS) TOTALMENTE ISOLADOS
  // ==========================================================================
  switchVault: (vaultId) => {
    const state = get();
    if (vaultId === state.activeVaultId) return;
    const savedCurrent = extractSnapshotFromStore(state);
    const updatedMap = {
      ...state.vaultSnapshots,
      [state.activeVaultId]: savedCurrent,
    };
    const targetSnap = updatedMap[vaultId];
    if (!targetSnap) return;

    const nextHist = getVaultHistory(vaultId);
    set({
      ...hydrateVaultFields(targetSnap),
      activeVaultId: vaultId,
      vaultSnapshots: updatedMap,
      canUndo: nextHist.past.length > 0,
      canRedo: nextHist.future.length > 0,
      navigationHistory: [],
    });
    get().persistToServer();
  },

  createVault: ({ name, icon = "📓", description = "Cofre pessoal isolado" }) => {
    const state = get();
    const savedCurrent = extractSnapshotFromStore(state);
    const newId = generateId("vault");
    const now = new Date().toISOString();

    const meta: SamVaultMeta = {
      id: newId,
      name: name.trim() || "Novo Cofre",
      icon,
      description,
      accentColor: "#5246FF",
      createdAt: now,
    };

    const blankSnap = createBlankVaultSnapshot(newId, meta.name, icon);
    const nextSnapshots = {
      ...state.vaultSnapshots,
      [state.activeVaultId]: savedCurrent,
      [newId]: blankSnap,
    };

    set({
      ...hydrateVaultFields(blankSnap),
      activeVaultId: newId,
      vaultsMeta: [...state.vaultsMeta, meta],
      vaultSnapshots: nextSnapshots,
    });
    get().persistToServer();
    return newId;
  },

  openExternalDiskFolderAsVault: async ({ folderPath, vaultName, icon }) => {
    try {
      const res = await samFetch("/api/vaults-fs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderPath, vaultName, icon }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        vaultId?: string;
        notesCount?: number;
        storage?: SamMultiVaultStorage;
      };
      if (!res.ok || !data.storage || !data.vaultId) {
        return { ok: false, error: data.error || "Falha ao abrir pasta." };
      }
      const snap = data.storage.vaultSnapshots[data.vaultId];
      set({
        ...hydrateVaultFields(snap),
        activeVaultId: data.vaultId,
        vaultsMeta: data.storage.vaultsMeta,
        vaultSnapshots: data.storage.vaultSnapshots,
        isVaultSwitcherOpen: false,
      });
      return { ok: true, notesCount: data.notesCount };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Erro ao ler pasta.",
      };
    }
  },

  openTodayDailyNote: () => {
    const state = get();
    const now = new Date();
    const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(now.getDate()).padStart(2, "0")}`;
    const existing = state.pages.find(
      (p) => !p.isInTrash && p.kind === "NOTE" && p.title === todayISO
    );
    if (existing) {
      get().openPageInTab(existing.id, { inNewTab: false });
      return;
    }

    let diaryFolder = state.pages.find(
      (p) =>
        !p.isInTrash &&
        p.kind === "FOLDER" &&
        p.title.toLowerCase() === "diário"
    );
    if (!diaryFolder) {
      diaryFolder = get().createFolder("Diário", null);
    }

    const daily = get().createPage({
      title: todayISO,
      parentPageId: diaryFolder.id,
      tags: ["diario"],
      aliases: [`Nota de ${todayISO}`],
      navigate: true,
    });
    get().updatePage(daily.id, { iconType: "LUCIDE", iconValue: "calendar" });
    const firstBlk = get().blocks.find((b) => b.pageId === daily.id);
    if (firstBlk) {
      get().updateBlock(firstBlk.id, {
        type: "HEADING_2",
        html: "Anotações do Dia",
        plainText: "Anotações do Dia",
      });
      get().addBlock(
        daily.id,
        firstBlk.id,
        "TASK_ITEM",
        { checked: false },
        null,
        "Prioridade principal de hoje"
      );
    }
  },

  setRightPanelTab: (tab) => {
    if (tab === "AI") {
      set({ rightPanelTab: "AI", isAiPanelOpen: true, isConnectionsPanelOpen: false });
    } else {
      set({
        rightPanelTab: tab,
        connectionsPanelTab: tab,
        isConnectionsPanelOpen: true,
        isAiPanelOpen: false,
      });
    }
  },

  setConnectionsPanelOpen: (open) =>
    set((s) => ({
      isConnectionsPanelOpen: open,
      isAiPanelOpen: open ? false : s.isAiPanelOpen,
    })),

  openConnectionsPanel: (tab) => {
    const state = get();
    const targetTab = tab ?? state.connectionsPanelTab;
    if (state.isConnectionsPanelOpen && state.connectionsPanelTab === targetTab) {
      set({ isConnectionsPanelOpen: false });
    } else {
      set({
        isConnectionsPanelOpen: true,
        connectionsPanelTab: targetTab,
        isAiPanelOpen: false,
      });
    }
  },

  setVaultSwitcherOpen: (open) => set({ isVaultSwitcherOpen: open }),

  deleteVault: (vaultId) => {
    const state = get();
    if (state.vaultsMeta.length <= 1) return;
    const remainingMeta = state.vaultsMeta.filter((v) => v.id !== vaultId);
    const nextSnapshots = { ...state.vaultSnapshots };
    delete nextSnapshots[vaultId];

    if (state.activeVaultId === vaultId) {
      const nextActiveId = remainingMeta[0].id;
      const nextSnap = nextSnapshots[nextActiveId];
      set({
        ...hydrateVaultFields(nextSnap),
        activeVaultId: nextActiveId,
        vaultsMeta: remainingMeta,
        vaultSnapshots: nextSnapshots,
      });
    } else {
      set({
        vaultsMeta: remainingMeta,
        vaultSnapshots: nextSnapshots,
      });
    }
    get().persistToServer();
  },

  // ==========================================================================
  // NAVEGAÇÃO EM ABAS, PAINÉIS DIVIDIDOS & SALVAMENTO DE LAYOUTS
  // ==========================================================================
  openPageInTab: (pageId, opts = {}) => {
    const state = get();
    const page = state.pages.find((p) => p.id === pageId);
    if (!page || page.kind === "FOLDER") return;

    const targetPaneId = opts.paneId ?? state.focusedPaneId;
    const pane =
      state.panes.find((p) => p.id === targetPaneId) ?? state.panes[0];
    if (!pane) return;

    const existingTab = pane.tabs.find(
      (t) => t.kind === "PAGE" && t.pageId === pageId
    );

    let nextTabs = [...pane.tabs];
    let nextActiveTabId = pane.activeTabId;

    if (existingTab) {
      nextActiveTabId = existingTab.id;
    } else {
      const currentActiveTab = pane.tabs.find(
        (t) => t.id === pane.activeTabId
      );
      const shouldOpenNew =
        opts.inNewTab ||
        !currentActiveTab ||
        currentActiveTab.pinned ||
        pane.tabs.length === 0;

      const newTab: SamOpenTab = {
        id: generateId("tab"),
        kind: "PAGE",
        pageId: page.id,
        title: page.title || "Sem título",
        icon: page.iconValue ?? "📝",
        pinned: false,
      };

      if (shouldOpenNew) {
        nextTabs.push(newTab);
        nextActiveTabId = newTab.id;
      } else {
        nextTabs = pane.tabs.map((t) =>
          t.id === currentActiveTab.id ? { ...newTab, id: t.id } : t
        );
        nextActiveTabId = currentActiveTab.id;
      }
    }

    const nextPanes = state.panes.map((p) =>
      p.id === pane.id
        ? { ...p, tabs: nextTabs, activeTabId: nextActiveTabId }
        : p
    );

    const prevActiveTab = pane.tabs.find((t) => t.id === pane.activeTabId);
    const nextNavHistory = [...state.navigationHistory];
    if (prevActiveTab?.kind === "GRAPH_GLOBAL") {
      nextNavHistory.push({ kind: "GRAPH_GLOBAL" });
    } else if (state.activePageId && state.activePageId !== page.id) {
      nextNavHistory.push({ kind: "PAGE", pageId: state.activePageId });
    }
    if (nextNavHistory.length > 50) nextNavHistory.shift();

    set({
      panes: nextPanes,
      focusedPaneId: pane.id,
      activePageId: page.id,
      highlightedBlockId: opts.highlightBlockId ?? null,
      selectedBlockIds: [],
      sidePeekPageId: null,
      navigationHistory: nextNavHistory,
    });

    if (opts.highlightBlockId && typeof window !== "undefined") {
      setTimeout(() => {
        document
          .getElementById(`block-${opts.highlightBlockId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 140);
      setTimeout(() => {
        if (get().highlightedBlockId === opts.highlightBlockId) {
          set({ highlightedBlockId: null });
        }
      }, 3200);
    }

    get().persistToServer();
  },

  openGlobalGraphInTab: (inNewTab = true) => {
    const state = get();
    const pane =
      state.panes.find((p) => p.id === state.focusedPaneId) ?? state.panes[0];
    if (!pane) return;

    const nextNavHistory = [...state.navigationHistory];
    if (state.activePageId) {
      nextNavHistory.push({ kind: "PAGE", pageId: state.activePageId });
      if (nextNavHistory.length > 50) nextNavHistory.shift();
    }

    const existing = pane.tabs.find((t) => t.kind === "GRAPH_GLOBAL");
    if (existing) {
      set({
        panes: state.panes.map((p) =>
          p.id === pane.id ? { ...p, activeTabId: existing.id } : p
        ),
        navigationHistory: nextNavHistory,
      });
      get().persistToServer();
      return;
    }

    const newTab: SamOpenTab = {
      id: generateId("tab"),
      kind: "GRAPH_GLOBAL",
      title: "Mapa de Conexões (Grafo)",
      icon: "network",
      pinned: false,
    };

    const nextTabs = inNewTab
      ? [...pane.tabs, newTab]
      : pane.tabs.length > 0 && !pane.tabs.find((t) => t.id === pane.activeTabId)?.pinned
        ? pane.tabs.map((t) => (t.id === pane.activeTabId ? newTab : t))
        : [...pane.tabs, newTab];
    set({
      panes: state.panes.map((p) =>
        p.id === pane.id
          ? { ...p, tabs: nextTabs, activeTabId: newTab.id }
          : p
      ),
      activePageId: "",
      highlightedBlockId: null,
      selectedBlockIds: [],
      sidePeekPageId: null,
      navigationHistory: nextNavHistory,
    });
    get().persistToServer();
  },

  openHomeInTab: (inNewTab = false) => {
    const state = get();
    const pane =
      state.panes.find((p) => p.id === state.focusedPaneId) ?? state.panes[0];
    if (!pane) return;

    const existing = pane.tabs.find((t) => t.kind === "HOME");
    if (existing) {
      set({
        panes: state.panes.map((p) =>
          p.id === pane.id ? { ...p, activeTabId: existing.id } : p
        ),
        activePageId: "",
        highlightedBlockId: null,
        selectedBlockIds: [],
        sidePeekPageId: null,
      });
      get().persistToServer();
      return;
    }

    const newTab: SamOpenTab = {
      id: generateId("tab"),
      kind: "HOME",
      title: "Início",
      icon: "home",
      pinned: false,
    };

    const nextTabs = inNewTab
      ? [...pane.tabs, newTab]
      : pane.tabs.length > 0 && !pane.tabs.find((t) => t.id === pane.activeTabId)?.pinned
        ? pane.tabs.map((t) => (t.id === pane.activeTabId ? newTab : t))
        : [...pane.tabs, newTab];

    set({
      panes: state.panes.map((p) =>
        p.id === pane.id ? { ...p, tabs: nextTabs, activeTabId: newTab.id } : p
      ),
      activePageId: "",
      highlightedBlockId: null,
      selectedBlockIds: [],
      sidePeekPageId: null,
    });
    get().persistToServer();
  },

  openTasksInboxInTab: (inNewTab = true) => {
    const state = get();
    const pane =
      state.panes.find((p) => p.id === state.focusedPaneId) ?? state.panes[0];
    if (!pane) return;

    const existing = pane.tabs.find((t) => t.kind === "TASKS_INBOX");
    if (existing) {
      set({
        panes: state.panes.map((p) =>
          p.id === pane.id ? { ...p, activeTabId: existing.id } : p
        ),
        activePageId: "",
        highlightedBlockId: null,
        selectedBlockIds: [],
        sidePeekPageId: null,
      });
      get().persistToServer();
      return;
    }

    const newTab: SamOpenTab = {
      id: generateId("tab"),
      kind: "TASKS_INBOX",
      title: "Central de Tarefas",
      icon: "check",
      pinned: false,
    };

    const nextTabs = inNewTab
      ? [...pane.tabs, newTab]
      : pane.tabs.length > 0 && !pane.tabs.find((t) => t.id === pane.activeTabId)?.pinned
        ? pane.tabs.map((t) => (t.id === pane.activeTabId ? newTab : t))
        : [...pane.tabs, newTab];

    set({
      panes: state.panes.map((p) =>
        p.id === pane.id
          ? { ...p, tabs: nextTabs, activeTabId: newTab.id }
          : p
      ),
      activePageId: "",
      highlightedBlockId: null,
      selectedBlockIds: [],
      sidePeekPageId: null,
    });
    get().persistToServer();
  },

  setTemplatesModalOpen: (open) => rawSet({ isTemplatesModalOpen: open }),

  activateTab: (paneId, tabId) => {
    const state = get();
    const pane = state.panes.find((p) => p.id === paneId);
    const tab = pane?.tabs.find((t) => t.id === tabId);
    if (!pane || !tab) return;

    const prevTab = pane.tabs.find((t) => t.id === pane.activeTabId);
    const nextNavHistory = [...state.navigationHistory];
    if (prevTab && prevTab.id !== tab.id) {
      if (prevTab.kind === "GRAPH_GLOBAL") {
        nextNavHistory.push({ kind: "GRAPH_GLOBAL" });
      } else if (prevTab.pageId) {
        nextNavHistory.push({ kind: "PAGE", pageId: prevTab.pageId });
      }
      if (nextNavHistory.length > 50) nextNavHistory.shift();
    }

    set({
      panes: state.panes.map((p) =>
        p.id === paneId ? { ...p, activeTabId: tabId } : p
      ),
      focusedPaneId: paneId,
      navigationHistory: nextNavHistory,
      ...(tab.kind === "PAGE" && tab.pageId
        ? { activePageId: tab.pageId }
        : { activePageId: "" }),
    });
    get().persistToServer();
  },

  closeTab: (paneId, tabId) => {
    const state = get();
    const pane = state.panes.find((p) => p.id === paneId);
    if (!pane) return;

    const targetTab = pane.tabs.find((t) => t.id === tabId);
    if (targetTab?.pinned) return; // Abas fixadas não fecham sem desafixar

    const remainingTabs = pane.tabs.filter((t) => t.id !== tabId);

    // Se fechou a última aba: encerra divisão de tela se houver 2 painéis, ou deixa o painel vazio limpo
    if (remainingTabs.length === 0) {
      if (state.panes.length > 1) {
        const otherPanes = state.panes.filter((p) => p.id !== paneId);
        const primary = otherPanes[0];
        set({
          panes: otherPanes,
          splitDirection: "NONE",
          focusedPaneId: primary.id,
          activePageId: deriveActivePageFromPanes(
            otherPanes,
            primary.id,
            state.pages
          ),
        });
      } else {
        set({
          panes: state.panes.map((p) =>
            p.id === paneId ? { ...p, tabs: [], activeTabId: "" } : p
          ),
          activePageId: "",
          highlightedBlockId: null,
        });
      }
      get().persistToServer();
      return;
    }

    const nextActiveId =
      pane.activeTabId === tabId
        ? remainingTabs[remainingTabs.length - 1].id
        : pane.activeTabId;

    const nextPanes = state.panes.map((p) =>
      p.id === paneId
        ? { ...p, tabs: remainingTabs, activeTabId: nextActiveId }
        : p
    );

    set({
      panes: nextPanes,
      activePageId: deriveActivePageFromPanes(
        nextPanes,
        state.focusedPaneId,
        state.pages
      ),
    });
    get().persistToServer();
  },

  togglePinTab: (paneId, tabId) => {
    set((state) => ({
      panes: state.panes.map((p) => {
        if (p.id !== paneId) return p;
        const toggled = p.tabs.map((t) =>
          t.id === tabId ? { ...t, pinned: !t.pinned } : t
        );
        // Mantém abas fixadas agrupadas à esquerda
        const sorted = [
          ...toggled.filter((t) => t.pinned),
          ...toggled.filter((t) => !t.pinned),
        ];
        return { ...p, tabs: sorted };
      }),
    }));
    get().persistToServer();
  },

  setFocusedPane: (paneId) => {
    const state = get();
    set({
      focusedPaneId: paneId,
      activePageId: deriveActivePageFromPanes(
        state.panes,
        paneId,
        state.pages
      ),
    });
  },

  setSplitDirection: (dir) => {
    const state = get();
    if (dir === "NONE") {
      const primary = state.panes[0];
      const nextPanes = primary ? [primary] : state.panes;
      const nextFocused = primary?.id ?? "pane_primary";
      set({
        splitDirection: "NONE",
        panes: nextPanes,
        focusedPaneId: nextFocused,
        activePageId: deriveActivePageFromPanes(
          nextPanes,
          nextFocused,
          state.pages
        ),
      });
      get().persistToServer();
      return;
    }

    if (state.panes.length >= 2) {
      set({ splitDirection: dir });
      get().persistToServer();
      return;
    }

    // Cria segundo painel com a nota atual ou com o Mapa de Grafo
    const fallbackNote =
      state.pages.find(
        (p) =>
          !p.isInTrash &&
          p.kind !== "FOLDER" &&
          !p.parentDatabaseId &&
          p.id !== state.activePageId
      ) ?? state.pages.find((p) => p.id === state.activePageId);

    const secondTab: SamOpenTab = fallbackNote
      ? {
          id: generateId("tab"),
          kind: "PAGE",
          pageId: fallbackNote.id,
          title: fallbackNote.title,
          icon: fallbackNote.iconValue ?? "📝",
          pinned: false,
        }
      : {
          id: generateId("tab"),
          kind: "GRAPH_GLOBAL",
          title: "Mapa de Conexões",
          icon: "🕸️",
          pinned: false,
        };

    const secondPane: SamWorkspacePane = {
      id: "pane_secondary",
      activeTabId: secondTab.id,
      tabs: [secondTab],
    };

    const nextPanes = [...state.panes, secondPane];
    set({
      splitDirection: dir,
      splitRatio: 0.5,
      panes: nextPanes,
      focusedPaneId: "pane_secondary",
      activePageId: deriveActivePageFromPanes(
        nextPanes,
        "pane_secondary",
        state.pages
      ),
    });
    get().persistToServer();
  },

  setSplitRatio: (ratio) => {
    set({ splitRatio: Math.max(0.22, Math.min(0.78, ratio)) });
  },

  saveCurrentWindowLayout: (name) => {
    const state = get();
    const layout: SamSavedWindowLayout = {
      id: generateId("layout"),
      name: name.trim() || `Layout ${state.savedLayouts.length + 1}`,
      splitDirection: state.splitDirection,
      splitRatio: state.splitRatio,
      panes: structuredClone(state.panes),
      createdAt: new Date().toISOString(),
    };
    set({ savedLayouts: [layout, ...state.savedLayouts] });
    get().persistToServer();
  },

  loadSavedWindowLayout: (layoutId) => {
    const state = get();
    const found = state.savedLayouts.find((l) => l.id === layoutId);
    if (!found) return;
    const clonedPanes = structuredClone(found.panes);
    const focusId = clonedPanes[0]?.id ?? "pane_primary";
    set({
      splitDirection: found.splitDirection,
      splitRatio: found.splitRatio,
      panes: clonedPanes,
      focusedPaneId: focusId,
      activePageId: deriveActivePageFromPanes(clonedPanes, focusId, state.pages),
    });
    get().persistToServer();
  },

  deleteSavedWindowLayout: (layoutId) => {
    set((s) => ({
      savedLayouts: s.savedLayouts.filter((l) => l.id !== layoutId),
    }));
    get().persistToServer();
  },

  // ==========================================================================
  // UI GERAL
  // ==========================================================================
  setTheme: (theme) => {
    set({ theme });
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem("sam_theme", theme);
      } catch {
        /* modo privado ou armazenamento bloqueado */
      }
      document.documentElement.classList.toggle("dark", theme === "dark");
    }
  },

  toggleTheme: () => {
    const next = get().theme === "dark" ? "light" : "dark";
    get().setTheme(next);
  },

  navigateToPage: (pageId, highlightBlockId = null, inNewTab = false) => {
    get().openPageInTab(pageId, {
      inNewTab,
      highlightBlockId,
    });
  },

  setActiveTagFilter: (tag) => set({ activeTagFilter: tag }),
  setLocalGraphOpen: (open) => set({ isLocalGraphOpen: open }),
  setSidePeekPageId: (pageId) => set({ sidePeekPageId: pageId }),
  setSelectedBlockIds: (ids) => set({ selectedBlockIds: ids }),
  toggleBlockSelection: (blockId) => {
    const curr = get().selectedBlockIds;
    set({
      selectedBlockIds: curr.includes(blockId)
        ? curr.filter((x) => x !== blockId)
        : [...curr, blockId],
    });
  },
  setSidebarOpen: (open) => set({ isSidebarOpen: open }),
  setSearchOpen: (open) => set({ isSearchOpen: open }),
  setAiPanelOpen: (open) =>
    set((s) => ({
      isAiPanelOpen: open,
      isConnectionsPanelOpen: open ? false : s.isConnectionsPanelOpen,
    })),
  setActiveAiConversationId: (id) => set({ activeAiConversationId: id }),
  setCommentsOpen: (open) => set({ isCommentsOpen: open }),
  setVersionHistoryOpen: (open) => set({ isVersionHistoryOpen: open }),

  // ==========================================================================
  // PASTAS, NOTAS, QUADROS CANVAS, APELIDOS (ALIASES), TAGS & MENÇÕES
  // ==========================================================================
  createFolder: (title = "Nova Pasta", parentFolderId = null) => {
    return get().createPage({
      title,
      kind: "FOLDER",
      parentPageId: parentFolderId,
      navigate: false,
    });
  },

  createCanvasPage: (title = "Novo Quadro Branco", parentFolderId = null) => {
    const page = get().createPage({
      title,
      kind: "CANVAS",
      parentPageId: parentFolderId,
      navigate: false,
    });

    const n1Id = generateId("cnode");
    const n2Id = generateId("cnode");
    const starterCanvas: SamCanvasBoardData = {
      viewport: { x: 40, y: 40, zoom: 1 },
      nodes: [
        {
          id: n1Id,
          canvasPageId: page.id,
          type: "TEXT_CARD",
          x: 80,
          y: 90,
          width: 250,
          height: 140,
          color: "cobalt",
          title: "💡 Ideia Central",
          text: "Duplo clique ou digite aqui. Arraste cartões, notas, imagens ou PDFs livremente!",
        },
        {
          id: n2Id,
          canvasPageId: page.id,
          type: "TEXT_CARD",
          x: 420,
          y: 90,
          width: 250,
          height: 140,
          color: "teal",
          title: "🎯 Próximo Passo",
          text: "Clique em 'Conectar' em qualquer cartão para ligar ideias com setas coloridas.",
        },
      ],
      edges: [
        {
          id: generateId("cedge"),
          canvasPageId: page.id,
          fromNodeId: n1Id,
          toNodeId: n2Id,
          color: "teal",
          label: "conecta com",
        },
      ],
    };

    set((s) => ({
      canvases: { ...(s.canvases ?? {}), [page.id]: starterCanvas },
    }));

    get().openPageInTab(page.id, { inNewTab: true });
    get().reindexPageForRag(page.id);
    get().persistToServer();
    return page;
  },

  createGlossaryPage: (
    title = "Novo Glossário",
    parentFolderId = null,
    description = "",
    accentColor = "violet"
  ) => {
    const page = get().createPage({
      title,
      kind: "GLOSSARY",
      parentPageId: parentFolderId,
      navigate: false,
    });
    const now = new Date().toISOString();
    const starterGlossary: SamGlossaryData = {
      glossaryPageId: page.id,
      description,
      accentColor,
      entries: [],
      updatedAt: now,
    };
    set((s) => ({
      glossaries: { ...(s.glossaries ?? {}), [page.id]: starterGlossary },
    }));
    get().openPageInTab(page.id, { inNewTab: true });
    get().reindexPageForRag(page.id);
    get().persistToServer();
    return page;
  },

  createPage: (opts = {}) => {
    const state = get();
    const now = new Date().toISOString();
    const id = generateId("note");
    const kind: VaultItemKind = opts.kind ?? "NOTE";

    const parentPage = opts.parentPageId
      ? state.pages.find((p) => p.id === opts.parentPageId)
      : null;

    let ancestryPath = "/";
    if (opts.parentItemPageId) {
      const parentItem = state.pages.find((p) => p.id === opts.parentItemPageId);
      ancestryPath = parentItem
        ? `${parentItem.ancestryPath}${parentItem.id}/`
        : "/";
    } else if (parentPage) {
      ancestryPath = `${parentPage.ancestryPath}${parentPage.id}/`;
    } else if (opts.parentDatabaseId) {
      const db = state.databases.find((d) => d.id === opts.parentDatabaseId);
      if (db) ancestryPath = `/${db.hostPageId}/`;
    }

    const siblings = state.pages
      .filter(
        (p) =>
          p.parentPageId === (opts.parentPageId ?? null) &&
          p.parentDatabaseId === (opts.parentDatabaseId ?? null)
      )
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
    const lastRank = siblings[siblings.length - 1]?.sortOrder ?? null;

    let autoIdNumber: number | null = null;
    let updatedDatabases = state.databases;
    if (opts.parentDatabaseId) {
      const db = state.databases.find((d) => d.id === opts.parentDatabaseId);
      if (db) {
        autoIdNumber = db.autoIdCounter + 1;
        updatedDatabases = state.databases.map((d) =>
          d.id === db.id
            ? { ...d, autoIdCounter: autoIdNumber!, updatedAt: now }
            : d
        );
      }
    }

    const tpl = opts.templatePageId
      ? state.pages.find((p) => p.id === opts.templatePageId)
      : null;

    const defaultIcon =
      kind === "FOLDER"
        ? "📁"
        : kind === "CANVAS"
          ? "🎨"
          : kind === "COLLECTION"
            ? "🗓️"
            : "📝";

    const newPage: SamPage = {
      id,
      workspaceId: state.workspace.id,
      kind,
      aliases: opts.aliases ?? [],
      tags: opts.tags ?? [],
      teamspaceId:
        opts.teamspaceId !== undefined
          ? opts.teamspaceId
          : parentPage?.teamspaceId ?? null,
      parentPageId: opts.parentPageId ?? null,
      parentDatabaseId: opts.parentDatabaseId ?? null,
      parentItemPageId: opts.parentItemPageId ?? null,
      ancestryPath,
      sortOrder: rankBetween(lastRank, null),
      title:
        opts.title ??
        (tpl
          ? tpl.title.replace(/^Modelo:\s*/i, "")
          : kind === "FOLDER"
            ? "Nova Pasta"
            : "Nova Nota"),
      visibility: opts.visibility ?? "PRIVATE",
      iconType: tpl?.iconType ?? "EMOJI",
      iconValue: tpl?.iconValue ?? defaultIcon,
      coverType: tpl?.coverType ?? "NONE",
      coverValue: tpl?.coverValue ?? null,
      coverPositionY: 50,
      fontFamily: tpl?.fontFamily ?? "SANS",
      smallText: tpl?.smallText ?? false,
      fullWidth: kind === "CANVAS" || kind === "COLLECTION" ? true : (tpl?.fullWidth ?? false),
      isLocked: false,
      showBacklinks: kind === "NOTE",
      showTableOfContents: tpl?.showTableOfContents ?? false,
      isFavorite: false,
      isTemplate: false,
      autoIdNumber,
      isInTrash: false,
      ownerId: state.currentUserId,
      createdById: state.currentUserId,
      lastEditedById: state.currentUserId,
      createdAt: now,
      updatedAt: now,
    };

    let createdBlocks: SamBlock[] = [];
    if (kind === "NOTE") {
      if (tpl) {
        const tplBlocks = state.blocks.filter(
          (b) => b.pageId === tpl.id && !b.parentBlockId
        );
        createdBlocks = tplBlocks.map((tb) => ({
          ...tb,
          id: generateId("blk"),
          pageId: id,
          createdAt: now,
          updatedAt: now,
        }));
      } else {
        createdBlocks = [
          {
            id: generateId("blk"),
            pageId: id,
            parentBlockId: null,
            type: "PARAGRAPH",
            sortOrder: rankBetween(null, null),
            html: "",
            plainText: "",
            props: {},
            createdById: state.currentUserId,
            lastEditedById: state.currentUserId,
            createdAt: now,
            updatedAt: now,
          },
        ];
      }
    }

    const nextCellValues = { ...state.cellValues };
    if (opts.initialCells) {
      nextCellValues[id] = opts.initialCells;
    }

    set({
      databases: updatedDatabases,
      pages: [...state.pages, newPage],
      blocks: [...state.blocks, ...createdBlocks],
      cellValues: nextCellValues,
    });

    if (opts.navigate && kind !== "FOLDER") {
      get().openPageInTab(id, { inNewTab: true });
    }

    get().reindexPageForRag(id);
    get().persistToServer();
    return newPage;
  },

  updatePage: (pageId, patch) => {
    const now = new Date().toISOString();
    set((state) => ({
      pages: state.pages.map((p) =>
        p.id === pageId
          ? {
              ...p,
              ...patch,
              lastEditedById: state.currentUserId,
              updatedAt: now,
            }
          : p
      ),
      // Sincroniza título e ícone nas abas abertas
      panes: state.panes.map((pane) => ({
        ...pane,
        tabs: pane.tabs.map((tab) =>
          tab.kind === "PAGE" && tab.pageId === pageId
            ? {
                ...tab,
                title: patch.title !== undefined ? patch.title : tab.title,
                icon:
                  patch.iconValue !== undefined
                    ? (patch.iconValue ?? "📝")
                    : tab.icon,
              }
            : tab
        ),
      })),
    }));
    get().reindexPageForRag(pageId);
    get().persistToServer();
  },

  moveSidebarItem: (itemId, newParentPageId, beforeSiblingId = null) => {
    const state = get();
    const item = state.pages.find((p) => p.id === itemId && !p.isInTrash);
    if (!item) return false;
    if (newParentPageId === item.id) return false;

    let targetParent: SamPage | null = null;
    if (newParentPageId !== null) {
      targetParent =
        state.pages.find((p) => p.id === newParentPageId && !p.isInTrash) ??
        null;
      if (!targetParent) return false;

      // Impede ciclos (mover uma pasta para dentro de si mesma ou de qualquer subpasta filha)
      if (targetParent.ancestryPath.includes(`/${item.id}/`)) {
        return false;
      }
      let cursor: SamPage | undefined = targetParent;
      const visited = new Set<string>();
      while (cursor && !visited.has(cursor.id)) {
        if (cursor.id === item.id) return false;
        visited.add(cursor.id);
        cursor = cursor.parentPageId
          ? state.pages.find((x) => x.id === cursor!.parentPageId)
          : undefined;
      }
    }

    const itemIsFolder = item.kind === "FOLDER";
    const siblings = state.pages
      .filter(
        (p) =>
          !p.isInTrash &&
          !p.parentDatabaseId &&
          !p.isTemplate &&
          p.parentPageId === newParentPageId &&
          p.id !== item.id &&
          (p.kind === "FOLDER") === itemIsFolder
      )
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));

    const insertIdx = beforeSiblingId
      ? siblings.findIndex((s) => s.id === beforeSiblingId)
      : -1;
    const prevRank =
      insertIdx > 0
        ? siblings[insertIdx - 1].sortOrder
        : insertIdx < 0 && siblings.length > 0
          ? siblings[siblings.length - 1].sortOrder
          : null;
    const nextRank = insertIdx >= 0 ? siblings[insertIdx].sortOrder : null;

    let newSortOrder = rankBetween(prevRank, nextRank);
    // Se houver colisão ou empates legados de sortOrder no mesmo nível, renumera o grupo inteiro
    const hasOrderConflict =
      (prevRank !== null && compareSortOrder(newSortOrder, prevRank) <= 0) ||
      (nextRank !== null && compareSortOrder(newSortOrder, nextRank) >= 0);

    const normalizedRankMap = new Map<string, string>();
    if (hasOrderConflict) {
      const orderedIds = siblings.map((s) => s.id);
      const targetPos = insertIdx >= 0 ? insertIdx : orderedIds.length;
      orderedIds.splice(targetPos, 0, item.id);
      const freshRanks = rankSequence(orderedIds.length);
      orderedIds.forEach((id, idx) => normalizedRankMap.set(id, freshRanks[idx]));
      newSortOrder = normalizedRankMap.get(item.id) ?? newSortOrder;
    }

    const newAncestryPath = targetParent
      ? `${targetParent.ancestryPath}${targetParent.id}/`
      : "/";
    const oldSubtreePrefix = `${item.ancestryPath}${item.id}/`;
    const newSubtreePrefix = `${newAncestryPath}${item.id}/`;
    const now = new Date().toISOString();

    const updatedPages = state.pages.map((p) => {
      if (p.id === item.id) {
        return {
          ...p,
          parentPageId: newParentPageId,
          ancestryPath: newAncestryPath,
          sortOrder: newSortOrder,
          updatedAt: now,
        };
      }
      if (p.ancestryPath.startsWith(oldSubtreePrefix)) {
        return {
          ...p,
          ancestryPath:
            newSubtreePrefix + p.ancestryPath.slice(oldSubtreePrefix.length),
        };
      }
      const normRank = normalizedRankMap.get(p.id);
      if (normRank) {
        return { ...p, sortOrder: normRank };
      }
      return p;
    });

    const updatedChunks = state.ragChunks.map((c) => {
      if (c.pageId === item.id) {
        return { ...c, ancestryPath: newAncestryPath };
      }
      if (c.ancestryPath.startsWith(oldSubtreePrefix)) {
        return {
          ...c,
          ancestryPath:
            newSubtreePrefix + c.ancestryPath.slice(oldSubtreePrefix.length),
        };
      }
      return c;
    });

    set({
      pages: updatedPages,
      ragChunks: updatedChunks,
    });
    get().persistToServer();
    return true;
  },

  addPageAlias: (pageId, alias) => {
    const clean = alias.trim();
    if (!clean) return;
    const page = get().pages.find((p) => p.id === pageId);
    if (!page) return;
    const existing = page.aliases ?? [];
    if (existing.some((a) => a.toLowerCase() === clean.toLowerCase())) return;
    get().updatePage(pageId, { aliases: [...existing, clean] });
  },

  removePageAlias: (pageId, alias) => {
    const page = get().pages.find((p) => p.id === pageId);
    if (!page) return;
    get().updatePage(pageId, {
      aliases: (page.aliases ?? []).filter((a) => a !== alias),
    });
  },

  addPageTag: (pageId, tag) => {
    const clean = tag.replace(/^#+/, "").trim().toLowerCase();
    if (!clean) return;
    const page = get().pages.find((p) => p.id === pageId);
    if (!page) return;
    const existing = page.tags ?? [];
    if (existing.includes(clean)) return;
    get().updatePage(pageId, { tags: [...existing, clean] });
  },

  removePageTag: (pageId, tag) => {
    const page = get().pages.find((p) => p.id === pageId);
    if (!page) return;
    get().updatePage(pageId, {
      tags: (page.tags ?? []).filter((t) => t !== tag),
    });
  },

  linkUnlinkedMention: (sourceBlockId, targetPageId, matchedTerm) => {
    const state = get();
    const blk = state.blocks.find((b) => b.id === sourceBlockId);
    const targetPage = state.pages.find((p) => p.id === targetPageId);
    if (!blk || !targetPage || !matchedTerm) return;

    const escaped = matchedTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const boundaryRe = new RegExp(`(^|[^\\wÀ-ÿ])(${escaped})($|[^\\wÀ-ÿ])`, "i");
    const chipHtml = buildWikiHyperlinkHtml({
      pageId: targetPage.id,
      targetTitle: targetPage.title,
      displayText: matchedTerm,
      icon: targetPage.iconValue || "📝",
    });

    const baseHtml = blk.html || blk.plainText;
    if (typeof window !== "undefined" && typeof DOMParser !== "undefined") {
      const doc = new DOMParser().parseFromString(baseHtml, "text/html");
      const walker = document.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      let node: Node | null = walker.nextNode();
      let replaced = false;
      while (node && !replaced) {
        const parent = node.parentElement;
        if (
          parent?.closest(
            "a, code, pre, [data-wiki-page], [data-mention-page], [data-wiki-create]"
          )
        ) {
          node = walker.nextNode();
          continue;
        }
        const text = node.nodeValue ?? "";
        const m = text.match(boundaryRe);
        if (m && m.index !== undefined) {
          const lead = m[1] ?? "";
          const term = m[2] ?? matchedTerm;
          const startIdx = m.index + lead.length;
          const beforeText = text.slice(0, startIdx);
          const afterText = text.slice(startIdx + term.length);
          const frag = doc.createDocumentFragment();
          if (beforeText) frag.appendChild(doc.createTextNode(beforeText));
          const tpl = doc.createElement("template");
          tpl.innerHTML = chipHtml;
          frag.appendChild(tpl.content);
          if (afterText) frag.appendChild(doc.createTextNode(afterText));
          node.parentNode?.replaceChild(frag, node);
          replaced = true;
          break;
        }
        node = walker.nextNode();
      }
      if (replaced) {
        get().updateBlock(sourceBlockId, { html: doc.body.innerHTML });
      }
      return;
    }

    const nextHtml = baseHtml.replace(boundaryRe, `$1${chipHtml}$3`);
    if (nextHtml !== baseHtml) {
      get().updateBlock(sourceBlockId, { html: nextHtml });
    }
  },

  duplicatePage: (pageId) => {
    const state = get();
    const orig = state.pages.find((p) => p.id === pageId);
    if (!orig) return null;
    const now = new Date().toISOString();
    const newPageId = generateId("note");

    const copyPage: SamPage = {
      ...orig,
      id: newPageId,
      title: `${orig.title} (Cópia)`,
      sortOrder: rankBetween(orig.sortOrder, null),
      isFavorite: false,
      createdAt: now,
      updatedAt: now,
    };

    const origBlocks = state.blocks.filter((b) => b.pageId === pageId);
    const idMap = new Map<string, string>();
    origBlocks.forEach((b) => idMap.set(b.id, generateId("blk")));

    const clonedBlocks = origBlocks.map((b) => ({
      ...b,
      id: idMap.get(b.id)!,
      pageId: newPageId,
      parentBlockId: b.parentBlockId
        ? (idMap.get(b.parentBlockId) ?? null)
        : null,
      createdAt: now,
      updatedAt: now,
    }));

    const nextCells = { ...state.cellValues };
    if (state.cellValues[pageId]) {
      nextCells[newPageId] = structuredClone(state.cellValues[pageId]);
    }

    const nextCanvases = { ...(state.canvases ?? {}) };
    const nextGlossaries = { ...(state.glossaries ?? {}) };
    if (nextGlossaries[pageId]) {
      const srcG = nextGlossaries[pageId];
      nextGlossaries[newPageId] = {
        glossaryPageId: newPageId,
        description: srcG.description,
        accentColor: srcG.accentColor,
        entries: (srcG.entries ?? []).map((e) => ({
          ...structuredClone(e),
          id: generateId("gterm"),
          createdAt: now,
          updatedAt: now,
        })),
        updatedAt: now,
      };
    }
    if (nextCanvases[pageId]) {
      const srcBoard = nextCanvases[pageId];
      const nodeIdMap = new Map<string, string>();
      const clonedNodes = (srcBoard.nodes ?? []).map((n) => {
        const nid = generateId("cnode");
        nodeIdMap.set(n.id, nid);
        return { ...structuredClone(n), id: nid, canvasPageId: newPageId };
      });
      const clonedEdges = (srcBoard.edges ?? [])
        .filter((e) => nodeIdMap.has(e.fromNodeId) && nodeIdMap.has(e.toNodeId))
        .map((e) => ({
          ...structuredClone(e),
          id: generateId("cedge"),
          canvasPageId: newPageId,
          fromNodeId: nodeIdMap.get(e.fromNodeId)!,
          toNodeId: nodeIdMap.get(e.toNodeId)!,
        }));
      nextCanvases[newPageId] = {
        nodes: clonedNodes,
        edges: clonedEdges,
        viewport: srcBoard.viewport ? { ...srcBoard.viewport } : undefined,
      };
    }

    set({
      pages: [...state.pages, copyPage],
      blocks: [...state.blocks, ...clonedBlocks],
      cellValues: nextCells,
      canvases: nextCanvases,
      glossaries: nextGlossaries,
    });

    if (copyPage.kind !== "FOLDER") {
      get().openPageInTab(newPageId, { inNewTab: true });
    }
    get().reindexPageForRag(newPageId);
    get().persistToServer();
    return copyPage;
  },

  movePageToTrash: (pageId) => {
    const state = get();
    const target = state.pages.find((p) => p.id === pageId);
    if (!target) return;
    const now = new Date().toISOString();
    const batchId = generateId("trash");
    const subtreePrefix = `${target.ancestryPath}${target.id}/`;

    const affectedIds = new Set(
      state.pages
        .filter(
          (p) => p.id === pageId || p.ancestryPath.startsWith(subtreePrefix)
        )
        .map((p) => p.id)
    );

    const updatedPages = state.pages.map((p) =>
      affectedIds.has(p.id)
        ? {
            ...p,
            isInTrash: true,
            trashedAt: now,
            trashedById: state.currentUserId,
            trashBatchId: p.isInTrash ? p.trashBatchId : batchId,
          }
        : p
    );

    const fallbackNote = updatedPages.find(
      (p) => !p.isInTrash && p.kind !== "FOLDER" && !p.parentDatabaseId
    );

    const cleanedPanes = state.panes.map((pane) => {
      const kept = pane.tabs.filter(
        (t) => !(t.kind === "PAGE" && t.pageId && affectedIds.has(t.pageId))
      );
      if (kept.length === 0 && fallbackNote) {
        const fbTab: SamOpenTab = {
          id: generateId("tab"),
          kind: "PAGE",
          pageId: fallbackNote.id,
          title: fallbackNote.title,
          icon: fallbackNote.iconValue ?? "📝",
          pinned: false,
        };
        return { ...pane, tabs: [fbTab], activeTabId: fbTab.id };
      }
      const nextActive = kept.some((t) => t.id === pane.activeTabId)
        ? pane.activeTabId
        : (kept[0]?.id ?? "");
      return { ...pane, tabs: kept, activeTabId: nextActive };
    });

    set({
      pages: updatedPages,
      panes: cleanedPanes,
      ragChunks: state.ragChunks.filter((c) => !affectedIds.has(c.pageId)),
      activePageId: deriveActivePageFromPanes(
        cleanedPanes,
        state.focusedPaneId,
        updatedPages
      ),
      sidePeekPageId:
        state.sidePeekPageId && affectedIds.has(state.sidePeekPageId)
          ? null
          : state.sidePeekPageId,
    });
    get().persistToServer();
  },

  restorePageFromTrash: (pageId) => {
    const state = get();
    const target = state.pages.find((p) => p.id === pageId);
    if (!target) return;

    const batchId = target.trashBatchId;
    const restoredIds: string[] = [];

    const restoredPages = state.pages.map((p) => {
      if (p.id === pageId || (batchId && p.trashBatchId === batchId)) {
        restoredIds.push(p.id);
        const parentExists =
          !p.parentPageId ||
          state.pages.some(
            (x) =>
              x.id === p.parentPageId &&
              (!x.isInTrash || x.id === pageId || x.trashBatchId === batchId)
          );
        return {
          ...p,
          parentPageId: parentExists ? p.parentPageId : null,
          ancestryPath: parentExists ? p.ancestryPath : "/",
          isInTrash: false,
          trashedAt: null,
          trashedById: null,
          trashBatchId: null,
        };
      }
      return p;
    });

    // Reconstrói `ancestryPath` de toda a subárvore dos itens restaurados para evitar caminhos órfãos
    const pageById = new Map(restoredPages.map((p) => [p.id, p]));
    const computeAncestry = (id: string, visiting = new Set<string>()): string => {
      const node = pageById.get(id);
      if (!node || !node.parentPageId || visiting.has(id)) return "/";
      const parent = pageById.get(node.parentPageId);
      if (!parent) return "/";
      visiting.add(id);
      return `${computeAncestry(parent.id, visiting)}${parent.id}/`;
    };
    const updatedPages = restoredPages.map((p) => {
      if (!p.parentPageId) return p.ancestryPath === "/" ? p : { ...p, ancestryPath: "/" };
      const expected = computeAncestry(p.id);
      return expected !== p.ancestryPath ? { ...p, ancestryPath: expected } : p;
    });

    set({ pages: updatedPages });
    restoredIds.forEach((id) => get().reindexPageForRag(id));
    get().persistToServer();
  },

  permanentlyDeletePage: (pageId) => {
    const state = get();
    const target = state.pages.find((p) => p.id === pageId);
    if (!target) return;
    const subtreePrefix = `${target.ancestryPath}${target.id}/`;
    const purgeIds = new Set(
      state.pages
        .filter(
          (p) => p.id === pageId || p.ancestryPath.startsWith(subtreePrefix)
        )
        .map((p) => p.id)
    );

    const nextCells = { ...state.cellValues };
    const nextCanvases = { ...(state.canvases ?? {}) };
    const nextGlossaries = { ...(state.glossaries ?? {}) };
    purgeIds.forEach((id) => {
      delete nextCells[id];
      delete nextCanvases[id];
      delete nextGlossaries[id];
    });

    const remainingPages = state.pages.filter((p) => !purgeIds.has(p.id));
    const cleanedPanes = state.panes.map((pane) => {
      const kept = pane.tabs.filter(
        (t) => !(t.kind === "PAGE" && t.pageId && purgeIds.has(t.pageId))
      );
      if (kept.length === pane.tabs.length) return pane;
      const nextActive = kept.some((t) => t.id === pane.activeTabId)
        ? pane.activeTabId
        : (kept[0]?.id ?? "");
      return { ...pane, tabs: kept, activeTabId: nextActive };
    });

    set({
      pages: remainingPages,
      panes: cleanedPanes,
      activePageId: deriveActivePageFromPanes(
        cleanedPanes,
        state.focusedPaneId,
        remainingPages
      ),
      sidePeekPageId:
        state.sidePeekPageId && purgeIds.has(state.sidePeekPageId)
          ? null
          : state.sidePeekPageId,
      blocks: state.blocks.filter((b) => !purgeIds.has(b.pageId)),
      cellValues: nextCells,
      canvases: nextCanvases,
      glossaries: nextGlossaries,
      comments: state.comments.filter((c) => !purgeIds.has(c.pageId)),
      versions: state.versions.filter((v) => !purgeIds.has(v.pageId)),
      reminders: state.reminders.filter((r) => !purgeIds.has(r.pageId)),
      ragChunks: state.ragChunks.filter((c) => !purgeIds.has(c.pageId)),
    });
    get().persistToServer();
  },

  emptyTrash: () => {
    const state = get();
    const purgeIds = new Set(
      state.pages.filter((p) => p.isInTrash).map((p) => p.id)
    );
    if (purgeIds.size === 0) return;

    const nextCells = { ...state.cellValues };
    const nextCanvases = { ...(state.canvases ?? {}) };
    const nextGlossaries = { ...(state.glossaries ?? {}) };
    purgeIds.forEach((id) => {
      delete nextCells[id];
      delete nextCanvases[id];
      delete nextGlossaries[id];
    });

    const remainingPages = state.pages.filter((p) => !purgeIds.has(p.id));
    const cleanedPanes = state.panes.map((pane) => {
      const kept = pane.tabs.filter(
        (t) => !(t.kind === "PAGE" && t.pageId && purgeIds.has(t.pageId))
      );
      if (kept.length === pane.tabs.length) return pane;
      const nextActive = kept.some((t) => t.id === pane.activeTabId)
        ? pane.activeTabId
        : (kept[0]?.id ?? "");
      return { ...pane, tabs: kept, activeTabId: nextActive };
    });

    set({
      pages: remainingPages,
      panes: cleanedPanes,
      activePageId: deriveActivePageFromPanes(
        cleanedPanes,
        state.focusedPaneId,
        remainingPages
      ),
      sidePeekPageId:
        state.sidePeekPageId && purgeIds.has(state.sidePeekPageId)
          ? null
          : state.sidePeekPageId,
      blocks: state.blocks.filter((b) => !purgeIds.has(b.pageId)),
      cellValues: nextCells,
      canvases: nextCanvases,
      glossaries: nextGlossaries,
      comments: state.comments.filter((c) => !purgeIds.has(c.pageId)),
      versions: state.versions.filter((v) => !purgeIds.has(v.pageId)),
      reminders: state.reminders.filter((r) => !purgeIds.has(r.pageId)),
      ragChunks: state.ragChunks.filter((c) => !purgeIds.has(c.pageId)),
    });
    get().persistToServer();
  },

  createPageVersion: (pageId, reason = "MANUAL_CHECKPOINT") => {
    const state = get();
    const page = state.pages.find((p) => p.id === pageId);
    if (!page) return;
    const pageVersions = state.versions.filter((v) => v.pageId === pageId);
    const otherVersions = state.versions.filter((v) => v.pageId !== pageId);
    const nextNum =
      pageVersions.reduce((m, v) => Math.max(m, v.versionNumber), 0) + 1;

    const version: SamPageVersion = {
      id: generateId("ver"),
      pageId,
      versionNumber: nextNum,
      title: page.title,
      blocksSnapshot: structuredClone(
        state.blocks.filter((b) => b.pageId === pageId)
      ),
      reason,
      authorId: state.currentUserId,
      createdAt: new Date().toISOString(),
    };

    // Mantém no máximo 20 versões por nota para não estourar o limite de 1 MiB do Firestore
    const cappedPageVersions = [version, ...pageVersions].slice(0, 20);
    set({ versions: [...cappedPageVersions, ...otherVersions] });
    get().persistToServer();
  },

  restorePageVersion: (pageId, versionId) => {
    const state = get();
    const hostPage = state.pages.find((p) => p.id === pageId);
    if (!hostPage || hostPage.isLocked) return;
    const ver = state.versions.find(
      (v) => v.id === versionId && v.pageId === pageId
    );
    if (!ver) return;

    get().createPageVersion(pageId, "PRE_RESTORE");
    const now = new Date().toISOString();
    const otherBlocks = get().blocks.filter((b) => b.pageId !== pageId);
    const restoredBlocks = structuredClone(ver.blocksSnapshot).map((b) => ({
      ...b,
      updatedAt: now,
    }));

    set((s) => ({
      pages: s.pages.map((p) =>
        p.id === pageId ? { ...p, title: ver.title, updatedAt: now } : p
      ),
      blocks: [...otherBlocks, ...restoredBlocks],
    }));

    samYjsCollab.syncBlocksToYjs(pageId, restoredBlocks);
    get().reindexPageForRag(pageId);
    get().persistToServer();
  },

  importBlocksIntoNewPage: (
    title,
    importedBlocks,
    parentPageId = null,
    opts
  ) => {
    const page = get().createPage({
      title,
      parentPageId,
      navigate: opts?.navigate ?? true,
    });
    const fixedBlocks = importedBlocks.map((b) => ({
      ...b,
      pageId: page.id,
    }));
    set((s) => ({
      blocks: [
        ...s.blocks.filter((b) => b.pageId !== page.id),
        ...(fixedBlocks.length > 0
          ? fixedBlocks
          : s.blocks.filter((b) => b.pageId === page.id)),
      ],
    }));
    get().reindexPageForRag(page.id);
    get().persistToServer();
    return page;
  },

  importCsvAsDatabase: ({ title, parentPageId = null, columns, rows }) => {
    const hostPage = get().createPage({
      title: title || "Planilha Importada",
      parentPageId,
      navigate: true,
    });
    const db = get().createDatabase({
      hostPageId: hostPage.id,
      displayMode: "FULL_PAGE",
      name: title || "Planilha Importada",
    });

    // Remove propriedades de exemplo extras (mantendo apenas TITLE)
    const initialProps = get().properties.filter((p) => p.databaseId === db.id);
    for (const p of initialProps) {
      if (p.type !== "TITLE") {
        get().deleteDatabaseProperty(p.id);
      }
    }

    // Cria as propriedades reais inferidas do CSV (pulando a coluna 0 que vira TITLE)
    const propByColIdx = new Map<number, SamDatabaseProperty>();
    const optionIdByColAndName = new Map<string, string>();
    const COLORS: SamColorToken[] = [
      "cobalt",
      "teal",
      "emerald",
      "amber",
      "violet",
      "orange",
      "crimson",
    ];

    columns.forEach((col, colIdx) => {
      if (colIdx === 0) return;
      const createdProp = get().addDatabaseProperty({
        databaseId: db.id,
        name: col.name || `Coluna ${colIdx + 1}`,
        type: col.type,
      });
      propByColIdx.set(colIdx, createdProp);
      if ((col.type === "SELECT" || col.type === "MULTI_SELECT") && col.options?.length) {
        col.options.forEach((optName, oIdx) => {
          const oid = get().addPropertyOption(
            createdProp.id,
            optName,
            COLORS[oIdx % COLORS.length]
          );
          optionIdByColAndName.set(`${colIdx}::${optName.toLowerCase()}`, oid);
        });
      }
    });

    // Insere as linhas como itens reais do Banco de Dados
    rows.slice(0, 500).forEach((row) => {
      const initialCells: Record<string, SamCellValue> = {};
      for (const [colIdxStr, rawCell] of Object.entries(row.cells)) {
        const colIdx = Number(colIdxStr);
        const prop = propByColIdx.get(colIdx);
        if (!prop) continue;
        if (prop.type === "SELECT" && rawCell.text) {
          const oid = optionIdByColAndName.get(
            `${colIdx}::${rawCell.text.trim().toLowerCase()}`
          );
          if (oid) initialCells[prop.id] = { optionId: oid };
        } else {
          initialCells[prop.id] = rawCell;
        }
      }
      get().createPage({
        title: row.title || "Item",
        parentPageId: hostPage.id,
        parentDatabaseId: db.id,
        navigate: false,
        initialCells,
      });
    });

    get().openPageInTab(hostPage.id, { inNewTab: false });
    get().persistToServer();
    return hostPage;
  },

  restoreVaultFromBackup: ({ snapshot, vaultName, mode }) => {
    const state = get();
    const now = new Date().toISOString();

    if (mode === "MERGE_ACTIVE") {
      const targetVaultId = state.activeVaultId;
      const rootFolderId = generateId("folder");
      const rootTitle = vaultName || snapshot.workspace?.name || "Importado";
      const rootFolder: SamPage = {
        id: rootFolderId,
        workspaceId: targetVaultId,
        kind: "FOLDER",
        teamspaceId: null,
        parentPageId: null,
        parentDatabaseId: null,
        parentItemPageId: null,
        ancestryPath: "/",
        sortOrder: `z${Date.now().toString(36)}`,
        title: rootTitle,
        visibility: "WORKSPACE",
        iconType: "LUCIDE",
        iconValue: "folder",
        coverType: "NONE",
        coverValue: null,
        coverPositionY: 50,
        fontFamily: "SANS",
        smallText: false,
        fullWidth: false,
        isLocked: false,
        showBacklinks: false,
        showTableOfContents: false,
        isFavorite: false,
        isTemplate: false,
        isInTrash: false,
        ownerId: state.currentUserId,
        createdById: state.currentUserId,
        lastEditedById: state.currentUserId,
        createdAt: now,
        updatedAt: now,
      };

      const mergedPages: SamPage[] = [
        ...state.pages,
        rootFolder,
        ...(snapshot.pages ?? []).map((p) => ({
          ...p,
          workspaceId: targetVaultId,
          parentPageId: p.parentPageId ?? rootFolderId,
          ancestryPath:
            p.ancestryPath === "/"
              ? `/${rootFolderId}/`
              : `/${rootFolderId}${p.ancestryPath}`,
        })),
      ];
      const mergedBlocks = [...state.blocks, ...(snapshot.blocks ?? [])];
      const mergedDbs = [
        ...state.databases,
        ...(snapshot.databases ?? []).map((d) => ({
          ...d,
          workspaceId: targetVaultId,
        })),
      ];
      const mergedProps = [...state.properties, ...(snapshot.properties ?? [])];
      const mergedViews = [...state.views, ...(snapshot.views ?? [])];
      const mergedCells = { ...state.cellValues, ...(snapshot.cellValues ?? {}) };
      const mergedCanvases = {
        ...(state.canvases ?? {}),
        ...(snapshot.canvases ?? {}),
      };
      const mergedGlossaries = {
        ...(state.glossaries ?? {}),
        ...(snapshot.glossaries ?? {}),
      };
      const mergedRag = [
        ...state.ragChunks,
        ...(snapshot.ragChunks ?? []).map((c) => ({
          ...c,
          workspaceId: targetVaultId,
          ancestryPath:
            c.ancestryPath === "/"
              ? `/${rootFolderId}/`
              : `/${rootFolderId}${c.ancestryPath}`,
        })),
      ];

      set({
        pages: mergedPages,
        blocks: mergedBlocks,
        databases: mergedDbs,
        properties: mergedProps,
        views: mergedViews,
        cellValues: mergedCells,
        canvases: mergedCanvases,
        glossaries: mergedGlossaries,
        ragChunks: mergedRag,
      });

      const firstImported = (snapshot.pages ?? []).find(
        (p) => !p.isInTrash && p.kind !== "FOLDER" && !p.parentDatabaseId
      );
      if (firstImported) {
        get().openPageInTab(firstImported.id, { inNewTab: false });
      }
      get().persistToServer();
      get().showToast(`Importado para a pasta "${rootTitle}" no cofre atual!`);
      return;
    }

    if (mode === "REPLACE_ACTIVE") {
      const targetId = state.activeVaultId;
      const normalized: SamWorkspaceSnapshot = {
        ...snapshot,
        workspace: {
          ...snapshot.workspace,
          id: targetId,
          name: vaultName || snapshot.workspace?.name || state.workspace.name,
        },
        pages: (snapshot.pages ?? []).map((p) => ({ ...p, workspaceId: targetId })),
        databases: (snapshot.databases ?? []).map((d) => ({ ...d, workspaceId: targetId })),
        ragChunks: (snapshot.ragChunks ?? []).map((c) => ({ ...c, workspaceId: targetId })),
      };
      const nextSnapshots = {
        ...state.vaultSnapshots,
        [targetId]: normalized,
      };
      withHistoryPaused(() => {
        rawSet({
          ...hydrateVaultFields(normalized),
          vaultSnapshots: nextSnapshots,
        });
      });
      get().persistToServer();
      get().showToast("Cofre restaurado a partir do backup!");
      return;
    }

    const incomingId = snapshot.workspace?.id;
    const newVaultId =
      incomingId && !state.vaultSnapshots[incomingId] && incomingId !== state.activeVaultId
        ? incomingId
        : generateId("vault");
    const finalName = vaultName || `${snapshot.workspace?.name || "Cofre"} (Backup)`;
    const normalized: SamWorkspaceSnapshot = {
      ...snapshot,
      workspace: {
        ...snapshot.workspace,
        id: newVaultId,
        name: finalName,
        slug: finalName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || newVaultId,
      },
      pages: (snapshot.pages ?? []).map((p) => ({ ...p, workspaceId: newVaultId })),
      databases: (snapshot.databases ?? []).map((d) => ({ ...d, workspaceId: newVaultId })),
      ragChunks: (snapshot.ragChunks ?? []).map((c) => ({ ...c, workspaceId: newVaultId })),
    };
    const meta: SamVaultMeta = {
      id: newVaultId,
      name: finalName,
      icon: "book",
      description: "Restaurado de backup .zip",
      accentColor: "#A82D26",
      createdAt: now,
    };
    const currentSnap = extractSnapshotFromStore(state);
    const nextSnapshots = {
      ...state.vaultSnapshots,
      [state.activeVaultId]: currentSnap,
      [newVaultId]: normalized,
    };
    withHistoryPaused(() => {
      rawSet({
        ...hydrateVaultFields(normalized),
        activeVaultId: newVaultId,
        vaultsMeta: [...state.vaultsMeta, meta],
        vaultSnapshots: nextSnapshots,
      });
    });
    get().persistToServer();
    get().showToast(`Backup importado como novo cofre "${finalName}"!`);
  },

  replacePageBlocksWithParsed: (pageId, newBlocks) => {
    const state = get();
    const fixed =
      newBlocks.length > 0
        ? newBlocks.map((b) => ({ ...b, pageId }))
        : [
            {
              id: generateId("blk"),
              pageId,
              parentBlockId: null,
              type: "PARAGRAPH" as const,
              sortOrder: "a0",
              html: "",
              plainText: "",
              props: {},
              createdById: state.currentUserId,
              lastEditedById: state.currentUserId,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ];

    set((s) => ({
      blocks: [...s.blocks.filter((b) => b.pageId !== pageId), ...fixed],
    }));
    samYjsCollab.syncBlocksToYjs(pageId, fixed);
    get().reindexPageForRag(pageId);
    get().persistToServer();
  },

  // ==========================================================================
  // CANVAS (QUADRO BRANCO INFINITO)
  // ==========================================================================
  addCanvasNode: (canvasPageId, partial) => {
    const state = get();
    const board = state.canvases?.[canvasPageId] ?? {
      nodes: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
    };

    const newNode: SamCanvasNode = {
      id: generateId("cnode"),
      canvasPageId,
      type: partial.type,
      x: partial.x ?? 120 + (board.nodes.length % 4) * 55,
      y: partial.y ?? 100 + (board.nodes.length % 4) * 45,
      width:
        partial.width ??
        (partial.type === "PDF_CARD"
          ? 300
          : partial.type === "GROUP_CARD"
            ? 420
            : 255),
      height:
        partial.height ??
        (partial.type === "PDF_CARD"
          ? 230
          : partial.type === "GROUP_CARD"
            ? 280
            : 150),
      color: partial.color ?? "default",
      hasHeader: partial.hasHeader,
      fontSize: partial.fontSize,
      zIndex: partial.zIndex,
      title:
        partial.title !== undefined
          ? partial.title
          : partial.type === "TEXT_CARD"
            ? ""
            : partial.type === "GROUP_CARD"
              ? "Grupo"
              : partial.type === "WEBSITE_CARD"
                ? "Link Externo"
                : partial.type === "PDF_CARD"
                  ? "Documento PDF"
                  : "Imagem",
      text: partial.text ?? "",
      linkedPageId: partial.linkedPageId ?? null,
      url: partial.url ?? "",
    };

    const nextNodes =
      partial.type === "GROUP_CARD"
        ? [newNode, ...board.nodes]
        : [...board.nodes, newNode];

    set({
      canvases: {
        ...(state.canvases ?? {}),
        [canvasPageId]: {
          ...board,
          nodes: nextNodes,
        },
      },
    });
    get().reindexPageForRag(canvasPageId);
    get().persistToServer();
    return newNode;
  },

  updateCanvasNode: (canvasPageId, nodeId, patch) => {
    const state = get();
    const board = state.canvases?.[canvasPageId];
    if (!board) return;

    set({
      canvases: {
        ...(state.canvases ?? {}),
        [canvasPageId]: {
          ...board,
          nodes: board.nodes.map((n) =>
            n.id === nodeId ? { ...n, ...patch } : n
          ),
        },
      },
    });
    get().reindexPageForRag(canvasPageId);
    get().persistToServer();
  },

  updateCanvasNodesBatch: (canvasPageId, updates) => {
    if (updates.length === 0) return;
    const state = get();
    const board = state.canvases?.[canvasPageId];
    if (!board) return;
    const map = new Map(updates.map((u) => [u.id, u.patch]));

    set({
      canvases: {
        ...(state.canvases ?? {}),
        [canvasPageId]: {
          ...board,
          nodes: board.nodes.map((n) => {
            const patch = map.get(n.id);
            return patch ? { ...n, ...patch } : n;
          }),
        },
      },
    });
    get().persistToServer();
  },

  deleteCanvasNode: (canvasPageId, nodeId) => {
    get().deleteCanvasNodes(canvasPageId, [nodeId]);
  },

  deleteCanvasNodes: (canvasPageId, nodeIds) => {
    if (nodeIds.length === 0) return;
    const state = get();
    const board = state.canvases?.[canvasPageId];
    if (!board) return;
    const idSet = new Set(nodeIds);
    const removedPdfNodeIds = board.nodes
      .filter((n) => idSet.has(n.id) && n.type === "PDF_CARD")
      .map((n) => n.id);

    if (removedPdfNodeIds.length > 0 && typeof window !== "undefined") {
      const vaultId = state.activeVaultId;
      void import("@/lib/ai/rag/pdf-rag-indexer")
        .then(({ removePdfIndexForBlock }) => {
          removedPdfNodeIds.forEach((id) => {
            void removePdfIndexForBlock(vaultId, id);
          });
        })
        .catch(() => {});
    }

    set({
      canvases: {
        ...(state.canvases ?? {}),
        [canvasPageId]: {
          ...board,
          nodes: board.nodes.filter((n) => !idSet.has(n.id)),
          edges: board.edges.filter(
            (e) => !idSet.has(e.fromNodeId) && !idSet.has(e.toNodeId)
          ),
        },
      },
    });
    get().reindexPageForRag(canvasPageId);
    get().persistToServer();
  },

  addCanvasEdge: (
    canvasPageId,
    fromNodeId,
    toNodeId,
    color = "default",
    label = "",
    fromSide,
    toSide
  ) => {
    if (fromNodeId === toNodeId) return;
    const state = get();
    const board = state.canvases?.[canvasPageId];
    if (!board) return;
    if (
      board.edges.some(
        (e) => e.fromNodeId === fromNodeId && e.toNodeId === toNodeId
      )
    ) {
      return;
    }

    const edge: SamCanvasEdge = {
      id: generateId("cedge"),
      canvasPageId,
      fromNodeId,
      toNodeId,
      fromSide,
      toSide,
      color,
      label,
    };

    set({
      canvases: {
        ...(state.canvases ?? {}),
        [canvasPageId]: {
          ...board,
          edges: [...board.edges, edge],
        },
      },
    });
    get().persistToServer();
  },

  updateCanvasEdge: (canvasPageId, edgeId, patch) => {
    const state = get();
    const board = state.canvases?.[canvasPageId];
    if (!board) return;

    set({
      canvases: {
        ...(state.canvases ?? {}),
        [canvasPageId]: {
          ...board,
          edges: board.edges.map((e) =>
            e.id === edgeId ? { ...e, ...patch } : e
          ),
        },
      },
    });
    get().persistToServer();
  },

  deleteCanvasEdge: (canvasPageId, edgeId) => {
    const state = get();
    const board = state.canvases?.[canvasPageId];
    if (!board) return;

    set({
      canvases: {
        ...(state.canvases ?? {}),
        [canvasPageId]: {
          ...board,
          edges: board.edges.filter((e) => e.id !== edgeId),
        },
      },
    });
    get().persistToServer();
  },

  setCanvasViewport: (canvasPageId, viewport) => {
    const state = get();
    const board = state.canvases?.[canvasPageId] ?? {
      nodes: [],
      edges: [],
      viewport,
    };
    withHistoryPaused(() => {
      rawSet({
        canvases: {
          ...(state.canvases ?? {}),
          [canvasPageId]: {
            ...board,
            viewport,
          },
        },
      });
    });
    get().persistToServer();
  },

  // ==========================================================================
  // GLOSSÁRIOS PERSONALIZADOS
  // ==========================================================================
  updateGlossaryMeta: (glossaryPageId, patch) => {
    const now = new Date().toISOString();
    set((s) => {
      const cur = s.glossaries?.[glossaryPageId] ?? {
        glossaryPageId,
        description: "",
        accentColor: "violet" as CanvasColorKey,
        entries: [],
        updatedAt: now,
      };
      return {
        glossaries: {
          ...(s.glossaries ?? {}),
          [glossaryPageId]: { ...cur, ...patch, updatedAt: now },
        },
        pages: s.pages.map((p) =>
          p.id === glossaryPageId ? { ...p, updatedAt: now } : p
        ),
      };
    });
    get().reindexPageForRag(glossaryPageId);
    get().persistToServer();
  },

  addGlossaryEntry: (glossaryPageId, entryInput) => {
    const term = entryInput.term.trim();
    const definition = entryInput.definition.trim();
    if (!term || !definition) return null;
    const now = new Date().toISOString();
    const created: SamGlossaryEntry = {
      id: generateId("gterm"),
      term,
      definition,
      aliases: (entryInput.aliases ?? []).map((a) => a.trim()).filter(Boolean),
      category: entryInput.category?.trim() || undefined,
      color: entryInput.color,
      caseSensitive: Boolean(entryInput.caseSensitive),
      createdAt: now,
      updatedAt: now,
    };
    set((s) => {
      const cur = s.glossaries?.[glossaryPageId] ?? {
        glossaryPageId,
        description: "",
        accentColor: "violet" as CanvasColorKey,
        entries: [],
        updatedAt: now,
      };
      return {
        glossaries: {
          ...(s.glossaries ?? {}),
          [glossaryPageId]: {
            ...cur,
            entries: [...cur.entries, created],
            updatedAt: now,
          },
        },
        pages: s.pages.map((p) =>
          p.id === glossaryPageId ? { ...p, updatedAt: now } : p
        ),
      };
    });
    get().reindexPageForRag(glossaryPageId);
    get().persistToServer();
    return created;
  },

  updateGlossaryEntry: (glossaryPageId, entryId, patch) => {
    const now = new Date().toISOString();
    set((s) => {
      const cur = s.glossaries?.[glossaryPageId];
      if (!cur) return {};
      return {
        glossaries: {
          ...(s.glossaries ?? {}),
          [glossaryPageId]: {
            ...cur,
            entries: cur.entries.map((e) =>
              e.id === entryId
                ? {
                    ...e,
                    ...patch,
                    term:
                      patch.term !== undefined ? patch.term.trim() : e.term,
                    definition:
                      patch.definition !== undefined
                        ? patch.definition.trim()
                        : e.definition,
                    aliases:
                      patch.aliases !== undefined
                        ? patch.aliases.map((a) => a.trim()).filter(Boolean)
                        : e.aliases,
                    category:
                      patch.category !== undefined
                        ? patch.category.trim() || undefined
                        : e.category,
                    updatedAt: now,
                  }
                : e
            ),
            updatedAt: now,
          },
        },
        pages: s.pages.map((p) =>
          p.id === glossaryPageId ? { ...p, updatedAt: now } : p
        ),
      };
    });
    const prevRag = ragReindexTimers.get(glossaryPageId);
    if (prevRag) clearTimeout(prevRag);
    ragReindexTimers.set(
      glossaryPageId,
      setTimeout(() => {
        ragReindexTimers.delete(glossaryPageId);
        get().reindexPageForRag(glossaryPageId);
      }, 400)
    );
    get().persistToServer();
  },

  deleteGlossaryEntry: (glossaryPageId, entryId) => {
    const now = new Date().toISOString();
    set((s) => {
      const cur = s.glossaries?.[glossaryPageId];
      if (!cur) return {};
      return {
        glossaries: {
          ...(s.glossaries ?? {}),
          [glossaryPageId]: {
            ...cur,
            entries: cur.entries.filter((e) => e.id !== entryId),
            updatedAt: now,
          },
        },
        pages: s.pages.map((p) =>
          p.id === glossaryPageId ? { ...p, updatedAt: now } : p
        ),
      };
    });
    get().reindexPageForRag(glossaryPageId);
    get().persistToServer();
  },

  importGlossaryEntries: (glossaryPageId, rawEntries) => {
    const now = new Date().toISOString();
    let added = 0;
    set((s) => {
      const cur = s.glossaries?.[glossaryPageId] ?? {
        glossaryPageId,
        description: "",
        accentColor: "violet" as CanvasColorKey,
        entries: [],
        updatedAt: now,
      };
      const existingByLower = new Set(
        cur.entries.map((e) => e.term.trim().toLowerCase())
      );
      const nextEntries = [...cur.entries];
      for (const item of rawEntries) {
        const term = item.term.trim();
        const definition = item.definition.trim();
        if (!term || !definition) continue;
        const key = term.toLowerCase();
        if (existingByLower.has(key)) continue;
        existingByLower.add(key);
        nextEntries.push({
          id: generateId("gterm"),
          term,
          definition,
          aliases: (item.aliases ?? []).map((a) => a.trim()).filter(Boolean),
          category: item.category?.trim() || undefined,
          color: item.color,
          caseSensitive: Boolean(item.caseSensitive),
          createdAt: now,
          updatedAt: now,
        });
        added++;
      }
      if (added === 0) return {};
      return {
        glossaries: {
          ...(s.glossaries ?? {}),
          [glossaryPageId]: { ...cur, entries: nextEntries, updatedAt: now },
        },
        pages: s.pages.map((p) =>
          p.id === glossaryPageId ? { ...p, updatedAt: now } : p
        ),
      };
    });
    if (added > 0) {
      get().reindexPageForRag(glossaryPageId);
      get().persistToServer();
    }
    return added;
  },

  // ==========================================================================
  // EDITOR DE BLOCOS
  // ==========================================================================
  addBlock: (
    pageId,
    afterBlockId,
    type = "PARAGRAPH",
    initialProps = {},
    parentBlockId = null,
    initialHtml = ""
  ) => {
    const state = get();
    const now = new Date().toISOString();
    const afterBlk = afterBlockId
      ? state.blocks.find((b) => b.id === afterBlockId)
      : null;
    const effectiveParent =
      parentBlockId !== null
        ? parentBlockId
        : (afterBlk?.parentBlockId ?? null);

    const siblings = state.blocks
      .filter(
        (b) => b.pageId === pageId && b.parentBlockId === effectiveParent
      )
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));

    let sortOrder: string;
    if (afterBlk) {
      const idx = siblings.findIndex((s) => s.id === afterBlk.id);
      const nextSib = idx >= 0 ? siblings[idx + 1] : null;
      sortOrder = rankBetween(afterBlk.sortOrder, nextSib?.sortOrder ?? null);
    } else {
      const last = siblings[siblings.length - 1];
      sortOrder = rankBetween(last?.sortOrder ?? null, null);
    }

    const defaultProps: SamBlockPropsBag = { ...initialProps };
    if (type === "CALLOUT" && !defaultProps.iconValue) {
      defaultProps.iconType = "EMOJI";
      defaultProps.iconValue = "💡";
      defaultProps.accentColor = "cobalt";
    } else if (type === "CODE_BLOCK" && !defaultProps.language) {
      defaultProps.language = "plaintext";
      defaultProps.wrapLines = true;
    } else if (type === "SIMPLE_TABLE" && !defaultProps.tableRows) {
      defaultProps.hasHeaderRow = true;
      defaultProps.tableRows = [
        ["Coluna 1", "Coluna 2", "Coluna 3"],
        ["", "", ""],
        ["", "", ""],
      ];
    } else if (type === "EQUATION_BLOCK" && !defaultProps.latex) {
      defaultProps.latex = "a^2 + b^2 = c^2";
    } else if (
      (type === "TOGGLE" || type.startsWith("TOGGLE_HEADING_")) &&
      defaultProps.open === undefined
    ) {
      defaultProps.open = true;
    }

    if (type === "COLUMN_LIST") {
      const colListId = generateId("blk");
      const col1Id = generateId("blk");
      const col2Id = generateId("blk");
      const cRanks = rankSequence(2);
      const colListBlock: SamBlock = {
        id: colListId,
        pageId,
        parentBlockId: effectiveParent,
        type: "COLUMN_LIST",
        sortOrder,
        html: "",
        plainText: "",
        props: {},
        createdById: state.currentUserId,
        lastEditedById: state.currentUserId,
        createdAt: now,
        updatedAt: now,
      };
      const col1: SamBlock = {
        id: col1Id,
        pageId,
        parentBlockId: colListId,
        type: "COLUMN",
        sortOrder: cRanks[0],
        html: "",
        plainText: "",
        props: { widthRatio: 0.5 },
        createdById: state.currentUserId,
        lastEditedById: state.currentUserId,
        createdAt: now,
        updatedAt: now,
      };
      const col2: SamBlock = {
        id: col2Id,
        pageId,
        parentBlockId: colListId,
        type: "COLUMN",
        sortOrder: cRanks[1],
        html: "",
        plainText: "",
        props: { widthRatio: 0.5 },
        createdById: state.currentUserId,
        lastEditedById: state.currentUserId,
        createdAt: now,
        updatedAt: now,
      };
      const inner1: SamBlock = {
        id: generateId("blk"),
        pageId,
        parentBlockId: col1Id,
        type: "PARAGRAPH",
        sortOrder: rankBetween(null, null),
        html: "Coluna da esquerda",
        plainText: "Coluna da esquerda",
        props: {},
        createdById: state.currentUserId,
        lastEditedById: state.currentUserId,
        createdAt: now,
        updatedAt: now,
      };
      const inner2: SamBlock = {
        id: generateId("blk"),
        pageId,
        parentBlockId: col2Id,
        type: "PARAGRAPH",
        sortOrder: rankBetween(null, null),
        html: "Coluna da direita",
        plainText: "Coluna da direita",
        props: {},
        createdById: state.currentUserId,
        lastEditedById: state.currentUserId,
        createdAt: now,
        updatedAt: now,
      };

      const nextBlocks = [
        ...state.blocks,
        colListBlock,
        col1,
        col2,
        inner1,
        inner2,
      ];
      set({ blocks: nextBlocks });
      samYjsCollab.syncBlocksToYjs(
        pageId,
        nextBlocks.filter((b) => b.pageId === pageId)
      );
      get().persistToServer();
      return inner1;
    }

    let targetPageId: string | null = null;
    if (type === "SUBPAGE") {
      const sub = get().createPage({
        title: "Subnota",
        parentPageId: pageId,
        navigate: false,
      });
      targetPageId = sub.id;
    }

    let syncedContainerId: string | null = null;
    let nextSyncedContainers = get().syncedContainers;
    if (type === "SYNCED_BLOCK_SOURCE") {
      syncedContainerId = generateId("sync");
      nextSyncedContainers = [
        ...nextSyncedContainers,
        {
          id: syncedContainerId,
          workspaceId: state.workspace.id,
          originPageId: pageId,
          updatedAt: now,
          items: [
            {
              id: generateId("sitem"),
              type: "PARAGRAPH",
              html: "Trecho sincronizado entre páginas...",
              plainText: "Trecho sincronizado entre páginas...",
              props: {},
            },
          ],
        },
      ];
    }

    const newBlock: SamBlock = {
      id: generateId("blk"),
      pageId,
      parentBlockId: effectiveParent,
      type,
      sortOrder,
      html: initialHtml,
      plainText: stripHtmlToText(initialHtml),
      props: defaultProps,
      targetPageId,
      syncedContainerId,
      createdById: state.currentUserId,
      lastEditedById: state.currentUserId,
      createdAt: now,
      updatedAt: now,
    };

    const nextBlocks = [...get().blocks, newBlock];
    set({
      blocks: nextBlocks,
      syncedContainers: nextSyncedContainers,
    });

    samYjsCollab.syncBlocksToYjs(
      pageId,
      nextBlocks.filter((b) => b.pageId === pageId)
    );
    get().reindexPageForRag(pageId);
    get().persistToServer();
    return newBlock;
  },

  updateBlock: (blockId, patch) => {
    const state = get();
    const target = state.blocks.find((b) => b.id === blockId);
    if (!target) return;
    const now = new Date().toISOString();

    const updatedHtml = patch.html !== undefined ? patch.html : target.html;
    const updatedPlain =
      patch.plainText !== undefined
        ? patch.plainText
        : patch.html !== undefined
          ? stripHtmlToText(patch.html)
          : target.plainText;

    // Auto-detecção de #tags digitadas no texto (só aciona atualização se houver tag realmente nova!)
    const tagMatches = updatedPlain.match(/(?:^|\s)#([a-zA-Z0-9À-ÿ_-]{2,24})/g);
    let addedAnyTag = false;
    if (tagMatches && tagMatches.length > 0) {
      const targetPage = state.pages.find((p) => p.id === target.pageId);
      const existingTags = new Set(targetPage?.tags ?? []);
      tagMatches.forEach((rawTag) => {
        const clean = rawTag.trim().slice(1).toLowerCase();
        if (!existingTags.has(clean)) {
          existingTags.add(clean);
          addedAnyTag = true;
          get().addPageTag(target.pageId, clean);
        }
      });
    }

    const basePages = addedAnyTag ? get().pages : state.pages;
    const nextBlocks = state.blocks.map((b) =>
      b.id === blockId
        ? {
            ...b,
            ...patch,
            html: updatedHtml,
            plainText: updatedPlain,
            props: patch.props ? { ...b.props, ...patch.props } : b.props,
            lastEditedById: state.currentUserId,
            updatedAt: now,
          }
        : b
    );

    const nextPages = basePages.map((p) =>
      p.id === target.pageId ? { ...p, updatedAt: now } : p
    );

    set({ blocks: nextBlocks, pages: nextPages });

    // Debounce da ponte Yjs (450ms) para evitar stringify/transação CRDT a cada tecla
    const prevYjsTimer = yjsSyncTimers.get(target.pageId);
    if (prevYjsTimer) clearTimeout(prevYjsTimer);
    yjsSyncTimers.set(
      target.pageId,
      setTimeout(() => {
        yjsSyncTimers.delete(target.pageId);
        const latestBlocks = get().blocks.filter(
          (b) => b.pageId === target.pageId
        );
        samYjsCollab.syncBlocksToYjs(target.pageId, latestBlocks);
      }, 450)
    );

    // Debounce da reindexação RAG (500ms) para digitação instantânea sem travar cada tecla
    const prevRagTimer = ragReindexTimers.get(target.pageId);
    if (prevRagTimer) clearTimeout(prevRagTimer);
    ragReindexTimers.set(
      target.pageId,
      setTimeout(() => {
        ragReindexTimers.delete(target.pageId);
        get().reindexPageForRag(target.pageId);
      }, 500)
    );
    get().persistToServer();
  },

  applyRemoteYjsBlocks: (pageId, remoteBlocks) => {
    const seen = new Set<string>();
    const deduped = remoteBlocks.filter((b) => {
      if (!b?.id || seen.has(b.id)) return false;
      seen.add(b.id);
      return true;
    });
    withHistoryPaused(() => {
      rawSet((state) => ({
        blocks: [
          ...state.blocks.filter((b) => b.pageId !== pageId),
          ...deduped,
        ],
      }));
    });
    get().reindexPageForRag(pageId);
  },

  deleteBlocks: (blockIds) => {
    const state = get();
    if (!blockIds.length) return;
    const toRemove = new Set(blockIds);

    let added = true;
    while (added) {
      added = false;
      for (const b of state.blocks) {
        if (
          b.parentBlockId &&
          toRemove.has(b.parentBlockId) &&
          !toRemove.has(b.id)
        ) {
          toRemove.add(b.id);
          added = true;
        }
      }
    }

    const affectedPages = new Set<string>();
    const removedPdfBlockIds: string[] = [];
    state.blocks.forEach((b) => {
      if (toRemove.has(b.id)) {
        affectedPages.add(b.pageId);
        if (
          b.type === "PDF_EMBED" ||
          b.props.mimeType === "application/pdf" ||
          b.props.fileName?.toLowerCase().endsWith(".pdf")
        ) {
          removedPdfBlockIds.push(b.id);
        }
      }
    });

    if (removedPdfBlockIds.length > 0 && typeof window !== "undefined") {
      const vaultId = state.activeVaultId;
      void import("@/lib/ai/rag/pdf-rag-indexer")
        .then(({ removePdfIndexForBlock }) => {
          removedPdfBlockIds.forEach((id) => {
            void removePdfIndexForBlock(vaultId, id);
          });
        })
        .catch(() => {});
    }

    let remaining = state.blocks.filter((b) => !toRemove.has(b.id));

    const colLists = remaining.filter((b) => b.type === "COLUMN_LIST");
    for (const cl of colLists) {
      const cols = remaining
        .filter((c) => c.parentBlockId === cl.id && c.type === "COLUMN")
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
      const nonEmptyCols = cols.filter((col) =>
        remaining.some((child) => child.parentBlockId === col.id)
      );

      if (nonEmptyCols.length === 0) {
        const dropIds = new Set([cl.id, ...cols.map((c) => c.id)]);
        remaining = remaining.filter((b) => !dropIds.has(b.id));
      } else if (nonEmptyCols.length === 1) {
        const soleCol = nonEmptyCols[0];
        remaining = remaining
          .filter((b) => b.id !== cl.id && !cols.some((c) => c.id === b.id))
          .map((b) =>
            b.parentBlockId === soleCol.id
              ? {
                  ...b,
                  parentBlockId: cl.parentBlockId,
                  sortOrder: cl.sortOrder,
                }
              : b
          );
      }
    }

    for (const pid of affectedPages) {
      const pg = state.pages.find((p) => p.id === pid);
      if (pg?.kind === "NOTE" && !remaining.some((b) => b.pageId === pid)) {
        const now = new Date().toISOString();
        remaining.push({
          id: generateId("blk"),
          pageId: pid,
          parentBlockId: null,
          type: "PARAGRAPH",
          sortOrder: rankBetween(null, null),
          html: "",
          plainText: "",
          props: {},
          createdById: state.currentUserId,
          lastEditedById: state.currentUserId,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    set({ blocks: remaining, selectedBlockIds: [] });
    affectedPages.forEach((pid) => {
      samYjsCollab.syncBlocksToYjs(
        pid,
        remaining.filter((b) => b.pageId === pid)
      );
      get().reindexPageForRag(pid);
    });
    get().persistToServer();
  },

  mergeBlocks: (blockIds, orderedIds) => {
    const state = get();
    const result = computeMergedBlocks(state.blocks, blockIds, {
      now: new Date().toISOString(),
      userId: state.currentUserId,
      orderedIds,
    });
    if (!result) return null;

    set({ blocks: result.nextBlocks, selectedBlockIds: [] });
    samYjsCollab.syncBlocksToYjs(
      result.pageId,
      result.nextBlocks.filter((b) => b.pageId === result.pageId)
    );
    get().reindexPageForRag(result.pageId);
    get().persistToServer();
    return result.mergedBlock;
  },

  duplicateBlock: (blockId) => {
    const state = get();
    const blk = state.blocks.find((b) => b.id === blockId);
    if (!blk) return;
    const now = new Date().toISOString();
    const siblings = state.blocks
      .filter(
        (b) => b.pageId === blk.pageId && b.parentBlockId === blk.parentBlockId
      )
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
    const idx = siblings.findIndex((s) => s.id === blk.id);
    const nextRank = siblings[idx + 1]?.sortOrder ?? null;

    // Clona o bloco e TODOS os seus descendentes (ex.: detalhes recolhíveis de checklist/toggle/colunas)
    const idMap = new Map<string, string>();
    const clones: SamBlock[] = [];
    const visited = new Set<string>();

    const cloneTree = (source: SamBlock, newParentId: string | null, rank: string) => {
      if (visited.has(source.id)) return;
      visited.add(source.id);
      const newId = generateId("blk");
      idMap.set(source.id, newId);
      clones.push({
        ...structuredClone(source),
        id: newId,
        parentBlockId: newParentId,
        sortOrder: rank,
        createdAt: now,
        updatedAt: now,
      });

      const children = state.blocks
        .filter((c) => c.pageId === source.pageId && c.parentBlockId === source.id)
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
      for (const ch of children) {
        cloneTree(ch, newId, ch.sortOrder);
      }
    };

    cloneTree(blk, blk.parentBlockId, rankBetween(blk.sortOrder, nextRank));

    const nextBlocks = [...state.blocks, ...clones];
    set({ blocks: nextBlocks });
    samYjsCollab.syncBlocksToYjs(
      blk.pageId,
      nextBlocks.filter((b) => b.pageId === blk.pageId)
    );
    get().reindexPageForRag(blk.pageId);
    get().persistToServer();
  },

  moveOrColumnizeBlock: (draggedId, targetId, zone) => {
    if (draggedId === targetId) return;
    const state = get();
    const dragged = state.blocks.find((b) => b.id === draggedId);
    const target = state.blocks.find((b) => b.id === targetId);
    if (!dragged || !target || dragged.pageId !== target.pageId) return;
    if (dragged.type === "COLUMN_LIST" || dragged.type === "COLUMN") return;

    // Impede ciclos na árvore (ex.: arrastar checklist/toggle pai para dentro de um próprio filho/neto)
    const blockById = new Map(state.blocks.map((b) => [b.id, b]));
    const visitedAncestors = new Set<string>();
    let cursorParentId = target.parentBlockId;
    while (cursorParentId && !visitedAncestors.has(cursorParentId)) {
      if (cursorParentId === dragged.id) return;
      visitedAncestors.add(cursorParentId);
      cursorParentId = blockById.get(cursorParentId)?.parentBlockId ?? null;
    }

    const now = new Date().toISOString();
    const pageId = dragged.pageId;

    if (zone === "before" || zone === "after") {
      const siblings = state.blocks
        .filter(
          (b) =>
            b.pageId === pageId &&
            b.parentBlockId === target.parentBlockId &&
            b.id !== dragged.id
        )
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));

      const tIdx = siblings.findIndex((s) => s.id === target.id);
      let newSort: string;
      if (zone === "before") {
        const prev = tIdx > 0 ? siblings[tIdx - 1].sortOrder : null;
        newSort = rankBetween(prev, target.sortOrder);
      } else {
        const next =
          tIdx < siblings.length - 1 ? siblings[tIdx + 1].sortOrder : null;
        newSort = rankBetween(target.sortOrder, next);
      }

      let nextBlocks = state.blocks.map((b) =>
        b.id === dragged.id
          ? {
              ...b,
              parentBlockId: target.parentBlockId,
              sortOrder: newSort,
              updatedAt: now,
            }
          : b
      );
      // Recolhe automaticamente colunas que ficaram vazias após arrastar o último bloco para fora
    const colLists = nextBlocks.filter(
      (b) => b.pageId === pageId && b.type === "COLUMN_LIST"
    );
    for (const cl of colLists) {
      const cols = nextBlocks
        .filter((c) => c.parentBlockId === cl.id && c.type === "COLUMN")
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
      const nonEmptyCols = cols.filter((col) =>
        nextBlocks.some((child) => child.parentBlockId === col.id)
      );
      if (nonEmptyCols.length === 0) {
        const dropIds = new Set([cl.id, ...cols.map((c) => c.id)]);
        nextBlocks = nextBlocks.filter((b) => !dropIds.has(b.id));
      } else if (nonEmptyCols.length === 1) {
        const soleCol = nonEmptyCols[0];
        nextBlocks = nextBlocks
          .filter((b) => b.id !== cl.id && !cols.some((c) => c.id === b.id))
          .map((b) =>
            b.parentBlockId === soleCol.id
              ? {
                  ...b,
                  parentBlockId: cl.parentBlockId,
                  sortOrder: cl.sortOrder,
                }
              : b
          );
      }
    }

    set({ blocks: nextBlocks });
      samYjsCollab.syncBlocksToYjs(
        pageId,
        nextBlocks.filter((b) => b.pageId === pageId)
      );
      get().persistToServer();
      return;
    }

    const targetParent = target.parentBlockId
      ? state.blocks.find((b) => b.id === target.parentBlockId)
      : null;

    let nextBlocks = [...state.blocks];

    if (
      targetParent &&
      targetParent.type === "COLUMN" &&
      targetParent.parentBlockId
    ) {
      const colListId = targetParent.parentBlockId;
      const existingCols = nextBlocks
        .filter((b) => b.parentBlockId === colListId && b.type === "COLUMN")
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));

      const pIdx = existingCols.findIndex((c) => c.id === targetParent.id);
      let newColRank: string;
      if (zone === "left") {
        const prev = pIdx > 0 ? existingCols[pIdx - 1].sortOrder : null;
        newColRank = rankBetween(prev, targetParent.sortOrder);
      } else {
        const next =
          pIdx < existingCols.length - 1
            ? existingCols[pIdx + 1].sortOrder
            : null;
        newColRank = rankBetween(targetParent.sortOrder, next);
      }

      const newColId = generateId("blk");
      const totalCols = existingCols.length + 1;
      const equalRatio = Number((1 / totalCols).toFixed(4));

      const newCol: SamBlock = {
        id: newColId,
        pageId,
        parentBlockId: colListId,
        type: "COLUMN",
        sortOrder: newColRank,
        html: "",
        plainText: "",
        props: { widthRatio: equalRatio },
        createdById: state.currentUserId,
        lastEditedById: state.currentUserId,
        createdAt: now,
        updatedAt: now,
      };

      nextBlocks = [
        ...nextBlocks.map((b) => {
          if (b.id === dragged.id) {
            return {
              ...b,
              parentBlockId: newColId,
              sortOrder: rankBetween(null, null),
              updatedAt: now,
            };
          }
          if (b.parentBlockId === colListId && b.type === "COLUMN") {
            return { ...b, props: { ...b.props, widthRatio: equalRatio } };
          }
          return b;
        }),
        newCol,
      ];
    } else {
      const colListId = generateId("blk");
      const leftColId = generateId("blk");
      const rightColId = generateId("blk");
      const cRanks = rankSequence(2);

      const colList: SamBlock = {
        id: colListId,
        pageId,
        parentBlockId: target.parentBlockId,
        type: "COLUMN_LIST",
        sortOrder: target.sortOrder,
        html: "",
        plainText: "",
        props: {},
        createdById: state.currentUserId,
        lastEditedById: state.currentUserId,
        createdAt: now,
        updatedAt: now,
      };

      const leftCol: SamBlock = {
        id: leftColId,
        pageId,
        parentBlockId: colListId,
        type: "COLUMN",
        sortOrder: cRanks[0],
        html: "",
        plainText: "",
        props: { widthRatio: 0.5 },
        createdById: state.currentUserId,
        lastEditedById: state.currentUserId,
        createdAt: now,
        updatedAt: now,
      };

      const rightCol: SamBlock = {
        id: rightColId,
        pageId,
        parentBlockId: colListId,
        type: "COLUMN",
        sortOrder: cRanks[1],
        html: "",
        plainText: "",
        props: { widthRatio: 0.5 },
        createdById: state.currentUserId,
        lastEditedById: state.currentUserId,
        createdAt: now,
        updatedAt: now,
      };

      nextBlocks = [
        ...nextBlocks.map((b) => {
          if (b.id === target.id) {
            return {
              ...b,
              parentBlockId: zone === "left" ? rightColId : leftColId,
              sortOrder: rankBetween(null, null),
              updatedAt: now,
            };
          }
          if (b.id === dragged.id) {
            return {
              ...b,
              parentBlockId: zone === "left" ? leftColId : rightColId,
              sortOrder: rankBetween(null, null),
              updatedAt: now,
            };
          }
          return b;
        }),
        colList,
        leftCol,
        rightCol,
      ];
    }

    // Recolhe automaticamente colunas que ficaram vazias após arrastar o último bloco para fora
    const colLists = nextBlocks.filter(
      (b) => b.pageId === pageId && b.type === "COLUMN_LIST"
    );
    for (const cl of colLists) {
      const cols = nextBlocks
        .filter((c) => c.parentBlockId === cl.id && c.type === "COLUMN")
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
      const nonEmptyCols = cols.filter((col) =>
        nextBlocks.some((child) => child.parentBlockId === col.id)
      );
      if (nonEmptyCols.length === 0) {
        const dropIds = new Set([cl.id, ...cols.map((c) => c.id)]);
        nextBlocks = nextBlocks.filter((b) => !dropIds.has(b.id));
      } else if (nonEmptyCols.length === 1) {
        const soleCol = nonEmptyCols[0];
        nextBlocks = nextBlocks
          .filter((b) => b.id !== cl.id && !cols.some((c) => c.id === b.id))
          .map((b) =>
            b.parentBlockId === soleCol.id
              ? {
                  ...b,
                  parentBlockId: cl.parentBlockId,
                  sortOrder: cl.sortOrder,
                }
              : b
          );
      }
    }

    set({ blocks: nextBlocks });
    samYjsCollab.syncBlocksToYjs(
      pageId,
      nextBlocks.filter((b) => b.pageId === pageId)
    );
    get().persistToServer();
  },

  resizeAdjacentColumns: (leftColumnId, rightColumnId, leftRatio, rightRatio) => {
    set((state) => ({
      blocks: state.blocks.map((b) => {
        if (b.id === leftColumnId)
          return { ...b, props: { ...b.props, widthRatio: leftRatio } };
        if (b.id === rightColumnId)
          return { ...b, props: { ...b.props, widthRatio: rightRatio } };
        return b;
      }),
    }));
    get().persistToServer();
  },

  convertToSyncedBlock: (blockId) => {
    const state = get();
    const blk = state.blocks.find((b) => b.id === blockId);
    if (!blk) return null;
    const now = new Date().toISOString();
    const containerId = generateId("sync");

    const itemType =
      blk.type === "COLUMN" ||
      blk.type === "COLUMN_LIST" ||
      blk.type === "SYNCED_BLOCK_SOURCE" ||
      blk.type === "SYNCED_BLOCK_REFERENCE"
        ? "PARAGRAPH"
        : blk.type;

    set({
      syncedContainers: [
        ...state.syncedContainers,
        {
          id: containerId,
          workspaceId: state.workspace.id,
          originPageId: blk.pageId,
          updatedAt: now,
          items: [
            {
              id: generateId("sitem"),
              type: itemType,
              html: blk.html,
              plainText: blk.plainText,
              props: blk.props,
            },
          ],
        },
      ],
      blocks: state.blocks.map((b) =>
        b.id === blockId
          ? {
              ...b,
              type: "SYNCED_BLOCK_SOURCE",
              syncedContainerId: containerId,
              updatedAt: now,
            }
          : b
      ),
    });

    get().persistToServer();
    return containerId;
  },

  insertSyncedBlockReference: (pageId, containerId, afterBlockId = null) => {
    const blk = get().addBlock(pageId, afterBlockId, "SYNCED_BLOCK_REFERENCE");
    set((state) => ({
      blocks: state.blocks.map((b) =>
        b.id === blk.id ? { ...b, syncedContainerId: containerId } : b
      ),
    }));
    get().reindexPageForRag(pageId);
    get().persistToServer();
  },

  updateSyncedContainerItem: (containerId, itemId, html) => {
    const now = new Date().toISOString();
    const plainText = stripHtmlToText(html);

    set((state) => ({
      syncedContainers: state.syncedContainers.map((sc) =>
        sc.id === containerId
          ? {
              ...sc,
              updatedAt: now,
              items: sc.items.map((item) =>
                item.id === itemId ? { ...item, html, plainText } : item
              ),
            }
          : sc
      ),
    }));

    const referencingPageIds = new Set(
      get()
        .blocks.filter((b) => b.syncedContainerId === containerId)
        .map((b) => b.pageId)
    );
    referencingPageIds.forEach((pid) => get().reindexPageForRag(pid));
    get().persistToServer();
  },

  addSyncedContainerItem: (containerId) => {
    const now = new Date().toISOString();
    set((state) => ({
      syncedContainers: state.syncedContainers.map((sc) =>
        sc.id === containerId
          ? {
              ...sc,
              updatedAt: now,
              items: [
                ...sc.items,
                {
                  id: generateId("sitem"),
                  type: "PARAGRAPH",
                  html: "",
                  plainText: "",
                  props: {},
                },
              ],
            }
          : sc
      ),
    }));
    get().persistToServer();
  },

  runAutomationButton: (blockId) => {
    const state = get();
    const btnBlock = state.blocks.find((b) => b.id === blockId);
    if (!btnBlock || !btnBlock.props.automationSteps) return;
    const hostPage = state.pages.find((p) => p.id === btnBlock.pageId);
    if (hostPage?.isLocked) return;

    let cursorBlockId: string | null = btnBlock.id;
    for (const step of btnBlock.props.automationSteps) {
      if (step.action === "INSERT_BLOCKS") {
        for (const tpl of step.blocksTemplate) {
          const created = get().addBlock(
            btnBlock.pageId,
            step.target === "BELOW_BUTTON" ? cursorBlockId : null,
            (tpl.type as BlockType) || "TASK_ITEM",
            (tpl.props as SamBlockPropsBag) || {},
            btnBlock.parentBlockId,
            String(tpl.content ?? "")
          );
          cursorBlockId = created.id;
        }
      } else if (step.action === "CREATE_PAGE") {
        get().createPage({
          title: step.titleTemplate || "Nova Nota",
          parentPageId: step.parentPageId ?? btnBlock.pageId,
          parentDatabaseId: step.targetDatabaseId ?? null,
          navigate: true,
        });
      }
    }
  },

  // ==========================================================================
  // COMENTÁRIOS & LEMBRETES
  // ==========================================================================
  addCommentThread: ({ pageId, blockId, quotedText, inlineAnchorId, text }) => {
    const state = get();
    const now = new Date().toISOString();
    const id = generateId("cmt");
    const thread: SamCommentThread = {
      id,
      pageId,
      blockId: blockId ?? null,
      inlineAnchorId: inlineAnchorId ?? null,
      quotedText: quotedText ?? null,
      isResolved: false,
      createdAt: now,
      messages: [
        {
          id: generateId("cmsg"),
          authorId: state.currentUserId,
          text,
          reactions: {},
          createdAt: now,
        },
      ],
    };
    set({ comments: [thread, ...state.comments], isCommentsOpen: true });
    get().persistToServer();
    return id;
  },

  replyToCommentThread: (threadId, text) => {
    const now = new Date().toISOString();
    set((state) => ({
      comments: state.comments.map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages: [
                ...t.messages,
                {
                  id: generateId("cmsg"),
                  authorId: state.currentUserId,
                  text,
                  reactions: {},
                  createdAt: now,
                },
              ],
            }
          : t
      ),
    }));
    get().persistToServer();
  },

  toggleResolveCommentThread: (threadId) => {
    set((state) => ({
      comments: state.comments.map((t) =>
        t.id === threadId ? { ...t, isResolved: !t.isResolved } : t
      ),
    }));
    get().persistToServer();
  },

  toggleCommentReaction: (threadId, messageId, emoji) => {
    const userId = get().currentUserId;
    set((state) => ({
      comments: state.comments.map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages: t.messages.map((m) => {
                if (m.id !== messageId) return m;
                const curr = m.reactions[emoji] ?? [];
                const nextUsers = curr.includes(userId)
                  ? curr.filter((u) => u !== userId)
                  : [...curr, userId];
                const nextReactions = { ...m.reactions };
                if (nextUsers.length === 0) delete nextReactions[emoji];
                else nextReactions[emoji] = nextUsers;
                return { ...m, reactions: nextReactions };
              }),
            }
          : t
      ),
    }));
    get().persistToServer();
  },

  addReminder: ({ pageId, blockId, remindAt, label }) => {
    const state = get();
    set({
      reminders: [
        ...state.reminders,
        {
          id: generateId("rem"),
          userId: state.currentUserId,
          pageId,
          blockId: blockId ?? null,
          remindAt,
          label,
          triggered: false,
        },
      ],
    });
    get().persistToServer();
  },

  toggleReminderTriggered: (reminderId) => {
    set((s) => ({
      reminders: s.reminders.map((r) =>
        r.id === reminderId ? { ...r, triggered: !r.triggered } : r
      ),
    }));
    get().persistToServer();
  },

  deleteReminder: (reminderId) => {
    set((s) => ({
      reminders: s.reminders.filter((r) => r.id !== reminderId),
    }));
    get().persistToServer();
  },

  // ==========================================================================
  // COLEÇÕES & VISUALIZAÇÕES (TABELA, KANBAN, CALENDÁRIO, TIMELINE, LISTA, GALERIA, GRÁFICOS)
  // ==========================================================================
  createDatabase: ({
    hostPageId,
    displayMode,
    name = "Nova Coleção Organizada",
    afterBlockId = null,
  }) => {
    const state = get();
    const now = new Date().toISOString();
    const dbId = generateId("db");

    let targetHostPageId = hostPageId;
    if (!targetHostPageId || displayMode === "FULL_PAGE") {
      const hostPage = get().createPage({
        title: name,
        kind: "COLLECTION",
        navigate: displayMode === "FULL_PAGE",
      });
      targetHostPageId = hostPage.id;
    }

    const newDb: SamDatabase = {
      id: dbId,
      workspaceId: state.workspace.id,
      hostPageId: targetHostPageId,
      displayMode,
      name,
      description:
        "Visualize os mesmos itens como Tabela, Quadro Kanban, Calendário, Linha do Tempo, Lista, Galeria ou Gráficos.",
      iconValue: "Calendar",
      autoIdPrefix: "ITEM",
      autoIdCounter: 0,
      isSubItemsEnabled: true,
      isInTrash: false,
      createdAt: now,
      updatedAt: now,
    };

    const pRanks = rankSequence(5);
    const titlePropId = generateId("prop");
    const statusPropId = generateId("prop");
    const catPropId = generateId("prop");
    const datePropId = generateId("prop");
    const numPropId = generateId("prop");

    const defaultProps: SamDatabaseProperty[] = [
      {
        id: titlePropId,
        databaseId: dbId,
        name: "Item",
        type: "TITLE",
        sortOrder: pRanks[0],
        options: [],
      },
      {
        id: statusPropId,
        databaseId: dbId,
        name: "Situação",
        type: "STATUS",
        sortOrder: pRanks[1],
        options: [
          { id: generateId("opt"), name: "Para Fazer", color: "slate", statusGroup: "TODO", sortOrder: "a0" },
          { id: generateId("opt"), name: "Em Andamento", color: "cobalt", statusGroup: "IN_PROGRESS", sortOrder: "a1" },
          { id: generateId("opt"), name: "Concluído", color: "emerald", statusGroup: "COMPLETE", sortOrder: "a2" },
        ],
      },
      {
        id: catPropId,
        databaseId: dbId,
        name: "Categoria",
        type: "SELECT",
        sortOrder: pRanks[2],
        options: [
          { id: generateId("opt"), name: "Pessoal", color: "teal", sortOrder: "a0" },
          { id: generateId("opt"), name: "Importante", color: "amber", sortOrder: "a1" },
        ],
      },
      {
        id: datePropId,
        databaseId: dbId,
        name: "Data",
        type: "DATE",
        sortOrder: pRanks[3],
        options: [],
      },
      {
        id: numPropId,
        databaseId: dbId,
        name: "Valor",
        type: "NUMBER",
        sortOrder: pRanks[4],
        options: [],
        numberConfig: { format: "PLAIN", visual: "NUMBER" },
      },
    ];

    const visible = defaultProps.map((p) => ({
      propertyId: p.id,
      visible: true,
      widthPx: p.type === "TITLE" ? 260 : 160,
    }));

    const vRanks = rankSequence(4);
    const defaultViews: SamDatabaseView[] = [
      {
        id: generateId("view"),
        databaseId: dbId,
        isLinkedView: false,
        name: "Tabela",
        type: "TABLE",
        sortOrder: vRanks[0],
        filterTree: createEmptyFilterGroup(),
        sorts: [],
        visibleProperties: visible,
        calculations: { [titlePropId]: "COUNT_ALL", [numPropId]: "SUM" },
        layoutOptions: {},
      },
      {
        id: generateId("view"),
        databaseId: dbId,
        isLinkedView: false,
        name: "Quadro (Kanban)",
        type: "BOARD",
        sortOrder: vRanks[1],
        filterTree: createEmptyFilterGroup(),
        sorts: [],
        groupByPropertyId: statusPropId,
        visibleProperties: visible,
        calculations: {},
        layoutOptions: { cardPreview: "NONE" },
      },
      {
        id: generateId("view"),
        databaseId: dbId,
        isLinkedView: false,
        name: "Gráficos",
        type: "CHART",
        sortOrder: vRanks[2],
        filterTree: createEmptyFilterGroup(),
        sorts: [],
        groupByPropertyId: statusPropId,
        visibleProperties: visible,
        calculations: {},
        layoutOptions: { chartType: "BAR", metricPropertyId: numPropId, metricMode: "COUNT" },
      },
      {
        id: generateId("view"),
        databaseId: dbId,
        isLinkedView: false,
        name: "Calendário",
        type: "CALENDAR",
        sortOrder: vRanks[3],
        filterTree: createEmptyFilterGroup(),
        sorts: [],
        datePropertyId: datePropId,
        visibleProperties: visible,
        calculations: {},
        layoutOptions: { mode: "MONTH" },
      },
    ];

    set((s) => ({
      databases: [...s.databases, newDb],
      properties: [...s.properties, ...defaultProps],
      views: [...s.views, ...defaultViews],
    }));

    get().createPage({
      title: "Primeiro item",
      parentPageId: targetHostPageId,
      parentDatabaseId: dbId,
      initialCells: {
        [statusPropId]: { optionId: defaultProps[1].options[0].id },
        [catPropId]: { optionId: defaultProps[2].options[0].id },
        [datePropId]: { dateStart: now.slice(0, 10) },
        [numPropId]: { number: 10 },
      },
    });

    if (displayMode === "INLINE" && hostPageId) {
      const blk = get().addBlock(hostPageId, afterBlockId, "INLINE_DATABASE");
      set((s) => ({
        blocks: s.blocks.map((b) =>
          b.id === blk.id ? { ...b, inlineDatabaseId: dbId } : b
        ),
      }));
    }

    get().persistToServer();
    return newDb;
  },

  createLinkedDatabaseBlock: ({
    hostPageId,
    sourceDatabaseId,
    viewType = "TABLE",
    afterBlockId = null,
  }) => {
    const state = get();
    const dbProps = state.properties.filter(
      (p) => p.databaseId === sourceDatabaseId
    );
    const statusOrSelect = dbProps.find(
      (p) => p.type === "STATUS" || p.type === "SELECT"
    );
    const dateProp = dbProps.find((p) => p.type === "DATE");

    const linkedViewId = generateId("view");
    const newView: SamDatabaseView = {
      id: linkedViewId,
      databaseId: sourceDatabaseId,
      hostPageId,
      isLinkedView: true,
      name: "Coleção Vinculada",
      type: viewType,
      sortOrder: rankBetween(null, null),
      filterTree: createEmptyFilterGroup(),
      sorts: [],
      groupByPropertyId: statusOrSelect?.id ?? null,
      datePropertyId: dateProp?.id ?? null,
      visibleProperties: dbProps.map((p) => ({
        propertyId: p.id,
        visible: true,
        widthPx: 165,
      })),
      calculations: {},
      layoutOptions: {},
    };

    set((s) => ({ views: [...s.views, newView] }));
    const blk = get().addBlock(hostPageId, afterBlockId, "LINKED_DATABASE_VIEW");
    set((s) => ({
      blocks: s.blocks.map((b) =>
        b.id === blk.id
          ? { ...b, linkedViewId, inlineDatabaseId: sourceDatabaseId }
          : b
      ),
    }));
    get().persistToServer();
  },

  addDatabaseProperty: ({
    databaseId,
    name,
    type,
    relationTargetDatabaseId = null,
    bidirectional = true,
  }) => {
    const state = get();
    const dbProps = state.properties
      .filter((p) => p.databaseId === databaseId)
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
    const lastRank = dbProps[dbProps.length - 1]?.sortOrder ?? null;
    const propId = generateId("prop");

    let defaultOptions: SamDatabaseProperty["options"] = [];
    if (type === "STATUS") {
      defaultOptions = [
        { id: generateId("opt"), name: "Para Fazer", color: "slate", statusGroup: "TODO", sortOrder: "a0" },
        { id: generateId("opt"), name: "Em Andamento", color: "cobalt", statusGroup: "IN_PROGRESS", sortOrder: "a1" },
        { id: generateId("opt"), name: "Concluído", color: "emerald", statusGroup: "COMPLETE", sortOrder: "a2" },
      ];
    } else if (type === "SELECT" || type === "MULTI_SELECT") {
      defaultOptions = [
        { id: generateId("opt"), name: "Opção 1", color: "cobalt", sortOrder: "a0" },
        { id: generateId("opt"), name: "Opção 2", color: "teal", sortOrder: "a1" },
      ];
    }

    const targetDbId =
      type === "RELATION"
        ? (relationTargetDatabaseId ?? state.databases[0]?.id ?? databaseId)
        : null;

    let pairedId: string | null = null;
    const extraProps: SamDatabaseProperty[] = [];

    if (
      type === "RELATION" &&
      bidirectional &&
      targetDbId &&
      targetDbId !== databaseId
    ) {
      const sourceDb = state.databases.find((d) => d.id === databaseId);
      pairedId = generateId("prop");
      const targetProps = state.properties
        .filter((p) => p.databaseId === targetDbId)
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
      const targetLast = targetProps[targetProps.length - 1]?.sortOrder ?? null;

      extraProps.push({
        id: pairedId,
        databaseId: targetDbId,
        name: `Vinculado a ${sourceDb?.name ?? "Coleção"}`,
        type: "RELATION",
        sortOrder: rankBetween(targetLast, null),
        options: [],
        relationTargetDatabaseId: databaseId,
        pairedRelationPropertyId: propId,
      });
    }

    const firstRelation = dbProps.find((p) => p.type === "RELATION");
    const newProp: SamDatabaseProperty = {
      id: propId,
      databaseId,
      name,
      type,
      sortOrder: rankBetween(lastRank, null),
      options: defaultOptions,
      relationTargetDatabaseId: targetDbId,
      pairedRelationPropertyId: pairedId,
      ...(type === "NUMBER"
        ? { numberConfig: { format: "PLAIN", visual: "NUMBER" } }
        : {}),
      ...(type === "FORMULA"
        ? {
            formulaConfig: {
              expression: 'concat("Item: ", prop("' + (dbProps[0]?.name ?? "Item") + '"))',
              returnType: "TEXT",
              referencedPropertyIds: [],
            },
          }
        : {}),
      ...(type === "ROLLUP"
        ? {
            rollupConfig: {
              relationPropertyId: firstRelation?.id ?? "",
              targetPropertyId: "",
              aggregation: "COUNT_ALL",
            },
          }
        : {}),
      ...(type === "AI_SUMMARY" ||
      type === "AI_KEYWORDS" ||
      type === "AI_CUSTOM_PROMPT"
        ? {
            aiConfig: {
              mode:
                type === "AI_SUMMARY"
                  ? "SUMMARY"
                  : type === "AI_KEYWORDS"
                    ? "KEYWORDS"
                    : "CUSTOM_PROMPT",
              autoUpdateOnPageEdit: true,
              includePropertiesContext: true,
            },
          }
        : {}),
    };

    set((s) => ({
      properties: [...s.properties, newProp, ...extraProps],
      views: s.views.map((v) => {
        if (v.databaseId === databaseId) {
          return {
            ...v,
            visibleProperties: [
              ...v.visibleProperties,
              { propertyId: propId, visible: true, widthPx: 165 },
            ],
          };
        }
        if (pairedId && v.databaseId === targetDbId) {
          return {
            ...v,
            visibleProperties: [
              ...v.visibleProperties,
              { propertyId: pairedId, visible: true, widthPx: 175 },
            ],
          };
        }
        return v;
      }),
    }));

    get().persistToServer();
    return newProp;
  },

  updateDatabaseProperty: (propertyId, patch) => {
    set((s) => ({
      properties: s.properties.map((p) =>
        p.id === propertyId ? { ...p, ...patch } : p
      ),
    }));
    get().persistToServer();
  },

  deleteDatabaseProperty: (propertyId) => {
    const prop = get().properties.find((p) => p.id === propertyId);
    if (!prop || prop.type === "TITLE") return;

    set((s) => ({
      properties: s.properties.filter((p) => p.id !== propertyId),
      views: s.views.map((v) => ({
        ...v,
        visibleProperties: v.visibleProperties.filter(
          (vp) => vp.propertyId !== propertyId
        ),
      })),
    }));
    get().persistToServer();
  },

  reorderDatabaseProperty: (databaseId, propertyId, direction) => {
    const dbProps = get()
      .properties.filter((p) => p.databaseId === databaseId && p.type !== "TITLE")
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
    const idx = dbProps.findIndex((p) => p.id === propertyId);
    if (idx < 0) return;
    const swapIdx = direction === "LEFT" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= dbProps.length) return;

    const a = dbProps[idx];
    const b = dbProps[swapIdx];
    const aOrder = a.sortOrder;
    const bOrder = b.sortOrder;

    set((s) => ({
      properties: s.properties.map((p) => {
        if (p.id === a.id) return { ...p, sortOrder: bOrder };
        if (p.id === b.id) return { ...p, sortOrder: aOrder };
        return p;
      }),
    }));
    get().persistToServer();
  },

  addPropertyOption: (propertyId, name, color = "cobalt", statusGroup) => {
    const optId = generateId("opt");
    set((s) => ({
      properties: s.properties.map((p) => {
        if (p.id !== propertyId) return p;
        const last = p.options[p.options.length - 1]?.sortOrder ?? null;
        return {
          ...p,
          options: [
            ...p.options,
            {
              id: optId,
              name,
              color,
              statusGroup:
                statusGroup ?? (p.type === "STATUS" ? "TODO" : undefined),
              sortOrder: rankBetween(last, null),
            },
          ],
        };
      }),
    }));
    get().persistToServer();
    return optId;
  },

  updateCellValue: (pageId, propertyId, patch) => {
    const state = get();
    const prop = state.properties.find((p) => p.id === propertyId);
    if (!prop) return;

    if (prop.type === "TITLE" && patch.text !== undefined) {
      get().updatePage(pageId, { title: patch.text });
      return;
    }

    const nextCellValues = structuredClone(state.cellValues);
    const prevCell = nextCellValues[pageId]?.[propertyId] ?? {};
    nextCellValues[pageId] = {
      ...(nextCellValues[pageId] ?? {}),
      [propertyId]: { ...prevCell, ...patch },
    };

    if (
      prop.type === "RELATION" &&
      prop.pairedRelationPropertyId &&
      patch.relationPageIds !== undefined
    ) {
      const pairedPropId = prop.pairedRelationPropertyId;
      const oldTargets = new Set(prevCell.relationPageIds ?? []);
      const newTargets = new Set(patch.relationPageIds);

      for (const targetId of newTargets) {
        const targetCurr =
          nextCellValues[targetId]?.[pairedPropId]?.relationPageIds ?? [];
        if (!targetCurr.includes(pageId)) {
          nextCellValues[targetId] = {
            ...(nextCellValues[targetId] ?? {}),
            [pairedPropId]: {
              ...(nextCellValues[targetId]?.[pairedPropId] ?? {}),
              relationPageIds: [...targetCurr, pageId],
            },
          };
        }
      }

      for (const oldId of oldTargets) {
        if (!newTargets.has(oldId)) {
          const targetCurr =
            nextCellValues[oldId]?.[pairedPropId]?.relationPageIds ?? [];
          nextCellValues[oldId] = {
            ...(nextCellValues[oldId] ?? {}),
            [pairedPropId]: {
              ...(nextCellValues[oldId]?.[pairedPropId] ?? {}),
              relationPageIds: targetCurr.filter((id) => id !== pageId),
            },
          };
        }
      }
    }

    const now = new Date().toISOString();
    set({
      cellValues: nextCellValues,
      pages: state.pages.map((p) =>
        p.id === pageId
          ? { ...p, lastEditedById: state.currentUserId, updatedAt: now }
          : p
      ),
    });

    get().reindexPageForRag(pageId);
    get().persistToServer();
  },

  addDatabaseView: (databaseId, type, name) => {
    const state = get();
    const dbViews = state.views
      .filter((v) => v.databaseId === databaseId && !v.isLinkedView)
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
    const last = dbViews[dbViews.length - 1]?.sortOrder ?? null;
    const dbProps = state.properties.filter((p) => p.databaseId === databaseId);
    const groupProp = dbProps.find(
      (p) => p.type === "STATUS" || p.type === "SELECT"
    );
    const dateProp = dbProps.find((p) => p.type === "DATE");
    const numProp = dbProps.find((p) => p.type === "NUMBER");

    const defaultNames: Record<DatabaseViewType, string> = {
      TABLE: "Tabela",
      BOARD: "Quadro (Kanban)",
      TIMELINE: "Linha do Tempo",
      CALENDAR: "Calendário",
      LIST: "Lista",
      GALLERY: "Galeria",
      CHART: "Gráficos",
    };

    const view: SamDatabaseView = {
      id: generateId("view"),
      databaseId,
      isLinkedView: false,
      name: name ?? defaultNames[type],
      type,
      sortOrder: rankBetween(last, null),
      filterTree: createEmptyFilterGroup(),
      sorts: [],
      groupByPropertyId: groupProp?.id ?? null,
      datePropertyId: dateProp?.id ?? null,
      endDatePropertyId: dateProp?.id ?? null,
      visibleProperties: dbProps.map((p) => ({
        propertyId: p.id,
        visible: true,
        widthPx: p.type === "TITLE" ? 260 : 165,
      })),
      calculations: {},
      layoutOptions:
        type === "CALENDAR"
          ? { mode: "MONTH" }
          : type === "GALLERY"
            ? { cardPreview: "PAGE_COVER", cardSize: "MEDIUM" }
            : type === "CHART"
              ? {
                  chartType: "BAR",
                  metricPropertyId: numProp?.id ?? null,
                  metricMode: numProp ? "SUM" : "COUNT",
                }
              : {},
    };

    set({ views: [...state.views, view] });
    get().persistToServer();
    return view;
  },

  updateDatabaseView: (viewId, patch) => {
    set((s) => ({
      views: s.views.map((v) => (v.id === viewId ? { ...v, ...patch } : v)),
    }));
    get().persistToServer();
  },

  deleteDatabaseView: (viewId) => {
    const state = get();
    const view = state.views.find((v) => v.id === viewId);
    if (!view) return;
    const siblings = state.views.filter(
      (v) => v.databaseId === view.databaseId && !v.isLinkedView
    );
    if (!view.isLinkedView && siblings.length <= 1) return;

    set({ views: state.views.filter((v) => v.id !== viewId) });
    get().persistToServer();
  },

  runAiAutofillProperty: async (databaseId, propertyId, onlyPageId) => {
    const state = get();
    const prop = state.properties.find((p) => p.id === propertyId);
    if (!prop) return;

    const targetPages = state.pages.filter(
      (p) =>
        p.parentDatabaseId === databaseId &&
        !p.isInTrash &&
        (!onlyPageId || p.id === onlyPageId)
    );

    for (const itemPage of targetPages) {
      get().updateCellValue(itemPage.id, propertyId, {
        aiStatus: "GENERATING",
      });

      const itemBlocksText = get()
        .blocks.filter((b) => b.pageId === itemPage.id)
        .map((b) => b.plainText)
        .filter(Boolean)
        .join("\n");

      const mode = prop.aiConfig?.mode ?? "SUMMARY";
      const customPrompt = prop.aiConfig?.customPrompt;

      const buildLocalAutofill = async (): Promise<string> => {
        const { samBrowserLlm } = await import("@/lib/ai/browser-llm");
        const cleanBody = itemBlocksText.slice(0, 1800) || itemPage.title;
        if (samBrowserLlm.canRunLocallyNow()) {
          const instruction =
            mode === "KEYWORDS"
              ? "Extraia de 3 a 5 palavras-chave separadas por vírgula."
              : mode === "CUSTOM_PROMPT" && customPrompt
                ? customPrompt
                : "Resuma este item em 1 frase clara e objetiva.";
          const out = await samBrowserLlm.generateDirectText({
            systemPrompt:
              "Responda em português do Brasil em no máximo 2 frases curtas, sem introdução.",
            userPrompt: `${instruction}\n\nTítulo: ${itemPage.title}\nConteúdo: ${cleanBody}`,
            maxTokens: 120,
            temperature: 0.15,
          });
          if (out.trim()) return out.trim();
        }
        // Fallback extrativo imediato (0 GPU)
        const firstLine = cleanBody
          .split(/\n+/)
          .map((l) => l.trim())
          .find((l) => l.length > 8);
        return firstLine ? firstLine.slice(0, 180) : itemPage.title;
      };

      try {
        const { samBrowserLlm } = await import("@/lib/ai/browser-llm");
        const { isGuestModeActive } = await import("@/lib/storage/guest-storage");
        const preferLocal =
          isGuestModeActive() ||
          (typeof navigator !== "undefined" && !navigator.onLine) ||
          (samBrowserLlm.getState().prefs.preferLocalEngine &&
            samBrowserLlm.canRunLocallyNow());

        if (preferLocal) {
          const localText = await buildLocalAutofill();
          get().updateCellValue(itemPage.id, propertyId, {
            text: localText,
            aiStatus: "COMPLETED",
            aiGeneratedAt: new Date().toISOString(),
          });
          continue;
        }

        const res = await samFetch("/api/ai/autofill", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            vaultId: state.activeVaultId,
            mode,
            customPrompt,
            pageTitle: itemPage.title,
            pageContent: itemBlocksText,
          }),
        });
        if (res.status === 403) {
          const errData = (await res.json().catch(() => ({}))) as {
            error?: string;
            privacyBlocked?: boolean;
          };
          if (errData.privacyBlocked) {
            get().updateCellValue(itemPage.id, propertyId, {
              aiStatus: "IDLE",
            });
            get().showToast(
              errData.error ||
                "Este cofre está marcado como Privado nas configurações da IA."
            );
            return;
          }
        }
        if (res.ok) {
          const data = (await res.json()) as { result: string };
          get().updateCellValue(itemPage.id, propertyId, {
            text: data.result,
            aiStatus: "COMPLETED",
            aiGeneratedAt: new Date().toISOString(),
          });
        } else {
          const localText = await buildLocalAutofill();
          get().updateCellValue(itemPage.id, propertyId, {
            text: localText,
            aiStatus: "COMPLETED",
            aiGeneratedAt: new Date().toISOString(),
          });
        }
      } catch {
        try {
          const localText = await buildLocalAutofill();
          get().updateCellValue(itemPage.id, propertyId, {
            text: localText,
            aiStatus: "COMPLETED",
            aiGeneratedAt: new Date().toISOString(),
          });
        } catch {
          get().updateCellValue(itemPage.id, propertyId, {
            aiStatus: "ERROR",
          });
        }
      }
    }
  },

  // ==========================================================================
  // INDEXAÇÃO & ASSISTENTE DE IA CONVERSACIONAL
  // ==========================================================================
  reindexPageForRag: (pageId) => {
    const state = get();
    const page = state.pages.find((p) => p.id === pageId);
    if (!page) return;

    const otherChunks = state.ragChunks.filter((c) => c.pageId !== pageId);
    if (page.isInTrash || page.kind === "FOLDER") {
      set({ ragChunks: otherChunks });
      return;
    }

    const existingPageChunks = state.ragChunks.filter(
      (c) => c.pageId === pageId
    );
    const updatedPageChunks = buildSemanticChunksForPage({
      page,
      pageBlocks: state.blocks.filter((b) => b.pageId === pageId),
      syncedContainers: state.syncedContainers,
      databases: state.databases,
      properties: state.properties,
      rowCells: state.cellValues[pageId],
      canvasData: state.canvases?.[pageId],
      glossaryData: state.glossaries?.[pageId],
      existingChunks: existingPageChunks,
    });

    set({ ragChunks: [...otherChunks, ...updatedPageChunks] });
  },

  createAiConversation: (
    scopeType = "WORKSPACE",
    scopePageId = null,
    scopeDatabaseId = null
  ) => {
    const id = generateId("conv");
    const now = new Date().toISOString();
    const session: SamAiConversationSession = {
      id,
      title: "Nova conversa",
      scopeType,
      scopePageId,
      scopeDatabaseId,
      updatedAt: now,
      messages: [
        {
          id: generateId("msg_welcome"),
          role: "assistant",
          content:
            "Oi! Pode perguntar qualquer coisa sobre suas notas deste cofre ou tirar dúvidas sobre como usar o SAM.",
          groundedFound: true,
          createdAt: now,
        },
      ],
    };
    set((s) => ({
      aiConversations: [session, ...s.aiConversations],
      activeAiConversationId: id,
    }));
    get().persistToServer();
    return id;
  },

  updateAiConversationScope: (
    conversationId,
    scopeType,
    scopePageId = null,
    scopeDatabaseId = null
  ) => {
    set((s) => ({
      aiConversations: s.aiConversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              scopeType,
              scopePageId,
              scopeDatabaseId,
              updatedAt: new Date().toISOString(),
            }
          : c
      ),
    }));
    get().persistToServer();
  },

  appendAiChatMessage: (conversationId, message, targetVaultId) => {
    const nowIso = new Date().toISOString();
    const mapConvs = (convs: SamAiConversationSession[]) =>
      convs.map((c) => {
        if (c.id !== conversationId) return c;
        const shouldRename =
          c.messages.filter((m) => m.role === "user").length === 0 &&
          message.role === "user";
        return {
          ...c,
          title: shouldRename ? message.content.slice(0, 42) : c.title,
          updatedAt: nowIso,
          messages: [...c.messages, message],
        };
      });

    set((s) => {
      if (targetVaultId && targetVaultId !== s.activeVaultId) {
        const snap = s.vaultSnapshots[targetVaultId];
        if (!snap) return {};
        return {
          vaultSnapshots: {
            ...s.vaultSnapshots,
            [targetVaultId]: {
              ...snap,
              aiConversations: mapConvs(snap.aiConversations ?? []),
            },
          },
        };
      }
      return {
        aiConversations: mapConvs(s.aiConversations),
      };
    });
    get().persistToServer();
  },

  updateAiChatMessage: (
    conversationId,
    messageId,
    patch,
    persist = false,
    targetVaultId
  ) => {
    const nowIso = new Date().toISOString();
    const mapConvs = (convs: SamAiConversationSession[]) =>
      convs.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              updatedAt: nowIso,
              messages: c.messages.map((m) =>
                m.id === messageId ? { ...m, ...patch } : m
              ),
            }
          : c
      );

    rawSet((s) => {
      if (targetVaultId && targetVaultId !== s.activeVaultId) {
        const snap = s.vaultSnapshots[targetVaultId];
        if (!snap) return {};
        return {
          vaultSnapshots: {
            ...s.vaultSnapshots,
            [targetVaultId]: {
              ...snap,
              aiConversations: mapConvs(snap.aiConversations ?? []),
            },
          },
        };
      }
      return {
        aiConversations: mapConvs(s.aiConversations),
      };
    });
    if (persist) {
      get().persistToServer();
    }
  },

  confirmAiToolProposal: (conversationId, messageId, proposalId) => {
    const state = get();
    const conv = state.aiConversations.find((c) => c.id === conversationId);
    const msg = conv?.messages.find((m) => m.id === messageId);
    const proposal = msg?.toolProposals?.find((tp) => tp.id === proposalId);
    if (!proposal || proposal.status !== "AWAITING_CONFIRMATION") return;

    let resultSummary = "Pronto! Aplicado com sucesso.";
    let undoData: Record<string, unknown> = {};
    const args = proposal.arguments;

    const appendMarkdownLines = (pageId: string, lines: string[], replaceFirstEmpty: boolean) => {
      const createdBlockIds: string[] = [];
      const existingBlocks = get()
        .blocks.filter((b) => b.pageId === pageId && !b.parentBlockId)
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
      let lastId: string | null = existingBlocks[existingBlocks.length - 1]?.id ?? null;

      lines.forEach((rawLine, idx) => {
        const line = String(rawLine ?? "").trim();
        if (!line) return;
        const isH2 = line.startsWith("## ");
        const isH3 = line.startsWith("### ");
        const isQuote = line.startsWith("> ");
        const isTask = /^- \[[ x]\]\s*/i.test(line);
        const isChecked = /^- \[x\]\s*/i.test(line);
        const isBullet = !isTask && line.startsWith("- ");

        const text = isH3
          ? line.slice(4)
          : isH2
            ? line.slice(3)
            : isQuote
              ? line.slice(2)
              : isTask
                ? line.replace(/^- \[[ x]\]\s*/i, "")
                : isBullet
                  ? line.slice(2)
                  : line;

        const type: BlockType = isH3
          ? "HEADING_3"
          : isH2
            ? "HEADING_2"
            : isQuote
              ? "QUOTE"
              : isTask
                ? "TASK_ITEM"
                : isBullet
                  ? "BULLETED_LIST_ITEM"
                  : "PARAGRAPH";

        if (replaceFirstEmpty && idx === 0 && lastId) {
          get().updateBlock(lastId, {
            type,
            html: text,
            plainText: text,
            props: isTask ? { checked: isChecked } : {},
          });
        } else {
          const created = get().addBlock(
            pageId,
            lastId,
            type,
            isTask ? { checked: isChecked } : {},
            null,
            text
          );
          createdBlockIds.push(created.id);
          lastId = created.id;
        }
      });
      return createdBlockIds;
    };

    if (
      proposal.toolName === "CREATE_PAGE" ||
      proposal.toolName === "STRUCTURE_SUMMARY_PAGE"
    ) {
      const title = String(args.title || "Nova Nota");
      const lines = Array.isArray(args.paragraphs)
        ? (args.paragraphs as string[])
        : String(args.content || "")
            .split("\n")
            .filter(Boolean);
      const tags = Array.isArray(args.tags) ? (args.tags as string[]) : [];
      const icon = typeof args.icon === "string" && args.icon ? args.icon : "📝";

      let parentFolderId: string | null =
        typeof args.folderId === "string" && args.folderId ? args.folderId : null;
      let createdFolderId: string | null = null;
      if (!parentFolderId && typeof args.folderName === "string" && args.folderName.trim()) {
        const existingFolder = get().pages.find(
          (p) =>
            !p.isInTrash &&
            p.kind === "FOLDER" &&
            p.title.toLowerCase() === String(args.folderName).trim().toLowerCase()
        );
        if (existingFolder) {
          parentFolderId = existingFolder.id;
        } else {
          const f = get().createFolder(String(args.folderName).trim(), null);
          parentFolderId = f.id;
          createdFolderId = f.id;
        }
      }

      const page = get().createPage({
        title,
        parentPageId: parentFolderId,
        tags,
        navigate: true,
      });
      if (icon && icon !== "📝") {
        get().updatePage(page.id, { iconValue: icon });
      }
      if (lines.length > 0) {
        appendMarkdownLines(page.id, lines, true);
      }
      undoData = { createdPageId: page.id, createdFolderId };
      resultSummary = `Nota "${page.title}" criada e aberta!`;
    } else if (
      proposal.toolName === "APPEND_TO_NOTE" ||
      proposal.toolName === "APPEND_BLOCKS"
    ) {
      const pageId = String(args.pageId || "");
      const target = get().pages.find((p) => p.id === pageId && !p.isInTrash);
      const lines = Array.isArray(args.lines)
        ? (args.lines as string[])
        : Array.isArray(args.paragraphs)
          ? (args.paragraphs as string[])
          : [String(args.content || "")];
      if (target) {
        const createdBlockIds = appendMarkdownLines(target.id, lines, false);
        get().openPageInTab(target.id);
        undoData = { createdBlockIds };
        resultSummary = `Anotado em "${target.title}"!`;
      }
    } else if (proposal.toolName === "CREATE_DATABASE_ITEM") {
      const db =
        state.databases.find((d) => d.id === args.databaseId) ??
        state.databases[0];
      if (db) {
        const title = String(args.title || "Novo Item");
        const statusProp = state.properties.find(
          (p) => p.databaseId === db.id && p.type === "STATUS"
        );
        const dateProp = state.properties.find(
          (p) => p.databaseId === db.id && p.type === "DATE"
        );
        const initialCells: Record<string, SamCellValue> = {};
        if (statusProp && statusProp.options[0]) {
          initialCells[statusProp.id] = { optionId: statusProp.options[0].id };
        }
        if (dateProp && typeof args.dueDate === "string" && args.dueDate) {
          initialCells[dateProp.id] = { dateStart: args.dueDate };
        }
        const item = get().createPage({
          title,
          parentPageId: db.hostPageId,
          parentDatabaseId: db.id,
          initialCells,
          navigate: false,
        });
        get().setSidePeekPageId(item.id);
        undoData = { createdPageId: item.id };
        resultSummary = `"${item.title}" adicionado em "${db.name}"!`;
      }
    } else if (proposal.toolName === "ADD_TAGS") {
      const pageIds = Array.isArray(args.pageIds) ? (args.pageIds as string[]) : [];
      const tags = Array.isArray(args.tags) ? (args.tags as string[]) : [];
      const previousTagsByPage: Record<string, string[]> = {};
      for (const pid of pageIds) {
        const p = get().pages.find((x) => x.id === pid);
        if (!p) continue;
        previousTagsByPage[pid] = [...(p.tags ?? [])];
        for (const t of tags) get().addPageTag(pid, t);
      }
      undoData = { previousTagsByPage };
      resultSummary = `Tags ${tags.map((t) => `#${t}`).join(" ")} aplicadas em ${pageIds.length} nota(s)!`;
    } else if (proposal.toolName === "MOVE_TO_FOLDER") {
      const pageIds = Array.isArray(args.pageIds) ? (args.pageIds as string[]) : [];
      let folderId = typeof args.folderId === "string" && args.folderId ? args.folderId : null;
      let createdFolderId: string | null = null;
      if (!folderId) {
        const f = get().createFolder(String(args.folderName || "Nova Pasta"), null);
        folderId = f.id;
        createdFolderId = f.id;
      }
      const previousParents: Array<{ pageId: string; parentPageId: string | null }> = [];
      for (const pid of pageIds) {
        const p = get().pages.find((x) => x.id === pid);
        if (!p) continue;
        previousParents.push({ pageId: pid, parentPageId: p.parentPageId });
        get().moveSidebarItem(pid, folderId);
      }
      undoData = { previousParents, createdFolderId };
      resultSummary = `${pageIds.length} nota(s) movida(s) para "${String(args.folderName || "pasta")}"!`;
    } else if (proposal.toolName === "CREATE_FOLDER") {
      const folder = get().createFolder(String(args.folderName || "Nova Pasta"), null);
      undoData = { createdPageId: folder.id };
      resultSummary = `Pasta "${folder.title}" criada!`;
    } else if (proposal.toolName === "SET_REMINDER") {
      const beforeIds = new Set(get().reminders.map((r) => r.id));
      get().addReminder({
        pageId: String(args.pageId || state.activePageId || state.pages[0]?.id || ""),
        remindAt: String(args.remindAt || new Date().toISOString()),
        label: String(args.label || "Lembrete"),
      });
      const added = get().reminders.find((r) => !beforeIds.has(r.id));
      undoData = { reminderId: added?.id ?? null };
      resultSummary = `Lembrete "${String(args.label || "Lembrete")}" salvo!`;
    } else if (proposal.toolName === "CREATE_CANVAS_MAP") {
      const title = String(args.title || "Mapa Mental");
      const rawNodes = Array.isArray(args.nodes)
        ? (args.nodes as Array<{
            key: string;
            title: string;
            text?: string;
            linkedPageId?: string | null;
            color?: CanvasColorKey;
          }>)
        : [];
      const rawEdges = Array.isArray(args.edges)
        ? (args.edges as Array<{ fromKey: string; toKey: string; label?: string }>)
        : [];
      const canvasPage = get().createCanvasPage(title, null);
      const keyToNodeId = new Map<string, string>();
      const centerX = 460;
      const centerY = 260;
      const radiusX = 340;
      const radiusY = 210;

      rawNodes.forEach((n, idx) => {
        const isCenter = idx === 0;
        const angle = rawNodes.length > 1 ? ((idx - 1) / Math.max(1, rawNodes.length - 1)) * Math.PI * 2 : 0;
        const x = isCenter ? centerX : Math.round(centerX + Math.cos(angle) * radiusX);
        const y = isCenter ? centerY : Math.round(centerY + Math.sin(angle) * radiusY);
        const created = get().addCanvasNode(canvasPage.id, {
          type: n.linkedPageId ? "NOTE_CARD" : "TEXT_CARD",
          x,
          y,
          title: n.title,
          text: n.text || "",
          linkedPageId: n.linkedPageId ?? null,
          color: n.color ?? "cobalt",
        });
        keyToNodeId.set(n.key, created.id);
      });

      rawEdges.forEach((e) => {
        const fromId = keyToNodeId.get(e.fromKey);
        const toId = keyToNodeId.get(e.toKey);
        if (fromId && toId) {
          get().addCanvasEdge(canvasPage.id, fromId, toId, "cobalt", e.label || "");
        }
      });

      undoData = { createdPageId: canvasPage.id };
      resultSummary = `Mapa Mental "${canvasPage.title}" criado e aberto!`;
    } else if (proposal.toolName === "CREATE_GLOSSARY") {
      const title = String(args.title || "Novo Glossário").trim();
      const description = String(args.description || "").trim();
      const accentColor = (args.accentColor as CanvasColorKey) || "violet";
      const glossaryPage = get().createGlossaryPage(title, null, description, accentColor);
      const rawEntries = Array.isArray(args.entries)
        ? (args.entries as Array<{
            term: string;
            definition: string;
            category?: string;
            aliases?: string[];
          }>)
        : [];
      const count =
        rawEntries.length > 0
          ? get().importGlossaryEntries(glossaryPage.id, rawEntries)
          : 0;
      undoData = { createdPageId: glossaryPage.id };
      resultSummary = `Glossário "${glossaryPage.title}" criado${count > 0 ? ` com ${count} termo(s)` : ""}!`;
    } else if (proposal.toolName === "UPSERT_GLOSSARY_ENTRY") {
      const term = String(args.term || "").trim();
      const definition = String(args.definition || "").trim();
      const category = typeof args.category === "string" ? args.category.trim() : undefined;
      const aliases = Array.isArray(args.aliases)
        ? (args.aliases as string[]).map((a) => String(a).trim()).filter(Boolean)
        : undefined;
      let glossaryPageId = typeof args.glossaryPageId === "string" ? args.glossaryPageId : "";
      if (!glossaryPageId || !get().pages.some((p) => p.id === glossaryPageId && !p.isInTrash)) {
        const glossaryTitle = String(args.glossaryTitle || "").trim();
        const existingGlossary = get().pages.find(
          (p) =>
            !p.isInTrash &&
            p.kind === "GLOSSARY" &&
            (!glossaryTitle ||
              p.title.toLowerCase().includes(glossaryTitle.toLowerCase()))
        );
        if (existingGlossary) {
          glossaryPageId = existingGlossary.id;
        } else {
          const createdGlossary = get().createGlossaryPage(
            glossaryTitle || "Glossário Geral"
          );
          glossaryPageId = createdGlossary.id;
        }
      }
      const gData = get().glossaries?.[glossaryPageId];
      const existingEntry = gData?.entries.find(
        (e) => e.term.trim().toLowerCase() === term.toLowerCase()
      );
      if (existingEntry) {
        undoData = {
          glossaryUndo: {
            glossaryPageId,
            previousEntry: structuredClone(existingEntry),
          },
        };
        get().updateGlossaryEntry(glossaryPageId, existingEntry.id, {
          definition,
          ...(category !== undefined ? { category } : {}),
          ...(aliases !== undefined ? { aliases } : {}),
        });
        resultSummary = `Termo "${term}" atualizado no glossário!`;
      } else {
        const created = get().addGlossaryEntry(glossaryPageId, {
          term,
          definition,
          category,
          aliases,
        });
        if (created) {
          undoData = {
            glossaryUndo: {
              glossaryPageId,
              createdEntryId: created.id,
            },
          };
          resultSummary = `Termo "${term}" adicionado ao glossário!`;
        }
      }
    } else if (proposal.toolName === "DELETE_GLOSSARY_ENTRY") {
      const glossaryPageId = String(args.glossaryPageId || "");
      const entryId = String(args.entryId || "");
      const gData = get().glossaries?.[glossaryPageId];
      const prevEntry = gData?.entries.find((e) => e.id === entryId);
      if (prevEntry) {
        undoData = {
          glossaryUndo: {
            glossaryPageId,
            deletedEntry: structuredClone(prevEntry),
          },
        };
        get().deleteGlossaryEntry(glossaryPageId, entryId);
        resultSummary = `Termo "${prevEntry.term}" removido do glossário.`;
      }
    } else if (proposal.toolName === "LINK_NOTES") {
      const fromPage = get().pages.find((p) => p.id === args.fromPageId && !p.isInTrash);
      const toPage = get().pages.find((p) => p.id === args.toPageId && !p.isInTrash);
      if (fromPage && toPage) {
        const linkHtml = buildWikiHyperlinkHtml({
          pageId: toPage.id,
          targetTitle: toPage.title,
          displayText: toPage.title,
          icon: toPage.iconValue || "📝",
        });
        const existingBlocks = get()
          .blocks.filter((b) => b.pageId === fromPage.id && !b.parentBlockId)
          .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
        const lastId = existingBlocks[existingBlocks.length - 1]?.id ?? null;
        const created = get().addBlock(
          fromPage.id,
          lastId,
          "PARAGRAPH",
          {},
          null,
          `Relacionado: ${linkHtml}`
        );
        undoData = { createdBlockIds: [created.id] };
        resultSummary = `Conexão criada entre "${fromPage.title}" e "${toPage.title}"!`;
      }
    } else if (proposal.toolName === "ARCHIVE_NOTES") {
      const pageIds = Array.isArray(args.pageIds) ? (args.pageIds as string[]) : [];
      pageIds.forEach((pid) => get().movePageToTrash(pid));
      undoData = { archivedPageIds: pageIds };
      resultSummary = `${pageIds.length} nota(s) movida(s) para a Lixeira.`;
    } else if (proposal.toolName === "COMPLETE_TASKS") {
      const blockIds = Array.isArray(args.blockIds) ? (args.blockIds as string[]) : [];
      blockIds.forEach((bid) =>
        get().updateBlock(bid, { props: { checked: true } })
      );
      undoData = { completedBlockIds: blockIds };
      resultSummary = `${blockIds.length} tarefa(s) marcada(s) como concluída(s)!`;
    }

    set((s) => ({
      aiConversations: s.aiConversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === messageId
                  ? {
                      ...m,
                      toolProposals: m.toolProposals?.map((tp) =>
                        tp.id === proposalId
                          ? ({
                              ...tp,
                              status: "EXECUTED",
                              resultSummary,
                              undoData,
                            } as SamAiToolProposal)
                          : tp
                      ),
                    }
                  : m
              ),
            }
          : c
      ),
    }));
    get().persistToServer();
  },

  undoAiToolProposal: (conversationId, messageId, proposalId) => {
    const state = get();
    const conv = state.aiConversations.find((c) => c.id === conversationId);
    const msg = conv?.messages.find((m) => m.id === messageId);
    const proposal = msg?.toolProposals?.find((tp) => tp.id === proposalId);
    if (!proposal || proposal.status !== "EXECUTED") return;

    const u = proposal.undoData ?? {};
    if (typeof u.createdPageId === "string" && u.createdPageId) {
      get().movePageToTrash(u.createdPageId);
    }
    if (typeof u.createdFolderId === "string" && u.createdFolderId) {
      get().movePageToTrash(u.createdFolderId);
    }
    if (Array.isArray(u.createdBlockIds) && u.createdBlockIds.length > 0) {
      get().deleteBlocks(u.createdBlockIds as string[]);
    }
    if (u.previousTagsByPage && typeof u.previousTagsByPage === "object") {
      for (const [pid, prevTags] of Object.entries(
        u.previousTagsByPage as Record<string, string[]>
      )) {
        get().updatePage(pid, { tags: prevTags });
      }
    }
    if (Array.isArray(u.previousParents)) {
      for (const item of u.previousParents as Array<{
        pageId: string;
        parentPageId: string | null;
      }>) {
        get().moveSidebarItem(item.pageId, item.parentPageId);
      }
    }
    if (typeof u.reminderId === "string" && u.reminderId) {
      set((s) => ({
        reminders: s.reminders.filter((r) => r.id !== u.reminderId),
      }));
    }
    if (Array.isArray(u.archivedPageIds)) {
      (u.archivedPageIds as string[]).forEach((pid) =>
        get().restorePageFromTrash(pid)
      );
    }
    if (Array.isArray(u.completedBlockIds)) {
      (u.completedBlockIds as string[]).forEach((bid) =>
        get().updateBlock(bid, { props: { checked: false } })
      );
    }
    if (u.glossaryUndo && typeof u.glossaryUndo === "object") {
      const gu = u.glossaryUndo as {
        glossaryPageId: string;
        createdEntryId?: string;
        previousEntry?: SamGlossaryEntry;
        deletedEntry?: SamGlossaryEntry;
      };
      if (gu.createdEntryId) {
        get().deleteGlossaryEntry(gu.glossaryPageId, gu.createdEntryId);
      } else if (gu.previousEntry) {
        get().updateGlossaryEntry(gu.glossaryPageId, gu.previousEntry.id, {
          term: gu.previousEntry.term,
          definition: gu.previousEntry.definition,
          category: gu.previousEntry.category,
          aliases: gu.previousEntry.aliases,
        });
      } else if (gu.deletedEntry) {
        get().addGlossaryEntry(gu.glossaryPageId, {
          term: gu.deletedEntry.term,
          definition: gu.deletedEntry.definition,
          category: gu.deletedEntry.category,
          aliases: gu.deletedEntry.aliases,
          color: gu.deletedEntry.color,
          caseSensitive: gu.deletedEntry.caseSensitive,
        });
      }
    }

    set((s) => ({
      aiConversations: s.aiConversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === messageId
                  ? {
                      ...m,
                      toolProposals: m.toolProposals?.map((tp) =>
                        tp.id === proposalId
                          ? ({
                              ...tp,
                              status: "UNDONE",
                              resultSummary: "Ação desfeita.",
                            } as SamAiToolProposal)
                          : tp
                      ),
                    }
                  : m
              ),
            }
          : c
      ),
    }));
    get().persistToServer();
  },

  rejectAiToolProposal: (conversationId, messageId, proposalId) => {
    set((s) => ({
      aiConversations: s.aiConversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === messageId
                  ? {
                      ...m,
                      toolProposals: m.toolProposals?.map((tp) =>
                        tp.id === proposalId
                          ? {
                              ...tp,
                              status: "REJECTED",
                              resultSummary: "Cancelado.",
                            }
                          : tp
                      ),
                    }
                  : m
              ),
            }
          : c
      ),
    }));
    get().persistToServer();
  },

  setAiMessageFeedback: (conversationId, messageId, feedback) => {
    set((s) => ({
      aiConversations: s.aiConversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === messageId ? { ...m, feedback } : m
              ),
            }
          : c
      ),
    }));
    get().persistToServer();
  },

  deleteAiConversation: (conversationId) => {
    set((s) => {
      const remaining = s.aiConversations.filter((c) => c.id !== conversationId);
      if (remaining.length === 0) return s;
      return {
        aiConversations: remaining,
        activeAiConversationId:
          s.activeAiConversationId === conversationId
            ? remaining[0].id
            : s.activeAiConversationId,
      };
    });
    get().persistToServer();
  },
  };
});
