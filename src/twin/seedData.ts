import { TwinModel } from "./model.js";

export function buildSeedModel(): TwinModel {
  const m = new TwinModel();

  const suppliers = [
    { id: "SUP-APEX", name: "Apex Metals", base_lt: 5, lt_cv: 0.2, fill: 0.985 },
    { id: "SUP-MAGX", name: "Magnetix Components", base_lt: 14, lt_cv: 0.25, fill: 0.985 },
    { id: "SUP-CULN", name: "CuLine Wire", base_lt: 7, lt_cv: 0.2, fill: 0.985 },
    { id: "SUP-ELEC", name: "ElectroSource", base_lt: 10, lt_cv: 0.3, fill: 0.985 },
    { id: "SUP-SEAL", name: "SealTech Packaging", base_lt: 4, lt_cv: 0.15, fill: 0.985 },
  ];
  for (const s of suppliers) m.suppliers[s.id] = s;

  const materials = [
    { id: "RM-STEEL", name: "Steel housing blank", unit_cost: 90, supplier: "SUP-APEX", moq: 200, holding_rate: 0.22 },
    { id: "RM-CAST", name: "Pump casting", unit_cost: 260, supplier: "SUP-APEX", moq: 100, holding_rate: 0.22 },
    { id: "RM-MAGNET", name: "Magnet set", unit_cost: 210, supplier: "SUP-MAGX", moq: 150, holding_rate: 0.22 },
    { id: "RM-COPPER", name: "Copper winding kit", unit_cost: 55, supplier: "SUP-CULN", moq: 300, holding_rate: 0.22 },
    { id: "RM-PCB", name: "Control PCB", unit_cost: 95, supplier: "SUP-ELEC", moq: 200, holding_rate: 0.22 },
    { id: "RM-MCU", name: "Microcontroller", unit_cost: 60, supplier: "SUP-ELEC", moq: 250, holding_rate: 0.22 },
    { id: "RM-SEAL", name: "Seal kit", unit_cost: 45, supplier: "SUP-SEAL", moq: 200, holding_rate: 0.22 },
    { id: "RM-PACK", name: "Packaging set", unit_cost: 15, supplier: "SUP-SEAL", moq: 500, holding_rate: 0.22 },
  ];
  for (const mat of materials) m.materials[mat.id] = mat;

  const products = [
    { id: "FG-PUMP", name: "HydroPump HP-100", price: 980, mean_demand: 42, demand_cv: 0.3, penalty_rate: 0.004, cover_days: 3.0, promise_days: 2 },
    { id: "FG-MOTOR", name: "ServoMotor SM-200", price: 720, mean_demand: 60, demand_cv: 0.28, penalty_rate: 0.004, cover_days: 3.0, promise_days: 2 },
    { id: "FG-CTRL", name: "Control Unit CU-300", price: 300, mean_demand: 35, demand_cv: 0.35, penalty_rate: 0.004, cover_days: 3.0, promise_days: 2 },
  ];
  for (const p of products) m.products[p.id] = p;

  m.bom = {
    "FG-PUMP": { "RM-STEEL": 2, "RM-CAST": 1, "RM-SEAL": 1, "RM-PACK": 1 },
    "FG-MOTOR": { "RM-STEEL": 1, "RM-MAGNET": 1, "RM-COPPER": 2, "RM-MCU": 1, "RM-PACK": 1 },
    "FG-CTRL": { "RM-PCB": 1, "RM-MCU": 1, "RM-PACK": 1 },
  };

  const workstations = [
    {
      id: "WS-CNC",
      name: "CNC Machining",
      machines: 2,
      hours_per_machine: 20,
      efficiency: 0.85,
      headcount: 5,
      shift_hours: 8,
      attendance: 0.92,
      skill_eff: 0.97,
      wage: 30,
      machine_var_cost: 45,
      ot_cap: 0.15,
      crew: 1.0,
      mtbf_days: 38,
      mttr_hours: 6.5,
      scrap_rate: 0.015,
      pm_interval_days: 30,
      pm_duration_hours: 3.0,
    },
    {
      id: "WS-ASSY",
      name: "Assembly Line",
      machines: 6,
      hours_per_machine: 16,
      efficiency: 0.95,
      headcount: 7,
      shift_hours: 8,
      attendance: 0.92,
      skill_eff: 0.97,
      wage: 26,
      machine_var_cost: 8,
      ot_cap: 0.15,
      crew: 1.0,
      mtbf_days: 65,
      mttr_hours: 3.5,
      scrap_rate: 0.008,
      pm_interval_days: 45,
      pm_duration_hours: 2.0,
    },
    {
      id: "WS-TEST",
      name: "Test & QA",
      machines: 2,
      hours_per_machine: 12,
      efficiency: 0.9,
      headcount: 3,
      shift_hours: 8,
      attendance: 0.92,
      skill_eff: 0.97,
      wage: 34,
      machine_var_cost: 20,
      ot_cap: 0.15,
      crew: 1.0,
      mtbf_days: 50,
      mttr_hours: 4.5,
      scrap_rate: 0.012,
      pm_interval_days: 30,
      pm_duration_hours: 2.0,
    },
  ];
  for (const w of workstations) m.workstations[w.id] = w;

  m.routing = {
    "FG-PUMP": { "WS-CNC": 0.3, "WS-ASSY": 0.35, "WS-TEST": 0.1 },
    "FG-MOTOR": { "WS-CNC": 0.2, "WS-ASSY": 0.25, "WS-TEST": 0.08 },
    "FG-CTRL": { "WS-CNC": 0.05, "WS-ASSY": 0.3, "WS-TEST": 0.12 },
  };

  return m;
}
