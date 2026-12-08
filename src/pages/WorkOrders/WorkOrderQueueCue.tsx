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
  const label = blockers.length > 1
    ? `Waiting for ${blockers.length} active work orders to close, including ${blockerLabel}`
    : `Waiting for ${blockerLabel} to close`;

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onOpen(blocker);
      }}
      className="mt-1 block max-w-full text-left text-xs font-medium text-[#475569] underline underline-offset-2 hover:text-[#1a1f6e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a1f6e]"
      aria-label={`Open blocking work order ${blockerNumber}`}
    >
      {label}
    </button>
  );
}
