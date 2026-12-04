import type { MaintenanceTask } from "../../types/maintenance";

const parseCostValue = (value: unknown): number => {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  if (typeof value === "string") {
    const parsed = Number(value.replace(/[^\d.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record.toNumber === "function") {
      const numeric = record.toNumber();
      return typeof numeric === "number" && Number.isFinite(numeric) ? numeric : 0;
    }
    if (typeof record.value !== "undefined") {
      return parseCostValue(record.value);
    }
  }

  return 0;
};

const readExecutionItems = (task: MaintenanceTask) => {
  const progress = task.workOrderProgress as unknown;
  if (!progress || typeof progress !== "object" || Array.isArray(progress)) return [];

  const progressRecord = progress as { executionItems?: unknown; execution?: unknown };
  if (Array.isArray(progressRecord.executionItems)) return progressRecord.executionItems;
  const execution = progressRecord.execution;
  if (!execution || typeof execution !== "object" || Array.isArray(execution)) return [];

  const items = (execution as { items?: unknown }).items;
  return Array.isArray(items) ? items : [];
};

const readPartDetails = (task: MaintenanceTask) => {
  const progress = task.workOrderProgress as unknown;
  if (!progress || typeof progress !== "object" || Array.isArray(progress)) return [];
  const partDetails = (progress as { partDetails?: unknown }).partDetails;
  if (!partDetails || typeof partDetails !== "object" || Array.isArray(partDetails)) return [];
  return Object.values(partDetails as Record<string, unknown>);
};

export const getTaskExecutionCost = (task: MaintenanceTask) => {
  const legacyCost = readExecutionItems(task).reduce((total, item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return total;
    const detail = item as Record<string, unknown>;
    const unitPrice = parseCostValue(detail.partsCost);
    const quantity = parseCostValue(detail.quantity) || 1;
    return total + Math.round((unitPrice * quantity + Number.EPSILON) * 100) / 100;
  }, 0);
  if (legacyCost > 0) return legacyCost;

  return readPartDetails(task).reduce<number>((total, item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return total;
    const details = item as Record<string, unknown>;
    if (typeof details.partsUsed !== "string" || !details.partsUsed.trim()) return total;
    const unitPrice = parseCostValue(details.materialCost);
    const quantity = parseCostValue(details.quantity) || 1;
    return total + Math.round((unitPrice * quantity + Number.EPSILON) * 100) / 100;
  }, 0);
};

export const getTaskTotalCost = (task: MaintenanceTask) => {
  const source = task as unknown as Record<string, unknown>;
  if (source.totalCost != null) return parseCostValue(source.totalCost);
  if (source.partsCost != null || source.laborCost != null) {
    return parseCostValue(source.partsCost) + parseCostValue(source.laborCost);
  }
  if (source.materialCost != null) return parseCostValue(source.materialCost);

  return getTaskExecutionCost(task);
};
