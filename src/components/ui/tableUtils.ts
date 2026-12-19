export function getStatusTone(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized.includes("complete") || normalized === "active") return "var(--color-brand-success)";
  if (normalized.includes("progress")) return "var(--color-brand-primary)";
  if (normalized === "due") return "var(--color-status-secondary)";
  if (
    normalized.includes("overdue") ||
    normalized.includes("flag") ||
    normalized.includes("failed") ||
    normalized.includes("cancel")
  ) return "var(--color-brand-danger)";
  if (normalized.includes("pending") || normalized.includes("hold")) return "var(--color-brand-warning)";
  return "var(--color-text-secondary)";
}
