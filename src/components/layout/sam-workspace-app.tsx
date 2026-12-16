"use client";

import React, { useEffect, useRef } from "react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import type { SamWorkspacePane } from "@/types/workspace";
import { WorkspaceIconRibbon } from "@/components/layout/ribbon/workspace-ribbon";
import { WorkspaceSidebar } from "@/components/layout/sidebar/workspace-sidebar";
import {
  BrowserPaneTabBar,
  WorkspaceTopbar,
} from "@/components/layout/topbar/workspace-topbar";
import { WorkspaceRightPanel } from "@/components/layout/right-panel/workspace-right-panel";
import { QuickSearchModal } from "@/components/layout/command-search/quick-search-modal";
import {
  CommentsDrawer,
  VersionHistoryModal,
} from "@/components/page-settings/modals-and-drawers";
import { SamBlockEditor } from "@/components/editor/sam-block-editor";
import {
  DatabaseItemSidePeekDrawer,
  DatabaseWorkspaceContainer,
} from "@/components/database/database-container";
import { PropertyCellEditor } from "@/components/database/properties/property-cell-editor";
import { SamCanvasBoard } from "@/components/canvas/sam-canvas-board";
import { SamGraphView } from "@/components/graph/sam-graph-view";
import { cn } from "@/lib/utils/cn";
import { SamAuthGate } from "@/components/auth/sam-auth-gate";
import { SamLogo } from "@/components/brand/sam-logo";
import { MobileBottomNav } from "@/components/layout/mobile/mobile-bottom-nav";
import { SamCustomizerDrawer } from "@/components/appearance/sam-customizer-drawer";
import { useAppearanceStore } from "@/stores/appearance-store";

export function SamWorkspaceApp({ initialPageId }: { initialPageId?: string }) {
  return (
    <SamAuthGate>
      <SamWorkspaceAppInner initialPageId={initialPageId} />
    </SamAuthGate>
  );
}

function SamWorkspaceAppInner({ initialPageId }: { initialPageId?: string }) {
  const {
    hydrated,
    hydrateFromServer,
    pages,
    databases,
    properties,
    panes,
    splitDirection,
    splitRatio,
    setSplitRatio,
    setFocusedPane,
    openPageInTab,
    createPage,
    createCanvasPage,
    isSearchOpen,
    setSearchOpen,
    setSidebarOpen,
    isAiPanelOpen,
    setAiPanelOpen,
  } = useWorkspaceStore();

  const {
    config: appearance,
    hydrateAppearance,
    toggleZenMode,
  } = useAppearanceStore();

  const splitContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    hydrateAppearance();
  }, [hydrateAppearance]);

  // No celular, inicia com os painéis laterais recolhidos para abrir direto na nota em tela cheia
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setSidebarOpen(false);
      setAiPanelOpen(false);
    }
  }, [setSidebarOpen, setAiPanelOpen]);

  useEffect(() => {
    hydrateFromServer().then(() => {
      if (initialPageId) {
        openPageInTab(initialPageId);
      }
    });
  }, [hydrateFromServer, initialPageId, openPageInTab]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(!isSearchOpen);
      } else if (mod && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setAiPanelOpen(!isAiPanelOpen);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, [isAiPanelOpen, isSearchOpen, setAiPanelOpen, setSearchOpen]);

  const startSplitResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();

    const onMove = (ev: MouseEvent) => {
      if (splitDirection === "VERTICAL") {
        setSplitRatio((ev.clientX - rect.left) / Math.max(200, rect.width));
      } else if (splitDirection === "HORIZONTAL") {
        setSplitRatio((ev.clientY - rect.top) / Math.max(200, rect.height));
      }
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const renderPaneViewport = (pane: SamWorkspacePane) => {
    const activeTab =
      pane.tabs.find((t) => t.id === pane.activeTabId) ?? pane.tabs[0];

    if (!activeTab) {
      return (
        <div className="h-full w-full flex flex-col items-center justify-center p-8 text-center select-none">
          <div className="max-w-sm space-y-5 flex flex-col items-center">
            <SamLogo size={56} showWordmark={false} />
            <div className="space-y-1">
              <h2 className="font-serif text-xl font-semibold text-sam-ink-primary">
                Nenhuma aba aberta
              </h2>
              <p className="text-xs text-sam-ink-muted">
                Escolha uma nota na barra lateral ou comece algo novo agora.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => createPage({ navigate: true })}
                className="px-3.5 py-2 rounded-sam-md bg-sam-accent text-sam-accent-fg font-medium hover:bg-sam-accent-hover transition-colors"
              >
                + Nova Nota
              </button>
              <button
                type="button"
                onClick={() => createCanvasPage("Novo Quadro", null)}
                className="px-3.5 py-2 rounded-sam-md bg-sam-surface border border-sam-border text-sam-ink-primary hover:border-sam-accent/50 transition-colors"
              >
                + Novo Quadro Branco
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="px-3.5 py-2 rounded-sam-md bg-sam-surface border border-sam-border text-sam-ink-secondary hover:text-sam-ink-primary transition-colors"
              >
                Buscar (Ctrl+K)
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (activeTab.kind === "GRAPH_GLOBAL") {
      return <SamGraphView mode="GLOBAL" />;
    }

    const tabPage =
      pages.find((p) => p.id === activeTab.pageId && !p.isInTrash) ??
      pages.find((p) => !p.isInTrash && p.kind !== "FOLDER");

    if (!tabPage) {
      return (
        <div className="p-12 text-center text-sm text-sam-ink-muted">
          Crie uma nova nota para começar.
        </div>
      );
    }

    if (tabPage.kind === "CANVAS") {
      return <SamCanvasBoard page={tabPage} />;
    }

    const hostedFullPageDb = databases.find(
      (d) =>
        d.hostPageId === tabPage.id &&
        d.displayMode === "FULL_PAGE" &&
        !d.isInTrash
    );

    if (hostedFullPageDb) {
      return (
        <DatabaseWorkspaceContainer
          databaseId={hostedFullPageDb.id}
          isFullPage
        />
      );
    }

    const parentItemDb = tabPage.parentDatabaseId
      ? databases.find((d) => d.id === tabPage.parentDatabaseId)
      : null;

    const parentItemProps = parentItemDb
      ? properties
          .filter((p) => p.databaseId === parentItemDb.id && p.type !== "TITLE")
          .sort((a, b) => a.sortOrder.localeCompare(b.sortOrder))
      : [];

    return (
      <>
        {parentItemDb && (
          <div className="mx-auto max-w-3xl px-6 md:px-14 pt-6">
            <div className="p-3.5 rounded-sam-lg bg-sam-surface border border-sam-border space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted">
                Detalhes em {parentItemDb.name}
              </div>
              <div className="divide-y divide-sam-border/60">
                {parentItemProps.map((prop) => (
                  <div
                    key={prop.id}
                    className="py-1.5 grid grid-cols-[150px_1fr] items-center gap-3 text-xs"
                  >
                    <span className="text-sam-ink-muted truncate">
                      {prop.name}
                    </span>
                    <PropertyCellEditor
                      database={parentItemDb}
                      page={tabPage}
                      property={prop}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <SamBlockEditor
          page={tabPage}
          renderDatabaseEmbed={({ databaseId, linkedViewId }) => (
            <DatabaseWorkspaceContainer
              databaseId={databaseId}
              linkedViewId={linkedViewId}
            />
          )}
        />
      </>
    );
  };

  if (!hydrated && pages.length === 0) {
    return (
      <div className="h-dvh w-screen bg-sam-canvas flex items-center justify-center text-sm text-sam-ink-muted">
        Abrindo seu caderno SAM...
      </div>
    );
  }

  const visiblePanes =
    splitDirection === "NONE" ? panes.slice(0, 1) : panes.slice(0, 2);

  const { layout, background } = appearance;
  const zen = layout.zenMode;

  // Estilo de fundo customizado das anotações (cor sólida, gradiente, textura de papel ou imagem)
  const noteCanvasBgStyle: React.CSSProperties = (() => {
    if (background.type === "GRADIENT") {
      return {
        backgroundImage: `linear-gradient(${background.gradientAngle}deg, ${background.gradientFrom}, ${background.gradientTo})`,
      };
    }
    if (background.type === "PATTERN" && background.pattern !== "NONE") {
      const alpha = Math.max(0.08, Math.min(0.9, background.patternOpacity));
      const dotColor = appearance.isDark
        ? `rgba(240, 230, 214, ${alpha * 0.32})`
        : `rgba(28, 24, 21, ${alpha * 0.22})`;
      if (background.pattern === "DOTS") {
        return {
          backgroundImage: `radial-gradient(${dotColor} 1.25px, transparent 1.25px)`,
          backgroundSize: "22px 22px",
        };
      }
      if (background.pattern === "LINES") {
        return {
          backgroundImage: `repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, ${dotColor} 28px)`,
        };
      }
      if (background.pattern === "GRID") {
        return {
          backgroundImage: `linear-gradient(to right, ${dotColor} 1px, transparent 1px), linear-gradient(to bottom, ${dotColor} 1px, transparent 1px)`,
          backgroundSize: "24px 24px",
        };
      }
    }
    return {};
  })();

  const leftSidePanels = !zen && (
    <>
      {layout.ribbonPosition === "left" && (
        <WorkspaceIconRibbon orientation="vertical" side="left" />
      )}
      {layout.sidebarPosition === "left" && <WorkspaceSidebar />}
      {layout.aiPanelPosition === "left" && <WorkspaceRightPanel />}
    </>
  );

  const rightSidePanels = !zen && (
    <>
      {layout.sidebarPosition === "right" && <WorkspaceSidebar />}
      {layout.aiPanelPosition === "right" && <WorkspaceRightPanel />}
      {layout.ribbonPosition === "right" && (
        <WorkspaceIconRibbon orientation="vertical" side="right" />
      )}
    </>
  );

  return (
    <div
      style={
        {
          "--sam-sidebar-w": `${layout.sidebarWidth}px`,
          "--sam-ai-w": `${layout.aiPanelWidth}px`,
        } as React.CSSProperties
      }
      className="h-dvh w-screen overflow-hidden flex flex-col bg-sam-canvas text-sam-ink-primary"
    >
      {/* Barra rápida de ícones no topo (quando o usuário escolher posição "Topo") */}
      {!zen && layout.ribbonPosition === "top" && (
        <WorkspaceIconRibbon orientation="horizontal" />
      )}

      <div className="flex-1 min-h-0 w-full overflow-hidden flex">
        {leftSidePanels}

        {/* Área Central das Anotações */}
        <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden relative">
          {!zen && layout.mobileNavPosition === "top" && <MobileBottomNav />}
          {!zen && layout.topbarPosition === "top" && <WorkspaceTopbar />}

          <div
            style={noteCanvasBgStyle}
            className="flex-1 min-h-0 flex overflow-hidden relative"
          >
            {/* Imagem de fundo customizada (com opacidade e desfoque configuráveis) */}
            {background.type === "IMAGE" && background.imageUrl && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-cover bg-center z-0"
                style={{
                  backgroundImage: `url("${background.imageUrl}")`,
                  opacity: background.imageOpacity,
                  filter:
                    background.imageBlur > 0
                      ? `blur(${background.imageBlur}px)`
                      : undefined,
                }}
              />
            )}

            <div
              ref={splitContainerRef}
              className={cn(
                "flex-1 min-w-0 min-h-0 flex overflow-hidden relative z-10",
                splitDirection === "HORIZONTAL" ? "flex-col" : "flex-row"
              )}
            >
              {visiblePanes.map((pane, idx) => {
                const flexBasis =
                  visiblePanes.length === 1
                    ? "100%"
                    : idx === 0
                      ? `${splitRatio * 100}%`
                      : `${(1 - splitRatio) * 100}%`;

                return (
                  <React.Fragment key={pane.id}>
                    <div
                      onMouseDown={() => setFocusedPane(pane.id)}
                      style={{ flexBasis }}
                      className="min-w-0 min-h-0 flex-1 flex flex-col overflow-hidden"
                    >
                      {!zen && layout.showTabBar && (
                        <BrowserPaneTabBar pane={pane} />
                      )}
                      <main className="flex-1 overflow-y-auto relative">
                        {renderPaneViewport(pane)}
                      </main>
                    </div>

                    {idx === 0 && visiblePanes.length === 2 && (
                      <div
                        onMouseDown={startSplitResize}
                        title="Arraste para redimensionar os painéis"
                        className={cn(
                          "bg-sam-border hover:bg-sam-accent transition-colors shrink-0 z-20",
                          splitDirection === "VERTICAL"
                            ? "w-1.5 cursor-col-resize"
                            : "h-1.5 cursor-row-resize"
                        )}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            <CommentsDrawer />
          </div>

          {!zen && layout.topbarPosition === "bottom" && <WorkspaceTopbar />}
          {!zen && layout.mobileNavPosition === "bottom" && <MobileBottomNav />}

          {/* Botão flutuante discreto para sair do Modo Zen */}
          {zen && (
            <button
              type="button"
              onClick={toggleZenMode}
              className="fixed bottom-4 right-4 z-40 px-3 py-1.5 rounded-full bg-sam-elevated/90 border border-sam-border shadow-sam-float text-xs text-sam-ink-secondary hover:text-sam-accent transition-colors"
            >
              Sair do Modo Zen
            </button>
          )}
        </div>

        {rightSidePanels}
      </div>

      {/* Modais Globais + Painel de Personalização Total */}
      {(zen || layout.ribbonPosition === "hidden") && (
        <WorkspaceIconRibbon hideBar />
      )}
      <QuickSearchModal />
      <VersionHistoryModal />
      <DatabaseItemSidePeekDrawer />
      <SamCustomizerDrawer />
    </div>
  );
}
