"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { Cloud, Loader2, Lock, LogOut, Sparkles } from "lucide-react";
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
              <Sparkles className="w-4 h-4" />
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
