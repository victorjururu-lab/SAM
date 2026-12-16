/**
 * Contratos fortemente tipados para o Motor de Bancos de Dados Relacionais:
 * Configurações de Propriedades, Filtros Recursivos (E/OU), Ordenações,
 * Rollups, Fórmulas, AI Autofill e todas as 6 Visualizações (Views).
 */

export type NumberFormatType =
  | "PLAIN"
  | "NUMBER_WITH_COMMAS"
  | "PERCENT"
  | "CURRENCY_BRL"
  | "CURRENCY_USD"
  | "CURRENCY_EUR";

export type NumberVisualDisplay = "NUMBER" | "PROGRESS_BAR" | "PROGRESS_RING";

export interface NumberPropertyConfig {
  format: NumberFormatType;
  visual: NumberVisualDisplay;
  divideBy?: number;
  color?: string;
  showNumberLabel?: boolean;
}

export type RollupAggregation =
  | "SHOW_ORIGINAL"
  | "SHOW_UNIQUE"
  | "COUNT_ALL"
  | "COUNT_VALUES"
  | "COUNT_UNIQUE"
  | "COUNT_EMPTY"
  | "COUNT_NOT_EMPTY"
  | "PERCENT_EMPTY"
  | "PERCENT_NOT_EMPTY"
  | "PERCENT_CHECKED"
  | "PERCENT_UNCHECKED"
  | "SUM"
  | "AVERAGE"
  | "MEDIAN"
  | "MIN"
  | "MAX"
  | "RANGE"
  | "EARLIEST_DATE"
  | "LATEST_DATE"
  | "DATE_RANGE_DAYS";

export interface RollupPropertyConfig {
  relationPropertyId: string;
  targetPropertyId: string;
  aggregation: RollupAggregation;
}

export type FormulaReturnType = "TEXT" | "NUMBER" | "BOOLEAN" | "DATE";

export interface FormulaPropertyConfig {
  expression: string;
  returnType: FormulaReturnType;
  referencedPropertyIds: string[];
}

export interface AiAutofillPropertyConfig {
  mode: "SUMMARY" | "KEYWORDS" | "CUSTOM_PROMPT";
  customPrompt?: string;
  autoUpdateOnPageEdit: boolean;
  includePropertiesContext: boolean;
}

// ============================================================================
// Motor de Filtros Avançados (Grupos Recursivos com lógica E / OU)
// ============================================================================

export type FilterOperator =
  | "eq"
  | "neq"
  | "contains"
  | "not_contains"
  | "starts_with"
  | "ends_with"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "between"
  | "is_empty"
  | "is_not_empty"
  | "date_is_today"
  | "date_is_past_week"
  | "date_is_next_week";

export interface FilterCondition {
  kind: "CONDITION";
  id: string;
  propertyId: string;
  operator: FilterOperator;
  value?: unknown;
  secondaryValue?: unknown;
}

export interface FilterGroup {
  kind: "GROUP";
  id: string;
  logicalOperator: "AND" | "OR";
  children: Array<FilterCondition | FilterGroup>;
}

export interface SortRule {
  propertyId: string;
  direction: "asc" | "desc";
}

// ============================================================================
// Configurações de Layout das 6 Visualizações (DatabaseView.layoutOptions)
// ============================================================================

export type TableColumnCalculation =
  | "NONE"
  | "COUNT_ALL"
  | "COUNT_VALUES"
  | "COUNT_UNIQUE"
  | "COUNT_EMPTY"
  | "PERCENT_CHECKED"
  | "SUM"
  | "AVERAGE"
  | "MEDIAN"
  | "MIN"
  | "MAX";

export interface VisiblePropertySetting {
  propertyId: string;
  visible: boolean;
  widthPx?: number;
  wrapContent?: boolean;
  frozen?: boolean;
}

export interface BoardViewLayoutOptions {
  cardPreview: "NONE" | "PAGE_COVER" | "PAGE_CONTENT" | "FILES_PROPERTY";
  cardSize: "SMALL" | "MEDIUM" | "LARGE";
  hideEmptyGroups: boolean;
  colorColumnsByOption: boolean;
}

export interface TimelineViewLayoutOptions {
  zoomLevel: "HOURS" | "DAYS" | "WEEKS" | "MONTHS" | "QUARTERS" | "YEARS";
  showSideTable: boolean;
  showDependencies: boolean;
}

export interface CalendarViewLayoutOptions {
  mode: "MONTH" | "WEEK";
  showWeekends: boolean;
}

export interface GalleryViewLayoutOptions {
  cardPreview: "NONE" | "PAGE_COVER" | "PAGE_CONTENT" | "FILES_PROPERTY";
  previewFilesPropertyId?: string;
  cardSize: "SMALL" | "MEDIUM" | "LARGE";
  fitImage: boolean;
}
