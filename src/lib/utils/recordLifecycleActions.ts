import { Check, Pencil, Trash2, X } from "lucide-react";
import type { ComponentType } from "react";

export type RecordLifecycleActionItem = {
  label: string;
  icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
  onClick: () => void;
  danger?: boolean;
};

type RecordLifecycleActionOptions = {
  leadingItems?: RecordLifecycleActionItem[];
  onEdit?: () => void;
  remove?: { label: string; onClick: () => void };
  isActive?: boolean;
  onActiveChange?: () => void;
};

/** Build the shared edit, remove, and active-state actions used by record pages. */
export function buildRecordLifecycleActions({
  leadingItems = [],
  onEdit,
  remove,
  isActive,
  onActiveChange,
}: RecordLifecycleActionOptions): RecordLifecycleActionItem[] {
  return [
    ...leadingItems,
    ...(onEdit ? [{ label: "Edit", icon: Pencil, onClick: onEdit }] : []),
    ...(remove
      ? [{ label: remove.label, icon: Trash2, onClick: remove.onClick, danger: true }]
      : []),
    ...(typeof isActive === "boolean" && onActiveChange
      ? [{
          label: isActive ? "Deactivate" : "Activate",
          icon: isActive ? X : Check,
          onClick: onActiveChange,
        }]
      : []),
  ];
}
