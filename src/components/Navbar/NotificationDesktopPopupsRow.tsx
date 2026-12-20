import { useEffect, useId, useState } from 'react';
import { desktopNotificationState, setDesktopNotifications, type DesktopNotificationState } from '../../lib/notifications/desktopPopups';

const notes: Record<DesktopNotificationState, string> = {
  unsupported: 'This browser cannot show desktop notifications.',
  denied: "Your browser blocks desktop notifications. Allow them in this site's browser settings, then turn this on again.",
  off: 'New VMMMS notifications appear on your desktop while this tab is in the background. This setting applies to this browser.',
  on: 'New VMMMS notifications appear on your desktop while this tab is in the background. This setting applies to this browser.',
};

export default function NotificationDesktopPopupsRow() {
  const [state, setState] = useState<DesktopNotificationState>(desktopNotificationState);
  const [asking, setAsking] = useState(false);
  const noteId = useId();

  useEffect(() => {
    const refresh = () => setState(desktopNotificationState());
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  const toggle = (enabled: boolean) => {
    setAsking(true);
    void setDesktopNotifications(enabled)
      .then(setState)
      .catch(() => setState(desktopNotificationState()))
      .finally(() => setAsking(false));
  };

  return <section role="group" aria-label="This browser">
    <h3 className="px-4 pt-4 pb-1 text-caption font-semibold text-[var(--color-text-secondary)]">This browser</h3>
    <div className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-body text-[var(--color-text-primary)]">Desktop notifications</p>
        <p id={noteId} className={`mt-0.5 text-caption leading-5 ${state === 'denied' ? 'text-[var(--color-brand-warning)]' : 'text-[var(--color-text-secondary)]'}`}>{notes[state]}</p>
      </div>
      <button type="button" role="switch" aria-checked={state === 'on'} aria-label="Desktop notifications" aria-describedby={noteId} disabled={asking || state === 'unsupported' || state === 'denied'} onClick={() => toggle(state !== 'on')} className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-50 ${state === 'on' ? 'border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)]' : 'border-[var(--color-border)] bg-[var(--color-page-bg)]'}`}>
        <span className={`size-4 rounded-full bg-white transition-transform ${state === 'on' ? 'translate-x-6' : 'translate-x-1'}`} />
      </button>
    </div>
  </section>;
}
