import { describe, expect, it } from "vitest";
import { buildGraph, criticalityTable, propagate } from "../src/twin/graph.js";
import { recommend } from "../src/twin/recommend.js";
import { standardScenarios } from "../src/twin/scenario.js";
import { buildSeedModel } from "../src/twin/seedData.js";
import { runMc } from "../src/twin/stats.js";

const M = buildSeedModel();
const SC = standardScenarios();

describe("Dependency graph and recommendation engine", () => {
  it("propagates supplier failures downstream proportionally to revenue share", () => {
    const g = buildGraph(M);
    const full = propagate(g, { "SUP-APEX": 1.0 });
    expect(full["FG-PUMP"].severity).toBe(1);
    expect(full["FG-MOTOR"].severity).toBe(1);
    expect(full["FG-CTRL"].severity).toBe(0);
    expect(full["REVENUE"].severity).toBeGreaterThan(0);
    expect(full["REVENUE"].severity).toBeLessThan(1);

    const half = propagate(g, { "SUP-APEX": 0.5 });
    expect(half["REVENUE"].severity).toBeCloseTo(
      full["REVENUE"].severity / 2,
      6
    );
  });

  it("ranks critical nodes by daily revenue at risk", () => {
    const g = buildGraph(M);
    const crit = criticalityTable(g);
    expect(crit.length).toBe(16);
    expect(crit[0].daily_revenue_at_risk).toBeGreaterThan(0);
    expect(crit[0].revenue_share_at_risk).toBe(1);
  });

  it("generates evidence-backed recommendations across scenarios", () => {
    const res: Record<string, ReturnType<typeof runMc>> = {};
    for (const [k, s] of Object.entries(SC)) {
      res[k] = runMc(M, s, 8, 1000, false);
    }
    const recs = recommend(res, criticalityTable(buildGraph(M)));
    expect(recs.length).toBeGreaterThan(0);
    for (const r of recs) {
      expect(r.evidence.length).toBeGreaterThan(0);
      expect(r.action.length).toBeGreaterThan(0);
    }
    expect(recs.some((r) => r.title.includes("Lead-Time Shock"))).toBe(true);
  });
});
