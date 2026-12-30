"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import katex from "katex";
import { common, createLowlight } from "lowlight";
import {
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  ListTree,
  Loader2,
  Music,
  Paperclip,
  Play,
  Plus,
  RefreshCw,
  Sigma,
  Sparkles,
  Trash2,
  Upload,
  Video,
  WrapText,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import type { SamBlock } from "@/types/workspace";
import { SamPageIcon } from "@/components/brand/sam-item-icon";
import { cn, copyTextSafely, escapeHtml, sanitizeHrefUrl, sanitizeInlineHtml } from "@/lib/utils/cn";
import { uploadSamFile } from "@/lib/upload/upload-media";
import { useResolvedMediaUrl } from "@/lib/storage/local-media-store";
import {
  getPdfIndexMetaForBlock,
  indexPdfFileForAi,
  indexPdfFromUrlForAi,
  type PdfIndexMeta,
} from "@/lib/ai/rag/pdf-rag-indexer";
import { compareSortOrder } from "@/lib/utils/fractional";

// 1. BLOCO SINCRONIZADO
export function SyncedBlockRenderer({
  block,
  readOnly,
}: {
  block: SamBlock;
  readOnly: boolean;
}) {
  const {
    syncedContainers,
    blocks,
    pages,
    updateSyncedContainerItem,
    addSyncedContainerItem,
    openPageInTab,
  } = useWorkspaceStore();

  const container = syncedContainers.find(
    (sc) => sc.id === block.syncedContainerId
  );

  if (!container) {
    return (
      <div className="p-3 rounded-sam-md border border-dashed border-sam-border text-xs text-sam-ink-muted">
        Trecho sincronizado não encontrado.
      </div>
    );
  }

  const usagePageIds = Array.from(
    new Set(
      blocks
        .filter((b) => b.syncedContainerId === container.id)
        .map((b) => b.pageId)
    )
  );
  const usagePages = usagePageIds
    .map((pid) => pages.find((p) => p.id === pid))
    .filter((p) => p && !p.isInTrash);

  return (
    <div className="my-1.5 rounded-sam-md border-2 border-sam-ai/45 bg-sam-ai-soft/20 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 text-sam-ai font-medium flex-wrap">
          <RefreshCw className="w-3.5 h-3.5" />
          <span>
            Espelhado em {usagePages.length} nota
            {usagePages.length !== 1 ? "s" : ""}:
          </span>
          {usagePages.map((up) =>
            up ? (
              <button
                key={up.id}
                type="button"
                onClick={() => openPageInTab(up.id)}
                className={cn(
                  "inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] border transition-colors",
                  up.id === block.pageId
                    ? "border-sam-ai bg-sam-ai text-white"
                    : "border-sam-border bg-sam-elevated text-sam-ink-secondary hover:border-sam-ai"
                )}
              >
                <SamPageIcon
                  kind={up.kind}
                  iconValue={up.iconValue}
                  className="w-3 h-3 shrink-0"
                />
                <span>{up.title}</span>
              </button>
            ) : null
          )}
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={() => addSyncedContainerItem(container.id)}
            className="px-1.5 py-0.5 rounded bg-sam-elevated border border-sam-border hover:border-sam-ai text-[10px] text-sam-ink-secondary flex items-center gap-1"
          >
            <Plus className="w-3 h-3" /> Linha
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        {container.items.map((item) => (
          <SyncedEditableLine
            key={item.id}
            html={item.html}
            readOnly={readOnly}
            onChange={(nextHtml) =>
              updateSyncedContainerItem(container.id, item.id, nextHtml)
            }
          />
        ))}
      </div>
    </div>
  );
}

function SyncedEditableLine({
  html,
  readOnly,
  onChange,
}: {
  html: string;
  readOnly: boolean;
  onChange: (val: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  const lastSavedRef = useRef(sanitizeInlineHtml(html));

  const flush = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!dirtyRef.current || !ref.current) return;
    dirtyRef.current = false;
    const next = sanitizeInlineHtml(ref.current.innerHTML);
    if (next !== lastSavedRef.current) {
      lastSavedRef.current = next;
      onChange(next);
    }
  };

  useEffect(() => {
    const safe = sanitizeInlineHtml(html);
    lastSavedRef.current = safe;
    const el = ref.current;
    if (el && document.activeElement !== el && el.innerHTML !== safe) {
      el.innerHTML = safe;
    }
  }, [html]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (dirtyRef.current && ref.current) {
        dirtyRef.current = false;
        const next = sanitizeInlineHtml(ref.current.innerHTML);
        if (next !== lastSavedRef.current) {
          lastSavedRef.current = next;
          onChange(next);
        }
      }
    };
  }, [onChange]);

  return (
    <div
      ref={ref}
      contentEditable={!readOnly}
      suppressContentEditableWarning
      onInput={() => {
        dirtyRef.current = true;
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(flush, 180);
      }}
      onBlur={flush}
      className="px-2.5 py-1.5 rounded bg-sam-elevated/80 border border-sam-border/60 text-sm text-sam-ink-primary focus:outline-none focus:border-sam-ai"
    />
  );
}

// 2. EQUAÇÃO MATEMÁTICA
export function EquationBlockRenderer({
  block,
  readOnly,
}: {
  block: SamBlock;
  readOnly: boolean;
}) {
  const { updateBlock } = useWorkspaceStore();
  const [editing, setEditing] = useState(false);
  const latex = block.props.latex ?? "a^2 + b^2 = c^2";

  let renderedHtml = "";
  if (latex.trim()) {
    try {
      renderedHtml = katex.renderToString(latex, {
        displayMode: true,
        throwOnError: false,
        output: "html",
      });
    } catch {
      renderedHtml = `<code>${escapeHtml(latex)}</code>`;
    }
  }

  return (
    <div className="my-1.5 rounded-sam-md bg-sam-surface border border-sam-border p-3">
      <button
        type="button"
        disabled={readOnly}
        onClick={() => !readOnly && setEditing((v) => !v)}
        title={readOnly ? undefined : "Clique para editar a fórmula"}
        className="w-full py-2 px-3 text-center overflow-x-auto cursor-pointer hover:bg-sam-subtle/50 rounded disabled:cursor-default disabled:hover:bg-transparent focus:outline-none focus:ring-1 focus:ring-sam-accent/50"
      >
        <div
          className="pointer-events-none"
          dangerouslySetInnerHTML={{
            __html:
              renderedHtml ||
              '<span class="text-xs text-sam-ink-faint italic">Equação vazia — digite a fórmula abaixo</span>',
          }}
        />
      </button>
      {(editing || !latex.trim()) && !readOnly && (
        <div className="mt-2 pt-2 border-t border-sam-border flex items-center gap-2">
          <Sigma className="w-4 h-4 text-sam-accent shrink-0" />
          <input
            type="text"
            autoFocus={editing}
            value={latex}
            onChange={(e) =>
              updateBlock(block.id, { props: { latex: e.target.value } })
            }
            placeholder="Fórmula matemática..."
            className="flex-1 bg-sam-elevated border border-sam-border rounded px-2.5 py-1 font-mono text-xs text-sam-ink-primary focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="px-2.5 py-1 rounded bg-sam-accent text-white text-xs"
          >
            Pronto
          </button>
        </div>
      )}
    </div>
  );
}

const samLowlight = createLowlight(common);

const CODE_LANGUAGES: Array<{ id: string; label: string }> = [
  { id: "javascript", label: "JavaScript" },
  { id: "typescript", label: "TypeScript" },
  { id: "python", label: "Python" },
  { id: "xml", label: "HTML / XML" },
  { id: "css", label: "CSS" },
  { id: "json", label: "JSON" },
  { id: "sql", label: "SQL" },
  { id: "bash", label: "Bash / Terminal" },
  { id: "markdown", label: "Markdown" },
  { id: "plaintext", label: "Texto simples" },
];

type HastNode = {
  type?: string;
  value?: string;
  tagName?: string;
  properties?: { className?: string[] };
  children?: HastNode[];
};

function hastToHtml(nodes: HastNode[]): string {
  let out = "";
  for (const n of nodes) {
    if (n.type === "text") {
      out += escapeHtml(n.value ?? "");
    } else if (n.type === "element" && n.tagName) {
      const cls = n.properties?.className?.length
        ? ` class="${escapeHtml(n.properties.className.join(" "))}"`
        : "";
      out += `<${n.tagName}${cls}>${hastToHtml(n.children ?? [])}</${n.tagName}>`;
    }
  }
  return out;
}

function highlightCodeToHtml(code: string, language: string): string {
  if (!code) return "";
  if (language === "plaintext") return escapeHtml(code);
  try {
    const tree = samLowlight.registered(language)
      ? samLowlight.highlight(language, code)
      : samLowlight.highlightAuto(code);
    return hastToHtml((tree.children ?? []) as HastNode[]);
  } catch {
    return escapeHtml(code);
  }
}

// 3. BLOCO DE CÓDIGO COM DESTAQUE DE SINTAXE
export function CodeBlockRenderer({
  block,
  readOnly,
}: {
  block: SamBlock;
  readOnly: boolean;
}) {
  const { updateBlock } = useWorkspaceStore();
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(!block.plainText.trim());
  const wrap = block.props.wrapLines ?? true;
  const language = block.props.language || "javascript";

  const highlightedHtml = useMemo(
    () => highlightCodeToHtml(block.plainText, language),
    [block.plainText, language]
  );

  return (
    <div className="my-1.5 rounded-sam-md bg-sam-surface border border-sam-border overflow-hidden">
      <div className="px-3 py-1.5 bg-sam-subtle/60 border-b border-sam-border flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <select
            disabled={readOnly}
            value={language}
            onChange={(e) =>
              updateBlock(block.id, { props: { language: e.target.value } })
            }
            className="bg-sam-elevated border border-sam-border rounded px-2 py-0.5 text-[11px] font-medium text-sam-ink-primary focus:outline-none focus:border-sam-accent"
          >
            {CODE_LANGUAGES.map((lang) => (
              <option key={lang.id} value={lang.id}>
                {lang.label}
              </option>
            ))}
          </select>
          {!readOnly && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setEditing((v) => !v)}
              className="px-1.5 py-0.5 rounded text-[11px] text-sam-ink-muted hover:text-sam-ink-primary hover:bg-sam-subtle"
            >
              {editing ? "Visualizar" : "Editar"}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              updateBlock(block.id, { props: { wrapLines: !wrap } })
            }
            className="px-1.5 py-0.5 rounded text-[11px] text-sam-ink-secondary hover:bg-sam-subtle flex items-center gap-1"
          >
            <WrapText className="w-3 h-3" />
            <span className="hidden sm:inline">Quebra</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              const ok = await copyTextSafely(block.plainText);
              if (ok) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }
            }}
            className="px-2 py-0.5 rounded bg-sam-elevated border border-sam-border text-sam-ink-primary text-[11px] flex items-center gap-1"
          >
            {copied ? (
              <Check className="w-3 h-3 text-sam-success" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            {copied ? "Copiado" : "Copiar"}
          </button>
        </div>
      </div>

      {editing && !readOnly ? (
        <textarea
          value={block.plainText}
          onBlur={() => {
            if (block.plainText.trim()) setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Tab") {
              e.preventDefault();
              const target = e.currentTarget;
              const start = target.selectionStart;
              const end = target.selectionEnd;
              const next =
                block.plainText.slice(0, start) +
                "  " +
                block.plainText.slice(end);
              updateBlock(block.id, { plainText: next, html: next });
              requestAnimationFrame(() => {
                target.selectionStart = target.selectionEnd = start + 2;
              });
            }
          }}
          onChange={(e) =>
            updateBlock(block.id, {
              plainText: e.target.value,
              html: e.target.value,
            })
          }
          spellCheck={false}
          rows={Math.max(3, block.plainText.split("\n").length + 1)}
          className={cn(
            "w-full bg-transparent p-3 font-mono text-xs text-sam-ink-primary focus:outline-none resize-y leading-relaxed",
            wrap ? "whitespace-pre-wrap" : "whitespace-pre overflow-x-auto"
          )}
          placeholder="Digite ou cole seu código aqui..."
        />
      ) : (
        <pre
          onClick={() => !readOnly && setEditing(true)}
          title={readOnly ? undefined : "Clique para editar o código"}
          className={cn(
            "sam-code-pre p-3 font-mono text-xs text-sam-ink-primary leading-relaxed cursor-text m-0",
            wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre overflow-x-auto"
          )}
        >
          <code
            dangerouslySetInnerHTML={{
              __html:
                highlightedHtml ||
                `<span class="text-sam-ink-faint italic">Clique para escrever código...</span>`,
            }}
          />
        </pre>
      )}
    </div>
  );
}

// 4. TABELA SIMPLES
export function SimpleTableBlockRenderer({
  block,
  readOnly,
}: {
  block: SamBlock;
  readOnly: boolean;
}) {
  const { updateBlock } = useWorkspaceStore();
  const rows = block.props.tableRows ?? [
    ["Coluna 1", "Coluna 2"],
    ["", ""],
  ];
  const hasHeader = block.props.hasHeaderRow ?? true;

  const updateMatrix = (nextRows: string[][]) => {
    const plain = nextRows.map((r) => r.join(" | ")).join(" ; ");
    updateBlock(block.id, {
      plainText: plain,
      props: { tableRows: nextRows },
    });
  };

  return (
    <div className="my-2 space-y-1.5">
      <div className="overflow-x-auto rounded-sam-md border border-sam-border">
        <table className="w-full border-collapse text-xs">
          <tbody>
            {rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className={cn(
                  "border-b border-sam-border last:border-b-0",
                  hasHeader && rIdx === 0
                    ? "bg-sam-surface font-semibold text-sam-ink-primary"
                    : "bg-sam-elevated text-sam-ink-secondary"
                )}
              >
                {row.map((cell, cIdx) => (
                  <td
                    key={cIdx}
                    className="border-r border-sam-border last:border-r-0 p-0 min-w-[130px]"
                  >
                    <input
                      type="text"
                      readOnly={readOnly}
                      value={cell}
                      onChange={(e) => {
                        const copy = rows.map((r) => [...r]);
                        copy[rIdx][cIdx] = e.target.value;
                        updateMatrix(copy);
                      }}
                      className="w-full bg-transparent px-2.5 py-1.5 focus:outline-none focus:bg-sam-accent-soft/30"
                      placeholder="—"
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!readOnly && (
        <div className="flex items-center gap-2 text-[11px]">
          <button
            type="button"
            onClick={() =>
              updateMatrix([
                ...rows,
                new Array(rows[0]?.length || 2).fill(""),
              ])
            }
            className="px-2 py-0.5 rounded bg-sam-subtle hover:bg-sam-border text-sam-ink-secondary"
          >
            + Linha
          </button>
          <button
            type="button"
            onClick={() =>
              updateMatrix(
                rows.map((r, i) => [
                  ...r,
                  hasHeader && i === 0 ? `Coluna ${r.length + 1}` : "",
                ])
              )
            }
            className="px-2 py-0.5 rounded bg-sam-subtle hover:bg-sam-border text-sam-ink-secondary"
          >
            + Coluna
          </button>
          {rows.length > 1 && (
            <button
              type="button"
              onClick={() => updateMatrix(rows.slice(0, -1))}
              className="px-2 py-0.5 rounded hover:bg-sam-subtle text-sam-ink-muted flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" /> Remover última linha
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// 5. SUMÁRIO AUTOMÁTICO (H1–H6)
export function TableOfContentsRenderer({ pageId }: { pageId: string }) {
  const { blocks } = useWorkspaceStore();
  const headings = blocks
    .filter(
      (b) =>
        b.pageId === pageId &&
        (b.type.startsWith("HEADING_") || b.type.startsWith("TOGGLE_HEADING_"))
    )
    .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));

  return (
    <div className="my-2 p-3 rounded-sam-md bg-sam-surface/80 border border-sam-border space-y-1.5">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sam-ink-muted">
        <ListTree className="w-3.5 h-3.5 text-sam-accent" />
        Índice desta Nota
      </div>
      {headings.length === 0 ? (
        <p className="text-xs text-sam-ink-muted">
          Adicione Títulos (H1–H6) para montar o índice automaticamente.
        </p>
      ) : (
        <div className="space-y-1">
          {headings.map((h) => {
            const level = Number(h.type.slice(-1)) || 1;
            return (
              <button
                key={h.id}
                type="button"
                style={{ paddingLeft: `${(level - 1) * 12}px` }}
                onClick={() => {
                  document
                    .getElementById(`block-${h.id}`)
                    ?.scrollIntoView({ behavior: "smooth", block: "center" });
                }}
                className="block text-left text-xs text-sam-ink-secondary hover:text-sam-accent hover:underline truncate w-full"
              >
                {h.plainText || "Seção"}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// 6. BOTÃO DE AÇÃO RÁPIDA
export function AutomationButtonRenderer({
  block,
  readOnly,
}: {
  block: SamBlock;
  readOnly: boolean;
}) {
  const { runAutomationButton, updateBlock } = useWorkspaceStore();
  const [editing, setEditing] = useState(false);
  const [justRan, setJustRan] = useState(false);

  return (
    <div className="my-1.5 inline-flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={readOnly}
          onClick={() => {
            if (readOnly) return;
            runAutomationButton(block.id);
            setJustRan(true);
            setTimeout(() => setJustRan(false), 1400);
          }}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-sam-md bg-sam-accent text-white text-xs font-semibold shadow-xs hover:bg-sam-accent-hover transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>{block.props.buttonLabel || "Inserir modelo rápido"}</span>
          {justRan && <Check className="w-3.5 h-3.5" />}
        </button>
        {!readOnly && (
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="text-[11px] text-sam-ink-muted hover:text-sam-ink-primary"
          >
            Renomear
          </button>
        )}
      </div>

      {editing && !readOnly && (
        <div className="p-2 rounded-sam-md bg-sam-surface border border-sam-border flex items-center gap-2 text-xs">
          <input
            type="text"
            value={block.props.buttonLabel || ""}
            onChange={(e) =>
              updateBlock(block.id, { props: { buttonLabel: e.target.value } })
            }
            className="bg-sam-elevated border border-sam-border rounded px-2 py-1 text-xs"
          />
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="px-2 py-1 rounded bg-sam-accent text-white text-xs"
          >
            Salvar
          </button>
        </div>
      )}
    </div>
  );
}

// 7. MÍDIA E INCORPORAÇÃO (IMAGEM, PDF INCORPORADO, ÁUDIO, VÍDEO, LINKS EXTERNOS)
export function MediaAndEmbedBlockRenderer({
  block,
  readOnly,
}: {
  block: SamBlock;
  readOnly: boolean;
}) {
  const { activeVaultId, updateBlock, pages, openPageInTab, showToast } =
    useWorkspaceStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [urlInput, setUrlInput] = useState(block.props.url || "");
  const resolvedMediaUrl = useResolvedMediaUrl(block.props.url);
  const [pdfMeta, setPdfMeta] = useState<PdfIndexMeta | null>(null);
  const [pdfIndexing, setPdfIndexing] = useState<{
    cur: number;
    total: number;
  } | null>(null);

  const isPdfBlock =
    block.type === "PDF_EMBED" ||
    block.props.mimeType === "application/pdf" ||
    Boolean(block.props.fileName?.toLowerCase().endsWith(".pdf"));

  useEffect(() => {
    if (!isPdfBlock || !block.props.url) {
      setPdfMeta(null);
      return;
    }
    let cancelled = false;
    const refresh = () => {
      void getPdfIndexMetaForBlock(activeVaultId, block.id).then((meta) => {
        if (!cancelled) setPdfMeta(meta);
      });
    };
    refresh();
    window.addEventListener("sam-pdf-index-updated", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("sam-pdf-index-updated", refresh);
    };
  }, [activeVaultId, block.id, block.props.url, isPdfBlock]);

  const handleManualPdfIndex = async () => {
    if (!block.props.url || pdfIndexing) return;
    const hostPage = pages.find((p) => p.id === block.pageId);
    const fileName = block.props.fileName || "Documento.pdf";
    setPdfIndexing({ cur: 0, total: 1 });
    try {
      const doc = await indexPdfFromUrlForAi({
        url: block.props.url,
        workspaceId: activeVaultId,
        pageId: block.pageId,
        blockId: block.id,
        ancestryPath: hostPage?.ancestryPath ?? "/",
        fileName,
        onProgress: (cur, total) => setPdfIndexing({ cur, total }),
      });
      setPdfMeta({
        fileName: doc.fileName,
        totalPages: doc.totalPages,
        pagesWithText: doc.pagesWithText,
        chunkCount: doc.chunkCount,
        indexedAt: doc.indexedAt,
      });
      if (doc.pagesWithText > 0) {
        showToast(
          `PDF "${fileName}" indexado para a IA (${doc.pagesWithText}/${doc.totalPages} págs.)!`
        );
      } else {
        showToast(
          `"${fileName}" parece ser um PDF escaneado (sem texto selecionável).`
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : `Não foi possível ler "${fileName}" para a IA.`
      );
    } finally {
      setPdfIndexing(null);
    }
  };

  if (block.type === "SUBPAGE") {
    const sub = pages.find((p) => p.id === block.targetPageId);
    return (
      <button
        type="button"
        onClick={() => sub && openPageInTab(sub.id)}
        className="my-1 w-full text-left px-3 py-2 rounded-sam-md bg-sam-surface hover:bg-sam-subtle border border-sam-border flex items-center justify-between transition-colors"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-sam-ink-primary">
          <SamPageIcon
            kind={sub?.kind}
            iconValue={sub?.iconValue}
            className="w-4 h-4 text-sam-ink-muted shrink-0"
          />
          <span className="underline decoration-sam-borderStrong underline-offset-4">
            {sub?.title || "Subnota"}
          </span>
        </span>
        <ExternalLink className="w-3.5 h-3.5 text-sam-ink-muted" />
      </button>
    );
  }

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    showToast(`Enviando "${file.name}"...`);
    let lastPctToast = 0;
    const uploaded = await uploadSamFile(file, {
      onProgress: (pct) => {
        const nowMs = Date.now();
        if (pct < 100 && nowMs - lastPctToast > 900) {
          lastPctToast = nowMs;
          showToast(`Enviando "${file.name}" (${pct}%)...`);
        }
      },
    });
    if (!uploaded.ok) {
      showToast(uploaded.error);
      return;
    }
    updateBlock(block.id, {
      plainText: uploaded.fileName,
      props: {
        url: uploaded.url,
        fileName: uploaded.fileName,
        fileSizeBytes: uploaded.sizeBytes,
        mimeType: uploaded.mimeType,
        widthPercent: 85,
      },
    });
    showToast(
      uploaded.destination === "google-drive"
        ? `"${uploaded.fileName}" salvo no seu Google Drive!`
        : uploaded.destination === "local-device"
          ? `"${uploaded.fileName}" salvo neste aparelho!`
          : `"${uploaded.fileName}" enviado com sucesso!`
    );

    const isUploadedPdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");
    if (isUploadedPdf) {
      const hostPage = pages.find((p) => p.id === block.pageId);
      setPdfIndexing({ cur: 0, total: 1 });
      void indexPdfFileForAi({
        file,
        workspaceId: activeVaultId,
        pageId: block.pageId,
        blockId: block.id,
        ancestryPath: hostPage?.ancestryPath ?? "/",
        fileName: uploaded.fileName,
        onProgress: (cur, total) => setPdfIndexing({ cur, total }),
      })
        .then((doc) => {
          setPdfMeta({
            fileName: doc.fileName,
            totalPages: doc.totalPages,
            pagesWithText: doc.pagesWithText,
            chunkCount: doc.chunkCount,
            indexedAt: doc.indexedAt,
          });
          if (doc.pagesWithText > 0) {
            showToast(
              `IA pronta para responder sobre "${doc.fileName}" (${doc.pagesWithText}/${doc.totalPages} págs.)!`
            );
          }
        })
        .catch(() => {
          // O usuário ainda pode tentar manualmente pelo botão "Indexar para IA"
        })
        .finally(() => {
          setPdfIndexing(null);
        });
    }
  };

  const friendlyLabels: Record<string, { title: string; accept?: string; icon: React.ReactNode }> = {
    IMAGE: {
      title: "Inserir Imagem ou Foto",
      accept: "image/*",
      icon: <ImageIcon className="w-4 h-4 text-emerald-500" />,
    },
    PDF_EMBED: {
      title: "Inserir Documento PDF",
      accept: "application/pdf,.pdf",
      icon: <FileText className="w-4 h-4 text-rose-500" />,
    },
    VIDEO: {
      title: "Inserir Vídeo",
      accept: "video/*",
      icon: <Video className="w-4 h-4 text-amber-500" />,
    },
    AUDIO: {
      title: "Inserir Áudio ou Gravação",
      accept: "audio/*",
      icon: <Music className="w-4 h-4 text-violet-500" />,
    },
    FILE_ATTACHMENT: {
      title: "Anexar Arquivo",
      icon: <Paperclip className="w-4 h-4 text-sam-accent" />,
    },
    WEB_BOOKMARK: {
      title: "Salvar Link Externo",
      icon: <Bookmark className="w-4 h-4 text-sam-accent" />,
    },
    EMBED: {
      title: "Incorporar Conteúdo da Web",
      icon: <Globe className="w-4 h-4 text-sam-accent" />,
    },
  };

  if (!block.props.url) {
    const meta = friendlyLabels[block.type] ?? friendlyLabels.FILE_ATTACHMENT;
    return (
      <div className="my-2 p-3.5 rounded-sam-md bg-sam-surface border border-dashed border-sam-borderStrong space-y-2.5 text-xs">
        <div className="flex items-center gap-2 font-medium text-sam-ink-primary">
          {meta.icon}
          <span>{meta.title}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {block.type !== "WEB_BOOKMARK" && block.type !== "EMBED" && (
            <>
              <button
                type="button"
                disabled={readOnly}
                onClick={() => fileRef.current?.click()}
                className="px-3 py-1.5 rounded-sam-sm bg-sam-accent text-white font-medium flex items-center gap-1.5 hover:bg-sam-accent-hover"
              >
                <Upload className="w-3.5 h-3.5" />
                Escolher do computador
              </button>
              <input
                ref={fileRef}
                type="file"
                accept={meta.accept}
                className="hidden"
                onChange={handleUpload}
              />
            </>
          )}
          <input
            type="url"
            disabled={readOnly}
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Ou cole um link da internet (https://...)..."
            className="flex-1 min-w-[200px] bg-sam-elevated border border-sam-border rounded-sam-sm px-2.5 py-1.5 text-sam-ink-primary focus:outline-none focus:border-sam-accent disabled:opacity-50"
          />
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              if (readOnly) return;
              const raw = urlInput.trim();
              if (!raw) return;
              const normalized = /^https?:\/\//i.test(raw) || raw.startsWith("/")
                ? raw
                : `https://${raw}`;
              const safe = sanitizeHrefUrl(normalized);
              if (safe === "#") {
                useWorkspaceStore.getState().showToast("Endereço de link inválido.");
                return;
              }
              let host = safe;
              try {
                host = new URL(safe).hostname;
              } catch {
                host = safe;
              }
              updateBlock(block.id, {
                plainText: safe,
                props: {
                  url: safe,
                  fileName: safe.split("/").pop() || "Documento",
                  bookmarkTitle: host,
                  bookmarkDescription: safe,
                  bookmarkSiteName: host,
                  widthPercent: 85,
                },
              });
            }}
            className="px-3 py-1.5 rounded-sam-sm bg-sam-elevated border border-sam-border hover:border-sam-accent font-medium text-sam-ink-primary disabled:opacity-50"
          >
            Inserir
          </button>
        </div>
      </div>
    );
  }

  const safeMediaUrl = sanitizeHrefUrl(resolvedMediaUrl);

  // Visualizador Incorporado de PDF
  if (block.type === "PDF_EMBED") {
    return (
      <div className="my-2.5 rounded-sam-lg overflow-hidden border border-sam-border bg-sam-surface">
        <div className="px-3 py-2 bg-sam-elevated border-b border-sam-border flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="flex items-center gap-2 font-medium text-sam-ink-primary truncate min-w-0">
            <FileText className="w-4 h-4 text-rose-500 shrink-0" />
            <span className="truncate">
              {block.props.fileName || "Documento PDF"}
            </span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {pdfIndexing ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sam-accent-soft text-sam-accent text-[11px] font-medium">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>
                  Lendo pág. {pdfIndexing.cur}/{pdfIndexing.total}
                </span>
              </span>
            ) : pdfMeta ? (
              pdfMeta.pagesWithText > 0 ? (
                <button
                  type="button"
                  onClick={() => void handleManualPdfIndex()}
                  title={`${pdfMeta.pagesWithText} de ${pdfMeta.totalPages} páginas indexadas para a IA — clique para reindexar`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[11px] font-medium transition-colors"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>IA pronta · {pdfMeta.totalPages} págs</span>
                </button>
              ) : (
                <span
                  title="Este PDF parece conter apenas imagens escaneadas sem camada de texto selecionável"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 text-[11px] font-medium"
                >
                  Sem texto (escaneado)
                </span>
              )
            ) : (
              <button
                type="button"
                onClick={() => void handleManualPdfIndex()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sam-subtle hover:bg-sam-accent-soft hover:text-sam-accent border border-sam-border text-[11px] font-medium text-sam-ink-secondary transition-colors"
                title="Extrai o texto página por página para a IA responder perguntas sobre este PDF"
              >
                <Sparkles className="w-3 h-3" />
                <span>Indexar para IA</span>
              </button>
            )}
            <a
              href={safeMediaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sam-accent hover:underline flex items-center gap-1 shrink-0"
            >
              <span>Abrir</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
        <iframe
          src={safeMediaUrl}
          title={block.props.fileName || "PDF"}
          sandbox="allow-scripts allow-popups"
          className="w-full h-[460px] border-0 bg-white"
        />
      </div>
    );
  }

  if (block.type === "IMAGE") {
    const widthPct = block.props.widthPercent ?? 85;
    return (
      <figure className="my-2 space-y-1.5">
        <div
          style={{ width: `${widthPct}%` }}
          className="relative group rounded-sam-md overflow-hidden border border-sam-border bg-sam-surface"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={safeMediaUrl}
            alt={block.props.caption || "Imagem"}
            className="w-full h-auto block"
          />
          {!readOnly && (
            <div className="opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity absolute bottom-2 right-2 bg-black/75 text-white px-2 py-1 rounded flex items-center gap-2 text-[10px]">
              <span>Tamanho: {widthPct}%</span>
              <input
                type="range"
                min={25}
                max={100}
                value={widthPct}
                onChange={(e) =>
                  updateBlock(block.id, {
                    props: { widthPercent: Number(e.target.value) },
                  })
                }
                className="w-20 accent-indigo-400"
              />
            </div>
          )}
        </div>
        <input
          type="text"
          readOnly={readOnly}
          value={block.props.caption ?? ""}
          onChange={(e) =>
            updateBlock(block.id, { props: { caption: e.target.value } })
          }
          placeholder="Escreva uma legenda opcional..."
          className="w-full bg-transparent text-xs text-sam-ink-muted focus:outline-none"
        />
      </figure>
    );
  }

  if (block.type === "VIDEO") {
    const isDrivePreview = /drive\.google\.com\/file\/d\/[^/]+\/preview/i.test(
      safeMediaUrl
    );
    return (
      <div className="my-2 rounded-sam-md overflow-hidden border border-sam-border bg-black">
        {isDrivePreview ? (
          <iframe
            src={safeMediaUrl}
            title={block.props.fileName || "Vídeo"}
            allow="autoplay; fullscreen"
            className="w-full h-[360px] border-0"
          />
        ) : (
          <video src={safeMediaUrl} controls className="w-full max-h-[420px]" />
        )}
      </div>
    );
  }

  if (block.type === "AUDIO") {
    const isDrivePreview = /drive\.google\.com\/file\/d\/[^/]+\/preview/i.test(
      safeMediaUrl
    );
    return (
      <div className="my-2 p-3 rounded-sam-md bg-sam-surface border border-sam-border">
        {isDrivePreview ? (
          <iframe
            src={safeMediaUrl}
            title={block.props.fileName || "Áudio"}
            allow="autoplay"
            className="w-full h-[80px] border-0 rounded"
          />
        ) : (
          <audio src={safeMediaUrl} controls className="w-full" />
        )}
      </div>
    );
  }

  if (block.type === "FILE_ATTACHMENT") {
    return (
      <a
        href={safeMediaUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="my-1.5 flex items-center justify-between px-3 py-2.5 rounded-sam-md bg-sam-surface hover:bg-sam-subtle border border-sam-border text-xs"
      >
        <span className="flex items-center gap-2 font-medium text-sam-ink-primary">
          <Paperclip className="w-4 h-4 text-sam-accent" />
          <span>{block.props.fileName || block.props.url}</span>
        </span>
        <span className="text-[11px] text-sam-ink-muted">Abrir arquivo</span>
      </a>
    );
  }

  if (block.type === "WEB_BOOKMARK") {
    return (
      <a
        href={safeMediaUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="my-1.5 block p-3 rounded-sam-md bg-sam-surface hover:bg-sam-subtle border border-sam-border transition-colors"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-semibold text-sam-ink-primary truncate">
              {block.props.bookmarkTitle || block.props.url}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-sam-accent">
              <Globe className="w-3 h-3" />
              <span className="truncate">{block.props.url}</span>
            </div>
          </div>
          <ExternalLink className="w-4 h-4 text-sam-ink-muted shrink-0" />
        </div>
      </a>
    );
  }

  return (
    <div className="my-2 rounded-sam-md overflow-hidden border border-sam-border bg-sam-surface">
      <iframe
        src={safeMediaUrl}
        title={block.props.caption || "Conteúdo incorporado"}
        className="w-full h-80 border-0"
        sandbox="allow-scripts allow-popups"
      />
    </div>
  );
}
