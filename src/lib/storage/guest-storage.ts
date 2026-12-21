"use client";

import type { SamMultiVaultStorage } from "@/types/workspace";

const GUEST_ACTIVE_KEY = "sam_guest_mode_active_v1";
const GUEST_EDITED_KEY = "sam_guest_has_edits_v1";
const GUEST_LS_FALLBACK_KEY = "sam_guest_vaults_fallback_v1";
const GUEST_AI_PREFS_KEY = "sam_guest_ai_prefs_v1";

const IDB_NAME = "sam_guest_storage_v1";
const IDB_STORE = "kv";
const IDB_VAULTS_KEY = "vaults_v2";

export interface GuestAiPrefsStorage {
  preferences: {
    readOnly: boolean;
    answerLength: "SHORT" | "DETAILED";
    voiceReply: boolean;
    blockedVaultIds: string[];
  };
  memories: Array<{ id: string; text: string; createdAt: string }>;
}

export const DEFAULT_GUEST_AI_PREFS: GuestAiPrefsStorage = {
  preferences: {
    readOnly: false,
    answerLength: "SHORT",
    voiceReply: false,
    blockedVaultIds: [],
  },
  memories: [],
};

export function isGuestModeActive(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(GUEST_ACTIVE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setGuestModeActive(active: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (active) {
      window.localStorage.setItem(GUEST_ACTIVE_KEY, "1");
    } else {
      window.localStorage.removeItem(GUEST_ACTIVE_KEY);
    }
  } catch {
    // Ignora
  }
}

export function hasGuestEditsFlag(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(GUEST_EDITED_KEY) === "1";
  } catch {
    return false;
  }
}

function setGuestEditsFlag(edited: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (edited) {
      window.localStorage.setItem(GUEST_EDITED_KEY, "1");
    } else {
      window.localStorage.removeItem(GUEST_EDITED_KEY);
    }
  } catch {
    // Ignora
  }
}

function openGuestDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadGuestVaultStorage(): Promise<SamMultiVaultStorage | null> {
  if (typeof window === "undefined") return null;

  const db = await openGuestDb();
  if (db) {
    const fromIdb = await new Promise<SamMultiVaultStorage | null>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readonly");
        tx.onabort = () => {
          db.close();
          resolve(null);
        };
        const req = tx.objectStore(IDB_STORE).get(IDB_VAULTS_KEY);
        req.onsuccess = () => {
          const val = req.result as SamMultiVaultStorage | undefined;
          db.close();
          resolve(val && val.schemaVersion === 2 ? val : null);
        };
        req.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    });
    if (fromIdb) return fromIdb;
  }

  try {
    const raw = window.localStorage.getItem(GUEST_LS_FALLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SamMultiVaultStorage;
    return parsed && parsed.schemaVersion === 2 ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveGuestVaultStorage(
  storage: SamMultiVaultStorage,
  markEdited = true
): Promise<void> {
  if (typeof window === "undefined") return;

  if (markEdited) {
    setGuestEditsFlag(true);
  }

  // Remove vetores pesados antes de salvar localmente (podem ser recompostos se necessário)
  const compact: SamMultiVaultStorage = {
    ...storage,
    vaultSnapshots: Object.fromEntries(
      Object.entries(storage.vaultSnapshots).map(([id, snap]) => [
        id,
        {
          ...snap,
          ragChunks: (snap.ragChunks ?? []).map((c) => ({ ...c, embedding: [] })),
        },
      ])
    ),
  };

  const db = await openGuestDb();
  if (db) {
    const savedIdb = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(compact, IDB_VAULTS_KEY);
        tx.oncomplete = () => {
          db.close();
          resolve(true);
        };
        tx.onerror = () => {
          db.close();
          resolve(false);
        };
        tx.onabort = () => {
          db.close();
          resolve(false);
        };
      } catch {
        db.close();
        resolve(false);
      }
    });
    if (savedIdb) return;
  }

  try {
    window.localStorage.setItem(GUEST_LS_FALLBACK_KEY, JSON.stringify(compact));
  } catch {
    // Quota cheia
  }
}

export async function clearGuestVaultStorage(): Promise<void> {
  if (typeof window === "undefined") return;
  setGuestEditsFlag(false);
  try {
    window.localStorage.removeItem(GUEST_LS_FALLBACK_KEY);
  } catch {
    // Ignora
  }
  const db = await openGuestDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).delete(IDB_VAULTS_KEY);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  }
}

export interface GuestMigrationSummary {
  vaultCount: number;
  noteCount: number;
  storage: SamMultiVaultStorage;
}

/**
 * Retorna um resumo dos dados locais de convidado caso o usuário realmente tenha
 * criado/editado anotações neste dispositivo (para oferecer migração ao entrar com Google).
 */
export async function getGuestMigrationSummary(): Promise<GuestMigrationSummary | null> {
  const storage = await loadGuestVaultStorage();
  if (!storage || !storage.vaultsMeta?.length) return null;

  let noteCount = 0;
  let hasNonDefaultContent = false;
  for (const snap of Object.values(storage.vaultSnapshots ?? {})) {
    const activeItems = (snap.pages ?? []).filter(
      (p) => !p.isInTrash && p.kind !== "FOLDER"
    );
    noteCount += activeItems.length;
    if (
      activeItems.some((p) => p.id !== "note_boas_vindas") ||
      Object.keys(snap.canvases ?? {}).length > 0 ||
      (snap.databases ?? []).length > 0
    ) {
      hasNonDefaultContent = true;
    }
  }

  if (!hasGuestEditsFlag() && !hasNonDefaultContent) {
    return null;
  }

  return {
    vaultCount: storage.vaultsMeta.length,
    noteCount,
    storage,
  };
}

export function loadGuestAiPreferences(): GuestAiPrefsStorage {
  if (typeof window === "undefined") return DEFAULT_GUEST_AI_PREFS;
  try {
    const raw = window.localStorage.getItem(GUEST_AI_PREFS_KEY);
    if (!raw) return DEFAULT_GUEST_AI_PREFS;
    const parsed = JSON.parse(raw) as Partial<GuestAiPrefsStorage>;
    return {
      preferences: {
        ...DEFAULT_GUEST_AI_PREFS.preferences,
        ...(parsed.preferences ?? {}),
      },
      memories: Array.isArray(parsed.memories) ? parsed.memories : [],
    };
  } catch {
    return DEFAULT_GUEST_AI_PREFS;
  }
}

export function saveGuestAiPreferences(data: GuestAiPrefsStorage): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GUEST_AI_PREFS_KEY, JSON.stringify(data));
  } catch {
    // Ignora
  }
}
