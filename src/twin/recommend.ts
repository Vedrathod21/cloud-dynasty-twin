import { CriticalityRow } from "./graph.js";
import { McResult, pairedCompare } from "./stats.js";

const CAUSE_ACTIONS: Record<string, string> = {
  MAT: "Re-parameterise reorder point / safety stock for {ent} using the observed lead time, and qualify an alternate source.",
  CAP: "Relieve machine capacity at {ent}: add a shift or overtime window, or sub-contract the lowest-margin operations.",
  LAB: "Relieve labour capacity at {ent}: authorise overtime, cross-train operators or backfill headcount.",
};

function mean(arr: number[]): number {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function topCause(
  mc: McResult,
  prefer: string | null = null
): [string | null, number, Array<[number, string]>] {
  const rows: Array<[number, string]> = Object.entries(mc.kpi)
    .filter(([k]) => k.startsWith("short_"))
    .map(([k, v]): [number, string] => [mean(v), k.slice(6)])
    .sort((a, b) => b[0] - a[0]);

  if (prefer) {
    const pr = rows.filter((r) => r[1].startsWith(prefer));
    if (pr.length > 0) {
      return [pr[0][1], pr[0][0], rows.filter((r) => r[1] !== pr[0][1]).slice(0, 1)];
    }
  }
  return rows.length > 0 ? [rows[0][1], rows[0][0], rows.slice(1, 2)] : [null, 0, []];
}

function fmtMoney(x: number): string {
  const sign = x < 0 ? "-" : "";
  const ax = Math.abs(x);
  if (ax >= 1e6) return `${sign}$${(ax / 1e6).toFixed(2)}M`;
  return `${sign}$${Math.round(ax / 1e3).toLocaleString("en-US")}K`;
}

export interface LpConstraintSummary {
  name: string;
  capacity: number;
  used: number;
  util: number;
  shadow_price: number;
  binding: boolean;
}

export interface LpRecommendationInput {
  status: string;
  constraints?: LpConstraintSummary[];
}

export interface RiskRecommendationInput {
  material: string;
  mean_risk: number;
  days_above_50pct: number;
  first_alert_day: number | null;
}

export interface Recommendation {
  scenario: string;
  priority: number;
  title: string;
  action: string;
  evidence: string[];
  impact: string;
  confidence: string;
}

export function recommend(
  results: Record<string, McResult>,
  graphCrit: CriticalityRow[],
  lpInfo?: LpRecommendationInput | null,
  riskRows?: RiskRecommendationInput[] | null
): Recommendation[] {
  const base = results["S0"];
  const recs: Recommendation[] = [];

  for (const [sid, r] of Object.entries(results)) {
    if (sid === "S0") continue;
    const fr = pairedCompare(base.kpi.fill_rate, r.kpi.fill_rate);
    const pf = pairedCompare(base.kpi.profit, r.kpi.profit);
    const wc = pairedCompare(base.kpi.working_capital, r.kpi.working_capital);
    const sc = r.scenario;
    const name = sc.name;

    const prefer =
      Object.keys(sc.supplier_lt).length > 0
        ? "MAT"
        : Object.keys(sc.headcount_mult).length > 0
          ? "LAB"
          : sc.demand_mult > 1
            ? "CAP"
            : null;
    const [cause, units, second] = topCause(r, prefer);
    const relPct = wc.rel_delta !== null ? (wc.rel_delta * 100).toFixed(1) : "0.0";
    const ev = [
      `Fill rate ${(mean(base.kpi.fill_rate) * 100).toFixed(1)}% -> ${(mean(r.kpi.fill_rate) * 100).toFixed(1)}% (paired delta ${fr.delta * 100 >= 0 ? "+" : ""}${(fr.delta * 100).toFixed(1)} pts, 95% CI ${fr.ci_low * 100 >= 0 ? "+" : ""}${(fr.ci_low * 100).toFixed(1)} to ${fr.ci_high * 100 >= 0 ? "+" : ""}${(fr.ci_high * 100).toFixed(1)}, p=${fr.p_t.toPrecision(3)}, n=${r.n}).`,
      `Profit ${fmtMoney(mean(base.kpi.profit))} -> ${fmtMoney(mean(r.kpi.profit))} (delta ${fmtMoney(pf.delta)}, p=${pf.p_t.toPrecision(3)}).`,
      `Working capital delta ${fmtMoney(wc.delta)} (${wc.rel_delta !== null && wc.rel_delta >= 0 ? "+" : ""}${relPct}%).`,
    ];

    if (fr.delta < -0.02 && fr.p_t < 0.05) {
      let action = "Review service policy.";
      if (cause) {
        const [kind, ent] = cause.split(":");
        ev.push(
          `Root-cause constraint: ${cause} (mean unmet units ${Math.round(units).toLocaleString("en-US")} per 180 days).`
        );
        if (second.length > 0) {
          ev.push(
            `Secondary constraint during recovery: ${second[0][1]} (${Math.round(second[0][0]).toLocaleString("en-US")} unmet units).`
          );
        }
        action = (CAUSE_ACTIONS[kind] ?? action).replace("{ent}", ent);
      }
      recs.push({
        scenario: sid,
        priority: fr.delta < -0.1 ? 1 : 2,
        title: `${name}: protect service level`,
        action,
        evidence: ev,
        impact: `At risk: ${Math.round(Math.abs(fr.delta) * 100)} pts of on-time fill, ${fmtMoney(Math.abs(pf.delta))} profit.`,
        confidence: Math.abs(fr.cohens_dz) > 1.5 && r.n >= 30 ? "High" : "Medium",
      });
    } else if (sc.ss_mult < 1 && wc.delta < 0 && fr.delta > -0.02) {
      recs.push({
        scenario: sid,
        priority: 2,
        title: `${name}: adopt (service impact within tolerance)`,
        action:
          "Roll the policy out gradually; monitor material-blocked days weekly.",
        evidence: ev,
        impact: `Releases ${fmtMoney(Math.abs(wc.delta))} of working capital.`,
        confidence: "Medium",
      });
    } else if (
      mean(r.kpi.ot_hours) - mean(base.kpi.ot_hours) > 150 &&
      fr.delta > -0.02
    ) {
      const od = mean(r.kpi.ot_hours) - mean(base.kpi.ot_hours);
      const labUtils = Object.entries(r.kpi)
        .filter(([k]) => k.startsWith("util_lab_"))
        .map(([k, v]) => [mean(v), k] as [number, string])
        .sort((a, b) => b[0] - a[0]);
      const ul = labUtils[0];
      ev.push(
        `Overtime +${Math.round(od).toLocaleString("en-US")} h per 180 days; peak labour utilisation ${Math.round(ul[0] * 100)}% at ${ul[1].slice(9)}.`
      );
      recs.push({
        scenario: sid,
        priority: 2,
        title: `${name}: service held only through overtime - fragile`,
        action:
          "Treat as a temporary buffer: schedule backfill hiring or cross-training before any further capacity loss.",
        evidence: ev,
        impact:
          "Headroom is exhausted; any further capacity loss would break service.",
        confidence: "Medium",
      });
    } else if (fr.delta > 0.02 && sid === "S2") {
      recs.push({
        scenario: sid,
        priority: 1,
        title: `${name}: implement mitigation package`,
        action:
          "Update ERP lead-time master data and safety stock; contract the alternate source.",
        evidence: ev,
        impact: `Recovers service; costs ${fmtMoney(Math.abs(wc.delta))} extra working capital.`,
        confidence: "High",
      });
    }
  }

  if (graphCrit.length > 0) {
    const top = graphCrit.filter((c) => c.kind === "supplier").slice(0, 2);
    recs.push({
      scenario: "ALL",
      priority: 2,
      title: "Reduce single-source exposure",
      action:
        "Qualify second sources for the suppliers with the largest revenue exposure.",
      evidence: top.map(
        (c) =>
          `${c.label}: ${Math.round(c.revenue_share_at_risk * 100)}% of revenue downstream, recovery ~${Math.round(c.recovery_days ?? 0)} days.`
      ),
      impact: "Lower tail risk from supplier disruption.",
      confidence: "Medium",
    });
  }

  if (lpInfo?.constraints) {
    const binding = lpInfo.constraints.filter((c) => c.binding);
    if (binding.length > 0) {
      const topBind = binding.reduce((best, cur) =>
        cur.shadow_price > best.shadow_price ? cur : best
      );
      recs.push({
        scenario: "LP",
        priority: 2,
        title: `Add capacity at ${topBind.name}`,
        action:
          "One extra hour here is the most valuable capacity change under the stressed demand.",
        evidence: [
          `Shadow price $${Math.round(topBind.shadow_price)} per extra hour; utilisation ${Math.round(topBind.util * 100)}%.`,
        ],
        impact: "Direct contribution gain per hour added.",
        confidence: "Medium",
      });
    }
  }

  if (riskRows && riskRows.length > 0) {
    const top = riskRows[0];
    recs.push({
      scenario: "ML",
      priority: 2,
      title: `Watch ${top.material} - highest predicted stock-out risk`,
      action: "Place an early-warning alert and pre-position stock.",
      evidence: [
        `Mean 7-day risk ${Math.round(top.mean_risk * 100)}%; ${top.days_above_50pct} days above 50%; first alert day ${top.first_alert_day ?? "none"}.`,
      ],
      impact: "Earlier action before production is blocked.",
      confidence: "Medium",
    });
  }

  return recs.sort((a, b) => a.priority - b.priority);
}
