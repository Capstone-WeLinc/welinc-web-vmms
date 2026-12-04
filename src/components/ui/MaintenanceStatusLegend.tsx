import {
  MaintenanceStatus,
  maintenanceStatusLabels,
} from "../../types/maintenance";
import {
  getMaintenanceStatusClasses,
  maintenanceStatusColors,
} from "../../lib/utils/maintenanceStatusPresentation";

const statusItems = [
  {
    key: MaintenanceStatus.PENDING,
    status: MaintenanceStatus.PENDING,
    label: maintenanceStatusLabels[MaintenanceStatus.PENDING],
  },
  {
    key: MaintenanceStatus.DUE,
    status: MaintenanceStatus.DUE,
    label: maintenanceStatusLabels[MaintenanceStatus.DUE],
  },
  {
    key: MaintenanceStatus.IN_PROGRESS,
    status: MaintenanceStatus.IN_PROGRESS,
    label: maintenanceStatusLabels[MaintenanceStatus.IN_PROGRESS],
  },
  {
    key: "FOR_REPAIR",
    status: MaintenanceStatus.IN_PROGRESS,
    label: "For Repair",
  },
  {
    key: MaintenanceStatus.DONE,
    status: MaintenanceStatus.DONE,
    label: "Done",
  },
  {
    key: MaintenanceStatus.COMPLETED,
    status: MaintenanceStatus.COMPLETED,
    label: maintenanceStatusLabels[MaintenanceStatus.COMPLETED],
  },
  {
    key: MaintenanceStatus.OVERDUE,
    status: MaintenanceStatus.OVERDUE,
    label: maintenanceStatusLabels[MaintenanceStatus.OVERDUE],
  },
] as const;

export default function MaintenanceStatusLegend({
  className = "",
}: {
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Schedule and work order status legend"
      className={`flex flex-wrap items-center gap-2 ${className}`}
    >
      <span className="text-xs font-semibold text-[var(--color-text-secondary)]">
        Schedule and work order status
      </span>
      {statusItems.map(({ key, status, label }) => (
        <span
          key={key}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${getMaintenanceStatusClasses(status)}`}
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: maintenanceStatusColors[status] }}
          />
          {label}
        </span>
      ))}
    </div>
  );
}
