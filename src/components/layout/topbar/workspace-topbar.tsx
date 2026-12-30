"use client";

import React, { useState } from "react";
import {
  BookmarkPlus,
  CheckSquare,
  CloudOff,
  Columns2,
  History,
  LayoutPanelTop,
  Link2,
  MessageSquareText,
  Moon,
  MoreHorizontal,
  Network,
  Paintbrush,
  PanelLeftOpen,
  Pin,
  Plus,
  Redo2,
  RefreshCw,
  Rows2,
  Sparkles,
  Square,
  Star,
  Sun,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import type { SamWorkspacePane } from "@/types/workspace";
import { PageSettingsPopover } from "@/components/page-settings/page-settings-menu";
import { SamLogo } from "@/components/brand/sam-logo";
import { SamPageIcon } from "@/components/brand/sam-item-icon";
import { useAppearanceStore } from "@/stores/appearance-store";
import { cn } from "@/lib/utils/cn";

/**
 * Barra de Abas estilo navegador web para cada Painel (suporta Abas Fixadas 📌,
 * múltiplas abas abertas e botão + para nova nota em aba).
 */
export function BrowserPaneTabBar({ pane }: { pane: SamWorkspacePane }) {
  const {
    pages,
    focusedPaneId,
    activateTab,
    closeTab,
    togglePinTab,
    createPage,
    setFocusedPane,
  } = useWorkspaceStore();

  const isFocusedPane = focusedPaneId === pane.id;

  return (
    <div
      onClick={() => setFocusedPane(pane.id)}
      className={cn(
        "hidden md:flex h-9 px-2 border-b border-sam-border items-center gap-1 overflow-x-auto no-scrollbar select-none",
        isFocusedPane ? "bg-sam-surface" : "bg-sam-surface/50"
      )}
    >
      {pane.tabs.map((tab) => {
        const isActive = pane.activeTabId === tab.id;
        const tabPage = tab.pageId
          ? pages.find((p) => p.id === tab.pageId)
          : undefined;
        return (
          <div
            key={tab.id}
            onClick={(e) => {
              e.stopPropagation();
              activateTab(pane.id, tab.id);
            }}
            onAuxClick={(e) => {
              if (e.button === 1 && !tab.pinned) {
                e.preventDefault();
                closeTab(pane.id, tab.id);
              }
            }}
            className={cn(
              "group flex items-center gap-1.5 px-2.5 py-1 rounded-t-sam-sm border border-b-0 text-xs cursor-pointer transition-colors shrink-0 max-w-[195px]",
              isActive
                ? "bg-sam-canvas border-sam-border text-sam-ink-primary font-medium shadow-2xs"
                : "bg-transparent border-transparent text-sam-ink-muted hover:bg-sam-subtle/70 hover:text-sam-ink-secondary"
            )}
          >
            {tab.kind === "TASKS_INBOX" ? (
              <CheckSquare
                className={cn(
                  "w-3.5 h-3.5 shrink-0",
                  isActive ? "text-sam-accent" : "text-sam-ink-muted"
                )}
              />
            ) : (
              <SamPageIcon
                kind={tab.kind === "GRAPH_GLOBAL" ? "GRAPH_GLOBAL" : tabPage?.kind}
                iconValue={tab.kind === "HOME" ? "home" : (tabPage?.iconValue ?? tab.icon)}
                className={cn(
                  "w-3.5 h-3.5 shrink-0",
                  isActive ? "text-sam-accent" : "text-sam-ink-muted"
                )}
              />
            )}
            <span className="truncate">{tab.title || "Sem título"}</span>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePinTab(pane.id, tab.id);
              }}
              title={tab.pinned ? "Desafixar aba" : "Fixar aba"}
              className={cn(
                "p-0.5 rounded hover:bg-sam-border/60 transition-opacity",
                tab.pinned
                  ? "text-sam-accent opacity-100"
                  : "opacity-0 group-hover:opacity-100 text-sam-ink-faint"
              )}
            >
              <Pin className={cn("w-2.5 h-2.5", tab.pinned && "fill-current")} />
            </button>

            {!tab.pinned && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(pane.id, tab.id);
                }}
                title="Fechar aba"
                className={cn(
                  "p-0.5 rounded hover:bg-sam-border/60 text-sam-ink-faint hover:text-sam-danger transition-opacity",
                  isActive ? "opacity-75 hover:opacity-100" : "opacity-0 group-hover:opacity-100"
                )}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      })}

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setFocusedPane(pane.id);
          createPage({ navigate: true });
        }}
        className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary shrink-0"
        title="Nova aba com nota em branco"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

/**
 * Barra Superior Limpa: Controle de Telas Divididas, Salvamento de Layouts,
 * Grafo Local da Nota, Favorito, Aparência e Assistente de IA.
 */
export function WorkspaceTopbar() {
  const {
    pages,
    activePageId,
    isSidebarOpen,
    setSidebarOpen,
    splitDirection,
    setSplitDirection,
    savedLayouts,
    saveCurrentWindowLayout,
    loadSavedWindowLayout,
    deleteSavedWindowLayout,
    isConnectionsPanelOpen,
    connectionsPanelTab,
    openConnectionsPanel,
    updatePage,
    comments,
    isCommentsOpen,
    setCommentsOpen,
    setVersionHistoryOpen,
    isAiPanelOpen,
    setAiPanelOpen,
    canUndo,
    canRedo,
    undo,
    redo,
    isOffline,
    hasPendingOfflineChanges,
    savingState,
    persistToServer,
  } = useWorkspaceStore();

  const {
    config: appearance,
    toggleDarkLightQuick,
    setCustomizerOpen,
  } = useAppearanceStore();
  const isDark = appearance.isDark;
  const isBottom = appearance.layout.topbarPosition === "bottom";

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const [newLayoutName, setNewLayoutName] = useState("");

  React.useEffect(() => {
    setSettingsOpen(false);
    setLayoutsOpen(false);
  }, [activePageId]);

  React.useEffect(() => {
    if (!settingsOpen && !layoutsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSettingsOpen(false);
        setLayoutsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settingsOpen, layoutsOpen]);

  const currentPage = pages.find((p) => p.id === activePageId);
  const pageCommentsCount = currentPage
    ? comments.filter((c) => c.pageId === currentPage.id && !c.isResolved)
        .length
    : 0;

  return (
    <header
      className={cn(
        "h-12 md:h-11 px-3 bg-sam-canvas flex items-center justify-between gap-2 shrink-0 relative",
        settingsOpen || layoutsOpen ? "z-40" : "z-20",
        isBottom
          ? "border-t border-sam-border/80"
          : "border-b border-sam-border/80"
      )}
    >
      {/* Esquerda: Logo no celular + botão abrir menu + título limpo da nota */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="md:hidden shrink-0">
          <SamLogo size={24} showWordmark={false} />
        </div>

        {!isSidebarOpen && (
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="hidden md:inline-flex p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
            title="Mostrar pastas e notas"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        {currentPage && (
          <div className="flex items-center gap-1.5 text-sm md:text-xs text-sam-ink-secondary truncate">
            <span className="font-serif font-medium text-sam-ink-primary truncate">
              {currentPage.title || "Sem título"}
            </span>
          </div>
        )}

        {(isOffline || hasPendingOfflineChanges) && (
          <button
            type="button"
            onClick={() => !isOffline && persistToServer()}
            title={
              isOffline
                ? "Sem internet: suas alterações estão salvas neste aparelho e serão sincronizadas quando a conexão voltar."
                : "Alterações pendentes — clique para sincronizar agora"
            }
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-400 text-[10px] font-medium shrink-0"
          >
            {savingState === "saving" ? (
              <RefreshCw className="w-3 h-3 animate-spin" />
            ) : (
              <CloudOff className="w-3 h-3" />
            )}
            <span className="hidden sm:inline">
              {isOffline
                ? "Offline · salvo local"
                : savingState === "saving"
                  ? "Sincronizando..."
                  : "Sincronizar"}
            </span>
          </button>
        )}
      </div>

      {/* Direita: Controles limpos (Desfazer/Refazer acessíveis no PC e no celular) */}
      <div className="flex items-center gap-0.5 md:gap-1 shrink-0 relative">
        {/* Desfazer / Refazer Global (Ctrl+Z / Ctrl+Y no PC, 1 toque no celular) */}
        <div className="flex items-center gap-0.5 mr-0.5">
          <button
            type="button"
            disabled={!canUndo}
            onClick={() => undo()}
            title="Desfazer última alteração (Ctrl+Z)"
            aria-label="Desfazer"
            className={cn(
              "p-1.5 rounded-sam-sm transition-colors",
              canUndo
                ? "text-sam-ink-secondary hover:bg-sam-subtle hover:text-sam-accent active:scale-95"
                : "text-sam-ink-faint/40 cursor-not-allowed"
            )}
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={() => redo()}
            title="Refazer alteração (Ctrl+Y)"
            aria-label="Refazer"
            className={cn(
              "p-1.5 rounded-sam-sm transition-colors",
              canRedo
                ? "text-sam-ink-secondary hover:bg-sam-subtle hover:text-sam-accent active:scale-95"
                : "text-sam-ink-faint/40 cursor-not-allowed"
            )}
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        {/* Botões de Divisão de Tela (somente desktop) */}
        <div className="hidden lg:flex items-center bg-sam-surface border border-sam-border rounded-sam-sm p-0.5 mr-1">
          <button
            type="button"
            onClick={() => setSplitDirection("NONE")}
            title="Uma única tela"
            className={cn(
              "p-1 rounded-xs transition-colors",
              splitDirection === "NONE"
                ? "bg-sam-elevated text-sam-accent shadow-2xs"
                : "text-sam-ink-muted hover:text-sam-ink-primary"
            )}
          >
            <Square className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSplitDirection("VERTICAL")}
            title="Dividir tela lado a lado"
            className={cn(
              "p-1 rounded-xs transition-colors",
              splitDirection === "VERTICAL"
                ? "bg-sam-elevated text-sam-accent shadow-2xs"
                : "text-sam-ink-muted hover:text-sam-ink-primary"
            )}
          >
            <Columns2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSplitDirection("HORIZONTAL")}
            title="Dividir tela em cima e embaixo"
            className={cn(
              "p-1 rounded-xs transition-colors",
              splitDirection === "HORIZONTAL"
                ? "bg-sam-elevated text-sam-accent shadow-2xs"
                : "text-sam-ink-muted hover:text-sam-ink-primary"
            )}
          >
            <Rows2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Salvar / Carregar Layouts de Abas (somente desktop) */}
        <div className="relative hidden md:block">
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setLayoutsOpen((v) => !v);
            }}
            className="flex items-center gap-1 px-2 py-1 rounded-sam-sm hover:bg-sam-subtle text-xs text-sam-ink-secondary"
            title="Salvar ou restaurar organização de abas e telas"
          >
            <LayoutPanelTop className="w-3.5 h-3.5 text-sam-ink-muted" />
            <span className="hidden md:inline">Layouts</span>
          </button>

          {layoutsOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setLayoutsOpen(false)}
              />
              <div
                className={cn(
                  "absolute right-0 z-50 w-72 rounded-sam-lg bg-sam-elevated border border-sam-border shadow-sam-float p-3 space-y-2.5 text-xs animate-sam-spring-in",
                  isBottom ? "bottom-9 top-auto" : "top-9"
                )}
              >
                <div className="font-semibold text-sam-ink-primary">
                  Layouts de Janela Salvos
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newLayoutName.trim()) return;
                    saveCurrentWindowLayout(newLayoutName.trim());
                    setNewLayoutName("");
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={newLayoutName}
                    onChange={(e) => setNewLayoutName(e.target.value)}
                    placeholder="Nome (ex: Modo Estudo)..."
                    className="flex-1 bg-sam-surface border border-sam-border rounded px-2 py-1 text-xs focus:outline-none focus:border-sam-accent"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 rounded bg-sam-accent text-white font-medium flex items-center gap-1"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    Salvar
                  </button>
                </form>

                <div className="space-y-1 max-h-44 overflow-y-auto">
                  {savedLayouts.length === 0 ? (
                    <p className="text-[11px] text-sam-ink-muted py-2">
                      Salve suas abas abertas e telas divididas para reabrir com 1 clique.
                    </p>
                  ) : (
                    savedLayouts.map((lay) => (
                      <div
                        key={lay.id}
                        className="flex items-center justify-between gap-1 px-2 py-1.5 rounded bg-sam-surface hover:bg-sam-subtle"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            loadSavedWindowLayout(lay.id);
                            setLayoutsOpen(false);
                          }}
                          className="text-left font-medium text-sam-ink-primary truncate flex-1 flex items-center gap-1.5"
                        >
                          <LayoutPanelTop className="w-3.5 h-3.5 shrink-0 text-sam-ink-muted" />
                          <span className="truncate">{lay.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteSavedWindowLayout(lay.id)}
                          className="p-0.5 text-sam-ink-faint hover:text-sam-danger"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Conexões e Grafo Local da Nota Aberta (independentes do Assistente IA) */}
        {currentPage && (
          <>
            <button
              type="button"
              onClick={() => openConnectionsPanel("CONNECTIONS")}
              className={cn(
                "flex items-center gap-1 p-1.5 md:px-2 md:py-1 rounded-sam-sm text-xs transition-colors",
                isConnectionsPanelOpen && connectionsPanelTab === "CONNECTIONS"
                  ? "bg-sam-accent-soft text-sam-accent font-medium"
                  : "hover:bg-sam-subtle text-sam-ink-muted md:text-sam-ink-secondary"
              )}
              title="Conexões e menções desta nota"
              aria-label="Conexões da nota"
            >
              <Link2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
              <span className="hidden lg:inline">Conexões</span>
            </button>

            <button
              type="button"
              onClick={() => openConnectionsPanel("LOCAL_GRAPH")}
              className={cn(
                "hidden md:flex items-center gap-1 px-2 py-1 rounded-sam-sm text-xs transition-colors",
                isConnectionsPanelOpen && connectionsPanelTab === "LOCAL_GRAPH"
                  ? "bg-sam-accent-soft text-sam-accent font-medium"
                  : "hover:bg-sam-subtle text-sam-ink-secondary"
              )}
              title="Ver Grafo Local de conexões desta nota"
            >
              <Network className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Grafo Local</span>
            </button>
          </>
        )}

        {/* Personalizar cores, fundo, balões e posições */}
        <button
          type="button"
          onClick={() => setCustomizerOpen(true)}
          className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-accent"
          title="Personalizar cores, balões, fundo e posição dos elementos"
        >
          <Paintbrush className="w-4 h-4" />
        </button>

        {/* Alternar tema claro/escuro rápido no celular */}
        <button
          type="button"
          onClick={toggleDarkLightQuick}
          className="md:hidden p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted"
          title={isDark ? "Tema claro" : "Tema escuro"}
        >
          {isDark ? (
            <Sun className="w-4 h-4" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>

        {currentPage && (
          <>
            <button
              type="button"
              onClick={() =>
                updatePage(currentPage.id, {
                  isFavorite: !currentPage.isFavorite,
                })
              }
              className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted"
              title="Favoritar nota"
            >
              <Star
                className={cn(
                  "w-4 h-4",
                  currentPage.isFavorite && "fill-sam-accent text-sam-accent"
                )}
              />
            </button>

            <button
              type="button"
              onClick={() => setCommentsOpen(!isCommentsOpen)}
              className={cn(
                "hidden sm:flex items-center gap-1 px-1.5 py-1.5 rounded-sam-sm text-xs",
                isCommentsOpen
                  ? "bg-sam-accent-soft text-sam-accent"
                  : "hover:bg-sam-subtle text-sam-ink-muted"
              )}
              title="Comentários"
            >
              <MessageSquareText className="w-4 h-4" />
              {pageCommentsCount > 0 && <span>{pageCommentsCount}</span>}
            </button>

            <button
              type="button"
              onClick={() => setVersionHistoryOpen(true)}
              className="hidden sm:inline-flex p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted"
              title="Versões anteriores desta nota"
            >
              <History className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setLayoutsOpen(false);
                setSettingsOpen((v) => !v);
              }}
              className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted"
              title="Estilo da página e exportação"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {settingsOpen && (
              <PageSettingsPopover
                page={currentPage}
                onClose={() => setSettingsOpen(false)}
              />
            )}
          </>
        )}

        <button
          type="button"
          onClick={() => setAiPanelOpen(!isAiPanelOpen)}
          className={cn(
            "hidden md:flex ml-1 items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors border",
            isAiPanelOpen
              ? "bg-sam-accent text-sam-accent-fg border-sam-accent"
              : "bg-sam-surface text-sam-ink-primary border-sam-border hover:border-sam-accent/50"
          )}
          title="Conversar com o Assistente de IA (Ctrl+J)"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Assistente</span>
        </button>
      </div>
    </header>
  );
}
