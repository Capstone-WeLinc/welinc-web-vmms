import type { WorkOrderQueueTask } from "../../lib/utils/workOrderQueue";
import { activeWorkOrderStatusLabel } from "../../lib/utils/workOrderQueue";

export function WorkOrderQueueCue<T extends WorkOrderQueueTask>({
  blockers,
  onOpen,
}: {
  blockers: readonly T[];
  onOpen: (blocker: T) => void;
}) {
  const blocker = blockers[0];
  if (!blocker) return null;

  const blockerNumber = blocker.workOrderNumber ?? blocker.id;
  const blockerLabel = `${blockerNumber} (${activeWorkOrderStatusLabel(blocker)})`;
  const accessibleLabel = blockers.length > 1
    ? `Waiting for ${blockers.length} active work orders to close, including ${blockerLabel}`
    : `Waiting for ${blockerLabel} to close`;
  const visibleLabel = blockers.length > 1
    ? `Waiting on ${blockers.length} work orders`
    : `Waiting on ${blockerNumber}`;

  return (
    <button
      type="button"
      title={accessibleLabel}
      onClick={(event) => {
        event.stopPropagation();
        onOpen(blocker);
      }}
      className="inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-left text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a1f6e]"
      aria-label={`Open blocking work order. ${accessibleLabel}`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-700" />
      <span className="truncate">{visibleLabel}</span>
    </button>
  );
}
