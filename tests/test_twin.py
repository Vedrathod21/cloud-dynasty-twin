import json, os
import numpy as np
import pytest
from twin import db
from twin.seed_data import build_seed_model
from twin.scenario import Scenario, standard_scenarios
from twin.sim import simulate, DAYS, WARMUP
from twin.stats import run_mc, paired_compare
from twin.graph import build_graph, propagate, criticality_table
from twin.optimize import product_mix_lp, pick_policy
from twin.recommend import recommend
from twin.erpnext_connector import lead_time_stats, demand_stats, calibrate_model

M = build_seed_model()
SC = standard_scenarios()


def test_db_roundtrip():
    c = db.connect(); db.save_model(c, M); m2 = db.load_model(c)
    assert m2.bom == M.bom and m2.routing == M.routing and m2.products == M.products
    assert m2.workstations["WS-CNC"] == M.workstations["WS-CNC"]

def test_db_foreign_keys_enforced():
    c = db.connect()
    with pytest.raises(Exception):
        c.execute("INSERT INTO material VALUES('X','x',1,'NOPE',1,0.2)")

def test_bom_explosion():
    assert M.material_daily_demand("RM-STEEL") == pytest.approx(42 * 2 + 60 * 1)

def test_determinism():
    a = simulate(M, SC["S1"], seed=5)["kpi"]; b = simulate(M, SC["S1"], seed=5)["kpi"]
    assert a == b

def test_common_random_numbers_same_demand_across_scenarios():
    a = simulate(M, SC["S0"], seed=9)["series"]["demand"][:30]
    b = simulate(M, SC["S1"], seed=9)["series"]["demand"][:30]
    assert np.array_equal(a, b)          # before the shock, demand identical

def test_material_never_negative_and_shipments_bounded():
    r = simulate(M, SC["S6"], seed=3)
    assert (r["series"]["inv_rm"] >= -1e-6).all()
    k = r["kpi"]; assert 0 <= k["fill_rate"] <= 1.0 + 1e-9

def test_zero_demand_no_production():
    s = Scenario("Z", "zero", demand_mult=0.0001, demand_duration=10**6, shock_day=0)
    k = simulate(M, s, seed=1)["kpi"]
    assert k["output_units"] < 50 and k["revenue"] < 1e5

def test_capacity_respected():
    r = simulate(M, SC["S3"], seed=2)
    assert (r["series"]["util_mach"] <= 1.0 + 1e-9).all()       # machine hours never exceed capacity
    assert (r["series"]["util_lab"] <= 1.15 + 1e-9).all()       # labour <= regular + 15% overtime

def test_longer_lead_time_hurts_service_monotonic():
    f = []
    for lt in (5, 8, 12):
        s = Scenario("L", "l", supplier_lt={"SUP-APEX": float(lt)})
        f.append(run_mc(M, s, n=10, keep_series=False)["kpi"]["fill_rate"].mean())
    assert f[0] >= f[1] >= f[2] and f[0] - f[2] > 0.3

def test_replan_mitigates_shock():
    a = run_mc(M, SC["S1"], n=10, keep_series=False)["kpi"]["fill_rate"].mean()
    b = run_mc(M, SC["S2"], n=10, keep_series=False)["kpi"]["fill_rate"].mean()
    assert b > a + 0.3

def test_paired_compare_detects_shift():
    base = np.random.default_rng(0).normal(10, 1, 40); r = paired_compare(base, base + 1.0 + np.random.default_rng(1).normal(0, .1, 40))
    assert r["p_t"] < 1e-6 and 0.9 < r["delta"] < 1.1

def test_graph_reachability_and_propagation():
    g = build_graph(M)
    r = propagate(g, {"SUP-APEX": 1.0})
    assert r["FG-PUMP"]["severity"] == 1 and r["FG-MOTOR"]["severity"] == 1 and r["FG-CTRL"]["severity"] == 0
    assert 0 < r["REVENUE"]["severity"] < 1
    assert propagate(g, {"SUP-APEX": 0.5})["REVENUE"]["severity"] == pytest.approx(r["REVENUE"]["severity"] / 2)
    assert criticality_table(g)[0]["daily_revenue_at_risk"] > 0

def test_lp_feasible_and_binding_at_high_demand():
    base = product_mix_lp(M, 1.0); assert base["status"] == "optimal" and all(v < 1e-6 for v in base["unmet_units"].values())
    hi = product_mix_lp(M, 1.6); assert any(c["binding"] and c["shadow_price"] > 0 for c in hi["constraints"])
    assert sum(hi["unmet_units"].values()) > 0

def test_pick_policy_respects_target():
    rows = [{"ss_mult": 0.5, "fill_rate": .9, "profit": 10}, {"ss_mult": 1, "fill_rate": .98, "profit": 8}, {"ss_mult": 2, "fill_rate": .99, "profit": 5}]
    assert pick_policy(rows, .97)["ss_mult"] == 1

def test_recommendations_have_evidence():
    res = {k: run_mc(M, s, n=8, keep_series=False) for k, s in SC.items()}
    recs = recommend(res, criticality_table(build_graph(M)))
    assert recs and all(r["evidence"] and r["action"] for r in recs)
    assert any("Lead-Time Shock" in r["title"] for r in recs)

def test_erpnext_calibration_with_fake_client():
    class Fake:
        def get_list(self, dt, fields, filters=None):
            if dt == "Purchase Order": return [{"name": f"PO{i}", "supplier": "SUP-APEX", "transaction_date": "2026-01-01"} for i in range(10)]
            if dt == "Purchase Receipt": return [{"name": f"PR{i}", "purchase_order": f"PO{i}", "posting_date": f"2026-01-{10 + i % 3:02d}"} for i in range(10)]
            return [{"item_code": "FG-PUMP", "qty": 40 + i % 5, "transaction_date": f"2026-02-{1 + i:02d}"} for i in range(20)]
    m = calibrate_model(build_seed_model(), Fake())
    assert 8 <= m.suppliers["SUP-APEX"].base_lt <= 12
    assert 40 <= m.products["FG-PUMP"].mean_demand <= 45

@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("TWIN_API_KEYS", "v:viewer,a:analyst,x:admin")
    from twin.api import create_app
    return create_app().test_client()

def test_api_auth_and_rbac(client):
    assert client.get("/api/scenarios").status_code == 401
    assert client.get("/api/scenarios", headers={"X-API-Key": "v"}).status_code == 200
    assert client.post("/api/run", json={"scenario_id": "S1"}, headers={"X-API-Key": "v"}).status_code == 403
    assert client.get("/api/audit", headers={"X-API-Key": "a"}).status_code == 403
    assert client.get("/api/audit", headers={"X-API-Key": "x"}).status_code == 200

def test_api_whatif_and_validation(client):
    h = {"X-API-Key": "a"}
    r = client.post("/api/run", json={"scenario": {"supplier_lt": {"SUP-APEX": 12}}, "runs": 6}, headers=h)
    assert r.status_code == 200 and r.json["summary"]["fill_rate"]["mean"] < r.json["baseline"]["fill_rate"]["mean"]
    assert client.post("/api/run", json={"scenario": {"evil": 1}}, headers=h).status_code == 400
    assert client.post("/api/run", json={"scenario": {"supplier_lt": {"SUP-APEX": 9999}}}, headers=h).status_code == 400
    assert client.post("/api/propagate", json={"failures": {"NOPE": 1}}, headers=h).status_code == 400
