import http from "node:http";
import { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../server.js";

async function startTestServer(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  const instance = createApp({
    NODE_ENV: "test",
    TWIN_DB: ":memory:",
    LOG_LEVEL: "silent",
    TWIN_API_KEYS: "v-key:viewer,a-key:analyst,x-key:admin",
    GEMINI_API_KEY: "",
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

describe("Milestone 4: Explainable AI Insights, Grounded Assistant & SPA Entrypoint", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it("reports v1.4.0 readiness and serves the React SPA HTML shell at root", async () => {
    const srv = await startTestServer();
    cleanups.push(srv.close);

    const ready = await fetch(`${srv.baseUrl}/ready`);
    expect(ready.status).toBe(200);
    const readyBody = await ready.json();
    expect(readyBody.version).toBe("1.4.0");

    const root = await fetch(`${srv.baseUrl}/`);
    expect(root.status).toBe(200);
    const html = await root.text();
    expect(html).toContain("Cloud Dynasty");
    expect(html).toContain('<div id="root">');
  });

  it("exposes grounded explainable insights and operational anomalies via /api/v1/ai/insights", async () => {
    const srv = await startTestServer();
    cleanups.push(srv.close);

    const unauth = await fetch(`${srv.baseUrl}/api/v1/ai/insights`);
    expect(unauth.status).toBe(401);

    const res = await fetch(`${srv.baseUrl}/api/v1/ai/insights`, {
      headers: { "X-API-Key": "v-key" },
    });
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.data_provenance).toBe("SIMULATED_SYNTHETIC");
    expect(body.anomalies.length).toBeGreaterThanOrEqual(2);
    expect(body.insights.length).toBeGreaterThanOrEqual(4);

    for (const ins of body.insights) {
      expect(ins.supporting_data.length).toBeGreaterThanOrEqual(2);
      expect(typeof ins.reasoning).toBe("string");
      expect(ins.reasoning.length).toBeGreaterThan(20);
      expect(typeof ins.confidence).toBe("string");
      expect(typeof ins.expected_impact).toBe("string");
      expect(typeof ins.recommended_action).toBe("string");
      expect(typeof ins.potential_risks).toBe("string");
    }
  });

  it("enforces RBAC and returns 503 AI_NOT_CONFIGURED when GEMINI_API_KEY is unset without fabricating responses", async () => {
    const srv = await startTestServer({ GEMINI_API_KEY: "" });
    cleanups.push(srv.close);

    const statusRes = await fetch(`${srv.baseUrl}/api/v1/ai/status`, {
      headers: { "X-API-Key": "v-key" },
    });
    expect(statusRes.status).toBe(200);
    const statusBody = await statusRes.json();
    expect(statusBody.gemini_configured).toBe(false);
    expect(statusBody.model).toBe("gemini-4-hydrogen");

    const viewerAsk = await fetch(`${srv.baseUrl}/api/v1/ai/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": "v-key" },
      body: JSON.stringify({
        question: "Why does S1 drop fill rate?",
        scenario_id: "S1",
      }),
    });
    expect(viewerAsk.status).toBe(403);

    const badReq = await fetch(`${srv.baseUrl}/api/v1/ai/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": "a-key" },
      body: JSON.stringify({ question: "hi" }),
    });
    expect(badReq.status).toBe(400);

    const unconfiguredAsk = await fetch(`${srv.baseUrl}/api/v1/ai/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": "a-key" },
      body: JSON.stringify({
        question: "Why does Apex Metals cause fill rate drops in S1?",
        scenario_id: "S1",
      }),
    });
    expect(unconfiguredAsk.status).toBe(503);
    const errBody = await unconfiguredAsk.json();
    expect(errBody.code).toBe("AI_NOT_CONFIGURED");
  });

  it("issues signed guest explorer tokens for read/sandbox access while blocking mutations, AI Q&A, and admin routes", async () => {
    const srv = await startTestServer();
    cleanups.push(srv.close);

    const guestRes = await fetch(`${srv.baseUrl}/api/v1/auth/guest`, {
      method: "POST",
    });
    expect(guestRes.status).toBe(200);
    const guest = await guestRes.json();
    expect(guest.role).toBe("guest");
    expect(guest.token.startsWith("gst_")).toBe(true);

    const headers = {
      Authorization: `Bearer ${guest.token}`,
      "Content-Type": "application/json",
    };

    const scenRes = await fetch(`${srv.baseUrl}/api/v1/scenarios`, { headers });
    expect(scenRes.status).toBe(200);

    const sandboxRes = await fetch(`${srv.baseUrl}/api/v1/sandbox/run`, {
      method: "POST",
      headers,
      body: JSON.stringify({ scenario_id: "S1", runs: 4 }),
    });
    expect(sandboxRes.status).toBe(200);
    const sandboxBody = await sandboxRes.json();
    expect(sandboxBody.run_id).toBe(0);
    expect(sandboxBody.sandbox).toBe(true);

    // Guest must be blocked from persistent /run, writes, async jobs, AI Q&A, and admin routes
    const persistentRun = await fetch(`${srv.baseUrl}/api/v1/run`, {
      method: "POST",
      headers,
      body: JSON.stringify({ scenario_id: "S1", runs: 4 }),
    });
    expect(persistentRun.status).toBe(403);

    const createScen = await fetch(`${srv.baseUrl}/api/v1/scenarios`, {
      method: "POST",
      headers,
      body: JSON.stringify({ id: "G1", name: "Guest Custom" }),
    });
    expect(createScen.status).toBe(403);

    const askAi = await fetch(`${srv.baseUrl}/api/v1/ai/ask`, {
      method: "POST",
      headers,
      body: JSON.stringify({ question: "Why did fill drop?", scenario_id: "S1" }),
    });
    expect(askAi.status).toBe(403);

    const auditRes = await fetch(`${srv.baseUrl}/api/v1/audit`, { headers });
    expect(auditRes.status).toBe(403);
  });
});
