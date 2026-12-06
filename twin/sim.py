"""Discrete-event-style daily simulation engine for the operational digital twin.

Flow each day:  receive POs -> receive finished goods -> new customer orders ->
ship FIFO -> plan & run production (materials, machine hours, labour hours) ->
replenish raw materials (reorder-point policy on inventory position) -> costs.

Common random numbers: every random draw is pre-generated from the run seed, so
the same seed gives the same demand and lead-time noise in every scenario. This
makes scenario-vs-baseline comparisons paired and low-variance.
"""
from __future__ import annotations

import math
from collections import deque
from typing import Dict, List

import numpy as np

from .model import Model
from .scenario import Scenario

WARMUP = 30
HORIZON = 180
DAYS = WARMUP + HORIZON
CANCEL_AFTER = 30            # unfilled orders older than this are lost


def _lognorm(z: float, cv: float) -> float:
    s2 = math.log(1.0 + cv * cv)
    return math.exp(math.sqrt(s2) * z - s2 / 2.0)


def rm_policy(model: Model, lt_plan: Dict[str, tuple], dem_mult: float, z: float,
              ss_mult: float, cover_days: float = 7.0) -> Dict[str, dict]:
    """Reorder-point / order-up-to parameters (what an ERP reorder rule would hold)."""
    out = {}
    for mid, mat in model.materials.items():
        mu = model.material_daily_demand(mid, dem_mult)
        sd = model.material_daily_sd(mid, dem_mult)
        lt, sdl = lt_plan[mid]
        ss = ss_mult * z * math.sqrt(lt * sd ** 2 + (mu * sdl) ** 2)
        rop = mu * lt + ss
        q = max(mat.moq, mu * cover_days)
        out[mid] = {"d": mu, "ss": ss, "rop": rop, "S": rop + q, "lt": lt, "sdl": sdl}
    return out


def baseline_lt_plan(model: Model) -> Dict[str, tuple]:
    return {mid: (model.suppliers[m.supplier].base_lt,
                  model.suppliers[m.supplier].base_lt * model.suppliers[m.supplier].lt_cv)
            for mid, m in model.materials.items()}


def actual_lt_plan(model: Model, scen: Scenario) -> Dict[str, tuple]:
    plan = {}
    for mid, m in model.materials.items():
        sup = model.suppliers[m.supplier]
        lt = scen.supplier_lt.get(sup.id, sup.base_lt)
        cv = scen.supplier_lt_cv.get(sup.id, sup.lt_cv)
        sd = lt * cv
        if sup.id in scen.alt_source:
            share, lt_alt, _ = scen.alt_source[sup.id]
            mean = (1 - share) * lt + share * lt_alt
            var = (1 - share) * (sd ** 2 + lt ** 2) + share * ((lt_alt * cv) ** 2 + lt_alt ** 2) - mean ** 2
            lt, sd = mean, math.sqrt(max(var, 0.0))
        plan[mid] = (lt, sd)
    return plan


def simulate(model: Model, scen: Scenario, seed: int = 0, record_ml: bool = False) -> dict:
    rng = np.random.default_rng(seed)
    P, M, W = list(model.products), list(model.materials), list(model.workstations)
    nP, nM, nW = len(P), len(M), len(W)
    z_dem = rng.standard_normal((nP, DAYS))
    z_lt = rng.standard_normal((nM, DAYS))
    z_lt_alt = rng.standard_normal((nM, DAYS))
    z_fill = rng.standard_normal((nM, DAYS))
    prod = model.products

    # --- planning parameters -------------------------------------------------
    # static ERP policy = baseline parameters, optionally scaled by ss_mult (policy change)
    static_plan = rm_policy(model, baseline_lt_plan(model), 1.0, scen.z, scen.ss_mult)
    plan = static_plan
    dhat = {p: prod[p].mean_demand for p in P}

    avg_cost = {m: model.materials[m].unit_cost for m in M}
    onhand = {m: static_plan[m]["S"] * 0.9 for m in M}
    pipeline: Dict[str, List[list]] = {m: [] for m in M}      # [arrival_day, qty, cost_per_unit, issue_day]
    fg = {p: prod[p].mean_demand * prod[p].cover_days for p in P}
    wip = {p: [] for p in P}                                  # [(arrival_day, qty)]
    queue = {p: deque() for p in P}                           # [order_day, qty]
    std_cost = {p: model.product_material_cost(p) + model.product_conversion_cost(p) for p in P}

    # accumulators ------------------------------------------------------------
    A = {k: np.zeros(DAYS) for k in
         ["revenue", "cogs", "labor", "machine", "holding", "penalty", "purchases", "ot_hours",
          "inv_value", "demand", "ship_ontime", "ship_late", "lost"]}
    inv_rm = np.zeros((nM, DAYS))
    backlog = np.zeros((nP, DAYS))
    output = np.zeros((nP, DAYS))
    util_mach = np.zeros((nW, DAYS))
    util_lab = np.zeros((nW, DAYS))
    blocked_mat = np.zeros((nM, DAYS))
    blocked_cap = np.zeros((nW, DAYS))
    blocked_lab = np.zeros((nW, DAYS))
    short_units = {}
    realized_lt: Dict[str, deque] = {m: deque(maxlen=5) for m in M}
    ml_rows = []
    wsobj = model.workstations
    ontime_units = total_units = 0.0

    for t in range(DAYS):
        shocked = t >= scen.shock_day
        # ---- active scenario parameters --------------------------------------
        dm = 1.0
        if scen.shock_day <= t < scen.shock_day + scen.demand_duration:
            dm = scen.demand_mult
        # ERP-style rolling re-plan every 7 days: demand forecast (EWMA) always learns;
        # lead-time master data is only refreshed when the scenario re-plans.
        if t % 7 == 0 or (scen.replan and t == scen.shock_day):
            f = sum(dhat.values()) / sum(prod[p].mean_demand for p in P)
            ltp = actual_lt_plan(model, scen) if (scen.replan and t >= scen.shock_day) else baseline_lt_plan(model)
            plan = rm_policy(model, ltp, f, scen.z, scen.ss_mult if t >= scen.shock_day or scen.replan else scen.ss_mult)

        # ---- 1. receive purchase orders ---------------------------------------
        for m in M:
            keep = []
            for po in pipeline[m]:
                if po[0] <= t:
                    qty = po[1]
                    tot = onhand[m] + qty
                    avg_cost[m] = (onhand[m] * avg_cost[m] + qty * po[2]) / tot if tot > 0 else po[2]
                    onhand[m] = tot
                    A["purchases"][t] += qty * po[2]
                    realized_lt[m].append(t - po[3])
                else:
                    keep.append(po)
            pipeline[m] = keep

        # ---- 2. receive finished goods ----------------------------------------
        for p in P:
            keep = []
            for arr, q in wip[p]:
                if arr <= t:
                    fg[p] += q
                else:
                    keep.append((arr, q))
            wip[p] = keep

        # ---- 3/4. demand, shipping, lost orders --------------------------------
        for i, p in enumerate(P):
            pr = prod[p]
            mu = pr.mean_demand * dm * scen.demand_mult_by_product.get(p, 1.0) if shocked else pr.mean_demand
            d = int(round(mu * _lognorm(z_dem[i, t], pr.demand_cv)))
            dhat[p] = 0.95 * dhat[p] + 0.05 * d
            if d > 0:
                queue[p].append([t, d])
                A["demand"][t] += d
            counted = t >= WARMUP
            while queue[p] and fg[p] > 0:
                od, q = queue[p][0]
                ship = min(q, fg[p])
                fg[p] -= ship
                A["revenue"][t] += ship * pr.price
                A["cogs"][t] += ship * (std_cost[p] - model.product_conversion_cost(p))
                if t - od <= pr.promise_days:
                    A["ship_ontime"][t] += ship
                else:
                    A["ship_late"][t] += ship
                if od >= WARMUP:
                    if t - od <= pr.promise_days:
                        ontime_units += ship
                if ship == q:
                    queue[p].popleft()
                else:
                    queue[p][0][1] -= ship
            # penalties and cancellations
            bl = 0
            for item in list(queue[p]):
                age = t - item[0]
                if age > CANCEL_AFTER:
                    A["lost"][t] += item[1]
                    queue[p].remove(item)
                    continue
                bl += item[1]
                if age >= pr.promise_days:
                    A["penalty"][t] += item[1] * pr.price * pr.penalty_rate
            backlog[i, t] = bl

        # ---- 5. production -----------------------------------------------------
        mach_rem, lab_rem, lab_reg = {}, {}, {}
        for w in W:
            ws = wsobj[w]
            hc = ws.headcount * (scen.headcount_mult.get(w, 1.0) if shocked else 1.0)
            att = ws.attendance + (scen.attendance_delta if shocked else 0.0)
            reg = hc * ws.shift_hours * att * ws.skill_eff
            lab_reg[w] = reg
            lab_rem[w] = reg * (1 + (ws.ot_cap if scen.overtime else 0.0))
            mach_rem[w] = ws.machine_hours
        mach_cap0, lab_reg0 = dict(mach_rem), dict(lab_reg)
        order = sorted(P, key=lambda p: -(sum(x[1] for x in queue[p]) / max(1.0, prod[p].mean_demand)))
        for p in order:
            pr = prod[p]
            i = P.index(p)
            tgt = pr.mean_demand * pr.cover_days
            bl = sum(x[1] for x in queue[p])
            want = max(0.0, tgt + bl - fg[p] - sum(q for _, q in wip[p]))
            if want < 1:
                continue
            lim_mat, mat_id = float("inf"), None
            for m, q in model.bom[p].items():
                l = math.floor(onhand[m] / q)
                if l < lim_mat:
                    lim_mat, mat_id = l, m
            lim_mach, mach_id = float("inf"), None
            lim_lab, lab_id = float("inf"), None
            for w, h in model.routing[p].items():
                lm = math.floor(mach_rem[w] / h + 1e-9)
                ll = math.floor(lab_rem[w] / (h * wsobj[w].crew) + 1e-9)
                if lm < lim_mach:
                    lim_mach, mach_id = lm, w
                if ll < lim_lab:
                    lim_lab, lab_id = ll, w
            qty = int(max(0, min(want, lim_mat, lim_mach, lim_lab)))
            if qty < want:
                lims = {"MAT": lim_mat, "CAP": lim_mach, "LAB": lim_lab}
                cause = min(lims, key=lims.get)
                ent = {"MAT": mat_id, "CAP": mach_id, "LAB": lab_id}[cause]
                key = f"{cause}:{ent}"
                short_units[key] = short_units.get(key, 0.0) + (want - qty) * (1 if t >= WARMUP else 0)
                if cause == "MAT":
                    blocked_mat[M.index(mat_id), t] = 1
                elif cause == "CAP":
                    blocked_cap[W.index(mach_id), t] = 1
                else:
                    blocked_lab[W.index(lab_id), t] = 1
            if qty > 0:
                for m, q in model.bom[p].items():
                    onhand[m] -= qty * q
                for w, h in model.routing[p].items():
                    mach_rem[w] -= qty * h
                    lab_rem[w] -= qty * h * wsobj[w].crew
                wip[p].append((t + 1, qty))
                output[i, t] = qty
        for j, w in enumerate(W):
            used_m = mach_cap0[w] - mach_rem[w]
            used_l = lab_reg0[w] * (1 + (wsobj[w].ot_cap if scen.overtime else 0.0)) - lab_rem[w]
            util_mach[j, t] = used_m / mach_cap0[w] if mach_cap0[w] else 0
            util_lab[j, t] = used_l / lab_reg0[w] if lab_reg0[w] else 0
            ot = max(0.0, used_l - lab_reg0[w])
            A["ot_hours"][t] += ot
            A["labor"][t] += lab_reg0[w] * wsobj[w].wage + ot * wsobj[w].wage * 1.5
            A["machine"][t] += used_m * wsobj[w].machine_var_cost

        # ---- 6. replenishment --------------------------------------------------
        for j, m in enumerate(M):
            sup = model.suppliers[model.materials[m].supplier]
            net_req = sum(sum(x[1] for x in queue[p]) * model.bom[p].get(m, 0.0) for p in P)
            ip = onhand[m] + sum(po[1] for po in pipeline[m]) - net_req
            pl = plan[m]
            if ip <= pl["rop"]:
                q = max(model.materials[m].moq, pl["S"] - ip)
                q = math.ceil(q / model.materials[m].moq) * model.materials[m].moq
                lt_mean = scen.supplier_lt.get(sup.id, sup.base_lt) if shocked else sup.base_lt
                lt_cv = scen.supplier_lt_cv.get(sup.id, sup.lt_cv) if shocked else sup.lt_cv
                cm = scen.cost_mult.get(m, 1.0) if shocked else 1.0
                cost = model.materials[m].unit_cost * cm
                share, lt_alt, pm = scen.alt_source.get(sup.id, (0.0, 0, 1.0)) if shocked else (0.0, 0, 1.0)
                q_alt = round(q * share)
                q_main = q - q_alt
                if q_main > 0:
                    L = max(1, round(lt_mean * _lognorm(z_lt[j, t], lt_cv)))
                    f = min(1.0, max(0.9, sup.fill + 0.02 * z_fill[j, t]))
                    pipeline[m].append([t + L, round(q_main * f), cost, t])
                if q_alt > 0:
                    L2 = max(1, round(lt_alt * _lognorm(z_lt_alt[j, t], lt_cv)))
                    pipeline[m].append([t + L2, q_alt, cost * pm, t])

        # ---- 7. costs & snapshots ----------------------------------------------
        inv_val = sum(onhand[m] * avg_cost[m] for m in M) + sum(fg[p] * std_cost[p] for p in P)
        A["inv_value"][t] = inv_val
        A["holding"][t] = sum(onhand[m] * avg_cost[m] * model.materials[m].holding_rate / 365 for m in M) + \
            sum(fg[p] * std_cost[p] * 0.22 / 365 for p in P)
        for j, m in enumerate(M):
            inv_rm[j, t] = onhand[m]

        if record_ml:
            tot_bl = sum(backlog[:, t]); tot_d = sum(prod[p].mean_demand for p in P)
            for j, m in enumerate(M):
                d = max(1e-6, plan[m]["d"])
                arr = [po[0] - t for po in pipeline[m]]
                lt_obs = float(np.mean(realized_lt[m])) if realized_lt[m] else plan[m]["lt"]
                ml_rows.append([
                    j, t, onhand[m] / d, sum(po[1] for po in pipeline[m]) / d,
                    min(arr) if arr else 30.0,
                    (onhand[m] + sum(po[1] for po in pipeline[m])) / max(1.0, plan[m]["rop"]),
                    lt_obs, lt_obs - baseline_lt_plan(model)[m][0],
                    tot_bl / tot_d, float(util_lab[:, max(0, t - 6):t + 1].max()),
                    float(blocked_mat[j, max(0, t - 6):t + 1].sum()),
                ])

    # ---- KPI aggregation (post warm-up) -----------------------------------------
    sl = slice(WARMUP, DAYS)
    dem = A["demand"][sl].sum()
    kpi = {
        "revenue": A["revenue"][sl].sum(),
        "cogs": A["cogs"][sl].sum(),
        "labor": A["labor"][sl].sum(),
        "machine": A["machine"][sl].sum(),
        "holding": A["holding"][sl].sum(),
        "penalty": A["penalty"][sl].sum(),
        "lost_units": A["lost"][sl].sum(),
        "demand_units": dem,
        "output_units": output[:, sl].sum(),
        "ot_hours": A["ot_hours"][sl].sum(),
        "avg_backlog": backlog[:, sl].sum(axis=0).mean(),
        "max_backlog": backlog[:, sl].sum(axis=0).max(),
        "working_capital": A["inv_value"][sl].mean(),
        "rm_inv_units": inv_rm[:, sl].mean(),
        "material_blocked_days": float((blocked_mat[:, sl].sum(axis=0) > 0).sum()),
    }
    kpi["fill_rate"] = ontime_units / dem if dem else 1.0
    kpi["profit"] = (kpi["revenue"] - kpi["cogs"] - kpi["labor"] - kpi["machine"]
                     - kpi["holding"] - kpi["penalty"])
    kpi["margin_pct"] = kpi["profit"] / kpi["revenue"] if kpi["revenue"] else 0.0
    for j, w in enumerate(W):
        kpi[f"util_mach_{w}"] = util_mach[j, sl].mean()
        kpi[f"util_lab_{w}"] = util_lab[j, sl].mean()
    for j, m in enumerate(M):
        kpi[f"blocked_{m}"] = blocked_mat[j, sl].sum()
    for j, w in enumerate(W):
        kpi[f"blocked_CAP_{w}"] = blocked_cap[j, sl].sum()
        kpi[f"blocked_LAB_{w}"] = blocked_lab[j, sl].sum()
    for k, v in short_units.items():
        kpi[f"short_{k}"] = v

    out = {"kpi": kpi, "series": {
        "inv_rm": inv_rm, "backlog": backlog, "output": output, "util_mach": util_mach,
        "util_lab": util_lab, "blocked_mat": blocked_mat, "inv_value": A["inv_value"],
        "revenue": A["revenue"], "demand": A["demand"]},
        "materials": M, "products": P, "workstations": W}
    if record_ml:
        arr = np.array(ml_rows, dtype=float)
        # label: material M blocks production at any day t+1..t+7
        labels = np.zeros(len(arr))
        for r, row in enumerate(arr):
            j, t = int(row[0]), int(row[1])
            labels[r] = 1.0 if blocked_mat[j, t + 1:t + 8].sum() > 0 else 0.0
        out["ml"] = (arr, labels)
    return out


ML_FEATURES = ["cover_days", "pipeline_cover_days", "next_arrival_in", "ip_to_rop", "observed_lt",
               "lt_gap", "backlog_ratio", "max_labor_util_7d", "blocked_days_7d"]
