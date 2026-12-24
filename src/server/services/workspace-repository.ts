import crypto from "node:crypto";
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
const VAULT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const FIRESTORE_WRITE_LOCK_MS = 15_000;
const LOCK_RETRY_DELAYS_MS = [300, 550, 900, 1400];

const sleepMs = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function deleteDocsInBatches(
  db: ReturnType<typeof getAdminFirestore>,
  refs: FirebaseFirestore.DocumentReference[]
): Promise<void> {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + 400)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

export class SamSyncConflictError extends Error {
  serverRevision: number;
  serverStorage: SamMultiVaultStorage;
  serverDeviceId: string | null;
  reason: "revision" | "lock";
  constructor(
    serverStorage: SamMultiVaultStorage,
    serverRevision: number,
    serverDeviceId: string | null = null,
    reason: "revision" | "lock" = "revision"
  ) {
    super(
      reason === "lock"
        ? "A nuvem ainda está concluindo o salvamento anterior."
        : "Outro dispositivo salvou alterações mais recentes na nuvem."
    );
    this.serverStorage = serverStorage;
    this.serverRevision = serverRevision;
    this.serverDeviceId = serverDeviceId;
    this.reason = reason;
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
      lastDeviceId?: string | null;
      lastSaveId?: string | null;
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
        lastDeviceId: meta.lastDeviceId ?? undefined,
        lastSaveId: meta.lastSaveId ?? undefined,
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
  options?: {
    expectedRevision?: number;
    force?: boolean;
    deviceId?: string;
    saveId?: string;
  }
): Promise<{ revision: number; savedAt: string }> {
  for (const vaultId of Object.keys(storage.vaultSnapshots)) {
    if (!VAULT_ID_RE.test(vaultId)) {
      throw new Error("Identificador de cofre inválido.");
    }
  }

  const db = getAdminFirestore();
  const metaRef = db.doc(`users/${uid}/sam/meta`);
  const lockOwner = crypto.randomUUID();

  // Trava atômica com espera curta para retries do mesmo aparelho + idempotência por saveId
  let lockResult: {
    acquired: boolean;
    idempotent?: boolean;
    reason?: "revision" | "lock";
    currentRevision: number;
    savedAt?: string;
    lastDeviceId: string | null;
  } = { acquired: false, reason: "lock", currentRevision: 0, lastDeviceId: null };

  for (let attempt = 0; attempt <= LOCK_RETRY_DELAYS_MS.length; attempt++) {
    lockResult = await db.runTransaction(async (tx) => {
      const metaSnap = await tx.get(metaRef);
      const metaData = metaSnap.exists
        ? (metaSnap.data() as {
            revision?: number;
            updatedAt?: string;
            writeLockOwner?: string | null;
            writeLockDeviceId?: string | null;
            writeLockUntil?: number;
            lastDeviceId?: string | null;
            lastSaveId?: string | null;
          })
        : {};
      const currentRevision = Number(metaData.revision ?? 0);
      const lastDeviceId = metaData.lastDeviceId ?? null;

      // Retry idempotente: este mesmo salvamento já foi gravado com sucesso no servidor!
      if (options?.saveId && metaData.lastSaveId === options.saveId) {
        return {
          acquired: false as const,
          idempotent: true as const,
          currentRevision,
          savedAt: metaData.updatedAt ?? new Date().toISOString(),
          lastDeviceId,
        };
      }

      const lockUntil = Number(metaData.writeLockUntil ?? 0);
      const activeLock =
        Boolean(metaData.writeLockOwner) && Date.now() < lockUntil;

      if (activeLock && !options?.force) {
        return {
          acquired: false as const,
          reason: "lock" as const,
          currentRevision,
          lastDeviceId,
        };
      }

      if (
        !options?.force &&
        options?.expectedRevision !== undefined &&
        currentRevision > options.expectedRevision
      ) {
        return {
          acquired: false as const,
          reason: "revision" as const,
          currentRevision,
          lastDeviceId,
        };
      }

      tx.set(
        metaRef,
        {
          writeLockOwner: lockOwner,
          writeLockDeviceId: options?.deviceId ?? null,
          writeLockUntil: Date.now() + FIRESTORE_WRITE_LOCK_MS,
        },
        { merge: true }
      );
      return { acquired: true as const, currentRevision, lastDeviceId };
    });

    if (lockResult.acquired || lockResult.idempotent || lockResult.reason === "revision") {
      break;
    }
    if (attempt < LOCK_RETRY_DELAYS_MS.length) {
      await sleepMs(LOCK_RETRY_DELAYS_MS[attempt]);
    }
  }

  if (lockResult.idempotent) {
    return {
      revision: lockResult.currentRevision,
      savedAt: lockResult.savedAt ?? new Date().toISOString(),
    };
  }

  if (!lockResult.acquired) {
    const serverStorage = await loadFromFirestore(uid);
    throw new SamSyncConflictError(
      serverStorage,
      lockResult.currentRevision,
      lockResult.lastDeviceId,
      lockResult.reason ?? "revision"
    );
  }

  const nextRevision = lockResult.currentRevision + 1;
  const now = new Date().toISOString();

  try {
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
          await deleteDocsInBatches(db, staleChunks);
        }
        await vaultRef.set({
          vaultId,
          updatedAt: now,
          chunkCount: totalChunks,
          snapshotJson: "",
        });
      } else {
        const existingChunks = await chunksCol.listDocuments();
        if (existingChunks.length > 0) {
          await deleteDocsInBatches(db, existingChunks);
        }
        await vaultRef.set({
          vaultId,
          updatedAt: now,
          chunkCount: 0,
          snapshotJson: json,
        });
      }
    }

    // Remove cofres excluídos pelo usuário (e seus chunks em lotes de 400)
    const existing = await db.collection(`users/${uid}/vaults`).listDocuments();
    for (const docRef of existing) {
      if (!activeIds.has(docRef.id)) {
        const staleChunks = await docRef.collection("chunks").listDocuments();
        if (staleChunks.length > 0) {
          await deleteDocsInBatches(db, staleChunks);
        }
        await docRef.delete();
      }
    }

    const lockConflict = await db.runTransaction(async (tx) => {
      const snap = await tx.get(metaRef);
      const data = snap.exists
        ? (snap.data() as {
            writeLockOwner?: string | null;
            revision?: number;
            lastDeviceId?: string | null;
          })
        : {};
      if (data.writeLockOwner && data.writeLockOwner !== lockOwner) {
        return {
          revision: Number(data.revision ?? nextRevision),
          lastDeviceId: data.lastDeviceId ?? null,
        };
      }
      tx.set(metaRef, {
        schemaVersion: 2,
        activeVaultId: storage.activeVaultId,
        vaultsMeta: storage.vaultsMeta,
        revision: nextRevision,
        updatedAt: now,
        lastDeviceId: options?.deviceId ?? null,
        lastSaveId: options?.saveId ?? null,
        writeLockOwner: null,
        writeLockDeviceId: null,
        writeLockUntil: 0,
      });
      return null;
    });
    if (lockConflict) {
      const freshServerStorage = await loadFromFirestore(uid);
      throw new SamSyncConflictError(
        freshServerStorage,
        lockConflict.revision,
        lockConflict.lastDeviceId,
        "lock"
      );
    }

    return { revision: nextRevision, savedAt: now };
  } catch (err) {
    // Libera o lock caso a escrita falhe no meio (best-effort)
    await db
      .runTransaction(async (tx) => {
        const snap = await tx.get(metaRef);
        const owner = snap.exists
          ? (snap.data() as { writeLockOwner?: string | null }).writeLockOwner
          : null;
        if (owner === lockOwner) {
          tx.set(
            metaRef,
            { writeLockOwner: null, writeLockDeviceId: null, writeLockUntil: 0 },
            { merge: true }
          );
        }
      })
      .catch(() => {});
    throw err;
  }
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
  options?: {
    expectedRevision?: number;
    force?: boolean;
    deviceId?: string;
    saveId?: string;
  }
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
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpFile = `${VAULTS_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(enriched, null, 2), "utf-8");
  await fs.rename(tmpFile, VAULTS_FILE);
  memoryVaults = enriched;

  // Grava pastas e arquivos .md e .canvas reais no Disco X:
  try {
    await syncAllVaultsToDisk(enriched);
  } catch {
    // Caso uma pasta externa específica esteja bloqueada pelo SO, mantém o estado seguro
  }
  return { revision: nextRevision, savedAt };
}
