"""Domain model for the Cloud Dynasty Enterprise Operational Digital Twin.

Plain dataclasses so the same model can be loaded from SQLite, from ERPNext
(see erpnext_connector.py) or from the synthetic seed in seed_data.py.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict


@dataclass
class Supplier:
    id: str
    name: str
    base_lt: float          # mean lead time (days)
    lt_cv: float            # coefficient of variation of lead time
    fill: float = 0.985     # mean delivered / ordered quantity


@dataclass
class Material:
    id: str
    name: str
    unit_cost: float
    supplier: str
    moq: int
    holding_rate: float = 0.22   # annual holding cost, fraction of value


@dataclass
class Product:
    id: str
    name: str
    price: float
    mean_demand: float      # units/day
    demand_cv: float
    penalty_rate: float = 0.004   # late penalty, fraction of price per unit-day
    cover_days: float = 3.0       # finished-goods target cover
    promise_days: int = 2         # customer promise window


@dataclass
class Workstation:
    id: str
    name: str
    machines: int
    hours_per_machine: float
    efficiency: float
    headcount: float
    shift_hours: float
    attendance: float
    skill_eff: float
    wage: float
    machine_var_cost: float
    ot_cap: float = 0.15
    crew: float = 1.0

    @property
    def machine_hours(self) -> float:
        return self.machines * self.hours_per_machine * self.efficiency

    @property
    def labor_hours(self) -> float:
        return self.headcount * self.shift_hours * self.attendance * self.skill_eff


@dataclass
class Model:
    suppliers: Dict[str, Supplier] = field(default_factory=dict)
    materials: Dict[str, Material] = field(default_factory=dict)
    products: Dict[str, Product] = field(default_factory=dict)
    bom: Dict[str, Dict[str, float]] = field(default_factory=dict)        # product -> {material: qty}
    routing: Dict[str, Dict[str, float]] = field(default_factory=dict)    # product -> {ws: hours/unit}
    workstations: Dict[str, Workstation] = field(default_factory=dict)

    # ---- derived helpers -------------------------------------------------
    def material_daily_demand(self, material_id: str, dem_mult: float = 1.0) -> float:
        return sum(self.products[p].mean_demand * dem_mult * b.get(material_id, 0.0)
                   for p, b in self.bom.items())

    def material_daily_sd(self, material_id: str, dem_mult: float = 1.0) -> float:
        return sum((self.products[p].mean_demand * dem_mult * self.products[p].demand_cv
                    * b.get(material_id, 0.0)) ** 2 for p, b in self.bom.items()) ** 0.5

    def product_material_cost(self, product_id: str) -> float:
        return sum(self.materials[m].unit_cost * q for m, q in self.bom[product_id].items())

    def product_conversion_cost(self, product_id: str) -> float:
        c = 0.0
        for ws, h in self.routing[product_id].items():
            w = self.workstations[ws]
            c += h * (w.wage * w.crew + w.machine_var_cost)
        return c

    def unit_margin(self, product_id: str) -> float:
        return (self.products[product_id].price - self.product_material_cost(product_id)
                - self.product_conversion_cost(product_id))
