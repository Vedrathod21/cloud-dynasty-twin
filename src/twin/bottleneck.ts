import { TwinModel } from "./model.js";
import { Scenario, createScenario } from "./scenario.js";
import { DAYS, ML_FEATURES, WARMUP, simulate } from "./sim.js";
import { McResult } from "./stats.js";

export interface BottleneckRank {
  constraint: string;
  short_units: number;
}

export function rankBottlenecks(mc: McResult): BottleneckRank[] {
  const rows: BottleneckRank[] = [];
  for (const [k, v] of Object.entries(mc.kpi)) {
    if (k.startsWith("short_")) {
      const m = v.reduce((a, b) => a + b, 0) / v.length;
      rows.push({ constraint: k.slice(6), short_units: m });
    }
  }
  return rows.sort((a, b) => b.short_units - a.short_units);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomScenario(rng: () => number, i: number): Scenario {
  const sups = ["SUP-APEX", "SUP-MAGX", "SUP-CULN", "SUP-ELEC", "SUP-SEAL"];
  const base: Record<string, number> = {
    "SUP-APEX": 5,
    "SUP-MAGX": 14,
    "SUP-CULN": 7,
    "SUP-ELEC": 10,
    "SUP-SEAL": 4,
  };
  const ltMultChoices = [1.0, 1.0, 1.4, 1.8, 2.4];
  const supplier_lt: Record<string, number> = {};
  const supplier_lt_cv: Record<string, number> = {};
  for (const s of sups) {
    const choice = ltMultChoices[Math.floor(rng() * ltMultChoices.length)];
    supplier_lt[s] = base[s] * choice;
    supplier_lt_cv[s] = 0.15 + rng() * 0.25;
  }

  return createScenario({
    id: `R${i}`,
    name: "rand",
    shock_day: 30 + Math.floor(rng() * 40),
    supplier_lt,
    supplier_lt_cv,
    demand_mult: 0.9 + rng() * 0.4,
    demand_duration: 20 + Math.floor(rng() * 70),
    headcount_mult: {
      "WS-ASSY": 0.8 + rng() * 0.2,
      "WS-TEST": 0.8 + rng() * 0.2,
    },
    ss_mult: 0.4 + rng() * 1.1,
    replan: rng() < 0.3,
  });
}

export interface Dataset {
  X: number[][];
  y: number[];
  groups: number[];
}

export function buildDataset(m: TwinModel, nRuns = 70, seed = 7): Dataset {
  const rng = mulberry32(seed);
  const X: number[][] = [];
  const y: number[] = [];
  const groups: number[] = [];
  const maxKeepDay = DAYS - 1 - 7;

  for (let i = 0; i < nRuns; i++) {
    const sc = randomScenario(rng, i);
    const out = simulate(m, sc, 50_000 + i, true);
    for (const row of out.ml ?? []) {
      if (row.day >= WARMUP && row.day < maxKeepDay) {
        X.push(row.features);
        y.push(row.label);
        groups.push(i);
      }
    }
  }
  return { X, y, groups };
}

type TreeNode =
  | { leaf: true; value: number }
  | { leaf: false; feature: number; threshold: number; left: TreeNode; right: TreeNode };

function sigmoid(z: number): number {
  if (z >= 30) return 1 - 1e-13;
  if (z <= -30) return 1e-13;
  return 1 / (1 + Math.exp(-z));
}

function findBin(thresholds: number[], val: number): number {
  let lo = 0;
  let hi = thresholds.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (val <= thresholds[mid]) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

function buildHistTree(
  binnedX: Uint8Array[],
  grad: Float64Array,
  hess: Float64Array,
  indices: Int32Array,
  thresholds: number[][],
  depth: number,
  maxDepth: number,
  minLeafCount = 20,
  lambda = 1.0
): TreeNode {
  let gSum = 0;
  let hSum = 0;
  const nIdx = indices.length;
  for (let k = 0; k < nIdx; k++) {
    const idx = indices[k];
    gSum += grad[idx];
    hSum += hess[idx];
  }
  const leafVal = -gSum / (hSum + lambda);

  if (depth >= maxDepth || nIdx < minLeafCount * 2) {
    return { leaf: true, value: leafVal };
  }

  const baseScore = (gSum * gSum) / (hSum + lambda);
  let bestGain = 1e-6;
  let bestFeature = -1;
  let bestBin = -1;

  const nFeatures = thresholds.length;
  const gHist = new Float64Array(16);
  const hHist = new Float64Array(16);
  const cHist = new Int32Array(16);

  for (let f = 0; f < nFeatures; f++) {
    const thrs = thresholds[f];
    const nBins = thrs.length + 1;
    if (nBins <= 1) continue;
    gHist.fill(0, 0, nBins);
    hHist.fill(0, 0, nBins);
    cHist.fill(0, 0, nBins);

    const col = binnedX[f];
    for (let k = 0; k < nIdx; k++) {
      const idx = indices[k];
      const b = col[idx];
      gHist[b] += grad[idx];
      hHist[b] += hess[idx];
      cHist[b] += 1;
    }

    let gL = 0;
    let hL = 0;
    let cL = 0;
    for (let b = 0; b < nBins - 1; b++) {
      gL += gHist[b];
      hL += hHist[b];
      cL += cHist[b];
      const cR = nIdx - cL;
      if (cL < minLeafCount || cR < minLeafCount) continue;
      const gR = gSum - gL;
      const hR = hSum - hL;
      const gain =
        (gL * gL) / (hL + lambda) + (gR * gR) / (hR + lambda) - baseScore;
      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = f;
        bestBin = b;
      }
    }
  }

  if (bestFeature === -1) {
    return { leaf: true, value: leafVal };
  }

  const bestCol = binnedX[bestFeature];
  let leftCount = 0;
  for (let k = 0; k < nIdx; k++) {
    if (bestCol[indices[k]] <= bestBin) leftCount++;
  }
  const leftIdx = new Int32Array(leftCount);
  const rightIdx = new Int32Array(nIdx - leftCount);
  let li = 0;
  let ri = 0;
  for (let k = 0; k < nIdx; k++) {
    const idx = indices[k];
    if (bestCol[idx] <= bestBin) leftIdx[li++] = idx;
    else rightIdx[ri++] = idx;
  }

  return {
    leaf: false,
    feature: bestFeature,
    threshold: thresholds[bestFeature][bestBin],
    left: buildHistTree(
      binnedX,
      grad,
      hess,
      leftIdx,
      thresholds,
      depth + 1,
      maxDepth,
      minLeafCount,
      lambda
    ),
    right: buildHistTree(
      binnedX,
      grad,
      hess,
      rightIdx,
      thresholds,
      depth + 1,
      maxDepth,
      minLeafCount,
      lambda
    ),
  };
}

function evalTree(node: TreeNode, row: number[]): number {
  let cur = node;
  while (!cur.leaf) {
    cur = row[cur.feature] <= cur.threshold ? cur.left : cur.right;
  }
  return cur.value;
}

export class GradientBoostedRiskModel {
  private baseScore = 0;
  private learningRate = 0.12;
  private trees: TreeNode[] = [];

  fit(
    X: number[][],
    y: number[],
    options: { nEstimators?: number; learningRate?: number; maxDepth?: number } = {}
  ): void {
    const nEstimators = options.nEstimators ?? 30;
    this.learningRate = options.learningRate ?? 0.12;
    const maxDepth = options.maxDepth ?? 3;

    const n = X.length;
    const nFeatures = X[0]?.length ?? 0;
    const posRate = Math.min(0.999, Math.max(0.001, y.reduce((a, b) => a + b, 0) / n));
    this.baseScore = Math.log(posRate / (1 - posRate));

    // Precompute up to 15 quantile thresholds per feature & quantize X once
    const thresholds: number[][] = [];
    const binnedX: Uint8Array[] = [];
    for (let f = 0; f < nFeatures; f++) {
      const col = X.map((r) => r[f]).sort((a, b) => a - b);
      const thrs: number[] = [];
      for (let q = 1; q < 16; q++) {
        const val = col[Math.floor((q * n) / 16)];
        if (thrs.length === 0 || val > thrs[thrs.length - 1] + 1e-9) {
          thrs.push(val);
        }
      }
      thresholds.push(thrs);
      const bins = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        bins[i] = findBin(thrs, X[i][f]);
      }
      binnedX.push(bins);
    }

    const preds = new Float64Array(n).fill(this.baseScore);
    const grad = new Float64Array(n);
    const hess = new Float64Array(n);
    const allIndices = new Int32Array(n);
    for (let i = 0; i < n; i++) allIndices[i] = i;
    this.trees = [];

    for (let t = 0; t < nEstimators; t++) {
      for (let i = 0; i < n; i++) {
        const p = sigmoid(preds[i]);
        grad[i] = p - y[i];
        hess[i] = Math.max(1e-6, p * (1 - p));
      }
      const tree = buildHistTree(
        binnedX,
        grad,
        hess,
        allIndices,
        thresholds,
        0,
        maxDepth
      );
      this.trees.push(tree);
      for (let i = 0; i < n; i++) {
        preds[i] += this.learningRate * evalTree(tree, X[i]);
      }
    }
  }

  predictProba(X: number[][]): number[] {
    return X.map((row) => {
      let score = this.baseScore;
      for (const tree of this.trees) {
        score += this.learningRate * evalTree(tree, row);
      }
      return sigmoid(score);
    });
  }
}

export function rocAucScore(yTrue: number[], yScore: number[]): number {
  const pairs = yTrue
    .map((y, i) => ({ y, s: yScore[i] }))
    .sort((a, b) => b.s - a.s);
  const totalPos = pairs.filter((p) => p.y === 1).length;
  const totalNeg = pairs.length - totalPos;
  if (totalPos === 0 || totalNeg === 0) return 0.5;

  let tp = 0;
  let fp = 0;
  let prevTp = 0;
  let prevFp = 0;
  let area = 0;
  let i = 0;
  while (i < pairs.length) {
    let j = i;
    while (j + 1 < pairs.length && pairs[j + 1].s === pairs[i].s) j++;
    for (let k = i; k <= j; k++) {
      if (pairs[k].y === 1) tp++;
      else fp++;
    }
    area += ((fp - prevFp) * (tp + prevTp)) / 2;
    prevTp = tp;
    prevFp = fp;
    i = j + 1;
  }
  return area / (totalPos * totalNeg);
}

export function averagePrecisionScore(yTrue: number[], yScore: number[]): number {
  const pairs = yTrue
    .map((y, i) => ({ y, s: yScore[i] }))
    .sort((a, b) => b.s - a.s);
  const totalPos = pairs.filter((p) => p.y === 1).length;
  if (totalPos === 0) return 0;

  let tp = 0;
  let ap = 0;
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i].y === 1) {
      tp++;
      ap += tp / (i + 1);
    }
  }
  return ap / totalPos;
}

export interface PredictorMetrics {
  model_type: string;
  features: readonly string[];
  rows_train: number;
  rows_test: number;
  positive_rate: number;
  auc: number;
  avg_precision: number;
  "precision@0.5": number;
  "recall@0.5": number;
  "f1@0.5": number;
  rule_baseline_auc: number;
  importance: Record<string, number>;
}

export function trainPredictor(
  m: TwinModel,
  nRuns = 70
): { clf: GradientBoostedRiskModel; metrics: PredictorMetrics } {
  const { X, y, groups } = buildDataset(m, nRuns);
  const uniqueGroups = Array.from(new Set(groups));
  const splitIdx = Math.max(1, Math.floor(uniqueGroups.length * 0.7));
  const trainGroupSet = new Set(uniqueGroups.slice(0, splitIdx));

  const Xtr: number[][] = [];
  const ytr: number[] = [];
  const Xte: number[][] = [];
  const yte: number[] = [];

  for (let i = 0; i < X.length; i++) {
    if (trainGroupSet.has(groups[i])) {
      Xtr.push(X[i]);
      ytr.push(y[i]);
    } else {
      Xte.push(X[i]);
      yte.push(y[i]);
    }
  }

  const clf = new GradientBoostedRiskModel();
  clf.fit(Xtr, ytr, { nEstimators: 35, learningRate: 0.12, maxDepth: 3 });

  const p = clf.predictProba(Xte);
  const rule = Xte.map((row) => 1.0 / (1.0 + Math.max(0, row[0])));

  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (let i = 0; i < yte.length; i++) {
    const pred = p[i] >= 0.5 ? 1 : 0;
    if (pred === 1 && yte[i] === 1) tp++;
    else if (pred === 1 && yte[i] === 0) fp++;
    else if (pred === 0 && yte[i] === 1) fn++;
  }
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 =
    precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  const baseAuc = rocAucScore(yte, p);
  const permRng = mulberry32(42);
  const importance: Record<string, number> = {};
  const sampleLimit = Math.min(Xte.length, 4000);
  const Xsub = Xte.slice(0, sampleLimit);
  const ysub = yte.slice(0, sampleLimit);
  const subAuc = rocAucScore(ysub, clf.predictProba(Xsub));

  for (let f = 0; f < ML_FEATURES.length; f++) {
    const Xperm = Xsub.map((r) => [...r]);
    for (let i = Xperm.length - 1; i > 0; i--) {
      const j = Math.floor(permRng() * (i + 1));
      const tmp = Xperm[i][f];
      Xperm[i][f] = Xperm[j][f];
      Xperm[j][f] = tmp;
    }
    const permAuc = rocAucScore(ysub, clf.predictProba(Xperm));
    importance[ML_FEATURES[f]] = Math.max(0, subAuc - permAuc);
  }

  const posCount = y.reduce((a, b) => a + b, 0);
  return {
    clf,
    metrics: {
      model_type: "GradientBoostedDecisionTrees(depth=3, n=35)",
      features: ML_FEATURES,
      rows_train: Xtr.length,
      rows_test: Xte.length,
      positive_rate: y.length > 0 ? posCount / y.length : 0,
      auc: baseAuc,
      avg_precision: averagePrecisionScore(yte, p),
      "precision@0.5": precision,
      "recall@0.5": recall,
      "f1@0.5": f1,
      rule_baseline_auc: rocAucScore(yte, rule),
      importance,
    },
  };
}

export interface MaterialRiskRow {
  material: string;
  mean_risk: number;
  max_risk: number;
  days_above_50pct: number;
  first_alert_day: number | null;
  peak_day: number | null;
  drivers: {
    min_cover_days: number;
    max_lt_gap_days: number;
    min_ip_to_rop: number;
  };
}

export function riskReport(
  m: TwinModel,
  scen: Scenario,
  clf: GradientBoostedRiskModel,
  seed = 1000
): MaterialRiskRow[] {
  const out = simulate(m, scen, seed, true);
  const rows = out.ml ?? [];
  const risks = clf.predictProba(rows.map((r) => r.features));

  const report: MaterialRiskRow[] = [];
  for (let j = 0; j < out.materials.length; j++) {
    const mid = out.materials[j];
    const matRows: Array<{ day: number; risk: number; features: number[] }> = [];
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].materialIdx === j && rows[i].day >= WARMUP) {
        matRows.push({
          day: rows[i].day,
          risk: risks[i],
          features: rows[i].features,
        });
      }
    }
    const meanRisk =
      matRows.reduce((acc, r) => acc + r.risk, 0) / Math.max(1, matRows.length);
    let maxRisk = 0;
    let peakDay: number | null = null;
    let daysAbove50 = 0;
    let firstAlert: number | null = null;
    let minCover = Infinity;
    let maxLtGap = -Infinity;
    let minIpRop = Infinity;

    for (const r of matRows) {
      if (r.risk > maxRisk) {
        maxRisk = r.risk;
        peakDay = r.day;
      }
      if (r.risk >= 0.5) {
        daysAbove50++;
        if (firstAlert === null) firstAlert = r.day;
      }
      if (r.features[0] < minCover) minCover = r.features[0];
      if (r.features[5] > maxLtGap) maxLtGap = r.features[5];
      if (r.features[3] < minIpRop) minIpRop = r.features[3];
    }

    report.push({
      material: mid,
      mean_risk: meanRisk,
      max_risk: maxRisk,
      days_above_50pct: daysAbove50,
      first_alert_day: firstAlert,
      peak_day: peakDay,
      drivers: {
        min_cover_days: Number.isFinite(minCover) ? minCover : 0,
        max_lt_gap_days: Number.isFinite(maxLtGap) ? maxLtGap : 0,
        min_ip_to_rop: Number.isFinite(minIpRop) ? minIpRop : 0,
      },
    });
  }

  return report.sort((a, b) => b.mean_risk - a.mean_risk);
}
