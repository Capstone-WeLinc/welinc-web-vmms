import {
  maintenanceStatusLabels,
  type MaintenanceStatus as MaintenanceStatusValue,
} from "../../types/maintenance";
import {
  getMaintenanceStatusClasses,
  getMaintenanceStatusColor,
} from "../../lib/utils/maintenanceStatusPresentation";

export default function MaintenanceStatusBadge({
  status,
  label,
}: {
  status: MaintenanceStatusValue;
  label?: string;
}) {
  const statusLabel = label ?? maintenanceStatusLabels[status] ?? status;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${getMaintenanceStatusClasses(status, statusLabel)}`}
      title={statusLabel}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: getMaintenanceStatusColor(status, statusLabel) }}
      />
      {statusLabel}
    </span>
  );
}
