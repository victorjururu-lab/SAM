"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  getFirebaseClientAnalytics,
  logSamEvent,
  syncAnalyticsUser,
} from "@/lib/firebase/analytics";
import {
  isFirebaseClientEnabled,
  subscribeToFirebaseAuth,
} from "@/lib/firebase/client";

/**
 * Ativa o Firebase Analytics no cliente, registra visualizações de página
 * e identifica o tipo de sessão (`authenticated` vs `guest`) sem coletar
 * e-mails ou conteúdo das notas.
 */
export function FirebaseAnalyticsProvider() {
  const pathname = usePathname();
  const lastPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isFirebaseClientEnabled()) return;
    void getFirebaseClientAnalytics();

    const unsub = subscribeToFirebaseAuth((user) => {
      if (user) {
        void syncAnalyticsUser(user.uid, "authenticated");
      } else {
        void syncAnalyticsUser(null, "guest");
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!isFirebaseClientEnabled() || !pathname) return;
    if (lastPathRef.current === pathname) return;
    lastPathRef.current = pathname;

    // Normaliza caminhos dinâmicos de notas para não enviar IDs internos desnecessários
    const parts = pathname.split("/").filter(Boolean);
    const normalizedPath =
      parts.length === 0
        ? "/"
        : parts.length === 1
          ? "/workspace"
          : "/workspace/item";

    void logSamEvent("page_view", {
      page_path: normalizedPath,
      page_location:
        typeof window !== "undefined" ? window.location.origin + normalizedPath : normalizedPath,
    });
  }, [pathname]);

  return null;
}
