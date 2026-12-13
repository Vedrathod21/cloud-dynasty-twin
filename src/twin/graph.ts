import { TwinModel } from "./model.js";

export interface GraphNode {
  id: string;
  kind: "supplier" | "material" | "workstation" | "product" | "revenue";
  label: string;
  lt?: number;
  daily_revenue?: number;
}

export interface GraphEdge {
  src: string;
  dst: string;
  kind: "supplies" | "bom" | "routing" | "revenue";
  weight: number;
  qty?: number;
  hours?: number;
}

export interface TwinGraph {
  nodes: Map<string, GraphNode>;
  edges: GraphEdge[];
  adj: Map<string, GraphEdge[]>;
  pred: Map<string, GraphEdge[]>;
}

export function buildGraph(m: TwinModel): TwinGraph {
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const adj = new Map<string, GraphEdge[]>();
  const pred = new Map<string, GraphEdge[]>();

  const addNode = (node: GraphNode) => {
    nodes.set(node.id, node);
    if (!adj.has(node.id)) adj.set(node.id, []);
    if (!pred.has(node.id)) pred.set(node.id, []);
  };

  const addEdge = (edge: GraphEdge) => {
    edges.push(edge);
    adj.get(edge.src)!.push(edge);
    pred.get(edge.dst)!.push(edge);
  };

  for (const s of Object.values(m.suppliers)) {
    addNode({ id: s.id, kind: "supplier", label: s.name, lt: s.base_lt });
  }
  for (const x of Object.values(m.materials)) {
    addNode({ id: x.id, kind: "material", label: x.name });
  }
  for (const w of Object.values(m.workstations)) {
    addNode({ id: w.id, kind: "workstation", label: w.name });
  }

  const rev: Record<string, number> = {};
  let tot = 0;
  for (const p of Object.values(m.products)) {
    rev[p.id] = p.price * p.mean_demand;
    tot += rev[p.id];
  }

  for (const p of Object.values(m.products)) {
    addNode({ id: p.id, kind: "product", label: p.name, daily_revenue: rev[p.id] });
  }
  addNode({ id: "REVENUE", kind: "revenue", label: "Revenue", daily_revenue: tot });

  for (const x of Object.values(m.materials)) {
    addEdge({ src: x.supplier, dst: x.id, kind: "supplies", weight: 1.0 });
  }
  for (const p of Object.values(m.products)) {
    for (const [mid, q] of Object.entries(m.bom[p.id] ?? {})) {
      addEdge({ src: mid, dst: p.id, kind: "bom", weight: 1.0, qty: q });
    }
    for (const [ws, h] of Object.entries(m.routing[p.id] ?? {})) {
      addEdge({ src: ws, dst: p.id, kind: "routing", weight: 1.0, hours: h });
    }
    addEdge({ src: p.id, dst: "REVENUE", kind: "revenue", weight: rev[p.id] / tot });
  }

  return { nodes, edges, adj, pred };
}

function topologicalSort(g: TwinGraph): string[] {
  const inDegree = new Map<string, number>();
  for (const id of g.nodes.keys()) {
    inDegree.set(id, (g.pred.get(id) ?? []).length);
  }
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const order: string[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    order.push(u);
    for (const e of g.adj.get(u) ?? []) {
      const nextDeg = (inDegree.get(e.dst) ?? 0) - 1;
      inDegree.set(e.dst, nextDeg);
      if (nextDeg === 0) queue.push(e.dst);
    }
  }
  return order;
}

export interface PropagationResult {
  severity: number;
  hops: number | null;
  kind: string;
}

export function propagate(
  g: TwinGraph,
  failures: Record<string, number>
): Record<string, PropagationResult> {
  const sev: Record<string, number> = {};
  const hop: Record<string, number | null> = {};
  for (const n of g.nodes.keys()) {
    sev[n] = 0.0;
    hop[n] = null;
  }
  for (const [n, v] of Object.entries(failures)) {
    sev[n] = v;
    hop[n] = 0;
  }

  for (const n of topologicalSort(g)) {
    const node = g.nodes.get(n)!;
    const predecessors = g.pred.get(n) ?? [];
    if (node.kind === "revenue") {
      let s = 0;
      let maxH: number | null = null;
      for (const e of predecessors) {
        s += sev[e.src] * e.weight;
        const h = hop[e.src];
        if (h !== null && (maxH === null || h > maxH)) maxH = h;
      }
      sev[n] = s;
      if (sev[n] > 0 && hop[n] === null && maxH !== null) {
        hop[n] = 1 + maxH;
      }
      continue;
    }
    if (n in failures) continue;
    if (predecessors.length > 0) {
      let bestS = -1;
      let bestH: number | null = null;
      for (const e of predecessors) {
        const s = sev[e.src] * e.weight;
        if (s > bestS) {
          bestS = s;
          bestH = hop[e.src];
        }
      }
      sev[n] = bestS;
      if (bestS > 0 && bestH !== null) {
        hop[n] = bestH + 1;
      }
    }
  }

  const out: Record<string, PropagationResult> = {};
  for (const [n, node] of g.nodes.entries()) {
    out[n] = { severity: sev[n], hops: hop[n], kind: node.kind };
  }
  return out;
}

function descendantsCount(g: TwinGraph, start: string): number {
  const visited = new Set<string>();
  const stack = [...(g.adj.get(start) ?? []).map((e) => e.dst)];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const e of g.adj.get(cur) ?? []) {
      stack.push(e.dst);
    }
  }
  return visited.size;
}

export interface CriticalityRow {
  node: string;
  kind: string;
  label: string;
  revenue_share_at_risk: number;
  recovery_days: number | null;
  daily_revenue_at_risk: number;
  products_hit: number;
  downstream_nodes: number;
}

export function criticalityTable(g: TwinGraph): CriticalityRow[] {
  const rows: CriticalityRow[] = [];
  const total = g.nodes.get("REVENUE")?.daily_revenue ?? 0;

  for (const [n, d] of g.nodes.entries()) {
    if (d.kind === "supplier" || d.kind === "material" || d.kind === "workstation") {
      const r = propagate(g, { [n]: 1.0 });
      const share = r["REVENUE"].severity;
      const productsHit = Object.values(r).filter(
        (v) => v.kind === "product" && v.severity > 0
      ).length;
      let sup: string | null = null;
      if (d.kind === "supplier") {
        sup = n;
      } else if (d.kind === "material") {
        const p = g.pred.get(n)?.[0]?.src;
        sup = p ?? null;
      }
      const rec = sup ? (g.nodes.get(sup)?.lt ?? null) : null;
      rows.push({
        node: n,
        kind: d.kind,
        label: d.label,
        revenue_share_at_risk: share,
        recovery_days: rec,
        daily_revenue_at_risk: share * total,
        products_hit: productsHit,
        downstream_nodes: descendantsCount(g, n),
      });
    }
  }

  return rows.sort((a, b) => {
    const revDiff = Math.round(b.daily_revenue_at_risk) - Math.round(a.daily_revenue_at_risk);
    if (revDiff !== 0) return revDiff;
    return (b.recovery_days ?? 0) - (a.recovery_days ?? 0);
  });
}
