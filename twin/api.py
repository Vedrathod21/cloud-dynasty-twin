"""Flask REST API: scenario runs, what-if, graph, recommendations. Token auth + RBAC + audit log."""
from __future__ import annotations

import os
from functools import wraps

import numpy as np
from flask import Flask, jsonify, request, send_from_directory, g as flask_g

from . import db
from .graph import build_graph, propagate, criticality_table
from .recommend import recommend
from .scenario import Scenario, standard_scenarios
from .seed_data import build_seed_model
from .stats import run_mc, paired_compare, ci95

ROLES = {"viewer": 1, "analyst": 2, "admin": 3}
MAX_RUNS = 100
ALLOWED = set(Scenario.__dataclass_fields__)
DASH = os.path.join(os.path.dirname(os.path.dirname(__file__)), "dashboard")


def _keys():
    raw = os.environ.get("TWIN_API_KEYS", "")
    if not raw and os.environ.get("TWIN_DEV") == "1":
        raw = "dev-viewer:viewer,dev-analyst:analyst,dev-admin:admin"
    return {k: r for k, r in (p.split(":") for p in raw.split(",") if ":" in p)}


def create_app(db_path: str = ":memory:") -> Flask:
    app = Flask(__name__)
    conn = db.connect(db_path)
    model = build_seed_model()
    db.save_model(conn, model)
    scens = standard_scenarios()
    for s in scens.values():
        db.save_scenario(conn, s)
    cache = {}

    def require(role):
        def deco(fn):
            @wraps(fn)
            def inner(*a, **kw):
                key = request.headers.get("X-API-Key", "")
                r = _keys().get(key)
                if r is None:
                    return jsonify(error="unauthorized"), 401
                if ROLES[r] < ROLES[role]:
                    db.audit(conn, key[:4] + "***", r, "DENIED", request.path)
                    return jsonify(error="forbidden"), 403
                flask_g.actor, flask_g.role = key[:4] + "***", r
                db.audit(conn, flask_g.actor, r, request.method, request.path)
                return fn(*a, **kw)
            return inner
        return deco

    def summary(res):
        keys = ["fill_rate", "profit", "revenue", "working_capital", "avg_backlog", "material_blocked_days",
                "ot_hours", "penalty", "holding"]
        return {k: dict(zip(["mean", "lo", "hi"], map(float, ci95(res["kpi"][k])))) for k in keys}

    def baseline():
        if "S0" not in cache:
            cache["S0"] = run_mc(model, scens["S0"], n=30)
        return cache["S0"]

    @app.get("/health")
    def health():
        return jsonify(status="ok")

    @app.get("/")
    def index():
        return send_from_directory(DASH, "dashboard.html" if os.path.exists(os.path.join(DASH, "dashboard.html")) else "index.html")

    @app.get("/api/scenarios")
    @require("viewer")
    def list_scenarios():
        return jsonify([{"id": s.id, "name": s.name, "description": s.description} for s in scens.values()])

    @app.post("/api/run")
    @require("analyst")
    def run():
        body = request.get_json(force=True, silent=True) or {}
        n = int(min(max(body.get("runs", 20), 2), MAX_RUNS))
        if "scenario_id" in body:
            if body["scenario_id"] not in scens:
                return jsonify(error="unknown scenario"), 404
            sc = scens[body["scenario_id"]]
        else:
            p = body.get("scenario", {})
            if not set(p) <= ALLOWED:
                return jsonify(error="unknown fields", fields=sorted(set(p) - ALLOWED)), 400
            try:
                sc = Scenario.from_dict({"id": "WHATIF", "name": p.get("name", "What-if"), **p})
            except TypeError as e:
                return jsonify(error=str(e)), 400
            if not (0.1 <= sc.demand_mult <= 3 and 0.1 <= sc.ss_mult <= 5):
                return jsonify(error="parameter out of range"), 400
            if any(not (1 <= v <= 120) for v in sc.supplier_lt.values()):
                return jsonify(error="lead time must be 1-120 days"), 400
        res = run_mc(model, sc, n=n)
        b = baseline() if n == 30 else run_mc(model, scens["S0"], n=n)
        cmp_ = {k: paired_compare(b["kpi"][k][:n], res["kpi"][k][:n]) for k in ["fill_rate", "profit", "working_capital"]}
        ser = {"backlog": res["series_mean"]["backlog"].sum(0).tolist(),
               "base_backlog": b["series_mean"]["backlog"].sum(0).tolist(),
               "inv_rm": dict(zip(res["materials"], res["series_mean"]["inv_rm"].tolist())),
               "base_inv_rm": dict(zip(res["materials"], b["series_mean"]["inv_rm"].tolist()))}
        db.audit(conn, flask_g.actor, flask_g.role, "RUN", f"{sc.id} n={n}")
        return jsonify(scenario=sc.to_dict(), summary=summary(res), baseline=summary(b), comparison=cmp_, series=ser)

    @app.get("/api/graph")
    @require("viewer")
    def graph():
        g = build_graph(model)
        return jsonify(nodes=[{"id": n, **d} for n, d in g.nodes(data=True)],
                       edges=[{"src": u, "dst": v, **d} for u, v, d in g.edges(data=True)],
                       criticality=criticality_table(g))

    @app.post("/api/propagate")
    @require("analyst")
    def prop():
        body = request.get_json(force=True, silent=True) or {}
        f = {k: float(v) for k, v in body.get("failures", {}).items()}
        g = build_graph(model)
        if not set(f) <= set(g.nodes) or any(not 0 <= v <= 1 for v in f.values()):
            return jsonify(error="invalid failures"), 400
        return jsonify(propagate(g, f))

    @app.get("/api/recommendations")
    @require("viewer")
    def recs():
        if "recs" not in cache:
            res = {k: run_mc(model, s, n=20, keep_series=False) for k, s in scens.items()}
            cache["recs"] = recommend(res, criticality_table(build_graph(model)))
        return jsonify(cache["recs"])

    @app.get("/api/audit")
    @require("admin")
    def audit_log():
        rows = conn.execute("SELECT ts,actor,role,action,detail FROM audit_log ORDER BY id DESC LIMIT 200").fetchall()
        return jsonify([dict(r) for r in rows])

    return app


if __name__ == "__main__":
    create_app(os.environ.get("TWIN_DB", "twin.db")).run(host="0.0.0.0", port=8080)
