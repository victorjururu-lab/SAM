import type {
  SamBlock,
  SamCellValue,
  SamDatabase,
  SamDatabaseProperty,
  SamPage,
} from "@/types/workspace";
import {
  escapeHtml,
  generateId,
  sanitizeHrefUrl,
  sanitizeInlineHtml,
  stripHtmlToText,
} from "@/lib/utils/cn";
import { rankSequence, compareSortOrder } from "@/lib/utils/fractional";
import { htmlToMarkdownPreservingWikiLinks } from "@/lib/utils/wiki-links";

export interface DetectedBacklink {
  sourcePageId: string;
  sourcePageTitle: string;
  sourcePageIcon: string;
  sourceBlockId: string;
  targetPageId: string;
  linkType: "WIKI_LINK" | "PAGE_MENTION";
  snippet: string;
}

export interface DetectedUnlinkedMention {
  sourcePageId: string;
  sourcePageTitle: string;
  sourcePageIcon: string;
  sourceBlockId: string;
  targetPageId: string;
  matchedTerm: string;
  snippet: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extrai todos os links existentes ([[Nota]] ou @Nota) que apontam para `targetPageId`.
 */
export function computeBacklinksForPage(
  targetPageId: string,
  pages: SamPage[],
  blocks: SamBlock[]
): DetectedBacklink[] {
  const activePages = new Map(
    pages.filter((p) => !p.isInTrash && p.kind !== "FOLDER").map((p) => [p.id, p])
  );
  const targetPage = activePages.get(targetPageId);
  const results: DetectedBacklink[] = [];

  const candidateTerms = targetPage
    ? [targetPage.title, ...(targetPage.aliases ?? [])]
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length >= 2)
    : [];

  for (const block of blocks) {
    if (block.pageId === targetPageId) continue;
    const sourcePage = activePages.get(block.pageId);
    if (!sourcePage || (!block.html && !block.plainText)) continue;

    const hasWikiAttr = block.html.includes(`data-wiki-page="${targetPageId}"`);
    const hasMentionAttr = block.html.includes(
      `data-mention-page="${targetPageId}"`
    );
    const lowerPlain = block.plainText.toLowerCase();
    const hasBracketTerm = candidateTerms.some((term) =>
      lowerPlain.includes(`[[${term}]]`)
    );

    if (hasWikiAttr || hasMentionAttr || hasBracketTerm) {
      results.push({
        sourcePageId: sourcePage.id,
        sourcePageTitle: sourcePage.title || "Sem título",
        sourcePageIcon: sourcePage.iconValue || "📝",
        sourceBlockId: block.id,
        targetPageId,
        linkType: hasMentionAttr ? "PAGE_MENTION" : "WIKI_LINK",
        snippet: block.plainText.slice(0, 180) || stripHtmlToText(block.html),
      });
    }
  }

  return results;
}

/**
 * Detecta Menções Não Vinculadas (Unlinked Mentions):
 * Quando outra nota escreve o título ou apelido (alias) desta nota no texto
 * sem ter colocado [[ ]], permitindo transformar em link com 1 clique.
 */
export function computeUnlinkedMentionsForPage(
  targetPageId: string,
  pages: SamPage[],
  blocks: SamBlock[]
): DetectedUnlinkedMention[] {
  const activePages = new Map(
    pages.filter((p) => !p.isInTrash && p.kind !== "FOLDER").map((p) => [p.id, p])
  );
  const targetPage = activePages.get(targetPageId);
  if (!targetPage) return [];

  const terms = Array.from(
    new Set(
      [targetPage.title, ...(targetPage.aliases ?? [])]
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && t.toLowerCase() !== "sem título")
    )
  );

  if (terms.length === 0) return [];

  const results: DetectedUnlinkedMention[] = [];

  for (const block of blocks) {
    if (block.pageId === targetPageId) continue;
    const sourcePage = activePages.get(block.pageId);
    if (!sourcePage) continue;

    // Se este bloco já possui o link explícito para targetPageId, ignora
    if (
      block.html.includes(`data-wiki-page="${targetPageId}"`) ||
      block.html.includes(`data-mention-page="${targetPageId}"`)
    ) {
      continue;
    }

    const plain = block.plainText || stripHtmlToText(block.html);
    if (!plain) continue;

    for (const term of terms) {
      if (plain.toLowerCase().includes(`[[${term.toLowerCase()}]]`)) continue;
      const regex = new RegExp(`(^|[^\\wÀ-ÿ])(${escapeRegExp(term)})($|[^\\wÀ-ÿ])`, "i");
      const match = plain.match(regex);
      if (match) {
        results.push({
          sourcePageId: sourcePage.id,
          sourcePageTitle: sourcePage.title || "Sem título",
          sourcePageIcon: sourcePage.iconValue || "📝",
          sourceBlockId: block.id,
          targetPageId,
          matchedTerm: match[2],
          snippet: plain.slice(0, 190),
        });
        break;
      }
    }
  }

  return results;
}

/**
 * Calcula todos os nós e arestas do Grafo (Global ou Local de uma nota).
 */
export function buildNoteGraphData(params: {
  pages: SamPage[];
  blocks: SamBlock[];
  focusPageId?: string | null;
  tagFilter?: string;
}) {
  const { pages, blocks, focusPageId = null, tagFilter = "" } = params;
  const activeNotes = pages.filter(
    (p) =>
      !p.isInTrash &&
      p.kind !== "FOLDER" &&
      !p.isTemplate &&
      (!tagFilter || (p.tags ?? []).includes(tagFilter))
  );

  const noteIds = new Set(activeNotes.map((n) => n.id));
  const edges: Array<{ source: string; target: string }> = [];
  const edgeKeys = new Set<string>();

  for (const note of activeNotes) {
    const backlinks = computeBacklinksForPage(note.id, activeNotes, blocks);
    for (const bl of backlinks) {
      if (noteIds.has(bl.sourcePageId) && bl.sourcePageId !== note.id) {
        const key =
          bl.sourcePageId < note.id
            ? `${bl.sourcePageId}::${note.id}`
            : `${note.id}::${bl.sourcePageId}`;
        if (!edgeKeys.has(key)) {
          edgeKeys.add(key);
          edges.push({ source: bl.sourcePageId, target: note.id });
        }
      }
    }

    // Inclui hierarquia pai -> filho entre notas/coleções
    if (note.parentPageId && noteIds.has(note.parentPageId)) {
      const key =
        note.parentPageId < note.id
          ? `${note.parentPageId}::${note.id}`
          : `${note.id}::${note.parentPageId}`;
      if (!edgeKeys.has(key)) {
        edgeKeys.add(key);
        edges.push({ source: note.parentPageId, target: note.id });
      }
    }
  }

  if (!focusPageId) {
    return { nodes: activeNotes, edges };
  }

  // Grafo Local: nota aberta + vizinhos diretos (1 e 2 saltos)
  const localIds = new Set<string>([focusPageId]);
  for (const e of edges) {
    if (e.source === focusPageId) localIds.add(e.target);
    if (e.target === focusPageId) localIds.add(e.source);
  }
  const firstHop = new Set(localIds);
  for (const e of edges) {
    if (firstHop.has(e.source)) localIds.add(e.target);
    if (firstHop.has(e.target)) localIds.add(e.source);
  }

  return {
    nodes: activeNotes.filter((n) => localIds.has(n.id)),
    edges: edges.filter(
      (e) => localIds.has(e.source) && localIds.has(e.target)
    ),
  };
}

// ============================================================================
// Exportação & Importação (Markdown H1–H6, HTML, CSV)
// ============================================================================

export function exportPageToMarkdown(page: SamPage, blocks: SamBlock[]): string {
  const pageBlocks = blocks
    .filter((b) => b.pageId === page.id && !b.parentBlockId)
    .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));

  const lines: string[] = [`# ${page.title}`];
  if (page.aliases?.length) {
    lines.push(`*Apelidos: ${page.aliases.join(", ")}*`);
  }
  if (page.tags?.length) {
    lines.push(`*Tags: ${page.tags.map((t) => `#${t}`).join(" ")}*`);
  }
  lines.push("");

  const stripPreserveLines = (raw: string) =>
    raw
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  const renderBlock = (b: SamBlock, indent = "") => {
    const text = b.html
      ? stripPreserveLines(htmlToMarkdownPreservingWikiLinks(b.html))
      : b.plainText;
    switch (b.type) {
      case "HEADING_1":
      case "TOGGLE_HEADING_1":
        lines.push(`${indent}# ${text}`, "");
        break;
      case "HEADING_2":
      case "TOGGLE_HEADING_2":
        lines.push(`${indent}## ${text}`, "");
        break;
      case "HEADING_3":
      case "TOGGLE_HEADING_3":
        lines.push(`${indent}### ${text}`, "");
        break;
      case "HEADING_4":
        lines.push(`${indent}#### ${text}`, "");
        break;
      case "HEADING_5":
        lines.push(`${indent}##### ${text}`, "");
        break;
      case "HEADING_6":
        lines.push(`${indent}###### ${text}`, "");
        break;
      case "BULLETED_LIST_ITEM":
        lines.push(`${indent}- ${text}`);
        break;
      case "NUMBERED_LIST_ITEM":
        lines.push(`${indent}1. ${text}`);
        break;
      case "TASK_ITEM":
        lines.push(`${indent}- [${b.props.checked ? "x" : " "}] ${text}`);
        break;
      case "QUOTE":
        lines.push(`${indent}> ${text}`, "");
        break;
      case "CALLOUT":
        lines.push(`${indent}> **${b.props.iconValue ?? "💡"}** ${text}`, "");
        break;
      case "DIVIDER":
        lines.push("---", "");
        break;
      case "CODE_BLOCK":
        lines.push(`\`\`\`${b.props.language || "plaintext"}`, text, "```", "");
        break;
      case "IMAGE":
        lines.push(`![${b.props.caption || "Imagem"}](${b.props.url || ""})`, "");
        break;
      case "PDF_EMBED":
        lines.push(`[PDF: ${b.props.fileName || "Documento"}](${b.props.url || ""})`, "");
        break;
      case "WEB_BOOKMARK":
        lines.push(
          `[${b.props.bookmarkTitle || b.props.url || "Link"}](${b.props.url || ""})`,
          ""
        );
        break;
      default:
        if (text) lines.push(`${indent}${text}`, "");
    }

    const children = blocks
      .filter((c) => c.parentBlockId === b.id)
      .sort((a, c) => compareSortOrder(a.sortOrder, c.sortOrder));
    children.forEach((ch) => renderBlock(ch, indent + "  "));
  };

  pageBlocks.forEach((b) => renderBlock(b));
  return lines.join("\n");
}

export function exportPageToHtml(page: SamPage, blocks: SamBlock[]): string {
  const pageBlocks = blocks
    .filter((b) => b.pageId === page.id && !b.parentBlockId)
    .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));

  const safeTitle = escapeHtml(page.title || "Sem título");
  const safeBlockHtml = (b: SamBlock) =>
    b.html ? sanitizeInlineHtml(b.html) : escapeHtml(b.plainText || "");

  const renderBlockHtml = (b: SamBlock): string => {
    const childBlocks = blocks
      .filter((c) => c.parentBlockId === b.id)
      .sort((a, c) => compareSortOrder(a.sortOrder, c.sortOrder));
    const childrenHtml = childBlocks.map(renderBlockHtml).join("\n");

    switch (b.type) {
      case "HEADING_1":
        return `<h1>${safeBlockHtml(b)}</h1>${childrenHtml}`;
      case "HEADING_2":
        return `<h2>${safeBlockHtml(b)}</h2>${childrenHtml}`;
      case "HEADING_3":
        return `<h3>${safeBlockHtml(b)}</h3>${childrenHtml}`;
      case "HEADING_4":
        return `<h4>${safeBlockHtml(b)}</h4>${childrenHtml}`;
      case "HEADING_5":
        return `<h5>${safeBlockHtml(b)}</h5>${childrenHtml}`;
      case "HEADING_6":
        return `<h6>${safeBlockHtml(b)}</h6>${childrenHtml}`;
      case "QUOTE":
        return `<blockquote>${safeBlockHtml(b)}${childrenHtml}</blockquote>`;
      case "CODE_BLOCK":
        return `<pre><code>${escapeHtml(b.plainText || "")}</code></pre>`;
      case "DIVIDER":
        return `<hr />`;
      case "BULLETED_LIST_ITEM":
        return `<ul><li>${safeBlockHtml(b)}${childrenHtml}</li></ul>`;
      case "NUMBERED_LIST_ITEM":
        return `<ol><li>${safeBlockHtml(b)}${childrenHtml}</li></ol>`;
      case "CALLOUT":
        return `<aside style="padding:10px 14px;border-radius:8px;background:#f4f4f6;margin:10px 0">${safeBlockHtml(b)}${childrenHtml}</aside>`;
      case "IMAGE": {
        const src = String(b.props.url ?? "").trim();
        if (!src) return "";
        return `<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(String(b.props.caption || b.props.fileName || ""))}" style="max-width:100%;border-radius:8px" />${b.props.caption ? `<figcaption>${escapeHtml(String(b.props.caption))}</figcaption>` : ""}</figure>`;
      }
      case "PDF_EMBED":
      case "FILE_ATTACHMENT":
      case "WEB_BOOKMARK": {
        const href = String(b.props.url ?? b.plainText ?? "").trim();
        const label = String(b.props.bookmarkTitle || b.props.fileName || href || "Anexo");
        return href
          ? `<p><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></p>`
          : `<p>${escapeHtml(label)}</p>`;
      }
      case "TASK_ITEM": {
        const checkbox = `<input type="checkbox" ${b.props.checked ? "checked" : ""} disabled /> ${safeBlockHtml(b)}`;
        if (childBlocks.length > 0) {
          const openAttr = b.props.open === false ? "" : " open";
          return `<details${openAttr}><summary>${checkbox}</summary><div style="padding-left:20px;margin-top:4px">${childrenHtml}</div></details>`;
        }
        return `<div>${checkbox}</div>`;
      }
      case "TOGGLE":
      case "TOGGLE_HEADING_1":
      case "TOGGLE_HEADING_2":
      case "TOGGLE_HEADING_3": {
        const openAttr = b.props.open === false ? "" : " open";
        return `<details${openAttr}><summary>${safeBlockHtml(b)}</summary><div style="padding-left:20px;margin-top:4px">${childrenHtml}</div></details>`;
      }
      default:
        return `<p>${safeBlockHtml(b)}</p>${childrenHtml}`;
    }
  };

  const body = pageBlocks.map(renderBlockHtml).join("\n");

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>${safeTitle} — SAM</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 780px; margin: 40px auto; padding: 0 24px; color: #161922; line-height: 1.65; }
    h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin-top: 1.4em; }
    blockquote { border-left: 3px solid #5246ff; margin-left: 0; padding-left: 14px; color: #475069; }
    pre { background: #f4f4f6; padding: 12px 14px; border-radius: 8px; overflow-x: auto; }
  </style>
</head>
<body>
  <h1>${safeTitle}</h1>
  ${body}
</body>
</html>`;
}

export function exportDatabaseToCsv(
  db: SamDatabase,
  items: SamPage[],
  properties: SamDatabaseProperty[],
  cellValues: Record<string, Record<string, SamCellValue>>
): string {
  const orderedProps = [...properties].sort((a, b) =>
    compareSortOrder(a.sortOrder, b.sortOrder)
  );
  // Neutraliza formula injection em planilhas (Excel / Google Sheets) sem afetar números negativos puros
  const escapeCsv = (val: string) => {
    const str = String(val ?? "");
    const needsFormulaGuard =
      /^[=+\-@\t\r]/.test(str) && !/^[+-]?\d+(?:[.,]\d+)?$/.test(str);
    const safe = needsFormulaGuard ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const header = orderedProps.map((p) => escapeCsv(p.name)).join(",");
  const rows = items.map((item) =>
    orderedProps
      .map((prop) => {
        if (prop.type === "TITLE") return escapeCsv(item.title);
        if (prop.type === "AUTO_ID")
          return escapeCsv(`${db.autoIdPrefix}-${item.autoIdNumber ?? ""}`);
        if (prop.type === "CREATED_TIME") return escapeCsv(item.createdAt ?? "");
        if (prop.type === "LAST_EDITED_TIME") return escapeCsv(item.updatedAt ?? "");
        if (prop.type === "CREATED_BY") return escapeCsv(item.createdById ?? "");
        if (prop.type === "LAST_EDITED_BY") return escapeCsv(item.lastEditedById ?? "");
        const cell = cellValues[item.id]?.[prop.id];
        if (!cell) return prop.type === "CHECKBOX" ? escapeCsv("Não") : '""';
        if (prop.type === "NUMBER") return escapeCsv(String(cell.number ?? ""));
        if (prop.type === "CHECKBOX")
          return escapeCsv(cell.boolean ? "Sim" : "Não");
        if (prop.type === "DATE") {
          const range = cell.dateStart
            ? cell.dateEnd && cell.dateEnd !== cell.dateStart
              ? `${cell.dateStart} → ${cell.dateEnd}`
              : cell.dateStart
            : "";
          return escapeCsv(range);
        }
        if (prop.type === "PERSON") {
          return escapeCsv((cell.userIds ?? []).join("; "));
        }
        if (prop.type === "FILES") {
          return escapeCsv((cell.files ?? []).map((f) => f.name).filter(Boolean).join("; "));
        }
        if (prop.type === "RELATION") {
          return escapeCsv((cell.relationPageIds ?? []).join("; "));
        }
        if (prop.type === "SELECT" || prop.type === "STATUS") {
          const opt = prop.options.find((o) => o.id === cell.optionId);
          return escapeCsv(opt?.name ?? "");
        }
        if (prop.type === "MULTI_SELECT") {
          const names = (cell.optionIds ?? [])
            .map((id) => prop.options.find((o) => o.id === id)?.name ?? "")
            .filter(Boolean)
            .join("; ");
          return escapeCsv(names);
        }
        return escapeCsv(cell.text ?? "");
      })
      .join(",")
  );

  return [header, ...rows].join("\n");
}

function inlineMarkdownToHtml(raw: string): string {
  const codeTokens: string[] = [];
  let html = escapeHtml(raw);
  // Protege código inline (`...`) antes de converter ênfase e links
  html = html.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = codeTokens.push(`<code>${code}</code>`) - 1;
    return `\u0000SAMCODE${idx}\u0000`;
  });
  // Links Markdown [texto](url)
  html = html.replace(
    /\[([^\]\n]+)\]\(([^)\s]+)\)/g,
    (full, label: string, rawUrl: string) => {
      const safe = sanitizeHrefUrl(rawUrl.replace(/&amp;/g, "&"));
      if (!safe) return full;
      return `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    }
  );
  // Tachado, negrito e itálico
  html = html.replace(/~~([^~\n]+)~~/g, "<s>$1</s>");
  html = html.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  // Restaura spans de código inline
  html = html.replace(
    /\u0000SAMCODE(\d+)\u0000/g,
    (_m, i: string) => codeTokens[Number(i)] ?? ""
  );
  return html;
}

export function parseMarkdownToBlocks(
  markdown: string,
  pageId: string,
  userId: string
): { title: string; blocks: SamBlock[] } {
  const rawLines = markdown.replace(/\r\n/g, "\n").split("\n");
  let title = "Nota Importada";
  const parsed: Array<{
    type: SamBlock["type"];
    text: string;
    props: SamBlock["props"];
  }> = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (i === 0 && line.startsWith("# ")) {
      title = line.slice(2).trim() || title;
      continue;
    }
    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim() || "plaintext";
      const codeLines: string[] = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith("```")) {
        codeLines.push(rawLines[i]);
        i++;
      }
      parsed.push({
        type: "CODE_BLOCK",
        text: codeLines.join("\n"),
        props: { language: lang },
      });
      continue;
    }
    if (line.trim() === "---") {
      parsed.push({ type: "DIVIDER", text: "", props: {} });
    } else if (line.startsWith("###### ")) {
      parsed.push({ type: "HEADING_6", text: line.slice(7).trim(), props: {} });
    } else if (line.startsWith("##### ")) {
      parsed.push({ type: "HEADING_5", text: line.slice(6).trim(), props: {} });
    } else if (line.startsWith("#### ")) {
      parsed.push({ type: "HEADING_4", text: line.slice(5).trim(), props: {} });
    } else if (line.startsWith("### ")) {
      parsed.push({ type: "HEADING_3", text: line.slice(4).trim(), props: {} });
    } else if (line.startsWith("## ")) {
      parsed.push({ type: "HEADING_2", text: line.slice(3).trim(), props: {} });
    } else if (line.startsWith("# ")) {
      parsed.push({ type: "HEADING_1", text: line.slice(2).trim(), props: {} });
    } else if (/^- \[(x| )\] /i.test(line.trim())) {
      const checked = line.trim().slice(3, 4).toLowerCase() === "x";
      parsed.push({
        type: "TASK_ITEM",
        text: line.trim().slice(6).trim(),
        props: { checked },
      });
    } else if (line.trim().startsWith("- ") || line.trim().startsWith("* ")) {
      parsed.push({
        type: "BULLETED_LIST_ITEM",
        text: line.trim().slice(2).trim(),
        props: {},
      });
    } else if (/^\d+\.\s+/.test(line.trim())) {
      parsed.push({
        type: "NUMBERED_LIST_ITEM",
        text: line.trim().replace(/^\d+\.\s+/, ""),
        props: {},
      });
    } else if (line.startsWith("> ")) {
      parsed.push({ type: "QUOTE", text: line.slice(2).trim(), props: {} });
    } else if (line.trim().length > 0) {
      parsed.push({ type: "PARAGRAPH", text: line.trim(), props: {} });
    }
  }

  const ranks = rankSequence(parsed.length);
  const now = new Date().toISOString();

  const blocks: SamBlock[] = parsed.map((item, idx) => {
    const isCode = item.type === "CODE_BLOCK";
    const html = isCode
      ? escapeHtml(item.text)
      : inlineMarkdownToHtml(item.text);
    const plainText = isCode
      ? item.text
      : stripHtmlToText(html) || item.text;
    return {
      id: generateId("blk"),
      pageId,
      parentBlockId: null,
      type: item.type,
      sortOrder: ranks[idx],
      html,
      plainText,
      props: item.props,
      createdById: userId,
      lastEditedById: userId,
      createdAt: now,
      updatedAt: now,
    };
  });

  return { title, blocks };
}
