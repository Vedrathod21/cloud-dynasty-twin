"""Evidence-based recommendation engine.

Deterministic rules turn simulation statistics, bottleneck rankings, LP shadow prices and graph
criticality into ranked, quantified recommendations. Each recommendation carries the evidence it
rests on. (An optional LLM narrator can rephrase the output; the MVP makes no LLM calls.)
"""
from __future__ import annotations

from typing import Dict, List

from .stats import paired_compare

CAUSE_ACTIONS = {
    "MAT": "Re-parameterise reorder point / safety stock for {ent} using the observed lead time, and qualify an alternate source.",
    "CAP": "Relieve machine capacity at {ent}: add a shift or overtime window, or sub-contract the lowest-margin operations.",
    "LAB": "Relieve labour capacity at {ent}: authorise overtime, cross-train operators or backfill headcount.",
}


def _top_cause(mc, prefer=None):
    """Largest unit shortfall; `prefer` ('MAT'/'CAP'/'LAB') selects the root-cause class a scenario
    changes, because capacity shortfalls often appear *after* a material shock while the backlog is recovered."""
    rows = sorted(((v.mean(), k[6:]) for k, v in mc["kpi"].items() if k.startswith("short_")), reverse=True)
    if prefer:
        pr = [r for r in rows if r[1].startswith(prefer)]
        if pr:
            return pr[0][1], pr[0][0], [r for r in rows if r[1] != pr[0][1]][:1]
    return (rows[0][1], rows[0][0], rows[1:2]) if rows else (None, 0, [])


def _fmt_money(x):
    sign = "-" if x < 0 else ""
    x = abs(x)
    return f"{sign}${x/1e6:,.2f}M" if x >= 1e6 else f"{sign}${x/1e3:,.0f}K"


def recommend(results: Dict[str, dict], graph_crit: list, lp_info: dict | None = None,
              risk_rows: list | None = None) -> List[dict]:
    base = results["S0"]
    recs = []
    for sid, r in results.items():
        if sid == "S0":
            continue
        fr = paired_compare(base["kpi"]["fill_rate"], r["kpi"]["fill_rate"])
        pf = paired_compare(base["kpi"]["profit"], r["kpi"]["profit"])
        wc = paired_compare(base["kpi"]["working_capital"], r["kpi"]["working_capital"])
        name = r["scenario"].name
        sc = r["scenario"]
        prefer = "MAT" if sc.supplier_lt else "LAB" if sc.headcount_mult else "CAP" if sc.demand_mult > 1 else None
        cause, units, second = _top_cause(r, prefer)
        ev = [f"Fill rate {base['kpi']['fill_rate'].mean():.1%} -> {r['kpi']['fill_rate'].mean():.1%} "
              f"(paired delta {fr['delta']*100:+.1f} pts, 95% CI {fr['ci_low']*100:+.1f} to {fr['ci_high']*100:+.1f}, p={fr['p_t']:.3g}, n={r['n']}).",
              f"Profit {_fmt_money(base['kpi']['profit'].mean())} -> {_fmt_money(r['kpi']['profit'].mean())} "
              f"(delta {_fmt_money(pf['delta'])}, p={pf['p_t']:.3g}).",
              f"Working capital delta {_fmt_money(wc['delta'])} ({wc['rel_delta']*100:+.1f}%)."]
        if fr["delta"] < -0.02 and fr["p_t"] < 0.05:
            if cause:
                kind, ent = cause.split(":")
                ev.append(f"Root-cause constraint: {cause} (mean unmet units {units:,.0f} per 180 days).")
                if second:
                    ev.append(f"Secondary constraint during recovery: {second[0][1]} ({second[0][0]:,.0f} unmet units).")
                action = CAUSE_ACTIONS[kind].format(ent=ent)
            else:
                action = "Review service policy."
            recs.append({"scenario": sid, "priority": 1 if fr["delta"] < -0.10 else 2,
                         "title": f"{name}: protect service level",
                         "action": action, "evidence": ev,
                         "impact": f"At risk: {abs(fr['delta'])*100:.0f} pts of on-time fill, {_fmt_money(abs(pf['delta']))} profit.",
                         "confidence": "High" if abs(fr["cohens_dz"]) > 1.5 and r["n"] >= 30 else "Medium"})
        elif sc.ss_mult < 1 and wc["delta"] < 0 and fr["delta"] > -0.02:
            recs.append({"scenario": sid, "priority": 2, "title": f"{name}: adopt (service impact within tolerance)",
                         "action": "Roll the policy out gradually; monitor material-blocked days weekly.",
                         "evidence": ev, "impact": f"Releases {_fmt_money(abs(wc['delta']))} of working capital.",
                         "confidence": "Medium"})
        elif (r["kpi"]["ot_hours"].mean() - base["kpi"]["ot_hours"].mean()) > 150 and fr["delta"] > -0.02:
            od = r["kpi"]["ot_hours"].mean() - base["kpi"]["ot_hours"].mean()
            ul = max((v.mean(), k) for k, v in r["kpi"].items() if k.startswith("util_lab_"))
            ev.append(f"Overtime +{od:,.0f} h per 180 days; peak labour utilisation {ul[0]:.0%} at {ul[1][9:]}.")
            recs.append({"scenario": sid, "priority": 2, "title": f"{name}: service held only through overtime - fragile",
                         "action": "Treat as a temporary buffer: schedule backfill hiring or cross-training before any further capacity loss.",
                         "evidence": ev, "impact": f"Headroom is exhausted; any further capacity loss would break service.",
                         "confidence": "Medium"})
        elif fr["delta"] > 0.02 and sid == "S2":
            recs.append({"scenario": sid, "priority": 1, "title": f"{name}: implement mitigation package",
                         "action": "Update ERP lead-time master data and safety stock; contract the alternate source.",
                         "evidence": ev, "impact": f"Recovers service; costs {_fmt_money(abs(wc['delta']))} extra working capital.",
                         "confidence": "High"})
    if graph_crit:
        top = [c for c in graph_crit if c["kind"] == "supplier"][:2]
        recs.append({"scenario": "ALL", "priority": 2, "title": "Reduce single-source exposure",
                     "action": "Qualify second sources for the suppliers with the largest revenue exposure.",
                     "evidence": [f"{c['label']}: {c['revenue_share_at_risk']:.0%} of revenue downstream, recovery ~{c['recovery_days']:.0f} days." for c in top],
                     "impact": "Lower tail risk from supplier disruption.", "confidence": "Medium"})
    if lp_info:
        bind = [c for c in lp_info.get("constraints", []) if c["binding"]]
        if bind:
            b = max(bind, key=lambda c: c["shadow_price"])
            recs.append({"scenario": "LP", "priority": 2, "title": f"Add capacity at {b['name']}",
                         "action": "One extra hour here is the most valuable capacity change under the stressed demand.",
                         "evidence": [f"Shadow price ${b['shadow_price']:.0f} per extra hour; utilisation {b['util']:.0%}."],
                         "impact": "Direct contribution gain per hour added.", "confidence": "Medium"})
    if risk_rows:
        top = risk_rows[0]
        recs.append({"scenario": "ML", "priority": 2, "title": f"Watch {top['material']} - highest predicted stock-out risk",
                     "action": "Place an early-warning alert and pre-position stock.",
                     "evidence": [f"Mean 7-day risk {top['mean_risk']:.0%}; {top['days_above_50pct']} days above 50%; first alert day {top['first_alert_day']}."],
                     "impact": "Earlier action before production is blocked.", "confidence": "Medium"})
    recs.sort(key=lambda r: r["priority"])
    return recs
