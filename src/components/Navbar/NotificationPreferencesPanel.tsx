import { ArrowLeft, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  getVmmsNotificationPreferences,
  updateVmmsNotificationPreferences,
  type OptionalNotificationPreferenceKey,
  type VmmsNotificationPreferences,
} from '../../lib/api/notificationPreferences';
import NotificationDesktopPopupsRow from './NotificationDesktopPopupsRow';

const optionalRows: Array<{
  kind: 'optional';
  group: string;
  label: string;
  description: string;
  emailKey: OptionalNotificationPreferenceKey;
  pushKey: OptionalNotificationPreferenceKey;
  preference: keyof VmmsNotificationPreferences['optional'];
}> = [
  {
    kind: 'optional',
    group: 'Reports',
    label: 'Scheduled reports',
    description: 'Daily or monthly fleet reports for management accounts.',
    emailKey: 'scheduledReportEmail',
    pushKey: 'scheduledReportPush',
    preference: 'scheduledReport',
  },
];

const requiredRows = [
  { kind: 'required' as const, group: 'Maintenance', label: 'Maintenance escalations', description: 'Staged overdue work-order alerts sent to eligible Admin and Operations recipients.' },
  { kind: 'required' as const, group: 'Fuel', label: 'Fuel anomalies and referrals', description: 'Fuel alerts sent to eligible Admin and Operations recipients.' },
  { kind: 'required' as const, group: 'Fleet operations', label: 'BMS handoff reviews', description: 'Trip odometer and defect review events sent to eligible Admin and Operations recipients.' },
  { kind: 'required' as const, group: 'Fleet operations', label: 'VRMS repair updates', description: 'Repair referral and closeout updates sent to eligible Admin and Operations recipients.' },
];

const defaultPreferences: Partial<Record<OptionalNotificationPreferenceKey, boolean>> = {
  scheduledReportEmail: false,
  scheduledReportPush: false,
};

const groupOrder = ['Maintenance', 'Fuel', 'Fleet operations', 'Reports'];
const notificationRows = [...requiredRows, ...optionalRows].sort((a, b) =>
  groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group),
);
const notificationGroups = groupOrder.map((group) => ({
  group,
  rows: notificationRows.filter((row) => row.group === group),
})).filter(({ rows }) => rows.length > 0);

function PreferenceSwitch({ checked, disabled, label, onChange }: {
  checked: boolean;
  disabled: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-50 ${checked ? 'border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)]' : 'border-[var(--color-border)] bg-[var(--color-page-bg)]'}`}>
      <span className={`size-4 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
    </button>
  );
}

export default function NotificationPreferencesPanel({ userId, onBack, onClose }: {
  userId: string;
  onBack: () => void;
  onClose: () => void;
}) {
  const [preferences, setPreferences] = useState<VmmsNotificationPreferences | null>(null);
  const [saving, setSaving] = useState<OptionalNotificationPreferenceKey | 'reset' | null>(null);
  const [error, setError] = useState('');
  const [savedMessage, setSavedMessage] = useState('');
  const [retrySave, setRetrySave] = useState<(() => void) | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [loadedRequestKey, setLoadedRequestKey] = useState<string | null>(null);
  const requestKey = JSON.stringify([userId, reloadVersion]);
  const isLoadedForCurrentRequest = loadedRequestKey === requestKey;
  const currentPreferences = isLoadedForCurrentRequest ? preferences : null;
  const loading = !isLoadedForCurrentRequest;
  const visibleError = isLoadedForCurrentRequest ? error : '';

  useEffect(() => {
    let current = true;
    if (!userId) return () => { current = false; };
    void getVmmsNotificationPreferences()
      .then((result) => {
        if (!current) return;
        setPreferences(result);
        setError('');
        setSavedMessage('');
        setRetrySave(null);
        setLoadedRequestKey(requestKey);
      })
      .catch(() => {
        if (!current) return;
        setPreferences(null);
        setError('Notification settings could not be loaded.');
        setRetrySave(null);
        setLoadedRequestKey(requestKey);
      });
    return () => { current = false; };
  }, [requestKey, userId]);

  const change = async (key: OptionalNotificationPreferenceKey, enabled: boolean) => {
    setSaving(key);
    setError('');
    setSavedMessage('');
    setRetrySave(null);
    try {
      setPreferences(await updateVmmsNotificationPreferences({ [key]: enabled }));
      setSavedMessage('Notification preference saved.');
    } catch {
      setError('Notification setting could not be saved.');
      setRetrySave(() => () => { void change(key, enabled); });
    } finally {
      setSaving(null);
    }
  };

  const reset = async () => {
    setSaving('reset');
    setError('');
    setSavedMessage('');
    try {
      setPreferences(await updateVmmsNotificationPreferences(defaultPreferences));
      setSavedMessage('Notification settings reset to defaults.');
    } catch {
      setError('Notification settings could not be reset.');
      setRetrySave(() => () => { void reset(); });
    } finally {
      setSaving(null);
    }
  };

  const emailAvailable = currentPreferences?.delivery.emailAvailable ?? false;
  const pushDeviceRegistered = currentPreferences?.delivery.pushDeviceRegistered ?? false;
  const channelColumns = pushDeviceRegistered
    ? 'grid-cols-[minmax(0,1fr)_repeat(3,2.75rem)]'
    : 'grid-cols-[minmax(0,1fr)_repeat(2,2.75rem)]';

  const content = (
    <>
      {visibleError && <p className="mb-3 text-sm text-[var(--color-brand-danger)]" role="alert">{visibleError} <button type="button" className="font-semibold underline" onClick={() => retrySave ? retrySave() : setReloadVersion((value) => value + 1)}>{retrySave ? 'Retry save' : 'Try again'}</button></p>}
      <div className="space-y-4">
        {!emailAvailable && currentPreferences && <p className="mx-4 mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg-hover)] px-3 py-3 text-sm text-[var(--color-text-secondary)]">Email isn&apos;t set up on this server, so notifications reach your bell only.</p>}
        {notificationGroups.map(({ group, rows }) => <section key={group} role="group" aria-label={group} className="min-w-0 max-w-full">
          <div className={`grid ${channelColumns} items-end gap-x-2 px-4 pt-4 pb-1`}>
            <h3 className="min-w-0 text-xs font-semibold text-[var(--color-text-secondary)]">{group}</h3>
            <span aria-hidden="true" className="text-center text-xs text-[var(--color-text-secondary)]">Bell</span>
            <span aria-hidden="true" className="text-center text-xs text-[var(--color-text-secondary)]">Email</span>
            {pushDeviceRegistered && <span aria-hidden="true" className="text-center text-xs text-[var(--color-text-secondary)]">Push</span>}
          </div>
          <ul className="flex min-w-0 flex-col">
            {rows.map((row) => {
              const optionalRow = row.kind === 'optional';
              const value = optionalRow ? currentPreferences?.optional[row.preference] : null;
              return <li key={row.label} className={`grid min-w-0 ${channelColumns} items-start gap-x-2 border-b border-[var(--color-divider)] px-4 py-3 last:border-b-0`}>
                <div className="min-w-0">
                  <p title={row.description} className="break-words text-sm text-[var(--color-text-primary)]">{row.label}</p>
                </div>
                <span className="flex justify-center pt-0.5"><PreferenceSwitch label={`Inbox for ${row.label.toLowerCase()}`} checked disabled={true} onChange={() => undefined} /></span>
                {optionalRow ? <>
                  <span className="flex justify-center pt-0.5"><PreferenceSwitch label={`Email for ${row.label.toLowerCase()}`} checked={value?.email ?? false} disabled={loading || saving !== null || !currentPreferences || !emailAvailable} onChange={(enabled) => void change(row.emailKey, enabled)} /></span>
                  {pushDeviceRegistered && <span className="flex justify-center pt-0.5"><PreferenceSwitch label={`Push for ${row.label.toLowerCase()}`} checked={value?.push ?? false} disabled={loading || saving !== null || !currentPreferences} onChange={(enabled) => void change(row.pushKey, enabled)} /></span>}
                </> : <>
                  <span className="flex justify-center pt-0.5"><PreferenceSwitch label={`Email for ${row.label.toLowerCase()}`} checked={emailAvailable} disabled onChange={() => undefined} /></span>
                  {pushDeviceRegistered && <span className="flex justify-center pt-0.5"><PreferenceSwitch label={`Push for ${row.label.toLowerCase()}`} checked disabled onChange={() => undefined} /></span>}
                </>}
              </li>;
            })}
          </ul>
        </section>)}
        <NotificationDesktopPopupsRow />
        <div className="-mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-divider)] px-4 pt-3">
          {loading && <p role="status" className="text-sm text-[var(--color-text-secondary)]">Loading notification settings...</p>}
          {isLoadedForCurrentRequest && savedMessage && <p role="status" className="text-sm text-[var(--color-brand-success)]">{savedMessage}</p>}
          <button type="button" disabled={loading || saving !== null || !currentPreferences || !currentPreferences.optional.scheduledReport.email && !currentPreferences.optional.scheduledReport.push} onClick={() => void reset()} className="inline-flex min-h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-[var(--color-brand-primary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-50"><RotateCcw className="size-4" aria-hidden="true" />Reset to defaults</button>
        </div>
      </div>
    </>
  );

  return (
    <section aria-label="Notification settings" className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-2 border-b border-[var(--color-divider)] px-3 py-3 pr-12 sm:pr-4">
        <button type="button" onClick={onBack} aria-label="Back to notifications" className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)]">
          <ArrowLeft className="size-5" aria-hidden="true" />
        </button>
        <h2 className="min-w-0 flex-1 text-lg font-semibold text-[var(--color-text-primary)]">Notification settings</h2>
        <button type="button" onClick={onClose} aria-label="Close notification settings" className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)]">
          <X className="size-5" aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">{content}</div>
    </section>
  );
}
