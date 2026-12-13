import React, { useEffect, useState } from "react";
import {
  CompareScenariosResponse,
  JobSummary,
  RunResponse,
  ScenarioListItem,
  SensitivityReport,
  TwinApiClient,
} from "../api/client";
import { TornadoChart } from "../components/Charts";
import {
  Card,
  ErrorBanner,
  SectionHeader,
  fmtMoney,
  fmtPct,
} from "../components/UiPrimitives";

export function ScenarioLabView({
  client,
  scenarios,
  activeScenarioId,
  onSelectScenario,
  onScenariosChanged,
  onRunApplied,
}: {
  client: TwinApiClient;
  scenarios: ScenarioListItem[];
  activeScenarioId: string;
  onSelectScenario: (id: string) => void;
  onScenariosChanged: () => Promise<void>;
  onRunApplied: (run: RunResponse) => void;
}) {
  const [apexLt, setApexLt] = useState(12);
  const [demandMult, setDemandMult] = useState(1.0);
  const [ssMult, setSsMult] = useState(1.15);
  const [cncDown, setCncDown] = useState(0);
  const [maintMode, setMaintMode] = useState<"baseline" | "reactive" | "predictive">("baseline");
  const [replan, setReplan] = useState(true);
  const [altShare, setAltShare] = useState(0.25);

  const [newId, setNewId] = useState("");
  const [newName, setNewName] = useState("");
  const [compareIds, setCompareIds] = useState<string[]>(["S0", "S1", "S2"]);
  const [compareRes, setCompareRes] = useState<CompareScenariosResponse | null>(null);
  const [sensitivity, setSensitivity] = useState<SensitivityReport | null>(null);
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [whatIfResult, setWhatIfResult] = useState<RunResponse | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshLabData = async () => {
    try {
      const [cmp, sens, j] = await Promise.all([
        client.compareScenarios(compareIds, 10),
        client.runSensitivity({ scenario_id: activeScenarioId, runs: 5 }),
        client.listJobs(),
      ]);
      setCompareRes(cmp);
      setSensitivity(sens);
      setJobs(j);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load scenario lab.");
    }
  };

  useEffect(() => {
    void refreshLabData();
  }, [client, activeScenarioId]);

  const buildScenarioPayload = () => ({
    supplier_lt: { "SUP-APEX": apexLt },
    demand_mult: demandMult,
    ss_mult: ssMult,
    machine_down: cncDown > 0 ? { "WS-CNC": cncDown } : {},
    maintenance_mode: maintMode,
    replan,
    alt_source:
      altShare > 0 ? { "SUP-APEX": [altShare, 8, 1.1] as [number, number, number] } : {},
  });

  const handleRunWhatIf = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await client.runSimulation({
        runs: 12,
        scenario: buildScenarioPayload(),
      });
      setWhatIfResult(res);
      onRunApplied(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "What-If run failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newId.trim() || !newName.trim()) {
      setError("Provide both a valid Scenario ID and Name.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.createScenario({
        id: newId.trim(),
        name: newName.trim(),
        description: `Custom scenario · Apex LT ${apexLt}d, Demand ${demandMult}x, SS ${ssMult}x`,
        ...buildScenarioPayload(),
      });
      setNewId("");
      setNewName("");
      await onScenariosChanged();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save scenario.";
      setError(
        msg.toLowerCase().includes("forbidden")
          ? "Saving custom scenarios requires an Analyst or Admin key (use Admin Sign In in the toolbar)."
          : msg
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCloneActive = async () => {
    const suffix = Math.floor(100 + Math.random() * 899);
    const cloneId = `${activeScenarioId}_C${suffix}`;
    try {
      await client.cloneScenario(activeScenarioId, {
        new_id: cloneId,
        new_name: `${activeScenarioId} Clone ${suffix}`,
        overrides: { ss_mult: ssMult, maintenance_mode: maintMode },
      });
      await onScenariosChanged();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Clone failed.";
      setError(
        msg.toLowerCase().includes("forbidden")
          ? "Cloning scenarios requires an Analyst or Admin key (use Admin Sign In in the toolbar)."
          : msg
      );
    }
  };

  const handleEnqueueWorker = async () => {
    try {
      await client.enqueueJob("run_mc", {
        scenario_id: activeScenarioId,
        runs: 30,
      });
      const updated = await client.listJobs();
      setJobs(updated);
      setTimeout(async () => {
        setJobs(await client.listJobs());
      }, 1500);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Worker job enqueue failed.";
      setError(
        msg.toLowerCase().includes("forbidden")
          ? "Queueing background worker jobs requires an Analyst or Admin key (use Admin Sign In in the toolbar)."
          : msg
      );
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        kicker="05 · Scenario Simulation"
        title="Scenario Sandbox & Sensitivity Lab"
        subtitle="Stress-test custom parameters, clone scenarios, compare baselines side-by-side, and inspect Tornado drivers"
        action={
          <button
            type="button"
            onClick={handleCloneActive}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Clone {activeScenarioId}
          </button>
        }
      />

      {error && <ErrorBanner message={error} />}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <Card className="lg:col-span-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Interactive What-If Builder
          </h3>
          <form onSubmit={handleRunWhatIf} className="mt-4 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Apex Metals LT (days)
                <input
                  type="number"
                  min={2}
                  max={45}
                  value={apexLt}
                  onChange={(e) => setApexLt(Number(e.target.value))}
                  className="num mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Demand Multiplier
                <input
                  type="number"
                  min={0.5}
                  max={2.5}
                  step={0.05}
                  value={demandMult}
                  onChange={(e) => setDemandMult(Number(e.target.value))}
                  className="num mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Safety Stock Mult
                <input
                  type="number"
                  min={0.2}
                  max={3}
                  step={0.05}
                  value={ssMult}
                  onChange={(e) => setSsMult(Number(e.target.value))}
                  className="num mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-400">
                CNC Downtime Share
                <input
                  type="number"
                  min={0}
                  max={0.8}
                  step={0.05}
                  value={cncDown}
                  onChange={(e) => setCncDown(Number(e.target.value))}
                  className="num mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Dual-Source Share
                <input
                  type="number"
                  min={0}
                  max={0.8}
                  step={0.05}
                  value={altShare}
                  onChange={(e) => setAltShare(Number(e.target.value))}
                  className="num mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Maintenance Mode
                <select
                  value={maintMode}
                  onChange={(e) =>
                    setMaintMode(
                      e.target.value as "baseline" | "reactive" | "predictive"
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="baseline">Baseline</option>
                  <option value="reactive">Reactive</option>
                  <option value="predictive">Predictive</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={replan}
                  onChange={(e) => setReplan(e.target.checked)}
                  className="rounded border-slate-300 accent-blue-600"
                />
                Re-parameterize ERP lead-time & ROP immediately
              </label>
              <button
                type="submit"
                disabled={busy}
                className="cd-btn-outline border border-[#315D91] dark:border-[#C8A96B]/65 bg-[#080F1D] dark:bg-[#101827] px-4 py-2 text-xs font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#18243A] disabled:opacity-50"
              >
                {busy ? "Simulating..." : "Simulate What-If"}
              </button>
            </div>
          </form>

          {whatIfResult && (
            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Fill Rate</span>
                <div className="num text-base font-semibold text-slate-900 dark:text-slate-100">
                  {fmtPct(whatIfResult.summary.fill_rate?.mean ?? 0)}
                </div>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Profit</span>
                <div className="num text-base font-semibold text-slate-900 dark:text-slate-100">
                  {fmtMoney(whatIfResult.summary.profit?.mean ?? 0)}
                </div>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Working Cap</span>
                <div className="num text-base font-semibold text-slate-900 dark:text-slate-100">
                  {fmtMoney(whatIfResult.summary.working_capital?.mean ?? 0)}
                </div>
              </div>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Save Custom Scenario
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Persist current builder parameters into SQLite for team comparison
          </p>
          <form onSubmit={handleSaveCustom} className="mt-4 space-y-3">
            <input
              type="text"
              placeholder="Scenario ID (e.g. CUSTOM-Q4)"
              value={newId}
              onChange={(e) => setNewId(e.target.value)}
              className="num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              placeholder="Scenario Name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Save Scenario
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Saved Scenarios ({scenarios.length})
            </h4>
            <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {scenarios.map((s) => (
                <div key={s.id} className="py-1.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectScenario(s.id)}
                    className="text-left hover:text-blue-600 dark:hover:text-blue-400 truncate"
                  >
                    <span className="font-mono font-medium">{s.id}</span> · {s.name}
                  </button>
                  {!s.is_standard && (
                    <button
                      type="button"
                      onClick={async () => {
                        await client.deleteScenario(s.id);
                        await onScenariosChanged();
                      }}
                      className="text-rose-600 dark:text-rose-400 hover:underline shrink-0"
                    >
                      Delete
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Multi-Scenario Matrix
            </h3>
            <button
              type="button"
              onClick={async () => {
                const allIds = scenarios.slice(0, 5).map((s) => s.id);
                setCompareIds(allIds);
                setCompareRes(await client.compareScenarios(allIds, 10));
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Compare Top 5
            </button>
          </div>
          {compareRes && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    <th className="py-2 pr-3 font-medium">Scenario</th>
                    <th className="py-2 pr-3 text-right font-medium">Fill Rate</th>
                    <th className="py-2 pr-3 text-right font-medium">Profit</th>
                    <th className="py-2 text-right font-medium">Work Cap</th>
                  </tr>
                </thead>
                <tbody>
                  {compareRes.scenarios.map((row) => (
                    <tr
                      key={row.scenario.id}
                      className="border-b border-slate-100 dark:border-slate-800/60"
                    >
                      <td className="py-2 pr-3">
                        <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                          {row.scenario.id}
                        </span>{" "}
                        <span className="text-slate-500 dark:text-slate-400">
                          {row.scenario.name}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-right num text-slate-900 dark:text-slate-100">
                        {fmtPct(row.summary.fill_rate?.mean ?? 0)}
                      </td>
                      <td className="py-2 pr-3 text-right num text-slate-900 dark:text-slate-100">
                        {fmtMoney(row.summary.profit?.mean ?? 0)}
                      </td>
                      <td className="py-2 text-right num text-slate-700 dark:text-slate-300">
                        {fmtMoney(row.summary.working_capital?.mean ?? 0)}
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
            Tornado Profit Sensitivity ({activeScenarioId})
          </h3>
          <p className="mt-0.5 mb-4 text-xs text-slate-500 dark:text-slate-400">
            Ranked by 180-day profit swing across downside vs upside parameter bounds
          </p>
          {sensitivity && <TornadoChart rows={sensitivity.tornado} />}
        </Card>
      </div>

      <Card>
        <div className="flex items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Background Worker Simulation Queue
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Isolated Node worker_threads execution for heavy Monte Carlo & sensitivity sweeps
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => setJobs(await client.listJobs())}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-300"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={handleEnqueueWorker}
              className="cd-btn-outline border border-[#315D91] dark:border-[#C8A96B]/65 bg-[#080F1D] dark:bg-[#101827] px-3 py-1.5 text-xs font-medium text-[#F4F3EF] hover:bg-[#315D91] dark:hover:bg-[#18243A]"
            >
              Queue 30-Run Job ({activeScenarioId})
            </button>
          </div>
        </div>
        {jobs.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
            No background worker jobs queued yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-2 pr-3 font-medium">Job ID</th>
                  <th className="py-2 pr-3 font-medium">Kind</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 font-medium">Created</th>
                </tr>
              </thead>
              <tbody>
                {jobs.slice(0, 8).map((j) => (
                  <tr
                    key={j.id}
                    className="border-b border-slate-100 dark:border-slate-800/60"
                  >
                    <td className="py-2 pr-3 font-mono text-slate-900 dark:text-slate-100">
                      {j.id}
                    </td>
                    <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">
                      {j.kind}
                    </td>
                    <td className="py-2 pr-3 uppercase font-medium text-slate-800 dark:text-slate-200">
                      {j.status}
                    </td>
                    <td className="py-2 num text-slate-500 dark:text-slate-400">
                      {new Date(j.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
