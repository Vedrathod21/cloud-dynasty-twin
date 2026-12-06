"""Cloud Dynasty branded figures (light-card variant for print, from real simulation outputs)."""
import json, pickle
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch, Rectangle
from sklearn.metrics import roc_curve
from twin.sim import WARMUP, HORIZON
from twin.graph import build_graph, propagate
from twin.seed_data import build_seed_model

BLACK, NAVY, SURF, IVORY, SILVER, PLAT, GOLD, BLUE, VIOLET, MUTED, BORDER = (
    "#030509", "#080F1D", "#101827", "#F4F3EF", "#D9E0E8", "#AAB7C8", "#C8A96B", "#315D91", "#6550A0", "#929CAB", "#252F3D")
plt.rcParams.update({"font.family": "Inter", "font.size": 9, "text.color": NAVY, "axes.labelcolor": NAVY,
                     "xtick.color": NAVY, "ytick.color": NAVY, "axes.edgecolor": BORDER, "figure.facecolor": IVORY,
                     "axes.facecolor": IVORY, "savefig.facecolor": IVORY, "axes.spines.top": False, "axes.spines.right": False,
                     "axes.titlesize": 11, "axes.titleweight": "semibold", "axes.grid": True, "grid.color": SILVER,
                     "grid.linewidth": .6, "legend.frameon": False})
D = pickle.load(open("outputs/results.pkl", "rb")); R, out = D["R"], D["out"]
m = build_seed_model()
SC = {"S0": NAVY, "S1": GOLD, "S2": BLUE, "S3": VIOLET, "S4": PLAT, "S5": MUTED, "S6": GOLD}
NAMES = {k: f"{k} {out['scenarios'][k]['name']}" for k in R}
SHORT = {"S0": "Baseline", "S1": "Lead-time\nshock", "S2": "Shock +\nmitigation", "S3": "Demand\nsurge +20%", "S4": "Workforce\nloss", "S5": "Lean\ninventory", "S6": "Compound\nstress"}
def save(fig, name): fig.savefig(f"outputs/fig/{name}.png", dpi=200, bbox_inches="tight"); plt.close(fig)
def title(fig, t, sub=None):
    fig.text(0.01, 1.0, t, fontsize=13, fontfamily="Crimson Text", fontweight="bold", va="bottom")
    if sub: fig.text(0.01, 0.965, sub, fontsize=7.5, color=MUTED, va="top")

# ---------- box/arrow helpers --------------------------------------------------
def box(ax, x, y, w, h, text, fc=SURF, ec=GOLD, tc=IVORY, fs=7.5, bold=False, r=0.012):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle=f"round,pad=0.002,rounding_size={r}", fc=fc, ec=ec, lw=1))
    ax.text(x + w / 2, y + h / 2, text, ha="center", va="center", color=tc, fontsize=fs, fontweight="bold" if bold else "normal", linespacing=1.25)
def arrow(ax, p, q, c=PLAT, style="-|>", ls="-", rad=0):
    ax.add_patch(FancyArrowPatch(p, q, arrowstyle=style, mutation_scale=9, color=c, lw=1.1, ls=ls, connectionstyle=f"arc3,rad={rad}"))
def canvas(w=10, h=5.6):
    fig, ax = plt.subplots(figsize=(w, h)); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.axis("off")
    ax.add_patch(Rectangle((0, 0), 1, 1, fc=NAVY, ec="none", zorder=-1)); fig.patch.set_facecolor(NAVY); return fig, ax

# ---------- F1 architecture ----------------------------------------------------
fig, ax = canvas(10, 6.2)
ax.text(.02, .96, "LAYERED REFERENCE ARCHITECTURE", color=GOLD, fontsize=9, fontfamily="DejaVu Sans Mono", fontweight="bold")
layers = [
 (.80, "1  SOURCE SYSTEMS", ["ERPNext / Frappe\n(Item, BOM, PO, SO,\nWork Order, Workstation)", "HRMS / workforce\n(aggregated headcount only)", "Finance / GL\n(cost & price)", "CSV / files\n(synthetic seed)"]),
 (.62, "2  INTEGRATION & DATA MART", ["ERPNext REST connector\n(read-only token)", "Calibration (lead time,\ndemand CV)", "Validation &\nPII-minimisation", "SQLite -> PostgreSQL\noperational data mart"]),
 (.44, "3  TWIN CORE", ["Entity & dependency\ngraph (networkx)", "Scenario simulation\nengine (Monte-Carlo, CRN)", "Bottleneck predictor\n(gradient boosting)", "Optimiser (LP duals,\nsafety-stock frontier)"]),
 (.26, "4  INTELLIGENCE & SERVICES", ["Statistics (CI, paired\ntests)", "Recommendation engine\n(evidence-linked)", "Flask REST API\nRBAC + audit log", "Automation / scheduler\n(re-calibration, alerts)"]),
 (.08, "5  EXPERIENCE", ["KPI dashboards", "Scenario comparison", "Failure-propagation view", "DOCX / PDF reporting"]),
]
for y, name, items in layers:
    ax.text(.02, y + .125, name, color=PLAT, fontsize=7, fontfamily="DejaVu Sans Mono")
    for i, t in enumerate(items):
        box(ax, .02 + i * .243, y, .225, .105, t, fs=7)
for y in [.80, .62, .44, .26]:
    arrow(ax, (.5, y - .005), (.5, y - .068), c=GOLD)
save(fig, "f01_architecture")

# ---------- F2 data integration flow ------------------------------------------
fig, ax = canvas(10, 3.6)
ax.text(.02, .93, "OPERATIONAL DATA INTEGRATION PIPELINE", color=GOLD, fontsize=9, fontfamily="DejaVu Sans Mono", fontweight="bold")
steps = ["ERPNext\nREST API\n/api/resource", "Extract\n(read-only\ntoken, paged)", "Validate &\nminimise\n(drop PII)", "Calibrate\nlead time,\ndemand CV", "Twin data mart\n(SQLite /\nPostgreSQL)", "Simulation +\nGraph +\nML features", "KPIs, recs,\nAPI,\ndashboard"]
w = .115
for i, s in enumerate(steps):
    x = .02 + i * (w + .02)
    box(ax, x, .38, w, .30, s, fc=SURF if i not in (4,) else BLUE, ec=GOLD, fs=7.2)
    if i < len(steps) - 1: arrow(ax, (x + w, .53), (x + w + .02, .53), c=GOLD)
ax.text(.02, .24, "Batch: nightly full refresh + incremental by `modified` timestamp.   Failure handling: row-level quarantine table, run aborts if >2% rows rejected.", color=SILVER, fontsize=7)
ax.text(.02, .14, "Lead time = Purchase Receipt posting_date - Purchase Order transaction_date.   Demand = Sales Order Item qty per day.", color=SILVER, fontsize=7)
save(fig, "f02_data_pipeline")

# ---------- F3 ERD -------------------------------------------------------------
fig, ax = canvas(10, 6.4)
ax.text(.02, .965, "DATABASE DESIGN — ENTITY RELATIONSHIP DIAGRAM", color=GOLD, fontsize=9, fontfamily="DejaVu Sans Mono", fontweight="bold")
ents = {
 "supplier": (.03, .72, ["id PK", "name", "base_lt", "lt_cv", "fill"]),
 "material": (.28, .72, ["id PK", "name", "unit_cost", "supplier_id FK", "moq", "holding_rate"]),
 "bom": (.53, .78, ["product_id FK", "material_id FK", "qty"]),
 "product": (.77, .66, ["id PK", "name", "price", "mean_demand", "demand_cv", "penalty_rate", "cover_days"]),
 "routing": (.53, .46, ["product_id FK", "workstation_id FK", "hours_per_unit"]),
 "workstation": (.77, .27, ["id PK", "machines", "hours_per_machine", "efficiency", "headcount", "attendance", "wage", "ot_cap"]),
 "scenario": (.03, .40, ["id PK", "name", "params_json", "created_by"]),
 "simulation_run": (.28, .40, ["id PK", "scenario_id FK", "seed", "engine_version"]),
 "kpi_result": (.28, .12, ["run_id FK", "metric", "value"]),
 "daily_series": (.03, .12, ["scenario_id", "metric", "entity", "day", "mean"]),
 "recommendation": (.53, .12, ["id PK", "scenario_id", "priority", "title", "evidence_json"]),
 "graph_edge": (.77, .06, ["src", "dst", "kind", "weight"]),
 "audit_log": (.03, .00, []),
}
ents.pop("audit_log")
pos = {}
for n, (x, y, cols) in ents.items():
    h = .045 + .030 * len(cols); wv = .2
    ax.add_patch(FancyBboxPatch((x, y), wv, h, boxstyle="round,pad=0.002,rounding_size=0.008", fc=SURF, ec=GOLD, lw=1))
    ax.add_patch(Rectangle((x, y + h - .042), wv, .042, fc=BLUE, ec=GOLD, lw=1))
    ax.text(x + .01, y + h - .021, n, color=IVORY, fontsize=7.6, fontweight="bold", va="center", fontfamily="DejaVu Sans Mono")
    for i, c in enumerate(cols):
        ax.text(x + .012, y + h - .060 - i * .030, c, color=SILVER, fontsize=6.6, va="center", fontfamily="DejaVu Sans Mono")
    pos[n] = (x, y, wv, h)
def mid(n, side):
    x, y, w_, h = pos[n]; return {"r": (x + w_, y + h / 2), "l": (x, y + h / 2), "t": (x + w_ / 2, y + h), "b": (x + w_ / 2, y)}[side]
for a, sa, b, sb in [("supplier", "r", "material", "l"), ("material", "r", "bom", "l"), ("bom", "r", "product", "l"), ("product", "b", "routing", "r"),
                     ("routing", "r", "workstation", "l"), ("scenario", "r", "simulation_run", "l"), ("simulation_run", "b", "kpi_result", "t")]:
    arrow(ax, mid(a, sa), mid(b, sb), c=PLAT, style="-")
ax.text(.03, .35 - .27, "audit_log(id, ts, actor, role, action, detail) — append-only, written by the API layer.", color=SILVER, fontsize=7)
save(fig, "f03_erd")

# ---------- F4 dependency graph with propagation -------------------------------
g = build_graph(m)
imp = propagate(g, {"SUP-APEX": 1.0})
layer_x = {"supplier": .08, "material": .33, "workstation": .33, "product": .62, "revenue": .90}
order = {"supplier": ["SUP-APEX", "SUP-MAGX", "SUP-CULN", "SUP-ELEC", "SUP-SEAL"],
         "material": ["RM-STEEL", "RM-CAST", "RM-MAGNET", "RM-COPPER", "RM-PCB", "RM-MCU", "RM-SEAL", "RM-PACK"],
         "workstation": ["WS-CNC", "WS-ASSY", "WS-TEST"], "product": ["FG-PUMP", "FG-MOTOR", "FG-CTRL"], "revenue": ["REVENUE"]}
P = {}
for i, n in enumerate(order["supplier"]): P[n] = (.08, .86 - i * .18)
for i, n in enumerate(order["material"]): P[n] = (.30, .90 - i * .095)
for i, n in enumerate(order["workstation"]): P[n] = (.52, .22 - i * .09 + .06)
for i, n in enumerate(order["product"]): P[n] = (.72, .72 - i * .22)
P["REVENUE"] = (.92, .5)
fig, ax = canvas(10, 6.4)
ax.text(.02, .975, "ENTITY & DEPENDENCY GRAPH — FAILURE PROPAGATION FROM SUPPLIER APEX METALS (100% failure)", color=GOLD, fontsize=8.5, fontfamily="DejaVu Sans Mono", fontweight="bold")
for u, v, d in g.edges(data=True):
    hot = imp[u]["severity"] > 0 and imp[v]["severity"] > 0
    ax.add_patch(FancyArrowPatch(P[u], P[v], arrowstyle="-|>", mutation_scale=7, color=GOLD if hot else BORDER, lw=1.6 if hot else .8, alpha=.95 if hot else .9, shrinkA=14, shrinkB=14))
for n, (x, y) in P.items():
    s = imp[n]["severity"]; kind = g.nodes[n]["kind"]
    fc = GOLD if s >= .99 else (BLUE if s > 0 else SURF)
    tc = BLACK if s >= .99 else IVORY
    ax.add_patch(plt.Circle((x, y), .024 if kind != "revenue" else .034, fc=fc, ec=PLAT if s == 0 else GOLD, lw=1.2, zorder=3))
    lab = g.nodes[n]["label"]
    ax.text(x, y - .042 if kind != "revenue" else y - .055, f"{lab}" + (f"\n{s:.0%}" if s > 0 and kind != "supplier" else ""), ha="center", va="top", fontsize=6.2, color=SILVER if s == 0 else IVORY, zorder=4, linespacing=1.15)
for lx, t in [(.08, "SUPPLIERS"), (.30, "MATERIALS"), (.52, "WORKSTATIONS"), (.72, "PRODUCTS"), (.92, "REVENUE")]:
    ax.text(lx, .01, t, color=PLAT, fontsize=7, ha="center", fontfamily="DejaVu Sans Mono")
ax.text(.30, .93, "Gold = failed node  ·  Blue = impacted downstream (severity %)  ·  Dark = unaffected", color=SILVER, fontsize=7)
save(fig, "f04_dependency_graph")

# ---------- F5 KPI comparison ---------------------------------------------------
ids = list(R)
fig, axs = plt.subplots(1, 3, figsize=(10, 3.6))
for ax, key, lab, f in [(axs[0], "fill_rate", "On-time fill rate (%)", 100), (axs[1], "profit", "Operating profit ($M, 180 days)", 1e-6), (axs[2], "working_capital", "Working capital ($K)", 1e-3)]:
    for i, k in enumerate(ids):
        s = out["stats"][k][key]
        ax.bar(i, s["mean"] * f, color=SC[k], edgecolor=NAVY, lw=.6, hatch="//" if k == "S6" else None, zorder=3)
        ax.errorbar(i, s["mean"] * f, yerr=[[(s["mean"] - s["lo"]) * f], [(s["hi"] - s["mean"]) * f]], color=NAVY, capsize=2, lw=.8, zorder=4)
    ax.set_xticks(range(len(ids))); ax.set_xticklabels([k for k in ids]); ax.set_title(lab, fontsize=9)
    if key == "profit": ax.set_ylim(5, 6.8)
axs[0].set_ylim(0, 105)
fig.legend([plt.Rectangle((0, 0), 1, 1, color=SC[k]) for k in ids], [NAMES[k] for k in ids], ncol=4, loc="lower center", bbox_to_anchor=(.5, -.14), fontsize=7)
title(fig, "Scenario comparison — before / after KPIs", "Mean of 40 Monte-Carlo runs with 95% confidence intervals; synthetic company data")
fig.tight_layout(rect=[0, 0, 1, .93]); save(fig, "f05_kpi_comparison")

# ---------- F6 lead-time sweep (the demo) ----------------------------------------
sw = out["sweep"]; lt = [r["lt"] for r in sw]
fig, axs = plt.subplots(1, 2, figsize=(10, 3.5))
axs[0].plot(lt, [r["stale"]["fill"] * 100 for r in sw], "-o", color=GOLD, lw=2, label="ERP planning NOT updated")
axs[0].plot(lt, [r["replan"]["fill"] * 100 for r in sw], "-o", color=BLUE, lw=2, label="Re-planned (lead time + safety stock)")
axs[0].axvline(12, color=VIOLET, ls="--", lw=1); axs[0].text(12.2, 10, "demo: 5 → 12 days", color=VIOLET, fontsize=7.5)
axs[0].set_xlabel("Apex Metals lead time (days)"); axs[0].set_ylabel("On-time fill rate (%)"); axs[0].set_ylim(0, 105); axs[0].legend(fontsize=7.5, loc="lower left"); axs[0].set_title("Service level vs supplier lead time")
axs[1].plot(lt, [r["stale"]["wc"] / 1e3 for r in sw], "-o", color=GOLD, lw=2, label="Working capital – stale plan")
axs[1].plot(lt, [r["replan"]["wc"] / 1e3 for r in sw], "-o", color=BLUE, lw=2, label="Working capital – re-planned")
ax2 = axs[1].twinx(); ax2.grid(False); ax2.spines["right"].set_visible(True)
ax2.plot(lt, [r["stale"]["blocked"] for r in sw], "--", color=GOLD, lw=1); ax2.plot(lt, [r["replan"]["blocked"] for r in sw], "--", color=BLUE, lw=1)
ax2.set_ylabel("Material-blocked days (dashed)")
axs[1].set_xlabel("Apex Metals lead time (days)"); axs[1].set_ylabel("Working capital ($K)"); axs[1].legend(fontsize=7.5, loc="upper left"); axs[1].set_title("Cost of protection vs cost of ignorance")
title(fig, "Demo what-if — supplier lead time 5 → 12 days", "Mean of 20 runs per point; same random seeds across points (common random numbers)")
fig.tight_layout(rect=[0, 0, 1, .92]); save(fig, "f06_leadtime_sweep")

# ---------- F7 time series -------------------------------------------------------
days = np.arange(HORIZON)
fig, axs = plt.subplots(1, 3, figsize=(10, 3.4))
for ax, mid in zip(axs[:2], ["RM-STEEL", "RM-CAST"]):
    j = R["S0"]["materials"].index(mid)
    for k, lab in [("S0", "Baseline"), ("S1", "Shock (stale plan)"), ("S2", "Shock + mitigation")]:
        ax.plot(days, R[k]["series_mean"]["inv_rm"][j, WARMUP:], color=SC[k], lw=1.6, label=lab)
    ax.set_title(f"{mid} on-hand (units)", fontsize=9); ax.set_xlabel("Day after change")
axs[0].legend(fontsize=7)
for k in ["S0", "S1", "S2", "S3", "S4", "S5"]:
    axs[2].plot(days, R[k]["series_mean"]["backlog"][:, WARMUP:].sum(0), color=SC[k], lw=1.4, label=k)
axs[2].set_title("Finished-goods backlog (units)", fontsize=9); axs[2].set_xlabel("Day after change"); axs[2].legend(fontsize=6.5, ncol=3)
title(fig, "Trajectories — inventory depletion and backlog build-up", "Mean across 40 runs; change takes effect on day 0")
fig.tight_layout(rect=[0, 0, 1, .92]); save(fig, "f07_timeseries")

# ---------- F8 propagation timeline ----------------------------------------------
tl = {k: v for k, v in out["timeline"].items() if not k.startswith("_") and v is not None}
fig, ax = plt.subplots(figsize=(10, 2.9))
ys = list(range(len(tl)))[::-1]
ax.hlines(ys, 0, list(tl.values()), color=GOLD, lw=3)
ax.scatter(list(tl.values()), ys, color=NAVY, zorder=3, s=45)
for y, (k, v) in zip(ys, tl.items()): ax.text(v + .3, y, f"day {v}", va="center", fontsize=8)
ax.set_yticks(ys); ax.set_yticklabels(list(tl.keys()), fontsize=8); ax.set_xlabel("Days after lead-time change (Apex 5 → 12 d)"); ax.set_xlim(0, max(tl.values()) + 4)
title(fig, "Failure propagation timeline (S1, mean of 40 runs)", "Supplier → material → product → revenue: how fast a lead-time change reaches the P&L")
fig.tight_layout(rect=[0, 0, 1, .88]); save(fig, "f08_propagation_timeline")

# ---------- F9 bottleneck heatmap ------------------------------------------------
cons = ["MAT:RM-STEEL", "MAT:RM-CAST", "MAT:RM-MCU", "MAT:RM-PCB", "CAP:WS-CNC", "CAP:WS-TEST", "LAB:WS-ASSY"]
Z = np.array([[R[k]["kpi"].get("short_" + c, np.zeros(1)).mean() for c in cons] for k in ids])
fig, axs = plt.subplots(1, 2, figsize=(10, 3.6), gridspec_kw={"width_ratios": [1.5, 1]})
from matplotlib.colors import LinearSegmentedColormap
cm = LinearSegmentedColormap.from_list("cd", [IVORY, SILVER, BLUE, NAVY])
im = axs[0].imshow(np.log10(Z + 1), cmap=cm, aspect="auto"); axs[0].grid(False)
axs[0].set_xticks(range(len(cons))); axs[0].set_xticklabels([c.replace(":", "\n") for c in cons], fontsize=6.8); axs[0].set_yticks(range(len(ids))); axs[0].set_yticklabels(ids)
for i in range(len(ids)):
    for j in range(len(cons)):
        if Z[i, j] > 0: axs[0].text(j, i, f"{Z[i,j]/1e3:.1f}k" if Z[i, j] >= 100 else f"{Z[i,j]:.0f}", ha="center", va="center", fontsize=6.3, color=IVORY if np.log10(Z[i, j] + 1) > 3.2 else NAVY)
axs[0].set_title("Unmet production units by binding constraint", fontsize=9)
ws = ["WS-CNC", "WS-ASSY", "WS-TEST"]; w_ = .38
for i, (typ, col) in enumerate([("mach", BLUE), ("lab", GOLD)]):
    axs[1].barh(np.arange(len(ids)) + (i - .5) * w_, [out["util"][k][f"util_{typ}_{'WS-CNC' if typ=='mach' else 'WS-ASSY'}"] * 100 for k in ids], height=w_, color=col, label="CNC machine util." if typ == "mach" else "Assembly labour util.")
axs[1].set_yticks(range(len(ids))); axs[1].set_yticklabels(ids); axs[1].invert_yaxis(); axs[1].axvline(100, color=NAVY, ls=":", lw=1); axs[1].legend(fontsize=6.5, loc="upper center", bbox_to_anchor=(.5, -.1), ncol=2); axs[1].set_title("Mean utilisation (%)", fontsize=9)
axs[0].invert_yaxis() if False else None
title(fig, "Bottleneck detection across scenarios", "Colour is log-scaled; numbers are mean unmet units over 180 days")
fig.tight_layout(rect=[0, 0, 1, .92]); save(fig, "f09_bottlenecks")

# ---------- F10 safety stock frontier -------------------------------------------
fr = out["frontier"]
fig, ax = plt.subplots(figsize=(10, 3.4))
x = [r["working_capital"] / 1e3 for r in fr]; y = [r["fill_rate"] * 100 for r in fr]
ax.plot(x, y, "-o", color=BLUE, lw=2)
for r in fr: ax.annotate(f"x{r['ss_mult']}", (r["working_capital"] / 1e3, r["fill_rate"] * 100), textcoords="offset points", xytext=(0, 7), ha="center", fontsize=7)
c = out["frontier_choice"]
ax.scatter([c["working_capital"] / 1e3], [c["fill_rate"] * 100], s=140, facecolors="none", edgecolors=GOLD, lw=2, zorder=4)
ax.axhline(97, color=VIOLET, ls="--", lw=1); ax.text(x[0], 97.6, "97% service target", color=VIOLET, fontsize=7.5)
ax.set_xlabel("Average working capital ($K)"); ax.set_ylabel("On-time fill rate (%)")
title(fig, "Inventory optimisation — safety-stock multiplier frontier (S1 shock, re-planned)", "Gold ring = cheapest policy meeting the 97% target; labels are multipliers on the computed safety stock")
fig.tight_layout(rect=[0, 0, 1, .88]); save(fig, "f10_ss_frontier")

# ---------- F11 ML ----------------------------------------------------------------
y, p = D["ml_test"]
fpr, tpr, _ = roc_curve(y, p)
fig, axs = plt.subplots(1, 2, figsize=(10, 3.4))
axs[0].plot(fpr, tpr, color=BLUE, lw=2, label=f"Gradient boosting AUC {out['ml']['auc']:.3f}"); axs[0].plot([0, 1], [0, 1], color=MUTED, ls="--", lw=1, label="Chance")
axs[0].set_xlabel("False-positive rate"); axs[0].set_ylabel("True-positive rate"); axs[0].legend(fontsize=7.5, loc="lower right"); axs[0].set_title("ROC — 7-day stock-out blocking, held-out runs", fontsize=9)
imp = sorted(out["ml"]["importance"].items(), key=lambda kv: kv[1])
axs[1].barh([k for k, _ in imp], [v for _, v in imp], color=GOLD, edgecolor=NAVY, lw=.5); axs[1].set_title("Permutation importance (ΔAUC)", fontsize=9)
title(fig, "Predictive bottleneck detection — model evaluation", f"Trained on {out['ml']['rows_train']:,} rows from randomised simulated runs; evaluated on separate runs ({out['ml']['rows_test']:,} rows); synthetic data")
fig.tight_layout(rect=[0, 0, 1, .9]); save(fig, "f11_ml")

# ---------- F12 distributions -------------------------------------------------------
fig, ax = plt.subplots(figsize=(10, 3.3))
bp = ax.boxplot([R[k]["kpi"]["fill_rate"] * 100 for k in ids], patch_artist=True, widths=.55, medianprops=dict(color=NAVY))
for b, k in zip(bp["boxes"], ids): b.set(facecolor=SC[k], edgecolor=NAVY, lw=.8, alpha=.9)
ax.set_xticklabels([SHORT[k] for k in ids], fontsize=7.5); ax.set_ylabel("On-time fill rate (%)")
title(fig, "Outcome uncertainty — fill-rate distribution across 40 runs", "Box = interquartile range; whiskers = 1.5×IQR")
fig.tight_layout(rect=[0, 0, 1, .88]); save(fig, "f12_distribution")

# ---------- F13 LP -------------------------------------------------------------------
mult = [1.0, 1.2, 1.4, 1.6]
fig, axs = plt.subplots(1, 2, figsize=(10, 3.3))
for w, col in zip(["WS-CNC machine-hours", "WS-ASSY labour-hours", "WS-TEST machine-hours"], [BLUE, GOLD, VIOLET]):
    axs[0].plot(mult, [next(c["util"] for c in out["lp"][f"{x:.2f}"]["constraints"] if c["name"] == w) * 100 for x in mult], "-o", color=col, label=w, lw=1.8)
axs[0].axhline(100, color=NAVY, ls=":"); axs[0].set_xlabel("Demand multiplier"); axs[0].set_ylabel("Utilisation (%)"); axs[0].legend(fontsize=7); axs[0].set_title("Capacity utilisation under rising demand (LP)", fontsize=9)
axs[1].bar([f"x{x:.1f}" for x in mult], [out["lp"][f"{x:.2f}"]["margin_per_day"] / 1e3 for x in mult], color=BLUE, edgecolor=NAVY, lw=.6, zorder=3)
ax2 = axs[1].twinx(); ax2.grid(False); ax2.spines["right"].set_visible(True)
ax2.plot([f"x{x:.1f}" for x in mult], [max([c["shadow_price"] for c in out["lp"][f"{x:.2f}"]["constraints"]]) for x in mult], "-o", color=GOLD, lw=2)
axs[1].set_ylabel("Max contribution ($K/day)"); ax2.set_ylabel("Top shadow price ($/extra hour)"); axs[1].set_title("Contribution margin and value of capacity", fontsize=9)
title(fig, "Resource optimisation — product-mix linear programme", f"First capacity constraint binds at demand x{out['lp']['breakeven_mult']:.2f} (CNC machine-hours)")
fig.tight_layout(rect=[0, 0, 1, .9]); save(fig, "f13_lp")

# ---------- F14 deployment ------------------------------------------------------------
fig, ax = canvas(10, 4.6)
ax.text(.02, .95, "DEPLOYMENT ARCHITECTURE (Docker Compose  ·  production target: Azure / any Kubernetes)", color=GOLD, fontsize=8.5, fontfamily="DejaVu Sans Mono", fontweight="bold")
box(ax, .02, .62, .16, .2, "Users\nanalysts · managers\nadmins", fs=7.2)
box(ax, .24, .62, .16, .2, "Reverse proxy\nTLS termination\n(nginx / Azure App GW)", fs=7)
box(ax, .46, .62, .2, .2, "twin-api container\ngunicorn + Flask\nRBAC · audit", fc=BLUE, fs=7.2)
box(ax, .72, .62, .24, .2, "twin-worker container\nnightly calibration · batch\nsimulation · alerts", fs=7.2)
box(ax, .46, .28, .2, .2, "PostgreSQL\n(SQLite in MVP)\nmanaged + backups", fs=7.2)
box(ax, .72, .28, .24, .2, "Object store\nresults archive · reports\n(DOCX / PDF)", fs=7.2)
box(ax, .02, .28, .38, .2, "ERPNext / Frappe site (read-only API token, IP-allow-listed)\nSecrets in env / Key Vault — never in image or repo", fs=7)
box(ax, .02, .04, .94, .14, "Observability: structured JSON logs · /health probe · request latency & error metrics · simulation-duration SLO · cost tags", fs=7.2, ec=PLAT)
for a, b in [((.18, .72), (.24, .72)), ((.40, .72), (.46, .72)), ((.66, .72), (.72, .72)), ((.56, .62), (.56, .48)), ((.84, .62), (.84, .48)), ((.46, .38), (.40, .38))]: arrow(ax, a, b, c=GOLD)
save(fig, "f14_deployment")

# ---------- F15 Gantt ------------------------------------------------------------------
tasks = [("Discovery & requirements", 0, 2, "AI Project Manager"), ("ERPNext connector & data mart", 1, 4, "ERPNext Dev · Python Dev"), ("Dependency graph", 3, 2, "AI Solutions Architect"),
         ("Simulation engine & what-if", 3, 5, "Python Dev · Statistician"), ("Bottleneck ML & optimiser", 6, 4, "ML Eng · Data Scientist"), ("API, RBAC, audit", 7, 3, "AI Platform · Security"),
         ("Dashboards (BI)", 8, 3, "BI Developer"), ("Automation & alerts", 9, 2, "Automation Eng"), ("Validation vs real ERP data", 10, 3, "Statistician · Data Sci"), ("Pilot & hardening", 12, 3, "All")]
fig, ax = plt.subplots(figsize=(10, 3.9))
for i, (t, s, d, o) in enumerate(tasks[::-1]):
    ax.barh(i, d, left=s, color=BLUE if "Valid" not in t and "Pilot" not in t else GOLD, edgecolor=NAVY, lw=.6, height=.6, zorder=3)
    ax.text(s + d + .1, i, o, va="center", fontsize=6.8, color=MUTED)
ax.set_yticks(range(len(tasks))); ax.set_yticklabels([t for t, *_ in tasks[::-1]], fontsize=7.6); ax.set_xlabel("Week"); ax.set_xlim(0, 20)
title(fig, "Implementation roadmap — 15-week plan to production pilot", "Blue = build · Gold = validation and hardening (MVP delivered in this project covers the first six build items at prototype depth)")
fig.tight_layout(rect=[0, 0, 1, .9]); save(fig, "f15_gantt")
print("figures ok")
