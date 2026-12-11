import { useLayoutEffect, useRef, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Field, LoadingState, Notice, panel, PasswordField, primaryButton, secondaryButton } from '../components/AccountControls.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { passwordProblem, recoveryReportQuery, resetFragmentToken } from '../services/passwordRecovery.js';

const requestOptions = { timeout: 35000 };
const invalidLink = 'This password reset link is invalid or expired.';
const linkStyle = 'w-fit rounded-sm text-sm font-semibold text-blue-800 underline';

function recoveryError(problem, resetting) {
  switch (problem.response?.status) {
    case 400:
      return resetting ? 'Check the password requirements and try again.' : 'Enter a valid email address.';
    case 429:
      return 'Too many attempts. Wait a few minutes before trying again.';
    case 503:
      return 'Password recovery is temporarily unavailable. You can return to login or try again later.';
    default:
      return 'The request could not be confirmed. Check your connection before trying again.';
  }
}

function RecoveryPanel({ title, children }) {
  return <section className="shell py-6 sm:py-10">
    <div className={panel + ' mx-auto grid w-full max-w-lg min-w-0 gap-5 p-5 sm:p-8'}>
      <p className="flex items-center gap-2 font-bold text-blue-800">
        <KeyRound size={20} aria-hidden="true" /> CampusFix
      </p>
      <h1 className="page-heading">{title}</h1>
      {children}
    </div>
  </section>;
}

export function ForgotPasswordPage() {
  const query = recoveryReportQuery(useLocation().search);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;
    const email = String(new FormData(form).get('email') ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      setError('Enter a valid email address.');
      return;
    }
    pending.current = true;
    setBusy(true);
    setAccepted(false);
    setError('');
    try {
      await api.post('/auth/forgot-password', { email }, requestOptions);
      form.reset();
      setAccepted(true);
    } catch (problem) {
      setError(recoveryError(problem, false));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <RecoveryPanel title="Forgot Password">
    <p className="text-sm text-muted">Enter the email address registered to your CampusFix account.</p>
    <form onSubmit={submit} className="grid min-w-0 gap-4" aria-busy={busy}>
      <Field label="Registered email address" name="email" type="email" autoComplete="email" maxLength={254} disabled={busy} />
      <button className={primaryButton} type="submit" disabled={busy}>Send Reset Link</button>
    </form>
    {busy && <LoadingState>Requesting your reset link. This may take a few seconds.</LoadingState>}
    {accepted && <Notice success>If an active account exists for this email address, a password reset link will be sent. Please check your inbox and spam folder.</Notice>}
    {error && <Notice error>{error}</Notice>}
    <Link className={linkStyle} to={'/login' + query}>Back to Login</Link>
  </RecoveryPanel>;
}

export function ResetPasswordPage() {
  const { clearAfterPasswordReset } = useAuth();
  const { hash, search } = useLocation();
  const query = recoveryReportQuery(search);
  const token = useRef(null);
  const pending = useRef(false);
  const [state, setState] = useState('missing');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    // Read the live fragment. On Strict Mode effect replay it has already been
    // removed, so leave the token captured by the first execution in memory.
    const fragment = window.location.hash;
    if (!fragment) return;
    token.current = resetFragmentToken(fragment);
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    setState(token.current ? 'ready' : 'invalid');
    setError('');
  }, [hash]);

  async function submit(event) {
    event.preventDefault();
    if (pending.current || !token.current) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = String(values.get('password') ?? '');
    const confirmPassword = String(values.get('confirmPassword') ?? '');
    const validation = passwordProblem(password, confirmPassword);
    if (validation) {
      setError(validation);
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/reset-password', { token: token.current, password, confirmPassword }, requestOptions);
      token.current = null;
      form.reset();
      clearAfterPasswordReset();
      setState('success');
    } catch (problem) {
      if (problem.response?.status === 400 && problem.response.data?.message === invalidLink) {
        token.current = null;
        form.reset();
        setState('invalid');
      } else {
        setError(recoveryError(problem, true));
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <RecoveryPanel title="Reset Password">
    {state === 'ready' && <>
      <p id="reset-password-rules" className="text-sm text-muted">
        Students need at least 8 characters. Maintenance staff and administrators need at least 12.
        The maximum is 72 UTF-8 bytes, so some characters count as more than one byte.
      </p>
      <form className="grid min-w-0 gap-4" onSubmit={submit} aria-busy={busy}>
        <PasswordField label="New password" name="password" autoComplete="new-password" minLength={8}
          aria-describedby="reset-password-rules" disabled={busy} />
        <PasswordField label="Confirm password" name="confirmPassword" autoComplete="new-password" disabled={busy} />
        <button className={primaryButton} type="submit" disabled={busy}>Reset Password</button>
      </form>
      {busy && <LoadingState>Resetting your password.</LoadingState>}
      {error && <Notice error>{error}</Notice>}
    </>}
    {state === 'invalid' && <Notice error>{invalidLink} Request a new reset link to continue.</Notice>}
    {state === 'missing' && <Notice error>The reset token is missing. If you refreshed this page, reopen the original email link or request a new one.</Notice>}
    {state === 'success' && <Notice success>Your password has been reset successfully. Please sign in using your new password.</Notice>}
    <div className="flex flex-wrap items-center gap-3">
      <Link className={state === 'success' ? primaryButton : linkStyle} to={'/login' + query}>Return to Login</Link>
      {(state === 'missing' || state === 'invalid') &&
        <Link className={secondaryButton} to={'/forgot-password' + query}>Request a New Reset Link</Link>}
    </div>
  </RecoveryPanel>;
}
