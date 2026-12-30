import type { BlockType, SamBlock } from "@/types/workspace";
import { compareSortOrder } from "@/lib/utils/fractional";
import { sanitizeInlineHtml } from "@/lib/utils/cn";

/**
 * Tipos de bloco cujo conteúdo textual pode ser mesclado em um único bloco.
 * Blocos estruturais/mídia (imagens, PDFs, tabelas, bancos, divisores, etc.)
 * são ignorados na mesclagem para evitar perda acidental de anexos ou layout.
 */
export const MERGEABLE_TEXT_BLOCK_TYPES: ReadonlySet<BlockType> = new Set([
  "PARAGRAPH",
  "HEADING_1",
  "HEADING_2",
  "HEADING_3",
  "HEADING_4",
  "HEADING_5",
  "HEADING_6",
  "TOGGLE",
  "TOGGLE_HEADING_1",
  "TOGGLE_HEADING_2",
  "TOGGLE_HEADING_3",
  "BULLETED_LIST_ITEM",
  "NUMBERED_LIST_ITEM",
  "TASK_ITEM",
  "QUOTE",
  "CALLOUT",
  "CODE_BLOCK",
]);

export function isMergeableTextBlock(block: SamBlock): boolean {
  return MERGEABLE_TEXT_BLOCK_TYPES.has(block.type);
}

/**
 * Ordena os blocos de uma página na ordem visual da árvore (pai antes dos filhos,
 * irmãos ordenados por sortOrder fracionário).
 */
export function sortBlocksInTreeOrder(pageBlocks: SamBlock[]): SamBlock[] {
  const byParent = new Map<string | null, SamBlock[]>();
  const existingIds = new Set(pageBlocks.map((b) => b.id));

  for (const blk of pageBlocks) {
    const key =
      blk.parentBlockId && existingIds.has(blk.parentBlockId)
        ? blk.parentBlockId
        : null;
    const list = byParent.get(key);
    if (list) list.push(blk);
    else byParent.set(key, [blk]);
  }

  for (const list of byParent.values()) {
    list.sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
  }

  const ordered: SamBlock[] = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null) => {
    const children = byParent.get(parentId);
    if (!children) return;
    for (const ch of children) {
      if (visited.has(ch.id)) continue;
      visited.add(ch.id);
      ordered.push(ch);
      walk(ch.id);
    }
  };

  walk(null);

  // Garante que nenhum bloco órfão ou em ciclo fique fora
  if (ordered.length < pageBlocks.length) {
    const rest = pageBlocks
      .filter((b) => !visited.has(b.id))
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
    ordered.push(...rest);
  }

  return ordered;
}

/**
 * Calcula o estado de blocos resultante ao mesclar 2 ou mais blocos textuais
 * da mesma página em um único bloco (mantendo o primeiro bloco na ordem visual).
 *
 * - Remove <br> finais redundantes antes de unir com <br>.
 * - Ignora blocos totalmente vazios para não gerar linhas em branco extras,
 *   exceto se todos os blocos forem vazios.
 * - Re-parenta quaisquer filhos dos blocos absorvidos para o bloco principal
 *   (evitando ciclos e perda de conteúdo recolhível).
 * - Limpa COLUMN_LIST / COLUMN que eventualmente ficarem vazios.
 */
export function computeMergedBlocks(
  allBlocks: SamBlock[],
  blockIds: string[],
  options: {
    now: string;
    userId: string;
    orderedIds?: string[];
  }
): {
  nextBlocks: SamBlock[];
  mergedBlock: SamBlock;
  removedIds: string[];
  pageId: string;
} | null {
  const uniqueRequested = Array.from(new Set(blockIds.filter(Boolean)));
  if (uniqueRequested.length < 2) return null;

  const byId = new Map(allBlocks.map((b) => [b.id, b]));
  const firstFound = uniqueRequested
    .map((id) => byId.get(id))
    .find((b): b is SamBlock => Boolean(b));
  if (!firstFound) return null;

  const targetPageId = firstFound.pageId;
  const requestedSet = new Set(
    uniqueRequested.filter((id) => {
      const b = byId.get(id);
      return b && b.pageId === targetPageId && isMergeableTextBlock(b);
    })
  );
  if (requestedSet.size < 2) return null;

  let orderedTargets: SamBlock[];
  if (options.orderedIds && options.orderedIds.length >= 2) {
    const picked: SamBlock[] = [];
    const seen = new Set<string>();
    for (const id of options.orderedIds) {
      if (requestedSet.has(id) && !seen.has(id)) {
        const blk = byId.get(id);
        if (blk) {
          picked.push(blk);
          seen.add(id);
        }
      }
    }
    if (picked.length < requestedSet.size) {
      const treeRest = sortBlocksInTreeOrder(
        allBlocks.filter((b) => b.pageId === targetPageId)
      ).filter((b) => requestedSet.has(b.id) && !seen.has(b.id));
      picked.push(...treeRest);
    }
    orderedTargets = picked;
  } else {
    orderedTargets = sortBlocksInTreeOrder(
      allBlocks.filter((b) => b.pageId === targetPageId)
    ).filter((b) => requestedSet.has(b.id));
  }

  if (orderedTargets.length < 2) return null;

  const primary = orderedTargets[0];
  const absorbed = orderedTargets.slice(1);
  const removedIdSet = new Set(absorbed.map((b) => b.id));

  const htmlParts: string[] = [];
  const plainParts: string[] = [];

  for (const blk of orderedTargets) {
    const cleanHtml = sanitizeInlineHtml(blk.html)
      .replace(/(?:<br\s*\/?>)+$/i, "")
      .trim();
    const cleanPlain = (blk.plainText ?? "").replace(/\r\n/g, "\n").replace(/\n+$/, "");
    if (cleanHtml.length > 0 || cleanPlain.trim().length > 0) {
      htmlParts.push(cleanHtml);
      plainParts.push(cleanPlain);
    }
  }

  const mergedHtml = sanitizeInlineHtml(htmlParts.join("<br>"));
  const mergedPlain = plainParts.join("\n");

  const mergedBlock: SamBlock = {
    ...primary,
    html: mergedHtml,
    plainText: mergedPlain,
    lastEditedById: options.userId,
    updatedAt: options.now,
  };

  // Se algum filho não-removido pertencia a um bloco absorvido, re-parenta para o principal.
  let nextBlocks = allBlocks
    .filter((b) => !removedIdSet.has(b.id))
    .map((b) => {
      if (b.id === primary.id) return mergedBlock;
      if (b.parentBlockId && removedIdSet.has(b.parentBlockId)) {
        return {
          ...b,
          parentBlockId: primary.id,
          updatedAt: options.now,
        };
      }
      return b;
    });

  // Se o próprio primary era filho de um bloco absorvido (caso raro de ordem DOM customizada), evita ciclo
  const nextById = new Map(nextBlocks.map((b) => [b.id, b]));
  if (
    mergedBlock.parentBlockId &&
    removedIdSet.has(mergedBlock.parentBlockId)
  ) {
    let cursor: string | null = primary.parentBlockId;
    const seenAnc = new Set<string>([primary.id]);
    while (cursor && removedIdSet.has(cursor) && !seenAnc.has(cursor)) {
      seenAnc.add(cursor);
      cursor = byId.get(cursor)?.parentBlockId ?? null;
    }
    const safeParent = cursor && nextById.has(cursor) ? cursor : null;
    mergedBlock.parentBlockId = safeParent;
    nextBlocks = nextBlocks.map((b) =>
      b.id === primary.id ? { ...b, parentBlockId: safeParent } : b
    );
  }

  // Limpeza de COLUMN_LIST / COLUMN que eventualmente ficaram vazios
  const colLists = nextBlocks.filter(
    (b) => b.pageId === targetPageId && b.type === "COLUMN_LIST"
  );
  for (const cl of colLists) {
    const cols = nextBlocks
      .filter((c) => c.parentBlockId === cl.id && c.type === "COLUMN")
      .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));
    const nonEmptyCols = cols.filter((col) =>
      nextBlocks.some((child) => child.parentBlockId === col.id)
    );
    if (nonEmptyCols.length === 0) {
      const dropIds = new Set([cl.id, ...cols.map((c) => c.id)]);
      nextBlocks = nextBlocks.filter((b) => !dropIds.has(b.id));
    } else if (nonEmptyCols.length === 1) {
      const soleCol = nonEmptyCols[0];
      nextBlocks = nextBlocks
        .filter((b) => b.id !== cl.id && !cols.some((c) => c.id === b.id))
        .map((b) =>
          b.parentBlockId === soleCol.id
            ? {
                ...b,
                parentBlockId: cl.parentBlockId,
                sortOrder: cl.sortOrder,
              }
            : b
        );
    }
  }

  return {
    nextBlocks,
    mergedBlock,
    removedIds: Array.from(removedIdSet),
    pageId: targetPageId,
  };
}
