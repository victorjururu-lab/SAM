"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bell,
  ExternalLink,
  Link2,
  Loader2,
  Mail,
  Paperclip,
  Phone,
  Plus,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { samPrompt } from "@/stores/dialog-store";
import { uploadSamFile } from "@/lib/upload/upload-media";
import { useResolvedMediaUrl } from "@/lib/storage/local-media-store";
import type {
  SamCellValue,
  SamDatabase,
  SamDatabaseProperty,
  SamPage,
} from "@/types/workspace";
import type { SamColorToken } from "@/types/blocks";
import {
  evaluateSamFormula,
  type FormulaValue,
} from "@/lib/database-engine/formulas/evaluator";
import {
  computeAggregation,
  extractComparableScalar,
} from "@/lib/database-engine/rollups/calculator";
import { SamPageIcon } from "@/components/brand/sam-item-icon";
import { cn, generateId, sanitizeHrefUrl } from "@/lib/utils/cn";

export const BADGE_COLORS: Record<SamColorToken, string> = {
  default: "bg-sam-subtle text-sam-ink-primary border-sam-border",
  slate: "bg-slate-500/15 text-slate-400 border-slate-500/30",
  stone: "bg-stone-500/15 text-stone-400 border-stone-500/30",
  amber: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  orange: "bg-orange-500/15 text-orange-500 border-orange-500/30",
  emerald: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  teal: "bg-teal-500/15 text-teal-400 border-teal-500/30",
  cobalt: "bg-indigo-500/15 text-indigo-400 border-indigo-500/30",
  violet: "bg-violet-500/15 text-violet-400 border-violet-500/30",
  magenta: "bg-pink-500/15 text-pink-400 border-pink-500/30",
  crimson: "bg-rose-500/15 text-rose-400 border-rose-500/30",
};

export function evaluateRowComputedProperty(params: {
  page: SamPage;
  property: SamDatabaseProperty;
  allProperties: SamDatabaseProperty[];
  allPages: SamPage[];
  cellValues: Record<string, Record<string, SamCellValue>>;
}): { scalar: string | number | null; display: string } {
  const { page, property, allProperties, allPages, cellValues } = params;

  if (property.type === "ROLLUP" && property.rollupConfig) {
    const relProp = allProperties.find(
      (p) => p.id === property.rollupConfig!.relationPropertyId
    );
    const relIds =
      (relProp && cellValues[page.id]?.[relProp.id]?.relationPageIds) || [];
    const relatedPages = relIds
      .map((id) => allPages.find((p) => p.id === id && !p.isInTrash))
      .filter((p): p is SamPage => Boolean(p));

    const targetProp =
      allProperties.find(
        (p) => p.id === property.rollupConfig!.targetPropertyId
      ) ?? property;

    if (!property.rollupConfig.targetPropertyId) {
      return {
        scalar: relatedPages.length,
        display: `${relatedPages.length}`,
      };
    }

    const res = computeAggregation(
      property.rollupConfig.aggregation,
      relatedPages.map((rp) => ({
        page: rp,
        cell: cellValues[rp.id]?.[targetProp.id],
      })),
      targetProp
    );
    return {
      scalar: res.numeric ?? res.display,
      display: res.display,
    };
  }

  if (property.type === "FORMULA" && property.formulaConfig) {
    const dbProps = allProperties.filter(
      (p) => p.databaseId === property.databaseId
    );
    const seen = new Set<string>([property.id]);
    const evalRef = (refProp: SamDatabaseProperty): FormulaValue => {
      if (seen.has(refProp.id)) return null;
      if (refProp.type === "ROLLUP" || refProp.type === "FORMULA") {
        seen.add(refProp.id);
        const r = evaluateRowComputedProperty({
          page,
          property: refProp,
          allProperties,
          allPages,
          cellValues,
        });
        seen.delete(refProp.id);
        return r.scalar;
      }
      return extractComparableScalar(
        page,
        refProp,
        cellValues[page.id]?.[refProp.id]
      );
    };
    const res = evaluateSamFormula(property.formulaConfig.expression, {
      resolveProp: (propName): FormulaValue => {
        const refProp = dbProps.find(
          (p) => p.name.toLowerCase() === propName.toLowerCase()
        );
        if (!refProp || refProp.id === property.id) return null;
        return evalRef(refProp);
      },
    });
    return {
      scalar:
        typeof res.value === "number" || typeof res.value === "string"
          ? res.value
          : res.display,
      display: res.display,
    };
  }

  return { scalar: null, display: "" };
}

export function formatNumberCell(
  num: number | null | undefined,
  prop: SamDatabaseProperty
): string {
  if (num === null || num === undefined || Number.isNaN(num)) return "";
  const fmt = prop.numberConfig?.format ?? "PLAIN";
  switch (fmt) {
    case "CURRENCY_BRL":
      return new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
      }).format(num);
    case "CURRENCY_USD":
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
      }).format(num);
    case "CURRENCY_EUR":
      return new Intl.NumberFormat("de-DE", {
        style: "currency",
        currency: "EUR",
      }).format(num);
    case "PERCENT":
      return `${num}%`;
    case "NUMBER_WITH_COMMAS":
      return new Intl.NumberFormat("pt-BR").format(num);
    default:
      return String(num);
  }
}

interface PropertyCellEditorProps {
  database: SamDatabase;
  page: SamPage;
  property: SamDatabaseProperty;
  compact?: boolean;
  onOpenItemPage?: (pageId: string) => void;
}

function CellPopoverPortal({
  anchorRef,
  onClose,
  className,
  children,
}: {
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  className: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  if (typeof document === "undefined") return null;
  const rect = anchorRef.current?.getBoundingClientRect();
  const estWidth = 240;
  const left = rect
    ? Math.max(8, Math.min(rect.left, window.innerWidth - estWidth - 8))
    : 16;
  const spaceBelow = rect ? window.innerHeight - rect.bottom - 12 : 300;
  const showAbove = rect ? spaceBelow < 220 && rect.top > spaceBelow : false;
  const style: React.CSSProperties = rect
    ? {
        position: "fixed",
        left: `${left}px`,
        ...(showAbove
          ? { bottom: `${Math.max(8, window.innerHeight - rect.top + 4)}px` }
          : { top: `${Math.min(window.innerHeight - 16, rect.bottom + 4)}px` }),
        maxHeight: `${Math.max(140, Math.min(320, showAbove ? rect.top - 16 : spaceBelow))}px`,
        overflowY: "auto",
        zIndex: 9990,
      }
    : { position: "fixed", top: "20%", left: "50%", transform: "translateX(-50%)", zIndex: 9990 };

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[9980]"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      />
      <div style={style} onClick={(e) => e.stopPropagation()} className={className}>
        {children}
      </div>
    </>,
    document.body
  );
}

export function PropertyCellEditor({
  database,
  page,
  property,
  compact = false,
  onOpenItemPage,
}: PropertyCellEditorProps) {
  const {
    pages,
    users,
    properties,
    cellValues,
    updatePage,
    updateCellValue,
    addPropertyOption,
    addReminder,
    runAiAutofillProperty,
    setSidePeekPageId,
    showToast,
  } = useWorkspaceStore();

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [newOptionName, setNewOptionName] = useState("");
  const fileUploadRef = useRef<HTMLInputElement>(null);
  const popoverAnchorRef = useRef<HTMLDivElement>(null);

  const cell = cellValues[page.id]?.[property.id];

  // 1. TÍTULO (com botão "Abrir" página do item)
  if (property.type === "TITLE") {
    return (
      <div className="group/title flex items-center justify-between gap-1.5 w-full min-w-0">
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          <SamPageIcon
            kind={page.kind}
            iconValue={page.iconValue}
            className="w-3.5 h-3.5 shrink-0 text-sam-ink-muted"
          />
          <input
            type="text"
            value={page.title}
            onChange={(e) => updatePage(page.id, { title: e.target.value })}
            placeholder="Sem título"
            className="w-full bg-transparent font-medium text-xs text-sam-ink-primary focus:outline-none truncate"
          />
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (onOpenItemPage) onOpenItemPage(page.id);
            else setSidePeekPageId(page.id);
          }}
          className="opacity-100 md:opacity-0 md:group-hover/title:opacity-100 px-1.5 py-0.5 rounded bg-sam-elevated border border-sam-border hover:border-sam-accent text-[10px] font-medium text-sam-ink-secondary hover:text-sam-accent shrink-0 flex items-center gap-0.5 transition-opacity"
        >
          <span>Abrir</span>
          <ExternalLink className="w-2.5 h-2.5" />
        </button>
      </div>
    );
  }

  // 2. ID AUTOMÁTICO
  if (property.type === "AUTO_ID") {
    return (
      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-sam-subtle text-sam-ink-secondary">
        {database.autoIdPrefix}-{page.autoIdNumber ?? "0"}
      </span>
    );
  }

  // 3. METADADOS DE AUDITORIA DO SISTEMA
  if (property.type === "CREATED_TIME" || property.type === "LAST_EDITED_TIME") {
    const dt =
      property.type === "CREATED_TIME" ? page.createdAt : page.updatedAt;
    const parsed = dt ? new Date(dt) : null;
    const formatted =
      parsed && !Number.isNaN(parsed.getTime())
        ? parsed.toLocaleDateString("pt-BR")
        : "—";
    return (
      <span className="text-[11px] text-sam-ink-muted">
        {formatted}
      </span>
    );
  }

  if (property.type === "CREATED_BY" || property.type === "LAST_EDITED_BY") {
    const uid =
      property.type === "CREATED_BY" ? page.createdById : page.lastEditedById;
    const u = users.find((x) => x.id === uid);
    return (
      <span className="text-[11px] text-sam-ink-secondary">
        {u?.name ?? "Membro"}
      </span>
    );
  }

  // 4. CHECKBOX
  if (property.type === "CHECKBOX") {
    return (
      <input
        type="checkbox"
        checked={Boolean(cell?.boolean)}
        onChange={(e) =>
          updateCellValue(page.id, property.id, { boolean: e.target.checked })
        }
        className="w-4 h-4 rounded accent-indigo-600 cursor-pointer"
      />
    );
  }

  // 5. NÚMERO (Moeda, %, Barra de Progresso e Anel de Progresso SVG)
  if (property.type === "NUMBER") {
    const visual = property.numberConfig?.visual ?? "NUMBER";
    const num = cell?.number ?? null;
    const pct = Math.max(
      0,
      Math.min(
        100,
        num !== null
          ? ((num / (property.numberConfig?.divideBy || 100)) * 100)
          : 0
      )
    );

    if (visual === "PROGRESS_BAR") {
      return (
        <div className="flex items-center gap-2 w-full">
          <div className="flex-1 h-2 rounded-full bg-sam-subtle overflow-hidden">
            <div
              style={{ width: `${pct}%` }}
              className="h-full bg-sam-accent rounded-full transition-all"
            />
          </div>
          <input
            type="number"
            value={num ?? ""}
            onChange={(e) =>
              updateCellValue(page.id, property.id, {
                number: e.target.value === "" ? null : Number(e.target.value),
              })
            }
            placeholder="0"
            className="w-12 bg-transparent text-right text-[11px] font-mono text-sam-ink-secondary focus:outline-none"
          />
        </div>
      );
    }

    if (visual === "PROGRESS_RING") {
      const r = 8;
      const circ = 2 * Math.PI * r;
      const dashOffset = circ - (pct / 100) * circ;
      return (
        <div className="flex items-center gap-2">
          <svg width="22" height="22" className="-rotate-90 shrink-0">
            <circle
              cx="11"
              cy="11"
              r={r}
              fill="none"
              stroke="hsl(var(--sam-subtle))"
              strokeWidth="3"
            />
            <circle
              cx="11"
              cy="11"
              r={r}
              fill="none"
              stroke="hsl(var(--sam-ai))"
              strokeWidth="3"
              strokeDasharray={circ}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
            />
          </svg>
          <input
            type="number"
            value={num ?? ""}
            onChange={(e) =>
              updateCellValue(page.id, property.id, {
                number: e.target.value === "" ? null : Number(e.target.value),
              })
            }
            placeholder="0"
            className="w-14 bg-transparent text-xs font-mono text-sam-ink-primary focus:outline-none"
          />
        </div>
      );
    }

    return (
      <div className="flex items-center justify-between gap-1 w-full">
        <input
          type="number"
          value={num ?? ""}
          onChange={(e) =>
            updateCellValue(page.id, property.id, {
              number: e.target.value === "" ? null : Number(e.target.value),
            })
          }
          placeholder={compact ? "—" : "Vazio"}
          className="w-full bg-transparent text-xs font-mono text-sam-ink-primary focus:outline-none"
        />
        {num !== null &&
          Boolean(
            property.numberConfig?.format &&
              property.numberConfig.format !== "PLAIN"
          ) && (
          <span className="text-[10px] text-sam-ink-muted shrink-0">
            {formatNumberCell(num, property)}
          </span>
        )}
      </div>
    );
  }

  // 6. SELEÇÃO ÚNICA & STATUS (Agrupado em A Fazer, Em Progresso, Concluído)
  if (property.type === "SELECT" || property.type === "STATUS") {
    const selectedOpt = property.options.find((o) => o.id === cell?.optionId);
    return (
      <div ref={popoverAnchorRef} className="relative">
        <button
          type="button"
          onClick={() => setPopoverOpen((v) => !v)}
          className="text-left w-full"
        >
          {selectedOpt ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border",
                BADGE_COLORS[selectedOpt.color] || BADGE_COLORS.default
              )}
            >
              {property.type === "STATUS" && (
                <span className="w-1.5 h-1.5 rounded-full bg-current" />
              )}
              {selectedOpt.name}
            </span>
          ) : (
            <span className="text-[11px] text-sam-ink-faint">Selecionar...</span>
          )}
        </button>

        {popoverOpen && (
          <CellPopoverPortal
            anchorRef={popoverAnchorRef}
            onClose={() => setPopoverOpen(false)}
            className="w-52 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float p-1.5 space-y-1 text-xs"
          >
              {property.options.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    updateCellValue(page.id, property.id, { optionId: opt.id });
                    setPopoverOpen(false);
                  }}
                  className="w-full text-left px-2 py-1 rounded hover:bg-sam-subtle flex items-center justify-between"
                >
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-full text-[11px] border",
                      BADGE_COLORS[opt.color]
                    )}
                  >
                    {opt.name}
                  </span>
                  {opt.statusGroup && (
                    <span className="text-[9px] text-sam-ink-faint">
                      {opt.statusGroup}
                    </span>
                  )}
                </button>
              ))}

              {cell?.optionId && (
                <button
                  type="button"
                  onClick={() => {
                    updateCellValue(page.id, property.id, { optionId: null });
                    setPopoverOpen(false);
                  }}
                  className="w-full text-left px-2 py-1 rounded hover:bg-sam-subtle text-[11px] text-sam-ink-muted hover:text-sam-danger flex items-center gap-1"
                >
                  <X className="w-3 h-3" />
                  Limpar seleção
                </button>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newOptionName.trim()) return;
                  const newId = addPropertyOption(
                    property.id,
                    newOptionName.trim(),
                    "teal"
                  );
                  updateCellValue(page.id, property.id, { optionId: newId });
                  setNewOptionName("");
                  setPopoverOpen(false);
                }}
                className="pt-1 border-t border-sam-border flex items-center gap-1"
              >
                <input
                  type="text"
                  value={newOptionName}
                  onChange={(e) => setNewOptionName(e.target.value)}
                  placeholder="+ Criar opção..."
                  className="flex-1 bg-sam-surface rounded px-2 py-1 text-[11px] focus:outline-none"
                />
              </form>
          </CellPopoverPortal>
        )}
      </div>
    );
  }

  // 7. SELEÇÃO MÚLTIPLA
  if (property.type === "MULTI_SELECT") {
    const selectedIds = cell?.optionIds ?? [];
    return (
      <div ref={popoverAnchorRef} className="relative">
        <div
          onClick={() => setPopoverOpen((v) => !v)}
          className="flex items-center gap-1 flex-wrap cursor-pointer min-h-[22px]"
        >
          {selectedIds.length === 0 ? (
            <span className="text-[11px] text-sam-ink-faint">+ Tags...</span>
          ) : (
            selectedIds.map((id) => {
              const opt = property.options.find((o) => o.id === id);
              if (!opt) return null;
              return (
                <span
                  key={id}
                  className={cn(
                    "inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-medium border",
                    BADGE_COLORS[opt.color]
                  )}
                >
                  {opt.name}
                </span>
              );
            })
          )}
        </div>

        {popoverOpen && (
          <CellPopoverPortal
            anchorRef={popoverAnchorRef}
            onClose={() => setPopoverOpen(false)}
            className="w-52 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float p-1.5 space-y-1 text-xs"
          >
              {property.options.map((opt) => {
                const active = selectedIds.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? selectedIds.filter((x) => x !== opt.id)
                        : [...selectedIds, opt.id];
                      updateCellValue(page.id, property.id, { optionIds: next });
                    }}
                    className="w-full text-left px-2 py-1 rounded hover:bg-sam-subtle flex items-center justify-between"
                  >
                    <span
                      className={cn(
                        "px-1.5 py-0.2 rounded text-[11px] border",
                        BADGE_COLORS[opt.color]
                      )}
                    >
                      {opt.name}
                    </span>
                    {active && <X className="w-3 h-3 text-sam-ink-muted" />}
                  </button>
                );
              })}

              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    updateCellValue(page.id, property.id, { optionIds: [] })
                  }
                  className="w-full text-left px-2 py-1 rounded hover:bg-sam-subtle text-[11px] text-sam-ink-muted hover:text-sam-danger flex items-center gap-1"
                >
                  <X className="w-3 h-3" />
                  Limpar tudo
                </button>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newOptionName.trim()) return;
                  const newId = addPropertyOption(
                    property.id,
                    newOptionName.trim(),
                    "violet"
                  );
                  updateCellValue(page.id, property.id, {
                    optionIds: [...selectedIds, newId],
                  });
                  setNewOptionName("");
                }}
                className="pt-1 border-t border-sam-border"
              >
                <input
                  type="text"
                  value={newOptionName}
                  onChange={(e) => setNewOptionName(e.target.value)}
                  placeholder="+ Nova tag (Enter)..."
                  className="w-full bg-sam-surface rounded px-2 py-1 text-[11px] focus:outline-none"
                />
              </form>
          </CellPopoverPortal>
        )}
      </div>
    );
  }

  // 8. DATA (Intervalo Início -> Fim + Lembrete)
  if (property.type === "DATE") {
    return (
      <div ref={popoverAnchorRef} className="relative">
        <button
          type="button"
          onClick={() => setPopoverOpen((v) => !v)}
          className="text-left text-[11px] text-sam-ink-secondary hover:text-sam-ink-primary flex items-center gap-1"
        >
          {cell?.dateStart ? (
            <span>
              {cell.dateStart}
              {cell.dateEnd ? ` → ${cell.dateEnd}` : ""}
            </span>
          ) : (
            <span className="text-sam-ink-faint">Definir data...</span>
          )}
          {cell?.hasReminder && <Bell className="w-3 h-3 text-amber-500" />}
        </button>

        {popoverOpen && (
          <CellPopoverPortal
            anchorRef={popoverAnchorRef}
            onClose={() => setPopoverOpen(false)}
            className="w-60 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float p-2.5 space-y-2 text-xs"
          >
              <div>
                <label className="block text-[10px] text-sam-ink-muted mb-0.5">
                  Data de Início
                </label>
                <input
                  type="date"
                  value={cell?.dateStart ?? ""}
                  onChange={(e) => {
                    const nextStart = e.target.value || null;
                    const curEnd = cell?.dateEnd ?? null;
                    updateCellValue(page.id, property.id, {
                      dateStart: nextStart,
                      ...(nextStart && curEnd && curEnd < nextStart
                        ? { dateEnd: nextStart }
                        : {}),
                      ...(!nextStart && cell?.hasReminder
                        ? { hasReminder: false }
                        : {}),
                    });
                  }}
                  className="w-full bg-sam-surface border border-sam-border rounded px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] text-sam-ink-muted mb-0.5">
                  Data Final (Opcional — Duração Gantt)
                </label>
                <input
                  type="date"
                  min={cell?.dateStart ?? undefined}
                  value={cell?.dateEnd ?? ""}
                  onChange={(e) => {
                    const rawEnd = e.target.value || null;
                    const clampedEnd =
                      rawEnd && cell?.dateStart && rawEnd < cell.dateStart
                        ? cell.dateStart
                        : rawEnd;
                    updateCellValue(page.id, property.id, {
                      dateEnd: clampedEnd,
                    });
                  }}
                  className="w-full bg-sam-surface border border-sam-border rounded px-2 py-1 text-xs"
                />
              </div>
              {(cell?.dateStart || cell?.dateEnd) && (
                <button
                  type="button"
                  onClick={() =>
                    updateCellValue(page.id, property.id, {
                      dateStart: null,
                      dateEnd: null,
                      hasReminder: false,
                    })
                  }
                  className="text-[10px] text-sam-danger hover:underline"
                >
                  Limpar data
                </button>
              )}
              <button
                type="button"
                disabled={!cell?.dateStart}
                onClick={() => {
                  if (!cell?.dateStart) return;
                  const nextRem = !cell?.hasReminder;
                  updateCellValue(page.id, property.id, { hasReminder: nextRem });
                  if (nextRem) {
                    addReminder({
                      pageId: page.id,
                      remindAt: `${cell.dateStart}T09:00:00`,
                      label: `${page.title} (${property.name})`,
                    });
                  }
                }}
                className={cn(
                  "w-full py-1 px-2 rounded flex items-center justify-between border",
                  cell?.hasReminder
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-500"
                    : "border-sam-border text-sam-ink-secondary"
                )}
              >
                <span className="flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5" />
                  Lembrete às 09:00
                </span>
                <span>{cell?.hasReminder ? "Ativo" : "Off"}</span>
              </button>
          </CellPopoverPortal>
        )}
      </div>
    );
  }

  // 9. PESSOA (PERSON)
  if (property.type === "PERSON") {
    const uids = cell?.userIds ?? [];
    return (
      <div className="relative">
        <div
          onClick={() => setPopoverOpen((v) => !v)}
          className="flex items-center gap-1 flex-wrap cursor-pointer"
        >
          {uids.length === 0 ? (
            <span className="text-[11px] text-sam-ink-faint">+ Pessoa...</span>
          ) : (
            uids.map((uid) => {
              const u = users.find((x) => x.id === uid);
              if (!u) return null;
              return (
                <span
                  key={uid}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-sam-subtle text-[10px] font-medium text-sam-ink-primary"
                >
                  <span
                    style={{ backgroundColor: u.avatarColor }}
                    className="w-3.5 h-3.5 rounded-full text-white text-[9px] flex items-center justify-center"
                  >
                    {u.name[0]}
                  </span>
                  {u.name.split(" ")[0]}
                </span>
              );
            })
          )}
        </div>

        {popoverOpen && (
          <CellPopoverPortal
            anchorRef={popoverAnchorRef}
            onClose={() => setPopoverOpen(false)}
            className="w-48 rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float p-1.5 space-y-1 text-xs"
          >
              {users.map((u) => {
                const active = uids.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? uids.filter((x) => x !== u.id)
                        : [...uids, u.id];
                      updateCellValue(page.id, property.id, { userIds: next });
                    }}
                    className="w-full text-left px-2 py-1 rounded hover:bg-sam-subtle flex items-center justify-between text-sam-ink-primary"
                  >
                    <span>{u.name}</span>
                    {active && <span className="text-sam-accent">✓</span>}
                  </button>
                );
              })}
          </CellPopoverPortal>
        )}
      </div>
    );
  }

  // 10. RELAÇÃO BIDIRECIONAL ENTRE BANCOS DE DADOS (RELATION)
  if (property.type === "RELATION") {
    const relIds = cell?.relationPageIds ?? [];
    const targetDbId = property.relationTargetDatabaseId ?? database.id;
    const candidateItems = pages.filter(
      (p) =>
        p.parentDatabaseId === targetDbId &&
        !p.isInTrash &&
        p.id !== page.id
    );

    return (
      <div ref={popoverAnchorRef} className="relative">
        <div
          onClick={() => setPopoverOpen((v) => !v)}
          className="flex items-center gap-1 flex-wrap cursor-pointer min-h-[22px]"
        >
          {relIds.length === 0 ? (
            <span className="text-[11px] text-sam-ink-faint flex items-center gap-1">
              <Link2 className="w-3 h-3" /> Vincular...
            </span>
          ) : (
            relIds.map((rid) => {
              const rp = pages.find((p) => p.id === rid);
              if (!rp) return null;
              return (
                <span
                  key={rid}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSidePeekPageId(rp.id);
                  }}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sam-accent-soft text-sam-accent text-[10px] font-medium hover:underline"
                >
                  <SamPageIcon
                    kind={rp.kind}
                    iconValue={rp.iconValue}
                    className="w-3 h-3 shrink-0"
                  />
                  <span>{rp.title}</span>
                </span>
              );
            })
          )}
        </div>

        {popoverOpen && (
          <CellPopoverPortal
            anchorRef={popoverAnchorRef}
            onClose={() => setPopoverOpen(false)}
            className="w-60 max-h-56 overflow-y-auto rounded-sam-md bg-sam-elevated border border-sam-border shadow-sam-float p-1.5 space-y-1 text-xs"
          >
              <div className="px-2 py-1 text-[10px] font-semibold uppercase text-sam-ink-muted">
                Relacionar itens
              </div>
              {candidateItems.map((cand) => {
                const linked = relIds.includes(cand.id);
                return (
                  <button
                    key={cand.id}
                    type="button"
                    onClick={() => {
                      const next = linked
                        ? relIds.filter((x) => x !== cand.id)
                        : [...relIds, cand.id];
                      updateCellValue(page.id, property.id, {
                        relationPageIds: next,
                      });
                    }}
                    className="w-full text-left px-2 py-1.5 rounded hover:bg-sam-subtle flex items-center justify-between gap-2"
                  >
                    <span className="flex items-center gap-1.5 truncate text-sam-ink-primary">
                      <SamPageIcon
                        kind={cand.kind}
                        iconValue={cand.iconValue}
                        className="w-3.5 h-3.5 shrink-0 text-sam-ink-muted"
                      />
                      <span className="truncate">{cand.title}</span>
                    </span>
                    {linked && (
                      <span className="text-sam-accent font-bold">✓</span>
                    )}
                  </button>
                );
              })}
          </CellPopoverPortal>
        )}
      </div>
    );
  }

  // 11. ROLLUP & FÓRMULA (Calculados Dinamicamente)
  if (property.type === "ROLLUP" || property.type === "FORMULA") {
    const computed = evaluateRowComputedProperty({
      page,
      property,
      allProperties: properties,
      allPages: pages,
      cellValues,
    });
    return (
      <span className="text-xs font-mono text-sam-ink-primary bg-sam-subtle/60 px-1.5 py-0.5 rounded">
        {computed.display || "—"}
      </span>
    );
  }

  // 12. PROPRIEDADES DE IA (AI AUTOFILL — Spec 3.D.4)
  if (
    property.type === "AI_SUMMARY" ||
    property.type === "AI_KEYWORDS" ||
    property.type === "AI_CUSTOM_PROMPT"
  ) {
    const isGenerating = cell?.aiStatus === "GENERATING";
    return (
      <div className="group/ai flex items-center justify-between gap-1.5 w-full">
        <span className="text-[11px] text-sam-ink-secondary truncate flex-1">
          {isGenerating ? (
            <span className="inline-flex items-center gap-1 text-sam-ai">
              <Loader2 className="w-3 h-3 animate-spin" /> Gerando...
            </span>
          ) : (
            cell?.text || (
              <span className="text-sam-ink-faint italic">Auto-IA...</span>
            )
          )}
        </span>
        <button
          type="button"
          disabled={isGenerating}
          onClick={() =>
            runAiAutofillProperty(database.id, property.id, page.id)
          }
          className="opacity-70 group-hover/ai:opacity-100 p-1 rounded hover:bg-sam-ai-soft text-sam-ai shrink-0"
          title="Atualizar célula com IA baseada no conteúdo da página do item"
        >
          <Sparkles className="w-3 h-3" />
        </button>
      </div>
    );
  }

  // 13. ARQUIVOS E MÍDIA (FILES — Upload real do aparelho + Link externo)
  if (property.type === "FILES") {
    const files = cell?.files ?? [];
    return (
      <div className="flex items-center gap-1 flex-wrap">
        {files.map((f) => (
          <DatabaseFileChip
            key={f.id}
            name={f.name}
            url={f.url}
            onRemove={() =>
              updateCellValue(page.id, property.id, {
                files: files.filter((x) => x.id !== f.id),
              })
            }
          />
        ))}
        <button
          type="button"
          onClick={() => fileUploadRef.current?.click()}
          className="p-0.5 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-accent"
          title="Enviar arquivo do aparelho"
        >
          <Upload className="w-3 h-3" />
        </button>
        <input
          ref={fileUploadRef}
          type="file"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            showToast(`Enviando "${file.name}"...`);
            const uploaded = await uploadSamFile(file);
            if (!uploaded.ok) {
              showToast(uploaded.error);
              return;
            }
            updateCellValue(page.id, property.id, {
              files: [
                ...files,
                {
                  id: generateId("file"),
                  name: uploaded.fileName,
                  url: uploaded.url,
                  mimeType: uploaded.mimeType,
                  sizeBytes: uploaded.sizeBytes,
                },
              ],
            });
            showToast(`"${uploaded.fileName}" anexado!`);
          }}
        />
        <button
          type="button"
          onClick={async () => {
            const url = await samPrompt({
              title: "Anexar link de arquivo",
              placeholder: "https://...",
              inputType: "url",
              confirmLabel: "Anexar",
            });
            if (!url?.trim()) return;
            const safeUrl = sanitizeHrefUrl(url);
            if (safeUrl === "#") return;
            updateCellValue(page.id, property.id, {
              files: [
                ...files,
                {
                  id: generateId("file"),
                  name: safeUrl.split("/").pop() || "anexo",
                  url: safeUrl,
                  mimeType: "application/octet-stream",
                },
              ],
            });
          }}
          className="p-0.5 rounded hover:bg-sam-subtle text-sam-ink-muted hover:text-sam-accent"
          title="Anexar por link"
        >
          <Plus className="w-3 h-3" />
        </button>
      </div>
    );
  }

  // 14. URL, EMAIL, TELEFONE & TEXTO
  return (
    <div className="flex items-center gap-1 w-full">
      <input
        type={
          property.type === "EMAIL"
            ? "email"
            : property.type === "URL"
              ? "url"
              : "text"
        }
        value={cell?.text ?? ""}
        onChange={(e) =>
          updateCellValue(page.id, property.id, { text: e.target.value })
        }
        placeholder="—"
        className="w-full bg-transparent text-xs text-sam-ink-primary focus:outline-none truncate"
      />
      {property.type === "URL" && cell?.text && (
        <a
          href={sanitizeHrefUrl(cell.text)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sam-accent shrink-0"
        >
          <ExternalLink className="w-3 h-3" />
        </a>
      )}
      {property.type === "EMAIL" && cell?.text && (
        <a
          href={`mailto:${cell.text.replace(/[\r\n\s]+/g, "")}`}
          className="text-sam-accent shrink-0"
        >
          <Mail className="w-3 h-3" />
        </a>
      )}
      {property.type === "PHONE" && cell?.text && (
        <a
          href={`tel:${cell.text.replace(/[^0-9+*#(),;-]/g, "")}`}
          className="text-sam-accent shrink-0"
        >
          <Phone className="w-3 h-3" />
        </a>
      )}
    </div>
  );
}

function DatabaseFileChip({
  name,
  url,
  onRemove,
}: {
  name: string;
  url: string;
  onRemove: () => void;
}) {
  const resolved = useResolvedMediaUrl(url);
  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sam-subtle text-[10px] text-sam-accent">
      <a
        href={sanitizeHrefUrl(resolved || url)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 hover:underline"
      >
        <Paperclip className="w-2.5 h-2.5 shrink-0" />
        <span className="max-w-[90px] truncate">{name}</span>
      </a>
      <button
        type="button"
        onClick={onRemove}
        className="text-sam-ink-muted hover:text-sam-danger"
        title="Remover anexo"
      >
        <X className="w-2.5 h-2.5" />
      </button>
    </span>
  );
}
