import {
  maintenanceStatusLabels,
  type MaintenanceStatus as MaintenanceStatusValue,
} from "../../types/maintenance";
import {
  getMaintenanceStatusClasses,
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
      className={`inline-flex h-6 items-center rounded-md px-2 text-[13px] font-semibold leading-none ${getMaintenanceStatusClasses(status, statusLabel)}`}
      title={statusLabel}
    >
      {statusLabel}
    </span>
  );
}
