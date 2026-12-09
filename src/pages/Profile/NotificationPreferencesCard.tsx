import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import Card from '../../components/ui/Card';
import {
  getVmmsNotificationPreferences,
  updateVmmsNotificationPreferences,
  type OptionalNotificationPreferenceKey,
  type VmmsNotificationPreferences,
} from '../../lib/api/notificationPreferences';

const optionalRows: Array<{
  label: string;
  description: string;
  emailKey: OptionalNotificationPreferenceKey;
  pushKey: OptionalNotificationPreferenceKey;
  preference: keyof VmmsNotificationPreferences['optional'];
}> = [
  {
    label: 'Odometer reminders',
    description: 'A heads-up as an odometer-based service approaches its target.',
    emailKey: 'odometerReminderEmail',
    pushKey: 'odometerReminderPush',
    preference: 'odometerReminder',
  },
  {
    label: 'Scheduled reports',
    description: 'Daily or monthly fleet reports for management accounts.',
    emailKey: 'scheduledReportEmail',
    pushKey: 'scheduledReportPush',
    preference: 'scheduledReport',
  },
  {
    label: 'System announcements',
    description: 'When available, announcements follow the audience selected by an authorized publisher.',
    emailKey: 'systemAnnouncementEmail',
    pushKey: 'systemAnnouncementPush',
    preference: 'systemAnnouncement',
  },
];

const requiredRows = [
  { label: 'Work-order assignments and deadlines', description: 'Sent to the assigned mechanic; overdue notices escalate by stage.' },
  { label: 'Fuel alerts and referrals', description: 'Sent to eligible Admin and Operations recipients.' },
  { label: 'BMS review events', description: 'Accepted trip evidence is sent to eligible Admin and Operations recipients.' },
];

function Availability({ available, availableLabel, unavailableLabel }: {
  available: boolean;
  availableLabel: string;
  unavailableLabel: string;
}) {
  return (
    <span className={`inline-flex min-h-7 items-center justify-center rounded-full px-2.5 text-xs font-semibold ${available ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
      {available ? availableLabel : unavailableLabel}
    </span>
  );
}

export default function NotificationPreferencesCard({ userId }: { userId: string }) {
  const [preferences, setPreferences] = useState<VmmsNotificationPreferences | null>(null);
  const [saving, setSaving] = useState<OptionalNotificationPreferenceKey | null>(null);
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
      .catch((reason: unknown) => {
        if (!current) return;
        setPreferences(null);
        setError(reason instanceof Error ? reason.message : 'Notification settings could not be loaded.');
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
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Notification setting could not be saved.');
      setRetrySave(() => () => { void change(key, enabled); });
    } finally {
      setSaving(null);
    }
  };

  const emailAvailable = currentPreferences?.delivery.emailAvailable ?? false;
  const pushDeviceRegistered = currentPreferences?.delivery.pushDeviceRegistered ?? false;

  return (
    <div id="notification-preferences" className="scroll-mt-24">
    <Card title="Notification preferences" subtitle="Choose optional alerts and see which delivery channels are ready for this account." icon={<BellRing className="size-5 text-[var(--color-brand-primary)]" aria-hidden="true" />}>
      {visibleError && <p className="mb-3 text-sm text-[var(--color-brand-danger)]" role="alert">{visibleError} <button type="button" className="font-semibold underline" onClick={() => retrySave ? retrySave() : setReloadVersion((value) => value + 1)}>{retrySave ? 'Retry save' : 'Try again'}</button></p>}
      <div className="space-y-6">
        <section aria-labelledby="vmms-required-notifications">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 id="vmms-required-notifications" className="font-semibold">Required alerts</h3>
              <p className="mt-1 max-w-2xl text-sm text-[var(--color-text-secondary)]">Inbox alerts stay on. Email and push are sent when the channel is available and the event includes your account.</p>
            </div>
            <div className="flex flex-wrap gap-2" aria-label="Delivery channel readiness">
              <Availability available={emailAvailable} availableLabel="Email ready" unavailableLabel="Email unavailable" />
              <Availability available={pushDeviceRegistered} availableLabel="Phone registered" unavailableLabel="No phone registered" />
            </div>
          </div>
          <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--color-border)]">
            <div className="min-w-[540px]">
              <div className="grid grid-cols-[minmax(0,1fr)_5rem_5rem_6.5rem] gap-3 bg-[#070b45] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-white">
                <span>Event</span><span className="text-center">Inbox</span><span className="text-center">Email</span><span className="text-center">Push</span>
              </div>
              {requiredRows.map((row) => (
                <div key={row.label} className="grid min-h-16 grid-cols-[minmax(0,1fr)_5rem_5rem_6.5rem] items-center gap-3 border-t border-[var(--color-divider)] px-4 py-3 first:border-t-0">
                  <div className="min-w-0"><p className="text-sm font-medium">{row.label}</p><p className="text-xs leading-5 text-[var(--color-text-secondary)]">{row.description}</p></div>
                  <span className="text-center text-xs font-semibold text-emerald-800">Always on</span>
                  <span className="text-center text-xs font-semibold text-[var(--color-text-secondary)]">{emailAvailable ? 'Available' : 'Unavailable'}</span>
                  <span className="text-center text-xs font-semibold text-[var(--color-text-secondary)]">{pushDeviceRegistered ? 'Available' : 'No device'}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="vmms-optional-notifications">
          <div className="mb-3">
            <h3 id="vmms-optional-notifications" className="font-semibold">Optional alerts</h3>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Your choices apply to this VMMS account only.</p>
            {!emailAvailable && currentPreferences && <p className="mt-2 text-xs text-[var(--color-text-secondary)]">Email is not configured for this VMMS environment.</p>}
            {!pushDeviceRegistered && currentPreferences && <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Register a phone in the VMMS mobile app to use push alerts.</p>}
          </div>
          <div className="overflow-x-auto rounded-xl border border-[var(--color-border)]">
          <div className="min-w-[460px]">
          <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] gap-x-3 border-b border-[var(--color-divider)] bg-[var(--color-card-bg-hover)] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">
            <span>Event</span><span className="text-center">Email</span><span className="text-center">Push</span>
          </div>
          {optionalRows.map((row) => {
            const value = currentPreferences?.optional[row.preference];
            return (
              <div key={row.preference} className="grid min-h-16 grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] items-center gap-x-3 border-b border-[var(--color-divider)] px-4 py-3 last:border-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{row.label}</p>
                  <p className="text-xs leading-5 text-[var(--color-text-secondary)]">{row.description}</p>
                </div>
                <label className="flex justify-center" aria-label={`Email for ${row.label.toLowerCase()}`}>
                  <input type="checkbox" className="size-4 accent-[#1a1f6e]" checked={value?.email ?? false} disabled={loading || saving !== null || !currentPreferences || !emailAvailable} onChange={(event) => void change(row.emailKey, event.target.checked)} />
                </label>
                <label className="flex justify-center" aria-label={`Push for ${row.label.toLowerCase()}`}>
                  <input type="checkbox" className="size-4 accent-[#1a1f6e]" checked={value?.push ?? false} disabled={loading || saving !== null || !currentPreferences || !pushDeviceRegistered} onChange={(event) => void change(row.pushKey, event.target.checked)} />
                </label>
              </div>
            );
          })}
          </div>
          </div>
        </section>

        {loading && <p role="status" className="text-sm text-[var(--color-text-secondary)]">Loading notification settings...</p>}
        {isLoadedForCurrentRequest && savedMessage && <p role="status" className="text-sm text-[var(--color-brand-success)]">{savedMessage}</p>}
      </div>
    </Card>
    </div>
  );
}
