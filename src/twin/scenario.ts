export type MaintenanceMode = "baseline" | "reactive" | "predictive";

export interface Scenario {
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
  maintenance_mode: MaintenanceMode;
  scrap_mult: number;
}

export const ALLOWED_SCENARIO_FIELDS = new Set<string>([
  "id",
  "name",
  "description",
  "shock_day",
  "supplier_lt",
  "supplier_lt_cv",
  "demand_mult",
  "demand_duration",
  "demand_mult_by_product",
  "headcount_mult",
  "attendance_delta",
  "cost_mult",
  "ss_mult",
  "z",
  "replan",
  "alt_source",
  "overtime",
  "machine_down",
  "maintenance_mode",
  "scrap_mult",
]);

export function createScenario(
  input: Partial<Scenario> & Pick<Scenario, "id" | "name">
): Scenario {
  const altSource: Record<string, [number, number, number]> = {};
  if (input.alt_source) {
    for (const [k, v] of Object.entries(input.alt_source)) {
      altSource[k] = [Number(v[0]), Number(v[1]), Number(v[2])];
    }
  }
  return {
    id: input.id,
    name: input.name,
    description: input.description ?? "",
    shock_day: input.shock_day ?? 30,
    supplier_lt: { ...(input.supplier_lt ?? {}) },
    supplier_lt_cv: { ...(input.supplier_lt_cv ?? {}) },
    demand_mult: input.demand_mult ?? 1.0,
    demand_duration: input.demand_duration ?? 1_000_000_000,
    demand_mult_by_product: { ...(input.demand_mult_by_product ?? {}) },
    headcount_mult: { ...(input.headcount_mult ?? {}) },
    attendance_delta: input.attendance_delta ?? 0.0,
    cost_mult: { ...(input.cost_mult ?? {}) },
    ss_mult: input.ss_mult ?? 1.0,
    z: input.z ?? 1.645,
    replan: input.replan ?? false,
    alt_source: altSource,
    overtime: input.overtime ?? true,
    machine_down: { ...(input.machine_down ?? {}) },
    maintenance_mode: input.maintenance_mode ?? "baseline",
    scrap_mult: input.scrap_mult ?? 1.0,
  };
}

export function standardScenarios(): Record<string, Scenario> {
  return {
    S0: createScenario({
      id: "S0",
      name: "Baseline",
      description: "Current operating policy, no change.",
    }),
    S1: createScenario({
      id: "S1",
      name: "Supplier Lead-Time Shock",
      description:
        "Apex Metals lead time moves from 5 to 12 days; ERP planning parameters are NOT updated.",
      supplier_lt: { "SUP-APEX": 12.0 },
      supplier_lt_cv: { "SUP-APEX": 0.25 },
    }),
    S2: createScenario({
      id: "S2",
      name: "Lead-Time Shock + Twin Mitigation",
      description:
        "Same shock, but planning is re-parameterised (lead time, variance, safety stock x1.15) and 25% of Apex volume is routed to a qualified alternate source (8 days, +10% price).",
      supplier_lt: { "SUP-APEX": 12.0 },
      supplier_lt_cv: { "SUP-APEX": 0.25 },
      replan: true,
      ss_mult: 1.15,
      alt_source: { "SUP-APEX": [0.25, 8.0, 1.1] },
    }),
    S3: createScenario({
      id: "S3",
      name: "Demand Surge +20%",
      description:
        "Customer demand rises 20% for 60 days (campaign / seasonal peak). ERP forecast not updated; overtime allowed.",
      demand_mult: 1.2,
      demand_duration: 60,
    }),
    S4: createScenario({
      id: "S4",
      name: "Workforce Capacity Loss",
      description:
        "Assembly and Test headcount falls 20% (attrition + hiring freeze) and attendance drops 3 points.",
      headcount_mult: { "WS-ASSY": 0.8, "WS-TEST": 0.8 },
      attendance_delta: -0.03,
    }),
    S5: createScenario({
      id: "S5",
      name: "Lean Inventory Initiative",
      description:
        "Safety stock cut by 40% across all raw materials to release working capital.",
      ss_mult: 0.6,
    }),
    S6: createScenario({
      id: "S6",
      name: "Compound Stress",
      description:
        "Apex lead-time shock and 20% demand surge occur together; planning not updated.",
      supplier_lt: { "SUP-APEX": 12.0 },
      supplier_lt_cv: { "SUP-APEX": 0.25 },
      demand_mult: 1.2,
      demand_duration: 60,
    }),
  };
}
