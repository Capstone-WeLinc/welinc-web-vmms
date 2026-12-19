import { MaintenancePriority, maintenancePriorityLabels } from "../../types/maintenance";

export default function MaintenancePriorityText({
  priority,
  fullLabel = false,
}: {
  priority: MaintenancePriority;
  fullLabel?: boolean;
}) {
  const label = maintenancePriorityLabels[priority] ?? priority;
  const classes = priority === MaintenancePriority.HIGH
    ? "font-semibold text-[var(--color-text-primary)]"
    : "font-medium text-[var(--color-text-secondary)]";

  return (
    <span className={classes} aria-label={fullLabel ? `${label} priority` : undefined}>
      {fullLabel ? `${label} priority` : label}
    </span>
  );
}
