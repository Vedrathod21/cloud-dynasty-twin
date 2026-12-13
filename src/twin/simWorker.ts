import { parentPort, workerData } from "node:worker_threads";
import { rankBottlenecks } from "./bottleneck.js";
import { pickPolicy, safetyStockFrontier } from "./optimize.js";
import { Scenario, createScenario, standardScenarios } from "./scenario.js";
import { buildSeedModel } from "./seedData.js";
import { SensitivityParam, runSensitivityAnalysis } from "./sensitivity.js";
import { McResult, pairedCompare, runMc, summarize } from "./stats.js";

const SUMMARY_KEYS = [
  "fill_rate",
  "profit",
  "revenue",
  "working_capital",
  "avg_backlog",
  "material_blocked_days",
  "ot_hours",
  "penalty",
  "holding",
];

export type WorkerJobKind =
  | "run_mc"
  | "safety_stock_frontier"
  | "lead_time_sweep"
  | "scenario_compare"
  | "sensitivity_analysis";

export interface WorkerTask {
  kind: WorkerJobKind;
  payload: Record<string, unknown>;
}

function sumColumns(mat: number[][]): number[] {
  const cols = mat[0]?.length ?? 0;
  const out = new Array<number>(cols).fill(0);
  for (let r = 0; r < mat.length; r++) {
    for (let c = 0; c < cols; c++) out[c] += mat[r][c];
  }
  return out;
}

export function executeTwinJob(task: WorkerTask): unknown {
  const model = buildSeedModel();
  const baseScen = standardScenarios().S0;

  if (task.kind === "run_mc") {
    const scen = createScenario(task.payload.scenario as Scenario);
    const n = Number(task.payload.runs ?? 20);
    const result = runMc(model, scen, n);
    const base = runMc(model, baseScen, n);
    const comparison = {
      fill_rate: pairedCompare(base.kpi.fill_rate, result.kpi.fill_rate),
      profit: pairedCompare(base.kpi.profit, result.kpi.profit),
      working_capital: pairedCompare(
        base.kpi.working_capital,
        result.kpi.working_capital
      ),
    };
    const invRmMap: Record<string, number[]> = {};
    const baseInvRmMap: Record<string, number[]> = {};
    result.materials.forEach((mid, idx) => {
      invRmMap[mid] = result.series_mean!.inv_rm[idx];
      baseInvRmMap[mid] = base.series_mean!.inv_rm[idx];
    });
    return {
      data_provenance: "SIMULATED_SYNTHETIC",
      scenario: scen,
      summary: summarize(result, SUMMARY_KEYS),
      baseline: summarize(base, SUMMARY_KEYS),
      comparison,
      bottlenecks: rankBottlenecks(result).slice(0, 5),
      series: {
        backlog: sumColumns(result.series_mean!.backlog),
        base_backlog: sumColumns(base.series_mean!.backlog),
        inv_rm: invRmMap,
        base_inv_rm: baseInvRmMap,
      },
    };
  }

  if (task.kind === "safety_stock_frontier") {
    const scen = createScenario(task.payload.scenario as Scenario);
    const mults = (task.payload.mults as number[] | undefined) ?? [
      0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5,
    ];
    const targetFill = Number(task.payload.target_fill ?? 0.97);
    const n = Number(task.payload.runs ?? 15);
    const frontier = safetyStockFrontier(model, scen, mults, n);
    return {
      data_provenance: "SIMULATED_SYNTHETIC",
      scenario_id: scen.id,
      target_fill: targetFill,
      frontier,
      recommended_policy: pickPolicy(frontier, targetFill),
    };
  }

  if (task.kind === "lead_time_sweep") {
    const supplierId = String(task.payload.supplier_id ?? "SUP-APEX");
    const leadTimes = (task.payload.lead_times as number[] | undefined) ?? [
      5, 6, 7, 8, 9, 10, 11, 12, 14, 16,
    ];
    const n = Number(task.payload.runs ?? 15);
    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const sweep = leadTimes.map((lt) => {
      const row: Record<string, unknown> = { lt };
      for (const [tag, replan] of [
        ["stale", false],
        ["replan", true],
      ] as const) {
        const sc = createScenario({
          id: `SW-${lt}-${tag}`,
          name: `sweep-${lt}-${tag}`,
          supplier_lt: { [supplierId]: lt },
          supplier_lt_cv: { [supplierId]: 0.25 },
          replan,
          ss_mult: 1.0,
        });
        const r = runMc(model, sc, n, 1000, false);
        row[tag] = {
          fill: mean(r.kpi.fill_rate),
          profit: mean(r.kpi.profit),
          wc: mean(r.kpi.working_capital),
          blocked: mean(r.kpi.material_blocked_days),
        };
      }
      return row;
    });
    return {
      data_provenance: "SIMULATED_SYNTHETIC",
      supplier_id: supplierId,
      runs: n,
      sweep,
    };
  }

  if (task.kind === "scenario_compare") {
    const scenarios = (task.payload.scenarios as Scenario[]).map((s) =>
      createScenario(s)
    );
    const n = Number(task.payload.runs ?? 20);
    const base: McResult = runMc(model, baseScen, n, 1000, false);
    const items = scenarios.map((sc) => {
      const res =
        sc.id === "S0" ? base : runMc(model, sc, n, 1000, false);
      return {
        scenario: { id: sc.id, name: sc.name, description: sc.description },
        summary: summarize(res, SUMMARY_KEYS),
        comparison_vs_baseline: {
          fill_rate: pairedCompare(base.kpi.fill_rate, res.kpi.fill_rate),
          profit: pairedCompare(base.kpi.profit, res.kpi.profit),
          working_capital: pairedCompare(
            base.kpi.working_capital,
            res.kpi.working_capital
          ),
          avg_backlog: pairedCompare(base.kpi.avg_backlog, res.kpi.avg_backlog),
        },
        top_bottlenecks: rankBottlenecks(res).slice(0, 3),
      };
    });
    return {
      data_provenance: "SIMULATED_SYNTHETIC",
      runs: n,
      baseline_summary: summarize(base, SUMMARY_KEYS),
      scenarios: items,
    };
  }

  if (task.kind === "sensitivity_analysis") {
    const scen = createScenario(task.payload.scenario as Scenario);
    const runs = Number(task.payload.runs ?? 8);
    const grid = task.payload.grid as
      | {
          x_param: SensitivityParam;
          y_param: SensitivityParam;
          x_values: number[];
          y_values: number[];
        }
      | undefined;
    return runSensitivityAnalysis(model, scen, { runs, grid });
  }

  throw new Error(`Unsupported worker job kind: ${String(task.kind)}`);
}

if (parentPort) {
  try {
    const result = executeTwinJob(workerData as WorkerTask);
    parentPort.postMessage({ ok: true, result });
  } catch (err) {
    parentPort.postMessage({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
