import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { BadgeCheck, CircleUserRound, ImagePlus, Phone, Trash2, UserRound } from 'lucide-react';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import FormInput from '../../components/ui/FormInput';
import { ConfirmationModal, ToastNotification } from '../../components/ui';
import PageHeader from '../../components/PageHeader/PageHeader';
import { PORTAL_URL } from '../../lib/session/session';
import { useAuthStore } from '../../store/authStore';
import { getProfilePictureUrl } from '../../lib/utils/profilePicture';
import EmailAddress from './EmailAddress';
import {
  getOwnProfile,
  updateOwnProfile,
  removeOwnProfilePicture,
  uploadOwnProfilePicture,
  type SharedProfile,
} from './profileApi';
import { ActivityCard, DeleteAccountCard, PasswordCard, SessionsCard } from './ProfileSecurity';

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || 'U';
}

function ProfileSkeleton() {
  return (
    <div role="status" aria-label="Loading your profile" className="space-y-6">
      <Card className="flex min-h-24 flex-row items-center gap-4 p-4 sm:p-6">
        <span aria-hidden="true" className="size-14 shrink-0 animate-pulse rounded-full bg-[var(--color-input-bg)]" />
        <span aria-hidden="true" className="flex-1 space-y-2">
          <span className="block h-5 w-48 max-w-full animate-pulse rounded bg-[var(--color-input-bg)]" />
          <span className="block h-4 w-56 max-w-full animate-pulse rounded bg-[var(--color-input-bg)]" />
        </span>
      </Card>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {[0, 1].map((card) => (
          <Card key={card} className="space-y-5">
            <div aria-hidden="true" className="space-y-2">
              <span className="block h-5 w-40 animate-pulse rounded bg-[var(--color-input-bg)]" />
              <span className="block h-4 w-64 max-w-full animate-pulse rounded bg-[var(--color-input-bg)]" />
            </div>
            {[0, 1, 2].map((field) => (
              <span key={field} aria-hidden="true" className="block h-11 w-full animate-pulse rounded-lg bg-[var(--color-input-bg)]" />
            ))}
          </Card>
        ))}
      </div>
    </div>
  );
}

export default function Profile() {
  const user = useAuthStore((state) => state.currentUser);
  const [profile, setProfile] = useState<SharedProfile | null>(null);
  const [name, setName] = useState(user?.name ?? '');
  const [contact, setContact] = useState(user?.contact ?? '');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [confirmRemovePhoto, setConfirmRemovePhoto] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [message]);

  useEffect(() => {
    let active = true;
    // Show profile loading state while the current account is fetched.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError('');
    getOwnProfile().then((result) => {
      if (!active) return;
      setProfile(result);
      setName(result.name);
      setContact(result.contact ?? '');
      const currentUser = useAuthStore.getState().currentUser;
      if (currentUser) {
        useAuthStore.setState({ currentUser: {
          ...currentUser,
          name: result.name,
          email: result.email,
          contact: result.contact,
          profilePicture: result.profilePicture,
        } });
      }
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Your account details could not be loaded.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const updated = await updateOwnProfile({ name: name.trim(), contact: contact.trim() || null });
      setProfile((current) => current ? { ...current, ...updated } : updated);
      setName(updated.name);
      setContact(updated.contact ?? '');
      const currentUser = useAuthStore.getState().currentUser;
      if (currentUser) useAuthStore.setState({ currentUser: { ...currentUser, name: updated.name, contact: updated.contact } });
      setMessage('Your profile details have been saved.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Your profile details could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const uploadPicture = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) {
      setError('Choose a PNG, JPEG, GIF, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('The image must be 5 MB or smaller.');
      return;
    }
    setUploading(true);
    setError('');
    setMessage('');
    try {
      const updated = await uploadOwnProfilePicture(file);
      setProfile((current) => current ? { ...current, ...updated } : updated);
      const currentUser = useAuthStore.getState().currentUser;
      if (currentUser) useAuthStore.setState({ currentUser: { ...currentUser, profilePicture: updated.profilePicture } });
      setMessage('Your profile photo has been updated.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The profile photo could not be updated.');
    } finally {
      setUploading(false);
    }
  };

  const removePicture = async () => {
    if (removingPhoto || uploading || !photo) return;
    setRemovingPhoto(true);
    setError('');
    setMessage('');
    try {
      const updated = await removeOwnProfilePicture();
      setProfile((current) => current ? { ...current, ...updated } : updated);
      const currentUser = useAuthStore.getState().currentUser;
      if (currentUser) useAuthStore.setState({ currentUser: { ...currentUser, profilePicture: null } });
      setMessage('Your profile photo has been removed.');
      setConfirmRemovePhoto(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The profile photo could not be removed.');
    } finally {
      setRemovingPhoto(false);
    }
  };

  const photoValue = profile ? profile.profilePicture : user?.profilePicture;
  const photo = getProfilePictureUrl(photoValue);

  return (
    <div className="space-y-6 pb-8">
      <PageHeader title="My profile" subtitle="Your account details, password and signed-in devices." icon={CircleUserRound} />

      {message && <ToastNotification type="success" message={message} />}
      {error && (
        <div className="rounded-lg border border-[var(--color-brand-danger)]/30 bg-[var(--color-brand-danger)]/5 px-4 py-3 text-body text-[var(--color-brand-danger)]" role="alert">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            {!profile && <Button type="button" size="sm" variant="secondary" onClick={() => setAttempt((value) => value + 1)}>Try again</Button>}
          </div>
        </div>
      )}

      {loading ? (
        <ProfileSkeleton />
      ) : profile ? (
      <>
      <Card padding="md" className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex min-w-0 items-start gap-4">
          <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--color-border)] bg-[var(--color-input-bg)] text-subheading font-semibold text-[var(--color-text-secondary)]" aria-label={`${name || profile.name} profile photo`}>
            {photo ? <img src={photo} alt="" className="size-full object-cover" /> : initials(name || profile.name)}
          </div>
          <div className="min-w-0">
            <p className="truncate font-semibold text-[var(--color-text-primary)]">{name || profile.name}</p>
            <p className="truncate text-body text-[var(--color-text-secondary)]">{profile.email}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-body font-medium text-[var(--color-text-primary)] transition hover:bg-[var(--color-input-bg)] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-brand-primary)] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
                <ImagePlus aria-hidden="true" className="size-4" />
                {uploading ? 'Uploading…' : photo ? 'Change photo' : 'Upload photo'}
                <input className="sr-only" type="file" accept="image/png,image/jpeg,image/gif,image/webp" disabled={uploading || removingPhoto} onChange={(event) => void uploadPicture(event)} />
              </label>
              {photo && (
                <Button type="button" size="sm" variant="secondary" icon={<Trash2 aria-hidden="true" className="size-4" />} disabled={uploading || removingPhoto} onClick={() => setConfirmRemovePhoto(true)}>
                  {removingPhoto ? 'Removing…' : 'Remove photo'}
                </Button>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-2 border-t border-[var(--color-divider)] pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
          <p className="text-caption text-[var(--color-text-secondary)]">Access</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-body font-medium text-[var(--color-text-primary)]">VMMMS</span>
            <span className="inline-flex min-h-6 items-center rounded-pill bg-[var(--color-info-bg)] px-2 text-caption font-semibold text-[var(--color-brand-primary)]">{user?.role?.replaceAll('_', ' ') ?? 'User'}</span>
            {profile.emailVerified && <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-success-bg)] px-2 text-caption font-semibold text-[var(--color-brand-success)]">Verified email</span>}
          </div>
        </div>
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-2">
      <Card title="Personal details" subtitle="These details are shared across your WeLinc account." icon={<UserRound className="size-5 text-[var(--color-brand-primary)]" aria-hidden="true" />}>
        <form className="space-y-5" onSubmit={(event) => void saveProfile(event)}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="profile-name" className="mb-1.5 block text-body font-medium text-[var(--color-text-primary)]">Full name <span className="text-[var(--color-brand-danger)]">*</span></label>
                  <FormInput id="profile-name" value={name} autoComplete="name" validationType="letters" onChange={(event) => setName(event.target.value)} maxLength={120} required disabled={saving || loading} />
                </div>
                <div>
                  <label htmlFor="profile-contact" className="mb-1.5 block text-body font-medium text-[var(--color-text-primary)]">Phone number <span className="font-normal text-[var(--color-text-secondary)]">(optional)</span></label>
                  <FormInput id="profile-contact" type="tel" autoComplete="tel" validationType="phone" icon={<Phone className="size-4" aria-hidden="true" />} value={contact} onChange={(event) => setContact(event.target.value)} maxLength={30} disabled={saving || loading} />
                </div>
              </div>
              <div className="rounded-lg border border-[var(--color-divider)] p-4">
                <EmailAddress
                  email={profile.email}
                  emailVerified={profile.emailVerified}
                  pendingEmail={profile.pendingEmail}
                  onPendingChange={(pendingEmail) => setProfile((current) => current ? { ...current, pendingEmail } : current)}
                  onChanged={async () => {
                    const refreshed = await getOwnProfile();
                    setProfile(refreshed);
                    const currentUser = useAuthStore.getState().currentUser;
                    if (currentUser) useAuthStore.setState({ currentUser: { ...currentUser, email: refreshed.email } });
                  }}
                />
              </div>
              <div className="flex justify-end border-t border-[var(--color-divider)] pt-4">
                <Button type="submit" loading={saving} disabled={loading || !name.trim() || (name.trim() === profile.name && (contact.trim() || '') === (profile.contact ?? ''))}>Save details</Button>
              </div>
        </form>
      </Card>
      <PasswordCard />
      </div>
      </>
      ) : <p className="text-body text-[var(--color-text-secondary)]">Account details are unavailable. Try again to reload them.</p>}
      <ConfirmationModal
        isOpen={confirmRemovePhoto}
        title="Remove profile photo?"
        message="Your profile photo will be removed from your shared WeLinc account. You can add a new photo at any time."
        confirmLabel="Remove photo"
        cancelLabel="Keep photo"
        variant="danger"
        busy={removingPhoto}
        onCancel={() => setConfirmRemovePhoto(false)}
        onConfirm={() => void removePicture()}
      />

      <SessionsCard />
      <ActivityCard />
      {user?.role === 'ADMIN' && (
        <Card title="Administration" subtitle="Manage organization activity in the WeLinc portal." icon={<BadgeCheck className="size-5 text-[var(--color-brand-primary)]" aria-hidden="true" />}>
          <a className="inline-flex min-h-10 items-center font-semibold text-[var(--color-brand-primary)] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" href={`${PORTAL_URL}/admin/activity?system=VMMS`} target="_blank" rel="noreferrer">
            Open portal activity
          </a>
        </Card>
      )}
      <DeleteAccountCard />
    </div>
  );
}
