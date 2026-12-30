"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  Cloud,
  HardDrive,
  Laptop,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Upload,
  UserRound,
} from "lucide-react";
import { SamLogo } from "@/components/brand/sam-logo";
import {
  consumeGoogleRedirectResult,
  isFirebaseClientEnabled,
  signInWithGooglePopup,
  signOutFromSam,
  subscribeToFirebaseAuth,
} from "@/lib/firebase/client";
import {
  clearGuestVaultStorage,
  getGuestMigrationSummary,
  isGuestModeActive,
  setGuestModeActive,
  type GuestMigrationSummary,
} from "@/lib/storage/guest-storage";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { samConfirm } from "@/stores/dialog-store";
import { disconnectGoogleDrive } from "@/lib/storage/google-drive-storage";
import { clearLocalMediaUrlCache } from "@/lib/storage/local-media-store";
import { samBrowserLlm } from "@/lib/ai/browser-llm";
import { samYjsCollab } from "@/lib/collab/yjs-sync";

interface SamAuthContextValue {
  cloudEnabled: boolean;
  isGuest: boolean;
  user: User | null;
  signInWithGoogle: () => Promise<void>;
  enterGuestMode: () => void;
  exitGuestMode: () => void;
  signOut: () => Promise<void>;
}

const SamAuthContext = createContext<SamAuthContextValue>({
  cloudEnabled: false,
  isGuest: false,
  user: null,
  signInWithGoogle: async () => {},
  enterGuestMode: () => {},
  exitGuestMode: () => {},
  signOut: async () => {},
});

export function useSamAuth() {
  return useContext(SamAuthContext);
}

function GoogleMarkSvg() {
  return (
    <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        />
        <path
          fill="#34A853"
          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        />
        <path
          fill="#FBBC05"
          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
        />
        <path
          fill="#EA4335"
          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        />
      </svg>
    </span>
  );
}

/**
 * Portão de Autenticação do SAM:
 * - No computador local (sem variáveis Firebase), abre direto sem pedir login.
 * - Na nuvem (Firebase App Hosting), oferece "Entrar com Google" (sincronizado + IA nuvem)
 *   ou "Continuar como convidado" (salvo somente no dispositivo + IA offline).
 */
export function SamAuthGate({ children }: { children: React.ReactNode }) {
  const cloudEnabled = isFirebaseClientEnabled();
  const [user, setUser] = useState<User | null>(null);
  const [isGuest, setIsGuest] = useState(false);
  const [checking, setChecking] = useState(cloudEnabled);
  const [signingIn, setSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!cloudEnabled) return;
    consumeGoogleRedirectResult();
    const unsub = subscribeToFirebaseAuth((u) => {
      setUser(u);
      if (u) {
        setGuestModeActive(false);
        setIsGuest(false);
      } else {
        setIsGuest(isGuestModeActive());
      }
      setChecking(false);
    });
    return () => unsub();
  }, [cloudEnabled]);

  const handleGoogleLogin = async () => {
    setSigningIn(true);
    setErrorMsg(null);
    try {
      await signInWithGooglePopup();
      setGuestModeActive(false);
      setIsGuest(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("popup-closed-by-user")) {
        setErrorMsg("Janela de login fechada. Clique novamente quando quiser entrar.");
      } else {
        setErrorMsg("Não foi possível entrar com o Google agora. Tente novamente.");
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleEnterGuestMode = () => {
    setGuestModeActive(true);
    setIsGuest(true);
    setErrorMsg(null);
  };

  const handleExitGuestMode = () => {
    disconnectGoogleDrive();
    clearLocalMediaUrlCache();
    samYjsCollab.clearAllDocs();
    samBrowserLlm.clearReplyCache();
    useWorkspaceStore.getState().resetForAccountChange();
    setGuestModeActive(false);
    setIsGuest(false);
  };

  const handleSignOut = async () => {
    disconnectGoogleDrive();
    clearLocalMediaUrlCache();
    samYjsCollab.clearAllDocs();
    samBrowserLlm.clearReplyCache();
    useWorkspaceStore.getState().resetForAccountChange();
    setGuestModeActive(false);
    setIsGuest(false);
    await signOutFromSam();
    setUser(null);
  };

  if (!cloudEnabled) {
    return (
      <SamAuthContext.Provider
        value={{
          cloudEnabled: false,
          isGuest: false,
          user: null,
          signInWithGoogle: handleGoogleLogin,
          enterGuestMode: handleEnterGuestMode,
          exitGuestMode: handleExitGuestMode,
          signOut: handleSignOut,
        }}
      >
        {children}
      </SamAuthContext.Provider>
    );
  }

  if (checking) {
    return (
      <div className="h-dvh w-screen bg-sam-canvas flex flex-col items-center justify-center gap-3 text-sam-ink-secondary">
        <SamLogo size={56} showWordmark={false} />
        <div className="flex items-center gap-2 text-xs text-sam-ink-muted">
          <Loader2 className="w-4 h-4 animate-spin text-sam-accent" />
          <span>Abrindo o SAM...</span>
        </div>
      </div>
    );
  }

  if (!user && !isGuest) {
    return (
      <div className="min-h-dvh w-screen bg-sam-canvas flex items-center justify-center p-5">
        <div className="w-full max-w-sm rounded-2xl bg-sam-elevated border border-sam-border p-7 space-y-5 text-center">
          <div className="flex flex-col items-center gap-3">
            <SamLogo size={76} showWordmark={false} />
            <div className="font-serif text-2xl font-semibold tracking-tight text-sam-ink-primary">
              SAM
            </div>
            <p className="text-xs text-sam-ink-muted leading-relaxed max-w-[260px]">
              Seu Sistema de Anotações e Mapeamento com pastas, quadros visuais e assistente de IA — sincronizado no computador e no celular.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 text-left text-[11px] text-sam-ink-secondary">
            <div className="p-2.5 rounded-xl bg-sam-surface border border-sam-border/70 flex items-start gap-2">
              <Cloud className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
              <span>Sincronizado entre PC e celular</span>
            </div>
            <div className="p-2.5 rounded-xl bg-sam-surface border border-sam-border/70 flex items-start gap-2">
              <Lock className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
              <span>Notas privadas na sua conta</span>
            </div>
          </div>

          {errorMsg && (
            <div className="text-xs px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400">
              {errorMsg}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={signingIn}
              className="w-full py-2.5 px-4 rounded-xl bg-sam-accent hover:bg-sam-accent-hover text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 shadow-xs"
            >
              {signingIn ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <GoogleMarkSvg />
              )}
              <span>{signingIn ? "Entrando..." : "Entrar com Google"}</span>
            </button>

            <button
              type="button"
              onClick={handleEnterGuestMode}
              disabled={signingIn}
              className="w-full py-2.5 px-4 rounded-xl bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary font-medium text-xs flex flex-col items-center justify-center gap-0.5 transition-colors disabled:opacity-60"
            >
              <span className="flex items-center gap-1.5">
                <Laptop className="w-3.5 h-3.5 text-sam-ink-secondary" />
                <span>Continuar como convidado</span>
              </span>
              <span className="text-[10px] font-normal text-sam-ink-muted">
                Salvo somente neste dispositivo · IA offline
              </span>
            </button>
          </div>

          <p className="text-[10px] text-sam-ink-faint">
            Você pode entrar com o Google depois e importar suas notas locais para a nuvem.
          </p>
        </div>
      </div>
    );
  }

  return (
    <SamAuthContext.Provider
      value={{
        cloudEnabled: true,
        isGuest,
        user,
        signInWithGoogle: handleGoogleLogin,
        enterGuestMode: handleEnterGuestMode,
        exitGuestMode: handleExitGuestMode,
        signOut: handleSignOut,
      }}
    >
      {children}
    </SamAuthContext.Provider>
  );
}

/** Botão discreto de conta/sair ou convidado na barra lateral esquerda (desktop) */
export function SamRibbonAccountButton() {
  const { cloudEnabled, isGuest, user, signInWithGoogle, signOut } = useSamAuth();
  if (!cloudEnabled) return null;

  if (isGuest && !user) {
    return (
      <button
        type="button"
        onClick={() => signInWithGoogle()}
        title="Modo Convidado (somente neste aparelho) — clique para entrar com Google"
        className="w-8 h-8 rounded-full bg-sam-subtle border border-sam-border text-sam-ink-secondary flex items-center justify-center hover:bg-sam-accent-soft hover:text-sam-accent hover:border-sam-accent/40 transition-colors"
      >
        <UserRound className="w-4 h-4" />
      </button>
    );
  }

  if (!user) return null;

  const initial = (user.displayName || user.email || "U")[0].toUpperCase();
  return (
    <button
      type="button"
      onClick={async () => {
        const ok = await samConfirm({
          title: "Sair da conta Google?",
          message: `Você está conectado como ${user.email ?? user.displayName ?? "sua conta"}. Suas notas sincronizadas continuarão seguras na nuvem.`,
          confirmLabel: "Sair",
          danger: true,
        });
        if (ok) signOut();
      }}
      title={`Conectado como ${user.displayName || user.email} — clique para sair`}
      className="w-8 h-8 rounded-full bg-sam-accent-soft border border-sam-accent/40 text-sam-accent flex items-center justify-center text-xs font-semibold hover:bg-rose-500/15 hover:text-rose-500 hover:border-rose-500/40 transition-colors group overflow-hidden"
    >
      <span className="group-hover:hidden">{initial}</span>
      <LogOut className="w-3.5 h-3.5 hidden group-hover:block" />
    </button>
  );
}

/** Banner compacto no rodapé da barra lateral (PC e celular) durante o Modo Convidado */
export function SamGuestSidebarBanner() {
  const { cloudEnabled, isGuest, user, signInWithGoogle } = useSamAuth();
  const [busy, setBusy] = useState(false);

  if (!cloudEnabled || !isGuest || user) return null;

  return (
    <div className="p-2 rounded-xl bg-sam-canvas border border-sam-border space-y-1.5">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-sam-ink-primary">
        <HardDrive className="w-3.5 h-3.5 text-sam-accent shrink-0" />
        <span className="truncate">Modo Convidado</span>
      </div>
      <p className="text-[10px] text-sam-ink-muted leading-snug">
        Salvo só neste aparelho. Entre com o Google para sincronizar e liberar a IA na nuvem.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await signInWithGoogle();
          } finally {
            setBusy(false);
          }
        }}
        className="w-full py-1.5 px-2.5 rounded-lg bg-sam-accent hover:bg-sam-accent-hover text-white text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
      >
        {busy ? (
          <Loader2 className="w-3 h-3 animate-spin" />
        ) : (
          <LogIn className="w-3 h-3" />
        )}
        <span>Entrar com Google</span>
      </button>
    </div>
  );
}

/** Modal exibido após login com Google quando há notas locais de convidado neste aparelho */
export function SamGuestMigrationModal() {
  const { cloudEnabled, user } = useSamAuth();
  const hydrated = useWorkspaceStore((s) => s.hydrated);
  const importGuestVaults = useWorkspaceStore((s) => s.importGuestVaults);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const [summary, setSummary] = useState<GuestMigrationSummary | null>(null);
  const [checkedUid, setCheckedUid] = useState<string | null>(null);
  const [migrating, setMigrating] = useState(false);

  useEffect(() => {
    if (!cloudEnabled || !user || !hydrated) return;
    if (checkedUid === user.uid) return;
    let active = true;
    getGuestMigrationSummary().then((found) => {
      if (!active) return;
      setCheckedUid(user.uid);
      if (found) setSummary(found);
    });
    return () => {
      active = false;
    };
  }, [cloudEnabled, user, hydrated, checkedUid]);

  if (!summary || !user) return null;

  const handleImport = async () => {
    setMigrating(true);
    try {
      await importGuestVaults(summary.storage);
      await clearGuestVaultStorage();
      setSummary(null);
    } catch {
      showToast("Não foi possível importar suas notas agora. Tente novamente.");
    } finally {
      setMigrating(false);
    }
  };

  const handleDiscard = async () => {
    await clearGuestVaultStorage();
    setSummary(null);
    showToast("Dados locais de convidado removidos.");
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-sam-elevated border border-sam-border p-5 space-y-4 shadow-xl">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-sam-accent-soft text-sam-accent flex items-center justify-center shrink-0">
            <Upload className="w-4 h-4" />
          </div>
          <div className="space-y-1 min-w-0">
            <h3 className="text-sm font-semibold text-sam-ink-primary">
              Importar notas do Modo Convidado?
            </h3>
            <p className="text-xs text-sam-ink-muted leading-relaxed">
              Encontramos{" "}
              <strong className="text-sam-ink-primary">
                {summary.vaultCount} cofre{summary.vaultCount > 1 ? "s" : ""}
              </strong>{" "}
              ({summary.noteCount} nota{summary.noteCount === 1 ? "" : "s"}) salvos localmente neste aparelho. Deseja copiá-los para sua conta{" "}
              <strong className="text-sam-ink-primary">{user.email}</strong>?
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            disabled={migrating}
            onClick={handleImport}
            className="w-full py-2.5 px-4 rounded-xl bg-sam-accent hover:bg-sam-accent-hover text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            {migrating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>{migrating ? "Importando..." : "Importar para minha conta Google"}</span>
          </button>

          <button
            type="button"
            disabled={migrating}
            onClick={() => setSummary(null)}
            className="w-full py-2 px-4 rounded-xl bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary text-xs font-medium transition-colors"
          >
            Agora não (manter só no aparelho)
          </button>

          <button
            type="button"
            disabled={migrating}
            onClick={handleDiscard}
            className="w-full py-1.5 text-[11px] text-sam-ink-muted hover:text-rose-500 transition-colors"
          >
            Descartar anotações de convidado
          </button>
        </div>
      </div>
    </div>
  );
}
