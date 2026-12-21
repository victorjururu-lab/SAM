"use client";

import { useEffect, useState } from "react";
import type { MLCEngineInterface } from "@mlc-ai/web-llm";
import {
  getPageMarkdown,
  type SamAiHistoryTurn,
  type SamAiPayload,
} from "@/lib/ai/context/workspace-context";
import {
  buildSurgicalContextForLocalLlm,
  type ClientRetrievalOutput,
} from "@/lib/ai/rag/client-retrieval";
import { simpleHash } from "@/lib/utils/cn";

export type BrowserLlmTier = "light" | "standard" | "advanced";

export interface BrowserLlmTierMeta {
  id: BrowserLlmTier;
  label: string;
  shortLabel: string;
  modelName: string;
  sizeLabel: string;
  description: string;
  modelIdF16: string;
  modelIdF32: string;
  /** Modelo alternativo otimizado para GPUs mobile (quando o de PC exige buffer > 128MB) */
  mobileModelIdF16?: string;
  mobileModelIdF32?: string;
  maxContextChars: number;
  maxPerPageChars: number;
  mobileMaxContextChars: number;
  mobileMaxPerPageChars: number;
  mobileWarning?: string;
}

export const BROWSER_LLM_TIERS: Record<BrowserLlmTier, BrowserLlmTierMeta> = {
  light: {
    id: "light",
    label: "Leve · Gemma 3 1B (Celular / Rápida)",
    shortLabel: "IA Local · Gemma 3 1B",
    modelName: "Gemma 3 1B",
    sizeLabel: "~650 MB",
    description:
      "Ideal para celulares: roda em segundo plano sem travar, gasta pouca memória (~711 MB VRAM) e fala português natural.",
    modelIdF16: "gemma3-1b-it-q4f16_1-MLC",
    modelIdF32: "Llama-3.2-1B-Instruct-q4f32_1-MLC",
    maxContextChars: 2500,
    maxPerPageChars: 1150,
    mobileMaxContextChars: 1450,
    mobileMaxPerPageChars: 750,
  },
  standard: {
    id: "standard",
    label: "Padrão · Qwen 2.5 3B (PC / Equilibrada)",
    shortLabel: "IA Local · Qwen 2.5 3B",
    modelName: "Qwen 2.5 3B",
    sizeLabel: "~1,8 GB",
    description:
      "Ótimo equilíbrio para computador e celulares fortes: resumos fiéis às notas e português preciso.",
    modelIdF16: "Qwen2.5-3B-Instruct-q4f16_1-MLC",
    modelIdF32: "Qwen2.5-3B-Instruct-q4f32_1-MLC",
    maxContextChars: 3800,
    maxPerPageChars: 1650,
    mobileMaxContextChars: 2000,
    mobileMaxPerPageChars: 1000,
    mobileWarning:
      "No celular, recomendamos usar no Wi-Fi e em aparelhos com 8 GB+ de RAM.",
  },
  advanced: {
    id: "advanced",
    label: "Avançada · Gemma 4 / Qwen 3 4B",
    shortLabel: "IA Local · Avançada",
    modelName: "Gemma 4 / Qwen 3 4B",
    sizeLabel: "~2,5 GB",
    description:
      "Máxima inteligência local: usa Gemma 4 E2B no PC e Qwen 3 4B (compatível com GPU mobile) em celulares potentes.",
    modelIdF16: "gemma-4-E2B-it-q4f16_1-MLC",
    modelIdF32: "gemma-4-E2B-it-q4f32_1-MLC",
    mobileModelIdF16: "Qwen3-4B-q4f16_1-MLC",
    mobileModelIdF32: "Qwen3-4B-q4f32_1-MLC",
    maxContextChars: 4200,
    maxPerPageChars: 1900,
    mobileMaxContextChars: 2200,
    mobileMaxPerPageChars: 1100,
    mobileWarning:
      "No celular usa Qwen 3 4B com janela otimizada (2048 tokens) para caber melhor em aparelhos de 12 GB RAM.",
  },
};

const LEGACY_MODEL_IDS = [
  "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
  "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
  "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
  "Qwen2.5-1.5B-Instruct-q4f32_1-MLC",
];

export interface BrowserLlmPrefs {
  selectedTier: BrowserLlmTier;
  /** Quando true, usa IA Local do navegador mesmo que exista uma chave de nuvem salva */
  preferLocalEngine: boolean;
  /** Se o usuário já ativou o modelo local anteriormente */
  hasActivatedBefore: boolean;
  /** Libera memória GPU automaticamente após 5 min sem uso no chat */
  autoUnloadIdle: boolean;
}

export type BrowserLlmStatus =
  | "idle"
  | "checking"
  | "downloading"
  | "ready"
  | "error"
  | "unsupported";

export interface BrowserLlmRuntimeState {
  status: BrowserLlmStatus;
  hasWebGpu: boolean;
  supportsF16: boolean;
  isMobile: boolean;
  isGenerating: boolean;
  idleUnloaded: boolean;
  loadedTier: BrowserLlmTier | null;
  loadingTier: BrowserLlmTier | null;
  cachedTiers: Record<BrowserLlmTier, boolean>;
  progress: number;
  progressText: string;
  errorMessage: string | null;
  prefs: BrowserLlmPrefs;
}

const PREFS_STORAGE_KEY = "sam_browser_ai_prefs_v1";
const IDLE_UNLOAD_MS = 5 * 60 * 1000;
const LOCAL_CACHE_TTL_MS = 10 * 60 * 1000;
const LOCAL_CACHE_MAX_ENTRIES = 60;

function detectIsMobile(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    window.innerWidth < 768 ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
  );
}

function loadPrefs(isMobile: boolean): BrowserLlmPrefs {
  const fallback: BrowserLlmPrefs = {
    selectedTier: isMobile ? "light" : "standard",
    preferLocalEngine: false,
    hasActivatedBefore: false,
    autoUnloadIdle: true,
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<BrowserLlmPrefs>;
    return {
      selectedTier:
        parsed.selectedTier === "light" ||
        parsed.selectedTier === "standard" ||
        parsed.selectedTier === "advanced"
          ? parsed.selectedTier
          : fallback.selectedTier,
      preferLocalEngine: Boolean(parsed.preferLocalEngine),
      hasActivatedBefore: Boolean(parsed.hasActivatedBefore),
      autoUnloadIdle:
        typeof parsed.autoUnloadIdle === "boolean"
          ? parsed.autoUnloadIdle
          : true,
    };
  } catch {
    return fallback;
  }
}

function savePrefs(prefs: BrowserLlmPrefs) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignora quota cheia
  }
}

function translateWebLlmProgress(rawText: string, progress: number, tier: BrowserLlmTier): string {
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  const tierName = BROWSER_LLM_TIERS[tier].modelName;
  const lower = rawText.toLowerCase();
  if (lower.includes("loading model from cache") || lower.includes("from cache")) {
    return `Carregando ${tierName} do aparelho... ${pct}%`;
  }
  if (lower.includes("fetching param cache") || lower.includes("download")) {
    return `Baixando ${tierName}... ${pct}%`;
  }
  if (lower.includes("finish") || pct >= 100) {
    return `Finalizando ${tierName}...`;
  }
  return `Preparando ${tierName}... ${pct}%`;
}

class SamBrowserLlmManager {
  private engine: MLCEngineInterface | null = null;
  private worker: Worker | null = null;
  private listeners = new Set<() => void>();
  private initializedCapabilities = false;
  private activeLoadToken = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private interruptedByUser = false;
  private replyCache = new Map<string, { ts: number; text: string }>();

  private state: BrowserLlmRuntimeState = {
    status: "idle",
    hasWebGpu: false,
    supportsF16: true,
    isMobile: false,
    isGenerating: false,
    idleUnloaded: false,
    loadedTier: null,
    loadingTier: null,
    cachedTiers: { light: false, standard: false, advanced: false },
    progress: 0,
    progressText: "",
    errorMessage: null,
    prefs: {
      selectedTier: "standard",
      preferLocalEngine: false,
      hasActivatedBefore: false,
      autoUnloadIdle: true,
    },
  };

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): BrowserLlmRuntimeState {
    return this.state;
  }

  private setState(patch: Partial<BrowserLlmRuntimeState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  private getModelIdForTier(tier: BrowserLlmTier): string {
    const meta = BROWSER_LLM_TIERS[tier];
    if (this.state.isMobile) {
      if (this.state.supportsF16 && meta.mobileModelIdF16) return meta.mobileModelIdF16;
      if (!this.state.supportsF16 && meta.mobileModelIdF32) return meta.mobileModelIdF32;
    }
    return this.state.supportsF16 ? meta.modelIdF16 : meta.modelIdF32;
  }

  private terminateWorker() {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignora
      }
      this.worker = null;
    }
  }

  async initCapabilities(): Promise<void> {
    if (typeof window === "undefined") return;
    const isMobile = detectIsMobile();
    const prefs = loadPrefs(isMobile);

    if (this.initializedCapabilities) {
      this.setState({ isMobile, prefs });
      return;
    }
    this.initializedCapabilities = true;

    let hasWebGpu = false;
    let supportsF16 = false;

    try {
      const navGpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<{ features?: Set<string> } | null> } }).gpu;
      if (navGpu) {
        const adapter = await navGpu.requestAdapter();
        if (adapter) {
          hasWebGpu = true;
          supportsF16 = Boolean(adapter.features?.has("shader-f16"));
        }
      }
    } catch {
      hasWebGpu = false;
    }

    this.setState({
      isMobile,
      prefs,
      hasWebGpu,
      supportsF16,
      status: hasWebGpu ? "idle" : "unsupported",
    });

    if (hasWebGpu) {
      await this.refreshCacheStatus();
    }
  }

  async refreshCacheStatus(): Promise<void> {
    if (typeof window === "undefined" || !this.state.hasWebGpu) return;
    try {
      const webllm = await import("@mlc-ai/web-llm");
      const [lightCached, standardCached, advancedCached] = await Promise.all([
        webllm.hasModelInCache(this.getModelIdForTier("light")).catch(() => false),
        webllm.hasModelInCache(this.getModelIdForTier("standard")).catch(() => false),
        webllm.hasModelInCache(this.getModelIdForTier("advanced")).catch(() => false),
      ]);
      this.setState({
        cachedTiers: {
          light: Boolean(lightCached),
          standard: Boolean(standardCached),
          advanced: Boolean(advancedCached),
        },
      });
    } catch {
      // Ignora erro de inspeção de cache
    }
  }

  setPrefs(patch: Partial<BrowserLlmPrefs>) {
    const next: BrowserLlmPrefs = { ...this.state.prefs, ...patch };
    savePrefs(next);
    this.setState({ prefs: next });
    if (!next.autoUnloadIdle) {
      this.clearIdleTimer();
    } else if (this.engine && !this.state.isGenerating) {
      this.scheduleIdleUnload();
    }
  }

  private clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleUnload() {
    this.clearIdleTimer();
    if (!this.state.prefs.autoUnloadIdle || !this.engine) return;
    const engineRef = this.engine;
    const workerRef = this.worker;
    this.idleTimer = setTimeout(async () => {
      if (this.state.isGenerating || this.engine !== engineRef) return;
      try {
        await engineRef.unload().catch(() => {});
      } finally {
        if (this.engine === engineRef) {
          this.engine = null;
          if (this.worker === workerRef) {
            this.terminateWorker();
          }
          this.setState({
            status: this.state.hasWebGpu ? "idle" : "unsupported",
            loadedTier: null,
            loadingTier: null,
            idleUnloaded: true,
            progress: 0,
            progressText: "Memória GPU liberada por inatividade (recarrega rápido do cache).",
          });
        }
      }
    }, IDLE_UNLOAD_MS);
  }

  /** Interrompe imediatamente a geração atual da IA local (botão Parar) */
  stopGeneration() {
    if (!this.state.isGenerating) return;
    this.interruptedByUser = true;
    try {
      this.engine?.interruptGenerate();
    } catch {
      // Ignora caso o motor já tenha finalizado
    }
  }

  private computeVaultFingerprint(payload: SamAiPayload): string {
    let latest = "";
    for (const p of payload.pages) {
      if (p.updatedAt > latest) latest = p.updatedAt;
    }
    const canvasSig = Object.entries(payload.canvases ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([cid, b]) =>
          `${cid}:${(b?.nodes ?? [])
            .map((n) => `${n.id}=${n.title ?? ""}|${n.text ?? ""}|${n.linkedPageId ?? ""}`)
            .join(",")}:${(b?.edges ?? []).length}`
      )
      .join(";");
    const cellsSig = Object.entries(payload.cellValues ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([pid, row]) => `${pid}:${JSON.stringify(row ?? {})}`)
      .join(";");
    return simpleHash(
      `${payload.vaultId}:${payload.pages.length}:${payload.blocks.length}:${payload.ragChunks.length}:${latest}:${canvasSig}:${cellsSig}`
    );
  }

  clearReplyCache() {
    this.replyCache.clear();
  }

  async loadTier(tier: BrowserLlmTier): Promise<boolean> {
    if (typeof window === "undefined") return false;
    if (!this.initializedCapabilities) {
      await this.initCapabilities();
    }
    if (!this.state.hasWebGpu) {
      this.setState({
        status: "unsupported",
        errorMessage:
          "Este navegador/aparelho ainda não suporta aceleração WebGPU para IA local. Você pode usar uma chave gratuita do Google Gemini nas configurações (⚙️).",
      });
      return false;
    }

    if (this.engine && this.state.loadedTier === tier && this.state.status === "ready") {
      return true;
    }

    const myToken = ++this.activeLoadToken;
    this.setPrefs({ selectedTier: tier, hasActivatedBefore: true });
    this.setState({
      status: "downloading",
      loadingTier: tier,
      progress: 0.02,
      progressText: `Iniciando ${BROWSER_LLM_TIERS[tier].label}...`,
      errorMessage: null,
    });

    try {
      if (this.engine) {
        await this.engine.unload().catch(() => {});
        this.engine = null;
      }
      this.terminateWorker();

      const webllm = await import("@mlc-ai/web-llm");
      const modelId = this.getModelIdForTier(tier);
      // Reduz context_window_size apenas nos modelos pesados no celular (Gemma 3 1B já é ultraleve com 711MB)
      const chatOpts =
        this.state.isMobile && tier !== "light"
          ? { context_window_size: 2048 }
          : undefined;

      const engineConfig = {
        initProgressCallback: (report: { progress?: number; text?: string }) => {
          if (myToken !== this.activeLoadToken) return;
          this.setState({
            progress: Math.max(0.02, Math.min(1, report.progress ?? 0)),
            progressText: translateWebLlmProgress(
              report.text ?? "",
              report.progress ?? 0,
              tier
            ),
          });
        },
      };

      // Roda o motor em um Web Worker dedicado (segundo plano) para a tela do celular e do PC NUNCA congelar!
      let engine: MLCEngineInterface;
      let localWorker: Worker | null = null;
      try {
        localWorker = new Worker(
          new URL("./webllm-worker.ts", import.meta.url),
          { type: "module" }
        );
        this.worker = localWorker;
        engine = await webllm.CreateWebWorkerMLCEngine(
          localWorker,
          modelId,
          engineConfig,
          chatOpts
        );
      } catch (workerErr) {
        if (localWorker) {
          try {
            localWorker.terminate();
          } catch {
            // Ignora
          }
          if (this.worker === localWorker) this.worker = null;
        }
        // Se uma carga mais recente assumiu, aborta antes de cair na thread principal!
        if (myToken !== this.activeLoadToken) return false;
        console.warn("[SAM BrowserLLM] Web Worker indisponível, usando fallback direto:", workerErr);
        engine = await webllm.CreateMLCEngine(modelId, engineConfig, chatOpts);
      }

      if (myToken !== this.activeLoadToken) {
        await engine.unload().catch(() => {});
        if (localWorker) {
          try {
            localWorker.terminate();
          } catch {
            // Ignora
          }
          if (this.worker === localWorker) this.worker = null;
        }
        return false;
      }

      this.engine = engine;
      this.setState({
        status: "ready",
        loadedTier: tier,
        loadingTier: null,
        idleUnloaded: false,
        progress: 1,
        progressText: "IA Local pronta no seu aparelho!",
        errorMessage: null,
        cachedTiers: {
          ...this.state.cachedTiers,
          [tier]: true,
        },
      });
      this.scheduleIdleUnload();
      return true;
    } catch (err) {
      if (myToken !== this.activeLoadToken) return false;
      const raw = err instanceof Error ? err.message : String(err);
      const isOom = /memory|oom|allocation|buffer|device lost|gpu/i.test(raw);
      const friendlyMsg =
        tier === "advanced" && (this.state.isMobile || isOom)
          ? "A Versão Avançada (Gemma 4 E2B) precisou de mais memória GPU do que este aparelho liberou. Experimente a Versão Padrão (Qwen 2.5 3B) ou a Leve (Gemma 3 1B)."
          : tier === "standard" && (this.state.isMobile || isOom)
            ? "A Versão Padrão (Qwen 2.5 3B) precisou de mais memória do que este aparelho liberou. Experimente a Versão Leve (Gemma 3 1B) ou conecte uma chave gratuita do Gemini."
            : `Não foi possível carregar a IA local agora (${raw.slice(0, 120)}).`;

      this.setState({
        status: "error",
        loadedTier: null,
        loadingTier: null,
        progress: 0,
        progressText: "",
        errorMessage: friendlyMsg,
      });
      return false;
    }
  }

  /** Indica se a IA Local pode executar agora (já carregada ou modelo em cache no aparelho) */
  canRunLocallyNow(tier?: BrowserLlmTier): boolean {
    if (!this.state.hasWebGpu) return false;
    if (this.state.status === "downloading") return false;
    const target = tier ?? this.state.loadedTier ?? this.state.prefs.selectedTier;
    return (
      this.state.status === "ready" ||
      (this.state.prefs.hasActivatedBefore && Boolean(this.state.cachedTiers[target]))
    );
  }

  /**
   * Pré-aquecimento silencioso da GPU ao abrir o painel do Assistente.
   * Nunca dispara downloads: só acorda modelos que JÁ estão no cache do aparelho.
   */
  warmupIfCached(tier?: BrowserLlmTier): void {
    if (typeof window === "undefined") return;
    if (!this.state.hasWebGpu || this.engine) return;
    if (this.state.status !== "idle") return;
    if (!this.state.prefs.hasActivatedBefore) return;
    const targetTier = tier ?? this.state.prefs.selectedTier;
    if (!this.state.cachedTiers[targetTier]) return;
    void this.loadTier(targetTier);
  }

  async cancelOrUnload(): Promise<void> {
    this.clearIdleTimer();
    this.activeLoadToken += 1;
    this.interruptedByUser = true;
    if (this.engine) {
      await this.engine.unload().catch(() => {});
      this.engine = null;
    }
    this.terminateWorker();
    this.setState({
      status: this.state.hasWebGpu ? "idle" : "unsupported",
      isGenerating: false,
      idleUnloaded: false,
      loadedTier: null,
      loadingTier: null,
      progress: 0,
      progressText: "",
    });
  }

  async clearCachedModels(tier?: BrowserLlmTier): Promise<void> {
    await this.cancelOrUnload();
    try {
      const webllm = await import("@mlc-ai/web-llm");
      const targets: BrowserLlmTier[] = tier
        ? [tier]
        : ["light", "standard", "advanced"];
      for (const t of targets) {
        const meta = BROWSER_LLM_TIERS[t];
        await webllm.deleteModelAllInfoInCache(meta.modelIdF16).catch(() => {});
        await webllm.deleteModelAllInfoInCache(meta.modelIdF32).catch(() => {});
        if (meta.mobileModelIdF16) {
          await webllm.deleteModelAllInfoInCache(meta.mobileModelIdF16).catch(() => {});
        }
        if (meta.mobileModelIdF32) {
          await webllm.deleteModelAllInfoInCache(meta.mobileModelIdF32).catch(() => {});
        }
      }
      if (!tier) {
        for (const oldId of LEGACY_MODEL_IDS) {
          await webllm.deleteModelAllInfoInCache(oldId).catch(() => {});
        }
      }
      if (!tier && typeof caches !== "undefined") {
        const names = await caches.keys();
        await Promise.all(
          names
            .filter((n) => /webllm|mlc|tvm/i.test(n))
            .map((n) => caches.delete(n))
        );
      }
    } catch {
      // Ignora
    }
    this.setPrefs({ hasActivatedBefore: false });
    await this.refreshCacheStatus();
  }

  /**
   * Constrói pares estritamente alternados [user, assistant] sem mensagens vazias,
   * erros antigos ou boas-vindas soltas (evita MessageOrderError no WebLLM).
   */
  private buildSafeAlternatingHistory(
    rawHistory: SamAiHistoryTurn[],
    maxPairs = 2
  ): Array<{ role: "user" | "assistant"; content: string }> {
    const cleaned = rawHistory
      .map((h) => ({
        role: h.role,
        content: (h.content ?? "").trim(),
      }))
      .filter(
        (h) =>
          h.content.length > 0 &&
          !h.content.startsWith("Tive um probleminha de conexão") &&
          !h.content.startsWith("Olá! Sou o **SAM**") &&
          !h.content.startsWith("Olá! Sou o SAM")
      );

    // Monta pares válidos user -> assistant
    const pairs: Array<{ role: "user" | "assistant"; content: string }> = [];
    let expecting: "user" | "assistant" = "user";
    for (const item of cleaned) {
      if (item.role === expecting) {
        pairs.push({
          role: item.role,
          content: item.content.slice(0, 280),
        });
        expecting = expecting === "user" ? "assistant" : "user";
      }
    }

    // Garante que o histórico termine em `assistant` (pois logo depois vem a pergunta `user` atual)
    if (pairs.length > 0 && pairs[pairs.length - 1].role === "user") {
      pairs.pop();
    }

    return pairs.slice(-(maxPairs * 2));
  }

  /**
   * Compacta turnos antigos (além da janela recente) em 1 linha leve para evitar
   * "amnésia" em conversas longas no celular sem estourar o orçamento de tokens.
   */
  private buildOlderHistorySummary(
    rawHistory: SamAiHistoryTurn[],
    keepRecentPairs: number
  ): string {
    const cleaned = rawHistory
      .map((h) => ({ role: h.role, content: (h.content ?? "").trim() }))
      .filter(
        (h) =>
          h.content.length > 0 &&
          !h.content.startsWith("Olá! Sou o") &&
          !h.content.startsWith("Tive um probleminha")
      );
    const keepCount = keepRecentPairs * 2;
    if (cleaned.length <= keepCount) return "";

    const older = cleaned.slice(0, cleaned.length - keepCount).slice(-6);
    const bits = older.map((m) => {
      const cleanOneLine = m.content.replace(/\s+/g, " ").slice(0, 75);
      return `${m.role === "user" ? "U" : "SAM"}: ${cleanOneLine}`;
    });
    return bits.join(" | ").slice(0, 320);
  }

  /**
   * Amostragem balanceada da nota inteira (início + títulos + meio + fim) para que pedidos
   * como "resuma esta nota inteira" não fiquem presos só ao comecinho no celular!
   */
  private buildWholeNoteSampledContext(
    pageTitle: string,
    fullMd: string,
    maxChars: number
  ): string {
    const clean = fullMd.trim();
    if (clean.length <= maxChars) {
      return `### ${pageTitle} (Nota completa)\n${clean}`;
    }

    const lines = clean.split("\n").filter((l) => l.trim().length > 0);
    const headings = lines.filter((l) => /^#{1,4}\s+/.test(l)).slice(0, 12);
    const headingsBlock =
      headings.length > 0 ? `Seções: ${headings.map((h) => h.replace(/^#+\s*/, "")).join(" · ")}\n` : "";

    const remaining = Math.max(400, maxChars - headingsBlock.length - 80);
    const sliceLen = Math.floor(remaining / 3);
    const startPart = clean.slice(0, sliceLen).trim();
    const midPos = Math.max(sliceLen, Math.floor((clean.length - sliceLen) / 2));
    const midPart = clean.slice(midPos, midPos + sliceLen).trim();
    const endPart = clean.slice(Math.max(midPos + sliceLen, clean.length - sliceLen)).trim();

    return `### ${pageTitle} (Visão completa da nota longa)\n${headingsBlock}[Início]\n${startPart}\n\n[Meio]\n${midPart}\n\n[Final]\n${endPart}`;
  }

  /**
   * Geração direta de texto na IA Local (usada pelo Assistente de Escrita Inline `/`
   * e pelo Preenchimento Automático de Coleções, 100% offline/local via WebGPU!).
   */
  async generateDirectText(params: {
    systemPrompt: string;
    userPrompt: string;
    maxTokens?: number;
    temperature?: number;
    onToken?: (partialText: string) => void;
  }): Promise<string> {
    const tier = this.state.loadedTier ?? this.state.prefs.selectedTier;
    if (!this.engine || this.state.status !== "ready") {
      const ok = await this.loadTier(tier);
      if (!ok || !this.engine) {
        throw new Error(this.state.errorMessage || "IA Local indisponível.");
      }
    }

    const loadedTier = this.state.loadedTier ?? tier;
    const activeModelId = this.getModelIdForTier(loadedTier);
    const isQwen3 = /^Qwen3/i.test(activeModelId);
    const stripThink = (raw: string) =>
      raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/<\/?think>/gi, "").trim();

    this.clearIdleTimer();
    this.interruptedByUser = false;
    this.setState({ isGenerating: true });

    try {
      const stream = await this.engine.chat.completions.create({
        messages: [
          { role: "system", content: params.systemPrompt },
          {
            role: "user",
            content: isQwen3 ? `/no_think\n${params.userPrompt}` : params.userPrompt,
          },
        ],
        temperature: params.temperature ?? 0.25,
        top_p: 0.9,
        frequency_penalty: 0.12,
        max_tokens: params.maxTokens ?? (this.state.isMobile ? 320 : 480),
        stream: true,
        ...(isQwen3 ? { extra_body: { enable_thinking: false } } : {}),
      });

      let full = "";
      for await (const chunk of stream) {
        if (this.interruptedByUser) break;
        const delta = chunk.choices?.[0]?.delta?.content ?? "";
        if (delta) {
          full += delta;
          const visible = isQwen3 ? stripThink(full) : full;
          if (visible) params.onToken?.(visible);
        }
      }
      return (isQwen3 ? stripThink(full) : full).trim();
    } finally {
      this.interruptedByUser = false;
      this.setState({ isGenerating: false });
      this.scheduleIdleUnload();
    }
  }

  /**
   * Gera resposta em streaming no navegador com:
   * - Cache local instantâneo (0ms quando nenhuma nota mudou)
   * - System prompt 100% fixo para reaproveitar KV-cache do WebLLM
   * - Contexto cirúrgico pelos trechos exatos ranqueados
   * - Suporte a interrupção imediata (stopGeneration)
   * - Liberação automática da GPU após 5 min sem uso
   */
  async generateGroundedReply(params: {
    question: string;
    payload: SamAiPayload;
    retrieval: ClientRetrievalOutput;
    answerLength: "SHORT" | "DETAILED";
    memories: Array<{ text: string }>;
    hasAttachments?: boolean;
    onToken: (partialText: string) => void;
  }): Promise<{
    text: string;
    engineLabel: string;
    fromCache?: boolean;
    interrupted?: boolean;
  }> {
    const tier = this.state.loadedTier ?? this.state.prefs.selectedTier;
    const activeTier = this.state.loadedTier ?? tier;
    const meta = BROWSER_LLM_TIERS[activeTier];

    // Otimização #6: Cache local instantâneo (0ms, sem acordar a GPU)
    const canUseCache =
      !params.hasAttachments && (params.payload.history?.length ?? 0) <= 2;
    const memoriesSig = params.memories.map((m) => m.text).join("|");
    const pdfSig = (params.payload.ragChunks ?? [])
      .filter((c) => c.id.startsWith("pdf_chunk_"))
      .map((c) => c.id)
      .join(",");
    const historySig = simpleHash(
      (params.payload.history ?? [])
        .slice(-4)
        .map((h) => `${h.role}:${(h.content ?? "").slice(0, 160)}`)
        .join("|")
    );
    const cacheKey = canUseCache
      ? simpleHash(
          `${activeTier}|${params.answerLength}|${params.payload.scopeType}|${params.payload.scopePageId ?? ""}|${params.payload.activePageId ?? ""}|${memoriesSig}|${pdfSig}|${historySig}|${this.computeVaultFingerprint(params.payload)}|${params.question.trim().toLowerCase()}`
        )
      : null;

    if (cacheKey) {
      const hit = this.replyCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < LOCAL_CACHE_TTL_MS) {
        params.onToken(hit.text);
        return {
          text: hit.text,
          engineLabel: `${meta.shortLabel} · Cache`,
          fromCache: true,
        };
      }
    }

    if (!this.engine || this.state.status !== "ready") {
      const ok = await this.loadTier(tier);
      if (!ok || !this.engine) {
        throw new Error(this.state.errorMessage || "IA Local indisponível.");
      }
    }

    const loadedTier = this.state.loadedTier ?? activeTier;
    const loadedMeta = BROWSER_LLM_TIERS[loadedTier];
    const isMobile = this.state.isMobile;
    const activeModelId = this.getModelIdForTier(loadedTier);
    const isQwen3 = /^Qwen3/i.test(activeModelId);

    const stripThinkTags = (raw: string): string =>
      raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/<\/?think>/gi, "").trim();

    const buildMessages = (compact: boolean) => {
      const maxChars = compact
        ? 900
        : isMobile
          ? loadedMeta.mobileMaxContextChars
          : loadedMeta.maxContextChars;
      const maxPerChunk = compact
        ? 450
        : isMobile
          ? loadedMeta.mobileMaxPerPageChars
          : loadedMeta.maxPerPageChars;

      // Detecta pedidos de resumo/análise da nota inteira (cobre início, meio e fim de notas longas!)
      const isWholeNoteAsk =
        Boolean(params.payload.activePageId) &&
        /\b(resum[aoe]|pontos principais|vis[aã]o geral|sintetiz|analis[ae]|o que diz (?:esta|essa) nota|desta nota|nesta nota|nota inteira|ata da reuni[aã]o)\b/i.test(
          params.question
        );

      let surgicalContext = "";
      if (isWholeNoteAsk && params.payload.activePageId) {
        const activePage = params.payload.pages.find(
          (p) => p.id === params.payload.activePageId && !p.isInTrash && p.kind !== "FOLDER"
        );
        if (activePage) {
          const fullMd = getPageMarkdown(params.payload, activePage.id, 24000).trim();
          if (fullMd.length > maxChars) {
            surgicalContext = this.buildWholeNoteSampledContext(
              activePage.title || "Nota aberta",
              fullMd,
              maxChars
            );
          }
        }
      }

      if (!surgicalContext) {
        // Otimização #2 + Compressão por Frase-Chave: recorta janela cirúrgica ao redor da frase exata
        surgicalContext = buildSurgicalContextForLocalLlm({
          payload: params.payload,
          hits: params.retrieval.hits,
          analysis: params.retrieval.analysis,
          question: params.question,
          maxTotalChars: maxChars,
          maxPerChunkChars: maxPerChunk,
        });
      }

      const memoryLine =
        params.memories.length > 0
          ? `\nPreferências: ${params.memories
              .slice(0, 5)
              .map((m) => m.text)
              .join("; ")}.`
          : "";

      const styleRule =
        params.answerLength === "SHORT"
          ? "Responda de forma curta, direta e natural em português do Brasil."
          : "Responda de forma clara e organizada em tópicos, em português do Brasil.";

      // Otimização #1: System Prompt 100% FIXO para o WebLLM reaproveitar o KV-Cache entre perguntas!
      const fixedSystemPrompt = `Você é o SAM, assistente pessoal do Sistema de Anotações e Mapeamento do usuário no cofre "${params.payload.vaultName}".
${styleRule}
Regras:
1. Use EXCLUSIVAMENTE os trechos das anotações, quadros e documentos PDF fornecidos na mensagem do usuário ao responder sobre o conteúdo do cofre.
2. Nunca invente fatos, datas ou nomes. Se não estiver escrito nos trechos, diga: "Não encontrei isso nas suas anotações."
3. Cite o nome da nota ou do PDF e página em negrito (ex: **Minha Nota** ou **Livro.pdf · Pág. 195**).${memoryLine}`;

      const recentPairs = isMobile ? 1 : 2;
      const safeHistory = compact
        ? []
        : this.buildSafeAlternatingHistory(
            params.payload.history ?? [],
            recentPairs
          );
      const olderSummary = compact
        ? ""
        : this.buildOlderHistorySummary(params.payload.history ?? [], recentPairs);

      const safeQuestion =
        params.question.trim().slice(0, compact ? 400 : 1000) ||
        "Resuma minhas anotações principais.";

      const olderHint = olderSummary
        ? `\nCONTEXTO ANTERIOR DA CONVERSA: ${olderSummary}\n`
        : "";
      const groundedUserPrompt = `TRECHOS RELEVANTES DO COFRE:\n${surgicalContext}${olderHint}\nPERGUNTA DO USUÁRIO:\n${safeQuestion}`;

      return [
        { role: "system" as const, content: fixedSystemPrompt },
        ...safeHistory,
        {
          role: "user" as const,
          content: isQwen3 ? `/no_think\n${groundedUserPrompt}` : groundedUserPrompt,
        },
      ];
    };

    const runCompletion = async (compact: boolean): Promise<string> => {
      if (!this.engine) throw new Error("Motor local não inicializado.");

      const messages = buildMessages(compact);
      const maxTokens = compact
        ? 240
        : isMobile
          ? params.answerLength === "SHORT"
            ? 260
            : 420
          : params.answerLength === "SHORT"
            ? 340
            : 540;

      // Ajuste fino de fidelidade: trava temperatura baixa quando há trechos exatos encontrados
      const confidence = params.retrieval.confidence;
      const adaptiveTemp =
        confidence === "HIGH" ? 0.1 : confidence === "MEDIUM" ? 0.16 : 0.24;
      const adaptiveTopP =
        confidence === "HIGH" ? 0.85 : confidence === "MEDIUM" ? 0.9 : 0.92;
      const adaptiveFreqPenalty =
        confidence === "HIGH" ? 0.15 : confidence === "MEDIUM" ? 0.12 : 0.1;

      const stream = await this.engine.chat.completions.create({
        messages,
        temperature: adaptiveTemp,
        top_p: adaptiveTopP,
        frequency_penalty: adaptiveFreqPenalty,
        max_tokens: maxTokens,
        stream: true,
        ...(isQwen3 ? { extra_body: { enable_thinking: false } } : {}),
      });

      let fullText = "";
      for await (const chunk of stream) {
        if (this.interruptedByUser) break;
        const delta = chunk.choices?.[0]?.delta?.content ?? "";
        if (delta) {
          fullText += delta;
          const visible = isQwen3 ? stripThinkTags(fullText) : fullText;
          if (visible) params.onToken(visible);
        }
      }
      return isQwen3 ? stripThinkTags(fullText) : fullText;
    };

    this.clearIdleTimer();
    this.interruptedByUser = false;
    this.setState({ isGenerating: true });

    let fullText = "";
    let wasInterrupted = false;
    try {
      try {
        fullText = await runCompletion(false);
      } catch (firstErr) {
        if (this.interruptedByUser) {
          wasInterrupted = true;
        } else {
          const errMsg =
            firstErr instanceof Error ? firstErr.message : String(firstErr);
          console.warn("[SAM BrowserLLM] 1ª tentativa falhou, recuperando motor:", firstErr);

          if (/disposed|device lost|not loaded|destroyed|terminated/i.test(errMsg)) {
            await this.cancelOrUnload();
            const reloaded = await this.loadTier(loadedTier);
            if (!reloaded || !this.engine) {
              throw new Error(this.state.errorMessage || errMsg);
            }
          }

          fullText = await runCompletion(true);
        }
      }
      wasInterrupted = wasInterrupted || this.interruptedByUser;
    } finally {
      this.interruptedByUser = false;
      this.setState({ isGenerating: false });
      this.scheduleIdleUnload();
    }

    const finalClean =
      fullText.trim() ||
      (wasInterrupted
        ? "_(Geração interrompida.)_"
        : "Não encontrei essa informação nas suas anotações.");

    if (cacheKey && !wasInterrupted && fullText.trim().length > 0) {
      if (this.replyCache.size >= LOCAL_CACHE_MAX_ENTRIES) {
        const oldestKey = this.replyCache.keys().next().value;
        if (oldestKey) this.replyCache.delete(oldestKey);
      }
      this.replyCache.set(cacheKey, { ts: Date.now(), text: finalClean });
    }

    return {
      text: finalClean,
      engineLabel: loadedMeta.shortLabel,
      interrupted: wasInterrupted,
    };
  }
}

export const samBrowserLlm = new SamBrowserLlmManager();

export function useBrowserLlmState(): BrowserLlmRuntimeState {
  const [state, setState] = useState<BrowserLlmRuntimeState>(() =>
    samBrowserLlm.getState()
  );

  useEffect(() => {
    const unsub = samBrowserLlm.subscribe(() => {
      setState(samBrowserLlm.getState());
    });
    samBrowserLlm.initCapabilities();
    return unsub;
  }, []);

  return state;
}
