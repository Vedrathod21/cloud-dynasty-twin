# Cloud Dynasty — Enterprise Operational Digital Twin

Simulates supplier, inventory, production, workforce, and financial dynamics of a manufacturer before operational changes are implemented. All default dataset values are synthetic (`src/twin/seedData.ts`).

## Quick Start (Local Development)

```bash
npm install
npm run lint     # TypeScript check (server + React client)
npm test         # Vitest automated suite
npm run build    # Build server JS + Vite React bundle
npm run dev      # Express + Vite Control Center on http://0.0.0.0:3000
```

## Authentication Setup

Protected API endpoints require an `X-API-Key` (or `Authorization: Bearer <key>`) header with RBAC roles (`viewer` < `analyst` < `admin`).

- **Environment keys**: Set `TWIN_API_KEYS="key1:viewer,key2:analyst,key3:admin"` in your environment.
- **First-run bootstrap**: When `TWIN_API_KEYS` is unset and no keys exist in SQLite, claim the workspace in the Control Center login view or call `POST /api/v1/auth/bootstrap` once to issue an initial admin key (stored as a SHA-256 hash in SQLite). Admins can then manage keys via `/api/v1/auth/keys` or the Governance tab.

## API Overview (`/api/v1/*`)

- `GET /health` & `GET /ready` — Liveness & readiness probes
- `GET /api/v1/auth/status`, `POST /api/v1/auth/bootstrap`, `GET/POST/DELETE /api/v1/auth/keys` — Auth & key lifecycle
- `GET/POST/DELETE /api/v1/scenarios`, `POST /api/v1/scenarios/:id/clone`, `POST /api/v1/scenarios/compare`, `POST /api/v1/scenarios/sensitivity` — Scenario management, comparison, and Tornado/2D sensitivity analysis
- `POST /api/v1/run`, `GET /api/v1/runs` — Monte-Carlo simulation (LRU-cached sync or `async: true` worker job) & persisted run history
- `POST /api/v1/jobs`, `GET /api/v1/jobs`, `GET /api/v1/jobs/:id` — Background `worker_threads` job queue (`run_mc`, `safety_stock_frontier`, `lead_time_sweep`, `scenario_compare`, `sensitivity_analysis`)
- `GET/POST /api/v1/manufacturing/oee` — Workstation & per-machine OEE (`Availability × Performance × Quality`), downtime, scrap, health scoring, and PM schedule
- `POST /api/v1/finance/cashflow`, `POST /api/v1/finance/roi` — 180-day cash-flow projection, working capital / DIO, and mitigation ROI / payback / NPV
- `GET /api/v1/supply-chain/suppliers`, `POST /api/v1/supply-chain/alternate-source` — Supplier risk scorecards, multi-tier concentration map, and dual-source split optimization
- `POST /api/v1/optimize/product-mix`, `POST /api/v1/optimize/safety-stock` — Simplex LP optimizer (shadow prices, binding constraints, break-even) & safety-stock frontier
- `GET /api/v1/risk/model`, `POST /api/v1/risk/predict` — Gradient-boosted 7-day stock-out predictor & per-material risk report
- `GET /api/v1/graph`, `POST /api/v1/propagate` — Dependency graph criticality & downstream failure propagation
- `GET /api/v1/ai/status`, `GET /api/v1/ai/insights`, `POST /api/v1/ai/ask` — Deterministic explainable insights + anomaly detection & server-side Gemini grounded analyst (`GEMINI_API_KEY`)
- `GET /api/v1/integrations/status`, `GET /api/v1/integrations/export`, `POST /api/v1/integrations/import`, `POST /api/v1/integrations/erpnext/sync`, `GET/POST/DELETE /api/v1/integrations/webhooks`, `POST /api/v1/integrations/webhooks/:id/test` — SSRF-safe ERPNext calibration, RFC-4180 CSV/JSON master-data import/export, and HMAC-signed webhooks
- `GET /api/v1/recommendations` — Evidence-backed recommendations (simulation + graph + LP + ML)
- `GET /api/v1/audit` (`admin`) — Bounded audit log

Unversioned `/api/*` aliases remain mounted for backward compatibility.

## Production Deployment

```bash
cp .env.example .env
# Configure TWIN_API_KEYS in .env (never deploy without configured keys or completed bootstrap)
# Optional server-side Gemini assistant key: GEMINI_API_KEY
# Optional ERPNext / Webhook allowlist: ERPNEXT_URL, ERPNEXT_KEY, ERPNEXT_SECRET, ALLOWED_INTEGRATION_HOSTS
docker compose -f deploy/docker-compose.yml up -d --build
```

## Architecture & Audit

See `CODEBASE_AUDIT.md` for the full codebase intelligence audit and development roadmap, and `CHANGELOG.md` for release history.
