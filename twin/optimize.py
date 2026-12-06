"""Inventory & resource optimisation: LP product mix with shadow prices, and
simulation-based safety-stock (cost / service) frontier search."""
from __future__ import annotations

import numpy as np
from scipy.optimize import linprog

from .model import Model
from .scenario import Scenario
from .stats import run_mc


def product_mix_lp(m: Model, demand_mult: float = 1.0, headcount_mult: dict | None = None,
                   attendance_delta: float = 0.0, ot: bool = True):
    """Daily product-mix LP: maximise contribution margin subject to machine hours,
    labour hours (incl. overtime), and demand. Returns plan, binding constraints and
    shadow prices (value of one extra hour / unit of demand)."""
    P, W = list(m.products), list(m.workstations)
    c = -np.array([m.unit_margin(p) for p in P])
    A, b, names = [], [], []
    for w in W:
        ws = m.workstations[w]
        A.append([m.routing[p].get(w, 0.0) for p in P]); b.append(ws.machine_hours); names.append(f"{w} machine-hours")
        hc = ws.headcount * (headcount_mult or {}).get(w, 1.0)
        lab = hc * ws.shift_hours * (ws.attendance + attendance_delta) * ws.skill_eff * (1 + (ws.ot_cap if ot else 0))
        A.append([m.routing[p].get(w, 0.0) * ws.crew for p in P]); b.append(lab); names.append(f"{w} labour-hours")
    bounds = [(0, m.products[p].mean_demand * demand_mult) for p in P]
    res = linprog(c, A_ub=np.array(A), b_ub=np.array(b), bounds=bounds, method="highs")
    if res.status != 0:
        return {"status": "infeasible"}
    duals = -res.ineqlin.marginals
    plan = dict(zip(P, res.x))
    slack = np.array(b) - np.array(A) @ res.x
    return {"status": "optimal", "plan": plan, "margin_per_day": -res.fun,
            "demand": {p: m.products[p].mean_demand * demand_mult for p in P},
            "constraints": [{"name": n, "capacity": cap, "used": cap - s, "util": (cap - s) / cap,
                             "shadow_price": float(d), "binding": s < 1e-6}
                            for n, cap, s, d in zip(names, b, slack, duals)],
            "unmet_units": {p: m.products[p].mean_demand * demand_mult - plan[p] for p in P}}


def safety_stock_frontier(m: Model, scen: Scenario, mults=(0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5),
                          n: int = 20):
    """Sweep the safety-stock multiplier (with ERP parameters re-planned) and return the
    cost/service curve plus the cheapest point that meets the service target."""
    rows = []
    for k in mults:
        s = Scenario.from_dict({**scen.to_dict(), "replan": True, "ss_mult": k, "id": f"{scen.id}-ss{k}"})
        r = run_mc(m, s, n=n, keep_series=False)
        kp = r["kpi"]
        rows.append({"ss_mult": k, "fill_rate": kp["fill_rate"].mean(), "profit": kp["profit"].mean(),
                     "working_capital": kp["working_capital"].mean(), "holding": kp["holding"].mean(),
                     "penalty": kp["penalty"].mean()})
    return rows


def pick_policy(rows, target_fill: float = 0.97):
    ok = [r for r in rows if r["fill_rate"] >= target_fill]
    return max(ok, key=lambda r: r["profit"]) if ok else max(rows, key=lambda r: r["fill_rate"])
