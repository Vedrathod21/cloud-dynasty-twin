import React from "react";
import { GraphEdge, GraphNode } from "../api/client";
import { fmtMoney, fmtPct } from "./UiPrimitives";

export function DualLineChart({
  title,
  primary,
  baseline,
  primaryLabel,
  baselineLabel,
  yUnit = "",
  height = 220,
}: {
  title?: string;
  primary: number[];
  baseline: number[];
  primaryLabel: string;
  baselineLabel: string;
  yUnit?: string;
  height?: number;
}) {
  const width = 640;
  const pad = { top: 18, right: 16, bottom: 28, left: 48 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const allVals = [...primary, ...baseline].filter((v) => Number.isFinite(v));
  const maxVal = Math.max(1, ...allVals) * 1.08;
  const n = Math.max(primary.length, baseline.length, 2);

  const toPath = (arr: number[]) =>
    arr
      .map((v, i) => {
        const x = pad.left + (i / Math.max(1, arr.length - 1)) * innerW;
        const y = pad.top + innerH - (v / maxVal) * innerH;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        {title && (
          <span className="text-xs font-medium text-[#080F1D] dark:text-[#D9E0E8]">
            {title}
          </span>
        )}
        <div className="flex items-center gap-4 text-xs text-[#566378] dark:text-[#929CAB]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 bg-[#315D91] dark:bg-[#7CA7DD] inline-block" />
            {primaryLabel}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 border-t-2 border-dashed border-[#929CAB] dark:border-[#C8A96B] inline-block" />
            {baselineLabel}
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
        {ticks.map((t) => {
          const y = pad.top + innerH - t * innerH;
          const labelVal = Math.round(maxVal * t);
          return (
            <g key={t}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                className="stroke-[#E3E0D7] dark:stroke-[#252F3D]"
                strokeWidth={1}
              />
              <text
                x={pad.left - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-[#566378] dark:fill-[#929CAB] text-[10px] font-mono"
              >
                {labelVal.toLocaleString("en-US")}
                {yUnit}
              </text>
            </g>
          );
        })}

        {[0, 45, 90, 135, 179].map((day) => {
          const x = pad.left + (day / Math.max(1, n - 1)) * innerW;
          return (
            <text
              key={day}
              x={x}
              y={height - 6}
              textAnchor="middle"
              className="fill-[#566378] dark:fill-[#929CAB] text-[10px] font-mono"
            >
              D{day + 1}
            </text>
          );
        })}

        <path
          d={toPath(baseline)}
          fill="none"
          className="stroke-[#929CAB] dark:stroke-[#C8A96B]/75"
          strokeWidth={1.75}
          strokeDasharray="4 4"
        />
        <path
          d={toPath(primary)}
          fill="none"
          className="stroke-[#315D91] dark:stroke-[#7CA7DD]"
          strokeWidth={2.25}
        />
      </svg>
    </div>
  );
}

export function TornadoChart({
  rows,
}: {
  rows: Array<{
    parameter: string;
    label: string;
    low_label: string;
    high_label: string;
    base_profit: number;
    low_profit: number;
    high_profit: number;
    profit_swing: number;
  }>;
}) {
  const maxSwing = Math.max(
    1,
    ...rows.flatMap((r) => [
      Math.abs(r.low_profit - r.base_profit),
      Math.abs(r.high_profit - r.base_profit),
    ])
  );

  return (
    <div className="space-y-3">
      {rows.map((r) => {
        const dLow = r.low_profit - r.base_profit;
        const dHigh = r.high_profit - r.base_profit;
        const leftPct = Math.max(0, -Math.min(dLow, dHigh)) / maxSwing;
        const rightPct = Math.max(0, Math.max(dLow, dHigh)) / maxSwing;

        return (
          <div key={r.parameter} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#080F1D] dark:text-[#D9E0E8]">
                {r.label}
              </span>
              <span className="num text-[#566378] dark:text-[#929CAB]">
                {r.low_label} to {r.high_label} · Swing {fmtMoney(r.profit_swing)}
              </span>
            </div>
            <div className="grid grid-cols-2 items-center h-5 rounded bg-[#EAE8E1] dark:bg-[#080F1D] overflow-hidden">
              <div className="flex justify-end h-full border-r border-[#C8C3B8] dark:border-[#252F3D]">
                <div
                  className="h-full bg-rose-600/80 dark:bg-rose-500/80"
                  style={{ width: `${Math.min(100, leftPct * 100)}%` }}
                  title={`Downside: ${fmtMoney(Math.min(dLow, dHigh))}`}
                />
              </div>
              <div className="flex justify-start h-full">
                <div
                  className="h-full bg-emerald-600/80 dark:bg-emerald-500/80"
                  style={{ width: `${Math.min(100, rightPct * 100)}%` }}
                  title={`Upside: +${fmtMoney(Math.max(dLow, dHigh))}`}
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CashflowBarsChart({
  buckets,
}: {
  buckets: Array<{
    month: number;
    net_cashflow: number;
    cumulative_cashflow: number;
  }>;
}) {
  const width = 640;
  const height = 220;
  const pad = { top: 20, right: 20, bottom: 28, left: 56 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const vals = buckets.flatMap((b) => [b.net_cashflow, b.cumulative_cashflow, 0]);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals, 1);
  const span = Math.max(1, maxV - minV);
  const yOf = (v: number) => pad.top + ((maxV - v) / span) * innerH;
  const zeroY = yOf(0);
  const barW = Math.min(40, innerW / Math.max(1, buckets.length) - 16);

  const linePath = buckets
    .map((b, i) => {
      const cx =
        pad.left + ((i + 0.5) / Math.max(1, buckets.length)) * innerW;
      return `${i === 0 ? "M" : "L"}${cx.toFixed(1)},${yOf(b.cumulative_cashflow).toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
      <line
        x1={pad.left}
        x2={width - pad.right}
        y1={zeroY}
        y2={zeroY}
        className="stroke-[#C8C3B8] dark:stroke-[#252F3D]"
        strokeWidth={1}
      />
      <text
        x={pad.left - 8}
        y={pad.top + 8}
        textAnchor="end"
        className="fill-[#566378] dark:fill-[#929CAB] text-[10px] font-mono"
      >
        {fmtMoney(maxV)}
      </text>
      <text
        x={pad.left - 8}
        y={zeroY + 3}
        textAnchor="end"
        className="fill-[#566378] dark:fill-[#929CAB] text-[10px] font-mono"
      >
        $0
      </text>

      {buckets.map((b, i) => {
        const cx =
          pad.left + ((i + 0.5) / Math.max(1, buckets.length)) * innerW;
        const barTop = b.net_cashflow >= 0 ? yOf(b.net_cashflow) : zeroY;
        const barH = Math.max(2, Math.abs(yOf(b.net_cashflow) - zeroY));
        return (
          <g key={b.month}>
            <rect
              x={cx - barW / 2}
              y={barTop}
              width={barW}
              height={barH}
              rx={3}
              className={
                b.net_cashflow >= 0
                  ? "fill-[#315D91]/85 dark:fill-[#315D91]"
                  : "fill-rose-600/80 dark:fill-rose-500/80"
              }
            />
            <text
              x={cx}
              y={height - 8}
              textAnchor="middle"
              className="fill-[#566378] dark:fill-[#929CAB] text-[10px] font-mono"
            >
              M{b.month}
            </text>
          </g>
        );
      })}

      <path
        d={linePath}
        fill="none"
        className="stroke-[#9E7D3F] dark:stroke-[#C8A96B]"
        strokeWidth={2.25}
      />
    </svg>
  );
}

export function FrontierChart({
  points,
  targetFill,
}: {
  points: Array<{
    ss_mult: number;
    fill_rate: number;
    working_capital: number;
  }>;
  targetFill: number;
}) {
  const width = 600;
  const height = 210;
  const pad = { top: 18, right: 20, bottom: 28, left: 52 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const sorted = [...points].sort((a, b) => a.working_capital - b.working_capital);
  const minWc = Math.min(...sorted.map((p) => p.working_capital)) * 0.96;
  const maxWc = Math.max(...sorted.map((p) => p.working_capital), minWc + 1) * 1.02;
  const minFill = Math.max(0.5, Math.min(...sorted.map((p) => p.fill_rate)) - 0.03);
  const maxFill = 1.0;

  const xOf = (wc: number) =>
    pad.left + ((wc - minWc) / Math.max(1, maxWc - minWc)) * innerW;
  const yOf = (fr: number) =>
    pad.top + innerH - ((fr - minFill) / Math.max(0.01, maxFill - minFill)) * innerH;

  const path = sorted
    .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.working_capital).toFixed(1)},${yOf(p.fill_rate).toFixed(1)}`)
    .join(" ");

  const targetY = yOf(targetFill);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
      <line
        x1={pad.left}
        x2={width - pad.right}
        y1={targetY}
        y2={targetY}
        className="stroke-[#9E7D3F] dark:stroke-[#C8A96B]"
        strokeDasharray="4 4"
        strokeWidth={1.25}
      />
      <text
        x={width - pad.right}
        y={targetY - 5}
        textAnchor="end"
        className="fill-[#8E6F38] dark:fill-[#C8A96B] text-[10px] font-mono"
      >
        Target {fmtPct(targetFill, 0)}
      </text>

      <path
        d={path}
        fill="none"
        className="stroke-[#315D91] dark:stroke-[#7CA7DD]"
        strokeWidth={2}
      />
      {sorted.map((p) => (
        <g key={p.ss_mult}>
          <circle
            cx={xOf(p.working_capital)}
            cy={yOf(p.fill_rate)}
            r={4}
            className="fill-[#315D91] dark:fill-[#7CA7DD] stroke-white dark:stroke-[#080F1D]"
            strokeWidth={1.5}
          />
          <text
            x={xOf(p.working_capital)}
            y={yOf(p.fill_rate) - 8}
            textAnchor="middle"
            className="fill-[#566378] dark:fill-[#929CAB] text-[9px] font-mono"
          >
            {p.ss_mult}x
          </text>
        </g>
      ))}

      <text
        x={pad.left}
        y={height - 6}
        className="fill-[#566378] dark:fill-[#929CAB] text-[10px] font-mono"
      >
        WC {fmtMoney(minWc)}
      </text>
      <text
        x={width - pad.right}
        y={height - 6}
        textAnchor="end"
        className="fill-[#566378] dark:fill-[#929CAB] text-[10px] font-mono"
      >
        {fmtMoney(maxWc)}
      </text>
    </svg>
  );
}

export function DependencyTopologySvg({
  nodes,
  edges,
  selectedNode,
  impactMap,
  onSelectNode,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedNode: string | null;
  impactMap: Record<string, number>;
  onSelectNode: (nodeId: string) => void;
}) {
  const columns: Array<{ title: string; kinds: string[]; x: number }> = [
    { title: "Suppliers", kinds: ["supplier"], x: 95 },
    { title: "Materials", kinds: ["material"], x: 295 },
    { title: "Workstations", kinds: ["workstation"], x: 505 },
    { title: "Products", kinds: ["product"], x: 705 },
  ];

  const posMap = new Map<string, { x: number; y: number }>();
  const height = 370;

  for (const col of columns) {
    const colNodes = nodes.filter((n) => col.kinds.includes(n.kind));
    const step = (height - 70) / Math.max(1, colNodes.length);
    colNodes.forEach((n, idx) => {
      posMap.set(n.id, { x: col.x, y: 52 + step * (idx + 0.5) });
    });
  }

  return (
    <svg viewBox={`0 0 800 ${height}`} className="w-full h-auto">
      {columns.map((col) => (
        <text
          key={col.title}
          x={col.x}
          y={22}
          textAnchor="middle"
          className="fill-[#566378] dark:fill-[#929CAB] text-[11px] font-mono font-medium uppercase tracking-wider"
        >
          {col.title}
        </text>
      ))}

      {edges.map((e, i) => {
        const a = posMap.get(e.src);
        const b = posMap.get(e.dst);
        if (!a || !b) return null;
        const highlighted =
          selectedNode === e.src || selectedNode === e.dst;
        return (
          <line
            key={`${e.src}-${e.dst}-${i}`}
            x1={a.x + 62}
            y1={a.y}
            x2={b.x - 62}
            y2={b.y}
            className={
              highlighted
                ? "stroke-[#9E7D3F] dark:stroke-[#C8A96B]"
                : "stroke-[#D8D5CC] dark:stroke-[#252F3D]"
            }
            strokeWidth={highlighted ? 2 : 1}
            strokeOpacity={highlighted ? 0.95 : 0.75}
          />
        );
      })}

      {nodes.map((n) => {
        const p = posMap.get(n.id);
        if (!p) return null;
        const imp = impactMap[n.id] ?? 0;
        const isSelected = selectedNode === n.id;

        const strokeCls = isSelected
          ? "stroke-[#9E7D3F] dark:stroke-[#C8A96B]"
          : imp > 0.35
          ? "stroke-rose-600 dark:stroke-rose-400"
          : imp > 0.05
          ? "stroke-amber-600 dark:stroke-amber-400"
          : "stroke-[#C8C3B8] dark:stroke-[#252F3D]";

        return (
          <g
            key={n.id}
            transform={`translate(${p.x - 62}, ${p.y - 16})`}
            onClick={() => onSelectNode(n.id)}
            className="cursor-pointer"
          >
            <rect
              width={124}
              height={32}
              rx={8}
              className={`fill-white dark:fill-[#080F1D] ${strokeCls}`}
              strokeWidth={isSelected || imp > 0.05 ? 2 : 1}
            />
            <text
              x={8}
              y={13}
              className="fill-[#080F1D] dark:fill-[#F4F3EF] text-[10px] font-mono font-medium"
            >
              {n.id}
            </text>
            <text
              x={8}
              y={25}
              className="fill-[#566378] dark:fill-[#929CAB] text-[9px]"
            >
              {n.label.slice(0, 18)}
            </text>
            {imp > 0 && (
              <text
                x={116}
                y={13}
                textAnchor="end"
                className="fill-rose-700 dark:fill-rose-300 text-[9px] font-mono font-semibold"
              >
                -{Math.round(imp * 100)}%
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
