import {
  MaintenanceStatus,
  maintenanceStatusLabels,
  type MaintenanceStatus as MaintenanceStatusValue,
} from "../../types/maintenance";

export const maintenanceStatusColors: Record<MaintenanceStatus, string> = {
  [MaintenanceStatus.UPCOMING]: "#64748b",
  [MaintenanceStatus.DUE]: "#a16207",
  [MaintenanceStatus.IN_PROGRESS]: "#1d4ed8",
  [MaintenanceStatus.DONE]: "#60a5fa",
  [MaintenanceStatus.COMPLETED]: "#15803d",
  [MaintenanceStatus.OVERDUE]: "#b91c1c",
  [MaintenanceStatus.CANCELLED]: "#64748b",
};

const maintenanceStatusClasses: Record<MaintenanceStatus, string> = {
  [MaintenanceStatus.UPCOMING]: "border-slate-200 bg-slate-50 text-slate-700",
  [MaintenanceStatus.DUE]: "border-amber-200 bg-amber-50 text-amber-900",
  [MaintenanceStatus.IN_PROGRESS]: "border-blue-200 bg-blue-50 text-blue-800",
  [MaintenanceStatus.DONE]: "border-blue-200 bg-blue-50/60 text-blue-700",
  [MaintenanceStatus.COMPLETED]: "border-green-200 bg-green-50 text-green-800",
  [MaintenanceStatus.OVERDUE]: "border-red-200 bg-red-50 text-red-800",
  [MaintenanceStatus.CANCELLED]: "border-slate-200 bg-slate-50 text-slate-600",
};

export const getMaintenanceStatusClasses = (status: MaintenanceStatus) =>
  maintenanceStatusClasses[status];

export function getWorkOrderStatusLabel(
  status: MaintenanceStatusValue,
  progress: unknown,
): string {
  const details =
    progress && typeof progress === "object" && !Array.isArray(progress)
      ? (progress as Record<string, unknown>)
      : {};
  const progressStatuses = [details.workflowStatus, details.approvalStatus]
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim().toUpperCase().replace(/[\s-]+/g, "_"));

  if (status === MaintenanceStatus.DONE) return "Done";
  if (
    status === MaintenanceStatus.IN_PROGRESS &&
    progressStatuses.includes("FOR_REPAIR")
  ) {
    return "For Repair";
  }
  return maintenanceStatusLabels[status] ?? status;
}
