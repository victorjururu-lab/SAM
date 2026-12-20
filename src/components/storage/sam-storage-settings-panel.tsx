"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Cloud,
  CloudUpload,
  HardDrive,
  Link2,
  Link2Off,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useSamAuth } from "@/components/auth/sam-auth-gate";
import { useWorkspaceStore } from "@/stores/workspace-store";
import {
  connectGoogleDriveWithPopup,
  samFetch,
} from "@/lib/firebase/client";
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
} from "@/lib/storage/local-media-store";
import {
  collectLocalMediaUrlsFromSnapshots,
  deleteLocalMediaUrls,
  syncLocalMediaUrlsToCloud,
} from "@/lib/upload/upload-media";
import { cn } from "@/lib/utils/cn";

const FIREBASE_LIMIT_BYTES = 500 * 1024 * 1024; // 500 MB

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SamStorageSettingsPanel() {
  const { cloudEnabled, isGuest, user } = useSamAuth();
  const { replaceMediaUrlsInAllVaults, showToast } = useWorkspaceStore();

  const [mode, setMode] = useState<SamMediaStorageMode>(() => {
    const saved = getMediaStorageMode();
    if (isGuest && saved === "FIREBASE_CLOUD") return "LOCAL_DEVICE";
    return saved;
  });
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
  const [firebaseQuota, setFirebaseQuota] = useState<{
    usedBytes: number;
    limitBytes: number;
    fileCount: number;
    globalFull: boolean;
  } | null>(null);

  const [syncProgress, setSyncProgress] = useState<{
    done: number;
    total: number;
    targetLabel: string;
  } | null>(null);
  const [cleaning, setCleaning] = useState(false);

  const getAllReferencedLocalUrls = useCallback((): string[] => {
    const st = useWorkspaceStore.getState();
    const snaps = [
      ...Object.values(st.vaultSnapshots),
      {
        pages: st.pages,
        blocks: st.blocks,
        canvases: st.canvases,
        cellValues: st.cellValues,
      },
    ];
    return collectLocalMediaUrlsFromSnapshots(snaps);
  }, []);

  const refreshStats = useCallback(() => {
    void getLocalMediaStats().then(setLocalStats);
    if (cloudEnabled && !isGuest) {
      void samFetch("/api/import-export?quota=1", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            data: {
              cloudEnabled?: boolean;
              usedBytes?: number;
              limitBytes?: number;
              fileCount?: number;
              globalFull?: boolean;
            } | null
          ) => {
            if (data && typeof data.usedBytes === "number") {
              setFirebaseQuota({
                usedBytes: data.usedBytes,
                limitBytes: data.limitBytes ?? FIREBASE_LIMIT_BYTES,
                fileCount: data.fileCount ?? 0,
                globalFull: Boolean(data.globalFull),
              });
            }
          }
        )
        .catch(() => {});
    }
  }, [cloudEnabled, isGuest]);

  useEffect(() => {
    refreshStats();
  }, [refreshStats]);

  /** Sincroniza automaticamente todos os arquivos locais pendentes para o destino ativado */
  const runAutoSyncLocalFiles = useCallback(
    async (target: "GOOGLE_DRIVE" | "FIREBASE_CLOUD") => {
      const localUrls = getAllReferencedLocalUrls();
      if (localUrls.length === 0) return;

      const targetLabel =
        target === "GOOGLE_DRIVE" ? "Google Drive" : "Nuvem do SAM";
      setSyncProgress({ done: 0, total: localUrls.length, targetLabel });

      try {
        const result = await syncLocalMediaUrlsToCloud({
          localUrls,
          target,
          onProgress: (done, total) =>
            setSyncProgress({ done, total, targetLabel }),
        });

        if (result.synced > 0) {
          replaceMediaUrlsInAllVaults(result.urlMap);
          await deleteLocalMediaUrls(result.syncedLocalUrls);
        }

        if (result.quotaExceeded) {
          showToast(
            result.synced > 0
              ? `${result.synced} arquivo(s) enviado(s), mas o limite de 500 MB da nuvem foi atingido. Conecte seu Google Drive para sincronizar o restante!`
              : "Limite de 500 MB na nuvem do SAM atingido. Conecte seu Google Drive (15 GB grátis) para continuar!"
          );
        } else if (result.synced > 0 && result.failed === 0) {
          showToast(
            `${result.synced} arquivo(s) anterior(es) sincronizado(s) com ${targetLabel}!`
          );
        } else if (result.synced > 0 && result.failed > 0) {
          showToast(
            `${result.synced} arquivo(s) sincronizado(s), ${result.failed} não pôde(puderam) ser enviado(s).`
          );
        } else if (result.lastError) {
          showToast(result.lastError);
        }
      } finally {
        setSyncProgress(null);
        refreshStats();
      }
    },
    [getAllReferencedLocalUrls, refreshStats, replaceMediaUrlsInAllVaults, showToast]
  );

  const handleSelectMode = async (next: SamMediaStorageMode) => {
    if (isGuest && next === "FIREBASE_CLOUD") {
      showToast("Convidados podem usar somente o aparelho ou o Google Drive.");
      return;
    }
    if (next === "GOOGLE_DRIVE" && !getValidGoogleDriveToken()) {
      await handleConnectDrive();
      return;
    }
    setMode(next);
    setMediaStorageMode(next);

    if (next === "LOCAL_DEVICE") {
      showToast("Uploads salvos somente neste aparelho (ilimitado · $0 nuvem).");
      return;
    }

    if (next === "GOOGLE_DRIVE") {
      showToast("Uploads configurados para o seu Google Drive.");
      await runAutoSyncLocalFiles("GOOGLE_DRIVE");
      return;
    }

    if (next === "FIREBASE_CLOUD") {
      showToast("Uploads configurados para a Nuvem do SAM (até 500 MB).");
      await runAutoSyncLocalFiles("FIREBASE_CLOUD");
    }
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
      showToast(
        "Google Drive conectado! Seus arquivos serão salvos na pasta 'SAM - Arquivos'."
      );
      // Sincroniza automaticamente todos os arquivos locais enviados anteriormente!
      await runAutoSyncLocalFiles("GOOGLE_DRIVE");
    } finally {
      setConnectingDrive(false);
    }
  };

  const handleDisconnectDrive = () => {
    disconnectGoogleDrive();
    setDriveConnected(false);
    setDriveEmail(null);
    const fallback: SamMediaStorageMode = isGuest ? "LOCAL_DEVICE" : "AUTO";
    setMode(fallback);
    setMediaStorageMode(fallback);
    showToast("Google Drive desconectado.");
  };

  const handleCleanOrphanLocalFiles = async () => {
    setCleaning(true);
    try {
      const used = new Set<string>(getAllReferencedLocalUrls());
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
    ? mode === "GOOGLE_DRIVE" && driveConnected
      ? "GOOGLE_DRIVE"
      : "LOCAL_DEVICE"
    : mode === "AUTO"
      ? driveConnected
        ? "GOOGLE_DRIVE"
        : "FIREBASE_CLOUD"
      : mode;

  const pendingLocalUrlsCount = getAllReferencedLocalUrls().length;
  const usedBytes = firebaseQuota?.usedBytes ?? 0;
  const limitBytes = firebaseQuota?.limitBytes ?? FIREBASE_LIMIT_BYTES;
  const quotaPct = Math.min(100, Math.round((usedBytes / Math.max(1, limitBytes)) * 100));
  const quotaNearLimit = quotaPct >= 85 || Boolean(firebaseQuota?.globalFull);
  const globalFull = Boolean(firebaseQuota?.globalFull);
  const quotaFull = usedBytes >= limitBytes || globalFull;

  return (
    <div className="space-y-3 text-xs">
      <p className="text-[11px] text-sam-ink-muted leading-relaxed">
        {isGuest
          ? "No Modo Convidado, seus arquivos ficam no próprio aparelho ou no seu Google Drive pessoal (sem gastar a nuvem do SAM):"
          : "Escolha onde imagens, PDFs e anexos serão guardados. Ao ativar a nuvem ou o Google Drive, arquivos locais antigos são sincronizados automaticamente."}
      </p>

      {/* Banner de progresso durante sincronização automática de arquivos locais */}
      {syncProgress && (
        <div className="p-2.5 rounded-sam-md bg-sam-accent-soft/60 border border-sam-accent/40 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-sam-accent">
            <span className="flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              Sincronizando arquivos locais para {syncProgress.targetLabel}...
            </span>
            <span className="font-mono">
              {syncProgress.done}/{syncProgress.total}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-sam-canvas overflow-hidden">
            <div
              style={{
                width: `${Math.round(
                  (syncProgress.done / Math.max(1, syncProgress.total)) * 100
                )}%`,
              }}
              className="h-full bg-sam-accent transition-all"
            />
          </div>
        </div>
      )}

      {/* 1. No próprio aparelho (Ilimitado · $0 Firebase) */}
      <button
        type="button"
        disabled={Boolean(syncProgress)}
        onClick={() => void handleSelectMode("LOCAL_DEVICE")}
        className={cn(
          "w-full p-2.5 rounded-sam-md border text-left transition-colors flex items-start justify-between gap-2 disabled:opacity-60",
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
              Salva fotos, PDFs e anexos no IndexedDB do aparelho (até o máximo livre no dispositivo), sem usar nuvem. Não sincroniza entre aparelhos.
            </p>
          </div>
        </div>
        {effectiveMode === "LOCAL_DEVICE" && (
          <Check className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
        )}
      </button>

      {/* 2. Meu Google Drive (disponível para CONVIDADOS e USUÁRIOS LOGADOS — 15 GB grátis!) */}
      {cloudEnabled && (
        <div
          className={cn(
            "p-2.5 rounded-sam-md border transition-colors space-y-2",
            effectiveMode === "GOOGLE_DRIVE"
              ? "border-sam-accent bg-sam-accent-soft/45"
              : quotaNearLimit
                ? "border-amber-500/50 bg-amber-500/5"
                : "border-sam-border bg-sam-surface"
          )}
        >
          <div
            onClick={() =>
              driveConnected &&
              !syncProgress &&
              void handleSelectMode("GOOGLE_DRIVE")
            }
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
                  Salva na pasta <code>SAM - Arquivos</code> do seu Google Drive pessoal (sem limite de tamanho por arquivo e sincronizado entre PC e celular).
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

          <div className="flex items-center gap-1.5 flex-wrap pl-6">
            {driveConnected ? (
              <>
                {effectiveMode !== "GOOGLE_DRIVE" && (
                  <button
                    type="button"
                    disabled={Boolean(syncProgress)}
                    onClick={() => void handleSelectMode("GOOGLE_DRIVE")}
                    className="px-2.5 py-1 rounded-sam-sm bg-sam-accent text-sam-accent-fg text-[11px] font-medium hover:bg-sam-accent-hover disabled:opacity-50"
                  >
                    Usar Google Drive
                  </button>
                )}
                <button
                  type="button"
                  disabled={connectingDrive || Boolean(syncProgress)}
                  onClick={() => void handleConnectDrive()}
                  className="px-2 py-1 rounded-sam-sm bg-sam-elevated border border-sam-border hover:border-sam-accent text-[11px] text-sam-ink-secondary flex items-center gap-1"
                >
                  <RefreshCw
                    className={cn("w-3 h-3", connectingDrive && "animate-spin")}
                  />
                  Renovar permissão
                </button>
                <button
                  type="button"
                  disabled={Boolean(syncProgress)}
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
                disabled={connectingDrive || Boolean(syncProgress)}
                onClick={() => void handleConnectDrive()}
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

      {/* 3. Nuvem do SAM (Firebase Storage — somente usuários logados, limite de 500 MB) */}
      {cloudEnabled && !isGuest && (
        <div
          className={cn(
            "p-2.5 rounded-sam-md border transition-colors space-y-2",
            effectiveMode === "FIREBASE_CLOUD"
              ? "border-sam-accent bg-sam-accent-soft/45"
              : "border-sam-border bg-sam-surface"
          )}
        >
          <button
            type="button"
            disabled={Boolean(syncProgress) || quotaFull}
            onClick={() => void handleSelectMode("FIREBASE_CLOUD")}
            className="w-full text-left flex items-start justify-between gap-2 disabled:opacity-65"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <Cloud className="w-4 h-4 text-sam-ink-muted shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-semibold text-sam-ink-primary flex items-center gap-1.5 flex-wrap">
                  <span>Nuvem padrão do SAM</span>
                  <span
                    className={cn(
                      "text-[9px] px-1.5 py-0.2 rounded-full font-medium",
                      globalFull
                        ? "bg-rose-500/15 text-sam-danger"
                        : "bg-sam-subtle text-sam-ink-secondary"
                    )}
                  >
                    {globalFull ? "Cota global atingida" : "Limite 500 MB"}
                  </span>
                </div>
                <p className="text-[11px] text-sam-ink-muted mt-0.5 leading-snug">
                  Sincronização automática padrão entre PC e celular (até 500 MB por conta). Para ultrapassar esse limite, conecte seu Google Drive acima.
                </p>
              </div>
            </div>
            {effectiveMode === "FIREBASE_CLOUD" && (
              <Check className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
            )}
          </button>

          {/* Barra de uso da cota de 500 MB */}
          <div className="pl-6 space-y-1">
            <div className="flex items-center justify-between text-[10px]">
              <span
                className={cn(
                  "font-medium",
                  quotaFull
                    ? "text-sam-danger"
                    : quotaNearLimit
                      ? "text-amber-500"
                      : "text-sam-ink-muted"
                )}
              >
                {formatBytes(usedBytes)} / 500 MB usados ({quotaPct}%)
              </span>
              {firebaseQuota && (
                <span className="text-sam-ink-faint">
                  {firebaseQuota.fileCount} arquivo(s)
                </span>
              )}
            </div>
            <div className="h-1.5 w-full rounded-full bg-sam-elevated border border-sam-border/60 overflow-hidden">
              <div
                style={{ width: `${quotaPct}%` }}
                className={cn(
                  "h-full transition-all",
                  quotaFull
                    ? "bg-sam-danger"
                    : quotaNearLimit
                      ? "bg-amber-500"
                      : "bg-sam-accent"
                )}
              />
            </div>
            {quotaFull && (
              <div className="flex items-center gap-1 text-[10px] text-sam-danger font-medium pt-0.5">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>
                  {globalFull
                    ? "A cota gratuita global da nuvem do SAM (4,8 GB) foi atingida — use seu Google Drive (15 GB grátis) ou o armazenamento neste aparelho."
                    : "Limite de 500 MB atingido — conecte seu Google Drive acima para continuar enviando arquivos."}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Botão manual caso ainda existam arquivos locais pendentes de sincronização */}
      {cloudEnabled &&
        pendingLocalUrlsCount > 0 &&
        effectiveMode !== "LOCAL_DEVICE" &&
        !syncProgress && (
          <button
            type="button"
            onClick={() =>
              void runAutoSyncLocalFiles(
                effectiveMode === "GOOGLE_DRIVE"
                  ? "GOOGLE_DRIVE"
                  : "FIREBASE_CLOUD"
              )
            }
            className="w-full py-2 px-3 rounded-sam-md bg-sam-accent-soft border border-sam-accent/40 text-sam-accent font-medium hover:bg-sam-accent-soft/80 flex items-center justify-center gap-1.5 transition-colors"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            <span>
              Sincronizar {pendingLocalUrlsCount} arquivo(s) locais para{" "}
              {effectiveMode === "GOOGLE_DRIVE"
                ? "o Google Drive"
                : "a Nuvem do SAM"}
            </span>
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
            onClick={() => void handleCleanOrphanLocalFiles()}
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
