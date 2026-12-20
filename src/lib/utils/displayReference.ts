/** Keeps UUID-backed records identifiable without showing their full database ID. */
export function formatRecordReference(kind: string, value: unknown): string {
  const reference = String(value ?? "").trim();
  if (!reference) return "Not provided";
  const uuidPrefix = reference.match(/^([\da-f]{8})-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i)?.[1];
  return uuidPrefix ? `${kind} ${uuidPrefix.toUpperCase()}` : reference;
}

/** Formats an internal record key used only when no business number exists. */
export function formatDatabaseRecordId(kind: string, value: unknown): string {
  const reference = String(value ?? "").trim();
  if (!reference) return "Not provided";
  const shortReference = reference.replace(/[^\da-z]/gi, "").slice(0, 8).toUpperCase();
  return `${kind} ${shortReference || "record"}`;
}
