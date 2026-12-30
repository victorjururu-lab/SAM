"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  Bookmark,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronRightSquare,
  Combine,
  Copy,
  FileText,
  GripVertical,
  Hash,
  Heading2,
  Image as ImageIcon,
  Link2,
  List,
  Minus,
  Plus,
  Repeat,
  Sparkles,
  Square,
  Tag,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import {
  applyAutocorrectInEditable,
  applyAutocorrectInTextareaValue,
} from "@/lib/editor/pt-br-autocorrect";
import { isMergeableTextBlock } from "@/lib/editor/block-merge";
import {
  buildGlossaryLookup,
  findGlossaryEntriesInText,
  type GlossaryLookupIndex,
} from "@/lib/glossary/glossary-matcher";
import { GlossaryHtmlViewer } from "@/components/glossary/glossary-tooltip";
import { DEFAULT_APPEARANCE } from "@/types/appearance";
import type { BlockType, SamBlock, SamPage } from "@/types/workspace";
import type { SamColorToken } from "@/types/blocks";
import {
  SlashCommandMenu,
  type SlashMenuItem,
} from "@/components/editor/slash-menu/slash-command-menu";
import { FloatingSelectionToolbar } from "@/components/editor/floating-toolbar/floating-selection-toolbar";
import { InlineAiPopover } from "@/components/ai/inline-assistant/inline-ai-popover";
import {
  AutomaticBacklinksPanel,
  MentionAndWikiPopup,
} from "@/components/editor/mentions/mention-and-backlinks";
import {
  AutomationButtonRenderer,
  CodeBlockRenderer,
  EquationBlockRenderer,
  MediaAndEmbedBlockRenderer,
  SimpleTableBlockRenderer,
  SyncedBlockRenderer,
  TableOfContentsRenderer,
} from "@/components/editor/advanced-blocks";
import { PageCoverHeader } from "@/components/editor/page-cover-header";
import { samYjsCollab } from "@/lib/collab/yjs-sync";
import {
  SAM_CALLOUT_ICON_KEYS,
  SAM_NOTE_ICON_KEYS,
  SamCalloutIcon,
  SamPageIcon,
  normalizeIconKey,
} from "@/components/brand/sam-item-icon";
import {
  exportPageToMarkdown,
  parseMarkdownToBlocks,
} from "@/lib/import-export/converters";
import {
  cn,
  copyTextSafely,
  escapeHtml,
  sanitizeInlineHtml,
  stripHtmlToText,
} from "@/lib/utils/cn";
import {
  inferBlockTypeForFile,
  uploadSamFile,
} from "@/lib/upload/upload-media";
import { indexPdfFileForAi } from "@/lib/ai/rag/pdf-rag-indexer";
import {
  buildWikiHyperlinkHtml,
  convertBracketLinksToHyperlinks,
  findNoteByTitleOrAlias,
} from "@/lib/utils/wiki-links";
import { compareSortOrder } from "@/lib/utils/fractional";

/** Garante que um bloco possa receber foco sem rolar a página para o topo de blocos longos. */
function ensureEditableAndFocus(el: HTMLElement) {
  if (el.getAttribute("contenteditable") !== "true") {
    el.setAttribute("contenteditable", "true");
  }
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}

/** Rola apenas o mínimo necessário para manter a linha do cursor visível (nunca pula para o topo do bloco). */
function scrollCaretIntoViewIfNeeded(el: HTMLElement, range: Range) {
  try {
    const rects = range.getClientRects();
    const caretRect = rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect();
    if (!caretRect || (caretRect.width === 0 && caretRect.height === 0)) return;
    let scroller: HTMLElement | null = el.parentElement;
    while (scroller) {
      const style = window.getComputedStyle(scroller);
      if (
        (style.overflowY === "auto" || style.overflowY === "scroll") &&
        scroller.scrollHeight > scroller.clientHeight
      ) {
        break;
      }
      scroller = scroller.parentElement;
    }
    if (!scroller) return;
    const sRect = scroller.getBoundingClientRect();
    const pad = 40;
    if (caretRect.top < sRect.top + pad) {
      scroller.scrollTop -= sRect.top + pad - caretRect.top;
    } else if (caretRect.bottom > sRect.bottom - pad) {
      scroller.scrollTop += caretRect.bottom - (sRect.bottom - pad);
    }
  } catch {
    /* ignora */
  }
}

/** Obtém a posição de caractere sob (clientX, clientY) dentro de um elemento (ex.: GlossaryHtmlViewer). */
function getCharOffsetFromPoint(
  containerEl: HTMLElement,
  clientX: number,
  clientY: number
): number | null {
  try {
    const doc = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
      caretPositionFromPoint?: (
        x: number,
        y: number
      ) => { offsetNode: Node; offset: number } | null;
    };
    let range: Range | null = null;
    if (typeof doc.caretRangeFromPoint === "function") {
      range = doc.caretRangeFromPoint(clientX, clientY);
    } else if (typeof doc.caretPositionFromPoint === "function") {
      const pos = doc.caretPositionFromPoint(clientX, clientY);
      if (pos) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
      }
    }
    if (!range || !containerEl.contains(range.startContainer)) return null;
    const pre = document.createRange();
    pre.selectNodeContents(containerEl);
    pre.setEnd(range.startContainer, range.startOffset);
    return pre.toString().length;
  } catch {
    return null;
  }
}

/** Posiciona o cursor de texto no início ou no final de um elemento editável sem rolar para o topo do bloco. */
function placeCaretAtStart(el: HTMLElement, options?: { ensureVisible?: boolean }) {
  try {
    ensureEditableAndFocus(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    if (options?.ensureVisible) scrollCaretIntoViewIfNeeded(el, range);
  } catch {
    /* ignora */
  }
}

function placeCaretAtEnd(el: HTMLElement, options?: { ensureVisible?: boolean }) {
  try {
    ensureEditableAndFocus(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    if (options?.ensureVisible) scrollCaretIntoViewIfNeeded(el, range);
  } catch {
    /* ignora */
  }
}

function placeCaretAtCharOffset(
  el: HTMLElement,
  targetOffset: number,
  options?: { ensureVisible?: boolean }
) {
  try {
    ensureEditableAndFocus(el);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let remaining = targetOffset;
    let node: Node | null = walker.nextNode();
    while (node) {
      const len = node.textContent?.length ?? 0;
      if (remaining <= len) {
        const range = document.createRange();
        range.setStart(node, Math.max(0, remaining));
        range.collapse(true);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        if (options?.ensureVisible) scrollCaretIntoViewIfNeeded(el, range);
        return;
      }
      remaining -= len;
      node = walker.nextNode();
    }
    placeCaretAtEnd(el, options);
  } catch {
    placeCaretAtEnd(el, options);
  }
}

function placeCaretAtPoint(el: HTMLElement, clientX: number, clientY: number) {
  try {
    ensureEditableAndFocus(el);
    const doc = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
      caretPositionFromPoint?: (
        x: number,
        y: number
      ) => { offsetNode: Node; offset: number } | null;
    };
    let range: Range | null = null;
    if (typeof doc.caretRangeFromPoint === "function") {
      range = doc.caretRangeFromPoint(clientX, clientY);
    } else if (typeof doc.caretPositionFromPoint === "function") {
      const pos = doc.caretPositionFromPoint(clientX, clientY);
      if (pos) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
      }
    }
    if (range && el.contains(range.startContainer)) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      return;
    }
    placeCaretAtEnd(el);
  } catch {
    placeCaretAtEnd(el);
  }
}

function getDomOrderedBlockIds(root: HTMLElement | null): string[] {
  if (!root) return [];
  const ids: string[] = [];
  root
    .querySelectorAll<HTMLElement>("[data-sam-block-id]")
    .forEach((el) => {
      const id = el.getAttribute("data-sam-block-id");
      if (id && !ids.includes(id)) ids.push(id);
    });
  return ids;
}

function getSelectionMultiBlockIds(
  root: HTMLElement | null,
  sel: Selection
): string[] {
  if (!root || sel.rangeCount === 0 || sel.isCollapsed) return [];
  const range = sel.getRangeAt(0);
  const startEl =
    range.startContainer instanceof HTMLElement
      ? range.startContainer
      : range.startContainer.parentElement;
  const endEl =
    range.endContainer instanceof HTMLElement
      ? range.endContainer
      : range.endContainer.parentElement;
  const startBlockEl = startEl?.closest<HTMLElement>("[data-sam-block-id]");
  const endBlockEl = endEl?.closest<HTMLElement>("[data-sam-block-id]");
  if (!startBlockEl || !endBlockEl) return [];
  if (!root.contains(startBlockEl) || !root.contains(endBlockEl)) return [];
  if (startBlockEl === endBlockEl) {
    const id = startBlockEl.getAttribute("data-sam-block-id");
    return id ? [id] : [];
  }
  const allBlockEls = Array.from(
    root.querySelectorAll<HTMLElement>("[data-sam-block-id]")
  );
  const startIdx = allBlockEls.indexOf(startBlockEl);
  const endIdx = allBlockEls.indexOf(endBlockEl);
  if (startIdx < 0 || endIdx < 0) return [];
  const lo = Math.min(startIdx, endIdx);
  const hi = Math.max(startIdx, endIdx);
  const ids: string[] = [];
  for (let i = lo; i <= hi; i++) {
    const el = allBlockEls[i];
    if (range.intersectsNode(el)) {
      const id = el.getAttribute("data-sam-block-id");
      if (id && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

function getCaretCharOffset(el: HTMLElement): { offset: number; collapsed: boolean } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer)) return null;
  const preRange = range.cloneRange();
  preRange.selectNodeContents(el);
  preRange.setEnd(range.startContainer, range.startOffset);
  return {
    offset: preRange.toString().length,
    collapsed: range.collapsed,
  };
}

function isCaretOnFirstLine(el: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return true;
  const range = sel.getRangeAt(0);
  const caretRect = range.getClientRects()[0];
  if (!caretRect) return true;
  const elRect = el.getBoundingClientRect();
  return caretRect.top - elRect.top < 18;
}

function isCaretOnLastLine(el: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return true;
  const range = sel.getRangeAt(0);
  const caretRect = range.getClientRects()[0];
  if (!caretRect) return true;
  const elRect = el.getBoundingClientRect();
  return elRect.bottom - caretRect.bottom < 18;
}

const CALLOUT_COLOR_STYLES: Record<SamColorToken, string> = {
  default: "bg-sam-surface border-sam-border",
  slate: "bg-slate-500/10 border-slate-500/30",
  stone: "bg-stone-500/10 border-stone-500/30",
  amber: "bg-amber-500/10 border-amber-500/35",
  orange: "bg-orange-500/10 border-orange-500/35",
  emerald: "bg-emerald-500/10 border-emerald-500/35",
  teal: "bg-teal-500/10 border-teal-500/35",
  cobalt: "bg-indigo-500/10 border-indigo-500/35",
  violet: "bg-violet-500/10 border-violet-500/35",
  magenta: "bg-pink-500/10 border-pink-500/35",
  crimson: "bg-rose-500/10 border-rose-500/35",
};

const TURN_INTO_TYPES: Array<{ type: BlockType; label: string }> = [
  { type: "PARAGRAPH", label: "Texto comum" },
  { type: "HEADING_1", label: "Título 1 (H1)" },
  { type: "HEADING_2", label: "Título 2 (H2)" },
  { type: "HEADING_3", label: "Título 3 (H3)" },
  { type: "HEADING_4", label: "Título 4 (H4)" },
  { type: "HEADING_5", label: "Título 5 (H5)" },
  { type: "HEADING_6", label: "Título 6 (H6)" },
  { type: "BULLETED_LIST_ITEM", label: "Lista com Marcadores" },
  { type: "NUMBERED_LIST_ITEM", label: "Lista Numerada" },
  { type: "TASK_ITEM", label: "Checklist (Tarefa)" },
  { type: "TOGGLE", label: "Seção Recolhível (Toggle)" },
  { type: "QUOTE", label: "Citação" },
  { type: "CALLOUT", label: "Caixa de Destaque" },
];

export interface SamBlockEditorProps {
  page: SamPage;
  renderDatabaseEmbed?: (params: {
    databaseId: string;
    linkedViewId?: string | null;
  }) => React.ReactNode;
}

export function SamBlockEditor({
  page,
  renderDatabaseEmbed,
}: SamBlockEditorProps) {
  const {
    activeVaultId,
    blocks,
    highlightedBlockId,
    selectedBlockIds,
    setSelectedBlockIds,
    toggleBlockSelection,
    updatePage,
    addPageAlias,
    removePageAlias,
    addPageTag,
    removePageTag,
    setActiveTagFilter,
    addBlock,
    updateBlock,
    deleteBlocks,
    mergeBlocks,
    moveOrColumnizeBlock,
    resizeAdjacentColumns,
    createDatabase,
    applyRemoteYjsBlocks,
    openPageInTab,
    replacePageBlocksWithParsed,
    currentUserId,
    showToast,
    setTemplatesModalOpen,
  } = useWorkspaceStore();

  const [editorMode, setEditorMode] = useState<"LIVE_PREVIEW" | "RAW_MARKDOWN">(
    "LIVE_PREVIEW"
  );
  const [rawMdDraft, setRawMdDraft] = useState("");
  const rawMdInitialRef = useRef("");
  const [rawMdDirty, setRawMdDirty] = useState(false);

  useEffect(() => {
    setEditorMode("LIVE_PREVIEW");
    setRawMdDraft("");
    rawMdInitialRef.current = "";
    setRawMdDirty(false);
    setActiveSlash(null);
    setActiveMention(null);
    setInlineAiState(null);
    setSelectionToolbar(null);
  }, [page.id]);
  const appearanceLayout = useAppearanceStore((s) => s.config.layout);
  const spellcheckConfig = useAppearanceStore(
    (s) => s.config.spellcheck ?? DEFAULT_APPEARANCE.spellcheck
  );
  const glossaryPages = useWorkspaceStore((s) => s.pages);
  const glossariesMap = useWorkspaceStore((s) => s.glossaries);
  const glossaryLookup = React.useMemo(
    () => buildGlossaryLookup(glossaryPages, glossariesMap),
    [glossaryPages, glossariesMap]
  );
  const [showQuickToolbar, setShowQuickToolbar] = useState(false);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [openCoverPickerNow, setOpenCoverPickerNow] = useState(false);

  const [activeSlash, setActiveSlash] = useState<{
    blockId: string;
    query: string;
  } | null>(null);
  const [activeMention, setActiveMention] = useState<{
    blockId: string;
    mode: "AT_MENTION" | "WIKI_LINK";
    query: string;
  } | null>(null);
  const [inlineAiState, setInlineAiState] = useState<{
    blockId: string;
    selectedText?: string;
  } | null>(null);
  const [selectionToolbar, setSelectionToolbar] = useState<{
    position: { top: number; left: number };
    blockId: string;
    blockIds: string[];
    text: string;
  } | null>(null);

  const [tagDraft, setTagDraft] = useState("");
  const [aliasDraft, setAliasDraft] = useState("");
  const [showAliasInput, setShowAliasInput] = useState(false);
  const [activeDragBlockId, setActiveDragBlockId] = useState<string | null>(null);
  const editorRootRef = useRef<HTMLDivElement>(null);
  const crossBlockDragRef = useRef<{
    startBlockId: string;
    wasFocused: boolean;
    active: boolean;
  } | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 100, tolerance: 5 } })
  );

  useEffect(() => {
    const unsub = samYjsCollab.subscribePage(page.id, (remoteBlocks) => {
      applyRemoteYjsBlocks(page.id, remoteBlocks);
    });
    return unsub;
  }, [applyRemoteYjsBlocks, page.id]);

  useEffect(() => {
    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        setSelectionToolbar(null);
        return;
      }
      const root = editorRootRef.current;
      const anchorEl =
        sel.anchorNode instanceof HTMLElement
          ? sel.anchorNode
          : sel.anchorNode?.parentElement;
      const blockWrapper = anchorEl?.closest("[data-sam-block-id]");
      if (!blockWrapper || (root && !root.contains(blockWrapper))) {
        setSelectionToolbar(null);
        return;
      }
      const bId = blockWrapper.getAttribute("data-sam-block-id");
      if (!bId) return;
      const multiIds = getSelectionMultiBlockIds(root, sel);
      const effectiveIds = multiIds.length > 0 ? multiIds : [bId];
      const range = sel.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        setSelectionToolbar({
          position: { top: rect.top, left: rect.left },
          blockId: effectiveIds[0],
          blockIds: effectiveIds,
          text: sel.toString(),
        });
      }
    };

    document.addEventListener("selectionchange", handleSelectionChange);
    return () =>
      document.removeEventListener("selectionchange", handleSelectionChange);
  }, []);

  useEffect(() => {
    const handleWindowPointerUp = () => {
      if (crossBlockDragRef.current) {
        const wasActive = crossBlockDragRef.current.active;
        if (wasActive) {
          // Mantém o sinal ativo por um tick para o click subsequente não focar e colapsar a seleção
          setTimeout(() => {
            crossBlockDragRef.current = null;
          }, 0);
        } else {
          crossBlockDragRef.current = null;
        }
      }
    };
    window.addEventListener("pointerup", handleWindowPointerUp);
    window.addEventListener("pointercancel", handleWindowPointerUp);
    return () => {
      window.removeEventListener("pointerup", handleWindowPointerUp);
      window.removeEventListener("pointercancel", handleWindowPointerUp);
    };
  }, []);

  const pageBlocks = blocks
    .filter((b) => b.pageId === page.id)
    .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder));

  const rootBlocks = pageBlocks.filter((b) => !b.parentBlockId);
  const lastRootId = rootBlocks[rootBlocks.length - 1]?.id ?? null;

  const pageBlockById = React.useMemo(
    () => new Map(pageBlocks.map((b) => [b.id, b])),
    [pageBlocks]
  );

  const selectedMergeableIds = React.useMemo(
    () =>
      selectedBlockIds.filter((id) => {
        const b = pageBlockById.get(id);
        return Boolean(b && isMergeableTextBlock(b));
      }),
    [selectedBlockIds, pageBlockById]
  );

  const toolbarMergeableCount = React.useMemo(() => {
    if (!selectionToolbar || selectionToolbar.blockIds.length < 2) return 0;
    return selectionToolbar.blockIds.filter((id) => {
      const b = pageBlockById.get(id);
      return Boolean(b && isMergeableTextBlock(b));
    }).length;
  }, [selectionToolbar, pageBlockById]);

  const handleMergeBlockIds = (targetIds: string[]) => {
    if (page.isLocked) return;
    const orderedIds = getDomOrderedBlockIds(editorRootRef.current);
    const merged = mergeBlocks(targetIds, orderedIds);
    if (!merged) {
      showToast("Selecione pelo menos 2 blocos de texto para mesclar.");
      return;
    }
    window.getSelection()?.removeAllRanges();
    setSelectionToolbar(null);
    showToast("Blocos mesclados em 1 só! (Ctrl+Z para desfazer)");
  };

  const handleCopySelectedBlocks = async () => {
    const domOrder = getDomOrderedBlockIds(editorRootRef.current);
    const selectedSet = new Set(selectedBlockIds);
    const orderedSelected = domOrder.filter((id) => selectedSet.has(id));
    const finalIds =
      orderedSelected.length === selectedBlockIds.length
        ? orderedSelected
        : selectedBlockIds;
    const joined = finalIds
      .map((id) => pageBlockById.get(id)?.plainText ?? "")
      .filter((t) => t.length > 0)
      .join("\n");
    const ok = await copyTextSafely(joined);
    showToast(
      ok
        ? `Texto de ${finalIds.length} bloco(s) copiado!`
        : "Não foi possível copiar o texto."
    );
  };

  useEffect(() => {
    if (selectedBlockIds.length === 0) return;
    const onMultiKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inTextInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        Boolean(target?.isContentEditable);

      if (e.key === "Escape") {
        setSelectedBlockIds([]);
        return;
      }

      if (selectedBlockIds.length < 2) return;

      const sel = window.getSelection();
      const hasNativeTextSel = Boolean(sel && !sel.isCollapsed && sel.toString().trim());

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && !hasNativeTextSel) {
        if (!inTextInput) {
          e.preventDefault();
          void handleCopySelectedBlocks();
        }
        return;
      }

      if ((e.key === "Delete" || e.key === "Backspace") && !inTextInput && !page.isLocked) {
        e.preventDefault();
        deleteBlocks(selectedBlockIds);
      }
    };
    window.addEventListener("keydown", onMultiKeyDown);
    return () => window.removeEventListener("keydown", onMultiKeyDown);
  }, [selectedBlockIds, page.isLocked, pageBlockById, deleteBlocks, setSelectedBlockIds]);

  const insertUploadedFilesAsBlocks = async (
    files: File[],
    afterBlockId: string | null
  ) => {
    if (page.isLocked || files.length === 0) return;
    let cursorId = afterBlockId ?? lastRootId;
    for (const file of files) {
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
        continue;
      }
      const blockType = inferBlockTypeForFile(file);
      const created = addBlock(
        page.id,
        cursorId,
        blockType,
        {
          url: uploaded.url,
          fileName: uploaded.fileName,
          fileSizeBytes: uploaded.sizeBytes,
          mimeType: uploaded.mimeType,
          widthPercent: 85,
        },
        null,
        uploaded.fileName
      );
      cursorId = created.id;
      showToast(`"${uploaded.fileName}" inserido na nota!`);

      if (blockType === "PDF_EMBED") {
        void indexPdfFileForAi({
          file,
          workspaceId: activeVaultId,
          pageId: page.id,
          blockId: created.id,
          ancestryPath: page.ancestryPath,
          fileName: uploaded.fileName,
        })
          .then((doc) => {
            if (doc.pagesWithText > 0) {
              showToast(
                `IA pronta para responder sobre "${doc.fileName}" (${doc.pagesWithText}/${doc.totalPages} págs.)!`
              );
            }
          })
          .catch(() => {
            // Pode indexar manualmente depois pelo botão no bloco do PDF
          });
      }
    }
  };

  const handleEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (page.isLocked || editorMode !== "LIVE_PREVIEW") return;
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length > 0) {
      e.preventDefault();
      e.nativeEvent.stopPropagation();
      const target = e.target as HTMLElement | null;
      const activeBlockId =
        target?.closest("[data-sam-block-id]")?.getAttribute("data-sam-block-id") ??
        lastRootId;
      void insertUploadedFilesAsBlocks(files, activeBlockId);
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-sam-editable]")) {
      const htmlData = e.clipboardData?.getData("text/html") ?? "";
      const plainData = e.clipboardData?.getData("text/plain") ?? "";
      // Evita colar fundos brancos/estilos externos em blocos de nota (especialmente no modo escuro)
      if (htmlData && plainData) {
        e.preventDefault();
        document.execCommand("insertText", false, plainData);
      }
    }
  };

  const handleEditorDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (page.isLocked || editorMode !== "LIVE_PREVIEW") return;
    if (e.dataTransfer?.types?.includes("Files")) {
      e.preventDefault();
      if (!isFileDragOver) setIsFileDragOver(true);
    }
  };

  const handleEditorDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsFileDragOver(false);
    }
  };

  const handleEditorDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setIsFileDragOver(false);
    if (page.isLocked || editorMode !== "LIVE_PREVIEW") return;
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length === 0) return;
    e.preventDefault();
    const target = e.target as HTMLElement | null;
    const dropBlockId =
      target?.closest("[data-sam-block-id]")?.getAttribute("data-sam-block-id") ??
      lastRootId;
    void insertUploadedFilesAsBlocks(files, dropBlockId);
  };

  const handleDragStart = (event: DragStartEvent) => {
    if (page.isLocked) return;
    setActiveDragBlockId(String(event.active.id));
    try {
      navigator.vibrate?.(12);
    } catch {
      /* ignora */
    }
  };

  const handleDragCancel = () => {
    setActiveDragBlockId(null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragBlockId(null);
    if (page.isLocked) return;
    const draggedId = String(event.active.id);
    const overId = event.over?.id ? String(event.over.id) : null;
    if (!overId || !overId.includes("::")) return;

    const [targetBlockId, zone] = overId.split("::") as [
      string,
      "before" | "after" | "left" | "right",
    ];
    moveOrColumnizeBlock(draggedId, targetBlockId, zone);
  };

  const activeDragBlock = activeDragBlockId
    ? pageBlocks.find((b) => b.id === activeDragBlockId) ?? null
    : null;

  const handleSelectSlashItem = (block: SamBlock, item: SlashMenuItem) => {
    setActiveSlash(null);
    const scopeRoot = editorRootRef.current ?? document;
    const domEl = scopeRoot.querySelector<HTMLElement>(
      `[data-sam-editable="${block.id}"]`
    );
    const liveHtml = domEl ? domEl.innerHTML : block.html;
    const cleanedHtml = sanitizeInlineHtml(
      liveHtml
        .replace(/(?:<br\s*\/?>)+$/i, "")
        .replace(/(?:^|\s|&nbsp;|>)\/[a-zA-Z0-9À-ÿ_-]*$/, (m) => {
          const lead = m.startsWith(">") ? ">" : "";
          return lead;
        })
        .trim()
    );
    const cleanText = stripHtmlToText(cleanedHtml).trim();
    const syncDom = (nextHtml: string) => {
      if (domEl) {
        domEl.innerHTML = nextHtml;
      }
    };

    if (item.type === "AI_INLINE") {
      syncDom(cleanedHtml);
      updateBlock(block.id, { html: cleanedHtml, plainText: cleanText });
      setInlineAiState({ blockId: block.id });
      return;
    }

    if (item.type === "SYNCED_EXISTING") {
      return;
    }

    if (item.type === "INLINE_DATABASE") {
      syncDom(cleanedHtml);
      updateBlock(block.id, { html: cleanedHtml, plainText: cleanText });
      createDatabase({
        hostPageId: page.id,
        displayMode: "INLINE",
        afterBlockId: block.id,
      });
      if (!cleanText) deleteBlocks([block.id]);
      return;
    }

    if (
      item.type === "COLUMN_LIST" ||
      item.type === "SUBPAGE" ||
      item.type === "SYNCED_BLOCK_SOURCE"
    ) {
      addBlock(page.id, block.id, item.type, {}, block.parentBlockId);
      if (!cleanText) deleteBlocks([block.id]);
      else {
        syncDom(cleanedHtml);
        updateBlock(block.id, { html: cleanedHtml, plainText: cleanText });
      }
      return;
    }

    const isEditableTarget = ![
      "DIVIDER",
      "SIMPLE_TABLE",
      "EQUATION",
      "IMAGE",
      "VIDEO",
      "AUDIO",
      "PDF",
      "BOOKMARK",
      "DATABASE_EMBED",
    ].includes(item.type);

    if (!cleanText) {
      syncDom("");
      updateBlock(block.id, {
        type: item.type,
        html: "",
        plainText: "",
        props:
          item.type === "CALLOUT"
            ? { iconType: "LUCIDE", iconValue: "lightbulb", accentColor: "cobalt" }
            : item.type === "SIMPLE_TABLE"
              ? {
                  hasHeaderRow: true,
                  tableRows: [
                    ["Coluna 1", "Coluna 2", "Coluna 3"],
                    ["", "", ""],
                  ],
                }
              : item.type === "TOGGLE" || item.type.startsWith("TOGGLE_")
                ? { open: true }
                : {},
      });
      if (isEditableTarget) {
        requestAnimationFrame(() => {
          const scopeRoot =
            editorRootRef.current ?? document;
          const el = scopeRoot.querySelector<HTMLElement>(
            `[data-sam-editable="${block.id}"]`
          );
          if (el) placeCaretAtStart(el, { ensureVisible: true });
        });
      }
    } else {
      syncDom(cleanedHtml);
      updateBlock(block.id, { html: cleanedHtml, plainText: cleanText });
      const created = addBlock(page.id, block.id, item.type, {}, block.parentBlockId);
      if (isEditableTarget && created?.id) {
        requestAnimationFrame(() => {
          const scopeRoot =
            editorRootRef.current ?? document;
          const el = scopeRoot.querySelector<HTMLElement>(
            `[data-sam-editable="${created.id}"]`
          );
          if (el) placeCaretAtStart(el, { ensureVisible: true });
        });
      }
    }
  };

  const getNumberedIndex = (blk: SamBlock): number => {
    const siblings = pageBlocks.filter(
      (b) => b.parentBlockId === blk.parentBlockId
    );
    const idx = siblings.findIndex((s) => s.id === blk.id);
    let count = 1;
    for (let i = idx - 1; i >= 0; i--) {
      if (siblings[i].type === "NUMBERED_LIST_ITEM") count++;
      else break;
    }
    return count;
  };

  const renderBlockTree = (
    blk: SamBlock,
    visited: Set<string> = new Set()
  ): React.ReactNode => {
    if (visited.has(blk.id)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(blk.id);

    if (blk.type === "COLUMN_LIST") {
      const columns = pageBlocks.filter(
        (c) => c.parentBlockId === blk.id && c.type === "COLUMN"
      );
      return (
        <MultiColumnRow
          key={blk.id}
          columns={columns}
          readOnly={page.isLocked}
          onResize={resizeAdjacentColumns}
          renderColumnChildren={(col) => {
            const inner = pageBlocks.filter((x) => x.parentBlockId === col.id);
            return inner.map((child) => renderBlockTree(child, nextVisited));
          }}
        />
      );
    }

    const childBlocks = pageBlocks.filter((c) => c.parentBlockId === blk.id);

    return (
      <SingleBlockRow
        key={blk.id}
        block={blk}
        hasChildren={childBlocks.length > 0}
        childrenCount={childBlocks.length}
        numberedIndex={
          blk.type === "NUMBERED_LIST_ITEM" ? getNumberedIndex(blk) : 1
        }
        readOnly={page.isLocked}
        isAnyBlockDragging={Boolean(activeDragBlockId)}
        glossaryLookup={glossaryLookup}
        isHighlighted={highlightedBlockId === blk.id}
        isSelected={selectedBlockIds.includes(blk.id)}
        onToggleSelect={() => toggleBlockSelection(blk.id)}
        onExtendSelectFromBlock={(direction) => {
          const orderedIds = getDomOrderedBlockIds(editorRootRef.current);
          const idx = orderedIds.indexOf(blk.id);
          if (idx < 0) return;
          const neighborIdx = direction === "up" ? idx - 1 : idx + 1;
          if (neighborIdx < 0 || neighborIdx >= orderedIds.length) return;
          const neighborId = orderedIds[neighborIdx];
          const nextSelected = Array.from(
            new Set([
              ...selectedBlockIds,
              blk.id,
              neighborId,
            ])
          );
          setSelectedBlockIds(nextSelected);
          window.getSelection()?.removeAllRanges();
        }}
        isCrossBlockDragActive={() => Boolean(crossBlockDragRef.current?.active)}
        onTriggerSlash={(q) => setActiveSlash({ blockId: blk.id, query: q })}
        onCloseSlash={() =>
          activeSlash?.blockId === blk.id && setActiveSlash(null)
        }
        onTriggerMention={(mode, q) =>
          setActiveMention({ blockId: blk.id, mode, query: q })
        }
        onCloseMention={() =>
          activeMention?.blockId === blk.id && setActiveMention(null)
        }
        onTriggerInlineAi={() => setInlineAiState({ blockId: blk.id })}
        onWikiClick={(targetId, newTab) =>
          openPageInTab(targetId, { inNewTab: newTab })
        }
        renderDatabaseEmbed={renderDatabaseEmbed}
        slashPopup={
          activeSlash?.blockId === blk.id ? (
            <SlashCommandMenu
              query={activeSlash.query}
              onSelect={(item) => handleSelectSlashItem(blk, item)}
              onClose={() => setActiveSlash(null)}
            />
          ) : null
        }
        mentionPopup={
          activeMention?.blockId === blk.id ? (
            <MentionAndWikiPopup
              mode={activeMention.mode}
              query={activeMention.query}
              currentPageId={page.id}
              currentBlockId={blk.id}
              onInsertHtml={(chipHtml) => {
                const scopeRoot = editorRootRef.current ?? document;
                const domEl = scopeRoot.querySelector(
                  `[data-sam-editable="${blk.id}"]`
                ) as HTMLElement | null;
                // Substitui apenas o gatilho [[... ou @... antes do cursor, preservando o texto seguinte!
                const sel = window.getSelection();
                if (
                  domEl &&
                  sel &&
                  sel.rangeCount > 0 &&
                  domEl.contains(sel.anchorNode) &&
                  sel.anchorNode?.nodeType === Node.TEXT_NODE
                ) {
                  const textNode = sel.anchorNode as Text;
                  const caretOff = sel.anchorOffset;
                  const val = textNode.nodeValue ?? "";
                  const before = val.slice(0, caretOff);
                  const after = val.slice(caretOff);
                  const match =
                    activeMention.mode === "WIKI_LINK"
                      ? before.match(/\[\[[^\]]*$/)
                      : before.match(/(?:^|\s)@[a-zA-Z0-9À-ÿ_ -]*$/);
                  if (match) {
                    const keepSpace =
                      activeMention.mode === "AT_MENTION" &&
                      match[0].startsWith(" ")
                        ? " "
                        : "";
                    const startOff = match.index! + keepSpace.length;
                    const range = document.createRange();
                    range.setStart(textNode, startOff);
                    range.setEnd(textNode, caretOff);
                    range.deleteContents();
                    const tpl = document.createElement("template");
                    tpl.innerHTML = sanitizeInlineHtml(`${chipHtml}&nbsp;`);
                    const frag = tpl.content;
                    const lastInserted = frag.lastChild;
                    range.insertNode(frag);
                    if (lastInserted) {
                      const nextRange = document.createRange();
                      nextRange.setStartAfter(lastInserted);
                      nextRange.collapse(true);
                      sel.removeAllRanges();
                      sel.addRange(nextRange);
                    } else if (after.length === 0) {
                      placeCaretAtEnd(domEl);
                    }
                    updateBlock(blk.id, {
                      html: sanitizeInlineHtml(domEl.innerHTML),
                      plainText: domEl.innerText,
                    });
                    setActiveMention(null);
                    return;
                  }
                }
                const sourceHtml = domEl?.innerHTML ?? blk.html;
                const cleanedHtml = sourceHtml
                  .replace(/(?:<br\s*\/?>)+$/i, "")
                  .replace(/\[\[[^\]]*$/, "")
                  .replace(/@[a-zA-Z0-9À-ÿ_ -]*$/, "");
                const nextHtml = sanitizeInlineHtml(`${cleanedHtml}${chipHtml}&nbsp;`);
                if (domEl) {
                  domEl.innerHTML = nextHtml;
                  placeCaretAtEnd(domEl);
                }
                updateBlock(blk.id, {
                  html: nextHtml,
                  plainText: domEl?.innerText ?? blk.plainText,
                });
                setActiveMention(null);
              }}
              onClose={() => setActiveMention(null)}
            />
          ) : null
        }
        inlineAiPopup={
          inlineAiState?.blockId === blk.id ? (
            <InlineAiPopover
              pageId={page.id}
              blockId={blk.id}
              selectedText={inlineAiState.selectedText}
              onInsertResult={(output, asTodos) => {
                const lines = output.split("\n").filter((l) => l.trim());
                let cursorId = blk.id;
                lines.forEach((line, i) => {
                  const cleanLine = line
                    .replace(/^- \[[ x]\]\s*/i, "")
                    .replace(/^[-*]\s+/, "");
                  const safeLineHtml = escapeHtml(cleanLine);
                  if (i === 0 && !blk.plainText.trim()) {
                    updateBlock(blk.id, {
                      type: asTodos ? "TASK_ITEM" : "PARAGRAPH",
                      html: safeLineHtml,
                      plainText: cleanLine,
                    });
                  } else {
                    const created = addBlock(
                      page.id,
                      cursorId,
                      asTodos ? "TASK_ITEM" : "PARAGRAPH",
                      asTodos ? { checked: false } : {},
                      blk.parentBlockId,
                      safeLineHtml
                    );
                    cursorId = created.id;
                  }
                });
              }}
              onClose={() => setInlineAiState(null)}
            />
          ) : null
        }
      >
        {childBlocks.length > 0 && (
          <div className="pl-5 mt-1 border-l border-sam-border/60 space-y-0.5">
            {childBlocks.map((ch) => renderBlockTree(ch, nextVisited))}
          </div>
        )}
      </SingleBlockRow>
    );
  };

  const fontClass =
    page.fontFamily === "SERIF"
      ? "font-serif"
      : page.fontFamily === "MONO"
        ? "font-mono"
        : "font-sans";

  const currentIconKey = normalizeIconKey(page.iconValue) || "file";

  const aliases = page.aliases ?? [];
  const tags = page.tags ?? [];

  const noteWidthClass = page.fullWidth
    ? "max-w-full"
    : appearanceLayout.noteWidth === "NARROW"
      ? "max-w-xl"
      : appearanceLayout.noteWidth === "WIDE"
        ? "max-w-5xl"
        : appearanceLayout.noteWidth === "FULL"
          ? "max-w-full"
          : "max-w-3xl";

  const noteAlignClass =
    appearanceLayout.noteAlignment === "LEFT" ? "mr-auto ml-0" : "mx-auto";

  return (
    <div
      ref={editorRootRef}
      data-sam-editor-root={page.id}
      onPaste={handleEditorPaste}
      onDragOver={handleEditorDragOver}
      onDragLeave={handleEditorDragLeave}
      onDrop={handleEditorDrop}
      onPointerDown={(e) => {
        if (page.isLocked || editorMode !== "LIVE_PREVIEW") return;
        if (e.pointerType !== "mouse" || e.button !== 0 || activeDragBlockId) return;
        const target = e.target as HTMLElement | null;
        if (!target) return;
        if (
          target.closest(
            "button, input, textarea, select, [data-wiki-page], [data-mention-page], [data-wiki-create], a[href]"
          )
        ) {
          return;
        }
        const blkEl = target.closest<HTMLElement>("[data-sam-block-id]");
        const blkId = blkEl?.getAttribute("data-sam-block-id");
        if (!blkId) return;
        const activeEl = document.activeElement as HTMLElement | null;
        const wasFocused = Boolean(
          activeEl &&
            activeEl.isContentEditable &&
            activeEl.getAttribute("data-sam-editable") === blkId
        );
        crossBlockDragRef.current = {
          startBlockId: blkId,
          wasFocused,
          active: false,
        };
      }}
      onPointerMove={(e) => {
        const drag = crossBlockDragRef.current;
        if (!drag || !drag.wasFocused || e.pointerType !== "mouse" || e.buttons !== 1) return;
        if (activeDragBlockId) {
          crossBlockDragRef.current = null;
          return;
        }
        const hit = document.elementFromPoint(e.clientX, e.clientY);
        const hoverBlkEl = hit?.closest<HTMLElement>("[data-sam-block-id]");
        const hoverBlkId = hoverBlkEl?.getAttribute("data-sam-block-id");
        if (!hoverBlkId || hoverBlkId === drag.startBlockId) return;

        const root = editorRootRef.current;
        const orderedIds = getDomOrderedBlockIds(root);
        const idxA = orderedIds.indexOf(drag.startBlockId);
        const idxB = orderedIds.indexOf(hoverBlkId);
        if (idxA < 0 || idxB < 0) return;

        if (!drag.active) {
          drag.active = true;
          const activeEl = document.activeElement as HTMLElement | null;
          if (activeEl && activeEl.isContentEditable) {
            activeEl.blur();
          }
          window.getSelection()?.removeAllRanges();
        }
        const lo = Math.min(idxA, idxB);
        const hi = Math.max(idxA, idxB);
        setSelectedBlockIds(orderedIds.slice(lo, hi + 1));
      }}
      className={cn(
        "relative w-full pb-28 sam-note-body",
        page.fontFamily !== "SANS" && fontClass,
        page.smallText && "text-sm"
      )}
    >
      {isFileDragOver && (
        <div className="pointer-events-none fixed inset-4 z-50 rounded-sam-xl border-2 border-dashed border-sam-accent bg-sam-accent-soft/25 backdrop-blur-[2px] flex items-center justify-center">
          <div className="px-5 py-3 rounded-sam-lg bg-sam-elevated border border-sam-accent shadow-sam-float text-sm font-medium text-sam-accent">
            Solte a imagem, PDF ou arquivo para inserir nesta nota
          </div>
        </div>
      )}
      {/* Capa Personalizável com Foto Arrastável para Enquadramento */}
      {appearanceLayout.showPageHeaderExtras && (
        <PageCoverHeader
          page={page}
          readOnly={page.isLocked}
          initialPickerOpen={openCoverPickerNow}
          onPickerOpened={() => setOpenCoverPickerNow(false)}
        />
      )}

      <div
        className={cn(
          "sam-editor-shell px-4 sm:px-6 md:px-14 pt-5 md:pt-8 transition-all",
          noteAlignClass,
          noteWidthClass,
          page.coverType === "IMAGE" &&
            page.coverSizeMode === "FULL" &&
            "min-h-[calc(100dvh-9rem)]"
        )}
      >
        {/* Ícone + Título da Nota + Alternância Escrita Fluida / Markdown (.md) */}
        <div className="mb-4 space-y-2">
          {appearanceLayout.showPageHeaderExtras && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={page.isLocked}
                onClick={() => {
                  const idx = SAM_NOTE_ICON_KEYS.indexOf(
                    currentIconKey as (typeof SAM_NOTE_ICON_KEYS)[number]
                  );
                  const next =
                    SAM_NOTE_ICON_KEYS[(idx + 1) % SAM_NOTE_ICON_KEYS.length];
                  updatePage(page.id, { iconType: "LUCIDE", iconValue: next });
                }}
                className="p-1.5 rounded-sam-md hover:bg-sam-subtle text-sam-ink-secondary hover:text-sam-accent transition-colors"
                title="Clique para trocar o ícone"
              >
                <SamPageIcon
                  kind={page.kind}
                  iconValue={page.iconValue}
                  className="w-6 h-6"
                />
              </button>

              {page.coverType === "NONE" && !page.isLocked && (
                <button
                  type="button"
                  onClick={() => {
                    updatePage(page.id, {
                      coverType: "GRADIENT",
                      coverValue:
                        "linear-gradient(135deg, #1b1817 0%, #6e221e 65%, #a82d26 100%)",
                      coverPositionY: 50,
                    });
                    setOpenCoverPickerNow(true);
                  }}
                  className="text-[11px] text-sam-ink-faint hover:text-sam-ink-secondary px-2 py-0.5 rounded hover:bg-sam-subtle whitespace-nowrap shrink-0"
                >
                  + Capa
                </button>
              )}
            </div>

            {/* Alternador minimalista estilo Obsidian: Escrita Fluida vs Fonte Markdown (.md) */}
            <div className="flex items-center gap-1.5 text-[11px] shrink-0">
              {!page.isLocked && editorMode === "LIVE_PREVIEW" && (
                <button
                  type="button"
                  onClick={() => setShowQuickToolbar((v) => !v)}
                  className={cn(
                    "px-2 py-1 rounded-sam-sm border transition-colors whitespace-nowrap shrink-0",
                    showQuickToolbar
                      ? "border-sam-accent bg-sam-accent-soft text-sam-accent font-medium"
                      : "border-sam-border bg-sam-surface text-sam-ink-muted hover:text-sam-ink-primary"
                  )}
                >
                  {showQuickToolbar ? "Ocultar barra" : "+ Formatar / Inserir"}
                </button>
              )}

              <div className="flex items-center bg-sam-surface border border-sam-border rounded-sam-sm p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    if (
                      editorMode === "RAW_MARKDOWN" &&
                      !page.isLocked &&
                      rawMdDirty
                    ) {
                      const parsed = parseMarkdownToBlocks(
                        `# ${page.title}\n${rawMdDraft}`,
                        page.id,
                        currentUserId
                      );
                      const allPages = useWorkspaceStore.getState().pages;
                      const linkedBlocks = parsed.blocks.map((b) => {
                        const conv = convertBracketLinksToHyperlinks(
                          b.html ?? "",
                          allPages
                        );
                        return conv.changed ? { ...b, html: conv.html } : b;
                      });
                      replacePageBlocksWithParsed(page.id, linkedBlocks);
                    }
                    setRawMdDirty(false);
                    setEditorMode("LIVE_PREVIEW");
                  }}
                  className={cn(
                    "px-2 py-0.5 rounded-xs transition-colors whitespace-nowrap",
                    editorMode === "LIVE_PREVIEW"
                      ? "bg-sam-elevated text-sam-ink-primary font-medium shadow-2xs"
                      : "text-sam-ink-muted hover:text-sam-ink-primary"
                  )}
                >
                  Escrita Fluida
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const md = exportPageToMarkdown(page, blocks)
                      .replace(/^#\s+[^\n]+\n+/, "")
                      .replace(/^\*Apelidos:[^\n]+\n?/m, "")
                      .replace(/^\*Tags:[^\n]+\n?/m, "")
                      .trim();
                    rawMdInitialRef.current = md;
                    setRawMdDirty(false);
                    setRawMdDraft(md);
                    setEditorMode("RAW_MARKDOWN");
                  }}
                  className={cn(
                    "px-2 py-0.5 rounded-xs font-mono transition-colors whitespace-nowrap",
                    editorMode === "RAW_MARKDOWN"
                      ? "bg-sam-elevated text-sam-accent font-medium shadow-2xs"
                      : "text-sam-ink-muted hover:text-sam-ink-primary"
                  )}
                >
                  .md
                </button>
              </div>
            </div>
          </div>
          )}

          <input
            type="text"
            readOnly={page.isLocked}
            value={page.title}
            onChange={(e) => updatePage(page.id, { title: e.target.value })}
            placeholder="Título da nota..."
            className="w-full bg-transparent sam-note-heading text-2xl sm:text-3xl font-semibold tracking-tight placeholder:text-sam-ink-faint focus:outline-none"
          />

          {/* Barra Leve de Tags (#tag) e Apelidos (Aliases) */}
          {appearanceLayout.showTagsAndAliases && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
            {/* Tags (#tag) */}
            {tags.map((tg) => (
              <span
                key={tg}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sam-accent-soft text-sam-accent text-[11px] font-medium"
              >
                <button
                  type="button"
                  onClick={() => setActiveTagFilter(tg)}
                  className="hover:underline flex items-center"
                >
                  <Hash className="w-2.5 h-2.5" />
                  {tg}
                </button>
                {!page.isLocked && (
                  <button
                    type="button"
                    onClick={() => removePageTag(page.id, tg)}
                    className="hover:text-sam-danger"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </span>
            ))}

            {!page.isLocked && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!tagDraft.trim()) return;
                  addPageTag(page.id, tagDraft);
                  setTagDraft("");
                }}
                className="inline-flex items-center"
              >
                <input
                  type="text"
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  placeholder="+ #tag"
                  className="w-18 focus:w-28 transition-all bg-transparent hover:bg-sam-subtle focus:bg-sam-surface rounded-full px-2 py-0.5 text-[11px] text-sam-ink-muted focus:text-sam-ink-primary focus:outline-none"
                />
              </form>
            )}

            <span className="text-sam-borderStrong mx-0.5">·</span>

            {/* Apelidos / Sinônimos (Aliases) */}
            {aliases.map((al) => (
              <span
                key={al}
                title="Apelido desta nota (permite encontrá-la e linká-la por sinônimos)"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sam-subtle text-sam-ink-secondary text-[11px]"
              >
                <Tag className="w-2.5 h-2.5 text-sam-ink-muted" />
                <span>{al}</span>
                {!page.isLocked && (
                  <button
                    type="button"
                    onClick={() => removePageAlias(page.id, al)}
                    className="hover:text-sam-danger"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </span>
            ))}

            {!page.isLocked &&
              (showAliasInput ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (aliasDraft.trim()) {
                      addPageAlias(page.id, aliasDraft);
                      setAliasDraft("");
                    }
                    setShowAliasInput(false);
                  }}
                >
                  <input
                    type="text"
                    autoFocus
                    onBlur={() => setShowAliasInput(false)}
                    value={aliasDraft}
                    onChange={(e) => setAliasDraft(e.target.value)}
                    placeholder="Ex: Portugal, Férias..."
                    className="bg-sam-surface border border-sam-border rounded-full px-2.5 py-0.5 text-[11px] text-sam-ink-primary focus:outline-none focus:border-sam-accent"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAliasInput(true)}
                  className="text-[11px] text-sam-ink-muted hover:text-sam-ink-primary px-1.5 py-0.5 rounded hover:bg-sam-subtle"
                >
                  + Apelido (sinônimo)
                </button>
              ))}
          </div>
          )}
        </div>

        {/* Barra de Inserção Rápida Visual (Opcional para manter a página limpa) */}
        {!page.isLocked && showQuickToolbar && editorMode === "LIVE_PREVIEW" && (
          <div className="mb-5 py-1.5 px-2 rounded-sam-md bg-sam-surface/80 border border-sam-border flex items-center gap-1 flex-wrap text-[11px]">
            <QuickBarBtn
              icon={<Heading2 className="w-3.5 h-3.5" />}
              label="Título"
              onClick={() => addBlock(page.id, lastRootId, "HEADING_2")}
            />
            <QuickBarBtn
              icon={<CheckSquare className="w-3.5 h-3.5 text-sam-accent" />}
              label="Checklist"
              onClick={() =>
                addBlock(page.id, lastRootId, "TASK_ITEM", { checked: false })
              }
            />
            <QuickBarBtn
              icon={<List className="w-3.5 h-3.5" />}
              label="Lista"
              onClick={() =>
                addBlock(page.id, lastRootId, "BULLETED_LIST_ITEM")
              }
            />
            <QuickBarBtn
              icon={<Zap className="w-3.5 h-3.5 text-amber-500" />}
              label="Destaque"
              onClick={() => addBlock(page.id, lastRootId, "CALLOUT")}
            />
            <QuickBarBtn
              icon={<ChevronRightSquare className="w-3.5 h-3.5" />}
              label="Recolhível"
              onClick={() =>
                addBlock(page.id, lastRootId, "TOGGLE", { open: true })
              }
            />
            <QuickBarBtn
              icon={<ImageIcon className="w-3.5 h-3.5 text-emerald-500" />}
              label="Imagem"
              onClick={() => addBlock(page.id, lastRootId, "IMAGE")}
            />
            <QuickBarBtn
              icon={<FileText className="w-3.5 h-3.5 text-rose-500" />}
              label="PDF"
              onClick={() => addBlock(page.id, lastRootId, "PDF_EMBED")}
            />
            <QuickBarBtn
              icon={<Bookmark className="w-3.5 h-3.5" />}
              label="Link"
              onClick={() => addBlock(page.id, lastRootId, "WEB_BOOKMARK")}
            />
            <QuickBarBtn
              icon={<Minus className="w-3.5 h-3.5" />}
              label="Divisor"
              onClick={() => addBlock(page.id, lastRootId, "DIVIDER")}
            />
            <QuickBarBtn
              icon={<Sparkles className="w-3.5 h-3.5 text-sam-ai" />}
              label="Ajuda IA"
              onClick={() =>
                lastRootId && setInlineAiState({ blockId: lastRootId })
              }
            />
          </div>
        )}

        {page.showTableOfContents && (
          <TableOfContentsRenderer pageId={page.id} />
        )}

        {/* Barra de Seleção Múltipla */}
        {selectedBlockIds.length > 0 && (
          <div className="sticky top-2 z-30 mb-3 px-3 py-2 rounded-sam-md bg-sam-elevated/95 backdrop-blur-sm border border-sam-accent/50 shadow-sam-float flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-sam-accent">
              {selectedBlockIds.length} bloco(s) selecionado(s)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {!page.isLocked && selectedMergeableIds.length >= 2 && (
                <button
                  type="button"
                  onClick={() => handleMergeBlockIds(selectedBlockIds)}
                  className="px-2.5 py-1 rounded bg-sam-accent text-sam-accent-fg font-medium flex items-center gap-1 hover:opacity-90"
                  title="Mesclar os blocos de texto selecionados em um único bloco"
                >
                  <Combine className="w-3.5 h-3.5" />
                  Mesclar em 1 bloco
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCopySelectedBlocks()}
                className="px-2 py-1 rounded bg-sam-subtle text-sam-ink-primary font-medium flex items-center gap-1 hover:opacity-90"
                title="Copiar o texto dos blocos selecionados (Ctrl+C)"
              >
                <Copy className="w-3.5 h-3.5" />
                Copiar
              </button>
              {!page.isLocked && (
                <button
                  type="button"
                  onClick={() => deleteBlocks(selectedBlockIds)}
                  className="px-2.5 py-1 rounded bg-sam-danger text-white font-medium flex items-center gap-1 hover:opacity-90"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Apagar
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedBlockIds([])}
                className="px-2 py-1 rounded bg-sam-surface text-sam-ink-secondary hover:text-sam-ink-primary"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* Barra Flutuante ao Selecionar Texto */}
        <FloatingSelectionToolbar
          position={selectionToolbar?.position ?? null}
          blockId={selectionToolbar?.blockId ?? null}
          multiBlockIds={selectionToolbar?.blockIds ?? []}
          mergeableBlockCount={toolbarMergeableCount}
          pageId={page.id}
          selectedText={selectionToolbar?.text ?? ""}
          onOpenInlineAi={() => {
            if (selectionToolbar) {
              setInlineAiState({
                blockId: selectionToolbar.blockId,
                selectedText: selectionToolbar.text,
              });
              setSelectionToolbar(null);
            }
          }}
          onMergeSelectedBlocks={
            !page.isLocked && selectionToolbar && toolbarMergeableCount >= 2
              ? () => handleMergeBlockIds(selectionToolbar.blockIds)
              : undefined
          }
          onDeleteSelectedBlocks={
            !page.isLocked && selectionToolbar && selectionToolbar.blockIds.length >= 2
              ? () => {
                  const ids = selectionToolbar.blockIds;
                  window.getSelection()?.removeAllRanges();
                  setSelectionToolbar(null);
                  deleteBlocks(ids);
                }
              : undefined
          }
          onAfterFormat={() => {
            if (!selectionToolbar) return;
            const scopeRoot = editorRootRef.current ?? document;
            const el = scopeRoot.querySelector(
              `[data-sam-editable="${selectionToolbar.blockId}"]`
            );
            if (el instanceof HTMLElement) {
              updateBlock(selectionToolbar.blockId, {
                html: el.innerHTML,
                plainText: el.innerText,
              });
            }
          }}
        />

        {/* Modo Markdown Puro (.md) vs Modo Escrita Fluida (Live Preview) */}
        {editorMode === "RAW_MARKDOWN" ? (
          <div className="mt-2 rounded-sam-lg bg-sam-surface/50 border border-sam-border p-4">
            <textarea
              readOnly={page.isLocked}
              value={rawMdDraft}
              lang="pt-BR"
              spellCheck={spellcheckConfig.nativeSpellCheck}
              autoCorrect={spellcheckConfig.nativeSpellCheck ? "on" : "off"}
              onChange={(e) => {
                const el = e.currentTarget;
                const nativeEvt = e.nativeEvent as InputEvent;
                if (nativeEvt?.isComposing) {
                  setRawMdDraft(el.value);
                  setRawMdDirty(el.value !== rawMdInitialRef.current);
                  return;
                }
                const corrected = applyAutocorrectInTextareaValue(
                  el.value,
                  el.selectionStart,
                  spellcheckConfig,
                  { skipMarkdownCode: true }
                );
                if (corrected.changed) {
                  setRawMdDraft(corrected.value);
                  setRawMdDirty(corrected.value !== rawMdInitialRef.current);
                  requestAnimationFrame(() => {
                    el.setSelectionRange(corrected.caret, corrected.caret);
                  });
                } else {
                  setRawMdDraft(el.value);
                  setRawMdDirty(el.value !== rawMdInitialRef.current);
                }
              }}
              rows={Math.max(16, rawMdDraft.split("\n").length + 3)}
              placeholder="Escreva em Markdown puro (# Títulos, - Listas, - [ ] Tarefas, [[Outra Nota]])..."
              className="w-full bg-transparent font-mono text-sm text-sam-ink-primary leading-relaxed focus:outline-none resize-y"
            />
          </div>
        ) : (
          <>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={handleDragCancel}
            >
              <div className="sam-block-list flex flex-col gap-0.5 [overflow-anchor:none]">
                {rootBlocks.map((blk) => renderBlockTree(blk))}
              </div>
              <DragOverlay dropAnimation={null}>
                {activeDragBlock ? (
                  <div className="max-w-md px-3 py-2 rounded-sam-md bg-sam-elevated/95 border border-sam-accent/60 shadow-sam-float flex items-center gap-2 text-xs text-sam-ink-primary pointer-events-none">
                    <GripVertical className="w-3.5 h-3.5 text-sam-accent shrink-0" />
                    <span className="truncate">
                      {activeDragBlock.plainText.trim().slice(0, 80) || "Bloco"}
                    </span>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>

            {!page.isLocked &&
              (rootBlocks.length === 0 ||
                (rootBlocks.length === 1 &&
                  rootBlocks[0]?.type === "PARAGRAPH" &&
                  !rootBlocks[0]?.plainText?.trim())) && (
                <div className="mt-4 flex items-center justify-end gap-2">
                  {rootBlocks.length === 0 && (
                    <button
                      type="button"
                      onClick={() => addBlock(page.id, lastRootId, "PARAGRAPH")}
                      className="flex-1 py-3 text-left text-xs text-sam-ink-faint hover:text-sam-ink-muted transition-colors"
                    >
                      + Adicionar primeiro bloco de texto
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTemplatesModalOpen(true)}
                    className="px-2.5 py-1.5 rounded-sam-md bg-sam-surface border border-sam-border hover:border-sam-accent text-[11px] font-medium text-sam-ink-secondary hover:text-sam-accent transition-colors shrink-0"
                  >
                    Usar um modelo pronto
                  </button>
                </div>
              )}
          </>
        )}

        {/* Painel Inferior de Conexões (Backlinks + Menções Não Vinculadas 1-clique) */}
        {page.showBacklinks && (
          <AutomaticBacklinksPanel
            pageId={page.id}
            onDismiss={() => {
              updatePage(page.id, { showBacklinks: false });
              showToast(
                "Conexões ocultadas nesta nota. Reative quando quiser em ⋯ → Mostrar conexões da nota."
              );
            }}
          />
        )}
      </div>
    </div>
  );
}

function QuickBarBtn({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 px-2 py-1 rounded hover:bg-sam-elevated text-sam-ink-secondary hover:text-sam-ink-primary transition-colors"
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function MultiColumnRow({
  columns,
  readOnly,
  onResize,
  renderColumnChildren,
}: {
  columns: SamBlock[];
  readOnly: boolean;
  onResize: (
    leftId: string,
    rightId: string,
    leftRatio: number,
    rightRatio: number
  ) => void;
  renderColumnChildren: (col: SamBlock) => React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const colResizeCleanupRef = useRef<(() => void) | null>(null);
  const [draftRatios, setDraftRatios] = useState<Record<string, number> | null>(
    null
  );

  useEffect(() => {
    return () => {
      colResizeCleanupRef.current?.();
      colResizeCleanupRef.current = null;
    };
  }, []);

  const startResize = (idx: number, e: React.PointerEvent) => {
    if (readOnly) return;
    e.preventDefault();
    colResizeCleanupRef.current?.();
    const leftCol = columns[idx];
    const rightCol = columns[idx + 1];
    if (!leftCol || !rightCol || !containerRef.current) return;

    const totalWidth = containerRef.current.getBoundingClientRect().width;
    const startX = e.clientX;
    const startLeft = leftCol.props.widthRatio ?? 1 / columns.length;
    const startRight = rightCol.props.widthRatio ?? 1 / columns.length;
    const combined = startLeft + startRight;
    let latestLeft = startLeft;
    let latestRight = startRight;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const deltaRatio = (ev.clientX - startX) / Math.max(200, totalWidth);
      latestLeft = Number(
        Math.max(0.15, Math.min(combined - 0.15, startLeft + deltaRatio)).toFixed(4)
      );
      latestRight = Number((combined - latestLeft).toFixed(4));
      moved = true;
      setDraftRatios({ [leftCol.id]: latestLeft, [rightCol.id]: latestRight });
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (colResizeCleanupRef.current === onUp) {
        colResizeCleanupRef.current = null;
      }
      setDraftRatios(null);
      if (moved) {
        onResize(leftCol.id, rightCol.id, latestLeft, latestRight);
      }
    };

    colResizeCleanupRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  return (
    <div
      ref={containerRef}
      className="my-2 flex flex-col md:flex-row items-stretch gap-2 w-full"
    >
      {columns.map((col, idx) => {
        const ratio =
          draftRatios?.[col.id] ?? col.props.widthRatio ?? 1 / columns.length;
        return (
          <React.Fragment key={col.id}>
            <div
              style={{ flex: `${ratio} 1 0%` }}
              className="min-w-0 rounded-sam-md border border-transparent hover:border-sam-border/60 px-1 py-0.5"
            >
              {renderColumnChildren(col)}
            </div>
            {idx < columns.length - 1 && !readOnly && (
              <div
                onPointerDown={(e) => startResize(idx, e)}
                className="hidden md:flex w-2 cursor-col-resize items-center justify-center group shrink-0 touch-none"
              >
                <div className="w-0.5 h-full min-h-[36px] rounded-full bg-sam-border/50 group-hover:bg-sam-accent" />
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

interface SingleBlockRowProps {
  block: SamBlock;
  hasChildren?: boolean;
  childrenCount?: number;
  numberedIndex: number;
  readOnly: boolean;
  isAnyBlockDragging: boolean;
  glossaryLookup: GlossaryLookupIndex;
  isHighlighted: boolean;
  isSelected: boolean;
  onToggleSelect: () => void;
  onExtendSelectFromBlock: (direction: "up" | "down") => void;
  isCrossBlockDragActive: () => boolean;
  onTriggerSlash: (q: string) => void;
  onCloseSlash: () => void;
  onTriggerMention: (mode: "AT_MENTION" | "WIKI_LINK", q: string) => void;
  onCloseMention: () => void;
  onTriggerInlineAi: () => void;
  onWikiClick: (pageId: string, inNewTab: boolean) => void;
  renderDatabaseEmbed?: (params: {
    databaseId: string;
    linkedViewId?: string | null;
  }) => React.ReactNode;
  slashPopup: React.ReactNode;
  mentionPopup: React.ReactNode;
  inlineAiPopup: React.ReactNode;
  children?: React.ReactNode;
}

function SingleBlockRow({
  block,
  hasChildren = false,
  childrenCount = 0,
  numberedIndex,
  readOnly,
  isAnyBlockDragging,
  glossaryLookup,
  isHighlighted,
  isSelected,
  onToggleSelect,
  onExtendSelectFromBlock,
  isCrossBlockDragActive,
  onTriggerSlash,
  onCloseSlash,
  onTriggerMention,
  onCloseMention,
  onTriggerInlineAi,
  onWikiClick,
  renderDatabaseEmbed,
  slashPopup,
  mentionPopup,
  inlineAiPopup,
  children,
}: SingleBlockRowProps) {
  const addBlock = useWorkspaceStore((s) => s.addBlock);
  const updateBlock = useWorkspaceStore((s) => s.updateBlock);
  const deleteBlocks = useWorkspaceStore((s) => s.deleteBlocks);
  const duplicateBlock = useWorkspaceStore((s) => s.duplicateBlock);
  const undoRevision = useWorkspaceStore((s) => s.undoRevision);
  const spellcheckConfig = useAppearanceStore(
    (s) => s.config.spellcheck ?? DEFAULT_APPEARANCE.spellcheck
  );

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuUpward, setMenuUpward] = useState(false);
  const [isBlockFocused, setIsBlockFocused] = useState(false);
  const editableRef = useRef<HTMLDivElement>(null);
  const lastUndoRevRef = useRef(undoRevision);
  const inputFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingInputDirtyRef = useRef(false);

  const clearPendingInputTimer = () => {
    if (inputFlushTimerRef.current) {
      clearTimeout(inputFlushTimerRef.current);
      inputFlushTimerRef.current = null;
    }
    pendingInputDirtyRef.current = false;
  };

  const flushPendingInput = () => {
    if (!pendingInputDirtyRef.current) return;
    if (inputFlushTimerRef.current) {
      clearTimeout(inputFlushTimerRef.current);
      inputFlushTimerRef.current = null;
    }
    pendingInputDirtyRef.current = false;
    const el = editableRef.current;
    if (!el || readOnly) return;
    updateBlock(block.id, {
      html: sanitizeInlineHtml(el.innerHTML),
      plainText: el.innerText,
    });
  };

  useEffect(() => {
    return () => {
      if (inputFlushTimerRef.current) {
        clearTimeout(inputFlushTimerRef.current);
        inputFlushTimerRef.current = null;
      }
      if (pendingInputDirtyRef.current && editableRef.current && !readOnly) {
        pendingInputDirtyRef.current = false;
        useWorkspaceStore.getState().updateBlock(block.id, {
          html: sanitizeInlineHtml(editableRef.current.innerHTML),
          plainText: editableRef.current.innerText,
        });
      }
    };
  }, [block.id, readOnly]);

  const { attributes, listeners, setNodeRef: setDragRef, isDragging } =
    useDraggable({
      id: block.id,
      disabled: readOnly,
    });

  const beforeDrop = useDroppable({ id: `${block.id}::before` });
  const afterDrop = useDroppable({ id: `${block.id}::after` });
  const leftDrop = useDroppable({ id: `${block.id}::left` });
  const rightDrop = useDroppable({ id: `${block.id}::right` });

  useEffect(() => {
    const el = editableRef.current;
    if (!el) return;
    const isUndoRedoSync = lastUndoRevRef.current !== undoRevision;
    lastUndoRevRef.current = undoRevision;
    if (isUndoRedoSync) {
      clearPendingInputTimer();
    }
    const safeBlockHtml = sanitizeInlineHtml(block.html);
    if (el.innerHTML === safeBlockHtml) return;
    const isFocused = document.activeElement === el;
    // Mesmo com o foco no bloco, sincroniza apenas em Ctrl+Z / Ctrl+Y ou quando um link foi inserido externamente
    // (evita sobrescrever Backspace do usuário ou pular o scroll/cursor para o fim ou topo do bloco).
    const domLinkCount = el.innerHTML.match(/sam-wiki-link/g)?.length ?? 0;
    const storeLinkCount = safeBlockHtml.match(/sam-wiki-link/g)?.length ?? 0;
    const externalLinkInsert =
      !pendingInputDirtyRef.current &&
      safeBlockHtml.includes("sam-wiki-link") &&
      storeLinkCount > domLinkCount;
    if (!isFocused || externalLinkInsert || isUndoRedoSync) {
      const prevCaret = isFocused ? getCaretCharOffset(el) : null;
      el.innerHTML = safeBlockHtml;
      if (isFocused) {
        if (prevCaret && !externalLinkInsert) {
          placeCaretAtCharOffset(el, prevCaret.offset);
        } else {
          placeCaretAtEnd(el);
        }
      }
    }
  }, [block.html, block.type, undoRevision]);

  const isToggleType =
    block.type === "TOGGLE" || block.type.startsWith("TOGGLE_HEADING_");
  const isCollapsibleTask = block.type === "TASK_ITEM" && hasChildren;
  const isCollapsible = isToggleType || isCollapsibleTask;
  const isOpen = block.props.open ?? true;

  const handleAddTaskDetails = () => {
    updateBlock(block.id, { props: { open: true } });
    const created = addBlock(block.pageId, null, "PARAGRAPH", {}, block.id);
    requestAnimationFrame(() => {
      const scopeRoot =
        editableRef.current?.closest("[data-sam-editor-root]") ?? document;
      const el = scopeRoot.querySelector<HTMLElement>(
        `[data-sam-editable="${created.id}"]`
      );
      if (el) placeCaretAtStart(el, { ensureVisible: true });
    });
  };

  const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const isComposing = (e.nativeEvent as InputEvent)?.isComposing;
    // Remove <br> órfão deixado por Android/Safari quando o bloco é esvaziado para manter o placeholder visível
    if (
      !isComposing &&
      (el.innerHTML === "<br>" ||
        (el.innerText.replace(/\n/g, "") === "" &&
          el.querySelectorAll("img,a,br").length <= 1 &&
          el.querySelectorAll("img,a").length === 0))
    ) {
      el.innerHTML = "";
    }
    if (!isComposing && block.type !== "CODE_BLOCK") {
      applyAutocorrectInEditable(el, spellcheckConfig);
    }
    const text = el.innerText;

    // Atalhos Markdown Ao Vivo (H1–H6, Listas, Checklists, Citações e Divisores!)
    const refocusBlockAfterTypeChange = () => {
      const targetId = block.id;
      const scopeRoot =
        editableRef.current?.closest("[data-sam-editor-root]") ?? document;
      requestAnimationFrame(() => {
        const nextEl = scopeRoot.querySelector<HTMLElement>(
          `[data-sam-editable="${targetId}"]`
        );
        if (nextEl) {
          placeCaretAtEnd(nextEl);
        }
      });
    };

    if (block.type === "BULLETED_LIST_ITEM") {
      const taskMatch = text.match(/^\[(\s?|x)\]\s([\s\S]*)$/i);
      if (taskMatch) {
        clearPendingInputTimer();
        const checked = taskMatch[1].toLowerCase() === "x";
        const rest = taskMatch[2] ?? "";
        el.textContent = rest;
        updateBlock(block.id, {
          type: "TASK_ITEM",
          html: sanitizeInlineHtml(el.innerHTML),
          plainText: rest,
          props: { checked },
        });
        refocusBlockAfterTypeChange();
        return;
      }
    }

    if (block.type === "PARAGRAPH") {
      const mdRules: Array<{
        regex: RegExp;
        type: BlockType;
        checked?: boolean;
      }> = [
        { regex: /^######\s([\s\S]*)$/, type: "HEADING_6" },
        { regex: /^#####\s([\s\S]*)$/, type: "HEADING_5" },
        { regex: /^####\s([\s\S]*)$/, type: "HEADING_4" },
        { regex: /^###\s([\s\S]*)$/, type: "HEADING_3" },
        { regex: /^##\s([\s\S]*)$/, type: "HEADING_2" },
        { regex: /^#\s([\s\S]*)$/, type: "HEADING_1" },
        { regex: /^[-*]\s\[\s?\]\s([\s\S]*)$/, type: "TASK_ITEM", checked: false },
        { regex: /^\[\s?\]\s([\s\S]*)$/, type: "TASK_ITEM", checked: false },
        { regex: /^\[x\]\s([\s\S]*)$/i, type: "TASK_ITEM", checked: true },
        { regex: /^[-*]\s([\s\S]*)$/, type: "BULLETED_LIST_ITEM" },
        { regex: /^1\.\s([\s\S]*)$/, type: "NUMBERED_LIST_ITEM" },
        { regex: /^>\s([\s\S]*)$/, type: "QUOTE" },
      ];

      for (const rule of mdRules) {
        const m = text.match(rule.regex);
        if (m) {
          clearPendingInputTimer();
          const rest = m[1] ?? "";
          el.textContent = rest;
          const safeRestHtml = sanitizeInlineHtml(el.innerHTML);
          updateBlock(block.id, {
            type: rule.type,
            html: safeRestHtml,
            plainText: rest,
            ...(rule.checked !== undefined
              ? { props: { checked: rule.checked } }
              : {}),
          });
          refocusBlockAfterTypeChange();
          return;
        }
      }

      if (text.trim() === "---") {
        clearPendingInputTimer();
        updateBlock(block.id, { type: "DIVIDER", html: "", plainText: "" });
        addBlock(block.pageId, block.id, "PARAGRAPH", {}, block.parentBlockId);
        return;
      }
    }

    // Converte [[Nome da Nota]] digitado manualmente em hyperlink clicável ao fechar "]]"
    if (text.includes("]]")) {
      const converted = convertBracketLinksToHyperlinks(
        el.innerHTML,
        useWorkspaceStore.getState().pages
      );
      if (converted.changed) {
        clearPendingInputTimer();
        const nextHtml = sanitizeInlineHtml(`${converted.html}&nbsp;`);
        el.innerHTML = nextHtml;
        placeCaretAtEnd(el);
        onCloseMention();
        updateBlock(block.id, { html: nextHtml, plainText: el.innerText });
        return;
      }
    }

    // Debounce curto (160ms) para digitação fluida sem sanitizar/clonar estado a cada tecla
    pendingInputDirtyRef.current = true;
    if (inputFlushTimerRef.current) clearTimeout(inputFlushTimerRef.current);
    inputFlushTimerRef.current = setTimeout(() => {
      inputFlushTimerRef.current = null;
      if (!pendingInputDirtyRef.current) return;
      pendingInputDirtyRef.current = false;
      const curEl = editableRef.current;
      if (!curEl) return;
      updateBlock(block.id, {
        html: sanitizeInlineHtml(curEl.innerHTML),
        plainText: curEl.innerText,
      });
    }, 160);

    const slashMatch = text.match(/(?:^|\s)\/([a-zA-Z0-9À-ÿ_-]*)$/);
    if (slashMatch) onTriggerSlash(slashMatch[1]);
    else onCloseSlash();

    const wikiMatch = text.match(/\[\[([^\]]*)$/);
    const atMatch = text.match(/(?:^|\s)@([a-zA-Z0-9À-ÿ_ -]{0,25})$/);
    if (wikiMatch) onTriggerMention("WIKI_LINK", wikiMatch[1]);
    else if (atMatch) onTriggerMention("AT_MENTION", atMatch[1]);
    else onCloseMention();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const el = e.currentTarget;
    const currentText = el.innerText;

    // 1. Navegação natural com Setas ↑ / ↓ (e seleção entre blocos com Shift+↑ / Shift+↓)
    if (
      (e.key === "ArrowUp" || e.key === "ArrowDown") &&
      !slashPopup &&
      !mentionPopup
    ) {
      if (e.shiftKey) {
        if (e.key === "ArrowUp" && isCaretOnFirstLine(el)) {
          e.preventDefault();
          flushPendingInput();
          el.blur();
          onExtendSelectFromBlock("up");
          return;
        }
        if (e.key === "ArrowDown" && isCaretOnLastLine(el)) {
          e.preventDefault();
          flushPendingInput();
          el.blur();
          onExtendSelectFromBlock("down");
          return;
        }
      } else {
        const scopeRoot = el.closest("[data-sam-editor-root]") ?? document;
        const editables = Array.from(
          scopeRoot.querySelectorAll<HTMLElement>("[data-sam-editable]")
        );
        const idx = editables.indexOf(el);
        if (e.key === "ArrowUp" && idx > 0 && isCaretOnFirstLine(el)) {
          e.preventDefault();
          placeCaretAtEnd(editables[idx - 1], { ensureVisible: true });
          return;
        }
        if (
          e.key === "ArrowDown" &&
          idx >= 0 &&
          idx < editables.length - 1 &&
          isCaretOnLastLine(el)
        ) {
          e.preventDefault();
          placeCaretAtStart(editables[idx + 1], { ensureVisible: true });
          return;
        }
      }
    }

    // 2. Listas (marcadores, numerada, checklist): Enter cria o próximo item da lista;
    //    Shift+Enter cria nova linha dentro do mesmo item; Enter em item vazio sai da lista.
    //    Outros blocos: Enter e Shift+Enter criam nova linha/parágrafo dentro do MESMO bloco.
    const isListBlock =
      block.type === "BULLETED_LIST_ITEM" ||
      block.type === "NUMBERED_LIST_ITEM" ||
      block.type === "TASK_ITEM";
    const isImeComposing = Boolean(
      (e.nativeEvent as KeyboardEvent)?.isComposing
    );

    if (e.key === "Enter" && !slashPopup && !mentionPopup && !isImeComposing) {
      e.preventDefault();
      clearPendingInputTimer();

      if (isListBlock && !e.shiftKey) {
        const isEmptyItem =
          currentText.replace(/\n/g, "") === "" &&
          el.querySelectorAll("img,a").length === 0;

        if (isEmptyItem) {
          const targetId = block.id;
          const scopeRoot =
            el.closest("[data-sam-editor-root]") ?? document;
          el.innerHTML = "";
          updateBlock(block.id, { type: "PARAGRAPH", html: "", plainText: "" });
          requestAnimationFrame(() => {
            const nextEl = scopeRoot.querySelector<HTMLElement>(
              `[data-sam-editable="${targetId}"]`
            );
            if (nextEl) placeCaretAtStart(nextEl, { ensureVisible: true });
          });
          return;
        }

        const sel = window.getSelection();
        let beforeHtml = sanitizeInlineHtml(
          el.innerHTML.replace(/(?:<br\s*\/?>)+$/i, "")
        );
        let beforePlain = currentText.replace(/\n+$/, "");
        let afterHtml = "";

        if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
          const range = sel.getRangeAt(0);
          range.deleteContents();

          const beforeRange = document.createRange();
          beforeRange.setStart(el, 0);
          beforeRange.setEnd(range.startContainer, range.startOffset);

          const afterRange = document.createRange();
          afterRange.setStart(range.endContainer, range.endOffset);
          afterRange.setEnd(el, el.childNodes.length);

          const beforeDiv = document.createElement("div");
          beforeDiv.appendChild(beforeRange.cloneContents());
          const rawBefore = beforeDiv.innerHTML;
          beforeHtml = sanitizeInlineHtml(
            rawBefore.replace(/(?:<br\s*\/?>)+$/i, "")
          );
          const beforePlainDiv = document.createElement("div");
          beforePlainDiv.innerHTML = beforeHtml;
          beforePlainDiv
            .querySelectorAll("br")
            .forEach((br) => br.replaceWith("\n"));
          beforePlain = beforePlainDiv.textContent ?? "";

          const afterDiv = document.createElement("div");
          afterDiv.appendChild(afterRange.cloneContents());
          // Se o cursor estava imediatamente antes de um <br> (Shift+Enter), evita linha vazia no topo do novo item
          const cleanedAfterRaw = afterDiv.innerHTML
            .replace(/^<br\s*\/?>/i, "")
            .replace(/(?:<br\s*\/?>)+$/i, "");
          afterHtml = sanitizeInlineHtml(cleanedAfterRaw);
        }

        el.innerHTML = beforeHtml;
        updateBlock(block.id, {
          html: beforeHtml,
          plainText: beforePlain,
        });

        const nextProps = block.type === "TASK_ITEM" ? { checked: false } : {};
        const created = addBlock(
          block.pageId,
          block.id,
          block.type,
          nextProps,
          block.parentBlockId,
          afterHtml
        );

        requestAnimationFrame(() => {
          const scopeRoot = el.closest("[data-sam-editor-root]") ?? document;
          const nextEl = scopeRoot.querySelector<HTMLElement>(
            `[data-sam-editable="${created.id}"]`
          );
          if (nextEl) {
            if (nextEl.innerHTML !== afterHtml) {
              nextEl.innerHTML = afterHtml;
            }
            placeCaretAtStart(nextEl, { ensureVisible: true });
          }
        });
        return;
      }

      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();

        const tailCheck = document.createRange();
        tailCheck.setStart(range.endContainer, range.endOffset);
        tailCheck.setEnd(el, el.childNodes.length);
        const isAtEnd =
          tailCheck.toString().length === 0 &&
          tailCheck.cloneContents().querySelectorAll("img,a").length === 0;

        const br = document.createElement("br");
        range.insertNode(br);

        const nextSib = br.nextSibling;
        const hasFollowingBreak =
          nextSib instanceof HTMLBRElement ||
          (nextSib instanceof Text &&
            nextSib.textContent === "" &&
            nextSib.nextSibling instanceof HTMLBRElement);
        if (isAtEnd && !hasFollowingBreak) {
          const sentinel = document.createElement("br");
          br.after(sentinel);
        }

        const nextRange = document.createRange();
        nextRange.setStartAfter(br);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }

      updateBlock(block.id, {
        html: sanitizeInlineHtml(el.innerHTML),
        plainText: el.innerText,
      });
      return;
    }

    // 3. Backspace no início do bloco: desfaz formatação ou junta ao bloco anterior mantendo o cursor no ponto exato
    if (e.key === "Backspace" && !slashPopup && !mentionPopup) {
      const caret = getCaretCharOffset(el);
      const isAtStart =
        currentText === "" || (caret !== null && caret.collapsed && caret.offset === 0);

      if (isAtStart) {
        if (block.type !== "PARAGRAPH") {
          e.preventDefault();
          clearPendingInputTimer();
          updateBlock(block.id, {
            type: "PARAGRAPH",
            html: sanitizeInlineHtml(el.innerHTML),
            plainText: currentText,
          });
          return;
        }

        const scopeRoot = el.closest("[data-sam-editor-root]") ?? document;
        const editables = Array.from(
          scopeRoot.querySelectorAll<HTMLElement>("[data-sam-editable]")
        );
        const idx = editables.indexOf(el);
        const storeNow = useWorkspaceStore.getState();
        const prevCandidate = idx > 0 ? editables[idx - 1] : null;
        const prevBlockId = prevCandidate?.getAttribute("data-sam-editable") ?? null;
        const prevBlockObj = prevBlockId
          ? storeNow.blocks.find((b) => b.id === prevBlockId)
          : null;
        // Só mescla com o bloco anterior se pertencerem ao mesmo container (não cruza colunas nem apaga filhos!)
        if (
          prevCandidate &&
          prevBlockId &&
          prevBlockObj &&
          prevBlockObj.parentBlockId === block.parentBlockId
        ) {
          const hasChildBlocks = storeNow.blocks.some(
            (b) => b.pageId === block.pageId && b.parentBlockId === block.id
          );
          if (hasChildBlocks) {
            // Protege blocos filhos contra deleção acidental ao dar Backspace no bloco pai
            e.preventDefault();
            return;
          }
          e.preventDefault();
          clearPendingInputTimer();
          const walker = document.createTreeWalker(
            prevCandidate,
            NodeFilter.SHOW_TEXT
          );
          let joinOffset = 0;
          let tn: Node | null = walker.nextNode();
          while (tn) {
            joinOffset += tn.textContent?.length ?? 0;
            tn = walker.nextNode();
          }
          const currentHtml = el.innerHTML;
          const mergedHtml = sanitizeInlineHtml(
            currentHtml
              ? `${prevCandidate.innerHTML}${currentHtml}`
              : prevCandidate.innerHTML
          );
          const mergedPlain = currentText
            ? `${prevCandidate.innerText}${currentText}`
            : prevCandidate.innerText;

          prevCandidate.innerHTML = mergedHtml;
          updateBlock(prevBlockId, {
            html: mergedHtml,
            plainText: mergedPlain,
          });
          deleteBlocks([block.id]);
          requestAnimationFrame(() => {
            placeCaretAtCharOffset(prevCandidate, joinOffset, {
              ensureVisible: true,
            });
          });
          return;
        } else if (currentText === "") {
          // Único bloco vazio não precisa apagar se for o único da página
          const pageBlocksCount = storeNow.blocks.filter(
            (b) => b.pageId === block.pageId
          ).length;
          if (pageBlocksCount > 1) {
            e.preventDefault();
            deleteBlocks([block.id]);
          }
        }
      }
    }
  };

  const linkSelector =
    "[data-wiki-page], [data-mention-page], [data-wiki-create], a[href]";

  const handleLinkMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    const target = e.target as HTMLElement;
    const linkEl = target.closest(linkSelector) as HTMLElement | null;
    if (!linkEl || !e.currentTarget.contains(linkEl)) return;

    e.preventDefault();
    e.stopPropagation();
    const inNewTab = e.ctrlKey || e.metaKey || e.button === 1;
    const store = useWorkspaceStore.getState();

    let pageId =
      linkEl.getAttribute("data-wiki-page") ??
      linkEl.getAttribute("data-mention-page");
    if (pageId && !store.pages.some((p) => p.id === pageId && !p.isInTrash)) {
      const byTitle = linkEl.getAttribute("data-wiki-title");
      pageId = byTitle
        ? findNoteByTitleOrAlias(byTitle, store.pages)?.id ?? pageId
        : pageId;
    }
    if (pageId) {
      onWikiClick(pageId, inNewTab);
      return;
    }

    const createTitle = linkEl.getAttribute("data-wiki-create");
    if (createTitle) {
      let targetPage = findNoteByTitleOrAlias(createTitle, store.pages);
      if (!targetPage) {
        targetPage = store.createPage({ title: createTitle, navigate: false });
      }
      const upgraded = buildWikiHyperlinkHtml({
        pageId: targetPage.id,
        targetTitle: targetPage.title,
        displayText: linkEl.textContent?.replace(/^📝\s*/, "") || createTitle,
        icon: null,
      });
      const tmp = document.createElement("div");
      tmp.innerHTML = upgraded;
      const newNode = tmp.firstElementChild;
      const host = editableRef.current;
      if (newNode && host) {
        // Se o clique veio do GlossaryHtmlViewer (overlay), atualiza o nó equivalente no editableRef real
        if (host.contains(linkEl)) {
          linkEl.replaceWith(newNode);
        } else {
          const matching = Array.from(
            host.querySelectorAll<HTMLElement>("[data-wiki-create]")
          ).find((n) => n.getAttribute("data-wiki-create") === createTitle);
          if (matching) matching.replaceWith(newNode);
        }
        updateBlock(block.id, {
          html: host.innerHTML,
          plainText: host.innerText,
        });
      }
      onWikiClick(targetPage.id, inNewTab);
      return;
    }

    const href = linkEl.getAttribute("href") ?? "";
    if (/^(https?:|mailto:)/i.test(href)) {
      window.open(href, "_blank", "noopener,noreferrer");
    }
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    // A navegação já é feita no mousedown; aqui apenas evitamos a âncora padrão.
    if (target.closest(linkSelector)) e.preventDefault();
  };

  const renderSpecializedOrEditable = () => {
    if (block.type === "DIVIDER") {
      return <hr className="my-3 border-sam-borderStrong" />;
    }
    if (
      block.type === "SYNCED_BLOCK_SOURCE" ||
      block.type === "SYNCED_BLOCK_REFERENCE"
    ) {
      return <SyncedBlockRenderer block={block} readOnly={readOnly} />;
    }
    if (block.type === "EQUATION_BLOCK") {
      return <EquationBlockRenderer block={block} readOnly={readOnly} />;
    }
    if (block.type === "CODE_BLOCK") {
      return <CodeBlockRenderer block={block} readOnly={readOnly} />;
    }
    if (block.type === "SIMPLE_TABLE") {
      return <SimpleTableBlockRenderer block={block} readOnly={readOnly} />;
    }
    if (block.type === "TABLE_OF_CONTENTS") {
      return <TableOfContentsRenderer pageId={block.pageId} />;
    }
    if (block.type === "AUTOMATION_BUTTON") {
      return <AutomationButtonRenderer block={block} readOnly={readOnly} />;
    }
    if (
      block.type === "IMAGE" ||
      block.type === "PDF_EMBED" ||
      block.type === "VIDEO" ||
      block.type === "AUDIO" ||
      block.type === "FILE_ATTACHMENT" ||
      block.type === "WEB_BOOKMARK" ||
      block.type === "EMBED" ||
      block.type === "SUBPAGE"
    ) {
      return <MediaAndEmbedBlockRenderer block={block} readOnly={readOnly} />;
    }
    if (
      (block.type === "INLINE_DATABASE" ||
        block.type === "LINKED_DATABASE_VIEW") &&
      renderDatabaseEmbed &&
      block.inlineDatabaseId
    ) {
      return (
        <div className="my-3">
          {renderDatabaseEmbed({
            databaseId: block.inlineDatabaseId,
            linkedViewId: block.linkedViewId,
          })}
        </div>
      );
    }

    // Estilização Tipográfica Completa (Títulos H1 até H6 respeitando personalização do usuário)
    const typographyClass =
      block.type === "HEADING_1" || block.type === "TOGGLE_HEADING_1"
        ? "sam-note-heading text-2xl font-bold tracking-tight mt-4 mb-1"
        : block.type === "HEADING_2" || block.type === "TOGGLE_HEADING_2"
          ? "sam-note-heading text-xl font-semibold tracking-tight mt-3 mb-1"
          : block.type === "HEADING_3" || block.type === "TOGGLE_HEADING_3"
            ? "sam-note-heading text-lg font-semibold mt-2.5"
            : block.type === "HEADING_4"
              ? "sam-note-heading text-base font-semibold mt-2"
              : block.type === "HEADING_5"
                ? "text-sm font-semibold uppercase tracking-wide mt-2 text-sam-ink-secondary"
                : block.type === "HEADING_6"
                  ? "text-xs font-semibold uppercase tracking-wider mt-1.5 text-sam-ink-muted"
                  : block.type === "QUOTE"
                    ? "pl-3.5 border-l-[3px] border-sam-accent italic text-sam-ink-secondary py-0.5"
                    : "sam-note-body text-sam-ink-primary";

    const placeholderText =
      block.type === "TASK_ITEM"
        ? "Tarefa... (Enter = próximo item · Shift+Enter = nova linha)"
        : block.type === "BULLETED_LIST_ITEM" ||
            block.type === "NUMBERED_LIST_ITEM"
          ? "Item da lista... (Enter = próximo item · Shift+Enter = nova linha)"
          : "Escreva aqui... (Enter = nova linha · + = novo bloco · / = inserir)";

    const hasGlossaryMatch = Boolean(
      glossaryLookup.regex &&
        block.plainText &&
        findGlossaryEntriesInText(block.plainText, glossaryLookup, 1).length > 0
    );

    const editableNode = (
      <div className="relative flex-1 min-w-0">
        {!isBlockFocused && hasGlossaryMatch && (
          <GlossaryHtmlViewer
            html={sanitizeInlineHtml(block.html)}
            lookup={glossaryLookup}
            onMouseDown={(e) => {
              const target = e.target as HTMLElement;
              if (target.closest(linkSelector)) {
                handleLinkMouseDown(e);
              }
            }}
            onClick={(e) => {
              if (isCrossBlockDragActive()) return;
              const target = e.target as HTMLElement;
              if (target.closest(linkSelector)) {
                handleEditorClick(e);
                return;
              }
              const sel = window.getSelection();
              if (sel && !sel.isCollapsed && sel.toString().trim()) {
                return;
              }
              if (target.closest("[data-glossary-term]")) {
                const isCoarse =
                  typeof window !== "undefined" &&
                  window.matchMedia?.("(pointer: coarse)").matches;
                if (isCoarse) return;
              }
              if (!readOnly) {
                const host = editableRef.current;
                if (host) {
                  const clickedOffset = getCharOffsetFromPoint(
                    e.currentTarget,
                    e.clientX,
                    e.clientY
                  );
                  if (clickedOffset !== null) {
                    placeCaretAtCharOffset(host, clickedOffset);
                  } else {
                    placeCaretAtEnd(host);
                  }
                }
                setIsBlockFocused(true);
              }
            }}
            className={cn(
              "w-full min-w-0 whitespace-pre-wrap cursor-text",
              typographyClass
            )}
          />
        )}
        <div
          ref={editableRef}
          data-sam-editable={block.id}
          contentEditable={isBlockFocused && !readOnly}
          suppressContentEditableWarning
          lang="pt-BR"
          spellCheck={spellcheckConfig.nativeSpellCheck}
          autoCorrect={spellcheckConfig.nativeSpellCheck ? "on" : "off"}
          onInput={handleInput}
          onFocus={() => setIsBlockFocused(true)}
          onBlur={() => {
            flushPendingInput();
            setIsBlockFocused(false);
          }}
          onMouseUp={(e) => {
            if (readOnly || isBlockFocused || isCrossBlockDragActive()) return;
            const target = e.target as HTMLElement;
            if (target.closest(linkSelector)) return;
            const sel = window.getSelection();
            const host = e.currentTarget;
            if (sel && !sel.isCollapsed && sel.toString().trim()) {
              // Se a seleção está inteiramente dentro deste bloco, habilita edição mantendo o trecho selecionado
              const anchorEl =
                sel.anchorNode instanceof HTMLElement
                  ? sel.anchorNode
                  : sel.anchorNode?.parentElement;
              const focusEl =
                sel.focusNode instanceof HTMLElement
                  ? sel.focusNode
                  : sel.focusNode?.parentElement;
              if (
                anchorEl &&
                focusEl &&
                host.contains(anchorEl) &&
                host.contains(focusEl)
              ) {
                const savedRange = sel.getRangeAt(0).cloneRange();
                ensureEditableAndFocus(host);
                setIsBlockFocused(true);
                try {
                  const curSel = window.getSelection();
                  curSel?.removeAllRanges();
                  curSel?.addRange(savedRange);
                } catch {
                  /* ignora */
                }
              }
              return;
            }
            placeCaretAtPoint(host, e.clientX, e.clientY);
            setIsBlockFocused(true);
          }}
          onKeyDown={handleKeyDown}
          onMouseDown={handleLinkMouseDown}
          onAuxClick={(e) => e.preventDefault()}
          onClick={handleEditorClick}
          data-placeholder={placeholderText}
          className={cn(
            "w-full min-w-0 whitespace-pre-wrap focus:outline-none cursor-text empty:before:content-[attr(data-placeholder)] empty:before:text-sam-ink-faint/70 empty:before:pointer-events-none",
            typographyClass,
            !isBlockFocused &&
              hasGlossaryMatch &&
              "absolute inset-0 opacity-0 pointer-events-none"
          )}
        />
      </div>
    );

    if (block.type === "CALLOUT") {
      const color = block.props.accentColor || "cobalt";
      const COLOR_KEYS: SamColorToken[] = [
        "cobalt",
        "teal",
        "amber",
        "emerald",
        "violet",
        "crimson",
      ];
      return (
        <div
          className={cn(
            "my-1.5 p-3.5 rounded-sam-md border flex items-start gap-2.5 group/callout",
            CALLOUT_COLOR_STYLES[color]
          )}
        >
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              const curr = normalizeIconKey(block.props.iconValue) || "lightbulb";
              const idx = SAM_CALLOUT_ICON_KEYS.indexOf(
                curr as (typeof SAM_CALLOUT_ICON_KEYS)[number]
              );
              const next =
                SAM_CALLOUT_ICON_KEYS[(idx + 1) % SAM_CALLOUT_ICON_KEYS.length];
              updateBlock(block.id, {
                props: { iconType: "LUCIDE", iconValue: next },
              });
            }}
            className="mt-0.5 p-0.5 rounded hover:bg-sam-subtle text-sam-ink-secondary hover:text-sam-accent transition-colors shrink-0"
            title="Trocar ícone"
          >
            <SamCalloutIcon
              iconValue={block.props.iconValue}
              className="w-4 h-4"
            />
          </button>
          {editableNode}
          {!readOnly && (
            <button
              type="button"
              onClick={() => {
                const nextColor =
                  COLOR_KEYS[
                    (COLOR_KEYS.indexOf(color) + 1) % COLOR_KEYS.length
                  ];
                updateBlock(block.id, { props: { accentColor: nextColor } });
              }}
              className="opacity-100 md:opacity-0 md:group-hover/callout:opacity-100 text-[10px] text-sam-ink-muted hover:text-sam-ink-primary px-1.5 py-0.5 rounded bg-sam-canvas/60 shrink-0 self-start ml-1"
              title="Trocar cor do destaque"
            >
              Cor
            </button>
          )}
        </div>
      );
    }

    if (block.type === "TASK_ITEM") {
      return (
        <div className="py-0.5 group/task">
          <div className="flex items-start gap-1.5">
            {hasChildren && (
              <button
                type="button"
                onClick={() => updateBlock(block.id, { props: { open: !isOpen } })}
                title={isOpen ? "Recolher detalhes" : "Expandir detalhes"}
                aria-label={isOpen ? "Recolher detalhes" : "Expandir detalhes"}
                aria-expanded={isOpen}
                className="mt-1 p-0.5 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary shrink-0 transition-colors"
              >
                {isOpen ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronRight className="w-4 h-4" />
                )}
              </button>
            )}
            <input
              type="checkbox"
              disabled={readOnly}
              checked={Boolean(block.props.checked)}
              onChange={(e) =>
                updateBlock(block.id, { props: { checked: e.target.checked } })
              }
              className={cn(
                "mt-1.5 w-4 h-4 rounded accent-indigo-600 cursor-pointer shrink-0",
                !hasChildren && "ml-0.5"
              )}
            />
            <div
              className={cn(
                "flex-1 min-w-0",
                block.props.checked && "line-through opacity-55"
              )}
            >
              {editableNode}
            </div>
            {!readOnly && !hasChildren && (
              <button
                type="button"
                onClick={handleAddTaskDetails}
                title="Adicionar texto recolhível neste item"
                aria-label="Adicionar texto recolhível neste item"
                className="mt-1 px-1.5 py-0.5 rounded text-[11px] text-sam-ink-faint hover:text-sam-accent hover:bg-sam-subtle opacity-55 sm:opacity-0 sm:group-hover/task:opacity-100 sm:focus-within:opacity-100 transition-all shrink-0 inline-flex items-center gap-0.5"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Detalhes</span>
              </button>
            )}
            {hasChildren && !isOpen && (
              <button
                type="button"
                onClick={() => updateBlock(block.id, { props: { open: true } })}
                title="Expandir detalhes"
                className="mt-1 px-1.5 py-0.5 rounded-full bg-sam-subtle text-[10px] font-medium text-sam-ink-muted hover:text-sam-accent shrink-0"
              >
                {childrenCount} {childrenCount === 1 ? "detalhe" : "detalhes"}
              </button>
            )}
          </div>
        </div>
      );
    }

    if (block.type === "BULLETED_LIST_ITEM") {
      return (
        <div className="flex items-start gap-2.5 py-0.5">
          <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-sam-ink-secondary shrink-0" />
          {editableNode}
        </div>
      );
    }

    if (block.type === "NUMBERED_LIST_ITEM") {
      return (
        <div className="flex items-start gap-2 py-0.5">
          <span className="text-sm font-medium text-sam-ink-muted min-w-[20px] mt-0.5 select-none">
            {numberedIndex}.
          </span>
          {editableNode}
        </div>
      );
    }

    if (isToggleType) {
      return (
        <div className="py-0.5">
          <div className="flex items-start gap-1.5">
            <button
              type="button"
              onClick={() => updateBlock(block.id, { props: { open: !isOpen } })}
              className="mt-1 p-0.5 rounded hover:bg-sam-subtle text-sam-ink-muted"
            >
              {isOpen ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>
            {editableNode}
          </div>
          {isOpen && !readOnly && (
            <div className="pl-6 mt-1">
              <button
                type="button"
                onClick={() =>
                  addBlock(block.pageId, null, "PARAGRAPH", {}, block.id)
                }
                className="text-[11px] text-sam-ink-faint hover:text-sam-accent"
              >
                + Adicionar item dentro desta seção
              </button>
            </div>
          )}
        </div>
      );
    }

    return <div className="py-0.5">{editableNode}</div>;
  };

  return (
    <div
      id={`block-${block.id}`}
      data-sam-block-id={block.id}
      className={cn(
        "relative group/block rounded-sam-sm transition-all",
        menuOpen && "z-40",
        isDragging && "opacity-35 ring-1 ring-dashed ring-sam-accent/60",
        isSelected && "bg-sam-accent-soft/45 ring-1 ring-sam-accent/50",
        isHighlighted &&
          "bg-sam-ai-soft/50 ring-2 ring-sam-ai transition-all duration-500"
      )}
    >
      <div
        ref={beforeDrop.setNodeRef}
        className="relative h-2.5 -my-1 w-full flex items-center"
      >
        <div
          className={cn(
            "w-full rounded-full transition-all",
            beforeDrop.isOver ? "h-1 bg-sam-accent" : "h-0"
          )}
        />
      </div>
      <div
        ref={leftDrop.setNodeRef}
        className={cn(
          "absolute left-0 top-1 bottom-1 w-3 z-20 rounded-l transition-colors",
          isAnyBlockDragging ? "pointer-events-auto" : "pointer-events-none",
          leftDrop.isOver && "bg-sam-ai/70 w-2"
        )}
      />
      <div
        ref={rightDrop.setNodeRef}
        className={cn(
          "absolute right-0 top-1 bottom-1 w-3 z-20 rounded-r transition-colors",
          isAnyBlockDragging ? "pointer-events-auto" : "pointer-events-none",
          rightDrop.isOver && "bg-sam-ai/70 w-2"
        )}
      />

      <div className="flex items-start gap-1">
        {!readOnly && (
          <div className="flex items-center gap-0.5 pt-1 shrink-0 select-none relative">
            <button
              type="button"
              onClick={() => {
                const created = addBlock(
                  block.pageId,
                  block.id,
                  "PARAGRAPH",
                  {},
                  block.parentBlockId
                );
                requestAnimationFrame(() => {
                  const scopeRoot =
                    editableRef.current?.closest("[data-sam-editor-root]") ??
                    document;
                  const el = scopeRoot.querySelector<HTMLElement>(
                    `[data-sam-editable="${created.id}"]`
                  );
                  if (el) placeCaretAtStart(el, { ensureVisible: true });
                });
              }}
              className={cn(
                "p-0.5 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary transition-opacity",
                menuOpen
                  ? "opacity-100"
                  : "opacity-100 md:opacity-0 md:group-hover/block:opacity-100 md:focus-within:opacity-100"
              )}
              title="Novo bloco abaixo"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            <button
              ref={setDragRef}
              type="button"
              {...attributes}
              {...listeners}
              onClick={(e) => {
                if (e.shiftKey) {
                  onToggleSelect();
                  return;
                }
                if (!menuOpen) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setMenuUpward(rect.bottom > window.innerHeight - 320);
                }
                setMenuOpen((v) => !v);
              }}
              className={cn(
                "p-0.5 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary cursor-grab active:cursor-grabbing touch-none transition-opacity",
                menuOpen
                  ? "opacity-100"
                  : "opacity-100 md:opacity-0 md:group-hover/block:opacity-100 md:focus-within:opacity-100"
              )}
              title="Arraste para reordenar · Clique para opções"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>

            {menuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setMenuOpen(false)}
                />
                <div
                  className={cn(
                    "absolute left-0 z-50 w-56 rounded-sam-lg bg-sam-elevated border border-sam-border shadow-sam-float p-1.5 space-y-1 text-xs animate-sam-spring-in opacity-100",
                    menuUpward ? "bottom-8" : "top-7"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onTriggerInlineAi();
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-2 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-ai font-medium"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Pedir ajuda à IA
                  </button>

                  {block.type === "TASK_ITEM" && (
                    <button
                      type="button"
                      onClick={() => {
                        handleAddTaskDetails();
                        setMenuOpen(false);
                      }}
                      className="w-full text-left px-2 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-secondary"
                    >
                      <ChevronRight className="w-3.5 h-3.5 text-sam-accent" />
                      Adicionar texto recolhível
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      duplicateBlock(block.id);
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-2 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-secondary"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Duplicar
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onToggleSelect();
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-2 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-secondary"
                  >
                    {isSelected ? (
                      <CheckSquare className="w-3.5 h-3.5 text-sam-accent" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                    Selecionar
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const url = `${window.location.origin}/?page=${block.pageId}#block-${block.id}`;
                      const ok = await copyTextSafely(url);
                      useWorkspaceStore
                        .getState()
                        .showToast(
                          ok
                            ? "Link do trecho copiado!"
                            : "Não foi possível copiar o link neste navegador."
                        );
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-2 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-secondary"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Copiar link deste trecho
                  </button>

                  <div className="pt-1 border-t border-sam-border">
                    <div className="px-2 py-1 text-[10px] font-semibold uppercase text-sam-ink-muted flex items-center gap-1">
                      <Repeat className="w-3 h-3" />
                      Mudar formato para
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-0.5">
                      {TURN_INTO_TYPES.map((t) => (
                        <button
                          key={t.type}
                          type="button"
                          onClick={() => {
                            updateBlock(block.id, { type: t.type });
                            setMenuOpen(false);
                          }}
                          className={cn(
                            "w-full text-left px-2 py-1 rounded text-[11px] hover:bg-sam-subtle",
                            block.type === t.type
                              ? "text-sam-accent font-semibold"
                              : "text-sam-ink-secondary"
                          )}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-1 border-t border-sam-border">
                    <button
                      type="button"
                      onClick={() => {
                        deleteBlocks([block.id]);
                        setMenuOpen(false);
                      }}
                      className="w-full text-left px-2 py-1.5 rounded hover:bg-sam-danger/15 text-sam-danger flex items-center gap-2 font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Apagar
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        <div className="flex-1 min-w-0">
          {renderSpecializedOrEditable()}
          {slashPopup}
          {mentionPopup}
          {inlineAiPopup}
          {(!isCollapsible || isOpen) && children}
          {isCollapsibleTask && isOpen && !readOnly && (
            <div className="pl-6 mt-0.5">
              <button
                type="button"
                onClick={handleAddTaskDetails}
                className="text-[11px] text-sam-ink-faint hover:text-sam-accent transition-colors"
              >
                + Adicionar detalhe
              </button>
            </div>
          )}
        </div>
      </div>

      <div
        ref={afterDrop.setNodeRef}
        className="relative h-2.5 -my-1 w-full flex items-center"
      >
        <div
          className={cn(
            "w-full rounded-full transition-all",
            afterDrop.isOver ? "h-1 bg-sam-accent" : "h-0"
          )}
        />
      </div>
    </div>
  );
}
