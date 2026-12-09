import { MaintenanceStatus, type MaintenanceTask } from "../../types/maintenance";
import { isInProgressWorkOrder } from "./workOrders";

export type WorkOrderQueueTask = Pick<
  MaintenanceTask,
  "id" | "vehicleId" | "status" | "workOrderProgress" | "workOrderNumber"
>;

export function isActiveWorkOrder(task: Pick<WorkOrderQueueTask, "status" | "workOrderProgress">): boolean {
  return task.status === MaintenanceStatus.DONE || isInProgressWorkOrder(task);
}

export function isQueuedWorkOrder(task: Pick<WorkOrderQueueTask, "status" | "workOrderProgress">): boolean {
  return (
    task.status === MaintenanceStatus.UPCOMING ||
    task.status === MaintenanceStatus.DUE ||
    task.status === MaintenanceStatus.OVERDUE
  ) && !isInProgressWorkOrder(task);
}

export function activeWorkOrderStatusLabel(task: Pick<WorkOrderQueueTask, "status" | "workOrderProgress">): string {
  if (task.status === MaintenanceStatus.DONE) return "Awaiting review";
  if (task.status === MaintenanceStatus.OVERDUE) return "Overdue, in progress";
  return "In progress";
}

export function normalizeQueueVehicleId(vehicleId: string): string {
  return vehicleId.trim().toUpperCase();
}

export function getActiveWorkOrderTruckCount(tasks: readonly WorkOrderQueueTask[]): number {
  return new Set(
    tasks
      .filter(isActiveWorkOrder)
      .map((task) => normalizeQueueVehicleId(task.vehicleId))
      .filter(Boolean),
  ).size;
}

export function getActiveWorkOrdersByVehicle<T extends WorkOrderQueueTask>(
  tasks: readonly T[],
): Map<string, T[]> {
  const activeByVehicle = new Map<string, T[]>();
  tasks.forEach((task) => {
    if (!isActiveWorkOrder(task)) return;
    const vehicleKey = normalizeQueueVehicleId(task.vehicleId);
    if (!vehicleKey) return;
    activeByVehicle.set(vehicleKey, [...(activeByVehicle.get(vehicleKey) ?? []), task]);
  });
  return activeByVehicle;
}

