import type {
  SamAiCitationItem,
  SamBlock,
  SamCanvasBoardData,
  SamCellValue,
  SamDatabase,
  SamDatabaseProperty,
  SamGlossaryData,
  SamPage,
  SamRagChunk,
  SamSyncedContainer,
} from "@/types/workspace";
import { generateId, simpleHash, stripHtmlToText } from "@/lib/utils/cn";
import { compareSortOrder } from "@/lib/utils/fractional";

const PORTUGUESE_STOPWORDS = new Set([
  "de", "da", "do", "das", "dos", "a", "o", "as", "os", "e", "em", "no", "na",
  "nos", "nas", "um", "uma", "para", "por", "com", "sem", "que", "se", "ao",
  "aos", "como", "mais", "mas", "foi", "ser", "sao", "esta", "este", "isso",
  "qual", "quais", "sobre", "entre", "pelo", "pela", "seu", "sua", "seus",
  "me", "meu", "minha", "meus", "minhas", "tem", "tenho", "onde", "quando",
]);

export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s#-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeForSearch(text: string): string[] {
  return normalizeSearchText(text)
    .replace(/#/g, "")
    .split(" ")
    .filter((t) => t.length >= 2 && !PORTUGUESE_STOPWORDS.has(t));
}

export function computeDeterministicEmbedding(
  text: string,
  dims = 128
): number[] {
  const vec = new Array<number>(dims).fill(0);
  const tokens = tokenizeForSearch(text);

  for (const tok of tokens) {
    const stem = tok.length > 5 ? tok.slice(0, -2) : tok;
    const features = [tok, `st:${stem}`];
    for (let i = 0; i <= tok.length - 3; i++) {
      features.push(`ng:${tok.slice(i, i + 3)}`);
    }
    for (const feat of features) {
      let h = 2166136261;
      for (let c = 0; c < feat.length; c++) {
        h ^= feat.charCodeAt(c);
        h = Math.imul(h, 16777619);
      }
      const idx = Math.abs(h) % dims;
      const sign = (h & 1) === 0 ? 1 : -1;
      vec[idx] += sign * (feat === tok ? 2.0 : 0.75);
    }
  }

  let norm = 0;
  for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < dims; i++) vec[i] = Number((vec[i] / norm).toFixed(5));
  return vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length) return 0;
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Indexa semanticamente uma nota, pasta, quadro Canvas ou item de coleção,
 * incluindo seus Apelidos (Aliases), Tags (#tag) e seções H1–H6.
 */
export function buildSemanticChunksForPage(params: {
  page: SamPage;
  pageBlocks: SamBlock[];
  syncedContainers: SamSyncedContainer[];
  databases: SamDatabase[];
  properties: SamDatabaseProperty[];
  rowCells?: Record<string, SamCellValue>;
  canvasData?: SamCanvasBoardData;
  glossaryData?: SamGlossaryData;
  existingChunks?: SamRagChunk[];
}): SamRagChunk[] {
  const {
    page,
    pageBlocks,
    syncedContainers,
    databases,
    properties,
    rowCells,
    canvasData,
    glossaryData,
    existingChunks = [],
  } = params;

  if (page.isInTrash || page.kind === "FOLDER") return [];

  const existingByHash = new Map(existingChunks.map((c) => [c.contentHash, c]));
  const now = new Date().toISOString();
  const chunks: SamRagChunk[] = [];

  const aliasHeader =
    page.aliases && page.aliases.length > 0
      ? ` (também conhecida como: ${page.aliases.join(", ")})`
      : "";
  const tagsHeader =
    page.tags && page.tags.length > 0
      ? ` [Tags: ${page.tags.map((t) => `#${t}`).join(" ")}]`
      : "";
  const pageHeaderLabel = `${page.title}${aliasHeader}${tagsHeader}`;

  // 1. Se for Quadro Branco (Canvas), indexa os cartões de texto e conexões
  if (page.kind === "CANVAS" && canvasData && canvasData.nodes.length > 0) {
    const cardsSummary = canvasData.nodes
      .map((n) => [n.title, n.text, n.url].filter(Boolean).join(": "))
      .filter(Boolean)
      .join(" | ");
    if (cardsSummary) {
      const content = `Quadro Branco "${page.title}": ${cardsSummary}`;
      const hash = simpleHash(`${page.id}::canvas::${content}`);
      const reused = existingByHash.get(hash);
      chunks.push({
        id: reused?.id ?? generateId("chk"),
        workspaceId: page.workspaceId,
        pageId: page.id,
        databaseId: null,
        blockId: null,
        ancestryPath: page.ancestryPath,
        headingBreadcrumb: pageHeaderLabel,
        content,
        contentHash: hash,
        embedding:
          reused?.embedding ??
          computeDeterministicEmbedding(`${pageHeaderLabel} ${content}`),
        updatedAt: now,
      });
    }
  }

  // 1b. Se for Glossário, indexa cada termo com sua definição, categoria e variações
  if (page.kind === "GLOSSARY" && glossaryData && glossaryData.entries.length > 0) {
    for (const entry of glossaryData.entries) {
      const aliasPart =
        entry.aliases && entry.aliases.length > 0
          ? ` (variações: ${entry.aliases.join(", ")})`
          : "";
      const catPart = entry.category ? ` [${entry.category}]` : "";
      const content = `Glossário "${page.title}" — ${entry.term}${aliasPart}${catPart}: ${entry.definition}`;
      const hash = simpleHash(`${page.id}::glossary::${entry.id}::${content}`);
      const reused = existingByHash.get(hash);
      chunks.push({
        id: reused?.id ?? generateId("chk"),
        workspaceId: page.workspaceId,
        pageId: page.id,
        databaseId: null,
        blockId: null,
        ancestryPath: page.ancestryPath,
        headingBreadcrumb: `${pageHeaderLabel} › ${entry.term}`,
        content,
        contentHash: hash,
        embedding:
          reused?.embedding ??
          computeDeterministicEmbedding(`${page.title} ${entry.term} ${aliasPart} ${entry.category ?? ""} ${entry.definition}`),
        updatedAt: now,
      });
    }
  }

  // 2. Se for item de uma Coleção/Tabela, indexa seus campos
  if (page.parentDatabaseId) {
    const db = databases.find((d) => d.id === page.parentDatabaseId);
    const dbProps = properties
      .filter((p) => p.databaseId === page.parentDatabaseId)
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));

    const propSummaryLines: string[] = [`Item: ${pageHeaderLabel}`];
    for (const prop of dbProps) {
      if (prop.type === "TITLE") continue;
      const cell = rowCells?.[prop.id];
      if (!cell) continue;
      let formatted = "";
      if (
        prop.type === "NUMBER" &&
        cell.number !== null &&
        cell.number !== undefined
      ) {
        formatted = String(cell.number);
      } else if (prop.type === "CHECKBOX") {
        formatted = cell.boolean ? "Concluído" : "Pendente";
      } else if (prop.type === "DATE" && cell.dateStart) {
        formatted = cell.dateEnd
          ? `${cell.dateStart} até ${cell.dateEnd}`
          : cell.dateStart;
      } else if (
        (prop.type === "SELECT" || prop.type === "STATUS") &&
        cell.optionId
      ) {
        formatted = prop.options.find((o) => o.id === cell.optionId)?.name ?? "";
      } else if (prop.type === "MULTI_SELECT" && cell.optionIds?.length) {
        formatted = cell.optionIds
          .map((id) => prop.options.find((o) => o.id === id)?.name)
          .filter(Boolean)
          .join(", ");
      } else if (cell.text) {
        formatted = cell.text;
      }
      if (formatted) {
        propSummaryLines.push(`${prop.name}: ${formatted}`);
      }
    }

    const content = propSummaryLines.join(" | ");
    const breadcrumb = db ? `${db.name} > ${pageHeaderLabel}` : pageHeaderLabel;
    const hash = simpleHash(`${page.id}::props::${breadcrumb}::${content}`);
    const reused = existingByHash.get(hash);

    chunks.push({
      id: reused?.id ?? generateId("chk"),
      workspaceId: page.workspaceId,
      pageId: page.id,
      databaseId: page.parentDatabaseId,
      blockId: null,
      ancestryPath: page.ancestryPath,
      headingBreadcrumb: breadcrumb,
      content,
      contentHash: hash,
      embedding:
        reused?.embedding ??
        computeDeterministicEmbedding(`${breadcrumb} ${content}`),
      updatedAt: now,
    });
  }

  // 3. Blocos da nota agrupados por hierarquia de títulos (H1–H6)
  const orderedAll = [...pageBlocks].sort((a, b) =>
    compareSortOrder(a.sortOrder, b.sortOrder)
  );
  const childrenMap = new Map<string | null, SamBlock[]>();
  for (const blk of orderedAll) {
    const key = blk.parentBlockId ?? null;
    const list = childrenMap.get(key) ?? [];
    list.push(blk);
    childrenMap.set(key, list);
  }

  const visited = new Set<string>();
  const flattenBlocks = (parentId: string | null): SamBlock[] => {
    const list = childrenMap.get(parentId) ?? [];
    const acc: SamBlock[] = [];
    for (const b of list) {
      if (visited.has(b.id)) continue;
      visited.add(b.id);
      acc.push(b);
      acc.push(...flattenBlocks(b.id));
    }
    return acc;
  };

  const flatBlocks = flattenBlocks(null);
  for (const b of orderedAll) {
    if (!visited.has(b.id)) flatBlocks.push(b);
  }
  let currentSection = "";

  for (const blk of flatBlocks) {
    if (
      blk.type === "DIVIDER" ||
      blk.type === "COLUMN_LIST" ||
      blk.type === "COLUMN" ||
      blk.type === "TABLE_OF_CONTENTS"
    ) {
      continue;
    }

    let text = blk.plainText || stripHtmlToText(blk.html);

    if (
      (blk.type === "SYNCED_BLOCK_SOURCE" ||
        blk.type === "SYNCED_BLOCK_REFERENCE") &&
      blk.syncedContainerId
    ) {
      const container = syncedContainers.find(
        (sc) => sc.id === blk.syncedContainerId
      );
      if (container) {
        text = container.items.map((i) => i.plainText).join(" ");
      }
    } else if (blk.type === "SIMPLE_TABLE" && blk.props.tableRows) {
      text = blk.props.tableRows.map((r) => r.join(" | ")).join(" ; ");
    } else if (blk.type === "WEB_BOOKMARK") {
      text = `${blk.props.bookmarkTitle ?? ""} ${blk.props.bookmarkDescription ?? ""} ${blk.props.url ?? ""}`.trim();
    } else if (blk.type === "PDF_EMBED" || blk.type === "FILE_ATTACHMENT") {
      text = `Documento anexado: ${blk.props.fileName ?? blk.props.caption ?? blk.props.url ?? ""}`.trim();
    }

    if (!text.trim()) continue;

    if (blk.type.startsWith("HEADING_") || blk.type.startsWith("TOGGLE_HEADING_")) {
      currentSection = text;
    }

    const breadcrumb = currentSection
      ? `${pageHeaderLabel} > ${currentSection}`
      : pageHeaderLabel;
    const hash = simpleHash(`${blk.id}::${breadcrumb}::${text}`);
    const reused = existingByHash.get(hash);

    chunks.push({
      id: reused?.id ?? generateId("chk"),
      workspaceId: page.workspaceId,
      pageId: page.id,
      databaseId: page.parentDatabaseId,
      blockId: blk.id,
      ancestryPath: page.ancestryPath,
      headingBreadcrumb: breadcrumb,
      content: text,
      contentHash: hash,
      embedding:
        reused?.embedding ??
        computeDeterministicEmbedding(`${breadcrumb} ${text}`),
      updatedAt: now,
    });
  }

  if (chunks.length === 0 && page.title.trim()) {
    const content = `Nota: ${pageHeaderLabel}`;
    const hash = simpleHash(`${page.id}::title_only::${content}`);
    chunks.push({
      id: generateId("chk"),
      workspaceId: page.workspaceId,
      pageId: page.id,
      databaseId: page.parentDatabaseId,
      blockId: null,
      ancestryPath: page.ancestryPath,
      headingBreadcrumb: pageHeaderLabel,
      content,
      contentHash: hash,
      embedding: computeDeterministicEmbedding(content),
      updatedAt: now,
    });
  }

  return chunks;
}

export function runHybridRagSearch(params: {
  query: string;
  chunks: SamRagChunk[];
  pages: SamPage[];
  scopeType: "WORKSPACE" | "PAGE_SUBTREE" | "DATABASE";
  scopePageId?: string | null;
  scopeDatabaseId?: string | null;
  queryEmbedding?: number[];
  topK?: number;
}): Array<{
  chunk: SamRagChunk;
  page: SamPage;
  semanticScore: number;
  lexicalScore: number;
  hybridScore: number;
}> {
  const {
    query,
    chunks,
    pages,
    scopeType,
    scopePageId,
    scopeDatabaseId,
    topK = 8,
  } = params;

  const activePagesMap = new Map(
    pages.filter((p) => !p.isInTrash).map((p) => [p.id, p])
  );
  const scopeRootPage = scopePageId
    ? activePagesMap.get(scopePageId)
    : undefined;
  const subtreePrefix = scopeRootPage
    ? `${scopeRootPage.ancestryPath}${scopeRootPage.id}/`
    : null;

  const scopedChunks = chunks.filter((c) => {
    const p = activePagesMap.get(c.pageId);
    if (!p) return false;
    if (scopeType === "WORKSPACE") return true;
    if (scopeType === "PAGE_SUBTREE") {
      if (!scopePageId) return true;
      return (
        c.pageId === scopePageId ||
        (subtreePrefix !== null && c.ancestryPath.startsWith(subtreePrefix))
      );
    }
    if (scopeType === "DATABASE") {
      if (!scopeDatabaseId) return true;
      return (
        c.databaseId === scopeDatabaseId ||
        p.parentDatabaseId === scopeDatabaseId
      );
    }
    return true;
  });

  if (scopedChunks.length === 0) return [];

  const qVec = params.queryEmbedding ?? computeDeterministicEmbedding(query);
  const queryTokens = tokenizeForSearch(query);

  const scored = scopedChunks.map((chunk) => {
    const page = activePagesMap.get(chunk.pageId)!;
    const semanticScore = Math.max(0, cosineSimilarity(qVec, chunk.embedding));

    const aliasStr = (page.aliases ?? []).join(" ");
    const tagStr = (page.tags ?? []).join(" ");
    const haystack = normalizeSearchText(
      `${chunk.headingBreadcrumb} ${aliasStr} ${tagStr} ${chunk.content}`
    );

    let matchedTokens = 0;
    let exactPhraseBonus = 0;
    for (const qt of queryTokens) {
      if (haystack.includes(qt)) {
        matchedTokens += 1;
      } else if (qt.length > 4 && haystack.includes(qt.slice(0, -2))) {
        matchedTokens += 0.65;
      }
    }
    const normalizedQuery = normalizeSearchText(query);
    if (normalizedQuery.length > 3 && haystack.includes(normalizedQuery)) {
      exactPhraseBonus = 0.45;
    }
    const lexicalScore =
      queryTokens.length > 0
        ? matchedTokens / queryTokens.length + exactPhraseBonus
        : 0;

    return { chunk, page, semanticScore, lexicalScore };
  });

  const bySemantic = [...scored].sort(
    (a, b) => b.semanticScore - a.semanticScore
  );
  const byLexical = [...scored].sort(
    (a, b) => b.lexicalScore - a.lexicalScore
  );

  const semRank = new Map<string, number>();
  bySemantic.forEach((item, idx) => {
    if (item.semanticScore > 0.08) semRank.set(item.chunk.id, idx + 1);
  });

  const lexRank = new Map<string, number>();
  byLexical.forEach((item, idx) => {
    if (item.lexicalScore > 0) lexRank.set(item.chunk.id, idx + 1);
  });

  const RRF_K = 60;
  return scored
    .map((item) => {
      const sr = semRank.get(item.chunk.id);
      const lr = lexRank.get(item.chunk.id);
      const rrf =
        (sr ? (1 / (RRF_K + sr)) * 0.6 : 0) +
        (lr ? (1 / (RRF_K + lr)) * 0.4 : 0);
      const hybridScore =
        rrf * 50 + item.semanticScore * 0.35 + item.lexicalScore * 0.45;
      return { ...item, hybridScore };
    })
    .filter((item) => item.semanticScore >= 0.14 || item.lexicalScore >= 0.25)
    .sort((a, b) => b.hybridScore - a.hybridScore)
    .slice(0, topK);
}

export function formatCitationsFromHits(
  hits: Array<{
    chunk: SamRagChunk;
    page: SamPage;
    hybridScore: number;
  }>
): SamAiCitationItem[] {
  const seenPages = new Set<string>();
  const uniqueHits = hits.filter((h) => {
    const key = `${h.page.id}::${h.chunk.blockId ?? "root"}`;
    if (seenPages.has(key)) return false;
    seenPages.add(key);
    return true;
  });

  return uniqueHits.slice(0, 5).map((hit, idx) => ({
    citationIndex: idx + 1,
    pageId: hit.page.id,
    pageTitle: hit.page.title || "Sem título",
    blockId: hit.chunk.blockId,
    headingBreadcrumb: hit.chunk.headingBreadcrumb,
    quoteSnippet:
      hit.chunk.content.length > 160
        ? `${hit.chunk.content.slice(0, 157)}...`
        : hit.chunk.content,
    score: Number(hit.hybridScore.toFixed(3)),
  }));
}
