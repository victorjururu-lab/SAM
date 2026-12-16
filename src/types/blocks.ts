/**
 * Contratos fortemente tipados para a Árvore de Blocos, Atributos (Block.props),
 * Multi-Colunas (@dnd-kit), Blocos Sincronizados e Botões de Automação.
 */

export type SamColorToken =
  | "default"
  | "slate"
  | "stone"
  | "amber"
  | "orange"
  | "emerald"
  | "teal"
  | "cobalt"
  | "violet"
  | "magenta"
  | "crimson";

export interface BaseBlockProps {
  textColor?: SamColorToken;
  backgroundColor?: SamColorToken;
}

export interface TaskItemBlockProps extends BaseBlockProps {
  checked: boolean;
  completedAt?: string;
}

export interface ToggleBlockProps extends BaseBlockProps {
  defaultOpen?: boolean;
}

export interface CalloutBlockProps extends BaseBlockProps {
  iconType: "EMOJI" | "LUCIDE";
  iconValue: string;
  accentColor: SamColorToken;
}

export interface ColumnListBlockProps {
  gapPx?: number;
}

export interface ColumnBlockProps {
  /** Proporção relativa da largura da coluna (ex: 0.5 e 0.5 para 2 colunas iguais; soma = 1.0) */
  widthRatio: number;
  minWidthPx?: number;
}

export interface CodeBlockProps {
  language: string;
  wrapLines: boolean;
  caption?: string;
  showLineNumbers?: boolean;
}

export interface EquationBlockProps {
  latex: string;
}

export interface MediaBlockProps {
  assetId?: string;
  url: string;
  caption?: string;
  /** Largura percentual ou em pixels no editor redimensionável */
  widthPercent?: number;
  alignment?: "left" | "center" | "right";
  mimeType?: string;
  fileSizeBytes?: number;
}

export interface WebBookmarkBlockProps {
  url: string;
  title?: string;
  description?: string;
  faviconUrl?: string;
  previewImageUrl?: string;
  siteName?: string;
}

export type AutomationStep =
  | {
      id: string;
      action: "INSERT_BLOCKS";
      target: "BELOW_BUTTON" | "TOP_OF_PAGE" | "BOTTOM_OF_PAGE";
      blocksTemplate: Array<{ type: string; content: unknown; props?: unknown }>;
    }
  | {
      id: string;
      action: "CREATE_PAGE";
      parentPageId?: string;
      targetDatabaseId?: string;
      titleTemplate: string;
      initialProperties?: Record<string, unknown>;
    }
  | {
      id: string;
      action: "UPDATE_CURRENT_PAGE_PROPERTIES";
      propertyPatch: Record<string, unknown>;
    };

export interface AutomationButtonBlockProps {
  label: string;
  icon?: string;
  confirmBeforeRun?: boolean;
  steps: AutomationStep[];
}

export interface InlineMentionPayload {
  kind: "PAGE" | "USER" | "DATE";
  targetId?: string;
  dateISO?: string;
  hasReminder?: boolean;
  reminderOffsetMinutes?: number;
}
