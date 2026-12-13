import React, { useEffect, useState } from "react";
import {
  GraphResponse,
  ManufacturingReport,
  PropagateResponse,
  TwinApiClient,
} from "../api/client";
import { DependencyTopologySvg } from "../components/Charts";
import {
  Card,
  ErrorBanner,
  KpiTile,
  SectionHeader,
  SkeletonGrid,
  fmtMoney,
  fmtPct,
} from "../components/UiPrimitives";

export function TwinFloorView({
  client,
  scenarioId,
}: {
  client: TwinApiClient;
  scenarioId: string;
}) {
  const [graph, setGraph] = useState<GraphResponse | null>(null);
  const [mfg, setMfg] = useState<ManufacturingReport | null>(null);
  const [selectedNode, setSelectedNode] = useState<string>("SUP-APEX");
  const [severity, setSeverity] = useState<number>(1.0);
  const [propResult, setPropResult] = useState<PropagateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFloor = async () => {
    setLoading(true);
    setError(null);
    try {
      const [g, m, prop] = await Promise.all([
        client.getGraph(),
        client.getManufacturingOee(scenarioId),
        client.propagateFailures({ [selectedNode]: severity }),
      ]);
      setGraph(g);
      setMfg(m);
      setPropResult(prop);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load twin floor.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFloor();
  }, [client, scenarioId]);

  const handleSelectNode = async (nodeId: string, sev = severity) => {
    setSelectedNode(nodeId);
    try {
      const prop = await client.propagateFailures({ [nodeId]: sev });
      setPropResult(prop);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Propagation query failed.");
    }
  };

  if (loading) return <SkeletonGrid count={4} />;
  if (error) return <ErrorBanner message={error} onRetry={loadFloor} />;
  if (!graph || !mfg) return null;

  const impactMap: Record<string, number> = {};
  if (propResult) {
    for (const [nodeId, info] of Object.entries(propResult)) {
      impactMap[nodeId] = info.severity;
    }
  }
  const revShareAtRisk = propResult?.REVENUE?.severity ?? 0;
  const totalDailyRev =
    graph.nodes.find((n) => n.id === "REVENUE")?.daily_revenue ?? 0;

  return (
    <div className="space-y-6">
      <SectionHeader
        kicker="03 · Manufacturing & Topology"
        title={`Digital Twin Floor & Asset Topology · ${scenarioId}`}
        subtitle={`Maintenance Mode: ${mfg.maintenance_mode} · Click any node to simulate operational failure propagation`}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile
          label="Plant OEE"
          value={fmtPct(mfg.plant_oee.oee)}
          detail={`Avail ${fmtPct(mfg.plant_oee.availability)} · Perf ${fmtPct(
            mfg.plant_oee.performance
          )}`}
        />
        <KpiTile
          label="Quality Yield"
          value={fmtPct(mfg.plant_oee.quality)}
          detail={`Total scrap ${Math.round(
            mfg.plant_oee.scrap_units_180d
          )} units (${fmtMoney(mfg.plant_oee.scrap_cost_180d)})`}
        />
        <KpiTile
          label="Total Downtime"
          value={`${mfg.plant_oee.downtime_hours_180d.toFixed(1)} hrs`}
          detail={`180-day horizon · ${mfg.assets.length} tracked machines`}
        />
        <KpiTile
          label={`Shock Impact: ${selectedNode}`}
          value={fmtPct(revShareAtRisk)}
          detail={`${fmtMoney(revShareAtRisk * totalDailyRev)} / day revenue at risk`}
        />
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              End-to-End Dependency Topology
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Selected failure origin:{" "}
              <span className="num font-medium">{selectedNode}</span> (
              {Math.round(severity * 100)}% disruption)
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="text-xs text-slate-600 dark:text-slate-400">
              Disruption Severity
            </label>
            <input
              type="range"
              min={0.2}
              max={1.0}
              step={0.1}
              value={severity}
              onChange={(e) => {
                const nextSev = Number(e.target.value);
                setSeverity(nextSev);
                void handleSelectNode(selectedNode, nextSev);
              }}
              className="w-28 accent-blue-600"
            />
            <span className="num text-xs font-medium text-slate-900 dark:text-slate-100 w-10 text-right">
              {Math.round(severity * 100)}%
            </span>
          </div>
        </div>

        <DependencyTopologySvg
          nodes={graph.nodes}
          edges={graph.edges}
          selectedNode={selectedNode}
          impactMap={impactMap}
          onSelectNode={(id) => void handleSelectNode(id)}
        />
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Workstation & Machine-Cell OEE Telemetry
          </h3>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-2 pr-3 font-medium">Cell</th>
                  <th className="py-2 pr-3 text-right font-medium">OEE</th>
                  <th className="py-2 pr-3 text-right font-medium">Avail</th>
                  <th className="py-2 pr-3 text-right font-medium">Perf</th>
                  <th className="py-2 pr-3 text-right font-medium">Qual</th>
                  <th className="py-2 pr-3 text-right font-medium">Health</th>
                  <th className="py-2 text-right font-medium">Downtime</th>
                </tr>
              </thead>
              <tbody>
                {mfg.workstations.map((w) => (
                  <tr
                    key={w.workstation_id}
                    className="border-b border-slate-100 dark:border-slate-800/60"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                        {w.workstation_id}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {w.name} · {w.machines} units
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right num font-semibold text-slate-900 dark:text-slate-100">
                      {fmtPct(w.oee)}
                    </td>
                    <td className="py-2.5 pr-3 text-right num text-slate-700 dark:text-slate-300">
                      {fmtPct(w.availability)}
                    </td>
                    <td className="py-2.5 pr-3 text-right num text-slate-700 dark:text-slate-300">
                      {fmtPct(w.performance)}
                    </td>
                    <td className="py-2.5 pr-3 text-right num text-slate-700 dark:text-slate-300">
                      {fmtPct(w.quality)}
                    </td>
                    <td className="py-2.5 pr-3 text-right num font-medium text-slate-900 dark:text-slate-100">
                      {w.health_score}/100
                    </td>
                    <td className="py-2.5 text-right num text-slate-700 dark:text-slate-300">
                      {w.downtime_hours_180d.toFixed(1)}h
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Staggered PM Schedule
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Recommended preventive maintenance cadence
          </p>
          <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
            {mfg.pm_schedule.map((pm) => (
              <div key={pm.workstation_id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {pm.workstation_id}
                  </span>
                  <span className="num text-emerald-700 dark:text-emerald-400">
                    -{pm.estimated_downtime_savings_hours.toFixed(1)}h saved
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Start Day {pm.recommended_day} · {pm.duration_hours}h window
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
