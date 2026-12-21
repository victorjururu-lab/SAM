"use client";

import React, { useMemo, useState } from "react";
import {
  Bell,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Circle,
  ExternalLink,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { SamPageIcon } from "@/components/brand/sam-item-icon";
import { cn, formatLocalIsoDate } from "@/lib/utils/cn";
import { compareSortOrder } from "@/lib/utils/fractional";

export function SamTasksInboxView() {
  const {
    pages,
    blocks,
    reminders,
    updateBlock,
    addBlock,
    openPageInTab,
    openTodayDailyNote,
    addReminder,
    toggleReminderTriggered,
    deleteReminder,
    showToast,
  } = useWorkspaceStore();

  const [tab, setTab] = useState<"TASKS" | "REMINDERS">("TASKS");
  const [statusFilter, setStatusFilter] = useState<"PENDING" | "DONE" | "ALL">("PENDING");
  const [search, setSearch] = useState("");
  const [quickTaskText, setQuickTaskText] = useState("");
  const [newRemLabel, setNewRemLabel] = useState("");
  const [newRemDate, setNewRemDate] = useState(() =>
    formatLocalIsoDate(new Date())
  );

  const activePageById = useMemo(() => {
    const map = new Map(
      pages.filter((p) => !p.isInTrash).map((p) => [p.id, p])
    );
    return map;
  }, [pages]);

  const allTasks = useMemo(() => {
    return blocks
      .filter((b) => b.type === "TASK_ITEM" && activePageById.has(b.pageId))
      .map((b) => ({
        block: b,
        page: activePageById.get(b.pageId)!,
        checked: Boolean(b.props?.checked),
      }));
  }, [activePageById, blocks]);

  const pendingTaskCount = allTasks.filter((t) => !t.checked).length;
  const doneTaskCount = allTasks.filter((t) => t.checked).length;

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allTasks.filter((t) => {
      if (statusFilter === "PENDING" && t.checked) return false;
      if (statusFilter === "DONE" && !t.checked) return false;
      if (!q) return true;
      return (
        t.block.plainText.toLowerCase().includes(q) ||
        t.page.title.toLowerCase().includes(q)
      );
    });
  }, [allTasks, search, statusFilter]);

  const groupedByPage = useMemo(() => {
    const groups = new Map<
      string,
      { page: (typeof allTasks)[number]["page"]; items: typeof allTasks }
    >();
    for (const t of filteredTasks) {
      const existing = groups.get(t.page.id);
      if (existing) existing.items.push(t);
      else groups.set(t.page.id, { page: t.page, items: [t] });
    }
    return Array.from(groups.values());
  }, [filteredTasks]);

  const pendingReminders = reminders.filter((r) => !r.triggered);
  const sortedReminders = useMemo(() => {
    return [...reminders].sort((a, b) => {
      if (a.triggered !== b.triggered) return a.triggered ? 1 : -1;
      return a.remindAt.localeCompare(b.remindAt);
    });
  }, [reminders]);

  const handleQuickAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    const text = quickTaskText.trim();
    if (!text) return;
    // Adiciona na Nota Diária de hoje (criando-a se ainda não existir) ou primeira nota ativa
    openTodayDailyNote();
    const state = useWorkspaceStore.getState();
    const targetPageId = state.activePageId;
    if (targetPageId) {
      const pageBlocks = state.blocks
        .filter((b) => b.pageId === targetPageId && !b.parentBlockId)
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
      const lastId = pageBlocks[pageBlocks.length - 1]?.id ?? null;
      addBlock(targetPageId, lastId, "TASK_ITEM", { checked: false }, null, text);
      // Mantém o usuário na Central de Tarefas
      state.openTasksInboxInTab(false);
      setQuickTaskText("");
      showToast("Tarefa adicionada na Nota de Hoje!");
    }
  };

  const handleAddReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRemLabel.trim()) return;
    const fallbackDay = formatLocalIsoDate(new Date());
    const chosenDay = /^\d{4}-\d{2}-\d{2}$/.test(newRemDate.trim())
      ? newRemDate.trim()
      : fallbackDay;
    const parsed = new Date(`${chosenDay}T09:00:00`);
    const safeIso = Number.isNaN(parsed.getTime())
      ? new Date().toISOString()
      : parsed.toISOString();
    if (chosenDay !== newRemDate) {
      setNewRemDate(chosenDay);
    }
    const targetPageId =
      useWorkspaceStore.getState().activePageId ||
      pages.find((p) => !p.isInTrash && p.kind !== "FOLDER")?.id ||
      "";
    addReminder({
      pageId: targetPageId,
      remindAt: safeIso,
      label: newRemLabel.trim(),
    });
    setNewRemLabel("");
    showToast("Lembrete criado!");
  };

  return (
    <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 md:px-10 py-6 pb-24 space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-sam-lg bg-sam-accent-soft text-sam-accent flex items-center justify-center">
            <CheckSquare className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-serif text-xl sm:text-2xl font-semibold text-sam-ink-primary">
              Central de Tarefas & Lembretes
            </h1>
            <p className="text-xs text-sam-ink-muted">
              Todas as caixas de seleção e lembretes espalhados pelo seu cofre, em um só lugar.
            </p>
          </div>
        </div>

        {/* Alternador Tarefas / Lembretes */}
        <div className="flex items-center bg-sam-surface border border-sam-border rounded-sam-md p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setTab("TASKS")}
            className={cn(
              "px-3 py-1.5 rounded-sam-sm font-medium transition-colors flex items-center gap-1.5",
              tab === "TASKS"
                ? "bg-sam-accent text-sam-accent-fg"
                : "text-sam-ink-secondary hover:text-sam-ink-primary"
            )}
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Tarefas</span>
            <span className="text-[10px] opacity-85">({pendingTaskCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("REMINDERS")}
            className={cn(
              "px-3 py-1.5 rounded-sam-sm font-medium transition-colors flex items-center gap-1.5",
              tab === "REMINDERS"
                ? "bg-sam-accent text-sam-accent-fg"
                : "text-sam-ink-secondary hover:text-sam-ink-primary"
            )}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Lembretes</span>
            <span className="text-[10px] opacity-85">({pendingReminders.length})</span>
          </button>
        </div>
      </div>

      {tab === "TASKS" ? (
        <>
          {/* Captura rápida de tarefa */}
          <form
            onSubmit={handleQuickAddTask}
            className="flex items-center gap-2 p-2 rounded-sam-lg bg-sam-surface border border-sam-border focus-within:border-sam-accent transition-colors"
          >
            <Plus className="w-4 h-4 text-sam-accent ml-1.5 shrink-0" />
            <input
              type="text"
              value={quickTaskText}
              onChange={(e) => setQuickTaskText(e.target.value)}
              placeholder="Adicionar tarefa rápida na Nota de Hoje..."
              className="flex-1 bg-transparent text-xs text-sam-ink-primary placeholder:text-sam-ink-muted focus:outline-none py-1"
            />
            <button
              type="submit"
              disabled={!quickTaskText.trim()}
              className="px-3 py-1.5 rounded-sam-sm bg-sam-accent text-sam-accent-fg text-xs font-medium hover:bg-sam-accent-hover disabled:opacity-45"
            >
              Adicionar
            </button>
          </form>

          {/* Filtros e Busca */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "PENDING", label: `Pendentes (${pendingTaskCount})` },
                  { id: "DONE", label: `Concluídas (${doneTaskCount})` },
                  { id: "ALL", label: `Todas (${allTasks.length})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={cn(
                    "px-2.5 py-1 rounded-full font-medium transition-colors",
                    statusFilter === f.id
                      ? "bg-sam-accent-soft text-sam-accent"
                      : "bg-sam-surface border border-sam-border text-sam-ink-secondary hover:bg-sam-subtle"
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-sam-md bg-sam-surface border border-sam-border">
              <Search className="w-3.5 h-3.5 text-sam-ink-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar tarefas..."
                className="bg-transparent text-xs w-36 focus:outline-none text-sam-ink-primary"
              />
            </div>
          </div>

          {/* Lista agrupada por Nota */}
          {groupedByPage.length === 0 ? (
            <div className="p-10 rounded-sam-xl border border-dashed border-sam-border text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-sam-accent/60 mx-auto" />
              <div className="text-sm font-medium text-sam-ink-primary">
                {statusFilter === "PENDING"
                  ? "Tudo em dia! Nenhuma tarefa pendente."
                  : "Nenhuma tarefa encontrada."}
              </div>
              <p className="text-xs text-sam-ink-muted">
                Digite <code>[] </code> ou <code>/checklist</code> em qualquer nota para criar tarefas que aparecem aqui automaticamente.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {groupedByPage.map(({ page, items }) => (
                <div
                  key={page.id}
                  className="rounded-sam-lg bg-sam-elevated border border-sam-border overflow-hidden"
                >
                  <div className="px-3.5 py-2 bg-sam-surface/70 border-b border-sam-border flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openPageInTab(page.id, { inNewTab: false })}
                      className="flex items-center gap-2 text-xs font-semibold text-sam-ink-primary hover:text-sam-accent truncate"
                    >
                      <SamPageIcon
                        kind={page.kind}
                        iconValue={page.iconValue}
                        className="w-3.5 h-3.5 text-sam-ink-muted shrink-0"
                      />
                      <span className="truncate">{page.title || "Sem título"}</span>
                      <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
                    </button>
                    <span className="text-[10px] text-sam-ink-muted shrink-0">
                      {items.length} item(ns)
                    </span>
                  </div>

                  <div className="divide-y divide-sam-border/50">
                    {items.map(({ block, checked }) => (
                      <div
                        key={block.id}
                        className="px-3.5 py-2.5 flex items-start gap-2.5 hover:bg-sam-subtle/40 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            updateBlock(block.id, {
                              props: { checked: !checked },
                            })
                          }
                          className="mt-0.5 text-sam-accent shrink-0"
                          aria-label={
                            checked ? "Marcar como pendente" : "Concluir tarefa"
                          }
                        >
                          {checked ? (
                            <CheckCircle2 className="w-4 h-4 text-sam-success" />
                          ) : (
                            <Circle className="w-4 h-4 text-sam-ink-muted hover:text-sam-accent" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openPageInTab(page.id, {
                              highlightBlockId: block.id,
                              inNewTab: false,
                            })
                          }
                          className={cn(
                            "flex-1 text-left text-xs leading-relaxed",
                            checked
                              ? "line-through text-sam-ink-muted"
                              : "text-sam-ink-primary"
                          )}
                        >
                          {block.plainText || "Tarefa sem texto"}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        /* ABA DE LEMBRETES */
        <div className="space-y-4">
          <form
            onSubmit={handleAddReminder}
            className="p-3 rounded-sam-lg bg-sam-surface border border-sam-border flex flex-wrap sm:flex-nowrap items-center gap-2 text-xs"
          >
            <input
              type="text"
              value={newRemLabel}
              onChange={(e) => setNewRemLabel(e.target.value)}
              placeholder="Do que você precisa lembrar?"
              className="flex-1 min-w-[180px] bg-sam-elevated border border-sam-border rounded-sam-sm px-2.5 py-1.5 text-sam-ink-primary focus:outline-none focus:border-sam-accent"
            />
            <div className="flex items-center gap-1.5 bg-sam-elevated border border-sam-border rounded-sam-sm px-2 py-1">
              <Calendar className="w-3.5 h-3.5 text-sam-ink-muted" />
              <input
                type="date"
                value={newRemDate}
                onChange={(e) => setNewRemDate(e.target.value)}
                className="bg-transparent text-xs text-sam-ink-primary focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!newRemLabel.trim()}
              className="px-3 py-1.5 rounded-sam-sm bg-sam-accent text-sam-accent-fg font-medium hover:bg-sam-accent-hover disabled:opacity-45"
            >
              + Lembrete
            </button>
          </form>

          {sortedReminders.length === 0 ? (
            <div className="p-10 rounded-sam-xl border border-dashed border-sam-border text-center space-y-2">
              <Bell className="w-8 h-8 text-sam-accent/60 mx-auto" />
              <div className="text-sm font-medium text-sam-ink-primary">
                Nenhum lembrete agendado
              </div>
              <p className="text-xs text-sam-ink-muted">
                Crie lembretes acima ou peça ao Assistente IA (ex: &ldquo;Me lembre amanhã de revisar o projeto&rdquo;).
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {sortedReminders.map((rem) => {
                const targetPage = activePageById.get(rem.pageId);
                return (
                  <div
                    key={rem.id}
                    className={cn(
                      "p-3 rounded-sam-lg bg-sam-elevated border border-sam-border flex items-center justify-between gap-3 text-xs",
                      rem.triggered && "opacity-60"
                    )}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleReminderTriggered(rem.id)}
                        className="mt-0.5 shrink-0"
                      >
                        {rem.triggered ? (
                          <CheckCircle2 className="w-4 h-4 text-sam-success" />
                        ) : (
                          <Circle className="w-4 h-4 text-sam-ink-muted hover:text-sam-accent" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <div
                          className={cn(
                            "font-medium text-sam-ink-primary",
                            rem.triggered && "line-through text-sam-ink-muted"
                          )}
                        >
                          {rem.label}
                        </div>
                        <div className="text-[11px] text-sam-ink-muted flex items-center gap-2 mt-0.5 flex-wrap">
                          <span>
                            {new Date(rem.remindAt).toLocaleDateString("pt-BR")}
                          </span>
                          {targetPage && (
                            <button
                              type="button"
                              onClick={() =>
                                openPageInTab(targetPage.id, { inNewTab: false })
                              }
                              className="text-sam-accent hover:underline"
                            >
                              Abrir &ldquo;{targetPage.title}&rdquo;
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => deleteReminder(rem.id)}
                      className="p-1.5 rounded hover:bg-sam-subtle text-sam-ink-faint hover:text-sam-danger shrink-0"
                      title="Excluir lembrete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
