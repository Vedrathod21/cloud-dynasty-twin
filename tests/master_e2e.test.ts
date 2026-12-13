import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../server.js";

async function startE2EServer(dbPath: string, overrides: Partial<NodeJS.ProcessEnv> = {}) {
  const instance = createApp({
    NODE_ENV: "test",
    TWIN_DB: dbPath,
    LOG_LEVEL: "silent",
    TWIN_API_KEYS: "",
    GEMINI_API_KEY: "",
    TWIN_RATE_LIMIT_MAX: "500",
    ...overrides,
  });

  const server = http.createServer(instance.app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      await instance.close();
    },
  };
}

describe("Cloud Dynasty Master End-to-End Verification", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it("verifies full lifecycle: SPA, bootstrap, persistent guest tokens, RBAC, simulations, analytics, AI, integrations, and audit", async () => {
    const tmpDb = `data/.tmp-master-e2e-${Date.now()}-${Math.random().toString(16).slice(2)}.db`;
    const absTmpDb = path.resolve(process.cwd(), tmpDb);
    cleanups.push(async () => {
      for (const suffix of ["", "-wal", "-shm"]) {
        if (fs.existsSync(absTmpDb + suffix)) {
          fs.unlinkSync(absTmpDb + suffix);
        }
      }
    });

    // ---- Phase 1: Boot server #1 on persistent temp SQLite DB ----------------
    const srv1 = await startE2EServer(tmpDb);

    // 1. Health, Ready & Branded SPA HTML shell
    const healthRes = await fetch(`${srv1.baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await healthRes.json()).status).toBe("ok");

    const readyRes = await fetch(`${srv1.baseUrl}/ready`);
    expect(readyRes.status).toBe(200);
    const readyBody = await readyRes.json();
    expect(readyBody.status).toBe("ready");
    expect(readyBody.db).toBe(true);
    expect(readyBody.version).toBe("1.4.0");

    const html = await (await fetch(`${srv1.baseUrl}/`)).text();
    expect(html).toContain("Cloud Dynasty");
    expect(html).toContain('<div id="root">');
    expect(html).toContain("Cormorant+Garamond");

    // 2. Unclaimed auth status -> Bootstrap admin key -> Conflict on 2nd bootstrap
    const st0 = await (await fetch(`${srv1.baseUrl}/api/v1/auth/status`)).json();
    expect(st0).toEqual({ configured: false, mode: "unclaimed", canBootstrap: true });

    const bootRes = await fetch(`${srv1.baseUrl}/api/v1/auth/bootstrap`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Master Admin" }),
    });
    expect(bootRes.status).toBe(201);
    const adminCred = await bootRes.json();
    expect(adminCred.role).toBe("admin");
    expect(adminCred.api_key).toMatch(/^cd_/);

    const st1 = await (await fetch(`${srv1.baseUrl}/api/v1/auth/status`)).json();
    expect(st1).toEqual({ configured: true, mode: "database", canBootstrap: false });

    const bootConflict = await fetch(`${srv1.baseUrl}/api/v1/auth/bootstrap`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Second Admin" }),
    });
    expect(bootConflict.status).toBe(409);

    const adminH = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminCred.api_key}`,
    };

    // Issue analyst & viewer keys
    const analystCred = await (
      await fetch(`${srv1.baseUrl}/api/v1/auth/keys`, {
        method: "POST",
        headers: adminH,
        body: JSON.stringify({ label: "Ops Analyst", role: "analyst" }),
      })
    ).json();
    const viewerCred = await (
      await fetch(`${srv1.baseUrl}/api/v1/auth/keys`, {
        method: "POST",
        headers: adminH,
        body: JSON.stringify({ label: "Audit Viewer", role: "viewer" }),
      })
    ).json();
    expect(analystCred.role).toBe("analyst");
    expect(viewerCred.role).toBe("viewer");

    const analystH = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${analystCred.api_key}`,
    };
    const viewerH = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${viewerCred.api_key}`,
    };

    // 3. Issue Sandbox Explorer guest token and verify persistence across server restart
    const guestCred = await (
      await fetch(`${srv1.baseUrl}/api/v1/auth/guest`, { method: "POST" })
    ).json();
    expect(guestCred.role).toBe("guest");
    expect(guestCred.token.startsWith("gst_")).toBe(true);

    // Close server #1 and start server #2 pointing at the SAME SQLite file
    await srv1.close();
    const srv2 = await startE2EServer(tmpDb);
    cleanups.push(srv2.close);

    const guestH = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${guestCred.token}`,
    };

    // Unauthenticated must still be 401
    expect((await fetch(`${srv2.baseUrl}/api/v1/scenarios`)).status).toBe(401);

    // Guest token from srv1 must STILL work on srv2 across every Sandbox Explorer route!
    const sandboxChecks = await Promise.all([
      fetch(`${srv2.baseUrl}/api/v1/scenarios`, { headers: guestH }),
      fetch(`${srv2.baseUrl}/api/v1/sandbox/run`, {
        method: "POST",
        headers: guestH,
        body: JSON.stringify({ scenario_id: "S1", runs: 4 }),
      }),
      fetch(`${srv2.baseUrl}/api/v1/graph`, { headers: guestH }),
      fetch(`${srv2.baseUrl}/api/v1/propagate`, {
        method: "POST",
        headers: guestH,
        body: JSON.stringify({ failures: { "SUP-APEX": 1.0 } }),
      }),
      fetch(`${srv2.baseUrl}/api/v1/recommendations`, { headers: guestH }),
      fetch(`${srv2.baseUrl}/api/v1/manufacturing/oee`, {
        method: "POST",
        headers: guestH,
        body: JSON.stringify({ scenario_id: "S1", runs: 4 }),
      }),
      fetch(`${srv2.baseUrl}/api/v1/supply-chain/suppliers`, { headers: guestH }),
      fetch(`${srv2.baseUrl}/api/v1/supply-chain/alternate-source`, {
        method: "POST",
        headers: guestH,
        body: JSON.stringify({ supplier_id: "SUP-APEX", alt_lt: 8, alt_price_mult: 1.1, runs: 4 }),
      }),
      fetch(`${srv2.baseUrl}/api/v1/risk/model`, { headers: guestH }),
      fetch(`${srv2.baseUrl}/api/v1/risk/predict`, {
        method: "POST",
        headers: guestH,
        body: JSON.stringify({ scenario_id: "S1" }),
      }),
      fetch(`${srv2.baseUrl}/api/v1/finance/cashflow`, {
        method: "POST",
        headers: guestH,
        body: JSON.stringify({ scenario_id: "S1", runs: 4 }),
      }),
      fetch(`${srv2.baseUrl}/api/v1/finance/roi`, {
        method: "POST",
        headers: guestH,
        body: JSON.stringify({
          baseline_scenario_id: "S1",
          proposed_scenario_id: "S2",
          runs: 4,
        }),
      }),
      fetch(`${srv2.baseUrl}/api/v1/optimize/product-mix`, {
        method: "POST",
        headers: guestH,
        body: JSON.stringify({ demand_mult: 1.2, overtime: true, attendance_delta: 0 }),
      }),
      fetch(`${srv2.baseUrl}/api/v1/optimize/safety-stock`, {
        method: "POST",
        headers: guestH,
        body: JSON.stringify({ scenario_id: "S1", target_fill: 0.97, runs: 4 }),
      }),
      fetch(`${srv2.baseUrl}/api/v1/scenarios/compare`, {
        method: "POST",
        headers: guestH,
        body: JSON.stringify({ scenario_ids: ["S0", "S1", "S2"], runs: 4 }),
      }),
      fetch(`${srv2.baseUrl}/api/v1/scenarios/sensitivity`, {
        method: "POST",
        headers: guestH,
        body: JSON.stringify({ scenario_id: "S0", runs: 2 }),
      }),
      fetch(`${srv2.baseUrl}/api/v1/ai/status`, { headers: guestH }),
      fetch(`${srv2.baseUrl}/api/v1/ai/insights`, { headers: guestH }),
      fetch(`${srv2.baseUrl}/api/v1/integrations/status`, { headers: guestH }),
      fetch(`${srv2.baseUrl}/api/v1/integrations/export?entity=suppliers&format=csv`, {
        headers: guestH,
      }),
    ]);
    for (const r of sandboxChecks) {
      expect(r.status).toBe(200);
    }

    // Guest must be blocked (403) from mutations, persistent /run, async jobs, AI Q&A, admin routes
    expect(
      (
        await fetch(`${srv2.baseUrl}/api/v1/run`, {
          method: "POST",
          headers: guestH,
          body: JSON.stringify({ scenario_id: "S1", runs: 4 }),
        })
      ).status
    ).toBe(403);
    expect(
      (
        await fetch(`${srv2.baseUrl}/api/v1/scenarios`, {
          method: "POST",
          headers: guestH,
          body: JSON.stringify({ id: "E2E-NO", name: "Denied" }),
        })
      ).status
    ).toBe(403);
    expect(
      (
        await fetch(`${srv2.baseUrl}/api/v1/ai/ask`, {
          method: "POST",
          headers: guestH,
          body: JSON.stringify({ question: "Why did fill drop?", scenario_id: "S1" }),
        })
      ).status
    ).toBe(403);
    expect((await fetch(`${srv2.baseUrl}/api/v1/audit`, { headers: guestH })).status).toBe(403);

    // ---- Phase 2: Analyst Workflows (Simulations, Scenario CRUD, Clone, Async Jobs, AI) ----
    // Viewer blocked from persistent /run
    expect(
      (
        await fetch(`${srv2.baseUrl}/api/v1/run`, {
          method: "POST",
          headers: viewerH,
          body: JSON.stringify({ scenario_id: "S1", runs: 4 }),
        })
      ).status
    ).toBe(403);

    // Analyst runs S1 shock & S2 mitigation and verifies simulation physics + persistence
    const s1Run = await (
      await fetch(`${srv2.baseUrl}/api/v1/run`, {
        method: "POST",
        headers: analystH,
        body: JSON.stringify({ scenario_id: "S1", runs: 6 }),
      })
    ).json();
    expect(s1Run.run_id).toBeGreaterThan(0);
    expect(s1Run.summary.fill_rate.mean).toBeLessThan(s1Run.baseline.fill_rate.mean);

    const s2Run = await (
      await fetch(`${srv2.baseUrl}/api/v1/run`, {
        method: "POST",
        headers: analystH,
        body: JSON.stringify({ scenario_id: "S2", runs: 6 }),
      })
    ).json();
    expect(s2Run.summary.fill_rate.mean).toBeGreaterThan(s1Run.summary.fill_rate.mean);

    // Create, clone, protect standard S0, and delete custom scenario
    const createdScen = await fetch(`${srv2.baseUrl}/api/v1/scenarios`, {
      method: "POST",
      headers: analystH,
      body: JSON.stringify({
        id: "E2E-Q4",
        name: "E2E Stress Case",
        demand_mult: 1.25,
        ss_mult: 1.4,
      }),
    });
    expect(createdScen.status).toBe(201);

    const clonedScen = await fetch(`${srv2.baseUrl}/api/v1/scenarios/E2E-Q4/clone`, {
      method: "POST",
      headers: analystH,
      body: JSON.stringify({ new_id: "E2E-Q4-C", new_name: "E2E Cloned" }),
    });
    expect(clonedScen.status).toBe(201);

    expect(
      (
        await fetch(`${srv2.baseUrl}/api/v1/scenarios/S0`, {
          method: "DELETE",
          headers: analystH,
        })
      ).status
    ).toBe(409);

    expect(
      (
        await fetch(`${srv2.baseUrl}/api/v1/scenarios/E2E-Q4-C`, {
          method: "DELETE",
          headers: analystH,
        })
      ).status
    ).toBe(200);

    // Async worker job enqueue + completion polling
    const jobCreate = await fetch(`${srv2.baseUrl}/api/v1/jobs`, {
      method: "POST",
      headers: analystH,
      body: JSON.stringify({
        kind: "run_mc",
        payload: { scenario_id: "S0", runs: 4 },
      }),
    });
    expect(jobCreate.status).toBe(202);
    const { job_id } = await jobCreate.json();

    let jobStatus = "queued";
    let jobResult: unknown = null;
    for (let i = 0; i < 40; i++) {
      const jr = await (
        await fetch(`${srv2.baseUrl}/api/v1/jobs/${job_id}`, { headers: viewerH })
      ).json();
      jobStatus = jr.status;
      jobResult = jr.result;
      if (jobStatus === "completed" || jobStatus === "failed") break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(jobStatus).toBe("completed");
    expect(jobResult).toBeTruthy();

    // Grounded AI Q&A returns clean 503 when GEMINI_API_KEY is unset
    const aiAsk = await fetch(`${srv2.baseUrl}/api/v1/ai/ask`, {
      method: "POST",
      headers: analystH,
      body: JSON.stringify({
        question: "Why does Apex Metals cause fill rate drops in S1?",
        scenario_id: "S1",
      }),
    });
    expect(aiAsk.status).toBe(503);
    expect((await aiAsk.json()).code).toBe("AI_NOT_CONFIGURED");

    // ---- Phase 3: Admin Governance, SSRF Defense, Key Revocation & Audit ----
    const exportedCsv = await (
      await fetch(`${srv2.baseUrl}/api/v1/integrations/export?entity=suppliers&format=csv`, {
        headers: adminH,
      })
    ).text();
    expect(exportedCsv).toContain("SUP-APEX");

    const csvImp = await fetch(`${srv2.baseUrl}/api/v1/integrations/import`, {
      method: "POST",
      headers: adminH,
      body: JSON.stringify({
        entity: "suppliers",
        csv: exportedCsv,
        dry_run: true,
      }),
    });
    expect(csvImp.status).toBe(200);
    expect((await csvImp.json()).processed).toBe(5);

    const ssrfBlock = await fetch(`${srv2.baseUrl}/api/v1/integrations/webhooks`, {
      method: "POST",
      headers: adminH,
      body: JSON.stringify({
        name: "Blocked Hook",
        url: "http://169.254.169.254/latest/meta-data",
        events: ["run.completed"],
      }),
    });
    expect(ssrfBlock.status).toBe(400);

    // Revoke viewer key and verify it immediately fails with 401
    const revokeRes = await fetch(`${srv2.baseUrl}/api/v1/auth/keys/${viewerCred.id}`, {
      method: "DELETE",
      headers: adminH,
    });
    expect(revokeRes.status).toBe(200);
    expect((await fetch(`${srv2.baseUrl}/api/v1/scenarios`, { headers: viewerH })).status).toBe(401);

    // Audit trail contains recorded actions
    const auditRows = await (
      await fetch(`${srv2.baseUrl}/api/v1/audit?limit=300`, { headers: adminH })
    ).json();
    const actions = new Set(auditRows.map((a: { action: string }) => a.action));
    expect(actions.has("BOOTSTRAP")).toBe(true);
    expect(actions.has("KEY_CREATED")).toBe(true);
    expect(actions.has("KEY_REVOKED")).toBe(true);
    expect(actions.has("RUN")).toBe(true);
    expect(actions.has("SCENARIO_SAVED")).toBe(true);
    expect(actions.has("JOB_ENQUEUED")).toBe(true);
    expect(actions.has("DENIED")).toBe(true);
  }, 25000);
});
