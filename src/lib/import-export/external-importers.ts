"use client";

import type {
  CanvasAnchorSide,
  CanvasColorKey,
  SamBlock,
  SamCanvasBoardData,
  SamCanvasEdge,
  SamCanvasNode,
  SamCellValue,
  SamDatabase,
  SamDatabaseProperty,
  SamDatabaseView,
  SamPage,
  SamRagChunk,
  SamWorkspaceSnapshot,
} from "@/types/workspace";
import type { SamColorToken } from "@/types/blocks";
import { escapeHtml, generateId, sanitizeHrefUrl, stripHtmlToText } from "@/lib/utils/cn";
import { rankSequence } from "@/lib/utils/fractional";
import { readZipEntries } from "@/lib/import-export/zip-backup";
import { parseCsvForDatabase } from "@/lib/import-export/csv-importer";
import { buildWikiHyperlinkHtml } from "@/lib/utils/wiki-links";
import { uploadSamFile } from "@/lib/upload/upload-media";
import { saveLocalMediaBlob } from "@/lib/storage/local-media-store";
import { indexPdfFileForAi } from "@/lib/ai/rag/pdf-rag-indexer";
import { buildSemanticChunksForPage } from "@/lib/ai/rag/indexer";

export type ExternalImportSource = "AUTO" | "OBSIDIAN" | "NOTION";

export interface ExternalImportStats {
  sourceDetected: "OBSIDIAN" | "NOTION";
  folders: number;
  notes: number;
  canvases: number;
  databases: number;
  mediaFiles: number;
  linkedWikis: number;
}

export interface ExternalImportResult {
  snapshot: SamWorkspaceSnapshot;
  vaultName: string;
  stats: ExternalImportStats;
}

interface VirtualImportFile {
  /** Caminho relativo normalizado com `/` */
  path: string;
  getBytes: () => Promise<Uint8Array>;
  getText: () => Promise<string>;
  getFile: () => Promise<File>;
  size: number;
}

const IGNORED_PATH_SEGMENTS = new Set([
  ".obsidian",
  ".trash",
  ".git",
  "__macosx",
  "node_modules",
]);

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".avif"]);
const MEDIA_EXTS = new Set([...IMAGE_EXTS, ".pdf", ".mp3", ".wav", ".ogg", ".mp4", ".webm"]);

function getExt(path: string): string {
  const m = path.toLowerCase().match(/(\.[a-z0-9]+)$/);
  return m ? m[1] : "";
}

function getBaseName(path: string): string {
  const seg = path.split("/").pop() ?? path;
  return seg.replace(/\.[^.]+$/, "");
}

function normalizePath(raw: string): string {
  return raw
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/");
}

function shouldIgnorePath(path: string): boolean {
  const parts = normalizePath(path).split("/");
  if (parts.some((p) => IGNORED_PATH_SEGMENTS.has(p.toLowerCase()))) return true;
  const last = parts[parts.length - 1]?.toLowerCase() ?? "";
  if (!last || last === ".ds_store" || last === "thumbs.db" || last.startsWith("._")) {
    return true;
  }
  return false;
}

/** Remove o sufixo UUID hexadecimal de 32 caracteres que o Notion adiciona a páginas/pastas exportadas */
function cleanNotionName(raw: string): string {
  return raw
    .replace(/\s+[0-9a-f]{32}$/i, "")
    .replace(/_all$/i, "")
    .replace(/\s+[0-9a-f]{32}$/i, "")
    .trim();
}

function hasNotionUuidSuffix(name: string): boolean {
  return /\s+[0-9a-f]{32}(?:_all)?$/i.test(name);
}

function inferMimeFromExt(ext: string): string {
  switch (ext) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".gif":
      return "image/gif";
    case ".webp":
      return "image/webp";
    case ".svg":
      return "image/svg+xml";
    case ".pdf":
      return "application/pdf";
    case ".mp3":
      return "audio/mpeg";
    case ".wav":
      return "audio/wav";
    case ".mp4":
      return "video/mp4";
    default:
      return "application/octet-stream";
  }
}

/** Remove um diretório-raiz comum se todos os arquivos estiverem dentro da mesma pasta externa */
function stripSingleRootFolder(
  files: VirtualImportFile[]
): { files: VirtualImportFile[]; rootFolderName: string | null } {
  if (files.length === 0) return { files, rootFolderName: null };
  const firstSegs = new Set(
    files.map((f) => {
      const idx = f.path.indexOf("/");
      return idx > 0 ? f.path.slice(0, idx) : "";
    })
  );
  if (firstSegs.size === 1) {
    const onlyRoot = Array.from(firstSegs)[0];
    if (onlyRoot) {
      return {
        rootFolderName: onlyRoot,
        files: files.map((f) => ({
          ...f,
          path: f.path.slice(onlyRoot.length + 1),
        })),
      };
    }
  }
  return { files, rootFolderName: null };
}

/** Coleta todos os arquivos de um `.zip` (incluindo `.zip` aninhados típicos do Notion!) */
async function collectFromZipFile(zipFile: File): Promise<{
  files: VirtualImportFile[];
  defaultVaultName: string;
}> {
  const dec = new TextDecoder("utf-8");
  const collected: VirtualImportFile[] = [];

  const unpackBuffer = async (buf: ArrayBuffer, prefix: string, depth: number) => {
    const entries = await readZipEntries(buf);
    for (const [rawPath, bytes] of entries.entries()) {
      const fullPath = normalizePath(prefix ? `${prefix}/${rawPath}` : rawPath);
      if (shouldIgnorePath(fullPath)) continue;

      // Notion frequentemente coloca Part-1.zip / Export-xxx.zip dentro do .zip principal!
      if (fullPath.toLowerCase().endsWith(".zip") && depth < 2) {
        try {
          const innerBuf = bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength
          ) as ArrayBuffer;
          await unpackBuffer(innerBuf, "", depth + 1);
          continue;
        } catch {
          // Se falhar ao abrir zip interno, ignora
        }
      }

      const fileName = fullPath.split("/").pop() || "arquivo";
      const mime = inferMimeFromExt(getExt(fileName));
      collected.push({
        path: fullPath,
        size: bytes.byteLength,
        getBytes: async () => bytes,
        getText: async () => dec.decode(bytes),
        getFile: async () => {
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          return new File([copy.buffer], fileName, { type: mime });
        },
      });
    }
  };

  await unpackBuffer(await zipFile.arrayBuffer(), "", 0);
  const stripped = stripSingleRootFolder(collected);
  const baseZipName = cleanNotionName(
    zipFile.name
      .replace(/\.zip$/i, "")
      .replace(/^Export-[0-9a-f-]+$/i, "Cofre Notion")
  );
  const rootClean = stripped.rootFolderName
    ? cleanNotionName(
        stripped.rootFolderName.replace(/^Export-[0-9a-f-]+$/i, "")
      )
    : "";

  return {
    files: stripped.files,
    defaultVaultName: rootClean || baseZipName || "Cofre Importado",
  };
}

/** Coleta arquivos de uma seleção de pasta (`webkitdirectory`) ou vários arquivos */
function collectFromFileList(fileList: File[]): {
  files: VirtualImportFile[];
  defaultVaultName: string;
} {
  const collected: VirtualImportFile[] = [];
  for (const f of fileList) {
    const rel =
      (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    const norm = normalizePath(rel);
    if (shouldIgnorePath(norm)) continue;
    collected.push({
      path: norm,
      size: f.size,
      getBytes: async () => new Uint8Array(await f.arrayBuffer()),
      getText: async () => f.text(),
      getFile: async () => f,
    });
  }
  const stripped = stripSingleRootFolder(collected);
  const cleanRoot = stripped.rootFolderName
    ? cleanNotionName(stripped.rootFolderName)
    : "";
  return {
    files: stripped.files,
    defaultVaultName: cleanRoot || "Cofre Importado",
  };
}

function detectSource(
  files: VirtualImportFile[],
  hint: ExternalImportSource
): "OBSIDIAN" | "NOTION" {
  if (hint === "OBSIDIAN" || hint === "NOTION") return hint;
  let notionScore = 0;
  let obsidianScore = 0;

  for (const f of files.slice(0, 120)) {
    const base = getBaseName(f.path);
    const ext = getExt(f.path);
    if (ext === ".canvas") obsidianScore += 5;
    if (hasNotionUuidSuffix(base)) notionScore += 3;
    if (f.path.toLowerCase().endsWith("_all.csv")) notionScore += 4;
    if (f.path.split("/").some((seg) => hasNotionUuidSuffix(seg))) notionScore += 2;
  }

  return notionScore > obsidianScore ? "NOTION" : "OBSIDIAN";
}

// ============================================================================
// PARSER RICO DE MARKDOWN (OBSIDIAN + NOTION)
// Suporta YAML Frontmatter, #tags, Callouts [!note], Blocos de Código, Tabelas,
// Checklists, H1-H6, Negrito/Itálico/Código inline, Mídias ![[img]] / ![](img)
// e preserva [[Wikilinks]] + links internos do Notion para resolução na Fase 2.
// ============================================================================

interface ParsedFrontmatter {
  title?: string;
  tags: string[];
  aliases: string[];
  body: string;
}

function parseYamlFrontmatter(raw: string): ParsedFrontmatter {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!text.startsWith("---\n")) {
    return { tags: [], aliases: [], body: text };
  }
  const endIdx = text.indexOf("\n---", 4);
  if (endIdx < 0) {
    return { tags: [], aliases: [], body: text };
  }

  const yaml = text.slice(4, endIdx);
  const body = text.slice(endIdx + 4).replace(/^\n+/, "");
  const tags: string[] = [];
  const aliases: string[] = [];
  let title: string | undefined;

  const lines = yaml.split("\n");
  let currentListKey: "tags" | "aliases" | null = null;

  const pushItems = (target: string[], rawVal: string) => {
    const cleaned = rawVal.replace(/^\[|\]$/g, "").trim();
    if (!cleaned) return;
    for (const item of cleaned.split(",")) {
      const v = item.trim().replace(/^["'#]+|["']+$/g, "").trim();
      if (v && !target.includes(v)) target.push(v);
    }
  };

  for (const line of lines) {
    const listItem = line.match(/^\s*-\s+(.+)$/);
    if (listItem && currentListKey) {
      const val = listItem[1].trim().replace(/^["'#]+|["']+$/g, "").trim();
      if (val) {
        if (currentListKey === "tags" && !tags.includes(val)) tags.push(val);
        if (currentListKey === "aliases" && !aliases.includes(val)) aliases.push(val);
      }
      continue;
    }

    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) {
      currentListKey = null;
      continue;
    }
    const key = kv[1].toLowerCase();
    const val = kv[2].trim();

    if (key === "title" || key === "titulo") {
      currentListKey = null;
      const cleanT = val.replace(/^["']|["']$/g, "").trim();
      if (cleanT) title = cleanT;
    } else if (key === "tags" || key === "tag") {
      currentListKey = "tags";
      if (val) pushItems(tags, val);
    } else if (key === "aliases" || key === "alias") {
      currentListKey = "aliases";
      if (val) pushItems(aliases, val);
    } else {
      currentListKey = null;
    }
  }

  return { title, tags, aliases, body };
}

function mapCalloutStyle(rawType: string): {
  accentColor: SamColorToken;
  iconValue: string;
} {
  const t = rawType.toLowerCase();
  if (["tip", "hint", "important", "success", "check", "done"].includes(t)) {
    return { accentColor: "emerald", iconValue: "lightbulb" };
  }
  if (["warning", "caution", "attention"].includes(t)) {
    return { accentColor: "amber", iconValue: "alert" };
  }
  if (["danger", "error", "bug", "failure", "fail"].includes(t)) {
    return { accentColor: "crimson", iconValue: "alert" };
  }
  if (["question", "help", "faq"].includes(t)) {
    return { accentColor: "violet", iconValue: "info" };
  }
  if (["quote", "cite"].includes(t)) {
    return { accentColor: "slate", iconValue: "bookmark" };
  }
  return { accentColor: "cobalt", iconValue: "info" };
}

/** Converte formatação inline Markdown para HTML seguro preservando [[wikilinks]] e links internos .md */
function markdownInlineToHtml(
  raw: string,
  notionMdLinkToWiki: (label: string, href: string) => string | null
): string {
  const placeholders: string[] = [];
  const hold = (html: string) => {
    const token = `\uE000SAM_${placeholders.length}\uE001`;
    placeholders.push(html);
    return token;
  };

  let text = raw;

  // 1) Preserva código inline `...`
  text = text.replace(/`([^`\n]+)`/g, (_m, code) =>
    hold(`<code class="px-1 py-0.5 rounded bg-sam-subtle font-mono text-[0.88em]">${escapeHtml(code)}</code>`)
  );

  // 2) Preserva [[Wikilinks]] (serão resolvidos em Fase 2)
  text = text.replace(/\[\[([^\]\n]+)\]\]/g, (full) => hold(escapeHtml(full)));

  // 3) Links Markdown [label](href): links para .md viram [[wikilink]], links web viram <a>
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label, href) => {
    const wikiReplacement = notionMdLinkToWiki(String(label), String(href));
    if (wikiReplacement) {
      return hold(escapeHtml(wikiReplacement));
    }
    const safeUrl = sanitizeHrefUrl(String(href));
    if (safeUrl === "#") return escapeHtml(String(label));
    return hold(
      `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" class="text-sam-accent underline underline-offset-2">${escapeHtml(String(label))}</a>`
    );
  });

  // 4) Escapa HTML restante e aplica negrito / itálico / tachado
  let out = escapeHtml(text);
  out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/__([^_\n]+)__/g, "<strong>$1</strong>");
  out = out.replace(/~~([^~\n]+)~~/g, "<s>$1</s>");
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");

  // 5) Restaura placeholders
  out = out.replace(/\uE000SAM_(\d+)\uE001/g, (_m, idx) => placeholders[Number(idx)] ?? "");
  return out;
}

interface ParsedDraftBlock {
  type: SamBlock["type"];
  html: string;
  plainText: string;
  props: SamBlock["props"];
  /** Referência pendente de mídia local dentro do ZIP/pasta */
  pendingMediaRef?: string;
}

function parseRichMarkdownForImport(params: {
  rawMarkdown: string;
  fallbackTitle: string;
  isNotion: boolean;
  notionMdLinkToWiki: (label: string, href: string) => string | null;
}): {
  title: string;
  tags: string[];
  aliases: string[];
  draftBlocks: ParsedDraftBlock[];
} {
  const fm = parseYamlFrontmatter(params.rawMarkdown);
  const tags = [...fm.tags];
  const aliases = [...fm.aliases];
  let title = fm.title || params.fallbackTitle || "Nota Importada";

  const lines = fm.body.split("\n");
  const draftBlocks: ParsedDraftBlock[] = [];
  let i = 0;

  // Se primeira linha não-vazia for H1 (# Título), usa como título da página
  while (i < lines.length && !lines[i].trim()) i++;
  if (i < lines.length && lines[i].startsWith("# ")) {
    const h1 = lines[i].slice(2).trim();
    if (h1 && !fm.title) title = h1;
    i++;
  }

  // Notion frequentemente coloca linhas de propriedade logo abaixo do H1 (ex: "Tags: RPG, Magia")
  if (params.isNotion) {
    while (i < lines.length && !lines[i].trim()) i++;
    let propLinesScanned = 0;
    while (i < lines.length && propLinesScanned < 10) {
      const m = lines[i].match(/^([A-Za-zÀ-ÿ0-9 _-]{2,28}):\s+(.+)$/);
      if (!m || lines[i].startsWith("http")) break;
      const key = m[1].trim().toLowerCase();
      const val = m[2].trim();
      if (key === "tags" || key === "tag" || key === "etiquetas") {
        for (const t of val.split(/[,;]/)) {
          const cleanT = t.trim().replace(/^#/, "");
          if (cleanT && !tags.includes(cleanT)) tags.push(cleanT);
        }
        i++;
        propLinesScanned++;
        continue;
      }
      break;
    }
  }

  const extractInlineTags = (line: string) => {
    const matches = line.matchAll(/(?:^|\s)#([A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9/_-]{1,32})/g);
    for (const m of matches) {
      const tag = m[1].trim();
      if (tag && !/^\d+$/.test(tag) && !tags.includes(tag) && tags.length < 15) {
        tags.push(tag);
      }
    }
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 1) Bloco de código cercado ```lang
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim().toLowerCase() || "plaintext";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const codeText = codeLines.join("\n");
      draftBlocks.push({
        type: "CODE_BLOCK",
        html: escapeHtml(codeText),
        plainText: codeText,
        props: { language: lang, wrapLines: true },
      });
      continue;
    }

    // 2) Embed de mídia Obsidian `![[arquivo.png]]` ou `![[arquivo.pdf]]`
    const obsEmbed = trimmed.match(/^!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/);
    if (obsEmbed) {
      const refPath = obsEmbed[1].trim();
      const ext = getExt(refPath);
      if (IMAGE_EXTS.has(ext) || ext === ".pdf") {
        draftBlocks.push({
          type: ext === ".pdf" ? "PDF_EMBED" : "IMAGE",
          html: "",
          plainText: refPath,
          props: { fileName: refPath.split("/").pop() || refPath, widthPercent: 85 },
          pendingMediaRef: refPath,
        });
        i++;
        continue;
      }
    }

    // 3) Imagem/PDF Markdown `![alt](caminho)`
    const mdImg = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (mdImg) {
      const alt = mdImg[1].trim();
      const rawRef = mdImg[2].trim();
      const isRemote = /^https?:\/\//i.test(rawRef);
      const ext = getExt(rawRef.split("?")[0]);
      if (isRemote) {
        const safe = sanitizeHrefUrl(rawRef);
        draftBlocks.push({
          type: ext === ".pdf" ? "PDF_EMBED" : "IMAGE",
          html: "",
          plainText: alt || rawRef,
          props: {
            url: safe,
            caption: alt || undefined,
            fileName: alt || rawRef.split("/").pop() || "Imagem",
            widthPercent: 85,
          },
        });
      } else {
        draftBlocks.push({
          type: ext === ".pdf" ? "PDF_EMBED" : "IMAGE",
          html: "",
          plainText: alt || rawRef,
          props: {
            caption: alt || undefined,
            fileName: decodeURIComponent(rawRef.split("/").pop() || rawRef),
            widthPercent: 85,
          },
          pendingMediaRef: rawRef,
        });
      }
      i++;
      continue;
    }

    // 4) Tabela Markdown (`| Col 1 | Col 2 |`)
    if (
      trimmed.startsWith("|") &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const parseRow = (rowLine: string) =>
        rowLine
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const matrix: string[][] = [parseRow(trimmed)];
      i += 2; // pula linha separadora | --- | --- |
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        matrix.push(parseRow(lines[i]));
        i++;
      }
      const maxCols = Math.max(...matrix.map((r) => r.length), 2);
      const normalized = matrix.map((r) => {
        const copy = [...r];
        while (copy.length < maxCols) copy.push("");
        return copy.slice(0, maxCols);
      });
      draftBlocks.push({
        type: "SIMPLE_TABLE",
        html: "",
        plainText: normalized.map((r) => r.join(" | ")).join("\n"),
        props: { hasHeaderRow: true, tableRows: normalized },
      });
      continue;
    }

    // 5) Callout Obsidian (`> [!note] Título`)
    const calloutStart = trimmed.match(/^>\s*\[!([a-zA-Z0-9_-]+)\][+-]?\s*(.*)$/);
    if (calloutStart) {
      const style = mapCalloutStyle(calloutStart[1]);
      const calloutLines: string[] = [];
      if (calloutStart[2].trim()) calloutLines.push(calloutStart[2].trim());
      i++;
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        calloutLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      const rawText = calloutLines.join(" ").trim();
      const html = markdownInlineToHtml(rawText, params.notionMdLinkToWiki);
      draftBlocks.push({
        type: "CALLOUT",
        html,
        plainText: stripHtmlToText(html),
        props: {
          iconType: "LUCIDE",
          iconValue: style.iconValue,
          accentColor: style.accentColor,
        },
      });
      continue;
    }

    // 6) Divisor
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      draftBlocks.push({ type: "DIVIDER", html: "", plainText: "", props: {} });
      i++;
      continue;
    }

    // 7) Títulos H1–H6
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const body = headingMatch[2].trim();
      const html = markdownInlineToHtml(body, params.notionMdLinkToWiki);
      draftBlocks.push({
        type: `HEADING_${level}` as SamBlock["type"],
        html,
        plainText: stripHtmlToText(html),
        props: {},
      });
      i++;
      continue;
    }

    // 8) Checklist / Tarefa `- [ ]` ou `- [x]`
    const taskMatch = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (taskMatch) {
      const checked = taskMatch[1].toLowerCase() === "x";
      const body = taskMatch[2].trim();
      extractInlineTags(body);
      const html = markdownInlineToHtml(body, params.notionMdLinkToWiki);
      draftBlocks.push({
        type: "TASK_ITEM",
        html,
        plainText: stripHtmlToText(html),
        props: { checked },
      });
      i++;
      continue;
    }

    // 9) Lista com marcadores
    const bulletMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    if (bulletMatch) {
      const body = bulletMatch[1].trim();
      extractInlineTags(body);
      const html = markdownInlineToHtml(body, params.notionMdLinkToWiki);
      draftBlocks.push({
        type: "BULLETED_LIST_ITEM",
        html,
        plainText: stripHtmlToText(html),
        props: {},
      });
      i++;
      continue;
    }

    // 10) Lista numerada
    const numMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (numMatch) {
      const body = numMatch[1].trim();
      extractInlineTags(body);
      const html = markdownInlineToHtml(body, params.notionMdLinkToWiki);
      draftBlocks.push({
        type: "NUMBERED_LIST_ITEM",
        html,
        plainText: stripHtmlToText(html),
        props: {},
      });
      i++;
      continue;
    }

    // 11) Citação `> ...`
    if (trimmed.startsWith(">")) {
      const quoteBody = trimmed.replace(/^>\s?/, "");
      extractInlineTags(quoteBody);
      const html = markdownInlineToHtml(quoteBody, params.notionMdLinkToWiki);
      draftBlocks.push({
        type: "QUOTE",
        html,
        plainText: stripHtmlToText(html),
        props: {},
      });
      i++;
      continue;
    }

    // 12) Parágrafo padrão
    extractInlineTags(trimmed);
    const html = markdownInlineToHtml(trimmed, params.notionMdLinkToWiki);
    draftBlocks.push({
      type: "PARAGRAPH",
      html,
      plainText: stripHtmlToText(html),
      props: {},
    });
    i++;
  }

  return { title, tags, aliases, draftBlocks };
}

/** Fallback caso o usuário tenha exportado o Notion em HTML em vez de Markdown & CSV */
function parseNotionHtmlForImport(
  rawHtml: string,
  fallbackTitle: string
): { title: string; draftBlocks: ParsedDraftBlock[] } {
  if (typeof DOMParser === "undefined") {
    return {
      title: fallbackTitle,
      draftBlocks: [
        {
          type: "PARAGRAPH",
          html: escapeHtml(stripHtmlToText(rawHtml)),
          plainText: stripHtmlToText(rawHtml),
          props: {},
        },
      ],
    };
  }
  const doc = new DOMParser().parseFromString(rawHtml, "text/html");
  const titleEl = doc.querySelector("h1.page-title, title, h1");
  const title = cleanNotionName(titleEl?.textContent?.trim() || fallbackTitle) || fallbackTitle;
  const body = doc.querySelector(".page-body") ?? doc.body;
  const draftBlocks: ParsedDraftBlock[] = [];

  body.querySelectorAll("h1, h2, h3, p, li, pre, blockquote").forEach((el) => {
    const txt = el.textContent?.trim() ?? "";
    if (!txt) return;
    const tag = el.tagName.toLowerCase();
    if (tag === "h1") {
      draftBlocks.push({ type: "HEADING_1", html: escapeHtml(txt), plainText: txt, props: {} });
    } else if (tag === "h2") {
      draftBlocks.push({ type: "HEADING_2", html: escapeHtml(txt), plainText: txt, props: {} });
    } else if (tag === "h3") {
      draftBlocks.push({ type: "HEADING_3", html: escapeHtml(txt), plainText: txt, props: {} });
    } else if (tag === "pre") {
      draftBlocks.push({
        type: "CODE_BLOCK",
        html: escapeHtml(txt),
        plainText: txt,
        props: { language: "plaintext", wrapLines: true },
      });
    } else if (tag === "blockquote") {
      draftBlocks.push({ type: "QUOTE", html: escapeHtml(txt), plainText: txt, props: {} });
    } else if (tag === "li") {
      const cb = el.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
      if (cb) {
        draftBlocks.push({
          type: "TASK_ITEM",
          html: escapeHtml(txt),
          plainText: txt,
          props: { checked: Boolean(cb.checked) },
        });
      } else {
        draftBlocks.push({
          type: "BULLETED_LIST_ITEM",
          html: escapeHtml(txt),
          plainText: txt,
          props: {},
        });
      }
    } else {
      draftBlocks.push({ type: "PARAGRAPH", html: escapeHtml(txt), plainText: txt, props: {} });
    }
  });

  return { title, draftBlocks };
}

// ============================================================================
// CONVERSOR DE QUADROS `.canvas` DO OBSIDIAN -> SAM CANVAS
// ============================================================================
function mapObsidianCanvasColor(raw?: string): CanvasColorKey {
  switch (String(raw ?? "").trim()) {
    case "1":
      return "rose";
    case "2":
    case "3":
      return "amber";
    case "4":
      return "emerald";
    case "5":
      return "teal";
    case "6":
      return "violet";
    default:
      return "default";
  }
}

function mapObsidianSide(raw?: string): CanvasAnchorSide | undefined {
  if (raw === "top" || raw === "right" || raw === "bottom" || raw === "left") {
    return raw;
  }
  return undefined;
}

// ============================================================================
// IMPORTADOR PRINCIPAL (OBSIDIAN & NOTION -> SNAPSHOT COMPLETO DO SAM)
// ============================================================================
export async function importObsidianOrNotionAsVault(params: {
  source: ExternalImportSource;
  zipFile?: File;
  folderFiles?: File[];
  currentUserId: string;
  currentUserName?: string;
  currentUserEmail?: string;
  /** Quando importando no cofre atual (MERGE_ACTIVE), usa o ID real do cofre para indexar PDFs corretamente */
  targetWorkspaceId?: string;
  onProgress?: (label: string) => void;
}): Promise<ExternalImportResult> {
  const { currentUserId, onProgress } = params;
  onProgress?.("Lendo arquivos...");

  let collected: { files: VirtualImportFile[]; defaultVaultName: string };
  if (params.zipFile) {
    collected = await collectFromZipFile(params.zipFile);
  } else if (params.folderFiles?.length) {
    collected = collectFromFileList(params.folderFiles);
  } else {
    throw new Error("Nenhum arquivo ou pasta selecionado para importação.");
  }

  if (collected.files.length === 0) {
    throw new Error("Nenhum arquivo válido (.md, .canvas, .csv ou mídia) foi encontrado.");
  }

  const detectedSource = detectSource(collected.files, params.source);
  const isNotion = detectedSource === "NOTION";
  const now = new Date().toISOString();
  const workspaceId = params.targetWorkspaceId || generateId("vault");
  const vaultName =
    collected.defaultVaultName ||
    (isNotion ? "Cofre do Notion" : "Cofre do Obsidian");

  const pages: SamPage[] = [];
  const blocks: SamBlock[] = [];
  const databases: SamDatabase[] = [];
  const properties: SamDatabaseProperty[] = [];
  const cellValues: Record<string, Record<string, SamCellValue>> = {};
  const views: SamDatabaseView[] = [];
  const canvases: Record<string, SamCanvasBoardData> = {};

  const stats: ExternalImportStats = {
    sourceDetected: detectedSource,
    folders: 0,
    notes: 0,
    canvases: 0,
    databases: 0,
    mediaFiles: 0,
    linkedWikis: 0,
  };

  // Mapeia arquivos de mídia presentes no ZIP/pasta por caminho e por basename (para resolver ![[img.png]])
  const mediaByFullPath = new Map<string, VirtualImportFile>();
  const mediaByFileName = new Map<string, VirtualImportFile>();
  const uploadedMediaUrlCache = new Map<string, string>();
  const pendingPdfIndexes: Array<{
    file: File;
    pageId: string;
    blockId: string;
    ancestryPath: string;
    fileName: string;
  }> = [];

  for (const f of collected.files) {
    const ext = getExt(f.path);
    if (MEDIA_EXTS.has(ext)) {
      mediaByFullPath.set(f.path.toLowerCase(), f);
      const fname = (f.path.split("/").pop() || f.path).toLowerCase();
      if (!mediaByFileName.has(fname)) mediaByFileName.set(fname, f);
    }
  }

  const resolveMediaFile = (rawRef: string, noteDir: string): VirtualImportFile | null => {
    let decoded = rawRef;
    try {
      decoded = decodeURIComponent(rawRef);
    } catch {
      /* mantém original */
    }
    const clean = normalizePath(decoded.replace(/^\.\//, ""));
    const relCandidate = noteDir ? normalizePath(`${noteDir}/${clean}`) : clean;
    const fname = (clean.split("/").pop() || clean).toLowerCase();
    return (
      mediaByFullPath.get(relCandidate.toLowerCase()) ??
      mediaByFullPath.get(clean.toLowerCase()) ??
      mediaByFileName.get(fname) ??
      null
    );
  };

  const ensureUploadedMedia = async (
    vFile: VirtualImportFile,
    ctx: { pageId: string; blockId: string; ancestryPath: string }
  ): Promise<string | null> => {
    const cacheKey = vFile.path.toLowerCase();
    const cached = uploadedMediaUrlCache.get(cacheKey);
    if (cached) return cached;

    try {
      const realFile = await vFile.getFile();
      const uploaded = await uploadSamFile(realFile);
      let resolvedUrl: string | null = uploaded.ok ? uploaded.url : null;
      let resolvedFileName = uploaded.ok ? uploaded.fileName : realFile.name;

      // Se falhar na Nuvem do SAM (ex.: PDF > 15 MB ou cota cheia), salva localmente no IndexedDB para nunca perder o anexo!
      if (!resolvedUrl) {
        try {
          const savedLocal = await saveLocalMediaBlob(
            realFile,
            realFile.name,
            realFile.type || "application/octet-stream"
          );
          resolvedUrl = savedLocal.url;
          resolvedFileName = realFile.name;
        } catch {
          return null;
        }
      }

      uploadedMediaUrlCache.set(cacheKey, resolvedUrl);
      stats.mediaFiles++;
      if (
        realFile.type === "application/pdf" ||
        realFile.name.toLowerCase().endsWith(".pdf")
      ) {
        pendingPdfIndexes.push({
          file: realFile,
          pageId: ctx.pageId,
          blockId: ctx.blockId,
          ancestryPath: ctx.ancestryPath,
          fileName: resolvedFileName,
        });
      }
      return resolvedUrl;
    } catch {
      return null;
    }
  };

  // Criação hierárquica de pastas
  const folderIdByPath = new Map<string, SamPage>();
  let globalSortIdx = 0;
  const nextSortOrder = () => {
    globalSortIdx++;
    return `a${String(globalSortIdx).padStart(5, "0")}`;
  };

  const ensureFolder = (folderPath: string): SamPage | null => {
    const cleanPath = normalizePath(folderPath);
    if (!cleanPath) return null;
    const existing = folderIdByPath.get(cleanPath.toLowerCase());
    if (existing) return existing;

    const segments = cleanPath.split("/").filter(Boolean);
    let parentPage: SamPage | null = null;
    let builtPath = "";

    for (const rawSeg of segments) {
      builtPath = builtPath ? `${builtPath}/${rawSeg}` : rawSeg;
      const key = builtPath.toLowerCase();
      const found = folderIdByPath.get(key);
      if (found) {
        parentPage = found;
        continue;
      }

      const displayTitle = isNotion ? cleanNotionName(rawSeg) || rawSeg : rawSeg;
      const folderPage: SamPage = {
        id: generateId("folder"),
        workspaceId,
        kind: "FOLDER",
        teamspaceId: null,
        parentPageId: parentPage?.id ?? null,
        parentDatabaseId: null,
        parentItemPageId: null,
        ancestryPath: parentPage
          ? `${parentPage.ancestryPath}${parentPage.id}/`
          : "/",
        sortOrder: nextSortOrder(),
        title: displayTitle,
        visibility: "WORKSPACE",
        iconType: "LUCIDE",
        iconValue: "folder",
        coverType: "NONE",
        coverValue: null,
        coverPositionY: 50,
        fontFamily: "SANS",
        smallText: false,
        fullWidth: false,
        isLocked: false,
        showBacklinks: false,
        showTableOfContents: false,
        isFavorite: false,
        isTemplate: false,
        isInTrash: false,
        ownerId: currentUserId,
        createdById: currentUserId,
        lastEditedById: currentUserId,
        createdAt: now,
        updatedAt: now,
      };
      pages.push(folderPage);
      folderIdByPath.set(key, folderPage);
      stats.folders++;
      parentPage = folderPage;
    }

    return parentPage;
  };

  // Mapeamentos para resolver [[wikilinks]] e links do Notion na Fase 2
  const pageByRelPath = new Map<string, SamPage>();
  const pageByCleanTitle = new Map<string, SamPage>();

  const registerPageLookup = (relPath: string, page: SamPage) => {
    const noExt = normalizePath(relPath).replace(/\.[^.]+$/, "").toLowerCase();
    pageByRelPath.set(noExt, page);
    pageByRelPath.set(normalizePath(relPath).toLowerCase(), page);
    const tKey = page.title.trim().toLowerCase();
    if (tKey && !pageByCleanTitle.has(tKey)) {
      pageByCleanTitle.set(tKey, page);
    }
    for (const al of page.aliases ?? []) {
      const ak = al.trim().toLowerCase();
      if (ak && !pageByCleanTitle.has(ak)) pageByCleanTitle.set(ak, page);
    }
  };

  // Separa arquivos por tipo (desduplicando *_all.csv do Notion quando existe .csv principal)
  const mdFiles: VirtualImportFile[] = [];
  const htmlFiles: VirtualImportFile[] = [];
  const canvasFiles: VirtualImportFile[] = [];
  const csvFiles: VirtualImportFile[] = [];
  const csvPathsLower = new Set(
    collected.files
      .filter((f) => getExt(f.path) === ".csv")
      .map((f) => f.path.toLowerCase())
  );

  for (const f of collected.files) {
    const ext = getExt(f.path);
    if (ext === ".md" || ext === ".markdown" || ext === ".txt") {
      mdFiles.push(f);
    } else if (ext === ".html" || ext === ".htm") {
      htmlFiles.push(f);
    } else if (ext === ".canvas") {
      canvasFiles.push(f);
    } else if (ext === ".csv") {
      const lower = f.path.toLowerCase();
      if (lower.endsWith("_all.csv")) {
        const mainSibling = lower.replace(/_all\.csv$/, ".csv");
        if (csvPathsLower.has(mainSibling)) continue;
      }
      csvFiles.push(f);
    }
  }

  const notionMdLinkToWiki = (label: string, href: string): string | null => {
    if (/^(https?:|mailto:|tel:|#)/i.test(href)) return null;
    const cleanHref = href.split("#")[0];
    if (!/\.(md|markdown|html|htm)$/i.test(cleanHref)) return null;
    let decoded = cleanHref;
    try {
      decoded = decodeURIComponent(cleanHref);
    } catch {
      /* mantém */
    }
    const targetName = cleanNotionName(getBaseName(decoded));
    const cleanLabel = label.trim();
    if (!targetName) return null;
    return cleanLabel && cleanLabel.toLowerCase() !== targetName.toLowerCase()
      ? `[[${targetName}|${cleanLabel}]]`
      : `[[${targetName}]]`;
  };

  // --------------------------------------------------------------------------
  // FASE 1A: IMPORTAR TODAS AS NOTAS (.md / .txt / .html)
  // --------------------------------------------------------------------------
  const totalNoteFiles = mdFiles.length + htmlFiles.length;
  for (let idx = 0; idx < mdFiles.length; idx++) {
    const f = mdFiles[idx];
    if (idx === 0 || idx % 15 === 0) {
      onProgress?.(`Importando notas (${idx + 1}/${totalNoteFiles})...`);
    }

    const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
    const parentFolder = ensureFolder(dir);
    const rawBase = getBaseName(f.path);
    const fallbackTitle = isNotion ? cleanNotionName(rawBase) || rawBase : rawBase;
    const rawText = await f.getText();

    const parsed = parseRichMarkdownForImport({
      rawMarkdown: rawText,
      fallbackTitle,
      isNotion,
      notionMdLinkToWiki,
    });

    const pageId = generateId("page");
    const ancestryPath = parentFolder
      ? `${parentFolder.ancestryPath}${parentFolder.id}/`
      : "/";

    const page: SamPage = {
      id: pageId,
      workspaceId,
      kind: "NOTE",
      teamspaceId: null,
      parentPageId: parentFolder?.id ?? null,
      parentDatabaseId: null,
      parentItemPageId: null,
      ancestryPath,
      sortOrder: nextSortOrder(),
      title: parsed.title || fallbackTitle,
      aliases: parsed.aliases.length ? parsed.aliases : undefined,
      tags: parsed.tags.length ? parsed.tags : undefined,
      visibility: "WORKSPACE",
      iconType: "LUCIDE",
      iconValue: "file",
      coverType: "NONE",
      coverValue: null,
      coverPositionY: 50,
      fontFamily: "SANS",
      smallText: false,
      fullWidth: false,
      isLocked: false,
      showBacklinks: true,
      showTableOfContents: false,
      isFavorite: false,
      isTemplate: false,
      isInTrash: false,
      ownerId: currentUserId,
      createdById: currentUserId,
      lastEditedById: currentUserId,
      createdAt: now,
      updatedAt: now,
    };

    pages.push(page);
    registerPageLookup(f.path, page);
    stats.notes++;

    const drafts =
      parsed.draftBlocks.length > 0
        ? parsed.draftBlocks
        : [{ type: "PARAGRAPH" as const, html: "", plainText: "", props: {} }];
    const ranks = rankSequence(drafts.length);

    for (let bIdx = 0; bIdx < drafts.length; bIdx++) {
      const d = drafts[bIdx];
      const blkId = generateId("blk");
      const finalProps = { ...d.props };

      if (d.pendingMediaRef) {
        const matchedMedia = resolveMediaFile(d.pendingMediaRef, dir);
        if (matchedMedia) {
          const uploadedUrl = await ensureUploadedMedia(matchedMedia, {
            pageId,
            blockId: blkId,
            ancestryPath,
          });
          if (uploadedUrl) {
            finalProps.url = uploadedUrl;
          }
        }
      }

      blocks.push({
        id: blkId,
        pageId,
        parentBlockId: null,
        type: d.type,
        sortOrder: ranks[bIdx],
        html: d.html,
        plainText: d.plainText,
        props: finalProps,
        createdById: currentUserId,
        lastEditedById: currentUserId,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  for (let idx = 0; idx < htmlFiles.length; idx++) {
    const f = htmlFiles[idx];
    const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
    const parentFolder = ensureFolder(dir);
    const rawBase = getBaseName(f.path);
    const fallbackTitle = isNotion ? cleanNotionName(rawBase) || rawBase : rawBase;
    const rawHtml = await f.getText();
    const parsed = parseNotionHtmlForImport(rawHtml, fallbackTitle);

    const pageId = generateId("page");
    const ancestryPath = parentFolder
      ? `${parentFolder.ancestryPath}${parentFolder.id}/`
      : "/";
    const page: SamPage = {
      id: pageId,
      workspaceId,
      kind: "NOTE",
      teamspaceId: null,
      parentPageId: parentFolder?.id ?? null,
      parentDatabaseId: null,
      parentItemPageId: null,
      ancestryPath,
      sortOrder: nextSortOrder(),
      title: parsed.title,
      visibility: "WORKSPACE",
      iconType: "LUCIDE",
      iconValue: "file",
      coverType: "NONE",
      coverValue: null,
      coverPositionY: 50,
      fontFamily: "SANS",
      smallText: false,
      fullWidth: false,
      isLocked: false,
      showBacklinks: true,
      showTableOfContents: false,
      isFavorite: false,
      isTemplate: false,
      isInTrash: false,
      ownerId: currentUserId,
      createdById: currentUserId,
      lastEditedById: currentUserId,
      createdAt: now,
      updatedAt: now,
    };
    pages.push(page);
    registerPageLookup(f.path, page);
    stats.notes++;

    const drafts =
      parsed.draftBlocks.length > 0
        ? parsed.draftBlocks
        : [{ type: "PARAGRAPH" as const, html: "", plainText: "", props: {} }];
    const ranks = rankSequence(drafts.length);
    drafts.forEach((d, bIdx) => {
      blocks.push({
        id: generateId("blk"),
        pageId,
        parentBlockId: null,
        type: d.type,
        sortOrder: ranks[bIdx],
        html: d.html,
        plainText: d.plainText,
        props: d.props,
        createdById: currentUserId,
        lastEditedById: currentUserId,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  // --------------------------------------------------------------------------
  // FASE 1B: IMPORTAR COLEÇÕES / BANCOS DE DADOS (.csv do Notion)
  // --------------------------------------------------------------------------
  for (let idx = 0; idx < csvFiles.length; idx++) {
    const f = csvFiles[idx];
    onProgress?.(`Importando coleções (${idx + 1}/${csvFiles.length})...`);
    const csvText = await f.getText();
    const parsedCsv = parseCsvForDatabase(csvText);
    if (parsedCsv.columns.length === 0) continue;

    const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
    const parentFolder = ensureFolder(dir);
    const rawBase = getBaseName(f.path);
    const dbTitle = isNotion ? cleanNotionName(rawBase) || rawBase : rawBase;

    const hostPageId = generateId("page");
    const dbId = generateId("db");
    const hostAncestry = parentFolder
      ? `${parentFolder.ancestryPath}${parentFolder.id}/`
      : "/";

    const hostPage: SamPage = {
      id: hostPageId,
      workspaceId,
      kind: "COLLECTION",
      teamspaceId: null,
      parentPageId: parentFolder?.id ?? null,
      parentDatabaseId: null,
      parentItemPageId: null,
      ancestryPath: hostAncestry,
      sortOrder: nextSortOrder(),
      title: dbTitle,
      visibility: "WORKSPACE",
      iconType: "LUCIDE",
      iconValue: "database",
      coverType: "NONE",
      coverValue: null,
      coverPositionY: 50,
      fontFamily: "SANS",
      smallText: false,
      fullWidth: true,
      isLocked: false,
      showBacklinks: false,
      showTableOfContents: false,
      isFavorite: false,
      isTemplate: false,
      isInTrash: false,
      ownerId: currentUserId,
      createdById: currentUserId,
      lastEditedById: currentUserId,
      createdAt: now,
      updatedAt: now,
    };
    pages.push(hostPage);
    registerPageLookup(f.path, hostPage);

    databases.push({
      id: dbId,
      workspaceId,
      hostPageId,
      displayMode: "FULL_PAGE",
      name: dbTitle,
      iconValue: "database",
      autoIdPrefix: dbTitle.slice(0, 3).toUpperCase() || "DB",
      autoIdCounter: parsedCsv.rows.length,
      isSubItemsEnabled: false,
      isInTrash: false,
      createdAt: now,
      updatedAt: now,
    });

    const optionColors: SamColorToken[] = [
      "cobalt",
      "emerald",
      "amber",
      "violet",
      "teal",
      "orange",
      "magenta",
      "crimson",
    ];
    const propRanks = rankSequence(parsedCsv.columns.length);
    const createdProps: SamDatabaseProperty[] = parsedCsv.columns.map((col, cIdx) => {
      const optRanks = rankSequence((col.options ?? []).length);
      const options = (col.options ?? []).map((optName, oIdx) => ({
        id: generateId("opt"),
        name: optName,
        color: optionColors[oIdx % optionColors.length],
        sortOrder: optRanks[oIdx],
      }));
      return {
        id: generateId("prop"),
        databaseId: dbId,
        name: col.name,
        type: col.type,
        sortOrder: propRanks[cIdx],
        options,
      };
    });
    properties.push(...createdProps);

    const rowRanks = rankSequence(parsedCsv.rows.length);
    parsedCsv.rows.forEach((row, rIdx) => {
      const itemPageId = generateId("item");
      const itemPage: SamPage = {
        id: itemPageId,
        workspaceId,
        kind: "NOTE",
        teamspaceId: null,
        parentPageId: hostPageId,
        parentDatabaseId: dbId,
        parentItemPageId: null,
        ancestryPath: `${hostAncestry}${hostPageId}/`,
        sortOrder: rowRanks[rIdx],
        title: row.title || `Item ${rIdx + 1}`,
        visibility: "WORKSPACE",
        iconType: "LUCIDE",
        iconValue: "file",
        coverType: "NONE",
        coverValue: null,
        coverPositionY: 50,
        fontFamily: "SANS",
        smallText: false,
        fullWidth: false,
        isLocked: false,
        showBacklinks: false,
        showTableOfContents: false,
        isFavorite: false,
        isTemplate: false,
        autoIdNumber: rIdx + 1,
        isInTrash: false,
        ownerId: currentUserId,
        createdById: currentUserId,
        lastEditedById: currentUserId,
        createdAt: now,
        updatedAt: now,
      };
      pages.push(itemPage);

      const rowCells: Record<string, SamCellValue> = {};
      createdProps.forEach((prop, cIdx) => {
        if (cIdx === 0) return;
        const rawCell = row.cells[cIdx];
        if (!rawCell) return;
        if (prop.type === "SELECT" && rawCell.text) {
          const foundOpt = prop.options.find((o) => o.name === rawCell.text);
          if (foundOpt) {
            rowCells[prop.id] = { optionId: foundOpt.id };
            return;
          }
        }
        rowCells[prop.id] = rawCell;
      });
      cellValues[itemPageId] = rowCells;
    });

    const firstSelect = createdProps.find((p) => p.type === "SELECT");
    const baseVisibleProps = createdProps.map((p, pIdx) => ({
      propertyId: p.id,
      visible: true,
      widthPx: pIdx === 0 ? 240 : 160,
    }));
    views.push({
      id: generateId("view"),
      databaseId: dbId,
      hostPageId,
      isLinkedView: false,
      name: "Tabela",
      type: "TABLE",
      sortOrder: "a0",
      filterTree: {
        kind: "GROUP",
        id: generateId("fg"),
        logicalOperator: "AND",
        children: [],
      },
      sorts: [],
      visibleProperties: baseVisibleProps,
      calculations: {},
      layoutOptions: {},
    });
    if (firstSelect) {
      views.push({
        id: generateId("view"),
        databaseId: dbId,
        hostPageId,
        isLinkedView: false,
        name: "Quadro",
        type: "BOARD",
        sortOrder: "a1",
        filterTree: {
          kind: "GROUP",
          id: generateId("fg"),
          logicalOperator: "AND",
          children: [],
        },
        sorts: [],
        groupByPropertyId: firstSelect.id,
        visibleProperties: baseVisibleProps.slice(0, 5),
        calculations: {},
        layoutOptions: {},
      });
    }
    stats.databases++;
  }

  // --------------------------------------------------------------------------
  // FASE 1C: IMPORTAR QUADROS `.canvas` DO OBSIDIAN -> SAM CANVAS
  // --------------------------------------------------------------------------
  for (let idx = 0; idx < canvasFiles.length; idx++) {
    const f = canvasFiles[idx];
    onProgress?.(`Importando quadros Canvas (${idx + 1}/${canvasFiles.length})...`);
    try {
      const rawJson = JSON.parse(await f.getText()) as {
        nodes?: Array<{
          id?: string;
          type?: string;
          x?: number;
          y?: number;
          width?: number;
          height?: number;
          color?: string;
          text?: string;
          label?: string;
          file?: string;
          url?: string;
        }>;
        edges?: Array<{
          id?: string;
          fromNode?: string;
          toNode?: string;
          fromSide?: string;
          toSide?: string;
          color?: string;
          label?: string;
        }>;
      };

      const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
      const parentFolder = ensureFolder(dir);
      const canvasTitle = getBaseName(f.path);
      const canvasPageId = generateId("canvas");
      const ancestryPath = parentFolder
        ? `${parentFolder.ancestryPath}${parentFolder.id}/`
        : "/";

      const canvasPage: SamPage = {
        id: canvasPageId,
        workspaceId,
        kind: "CANVAS",
        teamspaceId: null,
        parentPageId: parentFolder?.id ?? null,
        parentDatabaseId: null,
        parentItemPageId: null,
        ancestryPath,
        sortOrder: nextSortOrder(),
        title: canvasTitle,
        visibility: "WORKSPACE",
        iconType: "LUCIDE",
        iconValue: "canvas",
        coverType: "NONE",
        coverValue: null,
        coverPositionY: 50,
        fontFamily: "SANS",
        smallText: false,
        fullWidth: true,
        isLocked: false,
        showBacklinks: true,
        showTableOfContents: false,
        isFavorite: false,
        isTemplate: false,
        isInTrash: false,
        ownerId: currentUserId,
        createdById: currentUserId,
        lastEditedById: currentUserId,
        createdAt: now,
        updatedAt: now,
      };
      pages.push(canvasPage);
      registerPageLookup(f.path, canvasPage);

      const nodeIdMap = new Map<string, string>();
      const samNodes: SamCanvasNode[] = [];

      for (const n of rawJson.nodes ?? []) {
        const newNodeId = generateId("cnode");
        if (n.id) nodeIdMap.set(n.id, newNodeId);
        const color = mapObsidianCanvasColor(n.color);
        const x = Number.isFinite(n.x) ? Math.round(n.x!) : 80;
        const y = Number.isFinite(n.y) ? Math.round(n.y!) : 80;
        const width = Math.max(170, Math.round(n.width ?? 260));
        const height = Math.max(90, Math.round(n.height ?? 160));

        if (n.type === "group") {
          samNodes.push({
            id: newNodeId,
            canvasPageId,
            type: "GROUP_CARD",
            x,
            y,
            width,
            height,
            color,
            title: n.label || "Grupo",
          });
        } else if (n.type === "link" && n.url) {
          samNodes.push({
            id: newNodeId,
            canvasPageId,
            type: "WEBSITE_CARD",
            x,
            y,
            width,
            height,
            color,
            title: n.url,
            url: sanitizeHrefUrl(n.url),
          });
        } else if (n.type === "file" && n.file) {
          const ext = getExt(n.file);
          if (IMAGE_EXTS.has(ext) || ext === ".pdf") {
            const mediaFile = resolveMediaFile(n.file, dir);
            const url = mediaFile
              ? await ensureUploadedMedia(mediaFile, {
                  pageId: canvasPageId,
                  blockId: newNodeId,
                  ancestryPath,
                })
              : null;
            samNodes.push({
              id: newNodeId,
              canvasPageId,
              type: ext === ".pdf" ? "PDF_CARD" : "IMAGE_CARD",
              x,
              y,
              width,
              height,
              color: ext === ".pdf" ? "rose" : "emerald",
              title: n.file.split("/").pop() || n.file,
              url: url ?? undefined,
            });
          } else {
            const cleanTarget = normalizePath(n.file).replace(/\.[^.]+$/, "").toLowerCase();
            const linked =
              pageByRelPath.get(cleanTarget) ??
              pageByCleanTitle.get(getBaseName(n.file).toLowerCase());
            samNodes.push({
              id: newNodeId,
              canvasPageId,
              type: linked ? "NOTE_CARD" : "TEXT_CARD",
              x,
              y,
              width,
              height,
              color,
              title: linked?.title ?? getBaseName(n.file),
              hasHeader: true,
              linkedPageId: linked?.id ?? null,
              text: linked ? "" : n.file,
            });
          }
        } else {
          samNodes.push({
            id: newNodeId,
            canvasPageId,
            type: "TEXT_CARD",
            x,
            y,
            width,
            height,
            color,
            hasHeader: false,
            title: "",
            text: n.text ?? "",
          });
        }
      }

      const samEdges: SamCanvasEdge[] = [];
      for (const e of rawJson.edges ?? []) {
        const fromId = e.fromNode ? nodeIdMap.get(e.fromNode) : undefined;
        const toId = e.toNode ? nodeIdMap.get(e.toNode) : undefined;
        if (!fromId || !toId) continue;
        samEdges.push({
          id: generateId("cedge"),
          canvasPageId,
          fromNodeId: fromId,
          toNodeId: toId,
          fromSide: mapObsidianSide(e.fromSide),
          toSide: mapObsidianSide(e.toSide),
          color: mapObsidianCanvasColor(e.color),
          label: e.label || undefined,
        });
      }

      canvases[canvasPageId] = {
        nodes: samNodes,
        edges: samEdges,
        viewport: { x: 40, y: 30, zoom: 1 },
      };
      stats.canvases++;
    } catch {
      // Ignora arquivo .canvas inválido
    }
  }

  // --------------------------------------------------------------------------
  // FASE 2: RESOLVER TODOS OS [[WIKILINKS]] E LINKS INTERNOS ENTRE NOTAS
  // --------------------------------------------------------------------------
  onProgress?.("Conectando links [[ ]] e montando busca da IA...");
  for (const blk of blocks) {
    if (!blk.html.includes("[[") || !blk.html.includes("]]")) continue;
    blk.html = blk.html.replace(
      /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g,
      (_full, rawTarget, rawLabel) => {
        const rawT = String(rawTarget).split("#")[0].trim();
        const label = String(rawLabel ?? rawT.split("/").pop() ?? rawT).trim();
        if (!rawT) return _full;

        const cleanKey = normalizePath(rawT).replace(/\.[^.]+$/, "").toLowerCase();
        const baseKey = (cleanKey.split("/").pop() || cleanKey).trim();
        const found =
          pageByRelPath.get(cleanKey) ??
          pageByCleanTitle.get(baseKey) ??
          pageByCleanTitle.get(cleanNotionName(baseKey).toLowerCase());

        stats.linkedWikis++;
        if (found) {
          return buildWikiHyperlinkHtml({
            pageId: found.id,
            targetTitle: found.title,
            displayText: label,
          });
        }
        return buildWikiHyperlinkHtml({
          pageId: null,
          targetTitle: rawT.split("/").pop() || rawT,
          displayText: label,
        });
      }
    );
  }

  // Indexa todas as notas importadas para a IA responder imediatamente!
  const ragChunks: SamRagChunk[] = [];
  for (const p of pages) {
    if (p.isInTrash || p.kind === "FOLDER") continue;
    const pBlocks = blocks.filter((b) => b.pageId === p.id);
    const chunks = buildSemanticChunksForPage({
      page: p,
      pageBlocks: pBlocks,
      syncedContainers: [],
      databases,
      properties,
      rowCells: cellValues[p.id],
      canvasData: canvases[p.id],
    });
    ragChunks.push(...chunks);
  }

  // Dispara indexação de PDFs importados em segundo plano (sem travar a importação!)
  if (pendingPdfIndexes.length > 0) {
    void (async () => {
      for (const item of pendingPdfIndexes) {
        try {
          await indexPdfFileForAi({
            file: item.file,
            workspaceId,
            pageId: item.pageId,
            blockId: item.blockId,
            ancestryPath: item.ancestryPath,
            fileName: item.fileName,
          });
        } catch {
          // Usuário ainda pode clicar em "Indexar para IA" no bloco do PDF
        }
      }
    })();
  }

  const firstContentPage =
    pages.find((p) => p.kind === "NOTE" && !p.parentDatabaseId) ??
    pages.find((p) => p.kind === "CANVAS" || p.kind === "COLLECTION") ??
    pages[0];

  const paneId = generateId("pane");
  const tabId = generateId("tab");
  const snapshot: SamWorkspaceSnapshot = {
    schemaVersion: 2,
    workspace: {
      id: workspaceId,
      name: vaultName,
      slug:
        vaultName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || workspaceId,
      iconValue: isNotion ? "book" : "sparkles",
    },
    currentUserId,
    users: [
      {
        id: currentUserId,
        name: params.currentUserName || "Você",
        email: params.currentUserEmail || "",
        avatarColor: "#A82D26",
        role: "OWNER",
      },
    ],
    teamspaces: [],
    pages,
    blocks,
    syncedContainers: [],
    databases,
    properties,
    cellValues,
    views,
    canvases,
    windowState: firstContentPage
      ? {
          splitDirection: "NONE",
          splitRatio: 0.5,
          focusedPaneId: paneId,
          savedLayouts: [],
          panes: [
            {
              id: paneId,
              activeTabId: tabId,
              tabs: [
                {
                  id: tabId,
                  kind: "PAGE",
                  pageId: firstContentPage.id,
                  title: firstContentPage.title,
                  icon: firstContentPage.iconValue ?? "file",
                  pinned: false,
                },
              ],
            },
          ],
        }
      : undefined,
    comments: [],
    versions: [],
    reminders: [],
    ragChunks,
    aiConversations: [
      {
        id: generateId("conv"),
        title: "Conversa com o Assistente",
        scopeType: "WORKSPACE",
        scopePageId: null,
        scopeDatabaseId: null,
        updatedAt: now,
        messages: [
          {
            id: "msg_init_imported",
            role: "assistant",
            content:
              "Oi! Seu cofre foi importado e já está pronto — pode perguntar qualquer coisa sobre suas notas ou arquivos daqui.",
            groundedFound: true,
            createdAt: now,
          },
        ],
      },
    ],
  };

  return { snapshot, vaultName, stats };
}
