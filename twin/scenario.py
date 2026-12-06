"""Scenario definitions (what-if parameter sets) for the twin."""
from __future__ import annotations

from dataclasses import dataclass, field, asdict
from typing import Dict, Tuple


@dataclass
class Scenario:
    id: str
    name: str
    description: str = ""
    shock_day: int = 30                       # day (incl. warm-up) when the change takes effect
    supplier_lt: Dict[str, float] = field(default_factory=dict)       # sup -> new mean lead time
    supplier_lt_cv: Dict[str, float] = field(default_factory=dict)
    demand_mult: float = 1.0
    demand_duration: int = 10**9              # days the demand multiplier lasts
    demand_mult_by_product: Dict[str, float] = field(default_factory=dict)
    headcount_mult: Dict[str, float] = field(default_factory=dict)    # ws -> multiplier
    attendance_delta: float = 0.0
    cost_mult: Dict[str, float] = field(default_factory=dict)         # material -> price multiplier
    ss_mult: float = 1.0                      # safety-stock multiplier
    z: float = 1.645                          # service-level z (95%)
    replan: bool = False                      # ERP planning parameters updated to new reality
    alt_source: Dict[str, Tuple[float, float, float]] = field(default_factory=dict)  # sup -> (share, lt, price_mult)
    overtime: bool = True

    def to_dict(self):
        return asdict(self)

    @staticmethod
    def from_dict(d):
        d = dict(d)
        d["alt_source"] = {k: tuple(v) for k, v in d.get("alt_source", {}).items()}
        return Scenario(**d)


def standard_scenarios() -> Dict[str, Scenario]:
    s = {}
    s["S0"] = Scenario("S0", "Baseline", "Current operating policy, no change.")
    s["S1"] = Scenario(
        "S1", "Supplier Lead-Time Shock",
        "Apex Metals lead time moves from 5 to 12 days; ERP planning parameters are NOT updated.",
        supplier_lt={"SUP-APEX": 12.0}, supplier_lt_cv={"SUP-APEX": 0.25})
    s["S2"] = Scenario(
        "S2", "Lead-Time Shock + Twin Mitigation",
        "Same shock, but planning is re-parameterised (lead time, variance, safety stock x1.15) and 25% of "
        "Apex volume is routed to a qualified alternate source (8 days, +10% price).",
        supplier_lt={"SUP-APEX": 12.0}, supplier_lt_cv={"SUP-APEX": 0.25},
        replan=True, ss_mult=1.15, alt_source={"SUP-APEX": (0.25, 8.0, 1.10)})
    s["S3"] = Scenario(
        "S3", "Demand Surge +20%",
        "Customer demand rises 20% for 60 days (campaign / seasonal peak). ERP forecast not updated; overtime allowed.",
        demand_mult=1.20, demand_duration=60)
    s["S4"] = Scenario(
        "S4", "Workforce Capacity Loss",
        "Assembly and Test headcount falls 20% (attrition + hiring freeze) and attendance drops 3 points.",
        headcount_mult={"WS-ASSY": 0.80, "WS-TEST": 0.80}, attendance_delta=-0.03)
    s["S5"] = Scenario(
        "S5", "Lean Inventory Initiative",
        "Safety stock cut by 40% across all raw materials to release working capital.",
        ss_mult=0.60)
    s["S6"] = Scenario(
        "S6", "Compound Stress",
        "Apex lead-time shock and 20% demand surge occur together; planning not updated.",
        supplier_lt={"SUP-APEX": 12.0}, supplier_lt_cv={"SUP-APEX": 0.25},
        demand_mult=1.20, demand_duration=60)
    return s
