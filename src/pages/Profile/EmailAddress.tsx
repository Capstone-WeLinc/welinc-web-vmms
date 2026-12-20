import { useEffect, useState, type FormEvent } from 'react';
import { BadgeCheck, Mail, MailWarning } from 'lucide-react';
import Button from '../../components/ui/Button';
import { ToastNotification } from '../../components/ui';
import FormInput from '../../components/ui/FormInput';
import Modal from '../../components/ui/Modal';
import {
  cancelOwnEmailChange,
  startOwnEmailChange,
  verifyOwnEmailChange,
} from './profileApi';

type EmailAddressProps = {
  email: string;
  emailVerified: boolean;
  pendingEmail: string | null;
  onPendingChange: (email: string | null) => void;
  onChanged: () => Promise<void>;
};

type DialogStep = 'details' | 'code' | null;

type EmailErrorDetails = { code: string; message: string; attemptsLeft: number | null };

function errorDetails(error: unknown): EmailErrorDetails {
  if (!error || typeof error !== 'object') return { code: '', message: '', attemptsLeft: null };
  const data = 'data' in error && error.data && typeof error.data === 'object'
    ? error.data as { code?: unknown; message?: unknown; attemptsLeft?: unknown }
    : {};
  const rawMessage = data.message;
  return {
    code: typeof data.code === 'string' ? data.code : '',
    message: Array.isArray(rawMessage)
      ? rawMessage.filter((part): part is string => typeof part === 'string').join(', ')
      : typeof rawMessage === 'string'
        ? rawMessage
        : error instanceof Error ? error.message : '',
    attemptsLeft: typeof data.attemptsLeft === 'number' ? data.attemptsLeft : null,
  };
}

function emailErrorMessage(error: unknown, step: DialogStep) {
  const details = errorDetails(error);
  if (details.code === 'WRONG_PASSWORD') {
    const attempts = details.attemptsLeft ?? 0;
    return `That password was not accepted. ${attempts} ${attempts === 1 ? 'try' : 'tries'} remain before sign-in is locked.`;
  }
  if (details.code === 'ACCOUNT_LOCKED') return 'Your account is locked. Ask an administrator to unlock it before trying again.';
  if (details.code === 'SAME_EMAIL') return 'That is already your current email address.';
  if (details.code === 'EMAIL_TAKEN') return 'Another account already uses that email address.';
  if (details.code === 'INVALID_CODE') {
    const attempts = details.attemptsLeft ?? 0;
    return `That code is not correct. ${attempts} ${attempts === 1 ? 'try' : 'tries'} remain.`;
  }
  if (details.code === 'CODE_EXPIRED') return 'That code expired. Start again to get a new one.';
  if (details.code === 'CODE_SEND_LIMIT') return details.message || 'Too many codes were sent. Try again later.';
  if (details.code === 'MAIL_FAILED') return 'The confirmation email could not be sent. Please try again shortly.';
  if (!details.message) return 'Check your connection and try again.';
  if (step === 'details' && /email domain/i.test(details.message)) return 'That email domain cannot receive mail. Check the address.';
  return details.message;
}

export default function EmailAddress({ email, emailVerified, pendingEmail, onPendingChange, onChanged }: EmailAddressProps) {
  const [step, setStep] = useState<DialogStep>(null);
  const [targetEmail, setTargetEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [code, setCode] = useState('');
  const [resendWait, setResendWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [successToast, setSuccessToast] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);

  useEffect(() => {
    if (!successToast) return;
    const timeout = window.setTimeout(() => setSuccessToast(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [successToast]);

  useEffect(() => {
    if (resendWait <= 0) return undefined;
    const timer = window.setTimeout(() => setResendWait((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendWait]);

  const openDetails = (emailToChange = '') => {
    setTargetEmail(emailToChange);
    setCurrentPassword('');
    setCode('');
    setError('');
    setNotice('');
    setStep('details');
  };

  const openCode = () => {
    setTargetEmail(pendingEmail ?? '');
    setCurrentPassword('');
    setCode('');
    setError('');
    setNotice('');
    setStep('code');
  };

  const startChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const normalizedEmail = targetEmail.trim().toLowerCase();
    if (!normalizedEmail || !currentPassword) {
      setError('Enter the new email address and your current password.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await startOwnEmailChange({ newEmail: normalizedEmail, currentPassword });
      setTargetEmail(result.pendingEmail);
      onPendingChange(result.pendingEmail);
      setResendWait(Math.max(0, result.resendAfter));
      setStep('code');
      setNotice(`A six-digit code was sent to ${result.pendingEmail}. Your current email stays active until you confirm it.`);
      setSuccessToast('Email verification code sent.');
    } catch (requestError) {
      setError(emailErrorMessage(requestError, 'details'));
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the six-digit code from your email.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await verifyOwnEmailChange(code);
      onPendingChange(null);
      await onChanged();
      setStep(null);
      setSuccessToast('Email address updated.');
    } catch (requestError) {
      const details = errorDetails(requestError);
      if (details.code === 'CODE_EXPIRED') {
        onPendingChange(null);
        setStep('details');
        setCurrentPassword('');
      }
      setError(emailErrorMessage(requestError, 'code'));
    } finally {
      setBusy(false);
    }
  };

  const resendCode = async () => {
    if (busy || resendWait > 0) return;
    if (!currentPassword) {
      setStep('details');
      setCurrentPassword('');
      setNotice('Enter your password again to request another code.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await startOwnEmailChange({ newEmail: targetEmail, currentPassword });
      setTargetEmail(result.pendingEmail);
      setResendWait(Math.max(0, result.resendAfter));
      setCode('');
      setNotice('A new code was sent. The previous code no longer works.');
      setSuccessToast('New email verification code sent.');
    } catch (requestError) {
      setError(emailErrorMessage(requestError, 'code'));
    } finally {
      setBusy(false);
    }
  };

  const cancelChange = async () => {
    if (cancelBusy) return;
    setCancelBusy(true);
    setError('');
    try {
      await cancelOwnEmailChange();
      onPendingChange(null);
      setStep(null);
      setSuccessToast('Email change request cancelled.');
    } catch (requestError) {
      setError(emailErrorMessage(requestError, 'code'));
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {successToast && <ToastNotification type="success" message={successToast} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-body font-semibold text-[var(--color-text-primary)]">Email address</p>
          <p className="break-all text-body text-[var(--color-text-secondary)]">{email}</p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={() => openDetails()}>
          Change email
        </Button>
      </div>
      <p className="flex items-center gap-2 text-caption text-[var(--color-text-secondary)]" role="status">
        {emailVerified
          ? <><BadgeCheck aria-hidden="true" className="size-4 text-[var(--color-brand-success)]" /> Email verified</>
          : <><MailWarning aria-hidden="true" className="size-4 text-[var(--color-brand-warning)]" /> Confirm this address the next time you sign in</>}
      </p>
      {pendingEmail && (
        <div className="flex flex-col gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex min-w-0 items-start gap-2 text-body text-[var(--color-text-primary)]" role="status">
            <Mail aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--color-text-secondary)]" />
            <span className="break-all">Waiting for you to confirm {pendingEmail}</span>
          </p>
          <div className="flex shrink-0 gap-2">
            <Button type="button" size="sm" onClick={openCode}>Enter code</Button>
            <Button type="button" variant="secondary" size="sm" loading={cancelBusy} onClick={() => void cancelChange()}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      <Modal
        isOpen={step !== null}
        title={step === 'code' ? 'Confirm your new email' : 'Change email'}
        message={step === 'code'
          ? `A six-digit code was sent to ${targetEmail}. It expires after 10 minutes. Your current email remains ${email} until you confirm.`
          : `Your current sign-in address is ${email}. We will send a code to the new address and notify this one.`}
        onClose={() => !busy && setStep(null)}
        closeDisabled={busy}
        busy={busy}
        size="md"
        footer={(
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {step === 'code' && pendingEmail && (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void cancelChange()}>
                Cancel email change
              </Button>
            )}
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setStep(null)}>Close</Button>
            <Button
              type="submit"
              form={step === 'code' ? 'profile-email-code' : 'profile-email-details'}
              loading={busy}
            >
              {step === 'code' ? 'Confirm email' : 'Send code'}
            </Button>
          </div>
        )}
      >
        {step === 'details' && (
          <form id="profile-email-details" className="space-y-4" onSubmit={(event) => void startChange(event)}>
            {notice && <p className="text-body text-[var(--color-text-secondary)]" role="status">{notice}</p>}
            <div>
              <label htmlFor="profile-new-email" className="mb-1.5 block text-body font-medium text-[var(--color-text-primary)]">New email address <span className="text-[var(--color-brand-danger)]">*</span></label>
              <FormInput
                id="profile-new-email"
                type="email"
                autoComplete="email"
                value={targetEmail}
                onChange={(event) => setTargetEmail(event.target.value)}
                required
                disabled={busy}
              />
            </div>
            <div>
              <label htmlFor="profile-email-password" className="mb-1.5 block text-body font-medium text-[var(--color-text-primary)]">Current password <span className="text-[var(--color-brand-danger)]">*</span></label>
              <FormInput
                id="profile-email-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
                disabled={busy}
              />
              <p className="mt-1 text-caption text-[var(--color-text-secondary)]">Confirm your password to protect this change.</p>
            </div>
            {error && <p className="text-body text-[var(--color-brand-danger)]" role="alert">{error}</p>}
          </form>
        )}
        {step === 'code' && (
          <form id="profile-email-code" className="space-y-4" onSubmit={(event) => void verifyCode(event)}>
            {notice && <p className="text-body text-[var(--color-text-secondary)]" role="status">{notice}</p>}
            <div>
              <label htmlFor="profile-email-code-input" className="mb-1.5 block text-body font-medium text-[var(--color-text-primary)]">Six-digit code <span className="text-[var(--color-brand-danger)]">*</span></label>
              <FormInput
                id="profile-email-code-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                required
                disabled={busy}
              />
            </div>
            {error && <p className="text-body text-[var(--color-brand-danger)]" role="alert">{error}</p>}
            <Button type="button" variant="secondary" size="sm" disabled={busy || resendWait > 0} onClick={() => void resendCode()}>
              {resendWait > 0 ? `Resend in ${resendWait} seconds` : 'Resend code'}
            </Button>
          </form>
        )}
      </Modal>
    </div>
  );
}
