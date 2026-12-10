const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

export function getProfilePictureUrl(picture: string | null | undefined): string | null {
  if (!picture) return null;
  return picture.startsWith("/uploads/") ? `${API_BASE_URL}${picture}` : picture;
}
