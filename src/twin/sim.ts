import {
  TwinModel,
  workstationGrossMachineHours,
  workstationMachineHours,
} from "./model.js";
import { Scenario } from "./scenario.js";

export const WARMUP = 30;
export const HORIZON = 180;
export const DAYS = WARMUP + HORIZON;
export const CANCEL_AFTER = 30;

export const ML_FEATURES = [
  "cover_days",
  "pipeline_cover_days",
  "next_arrival_in",
  "ip_to_rop",
  "observed_lt",
  "lt_gap",
  "backlog_ratio",
  "max_labor_util_7d",
  "blocked_days_7d",
] as const;

export interface RmPolicyEntry {
  d: number;
  ss: number;
  rop: number;
  S: number;
  lt: number;
  sdl: number;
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

function normalMatrix(rng: () => number, rows: number, cols: number): number[][] {
  const mat: number[][] = [];
  for (let i = 0; i < rows; i++) {
    const row: number[] = new Array(cols);
    for (let j = 0; j < cols; j++) {
      let u1 = rng();
      while (u1 <= 1e-12) u1 = rng();
      const u2 = rng();
      row[j] = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    }
    mat.push(row);
  }
  return mat;
}

function lognorm(z: number, cv: number): number {
  const s2 = Math.log(1.0 + cv * cv);
  return Math.exp(Math.sqrt(s2) * z - s2 / 2.0);
}

export function rmPolicy(
  model: TwinModel,
  ltPlan: Record<string, [number, number]>,
  demMult: number,
  z: number,
  ssMult: number,
  coverDays = 7.0
): Record<string, RmPolicyEntry> {
  const out: Record<string, RmPolicyEntry> = {};
  for (const [mid, mat] of Object.entries(model.materials)) {
    const mu = model.materialDailyDemand(mid, demMult);
    const sd = model.materialDailySd(mid, demMult);
    const [lt, sdl] = ltPlan[mid];
    const ss = ssMult * z * Math.sqrt(lt * sd * sd + mu * sdl * (mu * sdl));
    const rop = mu * lt + ss;
    const q = Math.max(mat.moq, mu * coverDays);
    out[mid] = { d: mu, ss, rop, S: rop + q, lt, sdl };
  }
  return out;
}

export function baselineLtPlan(model: TwinModel): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const [mid, m] of Object.entries(model.materials)) {
    const sup = model.suppliers[m.supplier];
    out[mid] = [sup.base_lt, sup.base_lt * sup.lt_cv];
  }
  return out;
}

export function actualLtPlan(
  model: TwinModel,
  scen: Scenario
): Record<string, [number, number]> {
  const plan: Record<string, [number, number]> = {};
  for (const [mid, m] of Object.entries(model.materials)) {
    const sup = model.suppliers[m.supplier];
    let lt = scen.supplier_lt[sup.id] ?? sup.base_lt;
    const cv = scen.supplier_lt_cv[sup.id] ?? sup.lt_cv;
    let sd = lt * cv;
    if (sup.id in scen.alt_source) {
      const [share, ltAlt] = scen.alt_source[sup.id];
      const mean = (1 - share) * lt + share * ltAlt;
      const variance =
        (1 - share) * (sd * sd + lt * lt) +
        share * ((ltAlt * cv) ** 2 + ltAlt * ltAlt) -
        mean * mean;
      lt = mean;
      sd = Math.sqrt(Math.max(variance, 0.0));
    }
    plan[mid] = [lt, sd];
  }
  return plan;
}

export interface MlRow {
  materialIdx: number;
  day: number;
  features: number[];
  label: number;
}

export interface SimulationResult {
  kpi: Record<string, number>;
  series: {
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
  materials: string[];
  products: string[];
  workstations: string[];
  ml?: MlRow[];
}

export function simulate(
  model: TwinModel,
  scen: Scenario,
  seed = 0,
  recordMl = false
): SimulationResult {
  const rng = mulberry32(seed + 1);
  // Separate deterministic PRNG for equipment reliability/scrap so existing CRN matrices stay bit-identical
  const equipRng = mulberry32((seed + 1) ^ 0x9e3779b9);
  const P = Object.keys(model.products);
  const M = Object.keys(model.materials);
  const W = Object.keys(model.workstations);
  const nP = P.length;
  const nM = M.length;
  const nW = W.length;

  const zDem = normalMatrix(rng, nP, DAYS);
  const zLt = normalMatrix(rng, nM, DAYS);
  const zLtAlt = normalMatrix(rng, nM, DAYS);
  const zFill = normalMatrix(rng, nM, DAYS);

  const prod = model.products;
  const baseLt = baselineLtPlan(model);
  const staticPlan = rmPolicy(model, baseLt, 1.0, scen.z, scen.ss_mult);
  let plan = staticPlan;
  const dhat: Record<string, number> = {};
  for (const p of P) dhat[p] = prod[p].mean_demand;

  const avgCost: Record<string, number> = {};
  const onhand: Record<string, number> = {};
  const pipeline: Record<string, [number, number, number, number][]> = {};
  const realizedLt: Record<string, number[]> = {};
  for (const m of M) {
    avgCost[m] = model.materials[m].unit_cost;
    onhand[m] = staticPlan[m].S * 0.9;
    pipeline[m] = [];
    realizedLt[m] = [];
  }

  const fg: Record<string, number> = {};
  const wip: Record<string, [number, number][]> = {};
  const queue: Record<string, [number, number][]> = {};
  const stdCost: Record<string, number> = {};
  for (const p of P) {
    fg[p] = prod[p].mean_demand * prod[p].cover_days;
    wip[p] = [];
    queue[p] = [];
    stdCost[p] = model.productMaterialCost(p) + model.productConversionCost(p);
  }

  const zeros = () => new Array<number>(DAYS).fill(0);
  const A = {
    revenue: zeros(),
    cogs: zeros(),
    labor: zeros(),
    machine: zeros(),
    holding: zeros(),
    penalty: zeros(),
    purchases: zeros(),
    ot_hours: zeros(),
    inv_value: zeros(),
    demand: zeros(),
    ship_ontime: zeros(),
    ship_late: zeros(),
    lost: zeros(),
    downtime_hours: zeros(),
    scrap_units: zeros(),
    scrap_cost: zeros(),
  };

  const mat2d = (rows: number) =>
    Array.from({ length: rows }, () => new Array<number>(DAYS).fill(0));
  const invRm = mat2d(nM);
  const backlog = mat2d(nP);
  const output = mat2d(nP);
  const utilMach = mat2d(nW);
  const utilLab = mat2d(nW);
  const oeeMat = mat2d(nW);
  const availMat = mat2d(nW);
  const perfMat = mat2d(nW);
  const qualMat = mat2d(nW);
  const downWsMat = mat2d(nW);
  const blockedMat = mat2d(nM);
  const blockedCap = mat2d(nW);
  const blockedLab = mat2d(nW);
  const shortUnits: Record<string, number> = {};
  const wsobj = model.workstations;
  let ontimeUnits = 0;

  const rawMlRows: Array<{ materialIdx: number; day: number; features: number[] }> = [];

  for (let t = 0; t < DAYS; t++) {
    const shocked = t >= scen.shock_day;
    let dm = 1.0;
    if (scen.shock_day <= t && t < scen.shock_day + scen.demand_duration) {
      dm = scen.demand_mult;
    }

    if (t % 7 === 0 || (scen.replan && t === scen.shock_day)) {
      const sumDhat = P.reduce((acc, p) => acc + dhat[p], 0);
      const sumMean = P.reduce((acc, p) => acc + prod[p].mean_demand, 0);
      const f = sumDhat / sumMean;
      const ltp =
        scen.replan && t >= scen.shock_day
          ? actualLtPlan(model, scen)
          : baseLt;
      plan = rmPolicy(model, ltp, f, scen.z, scen.ss_mult);
    }

    // 1. receive purchase orders
    for (const m of M) {
      const keep: [number, number, number, number][] = [];
      for (const po of pipeline[m]) {
        if (po[0] <= t) {
          const qty = po[1];
          const tot = onhand[m] + qty;
          avgCost[m] =
            tot > 0 ? (onhand[m] * avgCost[m] + qty * po[2]) / tot : po[2];
          onhand[m] = tot;
          A.purchases[t] += qty * po[2];
          realizedLt[m].push(t - po[3]);
          if (realizedLt[m].length > 5) realizedLt[m].shift();
        } else {
          keep.push(po);
        }
      }
      pipeline[m] = keep;
    }

    // 2. receive finished goods
    for (const p of P) {
      const keep: [number, number][] = [];
      for (const [arr, q] of wip[p]) {
        if (arr <= t) {
          fg[p] += q;
        } else {
          keep.push([arr, q]);
        }
      }
      wip[p] = keep;
    }

    // 3/4. demand, shipping, lost orders
    for (let i = 0; i < nP; i++) {
      const p = P[i];
      const pr = prod[p];
      const mu = shocked
        ? pr.mean_demand * dm * (scen.demand_mult_by_product[p] ?? 1.0)
        : pr.mean_demand;
      const d = Math.max(0, Math.round(mu * lognorm(zDem[i][t], pr.demand_cv)));
      dhat[p] = 0.95 * dhat[p] + 0.05 * d;
      if (d > 0) {
        queue[p].push([t, d]);
        A.demand[t] += d;
      }

      while (queue[p].length > 0 && fg[p] > 0) {
        const [od, q] = queue[p][0];
        const ship = Math.min(q, fg[p]);
        fg[p] -= ship;
        A.revenue[t] += ship * pr.price;
        A.cogs[t] += ship * (stdCost[p] - model.productConversionCost(p));
        if (t - od <= pr.promise_days) {
          A.ship_ontime[t] += ship;
        } else {
          A.ship_late[t] += ship;
        }
        if (od >= WARMUP && t - od <= pr.promise_days) {
          ontimeUnits += ship;
        }
        if (ship === q) {
          queue[p].shift();
        } else {
          queue[p][0][1] -= ship;
        }
      }

      let bl = 0;
      const nextQueue: [number, number][] = [];
      for (const item of queue[p]) {
        const age = t - item[0];
        if (age > CANCEL_AFTER) {
          A.lost[t] += item[1];
          continue;
        }
        nextQueue.push(item);
        bl += item[1];
        if (age >= pr.promise_days) {
          A.penalty[t] += item[1] * pr.price * pr.penalty_rate;
        }
      }
      queue[p] = nextQueue;
      backlog[i][t] = bl;
    }

    // 5. production & equipment digital twin state
    const machRem: Record<string, number> = {};
    const labRem: Record<string, number> = {};
    const labReg: Record<string, number> = {};
    const wsPlannedPm: Record<string, number> = {};
    const wsUnplannedDown: Record<string, number> = {};
    const wsGrossH: Record<string, number> = {};
    const wsQualRate: Record<string, number> = {};

    for (let j = 0; j < nW; j++) {
      const w = W[j];
      const ws = wsobj[w];
      const hc = ws.headcount * (shocked ? (scen.headcount_mult[w] ?? 1.0) : 1.0);
      const att = ws.attendance + (shocked ? scen.attendance_delta : 0.0);
      const reg = hc * ws.shift_hours * att * ws.skill_eff;
      labReg[w] = reg;
      labRem[w] = reg * (1 + (scen.overtime ? ws.ot_cap : 0.0));

      const grossH = workstationGrossMachineHours(ws);
      const nominalH = workstationMachineHours(ws);
      wsGrossH[w] = grossH;

      const shockDownFrac = shocked ? Math.min(0.95, Math.max(0, scen.machine_down[w] ?? 0)) : 0;
      let pmH = 0;
      let failH = 0;

      if (scen.maintenance_mode !== "baseline") {
        const pmInterval = Math.max(7, Math.round(ws.pm_interval_days || 30));
        if ((t + j * 5) % pmInterval === 0) {
          pmH = (ws.pm_duration_hours || 2) * (scen.maintenance_mode === "predictive" ? 0.8 : 1.0);
        }
        const failProbPerMachine =
          (1 / Math.max(5, ws.mtbf_days || 45)) *
          (scen.maintenance_mode === "predictive" ? 0.35 : 1.0);
        for (let mIdx = 0; mIdx < ws.machines; mIdx++) {
          if (equipRng() < failProbPerMachine) {
            failH += Math.min(
              ws.hours_per_machine,
              (ws.mttr_hours || 4) * (0.75 + 0.5 * equipRng())
            );
          }
        }
        machRem[w] = Math.max(0, grossH * (1 - shockDownFrac) - pmH - failH);
      } else {
        // Baseline mode preserves nominal efficiency allowance unless explicit machine_down shock is applied
        pmH = Math.max(0, grossH - nominalH);
        failH = nominalH * shockDownFrac;
        machRem[w] = Math.max(0, nominalH * (1 - shockDownFrac));
      }

      wsPlannedPm[w] = pmH;
      wsUnplannedDown[w] = failH;
      wsQualRate[w] = Math.max(
        0.5,
        1 -
          (ws.scrap_rate ?? 0.012) *
            (scen.scrap_mult ?? 1.0) *
            (scen.maintenance_mode === "predictive" ? 0.7 : 1.0)
      );
      if (t >= WARMUP) {
        A.downtime_hours[t] += failH + (scen.maintenance_mode !== "baseline" ? pmH : 0);
      } else if (scen.maintenance_mode !== "baseline") {
        A.downtime_hours[t] += failH + pmH;
      }
      downWsMat[j][t] = failH + (scen.maintenance_mode !== "baseline" ? pmH : 0);
    }
    const machCap0 = { ...machRem };
    const labReg0 = { ...labReg };

    const order = [...P].sort((a, b) => {
      const ra =
        queue[a].reduce((acc, x) => acc + x[1], 0) /
        Math.max(1.0, prod[a].mean_demand);
      const rb =
        queue[b].reduce((acc, x) => acc + x[1], 0) /
        Math.max(1.0, prod[b].mean_demand);
      return rb - ra;
    });

    for (const p of order) {
      const pr = prod[p];
      const i = P.indexOf(p);
      const tgt = pr.mean_demand * pr.cover_days;
      const bl = queue[p].reduce((acc, x) => acc + x[1], 0);
      const wipQty = wip[p].reduce((acc, x) => acc + x[1], 0);
      const want = Math.max(0.0, tgt + bl - fg[p] - wipQty);
      if (want < 1) continue;

      let limMat = Infinity;
      let matId = "";
      for (const [m, q] of Object.entries(model.bom[p])) {
        const l = Math.floor(onhand[m] / q);
        if (l < limMat) {
          limMat = l;
          matId = m;
        }
      }

      let limMach = Infinity;
      let machId = "";
      let limLab = Infinity;
      let labId = "";
      for (const [w, h] of Object.entries(model.routing[p])) {
        const lm = Math.floor(machRem[w] / h + 1e-9);
        const ll = Math.floor(labRem[w] / (h * wsobj[w].crew) + 1e-9);
        if (lm < limMach) {
          limMach = lm;
          machId = w;
        }
        if (ll < limLab) {
          limLab = ll;
          labId = w;
        }
      }

      const qty = Math.floor(Math.max(0, Math.min(want, limMat, limMach, limLab)));
      if (qty < want) {
        const lims: Array<["MAT" | "CAP" | "LAB", number, string]> = [
          ["MAT", limMat, matId],
          ["CAP", limMach, machId],
          ["LAB", limLab, labId],
        ];
        lims.sort((a, b) => a[1] - b[1]);
        const [cause, , ent] = lims[0];
        const key = `${cause}:${ent}`;
        if (t >= WARMUP) {
          shortUnits[key] = (shortUnits[key] ?? 0) + (want - qty);
        }
        if (cause === "MAT") {
          blockedMat[M.indexOf(ent)][t] = 1;
        } else if (cause === "CAP") {
          blockedCap[W.indexOf(ent)][t] = 1;
        } else {
          blockedLab[W.indexOf(ent)][t] = 1;
        }
      }

      if (qty > 0) {
        for (const [m, q] of Object.entries(model.bom[p])) {
          onhand[m] -= qty * q;
        }
        let routeScrapFactor = 0;
        for (const [w, h] of Object.entries(model.routing[p])) {
          machRem[w] -= qty * h;
          labRem[w] -= qty * h * wsobj[w].crew;
          routeScrapFactor = Math.max(routeScrapFactor, 1 - wsQualRate[w]);
        }
        const applyUnitScrap =
          scen.maintenance_mode !== "baseline" || (scen.scrap_mult ?? 1.0) !== 1.0;
        const scrapUnits = applyUnitScrap ? Math.round(qty * routeScrapFactor) : 0;
        const goodQty = Math.max(0, qty - scrapUnits);
        if (scrapUnits > 0) {
          A.scrap_units[t] += scrapUnits;
          A.scrap_cost[t] += scrapUnits * stdCost[p];
        }
        wip[p].push([t + 1, goodQty]);
        output[i][t] = goodQty;
      }
    }

    for (let j = 0; j < nW; j++) {
      const w = W[j];
      const usedM = machCap0[w] - machRem[w];
      const usedL =
        labReg0[w] * (1 + (scen.overtime ? wsobj[w].ot_cap : 0.0)) - labRem[w];
      utilMach[j][t] = machCap0[w] ? usedM / machCap0[w] : 0;
      utilLab[j][t] = labReg0[w] ? usedL / labReg0[w] : 0;

      const availRate = wsGrossH[w] > 0 ? Math.min(1, machCap0[w] / wsGrossH[w]) : 1;
      const perfRate = machCap0[w] > 0 ? Math.min(1, usedM / machCap0[w]) : 0;
      const qualRate = wsQualRate[w];
      availMat[j][t] = availRate;
      perfMat[j][t] = perfRate;
      qualMat[j][t] = qualRate;
      oeeMat[j][t] = availRate * perfRate * qualRate;

      const ot = Math.max(0.0, usedL - labReg0[w]);
      A.ot_hours[t] += ot;
      A.labor[t] += labReg0[w] * wsobj[w].wage + ot * wsobj[w].wage * 1.5;
      A.machine[t] += usedM * wsobj[w].machine_var_cost;
    }

    // 6. replenishment
    for (let j = 0; j < nM; j++) {
      const m = M[j];
      const sup = model.suppliers[model.materials[m].supplier];
      let netReq = 0;
      for (const p of P) {
        const qSum = queue[p].reduce((acc, x) => acc + x[1], 0);
        netReq += qSum * (model.bom[p][m] ?? 0);
      }
      const pipSum = pipeline[m].reduce((acc, po) => acc + po[1], 0);
      const ip = onhand[m] + pipSum - netReq;
      const pl = plan[m];
      if (ip <= pl.rop) {
        let q = Math.max(model.materials[m].moq, pl.S - ip);
        q = Math.ceil(q / model.materials[m].moq) * model.materials[m].moq;
        const ltMean = shocked
          ? (scen.supplier_lt[sup.id] ?? sup.base_lt)
          : sup.base_lt;
        const ltCv = shocked
          ? (scen.supplier_lt_cv[sup.id] ?? sup.lt_cv)
          : sup.lt_cv;
        const cm = shocked ? (scen.cost_mult[m] ?? 1.0) : 1.0;
        const cost = model.materials[m].unit_cost * cm;
        const [share, ltAlt, pm] =
          shocked && scen.alt_source[sup.id]
            ? scen.alt_source[sup.id]
            : [0.0, 0, 1.0];
        const qAlt = Math.round(q * share);
        const qMain = q - qAlt;
        if (qMain > 0) {
          const L = Math.max(1, Math.round(ltMean * lognorm(zLt[j][t], ltCv)));
          const f = Math.min(1.0, Math.max(0.9, sup.fill + 0.02 * zFill[j][t]));
          pipeline[m].push([t + L, Math.round(qMain * f), cost, t]);
        }
        if (qAlt > 0) {
          const L2 = Math.max(
            1,
            Math.round(ltAlt * lognorm(zLtAlt[j][t], ltCv))
          );
          pipeline[m].push([t + L2, qAlt, cost * pm, t]);
        }
      }
    }

    // 7. costs & snapshots
    const invVal =
      M.reduce((acc, m) => acc + onhand[m] * avgCost[m], 0) +
      P.reduce((acc, p) => acc + fg[p] * stdCost[p], 0);
    A.inv_value[t] = invVal;
    A.holding[t] =
      M.reduce(
        (acc, m) =>
          acc + (onhand[m] * avgCost[m] * model.materials[m].holding_rate) / 365,
        0
      ) + P.reduce((acc, p) => acc + (fg[p] * stdCost[p] * 0.22) / 365, 0);

    for (let j = 0; j < nM; j++) {
      invRm[j][t] = onhand[M[j]];
    }

    if (recordMl) {
      let totBl = 0;
      for (let i = 0; i < nP; i++) totBl += backlog[i][t];
      const totD = P.reduce((acc, p) => acc + prod[p].mean_demand, 0);
      const start7 = Math.max(0, t - 6);
      let maxLab7d = 0;
      for (let wIdx = 0; wIdx < nW; wIdx++) {
        for (let k = start7; k <= t; k++) {
          if (utilLab[wIdx][k] > maxLab7d) maxLab7d = utilLab[wIdx][k];
        }
      }

      for (let j = 0; j < nM; j++) {
        const m = M[j];
        const d = Math.max(1e-6, plan[m].d);
        let pipQty = 0;
        let nextArr = 30.0;
        for (const po of pipeline[m]) {
          pipQty += po[1];
          const eta = po[0] - t;
          if (eta < nextArr) nextArr = eta;
        }
        const ltObs =
          realizedLt[m].length > 0
            ? realizedLt[m].reduce((a, b) => a + b, 0) / realizedLt[m].length
            : plan[m].lt;
        let blocked7d = 0;
        for (let k = start7; k <= t; k++) blocked7d += blockedMat[j][k];

        rawMlRows.push({
          materialIdx: j,
          day: t,
          features: [
            onhand[m] / d,
            pipQty / d,
            nextArr,
            (onhand[m] + pipQty) / Math.max(1.0, plan[m].rop),
            ltObs,
            ltObs - baseLt[m][0],
            totBl / totD,
            maxLab7d,
            blocked7d,
          ],
        });
      }
    }
  }

  // KPI aggregation (post warm-up)
  const sumSlice = (arr: number[]) => {
    let s = 0;
    for (let t = WARMUP; t < DAYS; t++) s += arr[t];
    return s;
  };
  const meanSlice = (arr: number[]) => sumSlice(arr) / HORIZON;

  const dem = sumSlice(A.demand);
  let outputUnits = 0;
  for (let i = 0; i < nP; i++) outputUnits += sumSlice(output[i]);

  let backlogDailySum = 0;
  let maxBacklog = 0;
  for (let t = WARMUP; t < DAYS; t++) {
    let dayBl = 0;
    for (let i = 0; i < nP; i++) dayBl += backlog[i][t];
    backlogDailySum += dayBl;
    if (dayBl > maxBacklog) maxBacklog = dayBl;
  }

  let rmInvSum = 0;
  let matBlockedDays = 0;
  for (let t = WARMUP; t < DAYS; t++) {
    let dayBlocked = false;
    for (let j = 0; j < nM; j++) {
      rmInvSum += invRm[j][t];
      if (blockedMat[j][t] > 0) dayBlocked = true;
    }
    if (dayBlocked) matBlockedDays += 1;
  }

  const revenue = sumSlice(A.revenue);
  const cogs = sumSlice(A.cogs);
  const labor = sumSlice(A.labor);
  const machine = sumSlice(A.machine);
  const holding = sumSlice(A.holding);
  const penalty = sumSlice(A.penalty);
  const scrapCost = sumSlice(A.scrap_cost);
  const profit = revenue - cogs - labor - machine - holding - penalty - scrapCost;

  let oeeSum = 0;
  let availSum = 0;
  let perfSum = 0;
  let qualSum = 0;
  for (let j = 0; j < nW; j++) {
    oeeSum += meanSlice(oeeMat[j]);
    availSum += meanSlice(availMat[j]);
    perfSum += meanSlice(perfMat[j]);
    qualSum += meanSlice(qualMat[j]);
  }

  const kpi: Record<string, number> = {
    revenue,
    cogs,
    labor,
    machine,
    holding,
    penalty,
    scrap_cost: scrapCost,
    scrap_units: sumSlice(A.scrap_units),
    downtime_hours: sumSlice(A.downtime_hours),
    lost_units: sumSlice(A.lost),
    demand_units: dem,
    output_units: outputUnits,
    ot_hours: sumSlice(A.ot_hours),
    avg_backlog: backlogDailySum / HORIZON,
    max_backlog: maxBacklog,
    working_capital: meanSlice(A.inv_value),
    rm_inv_units: rmInvSum / (nM * HORIZON),
    material_blocked_days: matBlockedDays,
    fill_rate: dem ? ontimeUnits / dem : 1.0,
    profit,
    margin_pct: revenue ? profit / revenue : 0.0,
    oee: nW > 0 ? oeeSum / nW : 0,
    availability: nW > 0 ? availSum / nW : 0,
    performance: nW > 0 ? perfSum / nW : 0,
    quality: nW > 0 ? qualSum / nW : 0,
  };

  for (let j = 0; j < nW; j++) {
    const w = W[j];
    kpi[`util_mach_${w}`] = meanSlice(utilMach[j]);
    kpi[`util_lab_${w}`] = meanSlice(utilLab[j]);
    kpi[`oee_${w}`] = meanSlice(oeeMat[j]);
    kpi[`avail_${w}`] = meanSlice(availMat[j]);
    kpi[`perf_${w}`] = meanSlice(perfMat[j]);
    kpi[`qual_${w}`] = meanSlice(qualMat[j]);
    kpi[`downtime_${w}`] = sumSlice(downWsMat[j]);
    kpi[`blocked_CAP_${w}`] = sumSlice(blockedCap[j]);
    kpi[`blocked_LAB_${w}`] = sumSlice(blockedLab[j]);
  }
  for (let j = 0; j < nM; j++) {
    kpi[`blocked_${M[j]}`] = sumSlice(blockedMat[j]);
  }
  for (const [k, v] of Object.entries(shortUnits)) {
    kpi[`short_${k}`] = v;
  }

  const out: SimulationResult = {
    kpi,
    series: {
      inv_rm: invRm,
      backlog,
      output,
      util_mach: utilMach,
      util_lab: utilLab,
      blocked_mat: blockedMat,
      oee: oeeMat,
      inv_value: A.inv_value,
      revenue: A.revenue,
      demand: A.demand,
      purchases: A.purchases,
      cogs: A.cogs,
      labor: A.labor,
      machine: A.machine,
      holding: A.holding,
      penalty: A.penalty,
      downtime_hours: A.downtime_hours,
      scrap_units: A.scrap_units,
    },
    materials: M,
    products: P,
    workstations: W,
  };

  if (recordMl) {
    out.ml = rawMlRows.map((row) => {
      let futureBlocked = 0;
      const maxHorizon = Math.min(DAYS, row.day + 8);
      for (let d = row.day + 1; d < maxHorizon; d++) {
        futureBlocked += blockedMat[row.materialIdx][d];
      }
      return {
        materialIdx: row.materialIdx,
        day: row.day,
        features: row.features,
        label: futureBlocked > 0 ? 1 : 0,
      };
    });
  }

  return out;
}
