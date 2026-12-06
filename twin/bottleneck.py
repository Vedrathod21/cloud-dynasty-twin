"""Predictive bottleneck detection: (a) utilisation/causal ranking from simulation,
(b) gradient-boosted classifier that predicts a material stock-out blocking production within 7 days."""
from __future__ import annotations

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score, average_precision_score, precision_recall_fscore_support
from sklearn.model_selection import GroupShuffleSplit

from .model import Model
from .scenario import Scenario
from .sim import simulate, ML_FEATURES, WARMUP


def rank_bottlenecks(mc: dict):
    """Rank constraints by mean blocked days and unit shortfall in a Monte-Carlo result."""
    rows = []
    for k, v in mc["kpi"].items():
        if k.startswith("short_"):
            rows.append({"constraint": k[6:], "short_units": v.mean()})
    rows.sort(key=lambda r: -r["short_units"])
    return rows


def random_scenario(rng: np.random.Generator, i: int) -> Scenario:
    sups = ["SUP-APEX", "SUP-MAGX", "SUP-CULN", "SUP-ELEC", "SUP-SEAL"]
    base = {"SUP-APEX": 5, "SUP-MAGX": 14, "SUP-CULN": 7, "SUP-ELEC": 10, "SUP-SEAL": 4}
    lt = {s: base[s] * float(rng.choice([1.0, 1.0, 1.4, 1.8, 2.4])) for s in sups}
    return Scenario(id=f"R{i}", name="rand", shock_day=int(rng.integers(30, 70)),
                    supplier_lt=lt, supplier_lt_cv={s: float(rng.uniform(0.15, 0.4)) for s in sups},
                    demand_mult=float(rng.uniform(0.9, 1.3)), demand_duration=int(rng.integers(20, 90)),
                    headcount_mult={"WS-ASSY": float(rng.uniform(0.8, 1.0)), "WS-TEST": float(rng.uniform(0.8, 1.0))},
                    ss_mult=float(rng.uniform(0.4, 1.5)), replan=bool(rng.random() < 0.3))


def build_dataset(m: Model, n_runs: int = 120, seed: int = 7):
    rng = np.random.default_rng(seed)
    X, y, g = [], [], []
    for i in range(n_runs):
        sc = random_scenario(rng, i)
        out = simulate(m, sc, seed=50_000 + i, record_ml=True)
        arr, lab = out["ml"]
        keep = (arr[:, 1] >= WARMUP) & (arr[:, 1] < arr[:, 1].max() - 7)
        X.append(arr[keep, 2:]); y.append(lab[keep]); g.append(np.full(keep.sum(), i))
    return np.vstack(X), np.concatenate(y), np.concatenate(g)


def train_predictor(m: Model, n_runs: int = 120):
    X, y, g = build_dataset(m, n_runs)
    tr, te = next(GroupShuffleSplit(1, test_size=0.3, random_state=1).split(X, y, g))   # split by RUN: no leakage
    clf = HistGradientBoostingClassifier(max_depth=5, learning_rate=0.08, max_iter=200, random_state=0)
    clf.fit(X[tr], y[tr])
    p = clf.predict_proba(X[te])[:, 1]
    # naive rule baseline: low cover => risk
    rule = 1.0 / (1.0 + X[te][:, 0])
    thr = 0.5
    pr, rc, f1, _ = precision_recall_fscore_support(y[te], p >= thr, average="binary", zero_division=0)
    from sklearn.inspection import permutation_importance
    pi = permutation_importance(clf, X[te][:20000], y[te][:20000], n_repeats=3, random_state=0, scoring="roc_auc")
    metrics = {"rows_train": int(len(tr)), "rows_test": int(len(te)), "positive_rate": float(y.mean()),
               "auc": float(roc_auc_score(y[te], p)), "avg_precision": float(average_precision_score(y[te], p)),
               "precision@0.5": float(pr), "recall@0.5": float(rc), "f1@0.5": float(f1),
               "rule_baseline_auc": float(roc_auc_score(y[te], rule)),
               "importance": dict(zip(ML_FEATURES, pi.importances_mean.tolist())),
               "y_test": y[te], "p_test": p}
    return clf, metrics


def risk_report(m: Model, scen: Scenario, clf, seed: int = 1000):
    """Per-material stock-out risk over time for one simulated trajectory."""
    out = simulate(m, scen, seed=seed, record_ml=True)
    arr, _ = out["ml"]
    risk = clf.predict_proba(arr[:, 2:])[:, 1]
    rows = []
    for j, mid in enumerate(out["materials"]):
        sel = (arr[:, 0] == j) & (arr[:, 1] >= WARMUP)
        r = risk[sel]; days = arr[sel, 1]
        first = days[np.argmax(r >= 0.5)] if (r >= 0.5).any() else None
        rows.append({"material": mid, "mean_risk": float(r.mean()), "max_risk": float(r.max()),
                     "days_above_50pct": int((r >= 0.5).sum()), "first_alert_day": None if first is None else int(first)})
    return sorted(rows, key=lambda r: -r["mean_risk"])
