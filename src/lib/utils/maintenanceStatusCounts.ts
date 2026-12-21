import { MaintenanceStatus, MaintenanceTriggerType, type MaintenanceTask } from "../../types/maintenance";
import { getCalculatedMaintenanceStatus, isInProgressWorkOrder } from "./workOrders";

export const maintenanceStatusCountOrder = [
  MaintenanceStatus.UPCOMING,
  MaintenanceStatus.DUE,
  MaintenanceStatus.IN_PROGRESS,
  MaintenanceStatus.DONE,
  MaintenanceStatus.COMPLETED,
  MaintenanceStatus.OVERDUE,
] as const;

export type MaintenanceStatusCounts = Record<MaintenanceStatus, number>;

export function normalizeVehicleIdentifier(
  value?: string | number | null,
): string {
  return String(value ?? "").trim().toUpperCase();
}

/**
 * Keeps the API schedule state authoritative while deriving odometer-triggered
 * states from the latest vehicle reading, as the scheduling page does.
 */
export function getEffectiveMaintenanceStatus(
  task: MaintenanceTask,
  currentOdometer?: number | null,
): MaintenanceStatus {
  if (
    task.triggerType !== MaintenanceTriggerType.ODOMETER ||
    currentOdometer == null ||
    !Number.isFinite(currentOdometer) ||
    isInProgressWorkOrder(task)
  ) {
    return task.status;
  }

  return getCalculatedMaintenanceStatus({
    ...task,
    odometerReading: String(currentOdometer),
  });
}

export function getMaintenanceStatusCounts(
  tasks: readonly MaintenanceTask[],
  currentOdometerForTask: (task: MaintenanceTask) => number | null | undefined = () => undefined,
): MaintenanceStatusCounts {
  const counts = Object.fromEntries(
    Object.values(MaintenanceStatus).map((status) => [status, 0]),
  ) as MaintenanceStatusCounts;

  for (const task of tasks) {
    const status = getEffectiveMaintenanceStatus(task, currentOdometerForTask(task));
    counts[status] = (counts[status] ?? 0) + 1;
  }

  return counts;
}
