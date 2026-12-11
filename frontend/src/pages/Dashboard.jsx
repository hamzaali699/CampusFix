import { useEffect, useState } from 'react';
import { ArrowRight, GraduationCap, ShieldCheck, UserRound, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import { LoadingState, Notice, panel, roleName, secondaryButton } from '../components/AccountControls.jsx';
import { api, errorMessage } from '../services/api.js';
import { RecentNotifications } from './StudentNotifications.jsx';
import { complaintPath, RecentComplaints } from '../components/ComplaintControls.jsx';

const roleVisuals = {
  student: { Icon: GraduationCap, tone: 'bg-blue-500/25 text-blue-100' },
  staff: { Icon: Wrench, tone: 'bg-teal-brand/30 text-teal-100' },
  admin: { Icon: ShieldCheck, tone: 'bg-purple-brand/30 text-violet-100' },
};

export default function Dashboard({ role }) {
  const [result, setResult] = useState({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.get(`/dashboard/${role}`, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setResult({ user: data.data });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [attempt, role]);

  const { error, user } = result;
  const { Icon, tone } = roleVisuals[role];
  return (
    <>
      <section className="brand-gradient relative overflow-hidden rounded-3xl p-6 text-white sm:p-9">
        <span className={`mb-4 grid size-12 place-items-center rounded-xl ${tone}`}><Icon size={25} aria-hidden="true" /></span>
        <h1 className="text-3xl font-extrabold tracking-[-.035em] sm:text-4xl">{roleName[role]} dashboard</h1>
        {user && <p className="mt-3 break-words text-lg text-slate-200">Welcome, {user.fullName}</p>}
      </section>
      {error ? <div className="space-y-3"><Notice error>{error}</Notice>
        <button type="button" className={secondaryButton} onClick={() => { setResult({}); setAttempt(attempt + 1); }}>Retry</button>
      </div> : user ? <>
        <section className={panel}>
          <h2 className="flex items-center gap-3 text-xl font-bold"><UserRound size={21} aria-hidden="true" className="text-royal" /> Account details</h2>
          <dl className="mt-5 grid gap-4 border-t border-line pt-5 text-sm sm:grid-cols-2">
            <div><dt className="font-semibold">Email</dt><dd className="break-all text-slate-700">{user.email}</dd></div>
            <div><dt className="font-semibold">Account role</dt><dd className="text-slate-700">{roleName[role]}</dd></div>
            {user.studentId && <div><dt className="font-semibold">Student ID</dt><dd>{user.studentId}</dd></div>}
            {user.staffId && <div><dt className="font-semibold">Staff ID</dt><dd>{user.staffId}</dd></div>}
            <div><dt className="font-semibold">Status</dt><dd className="mt-1 inline-flex items-center gap-2 rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-900"><span aria-hidden="true" className="size-2 rounded-full bg-emerald-brand" />Active</dd></div>
          </dl>
        </section>
        {user.complaintStats && <>
          <section className={panel} aria-labelledby="complaint-summary">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="complaint-summary" className="text-xl font-bold">Complaint summary</h2>
              {role === 'student' && <Link className="button button-primary" to="/report">Report an issue</Link>}
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {Object.entries({ [role === 'staff' ? 'Total assigned' : 'Total']: user.complaintStats.total, ...user.complaintStats.byStatus }).map(([name, count]) => (
                <div key={name} className={`rounded-xl border p-3 ${role === 'staff' ? 'border-teal-100 bg-teal-50' : 'border-blue-100 bg-blue-50'}`}>
                  <dt className="text-sm font-medium text-navy">{name}</dt><dd className="mt-1 text-2xl font-bold text-navy">{count}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className={panel}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold">{role === 'admin' ? 'Recent complaint activity' : role === 'staff' ? 'Recent assigned complaints' : 'Recent complaints'}</h2>
              <Link className={secondaryButton} to={complaintPath(role)}>{role === 'admin' ? 'All complaints' : role === 'staff' ? 'Assigned complaints' : 'My complaints'}</Link>
            </div>
            <RecentComplaints items={user.recentComplaints} role={role} />
          </section>
        </>}
        {role === 'student' && <RecentNotifications />}
        {role === 'admin' && user.feedbackStats && <section className={panel}>
          <h2 className="text-xl font-bold">Feedback and Ratings</h2>
          <p className="mt-2 text-sm text-muted">{user.feedbackStats.average === null
            ? 'No ratings yet.'
            : `${user.feedbackStats.average.toFixed(2)} / 5 from ${user.feedbackStats.total} ${user.feedbackStats.total === 1 ? 'submission' : 'submissions'}`}</p>
          <Link className={secondaryButton + ' mt-3'} to="/admin/feedback">View feedback</Link>
        </section>}
        {role === 'admin' && <section className={panel}>
          <h2 className="text-xl font-bold">Account management</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Link className="flex min-w-0 items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm font-semibold text-blue-900 hover:bg-blue-100" to="/admin/students"><GraduationCap size={20} aria-hidden="true" className="shrink-0" /><span className="flex-1">Manage students</span><ArrowRight size={16} aria-hidden="true" className="shrink-0" /></Link>
            <Link className="flex min-w-0 items-center gap-3 rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm font-semibold text-teal-900 hover:bg-teal-100" to="/admin/staff"><Wrench size={20} aria-hidden="true" className="shrink-0" /><span className="flex-1">Manage maintenance staff</span><ArrowRight size={16} aria-hidden="true" className="shrink-0" /></Link>
          </div>
        </section>}
      </> : <LoadingState>Loading your workspace…</LoadingState>}
    </>
  );
}
