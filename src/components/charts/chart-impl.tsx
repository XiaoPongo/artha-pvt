"use client";

import { useMemo } from "react";
import type { CurrencyCode } from "@/types/finance";
import { formatCompact, formatMoney } from "@/lib/finance/money";
import type { ChartData } from "@/lib/app/selectors";
import { ACCENT, AXIS, GRID } from "@/config/palette";
import { cn } from "@/lib/utils/misc";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type ChartKind = "stacked" | "grouped" | "line" | "area" | "donut";

interface TooltipEntry {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
  payload?: { colour?: string; label?: string };
}

function Tip({ active, payload, label, currency }: { active?: boolean; payload?: TooltipEntry[]; label?: string | number; currency: CurrencyCode }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((entry) => (typeof entry.value === "number" ? entry.value !== 0 : true)).reverse();
  const total = rows.reduce((sum, entry) => sum + (typeof entry.value === "number" ? entry.value : 0), 0);
  return (
    <div className="rounded-xl border border-line bg-surface-2 px-3 py-2 text-xs shadow-lg shadow-black/30">
      {label !== undefined ? <p className="mb-1 font-medium text-fg">{label}</p> : null}
      {rows.map((entry, index) => (
        <div key={index} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-fg-2">
            <span className="h-2 w-2 rounded-full" style={{ background: entry.payload?.colour ?? entry.color ?? ACCENT }} aria-hidden />
            {entry.payload?.label ?? entry.name}
          </span>
          <span className="tnum font-medium text-fg">{formatMoney(Number(entry.value), currency, { hideDecimals: true })}</span>
        </div>
      ))}
      {rows.length > 1 ? (
        <div className="mt-1 flex items-center justify-between gap-4 border-t border-line pt-1">
          <span className="text-fg-3">Total</span>
          <span className="tnum font-medium text-fg">{formatMoney(total, currency, { hideDecimals: true })}</span>
        </div>
      ) : null}
    </div>
  );
}

const axisProps = { tickLine: false, axisLine: false, tick: { fill: AXIS, fontSize: 11 } };

export function ChartImpl({
  data,
  kind = "stacked",
  height = 220,
  currency = "INR",
  className,
  formatLabel,
  minimal = false
}: {
  data: ChartData;
  kind?: ChartKind;
  height?: number;
  currency?: CurrencyCode;
  className?: string;
  formatLabel?: (label: string) => string;
  /** Strips the grid and axes, for a small trend line inside a card. */
  minimal?: boolean;
}) {
  const rows = useMemo(
    () =>
      data.labels.map((label, index) => {
        const row: Record<string, string | number> = { label: formatLabel ? formatLabel(label) : label };
        for (const series of data.series) row[series.key] = series.values[index] ?? 0;
        return row;
      }),
    [data, formatLabel]
  );
  const legend = !minimal && data.series.length > 1 && kind !== "donut";
  const grid = minimal ? null : <CartesianGrid vertical={false} stroke={GRID} />;
  const xTick = minimal ? null : <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={18} />;
  const yTick = minimal ? null : <YAxis width={44} {...axisProps} tickFormatter={(value: number) => formatCompact(value, currency)} />;
  const margin = minimal ? { top: 4, right: 0, left: 0, bottom: 0 } : { top: 8, right: 8, left: 0, bottom: 0 };

  if (!data.series.length || (kind !== "donut" && !data.labels.length)) {
    return <div className="flex items-center justify-center text-xs text-fg-3" style={{ height }}>Nothing to chart in this period.</div>;
  }

  if (kind === "donut") {
    const slices = data.series.map((series) => ({ name: series.label, value: series.values[0] ?? 0, colour: series.colour }));
    const total = slices.reduce((sum, slice) => sum + slice.value, 0);
    return (
      <div className={cn("flex flex-col items-center gap-4", className)} style={{ minHeight: height }}>
        <div className="relative h-44 w-44">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={slices} dataKey="value" nameKey="name" innerRadius={62} outerRadius={86} paddingAngle={2} stroke="none" startAngle={90} endAngle={-270}>
                {slices.map((slice) => (
                  <Cell key={slice.name} fill={slice.colour} />
                ))}
              </Pie>
              <Tooltip content={<Tip currency={currency} />} />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="mono-label">Total</span>
            <span className="display-figure text-lg">{formatCompact(total, currency)}</span>
          </div>
        </div>
        <ul className="grid w-full grid-cols-2 gap-x-4 gap-y-1.5">
          {slices.slice(0, 8).map((slice) => (
            <li key={slice.name} className="flex items-center justify-between gap-2 text-xs">
              <span className="flex min-w-0 items-center gap-1.5 text-fg-2">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: slice.colour }} aria-hidden />
                <span className="truncate">{slice.name}</span>
              </span>
              <span className="tnum text-fg">{total > 0 ? `${Math.round((slice.value / total) * 100)}%` : "0%"}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const stacked = kind === "stacked";

  return (
    <div className={className}>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          {kind === "line" ? (
            <LineChart data={rows} margin={margin}>
              {grid}
              {xTick}
              {yTick}
              <Tooltip content={<Tip currency={currency} />} cursor={{ stroke: AXIS, strokeDasharray: "3 3" }} />
              {data.series.map((series) => (
                <Line key={series.key} type="monotone" dataKey={series.key} name={series.label} stroke={series.colour} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
              ))}
            </LineChart>
          ) : kind === "area" ? (
            <AreaChart data={rows} margin={margin}>
              {grid}
              {xTick}
              {yTick}
              <Tooltip content={<Tip currency={currency} />} cursor={{ stroke: AXIS, strokeDasharray: "3 3" }} />
              {data.series.map((series) => (
                <Area key={series.key} type="monotone" dataKey={series.key} name={series.label} stroke={series.colour} strokeWidth={2} fill={series.colour} fillOpacity={0.12} isAnimationActive={false} />
              ))}
            </AreaChart>
          ) : (
            <BarChart data={rows} margin={margin} barCategoryGap={stacked ? "22%" : "28%"}>
              {grid}
              {xTick}
              {yTick}
              <Tooltip content={<Tip currency={currency} />} cursor={{ fill: "rgb(243_245_239/0.05)" }} />
              {data.series.map((series, index) => (
                <Bar key={series.key} dataKey={series.key} name={series.label} stackId={stacked ? "spend" : undefined} fill={series.colour} radius={stacked ? (index === data.series.length - 1 ? [4, 4, 0, 0] : 0) : [4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
      {legend ? (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
          {data.series.map((series) => (
            <li key={series.key} className="flex items-center gap-1.5 text-xs text-fg-2">
              <span className="h-2 w-2 rounded-full" style={{ background: series.colour }} aria-hidden />
              {series.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
