"""Entity & dependency relationship graph with failure-propagation analysis."""
from __future__ import annotations

from typing import Dict

import networkx as nx

from .model import Model

LAYERS = {"supplier": 0, "material": 1, "workstation": 1, "product": 2, "revenue": 3}


def build_graph(m: Model) -> nx.DiGraph:
    g = nx.DiGraph()
    for s in m.suppliers.values():
        g.add_node(s.id, kind="supplier", label=s.name, lt=s.base_lt)
    for x in m.materials.values():
        g.add_node(x.id, kind="material", label=x.name)
        g.add_edge(x.supplier, x.id, kind="supplies", weight=1.0)
    for w in m.workstations.values():
        g.add_node(w.id, kind="workstation", label=w.name)
    rev = {p.id: p.price * p.mean_demand for p in m.products.values()}
    tot = sum(rev.values())
    for p in m.products.values():
        g.add_node(p.id, kind="product", label=p.name, daily_revenue=rev[p.id])
        for mid, q in m.bom[p.id].items():
            g.add_edge(mid, p.id, kind="bom", weight=1.0, qty=q)
        for ws, h in m.routing[p.id].items():
            g.add_edge(ws, p.id, kind="routing", weight=1.0, hours=h)
        g.add_edge(p.id, "REVENUE", kind="revenue", weight=rev[p.id] / tot)
    g.add_node("REVENUE", kind="revenue", label="Revenue", daily_revenue=tot)
    return g


def propagate(g: nx.DiGraph, failures: Dict[str, float]) -> Dict[str, dict]:
    """Propagate failure severity (0..1) downstream along hard dependencies.

    severity(child) = max over failed/impacted parents of severity(parent) * edge strength.
    Revenue severity is the revenue-share-weighted sum over products (a *share* of revenue at risk).
    """
    sev = {n: 0.0 for n in g}
    hop = {n: None for n in g}
    for n, v in failures.items():
        sev[n], hop[n] = v, 0
    for n in nx.topological_sort(g):
        if g.nodes[n]["kind"] == "revenue":
            sev[n] = sum(sev[u] * g.edges[u, n]["weight"] for u in g.predecessors(n))
            if sev[n] > 0 and hop[n] is None:
                hop[n] = 1 + max(hop[u] for u in g.predecessors(n) if hop[u] is not None)
            continue
        if n in failures:
            continue
        ps = [(sev[u] * g.edges[u, n]["weight"], hop[u]) for u in g.predecessors(n)]
        if ps:
            s, h = max(ps, key=lambda x: x[0])
            sev[n] = s
            if s > 0:
                hop[n] = h + 1
    return {n: {"severity": sev[n], "hops": hop[n], "kind": g.nodes[n]["kind"]} for n in g}


def criticality_table(g: nx.DiGraph):
    """Daily revenue-at-risk if each upstream node fails completely."""
    rows = []
    total = g.nodes["REVENUE"]["daily_revenue"]
    for n, d in g.nodes(data=True):
        if d["kind"] in ("supplier", "material", "workstation"):
            r = propagate(g, {n: 1.0})
            share = r["REVENUE"]["severity"]
            products = [k for k, v in r.items() if v["kind"] == "product" and v["severity"] > 0]
            sup = n if d["kind"] == "supplier" else next(iter(g.predecessors(n)), None) if d["kind"] == "material" else None
            rec = g.nodes[sup]["lt"] if sup else None
            rows.append({"node": n, "kind": d["kind"], "label": d["label"], "revenue_share_at_risk": share,
                         "recovery_days": rec,
                         "daily_revenue_at_risk": share * total, "products_hit": len(products),
                         "downstream_nodes": len(nx.descendants(g, n))})
    return sorted(rows, key=lambda r: (-round(r["daily_revenue_at_risk"]), -(r["recovery_days"] or 0)))
