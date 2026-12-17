import { fetchJSON } from './httpClient';

export type NumberCodingExceptionStatus = 'DRAFT' | 'PUBLISHED' | 'REVOKED';
export type NumberCodingExceptionScope = 'ALL_ROUTES' | 'MAKATI_ONLY';

export type NumberCodingExceptionInput = {
  serviceDate: string;
  label: string;
  scope: NumberCodingExceptionScope;
  suspendFrom?: string;
  suspendUntil?: string;
  authority: string;
  authorityReference: string;
  sourceUrl: string;
};

export type NumberCodingCalendarAudit = {
  id: string;
  action: 'CREATED' | 'UPDATED' | 'PUBLISHED' | 'REVOKED';
  actorName: string;
  reason: string | null;
  createdAt: string;
};

export type NumberCodingException = NumberCodingExceptionInput & {
  id: string;
  serviceDate: string;
  status: NumberCodingExceptionStatus;
  createdById: string;
  createdByName: string;
  updatedById: string;
  updatedByName: string;
  publishedByName: string | null;
  reviewNote: string | null;
  publishedAt: string | null;
  revokeReason: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
  audits: NumberCodingCalendarAudit[];
};

export type NumberCodingCalendarResponse = {
  policyVersion: string;
  calendarRevision: number;
  exceptions: NumberCodingException[];
};

const BASE = '/settings/number-coding-calendar';

export const getNumberCodingCalendar = () =>
  fetchJSON<NumberCodingCalendarResponse>(BASE);

export const createNumberCodingException = (input: NumberCodingExceptionInput) =>
  fetchJSON<NumberCodingException>(BASE, {
    method: 'POST',
    body: JSON.stringify(input),
  });

export const updateNumberCodingException = (id: string, input: NumberCodingExceptionInput) =>
  fetchJSON<NumberCodingException>(`${BASE}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });

export const publishNumberCodingException = (id: string, reviewNote: string) =>
  fetchJSON<NumberCodingException>(`${BASE}/${encodeURIComponent(id)}/publish`, {
    method: 'POST',
    body: JSON.stringify({ reviewNote }),
  });

export const revokeNumberCodingException = (id: string, reason: string) =>
  fetchJSON<NumberCodingException>(`${BASE}/${encodeURIComponent(id)}/revoke`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
