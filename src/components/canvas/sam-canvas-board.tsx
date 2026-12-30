"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDownToLine,
  ArrowUpToLine,
  CheckSquare,
  ChevronUp,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Group,
  Hand,
  Image as ImageIcon,
  LocateFixed,
  Maximize2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Move,
  Palette,
  Pencil,
  Plus,
  ScanSearch,
  Share2,
  StickyNote,
  Trash2,
  Type,
  Upload,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { useAppearanceStore } from "@/stores/appearance-store";
import { DEFAULT_APPEARANCE } from "@/types/appearance";
import { applyAutocorrectInTextareaValue } from "@/lib/editor/pt-br-autocorrect";
import {
  buildGlossaryLookup,
  type GlossaryLookupIndex,
} from "@/lib/glossary/glossary-matcher";
import { GlossaryHighlightedText } from "@/components/glossary/glossary-tooltip";
import { SamShareModal } from "@/components/share/sam-share-modal";
import {
  downloadCanvasAsPng,
  downloadCanvasAsSvg,
} from "@/lib/canvas/canvas-export";
import { samPrompt } from "@/stores/dialog-store";
import { uploadSamFile } from "@/lib/upload/upload-media";
import { useResolvedMediaUrl } from "@/lib/storage/local-media-store";
import { SamPageIcon } from "@/components/brand/sam-item-icon";
import type {
  CanvasAnchorSide,
  CanvasColorKey,
  SamCanvasEdge,
  SamCanvasNode,
  SamPage,
} from "@/types/workspace";
import { cn, sanitizeHrefUrl } from "@/lib/utils/cn";
import { compareSortOrder } from "@/lib/utils/fractional";
import { indexPdfFileForAi } from "@/lib/ai/rag/pdf-rag-indexer";

const CARD_COLOR_STYLES: Record<
  CanvasColorKey,
  {
    border: string;
    selectedBorder: string;
    headerBg: string;
    groupBg: string;
    dot: string;
    stroke: string;
    label: string;
  }
> = {
  default: {
    border: "border-sam-borderStrong/80",
    selectedBorder: "border-sam-accent",
    headerBg: "bg-sam-subtle/60",
    groupBg: "bg-sam-subtle/20",
    dot: "#8b8580",
    stroke: "#8b8580",
    label: "Padrão",
  },
  rose: {
    border: "border-rose-500/75",
    selectedBorder: "border-rose-400",
    headerBg: "bg-rose-500/12",
    groupBg: "bg-rose-500/8",
    dot: "#f05a5a",
    stroke: "#f05a5a",
    label: "Vermelho",
  },
  amber: {
    border: "border-amber-500/75",
    selectedBorder: "border-amber-400",
    headerBg: "bg-amber-500/12",
    groupBg: "bg-amber-500/8",
    dot: "#f59e0b",
    stroke: "#f59e0b",
    label: "Âmbar",
  },
  emerald: {
    border: "border-emerald-500/75",
    selectedBorder: "border-emerald-400",
    headerBg: "bg-emerald-500/12",
    groupBg: "bg-emerald-500/8",
    dot: "#10b981",
    stroke: "#10b981",
    label: "Verde",
  },
  teal: {
    border: "border-teal-500/75",
    selectedBorder: "border-teal-400",
    headerBg: "bg-teal-500/12",
    groupBg: "bg-teal-500/8",
    dot: "#14b8a6",
    stroke: "#14b8a6",
    label: "Turquesa",
  },
  cobalt: {
    border: "border-indigo-500/75",
    selectedBorder: "border-indigo-400",
    headerBg: "bg-indigo-500/12",
    groupBg: "bg-indigo-500/8",
    dot: "#6366f1",
    stroke: "#6366f1",
    label: "Azul",
  },
  violet: {
    border: "border-violet-500/75",
    selectedBorder: "border-violet-400",
    headerBg: "bg-violet-500/12",
    groupBg: "bg-violet-500/8",
    dot: "#8b5cf6",
    stroke: "#8b5cf6",
    label: "Roxo",
  },
};

const ALL_COLORS: CanvasColorKey[] = [
  "default",
  "rose",
  "amber",
  "emerald",
  "teal",
  "cobalt",
  "violet",
];

const ANCHOR_SIDES: CanvasAnchorSide[] = ["top", "right", "bottom", "left"];

function getAnchorPoint(
  node: SamCanvasNode,
  side: CanvasAnchorSide
): { x: number; y: number } {
  switch (side) {
    case "top":
      return { x: node.x + node.width / 2, y: node.y };
    case "right":
      return { x: node.x + node.width, y: node.y + node.height / 2 };
    case "bottom":
      return { x: node.x + node.width / 2, y: node.y + node.height };
    case "left":
      return { x: node.x, y: node.y + node.height / 2 };
  }
}

function chooseAutoSides(
  from: SamCanvasNode,
  to: SamCanvasNode,
  preferredFrom?: CanvasAnchorSide,
  preferredTo?: CanvasAnchorSide
): { fromSide: CanvasAnchorSide; toSide: CanvasAnchorSide } {
  const fcx = from.x + from.width / 2;
  const fcy = from.y + from.height / 2;
  const tcx = to.x + to.width / 2;
  const tcy = to.y + to.height / 2;
  const dx = tcx - fcx;
  const dy = tcy - fcy;

  let fromSide: CanvasAnchorSide = preferredFrom ?? "right";
  let toSide: CanvasAnchorSide = preferredTo ?? "left";

  if (!preferredFrom) {
    if (Math.abs(dx) >= Math.abs(dy)) {
      fromSide = dx >= 0 ? "right" : "left";
    } else {
      fromSide = dy >= 0 ? "bottom" : "top";
    }
  }

  if (!preferredTo) {
    if (Math.abs(dx) >= Math.abs(dy)) {
      toSide = dx >= 0 ? "left" : "right";
    } else {
      toSide = dy >= 0 ? "top" : "bottom";
    }
  }

  return { fromSide, toSide };
}

function buildEdgePath(
  p1: { x: number; y: number },
  s1: CanvasAnchorSide,
  p2: { x: number; y: number },
  s2: CanvasAnchorSide
): string {
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const offset = Math.max(42, Math.min(180, dist * 0.42));

  const ctrl = (p: { x: number; y: number }, s: CanvasAnchorSide) => {
    if (s === "right") return { x: p.x + offset, y: p.y };
    if (s === "left") return { x: p.x - offset, y: p.y };
    if (s === "bottom") return { x: p.x, y: p.y + offset };
    return { x: p.x, y: p.y - offset };
  };

  const c1 = ctrl(p1, s1);
  const c2 = ctrl(p2, s2);
  return `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`;
}

function closestSideToPoint(
  node: SamCanvasNode,
  pt: { x: number; y: number }
): CanvasAnchorSide {
  let best: CanvasAnchorSide = "left";
  let minDist = Infinity;
  for (const s of ANCHOR_SIDES) {
    const a = getAnchorPoint(node, s);
    const d = Math.hypot(a.x - pt.x, a.y - pt.y);
    if (d < minDist) {
      minDist = d;
      best = s;
    }
  }
  return best;
}

/** Renderiza formatação simples (**negrito**, *itálico*, marcadores) nas caixas de texto fora do modo edição */
function renderMinimalCardText(
  text: string,
  glossaryLookup?: GlossaryLookupIndex
): React.ReactNode {
  if (!text.trim()) {
    return (
      <span className="text-sam-ink-faint italic">
        Duplo clique para escrever...
      </span>
    );
  }
  const renderRun = (run: string) =>
    glossaryLookup?.regex ? (
      <GlossaryHighlightedText text={run} lookup={glossaryLookup} />
    ) : (
      run
    );
  const lines = text.split("\n");
  return (
    <div className="space-y-1">
      {lines.map((line, i) => {
        const isBullet = /^\s*[-•*]\s+/.test(line);
        const content = isBullet ? line.replace(/^\s*[-•*]\s+/, "") : line;
        const parts: React.ReactNode[] = [];
        const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_)/g;
        let last = 0;
        let m: RegExpExecArray | null;
        let k = 0;
        while ((m = regex.exec(content))) {
          if (m.index > last) {
            parts.push(
              <React.Fragment key={k++}>
                {renderRun(content.slice(last, m.index))}
              </React.Fragment>
            );
          }
          const tok = m[0];
          if (tok.startsWith("**")) {
            parts.push(
              <strong key={k++} className="font-semibold text-sam-ink-primary">
                {renderRun(tok.slice(2, -2))}
              </strong>
            );
          } else {
            parts.push(
              <em key={k++} className="italic">
                {renderRun(tok.slice(1, -1))}
              </em>
            );
          }
          last = m.index + tok.length;
        }
        if (last < content.length) {
          parts.push(
            <React.Fragment key={k++}>
              {renderRun(content.slice(last))}
            </React.Fragment>
          );
        }
        return (
          <div
            key={i}
            className={cn(
              "leading-relaxed break-words",
              isBullet && "pl-3 relative before:content-['•'] before:absolute before:left-0 before:text-sam-ink-muted"
            )}
          >
            {parts.length ? parts : "\u00A0"}
          </div>
        );
      })}
    </div>
  );
}

interface MarqueeBox {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

interface DraftConnection {
  fromNodeId: string;
  fromSide: CanvasAnchorSide;
  startPoint: { x: number; y: number };
  currentPoint: { x: number; y: number };
  hoverTargetId: string | null;
  hoverTargetSide: CanvasAnchorSide | null;
}

// Clipboard compartilhado entre quadros Canvas para Copiar/Colar (Ctrl+C / Ctrl+V)
let canvasClipboardCache: {
  nodes: SamCanvasNode[];
  edges: SamCanvasEdge[];
} | null = null;

export function SamCanvasBoard({ page }: { page: SamPage }) {
  const {
    activeVaultId,
    canvases,
    glossaries,
    pages,
    blocks,
    updatePage,
    addCanvasNode,
    updateCanvasNode,
    updateCanvasNodesBatch,
    deleteCanvasNodes,
    addCanvasEdge,
    updateCanvasEdge,
    deleteCanvasEdge,
    setCanvasViewport,
    openPageInTab,
    showToast,
  } = useWorkspaceStore();

  const board = canvases?.[page.id] ?? {
    nodes: [],
    edges: [],
    viewport: { x: 40, y: 30, zoom: 1 },
  };

  const boardRef = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState({
    x: board.viewport?.x ?? 40,
    y: board.viewport?.y ?? 30,
  });
  const [zoom, setZoom] = useState(board.viewport?.zoom ?? 1);
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  panRef.current = pan;
  zoomRef.current = zoom;

  // Estado local 60 FPS durante arraste/redimensionamento + guias magnéticas de alinhamento
  const [liveNodeOverrides, setLiveNodeOverrides] = useState<
    Record<string, Partial<Pick<SamCanvasNode, "x" | "y" | "width" | "height">>>
  >({});
  const [snapGuides, setSnapGuides] = useState<{ x?: number; y?: number }>({});
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const spellcheckConfig = useAppearanceStore(
    (s) => s.config.spellcheck ?? DEFAULT_APPEARANCE.spellcheck
  );
  const glossaryLookup = useMemo(
    () => buildGlossaryLookup(pages, glossaries),
    [pages, glossaries]
  );

  const displayNodes = useMemo(
    () =>
      board.nodes.map((n) =>
        liveNodeOverrides[n.id] ? { ...n, ...liveNodeOverrides[n.id] } : n
      ),
    [board.nodes, liveNodeOverrides]
  );

  // Persiste pan e zoom do quadro com debounce (sem poluir o Ctrl+Z) e garante flush ao trocar de aba
  const viewportInitRef = useRef(true);
  const viewportDirtyRef = useRef(false);
  useEffect(() => {
    if (viewportInitRef.current) {
      viewportInitRef.current = false;
      return;
    }
    viewportDirtyRef.current = true;
    const timer = window.setTimeout(() => {
      viewportDirtyRef.current = false;
      setCanvasViewport(page.id, {
        x: Math.round(pan.x),
        y: Math.round(pan.y),
        zoom,
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [page.id, pan.x, pan.y, setCanvasViewport, zoom]);

  useEffect(() => {
    return () => {
      if (viewportDirtyRef.current) {
        viewportDirtyRef.current = false;
        setCanvasViewport(page.id, {
          x: Math.round(panRef.current.x),
          y: Math.round(panRef.current.y),
          zoom: zoomRef.current,
        });
      }
    };
  }, [page.id, setCanvasViewport]);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editingFocusTarget, setEditingFocusTarget] = useState<"title" | "body">("body");
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [draftConn, setDraftConn] = useState<DraftConnection | null>(null);
  const [tapConnectFrom, setTapConnectFrom] = useState<{
    nodeId: string;
    side: CanvasAnchorSide;
    color: CanvasColorKey;
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  // Popovers da barra de seleção e do dock inferior
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [alignMenuOpen, setAlignMenuOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [mobileBoardMenuOpen, setMobileBoardMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [mobileMultiSelect, setMobileMultiSelect] = useState(false);
  const [clipboardCount, setClipboardCount] = useState<number>(
    () => canvasClipboardCache?.nodes.length ?? 0
  );
  const [textMenuOpen, setTextMenuOpen] = useState(false);
  const [notePickerOpen, setNotePickerOpen] = useState(false);

  // Mantém o contador sincronizado ao alternar entre quadros Canvas
  useEffect(() => {
    setClipboardCount(canvasClipboardCache?.nodes.length ?? 0);
  }, [page.id]);

  // No celular (sem botão do meio), alterna toque com 1 dedo entre Mover e Selecionar área
  const [mobileTouchTool, setMobileTouchTool] = useState<"PAN" | "SELECT">("PAN");

  const imageUploadRef = useRef<HTMLInputElement>(null);
  const pdfUploadRef = useRef<HTMLInputElement>(null);
  const pinchStateRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    startZoom: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const lastTapRef = useRef<{ nodeId: string; time: number } | null>(null);
  const lastEmptyTapRef = useRef<{ time: number; x: number; y: number } | null>(
    null
  );

  const availableNotes = useMemo(
    () =>
      pages.filter(
        (p) =>
          !p.isInTrash &&
          p.kind === "NOTE" &&
          p.id !== page.id &&
          !p.isTemplate
      ),
    [pages, page.id]
  );

  // Converte coordenadas da tela para coordenadas internas do quadro (mundo)
  const screenToWorld = useCallback((clientX: number, clientY: number) => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return { x: clientX, y: clientY };
    return {
      x: (clientX - rect.left - panRef.current.x) / zoomRef.current,
      y: (clientY - rect.top - panRef.current.y) / zoomRef.current,
    };
  }, []);

  // Zoom suave ancorado em um ponto da tela (Ctrl+Scroll ou pinça no celular)
  const applyZoomAtClientPoint = useCallback(
    (nextZoomRaw: number, clientX: number, clientY: number) => {
      const rect = boardRef.current?.getBoundingClientRect();
      if (!rect) return;
      const oldZoom = zoomRef.current;
      const nextZoom = Number(
        Math.max(0.25, Math.min(2.5, nextZoomRaw)).toFixed(3)
      );
      if (nextZoom === oldZoom) return;

      const cursorX = clientX - rect.left;
      const cursorY = clientY - rect.top;
      const worldX = (cursorX - panRef.current.x) / oldZoom;
      const worldY = (cursorY - panRef.current.y) / oldZoom;

      setZoom(nextZoom);
      setPan({
        x: cursorX - worldX * nextZoom,
        y: cursorY - worldY * nextZoom,
      });
    },
    []
  );

  // Listener nativo não-passivo para Ctrl+Scroll dar zoom no Canvas sem dar zoom na página toda do navegador!
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 0.9 : 1.1;
        applyZoomAtClientPoint(zoomRef.current * factor, e.clientX, e.clientY);
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [applyZoomAtClientPoint]);

  const clearCanvasSelection = useCallback(() => {
    setSelectedIds([]);
    setSelectedEdgeId(null);
    setColorPickerOpen(false);
    setAlignMenuOpen(false);
    setMobileMoreOpen(false);
  }, []);

  const handleSelectAllNodes = useCallback(() => {
    setSelectedIds(board.nodes.map((n) => n.id));
    setSelectedEdgeId(null);
    setMobileBoardMenuOpen(false);
    if (board.nodes.length > 0) {
      showToast(
        board.nodes.length > 1
          ? `${board.nodes.length} cartões selecionados`
          : "1 cartão selecionado"
      );
    }
  }, [board.nodes, showToast]);

  const handleCopySelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    const nodesToCopy = board.nodes.filter((n) => selSet.has(n.id));
    if (nodesToCopy.length === 0) return;
    const edgesToCopy = board.edges.filter(
      (ed) => selSet.has(ed.fromNodeId) && selSet.has(ed.toNodeId)
    );
    canvasClipboardCache = {
      nodes: structuredClone(nodesToCopy),
      edges: structuredClone(edgesToCopy),
    };
    setClipboardCount(nodesToCopy.length);
    setMobileMoreOpen(false);
    showToast(
      nodesToCopy.length > 1
        ? `${nodesToCopy.length} cartões copiados`
        : "Cartão copiado"
    );
  }, [board.edges, board.nodes, selectedIds, showToast]);

  const handlePasteClipboard = useCallback(() => {
    if (!canvasClipboardCache?.nodes.length) return;
    const idMap = new Map<string, string>();
    const newIds: string[] = [];
    for (const n of canvasClipboardCache.nodes) {
      const created = addCanvasNode(page.id, {
        type: n.type,
        x: n.x + 32,
        y: n.y + 32,
        width: n.width,
        height: n.height,
        color: n.color,
        title: n.title,
        hasHeader: n.hasHeader,
        fontSize: n.fontSize,
        text: n.text,
        linkedPageId: n.linkedPageId,
        url: n.url,
      });
      idMap.set(n.id, created.id);
      newIds.push(created.id);
    }
    for (const ed of canvasClipboardCache.edges) {
      const nf = idMap.get(ed.fromNodeId);
      const nt = idMap.get(ed.toNodeId);
      if (nf && nt) {
        addCanvasEdge(page.id, nf, nt, ed.color, ed.label, ed.fromSide, ed.toSide);
      }
    }
    // Avança o deslocamento para colagens consecutivas
    canvasClipboardCache = {
      nodes: canvasClipboardCache.nodes.map((n) => ({
        ...n,
        x: n.x + 32,
        y: n.y + 32,
      })),
      edges: canvasClipboardCache.edges,
    };
    setClipboardCount(canvasClipboardCache.nodes.length);
    setSelectedIds(newIds);
    setMobileBoardMenuOpen(false);
    setMobileMoreOpen(false);
    showToast(newIds.length > 1 ? `${newIds.length} cartões colados` : "Cartão colado");
  }, [addCanvasEdge, addCanvasNode, page.id, showToast]);

  const handleClearClipboard = useCallback(() => {
    canvasClipboardCache = null;
    setClipboardCount(0);
    setMobileBoardMenuOpen(false);
  }, []);

  const handleDuplicateByIds = useCallback(() => {
    if (selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    const srcNodes = board.nodes.filter((n) => selSet.has(n.id));
    if (srcNodes.length === 0) return;
    const srcEdges = board.edges.filter(
      (ed) => selSet.has(ed.fromNodeId) && selSet.has(ed.toNodeId)
    );
    const idMap = new Map<string, string>();
    const newIds: string[] = [];
    for (const n of srcNodes) {
      const created = addCanvasNode(page.id, {
        type: n.type,
        x: n.x + 28,
        y: n.y + 28,
        width: n.width,
        height: n.height,
        color: n.color,
        title: n.title,
        hasHeader: n.hasHeader,
        fontSize: n.fontSize,
        text: n.text,
        linkedPageId: n.linkedPageId,
        url: n.url,
      });
      idMap.set(n.id, created.id);
      newIds.push(created.id);
    }
    for (const ed of srcEdges) {
      const nf = idMap.get(ed.fromNodeId);
      const nt = idMap.get(ed.toNodeId);
      if (nf && nt) {
        addCanvasEdge(page.id, nf, nt, ed.color, ed.label, ed.fromSide, ed.toSide);
      }
    }
    setSelectedIds(newIds);
    setMobileMoreOpen(false);
    showToast(
      newIds.length > 1 ? `${newIds.length} cartões duplicados` : "Cartão duplicado"
    );
  }, [addCanvasEdge, addCanvasNode, board.edges, board.nodes, page.id, selectedIds, showToast]);

  // Atalhos de teclado (Delete apaga selecionadas, Esc limpa seleção/edição, Ctrl+A/C/D/V)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        setEditingNodeId(null);
        setTapConnectFrom(null);
        setColorPickerOpen(false);
        setAlignMenuOpen(false);
        setMobileMoreOpen(false);
        setMobileBoardMenuOpen(false);
        setMobileMultiSelect(false);
        setTextMenuOpen(false);
        setNotePickerOpen(false);
        if (!inInput) {
          setSelectedIds([]);
          setSelectedEdgeId(null);
        }
        return;
      }

      if (inInput) return;
      if (document.querySelector('[role="dialog"]')) return;

      const activeEl = document.activeElement as HTMLElement | null;
      const focusInsideOtherPane = Boolean(
        activeEl &&
          activeEl !== document.body &&
          boardRef.current &&
          !boardRef.current.contains(activeEl) &&
          activeEl.closest("main")
      );
      if (focusInsideOtherPane) return;

      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();

      if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.length > 0) {
        e.preventDefault();
        deleteCanvasNodes(page.id, selectedIds);
        clearCanvasSelection();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedEdgeId) {
        e.preventDefault();
        deleteCanvasEdge(page.id, selectedEdgeId);
        setSelectedEdgeId(null);
      } else if (mod && lower === "a") {
        e.preventDefault();
        handleSelectAllNodes();
      } else if (mod && lower === "c" && selectedIds.length > 0) {
        const textSel = window.getSelection()?.toString() ?? "";
        if (textSel.trim().length > 0) return;
        e.preventDefault();
        handleCopySelected();
      } else if (mod && lower === "d" && selectedIds.length > 0) {
        e.preventDefault();
        handleDuplicateByIds();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    clearCanvasSelection,
    deleteCanvasEdge,
    deleteCanvasNodes,
    handleCopySelected,
    handleDuplicateByIds,
    handlePasteClipboard,
    handleSelectAllNodes,
    page.id,
    selectedEdgeId,
    selectedIds,
  ]);

  // Centraliza e amplia o zoom exatamente sobre um conjunto de notas (função "Ampliar na seleção")
  const zoomToNodes = useCallback((nodesToFit: SamCanvasNode[]) => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || nodesToFit.length === 0) return;

    const minX = Math.min(...nodesToFit.map((n) => n.x));
    const minY = Math.min(...nodesToFit.map((n) => n.y));
    const maxX = Math.max(...nodesToFit.map((n) => n.x + n.width));
    const maxY = Math.max(...nodesToFit.map((n) => n.y + n.height));
    const boxW = Math.max(120, maxX - minX);
    const boxH = Math.max(100, maxY - minY);

    const pad = 90;
    const scaleX = (rect.width - pad * 2) / boxW;
    const scaleY = (rect.height - pad * 2) / boxH;
    const nextZoom = Number(
      Math.max(0.3, Math.min(1.6, Math.min(scaleX, scaleY))).toFixed(2)
    );

    const centerX = minX + boxW / 2;
    const centerY = minY + boxH / 2;
    setZoom(nextZoom);
    setPan({
      x: Math.round(rect.width / 2 - centerX * nextZoom),
      y: Math.round(rect.height / 2 - centerY * nextZoom),
    });
  }, []);

  const activeDragCleanupRef = useRef<(() => void) | null>(null);
  const lastResizeTapRef = useRef<{ nodeId: string; ts: number } | null>(null);

  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = null;
    };
  }, []);

  // =========================================================================
  // INTERAÇÃO NO FUNDO DO QUADRO:
  // - Botão do meio (scroll click) -> arrastar/mover o quadro (Pan)
  // - Botão esquerdo + segurar e arrastar -> retângulo de seleção múltipla
  // =========================================================================
  const handleBoardMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-canvas-ui]")) return;

    // Botão do meio (scroll do mouse): move o quadro mesmo se clicar sobre um cartão!
    if (e.button === 1) {
      e.preventDefault();
      e.stopPropagation();
      activeDragCleanupRef.current?.();
      setIsPanning(true);
      const startX = e.clientX - panRef.current.x;
      const startY = e.clientY - panRef.current.y;

      const onMove = (ev: MouseEvent) => {
        setPan({ x: ev.clientX - startX, y: ev.clientY - startY });
      };
      const onUp = () => {
        setIsPanning(false);
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        if (activeDragCleanupRef.current === onUp) {
          activeDragCleanupRef.current = null;
        }
      };
      activeDragCleanupRef.current = onUp;
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      return;
    }

    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-canvas-card]")) return;
    if ((e.target as HTMLElement).closest("[data-canvas-edge]")) return;

    // Clique esquerdo no fundo vazio: fecha menus/edição e inicia área de seleção
    activeDragCleanupRef.current?.();
    setEditingNodeId(null);
    setColorPickerOpen(false);
    setAlignMenuOpen(false);
    setTextMenuOpen(false);
    setNotePickerOpen(false);
    setSelectedEdgeId(null);

    const startWorld = screenToWorld(e.clientX, e.clientY);
    const keepPrevious = e.shiftKey ? [...selectedIds] : [];
    if (!e.shiftKey) setSelectedIds([]);

    let movedEnough = false;
    const onMove = (ev: MouseEvent) => {
      const curWorld = screenToWorld(ev.clientX, ev.clientY);
      if (
        !movedEnough &&
        Math.hypot(curWorld.x - startWorld.x, curWorld.y - startWorld.y) > 4
      ) {
        movedEnough = true;
      }
      if (!movedEnough) return;

      const box: MarqueeBox = {
        startX: startWorld.x,
        startY: startWorld.y,
        curX: curWorld.x,
        curY: curWorld.y,
      };
      setMarquee(box);

      const x1 = Math.min(box.startX, box.curX);
      const y1 = Math.min(box.startY, box.curY);
      const x2 = Math.max(box.startX, box.curX);
      const y2 = Math.max(box.startY, box.curY);

      const hits = board.nodes
        .filter(
          (n) =>
            n.x < x2 &&
            n.x + n.width > x1 &&
            n.y < y2 &&
            n.y + n.height > y1
        )
        .map((n) => n.id);

      setSelectedIds([...new Set([...keepPrevious, ...hits])]);
    };

    const onUp = () => {
      setMarquee(null);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      if (activeDragCleanupRef.current === onUp) {
        activeDragCleanupRef.current = null;
      }
    };
    activeDragCleanupRef.current = onUp;
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  // =========================================================================
  // INTERAÇÃO TOUCH NO CELULAR (Pinça para Zoom + 2 dedos para mover + 1 dedo Mover/Selecionar)
  // =========================================================================
  const singleTouchActionRef = useRef<{
    mode: "PAN" | "SELECT";
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    startWorld: { x: number; y: number };
  } | null>(null);

  const handleBoardTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-canvas-ui]")) return;

    if (e.touches.length === 2) {
      singleTouchActionRef.current = null;
      setMarquee(null);
      const [t1, t2] = [e.touches[0], e.touches[1]];
      pinchStateRef.current = {
        dist: Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1,
        midX: (t1.clientX + t2.clientX) / 2,
        midY: (t1.clientY + t2.clientY) / 2,
        startZoom: zoomRef.current,
        startPanX: panRef.current.x,
        startPanY: panRef.current.y,
      };
      return;
    }

    if (e.touches.length === 1) {
      if ((e.target as HTMLElement).closest("[data-canvas-card]")) return;
      if ((e.target as HTMLElement).closest("[data-canvas-edge]")) return;

      const t = e.touches[0];
      setEditingNodeId(null);
      setTapConnectFrom(null);
      setColorPickerOpen(false);
      setAlignMenuOpen(false);
      setMobileMoreOpen(false);
      setMobileBoardMenuOpen(false);
      setTextMenuOpen(false);
      setNotePickerOpen(false);
      setSelectedEdgeId(null);
      if (mobileTouchTool === "SELECT") {
        setSelectedIds([]);
      }

      singleTouchActionRef.current = {
        mode: mobileTouchTool,
        startClientX: t.clientX,
        startClientY: t.clientY,
        startPanX: panRef.current.x,
        startPanY: panRef.current.y,
        startWorld: screenToWorld(t.clientX, t.clientY),
      };
    }
  };

  const handleBoardTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    // Pinça com 2 dedos (zoom + pan simultâneos)
    if (e.touches.length === 2 && pinchStateRef.current) {
      const [t1, t2] = [e.touches[0], e.touches[1]];
      const rect = boardRef.current?.getBoundingClientRect();
      if (!rect) return;

      const curDist =
        Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1;
      const curMidX = (t1.clientX + t2.clientX) / 2;
      const curMidY = (t1.clientY + t2.clientY) / 2;
      const ps = pinchStateRef.current;

      const nextZoom = Number(
        Math.max(0.25, Math.min(2.5, ps.startZoom * (curDist / ps.dist))).toFixed(3)
      );
      const worldMidX = (ps.midX - rect.left - ps.startPanX) / ps.startZoom;
      const worldMidY = (ps.midY - rect.top - ps.startPanY) / ps.startZoom;

      setZoom(nextZoom);
      setPan({
        x: curMidX - rect.left - worldMidX * nextZoom,
        y: curMidY - rect.top - worldMidY * nextZoom,
      });
      return;
    }

    if (e.touches.length === 1 && singleTouchActionRef.current) {
      const t = e.touches[0];
      const act = singleTouchActionRef.current;
      if (act.mode === "PAN") {
        setPan({
          x: act.startPanX + (t.clientX - act.startClientX),
          y: act.startPanY + (t.clientY - act.startClientY),
        });
      } else {
        const curWorld = screenToWorld(t.clientX, t.clientY);
        const box: MarqueeBox = {
          startX: act.startWorld.x,
          startY: act.startWorld.y,
          curX: curWorld.x,
          curY: curWorld.y,
        };
        setMarquee(box);
        const x1 = Math.min(box.startX, box.curX);
        const y1 = Math.min(box.startY, box.curY);
        const x2 = Math.max(box.startX, box.curX);
        const y2 = Math.max(box.startY, box.curY);
        const hits = board.nodes
          .filter(
            (n) =>
              n.x < x2 &&
              n.x + n.width > x1 &&
              n.y < y2 &&
              n.y + n.height > y1
          )
          .map((n) => n.id);
        setSelectedIds(hits);
      }
    }
  };

  const handleBoardTouchEnd = () => {
    if (pinchStateRef.current) {
      pinchStateRef.current = null;
    }
    if (singleTouchActionRef.current) {
      const act = singleTouchActionRef.current;
      const movedDist = Math.hypot(
        panRef.current.x - act.startPanX,
        panRef.current.y - act.startPanY
      );
      if (!marquee && movedDist < 8) {
        // Duplo toque em área vazia no celular cria caixa de texto simples automaticamente!
        const now = Date.now();
        const prev = lastEmptyTapRef.current;
        if (
          prev &&
          now - prev.time < 340 &&
          Math.hypot(act.startClientX - prev.x, act.startClientY - prev.y) < 42
        ) {
          lastEmptyTapRef.current = null;
          createTextCardAt(false, act.startWorld.x - 110, act.startWorld.y - 38);
        } else {
          lastEmptyTapRef.current = {
            time: now,
            x: act.startClientX,
            y: act.startClientY,
          };
          if (act.mode === "PAN") {
            setSelectedIds((cur) => (cur.length > 0 ? [] : cur));
          }
        }
      }
      singleTouchActionRef.current = null;
      setMarquee(null);
    }
  };

  // Helper compartilhado para arrastar um conjunto de nós selecionados (usado no desktop e na alça "Mover" mobile)
  const beginDraggingSelection = (
    activeSelection: string[],
    startClientX: number,
    startClientY: number,
    minThreshold = 2.5
  ) => {
    activeDragCleanupRef.current?.();
    const idsToMove = new Set<string>(activeSelection);
    for (const id of activeSelection) {
      const n = board.nodes.find((x) => x.id === id);
      if (n && n.type === "GROUP_CARD") {
        board.nodes.forEach((other) => {
          if (
            other.id !== n.id &&
            other.x >= n.x - 10 &&
            other.y >= n.y - 10 &&
            other.x + other.width <= n.x + n.width + 10 &&
            other.y + other.height <= n.y + n.height + 10
          ) {
            idsToMove.add(other.id);
          }
        });
      }
    }

    const initialPositions = board.nodes
      .filter((n) => idsToMove.has(n.id))
      .map((n) => ({
        id: n.id,
        x: n.x,
        y: n.y,
        width: n.width,
        height: n.height,
      }));
    const otherNodes = board.nodes.filter((n) => !idsToMove.has(n.id));

    let hasMoved = minThreshold <= 0;
    let latestPositions = initialPositions.map((p) => ({ id: p.id, x: p.x, y: p.y }));

    const onMove = (ev: PointerEvent) => {
      if (pinchStateRef.current) return;
      let dx = (ev.clientX - startClientX) / zoomRef.current;
      let dy = (ev.clientY - startClientY) / zoomRef.current;
      if (!hasMoved && Math.hypot(dx, dy) > minThreshold) {
        hasMoved = true;
      }
      if (!hasMoved) return;

      // Guias magnéticas de alinhamento (segure Alt para ignorar o snap)
      let guideX: number | undefined;
      let guideY: number | undefined;
      if (!ev.altKey && initialPositions.length > 0 && otherNodes.length > 0) {
        const minX = Math.min(...initialPositions.map((p) => p.x)) + dx;
        const maxX = Math.max(...initialPositions.map((p) => p.x + p.width)) + dx;
        const midX = (minX + maxX) / 2;
        const minY = Math.min(...initialPositions.map((p) => p.y)) + dy;
        const maxY = Math.max(...initialPositions.map((p) => p.y + p.height)) + dy;
        const midY = (minY + maxY) / 2;

        const SNAP_TOL = 6;
        let bestDx = SNAP_TOL + 1;
        let bestDy = SNAP_TOL + 1;

        for (const o of otherNodes) {
          const oXs = [o.x, o.x + o.width / 2, o.x + o.width];
          const myXs = [minX, midX, maxX];
          for (const ox of oXs) {
            for (const mx of myXs) {
              const diff = ox - mx;
              if (Math.abs(diff) < Math.abs(bestDx)) {
                bestDx = diff;
                guideX = ox;
              }
            }
          }
          const oYs = [o.y, o.y + o.height / 2, o.y + o.height];
          const myYs = [minY, midY, maxY];
          for (const oy of oYs) {
            for (const my of myYs) {
              const diff = oy - my;
              if (Math.abs(diff) < Math.abs(bestDy)) {
                bestDy = diff;
                guideY = oy;
              }
            }
          }
        }
        if (Math.abs(bestDx) <= SNAP_TOL) dx += bestDx;
        else guideX = undefined;
        if (Math.abs(bestDy) <= SNAP_TOL) dy += bestDy;
        else guideY = undefined;
      }

      latestPositions = initialPositions.map((p) => ({
        id: p.id,
        x: Math.round(p.x + dx),
        y: Math.round(p.y + dy),
      }));

      const overrides: Record<string, Partial<Pick<SamCanvasNode, "x" | "y" | "width" | "height">>> = {};
      for (const pos of latestPositions) {
        overrides[pos.id] = { x: pos.x, y: pos.y };
      }
      setLiveNodeOverrides(overrides);
      setSnapGuides({ x: guideX, y: guideY });
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (activeDragCleanupRef.current === onUp) {
        activeDragCleanupRef.current = null;
      }
      setLiveNodeOverrides({});
      setSnapGuides({});
      if (hasMoved) {
        const changed = latestPositions.some((pos) => {
          const init = initialPositions.find((p) => p.id === pos.id);
          return init && (init.x !== pos.x || init.y !== pos.y);
        });
        if (changed) {
          updateCanvasNodesBatch(
            page.id,
            latestPositions.map((p) => ({
              id: p.id,
              patch: { x: p.x, y: p.y },
            }))
          );
        }
      }
    };
    activeDragCleanupRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  // =========================================================================
  // MOVER CARTÃO (OU MÚLTIPLOS CARTÕES SELECIONADOS / CONTEÚDO DE UM GRUPO)
  // No PC: 1 clique + arrastar no cartão move; 2 cliques edita.
  // No Celular: 1 toque seleciona e exibe o botão "Mover" dedicado (evita mover sem querer); 2 toques edita.
  // =========================================================================
  const startDragNodes = (
    clickedNode: SamCanvasNode,
    e: React.PointerEvent<HTMLElement>
  ) => {
    // Botão do meio sempre move o quadro inteiro (sobe para handleBoardMouseDown)
    if (e.button === 1) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (editingNodeId === clickedNode.id) return;

    e.stopPropagation();

    // Se o usuário tocou em um ponto de extremidade no celular e agora tocou na nota de destino, cria a seta!
    if (tapConnectFrom) {
      if (tapConnectFrom.nodeId !== clickedNode.id && clickedNode.type !== "GROUP_CARD") {
        const pt = screenToWorld(e.clientX, e.clientY);
        const targetSide = closestSideToPoint(clickedNode, pt);
        addCanvasEdge(
          page.id,
          tapConnectFrom.nodeId,
          clickedNode.id,
          tapConnectFrom.color,
          "",
          tapConnectFrom.side,
          targetSide
        );
      }
      setTapConnectFrom(null);
      return;
    }

    // Duplo toque rápido no celular entra em edição do cartão de texto
    if (e.pointerType === "touch") {
      const now = Date.now();
      if (
        lastTapRef.current &&
        lastTapRef.current.nodeId === clickedNode.id &&
        now - lastTapRef.current.time < 340
      ) {
        lastTapRef.current = null;
        if (clickedNode.type === "TEXT_CARD" || clickedNode.type === "GROUP_CARD") {
          setEditingNodeId(clickedNode.id);
          setEditingFocusTarget(clickedNode.type === "GROUP_CARD" ? "title" : "body");
          return;
        }
        if (clickedNode.linkedPageId) {
          openPageInTab(clickedNode.linkedPageId, { inNewTab: true });
          return;
        }
      } else {
        lastTapRef.current = { nodeId: clickedNode.id, time: now };
      }
    }

    setEditingNodeId(null);
    setTextMenuOpen(false);
    setNotePickerOpen(false);
    setColorPickerOpen(false);
    setAlignMenuOpen(false);
    setMobileMoreOpen(false);
    setMobileBoardMenuOpen(false);
    setSelectedEdgeId(null);

    // Atualiza seleção (Shift/Ctrl ou modo "Vários" no celular alterna; clicar em um já selecionado mantém o grupo)
    let activeSelection = selectedIds;
    if (e.shiftKey || e.ctrlKey || e.metaKey || (e.pointerType === "touch" && mobileMultiSelect)) {
      activeSelection = selectedIds.includes(clickedNode.id)
        ? selectedIds.filter((id) => id !== clickedNode.id)
        : [...selectedIds, clickedNode.id];
      setSelectedIds(activeSelection);
    } else if (!selectedIds.includes(clickedNode.id)) {
      activeSelection = [clickedNode.id];
      setSelectedIds(activeSelection);
    }

    // No celular/touch, tocar na nota apenas seleciona e mostra o botão "Mover" dedicado (arraste explícito)
    if (e.pointerType === "touch") {
      return;
    }

    beginDraggingSelection(activeSelection, e.clientX, e.clientY, 2.5);
  };

  // Arraste direto pelo botão "Mover" (mobile) — funciona para 1 nota ou várias selecionadas!
  const startMobileMoveHandle = (
    nodeIdsToMove: string[],
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setColorPickerOpen(false);
    setAlignMenuOpen(false);
    beginDraggingSelection(nodeIdsToMove, e.clientX, e.clientY, 0);
  };

  // =========================================================================
  // ARRASTAR PONTO DA EXTREMIDADE PARA CONECTAR COM SETA A OUTRA NOTA
  // =========================================================================
  const startDragConnection = (
    fromNode: SamCanvasNode,
    fromSide: CanvasAnchorSide,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    e.preventDefault();
    activeDragCleanupRef.current?.();
    const startPoint = getAnchorPoint(fromNode, fromSide);

    let latest: DraftConnection = {
      fromNodeId: fromNode.id,
      fromSide,
      startPoint,
      currentPoint: startPoint,
      hoverTargetId: null,
      hoverTargetSide: null,
    };
    setDraftConn(latest);

    const onMove = (ev: PointerEvent) => {
      const pt = screenToWorld(ev.clientX, ev.clientY);
      // Detecta se o cursor/dedo está sobre outra nota (com tolerância de 16px na borda)
      const hitNode = [...board.nodes]
        .reverse()
        .find(
          (n) =>
            n.id !== fromNode.id &&
            n.type !== "GROUP_CARD" &&
            pt.x >= n.x - 16 &&
            pt.x <= n.x + n.width + 16 &&
            pt.y >= n.y - 16 &&
            pt.y <= n.y + n.height + 16
        );

      latest = {
        ...latest,
        currentPoint: pt,
        hoverTargetId: hitNode?.id ?? null,
        hoverTargetSide: hitNode ? closestSideToPoint(hitNode, pt) : null,
      };
      setDraftConn(latest);
    };

    const onUp = () => {
      const dragDist = Math.hypot(
        latest.currentPoint.x - latest.startPoint.x,
        latest.currentPoint.y - latest.startPoint.y
      );
      if (latest.hoverTargetId) {
        addCanvasEdge(
          page.id,
          latest.fromNodeId,
          latest.hoverTargetId,
          fromNode.color === "default" ? "default" : fromNode.color,
          "",
          latest.fromSide,
          latest.hoverTargetSide ?? undefined
        );
        setTapConnectFrom(null);
      } else if (dragDist < 12) {
        // Se apenas tocou no ponto (ótimo no celular!), permite tocar na nota de destino para conectar
        setTapConnectFrom({
          nodeId: fromNode.id,
          side: fromSide,
          color: fromNode.color === "default" ? "default" : fromNode.color,
        });
      }
      setDraftConn(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (activeDragCleanupRef.current === onUp) {
        activeDragCleanupRef.current = null;
      }
    };

    activeDragCleanupRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const getNodeMinSize = (node: SamCanvasNode, hasHeader: boolean) => {
    if (node.type === "TEXT_CARD") {
      const fs = node.fontSize ?? 13;
      const linePx = Math.ceil(fs * 1.55);
      const headerH = hasHeader ? 31 : 0;
      return {
        minW: Math.max(48, Math.round(fs * 2.2) + 20),
        minH: Math.max(32, linePx + 14 + headerH),
      };
    }
    if (node.type === "GROUP_CARD") {
      return { minW: 140, minH: 80 };
    }
    return { minW: 120, minH: 64 };
  };

  const autoFitTextCard = (node: SamCanvasNode, hasHeader: boolean) => {
    if (typeof document === "undefined" || node.type !== "TEXT_CARD") return;
    const fs = node.fontSize ?? 13;
    const { minW, minH } = getNodeMinSize(node, hasHeader);
    const headerH = hasHeader ? 31 : 0;
    const rawText = (node.text ?? "").replace(/\r\n/g, "\n");
    const isEmpty = !rawText.trim();
    const lines = isEmpty ? ["Duplo clique para escrever..."] : rawText.split("\n");
    const cleanLines = lines.map((line) => {
      const isBullet = /^\s*[-•*]\s+/.test(line);
      const stripped = (isBullet ? `• ${line.replace(/^\s*[-•*]\s+/, "")}` : line)
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\*([^*]+)\*/g, "$1")
        .replace(/_([^_]+)_/g, "$1");
      return stripped;
    });

    const boardStyle = boardRef.current ? window.getComputedStyle(boardRef.current) : null;
    const fontFamily = boardStyle?.fontFamily || "sans-serif";
    const horizPad = 20; // px-2.5 (10px * 2)
    const vertPad = 12; // py-1.5 (6px * 2)
    const borderBuf = 4; // bordas + folga mínima anti-scrollbar
    const maxAutoW = 520;

    const probe = document.createElement("div");
    probe.style.position = "fixed";
    probe.style.left = "-99999px";
    probe.style.top = "0";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    probe.style.boxSizing = "border-box";
    probe.style.fontFamily = fontFamily;
    probe.style.fontSize = `${fs}px`;
    probe.style.lineHeight = "1.625";

    let targetW = minW;
    let targetH = minH;

    document.body.appendChild(probe);
    try {
      // 1. Mede a largura natural da linha mais longa (sem quebrar)
      probe.style.whiteSpace = "pre";
      probe.style.width = "auto";
      let maxLineW = 0;
      for (const ln of cleanLines) {
        probe.textContent = ln || " ";
        maxLineW = Math.max(maxLineW, probe.getBoundingClientRect().width);
      }
      if (hasHeader && (node.title ?? "").trim()) {
        probe.style.fontSize = "12px";
        probe.style.fontWeight = "600";
        probe.textContent = node.title!.trim();
        maxLineW = Math.max(maxLineW, probe.getBoundingClientRect().width + 6);
        probe.style.fontSize = `${fs}px`;
        probe.style.fontWeight = "400";
      }

      targetW = Math.min(
        maxAutoW,
        Math.max(minW, Math.ceil(maxLineW + horizPad + borderBuf + 4))
      );

      // 2. Mede a altura real (com quebra de linha) na largura escolhida
      probe.style.width = `${Math.max(20, targetW - horizPad - borderBuf)}px`;
      probe.style.whiteSpace = "pre-wrap";
      probe.style.wordBreak = "break-word";
      probe.style.display = "flex";
      probe.style.flexDirection = "column";
      probe.style.gap = "4px";
      probe.textContent = "";
      for (const ln of cleanLines) {
        const lineEl = document.createElement("div");
        lineEl.style.minHeight = `${Math.ceil(fs * 1.5)}px`;
        lineEl.textContent = ln || " ";
        probe.appendChild(lineEl);
      }
      const bodyH = probe.scrollHeight;
      targetH = Math.max(minH, Math.ceil(bodyH + vertPad + headerH + borderBuf));
    } finally {
      probe.remove();
    }

    updateCanvasNode(page.id, node.id, {
      width: targetW,
      height: targetH,
    });
  };

  const startResizeNode = (
    node: SamCanvasNode,
    e: React.PointerEvent<HTMLDivElement>,
    hasHeader = true
  ) => {
    e.stopPropagation();
    e.preventDefault();
    activeDragCleanupRef.current?.();
    const { minW, minH } = getNodeMinSize(node, hasHeader);
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = node.width;
    const origH = node.height;
    let nextW = origW;
    let nextH = origH;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const dw = (ev.clientX - startX) / zoomRef.current;
      const dh = (ev.clientY - startY) / zoomRef.current;
      if (Math.abs(ev.clientX - startX) >= 4 || Math.abs(ev.clientY - startY) >= 4) {
        moved = true;
      }
      nextW = Math.max(minW, Math.round(origW + dw));
      nextH = Math.max(minH, Math.round(origH + dh));
      setLiveNodeOverrides({ [node.id]: { width: nextW, height: nextH } });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (activeDragCleanupRef.current === onUp) {
        activeDragCleanupRef.current = null;
      }
      setLiveNodeOverrides({});
      if (!moved && node.type === "TEXT_CARD") {
        const now = Date.now();
        if (
          lastResizeTapRef.current?.nodeId === node.id &&
          now - lastResizeTapRef.current.ts < 340
        ) {
          lastResizeTapRef.current = null;
          autoFitTextCard(node, hasHeader);
          return;
        }
        lastResizeTapRef.current = { nodeId: node.id, ts: now };
        return;
      }
      if (nextW !== origW || nextH !== origH) {
        updateCanvasNode(page.id, node.id, {
          width: nextW,
          height: nextH,
        });
      }
    };
    activeDragCleanupRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  // =========================================================================
  // AÇÕES DA BARRA DE SELEÇÃO (Apagar, Cor, Ampliar, Grupo, Alinhar, Duplicar, Camadas)
  // =========================================================================
  const selectedNodes = useMemo(
    () => displayNodes.filter((n) => selectedIds.includes(n.id)),
    [displayNodes, selectedIds]
  );

  const handleDuplicateSelected = handleDuplicateByIds;

  const nodeHasTextHeader = (node: SamCanvasNode) =>
    node.type === "TEXT_CARD"
      ? node.hasHeader !== undefined
        ? node.hasHeader
        : Boolean(node.title && node.title.trim())
      : node.type !== "GROUP_CARD";

  const handleChangeZOrder = (direction: "FRONT" | "BACK") => {
    if (selectedNodes.length === 0) return;
    const allZ = board.nodes.map((n) => n.zIndex ?? 0);
    const maxZ = allZ.length > 0 ? Math.max(...allZ) : 0;
    const minZ = allZ.length > 0 ? Math.min(...allZ) : 0;
    updateCanvasNodesBatch(
      page.id,
      selectedNodes.map((n, idx) => ({
        id: n.id,
        patch: {
          zIndex: direction === "FRONT" ? maxZ + 1 + idx : minZ - 1 - idx,
        },
      }))
    );
  };

  const selectionBounds = useMemo(() => {
    if (selectedNodes.length === 0) return null;
    const minX = Math.min(...selectedNodes.map((n) => n.x));
    const minY = Math.min(...selectedNodes.map((n) => n.y));
    const maxX = Math.max(...selectedNodes.map((n) => n.x + n.width));
    const maxY = Math.max(...selectedNodes.map((n) => n.y + n.height));
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }, [selectedNodes]);

  const handleCreateGroupFromSelection = () => {
    if (!selectionBounds || selectedNodes.length === 0) return;
    const padX = 28;
    const padTop = 44;
    const padBottom = 28;
    const groupNode = addCanvasNode(page.id, {
      type: "GROUP_CARD",
      x: Math.round(selectionBounds.x - padX),
      y: Math.round(selectionBounds.y - padTop),
      width: Math.round(selectionBounds.width + padX * 2),
      height: Math.round(selectionBounds.height + padTop + padBottom),
      title: "Grupo",
      color: selectedNodes[0]?.color ?? "default",
    });
    setSelectedIds([groupNode.id]);
    setEditingNodeId(groupNode.id);
    setEditingFocusTarget("title");
  };

  const handleAlignSelected = (
    mode:
      | "LEFT"
      | "CENTER_X"
      | "RIGHT"
      | "TOP"
      | "CENTER_Y"
      | "BOTTOM"
      | "DIST_X"
      | "DIST_Y"
  ) => {
    if (selectedNodes.length < 2 || !selectionBounds) return;
    let updates: Array<{ id: string; patch: Partial<SamCanvasNode> }> = [];

    if (mode === "LEFT") {
      updates = selectedNodes.map((n) => ({ id: n.id, patch: { x: selectionBounds.x } }));
    } else if (mode === "RIGHT") {
      const right = selectionBounds.x + selectionBounds.width;
      updates = selectedNodes.map((n) => ({
        id: n.id,
        patch: { x: Math.round(right - n.width) },
      }));
    } else if (mode === "CENTER_X") {
      const mid = selectionBounds.x + selectionBounds.width / 2;
      updates = selectedNodes.map((n) => ({
        id: n.id,
        patch: { x: Math.round(mid - n.width / 2) },
      }));
    } else if (mode === "TOP") {
      updates = selectedNodes.map((n) => ({ id: n.id, patch: { y: selectionBounds.y } }));
    } else if (mode === "BOTTOM") {
      const bottom = selectionBounds.y + selectionBounds.height;
      updates = selectedNodes.map((n) => ({
        id: n.id,
        patch: { y: Math.round(bottom - n.height) },
      }));
    } else if (mode === "CENTER_Y") {
      const mid = selectionBounds.y + selectionBounds.height / 2;
      updates = selectedNodes.map((n) => ({
        id: n.id,
        patch: { y: Math.round(mid - n.height / 2) },
      }));
    } else if (mode === "DIST_X" && selectedNodes.length >= 3) {
      const sorted = [...selectedNodes].sort((a, b) => a.x - b.x);
      const totalW = sorted.reduce((acc, n) => acc + n.width, 0);
      const firstX = sorted[0].x;
      const lastRight = sorted[sorted.length - 1].x + sorted[sorted.length - 1].width;
      const gap = Math.max(16, (lastRight - firstX - totalW) / (sorted.length - 1));
      let cursor = firstX;
      updates = sorted.map((n) => {
        const u = { id: n.id, patch: { x: Math.round(cursor) } };
        cursor += n.width + gap;
        return u;
      });
    } else if (mode === "DIST_Y" && selectedNodes.length >= 3) {
      const sorted = [...selectedNodes].sort((a, b) => a.y - b.y);
      const totalH = sorted.reduce((acc, n) => acc + n.height, 0);
      const firstY = sorted[0].y;
      const lastBottom = sorted[sorted.length - 1].y + sorted[sorted.length - 1].height;
      const gap = Math.max(16, (lastBottom - firstY - totalH) / (sorted.length - 1));
      let cursor = firstY;
      updates = sorted.map((n) => {
        const u = { id: n.id, patch: { y: Math.round(cursor) } };
        cursor += n.height + gap;
        return u;
      });
    }

    if (updates.length > 0) {
      updateCanvasNodesBatch(page.id, updates);
    }
    setAlignMenuOpen(false);
  };

  // Posição central visível do viewport para criar novos cartões bem na frente do usuário
  const getViewportCenterWorld = () => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return { x: 140, y: 120 };
    return {
      x: Math.round((rect.width / 2 - panRef.current.x) / zoomRef.current - 125),
      y: Math.round((rect.height / 2 - panRef.current.y) / zoomRef.current - 75),
    };
  };

  const createTextCardAt = (
    withTitle: boolean,
    worldX: number,
    worldY: number
  ) => {
    const created = addCanvasNode(page.id, {
      type: "TEXT_CARD",
      x: Math.round(worldX),
      y: Math.round(worldY),
      width: 220,
      height: withTitle ? 112 : 76,
      color: "default",
      hasHeader: withTitle,
      title: "",
      text: "",
    });
    setTextMenuOpen(false);
    setSelectedIds([created.id]);
    setEditingNodeId(created.id);
    setEditingFocusTarget(withTitle ? "title" : "body");
  };

  const createTextCard = (withTitle: boolean) => {
    const center = getViewportCenterWorld();
    const jitter = (board.nodes.length % 5) * 18;
    createTextCardAt(withTitle, center.x + jitter, center.y + jitter);
  };

  const handleAdjustSelectedFontSize = (delta: number) => {
    const targets = selectedNodes.filter(
      (n) => n.type === "TEXT_CARD" || n.type === "GROUP_CARD"
    );
    if (targets.length === 0) return;
    updateCanvasNodesBatch(
      page.id,
      targets.map((n) => ({
        id: n.id,
        patch: {
          fontSize: Math.max(10, Math.min(36, (n.fontSize ?? 13) + delta)),
        },
      }))
    );
  };

  const selectedHasResizableText = selectedNodes.some(
    (n) => n.type === "TEXT_CARD" || n.type === "GROUP_CARD"
  );
  const currentSelectedFontSize =
    selectedNodes.find((n) => n.type === "TEXT_CARD" || n.type === "GROUP_CARD")
      ?.fontSize ?? 13;

  // Duplo clique em área vazia do Canvas cria caixa de texto simples naquela posição!
  const handleBoardDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-canvas-card]")) return;
    if ((e.target as HTMLElement).closest("[data-canvas-ui]")) return;
    if ((e.target as HTMLElement).closest("[data-canvas-edge]")) return;
    const pt = screenToWorld(e.clientX, e.clientY);
    createTextCardAt(false, pt.x - 110, pt.y - 38);
  };

  const uploadFilesAsCanvasCards = async (
    files: File[],
    worldPos?: { x: number; y: number }
  ) => {
    if (files.length === 0) return;
    const base = worldPos ?? getViewportCenterWorld();
    let offset = 0;
    for (const file of files) {
      const isPdf =
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf");
      const cardType: "IMAGE_CARD" | "PDF_CARD" = isPdf
        ? "PDF_CARD"
        : "IMAGE_CARD";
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
      const created = addCanvasNode(page.id, {
        type: cardType,
        x: Math.round(base.x + offset),
        y: Math.round(base.y + offset),
        title: uploaded.fileName,
        url: uploaded.url,
        color: cardType === "PDF_CARD" ? "rose" : "emerald",
      });
      if (isPdf) {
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
          .catch(() => {});
      }
      offset += 24;
    }
  };

  const handleFileUploadCard = async (
    e: React.ChangeEvent<HTMLInputElement>,
    cardType: "IMAGE_CARD" | "PDF_CARD"
  ) => {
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
    const center = getViewportCenterWorld();
    const created = addCanvasNode(page.id, {
      type: cardType,
      x: center.x,
      y: center.y,
      title: uploaded.fileName,
      url: uploaded.url,
      color: cardType === "PDF_CARD" ? "rose" : "emerald",
    });
    if (
      cardType === "PDF_CARD" ||
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf")
    ) {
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
        .catch(() => {});
    }
  };

  // Colar imagem da área de transferência (Ctrl+V) direto no Quadro Canvas
  const uploadFilesAsCanvasCardsRef = useRef(uploadFilesAsCanvasCards);
  uploadFilesAsCanvasCardsRef.current = uploadFilesAsCanvasCards;

  const handlePasteClipboardRef = useRef(handlePasteClipboard);
  handlePasteClipboardRef.current = handlePasteClipboard;

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (inInput) return;
      if (document.querySelector('[role="dialog"]')) return;
      const activeEl = document.activeElement as HTMLElement | null;
      const focusInsideOtherPane = Boolean(
        activeEl &&
          activeEl !== document.body &&
          boardRef.current &&
          !boardRef.current.contains(activeEl) &&
          activeEl.closest("main")
      );
      if (focusInsideOtherPane) return;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length > 0) {
        e.preventDefault();
        void uploadFilesAsCanvasCardsRef.current(files);
        return;
      }
      if (canvasClipboardCache?.nodes.length) {
        e.preventDefault();
        handlePasteClipboardRef.current();
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  // Grupos sempre renderizam atrás das notas; dentro de cada faixa respeita zIndex
  const orderedNodes = useMemo(() => {
    const groups = displayNodes
      .filter((n) => n.type === "GROUP_CARD")
      .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
    const regular = displayNodes
      .filter((n) => n.type !== "GROUP_CARD")
      .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
    return [...groups, ...regular];
  }, [displayNodes]);

  const marqueeRect = marquee
    ? {
        left: Math.min(marquee.startX, marquee.curX),
        top: Math.min(marquee.startY, marquee.curY),
        width: Math.abs(marquee.curX - marquee.startX),
        height: Math.abs(marquee.curY - marquee.startY),
      }
    : null;

  return (
    <div
      ref={boardRef}
      onMouseDown={handleBoardMouseDown}
      onDoubleClick={handleBoardDoubleClick}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
          if (!isFileDragOver) setIsFileDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsFileDragOver(false);
        }
      }}
      onDrop={(e) => {
        setIsFileDragOver(false);
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (files.length === 0) return;
        e.preventDefault();
        const pt = screenToWorld(e.clientX, e.clientY);
        void uploadFilesAsCanvasCards(files, { x: pt.x - 130, y: pt.y - 80 });
      }}
      onAuxClick={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      onTouchStart={handleBoardTouchStart}
      onTouchMove={handleBoardTouchMove}
      onTouchEnd={handleBoardTouchEnd}
      style={{
        backgroundImage:
          "radial-gradient(hsl(var(--sam-border-strong) / 0.55) 1px, transparent 1px)",
        backgroundSize: `${22 * zoom}px ${22 * zoom}px`,
        backgroundPosition: `${pan.x}px ${pan.y}px`,
      }}
      className={cn(
        "relative w-full h-full min-h-[calc(100dvh-6rem)] overflow-hidden bg-sam-canvas select-none touch-none",
        isPanning ? "cursor-grabbing" : "cursor-default"
      )}
    >
      {isFileDragOver && (
        <div className="pointer-events-none absolute inset-4 z-50 rounded-sam-xl border-2 border-dashed border-sam-accent bg-sam-accent-soft/25 flex items-center justify-center">
          <div className="px-5 py-3 rounded-sam-lg bg-sam-elevated border border-sam-accent shadow-sam-float text-sm font-medium text-sam-accent">
            Solte imagens ou PDFs para criar cartões neste quadro
          </div>
        </div>
      )}
      {/* Cabeçalho Flutuante Minimalista */}
      <div
        data-canvas-ui
        className="absolute top-3 left-3 z-20 flex items-center gap-2 px-3 py-1.5 rounded-sam-lg bg-sam-elevated/90 backdrop-blur-md border border-sam-border shadow-xs max-w-[40vw] sm:max-w-xs"
      >
        <input
          type="text"
          value={page.title}
          onChange={(e) => updatePage(page.id, { title: e.target.value })}
          className="bg-transparent font-serif font-semibold text-sm text-sam-ink-primary focus:outline-none w-full min-w-0"
          placeholder="Nome do Quadro..."
        />
      </div>

      {/* Controles de Zoom + Alternador Mobile (Mover vs Selecionar Área) */}
      <div
        data-canvas-ui
        className={cn(
          "absolute top-3 right-3 flex items-center gap-1 px-2 py-1 rounded-sam-lg bg-sam-elevated/90 backdrop-blur-md border border-sam-border shadow-xs text-xs",
          mobileBoardMenuOpen ? "z-40" : "z-20"
        )}
      >
        {/* Alternador de toque com 1 dedo para celular/tablet (Mover quadro vs Selecionar área) */}
        <div className="flex md:hidden items-center bg-sam-surface border border-sam-border rounded-sam-sm p-0.5 mr-1">
          <button
            type="button"
            onClick={() => setMobileTouchTool("PAN")}
            className={cn(
              "px-1.5 py-1 rounded-xs transition-colors flex items-center gap-1 text-[10px] font-medium",
              mobileTouchTool === "PAN"
                ? "bg-sam-accent text-sam-accent-fg"
                : "text-sam-ink-muted"
            )}
            title="Arrastar quadro com 1 dedo"
          >
            <Hand className="w-3 h-3" />
            <span className="hidden sm:inline">Quadro</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTouchTool("SELECT")}
            className={cn(
              "px-1.5 py-1 rounded-xs transition-colors flex items-center gap-1 text-[10px] font-medium",
              mobileTouchTool === "SELECT"
                ? "bg-sam-accent text-sam-accent-fg"
                : "text-sam-ink-muted"
            )}
            title="Arrastar para selecionar várias notas"
          >
            <MousePointer2 className="w-3 h-3" />
            <span className="hidden sm:inline">Área</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() =>
            setZoom((z) => Math.max(0.25, Number((z - 0.1).toFixed(2))))
          }
          className="p-1 rounded hover:bg-sam-subtle text-sam-ink-secondary"
          title="Diminuir zoom (Ctrl + Scroll)"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono text-[11px] w-10 text-center text-sam-ink-primary">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() =>
            setZoom((z) => Math.min(2.5, Number((z + 0.1).toFixed(2))))
          }
          className="p-1 rounded hover:bg-sam-subtle text-sam-ink-secondary"
          title="Aumentar zoom (Ctrl + Scroll)"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (board.nodes.length > 0) {
              zoomToNodes(board.nodes);
            } else {
              setPan({ x: 40, y: 30 });
              setZoom(1);
            }
          }}
          className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
          title="Enquadrar tudo"
        >
          <LocateFixed className="w-3.5 h-3.5" />
        </button>

        {/* Menu rápido do quadro (Exportar PNG/SVG, Compartilhar, e atalhos mobile) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setTextMenuOpen(false);
              setNotePickerOpen(false);
              setMobileMoreOpen(false);
              setMobileBoardMenuOpen((v) => !v);
            }}
            className={cn(
              "p-1 rounded hover:bg-sam-subtle",
              mobileBoardMenuOpen || mobileMultiSelect
                ? "text-sam-accent bg-sam-accent-soft"
                : "text-sam-ink-muted"
            )}
            title="Opções do quadro (Exportar PNG/SVG, Compartilhar)"
            aria-label="Opções do quadro"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>

          {mobileBoardMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setMobileBoardMenuOpen(false)}
              />
              <div className="absolute right-0 top-9 z-40 w-56 rounded-sam-lg bg-sam-elevated border border-sam-border shadow-sam-float p-1.5 space-y-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMobileBoardMenuOpen(false);
                    setShareOpen(true);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-primary"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0 text-sam-accent" />
                  <span>Compartilhar link público</span>
                </button>
                <button
                  type="button"
                  disabled={exportingPng}
                  onClick={async () => {
                    setMobileBoardMenuOpen(false);
                    setExportingPng(true);
                    try {
                      const isDark =
                        typeof document !== "undefined" &&
                        document.documentElement.classList.contains("dark");
                      await downloadCanvasAsPng({
                        title: page.title || "Canvas",
                        board,
                        isDark,
                      });
                      showToast("Quadro exportado em PNG!");
                    } catch {
                      showToast("Não foi possível exportar PNG.");
                    } finally {
                      setExportingPng(false);
                    }
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-primary disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 shrink-0 text-sam-ink-muted" />
                  <span>Exportar imagem (PNG)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileBoardMenuOpen(false);
                    const isDark =
                      typeof document !== "undefined" &&
                      document.documentElement.classList.contains("dark");
                    downloadCanvasAsSvg({
                      title: page.title || "Canvas",
                      board,
                      isDark,
                    });
                    showToast("Quadro exportado em SVG!");
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-primary"
                >
                  <Download className="w-3.5 h-3.5 shrink-0 text-sam-ink-muted" />
                  <span>Exportar vetor (SVG)</span>
                </button>

                <div className="h-px bg-sam-border my-1" />

                <button
                  type="button"
                  onClick={() => {
                    setMobileMultiSelect((v) => !v);
                    setMobileBoardMenuOpen(false);
                  }}
                  className={cn(
                    "w-full text-left px-2.5 py-2 rounded-sam-sm flex items-center gap-2 transition-colors md:hidden",
                    mobileMultiSelect
                      ? "bg-sam-accent-soft text-sam-accent font-medium"
                      : "hover:bg-sam-subtle text-sam-ink-primary"
                  )}
                >
                  <MousePointer2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {mobileMultiSelect
                      ? "Sair de selecionar vários"
                      : "Selecionar vários (toque)"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={board.nodes.length === 0}
                  onClick={handleSelectAllNodes}
                  className="w-full text-left px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-primary disabled:opacity-40"
                >
                  <CheckSquare className="w-3.5 h-3.5 shrink-0 text-sam-ink-muted" />
                  <span>Selecionar tudo</span>
                </button>
                {clipboardCount > 0 && (
                  <>
                    <div className="h-px bg-sam-border my-1" />
                    <button
                      type="button"
                      onClick={handlePasteClipboard}
                      className="w-full text-left px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle flex items-center gap-2 text-sam-accent font-medium"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Colar {clipboardCount > 1 ? `(${clipboardCount})` : "cópia"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearClipboard}
                      className="w-full text-left px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle flex items-center gap-2 text-sam-ink-muted"
                    >
                      <X className="w-3.5 h-3.5 shrink-0" />
                      <span>Limpar área de cópia</span>
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Aviso de conexão por toque (mobile) */}
      {tapConnectFrom && (
        <div
          data-canvas-ui
          className="absolute top-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-sam-accent text-sam-accent-fg text-[11px] font-medium shadow-sam-float max-w-[92vw]"
        >
          <span className="truncate">
            Toque em outra nota para conectar com seta
          </span>
          <button
            type="button"
            onClick={() => setTapConnectFrom(null)}
            className="underline shrink-0 text-[10px] opacity-90"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Aviso do modo seleção múltipla (mobile) */}
      {mobileMultiSelect && !tapConnectFrom && (
        <div
          data-canvas-ui
          className="flex md:hidden absolute top-14 left-1/2 -translate-x-1/2 z-30 items-center gap-2 px-3.5 py-1.5 rounded-full bg-sam-accent text-sam-accent-fg text-[11px] font-medium shadow-sam-float max-w-[92vw]"
        >
          <span className="truncate">
            Seleção múltipla ({selectedIds.length}) — toque nos cartões
          </span>
          <button
            type="button"
            onClick={() => setMobileMultiSelect(false)}
            className="underline shrink-0 text-[10px] opacity-90"
          >
            Concluir
          </button>
        </div>
      )}

      {/* Camada Transformada (Pan + Zoom) */}
      <div
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "0 0",
        }}
        className="absolute inset-0 pointer-events-none"
      >
        {/* ================================================================
            SETAS CURVAS (BEZIER) ENTRE EXTREMIDADES DOS CARTÕES
           ================================================================ */}
        <svg className="overflow-visible w-[6000px] h-[6000px] pointer-events-none">
          <defs>
            {Object.entries(CARD_COLOR_STYLES).map(([ck, cfg]) => (
              <marker
                key={ck}
                id={`sam-arrow-${ck}`}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill={cfg.stroke} />
              </marker>
            ))}
            <marker
              id="sam-arrow-draft"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill="hsl(var(--sam-accent))" />
            </marker>
          </defs>

          {board.edges.map((edge: SamCanvasEdge) => {
            const from = displayNodes.find((n) => n.id === edge.fromNodeId);
            const to = displayNodes.find((n) => n.id === edge.toNodeId);
            if (!from || !to) return null;

            const { fromSide, toSide } = chooseAutoSides(
              from,
              to,
              edge.fromSide,
              edge.toSide
            );
            const p1 = getAnchorPoint(from, fromSide);
            const p2 = getAnchorPoint(to, toSide);
            const d = buildEdgePath(p1, fromSide, p2, toSide);
            const midX = (p1.x + p2.x) / 2;
            const midY = (p1.y + p2.y) / 2;
            const colorKey = edge.color || "default";
            const stroke =
              CARD_COLOR_STYLES[colorKey]?.stroke ??
              CARD_COLOR_STYLES.default.stroke;
            const isEdgeSelected = selectedEdgeId === edge.id;

            return (
              <g key={edge.id} data-canvas-edge className="pointer-events-auto">
                {/* Área clicável invisível mais larga para facilitar clique/toque na seta */}
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={16}
                  className="cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingNodeId(null);
                    setSelectedIds([]);
                    setSelectedEdgeId(isEdgeSelected ? null : edge.id);
                  }}
                />
                <path
                  d={d}
                  fill="none"
                  stroke={isEdgeSelected ? "hsl(var(--sam-accent))" : stroke}
                  strokeWidth={isEdgeSelected ? 2.8 : 2}
                  markerEnd={
                    isEdgeSelected
                      ? "url(#sam-arrow-draft)"
                      : `url(#sam-arrow-${colorKey})`
                  }
                  className="pointer-events-none transition-colors"
                />

                {(edge.label || isEdgeSelected) && (
                  <foreignObject
                    x={midX - 85}
                    y={midY - 15}
                    width={170}
                    height={30}
                  >
                    <div className="flex items-center justify-center">
                      <div
                        data-canvas-ui
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sam-elevated border border-sam-border shadow-2xs text-[10px]"
                      >
                        <input
                          type="text"
                          value={edge.label ?? ""}
                          onChange={(e) =>
                            updateCanvasEdge(page.id, edge.id, {
                              label: e.target.value,
                            })
                          }
                          placeholder="rótulo..."
                          className="w-20 bg-transparent text-center text-sam-ink-secondary focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            deleteCanvasEdge(page.id, edge.id);
                            setSelectedEdgeId(null);
                          }}
                          className="text-sam-danger font-bold px-1.5 py-0.5 md:px-0.5 md:py-0 text-xs md:text-[10px] hover:scale-110"
                          title="Remover seta"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  </foreignObject>
                )}
              </g>
            );
          })}

          {/* Seta temporária ao arrastar de um ponto de extremidade para outro cartão */}
          {draftConn && (
            <path
              d={buildEdgePath(
                draftConn.startPoint,
                draftConn.fromSide,
                draftConn.currentPoint,
                draftConn.hoverTargetSide ??
                  (draftConn.fromSide === "right"
                    ? "left"
                    : draftConn.fromSide === "left"
                      ? "right"
                      : draftConn.fromSide === "bottom"
                        ? "top"
                        : "bottom")
              )}
              fill="none"
              stroke="hsl(var(--sam-accent))"
              strokeWidth={2.2}
              strokeDasharray="6 4"
              markerEnd="url(#sam-arrow-draft)"
            />
          )}
          {/* Guias magnéticas de alinhamento durante arraste */}
          {snapGuides.x !== undefined && (
            <line
              x1={snapGuides.x}
              y1={-4000}
              x2={snapGuides.x}
              y2={6000}
              stroke="hsl(var(--sam-accent))"
              strokeWidth={1.25 / zoom}
              strokeDasharray="5 4"
              strokeOpacity={0.75}
              className="pointer-events-none"
            />
          )}
          {snapGuides.y !== undefined && (
            <line
              x1={-4000}
              y1={snapGuides.y}
              x2={6000}
              y2={snapGuides.y}
              stroke="hsl(var(--sam-accent))"
              strokeWidth={1.25 / zoom}
              strokeDasharray="5 4"
              strokeOpacity={0.75}
              className="pointer-events-none"
            />
          )}
        </svg>

        {/* ================================================================
            QUADRO DE SELEÇÃO MÚLTIPLA + BARRA FLUTUANTE ACIMA DAS NOTAS
           ================================================================ */}
        {selectionBounds && selectedNodes.length >= 2 && (
          <div
            style={{
              left: `${selectionBounds.x - 10}px`,
              top: `${selectionBounds.y - 10}px`,
              width: `${selectionBounds.width + 20}px`,
              height: `${selectionBounds.height + 20}px`,
            }}
            className="pointer-events-none absolute rounded-sam-md border border-sam-accent/55 bg-sam-accent/5 z-10"
          />
        )}

        {/* Botão dedicado "Mover" no celular ao tocar/selecionar 1 ou mais notas! */}
        {selectionBounds && !editingNodeId && !marquee && !draftConn && (
          <button
            type="button"
            data-canvas-ui
            onPointerDown={(e) => startMobileMoveHandle(selectedIds, e)}
            style={{
              left: `${selectionBounds.x + selectionBounds.width / 2}px`,
              top: `${selectionBounds.y - 12 / zoom}px`,
              transform: `translate(-50%, -100%) scale(${1 / zoom})`,
              transformOrigin: "bottom center",
            }}
            className="flex md:hidden pointer-events-auto absolute z-40 items-center gap-1.5 px-3 py-1.5 rounded-full bg-sam-accent text-sam-accent-fg text-xs font-semibold shadow-sam-float touch-none active:scale-95"
            title="Segure e arraste para mover"
          >
            <Move className="w-3.5 h-3.5" />
            <span>
              {selectedNodes.length > 1
                ? `Mover (${selectedNodes.length})`
                : "Mover"}
            </span>
          </button>
        )}

        {/* Barra Flutuante de Ações (Desktop: posicionada acima da seleção na ordem exata do print!) */}
        {selectionBounds && !editingNodeId && !marquee && !draftConn && (
          <div
            data-canvas-ui
            style={{
              left: `${selectionBounds.x + selectionBounds.width / 2}px`,
              top: `${selectionBounds.y - 12 / zoom}px`,
              transform: `translate(-50%, -100%) scale(${1 / zoom})`,
              transformOrigin: "bottom center",
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className="hidden md:flex pointer-events-auto absolute z-40 flex-col items-center gap-1.5"
          >
            {/* Submenu de cores (quando clicar no pincel/paleta) */}
            {colorPickerOpen && (
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float">
                {ALL_COLORS.map((ck) => (
                  <button
                    key={ck}
                    type="button"
                    onClick={() => {
                      updateCanvasNodesBatch(
                        page.id,
                        selectedNodes.map((n) => ({
                          id: n.id,
                          patch: { color: ck },
                        }))
                      );
                      setColorPickerOpen(false);
                    }}
                    style={{ backgroundColor: CARD_COLOR_STYLES[ck].dot }}
                    className="w-5 h-5 rounded-full border border-white/20 hover:scale-110 transition-transform"
                    title={CARD_COLOR_STYLES[ck].label}
                  />
                ))}
              </div>
            )}

            {/* Submenu de alinhamento (quando clicar no ícone de alinhar) */}
            {alignMenuOpen && selectedNodes.length >= 2 && (
              <div className="flex items-center gap-0.5 px-1.5 py-1 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float text-sam-ink-secondary">
                <ToolbarIconBtn
                  icon={<AlignStartVertical className="w-3.5 h-3.5" />}
                  title="Alinhar à esquerda"
                  onClick={() => handleAlignSelected("LEFT")}
                />
                <ToolbarIconBtn
                  icon={<AlignCenterVertical className="w-3.5 h-3.5" />}
                  title="Centralizar horizontalmente"
                  onClick={() => handleAlignSelected("CENTER_X")}
                />
                <ToolbarIconBtn
                  icon={<AlignEndVertical className="w-3.5 h-3.5" />}
                  title="Alinhar à direita"
                  onClick={() => handleAlignSelected("RIGHT")}
                />
                <span className="w-px h-4 bg-sam-border mx-0.5" />
                <ToolbarIconBtn
                  icon={<AlignStartHorizontal className="w-3.5 h-3.5" />}
                  title="Alinhar no topo"
                  onClick={() => handleAlignSelected("TOP")}
                />
                <ToolbarIconBtn
                  icon={<AlignCenterHorizontal className="w-3.5 h-3.5" />}
                  title="Centralizar verticalmente"
                  onClick={() => handleAlignSelected("CENTER_Y")}
                />
                <ToolbarIconBtn
                  icon={<AlignEndHorizontal className="w-3.5 h-3.5" />}
                  title="Alinhar embaixo"
                  onClick={() => handleAlignSelected("BOTTOM")}
                />
                {selectedNodes.length >= 3 && (
                  <>
                    <span className="w-px h-4 bg-sam-border mx-0.5" />
                    <ToolbarIconBtn
                      icon={<AlignHorizontalSpaceAround className="w-3.5 h-3.5" />}
                      title="Distribuir horizontalmente"
                      onClick={() => handleAlignSelected("DIST_X")}
                    />
                    <ToolbarIconBtn
                      icon={<AlignVerticalSpaceAround className="w-3.5 h-3.5" />}
                      title="Distribuir verticalmente"
                      onClick={() => handleAlignSelected("DIST_Y")}
                    />
                  </>
                )}
              </div>
            )}

            {/* Barra principal: 1) Apagar  2) Cor  3) Ampliar seleção  4) Criar grupo  5) Alinhar */}
            <div className="flex items-center gap-0.5 px-1.5 py-1 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float text-sam-ink-secondary">
              <ToolbarIconBtn
                icon={<Trash2 className="w-4 h-4" />}
                title={
                  selectedNodes.length > 1
                    ? `Apagar ${selectedNodes.length} selecionadas`
                    : "Apagar"
                }
                danger
                onClick={() => {
                  deleteCanvasNodes(page.id, selectedIds);
                  setSelectedIds([]);
                }}
              />

              <ToolbarIconBtn
                icon={<Palette className="w-4 h-4" />}
                title="Definir cor"
                active={colorPickerOpen}
                onClick={() => {
                  setAlignMenuOpen(false);
                  setColorPickerOpen((v) => !v);
                }}
              />

              <ToolbarIconBtn
                icon={<ScanSearch className="w-4 h-4" />}
                title="Ampliar na seleção"
                onClick={() => zoomToNodes(selectedNodes)}
              />

              <ToolbarIconBtn
                icon={<Group className="w-4 h-4" />}
                title="Criar grupo"
                onClick={handleCreateGroupFromSelection}
              />

              <ToolbarIconBtn
                icon={<ClipboardCopy className="w-4 h-4" />}
                title="Copiar seleção (Ctrl+C)"
                onClick={handleCopySelected}
              />

              {clipboardCount > 0 && (
                <ToolbarIconBtn
                  icon={<ClipboardPaste className="w-4 h-4" />}
                  title={`Colar ${clipboardCount} ${clipboardCount > 1 ? "cartões" : "cartão"} (Ctrl+V)`}
                  onClick={handlePasteClipboard}
                />
              )}

              <ToolbarIconBtn
                icon={<Copy className="w-4 h-4" />}
                title="Duplicar seleção (Ctrl+D)"
                onClick={handleDuplicateSelected}
              />

              <ToolbarIconBtn
                icon={<ArrowUpToLine className="w-4 h-4" />}
                title="Trazer para frente"
                onClick={() => handleChangeZOrder("FRONT")}
              />

              <ToolbarIconBtn
                icon={<ArrowDownToLine className="w-4 h-4" />}
                title="Enviar para trás"
                onClick={() => handleChangeZOrder("BACK")}
              />

              {selectedNodes.length >= 2 && (
                <ToolbarIconBtn
                  icon={<AlignStartVertical className="w-4 h-4" />}
                  title="Alinhar notas selecionadas"
                  active={alignMenuOpen}
                  onClick={() => {
                    setColorPickerOpen(false);
                    setAlignMenuOpen((v) => !v);
                  }}
                />
              )}

              {/* Controle de tamanho da fonte das caixas de texto */}
              {selectedHasResizableText && (
                <>
                  <span className="w-px h-4 bg-sam-border mx-0.5" />
                  <button
                    type="button"
                    onClick={() => handleAdjustSelectedFontSize(-2)}
                    className="px-1.5 py-1 rounded-sam-sm hover:bg-sam-subtle hover:text-sam-ink-primary text-[11px] font-semibold"
                    title="Diminuir fonte"
                  >
                    A-
                  </button>
                  <span className="font-mono text-[10px] w-7 text-center text-sam-ink-muted">
                    {currentSelectedFontSize}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAdjustSelectedFontSize(2)}
                    className="px-1.5 py-1 rounded-sam-sm hover:bg-sam-subtle hover:text-sam-ink-primary text-[11px] font-semibold"
                    title="Aumentar fonte"
                  >
                    A+
                  </button>
                </>
              )}

              {/* Atalho rápido de Editar para 1 caixa de texto */}
              {selectedNodes.length === 1 &&
                (selectedNodes[0].type === "TEXT_CARD" ||
                  selectedNodes[0].type === "GROUP_CARD") && (
                  <>
                    <span className="w-px h-4 bg-sam-border mx-0.5" />
                    <ToolbarIconBtn
                      icon={<Pencil className="w-3.5 h-3.5" />}
                      title="Editar texto (ou duplo clique)"
                      onClick={() => {
                        setEditingNodeId(selectedNodes[0].id);
                        setEditingFocusTarget(
                          selectedNodes[0].type === "GROUP_CARD" ? "title" : "body"
                        );
                      }}
                    />
                  </>
                )}
            </div>
          </div>
        )}

        {/* ================================================================
            CARTÕES E GRUPOS DO QUADRO BRANCO
           ================================================================ */}
        {orderedNodes.map((node) => {
          const palette =
            CARD_COLOR_STYLES[node.color] ?? CARD_COLOR_STYLES.default;
          const isSelected = selectedIds.includes(node.id);
          const isEditing = editingNodeId === node.id;
          const isDropTarget = draftConn?.hoverTargetId === node.id;
          const isGroup = node.type === "GROUP_CARD";

          // TEXT_CARD: decide se mostra a barra de título (hasHeader === true, ou cartões antigos que já tinham título preenchido)
          const showTextHeader = nodeHasTextHeader(node);

          const linkedNote = node.linkedPageId
            ? pages.find((p) => p.id === node.linkedPageId)
            : null;
          const linkedPreview = linkedNote
            ? blocks
                .filter((b) => b.pageId === linkedNote.id && b.plainText.trim())
                .sort((a, b) => compareSortOrder(a.sortOrder, b.sortOrder))
                .map((b) => b.plainText)
                .join(" ")
                .slice(0, 220)
            : "";

          // --- Renderização de Grupo ---
          if (isGroup) {
            return (
              <div
                key={node.id}
                data-canvas-card
                onPointerDown={(e) => startDragNodes(node, e)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setEditingNodeId(node.id);
                  setEditingFocusTarget("title");
                }}
                style={{
                  left: `${node.x}px`,
                  top: `${node.y}px`,
                  width: `${node.width}px`,
                  height: `${node.height}px`,
                }}
                className={cn(
                  "pointer-events-auto absolute rounded-sam-lg border-[1.5px] transition-colors cursor-move",
                  palette.groupBg,
                  isSelected ? palette.selectedBorder : palette.border
                )}
              >
                <div className="absolute -top-7 left-1 flex items-center gap-1">
                  {isEditing ? (
                    <input
                      type="text"
                      autoFocus
                      value={node.title ?? ""}
                      onPointerDown={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        updateCanvasNode(page.id, node.id, {
                          title: e.target.value,
                        })
                      }
                      onBlur={() => setEditingNodeId(null)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === "Escape") {
                          setEditingNodeId(null);
                        }
                      }}
                      placeholder="Nome do grupo..."
                      className="px-2 py-0.5 rounded bg-sam-elevated border border-sam-accent text-xs font-semibold text-sam-ink-primary focus:outline-none"
                    />
                  ) : (
                    <span
                      style={{
                        fontSize: `${Math.max(12, Math.round((node.fontSize ?? 13) * 0.95))}px`,
                      }}
                      className="px-2 py-0.5 rounded font-semibold text-sam-ink-secondary"
                    >
                      {node.title || "Grupo"}
                    </span>
                  )}
                </div>

                {/* Alça de redimensionamento do grupo */}
                <div
                  onPointerDown={(e) => startResizeNode(node, e)}
                  className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize opacity-40 hover:opacity-100"
                />
              </div>
            );
          }

          // --- Renderização Minimalista dos Cartões ---
          return (
            <div
              key={node.id}
              data-canvas-card={node.id}
              onPointerDown={(e) => startDragNodes(node, e)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (node.type === "TEXT_CARD") {
                  setEditingNodeId(node.id);
                  setEditingFocusTarget("body");
                } else if (linkedNote) {
                  openPageInTab(linkedNote.id, { inNewTab: true });
                }
              }}
              style={{
                left: `${node.x}px`,
                top: `${node.y}px`,
                width: `${node.width}px`,
                height: `${node.height}px`,
              }}
              className={cn(
                "group/card pointer-events-auto absolute rounded-sam-md bg-sam-elevated border-[1.5px] flex flex-col transition-shadow z-10",
                isDropTarget
                  ? "border-sam-accent ring-2 ring-sam-accent/40 shadow-sam-float"
                  : isSelected
                    ? cn(palette.selectedBorder, "ring-1 ring-sam-accent/35 shadow-sam-float")
                    : cn(palette.border, "hover:shadow-sm"),
                isEditing ? "cursor-text" : "cursor-grab active:cursor-grabbing"
              )}
            >
              {/* 4 Pontos de Conexão nas Extremidades (aparecem no hover ou ao selecionar; maiores no celular!) */}
              {!isEditing &&
                ANCHOR_SIDES.map((side) => {
                  const posClass =
                    side === "top"
                      ? "-top-2.5 md:-top-2 left-1/2 -translate-x-1/2"
                      : side === "right"
                        ? "-right-2.5 md:-right-2 top-1/2 -translate-y-1/2"
                        : side === "bottom"
                          ? "-bottom-2.5 md:-bottom-2 left-1/2 -translate-x-1/2"
                          : "-left-2.5 md:-left-2 top-1/2 -translate-y-1/2";
                  const isHoveredTargetDot =
                    draftConn?.hoverTargetId === node.id &&
                    draftConn?.hoverTargetSide === side;
                  const isTapSourceDot =
                    tapConnectFrom?.nodeId === node.id &&
                    tapConnectFrom?.side === side;

                  return (
                    <button
                      key={side}
                      type="button"
                      onPointerDown={(e) => startDragConnection(node, side, e)}
                      title="Arraste (ou toque no celular) para conectar com seta"
                      style={{
                        backgroundColor:
                          isHoveredTargetDot ||
                          isTapSourceDot ||
                          node.color === "default"
                            ? "hsl(var(--sam-accent))"
                            : palette.dot,
                      }}
                      className={cn(
                        "absolute z-30 w-5 h-5 md:w-3.5 md:h-3.5 rounded-full border-2 border-sam-elevated shadow-xs transition-all cursor-crosshair touch-none",
                        posClass,
                        isSelected ||
                          isHoveredTargetDot ||
                          isTapSourceDot ||
                          isDropTarget
                          ? "opacity-100 scale-105"
                          : "opacity-0 group-hover/card:opacity-100 hover:scale-125"
                      )}
                    />
                  );
                })}

              {/* Barra de Título Minimalista (somente em Texto com Título, Nota, Imagem, PDF, Site — SEM a antiga seta!) */}
              {showTextHeader && (
                <div
                  onDoubleClick={(e) => {
                    if (node.type === "TEXT_CARD") {
                      e.stopPropagation();
                      setEditingNodeId(node.id);
                      setEditingFocusTarget("title");
                    }
                  }}
                  className={cn(
                    "px-3 py-1.5 border-b border-sam-border/60 flex items-center justify-between gap-1.5 rounded-t-[calc(var(--sam-radius-md,10px)-1px)] min-h-[30px]",
                    palette.headerBg
                  )}
                >
                  {node.type === "TEXT_CARD" ? (
                    isEditing ? (
                      <input
                        type="text"
                        autoFocus={editingFocusTarget === "title"}
                        value={node.title ?? ""}
                        onPointerDown={(e) => e.stopPropagation()}
                        onBlur={(e) => {
                          const next = e.relatedTarget as HTMLElement | null;
                          if (
                            next?.closest(`[data-canvas-card="${node.id}"]`) ||
                            next?.closest("[data-canvas-ui]")
                          ) {
                            return;
                          }
                          setEditingNodeId(null);
                        }}
                        lang="pt-BR"
                        spellCheck={spellcheckConfig.nativeSpellCheck}
                        autoCorrect={spellcheckConfig.nativeSpellCheck ? "on" : "off"}
                        onChange={(e) => {
                          const el = e.currentTarget;
                          const nativeEvt = e.nativeEvent as InputEvent;
                          if (nativeEvt?.isComposing) {
                            updateCanvasNode(page.id, node.id, { title: el.value });
                            return;
                          }
                          const corrected = applyAutocorrectInTextareaValue(
                            el.value,
                            el.selectionStart,
                            spellcheckConfig
                          );
                          updateCanvasNode(page.id, node.id, {
                            title: corrected.value,
                          });
                          if (corrected.changed) {
                            requestAnimationFrame(() => {
                              el.setSelectionRange(corrected.caret, corrected.caret);
                            });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            setEditingFocusTarget("body");
                            requestAnimationFrame(() => {
                              const bodyEl = boardRef.current?.querySelector<HTMLTextAreaElement>(
                                `[data-canvas-body="${node.id}"]`
                              );
                              bodyEl?.focus();
                            });
                          }
                        }}
                        placeholder="Título..."
                        className="bg-transparent text-xs font-semibold text-sam-ink-primary placeholder:text-sam-ink-faint focus:outline-none truncate flex-1"
                      />
                    ) : (
                      <span className="text-xs font-semibold text-sam-ink-primary truncate flex-1 min-h-[16px]">
                        {node.title || ""}
                      </span>
                    )
                  ) : (
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-sam-ink-primary truncate flex-1">
                      {linkedNote && (
                        <SamPageIcon
                          kind={linkedNote.kind}
                          iconValue={linkedNote.iconValue}
                          className="w-3.5 h-3.5 text-sam-ink-muted"
                        />
                      )}
                      <span className="truncate">
                        {linkedNote ? linkedNote.title : node.title || ""}
                      </span>
                    </span>
                  )}

                  {linkedNote && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        openPageInTab(linkedNote.id, { inNewTab: true });
                      }}
                      className="p-0.5 rounded hover:bg-sam-canvas/80 text-sam-ink-muted hover:text-sam-accent shrink-0"
                      title="Abrir nota completa em aba"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}

              {/* Corpo do Cartão */}
              <div
                style={
                  node.type === "TEXT_CARD"
                    ? { fontSize: `${node.fontSize ?? 13}px` }
                    : undefined
                }
                className={cn(
                  "flex-1 overflow-y-auto flex flex-col leading-relaxed",
                  node.type === "TEXT_CARD" ? "px-2.5 py-1.5" : "p-3 text-[12.5px]",
                  isEditing ? "select-text cursor-text" : "select-none"
                )}
              >
                {node.type === "TEXT_CARD" &&
                  (isEditing ? (
                    <textarea
                      data-canvas-body={node.id}
                      autoFocus={editingFocusTarget === "body"}
                      value={node.text ?? ""}
                      lang="pt-BR"
                      spellCheck={spellcheckConfig.nativeSpellCheck}
                      autoCorrect={spellcheckConfig.nativeSpellCheck ? "on" : "off"}
                      onPointerDown={(e) => e.stopPropagation()}
                      onBlur={(e) => {
                        const next = e.relatedTarget as HTMLElement | null;
                        if (
                          next?.closest(`[data-canvas-card="${node.id}"]`) ||
                          next?.closest("[data-canvas-ui]")
                        ) {
                          return;
                        }
                        setEditingNodeId(null);
                      }}
                      onChange={(e) => {
                        const el = e.currentTarget;
                        const nativeEvt = e.nativeEvent as InputEvent;
                        if (nativeEvt?.isComposing) {
                          updateCanvasNode(page.id, node.id, { text: el.value });
                          return;
                        }
                        const corrected = applyAutocorrectInTextareaValue(
                          el.value,
                          el.selectionStart,
                          spellcheckConfig
                        );
                        updateCanvasNode(page.id, node.id, {
                          text: corrected.value,
                        });
                        if (corrected.changed) {
                          requestAnimationFrame(() => {
                            el.setSelectionRange(corrected.caret, corrected.caret);
                          });
                        }
                      }}
                      style={{ fontSize: `${node.fontSize ?? 13}px` }}
                      placeholder="Escreva aqui..."
                      className="w-full h-full bg-transparent text-sam-ink-primary placeholder:text-sam-ink-faint resize-none focus:outline-none leading-relaxed"
                    />
                  ) : (
                    <div className="w-full h-full text-sam-ink-primary">
                      {renderMinimalCardText(node.text ?? "", glossaryLookup)}
                    </div>
                  ))}

                {node.type === "NOTE_CARD" && (
                  <p className="text-[12px] text-sam-ink-secondary leading-relaxed line-clamp-6">
                    {linkedPreview ? (
                      <GlossaryHighlightedText
                        text={linkedPreview}
                        lookup={glossaryLookup}
                      />
                    ) : (
                      "Nota vazia — dê duplo clique para abrir e escrever."
                    )}
                  </p>
                )}

                {node.type === "IMAGE_CARD" &&
                  (node.url ? (
                    <CanvasMediaImage
                      url={node.url}
                      alt={node.title || "Imagem"}
                    />
                  ) : (
                    <input
                      type="url"
                      placeholder="Cole link da imagem..."
                      onPointerDown={(e) => e.stopPropagation()}
                      onBlur={(e) =>
                        updateCanvasNode(page.id, node.id, {
                          url: e.target.value,
                        })
                      }
                      className="w-full bg-sam-surface rounded px-2 py-1 text-xs"
                    />
                  ))}

                {node.type === "PDF_CARD" &&
                  (node.url ? (
                    <CanvasMediaPdf
                      url={node.url}
                      title={node.title || "PDF"}
                    />
                  ) : (
                    <span className="text-sam-ink-muted">PDF sem arquivo</span>
                  ))}

                {node.type === "WEBSITE_CARD" && (
                  <div className="space-y-1.5">
                    <input
                      type="url"
                      value={node.url ?? ""}
                      onPointerDown={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        updateCanvasNode(page.id, node.id, {
                          url: e.target.value,
                        })
                      }
                      placeholder="https://..."
                      className="w-full bg-sam-surface border border-sam-border rounded px-2 py-1 text-[11px] text-sam-accent focus:outline-none"
                    />
                    {node.url && (
                      <a
                        href={sanitizeHrefUrl(node.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onPointerDown={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[11px] text-sam-accent hover:underline"
                      >
                        <Globe className="w-3 h-3" />
                        Visitar site externo
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* Alça discreta de redimensionamento no canto inferior direito (duplo clique ajusta ao texto) */}
              <div
                onPointerDown={(e) => startResizeNode(node, e, showTextHeader)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  if (node.type === "TEXT_CARD") {
                    lastResizeTapRef.current = null;
                    autoFitTextCard(node, showTextHeader);
                  }
                }}
                title={
                  node.type === "TEXT_CARD"
                    ? "Arraste para redimensionar · Duplo clique para ajustar ao texto"
                    : "Arraste para redimensionar"
                }
                className={cn(
                  "absolute right-0 bottom-0 cursor-nwse-resize rounded-tl bg-sam-borderStrong/70 hover:bg-sam-accent transition-opacity touch-none",
                  isSelected
                    ? "w-6 h-6 md:w-3.5 md:h-3.5 opacity-80"
                    : "w-3.5 h-3.5 opacity-0 group-hover/card:opacity-70 hover:!opacity-100"
                )}
              />
            </div>
          );
        })}

        {/* Retângulo visual de seleção por arraste (Marquee) */}
        {marqueeRect && (
          <div
            style={{
              left: `${marqueeRect.left}px`,
              top: `${marqueeRect.top}px`,
              width: `${marqueeRect.width}px`,
              height: `${marqueeRect.height}px`,
            }}
            className="pointer-events-none absolute border border-sam-accent bg-sam-accent/12 rounded-[3px] z-30"
          />
        )}
      </div>

      {/* ================================================================
          BARRA DE AÇÕES MOBILE (fixa acima do dock inferior para nunca sair da tela do celular!)
         ================================================================ */}
      {selectionBounds && !editingNodeId && !marquee && !draftConn && (
        <div
          data-canvas-ui
          onPointerDown={(e) => e.stopPropagation()}
          className="flex md:hidden absolute bottom-16 left-1/2 -translate-x-1/2 z-30 flex-col items-center gap-1.5 max-w-[94vw]"
        >
          {colorPickerOpen && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float">
              {ALL_COLORS.map((ck) => (
                <button
                  key={ck}
                  type="button"
                  onClick={() => {
                    updateCanvasNodesBatch(
                      page.id,
                      selectedNodes.map((n) => ({
                        id: n.id,
                        patch: { color: ck },
                      }))
                    );
                    setColorPickerOpen(false);
                  }}
                  style={{ backgroundColor: CARD_COLOR_STYLES[ck].dot }}
                  className="w-6 h-6 rounded-full border border-white/25"
                  title={CARD_COLOR_STYLES[ck].label}
                />
              ))}
            </div>
          )}

          {alignMenuOpen && selectedNodes.length >= 2 && (
            <div className="flex items-center flex-wrap justify-center gap-1 px-2 py-1.5 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float text-sam-ink-secondary">
              <ToolbarIconBtn
                icon={<AlignStartVertical className="w-4 h-4" />}
                title="Alinhar à esquerda"
                onClick={() => handleAlignSelected("LEFT")}
              />
              <ToolbarIconBtn
                icon={<AlignCenterVertical className="w-4 h-4" />}
                title="Centralizar horizontalmente"
                onClick={() => handleAlignSelected("CENTER_X")}
              />
              <ToolbarIconBtn
                icon={<AlignEndVertical className="w-4 h-4" />}
                title="Alinhar à direita"
                onClick={() => handleAlignSelected("RIGHT")}
              />
              <ToolbarIconBtn
                icon={<AlignStartHorizontal className="w-4 h-4" />}
                title="Alinhar no topo"
                onClick={() => handleAlignSelected("TOP")}
              />
              <ToolbarIconBtn
                icon={<AlignCenterHorizontal className="w-4 h-4" />}
                title="Centralizar verticalmente"
                onClick={() => handleAlignSelected("CENTER_Y")}
              />
              <ToolbarIconBtn
                icon={<AlignEndHorizontal className="w-4 h-4" />}
                title="Alinhar embaixo"
                onClick={() => handleAlignSelected("BOTTOM")}
              />
              {selectedNodes.length >= 3 && (
                <>
                  <ToolbarIconBtn
                    icon={<AlignHorizontalSpaceAround className="w-4 h-4" />}
                    title="Distribuir horizontalmente"
                    onClick={() => handleAlignSelected("DIST_X")}
                  />
                  <ToolbarIconBtn
                    icon={<AlignVerticalSpaceAround className="w-4 h-4" />}
                    title="Distribuir verticalmente"
                    onClick={() => handleAlignSelected("DIST_Y")}
                  />
                </>
              )}
            </div>
          )}

          {mobileMoreOpen && (
            <div className="w-[min(92vw,300px)] rounded-sam-lg bg-sam-elevated/95 backdrop-blur-md border border-sam-border shadow-sam-float p-2 space-y-1 text-xs">
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={handleCopySelected}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-primary"
                >
                  <ClipboardCopy className="w-3.5 h-3.5 text-sam-ink-muted shrink-0" />
                  <span>Copiar</span>
                </button>
                <button
                  type="button"
                  disabled={clipboardCount === 0}
                  onClick={handlePasteClipboard}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-primary disabled:opacity-40"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 text-sam-accent shrink-0" />
                  <span>
                    Colar{clipboardCount > 1 ? ` (${clipboardCount})` : ""}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleChangeZOrder("FRONT");
                    setMobileMoreOpen(false);
                  }}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-primary"
                >
                  <ArrowUpToLine className="w-3.5 h-3.5 text-sam-ink-muted shrink-0" />
                  <span>Trazer à frente</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleChangeZOrder("BACK");
                    setMobileMoreOpen(false);
                  }}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-primary"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5 text-sam-ink-muted shrink-0" />
                  <span>Enviar atrás</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleCreateGroupFromSelection();
                    setMobileMoreOpen(false);
                  }}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-primary"
                >
                  <Group className="w-3.5 h-3.5 text-sam-ink-muted shrink-0" />
                  <span>Criar grupo</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    zoomToNodes(selectedNodes);
                    setMobileMoreOpen(false);
                  }}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-primary"
                >
                  <ScanSearch className="w-3.5 h-3.5 text-sam-ink-muted shrink-0" />
                  <span>Ampliar</span>
                </button>
                {selectedNodes.length === 1 &&
                  selectedNodes[0].type === "TEXT_CARD" && (
                    <button
                      type="button"
                      onClick={() => {
                        autoFitTextCard(
                          selectedNodes[0],
                          nodeHasTextHeader(selectedNodes[0])
                        );
                        setMobileMoreOpen(false);
                      }}
                      className="col-span-2 flex items-center gap-2 px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-primary"
                    >
                      <Maximize2 className="w-3.5 h-3.5 text-sam-accent shrink-0" />
                      <span>Ajustar caixa ao tamanho do texto</span>
                    </button>
                  )}
              </div>

              {selectedHasResizableText && (
                <div className="flex items-center justify-between px-2.5 py-1.5 rounded-sam-sm bg-sam-surface/70 border border-sam-border/70">
                  <span className="text-[11px] text-sam-ink-muted">Fonte</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAdjustSelectedFontSize(-2)}
                      className="px-2 py-1 rounded-sam-sm bg-sam-elevated border border-sam-border text-[11px] font-semibold"
                    >
                      A-
                    </button>
                    <span className="font-mono text-[11px] w-7 text-center text-sam-ink-primary">
                      {currentSelectedFontSize}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAdjustSelectedFontSize(2)}
                      className="px-2 py-1 rounded-sam-sm bg-sam-elevated border border-sam-border text-[11px] font-semibold"
                    >
                      A+
                    </button>
                  </div>
                </div>
              )}

              <div className="h-px bg-sam-border my-1" />

              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMultiSelect((v) => !v);
                    setMobileMoreOpen(false);
                  }}
                  className={cn(
                    "flex items-center gap-1.5 px-2.5 py-2 rounded-sam-sm text-left",
                    mobileMultiSelect
                      ? "bg-sam-accent-soft text-sam-accent font-medium"
                      : "hover:bg-sam-subtle text-sam-ink-primary"
                  )}
                >
                  <MousePointer2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {mobileMultiSelect ? "Sair vários" : "Vários (toque)"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleSelectAllNodes();
                    setMobileMoreOpen(false);
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-primary"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-sam-ink-muted shrink-0" />
                  <span className="truncate">Selec. tudo</span>
                </button>
              </div>

              <button
                type="button"
                onClick={clearCanvasSelection}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-sam-sm hover:bg-sam-subtle text-sam-ink-muted text-[11px]"
              >
                <X className="w-3 h-3" />
                <span>Desmarcar ({selectedIds.length})</span>
              </button>
            </div>
          )}

          <div className="flex items-center gap-0.5 px-2 py-1.5 rounded-full bg-sam-elevated/95 backdrop-blur-md border border-sam-border shadow-sam-float text-sam-ink-secondary">
            <ToolbarIconBtn
              icon={<Trash2 className="w-4 h-4" />}
              title="Apagar"
              danger
              onClick={() => {
                deleteCanvasNodes(page.id, selectedIds);
                clearCanvasSelection();
              }}
            />
            <ToolbarIconBtn
              icon={<Copy className="w-4 h-4" />}
              title="Duplicar seleção"
              onClick={handleDuplicateSelected}
            />
            <ToolbarIconBtn
              icon={<Palette className="w-4 h-4" />}
              title="Cor"
              active={colorPickerOpen}
              onClick={() => {
                setAlignMenuOpen(false);
                setMobileMoreOpen(false);
                setColorPickerOpen((v) => !v);
              }}
            />
            {selectedNodes.length >= 2 && (
              <ToolbarIconBtn
                icon={<AlignStartVertical className="w-4 h-4" />}
                title="Alinhar"
                active={alignMenuOpen}
                onClick={() => {
                  setColorPickerOpen(false);
                  setMobileMoreOpen(false);
                  setAlignMenuOpen((v) => !v);
                }}
              />
            )}
            {selectedNodes.length === 1 &&
              (selectedNodes[0].type === "TEXT_CARD" ||
                selectedNodes[0].type === "GROUP_CARD") && (
                <ToolbarIconBtn
                  icon={<Pencil className="w-4 h-4" />}
                  title="Editar texto"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    setEditingNodeId(selectedNodes[0].id);
                    setEditingFocusTarget(
                      selectedNodes[0].type === "GROUP_CARD" ? "title" : "body"
                    );
                  }}
                />
              )}
            <span className="w-px h-4 bg-sam-border mx-0.5" />
            <ToolbarIconBtn
              icon={<MoreHorizontal className="w-4 h-4" />}
              title="Mais ações"
              active={mobileMoreOpen}
              onClick={() => {
                setColorPickerOpen(false);
                setAlignMenuOpen(false);
                setMobileMoreOpen((v) => !v);
              }}
            />
          </div>
        </div>
      )}

      {/* Botão flutuante mobile de Colar (quando há cartões copiados e nada está selecionado) */}
      {clipboardCount > 0 &&
        !selectionBounds &&
        !editingNodeId &&
        !marquee &&
        !draftConn && (
          <div
            data-canvas-ui
            onPointerDown={(e) => e.stopPropagation()}
            className="flex md:hidden absolute bottom-16 left-1/2 -translate-x-1/2 z-30 items-center gap-1 pl-3 pr-1.5 py-1.5 rounded-full bg-sam-elevated/95 backdrop-blur-md border border-sam-accent/60 shadow-sam-float text-xs"
          >
            <button
              type="button"
              onClick={handlePasteClipboard}
              className="flex items-center gap-1.5 text-sam-accent font-medium whitespace-nowrap"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>
                Colar {clipboardCount > 1 ? `(${clipboardCount})` : "cópia"}
              </span>
            </button>
            <button
              type="button"
              onClick={handleClearClipboard}
              className="p-1 rounded-full hover:bg-sam-subtle text-sam-ink-muted"
              title="Limpar cópia"
              aria-label="Limpar cópia"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

      {/* ================================================================
          DOCK INFERIOR DE CRIAÇÃO (Caixa de Texto Padrão vs Com Título, Nota, Imagem, PDF, Site)
         ================================================================ */}
      <div
        data-canvas-ui
        className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-sam-elevated/95 backdrop-blur-md border border-sam-border shadow-sam-float text-xs max-w-[95vw]"
      >
        {/* Botão Caixa de Texto com escolha: Padrão (sem título) ou Com Título (vazio) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setNotePickerOpen(false);
              setTextMenuOpen((v) => !v);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sam-accent text-sam-accent-fg font-medium hover:bg-sam-accent-hover whitespace-nowrap"
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span>Texto</span>
            <ChevronUp className="w-3 h-3 opacity-80" />
          </button>

          {textMenuOpen && (
            <div className="absolute bottom-11 left-0 w-56 rounded-sam-lg bg-sam-elevated border border-sam-border shadow-sam-float p-1.5 space-y-1">
              <button
                type="button"
                onClick={() => createTextCard(false)}
                className="w-full text-left px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle flex items-start gap-2 transition-colors"
              >
                <StickyNote className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-sam-ink-primary">
                    Caixa de texto padrão
                  </div>
                  <div className="text-[10px] text-sam-ink-muted">
                    Minimalista, sem barra de título
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => createTextCard(true)}
                className="w-full text-left px-2.5 py-2 rounded-sam-sm hover:bg-sam-subtle flex items-start gap-2 transition-colors"
              >
                <Type className="w-4 h-4 text-sam-accent shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-sam-ink-primary">
                    Caixa de texto com título
                  </div>
                  <div className="text-[10px] text-sam-ink-muted">
                    Com barra superior (título vazio)
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setTextMenuOpen(false);
              setNotePickerOpen((v) => !v);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-sam-surface hover:bg-sam-subtle border border-sam-border font-medium text-sam-ink-primary whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 text-sam-accent" />
            <span className="hidden sm:inline">Trazer Nota</span>
            <span className="sm:hidden">Nota</span>
          </button>

          {notePickerOpen && (
            <div className="absolute bottom-11 left-0 w-64 max-h-56 overflow-y-auto rounded-sam-lg bg-sam-elevated border border-sam-border shadow-sam-float p-1.5 space-y-1">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase text-sam-ink-muted">
                Escolha uma nota deste cofre
              </div>
              {availableNotes.map((nt) => (
                <button
                  key={nt.id}
                  type="button"
                  onClick={() => {
                    const center = getViewportCenterWorld();
                    addCanvasNode(page.id, {
                      type: "NOTE_CARD",
                      x: center.x,
                      y: center.y,
                      linkedPageId: nt.id,
                      title: nt.title,
                      color: "default",
                    });
                    setNotePickerOpen(false);
                  }}
                  className="w-full text-left px-2 py-1.5 rounded hover:bg-sam-subtle flex items-center gap-1.5 text-sam-ink-primary"
                >
                  <SamPageIcon
                    kind={nt.kind}
                    iconValue={nt.iconValue}
                    className="w-3.5 h-3.5 text-sam-ink-muted"
                  />
                  <span className="truncate">{nt.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => imageUploadRef.current?.click()}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary"
          title="Adicionar Imagem"
        >
          <ImageIcon className="w-3.5 h-3.5 text-sam-ink-secondary" />
          <span className="hidden sm:inline">Imagem</span>
        </button>
        <input
          ref={imageUploadRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleFileUploadCard(e, "IMAGE_CARD")}
        />

        <button
          type="button"
          onClick={() => pdfUploadRef.current?.click()}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary"
          title="Adicionar PDF"
        >
          <Upload className="w-3.5 h-3.5 text-sam-ink-secondary" />
          <span className="hidden sm:inline">PDF</span>
        </button>
        <input
          ref={pdfUploadRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => handleFileUploadCard(e, "PDF_CARD")}
        />

        <button
          type="button"
          onClick={async () => {
            const url = await samPrompt({
              title: "Adicionar cartão de site",
              defaultValue: "https://",
              placeholder: "https://exemplo.com",
              inputType: "url",
              confirmLabel: "Adicionar",
            });
            if (!url?.trim()) return;
            const safeUrl = sanitizeHrefUrl(url);
            if (safeUrl === "#") {
              showToast("Endereço inválido. Use http:// ou https://.");
              return;
            }
            const center = getViewportCenterWorld();
            addCanvasNode(page.id, {
              type: "WEBSITE_CARD",
              x: center.x,
              y: center.y,
              title: safeUrl.replace(/^https?:\/\//, "").split("/")[0],
              url: safeUrl,
              color: "default",
            });
          }}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary"
          title="Adicionar Site"
        >
          <Globe className="w-3.5 h-3.5 text-sam-ink-secondary" />
          <span className="hidden sm:inline">Site</span>
        </button>
      </div>
      {shareOpen && (
        <SamShareModal page={page} onClose={() => setShareOpen(false)} />
      )}
    </div>
  );
}

function CanvasMediaImage({ url, alt }: { url: string; alt: string }) {
  const resolved = useResolvedMediaUrl(url);
  if (!resolved) {
    return (
      <div className="w-full h-full flex items-center justify-center text-[11px] text-sam-ink-muted">
        Carregando imagem...
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={sanitizeHrefUrl(resolved)}
      alt={alt}
      draggable={false}
      className="w-full h-full object-cover rounded"
    />
  );
}

function CanvasMediaPdf({ url, title }: { url: string; title: string }) {
  const resolved = useResolvedMediaUrl(url);
  if (!resolved) {
    return (
      <div className="w-full h-full flex items-center justify-center text-[11px] text-sam-ink-muted">
        Carregando PDF...
      </div>
    );
  }
  return (
    <iframe
      src={sanitizeHrefUrl(resolved)}
      title={title}
      sandbox="allow-scripts allow-popups"
      className="w-full h-full border-0 rounded bg-white"
    />
  );
}

function ToolbarIconBtn({
  icon,
  title,
  active,
  danger,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  active?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={cn(
        "p-1.5 rounded-sam-sm transition-colors",
        danger
          ? "hover:bg-sam-danger/15 hover:text-sam-danger"
          : active
            ? "bg-sam-accent-soft text-sam-accent"
            : "hover:bg-sam-subtle hover:text-sam-ink-primary"
      )}
    >
      {icon}
    </button>
  );
}
