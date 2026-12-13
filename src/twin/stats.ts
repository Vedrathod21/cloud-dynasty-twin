import { TwinModel } from "./model.js";
import { Scenario } from "./scenario.js";
import { DAYS, simulate } from "./sim.js";

export const N_RUNS = 40;
export const BASE_SEED = 1000;

export interface McResult {
  scenario: Scenario;
  kpi: Record<string, number[]>;
  n: number;
  materials: string[];
  products: string[];
  workstations: string[];
  series_mean?: {
    inv_rm: number[][];
    backlog: number[][];
    output: number[][];
    util_mach: number[][];
    util_lab: number[][];
    blocked_mat: number[][];
    oee: number[][];
    inv_value: number[];
    revenue: number[];
    demand: number[];
    purchases: number[];
    cogs: number[];
    labor: number[];
    machine: number[];
    holding: number[];
    penalty: number[];
    downtime_hours: number[];
    scrap_units: number[];
  };
}

function mean2d(matrices: number[][][]): number[][] {
  const rows = matrices[0].length;
  const cols = matrices[0][0]?.length ?? DAYS;
  const n = matrices.length;
  const out = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (const mat of matrices) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        out[r][c] += mat[r][c] / n;
      }
    }
  }
  return out;
}

function mean1d(arrays: number[][]): number[] {
  const cols = arrays[0].length;
  const n = arrays.length;
  const out = new Array<number>(cols).fill(0);
  for (const arr of arrays) {
    for (let c = 0; c < cols; c++) out[c] += arr[c] / n;
  }
  return out;
}

export function runMc(
  model: TwinModel,
  scen: Scenario,
  n = N_RUNS,
  baseSeed = BASE_SEED,
  keepSeries = true
): McResult {
  const runs = Array.from({ length: n }, (_, i) =>
    simulate(model, scen, baseSeed + i)
  );
  const keySet = new Set<string>();
  for (const r of runs) {
    for (const k of Object.keys(r.kpi)) keySet.add(k);
  }
  const kpi: Record<string, number[]> = {};
  for (const k of Array.from(keySet).sort()) {
    kpi[k] = runs.map((r) => r.kpi[k] ?? 0.0);
  }

  const out: McResult = {
    scenario: scen,
    kpi,
    n,
    materials: runs[0].materials,
    products: runs[0].products,
    workstations: runs[0].workstations,
  };

  if (keepSeries) {
    out.series_mean = {
      inv_rm: mean2d(runs.map((r) => r.series.inv_rm)),
      backlog: mean2d(runs.map((r) => r.series.backlog)),
      output: mean2d(runs.map((r) => r.series.output)),
      util_mach: mean2d(runs.map((r) => r.series.util_mach)),
      util_lab: mean2d(runs.map((r) => r.series.util_lab)),
      blocked_mat: mean2d(runs.map((r) => r.series.blocked_mat)),
      oee: mean2d(runs.map((r) => r.series.oee)),
      inv_value: mean1d(runs.map((r) => r.series.inv_value)),
      revenue: mean1d(runs.map((r) => r.series.revenue)),
      demand: mean1d(runs.map((r) => r.series.demand)),
      purchases: mean1d(runs.map((r) => r.series.purchases)),
      cogs: mean1d(runs.map((r) => r.series.cogs)),
      labor: mean1d(runs.map((r) => r.series.labor)),
      machine: mean1d(runs.map((r) => r.series.machine)),
      holding: mean1d(runs.map((r) => r.series.holding)),
      penalty: mean1d(runs.map((r) => r.series.penalty)),
      downtime_hours: mean1d(runs.map((r) => r.series.downtime_hours)),
      scrap_units: mean1d(runs.map((r) => r.series.scrap_units)),
    };
  }
  return out;
}

// Lanczos log-gamma for incomplete beta / Student-t distribution
function logGamma(z: number): number {
  const p = [
    676.5203681218851,
    -1259.1392167224028,
    771.3234287776531,
    -176.6150291621406,
    12.507343278686905,
    -0.13857109526572012,
    9.984369578019572e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  z -= 1;
  let x = 0.9999999999998099;
  for (let i = 0; i < p.length; i++) x += p[i] / (z + i + 1);
  const t = z + p.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

function betaCf(a: number, b: number, x: number): number {
  const MAXIT = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function regBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) -
      logGamma(a) -
      logGamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaCf(a, b, x)) / a;
  }
  return 1 - (bt * betaCf(b, a, 1 - x)) / b;
}

function studentTTwoSidedP(tAbs: number, df: number): number {
  if (!Number.isFinite(tAbs)) return 0.0;
  const x = df / (df + tAbs * tAbs);
  return regBeta(df / 2, 0.5, x);
}

function studentTQuantile975(df: number): number {
  let lo = 1.5;
  let hi = 13.0;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const pTwo = studentTTwoSidedP(mid, df);
    if (pTwo > 0.05) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t *
                                  (1.48851587 +
                                    t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? r : 2 - r;
}

function wilcoxonP(diffs: number[]): number {
  const nz = diffs.filter((d) => Math.abs(d) > 1e-12);
  const n = nz.length;
  if (n === 0) return 1.0;
  const absPairs = nz
    .map((d) => ({ abs: Math.abs(d), sign: d > 0 ? 1 : -1 }))
    .sort((a, b) => a.abs - b.abs);

  let wPlus = 0;
  let wMinus = 0;
  let tieCorrection = 0;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && Math.abs(absPairs[j + 1].abs - absPairs[i].abs) < 1e-12) {
      j++;
    }
    const avgRank = (i + 1 + j + 1) / 2;
    const t = j - i + 1;
    tieCorrection += t * t * t - t;
    for (let k = i; k <= j; k++) {
      if (absPairs[k].sign > 0) wPlus += avgRank;
      else wMinus += avgRank;
    }
    i = j + 1;
  }

  const w = Math.min(wPlus, wMinus);
  const mean = (n * (n + 1)) / 4;
  const sd = Math.sqrt(
    Math.max(1e-12, (n * (n + 1) * (2 * n + 1) - tieCorrection / 2) / 24)
  );
  const z = (w - mean) / sd;
  return Math.min(1.0, Math.max(0.0, erfc(Math.abs(z) / Math.SQRT2)));
}

function meanArr(x: number[]): number {
  return x.reduce((a, b) => a + b, 0) / x.length;
}

function stdSample(x: number[], meanVal: number): number {
  if (x.length < 2) return 0;
  const s = x.reduce((acc, v) => acc + (v - meanVal) ** 2, 0);
  return Math.sqrt(s / (x.length - 1));
}

export function ci95(x: number[]): [number, number, number] {
  const m = meanArr(x);
  if (x.length < 2) return [m, m, m];
  const h = (studentTQuantile975(x.length - 1) * stdSample(x, m)) / Math.sqrt(x.length);
  return [m, m - h, m + h];
}

export interface PairedComparison {
  delta: number;
  ci_low: number;
  ci_high: number;
  p_t: number;
  p_wilcoxon: number;
  cohens_dz: number;
  rel_delta: number | null;
}

export function pairedCompare(base: number[], other: number[]): PairedComparison {
  const n = Math.min(base.length, other.length);
  const d = Array.from({ length: n }, (_, i) => other[i] - base[i]);
  const mean = meanArr(d);
  const sd = stdSample(d, mean);

  let p = 1.0;
  let pw = 1.0;
  if (sd < 1e-12) {
    p = Math.abs(mean) < 1e-12 ? 1.0 : 0.0;
    pw = p;
  } else {
    const tStat = Math.abs(mean / (sd / Math.sqrt(n)));
    p = studentTTwoSidedP(tStat, n - 1);
    pw = wilcoxonP(d);
  }

  const h = n > 1 ? (studentTQuantile975(n - 1) * sd) / Math.sqrt(n) : 0.0;
  const baseMean = meanArr(base.slice(0, n));
  return {
    delta: mean,
    ci_low: mean - h,
    ci_high: mean + h,
    p_t: p,
    p_wilcoxon: pw,
    cohens_dz: sd > 1e-12 ? mean / sd : 0.0,
    rel_delta: Math.abs(baseMean) > 1e-12 ? mean / baseMean : null,
  };
}

export function summarize(
  res: McResult,
  keys: string[]
): Record<string, { mean: number; lo: number; hi: number }> {
  const out: Record<string, { mean: number; lo: number; hi: number }> = {};
  for (const k of keys) {
    const [mean, lo, hi] = ci95(res.kpi[k]);
    out[k] = { mean, lo, hi };
  }
  return out;
}
