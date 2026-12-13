import { TwinModel, workstationGrossMachineHours } from "./model.js";
import { Scenario } from "./scenario.js";
import { HORIZON } from "./sim.js";
import { McResult, runMc } from "./stats.js";

export type MachineOperationalState =
  | "running"
  | "degraded"
  | "planned_pm"
  | "unplanned_down"
  | "idle";

export interface MachineAssetState {
  asset_id: string;
  workstation_id: string;
  workstation_name: string;
  machine_index: number;
  state: MachineOperationalState;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  utilization: number;
  health_score: number;
  failure_risk_14d: number;
  days_until_pm: number;
  recommended_action: string;
}

export interface WorkstationOeeSummary {
  workstation_id: string;
  name: string;
  machines: number;
  gross_hours_per_day: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  machine_utilization: number;
  labor_utilization: number;
  downtime_hours_180d: number;
  mtbf_days: number;
  mttr_hours: number;
  scrap_rate_effective: number;
  health_score: number;
  maintenance_priority: "normal" | "elevated" | "urgent";
}

export interface MaintenanceScheduleEntry {
  workstation_id: string;
  workstation_name: string;
  recommended_day: number;
  duration_hours: number;
  reason: string;
  estimated_downtime_savings_hours: number;
}

export interface ManufacturingReport {
  data_provenance: "SIMULATED_SYNTHETIC";
  scenario_id: string;
  maintenance_mode: string;
  plant_oee: {
    oee: number;
    availability: number;
    performance: number;
    quality: number;
    downtime_hours_180d: number;
    scrap_units_180d: number;
    scrap_cost_180d: number;
  };
  workstations: WorkstationOeeSummary[];
  assets: MachineAssetState[];
  pm_schedule: MaintenanceScheduleEntry[];
}

function mean(arr: number[]): number {
  return arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

export function assessManufacturing(
  model: TwinModel,
  scen: Scenario,
  runs = 15,
  existingMc?: McResult
): ManufacturingReport {
  const mc = existingMc ?? runMc(model, scen, runs, 1000, false);

  const plantOee = mean(mc.kpi.oee ?? [0]);
  const plantAvail = mean(mc.kpi.availability ?? [0]);
  const plantPerf = mean(mc.kpi.performance ?? [0]);
  const plantQual = mean(mc.kpi.quality ?? [1]);
  const downtimeTotal = mean(mc.kpi.downtime_hours ?? [0]);
  const scrapUnits = mean(mc.kpi.scrap_units ?? [0]);
  const scrapCost = mean(mc.kpi.scrap_cost ?? [0]);

  const workstations: WorkstationOeeSummary[] = [];
  const assets: MachineAssetState[] = [];
  const pmSchedule: MaintenanceScheduleEntry[] = [];

  const wsList = Object.values(model.workstations);
  wsList.forEach((ws, wsIdx) => {
    const avail = mean(mc.kpi[`avail_${ws.id}`] ?? [ws.efficiency]);
    const perf = mean(mc.kpi[`perf_${ws.id}`] ?? [0]);
    const qual = mean(mc.kpi[`qual_${ws.id}`] ?? [1 - ws.scrap_rate]);
    const oee = mean(mc.kpi[`oee_${ws.id}`] ?? [avail * perf * qual]);
    const utilMach = mean(mc.kpi[`util_mach_${ws.id}`] ?? [0]);
    const utilLab = mean(mc.kpi[`util_lab_${ws.id}`] ?? [0]);
    const downH = mean(mc.kpi[`downtime_${ws.id}`] ?? [0]);

    const shockDown = scen.machine_down[ws.id] ?? 0;
    const modeFactor =
      scen.maintenance_mode === "predictive"
        ? 0.45
        : scen.maintenance_mode === "reactive"
          ? 1.15
          : 0.85;
    const loadStress = 0.6 + 0.6 * utilMach;
    const failHazard14d = Math.min(
      0.95,
      (1 - Math.exp(-(14 / Math.max(5, ws.mtbf_days)) * modeFactor * loadStress)) +
        shockDown * 0.5
    );
    const healthScore = Math.max(
      15,
      Math.min(100, Math.round(100 * (1 - failHazard14d * 0.75) - shockDown * 30))
    );
    const priority: "normal" | "elevated" | "urgent" =
      healthScore < 60 || shockDown > 0.2
        ? "urgent"
        : healthScore < 80 || utilMach > 0.85
          ? "elevated"
          : "normal";

    const effScrap = Math.max(
      0,
      ws.scrap_rate *
        (scen.scrap_mult ?? 1) *
        (scen.maintenance_mode === "predictive" ? 0.7 : 1.0)
    );

    workstations.push({
      workstation_id: ws.id,
      name: ws.name,
      machines: ws.machines,
      gross_hours_per_day: workstationGrossMachineHours(ws),
      availability: avail,
      performance: perf,
      quality: qual,
      oee,
      machine_utilization: utilMach,
      labor_utilization: utilLab,
      downtime_hours_180d: downH,
      mtbf_days: ws.mtbf_days,
      mttr_hours: ws.mttr_hours,
      scrap_rate_effective: effScrap,
      health_score: healthScore,
      maintenance_priority: priority,
    });

    for (let mIdx = 0; mIdx < ws.machines; mIdx++) {
      // Slight deterministic variance across individual machine units in a cell
      const unitOffset = (mIdx - (ws.machines - 1) / 2) * 0.03;
      const unitHealth = Math.max(
        10,
        Math.min(100, Math.round(healthScore - mIdx * 3))
      );
      const unitRisk = Math.max(
        0.01,
        Math.min(0.98, failHazard14d + mIdx * 0.025)
      );
      const pmDaysLeft = Math.max(
        1,
        ((ws.pm_interval_days - ((wsIdx * 5 + mIdx * 7) % ws.pm_interval_days)) %
          ws.pm_interval_days) ||
          ws.pm_interval_days
      );

      let state: MachineOperationalState = "running";
      if (shockDown >= 0.85) state = "unplanned_down";
      else if (shockDown > 0.1 || unitHealth < 60) state = "degraded";
      else if (utilMach < 0.05) state = "idle";
      else if (pmDaysLeft <= 1 && scen.maintenance_mode === "predictive") {
        state = "planned_pm";
      }

      const unitAvail = Math.max(0.05, Math.min(1, avail - unitOffset * 0.5));
      const unitPerf = Math.max(0, Math.min(1, perf + unitOffset * 0.3));
      const unitOee = unitAvail * unitPerf * qual;

      let action = "Continue condition monitoring on standard PM cadence.";
      if (state === "unplanned_down") {
        action = `Dispatch maintenance crew immediately (expected MTTR ${ws.mttr_hours}h).`;
      } else if (state === "degraded") {
        action = `Schedule targeted condition-based inspection within ${Math.min(3, pmDaysLeft)} days.`;
      } else if (utilMach > 0.85) {
        action = "High load cell: stagger PM window during off-peak shift.";
      }

      assets.push({
        asset_id: `${ws.id}-M${mIdx + 1}`,
        workstation_id: ws.id,
        workstation_name: ws.name,
        machine_index: mIdx + 1,
        state,
        availability: unitAvail,
        performance: unitPerf,
        quality: qual,
        oee: unitOee,
        utilization: utilMach,
        health_score: unitHealth,
        failure_risk_14d: unitRisk,
        days_until_pm: pmDaysLeft,
        recommended_action: action,
      });
    }

    // Stagger preventive maintenance windows to avoid concurrent cell shutdowns
    const cycles = Math.max(1, Math.floor(HORIZON / Math.max(7, ws.pm_interval_days)));
    const firstWindow = Math.max(3, 5 + wsIdx * 6);
    pmSchedule.push({
      workstation_id: ws.id,
      workstation_name: ws.name,
      recommended_day: firstWindow,
      duration_hours: ws.pm_duration_hours,
      reason:
        priority === "urgent"
          ? "Elevated failure hazard or active capacity degradation"
          : `Staggered ${ws.pm_interval_days}-day preventive cycle (${cycles} cycles / 180d)`,
      estimated_downtime_savings_hours: Number(
        (ws.machines * (HORIZON / ws.mtbf_days) * ws.mttr_hours * 0.45).toFixed(1)
      ),
    });
  });

  return {
    data_provenance: "SIMULATED_SYNTHETIC",
    scenario_id: scen.id,
    maintenance_mode: scen.maintenance_mode,
    plant_oee: {
      oee: plantOee,
      availability: plantAvail,
      performance: plantPerf,
      quality: plantQual,
      downtime_hours_180d: downtimeTotal,
      scrap_units_180d: scrapUnits,
      scrap_cost_180d: scrapCost,
    },
    workstations,
    assets,
    pm_schedule: pmSchedule.sort((a, b) => a.recommended_day - b.recommended_day),
  };
}
