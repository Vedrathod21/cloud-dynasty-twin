import React from "react";
import { AlertCircle } from "lucide-react";

export function Card({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`cd-glass rounded-[14px] border border-[#D8D5CC] dark:border-[#252F3D] bg-white/90 dark:bg-[#101827]/85 backdrop-blur-md p-5 shadow-[0_10px_34px_rgba(8,15,29,0.05)] dark:shadow-[0_20px_60px_rgba(0,0,0,0.34)] ${className}`}
    >
      {children}
    </section>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
  kicker,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  kicker?: string;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-3.5 border-b border-[#D8D5CC] dark:border-[#252F3D]">
      <div>
        {kicker && (
          <p className="num text-[11px] uppercase tracking-[0.14em] text-[#8E6F38] dark:text-[#C8A96B] mb-1">
            {kicker}
          </p>
        )}
        <h2 className="font-dynasty text-2xl sm:text-[26px] font-semibold tracking-tight text-[#080F1D] dark:text-[#F4F3EF]">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-1 text-xs sm:text-sm text-[#566378] dark:text-[#929CAB]">
            {subtitle}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function KpiTile({
  label,
  value,
  delta,
  deltaPositive,
  detail,
}: {
  label: string;
  value: string;
  delta?: string;
  deltaPositive?: boolean;
  detail: string;
}) {
  return (
    <Card className="flex flex-col justify-between gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="num text-[11px] font-medium tracking-[0.08em] uppercase text-[#566378] dark:text-[#929CAB]">
          {label}
        </span>
        {delta && (
          <span
            className={`num text-xs font-medium ${
              deltaPositive === undefined
                ? "text-[#8E6F38] dark:text-[#C8A96B]"
                : deltaPositive
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-700 dark:text-rose-400"
            }`}
          >
            {delta}
          </span>
        )}
      </div>
      <div className="num text-2xl sm:text-[28px] font-semibold tracking-tight text-[#080F1D] dark:text-[#F4F3EF]">
        {value}
      </div>
      <div className="text-xs text-[#566378] dark:text-[#929CAB]">{detail}</div>
    </Card>
  );
}

export function SkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="h-28 rounded-[14px] border border-[#D8D5CC] dark:border-[#252F3D] bg-[#EAE8E1]/80 dark:bg-[#080F1D]/80 animate-pulse"
        />
      ))}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-4 rounded-[14px] border border-rose-300 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-900 dark:text-rose-200"
    >
      <div className="flex items-center gap-2.5">
        <AlertCircle className="h-4 w-4 shrink-0 text-rose-700 dark:text-rose-400" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 rounded-lg border border-rose-300 dark:border-rose-700 px-3 py-1 text-xs font-medium hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="text-center py-12">
      <p className="font-dynasty text-lg font-semibold text-[#080F1D] dark:text-[#F4F3EF]">
        {title}
      </p>
      <p className="mt-1.5 text-sm text-[#566378] dark:text-[#929CAB] max-w-md mx-auto">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}

export function fmtMoney(val: number): string {
  const sign = val < 0 ? "-" : "";
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${Math.round(abs / 1_000).toLocaleString("en-US")}K`;
  return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
}

export function fmtPct(val: number, digits = 1): string {
  return `${(val * 100).toFixed(digits)}%`;
}
