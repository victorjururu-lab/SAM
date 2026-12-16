"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { Cloud, Loader2, Lock, LogOut } from "lucide-react";
import { SamLogo } from "@/components/brand/sam-logo";
import {
  consumeGoogleRedirectResult,
  isFirebaseClientEnabled,
  signInWithGooglePopup,
  signOutFromSam,
  subscribeToFirebaseAuth,
} from "@/lib/firebase/client";

interface SamAuthContextValue {
  cloudEnabled: boolean;
  user: User | null;
  signOut: () => Promise<void>;
}

const SamAuthContext = createContext<SamAuthContextValue>({
  cloudEnabled: false,
  user: null,
  signOut: async () => {},
});

export function useSamAuth() {
  return useContext(SamAuthContext);
}

/**
 * Portão de Autenticação do SAM:
 * - No computador local (sem variáveis Firebase), abre direto sem pedir login.
 * - Na nuvem (Firebase App Hosting), protege suas notas com "Entrar com Google".
 */
export function SamAuthGate({ children }: { children: React.ReactNode }) {
  const cloudEnabled = isFirebaseClientEnabled();
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(cloudEnabled);
  const [signingIn, setSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!cloudEnabled) return;
    consumeGoogleRedirectResult();
    const unsub = subscribeToFirebaseAuth((u) => {
      setUser(u);
      setChecking(false);
    });
    return () => unsub();
  }, [cloudEnabled]);

  const handleGoogleLogin = async () => {
    setSigningIn(true);
    setErrorMsg(null);
    try {
      await signInWithGooglePopup();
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

  const handleSignOut = async () => {
    await signOutFromSam();
    setUser(null);
  };

  if (!cloudEnabled) {
    return (
      <SamAuthContext.Provider
        value={{ cloudEnabled: false, user: null, signOut: handleSignOut }}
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
          <span>Abrindo seu caderno...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-dvh w-screen bg-sam-canvas flex items-center justify-center p-5">
        <div className="w-full max-w-sm rounded-2xl bg-sam-elevated border border-sam-border p-7 space-y-6 text-center">
          <div className="flex flex-col items-center gap-3">
            <SamLogo size={76} showWordmark={false} />
            <div className="font-serif text-2xl font-semibold tracking-tight text-sam-ink-primary">
              SAM
            </div>
            <p className="text-xs text-sam-ink-muted leading-relaxed max-w-[260px]">
              Seu caderno silencioso de anotações, pastas e assistente de IA — sincronizado no computador e no celular.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 text-left text-[11px] text-sam-ink-secondary">
            <div className="p-2.5 rounded-xl bg-sam-surface border border-sam-border/70 flex items-start gap-2">
              <Cloud className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
              <span>Sincronizado entre PC e celular</span>
            </div>
            <div className="p-2.5 rounded-xl bg-sam-surface border border-sam-border/70 flex items-start gap-2">
              <Lock className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>Notas privadas na sua conta</span>
            </div>
          </div>

          {errorMsg && (
            <div className="text-xs px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={signingIn}
            className="w-full py-2.5 px-4 rounded-xl bg-sam-accent hover:bg-sam-accent-hover text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 shadow-xs"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
                <svg
                  className="w-3.5 h-3.5"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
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
            )}
            <span>{signingIn ? "Entrando..." : "Entrar com Google"}</span>
          </button>

          <p className="text-[10px] text-sam-ink-faint">
            Protegido pelo Firebase Authentication • Seus cofres pertencem somente a você.
          </p>
        </div>
      </div>
    );
  }

  return (
    <SamAuthContext.Provider
      value={{ cloudEnabled: true, user, signOut: handleSignOut }}
    >
      {children}
    </SamAuthContext.Provider>
  );
}

/** Botão discreto de conta/sair usado na barra lateral quando logado na nuvem */
export function SamRibbonAccountButton() {
  const { cloudEnabled, user, signOut } = useSamAuth();
  if (!cloudEnabled || !user) return null;

  const initial = (user.displayName || user.email || "U")[0].toUpperCase();
  return (
    <button
      type="button"
      onClick={() => {
        if (window.confirm(`Sair da conta ${user.email ?? user.displayName ?? ""}?`)) {
          signOut();
        }
      }}
      title={`Conectado como ${user.displayName || user.email} — clique para sair`}
      className="w-8 h-8 rounded-full bg-sam-accent-soft border border-sam-accent/40 text-sam-accent flex items-center justify-center text-xs font-semibold hover:bg-rose-500/15 hover:text-rose-500 hover:border-rose-500/40 transition-colors group overflow-hidden"
    >
      <span className="group-hover:hidden">{initial}</span>
      <LogOut className="w-3.5 h-3.5 hidden group-hover:block" />
    </button>
  );
}
