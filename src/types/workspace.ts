import type { SamColorToken, AutomationStep } from "./blocks";
import type {
  FilterGroup,
  SortRule,
  VisiblePropertySetting,
  TableColumnCalculation,
  NumberPropertyConfig,
  RollupPropertyConfig,
  FormulaPropertyConfig,
  AiAutofillPropertyConfig,
} from "./database";

export type PageVisibility = "PRIVATE" | "TEAMSPACE" | "WORKSPACE" | "PUBLIC_READ";
export type IconType = "NONE" | "EMOJI" | "LUCIDE" | "IMAGE";
export type CoverType = "NONE" | "COLOR" | "GRADIENT" | "IMAGE";
export type PageFontFamily = "SANS" | "SERIF" | "MONO";

/** Tipo amigável do item na árvore do cofre */
export type VaultItemKind = "NOTE" | "FOLDER" | "CANVAS" | "COLLECTION" | "GLOSSARY";

export type BlockType =
  | "PARAGRAPH"
  | "HEADING_1"
  | "HEADING_2"
  | "HEADING_3"
  | "HEADING_4"
  | "HEADING_5"
  | "HEADING_6"
  | "BULLETED_LIST_ITEM"
  | "NUMBERED_LIST_ITEM"
  | "TASK_ITEM"
  | "TOGGLE"
  | "TOGGLE_HEADING_1"
  | "TOGGLE_HEADING_2"
  | "TOGGLE_HEADING_3"
  | "QUOTE"
  | "DIVIDER"
  | "CALLOUT"
  | "TABLE_OF_CONTENTS"
  | "COLUMN_LIST"
  | "COLUMN"
  | "SYNCED_BLOCK_SOURCE"
  | "SYNCED_BLOCK_REFERENCE"
  | "SIMPLE_TABLE"
  | "EQUATION_BLOCK"
  | "CODE_BLOCK"
  | "AUTOMATION_BUTTON"
  | "IMAGE"
  | "PDF_EMBED"
  | "VIDEO"
  | "AUDIO"
  | "FILE_ATTACHMENT"
  | "WEB_BOOKMARK"
  | "EMBED"
  | "SUBPAGE"
  | "INLINE_DATABASE"
  | "LINKED_DATABASE_VIEW";

export type PropertyType =
  | "TITLE"
  | "TEXT"
  | "NUMBER"
  | "SELECT"
  | "MULTI_SELECT"
  | "STATUS"
  | "DATE"
  | "PERSON"
  | "FILES"
  | "CHECKBOX"
  | "URL"
  | "EMAIL"
  | "PHONE"
  | "RELATION"
  | "ROLLUP"
  | "FORMULA"
  | "AUTO_ID"
  | "CREATED_TIME"
  | "CREATED_BY"
  | "LAST_EDITED_TIME"
  | "LAST_EDITED_BY"
  | "AI_SUMMARY"
  | "AI_KEYWORDS"
  | "AI_CUSTOM_PROMPT";

export type StatusGroup = "TODO" | "IN_PROGRESS" | "COMPLETE";

/** Todas as 7 Visualizações incluindo Gráficos (CHART) */
export type DatabaseViewType =
  | "TABLE"
  | "BOARD"
  | "TIMELINE"
  | "CALENDAR"
  | "LIST"
  | "GALLERY"
  | "CHART";

export interface SamUser {
  id: string;
  name: string;
  email: string;
  avatarColor: string;
  role: "OWNER" | "ADMIN" | "MEMBER" | "GUEST";
}

export interface SamTeamspace {
  id: string;
  name: string;
  description?: string;
  iconValue: string;
  accessLevel: "OPEN" | "CLOSED" | "PRIVATE";
  sortOrder: string;
}

export interface SamPage {
  id: string;
  workspaceId: string;
  /** Tipo amigável: Pasta, Nota, Quadro Branco (Canvas) ou Coleção */
  kind?: VaultItemKind;
  /** Apelidos (Aliases) para encontrar e linkar a nota por sinônimos ou plurais */
  aliases?: string[];
  /** Tags (#tag) organizacionais da nota */
  tags?: string[];

  teamspaceId: string | null;
  parentPageId: string | null;
  parentDatabaseId: string | null;
  parentItemPageId: string | null;
  ancestryPath: string;
  sortOrder: string;

  title: string;
  visibility: PageVisibility;
  iconType: IconType;
  iconValue: string | null;
  coverType: CoverType;
  coverValue: string | null;
  coverPositionY: number;
  /** Modo de exibição da imagem de capa: cortada (padrão) ou tamanho real (expande ao rolar para cima) */
  coverSizeMode?: "CROPPED" | "FULL";
  fontFamily: PageFontFamily;
  smallText: boolean;
  fullWidth: boolean;
  isLocked: boolean;
  showBacklinks: boolean;
  showTableOfContents: boolean;

  isFavorite: boolean;
  isTemplate: boolean;
  templateCategory?: string | null;
  autoIdNumber?: number | null;

  isInTrash: boolean;
  trashedAt?: string | null;
  trashedById?: string | null;
  trashBatchId?: string | null;

  ownerId: string;
  createdById: string;
  lastEditedById: string;
  createdAt: string;
  updatedAt: string;
}

export interface SamBlockPropsBag {
  textColor?: SamColorToken;
  backgroundColor?: SamColorToken;
  checked?: boolean;
  open?: boolean;
  iconType?: "EMOJI" | "LUCIDE";
  iconValue?: string;
  accentColor?: SamColorToken;
  widthRatio?: number;
  language?: string;
  wrapLines?: boolean;
  caption?: string;
  latex?: string;
  url?: string;
  fileName?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  widthPercent?: number;
  alignment?: "left" | "center" | "right";
  bookmarkTitle?: string;
  bookmarkDescription?: string;
  bookmarkSiteName?: string;
  tableRows?: string[][];
  hasHeaderRow?: boolean;
  buttonLabel?: string;
  automationSteps?: AutomationStep[];
}

export interface SamBlock {
  id: string;
  pageId: string;
  parentBlockId: string | null;
  type: BlockType;
  sortOrder: string;
  html: string;
  plainText: string;
  props: SamBlockPropsBag;
  syncedContainerId?: string | null;
  targetPageId?: string | null;
  inlineDatabaseId?: string | null;
  linkedViewId?: string | null;
  createdById: string;
  lastEditedById: string;
  createdAt: string;
  updatedAt: string;
}

export interface SamSyncedBlockItem {
  id: string;
  type: Exclude<
    BlockType,
    "COLUMN_LIST" | "COLUMN" | "SYNCED_BLOCK_SOURCE" | "SYNCED_BLOCK_REFERENCE"
  >;
  html: string;
  plainText: string;
  props: SamBlockPropsBag;
}

export interface SamSyncedContainer {
  id: string;
  workspaceId: string;
  originPageId: string;
  items: SamSyncedBlockItem[];
  updatedAt: string;
}

export interface SamCommentMessage {
  id: string;
  authorId: string;
  text: string;
  reactions: Record<string, string[]>;
  createdAt: string;
}

export interface SamCommentThread {
  id: string;
  pageId: string;
  blockId?: string | null;
  inlineAnchorId?: string | null;
  quotedText?: string | null;
  isResolved: boolean;
  createdAt: string;
  messages: SamCommentMessage[];
}

export interface SamPageVersion {
  id: string;
  pageId: string;
  versionNumber: number;
  title: string;
  blocksSnapshot: SamBlock[];
  propertiesSnapshot?: Record<string, SamCellValue>;
  reason: "AUTO_SAVE" | "MANUAL_CHECKPOINT" | "PRE_RESTORE" | "AI_MUTATION";
  authorId: string;
  createdAt: string;
}

export interface SamReminder {
  id: string;
  userId: string;
  pageId: string;
  blockId?: string | null;
  remindAt: string;
  label: string;
  triggered: boolean;
}

export interface SamPropertyOption {
  id: string;
  name: string;
  color: SamColorToken;
  statusGroup?: StatusGroup;
  sortOrder: string;
}

export interface SamDatabaseProperty {
  id: string;
  databaseId: string;
  name: string;
  type: PropertyType;
  sortOrder: string;
  isHidden?: boolean;
  options: SamPropertyOption[];
  relationTargetDatabaseId?: string | null;
  pairedRelationPropertyId?: string | null;
  numberConfig?: NumberPropertyConfig;
  rollupConfig?: RollupPropertyConfig;
  formulaConfig?: FormulaPropertyConfig;
  aiConfig?: AiAutofillPropertyConfig;
}

export interface SamFileAttachmentItem {
  id: string;
  name: string;
  url: string;
  mimeType: string;
  sizeBytes?: number;
}

export interface SamCellValue {
  text?: string;
  number?: number | null;
  boolean?: boolean;
  dateStart?: string | null;
  dateEnd?: string | null;
  includeTime?: boolean;
  hasReminder?: boolean;
  optionId?: string | null;
  optionIds?: string[];
  userIds?: string[];
  files?: SamFileAttachmentItem[];
  relationPageIds?: string[];
  aiStatus?: "IDLE" | "GENERATING" | "COMPLETED" | "ERROR";
  aiGeneratedAt?: string;
}

export interface SamDatabaseView {
  id: string;
  databaseId: string;
  hostPageId?: string | null;
  isLinkedView: boolean;
  name: string;
  type: DatabaseViewType;
  sortOrder: string;
  filterTree: FilterGroup;
  sorts: SortRule[];
  groupByPropertyId?: string | null;
  subGroupByPropertyId?: string | null;
  datePropertyId?: string | null;
  endDatePropertyId?: string | null;
  dependencyPropertyId?: string | null;
  visibleProperties: VisiblePropertySetting[];
  calculations: Record<string, TableColumnCalculation>;
  layoutOptions: Record<string, unknown>;
}

export interface SamDatabase {
  id: string;
  workspaceId: string;
  hostPageId: string;
  displayMode: "INLINE" | "FULL_PAGE";
  name: string;
  description?: string;
  iconValue: string;
  autoIdPrefix: string;
  autoIdCounter: number;
  isSubItemsEnabled: boolean;
  defaultTemplatePageId?: string | null;
  isInTrash: boolean;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// CANVAS (QUADRO BRANCO INFINITO BIDIMENSIONAL)
// ============================================================================
export type CanvasNodeType =
  | "TEXT_CARD"
  | "NOTE_CARD"
  | "IMAGE_CARD"
  | "PDF_CARD"
  | "WEBSITE_CARD"
  | "GROUP_CARD";

export type CanvasAnchorSide = "top" | "right" | "bottom" | "left";

export type CanvasColorKey =
  | "default"
  | "amber"
  | "emerald"
  | "cobalt"
  | "rose"
  | "violet"
  | "teal";

export interface SamCanvasNode {
  id: string;
  canvasPageId: string;
  type: CanvasNodeType;
  x: number;
  y: number;
  width: number;
  height: number;
  color: CanvasColorKey;
  title?: string;
  /** Em TEXT_CARD: `false` = caixa de texto minimalista sem cabeçalho; `true` = caixa com barra de título */
  hasHeader?: boolean;
  /** Tamanho da fonte (px) do texto na caixa do Canvas */
  fontSize?: number;
  /** Ordem de empilhamento (camada) do cartão no Canvas */
  zIndex?: number;
  text?: string;
  linkedPageId?: string | null;
  url?: string;
}

export interface SamCanvasEdge {
  id: string;
  canvasPageId: string;
  fromNodeId: string;
  toNodeId: string;
  fromSide?: CanvasAnchorSide;
  toSide?: CanvasAnchorSide;
  color: CanvasColorKey;
  label?: string;
}

export interface SamCanvasBoardData {
  nodes: SamCanvasNode[];
  edges: SamCanvasEdge[];
  viewport?: { x: number; y: number; zoom: number };
}

// ============================================================================
// GLOSSÁRIOS PERSONALIZADOS (TERMOS & DEFINIÇÕES COM TOOLTIP EM NOTAS E CANVAS)
// ============================================================================
export interface SamGlossaryEntry {
  id: string;
  term: string;
  /** Variações / apelidos / plurais que também exibem o significado */
  aliases?: string[];
  /** Definição ou explicação escrita pelo usuário */
  definition: string;
  /** Categoria opcional (ex.: "Raça", "Lugar", "Magia", "Conceito") */
  category?: string;
  /** Cor opcional de destaque da palavra */
  color?: CanvasColorKey;
  /** Diferenciar maiúsculas de minúsculas (padrão: false) */
  caseSensitive?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SamGlossaryData {
  glossaryPageId: string;
  /** Descrição ou gênero do glossário (ex.: "RPG Fantasia", "Termos Técnicos") */
  description?: string;
  /** Cor padrão dos termos deste glossário quando não sobrescrita na entrada */
  accentColor?: CanvasColorKey;
  entries: SamGlossaryEntry[];
  updatedAt: string;
}

// ============================================================================
// NAVEGAÇÃO EM ABAS, PAINÉIS DIVIDIDOS & SALVAMENTO DE LAYOUTS (WORKSPACES)
// ============================================================================
export type TabTargetKind = "PAGE" | "GRAPH_GLOBAL" | "TASKS_INBOX" | "HOME";

export interface SamOpenTab {
  id: string;
  kind: TabTargetKind;
  pageId?: string;
  title: string;
  icon?: string;
  pinned: boolean;
}

export interface SamWorkspacePane {
  id: string;
  tabs: SamOpenTab[];
  activeTabId: string;
}

export type SplitDirection = "NONE" | "VERTICAL" | "HORIZONTAL";

export interface SamSavedWindowLayout {
  id: string;
  name: string;
  splitDirection: SplitDirection;
  splitRatio: number;
  panes: SamWorkspacePane[];
  createdAt: string;
}

// ============================================================================
// RAG & ASSISTENTE DE IA CONVERSACIONAL
// ============================================================================
export interface SamRagChunk {
  id: string;
  workspaceId: string;
  pageId: string;
  databaseId: string | null;
  blockId: string | null;
  ancestryPath: string;
  headingBreadcrumb: string;
  content: string;
  contentHash: string;
  embedding: number[];
  updatedAt: string;
}

export interface SamAiCitationItem {
  citationIndex: number;
  pageId: string;
  pageTitle: string;
  blockId: string | null;
  headingBreadcrumb?: string;
  quoteSnippet: string;
  score: number;
}

export type SamAiToolName =
  | "CREATE_PAGE"
  | "APPEND_BLOCKS"
  | "CREATE_DATABASE_ITEM"
  | "UPDATE_DATABASE_ITEM"
  | "STRUCTURE_SUMMARY_PAGE"
  | "APPEND_TO_NOTE"
  | "ADD_TAGS"
  | "MOVE_TO_FOLDER"
  | "CREATE_FOLDER"
  | "SET_REMINDER"
  | "CREATE_CANVAS_MAP"
  | "CREATE_GLOSSARY"
  | "UPSERT_GLOSSARY_ENTRY"
  | "DELETE_GLOSSARY_ENTRY"
  | "LINK_NOTES"
  | "ARCHIVE_NOTES"
  | "COMPLETE_TASKS";

export interface SamAiToolProposal {
  id: string;
  toolName: SamAiToolName;
  previewSummary: string;
  /** Prévia legível (linhas) do que será feito, exibida antes de confirmar */
  previewLines?: string[];
  arguments: Record<string, unknown>;
  status: "AWAITING_CONFIRMATION" | "EXECUTED" | "REJECTED" | "FAILED" | "UNDONE";
  resultSummary?: string;
  /** Dados para desfazer a ação com 1 clique */
  undoData?: Record<string, unknown>;
}

export type SamAiConfidence = "HIGH" | "MEDIUM" | "LOW" | "NONE";

export interface SamAiChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: SamAiCitationItem[];
  toolProposals?: SamAiToolProposal[];
  groundedFound?: boolean;
  /** Nível de confiança da resposta com base nas notas encontradas */
  confidence?: SamAiConfidence;
  /** Avaliação do usuário (👍 / 👎) */
  feedback?: "UP" | "DOWN" | null;
  /** Anexos enviados pelo usuário (imagens, PDFs, transcrições) */
  attachments?: Array<{ name: string; mimeType: string }>;
  /** Etapas que o assistente percorreu (para "Por que respondeu isso?") */
  reasoningSteps?: string[];
  /** Ainda recebendo texto (streaming) */
  pending?: boolean;
  /** Qual motor gerou a resposta (ex: "IA Local · Leve", "IA Local · Padrão", "Gemini 2.5 Flash") */
  engineLabel?: string;
  createdAt: string;
}

export interface SamAiConversationSession {
  id: string;
  title: string;
  scopeType: "WORKSPACE" | "PAGE_SUBTREE" | "DATABASE";
  scopePageId?: string | null;
  scopeDatabaseId?: string | null;
  messages: SamAiChatMessage[];
  updatedAt: string;
}

// ============================================================================
// COFRES ISOLADOS (VAULTS)
// ============================================================================
export interface SamVaultMeta {
  id: string;
  name: string;
  icon: string;
  description: string;
  diskPath?: string;
  accentColor: string;
  createdAt: string;
}

export interface SamWorkspaceSnapshot {
  /** Versão do formato para migração suave de estados antigos */
  schemaVersion?: number;
  workspace: {
    id: string;
    name: string;
    slug: string;
    iconValue: string;
  };
  currentUserId: string;
  users: SamUser[];
  teamspaces: SamTeamspace[];
  pages: SamPage[];
  blocks: SamBlock[];
  syncedContainers: SamSyncedContainer[];
  databases: SamDatabase[];
  properties: SamDatabaseProperty[];
  cellValues: Record<string, Record<string, SamCellValue>>;
  views: SamDatabaseView[];
  /** Quadros brancos infinitos deste cofre (canvasPageId -> dados) */
  canvases?: Record<string, SamCanvasBoardData>;
  /** Glossários personalizados deste cofre (glossaryPageId -> dados) */
  glossaries?: Record<string, SamGlossaryData>;
  /** Estado das abas, telas divididas e layouts salvos deste cofre */
  windowState?: {
    splitDirection: SplitDirection;
    splitRatio: number;
    panes: SamWorkspacePane[];
    focusedPaneId: string;
    savedLayouts: SamSavedWindowLayout[];
  };
  comments: SamCommentThread[];
  versions: SamPageVersion[];
  reminders: SamReminder[];
  ragChunks: SamRagChunk[];
  aiConversations: SamAiConversationSession[];
}

export interface SamMultiVaultStorage {
  schemaVersion: 2;
  activeVaultId: string;
  vaultsMeta: SamVaultMeta[];
  vaultSnapshots: Record<string, SamWorkspaceSnapshot>;
  /** Revisão monotônica no servidor para detectar conflitos entre PC e celular */
  revision?: number;
  updatedAt?: string;
  /** Identificador do último aparelho/gravação para evitar conflitos falsos em retries do mesmo dispositivo */
  lastDeviceId?: string;
  lastSaveId?: string;
}
