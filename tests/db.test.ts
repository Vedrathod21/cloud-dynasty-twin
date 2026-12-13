import { describe, expect, it } from "vitest";
import { hashApiKey } from "../src/middleware/auth.js";
import { TwinDatabase } from "../src/twin/db.js";
import { standardScenarios } from "../src/twin/scenario.js";
import { buildSeedModel } from "../src/twin/seedData.js";

describe("SQLite database layer & migrations", () => {
  it("persists and reloads full TwinModel accurately", () => {
    const db = new TwinDatabase(":memory:");
    const m = buildSeedModel();
    db.saveModel(m);
    const loaded = db.loadModel();

    expect(loaded.bom).toEqual(m.bom);
    expect(loaded.routing).toEqual(m.routing);
    expect(loaded.products).toEqual(m.products);
    expect(loaded.workstations["WS-CNC"]).toEqual(m.workstations["WS-CNC"]);
    db.close();
  });

  it("enforces foreign key constraints on material -> supplier", () => {
    const db = new TwinDatabase(":memory:");
    expect(() =>
      db.db
        .prepare(
          "INSERT INTO material(id, name, unit_cost, supplier_id, moq, holding_rate) VALUES (?, ?, ?, ?, ?, ?)"
        )
        .run("X", "Invalid", 10, "NOPE", 1, 0.2)
    ).toThrow();
    db.close();
  });

  it("persists scenarios, simulation runs, KPIs, and audit logs", () => {
    const db = new TwinDatabase(":memory:");
    const scens = standardScenarios();
    db.saveScenario(scens.S0);
    const runId = db.recordSimulationRun(
      "S0",
      1000,
      { fill_rate: 0.998, profit: 6_000_000 },
      "test-actor"
    );
    expect(runId).toBeGreaterThan(0);

    const runs = db.listRecentRuns(10);
    expect(runs).toHaveLength(1);
    expect(runs[0].scenario_id).toBe("S0");
    expect(runs[0].kpis.fill_rate).toBeCloseTo(0.998, 5);

    db.audit("test-actor", "analyst", "RUN", "S0 n=10", "req-1");
    const audits = db.recentAudit(10);
    expect(audits).toHaveLength(1);
    expect(audits[0].request_id).toBe("req-1");
    db.close();
  });

  it("manages hashed API keys and revocation", () => {
    const db = new TwinDatabase(":memory:");
    const secret = "test-secret-token-123456";
    const hash = hashApiKey(secret);
    db.createApiKey({
      id: "key_1",
      label: "CI key",
      role: "analyst",
      key_hash: hash,
      key_prefix: "sha256:abcd",
      created_at: new Date().toISOString(),
    });
    expect(db.countActiveApiKeys()).toBe(1);
    expect(db.findActiveKeyByHash(hash)?.role).toBe("analyst");
    expect(db.revokeApiKey("key_1")).toBe(true);
    expect(db.countActiveApiKeys()).toBe(0);
    expect(db.findActiveKeyByHash(hash)).toBeNull();
    db.close();
  });
});
