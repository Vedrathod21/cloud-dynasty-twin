# Cloud Dynasty — Enterprise Operational Digital Twin: Codebase Intelligence Audit

> **Audit Scope & Verification Basis**: Every finding in this document is verified directly against the files currently present in the workspace (`/server.ts`, `/src/twin/*.ts`, `/dashboard/*.html`, `/deploy/*`, `/.github/workflows/ci.yml`, `/package.json`, `/tsconfig.json`, `/.env.example`, `/README.md`). Features mentioned in legacy documentation that do not exist in the running code are explicitly flagged as missing or unported.

---

## 1. Current Architecture & Data Flow

Cloud Dynasty is currently a single-process **Node.js 22 + TypeScript + Express** application serving both a pre-built static HTML dashboard and a synchronous REST API, backed by an **in-memory data store** (`MemoryStore`).

### Execution & Data Flow
1. **Startup (`server.ts`)**:
   - `createApp()` instantiates `MemoryStore`, builds the deterministic synthetic manufacturer model (`buildSeedModel()` — *"Aurelia Industrial Works"* with 5 suppliers, 8 raw materials, 3 finished products, and 3 workstations), and seeds 7 standard scenarios (`S0`–`S6`).
   - Express binds to `0.0.0.0:${PORT || 3000}`.
2. **Dashboard Delivery (`GET /`)**:
   - Serves `/dashboard/dashboard.html` (if present, falling back to `/dashboard/index.html`).
   - `/dashboard/dashboard.html` contains a **static, pre-computed JSON snapshot** (`const DATA = {...}`) embedded into the HTML, rendering KPIs, backlog/inventory SVG line charts, a lead-time sweep chart, a failure-propagation timeline, recommendations, and node criticality for scenarios `S0`–`S6`.
   - When served over HTTP(S), it reveals a lightweight **"Run your own what-if"** form (`#wi`) that calls `POST /api/run` with an `X-API-Key` header and prints a one-line text summary.
3. **REST API Layer (`server.ts`)**:
   - Requests pass through `express.json()` and `requireRole(role)` middleware, which validates `X-API-Key`, records an entry in `store.auditLog`, and invokes synchronous domain engines (`runMc`, `buildGraph`, `propagate`, `criticalityTable`, `recommend`).

---

## 2. Existing Technologies

| Layer | Active Runtime Stack | Legacy / Drift Artifacts Still in Repo |
|---|---|---|
| **Runtime** | Node.js `v22.23.5`, TypeScript (`^7.0.2`), `tsx` (`^4.23.16`), ESM (`"type": "module"`) | `deploy/Dockerfile` (`python:3.12-slim`, `gunicorn`), `.github/workflows/ci.yml` (`setup-python@v5`, `pytest`) |
| **Web Framework** | Express (`^5.3.0`) | `README.md` / `deploy/*` reference Flask |
| **Data & Persistence** | In-memory `MemoryStore` (`Map` + `Array`) in `src/twin/db.ts` | `deploy/docker-compose.yml` mounts `/data/twin.db` (`TWIN_DB`) |
| **Simulation & Math** | Pure TypeScript (`mulberry32` PRNG, Box-Muller normals, Lanczos regularized incomplete beta for Student-t, Kahn topological sort) | Python `numpy`, `scipy`, `scikit-learn`, `networkx`, `pandas` removed during runtime migration |
| **Frontend** | Vanilla HTML/CSS/SVG + inline JS in `dashboard/dashboard.html` (no build tool, no framework) | None |
| **Package Management** | `npm` (`package.json`) | Stale `bun.lock` file in workspace root |

---

## 3. Existing Feature Inventory & Module Dependencies

### Module Dependency Graph
```text
server.ts
 ├── src/twin/db.ts          (MemoryStore)
 ├── src/twin/seedData.ts    ──▶ src/twin/model.ts
 ├── src/twin/scenario.ts    (Scenario definitions & validation allowlist)
 ├── src/twin/graph.ts       ──▶ src/twin/model.ts
 ├── src/twin/stats.ts       ──▶ src/twin/sim.ts ──▶ src/twin/model.ts, scenario.ts
 └── src/twin/recommend.ts   ──▶ src/twin/stats.ts, src/twin/graph.ts
```

### Verified Implemented Features
| Module | Verified Capabilities | Limitations |
|---|---|---|
| `src/twin/model.ts` | `TwinModel` with suppliers, materials, products, BOM, routing, workstations; BOM demand explosion (`materialDailyDemand`, `materialDailySd`), material/conversion cost, and unit margin helpers. | Single-echelon BOM only (no sub-assemblies / multi-tier BOM); static machine efficiency and wage rates. |
| `src/twin/seedData.ts` | Synthetic *"Aurelia Industrial Works"* dataset (5 suppliers, 8 materials, 3 products, 3 workstations). | 100% synthetic; no loader for external data sources. |
| `src/twin/scenario.ts` | `Scenario` model and 7 preset scenarios (`S0` Baseline, `S1` Lead-Time Shock, `S2` Mitigation, `S3` Demand Surge +20%, `S4` Workforce Capacity Loss, `S5` Lean Inventory, `S6` Compound Stress). | No persistence for user-created scenarios; no cloning/versioning. |
| `src/twin/sim.ts` | 210-day discrete daily simulation (30-day warmup + 180-day horizon) with common random numbers (CRN), PO pipeline, FG inventory, FIFO shipping, order cancellation (>30d), overtime labor, machine/material/labor bottleneck attribution, holding & late-penalty costs, and rolling 7-day ERP reorder-point re-planning. | Runs synchronously on the main thread; no machine breakdowns/maintenance states; no quality scrap/rework; no multi-tier supplier disruption. |
| `src/twin/stats.ts` | Monte-Carlo runner (`runMc`), Student-t 95% CI (`ci95`), paired comparisons (`pairedCompare` with `delta`, CI, `p_t`, `p_wilcoxon`, `cohens_dz`, `rel_delta`). | `runMc` executes sequentially in a single thread; no caching per scenario hash beyond `S0` (`n=30`). |
| `src/twin/graph.ts` | Directed dependency graph (`supplier -> material -> product -> REVENUE`, `workstation -> product`), severity propagation (`propagate`), and revenue-at-risk criticality ranking (`criticalityTable`). | Hard-dependency max/weighted model only; no partial capacity degradation curves or multi-tier upstream mapping. |
| `src/twin/recommend.ts` | Deterministic rule-based recommendation engine (`recommend`) linking paired scenario deltas, bottleneck shortfalls, and supplier criticality into prioritized actions with quantitative evidence. | Rules only cover `S0`–`S6` patterns + top 2 single-source suppliers; LP shadow-price and ML stock-out hooks from the Python version are absent because `optimize.py` and `bottleneck.py` were not ported. |
| `src/twin/db.ts` | `MemoryStore` for model, scenarios, and append-only audit entries (`recentAudit`). | Non-persistent (wipes on restart); no simulation run history, KPI persistence, or relational queries. |
| `dashboard/dashboard.html` | Interactive scenario tabs (`S0`–`S6`), 4 KPI cards, 2 trajectory SVG charts, lead-time sweep chart, failure propagation timeline bar chart, recommendations list, node criticality table, and basic live `POST /api/run` form. | Pre-baked static `DATA` snapshot for `S0`–`S6` (not fetched dynamically from API); only 3 what-if inputs (`lt`, `dm`, `ss`); API key must be manually typed; `dashboard/index.html` renders empty (`DATA = null`). |

---

## 4. API Inventory

| Method & Path | Auth Role | Status | Description |
|---|---|---|---|
| `GET /health` | Public | Implemented | Liveness check (`{ status: "ok" }`). |
| `GET /` | Public | Implemented | Serves `dashboard/dashboard.html` (or `dashboard/index.html`). |
| `GET /api/scenarios` | `viewer` | Implemented | Lists the 7 hardcoded standard scenarios (`id`, `name`, `description`). |
| `POST /api/run` | `analyst` | Implemented | Executes Monte-Carlo simulation (`2..100` runs) for a preset `scenario_id` or validated inline `scenario` parameters; returns KPI CIs, baseline comparison, and daily series. |
| `GET /api/graph` | `viewer` | Implemented | Returns dependency graph nodes, edges, and node criticality table. |
| `POST /api/propagate` | `analyst` | Implemented | Propagates failure severities (`0..1`) across validated graph node IDs. |
| `GET /api/recommendations` | `viewer` | Implemented | Lazily computes (`n=20`) and caches recommendations across `S0`–`S6` + graph criticality. |
| `GET /api/audit` | `admin` | Implemented | Returns the latest 200 in-memory audit log entries. |

---

## 5. Database Structure

- **Active Runtime**: Pure in-memory `MemoryStore` (`model` object, `scenarios` `Map`, `auditLog` `Array`). Zero durable persistence.
- **Target Schema (from original SQLite DDL, currently unimplemented in Node.js)**:
  - Master data: `supplier`, `material`, `product`, `bom`, `workstation`, `routing`
  - Twin state: `scenario`, `simulation_run`, `kpi_result`, `daily_series`, `graph_edge`, `recommendation`, `audit_log`
- **Gap**: No PostgreSQL/Cloud SQL or SQLite driver, no schema migration tool, no connection pooling, and no multi-tenant isolation.

---

## 6. Test Suite Status & Verification

- **Current Automated Tests**: **0 tests**. `tests/test_twin.py` and `tests/test_ml.py` were removed during the Node.js migration and no JavaScript/TypeScript test suite (`vitest` / `node:test`) has been created yet.
- **Current Build/Lint Checks**:
  - `npm run build` (`tsc`) -> Passes.
  - `npm run lint` (`tsc --noEmit`) -> Passes.
- **Manual Endpoint Verification**: `/health`, `/`, `/api/scenarios`, `/api/run`, `/api/graph`, `/api/propagate`, `/api/recommendations`, `/api/audit` were verified via HTTP `fetch` during migration setup, with RBAC (401/403) and input validation (400) confirmed working.

---

## 7. Security Assessment

1. **Default Dev Keys Fallback Risk (`server.ts:18-20`)**: `getKeys()` automatically activates hardcoded dev keys (`dev-viewer`, `dev-analyst`, `dev-admin`) whenever `TWIN_API_KEYS` is empty and `NODE_ENV !== "production"`. If deployed without `NODE_ENV=production` or `TWIN_API_KEYS`, default admin credentials are exposed.
2. **Static Plaintext API Keys**: Keys are compared as raw strings in `X-API-Key` without cryptographic hashing (SHA-256/bcrypt), key IDs, expiration, or rotation.
3. **Missing Rate Limiting & DoS Exposure**: `POST /api/run` triggers up to 100 full 210-day simulations synchronously per request with no rate limiting or concurrency cap, making the server vulnerable to CPU exhaustion.
4. **No HTTP Security Headers / CORS Policy**: Missing `helmet` headers (CSP, `X-Frame-Options` / `frame-ancestors`, `X-Content-Type-Options`, HSTS) and explicit CORS allowlisting.
5. **Unbounded In-Memory Audit Log (`src/twin/db.ts`)**: `auditLog.push()` grows without bound in memory over long uptimes.
6. **Weak Validation on Nested Maps (`server.ts`)**: Unknown top-level scenario fields are rejected, but nested dictionaries (`supplier_lt_cv`, `demand_mult_by_product`, `headcount_mult`, `cost_mult`, `alt_source`) lack strict numeric range/finite checks and valid entity-ID checks.
7. **Audit Redaction Truncation**: `key.slice(0, 4) + "***"` leaks the first 4 characters of secret API keys in audit logs (e.g., `"dev-***"`).

---

## 8. Performance Bottlenecks

1. **Event-Loop Blocking**: `POST /api/run` (`n=100`) and the first `GET /api/recommendations` call (`6 * 20 = 120` simulations) execute synchronously on Node's single main thread, freezing `/health` and all concurrent users.
2. **No Simulation Caching**: Repeated `POST /api/run` calls with identical scenario payloads recompute from scratch (except `S0` at `n=30`).
3. **Queue Array Shifting (`sim.ts`)**: `queue[p].shift()` and linear scans per day add avoidable overhead during high-backlog stress scenarios.
4. **Uncapped Response Payloads**: `POST /api/run` returns full 210-day arrays for all 8 materials and backlog regardless of client viewport resolution.

---

## 9. Missing Features (Verified vs. Master Vision & Legacy Repo)

- **Unported Original Capabilities**:
  - Linear Programming product-mix optimizer with shadow prices (`optimize.py` -> `product_mix_lp`, `safety_stock_frontier`, `pick_policy`).
  - ML 7-day stock-out predictor & permutation feature importance (`bottleneck.py` -> `train_predictor`, `risk_report`).
  - ERPNext REST connector & historical calibration (`erpnext_connector.py`).
- **Missing Next-Gen Enterprise Capabilities**:
  - Durable relational database + migrations + scenario CRUD/cloning/history.
  - Background job queue / worker-thread execution for Monte-Carlo, sensitivity sweeps, and optimization.
  - AI Intelligence layer (natural-language assistant, anomaly detection, demand forecasting, explainable AI recommendations).
  - Advanced Digital Twin & Manufacturing Intelligence (OEE, downtime, machine-level operational states, predictive maintenance, scheduling, quality/scrap, interactive factory topology).
  - Financial Intelligence (cash-flow simulation, ROI, budget forecasting, full cost breakdown).
  - Supply Chain Intelligence (supplier performance scoring, multi-tier mapping, procurement optimization).
  - Enterprise Integration Adapters (CSV/Excel import, Webhooks, ERPNext/SAP/Odoo/Dynamics/IoT adapters).
  - Enterprise Multi-View SaaS Dashboard (16 operational sections, dynamic API-backed data, theme toggle, loading/error states, non-raw-key session UX).
  - DevOps & CI/CD parity (Dockerfile, docker-compose, GitHub Actions CI updated to Node.js 22 + automated tests).

---

## 10. Technical Debt Summary

1. **Repo-wide Python/Node Split**: `README.md`, `deploy/Dockerfile`, `deploy/docker-compose.yml`, and `.github/workflows/ci.yml` are still configured for Python/Flask/pytest and will fail if run as-is.
2. **Stale Lockfile**: `bun.lock` remains in root alongside npm `package.json`.
3. **Static vs. Live UI Disconnect**: `dashboard/dashboard.html` displays pre-rendered static data from the old Python run instead of live data from the Node.js engine; `dashboard/index.html` is non-functional (`DATA = null`).
4. **Zero Automated Tests**: Complete loss of test coverage after removing Python `tests/`.
5. **No API Versioning or Structured Logging**: Endpoints are unversioned (`/api/*`), logs are raw `console.log`, and error responses lack consistent trace IDs.

---

## 11. Recommended Architecture Improvements & Prioritized Roadmap

See the accompanying prioritized roadmap:
- **Milestone 1 — Foundation, Quality, Security & DevOps Parity**: Automated test suite (`vitest` / `node:test`), `/api/v1/*` versioned router with backward-compatible `/api/*` aliases, strict Zod input validation, security hardening (hashed keys, rate limiting, helmet, strict dev-key gating), structured logging, `/ready` check, persistent database layer (SQLite/PostgreSQL-ready repository pattern with migrations), and updated `Dockerfile` / `ci.yml` / `README.md`.
- **Milestone 2 — Restore & Upgrade Core Intelligence Engines**: Port LP optimizer + safety-stock frontier (`src/twin/optimize.ts`), ML/statistical stock-out risk engine (`src/twin/bottleneck.ts`), worker-thread async job runner for simulations/sweeps, and ERPNext/CSV data ingestion adapters (`src/integrations/*`).
- **Milestone 3 — Advanced Digital Twin, Manufacturing, Supply Chain & Financial Engines**: Machine-level OEE/downtime/predictive-maintenance modeling, supplier risk scoring, multi-tier dependency mapping, cash-flow & ROI financial engine, sensitivity analysis, and scenario comparison/cloning/history APIs.
- **Milestone 4 — Enterprise SaaS Dashboard Redesign & AI Intelligence Layer**: Modular React/TypeScript (or structured modular frontend) Enterprise Control Center covering all operational views (Executive, Digital Twin Topology, Manufacturing/OEE, Supply Chain, Inventory, Workforce, Finance, Scenario Lab, Optimization, AI Insights & Assistant, Integrations, Governance/Audit) with dark/light themes, real backend telemetry, and explainable AI insights (using Gemini API strictly server-side if AI narration/assistant is enabled).
