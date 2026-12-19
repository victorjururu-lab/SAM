"use client";

import { useEffect, useState } from "react";
import { simpleHash } from "@/lib/utils/cn";

export type LocalEmbedStatus = "idle" | "downloading" | "ready" | "error";

export interface LocalEmbedState {
  enabled: boolean;
  status: LocalEmbedStatus;
  progress: number;
  progressText: string;
  cachedCount: number;
  errorMessage: string | null;
}

const PREFS_KEY = "sam_local_embeddings_prefs_v1";
const IDB_NAME = "sam_semantic_embeddings_v1";
const IDB_STORE = "vectors";
const IDLE_DISPOSE_MS = 5 * 60 * 1000;

interface StoredVectorRecord {
  key: string;
  vector: number[];
  updatedAt: number;
}

function openEmbedDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetMany(keys: string[]): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (keys.length === 0) return out;
  const db = await openEmbedDb();
  if (!db) return out;
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        db.close();
      } catch {
        // Ignora
      }
      resolve(out);
    };
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
      for (const key of keys) {
        const req = store.get(key);
        req.onsuccess = () => {
          const rec = req.result as StoredVectorRecord | undefined;
          if (rec?.vector?.length) out.set(key, rec.vector);
        };
      }
    } catch {
      finish();
    }
  });
}

async function idbPutMany(records: StoredVectorRecord[]): Promise<void> {
  if (records.length === 0) return;
  const db = await openEmbedDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      for (const rec of records) {
        store.put(rec);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function idbClearAll(): Promise<void> {
  const db = await openEmbedDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

function dotProduct(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < len; i++) s += a[i] * b[i];
  return s;
}

class SamLocalEmbeddingsManager {
  private worker: Worker | null = null;
  private reqId = 0;
  private pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  private static readonly MAX_MEMORY_CACHE = 2500;
  private memoryCache = new Map<string, number[]>();

  private setMemoryCache(key: string, vector: number[]) {
    if (this.memoryCache.size >= SamLocalEmbeddingsManager.MAX_MEMORY_CACHE) {
      const drop = Math.floor(SamLocalEmbeddingsManager.MAX_MEMORY_CACHE * 0.25);
      let i = 0;
      for (const k of this.memoryCache.keys()) {
        this.memoryCache.delete(k);
        if (++i >= drop) break;
      }
    }
    this.memoryCache.set(key, vector);
  }
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private loadingInFlight: Promise<boolean> | null = null;
  private listeners = new Set<() => void>();
  private initialized = false;

  private state: LocalEmbedState = {
    enabled: false,
    status: "idle",
    progress: 0,
    progressText: "",
    cachedCount: 0,
    errorMessage: null,
  };

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  getState(): LocalEmbedState {
    return this.state;
  }

  private setState(patch: Partial<LocalEmbedState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  initPrefs() {
    if (typeof window === "undefined" || this.initialized) return;
    this.initialized = true;
    try {
      const raw = window.localStorage.getItem(PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { enabled?: boolean };
        if (parsed.enabled) {
          this.setState({ enabled: true });
        }
      }
    } catch {
      // Ignora
    }
  }

  private saveEnabled(enabled: boolean) {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ enabled }));
    } catch {
      // Ignora
    }
  }

  private clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleDispose() {
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      this.terminateWorkerOnly();
      if (this.state.status === "ready") {
        this.setState({
          status: "idle",
          progressText: "Motor semântico pausado por inatividade (recarrega rápido).",
        });
      }
    }, IDLE_DISPOSE_MS);
  }

  private terminateWorkerOnly() {
    this.clearIdleTimer();
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignora
      }
      this.worker = null;
    }
    this.pending.forEach((p) => p.reject(new Error("Worker encerrado.")));
    this.pending.clear();
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL("./local-embed-worker.ts", import.meta.url), {
      type: "module",
    });
    w.onmessage = (event: MessageEvent) => {
      const msg = event.data as
        | { type: "progress"; progress: number; file?: string }
        | { type: "result"; id: number; ok: boolean; vectors?: number[][] }
        | { type: "error"; id: number; error: string };

      if (msg.type === "progress") {
        const pct = Math.round(msg.progress * 100);
        this.setState({
          progress: Math.max(0.04, msg.progress),
          progressText: `Baixando busca semântica PT-BR... ${pct}%`,
        });
        return;
      }

      if (msg.type === "result") {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          entry.resolve(msg.vectors ?? true);
        }
        return;
      }

      if (msg.type === "error") {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          entry.reject(new Error(msg.error || "Erro nos embeddings locais."));
        }
      }
    };
    w.onerror = (ev) => {
      const msg = ev?.message || "Falha ao carregar o motor semântico offline.";
      this.pending.forEach((p) => p.reject(new Error(msg)));
      this.pending.clear();
      this.terminateWorkerOnly();
    };
    this.worker = w;
    return w;
  }

  private sendWorkerRequest<T>(payload: Record<string, unknown>, timeoutMs = 60000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const w = this.ensureWorker();
      const id = ++this.reqId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Tempo esgotado ao calcular busca semântica local."));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v as T);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      w.postMessage({ ...payload, id });
    });
  }

  async enableAndLoad(): Promise<boolean> {
    if (typeof window === "undefined") return false;
    if (this.loadingInFlight) return this.loadingInFlight;

    this.saveEnabled(true);
    this.setState({
      enabled: true,
      status: "downloading",
      progress: 0.04,
      progressText: "Preparando busca semântica offline...",
      errorMessage: null,
    });

    this.loadingInFlight = (async () => {
      try {
        await this.sendWorkerRequest({ type: "init" }, 180000);
        this.setState({
          status: "ready",
          progress: 1,
          progressText: "Busca semântica PT-BR ativa!",
          errorMessage: null,
        });
        this.scheduleIdleDispose();
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.terminateWorkerOnly();
        this.setState({
          status: "error",
          progress: 0,
          progressText: "",
          errorMessage: `Não consegui iniciar a busca semântica (${msg.slice(0, 100)}).`,
        });
        return false;
      } finally {
        this.loadingInFlight = null;
      }
    })();

    return this.loadingInFlight;
  }

  disable() {
    this.saveEnabled(false);
    this.terminateWorkerOnly();
    this.setState({
      enabled: false,
      status: "idle",
      progress: 0,
      progressText: "",
      errorMessage: null,
    });
  }

  async clearCache(): Promise<void> {
    this.disable();
    this.memoryCache.clear();
    await idbClearAll().catch(() => {});
    if (typeof caches !== "undefined") {
      try {
        const names = await caches.keys();
        await Promise.all(
          names
            .filter((n) => /transformers|huggingface/i.test(n))
            .map((n) => caches.delete(n))
        );
      } catch {
        // Ignora
      }
    }
    this.setState({ cachedCount: 0 });
  }

  isEnabled(): boolean {
    this.initPrefs();
    return this.state.enabled;
  }

  private bgQueueRunning = false;
  private bgQueue: Array<{ id: string; text: string }> = [];

  /**
   * Pré-calcula vetores semânticos (PT ↔ EN) em segundo plano para PDFs longos,
   * em pequenos lotes silenciosos para não travar a interface.
   * Só executa quando o usuário já ativou a Busca Semântica Offline.
   */
  precomputeChunksInBackground(chunks: Array<{ id: string; text: string }>): void {
    this.initPrefs();
    if (!this.state.enabled || chunks.length === 0) return;
    // Limita fila a 1200 trechos por vez para manter uso de memória sob controle
    this.bgQueue.push(...chunks.slice(0, 1200));
    if (this.bgQueueRunning) return;
    this.bgQueueRunning = true;

    void (async () => {
      try {
        if (this.state.status !== "ready") {
          const ok = await this.enableAndLoad();
          if (!ok) {
            this.bgQueue = [];
            return;
          }
        }
        while (this.bgQueue.length > 0 && this.state.enabled) {
          const slice = this.bgQueue.splice(0, 16);
          const keys = slice.map(
            (c) => `${c.id}::${simpleHash(c.text.slice(0, 500))}`
          );
          const uncachedIdx: number[] = [];
          const idbKeys: string[] = [];
          const idbIdx: number[] = [];

          for (let i = 0; i < slice.length; i++) {
            if (!this.memoryCache.has(keys[i])) {
              idbKeys.push(keys[i]);
              idbIdx.push(i);
            }
          }
          if (idbKeys.length > 0) {
            const fromIdb = await idbGetMany(idbKeys);
            for (let j = 0; j < idbKeys.length; j++) {
              const vec = fromIdb.get(idbKeys[j]);
              if (vec) {
                this.setMemoryCache(idbKeys[j], vec);
              } else {
                uncachedIdx.push(idbIdx[j]);
              }
            }
          }

          if (uncachedIdx.length > 0 && this.state.enabled) {
            const texts = uncachedIdx.map(
              (idx) => `passage: ${slice[idx].text.slice(0, 480)}`
            );
            const computed = await this.sendWorkerRequest<number[][]>(
              { type: "embed", texts },
              45000
            );
            const now = Date.now();
            const records: StoredVectorRecord[] = [];
            for (let b = 0; b < uncachedIdx.length; b++) {
              const idx = uncachedIdx[b];
              const vec = computed?.[b];
              if (vec && vec.length > 0) {
                this.setMemoryCache(keys[idx], vec);
                records.push({ key: keys[idx], vector: vec, updatedAt: now });
              }
            }
            if (records.length > 0) {
              await idbPutMany(records).catch(() => {});
              this.setState({ cachedCount: this.memoryCache.size });
            }
          }

          // Pausa gentil entre lotes para manter o celular/PC 100% fluido
          await new Promise((r) => setTimeout(r, 120));
        }
        this.scheduleIdleDispose();
      } catch {
        this.bgQueue = [];
      } finally {
        this.bgQueueRunning = false;
      }
    })();
  }

  /**
   * Calcula similaridade semântica real (cosseno via E5 multilíngue em PT-BR/EN) entre
   * a pergunta e os trechos do cofre ou PDFs, usando cache persistente em IndexedDB.
   * Só executa quando o usuário ativou a Busca Semântica Offline.
   */
  async scoreChunksSemantically(
    query: string,
    chunks: Array<{ id: string; text: string }>,
    options?: { maxChunks?: number; maxNewPerTurn?: number }
  ): Promise<Map<string, number> | null> {
    this.initPrefs();
    if (!this.state.enabled || chunks.length === 0) return null;

    if (this.state.status !== "ready") {
      const ok = await this.enableAndLoad();
      if (!ok) return null;
    }

    try {
      const maxChunks = options?.maxChunks ?? 1500;
      const capped = chunks.slice(0, maxChunks);
      const keys = capped.map((c) => `${c.id}::${simpleHash(c.text.slice(0, 500))}`);

      // 1) Busca primeiro na RAM e depois no IndexedDB
      const missingIndices: number[] = [];
      const vectorsByIdx: Array<number[] | undefined> = new Array(capped.length);
      const idbLookupKeys: string[] = [];
      const idbLookupIdx: number[] = [];

      for (let i = 0; i < capped.length; i++) {
        const inMem = this.memoryCache.get(keys[i]);
        if (inMem) {
          vectorsByIdx[i] = inMem;
        } else {
          idbLookupKeys.push(keys[i]);
          idbLookupIdx.push(i);
        }
      }

      if (idbLookupKeys.length > 0) {
        const fromIdb = await idbGetMany(idbLookupKeys);
        for (let j = 0; j < idbLookupKeys.length; j++) {
          const k = idbLookupKeys[j];
          const idx = idbLookupIdx[j];
          const vec = fromIdb.get(k);
          if (vec) {
            this.setMemoryCache(k, vec);
            vectorsByIdx[idx] = vec;
          } else {
            missingIndices.push(idx);
          }
        }
      }

      // 2) Calcula em lote no Web Worker a pergunta + apenas os trechos ainda não indexados
      const toEmbedTexts: string[] = [`query: ${query.trim().slice(0, 350)}`];
      const maxNewPerTurn = options?.maxNewPerTurn ?? 24;
      const batchMissing = missingIndices.slice(0, maxNewPerTurn);
      for (const idx of batchMissing) {
        toEmbedTexts.push(`passage: ${capped[idx].text.slice(0, 480)}`);
      }

      const computed = await this.sendWorkerRequest<number[][]>(
        { type: "embed", texts: toEmbedTexts },
        25000
      );
      if (!Array.isArray(computed) || computed.length === 0) return null;

      const queryVec = computed[0];
      const newRecords: StoredVectorRecord[] = [];
      const now = Date.now();

      for (let b = 0; b < batchMissing.length; b++) {
        const idx = batchMissing[b];
        const vec = computed[b + 1];
        if (vec && vec.length > 0) {
          vectorsByIdx[idx] = vec;
          this.setMemoryCache(keys[idx], vec);
          newRecords.push({ key: keys[idx], vector: vec, updatedAt: now });
        }
      }

      if (newRecords.length > 0) {
        await idbPutMany(newRecords).catch(() => {});
      }

      if (this.memoryCache.size > 2400) {
        const excess = this.memoryCache.size - 1900;
        let dropped = 0;
        for (const k of this.memoryCache.keys()) {
          this.memoryCache.delete(k);
          if (++dropped >= excess) break;
        }
      }
      this.setState({ cachedCount: this.memoryCache.size });
      this.scheduleIdleDispose();

      const scores = new Map<string, number>();
      for (let i = 0; i < capped.length; i++) {
        const vec = vectorsByIdx[i];
        if (!vec) continue;
        const sim = dotProduct(queryVec, vec);
        if (sim > 0.25) {
          scores.set(capped[i].id, sim);
        }
      }
      return scores;
    } catch (err) {
      console.warn("[SAM LocalEmbeddings] Fallback para busca léxica:", err);
      return null;
    }
  }
}

export const samLocalEmbeddings = new SamLocalEmbeddingsManager();

export function useLocalEmbeddingsState(): LocalEmbedState {
  const [state, setState] = useState<LocalEmbedState>(() =>
    samLocalEmbeddings.getState()
  );

  useEffect(() => {
    const unsub = samLocalEmbeddings.subscribe(() => {
      setState(samLocalEmbeddings.getState());
    });
    samLocalEmbeddings.initPrefs();
    return unsub;
  }, []);

  return state;
}
