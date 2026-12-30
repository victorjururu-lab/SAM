"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Database, Maximize2, X } from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import {
  evaluateFilterGroup,
  sortDatabaseItems,
} from "@/lib/database-engine/filters/query-engine";
import {
  DatabaseViewsToolbar,
  NewPropertyModal,
} from "@/components/database/filters/database-toolbar-and-modals";
import {
  DatabaseBoardView,
  DatabaseCalendarView,
  DatabaseGalleryView,
  DatabaseListView,
  DatabaseTableView,
  DatabaseTimelineView,
} from "@/components/database/views/all-database-views";
import { DatabaseChartView } from "@/components/database/views/chart-view";
import {
  evaluateRowComputedProperty,
  PropertyCellEditor,
} from "@/components/database/properties/property-cell-editor";
import { SamBlockEditor } from "@/components/editor/sam-block-editor";
import { compareSortOrder } from "@/lib/utils/fractional";

interface DatabaseContainerProps {
  databaseId: string;
  linkedViewId?: string | null;
  isFullPage?: boolean;
}

export function DatabaseWorkspaceContainer({
  databaseId,
  linkedViewId = null,
  isFullPage = false,
}: DatabaseContainerProps) {
  const {
    databases,
    pages,
    properties,
    views,
    cellValues,
    setSidePeekPageId,
    navigateToPage,
  } = useWorkspaceStore();

  const database = databases.find((d) => d.id === databaseId);
  const dbProperties = useMemo(
    () =>
      properties
        .filter((p) => p.databaseId === databaseId)
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder)),
    [databaseId, properties]
  );

  const availableViews = useMemo(() => {
    if (linkedViewId) {
      return views.filter((v) => v.id === linkedViewId);
    }
    return views
      .filter((v) => v.databaseId === databaseId && !v.isLinkedView)
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
  }, [databaseId, linkedViewId, views]);

  const [selectedViewId, setSelectedViewId] = useState<string>(
    availableViews[0]?.id ?? ""
  );
  const [newPropModalOpen, setNewPropModalOpen] = useState(false);

  const activeView =
    availableViews.find((v) => v.id === selectedViewId) ?? availableViews[0];

  const filteredAndSortedItems = useMemo(() => {
    if (!database || !activeView) return [];
    const rawItems = pages.filter(
      (p) => p.parentDatabaseId === database.id && !p.isInTrash
    );
    const propsMap = new Map(dbProperties.map((p) => [p.id, p]));

    const filtered = rawItems.filter((item) =>
      evaluateFilterGroup(
        activeView.filterTree,
        item,
        propsMap,
        cellValues[item.id] ?? {},
        (prop) =>
          evaluateRowComputedProperty({
            page: item,
            property: prop,
            allProperties: properties,
            allPages: pages,
            cellValues,
          }).display
      )
    );

    return sortDatabaseItems(
      filtered,
      activeView.sorts,
      propsMap,
      cellValues,
      (item, prop) =>
        evaluateRowComputedProperty({
          page: item,
          property: prop,
          allProperties: properties,
          allPages: pages,
          cellValues,
        }).scalar
    );
  }, [activeView, cellValues, database, dbProperties, pages, properties]);

  if (!database || !activeView) return null;

  const sharedProps = {
    database,
    view: activeView,
    items: filteredAndSortedItems,
    properties: dbProperties,
    onOpenItem: (itemPageId: string) => setSidePeekPageId(itemPageId),
  };

  return (
    <div
      className={
        isFullPage
          ? "px-6 md:px-12 py-7 space-y-4"
          : "rounded-sam-xl bg-sam-surface/40 border border-sam-border p-4 space-y-3"
      }
    >
      {/* Cabeçalho do Banco Relacional */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-sam-accent shrink-0" />
            <h2 className="text-xl font-bold tracking-tight text-sam-ink-primary">
              {database.name}
            </h2>
            {linkedViewId && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-sam-ai-soft text-sam-ai font-semibold">
                Linked View
              </span>
            )}
          </div>
          {database.description && (
            <p className="text-xs text-sam-ink-muted mt-0.5">
              {database.description}
            </p>
          )}
        </div>

        {!isFullPage && (
          <button
            type="button"
            onClick={() => navigateToPage(database.hostPageId)}
            className="px-2.5 py-1 rounded-sam-sm bg-sam-elevated border border-sam-border hover:border-sam-accent text-xs text-sam-ink-secondary flex items-center gap-1"
          >
            <Maximize2 className="w-3 h-3" />
            Página inteira
          </button>
        )}
      </div>

      {/* Abas de Views, Filtros E/OU, Ordenação Múltipla & AI Autofill */}
      <DatabaseViewsToolbar
        database={database}
        views={availableViews}
        activeView={activeView}
        properties={dbProperties}
        onSelectView={setSelectedViewId}
        onOpenNewProperty={() => setNewPropModalOpen(true)}
      />

      {/* Renderizador da View Selecionada */}
      {activeView.type === "TABLE" && <DatabaseTableView {...sharedProps} />}
      {activeView.type === "BOARD" && <DatabaseBoardView {...sharedProps} />}
      {activeView.type === "TIMELINE" && (
        <DatabaseTimelineView {...sharedProps} />
      )}
      {activeView.type === "CALENDAR" && (
        <DatabaseCalendarView {...sharedProps} />
      )}
      {activeView.type === "LIST" && <DatabaseListView {...sharedProps} />}
      {activeView.type === "GALLERY" && (
        <DatabaseGalleryView {...sharedProps} />
      )}
      {activeView.type === "CHART" && <DatabaseChartView {...sharedProps} />}

      {newPropModalOpen && (
        <NewPropertyModal
          database={database}
          onClose={() => setNewPropModalOpen(false)}
        />
      )}
    </div>
  );
}

/**
 * Gaveta Lateral "Side Peek" para Itens de Banco de Dados:
 * Todo item de um Database é, simultaneamente, uma página completa com
 * todas as suas propriedades relacionais no topo e o Editor de Blocos abaixo!
 */
export function DatabaseItemSidePeekDrawer() {
  const {
    sidePeekPageId,
    setSidePeekPageId,
    pages,
    databases,
    properties,
    navigateToPage,
  } = useWorkspaceStore();

  useEffect(() => {
    if (!sidePeekPageId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setSidePeekPageId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sidePeekPageId, setSidePeekPageId]);

  if (!sidePeekPageId) return null;

  const itemPage = pages.find((p) => p.id === sidePeekPageId);
  if (!itemPage) return null;

  const parentDb = itemPage.parentDatabaseId
    ? databases.find((d) => d.id === itemPage.parentDatabaseId)
    : null;

  const itemProps = parentDb
    ? properties
        .filter((p) => p.databaseId === parentDb.id && p.type !== "TITLE")
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder))
    : [];

  return (
    <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] flex justify-end">
      <div
        className="flex-1"
        onClick={() => setSidePeekPageId(null)}
      />
      <div className="w-full max-w-2xl h-dvh bg-sam-canvas border-l border-sam-border shadow-sam-float flex flex-col overflow-hidden animate-sam-spring-in">
        {/* Topo do Side Peek */}
        <div className="h-11 px-4 border-b border-sam-border bg-sam-surface flex items-center justify-between text-xs shrink-0">
          <button
            type="button"
            onClick={() => {
              const id = itemPage.id;
              setSidePeekPageId(null);
              navigateToPage(id);
            }}
            className="flex items-center gap-1.5 text-sam-ink-secondary hover:text-sam-accent font-medium"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Abrir como Página Inteira
          </button>

          <button
            type="button"
            onClick={() => setSidePeekPageId(null)}
            className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {/* Grade de Propriedades Relacionais do Item */}
          {parentDb && (
            <div className="mx-auto max-w-4xl px-6 md:px-14 pt-6">
              <div className="p-3.5 rounded-sam-lg bg-sam-surface border border-sam-border space-y-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted">
                  Propriedades em {parentDb.name}
                </div>
                <div className="divide-y divide-sam-border/60">
                  {itemProps.map((prop) => (
                    <div
                      key={prop.id}
                      className="py-1.5 grid grid-cols-[140px_1fr] items-center gap-3 text-xs"
                    >
                      <span className="text-sam-ink-muted truncate">
                        {prop.name}
                      </span>
                      <PropertyCellEditor
                        database={parentDb}
                        page={itemPage}
                        property={prop}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Editor Completo de Blocos do Item */}
          <SamBlockEditor
            key={itemPage.id}
            page={itemPage}
            renderDatabaseEmbed={({ databaseId, linkedViewId }) => (
              <DatabaseWorkspaceContainer
                databaseId={databaseId}
                linkedViewId={linkedViewId}
              />
            )}
          />
        </div>
      </div>
    </div>
  );
}
