import { z } from "zod";
import { TwinModel } from "../twin/model.js";
import { ValidationError } from "./errorHandler.js";

const SensitivityParamSchema = z.enum([
  "demand_mult",
  "ss_mult",
  "supplier_lt_apex",
  "supplier_lt_elec",
  "headcount_mult_assy",
  "machine_down_cnc",
]);

export function buildValidationSchemas(model: TwinModel) {
  const checkSupplierKeys = (rec: Record<string, unknown> | undefined) =>
    !rec || Object.keys(rec).every((k) => k in model.suppliers);
  const checkMaterialKeys = (rec: Record<string, unknown> | undefined) =>
    !rec || Object.keys(rec).every((k) => k in model.materials);
  const checkProductKeys = (rec: Record<string, unknown> | undefined) =>
    !rec || Object.keys(rec).every((k) => k in model.products);
  const checkWorkstationKeys = (rec: Record<string, unknown> | undefined) =>
    !rec || Object.keys(rec).every((k) => k in model.workstations);

  const scenarioParamsSchema = z
    .object({
      id: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid scenario ID format")
        .optional(),
      name: z.string().min(1).max(120).optional(),
      description: z.string().max(1000).optional(),
      shock_day: z.number().int().min(0).max(209).optional(),
      supplier_lt: z
        .record(z.string(), z.number().min(1).max(120))
        .refine(checkSupplierKeys, {
          message: "Unknown supplier ID in supplier_lt",
        })
        .optional(),
      supplier_lt_cv: z
        .record(z.string(), z.number().min(0.01).max(2.0))
        .refine(checkSupplierKeys, {
          message: "Unknown supplier ID in supplier_lt_cv",
        })
        .optional(),
      demand_mult: z.number().min(0.1).max(3.0).optional(),
      demand_duration: z.number().int().min(1).max(1_000_000_000).optional(),
      demand_mult_by_product: z
        .record(z.string(), z.number().min(0.1).max(5.0))
        .refine(checkProductKeys, {
          message: "Unknown product ID in demand_mult_by_product",
        })
        .optional(),
      headcount_mult: z
        .record(z.string(), z.number().min(0.1).max(3.0))
        .refine(checkWorkstationKeys, {
          message: "Unknown workstation ID in headcount_mult",
        })
        .optional(),
      attendance_delta: z.number().min(-0.5).max(0.2).optional(),
      cost_mult: z
        .record(z.string(), z.number().min(0.2).max(5.0))
        .refine(checkMaterialKeys, {
          message: "Unknown material ID in cost_mult",
        })
        .optional(),
      ss_mult: z.number().min(0.1).max(5.0).optional(),
      z: z.number().min(0.0).max(4.0).optional(),
      replan: z.boolean().optional(),
      alt_source: z
        .record(
          z.string(),
          z.tuple([
            z.number().min(0).max(1),
            z.number().min(1).max(120),
            z.number().min(0.5).max(3.0),
          ])
        )
        .refine(checkSupplierKeys, {
          message: "Unknown supplier ID in alt_source",
        })
        .optional(),
      overtime: z.boolean().optional(),
      machine_down: z
        .record(z.string(), z.number().min(0).max(0.95))
        .refine(checkWorkstationKeys, {
          message: "Unknown workstation ID in machine_down",
        })
        .optional(),
      maintenance_mode: z.enum(["baseline", "reactive", "predictive"]).optional(),
      scrap_mult: z.number().min(0.1).max(5.0).optional(),
    })
    .strict();

  const runRequestSchema = z
    .object({
      runs: z.number().int().min(2).max(500).optional(),
      async: z.boolean().optional(),
      scenario_id: z.string().min(1).max(64).optional(),
      scenario: scenarioParamsSchema.optional(),
    })
    .strict();

  const createScenarioSchema = scenarioParamsSchema.extend({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid scenario ID format"),
    name: z.string().min(1).max(120),
  });

  const cloneScenarioSchema = z
    .object({
      new_id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid scenario ID format"),
      new_name: z.string().min(1).max(120).optional(),
      description: z.string().max(1000).optional(),
      overrides: scenarioParamsSchema.omit({ id: true }).optional(),
    })
    .strict();

  const compareScenariosSchema = z
    .object({
      scenario_ids: z.array(z.string().min(1).max(64)).min(2).max(7),
      runs: z.number().int().min(2).max(100).optional(),
    })
    .strict();

  const productMixLpSchema = z
    .object({
      demand_mult: z.number().min(0.1).max(5.0).default(1.0),
      headcount_mult: z
        .record(z.string(), z.number().min(0.1).max(3.0))
        .refine(checkWorkstationKeys, {
          message: "Unknown workstation ID in headcount_mult",
        })
        .optional(),
      attendance_delta: z.number().min(-0.5).max(0.2).default(0.0),
      overtime: z.boolean().default(true),
    })
    .strict();

  const safetyStockFrontierSchema = z
    .object({
      scenario_id: z.string().min(1).max(64).optional(),
      scenario: scenarioParamsSchema.optional(),
      mults: z
        .array(z.number().min(0).max(5))
        .min(2)
        .max(15)
        .optional(),
      target_fill: z.number().min(0.5).max(0.999).default(0.97),
      runs: z.number().int().min(2).max(40).default(15),
    })
    .strict();

  const riskPredictSchema = z
    .object({
      scenario_id: z.string().min(1).max(64).optional(),
      scenario: scenarioParamsSchema.optional(),
      seed: z.number().int().min(0).max(1_000_000).default(1000),
    })
    .strict();

  const oeeRequestSchema = z
    .object({
      scenario_id: z.string().min(1).max(64).optional(),
      scenario: scenarioParamsSchema.optional(),
      runs: z.number().int().min(2).max(40).default(12),
    })
    .strict();

  const cashflowRequestSchema = z
    .object({
      scenario_id: z.string().min(1).max(64).optional(),
      scenario: scenarioParamsSchema.optional(),
      runs: z.number().int().min(2).max(40).default(12),
      dso_days: z.number().int().min(0).max(90).default(15),
      dpo_days: z.number().int().min(0).max(90).default(15),
    })
    .strict();

  const roiRequestSchema = z
    .object({
      baseline_scenario_id: z.string().min(1).max(64).default("S1"),
      proposed_scenario_id: z.string().min(1).max(64).optional(),
      proposed_scenario: scenarioParamsSchema.optional(),
      runs: z.number().int().min(2).max(40).default(12),
      implementation_capex: z.number().min(0).max(50_000_000).default(50_000),
      monthly_opex: z.number().min(0).max(5_000_000).default(2_000),
      discount_rate: z.number().min(0).max(0.4).default(0.08),
    })
    .strict();

  const altSourceOptSchema = z
    .object({
      supplier_id: z
        .string()
        .refine((id) => id in model.suppliers, {
          message: "Unknown supplier ID",
        })
        .default("SUP-APEX"),
      shocked_lt: z.number().min(1).max(120).optional(),
      alt_lt: z.number().min(1).max(120).optional(),
      alt_price_mult: z.number().min(0.5).max(3.0).default(1.1),
      shares: z.array(z.number().min(0).max(1)).min(2).max(10).optional(),
      runs: z.number().int().min(2).max(30).default(10),
      replan: z.boolean().default(false),
    })
    .strict();

  const sensitivityGridSchema = z
    .object({
      x_param: SensitivityParamSchema,
      y_param: SensitivityParamSchema,
      x_values: z.array(z.number().min(0).max(120)).min(2).max(6),
      y_values: z.array(z.number().min(0).max(120)).min(2).max(6),
    })
    .strict();

  const sensitivityRequestSchema = z
    .object({
      scenario_id: z.string().min(1).max(64).optional(),
      scenario: scenarioParamsSchema.optional(),
      runs: z.number().int().min(2).max(30).default(6),
      async: z.boolean().optional(),
      grid: sensitivityGridSchema.optional(),
    })
    .strict();

  const createJobSchema = z.discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("run_mc"),
        payload: runRequestSchema.omit({ async: true }),
      })
      .strict(),
    z
      .object({
        kind: z.literal("safety_stock_frontier"),
        payload: safetyStockFrontierSchema,
      })
      .strict(),
    z
      .object({
        kind: z.literal("lead_time_sweep"),
        payload: z
          .object({
            supplier_id: z
              .string()
              .refine((id) => id in model.suppliers, {
                message: "Unknown supplier ID",
              })
              .default("SUP-APEX"),
            lead_times: z
              .array(z.number().min(1).max(120))
              .min(2)
              .max(15)
              .optional(),
            runs: z.number().int().min(2).max(40).default(15),
          })
          .strict(),
      })
      .strict(),
    z
      .object({
        kind: z.literal("scenario_compare"),
        payload: compareScenariosSchema,
      })
      .strict(),
    z
      .object({
        kind: z.literal("sensitivity_analysis"),
        payload: sensitivityRequestSchema.omit({ async: true }),
      })
      .strict(),
  ]);

  return {
    runRequestSchema,
    createScenarioSchema,
    cloneScenarioSchema,
    compareScenariosSchema,
    productMixLpSchema,
    safetyStockFrontierSchema,
    riskPredictSchema,
    oeeRequestSchema,
    cashflowRequestSchema,
    roiRequestSchema,
    altSourceOptSchema,
    sensitivityRequestSchema,
    createJobSchema,
  };
}

export const ImportMasterDataSchema = z
  .object({
    entity: z.enum(["suppliers", "materials", "products", "workstations"]),
    rows: z.array(z.record(z.string(), z.unknown())).max(500).optional(),
    csv: z.string().min(1).max(512_000).optional(),
    dry_run: z.boolean().default(false),
  })
  .strict()
  .refine((v) => v.rows !== undefined || v.csv !== undefined, {
    message: "Provide either rows (JSON array) or csv text",
  });

export const ErpNextSyncSchema = z
  .object({
    dry_run: z.boolean().default(true),
  })
  .strict();

export const WebhookCreateSchema = z
  .object({
    name: z.string().min(1).max(120),
    url: z.string().url().max(500),
    events: z
      .array(
        z.enum([
          "run.completed",
          "job.completed",
          "scenario.created",
          "model.imported",
          "webhook.test",
        ])
      )
      .min(1)
      .max(10),
    secret: z.string().min(12).max(128).optional(),
  })
  .strict();

export const PropagateSchema = z
  .object({
    failures: z.record(z.string(), z.number().min(0).max(1)),
  })
  .strict();

export const BootstrapKeySchema = z
  .object({
    label: z.string().min(1).max(80).default("Initial Admin"),
    secret: z.string().min(16).max(128).optional(),
  })
  .strict();

export const CreateKeySchema = z
  .object({
    label: z.string().min(1).max(80),
    role: z.enum(["viewer", "analyst", "admin"]),
  })
  .strict();

export const AiAskSchema = z
  .object({
    question: z.string().trim().min(3).max(800),
    scenario_id: z.string().min(1).max(64).default("S0"),
  })
  .strict();

export function parseWithSchema<T>(schema: z.ZodType<T>, data: unknown): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid request payload",
      parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      }))
    );
  }
  return parsed.data;
}
