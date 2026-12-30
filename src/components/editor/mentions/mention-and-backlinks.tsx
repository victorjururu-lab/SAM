"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bell,
  Calendar,
  FilePlus2,
  Link2,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import {
  computeBacklinksForPage,
  computeUnlinkedMentionsForPage,
} from "@/lib/import-export/converters";
import { buildWikiHyperlinkHtml } from "@/lib/utils/wiki-links";
import { SamPageIcon } from "@/components/brand/sam-item-icon";
import { cn, escapeHtml } from "@/lib/utils/cn";

interface MentionMenuProps {
  mode: "AT_MENTION" | "WIKI_LINK";
  query: string;
  currentPageId: string;
  currentBlockId: string;
  onInsertHtml: (htmlChip: string) => void;
  onClose: () => void;
}

export function MentionAndWikiPopup({
  mode,
  query,
  currentPageId,
  currentBlockId,
  onInsertHtml,
  onClose,
}: MentionMenuProps) {
  const { pages, users, createPage, addReminder } = useWorkspaceStore();
  const [activeIndex, setActiveIndex] = useState(0);
  const q = query.toLowerCase().trim();

  // Busca tanto pelo Título da nota quanto pelos seus Apelidos (Aliases)
  const matchingPages = useMemo(
    () =>
      pages
        .filter((p) => {
          if (p.isInTrash || p.kind === "FOLDER" || p.id === currentPageId)
            return false;
          if (!q) return true;
          if (p.title.toLowerCase().includes(q)) return true;
          return (p.aliases ?? []).some((al) => al.toLowerCase().includes(q));
        })
        .slice(0, 7),
    [currentPageId, pages, q]
  );

  const matchingUsers = useMemo(
    () =>
      mode === "AT_MENTION"
        ? users.filter((u) => !q || u.name.toLowerCase().includes(q))
        : [],
    [mode, q, users]
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [q]);

  const selectPageItem = (p: (typeof matchingPages)[number]) => {
    const matchedAlias = q
      ? (p.aliases ?? []).find((al) => al.toLowerCase().includes(q))
      : undefined;
    const displayLabel = matchedAlias ? matchedAlias : p.title;

    onInsertHtml(
      buildWikiHyperlinkHtml({
        pageId: p.id,
        targetTitle: p.title,
        displayText: displayLabel,
        icon: null,
      })
    );
  };

  const createAndLinkNewNote = () => {
    const created = createPage({
      title: query.trim(),
      parentPageId: null,
      navigate: false,
    });
    onInsertHtml(
      buildWikiHyperlinkHtml({
        pageId: created.id,
        targetTitle: created.title,
        displayText: created.title,
        icon: null,
      })
    );
  };

  // Suporte completo a teclado (↑ / ↓ / Enter / Esc) para inserir o hyperlink!
  useEffect(() => {
    const canCreateNew = query.trim().length > 0;
    const totalOptions = matchingPages.length + (canCreateNew ? 1 : 0);

    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown" && totalOptions > 0) {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % totalOptions);
      } else if (e.key === "ArrowUp" && totalOptions > 0) {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + totalOptions) % totalOptions);
      } else if (e.key === "Enter" && totalOptions > 0) {
        e.preventDefault();
        e.stopPropagation();
        if (activeIndex < matchingPages.length) {
          selectPageItem(matchingPages[activeIndex]);
        } else if (canCreateNew) {
          createAndLinkNewNote();
        }
      }
    };

    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, matchingPages, query]);

  const toLocalIsoDate = (date: Date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  };
  const nowDate = new Date();
  const todayISO = toLocalIsoDate(nowDate);
  const tomorrowDate = new Date(nowDate);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowISO = toLocalIsoDate(tomorrowDate);

  return (
    <div className="mt-1 w-80 max-w-full sm:max-w-[calc(100vw-2rem)] rounded-sam-lg bg-sam-elevated border border-sam-border shadow-sam-float p-1.5 z-50 animate-sam-spring-in text-xs">
      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted flex items-center justify-between">
        <span>
          {mode === "WIKI_LINK"
            ? "Criar Hyperlink para Nota [[...]]"
            : "Mencionar Nota, Pessoa ou Data"}
        </span>
        <span>↑↓ Enter</span>
      </div>

      {mode === "AT_MENTION" && (
        <div className="mb-1 border-b border-sam-border pb-1">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              addReminder({
                pageId: currentPageId,
                blockId: currentBlockId,
                remindAt: `${todayISO}T09:00:00`,
                label: `Lembrete (${todayISO})`,
              });
              onInsertHtml(
                `<span class="sam-mention-date inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sam-accent-soft text-sam-accent font-medium text-[0.9em]" contenteditable="false">Hoje (${todayISO})</span>`
              );
            }}
            className="w-full text-left px-2 py-1.5 rounded-sam-sm hover:bg-sam-subtle flex items-center justify-between text-sam-ink-secondary"
          >
            <span className="flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-sam-accent" />
              Hoje ({todayISO})
            </span>
            <Bell className="w-3 h-3 text-sam-ink-muted" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              addReminder({
                pageId: currentPageId,
                blockId: currentBlockId,
                remindAt: `${tomorrowISO}T09:00:00`,
                label: `Lembrete (${tomorrowISO})`,
              });
              onInsertHtml(
                `<span class="sam-mention-date inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sam-accent-soft text-sam-accent font-medium text-[0.9em]" contenteditable="false">Amanhã (${tomorrowISO})</span>`
              );
            }}
            className="w-full text-left px-2 py-1.5 rounded-sam-sm hover:bg-sam-subtle flex items-center justify-between text-sam-ink-secondary"
          >
            <span className="flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-sam-accent" />
              Amanhã + Lembrete
            </span>
            <Bell className="w-3 h-3 text-sam-ink-muted" />
          </button>
        </div>
      )}

      {matchingUsers.length > 0 && (
        <div className="mb-1 border-b border-sam-border pb-1">
          {matchingUsers.map((u) => (
            <button
              key={u.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onInsertHtml(
                  `<span class="sam-mention-user inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sam-accent-soft text-sam-accent font-medium text-[0.9em]" data-mention-user="${escapeHtml(u.id)}" contenteditable="false">@${escapeHtml(u.name)}</span>`
                );
              }}
              className="w-full text-left px-2 py-1.5 rounded-sam-sm hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-secondary"
            >
              <User className="w-3.5 h-3.5 text-sam-accent" />
              <span>{u.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className="space-y-0.5">
        {matchingPages.map((p, idx) => (
          <button
            key={p.id}
            type="button"
            onMouseEnter={() => setActiveIndex(idx)}
            onMouseDown={(e) => {
              e.preventDefault();
              selectPageItem(p);
            }}
            className={cn(
              "w-full text-left px-2 py-1.5 rounded-sam-sm flex flex-col gap-0.5 transition-colors",
              activeIndex === idx
                ? "bg-sam-accent-soft text-sam-accent"
                : "hover:bg-sam-subtle text-sam-ink-primary"
            )}
          >
            <div className="flex items-center gap-2 truncate">
              <SamPageIcon
                kind={p.kind}
                iconValue={p.iconValue}
                className="w-3.5 h-3.5 shrink-0 text-sam-ink-muted"
              />
              <span className="truncate font-medium underline decoration-sam-accent/40 underline-offset-2">
                {p.title}
              </span>
            </div>
            {p.aliases && p.aliases.length > 0 && (
              <div className="pl-6 text-[10px] text-sam-ink-muted truncate">
                Apelidos: {p.aliases.join(", ")}
              </div>
            )}
          </button>
        ))}

        {query.trim().length > 0 && (
          <button
            type="button"
            onMouseEnter={() => setActiveIndex(matchingPages.length)}
            onMouseDown={(e) => {
              e.preventDefault();
              createAndLinkNewNote();
            }}
            className={cn(
              "w-full text-left px-2 py-1.5 rounded-sam-sm font-medium flex items-center gap-2 mt-1 transition-colors",
              activeIndex === matchingPages.length
                ? "bg-sam-accent text-white"
                : "bg-sam-accent-soft/60 hover:bg-sam-accent-soft text-sam-accent"
            )}
          >
            <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              Criar e linkar nova nota &ldquo;{query.trim()}&rdquo;
            </span>
          </button>
        )}
      </div>

      <div className="pt-1 mt-1 border-t border-sam-border flex justify-end">
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onClose();
          }}
          className="text-[10px] text-sam-ink-muted hover:text-sam-ink-primary px-1.5"
        >
          Fechar
        </button>
      </div>
    </div>
  );
}

export function AutomaticBacklinksPanel({
  pageId,
  onDismiss,
  emptyMessage,
}: {
  pageId: string;
  onDismiss?: () => void;
  emptyMessage?: string;
}) {
  const pages = useWorkspaceStore((s) => s.pages);
  const blocks = useWorkspaceStore((s) => s.blocks);
  const openPageInTab = useWorkspaceStore((s) => s.openPageInTab);
  const linkUnlinkedMention = useWorkspaceStore((s) => s.linkUnlinkedMention);
  const [expanded, setExpanded] = useState(true);

  // Debounce (650ms) para evitar varrer todos os blocos do cofre a cada tecla digitada
  const [backlinks, setBacklinks] = useState(() =>
    computeBacklinksForPage(pageId, pages, blocks)
  );
  const [unlinkedMentions, setUnlinkedMentions] = useState(() =>
    computeUnlinkedMentionsForPage(pageId, pages, blocks)
  );
  const prevPageIdRef = useRef(pageId);

  useEffect(() => {
    if (prevPageIdRef.current !== pageId) {
      prevPageIdRef.current = pageId;
      setBacklinks(computeBacklinksForPage(pageId, pages, blocks));
      setUnlinkedMentions(computeUnlinkedMentionsForPage(pageId, pages, blocks));
      return;
    }
    const timer = setTimeout(() => {
      setBacklinks(computeBacklinksForPage(pageId, pages, blocks));
      setUnlinkedMentions(computeUnlinkedMentionsForPage(pageId, pages, blocks));
    }, 650);
    return () => clearTimeout(timer);
  }, [blocks, pageId, pages]);

  if (backlinks.length === 0 && unlinkedMentions.length === 0) {
    if (!emptyMessage) return null;
    return (
      <div className="mt-6 rounded-sam-md border border-dashed border-sam-border bg-sam-surface/50 px-3 py-5 text-center text-[11px] text-sam-ink-muted leading-relaxed">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="mt-10 pt-5 border-t border-sam-border space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left text-sam-ink-secondary hover:text-sam-ink-primary"
        >
          <span className="flex items-center gap-2 font-semibold min-w-0">
            <Link2 className="w-3.5 h-3.5 text-sam-accent shrink-0" />
            <span className="truncate">
              Conexões com esta nota ({backlinks.length} conectada
              {backlinks.length !== 1 ? "s" : ""}
              {unlinkedMentions.length > 0
                ? ` · ${unlinkedMentions.length} ${unlinkedMentions.length === 1 ? "menção" : "menções"} sem link`
                : ""}
              )
            </span>
          </span>
          <span className="text-[11px] text-sam-ink-muted shrink-0">
            {expanded ? "Recolher" : "Expandir"}
          </span>
        </button>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-sam-sm text-[11px] font-medium text-sam-ink-muted hover:text-sam-ink-primary hover:bg-sam-subtle border border-transparent hover:border-sam-border shrink-0 transition-colors"
            title="Ocultar permanentemente nesta nota (reative no menu ⋯)"
          >
            <X className="w-3 h-3" />
            <span>Ocultar</span>
          </button>
        )}
      </div>

      {expanded && (
        <div className="space-y-3">
          {backlinks.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-sam-ink-muted">
                Notas que apontam para cá
              </div>
              {backlinks.map((bl) => (
                <button
                  key={`${bl.sourceBlockId}_${bl.linkType}`}
                  type="button"
                  onClick={(e) =>
                    openPageInTab(bl.sourcePageId, {
                      highlightBlockId: bl.sourceBlockId,
                      inNewTab: e.ctrlKey || e.metaKey,
                    })
                  }
                  className="w-full text-left p-2.5 rounded-sam-md bg-sam-surface/70 hover:bg-sam-elevated border border-sam-border flex items-start justify-between gap-2 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sam-ink-primary flex items-center gap-1.5">
                      <SamPageIcon
                        iconValue={bl.sourcePageIcon}
                        className="w-3.5 h-3.5 text-sam-ink-muted shrink-0"
                      />
                      <span className="underline decoration-sam-accent/40 underline-offset-2">
                        {bl.sourcePageTitle}
                      </span>
                    </div>
                    <p className="text-[11px] text-sam-ink-muted truncate mt-0.5">
                      {bl.snippet}
                    </p>
                  </div>
                  <ArrowUpRight className="w-3.5 h-3.5 text-sam-ink-muted shrink-0 mt-0.5" />
                </button>
              ))}
            </div>
          )}

          {unlinkedMentions.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                Menções encontradas sem link (conecte com 1 clique)
              </div>
              {unlinkedMentions.map((um) => (
                <div
                  key={`${um.sourceBlockId}_${um.matchedTerm}`}
                  className="p-2.5 rounded-sam-md bg-amber-500/5 border border-amber-500/25 flex flex-wrap items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() =>
                      openPageInTab(um.sourcePageId, {
                        highlightBlockId: um.sourceBlockId,
                      })
                    }
                    className="text-left min-w-0 flex-1"
                  >
                    <div className="font-semibold text-sam-ink-primary flex items-center gap-1.5">
                      <SamPageIcon
                        iconValue={um.sourcePageIcon}
                        className="w-3.5 h-3.5 text-sam-ink-muted shrink-0"
                      />
                      <span>{um.sourcePageTitle}</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        citou &ldquo;{um.matchedTerm}&rdquo;
                      </span>
                    </div>
                    <p className="text-[11px] text-sam-ink-secondary truncate mt-0.5">
                      {um.snippet}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      linkUnlinkedMention(
                        um.sourceBlockId,
                        um.targetPageId,
                        um.matchedTerm
                      )
                    }
                    className="px-2.5 py-1.5 rounded-sam-sm bg-sam-accent text-white text-[11px] font-medium hover:bg-sam-accent-hover shrink-0 flex items-center gap-1 transition-colors"
                  >
                    <Link2 className="w-3 h-3" />
                    Transformar em Hyperlink
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
