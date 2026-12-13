import { TwinGraph, buildGraph, criticalityTable } from "./graph.js";
import { TwinModel } from "./model.js";
import { createScenario } from "./scenario.js";
import { runMc } from "./stats.js";

export interface SupplierRiskScore {
  supplier_id: string;
  name: string;
  base_lt: number;
  lt_cv: number;
  fill_reliability: number;
  materials_count: number;
  materials: string[];
  daily_spend: number;
  revenue_share_at_risk: number;
  daily_revenue_at_risk: number;
  products_impacted: number;
  risk_score: number;
  risk_tier: "low" | "moderate" | "high" | "critical";
  mitigation_priority: string;
}

export interface MultiTierLink {
  tier2_id: string;
  tier2_name: string;
  commodity_group: string;
  tier1_suppliers: string[];
  materials: string[];
  products: string[];
  concentration_risk: "low" | "moderate" | "high";
}

export interface SupplyChainAssessment {
  data_provenance: "SIMULATED_SYNTHETIC";
  suppliers: SupplierRiskScore[];
  multi_tier_map: MultiTierLink[];
  concentration_alerts: string[];
}

export interface AltSourceCandidate {
  alt_share: number;
  fill_rate: number;
  profit: number;
  working_capital: number;
  material_blocked_days: number;
}

export interface AltSourceOptimizationResult {
  data_provenance: "SIMULATED_SYNTHETIC";
  supplier_id: string;
  supplier_name: string;
  shocked_lt: number;
  alt_lt: number;
  alt_price_mult: number;
  runs: number;
  candidates: AltSourceCandidate[];
  recommended: AltSourceCandidate;
}

function classifyTier2(materialId: string, materialName: string): {
  id: string;
  name: string;
  group: string;
} {
  const key = `${materialId} ${materialName}`.toLowerCase();
  if (key.includes("steel") || key.includes("cast") || key.includes("metal")) {
    return {
      id: "T2-FERROUS",
      name: "Specialty Steel & Foundry",
      group: "Ferrous Metals",
    };
  }
  if (key.includes("magnet")) {
    return {
      id: "T2-RARE-EARTH",
      name: "Rare-Earth Sintering",
      group: "Magnetics",
    };
  }
  if (key.includes("copper") || key.includes("wire")) {
    return {
      id: "T2-COPPER-REF",
      name: "Copper Rod & Enamel",
      group: "Conductors",
    };
  }
  if (key.includes("pcb") || key.includes("mcu") || key.includes("micro")) {
    return {
      id: "T2-SEMI-FAB",
      name: "Semiconductor & Fabless IC",
      group: "Electronics",
    };
  }
  return {
    id: "T2-POLYMER",
    name: "Industrial Elastomers & Pulp",
    group: "Seals & Packaging",
  };
}

export function assessSupplyChain(
  model: TwinModel,
  existingGraph?: TwinGraph
): SupplyChainAssessment {
  const g = existingGraph ?? buildGraph(model);
  const crit = criticalityTable(g);
  const critByNode = new Map(crit.map((r) => [r.node, r]));

  const suppliers: SupplierRiskScore[] = Object.values(model.suppliers).map((s) => {
    const mats = Object.values(model.materials).filter((m) => m.supplier === s.id);
    const dailySpend = mats.reduce(
      (acc, m) => acc + model.materialDailyDemand(m.id) * m.unit_cost,
      0
    );
    const c = critByNode.get(s.id);
    const revShare = c?.revenue_share_at_risk ?? 0;
    const revAtRisk = c?.daily_revenue_at_risk ?? 0;
    const productsHit = c?.products_hit ?? 0;

    // Composite 0-100 risk index grounded in lead-time exposure, variability, fill deficit, and revenue concentration
    const ltFactor = Math.min(30, (s.base_lt / 20) * 30);
    const cvFactor = Math.min(20, (s.lt_cv / 0.5) * 20);
    const revFactor = revShare * 35;
    const fillPenalty = Math.min(15, Math.max(0, (1 - s.fill) * 300));
    const score = Math.round(Math.min(100, ltFactor + cvFactor + revFactor + fillPenalty));

    const tier: SupplierRiskScore["risk_tier"] =
      score >= 65
        ? "critical"
        : score >= 45
          ? "high"
          : score >= 25
            ? "moderate"
            : "low";

    let mitigation = "Maintain routine scorecard tracking and safety stock.";
    if (tier === "critical" || tier === "high") {
      mitigation = `Qualify secondary supplier for ${mats.map((m) => m.id).join(", ")} and align reorder point to ${s.base_lt}d lead time.`;
    } else if (s.lt_cv >= 0.25) {
      mitigation = "Buffer lead-time volatility with adaptive safety stock.";
    }

    return {
      supplier_id: s.id,
      name: s.name,
      base_lt: s.base_lt,
      lt_cv: s.lt_cv,
      fill_reliability: s.fill,
      materials_count: mats.length,
      materials: mats.map((m) => m.id),
      daily_spend: dailySpend,
      revenue_share_at_risk: revShare,
      daily_revenue_at_risk: revAtRisk,
      products_impacted: productsHit,
      risk_score: score,
      risk_tier: tier,
      mitigation_priority: mitigation,
    };
  });

  suppliers.sort((a, b) => b.risk_score - a.risk_score);

  const tier2Map = new Map<
    string,
    {
      name: string;
      group: string;
      sups: Set<string>;
      mats: Set<string>;
      prods: Set<string>;
    }
  >();

  for (const mat of Object.values(model.materials)) {
    const t2 = classifyTier2(mat.id, mat.name);
    if (!tier2Map.has(t2.id)) {
      tier2Map.set(t2.id, {
        name: t2.name,
        group: t2.group,
        sups: new Set(),
        mats: new Set(),
        prods: new Set(),
      });
    }
    const bucket = tier2Map.get(t2.id)!;
    bucket.sups.add(mat.supplier);
    bucket.mats.add(mat.id);
    for (const [pid, bomMap] of Object.entries(model.bom)) {
      if ((bomMap[mat.id] ?? 0) > 0) bucket.prods.add(pid);
    }
  }

  const multiTier: MultiTierLink[] = Array.from(tier2Map.entries()).map(
    ([id, b]) => {
      const conc: MultiTierLink["concentration_risk"] =
        b.prods.size >= 2 && b.sups.size === 1
          ? "high"
          : b.prods.size >= 2 || b.mats.size >= 2
            ? "moderate"
            : "low";
      return {
        tier2_id: id,
        tier2_name: b.name,
        commodity_group: b.group,
        tier1_suppliers: Array.from(b.sups),
        materials: Array.from(b.mats),
        products: Array.from(b.prods),
        concentration_risk: conc,
      };
    }
  );

  const alerts: string[] = [];
  for (const link of multiTier) {
    if (link.concentration_risk === "high") {
      alerts.push(
        `${link.tier2_name} (${link.tier2_id}) concentrates ${link.materials.join(" + ")} through single Tier-1 supplier ${link.tier1_suppliers.join(", ")} affecting ${link.products.length} finished products.`
      );
    }
  }
  for (const sup of suppliers.slice(0, 2)) {
    if (sup.revenue_share_at_risk >= 0.5) {
      alerts.push(
        `${sup.name} (${sup.supplier_id}) puts ${Math.round(sup.revenue_share_at_risk * 100)}% of daily revenue at risk ($${Math.round(sup.daily_revenue_at_risk).toLocaleString("en-US")}/day).`
      );
    }
  }

  return {
    data_provenance: "SIMULATED_SYNTHETIC",
    suppliers,
    multi_tier_map: multiTier,
    concentration_alerts: alerts,
  };
}

export function optimizeAlternateSource(
  model: TwinModel,
  supplierId: string,
  options: {
    shocked_lt?: number;
    alt_lt?: number;
    alt_price_mult?: number;
    shares?: number[];
    runs?: number;
    replan?: boolean;
  } = {}
): AltSourceOptimizationResult {
  const sup = model.suppliers[supplierId];
  if (!sup) throw new Error(`Unknown supplier: ${supplierId}`);

  const shockedLt = options.shocked_lt ?? Math.max(sup.base_lt * 2, sup.base_lt + 5);
  const altLt = options.alt_lt ?? Math.max(3, Math.round(sup.base_lt * 1.25));
  const altPriceMult = options.alt_price_mult ?? 1.1;
  const shares = options.shares ?? [0, 0.1, 0.2, 0.25, 0.35, 0.5];
  const runs = options.runs ?? 12;
  const replan = options.replan ?? false;

  const mean = (arr: number[]) =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;

  const candidates: AltSourceCandidate[] = shares.map((share) => {
    const sc = createScenario({
      id: `ALT-${supplierId}-${Math.round(share * 100)}`,
      name: `Alt split ${Math.round(share * 100)}%`,
      supplier_lt: { [supplierId]: shockedLt },
      supplier_lt_cv: { [supplierId]: Math.max(0.2, sup.lt_cv) },
      replan,
      ss_mult: 1.1,
      alt_source: share > 0 ? { [supplierId]: [share, altLt, altPriceMult] } : {},
    });
    const mc = runMc(model, sc, runs, 1000, false);
    return {
      alt_share: share,
      fill_rate: mean(mc.kpi.fill_rate),
      profit: mean(mc.kpi.profit),
      working_capital: mean(mc.kpi.working_capital),
      material_blocked_days: mean(mc.kpi.material_blocked_days),
    };
  });

  // Choose candidate with highest profit among policies achieving >= 97% fill (or highest fill rate otherwise)
  const highFill = candidates.filter((c) => c.fill_rate >= 0.97);
  const pool = highFill.length > 0 ? highFill : candidates;
  const recommended = pool.reduce((best, cur) => {
    if (highFill.length > 0) {
      return cur.profit > best.profit ? cur : best;
    }
    return cur.fill_rate > best.fill_rate ? cur : best;
  });

  return {
    data_provenance: "SIMULATED_SYNTHETIC",
    supplier_id: supplierId,
    supplier_name: sup.name,
    shocked_lt: shockedLt,
    alt_lt: altLt,
    alt_price_mult: altPriceMult,
    runs,
    candidates,
    recommended,
  };
}
