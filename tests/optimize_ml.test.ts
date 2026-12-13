import { describe, expect, it } from "vitest";
import { riskReport, trainPredictor } from "../src/twin/bottleneck.js";
import { LruCache, cacheHash } from "../src/twin/cache.js";
import {
  findBreakevenMultiplier,
  pickPolicy,
  productMixLp,
  safetyStockFrontier,
} from "../src/twin/optimize.js";
import { standardScenarios } from "../src/twin/scenario.js";
import { buildSeedModel } from "../src/twin/seedData.js";

const M = buildSeedModel();
const SC = standardScenarios();

describe("LP Optimizer & Safety-Stock Frontier", () => {
  it("finds feasible optimal plan at 1.0x demand and binding constraints at 1.6x demand", () => {
    const base = productMixLp(M, 1.0);
    expect(base.status).toBe("optimal");
    for (const v of Object.values(base.unmet_units)) {
      expect(v).toBeLessThan(1e-6);
    }

    const hi = productMixLp(M, 1.6);
    expect(hi.status).toBe("optimal");
    expect(
      hi.constraints.some((c) => c.binding && c.shadow_price > 0)
    ).toBe(true);
    const totalUnmet = Object.values(hi.unmet_units).reduce((a, b) => a + b, 0);
    expect(totalUnmet).toBeGreaterThan(0);

    const be = findBreakevenMultiplier(M);
    expect(be).not.toBeNull();
    expect(be!).toBeGreaterThan(1.0);
    expect(be!).toBeLessThan(1.5);
  });

  it("picks the highest-profit policy meeting target service level", () => {
    const rows = [
      { ss_mult: 0.5, fill_rate: 0.9, profit: 10, working_capital: 400, holding: 50, penalty: 20 },
      { ss_mult: 1.0, fill_rate: 0.98, profit: 8, working_capital: 500, holding: 60, penalty: 2 },
      { ss_mult: 2.0, fill_rate: 0.99, profit: 5, working_capital: 650, holding: 80, penalty: 1 },
    ];
    expect(pickPolicy(rows, 0.97).ss_mult).toBe(1.0);
  });

  it("computes safety-stock frontier across multipliers", () => {
    const frontier = safetyStockFrontier(M, SC.S1, [0.25, 1.0, 2.0], 5);
    expect(frontier).toHaveLength(3);
    expect(frontier[2].fill_rate).toBeGreaterThanOrEqual(frontier[0].fill_rate);
    expect(frontier[2].working_capital).toBeGreaterThan(frontier[0].working_capital);
  });
});

describe("ML 7-day Stock-Out Risk Predictor & Cache", () => {
  it("trains gradient-boosted model outperforming naive cover rule on held-out runs", () => {
    const { clf, metrics } = trainPredictor(M, 45);
    expect(metrics.rows_train).toBeGreaterThan(1000);
    expect(metrics.rows_test).toBeGreaterThan(500);
    expect(metrics.auc).toBeGreaterThan(0.78);
    expect(metrics.auc).toBeGreaterThan(metrics.rule_baseline_auc);
    expect(Object.keys(metrics.importance)).toHaveLength(9);

    const rep = riskReport(M, SC.S1, clf);
    expect(rep.length).toBe(8);
    expect(["RM-STEEL", "RM-CAST"]).toContain(rep[0].material);
    expect(rep[0].max_risk).toBeGreaterThan(0.4);
  });

  it("evicts least-recently-used entries and produces canonical hashes", () => {
    expect(cacheHash({ b: 2, a: 1 })).toBe(cacheHash({ a: 1, b: 2 }));
    const c = new LruCache<number>(2);
    c.set("a", 1);
    c.set("b", 2);
    expect(c.get("a")).toBe(1);
    c.set("c", 3); // evicts "b"
    expect(c.get("b")).toBeUndefined();
    expect(c.get("a")).toBe(1);
    expect(c.get("c")).toBe(3);
  });
});
