import http from "node:http";
import { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../server.js";
import {
  applyMasterDataImport,
  exportMasterData,
  parseCsvRecords,
} from "../src/integrations/csvPort.js";
import { pullErpNextCalibration } from "../src/integrations/erpnext.js";
import { parseAndValidateUrlSyntax } from "../src/integrations/urlGuard.js";
import { analyzeCashflow, evaluateMitigationRoi } from "../src/twin/finance.js";
import { assessManufacturing } from "../src/twin/manufacturing.js";
import { createScenario, standardScenarios } from "../src/twin/scenario.js";
import { buildSeedModel } from "../src/twin/seedData.js";
import { runSensitivityAnalysis } from "../src/twin/sensitivity.js";
import { simulate } from "../src/twin/sim.js";
import {
  assessSupplyChain,
  optimizeAlternateSource,
} from "../src/twin/supplyChain.js";

const M = buildSeedModel();
const SC = standardScenarios();

async function startTestServer(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  const instance = createApp({
    NODE_ENV: "test",
    TWIN_DB: ":memory:",
    LOG_LEVEL: "silent",
    TWIN_API_KEYS: "v-key:viewer,a-key:analyst,x-key:admin",
    ...overrides,
  });

  const server = http.createServer(instance.app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    instance,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      await instance.close();
    },
  };
}

describe("Milestone 3: Manufacturing OEE, Finance, Supply Chain, Sensitivity & Integrations", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it("models OEE, predictive maintenance improvements, and machine_down shocks", () => {
    const reactive = createScenario({
      id: "M-REACT",
      name: "Reactive Maintenance",
      maintenance_mode: "reactive",
      demand_mult: 1.35,
    });
    const predictive = createScenario({
      id: "M-PRED",
      name: "Predictive Maintenance",
      maintenance_mode: "predictive",
      demand_mult: 1.35,
    });
    const shocked = createScenario({
      id: "M-DOWN",
      name: "CNC Down 45%",
      machine_down: { "WS-CNC": 0.45 },
    });

    const rReact = simulate(M, reactive, 7);
    const rPred = simulate(M, predictive, 7);
    const rDown = simulate(M, shocked, 7);

    expect(rPred.kpi.availability).toBeGreaterThan(rReact.kpi.availability);
    expect(rPred.kpi.quality).toBeGreaterThan(rReact.kpi.quality);
    expect(rPred.kpi.downtime_hours).toBeLessThan(rReact.kpi.downtime_hours);
    expect(rPred.kpi.scrap_units).toBeLessThanOrEqual(rReact.kpi.scrap_units);
    expect(rPred.kpi.fill_rate).toBeGreaterThanOrEqual(rReact.kpi.fill_rate);
    expect(rDown.kpi["oee_WS-CNC"]).toBeLessThan(
      simulate(M, SC.S0, 7).kpi["oee_WS-CNC"]
    );

    const report = assessManufacturing(M, shocked, 4);
    expect(report.assets).toHaveLength(10); // 2 CNC + 6 ASSY + 2 TEST
    expect(report.pm_schedule).toHaveLength(3);
    expect(
      report.workstations.find((w) => w.workstation_id === "WS-CNC")
        ?.maintenance_priority
    ).toBe("urgent");
  });

  it("computes cash-flow projections and mitigation ROI/NPV accurately", () => {
    const cf = analyzeCashflow(M, SC.S0, { runs: 6, dso_days: 15, dpo_days: 15 });
    expect(cf.monthly_cashflow).toHaveLength(6);
    expect(cf.daily_net_cashflow).toHaveLength(180);
    expect(cf.totals.revenue).toBeGreaterThan(0);
    expect(cf.totals.days_inventory_outstanding).toBeGreaterThan(0);

    const roi = evaluateMitigationRoi(M, SC.S1, SC.S2, {
      runs: 6,
      implementation_capex: 40_000,
      monthly_opex: 1_500,
    });
    expect(roi.horizon_180d.delta_fill_rate_pts).toBeGreaterThan(20);
    expect(roi.horizon_180d.delta_profit).toBeGreaterThan(0);
    expect(roi.annualized.npv_3yr).toBeGreaterThan(0);
    expect(["highly_attractive", "positive"]).toContain(roi.verdict);
  });

  it("assesses supplier risk, multi-tier concentration, and alternate-source splits", () => {
    const scReport = assessSupplyChain(M);
    expect(scReport.suppliers).toHaveLength(5);
    expect(scReport.multi_tier_map.some((t) => t.tier2_id === "T2-SEMI-FAB")).toBe(
      true
    );
    expect(scReport.concentration_alerts.length).toBeGreaterThan(0);

    const alt = optimizeAlternateSource(M, "SUP-APEX", {
      shocked_lt: 14,
      alt_lt: 7,
      shares: [0, 0.25, 0.5],
      runs: 4,
      replan: false,
    });
    expect(alt.candidates).toHaveLength(3);
    expect(alt.recommended.alt_share).toBeGreaterThan(0);
    expect(alt.recommended.fill_rate).toBeGreaterThan(alt.candidates[0].fill_rate);
  });

  it("computes Tornado sensitivity rankings and optional 2D sensitivity matrix", () => {
    const sens = runSensitivityAnalysis(M, SC.S0, {
      runs: 3,
      grid: {
        x_param: "supplier_lt_apex",
        y_param: "ss_mult",
        x_values: [5, 12],
        y_values: [0.6, 1.4],
      },
    });
    expect(sens.tornado.length).toBe(6);
    expect(sens.tornado[0].profit_swing).toBeGreaterThanOrEqual(
      sens.tornado[1].profit_swing
    );
    expect(sens.grid_2d?.points).toHaveLength(4);
  });

  it("blocks SSRF private/loopback/metadata URLs and neutralizes CSV formula injection", () => {
    for (const bad of [
      "http://127.0.0.1:8080/hook",
      "http://localhost/admin",
      "http://169.254.169.254/latest/meta-data",
      "https://10.0.0.5/erp",
      "https://192.168.1.10/erp",
      "https://user:pass@example.com/hook",
      "file:///etc/passwd",
    ]) {
      expect(() => parseAndValidateUrlSyntax(bad)).toThrow();
    }

    const okUrl = parseAndValidateUrlSyntax("https://erp.example.com/api");
    expect(okUrl.hostname).toBe("erp.example.com");

    const modelCopy = buildSeedModel();
    modelCopy.suppliers["SUP-APEX"].name = "=CMD('calc')";
    const csvOut = exportMasterData(modelCopy, "suppliers", "csv");
    expect(typeof csvOut.body).toBe("string");
    expect(String(csvOut.body)).toContain("'=CMD('calc')");

    const parsed = parseCsvRecords(String(csvOut.body));
    expect(parsed).toHaveLength(5);

    const dry = applyMasterDataImport(modelCopy, {
      entity: "materials",
      rows: [
        {
          id: "RM-STEEL",
          name: "Steel housing blank",
          unit_cost: 95,
          supplier: "SUP-APEX",
          moq: 200,
          holding_rate: 0.22,
        },
      ],
      dry_run: true,
    });
    expect(dry.updated).toEqual(["RM-STEEL"]);
    expect(modelCopy.materials["RM-STEEL"].unit_cost).toBe(90);
  });

  it("calibrates model from mocked ERPNext REST payload without fabricating data", async () => {
    const modelCopy = buildSeedModel();
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      let data: unknown[] = [];
      if (url.includes("Item")) {
        data = [{ item_code: "RM-STEEL", valuation_rate: 102.5 }];
      } else if (url.includes("Purchase%20Order")) {
        data = [
          {
            supplier: "SUP-APEX",
            transaction_date: "2026-01-01",
            schedule_date: "2026-01-09",
          },
        ];
      }
      return new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const summary = await pullErpNextCalibration(
      {
        NODE_ENV: "test",
        PORT: 3000,
        HOST: "0.0.0.0",
        TWIN_DB: ":memory:",
        TWIN_API_KEYS: "",
        TWIN_MAX_RUNS: 100,
        TWIN_RATE_LIMIT_MAX: 60,
        TWIN_RATE_LIMIT_WINDOW_MS: 60000,
        LOG_LEVEL: "silent",
        CORS_ORIGINS: "",
        ERPNEXT_URL: "https://93.184.216.34",
        ERPNEXT_KEY: "test-key",
        ERPNEXT_SECRET: "test-sec",
        ALLOWED_INTEGRATION_HOSTS: "",
      },
      modelCopy,
      { dry_run: false, fetchImpl: mockFetch }
    );
    expect(summary.data_provenance).toBe("HISTORICAL_IMPORT");
    expect(summary.calibrations.length).toBeGreaterThanOrEqual(2);
    expect(modelCopy.materials["RM-STEEL"].unit_cost).toBe(102.5);
    expect(modelCopy.suppliers["SUP-APEX"].base_lt).toBe(8);
  });

  it("serves Milestone 3 API endpoints with RBAC, validation, and SSRF protection", async () => {
    const srv = await startTestServer();
    cleanups.push(srv.close);

    const viewerH = { "X-API-Key": "v-key" };
    const analystH = { "Content-Type": "application/json", "X-API-Key": "a-key" };
    const adminH = { "Content-Type": "application/json", "X-API-Key": "x-key" };

    const oeeRes = await fetch(`${srv.baseUrl}/api/v1/manufacturing/oee`, {
      headers: viewerH,
    });
    expect(oeeRes.status).toBe(200);
    const oeeJson = await oeeRes.json();
    expect(oeeJson.plant_oee.oee).toBeGreaterThan(0);

    const cfRes = await fetch(`${srv.baseUrl}/api/v1/finance/cashflow`, {
      method: "POST",
      headers: analystH,
      body: JSON.stringify({ scenario_id: "S0", runs: 4 }),
    });
    expect(cfRes.status).toBe(200);
    expect((await cfRes.json()).monthly_cashflow).toHaveLength(6);

    const roiRes = await fetch(`${srv.baseUrl}/api/v1/finance/roi`, {
      method: "POST",
      headers: analystH,
      body: JSON.stringify({
        baseline_scenario_id: "S1",
        proposed_scenario_id: "S2",
        runs: 4,
      }),
    });
    expect(roiRes.status).toBe(200);
    expect((await roiRes.json()).horizon_180d.delta_profit).toBeGreaterThan(0);

    const scRes = await fetch(`${srv.baseUrl}/api/v1/supply-chain/suppliers`, {
      headers: viewerH,
    });
    expect(scRes.status).toBe(200);
    expect((await scRes.json()).suppliers).toHaveLength(5);

    const sensRes = await fetch(`${srv.baseUrl}/api/v1/scenarios/sensitivity`, {
      method: "POST",
      headers: analystH,
      body: JSON.stringify({ scenario_id: "S0", runs: 2 }),
    });
    expect(sensRes.status).toBe(200);
    expect((await sensRes.json()).tornado).toHaveLength(6);

    // CSV export + dry-run import (admin only)
    const expRes = await fetch(
      `${srv.baseUrl}/api/v1/integrations/export?entity=materials&format=csv`,
      { headers: viewerH }
    );
    expect(expRes.status).toBe(200);
    expect(expRes.headers.get("content-type")).toContain("text/csv");

    const impForbidden = await fetch(`${srv.baseUrl}/api/v1/integrations/import`, {
      method: "POST",
      headers: analystH,
      body: JSON.stringify({ entity: "suppliers", rows: [] }),
    });
    expect(impForbidden.status).toBe(403);

    // ERPNext returns 503 cleanly when unconfigured
    const erpRes = await fetch(`${srv.baseUrl}/api/v1/integrations/erpnext/sync`, {
      method: "POST",
      headers: adminH,
      body: JSON.stringify({ dry_run: true }),
    });
    expect(erpRes.status).toBe(503);

    // Webhook blocks SSRF private URL
    const whSsrf = await fetch(`${srv.baseUrl}/api/v1/integrations/webhooks`, {
      method: "POST",
      headers: adminH,
      body: JSON.stringify({
        name: "Evil Hook",
        url: "http://169.254.169.254/latest/meta-data",
        events: ["run.completed"],
      }),
    });
    expect(whSsrf.status).toBe(400);
  });
});
