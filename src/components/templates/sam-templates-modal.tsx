"use client";

import React, { useEffect, useState } from "react";
import {
  CalendarDays,
  FilePlus2,
  LayoutTemplate,
  Sparkles,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import {
  SAM_BUILT_IN_TEMPLATES,
  type SamBuiltInTemplate,
} from "@/lib/templates/sam-templates";
import { parseMarkdownToBlocks } from "@/lib/import-export/converters";
import { SamPageIcon } from "@/components/brand/sam-item-icon";
import { cn } from "@/lib/utils/cn";

export function SamTemplatesModal() {
  const {
    isTemplatesModalOpen,
    setTemplatesModalOpen,
    pages,
    currentUserId,
    createPage,
    importBlocksIntoNewPage,
    addPageTag,
    openTodayDailyNote,
    showToast,
  } = useWorkspaceStore();

  const [category, setCategory] = useState<string>("TODOS");

  useEffect(() => {
    if (!isTemplatesModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setTemplatesModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isTemplatesModalOpen, setTemplatesModalOpen]);

  if (!isTemplatesModalOpen) return null;

  const userTemplates = pages.filter((p) => !p.isInTrash && p.isTemplate);
  const categories = ["TODOS", "Produtividade", "Estudos", "Criatividade", "Pessoal"];

  const filteredBuiltIn =
    category === "TODOS"
      ? SAM_BUILT_IN_TEMPLATES
      : SAM_BUILT_IN_TEMPLATES.filter((t) => t.category === category);

  const handleUseBuiltIn = (tpl: SamBuiltInTemplate) => {
    const parsed = parseMarkdownToBlocks(tpl.markdown, "temp", currentUserId);
    const created = importBlocksIntoNewPage(tpl.name, parsed.blocks, null, {
      navigate: true,
    });
    for (const tag of tpl.tags) {
      addPageTag(created.id, tag);
    }
    setTemplatesModalOpen(false);
    showToast(`Nota criada a partir do modelo "${tpl.name}"!`);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setTemplatesModalOpen(false)}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[86vh] rounded-sam-xl bg-sam-elevated border border-sam-border shadow-sam-float flex flex-col overflow-hidden animate-sam-spring-in text-xs"
      >
        {/* Cabeçalho */}
        <div className="px-4 py-3 border-b border-sam-border bg-sam-surface flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LayoutTemplate className="w-4 h-4 text-sam-accent" />
            <div>
              <h3 className="text-sm font-semibold text-sam-ink-primary">
                Galeria de Modelos & Nota Diária
              </h3>
              <p className="text-[11px] text-sam-ink-muted">
                Comece uma nota pronta em 1 clique ou reutilize seus próprios modelos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTemplatesModalOpen(false)}
            className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Destaque rápido: Nota de Hoje */}
        <div className="px-4 pt-3 pb-2 border-b border-sam-border bg-sam-surface/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-sam-accent shrink-0" />
            <div>
              <div className="font-semibold text-sam-ink-primary">
                Nota de Hoje ({new Date().toLocaleDateString("pt-BR")})
              </div>
              <div className="text-[11px] text-sam-ink-muted">
                Abre ou cria automaticamente o registro diário de hoje.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              openTodayDailyNote();
              setTemplatesModalOpen(false);
            }}
            className="px-3 py-1.5 rounded-sam-md bg-sam-accent text-sam-accent-fg font-medium hover:bg-sam-accent-hover transition-colors"
          >
            Abrir Nota de Hoje
          </button>
        </div>

        {/* Filtro de categorias */}
        <div className="px-4 py-2 border-b border-sam-border flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={cn(
                "px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors shrink-0",
                category === cat
                  ? "bg-sam-accent text-sam-accent-fg"
                  : "bg-sam-surface border border-sam-border text-sam-ink-secondary hover:bg-sam-subtle"
              )}
            >
              {cat === "TODOS" ? "Todos" : cat}
            </button>
          ))}
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {userTemplates.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted">
                Seus Modelos Salvos ({userTemplates.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {userTemplates.map((ut) => (
                  <button
                    key={ut.id}
                    type="button"
                    onClick={() => {
                      createPage({
                        templatePageId: ut.id,
                        navigate: true,
                      });
                      setTemplatesModalOpen(false);
                      showToast(`Criada a partir do seu modelo "${ut.title}"!`);
                    }}
                    className="p-3 rounded-sam-lg bg-sam-surface border border-sam-border hover:border-sam-accent text-left transition-colors space-y-1"
                  >
                    <div className="flex items-center gap-2 font-semibold text-sam-ink-primary">
                      <SamPageIcon
                        kind={ut.kind}
                        iconValue={ut.iconValue}
                        className="w-4 h-4 text-sam-accent shrink-0"
                      />
                      <span className="truncate">{ut.title}</span>
                    </div>
                    <p className="text-[11px] text-sam-ink-muted">
                      Modelo personalizado do seu cofre
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-sam-accent" />
              Modelos Prontos do SAM
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredBuiltIn.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleUseBuiltIn(tpl)}
                  className="p-3 rounded-sam-lg bg-sam-surface border border-sam-border hover:border-sam-accent text-left transition-all flex flex-col justify-between gap-2 group"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-semibold text-sam-ink-primary">
                        <SamPageIcon
                          kind="NOTE"
                          iconValue={tpl.icon}
                          className="w-4 h-4 text-sam-accent shrink-0"
                        />
                        <span>{tpl.name}</span>
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sam-elevated border border-sam-border text-sam-ink-muted">
                        {tpl.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-sam-ink-muted leading-relaxed">
                      {tpl.description}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-1 flex-wrap">
                      {tpl.tags.map((tg) => (
                        <span
                          key={tg}
                          className="text-[10px] px-1.5 py-0.2 rounded bg-sam-accent-soft text-sam-accent"
                        >
                          #{tg}
                        </span>
                      ))}
                    </div>
                    <span className="text-[11px] font-medium text-sam-accent opacity-80 group-hover:opacity-100 flex items-center gap-1">
                      <FilePlus2 className="w-3 h-3" />
                      Usar
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
