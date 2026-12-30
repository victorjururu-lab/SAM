"use client";

import React, { useMemo, useState } from "react";
import {
  Bell,
  BookA,
  CalendarDays,
  CheckSquare,
  Clock,
  FilePlus2,
  LayoutGrid,
  Palette,
  Plus,
  Search,
  Sparkles,
  Star,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { SamPageIcon } from "@/components/brand/sam-item-icon";
import { cn, escapeHtml } from "@/lib/utils/cn";

function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const diffMin = Math.floor((Date.now() - ms) / 60000);
  if (diffMin < 1) return "agora";
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH}h`;
  const diffD = Math.floor(diffH / 24);
  if (diffD < 7) return `há ${diffD}d`;
  return new Date(ms).toLocaleDateString("pt-BR");
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Bom dia";
  if (h < 18) return "Boa tarde";
  return "Boa noite";
}

export function SamHomeDashboard() {
  const pages = useWorkspaceStore((s) => s.pages);
  const blocks = useWorkspaceStore((s) => s.blocks);
  const reminders = useWorkspaceStore((s) => s.reminders);
  const glossaries = useWorkspaceStore((s) => s.glossaries);
  const databases = useWorkspaceStore((s) => s.databases);
  const vaultsMeta = useWorkspaceStore((s) => s.vaultsMeta);
  const activeVaultId = useWorkspaceStore((s) => s.activeVaultId);

  const openPageInTab = useWorkspaceStore((s) => s.openPageInTab);
  const openTodayDailyNote = useWorkspaceStore((s) => s.openTodayDailyNote);
  const openTasksInboxInTab = useWorkspaceStore((s) => s.openTasksInboxInTab);
  const createPage = useWorkspaceStore((s) => s.createPage);
  const createCanvasPage = useWorkspaceStore((s) => s.createCanvasPage);
  const createGlossaryPage = useWorkspaceStore((s) => s.createGlossaryPage);
  const createDatabase = useWorkspaceStore((s) => s.createDatabase);
  const addBlock = useWorkspaceStore((s) => s.addBlock);
  const updateBlock = useWorkspaceStore((s) => s.updateBlock);
  const setSearchOpen = useWorkspaceStore((s) => s.setSearchOpen);
  const setAiPanelOpen = useWorkspaceStore((s) => s.setAiPanelOpen);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const [quickCapture, setQuickCapture] = useState("");

  const currentVault = vaultsMeta.find((v) => v.id === activeVaultId);

  const activeItems = useMemo(
    () =>
      pages.filter(
        (p) => !p.isInTrash && p.kind !== "FOLDER" && !p.isTemplate
      ),
    [pages]
  );

  const stats = useMemo(() => {
    const noteCount = activeItems.filter(
      (p) => !p.kind || p.kind === "NOTE"
    ).length;
    const canvasCount = activeItems.filter((p) => p.kind === "CANVAS").length;
    const glossaryCount = activeItems.filter(
      (p) => p.kind === "GLOSSARY"
    ).length;
    const termCount = activeItems
      .filter((p) => p.kind === "GLOSSARY")
      .reduce((acc, p) => acc + (glossaries?.[p.id]?.entries.length ?? 0), 0);
    const dbCount = databases.filter((d) => !d.isInTrash).length;
    return { noteCount, canvasCount, glossaryCount, termCount, dbCount };
  }, [activeItems, databases, glossaries]);

  const recentItems = useMemo(
    () =>
      [...activeItems]
        .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))
        .slice(0, 8),
    [activeItems]
  );

  const favoriteItems = useMemo(
    () => activeItems.filter((p) => p.isFavorite).slice(0, 8),
    [activeItems]
  );

  const openTasks = useMemo(() => {
    const pageById = new Map(activeItems.map((p) => [p.id, p]));
    return blocks
      .filter(
        (b) =>
          b.type === "TASK_ITEM" &&
          !b.props?.checked &&
          pageById.has(b.pageId) &&
          b.plainText.trim().length > 0
      )
      .slice(0, 8)
      .map((b) => ({ block: b, page: pageById.get(b.pageId)! }));
  }, [activeItems, blocks]);

  const upcomingReminders = useMemo(() => {
    const activePageIds = new Set(activeItems.map((p) => p.id));
    return reminders
      .filter((r) => !r.triggered && (!r.pageId || activePageIds.has(r.pageId)))
      .sort((a, b) => (a.remindAt ?? "").localeCompare(b.remindAt ?? ""))
      .slice(0, 5);
  }, [activeItems, reminders]);

  const handleQuickCapture = (e: React.FormEvent) => {
    e.preventDefault();
    const text = quickCapture.trim();
    if (!text) return;
    const safeHtml = escapeHtml(text);
    openTodayDailyNote();
    const todayId = useWorkspaceStore.getState().activePageId;
    if (todayId) {
      const rootBlocks = useWorkspaceStore
        .getState()
        .blocks.filter((b) => b.pageId === todayId && !b.parentBlockId)
        .sort((a, b) => (a.sortOrder < b.sortOrder ? -1 : a.sortOrder > b.sortOrder ? 1 : 0));
      const lastId = rootBlocks[rootBlocks.length - 1]?.id ?? null;
      addBlock(todayId, lastId, "PARAGRAPH", {}, null, safeHtml);
      showToast("Ideia salva na Nota de Hoje!");
    } else {
      const created = createPage({ title: text.slice(0, 60), navigate: true });
      addBlock(created.id, null, "PARAGRAPH", {}, null, safeHtml);
      showToast("Nova nota criada!");
    }
    setQuickCapture("");
  };

  const rawTodayLabel = new Date().toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const todayLabel =
    rawTodayLabel.charAt(0).toUpperCase() + rawTodayLabel.slice(1);

  return (
    <div className="h-full overflow-y-auto px-4 md:px-10 py-6 md:py-10">
      <div className="max-w-5xl mx-auto space-y-6 pb-20">
        {/* Saudação */}
        <header className="space-y-1">
          <div className="text-xs font-medium tracking-wide text-sam-ink-muted">
            {todayLabel}
            {currentVault ? ` · ${currentVault.name}` : ""}
          </div>
          <h1 className="font-serif text-3xl md:text-4xl font-bold text-sam-ink-primary">
            {getGreeting()}!
          </h1>
        </header>

        {/* Captura rápida */}
        <form
          onSubmit={handleQuickCapture}
          className="rounded-sam-xl bg-sam-elevated border border-sam-border shadow-xs p-2.5 flex items-center gap-2"
        >
          <Plus className="w-4 h-4 text-sam-accent ml-1.5 shrink-0" />
          <input
            type="text"
            value={quickCapture}
            onChange={(e) => setQuickCapture(e.target.value)}
            placeholder="Ideia, tarefa ou lembrete rápido..."
            className="flex-1 min-w-0 bg-transparent text-sm text-sam-ink-primary placeholder:text-sam-ink-faint focus:outline-none py-1.5"
          />
          <button
            type="submit"
            disabled={!quickCapture.trim()}
            className="px-3.5 py-1.5 rounded-sam-md bg-sam-accent text-sam-accent-fg text-xs font-semibold hover:bg-sam-accent-hover disabled:opacity-40 shrink-0"
          >
            Salvar
          </button>
        </form>

        {/* Atalhos rápidos */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
          <button
            type="button"
            onClick={() => createPage({ navigate: true })}
            className="flex items-center gap-2 px-3 py-2.5 rounded-sam-lg bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary font-medium transition-colors"
          >
            <FilePlus2 className="w-4 h-4 text-sam-accent shrink-0" />
            <span className="truncate">Nova Nota</span>
          </button>
          <button
            type="button"
            onClick={() => createCanvasPage("Novo Quadro", null)}
            className="flex items-center gap-2 px-3 py-2.5 rounded-sam-lg bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary font-medium transition-colors"
          >
            <Palette className="w-4 h-4 text-sam-ai shrink-0" />
            <span className="truncate">Novo Canvas</span>
          </button>
          <button
            type="button"
            onClick={() => createGlossaryPage("Novo Glossário", null)}
            className="flex items-center gap-2 px-3 py-2.5 rounded-sam-lg bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary font-medium transition-colors"
          >
            <BookA className="w-4 h-4 text-violet-500 shrink-0" />
            <span className="truncate">Novo Glossário</span>
          </button>
          <button
            type="button"
            onClick={() =>
              createDatabase({ displayMode: "FULL_PAGE", name: "Nova Coleção" })
            }
            className="flex items-center gap-2 px-3 py-2.5 rounded-sam-lg bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary font-medium transition-colors"
          >
            <LayoutGrid className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="truncate">Nova Coleção</span>
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex items-center gap-2 px-3 py-2.5 rounded-sam-lg bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary font-medium transition-colors"
          >
            <Search className="w-4 h-4 text-sam-ink-muted shrink-0" />
            <span className="truncate">Buscar</span>
          </button>
          <button
            type="button"
            onClick={() => setAiPanelOpen(true)}
            className="flex items-center gap-2 px-3 py-2.5 rounded-sam-lg bg-sam-ai-soft hover:opacity-90 border border-sam-ai/30 text-sam-ai font-medium transition-opacity"
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span className="truncate">Assistente IA</span>
          </button>
        </div>

        {/* Resumo do cofre */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <StatCard label="Notas" value={stats.noteCount} />
          <StatCard label="Quadros Canvas" value={stats.canvasCount} />
          <StatCard
            label="Glossários"
            value={stats.glossaryCount}
            sub={
              stats.termCount > 0
                ? `${stats.termCount} ${stats.termCount === 1 ? "termo" : "termos"}`
                : undefined
            }
          />
          <StatCard label="Coleções" value={stats.dbCount} />
        </div>

        {/* Grade principal */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Tarefas pendentes */}
          <section className="rounded-sam-xl bg-sam-elevated border border-sam-border p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-sam-ink-primary flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-sam-accent" />
                Tarefas pendentes
              </h2>
              <button
                type="button"
                onClick={() => openTasksInboxInTab(true)}
                className="text-[11px] text-sam-accent hover:underline"
              >
                Ver todas
              </button>
            </div>

            {openTasks.length === 0 ? (
              <p className="text-xs text-sam-ink-muted py-4 text-center">
                Nenhuma tarefa pendente no momento.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {openTasks.map(({ block, page }) => (
                  <li
                    key={block.id}
                    className="flex items-start gap-2.5 p-2 rounded-sam-md hover:bg-sam-surface transition-colors text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={false}
                      onChange={() => {
                        updateBlock(block.id, { props: { checked: true } });
                        showToast("Tarefa concluída!");
                      }}
                      className="mt-0.5 accent-[hsl(var(--sam-accent))] cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sam-ink-primary break-words">
                        {block.plainText}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          openPageInTab(page.id, { inNewTab: false })
                        }
                        className="text-[10px] text-sam-ink-muted hover:text-sam-accent truncate max-w-full"
                      >
                        em {page.title || "Sem título"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Recentes */}
          <section className="rounded-sam-xl bg-sam-elevated border border-sam-border p-4 space-y-3">
            <h2 className="text-sm font-semibold text-sam-ink-primary flex items-center gap-2">
              <Clock className="w-4 h-4 text-sam-ink-muted" />
              Editados recentemente
            </h2>

            {recentItems.length === 0 ? (
              <p className="text-xs text-sam-ink-muted py-4 text-center">
                Crie sua primeira nota para vê-la aqui.
              </p>
            ) : (
              <ul className="space-y-1">
                {recentItems.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() =>
                        openPageInTab(item.id, { inNewTab: false })
                      }
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-sam-md hover:bg-sam-surface text-left transition-colors text-xs"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <SamPageIcon
                          kind={item.kind}
                          iconValue={item.iconValue}
                          className="w-3.5 h-3.5 text-sam-ink-muted"
                        />
                        <span className="truncate font-medium text-sam-ink-primary">
                          {item.title || "Sem título"}
                        </span>
                      </span>
                      <span className="text-[10px] text-sam-ink-muted shrink-0">
                        {formatRelativeTime(item.updatedAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Favoritos */}
          <section className="rounded-sam-xl bg-sam-elevated border border-sam-border p-4 space-y-3">
            <h2 className="text-sm font-semibold text-sam-ink-primary flex items-center gap-2">
              <Star className="w-4 h-4 text-amber-500" />
              Favoritos
            </h2>
            {favoriteItems.length === 0 ? (
              <p className="text-xs text-sam-ink-muted py-4 text-center">
                Marque a estrela em notas, Canvas ou glossários para fixá-los aqui.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {favoriteItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openPageInTab(item.id, { inNewTab: false })}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sam-md bg-sam-surface hover:bg-sam-accent-soft border border-sam-border text-xs text-sam-ink-primary hover:text-sam-accent transition-colors"
                  >
                    <SamPageIcon
                      kind={item.kind}
                      iconValue={item.iconValue}
                      className="w-3.5 h-3.5"
                    />
                    <span className="truncate max-w-[180px]">
                      {item.title || "Sem título"}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Lembretes próximos */}
          <section className="rounded-sam-xl bg-sam-elevated border border-sam-border p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-sam-ink-primary flex items-center gap-2">
                <Bell className="w-4 h-4 text-sam-accent" />
                Lembretes próximos
              </h2>
              <button
                type="button"
                onClick={openTodayDailyNote}
                className="inline-flex items-center gap-1 text-[11px] text-sam-accent hover:underline"
              >
                <CalendarDays className="w-3 h-3" />
                Nota de hoje
              </button>
            </div>
            {upcomingReminders.length === 0 ? (
              <p className="text-xs text-sam-ink-muted py-4 text-center">
                Nenhum lembrete agendado.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {upcomingReminders.map((r) => {
                  const dt = r.remindAt ? new Date(r.remindAt) : null;
                  const dtLabel =
                    dt && Number.isFinite(dt.getTime())
                      ? dt.toLocaleString("pt-BR", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "";
                  return (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() =>
                          r.pageId && openPageInTab(r.pageId, { inNewTab: false })
                        }
                        className={cn(
                          "w-full text-left flex items-center justify-between gap-2 px-2.5 py-2 rounded-sam-md bg-sam-surface hover:bg-sam-subtle transition-colors text-xs"
                        )}
                      >
                        <span className="truncate text-sam-ink-primary">
                          {r.label}
                        </span>
                        {dtLabel && (
                          <span className="text-[10px] font-mono text-sam-ink-muted shrink-0">
                            {dtLabel}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: number;
  sub?: string;
}) {
  return (
    <div className="rounded-sam-lg bg-sam-surface/70 border border-sam-border px-3.5 py-3">
      <div className="text-2xl font-serif font-bold text-sam-ink-primary leading-none">
        {value}
      </div>
      <div className="text-[11px] text-sam-ink-muted mt-1 flex items-center justify-between gap-1">
        <span>{label}</span>
        {sub && <span className="text-[10px] text-sam-ink-faint">{sub}</span>}
      </div>
    </div>
  );
}
