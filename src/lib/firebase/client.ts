"use client";

import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
};

/**
 * Retorna `true` quando o SAM está configurado para rodar na nuvem com Firebase Auth + Firestore.
 * No computador local sem variáveis Firebase, retorna `false` e usa o Disco X: sem exigir login.
 */
export function isFirebaseClientEnabled(): boolean {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;

export function getFirebaseClientAuth(): Auth | null {
  if (!isFirebaseClientEnabled()) return null;
  if (cachedAuth) return cachedAuth;
  cachedApp = getApps()[0] ?? initializeApp(firebaseConfig);
  cachedAuth = getAuth(cachedApp);
  return cachedAuth;
}

export async function signInWithGooglePopup(): Promise<User | null> {
  const auth = getFirebaseClientAuth();
  if (!auth) {
    throw new Error("Login com Google não está ativado neste ambiente.");
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const cred = await signInWithPopup(auth, provider);
    return cred.user;
  } catch (err) {
    const code = (err as { code?: string })?.code ?? "";
    // Em celulares (Safari/iOS ou PWA instalado), popups podem ser bloqueados — usa redirecionamento seguro
    if (
      code === "auth/popup-blocked" ||
      code === "auth/operation-not-supported-in-this-environment"
    ) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

export async function consumeGoogleRedirectResult(): Promise<void> {
  const auth = getFirebaseClientAuth();
  if (!auth) return;
  try {
    await getRedirectResult(auth);
  } catch {
    // Ignora caso não haja redirecionamento pendente
  }
}

export async function signOutFromSam(): Promise<void> {
  const auth = getFirebaseClientAuth();
  if (auth) await signOut(auth);
}

export function subscribeToFirebaseAuth(
  callback: (user: User | null) => void
): () => void {
  const auth = getFirebaseClientAuth();
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

/**
 * Wrapper de `fetch` que envia automaticamente o token do usuário logado no Firebase
 * (quando na nuvem) e funciona como um `fetch` normal no modo local.
 */
export async function samFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const auth = getFirebaseClientAuth();
  if (auth && typeof auth.authStateReady === "function") {
    try {
      await auth.authStateReady();
    } catch {
      // Continua
    }
  }
  const headers = new Headers(init.headers);
  if (auth?.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      headers.set("Authorization", `Bearer ${token}`);
    } catch {
      // Segue sem token; servidor responderá 401 se necessário
    }
  }
  const res = await fetch(input, { ...init, headers });
  // Se o token acabou de expirar, renova 1 vez e repete a requisição de forma transparente
  if (res.status === 401 && auth?.currentUser) {
    try {
      const freshToken = await auth.currentUser.getIdToken(true);
      headers.set("Authorization", `Bearer ${freshToken}`);
      return fetch(input, { ...init, headers });
    } catch {
      return res;
    }
  }
  return res;
}
