import fs from "node:fs/promises";
import path from "node:path";
import type {
  CanvasColorKey,
  SamBlock,
  SamCanvasBoardData,
  SamCanvasEdge,
  SamCanvasNode,
  SamMultiVaultStorage,
  SamPage,
  SamVaultMeta,
  SamWorkspaceSnapshot,
} from "@/types/workspace";
import { exportPageToMarkdown, parseMarkdownToBlocks } from "@/lib/import-export/converters";
import { buildSemanticChunksForPage } from "@/lib/ai/rag/indexer";
import { generateId } from "@/lib/utils/cn";
import { rankSequence } from "@/lib/utils/fractional";
import { buildWikiHyperlinkHtml } from "@/lib/utils/wiki-links";

/**
 * Motor de Sistema de Arquivos Real (.md + .canvas padrão JSON Canvas 1.0) no Disco X:
 * - Sincroniza automaticamente cada Cofre com pastas reais e arquivos `.md` / `.canvas`
 *   em `X:/sam/Cofres/<Nome do Cofre>/...`
 * - Permite abrir qualquer pasta existente de notas `.md` e `.canvas` (compatível com
 *   estruturas de pastas Markdown/Obsidian: frontmatter YAML, [[wikilinks]], #tags e .canvas).
 */

export const DEFAULT_VAULTS_FS_ROOT =
  process.env.SAM_VAULTS_DIR || "X:/sam/Cofres";

function sanitizeFileSegment(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "Sem titulo";
}

const COLOR_TO_JSON_CANVAS: Record<CanvasColorKey, string> = {
  default: "0",
  rose: "1",
  amber: "2",
  emerald: "4",
  teal: "5",
  cobalt: "5",
  violet: "6",
};

const JSON_CANVAS_TO_COLOR: Record<string, CanvasColorKey> = {
  "1": "rose",
  "2": "amber",
  "3": "amber",
  "4": "emerald",
  "5": "teal",
  "6": "violet",
};

/**
 * Gera o conteúdo `.md` real com YAML Frontmatter limpo (aliases, tags, icone, favorito)
 */
export function serializeNoteToRealMarkdownFile(
  page: SamPage,
  blocks: SamBlock[]
): string {
  const fmLines: string[] = ["---"];
  if (page.iconValue) fmLines.push(`icon: "${page.iconValue}"`);
  if (page.isFavorite) fmLines.push(`favorite: true`);
  if (page.aliases && page.aliases.length > 0) {
    fmLines.push(
      `aliases: [${page.aliases.map((a) => `"${a.replace(/"/g, '\\"')}"`).join(", ")}]`
    );
  }
  if (page.tags && page.tags.length > 0) {
    fmLines.push(
      `tags: [${page.tags.map((t) => `"${t.replace(/"/g, '\\"')}"`).join(", ")}]`
    );
  }
  fmLines.push("---", "");

  const body = exportPageToMarkdown(page, blocks)
    // Remove o H1 duplicado do topo para manter o arquivo .md limpo como no Obsidian
    .replace(/^#\s+[^\n]+\n+/, "")
    .replace(/^\*Apelidos:[^\n]+\n?/m, "")
    .replace(/^\*Tags:[^\n]+\n?/m, "")
    .trim();

  return `${fmLines.join("\n")}${body}\n`;
}

/**
 * Serializa um Quadro Branco para o formato aberto JSON Canvas 1.0 (`.canvas`)
 */
export function serializeBoardToJsonCanvas(
  board: SamCanvasBoardData,
  pagesMap: Map<string, SamPage>
): string {
  const jsonCanvas = {
    nodes: board.nodes.map((n) => {
      if (n.type === "NOTE_CARD" && n.linkedPageId) {
        const linked = pagesMap.get(n.linkedPageId);
        return {
          id: n.id,
          type: "file",
          file: `${sanitizeFileSegment(linked?.title ?? n.title ?? "Nota")}.md`,
          x: n.x,
          y: n.y,
          width: n.width,
          height: n.height,
          color: COLOR_TO_JSON_CANVAS[n.color] ?? "5",
        };
      }
      if (n.type === "WEBSITE_CARD") {
        return {
          id: n.id,
          type: "link",
          url: n.url ?? "",
          x: n.x,
          y: n.y,
          width: n.width,
          height: n.height,
          color: COLOR_TO_JSON_CANVAS[n.color] ?? "5",
        };
      }
      return {
        id: n.id,
        type: "text",
        text: n.title ? `### ${n.title}\n${n.text ?? ""}` : (n.text ?? ""),
        x: n.x,
        y: n.y,
        width: n.width,
        height: n.height,
        color: COLOR_TO_JSON_CANVAS[n.color] ?? "5",
      };
    }),
    edges: board.edges.map((e) => ({
      id: e.id,
      fromNode: e.fromNodeId,
      toNode: e.toNodeId,
      color: COLOR_TO_JSON_CANVAS[e.color] ?? "5",
      label: e.label ?? "",
    })),
  };

  return JSON.stringify(jsonCanvas, null, 2);
}

/**
 * Espelha todas as pastas, notas (.md) e quadros (.canvas) do Cofre no Disco X:
 */
export async function syncVaultSnapshotToDiskFolder(
  vaultMeta: SamVaultMeta & { diskPath?: string },
  snapshot: SamWorkspaceSnapshot
): Promise<string> {
  const vaultFolder =
    vaultMeta.diskPath ||
    path.join(DEFAULT_VAULTS_FS_ROOT, sanitizeFileSegment(vaultMeta.name));

  await fs.mkdir(vaultFolder, { recursive: true });

  const activePages = snapshot.pages.filter(
    (p) => !p.isInTrash && !p.isTemplate && !p.parentDatabaseId
  );
  const pagesById = new Map(activePages.map((p) => [p.id, p]));

  const resolveFolderRelativePath = (page: SamPage): string => {
    const segments: string[] = [];
    let cursor = page.parentPageId ? pagesById.get(page.parentPageId) : undefined;
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor.id)) {
      visited.add(cursor.id);
      segments.unshift(sanitizeFileSegment(cursor.title));
      cursor = cursor.parentPageId
        ? pagesById.get(cursor.parentPageId)
        : undefined;
    }
    return segments.length > 0 ? path.join(...segments) : "";
  };

  const expectedFiles = new Set<string>();
  const expectedDirs = new Set<string>([
    path.resolve(vaultFolder).toLowerCase(),
  ]);

  const markExpectedDirWithParents = (dirPath: string) => {
    let curr = path.resolve(dirPath);
    const rootLower = path.resolve(vaultFolder).toLowerCase();
    const rootWithSep = rootLower.endsWith(path.sep)
      ? rootLower
      : `${rootLower}${path.sep}`;
    while (
      curr.toLowerCase() === rootLower ||
      curr.toLowerCase().startsWith(rootWithSep)
    ) {
      expectedDirs.add(curr.toLowerCase());
      if (curr.toLowerCase() === rootLower) break;
      const parent = path.dirname(curr);
      if (parent === curr) break;
      curr = parent;
    }
  };

  // 1. Cria todas as pastas e subpastas reais
  for (const page of activePages) {
    if (page.kind === "FOLDER") {
      const parentRel = resolveFolderRelativePath(page);
      const folderFullPath = path.join(
        vaultFolder,
        parentRel,
        sanitizeFileSegment(page.title)
      );
      await fs.mkdir(folderFullPath, { recursive: true });
      markExpectedDirWithParents(folderFullPath);
    }
  }

  // 2. Grava notas como arquivos `.md` reais e quadros como `.canvas` reais
  for (const page of activePages) {
    if (page.kind === "FOLDER") continue;
    const parentRel = resolveFolderRelativePath(page);
    const targetDir = parentRel ? path.join(vaultFolder, parentRel) : vaultFolder;
    await fs.mkdir(targetDir, { recursive: true });
    markExpectedDirWithParents(targetDir);

    if (page.kind === "CANVAS") {
      const board = snapshot.canvases?.[page.id] ?? { nodes: [], edges: [] };
      const canvasJson = serializeBoardToJsonCanvas(board, pagesById);
      const filePath = path.join(
        targetDir,
        `${sanitizeFileSegment(page.title)}.canvas`
      );
      await fs.writeFile(filePath, canvasJson, "utf-8");
      expectedFiles.add(path.resolve(filePath).toLowerCase());
    } else if (page.kind === "NOTE" || !page.kind) {
      const pageBlocks = snapshot.blocks.filter((b) => b.pageId === page.id);
      const mdContent = serializeNoteToRealMarkdownFile(page, pageBlocks);
      const filePath = path.join(
        targetDir,
        `${sanitizeFileSegment(page.title)}.md`
      );
      await fs.writeFile(filePath, mdContent, "utf-8");
      expectedFiles.add(path.resolve(filePath).toLowerCase());
    }
  }

  // 3. Remove arquivos .md/.canvas antigos e pastas vazias após mover ou renomear itens
  const pruneMovedFilesAndFolders = async (dirPath: string) => {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.resolve(dirPath, entry.name);
      if (entry.isDirectory()) {
        await pruneMovedFilesAndFolders(full);
        if (!expectedDirs.has(full.toLowerCase())) {
          const remaining = await fs.readdir(full);
          if (remaining.length === 0) {
            await fs.rmdir(full).catch(() => {});
          }
        }
      } else if (
        entry.isFile() &&
        /\.(md|canvas)$/i.test(entry.name) &&
        !expectedFiles.has(full.toLowerCase())
      ) {
        await fs.unlink(full).catch(() => {});
      }
    }
  };

  await pruneMovedFilesAndFolders(vaultFolder).catch(() => {});

  return vaultFolder;
}

export async function syncAllVaultsToDisk(
  storage: SamMultiVaultStorage
): Promise<void> {
  for (const meta of storage.vaultsMeta) {
    const snap = storage.vaultSnapshots[meta.id];
    if (snap) {
      await syncVaultSnapshotToDiskFolder(meta, snap);
    }
  }
}

/**
 * Lê Frontmatter YAML de um arquivo `.md` (compatível com notas do Obsidian)
 */
function parseFrontmatterAndBody(rawMd: string): {
  aliases: string[];
  tags: string[];
  icon?: string;
  favorite: boolean;
  body: string;
} {
  let aliases: string[] = [];
  let tags: string[] = [];
  let icon: string | undefined;
  let favorite = false;
  let body = rawMd;

  const fmMatch = rawMd.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (fmMatch) {
    const yaml = fmMatch[1];
    body = fmMatch[2];

    const parseYamlList = (key: string): string[] => {
      const inlineMatch = yaml.match(
        new RegExp(`^${key}:\\s*\\[(.*?)\\]`, "m")
      );
      if (inlineMatch) {
        return inlineMatch[1]
          .split(",")
          .map((s) => s.trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
      }
      const multiMatch = yaml.match(
        new RegExp(`^${key}:\\s*\\r?\\n((?:\\s*-\\s*.+\\r?\\n?)+)`, "m")
      );
      if (multiMatch) {
        return multiMatch[1]
          .split(/\r?\n/)
          .map((l) => l.replace(/^\s*-\s*/, "").trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
      }
      return [];
    };

    aliases = parseYamlList("aliases");
    tags = parseYamlList("tags").map((t) => t.replace(/^#/, "").toLowerCase());

    const iconM = yaml.match(/^icon:\s*["']?([^"'\r\n]+)["']?/m);
    if (iconM) icon = iconM[1].trim();
    if (/^favorite:\s*true/m.test(yaml)) favorite = true;
  }

  // Extrai também #tags escritas diretamente no corpo da nota
  const inlineTagMatches = body.match(/(?:^|\s)#([a-zA-Z0-9À-ÿ_-]{2,24})/g);
  if (inlineTagMatches) {
    for (const m of inlineTagMatches) {
      const clean = m.trim().slice(1).toLowerCase();
      if (!tags.includes(clean)) tags.push(clean);
    }
  }

  // Converte callouts estilo Obsidian `> [!info] Título` em citação enriquecida legível
  body = body.replace(
    /^>\s*\[!([a-zA-Z]+)\]\s*(.*)$/gm,
    (_, kind, title) => `> 💡 **[${String(kind).toUpperCase()}]** ${title}`
  );

  return { aliases, tags, icon, favorite, body };
}

/**
 * Importa / Monta qualquer pasta existente no computador (ex: um Cofre de arquivos `.md` e `.canvas`)
 * transformando-a em um Cofre completo do SAM com busca vetorial, grafo e Chatbot de IA!
 */
export async function importFolderAsSamVault(params: {
  folderPath: string;
  vaultName?: string;
  icon?: string;
}): Promise<{ meta: SamVaultMeta; snapshot: SamWorkspaceSnapshot }> {
  const resolvedRoot = path.resolve(params.folderPath);
  const stat = await fs.stat(resolvedRoot);
  if (!stat.isDirectory()) {
    throw new Error("O caminho informado não é uma pasta válida.");
  }

  const vaultId = generateId("vault");
  const vaultName =
    params.vaultName?.trim() || path.basename(resolvedRoot) || "Cofre Importado";
  const vaultIcon = params.icon || "📂";
  const now = new Date().toISOString();
  const userId = "usr_me";

  const pages: SamPage[] = [];
  const blocks: SamBlock[] = [];
  const canvases: Record<string, SamCanvasBoardData> = {};

  // Mapa de caminho relativo de arquivo -> pageId (para resolver [[WikiLinks]] entre arquivos .md!)
  const titleToPageId = new Map<string, string>();

  const scanDir = async (
    dirPath: string,
    parentFolderId: string | null,
    ancestryPath: string
  ) => {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const visibleEntries = entries.filter(
      (e) =>
        !e.name.startsWith(".") &&
        e.name !== "node_modules" &&
        e.name !== ".obsidian" &&
        e.name !== ".trash"
    );

    const ranks = rankSequence(visibleEntries.length + 2);
    let rIdx = 0;

    for (const entry of visibleEntries) {
      const fullPath = path.join(dirPath, entry.name);

      if (entry.isDirectory()) {
        const folderId = generateId("folder");
        pages.push({
          id: folderId,
          workspaceId: vaultId,
          kind: "FOLDER",
          aliases: [],
          tags: [],
          teamspaceId: null,
          parentPageId: parentFolderId,
          parentDatabaseId: null,
          parentItemPageId: null,
          ancestryPath,
          sortOrder: ranks[rIdx++],
          title: entry.name,
          visibility: "PRIVATE",
          iconType: "EMOJI",
          iconValue: "📁",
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
          ownerId: userId,
          createdById: userId,
          lastEditedById: userId,
          createdAt: now,
          updatedAt: now,
        });

        await scanDir(fullPath, folderId, `${ancestryPath}${folderId}/`);
      } else if (entry.isFile() && /\.(md|markdown|txt)$/i.test(entry.name)) {
        const raw = await fs.readFile(fullPath, "utf-8");
        const baseTitle = entry.name.replace(/\.(md|markdown|txt)$/i, "");
        const { aliases, tags, icon, favorite, body } =
          parseFrontmatterAndBody(raw);

        const noteId = generateId("note");
        titleToPageId.set(baseTitle.toLowerCase(), noteId);
        aliases.forEach((al) => titleToPageId.set(al.toLowerCase(), noteId));

        const parsed = parseMarkdownToBlocks(
          `# ${baseTitle}\n${body}`,
          noteId,
          userId
        );

        pages.push({
          id: noteId,
          workspaceId: vaultId,
          kind: "NOTE",
          aliases,
          tags,
          teamspaceId: null,
          parentPageId: parentFolderId,
          parentDatabaseId: null,
          parentItemPageId: null,
          ancestryPath,
          sortOrder: ranks[rIdx++],
          title: baseTitle,
          visibility: "PRIVATE",
          iconType: "EMOJI",
          iconValue: icon || "📝",
          coverType: "NONE",
          coverValue: null,
          coverPositionY: 50,
          fontFamily: "SANS",
          smallText: false,
          fullWidth: false,
          isLocked: false,
          showBacklinks: true,
          showTableOfContents: false,
          isFavorite: favorite,
          isTemplate: false,
          isInTrash: false,
          ownerId: userId,
          createdById: userId,
          lastEditedById: userId,
          createdAt: now,
          updatedAt: now,
        });

        blocks.push(
          ...(parsed.blocks.length > 0
            ? parsed.blocks
            : [
                {
                  id: generateId("blk"),
                  pageId: noteId,
                  parentBlockId: null,
                  type: "PARAGRAPH" as const,
                  sortOrder: "a0",
                  html: "",
                  plainText: "",
                  props: {},
                  createdById: userId,
                  lastEditedById: userId,
                  createdAt: now,
                  updatedAt: now,
                },
              ])
        );
      } else if (entry.isFile() && /\.canvas$/i.test(entry.name)) {
        const rawCanvas = await fs.readFile(fullPath, "utf-8");
        const canvasTitle = entry.name.replace(/\.canvas$/i, "");
        const canvasPageId = generateId("canvas");

        let parsedJson: {
          nodes?: Array<Record<string, unknown>>;
          edges?: Array<Record<string, unknown>>;
        } = {};
        try {
          parsedJson = JSON.parse(rawCanvas);
        } catch {
          parsedJson = {};
        }

        const cNodes: SamCanvasNode[] = (parsedJson.nodes ?? []).map((n) => {
          const nType = String(n.type ?? "text");
          const color =
            JSON_CANVAS_TO_COLOR[String(n.color ?? "")] ?? "cobalt";
          if (nType === "link") {
            return {
              id: String(n.id ?? generateId("cnode")),
              canvasPageId,
              type: "WEBSITE_CARD",
              x: Number(n.x ?? 80),
              y: Number(n.y ?? 80),
              width: Number(n.width ?? 250),
              height: Number(n.height ?? 120),
              color,
              title: String(n.url ?? "Site"),
              url: String(n.url ?? ""),
            };
          }
          const fileRef = typeof n.file === "string" ? n.file : "";
          const cleanRefTitle = fileRef
            .split(/[\\/]/)
            .pop()
            ?.replace(/\.md$/i, "");
          return {
            id: String(n.id ?? generateId("cnode")),
            canvasPageId,
            type: fileRef ? "NOTE_CARD" : "TEXT_CARD",
            x: Number(n.x ?? 80),
            y: Number(n.y ?? 80),
            width: Number(n.width ?? 255),
            height: Number(n.height ?? 150),
            color,
            title: cleanRefTitle || "Cartão",
            text: typeof n.text === "string" ? n.text : fileRef,
            linkedPageId: null,
          };
        });

        const cEdges: SamCanvasEdge[] = (parsedJson.edges ?? []).map((e) => ({
          id: String(e.id ?? generateId("cedge")),
          canvasPageId,
          fromNodeId: String(e.fromNode ?? ""),
          toNodeId: String(e.toNode ?? ""),
          color: JSON_CANVAS_TO_COLOR[String(e.color ?? "")] ?? "cobalt",
          label: typeof e.label === "string" ? e.label : "",
        }));

        canvases[canvasPageId] = {
          viewport: { x: 40, y: 30, zoom: 1 },
          nodes: cNodes,
          edges: cEdges,
        };

        pages.push({
          id: canvasPageId,
          workspaceId: vaultId,
          kind: "CANVAS",
          aliases: [],
          tags: ["canvas"],
          teamspaceId: null,
          parentPageId: parentFolderId,
          parentDatabaseId: null,
          parentItemPageId: null,
          ancestryPath,
          sortOrder: ranks[rIdx++],
          title: canvasTitle,
          visibility: "PRIVATE",
          iconType: "EMOJI",
          iconValue: "🎨",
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
          ownerId: userId,
          createdById: userId,
          lastEditedById: userId,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  };

  await scanDir(resolvedRoot, null, "/");

  // Converte [[Nome da Nota]] ou [[Nome|Texto Exibido]] nos blocos importados em chips clicáveis reais!
  for (const blk of blocks) {
    if (!blk.html.includes("[[")) continue;
    blk.html = blk.html.replace(
      /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
      (full, targetRaw, aliasRaw) => {
        const key = String(targetRaw).trim().toLowerCase();
        const label = String(aliasRaw || targetRaw).trim();
        const foundId = titleToPageId.get(key);
        return buildWikiHyperlinkHtml({
          pageId: foundId ?? null,
          targetTitle: String(targetRaw).trim(),
          displayText: label,
          icon: foundId ? "📝" : null,
        });
      }
    );
  }

  // Vincula NOTE_CARDs dos arquivos .canvas às notas reais importadas
  for (const board of Object.values(canvases)) {
    for (const node of board.nodes) {
      if (node.type === "NOTE_CARD" && node.title) {
        const foundId = titleToPageId.get(node.title.toLowerCase());
        if (foundId) node.linkedPageId = foundId;
      }
    }
  }

  // Se a pasta estava vazia, cria uma primeira nota amigável
  if (pages.filter((p) => p.kind !== "FOLDER").length === 0) {
    const firstId = generateId("note");
    pages.push({
      id: firstId,
      workspaceId: vaultId,
      kind: "NOTE",
      aliases: [],
      tags: ["inicio"],
      teamspaceId: null,
      parentPageId: null,
      parentDatabaseId: null,
      parentItemPageId: null,
      ancestryPath: "/",
      sortOrder: "a0",
      title: "Primeira Nota",
      visibility: "PRIVATE",
      iconType: "EMOJI",
      iconValue: "📝",
      coverType: "NONE",
      coverValue: null,
      coverPositionY: 50,
      fontFamily: "SANS",
      smallText: false,
      fullWidth: false,
      isLocked: false,
      showBacklinks: true,
      showTableOfContents: false,
      isFavorite: true,
      isTemplate: false,
      isInTrash: false,
      ownerId: userId,
      createdById: userId,
      lastEditedById: userId,
      createdAt: now,
      updatedAt: now,
    });
    blocks.push({
      id: generateId("blk"),
      pageId: firstId,
      parentBlockId: null,
      type: "PARAGRAPH",
      sortOrder: "a0",
      html: "Pasta conectada ao SAM! Suas edições aqui são salvas diretamente em arquivos .md.",
      plainText:
        "Pasta conectada ao SAM! Suas edições aqui são salvas diretamente em arquivos .md.",
      props: {},
      createdById: userId,
      lastEditedById: userId,
      createdAt: now,
      updatedAt: now,
    });
  }

  const firstOpenNote =
    pages.find((p) => p.kind !== "FOLDER") ?? pages[0];

  const ragChunks = pages
    .filter((p) => p.kind !== "FOLDER")
    .flatMap((page) =>
      buildSemanticChunksForPage({
        page,
        pageBlocks: blocks.filter((b) => b.pageId === page.id),
        syncedContainers: [],
        databases: [],
        properties: [],
        canvasData: canvases[page.id],
      })
    );

  const meta: SamVaultMeta = {
    id: vaultId,
    name: vaultName,
    icon: vaultIcon,
    description: resolvedRoot,
    diskPath: resolvedRoot,
    accentColor: "#5246FF",
    createdAt: now,
  };

  const snapshot: SamWorkspaceSnapshot = {
    schemaVersion: 2,
    workspace: {
      id: vaultId,
      name: vaultName,
      slug: vaultId,
      iconValue: vaultIcon,
    },
    currentUserId: userId,
    users: [
      {
        id: userId,
        name: "Você",
        email: "voce@sam.app",
        avatarColor: "#5246FF",
        role: "OWNER",
      },
    ],
    teamspaces: [],
    pages,
    blocks,
    syncedContainers: [],
    databases: [],
    properties: [],
    cellValues: {},
    views: [],
    canvases,
    windowState: {
      splitDirection: "NONE",
      splitRatio: 0.5,
      focusedPaneId: "pane_primary",
      panes: [
        {
          id: "pane_primary",
          activeTabId: `tab_${firstOpenNote.id}`,
          tabs: [
            {
              id: `tab_${firstOpenNote.id}`,
              kind: "PAGE",
              pageId: firstOpenNote.id,
              title: firstOpenNote.title,
              icon: firstOpenNote.iconValue ?? "📝",
              pinned: true,
            },
          ],
        },
      ],
      savedLayouts: [],
    },
    comments: [],
    versions: [],
    reminders: [],
    ragChunks,
    aiConversations: [
      {
        id: generateId("conv"),
        title: `Conversa sobre ${vaultName}`,
        scopeType: "WORKSPACE",
        updatedAt: now,
        messages: [
          {
            id: generateId("msg"),
            role: "assistant",
            content: `Pronto! Li todas as notas e subpastas de **${vaultName}** (${pages.filter((p) => p.kind !== "FOLDER").length} arquivo(s) encontrados e indexados). Pode perguntar qualquer coisa sobre suas anotações!`,
            groundedFound: true,
            createdAt: now,
          },
        ],
      },
    ],
  };

  return { meta, snapshot };
}
