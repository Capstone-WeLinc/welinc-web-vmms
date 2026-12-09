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
  { label: 'Maintenance escalations', description: 'Admin and Operations receive these only when included by the escalation stage policy.' },
  { label: 'Fuel alerts and referrals', description: 'Fuel anomalies, escalations, and accepted fuel referrals go to Admin and Operations.' },
  { label: 'BMS review events', description: 'Accepted odometer and pre-trip defect evidence goes to Admin and Operations for review.' },
];

export default function NotificationPreferencesCard({ userId }: { userId: string }) {
  const [preferences, setPreferences] = useState<VmmsNotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<OptionalNotificationPreferenceKey | null>(null);
  const [error, setError] = useState('');
  const [savedMessage, setSavedMessage] = useState('');
  const [retrySave, setRetrySave] = useState<(() => void) | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    let current = true;
    setPreferences(null);
    setLoading(true);
    setError('');
    setSavedMessage('');
    setRetrySave(null);
    if (!userId) {
      setLoading(false);
      return () => { current = false; };
    }
    void getVmmsNotificationPreferences()
      .then((result) => { if (current) setPreferences(result); })
      .catch((reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : 'Notification settings could not be loaded.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [userId, reloadVersion]);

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

  return (
    <Card title="VMMS notification preferences" subtitle="Choose optional email and push alerts. Required operational notifications stay on." icon={<BellRing className="size-5 text-[var(--color-brand-primary)]" aria-hidden="true" />}>
      {error && <p className="mb-3 text-sm text-[var(--color-brand-danger)]" role="alert">{error} <button type="button" className="font-semibold underline" onClick={() => retrySave ? retrySave() : setReloadVersion((value) => value + 1)}>{retrySave ? 'Retry save' : 'Try again'}</button></p>}
      <div className="space-y-4">
        <section className="rounded-lg border border-[var(--color-divider)] p-4" aria-labelledby="vmms-required-notifications">
          <h3 id="vmms-required-notifications" className="font-semibold">Required alerts</h3>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Inbox is always on. Email and push stay enabled whenever event recipient rules include this account.</p>
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]"><span>Event</span><span className="text-center">Email</span><span className="text-center">Push</span></div>
            {requiredRows.map((row) => (
              <div key={row.label} className="grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] items-center gap-x-3 gap-y-1 border-t border-[var(--color-divider)] pt-3 first:border-0 first:pt-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{row.label}</p>
                  <p className="text-xs leading-5 text-[var(--color-text-secondary)]">{row.description}</p>
                </div>
                <label className="flex justify-center" aria-label={`Email required for ${row.label}`}><input type="checkbox" checked disabled /></label>
                <label className="flex justify-center" aria-label={`Push required for ${row.label}`}><input type="checkbox" checked disabled /></label>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-[var(--color-divider)]" aria-labelledby="vmms-optional-notifications">
          <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] gap-x-3 border-b border-[var(--color-divider)] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">
            <h3 id="vmms-optional-notifications" className="text-xs">Optional alerts</h3><span className="text-center">Email</span><span className="text-center">Push</span>
          </div>
          {optionalRows.map((row) => {
            const value = preferences?.optional[row.preference];
            return (
              <div key={row.preference} className="grid min-h-16 grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] items-center gap-x-3 border-b border-[var(--color-divider)] px-4 py-3 last:border-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{row.label}</p>
                  <p className="text-xs leading-5 text-[var(--color-text-secondary)]">{row.description}</p>
                </div>
                <label className="flex justify-center" aria-label={`Email for ${row.label.toLowerCase()}`}>
                  <input type="checkbox" checked={value?.email ?? false} disabled={loading || saving !== null || !preferences} onChange={(event) => void change(row.emailKey, event.target.checked)} />
                </label>
                <label className="flex justify-center" aria-label={`Push for ${row.label.toLowerCase()}`}>
                  <input type="checkbox" checked={value?.push ?? false} disabled={loading || saving !== null || !preferences} onChange={(event) => void change(row.pushKey, event.target.checked)} />
                </label>
              </div>
            );
          })}
        </section>

        <p className="text-xs leading-5 text-[var(--color-text-secondary)]">Push goes to registered VMMS mobile devices and still depends on device notification permission. Changing these settings affects this VMMS account only.</p>
        {loading && <p role="status" className="text-sm text-[var(--color-text-secondary)]">Loading notification settings...</p>}
        {savedMessage && <p role="status" className="text-sm text-[var(--color-brand-success)]">{savedMessage}</p>}
      </div>
    </Card>
  );
}
