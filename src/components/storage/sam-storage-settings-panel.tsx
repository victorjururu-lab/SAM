"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Cloud,
  HardDrive,
  Link2,
  Link2Off,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useSamAuth } from "@/components/auth/sam-auth-gate";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { connectGoogleDriveWithPopup } from "@/lib/firebase/client";
import {
  disconnectGoogleDrive,
  getCompressImagesEnabled,
  getGoogleDriveTokenInfo,
  getMediaStorageMode,
  getValidGoogleDriveToken,
  setCompressImagesEnabled,
  setMediaStorageMode,
  type SamMediaStorageMode,
} from "@/lib/storage/google-drive-storage";
import {
  clearUnusedLocalMedia,
  getLocalMediaStats,
  LOCAL_MEDIA_PREFIX,
} from "@/lib/storage/local-media-store";
import { cn } from "@/lib/utils/cn";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SamStorageSettingsPanel() {
  const { cloudEnabled, isGuest, user } = useSamAuth();
  const { showToast } = useWorkspaceStore();

  const [mode, setMode] = useState<SamMediaStorageMode>(() =>
    isGuest ? "LOCAL_DEVICE" : getMediaStorageMode()
  );
  const [compress, setCompress] = useState<boolean>(() =>
    getCompressImagesEnabled()
  );
  const [driveConnected, setDriveConnected] = useState<boolean>(() =>
    Boolean(getValidGoogleDriveToken())
  );
  const [driveEmail, setDriveEmail] = useState<string | null>(
    () => getGoogleDriveTokenInfo()?.email ?? null
  );
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [localStats, setLocalStats] = useState<{
    count: number;
    totalBytes: number;
  }>({ count: 0, totalBytes: 0 });
  const [cleaning, setCleaning] = useState(false);

  const refreshStats = () => {
    void getLocalMediaStats().then(setLocalStats);
  };

  useEffect(() => {
    refreshStats();
  }, []);

  const handleSelectMode = (next: SamMediaStorageMode) => {
    if (isGuest && next !== "LOCAL_DEVICE") {
      showToast("Entre com Google para salvar arquivos sincronizados na nuvem.");
      return;
    }
    setMode(next);
    setMediaStorageMode(next);
    showToast(
      next === "LOCAL_DEVICE"
        ? "Uploads salvos somente neste aparelho ($0 nuvem)."
        : next === "GOOGLE_DRIVE"
          ? "Uploads configurados para o seu Google Drive."
          : "Uploads configurados para a nuvem do SAM."
    );
  };

  const handleConnectDrive = async () => {
    setConnectingDrive(true);
    try {
      const res = await connectGoogleDriveWithPopup();
      if (!res.ok) {
        showToast(res.error || "Não foi possível conectar ao Google Drive.");
        return;
      }
      setDriveConnected(true);
      setDriveEmail(res.email ?? user?.email ?? null);
      setMode("GOOGLE_DRIVE");
      setMediaStorageMode("GOOGLE_DRIVE");
      showToast("Google Drive conectado! Seus próximos uploads irão para a pasta 'SAM - Arquivos'.");
    } finally {
      setConnectingDrive(false);
    }
  };

  const handleDisconnectDrive = () => {
    disconnectGoogleDrive();
    setDriveConnected(false);
    setDriveEmail(null);
    setMode("AUTO");
    showToast("Google Drive desconectado.");
  };

  const handleCleanOrphanLocalFiles = async () => {
    setCleaning(true);
    try {
      const st = useWorkspaceStore.getState();
      const used = new Set<string>();
      const scanText = (val?: string | null) => {
        if (val && val.startsWith(LOCAL_MEDIA_PREFIX)) used.add(val);
      };

      const allSnaps = [
        ...Object.values(st.vaultSnapshots),
        {
          pages: st.pages,
          blocks: st.blocks,
          canvases: st.canvases,
          cellValues: st.cellValues,
        },
      ];
      for (const snap of allSnaps) {
        for (const p of snap.pages ?? []) scanText(p.coverValue);
        for (const b of snap.blocks ?? []) scanText(b.props?.url);
        for (const board of Object.values(snap.canvases ?? {})) {
          for (const node of board?.nodes ?? []) scanText(node.url);
        }
        for (const row of Object.values(snap.cellValues ?? {})) {
          for (const cell of Object.values(row ?? {})) {
            for (const f of cell?.files ?? []) scanText(f.url);
          }
        }
      }

      const { removed, freedBytes } = await clearUnusedLocalMedia(used);
      refreshStats();
      showToast(
        removed > 0
          ? `${removed} arquivo(s) não usado(s) removido(s) (${formatBytes(freedBytes)} liberados).`
          : "Nenhum arquivo órfão encontrado neste aparelho."
      );
    } finally {
      setCleaning(false);
    }
  };

  const effectiveMode: SamMediaStorageMode = isGuest
    ? "LOCAL_DEVICE"
    : mode === "AUTO"
      ? driveConnected
        ? "GOOGLE_DRIVE"
        : "FIREBASE_CLOUD"
      : mode;

  return (
    <div className="space-y-3 text-xs">
      <p className="text-[11px] text-sam-ink-muted leading-relaxed">
        Escolha onde imagens, PDFs e anexos enviados nas suas notas e quadros serão guardados:
      </p>

      {/* 1. No próprio aparelho (Ilimitado · $0 Firebase) */}
      <button
        type="button"
        onClick={() => handleSelectMode("LOCAL_DEVICE")}
        className={cn(
          "w-full p-2.5 rounded-sam-md border text-left transition-colors flex items-start justify-between gap-2",
          effectiveMode === "LOCAL_DEVICE"
            ? "border-sam-accent bg-sam-accent-soft/45"
            : "border-sam-border bg-sam-surface hover:bg-sam-subtle"
        )}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <HardDrive className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="font-semibold text-sam-ink-primary flex items-center gap-1.5 flex-wrap">
              <span>Somente neste aparelho</span>
              <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold">
                Ilimitado · Grátis
              </span>
            </div>
            <p className="text-[11px] text-sam-ink-muted mt-0.5 leading-snug">
              Usa o armazenamento local (IndexedDB) do seu celular ou PC. Aceita fotos, PDFs e arquivos de até 50 MB sem consumir nuvem. Não sincroniza entre aparelhos.
            </p>
          </div>
        </div>
        {effectiveMode === "LOCAL_DEVICE" && (
          <Check className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
        )}
      </button>

      {/* 2. Meu Google Drive (15 GB grátis da própria conta do usuário) */}
      {cloudEnabled && !isGuest && (
        <div
          className={cn(
            "p-2.5 rounded-sam-md border transition-colors space-y-2",
            effectiveMode === "GOOGLE_DRIVE"
              ? "border-sam-accent bg-sam-accent-soft/45"
              : "border-sam-border bg-sam-surface"
          )}
        >
          <div
            onClick={() => driveConnected && handleSelectMode("GOOGLE_DRIVE")}
            className={cn(
              "flex items-start justify-between gap-2",
              driveConnected && "cursor-pointer"
            )}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <Cloud className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-semibold text-sam-ink-primary flex items-center gap-1.5 flex-wrap">
                  <span>Meu Google Drive</span>
                  <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-sam-accent-soft text-sam-accent font-semibold">
                    15 GB grátis · Sincronizado
                  </span>
                </div>
                <p className="text-[11px] text-sam-ink-muted mt-0.5 leading-snug">
                  Salva seus arquivos na pasta <code>SAM - Arquivos</code> do seu próprio Google Drive (sincroniza entre PC e celular sem gastar o armazenamento do SAM).
                </p>
                {driveConnected && driveEmail && (
                  <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium mt-1">
                    Conectado como {driveEmail}
                  </div>
                )}
              </div>
            </div>
            {effectiveMode === "GOOGLE_DRIVE" && (
              <Check className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
            )}
          </div>

          <div className="flex items-center gap-1.5 pl-6">
            {driveConnected ? (
              <>
                {effectiveMode !== "GOOGLE_DRIVE" && (
                  <button
                    type="button"
                    onClick={() => handleSelectMode("GOOGLE_DRIVE")}
                    className="px-2.5 py-1 rounded-sam-sm bg-sam-accent text-sam-accent-fg text-[11px] font-medium hover:bg-sam-accent-hover"
                  >
                    Usar Google Drive
                  </button>
                )}
                <button
                  type="button"
                  disabled={connectingDrive}
                  onClick={handleConnectDrive}
                  className="px-2 py-1 rounded-sam-sm bg-sam-elevated border border-sam-border hover:border-sam-accent text-[11px] text-sam-ink-secondary flex items-center gap-1"
                >
                  <RefreshCw className={cn("w-3 h-3", connectingDrive && "animate-spin")} />
                  Renovar permissão
                </button>
                <button
                  type="button"
                  onClick={handleDisconnectDrive}
                  className="px-2 py-1 rounded-sam-sm bg-sam-elevated border border-sam-border hover:text-sam-danger text-[11px] text-sam-ink-muted flex items-center gap-1"
                >
                  <Link2Off className="w-3 h-3" />
                  Desconectar
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={connectingDrive}
                onClick={handleConnectDrive}
                className="px-3 py-1.5 rounded-sam-sm bg-sam-accent text-sam-accent-fg text-[11px] font-medium hover:bg-sam-accent-hover flex items-center gap-1.5 disabled:opacity-50"
              >
                {connectingDrive ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" />
                )}
                <span>Conectar meu Google Drive</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 3. Nuvem padrão do SAM (Firebase Storage) */}
      {cloudEnabled && !isGuest && (
        <button
          type="button"
          onClick={() => handleSelectMode("FIREBASE_CLOUD")}
          className={cn(
            "w-full p-2.5 rounded-sam-md border text-left transition-colors flex items-start justify-between gap-2",
            effectiveMode === "FIREBASE_CLOUD"
              ? "border-sam-accent bg-sam-accent-soft/45"
              : "border-sam-border bg-sam-surface hover:bg-sam-subtle"
          )}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <Cloud className="w-4 h-4 text-sam-ink-muted shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold text-sam-ink-primary">
                Nuvem padrão do SAM (Firebase)
              </div>
              <p className="text-[11px] text-sam-ink-muted mt-0.5 leading-snug">
                Sincronização automática padrão entre PC e celular sem configuração extra.
              </p>
            </div>
          </div>
          {effectiveMode === "FIREBASE_CLOUD" && (
            <Check className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
          )}
        </button>
      )}

      {/* Otimização automática de fotos + Status do espaço local */}
      <div className="pt-2 border-t border-sam-border space-y-2.5">
        <button
          type="button"
          onClick={() => {
            const next = !compress;
            setCompress(next);
            setCompressImagesEnabled(next);
          }}
          className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-sam-sm hover:bg-sam-subtle text-left"
        >
          <div>
            <div className="font-medium text-sam-ink-primary">
              Comprimir fotos automaticamente
            </div>
            <div className="text-[10px] text-sam-ink-muted">
              Reduz fotos pesadas do celular (5 MB → ~200 KB) mantendo alta nitidez.
            </div>
          </div>
          <span
            className={cn(
              "w-7 h-4 rounded-full transition-colors flex items-center px-0.5 shrink-0",
              compress
                ? "bg-sam-accent justify-end"
                : "bg-sam-borderStrong justify-start"
            )}
          >
            <span className="w-3 h-3 rounded-full bg-white shadow-sm" />
          </span>
        </button>

        <div className="p-2.5 rounded-sam-md bg-sam-surface border border-sam-border flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-sam-ink-primary">
              Arquivos salvos neste aparelho
            </div>
            <div className="text-[10px] text-sam-ink-muted">
              {localStats.count} arquivo(s) · {formatBytes(localStats.totalBytes)}
            </div>
          </div>
          <button
            type="button"
            disabled={cleaning || localStats.count === 0}
            onClick={handleCleanOrphanLocalFiles}
            className="px-2.5 py-1 rounded-sam-sm bg-sam-elevated border border-sam-border hover:border-sam-accent text-[11px] text-sam-ink-secondary flex items-center gap-1 disabled:opacity-45"
            title="Remove arquivos locais que não estão mais vinculados a nenhuma nota"
          >
            <Trash2 className="w-3 h-3" />
            Limpar não usados
          </button>
        </div>
      </div>
    </div>
  );
}
