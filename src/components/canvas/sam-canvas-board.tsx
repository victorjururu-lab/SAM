"use client";

import React, { useRef, useState } from "react";
import {
  ArrowRight,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  LocateFixed,
  Minus,
  Plus,
  StickyNote,
  Trash2,
  Upload,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import type {
  CanvasColorKey,
  SamCanvasNode,
  SamPage,
} from "@/types/workspace";
import { cn } from "@/lib/utils/cn";

const CARD_COLOR_CLASSES: Record<
  CanvasColorKey,
  { border: string; header: string; stroke: string }
> = {
  default: {
    border: "border-sam-borderStrong",
    header: "bg-sam-subtle/80",
    stroke: "#64748b",
  },
  cobalt: {
    border: "border-indigo-500/50",
    header: "bg-indigo-500/15",
    stroke: "#6366f1",
  },
  teal: {
    border: "border-teal-500/50",
    header: "bg-teal-500/15",
    stroke: "#14b8a6",
  },
  emerald: {
    border: "border-emerald-500/50",
    header: "bg-emerald-500/15",
    stroke: "#10b981",
  },
  amber: {
    border: "border-amber-500/55",
    header: "bg-amber-500/15",
    stroke: "#f59e0b",
  },
  rose: {
    border: "border-rose-500/55",
    header: "bg-rose-500/15",
    stroke: "#f43f5e",
  },
  violet: {
    border: "border-violet-500/55",
    header: "bg-violet-500/15",
    stroke: "#8b5cf6",
  },
};

const COLOR_DOTS: CanvasColorKey[] = [
  "cobalt",
  "teal",
  "emerald",
  "amber",
  "rose",
  "violet",
];

export function SamCanvasBoard({ page }: { page: SamPage }) {
  const {
    canvases,
    pages,
    blocks,
    updatePage,
    addCanvasNode,
    updateCanvasNode,
    deleteCanvasNode,
    addCanvasEdge,
    updateCanvasEdge,
    deleteCanvasEdge,
    openPageInTab,
  } = useWorkspaceStore();

  const board = canvases?.[page.id] ?? {
    nodes: [],
    edges: [],
    viewport: { x: 40, y: 30, zoom: 1 },
  };

  const [pan, setPan] = useState({
    x: board.viewport?.x ?? 40,
    y: board.viewport?.y ?? 30,
  });
  const [zoom, setZoom] = useState(board.viewport?.zoom ?? 1);
  const [connectingFromId, setConnectingFromId] = useState<string | null>(null);
  const [activeArrowColor, setActiveArrowColor] =
    useState<CanvasColorKey>("cobalt");
  const [notePickerOpen, setNotePickerOpen] = useState(false);

  const imageUploadRef = useRef<HTMLInputElement>(null);
  const pdfUploadRef = useRef<HTMLInputElement>(null);

  const availableNotes = pages.filter(
    (p) =>
      !p.isInTrash &&
      p.kind === "NOTE" &&
      p.id !== page.id &&
      !p.isTemplate
  );

  // Arrastar fundo infinito (Panning)
  const handleBoardMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-canvas-card]")) return;
    if ((e.target as HTMLElement).closest("[data-canvas-ui]")) return;
    setConnectingFromId(null);

    const startX = e.clientX - pan.x;
    const startY = e.clientY - pan.y;

    const onMove = (ev: MouseEvent) => {
      setPan({ x: ev.clientX - startX, y: ev.clientY - startY });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startDragNode = (node: SamCanvasNode, e: React.MouseEvent) => {
    e.stopPropagation();
    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const origX = node.x;
    const origY = node.y;

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startMouseX) / zoom;
      const dy = (ev.clientY - startMouseY) / zoom;
      updateCanvasNode(page.id, node.id, {
        x: Math.round(origX + dx),
        y: Math.round(origY + dy),
      });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startResizeNode = (node: SamCanvasNode, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const origW = node.width;
    const origH = node.height;

    const onMove = (ev: MouseEvent) => {
      const dw = (ev.clientX - startMouseX) / zoom;
      const dh = (ev.clientY - startMouseY) / zoom;
      updateCanvasNode(page.id, node.id, {
        width: Math.max(190, Math.round(origW + dw)),
        height: Math.max(110, Math.round(origH + dh)),
      });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleFileUploadCard = async (
    e: React.ChangeEvent<HTMLInputElement>,
    cardType: "IMAGE_CARD" | "PDF_CARD"
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/import-export", {
      method: "POST",
      body: form,
    });
    if (res.ok) {
      const data = (await res.json()) as { url: string; fileName: string };
      addCanvasNode(page.id, {
        type: cardType,
        title: data.fileName,
        url: data.url,
        color: cardType === "PDF_CARD" ? "rose" : "emerald",
      });
    }
  };

  return (
    <div
      onMouseDown={handleBoardMouseDown}
      onWheel={(e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const delta = e.deltaY > 0 ? -0.08 : 0.08;
          setZoom((z) => Number(Math.max(0.45, Math.min(1.8, z + delta)).toFixed(2)));
        }
      }}
      style={{
        backgroundImage:
          "radial-gradient(hsl(var(--sam-border-strong)) 1px, transparent 1px)",
        backgroundSize: `${22 * zoom}px ${22 * zoom}px`,
        backgroundPosition: `${pan.x}px ${pan.y}px`,
      }}
      className="relative w-full h-full min-h-[calc(100vh-5.5rem)] overflow-hidden bg-sam-canvas select-none cursor-grab active:cursor-grabbing"
    >
      {/* Cabeçalho Flutuante do Quadro Branco */}
      <div
        data-canvas-ui
        className="absolute top-3 left-4 z-20 flex items-center gap-2 px-3 py-1.5 rounded-sam-lg bg-sam-elevated/90 backdrop-blur-md border border-sam-border shadow-xs"
      >
        <span className="text-lg">{page.iconValue || "🎨"}</span>
        <input
          type="text"
          value={page.title}
          onChange={(e) => updatePage(page.id, { title: e.target.value })}
          className="bg-transparent font-semibold text-sm text-sam-ink-primary focus:outline-none w-56"
          placeholder="Nome do Quadro Branco..."
        />
      </div>

      {/* Controles de Zoom & Cor das Setas (Canto Superior Direito) */}
      <div
        data-canvas-ui
        className="absolute top-3 right-4 z-20 flex items-center gap-2 px-2.5 py-1.5 rounded-sam-lg bg-sam-elevated/90 backdrop-blur-md border border-sam-border shadow-xs text-xs"
      >
        <span className="text-[11px] text-sam-ink-muted">Cor da seta:</span>
        <div className="flex items-center gap-1 pr-2 border-r border-sam-border">
          {COLOR_DOTS.map((ck) => (
            <button
              key={ck}
              type="button"
              onClick={() => setActiveArrowColor(ck)}
              style={{ backgroundColor: CARD_COLOR_CLASSES[ck].stroke }}
              className={cn(
                "w-4 h-4 rounded-full transition-transform",
                activeArrowColor === ck && "scale-125 ring-2 ring-sam-ink-primary"
              )}
              title={`Cor ${ck}`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
          className="p-1 rounded hover:bg-sam-subtle"
          title="Diminuir zoom"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono text-[11px] w-11 text-center">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(1.75, Number((z + 0.1).toFixed(2))))}
          className="p-1 rounded hover:bg-sam-subtle"
          title="Aumentar zoom"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setPan({ x: 40, y: 30 });
            setZoom(1);
          }}
          className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
          title="Centralizar quadro"
        >
          <LocateFixed className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Aviso amigável quando estiver no modo de conectar dois cartões */}
      {connectingFromId && (
        <div
          data-canvas-ui
          className="absolute top-14 left-1/2 -translate-x-1/2 z-30 px-4 py-1.5 rounded-full bg-sam-accent text-white text-xs font-medium shadow-sam-float animate-sam-spring-in"
        >
          Clique em outro cartão para criar a seta colorida (ou clique no fundo para cancelar)
        </div>
      )}

      {/* Camada Transformada (Pan + Zoom) contendo Setas SVG + Cartões */}
      <div
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "0 0",
        }}
        className="absolute inset-0 pointer-events-none"
      >
        {/* Camada de Setas Coloridas Curvas (Bezier SVG) */}
        <svg className="overflow-visible w-[4000px] h-[4000px] pointer-events-auto">
          <defs>
            {Object.entries(CARD_COLOR_CLASSES).map(([ck, cfg]) => (
              <marker
                key={ck}
                id={`arrow-${ck}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={cfg.stroke} />
              </marker>
            ))}
          </defs>

          {board.edges.map((edge) => {
            const from = board.nodes.find((n) => n.id === edge.fromNodeId);
            const to = board.nodes.find((n) => n.id === edge.toNodeId);
            if (!from || !to) return null;

            const x1 = from.x + from.width / 2;
            const y1 = from.y + from.height / 2;
            const x2 = to.x + to.width / 2;
            const y2 = to.y + to.height / 2;
            const dx = Math.abs(x2 - x1) * 0.45;
            const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
            const midX = (x1 + x2) / 2;
            const midY = (y1 + y2) / 2;
            const stroke =
              CARD_COLOR_CLASSES[edge.color]?.stroke ??
              CARD_COLOR_CLASSES.cobalt.stroke;

            return (
              <g key={edge.id}>
                <path
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={2.5}
                  markerEnd={`url(#arrow-${edge.color || "cobalt"})`}
                />
                <foreignObject
                  x={midX - 70}
                  y={midY - 14}
                  width={140}
                  height={28}
                >
                  <div className="flex items-center justify-center">
                    <div className="group/edge inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sam-elevated border border-sam-border shadow-2xs text-[10px]">
                      <input
                        type="text"
                        value={edge.label ?? ""}
                        onChange={(e) =>
                          updateCanvasEdge(page.id, edge.id, {
                            label: e.target.value,
                          })
                        }
                        placeholder="rótulo..."
                        className="w-16 bg-transparent text-center text-sam-ink-secondary focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => deleteCanvasEdge(page.id, edge.id)}
                        className="opacity-0 group-hover/edge:opacity-100 text-sam-danger font-bold"
                        title="Remover seta"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                </foreignObject>
              </g>
            );
          })}
        </svg>

        {/* Cartões do Quadro Branco */}
        {board.nodes.map((node) => {
          const palette =
            CARD_COLOR_CLASSES[node.color] ?? CARD_COLOR_CLASSES.default;
          const linkedNote = node.linkedPageId
            ? pages.find((p) => p.id === node.linkedPageId)
            : null;
          const linkedPreview = linkedNote
            ? blocks
                .filter((b) => b.pageId === linkedNote.id && b.plainText.trim())
                .map((b) => b.plainText)
                .join(" ")
                .slice(0, 180)
            : "";

          return (
            <div
              key={node.id}
              data-canvas-card
              onClick={(e) => {
                e.stopPropagation();
                if (connectingFromId && connectingFromId !== node.id) {
                  addCanvasEdge(
                    page.id,
                    connectingFromId,
                    node.id,
                    activeArrowColor,
                    ""
                  );
                  setConnectingFromId(null);
                }
              }}
              style={{
                left: `${node.x}px`,
                top: `${node.y}px`,
                width: `${node.width}px`,
                height: `${node.height}px`,
              }}
              className={cn(
                "pointer-events-auto absolute rounded-sam-lg bg-sam-elevated border-2 shadow-sam-float flex flex-col overflow-hidden transition-shadow",
                palette.border,
                connectingFromId === node.id && "ring-2 ring-sam-accent"
              )}
            >
              {/* Barra de Arraste do Cartão */}
              <div
                onMouseDown={(e) => startDragNode(node, e)}
                className={cn(
                  "px-2.5 py-1.5 border-b border-sam-border/60 flex items-center justify-between gap-1 cursor-move",
                  palette.header
                )}
              >
                <input
                  type="text"
                  value={linkedNote ? `${linkedNote.iconValue || "📝"} ${linkedNote.title}` : (node.title ?? "")}
                  readOnly={Boolean(linkedNote)}
                  onMouseDown={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    updateCanvasNode(page.id, node.id, {
                      title: e.target.value,
                    })
                  }
                  className="bg-transparent text-xs font-semibold text-sam-ink-primary focus:outline-none truncate flex-1"
                />

                <div
                  className="flex items-center gap-1 shrink-0"
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setConnectingFromId(
                        connectingFromId === node.id ? null : node.id
                      )
                    }
                    className="px-1.5 py-0.5 rounded bg-sam-canvas/80 hover:bg-sam-accent hover:text-white text-[10px] font-medium text-sam-ink-secondary flex items-center gap-0.5"
                    title="Ligar com seta colorida para outro cartão"
                  >
                    <ArrowRight className="w-2.5 h-2.5" />
                  </button>

                  {linkedNote && (
                    <button
                      type="button"
                      onClick={() =>
                        openPageInTab(linkedNote.id, { inNewTab: true })
                      }
                      className="p-0.5 rounded bg-sam-canvas/80 hover:text-sam-accent text-sam-ink-secondary"
                      title="Abrir nota completa em aba"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => deleteCanvasNode(page.id, node.id)}
                    className="p-0.5 rounded hover:bg-sam-danger/20 text-sam-ink-muted hover:text-sam-danger"
                    title="Remover do quadro"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Corpo do Cartão */}
              <div className="flex-1 p-2.5 overflow-hidden flex flex-col text-xs select-text cursor-default">
                {node.type === "NOTE_CARD" && (
                  <p className="text-[11px] text-sam-ink-secondary leading-relaxed line-clamp-5">
                    {linkedPreview || "Nota vazia — clique na seta acima para abrir e escrever."}
                  </p>
                )}

                {node.type === "TEXT_CARD" && (
                  <textarea
                    value={node.text ?? ""}
                    onChange={(e) =>
                      updateCanvasNode(page.id, node.id, {
                        text: e.target.value,
                      })
                    }
                    placeholder="Escreva sua ideia aqui..."
                    className="w-full h-full bg-transparent text-xs text-sam-ink-primary resize-none focus:outline-none leading-relaxed"
                  />
                )}

                {node.type === "IMAGE_CARD" &&
                  (node.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={node.url}
                      alt={node.title || "Imagem"}
                      className="w-full h-full object-cover rounded"
                    />
                  ) : (
                    <input
                      type="url"
                      placeholder="Cole link da imagem..."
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
                    <iframe
                      src={node.url}
                      title={node.title || "PDF"}
                      className="w-full h-full border-0 rounded bg-white"
                    />
                  ) : (
                    <span className="text-sam-ink-muted">PDF sem arquivo</span>
                  ))}

                {node.type === "WEBSITE_CARD" && (
                  <div className="space-y-1.5">
                    <input
                      type="url"
                      value={node.url ?? ""}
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
                        href={node.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-sam-accent hover:underline"
                      >
                        <Globe className="w-3 h-3" />
                        Visitar site externo
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* Alça de Redimensionamento do Cartão */}
              <div
                onMouseDown={(e) => startResizeNode(node, e)}
                className="absolute right-0 bottom-0 w-3.5 h-3.5 cursor-nwse-resize bg-sam-border/50 hover:bg-sam-accent rounded-tl"
              />
            </div>
          );
        })}
      </div>

      {/* Dock Inferior Simples de Adição ao Quadro Branco */}
      <div
        data-canvas-ui
        className="absolute bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-3 py-2 rounded-full bg-sam-elevated/95 backdrop-blur-md border border-sam-border shadow-sam-float text-xs"
      >
        <button
          type="button"
          onClick={() =>
            addCanvasNode(page.id, {
              type: "TEXT_CARD",
              color: activeArrowColor,
              title: "💡 Ideia",
            })
          }
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sam-accent text-white font-medium hover:bg-sam-accent-hover"
        >
          <StickyNote className="w-3.5 h-3.5" />
          Cartão de Texto
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setNotePickerOpen((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sam-surface hover:bg-sam-subtle border border-sam-border font-medium text-sam-ink-primary"
          >
            <FileText className="w-3.5 h-3.5 text-sam-accent" />
            Trazer Nota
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
                    addCanvasNode(page.id, {
                      type: "NOTE_CARD",
                      linkedPageId: nt.id,
                      title: nt.title,
                      color: activeArrowColor,
                    });
                    setNotePickerOpen(false);
                  }}
                  className="w-full text-left px-2 py-1.5 rounded hover:bg-sam-subtle truncate text-sam-ink-primary"
                >
                  {nt.iconValue || "📝"} {nt.title}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => imageUploadRef.current?.click()}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary"
        >
          <ImageIcon className="w-3.5 h-3.5 text-emerald-500" />
          Imagem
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
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary"
        >
          <Upload className="w-3.5 h-3.5 text-rose-500" />
          PDF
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
          onClick={() => {
            const url = window.prompt("Endereço do site (https://...):", "https://");
            if (!url) return;
            addCanvasNode(page.id, {
              type: "WEBSITE_CARD",
              title: url.replace(/^https?:\/\//, "").split("/")[0],
              url,
              color: "teal",
            });
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sam-surface hover:bg-sam-subtle border border-sam-border text-sam-ink-primary"
        >
          <Globe className="w-3.5 h-3.5 text-sam-ai" />
          Site
        </button>
      </div>
    </div>
  );
}
