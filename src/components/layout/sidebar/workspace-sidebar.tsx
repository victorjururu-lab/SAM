"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  MouseSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  CalendarDays,
  BookA,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerLeftUp,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Hash,
  Home,
  LayoutGrid,
  LayoutTemplate,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { samConfirm } from "@/stores/dialog-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import { SamVaultIcon } from "@/components/brand/sam-item-icon";
import { SamGuestSidebarBanner } from "@/components/auth/sam-auth-gate";
import type { SamPage } from "@/types/workspace";
import { cn } from "@/lib/utils/cn";
import { compareSortOrder } from "@/lib/utils/fractional";

export function WorkspaceSidebar() {
  const {
    savingState,
    activeVaultId,
    vaultsMeta,
    setVaultSwitcherOpen,
    pages,
    blocks,
    reminders,
    databases,
    activePageId,
    activeTagFilter,
    setActiveTagFilter,
    isSidebarOpen,
    setSidebarOpen,
    openPageInTab,
    openTodayDailyNote,
    openTasksInboxInTab,
    openHomeInTab,
    setTemplatesModalOpen,
    createPage,
    createFolder,
    createCanvasPage,
    createGlossaryPage,
    createDatabase,
    updatePage,
    moveSidebarItem,
    duplicatePage,
    movePageToTrash,
    restorePageFromTrash,
    permanentlyDeletePage,
    emptyTrash,
    canUndo,
    undo,
  } = useWorkspaceStore();

  const [explorerTab, setExplorerTab] = useState<"FILES" | "FAVORITES" | "TAGS">(
    "FILES"
  );
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({
    folder_viagens: true,
    folder_gastronomia: true,
    folder_rotina: true,
    folder_personagens: true,
    sec_trash: false,
  });
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const sidebarSide = useAppearanceStore((s) => s.config.layout.sidebarPosition);

  // Desktop: arrasta pela linha inteira com o mouse (6px).
  // Celular: arrasta pela alça ⋮⋮ (touch-none, sem brigar com o scroll da lista!).
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 80, tolerance: 5 } })
  );

  // Prioriza o alvo exato sob o dedo/ponteiro; se deslizar levemente para fora,
  // faz fallback para a nota/pasta mais próxima (sem jogar para a raiz por acidente).
  const sidebarCollisionDetection = useCallback<CollisionDetection>((args) => {
    const pointerHits = pointerWithin(args);
    if (pointerHits.length > 0) return pointerHits;
    const itemContainers = args.droppableContainers.filter(
      (c) => String(c.id) !== "root::vault"
    );
    if (itemContainers.length === 0) return [];
    return closestCenter({ ...args, droppableContainers: itemContainers });
  }, []);

  const toggleExpand = (key: string) =>
    setExpandedIds((prev) => ({ ...prev, [key]: !prev[key] }));

  const activeNonTrashPages = useMemo(
    () => pages.filter((p) => !p.isInTrash),
    [pages]
  );

  const pendingTodosCount = useMemo(() => {
    const activeIds = new Set(activeNonTrashPages.map((p) => p.id));
    const openBlocks = blocks.filter(
      (b) => b.type === "TASK_ITEM" && !b.props?.checked && activeIds.has(b.pageId)
    ).length;
    const openRems = reminders.filter(
      (r) => !r.triggered && (!r.pageId || activeIds.has(r.pageId))
    ).length;
    return openBlocks + openRems;
  }, [activeNonTrashPages, blocks, reminders]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of activeNonTrashPages) {
      if (p.kind === "FOLDER" || p.isTemplate) continue;
      for (const t of p.tags ?? []) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [activeNonTrashPages]);

  if (!isSidebarOpen) return null;

  const currentVault =
    vaultsMeta.find((v) => v.id === activeVaultId) ?? vaultsMeta[0];

  const draggedItem = activeDragId
    ? activeNonTrashPages.find((p) => p.id === activeDragId) ?? null
    : null;

  const favoritePages = activeNonTrashPages
    .filter((p) => p.isFavorite && !p.isTemplate && p.kind !== "FOLDER")
    .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));

  const rootItems = activeNonTrashPages
    .filter((p) => !p.parentPageId && !p.parentDatabaseId && !p.isTemplate)
    .sort((a, b) => {
      if (a.kind === "FOLDER" && b.kind !== "FOLDER") return -1;
      if (a.kind !== "FOLDER" && b.kind === "FOLDER") return 1;
      return compareSortOrder(a.sortOrder, b.sortOrder);
    });

  const filteredByTagPages = activeTagFilter
    ? activeNonTrashPages.filter(
        (p) =>
          p.kind !== "FOLDER" &&
          !p.isTemplate &&
          (p.tags ?? []).includes(activeTagFilter)
      )
    : [];

  const trashedPages = pages.filter((p) => p.isInTrash);

  const getChildren = (parentId: string) =>
    activeNonTrashPages
      .filter(
        (p) =>
          p.parentPageId === parentId &&
          !p.parentDatabaseId &&
          !p.isTemplate
      )
      .sort((a, b) => {
        if (a.kind === "FOLDER" && b.kind !== "FOLDER") return -1;
        if (a.kind !== "FOLDER" && b.kind === "FOLDER") return 1;
        return compareSortOrder(a.sortOrder, b.sortOrder);
      });

  const isCollectionPage = (page: SamPage) =>
    page.kind === "COLLECTION" ||
    databases.some(
      (d) => d.hostPageId === page.id && d.displayMode === "FULL_PAGE"
    );

  // Verifica se `candidateFolder` é descendente de `dragged` (para bloquear ciclos visualmente)
  const isInvalidFolderTarget = (candidateFolder: SamPage): boolean => {
    if (!draggedItem) return false;
    if (candidateFolder.id === draggedItem.id) return true;
    if (candidateFolder.ancestryPath.includes(`/${draggedItem.id}/`)) {
      return true;
    }
    return false;
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
    try {
      navigator.vibrate?.(12);
    } catch {
      /* ignora */
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const draggedId = String(event.active.id);
    const overRaw = event.over?.id ? String(event.over.id) : null;
    setActiveDragId(null);

    if (!overRaw) return;

    if (overRaw === "root::vault") {
      moveSidebarItem(draggedId, null, null);
      return;
    }

    if (overRaw.startsWith("inside::")) {
      const targetFolderId = overRaw.slice("inside::".length);
      const moved = moveSidebarItem(draggedId, targetFolderId, null);
      if (moved) {
        setExpandedIds((prev) => ({ ...prev, [targetFolderId]: true }));
      }
      return;
    }

    if (overRaw.startsWith("before::")) {
      const siblingId = overRaw.slice("before::".length);
      const sibling = activeNonTrashPages.find((p) => p.id === siblingId);
      if (!sibling || sibling.id === draggedId) return;
      moveSidebarItem(draggedId, sibling.parentPageId, sibling.id);
      return;
    }

    if (overRaw.startsWith("after::")) {
      const siblingId = overRaw.slice("after::".length);
      const sibling = activeNonTrashPages.find((p) => p.id === siblingId);
      const dragged = activeNonTrashPages.find((p) => p.id === draggedId);
      if (!sibling || !dragged || sibling.id === draggedId) return;
      const draggedIsFolder = dragged.kind === "FOLDER";
      const sameGroupSiblings = activeNonTrashPages
        .filter(
          (p) =>
            !p.parentDatabaseId &&
            !p.isTemplate &&
            p.parentPageId === sibling.parentPageId &&
            p.id !== draggedId &&
            (p.kind === "FOLDER") === draggedIsFolder
        )
        .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
      const siblingIsFolder = sibling.kind === "FOLDER";
      if (siblingIsFolder !== draggedIsFolder) {
        // Cruzando a fronteira pasta ↔ nota: nota após pasta vai para o topo das notas; pasta após nota vai para o fim das pastas.
        const targetBeforeId = !draggedIsFolder
          ? sameGroupSiblings[0]?.id ?? null
          : null;
        moveSidebarItem(draggedId, sibling.parentPageId, targetBeforeId);
        return;
      }
      const idx = sameGroupSiblings.findIndex((s) => s.id === sibling.id);
      const nextSiblingId =
        idx >= 0 && idx < sameGroupSiblings.length - 1
          ? sameGroupSiblings[idx + 1].id
          : null;
      moveSidebarItem(draggedId, sibling.parentPageId, nextSiblingId);
    }
  };

  const renderTreeItem = (item: SamPage, depth = 0): React.ReactNode => {
    const children = getChildren(item.id);
    const isFolder = item.kind === "FOLDER";
    const isCanvas = item.kind === "CANVAS";
    const isGlossary = item.kind === "GLOSSARY";
    const isCollection = isCollectionPage(item);
    const isExpanded = Boolean(expandedIds[item.id]);
    const isActive = !isFolder && activePageId === item.id;
    const invalidDrop = isFolder && isInvalidFolderTarget(item);

    return (
      <DraggableExplorerNode
        key={item.id}
        item={item}
        depth={depth}
        hasChildren={children.length > 0}
        isFolder={isFolder}
        isCanvas={isCanvas}
        isGlossary={isGlossary}
        isCollection={isCollection}
        isExpanded={isExpanded}
        isActive={isActive}
        isEditing={editingItemId === item.id}
        isDraggingAny={Boolean(activeDragId)}
        invalidFolderDrop={invalidDrop}
        onToggleExpand={() => toggleExpand(item.id)}
        onAutoExpandFolder={() =>
          setExpandedIds((prev) => ({ ...prev, [item.id]: true }))
        }
        onStartRename={() => setEditingItemId(item.id)}
        onCommitRename={(nextTitle) => {
          const trimmed = nextTitle.trim();
          if (trimmed && trimmed !== item.title) {
            updatePage(item.id, { title: trimmed });
          }
          setEditingItemId(null);
        }}
        onCancelRename={() => setEditingItemId(null)}
        onOpenNote={(inNewTab) => {
          openPageInTab(item.id, { inNewTab });
          if (typeof window !== "undefined" && window.innerWidth < 768) {
            setSidebarOpen(false);
          }
        }}
        onCreateSubfolder={() => {
          setExpandedIds((prev) => ({ ...prev, [item.id]: true }));
          const created = createFolder("Nova Subpasta", item.id);
          setEditingItemId(created.id);
        }}
        onCreateChildNote={() => {
          setExpandedIds((prev) => ({ ...prev, [item.id]: true }));
          createPage({ parentPageId: item.id, navigate: true });
        }}
        onToggleFavorite={() =>
          updatePage(item.id, { isFavorite: !item.isFavorite })
        }
        onDuplicate={() => duplicatePage(item.id)}
        onMoveToTrash={() => movePageToTrash(item.id)}
      >
        {isExpanded && children.length > 0 && (
          <div className="border-l border-sam-border/50 ml-3.5">
            {children.map((child) => renderTreeItem(child, depth + 1))}
          </div>
        )}
      </DraggableExplorerNode>
    );
  };

  return (
    <>
      {/* Fundo escuro no celular para fechar a gaveta ao tocar fora */}
      <div
        onClick={() => setSidebarOpen(false)}
        className="md:hidden fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px]"
      />
      <aside
        className={cn(
          "fixed inset-y-0 z-50 w-[84vw] max-w-[300px] shadow-2xl md:static md:z-auto md:w-[var(--sam-sidebar-w,244px)] md:max-w-none md:shadow-none shrink-0 h-dvh md:h-full bg-sam-surface flex flex-col overflow-hidden",
          sidebarSide === "right"
            ? "right-0 border-l border-sam-border"
            : "left-0 border-r border-sam-border"
        )}
      >
        {/* Topo Minimalista do Explorador */}
        <div className="h-11 md:h-10 px-2.5 border-b border-sam-border flex items-center justify-between">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setExplorerTab("FILES")}
            title="Pastas e Notas (.md)"
            className={cn(
              "p-1.5 rounded-sam-sm transition-colors",
              explorerTab === "FILES"
                ? "bg-sam-elevated text-sam-ink-primary shadow-2xs"
                : "text-sam-ink-muted hover:text-sam-ink-primary"
            )}
          >
            <Folder className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setExplorerTab("FAVORITES")}
            title="Notas Favoritas"
            className={cn(
              "p-1.5 rounded-sam-sm transition-colors",
              explorerTab === "FAVORITES"
                ? "bg-sam-elevated text-sam-accent shadow-2xs"
                : "text-sam-ink-muted hover:text-sam-ink-primary"
            )}
          >
            <Star className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setExplorerTab("TAGS")}
            title="Navegar por #Tags"
            className={cn(
              "p-1.5 rounded-sam-sm transition-colors",
              explorerTab === "TAGS"
                ? "bg-sam-elevated text-sam-accent shadow-2xs"
                : "text-sam-ink-muted hover:text-sam-ink-primary"
            )}
          >
            <Hash className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-0.5">
          {canUndo && (
            <button
              type="button"
              onClick={() => undo()}
              className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-accent transition-colors"
              title="Desfazer última alteração (Ctrl+Z)"
              aria-label="Desfazer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              createPage({ navigate: true });
              if (typeof window !== "undefined" && window.innerWidth < 768) {
                setSidebarOpen(false);
              }
            }}
            className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
            title="Nova Nota (.md)"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setExplorerTab("FILES");
              const created = createFolder("Nova Pasta", null);
              setEditingItemId(created.id);
            }}
            className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
            title="Nova Pasta"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              createCanvasPage("Novo Quadro", null);
              if (typeof window !== "undefined" && window.innerWidth < 768) {
                setSidebarOpen(false);
              }
            }}
            className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ai"
            title="Novo Quadro Branco (.canvas)"
          >
            <Palette className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              createGlossaryPage("Novo Glossário", null);
              if (typeof window !== "undefined" && window.innerWidth < 768) {
                setSidebarOpen(false);
              }
            }}
            className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-violet-500"
            title="Novo Glossário (palavras e significados)"
          >
            <BookA className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              createDatabase({
                displayMode: "FULL_PAGE",
                name: "Nova Coleção",
              });
              if (typeof window !== "undefined" && window.innerWidth < 768) {
                setSidebarOpen(false);
              }
            }}
            className="p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-accent"
            title="Nova Coleção (Tabela / Kanban / Gráficos)"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="md:hidden p-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
            title="Fechar menu"
            aria-label="Fechar menu lateral"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Atalhos Rápidos de Produtividade (PC & Mobile): Início, Hoje, Tarefas e Modelos */}
      <div className="px-2 py-1.5 border-b border-sam-border/70 grid grid-cols-2 gap-1 text-[11px]">
        <button
          type="button"
          onClick={() => {
            openHomeInTab(false);
            if (typeof window !== "undefined" && window.innerWidth < 768) {
              setSidebarOpen(false);
            }
          }}
          className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-sam-sm bg-sam-canvas/70 hover:bg-sam-subtle border border-sam-border/70 text-sam-ink-secondary hover:text-sam-ink-primary font-medium transition-colors"
          title="Painel Inicial (Início)"
        >
          <Home className="w-3.5 h-3.5 text-sam-accent shrink-0" />
          <span className="truncate">Início</span>
        </button>

        <button
          type="button"
          onClick={() => {
            openTodayDailyNote();
            if (typeof window !== "undefined" && window.innerWidth < 768) {
              setSidebarOpen(false);
            }
          }}
          className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-sam-sm bg-sam-canvas/70 hover:bg-sam-subtle border border-sam-border/70 text-sam-ink-secondary hover:text-sam-ink-primary font-medium transition-colors"
          title="Abrir ou criar a Nota de Hoje"
        >
          <CalendarDays className="w-3.5 h-3.5 text-sam-accent shrink-0" />
          <span className="truncate">Hoje</span>
        </button>

        <button
          type="button"
          onClick={() => {
            openTasksInboxInTab(false);
            if (typeof window !== "undefined" && window.innerWidth < 768) {
              setSidebarOpen(false);
            }
          }}
          className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-sam-sm bg-sam-canvas/70 hover:bg-sam-subtle border border-sam-border/70 text-sam-ink-secondary hover:text-sam-ink-primary font-medium transition-colors"
          title="Central de Tarefas e Lembretes"
        >
          <CheckSquare className="w-3.5 h-3.5 text-sam-accent shrink-0" />
          <span className="truncate">Tarefas</span>
          {pendingTodosCount > 0 && (
            <span className="px-1 rounded-full bg-sam-accent text-sam-accent-fg text-[9px] font-semibold leading-tight">
              {pendingTodosCount > 99 ? "99+" : pendingTodosCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setTemplatesModalOpen(true);
            if (typeof window !== "undefined" && window.innerWidth < 768) {
              setSidebarOpen(false);
            }
          }}
          className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-sam-sm bg-sam-canvas/70 hover:bg-sam-subtle border border-sam-border/70 text-sam-ink-secondary hover:text-sam-ink-primary font-medium transition-colors"
          title="Galeria de Modelos Prontos"
        >
          <LayoutTemplate className="w-3.5 h-3.5 text-sam-accent shrink-0" />
          <span className="truncate">Modelos</span>
        </button>
      </div>

      {/* Lista Principal com Drag & Drop de Notas e Pastas */}
      <DndContext
        sensors={sensors}
        collisionDetection={sidebarCollisionDetection}
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveDragId(null)}
      >
        <div className="flex-1 overflow-y-auto overscroll-contain px-1.5 py-2 space-y-2 flex flex-col">
          {activeTagFilter && (
            <div className="mx-1 p-2 rounded-sam-md bg-sam-accent-soft/60 border border-sam-accent/30 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-sam-accent">
                <span>#{activeTagFilter}</span>
                <button
                  type="button"
                  onClick={() => setActiveTagFilter(null)}
                  className="p-0.5 hover:bg-sam-accent/20 rounded"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              {filteredByTagPages.map((fp) => (
                <button
                  key={fp.id}
                  type="button"
                  onClick={() => {
                    openPageInTab(fp.id);
                    if (typeof window !== "undefined" && window.innerWidth < 768) {
                      setSidebarOpen(false);
                    }
                  }}
                  className="w-full text-left px-1.5 py-1 rounded text-xs hover:bg-sam-elevated text-sam-ink-primary truncate block"
                >
                  {fp.title}
                </button>
              ))}
            </div>
          )}

          {explorerTab === "FILES" && (
            <>
              <div className="space-y-0.5">
                {rootItems.map((item) => renderTreeItem(item, 0))}
              </div>

              {/* Zona de Soltura para mover notas ou subpastas de volta para a Raiz do Cofre */}
              <RootVaultDropZone
                visible={Boolean(activeDragId)}
                needsUnnest={Boolean(draggedItem?.parentPageId)}
              />
            </>
          )}

          {explorerTab === "FAVORITES" && (
            <div className="space-y-0.5 px-1">
              {favoritePages.length === 0 ? (
                <p className="text-xs text-sam-ink-muted py-6 text-center">
                  Passe o mouse sobre qualquer nota e clique na estrela para
                  favoritá-la.
                </p>
              ) : (
                favoritePages.map((fp) => (
                  <button
                    key={fp.id}
                    type="button"
                    onClick={() => {
                      openPageInTab(fp.id);
                      if (typeof window !== "undefined" && window.innerWidth < 768) {
                        setSidebarOpen(false);
                      }
                    }}
                    className={cn(
                      "w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-sam-sm text-xs transition-colors",
                      activePageId === fp.id
                        ? "bg-sam-accent-soft text-sam-accent font-medium"
                        : "hover:bg-sam-subtle text-sam-ink-primary"
                    )}
                  >
                    <Star className="w-3.5 h-3.5 fill-sam-accent text-sam-accent shrink-0" />
                    <span className="truncate">{fp.title || "Sem título"}</span>
                  </button>
                ))
              )}
            </div>
          )}

          {explorerTab === "TAGS" && (
            <div className="px-2 py-1 space-y-1">
              {allTags.length === 0 ? (
                <p className="text-xs text-sam-ink-muted py-6 text-center">
                  Escreva <code>#tag</code> em qualquer nota para organizar por
                  assunto.
                </p>
              ) : (
                allTags.map(([tag, count]) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setActiveTagFilter(activeTagFilter === tag ? null : tag);
                      setExplorerTab("FILES");
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-sam-sm hover:bg-sam-subtle text-xs text-sam-ink-secondary"
                  >
                    <span className="flex items-center gap-1.5 text-sam-ink-primary">
                      <Hash className="w-3.5 h-3.5 text-sam-accent" />
                      {tag}
                    </span>
                    <span className="text-[10px] px-1.5 rounded-full bg-sam-elevated border border-sam-border">
                      {count}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Crachá Flutuante Suave durante o Arraste */}
        <DragOverlay dropAnimation={null}>
          {draggedItem ? (
            <div className="px-2.5 py-1.5 rounded-sam-md bg-sam-elevated border border-sam-accent shadow-sam-float flex items-center gap-2 text-xs font-medium text-sam-ink-primary max-w-[210px] pointer-events-none">
              {draggedItem.kind === "FOLDER" ? (
                <Folder className="w-3.5 h-3.5 text-sam-ink-secondary shrink-0" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-sam-accent shrink-0" />
              )}
              <span className="truncate">{draggedItem.title}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {/* Rodapé Minimalista: Aviso Convidado + Lixeira + Nome do Cofre */}
      <div className="border-t border-sam-border p-1.5 space-y-1.5 bg-sam-surface">
        <SamGuestSidebarBanner />
        {trashedPages.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => toggleExpand("sec_trash")}
              className="w-full flex items-center justify-between px-2 py-1 rounded text-[11px] text-sam-ink-muted hover:bg-sam-subtle"
            >
              <span className="flex items-center gap-1.5">
                <Trash2 className="w-3 h-3" />
                Lixeira ({trashedPages.length})
              </span>
              {expandedIds.sec_trash ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
            </button>

            {expandedIds.sec_trash && (
              <div className="mt-1 p-1.5 rounded bg-sam-canvas border border-sam-border space-y-1 max-h-36 overflow-y-auto">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await samConfirm({
                        title: "Esvaziar Lixeira?",
                        message:
                          trashedPages.length === 1
                            ? "O item na Lixeira será apagado permanentemente."
                            : `Todos os ${trashedPages.length} itens na Lixeira serão apagados permanentemente.`,
                        confirmLabel: "Esvaziar",
                        danger: true,
                      });
                      if (ok) emptyTrash();
                    }}
                    className="text-[10px] text-sam-danger hover:underline"
                  >
                    Esvaziar
                  </button>
                </div>
                {trashedPages.map((tp) => (
                  <div
                    key={tp.id}
                    className="flex items-center justify-between gap-1 px-1.5 py-1 rounded bg-sam-surface text-[11px]"
                  >
                    <span className="truncate text-sam-ink-secondary">
                      {tp.title}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => restorePageFromTrash(tp.id)}
                        className="text-sam-success"
                        title="Restaurar"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await samConfirm({
                            title: `Apagar "${tp.title || "Sem título"}"?`,
                            message: "Esta ação é definitiva e não pode ser desfeita.",
                            confirmLabel: "Apagar",
                            danger: true,
                          });
                          if (ok) permanentlyDeletePage(tp.id);
                        }}
                        className="text-sam-danger"
                        title="Excluir"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setVaultSwitcherOpen(true)}
          className="w-full px-2 py-1.5 rounded-sam-sm hover:bg-sam-subtle flex items-center justify-between text-xs transition-colors"
          title="Trocar cofre ou abrir pasta .md do computador"
        >
          <span className="flex items-center gap-1.5 truncate font-medium text-sam-ink-primary">
            <SamVaultIcon icon={currentVault?.icon} className="w-3.5 h-3.5 text-sam-ink-muted" />
            <span className="truncate">{currentVault?.name}</span>
          </span>
          <span className="text-[10px] text-sam-ink-muted shrink-0">
            {savingState === "saving" ? "salvando..." : ".md"}
          </span>
        </button>
      </div>
    </aside>
    </>
  );
}

// ============================================================================
// NÓ ARRASTÁVEL & RECEPTOR DE PASTA NA ÁRVORE LATERAL
// ============================================================================
function DraggableExplorerNode({
  item,
  depth,
  hasChildren,
  isFolder,
  isCanvas,
  isGlossary,
  isCollection,
  isExpanded,
  isActive,
  isEditing,
  isDraggingAny,
  invalidFolderDrop,
  onToggleExpand,
  onAutoExpandFolder,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onOpenNote,
  onCreateSubfolder,
  onCreateChildNote,
  onToggleFavorite,
  onDuplicate,
  onMoveToTrash,
  children,
}: {
  item: SamPage;
  depth: number;
  hasChildren: boolean;
  isFolder: boolean;
  isCanvas: boolean;
  isGlossary: boolean;
  isCollection: boolean;
  isExpanded: boolean;
  isActive: boolean;
  isEditing: boolean;
  isDraggingAny: boolean;
  invalidFolderDrop: boolean;
  onToggleExpand: () => void;
  onAutoExpandFolder: () => void;
  onStartRename: () => void;
  onCommitRename: (nextTitle: string) => void;
  onCancelRename: () => void;
  onOpenNote: (inNewTab: boolean) => void;
  onCreateSubfolder: () => void;
  onCreateChildNote: () => void;
  onToggleFavorite: () => void;
  onDuplicate: () => void;
  onMoveToTrash: () => void;
  children?: React.ReactNode;
}) {
  const [draftTitle, setDraftTitle] = useState(item.title);

  useEffect(() => {
    if (isEditing) setDraftTitle(item.title);
  }, [isEditing, item.title]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileMenuUpward, setMobileMenuUpward] = useState(false);

  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: item.id,
    disabled: isEditing,
  });

  // Metade superior / inferior da linha para reordenar facilmente acima ou abaixo de outra nota
  const beforeDrop = useDroppable({
    id: `before::${item.id}`,
    disabled: isDragging,
  });

  const afterDrop = useDroppable({
    id: `after::${item.id}`,
    disabled: isDragging,
  });

  // Corpo inteiro da Pasta aceita soltar Notas ou outras Pastas dentro dela!
  const insideFolderDrop = useDroppable({
    id: `inside::${item.id}`,
    disabled: !isFolder || invalidFolderDrop || isDragging,
  });

  // Auto-expande pasta fechada ao segurar um item arrastado sobre ela por 500ms
  useEffect(() => {
    if (isFolder && !isExpanded && insideFolderDrop.isOver && !invalidFolderDrop) {
      const timer = setTimeout(() => {
        onAutoExpandFolder();
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [
    insideFolderDrop.isOver,
    invalidFolderDrop,
    isExpanded,
    isFolder,
    onAutoExpandFolder,
  ]);

  const setCombinedRowRef = (el: HTMLDivElement | null) => {
    setDragRef(el);
    if (isFolder) {
      insideFolderDrop.setNodeRef(el);
    }
  };

  const isHighlightedFolderDrop =
    isFolder &&
    insideFolderDrop.isOver &&
    !beforeDrop.isOver &&
    !afterDrop.isOver &&
    !invalidFolderDrop &&
    !isDragging;

  return (
    <div className={cn("relative select-none", isDragging && "opacity-35")}>
      <div
        ref={setCombinedRowRef}
        onMouseDown={
          isEditing
            ? undefined
            : (listeners?.onMouseDown as
                | React.MouseEventHandler<HTMLDivElement>
                | undefined)
        }
        style={{ paddingLeft: `${8 + depth * 13}px` }}
        onClick={(e) => {
          if (isEditing) return;
          if (isFolder) {
            onToggleExpand();
          } else {
            onOpenNote(e.ctrlKey || e.metaKey);
          }
        }}
        onDoubleClick={(e) => {
          if (isFolder && !isEditing) {
            e.stopPropagation();
            onStartRename();
          }
        }}
        className={cn(
          "relative group flex items-center gap-1.5 pr-1.5 py-2 md:py-1 rounded-sam-sm text-[13px] md:text-[12.5px] transition-all md:cursor-grab md:active:cursor-grabbing",
          isHighlightedFolderDrop
            ? "bg-amber-500/20 text-sam-ink-primary ring-1 ring-amber-500 font-medium"
            : isActive
              ? "bg-sam-accent-soft text-sam-accent font-medium"
              : "text-sam-ink-secondary hover:bg-sam-subtle/80 hover:text-sam-ink-primary",
          isDraggingAny && invalidFolderDrop && "opacity-40 cursor-not-allowed"
        )}
      >
        {/* Alvos sempre montados para o @dnd-kit medir imediatamente; só capturam toque/mouse durante o arraste */}
        <div
          ref={beforeDrop.setNodeRef}
          className={cn(
            "absolute inset-x-0 top-0 z-20",
            isFolder ? "h-1/4 min-h-[7px]" : "h-1/2",
            isDraggingAny && !isDragging ? "pointer-events-auto" : "pointer-events-none"
          )}
        />
        <div
          ref={afterDrop.setNodeRef}
          className={cn(
            "absolute inset-x-0 bottom-0 z-20",
            isFolder ? "h-1/5 min-h-[6px]" : "h-1/2",
            isDraggingAny && !isDragging ? "pointer-events-auto" : "pointer-events-none"
          )}
        />
        {isDraggingAny && !isDragging && beforeDrop.isOver && (
          <div
            style={{ left: `${8 + depth * 13}px` }}
            className="pointer-events-none absolute right-1 top-0 h-0.5 rounded-full bg-sam-accent z-30"
          />
        )}
        {isDraggingAny && !isDragging && afterDrop.isOver && !beforeDrop.isOver && (
          <div
            style={{ left: `${8 + depth * 13}px` }}
            className="pointer-events-none absolute right-1 bottom-0 h-0.5 rounded-full bg-sam-accent z-30"
          />
        )}
        <span
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            if (isFolder || hasChildren) {
              e.stopPropagation();
              onToggleExpand();
            }
          }}
          className="w-3.5 h-3.5 flex items-center justify-center text-sam-ink-muted shrink-0"
        >
          {isFolder || hasChildren ? (
            isExpanded ? (
              <ChevronDown className="w-3 h-3" />
            ) : (
              <ChevronRight className="w-3 h-3" />
            )
          ) : null}
        </span>

        <span className="shrink-0 flex items-center">
          {isFolder ? (
            isExpanded || isHighlightedFolderDrop ? (
              <FolderOpen className="w-3.5 h-3.5 text-sam-ink-secondary" />
            ) : (
              <Folder className="w-3.5 h-3.5 text-sam-ink-muted" />
            )
          ) : isCanvas ? (
            <Palette
              className={cn(
                "w-3.5 h-3.5",
                isActive ? "text-sam-accent" : "text-sam-ink-muted"
              )}
            />
          ) : isGlossary ? (
            <BookA
              className={cn(
                "w-3.5 h-3.5",
                isActive ? "text-violet-500" : "text-violet-500/80"
              )}
            />
          ) : isCollection ? (
            <LayoutGrid
              className={cn(
                "w-3.5 h-3.5",
                isActive ? "text-sam-accent" : "text-sam-ink-muted"
              )}
            />
          ) : (
            <FileText
              className={cn(
                "w-3.5 h-3.5",
                isActive ? "text-sam-accent" : "text-sam-ink-muted"
              )}
            />
          )}
        </span>

        {isEditing ? (
          <form
            className="flex-1 min-w-0 flex items-center gap-1"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              onCommitRename(draftTitle);
            }}
          >
            <input
              type="text"
              autoFocus
              value={draftTitle}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={() => onCommitRename(draftTitle)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  onCancelRename();
                }
              }}
              placeholder={isFolder ? "Nome da pasta..." : "Nome da nota..."}
              className="w-full min-w-0 bg-sam-elevated border border-sam-accent rounded px-1.5 py-0.5 text-[12px] text-sam-ink-primary focus:outline-none"
            />
            <button
              type="submit"
              onMouseDown={(e) => e.preventDefault()}
              className="p-0.5 rounded bg-sam-accent text-sam-accent-fg shrink-0"
              title="Salvar nome"
            >
              <Check className="w-3 h-3" />
            </button>
          </form>
        ) : (
          <span
            className={cn(
              "truncate flex-1",
              isFolder && "font-medium text-sam-ink-primary"
            )}
            title={isFolder ? `${item.title} (duplo clique para renomear)` : item.title}
          >
            {item.title || "Sem título"}
          </span>
        )}

        {isHighlightedFolderDrop && (
          <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500 text-white font-semibold shrink-0">
            Soltar aqui
          </span>
        )}

        {isCanvas && !isHighlightedFolderDrop && !isEditing && (
          <span className="text-[9px] px-1 rounded bg-sam-ai-soft text-sam-ai font-medium shrink-0">
            canvas
          </span>
        )}

        {isGlossary && !isHighlightedFolderDrop && !isEditing && (
          <span className="text-[9px] px-1 rounded bg-violet-500/12 text-violet-600 dark:text-violet-300 font-medium shrink-0">
            glossário
          </span>
        )}

        {/* Alça de arraste dedicada no celular (mantida montada durante o drag para não cortar touchmove/touchend no Android/iOS!) + Menu ⋯ */}
        {!isEditing && (
          <div
            className="relative md:hidden flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              {...attributes}
              onTouchStart={
                listeners?.onTouchStart as
                  | React.TouchEventHandler<HTMLButtonElement>
                  | undefined
              }
              style={{ WebkitTouchCallout: "none" }}
              className={cn(
                "p-1.5 rounded text-sam-ink-muted/85 active:text-sam-accent active:bg-sam-subtle touch-none select-none cursor-grab active:cursor-grabbing",
                isDraggingAny && !isDragging && "opacity-0 pointer-events-none"
              )}
              aria-label="Segure e arraste para reordenar"
              title="Arrastar para reordenar ou mover"
            >
              <GripVertical className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                if (!mobileMenuOpen) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setMobileMenuUpward(rect.bottom > window.innerHeight - 260);
                }
                setMobileMenuOpen((v) => !v);
              }}
              className={cn(
                "p-1 rounded hover:bg-sam-border/70 text-sam-ink-muted hover:text-sam-ink-primary",
                isDraggingAny && "invisible pointer-events-none"
              )}
              aria-label="Ações do item"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {mobileMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setMobileMenuOpen(false)}
                />
                <div
                  className={cn(
                    "absolute right-0 z-50 w-44 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float p-1 space-y-0.5 text-xs",
                    mobileMenuUpward ? "bottom-8" : "top-7"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onStartRename();
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-primary"
                  >
                    <Pencil className="w-3.5 h-3.5 text-sam-ink-muted" />
                    Renomear
                  </button>
                  {isFolder && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onCreateSubfolder();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-primary"
                    >
                      <FolderPlus className="w-3.5 h-3.5 text-sam-ink-muted" />
                      Nova subpasta
                    </button>
                  )}
                  {!isCollection && !isCanvas && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onCreateChildNote();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-primary"
                    >
                      <Plus className="w-3.5 h-3.5 text-sam-ink-muted" />
                      {isFolder ? "Nova nota aqui" : "Nova subnota"}
                    </button>
                  )}
                  {!isFolder && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onToggleFavorite();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-primary"
                    >
                      <Star
                        className={cn(
                          "w-3.5 h-3.5",
                          item.isFavorite
                            ? "fill-amber-400 text-amber-400"
                            : "text-sam-ink-muted"
                        )}
                      />
                      {item.isFavorite ? "Desfavoritar" : "Favoritar"}
                    </button>
                  )}
                  {!isFolder && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onDuplicate();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-primary"
                    >
                      <Copy className="w-3.5 h-3.5 text-sam-ink-muted" />
                      Duplicar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onMoveToTrash();
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-danger"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Mover para Lixeira
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Botões rápidos no desktop (hover) */}
        {!isDraggingAny && !isEditing && (
          <div
            className="hidden md:group-hover:flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={onStartRename}
              className="p-0.5 rounded hover:bg-sam-border/70 text-sam-ink-muted hover:text-sam-accent"
              title={isFolder ? "Renomear pasta" : "Renomear"}
            >
              <Pencil className="w-3 h-3" />
            </button>

            {isFolder && (
              <button
                type="button"
                onClick={onCreateSubfolder}
                className="p-0.5 rounded hover:bg-sam-border/70 text-sam-ink-muted"
                title="Criar subpasta"
              >
                <FolderPlus className="w-3 h-3" />
              </button>
            )}

            {!isCollection && !isCanvas && (
              <button
                type="button"
                onClick={onCreateChildNote}
                className="p-0.5 rounded hover:bg-sam-border/70 text-sam-ink-muted hover:text-sam-accent"
                title={isFolder ? "Nova nota nesta pasta" : "Nova subnota"}
              >
                <Plus className="w-3 h-3" />
              </button>
            )}

            {!isFolder && (
              <button
                type="button"
                onClick={onToggleFavorite}
                className="p-0.5 rounded hover:bg-sam-border/70 text-sam-ink-muted"
                title="Favoritar"
              >
                <Star
                  className={cn(
                    "w-3 h-3",
                    item.isFavorite && "fill-amber-400 text-amber-400"
                  )}
                />
              </button>
            )}

            {!isFolder && (
              <button
                type="button"
                onClick={onDuplicate}
                className="p-0.5 rounded hover:bg-sam-border/70 text-sam-ink-muted"
                title="Duplicar"
              >
                <Copy className="w-3 h-3" />
              </button>
            )}

            <button
              type="button"
              onClick={onMoveToTrash}
              className="p-0.5 rounded hover:bg-sam-border/70 text-sam-ink-muted hover:text-sam-danger"
              title="Mover para a Lixeira"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {children}
    </div>
  );
}

// ============================================================================
// ZONA DE SOLTURA NA RAIZ DO COFRE (TIRAR ITEM DE DENTRO DE UMA PASTA)
// ============================================================================
function RootVaultDropZone({
  visible,
  needsUnnest,
}: {
  visible: boolean;
  needsUnnest: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: "root::vault",
    disabled: !visible,
  });

  if (!visible) {
    return <div className="flex-1" />;
  }

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "mt-2 flex-1 min-h-[54px] mx-1 rounded-sam-md border border-dashed flex items-center justify-center gap-1.5 px-2 py-3 text-[11px] transition-colors",
        isOver
          ? "border-sam-accent bg-sam-accent-soft/60 text-sam-accent font-medium"
          : needsUnnest
            ? "border-sam-borderStrong text-sam-ink-muted bg-sam-canvas/40"
            : "border-transparent text-transparent"
      )}
    >
      {(needsUnnest || isOver) && (
        <>
          <CornerLeftUp className="w-3.5 h-3.5 shrink-0" />
          <span>Soltar aqui para mover para a raiz (fora das pastas)</span>
        </>
      )}
    </div>
  );
}
