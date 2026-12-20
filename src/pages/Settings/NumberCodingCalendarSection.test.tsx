// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import NumberCodingCalendarSection from './NumberCodingCalendarSection';
import {
  createNumberCodingException,
  getNumberCodingCalendar,
  publishNumberCodingException,
  type NumberCodingCalendarResponse,
  type NumberCodingException,
} from '../../lib/api/numberCodingCalendarService';

vi.mock('../../lib/api/numberCodingCalendarService', () => ({
  createNumberCodingException: vi.fn(),
  getNumberCodingCalendar: vi.fn(),
  publishNumberCodingException: vi.fn(),
  revokeNumberCodingException: vi.fn(),
  updateNumberCodingException: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const calendar = (exceptions: NumberCodingException[] = []): NumberCodingCalendarResponse => ({
  policyVersion: 'number-coding-v3-r0',
  calendarRevision: 0,
  exceptions,
});

describe('NumberCodingCalendarSection', () => {
  it('creates source-backed entries as drafts', async () => {
    vi.mocked(getNumberCodingCalendar).mockResolvedValue(calendar());
    vi.mocked(createNumberCodingException).mockResolvedValue({} as never);
    render(<NumberCodingCalendarSection currentAdminId="admin-a" />);

    const today = new Date();
    const serviceDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-07`;
    fireEvent.click(screen.getByLabelText('Service date'));
    fireEvent.click(screen.getByRole('button', { name: '7', exact: true }));
    fireEvent.change(screen.getByLabelText('Calendar title'), { target: { value: 'Official holiday' } });
    fireEvent.change(screen.getByLabelText(/Suspension starts \(optional\)/), { target: { value: '08:00' } });
    fireEvent.change(screen.getByLabelText('Issuing authority'), { target: { value: 'Office of the President' } });
    fireEvent.change(screen.getByLabelText('Official notice / reference'), { target: { value: 'Proclamation No. 123' } });
    fireEvent.change(screen.getByLabelText('Official source URL'), { target: { value: 'https://example.gov.ph/proclamation' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));

    await waitFor(() => expect(createNumberCodingException).toHaveBeenCalledWith(expect.objectContaining({
      serviceDate,
      label: 'Official holiday',
      scope: 'ALL_ROUTES',
      suspendFrom: '08:00',
      authority: 'Office of the President',
      sourceUrl: 'https://example.gov.ph/proclamation',
    })));
  });

  it('allows a different Admin to publish a draft with a review note', async () => {
    const draft = {
      id: 'entry-1',
      serviceDate: '2027-05-07T00:00:00.000Z',
      label: 'Official holiday',
      scope: 'ALL_ROUTES',
      suspendFrom: null,
      suspendUntil: null,
      authority: 'Office of the President',
      authorityReference: 'Proclamation No. 123',
      sourceUrl: 'https://example.gov.ph/proclamation',
      status: 'DRAFT',
      createdById: 'admin-a',
      createdByName: 'Admin A',
      updatedById: 'admin-a',
      updatedByName: 'Admin A',
      publishedByName: null,
      reviewNote: null,
      publishedAt: null,
      revokeReason: null,
      revokedAt: null,
      createdAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z',
      audits: [],
    };
    vi.mocked(getNumberCodingCalendar).mockResolvedValue(calendar([draft as unknown as NumberCodingException]));
    vi.mocked(publishNumberCodingException).mockResolvedValue(draft as unknown as NumberCodingException);
    render(<NumberCodingCalendarSection currentAdminId="admin-b" />);

    await screen.findByRole('button', { name: 'Publish' });
    fireEvent.change(screen.getByLabelText('Review note for publication'), { target: { value: 'Confirmed against the official notice.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    await waitFor(() => expect(publishNumberCodingException).toHaveBeenCalledWith('entry-1', 'Confirmed against the official notice.'));
  });
});
