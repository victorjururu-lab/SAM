"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Calendar,
  Eye,
  EyeOff,
  Filter,
  GanttChartSquare,
  Kanban,
  LayoutGrid,
  List,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Table,
  Trash2,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { samConfirm } from "@/stores/dialog-store";
import type {
  DatabaseViewType,
  PropertyType,
  SamDatabase,
  SamDatabaseProperty,
  SamDatabaseView,
} from "@/types/workspace";
import type {
  FilterCondition,
  FilterGroup,
  FilterOperator,
  NumberFormatType,
  NumberVisualDisplay,
  RollupAggregation,
} from "@/types/database";
import { cn, generateId } from "@/lib/utils/cn";
import { compareSortOrder } from "@/lib/utils/fractional";

export const VIEW_TYPE_META: Array<{
  type: DatabaseViewType;
  label: string;
  icon: React.ReactNode;
}> = [
  { type: "TABLE", label: "Tabela", icon: <Table className="w-3.5 h-3.5" /> },
  { type: "BOARD", label: "Quadro (Kanban)", icon: <Kanban className="w-3.5 h-3.5" /> },
  {
    type: "TIMELINE",
    label: "Linha do Tempo",
    icon: <GanttChartSquare className="w-3.5 h-3.5" />,
  },
  {
    type: "CALENDAR",
    label: "Calendário",
    icon: <Calendar className="w-3.5 h-3.5" />,
  },
  { type: "LIST", label: "Lista", icon: <List className="w-3.5 h-3.5" /> },
  {
    type: "GALLERY",
    label: "Galeria",
    icon: <LayoutGrid className="w-3.5 h-3.5" />,
  },
  {
    type: "CHART",
    label: "Gráficos",
    icon: <BarChart3 className="w-3.5 h-3.5 text-sam-ai" />,
  },
];

export const ALL_PROPERTY_TYPES: Array<{ type: PropertyType; label: string }> = [
  { type: "TEXT", label: "Texto" },
  { type: "NUMBER", label: "Número / Moeda / Progresso" },
  { type: "SELECT", label: "Seleção Única" },
  { type: "MULTI_SELECT", label: "Seleção Múltipla" },
  { type: "STATUS", label: "Status (A Fazer / Em Progresso / Concluído)" },
  { type: "DATE", label: "Data (Intervalo & Lembrete)" },
  { type: "PERSON", label: "Pessoa" },
  { type: "FILES", label: "Arquivos e Mídia" },
  { type: "CHECKBOX", label: "Checkbox" },
  { type: "URL", label: "URL" },
  { type: "EMAIL", label: "E-mail" },
  { type: "PHONE", label: "Telefone" },
  { type: "RELATION", label: "Relação Bidirecional" },
  { type: "ROLLUP", label: "Rollup (Agregado de Relação)" },
  { type: "FORMULA", label: "Fórmula" },
  { type: "AUTO_ID", label: "ID Automático" },
  { type: "AI_SUMMARY", label: "IA: Resumo Automático" },
  { type: "AI_KEYWORDS", label: "IA: Palavras-chave" },
  { type: "AI_CUSTOM_PROMPT", label: "IA: Prompt Customizado" },
  { type: "CREATED_TIME", label: "Criado em" },
  { type: "CREATED_BY", label: "Criado por" },
  { type: "LAST_EDITED_TIME", label: "Editado em" },
  { type: "LAST_EDITED_BY", label: "Editado por" },
];

interface ToolbarProps {
  database: SamDatabase;
  views: SamDatabaseView[];
  activeView: SamDatabaseView;
  properties: SamDatabaseProperty[];
  onSelectView: (viewId: string) => void;
  onOpenNewProperty: () => void;
}

export function DatabaseViewsToolbar({
  database,
  views,
  activeView,
  properties,
  onSelectView,
  onOpenNewProperty,
}: ToolbarProps) {
  const {
    pages,
    addDatabaseView,
    updateDatabaseView,
    deleteDatabaseView,
    updateDatabaseProperty,
    deleteDatabaseProperty,
    reorderDatabaseProperty,
    createPage,
    runAiAutofillProperty,
  } = useWorkspaceStore();

  const [addViewOpen, setAddViewOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [propsOpen, setPropsOpen] = useState(false);

  const templates = pages.filter((p) => p.isTemplate && !p.isInTrash);
  const aiProps = properties.filter(
    (p) =>
      p.type === "AI_SUMMARY" ||
      p.type === "AI_KEYWORDS" ||
      p.type === "AI_CUSTOM_PROMPT"
  );

  const filterCount = activeView.filterTree?.children?.length ?? 0;
  const sortCount = activeView.sorts?.length ?? 0;

  return (
    <div className="space-y-2 mb-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sam-border pb-2">
        {/* Abas de Múltiplas Views */}
        <div className="flex items-center gap-1 flex-wrap">
          {views.map((v) => {
            const meta = VIEW_TYPE_META.find((m) => m.type === v.type);
            const active = v.id === activeView.id;
            return (
              <div key={v.id} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => onSelectView(v.id)}
                  className={cn(
                    "flex items-center gap-1.5 px-2.5 py-1.5 rounded-sam-sm text-xs font-medium transition-colors",
                    active
                      ? "bg-sam-accent-soft text-sam-accent"
                      : "text-sam-ink-secondary hover:bg-sam-subtle"
                  )}
                >
                  {meta?.icon}
                  <span>{v.name}</span>
                </button>
                {active && views.length > 1 && !v.isLinkedView && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await samConfirm({
                        title: `Remover visualização "${v.name}"?`,
                        message:
                          "Os itens da coleção não serão apagados — apenas esta aba de visualização será removida.",
                        confirmLabel: "Remover",
                        danger: true,
                      });
                      if (ok) deleteDatabaseView(v.id);
                    }}
                    className="p-0.5 text-sam-ink-faint hover:text-sam-danger"
                    title="Remover visualização"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          {!activeView.isLinkedView && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setAddViewOpen((v) => !v)}
                className="flex items-center gap-1 px-2 py-1.5 rounded-sam-sm text-xs text-sam-ink-muted hover:bg-sam-subtle hover:text-sam-ink-primary"
              >
                <Plus className="w-3.5 h-3.5" />
                View
              </button>
              {addViewOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setAddViewOpen(false)}
                  />
                  <div className="absolute left-0 top-8 z-50 w-48 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float p-1.5 space-y-0.5 text-xs">
                    {VIEW_TYPE_META.map((vm) => (
                      <button
                        key={vm.type}
                        type="button"
                        onClick={() => {
                          const created = addDatabaseView(
                            database.id,
                            vm.type,
                            vm.label
                          );
                          onSelectView(created.id);
                          setAddViewOpen(false);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-primary"
                      >
                        {vm.icon}
                        <span>{vm.label}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {activeView.isLinkedView && (
            <select
              value={activeView.type}
              onChange={(e) =>
                updateDatabaseView(activeView.id, {
                  type: e.target.value as DatabaseViewType,
                })
              }
              className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-xs text-sam-ink-secondary"
            >
              {VIEW_TYPE_META.map((vm) => (
                <option key={vm.type} value={vm.type}>
                  Modo: {vm.label}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Controles: Filtro E/OU, Ordenação Múltipla, AI Autofill, + Propriedade, + Novo Item */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            className={cn(
              "flex items-center gap-1 px-2.5 py-1 rounded-sam-sm text-xs border transition-colors",
              filterCount > 0
                ? "border-sam-accent bg-sam-accent-soft text-sam-accent font-medium"
                : "border-sam-border bg-sam-surface text-sam-ink-secondary hover:bg-sam-subtle"
            )}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filtros {filterCount > 0 ? `(${filterCount})` : ""}</span>
          </button>

          <button
            type="button"
            onClick={() => setSortOpen((v) => !v)}
            className={cn(
              "flex items-center gap-1 px-2.5 py-1 rounded-sam-sm text-xs border transition-colors",
              sortCount > 0
                ? "border-sam-accent bg-sam-accent-soft text-sam-accent font-medium"
                : "border-sam-border bg-sam-surface text-sam-ink-secondary hover:bg-sam-subtle"
            )}
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span>Ordenar {sortCount > 0 ? `(${sortCount})` : ""}</span>
          </button>

          {aiProps.length > 0 && (
            <button
              type="button"
              onClick={() => {
                aiProps.forEach((ap) =>
                  runAiAutofillProperty(database.id, ap.id)
                );
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-sam-sm text-xs bg-sam-ai-soft text-sam-ai font-medium hover:opacity-90"
              title="Preencher automaticamente todas as linhas nas colunas de IA"
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI Autofill
            </button>
          )}

          <button
            type="button"
            onClick={() => setPropsOpen((v) => !v)}
            className={cn(
              "flex items-center gap-1 px-2.5 py-1 rounded-sam-sm text-xs border transition-colors",
              propsOpen
                ? "border-sam-accent bg-sam-accent-soft text-sam-accent font-medium"
                : "border-sam-border bg-sam-surface text-sam-ink-secondary hover:bg-sam-subtle"
            )}
            title="Renomear, reordenar, ocultar ou alterar tipo das colunas"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Propriedades</span>
          </button>

          <button
            type="button"
            onClick={onOpenNewProperty}
            className="flex items-center gap-1 px-2.5 py-1 rounded-sam-sm text-xs bg-sam-surface border border-sam-border text-sam-ink-secondary hover:text-sam-ink-primary"
          >
            <Plus className="w-3.5 h-3.5" />
            Coluna
          </button>

          <div className="inline-flex rounded-sam-sm overflow-hidden">
            <button
              type="button"
              onClick={() =>
                createPage({
                  title: "Novo Item",
                  parentPageId: database.hostPageId,
                  parentDatabaseId: database.id,
                })
              }
              className="flex items-center gap-1 px-3 py-1 bg-sam-accent text-sam-accent-foreground text-xs font-medium hover:bg-sam-accent-hover"
            >
              <Plus className="w-3.5 h-3.5" />
              Novo
            </button>
            {templates.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (!e.target.value) return;
                  createPage({
                    parentPageId: database.hostPageId,
                    parentDatabaseId: database.id,
                    templatePageId: e.target.value,
                  });
                }}
                title="Criar item a partir de Modelo"
                className="bg-sam-accent-hover text-white text-[11px] px-1 border-l border-white/20 focus:outline-none cursor-pointer"
              >
                <option value="">▾</option>
                {templates.map((t) => (
                  <option
                    key={t.id}
                    value={t.id}
                    className="bg-slate-900 text-white"
                  >
                    Modelo: {t.title}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Construtor de Filtros Avançados Recursivos (Grupos E / OU) */}
      {filterOpen && (
        <AdvancedFilterBuilderPanel
          filterTree={activeView.filterTree}
          properties={properties}
          onChange={(nextTree) =>
            updateDatabaseView(activeView.id, { filterTree: nextTree })
          }
          onClose={() => setFilterOpen(false)}
        />
      )}

      {/* Construtor de Ordenação Múltipla */}
      {sortOpen && (
        <div className="p-3 rounded-sam-md bg-sam-elevated border border-sam-border space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sam-ink-primary">
              Ordenação Múltipla
            </span>
            <button
              type="button"
              onClick={() => setSortOpen(false)}
              className="text-sam-ink-muted hover:text-sam-ink-primary"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {activeView.sorts.map((rule, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <select
                value={rule.propertyId}
                onChange={(e) => {
                  const next = [...activeView.sorts];
                  next[idx] = { ...rule, propertyId: e.target.value };
                  updateDatabaseView(activeView.id, { sorts: next });
                }}
                className="bg-sam-surface border border-sam-border rounded px-2 py-1"
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={rule.direction}
                onChange={(e) => {
                  const next = [...activeView.sorts];
                  next[idx] = {
                    ...rule,
                    direction: e.target.value as "asc" | "desc",
                  };
                  updateDatabaseView(activeView.id, { sorts: next });
                }}
                className="bg-sam-surface border border-sam-border rounded px-2 py-1"
              >
                <option value="asc">Crescente (A → Z / 0 → 9)</option>
                <option value="desc">Decrescente (Z → A / 9 → 0)</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  updateDatabaseView(activeView.id, {
                    sorts: activeView.sorts.filter((_, i) => i !== idx),
                  })
                }
                className="p-1 text-sam-ink-muted hover:text-sam-danger"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={() => {
              if (!properties[0]) return;
              updateDatabaseView(activeView.id, {
                sorts: [
                  ...activeView.sorts,
                  { propertyId: properties[0].id, direction: "asc" },
                ],
              });
            }}
            className="px-2.5 py-1 rounded bg-sam-subtle hover:bg-sam-border text-sam-ink-primary font-medium"
          >
            + Adicionar regra de ordenação
          </button>
        </div>
      )}

      {/* Gerenciador Completo de Propriedades / Colunas (Visibilidade, Ordem, Nome, Tipo e Exclusão) */}
      {propsOpen && (
        <div className="p-3 rounded-sam-md bg-sam-elevated border border-sam-border space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sam-ink-primary">
              Gerenciar Propriedades & Colunas desta Visualização
            </span>
            <button
              type="button"
              onClick={() => setPropsOpen(false)}
              className="text-sam-ink-muted hover:text-sam-ink-primary"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {properties
              .slice()
              .sort((a, b) => {
                if (a.type === "TITLE") return -1;
                if (b.type === "TITLE") return 1;
                return compareSortOrder(a.sortOrder, b.sortOrder);
              })
              .map((prop, idx, arr) => {
                const isTitle = prop.type === "TITLE";
                const visEntry = activeView.visibleProperties.find(
                  (vp) => vp.propertyId === prop.id
                );
                const isVisible = visEntry ? visEntry.visible !== false : true;
                const toggleVisibility = () => {
                  if (isTitle) return;
                  const exists = activeView.visibleProperties.some(
                    (vp) => vp.propertyId === prop.id
                  );
                  const nextVis = exists
                    ? activeView.visibleProperties.map((vp) =>
                        vp.propertyId === prop.id
                          ? { ...vp, visible: !isVisible }
                          : vp
                      )
                    : [
                        ...activeView.visibleProperties,
                        { propertyId: prop.id, visible: !isVisible, widthPx: 165 },
                      ];
                  updateDatabaseView(activeView.id, {
                    visibleProperties: nextVis,
                  });
                };

                return (
                  <div
                    key={prop.id}
                    className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 px-2 py-1.5 rounded-sam-sm bg-sam-surface border border-sam-border"
                  >
                    <button
                      type="button"
                      disabled={isTitle}
                      onClick={toggleVisibility}
                      title={
                        isTitle
                          ? "A coluna Título sempre fica visível"
                          : isVisible
                            ? "Ocultar coluna nesta visualização"
                            : "Mostrar coluna nesta visualização"
                      }
                      className={cn(
                        "p-1 rounded hover:bg-sam-subtle shrink-0",
                        isTitle
                          ? "opacity-35 cursor-not-allowed"
                          : isVisible
                            ? "text-sam-accent"
                            : "text-sam-ink-faint"
                      )}
                    >
                      {isVisible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <input
                      type="text"
                      value={prop.name}
                      onChange={(e) =>
                        updateDatabaseProperty(prop.id, { name: e.target.value })
                      }
                      className="flex-1 min-w-[110px] bg-sam-elevated border border-sam-border rounded px-2 py-1 text-xs text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                    />

                    {!isTitle ? (
                      <select
                        value={prop.type}
                        onChange={(e) =>
                          updateDatabaseProperty(prop.id, {
                            type: e.target.value as PropertyType,
                          })
                        }
                        className="bg-sam-elevated border border-sam-border rounded px-2 py-1 text-[11px] text-sam-ink-secondary max-w-[150px]"
                      >
                        {ALL_PROPERTY_TYPES.map((pt) => (
                          <option key={pt.type} value={pt.type}>
                            {pt.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="px-2 py-1 text-[10px] font-medium text-sam-ink-muted">
                        Título (Principal)
                      </span>
                    )}

                    {!isTitle && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx <= 1}
                          onClick={() =>
                            reorderDatabaseProperty(database.id, prop.id, "LEFT")
                          }
                          className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted disabled:opacity-30"
                          title="Mover para esquerda/cima"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx >= arr.length - 1}
                          onClick={() =>
                            reorderDatabaseProperty(database.id, prop.id, "RIGHT")
                          }
                          className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted disabled:opacity-30"
                          title="Mover para direita/baixo"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteDatabaseProperty(prop.id)}
                          className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-danger"
                          title="Excluir propriedade"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// CONSTRUTOR DE FILTROS AVANÇADOS (GRUPOS RECURSIVOS COM LÓGICA E / OU)
// ============================================================================
const OPERATORS_BY_KIND: Record<
  "TEXT" | "NUMBER" | "SELECT" | "CHECKBOX" | "DATE",
  Array<{ op: FilterOperator; label: string }>
> = {
  TEXT: [
    { op: "contains", label: "contém" },
    { op: "not_contains", label: "não contém" },
    { op: "eq", label: "é igual a" },
    { op: "neq", label: "é diferente de" },
    { op: "is_empty", label: "está vazio" },
    { op: "is_not_empty", label: "não está vazio" },
  ],
  NUMBER: [
    { op: "eq", label: "é igual a (=)" },
    { op: "neq", label: "é diferente de (≠)" },
    { op: "gt", label: "maior que (>)" },
    { op: "gte", label: "maior ou igual (≥)" },
    { op: "lt", label: "menor que (<)" },
    { op: "lte", label: "menor ou igual (≤)" },
    { op: "is_empty", label: "está vazio" },
    { op: "is_not_empty", label: "não está vazio" },
  ],
  SELECT: [
    { op: "eq", label: "é" },
    { op: "neq", label: "não é" },
    { op: "is_empty", label: "está vazio" },
    { op: "is_not_empty", label: "não está vazio" },
  ],
  CHECKBOX: [
    { op: "eq", label: "está" },
  ],
  DATE: [
    { op: "date_is_today", label: "é hoje" },
    { op: "date_is_past_week", label: "últimos 7 dias" },
    { op: "date_is_next_week", label: "próximos 7 dias" },
    { op: "eq", label: "é exatamente" },
    { op: "lt", label: "antes de" },
    { op: "gt", label: "depois de" },
    { op: "is_empty", label: "está vazio" },
    { op: "is_not_empty", label: "não está vazio" },
  ],
};

function getPropertyFilterKind(
  prop?: SamDatabaseProperty
): "TEXT" | "NUMBER" | "SELECT" | "CHECKBOX" | "DATE" {
  if (!prop) return "TEXT";
  if (prop.type === "NUMBER" || prop.type === "AUTO_ID") return "NUMBER";
  if (
    prop.type === "SELECT" ||
    prop.type === "STATUS" ||
    prop.type === "MULTI_SELECT"
  ) {
    return "SELECT";
  }
  if (prop.type === "CHECKBOX") return "CHECKBOX";
  if (
    prop.type === "DATE" ||
    prop.type === "CREATED_TIME" ||
    prop.type === "LAST_EDITED_TIME"
  ) {
    return "DATE";
  }
  return "TEXT";
}

function AdvancedFilterBuilderPanel({
  filterTree,
  properties,
  onChange,
  onClose,
}: {
  filterTree: FilterGroup;
  properties: SamDatabaseProperty[];
  onChange: (next: FilterGroup) => void;
  onClose: () => void;
}) {
  const renderGroup = (
    group: FilterGroup,
    onUpdateGroup: (g: FilterGroup) => void,
    isRoot = false
  ) => (
    <div
      className={cn(
        "space-y-2 rounded-sam-md p-2.5",
        isRoot
          ? "bg-sam-elevated border border-sam-border"
          : "bg-sam-surface border border-sam-borderStrong/60 ml-3"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-sam-ink-secondary">
            Combinar regras com:
          </span>
          <select
            value={group.logicalOperator}
            onChange={(e) =>
              onUpdateGroup({
                ...group,
                logicalOperator: e.target.value as "AND" | "OR",
              })
            }
            className="bg-sam-accent-soft text-sam-accent font-semibold rounded px-2 py-0.5 text-xs focus:outline-none"
          >
            <option value="AND">E (AND — Todas verdadeiras)</option>
            <option value="OR">OU (OR — Qualquer verdadeira)</option>
          </select>
        </div>
        {isRoot && (
          <button
            type="button"
            onClick={onClose}
            className="text-sam-ink-muted hover:text-sam-ink-primary"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {group.children.map((node, idx) => {
        if (node.kind === "GROUP") {
          return (
            <div key={node.id} className="relative">
              {renderGroup(node, (updatedSub) => {
                const next = [...group.children];
                next[idx] = updatedSub;
                onUpdateGroup({ ...group, children: next });
              })}
              <button
                type="button"
                onClick={() =>
                  onUpdateGroup({
                    ...group,
                    children: group.children.filter((_, i) => i !== idx),
                  })
                }
                className="mt-1 ml-3 text-[10px] text-sam-danger hover:underline"
              >
                Remover subgrupo
              </button>
            </div>
          );
        }

        const prop = properties.find((p) => p.id === node.propertyId);
        const kind = getPropertyFilterKind(prop);
        const allowedOps = OPERATORS_BY_KIND[kind];
        const noValueNeeded =
          node.operator === "is_empty" ||
          node.operator === "is_not_empty" ||
          node.operator === "date_is_today" ||
          node.operator === "date_is_past_week" ||
          node.operator === "date_is_next_week";

        return (
          <div key={node.id} className="flex flex-wrap items-center gap-1.5">
            <select
              value={node.propertyId}
              onChange={(e) => {
                const nextProp = properties.find((p) => p.id === e.target.value);
                const nextKind = getPropertyFilterKind(nextProp);
                const defaultOp = OPERATORS_BY_KIND[nextKind][0].op;
                const defaultVal =
                  nextKind === "CHECKBOX"
                    ? "true"
                    : nextKind === "SELECT"
                      ? nextProp?.options[0]?.id ?? ""
                      : "";
                const next = [...group.children];
                next[idx] = {
                  ...node,
                  propertyId: e.target.value,
                  operator: defaultOp,
                  value: defaultVal,
                };
                onUpdateGroup({ ...group, children: next });
              }}
              className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-xs"
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              value={
                allowedOps.some((o) => o.op === node.operator)
                  ? node.operator
                  : allowedOps[0].op
              }
              onChange={(e) => {
                const next = [...group.children];
                next[idx] = {
                  ...node,
                  operator: e.target.value as FilterOperator,
                };
                onUpdateGroup({ ...group, children: next });
              }}
              className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-xs"
            >
              {allowedOps.map((o) => (
                <option key={o.op} value={o.op}>
                  {o.label}
                </option>
              ))}
            </select>

            {!noValueNeeded && kind === "CHECKBOX" && (
              <select
                value={String(node.value ?? "true")}
                onChange={(e) => {
                  const next = [...group.children];
                  next[idx] = { ...node, value: e.target.value };
                  onUpdateGroup({ ...group, children: next });
                }}
                className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-xs"
              >
                <option value="true">Marcado (✓)</option>
                <option value="false">Desmarcado (☐)</option>
              </select>
            )}

            {!noValueNeeded && kind === "SELECT" && prop && prop.options.length > 0 && (
              <select
                value={String(node.value ?? "")}
                onChange={(e) => {
                  const next = [...group.children];
                  next[idx] = { ...node, value: e.target.value };
                  onUpdateGroup({ ...group, children: next });
                }}
                className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-xs min-w-[120px]"
              >
                <option value="">Escolher opção...</option>
                {prop.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            )}

            {!noValueNeeded &&
              (kind === "TEXT" ||
                kind === "NUMBER" ||
                kind === "DATE" ||
                (kind === "SELECT" && (!prop || prop.options.length === 0))) && (
                <input
                  type={
                    kind === "DATE"
                      ? "date"
                      : kind === "NUMBER"
                        ? "number"
                        : "text"
                  }
                  value={String(node.value ?? "")}
                  onChange={(e) => {
                    const next = [...group.children];
                    next[idx] = { ...node, value: e.target.value };
                    onUpdateGroup({ ...group, children: next });
                  }}
                  placeholder={kind === "NUMBER" ? "0" : "Valor..."}
                  className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-xs min-w-[130px] focus:outline-none focus:border-sam-accent"
                />
              )}

            <button
              type="button"
              onClick={() =>
                onUpdateGroup({
                  ...group,
                  children: group.children.filter((_, i) => i !== idx),
                })
              }
              className="p-1 text-sam-ink-muted hover:text-sam-danger"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            if (!properties[0]) return;
            const firstProp = properties[0];
            const kind = getPropertyFilterKind(firstProp);
            const firstOp = OPERATORS_BY_KIND[kind][0]?.op ?? "contains";
            const defaultVal =
              kind === "CHECKBOX"
                ? "true"
                : kind === "SELECT"
                  ? firstProp.options[0]?.id ?? ""
                  : "";
            const cond: FilterCondition = {
              kind: "CONDITION",
              id: generateId("flt"),
              propertyId: firstProp.id,
              operator: firstOp,
              value: defaultVal,
            };
            onUpdateGroup({ ...group, children: [...group.children, cond] });
          }}
          className="px-2 py-1 rounded bg-sam-subtle hover:bg-sam-border text-[11px] font-medium text-sam-ink-primary"
        >
          + Regra
        </button>

        <button
          type="button"
          onClick={() => {
            const sub: FilterGroup = {
              kind: "GROUP",
              id: generateId("fgrp"),
              logicalOperator: group.logicalOperator === "AND" ? "OR" : "AND",
              children: [],
            };
            onUpdateGroup({ ...group, children: [...group.children, sub] });
          }}
          className="px-2 py-1 rounded bg-sam-subtle hover:bg-sam-border text-[11px] text-sam-ink-secondary"
        >
          + Grupo aninhado (E/OU)
        </button>
      </div>
    </div>
  );

  return (
    <div className="text-xs">
      {renderGroup(filterTree, onChange, true)}
    </div>
  );
}

// ============================================================================
// MODAL DE CRIAÇÃO / CONFIGURAÇÃO DE PROPRIEDADE RELACIONAL (24 TIPOS)
// ============================================================================
export function NewPropertyModal({
  database,
  onClose,
}: {
  database: SamDatabase;
  onClose: () => void;
}) {
  const {
    databases,
    properties,
    addDatabaseProperty,
    updateDatabaseProperty,
  } = useWorkspaceStore();

  const [name, setName] = useState("");
  const [type, setType] = useState<PropertyType>("TEXT");
  const [targetDbId, setTargetDbId] = useState(databases[0]?.id ?? database.id);
  const [bidirectional, setBidirectional] = useState(true);
  const [numberFormat, setNumberFormat] = useState<NumberFormatType>("PLAIN");
  const [numberVisual, setNumberVisual] =
    useState<NumberVisualDisplay>("NUMBER");
  const [formulaExpr, setFormulaExpr] = useState(
    'if(prop("Esforço (h)") > 15, "Alto", "Normal")'
  );
  const [rollupRelId, setRollupRelId] = useState("");
  const [rollupTargetPropId, setRollupTargetPropId] = useState("");
  const [rollupAgg, setRollupAgg] = useState<RollupAggregation>("SUM");
  const [aiCustomPrompt, setAiCustomPrompt] = useState(
    "Identifique riscos técnicos e dependências em 1 frase."
  );

  const dbRelations = properties.filter(
    (p) => p.databaseId === database.id && p.type === "RELATION"
  );
  const selectedRel = dbRelations.find((r) => r.id === rollupRelId) ?? dbRelations[0];
  const targetDbProps = selectedRel?.relationTargetDatabaseId
    ? properties.filter(
        (p) => p.databaseId === selectedRel.relationTargetDatabaseId
      )
    : [];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          const finalName =
            name.trim() ||
            ALL_PROPERTY_TYPES.find((t) => t.type === type)?.label ||
            "Nova Coluna";

          const created = addDatabaseProperty({
            databaseId: database.id,
            name: finalName,
            type,
            relationTargetDatabaseId:
              type === "RELATION" ? targetDbId : undefined,
            bidirectional,
          });

          if (type === "NUMBER") {
            updateDatabaseProperty(created.id, {
              numberConfig: {
                format: numberFormat,
                visual: numberVisual,
                divideBy: 100,
              },
            });
          } else if (type === "FORMULA") {
            updateDatabaseProperty(created.id, {
              formulaConfig: {
                expression: formulaExpr,
                returnType: "TEXT",
                referencedPropertyIds: [],
              },
            });
          } else if (type === "ROLLUP" && selectedRel) {
            updateDatabaseProperty(created.id, {
              rollupConfig: {
                relationPropertyId: selectedRel.id,
                targetPropertyId:
                  rollupTargetPropId || targetDbProps[0]?.id || "",
                aggregation: rollupAgg,
              },
            });
          } else if (type === "AI_CUSTOM_PROMPT") {
            updateDatabaseProperty(created.id, {
              aiConfig: {
                mode: "CUSTOM_PROMPT",
                customPrompt: aiCustomPrompt,
                autoUpdateOnPageEdit: true,
                includePropertiesContext: true,
              },
            });
          }

          onClose();
        }}
        className="w-full max-w-md rounded-sam-xl bg-sam-elevated border border-sam-border shadow-sam-float p-4 space-y-3 text-xs animate-sam-spring-in"
      >
        <div className="flex items-center justify-between border-b border-sam-border pb-2">
          <h3 className="text-sm font-semibold text-sam-ink-primary">
            Nova Propriedade em &ldquo;{database.name}&rdquo;
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-sam-ink-muted hover:text-sam-ink-primary"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-sam-ink-secondary mb-1">
            Nome da Coluna
          </label>
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex: Orçamento, Prazo, Resumo IA..."
            className="w-full bg-sam-surface border border-sam-border rounded-sam-sm px-2.5 py-1.5 text-sam-ink-primary focus:outline-none focus:border-sam-accent"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-sam-ink-secondary mb-1">
            Tipo de Propriedade
          </label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as PropertyType)}
            className="w-full bg-sam-surface border border-sam-border rounded-sam-sm px-2.5 py-1.5 text-sam-ink-primary focus:outline-none focus:border-sam-accent"
          >
            {ALL_PROPERTY_TYPES.map((pt) => (
              <option key={pt.type} value={pt.type}>
                {pt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Opções Específicas: NUMBER */}
        {type === "NUMBER" && (
          <div className="grid grid-cols-2 gap-2 p-2.5 rounded bg-sam-surface border border-sam-border">
            <div>
              <label className="block text-[10px] text-sam-ink-muted mb-1">
                Formato Numérico
              </label>
              <select
                value={numberFormat}
                onChange={(e) =>
                  setNumberFormat(e.target.value as NumberFormatType)
                }
                className="w-full bg-sam-elevated border border-sam-border rounded px-2 py-1"
              >
                <option value="PLAIN">Número Padrão</option>
                <option value="CURRENCY_BRL">Moeda (R$ BRL)</option>
                <option value="CURRENCY_USD">Moeda ($ USD)</option>
                <option value="CURRENCY_EUR">Moeda (€ EUR)</option>
                <option value="PERCENT">Porcentagem (%)</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-sam-ink-muted mb-1">
                Exibição Visual
              </label>
              <select
                value={numberVisual}
                onChange={(e) =>
                  setNumberVisual(e.target.value as NumberVisualDisplay)
                }
                className="w-full bg-sam-elevated border border-sam-border rounded px-2 py-1"
              >
                <option value="NUMBER">Número</option>
                <option value="PROGRESS_BAR">Barra de Progresso</option>
                <option value="PROGRESS_RING">Anel de Progresso</option>
              </select>
            </div>
          </div>
        )}

        {/* Opções Específicas: RELATION BIDIRECIONAL */}
        {type === "RELATION" && (
          <div className="space-y-2 p-2.5 rounded bg-sam-surface border border-sam-border">
            <div>
              <label className="block text-[10px] text-sam-ink-muted mb-1">
                Banco de Dados Relacionado
              </label>
              <select
                value={targetDbId}
                onChange={(e) => setTargetDbId(e.target.value)}
                className="w-full bg-sam-elevated border border-sam-border rounded px-2 py-1"
              >
                {databases
                  .filter((d) => !d.isInTrash)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </select>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={bidirectional}
                onChange={(e) => setBidirectional(e.target.checked)}
                className="accent-indigo-600"
              />
              <span>Sincronizar relação bidirecional no banco de destino</span>
            </label>
          </div>
        )}

        {/* Opções Específicas: ROLLUP */}
        {type === "ROLLUP" && (
          <div className="space-y-2 p-2.5 rounded bg-sam-surface border border-sam-border">
            <div>
              <label className="block text-[10px] text-sam-ink-muted mb-1">
                Relação de Origem
              </label>
              <select
                value={selectedRel?.id ?? ""}
                onChange={(e) => {
                  setRollupRelId(e.target.value);
                  setRollupTargetPropId("");
                }}
                className="w-full bg-sam-elevated border border-sam-border rounded px-2 py-1"
              >
                {dbRelations.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-sam-ink-muted mb-1">
                Propriedade Alvo
              </label>
              <select
                value={rollupTargetPropId || targetDbProps[0]?.id || ""}
                onChange={(e) => setRollupTargetPropId(e.target.value)}
                className="w-full bg-sam-elevated border border-sam-border rounded px-2 py-1"
              >
                {targetDbProps.map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    {tp.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-sam-ink-muted mb-1">
                Cálculo Agregado
              </label>
              <select
                value={rollupAgg}
                onChange={(e) =>
                  setRollupAgg(e.target.value as RollupAggregation)
                }
                className="w-full bg-sam-elevated border border-sam-border rounded px-2 py-1"
              >
                <option value="COUNT_ALL">Contar todos</option>
                <option value="SUM">Soma</option>
                <option value="AVERAGE">Média</option>
                <option value="MEDIAN">Mediana</option>
                <option value="MIN">Mínimo</option>
                <option value="MAX">Máximo</option>
                <option value="PERCENT_CHECKED">% Concluído</option>
                <option value="SHOW_ORIGINAL">Mostrar valores originais</option>
              </select>
            </div>
          </div>
        )}

        {/* Opções Específicas: FÓRMULA */}
        {type === "FORMULA" && (
          <div className="space-y-1 p-2.5 rounded bg-sam-surface border border-sam-border">
            <label className="block text-[10px] text-sam-ink-muted">
              Expressão da Fórmula (ex: if, round, concat, dateBetween, prop(&ldquo;Coluna&rdquo;))
            </label>
            <textarea
              rows={2}
              value={formulaExpr}
              onChange={(e) => setFormulaExpr(e.target.value)}
              className="w-full bg-sam-elevated border border-sam-border rounded px-2 py-1 font-mono text-xs text-sam-accent focus:outline-none"
            />
          </div>
        )}

        {/* Opções Específicas: AI CUSTOM PROMPT */}
        {type === "AI_CUSTOM_PROMPT" && (
          <div className="space-y-1 p-2.5 rounded bg-sam-ai-soft/40 border border-sam-ai/40">
            <label className="block text-[10px] text-sam-ai font-semibold">
              Prompt Customizado de IA para cada linha
            </label>
            <textarea
              rows={2}
              value={aiCustomPrompt}
              onChange={(e) => setAiCustomPrompt(e.target.value)}
              className="w-full bg-sam-elevated border border-sam-border rounded px-2 py-1 text-xs text-sam-ink-primary focus:outline-none"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded bg-sam-subtle text-sam-ink-secondary"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 rounded bg-sam-accent text-white font-medium hover:bg-sam-accent-hover"
          >
            Criar Propriedade
          </button>
        </div>
      </form>
    </div>
  );
}
