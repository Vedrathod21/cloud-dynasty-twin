import React, { useEffect, useState } from "react";
import {
  CashflowReport,
  ProductMixLpReport,
  RoiReport,
  SafetyStockFrontierReport,
  TwinApiClient,
} from "../api/client";
import { CashflowBarsChart, FrontierChart } from "../components/Charts";
import {
  Card,
  ErrorBanner,
  KpiTile,
  SectionHeader,
  SkeletonGrid,
  fmtMoney,
  fmtPct,
} from "../components/UiPrimitives";

export function FinanceOptimizeView({
  client,
  scenarioId,
}: {
  client: TwinApiClient;
  scenarioId: string;
}) {
  const [cash, setCash] = useState<CashflowReport | null>(null);
  const [lp, setLp] = useState<ProductMixLpReport | null>(null);
  const [frontier, setFrontier] = useState<SafetyStockFrontierReport | null>(null);
  const [roi, setRoi] = useState<RoiReport | null>(null);

  const [demandMult, setDemandMult] = useState(1.2);
  const [targetFill, setTargetFill] = useState(0.97);
  const [capex, setCapex] = useState(50_000);
  const [monthlyOpex, setMonthlyOpex] = useState(2_000);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFinance = async () => {
    setLoading(true);
    setError(null);
    try {
      const [cf, lpRes, fr, roiRes] = await Promise.all([
        client.getCashflow(scenarioId, 15, 15),
        client.optimizeProductMix({
          demand_mult: demandMult,
          overtime: true,
          attendance_delta: 0,
        }),
        client.safetyStockFrontier({
          scenario_id: scenarioId,
          target_fill: targetFill,
          runs: 8,
        }),
        client.evaluateRoi({
          baseline_scenario_id: "S1",
          proposed_scenario_id: "S2",
          implementation_capex: capex,
          monthly_opex: monthlyOpex,
          discount_rate: 0.08,
        }),
      ]);
      setCash(cf);
      setLp(lpRes);
      setFrontier(fr);
      setRoi(roiRes);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load financial & LP analytics."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFinance();
  }, [client, scenarioId]);

  const recalcLp = async () => {
    try {
      const res = await client.optimizeProductMix({
        demand_mult: demandMult,
        overtime: true,
        attendance_delta: 0,
      });
      setLp(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "LP solve failed.");
    }
  };

  const recalcRoi = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await client.evaluateRoi({
        baseline_scenario_id: "S1",
        proposed_scenario_id: "S2",
        implementation_capex: capex,
        monthly_opex: monthlyOpex,
        discount_rate: 0.08,
      });
      setRoi(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ROI calculation failed.");
    }
  };

  if (loading) return <SkeletonGrid count={4} />;
  if (error) return <ErrorBanner message={error} onRetry={loadFinance} />;
  if (!cash || !lp || !frontier || !roi) return null;

  return (
    <div className="space-y-6">
      <SectionHeader
        kicker="04 · Financial & Optimization"
        title={`Financial Intelligence & Mathematical Optimization · ${scenarioId}`}
        subtitle="180-day cash-flow projection, mitigation ROI/NPV, Simplex LP product mix, and safety-stock Pareto frontier"
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile
          label="Operating Margin"
          value={fmtPct(cash.totals.margin_pct)}
          detail={`Profit ${fmtMoney(cash.totals.operating_profit)} on ${fmtMoney(
            cash.totals.revenue
          )}`}
        />
        <KpiTile
          label="Days Inventory (DIO)"
          value={`${cash.totals.days_inventory_outstanding.toFixed(1)} d`}
          detail={`Cash trough ${fmtMoney(cash.totals.min_cumulative_cash)}`}
        />
        <KpiTile
          label="LP Optimal Daily Profit"
          value={fmtMoney(lp.margin_per_day)}
          detail={
            lp.breakeven_demand_mult !== null
              ? `Binding capacity at ${lp.breakeven_demand_mult.toFixed(2)}x demand`
              : "Unconstrained across 1x–2.5x"
          }
        />
        <KpiTile
          label="S1→S2 3-Year NPV"
          value={fmtMoney(roi.annualized.npv_3yr)}
          detail={
            roi.annualized.payback_months !== null
              ? `Payback ${roi.annualized.payback_months.toFixed(1)} mos · ROI ${
                  roi.annualized.roi_pct !== null
                    ? `${roi.annualized.roi_pct.toFixed(0)}%`
                    : "Immediate"
                }`
              : `Verdict: ${roi.verdict}`
          }
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            180-Day Net & Cumulative Cash Flow
          </h3>
          <p className="mt-0.5 mb-3 text-xs text-slate-500 dark:text-slate-400">
            Bars show monthly net cash; line tracks cumulative balance (15d DSO / 15d DPO)
          </p>
          <CashflowBarsChart buckets={cash.monthly_cashflow} />
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Safety-Stock Service vs Capital Frontier
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Recommended policy:{" "}
                <span className="num font-medium">
                  {frontier.recommended_policy.ss_mult}x
                </span>{" "}
                ({fmtPct(frontier.recommended_policy.fill_rate)} fill)
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                const next = targetFill === 0.97 ? 0.99 : 0.97;
                setTargetFill(next);
                const fr = await client.safetyStockFrontier({
                  scenario_id: scenarioId,
                  target_fill: next,
                  runs: 8,
                });
                setFrontier(fr);
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Target: {fmtPct(targetFill, 0)}
            </button>
          </div>
          <FrontierChart points={frontier.frontier} targetFill={targetFill} />
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Simplex LP Constraint Shadow Prices
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Marginal daily profit gain per unit of constrained capacity
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Demand x
                <input
                  type="number"
                  min={0.5}
                  max={3}
                  step={0.1}
                  value={demandMult}
                  onChange={(e) => setDemandMult(Number(e.target.value))}
                  className="num ml-1.5 w-16 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <button
                type="button"
                onClick={recalcLp}
                className="cd-btn-outline border border-[#315D91] dark:border-[#C8A96B]/65 bg-[#080F1D] dark:bg-[#101827] px-3 py-1 text-xs font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#18243A]"
              >
                Solve
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-2 pr-3 font-medium">Constraint</th>
                  <th className="py-2 pr-3 text-right font-medium">Util</th>
                  <th className="py-2 pr-3 text-right font-medium">Binding</th>
                  <th className="py-2 text-right font-medium">Shadow $/unit</th>
                </tr>
              </thead>
              <tbody>
                {lp.constraints.map((c) => (
                  <tr
                    key={c.name}
                    className="border-b border-slate-100 dark:border-slate-800/60"
                  >
                    <td className="py-2 pr-3 font-mono text-slate-900 dark:text-slate-100">
                      {c.name}
                    </td>
                    <td className="py-2 pr-3 text-right num text-slate-700 dark:text-slate-300">
                      {fmtPct(c.util)}
                    </td>
                    <td className="py-2 pr-3 text-right text-slate-700 dark:text-slate-300">
                      {c.binding ? "Yes" : "No"}
                    </td>
                    <td className="py-2 text-right num font-medium text-slate-900 dark:text-slate-100">
                      ${c.shadow_price.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Mitigation Business Case (S1 Shock vs S2 Mitigation)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Adjust implementation capex and monthly recurring opex at 8% discount rate
          </p>

          <form onSubmit={recalcRoi} className="mt-4 grid grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400">
                Capex ($)
              </label>
              <input
                type="number"
                min={0}
                step={5000}
                value={capex}
                onChange={(e) => setCapex(Number(e.target.value))}
                className="num mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400">
                Monthly Opex ($)
              </label>
              <input
                type="number"
                min={0}
                step={500}
                value={monthlyOpex}
                onChange={(e) => setMonthlyOpex(Number(e.target.value))}
                className="num mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              className="cd-btn-outline border border-[#315D91] dark:border-[#C8A96B]/65 bg-[#080F1D] dark:bg-[#101827] px-3 py-1.5 text-xs font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#18243A]"
            >
              Recalculate ROI
            </button>
          </form>

          <dl className="mt-5 grid grid-cols-2 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Annual Gross Benefit</dt>
              <dd className="num mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-100">
                {fmtMoney(roi.annualized.gross_profit_benefit)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Annual Net Benefit</dt>
              <dd className="num mt-0.5 text-base font-semibold text-emerald-700 dark:text-emerald-400">
                {fmtMoney(roi.annualized.net_benefit_after_opex)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Payback Horizon</dt>
              <dd className="num mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-100">
                {roi.annualized.payback_months !== null
                  ? `${roi.annualized.payback_months.toFixed(1)} months`
                  : "Immediate"}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">3-Year Discounted NPV</dt>
              <dd className="num mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-100">
                {fmtMoney(roi.annualized.npv_3yr)}
              </dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}
