import {
  MaintenanceStatus,
  maintenanceStatusLabels,
  type MaintenanceStatus as MaintenanceStatusValue,
} from "../../types/maintenance";

export const maintenanceStatusColors: Record<MaintenanceStatus, string> = {
  [MaintenanceStatus.UPCOMING]: "var(--color-maintenance-upcoming-fg)",
  [MaintenanceStatus.DUE]: "var(--color-maintenance-due-fg)",
  [MaintenanceStatus.IN_PROGRESS]: "var(--color-maintenance-progress-fg)",
  [MaintenanceStatus.DONE]: "var(--color-maintenance-review-fg)",
  [MaintenanceStatus.COMPLETED]: "var(--color-maintenance-completed-fg)",
  [MaintenanceStatus.OVERDUE]: "var(--color-maintenance-overdue-fg)",
  [MaintenanceStatus.CANCELLED]: "var(--color-maintenance-cancelled-fg)",
};

const maintenanceStatusClasses: Record<MaintenanceStatus, string> = {
  [MaintenanceStatus.UPCOMING]: "bg-[var(--color-maintenance-upcoming-bg)] text-[var(--color-maintenance-upcoming-fg)]",
  [MaintenanceStatus.DUE]: "bg-[var(--color-maintenance-due-bg)] text-[var(--color-maintenance-due-fg)]",
  [MaintenanceStatus.IN_PROGRESS]: "bg-[var(--color-maintenance-progress-bg)] text-[var(--color-maintenance-progress-fg)]",
  [MaintenanceStatus.DONE]: "bg-[var(--color-maintenance-review-bg)] text-[var(--color-maintenance-review-fg)]",
  [MaintenanceStatus.COMPLETED]: "bg-[var(--color-maintenance-completed-bg)] text-[var(--color-maintenance-completed-fg)]",
  [MaintenanceStatus.OVERDUE]: "bg-[var(--color-maintenance-overdue-bg)] text-[var(--color-maintenance-overdue-fg)]",
  [MaintenanceStatus.CANCELLED]: "bg-[var(--color-maintenance-cancelled-bg)] text-[var(--color-maintenance-cancelled-fg)]",
};

const workOrderLabelPresentation: Record<
  string,
  { className: string; color: string }
> = {
  "for repair": {
    className: "bg-[var(--color-maintenance-due-bg)] text-[var(--color-maintenance-due-fg)]",
    color: "var(--color-maintenance-due-fg)",
  },
  "sent back": {
    className: "bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]",
    color: "var(--color-brand-danger)",
  },
  rejected: {
    className: "bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]",
    color: "var(--color-brand-danger)",
  },
  returned: {
    className: "bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]",
    color: "var(--color-brand-danger)",
  },
};

const labelPresentation = (label?: string) =>
  label ? workOrderLabelPresentation[label.trim().toLowerCase()] : undefined;

export const getMaintenanceStatusClasses = (
  status: MaintenanceStatus,
  label?: string,
) => labelPresentation(label)?.className ?? maintenanceStatusClasses[status];

export const getMaintenanceStatusColor = (
  status: MaintenanceStatus,
  label?: string,
) => labelPresentation(label)?.color ?? maintenanceStatusColors[status];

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

  if (status === MaintenanceStatus.DONE) return maintenanceStatusLabels[status];
  if (
    status === MaintenanceStatus.IN_PROGRESS &&
    progressStatuses.includes("FOR_REPAIR")
  ) {
    return "For Repair";
  }
  if (
    status === MaintenanceStatus.IN_PROGRESS &&
    progressStatuses.some((value) => ["REJECTED", "RETURNED"].includes(value))
  ) {
    return "Sent back";
  }
  return maintenanceStatusLabels[status] ?? status;
}
