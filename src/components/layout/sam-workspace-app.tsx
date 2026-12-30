"use client";

import React, { useEffect, useRef, useState } from "react";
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
import { SamGlossaryView } from "@/components/glossary/sam-glossary-view";
import { SamHomeDashboard } from "@/components/home/sam-home-dashboard";
import { SamGraphView } from "@/components/graph/sam-graph-view";
import { SamTasksInboxView } from "@/components/tasks/sam-tasks-inbox";
import { SamTemplatesModal } from "@/components/templates/sam-templates-modal";
import { cn, sanitizeHrefUrl } from "@/lib/utils/cn";
import {
  SamAuthGate,
  SamGuestMigrationModal,
  useSamAuth,
} from "@/components/auth/sam-auth-gate";
import { SamLogo } from "@/components/brand/sam-logo";
import { MobileBottomNav } from "@/components/layout/mobile/mobile-bottom-nav";
import { SamCustomizerDrawer } from "@/components/appearance/sam-customizer-drawer";
import { SamDialogModal } from "@/components/ui/sam-dialog-modal";
import { useDialogStore } from "@/stores/dialog-store";
import { SamSyncConflictModal } from "@/components/sync/sam-sync-conflict-modal";
import { useAppearanceStore } from "@/stores/appearance-store";
import { compareSortOrder } from "@/lib/utils/fractional";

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
    focusedPaneId,
    splitDirection,
    splitRatio,
    setSplitRatio,
    setFocusedPane,
    openPageInTab,
    createPage,
    createCanvasPage,
    createGlossaryPage,
    isSearchOpen,
    setSearchOpen,
    isSidebarOpen,
    setSidebarOpen,
    isAiPanelOpen,
    setAiPanelOpen,
    isConnectionsPanelOpen,
    activePageId,
    isVaultSwitcherOpen,
    isTemplatesModalOpen,
    isVersionHistoryOpen,
    isCommentsOpen,
    sidePeekPageId,
    restorePageFromTrash,
    closeTab,
    toastMessage,
  } = useWorkspaceStore();

  const {
    config: appearance,
    isCustomizerOpen,
    hydrateAppearance,
    toggleZenMode,
  } = useAppearanceStore();

  const splitContainerRef = useRef<HTMLDivElement>(null);
  const splitResizeCleanupRef = useRef<(() => void) | null>(null);
  const backGuardSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      splitResizeCleanupRef.current?.();
      splitResizeCleanupRef.current = null;
    };
  }, []);
  const suppressHistoryPushRef = useRef(false);
  const prevOverlaySnapRef = useRef<{
    activePageId: string;
    overlayOpen: boolean;
  }>({ activePageId: "", overlayOpen: false });

  useEffect(() => {
    hydrateAppearance();
  }, [hydrateAppearance]);

  // No celular, inicia com os painéis laterais recolhidos para abrir direto na nota em tela cheia
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const initialMobile = window.innerWidth < 768;
    setIsMobileViewport(initialMobile);
    if (initialMobile) {
      setSidebarOpen(false);
      setAiPanelOpen(false);
    }
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = (ev: MediaQueryListEvent) => {
      setIsMobileViewport(ev.matches);
      if (ev.matches) {
        setSidebarOpen(false);
      }
    };
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [setSidebarOpen, setAiPanelOpen]);

  const { user, isGuest } = useSamAuth();
  const authSessionKey = user?.uid ?? (isGuest ? "guest" : "local");

  useEffect(() => {
    hydrateFromServer().then(() => {
      if (initialPageId) {
        openPageInTab(initialPageId);
      }
    });
  }, [authSessionKey, hydrateFromServer, initialPageId, openPageInTab]);

  // Monitora conexão de internet para ativar fila offline e sincronização automática
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOffline = () => useWorkspaceStore.getState().setOfflineStatus(true);
    const onOnline = () => useWorkspaceStore.getState().setOfflineStatus(false);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();

      if (key === "k") {
        e.preventDefault();
        setSearchOpen(!isSearchOpen);
        return;
      }
      if (key === "j") {
        e.preventDefault();
        setAiPanelOpen(!isAiPanelOpen);
        return;
      }

      // Ctrl+Z (Desfazer) e Ctrl+Y / Ctrl+Shift+Z (Refazer) globais em TODO o SAM
      const isUndo = key === "z" && !e.shiftKey && !e.altKey;
      const isRedo =
        (key === "y" && !e.shiftKey && !e.altKey) ||
        (key === "z" && e.shiftKey && !e.altKey);

      if (isUndo || isRedo) {
        const target = e.target as HTMLElement | null;
        const storeNow = useWorkspaceStore.getState();
        const isNativeLocalInput = Boolean(
          target?.tagName === "INPUT" ||
            target?.tagName === "TEXTAREA" ||
            target?.closest('[data-sam-native-undo="true"]') ||
            storeNow.isSearchOpen ||
            storeNow.isVaultSwitcherOpen ||
            storeNow.isTemplatesModalOpen ||
            storeNow.isVersionHistoryOpen ||
            storeNow.isCommentsOpen ||
            Boolean(document.querySelector('[role="dialog"]'))
        );
        if (isNativeLocalInput) return;

        const store = useWorkspaceStore.getState();
        if (isUndo && store.canUndo) {
          e.preventDefault();
          e.stopPropagation();
          store.undo();
        } else if (isRedo && store.canRedo) {
          e.preventDefault();
          e.stopPropagation();
          store.redo();
        }
      }
    };
    window.addEventListener("keydown", onGlobalKey, true);
    return () => window.removeEventListener("keydown", onGlobalKey, true);
  }, [isAiPanelOpen, isSearchOpen, setAiPanelOpen, setSearchOpen]);

  // =========================================================================
  // BOTÃO VOLTAR DO CELULAR (ANDROID / PWA / NAVEGADOR MOBILE)
  // Garante que tocar em "Voltar" sempre retorne à tela/nota anterior em vez
  // de fechar o aplicativo abruptamente.
  // =========================================================================
  useEffect(() => {
    if (typeof window === "undefined") return;
    const isMobileOrStandalone = () =>
      window.innerWidth < 768 ||
      window.matchMedia?.("(display-mode: standalone)").matches;

    const armGuard = () => {
      if (!isMobileOrStandalone()) return;
      backGuardSeqRef.current += 1;
      try {
        window.history.pushState(
          { samGuard: "active", seq: backGuardSeqRef.current },
          ""
        );
      } catch {
        // Ignora ambientes restritos
      }
    };

    // Inicializa estado sentinela apenas em dispositivos móveis / PWA standalone
    if (isMobileOrStandalone() && (!window.history.state || !window.history.state.samGuard)) {
      try {
        window.history.replaceState({ samGuard: "base", seq: 0 }, "");
        armGuard();
      } catch {
        // Ignora
      }
    }

    const onPopState = (ev: PopStateEvent) => {
      if (!isMobileOrStandalone()) return;
      const ws = useWorkspaceStore.getState();
      const app = useAppearanceStore.getState();
      const isMobile = window.innerWidth < 768;

      suppressHistoryPushRef.current = true;

      let handled = false;
      const dialog = useDialogStore.getState();

      // 0. Se houver diálogo de confirmação/prompt aberto, cancela-o primeiro
      if (dialog.active) {
        if (dialog.active.kind === "CONFIRM") dialog.closeConfirm(false);
        else dialog.closePrompt(null);
        handled = true;
      } else if (app.isCustomizerOpen) {
        // 1. Fecha primeiro qualquer modal, gaveta ou painel sobreposto aberto
        app.setCustomizerOpen(false);
        handled = true;
      } else if (ws.isSearchOpen) {
        ws.setSearchOpen(false);
        handled = true;
      } else if (ws.isTemplatesModalOpen) {
        ws.setTemplatesModalOpen(false);
        handled = true;
      } else if (ws.isVaultSwitcherOpen) {
        ws.setVaultSwitcherOpen(false);
        handled = true;
      } else if (ws.isVersionHistoryOpen) {
        ws.setVersionHistoryOpen(false);
        handled = true;
      } else if (ws.sidePeekPageId) {
        ws.setSidePeekPageId(null);
        handled = true;
      } else if (ws.isCommentsOpen) {
        ws.setCommentsOpen(false);
        handled = true;
      } else if (isMobile && ws.isConnectionsPanelOpen) {
        ws.setConnectionsPanelOpen(false);
        handled = true;
      } else if (isMobile && ws.isAiPanelOpen) {
        ws.setAiPanelOpen(false);
        handled = true;
      } else if (isMobile && ws.isSidebarOpen) {
        ws.setSidebarOpen(false);
        handled = true;
      } else if (ws.goBackInHistory()) {
        // 2. Volta para a nota, quadro Canvas ou grafo anterior visitado
        handled = true;
      } else if (isMobile && !ws.isSidebarOpen) {
        // 3. Na nota inicial sem histórico anterior, voltar abre a lista de notas
        ws.setSidebarOpen(true);
        handled = true;
      } else {
        ws.showToast("Você já está na tela inicial do SAM");
      }

      // Sempre mantém o estado sentinela armado para o app não fechar no botão Voltar
      if (!ev.state || ev.state.samGuard === "base" || handled) {
        armGuard();
      }

      window.setTimeout(() => {
        suppressHistoryPushRef.current = false;
      }, 60);
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Registra uma entrada real de histórico a cada mudança de tela/modal feita pelo usuário (apenas mobile/PWA)
  useEffect(() => {
    if (typeof window === "undefined" || !hydrated) return;
    const isMobile = window.innerWidth < 768;
    const isMobileOrStandalone =
      isMobile || window.matchMedia?.("(display-mode: standalone)").matches;
    if (!isMobileOrStandalone) return;
    const overlayOpen = Boolean(
      isCustomizerOpen ||
        isSearchOpen ||
        isTemplatesModalOpen ||
        isVaultSwitcherOpen ||
        isVersionHistoryOpen ||
        isCommentsOpen ||
        sidePeekPageId ||
        (isMobile && (isAiPanelOpen || isConnectionsPanelOpen || isSidebarOpen))
    );

    const prev = prevOverlaySnapRef.current;
    const pageChanged =
      Boolean(prev.activePageId) &&
      Boolean(activePageId) &&
      prev.activePageId !== activePageId;
    const overlayJustOpened = overlayOpen && !prev.overlayOpen;

    prevOverlaySnapRef.current = { activePageId, overlayOpen };

    if (suppressHistoryPushRef.current) return;
    if (pageChanged || overlayJustOpened) {
      backGuardSeqRef.current += 1;
      try {
        window.history.pushState(
          { samGuard: "step", seq: backGuardSeqRef.current },
          ""
        );
      } catch {
        // Ignora
      }
    }
  }, [
    hydrated,
    activePageId,
    isCustomizerOpen,
    isSearchOpen,
    isTemplatesModalOpen,
    isVaultSwitcherOpen,
    isVersionHistoryOpen,
    isCommentsOpen,
    sidePeekPageId,
    isConnectionsPanelOpen,
    isAiPanelOpen,
    isSidebarOpen,
  ]);

  const startSplitResize = (e: React.PointerEvent) => {
    e.preventDefault();
    splitResizeCleanupRef.current?.();
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();

    const onMove = (ev: PointerEvent) => {
      if (splitDirection === "VERTICAL") {
        setSplitRatio((ev.clientX - rect.left) / Math.max(200, rect.width));
      } else if (splitDirection === "HORIZONTAL") {
        setSplitRatio((ev.clientY - rect.top) / Math.max(200, rect.height));
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (splitResizeCleanupRef.current === onUp) {
        splitResizeCleanupRef.current = null;
      }
    };
    splitResizeCleanupRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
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
                onClick={() => createGlossaryPage("Novo Glossário", null)}
                className="px-3.5 py-2 rounded-sam-md bg-sam-surface border border-sam-border text-sam-ink-primary hover:border-violet-500/50 transition-colors"
              >
                + Novo Glossário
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

    if (activeTab.kind === "HOME") {
      return <SamHomeDashboard />;
    }

    if (activeTab.kind === "TASKS_INBOX") {
      return <SamTasksInboxView />;
    }

    const tabPage = pages.find(
      (p) => p.id === activeTab.pageId && !p.isInTrash
    );

    if (!tabPage) {
      const trashedTarget = activeTab.pageId
        ? pages.find((p) => p.id === activeTab.pageId && p.isInTrash)
        : undefined;
      return (
        <div className="h-full flex flex-col items-center justify-center p-10 text-center gap-3 text-sm text-sam-ink-muted">
          <p>
            {trashedTarget
              ? `"${trashedTarget.title || "Esta nota"}" está na Lixeira.`
              : "Esta nota não está mais disponível."}
          </p>
          <div className="flex items-center gap-2">
            {trashedTarget && (
              <button
                type="button"
                onClick={() => restorePageFromTrash(trashedTarget.id)}
                className="px-3 py-1.5 rounded-sam-md bg-sam-accent text-sam-accent-fg text-xs font-medium hover:opacity-90"
              >
                Restaurar nota
              </button>
            )}
            <button
              type="button"
              onClick={() => closeTab(pane.id, activeTab.id)}
              className="px-3 py-1.5 rounded-sam-md bg-sam-surface border border-sam-border text-xs text-sam-ink-primary hover:bg-sam-subtle"
            >
              Fechar aba
            </button>
          </div>
        </div>
      );
    }

    if (tabPage.kind === "CANVAS") {
      return <SamCanvasBoard key={tabPage.id} page={tabPage} />;
    }

    if (tabPage.kind === "GLOSSARY") {
      return <SamGlossaryView key={tabPage.id} page={tabPage} />;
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
          key={hostedFullPageDb.id}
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
          .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder))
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
          key={tabPage.id}
          page={tabPage}
          renderDatabaseEmbed={({ databaseId, linkedViewId }) => (
            <DatabaseWorkspaceContainer
              key={databaseId}
              databaseId={databaseId}
              linkedViewId={linkedViewId}
            />
          )}
        />
      </>
    );
  };

  if (!hydrated) {
    return (
      <div className="h-dvh w-screen bg-sam-canvas flex flex-col items-center justify-center gap-3 text-sam-ink-secondary">
        <SamLogo size={56} showWordmark={false} />
        <span className="text-xs text-sam-ink-muted animate-pulse">
          Abrindo o SAM...
        </span>
      </div>
    );
  }

  const visiblePanes = isMobileViewport
    ? [panes.find((p) => p.id === focusedPaneId) ?? panes[0]].filter(Boolean)
    : splitDirection === "NONE"
      ? panes.slice(0, 1)
      : panes.slice(0, 2);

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
            {background.type === "IMAGE" &&
              background.imageUrl &&
              sanitizeHrefUrl(background.imageUrl) !== "#" && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-cover bg-center z-0"
                  style={{
                    backgroundImage: `url("${sanitizeHrefUrl(background.imageUrl).replace(/["\\()\r\n]/g, "")}")`,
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
                        onPointerDown={startSplitResize}
                        title="Arraste para redimensionar os painéis"
                        className={cn(
                          "bg-sam-border hover:bg-sam-accent transition-colors shrink-0 z-20 touch-none",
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
      <SamTemplatesModal />
      <SamGuestMigrationModal />
      <SamSyncConflictModal />
      <SamDialogModal />

      {/* Aviso discreto flutuante para Desfazer / Refazer / Navegação */}
      {toastMessage && (
        <div
          key={toastMessage.id}
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 bottom-16 md:bottom-5 z-50 px-3.5 py-1.5 rounded-full bg-sam-elevated/95 backdrop-blur-md border border-sam-border shadow-sam-float text-xs font-medium text-sam-ink-primary pointer-events-none animate-sam-spring-in"
        >
          {toastMessage.text}
        </div>
      )}
    </div>
  );
}
