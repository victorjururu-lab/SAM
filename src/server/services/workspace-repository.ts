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
const FIRESTORE_CHUNK_CHARS = 550_000;

export class SamSyncConflictError extends Error {
  serverRevision: number;
  serverStorage: SamMultiVaultStorage;
  constructor(serverStorage: SamMultiVaultStorage, serverRevision: number) {
    super("Outro dispositivo salvou alterações mais recentes na nuvem.");
    this.serverStorage = serverStorage;
    this.serverRevision = serverRevision;
  }
}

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
      revision?: number;
      updatedAt?: string;
    };
    const vaultsCol = await db.collection(`users/${uid}/vaults`).get();
    const vaultSnapshots: Record<string, SamWorkspaceSnapshot> = {};

    for (const doc of vaultsCol.docs) {
      const data = doc.data() as {
        snapshotJson?: string;
        snapshot?: SamWorkspaceSnapshot;
        chunkCount?: number;
      };
      let rawJson = data.snapshotJson ?? "";
      if (data.chunkCount && data.chunkCount > 0) {
        const chunksSnap = await doc.ref.collection("chunks").get();
        const ordered = chunksSnap.docs
          .map((d) => ({
            idx: Number((d.data() as { index?: number }).index ?? d.id),
            data: String((d.data() as { data?: string }).data ?? ""),
          }))
          .sort((a, b) => a.idx - b.idx);
        rawJson = ordered.map((c) => c.data).join("");
      }
      let parsed: SamWorkspaceSnapshot | undefined;
      try {
        parsed = rawJson
          ? (JSON.parse(rawJson) as SamWorkspaceSnapshot)
          : data.snapshot;
      } catch (parseErr) {
        console.error(
          `[SAM Firestore] Ignorando cofre corrompido "${doc.id}":`,
          parseErr
        );
      }
      if (parsed && parsed.workspace?.id) {
        vaultSnapshots[doc.id] = restoreEmbeddingsAfterCloud(parsed);
      }
    }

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
        revision: meta.revision ?? 1,
        updatedAt: meta.updatedAt,
      };
    }
  }

  // Primeiro acesso deste usuário na nuvem: cria cofres iniciais isolados só para ele
  const initial: SamMultiVaultStorage = {
    ...createInitialMultiVaultStorage(),
    revision: 1,
    updatedAt: new Date().toISOString(),
  };
  await saveToFirestore(uid, initial, { force: true });
  return initial;
}

async function saveToFirestore(
  uid: string,
  storage: SamMultiVaultStorage,
  options?: { expectedRevision?: number; force?: boolean }
): Promise<{ revision: number; savedAt: string }> {
  const db = getAdminFirestore();
  const metaRef = db.doc(`users/${uid}/sam/meta`);
  const metaSnap = await metaRef.get();
  const currentRevision = metaSnap.exists
    ? Number((metaSnap.data() as { revision?: number }).revision ?? 1)
    : 0;

  if (
    !options?.force &&
    options?.expectedRevision !== undefined &&
    currentRevision > options.expectedRevision
  ) {
    const serverStorage = await loadFromFirestore(uid);
    throw new SamSyncConflictError(serverStorage, currentRevision);
  }

  const nextRevision = currentRevision + 1;
  const now = new Date().toISOString();

  // Escreve cada cofre (usando subcoleção chunks se ultrapassar 550 KB, eliminando limite de 1 MB)
  const activeIds = new Set(Object.keys(storage.vaultSnapshots));
  for (const [vaultId, snap] of Object.entries(storage.vaultSnapshots)) {
    const compacted = stripEmbeddingsForCloud(snap);
    const json = JSON.stringify(compacted);
    const vaultRef = db.doc(`users/${uid}/vaults/${vaultId}`);
    const chunksCol = vaultRef.collection("chunks");

    if (json.length > FIRESTORE_CHUNK_CHARS) {
      const totalChunks = Math.ceil(json.length / FIRESTORE_CHUNK_CHARS);
      const existingChunks = await chunksCol.listDocuments();
      // Divide em sub-lotes de até 6 chunks (~3,3 MB) para nunca exceder o limite de 10 MB por WriteBatch do Firestore
      const CHUNKS_PER_BATCH = 6;
      for (let start = 0; start < totalChunks; start += CHUNKS_PER_BATCH) {
        const batch = db.batch();
        const end = Math.min(totalChunks, start + CHUNKS_PER_BATCH);
        for (let i = start; i < end; i++) {
          const slice = json.slice(
            i * FIRESTORE_CHUNK_CHARS,
            (i + 1) * FIRESTORE_CHUNK_CHARS
          );
          batch.set(chunksCol.doc(String(i)), { index: i, data: slice });
        }
        await batch.commit();
      }
      const staleChunks = existingChunks.filter(
        (oldChunk) => Number(oldChunk.id) >= totalChunks
      );
      if (staleChunks.length > 0) {
        for (let s = 0; s < staleChunks.length; s += 400) {
          const delBatch = db.batch();
          for (const oldChunk of staleChunks.slice(s, s + 400)) {
            delBatch.delete(oldChunk);
          }
          await delBatch.commit();
        }
      }
      await vaultRef.set({
        vaultId,
        updatedAt: now,
        chunkCount: totalChunks,
        snapshotJson: "",
      });
    } else {
      const existingChunks = await chunksCol.listDocuments();
      const batch = db.batch();
      for (const oldChunk of existingChunks) {
        batch.delete(oldChunk);
      }
      batch.set(vaultRef, {
        vaultId,
        updatedAt: now,
        chunkCount: 0,
        snapshotJson: json,
      });
      await batch.commit();
    }
  }

  // Remove cofres excluídos pelo usuário (e seus chunks)
  const existing = await db.collection(`users/${uid}/vaults`).listDocuments();
  for (const docRef of existing) {
    if (!activeIds.has(docRef.id)) {
      const staleChunks = await docRef.collection("chunks").listDocuments();
      const delBatch = db.batch();
      for (const c of staleChunks) delBatch.delete(c);
      delBatch.delete(docRef);
      await delBatch.commit();
    }
  }

  await metaRef.set({
    schemaVersion: 2,
    activeVaultId: storage.activeVaultId,
    vaultsMeta: storage.vaultsMeta,
    revision: nextRevision,
    updatedAt: now,
  });

  return { revision: nextRevision, savedAt: now };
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
  uid = "local_user",
  options?: { expectedRevision?: number; force?: boolean }
): Promise<{ revision: number; savedAt: string }> {
  if (isFirebaseServerEnabled()) {
    return saveToFirestore(uid, storage, options);
  }

  const nextRevision = (memoryVaults?.revision ?? storage.revision ?? 0) + 1;
  const savedAt = new Date().toISOString();
  const enriched: SamMultiVaultStorage = {
    ...storage,
    revision: nextRevision,
    updatedAt: savedAt,
  };
  memoryVaults = enriched;
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpFile = `${VAULTS_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(enriched, null, 2), "utf-8");
  await fs.rename(tmpFile, VAULTS_FILE);

  // Grava pastas e arquivos .md e .canvas reais no Disco X:
  try {
    await syncAllVaultsToDisk(enriched);
  } catch {
    // Caso uma pasta externa específica esteja bloqueada pelo SO, mantém o estado seguro
  }
  return { revision: nextRevision, savedAt };
}
