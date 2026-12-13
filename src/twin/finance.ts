import { TwinModel } from "./model.js";
import { Scenario } from "./scenario.js";
import { DAYS, HORIZON, WARMUP } from "./sim.js";
import { McResult, pairedCompare, runMc } from "./stats.js";

export interface MonthlyCashflowBucket {
  month: number;
  start_day: number;
  end_day: number;
  cash_inflow: number;
  material_purchases: number;
  labor_outflow: number;
  machine_outflow: number;
  penalty_outflow: number;
  holding_cost: number;
  net_cashflow: number;
  cumulative_cashflow: number;
  ending_inventory_value: number;
}

export interface CostBreakdown {
  material_cogs: number;
  labor: number;
  machine: number;
  holding: number;
  penalty: number;
  scrap: number;
  total_operating_cost: number;
  lost_revenue_opportunity: number;
}

export interface CashflowReport {
  data_provenance: "SIMULATED_SYNTHETIC";
  scenario_id: string;
  assumptions: {
    dso_days: number;
    dpo_days: number;
    horizon_days: number;
  };
  totals: {
    revenue: number;
    operating_profit: number;
    margin_pct: number;
    cash_inflows: number;
    cash_outflows: number;
    net_cashflow: number;
    min_cumulative_cash: number;
    avg_working_capital: number;
    days_inventory_outstanding: number;
    working_capital_turnover_annualized: number;
  };
  cost_breakdown: CostBreakdown;
  monthly_cashflow: MonthlyCashflowBucket[];
  daily_net_cashflow: number[];
  daily_cumulative_cashflow: number[];
}

export interface RoiComparisonReport {
  data_provenance: "SIMULATED_SYNTHETIC";
  baseline_scenario_id: string;
  proposed_scenario_id: string;
  runs: number;
  investment: {
    implementation_capex: number;
    monthly_opex: number;
    discount_rate_annual: number;
  };
  horizon_180d: {
    delta_revenue: number;
    delta_profit: number;
    delta_working_capital: number;
    delta_penalty: number;
    delta_fill_rate_pts: number;
    p_value_profit: number;
  };
  annualized: {
    gross_profit_benefit: number;
    net_benefit_after_opex: number;
    working_capital_impact: number;
    roi_pct: number | null;
    payback_months: number | null;
    npv_3yr: number;
  };
  verdict: "highly_attractive" | "positive" | "marginal" | "negative";
  rationale: string;
}

function mean(arr: number[]): number {
  return arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function sumRange(arr: number[], start: number, end: number): number {
  let s = 0;
  for (let i = start; i < end; i++) s += arr[i] ?? 0;
  return s;
}

export function analyzeCashflow(
  model: TwinModel,
  scen: Scenario,
  options: { runs?: number; dso_days?: number; dpo_days?: number } = {},
  existingMc?: McResult
): CashflowReport {
  const runs = options.runs ?? 20;
  const dso = Math.max(0, Math.min(90, Math.round(options.dso_days ?? 15)));
  const dpo = Math.max(0, Math.min(90, Math.round(options.dpo_days ?? 15)));

  const mc = existingMc ?? runMc(model, scen, runs, 1000, true);
  const s = mc.series_mean!;

  const dailyIn = new Array<number>(HORIZON).fill(0);
  const dailyOut = new Array<number>(HORIZON).fill(0);
  const dailyNet = new Array<number>(HORIZON).fill(0);
  const dailyCum = new Array<number>(HORIZON).fill(0);

  let cum = 0;
  let minCum = 0;
  let totalIn = 0;
  let totalOut = 0;

  for (let h = 0; h < HORIZON; h++) {
    const t = WARMUP + h;
    const revSrcIdx = Math.max(0, t - dso);
    const poSrcIdx = Math.max(0, t - dpo);

    const inflow = s.revenue[revSrcIdx] ?? 0;
    const matCashOut = s.purchases[poSrcIdx] ?? 0;
    const opsOut =
      (s.labor[t] ?? 0) +
      (s.machine[t] ?? 0) +
      (s.penalty[t] ?? 0) +
      (s.holding[t] ?? 0);
    const outflow = matCashOut + opsOut;

    dailyIn[h] = inflow;
    dailyOut[h] = outflow;
    dailyNet[h] = inflow - outflow;
    cum += dailyNet[h];
    dailyCum[h] = cum;
    if (cum < minCum) minCum = cum;
    totalIn += inflow;
    totalOut += outflow;
  }

  const monthly: MonthlyCashflowBucket[] = [];
  for (let m = 0; m < 6; m++) {
    const hStart = m * 30;
    const hEnd = Math.min(HORIZON, (m + 1) * 30);
    const tStart = WARMUP + hStart;
    const tEnd = WARMUP + hEnd;

    let matPur = 0;
    for (let h = hStart; h < hEnd; h++) {
      const poIdx = Math.max(0, WARMUP + h - dpo);
      matPur += s.purchases[poIdx] ?? 0;
    }

    const cashIn = sumRange(dailyIn, hStart, hEnd);
    const lab = sumRange(s.labor, tStart, tEnd);
    const mach = sumRange(s.machine, tStart, tEnd);
    const pen = sumRange(s.penalty, tStart, tEnd);
    const hold = sumRange(s.holding, tStart, tEnd);
    const net = sumRange(dailyNet, hStart, hEnd);

    monthly.push({
      month: m + 1,
      start_day: tStart,
      end_day: tEnd - 1,
      cash_inflow: cashIn,
      material_purchases: matPur,
      labor_outflow: lab,
      machine_outflow: mach,
      penalty_outflow: pen,
      holding_cost: hold,
      net_cashflow: net,
      cumulative_cashflow: dailyCum[hEnd - 1] ?? cum,
      ending_inventory_value: s.inv_value[Math.min(DAYS - 1, tEnd - 1)] ?? 0,
    });
  }

  const revenue = mean(mc.kpi.revenue ?? [0]);
  const cogs = mean(mc.kpi.cogs ?? [0]);
  const labor = mean(mc.kpi.labor ?? [0]);
  const machine = mean(mc.kpi.machine ?? [0]);
  const holding = mean(mc.kpi.holding ?? [0]);
  const penalty = mean(mc.kpi.penalty ?? [0]);
  const scrap = mean(mc.kpi.scrap_cost ?? [0]);
  const profit = mean(mc.kpi.profit ?? [0]);
  const workingCapital = mean(mc.kpi.working_capital ?? [0]);
  const lostUnits = mean(mc.kpi.lost_units ?? [0]);

  const weightedAvgPrice = (() => {
    const prods = Object.values(model.products);
    const totalDem = prods.reduce((acc, p) => acc + p.mean_demand, 0);
    if (totalDem <= 0) return 0;
    return prods.reduce((acc, p) => acc + p.price * p.mean_demand, 0) / totalDem;
  })();

  const dailyCogs = cogs / HORIZON;
  const dio = dailyCogs > 0 ? workingCapital / dailyCogs : 0;
  const wcTurnover = workingCapital > 0 ? ((cogs + labor + machine) * (365 / HORIZON)) / workingCapital : 0;

  return {
    data_provenance: "SIMULATED_SYNTHETIC",
    scenario_id: scen.id,
    assumptions: {
      dso_days: dso,
      dpo_days: dpo,
      horizon_days: HORIZON,
    },
    totals: {
      revenue,
      operating_profit: profit,
      margin_pct: revenue > 0 ? profit / revenue : 0,
      cash_inflows: totalIn,
      cash_outflows: totalOut,
      net_cashflow: totalIn - totalOut,
      min_cumulative_cash: minCum,
      avg_working_capital: workingCapital,
      days_inventory_outstanding: dio,
      working_capital_turnover_annualized: wcTurnover,
    },
    cost_breakdown: {
      material_cogs: cogs,
      labor,
      machine,
      holding,
      penalty,
      scrap,
      total_operating_cost: cogs + labor + machine + holding + penalty + scrap,
      lost_revenue_opportunity: lostUnits * weightedAvgPrice,
    },
    monthly_cashflow: monthly,
    daily_net_cashflow: dailyNet,
    daily_cumulative_cashflow: dailyCum,
  };
}

export function evaluateMitigationRoi(
  model: TwinModel,
  baseline: Scenario,
  proposed: Scenario,
  options: {
    runs?: number;
    implementation_capex?: number;
    monthly_opex?: number;
    discount_rate?: number;
  } = {}
): RoiComparisonReport {
  const runs = options.runs ?? 20;
  const capex = Math.max(0, options.implementation_capex ?? 50_000);
  const monthlyOpex = Math.max(0, options.monthly_opex ?? 2_000);
  const discountRate = Math.max(0, Math.min(0.4, options.discount_rate ?? 0.08));

  const baseMc = runMc(model, baseline, runs, 1000, false);
  const propMc = runMc(model, proposed, runs, 1000, false);

  const cmpRev = pairedCompare(baseMc.kpi.revenue, propMc.kpi.revenue);
  const cmpProf = pairedCompare(baseMc.kpi.profit, propMc.kpi.profit);
  const cmpWc = pairedCompare(baseMc.kpi.working_capital, propMc.kpi.working_capital);
  const cmpPen = pairedCompare(baseMc.kpi.penalty, propMc.kpi.penalty);
  const cmpFill = pairedCompare(baseMc.kpi.fill_rate, propMc.kpi.fill_rate);

  const annualFactor = 365 / HORIZON;
  const annualGrossProfit = cmpProf.delta * annualFactor;
  const annualNetBenefit = annualGrossProfit - monthlyOpex * 12;

  // One-time working capital commitment (positive delta_wc consumes cash at t=0, negative releases cash)
  const totalUpfrontCash = capex + Math.max(0, cmpWc.delta);
  const wcRelease = Math.max(0, -cmpWc.delta);

  const roiPct =
    totalUpfrontCash > 0
      ? ((annualNetBenefit + wcRelease) / totalUpfrontCash) * 100
      : null;

  const monthlyNet = annualNetBenefit / 12;
  const paybackMonths =
    monthlyNet > 0 && totalUpfrontCash > 0
      ? totalUpfrontCash / monthlyNet
      : totalUpfrontCash === 0 && annualNetBenefit > 0
        ? 0
        : null;

  let npv = -capex - cmpWc.delta;
  for (let yr = 1; yr <= 3; yr++) {
    npv += annualNetBenefit / (1 + discountRate) ** yr;
  }
  // Recover incremental working capital at end of 3-year evaluation horizon
  npv += cmpWc.delta / (1 + discountRate) ** 3;

  let verdict: RoiComparisonReport["verdict"] = "negative";
  let rationale = "Proposed change yields lower risk-adjusted profit than the comparison baseline.";
  if (annualNetBenefit > 0 && npv > 0) {
    if (paybackMonths !== null && paybackMonths <= 6) {
      verdict = "highly_attractive";
      rationale = `Strong payback in ${paybackMonths.toFixed(1)} months with positive 3-year NPV and +${(cmpFill.delta * 100).toFixed(1)} pts fill rate impact.`;
    } else {
      verdict = "positive";
      rationale = `Positive 3-year NPV ($${Math.round(npv).toLocaleString("en-US")}) driven by annualized net operational gains.`;
    }
  } else if (annualNetBenefit > 0 || cmpFill.delta > 0.02) {
    verdict = "marginal";
    rationale = "Improves service resilience or gross profit, though upfront capital/opex extends payback.";
  }

  return {
    data_provenance: "SIMULATED_SYNTHETIC",
    baseline_scenario_id: baseline.id,
    proposed_scenario_id: proposed.id,
    runs,
    investment: {
      implementation_capex: capex,
      monthly_opex: monthlyOpex,
      discount_rate_annual: discountRate,
    },
    horizon_180d: {
      delta_revenue: cmpRev.delta,
      delta_profit: cmpProf.delta,
      delta_working_capital: cmpWc.delta,
      delta_penalty: cmpPen.delta,
      delta_fill_rate_pts: cmpFill.delta * 100,
      p_value_profit: cmpProf.p_t,
    },
    annualized: {
      gross_profit_benefit: annualGrossProfit,
      net_benefit_after_opex: annualNetBenefit,
      working_capital_impact: cmpWc.delta,
      roi_pct: roiPct,
      payback_months: paybackMonths,
      npv_3yr: npv,
    },
    verdict,
    rationale,
  };
}
