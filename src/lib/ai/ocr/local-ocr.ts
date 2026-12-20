"use client";

const TESSERACT_CDN_URL =
  "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js";
const PDFJS_CDN_URL =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER_URL =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

type TesseractWorker = {
  recognize: (
    image: File | Blob | HTMLCanvasElement | string
  ) => Promise<{ data?: { text?: string } }>;
  terminate?: () => Promise<void>;
};

type TesseractModule = {
  createWorker: (
    langs: string,
    oem?: number,
    options?: {
      logger?: (m: { status?: string; progress?: number }) => void;
    }
  ) => Promise<TesseractWorker>;
};

type PdfJsRenderModule = {
  GlobalWorkerOptions?: { workerSrc: string };
  getDocument: (src: {
    data?: Uint8Array;
    url?: string;
    disableAutoFetch?: boolean;
    disableStream?: boolean;
  }) => {
    promise: Promise<{
      numPages: number;
      getPage: (n: number) => Promise<{
        getViewport: (opts: { scale: number }) => { width: number; height: number };
        render: (opts: {
          canvasContext: CanvasRenderingContext2D;
          viewport: { width: number; height: number };
        }) => { promise: Promise<void> };
        cleanup?: () => boolean | void;
      }>;
      destroy?: () => Promise<void> | void;
    }>;
  };
};

let cachedTesseract: TesseractModule | null = null;

async function loadTesseract(): Promise<TesseractModule> {
  if (cachedTesseract) return cachedTesseract;
  const mod = (await import(
    /* webpackIgnore: true */ TESSERACT_CDN_URL
  )) as unknown as Partial<TesseractModule> & { default?: Partial<TesseractModule> };
  const resolved = typeof mod.createWorker === "function" ? mod : mod.default;
  if (!resolved || typeof resolved.createWorker !== "function") {
    throw new Error("Não foi possível carregar o motor de OCR local.");
  }
  cachedTesseract = resolved as TesseractModule;
  return cachedTesseract;
}

function cleanOcrText(raw: string): string {
  return raw
    .replace(/\r/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Extrai texto de fotos (caderno, lousa, página de livro, recibo, print) 100% no aparelho
 * usando Tesseract.js (PT + EN) carregado sob demanda (0 KB no bundle inicial).
 */
export async function extractTextFromImageOffline(
  file: File | Blob,
  onProgress?: (pct: number) => void
): Promise<string> {
  const tesseract = await loadTesseract();
  let worker: TesseractWorker | null = null;
  try {
    worker = await tesseract.createWorker("por+eng", 1, {
      logger: (m) => {
        if (m.status === "recognizing text" && typeof m.progress === "number") {
          onProgress?.(Math.round(m.progress * 100));
        }
      },
    });
    const result = await worker.recognize(file);
    return cleanOcrText(result?.data?.text ?? "");
  } finally {
    await worker?.terminate?.().catch(() => {});
  }
}

/**
 * Executa OCR página por página em PDFs escaneados (que só contêm imagens, sem texto selecionável)
 * 100% no navegador, renderizando cada página em canvas e extraindo texto em PT + EN.
 */
export async function extractTextFromScannedPdfOffline(
  file: File,
  opts?: {
    maxPages?: number;
    onProgress?: (currentPage: number, totalToRead: number) => void;
  }
): Promise<{
  totalPages: number;
  pages: Array<{ pageNumber: number; text: string }>;
}> {
  const maxPages = opts?.maxPages ?? 10;
  const pdfjs = (await import(
    /* webpackIgnore: true */ PDFJS_CDN_URL
  )) as unknown as PdfJsRenderModule;
  if (pdfjs.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  }

  const tempUrl = URL.createObjectURL(file);
  let pdfDoc: Awaited<ReturnType<PdfJsRenderModule["getDocument"]>["promise"]> | null = null;
  let worker: TesseractWorker | null = null;
  let totalPages = 0;
  const pages: Array<{ pageNumber: number; text: string }> = [];

  try {
    pdfDoc = await pdfjs.getDocument({
      url: tempUrl,
      disableAutoFetch: true,
      disableStream: false,
    }).promise;
    totalPages = pdfDoc.numPages;
    const limit = Math.min(totalPages, maxPages);

    const tesseract = await loadTesseract();
    worker = await tesseract.createWorker("por+eng", 1);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D indisponível para OCR.");

    for (let pageNum = 1; pageNum <= limit; pageNum++) {
      opts?.onProgress?.(pageNum, limit);
      const page = await pdfDoc.getPage(pageNum);
      try {
        const viewport = page.getViewport({ scale: 1.5 });
        canvas.width = Math.min(2200, Math.round(viewport.width));
        canvas.height = Math.min(3000, Math.round(viewport.height));

        await page.render({ canvasContext: ctx, viewport }).promise;
        const res = await worker.recognize(canvas);
        const text = cleanOcrText(res?.data?.text ?? "");
        if (text.length > 0) {
          pages.push({ pageNumber: pageNum, text });
        }
      } finally {
        try {
          page.cleanup?.();
        } catch {
          /* ignora */
        }
      }
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    await worker?.terminate?.().catch(() => {});
    try {
      await pdfDoc?.destroy?.();
    } catch {
      /* ignora */
    }
    URL.revokeObjectURL(tempUrl);
  }

  return { totalPages, pages };
}
