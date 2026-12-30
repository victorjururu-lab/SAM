"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Calendar, Folder, Hash, Search, X } from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { normalizeSearchText } from "@/lib/ai/rag/indexer";
import { SamPageIcon } from "@/components/brand/sam-item-icon";
import type { VaultItemKind } from "@/types/workspace";
import { cn } from "@/lib/utils/cn";

export function QuickSearchModal() {
  const {
    isSearchOpen,
    setSearchOpen,
    pages,
    blocks,
    openPageInTab,
  } = useWorkspaceStore();

  const [query, setQuery] = useState("");
  const [dateFilter, setDateFilter] = useState<"ALL" | "TODAY" | "7D" | "30D">("ALL");
  const [folderFilter, setFolderFilter] = useState<string>("ALL");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const activeNotes = useMemo(
    () => pages.filter((p) => !p.isInTrash && p.kind !== "FOLDER"),
    [pages]
  );

  const folders = useMemo(
    () => pages.filter((p) => !p.isInTrash && p.kind === "FOLDER"),
    [pages]
  );

  // Pré-indexa blocos por página para busca O(P + B) instantânea mesmo em cofres grandes importados
  const blocksByPageId = useMemo(() => {
    const map = new Map<string, typeof blocks>();
    for (const blk of blocks) {
      let arr = map.get(blk.pageId);
      if (!arr) {
        arr = [];
        map.set(blk.pageId, arr);
      }
      arr.push(blk);
    }
    return map;
  }, [blocks]);

  const results = useMemo(() => {
    if (!isSearchOpen) return [];
    const q = normalizeSearchText(query);
    const now = Date.now();

    const hits: Array<{
      pageId: string;
      blockId: string | null;
      title: string;
      aliases: string[];
      tags: string[];
      kind: VaultItemKind | undefined;
      icon: string | null;
      snippet: string;
      score: number;
    }> = [];

    for (const page of activeNotes) {
      if (folderFilter !== "ALL") {
        const prefix = `/${folderFilter}/`;
        if (
          page.parentPageId !== folderFilter &&
          !page.ancestryPath.includes(prefix)
        ) {
          continue;
        }
      }
      if (dateFilter !== "ALL") {
        const updatedMs = new Date(page.updatedAt).getTime();
        if (!Number.isFinite(updatedMs)) continue;
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const diffDays = (now - updatedMs) / 86400000;
        if (dateFilter === "TODAY" && updatedMs < startOfToday.getTime()) continue;
        if (dateFilter === "7D" && diffDays > 7) continue;
        if (dateFilter === "30D" && diffDays > 30) continue;
      }

      const pageBlocks = blocksByPageId.get(page.id) ?? [];
      const aliases = page.aliases ?? [];
      const tags = page.tags ?? [];

      if (!q) {
        const firstText =
          pageBlocks.find((b) => b.plainText.trim())?.plainText ??
          (page.kind === "CANVAS"
            ? "Quadro Branco Infinito"
            : "Nota pronta para edição");
        hits.push({
          pageId: page.id,
          blockId: null,
          title: page.title || "Sem título",
          aliases,
          tags,
          kind: page.kind,
          icon: page.iconValue,
          snippet: firstText.slice(0, 140),
          score: 1,
        });
        continue;
      }

      const titleMatch = normalizeSearchText(page.title).includes(q);
      const aliasMatch = aliases.some((a) =>
        normalizeSearchText(a).includes(q)
      );
      const tagQuery = q.replace(/^#/, "");
      const tagMatch =
        tagQuery.length > 0 &&
        tags.some((t) => normalizeSearchText(t).includes(tagQuery));

      let matchedBlockId: string | null = null;
      let matchedSnippet = "";

      for (const blk of pageBlocks) {
        if (normalizeSearchText(blk.plainText).includes(q)) {
          matchedBlockId = blk.id;
          matchedSnippet = blk.plainText.slice(0, 160);
          break;
        }
      }

      if (titleMatch || aliasMatch || tagMatch || matchedBlockId) {
        hits.push({
          pageId: page.id,
          blockId: matchedBlockId,
          title: page.title || "Sem título",
          aliases,
          tags,
          kind: page.kind,
          icon: page.iconValue,
          snippet:
            matchedSnippet ||
            (aliasMatch
              ? `Encontrada pelo apelido: ${aliases.join(", ")}`
              : pageBlocks.find((b) => b.plainText)?.plainText.slice(0, 140) ||
                "Abrir anotação"),
          score:
            (titleMatch ? 12 : 0) +
            (aliasMatch ? 10 : 0) +
            (tagMatch ? 8 : 0) +
            (matchedBlockId ? 5 : 0),
        });
      }
    }

    return hits.sort((a, b) => b.score - a.score).slice(0, 20);
  }, [activeNotes, blocksByPageId, dateFilter, folderFilter, isSearchOpen, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, dateFilter, folderFilter]);

  useEffect(() => {
    if (!isSearchOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSearchOpen(false);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (results.length === 0) return;
        setSelectedIndex((i) => Math.min(results.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && results[selectedIndex]) {
        e.preventDefault();
        const chosen = results[selectedIndex];
        openPageInTab(chosen.pageId, {
          highlightBlockId: chosen.blockId,
          inNewTab: e.ctrlKey || e.metaKey,
        });
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isSearchOpen, openPageInTab, results, selectedIndex, setSearchOpen]);

  if (!isSearchOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center pt-[10vh] px-4"
      onClick={() => setSearchOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-sam-xl bg-sam-elevated border border-sam-border shadow-sam-float overflow-hidden animate-sam-spring-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-sam-border">
          <Search className="w-4 h-4 text-sam-accent shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Procure por nome da nota, apelido, #tag ou qualquer palavra escrita..."
            className="flex-1 bg-transparent text-sm text-sam-ink-primary placeholder:text-sam-ink-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2 bg-sam-surface/70 border-b border-sam-border flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1 bg-sam-elevated border border-sam-border rounded-sam-sm px-2 py-1">
            <Calendar className="w-3.5 h-3.5 text-sam-ink-muted" />
            <select
              value={dateFilter}
              onChange={(e) =>
                setDateFilter(e.target.value as "ALL" | "TODAY" | "7D" | "30D")
              }
              className="bg-transparent text-sam-ink-secondary focus:outline-none text-xs"
            >
              <option value="ALL">Qualquer data</option>
              <option value="TODAY">Editadas hoje</option>
              <option value="7D">Últimos 7 dias</option>
              <option value="30D">Últimos 30 dias</option>
            </select>
          </div>

          {folders.length > 0 && (
            <div className="flex items-center gap-1 bg-sam-elevated border border-sam-border rounded-sam-sm px-2 py-1">
              <Folder className="w-3.5 h-3.5 text-sam-ink-muted" />
              <select
                value={folderFilter}
                onChange={(e) => setFolderFilter(e.target.value)}
                className="bg-transparent text-sam-ink-secondary focus:outline-none text-xs"
              >
                <option value="ALL">Em todas as pastas</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    Pasta: {f.title}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div className="py-12 text-center text-xs text-sam-ink-muted">
              Nenhuma anotação encontrada neste cofre.
            </div>
          ) : (
            results.map((hit, idx) => (
              <button
                key={`${hit.pageId}_${hit.blockId ?? "page"}`}
                type="button"
                onClick={(e) => {
                  openPageInTab(hit.pageId, {
                    highlightBlockId: hit.blockId,
                    inNewTab: e.ctrlKey || e.metaKey,
                  });
                  setSearchOpen(false);
                }}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={cn(
                  "w-full text-left px-3 py-2.5 rounded-sam-md flex items-start gap-3 transition-colors",
                  idx === selectedIndex
                    ? "bg-sam-accent-soft"
                    : "hover:bg-sam-subtle"
                )}
              >
                <span className="mt-0.5 shrink-0 text-sam-ink-muted">
                  <SamPageIcon
                    kind={hit.kind}
                    iconValue={hit.icon}
                    className="w-4 h-4"
                  />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-sam-ink-primary truncate">
                      {hit.title}
                    </span>
                    {hit.aliases.map((al) => (
                      <span
                        key={al}
                        className="text-[10px] px-1.5 py-0.2 rounded bg-sam-subtle text-sam-ink-muted"
                      >
                        apelido: {al}
                      </span>
                    ))}
                    {hit.tags.map((tg) => (
                      <span
                        key={tg}
                        className="text-[10px] text-sam-accent inline-flex items-center"
                      >
                        <Hash className="w-2.5 h-2.5" />
                        {tg}
                      </span>
                    ))}
                  </div>
                  <p className="text-xs text-sam-ink-secondary truncate mt-0.5">
                    {hit.snippet}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
