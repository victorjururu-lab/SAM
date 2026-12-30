"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  ExternalLink,
  GripVertical,
  Plus,
  Trash2,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { samConfirm } from "@/stores/dialog-store";
import type {
  SamCellValue,
  SamDatabase,
  SamDatabaseProperty,
  SamDatabaseView,
  SamPage,
} from "@/types/workspace";
import type { TableColumnCalculation } from "@/types/database";
import {
  BADGE_COLORS,
  PropertyCellEditor,
} from "@/components/database/properties/property-cell-editor";
import { computeAggregation } from "@/lib/database-engine/rollups/calculator";
import { SamPageIcon } from "@/components/brand/sam-item-icon";
import { useResolvedMediaUrl } from "@/lib/storage/local-media-store";
import { cn, formatLocalIsoDate, sanitizeHrefUrl } from "@/lib/utils/cn";
import { compareSortOrder } from "@/lib/utils/fractional";

export interface SharedViewProps {
  database: SamDatabase;
  view: SamDatabaseView;
  items: SamPage[];
  properties: SamDatabaseProperty[];
  onOpenItem: (pageId: string) => void;
}

// ============================================================================
// 1. VISUALIZAÇÃO DE TABELA (Redimensionamento, Sub-itens & Cálculos no Rodapé)
// ============================================================================
const FOOTER_CALC_OPTIONS: Array<{
  value: TableColumnCalculation;
  label: string;
}> = [
  { value: "NONE", label: "Calcular..." },
  { value: "COUNT_ALL", label: "Contar todos" },
  { value: "COUNT_VALUES", label: "Contar preenchidos" },
  { value: "COUNT_UNIQUE", label: "Valores únicos" },
  { value: "COUNT_EMPTY", label: "Vazios" },
  { value: "PERCENT_CHECKED", label: "% Concluídos" },
  { value: "SUM", label: "Soma" },
  { value: "AVERAGE", label: "Média" },
  { value: "MEDIAN", label: "Mediana" },
  { value: "MIN", label: "Mínimo" },
  { value: "MAX", label: "Máximo" },
];

export function DatabaseTableView({
  database,
  view,
  items,
  properties,
  onOpenItem,
}: SharedViewProps) {
  const {
    cellValues,
    createPage,
    movePageToTrash,
    deleteDatabaseProperty,
    updateDatabaseView,
  } = useWorkspaceStore();

  const orderedProps = useMemo(() => {
    const hiddenIds = new Set(
      view.visibleProperties
        .filter((vp) => vp.visible === false)
        .map((vp) => vp.propertyId)
    );
    const titleProp = properties.find((p) => p.type === "TITLE");
    const others = properties
      .filter((p) => p.type !== "TITLE" && !hiddenIds.has(p.id))
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
    return titleProp ? [titleProp, ...others] : others;
  }, [properties, view.visibleProperties]);

  const [draftWidths, setDraftWidths] = useState<Record<string, number>>({});

  const getColWidth = (propId: string, isTitle: boolean) => {
    if (draftWidths[propId] !== undefined) return draftWidths[propId];
    const found = view.visibleProperties.find((vp) => vp.propertyId === propId);
    return found?.widthPx ?? (isTitle ? 280 : 165);
  };

  const activeResizeCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      activeResizeCleanupRef.current?.();
      activeResizeCleanupRef.current = null;
    };
  }, []);

  const startColumnResize = (
    propId: string,
    isTitle: boolean,
    e: React.PointerEvent
  ) => {
    e.preventDefault();
    activeResizeCleanupRef.current?.();
    const startX = e.clientX;
    const startW = getColWidth(propId, isTitle);
    let latestW = startW;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      latestW = Math.max(110, Math.min(540, startW + (ev.clientX - startX)));
      moved = true;
      setDraftWidths((prev) => ({ ...prev, [propId]: latestW }));
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (activeResizeCleanupRef.current === onUp) {
        activeResizeCleanupRef.current = null;
      }
      setDraftWidths((prev) => {
        if (!(propId in prev)) return prev;
        const next = { ...prev };
        delete next[propId];
        return next;
      });
      if (moved) {
        const exists = view.visibleProperties.some(
          (vp) => vp.propertyId === propId
        );
        const nextVis = exists
          ? view.visibleProperties.map((vp) =>
              vp.propertyId === propId ? { ...vp, widthPx: latestW } : vp
            )
          : [
              ...view.visibleProperties,
              { propertyId: propId, visible: true, widthPx: latestW },
            ];
        updateDatabaseView(view.id, { visibleProperties: nextVis });
      }
    };

    activeResizeCleanupRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  // Organiza hierarquia de Sub-itens (com proteção contra ciclos de referência)
  const hierarchicalRows = useMemo(() => {
    const itemIds = new Set(items.map((i) => i.id));
    const childrenByParent = new Map<string, SamPage[]>();
    for (const it of items) {
      if (it.parentItemPageId && itemIds.has(it.parentItemPageId)) {
        const list = childrenByParent.get(it.parentItemPageId);
        if (list) list.push(it);
        else childrenByParent.set(it.parentItemPageId, [it]);
      }
    }

    const roots = items.filter(
      (i) => !i.parentItemPageId || !itemIds.has(i.parentItemPageId)
    );
    const acc: Array<{ item: SamPage; depth: number }> = [];
    const visited = new Set<string>();

    const visit = (node: SamPage, depth: number) => {
      if (visited.has(node.id) || depth > 12) return;
      visited.add(node.id);
      acc.push({ item: node, depth });
      const subs = childrenByParent.get(node.id) ?? [];
      subs.forEach((s) => visit(s, depth + 1));
    };

    roots.forEach((r) => visit(r, 0));
    // Garante que itens envolvidos em ciclo nunca sumam da tabela
    for (const it of items) {
      if (!visited.has(it.id)) visit(it, 0);
    }
    return acc;
  }, [items]);

  return (
    <div className="overflow-x-auto rounded-sam-lg border border-sam-border bg-sam-elevated">
      <table className="w-max min-w-full border-collapse text-xs">
        <thead>
          <tr className="bg-sam-surface border-b border-sam-border text-sam-ink-muted">
            {orderedProps.map((prop) => {
              const w = getColWidth(prop.id, prop.type === "TITLE");
              return (
                <th
                  key={prop.id}
                  style={{ width: `${w}px`, minWidth: `${w}px` }}
                  className="relative group/th text-left font-semibold px-3 py-2 border-r border-sam-border last:border-r-0 select-none"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">{prop.name}</span>
                    {prop.type !== "TITLE" && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await samConfirm({
                            title: `Excluir coluna "${prop.name}"?`,
                            message: "Os valores desta coluna serão removidos da tabela.",
                            confirmLabel: "Excluir",
                            danger: true,
                          });
                          if (ok) deleteDatabaseProperty(prop.id);
                        }}
                        className="opacity-100 md:opacity-0 md:group-hover/th:opacity-100 p-0.5 rounded hover:bg-sam-subtle text-sam-ink-faint hover:text-sam-danger"
                        title="Excluir coluna"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  {/* Alça de Redimensionamento de Coluna */}
                  <div
                    onPointerDown={(e) =>
                      startColumnResize(prop.id, prop.type === "TITLE", e)
                    }
                    className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-sam-accent transition-colors touch-none"
                  />
                </th>
              );
            })}
            <th className="w-10 px-2" />
          </tr>
        </thead>

        <tbody>
          {hierarchicalRows.map(({ item, depth }) => (
            <tr
              key={item.id}
              className="group/row border-b border-sam-border hover:bg-sam-surface/50 transition-colors"
            >
              {orderedProps.map((prop) => {
                const w = getColWidth(prop.id, prop.type === "TITLE");
                return (
                  <td
                    key={prop.id}
                    style={{ width: `${w}px`, maxWidth: `${w}px` }}
                    className="px-3 py-1.5 border-r border-sam-border last:border-r-0 align-middle"
                  >
                    {prop.type === "TITLE" ? (
                      <div
                        style={{ paddingLeft: `${depth * 18}px` }}
                        className="flex items-center gap-1"
                      >
                        {depth > 0 && (
                          <CornerDownRight className="w-3 h-3 text-sam-ink-faint shrink-0" />
                        )}
                        <div className="flex-1 min-w-0">
                          <PropertyCellEditor
                            database={database}
                            page={item}
                            property={prop}
                            onOpenItemPage={onOpenItem}
                          />
                        </div>
                        {database.isSubItemsEnabled && depth < 3 && (
                          <button
                            type="button"
                            onClick={() =>
                              createPage({
                                title: "Novo Sub-item",
                                parentPageId: database.hostPageId,
                                parentDatabaseId: database.id,
                                parentItemPageId: item.id,
                              })
                            }
                            className="opacity-100 md:opacity-0 md:group-hover/row:opacity-100 p-0.5 rounded hover:bg-sam-subtle text-sam-ink-faint hover:text-sam-accent shrink-0"
                            title="Criar sub-item hierárquico"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <PropertyCellEditor
                        database={database}
                        page={item}
                        property={prop}
                        onOpenItemPage={onOpenItem}
                      />
                    )}
                  </td>
                );
              })}

              <td className="px-2 text-center">
                <button
                  type="button"
                  onClick={() => movePageToTrash(item.id)}
                  className="opacity-100 md:opacity-0 md:group-hover/row:opacity-100 p-1 rounded hover:bg-sam-subtle text-sam-ink-faint hover:text-sam-danger"
                  title="Mover item para a Lixeira"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>

        {/* Linha de Adicionar + Linha de Cálculos Agregados no Rodapé */}
        <tfoot>
          <tr className="border-b border-sam-border">
            <td colSpan={orderedProps.length + 1} className="px-3 py-1.5">
              <button
                type="button"
                onClick={() =>
                  createPage({
                    title: "Novo Item",
                    parentPageId: database.hostPageId,
                    parentDatabaseId: database.id,
                  })
                }
                className="flex items-center gap-1.5 text-xs text-sam-ink-muted hover:text-sam-accent font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar linha
              </button>
            </td>
          </tr>

          <tr className="bg-sam-surface/80 text-sam-ink-secondary">
            {orderedProps.map((prop) => {
              const calc = view.calculations[prop.id] ?? "NONE";
              const agg = computeAggregation(
                calc,
                items.map((it) => ({
                  page: it,
                  cell: cellValues[it.id]?.[prop.id],
                })),
                prop
              );
              const calcLabel =
                FOOTER_CALC_OPTIONS.find((o) => o.value === calc)?.label ?? "";

              return (
                <td
                  key={prop.id}
                  className="px-2.5 py-1.5 border-r border-sam-border last:border-r-0"
                >
                  <div className="flex items-center justify-between gap-1">
                    <select
                      value={calc}
                      onChange={(e) =>
                        updateDatabaseView(view.id, {
                          calculations: {
                            ...view.calculations,
                            [prop.id]: e.target
                              .value as TableColumnCalculation,
                          },
                        })
                      }
                      className="bg-transparent text-[10px] text-sam-ink-muted hover:text-sam-ink-primary focus:outline-none cursor-pointer"
                    >
                      {FOOTER_CALC_OPTIONS.map((opt) => (
                        <option
                          key={opt.value}
                          value={opt.value}
                          className="bg-sam-elevated text-sam-ink-primary"
                        >
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    {calc !== "NONE" && (
                      <span
                        title={calcLabel}
                        className="font-mono font-semibold text-xs text-sam-ink-primary"
                      >
                        {agg.display}
                      </span>
                    )}
                  </div>
                </td>
              );
            })}
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// ============================================================================
// 2. QUADRO KANBAN (Agrupável por qualquer propriedade + Subgrupos + @dnd-kit)
// ============================================================================
export function DatabaseBoardView({
  database,
  view,
  items,
  properties,
  onOpenItem,
}: SharedViewProps) {
  const { cellValues, updateCellValue, updateDatabaseView, createPage } =
    useWorkspaceStore();

  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 100, tolerance: 5 } })
  );

  const groupableProps = properties.filter(
    (p) => p.type === "STATUS" || p.type === "SELECT"
  );
  const groupProp =
    groupableProps.find((p) => p.id === view.groupByPropertyId) ??
    groupableProps[0];

  const subGroupProp = groupableProps.find(
    (p) => p.id === view.subGroupByPropertyId && p.id !== groupProp?.id
  );

  if (!groupProp) {
    return (
      <div className="p-6 rounded-sam-lg border border-sam-border text-xs text-sam-ink-muted text-center">
        Adicione uma propriedade do tipo <strong>Status</strong> ou{" "}
        <strong>Seleção Única</strong> para agrupar o Quadro Kanban.
      </div>
    );
  }

  const columns = [
    ...groupProp.options.map((opt) => ({
      id: opt.id,
      name: opt.name,
      color: opt.color,
    })),
    { id: "__UNASSIGNED__", name: "Sem grupo", color: "slate" as const },
  ];

  const subGroups = subGroupProp
    ? [
        ...subGroupProp.options.map((o) => ({ id: o.id, name: o.name })),
        { id: "__NO_SUB__", name: "Outros" },
      ]
    : [{ id: "__ALL__", name: "" }];

  const handleDragEnd = (event: DragEndEvent) => {
    const itemId = String(event.active.id);
    const overKey = event.over?.id ? String(event.over.id) : null;
    if (!overKey || !overKey.startsWith("col::")) return;

    const [, targetColId, targetSubId] = overKey.split("::");
    const nextGroupOpt = targetColId === "__UNASSIGNED__" ? null : targetColId;
    const currentGroupOpt = cellValues[itemId]?.[groupProp.id]?.optionId ?? null;
    if (nextGroupOpt !== currentGroupOpt) {
      updateCellValue(itemId, groupProp.id, { optionId: nextGroupOpt });
    }

    if (subGroupProp && targetSubId && targetSubId !== "__ALL__") {
      const nextSubOpt = targetSubId === "__NO_SUB__" ? null : targetSubId;
      const currentSubOpt = cellValues[itemId]?.[subGroupProp.id]?.optionId ?? null;
      if (nextSubOpt !== currentSubOpt) {
        updateCellValue(itemId, subGroupProp.id, { optionId: nextSubOpt });
      }
    }
  };

  return (
    <div className="space-y-3">
      {/* Seletor de Agrupamento e Subgrupos (Swimlanes) */}
      <div className="flex items-center gap-3 text-xs">
        <label className="flex items-center gap-1.5 text-sam-ink-muted">
          <span>Agrupar por:</span>
          <select
            value={groupProp.id}
            onChange={(e) =>
              updateDatabaseView(view.id, { groupByPropertyId: e.target.value })
            }
            className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-sam-ink-primary"
          >
            {groupableProps.map((gp) => (
              <option key={gp.id} value={gp.id}>
                {gp.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-1.5 text-sam-ink-muted">
          <span>Subgrupo:</span>
          <select
            value={view.subGroupByPropertyId ?? ""}
            onChange={(e) =>
              updateDatabaseView(view.id, {
                subGroupByPropertyId: e.target.value || null,
              })
            }
            className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-sam-ink-primary"
          >
            <option value="">Nenhum</option>
            {groupableProps
              .filter((gp) => gp.id !== groupProp.id)
              .map((gp) => (
                <option key={gp.id} value={gp.id}>
                  {gp.name}
                </option>
              ))}
          </select>
        </label>
      </div>

      <DndContext
        sensors={sensors}
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        onDragStart={(e: DragStartEvent) => {
          setActiveCardId(String(e.active.id));
          try {
            navigator.vibrate?.(12);
          } catch {
            /* ignora */
          }
        }}
        onDragCancel={() => setActiveCardId(null)}
        onDragEnd={(e) => {
          setActiveCardId(null);
          handleDragEnd(e);
        }}
      >
        <div className="space-y-5">
          {subGroups.map((sg) => (
            <div key={sg.id} className="space-y-2">
              {sg.name && (
                <div className="text-xs font-semibold text-sam-ink-secondary px-1 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-sam-accent" />
                  <span>Subgrupo: {sg.name}</span>
                </div>
              )}

              <div className="flex items-start gap-3 overflow-x-auto pb-2">
                {columns.map((col) => {
                  const validGroupIds = new Set(groupProp.options.map((o) => o.id));
                  const validSubIds = subGroupProp
                    ? new Set(subGroupProp.options.map((o) => o.id))
                    : null;
                  const colItems = items.filter((it) => {
                    const rawG = cellValues[it.id]?.[groupProp.id]?.optionId;
                    const gVal =
                      rawG && validGroupIds.has(rawG) ? rawG : "__UNASSIGNED__";
                    if (gVal !== col.id) return false;
                    if (!subGroupProp || !validSubIds) return true;
                    const rawS = cellValues[it.id]?.[subGroupProp.id]?.optionId;
                    const sVal =
                      rawS && validSubIds.has(rawS) ? rawS : "__NO_SUB__";
                    return sVal === sg.id;
                  });

                  if (col.id === "__UNASSIGNED__" && colItems.length === 0) {
                    return null;
                  }

                  return (
                    <KanbanColumnDropZone
                      key={`${col.id}_${sg.id}`}
                      dropId={`col::${col.id}::${sg.id}`}
                      title={col.name}
                      color={col.color}
                      count={colItems.length}
                      onQuickAdd={() => {
                        const initialCells: Record<string, SamCellValue> = {};
                        if (col.id !== "__UNASSIGNED__") {
                          initialCells[groupProp.id] = { optionId: col.id };
                        }
                        if (
                          subGroupProp &&
                          sg.id !== "__ALL__" &&
                          sg.id !== "__NO_SUB__"
                        ) {
                          initialCells[subGroupProp.id] = { optionId: sg.id };
                        }
                        createPage({
                          title: "Novo Cartão",
                          parentPageId: database.hostPageId,
                          parentDatabaseId: database.id,
                          initialCells,
                        });
                      }}
                    >
                      {colItems.map((cardPage) => (
                        <KanbanDraggableCard
                          key={cardPage.id}
                          database={database}
                          page={cardPage}
                          properties={properties}
                          groupPropId={groupProp.id}
                          onOpen={() => onOpenItem(cardPage.id)}
                        />
                      ))}
                    </KanbanColumnDropZone>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeCardId ? (
            <div className="w-64 rounded-sam-md bg-sam-elevated border border-sam-accent shadow-sam-float p-2.5 text-xs font-semibold text-sam-ink-primary pointer-events-none truncate">
              {items.find((it) => it.id === activeCardId)?.title || "Cartão"}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

function KanbanColumnDropZone({
  dropId,
  title,
  color,
  count,
  onQuickAdd,
  children,
}: {
  dropId: string;
  title: string;
  color: keyof typeof BADGE_COLORS;
  count: number;
  onQuickAdd: () => void;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dropId });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "w-72 shrink-0 rounded-sam-lg bg-sam-surface/80 border p-2.5 space-y-2 transition-colors",
        isOver ? "border-sam-accent bg-sam-accent-soft/25" : "border-sam-border"
      )}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              "px-2 py-0.5 rounded-full text-[11px] font-medium border",
              BADGE_COLORS[color]
            )}
          >
            {title}
          </span>
          <span className="text-[11px] text-sam-ink-muted">{count}</span>
        </div>
        <button
          type="button"
          onClick={onQuickAdd}
          className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-accent"
          title="Adicionar cartão nesta coluna"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="space-y-2 min-h-[56px]">{children}</div>
    </div>
  );
}

function KanbanDraggableCard({
  database,
  page,
  properties,
  groupPropId,
  onOpen,
}: {
  database: SamDatabase;
  page: SamPage;
  properties: SamDatabaseProperty[];
  groupPropId: string;
  onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } =
    useDraggable({ id: page.id });
  const resolvedCover = useResolvedMediaUrl(
    page.coverType === "IMAGE" ? page.coverValue : null
  );

  const badgeProps = properties
    .filter(
      (p) =>
        p.id !== groupPropId &&
        (p.type === "AUTO_ID" ||
          p.type === "SELECT" ||
          p.type === "DATE" ||
          p.type === "NUMBER" ||
          p.type === "PERSON")
    )
    .slice(0, 3);

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      onMouseDown={
        listeners?.onMouseDown as
          | React.MouseEventHandler<HTMLDivElement>
          | undefined
      }
      onKeyDown={
        listeners?.onKeyDown as
          | React.KeyboardEventHandler<HTMLDivElement>
          | undefined
      }
      onClick={onOpen}
      className={cn(
        "rounded-sam-md bg-sam-elevated border border-sam-border hover:border-sam-accent/60 shadow-2xs overflow-hidden md:cursor-grab md:active:cursor-grabbing transition-all",
        isDragging && "opacity-35 ring-1 ring-dashed ring-sam-accent/60"
      )}
    >
      {page.coverType !== "NONE" && page.coverValue && (
        <div
          className="h-14 w-full bg-cover bg-center"
          style={
            page.coverType === "GRADIENT"
              ? { background: page.coverValue }
              : page.coverType === "COLOR"
                ? { backgroundColor: page.coverValue }
                : page.coverType === "IMAGE" &&
                    sanitizeHrefUrl(resolvedCover) !== "#"
                  ? {
                      backgroundImage: `url("${sanitizeHrefUrl(resolvedCover).replace(/["\\()\r\n]/g, "")}")`,
                    }
                  : undefined
          }
        />
      )}
      <div className="p-2.5 space-y-2">
        <div className="text-xs font-semibold text-sam-ink-primary flex items-start justify-between gap-1.5">
          <div className="flex items-start gap-1.5 min-w-0">
            <SamPageIcon
              kind={page.kind}
              iconValue={page.iconValue}
              className="w-3.5 h-3.5 mt-0.5 shrink-0 text-sam-ink-muted"
            />
            <span className="leading-snug">{page.title || "Sem título"}</span>
          </div>
          <button
            type="button"
            onTouchStart={
              listeners?.onTouchStart as
                | React.TouchEventHandler<HTMLButtonElement>
                | undefined
            }
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{ WebkitTouchCallout: "none" }}
            className="md:hidden p-1 -mr-1 -mt-0.5 rounded text-sam-ink-muted active:text-sam-accent touch-none select-none shrink-0"
            aria-label="Segure e arraste o cartão"
          >
            <GripVertical className="w-4 h-4" />
          </button>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {badgeProps.map((bp) => (
            <div key={bp.id} className="text-[10px]">
              <PropertyCellEditor
                database={database}
                page={page}
                property={bp}
                compact
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 3. LINHA DO TEMPO / GANTT (Barras de Duração Arrastáveis & Dependências)
// ============================================================================
export function DatabaseTimelineView({
  database,
  view,
  items,
  properties,
  onOpenItem,
}: SharedViewProps) {
  const { cellValues, updateCellValue } = useWorkspaceStore();
  const [dayWidth, setDayWidth] = useState(38);
  const [focusTodayOffset, setFocusTodayOffset] = useState(false);

  const dateProp =
    properties.find((p) => p.id === view.datePropertyId && p.type === "DATE") ??
    properties.find((p) => p.type === "DATE");

  const depProp =
    properties.find(
      (p) => p.id === view.dependencyPropertyId && p.type === "RELATION"
    ) ??
    properties.find(
      (p) =>
        p.type === "RELATION" && p.relationTargetDatabaseId === database.id
    );

  const activeBarDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      activeBarDragCleanupRef.current?.();
      activeBarDragCleanupRef.current = null;
    };
  }, []);

  if (!dateProp) {
    return (
      <div className="p-6 rounded-sam-lg border border-sam-border text-xs text-sam-ink-muted text-center">
        Adicione uma propriedade do tipo <strong>Data</strong> para visualizar a Linha do Tempo (Gantt).
      </div>
    );
  }

  // Janela temporal de 24 dias centrada nos itens existentes (ou em Hoje local)
  const localTodayUtcMs = (() => {
    const [ly, lm, ld] = formatLocalIsoDate().split("-").map(Number);
    return Date.UTC(ly, lm - 1, ld);
  })();
  const anchorMs = (() => {
    if (focusTodayOffset) {
      return localTodayUtcMs - 4 * 86400000;
    }
    const timestamps = items
      .map((it) => {
        const s = cellValues[it.id]?.[dateProp.id]?.dateStart;
        return s ? new Date(s).getTime() : NaN;
      })
      .filter((t) => !Number.isNaN(t));
    if (timestamps.length > 0) {
      return Math.min(...timestamps) - 3 * 86400000;
    }
    return localTodayUtcMs - 4 * 86400000;
  })();

  const totalDays = 24;
  const daysArray = Array.from({ length: totalDays }, (_, idx) => {
    const d = new Date(anchorMs + idx * 86400000);
    return {
      iso: d.toISOString().slice(0, 10),
      dayNum: d.getUTCDate(),
      monthShort: d.toLocaleDateString("pt-BR", {
        month: "short",
        timeZone: "UTC",
      }),
    };
  });

  const parseSafeDateMs = (raw?: string | null): number | null => {
    if (!raw) return null;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : null;
  };

  const startDragBar = (
    item: SamPage,
    mode: "MOVE" | "RESIZE_END",
    e: React.PointerEvent
  ) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    activeBarDragCleanupRef.current?.();
    const startX = e.clientX;
    const curr = cellValues[item.id]?.[dateProp.id];
    const baseStart = parseSafeDateMs(curr?.dateStart) ?? anchorMs + 3 * 86400000;
    const baseEnd = parseSafeDateMs(curr?.dateEnd) ?? baseStart;
    let lastDiffDays = 0;

    const onMove = (ev: PointerEvent) => {
      const diffDays = Math.round((ev.clientX - startX) / dayWidth);
      if (diffDays === lastDiffDays) return;
      lastDiffDays = diffDays;

      const deltaStart = mode === "MOVE" ? diffDays : 0;
      const deltaEnd = diffDays;
      const nextStartMs = baseStart + deltaStart * 86400000;
      const nextEndMs = Math.max(nextStartMs, baseEnd + deltaEnd * 86400000);
      if (!Number.isFinite(nextStartMs) || !Number.isFinite(nextEndMs)) return;
      updateCellValue(item.id, dateProp.id, {
        dateStart: new Date(nextStartMs).toISOString().slice(0, 10),
        dateEnd: new Date(nextEndMs).toISOString().slice(0, 10),
      });
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (activeBarDragCleanupRef.current === onUp) {
        activeBarDragCleanupRef.current = null;
      }
    };

    activeBarDragCleanupRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="text-sam-ink-muted">
          Arraste o corpo da barra para mover datas ou a extremidade direita para ajustar a duração.
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setFocusTodayOffset((v) => !v)}
            className={cn(
              "px-2 py-0.5 rounded border",
              focusTodayOffset
                ? "border-sam-accent text-sam-accent bg-sam-accent-soft font-medium"
                : "border-sam-border text-sam-ink-secondary hover:bg-sam-subtle"
            )}
            title="Centralizar linha do tempo na data de hoje"
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={() => setDayWidth(46)}
            className={cn(
              "px-2 py-0.5 rounded border",
              dayWidth === 46
                ? "border-sam-accent text-sam-accent bg-sam-accent-soft"
                : "border-sam-border text-sam-ink-muted"
            )}
          >
            Dias
          </button>
          <button
            type="button"
            onClick={() => setDayWidth(26)}
            className={cn(
              "px-2 py-0.5 rounded border",
              dayWidth === 26
                ? "border-sam-accent text-sam-accent bg-sam-accent-soft"
                : "border-sam-border text-sam-ink-muted"
            )}
          >
            Semanas
          </button>
        </div>
      </div>

      <div className="rounded-sam-lg border border-sam-border bg-sam-elevated overflow-x-auto">
        <div className="flex min-w-max">
          {/* Painel Lateral de Itens */}
          <div className="w-36 md:w-64 shrink-0 border-r border-sam-border bg-sam-surface/60">
            <div className="h-11 px-3 flex items-center font-semibold text-xs text-sam-ink-muted border-b border-sam-border">
              Item & Dependências
            </div>
            {items.map((item) => {
              const deps =
                (depProp &&
                  cellValues[item.id]?.[depProp.id]?.relationPageIds) ||
                [];
              return (
                <div
                  key={item.id}
                  onClick={() => onOpenItem(item.id)}
                  className="h-11 px-3 border-b border-sam-border/70 flex items-center justify-between gap-1.5 cursor-pointer hover:bg-sam-subtle text-xs"
                >
                  <span className="flex items-center gap-1.5 truncate font-medium text-sam-ink-primary">
                    <SamPageIcon
                      kind={item.kind}
                      iconValue={item.iconValue}
                      className="w-3.5 h-3.5 shrink-0 text-sam-ink-muted"
                    />
                    <span className="truncate">{item.title}</span>
                  </span>
                  {deps.length > 0 && (
                    <span
                      title="Possui dependências anteriores"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-500 text-[10px] shrink-0"
                    >
                      <ArrowRight className="w-2.5 h-2.5" />
                      {deps.length}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Grade Temporal Gantt */}
          <div>
            <div className="h-11 flex border-b border-sam-border bg-sam-surface">
              {daysArray.map((d) => (
                <div
                  key={d.iso}
                  style={{ width: `${dayWidth}px` }}
                  className="shrink-0 border-r border-sam-border/50 flex flex-col items-center justify-center text-[10px] text-sam-ink-muted"
                >
                  <span className="uppercase">{d.monthShort}</span>
                  <span className="font-semibold text-sam-ink-primary">
                    {d.dayNum}
                  </span>
                </div>
              ))}
            </div>

            {items.map((item) => {
              const cell = cellValues[item.id]?.[dateProp.id];
              const sMs = parseSafeDateMs(cell?.dateStart);
              const eMs = parseSafeDateMs(cell?.dateEnd) ?? sMs;

              // Verifica bloqueio de prazo nas dependências
              const depIds =
                (depProp &&
                  cellValues[item.id]?.[depProp.id]?.relationPageIds) ||
                [];
              const isBlockedByDeadline =
                sMs !== null &&
                depIds.some((did) => {
                  const depCell = cellValues[did]?.[dateProp.id];
                  const depEndMs =
                    parseSafeDateMs(depCell?.dateEnd) ??
                    parseSafeDateMs(depCell?.dateStart);
                  return depEndMs !== null && depEndMs > sMs;
                });

              const offsetDays =
                sMs !== null ? Math.round((sMs - anchorMs) / 86400000) : null;
              const durationDays =
                sMs !== null && eMs !== null
                  ? Math.max(1, Math.round((eMs - sMs) / 86400000) + 1)
                  : 1;

              const rawEndOffset =
                offsetDays !== null ? offsetDays + durationDays : null;
              const isVisibleInWindow =
                offsetDays !== null &&
                rawEndOffset !== null &&
                rawEndOffset > 0 &&
                offsetDays < totalDays;
              const visStart = isVisibleInWindow ? Math.max(0, offsetDays!) : 0;
              const visEnd = isVisibleInWindow
                ? Math.min(totalDays, rawEndOffset!)
                : 0;
              const visWidthPx = Math.max(
                20,
                (visEnd - visStart) * dayWidth - 4
              );

              return (
                <div
                  key={item.id}
                  style={{ width: `${totalDays * dayWidth}px` }}
                  className="relative h-11 border-b border-sam-border/60 flex items-center overflow-hidden"
                >
                  {/* Linhas verticais de grade */}
                  <div className="absolute inset-0 flex pointer-events-none">
                    {daysArray.map((d) => (
                      <div
                        key={d.iso}
                        style={{ width: `${dayWidth}px` }}
                        className="border-r border-sam-border/30 h-full"
                      />
                    ))}
                  </div>

                  {offsetDays !== null ? (
                    isVisibleInWindow ? (
                      <div
                        onPointerDown={(e) => startDragBar(item, "MOVE", e)}
                        title={
                          isBlockedByDeadline
                            ? "Atenção: bloqueio de prazo! Começa antes de concluir a tarefa anterior."
                            : item.title
                        }
                        style={{
                          left: `${visStart * dayWidth + 2}px`,
                          width: `${visWidthPx}px`,
                        }}
                        className={cn(
                          "absolute h-7 rounded-sam-sm text-white px-2 flex items-center justify-between text-[11px] font-medium shadow-xs cursor-grab active:cursor-grabbing select-none touch-none z-10",
                          isBlockedByDeadline ? "bg-rose-500" : "bg-sam-accent"
                        )}
                      >
                        <span className="flex items-center gap-1 truncate">
                          {isBlockedByDeadline && (
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                          )}
                          <span className="truncate">{item.title}</span>
                        </span>
                        {rawEndOffset !== null && rawEndOffset <= totalDays && (
                          <div
                            onPointerDown={(e) =>
                              startDragBar(item, "RESIZE_END", e)
                            }
                            title="Arraste para alterar a duração"
                            className="w-2.5 h-4 rounded bg-white/40 hover:bg-white cursor-ew-resize shrink-0 ml-1 touch-none"
                          />
                        )}
                      </div>
                    ) : (
                      <span className="ml-3 text-[10px] text-sam-ink-faint z-10">
                        {offsetDays < 0
                          ? `Concluída antes desta janela (${cell?.dateStart ?? ""})`
                          : `Agendada depois desta janela (${cell?.dateStart ?? ""})`}
                      </span>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        updateCellValue(item.id, dateProp.id, {
                          dateStart: daysArray[3].iso,
                          dateEnd: daysArray[6].iso,
                        })
                      }
                      className="ml-3 text-[11px] text-sam-ink-faint hover:text-sam-accent z-10"
                    >
                      + Agendar barra na linha do tempo
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 4. CALENDÁRIO (Visão Mensal & Semanal)
// ============================================================================
export function DatabaseCalendarView({
  database,
  view,
  items,
  properties,
  onOpenItem,
}: SharedViewProps) {
  const { cellValues, createPage, updateDatabaseView } = useWorkspaceStore();
  const mode = (view.layoutOptions?.mode as "MONTH" | "WEEK") || "MONTH";

  const dateProp =
    properties.find((p) => p.id === view.datePropertyId && p.type === "DATE") ??
    properties.find((p) => p.type === "DATE");

  const getLocalTodayUtcAnchor = () => {
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  };
  const [cursorDate, setCursorDate] = useState(getLocalTodayUtcAnchor);

  if (!dateProp) {
    return (
      <div className="p-6 rounded-sam-lg border border-sam-border text-xs text-sam-ink-muted text-center">
        Adicione uma propriedade de <strong>Data</strong> para usar o Calendário.
      </div>
    );
  }

  const year = cursorDate.getUTCFullYear();
  const month = cursorDate.getUTCMonth();

  const cells: Date[] = [];
  if (mode === "WEEK") {
    const dayOfWeek = cursorDate.getUTCDay();
    const sunday = new Date(
      Date.UTC(year, month, cursorDate.getUTCDate() - dayOfWeek)
    );
    for (let i = 0; i < 7; i++) {
      cells.push(new Date(sunday.getTime() + i * 86400000));
    }
  } else {
    const firstDay = new Date(Date.UTC(year, month, 1));
    const startOffset = firstDay.getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const gridStart = new Date(firstDay.getTime() - startOffset * 86400000);
    for (let i = 0; i < totalCells; i++) {
      cells.push(new Date(gridStart.getTime() + i * 86400000));
    }
  }

  const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setCursorDate(
                new Date(
                  mode === "WEEK"
                    ? cursorDate.getTime() - 7 * 86400000
                    : Date.UTC(year, month - 1, 15)
                )
              )
            }
            className="p-1 rounded bg-sam-surface border border-sam-border hover:bg-sam-subtle"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-semibold text-sm text-sam-ink-primary">
            {(() => {
              const raw = cursorDate.toLocaleDateString("pt-BR", {
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              });
              return raw.charAt(0).toUpperCase() + raw.slice(1);
            })()}
          </span>
          <button
            type="button"
            onClick={() =>
              setCursorDate(
                new Date(
                  mode === "WEEK"
                    ? cursorDate.getTime() + 7 * 86400000
                    : Date.UTC(year, month + 1, 15)
                )
              )
            }
            className="p-1 rounded bg-sam-surface border border-sam-border hover:bg-sam-subtle"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setCursorDate(getLocalTodayUtcAnchor())}
            className="px-2.5 py-1 rounded bg-sam-surface border border-sam-border hover:border-sam-accent text-[11px] font-medium text-sam-ink-secondary hover:text-sam-accent transition-colors"
          >
            Hoje
          </button>
        </div>

        <div className="flex items-center gap-1">
          {(["MONTH", "WEEK"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() =>
                updateDatabaseView(view.id, {
                  layoutOptions: { ...view.layoutOptions, mode: m },
                })
              }
              className={cn(
                "px-2.5 py-1 rounded border font-medium",
                mode === m
                  ? "border-sam-accent bg-sam-accent-soft text-sam-accent"
                  : "border-sam-border bg-sam-surface text-sam-ink-secondary"
              )}
            >
              {m === "MONTH" ? "Mensal" : "Semanal"}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-sam-lg border border-sam-border bg-sam-elevated overflow-hidden">
        <div className="grid grid-cols-7 bg-sam-surface border-b border-sam-border">
          {WEEKDAYS.map((wd) => (
            <div
              key={wd}
              className="py-2 text-center text-[11px] font-semibold text-sam-ink-muted border-r border-sam-border last:border-r-0"
            >
              {wd}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {cells.map((dt) => {
            const iso = dt.toISOString().slice(0, 10);
            const inMonth = dt.getUTCMonth() === month;
            const dayItems = items.filter((it) => {
              const c = cellValues[it.id]?.[dateProp.id];
              if (!c?.dateStart) return false;
              const end = c.dateEnd || c.dateStart;
              return iso >= c.dateStart && iso <= end;
            });

            return (
              <div
                key={iso}
                className={cn(
                  "group/day border-r border-b border-sam-border p-1.5 space-y-1",
                  mode === "WEEK" ? "min-h-[220px]" : "min-h-[104px]",
                  !inMonth && mode === "MONTH" && "bg-sam-surface/40 opacity-60"
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-sam-ink-secondary">
                    {dt.getUTCDate()}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      createPage({
                        title: "Evento / Tarefa",
                        parentPageId: database.hostPageId,
                        parentDatabaseId: database.id,
                        initialCells: {
                          [dateProp.id]: { dateStart: iso },
                        },
                      })
                    }
                    className="opacity-100 md:opacity-0 md:group-hover/day:opacity-100 p-0.5 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-accent"
                    title={`Criar item em ${iso}`}
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <div className="space-y-1">
                  {dayItems.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => onOpenItem(it.id)}
                      className="w-full text-left px-1.5 py-1 rounded bg-sam-accent-soft hover:bg-sam-accent hover:text-white text-sam-accent text-[10px] font-medium flex items-center gap-1 truncate transition-colors"
                    >
                      <SamPageIcon
                        kind={it.kind}
                        iconValue={it.iconValue}
                        className="w-3 h-3 shrink-0"
                      />
                      <span className="truncate">{it.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 5. LISTA COMPACTA (Propriedades Selecionáveis)
// ============================================================================
export function DatabaseListView({
  database,
  items,
  properties,
  onOpenItem,
}: SharedViewProps) {
  const { createPage } = useWorkspaceStore();
  const metaProps = properties.filter((p) => p.type !== "TITLE").slice(0, 4);

  return (
    <div className="rounded-sam-lg border border-sam-border bg-sam-elevated divide-y divide-sam-border">
      {items.map((item) => (
        <div
          key={item.id}
          onClick={() => onOpenItem(item.id)}
          className="px-3.5 py-2.5 hover:bg-sam-surface flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <SamPageIcon
              kind={item.kind}
              iconValue={item.iconValue}
              className="w-3.5 h-3.5 shrink-0 text-sam-ink-muted"
            />
            <span className="text-xs font-semibold text-sam-ink-primary truncate">
              {item.title || "Sem título"}
            </span>
          </div>

          <div
            className="flex items-center gap-3 flex-wrap"
            onClick={(e) => e.stopPropagation()}
          >
            {metaProps.map((mp) => (
              <div key={mp.id} className="text-xs">
                <PropertyCellEditor
                  database={database}
                  page={item}
                  property={mp}
                  compact
                />
              </div>
            ))}
            <button
              type="button"
              onClick={() => onOpenItem(item.id)}
              className="p-1 text-sam-ink-muted hover:text-sam-accent"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ))}

      <div className="px-3.5 py-2">
        <button
          type="button"
          onClick={() =>
            createPage({
              title: "Novo Item",
              parentPageId: database.hostPageId,
              parentDatabaseId: database.id,
            })
          }
          className="text-xs text-sam-ink-muted hover:text-sam-accent font-medium flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          Novo item na lista
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// 6. GALERIA VISUAL (Preview da Capa ou Conteúdo da Página)
// ============================================================================
function GalleryCoverImage({
  src,
  alt,
}: {
  src: string;
  alt: string;
}) {
  const resolved = useResolvedMediaUrl(src);
  const safeSrc = sanitizeHrefUrl(resolved);
  if (!safeSrc || safeSrc === "#") {
    return (
      <div className="w-full h-full bg-sam-surface flex items-center justify-center text-[11px] text-sam-ink-faint">
        Sem prévia
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={safeSrc}
      alt={alt}
      className="w-full h-full object-cover"
    />
  );
}

export function DatabaseGalleryView({
  database,
  view,
  items,
  properties,
  onOpenItem,
}: SharedViewProps) {
  const { blocks, createPage, updateDatabaseView } = useWorkspaceStore();
  const previewMode =
    (view.layoutOptions?.cardPreview as "PAGE_COVER" | "PAGE_CONTENT") ||
    "PAGE_COVER";

  const snippetsByPageId = useMemo(() => {
    const grouped = new Map<string, typeof blocks>();
    for (const b of blocks) {
      if (!b.plainText.trim()) continue;
      const list = grouped.get(b.pageId);
      if (list) list.push(b);
      else grouped.set(b.pageId, [b]);
    }
    const map = new Map<string, string>();
    grouped.forEach((list, pageId) => {
      list.sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
      let acc = "";
      for (const b of list) {
        acc = acc ? `${acc} ${b.plainText.trim()}` : b.plainText.trim();
        if (acc.length >= 165) break;
      }
      map.set(pageId, acc.slice(0, 165));
    });
    return map;
  }, [blocks]);

  const chipProps = properties
    .filter(
      (p) =>
        p.type === "STATUS" ||
        p.type === "SELECT" ||
        p.type === "AUTO_ID" ||
        p.type === "AI_SUMMARY"
    )
    .slice(0, 3);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-end gap-2 text-xs">
        <span className="text-sam-ink-muted">Preview dos cards:</span>
        <select
          value={previewMode}
          onChange={(e) =>
            updateDatabaseView(view.id, {
              layoutOptions: {
                ...view.layoutOptions,
                cardPreview: e.target.value,
              },
            })
          }
          className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-sam-ink-primary"
        >
          <option value="PAGE_COVER">Capa da Página</option>
          <option value="PAGE_CONTENT">Conteúdo da Página</option>
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {items.map((item) => {
          const contentSnippet = (snippetsByPageId.get(item.id) ?? "").slice(0, 160);

          return (
            <div
              key={item.id}
              onClick={() => onOpenItem(item.id)}
              className="rounded-sam-lg bg-sam-elevated border border-sam-border hover:border-sam-accent/70 overflow-hidden shadow-2xs cursor-pointer transition-all flex flex-col"
            >
              {/* Área de Preview Visual */}
              <div className="h-28 w-full bg-sam-surface border-b border-sam-border overflow-hidden relative">
                {previewMode === "PAGE_COVER" &&
                item.coverType !== "NONE" &&
                item.coverValue ? (
                  item.coverType === "IMAGE" ? (
                    <GalleryCoverImage
                      src={item.coverValue}
                      alt={item.title || "Capa"}
                    />
                  ) : (
                    <div
                      className="w-full h-full"
                      style={{
                        background: item.coverValue,
                      }}
                    />
                  )
                ) : (
                  <div className="p-3 text-[11px] text-sam-ink-muted leading-relaxed line-clamp-4">
                    {contentSnippet || "Página pronta para anotações em blocos..."}
                  </div>
                )}
              </div>

              <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                <div className="text-xs font-semibold text-sam-ink-primary flex items-start gap-1.5">
                  <SamPageIcon
                    kind={item.kind}
                    iconValue={item.iconValue}
                    className="w-3.5 h-3.5 mt-0.5 shrink-0 text-sam-ink-muted"
                  />
                  <span>{item.title || "Sem título"}</span>
                </div>

                <div
                  className="space-y-1 pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  {chipProps.map((cp) => (
                    <PropertyCellEditor
                      key={cp.id}
                      database={database}
                      page={item}
                      property={cp}
                      compact
                    />
                  ))}
                </div>
              </div>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() =>
            createPage({
              title: "Novo Cartão",
              parentPageId: database.hostPageId,
              parentDatabaseId: database.id,
            })
          }
          className="min-h-[180px] rounded-sam-lg border border-dashed border-sam-borderStrong hover:border-sam-accent flex flex-col items-center justify-center gap-1.5 text-xs text-sam-ink-muted hover:text-sam-accent transition-colors"
        >
          <Plus className="w-5 h-5" />
          <span>Adicionar item na Galeria</span>
        </button>
      </div>
    </div>
  );
}
