import crypto from "node:crypto";
import { Router } from "express";
import { AppConfig } from "../config.js";
import {
  applyMasterDataImport,
  exportMasterData,
} from "../integrations/csvPort.js";
import {
  getErpNextStatus,
  pullErpNextCalibration,
} from "../integrations/erpnext.js";
import { WebhookService } from "../integrations/webhooks.js";
import { AuthService, AuthedRequest } from "../middleware/auth.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../middleware/errorHandler.js";
import { createRateLimiter } from "../middleware/security.js";
import {
  AiAskSchema,
  BootstrapKeySchema,
  CreateKeySchema,
  ErpNextSyncSchema,
  ImportMasterDataSchema,
  PropagateSchema,
  WebhookCreateSchema,
  buildValidationSchemas,
  parseWithSchema,
} from "../middleware/validate.js";
import {
  TwinInsightsSnapshot,
  askGroundedAiAssistant,
  buildGroundedInsights,
} from "../twin/aiInsights.js";
import {
  GradientBoostedRiskModel,
  PredictorMetrics,
  rankBottlenecks,
  riskReport,
  trainPredictor,
} from "../twin/bottleneck.js";
import { LruCache, cacheHash } from "../twin/cache.js";
import { TwinDatabase } from "../twin/db.js";
import { analyzeCashflow, evaluateMitigationRoi } from "../twin/finance.js";
import { buildGraph, criticalityTable, propagate } from "../twin/graph.js";
import { JobManager } from "../twin/jobManager.js";
import { assessManufacturing } from "../twin/manufacturing.js";
import { TwinModel } from "../twin/model.js";
import {
  findBreakevenMultiplier,
  pickPolicy,
  productMixLp,
  safetyStockFrontier,
} from "../twin/optimize.js";
import { Recommendation, recommend } from "../twin/recommend.js";
import { Scenario, createScenario } from "../twin/scenario.js";
import { runSensitivityAnalysis } from "../twin/sensitivity.js";
import { McResult, pairedCompare, runMc, summarize } from "../twin/stats.js";
import {
  assessSupplyChain,
  optimizeAlternateSource,
} from "../twin/supplyChain.js";

const SUMMARY_KEYS = [
  "fill_rate",
  "profit",
  "revenue",
  "working_capital",
  "avg_backlog",
  "material_blocked_days",
  "ot_hours",
  "penalty",
  "holding",
  "oee",
  "downtime_hours",
];

export interface ApiRouterDeps {
  config: AppConfig;
  db: TwinDatabase;
  model: TwinModel;
  scens: Record<string, Scenario>;
  auth: AuthService;
  jobs: JobManager;
  webhooks: WebhookService;
}

export function createApiRouter(deps: ApiRouterDeps): Router {
  const { config, db, model, scens, auth, jobs, webhooks } = deps;
  const router = Router();
  const schemas = buildValidationSchemas(model);
  const heavyRateLimiter = createRateLimiter(
    config.TWIN_RATE_LIMIT_MAX,
    config.TWIN_RATE_LIMIT_WINDOW_MS
  );
  const authRateLimiter = createRateLimiter(20, 60_000);

  const simCache = new LruCache<unknown>(100);
  const cache: {
    S0?: McResult;
    recs?: Recommendation[];
    riskModel?: { clf: GradientBoostedRiskModel; metrics: PredictorMetrics };
    insights?: TwinInsightsSnapshot;
  } = {};

  function getBaseline(): McResult {
    if (!cache.S0) {
      cache.S0 = runMc(model, scens.S0, 30);
    }
    return cache.S0;
  }

  function getRiskPredictor() {
    if (!cache.riskModel) {
      cache.riskModel = trainPredictor(model, 70);
    }
    return cache.riskModel;
  }

  function getInsightsSnapshot(): TwinInsightsSnapshot {
    if (!cache.insights) {
      const { clf, metrics } = getRiskPredictor();
      const s1Risk = riskReport(model, scens.S1, clf);
      cache.insights = buildGroundedInsights(model, scens, {
        riskRows: s1Risk,
        modelAuc: metrics.auc,
      });
    }
    return cache.insights;
  }

  function invalidateComputeCaches(): void {
    simCache.clear();
    cache.S0 = undefined;
    cache.recs = undefined;
    cache.riskModel = undefined;
    cache.insights = undefined;
  }

  function resolveScenario(scenarioId?: string, inline?: Partial<Scenario>): Scenario {
    if (scenarioId !== undefined) {
      const found = db.getScenario(scenarioId) ?? scens[scenarioId];
      if (!found) throw new NotFoundError("unknown scenario");
      return found;
    }
    const p = inline ?? {};
    return createScenario({
      id: p.id ?? "WHATIF",
      name: p.name ?? "What-if",
      ...p,
    });
  }

  router.use((_req, res, next) => {
    res.setHeader("X-API-Version", "v1");
    next();
  });

  // ---- Auth & Key Lifecycle -------------------------------------------------
  router.get("/auth/status", (_req, res) => {
    res.json(auth.getAuthStatus());
  });

  router.post("/auth/guest", authRateLimiter, (_req, res) => {
    res.json(auth.issueGuestToken());
  });

  router.post("/auth/bootstrap", authRateLimiter, (req, res, next) => {
    if (!auth.canBootstrap()) {
      return next(
        new ConflictError(
          "Bootstrap is disabled because API keys are already configured"
        )
      );
    }
    const body = parseWithSchema(BootstrapKeySchema, req.body ?? {});
    const created = auth.issueKey(body.label, "admin", body.secret);
    db.audit(
      created.id,
      "admin",
      "BOOTSTRAP",
      `Initial admin key issued (${created.label})`,
      (res.locals.requestId as string | undefined) ?? null
    );
    return res.status(201).json(created);
  });

  router.get("/auth/keys", auth.requireRole("admin"), (_req, res) => {
    res.json(db.listApiKeys());
  });

  router.post(
    "/auth/keys",
    auth.requireRole("admin"),
    (req: AuthedRequest, res) => {
      const body = parseWithSchema(CreateKeySchema, req.body ?? {});
      const created = auth.issueKey(body.label, body.role);
      db.audit(
        req.actor!,
        req.role!,
        "KEY_CREATED",
        `${created.id} role=${created.role}`,
        (res.locals.requestId as string | undefined) ?? null
      );
      res.status(201).json(created);
    }
  );

  router.delete(
    "/auth/keys/:id",
    auth.requireRole("admin"),
    (req: AuthedRequest, res, next) => {
      const id = String(req.params.id);
      const revoked = db.revokeApiKey(id);
      if (!revoked) {
        return next(new NotFoundError("API key not found or already revoked"));
      }
      db.audit(
        req.actor!,
        req.role!,
        "KEY_REVOKED",
        id,
        (res.locals.requestId as string | undefined) ?? null
      );
      return res.json({ revoked: true, id });
    }
  );

  // ---- Scenario Lifecycle & Multi-Scenario Compare --------------------------
  router.get("/scenarios", auth.requireRole("guest"), (_req, res) => {
    const rows = db.listScenarioRecords();
    res.json(
      rows.map((r) => ({
        id: r.scenario.id,
        name: r.scenario.name,
        description: r.scenario.description,
        is_standard: r.is_standard,
        created_at: r.created_at,
        updated_at: r.updated_at,
      }))
    );
  });

  router.get("/scenarios/:id", auth.requireRole("guest"), (req, res, next) => {
    const id = String(req.params.id);
    const scen = db.getScenario(id);
    if (!scen) return next(new NotFoundError("unknown scenario"));
    const meta = db.getScenarioMeta(id);
    return res.json({ ...scen, is_standard: meta?.is_standard ?? false });
  });

  router.post(
    "/scenarios",
    auth.requireRole("analyst"),
    (req: AuthedRequest, res, next) => {
      const body = parseWithSchema(schemas.createScenarioSchema, req.body ?? {});
      const meta = db.getScenarioMeta(body.id);
      if (meta?.is_standard) {
        return next(
          new ConflictError(`Standard scenario ${body.id} cannot be overwritten`)
        );
      }
      const scen = createScenario(body);
      db.saveScenario(scen, req.actor ?? "analyst", false);
      db.audit(
        req.actor!,
        req.role!,
        "SCENARIO_SAVED",
        scen.id,
        (res.locals.requestId as string | undefined) ?? null
      );
      void webhooks.dispatchEvent("scenario.created", {
        scenario_id: scen.id,
        name: scen.name,
      });
      return res.status(201).json(scen);
    }
  );

  router.post(
    "/scenarios/:id/clone",
    auth.requireRole("analyst"),
    (req: AuthedRequest, res, next) => {
      const sourceId = String(req.params.id);
      const source = db.getScenario(sourceId);
      if (!source) return next(new NotFoundError("source scenario not found"));

      const body = parseWithSchema(schemas.cloneScenarioSchema, req.body ?? {});
      if (db.getScenario(body.new_id)) {
        return next(new ConflictError(`Scenario ${body.new_id} already exists`));
      }
      const cloned = createScenario({
        ...source,
        ...(body.overrides ?? {}),
        id: body.new_id,
        name: body.new_name ?? `${source.name} (Clone)`,
        description: body.description ?? source.description,
      });
      db.saveScenario(cloned, req.actor ?? "analyst", false);
      db.audit(
        req.actor!,
        req.role!,
        "SCENARIO_CLONED",
        `${sourceId} -> ${cloned.id}`,
        (res.locals.requestId as string | undefined) ?? null
      );
      return res.status(201).json(cloned);
    }
  );

  router.delete(
    "/scenarios/:id",
    auth.requireRole("analyst"),
    (req: AuthedRequest, res, next) => {
      const id = String(req.params.id);
      const meta = db.getScenarioMeta(id);
      if (!meta) return next(new NotFoundError("unknown scenario"));
      if (meta.is_standard) {
        return next(
          new ConflictError(`Standard scenario ${id} cannot be deleted`)
        );
      }
      db.deleteScenario(id);
      db.audit(
        req.actor!,
        req.role!,
        "SCENARIO_DELETED",
        id,
        (res.locals.requestId as string | undefined) ?? null
      );
      return res.json({ deleted: true, id });
    }
  );

  router.post(
    "/scenarios/compare",
    heavyRateLimiter,
    auth.requireRole("guest"),
    (req: AuthedRequest, res, next) => {
      const body = parseWithSchema(schemas.compareScenariosSchema, req.body ?? {});
      const n = Math.min(Math.max(body.runs ?? 20, 2), config.TWIN_MAX_RUNS);
      const scenarios: Scenario[] = [];
      for (const id of body.scenario_ids) {
        const s = db.getScenario(id) ?? scens[id];
        if (!s) return next(new NotFoundError(`unknown scenario: ${id}`));
        scenarios.push(s);
      }
      const key = cacheHash({ kind: "compare", scenarios, n });
      const cached = simCache.get(key);
      if (cached) {
        return res.json({ ...(cached as object), cached: true });
      }
      const base = runMc(model, scens.S0, n, 1000, false);
      const items = scenarios.map((sc) => {
        const r = sc.id === "S0" ? base : runMc(model, sc, n, 1000, false);
        return {
          scenario: { id: sc.id, name: sc.name, description: sc.description },
          summary: summarize(r, SUMMARY_KEYS),
          comparison_vs_baseline: {
            fill_rate: pairedCompare(base.kpi.fill_rate, r.kpi.fill_rate),
            profit: pairedCompare(base.kpi.profit, r.kpi.profit),
            working_capital: pairedCompare(
              base.kpi.working_capital,
              r.kpi.working_capital
            ),
            avg_backlog: pairedCompare(base.kpi.avg_backlog, r.kpi.avg_backlog),
          },
          top_bottlenecks: rankBottlenecks(r).slice(0, 3),
        };
      });
      const payload = {
        data_provenance: "SIMULATED_SYNTHETIC",
        runs: n,
        baseline_summary: summarize(base, SUMMARY_KEYS),
        scenarios: items,
      };
      simCache.set(key, payload);
      return res.json({ ...payload, cached: false });
    }
  );

  // ---- Simulation Runner (Sync + Cached + Optional Async) -------------------
  const executeSyncSimulation = (
    sc: Scenario,
    n: number,
    persistRun: boolean,
    actor: string | undefined,
    role: string | undefined,
    requestId: string | null
  ) => {
    const key = cacheHash({ kind: "run", sc, n });
    const cached = simCache.get(key) as Record<string, unknown> | undefined;
    if (cached) {
      return { ...cached, cached: true };
    }

    const result = runMc(model, sc, n);
    const base = n === 30 ? getBaseline() : runMc(model, scens.S0, n);
    const comparison = {
      fill_rate: pairedCompare(
        base.kpi.fill_rate.slice(0, n),
        result.kpi.fill_rate.slice(0, n)
      ),
      profit: pairedCompare(
        base.kpi.profit.slice(0, n),
        result.kpi.profit.slice(0, n)
      ),
      working_capital: pairedCompare(
        base.kpi.working_capital.slice(0, n),
        result.kpi.working_capital.slice(0, n)
      ),
    };

    const sumColumns = (mat: number[][]): number[] => {
      const cols = mat[0]?.length ?? 0;
      const out = new Array<number>(cols).fill(0);
      for (let r = 0; r < mat.length; r++) {
        for (let c = 0; c < cols; c++) out[c] += mat[r][c];
      }
      return out;
    };

    const invRmMap: Record<string, number[]> = {};
    const baseInvRmMap: Record<string, number[]> = {};
    result.materials.forEach((mid, idx) => {
      invRmMap[mid] = result.series_mean!.inv_rm[idx];
      baseInvRmMap[mid] = base.series_mean!.inv_rm[idx];
    });

    const summary = summarize(result, SUMMARY_KEYS);
    const meanKpis: Record<string, number> = {};
    for (const [k, v] of Object.entries(summary)) {
      meanKpis[k] = v.mean;
    }

    let runId = 0;
    if (persistRun) {
      if (sc.id === "WHATIF" && !db.getScenario("WHATIF")) {
        db.saveScenario(sc, actor ?? "analyst", false);
      }
      runId = db.recordSimulationRun(sc.id, 1000, meanKpis, actor ?? null);
      if (actor && role) {
        db.audit(
          actor,
          role,
          "RUN",
          `${sc.id} n=${n} run_id=${runId}`,
          requestId
        );
      }
    }

    const responsePayload = {
      run_id: runId,
      sandbox: !persistRun,
      data_provenance: "SIMULATED_SYNTHETIC",
      scenario: sc,
      summary,
      baseline: summarize(base, SUMMARY_KEYS),
      comparison,
      bottlenecks: rankBottlenecks(result).slice(0, 5),
      series: {
        backlog: sumColumns(result.series_mean!.backlog),
        base_backlog: sumColumns(base.series_mean!.backlog),
        inv_rm: invRmMap,
        base_inv_rm: baseInvRmMap,
      },
    };
    simCache.set(key, responsePayload);
    return { ...responsePayload, cached: false };
  };

  router.post(
    "/sandbox/run",
    heavyRateLimiter,
    auth.requireRole("guest"),
    (req: AuthedRequest, res, next) => {
      const body = parseWithSchema(schemas.runRequestSchema, req.body ?? {});
      if (body.async) {
        return next(
          new ForbiddenError("Sign in with an analyst key to queue background jobs")
        );
      }
      const n = Math.min(Math.max(body.runs ?? 12, 2), Math.min(20, config.TWIN_MAX_RUNS));
      const sc = resolveScenario(
        body.scenario_id,
        body.scenario as Partial<Scenario> | undefined
      );
      return res.json(executeSyncSimulation(sc, n, false, req.actor, req.role, null));
    }
  );

  router.post(
    "/run",
    heavyRateLimiter,
    auth.requireRole("analyst"),
    (req: AuthedRequest, res) => {
      const body = parseWithSchema(schemas.runRequestSchema, req.body ?? {});
      const requestedRuns = body.runs ?? 20;
      const n = Math.min(Math.max(requestedRuns, 2), config.TWIN_MAX_RUNS);
      const sc = resolveScenario(body.scenario_id, body.scenario as Partial<Scenario> | undefined);

      if (body.async) {
        const jobId = jobs.enqueue(
          "run_mc",
          { scenario: sc, runs: n },
          req.actor ?? "analyst"
        );
        db.audit(
          req.actor!,
          req.role!,
          "JOB_ENQUEUED",
          `run_mc ${sc.id} n=${n} job=${jobId}`,
          (res.locals.requestId as string | undefined) ?? null
        );
        return res.status(202).json({
          job_id: jobId,
          status: "queued",
          poll_url: `/api/v1/jobs/${jobId}`,
        });
      }

      const requestId = (res.locals.requestId as string | undefined) ?? null;
      return res.json(executeSyncSimulation(sc, n, true, req.actor, req.role, requestId));
    }
  );

  router.get("/runs", auth.requireRole("guest"), (req, res) => {
    const limit = Number(req.query.limit ?? 50);
    const safeLimit = Number.isFinite(limit) ? limit : 50;
    res.json(db.listRecentRuns(safeLimit));
  });

  // ---- Async Worker Jobs ----------------------------------------------------
  router.post(
    "/jobs",
    heavyRateLimiter,
    auth.requireRole("analyst"),
    (req: AuthedRequest, res) => {
      const body = parseWithSchema(schemas.createJobSchema, req.body ?? {});
      let workerPayload: Record<string, unknown> = {};

      if (body.kind === "run_mc") {
        const n = Math.min(Math.max(body.payload.runs ?? 20, 2), config.TWIN_MAX_RUNS);
        const sc = resolveScenario(
          body.payload.scenario_id,
          body.payload.scenario as Partial<Scenario> | undefined
        );
        workerPayload = { scenario: sc, runs: n };
      } else if (body.kind === "safety_stock_frontier") {
        const sc = resolveScenario(
          body.payload.scenario_id,
          body.payload.scenario as Partial<Scenario> | undefined
        );
        workerPayload = {
          scenario: sc,
          mults: body.payload.mults,
          target_fill: body.payload.target_fill,
          runs: body.payload.runs,
        };
      } else if (body.kind === "lead_time_sweep") {
        workerPayload = body.payload;
      } else if (body.kind === "scenario_compare") {
        const scenarios = body.payload.scenario_ids.map((id) =>
          resolveScenario(id)
        );
        workerPayload = {
          scenarios,
          runs: body.payload.runs ?? 20,
        };
      } else if (body.kind === "sensitivity_analysis") {
        const sc = resolveScenario(
          body.payload.scenario_id,
          body.payload.scenario as Partial<Scenario> | undefined
        );
        workerPayload = {
          scenario: sc,
          runs: body.payload.runs ?? 6,
          grid: body.payload.grid,
        };
      }

      const jobId = jobs.enqueue(
        body.kind,
        workerPayload,
        req.actor ?? "analyst",
        (result) => {
          void webhooks.dispatchEvent("job.completed", {
            job_id: jobId,
            kind: body.kind,
            has_result: Boolean(result),
          });
        }
      );
      db.audit(
        req.actor!,
        req.role!,
        "JOB_ENQUEUED",
        `${body.kind} job=${jobId}`,
        (res.locals.requestId as string | undefined) ?? null
      );
      return res.status(202).json({
        job_id: jobId,
        kind: body.kind,
        status: "queued",
        poll_url: `/api/v1/jobs/${jobId}`,
      });
    }
  );

  router.get("/jobs", auth.requireRole("guest"), (req, res) => {
    const limit = Number(req.query.limit ?? 30);
    const rows = db.listJobs(Number.isFinite(limit) ? limit : 30);
    res.json(
      rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        status: r.status,
        error: r.error,
        created_by: r.created_by,
        created_at: r.created_at,
        started_at: r.started_at,
        completed_at: r.completed_at,
      }))
    );
  });

  router.get("/jobs/:id", auth.requireRole("guest"), (req, res, next) => {
    const id = String(req.params.id);
    const job = db.getJob(id);
    if (!job) return next(new NotFoundError("job not found"));
    return res.json({
      id: job.id,
      kind: job.kind,
      status: job.status,
      error: job.error,
      created_by: job.created_by,
      created_at: job.created_at,
      started_at: job.started_at,
      completed_at: job.completed_at,
      result: job.result_json ? JSON.parse(job.result_json) : null,
    });
  });

  // ---- Optimization (LP Product-Mix & Safety-Stock Frontier) ----------------
  router.post(
    "/optimize/product-mix",
    auth.requireRole("guest"),
    (req, res) => {
      const body = parseWithSchema(schemas.productMixLpSchema, req.body ?? {});
      const lp = productMixLp(
        model,
        body.demand_mult,
        body.headcount_mult,
        body.attendance_delta,
        body.overtime
      );
      const breakeven = findBreakevenMultiplier(model);
      res.json({
        data_provenance: "SIMULATED_SYNTHETIC",
        ...lp,
        breakeven_demand_mult: breakeven,
      });
    }
  );

  router.post(
    "/optimize/safety-stock",
    heavyRateLimiter,
    auth.requireRole("guest"),
    (req, res) => {
      const body = parseWithSchema(
        schemas.safetyStockFrontierSchema,
        req.body ?? {}
      );
      const sc = resolveScenario(
        body.scenario_id,
        body.scenario as Partial<Scenario> | undefined
      );
      const mults = body.mults ?? [0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5];
      const key = cacheHash({
        kind: "frontier",
        sc,
        mults,
        target: body.target_fill,
        runs: body.runs,
      });
      const cached = simCache.get(key);
      if (cached) return res.json({ ...(cached as object), cached: true });

      const frontier = safetyStockFrontier(model, sc, mults, body.runs);
      const policy = pickPolicy(frontier, body.target_fill);
      const payload = {
        data_provenance: "SIMULATED_SYNTHETIC",
        scenario_id: sc.id,
        target_fill: body.target_fill,
        frontier,
        recommended_policy: policy,
      };
      simCache.set(key, payload);
      return res.json({ ...payload, cached: false });
    }
  );

  // ---- ML Risk Prediction & Bottleneck Intelligence -------------------------
  router.get("/risk/model", auth.requireRole("guest"), (_req, res) => {
    const { metrics } = getRiskPredictor();
    res.json({
      data_provenance: "PREDICTED_FROM_SYNTHETIC_RUNS",
      ...metrics,
    });
  });

  router.post(
    "/risk/predict",
    heavyRateLimiter,
    auth.requireRole("guest"),
    (req, res) => {
      const body = parseWithSchema(schemas.riskPredictSchema, req.body ?? {});
      const sc = resolveScenario(
        body.scenario_id,
        body.scenario as Partial<Scenario> | undefined
      );
      const { clf, metrics } = getRiskPredictor();
      const rows = riskReport(model, sc, clf, body.seed);
      res.json({
        data_provenance: "PREDICTED_FROM_SYNTHETIC_RUNS",
        scenario: { id: sc.id, name: sc.name },
        model_auc: metrics.auc,
        materials: rows,
      });
    }
  );

  // ---- Dependency Graph & Recommendations -----------------------------------
  router.get("/graph", auth.requireRole("guest"), (_req, res) => {
    const g = buildGraph(model);
    res.json({
      nodes: Array.from(g.nodes.values()),
      edges: g.edges,
      criticality: criticalityTable(g),
    });
  });

  router.post(
    "/propagate",
    heavyRateLimiter,
    auth.requireRole("guest"),
    (req, res, next) => {
      const body = parseWithSchema(PropagateSchema, req.body ?? {});
      const g = buildGraph(model);
      for (const k of Object.keys(body.failures)) {
        if (!g.nodes.has(k)) {
          return next(new ValidationError(`Unknown node ID in failures: ${k}`));
        }
      }
      return res.json(propagate(g, body.failures));
    }
  );

  router.get("/recommendations", auth.requireRole("guest"), (_req, res) => {
    if (!cache.recs) {
      const results: Record<string, McResult> = {};
      for (const [k, s] of Object.entries(scens)) {
        results[k] = runMc(model, s, 20, 1000, false);
      }
      const lpStress = productMixLp(model, 1.4);
      const { clf } = getRiskPredictor();
      const s1Risk = riskReport(model, scens.S1, clf);
      cache.recs = recommend(
        results,
        criticalityTable(buildGraph(model)),
        lpStress,
        s1Risk
      );
      db.saveRecommendations(cache.recs);
    }
    res.json(cache.recs);
  });

  // ---- Manufacturing Digital Twin, OEE & Predictive Maintenance -------------
  router.get("/manufacturing/oee", auth.requireRole("guest"), (_req, res) => {
    const key = cacheHash({ kind: "oee", sc: scens.S0, runs: 12 });
    const cached = simCache.get(key);
    if (cached) return res.json({ ...(cached as object), cached: true });

    const report = assessManufacturing(model, scens.S0, 12);
    simCache.set(key, report);
    return res.json({ ...report, cached: false });
  });

  router.post(
    "/manufacturing/oee",
    heavyRateLimiter,
    auth.requireRole("guest"),
    (req, res) => {
      const body = parseWithSchema(schemas.oeeRequestSchema, req.body ?? {});
      const sc = resolveScenario(
        body.scenario_id,
        body.scenario as Partial<Scenario> | undefined
      );
      const key = cacheHash({ kind: "oee", sc, runs: body.runs });
      const cached = simCache.get(key);
      if (cached) return res.json({ ...(cached as object), cached: true });

      const report = assessManufacturing(model, sc, body.runs);
      simCache.set(key, report);
      return res.json({ ...report, cached: false });
    }
  );

  // ---- Financial Intelligence (Cash-Flow & Mitigation ROI) ------------------
  router.post(
    "/finance/cashflow",
    heavyRateLimiter,
    auth.requireRole("guest"),
    (req, res) => {
      const body = parseWithSchema(schemas.cashflowRequestSchema, req.body ?? {});
      const sc = resolveScenario(
        body.scenario_id,
        body.scenario as Partial<Scenario> | undefined
      );
      const key = cacheHash({
        kind: "cashflow",
        sc,
        runs: body.runs,
        dso: body.dso_days,
        dpo: body.dpo_days,
      });
      const cached = simCache.get(key);
      if (cached) return res.json({ ...(cached as object), cached: true });

      const report = analyzeCashflow(model, sc, {
        runs: body.runs,
        dso_days: body.dso_days,
        dpo_days: body.dpo_days,
      });
      simCache.set(key, report);
      return res.json({ ...report, cached: false });
    }
  );

  router.post(
    "/finance/roi",
    heavyRateLimiter,
    auth.requireRole("guest"),
    (req, res) => {
      const body = parseWithSchema(schemas.roiRequestSchema, req.body ?? {});
      const baseSc = resolveScenario(body.baseline_scenario_id);
      const propSc = resolveScenario(
        body.proposed_scenario_id ?? (body.proposed_scenario ? undefined : "S2"),
        body.proposed_scenario as Partial<Scenario> | undefined
      );
      const report = evaluateMitigationRoi(model, baseSc, propSc, {
        runs: body.runs,
        implementation_capex: body.implementation_capex,
        monthly_opex: body.monthly_opex,
        discount_rate: body.discount_rate,
      });
      return res.json(report);
    }
  );

  // ---- Supply Chain Intelligence (Risk Scorecard & Multi-Tier & Alt-Source) -
  router.get("/supply-chain/suppliers", auth.requireRole("guest"), (_req, res) => {
    res.json(assessSupplyChain(model));
  });

  router.post(
    "/supply-chain/alternate-source",
    heavyRateLimiter,
    auth.requireRole("guest"),
    (req, res) => {
      const body = parseWithSchema(schemas.altSourceOptSchema, req.body ?? {});
      const result = optimizeAlternateSource(model, body.supplier_id, {
        shocked_lt: body.shocked_lt,
        alt_lt: body.alt_lt,
        alt_price_mult: body.alt_price_mult,
        shares: body.shares,
        runs: body.runs,
        replan: body.replan,
      });
      return res.json(result);
    }
  );

  // ---- Sensitivity Analysis (Tornado + Optional 2D Matrix) ------------------
  router.post(
    "/scenarios/sensitivity",
    heavyRateLimiter,
    auth.requireRole("guest"),
    (req: AuthedRequest, res, next) => {
      const body = parseWithSchema(schemas.sensitivityRequestSchema, req.body ?? {});
      const sc = resolveScenario(
        body.scenario_id,
        body.scenario as Partial<Scenario> | undefined
      );

      if (body.async) {
        if (req.role === "guest") {
          return next(
            new ForbiddenError("Sign in with an analyst key to queue background jobs")
          );
        }
        const jobId = jobs.enqueue(
          "sensitivity_analysis",
          { scenario: sc, runs: body.runs, grid: body.grid },
          req.actor ?? "analyst"
        );
        db.audit(
          req.actor!,
          req.role!,
          "JOB_ENQUEUED",
          `sensitivity_analysis ${sc.id} job=${jobId}`,
          (res.locals.requestId as string | undefined) ?? null
        );
        return res.status(202).json({
          job_id: jobId,
          status: "queued",
          poll_url: `/api/v1/jobs/${jobId}`,
        });
      }

      const key = cacheHash({
        kind: "sensitivity",
        sc,
        runs: body.runs,
        grid: body.grid ?? null,
      });
      const cached = simCache.get(key);
      if (cached) return res.json({ ...(cached as object), cached: true });

      const report = runSensitivityAnalysis(model, sc, {
        runs: body.runs,
        grid: body.grid,
      });
      simCache.set(key, report);
      return res.json({ ...report, cached: false });
    }
  );

  // ---- Enterprise Integrations (ERPNext, CSV/JSON Master Data, Webhooks) ----
  router.get("/integrations/status", auth.requireRole("guest"), (_req, res) => {
    res.json({
      erpnext: getErpNextStatus(config),
      webhooks_configured: db.listWebhooksPublic().length,
      recent_imports: db.listModelImports(10),
    });
  });

  router.get("/integrations/export", auth.requireRole("guest"), (req, res, next) => {
    const entityRaw = String(req.query.entity ?? "all");
    const formatRaw = String(req.query.format ?? "json");
    if (!["suppliers", "materials", "products", "workstations", "all"].includes(entityRaw)) {
      return next(new ValidationError("Invalid entity query parameter"));
    }
    if (!["json", "csv"].includes(formatRaw)) {
      return next(new ValidationError("Invalid format query parameter (json or csv)"));
    }
    const exported = exportMasterData(
      model,
      entityRaw as "suppliers" | "materials" | "products" | "workstations" | "all",
      formatRaw as "json" | "csv"
    );
    res.setHeader("Content-Type", exported.contentType);
    if (typeof exported.body === "string") {
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="cloud-dynasty-${entityRaw}.csv"`
      );
      return res.send(exported.body);
    }
    return res.json(exported.body);
  });

  router.post(
    "/integrations/import",
    auth.requireRole("admin"),
    (req: AuthedRequest, res) => {
      const body = parseWithSchema(ImportMasterDataSchema, req.body ?? {});
      const summary = applyMasterDataImport(model, body);
      if (!summary.dry_run) {
        db.saveModel(model);
        db.saveGraphEdges(buildGraph(model));
        invalidateComputeCaches();
        const importId = `imp_${crypto.randomBytes(6).toString("hex")}`;
        db.recordModelImport(
          importId,
          body.csv !== undefined ? "csv" : "json",
          summary.data_provenance,
          req.actor ?? "admin",
          summary
        );
        db.audit(
          req.actor!,
          req.role!,
          "MODEL_IMPORTED",
          `${summary.entity} processed=${summary.processed}`,
          (res.locals.requestId as string | undefined) ?? null
        );
        void webhooks.dispatchEvent("model.imported", {
          import_id: importId,
          entity: summary.entity,
          processed: summary.processed,
        });
      }
      return res.json(summary);
    }
  );

  router.post(
    "/integrations/erpnext/sync",
    auth.requireRole("admin"),
    async (req: AuthedRequest, res, next) => {
      try {
        const body = parseWithSchema(ErpNextSyncSchema, req.body ?? {});
        const summary = await pullErpNextCalibration(config, model, {
          dry_run: body.dry_run,
        });
        if (!summary.dry_run && summary.calibrations.length > 0) {
          db.saveModel(model);
          db.saveGraphEdges(buildGraph(model));
          invalidateComputeCaches();
          const importId = `erp_${crypto.randomBytes(6).toString("hex")}`;
          db.recordModelImport(
            importId,
            "erpnext",
            summary.data_provenance,
            req.actor ?? "admin",
            summary
          );
          db.audit(
            req.actor!,
            req.role!,
            "ERPNEXT_SYNCED",
            `calibrations=${summary.calibrations.length}`,
            (res.locals.requestId as string | undefined) ?? null
          );
        }
        return res.json(summary);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get("/integrations/webhooks", auth.requireRole("admin"), (_req, res) => {
    res.json({
      webhooks: db.listWebhooksPublic(),
      recent_deliveries: db.listWebhookDeliveries(undefined, 25),
    });
  });

  router.post(
    "/integrations/webhooks",
    auth.requireRole("admin"),
    async (req: AuthedRequest, res, next) => {
      try {
        const body = parseWithSchema(WebhookCreateSchema, req.body ?? {});
        const created = await webhooks.register({
          ...body,
          createdBy: req.actor ?? "admin",
        });
        db.audit(
          req.actor!,
          req.role!,
          "WEBHOOK_CREATED",
          `${created.id} events=${created.events.join(",")}`,
          (res.locals.requestId as string | undefined) ?? null
        );
        return res.status(201).json(created);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.delete(
    "/integrations/webhooks/:id",
    auth.requireRole("admin"),
    (req: AuthedRequest, res, next) => {
      const id = String(req.params.id);
      if (!db.deleteWebhook(id)) {
        return next(new NotFoundError("Webhook subscription not found"));
      }
      db.audit(
        req.actor!,
        req.role!,
        "WEBHOOK_DELETED",
        id,
        (res.locals.requestId as string | undefined) ?? null
      );
      return res.json({ deleted: true, id });
    }
  );

  router.post(
    "/integrations/webhooks/:id/test",
    auth.requireRole("admin"),
    async (req, res, next) => {
      try {
        const result = await webhooks.sendTest(String(req.params.id));
        return res.json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  // ---- AI Intelligence Platform (Explainable Insights & Grounded Assistant) --
  router.get("/ai/status", auth.requireRole("guest"), (_req, res) => {
    const key = (config.GEMINI_API_KEY || process.env.GEMINI_API_KEY || "").trim();
    res.json({
      gemini_configured: key.length > 0,
      model: "gemini-4-hydrogen",
    });
  });

  router.get("/ai/insights", auth.requireRole("guest"), (_req, res) => {
    res.json(getInsightsSnapshot());
  });

  router.post(
    "/ai/ask",
    heavyRateLimiter,
    auth.requireRole("analyst"),
    async (req, res, next) => {
      try {
        const body = parseWithSchema(AiAskSchema, req.body ?? {});
        const sc = resolveScenario(body.scenario_id);
        const scenarioMc =
          sc.id === "S0" ? getBaseline() : runMc(model, sc, 12, 1000, false);
        const insightsSnapshot = getInsightsSnapshot();
        const apiKey = (
          config.GEMINI_API_KEY ||
          process.env.GEMINI_API_KEY ||
          ""
        ).trim();
        const answer = await askGroundedAiAssistant({
          apiKey,
          question: body.question,
          scenario: sc,
          scenarioMc,
          insightsSnapshot,
        });
        return res.json(answer);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get("/audit", auth.requireRole("admin"), (req, res) => {
    const limit = Number(req.query.limit ?? 200);
    const safeLimit = Number.isFinite(limit) ? limit : 200;
    res.json(db.recentAudit(safeLimit));
  });

  return router;
}
