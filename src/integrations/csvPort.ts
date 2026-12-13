import { z } from "zod";
import { ValidationError } from "../middleware/errorHandler.js";
import { Material, Product, Supplier, TwinModel, Workstation } from "../twin/model.js";

export type MasterEntityKind =
  | "suppliers"
  | "materials"
  | "products"
  | "workstations";

const IdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid entity ID");

const SupplierRowSchema = z
  .object({
    id: IdSchema,
    name: z.string().min(1).max(120),
    base_lt: z.coerce.number().min(0.5).max(180),
    lt_cv: z.coerce.number().min(0.01).max(2.0),
    fill: z.coerce.number().min(0.5).max(1.0).default(0.985),
  })
  .strict();

const MaterialRowSchema = z
  .object({
    id: IdSchema,
    name: z.string().min(1).max(120),
    unit_cost: z.coerce.number().positive().max(1_000_000),
    supplier: IdSchema,
    moq: z.coerce.number().int().min(1).max(1_000_000),
    holding_rate: z.coerce.number().min(0.01).max(1.0).default(0.22),
  })
  .strict();

const ProductRowSchema = z
  .object({
    id: IdSchema,
    name: z.string().min(1).max(120),
    price: z.coerce.number().positive().max(10_000_000),
    mean_demand: z.coerce.number().min(0).max(1_000_000),
    demand_cv: z.coerce.number().min(0.01).max(2.0),
    penalty_rate: z.coerce.number().min(0).max(0.5).default(0.004),
    cover_days: z.coerce.number().min(0.5).max(90).default(3.0),
    promise_days: z.coerce.number().int().min(0).max(60).default(2),
  })
  .strict();

const WorkstationRowSchema = z
  .object({
    id: IdSchema,
    name: z.string().min(1).max(120),
    machines: z.coerce.number().int().min(1).max(1000),
    hours_per_machine: z.coerce.number().positive().max(24),
    efficiency: z.coerce.number().min(0.1).max(1.0),
    headcount: z.coerce.number().min(0).max(10000),
    shift_hours: z.coerce.number().positive().max(24),
    attendance: z.coerce.number().min(0.1).max(1.0),
    skill_eff: z.coerce.number().min(0.1).max(1.5),
    wage: z.coerce.number().min(0).max(10000),
    machine_var_cost: z.coerce.number().min(0).max(100000),
    ot_cap: z.coerce.number().min(0).max(1.0),
    crew: z.coerce.number().min(0.1).max(20),
    mtbf_days: z.coerce.number().min(1).max(3650).default(50),
    mttr_hours: z.coerce.number().min(0.1).max(168).default(5),
    scrap_rate: z.coerce.number().min(0).max(0.5).default(0.012),
    pm_interval_days: z.coerce.number().int().min(1).max(365).default(30),
    pm_duration_hours: z.coerce.number().min(0).max(24).default(2),
  })
  .strict();

export function escapeCsvCell(val: unknown): string {
  let str = val === null || val === undefined ? "" : String(val);
  // Neutralize spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeCsv(
  headers: string[],
  rows: Array<Record<string, unknown>>
): string {
  const lines = [headers.map((h) => escapeCsvCell(h)).join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(","));
  }
  return lines.join("\n");
}

export function parseCsvRecords(csvText: string): Array<Record<string, string>> {
  const clean = csvText.replace(/^\uFEFF/, "").trim();
  if (!clean) throw new ValidationError("CSV payload is empty");
  if (clean.length > 512_000) {
    throw new ValidationError("CSV payload exceeds 512KB limit");
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (inQuotes) {
    throw new ValidationError("Malformed CSV: unterminated quoted string");
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);

  if (rows.length < 2) {
    throw new ValidationError("CSV must include a header row and at least one data row");
  }

  const headers = rows[0];
  if (headers.some((h) => !h)) {
    throw new ValidationError("CSV header names must not be empty");
  }

  return rows.slice(1).map((vals, idx) => {
    if (vals.length !== headers.length) {
      throw new ValidationError(
        `CSV row ${idx + 2} column count (${vals.length}) does not match header count (${headers.length})`
      );
    }
    const rec: Record<string, string> = {};
    headers.forEach((h, j) => {
      rec[h] = vals[j];
    });
    return rec;
  });
}

export function exportMasterData(
  model: TwinModel,
  entity: MasterEntityKind | "all",
  format: "csv" | "json"
): { contentType: string; body: string | Record<string, unknown> } {
  if (format === "json") {
    if (entity === "all") {
      return {
        contentType: "application/json",
        body: {
          suppliers: Object.values(model.suppliers),
          materials: Object.values(model.materials),
          products: Object.values(model.products),
          workstations: Object.values(model.workstations),
          bom: model.bom,
          routing: model.routing,
        },
      };
    }
    return {
      contentType: "application/json",
      body: {
        entity,
        rows: Object.values(model[entity]),
      },
    };
  }

  if (entity === "all") {
    throw new ValidationError("CSV export requires a specific entity: suppliers, materials, products, or workstations");
  }

  const rows = Object.values(model[entity]) as Array<Record<string, unknown>>;
  const headerMap: Record<MasterEntityKind, string[]> = {
    suppliers: ["id", "name", "base_lt", "lt_cv", "fill"],
    materials: ["id", "name", "unit_cost", "supplier", "moq", "holding_rate"],
    products: ["id", "name", "price", "mean_demand", "demand_cv", "penalty_rate", "cover_days", "promise_days"],
    workstations: [
      "id",
      "name",
      "machines",
      "hours_per_machine",
      "efficiency",
      "headcount",
      "shift_hours",
      "attendance",
      "skill_eff",
      "wage",
      "machine_var_cost",
      "ot_cap",
      "crew",
      "mtbf_days",
      "mttr_hours",
      "scrap_rate",
      "pm_interval_days",
      "pm_duration_hours",
    ],
  };

  return {
    contentType: "text/csv; charset=utf-8",
    body: serializeCsv(headerMap[entity], rows),
  };
}

export interface MasterDataImportSummary {
  entity: MasterEntityKind;
  dry_run: boolean;
  data_provenance: "HISTORICAL_IMPORT";
  processed: number;
  created: string[];
  updated: string[];
}

export function applyMasterDataImport(
  model: TwinModel,
  input: {
    entity: MasterEntityKind;
    rows?: Array<Record<string, unknown>>;
    csv?: string;
    dry_run?: boolean;
  }
): MasterDataImportSummary {
  const rawRows =
    input.csv !== undefined
      ? parseCsvRecords(input.csv)
      : (input.rows ?? []);

  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    throw new ValidationError("Import payload must include at least one row");
  }
  if (rawRows.length > 500) {
    throw new ValidationError("Import row limit (500) exceeded");
  }

  const created: string[] = [];
  const updated: string[] = [];
  const dryRun = input.dry_run ?? false;

  if (input.entity === "suppliers") {
    const parsed: Supplier[] = rawRows.map((r, i) => {
      const res = SupplierRowSchema.safeParse(r);
      if (!res.success) {
        throw new ValidationError(
          `Invalid supplier row ${i + 1}: ${res.error.issues[0]?.message ?? "invalid"}`
        );
      }
      return res.data;
    });
    for (const s of parsed) {
      if (model.suppliers[s.id]) updated.push(s.id);
      else created.push(s.id);
    }
    if (!dryRun) {
      for (const s of parsed) model.suppliers[s.id] = s;
    }
  } else if (input.entity === "materials") {
    const parsed: Material[] = rawRows.map((r, i) => {
      const res = MaterialRowSchema.safeParse(r);
      if (!res.success) {
        throw new ValidationError(
          `Invalid material row ${i + 1}: ${res.error.issues[0]?.message ?? "invalid"}`
        );
      }
      if (!model.suppliers[res.data.supplier]) {
        throw new ValidationError(
          `Material row ${i + 1} references unknown supplier ${res.data.supplier}`
        );
      }
      return res.data;
    });
    for (const m of parsed) {
      if (model.materials[m.id]) updated.push(m.id);
      else created.push(m.id);
    }
    if (!dryRun) {
      for (const m of parsed) model.materials[m.id] = m;
    }
  } else if (input.entity === "products") {
    const parsed: Product[] = rawRows.map((r, i) => {
      const res = ProductRowSchema.safeParse(r);
      if (!res.success) {
        throw new ValidationError(
          `Invalid product row ${i + 1}: ${res.error.issues[0]?.message ?? "invalid"}`
        );
      }
      return res.data;
    });
    for (const p of parsed) {
      if (model.products[p.id]) updated.push(p.id);
      else created.push(p.id);
    }
    if (!dryRun) {
      for (const p of parsed) model.products[p.id] = p;
    }
  } else {
    const parsed: Workstation[] = rawRows.map((r, i) => {
      const res = WorkstationRowSchema.safeParse(r);
      if (!res.success) {
        throw new ValidationError(
          `Invalid workstation row ${i + 1}: ${res.error.issues[0]?.message ?? "invalid"}`
        );
      }
      return res.data;
    });
    for (const w of parsed) {
      if (model.workstations[w.id]) updated.push(w.id);
      else created.push(w.id);
    }
    if (!dryRun) {
      for (const w of parsed) model.workstations[w.id] = w;
    }
  }

  return {
    entity: input.entity,
    dry_run: dryRun,
    data_provenance: "HISTORICAL_IMPORT",
    processed: rawRows.length,
    created,
    updated,
  };
}
