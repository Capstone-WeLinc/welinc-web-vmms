import { useEffect, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, LoaderCircle, XCircle } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '../../components/PageHeader/PageHeader';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import FormInput from '../../components/ui/FormInput';
import { ToastNotification } from '../../components/ui';
import { useAuthStore } from '../../store/authStore';
import { decideBmsOperationalHandoff, getBmsOperationalHandoffs, type BmsOperationalHandoff } from '../../lib/api/vmmsApi';
import { formatRecordReference } from '../../lib/utils/displayReference';
import { formatInspectionItemLabel } from '../../lib/utils/inspectionItemLabel';

const handoffTitle = {
  TRIP_ODOMETER: 'Completed-trip odometer evidence',
  UTILIZATION_SUMMARY: 'Utilization summary',
  PRE_TRIP_DEFECT: 'Pre-trip inspection defect',
  POST_TRIP_DEFECT: 'Post-trip inspection defect',
} as const;

export default function BmsOperationalHandoffs() {
  const [searchParams] = useSearchParams();
  const selectedId = searchParams.get('handoff');
  const role = useAuthStore((state) => state.currentUser?.role);
  const canReview = role === 'OPERATIONS';
  const [items, setItems] = useState<BmsOperationalHandoff[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    if (!successMessage) return;
    const timeout = window.setTimeout(() => setSuccessMessage(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [successMessage]);

  useEffect(() => {
    let current = true;
    void getBmsOperationalHandoffs()
      .then((result) => {
        if (current) setItems(result);
      })
      .catch((reason: unknown) => {
        if (current) setError(reason instanceof Error ? reason.message : 'Trip handoffs could not be loaded.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, []);

  const decide = async (item: BmsOperationalHandoff, decision: 'CONFIRMED' | 'DISMISSED') => {
    const reason = reasons[item.id]?.trim();
    if (!canReview || !reason) return;
    setSavingId(item.id);
    setError('');
    try {
      await decideBmsOperationalHandoff(item.id, decision, reason);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      setReasons((current) => Object.fromEntries(
        Object.entries(current).filter(([id]) => id !== item.id),
      ));
      const subject = item.handoffType === 'TRIP_ODOMETER' ? 'Trip odometer evidence' : handoffTitle[item.handoffType];
      setSuccessMessage(`${subject} ${decision.toLowerCase()}.`);
    } catch (reasonError) {
      setError(reasonError instanceof Error ? reasonError.message : 'The handoff decision could not be saved.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {successMessage && <ToastNotification type="success" message={successMessage} />}
      <PageHeader icon={ArrowLeftRight} title="Trip handoffs" subtitle="Review trip and fleet evidence received from BMS. Confirmation means the item is pending review, not already applied or resolved." />
      {error && <p className="rounded-lg border border-[var(--color-brand-danger)]/30 bg-[var(--color-brand-danger)]/5 p-3 text-body text-[var(--color-brand-danger)]" role="alert">{error}</p>}
      {loading ? <div className="flex items-center gap-2 text-body text-[var(--color-text-secondary)]" role="status"><LoaderCircle className="size-4 animate-spin" />Loading trip handoffs…</div> : items.length === 0 ? <Card title="No pending reviews"><p className="text-body text-[var(--color-text-secondary)]">There are no trip handoffs waiting for Operations.</p></Card> : (
        <div className="space-y-4">
          {items.map((item) => {
            const payload = item.payload;
            const odometer = typeof payload.odometerKm === 'number' ? payload.odometerKm : null;
            const failedItems = Array.isArray(payload.failedItems) ? payload.failedItems : [];
            const selected = item.id === selectedId;
            return (
              <Card key={item.id} title={handoffTitle[item.handoffType]} subtitle={`${item.vehiclePlate} · Received ${new Date(item.receivedAt).toLocaleString()}`}>
                <div className={`space-y-4 rounded-lg border p-4 ${selected ? 'border-[var(--color-brand-primary)] ring-2 ring-[var(--color-brand-primary)]/20' : 'border-[var(--color-divider)]'}`}>
                  {odometer !== null && <p className="text-body"><span className="font-semibold">Reported reading:</span> {odometer.toLocaleString()} km. The vehicle master reading remains unchanged until Operations confirms.</p>}
                  {failedItems.length > 0 && <div><p className="text-body font-semibold">Failed inspection items</p><ul className="mt-2 list-disc space-y-1 pl-5 text-body text-[var(--color-text-secondary)]">{failedItems.map((entry, index) => {
                    const itemRecord = typeof entry === 'object' && entry !== null ? entry as Record<string, unknown> : {};
                    const code = typeof itemRecord.itemCode === 'string' ? formatInspectionItemLabel(itemRecord.itemCode) : `Item ${index + 1}`;
                    const severity = typeof itemRecord.severity === 'string' ? itemRecord.severity : 'Unspecified';
                    return <li key={`${code}-${index}`}>{code} · {severity}</li>;
                  })}</ul></div>}
                  {(item.handoffType === 'PRE_TRIP_DEFECT' || item.handoffType === 'POST_TRIP_DEFECT') && <dl className="grid gap-2 text-body sm:grid-cols-2">
                    <div><dt className="font-semibold">Inspection reference</dt><dd className="text-[var(--color-text-secondary)]">{formatRecordReference('Inspection', payload.inspectionId)}</dd></div>
                    <div><dt className="font-semibold">Completed trip reference</dt><dd className="text-[var(--color-text-secondary)]">{formatRecordReference('Trip', payload.tripId)}</dd></div>
                    <div><dt className="font-semibold">Checklist version</dt><dd className="text-[var(--color-text-secondary)]">{String(payload.checklistVersion ?? 'Not provided')}</dd></div>
                    <div><dt className="font-semibold">Inspection completed</dt><dd className="text-[var(--color-text-secondary)]">{String(payload.completedAt ?? 'Not provided')}</dd></div>
                  </dl>}
                  {(item.handoffType === 'PRE_TRIP_DEFECT' || item.handoffType === 'POST_TRIP_DEFECT') && <p className="text-body text-[var(--color-text-secondary)]">Reviewing this report does not clear BMS dispatch holds or automatically change VMMMS vehicle, schedule, odometer, or work-order state.</p>}
                  {item.handoffType === 'UTILIZATION_SUMMARY' && <p className="text-body text-[var(--color-text-secondary)]">This summary is evidence only. It does not update the odometer or change a maintenance schedule.</p>}
                  {canReview ? (
                    <div className="space-y-3 border-t border-[var(--color-divider)] pt-3">
                      <label className="block text-body font-medium" htmlFor={`handoff-reason-${item.id}`}>Decision reason <span className="text-[var(--color-brand-danger)]">*</span></label>
                      <FormInput id={`handoff-reason-${item.id}`} value={reasons[item.id] ?? ''} onChange={(event) => setReasons((current) => ({ ...current, [item.id]: event.target.value }))} maxLength={1000} required placeholder="Enter the review reason" />
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" disabled={!reasons[item.id]?.trim() || savingId !== null} loading={savingId === item.id} onClick={() => void decide(item, 'CONFIRMED')}><CheckCircle2 className="mr-1.5 size-4" />Confirm</Button>
                        <Button type="button" variant="secondary" disabled={!reasons[item.id]?.trim() || savingId !== null} onClick={() => void decide(item, 'DISMISSED')}><XCircle className="mr-1.5 size-4" />Dismiss</Button>
                      </div>
                    </div>
                  ) : <p className="text-body text-[var(--color-text-secondary)]">Operations makes the review decision. Admin can monitor pending handoffs.</p>}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
