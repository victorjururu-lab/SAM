"use client";

import React, { useState } from "react";
import { Cloud, GitMerge, Laptop, RefreshCw, AlertTriangle } from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";

export function SamSyncConflictModal() {
  const { syncConflict, resolveSyncConflict } = useWorkspaceStore();
  const [busy, setBusy] = useState(false);

  if (!syncConflict) return null;

  const handleChoice = async (strategy: "KEEP_LOCAL" | "USE_SERVER" | "MERGE") => {
    setBusy(true);
    try {
      await resolveSyncConflict(strategy);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-sam-xl bg-sam-elevated border border-sam-border shadow-sam-float overflow-hidden animate-sam-spring-in text-xs">
        <div className="px-4 py-3 border-b border-sam-border bg-amber-500/10 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-sam-ink-primary">
              Conflito de sincronização detectado
            </h3>
            <p className="text-[11px] text-sam-ink-muted">
              Outro aparelho salvou alterações na nuvem enquanto você editava aqui.
            </p>
          </div>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-sam-ink-secondary leading-relaxed">
            Para proteger suas anotações contra sobrescrita acidental, escolha como deseja continuar:
          </p>

          <div className="space-y-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleChoice("MERGE")}
              className="w-full p-3 rounded-sam-md border border-sam-accent bg-sam-accent-soft/45 hover:bg-sam-accent-soft/75 text-left flex items-start gap-2.5 transition-colors disabled:opacity-50"
            >
              <GitMerge className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-sam-ink-primary">
                  Mesclar automaticamente (Recomendado)
                </div>
                <div className="text-[11px] text-sam-ink-muted mt-0.5">
                  Mantém as versões mais recentes de cada nota e preserva notas criadas nos dois aparelhos.
                </div>
              </div>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => handleChoice("KEEP_LOCAL")}
              className="w-full p-2.5 rounded-sam-md border border-sam-border bg-sam-surface hover:bg-sam-subtle text-left flex items-start gap-2.5 transition-colors disabled:opacity-50"
            >
              <Laptop className="w-4 h-4 text-sam-ink-secondary shrink-0 mt-0.5" />
              <div>
                <div className="font-medium text-sam-ink-primary">
                  Manter minha versão deste aparelho
                </div>
                <div className="text-[11px] text-sam-ink-muted mt-0.5">
                  Substitui a nuvem com o estado atual desta tela.
                </div>
              </div>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => handleChoice("USE_SERVER")}
              className="w-full p-2.5 rounded-sam-md border border-sam-border bg-sam-surface hover:bg-sam-subtle text-left flex items-start gap-2.5 transition-colors disabled:opacity-50"
            >
              <Cloud className="w-4 h-4 text-sam-ink-secondary shrink-0 mt-0.5" />
              <div>
                <div className="font-medium text-sam-ink-primary">
                  Carregar versão mais recente da nuvem
                </div>
                <div className="text-[11px] text-sam-ink-muted mt-0.5">
                  Descarta as alterações locais pendentes e usa o que está salvo na nuvem.
                </div>
              </div>
            </button>
          </div>

          {busy && (
            <div className="flex items-center justify-center gap-1.5 text-[11px] text-sam-accent pt-1">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              Sincronizando...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
