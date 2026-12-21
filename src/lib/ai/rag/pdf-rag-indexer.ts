"use client";

import type { SamPage, SamRagChunk } from "@/types/workspace";
import { simpleHash } from "@/lib/utils/cn";
import {
  retrieveRelevant,
  type RagChunkLite,
} from "@/lib/ai/rag/retrieval";
import { samLocalEmbeddings } from "@/lib/ai/rag/local-embeddings";
import { normalizeText } from "@/lib/ai/rag/text-analysis";
import {
  getLocalMediaRecord,
  isLocalMediaUrl,
} from "@/lib/storage/local-media-store";
import { getValidGoogleDriveToken } from "@/lib/storage/google-drive-storage";
import { connectGoogleDriveWithPopup } from "@/lib/firebase/client";

const PDF_IDB_NAME = "sam_pdf_rag_index_v1";
const PDF_IDB_STORE = "docs";

const PDFJS_CDN_URL =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER_URL =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

export interface PdfIndexedDocument {
  key: string; // `${workspaceId}::${blockId}`
  workspaceId: string;
  pageId: string;
  blockId: string;
  fileName: string;
  totalPages: number;
  pagesWithText: number;
  chunkCount: number;
  chunks: RagChunkLite[];
  indexedAt: string;
}

export interface PdfIndexMeta {
  fileName: string;
  totalPages: number;
  pagesWithText: number;
  chunkCount: number;
  indexedAt: string;
}

type PdfTextItem = {
  str?: string;
  hasEOL?: boolean;
  width?: number;
  height?: number;
  transform?: number[];
};

type PdfOutlineItem = {
  title?: string;
  dest?: string | unknown[] | null;
  items?: PdfOutlineItem[];
};

type PdfDocHandle = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<{
    getViewport?: (opts: { scale: number }) => { width: number; height: number };
    getTextContent: () => Promise<{
      items: PdfTextItem[];
    }>;
    cleanup?: () => boolean | void;
  }>;
  getOutline?: () => Promise<PdfOutlineItem[] | null>;
  getDestination?: (dest: string) => Promise<unknown[] | null>;
  getPageIndex?: (ref: unknown) => Promise<number>;
  destroy?: () => Promise<void> | void;
};

type PdfJsModule = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (src: {
    data?: Uint8Array;
    url?: string;
    useWorkerFetch?: boolean;
    disableAutoFetch?: boolean;
    disableStream?: boolean;
  }) => {
    promise: Promise<PdfDocHandle>;
  };
};

let cachedPdfJs: PdfJsModule | null = null;
const workspaceDocsCache = new Map<string, PdfIndexedDocument[]>();

function openPdfIndexDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(PDF_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PDF_IDB_STORE)) {
          const store = db.createObjectStore(PDF_IDB_STORE, { keyPath: "key" });
          store.createIndex("workspaceId", "workspaceId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function loadPdfJs(): Promise<PdfJsModule> {
  if (cachedPdfJs) return cachedPdfJs;
  const mod = (await import(
    /* webpackIgnore: true */ PDFJS_CDN_URL
  )) as unknown as PdfJsModule;
  if (mod.GlobalWorkerOptions) {
    mod.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  }
  cachedPdfJs = mod;
  return mod;
}

/** Junta itens ordenados de uma coluna ou página única em linhas limpas */
function joinOrderedItemsToLines(
  items: Array<{ str: string; x: number; y: number; width: number }>
): string[] {
  if (items.length === 0) return [];

  // Ordena de cima para baixo (y decrescente no PDF) e da esquerda para a direita na mesma linha
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(a.y - b.y) > 4.5) return b.y - a.y;
    return a.x - b.x;
  });

  const lines: string[] = [];
  let currentLine = "";
  let lastY = sorted[0].y;
  let lastEndX = sorted[0].x;

  for (const item of sorted) {
    const str = item.str;
    if (Math.abs(item.y - lastY) > 4.5) {
      if (currentLine.trim()) lines.push(currentLine.trim());
      // Parágrafo novo quando o espaço vertical é grande (ex.: > 18pt)
      if (lastY - item.y > 20 && lines.length > 0 && lines[lines.length - 1] !== "") {
        lines.push("");
      }
      currentLine = str;
      lastY = item.y;
      lastEndX = item.x + item.width;
    } else {
      const gap = item.x - lastEndX;
      if (
        currentLine &&
        str &&
        !currentLine.endsWith(" ") &&
        !str.startsWith(" ") &&
        gap > 1.5
      ) {
        currentLine += " ";
      }
      currentLine += str;
      lastEndX = Math.max(lastEndX, item.x + item.width);
    }
  }
  if (currentLine.trim()) lines.push(currentLine.trim());
  return lines;
}

/**
 * Reconstrói texto limpo de uma página PDF:
 * - Detecta automaticamente layouts de 2 colunas (livros de D&D, artigos, revistas) e lê coluna esquerda -> direita!
 * - Junta palavras quebradas com hífen no fim da linha (ex.: "ata-\nque" -> "ataque").
 */
function assemblePageText(
  rawItems: PdfTextItem[],
  pageWidth = 612,
  pageHeight = 792
): string {
  const positioned: Array<{ str: string; x: number; y: number; width: number }> = [];
  for (const it of rawItems) {
    const str = (it.str ?? "").replace(/\u00a0/g, " ");
    if (!str.trim()) continue;
    const x = it.transform?.[4] ?? 0;
    const y = it.transform?.[5] ?? 0;
    const width = typeof it.width === "number" && it.width > 0 ? it.width : str.length * 4.2;
    positioned.push({ str, x, y, width });
  }
  if (positioned.length === 0) return "";

  // Analisa apenas o miolo da página (ignora cabeçalho/rodapé extremos) para detectar 2 colunas
  const midX = pageWidth * 0.5;
  const bodyItems = positioned.filter(
    (p) => p.y > pageHeight * 0.06 && p.y < pageHeight * 0.94
  );

  let leftCount = 0;
  let rightCount = 0;
  let crossingCount = 0;
  for (const p of bodyItems) {
    const endX = p.x + p.width;
    if (p.x < midX * 0.92 && endX > midX * 1.08) {
      crossingCount++;
    } else if (p.x < midX * 0.95) {
      leftCount++;
    } else {
      rightCount++;
    }
  }

  const totalBody = leftCount + rightCount + crossingCount;
  const isTwoColumn =
    totalBody >= 14 &&
    leftCount >= 6 &&
    rightCount >= 6 &&
    crossingCount / totalBody < 0.16;

  let finalLines: string[];
  if (isTwoColumn) {
    // Separa títulos largos no topo, coluna esquerda e coluna direita
    const topBandY = pageHeight * 0.88;
    const topBanner: typeof positioned = [];
    const leftCol: typeof positioned = [];
    const rightCol: typeof positioned = [];

    for (const p of positioned) {
      const spansCenter = p.x < midX * 0.92 && p.x + p.width > midX * 1.08;
      if (spansCenter && p.y >= topBandY) {
        topBanner.push(p);
      } else if (p.x < midX) {
        leftCol.push(p);
      } else {
        rightCol.push(p);
      }
    }

    finalLines = [
      ...joinOrderedItemsToLines(topBanner),
      ...(topBanner.length ? [""] : []),
      ...joinOrderedItemsToLines(leftCol),
      "",
      ...joinOrderedItemsToLines(rightCol),
    ];
  } else {
    finalLines = joinOrderedItemsToLines(positioned);
  }

  return finalLines
    .join("\n")
    // Junta palavras quebradas com hífen no final da linha (português e inglês)
    .replace(/([A-Za-zÀ-ÖØ-öø-ÿ]{2,})-\n([a-zà-öø-ÿ]{2,})/g, "$1$2")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Remove cabeçalhos/rodapés repetidos (ex.: "CHAPTER 9: COMBAT — 195") e números isolados de página */
function stripRepeatedHeadersFooters(
  pages: Array<{ pageNumber: number; text: string }>
): Array<{ pageNumber: number; text: string }> {
  if (pages.length < 5) return pages;

  const normalizeEdge = (line: string) =>
    line
      .replace(/\d+/g, "#")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  const firstFreq = new Map<string, number>();
  const lastFreq = new Map<string, number>();

  for (const p of pages) {
    const lines = p.text.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length < 3) continue;
    const f = normalizeEdge(lines[0]);
    const l = normalizeEdge(lines[lines.length - 1]);
    if (f.length <= 70) firstFreq.set(f, (firstFreq.get(f) ?? 0) + 1);
    if (l.length <= 70) lastFreq.set(l, (lastFreq.get(l) ?? 0) + 1);
  }

  const threshold = Math.max(3, Math.floor(pages.length * 0.35));
  const isBarePageNumber = (line: string) =>
    /^(?:p[áa]g\.?\s*)?\d{1,4}(?:\s*\/\s*\d{1,4})?$/i.test(line.trim());

  return pages.map((p) => {
    const lines = p.text.split("\n");
    if (lines.length < 3) return p;

    let start = 0;
    let end = lines.length;

    while (start < end && !lines[start].trim()) start++;
    if (start < end) {
      const firstTrim = lines[start].trim();
      const firstNorm = normalizeEdge(firstTrim);
      if (isBarePageNumber(firstTrim) || (firstFreq.get(firstNorm) ?? 0) >= threshold) {
        start++;
      }
    }

    while (end > start && !lines[end - 1].trim()) end--;
    if (end > start) {
      const lastTrim = lines[end - 1].trim();
      const lastNorm = normalizeEdge(lastTrim);
      if (isBarePageNumber(lastTrim) || (lastFreq.get(lastNorm) ?? 0) >= threshold) {
        end--;
      }
    }

    return {
      pageNumber: p.pageNumber,
      text: lines.slice(start, end).join("\n").trim(),
    };
  });
}

/** Extrai o Sumário / Títulos de Capítulos do PDF (Outline) mapeando para o número da página */
async function extractPdfOutlineSections(
  pdfDoc: PdfDocHandle
): Promise<Array<{ startPage: number; sectionPath: string }>> {
  if (!pdfDoc.getOutline || !pdfDoc.getPageIndex) return [];
  try {
    const outline = await pdfDoc.getOutline();
    if (!outline || outline.length === 0) return [];

    const rawEntries: Array<{ path: string; dest: string | unknown[] }> = [];
    const walk = (nodes: PdfOutlineItem[], prefix: string, depth: number) => {
      if (depth > 2 || rawEntries.length >= 250) return;
      for (const node of nodes) {
        const cleanTitle = (node.title ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
        const path = prefix && cleanTitle ? `${prefix} › ${cleanTitle}` : cleanTitle || prefix;
        if (path && node.dest) {
          rawEntries.push({ path, dest: node.dest });
        }
        if (node.items?.length) {
          walk(node.items, path, depth + 1);
        }
      }
    };
    walk(outline, "", 0);

    const sections: Array<{ startPage: number; sectionPath: string }> = [];
    for (const entry of rawEntries) {
      try {
        const destArr =
          typeof entry.dest === "string"
            ? await pdfDoc.getDestination?.(entry.dest)
            : entry.dest;
        const pageRef = Array.isArray(destArr) ? destArr[0] : null;
        if (!pageRef) continue;
        const pageIdx = await pdfDoc.getPageIndex(pageRef);
        if (typeof pageIdx === "number" && pageIdx >= 0) {
          sections.push({
            startPage: pageIdx + 1,
            sectionPath: entry.path,
          });
        }
      } catch {
        // Ignora destinos inválidos no sumário
      }
    }

    sections.sort((a, b) => a.startPage - b.startPage);
    return sections;
  } catch {
    return [];
  }
}

function findSectionForPage(
  sections: Array<{ startPage: number; sectionPath: string }>,
  pageNumber: number
): string | null {
  if (sections.length === 0) return null;
  let match: string | null = null;
  for (const s of sections) {
    if (s.startPage <= pageNumber) match = s.sectionPath;
    else break;
  }
  return match;
}

/** Divide texto de uma página em trechos de ~850 caracteres com sobreposição de 120 chars */
function splitPageIntoChunks(
  text: string,
  maxChars = 850,
  overlap = 120
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + maxChars);
    if (end < clean.length) {
      // Tenta quebrar em fim de parágrafo, ponto final ou espaço para não cortar palavras/regras
      const paraBreak = clean.lastIndexOf("\n", end);
      const dotBreak = clean.lastIndexOf(". ", end);
      const spaceBreak = clean.lastIndexOf(" ", end);
      if (paraBreak > start + maxChars * 0.55) end = paraBreak + 1;
      else if (dotBreak > start + maxChars * 0.55) end = dotBreak + 2;
      else if (spaceBreak > start + maxChars * 0.5) end = spaceBreak + 1;
    }
    const piece = clean.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= clean.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks;
}

/**
 * Extrai o texto de todas as páginas de um PDF localmente no navegador sem limite artificial de tamanho:
 * - Para `File`/`Blob`, abre por `ObjectURL` em streaming (evita duplicar 200 MB+ na RAM).
 * - Libera cada página da memória (`page.cleanup()`) imediatamente após ler o texto.
 */
export async function extractPdfPagesText(
  input: File | Blob | ArrayBuffer,
  onProgress?: (currentPage: number, totalPages: number) => void
): Promise<{
  totalPages: number;
  pages: Array<{ pageNumber: number; text: string; sectionPath?: string | null }>;
}> {
  const pdfjs = await loadPdfJs();
  let tempObjectUrl: string | null = null;
  let loadingTask: { promise: Promise<PdfDocHandle> };

  if (input instanceof Blob && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    tempObjectUrl = URL.createObjectURL(input);
    loadingTask = pdfjs.getDocument({
      url: tempObjectUrl,
      disableAutoFetch: true,
      disableStream: false,
    });
  } else {
    const buffer = input instanceof Blob ? await input.arrayBuffer() : input;
    loadingTask = pdfjs.getDocument({
      data: new Uint8Array(buffer),
    });
  }

  let pdfDoc: PdfDocHandle | null = null;
  let totalPages = 0;
  const rawPages: Array<{ pageNumber: number; text: string }> = [];
  let outlineSections: Array<{ startPage: number; sectionPath: string }> = [];

  try {
    pdfDoc = await loadingTask.promise;
    totalPages = pdfDoc.numPages;
    outlineSections = await extractPdfOutlineSections(pdfDoc);

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      try {
        const viewport = page.getViewport?.({ scale: 1 });
        const textContent = await page.getTextContent();
        const text = assemblePageText(
          textContent.items ?? [],
          viewport?.width ?? 612,
          viewport?.height ?? 792
        );
        if (text.length > 0) {
          rawPages.push({ pageNumber: pageNum, text });
        }
      } finally {
        // Libera imediatamente imagens/fontes da página da memória RAM
        try {
          page.cleanup?.();
        } catch {
          /* ignora */
        }
      }

      if (pageNum === 1 || pageNum % 10 === 0 || pageNum === totalPages) {
        onProgress?.(pageNum, totalPages);
        // Cede controle ao navegador para nunca travar a interface em livros gigantes
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  } finally {
    try {
      await pdfDoc?.destroy?.();
    } catch {
      /* ignora */
    }
    if (tempObjectUrl) {
      URL.revokeObjectURL(tempObjectUrl);
    }
  }

  const cleaned = stripRepeatedHeadersFooters(rawPages).map((p) => ({
    ...p,
    sectionPath: findSectionForPage(outlineSections, p.pageNumber),
  }));

  return { totalPages, pages: cleaned };
}

function notifyPdfIndexUpdated(blockId: string) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("sam-pdf-index-updated", { detail: { blockId } })
    );
  }
}

/**
 * Salva páginas já extraídas (por pdf.js ou por OCR local) no IndexedDB `sam_pdf_rag_index_v1`.
 */
export async function indexExtractedPdfPagesForAi(params: {
  workspaceId: string;
  pageId: string;
  blockId: string;
  ancestryPath?: string;
  fileName: string;
  totalPages: number;
  pages: Array<{ pageNumber: number; text: string; sectionPath?: string | null }>;
}): Promise<PdfIndexMeta> {
  const {
    workspaceId,
    pageId,
    blockId,
    ancestryPath = "/",
    fileName,
    totalPages,
    pages,
  } = params;

  const now = new Date().toISOString();
  const chunks: RagChunkLite[] = [];

  for (const p of pages) {
    const pieces = splitPageIntoChunks(p.text, 850, 120);
    pieces.forEach((piece, idx) => {
      const id = `pdf_chunk_${blockId}_p${p.pageNumber}_${idx}`;
      const breadcrumb = p.sectionPath
        ? `${fileName} · ${p.sectionPath} · Pág. ${p.pageNumber}`
        : `${fileName} · Pág. ${p.pageNumber}`;
      chunks.push({
        id,
        workspaceId,
        pageId,
        databaseId: null,
        blockId,
        ancestryPath,
        headingBreadcrumb: breadcrumb,
        content: piece,
        contentHash: simpleHash(`${id}::${piece}`),
        updatedAt: now,
      });
    });
  }

  const key = `${workspaceId}::${blockId}`;
  const doc: PdfIndexedDocument = {
    key,
    workspaceId,
    pageId,
    blockId,
    fileName,
    totalPages,
    pagesWithText: pages.length,
    chunkCount: chunks.length,
    chunks,
    indexedAt: now,
  };

  const db = await openPdfIndexDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(PDF_IDB_STORE, "readwrite");
        tx.objectStore(PDF_IDB_STORE).put(doc);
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

  // Atualiza cache em memória
  const existing = workspaceDocsCache.get(workspaceId) ?? [];
  const nextList = [...existing.filter((d) => d.key !== key), doc];
  workspaceDocsCache.set(workspaceId, nextList);
  notifyPdfIndexUpdated(blockId);

  // Se o usuário já ativou a Busca Semântica Offline (E5 multilíngue), pré-calcula vetores em segundo plano!
  if (chunks.length > 0 && samLocalEmbeddings.isEnabled()) {
    samLocalEmbeddings.precomputeChunksInBackground(
      chunks.map((c) => ({
        id: c.id,
        text: `${c.headingBreadcrumb}: ${c.content}`,
      }))
    );
  }

  return {
    fileName,
    totalPages,
    pagesWithText: pages.length,
    chunkCount: chunks.length,
    indexedAt: now,
  };
}

/**
 * Indexa um PDF completo página por página no IndexedDB dedicado do SAM (`sam_pdf_rag_index_v1`),
 * tornando todas as páginas pesquisáveis tanto pela IA na nuvem quanto pela IA local.
 */
export async function indexPdfFileForAi(params: {
  file: File | Blob | ArrayBuffer;
  workspaceId: string;
  pageId: string;
  blockId: string;
  ancestryPath?: string;
  fileName: string;
  onProgress?: (currentPage: number, totalPages: number) => void;
}): Promise<PdfIndexMeta> {
  const { file, onProgress, ...rest } = params;
  const { totalPages, pages } = await extractPdfPagesText(file, onProgress);
  return indexExtractedPdfPagesForAi({ ...rest, totalPages, pages });
}

function extractGoogleDriveFileId(url: string): string | null {
  const m1 = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (m1?.[1]) return m1[1];
  const m2 = url.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]+)/i);
  if (m2?.[1]) return m2[1];
  return null;
}

/** Carrega um PDF a partir de URL (`sam-local-media://`, Google Drive, Firebase Storage ou link direto) e o indexa para a IA */
export async function indexPdfFromUrlForAi(params: {
  url: string;
  workspaceId: string;
  pageId: string;
  blockId: string;
  ancestryPath?: string;
  fileName: string;
  onProgress?: (currentPage: number, totalPages: number) => void;
}): Promise<PdfIndexMeta> {
  const { url, ...rest } = params;
  let source: Blob | ArrayBuffer;

  const driveId = extractGoogleDriveFileId(url);
  if (isLocalMediaUrl(url)) {
    const rec = await getLocalMediaRecord(url);
    if (!rec?.blob) {
      throw new Error("Arquivo PDF local não encontrado neste aparelho.");
    }
    source = rec.blob;
  } else if (driveId) {
    let token = getValidGoogleDriveToken();
    if (!token) {
      const reauth = await connectGoogleDriveWithPopup();
      if (!reauth.ok || !reauth.accessToken) {
        throw new Error(
          "Conecte ou renove sua permissão do Google Drive em Cofres → Arquivos para indexar este PDF para a IA."
        );
      }
      token = reauth.accessToken;
    }

    const fetchDrivePdf = (accessToken: string) =>
      fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          driveId
        )}?alt=media`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(45000),
        }
      );

    let res = await fetchDrivePdf(token);
    if (res.status === 401) {
      const reauth = await connectGoogleDriveWithPopup();
      if (reauth.ok && reauth.accessToken) {
        res = await fetchDrivePdf(reauth.accessToken);
      }
    }
    if (!res.ok) {
      throw new Error(
        `Não foi possível baixar o PDF do Google Drive (${res.status}). Verifique a conexão em Cofres → Arquivos.`
      );
    }
    source = await res.blob();
  } else {
    if (!/^(https?:\/\/|blob:|\/)/i.test(url)) {
      throw new Error("Endereço de PDF não suportado para leitura automática.");
    }
    const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
    if (!res.ok) {
      throw new Error(
        "Não foi possível baixar o PDF para leitura (verifique se o link permite acesso direto)."
      );
    }
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("text/html")) {
      throw new Error(
        "Este link abriu uma página da web em vez do arquivo PDF direto."
      );
    }
    source = await res.blob();
  }

  return indexPdfFileForAi({ ...rest, file: source });
}

export async function getIndexedPdfDocsForWorkspace(
  workspaceId: string
): Promise<PdfIndexedDocument[]> {
  if (!workspaceId) return [];
  const cached = workspaceDocsCache.get(workspaceId);
  if (cached) return cached;

  const db = await openPdfIndexDb();
  if (!db) return [];

  const docs = await new Promise<PdfIndexedDocument[]>((resolve) => {
    try {
      const tx = db.transaction(PDF_IDB_STORE, "readonly");
      const idx = tx.objectStore(PDF_IDB_STORE).index("workspaceId");
      const req = idx.getAll(workspaceId);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as PdfIndexedDocument[]) ?? []);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });

  workspaceDocsCache.set(workspaceId, docs);
  return docs;
}

export async function getPdfIndexMetaForBlock(
  workspaceId: string,
  blockId: string
): Promise<PdfIndexMeta | null> {
  const docs = await getIndexedPdfDocsForWorkspace(workspaceId);
  const found = docs.find((d) => d.blockId === blockId);
  if (!found) return null;
  return {
    fileName: found.fileName,
    totalPages: found.totalPages,
    pagesWithText: found.pagesWithText,
    chunkCount: found.chunkCount,
    indexedAt: found.indexedAt,
  };
}

export async function removePdfIndexForBlock(
  workspaceId: string,
  blockId: string
): Promise<void> {
  const key = `${workspaceId}::${blockId}`;
  const db = await openPdfIndexDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(PDF_IDB_STORE, "readwrite");
        tx.objectStore(PDF_IDB_STORE).delete(key);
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
  const existing = workspaceDocsCache.get(workspaceId);
  if (existing) {
    workspaceDocsCache.set(
      workspaceId,
      existing.filter((d) => d.key !== key)
    );
  }
}

const BILINGUAL_PDF_GLOSSARY: Array<[RegExp, string]> = [
  [/\bataque(?:s)? de oportunidade\b/i, "opportunity attack"],
  [/\bteste(?:s)? de resistencia\b/i, "saving throw"],
  [/\bteste(?:s)? de pericia\b/i, "ability check skill check"],
  [/\bclasse de armadura\b|\bca\b/i, "armor class ac"],
  [/\bpontos? de vida\b|\bpv\b/i, "hit points hp"],
  [/\bacerto(?:s)? critico(?:s)?\b/i, "critical hit"],
  [/\bvantagem\b/i, "advantage"],
  [/\bdesvantagem\b/i, "disadvantage"],
  [/\biniciativa\b/i, "initiative"],
  [/\bconcentracao\b/i, "concentration"],
  [/\bdescanso curto\b/i, "short rest"],
  [/\bdescanso longo\b/i, "long rest"],
  [/\bacao bonus\b/i, "bonus action"],
  [/\breacao\b/i, "reaction"],
  [/\bagarrar\b|\bagarrado\b/i, "grapple grappled"],
  [/\bderrubar\b|\bcaido\b/i, "shove prone"],
  [/\bcondicoes\b|\bcondicao\b/i, "conditions"],
  [/\bmagia(?:s)?\b|\bfeitic(?:o|os)\b/i, "spell spellcasting"],
  [/\bespaco(?:s)? de magia\b/i, "spell slot"],
  [/\btruque(?:s)?\b/i, "cantrip"],
  [/\britual\b/i, "ritual"],
  [/\bmorte\b.*\bteste\b|\bteste\b.*\bmorte\b/i, "death saving throw"],
  [/\bexaustao\b/i, "exhaustion"],
  [/\bcobertura\b/i, "cover half three-quarters"],
  [/\bfurtividade\b|\besconder\b/i, "stealth hide"],
  [/\bvisao no escuro\b/i, "darkvision"],
  [/\binspiracao\b/i, "inspiration"],
  [/\bmulticlasse\b/i, "multiclassing"],
  [/\btalento(?:s)?\b/i, "feats feat"],
  [/\bcombate\b/i, "combat"],
  [/\bdano\b/i, "damage"],
  [/\bcura\b|\bcurar\b/i, "healing"],
  [/\bmovimento\b|\bdeslocamento\b/i, "movement speed"],
  [/\bregra(?:s)?\b/i, "rules"],
  [/\bcapitulo\b/i, "chapter"],
  [/\btabela\b/i, "table"],
  [/\bresumo\b/i, "summary"],
];

function expandBilingualQueryForPdf(question: string): string | null {
  const norm = normalizeText(question);
  const terms: string[] = [];
  for (const [pattern, en] of BILINGUAL_PDF_GLOSSARY) {
    if (pattern.test(norm)) terms.push(en);
  }
  return terms.length > 0 ? terms.join(" ") : null;
}

/**
 * Busca ultra-rápida (BM25 + radicais PT/EN + sinônimos + semântica local) sobre TODOS os PDFs
 * indexados do cofre (mesmo livros de 400+ páginas) e retorna apenas os `topK` trechos mais relevantes
 * (~10 KB) para enviar com precisão cirúrgica à IA na nuvem ou à IA local!
 */
export async function selectRelevantPdfChunksForQuestion(params: {
  workspaceId: string;
  question: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  pages: SamPage[];
  scopeType?: "WORKSPACE" | "PAGE_SUBTREE" | "DATABASE";
  scopePageId?: string | null;
  topK?: number;
}): Promise<{
  chunks: Array<Omit<SamRagChunk, "embedding">>;
  indexedDocs: Array<{ fileName: string; totalPages: number; pageId: string }>;
}> {
  const docs = await getIndexedPdfDocsForWorkspace(params.workspaceId);
  if (docs.length === 0) return { chunks: [], indexedDocs: [] };

  // Filtra apenas documentos pertencentes a notas/quadros ativos (não na lixeira)
  const activePageIds = new Set(
    params.pages.filter((p) => !p.isInTrash).map((p) => p.id)
  );
  const activeDocs = docs.filter(
    (d) => d.pageId === "__chat_attachment__" || activePageIds.has(d.pageId)
  );
  if (activeDocs.length === 0) return { chunks: [], indexedDocs: [] };

  const allPdfChunks: RagChunkLite[] = [];
  for (const d of activeDocs) {
    for (const c of d.chunks) allPdfChunks.push(c);
  }
  if (allPdfChunks.length === 0) return { chunks: [], indexedDocs: [] };

  // Se houver anexos temporários do chat sem página correspondente, cria página virtual para o motor de busca
  const pagesForRetrieval: SamPage[] = [...params.pages];
  if (activeDocs.some((d) => d.pageId === "__chat_attachment__")) {
    pagesForRetrieval.push({
      id: "__chat_attachment__",
      workspaceId: params.workspaceId,
      teamspaceId: null,
      parentPageId: null,
      parentDatabaseId: null,
      parentItemPageId: null,
      kind: "NOTE",
      ancestryPath: "/",
      sortOrder: "zz",
      title: "Documento PDF Anexado",
      visibility: "PRIVATE",
      ownerId: "system",
      iconType: "LUCIDE",
      iconValue: "file",
      coverType: "NONE",
      coverValue: null,
      coverPositionY: 50,
      fontFamily: "SANS",
      smallText: false,
      fullWidth: false,
      isLocked: false,
      isFavorite: false,
      isTemplate: false,
      showBacklinks: false,
      showTableOfContents: false,
      isInTrash: false,
      createdById: "system",
      lastEditedById: "system",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  const lastUserTurn = [...(params.history ?? [])]
    .reverse()
    .find((m) => m.role === "user")?.content;
  const bilingualHint = expandBilingualQueryForPdf(params.question);
  const extraQueries: string[] = [];
  if (lastUserTurn) {
    extraQueries.push(`${lastUserTurn.slice(0, 120)} ${params.question}`);
  }
  if (bilingualHint) {
    extraQueries.push(`${params.question} ${bilingualHint}`);
  }

  const topK = params.topK ?? 10;
  const scopedChunks = allPdfChunks.filter(
    (c) => c.pageId !== "__chat_attachment__"
  );
  const chatAttachmentChunks = allPdfChunks.filter(
    (c) => c.pageId === "__chat_attachment__"
  );

  const scopedRes =
    scopedChunks.length > 0
      ? retrieveRelevant({
          query: params.question,
          extraQueries: extraQueries.length > 0 ? extraQueries : undefined,
          chunks: scopedChunks,
          pages: pagesForRetrieval,
          scopeType: params.scopeType ?? "WORKSPACE",
          scopePageId: params.scopePageId ?? null,
          topK: Math.max(topK, 12),
          candidatePool: 180,
          maxPerPage: Math.max(8, topK),
        })
      : null;

  // PDFs anexados diretamente no chat SEMPRE ficam visíveis mesmo com escopo "Só esta nota"
  const chatRes =
    chatAttachmentChunks.length > 0
      ? retrieveRelevant({
          query: params.question,
          extraQueries: extraQueries.length > 0 ? extraQueries : undefined,
          chunks: chatAttachmentChunks,
          pages: pagesForRetrieval,
          scopeType: "WORKSPACE",
          scopePageId: null,
          topK: Math.max(topK, 12),
          candidatePool: 180,
          maxPerPage: Math.max(8, topK),
        })
      : null;

  const combinedHits = [
    ...(scopedRes?.hits ?? []),
    ...(chatRes?.hits ?? []),
  ].sort((a, b) => b.score - a.score);

  const res = {
    hits: combinedHits.slice(0, Math.max(topK, 12)),
  };

  // Se Busca Semântica Offline (E5 multilíngue PT ↔ EN) estiver ativa, funde com RRF!
  let orderedChunks: RagChunkLite[] = res.hits
    .filter((h) => h.score >= 0.015)
    .map((h) => h.chunk);

  if (samLocalEmbeddings.isEnabled() && allPdfChunks.length > 0) {
    try {
      const semScores = await samLocalEmbeddings.scoreChunksSemantically(
        params.question,
        allPdfChunks.map((c) => ({
          id: c.id,
          text: `${c.headingBreadcrumb}: ${c.content}`,
        })),
        { maxChunks: 1500, maxNewPerTurn: 20 }
      );

      if (semScores && semScores.size > 0) {
        const chunkById = new Map(allPdfChunks.map((c) => [c.id, c]));
        const rrfK = 40;
        const fused = new Map<string, { chunk: RagChunkLite; rrf: number }>();

        res.hits.forEach((h, rank) => {
          if (h.score < 0.015) return;
          fused.set(h.chunk.id, {
            chunk: h.chunk,
            rrf: 1 / (rrfK + rank + 1),
          });
        });

        const topSem = [...semScores.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 16);

        topSem.forEach(([id, sim], rank) => {
          if (sim < 0.68) return;
          const semRrf = 1.25 / (rrfK + rank + 1);
          const cur = fused.get(id);
          if (cur) {
            cur.rrf += semRrf;
          } else {
            const c = chunkById.get(id);
            if (c) fused.set(id, { chunk: c, rrf: semRrf });
          }
        });

        if (fused.size > 0) {
          orderedChunks = [...fused.values()]
            .sort((a, b) => b.rrf - a.rrf)
            .slice(0, topK)
            .map((e) => e.chunk);
        }
      }
    } catch {
      // Mantém ranking léxico normalmente
    }
  }

  // Inclui também o trecho vizinho seguinte quando um trecho está no meio de uma regra/tabela
  const byId = new Map(allPdfChunks.map((c, idx) => [c.id, idx]));
  const selected = new Map<string, Omit<SamRagChunk, "embedding">>();
  const stripEmb = (c: RagChunkLite): Omit<SamRagChunk, "embedding"> => {
    const { embedding: _emb, ...rest } = c;
    return rest;
  };

  for (const chunk of orderedChunks) {
    selected.set(chunk.id, stripEmb(chunk));
    const idx = byId.get(chunk.id);
    if (idx !== undefined && selected.size < topK + 4) {
      const nextChunk = allPdfChunks[idx + 1];
      if (
        nextChunk &&
        nextChunk.blockId === chunk.blockId &&
        nextChunk.headingBreadcrumb === chunk.headingBreadcrumb
      ) {
        selected.set(nextChunk.id, stripEmb(nextChunk));
      }
    }
  }

  return {
    chunks: Array.from(selected.values()),
    indexedDocs: activeDocs.map((d) => ({
      fileName: d.fileName,
      totalPages: d.totalPages,
      pageId: d.pageId,
    })),
  };
}
