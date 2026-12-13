import React, { useMemo, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import entranceImg from "../../../src/assets/images/cloud_dynasty_entrance_1797149359500.jpg";
import { RecommendationItem, RunResponse } from "../api/client";
import { DualLineChart } from "../components/Charts";
import {
  CloudDynastyEmblem,
  DynastyImage,
} from "../components/CloudDynastyEmblem";
import {
  Card,
  EmptyState,
  KpiTile,
  SectionHeader,
  fmtMoney,
  fmtPct,
} from "../components/UiPrimitives";

export function OverviewView({
  runData,
  recommendations,
  loading,
  onOpenDynasty,
}: {
  runData: RunResponse | null;
  recommendations: RecommendationItem[];
  loading: boolean;
  onOpenDynasty?: () => void;
}) {
  const [selectedMaterial, setSelectedMaterial] = useState("RM-STEEL");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");

  const materials = useMemo(
    () => (runData ? Object.keys(runData.series.inv_rm) : []),
    [runData]
  );

  const activeMat =
    materials.includes(selectedMaterial) ? selectedMaterial : materials[0] ?? "";

  const filteredRecs = useMemo(() => {
    if (priorityFilter === "all") return recommendations;
    const pNum = Number(priorityFilter);
    return recommendations.filter((r) => r.priority === pNum);
  }, [recommendations, priorityFilter]);

  if (!runData && !loading) {
    return (
      <EmptyState
        title="No Simulation Loaded"
        description="Run Monte Carlo from the top bar to populate executive KPIs, backlog trajectories, and bottleneck diagnostics."
      />
    );
  }

  if (!runData) return null;

  const s = runData.summary;
  const c = runData.comparison;

  const fillDeltaPts = (c.fill_rate.delta * 100).toFixed(1);
  const profitDeltaStr = `${c.profit.delta >= 0 ? "+" : ""}${fmtMoney(c.profit.delta)}`;
  const wcDeltaStr = `${c.working_capital.delta >= 0 ? "+" : ""}${fmtMoney(c.working_capital.delta)}`;

  return (
    <div className="space-y-6">
      {/* Compact Cloud Dynasty Entrance Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 overflow-hidden rounded-[14px] border border-[#D8D5CC] dark:border-[#252F3D] bg-white/90 dark:bg-[#080F1D]/90 backdrop-blur-md">
        <div className="lg:col-span-8 p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CloudDynastyEmblem size={22} />
              <span className="num text-[11px] uppercase tracking-[0.14em] text-[#8E6F38] dark:text-[#C8A96B]">
                Beyond Boundaries, Beyond Time
              </span>
            </div>
            {onOpenDynasty && (
              <button
                type="button"
                onClick={onOpenDynasty}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#315D91] dark:text-[#C8A96B] hover:underline whitespace-nowrap shrink-0"
              >
                Explore Seven Pillars <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div>
            <h1 className="font-dynasty text-2xl sm:text-3xl font-semibold tracking-tight text-[#080F1D] dark:text-[#F4F3EF]">
              Operational Sovereign Twin ·{" "}
              <em className="font-normal italic text-[#315D91] dark:text-[#C8A96B]">
                {runData.scenario.name}
              </em>
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#566378] dark:text-[#929CAB]">
              {runData.scenario.description} · Provenance: {runData.data_provenance}
            </p>
          </div>
        </div>
        <div className="lg:col-span-4 relative min-h-[120px]">
          <DynastyImage
            src={entranceImg}
            alt="Cloud Dynasty obsidian spire rising above silver clouds"
            fallbackTitle="Cloud Dynasty"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#080F1D]/60 via-transparent to-transparent lg:block hidden" />
        </div>
      </div>

      <SectionHeader
        kicker="Executive Telemetry"
        title={`Executive Overview · ${runData.scenario.id}`}
        subtitle="180-day Common Random Numbers Monte Carlo comparison against baseline S0"
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile
          label="On-Time Fill Rate"
          value={fmtPct(s.fill_rate?.mean ?? 0)}
          delta={
            runData.scenario.id === "S0"
              ? "Baseline"
              : `${c.fill_rate.delta >= 0 ? "+" : ""}${fillDeltaPts} pts`
          }
          deltaPositive={
            runData.scenario.id === "S0" ? undefined : c.fill_rate.delta >= 0
          }
          detail={`95% CI ${fmtPct(s.fill_rate?.ci_low ?? 0)} to ${fmtPct(
            s.fill_rate?.ci_high ?? 0
          )}`}
        />
        <KpiTile
          label="180-Day Operating Profit"
          value={fmtMoney(s.profit?.mean ?? 0)}
          delta={runData.scenario.id === "S0" ? "Baseline" : profitDeltaStr}
          deltaPositive={
            runData.scenario.id === "S0" ? undefined : c.profit.delta >= 0
          }
          detail={`Revenue ${fmtMoney(s.revenue?.mean ?? 0)} · Penalty ${fmtMoney(
            s.penalty?.mean ?? 0
          )}`}
        />
        <KpiTile
          label="Average Working Capital"
          value={fmtMoney(s.working_capital?.mean ?? 0)}
          delta={runData.scenario.id === "S0" ? "Baseline" : wcDeltaStr}
          deltaPositive={
            runData.scenario.id === "S0"
              ? undefined
              : c.working_capital.delta <= 0
          }
          detail={`Holding ${fmtMoney(s.holding?.mean ?? 0)} · OT ${Math.round(
            s.ot_hours?.mean ?? 0
          )} hrs`}
        />
        <KpiTile
          label="Plant OEE & Blockage"
          value={fmtPct(s.oee?.mean ?? 0)}
          delta={`${(s.material_blocked_days?.mean ?? 0).toFixed(1)} blocked d`}
          deltaPositive={(s.material_blocked_days?.mean ?? 0) < 3}
          detail={`Downtime ${(s.downtime_hours?.mean ?? 0).toFixed(
            1
          )} hrs · Avg backlog ${Math.round(s.avg_backlog?.mean ?? 0)}`}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <DualLineChart
            title="180-Day Order Backlog Trajectory (Units)"
            primary={runData.series.backlog}
            baseline={runData.series.base_backlog}
            primaryLabel={runData.scenario.id}
            baselineLabel="S0 Baseline"
          />
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3 mb-2">
            <span className="text-xs font-medium text-[#080F1D] dark:text-[#D9E0E8]">
              Raw Material On-Hand Trajectory
            </span>
            <select
              aria-label="Select raw material trajectory"
              value={activeMat}
              onChange={(e) => setSelectedMaterial(e.target.value)}
              className="num rounded-[10px] border border-[#D8D5CC] dark:border-[#252F3D] bg-white dark:bg-[#080F1D] px-2.5 py-1 text-xs text-[#080F1D] dark:text-[#D9E0E8]"
            >
              {materials.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          {activeMat && (
            <DualLineChart
              primary={runData.series.inv_rm[activeMat] ?? []}
              baseline={runData.series.base_inv_rm[activeMat] ?? []}
              primaryLabel={`${activeMat} (${runData.scenario.id})`}
              baselineLabel={`${activeMat} (S0)`}
            />
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <Card className="lg:col-span-2">
          <h3 className="font-dynasty text-lg font-semibold text-[#080F1D] dark:text-[#F4F3EF]">
            Ranked Operational Bottlenecks
          </h3>
          <p className="mt-0.5 text-xs text-[#566378] dark:text-[#929CAB]">
            Highest constraint pressure across simulated 180-day horizon
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#D8D5CC] dark:border-[#252F3D] text-[#566378] dark:text-[#929CAB] uppercase tracking-wider">
                  <th className="py-2 pr-3 font-medium">Constraint</th>
                  <th className="py-2 pr-3 font-medium">Kind</th>
                  <th className="py-2 text-right font-medium">Unmet Units (180d)</th>
                </tr>
              </thead>
              <tbody>
                {runData.bottlenecks.map((b) => {
                  const [kind, ...rest] = b.constraint.split(":");
                  const resource = rest.join(":") || b.constraint;
                  return (
                    <tr
                      key={b.constraint}
                      className="border-b border-[#E3E0D7] dark:border-[#252F3D]/60"
                    >
                      <td className="py-2.5 pr-3 font-mono font-medium text-[#080F1D] dark:text-[#F4F3EF]">
                        {resource}
                      </td>
                      <td className="py-2.5 pr-3 text-[#566378] dark:text-[#929CAB]">
                        {kind === "MAT"
                          ? "Material"
                          : kind === "CAP"
                          ? "Machine"
                          : kind === "LAB"
                          ? "Labor"
                          : "Constraint"}
                      </td>
                      <td className="py-2.5 text-right num font-medium text-[#080F1D] dark:text-[#F4F3EF]">
                        {Math.round(b.short_units).toLocaleString("en-US")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-dynasty text-lg font-semibold text-[#080F1D] dark:text-[#F4F3EF]">
                Actionable Mitigation Recommendations
              </h3>
              <p className="mt-0.5 text-xs text-[#566378] dark:text-[#929CAB]">
                Evidence-backed directives synthesized across simulation, LP, and ML
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-[10px] border border-[#D8D5CC] dark:border-[#252F3D] p-0.5">
              {[
                { id: "all", label: "All" },
                { id: "1", label: "P1 Critical" },
                { id: "2", label: "P2 Watch" },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPriorityFilter(p.id)}
                  className={`rounded-[8px] px-2.5 py-1 text-xs transition-colors ${
                    priorityFilter === p.id
                      ? "bg-[#080F1D] text-[#F4F3EF] dark:bg-[#315D91]"
                      : "text-[#566378] dark:text-[#929CAB] hover:text-[#080F1D] dark:hover:text-[#F4F3EF]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 divide-y divide-[#E3E0D7] dark:divide-[#252F3D]">
            {filteredRecs.map((rec, idx) => (
              <div
                key={`${rec.scenario}-${rec.title}-${idx}`}
                className="py-3.5 first:pt-0 last:pb-0 space-y-1.5"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h4 className="text-sm font-medium text-[#080F1D] dark:text-[#F4F3EF]">
                    {rec.title}
                  </h4>
                  <span className="num text-xs font-medium uppercase text-[#8E6F38] dark:text-[#C8A96B] shrink-0">
                    P{rec.priority} · {rec.scenario}
                  </span>
                </div>
                <p className="text-xs text-[#3E4A5C] dark:text-[#D9E0E8] leading-relaxed">
                  {rec.action}
                </p>
                <p className="text-xs text-[#566378] dark:text-[#929CAB]">
                  Impact: {rec.impact} · {rec.confidence}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
