import { useEffect, useState, type FormEvent } from 'react';
import { History, KeyRound, Monitor, Smartphone, Trash2 } from 'lucide-react';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import FormInput from '../../components/ui/FormInput';
import Modal from '../../components/ui/Modal';
import { ToastNotification } from '../../components/ui';
import {
  cancelOwnDeletionRequest,
  changeOwnPassword,
  endOwnSession,
  getActivityCatalog,
  getOwnActivity,
  getOwnDeletionRequest,
  listOwnSessions,
  requestOwnDeletion,
  verifyPasswordForDeletion,
  type ActivityCatalog,
  type ActivityEvent,
  type DeletionRequest,
  type SessionView,
} from './profileApi';

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function validatePassword(password: string) {
  if (password.length < 8) return 'Use at least 8 characters.';
  if (!/[A-Z]/.test(password)) return 'Add at least one uppercase letter.';
  if (!/[a-z]/.test(password)) return 'Add at least one lowercase letter.';
  if (!/\d/.test(password)) return 'Add at least one number.';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Add at least one symbol.';
  return '';
}

function apiErrorCode(error: unknown) {
  if (!error || typeof error !== 'object' || !('data' in error) || !error.data || typeof error.data !== 'object') return '';
  return 'code' in error.data && typeof error.data.code === 'string' ? error.data.code : '';
}

function relativeTime(value: string) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return 'Time unavailable';
  const diffMinutes = Math.round((timestamp - Date.now()) / 60_000);
  const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (Math.abs(diffMinutes) < 60) return formatter.format(diffMinutes, 'minute');
  const diffHours = Math.round(diffMinutes / 60);
  if (Math.abs(diffHours) < 24) return formatter.format(diffHours, 'hour');
  return formatter.format(Math.round(diffHours / 24), 'day');
}

function fullManilaTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Manila',
  }).format(date);
}

function fieldLabel(field: string | null) {
  if (field === 'email') return 'email address';
  if (field === 'contact') return 'contact number';
  return field ?? '';
}

function activityTitle(event: ActivityEvent, catalog: ActivityCatalog | null) {
  const item = catalog?.types.find((type) => type.code === event.type);
  const base = item
    ? event.actor?.kind === 'ADMIN' ? item.labelAdmin : item.label
    : event.type.toLowerCase().replaceAll('_', ' ');
  if (event.type === 'SYSTEM_OPENED' && event.system) return `Opened ${event.system}`;
  if (event.type === 'UPDATED' && event.field) return `${base}: ${fieldLabel(event.field)}`;
  const reason = event.reason
    ? catalog?.reasons.find((item) => item.code === event.reason)?.label ?? event.reason
    : null;
  return reason ? `${base}: ${reason}` : base;
}

function PasswordCard() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [successToast, setSuccessToast] = useState('');

  useEffect(() => {
    if (!successToast) return;
    const timeout = window.setTimeout(() => setSuccessToast(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [successToast]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      setMessage(passwordError);
      return;
    }
    if (newPassword !== confirmPassword) {
      setMessage('The new passwords do not match.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      await changeOwnPassword({ currentPassword, newPassword, confirmPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setMessage('Your password has been changed. Other signed-in devices will need to sign in again.');
      setSuccessToast('Your password has been changed.');
    } catch (error) {
      const code = apiErrorCode(error);
      if (code === 'WRONG_PASSWORD') {
        const attempts = error && typeof error === 'object' && 'data' in error && error.data && typeof error.data === 'object' && 'attemptsLeft' in error.data && typeof error.data.attemptsLeft === 'number'
          ? error.data.attemptsLeft
          : 0;
        setMessage(`That password was not accepted. ${attempts} ${attempts === 1 ? 'try' : 'tries'} remain before sign-in is locked.`);
      } else if (code === 'ACCOUNT_LOCKED') {
        setMessage('Your account is locked. Ask an administrator to unlock it before changing your password.');
      } else {
        setMessage(errorMessage(error, 'The password could not be changed. Check your connection and try again.'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Change password" subtitle="Use a strong password you do not use elsewhere." icon={<KeyRound className="size-5 text-[var(--color-brand-primary)]" aria-hidden="true" />}>
      {successToast && <ToastNotification type="success" message={successToast} />}
      <form className="space-y-4" onSubmit={(event) => void save(event)}>
        <label htmlFor="profile-current-password" className="block text-body font-medium text-[var(--color-text-primary)]">Current password <span className="text-[var(--color-brand-danger)]">*</span></label>
        <FormInput id="profile-current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required disabled={busy} />
        <div>
          <label htmlFor="profile-new-password" className="mb-1.5 block text-body font-medium text-[var(--color-text-primary)]">New password <span className="text-[var(--color-brand-danger)]">*</span></label>
          <FormInput id="profile-new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required disabled={busy} />
          <p className="mt-1 text-caption text-[var(--color-text-secondary)]">At least 8 characters, with uppercase and lowercase letters, a number, and a symbol.</p>
        </div>
        <div>
          <label htmlFor="profile-confirm-password" className="mb-1.5 block text-body font-medium text-[var(--color-text-primary)]">Confirm new password <span className="text-[var(--color-brand-danger)]">*</span></label>
          <FormInput id="profile-confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required disabled={busy} />
        </div>
        {message && <p className={`text-body ${message.startsWith('Your password') ? 'text-[var(--color-text-secondary)]' : 'text-[var(--color-brand-danger)]'}`} role={message.startsWith('Your password') ? 'status' : 'alert'}>{message}</p>}
        <div className="flex justify-end">
          <Button type="submit" loading={busy} disabled={!currentPassword || !newPassword || !confirmPassword}>Change password</Button>
        </div>
      </form>
    </Card>
  );
}

function SessionsCard() {
  const [sessions, setSessions] = useState<SessionView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [endingSid, setEndingSid] = useState<string | null>(null);
  const [endTarget, setEndTarget] = useState<SessionView | null>(null);
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    let cancelled = false;
    // A retry starts a fresh session-list request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError('');
    listOwnSessions()
      .then((result) => { if (!cancelled) setSessions(result); })
      .catch((reason: unknown) => { if (!cancelled) setError(errorMessage(reason, 'Signed-in devices could not be loaded.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [attempt]);

  const endSession = async () => {
    if (!endTarget || endingSid) return;
    setEndingSid(endTarget.sid);
    setError('');
    try {
      await endOwnSession(endTarget.sid);
      setSessions((current) => current.filter((session) => session.sid !== endTarget.sid));
      setNotice(`${endTarget.device} has been signed out.`);
      setEndTarget(null);
    } catch (reason) {
      setError(errorMessage(reason, 'That session could not be ended. Try again.'));
    } finally {
      setEndingSid(null);
    }
  };

  return (
    <>
      <Card title="Signed-in devices" subtitle="Review active sessions across your WeLinc systems." icon={<Monitor className="size-5 text-[var(--color-brand-primary)]" aria-hidden="true" />}>
        {loading ? <p className="text-body text-[var(--color-text-secondary)]" role="status">Loading signed-in devices…</p> : (
          <>
            {error && <p className="mb-3 text-body text-[var(--color-brand-danger)]" role="alert">{error}</p>}
            {notice && <ToastNotification type="success" message={notice} />}
            {!error && sessions.length === 0 && <p className="text-body text-[var(--color-text-secondary)]">No active devices were returned.</p>}
            <ul className="divide-y divide-[var(--color-divider)]">
              {sessions.map((session) => {
                const DeviceIcon = session.kind === 'mobile' ? Smartphone : Monitor;
                return (
                  <li key={session.sid} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-input-bg)] text-[var(--color-text-secondary)]">
                      <DeviceIcon aria-hidden="true" className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-body font-medium text-[var(--color-text-primary)]">
                        <span className="break-words">{session.device}</span>
                        {session.current && <span className="rounded-md bg-[var(--color-success-bg)] px-2 py-0.5 text-caption text-[var(--color-brand-success)]">This device</span>}
                      </p>
                      <p className="text-caption text-[var(--color-text-secondary)]">
                        {session.systems.length ? session.systems.join(', ') : 'No system opened'} · Active {relativeTime(session.lastActiveAt)}
                      </p>
                    </div>
                    {!session.current && (
                      <Button type="button" variant="secondary" size="sm" disabled={endingSid !== null} onClick={() => setEndTarget(session)}>
                        Sign out
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
            {error && <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={() => setAttempt((value) => value + 1)}>Try again</Button>}
          </>
        )}
      </Card>
      <Modal
        isOpen={endTarget !== null}
        title="Sign out this device?"
        message={endTarget ? `${endTarget.device} will be signed out of every WeLinc system. Anything unsaved on that device may be lost.` : undefined}
        onClose={() => !endingSid && setEndTarget(null)}
        onConfirm={() => void endSession()}
        confirmLabel="Sign out device"
        confirmVariant="danger"
        confirmDisabled={endingSid !== null}
        busy={endingSid !== null}
        closeDisabled={endingSid !== null}
        dialogRole="alertdialog"
      />
    </>
  );
}

function ActivityCard() {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [catalog, setCatalog] = useState<ActivityCatalog | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // A retry reloads both activity and the label catalog together.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError('');
    Promise.all([getOwnActivity(), getActivityCatalog()])
      .then(([page, labels]) => {
        if (cancelled) return;
        setEvents(page.data);
        setNextCursor(page.nextCursor);
        setCatalog(labels);
      })
      .catch((reason: unknown) => { if (!cancelled) setError(errorMessage(reason, 'Recent account activity could not be loaded.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [attempt]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const page = await getOwnActivity(nextCursor);
      setEvents((current) => [...current, ...page.data]);
      setNextCursor(page.nextCursor);
    } catch (reason) {
      setError(errorMessage(reason, 'More account activity could not be loaded.'));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <Card title="Recent account activity" subtitle="Sign-ins, sessions, and account changes across WeLinc." icon={<History className="size-5 text-[var(--color-brand-primary)]" aria-hidden="true" />}>
      {loading ? <p className="text-body text-[var(--color-text-secondary)]" role="status">Loading recent activity…</p> : (
        <>
          {error && <p className="mb-3 text-body text-[var(--color-brand-danger)]" role="alert">{error}</p>}
          {!error && events.length === 0 && <p className="text-body text-[var(--color-text-secondary)]">Your recent account events will appear here.</p>}
          <ul className="divide-y divide-[var(--color-divider)]">
            {events.map((event) => (
              <li key={event.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-body font-medium text-[var(--color-text-primary)]">{activityTitle(event, catalog)}</p>
                  <p className="text-caption text-[var(--color-text-secondary)]">
                    {[event.system, event.device].filter(Boolean).join(' · ') || 'WeLinc account'}
                  </p>
                </div>
                <time className="shrink-0 text-caption tabular-nums text-[var(--color-text-secondary)]" dateTime={event.createdAt} title={`${fullManilaTime(event.createdAt)} (Manila time)`}>
                  {relativeTime(event.createdAt)}
                </time>
              </li>
            ))}
          </ul>
          {error && <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={() => setAttempt((value) => value + 1)}>Try again</Button>}
          {nextCursor && !error && <Button type="button" variant="secondary" size="sm" className="mt-3" loading={loadingMore} onClick={() => void loadMore()}>Show more</Button>}
        </>
      )}
    </Card>
  );
}

function deletionDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'Asia/Manila' }).format(date);
}

function DeleteAccountCard() {
  const [request, setRequest] = useState<DeletionRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [successToast, setSuccessToast] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!successToast) return;
    const timeout = window.setTimeout(() => setSuccessToast(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [successToast]);

  useEffect(() => {
    let cancelled = false;
    // A retry checks the account deletion-request status again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setLoadError('');
    getOwnDeletionRequest()
      .then((value) => { if (!cancelled) setRequest(value); })
      .catch((error: unknown) => { if (!cancelled) setLoadError(errorMessage(error, 'Deletion request status could not be checked.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [attempt]);

  const submitRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const { reauthToken } = await verifyPasswordForDeletion(password);
      const result = await requestOwnDeletion(reauthToken, reason);
      setRequest(result);
      setPassword('');
      setReason('');
      setDialogOpen(false);
      setMessage('Your request was sent. An administrator will review it.');
      setSuccessToast('Your account deletion request was sent.');
    } catch (error) {
      const code = apiErrorCode(error);
      if (code === 'WRONG_PASSWORD') {
        const attempts = error && typeof error === 'object' && 'data' in error && error.data && typeof error.data === 'object' && 'attemptsLeft' in error.data && typeof error.data.attemptsLeft === 'number'
          ? error.data.attemptsLeft
          : 0;
        setMessage(`That password was not accepted. ${attempts} ${attempts === 1 ? 'try' : 'tries'} remain before sign-in is locked.`);
      } else if (code === 'ACCOUNT_LOCKED') {
        setMessage('Your account is locked. Ask an administrator to unlock it.');
      } else {
        setMessage(errorMessage(error, 'The request could not be sent. Check your connection and try again.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const cancelRequest = async () => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await cancelOwnDeletionRequest();
      const latest = await getOwnDeletionRequest();
      setRequest(latest);
      setCancelOpen(false);
      setMessage('Your deletion request was cancelled.');
      setSuccessToast('Your deletion request was cancelled.');
    } catch (error) {
      setMessage(errorMessage(error, 'The request could not be cancelled. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const status = request?.status;
  const canRequest = !request || ['CANCELLED', 'REJECTED', 'RESTORED'].includes(status ?? '');

  return (
    <>
      {successToast && <ToastNotification type="success" message={successToast} />}
      <Card title="Delete account" subtitle="An administrator reviews account deletion requests." icon={<Trash2 className="size-5 text-[var(--color-brand-danger)]" aria-hidden="true" />} className="border-[var(--color-brand-danger)]/30">
        {loading ? <p className="text-body text-[var(--color-text-secondary)]" role="status">Checking request status…</p> : (
          <div className="space-y-3">
            {loadError && (
              <div>
                <p className="text-body text-[var(--color-brand-danger)]" role="alert">{loadError}</p>
                <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={() => setAttempt((value) => value + 1)}>Try again</Button>
              </div>
            )}
            {!loadError && status === 'PENDING' && (
              <>
                <p className="text-body text-[var(--color-text-primary)]">Your request from {deletionDate(request?.requestedAt ?? '')} is awaiting review. Your account remains available while it is reviewed.</p>
                <Button type="button" variant="secondary" size="sm" onClick={() => setCancelOpen(true)}>Cancel request</Button>
              </>
            )}
            {!loadError && status === 'APPROVED' && (
              <p className="text-body text-[var(--color-text-primary)]" role="status">
                Your request was approved. Account data is scheduled for erasure{request?.eraseAfter ? ` after ${deletionDate(request.eraseAfter)}` : ''}.
              </p>
            )}
            {!loadError && status === 'ERASED' && (
              <p className="text-body text-[var(--color-text-primary)]" role="status">This account has completed its deletion process.</p>
            )}
            {!loadError && status === 'REJECTED' && (
              <div className="space-y-2">
                <p className="text-body text-[var(--color-text-primary)]">Your previous request was not approved{request?.decisionNote ? `: ${request.decisionNote}` : '.'}</p>
                <Button type="button" variant="danger" size="sm" onClick={() => { setMessage(''); setDialogOpen(true); }}>Request deletion again</Button>
              </div>
            )}
            {!loadError && canRequest && status !== 'REJECTED' && (
              <div className="space-y-3">
                <p className="text-body text-[var(--color-text-secondary)]">Confirm your password to ask an administrator to close your account. Approved requests begin a 30-day erasure period.</p>
                <Button type="button" variant="danger" size="sm" onClick={() => { setMessage(''); setDialogOpen(true); }}>Request account deletion</Button>
              </div>
            )}
            {message && <p className="text-body text-[var(--color-text-secondary)]" role="status">{message}</p>}
          </div>
        )}
      </Card>
      <Modal
        isOpen={dialogOpen}
        title="Request account deletion?"
        message="An administrator must approve this request. If approved, account data is erased after a 30-day grace period. Your request is not an immediate deletion."
        onClose={() => !busy && setDialogOpen(false)}
        closeDisabled={busy}
        busy={busy}
        size="md"
        footer={(
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setDialogOpen(false)}>Keep account</Button>
            <Button type="submit" form="profile-delete-request" variant="danger" loading={busy} disabled={!password}>Send request</Button>
          </div>
        )}
      >
        <form id="profile-delete-request" className="space-y-4" onSubmit={(event) => void submitRequest(event)}>
          <div>
            <label htmlFor="profile-delete-password" className="mb-1.5 block text-body font-medium text-[var(--color-text-primary)]">Current password <span className="text-[var(--color-brand-danger)]">*</span></label>
            <FormInput id="profile-delete-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required disabled={busy} />
          </div>
          <div>
            <label htmlFor="profile-delete-reason" className="mb-1.5 block text-body font-medium text-[var(--color-text-primary)]">Reason <span className="font-normal text-[var(--color-text-secondary)]">(optional)</span></label>
            <textarea id="profile-delete-reason" className="min-h-24 w-full rounded-xl border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-4 py-3 text-body text-[var(--color-text-primary)] focus:border-[var(--color-brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/20" maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy} />
          </div>
          {message && <p className="text-body text-[var(--color-brand-danger)]" role="alert">{message}</p>}
        </form>
      </Modal>
      <Modal
        isOpen={cancelOpen}
        title="Cancel your deletion request?"
        message="Your account will stay as it is. You can request deletion again later."
        onClose={() => !busy && setCancelOpen(false)}
        onConfirm={() => void cancelRequest()}
        confirmLabel="Cancel request"
        confirmVariant="warning"
        busy={busy}
        closeDisabled={busy}
        dialogRole="alertdialog"
      />
    </>
  );
}

export { ActivityCard, DeleteAccountCard, PasswordCard, SessionsCard };
