import http from "node:http";
import { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

describe("Vercel Serverless Adapter", () => {
  const prevVercel = process.env.VERCEL;
  const prevDb = process.env.TWIN_DB;
  const prevNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevDb === undefined) delete process.env.TWIN_DB;
    else process.env.TWIN_DB = prevDb;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  });

  it("serves /health, /ready, and /api/v1/* via Vercel rewrite __path query restoration", async () => {
    process.env.VERCEL = "1";
    delete process.env.TWIN_DB;
    process.env.NODE_ENV = "test";

    const { default: handler } = await import("../api/index.js");
    const server = http.createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const health = await fetch(`${baseUrl}/api/index?__path=/health`);
      expect(health.status).toBe(200);
      expect((await health.json()).status).toBe("ok");

      const ready = await fetch(`${baseUrl}/api/index?__path=/ready`);
      expect(ready.status).toBe(200);
      expect((await ready.json()).version).toBe("1.4.0");

      const guestRes = await fetch(`${baseUrl}/api/index?__path=/api/v1/auth/guest`, {
        method: "POST",
      });
      expect(guestRes.status).toBe(200);
      const guest = await guestRes.json();
      expect(guest.role).toBe("guest");

      const scenRes = await fetch(
        `${baseUrl}/api/index?__path=/api/v1/scenarios&limit=5`,
        { headers: { Authorization: `Bearer ${guest.token}` } }
      );
      expect(scenRes.status).toBe(200);
      const scens = await scenRes.json();
      expect(Array.isArray(scens)).toBe(true);
      expect(scens.length).toBeGreaterThanOrEqual(4);

      const sandboxRes = await fetch(`${baseUrl}/api/index?__path=/api/v1/sandbox/run`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${guest.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ scenario_id: "S1", runs: 4 }),
      });
      expect(sandboxRes.status).toBe(200);
      expect((await sandboxRes.json()).sandbox).toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });

  it("shares guest token verification across separate Vercel serverless container instances", async () => {
    process.env.VERCEL = "1";
    process.env.VERCEL_PROJECT_ID = "prj_test_cloud_dynasty";
    process.env.VERCEL_DEPLOYMENT_ID = "dpl_test_123";

    const { createApp } = await import("../server.js");
    const appA = createApp({ NODE_ENV: "test", TWIN_DB: ":memory:", LOG_LEVEL: "silent" });
    const appB = createApp({ NODE_ENV: "test", TWIN_DB: ":memory:", LOG_LEVEL: "silent" });

    const srvA = http.createServer(appA.app);
    const srvB = http.createServer(appB.app);
    await new Promise<void>((resolve) => srvA.listen(0, "127.0.0.1", resolve));
    await new Promise<void>((resolve) => srvB.listen(0, "127.0.0.1", resolve));
    const urlA = `http://127.0.0.1:${(srvA.address() as AddressInfo).port}`;
    const urlB = `http://127.0.0.1:${(srvB.address() as AddressInfo).port}`;

    try {
      const guestRes = await fetch(`${urlA}/api/v1/auth/guest`, { method: "POST" });
      expect(guestRes.status).toBe(200);
      const guest = await guestRes.json();

      // Token minted by Container A must be accepted by Container B with separate DB
      const [scenRes, recRes, runRes] = await Promise.all([
        fetch(`${urlB}/api/v1/scenarios`, {
          headers: { Authorization: `Bearer ${guest.token}` },
        }),
        fetch(`${urlB}/api/v1/recommendations`, {
          headers: { Authorization: `Bearer ${guest.token}` },
        }),
        fetch(`${urlB}/api/v1/sandbox/run`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${guest.token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ scenario_id: "S1", runs: 4 }),
        }),
      ]);

      expect(scenRes.status).toBe(200);
      expect(recRes.status).toBe(200);
      expect(runRes.status).toBe(200);
    } finally {
      delete process.env.VERCEL_PROJECT_ID;
      delete process.env.VERCEL_DEPLOYMENT_ID;
      await Promise.all([
        new Promise<void>((resolve) => srvA.close(() => resolve())),
        new Promise<void>((resolve) => srvB.close(() => resolve())),
        appA.close(),
        appB.close(),
      ]);
    }
  });
});
