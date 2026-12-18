"use client";

import type { SamPage, SamRagChunk } from "@/types/workspace";
import { simpleHash } from "@/lib/utils/cn";
import {
  retrieveRelevant,
  type RagChunkLite,
} from "@/lib/ai/rag/retrieval";
import {
  getLocalMediaRecord,
  isLocalMediaUrl,
} from "@/lib/storage/local-media-store";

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

type PdfJsModule = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (src: { data: Uint8Array; useWorkerFetch?: boolean }) => {
    promise: Promise<{
      numPages: number;
      getPage: (pageNumber: number) => Promise<{
        getTextContent: () => Promise<{
          items: Array<{
            str?: string;
            hasEOL?: boolean;
            transform?: number[];
          }>;
        }>;
      }>;
      destroy?: () => Promise<void> | void;
    }>;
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

/** Reconstrói texto limpo de uma página PDF preservando quebras de linha e parágrafos */
function assemblePageText(
  items: Array<{ str?: string; hasEOL?: boolean; transform?: number[] }>
): string {
  const lines: string[] = [];
  let currentLine = "";
  let lastY: number | null = null;

  for (const item of items) {
    const str = item.str ?? "";
    const y = item.transform?.[5] ?? null;

    if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
      if (currentLine.trim()) lines.push(currentLine.trim());
      currentLine = str;
    } else {
      if (currentLine && str && !currentLine.endsWith(" ") && !str.startsWith(" ")) {
        currentLine += " ";
      }
      currentLine += str;
    }

    if (item.hasEOL) {
      if (currentLine.trim()) lines.push(currentLine.trim());
      currentLine = "";
      lastY = null;
    } else if (y !== null) {
      lastY = y;
    }
  }
  if (currentLine.trim()) lines.push(currentLine.trim());

  return lines
    .join("\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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
 * Extrai o texto de todas as páginas de um PDF localmente no navegador (suporta livros de 300–500+ páginas).
 */
export async function extractPdfPagesText(
  input: File | ArrayBuffer,
  onProgress?: (currentPage: number, totalPages: number) => void
): Promise<{ totalPages: number; pages: Array<{ pageNumber: number; text: string }> }> {
  const pdfjs = await loadPdfJs();
  const buffer = input instanceof File ? await input.arrayBuffer() : input;
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
  });
  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages;
  const pages: Array<{ pageNumber: number; text: string }> = [];

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const text = assemblePageText(textContent.items ?? []);
      if (text.length > 0) {
        pages.push({ pageNumber: pageNum, text });
      }
      if (pageNum === 1 || pageNum % 10 === 0 || pageNum === totalPages) {
        onProgress?.(pageNum, totalPages);
        // Cede controle ao navegador para nunca travar a interface em livros grandes
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  } finally {
    try {
      await pdfDoc.destroy?.();
    } catch {
      /* ignora */
    }
  }

  return { totalPages, pages };
}

function notifyPdfIndexUpdated(blockId: string) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("sam-pdf-index-updated", { detail: { blockId } })
    );
  }
}

/**
 * Indexa um PDF completo página por página no IndexedDB dedicado do SAM (`sam_pdf_rag_index_v1`),
 * tornando todas as páginas pesquisáveis tanto pela IA na nuvem quanto pela IA local.
 */
export async function indexPdfFileForAi(params: {
  file: File | ArrayBuffer;
  workspaceId: string;
  pageId: string;
  blockId: string;
  ancestryPath?: string;
  fileName: string;
  onProgress?: (currentPage: number, totalPages: number) => void;
}): Promise<PdfIndexMeta> {
  const {
    file,
    workspaceId,
    pageId,
    blockId,
    ancestryPath = "/",
    fileName,
    onProgress,
  } = params;

  const { totalPages, pages } = await extractPdfPagesText(file, onProgress);
  const now = new Date().toISOString();
  const chunks: RagChunkLite[] = [];

  for (const p of pages) {
    const pieces = splitPageIntoChunks(p.text, 850, 120);
    pieces.forEach((piece, idx) => {
      const id = `pdf_chunk_${blockId}_p${p.pageNumber}_${idx}`;
      const breadcrumb = `${fileName} · Pág. ${p.pageNumber}`;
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

  return {
    fileName,
    totalPages,
    pagesWithText: pages.length,
    chunkCount: chunks.length,
    indexedAt: now,
  };
}

/** Carrega um PDF a partir de URL (`sam-local-media://`, Firebase Storage ou local) e o indexa para a IA */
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
  let buffer: ArrayBuffer;

  if (isLocalMediaUrl(url)) {
    const rec = await getLocalMediaRecord(url);
    if (!rec?.blob) {
      throw new Error("Arquivo PDF local não encontrado neste aparelho.");
    }
    buffer = await rec.blob.arrayBuffer();
  } else {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(
        "Não foi possível baixar o PDF para leitura (verifique se o link permite acesso direto)."
      );
    }
    buffer = await res.arrayBuffer();
  }

  return indexPdfFileForAi({ ...rest, file: buffer });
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
  const extraQueries = lastUserTurn
    ? [`${lastUserTurn.slice(0, 120)} ${params.question}`]
    : undefined;

  const res = retrieveRelevant({
    query: params.question,
    extraQueries,
    chunks: allPdfChunks,
    pages: pagesForRetrieval,
    scopeType: params.scopeType ?? "WORKSPACE",
    scopePageId: params.scopePageId ?? null,
    topK: params.topK ?? 10,
    candidatePool: 180,
    maxPerPage: Math.max(8, params.topK ?? 10),
  });

  // Inclui também o trecho vizinho seguinte quando um trecho está no meio de uma regra/tabela
  const byId = new Map(allPdfChunks.map((c, idx) => [c.id, idx]));
  const selected = new Map<string, Omit<SamRagChunk, "embedding">>();
  const stripEmb = (c: RagChunkLite): Omit<SamRagChunk, "embedding"> => {
    const { embedding: _emb, ...rest } = c;
    return rest;
  };

  for (const hit of res.hits) {
    if (hit.score < 0.015) continue;
    selected.set(hit.chunk.id, stripEmb(hit.chunk));
    const idx = byId.get(hit.chunk.id);
    if (idx !== undefined && selected.size < (params.topK ?? 10) + 4) {
      const nextChunk = allPdfChunks[idx + 1];
      if (
        nextChunk &&
        nextChunk.blockId === hit.chunk.blockId &&
        nextChunk.headingBreadcrumb === hit.chunk.headingBreadcrumb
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
