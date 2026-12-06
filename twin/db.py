"""SQLite persistence layer (operational data mart for the twin).

Schema mirrors ERPNext DocTypes (Supplier, Item, BOM, Workstation, Sales Order demand)
plus twin-specific tables (scenario, simulation_run, kpi_result, recommendation,
graph_edge, audit_log). PostgreSQL is the production target; DDL is ANSI-compatible.
"""
from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone

from .model import Model, Supplier, Material, Product, Workstation
from .scenario import Scenario

DDL = """
CREATE TABLE IF NOT EXISTS supplier(id TEXT PRIMARY KEY, name TEXT NOT NULL, base_lt REAL NOT NULL,
  lt_cv REAL NOT NULL, fill REAL NOT NULL DEFAULT 0.985);
CREATE TABLE IF NOT EXISTS material(id TEXT PRIMARY KEY, name TEXT NOT NULL, unit_cost REAL NOT NULL,
  supplier_id TEXT NOT NULL REFERENCES supplier(id), moq INTEGER NOT NULL, holding_rate REAL NOT NULL DEFAULT 0.22);
CREATE TABLE IF NOT EXISTS product(id TEXT PRIMARY KEY, name TEXT NOT NULL, price REAL NOT NULL,
  mean_demand REAL NOT NULL, demand_cv REAL NOT NULL, penalty_rate REAL NOT NULL, cover_days REAL NOT NULL,
  promise_days INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bom(product_id TEXT REFERENCES product(id), material_id TEXT REFERENCES material(id),
  qty REAL NOT NULL, PRIMARY KEY(product_id, material_id));
CREATE TABLE IF NOT EXISTS workstation(id TEXT PRIMARY KEY, name TEXT NOT NULL, machines INTEGER, hours_per_machine REAL,
  efficiency REAL, headcount REAL, shift_hours REAL, attendance REAL, skill_eff REAL, wage REAL,
  machine_var_cost REAL, ot_cap REAL, crew REAL);
CREATE TABLE IF NOT EXISTS routing(product_id TEXT REFERENCES product(id), workstation_id TEXT REFERENCES workstation(id),
  hours_per_unit REAL NOT NULL, PRIMARY KEY(product_id, workstation_id));
CREATE TABLE IF NOT EXISTS scenario(id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, params_json TEXT NOT NULL,
  created_at TEXT NOT NULL, created_by TEXT);
CREATE TABLE IF NOT EXISTS simulation_run(id INTEGER PRIMARY KEY AUTOINCREMENT, scenario_id TEXT REFERENCES scenario(id),
  seed INTEGER NOT NULL, started_at TEXT NOT NULL, engine_version TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kpi_result(run_id INTEGER REFERENCES simulation_run(id), metric TEXT NOT NULL, value REAL NOT NULL,
  PRIMARY KEY(run_id, metric));
CREATE TABLE IF NOT EXISTS daily_series(scenario_id TEXT, metric TEXT, entity TEXT, day INTEGER, mean REAL,
  PRIMARY KEY(scenario_id, metric, entity, day));
CREATE TABLE IF NOT EXISTS graph_edge(src TEXT, dst TEXT, kind TEXT, weight REAL, PRIMARY KEY(src, dst, kind));
CREATE TABLE IF NOT EXISTS recommendation(id INTEGER PRIMARY KEY AUTOINCREMENT, scenario_id TEXT, priority INTEGER,
  title TEXT, action TEXT, evidence_json TEXT, impact TEXT, confidence TEXT);
CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, actor TEXT, role TEXT,
  action TEXT, detail TEXT);
CREATE INDEX IF NOT EXISTS ix_kpi_metric ON kpi_result(metric);
CREATE INDEX IF NOT EXISTS ix_run_scn ON simulation_run(scenario_id);
"""


def connect(path: str = ":memory:") -> sqlite3.Connection:
    c = sqlite3.connect(path, check_same_thread=False)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON")
    c.executescript(DDL)
    return c


def save_model(c: sqlite3.Connection, m: Model) -> None:
    for t in ["routing", "bom", "workstation", "product", "material", "supplier"]:
        c.execute(f"DELETE FROM {t}")
    c.executemany("INSERT INTO supplier VALUES(?,?,?,?,?)",
                  [(s.id, s.name, s.base_lt, s.lt_cv, s.fill) for s in m.suppliers.values()])
    c.executemany("INSERT INTO material VALUES(?,?,?,?,?,?)",
                  [(x.id, x.name, x.unit_cost, x.supplier, x.moq, x.holding_rate) for x in m.materials.values()])
    c.executemany("INSERT INTO product VALUES(?,?,?,?,?,?,?,?)",
                  [(p.id, p.name, p.price, p.mean_demand, p.demand_cv, p.penalty_rate, p.cover_days, p.promise_days)
                   for p in m.products.values()])
    c.executemany("INSERT INTO bom VALUES(?,?,?)",
                  [(p, mm, q) for p, b in m.bom.items() for mm, q in b.items()])
    c.executemany("INSERT INTO workstation VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                  [(w.id, w.name, w.machines, w.hours_per_machine, w.efficiency, w.headcount, w.shift_hours,
                    w.attendance, w.skill_eff, w.wage, w.machine_var_cost, w.ot_cap, w.crew)
                   for w in m.workstations.values()])
    c.executemany("INSERT INTO routing VALUES(?,?,?)",
                  [(p, w, h) for p, r in m.routing.items() for w, h in r.items()])
    c.commit()


def load_model(c: sqlite3.Connection) -> Model:
    m = Model()
    for r in c.execute("SELECT * FROM supplier"):
        m.suppliers[r["id"]] = Supplier(r["id"], r["name"], r["base_lt"], r["lt_cv"], r["fill"])
    for r in c.execute("SELECT * FROM material"):
        m.materials[r["id"]] = Material(r["id"], r["name"], r["unit_cost"], r["supplier_id"], r["moq"], r["holding_rate"])
    for r in c.execute("SELECT * FROM product"):
        m.products[r["id"]] = Product(r["id"], r["name"], r["price"], r["mean_demand"], r["demand_cv"],
                                      r["penalty_rate"], r["cover_days"], r["promise_days"])
    for r in c.execute("SELECT * FROM bom"):
        m.bom.setdefault(r["product_id"], {})[r["material_id"]] = r["qty"]
    for r in c.execute("SELECT * FROM workstation"):
        m.workstations[r["id"]] = Workstation(r["id"], r["name"], r["machines"], r["hours_per_machine"], r["efficiency"],
                                              r["headcount"], r["shift_hours"], r["attendance"], r["skill_eff"],
                                              r["wage"], r["machine_var_cost"], r["ot_cap"], r["crew"])
    for r in c.execute("SELECT * FROM routing"):
        m.routing.setdefault(r["product_id"], {})[r["workstation_id"]] = r["hours_per_unit"]
    return m


def save_scenario(c, s: Scenario, actor: str = "system") -> None:
    c.execute("INSERT OR REPLACE INTO scenario VALUES(?,?,?,?,?,?)",
              (s.id, s.name, s.description, json.dumps(s.to_dict()), datetime.now(timezone.utc).isoformat(), actor))
    c.commit()


def audit(c, actor: str, role: str, action: str, detail: str = "") -> None:
    c.execute("INSERT INTO audit_log(ts,actor,role,action,detail) VALUES(?,?,?,?,?)",
              (datetime.now(timezone.utc).isoformat(), actor, role, action, detail[:500]))
    c.commit()
