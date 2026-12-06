import json, pickle, numpy as np
D = pickle.load(open("outputs/results.pkl", "rb")); R, out = D["R"], D["out"]
from twin.sim import WARMUP
sc = {}
for k, r in R.items():
    j = r["materials"].index("RM-STEEL")
    sc[k] = {"name": r["scenario"].name, "description": r["scenario"].description,
             "stats": {m: {"mean": v["mean"]} for m, v in out["stats"][k].items()},
             "backlog": [round(float(x), 1) for x in r["series_mean"]["backlog"][:, WARMUP:].sum(0)[::3]],
             "steel": [round(float(x), 1) for x in r["series_mean"]["inv_rm"][j, WARMUP:][::3]]}
data = {"scenarios": sc, "sweep": out["sweep"], "timeline": out["timeline"], "recs": out["recs"], "crit": out["crit"][:10]}
html = open("dashboard/index.html").read().replace("/*__DATA__*/null", json.dumps(data, default=float))
[open(p, "w").write(html) for p in ("outputs/Cloud_Dynasty_Twin_Dashboard.html", "dashboard/dashboard.html")]; print(len(html))
