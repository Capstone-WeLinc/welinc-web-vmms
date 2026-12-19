import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, CalendarDays, CheckCircle2, ExternalLink, LoaderCircle } from 'lucide-react';
import Button from '../../components/ui/Button';
import DatePicker from '../../components/ui/DatePicker';
import {
  createNumberCodingException,
  getNumberCodingCalendar,
  publishNumberCodingException,
  revokeNumberCodingException,
  updateNumberCodingException,
  type NumberCodingCalendarResponse,
  type NumberCodingException,
  type NumberCodingExceptionInput,
} from '../../lib/api/numberCodingCalendarService';

const blankDraft = (): NumberCodingExceptionInput => ({
  serviceDate: '',
  label: '',
  scope: 'ALL_ROUTES',
  suspendFrom: '',
  suspendUntil: '',
  authority: '',
  authorityReference: '',
  sourceUrl: '',
});

const inputClass = 'min-h-11 w-full rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/20 disabled:opacity-60';
const labelClass = 'grid gap-1.5 text-caption font-semibold text-[var(--color-text-secondary)]';

function dateLabel(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

function exceptionInput(entry: NumberCodingException): NumberCodingExceptionInput {
  return {
    serviceDate: entry.serviceDate.slice(0, 10),
    label: entry.label,
    scope: entry.scope,
    suspendFrom: entry.suspendFrom ?? '',
    suspendUntil: entry.suspendUntil ?? '',
    authority: entry.authority,
    authorityReference: entry.authorityReference,
    sourceUrl: entry.sourceUrl,
  };
}

export default function NumberCodingCalendarSection({ currentAdminId }: { currentAdminId: string }) {
  const [calendar, setCalendar] = useState<NumberCodingCalendarResponse | null>(null);
  const [draft, setDraft] = useState<NumberCodingExceptionInput>(blankDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [revokeReasons, setRevokeReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    const result = await getNumberCodingCalendar();
    setCalendar(result);
  }, []);

  useEffect(() => {
    let active = true;
    void getNumberCodingCalendar().then((result) => {
      if (active) setCalendar(result);
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load the number-coding calendar.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const updateField = (key: keyof NumberCodingExceptionInput, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setError('');
    setNotice('');
  };

  const saveDraft = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.serviceDate || !draft.label.trim() || !draft.authority.trim() || !draft.authorityReference.trim() || !draft.sourceUrl.trim()) {
      setError('Complete the date, title, official authority, reference, and source URL.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const normalized = { ...draft, suspendFrom: draft.suspendFrom || undefined, suspendUntil: draft.suspendUntil || undefined };
      if (editingId) await updateNumberCodingException(editingId, normalized);
      else await createNumberCodingException(normalized);
      await refresh();
      setDraft(blankDraft());
      setEditingId(null);
      setNotice(editingId ? 'Draft updated. A different Admin must review it before publication.' : 'Draft saved. A different Admin must review it before publication.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save this calendar draft.');
    } finally {
      setBusy(false);
    }
  };

  const publish = async (entry: NumberCodingException) => {
    const reviewNote = reviewNotes[entry.id]?.trim() ?? '';
    if (entry.updatedById === currentAdminId) {
      setError('A different Admin must review and publish this draft.');
      return;
    }
    if (reviewNote.length < 10) {
      setError('Add a review note of at least 10 characters before publishing.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await publishNumberCodingException(entry.id, reviewNote);
      await refresh();
      setNotice('Official exception published. Eligibility now uses the updated calendar revision.');
    } catch (publishError) {
      setError(publishError instanceof Error ? publishError.message : 'Unable to publish this exception.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (entry: NumberCodingException) => {
    const reason = revokeReasons[entry.id]?.trim() ?? '';
    if (reason.length < 10) {
      setError('Add a revocation reason of at least 10 characters.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await revokeNumberCodingException(entry.id, reason);
      await refresh();
      setNotice('Exception revoked. Its audit history remains available; create a replacement draft if needed.');
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : 'Unable to revoke this exception.');
    } finally {
      setBusy(false);
    }
  };

  const startEditing = (entry: NumberCodingException) => {
    setEditingId(entry.id);
    setDraft(exceptionInput(entry));
    setError('');
    setNotice('');
  };

  const cancelEditing = () => {
    setEditingId(null);
    setDraft(blankDraft());
    setError('');
  };

  return (
    <section aria-labelledby="number-coding-calendar-heading" className="space-y-5 border-t border-[var(--color-divider)] pt-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="number-coding-calendar-heading" className="text-subheading font-bold text-[var(--color-text-primary)]">Number-coding exception calendar</h2>
          <p className="mt-1 max-w-3xl text-body text-[var(--color-text-secondary)]">Record officially announced holidays and suspensions. A second Admin reviews the source before a change affects trip eligibility.</p>
          {calendar && <p className="mt-2 text-caption text-[var(--color-text-secondary)]">Active policy revision {calendar.calendarRevision} · {calendar.exceptions.length} recorded entries</p>}
        </div>
        <span className="inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-1.5 text-caption font-semibold text-[var(--color-text-secondary)]"><CalendarDays size={14} aria-hidden="true" /> Official sources only</span>
      </div>

      {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-[var(--color-brand-danger)]/25 bg-[var(--color-brand-danger)]/5 px-3 py-2.5 text-body"><AlertCircle size={16} className="mt-0.5 shrink-0 text-[var(--color-brand-danger)]" aria-hidden="true" />{error}</div>}
      {notice && <div role="status" className="flex items-start gap-2 rounded-lg border border-[var(--color-brand-success)]/25 bg-[var(--color-brand-success)]/5 px-3 py-2.5 text-body"><CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[var(--color-brand-success)]" aria-hidden="true" />{notice}</div>}

      <form onSubmit={(event) => void saveDraft(event)} className="space-y-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-4 sm:p-5">
        <div>
          <h3 className="font-semibold text-[var(--color-text-primary)]">{editingId ? 'Edit draft' : 'Add an official exception'}</h3>
          <p className="mt-1 text-body text-[var(--color-text-secondary)]">Use the notice’s service date and link the issuing authority’s public source.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className={labelClass}>Service date<DatePicker id="number-coding-service-date" value={draft.serviceDate} onChange={(value) => updateField('serviceDate', value)} disabled={busy} className="w-full" /></label>
          <label className={labelClass}>Calendar title<input required maxLength={120} value={draft.label} onChange={(event) => updateField('label', event.target.value)} placeholder="Eid al-Fitr holiday" disabled={busy} className={inputClass} /></label>
          <label className={labelClass}>Applies to<select value={draft.scope} onChange={(event) => updateField('scope', event.target.value)} disabled={busy} className={inputClass}><option value="ALL_ROUTES">All routes</option><option value="MAKATI_ONLY">Trips including Makati</option></select></label>
          <label className={labelClass}>Suspension starts (optional)<input type="time" value={draft.suspendFrom} onChange={(event) => updateField('suspendFrom', event.target.value)} disabled={busy} className={inputClass} /><span className="font-normal">Leave both blank for all day; use one to suspend from/to midnight.</span></label>
          <label className={labelClass}>Suspension ends (optional)<input type="time" value={draft.suspendUntil} onChange={(event) => updateField('suspendUntil', event.target.value)} disabled={busy} className={inputClass} /></label>
          <label className={labelClass}>Issuing authority<input required maxLength={120} value={draft.authority} onChange={(event) => updateField('authority', event.target.value)} placeholder="Office of the President" disabled={busy} className={inputClass} /></label>
          <label className={labelClass}>Official notice / reference<input required maxLength={160} value={draft.authorityReference} onChange={(event) => updateField('authorityReference', event.target.value)} placeholder="Proclamation No. 123" disabled={busy} className={inputClass} /></label>
          <label className={`${labelClass} sm:col-span-2`}>Official source URL<input required type="url" pattern="https://.*" maxLength={2048} value={draft.sourceUrl} onChange={(event) => updateField('sourceUrl', event.target.value)} placeholder="https://..." disabled={busy} className={inputClass} /></label>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy} loading={busy}>{editingId ? 'Save draft' : 'Save as draft'}</Button>
          {editingId && <Button type="button" variant="secondary" disabled={busy} onClick={cancelEditing}>Cancel edit</Button>}
        </div>
      </form>

      <div className="space-y-3">
        <h3 className="font-semibold text-[var(--color-text-primary)]">Recorded exceptions</h3>
        {loading ? <div className="flex items-center gap-2 py-5 text-body text-[var(--color-text-secondary)]" role="status"><LoaderCircle size={16} className="animate-spin" aria-hidden="true" />Loading calendar entries…</div>
          : error && !calendar ? null
          : !calendar?.exceptions.length ? <p className="rounded-lg border border-dashed border-[var(--color-border)] px-4 py-6 text-body text-[var(--color-text-secondary)]">No dated exceptions yet. Recurring weekday and annual holiday rules continue to apply automatically.</p>
          : calendar.exceptions.map((entry) => <article key={entry.id} className="space-y-3 border-b border-[var(--color-divider)] py-4 last:border-b-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><h4 className="font-semibold text-[var(--color-text-primary)]">{entry.label}</h4><span className={`inline-flex h-6 items-center rounded-pill px-2 text-caption font-semibold ${entry.status === 'PUBLISHED' ? 'bg-[var(--color-success-bg)] text-[var(--color-brand-success)]' : entry.status === 'REVOKED' ? 'bg-[var(--color-input-bg)] text-[var(--color-text-secondary)]' : 'bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]'}`}>{entry.status}</span></div>
                <p className="mt-1 text-body text-[var(--color-text-secondary)]">{dateLabel(entry.serviceDate)} · {entry.scope === 'ALL_ROUTES' ? 'All routes' : 'Trips including Makati'} · {entry.suspendFrom && entry.suspendUntil ? `${entry.suspendFrom}–${entry.suspendUntil}` : 'Full day'}</p>
                <p className="mt-1 text-body text-[var(--color-text-secondary)]">{entry.authority} · {entry.authorityReference}</p>
                <a href={entry.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-body font-medium text-[var(--color-brand-primary)] underline underline-offset-2 focus-visible:outline focus-visible:outline-2">View official source <ExternalLink size={13} aria-hidden="true" /></a>
              </div>
              <p className="text-caption text-[var(--color-text-secondary)]">Created by {entry.createdByName} · Updated by {entry.updatedByName}</p>
            </div>

            {entry.status === 'DRAFT' && <div className="grid gap-3 rounded-lg bg-[var(--color-input-bg)] p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <label className={labelClass}>Review note for publication<textarea minLength={10} maxLength={1000} rows={2} value={reviewNotes[entry.id] ?? ''} onChange={(event) => setReviewNotes((current) => ({ ...current, [entry.id]: event.target.value }))} placeholder="Confirm the official source and affected date…" className="w-full rounded-lg border border-[var(--color-input-border)] bg-[var(--color-surface)] px-3 py-2 text-body text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/20" /></label>
              <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" disabled={busy} onClick={() => startEditing(entry)}>Edit draft</Button><Button type="button" disabled={busy || entry.updatedById === currentAdminId} title={entry.updatedById === currentAdminId ? 'A different Admin must publish this draft.' : undefined} onClick={() => void publish(entry)}>Publish</Button></div>
              {entry.updatedById === currentAdminId && <p className="text-caption text-[var(--color-text-secondary)] sm:col-span-2">Another Admin must review and publish this draft.</p>}
            </div>}

            {entry.status === 'PUBLISHED' && <div className="grid gap-3 rounded-lg bg-[var(--color-input-bg)] p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <label className={labelClass}>Reason to revoke<textarea minLength={10} maxLength={1000} rows={2} value={revokeReasons[entry.id] ?? ''} onChange={(event) => setRevokeReasons((current) => ({ ...current, [entry.id]: event.target.value }))} placeholder="Explain why this published entry should be withdrawn…" className="w-full rounded-lg border border-[var(--color-input-border)] bg-[var(--color-surface)] px-3 py-2 text-body text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/20" /></label>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void revoke(entry)}>Revoke entry</Button>
            </div>}

            <details className="text-body">
              <summary className="w-fit cursor-pointer font-medium text-[var(--color-text-secondary)] focus-visible:outline focus-visible:outline-2">Audit history ({entry.audits.length})</summary>
              <ol className="mt-2 space-y-2 border-l border-[var(--color-divider)] pl-4">
                {entry.audits.map((audit) => <li key={audit.id} className="text-caption text-[var(--color-text-secondary)]"><span className="font-semibold text-[var(--color-text-primary)]">{audit.action}</span> · {audit.actorName} · {new Date(audit.createdAt).toLocaleString()}{audit.reason && <p className="mt-0.5">{audit.reason}</p>}</li>)}
              </ol>
              {entry.reviewNote && <p className="mt-2 text-caption text-[var(--color-text-secondary)]">Publication review: {entry.reviewNote}</p>}
              {entry.revokeReason && <p className="mt-2 text-caption text-[var(--color-text-secondary)]">Revocation reason: {entry.revokeReason}</p>}
            </details>
          </article>)}
      </div>
    </section>
  );
}
