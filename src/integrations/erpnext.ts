import { AppConfig } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";
import { TwinModel } from "../twin/model.js";
import { assertSafeOutboundUrl } from "./urlGuard.js";

export interface ErpNextStatus {
  configured: boolean;
  base_url: string | null;
  has_credentials: boolean;
  supported_doctypes: string[];
}

export interface ErpNextCalibrationSummary {
  data_provenance: "HISTORICAL_IMPORT";
  dry_run: boolean;
  source_url: string;
  records_fetched: {
    items: number;
    purchase_orders: number;
    sales_orders: number;
    workstations: number;
  };
  calibrations: Array<{
    entity_type: "supplier" | "material" | "product" | "workstation";
    id: string;
    field: string;
    previous_value: number;
    calibrated_value: number;
  }>;
}

export function getErpNextStatus(config: AppConfig): ErpNextStatus {
  const hasUrl = config.ERPNEXT_URL.trim().length > 0;
  const hasCreds =
    config.ERPNEXT_KEY.trim().length > 0 &&
    config.ERPNEXT_SECRET.trim().length > 0;

  let safeHost: string | null = null;
  if (hasUrl) {
    try {
      const u = new URL(config.ERPNEXT_URL.trim());
      safeHost = `${u.protocol}//${u.host}`;
    } catch {
      safeHost = "invalid_url";
    }
  }

  return {
    configured: hasUrl && hasCreds,
    base_url: safeHost,
    has_credentials: hasCreds,
    supported_doctypes: ["Item", "Purchase Order", "Sales Order", "Workstation"],
  };
}

async function fetchErpResource(
  baseUrl: URL,
  doctype: string,
  fields: string[],
  headers: Record<string, string>,
  fetchImpl: typeof fetch
): Promise<Array<Record<string, unknown>>> {
  const endpoint = new URL(
    `/api/resource/${encodeURIComponent(doctype)}`,
    baseUrl
  );
  endpoint.searchParams.set("fields", JSON.stringify(fields));
  endpoint.searchParams.set("limit_page_length", "200");

  const res = await fetchImpl(endpoint.toString(), {
    method: "GET",
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new AppError(
      502,
      "ERPNEXT_UPSTREAM_ERROR",
      `ERPNext returned HTTP ${res.status} for ${doctype}`
    );
  }
  const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
  return Array.isArray(json.data) ? json.data : [];
}

export async function pullErpNextCalibration(
  config: AppConfig,
  model: TwinModel,
  options: { dry_run?: boolean; fetchImpl?: typeof fetch } = {}
): Promise<ErpNextCalibrationSummary> {
  const rawUrl = config.ERPNEXT_URL.trim();
  const key = config.ERPNEXT_KEY.trim();
  const secret = config.ERPNEXT_SECRET.trim();

  if (!rawUrl || !key || !secret) {
    throw new AppError(
      503,
      "ERPNEXT_NOT_CONFIGURED",
      "ERPNext integration is not configured. Set ERPNEXT_URL, ERPNEXT_KEY, and ERPNEXT_SECRET on the server."
    );
  }

  const baseUrl = await assertSafeOutboundUrl(rawUrl, {
    allowedHostsCsv: config.ALLOWED_INTEGRATION_HOSTS,
  });

  const fetchImpl = options.fetchImpl ?? fetch;
  const authHeaders = {
    Authorization: `token ${key}:${secret}`,
    Accept: "application/json",
  };

  const [items, purchaseOrders, salesOrders, workstations] = await Promise.all([
    fetchErpResource(
      baseUrl,
      "Item",
      ["item_code", "valuation_rate", "min_order_qty"],
      authHeaders,
      fetchImpl
    ),
    fetchErpResource(
      baseUrl,
      "Purchase Order",
      ["supplier", "transaction_date", "schedule_date"],
      authHeaders,
      fetchImpl
    ),
    fetchErpResource(
      baseUrl,
      "Sales Order",
      ["transaction_date", "total_qty"],
      authHeaders,
      fetchImpl
    ),
    fetchErpResource(
      baseUrl,
      "Workstation",
      ["workstation_name", "hour_rate"],
      authHeaders,
      fetchImpl
    ),
  ]);

  const dryRun = options.dry_run ?? false;
  const calibrations: ErpNextCalibrationSummary["calibrations"] = [];

  // Calibrate matching material unit costs from ERPNext Item valuation_rate
  for (const row of items) {
    const code = String(row.item_code ?? "");
    const rate = Number(row.valuation_rate);
    const mat = model.materials[code];
    if (mat && Number.isFinite(rate) && rate > 0 && Math.abs(rate - mat.unit_cost) > 0.01) {
      calibrations.push({
        entity_type: "material",
        id: mat.id,
        field: "unit_cost",
        previous_value: mat.unit_cost,
        calibrated_value: Number(rate.toFixed(2)),
      });
      if (!dryRun) mat.unit_cost = Number(rate.toFixed(2));
    }
  }

  // Calibrate supplier lead time mean and CV from Purchase Order dates
  const ltSamples = new Map<string, number[]>();
  for (const po of purchaseOrders) {
    const supId = String(po.supplier ?? "");
    if (!model.suppliers[supId]) continue;
    const t0 = Date.parse(String(po.transaction_date ?? ""));
    const t1 = Date.parse(String(po.schedule_date ?? ""));
    if (!Number.isFinite(t0) || !Number.isFinite(t1)) continue;
    const days = Math.max(1, (t1 - t0) / 86_400_000);
    if (!ltSamples.has(supId)) ltSamples.set(supId, []);
    ltSamples.get(supId)!.push(days);
  }
  for (const [supId, samples] of ltSamples.entries()) {
    const sup = model.suppliers[supId];
    if (!sup || samples.length === 0) continue;
    const meanLt = Number(
      (samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(2)
    );
    if (Math.abs(meanLt - sup.base_lt) > 0.05) {
      calibrations.push({
        entity_type: "supplier",
        id: supId,
        field: "base_lt",
        previous_value: sup.base_lt,
        calibrated_value: meanLt,
      });
      if (!dryRun) sup.base_lt = meanLt;
    }
  }

  // Calibrate workstation variable machine cost if matching Workstation hour_rate provided
  for (const wsRow of workstations) {
    const id = String(wsRow.workstation_name ?? "");
    const rate = Number(wsRow.hour_rate);
    const ws = model.workstations[id];
    if (ws && Number.isFinite(rate) && rate > 0 && Math.abs(rate - ws.machine_var_cost) > 0.01) {
      calibrations.push({
        entity_type: "workstation",
        id: ws.id,
        field: "machine_var_cost",
        previous_value: ws.machine_var_cost,
        calibrated_value: Number(rate.toFixed(2)),
      });
      if (!dryRun) ws.machine_var_cost = Number(rate.toFixed(2));
    }
  }

  return {
    data_provenance: "HISTORICAL_IMPORT",
    dry_run: dryRun,
    source_url: `${baseUrl.protocol}//${baseUrl.host}`,
    records_fetched: {
      items: items.length,
      purchase_orders: purchaseOrders.length,
      sales_orders: salesOrders.length,
      workstations: workstations.length,
    },
    calibrations,
  };
}
