"use client";

import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  inMemoryPersistence,
  onAuthStateChanged,
  reauthenticateWithPopup,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import {
  disconnectGoogleDrive,
  saveGoogleDriveToken,
} from "@/lib/storage/google-drive-storage";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
  ...(process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID
    ? { measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID }
    : {}),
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

export function getFirebaseClientApp(): FirebaseApp | null {
  if (!isFirebaseClientEnabled()) return null;
  if (cachedApp) return cachedApp;
  cachedApp = getApps()[0] ?? initializeApp(firebaseConfig);
  return cachedApp;
}

export function getFirebaseClientAuth(): Auth | null {
  if (!isFirebaseClientEnabled()) return null;
  if (cachedAuth) return cachedAuth;
  const app = getFirebaseClientApp();
  if (!app) return null;
  cachedAuth = getAuth(app);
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
    const res = await getRedirectResult(auth);
    if (res) {
      const oauthCred = GoogleAuthProvider.credentialFromResult(res);
      if (oauthCred?.accessToken) {
        saveGoogleDriveToken(oauthCred.accessToken, res.user?.email);
      }
    }
  } catch {
    // Ignora caso não haja redirecionamento pendente
  }
}

/**
 * Conecta o Google Drive pessoal do usuário usando o escopo seguro `drive.file`
 * (acessa apenas a pasta `SAM - Arquivos` criada pelo próprio SAM — 15 GB grátis do usuário!).
 * Funciona tanto para usuários logados quanto para Convidados (usando uma instância isolada
 * em memória que NÃO altera a sessão do Modo Convidado!).
 */
export async function connectGoogleDriveWithPopup(): Promise<{
  ok: boolean;
  accessToken?: string;
  email?: string | null;
  error?: string;
}> {
  const auth = getFirebaseClientAuth();
  if (!auth) {
    return {
      ok: false,
      error: "Login com Google não está configurado neste ambiente.",
    };
  }
  const provider = new GoogleAuthProvider();
  provider.addScope("https://www.googleapis.com/auth/drive.file");
  const hintEmail = auth.currentUser?.email;
  provider.setCustomParameters({
    ...(hintEmail ? { login_hint: hintEmail } : { prompt: "select_account" }),
    include_granted_scopes: "true",
  });

  try {
    let cred;
    if (auth.currentUser) {
      cred = await reauthenticateWithPopup(auth.currentUser, provider);
    } else {
      // Usuário Convidado: usa instância Firebase secundária isolada em memória para obter apenas o token OAuth do Google Drive
      // sem tirar o usuário do Modo Convidado nem disparar login no Firestore!
      const driveApp =
        getApps().find((a) => a.name === "sam-drive-oauth") ??
        initializeApp(firebaseConfig, "sam-drive-oauth");
      const driveAuth = getAuth(driveApp);
      await setPersistence(driveAuth, inMemoryPersistence);
      cred = await signInWithPopup(driveAuth, provider);
      await signOut(driveAuth).catch(() => {});
    }
    const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
    if (!oauthCred?.accessToken) {
      return {
        ok: false,
        error: "Não foi possível obter a permissão do Google Drive.",
      };
    }
    saveGoogleDriveToken(oauthCred.accessToken, cred.user?.email);
    return {
      ok: true,
      accessToken: oauthCred.accessToken,
      email: cred.user?.email,
    };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? "";
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
      return { ok: false, error: "Conexão com Google Drive cancelada." };
    }
    if (code === "auth/popup-blocked") {
      return {
        ok: false,
        error: "O navegador bloqueou o popup do Google. Permita popups e tente novamente.",
      };
    }
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Não foi possível conectar ao Google Drive.",
    };
  }
}

export async function signOutFromSam(): Promise<void> {
  disconnectGoogleDrive();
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
