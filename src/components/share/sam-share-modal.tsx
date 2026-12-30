"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { isFirebaseClientEnabled, samFetch } from "@/lib/firebase/client";
import { isGuestModeActive } from "@/lib/storage/guest-storage";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { copyTextSafely } from "@/lib/utils/cn";
import type { SamPage } from "@/types/workspace";

interface ShareMeta {
  shareId: string;
  kind: "NOTE" | "CANVAS" | "GLOSSARY";
  title: string;
  createdAt: string;
  updatedAt: string;
}

export function SamShareModal({
  page,
  onClose,
}: {
  page: SamPage;
  onClose: () => void;
}) {
  const blocks = useWorkspaceStore((s) => s.blocks);
  const canvases = useWorkspaceStore((s) => s.canvases);
  const glossaries = useWorkspaceStore((s) => s.glossaries);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [share, setShare] = useState<ShareMeta | null>(null);
  const [copied, setCopied] = useState(false);

  const kind: "NOTE" | "CANVAS" | "GLOSSARY" =
    page.kind === "CANVAS"
      ? "CANVAS"
      : page.kind === "GLOSSARY"
        ? "GLOSSARY"
        : "NOTE";

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!isFirebaseClientEnabled() || isGuestModeActive()) {
        setError("Entre com sua conta Google para criar links públicos na nuvem.");
        setLoading(false);
        return;
      }
      try {
        const res = await samFetch(
          `/api/shares?pageId=${encodeURIComponent(page.id)}`
        );
        const json = (await res.json().catch(() => ({}))) as {
          share?: ShareMeta | null;
          error?: string;
        };
        if (!alive) return;
        if (!res.ok) {
          setError(
            res.status === 401
              ? "Faça login com sua conta Google para criar links públicos."
              : json.error || "Não foi possível carregar o status do compartilhamento."
          );
        } else {
          setShare(json.share ?? null);
        }
      } catch {
        if (alive) setError("Sem conexão para verificar o link compartilhado.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [page.id]);

  const shareUrl =
    share && typeof window !== "undefined"
      ? `${window.location.origin}/share/${share.shareId}`
      : "";

  const handlePublish = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        sourcePageId: page.id,
        kind,
        title: page.title || "Sem título",
      };
      if (kind === "NOTE") {
        payload.blocks = blocks.filter((b) => b.pageId === page.id);
      } else if (kind === "CANVAS") {
        payload.canvas = canvases?.[page.id] ?? { nodes: [], edges: [] };
      } else if (kind === "GLOSSARY") {
        payload.glossary = glossaries?.[page.id] ?? {
          glossaryPageId: page.id,
          entries: [],
          updatedAt: new Date().toISOString(),
        };
      }

      const res = await samFetch("/api/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as ShareMeta & {
        error?: string;
      };
      if (!res.ok) {
        setError(
          res.status === 401
            ? "Faça login com sua conta Google para criar links públicos."
            : json.error || "Falha ao gerar o link compartilhado."
        );
        return;
      }
      setShare(json);
      showToast(
        share
          ? "Conteúdo do link público atualizado!"
          : "Link público somente leitura criado!"
      );
    } catch {
      setError("Erro de rede ao publicar o link.");
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async () => {
    if (!share) return;
    setBusy(true);
    setError(null);
    try {
      const res = await samFetch(
        `/api/shares?shareId=${encodeURIComponent(share.shareId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setError(json.error || "Não foi possível desativar o link.");
        return;
      }
      setShare(null);
      showToast("Link público desativado.");
    } catch {
      setError("Erro de rede ao desativar o link.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    const ok = await copyTextSafely(shareUrl);
    if (ok) {
      setCopied(true);
      showToast("Link copiado!");
      setTimeout(() => setCopied(false), 1800);
    } else {
      showToast("Não foi possível copiar automaticamente.");
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      data-canvas-ui
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-3 bg-black/50 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-sam-xl bg-sam-elevated border border-sam-border shadow-sam-float p-5 space-y-4 animate-sam-spring-in"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-serif text-lg font-bold text-sam-ink-primary flex items-center gap-2">
              <Link2 className="w-4 h-4 text-sam-accent shrink-0" />
              Compartilhar link público
            </h2>
            <p className="text-xs text-sam-ink-muted mt-0.5 truncate">
              {page.title || "Sem título"} · Somente leitura
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-sam-subtle text-sam-ink-muted"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-sam-ink-secondary leading-relaxed">
          Qualquer pessoa com o link poderá visualizar uma cópia{" "}
          <strong>somente leitura</strong> apenas deste item — suas outras notas
          e cofres continuam totalmente privados.
        </p>

        {error && (
          <div className="p-2.5 rounded-sam-md bg-sam-danger/10 border border-sam-danger/30 text-xs text-sam-danger">
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-4 text-xs text-sam-ink-muted">
            <Loader2 className="w-4 h-4 animate-spin" />
            Verificando...
          </div>
        ) : share ? (
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 p-2 rounded-sam-md bg-sam-surface border border-sam-border">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="flex-1 min-w-0 bg-transparent text-xs text-sam-ink-primary focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sam-sm bg-sam-accent text-sam-accent-fg text-xs font-semibold shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? "Copiado" : "Copiar"}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sam-sm bg-sam-surface border border-sam-border hover:border-sam-accent/50 text-sam-ink-primary"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir
                </a>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePublish}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sam-sm bg-sam-surface border border-sam-border hover:border-sam-accent/50 text-sam-ink-primary disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Atualizar
                </button>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleRevoke}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sam-sm text-sam-danger hover:bg-sam-danger/10 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Desativar
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy || !isFirebaseClientEnabled() || isGuestModeActive()}
            onClick={handlePublish}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-sam-md bg-sam-accent text-sam-accent-fg text-xs font-semibold hover:bg-sam-accent-hover disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Link2 className="w-4 h-4" />
            )}
            <span>Gerar link público somente leitura</span>
          </button>
        )}
      </div>
    </div>,
    document.body
  );
}
