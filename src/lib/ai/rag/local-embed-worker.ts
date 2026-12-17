/// <reference lib="webworker" />

interface TransformersProgressInfo {
  status?: string;
  progress?: number;
  file?: string;
}

interface FeatureExtractorCallable {
  (
    text: string,
    options: { pooling: "mean"; normalize: boolean }
  ): Promise<{ data: Float32Array }>;
  dispose?: () => Promise<void>;
}

interface TransformersModule {
  env: {
    allowLocalModels: boolean;
    useBrowserCache: boolean;
  };
  pipeline: (
    task: "feature-extraction",
    model: string,
    options?: Record<string, unknown>
  ) => Promise<FeatureExtractorCallable>;
}

const TRANSFORMERS_CDN_URL =
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js";
const MODEL_ID = "Xenova/multilingual-e5-small";

let extractor: FeatureExtractorCallable | null = null;
let loadingPromise: Promise<FeatureExtractorCallable> | null = null;

async function loadTransformersRuntime(): Promise<TransformersModule> {
  // Carrega o runtime Transformers.js sob demanda no navegador (sem inchar o build do Next.js com WASMs de 200MB)
  const mod = (await import(
    /* webpackIgnore: true */ TRANSFORMERS_CDN_URL
  )) as TransformersModule;
  mod.env.allowLocalModels = false;
  mod.env.useBrowserCache = true;
  return mod;
}

async function ensureExtractor(): Promise<FeatureExtractorCallable> {
  if (extractor) return extractor;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const { pipeline } = await loadTransformersRuntime();
    const pipe = await pipeline("feature-extraction", MODEL_ID, {
      dtype: "q8",
      device: "wasm",
      progress_callback: (info: TransformersProgressInfo) => {
        if (typeof info.progress === "number") {
          self.postMessage({
            type: "progress",
            progress: Math.max(0, Math.min(1, info.progress / 100)),
            file: info.file ?? "",
            status: info.status ?? "downloading",
          });
        }
      },
    });
    extractor = pipe;
    return pipe;
  })().finally(() => {
    loadingPromise = null;
  });

  return loadingPromise;
}

self.addEventListener("message", async (event: MessageEvent) => {
  const data = event.data as
    | { type: "init"; id: number }
    | { type: "embed"; id: number; texts: string[] }
    | { type: "dispose"; id: number };

  if (!data || typeof data.type !== "string") return;

  try {
    if (data.type === "init") {
      await ensureExtractor();
      self.postMessage({ type: "result", id: data.id, ok: true });
      return;
    }

    if (data.type === "embed") {
      const pipe = await ensureExtractor();
      const vectors: number[][] = [];
      for (const text of data.texts) {
        const out = await pipe(text, { pooling: "mean", normalize: true });
        vectors.push(Array.from(out.data));
      }
      self.postMessage({ type: "result", id: data.id, ok: true, vectors });
      return;
    }

    if (data.type === "dispose") {
      if (extractor && typeof extractor.dispose === "function") {
        await extractor.dispose().catch(() => {});
      }
      extractor = null;
      self.postMessage({ type: "result", id: data.id, ok: true });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({ type: "error", id: data.id, error: message });
  }
});
