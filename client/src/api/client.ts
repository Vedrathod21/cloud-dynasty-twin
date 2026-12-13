export type Role = "guest" | "viewer" | "analyst" | "admin";

export interface AuthStatus {
  configured: boolean;
  mode: "env" | "database" | "unclaimed";
  canBootstrap: boolean;
}

export interface IssuedKeyResponse {
  id: string;
  label: string;
  role: Role;
  key_prefix: string;
  api_key: string;
}

export interface ApiKeyRow {
  id: string;
  label: string;
  role: Role;
  created_at: string;
  revoked_at: string | null;
}

export interface ScenarioListItem {
  id: string;
  name: string;
  description: string;
  is_standard: boolean;
  created_at: string;
  updated_at: string;
}

export interface ScenarioDetail {
  id: string;
  name: string;
  description: string;
  shock_day: number;
  supplier_lt: Record<string, number>;
  supplier_lt_cv: Record<string, number>;
  demand_mult: number;
  demand_duration: number;
  demand_mult_by_product: Record<string, number>;
  headcount_mult: Record<string, number>;
  attendance_delta: number;
  cost_mult: Record<string, number>;
  ss_mult: number;
  z: number;
  replan: boolean;
  alt_source: Record<string, [number, number, number]>;
  overtime: boolean;
  machine_down: Record<string, number>;
  maintenance_mode: "baseline" | "reactive" | "predictive";
  scrap_mult: number;
  is_standard?: boolean;
}

export interface KpiStat {
  mean: number;
  sd: number;
  ci_low: number;
  ci_high: number;
  p05: number;
  p50: number;
  p95: number;
}

export interface PairedDelta {
  delta: number;
  ci_low: number;
  ci_high: number;
  p_t: number;
}

export interface BottleneckEntry {
  constraint: string;
  short_units: number;
}

export interface RunResponse {
  run_id: number;
  data_provenance: string;
  cached?: boolean;
  scenario: ScenarioDetail;
  summary: Record<string, KpiStat>;
  baseline: Record<string, KpiStat>;
  comparison: {
    fill_rate: PairedDelta;
    profit: PairedDelta;
    working_capital: PairedDelta;
  };
  bottlenecks: BottleneckEntry[];
  series: {
    backlog: number[];
    base_backlog: number[];
    inv_rm: Record<string, number[]>;
    base_inv_rm: Record<string, number[]>;
  };
}

export interface CompareScenariosResponse {
  data_provenance: string;
  runs: number;
  cached?: boolean;
  baseline_summary: Record<string, KpiStat>;
  scenarios: Array<{
    scenario: { id: string; name: string; description: string };
    summary: Record<string, KpiStat>;
    comparison_vs_baseline: {
      fill_rate: PairedDelta;
      profit: PairedDelta;
      working_capital: PairedDelta;
      avg_backlog: PairedDelta;
    };
    top_bottlenecks: BottleneckEntry[];
  }>;
}

export interface GraphNode {
  id: string;
  kind: string;
  label: string;
  lt?: number;
  daily_revenue?: number;
}

export interface GraphEdge {
  src: string;
  dst: string;
  kind: string;
  weight: number;
}

export interface CriticalityEntry {
  node: string;
  kind: string;
  label: string;
  revenue_share_at_risk: number;
  recovery_days: number | null;
  daily_revenue_at_risk: number;
  products_hit: number;
  downstream_nodes: number;
}

export interface GraphResponse {
  nodes: GraphNode[];
  edges: GraphEdge[];
  criticality: CriticalityEntry[];
}

export type PropagateResponse = Record<
  string,
  { severity: number; hops: number | null; kind: string }
>;

export interface MachineAssessment {
  asset_id: string;
  workstation_id: string;
  workstation_name: string;
  state: string;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  utilization: number;
  health_score: number;
}

export interface WorkstationOeeSummary {
  workstation_id: string;
  name: string;
  machines: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  downtime_hours_180d: number;
  health_score: number;
  mtbf_days: number;
  mttr_hours: number;
  maintenance_priority: "normal" | "elevated" | "urgent";
}

export interface ManufacturingReport {
  data_provenance: string;
  scenario_id: string;
  maintenance_mode: string;
  cached?: boolean;
  plant_oee: {
    availability: number;
    performance: number;
    quality: number;
    oee: number;
    downtime_hours_180d: number;
    scrap_units_180d: number;
    scrap_cost_180d: number;
  };
  workstations: WorkstationOeeSummary[];
  assets: MachineAssessment[];
  pm_schedule: Array<{
    workstation_id: string;
    workstation_name: string;
    recommended_day: number;
    duration_hours: number;
    estimated_downtime_savings_hours: number;
  }>;
}

export interface SupplyChainReport {
  data_provenance: string;
  suppliers: Array<{
    supplier_id: string;
    name: string;
    base_lt: number;
    lt_cv: number;
    fill_reliability: number;
    materials_count: number;
    materials: string[];
    daily_spend: number;
    revenue_share_at_risk: number;
    daily_revenue_at_risk: number;
    products_impacted: number;
    risk_score: number;
    risk_tier: "low" | "moderate" | "high" | "critical";
    mitigation_priority: string;
  }>;
  multi_tier_map: Array<{
    tier2_id: string;
    tier2_name: string;
    commodity_group: string;
    tier1_suppliers: string[];
    materials: string[];
    products: string[];
    concentration_risk: "low" | "moderate" | "high";
  }>;
  concentration_alerts: string[];
}

export interface AltSourceOptimizationReport {
  data_provenance: string;
  supplier_id: string;
  supplier_name: string;
  shocked_lt: number;
  alt_lt: number;
  alt_price_mult: number;
  candidates: Array<{
    alt_share: number;
    fill_rate: number;
    profit: number;
    working_capital: number;
    material_blocked_days: number;
  }>;
  recommended: {
    alt_share: number;
    fill_rate: number;
    profit: number;
    working_capital: number;
    material_blocked_days: number;
  };
}

export interface RiskModelMetrics {
  data_provenance: string;
  model_type: string;
  features: string[];
  rows_train: number;
  rows_test: number;
  positive_rate: number;
  auc: number;
  avg_precision: number;
  rule_baseline_auc: number;
  importance: Record<string, number>;
}

export interface MaterialRiskRow {
  material: string;
  mean_risk: number;
  max_risk: number;
  days_above_50pct: number;
  first_alert_day: number | null;
  peak_day: number | null;
  drivers: {
    min_cover_days: number;
    max_lt_gap_days: number;
    min_ip_to_rop: number;
  };
}

export interface RiskPredictResponse {
  data_provenance: string;
  scenario: { id: string; name: string };
  model_auc: number;
  materials: MaterialRiskRow[];
}

export interface CashflowReport {
  data_provenance: string;
  scenario_id: string;
  cached?: boolean;
  totals: {
    revenue: number;
    operating_profit: number;
    margin_pct: number;
    cash_inflows: number;
    cash_outflows: number;
    net_cashflow: number;
    avg_working_capital: number;
    days_inventory_outstanding: number;
    min_cumulative_cash: number;
  };
  monthly_cashflow: Array<{
    month: number;
    start_day: number;
    end_day: number;
    cash_inflow: number;
    net_cashflow: number;
    cumulative_cashflow: number;
  }>;
}

export interface RoiReport {
  data_provenance: string;
  baseline_scenario_id: string;
  proposed_scenario_id: string;
  annualized: {
    gross_profit_benefit: number;
    net_benefit_after_opex: number;
    working_capital_impact: number;
    roi_pct: number | null;
    payback_months: number | null;
    npv_3yr: number;
  };
  verdict: string;
  rationale: string;
}

export interface ProductMixLpReport {
  data_provenance: string;
  status: string;
  margin_per_day: number;
  plan: Record<string, number>;
  demand: Record<string, number>;
  constraints: Array<{
    name: string;
    capacity: number;
    used: number;
    util: number;
    binding: boolean;
    shadow_price: number;
  }>;
  breakeven_demand_mult: number | null;
}

export interface SafetyStockFrontierReport {
  data_provenance: string;
  scenario_id: string;
  target_fill: number;
  cached?: boolean;
  frontier: Array<{
    ss_mult: number;
    fill_rate: number;
    working_capital: number;
    profit: number;
  }>;
  recommended_policy: {
    ss_mult: number;
    fill_rate: number;
    working_capital: number;
    profit: number;
  };
}

export interface SensitivityReport {
  data_provenance: string;
  scenario_id: string;
  runs_per_point: number;
  cached?: boolean;
  tornado: Array<{
    parameter: string;
    label: string;
    low_label: string;
    high_label: string;
    base_profit: number;
    low_profit: number;
    high_profit: number;
    profit_swing: number;
    low_fill_rate: number;
    high_fill_rate: number;
    fill_swing_pts: number;
  }>;
}

export interface JobSummary {
  id: string;
  kind: string;
  status: "queued" | "running" | "completed" | "failed";
  error: string | null;
  created_by: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  result?: unknown;
}

export interface RecommendationItem {
  scenario: string;
  priority: number;
  title: string;
  action: string;
  evidence: string[];
  impact: string;
  confidence: string;
}

export interface ExplainableInsight {
  id: string;
  domain: string;
  severity: "critical" | "warning" | "opportunity" | "nominal";
  title: string;
  data_provenance: string;
  supporting_data: string[];
  reasoning: string;
  confidence: string;
  expected_impact: string;
  recommended_action: string;
  potential_risks: string;
}

export interface TwinInsightsSnapshot {
  data_provenance: string;
  generated_at: string;
  anomalies: Array<{
    id: string;
    metric: string;
    entity: string;
    observed: string;
    baseline: string;
    severity: "critical" | "warning";
    summary: string;
  }>;
  insights: ExplainableInsight[];
}

export interface AiAssistantAnswer {
  model: string;
  data_provenance: string;
  scenario_id: string;
  answer: string;
  supporting_data: string[];
  reasoning: string;
  confidence_note: string;
  recommended_actions: string[];
  potential_risks: string[];
}

export interface IntegrationsStatus {
  erpnext: {
    configured: boolean;
    base_url: string | null;
    has_credentials: boolean;
    supported_doctypes: string[];
  };
  webhooks_configured: number;
  recent_imports: Array<{
    id: string;
    source: string;
    provenance: string;
    actor: string;
    created_at: string;
  }>;
}

export interface WebhookPublic {
  id: string;
  name: string;
  url: string;
  events: string[];
  active: boolean;
  created_at: string;
}

export interface WebhookDelivery {
  id: string;
  webhook_id: string;
  event: string;
  status_code: number | null;
  success: boolean;
  error: string | null;
  created_at: string;
}

export interface AuditRow {
  id: number;
  ts: string;
  actor: string;
  role: string;
  action: string;
  detail: string;
  request_id: string | null;
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

export class TwinApiClient {
  private currentKey: string;
  private refreshPromise: Promise<string> | null = null;

  constructor(apiKey: string) {
    this.currentKey = apiKey;
  }

  get isGuest(): boolean {
    return this.currentKey.startsWith("gst_");
  }

  private async refreshGuestToken(): Promise<string> {
    if (!this.refreshPromise) {
      this.refreshPromise = TwinApiClient.startGuestSession()
        .then((res) => {
          this.currentKey = res.token;
          return res.token;
        })
        .finally(() => {
          this.refreshPromise = null;
        });
    }
    return this.refreshPromise;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    retryCount = 0
  ): Promise<T> {
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined),
    };
    if (this.currentKey) {
      headers["Authorization"] = `Bearer ${this.currentKey}`;
      headers["X-API-Key"] = this.currentKey;
    }
    if (init.body && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    const res = await fetch(`/api/v1${path}`, {
      ...init,
      headers,
    });

    if (res.status === 401 && this.isGuest && retryCount < 2) {
      await this.refreshGuestToken();
      return this.request<T>(path, init, retryCount + 1);
    }

    const contentType = res.headers.get("content-type") ?? "";
    const data = contentType.includes("application/json")
      ? await res.json()
      : await res.text();

    if (!res.ok) {
      const msg =
        typeof data === "object" && data && "error" in data
          ? String((data as { error: unknown }).error)
          : `Request failed (${res.status})`;
      const code =
        typeof data === "object" && data && "code" in data
          ? String((data as { code: unknown }).code)
          : "HTTP_ERROR";
      throw new ApiClientError(res.status, code, msg);
    }

    return data as T;
  }

  static async getAuthStatus(): Promise<AuthStatus> {
    const res = await fetch("/api/v1/auth/status");
    if (!res.ok) throw new Error("Failed to read workspace auth status");
    return (await res.json()) as AuthStatus;
  }

  static async startGuestSession(): Promise<{
    token: string;
    role: "guest";
    expires_at: string;
  }> {
    const res = await fetch("/api/v1/auth/guest", { method: "POST" });
    if (!res.ok) throw new Error("Failed to initialize guest explorer session");
    return (await res.json()) as {
      token: string;
      role: "guest";
      expires_at: string;
    };
  }

  static async bootstrapAdmin(
    label: string,
    secret?: string
  ): Promise<IssuedKeyResponse> {
    const res = await fetch("/api/v1/auth/bootstrap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(secret ? { label, secret } : { label }),
    });
    const body = await res.json();
    if (!res.ok) {
      throw new ApiClientError(
        res.status,
        body.code ?? "BOOTSTRAP_ERROR",
        body.error ?? "Bootstrap failed"
      );
    }
    return body as IssuedKeyResponse;
  }

  listScenarios() {
    return this.request<ScenarioListItem[]>("/scenarios");
  }

  getScenario(id: string) {
    return this.request<ScenarioDetail>(`/scenarios/${encodeURIComponent(id)}`);
  }

  createScenario(payload: Record<string, unknown>) {
    return this.request<ScenarioDetail>("/scenarios", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  cloneScenario(
    sourceId: string,
    payload: {
      new_id: string;
      new_name?: string;
      description?: string;
      overrides?: Record<string, unknown>;
    }
  ) {
    return this.request<ScenarioDetail>(
      `/scenarios/${encodeURIComponent(sourceId)}/clone`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  }

  deleteScenario(id: string) {
    return this.request<{ deleted: boolean; id: string }>(
      `/scenarios/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
  }

  compareScenarios(scenario_ids: string[], runs = 16) {
    return this.request<CompareScenariosResponse>("/scenarios/compare", {
      method: "POST",
      body: JSON.stringify({ scenario_ids, runs }),
    });
  }

  runSimulation(payload: {
    scenario_id?: string;
    scenario?: Record<string, unknown>;
    runs?: number;
    async?: boolean;
  }) {
    const endpoint = this.isGuest && !payload.async ? "/sandbox/run" : "/run";
    return this.request<RunResponse>(endpoint, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  listRuns(limit = 25) {
    return this.request<
      Array<{ id: number; ts: string; scenario_id: string; actor: string | null }>
    >(`/runs?limit=${limit}`);
  }

  getGraph() {
    return this.request<GraphResponse>("/graph");
  }

  propagateFailures(failures: Record<string, number>) {
    return this.request<PropagateResponse>("/propagate", {
      method: "POST",
      body: JSON.stringify({ failures }),
    });
  }

  getRecommendations() {
    return this.request<RecommendationItem[]>("/recommendations");
  }

  getManufacturingOee(scenario_id?: string) {
    if (!scenario_id || scenario_id === "S0") {
      return this.request<ManufacturingReport>("/manufacturing/oee");
    }
    return this.request<ManufacturingReport>("/manufacturing/oee", {
      method: "POST",
      body: JSON.stringify({ scenario_id, runs: 12 }),
    });
  }

  getSupplyChain() {
    return this.request<SupplyChainReport>("/supply-chain/suppliers");
  }

  optimizeAlternateSource(payload: {
    supplier_id: string;
    shocked_lt?: number;
    alt_lt?: number;
    alt_price_mult?: number;
    runs?: number;
  }) {
    return this.request<AltSourceOptimizationReport>(
      "/supply-chain/alternate-source",
      { method: "POST", body: JSON.stringify(payload) }
    );
  }

  getRiskModel() {
    return this.request<RiskModelMetrics>("/risk/model");
  }

  predictRisk(scenario_id: string) {
    return this.request<RiskPredictResponse>("/risk/predict", {
      method: "POST",
      body: JSON.stringify({ scenario_id }),
    });
  }

  getCashflow(scenario_id: string, dso_days = 15, dpo_days = 15) {
    return this.request<CashflowReport>("/finance/cashflow", {
      method: "POST",
      body: JSON.stringify({ scenario_id, dso_days, dpo_days, runs: 12 }),
    });
  }

  evaluateRoi(payload: {
    baseline_scenario_id: string;
    proposed_scenario_id: string;
    implementation_capex: number;
    monthly_opex: number;
    discount_rate: number;
  }) {
    return this.request<RoiReport>("/finance/roi", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  optimizeProductMix(payload: {
    demand_mult: number;
    overtime: boolean;
    attendance_delta: number;
  }) {
    return this.request<ProductMixLpReport>("/optimize/product-mix", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  safetyStockFrontier(payload: {
    scenario_id: string;
    target_fill: number;
    runs?: number;
  }) {
    return this.request<SafetyStockFrontierReport>("/optimize/safety-stock", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  runSensitivity(payload: {
    scenario_id: string;
    runs?: number;
    grid?: {
      x_param: string;
      y_param: string;
      x_values: number[];
      y_values: number[];
    };
  }) {
    return this.request<SensitivityReport>("/scenarios/sensitivity", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  listJobs() {
    return this.request<JobSummary[]>("/jobs");
  }

  enqueueJob(kind: string, payload: Record<string, unknown>) {
    return this.request<{ job_id: string; kind: string; status: string }>(
      "/jobs",
      { method: "POST", body: JSON.stringify({ kind, payload }) }
    );
  }

  getJob(id: string) {
    return this.request<JobSummary>(`/jobs/${encodeURIComponent(id)}`);
  }

  getAiStatus() {
    return this.request<{ gemini_configured: boolean; model: string }>("/ai/status");
  }

  getAiInsights() {
    return this.request<TwinInsightsSnapshot>("/ai/insights");
  }

  askAi(question: string, scenario_id: string) {
    return this.request<AiAssistantAnswer>("/ai/ask", {
      method: "POST",
      body: JSON.stringify({ question, scenario_id }),
    });
  }

  getIntegrationsStatus() {
    return this.request<IntegrationsStatus>("/integrations/status");
  }

  exportMasterData(entity: string, format: "json" | "csv") {
    return this.request<unknown>(
      `/integrations/export?entity=${encodeURIComponent(entity)}&format=${format}`
    );
  }

  importMasterData(payload: {
    entity: "suppliers" | "materials" | "products" | "workstations";
    csv: string;
    dry_run: boolean;
  }) {
    return this.request<{
      entity: string;
      dry_run: boolean;
      processed: number;
      warnings: string[];
    }>("/integrations/import", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  syncErpNext(dry_run: boolean) {
    return this.request<{
      dry_run: boolean;
      mode: string;
      calibrations: unknown[];
    }>("/integrations/erpnext/sync", {
      method: "POST",
      body: JSON.stringify({ dry_run }),
    });
  }

  listWebhooks() {
    return this.request<{
      webhooks: WebhookPublic[];
      recent_deliveries: WebhookDelivery[];
    }>("/integrations/webhooks");
  }

  createWebhook(payload: { name: string; url: string; events: string[] }) {
    return this.request<WebhookPublic>("/integrations/webhooks", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  testWebhook(id: string) {
    return this.request<{ delivered: boolean; status_code: number | null }>(
      `/integrations/webhooks/${encodeURIComponent(id)}/test`,
      { method: "POST" }
    );
  }

  deleteWebhook(id: string) {
    return this.request<{ deleted: boolean }>(
      `/integrations/webhooks/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
  }

  listApiKeys() {
    return this.request<ApiKeyRow[]>("/auth/keys");
  }

  createApiKey(label: string, role: Role) {
    return this.request<IssuedKeyResponse>("/auth/keys", {
      method: "POST",
      body: JSON.stringify({ label, role }),
    });
  }

  revokeApiKey(id: string) {
    return this.request<{ revoked: boolean }>(`/auth/keys/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  listAudit(limit = 50) {
    return this.request<AuditRow[]>(`/audit?limit=${limit}`);
  }
}
