"""Monte-Carlo runner and statistical comparison (CIs, paired tests, effect sizes)."""
from __future__ import annotations

import numpy as np
from scipy import stats as st

from .model import Model
from .scenario import Scenario
from .sim import simulate

N_RUNS = 40
BASE_SEED = 1000


def run_mc(model: Model, scen: Scenario, n: int = N_RUNS, base_seed: int = BASE_SEED, keep_series=True):
    runs = [simulate(model, scen, seed=base_seed + i) for i in range(n)]
    keys = sorted({k for r in runs for k in r["kpi"]})
    kp = {k: np.array([r["kpi"].get(k, 0.0) for r in runs]) for k in keys}
    out = {"scenario": scen, "kpi": kp, "n": n, "materials": runs[0]["materials"],
           "products": runs[0]["products"], "workstations": runs[0]["workstations"]}
    if keep_series:
        out["series_mean"] = {k: np.mean([r["series"][k] for r in runs], axis=0) for k in runs[0]["series"]}
    return out


def ci95(x: np.ndarray):
    x = np.asarray(x, float)
    m = x.mean()
    if len(x) < 2:
        return m, m, m
    h = st.t.ppf(0.975, len(x) - 1) * x.std(ddof=1) / np.sqrt(len(x))
    return m, m - h, m + h


def paired_compare(base: np.ndarray, other: np.ndarray) -> dict:
    """Paired comparison (common random numbers -> same seeds)."""
    d = np.asarray(other, float) - np.asarray(base, float)
    n = len(d)
    mean = d.mean()
    sd = d.std(ddof=1) if n > 1 else 0.0
    if sd < 1e-12:
        p, pw = (1.0 if abs(mean) < 1e-12 else 0.0), (1.0 if abs(mean) < 1e-12 else 0.0)
    else:
        p = float(st.ttest_rel(other, base).pvalue)
        try:
            pw = float(st.wilcoxon(other, base).pvalue)
        except ValueError:
            pw = 1.0
    h = st.t.ppf(0.975, n - 1) * sd / np.sqrt(n) if n > 1 else 0.0
    return {"delta": mean, "ci_low": mean - h, "ci_high": mean + h, "p_t": p, "p_wilcoxon": pw,
            "cohens_dz": mean / sd if sd > 1e-12 else 0.0,
            "rel_delta": mean / np.mean(base) if abs(np.mean(base)) > 1e-12 else float("nan")}


def summarize(res: dict, keys):
    return {k: dict(zip(["mean", "lo", "hi"], ci95(res["kpi"][k]))) for k in keys}
