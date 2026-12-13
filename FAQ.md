# 🧑‍🔬 Frequently Asked Questions (FAQ) — Cloud Dynasty

Find quick answers to general, installation, technical, and contribution questions about **Cloud Dynasty — Enterprise Operational Digital Twin**.

---

## General Questions

### What is Cloud Dynasty?
**Cloud Dynasty** is an Enterprise Operational Digital Twin platform that simulates a manufacturer's end-to-end operations—including suppliers, raw material inventory, production workstations, OEE, workforce utilization, and 180-day financials—before real-world changes are rolled out.

### Why was this project created?
Operational teams often lack a unified, risk-free environment to test what happens when a Tier-1 supplier delays shipments, a machine goes down, or safety-stock levels change. Cloud Dynasty was created to unify Monte Carlo simulation, Simplex LP optimization, ML stock-out forecasting, financial ROI analysis, and explainable AI diagnostics in one cohesive TypeScript platform.

### Who can use this project?
- **Operations & Supply-Chain Analysts** testing resilience playbooks (`S0`–`S3` and custom scenarios).
- **Students & Learners** exploring digital twins, operations research, and full-stack TypeScript architecture.
- **Software & AI Engineers** studying grounded LLM integration (`@google/genai`), RBAC, SQLite persistence, and worker-thread job queues.

---

## Installation Questions

### How do I install this project?
1. Clone the repository: `git clone https://github.com/Vedrathod21/cloud-dynasty-twin.git`
2. Navigate into the directory: `cd cloud-dynasty-twin`
3. Install packages: `npm install`
4. Start the app: `npm run dev`
5. Open `http://localhost:3000` in your browser.

### What are the requirements?
- **Node.js `>= 22.0.0`** (required for built-in `node:sqlite` support)
- **npm `>= 10.0.0`**
- **Modern Web Browser** (Chrome, Firefox, Edge, Safari)
- *(Optional)* **Docker** for container builds (`deploy/Dockerfile`)
- *(Optional)* **Gemini API Key** (`GEMINI_API_KEY` in `.env`) if you want live AI Q&A in addition to built-in deterministic insights.

---

## Technical Questions

### Which technologies are used?
- **Backend**: Node.js 22, TypeScript, Express 5, `node:sqlite`, `worker_threads`, Zod
- **Frontend**: React 19, Vite 8, Tailwind CSS v4, Lucide Icons
- **Quantitative & AI Engines**: Discrete-time Monte Carlo simulator, Simplex Linear Programming solver, Gradient-Boosted 7-day stock-out risk model, and `@google/genai`
- **Testing & CI**: Vitest, TypeScript strict compiler checks, Docker, GitHub Actions

### Can I modify the source code?
Yes! The codebase is cleanly modularized into simulation/analytics engines (`src/twin/`), API routes & middleware (`src/routes/`, `src/middleware/`), integrations (`src/integrations/`), and React views (`client/src/views/`). You can customize seed data in `src/twin/seedData.ts`, add scenarios, or extend dashboards freely.

### Does it support APIs?
Yes. Every capability in the Control Center is backed by versioned REST APIs under `/api/v1/*` (with `/api/*` aliases), secured with Role-Based Access Control (`guest`, `viewer`, `analyst`, `admin`) via `X-API-Key` or `Authorization: Bearer <token>`. It also supports RFC-4180 CSV/JSON import/export, ERPNext sync, and HMAC-signed webhooks.

---

## Contribution Questions

### How can I contribute?
1. Fork the repository on GitHub.
2. Create a feature or fix branch from `main`.
3. Make your changes and verify with `npm run lint`, `npm run build`, and `npm test`.
4. Open a Pull Request describing your changes.

Full guidelines are available in **[CONTRIBUTING.md](CONTRIBUTING.md)**.

### How can I report bugs?
Please open an issue on GitHub using the structured **[Bug Report Template](.github/ISSUE_TEMPLATE/bug_report.md)** and include steps to reproduce, expected vs. actual behavior, environment details, and error logs.

---

## Support

If you need help or want to collaborate:
- Check existing documentation in [README.md](README.md), [CODEBASE_AUDIT.md](CODEBASE_AUDIT.md), and [CHANGELOG.md](CHANGELOG.md).
- Open a GitHub Issue on `Vedrathod21/cloud-dynasty-twin`.
- Connect with the author via **[AUTHOR/ABOUT.md](AUTHOR/ABOUT.md)**.
