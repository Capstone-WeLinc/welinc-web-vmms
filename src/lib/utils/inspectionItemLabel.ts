/** Converts inspection checklist keys into readable labels for review screens. */
export function formatInspectionItemLabel(value: unknown): string {
  const label = String(value ?? "").trim().replace(/[_-]+/g, " ");
  if (!label) return "Inspection item";

  return label.toLowerCase().replace(/\b\w/g, (character) => character.toUpperCase());
}
