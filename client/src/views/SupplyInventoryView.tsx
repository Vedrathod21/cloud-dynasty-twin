import React, { useEffect, useState } from "react";
import {
  AltSourceOptimizationReport,
  RiskModelMetrics,
  RiskPredictResponse,
  SupplyChainReport,
  TwinApiClient,
} from "../api/client";
import {
  Card,
  ErrorBanner,
  KpiTile,
  SectionHeader,
  SkeletonGrid,
  fmtMoney,
  fmtPct,
} from "../components/UiPrimitives";

export function SupplyInventoryView({
  client,
  scenarioId,
}: {
  client: TwinApiClient;
  scenarioId: string;
}) {
  const [supply, setSupply] = useState<SupplyChainReport | null>(null);
  const [riskModel, setRiskModel] = useState<RiskModelMetrics | null>(null);
  const [riskPred, setRiskPred] = useState<RiskPredictResponse | null>(null);
  const [altOpt, setAltOpt] = useState<AltSourceOptimizationReport | null>(null);
  const [supplierId, setSupplierId] = useState("SUP-APEX");
  const [altLt, setAltLt] = useState(8);
  const [altPremium, setAltPremium] = useState(1.1);
  const [loading, setLoading] = useState(true);
  const [optimizing, setOptimizing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [sc, rm, rp, ao] = await Promise.all([
        client.getSupplyChain(),
        client.getRiskModel(),
        client.predictRisk(scenarioId),
        client.optimizeAlternateSource({
          supplier_id: supplierId,
          alt_lt: altLt,
          alt_price_mult: altPremium,
          runs: 8,
        }),
      ]);
      setSupply(sc);
      setRiskModel(rm);
      setRiskPred(rp);
      setAltOpt(ao);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load supply & ML data."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [client, scenarioId]);

  const runAltOpt = async (e: React.FormEvent) => {
    e.preventDefault();
    setOptimizing(true);
    try {
      const res = await client.optimizeAlternateSource({
        supplier_id: supplierId,
        alt_lt: altLt,
        alt_price_mult: altPremium,
        runs: 8,
      });
      setAltOpt(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Split optimization failed.");
    } finally {
      setOptimizing(false);
    }
  };

  if (loading) return <SkeletonGrid count={4} />;
  if (error) return <ErrorBanner message={error} onRetry={loadAll} />;
  if (!supply || !riskModel || !riskPred) return null;

  const highRiskCount = supply.suppliers.filter(
    (s) => s.risk_tier === "high" || s.risk_tier === "critical"
  ).length;
  const highTier2Count = supply.multi_tier_map.filter(
    (m) => m.concentration_risk === "high"
  ).length;

  const topImp = Object.entries(riskModel.importance ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  return (
    <div className="space-y-6">
      <SectionHeader
        kicker="03 · Supply Chain & ML Risk"
        title={`Supply Chain & ML Inventory Risk · ${scenarioId}`}
        subtitle={`Supplier Tier-2 Concentration & 7-Day Stock-Out Gradient Boosted Classifier (ROC-AUC ${riskModel.auc.toFixed(
          3
        )})`}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile
          label="High-Risk Suppliers"
          value={String(highRiskCount)}
          detail={`${supply.suppliers.length} Tier-1 vendors tracked`}
        />
        <KpiTile
          label="Tier-2 Single Concentrations"
          value={String(highTier2Count)}
          detail="Sub-tier nodes feeding multiple materials"
        />
        <KpiTile
          label="ML Model ROC-AUC"
          value={riskModel.auc.toFixed(3)}
          detail={`AP ${riskModel.avg_precision.toFixed(3)} · ${riskModel.rows_train.toLocaleString(
            "en-US"
          )} train rows`}
        />
        <KpiTile
          label="Recommended Dual-Source"
          value={altOpt ? fmtPct(altOpt.recommended.alt_share, 0) : "—"}
          detail={
            altOpt
              ? `${altOpt.supplier_id} split · Fill ${fmtPct(
                  altOpt.recommended.fill_rate
                )}`
              : "Run split optimizer"
          }
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Tier-1 Supplier Risk Scorecards
          </h3>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-2 pr-3 font-medium">Supplier</th>
                  <th className="py-2 pr-3 font-medium">Materials</th>
                  <th className="py-2 pr-3 text-right font-medium">LT / CV</th>
                  <th className="py-2 pr-3 text-right font-medium">Rev Risk</th>
                  <th className="py-2 text-right font-medium">Score</th>
                </tr>
              </thead>
              <tbody>
                {supply.suppliers.map((s) => (
                  <tr
                    key={s.supplier_id}
                    className="border-b border-slate-100 dark:border-slate-800/60"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                        {s.supplier_id}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {s.name}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-400">
                      {s.materials.join(", ")}
                    </td>
                    <td className="py-2.5 pr-3 text-right num text-slate-700 dark:text-slate-300">
                      {s.base_lt}d / {s.lt_cv.toFixed(2)}
                    </td>
                    <td className="py-2.5 pr-3 text-right num text-slate-700 dark:text-slate-300">
                      {fmtPct(s.revenue_share_at_risk, 0)}
                    </td>
                    <td className="py-2.5 text-right num font-semibold text-slate-900 dark:text-slate-100">
                      {s.risk_score.toFixed(0)} · {s.risk_tier.toUpperCase()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            7-Day Stock-Out Probability Forecast ({riskPred.scenario.id})
          </h3>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-2 pr-3 font-medium">Material</th>
                  <th className="py-2 pr-3 text-right font-medium">Mean Risk</th>
                  <th className="py-2 pr-3 text-right font-medium">Peak</th>
                  <th className="py-2 pr-3 text-right font-medium">Alert Day</th>
                  <th className="py-2 font-medium">Drivers</th>
                </tr>
              </thead>
              <tbody>
                {riskPred.materials.map((m) => (
                  <tr
                    key={m.material}
                    className="border-b border-slate-100 dark:border-slate-800/60"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                        {m.material}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {m.days_above_50pct}d &gt; 50%
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right num font-medium text-slate-900 dark:text-slate-100">
                      {fmtPct(m.mean_risk)}
                    </td>
                    <td className="py-2.5 pr-3 text-right num text-slate-700 dark:text-slate-300">
                      {fmtPct(m.max_risk)}
                    </td>
                    <td className="py-2.5 pr-3 text-right num text-slate-700 dark:text-slate-300">
                      {m.first_alert_day !== null ? `D${m.first_alert_day}` : "—"}
                    </td>
                    <td className="py-2.5 num text-slate-600 dark:text-slate-400">
                      Cover {m.drivers.min_cover_days.toFixed(1)}d · Gap +
                      {m.drivers.max_lt_gap_days.toFixed(1)}d
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Alternate-Source Split Optimizer
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Evaluate dual-sourcing allocation under supplier lead-time shock
              </p>
            </div>
            <form onSubmit={runAltOpt} className="flex flex-wrap items-center gap-2">
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                {supply.suppliers.map((s) => (
                  <option key={s.supplier_id} value={s.supplier_id}>
                    {s.supplier_id}
                  </option>
                ))}
              </select>
              <label className="text-xs text-slate-500 dark:text-slate-400">
                Alt LT
                <input
                  type="number"
                  min={2}
                  max={45}
                  value={altLt}
                  onChange={(e) => setAltLt(Number(e.target.value))}
                  className="num ml-1.5 w-14 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="text-xs text-slate-500 dark:text-slate-400">
                Cost x
                <input
                  type="number"
                  min={1}
                  max={2}
                  step={0.05}
                  value={altPremium}
                  onChange={(e) => setAltPremium(Number(e.target.value))}
                  className="num ml-1.5 w-16 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <button
                type="submit"
                disabled={optimizing}
                className="cd-btn-outline border border-[#315D91] dark:border-[#C8A96B]/65 bg-[#080F1D] dark:bg-[#101827] px-3 py-1.5 text-xs font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#18243A] disabled:opacity-50"
              >
                {optimizing ? "Evaluating..." : "Evaluate"}
              </button>
            </form>
          </div>

          {altOpt && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    <th className="py-2 pr-3 font-medium">Alt Share</th>
                    <th className="py-2 pr-3 text-right font-medium">Fill Rate</th>
                    <th className="py-2 pr-3 text-right font-medium">Profit</th>
                    <th className="py-2 pr-3 text-right font-medium">Working Cap</th>
                    <th className="py-2 text-right font-medium">Blocked Days</th>
                  </tr>
                </thead>
                <tbody>
                  {altOpt.candidates.map((opt) => (
                    <tr
                      key={opt.alt_share}
                      className={`border-b border-[#E3E0D7] dark:border-[#252F3D]/60 ${
                        opt.alt_share === altOpt.recommended.alt_share
                          ? "bg-[#315D91]/10 dark:bg-[#C8A96B]/12 font-medium"
                          : ""
                      }`}
                    >
                      <td className="py-2 pr-3 num text-slate-900 dark:text-slate-100">
                        {fmtPct(opt.alt_share, 0)}
                        {opt.alt_share === altOpt.recommended.alt_share && " · Best"}
                      </td>
                      <td className="py-2 pr-3 text-right num text-slate-800 dark:text-slate-200">
                        {fmtPct(opt.fill_rate)}
                      </td>
                      <td className="py-2 pr-3 text-right num text-slate-800 dark:text-slate-200">
                        {fmtMoney(opt.profit)}
                      </td>
                      <td className="py-2 pr-3 text-right num text-slate-700 dark:text-slate-300">
                        {fmtMoney(opt.working_capital)}
                      </td>
                      <td className="py-2 text-right num text-slate-700 dark:text-slate-300">
                        {opt.material_blocked_days.toFixed(1)} d
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            ML Permutation Importance
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Top predictive signals across 7-day stock-out horizon
          </p>
          <div className="mt-4 space-y-3">
            {topImp.map(([feat, score]) => (
              <div key={feat} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    {feat}
                  </span>
                  <span className="num text-slate-900 dark:text-slate-100">
                    {score.toFixed(4)}
                  </span>
                </div>
                <div className="h-1.5 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#315D91] to-[#C8A96B]"
                    style={{
                      width: `${Math.min(
                        100,
                        (score / Math.max(0.001, topImp[0][1])) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
