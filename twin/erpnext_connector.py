"""ERPNext / Frappe REST connector (read-only) and calibration helpers.

NOT exercised against a live ERPNext site in this MVP; unit-tested with a fake client.
Uses the standard Frappe resource API: GET /api/resource/<DocType>?fields=[...]&limit_page_length=0
Authentication: token <api_key>:<api_secret> (create a read-only API user with a restricted role).
"""
from __future__ import annotations

import json
import numpy as np
import pandas as pd

from .model import Model, Supplier, Material


class ERPNextClient:
    def __init__(self, base_url: str, api_key: str, api_secret: str, session=None, timeout: int = 30):
        import requests
        self.base = base_url.rstrip("/")
        self.s = session or requests.Session()
        self.s.headers["Authorization"] = f"token {api_key}:{api_secret}"
        self.timeout = timeout

    def get_list(self, doctype: str, fields: list, filters: list | None = None) -> list:
        params = {"fields": json.dumps(fields), "limit_page_length": 0}
        if filters:
            params["filters"] = json.dumps(filters)
        r = self.s.get(f"{self.base}/api/resource/{doctype}", params=params, timeout=self.timeout)
        r.raise_for_status()
        return r.json()["data"]


def lead_time_stats(po_rows: list, receipt_rows: list) -> pd.DataFrame:
    """Actual supplier lead time = Purchase Receipt posting date - Purchase Order transaction date."""
    po = pd.DataFrame(po_rows).rename(columns={"name": "po"})
    pr = pd.DataFrame(receipt_rows)
    df = po.merge(pr, left_on="po", right_on="purchase_order")
    df["lt"] = (pd.to_datetime(df["posting_date"]) - pd.to_datetime(df["transaction_date"])).dt.days
    g = df.groupby("supplier")["lt"].agg(["mean", "std", "count"]).reset_index()
    g["cv"] = (g["std"] / g["mean"]).fillna(0.2)
    return g


def demand_stats(so_rows: list) -> pd.DataFrame:
    """Daily demand mean / CV per item from Sales Order Items."""
    df = pd.DataFrame(so_rows)
    df["d"] = pd.to_datetime(df["transaction_date"])
    daily = df.groupby(["item_code", "d"])["qty"].sum().reset_index()
    g = daily.groupby("item_code")["qty"].agg(["mean", "std"]).reset_index()
    g["cv"] = (g["std"] / g["mean"]).fillna(0.3)
    return g


def calibrate_model(model: Model, client: ERPNextClient) -> Model:
    """Overlay ERPNext history on an existing model skeleton (lead time & demand variability)."""
    pos = client.get_list("Purchase Order", ["name", "supplier", "transaction_date"], [["docstatus", "=", 1]])
    prs = client.get_list("Purchase Receipt", ["name", "purchase_order", "posting_date"], [["docstatus", "=", 1]])
    lt = lead_time_stats(pos, prs)
    for _, r in lt.iterrows():
        if r["supplier"] in model.suppliers and r["count"] >= 5:
            model.suppliers[r["supplier"]].base_lt = float(r["mean"])
            model.suppliers[r["supplier"]].lt_cv = float(max(r["cv"], 0.05))
    so = client.get_list("Sales Order Item", ["item_code", "qty", "transaction_date"])
    dm = demand_stats(so)
    for _, r in dm.iterrows():
        if r["item_code"] in model.products:
            model.products[r["item_code"]].mean_demand = float(r["mean"])
            model.products[r["item_code"]].demand_cv = float(max(r["cv"], 0.05))
    return model
