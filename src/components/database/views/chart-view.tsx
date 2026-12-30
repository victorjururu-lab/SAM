"use client";

import React, { useMemo } from "react";
import { BarChart3, PieChart, TrendingUp } from "lucide-react";
import { useWorkspaceStore } from "@/stores/workspace-store";
import type { SharedViewProps } from "@/components/database/views/all-database-views";
import { cn } from "@/lib/utils/cn";

const CHART_PALETTE = [
  "#6366f1",
  "#14b8a6",
  "#f59e0b",
  "#10b981",
  "#ec4899",
  "#8b5cf6",
  "#0ea5e9",
];

type ChartStyle = "BAR" | "DONUT" | "LINE";
type MetricMode = "COUNT" | "SUM" | "AVG";

export function DatabaseChartView({
  view,
  items,
  properties,
}: SharedViewProps) {
  const { cellValues, updateDatabaseView } = useWorkspaceStore();

  const groupableProps = properties.filter(
    (p) => p.type === "STATUS" || p.type === "SELECT" || p.type === "MULTI_SELECT"
  );
  const numericProps = properties.filter((p) => p.type === "NUMBER");

  const groupProp =
    groupableProps.find((p) => p.id === view.groupByPropertyId) ??
    groupableProps[0];

  const chartType =
    ((view.layoutOptions?.chartType as ChartStyle) || "BAR");
  const metricMode =
    ((view.layoutOptions?.metricMode as MetricMode) ||
      (numericProps.length > 0 ? "SUM" : "COUNT"));
  const metricProp =
    numericProps.find(
      (p) => p.id === (view.layoutOptions?.metricPropertyId as string)
    ) ?? numericProps[0];

  const series = useMemo(() => {
    if (!groupProp) {
      return [
        {
          id: "__TOTAL__",
          label: "Total de itens",
          value: items.length,
          color: CHART_PALETTE[0],
        },
      ];
    }

    const buckets = new Map<string, { label: string; nums: number[]; count: number }>();
    groupProp.options.forEach((opt) => {
      buckets.set(opt.id, { label: opt.name, nums: [], count: 0 });
    });
    buckets.set("__NONE__", { label: "Sem categoria", nums: [], count: 0 });

    for (const item of items) {
      const gCell = cellValues[item.id]?.[groupProp.id];
      const optIds =
        groupProp.type === "MULTI_SELECT"
          ? gCell?.optionIds?.length
            ? gCell.optionIds
            : ["__NONE__"]
          : [gCell?.optionId ?? "__NONE__"];

      const rawNum = metricProp
        ? cellValues[item.id]?.[metricProp.id]?.number
        : undefined;
      const hasNum = typeof rawNum === "number" && Number.isFinite(rawNum);

      for (const oid of optIds) {
        const b = buckets.get(oid) ?? buckets.get("__NONE__")!;
        b.count += 1;
        if (hasNum) {
          b.nums.push(rawNum);
        }
      }
    }

    const result: Array<{ id: string; label: string; value: number; color: string }> = [];
    let cIdx = 0;
    for (const [key, b] of buckets.entries()) {
      if (key === "__NONE__" && b.count === 0) continue;
      let val = b.count;
      if (metricMode === "SUM" && metricProp) {
        val = b.nums.reduce((a, n) => a + n, 0);
      } else if (metricMode === "AVG" && metricProp) {
        val =
          b.nums.length > 0
            ? Number(
                (b.nums.reduce((a, n) => a + n, 0) / b.nums.length).toFixed(1)
              )
            : 0;
      }
      result.push({
        id: key,
        label: b.label,
        value: val,
        color:
          key === "__NONE__"
            ? "#94a3b8"
            : CHART_PALETTE[cIdx % CHART_PALETTE.length],
      });
      if (key !== "__NONE__") cIdx++;
    }

    return result;
  }, [cellValues, groupProp, items, metricMode, metricProp]);

  const totalValue = series.reduce((acc, s) => acc + s.value, 0);
  const totalAbsValue = series.reduce((acc, s) => acc + Math.abs(s.value), 0);
  const maxAbsValue = Math.max(1, ...series.map((s) => Math.abs(s.value)));
  const minValue = Math.min(0, ...series.map((s) => s.value));
  const maxValue = Math.max(1, ...series.map((s) => s.value));
  const valueRange = Math.max(1, maxValue - minValue);
  const hasNegativeValues = series.some((s) => s.value < 0);

  const setOption = (patch: Record<string, unknown>) =>
    updateDatabaseView(view.id, {
      layoutOptions: { ...view.layoutOptions, ...patch },
    });

  return (
    <div className="rounded-sam-xl bg-sam-elevated border border-sam-border p-5 space-y-5">
      {/* Barra Simples de Configuração do Gráfico */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-sam-border text-xs">
        <div className="flex items-center gap-1 bg-sam-surface border border-sam-border rounded-sam-md p-1">
          <button
            type="button"
            onClick={() => setOption({ chartType: "BAR" })}
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium",
              chartType === "BAR"
                ? "bg-sam-accent text-white"
                : "text-sam-ink-secondary hover:bg-sam-subtle"
            )}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Barras
          </button>
          <button
            type="button"
            onClick={() => setOption({ chartType: "DONUT" })}
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium",
              chartType === "DONUT"
                ? "bg-sam-accent text-white"
                : "text-sam-ink-secondary hover:bg-sam-subtle"
            )}
          >
            <PieChart className="w-3.5 h-3.5" />
            Rosca / Pizza
          </button>
          <button
            type="button"
            onClick={() => setOption({ chartType: "LINE" })}
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium",
              chartType === "LINE"
                ? "bg-sam-accent text-white"
                : "text-sam-ink-secondary hover:bg-sam-subtle"
            )}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            Linha
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {groupableProps.length > 0 && (
            <label className="flex items-center gap-1.5 text-sam-ink-muted">
              <span>Agrupar por:</span>
              <select
                value={groupProp?.id ?? ""}
                onChange={(e) =>
                  updateDatabaseView(view.id, {
                    groupByPropertyId: e.target.value,
                  })
                }
                className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-sam-ink-primary"
              >
                {groupableProps.map((gp) => (
                  <option key={gp.id} value={gp.id}>
                    {gp.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex items-center gap-1.5 text-sam-ink-muted">
            <span>Medir:</span>
            <select
              value={metricMode}
              onChange={(e) => setOption({ metricMode: e.target.value })}
              className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-sam-ink-primary"
            >
              <option value="COUNT">Quantidade de itens</option>
              {numericProps.length > 0 && (
                <>
                  <option value="SUM">Soma de valores</option>
                  <option value="AVG">Média de valores</option>
                </>
              )}
            </select>
          </label>

          {metricMode !== "COUNT" && numericProps.length > 0 && (
            <select
              value={metricProp?.id ?? ""}
              onChange={(e) => setOption({ metricPropertyId: e.target.value })}
              className="bg-sam-surface border border-sam-border rounded px-2 py-1 text-sam-ink-primary"
            >
              {numericProps.map((np) => (
                <option key={np.id} value={np.id}>
                  {np.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Renderização Visual dos Gráficos */}
      {chartType === "BAR" && (
        <div className="space-y-3 py-2">
          {series.map((s) => {
            const widthPct =
              s.value === 0
                ? 0
                : Math.max(
                    3,
                    Math.round((Math.abs(s.value) / maxAbsValue) * 100)
                  );
            const sharePct =
              totalAbsValue > 0
                ? Math.round((Math.abs(s.value) / totalAbsValue) * 100)
                : 0;
            return (
              <div key={s.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-sam-ink-primary">
                    {s.label}
                  </span>
                  <span className="font-mono text-sam-ink-secondary">
                    {s.value.toLocaleString("pt-BR")}{" "}
                    <span className="text-sam-ink-muted text-[11px]">
                      ({sharePct}%)
                    </span>
                  </span>
                </div>
                <div className="h-6 w-full rounded-sam-sm bg-sam-surface overflow-hidden">
                  <div
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: s.value < 0 ? "#ef4444" : s.color,
                    }}
                    className="h-full rounded-sam-sm transition-all duration-500"
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {chartType === "DONUT" && (
        <div className="flex flex-col md:flex-row items-center justify-center gap-8 py-4">
          <svg width="210" height="210" viewBox="0 0 210 210">
            {(() => {
              const r = 74;
              const circ = 2 * Math.PI * r;
              let accOffset = 0;
              return series.map((s) => {
                const magnitude = Math.abs(s.value);
                const frac = totalAbsValue > 0 ? magnitude / totalAbsValue : 0;
                const seg = Math.max(0, Math.min(circ, frac * circ));
                const dashArray = `${seg} ${Math.max(0, circ - seg)}`;
                const dashOffset = -accOffset;
                accOffset += seg;
                return (
                  <circle
                    key={s.id}
                    cx="105"
                    cy="105"
                    r={r}
                    fill="none"
                    stroke={s.value < 0 ? "#ef4444" : s.color}
                    strokeWidth="26"
                    strokeDasharray={dashArray}
                    strokeDashoffset={dashOffset}
                    transform="rotate(-90 105 105)"
                  />
                );
              });
            })()}
            <text
              x="105"
              y="101"
              textAnchor="middle"
              className="fill-sam-ink-primary text-lg font-bold"
            >
              {totalValue.toLocaleString("pt-BR")}
            </text>
            <text
              x="105"
              y="119"
              textAnchor="middle"
              className="fill-sam-ink-muted text-[11px]"
            >
              {hasNegativeValues ? "Saldo" : "Total"}
            </text>
          </svg>

          <div className="space-y-2 text-xs min-w-[200px]">
            {series.map((s) => {
              const pct =
                totalAbsValue > 0
                  ? Math.round((Math.abs(s.value) / totalAbsValue) * 100)
                  : 0;
              return (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-4"
                >
                  <span className="flex items-center gap-2 text-sam-ink-primary font-medium">
                    <span
                      style={{
                        backgroundColor: s.value < 0 ? "#ef4444" : s.color,
                      }}
                      className="w-3 h-3 rounded-full shrink-0"
                    />
                    {s.label}
                  </span>
                  <span className="font-mono text-sam-ink-secondary">
                    {s.value.toLocaleString("pt-BR")} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {chartType === "LINE" && (
        <div className="py-2 overflow-x-auto">
          <svg viewBox="0 0 640 240" className="w-full min-w-[420px] h-56 overflow-hidden">
            {/* Linhas horizontais de referência */}
            {[0, 0.25, 0.5, 0.75, 1].map((step) => {
              const y = 195 - step * 155;
              return (
                <line
                  key={step}
                  x1="45"
                  y1={y}
                  x2="610"
                  y2={y}
                  stroke="hsl(var(--sam-border))"
                  strokeDasharray="3 3"
                />
              );
            })}

            {hasNegativeValues && (
              <line
                x1="45"
                y1={195 - ((0 - minValue) / valueRange) * 155}
                x2="610"
                y2={195 - ((0 - minValue) / valueRange) * 155}
                stroke="hsl(var(--sam-ink-muted))"
                strokeWidth="1"
                strokeOpacity="0.5"
              />
            )}

            {(() => {
              if (series.length === 0) return null;
              const pts = series.map((s, idx) => {
                const x =
                  series.length === 1
                    ? 325
                    : 65 + (idx / (series.length - 1)) * 520;
                const y = 195 - ((s.value - minValue) / valueRange) * 155;
                return { ...s, x, y };
              });
              const poly = pts.map((p) => `${p.x},${p.y}`).join(" ");

              return (
                <>
                  <polyline
                    fill="none"
                    stroke="hsl(var(--sam-accent))"
                    strokeWidth="3"
                    points={poly}
                  />
                  {pts.map((p) => (
                    <g key={p.id}>
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r="5.5"
                        fill={p.color}
                        stroke="hsl(var(--sam-elevated))"
                        strokeWidth="2"
                      />
                      <text
                        x={p.x}
                        y={p.y - 11}
                        textAnchor="middle"
                        className="fill-sam-ink-primary text-[11px] font-semibold"
                      >
                        {p.value.toLocaleString("pt-BR")}
                      </text>
                      <text
                        x={p.x}
                        y="220"
                        textAnchor="middle"
                        className="fill-sam-ink-muted text-[11px]"
                      >
                        {p.label}
                      </text>
                    </g>
                  ))}
                </>
              );
            })()}
          </svg>
        </div>
      )}
    </div>
  );
}
