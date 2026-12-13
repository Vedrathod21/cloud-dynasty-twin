# Changelog

## [1.4.0] — Milestone 4: Explainable AI Platform & Enterprise Control Center

### Added
- **Grounded Explainable AI Platform (`src/twin/aiInsights.ts`, `/api/v1/ai/*`)**: Added deterministic anomaly detection (`anomalies`), domain-structured explainable insights (`supporting_data`, `reasoning`, `confidence`, `expected_impact`, `recommended_action`, `potential_risks`) via `GET /api/v1/ai/insights`, and a server-side Gemini analyst (`POST /api/v1/ai/ask` using `@google/genai` `gemini-4-hydrogen` with structured JSON grounding). Returns clean `503 AI_NOT_CONFIGURED` if `GEMINI_API_KEY` is unset without fabricating predictions.
- **Enterprise React + Tailwind CSS v4 Control Center (`client/src/*`, `vite.config.ts`)**: Replaced legacy static HTML dashboard with a full-stack React + TypeScript workspace featuring in-memory API key auth/first-run bootstrap claim, light/dark themes, Executive Overview, Interactive Topology & Twin Floor, Supply Chain & ML Risk, Financial Cash-Flow & LP Optimization, Scenario Sandbox & Tornado Sensitivity, Explainable AI Insights, and Enterprise Governance.

### Changed
- Integrated Vite `middlewareMode` (`hmr: false`) into `server.ts` for development and `dist/client` static serving for production (`npm run build` runs `tsc && vite build`), and retired obsolete `dashboard/` HTML files.

## [1.3.0] — Milestone 3: Digital Twin Depth, Finance, Supply Chain & Integrations

### Added
- **Manufacturing & Equipment Digital Twin (`src/twin/sim.ts`, `src/twin/manufacturing.ts`, `src/twin/model.ts`)**: Added workstation reliability/quality fields (`mtbf_days`, `mttr_hours`, `scrap_rate`, `pm_interval_days`, `pm_duration_hours`), `machine_down` shock modeling, `baseline`/`reactive`/`predictive` maintenance modes, OEE (`Availability × Performance × Quality`), per-machine asset states (`WS-*-M*`), health scoring, and staggered PM scheduling (`GET/POST /api/v1/manufacturing/oee`).
- **Financial Intelligence (`src/twin/finance.ts`)**: Added 180-day daily & monthly cash-flow modeling (`dso_days`/`dpo_days`), full cost breakdown, working capital turnover / DIO, and mitigation ROI / payback / 3-year NPV analysis (`POST /api/v1/finance/cashflow`, `POST /api/v1/finance/roi`).
- **Supply Chain Intelligence (`src/twin/supplyChain.ts`)**: Added supplier composite risk scorecards (`0–100`), upstream Tier-2 concentration alerts, and dual-source volume split optimization (`GET /api/v1/supply-chain/suppliers`, `POST /api/v1/supply-chain/alternate-source`).
- **Sensitivity Analysis (`src/twin/sensitivity.ts`, `src/twin/simWorker.ts`)**: Added 1D Tornado parameter swing ranking and optional 2D sensitivity matrices (`POST /api/v1/scenarios/sensitivity`, plus `sensitivity_analysis` async worker job).
- **Enterprise Integrations (`src/integrations/*`)**: Added SSRF-safe URL guard (`urlGuard.ts`), RFC-4180 formula-safe CSV/JSON master-data import/export (`csvPort.ts`), ERPNext REST calibration connector (`erpnext.ts`), and HMAC-SHA256 outbound webhooks (`webhooks.ts`) backed by SQLite Migration v3 (`model_imports`, `webhooks`, `webhook_deliveries`).

## [1.2.0] — Milestone 2: Intelligence Restoration & Async Compute

### Added
- **LP Product-Mix & Safety-Stock Frontier (`src/twin/optimize.ts`)**: Pure-TypeScript Simplex LP solver returning optimal daily product mix, binding resource constraints, dual shadow prices, break-even demand multiplier, and cost/service safety-stock frontier optimization.
- **ML 7-Day Stock-Out Risk Predictor (`src/twin/bottleneck.ts`, `src/twin/sim.ts`)**: Added 9-feature trajectory extraction (`recordMl`), group-split Gradient Boosted Decision Tree classifier, ROC-AUC/AP/precision/recall/F1 evaluation, permutation feature importance, and per-material risk reporting with operational drivers.
- **LRU Simulation Cache (`src/twin/cache.ts`)**: Canonical SHA-256 caching for repeated Monte-Carlo runs, scenario comparisons, and safety-stock frontiers.
- **Worker-Thread Job Queue (`src/twin/jobManager.ts`, `src/twin/simWorker.ts`)**: Non-blocking background execution for `run_mc`, `safety_stock_frontier`, `lead_time_sweep`, and `scenario_compare` persisted in SQLite `simulation_jobs` (Migration v2).
- **New `/api/v1` Endpoints**:
  - Scenario lifecycle: `GET /scenarios/:id`, `POST /scenarios`, `POST /scenarios/:id/clone`, `DELETE /scenarios/:id`, `POST /scenarios/compare`
  - Optimization: `POST /optimize/product-mix`, `POST /optimize/safety-stock`
  - ML Risk: `GET /risk/model`, `POST /risk/predict`
  - Async Jobs: `POST /jobs`, `GET /jobs`, `GET /jobs/:id`, plus `async: true` support on `POST /run`

### Changed
- Restored LP shadow-price and ML stock-out risk recommendations inside `src/twin/recommend.ts` and `GET /api/v1/recommendations`.
- Added SQLite Migration v2 (`simulation_jobs` table + `scenario.is_standard` protection).

## [1.1.0] — Milestone 1: Foundation, Quality, Security & DevOps Parity

### Added
- Centralized Zod-validated environment configuration (`src/config.ts`).
- Structured JSON logging with sensitive header/field redaction and request ID correlation (`src/logger.ts`, `src/middleware/security.ts`).
- Durable SQLite persistence using Node.js 22 `node:sqlite` (`src/twin/db.ts`) with versioned migrations (`schema_migrations`), parameterized queries, foreign-key enforcement, simulation/KPI persistence, and bounded audit logging.
- SHA-256 timing-safe API key authentication, one-time initial bootstrap (`POST /api/v1/auth/bootstrap`), and admin key management (`GET/POST/DELETE /api/v1/auth/keys`).
- Strict Zod input validation rejecting unknown fields, out-of-bounds parameters, and unknown supplier/material/product/workstation/node IDs (`src/middleware/validate.ts`).
- Sliding-window rate limiting on compute-heavy endpoints (`/run`, `/propagate`, `/auth/bootstrap`), iframe-safe security headers, and `/ready` readiness probe.
- Versioned `/api/v1/*` router (`src/routes/api.ts`) with backward-compatible `/api/*` aliases.
- Comprehensive Vitest test suite (`tests/sim.test.ts`, `tests/graph_recommend.test.ts`, `tests/db.test.ts`, `tests/api.test.ts`).
- Full codebase audit (`CODEBASE_AUDIT.md`).

### Changed
- Updated `deploy/Dockerfile`, `deploy/docker-compose.yml`, `.github/workflows/ci.yml`, `.env.example`, and `README.md` to match the Node.js 22 TypeScript runtime.
