import type {
  SamBlock,
  SamCanvasBoardData,
  SamCellValue,
  SamDatabase,
  SamDatabaseProperty,
  SamPage,
  SamRagChunk,
  SamReminder,
} from "@/types/workspace";
import { stripHtmlToText } from "@/lib/utils/cn";
import { normalizeText, stemTokens } from "@/lib/ai/rag/text-analysis";

/**
 * Formato compacto do cofre enviado ao Assistente (somente o necessário para responder).
 * Montado no navegador a partir do estado atual — sempre reflete o que o usuário acabou
 * de digitar, sem precisar salvar.
 */
export interface SamAiBlockLite {
  id: string;
  pageId: string;
  parentBlockId: string | null;
  type: SamBlock["type"];
  sortOrder: string;
  text: string;
  checked?: boolean;
  url?: string;
  fileName?: string;
  /** Notas para as quais este bloco aponta via [[link]] */
  linkTargets?: string[];
}

export interface SamAiHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface SamAiAttachment {
  name: string;
  mimeType: string;
  /** Conteúdo em base64 (imagens e PDFs) */
  dataBase64?: string;
  /** Texto já extraído (ex: transcrição de áudio feita no navegador) */
  text?: string;
}

export interface SamAiPayload {
  vaultId: string;
  vaultName: string;
  nowIso: string;
  activePageId?: string | null;
  scopeType: "WORKSPACE" | "PAGE_SUBTREE" | "DATABASE";
  scopePageId?: string | null;
  scopeDatabaseId?: string | null;
  pages: SamPage[];
  blocks: SamAiBlockLite[];
  databases: Array<Pick<SamDatabase, "id" | "name" | "hostPageId" | "iconValue">>;
  properties: Array<
    Pick<SamDatabaseProperty, "id" | "databaseId" | "name" | "type" | "options">
  >;
  cellValues: Record<string, Record<string, SamCellValue>>;
  reminders: SamReminder[];
  canvases?: Record<string, SamCanvasBoardData>;
  ragChunks: Array<Omit<SamRagChunk, "embedding">>;
  history: SamAiHistoryTurn[];
  attachments?: SamAiAttachment[];
  /** Modo especial (ex: resumo de reunião gravada) */
  mode?: "CHAT" | "MEETING_SUMMARY" | "DAILY_BRIEFING" | "WEEKLY_REVIEW" | "VAULT_CLEANUP";
}

// ============================================================================
// ACESSO A NOTAS
// ============================================================================
export function activeNotes(payload: SamAiPayload): SamPage[] {
  return payload.pages.filter((p) => !p.isInTrash && p.kind !== "FOLDER");
}

export function activeFolders(payload: SamAiPayload): SamPage[] {
  return payload.pages.filter((p) => !p.isInTrash && p.kind === "FOLDER");
}

export function getPagePath(payload: SamAiPayload, pageId: string): string {
  const byId = new Map(payload.pages.map((p) => [p.id, p]));
  const parts: string[] = [];
  let cur = byId.get(pageId);
  let guard = 0;
  while (cur && guard++ < 30) {
    parts.unshift(cur.title || "Sem título");
    cur = cur.parentPageId ? byId.get(cur.parentPageId) : undefined;
  }
  return parts.join(" › ");
}

export function blocksOfPage(payload: SamAiPayload, pageId: string): SamAiBlockLite[] {
  const list = payload.blocks.filter((b) => b.pageId === pageId);
  const children = new Map<string | null, SamAiBlockLite[]>();
  for (const b of list) {
    const k = b.parentBlockId ?? null;
    const arr = children.get(k) ?? [];
    arr.push(b);
    children.set(k, arr);
  }
  for (const arr of children.values()) {
    arr.sort((a, b) => a.sortOrder.localeCompare(b.sortOrder));
  }
  const out: SamAiBlockLite[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const b of children.get(parent) ?? []) {
      out.push(depth > 0 ? { ...b, text: b.text } : b);
      walk(b.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** Texto completo da nota em formato Markdown simples (para leitura pela IA) */
export function getPageMarkdown(
  payload: SamAiPayload,
  pageId: string,
  maxChars = 8000
): string {
  const page = payload.pages.find((p) => p.id === pageId);
  if (!page) return "";
  const lines: string[] = [];
  if (page.aliases?.length) lines.push(`(Apelidos: ${page.aliases.join(", ")})`);
  if (page.tags?.length) lines.push(`(Tags: ${page.tags.map((t) => `#${t}`).join(" ")})`);

  for (const b of blocksOfPage(payload, pageId)) {
    const t = b.text.trim();
    if (!t && b.type !== "DIVIDER") continue;
    switch (b.type) {
      case "HEADING_1":
      case "TOGGLE_HEADING_1":
        lines.push(`# ${t}`);
        break;
      case "HEADING_2":
      case "TOGGLE_HEADING_2":
        lines.push(`## ${t}`);
        break;
      case "HEADING_3":
      case "TOGGLE_HEADING_3":
      case "HEADING_4":
      case "HEADING_5":
      case "HEADING_6":
        lines.push(`### ${t}`);
        break;
      case "TASK_ITEM":
        lines.push(`- [${b.checked ? "x" : " "}] ${t}`);
        break;
      case "BULLETED_LIST_ITEM":
        lines.push(`- ${t}`);
        break;
      case "NUMBERED_LIST_ITEM":
        lines.push(`1. ${t}`);
        break;
      case "QUOTE":
        lines.push(`> ${t}`);
        break;
      case "CALLOUT":
        lines.push(`> 💡 ${t}`);
        break;
      case "DIVIDER":
        lines.push("---");
        break;
      default:
        lines.push(t);
    }
  }

  // Campos de item de coleção
  if (page.parentDatabaseId) {
    const fields = describeCollectionItem(payload, page.id);
    if (fields) lines.unshift(fields);
  }
  // Quadro Branco
  const canvas = payload.canvases?.[page.id];
  if (canvas?.nodes.length) {
    lines.push(
      "Cartões do quadro: " +
        canvas.nodes
          .map((n) => [n.title, n.text, n.url].filter(Boolean).join(": "))
          .filter(Boolean)
          .join(" | ")
    );
  }
  const text = lines.join("\n");
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n…(continua)` : text;
}

export function describeCollectionItem(payload: SamAiPayload, pageId: string): string {
  const page = payload.pages.find((p) => p.id === pageId);
  if (!page?.parentDatabaseId) return "";
  const db = payload.databases.find((d) => d.id === page.parentDatabaseId);
  const props = payload.properties.filter((p) => p.databaseId === page.parentDatabaseId);
  const cells = payload.cellValues[pageId] ?? {};
  const parts: string[] = [];
  for (const prop of props) {
    if (prop.type === "TITLE") continue;
    const v = formatCell(prop, cells[prop.id]);
    if (v) parts.push(`${prop.name}: ${v}`);
  }
  return `(Item da coleção "${db?.name ?? "Coleção"}"${parts.length ? ` — ${parts.join(" | ")}` : ""})`;
}

export function formatCell(
  prop: Pick<SamDatabaseProperty, "type" | "options">,
  cell?: SamCellValue
): string {
  if (!cell) return "";
  if (prop.type === "CHECKBOX") return cell.boolean ? "Sim" : "Não";
  if (prop.type === "NUMBER" && cell.number != null) return String(cell.number);
  if (prop.type === "DATE" && cell.dateStart)
    return cell.dateEnd ? `${cell.dateStart} até ${cell.dateEnd}` : cell.dateStart;
  if ((prop.type === "SELECT" || prop.type === "STATUS") && cell.optionId)
    return prop.options.find((o) => o.id === cell.optionId)?.name ?? "";
  if (prop.type === "MULTI_SELECT" && cell.optionIds?.length)
    return cell.optionIds
      .map((id) => prop.options.find((o) => o.id === id)?.name)
      .filter(Boolean)
      .join(", ");
  return cell.text ?? "";
}

/** Encontra uma nota pelo título, apelido ou semelhança */
export function findPageByName(
  payload: SamAiPayload,
  name: string,
  opts: { includeFolders?: boolean } = {}
): SamPage | undefined {
  const target = normalizeText(name).replace(/^(a|o) nota /, "");
  if (!target) return undefined;
  const pool = payload.pages.filter(
    (p) => !p.isInTrash && (opts.includeFolders || p.kind !== "FOLDER")
  );
  const exact = pool.find(
    (p) =>
      normalizeText(p.title) === target ||
      (p.aliases ?? []).some((a) => normalizeText(a) === target)
  );
  if (exact) return exact;
  const contains = pool
    .filter(
      (p) =>
        normalizeText(p.title).includes(target) ||
        (target.length >= 5 && target.includes(normalizeText(p.title)))
    )
    .sort((a, b) => a.title.length - b.title.length);
  if (contains[0]) return contains[0];
  // Semelhança por radicais
  const tStems = new Set(stemTokens(name));
  let best: { p: SamPage; s: number } | null = null;
  for (const p of pool) {
    const ps = stemTokens(`${p.title} ${(p.aliases ?? []).join(" ")}`);
    if (!ps.length) continue;
    const inter = ps.filter((s) => tStems.has(s)).length;
    const score = inter / Math.max(ps.length, tStems.size);
    if (score > (best?.s ?? 0.49)) best = { p, s: score };
  }
  return best?.p;
}

// ============================================================================
// TAREFAS (checklists das notas + itens de coleções)
// ============================================================================
export interface SamAiTaskItem {
  title: string;
  done: boolean;
  pageId: string;
  pageTitle: string;
  blockId?: string;
  due?: string | null;
  status?: string;
  source: "CHECKLIST" | "COLLECTION";
}

export function listTasks(payload: SamAiPayload): SamAiTaskItem[] {
  const pagesById = new Map(payload.pages.map((p) => [p.id, p]));
  const tasks: SamAiTaskItem[] = [];

  for (const b of payload.blocks) {
    if (b.type !== "TASK_ITEM" || !b.text.trim()) continue;
    const page = pagesById.get(b.pageId);
    if (!page || page.isInTrash || page.isTemplate) continue;
    tasks.push({
      title: b.text.trim(),
      done: Boolean(b.checked),
      pageId: page.id,
      pageTitle: page.title,
      blockId: b.id,
      source: "CHECKLIST",
    });
  }

  for (const page of payload.pages) {
    if (page.isInTrash || page.isTemplate || !page.parentDatabaseId) continue;
    const props = payload.properties.filter((p) => p.databaseId === page.parentDatabaseId);
    const cells = payload.cellValues[page.id] ?? {};
    const statusProp = props.find((p) => p.type === "STATUS");
    const checkProp = props.find((p) => p.type === "CHECKBOX");
    const dateProp = props.find((p) => p.type === "DATE");
    if (!statusProp && !checkProp) continue;

    let done = false;
    let status: string | undefined;
    if (statusProp) {
      const opt = statusProp.options.find((o) => o.id === cells[statusProp.id]?.optionId);
      status = opt?.name;
      done = opt?.statusGroup === "COMPLETE";
    } else if (checkProp) {
      done = Boolean(cells[checkProp.id]?.boolean);
    }
    tasks.push({
      title: page.title,
      done,
      status,
      pageId: page.id,
      pageTitle:
        payload.databases.find((d) => d.id === page.parentDatabaseId)?.name ?? "Coleção",
      due: dateProp ? cells[dateProp.id]?.dateEnd || cells[dateProp.id]?.dateStart || null : null,
      source: "COLLECTION",
    });
  }
  return tasks;
}

// ============================================================================
// SAÚDE DO COFRE (limpeza e organização)
// ============================================================================
export interface SamVaultHealthReport {
  orphans: SamPage[];
  empty: SamPage[];
  untagged: SamPage[];
  duplicates: Array<[SamPage, SamPage]>;
  stale: SamPage[];
  linkSuggestions: Array<{ from: SamPage; to: SamPage; term: string }>;
  totalNotes: number;
}

export function computeVaultHealth(payload: SamAiPayload, now = new Date()): SamVaultHealthReport {
  const notes = activeNotes(payload).filter(
    (p) => !p.isTemplate && !p.parentDatabaseId && p.kind !== "CANVAS"
  );
  const textByPage = new Map<string, string>();
  for (const b of payload.blocks) {
    textByPage.set(b.pageId, `${textByPage.get(b.pageId) ?? ""} ${b.text}`);
  }

  const outLinks = new Map<string, Set<string>>();
  const inLinks = new Map<string, Set<string>>();
  for (const b of payload.blocks) {
    for (const t of b.linkTargets ?? []) {
      if (t === b.pageId) continue;
      (outLinks.get(b.pageId) ?? outLinks.set(b.pageId, new Set()).get(b.pageId)!).add(t);
      (inLinks.get(t) ?? inLinks.set(t, new Set()).get(t)!).add(b.pageId);
    }
  }
  // Ligações via quadro branco também contam
  for (const [canvasId, board] of Object.entries(payload.canvases ?? {})) {
    for (const n of board.nodes) {
      if (n.linkedPageId) {
        (inLinks.get(n.linkedPageId) ?? inLinks.set(n.linkedPageId, new Set()).get(n.linkedPageId)!).add(canvasId);
      }
    }
  }

  const orphans = notes.filter(
    (p) => !outLinks.get(p.id)?.size && !inLinks.get(p.id)?.size
  );
  const empty = notes.filter((p) => (textByPage.get(p.id) ?? "").trim().length < 3);
  const untagged = notes.filter((p) => !(p.tags ?? []).length);

  const duplicates: Array<[SamPage, SamPage]> = [];
  for (let i = 0; i < notes.length; i++) {
    for (let j = i + 1; j < notes.length; j++) {
      const a = normalizeText(notes[i].title);
      const b = normalizeText(notes[j].title);
      if (!a || !b) continue;
      const sa = new Set(stemTokens(a));
      const sb = stemTokens(b);
      const inter = sb.filter((s) => sa.has(s)).length;
      const sim = inter / Math.max(sa.size, sb.length, 1);
      if (a === b || (sim >= 0.8 && sa.size >= 2)) duplicates.push([notes[i], notes[j]]);
    }
  }

  const staleLimit = new Date(now);
  staleLimit.setDate(staleLimit.getDate() - 120);
  const stale = notes.filter((p) => new Date(p.updatedAt) < staleLimit);

  const linkSuggestions: SamVaultHealthReport["linkSuggestions"] = [];
  for (const target of notes) {
    const terms = [target.title, ...(target.aliases ?? [])]
      .map((t) => normalizeText(t))
      .filter((t) => t.length >= 5);
    if (!terms.length) continue;
    for (const src of notes) {
      if (src.id === target.id) continue;
      if (outLinks.get(src.id)?.has(target.id)) continue;
      const hay = normalizeText(textByPage.get(src.id) ?? "");
      const term = terms.find((t) => hay.includes(t));
      if (term) linkSuggestions.push({ from: src, to: target, term });
      if (linkSuggestions.length > 12) break;
    }
  }

  return {
    orphans,
    empty,
    untagged,
    duplicates: duplicates.slice(0, 10),
    stale,
    linkSuggestions: linkSuggestions.slice(0, 10),
    totalNotes: notes.length,
  };
}

/** Sugere tags para uma nota com base nas tags já usadas em notas parecidas e nas palavras mais fortes */
export function suggestTagsForPage(payload: SamAiPayload, pageId: string): string[] {
  const page = payload.pages.find((p) => p.id === pageId);
  if (!page) return [];
  const myText = getPageMarkdown(payload, pageId, 4000);
  const myStems = new Set(stemTokens(`${page.title} ${myText}`));
  const existingTags = new Map<string, number>();
  for (const p of activeNotes(payload)) {
    if (p.id === pageId || !(p.tags ?? []).length) continue;
    const otherStems = stemTokens(`${p.title} ${getPageMarkdown(payload, p.id, 1500)}`);
    const overlap = otherStems.filter((s) => myStems.has(s)).length;
    if (overlap < 2) continue;
    for (const t of p.tags ?? []) existingTags.set(t, (existingTags.get(t) ?? 0) + overlap);
  }
  // Tags cujo nome aparece no texto
  for (const p of activeNotes(payload)) {
    for (const t of p.tags ?? []) {
      if (myStems.has(stemTokens(t)[0] ?? "__")) existingTags.set(t, (existingTags.get(t) ?? 0) + 5);
    }
  }
  const ranked = [...existingTags.entries()]
    .filter(([t]) => !(page.tags ?? []).includes(t))
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t);
  if (ranked.length >= 2) return ranked.slice(0, 4);

  // Palavras mais frequentes como novas tags
  const freq = new Map<string, number>();
  for (const tok of normalizeText(`${page.title} ${page.title} ${myText}`).split(" ")) {
    if (tok.length < 5 || /\d/.test(tok)) continue;
    freq.set(tok, (freq.get(tok) ?? 0) + 1);
  }
  const words = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([w]) => w)
    .filter((w) => !["sobre", "minha", "nossa", "nosso", "para", "fazer"].includes(w));
  return [...ranked, ...words].slice(0, 4);
}

/** Sugere a melhor pasta para uma nota (pasta cujas notas mais se parecem com ela) */
export function suggestFolderForPage(payload: SamAiPayload, pageId: string): SamPage | null {
  const page = payload.pages.find((p) => p.id === pageId);
  if (!page) return null;
  const myStems = new Set(stemTokens(`${page.title} ${getPageMarkdown(payload, pageId, 3000)}`));
  let best: { f: SamPage; s: number } | null = null;
  for (const folder of activeFolders(payload)) {
    const kids = payload.pages.filter((p) => p.parentPageId === folder.id && !p.isInTrash && p.id !== pageId);
    const stems = stemTokens(`${folder.title} ${folder.title} ${kids.map((k) => k.title).join(" ")}`);
    if (!stems.length) continue;
    const overlap = stems.filter((s) => myStems.has(s)).length / Math.sqrt(stems.length);
    if (overlap > (best?.s ?? 0.3)) best = { f: folder, s: overlap };
  }
  return best?.f ?? null;
}

export function recentNotes(payload: SamAiPayload, from: Date, to: Date): SamPage[] {
  return activeNotes(payload)
    .filter((p) => {
      const u = new Date(p.updatedAt);
      const c = new Date(p.createdAt);
      return (u >= from && u <= to) || (c >= from && c <= to);
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function htmlToLiteText(html: string, plain?: string): string {
  return (plain && plain.trim()) || stripHtmlToText(html);
}

export function extractLinkTargets(html: string): string[] {
  const out: string[] = [];
  const re = /data-(?:wiki|mention)-page="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}
