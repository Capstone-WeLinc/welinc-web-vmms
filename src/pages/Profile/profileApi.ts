import { apiRequest, fetchJSON } from '../../lib/api/httpClient';

export type SharedProfile = {
  name: string;
  email: string;
  emailVerified: boolean;
  pendingEmail: string | null;
  contact: string | null;
  profilePicture: string | null;
};

export type DeletionRequest = {
  id: string;
  status: 'PENDING' | 'CANCELLED' | 'REJECTED' | 'APPROVED' | 'RESTORED' | 'ERASED';
  reason: string | null;
  requestedAt: string;
  decisionNote: string | null;
  eraseAfter: string | null;
};

export type SessionView = {
  sid: string;
  kind: 'web' | 'mobile';
  device: string;
  client: string;
  systems: string[];
  createdAt: string;
  lastActiveAt: string;
  current?: boolean;
};

export type ActivityEvent = {
  id: string;
  category: 'SIGN_IN' | 'SESSION' | 'CODE' | 'ACCOUNT';
  type: string;
  reason: string | null;
  system: string | null;
  field: string | null;
  device: string | null;
  createdAt: string;
  actor?: { kind: 'SELF' | 'ADMIN' | 'SYSTEM' };
};

export type ActivityCatalog = {
  types: { code: string; label: string; labelAdmin: string }[];
  reasons: { code: string; label: string }[];
};

export type ActivityPage = { data: ActivityEvent[]; nextCursor: string | null };

export async function getOwnProfile() {
  return fetchJSON<SharedProfile>('/auth/me');
}

export async function updateOwnProfile(payload: { name: string; contact: string | null }) {
  return fetchJSON<SharedProfile>('/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function uploadOwnProfilePicture(file: File) {
  const body = new FormData();
  body.append('file', file);
  return apiRequest<SharedProfile>('/auth/profile/picture', { method: 'POST', body });
}

export async function removeOwnProfilePicture() {
  return fetchJSON<SharedProfile>("/auth/profile/picture", { method: "DELETE" });
}

export async function startOwnEmailChange(payload: { newEmail: string; currentPassword: string }) {
  return fetchJSON<{ pendingEmail: string; expiresAt: string; resendAfter: number }>('/auth/profile/email', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function verifyOwnEmailChange(code: string) {
  return fetchJSON<SharedProfile>('/auth/profile/email/verify', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export async function cancelOwnEmailChange() {
  return fetchJSON<void>('/auth/profile/email', { method: 'DELETE' });
}

export async function changeOwnPassword(payload: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}) {
  return fetchJSON<void>('/auth/profile/password', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function listOwnSessions() {
  const response = await fetchJSON<{ sessions: SessionView[] }>('/auth/me/sessions');
  return response.sessions;
}

export async function endOwnSession(sid: string) {
  return fetchJSON<void>(`/auth/me/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE' });
}

export async function getOwnActivity(cursor?: string | null) {
  const query = new URLSearchParams({ limit: '10' });
  if (cursor) query.set('cursor', cursor);
  return fetchJSON<ActivityPage>(`/auth/profile/activity?${query.toString()}`);
}

export async function getActivityCatalog() {
  return fetchJSON<ActivityCatalog>('/auth/activity/catalog');
}

export async function getOwnDeletionRequest() {
  const response = await fetchJSON<{ request: DeletionRequest | null }>('/auth/profile/deletion-request');
  return response.request;
}

export async function verifyPasswordForDeletion(password: string) {
  return fetchJSON<{ reauthToken: string; expiresAt: string }>('/auth/profile/verify-password', {
    method: 'POST',
    body: JSON.stringify({ password, purpose: 'ACCOUNT_DELETION' }),
  });
}

export async function requestOwnDeletion(reauthToken: string, reason: string) {
  return fetchJSON<DeletionRequest>('/auth/profile/deletion-request', {
    method: 'POST',
    body: JSON.stringify({ reauthToken, ...(reason.trim() ? { reason: reason.trim() } : {}) }),
  });
}

export async function cancelOwnDeletionRequest() {
  return fetchJSON<void>('/auth/profile/deletion-request', { method: 'DELETE' });
}
