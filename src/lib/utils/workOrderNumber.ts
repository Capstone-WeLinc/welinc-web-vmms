export function formatWorkOrderNumberForDisplay(
  workOrderNumber?: string | null,
): string | null {
  const number = workOrderNumber?.trim();
  return number || null;
}
