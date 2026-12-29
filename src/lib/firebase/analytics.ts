"use client";

import {
  getAnalytics,
  isSupported,
  logEvent,
  setUserId,
  setUserProperties,
  type Analytics,
} from "firebase/analytics";
import { getFirebaseClientApp, isFirebaseClientEnabled } from "./client";

let analyticsPromise: Promise<Analytics | null> | null = null;

/**
 * Inicializa o Firebase Analytics apenas no navegador (nunca no SSR),
 * falhando silenciosamente se bloqueadores de anúncio ou modo privado impedirem o carregamento.
 */
export function getFirebaseClientAnalytics(): Promise<Analytics | null> {
  if (typeof window === "undefined" || !isFirebaseClientEnabled()) {
    return Promise.resolve(null);
  }
  if (!analyticsPromise) {
    analyticsPromise = (async () => {
      try {
        const supported = await isSupported();
        if (!supported) return null;
        const app = getFirebaseClientApp();
        if (!app) return null;
        return getAnalytics(app);
      } catch {
        return null;
      }
    })();
  }
  return analyticsPromise;
}

/**
 * Registra eventos de uso anônimos/agregados no Firebase Analytics.
 * Nunca envie conteúdo de notas, títulos privados, e-mails ou dados pessoais nos parâmetros.
 */
export async function logSamEvent(
  eventName: string,
  params?: Record<string, string | number | boolean>
): Promise<void> {
  try {
    const analytics = await getFirebaseClientAnalytics();
    if (!analytics) return;
    logEvent(analytics, eventName, params);
  } catch {
    // Nunca interrompe o fluxo do usuário caso o Analytics esteja bloqueado
  }
}

export async function syncAnalyticsUser(
  uid: string | null,
  accountType: "authenticated" | "guest"
): Promise<void> {
  try {
    const analytics = await getFirebaseClientAnalytics();
    if (!analytics) return;
    setUserId(analytics, uid);
    setUserProperties(analytics, { account_type: accountType });
  } catch {
    // Ignora silenciosamente se bloqueado
  }
}
