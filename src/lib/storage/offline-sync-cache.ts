"use client";

import type { SamMultiVaultStorage } from "@/types/workspace";

const DB_NAME = "sam_offline_sync_v1";
const STORE_NAME = "cache";

export interface OfflineSyncEntry {
  uid: string;
  storage: SamMultiVaultStorage;
  pendingDirty: boolean;
  baseRevision: number;
  cachedAt: string;
}

function openSyncDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveOfflineSyncCache(
  entry: OfflineSyncEntry
): Promise<void> {
  const db = await openSyncDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(entry, `user:${entry.uid}`);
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

export async function loadOfflineSyncCache(
  uid: string
): Promise<OfflineSyncEntry | null> {
  const db = await openSyncDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      tx.onabort = () => {
        db.close();
        resolve(null);
      };
      const req = tx.objectStore(STORE_NAME).get(`user:${uid}`);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as OfflineSyncEntry | undefined) ?? null);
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
}
