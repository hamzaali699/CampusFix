import { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { Field, LoadingState, Notice, panel, primaryButton, roleName, secondaryButton } from '../components/AccountControls.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api, errorMessage } from '../services/api.js';

export default function StudentProfile() {
  const { updateUser } = useAuth();
  const [profile, setProfile] = useState(null);
  const [fullName, setFullName] = useState('');
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.get('/users/profile', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) {
        setProfile(data.data);
        setFullName(data.data.fullName);
      }
    }).catch((error) => {
      if (!controller.signal.aborted) setLoadError(errorMessage(error));
    });
    return () => controller.abort();
  }, [attempt]);

  async function save(event) {
    event.preventDefault();
    setSaved(false);
    setSaveError('');
    const trimmedName = fullName.trim();
    if (!trimmedName || trimmedName.length > 100) {
      setSaveError('Enter a full name between 1 and 100 characters.');
      return;
    }

    setBusy(true);
    try {
      const { data } = await api.patch('/users/profile', { fullName: trimmedName });
      setProfile(data.data);
      setFullName(data.data.fullName);
      updateUser(data.data);
      setSaved(true);
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <h1 className="page-heading">Student profile</h1>
    {loadError ? <div className="space-y-3"><Notice error>{loadError}</Notice>
      <button className={secondaryButton} type="button" onClick={() => { setLoadError(''); setAttempt(attempt + 1); }}>Retry</button></div>
      : !profile ? <LoadingState>Loading your profile…</LoadingState>
      : <section className={panel}>
        <h2 className="flex items-center gap-2 text-xl font-bold"><UserRound size={22} aria-hidden="true" className="text-teal-800" /> Account details</h2>
        <dl className="mt-4 grid gap-4 border-b border-line pb-5 text-sm sm:grid-cols-3">
          <div><dt className="font-semibold">Student ID</dt><dd className="mt-1 break-words text-muted">{profile.studentId}</dd></div>
          <div><dt className="font-semibold">Email address</dt><dd className="mt-1 [overflow-wrap:anywhere] text-muted">{profile.email}</dd></div>
          <div><dt className="font-semibold">Account role</dt><dd className="mt-1 text-muted">{roleName[profile.role]}</dd></div>
        </dl>
        <form className="mt-5 grid max-w-lg gap-4" onSubmit={save}>
          <Field label="Full name" name="fullName" autoComplete="name" maxLength={100} disabled={busy}
            value={fullName} onChange={(event) => { setFullName(event.target.value); setSaved(false); setSaveError(''); }} />
          {saveError && <Notice error>{saveError}</Notice>}
          {saved && <Notice success>Profile updated.</Notice>}
          <button type="submit" className={primaryButton + ' justify-self-start'} disabled={busy || fullName.trim() === profile.fullName}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </form>
      </section>}
  </>;
}
