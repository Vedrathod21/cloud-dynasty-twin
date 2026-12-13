# 🚀 Cloud Dynasty — Enterprise Operational Digital Twin

> *Beyond Boundaries, Beyond Time.* — Built on Vision, United by Purpose, Defined by Infinity.

[![CI](https://github.com/Vedrathod21/cloud-dynasty-twin/actions/workflows/ci.yml/badge.svg)](https://github.com/Vedrathod21/cloud-dynasty-twin/actions/workflows/ci.yml)

---

## 📌 What is this project?

**Cloud Dynasty** is an **Enterprise Operational Digital Twin** built with TypeScript, Node.js, SQLite, React, and Tailwind CSS. It helps manufacturers, operations engineers, and developers simulate supplier, inventory, production, workforce, and financial dynamics inside a virtual sandbox before implementing real-world operational changes.

All default operational datasets are synthetic (`src/twin/seedData.ts`), allowing anyone to explore disruptions, mitigation playbooks, mathematical optimizations, and AI-grounded diagnostics safely.

---

## 🎯 Problem Statement

Many operations teams, supply-chain analysts, and developers face critical challenges when planning operational changes:

- **Blind decision-making**: Adjusting safety stock, lead times, or machine schedules in production without testing downstream ripple effects leads to unexpected stock-outs and missed orders.
- **Siloed analytics**: Supplier lead-time variance, machine OEE degradation, working capital constraints, and cash-flow impacts are rarely modeled together in one system.
- **Slow what-if analysis**: Spreadsheet models break down under multi-run Monte Carlo uncertainty, multi-tier supplier concentration, and linear programming constraints.
- **Unverified AI answers**: Generic LLM chatbots often fabricate operational metrics when not strictly grounded in live simulation telemetry.

---

## ✨ Features

- **Zero-Barrier Sandbox Explorer**: Visitors can enter immediately as a signed, read/sandbox **Guest Explorer** (`POST /api/v1/auth/guest` + `POST /api/v1/sandbox/run`) with persistent sessions across restarts—while mutations, saved runs, and admin operations remain RBAC-protected.
- **Monte Carlo Digital Twin Engine**: Multi-seed simulation (`S0` Baseline, `S1` Lead-Time Shock, `S2` Dual-Sourcing Mitigation, `S3` Predictive Maintenance, plus custom cloned scenarios) with LRU caching and `worker_threads` background jobs.
- **Manufacturing & OEE Twin Floor**: Workstation and per-machine `Availability × Performance × Quality` modeling, scrap rates, health scores, predictive maintenance schedules, and `machine_down` shock testing.
- **Supply Chain & Dependency Graph**: Supplier risk scorecards, multi-tier concentration mapping, dual-source alternate-split evaluation, and failure propagation across materials and products.
- **Finance, Simplex LP & ML Risk Prediction**:
  - 180-day cash-flow projections, working capital / DIO, and mitigation ROI / NPV / payback calculators.
  - Simplex Linear Programming (`POST /api/v1/optimize/product-mix`) with shadow prices and safety-stock frontier curves.
  - Gradient-boosted 7-day stock-out risk predictor (`POST /api/v1/risk/predict`).
- **Explainable AI Insights & Grounded Analyst**: Deterministic anomaly detection and evidence-backed recommendations (`/api/v1/ai/insights`), plus an optional server-side `@google/genai` analyst (`/api/v1/ai/ask`) that fails closed (`503 AI_NOT_CONFIGURED`) when `GEMINI_API_KEY` is unset.
- **Enterprise Integrations & Security**: SSRF-protected ERPNext sync, RFC-4180 CSV/JSON import/export, HMAC-signed outbound webhooks, SHA-256 hashed API keys, rate limiting, and bounded SQLite audit logs.
- **Cloud Dynasty Brand Architecture**: Celestial Sovereignty design system (`#030509` Infinite Black, `#080F1D` Midnight Navy, `#C8A96B` Dynasty Gold, `#F4F3EF` Eternal Ivory Light Realm contrast, and custom animated emblem).

---

## 🛠️ Tech Stack

| Layer | Technologies |
| --- | --- |
| **Runtime & Backend** | Node.js 22+, TypeScript, Express 5, `worker_threads`, Node built-in `node:sqlite` |
| **Frontend** | React 19, Vite 8, Tailwind CSS v4, Lucide Icons |
| **Optimization & ML** | Custom Monte Carlo discrete-time engine, Simplex LP solver, Gradient-Boosted Risk Model |
| **AI Integration** | `@google/genai` (server-side proxy routes) |
| **Validation & Security** | Zod schemas, SHA-256 API key hashing, HMAC-signed guest tokens & webhooks, SSRF URL guard |
| **Testing & DevOps** | Vitest (`40` automated tests including Master E2E), Docker, GitHub Actions CI |

---

## 📥 Installation

### Prerequisites
- **Node.js** `22.x` or newer (`node:sqlite` built-in support)
- **npm** `10.x` or newer
- *(Optional)* **Docker** for containerized deployment

### Local Setup

```bash
# 1. Clone the repository
git clone https://github.com/Vedrathod21/cloud-dynasty-twin.git
cd cloud-dynasty-twin

# 2. Install dependencies
npm install

# 3. Configure environment variables (optional for local dev)
cp .env.example .env

# 4. Run type checks and full automated test suite
npm run lint
npm test

# 5. Start the development server (Express API + Vite React Control Center)
npm run dev
```

Open **`http://localhost:3000`** in your browser.

---

## 🚀 How to Use

1. **Enter Immediately (Guest Sandbox)**: Click **Enter Sandbox** on the welcome gate to preview the Twin Floor, Supply & ML, Finance & LP, Scenario Lab, AI Insights, and Cloud Dynasty Brand Architecture without needing an API key upfront.
2. **Claim Workspace (Admin Bootstrap)**: On a fresh database without `TWIN_API_KEYS` set, use **Claim Workspace (First-Time Admin)** in the Governance / Sign-in gate (or `POST /api/v1/auth/bootstrap`) to generate your initial `cd_...` admin key and issue scoped `viewer`, `analyst`, or `admin` keys.
3. **Run Simulations & Optimizations**:
   - Trigger Monte Carlo shocks or custom scenarios from **Scenario Lab**.
   - Inspect workstation OEE and failure propagation on **Twin Floor**.
   - Solve optimal product mix and stock-out risk in **Finance & LP** and **Supply & ML**.
   - Review grounded recommendations and ask operational questions in **AI Insights** (configure `GEMINI_API_KEY` in `.env` for live LLM Q&A).
4. **Production / Docker Deployment**:
   ```bash
   npm run build
   npm start
   # Or with Docker Compose:
   docker compose -f deploy/docker-compose.yml up -d --build
   ```

---

## 🏗️ Project Architecture

The project follows a modular, layered architecture:

- **Input Layer:**
  - React 19 Control Center (`client/src/`) for interactive scenario parameters, shock sliders, CSV/JSON uploads, and RBAC authentication (`X-API-Key`, Bearer tokens, or signed Guest Explorer tokens).
  - Zod-validated REST endpoints (`/api/v1/*`) and SSRF-safe external connectors (`src/integrations/csvPort.ts`, `src/integrations/erpnext.ts`).
- **Processing Layer:**
  - Express 5 server (`server.ts`, `src/routes/api.ts`) with security headers, request IDs, sliding-window rate limiters, LRU simulation cache (`src/twin/cache.ts`), and `worker_threads` background job orchestration (`src/twin/jobManager.ts`).
- **Logic Layer:**
  - Core Digital Twin computation engines under `src/twin/`: Monte Carlo simulation (`sim.ts`, `stats.ts`), manufacturing OEE (`manufacturing.ts`), supply-chain risk & multi-tier graph (`supplyChain.ts`, `graph.ts`), financial cash-flow & ROI (`finance.ts`), Simplex LP & frontier optimization (`optimize.ts`), gradient-boosted stock-out ML (`mlRisk.ts`), Tornado sensitivity (`sensitivity.ts`), and explainable AI diagnostics (`aiInsights.ts`).
- **Output Layer:**
  - Persistent SQLite state & audit logs (`src/twin/db.ts`), HMAC-signed outbound webhooks (`src/integrations/webhooks.ts`), RFC-4180 CSV/JSON exports, and the Cloud Dynasty Control Center dashboards & visual charts.

---

## 💡 Why use this project?

- **Safe Experimentation**: Test supply shocks, machine failures, and inventory policies virtually with zero operational risk.
- **End-to-End Integration**: Combines simulation, linear optimization, machine learning, finance, and explainable AI in a single codebase.
- **Production-Grade Engineering**: Built with strict TypeScript, role-based access control, persistent audit trails, SSRF guards, and an automated E2E test suite.
- **Accessible First Experience**: Anyone visiting the app can inspect dashboards and run stateless sandbox simulations immediately without complex onboarding.

---

## ❓ Frequently Asked Questions (FAQ)

### What is this project?
Cloud Dynasty is an Enterprise Operational Digital Twin that models suppliers, raw materials, production lines, workforce capacity, and financial cash flow so teams can test operational changes before executing them.

### Is this project free?
Yes. The codebase is open-source and runs locally on Node.js with SQLite and synthetic seed data at zero cost. Optional features such as the live Gemini Q&A analyst use your own `GEMINI_API_KEY`.

### How can I install it?
Clone the repository, install dependencies with `npm install`, and start the app with `npm run dev` on Node.js 22+. Full instructions and Docker setup are listed in the [Installation](#-installation) section above and in [FAQ.md](FAQ.md).

### Can developers contribute?
Yes! Contributions, bug fixes, simulation improvements, and documentation updates are welcome. Please review [CONTRIBUTING.md](CONTRIBUTING.md) before opening a Pull Request.

### Is it suitable for beginners?
Yes. Beginners can launch the app in seconds, explore the interactive Guest Sandbox UI, and inspect cleanly separated TypeScript modules (`src/twin/`, `client/src/`), while advanced developers can study Simplex LP, gradient-boosted risk prediction, worker threads, and RBAC patterns.

👉 See **[FAQ.md](FAQ.md)** for detailed technical, installation, and contribution answers.

---

## 🤝 Contributing

We welcome community contributions! Read **[CONTRIBUTING.md](CONTRIBUTING.md)** for branching workflow, coding standards, and test verification (`npm run lint`, `npm run build`, `npm test`).

---

## 🐛 Issues and Feedback

Found a bug or have a feature idea? Open a GitHub Issue using our structured **[Bug Report Template](.github/ISSUE_TEMPLATE/bug_report.md)** with reproduction steps, environment details, and logs.

---

## 📄 License

This project is shared as open-source software for learning, research, and practical experimentation. For attribution and project stewardship, see **[AUTHOR/ABOUT.md](AUTHOR/ABOUT.md)**.

---

## ⭐ Support

If you find **Cloud Dynasty** helpful, please consider:
- Starring the repository on GitHub (`Vedrathod21/cloud-dynasty-twin`)
- Sharing feedback via GitHub Issues
- Exploring the author's profile and philosophy in **[AUTHOR/ABOUT.md](AUTHOR/ABOUT.md)**

**GitHub Topics / Keywords:** `digital-twin` · `supply-chain-simulation` · `monte-carlo-simulation` · `operations-research` · `linear-programming` · `predictive-maintenance` · `oee` · `explainable-ai` · `generative-ai` · `gemini-api` · `typescript` · `react` · `nodejs` · `sqlite` · `cloud-dynasty`
