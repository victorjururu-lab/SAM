"use client";

import React from "react";
import { Link2, Network, PanelRightClose, Sparkles } from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import { AiAgentSidePanel } from "@/components/ai/chat-panel/ai-agent-panel";
import { AutomaticBacklinksPanel } from "@/components/editor/mentions/mention-and-backlinks";
import { SamGraphView } from "@/components/graph/sam-graph-view";
import { cn } from "@/lib/utils/cn";

export function WorkspaceRightPanel() {
  const {
    isAiPanelOpen,
    setAiPanelOpen,
    rightPanelTab,
    setRightPanelTab,
    activePageId,
    pages,
  } = useWorkspaceStore();

  const aiSide = useAppearanceStore((s) => s.config.layout.aiPanelPosition);

  if (!isAiPanelOpen) return null;

  const currentPage = pages.find((p) => p.id === activePageId);

  return (
    <aside
      className={cn(
        "fixed inset-0 z-40 w-full h-dvh md:static md:z-auto md:w-[var(--sam-ai-w,368px)] md:h-full shrink-0 bg-sam-surface flex flex-col overflow-hidden",
        aiSide === "left"
          ? "border-r border-sam-border"
          : "border-l border-sam-border"
      )}
    >
      {/* Barra de Abas Minimalista do Painel Direito */}
      <div className="h-11 md:h-10 px-2.5 border-b border-sam-border bg-sam-surface flex items-center justify-between select-none shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setRightPanelTab("AI")}
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded-sam-sm text-xs font-medium transition-colors",
              rightPanelTab === "AI"
                ? "bg-sam-ai-soft text-sam-ai"
                : "text-sam-ink-muted hover:text-sam-ink-primary hover:bg-sam-subtle"
            )}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Chat IA</span>
          </button>

          <button
            type="button"
            onClick={() => setRightPanelTab("CONNECTIONS")}
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded-sam-sm text-xs font-medium transition-colors",
              rightPanelTab === "CONNECTIONS"
                ? "bg-sam-accent-soft text-sam-accent"
                : "text-sam-ink-muted hover:text-sam-ink-primary hover:bg-sam-subtle"
            )}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Conexões</span>
          </button>

          <button
            type="button"
            onClick={() => setRightPanelTab("LOCAL_GRAPH")}
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded-sam-sm text-xs font-medium transition-colors",
              rightPanelTab === "LOCAL_GRAPH"
                ? "bg-sam-accent-soft text-sam-accent"
                : "text-sam-ink-muted hover:text-sam-ink-primary hover:bg-sam-subtle"
            )}
          >
            <Network className="w-3.5 h-3.5" />
            <span>Grafo Local</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setAiPanelOpen(false)}
          className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
          title="Recolher painel direito"
        >
          <PanelRightClose className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Conteúdo da Aba Selecionada */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {rightPanelTab === "AI" && <AiAgentSidePanel embeddedInRightDock />}

        {rightPanelTab === "CONNECTIONS" && (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
            <div className="font-semibold text-sam-ink-primary">
              Conexões de &ldquo;{currentPage?.title ?? "Nota atual"}&rdquo;
            </div>
            <p className="text-[11px] text-sam-ink-muted leading-relaxed">
              Veja abaixo todas as páginas que apontam para esta nota e menções
              encontradas no texto que você pode transformar em link com 1
              clique.
            </p>
            {activePageId && (
              <div className="-mt-6">
                <AutomaticBacklinksPanel pageId={activePageId} />
              </div>
            )}
          </div>
        )}

        {rightPanelTab === "LOCAL_GRAPH" && (
          <div className="flex-1 min-h-0 flex flex-col">
            <SamGraphView mode="LOCAL" focusPageId={activePageId} />
          </div>
        )}
      </div>
    </aside>
  );
}
