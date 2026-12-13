export interface Supplier {
  id: string;
  name: string;
  base_lt: number;
  lt_cv: number;
  fill: number;
}

export interface Material {
  id: string;
  name: string;
  unit_cost: number;
  supplier: string;
  moq: number;
  holding_rate: number;
}

export interface Product {
  id: string;
  name: string;
  price: number;
  mean_demand: number;
  demand_cv: number;
  penalty_rate: number;
  cover_days: number;
  promise_days: number;
}

export interface Workstation {
  id: string;
  name: string;
  machines: number;
  hours_per_machine: number;
  efficiency: number;
  headcount: number;
  shift_hours: number;
  attendance: number;
  skill_eff: number;
  wage: number;
  machine_var_cost: number;
  ot_cap: number;
  crew: number;
  mtbf_days: number;
  mttr_hours: number;
  scrap_rate: number;
  pm_interval_days: number;
  pm_duration_hours: number;
}

export function workstationMachineHours(w: Workstation): number {
  return w.machines * w.hours_per_machine * w.efficiency;
}

export function workstationGrossMachineHours(w: Workstation): number {
  return w.machines * w.hours_per_machine;
}

export function workstationLaborHours(w: Workstation): number {
  return w.headcount * w.shift_hours * w.attendance * w.skill_eff;
}

export class TwinModel {
  suppliers: Record<string, Supplier> = {};
  materials: Record<string, Material> = {};
  products: Record<string, Product> = {};
  bom: Record<string, Record<string, number>> = {};
  routing: Record<string, Record<string, number>> = {};
  workstations: Record<string, Workstation> = {};

  materialDailyDemand(materialId: string, demMult = 1.0): number {
    let total = 0;
    for (const [p, b] of Object.entries(this.bom)) {
      total += this.products[p].mean_demand * demMult * (b[materialId] ?? 0);
    }
    return total;
  }

  materialDailySd(materialId: string, demMult = 1.0): number {
    let sumSq = 0;
    for (const [p, b] of Object.entries(this.bom)) {
      const prod = this.products[p];
      const v = prod.mean_demand * demMult * prod.demand_cv * (b[materialId] ?? 0);
      sumSq += v * v;
    }
    return Math.sqrt(sumSq);
  }

  productMaterialCost(productId: string): number {
    let total = 0;
    for (const [m, q] of Object.entries(this.bom[productId] ?? {})) {
      total += this.materials[m].unit_cost * q;
    }
    return total;
  }

  productConversionCost(productId: string): number {
    let c = 0;
    for (const [ws, h] of Object.entries(this.routing[productId] ?? {})) {
      const w = this.workstations[ws];
      c += h * (w.wage * w.crew + w.machine_var_cost);
    }
    return c;
  }

  unitMargin(productId: string): number {
    return (
      this.products[productId].price -
      this.productMaterialCost(productId) -
      this.productConversionCost(productId)
    );
  }
}
