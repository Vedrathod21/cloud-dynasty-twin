import { describe, expect, it } from "vitest";
import { createScenario, standardScenarios } from "../src/twin/scenario.js";
import { buildSeedModel } from "../src/twin/seedData.js";
import { simulate } from "../src/twin/sim.js";
import { pairedCompare, runMc } from "../src/twin/stats.js";

const M = buildSeedModel();
const SC = standardScenarios();

describe("Twin simulation engine", () => {
  it("computes exact BOM material daily demand explosion", () => {
    expect(M.materialDailyDemand("RM-STEEL")).toBeCloseTo(42 * 2 + 60 * 1, 6);
  });

  it("is strictly deterministic for identical seed and scenario", () => {
    const a = simulate(M, SC.S1, 5).kpi;
    const b = simulate(M, SC.S1, 5).kpi;
    expect(a).toEqual(b);
  });

  it("preserves identical pre-shock demand across scenarios (common random numbers)", () => {
    const a = simulate(M, SC.S0, 9).series.demand.slice(0, 30);
    const b = simulate(M, SC.S1, 9).series.demand.slice(0, 30);
    expect(a).toEqual(b);
  });

  it("never lets raw material inventory go negative and bounds fill rate in [0, 1]", () => {
    const r = simulate(M, SC.S6, 3);
    for (const row of r.series.inv_rm) {
      for (const v of row) {
        expect(v).toBeGreaterThanOrEqual(-1e-6);
      }
    }
    expect(r.kpi.fill_rate).toBeGreaterThanOrEqual(0);
    expect(r.kpi.fill_rate).toBeLessThanOrEqual(1 + 1e-9);
  });

  it("produces minimal output when demand is near zero", () => {
    const z = createScenario({
      id: "Z",
      name: "zero",
      demand_mult: 0.0001,
      demand_duration: 1_000_000,
      shock_day: 0,
    });
    const k = simulate(M, z, 1).kpi;
    expect(k.output_units).toBeLessThan(50);
    expect(k.revenue).toBeLessThan(1e5);
  });

  it("respects machine capacity and 15% labor overtime cap", () => {
    const r = simulate(M, SC.S3, 2);
    for (const row of r.series.util_mach) {
      for (const v of row) expect(v).toBeLessThanOrEqual(1.0 + 1e-9);
    }
    for (const row of r.series.util_lab) {
      for (const v of row) expect(v).toBeLessThanOrEqual(1.15 + 1e-9);
    }
  });

  it("shows monotonic service degradation as supplier lead time increases", () => {
    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const fills: number[] = [];
    for (const lt of [5, 8, 12]) {
      const s = createScenario({
        id: `LT-${lt}`,
        name: `lt-${lt}`,
        supplier_lt: { "SUP-APEX": lt },
      });
      fills.push(mean(runMc(M, s, 10, 1000, false).kpi.fill_rate));
    }
    expect(fills[0]).toBeGreaterThanOrEqual(fills[1]);
    expect(fills[1]).toBeGreaterThanOrEqual(fills[2]);
    expect(fills[0] - fills[2]).toBeGreaterThan(0.3);
  });

  it("demonstrates S2 mitigation recovers service compared to S1 shock", () => {
    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const s1 = mean(runMc(M, SC.S1, 10, 1000, false).kpi.fill_rate);
    const s2 = mean(runMc(M, SC.S2, 10, 1000, false).kpi.fill_rate);
    expect(s2).toBeGreaterThan(s1 + 0.3);
  });

  it("detects statistically significant paired shift", () => {
    const base = Array.from({ length: 40 }, (_, i) => 10 + ((i * 7) % 5) * 0.3);
    const shifted = base.map((v, i) => v + 1.0 + (i % 3) * 0.05);
    const cmp = pairedCompare(base, shifted);
    expect(cmp.p_t).toBeLessThan(1e-6);
    expect(cmp.delta).toBeGreaterThan(0.95);
    expect(cmp.delta).toBeLessThan(1.15);
  });
});
