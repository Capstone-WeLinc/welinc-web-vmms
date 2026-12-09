import type { MaintenanceTask } from "../../types/maintenance";
import {
  getGarages,
  getMaintenanceSchedules,
  getVehicles,
  type VehicleOption,
} from "./vmmsApi";

export type GarageOption = { id: string; name: string };

export type VmmsDashboardData = {
  schedules: MaintenanceTask[];
  vehicles: VehicleOption[];
  scheduleStatusVehicles?: VehicleOption[];
  garages: GarageOption[];
};

/**
 * Loads the core dashboard datasets in parallel.
 * Keep this function API-compatible for existing callers and future server aggregation.
 */
export async function getVmmsDashboardData(signal?: AbortSignal): Promise<VmmsDashboardData> {
  const [schedules, vehicles, garages] = await Promise.all([
    getMaintenanceSchedules({ signal }),
    getVehicles(true, signal),
    getGarages(signal),
  ]);

  return { schedules, vehicles, garages };
}
