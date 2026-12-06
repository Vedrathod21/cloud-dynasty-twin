"""End-to-end experiment pipeline: runs all scenarios, statistics, optimisation, ML and recommendations."""
import json, pickle, time
import numpy as np
from twin import db
from twin.seed_data import build_seed_model
from twin.scenario import standard_scenarios, Scenario
from twin.stats import run_mc, paired_compare, ci95
from twin.sim import WARMUP, HORIZON
from twin.graph import build_graph, propagate, criticality_table
from twin.optimize import product_mix_lp, safety_stock_frontier, pick_policy
from twin.bottleneck import train_predictor, risk_report, rank_bottlenecks
from twin.recommend import recommend

t0 = time.time()
m = build_seed_model()
import os
if os.path.exists("data/twin.db"): os.remove("data/twin.db")
conn = db.connect("data/twin.db"); db.save_model(conn, m)
scens = standard_scenarios()
for s in scens.values(): db.save_scenario(conn, s)
R = {}
for k, s in scens.items():
    R[k] = run_mc(m, s, n=40)
    print(k, "done", round(time.time() - t0, 1))
    for i in range(0, 40, 1):  # persist run-level KPIs
        cur = conn.execute("INSERT INTO simulation_run(scenario_id,seed,started_at,engine_version) VALUES(?,?,datetime('now'),'1.0')", (k, 1000 + i))
        conn.executemany("INSERT INTO kpi_result VALUES(?,?,?)", [(cur.lastrowid, a, float(v[i])) for a, v in R[k]["kpi"].items() if not a.startswith(("short_", "blocked_"))])
    ser = R[k]["series_mean"]
    rows = []
    for j, mid in enumerate(R[k]["materials"]):
        rows += [(k, "inv_rm", mid, d, float(ser["inv_rm"][j, d])) for d in range(WARMUP, WARMUP + HORIZON)]
    rows += [(k, "backlog", "ALL", d, float(ser["backlog"][:, d].sum())) for d in range(WARMUP, WARMUP + HORIZON)]
    conn.executemany("INSERT OR REPLACE INTO daily_series VALUES(?,?,?,?,?)", rows)
conn.commit()

g = build_graph(m)
conn.executemany("INSERT OR REPLACE INTO graph_edge VALUES(?,?,?,?)", [(u, v, d["kind"], d["weight"]) for u, v, d in g.edges(data=True)])
crit = criticality_table(g)

# statistics table
KEYS = ["fill_rate", "profit", "revenue", "working_capital", "avg_backlog", "material_blocked_days", "ot_hours", "penalty", "holding", "margin_pct"]
stats = {k: {kk: dict(zip(["mean", "lo", "hi"], map(float, ci95(R[k]["kpi"][kk])))) for kk in KEYS} for k in R}
paired = {k: {kk: paired_compare(R["S0"]["kpi"][kk], R[k]["kpi"][kk]) for kk in ["fill_rate", "profit", "working_capital", "avg_backlog"]} for k in R if k != "S0"}

# Demo: Apex lead time sweep 5 -> 16 days (ERP planning stale vs re-planned)
sweep = []
for lt in [5, 6, 7, 8, 9, 10, 11, 12, 14, 16]:
    row = {"lt": lt}
    for tag, rp in [("stale", False), ("replan", True)]:
        sc = Scenario("SW", "sweep", supplier_lt={"SUP-APEX": float(lt)}, supplier_lt_cv={"SUP-APEX": 0.25}, replan=rp, ss_mult=1.0)
        r = run_mc(m, sc, n=20, keep_series=False)
        row[tag] = {"fill": float(r["kpi"]["fill_rate"].mean()), "profit": float(r["kpi"]["profit"].mean()),
                    "wc": float(r["kpi"]["working_capital"].mean()), "blocked": float(r["kpi"]["material_blocked_days"].mean())}
    sweep.append(row)
print("sweep", round(time.time() - t0, 1))

frontier = safety_stock_frontier(m, scens["S1"], n=15)
choice = pick_policy(frontier, 0.97)
print("frontier", round(time.time() - t0, 1), choice)

lp = {f"{x:.2f}": product_mix_lp(m, x) for x in [1.0, 1.2, 1.4, 1.6]}
lp["ws_loss"] = product_mix_lp(m, 1.2, {"WS-ASSY": 0.8, "WS-TEST": 0.8}, -0.03)
# break-even demand multiplier where first constraint binds
be = None
for x in np.arange(1.0, 2.0, 0.01):
    r = product_mix_lp(m, float(x))
    if any(c["binding"] for c in r["constraints"]): be = float(x); break
lp["breakeven_mult"] = be

clf, ml = train_predictor(m, 120)
risk = {k: risk_report(m, scens[k], clf) for k in ["S0", "S1", "S3"]}
print("ml", round(time.time() - t0, 1), {k: round(v, 3) for k, v in ml.items() if isinstance(v, float)})

# failure propagation timeline for S1 vs S0 (mean series)
def first_cross(series, thr, below=True, start=WARMUP):
    for d in range(start, WARMUP + HORIZON):
        if (series[d] < thr) if below else (series[d] > thr): return d - WARMUP
    return None
b0, s1 = R["S0"]["series_mean"], R["S1"]["series_mean"]
M = R["S0"]["materials"]
timeline = {}
for mid in ["RM-STEEL", "RM-CAST"]:
    j = M.index(mid); lo = 0.5 * b0["inv_rm"][j, WARMUP:].mean()
    timeline[f"{mid} on-hand < 50% of baseline"] = first_cross(s1["inv_rm"][j], lo, True, R["S1"]["scenario"].shock_day)
timeline["Finished-goods backlog > 50 units"] = first_cross(s1["backlog"].sum(0), 50, False, R["S1"]["scenario"].shock_day)
timeline["Daily revenue < 90% of baseline"] = first_cross(s1["revenue"], 0.9 * b0["revenue"][WARMUP:].mean(), True, R["S1"]["scenario"].shock_day)
timeline["_shock_day"] = R["S1"]["scenario"].shock_day - WARMUP
print("timeline", timeline)

recs = recommend(R, crit, lp["1.40"], risk["S1"])
for r in recs: db.save = None
conn.executemany("INSERT INTO recommendation(scenario_id,priority,title,action,evidence_json,impact,confidence) VALUES(?,?,?,?,?,?,?)",
                 [(r["scenario"], r["priority"], r["title"], r["action"], json.dumps(r["evidence"]), r["impact"], r["confidence"]) for r in recs])
conn.commit()

out = {"stats": stats, "paired": paired, "sweep": sweep, "frontier": frontier, "frontier_choice": choice,
       "lp": lp, "ml": {k: v for k, v in ml.items() if k not in ("y_test", "p_test")}, "risk": risk,
       "timeline": timeline, "crit": crit, "recs": recs,
       "bottlenecks": {k: rank_bottlenecks(R[k])[:5] for k in R},
       "scenarios": {k: R[k]["scenario"].to_dict() for k in R},
       "util": {k: {kk: float(v.mean()) for kk, v in R[k]["kpi"].items() if kk.startswith("util_")} for k in R}}
json.dump(out, open("outputs/results.json", "w"), indent=1, default=float)
pickle.dump({"R": R, "ml_test": (ml["y_test"], ml["p_test"]), "ml": out["ml"], "out": out}, open("outputs/results.pkl", "wb"))
print("TOTAL", round(time.time() - t0, 1))
