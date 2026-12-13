import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { TwinGraph } from "./graph.js";
import { Material, Product, Supplier, TwinModel, Workstation } from "./model.js";
import { Recommendation } from "./recommend.js";
import { Scenario, createScenario } from "./scenario.js";

export interface AuditEntry {
  id?: number;
  ts: string;
  actor: string;
  role: string;
  action: string;
  detail: string;
  request_id?: string | null;
}

export interface ApiKeyRecord {
  id: string;
  label: string;
  role: "viewer" | "analyst" | "admin";
  key_hash: string;
  key_prefix: string;
  created_at: string;
  revoked_at: string | null;
}

export interface PersistedRunSummary {
  id: number;
  scenario_id: string;
  seed: number;
  started_at: string;
  engine_version: string;
  actor: string | null;
}

export interface SimulationJobRecord {
  id: string;
  kind: string;
  status: "queued" | "running" | "completed" | "failed";
  payload_json: string;
  result_json: string | null;
  error: string | null;
  created_by: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial_twin_schema",
    sql: `
      CREATE TABLE IF NOT EXISTS supplier(
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        base_lt REAL NOT NULL,
        lt_cv REAL NOT NULL,
        fill REAL NOT NULL DEFAULT 0.985
      );
      CREATE TABLE IF NOT EXISTS material(
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        unit_cost REAL NOT NULL,
        supplier_id TEXT NOT NULL REFERENCES supplier(id),
        moq INTEGER NOT NULL,
        holding_rate REAL NOT NULL DEFAULT 0.22
      );
      CREATE TABLE IF NOT EXISTS product(
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        price REAL NOT NULL,
        mean_demand REAL NOT NULL,
        demand_cv REAL NOT NULL,
        penalty_rate REAL NOT NULL,
        cover_days REAL NOT NULL,
        promise_days INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bom(
        product_id TEXT REFERENCES product(id),
        material_id TEXT REFERENCES material(id),
        qty REAL NOT NULL,
        PRIMARY KEY(product_id, material_id)
      );
      CREATE TABLE IF NOT EXISTS workstation(
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        machines INTEGER,
        hours_per_machine REAL,
        efficiency REAL,
        headcount REAL,
        shift_hours REAL,
        attendance REAL,
        skill_eff REAL,
        wage REAL,
        machine_var_cost REAL,
        ot_cap REAL,
        crew REAL
      );
      CREATE TABLE IF NOT EXISTS routing(
        product_id TEXT REFERENCES product(id),
        workstation_id TEXT REFERENCES workstation(id),
        hours_per_unit REAL NOT NULL,
        PRIMARY KEY(product_id, workstation_id)
      );
      CREATE TABLE IF NOT EXISTS scenario(
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        params_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        created_by TEXT
      );
      CREATE TABLE IF NOT EXISTS simulation_run(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scenario_id TEXT REFERENCES scenario(id),
        seed INTEGER NOT NULL,
        started_at TEXT NOT NULL,
        engine_version TEXT NOT NULL,
        actor TEXT
      );
      CREATE TABLE IF NOT EXISTS kpi_result(
        run_id INTEGER REFERENCES simulation_run(id) ON DELETE CASCADE,
        metric TEXT NOT NULL,
        value REAL NOT NULL,
        PRIMARY KEY(run_id, metric)
      );
      CREATE TABLE IF NOT EXISTS daily_series(
        scenario_id TEXT,
        metric TEXT,
        entity TEXT,
        day INTEGER,
        mean REAL,
        PRIMARY KEY(scenario_id, metric, entity, day)
      );
      CREATE TABLE IF NOT EXISTS graph_edge(
        src TEXT,
        dst TEXT,
        kind TEXT,
        weight REAL,
        PRIMARY KEY(src, dst, kind)
      );
      CREATE TABLE IF NOT EXISTS recommendation(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scenario_id TEXT,
        priority INTEGER,
        title TEXT,
        action TEXT,
        evidence_json TEXT,
        impact TEXT,
        confidence TEXT
      );
      CREATE TABLE IF NOT EXISTS audit_log(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT NOT NULL,
        actor TEXT,
        role TEXT,
        action TEXT,
        detail TEXT,
        request_id TEXT
      );
      CREATE TABLE IF NOT EXISTS api_keys(
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        role TEXT NOT NULL,
        key_hash TEXT NOT NULL UNIQUE,
        key_prefix TEXT NOT NULL,
        created_at TEXT NOT NULL,
        revoked_at TEXT
      );
      CREATE INDEX IF NOT EXISTS ix_kpi_metric ON kpi_result(metric);
      CREATE INDEX IF NOT EXISTS ix_run_scn ON simulation_run(scenario_id);
      CREATE INDEX IF NOT EXISTS ix_audit_ts ON audit_log(id);
    `,
  },
  {
    version: 2,
    name: "simulation_jobs_and_scenario_metadata",
    sql: `
      CREATE TABLE IF NOT EXISTS simulation_jobs(
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        result_json TEXT,
        error TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        started_at TEXT,
        completed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS ix_jobs_created ON simulation_jobs(created_at);
      ALTER TABLE scenario ADD COLUMN is_standard INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE scenario ADD COLUMN updated_at TEXT;
    `,
  },
  {
    version: 3,
    name: "workstation_reliability_imports_and_webhooks",
    sql: `
      ALTER TABLE workstation ADD COLUMN mtbf_days REAL NOT NULL DEFAULT 50;
      ALTER TABLE workstation ADD COLUMN mttr_hours REAL NOT NULL DEFAULT 5;
      ALTER TABLE workstation ADD COLUMN scrap_rate REAL NOT NULL DEFAULT 0.012;
      ALTER TABLE workstation ADD COLUMN pm_interval_days INTEGER NOT NULL DEFAULT 30;
      ALTER TABLE workstation ADD COLUMN pm_duration_hours REAL NOT NULL DEFAULT 2;

      CREATE TABLE IF NOT EXISTS model_imports(
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        provenance TEXT NOT NULL,
        actor TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS webhooks(
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        events_json TEXT NOT NULL,
        secret_hmac TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS webhook_deliveries(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
        event TEXT NOT NULL,
        status_code INTEGER,
        ok INTEGER NOT NULL,
        error TEXT,
        delivered_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ix_webhook_deliv_wid ON webhook_deliveries(webhook_id);
    `,
  },
  {
    version: 4,
    name: "app_runtime_settings",
    sql: `
      CREATE TABLE IF NOT EXISTS app_settings(
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
];

function resolveDbPath(dbPath: string): string {
  if (dbPath === ":memory:") return ":memory:";
  const cwd = path.resolve(process.cwd());
  const resolved = path.resolve(cwd, dbPath);
  const dataRoot = path.resolve("/data");
  const tmpRoot = path.resolve(os.tmpdir());
  const insideCwd =
    resolved === cwd || resolved.startsWith(cwd + path.sep);
  const insideData =
    resolved === dataRoot || resolved.startsWith(dataRoot + path.sep);
  const insideTmp =
    resolved === tmpRoot || resolved.startsWith(tmpRoot + path.sep);
  if (!insideCwd && !insideData && !insideTmp) {
    throw new Error("Database path must remain inside workspace, /data, or temp directory");
  }
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  return resolved;
}

export class TwinDatabase {
  public readonly db: DatabaseSync;

  constructor(dbPath = ":memory:") {
    const target = resolveDbPath(dbPath);
    this.db = new DatabaseSync(target);
    this.db.exec("PRAGMA foreign_keys = ON;");
    if (target !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
    }
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    const appliedRows = this.db
      .prepare("SELECT version FROM schema_migrations")
      .all() as Array<{ version: number }>;
    const applied = new Set(appliedRows.map((r) => r.version));

    for (const m of MIGRATIONS) {
      if (applied.has(m.version)) continue;
      this.db.exec("BEGIN IMMEDIATE;");
      try {
        this.db.exec(m.sql);
        this.db
          .prepare(
            "INSERT INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?)"
          )
          .run(m.version, m.name, new Date().toISOString());
        this.db.exec("COMMIT;");
      } catch (err) {
        this.db.exec("ROLLBACK;");
        throw err;
      }
    }
  }

  healthCheck(): boolean {
    const row = this.db.prepare("SELECT 1 AS ok").get() as { ok: number } | undefined;
    return row?.ok === 1;
  }

  close(): void {
    this.db.close();
  }

  saveModel(m: TwinModel): void {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      for (const table of [
        "routing",
        "bom",
        "workstation",
        "product",
        "material",
        "supplier",
      ]) {
        this.db.exec(`DELETE FROM ${table};`);
      }

      const insSup = this.db.prepare(
        "INSERT INTO supplier(id, name, base_lt, lt_cv, fill) VALUES (?, ?, ?, ?, ?)"
      );
      for (const s of Object.values(m.suppliers)) {
        insSup.run(s.id, s.name, s.base_lt, s.lt_cv, s.fill);
      }

      const insMat = this.db.prepare(
        "INSERT INTO material(id, name, unit_cost, supplier_id, moq, holding_rate) VALUES (?, ?, ?, ?, ?, ?)"
      );
      for (const x of Object.values(m.materials)) {
        insMat.run(x.id, x.name, x.unit_cost, x.supplier, x.moq, x.holding_rate);
      }

      const insProd = this.db.prepare(
        "INSERT INTO product(id, name, price, mean_demand, demand_cv, penalty_rate, cover_days, promise_days) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      );
      for (const p of Object.values(m.products)) {
        insProd.run(
          p.id,
          p.name,
          p.price,
          p.mean_demand,
          p.demand_cv,
          p.penalty_rate,
          p.cover_days,
          p.promise_days
        );
      }

      const insBom = this.db.prepare(
        "INSERT INTO bom(product_id, material_id, qty) VALUES (?, ?, ?)"
      );
      for (const [pid, mats] of Object.entries(m.bom)) {
        for (const [mid, q] of Object.entries(mats)) {
          insBom.run(pid, mid, q);
        }
      }

      const insWs = this.db.prepare(
        "INSERT INTO workstation(id, name, machines, hours_per_machine, efficiency, headcount, shift_hours, attendance, skill_eff, wage, machine_var_cost, ot_cap, crew, mtbf_days, mttr_hours, scrap_rate, pm_interval_days, pm_duration_hours) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      );
      for (const w of Object.values(m.workstations)) {
        insWs.run(
          w.id,
          w.name,
          w.machines,
          w.hours_per_machine,
          w.efficiency,
          w.headcount,
          w.shift_hours,
          w.attendance,
          w.skill_eff,
          w.wage,
          w.machine_var_cost,
          w.ot_cap,
          w.crew,
          w.mtbf_days ?? 50,
          w.mttr_hours ?? 5,
          w.scrap_rate ?? 0.012,
          w.pm_interval_days ?? 30,
          w.pm_duration_hours ?? 2
        );
      }

      const insRoute = this.db.prepare(
        "INSERT INTO routing(product_id, workstation_id, hours_per_unit) VALUES (?, ?, ?)"
      );
      for (const [pid, wss] of Object.entries(m.routing)) {
        for (const [wid, h] of Object.entries(wss)) {
          insRoute.run(pid, wid, h);
        }
      }

      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }

  loadModel(): TwinModel {
    const m = new TwinModel();
    const sups = this.db.prepare("SELECT * FROM supplier").all() as unknown as Supplier[];
    for (const s of sups) m.suppliers[s.id] = { ...s };

    const mats = this.db
      .prepare(
        "SELECT id, name, unit_cost, supplier_id AS supplier, moq, holding_rate FROM material"
      )
      .all() as unknown as Material[];
    for (const mat of mats) m.materials[mat.id] = { ...mat };

    const prods = this.db.prepare("SELECT * FROM product").all() as unknown as Product[];
    for (const p of prods) m.products[p.id] = { ...p };

    const boms = this.db
      .prepare("SELECT product_id, material_id, qty FROM bom")
      .all() as Array<{ product_id: string; material_id: string; qty: number }>;
    for (const r of boms) {
      if (!m.bom[r.product_id]) m.bom[r.product_id] = {};
      m.bom[r.product_id][r.material_id] = r.qty;
    }

    const wss = this.db
      .prepare("SELECT * FROM workstation")
      .all() as unknown as Workstation[];
    for (const w of wss) m.workstations[w.id] = { ...w };

    const routes = this.db
      .prepare("SELECT product_id, workstation_id, hours_per_unit FROM routing")
      .all() as Array<{
      product_id: string;
      workstation_id: string;
      hours_per_unit: number;
    }>;
    for (const r of routes) {
      if (!m.routing[r.product_id]) m.routing[r.product_id] = {};
      m.routing[r.product_id][r.workstation_id] = r.hours_per_unit;
    }
    return m;
  }

  saveScenario(s: Scenario, actor = "system", isStandard = false): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO scenario(id, name, description, params_json, created_at, created_by, is_standard, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           params_json = excluded.params_json,
           updated_at = excluded.updated_at`
      )
      .run(
        s.id,
        s.name,
        s.description,
        JSON.stringify(s),
        now,
        actor,
        isStandard ? 1 : 0,
        now
      );
  }

  listScenarios(): Scenario[] {
    const rows = this.db
      .prepare("SELECT params_json FROM scenario ORDER BY is_standard DESC, id ASC")
      .all() as Array<{ params_json: string }>;
    return rows.map((r) => createScenario(JSON.parse(r.params_json)));
  }

  listScenarioRecords(): Array<{
    scenario: Scenario;
    is_standard: boolean;
    created_at: string;
    created_by: string | null;
    updated_at: string | null;
  }> {
    const rows = this.db
      .prepare(
        "SELECT params_json, is_standard, created_at, created_by, updated_at FROM scenario ORDER BY is_standard DESC, id ASC"
      )
      .all() as Array<{
      params_json: string;
      is_standard: number;
      created_at: string;
      created_by: string | null;
      updated_at: string | null;
    }>;
    return rows.map((r) => ({
      scenario: createScenario(JSON.parse(r.params_json)),
      is_standard: r.is_standard === 1,
      created_at: r.created_at,
      created_by: r.created_by,
      updated_at: r.updated_at,
    }));
  }

  getScenario(id: string): Scenario | null {
    const row = this.db
      .prepare("SELECT params_json FROM scenario WHERE id = ?")
      .get(id) as { params_json: string } | undefined;
    return row ? createScenario(JSON.parse(row.params_json)) : null;
  }

  getScenarioMeta(id: string): { is_standard: boolean } | null {
    const row = this.db
      .prepare("SELECT is_standard FROM scenario WHERE id = ?")
      .get(id) as { is_standard: number } | undefined;
    return row ? { is_standard: row.is_standard === 1 } : null;
  }

  deleteScenario(id: string): boolean {
    const info = this.db
      .prepare("DELETE FROM scenario WHERE id = ? AND is_standard = 0")
      .run(id);
    return Number(info.changes) > 0;
  }

  createJob(id: string, kind: string, payload: unknown, createdBy: string): void {
    this.db
      .prepare(
        "INSERT INTO simulation_jobs(id, kind, status, payload_json, result_json, error, created_by, created_at) VALUES (?, ?, 'queued', ?, NULL, NULL, ?, ?)"
      )
      .run(id, kind, JSON.stringify(payload), createdBy, new Date().toISOString());
  }

  markJobRunning(id: string): void {
    this.db
      .prepare(
        "UPDATE simulation_jobs SET status = 'running', started_at = ? WHERE id = ?"
      )
      .run(new Date().toISOString(), id);
  }

  completeJob(id: string, result: unknown): void {
    this.db
      .prepare(
        "UPDATE simulation_jobs SET status = 'completed', result_json = ?, completed_at = ? WHERE id = ?"
      )
      .run(JSON.stringify(result), new Date().toISOString(), id);
  }

  failJob(id: string, errorMessage: string): void {
    this.db
      .prepare(
        "UPDATE simulation_jobs SET status = 'failed', error = ?, completed_at = ? WHERE id = ?"
      )
      .run(errorMessage.slice(0, 1000), new Date().toISOString(), id);
  }

  getJob(id: string): SimulationJobRecord | null {
    const row = this.db
      .prepare("SELECT * FROM simulation_jobs WHERE id = ?")
      .get(id) as unknown as SimulationJobRecord | undefined;
    return row ?? null;
  }

  listJobs(limit = 50): SimulationJobRecord[] {
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 200);
    return this.db
      .prepare("SELECT * FROM simulation_jobs ORDER BY created_at DESC LIMIT ?")
      .all(safeLimit) as unknown as SimulationJobRecord[];
  }

  recordSimulationRun(
    scenarioId: string,
    seed: number,
    kpis: Record<string, number>,
    actor: string | null = null,
    engineVersion = "1.1.0"
  ): number {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const info = this.db
        .prepare(
          "INSERT INTO simulation_run(scenario_id, seed, started_at, engine_version, actor) VALUES (?, ?, ?, ?, ?)"
        )
        .run(scenarioId, seed, new Date().toISOString(), engineVersion, actor);
      const runId = Number(info.lastInsertRowid);
      const insKpi = this.db.prepare(
        "INSERT INTO kpi_result(run_id, metric, value) VALUES (?, ?, ?)"
      );
      for (const [metric, value] of Object.entries(kpis)) {
        if (Number.isFinite(value)) {
          insKpi.run(runId, metric, value);
        }
      }
      this.db.exec("COMMIT;");
      return runId;
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }

  listRecentRuns(limit = 50): Array<PersistedRunSummary & { kpis: Record<string, number> }> {
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 200);
    const runs = this.db
      .prepare(
        "SELECT id, scenario_id, seed, started_at, engine_version, actor FROM simulation_run ORDER BY id DESC LIMIT ?"
      )
      .all(safeLimit) as unknown as PersistedRunSummary[];
    const getKpis = this.db.prepare(
      "SELECT metric, value FROM kpi_result WHERE run_id = ?"
    );
    return runs.map((r) => {
      const rows = getKpis.all(r.id) as Array<{ metric: string; value: number }>;
      const kpis: Record<string, number> = {};
      for (const row of rows) kpis[row.metric] = row.value;
      return { ...r, kpis };
    });
  }

  saveGraphEdges(g: TwinGraph): void {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db.exec("DELETE FROM graph_edge;");
      const ins = this.db.prepare(
        "INSERT OR REPLACE INTO graph_edge(src, dst, kind, weight) VALUES (?, ?, ?, ?)"
      );
      for (const e of g.edges) {
        ins.run(e.src, e.dst, e.kind, e.weight);
      }
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }

  saveRecommendations(recs: Recommendation[]): void {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db.exec("DELETE FROM recommendation;");
      const ins = this.db.prepare(
        "INSERT INTO recommendation(scenario_id, priority, title, action, evidence_json, impact, confidence) VALUES (?, ?, ?, ?, ?, ?, ?)"
      );
      for (const r of recs) {
        ins.run(
          r.scenario,
          r.priority,
          r.title,
          r.action,
          JSON.stringify(r.evidence),
          r.impact,
          r.confidence
        );
      }
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }

  audit(
    actor: string,
    role: string,
    action: string,
    detail = "",
    requestId: string | null = null
  ): void {
    this.db
      .prepare(
        "INSERT INTO audit_log(ts, actor, role, action, detail, request_id) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(
        new Date().toISOString(),
        actor,
        role,
        action,
        detail.slice(0, 500),
        requestId
      );
    // Keep audit_log bounded to latest 10,000 rows in embedded SQLite
    this.db.exec(
      "DELETE FROM audit_log WHERE id <= (SELECT MAX(id) - 10000 FROM audit_log);"
    );
  }

  recentAudit(limit = 200): AuditEntry[] {
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 500);
    return this.db
      .prepare(
        "SELECT id, ts, actor, role, action, detail, request_id FROM audit_log ORDER BY id DESC LIMIT ?"
      )
      .all(safeLimit) as unknown as AuditEntry[];
  }

  countActiveApiKeys(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM api_keys WHERE revoked_at IS NULL")
      .get() as { cnt: number };
    return row.cnt;
  }

  createApiKey(record: Omit<ApiKeyRecord, "revoked_at">): void {
    this.db
      .prepare(
        "INSERT INTO api_keys(id, label, role, key_hash, key_prefix, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, NULL)"
      )
      .run(
        record.id,
        record.label,
        record.role,
        record.key_hash,
        record.key_prefix,
        record.created_at
      );
  }

  findActiveKeyByHash(keyHash: string): ApiKeyRecord | null {
    const row = this.db
      .prepare(
        "SELECT id, label, role, key_hash, key_prefix, created_at, revoked_at FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL"
      )
      .get(keyHash) as unknown as ApiKeyRecord | undefined;
    return row ?? null;
  }

  listApiKeys(): Array<Omit<ApiKeyRecord, "key_hash">> {
    return this.db
      .prepare(
        "SELECT id, label, role, key_prefix, created_at, revoked_at FROM api_keys ORDER BY created_at DESC"
      )
      .all() as unknown as Array<Omit<ApiKeyRecord, "key_hash">>;
  }

  revokeApiKey(id: string): boolean {
    const info = this.db
      .prepare(
        "UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL"
      )
      .run(new Date().toISOString(), id);
    return Number(info.changes) > 0;
  }

  recordModelImport(
    id: string,
    source: string,
    provenance: string,
    actor: string,
    summary: unknown
  ): void {
    this.db
      .prepare(
        "INSERT INTO model_imports(id, source, provenance, actor, summary_json, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(
        id,
        source,
        provenance,
        actor,
        JSON.stringify(summary),
        new Date().toISOString()
      );
  }

  listModelImports(limit = 25): Array<{
    id: string;
    source: string;
    provenance: string;
    actor: string;
    summary: unknown;
    created_at: string;
  }> {
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 100);
    const rows = this.db
      .prepare(
        "SELECT id, source, provenance, actor, summary_json, created_at FROM model_imports ORDER BY created_at DESC LIMIT ?"
      )
      .all(safeLimit) as Array<{
      id: string;
      source: string;
      provenance: string;
      actor: string;
      summary_json: string;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      source: r.source,
      provenance: r.provenance,
      actor: r.actor,
      summary: JSON.parse(r.summary_json),
      created_at: r.created_at,
    }));
  }

  createWebhook(record: {
    id: string;
    name: string;
    url: string;
    events: string[];
    secret_hmac: string | null;
    created_by: string;
  }): void {
    this.db
      .prepare(
        "INSERT INTO webhooks(id, name, url, events_json, secret_hmac, active, created_by, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)"
      )
      .run(
        record.id,
        record.name,
        record.url,
        JSON.stringify(record.events),
        record.secret_hmac,
        record.created_by,
        new Date().toISOString()
      );
  }

  listWebhooksPublic(): Array<{
    id: string;
    name: string;
    url: string;
    events: string[];
    has_secret: boolean;
    active: boolean;
    created_by: string;
    created_at: string;
  }> {
    const rows = this.db
      .prepare(
        "SELECT id, name, url, events_json, secret_hmac, active, created_by, created_at FROM webhooks ORDER BY created_at DESC"
      )
      .all() as Array<{
      id: string;
      name: string;
      url: string;
      events_json: string;
      secret_hmac: string | null;
      active: number;
      created_by: string;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      url: r.url,
      events: JSON.parse(r.events_json) as string[],
      has_secret: Boolean(r.secret_hmac),
      active: r.active === 1,
      created_by: r.created_by,
      created_at: r.created_at,
    }));
  }

  listActiveWebhooksWithSecret(): Array<{
    id: string;
    name: string;
    url: string;
    events: string[];
    secret_hmac: string | null;
  }> {
    const rows = this.db
      .prepare(
        "SELECT id, name, url, events_json, secret_hmac FROM webhooks WHERE active = 1"
      )
      .all() as Array<{
      id: string;
      name: string;
      url: string;
      events_json: string;
      secret_hmac: string | null;
    }>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      url: r.url,
      events: JSON.parse(r.events_json) as string[],
      secret_hmac: r.secret_hmac,
    }));
  }

  deleteWebhook(id: string): boolean {
    const info = this.db.prepare("DELETE FROM webhooks WHERE id = ?").run(id);
    return Number(info.changes) > 0;
  }

  recordWebhookDelivery(
    webhookId: string,
    event: string,
    statusCode: number | null,
    ok: boolean,
    error: string | null = null
  ): void {
    this.db
      .prepare(
        "INSERT INTO webhook_deliveries(webhook_id, event, status_code, ok, error, delivered_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(
        webhookId,
        event,
        statusCode,
        ok ? 1 : 0,
        error ? error.slice(0, 500) : null,
        new Date().toISOString()
      );
  }

  listWebhookDeliveries(webhookId?: string, limit = 50): Array<{
    id: number;
    webhook_id: string;
    event: string;
    status_code: number | null;
    ok: boolean;
    error: string | null;
    delivered_at: string;
  }> {
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 200);
    const rows = (
      webhookId
        ? this.db
            .prepare(
              "SELECT id, webhook_id, event, status_code, ok, error, delivered_at FROM webhook_deliveries WHERE webhook_id = ? ORDER BY id DESC LIMIT ?"
            )
            .all(webhookId, safeLimit)
        : this.db
            .prepare(
              "SELECT id, webhook_id, event, status_code, ok, error, delivered_at FROM webhook_deliveries ORDER BY id DESC LIMIT ?"
            )
            .all(safeLimit)
    ) as Array<{
      id: number;
      webhook_id: string;
      event: string;
      status_code: number | null;
      ok: number;
      error: string | null;
      delivered_at: string;
    }>;
    return rows.map((r) => ({ ...r, ok: r.ok === 1 }));
  }

  getOrCreateSetting(key: string, factory: () => string): string {
    const row = this.db
      .prepare("SELECT value FROM app_settings WHERE key = ?")
      .get(key) as { value: string } | undefined;
    if (row?.value) return row.value;

    const created = factory();
    this.db
      .prepare(
        "INSERT OR IGNORE INTO app_settings(key, value, updated_at) VALUES (?, ?, ?)"
      )
      .run(key, created, new Date().toISOString());

    const stored = this.db
      .prepare("SELECT value FROM app_settings WHERE key = ?")
      .get(key) as { value: string };
    return stored.value;
  }
}
