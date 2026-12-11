import { useState } from 'react';
import { ArrowRight, Building2 } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Field, LoadingState, Notice, panel, PasswordField, primaryButton, secondaryButton } from '../components/AccountControls.jsx';
import { campusPhoto } from './PublicPages.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api, errorMessage } from '../services/api.js';
import { isQrReportLogin, reportDestination, reportLoginQuery } from '../services/reportDestination.js';
import { recoveryReportQuery } from '../services/passwordRecovery.js';

export function QrRestrictedPage() {
  const { search } = useLocation();
  const retry = isQrReportLogin(search) ? reportLoginQuery(search) : '';
  return <section className="shell grid min-h-[55vh] place-items-center py-10">
    <div className={panel + ' w-full max-w-lg text-center'}>
      <h1 className="page-heading">Restricted Access</h1>
      <p className="mt-4 text-muted">Only student accounts can submit campus reports through QR codes.</p>
      <p className="mt-2 text-muted">Please use a student account or return to the normal login page.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link className={primaryButton} to={'/login' + retry} replace>Sign in as Student</Link>
        <Link className={secondaryButton} to="/login" replace>Go to Normal Login</Link>
      </div>
    </div>
  </section>;
}

export default function AuthPage({ register = false }) {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const report = reportDestination(location.search);
  const reportQuery = report ? reportLoginQuery(location.search) : '';
  const qrLogin = isQrReportLogin(location.search);

  if (auth.user) {
    const destination = auth.user.role === 'student' && report ? report : `/${auth.user.role}`;
    return <Navigate to={destination} replace />;
  }
  if (auth.status === 'loading') return <div className="mx-auto max-w-lg p-6"><LoadingState>Checking your session…</LoadingState></div>;
  if (auth.status === 'error') return <div className="mx-auto max-w-lg space-y-4 p-6">
    <Notice error>{auth.message}</Notice>
    <button type="button" className={secondaryButton} onClick={auth.retrySession}>Retry connection</button>
  </div>;

  async function submit(event) {
    event.preventDefault();
    setError('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (register && values.password !== values.confirmPassword) {
      setError('Passwords must match.');
      return;
    }
    setBusy(true);
    try {
      if (register) {
        await api.post('/auth/register', values);
        navigate('/login' + reportQuery, { replace: true, state: { registered: true } });
      } else {
        await auth.signIn(values, qrLogin);
      }
    } catch (problem) {
      if (qrLogin && problem.response?.data?.code === 'QR_STUDENT_ONLY') {
        navigate('/qr-restricted' + reportQuery, { replace: true });
      } else {
        setError(errorMessage(problem));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="shell py-6 sm:py-10">
      <div className="auth-grid mx-auto max-w-5xl">
        <div className="relative isolate hidden min-h-full flex-col justify-end overflow-hidden bg-navy p-10 text-white lg:flex">
          <img src={campusPhoto} alt="" className="absolute inset-0 -z-20 size-full object-cover" />
          <div className="absolute inset-0 -z-10 bg-linear-to-t from-navy via-navy/65 to-navy/10" />
          <Building2 size={34} className="mb-4" aria-hidden="true" />
          <p className="text-3xl font-bold tracking-tight">CampusFix</p>
          <p className="mt-2 max-w-60 text-slate-200">Campus Issue Reporting and Tracking</p>
        </div>
        <div className="mx-auto w-full max-w-lg p-6 sm:p-10">
        <h1 className="page-heading">{register ? 'Create a student account' : 'Sign in to CampusFix'}</h1>
        {!qrLogin && <p className="mt-2 text-sm text-slate-600">{register ? 'Enter your student details to get started.' : 'Use your student, maintenance staff or administrator account.'}</p>}
        {qrLogin && <div className="mt-4"><Notice>QR reporting is exclusively for students. {register ? 'Register to continue to the report.' : 'Sign in with a student account to continue.'}</Notice></div>}
        <form className="mt-6 grid gap-4" onSubmit={submit}>
          {!register && location.state?.registered && <Notice success>Account created. You can now sign in.</Notice>}
          {!register && auth.expired && <Notice>Your session ended. Please sign in again.</Notice>}
          {error && <Notice error>{error}</Notice>}
          {register && <>
            <Field label="Full name" name="fullName" autoComplete="name" maxLength={100} />
            <Field label="Student ID" name="studentId" maxLength={40} />
          </>}
          <Field label="Email address" name="email" type="email" autoComplete={register ? 'email' : 'username'} maxLength={254} />
          <PasswordField name="password" minLength={register ? 8 : undefined} autoComplete={register ? 'new-password' : 'current-password'} />
          {!register && <Link className="w-fit rounded-sm text-sm font-semibold text-blue-800 underline"
            to={'/forgot-password' + recoveryReportQuery(location.search)}>Forgot Password?</Link>}
          {register && <PasswordField label="Confirm password" name="confirmPassword" minLength={8} autoComplete="new-password" />}
          <button type="submit" className={primaryButton} disabled={busy}>
            {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
            {!busy && <ArrowRight size={16} aria-hidden="true" />}
          </button>
        </form>
        <p className="mt-5 text-sm text-slate-700">
          {register ? 'Already registered? ' : 'New student? '}
          <Link className="font-semibold text-blue-800 underline" to={(register ? '/login' : '/register') + reportQuery}>
            {register ? 'Sign in' : 'Create an account'}
          </Link>
        </p>
        </div>
      </div>
    </section>
  );
}
