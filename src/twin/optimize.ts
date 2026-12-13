import { TwinModel, workstationMachineHours } from "./model.js";
import { Scenario, createScenario } from "./scenario.js";
import { runMc } from "./stats.js";

export interface LpConstraint {
  name: string;
  capacity: number;
  used: number;
  util: number;
  shadow_price: number;
  binding: boolean;
}

export interface ProductMixLpResult {
  status: "optimal" | "infeasible" | "unbounded";
  plan: Record<string, number>;
  margin_per_day: number;
  demand: Record<string, number>;
  constraints: LpConstraint[];
  unmet_units: Record<string, number>;
}

/**
 * Standard-form Tableau Simplex solver:
 * Maximize c^T x subject to A x <= b, x >= 0 (with b >= 0).
 * Returns optimal primal x, objective value, and dual shadow prices from slack columns.
 */
function solveLpMax(
  c: number[],
  A: number[][],
  b: number[]
): { status: "optimal" | "infeasible" | "unbounded"; x: number[]; obj: number; duals: number[] } {
  const n = c.length;
  const m = A.length;
  if (b.some((v) => v < -1e-9)) {
    return { status: "infeasible", x: new Array(n).fill(0), obj: 0, duals: new Array(m).fill(0) };
  }

  const totalCols = n + m;
  const tableau: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(totalCols + 1).fill(0)
  );

  // Row 0: -c^T x
  for (let j = 0; j < n; j++) {
    tableau[0][j] = -c[j];
  }

  // Rows 1..m: A x + s = b
  const basis = new Array<number>(m);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      tableau[i + 1][j] = A[i][j];
    }
    tableau[i + 1][n + i] = 1;
    tableau[i + 1][totalCols] = Math.max(0, b[i]);
    basis[i] = n + i;
  }

  const maxIter = 500;
  for (let iter = 0; iter < maxIter; iter++) {
    // Bland's rule: smallest entering column index with negative reduced cost
    let enterCol = -1;
    for (let j = 0; j < totalCols; j++) {
      if (tableau[0][j] < -1e-9) {
        enterCol = j;
        break;
      }
    }
    if (enterCol === -1) {
      // Optimal
      const x = new Array<number>(n).fill(0);
      for (let i = 0; i < m; i++) {
        if (basis[i] < n) {
          x[basis[i]] = tableau[i + 1][totalCols];
        }
      }
      const duals = new Array<number>(m);
      for (let i = 0; i < m; i++) {
        duals[i] = tableau[0][n + i];
      }
      return {
        status: "optimal",
        x,
        obj: tableau[0][totalCols],
        duals,
      };
    }

    // Ratio test with Bland's tie-breaking on smallest basis variable index
    let leaveRow = -1;
    let bestRatio = Infinity;
    for (let i = 0; i < m; i++) {
      const a = tableau[i + 1][enterCol];
      if (a > 1e-9) {
        const ratio = tableau[i + 1][totalCols] / a;
        if (
          ratio < bestRatio - 1e-12 ||
          (Math.abs(ratio - bestRatio) <= 1e-12 &&
            (leaveRow === -1 || basis[i] < basis[leaveRow]))
        ) {
          bestRatio = ratio;
          leaveRow = i;
        }
      }
    }

    if (leaveRow === -1) {
      return {
        status: "unbounded",
        x: new Array(n).fill(0),
        obj: Infinity,
        duals: new Array(m).fill(0),
      };
    }

    // Pivot on (leaveRow + 1, enterCol)
    const pivRow = leaveRow + 1;
    const pivVal = tableau[pivRow][enterCol];
    for (let j = 0; j <= totalCols; j++) {
      tableau[pivRow][j] /= pivVal;
    }
    for (let r = 0; r <= m; r++) {
      if (r === pivRow) continue;
      const factor = tableau[r][enterCol];
      if (Math.abs(factor) < 1e-15) continue;
      for (let j = 0; j <= totalCols; j++) {
        tableau[r][j] -= factor * tableau[pivRow][j];
      }
    }
    basis[leaveRow] = enterCol;
  }

  const x = new Array<number>(n).fill(0);
  for (let i = 0; i < m; i++) {
    if (basis[i] < n) x[basis[i]] = tableau[i + 1][totalCols];
  }
  const duals = new Array<number>(m).fill(0).map((_, i) => tableau[0][n + i]);
  return { status: "optimal", x, obj: tableau[0][totalCols], duals };
}

export function productMixLp(
  m: TwinModel,
  demandMult = 1.0,
  headcountMult?: Record<string, number>,
  attendanceDelta = 0.0,
  ot = true
): ProductMixLpResult {
  const P = Object.keys(m.products);
  const W = Object.keys(m.workstations);
  const c = P.map((p) => m.unitMargin(p));
  const A: number[][] = [];
  const b: number[] = [];
  const names: string[] = [];

  for (const w of W) {
    const ws = m.workstations[w];
    A.push(P.map((p) => m.routing[p]?.[w] ?? 0.0));
    b.push(workstationMachineHours(ws));
    names.push(`${w} machine-hours`);

    const hc = ws.headcount * (headcountMult?.[w] ?? 1.0);
    const lab =
      hc *
      ws.shift_hours *
      (ws.attendance + attendanceDelta) *
      ws.skill_eff *
      (1 + (ot ? ws.ot_cap : 0));
    A.push(P.map((p) => (m.routing[p]?.[w] ?? 0.0) * ws.crew));
    b.push(lab);
    names.push(`${w} labour-hours`);
  }

  // Demand upper bounds as explicit inequality rows: x_i <= mean_demand * demandMult
  const numResourceRows = A.length;
  for (let i = 0; i < P.length; i++) {
    const row = new Array<number>(P.length).fill(0);
    row[i] = 1;
    A.push(row);
    b.push(m.products[P[i]].mean_demand * demandMult);
  }

  const res = solveLpMax(c, A, b);
  const demand: Record<string, number> = {};
  for (const p of P) demand[p] = m.products[p].mean_demand * demandMult;

  if (res.status !== "optimal") {
    return {
      status: res.status,
      plan: {},
      margin_per_day: 0,
      demand,
      constraints: [],
      unmet_units: demand,
    };
  }

  const plan: Record<string, number> = {};
  const unmet_units: Record<string, number> = {};
  for (let i = 0; i < P.length; i++) {
    const val = Math.max(0, res.x[i]);
    plan[P[i]] = val;
    unmet_units[P[i]] = Math.max(0, demand[P[i]] - val);
  }

  const constraints: LpConstraint[] = [];
  for (let r = 0; r < numResourceRows; r++) {
    let used = 0;
    for (let j = 0; j < P.length; j++) {
      used += A[r][j] * res.x[j];
    }
    const cap = b[r];
    const slack = cap - used;
    constraints.push({
      name: names[r],
      capacity: cap,
      used,
      util: cap > 0 ? used / cap : 0,
      shadow_price: Math.max(0, res.duals[r]),
      binding: slack < 1e-6,
    });
  }

  return {
    status: "optimal",
    plan,
    margin_per_day: res.obj,
    demand,
    constraints,
    unmet_units,
  };
}

export function findBreakevenMultiplier(m: TwinModel): number | null {
  for (let step = 100; step <= 250; step++) {
    const x = step / 100;
    const r = productMixLp(m, x);
    if (r.constraints.some((c) => c.binding)) {
      return Number(x.toFixed(2));
    }
  }
  return null;
}

export interface FrontierPoint {
  ss_mult: number;
  fill_rate: number;
  profit: number;
  working_capital: number;
  holding: number;
  penalty: number;
}

function mean(arr: number[]): number {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

export function safetyStockFrontier(
  m: TwinModel,
  scen: Scenario,
  mults: number[] = [0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5],
  n = 20
): FrontierPoint[] {
  return mults.map((k) => {
    const s = createScenario({
      ...scen,
      replan: true,
      ss_mult: k,
      id: `${scen.id}-ss${k}`,
    });
    const r = runMc(m, s, n, 1000, false);
    return {
      ss_mult: k,
      fill_rate: mean(r.kpi.fill_rate),
      profit: mean(r.kpi.profit),
      working_capital: mean(r.kpi.working_capital),
      holding: mean(r.kpi.holding),
      penalty: mean(r.kpi.penalty),
    };
  });
}

export function pickPolicy(rows: FrontierPoint[], targetFill = 0.97): FrontierPoint {
  const ok = rows.filter((r) => r.fill_rate >= targetFill);
  if (ok.length > 0) {
    return ok.reduce((best, cur) => (cur.profit > best.profit ? cur : best));
  }
  return rows.reduce((best, cur) => (cur.fill_rate > best.fill_rate ? cur : best));
}
