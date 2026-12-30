"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Hash, LocateFixed, Minus, Network, Plus, Search, X } from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { buildNoteGraphData } from "@/lib/import-export/converters";
import { cn } from "@/lib/utils/cn";

interface SimNode {
  id: string;
  title: string;
  icon: string;
  kind: string;
  degree: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export function SamGraphView({
  mode = "GLOBAL",
  focusPageId = null,
  onCloseLocal,
}: {
  mode?: "GLOBAL" | "LOCAL";
  focusPageId?: string | null;
  onCloseLocal?: () => void;
}) {
  const { pages, blocks, activePageId, openPageInTab } = useWorkspaceStore();

  const [graphMode, setGraphMode] = useState<"GLOBAL" | "LOCAL">(mode);
  const [tagFilter, setTagFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [simNodes, setSimNodes] = useState<SimNode[]>([]);
  const [graphZoom, setGraphZoom] = useState(1);
  const [graphPan, setGraphPan] = useState({ x: 0, y: 0 });
  const [isPanningBg, setIsPanningBg] = useState(false);
  const draggingIdRef = useRef<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const effectiveFocusId =
    graphMode === "LOCAL" ? (focusPageId ?? activePageId) : null;

  const allTags = useMemo(() => {
    const s = new Set<string>();
    pages
      .filter((p) => !p.isInTrash && p.kind !== "FOLDER")
      .forEach((p) => (p.tags ?? []).forEach((t) => s.add(t)));
    return Array.from(s);
  }, [pages]);

  const { nodes: rawNodes, edges } = useMemo(
    () =>
      buildNoteGraphData({
        pages,
        blocks,
        focusPageId: effectiveFocusId,
        tagFilter,
      }),
    [blocks, effectiveFocusId, pages, tagFilter]
  );

  // Simulação Física Force-Directed Suave
  useEffect(() => {
    const width = mode === "LOCAL" ? 320 : 820;
    const height = mode === "LOCAL" ? 360 : 540;
    const cx = width / 2;
    const cy = height / 2;

    const degreeMap = new Map<string, number>();
    edges.forEach((e) => {
      degreeMap.set(e.source, (degreeMap.get(e.source) ?? 0) + 1);
      degreeMap.set(e.target, (degreeMap.get(e.target) ?? 0) + 1);
    });

    const initial: SimNode[] = rawNodes.map((n, idx) => {
      const angle = (2 * Math.PI * idx) / Math.max(1, rawNodes.length);
      const radius =
        n.id === effectiveFocusId
          ? 0
          : Math.min(width, height) * 0.3;
      return {
        id: n.id,
        title: n.title || "Sem título",
        icon: "",
        kind: n.kind ?? "NOTE",
        degree: degreeMap.get(n.id) ?? 0,
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
        vx: 0,
        vy: 0,
      };
    });

    // Ajusta iterações dinamicamente para evitar travamento da thread em cofres com centenas de notas
    const nodesCopy = initial.map((n) => ({ ...n }));
    const copyById = new Map(nodesCopy.map((n) => [n.id, n]));
    const idealDist = mode === "LOCAL" ? 85 : 135;
    const nodeCount = nodesCopy.length;
    const iterations =
      nodeCount <= 80 ? 75 : nodeCount <= 160 ? 36 : nodeCount <= 300 ? 16 : 6;
    const runFullPairwiseRepulsion = nodeCount <= 300;

    for (let iter = 0; iter < iterations; iter++) {
      // Repulsão entre pares (para grafos gigantes >300 nós usa amostragem por vizinhança para manter fluidez)
      if (runFullPairwiseRepulsion) {
        for (let i = 0; i < nodeCount; i++) {
          for (let j = i + 1; j < nodeCount; j++) {
            const a = nodesCopy[i];
            const b = nodesCopy[j];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            const distSq = dx * dx + dy * dy + 0.1;
            const dist = Math.sqrt(distSq);
            const force = (idealDist * idealDist * 0.55) / distSq;
            dx = (dx / dist) * force;
            dy = (dy / dist) * force;
            a.vx -= dx;
            a.vy -= dy;
            b.vx += dx;
            b.vy += dy;
          }
        }
      } else {
        const windowSize = 24;
        for (let i = 0; i < nodeCount; i++) {
          const a = nodesCopy[i];
          for (let offset = 1; offset <= windowSize; offset++) {
            const b = nodesCopy[(i + offset) % nodeCount];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            const distSq = dx * dx + dy * dy + 0.1;
            const dist = Math.sqrt(distSq);
            const force = (idealDist * idealDist * 0.45) / distSq;
            dx = (dx / dist) * force;
            dy = (dy / dist) * force;
            a.vx -= dx;
            a.vy -= dy;
            b.vx += dx;
            b.vy += dy;
          }
        }
      }

      // Atração por mola nas conexões
      for (const e of edges) {
        const s = copyById.get(e.source);
        const t = copyById.get(e.target);
        if (!s || !t) continue;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const spring = (dist - idealDist) * 0.06;
        const fx = (dx / dist) * spring;
        const fy = (dy / dist) * spring;
        s.vx += fx;
        s.vy += fy;
        t.vx -= fx;
        t.vy -= fy;
      }

      // Gravidade suave para o centro
      for (const n of nodesCopy) {
        if (n.id === effectiveFocusId) {
          n.x = cx;
          n.y = cy;
          continue;
        }
        n.vx += (cx - n.x) * 0.018;
        n.vy += (cy - n.y) * 0.018;
        n.x = Math.max(48, Math.min(width - 48, n.x + n.vx * 0.45));
        n.y = Math.max(42, Math.min(height - 42, n.y + n.vy * 0.45));
        n.vx *= 0.6;
        n.vy *= 0.6;
      }
    }

    setSimNodes(nodesCopy);
  }, [edges, effectiveFocusId, mode, rawNodes]);

  const neighborIds = useMemo(() => {
    if (!hoveredId) return new Set<string>();
    const set = new Set<string>([hoveredId]);
    for (const e of edges) {
      if (e.source === hoveredId) set.add(e.target);
      if (e.target === hoveredId) set.add(e.source);
    }
    return set;
  }, [edges, hoveredId]);

  const simNodeById = useMemo(
    () => new Map(simNodes.map((n) => [n.id, n])),
    [simNodes]
  );

  const width = mode === "LOCAL" ? 320 : 820;
  const height = mode === "LOCAL" ? 360 : 540;

  const clientToSvgPoint = (svg: SVGSVGElement, clientX: number, clientY: number) => {
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const transformed = pt.matrixTransform(ctm.inverse());
      return { x: transformed.x, y: transformed.y };
    }
    const rect = svg.getBoundingClientRect();
    const scaleX = width / Math.max(1, rect.width);
    const scaleY = height / Math.max(1, rect.height);
    return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY };
  };

  const startNodeDrag = (nodeId: string, e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    draggingIdRef.current = nodeId;
    const svg = (e.currentTarget as SVGElement).ownerSVGElement;
    if (!svg) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) < 4) {
        return;
      }
      moved = true;
      const svgPt = clientToSvgPoint(svg, ev.clientX, ev.clientY);
      const nx = (svgPt.x - graphPan.x) / graphZoom;
      const ny = (svgPt.y - graphPan.y) / graphZoom;
      setSimNodes((prev) =>
        prev.map((n) => (n.id === nodeId ? { ...n, x: nx, y: ny } : n))
      );
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (activeDragCleanupRef.current === onUp) {
        activeDragCleanupRef.current = null;
      }
      if (!moved) {
        openPageInTab(nodeId, { inNewTab: false });
        if (mode === "LOCAL" && typeof window !== "undefined" && window.innerWidth < 768) {
          useWorkspaceStore.getState().setConnectionsPanelOpen(false);
        }
      }
      draggingIdRef.current = null;
    };

    activeDragCleanupRef.current?.();
    activeDragCleanupRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const activeDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = null;
    };
  }, []);

  const startBgPan = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (draggingIdRef.current) return;
    const svg = svgRef.current;
    if (!svg) return;
    activeDragCleanupRef.current?.();
    setIsPanningBg(true);
    const startPt = clientToSvgPoint(svg, e.clientX, e.clientY);
    const basePan = { ...graphPan };

    const onMove = (ev: PointerEvent) => {
      const curPt = clientToSvgPoint(svg, ev.clientX, ev.clientY);
      setGraphPan({
        x: basePan.x + (curPt.x - startPt.x),
        y: basePan.y + (curPt.y - startPt.y),
      });
    };
    const onUp = () => {
      setIsPanningBg(false);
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

  // Listener wheel não-passivo para dar zoom no grafo sem rolar a página nem gerar aviso no console
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      setGraphZoom((z) =>
        Number(Math.max(0.4, Math.min(3.2, z * factor)).toFixed(2))
      );
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  const isolatedCount = simNodes.filter((n) => n.degree === 0).length;

  return (
    <div
      className={cn(
        "flex flex-col bg-sam-canvas overflow-hidden",
        mode === "LOCAL"
          ? "w-full h-full bg-sam-surface"
          : "w-full h-full p-4 md:p-6"
      )}
    >
      {/* Barra de Controles do Grafo */}
      <div className="px-3 py-2.5 border-b border-sam-border flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <Network className="w-4 h-4 text-sam-accent" />
          <span className="font-semibold text-sam-ink-primary">
            {mode === "LOCAL"
              ? "Grafo Local da Nota"
              : "Mapa de Conexões do Cofre"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {mode !== "LOCAL" && (
            <>
              <div className="flex items-center bg-sam-surface border border-sam-border rounded-sam-sm p-0.5">
                <button
                  type="button"
                  onClick={() => setGraphMode("GLOBAL")}
                  className={cn(
                    "px-2.5 py-1 rounded-xs text-[11px] font-medium",
                    graphMode === "GLOBAL"
                      ? "bg-sam-accent text-white"
                      : "text-sam-ink-secondary"
                  )}
                >
                  Grafo Global
                </button>
                <button
                  type="button"
                  onClick={() => setGraphMode("LOCAL")}
                  className={cn(
                    "px-2.5 py-1 rounded-xs text-[11px] font-medium",
                    graphMode === "LOCAL"
                      ? "bg-sam-accent text-white"
                      : "text-sam-ink-secondary"
                  )}
                >
                  Grafo Local
                </button>
              </div>

              <div className="flex items-center gap-1 bg-sam-surface border border-sam-border rounded-sam-sm px-2 py-1">
                <Search className="w-3 h-3 text-sam-ink-muted" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Destacar nota..."
                  className="bg-transparent text-xs w-28 focus:outline-none"
                />
              </div>

              {allTags.length > 0 && (
                <div className="flex items-center gap-1 bg-sam-surface border border-sam-border rounded-sam-sm px-2 py-1">
                  <Hash className="w-3 h-3 text-sam-ink-muted" />
                  <select
                    value={tagFilter}
                    onChange={(e) => setTagFilter(e.target.value)}
                    className="bg-transparent text-xs text-sam-ink-primary focus:outline-none"
                  >
                    <option value="" className="bg-sam-elevated text-sam-ink-primary">
                      Todas as tags
                    </option>
                    {allTags.map((t) => (
                      <option
                        key={t}
                        value={t}
                        className="bg-sam-elevated text-sam-ink-primary"
                      >
                        #{t}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          {/* Controles de Zoom e Reset do Grafo */}
          <div className="flex items-center gap-0.5 bg-sam-surface border border-sam-border rounded-sam-sm px-1 py-0.5">
            <button
              type="button"
              onClick={() =>
                setGraphZoom((z) => Number(Math.max(0.4, z - 0.15).toFixed(2)))
              }
              className="p-1 rounded hover:bg-sam-subtle text-sam-ink-secondary"
              title="Diminuir zoom"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="font-mono text-[10px] w-9 text-center text-sam-ink-muted">
              {Math.round(graphZoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() =>
                setGraphZoom((z) => Number(Math.min(3.2, z + 0.15).toFixed(2)))
              }
              className="p-1 rounded hover:bg-sam-subtle text-sam-ink-secondary"
              title="Aumentar zoom"
            >
              <Plus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                setGraphZoom(1);
                setGraphPan({ x: 0, y: 0 });
              }}
              className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-ink-primary"
              title="Centralizar grafo"
            >
              <LocateFixed className="w-3 h-3" />
            </button>
          </div>

          {onCloseLocal && (
            <button
              type="button"
              onClick={onCloseLocal}
              className="p-1 rounded hover:bg-sam-subtle text-sam-ink-muted"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Área Interativa SVG do Mapa em Rede (com Pan e Zoom) */}
      <div className="flex-1 relative flex items-center justify-center bg-sam-elevated/40 rounded-b-sam-lg overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          onPointerDown={startBgPan}
          className={cn(
            "w-full h-full max-h-[640px] select-none touch-none",
            isPanningBg ? "cursor-grabbing" : "cursor-grab"
          )}
        >
          <g transform={`translate(${graphPan.x}, ${graphPan.y}) scale(${graphZoom})`}>
          {/* Linhas de Conexão */}
          {edges.map((e, idx) => {
            const s = simNodeById.get(e.source);
            const t = simNodeById.get(e.target);
            if (!s || !t) return null;
            const isActiveEdge =
              !hoveredId ||
              e.source === hoveredId ||
              e.target === hoveredId;

            return (
              <line
                key={idx}
                x1={s.x}
                y1={s.y}
                x2={t.x}
                y2={t.y}
                stroke={
                  hoveredId && isActiveEdge
                    ? "hsl(var(--sam-accent))"
                    : "hsl(var(--sam-border-strong))"
                }
                strokeWidth={hoveredId && isActiveEdge ? 2.2 : 1.3}
                strokeOpacity={isActiveEdge ? 0.85 : 0.2}
              />
            );
          })}

          {/* Pontos (Nós das Notas) */}
          {simNodes.map((node) => {
            const isCurrent = node.id === activePageId;
            const isIsolated = node.degree === 0;
            const matchesSearch =
              searchQuery.trim().length > 0 &&
              node.title
                .toLowerCase()
                .includes(searchQuery.toLowerCase().trim());

            const dimmed = hoveredId !== null && !neighborIds.has(node.id);
            const r = Math.min(18, 7 + node.degree * 2.2);

            const fill = isCurrent
              ? "hsl(var(--sam-accent))"
              : node.kind === "CANVAS"
                ? "hsl(var(--sam-ai))"
                : isIsolated
                  ? "hsl(var(--sam-ink-faint))"
                  : "hsl(var(--sam-ink-primary))";

            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y})`}
                onMouseEnter={() => setHoveredId(node.id)}
                onMouseLeave={() => setHoveredId(null)}
                onPointerDown={(e) => startNodeDrag(node.id, e)}
                style={{ opacity: dimmed ? 0.25 : 1 }}
                className="cursor-pointer transition-opacity touch-none"
              >
                {(isCurrent || matchesSearch) && (
                  <circle
                    r={r + 6}
                    fill="none"
                    stroke={matchesSearch ? "#f59e0b" : "hsl(var(--sam-accent))"}
                    strokeWidth={2}
                    strokeDasharray="3 2"
                  />
                )}
                <circle
                  r={r}
                  fill={fill}
                  stroke="hsl(var(--sam-elevated))"
                  strokeWidth={2}
                />
                <text
                  y={r + (isCurrent || matchesSearch ? 20 : 14)}
                  textAnchor="middle"
                  className="fill-sam-ink-primary text-[10px] font-medium pointer-events-none"
                >
                  {node.title.length > 22
                    ? `${node.title.slice(0, 20)}…`
                    : node.title}
                </text>
              </g>
            );
          })}
          </g>
        </svg>

        {/* Legenda Coerente no Rodapé do Grafo */}
        <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-full bg-sam-elevated/90 border border-sam-border text-[11px] text-sam-ink-muted">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-sam-accent" /> Nota atual
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-sam-ink-primary" /> Conectada
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-sam-ai" /> Quadro Branco
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-sam-ink-faint" /> Isolada ({isolatedCount})
            </span>
          </div>
          <span className="hidden sm:inline">Scroll para zoom · Arraste o fundo para mover · Clique no ponto para abrir</span>
        </div>
      </div>
    </div>
  );
}
