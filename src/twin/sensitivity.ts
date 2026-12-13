import { TwinModel } from "./model.js";
import { Scenario, createScenario } from "./scenario.js";
import { runMc } from "./stats.js";

export type SensitivityParam =
  | "demand_mult"
  | "ss_mult"
  | "supplier_lt_apex"
  | "supplier_lt_elec"
  | "headcount_mult_assy"
  | "machine_down_cnc";

export interface TornadoDriverRow {
  parameter: string;
  label: string;
  low_label: string;
  high_label: string;
  base_profit: number;
  low_profit: number;
  high_profit: number;
  profit_swing: number;
  base_fill_rate: number;
  low_fill_rate: number;
  high_fill_rate: number;
  fill_swing_pts: number;
}

export interface Grid2dPoint {
  x: number;
  y: number;
  fill_rate: number;
  profit: number;
  working_capital: number;
  oee: number;
}

export interface SensitivityReport {
  data_provenance: "SIMULATED_SYNTHETIC";
  scenario_id: string;
  runs_per_point: number;
  tornado: TornadoDriverRow[];
  grid_2d?: {
    x_param: SensitivityParam;
    y_param: SensitivityParam;
    x_values: number[];
    y_values: number[];
    points: Grid2dPoint[];
  };
}

function mean(arr: number[]): number {
  return arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function applyParam(
  base: Scenario,
  param: SensitivityParam,
  val: number,
  tag: string
): Scenario {
  const clone = createScenario({ ...base, id: `${base.id}-${tag}` });
  if (param === "demand_mult") {
    clone.demand_mult = val;
  } else if (param === "ss_mult") {
    clone.ss_mult = val;
  } else if (param === "supplier_lt_apex") {
    clone.supplier_lt = { ...clone.supplier_lt, "SUP-APEX": val };
  } else if (param === "supplier_lt_elec") {
    clone.supplier_lt = { ...clone.supplier_lt, "SUP-ELEC": val };
  } else if (param === "headcount_mult_assy") {
    clone.headcount_mult = { ...clone.headcount_mult, "WS-ASSY": val };
  } else if (param === "machine_down_cnc") {
    clone.machine_down = { ...clone.machine_down, "WS-CNC": val };
  }
  return clone;
}

export function runSensitivityAnalysis(
  model: TwinModel,
  baseScenario: Scenario,
  options: {
    runs?: number;
    grid?: {
      x_param: SensitivityParam;
      y_param: SensitivityParam;
      x_values: number[];
      y_values: number[];
    };
  } = {}
): SensitivityReport {
  const runs = Math.min(Math.max(options.runs ?? 8, 2), 40);
  const baseMc = runMc(model, baseScenario, runs, 1000, false);
  const baseProfit = mean(baseMc.kpi.profit);
  const baseFill = mean(baseMc.kpi.fill_rate);

  const drivers: Array<{
    param: SensitivityParam;
    label: string;
    low: number;
    lowLabel: string;
    high: number;
    highLabel: string;
  }> = [
    {
      param: "demand_mult",
      label: "Customer Demand Multiplier",
      low: 0.85,
      lowLabel: "-15% demand",
      high: 1.2,
      highLabel: "+20% demand",
    },
    {
      param: "supplier_lt_apex",
      label: "Apex Metals Lead Time (days)",
      low: 4,
      lowLabel: "4d lead time",
      high: 12,
      highLabel: "12d lead time",
    },
    {
      param: "supplier_lt_elec",
      label: "ElectroSource Lead Time (days)",
      low: 7,
      lowLabel: "7d lead time",
      high: 18,
      highLabel: "18d lead time",
    },
    {
      param: "ss_mult",
      label: "Safety Stock Multiplier",
      low: 0.5,
      lowLabel: "0.5x safety stock",
      high: 1.5,
      highLabel: "1.5x safety stock",
    },
    {
      param: "headcount_mult_assy",
      label: "Assembly Headcount Multiplier",
      low: 0.75,
      lowLabel: "-25% headcount",
      high: 1.15,
      highLabel: "+15% headcount",
    },
    {
      param: "machine_down_cnc",
      label: "CNC Capacity Loss",
      low: 0.0,
      lowLabel: "0% downtime",
      high: 0.35,
      highLabel: "35% downtime",
    },
  ];

  const tornado: TornadoDriverRow[] = drivers.map((d) => {
    const lowSc = applyParam(baseScenario, d.param, d.low, `${d.param}-lo`);
    const highSc = applyParam(baseScenario, d.param, d.high, `${d.param}-hi`);
    const lowMc = runMc(model, lowSc, runs, 1000, false);
    const highMc = runMc(model, highSc, runs, 1000, false);
    const lowProfit = mean(lowMc.kpi.profit);
    const highProfit = mean(highMc.kpi.profit);
    const lowFill = mean(lowMc.kpi.fill_rate);
    const highFill = mean(highMc.kpi.fill_rate);

    return {
      parameter: d.param,
      label: d.label,
      low_label: d.lowLabel,
      high_label: d.highLabel,
      base_profit: baseProfit,
      low_profit: lowProfit,
      high_profit: highProfit,
      profit_swing: Math.abs(highProfit - lowProfit),
      base_fill_rate: baseFill,
      low_fill_rate: lowFill,
      high_fill_rate: highFill,
      fill_swing_pts: Math.abs(highFill - lowFill) * 100,
    };
  });

  tornado.sort((a, b) => b.profit_swing - a.profit_swing);

  let grid2d: SensitivityReport["grid_2d"];
  if (options.grid) {
    const { x_param, y_param, x_values, y_values } = options.grid;
    const points: Grid2dPoint[] = [];
    for (const y of y_values) {
      for (const x of x_values) {
        const s1 = applyParam(baseScenario, x_param, x, `gx-${x}`);
        const s2 = applyParam(s1, y_param, y, `g-${x}-${y}`);
        const mc = runMc(model, s2, runs, 1000, false);
        points.push({
          x,
          y,
          fill_rate: mean(mc.kpi.fill_rate),
          profit: mean(mc.kpi.profit),
          working_capital: mean(mc.kpi.working_capital),
          oee: mean(mc.kpi.oee ?? [0]),
        });
      }
    }
    grid2d = { x_param, y_param, x_values, y_values, points };
  }

  return {
    data_provenance: "SIMULATED_SYNTHETIC",
    scenario_id: baseScenario.id,
    runs_per_point: runs,
    tornado,
    ...(grid2d ? { grid_2d: grid2d } : {}),
  };
}
