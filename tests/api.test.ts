import http from "node:http";
import { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { AppInstance, createApp } from "../server.js";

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

describe("HTTP API, RBAC, versioning, validation, and rate limiting", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  it("exposes health and readiness endpoints with security headers", async () => {
    const srv = await startTestServer();
    cleanups.push(srv.close);

    const health = await fetch(`${srv.baseUrl}/health`);
    expect(health.status).toBe(200);
    expect(health.headers.get("x-content-type-options")).toBe("nosniff");
    expect(health.headers.get("x-request-id")).toBeTruthy();
    expect((await health.json()).status).toBe("ok");

    const ready = await fetch(`${srv.baseUrl}/ready`);
    expect(ready.status).toBe(200);
    const readyBody = await ready.json();
    expect(readyBody.status).toBe("ready");
    expect(readyBody.db).toBe(true);
  });

  it("enforces RBAC on both /api/v1/* and backward-compatible /api/* routes", async () => {
    const srv = await startTestServer();
    cleanups.push(srv.close);

    expect((await fetch(`${srv.baseUrl}/api/v1/scenarios`)).status).toBe(401);
    expect((await fetch(`${srv.baseUrl}/api/scenarios`)).status).toBe(401);

    const vRes = await fetch(`${srv.baseUrl}/api/v1/scenarios`, {
      headers: { "X-API-Key": "v-key" },
    });
    expect(vRes.status).toBe(200);
    expect(vRes.headers.get("x-api-version")).toBe("v1");
    expect((await vRes.json()).length).toBe(7);

    const vPostRun = await fetch(`${srv.baseUrl}/api/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": "v-key" },
      body: JSON.stringify({ scenario_id: "S1" }),
    });
    expect(vPostRun.status).toBe(403);

    const aAudit = await fetch(`${srv.baseUrl}/api/v1/audit`, {
      headers: { "X-API-Key": "a-key" },
    });
    expect(aAudit.status).toBe(403);

    const xAudit = await fetch(`${srv.baseUrl}/api/v1/audit`, {
      headers: { "X-API-Key": "x-key" },
    });
    expect(xAudit.status).toBe(200);
  });

  it("runs validated what-if simulations and rejects invalid inputs", async () => {
    const srv = await startTestServer();
    cleanups.push(srv.close);

    const headers = { "Content-Type": "application/json", "X-API-Key": "a-key" };

    const ok = await fetch(`${srv.baseUrl}/api/v1/run`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        runs: 6,
        scenario: { supplier_lt: { "SUP-APEX": 12 } },
      }),
    });
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.data_provenance).toBe("SIMULATED_SYNTHETIC");
    expect(body.summary.fill_rate.mean).toBeLessThan(body.baseline.fill_rate.mean);

    const runsList = await fetch(`${srv.baseUrl}/api/v1/runs`, {
      headers: { "X-API-Key": "v-key" },
    });
    expect(runsList.status).toBe(200);
    expect((await runsList.json()).length).toBe(1);

    const badField = await fetch(`${srv.baseUrl}/api/v1/run`, {
      method: "POST",
      headers,
      body: JSON.stringify({ scenario: { evil: 1 } }),
    });
    expect(badField.status).toBe(400);

    const badRange = await fetch(`${srv.baseUrl}/api/v1/run`, {
      method: "POST",
      headers,
      body: JSON.stringify({ scenario: { supplier_lt: { "SUP-APEX": 9999 } } }),
    });
    expect(badRange.status).toBe(400);

    const badEntity = await fetch(`${srv.baseUrl}/api/v1/run`, {
      method: "POST",
      headers,
      body: JSON.stringify({ scenario: { supplier_lt: { "SUP-UNKNOWN": 10 } } }),
    });
    expect(badEntity.status).toBe(400);

    const badProp = await fetch(`${srv.baseUrl}/api/v1/propagate`, {
      method: "POST",
      headers,
      body: JSON.stringify({ failures: { NOPE: 1 } }),
    });
    expect(badProp.status).toBe(400);
  });

  it("supports one-time bootstrap and admin key issuance/revocation when no env keys exist", async () => {
    const srv = await startTestServer({ TWIN_API_KEYS: "" });
    cleanups.push(srv.close);

    const statusBefore = await (await fetch(`${srv.baseUrl}/api/v1/auth/status`)).json();
    expect(statusBefore.configured).toBe(false);
    expect(statusBefore.mode).toBe("unclaimed");

    const boot = await fetch(`${srv.baseUrl}/api/v1/auth/bootstrap`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Root Admin" }),
    });
    expect(boot.status).toBe(201);
    const bootJson = await boot.json();
    expect(bootJson.api_key).toBeTruthy();

    // Second bootstrap must be blocked
    const boot2 = await fetch(`${srv.baseUrl}/api/v1/auth/bootstrap`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Attacker" }),
    });
    expect(boot2.status).toBe(409);

    // Issued admin key works
    const issued = await fetch(`${srv.baseUrl}/api/v1/auth/keys`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": bootJson.api_key,
      },
      body: JSON.stringify({ label: "Analyst 1", role: "analyst" }),
    });
    expect(issued.status).toBe(201);
    const analystKey = await issued.json();

    const runRes = await fetch(`${srv.baseUrl}/api/v1/scenarios`, {
      headers: { "X-API-Key": analystKey.api_key },
    });
    expect(runRes.status).toBe(200);

    // Revoke analyst key
    const delRes = await fetch(`${srv.baseUrl}/api/v1/auth/keys/${analystKey.id}`, {
      method: "DELETE",
      headers: { "X-API-Key": bootJson.api_key },
    });
    expect(delRes.status).toBe(200);

    const revokedAttempt = await fetch(`${srv.baseUrl}/api/v1/scenarios`, {
      headers: { "X-API-Key": analystKey.api_key },
    });
    expect(revokedAttempt.status).toBe(401);
  });

  it("enforces rate limiting on simulation endpoint", async () => {
    const srv = await startTestServer({ TWIN_RATE_LIMIT_MAX: "2" });
    cleanups.push(srv.close);

    const headers = { "Content-Type": "application/json", "X-API-Key": "a-key" };
    const payload = JSON.stringify({ runs: 2, scenario_id: "S0" });

    expect((await fetch(`${srv.baseUrl}/api/v1/run`, { method: "POST", headers, body: payload })).status).toBe(200);
    expect((await fetch(`${srv.baseUrl}/api/v1/run`, { method: "POST", headers, body: payload })).status).toBe(200);
    const third = await fetch(`${srv.baseUrl}/api/v1/run`, { method: "POST", headers, body: payload });
    expect(third.status).toBe(429);
    expect(third.headers.get("retry-after")).toBeTruthy();
  });

  it("supports scenario CRUD, cloning, comparison, and standard scenario protection", async () => {
    const srv = await startTestServer();
    cleanups.push(srv.close);
    const headers = { "Content-Type": "application/json", "X-API-Key": "a-key" };

    // Cannot overwrite or delete standard S1
    const overwriteStd = await fetch(`${srv.baseUrl}/api/v1/scenarios`, {
      method: "POST",
      headers,
      body: JSON.stringify({ id: "S1", name: "Hacked" }),
    });
    expect(overwriteStd.status).toBe(409);

    const deleteStd = await fetch(`${srv.baseUrl}/api/v1/scenarios/S1`, {
      method: "DELETE",
      headers,
    });
    expect(deleteStd.status).toBe(409);

    // Clone S1 -> CUSTOM-1
    const cloneRes = await fetch(`${srv.baseUrl}/api/v1/scenarios/S1/clone`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        new_id: "CUSTOM-1",
        new_name: "Apex +10d + SSx1.3",
        overrides: { ss_mult: 1.3, replan: true },
      }),
    });
    expect(cloneRes.status).toBe(201);
    const cloned = await cloneRes.json();
    expect(cloned.ss_mult).toBe(1.3);
    expect(cloned.replan).toBe(true);

    // Compare S0, S1, CUSTOM-1
    const cmpRes = await fetch(`${srv.baseUrl}/api/v1/scenarios/compare`, {
      method: "POST",
      headers,
      body: JSON.stringify({ scenario_ids: ["S0", "S1", "CUSTOM-1"], runs: 6 }),
    });
    expect(cmpRes.status).toBe(200);
    const cmp = await cmpRes.json();
    expect(cmp.scenarios).toHaveLength(3);

    // Delete custom scenario
    const delCustom = await fetch(`${srv.baseUrl}/api/v1/scenarios/CUSTOM-1`, {
      method: "DELETE",
      headers,
    });
    expect(delCustom.status).toBe(200);
  });

  it("exposes LP product mix, safety-stock frontier, ML risk predictor, and async worker jobs", async () => {
    const srv = await startTestServer();
    cleanups.push(srv.close);
    const analystHeaders = { "Content-Type": "application/json", "X-API-Key": "a-key" };
    const viewerHeaders = { "X-API-Key": "v-key" };

    // LP product mix
    const lpRes = await fetch(`${srv.baseUrl}/api/v1/optimize/product-mix`, {
      method: "POST",
      headers: analystHeaders,
      body: JSON.stringify({ demand_mult: 1.6 }),
    });
    expect(lpRes.status).toBe(200);
    const lp = await lpRes.json();
    expect(lp.status).toBe("optimal");
    expect(lp.breakeven_demand_mult).toBeGreaterThan(1.0);
    expect(lp.constraints.some((c: { binding: boolean }) => c.binding)).toBe(true);

    // Safety-stock frontier
    const ssRes = await fetch(`${srv.baseUrl}/api/v1/optimize/safety-stock`, {
      method: "POST",
      headers: analystHeaders,
      body: JSON.stringify({ scenario_id: "S1", mults: [0.5, 1.0, 1.5], runs: 4 }),
    });
    expect(ssRes.status).toBe(200);
    const ss = await ssRes.json();
    expect(ss.frontier).toHaveLength(3);
    expect(ss.recommended_policy).toBeTruthy();

    // ML risk model + prediction
    const modelRes = await fetch(`${srv.baseUrl}/api/v1/risk/model`, { headers: viewerHeaders });
    expect(modelRes.status).toBe(200);
    const modelJson = await modelRes.json();
    expect(modelJson.auc).toBeGreaterThan(0.75);

    const predRes = await fetch(`${srv.baseUrl}/api/v1/risk/predict`, {
      method: "POST",
      headers: analystHeaders,
      body: JSON.stringify({ scenario_id: "S1" }),
    });
    expect(predRes.status).toBe(200);
    const predJson = await predRes.json();
    expect(predJson.materials).toHaveLength(8);

    // Cache hit on repeat run
    const r1 = await (await fetch(`${srv.baseUrl}/api/v1/run`, {
      method: "POST",
      headers: analystHeaders,
      body: JSON.stringify({ scenario_id: "S1", runs: 4 }),
    })).json();
    expect(r1.cached).toBe(false);
    const r2 = await (await fetch(`${srv.baseUrl}/api/v1/run`, {
      method: "POST",
      headers: analystHeaders,
      body: JSON.stringify({ scenario_id: "S1", runs: 4 }),
    })).json();
    expect(r2.cached).toBe(true);

    // Async worker job submission + polling
    const jobCreate = await fetch(`${srv.baseUrl}/api/v1/jobs`, {
      method: "POST",
      headers: analystHeaders,
      body: JSON.stringify({
        kind: "lead_time_sweep",
        payload: { supplier_id: "SUP-APEX", lead_times: [5, 12], runs: 4 },
      }),
    });
    expect(jobCreate.status).toBe(202);
    const { job_id } = await jobCreate.json();

    let jobData: { status: string; result?: { sweep?: unknown[] } } = { status: "queued" };
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const poll = await fetch(`${srv.baseUrl}/api/v1/jobs/${job_id}`, { headers: viewerHeaders });
      jobData = await poll.json();
      if (jobData.status === "completed" || jobData.status === "failed") break;
    }
    expect(jobData.status).toBe("completed");
    expect(jobData.result?.sweep).toHaveLength(2);
  });
});
