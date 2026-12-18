import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
  type App,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

/**
 * Integração do SAM com Firebase Admin (Autenticação + Cloud Firestore).
 * - Na nuvem (Firebase App Hosting / Cloud Run), usa automaticamente as credenciais nativas do Google Cloud.
 * - Localmente, só ativa se `SAM_STORAGE_MODE=firebase` ou variáveis Firebase estiverem configuradas.
 */
export function isFirebaseServerEnabled(): boolean {
  if (process.env.SAM_STORAGE_MODE === "local") return false;
  if (process.env.SAM_STORAGE_MODE === "firebase") return true;
  if (process.env.K_SERVICE && process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) return true;
  return Boolean(
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
        process.env.FIREBASE_PROJECT_ID ||
        process.env.FIREBASE_SERVICE_ACCOUNT_JSON)
  );
}

let adminApp: App | null = null;
let adminDb: Firestore | null = null;

function getAdminApp(): App {
  if (adminApp) return adminApp;
  const existing = getApps()[0];
  if (existing) {
    adminApp = existing;
    return adminApp;
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT;
  const storageBucket =
    process.env.FIREBASE_STORAGE_BUCKET ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    (projectId ? `${projectId}.firebasestorage.app` : undefined);

  const serviceJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (serviceJson) {
    const parsed = JSON.parse(serviceJson) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    adminApp = initializeApp({
      credential: cert({
        projectId: parsed.project_id ?? projectId,
        clientEmail: parsed.client_email,
        privateKey: parsed.private_key?.replace(/\\n/g, "\n"),
      }),
      projectId: parsed.project_id ?? projectId,
      ...(storageBucket ? { storageBucket } : {}),
    });
    return adminApp;
  }

  if (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    adminApp = initializeApp({
      credential: cert({
        projectId,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
      }),
      projectId,
      ...(storageBucket ? { storageBucket } : {}),
    });
    return adminApp;
  }

  // No Firebase App Hosting / Google Cloud Run, Application Default Credentials funciona sem arquivo de chave!
  adminApp = initializeApp({
    credential: applicationDefault(),
    ...(projectId ? { projectId } : {}),
    ...(storageBucket ? { storageBucket } : {}),
  });
  return adminApp;
}

export function getAdminFirestore(): Firestore {
  if (adminDb) return adminDb;
  const db = getFirestore(getAdminApp());
  try {
    db.settings({ ignoreUndefinedProperties: true });
  } catch {
    // Já inicializado em hot-reload
  }
  adminDb = db;
  return db;
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function getAdminStorageBucket() {
  const storage = getStorage(getAdminApp());
  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT;
  const bucketName =
    process.env.FIREBASE_STORAGE_BUCKET ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    (projectId ? `${projectId}.firebasestorage.app` : undefined);
  return bucketName ? storage.bucket(bucketName) : storage.bucket();
}

export class SamAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

export interface SamRequestUser {
  mode: "local" | "firebase";
  uid: string;
  email: string | null;
  name: string | null;
}

/**
 * Identifica o usuário da requisição:
 * - No modo local (Disco X:), retorna automaticamente o usuário local sem exigir login.
 * - No modo Firebase (nuvem), valida o token JWT do Google e verifica `SAM_ALLOWED_EMAILS` (se configurado).
 */
export async function resolveAuthenticatedUser(
  request: Request
): Promise<SamRequestUser> {
  if (!isFirebaseServerEnabled()) {
    return { mode: "local", uid: "local_user", email: null, name: null };
  }

  const header = request.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new SamAuthError("Faça login com sua conta Google para acessar o SAM.", 401);
  }

  let decoded;
  try {
    decoded = await getAdminAuth().verifyIdToken(match[1].trim());
  } catch {
    throw new SamAuthError("Sua sessão expirou. Faça login novamente.", 401);
  }

  const allowedRaw = (process.env.SAM_ALLOWED_EMAILS ?? "").trim();
  if (allowedRaw) {
    const allowed = allowedRaw
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const userEmail = (decoded.email ?? "").toLowerCase();
    if (!userEmail || decoded.email_verified === false || !allowed.includes(userEmail)) {
      throw new SamAuthError(
        "Este SAM está configurado para uso privado e seu e-mail não está na lista de acesso.",
        403
      );
    }
  }

  return {
    mode: "firebase",
    uid: decoded.uid,
    email: decoded.email ?? null,
    name: typeof decoded.name === "string" ? decoded.name : null,
  };
}
