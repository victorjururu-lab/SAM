import fs from "node:fs/promises";
import path from "node:path";
import type {
  SamMultiVaultStorage,
  SamWorkspaceSnapshot,
} from "@/types/workspace";
import { createInitialMultiVaultStorage } from "@/lib/db/seed-snapshot";
import { syncAllVaultsToDisk } from "@/server/services/markdown-vault-fs";
import {
  getAdminFirestore,
  isFirebaseServerEnabled,
} from "@/lib/firebase/admin";
import { computeDeterministicEmbedding } from "@/lib/ai/rag/indexer";

/**
 * Repositório Multi-Cofres (Vaults) Dual-Mode do SAM:
 * 1. **Modo Nuvem (Firebase App Hosting / Cloud Firestore):**
 *    Salva os cofres de cada usuário de forma isolada em `users/{uid}/sam/meta` e
 *    `users/{uid}/vaults/{vaultId}` — sincronizado entre computador e celular.
 * 2. **Modo Local (Disco X:):**
 *    Mantém o estado completo em `X:/sam/.data/vaults-v2.json` e espelha arquivos
 *    `.md` e `.canvas` reais em `X:/sam/Cofres/<Cofre>/...`.
 */
const DATA_DIR = process.env.SAM_DATA_DIR || "X:/sam/.data";
const VAULTS_FILE = path.join(DATA_DIR, "vaults-v2.json");

let memoryVaults: SamMultiVaultStorage | null = null;

/** Compacta o snapshot para o Firestore removendo vetores locais que podem ser recalculados */
function stripEmbeddingsForCloud(snap: SamWorkspaceSnapshot): SamWorkspaceSnapshot {
  return {
    ...snap,
    ragChunks: (snap.ragChunks ?? []).map((c) => ({
      ...c,
      embedding: [],
    })),
  };
}

/** Recompõe vetores locais rapidamente após ler do Firestore */
function restoreEmbeddingsAfterCloud(snap: SamWorkspaceSnapshot): SamWorkspaceSnapshot {
  return {
    ...snap,
    ragChunks: (snap.ragChunks ?? []).map((c) => ({
      ...c,
      embedding:
        c.embedding && c.embedding.length > 0
          ? c.embedding
          : computeDeterministicEmbedding(`${c.headingBreadcrumb} ${c.content}`),
    })),
  };
}

async function loadFromFirestore(uid: string): Promise<SamMultiVaultStorage> {
  const db = getAdminFirestore();
  const metaRef = db.doc(`users/${uid}/sam/meta`);
  const metaSnap = await metaRef.get();

  if (metaSnap.exists) {
    const meta = metaSnap.data() as {
      schemaVersion?: number;
      activeVaultId?: string;
      vaultsMeta?: SamMultiVaultStorage["vaultsMeta"];
    };
    const vaultsCol = await db.collection(`users/${uid}/vaults`).get();
    const vaultSnapshots: Record<string, SamWorkspaceSnapshot> = {};

    vaultsCol.forEach((doc) => {
      const data = doc.data() as { snapshotJson?: string; snapshot?: SamWorkspaceSnapshot };
      const parsed = data.snapshotJson
        ? (JSON.parse(data.snapshotJson) as SamWorkspaceSnapshot)
        : data.snapshot;
      if (parsed && parsed.workspace?.id) {
        vaultSnapshots[doc.id] = restoreEmbeddingsAfterCloud(parsed);
      }
    });

    if (
      meta.vaultsMeta &&
      meta.vaultsMeta.length > 0 &&
      Object.keys(vaultSnapshots).length > 0
    ) {
      const activeVaultId =
        meta.activeVaultId && vaultSnapshots[meta.activeVaultId]
          ? meta.activeVaultId
          : Object.keys(vaultSnapshots)[0];
      return {
        schemaVersion: 2,
        activeVaultId,
        vaultsMeta: meta.vaultsMeta,
        vaultSnapshots,
      };
    }
  }

  // Primeiro acesso deste usuário na nuvem: cria cofres iniciais isolados só para ele
  const initial = createInitialMultiVaultStorage();
  await saveToFirestore(uid, initial);
  return initial;
}

async function saveToFirestore(
  uid: string,
  storage: SamMultiVaultStorage
): Promise<void> {
  const db = getAdminFirestore();
  const now = new Date().toISOString();
  const batch = db.batch();

  const metaRef = db.doc(`users/${uid}/sam/meta`);
  batch.set(metaRef, {
    schemaVersion: 2,
    activeVaultId: storage.activeVaultId,
    vaultsMeta: storage.vaultsMeta,
    updatedAt: now,
  });

  const activeIds = new Set(Object.keys(storage.vaultSnapshots));
  for (const [vaultId, snap] of Object.entries(storage.vaultSnapshots)) {
    const compacted = stripEmbeddingsForCloud(snap);
    const vaultRef = db.doc(`users/${uid}/vaults/${vaultId}`);
    batch.set(vaultRef, {
      vaultId,
      updatedAt: now,
      snapshotJson: JSON.stringify(compacted),
    });
  }

  // Remove cofres excluídos pelo usuário
  const existing = await db.collection(`users/${uid}/vaults`).listDocuments();
  for (const docRef of existing) {
    if (!activeIds.has(docRef.id)) {
      batch.delete(docRef);
    }
  }

  await batch.commit();
}

export async function loadMultiVaultStorage(
  uid = "local_user"
): Promise<SamMultiVaultStorage> {
  if (isFirebaseServerEnabled()) {
    return loadFromFirestore(uid);
  }

  if (memoryVaults) return memoryVaults;

  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const raw = await fs.readFile(VAULTS_FILE, "utf-8");
    const parsed = JSON.parse(raw) as SamMultiVaultStorage;
    if (parsed && parsed.schemaVersion === 2 && parsed.vaultSnapshots) {
      memoryVaults = parsed;
      syncAllVaultsToDisk(parsed).catch(() => {});
      return parsed;
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    // Se o arquivo existe mas está corrompido, faz backup de segurança em vez de apagar as notas com seed!
    if (code !== "ENOENT") {
      try {
        await fs.copyFile(VAULTS_FILE, `${VAULTS_FILE}.corrupt.${Date.now()}.bak`);
      } catch {
        // Ignora se não existir
      }
      throw new Error(
        "O arquivo local de cofres parece corrompido. Um backup .bak foi criado em X:/sam/.data."
      );
    }
  }

  const initial = createInitialMultiVaultStorage();
  memoryVaults = initial;
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const initTmp = `${VAULTS_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(initTmp, JSON.stringify(initial, null, 2), "utf-8");
    await fs.rename(initTmp, VAULTS_FILE);
    await syncAllVaultsToDisk(initial);
  } catch {
    // Ignora em modo somente leitura
  }
  return initial;
}

export async function saveMultiVaultStorage(
  storage: SamMultiVaultStorage,
  uid = "local_user"
): Promise<void> {
  if (isFirebaseServerEnabled()) {
    await saveToFirestore(uid, storage);
    return;
  }

  memoryVaults = storage;
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpFile = `${VAULTS_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(storage, null, 2), "utf-8");
  await fs.rename(tmpFile, VAULTS_FILE);

  // Grava pastas e arquivos .md e .canvas reais no Disco X:
  try {
    await syncAllVaultsToDisk(storage);
  } catch {
    // Caso uma pasta externa específica esteja bloqueada pelo SO, mantém o estado seguro
  }
}
