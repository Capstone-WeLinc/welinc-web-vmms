import {
  MaintenanceStatus,
  maintenanceStatusLabels,
} from "../../types/maintenance";
import {
  getMaintenanceStatusClasses,
} from "../../lib/utils/maintenanceStatusPresentation";

const statusItems = [
  {
    key: MaintenanceStatus.UPCOMING,
    status: MaintenanceStatus.UPCOMING,
    label: maintenanceStatusLabels[MaintenanceStatus.UPCOMING],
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
    key: MaintenanceStatus.DONE,
    status: MaintenanceStatus.DONE,
    label: "Done",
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
      <span className="text-caption font-semibold text-[var(--color-text-secondary)]">
        Schedule and work order status
      </span>
      {statusItems.map(({ key, status, label }) => (
        <span
          key={key}
          className={`inline-flex h-6 items-center rounded-pill px-2 text-caption font-semibold ${getMaintenanceStatusClasses(status)}`}
        >
          {label}
        </span>
      ))}
    </div>
  );
}
