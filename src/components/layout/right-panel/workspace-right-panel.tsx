"use client";

import React from "react";
import { ArrowLeft, Link2, Network, PanelRightClose } from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import { AiAgentSidePanel } from "@/components/ai/chat-panel/ai-agent-panel";
import { AutomaticBacklinksPanel } from "@/components/editor/mentions/mention-and-backlinks";
import { SamGraphView } from "@/components/graph/sam-graph-view";
import { cn } from "@/lib/utils/cn";

/**
 * Painel lateral direito modular:
 * - Quando o Assistente de IA está aberto: mostra EXCLUSIVAMENTE o chat clean da IA (com sua própria aba dedicada de Histórico).
 * - Quando Conexões / Grafo Local está aberto: mostra um painel independente dedicado às conexões da nota atual.
 */
export function WorkspaceRightPanel() {
  const {
    isAiPanelOpen,
    isConnectionsPanelOpen,
    setConnectionsPanelOpen,
    connectionsPanelTab,
    openConnectionsPanel,
    activePageId,
    pages,
  } = useWorkspaceStore();

  const aiSide = useAppearanceStore((s) => s.config.layout.aiPanelPosition);

  if (!isAiPanelOpen && !isConnectionsPanelOpen) return null;

  const currentPage = pages.find((p) => p.id === activePageId);

  const sideBorderClass =
    aiSide === "left"
      ? "md:border-r md:border-sam-border"
      : "md:border-l md:border-sam-border";

  if (isAiPanelOpen) {
    return (
      <aside
        className={cn(
          "fixed inset-0 z-40 w-full h-dvh md:static md:z-auto md:w-[var(--sam-ai-w,380px)] md:h-full shrink-0 bg-sam-surface flex flex-col overflow-hidden",
          sideBorderClass
        )}
      >
        <AiAgentSidePanel embeddedInRightDock />
      </aside>
    );
  }

  // Painel independente de Conexões & Grafo Local da Nota (sem nenhuma relação com a IA)
  return (
    <aside
      className={cn(
        "fixed inset-0 z-40 w-full h-dvh md:static md:z-auto md:w-[var(--sam-ai-w,368px)] md:h-full shrink-0 bg-sam-surface flex flex-col overflow-hidden",
        sideBorderClass
      )}
    >
      <div className="h-12 md:h-11 px-3 border-b border-sam-border bg-sam-canvas/70 flex items-center justify-between gap-2 select-none shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setConnectionsPanelOpen(false)}
            className="md:hidden p-1.5 -ml-1 rounded-lg hover:bg-sam-subtle text-sam-ink-secondary"
            title="Voltar para a nota"
            aria-label="Voltar"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1 bg-sam-elevated border border-sam-border rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => {
                if (connectionsPanelTab !== "CONNECTIONS") {
                  openConnectionsPanel("CONNECTIONS");
                }
              }}
              className={cn(
                "flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors",
                connectionsPanelTab === "CONNECTIONS"
                  ? "bg-sam-accent text-sam-accent-fg shadow-2xs"
                  : "text-sam-ink-muted hover:text-sam-ink-primary"
              )}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Conexões</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (connectionsPanelTab !== "LOCAL_GRAPH") {
                  openConnectionsPanel("LOCAL_GRAPH");
                }
              }}
              className={cn(
                "flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors",
                connectionsPanelTab === "LOCAL_GRAPH"
                  ? "bg-sam-accent text-sam-accent-fg shadow-2xs"
                  : "text-sam-ink-muted hover:text-sam-ink-primary"
              )}
            >
              <Network className="w-3.5 h-3.5" />
              <span>Grafo Local</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setConnectionsPanelOpen(false)}
          className="hidden md:inline-flex p-1.5 rounded-lg hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
          title="Fechar painel de conexões"
        >
          <PanelRightClose className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {connectionsPanelTab === "CONNECTIONS" ? (
          <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
            {activePageId && currentPage ? (
              <>
                <div className="space-y-1">
                  <div className="font-semibold text-sm md:text-xs text-sam-ink-primary">
                    Conexões de &ldquo;{currentPage.title || "Sem título"}&rdquo;
                  </div>
                  <p className="text-[11px] text-sam-ink-muted leading-relaxed">
                    Veja abaixo todas as notas que apontam para esta página e menções
                    no texto que podem virar link com 1 clique.
                  </p>
                </div>
                <div className="-mt-4">
                  <AutomaticBacklinksPanel
                    pageId={activePageId}
                    emptyMessage="Nenhuma conexão ou menção sem link encontrada ainda. Digite [[ em outra nota para conectar esta página."
                  />
                </div>
              </>
            ) : (
              <p className="text-[11px] text-sam-ink-muted py-6 text-center">
                Abra uma nota para ver as conexões e menções relacionadas.
              </p>
            )}
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col">
            <SamGraphView mode="LOCAL" focusPageId={activePageId} />
          </div>
        )}
      </div>
    </aside>
  );
}
