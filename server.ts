import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import express from "express";
import { AppConfig, loadConfig } from "./src/config.js";
import { Logger } from "./src/logger.js";
import { AuthService } from "./src/middleware/auth.js";
import { createErrorHandler } from "./src/middleware/errorHandler.js";
import {
  requestContextMiddleware,
  securityHeadersMiddleware,
} from "./src/middleware/security.js";
import { createApiRouter } from "./src/routes/api.js";
import { WebhookService } from "./src/integrations/webhooks.js";
import { TwinDatabase } from "./src/twin/db.js";
import { buildGraph } from "./src/twin/graph.js";
import { JobManager } from "./src/twin/jobManager.js";
import { standardScenarios } from "./src/twin/scenario.js";
import { buildSeedModel } from "./src/twin/seedData.js";

const ROOT_DIR = process.cwd();
const DIST_CLIENT = path.resolve(ROOT_DIR, "dist", "client");
const ROOT_INDEX = path.resolve(ROOT_DIR, "index.html");

export interface AppInstance {
  app: express.Express;
  db: TwinDatabase;
  config: AppConfig;
  logger: Logger;
  jobs: JobManager;
  close: () => Promise<void>;
}

function attachStaticFrontend(app: express.Express): void {
  if (fs.existsSync(DIST_CLIENT)) {
    app.use(express.static(DIST_CLIENT, { index: false }));
    app.get(/^(?!\/(?:api|health|ready)(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(DIST_CLIENT, "index.html"));
    });
    return;
  }

  if (fs.existsSync(ROOT_INDEX)) {
    app.get(/^(?!\/(?:api|health|ready)(?:\/|$)).*/, (_req, res) => {
      res.sendFile(ROOT_INDEX);
    });
  }
}

export async function mountFrontend(instance: AppInstance): Promise<void> {
  const isProd = instance.config.NODE_ENV === "production";

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      root: ROOT_DIR,
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });
    instance.app.use(vite.middlewares);

    const baseClose = instance.close;
    instance.close = async () => {
      await vite.close();
      await baseClose();
    };
  } else {
    attachStaticFrontend(instance.app);
  }

  instance.app.use(createErrorHandler(instance.logger, isProd));
}

export function createApp(overrides: Partial<NodeJS.ProcessEnv> = {}): AppInstance {
  const config = loadConfig({ ...process.env, ...overrides });
  const logger = new Logger(config.LOG_LEVEL);
  const db = new TwinDatabase(config.TWIN_DB);

  const model = buildSeedModel();
  db.saveModel(model);
  db.saveGraphEdges(buildGraph(model));

  const scens = standardScenarios();
  for (const s of Object.values(scens)) {
    db.saveScenario(s, "system", true);
  }

  const auth = new AuthService(db, config.TWIN_API_KEYS);
  const jobs = new JobManager(db, logger, 2);
  const webhooks = new WebhookService(db, logger, config);
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(requestContextMiddleware(logger));
  app.use(securityHeadersMiddleware(config.CORS_ORIGINS));
  app.use(express.json({ limit: "256kb" }));

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", uptime_s: Math.round(process.uptime()) });
  });

  app.get("/ready", (_req, res) => {
    const dbOk = db.healthCheck();
    const authStatus = auth.getAuthStatus();
    if (!dbOk) {
      return res.status(503).json({ status: "degraded", db: false });
    }
    return res.json({
      status: "ready",
      db: true,
      auth_mode: authStatus.mode,
      version: "1.4.0",
    });
  });

  const apiRouter = createApiRouter({ config, db, model, scens, auth, jobs, webhooks });
  const isProd = config.NODE_ENV === "production";
  const apiErrorHandler = createErrorHandler(logger, isProd);

  app.use("/api/v1", apiRouter, apiErrorHandler);
  app.use("/api", apiRouter, apiErrorHandler);

  if (config.NODE_ENV === "test") {
    attachStaticFrontend(app);
    app.use(apiErrorHandler);
  }

  return {
    app,
    db,
    config,
    logger,
    jobs,
    close: async () => {
      await jobs.close();
      db.close();
    },
  };
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  (async () => {
    const instance = createApp();
    await mountFrontend(instance);

    const server = instance.app.listen(
      instance.config.PORT,
      instance.config.HOST,
      () => {
        instance.logger.info("server_started", {
          host: instance.config.HOST,
          port: instance.config.PORT,
          db: instance.config.TWIN_DB,
          authConfigured: Boolean(instance.config.TWIN_API_KEYS),
          mode: instance.config.NODE_ENV,
        });
      }
    );

    const shutdown = (signal: string) => {
      instance.logger.info("server_stopping", { signal });
      server.close(async () => {
        await instance.close();
        process.exit(0);
      });
    };
    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
  })().catch((err) => {
    console.error("Failed to start Cloud Dynasty server:", err);
    process.exit(1);
  });
}
