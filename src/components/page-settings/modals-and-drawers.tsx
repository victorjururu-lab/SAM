"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  History,
  MessageSquarePlus,
  RotateCcw,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { cn } from "@/lib/utils/cn";

const VERSION_REASON_LABELS: Record<string, string> = {
  AUTO_SAVE: "Salvo automaticamente",
  MANUAL_CHECKPOINT: "Salvo manualmente",
  PRE_RESTORE: "Antes de restaurar",
  AI_MUTATION: "Alterado pela IA",
};

export function VersionHistoryModal() {
  const {
    isVersionHistoryOpen,
    setVersionHistoryOpen,
    activePageId,
    pages,
    versions,
    users,
    createPageVersion,
    restorePageVersion,
  } = useWorkspaceStore();

  useEffect(() => {
    if (!isVersionHistoryOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setVersionHistoryOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isVersionHistoryOpen, setVersionHistoryOpen]);

  if (!isVersionHistoryOpen) return null;

  const page = pages.find((p) => p.id === activePageId);
  const pageVersions = versions
    .filter((v) => v.pageId === activePageId)
    .sort((a, b) => b.versionNumber - a.versionNumber);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setVersionHistoryOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-xl rounded-sam-xl bg-sam-elevated border border-sam-border shadow-sam-float overflow-hidden animate-sam-spring-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-sam-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-sam-accent" />
            <h3 className="text-sm font-semibold text-sam-ink-primary">
              Histórico de Versões — {page?.title || "Nota"}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => createPageVersion(activePageId, "MANUAL_CHECKPOINT")}
              className="px-2.5 py-1 rounded-sam-sm bg-sam-accent text-sam-accent-foreground text-xs font-medium hover:bg-sam-accent-hover"
            >
              + Criar Snapshot Agora
            </button>
            <button
              type="button"
              onClick={() => setVersionHistoryOpen(false)}
              className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-3 space-y-2">
          {pageVersions.length === 0 ? (
            <p className="text-xs text-sam-ink-muted text-center py-8">
              Nenhum snapshot salvo ainda para esta página. Clique em &ldquo;Criar Snapshot Agora&rdquo; para registrar uma versão restaurável.
            </p>
          ) : (
            pageVersions.map((ver) => {
              const author =
                users.find((u) => u.id === ver.authorId)?.name ?? "Autor";
              const parsedDate = new Date(ver.createdAt);
              const dateLabel = Number.isNaN(parsedDate.getTime())
                ? "—"
                : parsedDate.toLocaleString("pt-BR");
              return (
                <div
                  key={ver.id}
                  className="p-3 rounded-sam-md bg-sam-surface border border-sam-border flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-sam-ink-primary">
                        Versão #{ver.versionNumber} — {ver.title}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-sam-accent-soft text-sam-accent font-medium">
                        {VERSION_REASON_LABELS[ver.reason] ?? ver.reason}
                      </span>
                    </div>
                    <div className="text-[11px] text-sam-ink-muted mt-0.5">
                      Por {author} em {dateLabel} ·{" "}
                      {ver.blocksSnapshot.length} bloco(s)
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(page?.isLocked)}
                    onClick={() => {
                      if (page?.isLocked) return;
                      restorePageVersion(activePageId, ver.id);
                      setVersionHistoryOpen(false);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-sam-sm bg-sam-elevated border border-sam-border hover:border-sam-accent text-xs font-medium text-sam-ink-primary shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
                    title={
                      page?.isLocked
                        ? "Desbloqueie a nota antes de restaurar uma versão"
                        : "Restaurar esta versão"
                    }
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-sam-accent" />
                    Restaurar
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export function CommentsDrawer() {
  const {
    isCommentsOpen,
    setCommentsOpen,
    activePageId,
    comments,
    users,
    addCommentThread,
    replyToCommentThread,
    toggleResolveCommentThread,
    toggleCommentReaction,
    navigateToPage,
  } = useWorkspaceStore();

  const [newComment, setNewComment] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [showResolved, setShowResolved] = useState(false);

  useEffect(() => {
    if (!isCommentsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setCommentsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isCommentsOpen, setCommentsOpen]);

  if (!isCommentsOpen) return null;

  const pageThreads = comments.filter(
    (c) => c.pageId === activePageId && (showResolved || !c.isResolved)
  );

  return (
    <aside
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-40 w-full h-dvh md:static md:w-80 md:h-full shrink-0 border-l border-sam-border bg-sam-surface flex flex-col"
    >
      <div className="px-3.5 py-2.5 border-b border-sam-border flex items-center justify-between">
        <span className="text-xs font-semibold text-sam-ink-primary">
          Comentários & Discussões
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowResolved((v) => !v)}
            className="text-[11px] text-sam-ink-muted hover:text-sam-ink-primary"
          >
            {showResolved ? "Ocultar resolvidos" : "Ver resolvidos"}
          </button>
          <button
            type="button"
            onClick={() => setCommentsOpen(false)}
            className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Novo comentário geral da página */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!newComment.trim()) return;
          addCommentThread({ pageId: activePageId, text: newComment.trim() });
          setNewComment("");
        }}
        className="p-3 border-b border-sam-border space-y-2"
      >
        <textarea
          rows={2}
          value={newComment}
          onChange={(e) => setNewComment(e.target.value)}
          placeholder="Adicionar comentário à página (ou selecione texto no editor para comentar inline)..."
          className="w-full rounded-sam-sm bg-sam-elevated border border-sam-border px-2.5 py-1.5 text-xs text-sam-ink-primary placeholder:text-sam-ink-muted focus:outline-none focus:border-sam-accent resize-none"
        />
        <button
          type="submit"
          className="w-full py-1.5 rounded-sam-sm bg-sam-accent text-sam-accent-foreground text-xs font-medium hover:bg-sam-accent-hover flex items-center justify-center gap-1.5"
        >
          <MessageSquarePlus className="w-3.5 h-3.5" />
          Publicar Comentário
        </button>
      </form>

      {/* Lista de Threads */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {pageThreads.length === 0 ? (
          <p className="text-xs text-sam-ink-muted text-center py-8">
            Nenhum comentário aberto nesta página.
          </p>
        ) : (
          pageThreads.map((thread) => (
            <div
              key={thread.id}
              className={cn(
                "p-2.5 rounded-sam-md bg-sam-elevated border border-sam-border space-y-2 text-xs",
                thread.isResolved && "opacity-60"
              )}
            >
              {thread.quotedText && (
                <button
                  type="button"
                  onClick={() =>
                    thread.blockId &&
                    navigateToPage(thread.pageId, thread.blockId)
                  }
                  className="w-full text-left pl-2 border-l-2 border-sam-warning text-[11px] italic text-sam-ink-secondary truncate"
                >
                  &ldquo;{thread.quotedText}&rdquo;
                </button>
              )}

              <div className="space-y-2">
                {thread.messages.map((msg) => {
                  const author = users.find((u) => u.id === msg.authorId);
                  return (
                    <div key={msg.id} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sam-ink-primary text-[11px]">
                          {author?.name ?? "Usuário"}
                        </span>
                        <span className="text-[10px] text-sam-ink-faint">
                          {(() => {
                            const dt = new Date(msg.createdAt);
                            return Number.isNaN(dt.getTime())
                              ? "—"
                              : dt.toLocaleTimeString("pt-BR", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                });
                          })()}
                        </span>
                      </div>
                      <p className="text-sam-ink-secondary leading-relaxed">
                        {msg.text}
                      </p>
                      <div className="flex items-center gap-1 pt-0.5">
                        {["👍", "🚀", "✨"].map((emoji) => {
                          const count = msg.reactions[emoji]?.length ?? 0;
                          return (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() =>
                                toggleCommentReaction(thread.id, msg.id, emoji)
                              }
                              className={cn(
                                "px-1.5 py-0.5 rounded text-[10px] border",
                                count > 0
                                  ? "border-sam-accent bg-sam-accent-soft text-sam-accent"
                                  : "border-sam-border text-sam-ink-muted hover:bg-sam-subtle"
                              )}
                            >
                              {emoji} {count > 0 && count}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-1.5 border-t border-sam-border flex items-center gap-1.5">
                <input
                  type="text"
                  value={replyDrafts[thread.id] ?? ""}
                  onChange={(e) =>
                    setReplyDrafts((prev) => ({
                      ...prev,
                      [thread.id]: e.target.value,
                    }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && replyDrafts[thread.id]?.trim()) {
                      replyToCommentThread(
                        thread.id,
                        replyDrafts[thread.id].trim()
                      );
                      setReplyDrafts((prev) => ({ ...prev, [thread.id]: "" }));
                    }
                  }}
                  placeholder="Responder..."
                  className="flex-1 bg-sam-surface rounded px-2 py-1 text-[11px] text-sam-ink-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => toggleResolveCommentThread(thread.id)}
                  className="p-1 rounded hover:bg-sam-subtle text-sam-success"
                  title={
                    thread.isResolved ? "Reabrir discussão" : "Resolver comentário"
                  }
                >
                  <CheckCircle2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
