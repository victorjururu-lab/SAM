/// <reference lib="webworker" />

import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

// Executa 100% no navegador (cache local do navegador, sem acessar disco local)
env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_ID = "Xenova/multilingual-e5-small";

let extractor: FeatureExtractionPipeline | null = null;
let loadingPromise: Promise<FeatureExtractionPipeline> | null = null;

async function ensureExtractor(): Promise<FeatureExtractionPipeline> {
  if (extractor) return extractor;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const pipe = await pipeline("feature-extraction", MODEL_ID, {
      dtype: "q8",
      device: "wasm",
      progress_callback: (info: {
        status?: string;
        progress?: number;
        file?: string;
      }) => {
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
        vectors.push(Array.from(out.data as Float32Array));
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
